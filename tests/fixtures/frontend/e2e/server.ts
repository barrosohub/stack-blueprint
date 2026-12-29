import type { BrowserContext, Page } from "@playwright/test";

/** A server with one session cookie, which every tab shares. */
export async function startServer(context: BrowserContext): Promise<void> {
  let person: string | null = null;
  await context.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/session") return route.fulfill({ json: { person } });
    if (path === "/api/logout") {
      person = null;
      return route.fulfill({ status: 204 });
    }
    if (path === "/api/login") {
      const { email } = route.request().postDataJSON() as { email: string };
      if (email.startsWith("nobody"))
        return route.fulfill({
          status: 401,
          json: { code: "wrong_login", message: "Unauthorized" },
        });
      person = email.split("@")[0] ?? null;
      return route.fulfill({ status: 204 });
    }
    // Slow, so that the data of another person would be on the screen for a while.
    const owner = person;
    await new Promise((done) => setTimeout(done, 300));
    return route.fulfill({ json: [`order of ${String(owner)}`] });
  });
}

export async function signIn(page: Page, name: string): Promise<void> {
  await page.getByLabel("Email").fill(`${name}@example.test`);
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Sign In" }).click();
}
