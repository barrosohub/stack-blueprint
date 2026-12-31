---
title: "Agent-Native Consumption"
version: "4.15.1"
updated: "2026-12-31"
tier: 2
---

# Agent-Native Consumption

This repository is a contextual specification, not application boilerplate. Its
agent-native layer makes interpretation reproducible without turning the blueprint
into a project generator.

This page describes the newest code. What the last release does not have yet is under "Unreleased" in the [changelog](../CHANGELOG.md).

## Contract Layers

1. `stack.yaml` is the version and technology source of truth and validates against
   `schemas/stack.schema.json`.
2. `agent-contract.json` contains the compact execution and safety rules shared by
   all generated agent files, each marked `required` or `default`.
3. `profiles/*.json` declares evidence expected from different project shapes.
4. A consuming repository records selected profiles and exceptions in
   `blueprint.config.json`.
5. `scripts/check-project-conformance.mjs` compares the selected profiles with
   repository evidence and returns Markdown or JSON.
6. `evals/scenarios.json` measures whether an agent selects profiles and checks
   conservatively.

## Apply to a Repository

Create `blueprint.config.json` in the root of the project. For a React app:

```json
{
  "$schema": "https://raw.githubusercontent.com/barrosohub/stack-blueprint/main/schemas/consumer-config.schema.json",
  "blueprint_version": "4.15.1",
  "profiles": ["browser-app"]
}
```

For a Rust API, use `"profiles": ["rust-api"]`, and for a Rust tool or library, `"profiles": ["rust"]`. For Go,
use `go-api` and `go`, and for Python, `python-api` and `python`.

Select only profiles supported by product requirements or repository evidence
(`core` is inherited automatically, and every UI profile inherits the `frontend`
stack profile, `rust-api` inherits `rust`, `go-api` inherits `go`, and `python-api` inherits `python`; `networked-app` and `cloudflare-worker-app` are for React apps only; optional profiles include `browser-app`, `networked-app`, `production-service`, `component-platform`, `cloudflare-worker-app`,
`electron-app`, `pwa`, `tauri-app`, and `design-system`). Then run:

```sh
npx --yes --allow-git=root github:barrosohub/stack-blueprint#v4.15.1 check --project <project>
```

