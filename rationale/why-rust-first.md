---
title: "Why Rust First for the Backend"
updated: "2026-12-26"
tier: 3
---

# Why Rust First for the Backend

## Decision

Use Rust for a new API, worker, command-line tool, or MCP server. [Go comes second](why-go-second.md), for a
reason that you can name. Use Python when the work depends on its ecosystem
([ADR-044](../docs/adr/0018-choose-a-stack.md), [ADR-054](../docs/adr/0028-go-second-backend-language.md)).

## Reasons

1. **It costs less to keep running.** A Rust service is one compiled binary, with no interpreter and no
   garbage collector. That matters most for what stays on all day and is idle most of the time, such as
   an API with little traffic or a queue worker. See the [cost guide](../guides/cost.md).
2. **The compiler checks the agent.** Null values, unhandled errors, and data races fail the build, not
   the user.
3. **The contract reaches the screen.** The API writes its OpenAPI file, and
   [CI fails](../templates/react-rust.md) when a change would break the React app.
4. **It is already tested here.** The [Rust stack](../stack/rust.md) has a checker, templates, and CI.

[Our measurement against Go](why-go-second.md#what-we-measured) is small. Our Rust template used less memory than
the one in Go, and about the same processor time for a request that reads the database, when both log each request. [Python](../stack/python.md#what-it-costs) used
much more of both. When a decision depends on speed, measure your own service.

## Choose by the work

| Work                                                     | Choice                        |
| -------------------------------------------------------- | ----------------------------- |
| API, login, webhook, or database work                    | Rust                          |
| Queue worker, or any process that stays on               | Rust                          |
| MCP server or command-line tool                          | Rust                          |
| Calls to a language model with a few tools               | Rust: it is HTTP and JSON     |
| Kubernetes operator, or Terraform provider               | Go: the official tools use it |
| The team knows Go and not Rust                           | Go, with the reason noted     |
| Train or fine-tune a model                               | Python                        |
| Run a model that exists only in a Python library         | Python                        |
| Data science, notebooks, or model evaluation             | Python                        |
| Read documents with a library that exists only in Python | Python                        |
| The team knows only Python, and the traffic is low       | Python, with the reason noted |
| Serve a site, forward `/api`, or run Queues on Workers   | TypeScript, as a thin layer   |
| The project already has a server in another language     | Keep it                       |

When only one part needs Python, keep the public API, login, and queues in Rust, and run that part as a
separate service that can stop when idle.

The [Python stack](../stack/python.md) has its own templates and profiles. It uses more of the machine: see
[the measurement](../stack/python.md#what-it-costs).

## Trade-offs

- Rust takes longer to learn and to compile.
- Some libraries exist only in Python or TypeScript.
- A small team that knows one language well may deliver more with it. People are part of the cost.
