import { serializeModelInputSchema } from "eve/tools";
import { describe, expect, it, vi } from "vitest";
import { groupChatTools } from "./group-chat-tools";

vi.mock("../../lib/server/database", () => ({ database: () => "test-db" }));

// The group conversation's tools (group-chat-scheduling design 7, task 3.2):
// only a group_chat session gets any, and only these three, so nothing the
// model is asked can claim, close, book or cancel a meeting.
const auth = (audience: string, principalId: string) => ({
  attributes: { audience, discussionId: "d", generation: "1", groupId: principalId.slice(6) },
  principalId,
  principalType: "user",
});
const on = () => true;
const session = (current: ReturnType<typeof auth>) => ({ session: { auth: { current, initiator: current }, id: "session-1" } }) as never;

describe("group chat tools", () => {
  it("offers start_group_meeting in every group, and status and link only while the room is bound", async () => {
    const group = session(auth("group_chat", "group:00000000-0000-4000-8000-000000000001"));
    expect(Object.keys(await groupChatTools(group, async () => false, on))).toEqual(["start_group_meeting"]);
    expect(Object.keys(await groupChatTools(group, async () => true, on)).sort()).toEqual(["group_meeting_link", "group_meeting_status", "start_group_meeting"]);
  });

  it("gives a group no tool at all while room meetings are off", async () => {
    const group = session(auth("group_chat", "group:00000000-0000-4000-8000-000000000001"));
    expect(await groupChatTools(group, async () => true, () => false)).toEqual({});
    // The switch is off unless KAKAOTALK_ROOM_MEETINGS is exactly 1.
    expect(await groupChatTools(group, async () => true)).toEqual({});
  });

  it("has no tool that claims, closes, books, cancels or names a sender", async () => {
    const tools = await groupChatTools(session(auth("group_chat", "group:00000000-0000-4000-8000-000000000001")), async () => true, on);
    for (const [name, tool] of Object.entries(tools)) {
      expect(name).not.toMatch(/claim|close|book|choose|confirm|cancel|stop|kick/);
      const schema = JSON.stringify(serializeModelInputSchema((tool as { inputSchema: unknown }).inputSchema as never));
      expect(schema).toContain("properties");
      expect(schema).not.toMatch(/sender|user|caller|organizer/i);
    }
  });

  it("gives other sessions none of them", async () => {
    expect(await groupChatTools(session(auth("host_setup", "00000000-0000-4000-8000-000000000002")), async () => true)).toEqual({});
    expect(await groupChatTools(session(auth("requester", "request:1")), async () => true)).toEqual({});
  });
});
