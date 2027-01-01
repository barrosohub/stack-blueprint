<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-dark.svg">
  <img alt="Stack Blueprint" src="assets/brand/logo-light.svg" height="72">
</picture>

<h3>Engineering decisions that agents can apply and one command can check.</h3>

<p>
  Defaults, tested templates, and a checker for <strong>React, Rust, Go, and Python</strong>.<br>
  For a new project, and for the one that you already have.
</p>

<p>
  <a href="CHANGELOG.md"><img alt="Version 4.15.1" src="https://img.shields.io/badge/version-4.15.1-2563EB?style=flat-square&labelColor=111827"></a>
  <a href="#the-stacks"><img alt="Stacks: React, Rust, Go, and Python" src="https://img.shields.io/badge/Stacks-React%20%C2%B7%20Rust%20%C2%B7%20Go%20%C2%B7%20Python-2563EB?style=flat-square&labelColor=111827"></a>
  <a href="llms.txt"><img alt="Available as llms.txt" src="https://img.shields.io/badge/LLMs-llms.txt-2563EB?style=flat-square&labelColor=111827"></a>
  <a href="LICENSE"><img alt="Apache License 2.0" src="https://img.shields.io/badge/License-Apache--2.0-2563EB?style=flat-square&labelColor=111827"></a>
</p>

<p>
  <a href="#quick-start"><strong>Quick start</strong></a> &nbsp;·&nbsp;
  <a href="#your-project-already-works-keep-it">Existing projects</a> &nbsp;·&nbsp;
  <a href="#what-happens-to-your-code">Your code</a> &nbsp;·&nbsp;
  <a href="#the-stacks">The stacks</a> &nbsp;·&nbsp;
  <a href="#for-coding-agents">For agents</a> &nbsp;·&nbsp;
  <a href="#documentation">Documentation</a>
</p>

</div>

---

Ask a coding agent to start a project and it picks libraries from memory: some old, some abandoned, and different each time. Stack Blueprint is a set of choices that were already made and tested together, and a command that compares your project with them.

