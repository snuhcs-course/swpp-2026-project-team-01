"use client";

import type { LocationAnswer, SetupFieldName, WeeklyWindow } from "@lib/contracts/setup";
import { CalendarClockIcon, PlugIcon, SettingsIcon, SlidersHorizontalIcon, UserRoundIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cleanHostNotes, HOST_NOTES_MAX_LENGTH } from "@lib/contracts/host-notes";
import { DeleteAccountCard } from "@/app/_components/delete-account-card";
import { ConnectedAgentsContent, HOST_GRANT_SOURCE } from "@/app/_components/connected-agents";
import { AssistantNotesField } from "@/app/_components/setup/assistant-notes-card";
import { describeLocation, missingFieldsText, waitingAnswerText, weeklyPreview } from "@/app/_components/setup/format";
import { TimezoneEditor } from "@/app/_components/setup/timezone-editor";
import { WeeklyWindowsEditor } from "@/app/_components/setup/weekly-windows-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { browserTimeZone, readSetupState, runSetupCommand, type SetupState } from "@/lib/setup/client";
import { cta } from "@/lib/analytics";

type Intake = { accepting: boolean; revision: number; confirmedWindows?: WeeklyWindow[] | null; confirmedTimezone?: string | null; handle?: string | null };

// /app?settings=account opens the dialog at the Delete account card, the link
// Thyme sends when a host asks to delete their account
// (self-service-account-deletion D6).
const SETTINGS_PARAM = "settings";

function editableLocation(answer: LocationAnswer | null | undefined) {
  return answer?.kind === "places" && answer.areas.length === 1 && answer.venue === null ? answer.areas[0] ?? "" : "";
}


// What the server did with a change of confirmed settings (setup-saved-change).
type SavedChange = "saved" | "not_ready" | "unchanged" | "incomplete" | "calendar_unavailable" | "destination_not_writable" | "not_saved";

function savedChangeNotice(savedChange: SavedChange | undefined) {
  if (savedChange === "saved") return "Saved. Guests now see your new settings.";
  if (savedChange === "unchanged" || savedChange === undefined) return "";
  if (savedChange === "calendar_unavailable") return "Your change is recorded, but Google Calendar could not be read, so guests still see your previous settings. Try again in a moment.";
  if (savedChange === "destination_not_writable") return "Your change is recorded, but bookings can no longer be added to your booking calendar. Choose another calendar so guests see your new settings.";
  if (savedChange === "incomplete") return "Your change is recorded, but guests still see your previous settings until you finish the settings below.";
  return "Your change is recorded, but guests still see your previous settings. Review and confirm the changes below.";
}

type AvailabilityEditor = "windows" | "timezone";
type AvailabilityChange = { field: "weeklyWindows"; value: WeeklyWindow[] } | { field: "timezone"; value: string };

// The zone Settings shows: a change waiting in the draft shows the zone the host
// just chose, as the windows do; otherwise the confirmed zone.
export function meetingTimeZone(pendingChanges: boolean, draftZone: string | null, confirmedZone: string | null) {
  return (pendingChanges ? draftZone : null) ?? confirmedZone ?? draftZone;
}

export function discardPrompt(editing: AvailabilityEditor) {
  return editing === "timezone" ? "Discard your unsaved time zone change?" : "Discard your unsaved window edits?";
}

