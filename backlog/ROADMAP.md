---
title: "Roadmap"
version: "4.15.1"
updated: "2026-12-31"
tier: 4
---

# Roadmap

The [manifesto](../MANIFESTO.md) decides what comes first.

## Current: v4.15.1 (2026-12-31)

- [x] **[One answer to who uses the profile `frontend`](../docs/adr/0041-frontend-profile-scope.md):** React, and TypeScript with no user interface

## Previous: v4.15.0 (2026-12-31)

- [x] **The command for agents cannot touch the files of a project,** also without a temporary folder. A test [runs it](../scripts/test-agent-commands.mjs) in each shell
- [x] **[Trust comes before the code of a project](../docs/adr/0038-trust-before-code.md):** an agent installs and runs only what the person trusts
- [x] **The examples of the pages run against the checker,** with this version and with the last release

## Previous: v4.14.0 (2026-12-31)

- [x] **An agent checks a project without running its programs:** the [safe command](../guides/agent-consumption.md#check-a-project-that-you-do-not-trust), in the skill and in each guide
- [x] **Safer APIs:** private answers stay out of shared caches, and the [Rust template](../templates/rust-api.md#srcguardrs) has the protections of Go and Python
- [x] **[Your own server](../targets/own-server.md):** a deploy that can go back, a backup, and a restore, with a test
- [x] **The checker approves only what it can prove:** [what can start to fail](../guides/migration-paths.md#blueprint-413--414), and the documents that a person must read
- [x] **A [README](../README.md) that shows a problem first,** and rules that keep names, versions, and decisions in agreement

## Previous: v4.13.0 (2026-12-30)

- [x] **The checker is safe with a project that nobody knows:** it reads only normal files inside the repository
- [x] **Fewer healthy projects refused:** other places for tests and configurations, tools in the root of a monorepo, and [checks outside GitHub Actions](../guides/agent-consumption.md)
- [x] **Fewer mistakes accepted:** [what can start to fail](../guides/migration-paths.md#blueprint-412--413)
- [x] **[A waiver that names its packages](../guides/agent-consumption.md#decisions)**

## Previous: v4.12.1 (2026-12-29)

- [x] **The data of one person away from the next:** [the page loads again](../stack/state-and-data.md#when-the-person-changes) after a sign-in and a sign-out, in every tab
- [x] **A refused request says why,** in the [login](../stack/forms.md#integration-pattern) and in the [API client](../templates/api-client.md)
- [x] **[An installable app](../targets/pwa.md)** lets a social login and a download reach the server
- [x] **[The language of the page](../stack/i18n.md#setup),** and a test at the width of a phone

## Previous: v4.12.0 (2026-12-29)

- [x] **[A command that asks if a package exists](../stack/security.md#packages-that-nobody-published),** before an agent installs it
- [x] **[The guide for a new project](../guides/new-project-setup.md)** works from the first command to the last, and a test runs its commands
- [x] **[Next.js as a decision](../guides/nextjs.md):** to stay is the default
- [x] **The evaluation of agents** fails an agent that does what a scenario forbids

## Previous: v4.11.0 (2026-12-29)

- [x] **The stage of the project first (`ADR-063`):** [new, small, or established](../guides/project-stage.md), a banned package that an existing project can keep, and [practices for any stack](../agents/any-stack.md)
- [x] **The data of each person apart:** [the rules](../stack/security.md#access-to-each-object), and a tested part in the Postgres templates of Rust, Go, and Python
- [x] **[When people can use the name and the logo](../TRADEMARKS.md)**

## Previous: v4.10.0 (2026-12-29)

- [x] **Safer workflows (`ADR-062`):** [the rules](../stack/security.md#github-actions-workflows), no stored token in the templates, and zizmor, recommended
- [x] **The wait before a new version,** [in each package manager](../stack/security.md#wait-before-a-new-version), and which vulnerability to fix first
- [x] **A guide for the day when [a malicious package is installed](../guides/malicious-package.md)**

## Previous: v4.9.0 (2026-12-28)

- [x] **The Apache License 2.0** (`ADR-061`), and also MIT for the templates and the code blocks that people copy

## Previous: v4.8.2 (2026-12-28)

- [x] **The address of Postgres in Rust and TypeScript:** the parameters and variables that got around the certificate are refused, with a test for each one
- [x] **The checker** reads the installed version of npm packages, and accepts the script `test`

## Previous: v4.8.1 (2026-12-28)

- [x] **The limit of cost of the agents in Rust and TypeScript:** a timeout of the model counts in full, with a test for each case

## Previous: v4.8.0 (2026-12-28)

- [x] When a project needs an [agent, and a framework](../stack/agents.md) (`ADR-059`)
- [x] A tested [agent in Rust](../templates/rust-agent.md), without a framework
- [x] A tested [agent in TypeScript](../templates/typescript-agent.md), with Vercel AI SDK and a page in React
- [x] A tested [agent in Python](../templates/python-agent.md), with Pydantic AI

## Previous: v4.7.0 (2026-12-27)

- [x] **Animation without a library first, and 3D (`ADR-055`):** [the steps](../stack/styling.md#animation), [when a page needs 3D](../stack/graphics-3d.md), and tested templates for [animation](../templates/animation.md) and [a scene](../templates/three-scene.md)
- [x] **What we only watch (`ADR-056`):** SurrealDB, FalkorDB, and Semantica in `watching` of [stack.yaml](../stack.yaml), a warning in the checker, and a weekly check of their versions and licenses
- [x] **A record of what an AI agent did (`ADR-057`):** [the rules](../stack/agent-records.md), and tested templates for [Postgres](../templates/rust-agent-records.md) and [SQLite](../templates/rust-sqlite-agent-records.md)
- [x] **Python for work that needs its libraries (`ADR-058`):** [when to use it](../stack/python.md#when-to-use-it), profiles, checker support, and tested templates for an [API](../templates/python-api.md) and [Postgres](../templates/python-postgres.md)

## Previous: v4.6.0 (2026-12-26)

- [x] **Manifesto and complete stacks at zero (`ADR-050`):** [seven principles](../MANIFESTO.md) in order, and [four stacks](../guides/cost.md#complete-stacks-at-zero) with their total and their first limit
- [x] **Your own server as the default host for backends (`ADR-051`):** [Docker Compose and Cloudflare Tunnel](../targets/own-server.md), tested in CI
- [x] **Contribution rules that grow with the risk (`ADR-052`):** four levels, a failure checklist, an independent review, and a weekly run that opens an issue
- [x] **Search by meaning in SQLite (`ADR-053`):** [a template](../templates/rust-sqlite-vector-search.md), and a place for LanceDB and Milvus, which are still in test
- [x] **Go as the second backend language (`ADR-054`):** [when to choose it](../rationale/why-go.md), profiles, checker support, a [guide](../stack/go.md), and tested templates for an [API](../templates/go-api.md) and [Postgres](../templates/go-postgres.md)

## Previous: v4.5.1 (2026-12-26)

- [x] **Review of the templates for jobs, databases, and vector search:** lost messages, attempts without a limit, connections that nobody checked, and wrong answers for small customers, corrected with a test for each one

## Previous: v4.5.0 (2026-12-26)

- [x] **Choose a database (`ADR-048`):** [a guide](../stack/databases.md) for SQLite, D1, and Postgres, small graphs in tables, and DuckDB for analysis only, with tested templates for [SQLite](../templates/rust-sqlite.md) and [its jobs](../templates/rust-sqlite-jobs.md)
- [x] **Vector search (`ADR-049`):** [a guide](../stack/vector-search.md) that starts from the need, and tested templates for [pgvector](../templates/rust-vector-search.md) and [Qdrant](../templates/rust-qdrant.md)

## Previous: v4.4.1 (2026-12-26)

- [x] **Audit:** outdated facts, steps that did not work, and pages that assumed a frontend, corrected in the whole repository
- [x] **Safer minimum versions:** the checker rejects versions of Vite, Zod, Tauri, and Wrangler with a known security flaw
- [x] **Post-quantum key exchange (`ADR-047`):** in the Rust templates and the [security page](../stack/security.md#post-quantum-key-exchange)

## Previous: v4.4.0 (2026-12-25)

- [x] **Queues and background jobs (`ADR-046`):** [a guide](../stack/messaging.md) that starts from the need, and tested templates for Cloudflare Queues and Workflows, [Rust](../templates/rust-jobs.md), and [TypeScript](../templates/postgres-jobs.md)
- [x] **MCP server in Rust:** a tested [template](../templates/rust-mcp.md)
- [x] **Cost and stack choice (`ADR-043`, `ADR-044`):** the lowest total cost as a criterion, and Rust first for new backends
- [x] **Oxlint (`ADR-042`):** the default linter, with ESLint as the alternative
- [x] **Security of the pipeline (`ADR-041`, `ADR-045`):** Betterleaks, SkillSpector, and Semgrep without CodeQL
- [x] **Email providers (`ADR-040`):** Resend, Brevo, SMTP2GO, and Cloudflare Email Sending

## Previous: v4.3.0 (2026-12-25)

- [x] **React and Rust in one repository (`ADR-039`):** `apps/web` and `apps/api`, a committed OpenAPI contract, and generated Zod schemas, checked in CI
- [x] **Conventional Commits:** required by a Git hook and in CI

## Previous: v4.2.0 (2026-12-25)

- [x] **Rust backend (`ADR-035`):** profiles, a checker that reads Cargo projects, a guide, documentation, and templates that CI compiles and runs
- [x] **Security review (`ADR-036`):** a pinned external skill, a threat model, and an optional review of each pull request
- [x] **Loading skeletons:** a required rule with a tested template
- [x] **Golden Rust scenarios in real agents:** [results](../evals/README.md#results) for Claude Code and Antigravity; Hermes, Codex, and opencode are pending

## Previous: v4.1.0 (2026-12-25)

- [x] **Checker without a clone:** `npx`, evidence separated from executed checks, permanent decisions, and monorepos
- [x] **Generated guides (`ADR-033`):** one guide for projects, apart from the maintainer guide, with required and default rules
- [x] **ESLint preset and installable skill (`ADR-034`)**
- [x] **Golden scenarios in real agents:** [results](../evals/README.md#results) for Claude Code and Antigravity; the score of Hermes was withdrawn on 2026-12-25

## Previous: v4.0.0 (2026-12-24)

- [x] **Stack Blueprint rename (`ADR-032`):** new project, skill, and Cursor rule names
- [x] **Language-neutral `core`:** the React and Vite baseline moved to the `frontend` stack profile; former requirement IDs keep working in waivers
- [x] **Templates that pass their own gates:** `pnpm test:templates` in CI, `tsc -b`, and replacements for deprecated packages

## Previous: v3.4.0 (2026-12-11)

- [x] **Cloudflare-First Deployment Policy (`ADR-031`):** Cloudflare Workers Static Assets (+ `@cloudflare/vite-plugin` for Worker runtimes) is the mandatory #1 web deployment target; Pages for existing projects only, Vercel/Netlify only on explicit request or recorded Cloudflare non-fit
- [x] **Entry-point streamlining:** `AGENTS.md` canonical, `CLAUDE.md` is a one-line `@AGENTS.md` import, `.cursorrules` and `.github/copilot-instructions.md` removed (four generated entry points)
- [x] **CI and pins:** integrity workflow on PR + manual only with concurrency and pnpm cache, pnpm `12.29.0`, `@google/design.md` `0.5.0`, monthly Dependabot

## Previous: v3.3.0 (2026-12-11)

- [x] **Vite-First Build Policy (`ADR-030`):** Vite ≥8 (Rolldown + Oxc) + Vitest is the mandatory, top-priority build foundation; webpack, Rspack/Rsbuild, Parcel, Create React App, and Next.js are banned without a time-boxed waiver
- [x] **Native-Speed Tooling Policy:** GA Rust/native tooling preferred on the build and test critical path; pre-1.0 tools gated in under-evaluation
- [x] **Version audit:** stable patch refreshes, `package-versions.md` drift fixed, and a tracked [2027 horizon](under-evaluation.md#2027-horizon)

## Previous: v3.2.0 (2026-12-06)

- [x] **Icon library option:** Added **Iconoir** (`iconoir-react` `7.12.2`, MIT, 1,383 icons / 1,671 SVGs including solid variants) as an approved alternative icon library alongside Phosphor and Tabler (Lucide stays default)

## Previous: v3.1.0 (2026-12-06)

- [x] **Cloudflare 2026 GA portfolio (`ADR-029`)** (Hyperdrive, Turnstile, Images & Stream, AI Gateway, Web Analytics, `@cloudflare/vite-plugin@^1.72.0`, Worker Previews + Access, and Workers Observability / Traces)
- [x] **Workers runtime capability catalog** (`targets/cloudflare-platform-capabilities.md` for DO SQLite, Queues, Workflows, Workers AI, Vectorize, AI Search, Realtime, Browser Run, and Containers & Sandboxes)
- [x] **Profile & eval gate** (`profiles/cloudflare-worker-app.json` + golden scenario `cloudflare-static-spa-with-form`)

## Previous: v3.0.0 (2026-12-06)

- [x] **Runtime & toolchain GA refresh** (`Node.js 26 LTS`, `pnpm ≥12`, `Vitest ≥5.0.5`, `MSW ≥3`, `Motion ≥15`, `Storybook ≥11`, `React ≥19.2.9` security floor)
- [x] **Template & DX fixes** (Zod 4 schemas, ESLint `defineConfig`, Vitest 5 `tsconfigPaths`, `React.JSX.Element` return types, `templates/wrangler.jsonc.md`)
- [x] **Hardened conformance & schemas** (glob matching, `min_version` checks, `stack.yaml`-driven banned-package detection, `tauri-app` & `design-system` profiles)

## Previous: v2.0.0 (2026-07-30)

The blueprint baseline now targets TypeScript 7, React 19.2.8, Vite 8,
Vitest 4, Node.js 24 LTS, pnpm 11, React Router 8, Prisma 7, ESLint 10,
Tailwind CSS 4.3, and current production-test tooling.
Zustand remains the primary client state manager. TanStack Store reaching
v1 will trigger an evidence-based review, not an automatic replacement.
Official CLI-First and Impact Preflight are now mandatory governance rules.
Better Auth is now the recommended optional authentication layer.
Data access defaults now cover Prisma for optional ORM-backed server-side access.
Managed services defaults now cover Neon Postgres, Cloudflare D1, Cloudflare R2, Cloudflare KV, and Resend.
pnpm is now the priority package manager, Bun is the alternative runtime,
and Workers Static Assets is the default for new Cloudflare projects;
Cloudflare Pages and Vercel remain supported alternatives.
Drizzle ORM remains under evaluation until it reaches v1 GA.
Advanced technical surfaces now have capability-gated defaults for Markdown,
tables, charts, diagrams, code editing, terminal UI/PTY hosting,
collaboration, and PDF viewing. The Electron target now defines a hardened
process, IPC, packaging, and release boundary. Blueprint drift is checked in CI.
The provisional DESIGN.md Design Contract now provides an opt-in, agent-readable
source of visual intent and design tokens, with a pinned pre-1.0 CLI, Tailwind 4
export, template, and drift validation guidance.

Production Reliability now defines when the approved stack is ready to ship:
protected deterministic CI, Playwright critical journeys, WCAG 2.2 AA evaluation,
field and lab performance budgets, typed environment and API boundaries, MSW
network scenarios, explicit browser support, supply-chain controls, preview smoke,
release identity, rollout, and rollback. Observability and component-platform
tooling are capability-gated instead of blanket project-init dependencies.

Agent-Native Consumption now adds validated machine contracts, composable project
profiles, a consumer skill, generated entry-point parity, local conformance reports,
and golden agent scenarios while preserving the repository as contextual guidance
rather than executable application boilerplate.

## Planned

### Go — What is missing

- [ ] Tested templates for login, background jobs, and an MCP server in Go, when a real project needs one
- [ ] A check of licenses for Go modules

### Python — What is missing

- [ ] Tested templates for login, background jobs, vector search, and an MCP server in Python, when a real project needs one
- [ ] A test of the Python API on Cloudflare Workers
- [ ] A check of licenses for Python packages

### Later — Extended Targets

- [ ] Mobile WebView target documentation
- [ ] React Native / Expo evaluation
- [ ] Capacitor evaluation

### Continuous Maintenance

- [ ] Add field evidence and migration guidance as browser/runtime support changes
- [x] Re-verify pinned GitHub Actions and reliability package versions quarterly (`2026-12-06`; next check Q1 2027)
- [ ] Expand provider-specific preview, rollout, and rollback examples

### Future evidence gates

- [ ] Re-evaluate Zustand against TanStack Store after v1 GA and migration evidence
- [ ] Make React Compiler default only after compatibility and performance validation
- [ ] Replace Oxlint + Prettier with Biome only after rule-parity validation
- [ ] Add TanStack Start only for a proven full-stack use case
- [ ] Replace date-fns with Temporal only when it is Baseline Widely Available
- [ ] Evaluate tsrs, Oxfmt (with Biome), Vite+, fate, and Void in the
      order and with the gates set by the
      [tooling and data evaluation protocol](../docs/research/2026-11-tooling-and-data-evaluation.md)

### 2027 Horizon

- [ ] Adopt Vite 9 after GA, fixture migration, and plugin support (allow-list `server.fs` default)
- [x] Oxlint as the default linter, after a recorded parity run ([ADR-042](../docs/adr/0016-oxlint-default-linter.md))
- [ ] Promote Oxfmt or Vite+ only after Oxfmt 1.0 and a recorded parity run
- [ ] Move TypeScript to 7.1, already GA, after the templates pass with it; then compare tsrs
- [ ] Keep Node.js 26 LTS as default until Node.js 27 enters Active LTS (expected October 2027)
- [ ] Track criteria in [under-evaluation](under-evaluation.md#2027-horizon)

## Principles for Evolution

1. **Conservative updates** — Don't chase trends. Wait for stability.
2. **Semantic versioning** — [One table](../.github/CONTRIBUTING.md#versions) says the version of each change.
3. **Evidence-based** — Each addition answers the [same questions](../.github/CONTRIBUTING.md#adding-or-replacing-a-technology).
4. **Lowest total cost** — Start at zero, and state the cost of each recommendation ([guide](../guides/cost.md)).
5. **One at a time** — Reach one promotion decision at a time. Overlapping
   candidates may be watched together, but are evaluated in a documented
   sequence (see the
   [tooling and data evaluation protocol](../docs/research/2026-11-tooling-and-data-evaluation.md#sequence-and-dependencies)).
