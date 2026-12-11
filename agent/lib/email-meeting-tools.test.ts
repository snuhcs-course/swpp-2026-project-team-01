import { serializeModelInputSchema } from "eve/tools";
import { describe, expect, it, vi } from "vitest";
import { emailMeetingTools } from "./email-meeting-tools";

vi.mock("../../lib/server/database", () => ({ database: () => "test-db" }));

// Only an email_meeting session gets the email meeting tools (host-email-cc
// design 5), and no tool takes an author: who acts is read on the server.
const auth = (audience: string, principalId: string) => ({ attributes: { audience, discussionId: "d", generation: "1" }, principalId, principalType: "user" });
const session = (current: ReturnType<typeof auth>) => ({ session: { auth: { current, initiator: current }, id: "session-1" } }) as never;

describe("email meeting tools", () => {
  it("gives an email meeting its tools, none naming an author", () => {
    const tools = emailMeetingTools(session(auth("email_meeting", "email:00000000-0000-4000-8000-000000000001")), (() => ({})) as never);
    expect(Object.keys(tools).sort()).toEqual([
      "agree",
      "check_time",
      "email_meeting_status",
      "offer_times",
      "request_cancel",
      "set_role",
      "set_terms",
      "set_timezone",
      "settle",
      "stop",
      "withdraw",
    ]);
    for (const tool of Object.values(tools)) {
      const schema = JSON.stringify(serializeModelInputSchema((tool as { inputSchema: unknown }).inputSchema as never));
      expect(schema).not.toMatch(/author|sender|"person|"from|"email"/i);
    }
  });

  it("gives other sessions none of them", () => {
    expect(emailMeetingTools(session(auth("group_chat", "group:1")))).toEqual({});
    expect(emailMeetingTools(session(auth("host_setup", "00000000-0000-4000-8000-000000000002")))).toEqual({});
    expect(emailMeetingTools(session(auth("requester", "request:1")))).toEqual({});
  });
});
