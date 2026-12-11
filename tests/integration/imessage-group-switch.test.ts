import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { imessageHash } from "../../lib/server/photon-receiver";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { hostWithUser, imessageHarness } from "./support/imessage";
import { newSender, TEST_LINE } from "./support/photon";
import { testTokenKey } from "./support/requests";

// imessage-group-chats with IMESSAGE_GROUPS off, its default (design 7, and
// "No session for unlinked or group senders" of host-imessage-channel): an
// iMessage group gets exactly what it got before that change. A text, a call
// by name or by a mention of the line, a membership change and a linked
// host's own message are ignored; a link code voids its attempt with no reply;
// and nothing is kept as group context, no group is created and nothing is
// queued to send.
//
// Nothing in the receipt path reads the switch yet: routing a group to the
// group conversation is task 2.3, which waits for the device check of task
// 1.2. So this file is a regression guard for today's behavior. Its `chat`
// case expects the same as off on purpose: wiring the switch must change that
// case, and so this file, in the same pull request.

const db = testDatabase();
let photon: FakePhoton;
const switchOff = imessageHarness(db, () => photon, { receipt: () => ({ env: { IMESSAGE_GROUPS: "off" } }) });
const unset = imessageHarness(db, () => photon);
const chatNotWiredYet = imessageHarness(db, () => photon, { receipt: () => ({ env: { IMESSAGE_GROUPS: "chat" } }) });

beforeAll(async () => {
  photon = await startFakePhoton();
});

afterAll(async () => {
  await photon.close();
  await db.end();
});

async function counts() {
  const [row] = await db<{ groups: number; context: number; outbox: number; inputs: number }[]>`
    select (select count(*)::int from app.kakaotalk_groups) as groups,
           (select count(*)::int from app.kakaotalk_group_messages) as context,
           (select count(*)::int from app.imessage_outbox) as outbox,
           (select count(*)::int from app.conversation_inputs) as inputs
  `;
  return row!;
}

describe("iMessage groups with the switch off", () => {
  it.each([
    ["explicitly off", switchOff],
    ["unset", unset],
    ["chat, before task 2.3 wires it", chatNotWiredYet],
  ])("ignores every group message and keeps nothing (%s)", async (_label, im) => {
    const spaceId = `chat${crypto.randomUUID().slice(0, 12)}`;
    const before = await counts();
    const { sender: hostSender } = await im.link((await hostWithUser(db)).hostAccountId);
    const linked = await counts();

    const member = newSender();
    const deliveries = [
      { sender: member, spaceId, spaceType: "group" as const, text: "다음 주 언제 돼?" },
      { sender: member, spaceId, spaceType: "group" as const, text: "Thyme 다음 주 시간 봐줘" },
      {
        content: { mentions: [{ address: TEST_LINE, length: 5, start: 0 }], text: "Thyme 금요일 어때?", type: "text" },
        sender: member,
        spaceId,
        spaceType: "group" as const,
      },
      { content: { members: [newSender()], type: "addMember" }, sender: member, spaceId, spaceType: "group" as const },
      { content: { members: [TEST_LINE], type: "removeMember" }, sender: member, spaceId, spaceType: "group" as const },
      { sender: hostSender, spaceId, spaceType: "group" as const, text: "What are my requests?" },
    ];
    for (const delivery of deliveries) {
      expect((await im.deliver(delivery)).outcome).toBe("ignored");
    }

    // Linking queued its own confirmation; the group messages added nothing after it.
    expect(await counts()).toEqual(linked);
    expect(linked.groups).toBe(before.groups);
    expect(linked.context).toBe(before.context);
    for (const sender of [member, hostSender]) {
      expect(await im.outbox({ recipientHash: imessageHash(testTokenKey, "sender", sender), kind: "turn" })).toHaveLength(0);
    }
  });

  it("still voids a link code sent in a group, with no reply into the group", async () => {
    const { hostAccountId } = await hostWithUser(db);
    expect((await switchOff.command(hostAccountId, "imessage.link.create", { number: newSender() })).ok).toBe(true);
    const pending = await switchOff.status(hostAccountId);
    if (pending.state !== "pending") throw new Error(`Expected a pending code, got ${pending.state}.`);

    const before = await counts();
    const sender = newSender();
    expect((await switchOff.deliver({ sender, spaceType: "group", text: pending.message })).outcome).toBe("link_refused");
    expect(await switchOff.status(hostAccountId)).toMatchObject({ state: "none" });
    expect(await switchOff.outbox({ recipientHash: imessageHash(testTokenKey, "sender", sender) })).toHaveLength(0);
    expect(await counts()).toEqual(before);
  });
});
