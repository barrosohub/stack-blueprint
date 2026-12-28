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

| Event                                                   | Result                                                                  |
| ------------------------------------------------------- | ----------------------------------------------------------------------- |
| The same job arrives twice                              | One effect, because of the primary key in `receipts`                    |
| The work fails                                          | It runs again, [for a day](#how-long-a-job-tries)                       |
| It fails after the last retry                           | It moves to the `receipts-failed` queue, and stays there for a year     |
| The message has an unknown format                       | It moves to `receipts-failed`, without another attempt                  |
| The work takes longer than 60 seconds                   | The attempt fails. The worker takes no other job until the code returns |
| A query takes 10 seconds, or the connection goes silent | The attempt fails, and the worker goes on                               |
| Postgres restarts                                       | The worker connects again and goes on                                   |
| The worker receives `SIGTERM`                           | It finishes the jobs that it started, and takes no other                |
| The worker dies in the middle of a job                  | Another worker runs the job in less than a minute                       |
| The worker dies in the last attempt                     | It moves to `receipts-failed`                                           |

The defaults of pg-boss wait 15 minutes for a dead worker, and check only once a minute. The time
to recover is the heartbeat limit, the interval between checks, and the first wait of the job: at most 35 seconds here.

By default, pg-boss runs one job a second for each worker, because it takes one job in each check. The template takes
as many jobs as the pool has connections, and checks again at once while more jobs wait: more than 300 a second on our
computer, with a job that only writes one row. When you raise `max` in `src/worker.ts`, raise `CONCURRENCY` too.

A job may take 60 seconds, but `docker stop` kills the container after 10. Give it more time, or each deploy
interrupts jobs: `docker run --stop-timeout 70`, or `stop_grace_period: 70s` in Docker Compose.

pg-boss deletes a finished job after seven days, and by default also a job that nobody started for 14 days. The template
keeps that one for a year, in both queues.

## How long a job tries

A service that is down for some hours needs no person. A job runs 34 times in 24 to 26 hours:

| Waits                                               | Together, at least    |
| --------------------------------------------------- | --------------------- |
| 10 waits: 5 seconds, 10, 20, and so on, up to 2,560 | 1 hour and 25 minutes |
| 23 waits of one hour                                | 23 hours              |

pg-boss makes the first waits up to twice as long, by chance, so the jobs do not all come back together. While the service is down,
1,000 waiting jobs call it about 17 times a minute.

**An e-mail provider can have a limit for each day.** [Resend](https://resend.com/docs/knowledge-base/account-quotas-and-limits)
sends 100 a day for free. After that it answers 429, and does not keep the e-mail. The count starts again at midnight
UTC, so these jobs go out on the next day. When it happens every day, the queue only grows: pay for more, or send less. Read on
2026-12-28.

**A mistake in your code also takes a day to reach `receipts-failed`.** So alert when that queue is not empty, and also when the
oldest job in `receipts` is older than some minutes:

```sql
select name, count(*), min(created_on) as oldest from pgboss.job
where name in ('receipts', 'receipts-failed') and state in ('created', 'retry')
group by name;
```

After you corrected the cause, send the failed jobs back. Each one starts again, with all its attempts. When only the answer
of the other service was lost, the e-mail was already sent, and that service may no longer remember the key: look there first.

```bash
node src/retry-failed.ts
```

## A user of the database that owns no table

pg-boss creates its tables when it starts. A server that logs in with fewer rights, such as `app` in the
[agent](typescript-agent.md), may not do that. Then the owner of the tables creates them before the first start, and again before each new
version of pg-boss:

1. Run `pnpm exec pg-boss migrate`, with the address of the owner in `PGBOSS_DATABASE_URL`.
2. Run `src/grants.sql` as the owner.

Do the first step also when the queue is large: the worker stops a query after 10 seconds, and a new version of pg-boss can
need more to change its tables.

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
import { type JobResult, PgBoss, type QueueOptions } from "pg-boss";
import { z } from "zod";

export const RECEIPTS = "receipts";
export const FAILED_RECEIPTS = "receipts-failed";

// Another worker takes the jobs of a dead one after HEARTBEAT, the time to the next check, and the first wait.
const HEARTBEAT_SECONDS = 15;
const CHECK_SECONDS = 10;

const JOB_TIMEOUT_SECONDS = 60;
/** Jobs that one worker runs at the same time, and the connections that they need. */
export const CONCURRENCY = 4;

/**
 * For every pool of the worker. By default `pg` waits for ever, and one connection that goes silent stops the
 * queue until somebody restarts the process.
 */
export const DATABASE_LIMITS = {
  connectionTimeoutMillis: 5000,
  // Postgres ends the query, and its locks.
  statement_timeout: 10_000,
  // For a server that does not answer at all, so it comes later.
  query_timeout: 12_000,
};

/** How long a job waits for a worker, or for a person. pg-boss deletes it after that. */
const KEEP_SECONDS = 365 * 24 * 60 * 60;

/** Enough for a service that is down for a day, or that has a limit for each day. */
const RETRIES = {
  retryLimit: 33,
  retryDelay: 5,
  retryBackoff: true,
  retryDelayMax: 3600,
};

// Only an identifier: the worker reads the current data from the database.
const receiptJob = z.object({ version: z.literal(1), orderId: z.uuid() });
type ReceiptJob = z.infer<typeof receiptJob>;

/** Both the API and the worker call this at startup. */
export async function startJobs(connectionString: string): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString,
    max: 4,
    ...DATABASE_LIMITS,
    superviseIntervalSeconds: CHECK_SECONDS,
    monitorIntervalSeconds: CHECK_SECONDS,
  });
  boss.on("error", (error) => {
    // pg-boss can give an object that is not an `Error`, and `String` would hide its message.
    console.error({ event: "jobs_error", error: error.message });
  });
  await boss.start();
  await setQueue(boss, FAILED_RECEIPTS, { retentionSeconds: KEEP_SECONDS });
  await setQueue(boss, RECEIPTS, {
    ...RETRIES,
    retentionSeconds: KEEP_SECONDS,
    expireInSeconds: JOB_TIMEOUT_SECONDS,
    heartbeatSeconds: HEARTBEAT_SECONDS,
    deadLetter: FAILED_RECEIPTS,
  });
  return boss;
}

