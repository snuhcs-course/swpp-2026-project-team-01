import type { Room } from "./kakao-db.ts";

// Which rooms the Mac relay may send to (host-kakaotalk-mac-relay designs 5
// and 6). `kakaocli send` opens the first chat-list row whose name label
// contains the given name, ignoring case, so a room is sendable only when no
// other room's name contains its name. A 1:1 room is also sendable only after
// the other person wrote in it, so the relay never writes first.

// The name the chat list shows for a room: a group's title, else the friend's name.
// An untitled group has no name of its own: its label lists members, and the
// relay never addresses it by name.
export function chatListName(room: Room) {
  return (room.kind === "group" ? room.chatName : room.chatName || room.memberNames[0] || "").trim();
}

// Names as kakaocli compares them (Swift's localizedCaseInsensitiveContains):
// NFC, lower case.
function folded(name: string) {
  return name.normalize("NFC").toLowerCase();
}

// Every name another room might be listed under.
function namesOf(room: Room) {
  return [room.chatName, ...room.memberNames].map((name) => name.trim()).filter((name) => name !== "");
}

// Whether a name picks this room and no other under kakaocli's rule.
export function nameIsUnique(room: Room, rooms: readonly Room[]) {
  const name = chatListName(room);
  if (!name) return false;
  const needle = folded(name);
  return !rooms.some((other) => other.chatId !== room.chatId && namesOf(other).some((candidate) => folded(candidate).includes(needle)));
}

// The 1:1 rooms a reply may go to: the other person wrote, and the name is unique.
export function sendableRooms(rooms: readonly Room[]) {
  return rooms.filter((room) => room.kind === "direct" && room.memberWrote && nameIsUnique(room, rooms));
}

// The group rooms a reply may go to (kakaotalk-group-conversations design 4): a
// titled group whose title no other room's name contains. An untitled group's
// label lists its members, so it cannot be addressed.
export function sendableGroupRooms(rooms: readonly Room[]) {
  return rooms.filter((room) => room.kind === "group" && room.chatName.trim() !== "" && nameIsUnique(room, rooms));
}

// The names an untitled group's chat-list label lists: its display members'
// names, or null when one has no name.
function labelNames(room: Room, users: ReadonlyMap<string, readonly string[]>) {
  const names = room.memberUserIds.map((userId) => users.get(userId)?.[0]?.trim() ?? "");
  return names.length > 0 && names.every((name) => name !== "") ? names : null;
}

// The label a room is listed under, for the room check (group-chat-scheduling
// design 10): a titled group's title, or an untitled group's display members'
// names in the database's order joined by ", ", or "" when a member has no
// name. The chat list shows an untitled group's names in an order of its own
// (sorted by name on 2026-11-30, not the database's), so this says only that
// the room has a label; `shownLabel` finds the label as the list shows it.
export function chatListLabel(room: Room, users: ReadonlyMap<string, readonly string[]>) {
  if (room.kind !== "group") return chatListName(room);
  if (room.chatName.trim()) return room.chatName.trim();
  return labelNames(room, users)?.join(", ") ?? "";
}

// The names of a label, whatever their order.
const sortedNames = (names: readonly string[]) => [...names].map((name) => name.normalize("NFC")).sort().join("\n");

// The label the chat list shows for a room, among the list's labels: a titled
// group's title, and for an untitled group the one label that lists exactly
// its display members' names, in any order. "" when the list shows no such
// label or two that differ, and then nothing is posted or left.
export function shownLabel(room: Room, users: ReadonlyMap<string, readonly string[]>, labels: readonly string[]) {
  if (room.kind !== "group" || room.chatName.trim()) return chatListLabel(room, users);
  const names = labelNames(room, users);
  if (!names) return "";
  const wanted = sortedNames(names);
  const shown = [...new Set(labels.filter((label) => sortedNames(label.split(", ")) === wanted))];
  return shown.length === 1 ? shown[0]! : "";
}

