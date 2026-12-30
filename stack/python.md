---
title: "APIs, Data, and Models in Python"
version: "4.12.1"
updated: "2026-12-30"
tier: 1
---

# APIs, Data, and Models in Python

> For work that depends on the libraries of Python. For a new backend without that need, use
> [Rust](rust.md), or [Go](go.md) for a named reason. The rules and the version table are in the
> [Python guide](../agents/python.md). The decision is [ADR-058](../docs/adr/0032-python-stack.md).

Start from the [Python API template](../templates/python-api.md), and add
[Postgres](../templates/python-postgres.md) when you need it. An [AI agent](agents.md) has a
[template](../templates/python-agent.md) that adds to both. A model, a data pipeline, or a library uses the same
`pyproject.toml`, `justfile`, and checks, without FastAPI and Uvicorn.

## When to use it

| Work                                                            | Choice                                  |
| --------------------------------------------------------------- | --------------------------------------- |
| Train, fine-tune, or evaluate a model                           | **Python**                              |
| Run a model, or read documents, with a library that only it has | **Python**                              |
| Data science and notebooks                                      | **Python**                              |
| An agent framework that exists only in Python                   | **Python**                              |
| The team knows only Python, and the traffic is low              | **Python,** with the reason recorded    |
| The project already has a server in Python                      | **Python:** keep it, with its framework |
| An API, a login, a webhook, or a worker, with no other reason   | [Rust](../rationale/why-rust-first.md)  |
| Calls to a language model, with a few tools                     | Rust: it is HTTP and JSON               |

**When only one part needs Python, only that part is in Python.** The public API, the login, and the queues stay in
Rust. The part in Python is a separate service with its own contract, and it can stop when nobody uses it.

## Choices

