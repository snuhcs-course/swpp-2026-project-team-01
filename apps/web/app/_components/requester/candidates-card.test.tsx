import type { RequesterCandidate } from "@lib/contracts/request";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RequesterCardContext } from "./cards";
import { CandidatesCard } from "./request-cards";

// The times card shows three of the evaluation's times at once (#496), in the
// evaluation's order, which the search has already spread across the range.

const SEOUL = "Asia/Seoul";
const candidate = (id: string, start: string, overrides: Partial<RequesterCandidate> = {}): RequesterCandidate => ({
  displayTimezone: SEOUL,
  durationMinutes: 30,
  end: new Date(Date.parse(start) + 30 * 60_000).toISOString(),
  id,
  linkPlan: { kind: "google_meet" } as RequesterCandidate["linkPlan"],
  location: null,
  mode: "online",
  start,
  unresolvedRequesterLeg: null,
  ...overrides,
});

// The search's spread order for a week: each day's first time, then seconds.
const SPREAD = [
  candidate("mon-1", "2026-11-30T01:00:00.000Z"),
  candidate("tue-1", "2026-12-01T01:00:00.000Z"),
  candidate("wed-1", "2026-12-02T01:00:00.000Z"),
  candidate("thu-1", "2026-12-03T01:00:00.000Z"),
  candidate("fri-1", "2026-12-04T01:00:00.000Z"),
  candidate("mon-2", "2026-11-30T03:00:00.000Z"),
  candidate("tue-2", "2026-12-01T03:00:00.000Z"),
  candidate("wed-2", "2026-12-02T03:00:00.000Z"),
  candidate("thu-2", "2026-12-03T03:00:00.000Z"),
];

function context(candidates: readonly RequesterCandidate[]): RequesterCardContext {
  return {
    bookingId: "booking",
    timezone: SEOUL,
    view: {
      canCancelChanges: false,
      evaluation: { candidates, failure: null, id: "e1", meetAvailable: true, state: "completed" },
      reopenedBy: null,
      request: { revision: 3, details: { purpose: "Coffee chat", durationMinutes: 30, mode: "online", language: "en" } },
    },
    run: async () => ({ ok: true }),
    refresh: async () => {},
    openDetails: () => {},
    closeDetails: () => {},
  } as unknown as RequesterCardContext;
}

const chooseLabels = (html: string) => [...html.matchAll(/aria-label="Choose this time: ([^"]+)"/g)].map((match) => match[1]!);

describe("the times card", () => {
  it("shows three of nine offered times, the first three of the spread order", () => {
    const html = renderToStaticMarkup(<CandidatesCard context={context(SPREAD)} />);
    const labels = chooseLabels(html);

    expect(html).toContain("Choose a time");
    expect(labels).toHaveLength(3);
    // One per day, not Monday's two times first.
    expect(labels.map((label) => label.split(" ")[0])).toEqual(["Monday", "Tuesday", "Wednesday"]);
    expect(html).toContain("Find other times");
  });

  it("lists the same three to tick and offer together", () => {
    const html = renderToStaticMarkup(<CandidatesCard context={context(SPREAD)} />);

    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
  });

  it("counts a trip-dependent time among the three", () => {
    const withTrip = [SPREAD[0]!, SPREAD[1]!, candidate("trip", "2026-12-02T01:00:00.000Z", { unresolvedRequesterLeg: "outbound" }), SPREAD[3]!];
    const html = renderToStaticMarkup(<CandidatesCard context={context(withTrip)} />);

    expect(chooseLabels(html)).toHaveLength(2);
    expect(html).not.toContain("Thursday");
  });

  it("shows every time when three or fewer are offered", () => {
    const html = renderToStaticMarkup(<CandidatesCard context={context(SPREAD.slice(0, 2))} />);

    expect(chooseLabels(html)).toHaveLength(2);
  });
});
