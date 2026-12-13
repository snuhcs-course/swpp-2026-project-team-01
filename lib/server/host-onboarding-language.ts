import type { Queryable } from "./database";
import { savedSettingsOnce } from "./readiness";

export const HOST_LANGUAGE_QUESTION = "Which language would you like me to use? English or 한국어?";
export const HOST_INTRODUCTION = "Hi, I'm Thyme, your scheduling assistant. I'll help you set up your meeting availability.";
export const HOST_ONBOARDING_WELCOME = `${HOST_INTRODUCTION}\n\n${HOST_LANGUAGE_QUESTION}`;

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
