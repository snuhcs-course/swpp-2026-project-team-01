import type { Queryable } from "./database";
import { captureAfterCommit } from "./product-analytics";

// What happened to outbound messages, for product analytics: every row of
// app.imessage_outbox, app.email_deliveries and app.email_replies reports
// `queued` (or `suppressed`) when it is recorded, then once its final state:
// `accepted` (the provider or relay took it), `failed` or `rejected`,
// `uncertain` (it may have gone out) or `suppressed` (it was never sent). An
// SMS delivery report adds `delivered` or `delivery_failed`. So a message
// counts once whatever its retries, which job_processed counts apart. Sent
// after the writing transaction commits; never the text or the recipient.
export type OutboxStageRow = {
  readonly channel: string;
  readonly kind: string;
  readonly state: string;
  readonly failure_category: string | null;
};

// Each reporting statement ends `returning channel, kind, state, failure_category`.
export function reportOutboxStages(db: Queryable, rows: readonly OutboxStageRow[]) {
  for (const row of rows) {
    captureAfterCommit(db, {
      event: "message_send",
      properties: { category: row.failure_category, channel: row.channel, kind: row.kind, stage: row.state },
      subject: { kind: "anonymous", scope: "outbox" },
    });
  }
}
