import { afterEach, describe, expect, it } from "vitest";
import instructions from "../instructions/group-chat";

// The group chat fragment behind the room meetings switch
// (KAKAOTALK_ROOM_MEETINGS, lib/server/kakaotalk-room-switch.ts): off, a group
// gets the fragment it had before group-chat-scheduling, with no tools and the
// pointer to findmeatime.com; on, the fragment that names the room meeting's
// tools and commands.
const resolve = (current: Record<string, unknown> | null) =>
  (instructions as unknown as { events: Record<string, (event: unknown, ctx: unknown) => { content?: string } | null> }).events["turn.started"]!(
    {},
    { session: { auth: { current } } },
  );
const group = { attributes: { audience: "group_chat", discussionId: "d", generation: "1", groupId: "g" }, principalId: "group:00000000-0000-4000-8000-000000000001", principalType: "user" };

describe("the group chat fragment", () => {
  const saved = process.env.KAKAOTALK_ROOM_MEETINGS;
  afterEach(() => {
    if (saved === undefined) delete process.env.KAKAOTALK_ROOM_MEETINGS;
    else process.env.KAKAOTALK_ROOM_MEETINGS = saved;
  });

  it("is the earlier fragment, with no tools and the pointer reply, while room meetings are off", () => {
    delete process.env.KAKAOTALK_ROOM_MEETINGS;
    const content = resolve(group)?.content ?? "";
    expect(content).toContain("You have no tools here.");
    expect(content).toContain("say that someone can set it up at findmeatime.com or by\n  writing to this account in a 1:1 chat.");
    expect(content).not.toContain("start_group_meeting");
  });

  it("names the room meeting's tools and commands only when they are on", () => {
    process.env.KAKAOTALK_ROOM_MEETINGS = "1";
    const content = resolve(group)?.content ?? "";
    expect(content).toContain("start_group_meeting");
    for (const tool of ["group_meeting_close", "group_meeting_more_options", "group_meeting_confirm_account", "group_meeting_book", "group_meeting_cancel", "group_meeting_stop"]) expect(content).toContain(tool);
    // Irreversible actions take a confirmation in a later call from the same member, and a batch acts for nobody.
    expect(content).toContain("take two calls\n  from the same member");
    expect(content).toContain("When several messages called you together, the actions do nothing");
    // Since meetings start with no host (design 12): no question back, and no claim.
    expect(content).toContain("never ask for a term it leaves out");
    expect(content).not.toContain("맞아");
    // Who confirms is named by the organizer's name from group_meeting_status, with the fallback (design 27).
    expect(content).toContain('name the organizer as "모임을 부른 <name>님"');
    expect(content).toContain('"모임을 부른 분" when it gives\n  none');
    expect(content).toContain("only\n  the organizer's own messages act");
    expect(content).not.toContain("You have no tools here.");
  });

  it("gives other sessions nothing", () => {
    process.env.KAKAOTALK_ROOM_MEETINGS = "1";
    expect(resolve({ ...group, attributes: { ...group.attributes, audience: "host_setup" }, principalId: "x" })).toBeNull();
  });
});