An agent always starts it [in a temporary folder](#check-a-project-that-you-do-not-trust). npm 12 blocks packages from Git unless you allow them; older versions accept the same option. No clone is needed. Pin a release tag or a commit in CI, for example
`github:barrosohub/stack-blueprint#<tag>`, so a blueprint update cannot change your
result without a review. For the pull requests of people that you do not know, CI also needs [the command for a project that you do not trust](#check-a-project-that-you-do-not-trust).

The report keeps three things apart:

- **Evidence score:** the expected files, versions, and scripts exist. It does not
  prove that they work. A script whose result is known before it runs (`echo ok`, `vitest run || true`, or the `exit 1` of
  `npm init`) counts as missing. In Go, TypeScript, JavaScript, and Python, so does a text that is only in a comment.
- **What a person must read:** the checker sees that a document has a text, such as the plan for a rollback, and cannot say if it is
  true. So it lists the document, and in JSON the finding has `needs_reading`. Versions before 4.14 do not have this list.
- **Executed checks:** with `--run`, the checker also runs the project's own
  `typecheck`, `lint`, `test:unit`, and `build` scripts, and fails if one fails. It
  never runs `deploy` or `preview`.

  Without `test:unit`, it takes `test`, if that command starts Vitest, Jest, Mocha, AVA, Jasmine, tap, uvu, or the
  test runner of Node.js or Bun. It does not take a `test` that names a browser tool, waits for changes (`--watch`),
  or starts other test scripts: call the unit tests `test:unit` then. With a decision or a waiver for
  `frontend.script-unit`, `--run` does not start `test`.

  In a Rust project it runs `cargo fmt`, `cargo clippy`, `cargo nextest`, the
  documentation tests, and `cargo deny`, so those tools must be installed.

Use `--run` only on projects you trust, because it executes their code.

### Check a project that you do not trust

Start `npx` in a new temporary folder, and never with `--run` while you do not trust the code. Inside of the repository, npm obeys its `.npmrc`, and one line there can
run a program before the checker starts. In a monorepo, a folder beside the project is still inside. npm also looks in the folders above, until it finds a
`package.json`, so the new folder gets its own.

The command changes no file that the project has. When the computer cannot make the folder, nothing runs. When `TMPDIR` is inside of the project, the new
folder is there too, and `--workspaces=false` keeps npm from obeying the project. It needs a POSIX shell, such as Git Bash on Windows:

```sh
(d=$(mktemp -d) && echo '{}' > "${d:?}/package.json" && cd "$d" && npx --workspaces=false --yes --allow-git=root github:barrosohub/stack-blueprint#v4.15.1 check --project "<absolute path of the project>")
```

### Read the result

For automation, use `--format json`. Exit code `0` means all error-severity
requirements pass or have a decision or an active waiver, and that every executed
check passed; `1` means conformance failed; `2`
means the checker could not run, for example because the configuration targets
another major version or resolves to no stack profile. Without a report and without a message of the checker, `npx` failed, and the project has no result.

The checker reads only normal files. A link must stay inside the repository or, without one, inside the workspace. Something else, such as a
pipe, or a folder that it has no permission to read, counts as missing, and the report lists it (`not_read`). When it is a manifest, a
lockfile of Cargo, or `mise.toml`, or can hold a member of the workspace, the check stops with `2`, because nobody can say that this part conforms. A module of
Go in another repository, which a `go.work` uses on one computer, is only listed: check that repository on its own.

The checker validates the consuming `blueprint.config.json` against its JSON
Schema before honoring profiles or waivers, supports same-major backward-compatible
`blueprint_version` checks (`version_notice` on minor/patch drift), enforces
`core.no-banned-packages` directly from `stack.yaml`, verifies declared `min_version`
semver ranges across dependencies, and supports `*`/`**` globs, regular files with
content, content sentinels, and exact match counts when presence alone would
be ambiguous. A document needs a title with a text below it, or a text of 20 letters without a title. A comment does not count.

For an npm package, a range such as `^19.0.0` can be older than the minimum while the installed version is not, and `>=19.2.9` can bring
a version above the limit. So the version in the lockfile of npm, pnpm, Yarn, or Bun decides, if the range in the lockfile is still the one in
`package.json`. `latest` and `*` never pass, because the next install can bring any version.

The lockfile proves nothing when there are two, such as one in the project and one in its workspace, or when it has a
merge conflict. The checker does not read `bun.lockb`, a `package-lock.json` of npm 6, or a `pnpm-lock.yaml` of pnpm 8
without a workspace. Then only the range counts.

For a project that uses none of the four stacks, do not run the checker: use [the practices for any stack](../agents/any-stack.md).

**In a monorepo of npm packages,** run the checker in each application. A tool that is installed in the root of the workspace counts for all of them,
and so does the version in a `catalog:`. In the root, a banned package in another member is only a warning, because an example can have another stack.

The checker reads files and uses no network by itself. With `--run`, the tools of the project can use it. Another command,
[`package`](../stack/security.md#packages-that-nobody-published), asks a public registry if a package exists.

## Rust Projects

The checker reads `Cargo.toml`, `Cargo.lock`, and `rust-toolchain.toml`, and does not need
Rust installed unless you add `--run`. It checks every member of a Cargo workspace, and
takes each version from the lockfile.

Cargo has no `scripts` field, so a check counts as evidence when a CI workflow, a
`justfile`, a `Makefile`, `mise.toml`, or a script in `scripts/` runs it. The checker knows the files of GitHub Actions, GitLab,
Forgejo, Gitea, Woodpecker, CircleCI, Buildkite, Cirrus, Drone, Travis, Azure Pipelines, Bitbucket, Jenkins, and Earthly.
When one of them starts a program of the repository, as in `go run ./tools/lint` or `cargo xtask`, the checker reads the files of that folder
too. The `ci` command of
`production-service` may be a recipe or a task too. Commented or
printed commands do not count.

GitHub, Forgejo, and Gitea run only the workflows in the root of the repository, so a workflow inside a package does not count. For
`production.ci`, one of them must also run for a pull request: with `pull_request`, or with `push` to other branches than the main one. The checker does not say what
the workflow checks.

`cargo test` counts as the documentation tests, because it runs them. With a filter, or with a target such as `--lib` or
`--all-targets`, Cargo skips them, so it does not count. The other tests need cargo-nextest.

`#![forbid(unsafe_code)]` counts like the lints table when each library and program of the crate has it.

## Go Projects

The checker reads `go.mod`, and every module that a `go.work` in the project uses. It does not need Go installed
unless you add `--run`, which runs golangci-lint, the tests with the race detector, and govulncheck. Commands
count as evidence in the same files as in a Rust project. Only modules that the project asks for itself count as
banned, not the ones marked `// indirect`.

## Python Projects

The checker reads `pyproject.toml`, the lockfile, and every project of a uv workspace. It does not need Python installed
unless you add `--run`, which runs Ruff, ty, pytest, and pip-audit through uv. Commands count as evidence in the same files
as in a Rust project. They also count in nox, in tox, in the tasks of poe, PDM, and Hatch, and in the hooks of pre-commit when CI
runs them. The name of a step, a comment, or the installation of a tool does not count. A project may keep Poetry or PDM, mypy or
Pyright, and its framework.
`--run` needs uv and the tools of the [template](../templates/python-api.md). With other tools, leave `--run` out, and run
the commands of the project.

## Code Rules

The checker does not understand code. It reads manifests, lockfiles, configurations, workflows, and documents, and the names of other files. In
some files it only looks for a text. The text proves that somebody wrote it, and not that it works. The profiles ask for these:

<!-- texts -->

| Requirement                    | Files                                                                                                                                                                                             | One of these texts                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `browser.playwright-config`    | `playwright.config.ts`, `playwright.config.mts`, `playwright.config.cts`, `playwright.config.js`, `playwright.config.mjs`, `playwright.config.cjs`                                                | `@playwright/test`, `defineConfig`                                                                                                         |
| `browser.e2e-suite`            | `e2e/**/*.spec.ts`, `e2e/**/*.test.ts`, `tests/e2e/**/*.spec.ts`, `tests/e2e/**/*.test.ts`, `playwright/**/*.spec.ts`                                                                             | `test(`, `test (`, `it(`, `it (`. In `tests/**/*.spec.ts`, `tests/**/*.test.ts`, also `from "@playwright/test"`, `from '@playwright/test'` |
| `cf.wrangler-config`           | `wrangler.jsonc`, `wrangler.json`, `wrangler.toml`                                                                                                                                                | `compatibility_date`                                                                                                                       |
| `cf.assets-or-entry`           | `wrangler.jsonc`, `wrangler.json`, `wrangler.toml`                                                                                                                                                | `assets`, `main`                                                                                                                           |
| `design.generated-tokens`      | `src/app/design-tokens.css`                                                                                                                                                                       | `@theme`                                                                                                                                   |
| `go-api.server-limits`         | `**/*.go`, and not `**/*_test.go`                                                                                                                                                                 | `ReadHeaderTimeout`, `ReadTimeout`                                                                                                         |
| `go-api.logs`                  | `**/*.go`, and not `**/*_test.go`                                                                                                                                                                 | `"log/slog"`                                                                                                                               |
| `go-api.integration-tests`     | `**/*_test.go`                                                                                                                                                                                    | `net/http/httptest`                                                                                                                        |
| `production.threat-model`      | `THREAT-MODEL.md`, `docs/threat-model.md`, `docs/security/threat-model.md`, `.security/threat-model.md`                                                                                           | `## Principals`                                                                                                                            |
| `pwa.manifest`                 | `public/manifest.webmanifest`, `public/manifest.json`, `src/manifest.webmanifest`, `vite.config.ts`, `vite.config.mts`, `vite.config.cts`, `vite.config.js`, `vite.config.mjs`, `vite.config.cjs` | `short_name`, `VitePWA`                                                                                                                    |
| `pwa.offline-suite`            | `e2e/pwa.spec.ts`, `tests/e2e/pwa.spec.ts`                                                                                                                                                        | no text. In `e2e/**/pwa.spec.ts`, `tests/**/pwa.spec.ts`, also `from "@playwright/test"`, `from '@playwright/test'`                        |
| `python-api.body-limit`        | `**/*.py`, and not `**/tests/**`, `**/test_*.py`, `**/*_test.py`, `**/conftest.py`                                                                                                                | `max_body_size`, `from litestar`, `from ninja`, `from django`, `MAX_CONTENT_LENGTH`, `web.Application(`                                    |
| `python-api.logs`              | `**/*.py`, and not `**/tests/**`, `**/test_*.py`, `**/*_test.py`, `**/conftest.py`                                                                                                                | `structlog`, `pythonjsonlogger`, `JsonFormatter`, `JSONFormatter`                                                                          |
| `python-api.integration-tests` | `**/test_*.py`, `**/*_test.py`, `**/tests.py`, `**/conftest.py`                                                                                                                                   | `TestClient`, `AsyncClient`, `ASGITransport`, `from django.test`, `django_db`, `test_client`, `aiohttp_client`                             |
| `rust-api.integration-tests`   | `tests/**/*.rs`, `**/tests/**/*.rs`                                                                                                                                                               | `#[tokio::test`, `#[actix_web::test`, `#[sqlx::test`, `#[test`                                                                             |

<!-- /texts -->

The [Oxlint template](../templates/oxlint.config.md) covers the rules that a linter can
prove, marked `linter` in `agent-contract.json`. [ESLint](../templates/eslint.config.md) runs the
same rules. Rules marked
`review` still need a reviewer.

## Monorepos

Point `--project` at the package, such as `apps/web`. The lockfile and the
runbooks may live in the workspace root, which is the nearest parent directory with a
`pnpm-workspace.yaml` or a `workspaces` field in `package.json`. For a crate, it is also
the nearest parent `Cargo.toml` with a `[workspace]` table. Runbooks also count in the
root of the Git repository, and workflows count only there. Without Git, that is the outermost workspace root.

With React and a backend in one repository, each app has its own `blueprint.config.json` and is checked on
its own: `apps/web` with the frontend profiles, `apps/api` with `rust-api`, `go-api`, or `python-api`. The
[template](../templates/react-rust.md) has the whole layout.

## Decisions

A decision is a permanent, deliberate difference, such as using another test runner.
It has the requirement ID, a reason, an accountable owner, and the date it was made,
and it never expires:

```json
{
  "decisions": [
    {
      "id": "frontend.vitest",
      "reason": "Unit tests run on node --test; no component needs a DOM.",
      "owner": "web-team",
      "decided": "2026-12-24"
    }
  ]
}
```

Reports count decisions separately, so they stay visible. A requirement cannot have a decision and a waiver, except
`core.no-banned-packages`: the decision names what stays, and the waiver names what leaves.

**To keep a banned technology in an existing project,** name each package. A banned package that you do not name still fails:

```json
{
  "id": "core.no-banned-packages",
  "packages": ["redux", "react-redux", "@reduxjs/toolkit"],
  "reason": "Redux works here, and a change would bring no benefit to the customers.",
  "owner": "web-team",
  "decided": "2026-12-29"
}
```

A package marked `unsafe` in [`stack.yaml`](../stack.yaml) has a known defect or no maintainer, so it accepts only a waiver with
a date. Name the packages in the waiver too,
with the same field `packages`. Without names, the waiver covers every other banned package until its date, also one that somebody adds
later. Versions of the checker before 4.13 refuse `packages` in a waiver. An
[agent](project-stage.md) never writes this decision alone. Versions of the checker before 4.11 refuse `packages`.

A decision keeps the library, and not an old version of it: the checker does not look for vulnerabilities, so keep a supported version
without known ones. The lint preset does not read decisions. For a library that stays, set `stack-blueprint/no-banned-packages` to `"off"` in the
[lint configuration](../templates/oxlint.config.md) of the project.

An established project with another bundler needs three decisions: `core.no-banned-packages`, with the names of its packages,
`frontend.vite`, and `frontend.vite-config`. With another test runner, it also needs `frontend.vitest` and `frontend.vitest-config`. The same
reason can serve all of them. For Next.js, see [its page](nextjs.md#record-that-it-stays).

A technology that the blueprint [only watches](../docs/adr/0030-watched-technologies.md) gives a warning, such as
`core.watching-surrealdb`. A decision with that ID keeps it. The checker reads npm, Cargo, Go, and
Python projects.

## Waivers

Waivers are for debt the project intends to pay, not deletion of requirements. Each waiver must name
the exact requirement ID and include a reason, accountable owner, and ISO date.
Expired waivers fail again automatically. When a requirement is renamed, waivers
that use its former ID keep working. Never include credentials, tokens, user
data, or other secrets in a waiver or report.

## Agent Workflow

When the client supports skills, install the consumer skill in the project:

```sh
npx skills add 'barrosohub/stack-blueprint#v4.15.1' --skill apply-stack-blueprint
```

It includes a copy of the guide and needs no clone. Otherwise give the agent
the guide of the stack, [`agents/frontend.md`](../agents/frontend.md), [`agents/rust.md`](../agents/rust.md),
[`agents/go.md`](../agents/go.md), or [`agents/python.md`](../agents/python.md),
the selected profiles, and this page. In both cases the
agent must inspect first, present Impact Preflight, preserve project-local rules,
apply only authorized changes, and rerun the conformance and, in a project that the person trusts, its checks.

The skill has the Apache License 2.0. When you keep a copy of it in your repository, keep the files `LICENSE` and `NOTICE` that come with it. The
license of your own code does not change.

The guides in `agents/`, `llms.txt`, and `llms-full.txt` are generated. Change
`stack.yaml`, `agent-contract.json`, or `profiles/`, and run `pnpm generate:agents`.

## Evaluate an Agent

[`evals/README.md`](../evals/README.md) has the results of real agents and explains how to
run the scenarios in yours. `pnpm eval:self-test` verifies the scorer.
Golden scenarios are regression tests for the blueprint's interpretation, not a
substitute for testing code produced by the agent.