// Available times in Settings: the meeting time zone and the weekly windows,
// each with its own editor, only one open at a time (settings-timezone).
export function AvailabilityCard({ busy, displayWindows, editing, onEdit, onSave, timezone, windows }: {
  readonly busy: boolean;
  readonly displayWindows: WeeklyWindow[] | null;
  readonly editing: AvailabilityEditor | null;
  readonly onEdit: (editor: AvailabilityEditor | null) => void;
  readonly onSave: (change: AvailabilityChange) => void;
  readonly timezone: string | null;
  readonly windows: WeeklyWindow[] | null;
}) {
  return (
    <section className="rounded-2xl bg-card p-4 sm:p-5" aria-label="Weekly availability">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">Available times</h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            <span>Meeting time zone: {timezone?.replaceAll("_", " ") ?? "Not set"}</span>
            {!editing ? <Button aria-label="Change meeting time zone" className="h-auto p-0 text-sm" disabled={busy} onClick={() => onEdit("timezone")} type="button" variant="link">Change</Button> : null}
          </p>
        </div>
        {!editing ? <Button disabled={busy} onClick={() => onEdit("windows")} size="sm" type="button" variant="outline">Edit times</Button> : null}
      </div>
      {editing === "timezone" ? (
        <div className="mt-3">
          <p className="mb-3 text-sm text-muted-foreground">Your available times keep their hours in the new time zone.</p>
          <TimezoneEditor initial={timezone} onCancel={() => onEdit(null)} onSave={(value) => onSave({ field: "timezone", value })} saving={busy} />
        </div>
      ) : editing === "windows" ? <WeeklyWindowsEditor compact initial={windows} onCancel={() => onEdit(null)} onSave={(value) => onSave({ field: "weeklyWindows", value })} saving={busy} /> : (
        <>
          {displayWindows ? (
            <div aria-label="Weekly available times" className="mt-3 grid grid-cols-1 gap-x-5 sm:grid-flow-col sm:grid-cols-2 sm:grid-rows-4">
              {weeklyPreview(displayWindows).map((day) => (
                <div className="grid min-w-0 grid-cols-[3.25rem_minmax(0,1fr)] gap-2 border-t border-border py-1.5 text-sm" key={day.weekday}>
                  <abbr className="font-medium no-underline" title={day.label}>{day.label.slice(0, 3)}</abbr>
                  <span className={`min-w-0 break-words ${day.ranges.length ? "" : "text-muted-foreground"}`}>{day.ranges.length ? day.ranges.join(", ") : "Unavailable"}</span>
                </div>
              ))}
            </div>
          ) : <p className="mt-3 text-sm text-muted-foreground">No confirmed windows yet.</p>}
        </>
      )}
    </section>
  );
}

