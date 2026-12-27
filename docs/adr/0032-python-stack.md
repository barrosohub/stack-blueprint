---
title: "ADR-058: The Python Stack"
version: "4.6.0"
updated: "2026-12-26"
tier: 3
---

# ADR-058: The Python Stack

- **Status:** Accepted (`2026-12-26`)
- **Decided by:** the owner. On 2026-12-25, that Python comes before AI agents, and that a package with the license LGPL-3.0 is accepted
  when the project does not change it. On 2026-12-26: "depois da Devolutiva 5, segue com a stack Python". Written by Claude Code with
  Claude Opus 5.6
- **Completes:** [ADR-038](0012-python-stack-foundation.md), which chose the tools and the API frameworks, and left out profiles, checker, and
  templates
- **Related:** [Python](../../stack/python.md), [ADR-044](0018-choose-a-stack.md), [ADR-054](0028-go-second-backend-language.md)

## Context

The blueprint sends machine learning, data science, and documents to Python, and then says that it does not support Python. An agent had
no version, no rule, and no template, and the checker did not read `pyproject.toml`. Most agent frameworks are also in Python, and the
decision about them waits for this one.

## Decision

1. **Python stays the third choice for a new backend,** after Rust and Go. The reason is a library that only Python has, or a team that knows
   only Python. Calls to a language model are not a reason: they are HTTP and JSON.
2. **When only one part needs Python, only that part is in Python,** as a separate service.
3. **Python 3.14 for a new project.** The checker accepts 3.11 or later, the versions that still get security fixes.
4. **The stack:** uv, Ruff, and ty; FastAPI on Uvicorn; SQLAlchemy, asyncpg, and Alembic for Postgres; pydantic-settings, structlog, httpx2, and
   pytest.
5. **pip-audit looks for vulnerabilities.** ADR-038 left this open. `uv audit` found the same vulnerable package in our test, but uv says that
   it is experimental.
6. **A new release waits seven days** (`exclude-newer`), as the pnpm setting of the frontend does. A package
   without a wheel is refused (`no-build`), because it runs its own code during the installation.
7. **Two profiles:** `python` and `python-api`. The checker reads `pyproject.toml` and the lockfile without Python installed. It also accepts
   the lockfile of Poetry or PDM, mypy, and Pyright, so an existing project does not have to change its tools.
8. **Three packages are banned,** because nobody maintains them or a vulnerability has no fix: `python-jose`, `pycrypto`, and `aioredis`.
9. **Postgres is the database of a new Python project,** as in Go: we have no tested template for SQLite in Python.

## Evidence

A project built from the [API template](../../templates/python-api.md) and the [Postgres template](../../templates/python-postgres.md), on
2026-12-26, on Arm, with Python 3.14.11:

| Question                                                               | Result                                                                                                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Does an invalid request send its own input back?                       | **Yes, by default.** FastAPI repeats the value, which can be a password. The template sends the field and the rule                   |
| Does an error of the database write the values of the user to the log? | **Yes, by default.** SQLAlchemy shows the parameters, and Postgres the row. The template removes both                                |
| Is there a limit for the body and the time of a request?               | **Not by default.** The template sets both                                                                                           |
| Is the data saved when the client gets a 201?                          | **Not always, by default.** A dependency with `yield` commits after the answer. The template commits before it                       |
| Can another site write with the cookies of the user?                   | **Nothing stops it by default.** The template refuses it                                                                             |
| Do instances that start together collide in the migrations?            | **Alembic takes no lock.** With the one of the template, two that started at once on an empty database both worked, six times in six |
| Is a connection that others can read refused?                          | **Not by default.** asyncpg connects without TLS, or accepts any certificate. The template asks for `verify-full`                    |
| Is the key exchange post-quantum?                                      | Yes, without a setting, with the image of the template: a server that accepts only `X25519MLKEM768` answered                         |
| Does a query stop when its request ends?                               | Yes. Of 15 that we cancelled, none kept running, and the pool stayed whole                                                           |
| Does the React app read the contract of a Python API?                  | Yes. The web half of the [React template](../../templates/react-rust.md) passed its type check unchanged                             |
| Does the previous version start after a new migration?                 | **Not by default.** Alembic stops at a version that it does not know. The template starts, and writes a warning                      |

## Cost

- **The complete stack stays at $0** on a machine that you have, the same as with Rust. The next step is Cloudflare Containers, from $5 a month.
- **It uses more of the machine:** about 94 MB of memory when idle, against 7 MB in Rust, and ten times the processor time to read a row. See [the measurement](../../stack/python.md#what-it-costs).
- No new service, and no paid tool.

## How to leave

The contract is an OpenAPI file, and the data is in Postgres. Another language can take over one route at a time behind the same address.
Each tool also has a way back: `pyproject.toml` is a standard, the rules of Ruff have the names of Flake8, and mypy reads the same types.

## What would change this decision

- `uv audit` becomes stable. Then pip-audit has no reason, and one dependency less.
- FastAPI or SQLAlchemy stops receiving security fixes.
- A measured project needs more from one process: then try Granian, or plain asyncpg for the slow query.
- FastAPI, Uvicorn, asyncpg, uv, and Ruff are below 1.0. Each has its reason in `pre_1_0` in `stack.yaml`, and a range inside one minor. Look at
  them again by 2027-06-30, or before that when one of them reaches 1.0.

## Alternatives

- **Pydantic Logfire, Langfuse, or another paid log:** not needed. structlog writes JSON to the output, as the other stacks do.
- **psycopg:** it works, and its license is LGPL-3.0, which the owner accepts. asyncpg has a permissive license, and does the same work.
- **SQLModel:** rejected. It is still in 0.0, and SQLAlchemy already has typed tables.
- **`pool_pre_ping`:** rejected. It finds a closed connection, but sends three more messages to the database in each request. The template asks only
  a connection that waited for a second.
- **Granian or uvloop in the default:** not now. We have no complete measurement of them.
- **Celery, arq, or Taskiq for jobs:** rejected as defaults. Procrastinate and DBOS are the [candidates](../../backlog/under-evaluation.md), and need
  a test first.
- **Requiring FastAPI in the profile:** rejected. A Django or Litestar project is good Python.

## Consequences

- One more language to maintain: versions, templates, and a CI job. The scripts that test Go and Python now share their code.
- **Not covered yet:** login, background jobs, SQLite, vector search, an MCP server, agent frameworks, and a check of licenses. The
  [Python page](../../stack/python.md#not-covered-yet) says what to do for each.
- `model-training-service`, a case in our tests of agents, now has a profile. Before, the right answer was "not supported".
- AI agents, the next step of the [roadmap](../../backlog/ROADMAP.md#planned), can start.

## Versioning

**MINOR.** New projects get one more option. No existing project has to change.
