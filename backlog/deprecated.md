---
title: "Deprecated / Decided Against"
version: "4.14.0"
updated: "2026-12-31"
tier: 4
---

# Deprecated / Decided Against

Technologies that were evaluated and explicitly rejected from the stack. The checker reads its list from
`stack.yaml`, which also has the banned Rust crates, Go modules, and Python packages.

| Technology                | Reason                                                                     | Use Instead                                                                                    |
| ------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Redux**                 | Excessive boilerplate, over-engineered for most apps                       | Zustand + Query                                                                                |
| **MobX**                  | Magic-heavy, harder to debug and reason about                              | Zustand                                                                                        |
| **styled-components**     | Runtime JS overhead, conflicts with Tailwind approach                      | Tailwind CSS                                                                                   |
| **Emotion**               | Same runtime overhead issues as styled-components                          | Tailwind CSS                                                                                   |
| **Jest**                  | Slower, requires extra config for ESM/TypeScript                           | Vitest                                                                                         |
| **Moment.js**             | A legacy project in maintenance mode, mutable, not tree-shakable           | date-fns                                                                                       |
| **Day.js**                | date-fns tree-shakes better in most scenarios                              | date-fns                                                                                       |
| **Formik**                | More re-renders, larger bundle, less maintained                            | React Hook Form + Zod                                                                          |
| **Yup**                   | Weaker TypeScript inference than Zod                                       | Zod                                                                                            |
| **webpack**               | Slower JavaScript pipeline; outside the Vite-First Build Policy            | Vite (Rolldown/Oxc)                                                                            |
| **Rspack / Rsbuild**      | Separate webpack-compatible ecosystem; outside the Vite-First Build Policy | Vite (Rolldown/Oxc)                                                                            |
| **Parcel**                | Smaller plugin ecosystem, no shared test pipeline                          | Vite (Rolldown/Oxc)                                                                            |
| **Create React App**      | Deprecated by the React team                                               | `pnpm create vite`                                                                             |
| **Next.js**               | Non-Vite meta-framework (Turbopack/webpack)                                | Vite SPA or React Router 8 framework mode. [An existing project can stay](../guides/nextjs.md) |
| **chrono** (Rust)         | Unmaintained (RUSTSEC-2026-0543)                                           | jiff                                                                                           |
| **dgrijalva/jwt-go** (Go) | Archived, with an authorization bypass (GO-2020-0017)                      | golang-jwt/jwt                                                                                 |
| **python-jose** (Python)  | Accepts forged tokens, with no fix (GHSA-3qf3-8w2g-rqmx)                   | PyJWT                                                                                          |
| **pycrypto** (Python)     | Archived, with vulnerabilities that have no fix (CVE-2013-7459)            | cryptography                                                                                   |
| **aioredis** (Python)     | Archived; it moved into redis                                              | redis                                                                                          |
| **golang/mock** (Go)      | Archived                                                                   | go.uber.org/mock                                                                               |
| **golang/protobuf** (Go)  | Archived, superseded                                                       | google.golang.org/protobuf                                                                     |

## Rules

- Technologies on this list are **banned** from new projects
- If an existing project uses them, first [see its stage](../guides/project-stage.md). When its owner wants to leave one, [the migration guide](../guides/migration-paths.md) shows how
- Agents MUST NOT suggest or install banned technologies
- The end of a ban needs an issue, an ADR, the owner's decision, and a MAJOR version
- The owner of an existing project can keep one that works, with a [decision that names it](../guides/agent-consumption.md#decisions) ([ADR-063](../docs/adr/0037-project-stage.md)). One marked `unsafe` in `stack.yaml` accepts only a waiver with a date
