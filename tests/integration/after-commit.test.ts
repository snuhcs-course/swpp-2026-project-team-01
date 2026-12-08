import { afterAll, afterEach, describe, expect, it } from "vitest";
import { afterCommit, createDatabase } from "../../lib/server/database";
import { captureAfterCommit, setAnalyticsSinkForTests } from "../../lib/server/product-analytics";

// Events about stored state are sent only once their transaction commits
// (lib/server/database.ts afterCommit). Needs only a Postgres at DATABASE_URL.
const db = createDatabase(process.env.DATABASE_URL!);

afterAll(async () => {
  await db.end();
});

afterEach(() => {
  setAnalyticsSinkForTests(undefined);
});

describe("afterCommit", () => {
  it("runs once the transaction commits, never before", async () => {
    const ran: string[] = [];
    await db.begin(async (tx) => {
      afterCommit(tx, () => ran.push("task"));
      await tx`select 1`;
      ran.push("body");
    });
    expect(ran).toEqual(["body", "task"]);
  });

  it("drops the work of a transaction that rolls back", async () => {
    const ran: string[] = [];
    await expect(
      db.begin(async (tx) => {
        afterCommit(tx, () => ran.push("task"));
        throw new Error("roll back");
      }),
    ).rejects.toThrow("roll back");
    expect(ran).toEqual([]);
  });

  it("keeps the committed result when a task throws, and runs the rest", async () => {
    const ran: string[] = [];
    const result = await db.begin(async (tx) => {
      afterCommit(tx, () => {
        throw new Error("task failed");
      });
      afterCommit(tx, () => ran.push("second"));
      return "committed";
    });
    expect(result).toBe("committed");
    expect(ran).toEqual(["second"]);
  });

  it("takes the options form of begin", async () => {
    const ran: string[] = [];
    await db.begin("read write", async (tx) => {
      afterCommit(tx, () => ran.push("task"));
    });
    expect(ran).toEqual(["task"]);
  });

  it("sends an analytics event only for a committed transaction", async () => {
    const sent: string[] = [];
    setAnalyticsSinkForTests({ capture: (message) => sent.push(message.event), flush: () => Promise.resolve() });
    await db
      .begin(async (tx) => {
        captureAfterCommit(tx, { event: "message_send", properties: { stage: "queued" }, subject: { kind: "anonymous", scope: "outbox" } });
        throw new Error("roll back");
      })
      .catch(() => undefined);
    expect(sent).toEqual([]);
    await db.begin(async (tx) => {
      captureAfterCommit(tx, { event: "message_send", properties: { stage: "queued" }, subject: { kind: "anonymous", scope: "outbox" } });
      expect(sent).toEqual([]);
    });
    expect(sent).toEqual(["message_send"]);
  });
});
