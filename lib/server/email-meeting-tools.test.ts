import { beforeEach, describe, expect, it, vi } from "vitest";

// The email meeting tools' author checks (host-email-cc task 4.2, design 5):
// each tool acts for the author of the input whose turn is running, read on
// the server. A copied person cannot agree for an attendee, an attendee cannot
// settle or set terms, and the host can do both.

const booking = vi.hoisted(() => ({ recordAgreement: vi.fn(), settleOffer: vi.fn() }));
const offers = vi.hoisted(() => ({ readTerms: vi.fn(), recordOffer: vi.fn(), timeFits: vi.fn() }));
vi.mock("./email-meeting-booking", async (original) => ({ ...(await original<typeof import("./email-meeting-booking")>()), ...booking, meetingZones: async () => ["Asia/Seoul"] }));
vi.mock("./email-meeting-offers", async (original) => ({ ...(await original<typeof import("./email-meeting-offers")>()), ...offers, readOffers: async () => [] }));

const { agreeForTool, checkTimeForTool, setTermsForTool, settleForTool } = await import("./email-meeting-tools");

const MEETING = "00000000-0000-4000-8000-0000000000aa";
type Role = "host" | "attendee" | "copied";
const writes: string[] = [];

function fakeDb(role: Role) {
  const query = (strings: TemplateStringsArray) => {
    const text = strings.join("?");
    if (/^\s*(insert|update|delete)/i.test(text)) writes.push(text.trim().split(/\s+/).slice(0, 3).join(" "));
    if (text.includes("from app.agent_sessions s")) {
      return Promise.resolve([{ host_account_id: "host-1", label: role === "host" ? "Host" : role === "attendee" ? "Attendee 1" : "Copied 1", person_id: `p-${role}`, provider_message_id: "<m@x>", role, state: "offering" }]);
    }
    if (text.includes("from app.email_meeting_offers where meeting_id") && text.includes("position")) return Promise.resolve([{ id: "offer-1" }]);
    if (text.includes("from app.email_meeting_agreements")) return Promise.resolve([]);
    return Promise.resolve(Object.assign([], { count: 1 }));
  };
  return Object.assign(query, { begin: (operation: (tx: unknown) => unknown) => Promise.resolve(operation(query)) });
}

const call = { auth: { attributes: { audience: "email_meeting" }, principalId: `email:${MEETING}`, principalType: "user" }, callId: "c1", sessionId: "s1" } as never;
const deps = (role: Role) => ({ calendar: {} as never, db: fakeDb(role) as never, tokenKey: { id: "k", key: Buffer.alloc(32) }, tokenKeys: [{ id: "k", key: Buffer.alloc(32) }] });

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  booking.settleOffer.mockResolvedValue("booking");
  booking.recordAgreement.mockResolvedValue(null);
  offers.readTerms.mockResolvedValue({ duration_minutes: 30, host_account_id: "host-1", id: MEETING, range_end: "2026-12-31", range_start: "2026-12-14", timezone: "Asia/Seoul" });
  offers.timeFits.mockResolvedValue(true);
  offers.recordOffer.mockResolvedValue("offer-2");
});

describe("agreement", () => {
  it("records an attendee's own agreement", async () => {
    const result = await agreeForTool(deps("attendee"), call, { offer: 1 });
    expect(result.ok).toBe(true);
    expect(booking.recordAgreement).toHaveBeenCalledWith(expect.anything(), expect.anything(), { meetingId: MEETING, offerId: "offer-1", personId: "p-attendee", providerMessageId: "<m@x>" });
  });

  it("refuses a copied person agreeing, for anyone", async () => {
    const result = await agreeForTool(deps("copied"), call, { offer: 1 });
    expect(result.ok).toBe(false);
    expect(writes).toEqual([]);
    expect(booking.recordAgreement).not.toHaveBeenCalled();
  });

  it("records no agreement for a copied person's suggested time", async () => {
    const result = await checkTimeForTool(deps("copied"), call, { start: "2026-12-15T15:00" });
    expect(result.ok).toBe(false);
    expect(offers.recordOffer).not.toHaveBeenCalled();
  });
});

describe("the host's words", () => {
  it("refuses an attendee settling the time or setting terms", async () => {
    expect((await settleForTool(deps("attendee"), call, { offer: 1 })).ok).toBe(false);
    expect((await setTermsForTool(deps("attendee"), call, { durationMinutes: 45 })).ok).toBe(false);
    expect(booking.settleOffer).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it("lets the host settle an offer and set terms", async () => {
    expect((await settleForTool(deps("host"), call, { offer: 1 })).ok).toBe(true);
    expect(booking.settleOffer).toHaveBeenCalledWith(expect.anything(), expect.anything(), MEETING, "offer-1", true);
    expect((await setTermsForTool(deps("host"), call, { checkFirst: true, durationMinutes: 45 })).ok).toBe(true);
    expect(writes).toContain("update app.email_meetings set");
  });

  it("lets the host settle a time it checks first", async () => {
    const result = await settleForTool(deps("host"), call, { start: "2026-12-16T10:00" });
    expect(result.ok).toBe(true);
    expect(offers.timeFits).toHaveBeenCalled();
    expect(booking.settleOffer).toHaveBeenCalledWith(expect.anything(), expect.anything(), MEETING, "offer-2", true);
  });

  it("gives a session that is no email meeting nothing", async () => {
    const other = { auth: { attributes: { audience: "host_setup" }, principalId: "host-1", principalType: "user" }, callId: "c", sessionId: "s" } as never;
    expect((await settleForTool(deps("host"), other, { offer: 1 })).ok).toBe(false);
    expect(booking.settleOffer).not.toHaveBeenCalled();
  });
});
