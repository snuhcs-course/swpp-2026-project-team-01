import type { EmailMeetingAction, EmailMeetingItem } from "@lib/contracts/email-meeting";
import { ChatRequestError } from "./discussion";

// Browser access to the host's email meetings in /app (host-email-cc task 5.3).

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as { code?: string; error?: string };
  if (!response.ok) throw new ChatRequestError(response.status, body.code ?? "unavailable", body.error ?? "Something went wrong. Try again.");
  return body as T;
}

export async function readEmailMeetings(signal?: AbortSignal) {
  return (await readJson<{ meetings: EmailMeetingItem[] }>(await fetch("/api/host/email-meetings", { cache: "no-store", signal }))).meetings;
}

export async function postEmailMeetingAction(meetingId: string, action: EmailMeetingAction) {
  const response = await fetch(`/api/host/email-meetings/${encodeURIComponent(meetingId)}`, {
    body: JSON.stringify({ action }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  return (await readJson<{ meeting: EmailMeetingItem | null }>(response)).meeting;
}
