import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { outboxSealContext } from "../../lib/server/imessage-outbox";
import { KAKAOTALK_RETRY_DELAYS_SECONDS, KAKAOTALK_REQUEUE_DELAYS_SECONDS } from "../../lib/server/kakaotalk";
import { claimKakaoTalkMessage, kakaotalkWorkWaiting, recordKakaoTalkHeartbeat, reportKakaoTalkResult } from "../../lib/server/kakaotalk-outbox";
import { sealToken } from "../../lib/server/token-encryption";
import { createOpsAlertHandler, OPS_ALERT_JOB } from "../../lib/server/ops-alerts";
import { testDatabase } from "./support/database";
import { kakaotalkRelay, newKakaoTalkRoom } from "./support/kakaotalk-relay";
import { testTokenKey } from "./support/requests";

// Recovery of KakaoTalk messages the relay could not start
// (host-kakaotalk-mac-relay design 10) against the local stack: the long retry
// after the short requeues, its end by age (retry_expired) and by staleness, a
// row that waited behind a retried one, room meeting lines sent late only while
// still true, the chats taking turns, and the operator's alerts. Rows are
// written straight into the outbox, already frozen, and time passes by
// backdating created_at and updated_at.

const db = testDatabase();
const relay = kakaotalkRelay(db);
const mac = kakaotalkRelay(db, { KAKAOTALK_ACTIVE_RELAY: "mac" });

beforeEach(async () => {
  await relay.quiet();
  await relay.heartbeat();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await db`delete from app.kakaotalk_relay_heartbeats`;
  await db.end();
});

type Row = { state: string; failure_category: string | null; claim_attempts: number; text_ciphertext: string | null; recipient_ciphertext: string | null };

async function rowOf(id: string) {
  const [row] = await db<Row[]>`
    select state, failure_category, claim_attempts, text_ciphertext, recipient_ciphertext from app.imessage_outbox where id = ${id}
  `;
  return row!;
}

// A frozen row for a room, recorded minutesAgo minutes ago.
async function queued(roomId: string, options: { readonly kind?: "notice" | "command"; readonly key?: string; readonly minutesAgo?: number } = {}) {
  const id = randomUUID();
  const context = outboxSealContext(id);
  await db`
    insert into app.imessage_outbox (id, channel, kind, dedupe_key, recipient_hash, recipient_ciphertext, text_ciphertext, sealed_key_id, created_at)
    values (${id}, 'kakaotalk', ${options.kind ?? "notice"}, ${options.key ?? `test:${id}`}, ${relay.hash(roomId)},
            ${sealToken(testTokenKey, JSON.stringify({ address: roomId, spaceId: roomId }), context).ciphertext},
            ${sealToken(testTokenKey, `text of ${id}`, context).ciphertext}, ${testTokenKey.id},
            now() - make_interval(mins => ${options.minutesAgo ?? 0}))
  `;
  return id;
}

// Claims the row and reports that the relay could not start it.
async function notStarted(roomId: string, id: string) {
  const claim = await relay.claim({ rooms: [roomId] });
  expect(claim?.id).toBe(id);
  return (await relay.report(claim!.id, claim!.leaseToken, "not_started")).body;
}

// Moves the row's last report back by seconds.
const waited = (id: string, seconds: number) => db`update app.imessage_outbox set updated_at = now() - make_interval(secs => ${seconds}) where id = ${id}`;

async function category(name: string) {
  const [row] = await db<{ value: { categories: { name: string; count: number; sample: string[] }[] } }[]>`
    select app.operator_diagnostics_snapshot(20) as value
  `;
  return row!.value.categories.find((entry) => entry.name === name)!;
}

