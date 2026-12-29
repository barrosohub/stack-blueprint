import { QueryObserver } from "@tanstack/react-query";

import { createQueryClient } from "@/shared/api/query-client";
import { ApiError } from "@/shared/api/request";

/** Asks as a page does, and returns the seconds of each question. */
async function secondsAsked(error: Error): Promise<number[]> {
  vi.useFakeTimers();
  // The middle of the random part.
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  const start = Date.now();
  const seconds: number[] = [];
  const page = new QueryObserver(createQueryClient(), {
    queryKey: ["x"],
    queryFn: () => {
      seconds.push((Date.now() - start) / 1000);
      return Promise.reject(error);
    },
  });
  const leave = page.subscribe(() => undefined);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(page.getCurrentResult().error).toBe(error);
  leave();
  vi.useRealTimers();
  vi.restoreAllMocks();
  return seconds;
}

const busy = { hasRetryAfter: true };

describe("createQueryClient", () => {
  it.each([
    ["an address that does not exist", new ApiError("http", "x", 404), [0]],
    ["a person without a session", new ApiError("http", "x", 401), [0]],
    ["too many requests", new ApiError("http", "x", 429), [0]],
    ["a server that says to wait", new ApiError("http", "x", 503, busy), [0]],
    ["a method that does not exist", new ApiError("http", "x", 501), [0]],
    ["a broken contract", new ApiError("decode", "x"), [0]],
    ["a page that the person left", new ApiError("cancelled", "x"), [0]],
    ["a defect of the page", new TypeError("x"), [0]],
    ["a server that restarts", new ApiError("http", "x", 503), [0, 1, 3]],
    ["the time limit of a server", new ApiError("http", "x", 408), [0, 1, 3]],
    ["no connection", new ApiError("network", "x"), [0, 1, 3]],
    ["a slow answer", new ApiError("timeout", "x"), [0, 1]],
  ])("asks about %s", async (_name, error, seconds) => {
    await expect(secondsAsked(error)).resolves.toEqual(seconds);
  });
});
