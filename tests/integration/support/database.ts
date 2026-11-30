import { createDatabase } from "../../../lib/server/database";

// Integration tests run against the disposable local stack started by
// `supabase start`, never against a hosted project.
export const LOCAL_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

export function testDatabase() {
  const url = process.env.TEST_DATABASE_URL ?? LOCAL_DATABASE_URL;
  const { hostname } = new URL(url);
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error(`Integration tests run only against a local stack; TEST_DATABASE_URL names the host ${hostname}.`);
  }
  return createDatabase(url);
}

// Suites that run the agent's real model wrapper are bound by the USD 300
// service-wide window, which repeated local runs fill. They clear the current
// window of the disposable local database first; integration files run one at a
// time, so no other suite is reserving meanwhile.
export async function clearServiceWindow(db: ReturnType<typeof testDatabase>) {
  await db`
    delete from app.model_reservations
    where window_start = date_bin('24 hours', statement_timestamp(), timestamptz '2026-01-01 00:00:00+00')
  `;
}

// Suites that open many shared links count against the service-wide bound of
// new requests a day (CREATION_LIMITS.serviceDay), which repeated local runs
// fill. They first delete the disposable local database's creation records
// older than ten minutes. Records a run sharing the stack has just written
// stay, so a suite counting its own creations keeps them; a suite that reads
// the day's total and then relies on it (draft-requests' service bound) could
// still see it drop if this ran in between, which is why integration files run
// one at a time on a stack.
export async function clearCreationWindow(db: ReturnType<typeof testDatabase>) {
  await db`delete from app.request_creations where created_at < now() - interval '10 minutes'`;
}