describe("the long retry", () => {
  it("keeps a message it could not start, after 10 minutes, 30 minutes and then every hour, logging once when it starts", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const room = newKakaoTalkRoom();
    const id = await queued(room);
    for (const delay of [...KAKAOTALK_REQUEUE_DELAYS_SECONDS, ...KAKAOTALK_RETRY_DELAYS_SECONDS, 3600]) {
      expect(await notStarted(room, id)).toEqual({ state: "queued" });
      // It and its chat wait out the delay; the long poll sees no work.
      await waited(id, delay - 5);
      expect(await kakaotalkWorkWaiting(db)).toBe(false);
      expect(await relay.claim({ rooms: [room] })).toBeNull();
      await waited(id, delay + 1);
    }
    expect(await rowOf(id)).toMatchObject({ claim_attempts: 7, failure_category: "not_started", state: "queued" });
    expect((await rowOf(id)).text_ciphertext).not.toBeNull();
    expect(errors.mock.calls.filter(([message]) => message === "kakaotalk message moved to the long retry")).toEqual([
      ["kakaotalk message moved to the long retry", { id }],
    ]);
    expect((await category("kakaotalk_retrying")).count).toBeGreaterThan(0);

    // Past the retry window the claim ends it, and clears what it kept.
    await db`update app.imessage_outbox set created_at = now() - interval '25 hours' where id = ${id}`;
    await waited(id, 60);
    expect(await kakaotalkWorkWaiting(db)).toBe(true);
    expect(await relay.claim({ rooms: [room] })).toBeNull();
    expect(await rowOf(id)).toMatchObject({ failure_category: "retry_expired", recipient_ciphertext: null, state: "failed", text_ciphertext: null });
  });

  it("ends a message reported not started past the retry window at once", async () => {
    const room = newKakaoTalkRoom();
    const id = await queued(room);
    const claim = (await relay.claim({ rooms: [room] }))!;
    await db`update app.imessage_outbox set created_at = now() - interval '25 hours' where id = ${id}`;
    expect((await relay.report(claim.id, claim.leaseToken, "not_started")).body).toEqual({ state: "failed" });
    expect(await rowOf(id)).toMatchObject({ failure_category: "retry_expired", state: "failed", text_ciphertext: null });
  });

  it("ends a message past the retry window on the every-minute check, with no claim", async () => {
    const room = newKakaoTalkRoom();
    const id = await queued(room);
    expect(await notStarted(room, id)).toEqual({ state: "queued" });
    await db`update app.imessage_outbox set created_at = now() - interval '25 hours' where id = ${id}`;
    await db`select app.check_kakaotalk_relay()`;
    expect(await rowOf(id)).toMatchObject({ failure_category: "retry_expired", recipient_ciphertext: null, state: "failed", text_ciphertext: null });
  });

  it("finds no work for a chat whose first message waits out its retry, whatever waits behind it", async () => {
    const room = newKakaoTalkRoom();
    const id = await queued(room);
    await queued(room);
    await queued(room, { kind: "command" });
    expect(await notStarted(room, id)).toEqual({ state: "queued" });
    expect(await kakaotalkWorkWaiting(db)).toBe(false);
    await waited(id, 21);
    expect(await kakaotalkWorkWaiting(db)).toBe(true);
  });

  it("never sends again a message reported failed or uncertain", async () => {
    const room = newKakaoTalkRoom();
    const failed = await queued(room);
    const uncertain = await queued(room);
    const first = (await relay.claim({ rooms: [room] }))!;
    await relay.report(first.id, first.leaseToken, "failed");
    const second = (await relay.claim({ rooms: [room] }))!;
    expect(second.id).toBe(uncertain);
    await relay.report(second.id, second.leaseToken, "uncertain");
    expect(await relay.claim({ rooms: [room] })).toBeNull();
    expect([(await rowOf(failed)).state, (await rowOf(uncertain)).state]).toEqual(["failed", "uncertain"]);
  });
});

