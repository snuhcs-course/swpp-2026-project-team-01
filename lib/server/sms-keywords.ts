import { SMS_TEXTS } from "./channel-texts";
import type { Transaction } from "./database";
import { recordOutbound, SMS_KEYWORD_PREFIX } from "./imessage-outbox";
import { endSmsBindings } from "./sms";
import type { TokenKey } from "./token-encryption";

// SMS keywords (sms-channel design 7, D9). No provider answers them, so the
// service does, on the receipt and before any command or model turn, for every
// sender: host, guest, or neither. An opt-out ends every active SMS binding of
// the number, host and guest alike, and suppresses what is queued for them.
// Each keyword gets its fixed reply at most once a day per sender; the replies
// bypass the recipient's cap and count toward the phone's (imessage-outbox.ts).

export type SmsKeyword = "opt_out" | "help" | "start";

const OPT_OUT = new Set(["stop", "stopall", "unsubscribe", "cancel", "end", "quit", "unlink", "중지", "수신거부", "해지"]);
const HELP = new Set(["help", "도움말"]);

// The whole trimmed message in any case, with a trailing period or exclamation allowed.
export function smsKeyword(text: string | null): SmsKeyword | null {
  if (!text) return null;
  const word = text.normalize("NFKC").trim().replace(/[.!]+$/u, "").toLowerCase();
  if (OPT_OUT.has(word)) return "opt_out";
  if (HELP.has(word)) return "help";
  if (word === "start") return "start";
  return null;
}

const REPLY: Readonly<Record<SmsKeyword, string>> = { help: SMS_TEXTS.help, opt_out: SMS_TEXTS.optOut, start: SMS_TEXTS.start };

export async function handleSmsKeyword(
  tx: Transaction,
  tokenKey: TokenKey,
  receipt: { readonly id: string; readonly sender: string; readonly senderHash: string; readonly spaceId: string },
  keyword: SmsKeyword,
) {
  if (keyword === "opt_out") await endSmsBindings(tx, receipt.senderHash, "opted_out");

  const prefix = `${SMS_KEYWORD_PREFIX}${keyword}:`;
  const [recent] = await tx`
    select 1 from app.imessage_outbox
    where channel = 'sms' and recipient_hash = ${receipt.senderHash} and kind = 'command'
      and dedupe_key like ${`${prefix}%`} and created_at > now() - interval '1 day'
    limit 1
  `;
  if (recent) return "ignored" as const;
  await recordOutbound(tx, {
    channel: "sms",
    dedupeKey: `${prefix}${receipt.id}`,
    kind: "command",
    recipient: { address: receipt.sender, spaceId: receipt.spaceId },
    recipientHash: receipt.senderHash,
    text: REPLY[keyword],
    tokenKey,
  });
  return "command" as const;
}