// The group rooms whose label lists the same names as this room's, in any
// order, this room included. A room with no text message, whose window the
// room check can tell apart only by showing none, is posted in only when it
// is the one (group-chat-scheduling design 14).
export function sameLabelRooms(room: Room, rooms: readonly Room[], users: ReadonlyMap<string, readonly string[]>) {
  const names = (candidate: Room) => sortedNames(chatListLabel(candidate, users).split(", "));
  const wanted = names(room);
  return rooms.filter((other) => other.kind === "group" && names(other) === wanted);
}

// The group rooms the relay can reach only through the room check: groups and
// not open chats, which the name rule cannot address (no title of their own,
// or a title another room's name contains), with a label to look for.
export function checkableGroupRooms(rooms: readonly Room[], users: ReadonlyMap<string, readonly string[]>) {
  const named = new Set(sendableGroupRooms(rooms).map((room) => room.chatId));
  return rooms.filter((room) => room.kind === "group" && !room.openChat && !named.has(room.chatId) && chatListLabel(room, users) !== "");
}

// The 1:1 rooms the name rule cannot address only because another room's
// names contain this room's name, such as an untitled group that lists the
// person (a host's room on 2026-12-11), while no other room's chat-list label
// is that name (host-kakaotalk-mac-relay design 5). The helper opens the one
// row listed under exactly that name; kakaocli, which picks a row whose label
// contains the name, is never used for them. The other person must have
// written (design 6). Open chats stay out.
export function labeledDirectRooms(rooms: readonly Room[], users: ReadonlyMap<string, readonly string[]>) {
  const named = new Set(sendableRooms(rooms).map((room) => room.chatId));
  return rooms.filter((room) => {
    if (room.kind !== "direct" || room.openChat || !room.memberWrote || named.has(room.chatId)) return false;
    const name = chatListName(room);
    if (!name) return false;
    const needle = folded(name);
    return !rooms.some((other) => other.chatId !== room.chatId && listedNames(other, users).some((candidate) => folded(candidate) === needle));
  });
}

// Every name another room's chat-list row might show alone: a 1:1 room's
// every name (the list may show a friend's nickname rather than the name the
// database gives first), a group's label, and every name of an untitled
// group's one display member. An untitled group of two or more lists them
// joined by ", ", which is never one name.
function listedNames(room: Room, users: ReadonlyMap<string, readonly string[]>) {
  const names = room.kind === "group" ? [chatListLabel(room, users)] : namesOf(room);
  if (room.kind === "group" && !room.chatName.trim() && room.memberUserIds.length === 1) names.push(...(users.get(room.memberUserIds[0]!) ?? []));
  return names.map((name) => name.trim()).filter((name) => name !== "");
}

// Whether the chat list shows exactly one label that is the name, case and
// form ignored (the room check's labeled 1:1 path, design 5).
export function listedOnce(name: string, labels: readonly string[]) {
  const needle = folded(name);
  return labels.filter((label) => folded(label.trim()) === needle).length === 1;
}

// The group rooms the account is in, for leave claims (design 7).
export function memberRooms(rooms: readonly Room[]) {
  return rooms.filter((room) => room.kind === "group");
}

// The most room IDs a claim or heartbeat lists; the service takes up to 3,000. A claim's lists cover different rooms, so together they stay under its 64 KB body limit for any account with fewer rooms than that.
export const MAX_LISTED_ROOMS = 1_500;

// Room IDs as the service takes them: non-negative decimals, sorted, capped.
export function sortedIds(rooms: readonly Room[]) {
  return rooms
    .map((room) => room.chatId)
    .filter((chatId) => /^\d{1,40}$/.test(chatId))
    .sort()
    .slice(0, MAX_LISTED_ROOMS);
}

// The chat-list check just before a send (design 5, check 2): exactly one
// label contains the name, and that label is the name.
export function chatListPicks(name: string, labels: readonly string[]) {
  const needle = folded(name);
  const matches = labels.filter((label) => folded(label).includes(needle));
  return matches.length === 1 && matches[0]!.trim() === name;
}