| Need             | Default             | Why                                                                               | Alternative                                                                 |
| ---------------- | ------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Python, packages | uv                  | One tool installs Python and the exact versions of `uv.lock`                      | The tool that an existing project has                                       |
| Lint and format  | Ruff                | [One tool for both](../rationale/why-astral-python-tooling.md)                    |                                                                             |
| Types            | ty                  | From the vendor of uv and Ruff, and stable since December 2026                    | mypy or Pyright, when a library needs a plugin                              |
| API              | FastAPI on Uvicorn  | One type validates the request and writes the OpenAPI file                        | [Litestar or Django Ninja](../rationale/why-fastapi.md)                     |
| Relational data  | SQLAlchemy, asyncpg | Typed tables and queries, without a blocking driver                               | Plain asyncpg for a query that is too slow: [it costs less](#what-it-costs) |
| Migrations       | Alembic             | It compares the models with the database. The API applies them at startup, locked |                                                                             |
| Settings         | pydantic-settings   | A wrong value stops the start                                                     |                                                                             |
| HTTP client      | httpx2              | The same client for normal and async code                                         |                                                                             |
| Logs             | structlog           | JSON, also from the libraries                                                     |                                                                             |
| Tests            | pytest              | The test client of FastAPI calls the API without a network                        |                                                                             |
| Vulnerabilities  | pip-audit           | uv calls its own `uv audit` experimental                                          |                                                                             |

## Versions

New projects use Python 3.14. The checker accepts 3.11 or later, because 3.10 stopped getting security fixes in October 2026. Python has a new version each October: move when every package that you use supports it. CI builds the templates on
3.14 only. Their tests also passed on 3.15.3, on 2026-12-26.

`uv.lock` is the file that decides what runs. In CI and in the image, `--locked` or `UV_LOCKED=1` stops when
it does not match `pyproject.toml`. A new release waits seven days, because `exclude-newer` hides it: a malicious
package is usually found in days. `no-build` refuses a package that has no wheel, because that package runs its
own code during the installation. When the project needs one, record
the reason and name that package in `no-binary-package`: the others are still refused.

## Structure

```text
src/api/
  __main__.py       startup, and nothing else
  app.py            builds the application; tests call it
  config.py         environment, read once
  errors.py         one shape for every error
  guard.py          log, time limit, and check of the origin, for each request
  clock/            a feature: routes, types, and logic
  db/               pool and migrations
tests/
```

- A feature is one package, and `app.py` includes its router.
- **Importing a module does no work:** no connection, no file, and no setting. Then a test can import it, and
  the order of the imports does not matter.
- With a React app in the same repository, the project lives in `apps/api`.

## Blocking code

One process answers many requests with one thread. **A call that blocks inside `async def` stops all of them,**
and the time limit of the request cannot end it.

| The code                                                 | Where it goes                                    |
| -------------------------------------------------------- | ------------------------------------------------ |
| Waits, with a library that has `await`                   | `async def`                                      |
| Waits, with a library that does not, such as a cloud SDK | A route with `def`. FastAPI runs it in a thread  |
| Uses the processor for more than a few milliseconds      | Another process: a model, a large file, an image |

Python cannot stop a thread. When the time limit of a request ends, a route with `def` answers 503, and its work goes
on. Give that work its own time limit too.

A model takes seconds to load and a lot of memory. Load it once, in the `lifespan` of the application or in a worker,
and never in each request.

## Errors

A route raises `HTTPException(404, "…")` for a failure that the client can understand, and lets everything else pass.

**FastAPI sends the rejected input back to the client,** and that input can be a password. `errors.py` in the template
answers with the field and the problem, and not with the value. The text of your own validators can repeat the value, so
the client gets a fixed sentence there too. To send a text, raise `PydanticCustomError`. The client also sees the names of the
fields that it sent. The log gets the cause of an error 500, and the client a fixed sentence.

SQLAlchemy, Postgres, and pydantic-settings also print values in their errors, such as the e-mail that already exists. The
templates remove the parameters of the query and the row. **A value can still be in the first line of an error of Postgres,** as in
`invalid input syntax for type integer: "abc"`. Check the type in Pydantic, and that error does not happen.

When all the connections of the pool are busy for three seconds, the request gets an error 500, and the log says why. The
pool has five: count them for every process, and stay below the limit of the database.

## Limits of a request

FastAPI has no limit for the body or for the time. The template sets both: 1 MiB, and 7 seconds. Uvicorn then
has 8 seconds to finish the open requests, and Docker waits 10. One route can have
[other limits](../templates/python-api.md#a-route-that-needs-other-limits).
These are the limits of a request that arrives. Set a time limit on each call to another service too.

- **The time starts after the headers arrive.** Uvicorn has no limit for a client that sends them slowly, so never open its port to
  the internet. Keep the tunnel, or another proxy, in front of it.
- When the database stops answering, a request can take two seconds more, because the driver tries to cancel the query.
- When the declared size of a body is too large, the answer 413 is plain text, and not the usual shape of an error.

## Transactions

Commit inside the route, before the answer. The usual example is a dependency with `yield`, and it commits **after** the
client received a 201: when the commit fails, the client believes that the data is there.

## TLS

`ssl.create_default_context()` verifies the server. With OpenSSL 3.5, which the image of the template has, it also
offers the [post-quantum key exchange](security.md#post-quantum-key-exchange). `python -c "import ssl;
print(ssl.OPENSSL_VERSION)"` shows yours.

asyncpg tries TLS first, and connects without it when the server offers none. With `require` it accepts any certificate. The
template asks for [`sslmode=verify-full`](../templates/python-postgres.md#the-address-of-the-database).

## What it costs

The same small API, from our three templates, with Postgres and a log line for each request. Each number is the median of
five rounds, in the first and in the second of two runs:

|                                       | Rust           | Go               | Python             |
| ------------------------------------- | -------------- | ---------------- | ------------------ |
| Memory when idle                      | 6.6 and 6.9 MB | 10.6 and 11.4 MB | 93.7 and 93.9 MB   |
| Memory after 10,000 requests          | 8.5 and 8.8 MB | 17.2 and 17.7 MB | 96.4 and 96.5 MB   |
| Processor time to read a note         | 232 and 224 µs | 234 and 235 µs   | 2,481 and 2,309 µs |
| Image: download, and size on the disk | 15 MB, 48 MB   | 5 MB, 15 MB      | 65 MB, 219 MB      |

- **Python uses about ten times more processor time for this request.** One core answers about 400 of them in a second.
  Next to a call to a language model, which takes seconds, the difference does not matter.
- **The memory stays all day,** also when nobody uses the API: about 85 MB more than in the other two. On one server with
  several services, that is the cost that you notice. A model adds its own memory.
- **When one query is too slow, use asyncpg alone for it.** The read, without HTTP, took 966 µs with the session of the template,
  742 µs with SQLAlchemy without the session, and 236 µs with asyncpg.
- **How:** on 2026-12-26, with 32 connections. Python 3.14.11, FastAPI 0.168.3, Uvicorn 0.58.0, SQLAlchemy 2.1.10, and
  asyncpg 0.32.0. The other versions, the computer, and the [script](../docs/research/scripts/measure-api-images.mjs) are the ones
  of [the measurement of Go](../rationale/why-go-second.md#what-we-measured). A
  [second script](../docs/research/scripts/measure-python-reads.py) compares the three ways to read, in five rounds.
- **Limits:** the load and the database ran on the same computer, and other programs were also running. The notes are small,
  and there is no TLS.

## With a React app

Follow [React and Rust in one repository](../templates/react-rust.md), with the Python API in `apps/api`. The web app
needs no change. The [Python API template](../templates/python-api.md#with-a-react-app) has the two files that differ.
CI builds the web app against the contract of the Python API.

## Not covered yet

We have no tested template for these in Python. Say so before you write one from memory.

| Need            | What to do today                                                                                                                                                                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login           | Keep the session in an `HttpOnly` cookie, and never write a login protocol yourself. In a React app, call [`startAgain`](state-and-data.md#when-the-person-changes) when the person changes. Ask which provider the project uses. Django has its own login |
| Background jobs | On Cloudflare, use [Queues](messaging.md) with a small Worker that calls the API. For jobs in Postgres, ask first: no [candidate](../backlog/under-evaluation.md) is tested                                                                                |
| SQLite          | Use [Postgres](../templates/python-postgres.md) in a new project. Keep the SQLite that an existing project has                                                                                                                                             |
| Vector search   | The SQL and the rules of [Vector Search](vector-search.md) apply; the client is not tested                                                                                                                                                                 |
| MCP server      | For a new, separate server, use [Rust](../templates/rust-mcp.md). Inside a Python project, use the official Python SDK, which is above 1.0                                                                                                                 |
| Licenses        | No check. Look at the license before you add a package. LGPL is accepted for a package that you do not change, with a note                                                                                                                                 |
| Models          | No choice of library, of graphics card, or of where to train                                                                                                                                                                                               |

## Hosting

The default is [your own server](../targets/own-server.md), behind Cloudflare Tunnel. The next step is
[Cloudflare Containers](../targets/cloudflare-containers.md), which starts the same image and needs a paid plan.
Cloudflare also runs Python on Workers, but we have not tested it, and not every package works there.
