import type { RequestLanguage } from "../contracts/request";
import type { Queryable } from "./database";

// The language of the fixed replies in a linked conversation
// (channel-actions-in-words D4). Fixed replies are written in English and
// Korean, the languages the product ships; Thyme answers free text in any
// language. A message with Hangul is Korean and one with other letters is
// English. A message that says nothing about its language, such as a command
// word, a button tap or a link code, follows the conversation: the host's
// latest message to Thyme in any of their discussions, else English. An
// explicit language choice in the first input takes priority for new setup.

const HANGUL = /[가-힣]/;
const LETTER = /\p{L}/u;
const CHANNEL_PREFIX = /^\[(?:iMessage|WhatsApp|KakaoTalk|SMS)\] /;

export type ChannelLanguage = RequestLanguage;

// The language a text shows, or null when it shows none.
export function textLanguage(text: string | null | undefined): ChannelLanguage | null {
  const body = (text ?? "").replace(CHANNEL_PREFIX, "");
  if (HANGUL.test(body)) return "ko";
  return LETTER.test(body) ? "en" : null;
}

// The language of the host's conversation: their explicit first choice, else
// the language of their latest message to Thyme;
// `fallback` when they have written nothing Thyme can read a language from.
export async function hostConversationLanguage(q: Queryable, hostAccountId: string, fallback: ChannelLanguage = "en"): Promise<ChannelLanguage> {
  const [latest] = await q<{ message: string; first_message?: string }[]>`
    select i.message, first_value(i.message) over (order by i.accepted_at, i.id) as first_message from app.conversation_inputs i
    join app.discussions d on d.id = i.discussion_id
    where d.principal_type = 'host_account' and d.principal_id = ${hostAccountId}
    order by i.accepted_at desc, i.id desc
    limit 1
  `;
  return languageChoice(latest?.first_message) ?? languageChoice(latest?.message) ?? textLanguage(latest?.message) ?? fallback;
}

// A guest's latest message can be Korean even when their request started in an
// English browser. Use it for a fixed notice in the linked conversation;
// a guest who has not written yet keeps the request's recorded language.
export async function requesterConversationLanguage(q: Queryable, requestId: string, fallback: ChannelLanguage): Promise<ChannelLanguage> {
  const [latest] = await q<{ message: string }[]>`
    select i.message from app.conversation_inputs i
    join app.discussions d on d.id = i.discussion_id
    where d.principal_type = 'requester_request' and d.principal_id = ${requestId} and d.audience = 'requester'
    order by i.accepted_at desc, i.id desc
    limit 1
  `;
  return languageChoice(latest?.message) ?? textLanguage(latest?.message) ?? fallback;
}

// The language a reply to `text` takes: the text's own when it is not a command,
// else the host's conversation.
export async function replyLanguage(q: Queryable, hostAccountId: string | null, text: string | null, isCommand: boolean): Promise<ChannelLanguage> {
  const own = isCommand ? null : textLanguage(text);
  if (own) return own;
  return hostAccountId ? hostConversationLanguage(q, hostAccountId) : (textLanguage(text) ?? "en");
}

// Explicit first-turn choices, not arbitrary text that happens to contain a
// language name. The original message remains the durable conversation input.
export function languageChoice(text: string | null | undefined): ChannelLanguage | null {
  const body = (text ?? "").replace(CHANNEL_PREFIX, "").normalize("NFKC").trim().toLowerCase().replace(/[.!?。！]+$/u, "").trim();
  if (/^(?:(?:in|use|speak) )?english(?: please)?$/.test(body) || /^영어(?:로)?(?: 부탁(?:해요|드립니다)?| 해(?:줘|주세요))?$/.test(body)) return "en";
  if (/^(?:(?:in|use|speak) )?korean(?: please)?$/.test(body) || /^(?:한국어|한글)(?:로)?(?: 부탁(?:해요|드립니다)?| 해(?:줘|주세요))?$/.test(body)) return "ko";
  return null;
}
