import { z } from "zod";

import { request } from "@/shared/api/request";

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
