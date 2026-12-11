import { type ReplyRecipients, recipientEntries, senderHash } from "./agentmail";
import type { Queryable, Transaction } from "./database";
import { openToken, sealToken, type TokenKey } from "./token-encryption";

// The people of an email meeting (host-email-cc design 3). Each address is
// stored as the keyed hash it is matched by (the sender hash, which a host's
// google_identities.email_hash also uses) and a sealed copy it is written to,
// with its display name sealed beside it. The model sees only the label.

export const MEETING_ATTENDEE_LIMIT = 10;
export const MEETING_PEOPLE_LIMIT = 20;

export type PersonRole = "host" | "attendee" | "copied";

export type MeetingPerson = {
  readonly id: string;
  readonly role: PersonRole;
  readonly label: string;
  readonly addressHash: string;
  readonly address: string;
  readonly name: string | null;
  readonly timezone: string | null;
  readonly present: boolean;
};

export type NewPerson = { readonly address: string; readonly name: string | null };

export const personAddressContext = (meetingId: string) => `email_meeting_person:${meetingId}`;
export const personNameContext = (meetingId: string) => `email_meeting_person_name:${meetingId}`;

type PersonRow = {
  id: string;
  role: PersonRole;
  label: string;
  address_hash: string;
  address_ciphertext: string;
  name_ciphertext: string | null;
  sealed_key_id: string;
  timezone: string | null;
  present: boolean;
};

export async function readPeople(q: Queryable, keys: readonly TokenKey[], meetingId: string): Promise<MeetingPerson[]> {
  const rows = await q<PersonRow[]>`
    select id, role, label, address_hash, address_ciphertext, name_ciphertext, sealed_key_id, timezone, present
    from app.email_meeting_people where meeting_id = ${meetingId}
    order by case role when 'host' then 0 when 'attendee' then 1 else 2 end, joined_at, label
  `;
  return rows.map((row) => ({
    address: openToken(keys, { ciphertext: row.address_ciphertext, keyId: row.sealed_key_id }, personAddressContext(meetingId)),
    addressHash: row.address_hash,
    id: row.id,
    label: row.label,
    name: row.name_ciphertext
      ? openToken(keys, { ciphertext: row.name_ciphertext, keyId: row.sealed_key_id }, personNameContext(meetingId))
      : null,
    present: row.present,
    role: row.role,
    timezone: row.timezone,
  }));
}

// The next free label for a role: Attendee 1, Attendee 2, Copied 1, ...
function nextLabel(taken: ReadonlySet<string>, role: PersonRole) {
  if (role === "host") return "Host";
  const stem = role === "attendee" ? "Attendee" : "Copied";
  for (let n = 1; ; n += 1) if (!taken.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

export async function insertPerson(
  tx: Transaction,
  key: TokenKey,
  meetingId: string,
  role: PersonRole,
  person: NewPerson,
  taken: Set<string>,
) {
  const label = nextLabel(taken, role);
  taken.add(label);
  const address = sealToken(key, person.address, personAddressContext(meetingId));
  // Many clients repeat the address as the display name; it must not reach the model or /app.
  const name = person.name && !person.name.includes("@") ? sealToken(key, person.name, personNameContext(meetingId)) : null;
  const [row] = await tx<{ id: string }[]>`
    insert into app.email_meeting_people
      (meeting_id, role, address_hash, address_ciphertext, name_ciphertext, sealed_key_id, label)
    values (${meetingId}, ${role}, ${senderHash(key, person.address)}, ${address.ciphertext}, ${name?.ciphertext ?? null},
            ${address.keyId}, ${label})
    on conflict (meeting_id, address_hash) do nothing
    returning id
  `;
  return row?.id ?? null;
}

// Who a reply goes to (design 7): the host and the present attendees in To,
// the present copied people in Cc.
export function recipientsOf(people: readonly MeetingPerson[]): ReplyRecipients {
  return {
    cc: people.filter((person) => person.role === "copied" && person.present).map((person) => person.address),
    to: people.filter((person) => person.role !== "copied").map((person) => person.address),
  };
}

export async function meetingRecipients(q: Queryable, keys: readonly TokenKey[], meetingId: string) {
  return recipientsOf(await readPeople(q, keys, meetingId));
}

// The addresses one message names in To and Cc, less the inbox's.
export function namedAddresses(message: { readonly to?: readonly string[] | null; readonly cc?: readonly string[] | null }, inboxId: string) {
  const inbox = inboxId.toLowerCase();
  const to = recipientEntries(message.to).filter((entry) => entry.address !== inbox);
  const cc = recipientEntries(message.cc).filter((entry) => entry.address !== inbox && !to.some((other) => other.address === entry.address));
  return { cc, to };
}

// An accepted message changes the list (design 3): its To and Cc addresses not
// yet on the meeting are added as copied, up to the people limit; copied people
// it leaves out of its From, To and Cc are no longer present, and those it names
// again are. Returns whether an addition was turned away by the limit.
export async function updatePeopleFrom(
  tx: Transaction,
  key: TokenKey,
  meetingId: string,
  people: readonly MeetingPerson[],
  named: readonly NewPerson[],
  senderAddress: string,
) {
  const hashes = new Set([...named.map((entry) => senderHash(key, entry.address)), senderHash(key, senderAddress)]);
  const known = new Set(people.map((person) => person.addressHash));
  const taken = new Set(people.map((person) => person.label));
  let count = people.length;
  let overflow = false;

  for (const entry of named) {
    const hash = senderHash(key, entry.address);
    if (known.has(hash)) continue;
    if (count >= MEETING_PEOPLE_LIMIT) {
      overflow = true;
      continue;
    }
    known.add(hash);
    if (await insertPerson(tx, key, meetingId, "copied", entry, taken)) count += 1;
  }

  for (const person of people) {
    if (person.role !== "copied") continue;
    const present = hashes.has(person.addressHash);
    if (present !== person.present) {
      await tx`update app.email_meeting_people set present = ${present}, updated_at = now() where id = ${person.id}`;
    }
  }
  return overflow;
}

// The message text as the model may read it (design 7, D8): every address of a
// person of the meeting becomes that person's label, and any other address
// becomes [email], wherever it appears, a signature or quoted header included.
const ADDRESS = /(?:mailto:)?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function withoutAddresses(text: string, people: readonly Pick<MeetingPerson, "address" | "label">[]) {
  const labels = new Map(people.map((person) => [person.address.toLowerCase(), person.label]));
  return text.replace(ADDRESS, (match) => {
    const address = match.replace(/^mailto:/i, "").toLowerCase();
    return labels.get(address) ?? "[email]";
  });
}

// The header line a meeting input starts with: `From: Attendee 1 (Jane Kim)`.
export function inputHeader(person: Pick<MeetingPerson, "label" | "name">) {
  const name = person.name?.replace(ADDRESS, "[email]").replace(/[()\r\n]/g, " ").trim();
  return name ? `From: ${person.label} (${name})` : `From: ${person.label}`;
}
