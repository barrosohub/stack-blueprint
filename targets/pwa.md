---
title: "PWA Target"
version: "4.12.1"
updated: "2026-12-29"
tier: 2
target: "pwa"
---

# PWA Target

> Progressive Web Apps — web applications with offline support and installable delivery.

## When to Use

- Web app needs offline capability
- App install experience on mobile/desktop without app stores
- Push notifications required
- Background sync needed

## Stack Addition

| Technology      | Version        | Install                              |
| --------------- | -------------- | ------------------------------------ |
| vite-plugin-pwa | ≥2.0 (`2.0.0`) | `pnpm add -D vite-plugin-pwa@^2.0.0` |

## Configuration

This is the [Vite configuration](../templates/vite.config.md) with the plugin:

```typescript
// vite.config.ts
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["favicon.ico", "robots.txt", "apple-touch-icon.png"],
      manifest: {
        name: "My App",
        short_name: "App",
        description: "App description",
        theme_color: "#ffffff",
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
        ],
      },
      workbox: {
        // What the server answers. Every other address opens the page of the app, also offline.
        navigateFallbackDenylist: [/^\/api(?:[/?]|$)/],
      },
    }),
  ],
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    port: 3000,
  },
  build: {
    target: "baseline-widely-available",
    sourcemap: false,
  },
});
```

## Key Considerations

- **Service Worker:** `vite-plugin-pwa` generates the service worker using Workbox.
- **Addresses of the server:** The service worker answers every navigation with the page of the app. Without
  `navigateFallbackDenylist`, the return of a social login and a download from the API never arrive at the server. Add
  each address that the server answers, and each file that people open by its address, such as a `terms.pdf` in
  `public/`. The pattern reads the whole path, with `base`, and the query. Offline, these addresses show the error of the
  browser.
- **People who already have the app:** The old service worker goes on until the person accepts the update or closes every
  tab, so a correction here arrives late. With `registerType: "prompt"`, nobody sees a question until you show one.
- **Caching strategies:** Document caching, invalidation, and storage limits in `docs/pwa-cache-policy.md`. Never cache authenticated private responses into public runtime caches.
- **Update recovery:** Prefer `registerType: "prompt"` with `useRegisterSW` from `virtual:pwa-register/react` so users can explicitly reload into new releases without breaking open stateful sessions; use `autoUpdate` only when silent reloads are safe.
- **Offline E2E:** Verify installability, offline behavior, and update recovery in `e2e/pwa.spec.ts` against the production build (`vite preview`). Start with the [test below](#offline-test).
- **Assets:** Provide icons in 192x192 and 512x512 at minimum.

## Offline Test

```typescript
// e2e/pwa.spec.ts
import { expect, test } from "@playwright/test";

test("opens offline, and leaves the API to the server", async ({
  context,
  page,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The service worker answers from the second visit on.
  const app = await page.goto("/");
  expect(app?.fromServiceWorker()).toBe(true);

  const api = await page.goto("/api/auth/callback/google?code=1");
  expect(api?.fromServiceWorker()).toBe(false);

  await context.setOffline(true);
  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible();
});
```

## PWA Checklist

- [ ] Web manifest with name, short_name, icons, and theme color
- [ ] Service worker with explicit Workbox cache policy (`docs/pwa-cache-policy.md`)
- [ ] A social login and a download from the API still work after the second visit
- [ ] Update-recovery flow verified (`registerType: "prompt"` or documented safe `autoUpdate`)
- [ ] Offline and update recovery Playwright tests (`e2e/pwa.spec.ts`)
- [ ] HTTPS (required for service workers in production)
- [ ] App icons and mobile metadata configured
