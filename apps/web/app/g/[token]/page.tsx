import { database } from "@lib/server/database";
import { doneCount, findGroupByToken } from "@lib/server/group-meetings";
import { PAINT_COOKIE, paintToken, readPaintedAnswer, ROOM_GOOGLE_COOKIE, roomBound, roomMemberLink, roomProgress, roomTerms } from "@lib/server/group-room-answers";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { GroupStart } from "@/app/_components/guest/guest-start";
import { RoomMeeting } from "@/app/_components/guest/room-meeting";

// A group meeting's shared link (group-scheduling: Shared link admits
// participants until full). It names the host and the meeting, then starts the
// participant's own request with Google; a full or closed group says so. An
// unknown token gets the neutral not-found page. The token is the only
// credential and is looked up by hash. A meeting started from a KakaoTalk
// group (a room binding) has the room meeting's link instead
// (group-chat-scheduling design 4): Google or painting by hand, the done
// count, and the device's own painted answer when it holds one. A browser
// that already continued with Google for the meeting skips that step: it goes
// straight to its own answer, which says the calendar is already connected
// (#552), with a link back here for anyone else at that browser.
type Params = Promise<{ token: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export const metadata: Metadata = {
  referrer: "same-origin",
  robots: { follow: false, index: false },
  title: "Group meeting",
};

export default function Page({ params, searchParams }: { readonly params: Params; readonly searchParams: Search }) {
  return (
    <Suspense fallback={<p className="sr-only" role="status">Loading...</p>}>
      <Group params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function rangeText(start: string, end: string, timeZone: string) {
  const format = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const day = (date: string) => format.format(new Date(`${date}T00:00:00Z`));
  return `${start === end ? day(start) : `${day(start)} to ${day(end)}`} (${timeZone})`;
}

async function Group({ params, searchParams }: { readonly params: Params; readonly searchParams: Search }) {
  await connection();
  const { token } = await params;
  const db = database();
  const group = await findGroupByToken(db, token);

  if (!group) notFound();

  if (await roomBound(db, group.id)) {
    const jar = await cookies();
    // ?other=1 is the way out for someone else at the same browser: the link
    // then shows its choices, and their Google return replaces the marker.
    const own = (await searchParams).other ? null : await roomMemberLink(db, group, jar.get(ROOM_GOOGLE_COOKIE)?.value);
    if (own) redirect(`/booking/${own}?google=already`);
    const device = paintToken(jar.get(PAINT_COOKIE)?.value);
    const [terms, progress, mine] = await Promise.all([roomTerms(db, group), roomProgress(db, group), readPaintedAnswer(db, group, device)]);
    return <RoomMeeting answeredWithGoogle={jar.has(ROOM_GOOGLE_COOKIE)} mine={mine} progress={progress} terms={terms} token={token} />;
  }

  const [host] = await db<{ display_name: string | null }[]>`
    select settings ->> 'displayName' as display_name from app.host_settings where host_account_id = ${group.host_account_id}
  `;
  const open = group.state === "collecting" && (await doneCount(db, group.id)) < group.participant_limit;

  return (
    <GroupStart
      group={{
        durationMinutes: group.duration_minutes,
        hostName: host?.display_name ?? "Your host",
        open,
        purpose: group.purpose,
        range: rangeText(group.range_start, group.range_end, group.timezone),
        token,
      }}
    />
  );
}
