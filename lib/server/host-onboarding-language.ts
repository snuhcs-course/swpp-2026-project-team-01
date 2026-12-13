import type { Queryable } from "./database";
import { savedSettingsOnce } from "./readiness";
import { languageChoice } from "./channel-language";

export const HOST_LANGUAGE_QUESTION = "Which language would you like me to use? English or 한국어?";
export const HOST_INTRODUCTION = "Hi, I'm Thyme, your scheduling assistant. I'll help you set up your meeting availability.";
export const HOST_ONBOARDING_WELCOME = `${HOST_INTRODUCTION}\n\n${HOST_LANGUAGE_QUESTION}`;

export function firstCalendarStepKey(bindingId: string) {
  return `onboarding-calendar:${bindingId}`;
}

// The language choice is the first durable input for a new host. Its calendar
// step must be recorded before a completed scan may queue the hours question.
export async function firstCalendarStepPending(q: Queryable, hostAccountId: string, bindingId: string) {
  const [first] = await q<{ message: string; accepted_at: Date }[]>`
    select i.message, i.accepted_at from app.conversation_inputs i
    join app.discussions d on d.id = i.discussion_id
    where d.principal_type = 'host_account' and d.principal_id = ${hostAccountId}
    order by i.accepted_at, i.id limit 1
  `;
  if (!languageChoice(first?.message)) return false;
  const [step] = await q`
    select id from app.imessage_outbox
    where (kind = 'command' and dedupe_key = ${firstCalendarStepKey(bindingId)})
       or (kind = 'linked' and dedupe_key = ${`binding:${bindingId}`} and created_at > ${first!.accepted_at})
    limit 1
  `;
  return !step;
}

// Only brand-new conversations wait. A language answer is accepted by the
// existing receipt-keyed conversation pipeline, so retries share its durable
// first input; configured hosts and existing conversations are never restarted.
export async function awaitingHostLanguage(q: Queryable, hostAccountId: string): Promise<boolean> {
  if (await savedSettingsOnce(q, hostAccountId)) return false;
  const [input] = await q<{ id: string }[]>`
    select i.id from app.conversation_inputs i
    join app.discussions d on d.id = i.discussion_id
    where d.principal_type = 'host_account' and d.principal_id = ${hostAccountId}
    limit 1
  `;
  return !input;
}
