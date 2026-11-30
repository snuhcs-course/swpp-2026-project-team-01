"use client";

import type { HandleAvailability } from "@lib/server/handles";
import { PencilIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { handleMessage } from "@/app/_components/setup/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { browserTimeZone, checkHandle, readSetupState, runSetupCommand } from "@/lib/setup/client";

type Check = { readonly handle: string; readonly availability: HandleAvailability | "checking" | "error" };

// Messages for a change the server recorded but could not put live
// (setup-saved-change), so the host knows the old link still works.
function notSavedMessage(savedChange: string | undefined) {
  if (savedChange === "calendar_unavailable") return "Your change is recorded, but Google Calendar could not be read, so your old link still works. Try again in a moment.";
  if (savedChange === "destination_not_writable") return "Your change is recorded, but your booking calendar can no longer be written to. Choose another calendar in Settings.";
  return "Your change is recorded, but your old link still works. Review and confirm the changes in Settings.";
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
        setError(notSavedMessage(result.result.savedChange));
        return;
      }
      setHandle(candidate);
      setOpen(false);
    } catch {
      setError("Your handle could not be saved. Try again.");
    } finally {
      setBusy(false);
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

  return (
    <div className="hd-handle">
      {handle ? (
        <a className="hd-handle-link" href={`/${handle}`} rel="noreferrer" target="_blank">
          <span className="hd-handle-host">{host}/</span>
          <strong>{handle}</strong>
        </a>
      ) : (
        <span className="hd-handle-link hd-handle-empty">No handle yet</span>
      )}
      <Dialog onOpenChange={changeOpen} open={open}>
        <DialogTrigger asChild>
          <Button aria-label="Edit handle" className="size-8 text-muted-foreground" size="icon" type="button" variant="ghost">
            <PencilIcon aria-hidden className="size-4" />
          </Button>
        </DialogTrigger>
        <DialogContent className="bg-secondary text-card-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit handle</DialogTitle>
            <DialogDescription>Guests book you at this link. The old link stops working once you save.</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label className="sr-only" htmlFor={inputId}>Handle</label>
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
            <p aria-live="polite" className={`text-sm ${invalid ? "text-destructive" : "text-muted-foreground"}`} id={hintId}>{hint}</p>
            {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button disabled={busy} onClick={() => setOpen(false)} type="button" variant="ghost">Cancel</Button>
              <Button disabled={!canSave} type="submit">{busy ? "Saving..." : "Save"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
