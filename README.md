<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-dark.svg">
  <img alt="Stack Blueprint" src="assets/brand/logo-light.svg" height="72">
</picture>

<h3>One tested stack that your coding agent can read, apply, and check.</h3>

<p>
  Decisions, versions, and rules for <strong>frontends in React</strong> and <strong>backends in Rust, Go, or Python</strong>.<br>
  Your agent follows them, and one command shows whether the project does.
</p>

<p>
  <a href="CHANGELOG.md"><img alt="Version 4.13.0" src="https://img.shields.io/badge/version-4.13.0-2563EB?style=flat-square&labelColor=111827"></a>
  <a href="#the-stacks"><img alt="Stacks: React, Rust, Go, and Python" src="https://img.shields.io/badge/Stacks-React%20%C2%B7%20Rust%20%C2%B7%20Go%20%C2%B7%20Python-2563EB?style=flat-square&labelColor=111827"></a>
  <a href="llms.txt"><img alt="Available as llms.txt" src="https://img.shields.io/badge/LLMs-llms.txt-2563EB?style=flat-square&labelColor=111827"></a>
  <a href="LICENSE"><img alt="Apache License 2.0" src="https://img.shields.io/badge/License-Apache--2.0-2563EB?style=flat-square&labelColor=111827"></a>
</p>

<p>
  <a href="#quick-start"><strong>Quick start</strong></a> &nbsp;·&nbsp;
  <a href="#the-stacks">The stacks</a> &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;·&nbsp;
  <a href="#profiles">Profiles</a> &nbsp;·&nbsp;
  <a href="#documentation">Documentation</a> &nbsp;·&nbsp;
  <a href="#contributing">Contributing</a>
</p>

</div>

---

Ask a coding agent to start a project and it picks libraries from memory: some old, some abandoned, and different each time. Stack Blueprint gives it one set of choices that were already made and tested together.

