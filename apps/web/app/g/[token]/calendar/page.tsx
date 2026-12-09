import { googleMeetLink } from "@lib/server/channel-texts";
import { database } from "@lib/server/database";
import { bookedRoomMeeting, googleCalendarAddUrl } from "@lib/server/group-calendar-file";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CalendarAdd } from "@/app/_components/guest/calendar-add";

// A booked room meeting's calendar page (group-chat-scheduling design 23): the
// room's confirmation and the invitation email link here instead of to the
// file itself, which downloaded at a tap and surprised the owner. It shows the
// meeting and two ways to add it: Google Calendar's own add page, and the
// calendar file for any other calendar. Anything not booked is not found.
type Params = Promise<{ token: string }>;

export const metadata: Metadata = {
  referrer: "no-referrer",
  robots: { follow: false, index: false },
  title: "Add to calendar",
};

export default function Page({ params }: { readonly params: Params }) {
  return (
    <Suspense fallback={<p className="sr-only" role="status">Loading...</p>}>
      <Calendar params={params} />
    </Suspense>
  );
}

async function Calendar({ params }: { readonly params: Params }) {
  await connection();
  const { token } = await params;
  const meeting = await bookedRoomMeeting(database(), token);
  if (!meeting) notFound();
  return (
    <CalendarAdd
      fileUrl={`/g/${encodeURIComponent(token)}/calendar/ics`}
      googleUrl={googleCalendarAddUrl(meeting)}
      meeting={{
        end: meeting.end.toISOString(),
        joinUrl: googleMeetLink(meeting.joinUrl),
        language: meeting.language,
        place: meeting.place,
        purpose: meeting.purpose,
        start: meeting.start.toISOString(),
        timezone: meeting.timezone,
      }}
    />
  );
}
