import type { Database, Transaction } from "../../../lib/server/database";

// Row locks a test holds in a transaction of its own, so that the code under
// test queues behind them in a known order, and a wait for that queue to form.
// Postgres grants a contended row lock to its waiters in the order they came,
// so holding the row, starting caller A, waiting until A waits, then starting
// B, makes A go first once the hold is released.

export type HeldLock = { readonly pid: number; release(): Promise<void> };

export async function holdLock(db: Database, lock: (tx: Transaction) => Promise<unknown>): Promise<HeldLock> {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let held!: (pid: number) => void;
  const ready = new Promise<number>((resolve) => {
    held = resolve;
  });
  const done = db.begin(async (tx) => {
    await lock(tx);
    const [row] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    held(row!.pid);
    await gate;
  });
  const pid = await Promise.race([ready, done.then(() => Promise.reject(new Error("The lock was not held.")))]);
  return {
    pid,
    release: async () => {
      open();
      await done;
    },
  };
}

// Waits until count other backends wait on the lock pid holds, directly or
// behind one another.
export async function waitForWaiters(db: Database, pid: number, count: number, timeoutMs = 10_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const [row] = await db<{ waiting: number }[]>`
      with recursive behind(pid) as (
        select ${pid}::int
        union
        select a.pid from pg_stat_activity a join behind b on b.pid = any(pg_blocking_pids(a.pid))
      )
      select count(*)::int - 1 as waiting from behind
    `;
    if (row!.waiting >= count) return;
    if (Date.now() > until) throw new Error(`Expected ${count} callers waiting behind the held lock; ${row!.waiting} were.`);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

// The promise's value, or "pending" if it has not settled within ms.
export function within<T>(promise: Promise<T>, ms = 5_000): Promise<T | "pending"> {
  return Promise.race([promise, new Promise<"pending">((resolve) => setTimeout(() => resolve("pending"), ms))]);
}
