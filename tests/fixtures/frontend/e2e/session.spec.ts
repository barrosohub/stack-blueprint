import { expect, type Page, test } from "@playwright/test";

import { signIn, startServer } from "./server.ts";

/** Writes down each text of the orders in this tab, also in the pages that came before, or one that is there for a moment. */
async function recordOrders(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.exposeFunction("sawOrders", (text: string) => {
    if (seen.at(-1) !== text) seen.push(text);
  });
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const text = document.querySelector("[data-testid=orders]")?.textContent;
      const { sawOrders } = window as unknown as {
        sawOrders: (text: string) => void;
      };
      if (text) sawOrders(text);
    }).observe(document, {
      characterData: true,
      childList: true,
      subtree: true,
    });
  });
  return seen;
}

test("a refused login says so", async ({ context, page }) => {
  await startServer(context);
  await page.goto("/");
  await signIn(page, "nobody");
  await expect(page.getByRole("alert")).toHaveText(
    "The email or the password is wrong.",
  );
});

test("the next person never sees the data of the last one", async ({
  context,
  page,
}) => {
  await startServer(context);
  const other = await context.newPage();
  const seen = [await recordOrders(page), await recordOrders(other)];
  await page.goto("/");
  await signIn(page, "ada");
  await expect(page.getByTestId("orders")).toHaveText("order of ada");
  await other.goto("/");
  await expect(other.getByTestId("orders")).toHaveText("order of ada");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email")).toBeVisible();
  // The other tab loses the data at once.
  await expect(other.getByTestId("orders")).toHaveCount(0, { timeout: 1000 });
  await expect(other.getByLabel("Email")).toBeVisible();

  await signIn(page, "bob");
  await expect(page.getByTestId("orders")).toHaveText("order of bob");
  await expect(other.getByTestId("orders")).toHaveText("order of bob");
  for (const texts of seen)
    expect(texts).toEqual([
      "Loading",
      "order of ada",
      "Loading",
      "order of bob",
    ]);
});

test("the data leaves a tab where the person answers that they stay", async ({
  context,
  page,
}) => {
  await startServer(context);
  await page.goto("/");
  await signIn(page, "ada");
  await expect(page.getByTestId("orders")).toHaveText("order of ada");
  // The usual guard of a form that is not saved. The browser asks only after a click.
  await page.evaluate(() => {
    window.addEventListener("beforeunload", (event) => {
      event.preventDefault();
    });
  });
  await page.getByRole("button", { name: "Write to us" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  let asked = 0;
  page.on("dialog", (dialog) => {
    asked += 1;
    void dialog.dismiss();
  });

  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Sign out" }).click();
  await expect(other.getByLabel("Email")).toBeVisible();
  await expect.poll(() => asked).toBe(1);
  await expect(page.getByTestId("orders")).toHaveCount(0, { timeout: 1000 });
  // The dialog was open. React closes it without an error.
  await page.keyboard.press("Escape");
  await page.evaluate(() => new Promise((done) => setTimeout(done, 500)));
  expect(errors).toEqual([]);
});

/** Playwright turns off the cache that lets "Back" show an old page, so this is its event. */
function comeBack(page: Page): Promise<number> {
  return page.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
    return document.body.childElementCount;
  });
}

test('"Back" keeps the page, and loads it again only after a change', async ({
  context,
  page,
}) => {
  await startServer(context);
  await page.goto("/");
  await signIn(page, "ada");
  await expect(page.getByTestId("orders")).toHaveText("order of ada");
  let loads = 0;
  page.on("load", () => (loads += 1));
  expect(await comeBack(page)).toBeGreaterThan(0);

  // What another tab wrote while this page was away. The same page gets no event.
  await page.evaluate(() => {
    localStorage.setItem("session-changed", "another change");
  });
  expect(await comeBack(page)).toBe(0);
  await expect.poll(() => loads).toBe(1);
  await expect(page.getByTestId("orders")).toHaveText("order of ada");
});

test("a browser that blocks the data of sites still signs out", async ({
  context,
  page,
}) => {
  await startServer(context);
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get: () => {
        throw new DOMException("Access is denied", "SecurityError");
      },
    });
  });
  await page.goto("/");
  await signIn(page, "ada");
  await expect(page.getByTestId("orders")).toHaveText("order of ada");
  expect(await comeBack(page)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email")).toBeVisible();
});
