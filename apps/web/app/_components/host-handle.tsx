"use client";

import type { SetupFieldName } from "@lib/contracts/setup";
import type { HandleAvailability } from "@lib/server/handles";
import { CheckIcon, CircleAlertIcon, CopyIcon, PencilIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { handleMessage, missingFieldsText } from "@/app/_components/setup/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { browserTimeZone, checkHandle, readSetupState, runSetupCommand } from "@/lib/setup/client";

type Check = { readonly handle: string; readonly availability: HandleAvailability | "checking" | "error" };

// Messages for a change the server recorded but could not put live
// (setup-saved-change), so the host knows the old link still works. A change
// waits on the whole draft, so `missing` names the required settings that still
// need an answer, which Settings lists with their Use this buttons.
export function notSavedMessage(savedChange: string | undefined, missing: readonly SetupFieldName[] = []) {
  if (savedChange === "calendar_unavailable") return "Your change is recorded, but Google Calendar could not be read, so your old link still works. Try again in a moment.";
  if (savedChange === "destination_not_writable") return "Your change is recorded, but your booking calendar can no longer be written to. Choose another calendar in Settings.";
  if (missing.length > 0) return `Your change is recorded, but your old link still works until you finish ${missingFieldsText(missing)}. Open Settings to finish it.`;
  return "Your change is recorded, but your old link still works. Review and confirm the changes in Settings.";
}

// The required settings the draft still lacks, or none when they can't be read.
async function readMissingFields(): Promise<readonly SetupFieldName[]> {
  try {
    return (await readSetupState(browserTimeZone())).missingFields;
  } catch {
    return [];
  }
}

// The host's public handle on the Dashboard, with an icon button that edits it.
// A ready host's change goes live at once, as every saved setting does.
export function HostHandle({ handle: initial, origin }: { readonly handle: string | null; readonly origin: string }) {
  const [handle, setHandle] = useState(initial);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(initial ?? "");
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const hintId = useId();
  const inputId = useId();
  const host = origin.replace(/^https?:\/\//, "");

  const candidate = value.trim().toLowerCase();
  const changed = candidate !== (handle ?? "");

  useEffect(() => {
    if (!open || !changed || candidate.length === 0) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setCheck({ availability: "checking", handle: candidate });
      checkHandle(candidate, controller.signal)
        .then((result) => setCheck({ availability: result.availability, handle: candidate }))
        .catch(() => {
          if (!controller.signal.aborted) setCheck({ availability: "error", handle: candidate });
        });
    }, 300);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, candidate, changed]);

  const current = check?.handle === candidate ? check.availability : null;
  const hint = !changed
    ? "This is your current handle."
    : candidate.length === 0
      ? "Enter a handle."
      : current === "checking" || current === null
        ? "Checking..."
        : current === "error"
          ? "The handle couldn't be checked right now."
          : current === "available"
            ? `Available. Your link: ${host}/${candidate}`
            : handleMessage(current);
  const invalid = changed && current !== null && current !== "checking" && current !== "available";
  const canSave = changed && current === "available" && !busy;

  async function save() {
    if (!canSave) return;
    setBusy(true);
    setError("");
    try {
      const state = await readSetupState(browserTimeZone());
      const result = await runSetupCommand<{ revision: number; savedChange?: string }>({
        expectedRevision: state.draft.revision,
        input: { action: "adjust", field: "handle", value: candidate },
        operation: "setup.update_draft",
        retryKey: crypto.randomUUID(),
      });
      if (result.kind !== "ok") {
        setError(result.message);
        return;
      }
      if (result.result.savedChange !== "saved") {
        const missing = result.result.savedChange === "incomplete" ? await readMissingFields() : [];
        setError(notSavedMessage(result.result.savedChange, missing));
        return;
      }
      setHandle(candidate);
      setCopyStatus("idle");
      setOpen(false);
    } catch {
      setError("Your handle could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const bookingLink = handle ? `${origin}/${handle}` : null;

  async function copyBookingLink() {
    if (!bookingLink) return;
    try {
      await navigator.clipboard.writeText(bookingLink);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  function changeOpen(next: boolean) {
    if (next) {
      setValue(handle ?? "");
      setCheck(null);
      setError("");
    }
    setOpen(next);
  }

  // Keep the booking link in one place on the Dashboard. The pencil edits its handle.
  return (
    <div className="hd-handle">
      <div className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl bg-card px-2 sm:gap-3 sm:px-3">
        <span className="shrink-0 whitespace-nowrap text-[10px] font-semibold tracking-wide text-muted-foreground sm:text-xs">YOUR BOOKING LINK</span>
        {bookingLink ? (
          <button aria-label="Copy booking link" className="flex min-h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 text-left hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:px-3" onClick={() => void copyBookingLink()} title={copyStatus === "copied" ? "Copied" : "Copy booking link"} type="button">
            <span className="hidden min-w-0 truncate font-mono text-sm sm:block">{bookingLink}</span>
            <span className="min-w-0 truncate font-mono text-xs sm:hidden">/{handle}</span>
            {copyStatus === "copied" ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : copyStatus === "failed" ? <CircleAlertIcon aria-hidden className="size-4 shrink-0 text-destructive" /> : <CopyIcon aria-hidden className="size-4 shrink-0" />}
          </button>
        ) : (
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">No handle yet.</p>
        )}
        <span aria-hidden className="h-6 w-px shrink-0 bg-border" />
        <Dialog onOpenChange={changeOpen} open={open}>
          <DialogTrigger asChild>
            <Button aria-label="Edit handle" className="size-10 shrink-0 text-muted-foreground" size="icon" title="Edit handle" type="button" variant="ghost">
              <PencilIcon aria-hidden className="size-4" />
            </Button>
          </DialogTrigger>
          <DialogContent className="gap-0 overflow-hidden bg-card p-0 text-card-foreground sm:max-w-md">
            <DialogHeader className="border-b border-border px-5 py-4">
              <DialogTitle>Edit handle</DialogTitle>
            </DialogHeader>
            <form
              className="flex flex-col gap-3 bg-secondary p-4 sm:p-5"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <DialogDescription className="text-sm text-muted-foreground">Guests book you at this link. The old link stops working once you save.</DialogDescription>
              <label className="text-xs font-semibold text-muted-foreground" htmlFor={inputId}>HANDLE</label>
              <div className="flex h-11 items-center rounded-md border border-input bg-card pl-3 focus-within:outline-2 focus-within:outline-offset-3 focus-within:outline-ring">
                <span className="shrink-0 text-sm text-muted-foreground">{host}/</span>
                <Input
                  aria-describedby={hintId}
                  aria-invalid={invalid ? true : undefined}
                  autoCapitalize="none"
                  autoComplete="off"
                  autoFocus
                  className="hd-handle-input h-full min-w-0 rounded-none border-0 bg-transparent pl-0.5 text-base shadow-none focus-visible:ring-0 md:text-base dark:bg-transparent"
                  disabled={busy}
                  id={inputId}
                  maxLength={64}
                  onChange={(event) => setValue(event.target.value)}
                  spellCheck={false}
                  value={value}
                />
              </div>
              <p aria-live="polite" className={`text-sm ${invalid ? "text-destructive" : "text-muted-foreground"}`} id={hintId} role={current === "taken" || current === "reserved" ? "alert" : undefined}>{hint}</p>
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
              <div className="flex justify-end gap-2">
                <Button disabled={busy} onClick={() => setOpen(false)} type="button" variant="ghost">Cancel</Button>
                <Button disabled={!canSave} type="submit">{busy ? "Saving..." : "Save"}</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>
      {bookingLink ? <span aria-live="polite" className="sr-only">{copyStatus === "copied" ? "Copied" : copyStatus === "failed" ? "Copy failed" : ""}</span> : null}
    </div>
  );
}
