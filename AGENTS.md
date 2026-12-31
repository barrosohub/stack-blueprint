# Stack Blueprint: Maintainer Guide

> For agents that change **this repository**. To apply the blueprint in another
> project, read [agents/frontend.md](agents/frontend.md), [agents/rust.md](agents/rust.md),
> [agents/go.md](agents/go.md), or [agents/python.md](agents/python.md) instead. For another technology, read
> [agents/any-stack.md](agents/any-stack.md).

This repository holds decisions, rules, and checks. It has no application code. The
rules in `agents/` describe consuming projects, not this one.

## Sources of truth

| To change                                 | Edit                                                                                            | Then run                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------- |
| A version, install command, or ban        | `stack.yaml`                                                                                    | `pnpm generate:agents`          |
| A rule agents must follow                 | `agent-contract.json`                                                                           | `pnpm generate:agents`          |
| What the checker requires from a project  | `profiles/*.json`                                                                               | `pnpm generate:agents`          |
| A technology that we only watch           | `watching` in `stack.yaml`                                                                      | `pnpm generate:agents`          |
| A TypeScript rule that a linter can prove | `eslint/index.js`, `oxlint/index.js`                                                            | `pnpm test:eslint`              |
| A Rust lint or a banned crate             | `[lints]`, `clippy.toml`, and `deny.toml` in `templates/rust-api.md`; bans also in `stack.yaml` | `pnpm test:rust-templates`      |
| A decision                                | `docs/adr/`, with the next number and who decided                                               | `pnpm generate:agents`          |
| The explanation of a layer or a decision  | `stack/`, `targets/`, `guides/`, `rationale/`                                                   | `pnpm check`                    |
| The guide for a new project               | `guides/new-project-setup.md`                                                                   | `pnpm test:templates`           |
| A frontend template                       | `templates/`                                                                                    | `pnpm test:templates`           |
| The animation or 3D template              | `templates/animation.md`, `templates/three-scene.md`                                            | `pnpm test:animation-templates` |
| A Rust template                           | `templates/rust-*.md`                                                                           | `pnpm test:rust-templates`      |
| A Go template, or a banned Go module      | `templates/go-*.md`; bans in `stack.yaml`                                                       | `pnpm test:go-templates`        |
| A Python template                         | `templates/python-*.md`                                                                         | `pnpm test:python-templates`    |
| The license or a credit                   | `LICENSE`, `NOTICE`; a new decision for a new license                                           | `pnpm generate:agents`          |
| The agent in TypeScript                   | `templates/typescript-agent.md`                                                                 | `pnpm test:agent-template`      |
| The template with React and Rust          | `templates/react-rust.md`                                                                       | `pnpm test:full-stack-template` |
| Your own server                           | `targets/own-server.md`                                                                         | `pnpm test:own-server`          |
| The Worker for Cloudflare Containers      | `worker/index.ts` in `templates/rust-api.md`                                                    | `pnpm test:container-worker`    |
| A queue template in TypeScript            | `templates/cloudflare-queues.md`, `templates/postgres-jobs.md`                                  | `pnpm test:queue-templates`     |

`agents/*.md`, `llms.txt`, `llms-full.txt`, the tables of `guides/package-versions.md`, the texts of `guides/agent-consumption.md`, the decisions of `docs/adr/` in `DECISIONS.md`, and the `references/`, `LICENSE`, and
`NOTICE` of the skill are generated.
Never edit them by hand.

## Checks

- `pnpm check` runs everything that works offline. Run it before every commit.
- `pnpm test:manifest` changes one value of an invented `stack.yaml` at a time, and asks for the rule that refuses it. An ordinary update never changes this
  test. `pnpm generate:agents` writes nothing while a value is wrong. With `--released`, which CI runs, the test also compares each minimum with the last release.
- `pnpm test:readme --released` and `pnpm test:examples --released` run the examples of the pages with the last release, which is what
  people have, and look for each address of that release in it. They need the network when the checkout does not have the tag. When the last release
  answers in another way, or does not have a page yet, the page says so, and the case, the command, or the `page#part` enters `NOT_IN_LAST_RELEASE`
  until the next release. A release does not leave with an example that ended.
- `pnpm test:templates` runs the commands of the guide for a new project in an empty folder, copies the files that it
  shows or links, and adds the other frontend templates. It opens a browser. It needs the network, and port 4173 free.
- `pnpm test:animation-templates` opens a page from the animation and 3D templates in Chromium. It needs
  the network.
- `pnpm test:full-stack-template` builds the repository with React and Rust. It needs Rust and
  the network, and ports 8080, 4173, and 4174 free.
- `pnpm test:rust-templates` does the same for Rust. It needs Rust, cargo-nextest, and
  cargo-deny, plus Docker for the image, `DATABASE_URL` for a Postgres with pgvector 0.8.7, and
  `QDRANT_URL`. Add `api`, `image`, `sqlite`, `mcp`, or `optional` to run only that part.
