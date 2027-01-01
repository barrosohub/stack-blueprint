---
title: "Package Versions"
version: "4.14.0"
updated: "2026-12-31"
tier: 2
---

# Package Versions

> The npm packages for the web interface and for TypeScript servers. For the others, see the guides for
> [Rust](../agents/rust.md), [Go](../agents/go.md), and [Python](../agents/python.md).

The tables come from [`stack.yaml`](../stack.yaml), which has the whole range and the reason for each minimum.

- **Minimum:** the oldest version to accept, inside the range that we tested. Apart from Node.js, none has a vulnerability in
  [OSV](https://osv.dev). Read on 2026-12-30.
- **any:** we did not set a minimum. Install the tested version.
- **Tested:** the version that we checked, and not always the newest one.

When Install has more than one package, both versions are of the first one, unless the row names another.

Install a package only when the project needs it.

## Core

<!-- versions:core -->

| Package                               | Minimum | Tested  | Install                                                                 |
| ------------------------------------- | ------- | ------- | ----------------------------------------------------------------------- |
| TypeScript                            | ≥7.0    | 7.0.2   | `typescript`                                                            |
| React                                 | ≥19.2.9 | 19.3.1  | `react react-dom`                                                       |
| TanStack Router                       | ≥1.0    | 1.171.0 | `@tanstack/react-router @tanstack/react-router-devtools`                |
| React Router                          | ≥8.5.1  | 8.5.4   | `react-router`                                                          |
| Vite                                  | ≥8.3.7  | 8.4.2   | `vite`                                                                  |
| Vitest                                | ≥5.0.5  | 5.1.2   | `vitest`                                                                |
| Testing Library, for React components | any     | 16.3.3  | `@testing-library/react @testing-library/dom @testing-library/jest-dom` |
| @testing-library/dom                  | any     | 10.4.2  | `@testing-library/dom`                                                  |
| @testing-library/jest-dom             | any     | 8.0.0   | `@testing-library/jest-dom`                                             |

<!-- /versions -->

## Production Reliability

[Production Reliability](../stack/reliability.md) says when each one applies. They are development dependencies, apart from `web-vitals`.

<!-- versions:reliability -->

| Package            | Minimum | Tested | Install                                                 |
| ------------------ | ------- | ------ | ------------------------------------------------------- |
| Playwright         | ≥1.61   | 1.66.0 | `@playwright/test`                                      |
| axe for Playwright | any     | 4.14.1 | `@axe-core/playwright`                                  |
| MSW                | ≥3.0    | 3.0.10 | `msw`                                                   |
| web-vitals         | any     | 6.2.3  | `web-vitals`                                            |
| Lighthouse CI      | any     | 0.16.1 | `@lhci/cli`                                             |
| Storybook          | ≥11.0   | 11.0.5 | `storybook @storybook/react-vite @storybook/addon-a11y` |

<!-- /versions -->

## Contract with the API

[React and Rust](../templates/react-rust.md) shows how to use it. It works the same way with an API in [Go](../templates/go-api.md#with-a-react-app) or
[Python](../templates/python-api.md#with-a-react-app).

<!-- versions:contract -->

| Package | Minimum | Tested | Install |
| ------- | ------- | ------ | ------- |
| Orval   | ≥8.55   | 8.55.0 | `orval` |

<!-- /versions -->

## Tooling

<!-- versions:tooling -->

| Package                        | Minimum | Tested     | Install                             |
| ------------------------------ | ------- | ---------- | ----------------------------------- |
| pnpm                           | ≥12.10  | 12.29.0    | `npm install --global pnpm@12.29.0` |
| Node.js                        | ≥22.22  | 26 LTS     |                                     |
| Bun, as an alternative runtime | ≥1.4.4  | not tested |                                     |

<!-- /versions -->

For Node.js, the minimum is only what the tools accept, and it has published vulnerabilities. **Use the
[newest release of 26, 24, or 22](../stack/tooling.md#runtime-default-nodejs).**

## Quality

<!-- versions:quality -->

| Package                     | Minimum | Tested   | Install                                                                                     |
| --------------------------- | ------- | -------- | ------------------------------------------------------------------------------------------- |
| Oxlint                      | ≥1.99   | 1.99.0   | `oxlint oxlint-tsgolint`                                                                    |
| oxlint-tsgolint             | any     | 7.1.2000 | `oxlint-tsgolint`                                                                           |
| Prettier                    | any     | 3.10.2   | `prettier`                                                                                  |
| Husky                       | any     | 9.1.7    | `husky`                                                                                     |
| lint-staged                 | any     | 17.7.0   | `lint-staged`                                                                               |
| ESLint, the alternative     | ≥10.0   | 10.17.0  | `eslint @eslint/js typescript-eslint eslint-plugin-react-hooks eslint-plugin-react-refresh` |
| @eslint/js                  | any     | 10.0.1   | `@eslint/js`                                                                                |
| typescript-eslint           | any     | 8.75.0   | `typescript-eslint`                                                                         |
| eslint-plugin-react-hooks   | any     | 7.1.1    | `eslint-plugin-react-hooks`                                                                 |
| eslint-plugin-react-refresh | any     | 0.5.8    | `eslint-plugin-react-refresh`                                                               |

<!-- /versions -->

ESLint also needs the TypeScript 6 alias of [its template](../templates/eslint.config.md).

## UI

<!-- versions:ui -->

| Package              | Minimum | Tested  | Install                                                                                      |
| -------------------- | ------- | ------- | -------------------------------------------------------------------------------------------- |
| Base UI, the default | any     | 1.9.0   | `@base-ui/react`                                                                             |
| Radix                | any     | 1.3.4   | `@radix-ui/react-dialog @radix-ui/react-popover @radix-ui/react-select @radix-ui/react-tabs` |
| React Aria           | any     | 1.23.0  | `react-aria-components`                                                                      |
| shadcn/ui            | any     | 4.24.1  | `pnpm dlx shadcn@4.24.1 init --base base --preset nova`                                      |
| Floating UI          | any     | 0.27.20 | `@floating-ui/react`                                                                         |
| Embla Carousel       | any     | 8.6.0   | `embla-carousel-react`                                                                       |
| cmdk                 | any     | 1.1.1   | `cmdk`                                                                                       |

<!-- /versions -->

## Styling

<!-- versions:styling -->

| Package        | Minimum | Tested | Install                         |
| -------------- | ------- | ------ | ------------------------------- |
| Tailwind CSS   | ≥4.0    | 4.3.5  | `tailwindcss @tailwindcss/vite` |
| clsx           | any     | 2.1.1  | `clsx`                          |
| tailwind-merge | any     | 3.7.3  | `tailwind-merge`                |
| Motion         | ≥15.0   | 15.0.2 | `motion`                        |

<!-- /versions -->

## Design Contract (provisional, optional)

<!-- versions:design -->

| Package   | Minimum | Tested | Install                   |
| --------- | ------- | ------ | ------------------------- |
| DESIGN.md | ≥0.4    | 0.5.0  | `@google/design.md@0.5.0` |

<!-- /versions -->

Pin this tool exactly while the specification is below 1.0, and install it only when the project has a `DESIGN.md` in its root.
See [DESIGN.md Design Contract](../stack/design-system.md).

## Data Access

<!-- versions:data -->

| Package    | Minimum | Tested | Install                                 |
| ---------- | ------- | ------ | --------------------------------------- |
| Prisma ORM | ≥7.0    | 7.10.1 | `prisma@^7.10.1 @prisma/client@^7.10.1` |

<!-- /versions -->

Prisma is only for a project with a TypeScript server or Worker. Write the version, because `prisma@latest` is Prisma 8, which is
[not promoted yet](../backlog/under-evaluation.md).

## Authentication

<!-- versions:auth -->

| Package     | Minimum | Tested | Install       |
| ----------- | ------- | ------ | ------------- |
| Better Auth | ≥1.7.16 | 1.7.30 | `better-auth` |

<!-- /versions -->

Its command-line tool is the package `auth`, with the same version. With a Rust API, use [its own login](../stack/rust.md#login). For [Go](../stack/go.md#not-covered-yet) and
[Python](../stack/python.md#not-covered-yet), we have no tested login.

## Data & State

<!-- versions:state -->

| Package             | Minimum | Tested  | Install                                                |
| ------------------- | ------- | ------- | ------------------------------------------------------ |
| Zustand             | ≥5.0    | 5.1.0   | `zustand`                                              |
| TanStack Query      | ≥5.60   | 5.108.7 | `@tanstack/react-query @tanstack/react-query-devtools` |
| React Hook Form     | ≥7.55   | 7.93.0  | `react-hook-form @hookform/resolvers`                  |
| Zod                 | ≥4.6.6  | 4.6.7   | `zod`                                                  |
| @hookform/resolvers | any     | 7.0.13  | `@hookform/resolvers`                                  |
| date-fns            | ≥4.1    | 4.4.0   | `date-fns`                                             |
| @date-fns/tz        | any     | 1.5.0   | `@date-fns/tz`                                         |

<!-- /versions -->

## Content

<!-- versions:content -->

| Package     | Minimum | Tested | Install                                                |
| ----------- | ------- | ------ | ------------------------------------------------------ |
| Lexical     | any     | 0.54.0 | `lexical @lexical/react`                               |
| ProseMirror | ≥1.42.3 | 1.44.1 | `prosemirror-view prosemirror-state prosemirror-model` |
| Shiki       | any     | 4.6.1  | `shiki`                                                |

<!-- /versions -->

An older `prosemirror-view` runs a script that somebody pastes (GHSA-c8x8-7fp4-3x9w).

## i18n

<!-- versions:i18n -->

| Package                   | Minimum | Tested | Install              |
| ------------------------- | ------- | ------ | -------------------- |
| Format.js with react-intl | ≥12.0   | 12.2.3 | `react-intl@^12.2.3` |

<!-- /versions -->

## Observability

<!-- versions:observability -->

| Package       | Minimum | Tested                      | Install                                                      |
| ------------- | ------- | --------------------------- | ------------------------------------------------------------ |
| Sentry        | ≥11.0   | 11.27.0                     | `@sentry/react`                                              |
| OpenTelemetry | any     | api 1.10.0; sdk-trace 3.2.0 | `@opentelemetry/api@~1.10.0 @opentelemetry/sdk-trace@^3.2.0` |
| Statsig       | any     | 3.33.9                      | `@statsig/react-bindings`                                    |

<!-- /versions -->

Keep the `~1.10.0` of `@opentelemetry/api`: the package `@opentelemetry/sdk-trace` accepts no other minor version. Activate only what the
product needs, with a policy for sampling, privacy, retention, and cost.

## Advanced Capabilities (optional)

<!-- versions:advanced -->

| Package                  | Minimum  | Tested  | Install                                                                        |
| ------------------------ | -------- | ------- | ------------------------------------------------------------------------------ |
| Markdown                 | ≥10.0    | 10.1.0  | `react-markdown`                                                               |
| Markdown of GitHub (GFM) | ≥4.0     | 4.0.1   | `remark-gfm`                                                                   |
| Sanitization             | ≥6.0     | 6.0.0   | `rehype-sanitize`                                                              |
| Data tables              | ≥9.0     | 9.3.1   | `@tanstack/react-table`                                                        |
| Charts                   | ≥3.0     | 3.11.3  | `recharts`                                                                     |
| Diagrams                 | ≥12.0    | 12.4.1  | `mermaid@^12.4.1`                                                              |
| 3D                       | ≥0.188   | 0.188.0 | `three@^0.188.0`                                                               |
| Agent in TypeScript      | ≥7.1.20  | 7.1.20  | `--save-exact ai@7.1.20 @ai-sdk/react@4.0.216`                                 |
| Code editor              | ≥6.0     | 6.44.3  | `@codemirror/view @codemirror/state @codemirror/commands @codemirror/language` |
| Terminal                 | ≥6.0     | 6.0.0   | `@xterm/xterm`                                                                 |
| PTY host                 | ≥1.0     | 1.1.0   | `node-pty`                                                                     |
| Collaboration            | ≥13.0    | 13.6.33 | `yjs`                                                                          |
| PDF                      | ≥6.2.108 | 6.5.438 | `pdfjs-dist`                                                                   |

<!-- /versions -->

Write the major version of Mermaid, because npm `latest` is 13, which removed the sandbox for untrusted diagrams.
See [Advanced Capabilities](../stack/advanced-capabilities.md) for when each one applies, and its limits.

## Icons

<!-- versions:icons -->

| Package             | Minimum | Tested | Install                 |
| ------------------- | ------- | ------ | ----------------------- |
| Lucide, the default | any     | 1.90.0 | `lucide-react`          |
| Phosphor            | any     | 2.1.10 | `@phosphor-icons/react` |
| Tabler              | any     | 3.57.0 | `@tabler/icons-react`   |
| Iconoir             | ≥7.11   | 7.12.2 | `iconoir-react`         |

<!-- /versions -->

## Deployment Targets (Cloudflare-First: Workers Static Assets is the mandatory #1 default)

<!-- versions:targets -->

| Package                                      | Minimum | Tested  | Install                           |
| -------------------------------------------- | ------- | ------- | --------------------------------- |
| Wrangler, for Cloudflare Workers             | ≥4.59.1 | 4.173.1 | `wrangler`                        |
| Cloudflare plugin for Vite                   | ≥1.6    | 1.72.2  | `@cloudflare/vite-plugin@^1.72.0` |
| Vercel CLI, only on request                  | any     | 68.6.0  | `vercel`                          |
| Electron                                     | ≥45.0   | 45.7.0  | `electron`                        |
| Electron Forge                               | ≥8.0    | 8.0.1   | `@electron-forge/cli`             |
| electron-updater, only with electron-builder | ≥6.3    | 6.8.11  | `electron-updater`                |
| Tauri                                        | ≥2.11.1 | 2.13.0  | `@tauri-apps/cli`                 |
| vite-plugin-pwa                              | ≥2.0    | 2.0.0   | `vite-plugin-pwa`                 |

<!-- /versions -->

Write the version of the Cloudflare plugin, because npm `latest` is 2, which Wrangler 4 cannot deploy.

## Managed Services (optional, capability-gated)

See [Managed Services](../stack/managed-services.md) and
[Cloudflare Platform Capabilities](../targets/cloudflare-platform-capabilities.md):

- **Portable GA:** Neon Postgres, Cloudflare R2, Cloudflare Turnstile, Cloudflare Images & Stream, Cloudflare AI Gateway, Cloudflare Web Analytics, Resend, Brevo, SMTP2GO
- **Cloudflare Workers GA:** Cloudflare D1, Cloudflare KV, Cloudflare Hyperdrive (Neon ↔ Workers), Durable Objects (SQLite), Queues, Workflows, Workers AI, Vectorize, AI Search, Realtime, Browser Run, Containers & Sandboxes

## Updating Versions

1. Read the minimum and the tested version in the tables above.
2. Run `pnpm outdated` in your project.
3. Update inside the same major version, and write the exact version that you tested.
4. Run the tests.
5. If an update breaks something, go back to the previous version, and report it.
