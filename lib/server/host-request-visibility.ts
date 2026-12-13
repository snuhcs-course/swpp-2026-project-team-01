// Use with request alias r. Agreement history is immutable submission evidence:
// later changes must not make an already-submitted request disappear again.
// Samples are the host's own tutorial, not unfinished guest intake.
export const HOST_VISIBLE_REQUEST_SQL = `(
  r.is_sample or exists (
    select 1 from app.proposals submitted_proposal
    join app.agreements submitted_agreement on submitted_agreement.proposal_id = submitted_proposal.id
    where submitted_proposal.request_id = r.id
  )
)`;