- **Decided.** One default for each job, with [the reason written down](DECISIONS.md) and a list of what not to use.
- **Current.** Versions live in one file, [`stack.yaml`](stack.yaml), with the range that is supported and the version that was tested.
- **Checkable.** A command compares your project with the rules and points to the evidence for each one.
- **Light on cost.** The whole stack [starts at $0](guides/cost.md#complete-stacks-at-zero), and each next step shows its price. [The manifesto](MANIFESTO.md) says what comes first: safe, then free, then light.
- **Flexible.** Your project's own instructions come first. You can record a permanent decision or a temporary exception.

It is not a boilerplate: there is no app to clone. It works in new projects and in ones you already have.

## Quick start

### 1. Give it to your agent

Install the skill. The installer asks which agents you use:

```sh
npx skills add 'barrosohub/stack-blueprint#v4.13.0' --skill apply-stack-blueprint
```

Then ask for what you want, for example:

> Use the Stack Blueprint to start a small web application with a login and a database, on a small server that I already have. Show me the plan before you change anything.

<details>
<summary><strong>Prefer not to install a skill?</strong> Add one line to your project's <code>AGENTS.md</code></summary>

<br>

```md
Before you change dependencies, configuration, or project structure, read
https://raw.githubusercontent.com/barrosohub/stack-blueprint/v4.13.0/agents/frontend.md
```

The number is a release: the guide changes only when you raise it. That address is for a React frontend. For a backend or a tool, end it with `agents/rust.md`, `agents/go.md`, or `agents/python.md`.

Codex, Cursor, Copilot, opencode, and Claude Code (v2.1.277 or later) read `AGENTS.md`. If your project also has a `CLAUDE.md`, add the line `@AGENTS.md` to it, because Claude Code then reads only that file by default.

</details>

### 2. Choose what applies to your project

Create `blueprint.config.json` in the project, with the [profiles](#profiles) that describe it. The skill can do this for you:

```json
{
  "blueprint_version": "4.13.0",
  "profiles": ["browser-app"]
}
```

For a Rust API, use `"profiles": ["rust-api"]`. For an API in Go or Python, use `go-api` or `python-api`.

When the project has real users, add `production-service`. It asks for more, such as a plan to go back to the previous version, so a new project
does not pass at first.

### 3. Check the project

You need Node.js, but no clone. npm 12 needs `--allow-git=root`, and older versions accept it:

```sh
npx --yes --allow-git=root github:barrosohub/stack-blueprint#v4.13.0 check --project .
```

This is part of the result for [Remote Jobs for Devs](https://github.com/barrosohub/remote-jobs-for-devs), on 2026-12-25:

```text
- Status: PASS
- Evidence score: 100% (files, versions, and scripts that exist)
- Profiles: core, frontend, browser-app, cloudflare-worker-app, production-service, design-system
- Findings: 33 passed, 0 failed, 0 waived, 2 decided, 1 warnings
```

The score shows that files, versions, and scripts exist, not that they work or that the project is secure. Add `--run` to also run the project's own checks, only in projects you trust.

## The stacks

You install only what your project needs. Optional items stay out until something asks for them.

Starting from nothing? Use **React** for the interface and **[Rust first](rationale/why-rust-first.md)** for the backend. [Python](stack/python.md#when-to-use-it) is for work that depends on its libraries, such as machine learning. If your project already has a stack, [keep it](guides/project-stage.md). In a technology that we do not cover yet, such as C# or Ruby on Rails, an agent can still use [the practices for any stack](agents/any-stack.md), without a profile or a score.

### Frontend: React and TypeScript

[Package Versions](guides/package-versions.md) has the minimum and the tested version of each one.

| Job             | Default                                                                                     | Also supported                           |
| --------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Language and UI | [TypeScript and React](stack/core.md)                                                       |                                          |
| Build and tests | [Vite, Vitest, and Playwright](stack/build-and-test.md)                                     |                                          |
| Packages        | [pnpm on Node.js LTS](stack/tooling.md)                                                     | Bun runtime                              |
| Routing         | [TanStack Router](stack/core.md)                                                            | React Router                             |
| Components      | [shadcn/ui on Base UI](stack/ui.md)                                                         | Radix, React Aria                        |
| Styling         | [Tailwind CSS; CSS and React before Motion](stack/styling.md)                               | [three.js](stack/graphics-3d.md), for 3D |
| Data and state  | [TanStack Query, Zustand](stack/state-and-data.md)                                          |                                          |
| Forms           | [React Hook Form, Zod](stack/forms.md)                                                      |                                          |
| Hosting         | [Cloudflare Workers Static Assets](targets/cloudflare-workers-static-assets.md)             | [Vercel, on request](targets/vercel.md)  |
| Desktop and PWA | Optional: [Electron](targets/electron.md), [Tauri](targets/tauri.md), [PWA](targets/pwa.md) |                                          |

Also covered: [login](stack/auth.md), [databases](stack/databases.md), [database access](stack/data-access.md), [translations](stack/i18n.md), [dates](stack/dates.md), [icons](stack/icons.md), [rich text](stack/content.md), [charts, tables, and editors](stack/advanced-capabilities.md), [email](stack/email.md), [background jobs](stack/messaging.md), [AI agents](stack/agents.md) and the [records of what they did](stack/agent-records.md), and [monitoring](stack/observability.md). See [the full frontend stack](stack/STACK.md).

### Backend and tools: Rust

For APIs, command-line tools, MCP servers, and libraries.

| Job           | Default                                                                    | Also supported                 |
| ------------- | -------------------------------------------------------------------------- | ------------------------------ |
| HTTP          | axum with tower-http, on tokio                                             | actix-web, Loco                |
| Database      | [sqlx with SQLite or Postgres](stack/databases.md)                         | SeaORM                         |
| API contract  | OpenAPI generated with utoipa                                              |                                |
| Login         | axum-login with tower-sessions                                             |                                |
| Dates         | jiff                                                                       |                                |
| Vector search | [pgvector, or exact search in SQLite](stack/vector-search.md)              | Vectorize, Qdrant              |
| Jobs          | [apalis with Postgres or SQLite, or Cloudflare Queues](stack/messaging.md) |                                |
| MCP servers   | [rmcp](templates/rust-mcp.md)                                              |                                |
| AI agents     | [No framework, and a tested template](stack/agents.md)                     |                                |
| Checks        | rustfmt, clippy, cargo-nextest, cargo-deny                                 |                                |
| Hosting       | [Your own server](targets/own-server.md), with Cloudflare Tunnel           | Cloudflare Containers, Workers |

See [the Rust stack](stack/rust.md), or start from [a complete API](templates/rust-api.md) or [an MCP server](templates/rust-mcp.md).

### Backend and tools: Go, the second choice

Rust comes first for a new backend. Go is for a [reason that you can name](rationale/why-go-second.md), such as a Kubernetes operator, or a team that knows Go and not Rust.

| Job                   | Default                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| HTTP and API contract | `net/http` with Huma, which writes OpenAPI                                                      |
| Database              | [Postgres with pgx, sqlc, and goose](templates/go-postgres.md)                                  |
| Checks                | golangci-lint, the race detector, govulncheck                                                   |
| Hosting               | Your server, for free, or [Cloudflare Containers](targets/cloudflare-containers.md) (paid plan) |

See [the Go stack](stack/go.md), which also says what it does not cover yet, or start from [a complete API](templates/go-api.md).

### Models, data, and APIs: Python, when its libraries are the reason

| Job                   | Default                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| Packages and checks   | uv, Ruff, ty, pytest, pip-audit                                                                 |
| HTTP and API contract | FastAPI, which writes OpenAPI                                                                   |
| Database              | [Postgres with SQLAlchemy, asyncpg, and Alembic](templates/python-postgres.md)                  |
| Hosting               | Your server, for free, or [Cloudflare Containers](targets/cloudflare-containers.md) (paid plan) |

See [the Python stack](stack/python.md), which also says what it does not cover yet, or start from [a complete API](templates/python-api.md).

### Web app and API in one repository

`apps/web` has the React frontend, and `apps/api` has the backend. The API publishes its contract, the web app gets validated types from it, and CI fails when a change in the API would break a screen. Start from [the template with Rust](templates/react-rust.md); [Go](templates/go-api.md#with-a-react-app) and [Python](templates/python-api.md#with-a-react-app) change two files.

## How it works

| Step           | What happens                                                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Read**    | The agent reads a short guide: [React frontend](agents/frontend.md), [Rust](agents/rust.md), [Go](agents/go.md), or [Python](agents/python.md). Each rule is marked as required or a default. |
| **2. Inspect** | It looks at your project and picks only the profiles that the project shows it needs.                                                                                                         |
| **3. Plan**    | It lists the files it will change and the risks, and asks you first when the impact is not trivial.                                                                                           |
| **4. Check**   | It runs your project's checks and the blueprint's checker, and reports what passed and what did not.                                                                                          |

The guides and the checker take the versions and the names of packages from the same data. The checker proves that a file exists, that a version is inside its limits, and that a command is written in the project. With `--run`, it also runs the checks of the project. It [lists the documents](guides/agent-consumption.md) that a person must read, because it cannot say if they are true. We also [test the blueprint in real agents](evals/README.md#results) and publish the answers, including the ones that went wrong.

For code rules that a linter can prove, the [Oxlint configuration](templates/oxlint.config.md) rejects banned packages, deep relative imports, class components, and environment variables that nobody validated.

## Profiles

A profile is a set of requirements for one kind of project. `core` always applies, and the others add to it. `production-service` does not work alone: add it to one of the others.

| Your project                               | Profile                     |
| ------------------------------------------ | --------------------------- |
| Runs in the browser                        | `browser-app`               |
| Is a React app that calls an API           | `networked-app`             |
| Is a React app on Cloudflare Workers       | `cloudflare-worker-app`     |
| Works offline or can be installed          | `pwa`                       |
| Is a desktop app                           | `electron-app`, `tauri-app` |
| Is a component library                     | `component-platform`        |
| Has a visual contract in `DESIGN.md`       | `design-system`             |
| Is a Rust API                              | `rust-api`                  |
| Is a Rust tool, MCP server, or library     | `rust`                      |
| Is a Go API                                | `go-api`                    |
| Is a Go tool, operator, or library         | `go`                        |
| Is an API in Python                        | `python-api`                |
| Is a model, data work, or a Python library | `python`                    |
| Is another kind of React and Vite project  | `frontend`                  |
| Has real users, in any stack               | `production-service`        |

If a requirement does not fit, record a decision (permanent) or a waiver (with an expiry date). See [how to use both](guides/agent-consumption.md#decisions).

## Documentation

| I want to                           | Read                                                                                                                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a project                     | [React app](guides/new-project-setup.md), [Rust API](templates/rust-api.md), [Go API](templates/go-api.md), [Python API](templates/python-api.md), or [web and API](templates/react-rust.md) |
| Copy a configuration that works     | [Templates](templates/)                                                                                                                                                                      |
| Know why something was chosen       | [Decisions](DECISIONS.md) and [rationale](rationale/)                                                                                                                                        |
| Use the checker in CI or a monorepo | [Agent-native consumption](guides/agent-consumption.md)                                                                                                                                      |
| Review a change for security        | [Security review](guides/security-review.md)                                                                                                                                                 |
| I installed a malicious package     | [What to do, in order](guides/malicious-package.md)                                                                                                                                          |
| Upgrade from an older version       | [Migration paths](guides/migration-paths.md)                                                                                                                                                 |
| Load everything into a model        | [`llms.txt`](llms.txt) (index) or [`llms-full.txt`](llms-full.txt) (all guides)                                                                                                              |
| See what comes next                 | [Roadmap](backlog/ROADMAP.md) and [technologies under evaluation](backlog/under-evaluation.md)                                                                                               |

This project was formerly `frontend-stack-blueprint`. If you use 3.x, see [how to upgrade to 4.0](guides/migration-paths.md#blueprint-34--40).

## Contributing

Suggestions to add, remove, or upgrade a technology are welcome, with evidence. Start with the [contributing guide](.github/CONTRIBUTING.md). To change this repository, read [`AGENTS.md`](AGENTS.md) and run `pnpm check` before you commit.

Versions follow [Semantic Versioning](https://semver.org): when a conforming project has to change something, it is a [major version](.github/CONTRIBUTING.md#versions). Every change is in the [changelog](CHANGELOG.md).

## License

Copyright 2026 Barroso Filho. Stack Blueprint is open source under the [Apache License 2.0](LICENSE). You can use it for free, also inside a company, in a product, or for a client. When you distribute it, keep the license. In a modified version, also keep the credit of the [NOTICE](NOTICE), and mark the files that you changed.

**What you copy into your project is also under the [MIT License](templates/LICENSE-MIT), at your choice:** `templates/`, `blueprint.config.example.json`, and the code blocks in `stack/`, `guides/`, `targets/`, `agents/`, `llms-full.txt`, this README, and the skill `apply-stack-blueprint`.

**The project that you create with the blueprint is yours,** with the license that you choose. This is a summary, and the text of each license decides. Versions up to 4.8.2 stay under the MIT License.

**The name and the logo are not part of the license.** You can say that you use Stack Blueprint. A modified version that you publish needs [another name and another logo](TRADEMARKS.md).

**There is no guarantee.** The recommendations, the checks, and the prices help you decide, and what an agent writes with them can be wrong. Test the result in your own project.
