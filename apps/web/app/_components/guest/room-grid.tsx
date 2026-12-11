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
// It is a phone first: a tap toggles one slot; pressing and holding a slot,
// then dragging, paints the block from that slot to the one under the finger
// (as when2meet does), while a swipe still scrolls; a mouse paints as soon as
// it is pressed and dragged. A drag that shrinks back gives the slots it
// leaves their earlier state, and a fast pointer that skips slots still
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

const LONG_PRESS_MS = 350;
const SLOP_PX = 8;

/** A calendar slot's event as the grid names it: up to five titles, and how many of its events they leave unnamed. */
export type SlotEvent = { readonly key: string; readonly titles: readonly string[]; readonly more: number; /** The event's own start and end, as the block says them under its titles. */ readonly time?: string };

// The "+N" after an event's names: the events its titles leave unnamed, or,
// with no title (the untitled label standing for one), any more.
function moreText(event: SlotEvent) {
  const rest = event.titles.length ? event.more : event.more - 1;
  return rest > 0 ? ` +${rest}` : "";
}

type Cell = { readonly row: number; readonly column: number };

type Drag = {
  readonly id: number;
  readonly anchor: Cell;
  // A press on a calendar event's slot: it toggles the event and paints nothing.
  readonly event?: string;
  readonly value: boolean;
  readonly x: number;
  readonly y: number;
  painting: boolean;
  // The painted slots when the drag began, which the block is drawn over.
  origin: ReadonlySet<string>;
  timer?: ReturnType<typeof setTimeout>;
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
  // The latest painted slots and change handler, for a long press that turns
  // into painting after this render.
  const latest = useRef({ onChange, painted });
  latest.current = { onChange, painted };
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

  // Once a long press has turned into painting, the finger paints instead of
  // scrolling the page.
  useEffect(() => {
    const node = table.current;
    if (!node) return;
    const hold = (event: TouchEvent) => {
      if (drag.current?.painting && event.cancelable) event.preventDefault();
    };
    node.addEventListener("touchmove", hold, { passive: false });
    return () => {
      node.removeEventListener("touchmove", hold);
      clearTimeout(drag.current?.timer);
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

  function begin(event: PointerEvent<HTMLTableElement>) {
    if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
    const anchor = cellAt(event.clientX, event.clientY);
    const slot = anchor ? slotOf(anchor) : null;
    if (anchor && canToggle(slot)) {
      // The event flips when the press ends where it began; a finger that
      // moves first is scrolling. On an event marked free the press can also
      // turn into painting part of it: a long press by touch, or a mouse
      // dragged to another slot.
      setFocus(anchor);
      if (event.pointerType !== "touch") cells.current.get(`${anchor.row}:${anchor.column}`)?.focus({ preventScroll: true });
      const pressed: Drag = { anchor, event: slot, id: event.pointerId, origin: painted, painting: false, value: true, x: event.clientX, y: event.clientY };
      if (!locked.has(slot)) {
        if (event.pointerType === "touch") {
          pressed.timer = setTimeout(() => {
            if (drag.current !== pressed) return;
            pressed.painting = true;
            pressed.origin = latest.current.painted;
            latest.current.onChange(block(pressed, anchor));
          }, LONG_PRESS_MS);
        } else {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }
      drag.current = pressed;
      return;
    }
    if (!anchor || !canPaint(slot)) return;
    setFocus(anchor);
    const base = { anchor, id: event.pointerId, origin: painted, value: !painted.has(slot), x: event.clientX, y: event.clientY };
    if (event.pointerType === "touch") {
      const pressed: Drag = { ...base, painting: false };
      pressed.timer = setTimeout(() => {
        if (drag.current !== pressed) return;
        pressed.painting = true;
        pressed.origin = latest.current.painted;
        latest.current.onChange(block(pressed, anchor));
      }, LONG_PRESS_MS);
      drag.current = pressed;
      return;
    }
    // A mouse or pen paints at once, and keeps painting outside the grid.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    cells.current.get(`${anchor.row}:${anchor.column}`)?.focus({ preventScroll: true });
    const pressed: Drag = { ...base, painting: true };
    drag.current = pressed;
    onChange(block(pressed, anchor));
  }

  function move(event: PointerEvent<HTMLTableElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    if (!current.painting) {
      // A mouse dragged off the slot of a freed event it pressed paints from there.
      if (current.event && event.pointerType !== "touch" && !locked.has(current.event)) {
        const to = cellAt(event.clientX, event.clientY);
        if (to && (to.row !== current.anchor.row || to.column !== current.anchor.column)) {
          current.painting = true;
          onChange(block(current, to));
        }
        return;
      }
      // A finger that moves before the long press is scrolling.
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > SLOP_PX) {
        clearTimeout(current.timer);
        drag.current = null;
      }
      return;
    }
    const to = cellAt(event.clientX, event.clientY);
    if (to) onChange(block(current, to));
  }

  function end(event: PointerEvent<HTMLTableElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    clearTimeout(current.timer);
    drag.current = null;
    if (current.event) {
      // A press that painted part of a freed event leaves the event as it is.
      if (event.type === "pointerup" && !current.painting) onToggleEvent?.(current.event);
      return;
    }
    // A quick tap toggles the one slot it touched.
    if (!current.painting && event.type === "pointerup") onChange(block(current, current.anchor));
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
