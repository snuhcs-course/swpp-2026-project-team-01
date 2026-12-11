"use client";

import { canCancel, canNameTime, EMAIL_MEETING_STATE_LABELS, type EmailMeetingAction, type EmailMeetingItem } from "@lib/contracts/email-meeting";
import { displayTime } from "@lib/contracts/timezone";
import { MailIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

// An email meeting in the /app Requests list (host-email-cc task 5.3;
// host-email-delegation: email meetings in /app): the Email tag, the
// attendees' display names, the state and the booked or agreed time, with
// Name this time while it waits for the host and Cancel while it is open.
// Nothing here shows a participant address.

export function EmailMeetingCard({
  item,
  onAction,
  timezone = item.timezone,
}: {
  readonly item: EmailMeetingItem;
  readonly onAction: (action: EmailMeetingAction) => Promise<string | null>;
  readonly timezone?: string;
}) {
  const [pending, setPending] = useState<EmailMeetingAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const time = item.booked ?? item.settled;
  const act = async (action: EmailMeetingAction) => {
    setPending(action);
    setError(await onAction(action));
    setPending(null);
  };

  return (
    <article aria-label={`Email meeting with ${item.attendees.join(", ")}`} className="flex w-full min-w-0 flex-col rounded-2xl bg-card px-5 py-4" data-email-meeting={item.id}>
      <span className="mb-3 flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary bg-card px-2.5 py-1 text-xs font-semibold text-primary">
          <MailIcon aria-hidden className="size-3.5" />
          Email
        </span>
        <span className={`text-xs font-semibold ${item.state === "awaiting_host" ? "text-[#c62828]" : item.state === "booked" ? "text-success" : "text-muted-foreground"}`}>
          {EMAIL_MEETING_STATE_LABELS[item.state]}
        </span>
      </span>
      <span className="text-base font-semibold">{item.attendees.length > 0 ? item.attendees.join(", ") : "Email meeting"}</span>
      {item.subject ? <span className="truncate text-sm text-body">{item.subject}</span> : null}
      <span className="mt-4 text-xs text-muted-foreground">
        {time ? `${item.booked ? "" : "Everyone agreed: "}${displayTime(new Date(time.start), timezone)}` : "Time not set yet"}
      </span>
      {canNameTime(item) || canCancel(item) ? (
        <span className="mt-4 flex flex-wrap gap-2">
          {canNameTime(item) ? (
            <Button disabled={pending !== null} onClick={() => void act("settle")} type="button">
              Name this time
            </Button>
          ) : null}
          {canCancel(item) ? (
            <Button disabled={pending !== null} onClick={() => void act("cancel")} type="button" variant="outline">
              Cancel
            </Button>
          ) : null}
        </span>
      ) : null}
      <span aria-live="polite" role="status">
        {error ? <span className="mt-2 block text-sm text-destructive">{error}</span> : null}
      </span>
    </article>
  );
}
