import type { Transaction } from "./database";
import { imessageHash } from "./photon-receiver";
import type { TokenKey } from "./token-encryption";

// KakaoTalk user identities (group-chat-scheduling design 2, D2). The KakaoTalk
// for Mac relay reports each message's author as a KakaoTalk user ID. The
// service keeps only a keyed hash of it, in its own "kakaotalk-user:"
// namespace, apart from the room ID hashes that bindings and receipts use.
// A host's linked identity is learned from their own bound 1:1 room on the
// Mac relay: when their link code arrives through it, or with their next
// message there (a host bound while the phone relay was active). It ends with
// the binding (app.end_kakaotalk_linked_identity).

export function kakaotalkUserHash(key: TokenKey, userId: string) {
  return imessageHash(key, "sender", `kakaotalk-user:${userId}`);
}

// Records the user behind a bound 1:1 room as the binding host's linked
// identity. A link is the stronger proof: it takes the user ID over from a
// claimed identity, or an older linked one, on any account. A binding gives
// one user ID, so an earlier one of this binding goes.
export async function recordLinkedIdentity(
  tx: Transaction,
  identity: { readonly bindingId: string; readonly hostAccountId: string; readonly userHash: string },
) {
  await tx`delete from app.kakaotalk_identities where binding_id = ${identity.bindingId} and user_hash <> ${identity.userHash}`;
  await tx`
    insert into app.kakaotalk_identities (user_hash, host_account_id, kind, binding_id)
    values (${identity.userHash}, ${identity.hostAccountId}, 'linked', ${identity.bindingId})
    on conflict (user_hash) do update
    set host_account_id = excluded.host_account_id, kind = 'linked', binding_id = excluded.binding_id, updated_at = now()
    where (app.kakaotalk_identities.host_account_id, app.kakaotalk_identities.kind, app.kakaotalk_identities.binding_id)
      is distinct from (excluded.host_account_id, 'linked', excluded.binding_id)
  `;
}
