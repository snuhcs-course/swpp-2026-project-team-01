"use client";

import { gridClocks, rangeDays, ROOM_GRID_HOURS, slotStart } from "@lib/contracts/room-grid";
import { type CSSProperties, Fragment, type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import type { CellState, RoomCopy } from "./room-copy";
import "./room-grid.css";

// The painting grid of a room meeting's link (group-chat-scheduling design 4),
// drawn as when2meet draws its own and with the shape of cal.diy's weekly
// availability editor (packages/features/schedules/components/
// ScheduleComponent.tsx): the range's days as columns, 30-minute rows from
// 08:00 to midnight in the meeting's time zone, a sticky day header and hour
// axis, and every slot one of three states told apart by fill and pattern as
// well as colour: locked (a calendar busy time, a slate tint with a left bar), painted (ink blue)
// and free.
//
// It is a phone first: a tap toggles one slot, and a drag paints the block from
// the slot it began on to the one under the finger (as when2meet does), with
// no hold first. So a finger scrolls the page from anywhere else: the hour
// axis, the day row, a calendar event's block and all around the grid; and a
// painting finger near the edge of what is in view scrolls it along. A second
// finger, or the browser taking the touch, undoes the drag. A mouse paints as
// soon as it is pressed and dragged. A drag that shrinks back gives the slots
// it leaves their earlier state, and a fast pointer that skips slots still
// paints the whole block. Nothing depends on hover. The keyboard reaches it as
// one grid (one tab stop): the arrow keys move, Space or Enter toggles, and
// Shift with an arrow paints the slot it moves to as the one it leaves. Every
// slot is named with its day, time and state. The geometry never depends on
// what is painted, so busy times arriving change colours, not the layout.
//
// Where the page lets a calendar event be marked free (onToggleEvent, #552),
// a locked slot is still never painted, but a tap, a click, or Space or Enter
// on it hands the slot to the page, which flips every event that covers it.
// A slot whose events are all marked free is "freed": the soft surface with a
// slate ring, so it differs from free, painted and busy by shape, and the same
// tap turns it back.
//
// The page may also name each calendar slot's event (events): the one a press
// there would flip, with its titles. The first slot of each run of one event
// in a day's column shows them on one line, cut with an ellipsis, on a chip
// over the tint or the ring that stays inside that slot, so it never hides
// the next slot's focus outline or ring; it takes no pointer, no focus and no
// room, so painting, scrolling, the keyboard and the slot sizes are as before.
// Each slot's name says the titles before its state.

const SLOP_PX = 8;
// A painting finger this close to the edge of the rows in view scrolls them, at
// this speed: about four hours of the day a second.
const EDGE_PX = 40;
const SCROLL_PX_PER_MS = 0.24;

/** A calendar slot's event as the grid names it: up to five titles, and how many of its events they leave unnamed. */
export type SlotEvent = { readonly key: string; readonly titles: readonly string[]; readonly more: number; /** The event's own start and end, as the block says them under its titles. */ readonly time?: string };

// The "+N" after an event's names: the events its titles leave unnamed, or,
// with no title (the untitled label standing for one), any more.
function moreText(event: SlotEvent) {
  const rest = event.titles.length ? event.more : event.more - 1;
  return rest > 0 ? ` +${rest}` : "";
}

type Cell = { readonly row: number; readonly column: number };

const same = (one: Cell, other: Cell) => one.row === other.row && one.column === other.column;

type Drag = {
  readonly id: number;
  readonly anchor: Cell;
  // A press on a calendar event's slot: it toggles the event and paints nothing.
  readonly event?: string;
  readonly value: boolean;
  readonly x: number;
  readonly y: number;
  // A finger on a slot that takes paint: its moves paint and never scroll.
  readonly finger: boolean;
  // Where the pointer is now, and the slot the block reaches.
  at: { readonly x: number; readonly y: number };
  to: Cell;
  // A finger that has left its first slot: no tap any more.
  left: boolean;
  painting: boolean;
  // The painted slots when the drag began, which the block is drawn over.
  readonly origin: ReadonlySet<string>;
};

function endClock(clock: string) {
  const [hours, minutes] = clock.split(":").map(Number);
  const total = hours! * 60 + minutes! + 30;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Every slot of the grid, for turning spans into painted or locked slots. */
export function gridSlots(rangeStartDay: string, rangeEndDay: string, timeZone: string) {
  const slots: string[] = [];
  for (const day of rangeDays(rangeStartDay, rangeEndDay)) {
    for (const clock of gridClocks()) {
      const slot = slotStart(day, clock, timeZone);
      if (slot) slots.push(slot);
    }
  }
  return slots;
}

export function RoomGrid({
  describedBy,
  fromHour = ROOM_GRID_HOURS[0],
  disabled = false,
  events,
  freed,
  labels,
  locked,
  mode,
  onChange,
  onToggleEvent,
  painted,
  rangeEnd,
  rangeStart,
  timeZone,
}: {
  readonly rangeStart: string;
  readonly rangeEnd: string;
  readonly timeZone: string;
  readonly labels: RoomCopy;
  // busy: painting marks times the member can't make, over their calendar's
  // busy times; free: painting marks times they can make.
  readonly mode: "busy" | "free";
  readonly locked: ReadonlySet<string>;
  // Slots of calendar events the member marked as times they can make.
  readonly freed?: ReadonlySet<string>;
  readonly painted: ReadonlySet<string>;
  readonly onChange: (painted: ReadonlySet<string>) => void;
  // Given, a press on a locked or freed slot flips the events that cover it.
  readonly onToggleEvent?: (slot: string) => void;
  // Each calendar slot's event, the one a press there flips: a key that tells
  // events apart and the titles the block shows.
  readonly events?: ReadonlyMap<string, SlotEvent>;
  readonly disabled?: boolean;
  readonly describedBy?: string;
  // The first hour drawn (design 26): later than the grid's own for a meal, until the member asks for the rest.
  readonly fromHour?: number;
}) {
  const days = useMemo(() => rangeDays(rangeStart, rangeEnd), [rangeStart, rangeEnd]);
  const clocks = useMemo(() => gridClocks([fromHour, ROOM_GRID_HOURS[1]]), [fromHour]);
  const dayLabels = useMemo(() => days.map((day) => labels.day(day)), [days, labels]);
  // slots[row][column], null where a clock change skips the time.
  const slots = useMemo(() => clocks.map((clock) => days.map((day) => slotStart(day, clock, timeZone))), [clocks, days, timeZone]);
  const [focus, setFocus] = useState<Cell>({ column: 0, row: 0 });
  // One week is shown at a time, Monday to Sunday, so the grid never scrolls
  // sideways: `lead` is how many days of the first week come before the
  // range, and a week's days outside the range are empty columns.
  const lead = useMemo(() => (days[0] ? (new Date(`${days[0]}T00:00:00Z`).getUTCDay() + 6) % 7 : 0), [days]);
  const weeks = Math.max(1, Math.ceil((lead + days.length) / 7));
  const weekOf = (column: number) => Math.floor((column + lead) / 7);
  const [turned, setWeek] = useState(0);
  const week = Math.min(turned, weeks - 1);
  // The week's seven columns: a day of the range by its index, or null outside it.
  const shown = useMemo(() => Array.from({ length: 7 }, (_, place) => {
    const column = week * 7 + place - lead;
    return column >= 0 && column < days.length ? column : null;
  }), [days.length, lead, week]);
  const inWeek = shown.filter((column): column is number => column !== null);
  // Turning the week moves the grid's one tab stop into it, on the same row.
  function turn(to: number) {
    const next = Math.min(Math.max(to, 0), weeks - 1);
    setWeek(next);
    setFocus((current) => ({ column: Math.min(Math.max(next * 7 - lead, 0), days.length - 1), row: current.row }));
  }
  const cells = useRef(new Map<string, HTMLTableCellElement>());
  const table = useRef<HTMLTableElement>(null);
  const drag = useRef<Drag | null>(null);
  // A cell to focus after the week it is in has been drawn.
  const pending = useRef<string | null>(null);
  useEffect(() => {
    if (!pending.current) return;
    cells.current.get(pending.current)?.focus();
    pending.current = null;
  });
  // The latest render's painting, for the frames that scroll under a still finger.
  const latest = useRef(reach);
  latest.current = reach;
  const stateNames = labels.cell[mode];
  // Each calendar block: the slot that starts a run of one event in one state
  // down a day's column, and how many slots the run has. The block is drawn as
  // one shape over its slots, so an event reads as one thing, not as rows.
  // Without events the run is every calendar slot in a row of the same state.
  const blocks = useMemo(() => {
    const runs = new Map<string, number>();
    const markOf = (row: number, column: number) => {
      const slot = slots[row]?.[column];
      if (!slot) return null;
      const state = locked.has(slot) ? "locked" : freed?.has(slot) && !painted.has(slot) ? "freed" : null;
      return state ? `${state}:${events?.get(slot)?.key ?? ""}` : null;
    };
    for (let column = 0; column < days.length; column += 1) {
      let start: string | null = null;
      for (let row = 0; row < clocks.length; row += 1) {
        const mark = markOf(row, column);
        if (!mark) start = null;
        else if (start && markOf(row - 1, column) === mark) runs.set(start, runs.get(start)! + 1);
        else runs.set((start = slots[row]![column]!), 1);
      }
    }
    return runs;
  }, [clocks.length, days.length, events, freed, locked, painted, slots]);

  // A finger that began on a slot that takes paint never scrolls the page. The
  // slots' touch-action says so too; this covers the gaps between them.
  useEffect(() => {
    const node = table.current;
    if (!node) return;
    const hold = (event: TouchEvent) => {
      if (drag.current?.finger && event.cancelable) event.preventDefault();
    };
    node.addEventListener("touchmove", hold, { passive: false });
    return () => {
      node.removeEventListener("touchmove", hold);
      drag.current = null;
    };
  }, []);

  const slotOf = (cell: Cell) => slots[cell.row]?.[cell.column] ?? null;
  // A freed event's slot the member painted over is a painted slot like any
  // other: part of an event they marked free can still be a time they can't make.
  const isEvent = (slot: string | null | undefined): slot is string => Boolean(slot) && (locked.has(slot!) || (Boolean(freed?.has(slot!)) && !painted.has(slot!)));
  const canToggle = (slot: string | null | undefined): slot is string => Boolean(onToggleEvent) && !disabled && isEvent(slot);
  const canPaint = (slot: string | null | undefined): slot is string => Boolean(slot) && !locked.has(slot!) && !disabled;
  const stateOf = (slot: string): CellState => (locked.has(slot) ? "locked" : painted.has(slot) ? "painted" : freed?.has(slot) ? "freed" : "free");

  // The painted slots with the block from the drag's anchor to a cell set to
  // the drag's value, over what was painted when it began.
  function block(current: Drag, to: Cell) {
    const next = new Set(current.origin);
    for (let row = Math.min(current.anchor.row, to.row); row <= Math.max(current.anchor.row, to.row); row += 1) {
      for (let column = Math.min(current.anchor.column, to.column); column <= Math.max(current.anchor.column, to.column); column += 1) {
        const slot = slotOf({ column, row });
        if (!canPaint(slot)) continue;
        if (current.value) next.add(slot);
        else next.delete(slot);
      }
    }
    return next;
  }

  function cellAt(x: number, y: number): Cell | null {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-slot]");
    if (!element || !table.current?.contains(element)) return null;
    return { column: Number(element.dataset.column), row: Number(element.dataset.row) };
  }

  // Paints to the slot under a finger. One past the rows in view (over the send
  // bar, say) reaches the nearest slot still in view, toward where it began.
  function reach(current: Drag) {
    const { x, y } = current.at;
    const back = y > current.y ? -8 : 8;
    let to = cellAt(x, y);
    for (let at = y + back; !to && (current.y - at) * back >= 0; at += back) to = cellAt(x, at);
    if (!to || same(to, current.to)) return;
    current.painting = true;
    current.to = to;
    onChange(block(current, to));
  }

  // Which way a painting finger scrolls: 1 down, -1 up, 0 not at all. It does
  // once it has moved that way and the rows just past it are out of view or
  // covered, by the day row, the site header or the send bar.
  function pull(current: Drag) {
    const body = table.current?.tBodies[0]?.getBoundingClientRect();
    if (!body) return 0;
    const { x, y } = current.at;
    const way = Math.abs(y - current.y) > SLOP_PX ? Math.sign(y - current.y) : 0;
    const past = way > 0 ? Math.min(y + EDGE_PX, body.bottom - 4) : Math.max(y - EDGE_PX, body.top + 4);
    const seen = document.elementFromPoint(Math.min(Math.max(x, body.left + 4), body.right - 4), past);
    return seen && table.current!.contains(seen) && !seen.closest("thead") ? 0 : way;
  }

  function follow(current: Drag, before: number) {
    requestAnimationFrame((now) => {
      if (drag.current !== current) return;
      const way = pull(current);
      if (way) {
        const by = way * SCROLL_PX_PER_MS * Math.min(Math.max(now - before, 0), 50);
        // The grid's own box where it has one (a tablet), then the page.
        const box = table.current!.parentElement!;
        const top = box.scrollTop;
        box.scrollTop += by;
        if (box.scrollTop === top) window.scrollBy({ behavior: "instant", top: by });
        latest.current(current);
      }
      follow(current, now);
    });
  }

  function begin(event: PointerEvent<HTMLTableElement>) {
    if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
    // A second finger is no painting: it undoes the drag, and two fingers zoom.
    if (drag.current && drag.current.id !== event.pointerId) return undo();
    const touch = event.pointerType === "touch";
    const { clientX: x, clientY: y } = event;
    // A finger in the gap between slots is on the next one.
    const anchor = cellAt(x, y) ?? (touch ? cellAt(x + 2, y + 2) : null);
    const slot = anchor ? slotOf(anchor) : null;
    const flips = canToggle(slot);
    if (!anchor || !(flips || canPaint(slot))) return;
    setFocus(anchor);
    // An event flips when the press ends where it began. One marked free also
    // takes paint, once the press is dragged to another slot.
    const pressed: Drag = { anchor, at: { x, y }, event: flips ? slot : undefined, finger: touch && canPaint(slot), id: event.pointerId, left: false, origin: painted, painting: false, to: anchor, value: flips || !painted.has(slot!), x, y };
    drag.current = pressed;
    if (canPaint(slot)) {
      // It keeps painting outside the grid.
      if (!touch) event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (touch) return;
    cells.current.get(`${anchor.row}:${anchor.column}`)?.focus({ preventScroll: true });
    // A mouse or pen paints at once.
    if (flips) return;
    pressed.painting = true;
    onChange(block(pressed, anchor));
  }

  function move(event: PointerEvent<HTMLTableElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    current.at = { x: event.clientX, y: event.clientY };
    const moved = Math.hypot(event.clientX - current.x, event.clientY - current.y) > SLOP_PX;
    if (current.finger) {
      if (!current.left) {
        const on = cellAt(event.clientX, event.clientY);
        // Still on its first slot, it is a tap so far.
        if (!moved || (on && same(on, current.anchor))) return;
        current.left = true;
        follow(current, performance.now());
      }
      reach(current);
      return;
    }
    if (!current.painting && locked.has(current.event!)) {
      // A press on a busy event that moves is scrolling, or no press at all.
      if (moved) drag.current = null;
      return;
    }
    const to = cellAt(event.clientX, event.clientY);
    // A mouse dragged off the slot of a freed event it pressed paints from there.
    if (!to || (!current.painting && same(to, current.anchor))) return;
    current.painting = true;
    onChange(block(current, to));
  }

  function end(event: PointerEvent<HTMLTableElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    if (event.type !== "pointerup") return undo();
    drag.current = null;
    if (current.painting) return;
    // A press that ends where it began flips its event, or toggles its one slot.
    if (current.event) onToggleEvent?.(current.event);
    else onChange(block(current, current.anchor));
  }

  // Drops the drag and gives every slot it painted its earlier state.
  function undo() {
    const current = drag.current;
    drag.current = null;
    if (current?.painting) onChange(current.origin);
  }

  function toggle(cell: Cell, value: boolean) {
    const slot = slotOf(cell);
    if (!canPaint(slot) || painted.has(slot) === value) return;
    const next = new Set(painted);
    if (value) next.add(slot);
    else next.delete(slot);
    onChange(next);
  }

  function key(event: KeyboardEvent<HTMLTableElement>) {
    const here = slotOf(focus);
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (canToggle(here)) onToggleEvent?.(here);
      else if (here) toggle(focus, !painted.has(here));
      return;
    }
    const clamp = (value: number, size: number) => Math.min(Math.max(value, 0), size - 1);
    const steps: Record<string, readonly [number, number]> = {
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      ArrowUp: [-1, 0],
      PageDown: [4, 0],
      PageUp: [-4, 0],
    };
    let next: Cell | null = null;
    if (steps[event.key]) {
      const [down, across] = steps[event.key]!;
      next = { column: clamp(focus.column + across, days.length), row: clamp(focus.row + down, clocks.length) };
    } else if (event.key === "Home") next = { column: event.ctrlKey ? 0 : focus.column, row: 0 };
    else if (event.key === "End") next = { column: event.ctrlKey ? days.length - 1 : focus.column, row: clocks.length - 1 };
    if (!next) return;
    event.preventDefault();
    if (event.shiftKey && here && !isEvent(here)) toggle(next, painted.has(here));
    setFocus(next);
    // An arrow past the week's edge turns the week; the cell takes focus once it is drawn.
    if (weekOf(next.column) !== week) {
      setWeek(weekOf(next.column));
      pending.current = `${next.row}:${next.column}`;
    } else cells.current.get(`${next.row}:${next.column}`)?.focus();
  }

  const first = inWeek[0] ?? 0;
  const last = inWeek.at(-1) ?? 0;
  return (
    <>
      {weeks > 1 ? (
        <div className="rg-weeks">
          <button aria-label={labels.weekBefore} className="rg-turn" disabled={week === 0} onClick={() => turn(week - 1)} type="button">
            <span aria-hidden>‹</span>
          </button>
          <p aria-live="polite" className="rg-week">
            {dayLabels[first]!.short} – {dayLabels[last]!.short}
            <span className="sr-only"> {labels.weekOf(week + 1, weeks)}</span>
          </p>
          <button aria-label={labels.weekAfter} className="rg-turn" disabled={week === weeks - 1} onClick={() => turn(week + 1)} type="button">
            <span aria-hidden>›</span>
          </button>
        </div>
      ) : null}
    <div className="rg-scroll">
      <table
        aria-describedby={describedBy}
        aria-label={labels.grid}
        className="rg-table"
        data-disabled={disabled ? "" : undefined}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={key}
        onPointerCancel={end}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={end}
        ref={table}
        role="grid"
        style={{ "--rg-days": weeks > 1 ? 7 : days.length } as CSSProperties}
      >
        <thead>
          <tr>
            <th className="rg-corner" scope="col">
              <span className="sr-only">{labels.time}</span>
            </th>
            {(weeks > 1 ? shown : days.map((_, index) => index)).map((index, place) =>
              index === null ? (
                <th aria-hidden className="rg-out" key={`out-${place}`} scope="col" />
              ) : (
                <th abbr={dayLabels[index]!.long} key={days[index]} scope="col">
                  <span className="rg-weekday">{dayLabels[index]!.weekday}</span>
                  <span className="rg-date">{dayLabels[index]!.date}</span>
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {clocks.map((clock, row) => (
            <tr className={clock.endsWith(":00") ? "rg-hour" : undefined} key={clock}>
              <th scope="row">
                <span className={clock.endsWith(":00") ? "rg-clock" : "sr-only"}>{clock}</span>
              </th>
              {(weeks > 1 ? shown : days.map((_, index) => index)).map((column, place) => {
                if (column === null) return <td aria-hidden className="rg-cell rg-none" key={`out-${place}`} />;
                const day = days[column]!;
                const slot = slots[row]![column];
                if (!slot) return <td aria-disabled="true" className="rg-cell rg-none" key={day} role="gridcell" />;
                const state = stateOf(slot);
                const toggles = canToggle(slot);
                const event = isEvent(slot) ? events?.get(slot) : undefined;
                const named = Boolean(event && blocks.has(slot));
                return (
                  <td
                    aria-disabled={(state === "locked" && !toggles) || disabled ? "true" : undefined}
                    aria-label={`${dayLabels[column]!.long} ${clock}–${endClock(clock)}, ${event ? `${event.titles.length ? event.titles.join(", ") : labels.answer.untitled}${moreText(event)}, ` : ""}${stateNames[state]}${toggles ? `, ${state === "locked" ? labels.cellToggle : labels.cellUndo}` : ""}`}
                    aria-selected={state === "painted"}
                    className={`rg-cell rg-${state}${toggles ? " rg-toggle" : ""}${named ? " rg-named" : ""}`}
                    data-column={column}
                    data-row={row}
                    data-slot={slot}
                    key={day}
                    ref={(node) => {
                      if (node) cells.current.set(`${row}:${column}`, node);
                      else cells.current.delete(`${row}:${column}`);
                    }}
                    role="gridcell"
                    // The whole name and time on a pointer's hover, for a block too short to show them.
                    title={event ? `${event.titles.length ? event.titles.join(", ") : labels.answer.untitled}${moreText(event)}${event.time ? ` ${event.time}` : ""}` : undefined}
                    // The run's length, for the block's height and the room its label may take.
                    style={blocks.has(slot) ? ({ "--rg-span": blocks.get(slot) } as CSSProperties) : undefined}
                    tabIndex={focus.row === row && focus.column === column ? 0 : -1}
                  >
                    {blocks.has(slot) ? (
                      <span aria-hidden className={`rg-block rg-block-${state}`} />
                    ) : null}
                    {event && named ? (
                      // Each title isolated, so one written right to left cannot reorder the others.
                      <span aria-hidden className="rg-label">
                        <span className="rg-title">
                        {event.titles.length
                          ? event.titles.map((title, index) => (
                              <Fragment key={index}>
                                {index ? ", " : ""}
                                <bdi>{title}</bdi>
                              </Fragment>
                            ))
                          : labels.answer.untitled}
                        {moreText(event)}
                        </span>
                        {event.time ? <span className="rg-time">{event.time}</span> : null}
                      </span>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}
