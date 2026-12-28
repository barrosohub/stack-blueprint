---
title: "Template: Cloudflare Queues and Workflows"
version: "4.5.1"
updated: "2026-12-26"
tier: 2
---

# Cloudflare Queues and Workflows Template

A Worker with a queue for short jobs, and a Workflow for a process with several steps. The
business rules stay in the API: the Worker only delivers the work. Read
[Queues and Background Jobs](../stack/messaging.md) first.

CI runs the tests on this page in the official local emulator. Nothing here was tested on a real
deploy.

```bash
pnpm add zod@^4.6.7
pnpm add -D wrangler@4.173.1 @cloudflare/vitest-plugin@^1.13.2 typescript@^7.0.2 vitest@^5.1.2
```

Create the resources, and run `pnpm wrangler types` after each change of `wrangler.jsonc`:

```bash
pnpm wrangler queues create receipts
pnpm wrangler queues create receipts-failed
pnpm wrangler secret put API_TOKEN
pnpm wrangler secret put CALLER_TOKEN
```

## What happens to a message

| Event                             | Result                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| The same message arrives twice    | The API receives the same `Idempotency-Key`: [see below](#what-the-api-must-do)    |
| The API fails or does not answer  | Only that message waits and tries again, [for 12 hours](#how-long-a-message-tries) |
| It fails after the last retry     | It moves to `receipts-failed`, which logs an error                                 |
| The API rejects it, or bad format | It moves to `receipts-failed` at once                                              |

Alert on the `message_abandoned` log. It has the whole message, so you can send it again after the
fix:

```bash
curl --fail https://<address of the Worker>/receipts --header "Authorization: Bearer $CALLER_TOKEN" --json '<body in the log>'
```

**From then on, the message exists only in that log:** the Worker takes it out of `receipts-failed`, and the log
[disappears after some days](https://developers.cloudflare.com/workers/observability/logs/workers-logs/#limits). When you
cannot lose it, save it in a database before that. Without a dead-letter queue, Cloudflare deletes a message after its
last retry.

## How long a message tries

An API that is down for some hours needs no person. A message has 21 attempts in about 12 hours:

| Waits                                        | Together              |
| -------------------------------------------- | --------------------- |
| 9 waits: 10 seconds, 20, and so on, to 2,560 | 1 hour and 25 minutes |
| 11 waits of one hour                         | 11 hours              |

- **The free plan deletes a message after 24 hours,** also one that still waits, and does not move it to `receipts-failed`. So the
  attempts must end before that.
- **An e-mail provider can have a limit for each day,** and [Resend](https://resend.com/docs/knowledge-base/account-quotas-and-limits)
  does not keep what is above it: 100 a day for free. The API then answers 429, and 12 hours can end before the limit
  does, at midnight UTC. On the paid plan, set `max_retries` to 32, which is 24 hours. On the free plan, such a message goes to the
  log, and you send it again. Read on 2026-12-28.
- **Each attempt is one more operation.** On the free plan, 500 messages that try for 12 hours use the 10,000 operations of a day.
- When the API comes back, `max_concurrency` keeps it at 20 requests at a time. Without it, Cloudflare starts up to
  [250 consumers](https://developers.cloudflare.com/queues/configuration/consumer-concurrency/) for the messages that wait.

Alert also on a `message_failed` log with 8 or more in `attempts`: the API has failed for more than 20 minutes.

## What the API must do

The Worker may call the API twice for one message, always with the same `Idempotency-Key`. **Only the API can make that
have one effect.** It saves the key together with the effect, in one transaction, and answers a repetition with the same
result. The [Rust template](rust-postgres.md#srcnotesrs) does it for notes, with a test that sends two equal requests at
the same time.

| Answer of the API                | What the Worker does                                                          |
| -------------------------------- | ----------------------------------------------------------------------------- |
| 2xx                              | The message is done                                                           |
| 401, 403                         | It tries again later, because somebody can correct the token                  |
| 408, 409, 425, 429, 5xx          | The same. 409 means "I still work on this key"                                |
| Another 4xx                      | It moves the message to `receipts-failed`, because it can never succeed       |
| A redirect, such as a login page | It moves the message too. It never follows one, because that page answers 200 |

The free plan keeps a message for 24 hours, and allows 10,000 operations a day. One message uses
about three: write, read, and delete.

## Send from an API outside Workers

A Rust API on Containers or on your own server has no `env.RECEIPTS`. It has two ways to send:

- **Call this Worker:** `POST /receipts` with `Authorization: Bearer <CALLER_TOKEN>` and the message as JSON. It
  answers 202 when the message is in the queue. Prefer this one: the format of the message stays in one place.
  `CALLER_TOKEN` is not `API_TOKEN`: with one token for each direction, a leak opens only one of them.
- **Call the [HTTP API of Queues](https://developers.cloudflare.com/queues/examples/publish-to-a-queue-via-http/)**
  with a Cloudflare API token that has only the `Queues Edit` permission. The API does not know your message
  format, so test it on both sides.

**This send is not part of the transaction of your database.** The API can save the order and stop before the message is in
the queue. Then the receipt is missing, and no log says so. `env.RECEIPTS.send` after a write to a database has the same problem.
Choose one:

- **Save the job in the same transaction.** An API that is always on and uses Postgres or SQLite does not need this queue: use
  [pg-boss in TypeScript](postgres-jobs.md) or [apalis in Rust](rust-jobs.md).
- **Send what is missing.** Add an empty column to the order, such as `receipt_requested_at`, and write the time after the answer 202.
  Every few minutes, send the orders older than a minute that still have none. An order can then be sent twice, and the
  `Idempotency-Key` makes that harmless. We have no tested template for this.

The example uses a UUID as the order number. The [Rust templates](rust-jobs.md) use a `bigint`: change the
schema to `z.int().positive()` when your API does the same.

## Which one to use

Use the queue for one short step. Use the Workflow when the process has several steps, or waits for
a person or a date. Each step runs again after a failure, so each step also needs a key.

A Workflow is written in TypeScript or Python, because the `worker` crate has no Workflows. It calls
the Rust API like the queue does.

We did not prove that a Workflow recovers when its machine stops in the middle of a step. Test it on
your own deploy before the process depends on it.

## Code

### `wrangler.jsonc`

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "orders-jobs",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-06",
  "observability": { "enabled": true },
  "vars": { "API_URL": "https://api.example.com" },
  "secrets": { "required": ["API_TOKEN", "CALLER_TOKEN"] },
  "queues": {
    "producers": [
      { "binding": "RECEIPTS", "queue": "receipts" },
      { "binding": "FAILED_RECEIPTS", "queue": "receipts-failed" },
    ],
    "consumers": [
      {
        "queue": "receipts",
        "max_batch_size": 10,
        "max_batch_timeout": 1,
        "max_retries": 20,
        "max_concurrency": 2,
        "dead_letter_queue": "receipts-failed",
      },
      { "queue": "receipts-failed", "max_batch_timeout": 1 },
    ],
  },
  "workflows": [
    {
      "name": "refund",
      "binding": "REFUND",
      "class_name": "RefundWorkflow",
    },
  ],
}
```

### `src/api.ts`

```ts
const TIMEOUT_MS = 30_000;

/** The API refused the request, so the same request can never succeed. */
export class RejectedError extends Error {}

/** `key` stays the same in every attempt, so the API can ignore a repetition. */
export async function callApi(
  env: Env,
  path: string,
  key: string,
): Promise<void> {
  const response = await fetch(new URL(path, env.API_URL), {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.API_TOKEN}`,
      "idempotency-key": key,
    },
    // A login page in front of the API answers a redirect. If `fetch` followed it,
    // the 200 of that page would look like success, and the message would be lost.
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  await response.body?.cancel();
  if (response.ok) return;
  const message = `${path} answered ${response.status}`;
  // 409 means that the API still works on a request with the same key. After 401 and 403, somebody
  // can correct the token.
  const temporary =
    response.status >= 500 ||
    [401, 403, 408, 409, 425, 429].includes(response.status);
  throw temporary ? new Error(message) : new RejectedError(message);
}
```

### `src/receipts.ts`

```ts
import { z } from "zod";
import { callApi, RejectedError } from "./api";

const FIRST_DELAY_SECONDS = 10;
const MAX_DELAY_SECONDS = 3600;

// Only an identifier: the API reads the current data from the database.
export const receiptMessage = z.object({
  version: z.literal(1),
  orderId: z.uuid(),
});
export type ReceiptMessage = z.infer<typeof receiptMessage>;

export async function handleReceipt(env: Env, message: Message): Promise<void> {
  const body = receiptMessage.safeParse(message.body);
  try {
    if (!body.success) throw new RejectedError("unknown message format");
    const { orderId } = body.data;
    await callApi(env, `/api/orders/${orderId}/receipt`, `receipt-${orderId}`);
    message.ack();
  } catch (error) {
    if (error instanceof RejectedError) {
      // Another attempt is useless, so someone must look at it.
      await env.FAILED_RECEIPTS.send(message.body);
      message.ack();
      return;
    }
    console.warn({
      event: "message_failed",
      id: message.id,
      attempts: message.attempts,
      error: String(error),
    });
    const delaySeconds = Math.min(
      FIRST_DELAY_SECONDS * 2 ** (message.attempts - 1),
      MAX_DELAY_SECONDS,
    );
    message.retry({ delaySeconds });
  }
}
```

### `src/refund.ts`

```ts
import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { z } from "zod";
import { callApi, RejectedError } from "./api";

const refund = z.object({ orderId: z.uuid() });
const decision = z.object({ approved: z.boolean() });
type Refund = z.infer<typeof refund>;

/** Waits for a person, and then asks the API for the refund. */
export class RefundWorkflow extends WorkflowEntrypoint<Env, Refund> {
  override async run(
    event: Readonly<WorkflowEvent<Refund>>,
    step: WorkflowStep,
  ) {
    const { orderId } = refund.parse(event.payload);

    // Without an answer in one day, the instance ends with an error.
    const answer = await step.waitForEvent("wait for approval", {
      type: "decision",
      timeout: "1 day",
    });
    if (!decision.parse(answer.payload).approved) return { refunded: false };

    await step.do(
      "refund",
      {
        // The waits double: about 11 hours together.
        retries: { limit: 12, delay: "10 seconds", backoff: "exponential" },
        timeout: "1 minute",
      },
      async () => {
        try {
          const path = `/api/orders/${orderId}/refund`;
          await callApi(this.env, path, `refund-${orderId}`);
        } catch (error) {
          console.error({
            event: "refund_failed",
            orderId,
            error: String(error),
          });
          if (error instanceof RejectedError) {
            throw new NonRetryableError(error.message);
          }
          throw error;
        }
      },
    );
    return { refunded: true };
  }
}
```

The API, or an authenticated route of the Worker, sends the decision with
`instance.sendEvent({ type: "decision", payload: { approved: true } })`. Check who approves before
you send it.

Alert on the `refund_failed` log. After about 11 hours, or at once when the API rejects the refund, the instance ends with an
error, although a person approved it. Correct the cause, and run `pnpm wrangler workflows instances restart refund <id>`. It
asks for the approval again.

### `src/caller.ts`

```ts
const encoder = new TextEncoder();
const digest = (text: string) =>
  crypto.subtle.digest("SHA-256", encoder.encode(text));

/** Compares without revealing, by the time that it takes, how much is right. */
export async function isCaller(env: Env, request: Request): Promise<boolean> {
  const [sent, expected] = await Promise.all([
    digest(request.headers.get("authorization") ?? ""),
    digest(`Bearer ${env.CALLER_TOKEN}`),
  ]);
  return crypto.subtle.timingSafeEqual(sent, expected);
}
```

### `src/index.ts`

```ts
import { isCaller } from "./caller";
import { handleReceipt, receiptMessage } from "./receipts";

export { RefundWorkflow } from "./refund";

export default {
  // For a service that has no binding to the queue.
  async fetch(request, env) {
    if (!(await isCaller(env, request))) {
      return new Response(null, { status: 401 });
    }
    const { pathname } = new URL(request.url);
    if (request.method !== "POST" || pathname !== "/receipts") {
      return new Response(null, { status: 404 });
    }
    const body = receiptMessage.safeParse(
      await request.json().catch(() => null),
    );
    if (!body.success) return new Response(null, { status: 422 });
    await env.RECEIPTS.send(body.data);
    return new Response(null, { status: 202 });
  },

  async queue(batch, env) {
    if (batch.queue === "receipts-failed") {
      for (const message of batch.messages) {
        console.error({
          event: "message_abandoned",
          id: message.id,
          body: message.body,
        });
      }
      return;
    }
    await Promise.all(
      batch.messages.map((message) => handleReceipt(env, message)),
    );
  },
} satisfies ExportedHandler<Env>;
```

### `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2024",
    "lib": ["ES2024", "ESNext.Disposable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "types": ["./worker-configuration.d.ts", "@cloudflare/vitest-plugin/types"],
    "strict": true,
    "noImplicitOverride": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "verbatimModuleSyntax": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src", "test"]
}
```

### `vitest.config.ts`

```ts
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      remoteBindings: false,
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: { API_TOKEN: "test", CALLER_TOKEN: "test-caller" },
        // What a login page in front of the API does. A test uses it.
        outboundService: (request) =>
          new URL(request.url).pathname === "/login"
            ? new Response("Log in")
            : Response.redirect("https://api.example.com/login", 302),
      },
    }),
  ],
});
```

## Tests

### `test/receipts.test.ts`

```ts
import { env, exports } from "cloudflare:workers";
import {
  createExecutionContext,
  createMessageBatch,
  getQueueResult,
} from "cloudflare:test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import worker from "../src/index";
// @ts-expect-error Vite gives the text of the file, and TypeScript does not know that.
import config from "../wrangler.jsonc?raw";

const api = vi.fn<typeof fetch>();
beforeEach(() => {
  api.mockImplementation(async () => new Response());
  vi.stubGlobal("fetch", api);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  api.mockReset();
});

const message = () => ({ version: 1, orderId: crypto.randomUUID() });
const keys = () =>
  api.mock.calls.map(([, init]) =>
    new Headers(init?.headers).get("idempotency-key"),
  );

async function deliver(bodies: unknown[], attempts = 1) {
  const batch = createMessageBatch(
    "receipts",
    bodies.map((body, index) => ({
      id: `message-${index}`,
      timestamp: new Date(),
      attempts,
      body,
    })),
  );
  const retries = batch.messages.map((item) => vi.spyOn(item, "retry"));
  await worker.queue(batch, env);
  const result = await getQueueResult(batch, createExecutionContext());
  const delays = retries.flatMap(({ mock }) =>
    mock.calls.map(([options]) => options?.delaySeconds),
  );
  return { acknowledged: result.explicitAcks, delays };
}

it("delivers a message from the producer to the API", async () => {
  const body = message();
  await env.RECEIPTS.send(body);
  await vi.waitFor(
    () => {
      expect(keys()).toEqual([`receipt-${body.orderId}`]);
    },
    { timeout: 8000, interval: 100 },
  );
});

it("a repeated message has the same key", async () => {
  const body = message();
  const { acknowledged } = await deliver([body, body]);
  expect(acknowledged).toHaveLength(2);
  expect(new Set(keys())).toEqual(new Set([`receipt-${body.orderId}`]));
});

it("retries only the message that failed, and waits longer each time", async () => {
  api.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  const { acknowledged, delays } = await deliver([message(), message()], 3);
  expect(acknowledged).toEqual(["message-1"]);
  expect(delays).toEqual([40]);
});

it("tries for hours, and ends before the free plan deletes the message", async () => {
  api.mockImplementation(async () => new Response(null, { status: 503 }));
  const retries = Number(/"max_retries": (\d+)/.exec(config)?.[1]);
  let seconds = 0;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const { delays } = await deliver([message()], attempt);
    expect(delays[0]).toBeLessThanOrEqual(3600);
    seconds += delays[0] ?? 0;
  }
  expect(seconds / 3600).toBeGreaterThan(12);
  // Each attempt can also take the 30 seconds of `callApi`.
  expect((seconds + (retries + 1) * 30) / 3600).toBeLessThan(23);
});

it.each([
  ["with an unknown format", { version: 99 }, 200],
  ["that the API rejects", message(), 422],
  ["that the API redirects", message(), 302],
])("does not retry a message %s", async (_, body, status) => {
  api.mockImplementation(async () => new Response(null, { status }));
  const failed = vi.spyOn(env.FAILED_RECEIPTS, "send");
  const { acknowledged, delays } = await deliver([body]);
  expect(acknowledged).toEqual(["message-0"]);
  expect(delays).toEqual([]);
  expect(failed).toHaveBeenCalledWith(body);
});

// Without a fake `fetch`: vitest.config.ts answers with a redirect to a login page.
it("does not follow a redirect", async () => {
  vi.unstubAllGlobals();
  const body = message();
  const failed = vi.spyOn(env.FAILED_RECEIPTS, "send");
  const { acknowledged } = await deliver([body]);
  expect(acknowledged).toEqual(["message-0"]);
  expect(failed).toHaveBeenCalledWith(body);
});

// 401: somebody changed the token in the API first. 409: the API still works on the same key.
it.each([401, 403, 409, 429])("tries again after a %i", async (status) => {
  api.mockImplementation(async () => new Response(null, { status }));
  const { acknowledged, delays } = await deliver([message()]);
  expect(acknowledged).toEqual([]);
  expect(delays).toEqual([10]);
});

const post = (body: unknown, token = "test-caller") =>
  exports.default.fetch("https://jobs.example.com/receipts", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

it("puts a message from another service in the queue", async () => {
  const body = message();
  expect((await post(body)).status).toBe(202);
  await vi.waitFor(
    () => {
      expect(keys()).toEqual([`receipt-${body.orderId}`]);
    },
    { timeout: 8000, interval: 100 },
  );
});

it("refuses a caller without the token, and an unknown format", async () => {
  expect((await post(message(), "test")).status).toBe(401);
  expect((await post(message(), "")).status).toBe(401);
  expect((await post({ version: 99 })).status).toBe(422);
  expect(api).not.toHaveBeenCalled();
});
```

### `test/refund.test.ts`

```ts
import { env } from "cloudflare:workers";
import { introspectWorkflowInstance } from "cloudflare:test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.fn<typeof fetch>();
beforeEach(() => {
  api.mockImplementation(async () => new Response());
  vi.stubGlobal("fetch", api);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  api.mockReset();
});

async function start(approved: boolean) {
  const id = crypto.randomUUID();
  const instance = await introspectWorkflowInstance(env.REFUND, id);
  await instance.modify(async (modifier) => {
    await modifier.disableRetryDelays();
    await modifier.mockEvent({ type: "decision", payload: { approved } });
  });
  await env.REFUND.create({ id, params: { orderId: crypto.randomUUID() } });
  return instance;
}

it("asks for the refund only after the approval", async () => {
  await using instance = await start(true);
  await instance.waitForStatus("complete");
  expect(await instance.getOutput()).toEqual({ refunded: true });
  expect(api).toHaveBeenCalledOnce();
});

it("does nothing when the person refuses", async () => {
  await using instance = await start(false);
  await instance.waitForStatus("complete");
  expect(await instance.getOutput()).toEqual({ refunded: false });
  expect(api).not.toHaveBeenCalled();
});

it("repeats a failed step with the same key", async () => {
  api.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  await using instance = await start(true);
  await instance.waitForStatus("complete");
  const keys = api.mock.calls.map(([, init]) =>
    new Headers(init?.headers).get("idempotency-key"),
  );
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(1);
});

it("goes on while the API is down, and then says that the refund failed", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  api.mockImplementation(async () => new Response(null, { status: 503 }));
  await using instance = await start(true);
  await instance.waitForStatus("errored");
  expect(api).toHaveBeenCalledTimes(13);
  expect(log).toHaveBeenLastCalledWith(
    expect.objectContaining({ event: "refund_failed" }),
  );
});

it("stops when the API rejects the refund", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  api.mockImplementation(async () => new Response(null, { status: 422 }));
  await using instance = await start(true);
  await instance.waitForStatus("errored");
  expect(api).toHaveBeenCalledOnce();
  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({ event: "refund_failed" }),
  );
});
```
