import { database } from "@lib/server/database";
import { doneCount, findGroupByToken } from "@lib/server/group-meetings";
import { PAINT_COOKIE, paintToken, readPaintedAnswer, ROOM_GOOGLE_COOKIE, roomBound, roomProgress, roomTerms } from "@lib/server/group-room-answers";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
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
// count, and the device's own painted answer when it holds one.
type Params = Promise<{ token: string }>;

export const metadata: Metadata = {
  referrer: "same-origin",
  robots: { follow: false, index: false },
  title: "Group meeting",
};

export default function Page({ params }: { readonly params: Params }) {
  return (
    <Suspense fallback={<p className="sr-only" role="status">Loading...</p>}>
      <Group params={params} />
    </Suspense>
  );
}

function rangeText(start: string, end: string, timeZone: string) {
  const format = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const day = (date: string) => format.format(new Date(`${date}T00:00:00Z`));
  return `${start === end ? day(start) : `${day(start)} to ${day(end)}`} (${timeZone})`;
}

async function Group({ params }: { readonly params: Params }) {
  await connection();
  const { token } = await params;
  const db = database();
  const group = await findGroupByToken(db, token);

  if (!group) notFound();

  if (await roomBound(db, group.id)) {
    const jar = await cookies();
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
