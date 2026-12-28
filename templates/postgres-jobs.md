---
title: "Template: Background Jobs in TypeScript"
version: "4.8.0"
updated: "2026-12-28"
tier: 2
---

# Background Jobs in TypeScript Template

Adds background jobs to a TypeScript server that already runs outside Cloudflare Workers and
already uses Postgres. Read [Queues and Background Jobs](../stack/messaging.md) first: a new
backend uses [Rust](rust-jobs.md), and a Worker uses [Cloudflare Queues](cloudflare-queues.md).

CI runs the tests on this page against a real Postgres. One of them kills a worker in the middle
of a job.

```bash
pnpm add pg-boss@^12.43.0 pg@^8.23.1 zod@^4.6.7
pnpm add -D @types/pg@^8.23.1 @types/node@^26.6.12 typescript@^7.0.2 vitest@^5.1.2
```

With Prisma, keep the Prisma client and replace the `db` option of `enqueueReceipt` with
`fromPrisma(transaction)`, which pg-boss exports. CI tests the `pg` version only.

pg-boss creates its tables in the `pgboss` schema when it starts.

## What happens to a job

| Event                                  | Result                                                     |
| -------------------------------------- | ---------------------------------------------------------- |
| The same job arrives twice             | One effect, because of the primary key in `receipts`       |
| The work fails                         | It runs again, and waits longer each time, up to 5 minutes |
| It fails after the last retry          | It moves to the `receipts-failed` queue                    |
| The message has an unknown format      | It moves to `receipts-failed`, without another attempt     |
| The work takes longer than 60 seconds  | The attempt fails                                          |
| Postgres restarts                      | The worker connects again and goes on                      |
| The worker receives `SIGTERM`          | It finishes the jobs that it started, and takes no other   |
| The worker dies in the middle of a job | Another worker runs the job in less than a minute          |
| The worker dies in the last attempt    | It moves to `receipts-failed`                              |

The defaults of pg-boss wait 15 minutes for a dead worker, and check only once a minute. The time
to recover is the heartbeat limit plus the interval between checks, so set both.

By default, pg-boss runs one job a second for each worker, because it takes one job in each check. The template takes
as many jobs as the pool has connections, and checks again at once while more jobs wait: more than 300 a second on our
computer, with a job that only writes one row. When you raise `max` in `src/worker.ts`, raise `CONCURRENCY` too.

A job may take 60 seconds, but `docker stop` kills the container after 10. Give it more time, or each deploy
interrupts jobs: `docker run --stop-timeout 70`, or `stop_grace_period: 70s` in Docker Compose.

pg-boss deletes a finished job after seven days.

Someone must watch `receipts-failed`. Alert when it is not empty, and when the oldest job in
`receipts` waits too long.

## Code

### `migrations/0001_receipts.sql`

```sql
create table orders (
    id uuid primary key
);

create table receipts (
    order_id uuid primary key references orders (id),
    sent_at timestamptz not null default now()
);
```

### `src/receipts.ts`