We put three problems in an example project in React. Its files are all there, and its test command is green. [The command](#check-a-project) finds them. This is a part of its report:

```text
- Status: FAIL
- Findings: 16 passed, 3 failed, 0 waived, 0 decided, 0 warnings

What to correct

- frontend.vitest: Vitest is installed. Found: vitest@5.0.0 (expected >=5.0.5 <6.0.0).
- frontend.script-unit: Unit tests have a stable command. Found: test:unit: echo ok. Expected: test:unit or test.
- core.no-banned-packages: No banned technologies are installed. Found: moment@2.30.1. Expected: no banned packages.
```

- **A version with a known vulnerability.** The limits of each version are in one file, [`stack.yaml`](stack.yaml), often with the reason.
- **A test that cannot fail.** `echo ok` always ends well, so the green light said nothing.
- **A library that we do not recommend.** The project can replace it, or [record why it stays](guides/agent-consumption.md#decisions).

Without them, the same project ends with `PASS`.

## What you get

- **One default for each job,** with [the reason written down](DECISIONS.md) and what not to use.
- **Code that runs.** CI builds projects from the [templates](templates/), and runs their checks.
- **A total cost.** A whole stack [starts at $0](guides/cost.md#complete-stacks-at-zero), and each next step shows its price.
- **Clear priorities.** When two goals conflict, [the manifesto](MANIFESTO.md) decides: safe, then free, then light.

It is not a boilerplate: there is no app to clone.

## Quick start

| You have                                                    | Start with                                                                                                                              |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| A project that works                                        | [Check it](#check-a-project). Its stack [stays](#your-project-already-works-keep-it)                                                    |
| An idea for a new one                                       | [Give the blueprint to your agent](#give-it-to-your-agent), or follow [the steps for a React app](guides/new-project-setup.md) yourself |
| A question about one part, such as login or background jobs | [The page about it](#the-stacks)                                                                                                        |
| Another technology, such as C# or Ruby on Rails             | [The practices for any stack](agents/any-stack.md), without a score                                                                     |

### Check a project

It needs Git and a [version of Node.js with support](guides/package-versions.md). It needs no agent, no account, and no clone.

**1.** Create `blueprint.config.json` in the project, with the [profiles](#profiles) that describe it. Each one is a list of what a kind of project needs. This is for a React app:

```json
{
  "blueprint_version": "4.15.1",
  "profiles": ["browser-app"]
}
```

For an API, use `rust-api`, `go-api`, or `python-api`.

**2.** Run the checker in the folder of the project. If you do not trust the project, read [what happens before the checker](#what-happens-to-your-code) first. npm 12 needs `--allow-git=root` to download it from GitHub, and older versions accept it:

```sh
npx --yes --allow-git=root github:barrosohub/stack-blueprint#v4.15.1 check --project .
```

It ends with `0` when the project conforms, with `1` when it does not, and with `2` when it could not check, so it also works in CI. For the pull requests of people that you do not know, use [the command for a project that you do not trust](guides/agent-consumption.md#check-a-project-that-you-do-not-trust), because `npx` obeys the `.npmrc` of the pull request. For a program, add `--format json`. [The guide of the checker](guides/agent-consumption.md) has the other options, and what to do in a monorepo.

**An older project gets many findings the first time.** They are not an order to migrate. Correct first what is a risk, such as a version with a known vulnerability. The owner can [record what stays](#your-project-already-works-keep-it). For Next.js, start with [its page](guides/nextjs.md).

**When the project has real users,** add `production-service`. It asks for more, such as a plan to go back to the previous version.

### Give it to your agent

Install the skill. The installer asks which agents you use:

```sh
npx skills add 'barrosohub/stack-blueprint#v4.15.1' --skill apply-stack-blueprint
```

Then ask for what you want. To start a project:

> Use the Stack Blueprint to start a small web application with a login and a database, on a small server that I already have. Show me the plan and the monthly cost before you change anything.

To look at one that exists:

> Check this project with the Stack Blueprint, and change no files. Keep the stack that we have. Show me the three problems with the most risk, the evidence for each one, and the smallest correction.

<details>
<summary><strong>Prefer not to install a skill?</strong> Add one line to your project's <code>AGENTS.md</code></summary>

<br>

```md
Before you change dependencies, configuration, or project structure, read
https://raw.githubusercontent.com/barrosohub/stack-blueprint/v4.15.1/agents/frontend.md
```

The number is a release: the guide changes only when you raise it. That address is for React, and for TypeScript with no user interface. For Rust, Go, or Python, end it with `agents/rust.md`, `agents/go.md`, or `agents/python.md`.

Codex, Cursor, Copilot, opencode, and Claude Code (v2.1.277 or later) read `AGENTS.md`. If your project also has a `CLAUDE.md`, add the line `@AGENTS.md` to it, because Claude Code then reads only that file by default.

</details>

<details>
<summary><strong>An agent wants to install a package that you do not know?</strong> Ask if it exists</summary>

<br>

A model can invent the name of a package, and somebody can publish a malicious one with that name. This command asks the public registry of npm, crates.io, PyPI, or Go. Do not use it with the name of a private package:

```sh
npx --yes --allow-git=root github:barrosohub/stack-blueprint#v4.15.1 package npm zod
```

A package that exists [can still be bad](stack/security.md#packages-that-nobody-published).

</details>

## Your project already works? Keep it

We do not ask for a rewrite. [The stage of the project](guides/project-stage.md) comes before the recommendation:

- **New:** it starts with the tested defaults.
- **Small:** security and tests come first. A replacement needs a problem that it solves.
- **Established:** its stack stays. The help is better security, tests, and accessibility, in small steps that can go back.

An agent follows the instructions of your project first. When a requirement does not fit, the owner of the project can record a [decision](guides/agent-consumption.md#decisions), which is permanent, or a [waiver](guides/agent-consumption.md#waivers), an exception with an end date. An agent asks the owner first.

## What happens to your code

| Question                       | Answer                                                                                                                                                                                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does the checker send it?      | No. `check` reads files on your computer, and opens no connection. Before that, `npx` downloads the checker from GitHub and npm                                                                                                                                |
| Does the checker change it?    | No. It writes nothing in the project                                                                                                                                                                                                                           |
| Does it run my project?        | The checker does so only with `--run`: the typecheck, lint, unit tests, and build of a React app, or the checks of a Rust, Go, or Python project. Those tools can write files and use the network                                                              |
| And before the checker?        | `npx` obeys the `.npmrc` of the repository where it starts, and one line there can run a program. If you do not trust the project, [start it outside of its repository, in an empty folder](guides/agent-consumption.md#check-a-project-that-you-do-not-trust) |
| Does it need a language model? | No. The skill is for an agent that you already use, and that agent sends to its provider what it always sends                                                                                                                                                  |

## What the result means

| `PASS` says that                                                                           | It does not say that                            |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| The files that the profiles ask for exist                                                  | What a document says is true                    |
| The versions that they name are inside their limits, and no package is banned              | The project has no other vulnerability          |
| The commands are written, and are not only a text such as `echo ok`                        | The tests are good, or the business rules right |
| With `--run`: the checks in the table above ran, and ended well. Browser tests did not run | It works in production                          |

A requirement with a [decision or an active waiver](guides/agent-consumption.md#decisions) also counts for `PASS`, so read how many the report has.

## The stacks

You install only what your project needs.

| For                                                                                | Use                                                              | Main choices                                        | Start with                                                                                                                              |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Web, desktop, and component libraries                                              | [React and TypeScript](stack/STACK.md)                           | Vite, TanStack, Tailwind CSS, shadcn/ui, Vitest     | [A new project](guides/new-project-setup.md)                                                                                            |
| APIs, tools, MCP servers, and libraries                                            | [Rust](stack/rust.md), the [first choice](rationale/why-rust.md) | axum, sqlx, utoipa                                  | [An API](templates/rust-api.md), or [an MCP server](templates/rust-mcp.md)                                                              |
| APIs, tools, and operators, with a [reason that you can name](rationale/why-go.md) | [Go](stack/go.md)                                                | `net/http` with Huma, pgx, sqlc                     | [An API](templates/go-api.md)                                                                                                           |
| Models, data, and [work that needs its libraries](stack/python.md#when-to-use-it)  | [Python](stack/python.md)                                        | uv, Ruff, FastAPI, SQLAlchemy                       | [An API](templates/python-api.md)                                                                                                       |
| A web app and its API in one repository                                            | React with one of the others                                     | The app gets its types from the contract of the API | With [Rust](templates/react-rust.md), [Go](templates/go-api.md#with-a-react-app), or [Python](templates/python-api.md#with-a-react-app) |

There are also pages for [login in TypeScript](stack/auth.md), [databases](stack/databases.md), [background jobs](stack/messaging.md), [email](stack/email.md), [AI agents](stack/agents.md), [monitoring](stack/observability.md), [security](stack/security.md), and [hosting](targets/TARGETS.md). The [index](llms.txt) has all of them, and [Package Versions](guides/package-versions.md) has the minimum and the tested version of each npm package.

In TypeScript, the [Oxlint configuration](templates/oxlint.config.md) also reads the code. It rejects banned packages, deep relative imports, class components, and environment variables that nobody validated.

## Profiles

A profile is a set of requirements for one kind of project. The [list of profiles](profiles/README.md) says when to use each one.

| Choose                   | Profiles                                                                                                                                                                                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One for the project      | React: `browser-app`, `electron-app`, `tauri-app`, or `frontend` for another kind. API: `rust-api`, `go-api`, or `python-api`. Tool or library: `rust`, `go`, or `python`. API, Worker, or tool in TypeScript: `frontend`, with [a decision](docs/adr/0041-frontend-profile-scope.md) for each part of React and Vite that it does not have |
| More for a React project | `networked-app` when it calls an API, `cloudflare-worker-app`, `pwa`, `component-platform`, `design-system`                                                                                                                                                                                                                                 |
| More for any project     | `production-service` when it has real users. It does not work alone                                                                                                                                                                                                                                                                         |

`core` always applies, and you do not write it.

## For coding agents

1. **Read little.** Start with [`llms.txt`](llms.txt), then read only the guide of the stack of the project: [React](agents/frontend.md), [Rust](agents/rust.md), [Go](agents/go.md), [Python](agents/python.md), or [any other](agents/any-stack.md). For a model that cannot open more files, [`llms-full.txt`](llms-full.txt) has these five guides in one file.
2. **Inspect first.** Say the [stage](guides/project-stage.md) of the project, and choose only the profiles that it shows it needs.
3. **Show the plan.** List the files that change, the risks, and how to go back. Ask when the impact is not trivial.
4. **Check, and say what is missing.** In a stack that we cover, run the checker with [the command for a project that you do not trust](guides/agent-consumption.md#check-a-project-that-you-do-not-trust). Run the checks of the project only when the person trusts its code. Report what you did not verify.
5. **Stay inside the limits.** Change only what the person authorized. Do not record a decision on your own, and do not propose a migration that nobody asked for.

The data is in [`stack.yaml`](stack.yaml) (versions and bans), [`agent-contract.json`](agent-contract.json) (rules), and [`profiles/`](profiles/) (requirements), each with [its schema](schemas/). The guides and the checker take the versions and the names of packages from there.

## How we test what we recommend

| What           | How                                                                                                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Templates      | [CI](.github/workflows/blueprint-integrity.yml) builds projects from the code of the pages, starts them, and runs their checks. The same tests run again each week                                  |
| Checker        | [Projects that must pass, and projects that must fail](scripts/test-conformance.mjs), for each requirement                                                                                          |
| Real agents    | They answer [the same scenarios](evals/README.md#results). We publish the answers, also the wrong ones. More than half of the scenarios have none yet                                               |
| A real product | [Remote Jobs for Devs](https://github.com/barrosohub/remote-jobs-for-devs) uses it. On 2026-12-25, 33 requirements counted as passed, 2 of them by a decision. None failed, and there was 1 warning |
| Decisions      | Each one has [its reason and its date](DECISIONS.md)                                                                                                                                                |
| This page      | CI [runs its first check](scripts/test-readme.mjs) with the newest code, and compares the report at the top with the real one                                                                       |

We have not measured yet how much better an agent works with the blueprint than without it.

## Documentation

| I want to                       | Read                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| Know why something was chosen   | [Decisions](DECISIONS.md) and [rationale](rationale/)                                          |
| Review a change for security    | [Security review](guides/security-review.md)                                                   |
| I installed a malicious package | [What to do, in order](guides/malicious-package.md)                                            |
| Upgrade from an older version   | [Migration paths](guides/migration-paths.md)                                                   |
| See what comes next             | [Roadmap](backlog/ROADMAP.md) and [technologies under evaluation](backlog/under-evaluation.md) |

## Contributing

Suggestions to add, remove, or upgrade a technology are welcome, with evidence. Start with the [contributing guide](.github/CONTRIBUTING.md). To change this repository, read [`AGENTS.md`](AGENTS.md) and run `pnpm check` before you commit.

Versions follow [Semantic Versioning](https://semver.org): when a conforming project has to change something, it is a [major version](.github/CONTRIBUTING.md#versions). Every change is in the [changelog](CHANGELOG.md).

## License

Copyright 2026 Barroso Filho. Stack Blueprint is open source under the [Apache License 2.0](LICENSE). You can use it for free, also inside a company, in a product, or for a client. When you distribute it, keep the license. In a modified version, also keep the credit of the [NOTICE](NOTICE), and mark the files that you changed.

**What you copy into your project is also under the [MIT License](templates/LICENSE-MIT), at your choice:** `templates/`, `blueprint.config.example.json`, and the code blocks in `stack/`, `guides/`, `targets/`, `agents/`, `llms-full.txt`, this README, and the skill `apply-stack-blueprint`.

**The project that you create with the blueprint is yours,** with the license that you choose. This is a summary, and the text of each license decides. Versions up to 4.8.2 stay under the MIT License.

**The name and the logo are not part of the license.** You can say that you use Stack Blueprint. A modified version that you publish needs [another name and another logo](TRADEMARKS.md).

**There is no guarantee.** The recommendations, the checks, and the prices help you decide, and what an agent writes with them can be wrong. Test the result in your own project.
