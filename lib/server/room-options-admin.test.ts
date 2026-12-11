import { describe, expect, it } from "vitest";
import { runAdmin } from "./operator";
import { AdminUsageError } from "./operator-shared";
import { parseRoomOptionsArguments, roomOptionsCheckSql, roomOptionsRefusal, roomOptionsRepostSql } from "./room-options-admin";

// Argument validation, SQL building and the flow of kakaotalk repost-options
// against a stand-in Management API; the database path and the job are in
// tests/integration/group-chat-room-conversation.test.ts.

const id = "0b9a4c1e-1111-4222-8333-944455556666";
const project = ["--operator", "ops", "--project", "abcdefghijklmnopqrst"];
const argv = ["kakaotalk", "repost-options", "--binding", id, ...project];

const LIVE = {
  binding_id: id,
  choice_in_flight: false,
  delivered_since: false,
  detached: false,
  ended: false,
  failed_id: "7c2f0000-1111-4222-8333-944455556666",
  failed_range: "options:1-3",
  failed_repost: false,
  lines_accepted: 0,
  lines_failed: 1,
  lines_other: 0,
  lines_pending: 0,
  meeting_state: "closed",
  notice_shown: 3,
  options: 5,
  repost_accepted: 0,
  repost_failed: 0,
  repost_other: 0,
  repost_pending: 0,
  repost_queued: false,
  room_left: false,
};

describe("fmat-admin kakaotalk repost-options arguments", () => {
  it("parses a repost on a project with an uppercase ID", () => {
    expect(parseRoomOptionsArguments(["kakaotalk", "repost-options", "--binding", id.toUpperCase(), ...project, "--yes"])).toEqual({
      binding: id,
      operator: "ops",
      target: { kind: "project", ref: "abcdefghijklmnopqrst" },
      yes: true,
    });
  });

  it.each([
    [["kakaotalk", ...project], /one kakaotalk command/],
    [["kakaotalk", "repost", "--binding", id, ...project], /one kakaotalk command/],
    [["kakaotalk", "repost-options", "--binding", id, "--operator", "ops"], /exactly one environment/],
    [["kakaotalk", "repost-options", "--binding", "x'; drop table app.jobs; --", ...project], /--binding must be an ID/],
    [["kakaotalk", "repost-options", ...project], /--binding must be an ID/],
    [["kakaotalk", "repost-options", "--binding", id, "--project", "abcdefghijklmnopqrst"], /--operator is required/],
    [["kakaotalk", "repost-options", "--binding", id, "--reason", "r", ...project], /Unknown option/],
  ])("refuses %j", (args, message) => {
    expect(() => parseRoomOptionsArguments(args)).toThrow(AdminUsageError);
    expect(() => parseRoomOptionsArguments(args)).toThrow(message);
  });

  it("quotes every value and queues for the claiming worker's environment", () => {
    const request = parseRoomOptionsArguments(["kakaotalk", "repost-options", "--binding", id, "--operator", "O'Neil", "--local"]);
    expect(roomOptionsCheckSql(request)).toContain(`where r.id = '${id}'::uuid`);
    expect(roomOptionsCheckSql(request)).not.toMatch(/text_ciphertext|recipient_ciphertext/);
    const insert = roomOptionsRepostSql(request);
    expect(insert).toContain("'kakaotalk_room_options_repost'");
    expect(insert).toContain("'operator', 'O''Neil'");
    expect(insert).toMatch(/'local'\nfrom/);
    expect(insert).toContain("c.meeting_state = 'closed'");
    expect(insert).toContain("not c.choice_in_flight and c.failed_id is not null and not c.delivered_since");
    expect(insert).toContain("'room-options-repost:' || c.binding_id || ':' || c.failed_id");
    expect(insert).toContain("on conflict (kind, dedupe_key) do nothing");
    expect(roomOptionsCheckSql(request)).toContain("j.kind = 'kakaotalk_room_choice' and j.state in ('pending', 'running')");
    expect(roomOptionsRepostSql(parseRoomOptionsArguments(argv))).toMatch(/'production'\nfrom/);
  });

  it.each([
    [undefined, /no room binding/],
    [{ ...LIVE, ended: true }, /has ended/],
    [{ ...LIVE, detached: true }, /detached/],
    [{ ...LIVE, room_left: true }, /left that room/],
    [{ ...LIVE, meeting_state: "collecting" }, /meeting is collecting/],
    [{ ...LIVE, meeting_state: "booked" }, /meeting is booked/],
    [{ ...LIVE, options: 0 }, /no stored options/],
    [{ ...LIVE, choice_in_flight: true }, /confirmation or cancel is in flight/],
    [{ ...LIVE, failed_id: null, lines_accepted: 1, lines_failed: 0 }, /no options line of that binding failed/],
    [{ ...LIVE, delivered_since: true }, /delivered, or is on its way/],
    [{ ...LIVE, repost_queued: true }, /already queued/],
  ])("refuses a binding found as %j", (row, message) => {
    expect(roomOptionsRefusal(row)).toMatch(message);
  });

  it("accepts a live binding of a closed meeting with options", () => {
    expect(roomOptionsRefusal(LIVE)).toBeNull();
  });
});

