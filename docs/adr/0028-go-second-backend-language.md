---
title: "ADR-054: Go as the Second Backend Language"
version: "4.6.0"
updated: "2026-12-26"
tier: 3
---

# ADR-054: Go as the Second Backend Language

- **Status:** Accepted (`2026-12-26`)
- **Decided by:** the owner, on 2026-12-25: "Incluir Go. A prioridade de backend passa a ser 1º Rust, 2º Go, 3º Python."
- **Changes:** [ADR-044](0018-choose-a-stack.md), which went from Rust straight to Python
- **Related:** [Why Go second](../../rationale/why-go-second.md), [Go](../../stack/go.md)

## Context

ADR-044 put Rust first for a new backend and Python where its ecosystem is needed. That left no answer for
work whose official tools are in Go, such as a Kubernetes operator, or for a team that knows Go and not
Rust. An agent could propose a rewrite in Rust that nobody needs.

## Decision

1. **The order for a new backend is Rust, Go, Python.**
2. **Rust stays the answer when nobody gives a reason.** An agent proposes Go only for a reason that it
   names: the official tools are in Go, a required SDK exists in Go and not in Rust, or the team that will
   maintain the project knows Go and not Rust. "It compiles faster" is true, but is not enough alone.
3. **An existing Go project stays in Go,** with the framework that it has.
4. **The stack:** the standard library first, then Huma for validation and OpenAPI, pgx with sqlc and goose
   for Postgres, and golangci-lint, the race detector, and govulncheck as checks.
5. **Two profiles:** `go` and `go-api`. The checker reads `go.mod` and `go.work` without Go installed.
6. **Postgres is the database for a new Go project,** also on one server. [ADR-048](0022-choose-a-database.md) puts SQLite
   there, and we have no tested template for SQLite in Go. A project that already has SQLite keeps it.
7. **Not on Workers.** Go runs there only as WebAssembly. The default host is
   [your own server](0025-own-server-for-rust.md), as for Rust.

## Evidence

A project built from the [API template](../../templates/go-api.md) and the
[Postgres template](../../templates/go-postgres.md), on 2026-12-26, on Arm:

| Question                                               | Result                                                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Do instances that start together collide?              | No. Five started at once, and the migration ran once. goose needs a session locker for that                   |
| Is the key exchange with Postgres post-quantum?        | Yes, without a setting. A server that accepts only `X25519MLKEM768` answered, also with the image             |
| Does the React app read the contract of a Go API?      | Yes. The web half of the [React template](../../templates/react-rust.md) passed its type check unchanged      |
| Does the cause of an error reach the client?           | **Yes, by default.** Huma sends its text, also with a 409. The template hides it, and a test proves it        |
| Does a panic give a 500?                               | **Not by default.** The connection closes, and the log has no line of the code. The template does both        |
| Are the times in an answer the same on every computer? | **Not by default.** pgx uses the local time zone. The template reads them as UTC                              |
| Is a connection that others can read refused?          | **Not by default.** pgx connects without TLS, or accepts any certificate. The template asks for `verify-full` |
| Does the previous version start after a new migration? | Yes. goose ignores a migration that it does not know                                                          |
| How big is it?                                         | An image of 5 MB to download, and 11 MB of memory when idle. Rust: 15 MB, because of its base image, and 7 MB |

## Cost

- **The complete stack stays at $0** on a machine that you have, the same as with Rust. The next step is Cloudflare
  Containers, from $5 a month.
- **One free host less:** a small API in Rust or TypeScript can also run on Workers, and one in Go cannot.
- **Memory and processor time:** see [the measurement](../../rationale/why-go-second.md#what-we-measured).

## How to leave

The contract is an OpenAPI file, the data is in Postgres, and the queries are plain SQL files. Another language can take
over one route at a time behind the same address, and the clients do not notice.

## What would change this decision

- Huma, pgx, sqlc, or goose stops receiving security fixes, and has no maintained replacement.
- Workers runs Go without WebAssembly. Then point 7 has no reason.
- The reasons for Go stop appearing in real projects. Then two languages cost more than they give.

## Alternatives

- **Python second:** rejected. The reason to choose Python is its ecosystem, and this work does not need it.
- **Only a sentence that allows Go, without profiles:** rejected. An agent would have no rules to follow, and
  the checker nothing to check.
- **Gin, Echo, or Fiber as the default:** rejected. Since Go 1.22, `net/http` matches methods and path
  parameters. Fiber does not use `net/http`, so the middleware of the ecosystem does not fit it.
- **GORM:** rejected as a default. sqlc checks the SQL before the program runs, and the reader sees the SQL.
- **Requiring Huma in the profile:** rejected. A small service with `net/http` alone is good Go.

## Consequences

- One more language to maintain: versions, templates, and a CI job.
- **Not covered yet:** login, background jobs, SQLite, vector search, an MCP server, and a check of licenses.
  The [Go page](../../stack/go.md#not-covered-yet) says what to do for each.
- Python moves to `4.7.0`, and AI agents to `4.8.0`.

## Versioning

**MINOR (`4.6.0`).** New projects get one more option. No existing project has to change.
