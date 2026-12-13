import { CommandError } from "./commands";
import type { Queryable } from "./database";

const DRAFT_WAITING_SQL = `(exists (select 1 from app.evaluations e where e.id = d.evaluation_id and e.request_revision = r.revision) and (d.state = 'checking' or (
  d.state = 'shared' and d.proposal_version = (select max(p.version) from app.proposals p where p.request_id = r.id)
  and not exists (select 1 from app.proposals p join app.agreements a on a.proposal_id = p.id
                  where p.request_id = r.id and p.version = d.proposal_version)
)))`;

// Request alias r. A private pending draft is not a sent change.
export const PENDING_HOST_BOOKING_CHANGE_SQL = `(r.state in ('gathering', 'negotiating')
  and exists (select 1 from app.bookings b where b.request_id = r.id and b.state = 'confirmed')
  and exists (select 1 from app.shared_change_drafts d where d.request_id = r.id and ${DRAFT_WAITING_SQL})
)`;

export async function pendingHostBookingChange(db: Queryable, requestId: string) {
  const [row] = await db<{ state: "checking" | "shared"; proposal_version: number | null }[]>`
    select d.state, d.proposal_version from app.requests r join app.shared_change_drafts d on d.request_id = r.id
    where r.id = ${requestId} and (${db.unsafe(PENDING_HOST_BOOKING_CHANGE_SQL)})
      and (${db.unsafe(DRAFT_WAITING_SQL)}) order by d.created_at desc limit 1
  `;
  return row ? { phase: row.state === "checking" ? "checking" as const : "awaiting_guest" as const, proposalVersion: row.proposal_version } : null;
}

export async function assertNoPendingHostBookingChange(db: Queryable, requestId: string) {
  if (await pendingHostBookingChange(db, requestId)) throw new CommandError("invalid_input", { reason: "awaiting_guest_change_decision" });
}

// Authority is the verified receiving host's exact share/evaluation, never a
// guest message, a guessed version, or merely the existence of a shared draft.
export async function authorizedHostShare(db: Queryable, requestId: string, version: number): Promise<string | null> {
  const [row] = await db<{ host_account_id: string }[]>`
    select r.host_account_id from app.requests r join app.shared_change_drafts d on d.request_id = r.id
    where r.id = ${requestId} and d.state = 'shared' and d.proposal_version = ${version}
      and d.proposal_version = (select max(p.version) from app.proposals p where p.request_id = r.id)
      and exists (select 1 from app.bookings b where b.request_id = r.id and b.state = 'confirmed')
      and exists (select 1 from app.proposals p where p.request_id = r.id and p.version = d.proposal_version and p.evaluation_id = d.evaluation_id)
      and exists (select 1 from app.command_outcomes c where c.resource_id = r.id::text
        and c.actor = 'host_account:' || r.host_account_id::text and c.operation = 'request.share_changes'
        and c.result->>'evaluationId' = d.evaluation_id::text)
    limit 1
  `;
  return row?.host_account_id ?? null;
}