describe("what is still worth sending", () => {
  it("ends a reply that went stale while retrying, and the chat's next message goes out", async () => {
    const room = newKakaoTalkRoom();
    const reply = await queued(room, { kind: "command" });
    const next = await queued(room);
    expect(await notStarted(room, reply)).toEqual({ state: "queued" });
    // Still inside its 20 seconds, but an hour old: its end is due, so it no longer holds the chat.
    await db`update app.imessage_outbox set created_at = now() - interval '61 minutes' where id = ${reply}`;
    expect(await kakaotalkWorkWaiting(db)).toBe(true);
    expect((await relay.claim({ rooms: [room] }))?.id).toBe(next);
    expect(await rowOf(reply)).toMatchObject({ failure_category: "stale", state: "failed", text_ciphertext: null });
  });

  it("keeps a notice the service started retrying past the hour", async () => {
    const room = newKakaoTalkRoom();
    const id = await queued(room);
    expect(await notStarted(room, id)).toEqual({ state: "queued" });
    await db`update app.imessage_outbox set created_at = now() - interval '5 hours', updated_at = now() - interval '1 minute' where id = ${id}`;
    expect((await relay.claim({ rooms: [room] }))?.id).toBe(id);
  });

  it("drops a reply that went stale waiting behind a retried message, once that one lands", async () => {
    const room = newKakaoTalkRoom();
    const notice = await queued(room, { minutesAgo: 70 });
    const reply = await queued(room, { kind: "command", minutesAgo: 65 });
    expect(await notStarted(room, notice)).toEqual({ state: "queued" });
    await waited(notice, 21);
    const again = (await relay.claim({ rooms: [room] }))!;
    expect(again.id).toBe(notice);
    await relay.report(again.id, again.leaseToken, "accepted");
    // The reply was never handed out, so it is suppressed, not failed.
    expect(await relay.claim({ rooms: [room] })).toBeNull();
    expect(await rowOf(reply)).toMatchObject({ failure_category: "stale", state: "suppressed", text_ciphertext: null });
  });

  it("sends a waiting reply that is still fresh after the message before it went stale", async () => {
    const room = newKakaoTalkRoom();
    const old = await queued(room, { kind: "command" });
    const fresh = await queued(room, { kind: "command" });
    expect(await notStarted(room, old)).toEqual({ state: "queued" });
    await db`update app.imessage_outbox set created_at = now() - interval '61 minutes' where id = ${old}`;
    expect((await relay.claim({ rooms: [room] }))?.id).toBe(fresh);
  });
});