```ts
import type { Pool, PoolClient } from "pg";
import { type JobResult, PgBoss } from "pg-boss";
import { z } from "zod";

export const RECEIPTS = "receipts";
export const FAILED_RECEIPTS = "receipts-failed";

// Another worker takes the jobs of a dead one after HEARTBEAT plus the time to the next check.
const HEARTBEAT_SECONDS = 15;
const CHECK_SECONDS = 10;

const JOB_TIMEOUT_SECONDS = 60;
/** Jobs that one worker runs at the same time, and the connections that they need. */
export const CONCURRENCY = 4;

// Only an identifier: the worker reads the current data from the database.
const receiptJob = z.object({ version: z.literal(1), orderId: z.uuid() });
type ReceiptJob = z.infer<typeof receiptJob>;

/** Both the API and the worker call this at startup. */
export async function startJobs(connectionString: string): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString,
    max: 4,
    superviseIntervalSeconds: CHECK_SECONDS,
    monitorIntervalSeconds: CHECK_SECONDS,
  });
  boss.on("error", (error) => {
    // pg-boss can give an object that is not an `Error`, and `String` would hide its message.
    console.error({ event: "jobs_error", error: error.message });
  });
  await boss.start();
  await boss.createQueue(FAILED_RECEIPTS);
  await boss.createQueue(RECEIPTS, {
    retryLimit: 5,
    retryDelay: 1,
    retryBackoff: true,
    retryDelayMax: 300,
    expireInSeconds: JOB_TIMEOUT_SECONDS,
    heartbeatSeconds: HEARTBEAT_SECONDS,
    deadLetter: FAILED_RECEIPTS,
  });
  return boss;
}

/** Saves the job in the transaction of `client`, so both commit or neither does. */
export async function enqueueReceipt(
  boss: PgBoss,
  client: PoolClient,
  orderId: string,
): Promise<void> {
  const job: ReceiptJob = { version: 1, orderId };
  await boss.send(RECEIPTS, job, {
    db: { executeSql: (text, values) => client.query(text, values) },
  });
}

export async function workOnReceipts(boss: PgBoss, pool: Pool): Promise<void> {
  await boss.work(
    RECEIPTS,
    {
      perJobResults: true,
      pollingIntervalSeconds: 1,
      batchSize: CONCURRENCY,
      burstWhenBatchFull: true,
    },
    async (jobs): Promise<JobResult[]> =>
      Promise.all(
        jobs.map(async ({ id, data }): Promise<JobResult> => {
          const job = receiptJob.safeParse(data);
          // A job with another format can never succeed, so do not retry it.
          if (!job.success) {
            return { id, status: "deadletter", output: { error: "invalid" } };
          }
          try {
            await sendReceipt(pool, job.data.orderId);
            return { id, status: "completed" };
          } catch (error) {
            return { id, status: "failed", output: { error: String(error) } };
          }
        }),
      ),
  );
}

/** Waits for the jobs that already started, for as long as a job may take. */
export async function stopJobs(boss: PgBoss): Promise<void> {
  await boss.stop({ timeout: (JOB_TIMEOUT_SECONDS + 5) * 1000 });
}

/** Safe to repeat: the primary key keeps one receipt for each order. */
async function sendReceipt(pool: Pool, orderId: string): Promise<void> {
  await pool.query(
    "insert into receipts (order_id) values ($1) on conflict do nothing",
    [orderId],
  );
}
```

The pool of the API needs the `error` listener of `src/worker.ts` too. While a transaction holds a client, the pool
does not listen for it, so call `client.on("error", …)` before `begin`, and remove the listener before `release()`.
Otherwise, a connection that breaks there stops the API.

An external effect, such as an email, has no primary key. Send a key that the provider
remembers, such as `receipt-${orderId}`, and record the result after it.

### `src/database.ts`

Outside your own computer, the address ends with `?sslmode=verify-full`. Without the parameter, `pg` sends the password
and the data as plain text, even to a server that offers TLS. With your own certificate authority, add
`&sslrootcert=/path/to/ca.pem`.

The address can have only these two parameters, each one once. `pg` obeys others, and `?host=` sends the password to another
server. Remove `channel_binding` from the address that Neon shows, because `pg` does not use it.

The variable `NODE_TLS_REJECT_UNAUTHORIZED=0` makes Node accept any certificate, so the check also refuses it for a host
that is not in the two lists. The check runs once, so do not set the variable in your code. For your own certificate
authority, use `sslrootcert`.