export function HostSettingsDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<"availability" | "preferences" | "apps" | "account">("availability");
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [intake, setIntake] = useState<Intake | null>(null);
  // Only one editor is open at a time: the weekly windows or the time zone.
  const [editing, setEditing] = useState<"windows" | "timezone" | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [limitRaw, setLimitRaw] = useState("");
  const [locationRaw, setLocationRaw] = useState("");
  const [initialLocation, setInitialLocation] = useState("");
  const [focusDeletion, setFocusDeletion] = useState(false);
  const [focusWeeklyLimit, setFocusWeeklyLimit] = useState(false);
  const [notesRaw, setNotesRaw] = useState("");

  useEffect(() => {
    const url = new URL(window.location.href);
    const target = url.searchParams.get(SETTINGS_PARAM);
    if (target !== "account" && target !== "weekly-limit") return;
    url.searchParams.delete(SETTINGS_PARAM);
    window.history.replaceState(window.history.state, "", url);
    setFocusDeletion(target === "account");
    setFocusWeeklyLimit(target === "weekly-limit");
    setSection(target === "account" ? "account" : "preferences");
    setOpen(true);
  }, []);

  // An editor left open in Availability would keep Save changes disabled
  // elsewhere with no visible reason, so leaving the section closes it.
  function changeSection(next: typeof section) {
    if (next !== section) setEditing(null);
    setSection(next);
  }

  // Notes the host is typing survive a refresh after another setting's save.
  async function refresh(resetNotes = false) {
    const [nextSetup, response] = await Promise.all([
      readSetupState(browserTimeZone()),
      fetch("/api/host/settings", { cache: "no-store" }),
    ]);
    if (!response.ok) throw new Error("Settings could not be loaded.");
    setSetup(nextSetup);
    setIntake((await response.json()) as Intake);
    setLimitRaw(nextSetup.fields.weeklyLimit.proposed?.value?.toString() ?? "");
    const location = editableLocation(nextSetup.fields.location.proposed?.value);
    setLocationRaw(location);
    setInitialLocation(location);
    if (resetNotes) setNotesRaw(nextSetup.assistantNotes?.text ?? "");
  }

  // A saved change can put a waiting new handle live, so the Dashboard's booking
  // link is drawn again from the server (#673).
  function showSaved(savedChange: SavedChange | undefined) {
    setNotice(savedChangeNotice(savedChange));
    if (savedChange === "saved") router.refresh();
  }

  useEffect(() => {
    if (!open) return;
    void refresh(true).catch(() => setNotice("Settings could not be loaded. Close and try again."));
  }, [open]);

  // A ready host's change of windows or time zone is saved as the confirmed
  // setting at once (setup-saved-change, settings-timezone).
  async function saveAvailability(change: AvailabilityChange) {
    if (!setup) return;
    setBusy(true);
    const result = await runSetupCommand<{ revision: number; savedChange?: SavedChange }>({
      expectedRevision: setup.draft.revision,
      input: { action: "adjust", field: change.field, value: change.value },
      operation: "setup.update_draft",
      retryKey: crypto.randomUUID(),
    });
    setBusy(false);
    if (result.kind !== "ok") { setNotice(result.message); await refresh(); return; }
    setEditing(null);
    showSaved(result.result.savedChange);
    await refresh();
  }

  async function confirmSettings() {
    if (!setup) return;
    setBusy(true);
    const result = await runSetupCommand({
      expectedRevision: setup.draft.revision,
      input: { proposalHash: setup.proposalHash },
      operation: "setup.confirm_settings",
      retryKey: crypto.randomUUID(),
    });
    setBusy(false);
    setNotice(result.kind === "ok" ? "Your public schedule is updated." : result.message);
    if (result.kind === "ok") router.refresh();
    await refresh();
  }

  // Use this on a host answer waiting in the draft (a "You said" value): accepts
  // it, and once nothing else is missing the server puts the whole waiting change
  // live, a new handle included (setup-saved-change).
  async function acceptAnswer(field: SetupFieldName) {
    if (!setup) return;
    const proposed = setup.fields[field].proposed;
    if (!proposed) return;
    setBusy(true);
    const result = await runSetupCommand<{ revision: number; savedChange?: SavedChange }>({
      expectedRevision: setup.draft.revision,
      input: { action: "use_suggestion", field, shown: proposed.value },
      operation: "setup.update_draft",
      retryKey: crypto.randomUUID(),
    });
    setBusy(false);
    if (result.kind === "ok") showSaved(result.result.savedChange);
    else setNotice(result.message);
    await refresh();
  }

  async function savePreferences() {
    if (!setup) return;
    const rawLimit = limitRaw.trim();
    const limit = rawLimit === "" ? null : Number(rawLimit);
    const location = locationRaw.trim();
    if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 50)) {
      setNotice("Enter 1–50 meetings per week, or leave the field empty for no limit.");
      return;
    }
    if (location !== initialLocation && (location.length < 1 || location.length > 100)) {
      setNotice("Enter a preferred area or venue of up to 100 characters.");
      return;
    }

    const changes: { field: "weeklyLimit" | "location"; value: number | null | LocationAnswer }[] = [];
    if (limit !== (setup.fields.weeklyLimit.proposed?.value ?? null)) changes.push({ field: "weeklyLimit", value: limit });
    if (location !== initialLocation) changes.push({ field: "location", value: { kind: "places", areas: [location], venue: null } });
    if (changes.length === 0) return;

    setBusy(true);
    let revision = setup.draft.revision;
    let savedChange: SavedChange | undefined;
    for (const change of changes) {
      const result = await runSetupCommand<{ revision: number; savedChange?: SavedChange }>({
        expectedRevision: revision,
        input: { action: "adjust", field: change.field, value: change.value },
        operation: "setup.update_draft",
        retryKey: crypto.randomUUID(),
      });
      if (result.kind !== "ok") {
        setBusy(false);
        setNotice(result.message);
        await refresh();
        return;
      }
      revision = result.result.revision;
      savedChange = result.result.savedChange;
    }
    setBusy(false);
    showSaved(savedChange);
    await refresh();
  }

  // The notes for Thyme are saved at once and never need a confirmation
  // (host-preference-notes).
  async function saveNotes() {
    const notes = cleanHostNotes(notesRaw);
    if (notes.length > HOST_NOTES_MAX_LENGTH) {
      setNotice(`Keep the notes to ${HOST_NOTES_MAX_LENGTH} characters.`);
      return;
    }
    setBusy(true);
    const result = await runSetupCommand({
      expectedRevision: null,
      input: { notes },
      operation: "setup.save_assistant_notes",
      retryKey: crypto.randomUUID(),
    });
    setBusy(false);
    setNotice(result.kind === "ok" ? (notes.length > 0 ? "Saved. Thyme keeps these notes in mind with your guests." : "Saved. Thyme has no notes now.") : result.message);
    await refresh(result.kind === "ok");
  }

  async function setAccepting(accepting: boolean) {
    if (!intake) return;
    setBusy(true);
    try {
      const response = await fetch("/api/host/settings", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ accepting, revision: intake.revision, retryKey: crypto.randomUUID() }),
      });
      const body = await response.json() as Intake & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "This setting could not be saved.");
      setIntake({ ...intake, ...body });
      setNotice(accepting ? "New meeting requests are enabled." : "New meeting requests are paused.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "This setting could not be saved.");
      try { await refresh(); } catch { setNotice("This setting could not be saved. Close and try again."); }
    } finally { setBusy(false); }
  }

  const windows = setup?.fields.weeklyWindows.proposed?.value ?? null;
  const confirmedWindows = intake?.confirmedWindows ?? null;
  const displayWindows = setup?.pendingChanges && windows ? windows : confirmedWindows;
  const currentTimezone = meetingTimeZone(Boolean(setup?.pendingChanges), setup?.fields.timezone.proposed?.value ?? null, intake?.confirmedTimezone ?? null);
  const locationAnswer = setup?.fields.location.proposed?.value;
  const notesDirty = Boolean(setup && cleanHostNotes(notesRaw) !== (setup.assistantNotes?.text ?? ""));
  const preferenceDirty = Boolean(setup && (limitRaw.trim() !== (setup.fields.weeklyLimit.proposed?.value?.toString() ?? "") || locationRaw.trim() !== initialLocation));
  return (
    <Dialog onOpenChange={(next) => { if (!next && editing && !window.confirm(discardPrompt(editing))) return; if (!next) { setEditing(null); setFocusDeletion(false); } setOpen(next); }} open={open}>
      <DialogTrigger asChild>
        <Button aria-label="Settings" size="icon" title="Settings" type="button" variant="ghost"><SettingsIcon aria-hidden className="size-5" /></Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="flex h-[min(85dvh,760px)] max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden bg-card p-0 text-card-foreground sm:max-w-4xl">
        <DialogHeader className="shrink-0">
          <DialogTitle className="border-b border-border px-5 py-4">Settings</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav aria-label="Settings sections" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-secondary p-2 sm:w-48 sm:flex-col sm:overflow-visible sm:border-r sm:border-b-0 sm:p-3">
            <button aria-current={section === "availability" ? "page" : undefined} className={`flex min-h-10 flex-none items-center gap-1.5 rounded-lg px-2 text-left text-xs font-medium sm:gap-2 sm:px-3 sm:text-sm ${section === "availability" ? "bg-card text-foreground" : "text-muted-foreground hover:bg-card"}`} onClick={() => changeSection("availability")} type="button"><CalendarClockIcon aria-hidden className="size-4" />Availability</button>
            <button aria-current={section === "preferences" ? "page" : undefined} className={`flex min-h-10 flex-none items-center gap-1.5 rounded-lg px-2 text-left text-xs font-medium sm:gap-2 sm:px-3 sm:text-sm ${section === "preferences" ? "bg-card text-foreground" : "text-muted-foreground hover:bg-card"}`} onClick={() => changeSection("preferences")} type="button"><SlidersHorizontalIcon aria-hidden className="size-4" />Preferences</button>
            <button aria-current={section === "apps" ? "page" : undefined} className={`flex min-h-10 flex-none items-center gap-1.5 rounded-lg px-2 text-left text-xs font-medium sm:gap-2 sm:px-3 sm:text-sm ${section === "apps" ? "bg-card text-foreground" : "text-muted-foreground hover:bg-card"}`} onClick={() => changeSection("apps")} type="button"><PlugIcon aria-hidden className="size-4" />Connected apps</button>
            <button aria-current={section === "account" ? "page" : undefined} className={`flex min-h-10 flex-none items-center gap-1.5 rounded-lg px-2 text-left text-xs font-medium sm:gap-2 sm:px-3 sm:text-sm ${section === "account" ? "bg-card text-foreground" : "text-muted-foreground hover:bg-card"}`} onClick={() => changeSection("account")} type="button"><UserRoundIcon aria-hidden className="size-4" />Account</button>
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-secondary p-4 sm:p-5">
        {section === "apps" ? <ConnectedAgentsContent appsMode open={open && section === "apps"} source={HOST_GRANT_SOURCE} /> : <div className="flex flex-col gap-4">
          {setup && intake ? (
            <div className="flex flex-col gap-3">
              {section === "availability" ? <AvailabilityCard
                busy={busy}
                displayWindows={displayWindows}
                editing={editing}
                onEdit={setEditing}
                onSave={(change) => void saveAvailability(change)}
                timezone={currentTimezone}
                windows={windows}
              /> : null}
              {section === "preferences" ? <section className="space-y-4 rounded-2xl bg-card p-4 sm:p-5" aria-label="Meeting preferences">
                <h3 className="font-semibold">Meeting preferences</h3>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="font-medium" htmlFor="settings-weekly-limit">
                    Weekly meeting limit
                    <span className="block text-sm font-normal text-muted-foreground">Leave empty for no limit · 1–50</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <Input autoFocus={focusWeeklyLimit} className="h-10 w-16 bg-card text-center" disabled={busy} id="settings-weekly-limit" max={50} min={1} onChange={(event) => setLimitRaw(event.target.value)} type="number" value={limitRaw} />
                    <span className="text-sm text-muted-foreground">meetings / week</span>
                  </div>
                </div>
                <div>
                  <label className="font-medium" htmlFor="settings-location">Preferred meeting location</label>
                  <Input className="mt-2 bg-card" disabled={busy} id="settings-location" maxLength={100} onChange={(event) => setLocationRaw(event.target.value)} placeholder="Enter an area or venue" value={locationRaw} />
                  {locationAnswer && !editableLocation(locationAnswer) ? <p className="mt-1 text-sm text-muted-foreground">Current: {describeLocation(locationAnswer)}</p> : null}
                  <p className="mt-1 text-sm text-muted-foreground">Used when suggesting in-person meetings.</p>
                </div>
              </section> : null}
              {section === "preferences" ? <section className="space-y-3 rounded-2xl bg-card p-4 sm:p-5" aria-label="Notes for Thyme">
                <AssistantNotesField disabled={busy} id="settings-assistant-notes" onChange={setNotesRaw} value={notesRaw} />
                {notesDirty ? (
                  <Button disabled={busy || cleanHostNotes(notesRaw).length > HOST_NOTES_MAX_LENGTH} onClick={() => void saveNotes()} size="sm" type="button">
                    {busy ? "Saving..." : "Save notes"}
                  </Button>
                ) : null}
              </section> : null}
              {section === "account" ? <DeleteAccountCard focus={focusDeletion} handle={intake.handle ?? null} /> : null}
              {section === "availability" ? <section className="space-y-2 rounded-2xl bg-card p-5" aria-label="New requests">
                <label className="intake-toggle flex min-h-11 items-center justify-between gap-4 font-medium">
                  Accept new meeting requests
                  <span className="shrink-0">
                    <input aria-label="Accept new meeting requests" checked={intake.accepting} disabled={busy || !setup.readiness.ready} onChange={(event) => void setAccepting(event.target.checked)} type="checkbox" className="sr-only" />
                    <span aria-hidden="true" className="intake-switch" />
                  </span>
                </label>
                <p className="text-sm text-muted-foreground">{!setup.readiness.ready ? "Complete setup or reconnect your calendar before receiving requests." : intake.accepting ? "New guests can send requests." : "New requests are paused. Existing requests remain available."}</p>
              </section> : null}
              {setup.pendingChanges && setup.missingFields.length > 0 ? <section aria-label="Finish your change" className="space-y-3 rounded-2xl bg-card p-4 sm:p-5">
                <div>
                  <h3 className="font-semibold">Finish your change</h3>
                  <p className="mt-1 text-sm text-muted-foreground">Guests see your previous settings, and your previous link, until these have an answer.</p>
                </div>
                <ul className="space-y-2">
                  {setup.missingFields.map((field) => {
                    const answer = waitingAnswerText(field, setup.fields[field].proposed);
                    return (
                      <li className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2 text-sm" key={field}>
                        <span className="min-w-0">
                          <span className="font-medium">{missingFieldsText([field])}</span>
                          <span className="block text-muted-foreground">{answer ? `You said: ${answer}` : field === "handle" ? "Choose another handle with the pencil beside your booking link." : "Tell Thyme in the conversation."}</span>
                        </span>
                        {answer ? <Button aria-label={`Use ${answer} for ${missingFieldsText([field])}`} disabled={busy || editing !== null} onClick={() => void acceptAnswer(field)} size="sm" type="button">Use this</Button> : null}
                      </li>
                    );
                  })}
                </ul>
              </section> : null}
              {preferenceDirty || (setup.pendingChanges && setup.missingFields.length === 0) ? (
                <div className="flex items-center justify-between gap-3 px-1">
                  {preferenceDirty ? <Button disabled={busy || editing !== null} onClick={() => void savePreferences()} type="button">{busy ? "Saving..." : "Save changes"}</Button>
                    : <Button disabled={busy || editing !== null} onClick={() => void confirmSettings()} type="button" {...cta("host_confirm_settings")}>Review and confirm changes</Button>}
                </div>
              ) : null}
            </div>
          ) : <p role="status">Loading settings…</p>}
          {notice ? <p role="status" className="text-sm">{notice}</p> : null}
        </div>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