describe("room meeting lines sent late", () => {
  // The Mac relay is active, with the room among its group rooms.
  async function macClaim(roomId: string) {
    return claimKakaoTalkMessage(mac.deps(), { group: new Set([roomId]), posted: new Set(), relay: "mac", replyable: new Set() }, false);
  }

  async function macNotStarted(roomId: string, id: string) {
    const claim = await macClaim(roomId);
    expect(claim?.id).toBe(id);
    expect((await reportKakaoTalkResult(db, claim!.id, claim!.leaseToken, "not_started")).state).toBe("queued");
    await waited(id, 21);
  }

  beforeEach(async () => {
    await recordKakaoTalkHeartbeat(db, { accessibilityEnabled: true, listenerEnabled: true, locked: false, relay: "mac", replyableRooms: [] });
  });

  // A room start, live until it is deleted (a lapsed or cancelled start is).
  async function roomStart() {
    const [group] = await db<{ id: string }[]>`
      insert into app.kakaotalk_groups (room_hash, room_ciphertext, sealed_key_id, member_count, member_count_at, open_chat)
      values (${randomBytes(32).toString("hex")}, 'sealed-room-id', 'test-key', 4, now(), false)
      returning id
    `;
    const [start] = await db<{ id: string }[]>`
      insert into app.kakaotalk_room_meetings (group_id, organizer_hash, expires_at)
      values (${group!.id}, ${randomBytes(32).toString("hex")}, now() + interval '1 day')
      returning id
    `;
    return start!.id;
  }

  it("sends a line about a live meeting late, and drops one about a meeting that is over", async () => {
    const room = newKakaoTalkRoom();
    const meeting = await roomStart();
    const live = await queued(room, { key: `group-room:${meeting}:options:1-3` });
    await macNotStarted(room, live);
    expect((await macClaim(room))?.id).toBe(live);

    const other = newKakaoTalkRoom();
    const over = await roomStart();
    const line = await queued(other, { key: `group-room:${over}:introduction:1` });
    await macNotStarted(other, line);
    // Over: it no longer waits out its delay.
    await db`delete from app.kakaotalk_room_meetings where id = ${over}`;
    await waited(line, 1);
    expect(await kakaotalkWorkWaiting(db)).toBe(true);
    expect(await macClaim(other)).toBeNull();
    expect(await rowOf(line)).toMatchObject({ failure_category: "stale", state: "failed" });
  });

  it("still sends how a meeting ended after it ended", async () => {
    const room = newKakaoTalkRoom();
    const line = await queued(room, { key: `group-room:${randomUUID()}:confirmed` });
    await macNotStarted(room, line);
    expect((await macClaim(room))?.id).toBe(line);
  });

  it("ends the later messages of a split line with its first, which alone is marked limited", async () => {
    const room = newKakaoTalkRoom();
    const meeting = await roomStart();
    // As postRoomLine records a limited line sent as three messages: one transaction, a millisecond apart.
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    const keys = [`group-room:limited:${meeting}:introduction:1`, `group-room:${meeting}:introduction:2`, `group-room:${meeting}:introduction:3`];
    await db.begin(async (tx) => {
      for (const [index, id] of ids.entries()) {
        const context = outboxSealContext(id);
        await tx`
          insert into app.imessage_outbox (id, channel, kind, dedupe_key, recipient_hash, recipient_ciphertext, text_ciphertext, sealed_key_id, created_at)
          values (${id}, 'kakaotalk', 'notice', ${keys[index]!}, ${relay.hash(room)},
                  ${sealToken(testTokenKey, JSON.stringify({ address: room, spaceId: room }), context).ciphertext},
                  ${sealToken(testTokenKey, `part ${index + 1}`, context).ciphertext}, ${testTokenKey.id},
                  now() + make_interval(secs => ${index}::int / 1000.0))
        `;
      }
    });
    await macNotStarted(room, ids[0]!);
    await db`update app.imessage_outbox set created_at = created_at - interval '61 minutes' where id = any(${ids}::uuid[])`;
    // Part 1 ends as stale, and parts 2 and 3, though their meeting is live, go with it.
    expect(await macClaim(room)).toBeNull();
    expect((await Promise.all(ids.map(rowOf))).map((row) => [row.state, row.failure_category])).toEqual([
      ["failed", "stale"],
      ["suppressed", "stale"],
      ["suppressed", "stale"],
    ]);
  });

  it("drops a progress line once a later one was recorded", async () => {
    const room = newKakaoTalkRoom();
    const meeting = await roomStart();
    const first = await queued(room, { key: `group-room:${meeting}:done:1` });
    const second = await queued(room, { key: `group-room:${meeting}:done:2` });
    await macNotStarted(room, first);
    expect((await macClaim(room))?.id).toBe(second);
    expect(await rowOf(first)).toMatchObject({ failure_category: "stale", state: "failed" });
  });

  it("drops a limited line that answered a message an hour ago, without waiting out its delay", async () => {
    const room = newKakaoTalkRoom();
    const line = await queued(room, { key: `group-room:limited:${randomUUID()}:no-option:${randomUUID()}` });
    await macNotStarted(room, line);
    await db`update app.imessage_outbox set created_at = now() - interval '61 minutes', updated_at = now() where id = ${line}`;
    expect(await kakaotalkWorkWaiting(db)).toBe(true);
    expect(await macClaim(room)).toBeNull();
    expect(await rowOf(line)).toMatchObject({ failure_category: "stale", state: "failed" });
  });
});

