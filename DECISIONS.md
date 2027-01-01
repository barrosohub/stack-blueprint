# Architecture Decision Records

This document summarizes the major technology decisions made for the
Stack Blueprint. The detail of each one is in `rationale/` (ADR-001 to ADR-026) or
in `docs/adr/` (ADR-027 and later).

## Active Decisions

| #       | Decision                                                                      | Date       | Rationale                                                                    |
| ------- | ----------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------- |
| ADR-001 | React as UI framework                                                         | 2026-02-28 | [why-react.md](rationale/why-react.md)                                       |
| ADR-002 | Vite as build tool                                                            | 2026-02-28 | [why-vite.md](rationale/why-vite.md)                                         |
| ADR-003 | Vitest as test runner                                                         | 2026-02-28 | [why-vitest.md](rationale/why-vitest.md)                                     |
| ADR-004 | Zustand + TanStack Query for state                                            | 2026-02-28 | [why-tanstack.md](rationale/why-tanstack.md)                                 |
| ADR-005 | TanStack Router as default router                                             | 2026-02-28 | [why-tanstack-router.md](rationale/why-tanstack-router.md)                   |
| ADR-006 | Base UI default; Radix UI remains a supported alternative                     | 2026-07-30 | [why-radix.md](rationale/why-radix.md)                                       |
| ADR-007 | shadcn/ui as recommended pre-styled UI                                        | 2026-02-28 | [why-shadcn-ui.md](rationale/why-shadcn-ui.md)                               |
| ADR-008 | Tailwind CSS for styling                                                      | 2026-02-28 | [why-tailwind.md](rationale/why-tailwind.md)                                 |
| ADR-009 | React Hook Form + Zod for forms                                               | 2026-02-28 | [why-rhf-zod.md](rationale/why-rhf-zod.md)                                   |
| ADR-010 | date-fns for date manipulation                                                | 2026-02-28 | [why-date-fns.md](rationale/why-date-fns.md)                                 |
| ADR-011 | Lexical over ProseMirror (primary)                                            | 2026-02-28 | [why-lexical-over-prosemirror.md](rationale/why-lexical-over-prosemirror.md) |
| ADR-012 | Electron vs Tauri comparison                                                  | 2026-02-28 | [electron-vs-tauri.md](rationale/electron-vs-tauri.md)                       |
| ADR-013 | Better Auth for optional authentication                                       | 2026-03-09 | [why-better-auth.md](rationale/why-better-auth.md)                           |
| ADR-014 | Neon for optional managed Postgres                                            | 2026-03-09 | [why-neon.md](rationale/why-neon.md)                                         |
| ADR-015 | Cloudflare R2 for optional object storage                                     | 2026-03-09 | [why-cloudflare-r2.md](rationale/why-cloudflare-r2.md)                       |
| ADR-016 | Resend for optional email delivery                                            | 2026-03-09 | [why-resend.md](rationale/why-resend.md)                                     |
| ADR-017 | pnpm as default package manager                                               | 2026-03-09 | [why-pnpm.md](rationale/why-pnpm.md)                                         |
| ADR-018 | Bun as alternative JavaScript runtime                                         | 2026-03-09 | [why-bun-runtime.md](rationale/why-bun-runtime.md)                           |
| ADR-019 | Cloudflare Pages vs Vercel for cloud frontend deployment (updated by ADR-031) | 2026-03-09 | [cloudflare-workers-vs-vercel.md](rationale/cloudflare-workers-vs-vercel.md) |
| ADR-020 | Prisma as optional TypeScript ORM                                             | 2026-03-09 | [why-prisma.md](rationale/why-prisma.md)                                     |
| ADR-021 | Cloudflare D1 as Cloudflare-specific serverless database option               | 2026-03-09 | [why-cloudflare-d1.md](rationale/why-cloudflare-d1.md)                       |
| ADR-022 | Cloudflare KV for optional key-value storage                                  | 2026-03-09 | [why-cloudflare-kv.md](rationale/why-cloudflare-kv.md)                       |
| ADR-023 | Capability-gated advanced frontend libraries                                  | 2026-07-13 | [why-advanced-capabilities.md](rationale/why-advanced-capabilities.md)       |
| ADR-024 | DESIGN.md as provisional optional design contract                             | 2026-07-13 | [why-design-md.md](rationale/why-design-md.md)                               |
| ADR-025 | Production Reliability as a verifiable, profile-based contract                | 2026-07-13 | [why-production-reliability.md](rationale/why-production-reliability.md)     |
| ADR-026 | Agent-native contracts for deterministic blueprint consumption                | 2026-07-13 | [why-agent-native-contracts.md](rationale/why-agent-native-contracts.md)     |

