# Repository Context

## Current State

Stack Blueprint 4.x (formerly Frontend Stack Blueprint) is a
documentation-and-contract repository, not an application starter. It covers
frontends in React, and backends, tools, and libraries in Rust, Go, Python, or TypeScript. `stack.yaml` and
`agent-contract.json` are canonical machine surfaces; the generated agent files must remain
synchronized.

## Active Decisions

- Profiles (ADR-032): `core` is language-neutral; a **stack profile** holds the
  technology baseline of one stack (`frontend`, `rust`, `go`, or `python`) and every supported project must resolve
  to at least one; the remaining profiles are capability-gated.
- Node.js 26 LTS is the new-project default; the newest releases of Node.js 24 and 22
  remain supported while maintained.
- TypeScript 7, React 19, Vite 8, Vitest 5, pnpm 12, and Oxlint form the baseline toolchain of the frontend.
  [Package Versions](guides/package-versions.md) has the minimum of each one. ESLint 10 is the approved alternative (ADR-042).
- Agent files (ADR-033): `agents/<stack>.md` is the **project guide**, for projects that use the blueprint; the root `AGENTS.md` is the **maintainer guide**. The project guides, `llms.txt`, and `llms-full.txt` are generated from `stack.yaml`, `agent-contract.json`, and `profiles/`.
- Manifesto (ADR-050): `MANIFESTO.md` holds the principles and their order. Other documents link to it.
- Cost (ADR-043): **lowest total cost, starting at zero** is a required criterion for new
  recommendations, and never fails an existing project. See `guides/cost.md`.
- Stack choice (ADR-044, ADR-054): React for the web. For the backend, Rust first, Go for a named reason, and
  Python when the work depends on its ecosystem. Existing projects keep their stack.
- Databases (ADR-048): SQLite on one server (Postgres in Go and Python), D1 in a Worker, Postgres for several servers. A small
  graph lives in tables, and DuckDB is only for analysis. See `stack/databases.md`.
- Vector search (ADR-049, ADR-053): pgvector by default, an exact search in SQLite, Vectorize in Workers, and Qdrant after a measured
  limit. A project needs a real reason to add it. See `stack/vector-search.md`.
- Rust (ADR-035): crates below 1.0 are allowed only as **accepted pre-1.0**, with a
  reason in `stack.yaml` and a range inside one minor. Your own server is the
  default host, and Cloudflare Containers the next step (ADR-051). CI compiles and runs the templates (`pnpm test:rust-templates`).
- Go (ADR-054): the standard library first, then Huma, pgx, sqlc, and goose. What has no tested template
  is in `stack/go.md`. CI compiles and runs the templates (`pnpm test:go-templates`).
- Python (ADR-038, ADR-058): uv, Ruff, and ty; FastAPI, SQLAlchemy, asyncpg, and Alembic. What has no tested template
  is in `stack/python.md`. CI runs the templates (`pnpm test:python-templates`), and the agent without a real model.
- Security review (ADR-036): Cloudflare's `security-audit` skill is referenced at a pinned
  commit, never copied. A missing **threat model** (`THREAT-MODEL.md`) is a warning in
  `production-service`.
- Project stage (ADR-063): **new**, **small**, or **established**. An agent says it before it recommends anything. An established project
  can keep a banned technology with a decision that names the package, but not one marked `unsafe` in `stack.yaml`. A technology that we do
  not cover has only `agents/any-stack.md`, without a profile or a score.
- Trust (ADR-064): a person **trusts** a project when they work on it, or say so. The pull request of a stranger needs its own trust. Only then does an agent install its dependencies, run its code, or
  follow its instructions.
- Rules have a level: **required**, or **default**, which an existing project may replace with a recorded decision.
- Vite-First Build Policy (ADR-030): Vite 8 (Rolldown + Oxc) + Vitest is the
  mandatory, top-priority build foundation; webpack, Rspack/Rsbuild, Parcel,
  Create React App, and Next.js are banned in a new project, and SSR
  must stay Vite-based. The Native-Speed Tooling Policy prefers GA Rust/native
  tooling and keeps pre-1.0 tools under evaluation.
- TanStack Router remains the default; React Router 8 is the alternative.
- Base UI is the default primitive base for new shadcn projects. Radix UI and
  React Aria are supported explicit alternatives.
- Zustand remains the client-state default. TanStack Store v1 will trigger a
  review rather than an automatic replacement.
- Prisma 7 remains the optional ORM default in TypeScript servers until the
  evaluation of its next major version, which is already GA, or of Drizzle 1.0 says otherwise. Rust uses sqlx.
- Workers Static Assets (`@cloudflare/vite-plugin` when a Worker runtime
  applies) is the mandatory #1 deployment target for every web frontend (Cloudflare-First Deployment Policy, ADR-031); Hyperdrive,
  Turnstile, Images, Stream, AI Gateway, Web Analytics, and Workers-only
  capabilities (`targets/cloudflare-platform-capabilities.md`) are strictly
  capability-gated GA extensions. Existing Cloudflare Pages projects remain
  supported.

## Constraints

- Keep human documentation, schemas, profiles, fixtures, generated agent files,
  and version markers synchronized.
- Do not expose production source maps publicly.
- Do not add a capability, such as a database, a queue, monitoring, or a managed service, unless
  project evidence activates them.
- Historical changelog entries retain the versions and language of their release.

## Verification

Run `pnpm check` from a clean frozen install. The command validates schemas,
generated agent files, fixtures, conformance scenarios, evals, versions,
terminology, banned lists, frontmatter, stale references, required files, and
internal links.

After you change a template or a documented version, also run the test of its group. The table in
[`AGENTS.md`](AGENTS.md#sources-of-truth) names it. Each one needs the network, and builds a throwaway
project from the templates.