```ts
import { Client } from "pg";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];
/** Hosts of a private network without TLS. Record the reason for each one. */
const PRIVATE_HOSTS: string[] = [];
const PARAMETERS = ["sslmode", "sslrootcert"];

/** Refuses a connection that somebody on the way could read or answer. */
export function checkDatabaseUrl(value: string | undefined): string {
  if (!value) throw new Error("DATABASE_URL is missing");
  // The error of `new URL` has the whole address, and Node writes it to the log with the password.
  const searchParams = URL.parse(value)?.searchParams;
  if (!searchParams) throw new Error("DATABASE_URL is not a valid address");
  const names = [...searchParams.keys()];
  // `pg` takes the last one of two, and `get` takes the first.
  const refused = names.some(
    (name, index) => !PARAMETERS.includes(name) || names.indexOf(name) < index,
  );
  if (refused) {
    // Not the name, because the end of a password with a "?" looks like one.
    throw new Error(
      `DATABASE_URL can have only ${PARAMETERS.join(" and ")}, each one once`,
    );
  }
  // `pg` does not read every address as `URL` does, so this asks `pg`. It does not connect.
  const { host, ssl } = new Client({ connectionString: value });
  const trusted = [...LOCAL_HOSTS, ...PRIVATE_HOSTS].includes(host);
  // With this variable, Node accepts any certificate when `pg` gives no option of its own.
  if (!trusted && process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    throw new Error("Remove NODE_TLS_REJECT_UNAUTHORIZED=0");
  }
  // Its types say that `ssl` is a boolean, and it is an object. With `verify-full`, `pg` puts no weaker option in it.
  // When `pg` does not understand the name of the parameter, it obeys the variable PGSSLMODE.
  const tls: unknown = ssl;
  const verified =
    typeof tls === "object" &&
    tls !== null &&
    !("rejectUnauthorized" in tls) &&
    searchParams.get("sslmode") === "verify-full";
  if (!trusted && !verified) {
    throw new Error("Add sslmode=verify-full to DATABASE_URL");
  }
  return value;
}
```

### `src/worker.ts`

```ts
import { Pool } from "pg";
import { checkDatabaseUrl } from "./database.ts";
import {
  CONCURRENCY,
  startJobs,
  stopJobs,
  workOnReceipts,
} from "./receipts.ts";

const connectionString = checkDatabaseUrl(process.env["DATABASE_URL"]);
const pool = new Pool({ connectionString, max: CONCURRENCY });
// Without this listener, the worker dies when Postgres closes a connection that nobody uses.
pool.on("error", (error) => {
  console.error({ event: "database_connection_lost", error: String(error) });
});
const boss = await startJobs(connectionString);
await workOnReceipts(boss, pool);

async function stop(): Promise<void> {
  await stopJobs(boss);
  await pool.end();
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void stop());
}
```

### `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2024",
    "module": "NodeNext",
    "types": ["node"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "rewriteRelativeImportExtensions": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src", "test"]
}
```

## Tests

### `test/database.test.ts`

```ts
import { inspect } from "node:util";
import { Client } from "pg";
import { expect, test, vi } from "vitest";
import { checkDatabaseUrl } from "../src/database.ts";

const remote = "postgres://user:postgres@db.example.com/app";

test.each(["", "?sslmode=prefer", "?sslmode=require", "?sslmode=verify-ca"])(
  "refuses a remote database with '%s'",
  (parameters) => {
    expect(() => checkDatabaseUrl(remote + parameters)).toThrow("verify-full");
  },
);

// Each one shows a safe address to `URL`, and `pg` does something else with it.
test.each([
  [
    "another host",
    "postgres://user@localhost/app?host=db.example.com",
    "can have only",
  ],
  ["no TLS", `${remote}?sslmode=verify-full&sslmode=disable`, "each one once"],
  [
    "any certificate",
    `${remote}?sslmode=verify-full&sslmode=no-verify`,
    "each one once",
  ],
  // With a space in the address, `pg` does not decode the name of the parameter.
  [
    "no TLS",
    "postgres://user:a b@db.example.com/app?ssl%6Dode=verify-full",
    "Add sslmode=verify-full",
  ],
])("refuses an address that gives %s: %s", (_, url, message) => {
  const { host, ssl } = new Client({ connectionString: url });
  expect({ host, ssl }).not.toEqual({ host: new URL(url).hostname, ssl: {} });
  expect(() => checkDatabaseUrl(url)).toThrow(message);
});

