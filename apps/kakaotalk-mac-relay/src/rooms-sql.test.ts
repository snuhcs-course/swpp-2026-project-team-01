import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseRooms, ROOMS_SQL } from "./kakao-db.ts";

// ROOMS_SQL against a database with the columns it reads, as KakaoTalk for Mac
// keeps them. kakaocli returns each row as an array, as `values` does here.
function rooms(setup: string) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE NTChatRoom (chatId INTEGER, linkId INTEGER, type INTEGER, chatName TEXT, directChatMemberUserId INTEGER, displayMemberIds BLOB, activeMembersCount INTEGER, lastLogId INTEGER);
    CREATE TABLE NTUser (userId INTEGER, linkId INTEGER, displayName TEXT, friendNickName TEXT, nickName TEXT);
    CREATE TABLE NTChatMeta (chatId INTEGER, type INTEGER, content TEXT);
    CREATE TABLE NTChatMessage (logId INTEGER, chatId INTEGER, authorId INTEGER, type INTEGER, message TEXT, sentAt REAL);
    ${setup}
  `);
  const statement = db.prepare(ROOMS_SQL);
  statement.setReturnArrays(true);
  const rows = statement.all() as unknown as unknown[][];
  db.close();
  return parseRooms(rows);
}

describe("ROOMS_SQL", () => {
  it("takes a room's newest log ID from its messages when lastLogId lags, as after an invitation back", () => {
    const [back, usual, empty, unset] = rooms(`
      INSERT INTO NTChatRoom VALUES (100, 0, 1, '', 0, NULL, 6, 0), (200, 0, 1, '', 0, NULL, 3, 3987138697276073985), (300, 0, 1, '', 0, NULL, 3, 0), (400, 0, 1, '', 0, NULL, 3, NULL);
      INSERT INTO NTChatMessage VALUES (3987173301104339521, 100, 7, 0, '{"feedType":1}', 1796241786), (3987138697276073000, 200, 7, 1, 'hello', 1796240000), (5, 400, 7, 1, 'hello', 1796240000);
    `);
    // Only the invitation's feed line is stored, and lastLogId is still 0: the feed line's log ID, digit for digit.
    expect(back).toMatchObject({ chatId: "100", lastLogId: "3987173301104339521" });
    expect(usual).toMatchObject({ chatId: "200", lastLogId: "3987138697276073985" });
    expect(empty).toMatchObject({ chatId: "300", lastLogId: "0" });
    expect(unset).toMatchObject({ chatId: "400", lastLogId: "5" });
  });
});