The rows below come from the files of `docs/adr/`: `pnpm generate:agents` writes them. The file `0001` has the decision ADR-027, because the
first 26 have no file there. ADR-060 is kept for a proposal under review.

<!-- decisions -->

| #       | Decision                                                        | Date       | Record                                                                                                                                      |
| ------- | --------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR-027 | Frontend Stack Blueprint 2.0 Modernization                      | 2026-07-30 | [0001-frontend-stack-2-modernization.md](docs/adr/0001-frontend-stack-2-modernization.md)                                                   |
| ADR-028 | Frontend Stack Blueprint 3.0 Modernization                      | 2026-12-06 | [0002-frontend-stack-3-modernization.md](docs/adr/0002-frontend-stack-3-modernization.md)                                                   |
| ADR-029 | Cloudflare 2026 Ecosystem Expansion                             | 2026-12-06 | [0003-cloudflare-2026-ecosystem-expansion.md](docs/adr/0003-cloudflare-2026-ecosystem-expansion.md)                                         |
| ADR-030 | Vite-First Build Policy and Native-Speed Tooling                | 2026-12-11 | [0004-vite-first-native-speed-tooling.md](docs/adr/0004-vite-first-native-speed-tooling.md)                                                 |
| ADR-031 | Cloudflare-First Deployment Policy and Entry-Point Streamlining | 2026-12-11 | [0005-cloudflare-first-deployment-and-entrypoint-streamlining.md](docs/adr/0005-cloudflare-first-deployment-and-entrypoint-streamlining.md) |
| ADR-032 | Stack Blueprint Rename and Language-Neutral Core                | 2026-12-24 | [0006-stack-blueprint-rename-and-neutral-core.md](docs/adr/0006-stack-blueprint-rename-and-neutral-core.md)                                 |
| ADR-033 | Generated Agent Guides and Rule Levels                          | 2026-12-24 | [0007-generated-guides-and-rule-levels.md](docs/adr/0007-generated-guides-and-rule-levels.md)                                               |
| ADR-034 | ESLint Preset and Installable Skill                             | 2026-12-24 | [0008-eslint-preset-and-installable-skill.md](docs/adr/0008-eslint-preset-and-installable-skill.md)                                         |
| ADR-035 | Rust Stack                                                      | 2026-12-25 | [0009-rust-stack.md](docs/adr/0009-rust-stack.md)                                                                                           |
| ADR-036 | Security Review with an External Skill                          | 2026-12-25 | [0010-security-review.md](docs/adr/0010-security-review.md)                                                                                 |
| ADR-037 | AGENTS.md as the Only Root Entry Point                          | 2026-12-25 | [0011-agents-md-only.md](docs/adr/0011-agents-md-only.md)                                                                                   |
| ADR-038 | Python Stack Foundation                                         | 2026-12-25 | [0012-python-stack-foundation.md](docs/adr/0012-python-stack-foundation.md)                                                                 |
| ADR-039 | React and Rust in One Repository                                | 2026-12-25 | [0013-react-and-rust-in-one-repository.md](docs/adr/0013-react-and-rust-in-one-repository.md)                                               |
| ADR-040 | Email Providers                                                 | 2026-12-25 | [0014-email-providers.md](docs/adr/0014-email-providers.md)                                                                                 |
| ADR-041 | Secret Scanning with Betterleaks                                | 2026-12-25 | [0015-secret-scanning.md](docs/adr/0015-secret-scanning.md)                                                                                 |
| ADR-042 | Oxlint as the Default Linter                                    | 2026-12-25 | [0016-oxlint-default-linter.md](docs/adr/0016-oxlint-default-linter.md)                                                                     |
| ADR-043 | Lowest Total Cost, Starting at Zero                             | 2026-12-25 | [0017-lowest-total-cost.md](docs/adr/0017-lowest-total-cost.md)                                                                             |
| ADR-044 | React for the Web, Rust First for the Backend                   | 2026-12-25 | [0018-choose-a-stack.md](docs/adr/0018-choose-a-stack.md)                                                                                   |
| ADR-045 | Scan Agent Skills, and Semgrep Without CodeQL                   | 2026-12-25 | [0019-scan-agent-skills-and-code.md](docs/adr/0019-scan-agent-skills-and-code.md)                                                           |
| ADR-046 | Queues and Background Jobs                                      | 2026-12-25 | [0020-queues-and-background-jobs.md](docs/adr/0020-queues-and-background-jobs.md)                                                           |
| ADR-047 | Post-Quantum Key Exchange                                       | 2026-12-25 | [0021-post-quantum-key-exchange.md](docs/adr/0021-post-quantum-key-exchange.md)                                                             |
| ADR-048 | Choose a Database                                               | 2026-12-26 | [0022-choose-a-database.md](docs/adr/0022-choose-a-database.md)                                                                             |
| ADR-049 | Vector Search                                                   | 2026-12-26 | [0023-vector-search.md](docs/adr/0023-vector-search.md)                                                                                     |
| ADR-050 | One Manifesto, With an Order                                    | 2026-12-26 | [0024-manifesto.md](docs/adr/0024-manifesto.md)                                                                                             |
| ADR-051 | Your Own Server Is the Default Host for Rust                    | 2026-12-26 | [0025-own-server-for-rust.md](docs/adr/0025-own-server-for-rust.md)                                                                         |
| ADR-052 | Contribution Rules Grow With the Risk                           | 2026-12-26 | [0026-contribution-levels.md](docs/adr/0026-contribution-levels.md)                                                                         |
| ADR-053 | Five Vector Databases, and an Exact Search in SQLite            | 2026-12-26 | [0027-five-vector-databases.md](docs/adr/0027-five-vector-databases.md)                                                                     |
| ADR-054 | Go as the Second Backend Language                               | 2026-12-26 | [0028-go-second-backend-language.md](docs/adr/0028-go-second-backend-language.md)                                                           |
| ADR-055 | Animate Without a Library First, and three.js for 3D            | 2026-12-26 | [0029-animation-ladder-and-3d.md](docs/adr/0029-animation-ladder-and-3d.md)                                                                 |
| ADR-056 | Say What We Only Watch                                          | 2026-12-26 | [0030-watched-technologies.md](docs/adr/0030-watched-technologies.md)                                                                       |
| ADR-057 | Record What Agents Do in the Database of the Project            | 2026-12-26 | [0031-agent-records.md](docs/adr/0031-agent-records.md)                                                                                     |
| ADR-058 | The Python Stack                                                | 2026-12-26 | [0032-python-stack.md](docs/adr/0032-python-stack.md)                                                                                       |
| ADR-059 | An Agent Proposes, and the Project Acts                         | 2026-12-27 | [0033-ai-agents.md](docs/adr/0033-ai-agents.md)                                                                                             |
| ADR-061 | Apache 2.0, and Also MIT for What You Copy                      | 2026-12-28 | [0035-license.md](docs/adr/0035-license.md)                                                                                                 |
| ADR-062 | Scan the Workflows with zizmor                                  | 2026-12-28 | [0036-scan-workflows.md](docs/adr/0036-scan-workflows.md)                                                                                   |
| ADR-063 | The Stage of the Project Comes First                            | 2026-12-29 | [0037-project-stage.md](docs/adr/0037-project-stage.md)                                                                                     |
| ADR-064 | Trust Comes Before the Code of a Project                        | 2026-12-31 | [0038-trust-before-code.md](docs/adr/0038-trust-before-code.md)                                                                             |
| ADR-065 | A Protection Needs Evidence From Outside of Itself              | 2026-12-31 | [0039-independent-evidence.md](docs/adr/0039-independent-evidence.md)                                                                       |
| ADR-066 | Nobody Exempts Their Own Change From Review                     | 2026-12-31 | [0040-review-exemptions.md](docs/adr/0040-review-exemptions.md)                                                                             |
| ADR-067 | Who Uses the Frontend Profile                                   | 2026-12-31 | [0041-frontend-profile-scope.md](docs/adr/0041-frontend-profile-scope.md)                                                                   |
| ADR-068 | A Command in a Page Is Code                                     | 2027-01-01 | [0042-commands-in-pages.md](docs/adr/0042-commands-in-pages.md)                                                                             |

<!-- /decisions -->

## Principles

- New decisions go in `docs/adr/`; `rationale/` explains one technology
- New decisions follow the same format: `Status`, `Decided by`, `Changes` or `Completes`, `Updated by`, and `Related`, and then the context
- A record has one `Changes` entry for each decision that it changes, and that decision gets an `Updated by`
- ADR-001 to ADR-026 are pages of `rationale/`. Only some of them say what changed later, and the later record always does
- [One table](.github/CONTRIBUTING.md#versions) says the version of each change