test.each([
  ["a port that is not a number", "", "localhost:port"],
  ["a password with a question mark", "1?", "localhost"],
])("the error for %s does not show the password", (_, start, host) => {
  const url = `postgres://user:${start}horse@${host}/app`;
  let result: unknown;
  try {
    result = checkDatabaseUrl(url);
  } catch (error) {
    result = error;
  }
  expect(inspect(result)).toContain("Error: DATABASE_URL");
  expect(inspect(result)).not.toContain("horse");
});

test("refuses an address that leaves the certificate to PGSSLMODE", () => {
  vi.stubEnv("PGSSLMODE", "no-verify");
  const url = "postgres://user:a b@db.example.com/app?ssl%6Dode=verify-full";
  expect(new Client({ connectionString: url }).ssl).toEqual({
    rejectUnauthorized: false,
  });
  expect(() => checkDatabaseUrl(url)).toThrow("sslmode=verify-full");
  vi.unstubAllEnvs();
});

test("refuses a remote database when Node accepts any certificate", () => {
  vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0");
  const url = `${remote}?sslmode=verify-full`;
  expect(() => checkDatabaseUrl(url)).toThrow("NODE_TLS_REJECT_UNAUTHORIZED");
  const local = "postgres://user:postgres@localhost/app";
  expect(checkDatabaseUrl(local)).toBe(local);
  vi.unstubAllEnvs();
});

test("refuses a parameter that it does not know", () => {
  const url = "postgres://user@localhost/app?hostaddr=192.0.2.1";
  expect(() => checkDatabaseUrl(url)).toThrow("sslmode and sslrootcert");
});

test("accepts a verified certificate, and your own computer", () => {
  for (const url of [
    `${remote}?sslmode=verify-full`,
    "postgres://postgres:postgres@localhost:5432/app",
    "postgres://postgres:postgres@[::1]:5432/app",
  ]) {
    expect(checkDatabaseUrl(url)).toBe(url);
  }
});
```

### `test/receipts.test.ts`

```ts
import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import type { PgBoss } from "pg-boss";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import * as jobs from "../src/receipts.ts";

// The tests use their own database, and drop it at the end.
const url = new URL(process.env["DATABASE_URL"] ?? "");
const admin = new Pool({ connectionString: url.href, max: 1 });
const database = `test_${randomUUID().replaceAll("-", "")}`;
url.pathname = database;
const connectionString = url.href;
const pool = new Pool({ connectionString });
const waiting = { timeout: 10_000, interval: 100 };
let boss: PgBoss;

beforeAll(async () => {
  await admin.query(`create database ${database}`);
  await pool.query(await readFile("migrations/0001_receipts.sql", "utf8"));
});
beforeEach(async () => {
  boss = await jobs.startJobs(connectionString);
  await boss.deleteAllJobs(jobs.RECEIPTS);
  await boss.deleteAllJobs(jobs.FAILED_RECEIPTS);
});
afterEach(() => boss.stop());
afterAll(async () => {
  await pool.end();
  await admin.query(`drop database ${database} with (force)`);
  await admin.end();
});

async function placeOrder(orderId: string, end: "commit" | "rollback") {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("insert into orders (id) values ($1)", [orderId]);
    await jobs.enqueueReceipt(boss, client, orderId);
    await client.query(end);
  } finally {
    client.release();
  }
}

async function count(sql: string, values: unknown[] = []): Promise<number> {
  const result = await pool.query<{ n: number }>(
    `select count(*)::int as n from ${sql}`,
    values,
  );
  return result.rows[0]?.n ?? 0;
}
const receipts = (orderId: string) =>
  count("receipts where order_id = $1", [orderId]);

function startWorker(): ChildProcess {
  const worker = spawn(process.execPath, ["src/worker.ts"], {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: connectionString,
      PGAPPNAME: "worker",
    },
  });
  // A test that fails must not leave its worker behind.
  onTestFinished(() => void worker.kill("SIGKILL"));
  return worker;
}
async function end(worker: ChildProcess, signal: NodeJS.Signals) {
  const exit = once(worker, "exit");
  worker.kill(signal);
  return exit;
}