describe("chats take turns", () => {
  it("serves the chat served least recently first, not the oldest backlog", async () => {
    const busy = newKakaoTalkRoom();
    const quiet = newKakaoTalkRoom();
    const first = await queued(busy);
    const second = await queued(busy);
    const other = await queued(quiet);
    const rooms = [busy, quiet];
    const order: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const claim = (await relay.claim({ rooms }))!;
      order.push(claim.id);
      await relay.report(claim.id, claim.leaseToken, "accepted");
    }
    expect(order).toEqual([first, other, second]);
  });

  it("hands out another chat's message while one chat waits out its retry", async () => {
    const stuck = newKakaoTalkRoom();
    const fine = newKakaoTalkRoom();
    const held = await queued(stuck);
    const later = await queued(stuck);
    const other = await queued(fine);
    expect(await notStarted(stuck, held)).toEqual({ state: "queued" });
    const claim = (await relay.claim({ rooms: [stuck, fine] }))!;
    expect(claim.id).toBe(other);
    await relay.report(claim.id, claim.leaseToken, "accepted");
    // The stuck chat's later message never goes before the one retrying.
    expect(await relay.claim({ rooms: [stuck, fine] })).toBeNull();
    expect((await rowOf(later)).state).toBe("queued");
  });
});

describe("alerts", () => {
  it("reports a chat whose last three messages ended without landing, logging it once", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const room = newKakaoTalkRoom();
    const before = (await category("kakaotalk_chat_failing")).count;
    // A row that failed before it was ever handed out does not count.
    await db`
      insert into app.imessage_outbox (channel, kind, dedupe_key, recipient_hash, state, failure_category, completed_at)
      values ('kakaotalk', 'notice', ${`test:${randomUUID()}`}, ${relay.hash(room)}, 'failed', 'unreadable', now() - interval '1 hour')
    `;
    const ids: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const id = await queued(room);
      ids.push(id);
      const claim = (await relay.claim({ rooms: [room] }))!;
      await relay.report(claim.id, claim.leaseToken, index === 1 ? "uncertain" : "failed");
    }
    expect(errors.mock.calls.filter(([message]) => message === "kakaotalk chat failing")).toEqual([["kakaotalk chat failing", { id: ids[2], streak: 3 }]]);
    expect((await category("kakaotalk_chat_failing")).count).toBe(before + 1);

    // A message that lands ends it.
    await queued(room);
    const landed = (await relay.claim({ rooms: [room] }))!;
    await relay.report(landed.id, landed.leaseToken, "accepted");
    expect((await category("kakaotalk_chat_failing")).count).toBe(before);
  });

  describe("in the team's Slack channel", () => {
    const webhook = "https://hooks.slack.com/services/T000/B000/test";
    let posts: string[];

    beforeEach(() => {
      posts = [];
      const realFetch = globalThis.fetch;
      vi.stubGlobal("fetch", (target: RequestInfo | URL, init?: RequestInit) => {
        if (String(target) !== webhook) return realFetch(target, init);
        posts.push((JSON.parse(init!.body as string) as { text: string }).text);
        return Promise.resolve(new Response("ok"));
      });
      vi.stubEnv("SLACK_OPS_WEBHOOK_URL", webhook);
      vi.stubEnv("VERCEL", "1");
      vi.stubEnv("VERCEL_ENV", "production");
      vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    it("posts once when a message moves to the long retry", async () => {
      const room = newKakaoTalkRoom();
      const id = await queued(room);
      for (const delay of KAKAOTALK_REQUEUE_DELAYS_SECONDS) {
        expect(await notStarted(room, id)).toEqual({ state: "queued" });
        await waited(id, delay + 1);
      }
      expect(await notStarted(room, id)).toEqual({ state: "queued" });
      await vi.waitFor(() => expect(posts).toHaveLength(1));
      expect(posts[0]).toBe(`:warning: *KakaoTalk 메시지가 긴 재시도로 넘어갔어요* · 릴레이가 ${KAKAOTALK_REQUEUE_DELAYS_SECONDS.length + 1}번 시작하지 못했어요 · outbox \`${id}\``);
    });

    it("posts when a message reported not started is given up past its retry window", async () => {
      const room = newKakaoTalkRoom();
      const id = await queued(room);
      const claim = (await relay.claim({ rooms: [room] }))!;
      await db`update app.imessage_outbox set created_at = now() - interval '25 hours' where id = ${id}`;
      expect((await relay.report(claim.id, claim.leaseToken, "not_started")).body).toEqual({ state: "failed" });
      await vi.waitFor(() => expect(posts).toEqual([`:warning: *KakaoTalk 메시지를 재시도 끝에 포기했어요* · retry_expired · outbox \`${id}\``]));
    });

    it("publishes one alert job for a message the every-minute check gives up", async () => {
      const room = newKakaoTalkRoom();
      const id = await queued(room);
      expect(await notStarted(room, id)).toEqual({ state: "queued" });
      await db`update app.imessage_outbox set created_at = now() - interval '25 hours' where id = ${id}`;
      await db`select app.check_kakaotalk_relay()`;
      await db`select app.check_kakaotalk_relay()`;
      const jobs = await db<{ id: string; payload: Record<string, unknown> }[]>`
        select id, payload from app.jobs where kind = ${OPS_ALERT_JOB} and dedupe_key = ${`kakaotalk_given_up:${id}`}
      `;
      expect(jobs.map((job) => job.payload)).toEqual([{ event: "kakaotalk_given_up", id }]);
      await db`delete from app.jobs where id = ${jobs[0]!.id}`;
      expect(await createOpsAlertHandler()(null, { payload: jobs[0]!.payload })).toEqual({ sent: true });
      expect(posts).toEqual([`:warning: *KakaoTalk 메시지를 재시도 끝에 포기했어요* · retry_expired · outbox \`${id}\``]);
    });

    it("posts at once when the relay typed into the wrong room", async () => {
      const room = newKakaoTalkRoom();
      const id = await queued(room);
      const claim = (await relay.claim({ rooms: [room] }))!;
      expect((await reportKakaoTalkResult(db, claim.id, claim.leaseToken, "uncertain", "wrong_room")).state).toBe("uncertain");
      await vi.waitFor(() => expect(posts).toEqual([`:rotating_light: *KakaoTalk 릴레이가 다른 방에 입력했어요* · 바로 확인해 주세요 · outbox \`${id}\``]));
    });

    it("posts once when a chat's last three messages failed, with nothing of the chat", async () => {
      const room = newKakaoTalkRoom();
      const ids: string[] = [];
      for (let index = 0; index < 3; index += 1) {
        ids.push(await queued(room));
        const claim = (await relay.claim({ rooms: [room] }))!;
        await relay.report(claim.id, claim.leaseToken, "failed");
      }
      await vi.waitFor(() => expect(posts).toEqual([`:warning: *KakaoTalk 채팅방에 연속 3번 보내지 못했어요* · outbox \`${ids[2]}\``]));
      expect(posts.join()).not.toContain(room);
    });

    it("publishes one alert job when the relay goes down, which posts its cause", async () => {
      await db`update app.kakaotalk_relay_heartbeats set received_at = now() - interval '10 minutes', down_since = null, down_alerted_at = null`;
      expect((await db<{ cause: string }[]>`select app.check_kakaotalk_relay() as cause`)[0]!.cause).toBe("silent");
      // Still down within the hour: no second alert.
      await db`select app.check_kakaotalk_relay()`;
      const jobs = await db<{ id: string; payload: Record<string, unknown> }[]>`
        select id, payload from app.jobs where kind = ${OPS_ALERT_JOB} and payload ->> 'event' = 'kakaotalk_relay_down' and created_at > now() - interval '1 minute'
      `;
      expect(jobs.map((job) => job.payload)).toEqual([{ cause: "silent", event: "kakaotalk_relay_down" }]);
      await db`delete from app.jobs where id = ${jobs[0]!.id}`;

      expect(await createOpsAlertHandler()(null, { payload: jobs[0]!.payload })).toEqual({ sent: true });
      expect(posts).toEqual([":rotating_light: *KakaoTalk 릴레이가 멈췄어요* · silent"]);
    });
  });
});
