import postgres from "postgres";

// Domain code reaches Postgres through the Supabase transaction pooler as the
// owner of the private `app` schema. The pooler forbids prepared statements, and
// session state is only ever set inside a transaction.
export type Database = postgres.Sql;
export type Transaction = postgres.TransactionSql;
export type Queryable = Database | Transaction;

let client: Database | undefined;

// Work that may run only once its transaction has committed, such as reporting
// what the transaction stored. A rolled-back transaction drops it.
const committed = new WeakMap<object, (() => void)[]>();

// Runs `task` after the transaction `db` belongs to commits, or at once when
// `db` is not a transaction this module began (the pool itself, or a savepoint,
// whose outer transaction it cannot see).
export function afterCommit(db: Queryable, task: () => void) {
  const pending = committed.get(db);
  if (pending) pending.push(task);
  else task();
}

export function createDatabase(url: string) {
  const sql = postgres(url, { prepare: false });
  const begin = sql.begin.bind(sql) as (options: string, run: (tx: Transaction) => unknown) => Promise<unknown>;
  // Every transaction keeps a list of after-commit tasks, run once it commits.
  sql.begin = (async (...args: [string, (tx: Transaction) => unknown] | [(tx: Transaction) => unknown]) => {
    const [options, run] = args.length === 2 ? args : ["", args[0]];
    const tasks: (() => void)[] = [];
    const result = await begin(options, (tx) => {
      committed.set(tx, tasks);
      return run(tx);
    });
    for (const task of tasks) {
      try {
        task();
      } catch {
        // An after-commit task never changes the committed result.
      }
    }
    return result;
  }) as Database["begin"];
  return sql;
}

export function database() {
  if (!client) {
    const url = process.env.DATABASE_URL;

    if (!url) {
      throw new Error("DATABASE_URL is not set.");
    }

    client = createDatabase(url);
  }

  return client;
}
