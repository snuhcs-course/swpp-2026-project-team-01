import type { Database, Transaction } from "../../../lib/server/database";

// Row locks a test holds in a transaction of its own, so that the code under
// test queues behind them in a known order, and a wait for that queue to form.
// Postgres grants a contended row lock to its waiters in the order they came,
// so holding the row, starting caller A, waiting until A waits, then starting
// B, makes A go first once the hold is released.

export type HeldLock = { readonly pid: number; release(): Promise<void> };

// Takes the lock in a transaction that stays open until release(). A lock that
// cannot be taken within timeoutMs (lock_timeout) fails the test instead of
// hanging it.
export async function holdLock(db: Database, lock: (tx: Transaction) => Promise<unknown>, timeoutMs = 5_000): Promise<HeldLock> {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let held!: (pid: number) => void;
  const ready = new Promise<number>((resolve) => {
    held = resolve;
  });
  const done = db.begin(async (tx) => {
    await tx`select set_config('lock_timeout', ${`${timeoutMs}ms`}, true)`;
    await lock(tx);
    const [row] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    held(row!.pid);
    await gate;
  });
  const pid = await Promise.race([
    ready,
    done.then(
      () => Promise.reject(new Error("The lock was not held.")),
      (error: unknown) => Promise.reject(new Error(`The test could not take its lock within ${timeoutMs} ms: ${error instanceof Error ? error.message : String(error)}`)),
    ),
  ]);
  return {
    pid,
    release: async () => {
      open();
      await done;
    },
  };
}

function described(value: unknown) {
  if (value instanceof Response) return `HTTP ${value.status}`;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// Waits until count other backends wait on a row or transaction lock behind
// pid, directly or behind one another. A caller that settles first, which a
// caller meant to queue never does, ends the wait at once: with its own error
// when it failed, or with what it answered.
export async function waitForWaiters(db: Database, pid: number, count: number, callers: readonly Promise<unknown>[] = [], timeoutMs = 10_000) {
  const settled = callers.map((caller) => {
    const state: { done: boolean; failed: boolean; outcome: unknown } = { done: false, failed: false, outcome: undefined };
    caller.then(
      (value) => Object.assign(state, { done: true, outcome: value }),
      (error: unknown) => Object.assign(state, { done: true, failed: true, outcome: error }),
    );
    return state;
  });
  const until = Date.now() + timeoutMs;
  for (;;) {
    const [row] = await db<{ waiting: number }[]>`
      with recursive behind(pid) as (
        select ${pid}::int
        union
        select a.pid from pg_stat_activity a join behind b on b.pid = any(pg_blocking_pids(a.pid))
        where a.wait_event_type = 'Lock'
      )
      select count(*)::int - 1 as waiting from behind
    `;
    if (row!.waiting >= count) return;
    const early = settled.find((state) => state.done);
    if (early?.failed) throw early.outcome;
    if (early) throw new Error(`A caller finished without waiting behind the held lock: ${described(early.outcome)}`);
    if (Date.now() > until) throw new Error(`Expected ${count} callers waiting behind the held lock; ${row!.waiting} were.`);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

// Starts first, waits until it queues behind the held lock, then starts
// second and waits until it queues too, and releases the lock whatever
// happens. A caller's failure is reported here, never left unhandled.
export async function inOrder<A, B>(db: Database, held: HeldLock, first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> {
  let a: Promise<A> | undefined;
  let b: Promise<B> | undefined;
  try {
    a = first();
    a.catch(() => {});
    await waitForWaiters(db, held.pid, 1, [a]);
    b = second();
    b.catch(() => {});
    await waitForWaiters(db, held.pid, 2, [a, b]);
  } finally {
    await held.release();
  }
  return Promise.all([a, b]);
}

// The promise's value, or "pending" if it has not settled within ms.
export function within<T>(promise: Promise<T>, ms = 5_000): Promise<T | "pending"> {
  return Promise.race([promise, new Promise<"pending">((resolve) => setTimeout(() => resolve("pending"), ms))]);
}