describe("fmat-admin kakaotalk repost-options runner", () => {
  function run(answers: readonly unknown[][], options: { interactive?: boolean; typed?: string } = {}) {
    const out: string[] = [];
    const err: string[] = [];
    const queries: string[] = [];
    const deps = {
      env: { SUPABASE_ACCESS_TOKEN: "sbp_test" },
      fetch: (async (_url: string, init: RequestInit) => {
        queries.push((JSON.parse(String(init.body)) as { query: string }).query);
        return new Response(JSON.stringify(answers[queries.length - 1] ?? []), { status: 200 });
      }) as typeof fetch,
      interactive: options.interactive ?? false,
      managementApiUrl: "http://management.test",
      prompt: async () => options.typed ?? "",
      stderr: (line: string) => err.push(line),
      stdout: (line: string) => out.push(line),
    };
    return { deps, err, out, queries };
  }

  it("shows what it found, asks for the binding, then queues one job and prints its ID", async () => {
    const { deps, err, out, queries } = run([[LIVE], [{ job_id: "job-1" }]], { interactive: true, typed: id });
    expect(await runAdmin(argv, deps)).toBe(0);
    expect(err).toEqual([]);
    expect(out).toContain("Meeting: closed, 5 options stored, 3 shown");
    expect(out).toContain("Options lines: 0 accepted, 1 failed, 0 pending, 0 other");
    expect(out).toContain("Reposted lines: 0 accepted, 0 failed, 0 pending, 0 other");
    expect(out).toContain("Last failed: options:1-3, nothing delivered since");
    expect(out).toContain("Job job-1 (kakaotalk_room_options_repost) queued for the production worker.");
    expect(out).toContain("  select state, attempts, failure_category, outcome from app.jobs where id = 'job-1';");
    expect(queries).toHaveLength(2);
    expect(queries[1]).toMatch(/^insert into app\.jobs/);
  });

  it("queues nothing for a binding that does not qualify, and asks nothing", async () => {
    const { deps, err, queries } = run([[{ ...LIVE, meeting_state: "booked" }]], { interactive: true, typed: id });
    expect(await runAdmin(argv, deps)).toBe(1);
    expect(err.join("\n")).toMatch(/meeting is booked/);
    expect(queries).toHaveLength(1);
  });

  it("queues nothing when the confirmation does not match, or no one can confirm without --yes", async () => {
    const mismatched = run([[LIVE]], { interactive: true, typed: "other" });
    expect(await runAdmin(argv, mismatched.deps)).toBe(1);
    expect(mismatched.err.join("\n")).toMatch(/did not match/);
    expect(mismatched.queries).toHaveLength(1);
    const unattended = run([[LIVE]]);
    expect(await runAdmin(argv, unattended.deps)).toBe(1);
    expect(unattended.err.join("\n")).toMatch(/without --yes/);
    expect(unattended.queries).toHaveLength(1);
  });

  it("says why nothing was queued: the binding stopped qualifying, or that failure's repost was queued already", async () => {
    const stopped = run([[LIVE], [], [{ ...LIVE, choice_in_flight: true }]]);
    expect(await runAdmin([...argv, "--yes"], stopped.deps)).toBe(1);
    expect(stopped.err.join("\n")).toMatch(/nothing was queued: the organizer's confirmation or cancel is in flight/);
    const duplicate = run([[LIVE], [], [LIVE]]);
    expect(await runAdmin([...argv, "--yes"], duplicate.deps)).toBe(1);
    expect(duplicate.err.join("\n")).toMatch(/already queued/);
  });
});