test("saves the job only when the order commits", async () => {
  await placeOrder(randomUUID(), "rollback");
  expect(await count("pgboss.job where name = 'receipts'")).toBe(0);
  await placeOrder(randomUUID(), "commit");
  expect(await count("pgboss.job where name = 'receipts'")).toBe(1);
});

test("a repeated job has one effect", async () => {
  const orderId = randomUUID();
  await placeOrder(orderId, "commit");
  await boss.send(jobs.RECEIPTS, { version: 1, orderId });
  await jobs.workOnReceipts(boss, pool);
  await vi.waitFor(async () => {
    expect(
      await count("pgboss.job where name = 'receipts' and state = 'completed'"),
    ).toBe(2);
  }, waiting);
  expect(await receipts(orderId)).toBe(1);
});

test("a job that keeps failing moves to the failed queue", async () => {
  await boss.updateQueue(jobs.RECEIPTS, {
    retryLimit: 1,
    retryDelay: 0,
    retryBackoff: false,
  });
  // The order does not exist, so the foreign key rejects the receipt.
  await boss.send(jobs.RECEIPTS, { version: 1, orderId: randomUUID() });
  await jobs.workOnReceipts(boss, pool);
  await vi.waitFor(async () => {
    expect(await count("pgboss.job where name = 'receipts-failed'")).toBe(1);
  }, waiting);
  expect(
    await count("pgboss.job where name = 'receipts' and retry_count = 1"),
  ).toBe(1);
});

test("does not wait between jobs while more of them wait", async () => {
  await boss.insert(
    jobs.RECEIPTS,
    Array.from({ length: 100 }, () => ({ data: { version: 99 } })),
  );
  await jobs.workOnReceipts(boss, pool);
  // One job a second would take 100 seconds.
  await vi.waitFor(async () => {
    expect(await count("pgboss.job where name = 'receipts-failed'")).toBe(100);
  }, waiting);
});

test("an invalid job does not stop the others", async () => {
  const orderId = randomUUID();
  await boss.send(jobs.RECEIPTS, { version: 99 });
  await placeOrder(orderId, "commit");
  await jobs.workOnReceipts(boss, pool);
  await vi.waitFor(async () => {
    expect(await count("pgboss.job where name = 'receipts-failed'")).toBe(1);
    expect(await receipts(orderId)).toBe(1);
  }, waiting);
});

test("the worker goes on after the database closes its connection", async () => {
  const [before, after] = [randomUUID(), randomUUID()];
  const worker = startWorker();
  await placeOrder(before, "commit");
  await vi.waitFor(async () => {
    expect(await receipts(before)).toBe(1);
  }, waiting);
  const closed = await pool.query(
    `select pg_terminate_backend(pid) from pg_stat_activity
     where datname = current_database() and application_name = 'worker'`,
  );
  // pg-boss has another name for its own connections, and handles this itself.
  expect(closed.rowCount).toBe(1);
  await placeOrder(after, "commit");
  await vi.waitFor(async () => {
    expect(await receipts(after)).toBe(1);
  }, waiting);
  expect(await end(worker, "SIGTERM")).toEqual([0, null]);
}, 30_000);

test("another worker finishes the job of a killed one", async () => {
  const orderId = randomUUID();
  await placeOrder(orderId, "commit");

  // This lock holds the first worker in the middle of the job.
  const lock = await pool.connect();
  await lock.query("begin");
  await lock.query("lock table receipts in access exclusive mode");
  const first = startWorker();
  await vi.waitFor(async () => {
    expect(
      await count(
        "pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      ),
    ).toBe(1);
  }, waiting);
  await end(first, "SIGKILL");
  await lock.query("rollback");
  lock.release();

  const second = startWorker();
  await vi.waitFor(
    async () => {
      expect(
        await count(
          "pgboss.job where name = 'receipts' and state = 'completed' and retry_count = 1",
        ),
      ).toBe(1);
    },
    { timeout: 60_000, interval: 250 },
  );
  expect(await receipts(orderId)).toBe(1);
  // It stops by itself, because it finished its jobs.
  expect(await end(second, "SIGTERM")).toEqual([0, null]);
}, 80_000);
```