/** `createQueue` changes nothing in a queue that exists. A job keeps the settings of the day it was saved. */
async function setQueue(
  boss: PgBoss,
  name: string,
  settings: QueueOptions & { deadLetter?: string },
): Promise<void> {
  await boss.createQueue(name, settings);
  await boss.updateQueue(name, settings);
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

/** An example of what your API does: no crash can leave an order without its job. */
export async function placeOrder(
  boss: PgBoss,
  pool: Pool,
  orderId: string,
): Promise<void> {
  const client = await pool.connect();
  let broken = false;
  // The pool does not listen while a transaction holds the client. Without this, a connection that breaks
  // here stops the API.
  const onError = () => {
    broken = true;
  };
  client.on("error", onError);
  try {
    await client.query("begin");
    await client.query("insert into orders (id) values ($1)", [orderId]);
    await enqueueReceipt(boss, client, orderId);
    await client.query("commit");
  } catch (error) {
    broken = true;
    throw error;
  } finally {
    client.off("error", onError);
    // Closing the connection also ends the transaction.
    client.release(broken);
  }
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

The pool of the API needs the `error` listener and the limits of `src/worker.ts` too.

An external effect, such as an email, has no primary key. Send a key that the provider
remembers, such as `receipt-${orderId}`, and record the result after it. The provider must remember it for more than an hour,
the longest wait between two attempts. Give the call a limit too, with `fetch(url, { signal: job.signal })`: pg-boss ends that
signal after 60 seconds, and a call that never returns stops the worker.

### `src/database.ts`

Outside your own computer, the address ends with `?sslmode=verify-full`. Without the parameter, `pg` sends the password
and the data as plain text, even to a server that offers TLS. With your own certificate authority, add
`&sslrootcert=/path/to/ca.pem`.

The address can have only these two parameters, each one once. `pg` obeys others, and `?host=` sends the password to another
server. Remove `channel_binding` from the address that Neon shows, because `pg` does not use it.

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
  const verified = ssl && searchParams.get("sslmode") === "verify-full";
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
  DATABASE_LIMITS,
  startJobs,
  stopJobs,
  workOnReceipts,
} from "./receipts.ts";

const connectionString = checkDatabaseUrl(process.env["DATABASE_URL"]);
const pool = new Pool({
  connectionString,
  max: CONCURRENCY,
  ...DATABASE_LIMITS,
});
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

### `src/retry-failed.ts`

```ts
import { checkDatabaseUrl } from "./database.ts";
import { FAILED_RECEIPTS, startJobs } from "./receipts.ts";

const boss = await startJobs(checkDatabaseUrl(process.env["DATABASE_URL"]));
// A job that fails again meanwhile waits for the next time.
const createdBefore = new Date();
let moved: number;
do {
  moved = await boss.redrive(FAILED_RECEIPTS, { createdBefore });
  console.log({ event: "jobs_sent_back", moved });
} while (moved > 0);
await boss.stop();
```

### `src/grants.sql`

```sql
grant usage on schema pgboss to app;
grant select, insert, update, delete on all tables in schema pgboss to app;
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
import { expect, test } from "vitest";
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
  ["another host", "postgres://user@localhost/app?host=db.example.com"],
  ["no TLS", `${remote}?sslmode=verify-full&sslmode=disable`],
  ["any certificate", `${remote}?sslmode=verify-full&sslmode=no-verify`],
  // With a space in the address, `pg` does not decode the name of the parameter.
  ["no TLS", "postgres://user:a b@db.example.com/app?ssl%6Dode=verify-full"],
])("refuses an address that gives %s: %s", (_, url) => {
  const { host, ssl } = new Client({ connectionString: url });
  expect({ host, ssl }).not.toEqual({ host: new URL(url).hostname, ssl: {} });
  expect(() => checkDatabaseUrl(url)).toThrow("DATABASE_URL");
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
import { type AddressInfo, connect, createServer, type Socket } from "node:net";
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

const placeOrder = (orderId: string) => jobs.placeOrder(boss, pool, orderId);

async function count(sql: string, values: unknown[] = []): Promise<number> {
  const result = await pool.query<{ n: number }>(
    `select count(*)::int as n from ${sql}`,
    values,
  );
  return result.rows[0]?.n ?? 0;
}
/** The queries that wait for a lock. */
const BLOCKED =
  "pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'";
const receipts = (orderId: string) =>
  count("receipts where order_id = $1", [orderId]);

function startWorker(address = connectionString): ChildProcess {
  const worker = spawn(process.execPath, ["src/worker.ts"], {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: address,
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

/** Runs a program of the page to its end. */
async function run(command: string, args: string[], env: NodeJS.ProcessEnv) {
  const options = {
    env: { ...process.env, ...env },
    stdio: "inherit",
  } as const;
  expect(await once(spawn(command, args, options), "exit")).toEqual([0, null]);
}

/** Between the worker and Postgres. After `silence`, the open connections stay open and carry nothing. */
async function startProxy() {
  const sockets = new Set<Socket>();
  const server = createServer((client) => {
    const database = connect(Number(url.port || 5432), url.hostname);
    for (const [from, to] of [
      [client, database],
      [database, client],
    ] as const) {
      sockets.add(from);
      from.on("data", (data) => sockets.has(from) && to.write(data));
      from.on("error", () => to.destroy());
      from.on("close", () => sockets.has(from) && to.destroy());
    }
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  onTestFinished(() => void server.close());
  const address = new URL(connectionString);
  address.host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { address: address.href, silence: () => sockets.clear() };
}

test("saves the order and its job together, or neither", async () => {
  const [saved, lost] = [randomUUID(), randomUUID()];
  await placeOrder(saved);
  expect(await count("pgboss.job where name = 'receipts'")).toBe(1);

  // This lock stops the transaction between the order and its job, and then its connection breaks.
  const lock = await pool.connect();
  await lock.query("begin");
  await lock.query("lock table pgboss.job in access exclusive mode");
  const placed = placeOrder(lost).catch((error: unknown) => error);
  await vi.waitFor(async () => expect(await count(BLOCKED)).toBe(1), waiting);
  await pool.query(`select pg_terminate_backend(pid) from ${BLOCKED}`);
  expect(await placed).toBeInstanceOf(Error);
  await lock.query("rollback");
  lock.release();
  expect(await count("orders where id = $1", [lost])).toBe(0);
  expect(await count("pgboss.job where name = 'receipts'")).toBe(1);
});

test("the settings of the code reach a queue that exists", async () => {
  const before = await boss.getQueue(jobs.RECEIPTS);
  await boss.updateQueue(jobs.RECEIPTS, { retryLimit: 1, expireInSeconds: 1 });
  await boss.stop();
  boss = await jobs.startJobs(connectionString);
  const after = await boss.getQueue(jobs.RECEIPTS);
  expect(after).toMatchObject({
    retryLimit: before?.retryLimit,
    expireInSeconds: 60,
  });
});

test("a job tries for a day, and at most once an hour at the end", async () => {
  await boss.send(jobs.RECEIPTS, { version: 1, orderId: randomUUID() });
  const waits: number[] = [];
  for (;;) {
    const [job] = await boss.fetch(jobs.RECEIPTS);
    if (!job) throw new Error("the job is not ready");
    await boss.fail(jobs.RECEIPTS, job.id);
    const { rows } = await pool.query<{ wait: number }>(
      `select extract(epoch from start_after - now())::float as wait
       from pgboss.job where name = 'receipts' and state = 'retry'`,
    );
    if (!rows[0]) break;
    waits.push(rows[0].wait);
    // The test does not wait.
    await pool.query("update pgboss.job set start_after = now()");
  }
  const hours = waits.reduce((sum, wait) => sum + wait, 0) / 3600;
  expect(waits).toHaveLength(33);
  expect(waits[0]).toBeLessThanOrEqual(10);
  expect(Math.max(...waits)).toBeLessThanOrEqual(3600);
  expect(hours).toBeGreaterThan(24);
  expect(hours).toBeLessThan(26);
  // The failed job waits for a person for a year.
  expect(
    await count(
      `pgboss.job where name = 'receipts-failed'
       and keep_until > now() + interval '364 days'`,
    ),
  ).toBe(1);
});

test("a failed job runs again when a person sends it back", async () => {
  const [orderId, version] = [randomUUID(), 1];
  await boss.updateQueue(jobs.RECEIPTS, { retryLimit: 0 });
  // The order does not exist yet, so the foreign key rejects the receipt.
  await boss.send(jobs.RECEIPTS, { version, orderId });
  await jobs.workOnReceipts(boss, pool);
  await vi.waitFor(async () => {
    expect(await count("pgboss.job where name = 'receipts-failed'")).toBe(1);
  }, waiting);
  await pool.query("insert into orders (id) values ($1)", [orderId]);
  await run(process.execPath, ["src/retry-failed.ts"], {
    DATABASE_URL: connectionString,
  });
  await vi.waitFor(async () => {
    expect(await receipts(orderId)).toBe(1);
  }, waiting);
  expect(await count("pgboss.job where name = 'receipts-failed'")).toBe(0);
});

test("a user that owns no table sends a job and finishes it", async () => {
  const user = `app_${randomUUID().replaceAll("-", "")}`;
  const address = new URL(connectionString);
  address.pathname = user;
  await admin.query(`create database ${user}`);
  await admin.query(`create role ${user} login password '${user}'`);
  const owner = new Pool({ connectionString: address.href });
  await owner.query(await readFile("migrations/0001_receipts.sql", "utf8"));
  await owner.query(`grant select, insert on orders, receipts to ${user}`);
  [address.username, address.password] = [user, user];
  const app = new Pool({ connectionString: address.href });
  onTestFinished(async () => {
    await Promise.all([owner.end(), app.end()]);
    await admin.query(`drop database ${user} with (force)`);
    await admin.query(`drop role ${user}`);
  });

  await expect(jobs.startJobs(address.href)).rejects.toThrow("permission");
  const ownerUrl = new URL(connectionString);
  ownerUrl.pathname = user;
  // Twice, because the second time is the next version.
  for (let version = 0; version < 2; version += 1) {
    await run("pnpm", ["exec", "pg-boss", "migrate"], {
      PGBOSS_DATABASE_URL: ownerUrl.href,
    });
    const grants = await readFile("src/grants.sql", "utf8");
    await owner.query(grants.replaceAll("to app;", `to ${user};`));
  }
  const theirs = await jobs.startJobs(address.href);
  onTestFinished(() => theirs.stop());
  await jobs.workOnReceipts(theirs, app);
  await jobs.placeOrder(theirs, app, randomUUID());
  await vi.waitFor(async () => {
    const { rowCount } = await owner.query("select from receipts");
    expect(rowCount).toBe(1);
  }, waiting);
});

test("a repeated job has one effect", async () => {
  const orderId = randomUUID();
  await placeOrder(orderId);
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
  await placeOrder(orderId);
  await jobs.workOnReceipts(boss, pool);
  await vi.waitFor(async () => {
    expect(await count("pgboss.job where name = 'receipts-failed'")).toBe(1);
    expect(await receipts(orderId)).toBe(1);
  }, waiting);
});

test("the worker goes on after the database closes its connection", async () => {
  const [before, after] = [randomUUID(), randomUUID()];
  const worker = startWorker();
  await placeOrder(before);
  await vi.waitFor(async () => {
    expect(await receipts(before)).toBe(1);
  }, waiting);
  const closed = await pool.query(
    `select pg_terminate_backend(pid) from pg_stat_activity
     where datname = current_database() and application_name = 'worker'`,
  );
  // pg-boss has another name for its own connections, and handles this itself.
  expect(closed.rowCount).toBe(1);
  await placeOrder(after);
  await vi.waitFor(async () => {
    expect(await receipts(after)).toBe(1);
  }, waiting);
  expect(await end(worker, "SIGTERM")).toEqual([0, null]);
}, 30_000);

test("another worker finishes the job of a killed one", async () => {
  const orderId = randomUUID();
  await placeOrder(orderId);

  // This lock holds the first worker in the middle of the job.
  const lock = await pool.connect();
  await lock.query("begin");
  await lock.query("lock table receipts in access exclusive mode");
  const first = startWorker();
  await vi.waitFor(async () => {
    expect(await count(BLOCKED)).toBe(1);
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

test("the worker goes on after its connections go silent", async () => {
  const [before, after] = [randomUUID(), randomUUID()];
  const { address, silence } = await startProxy();
  const worker = startWorker(address);
  await placeOrder(before);
  await vi.waitFor(async () => {
    expect(await receipts(before)).toBe(1);
  }, waiting);
  silence();
  await placeOrder(after);
  await vi.waitFor(
    async () => {
      expect(await receipts(after)).toBe(1);
    },
    { timeout: 40_000, interval: 250 },
  );
  expect(await end(worker, "SIGTERM")).toEqual([0, null]);
}, 60_000);

test("a query that waits too long ends, also in the database", async () => {
  const orderId = randomUUID();
  const lock = await pool.connect();
  await lock.query("begin");
  await lock.query("lock table receipts in access exclusive mode");
  const worker = startWorker();
  await placeOrder(orderId);
  await vi.waitFor(async () => expect(await count(BLOCKED)).toBe(1), waiting);
  await vi.waitFor(async () => expect(await count(BLOCKED)).toBe(0), {
    timeout: 15_000,
    interval: 100,
  });
  await lock.query("rollback");
  lock.release();
  await vi.waitFor(
    async () => {
      expect(await receipts(orderId)).toBe(1);
    },
    { timeout: 20_000, interval: 100 },
  );
  expect(await end(worker, "SIGTERM")).toEqual([0, null]);
}, 60_000);
```
