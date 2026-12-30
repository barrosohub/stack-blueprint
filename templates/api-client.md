---
title: "Template: Typed Fetch Boundary"
version: "4.12.1"
updated: "2026-12-29"
tier: 2
---

# Typed Fetch Boundary Template

Use this only when the product consumes a network API. TanStack Query remains
responsible for caching, invalidation, mutations, and UI-facing retry behavior.

```typescript
// src/shared/api/request.ts
import { z } from "zod";

type ApiErrorKind = "cancelled" | "timeout" | "network" | "http" | "decode";

interface ApiErrorOptions extends ErrorOptions {
  /** What our server wrote for the person. */
  reason?: string | undefined;
  /** The server said how long to wait. */
  hasRetryAfter?: boolean;
}

export class ApiError extends Error {
  readonly reason: string | undefined;
  readonly hasRetryAfter: boolean;

  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status?: number,
    { reason, hasRetryAfter = false, ...options }: ApiErrorOptions = {},
  ) {
    super(message, options);
    this.name = "ApiError";
    this.reason = reason;
    this.hasRetryAfter = hasRetryAfter;
  }
}

/** What a form or a page shows. Without a reason of our server, it is the text of the page. */
export function reasonFor(error: unknown, otherwise: string): string {
  const reason = error instanceof ApiError ? error.reason : undefined;
  return reason ?? otherwise;
}

// The templates write the reason in `message` (Rust), or in `detail` (Go and Python).
const refusal = z.union([
  z.object({ message: z.string().min(1).max(500) }),
  z.object({ detail: z.string().min(1).max(500) }),
]);

/** Only for a 4xx. The body of a 5xx can have internal text, and a proxy can write it. */
async function readReason(
  response: Response,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  if (response.status >= 500) return undefined;
  const body: unknown = await response.json().catch(() => {
    signal?.throwIfAborted();
  });
  const { data } = refusal.safeParse(body);
  if (!data) return undefined;
  return "message" in data ? data.message : data.detail;
}

interface RequestOptions extends Omit<RequestInit, "signal"> {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export async function request<T>(
  url: URL,
  schema: z.ZodType<T>,
  options: RequestOptions = {},
): Promise<T> {
  const { signal: parentSignal, timeoutMs = 10_000, ...init } = options;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, timeoutSignal])
    : timeoutSignal;

  try {
    // The cache of the browser does not know who asked. TanStack Query has its own.
    const response = await fetch(url, { cache: "no-store", ...init, signal });

    if (!response.ok) {
      throw new ApiError(
        "http",
        `Request failed with ${String(response.status)}`,
        response.status,
        {
          reason: await readReason(response, parentSignal),
          hasRetryAfter: response.headers.has("Retry-After"),
        },
      );
    }

    let payload: unknown;
    try {
      // A 204 has no body. Its schema is `z.undefined()`.
      payload = response.status === 204 ? undefined : await response.json();
    } catch (error: unknown) {
      if (signal.aborted) throw error;
      throw new ApiError("decode", "Response was not valid JSON", undefined, {
        cause: error,
      });
    }

    const parsed = schema.safeParse(payload);

    if (!parsed.success) {
      throw new ApiError(
        "decode",
        "Response did not match its contract",
        undefined,
        {
          cause: parsed.error,
        },
      );
    }

    return parsed.data;
  } catch (error: unknown) {
    if (error instanceof ApiError) throw error;
    if (signal.aborted) {
      // `signal` carries the reason of whichever source aborted first.
      const timedOut = signal.reason === timeoutSignal.reason;
      throw new ApiError(
        timedOut ? "timeout" : "cancelled",
        timedOut ? "Request timed out" : "Request was cancelled",
        undefined,
        { cause: error },
      );
    }
    throw new ApiError("network", "Network request failed", undefined, {
      cause: error,
    });
  }
}
```

Project adaptations:

- Resolve URLs from the typed environment contract, not user-controlled strings.
- For a route that answers `204`, use the schema `z.undefined()`.
- Show `reasonFor(error, "Could not save. Try again.")`, and never `error.message`, which is for the log.
- `reasonFor` needs a server that writes a full sentence for the person. The text of a framework, such as `Not Found` or
  `validation failed`, is not one, and neither is the text of an API that is not yours. There, show the text of the page.
- Add request encoding and safe response metadata without logging secrets or bodies.
- Keep retry in one layer and require idempotency for mutation retries.
- Validate representative success and malformed payloads with MSW integration tests.