- `pnpm test:go-templates` does the same for Go. It needs Go, golangci-lint, and sqlc, plus Docker for
  the image and `DATABASE_URL` for a Postgres where it can create databases.
- `pnpm test:python-templates` does the same for Python, with its agent. It needs uv, plus Docker for the image and
  `DATABASE_URL` for a Postgres where it can create databases and users.
- `pnpm test:own-server` runs the scripts of `targets/own-server.md`: a deploy, a version that does not start, a backup, and a
  restore. It needs Docker, and the network for the first run.
- `pnpm test:queue-templates` tests the two TypeScript templates for jobs. It needs the network,
  and `DATABASE_URL` for the Postgres one.
- `pnpm test:agent-template` tests the agent in TypeScript, without a real model. It needs the network, and `DATABASE_URL`
  for a Postgres where it can create databases and users.
- `pnpm test:compatibility-dates` starts a Worker with each compatibility date in the
  documents. It needs the network.
- `pnpm check:workflows` runs zizmor on the workflows of this repository and on the ones that the pages show. It needs
  Docker, and the network for the first run.
- `pnpm test:security-template` runs the scripts of the security review workflow against the
  pinned skill, with a stand-in for the agent. It needs the network.
- `pnpm check:external-links` looks for pages that no longer exist, and for dates such as "Read on
  2026-12-26" that are older than 90 days. It lists the examples of an exception that end in less than 90 days. It needs the network. `weekly.yml` runs it each Monday, with every test above.
- `node scripts/check-watching.mjs` compares `watching` in `stack.yaml` with the registries. It needs the network, and the
  weekly run has it. After you read a change, update `sources` and `checked`.
- Add a conformance case in `scripts/test-conformance.mjs` for every checker change,
  and a golden scenario in `evals/scenarios.json` when profile selection changes.
  The test fails when a requirement of a profile has no case where it passes, or none where it fails.

## Rules for this repository

**Read [CONTRIBUTING](.github/CONTRIBUTING.md) before you change a file.** Find the
[level](.github/CONTRIBUTING.md#levels) of your change: it says which evidence, tests, and
review you need. The page also has [what an agent may not do](.github/CONTRIBUTING.md#agents-and-ai),
the commit types, and the version of each change.

- `pnpm check` sees some forms of a version that disagrees with `stack.yaml`, such as an install command or `Vite ≥8.3.7`, in `stack/`,
  `targets/`, `templates/`, and `guides/`, except `migration-paths.md`. Search for the others yourself, with `git grep`.
- The README and `CONTEXT.md` name only the major version of a package, as in "Vite 8", and lead to `guides/package-versions.md`. Only the
  report at the start of the README has more, and `pnpm test:readme` compares it with the checker.
- `pnpm check` also refuses:
  - a page name with a position or a version, such as `why-go-second.md`. A page of `rationale/` is `why-<subject>.md` or `<one>-vs-<other>.md`
  - a title in the header that is not the first heading, and a folder or a link inside of a folder of pages
  - a decision without a date, without who decided, or that changes another one that does not say so
  - in `stack.yaml`: a new word of `status`, a field that `schemas/stack.schema.json` does not have, a tested version outside of its range, a command that
    installs another version, two versions of the same package, a minimum below the correction that its note names, and a file that does not exist. CI also
    refuses a minimum that is lower than in the last release, without a reason. The skill has [the forms that these rules
    read](.claude/skills/blueprint-maintenance/SKILL.md#values-that-the-checks-read)
  - a rule that only one of Rust, Go, and Python has, without a reason in `scripts/lib/sibling-rules.mjs`
  - some forms of a ban of an npm library in a page that does not say for which projects, and a gap of a language that already has a template
  - an example of `blueprint.config.json` without a case in `scripts/test-examples.mjs`
  - an address of a release that leads to a page that is not here, and a text for agents that starts the checker without saying where, or
    with `--run`
- A new page of `stack/` or `templates/` says for which projects it is: a language at the start of its name, such as `rust-api.md`, or a line in
  `scripts/lib/page-kinds.mjs`. Without it, `pnpm generate:agents` stops.
- When you rename a page, keep a short one at the old address until the next major version, and add it to `scripts/lib/page-names.mjs`.
- Record architecture decisions in `docs/adr/`, with who decided. When a decision changes another, that one says so. The index in
  `DECISIONS.md` is generated.
- Add every user-visible change to `CHANGELOG.md`.
- Use the terms defined in `CONTEXT.md`.
- When you rename a profile requirement, keep the old ID in `former_ids`.
- If the context is ambiguous or conflicting, ask before you change a decision.

The full procedure is in
[blueprint-maintenance](.claude/skills/blueprint-maintenance/SKILL.md).

## Agent skills

### Issue tracker

Issues and PRDs are tracked in GitHub. See `docs/agents/issue-tracker.md`.

### Domain docs

This is a single-context repository. See `docs/agents/domain.md`.
