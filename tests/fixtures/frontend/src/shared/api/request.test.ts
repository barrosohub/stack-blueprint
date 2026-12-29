import { z } from "zod";

import { ApiError, reasonFor, request } from "@/shared/api/request";

const url = new URL("https://api.example.test/items");
const schema = z.object({ id: z.number() });

function stubFetch(respond: () => Response): void {
  vi.stubGlobal("fetch", (_url: URL, init: RequestInit) =>
    init.signal?.aborted
      ? Promise.reject(init.signal.reason as Error)
      : Promise.resolve(respond()),
  );
}

function stubPendingFetch(): void {
  vi.stubGlobal(
    "fetch",
    (_url: URL, { signal }: RequestInit) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          reject(signal.reason as Error);
        });
      }),
  );
}

describe("request", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns validated data", async () => {
    stubFetch(() => Response.json({ id: 1 }));
    await expect(request(url, schema)).resolves.toEqual({ id: 1 });
  });

  it("reports HTTP and contract failures", async () => {
    stubFetch(() => new Response(null, { status: 503 }));
    await expect(request(url, schema)).rejects.toMatchObject({
      kind: "http",
      status: 503,
    });
    stubFetch(() => Response.json({ id: "1" }));
    await expect(request(url, schema)).rejects.toMatchObject({
      kind: "decode",
    });
  });

  it("accepts an answer without a body", async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    await expect(request(url, z.undefined())).resolves.toBeUndefined();
    await expect(request(url, schema)).rejects.toMatchObject({
      kind: "decode",
    });
  });

  it.each([
    ["Rust", { code: "invalid", message: "Name taken" }, 422, "Name taken"],
    ["Go and Python", { title: "x", detail: "Name taken" }, 422, "Name taken"],
    ["a defect", { code: "internal", message: "at db.rs:7" }, 500, undefined],
    ["another format", { error: "Name taken" }, 422, undefined],
    ["an empty text", { message: "" }, 422, undefined],
    ["a very long text", { message: "x".repeat(501) }, 422, undefined],
  ])("reads the reason of %s", async (_name, body, status, reason) => {
    stubFetch(() => Response.json(body, { status }));
    const error: unknown = await request(url, schema).catch(
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: "http", status, reason });
    expect(reasonFor(error, "Try again.")).toBe(reason ?? "Try again.");
  });

  it("keeps the answer out of the cache of the browser", async () => {
    const fetched = vi.fn(() => Promise.resolve(Response.json({ id: 1 })));
    vi.stubGlobal("fetch", fetched);
    await request(url, schema);
    expect(fetched).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("knows when the server says to wait", async () => {
    stubFetch(
      () =>
        new Response(null, { status: 503, headers: { "Retry-After": "9" } }),
    );
    await expect(request(url, schema)).rejects.toMatchObject({
      hasRetryAfter: true,
    });
    stubFetch(() => new Response(null, { status: 503 }));
    await expect(request(url, schema)).rejects.toMatchObject({
      hasRetryAfter: false,
    });
  });

  it("stays a cancellation while the reason arrives", async () => {
    const controller = new AbortController();
    const body = new ReadableStream({
      start(stream) {
        controller.signal.addEventListener("abort", () => {
          stream.error(controller.signal.reason);
        });
      },
    });
    stubFetch(() => new Response(body, { status: 404 }));
    const { signal } = controller;
    const pending = request(url, schema, { signal });
    setTimeout(() => {
      controller.abort();
    }, 5);
    await expect(pending).rejects.toMatchObject({ kind: "cancelled" });
  });

  it("has no reason when the body is not JSON", async () => {
    stubFetch(() => new Response("<h1>Not found</h1>", { status: 404 }));
    await expect(request(url, schema)).rejects.toMatchObject({
      kind: "http",
      status: 404,
      reason: undefined,
    });
  });

  it("separates timeouts from cancellation", async () => {
    stubPendingFetch();
    await expect(request(url, schema, { timeoutMs: 5 })).rejects.toMatchObject({
      kind: "timeout",
    });

    const controller = new AbortController();
    const pending = request(url, schema, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: "cancelled" });
  });
});
