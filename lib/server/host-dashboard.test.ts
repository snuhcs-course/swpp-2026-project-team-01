import { describe, expect, it } from "vitest";
import type { ConfirmedSettings } from "../contracts/setup";
import { type BookingRow, bookedEvent, openTimesOf, receivedEvent, validSettings } from "./host-dashboard";
import type { CalendarEvent } from "./google-calendar";

function row(overrides: Partial<BookingRow> = {}): BookingRow {
  return {
    state: "confirmed",
    calendar_id: "primary",
    contact_confirmed_email: "grace@example.com",
    contact_email: "grace@example.com",
    details: { linkPlan: { kind: "google_meet" }, location: null, mode: "online" },
    end_at: new Date("2026-11-20T01:30:00.000Z"),
    event_id: "abc12",
    evidence: { iCalUID: "uid@google.com", joinUrl: "https://meet.google.com/abc-defg-hij" },
    id: "booking-1",
    payload: { summary: "Project kickoff" },
    purpose: "Project kickoff",
    request_id: "request-1",
    requester_name: "Grace Hopper",
    start_at: new Date("2026-11-20T01:00:00.000Z"),
    ...overrides,
  };
}

describe("host dashboard booked meetings", () => {
  it.each(["reserved", "dispatching"] as const)("marks a %s booking as approved and still being added", (state) => {
    const event = bookedEvent(row({ state, payload: null, evidence: null }));
    expect(event).toMatchObject({ source: "thyme", state: "booking", title: "Approved meeting · Adding to Google Calendar" });
    expect(event.meeting?.requestId).toBe("request-1");
    expect(bookedEvent(row())).not.toHaveProperty("state");
  });

  it("carries an online meeting's length, mode, Meet link, guest and request", () => {
    const event = bookedEvent(row());
    expect(event).toMatchObject({ id: "thyme:booking-1", location: null, source: "thyme", title: "Project kickoff" });
    expect(event.meeting).toEqual({
      durationMinutes: 30,
      guest: { email: "grace@example.com", emailConfirmed: true, name: "Grace Hopper" },
      joinUrl: "https://meet.google.com/abc-defg-hij",
      mode: "online",
      purpose: "Project kickoff",
      requestId: "request-1",
    });
  });

  it("uses the requester's own link when Google returned none", () => {
    const event = bookedEvent(row({ details: { linkPlan: { kind: "requester_link", url: "https://zoom.us/j/1" }, mode: "online" }, evidence: { iCalUID: null } }));
    expect(event.meeting?.joinUrl).toBe("https://zoom.us/j/1");
  });

  it("gives an in-person meeting its place and no join link", () => {
    const event = bookedEvent(row({ details: { linkPlan: null, location: "Building 301", mode: "in_person" }, evidence: { joinUrl: "https://meet.google.com/x" }, payload: { summary: "Coffee" } }));
    expect(event.location).toBe("Building 301");
    expect(event.meeting).toMatchObject({ joinUrl: null, mode: "in_person" });
  });

  it("marks an unconfirmed guest address and falls back to a titled meeting", () => {
    const event = bookedEvent(row({ contact_confirmed_email: null, payload: null, purpose: null }));
    expect(event.title).toBe("Meeting booked by Thyme");
    expect(event.meeting?.guest.emailConfirmed).toBe(false);
    expect(event.meeting?.purpose).toBeNull();
  });
});

describe("host dashboard open times", () => {
  const seoul = (clock: string, day = "2026-12-08") => new Date(`${day}T${clock}:00+09:00`);
  const settings = {
    bufferAfterMinutes: 15,
    bufferBeforeMinutes: 15,
    conflictCalendars: [{ id: "primary", summary: "Me" }],
    durationMinutes: 30,
    noteExclusions: [],
    timezone: "Asia/Seoul",
    weeklyWindows: [{ end: "18:00", start: "09:00", weekday: "tuesday" }],
  } as unknown as ConfirmedSettings;
  const event = (id: string, from: string, to: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
    attendees: [], calendarId: "primary", iCalUID: null, end: { dateTime: seoul(to).toISOString() }, hasConferenceLink: false, id, location: null,
    recurringEventId: null, start: { dateTime: seoul(from).toISOString() }, status: "confirmed", summary: "Busy", transparency: null, updated: null, ...extra,
  });
  const day = { end: seoul("00:00", "2026-12-09"), start: seoul("00:00") };
  const iso = (from: string, to: string) => ({ end: seoul(to).toISOString(), start: seoul(from).toISOString() });

  it("leaves the hours minus busy time and bookings widened by the buffers, in whole meetings", () => {
    const booking = { end_at: seoul("16:00"), event_id: "booked", start_at: seoul("15:00") };
    expect(openTimesOf(settings, [event("a", "10:00", "11:00"), event("free", "12:00", "13:00", { transparency: "transparent" })], [booking], null, day, seoul("07:00")))
      .toEqual([iso("09:00", "09:45"), iso("11:15", "14:45"), iso("16:15", "18:00")]);
  });

  it("never opens time already past", () => {
    expect(openTimesOf(settings, [], [], null, day, seoul("12:05"))).toEqual([iso("12:15", "18:00")]);
    expect(openTimesOf(settings, [], [], null, day, seoul("00:00", "2026-12-10"))).toEqual([]);
  });

  it("shows no open times without complete confirmed settings", () => {
    expect(validSettings(null)).toBeNull();
    expect(validSettings({ ...settings, durationMinutes: 0 })).toBeNull();
    expect(validSettings({ ...settings, timezone: "Nowhere/Else" })).toBeNull();
    expect(validSettings({ ...settings, noteExclusions: undefined } as unknown as ConfirmedSettings)?.noteExclusions).toEqual([]);
  });
});

describe("host dashboard received requests", () => {
  it("draws a request awaiting a decision at its proposed time, never as a booking", () => {
    const event = receivedEvent({
      end_at: new Date("2026-11-25T06:00:00.000Z"),
      id: "request-9",
      purpose: "  Thesis feedback ",
      requester_name: "Ada Lovelace",
      start_at: new Date("2026-11-25T05:30:00.000Z"),
      state: "awaiting_host_approval",
    });
    expect(event).toEqual({
      allDay: false,
      end: "2026-11-25T06:00:00.000Z",
      id: "received:request-9",
      location: null,
      received: { purpose: "Thesis feedback", requestId: "request-9", requesterName: "Ada Lovelace" },
      source: "received",
      start: "2026-11-25T05:30:00.000Z",
      state: "awaiting_host_approval",
      title: "Request from Ada Lovelace",
    });
    expect(event.meeting).toBeUndefined();
  });

  it("names a requester without a name as Guest and drops an empty purpose", () => {
    const event = receivedEvent({ end_at: new Date(1), id: "r", purpose: " ", requester_name: null, start_at: new Date(0), state: "negotiating" });
    expect(event.title).toBe("Request from Guest");
    expect(event.received).toEqual({ purpose: null, requestId: "r", requesterName: "Guest" });
  });
});
