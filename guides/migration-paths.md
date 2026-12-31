---
title: "Migration Paths"
version: "4.15.1"
updated: "2026-12-31"
tier: 2
---

# Migration Paths

> How to migrate from common legacy setups to the Stack Blueprint.

**First see [the stage of the project](project-stage.md).** An established project keeps what works. These steps are for a team that
already decided to move.

## Blueprint 4.15.0 → 4.15.1

Nothing to change. Configurations stay valid, and the checker did not change.

- **If you use the skill,** [install it again](../README.md#give-it-to-your-agent) when you can. It now says who uses the profile `frontend` in one place.
- **A project in TypeScript with no user interface,** such as an API or a command-line tool, can now use `frontend`, with [a decision](agent-consumption.md#decisions) for each of `frontend.react`,
  `frontend.vite`, and `frontend.vite-config` that it does not have ([ADR-067](../docs/adr/0041-frontend-profile-scope.md)).

## Blueprint 4.14 → 4.15

Configurations stay valid, and no project starts to fail. **If you use the blueprint with an agent, do the first two steps today.**

1. **The skill:** in each project that has it, [install it again](../README.md#give-it-to-your-agent), and commit the change when the skill is in your
   repository. When the computer cannot make a temporary folder, the command of 4.14.0 replaces the `package.json` of the project with `{}`.
2. **The address of a guide in your `AGENTS.md`:** raise its number to `v4.15.0`. The guides of 4.14.0 have the same command.
3. **A copy of the command,** for example in a script: [copy it again](agent-consumption.md#check-a-project-that-you-do-not-trust).
4. **A CI that runs the checker:** raise `#v4.14.0` there before you raise `blueprint_version` in the configuration, because an older checker refuses a newer number.
   For the pull requests of people that you do not know, use [the command for a project that you do not trust](agent-consumption.md#check-a-project-that-you-do-not-trust).
5. **An agent that works with nobody to ask,** as in CI: it only reads the files, unless your request names the code that you trust. You can name the code that
   your team already merged, as in a run on the main branch. **Never name every pull request.** The one of a stranger
   [needs its own trust](../docs/adr/0038-trust-before-code.md), and a person gives it after they read the change. The rule is a text, and not a barrier: for these
   pull requests, give the job no secrets and only read permissions, and give the agent no shell.

### Get your file back

When the old command wrote over your `package.json`, the file has only `{}`. Work in its folder.

If you had staged your own change, run `git show :./package.json` first. When it shows your file, `git restore package.json` brings it back, and you can stop here.
If not:

1. Find the last good commit: `git log --oneline -- package.json`.
2. Bring the file back: `git restore --source=<commit> --staged --worktree package.json`. This also discards what you staged in that file.

What you changed and never staged or committed is not in Git: look in the history of your editor. If the project had no `package.json`, delete the new one.

## Blueprint 4.13 → 4.14

Configurations stay valid. **A project can start to fail, when it passed by mistake,** so run the new version once before you change the version
in your CI. A template that you copied does not change by itself: do each step that names something you use.

1. **The skill, first:** install it again. The old one does not say where to start the checker, and inside of a repository one line of its
   `.npmrc` [can run a program](agent-consumption.md#check-a-project-that-you-do-not-trust).
2. **Correct what the check now sees:**
   - a workflow that is not in the root of the repository, or that does not run for a pull request
   - a document without a title and a text below it, or without a text of 20 letters
   - an installed version above the limit, also when the range accepts it
   - `@google/design.md` with a range, because it needs one exact version, and `wrangler` outside of `devDependencies`
3. **An API behind Cloudflare, in any language:** send `Cache-Control: no-store` in each private answer.
   [Cloudflare keeps some files](../stack/security.md#private-files-and-the-cache-of-cloudflare) for two hours, and can give them to another person.
4. **A session or a permission through Hyperdrive:** [turn its cache off](../stack/managed-services.md#hyperdrive-cache).
5. **An API in Rust:** copy [`src/guard.rs`](../templates/rust-api.md#srcguardrs) and its tests, and the changes of `src/lib.rs` and `src/main.rs`. It refuses a
   change from another site, and gives an answer after a panic.
   - With Postgres, copy [`src/db.rs`](../templates/rust-postgres.md#srcdbrs) too. A query ends after 7 seconds, and the end of a password stays out of the log.
   - With SQLite, never change a migration that a database already applied. [The page](../templates/rust-sqlite.md) says what to add instead.
   - With jobs, copy [the worker](../templates/rust-jobs.md#srcbinworkerrs). A provider that is down for 30 seconds no longer uses up every attempt.
   - With the agent, copy [`src/agent.rs`](../templates/rust-agent.md#srcagentrs), and call `agent::forget` when a person asks you to delete their data.
6. **Cloudflare Containers:** copy [the Worker](../templates/rust-api.md#cloudflare-containers). The old one goes on with the previous version after a deploy.
7. **Sentry in the browser:** copy [the example](../stack/observability.md#setup) again. The old one sends the IP address of the person.
8. **Your own server:** use the scripts to [deploy](../targets/own-server.md#deploysh) and to [back up](../targets/own-server.md#backupsh), and restore a copy once.
9. **Versions:** the newest release of Node.js 26, 24, or 22, pnpm 12.10, Bun 1.4.4, Wrangler 4.59.1, `@cloudflare/vite-plugin` 1.6, and electron-updater
   6.3, or later. Older ones have a published vulnerability.
10. **Commands:** run `pnpm run ci`, because `pnpm ci` runs no check. In the commit hook, use
    [`pnpm exec lint-staged --concurrent false`](../templates/husky-setup.md).
11. **Secrets:** add `.env.*`, `!.env.example`, and `.dev.vars*` to [`.gitignore`](../templates/rust-api.md#gitignore), and to `.dockerignore` when you build an image.
12. **A program that reads the JSON report:** a finding can have a new field, `needs_reading`.

## Blueprint 4.12 → 4.13

Configurations stay valid. **A project can start to fail, when it passed by mistake.** The rules did not change. The checker now sees what
it did not see before, so run the new version once before you change the version in your CI.

1. **Run the check.** The report starts with "What to correct": what failed, what it found, and what it expected.
2. **Correct what appears.** These passed by mistake:
   - a banned package in `optionalDependencies`, or under another name
   - an old version in a `catalog:`, in a file of the registry, in the tag of a Git address, or in one side of `||`
   - a script with a result that is known before it runs, such as `vitest run || true` or the `test` of `npm init`
   - server limits and logs that are only in a test or in a comment
   - a command that is only in the name of a CI step, or in a comment
3. **Remove the exceptions that you no longer need.** Browser tests in `tests/`, a configuration that ends in `.mts`, tools in the root of a
   monorepo, and checks outside GitHub Actions pass now without a decision or a waiver.
4. **Name the packages in a waiver** of `core.no-banned-packages`, with [`packages`](agent-consumption.md#decisions). Without names it still
   covers every banned package. Change the version in your CI first, because an older checker refuses this field.
5. **Update the checker also when nothing fails,** if you check projects that other people wrote. An older version reads any file that the
   project gives to it.

## Blueprint 4.12.0 → 4.12.1

Configurations stay valid, and no project starts to fail. Do the first step when people sign in to your application and it keeps
the answers of the server with TanStack Query. Without it, the next person in the same browser can see the data of the last one.

1. **Sign-in and sign-out:** copy [`src/shared/api/session.ts`](../stack/state-and-data.md#when-the-person-changes), import it in
   `src/main.tsx`, and call `startAgain` after each one. Copy [the API client](../templates/api-client.md) too, because it keeps the
   answers out of the cache of the browser.
2. **An installable app:** add `navigateFallbackDenylist` of [the configuration](../targets/pwa.md#configuration), with every address
   that the server answers. A person who has the old version gets it only after the update.
3. **[The agent in TypeScript](../templates/typescript-agent.md):** copy `src/agent.ts` and `src/Assistant.tsx` together. The old page
   says that it asked an employee also when the request was refused.
4. **Login form:** if you copied [the example](../stack/forms.md#integration-pattern), copy it again. A refused login showed nothing.
5. **More than one language:** use [the provider](../stack/i18n.md#setup), which also changes `lang` and `dir` of the page.

## Blueprint 4.11 → 4.12

Configurations stay valid, and no project starts to fail. These steps are recommended:

1. **The skill:** install it again. It now asks the public registry [if a package exists](../stack/security.md#packages-that-nobody-published)
   before it installs one. The command needs version 4.12, because an older one answers "Unknown argument".
2. **Next.js:** read [the decision](nextjs.md) before you plan to leave it. First, install the corrected version of the line
   that you use.
3. **shadcn/ui:** if the components went to a folder named `@`, add the `paths` of
   [the TypeScript template](../templates/tsconfig.json.md) to the root `tsconfig.json`, and move them. The
   [Oxlint](../templates/oxlint.config.md) and [ESLint](../templates/eslint.config.md) templates have an exception for their style.
4. **ESLint with Playwright:** ignore `playwright-report/` and `test-results/`, or a browser test that fails makes the lint fail.
5. **Another bundler and another test runner:** if you keep both, the project needs
   [five decisions](agent-consumption.md#decisions), and not four. The missing one is `frontend.vitest-config`.

## Blueprint 4.10 → 4.11

Configurations stay valid, and no project starts to fail. These steps are recommended:

1. **A banned library that works:** if you renew a waiver only to keep it, replace the waiver with a
   [decision that names the package](agent-consumption.md#decisions). A package with a known defect or without a maintainer still
   needs a date. Use version 4.11 of the checker, because an older one refuses `packages`.
2. **The skill:** install it again. It now says the [stage of the project](project-stage.md) first, and helps in a technology
   that we do not cover.
3. **An API with a login:** test each route that has an ID with two people, as in
   [Access to Each Object](../stack/security.md#access-to-each-object).
4. **A program that reads the JSON report:** a finding can have a new field, `kept`, with the packages that a decision keeps.

## Blueprint 4.9 → 4.10

Configurations stay valid, and no project starts to fail. These steps are recommended:

1. **Workflows:** add `persist-credentials: false` to each `actions/checkout`, except in a job that pushes or fetches. Then
   run [zizmor](../stack/security.md#github-actions-workflows) one time, and correct what it finds.
2. **Dependabot:** add `cooldown` with `default-days: 7` to each entry, as in the [template](../templates/dependabot.yml.md).
3. **Package manager:** set the [wait of 7 days](../stack/security.md#wait-before-a-new-version). With pnpm, CI fails while the
   lockfile has a newer version, so do this when your last update is more than a week old.
4. **Keys:** copy the [table of keys](malicious-package.md#the-keys-of-this-project) and fill it in for your project now, without
   the values. It helps only when it exists before the problem.

## Blueprint 4.8 → 4.9

Configurations stay valid, and no project starts to fail. The license changes from MIT to the Apache License 2.0:

1. **Nothing changes in what you have:** versions up to 4.8.2 stay under the MIT License. Templates and code blocks are
   [also under MIT](../README.md#license) in 4.9.
2. **A copy of the skill in your repository:** when you update it, keep the `LICENSE` and the `NOTICE` that come with it. For a
   copy of a guide of `agents/`, copy both files from this repository.
3. **A modified version of the blueprint that you distribute:** keep the credit of the [NOTICE](../NOTICE), and mark the files
   that you changed.

## Blueprint 4.8.1 → 4.8.2

Configurations stay valid, and no project starts to fail. Do one step when you copied the connection to Postgres in Rust
or TypeScript. Without it, an address can name a local host and connect to another server, without a certificate.

1. **[Rust](../templates/rust-postgres.md#srcdbrs):** copy `LOCAL_HOSTS`, `read_options`, and `has_hostaddr` of `src/db.rs`,
   and add `ConnectOptions` to its `use sqlx::{…}`.
2. **[TypeScript](../templates/postgres-jobs.md#srcdatabasets):** copy `src/database.ts`. The
   [agent](../templates/typescript-agent.md) uses the same file. The address can now have only `sslmode` and
   `sslrootcert`, so remove others, such as `channel_binding`, before you deploy. Remove the variable
   `NODE_TLS_REJECT_UNAUTHORIZED=0` too, because the program does not start with it when the database is on another machine
   that is not in `PRIVATE_HOSTS`.

Look at the addresses that you use now: `host` or `hostaddr` after the `?`, two times `sslmode`, and the variable
`PGHOSTADDR` in Rust. If one of them pointed to a server outside your machine, change the password. Change it too when a
program in TypeScript used a database on another machine with `NODE_TLS_REJECT_UNAUTHORIZED=0`, and when the
log of a program in TypeScript has the message `Invalid URL`, because the address with the password is next to it.

## Blueprint 4.8.0 → 4.8.1

Configurations stay valid, and the checker asks nothing new. Do one step when you copied the agent in Rust or TypeScript.
Without it, a timeout of the model can stay out of the limit of cost for each person.

1. **[The agent in Rust](../templates/rust-agent.md):** copy `NoAnswer::from_status` of `src/model.rs`.
2. **[The agent in TypeScript](../templates/typescript-agent.md):** copy `mayCost`, `providerError`, `errorType`, and
   `describe` of `src/models.ts`.

## Blueprint 4.7 → 4.8

Configurations for 4.0 to 4.7 stay valid, and no project starts to fail.

1. **Background jobs in TypeScript:** if you copied `src/worker.ts` from [Background Jobs](../templates/postgres-jobs.md), add
   the `pool.on("error", …)` of the page. Without it, the worker can stop when Postgres restarts. An API that uses a `Pool`
   of `pg` needs the same.
2. **A project with an AI agent:** read [when a project needs one](../stack/agents.md). A tool of the model never causes an
   effect. It proposes one, and your code runs it after a person or a rule allowed it. The approval of a framework is not
   enough, because the same one can run a tool more than once.
3. **The record of an agent, in Rust with Postgres:** optional. `propose` in the [template](../templates/rust-agent-records.md) now
   takes a connection, and not the pool. Copy it when a proposal must be saved together with other rows.
4. **A new agent:** start from the template in [Rust](../templates/rust-agent.md). When the project already has a server in
   another language, use the one in [TypeScript](../templates/typescript-agent.md) or [Python](../templates/python-agent.md).

## Blueprint 4.6 → 4.7

Configurations for 4.0 to 4.6 stay valid, and no project starts to fail.

1. **Animation:** optional. Keep Motion where you use it. For a new fade, hover, or panel, start with
   [CSS or `<ViewTransition>`](../stack/styling.md#animation). The second one needs React 19.3.
2. **Less motion:** if you use `<ViewTransition>`, copy the last rule of
   [`animations.css`](../templates/animation.md#srcappanimationscss). React does not turn it off by itself. In Motion, add
   `<MotionConfig reducedMotion="user">`.
3. **SurrealDB or FalkorDB:** the checker now shows a warning. To keep yours, record a
   [decision](agent-consumption.md#decisions) with the ID in the report, such as `core.watching-surrealdb`.
4. **Python projects:** a project that had no profile can now select `python-api` for an HTTP API, or `python` for anything
   else in Python. Follow [`agents/python.md`](../agents/python.md). Keep the framework that you have. The checker asks for a
   Python version that still gets security fixes, a lockfile, Ruff, a type checker, pytest, and pip-audit.
5. **Rust with Postgres or SQLite:** if you copied one of the templates, copy the check for the character NUL in
   `create_note` too, from [Postgres](../templates/rust-postgres.md) or [SQLite](../templates/rust-sqlite.md). Without it,
   a text with that character can give the status 500.
6. **Rust and Go projects:** stay in their language. Python is only for [work that needs its libraries](../stack/python.md#when-to-use-it).

## Blueprint 4.5 → 4.6

Configurations for 4.0 to 4.5 stay valid, and the checker asks nothing new of an existing project. Steps 1 to 3 are for
projects that copied a template.

1. **pgvector:** the old table does not say which document a passage came from, so a job that ran twice or finished late
   left texts that nobody can sort out.
   - Leave the old migration as it is. Add a new one that starts with these lines, and continues with the two tables and
     the index of the new
     [`0004_passages.sql`](../templates/rust-vector-search.md#migrations0004_passagessql):

     ```sql
     alter table passages rename to passages_old;
     drop index passages_tenant;
     ```

   - The new table `documents` is empty. Fill it with your texts, or use the table where your project already has them. That
     table needs a key for `passages`, before `create table passages`:

     ```sql
     create unique index documents_id_tenant on documents (id, tenant_id);
     ```

   - Copy the new `src/passages.rs`, and call `save` and `remove` as the page says. Stop the old worker before the new
     version starts.
   - Enqueue a job for every document. The model creates each embedding again, and the search finds only what the jobs
     have saved so far. Drop `passages_old` at the end, and then create the index of each large tenant again.
2. **Rust with Postgres or SQLite:** copy the new `connect` in `src/db.rs`, so that the previous version still starts after
   a new migration.
3. **Rust with SQLite and jobs:** add `--ignore-missing` to `cargo sqlx migrate run`.
4. **Go projects:** a project that had no profile can now select `go-api` for an HTTP API, or `go` for anything
   else in Go. Follow [`agents/go.md`](../agents/go.md). Keep the framework that you have. The checker asks for a Go
   version that still gets security fixes, golangci-lint, `go test -race`, and govulncheck.
5. **Rust projects:** stay in Rust. Go is the [second choice](../rationale/why-go.md), only for new projects.

## Blueprint 4.5.0 → 4.5.1

Configurations stay valid, and the checker asks nothing new. Do these steps when you copied one of the templates:

1. **Cloudflare Queues:** add `redirect: "manual"` to `callApi`, and `409` to the temporary answers. Without the first
   one, a login page in front of the API makes messages disappear.
2. **Jobs in Rust, with Postgres or SQLite:** add the check of `attempt.current()` to the start of `handle`. Then look for
   a job that kills its worker again and again:
   `select id, attempts from apalis.jobs where attempts > max_attempts` (the table is `Jobs` in SQLite).
3. **Postgres outside your own machine:** add `sslmode=verify-full` to `DATABASE_URL` **before** you copy the new
   `src/db.rs` or `src/database.ts`, because the program does not start without it.
4. **Jobs in TypeScript:** add `batchSize`, `burstWhenBatchFull`, and the limit of `boss.stop`.
5. **SQLite:** copy `lock` and `backup` to `src/db.rs`, and take the lock in `db::connect` and in `receipts::setup`. If you
   call the old `db::backup`, it now receives the URL and a directory.
6. **pgvector with one index for all customers:** create an index for each large customer, copy the new `nearest`, and
   then drop the shared index. [The page](../templates/rust-vector-search.md#add-an-index-for-a-large-tenant) has the
   commands.
7. **Qdrant:** add `redirect(Policy::none())` to the client.
8. **All job workers:** give the container [more time to stop](../templates/rust-jobs.md#give-the-worker-time-to-stop).
9. **Repeated requests:** when a queue calls your API, check that the API saves the
   [`Idempotency-Key`](../templates/cloudflare-queues.md#what-the-api-must-do).

## Blueprint 4.4 → 4.5

Configurations for 4.0 to 4.4 stay valid, and the checker asks for nothing new.

1. **Databases and vector search:** optional. Keep the database that you have. If you use pgvector 0.8 with
   an index and a filter, check that a search returns every result that you ask for:
   [rule 3](../stack/vector-search.md#rules) explains the problem and the setting that fixes it.

## Blueprint 4.4.0 → 4.4.1

Configurations for 4.0 to 4.4.0 stay valid. **The checker now fails projects on versions with a known
security flaw.** Update them; do not add a waiver:

| Package                              | First version that passes | Fixes                                                                         |
| ------------------------------------ | ------------------------- | ----------------------------------------------------------------------------- |
| `vite`                               | `8.3.7`                   | Remote code execution through a development server that the network can reach |
| `zod`                                | `4.6.6`                   | Memory exhaustion while it validates a very large collection                  |
| `@tauri-apps/api`, `@tauri-apps/cli` | `2.11.1`                  | A remote page that can call local commands; update the `tauri` crate too      |
| `wrangler`                           | `4.59.1`                  | Command injection in `wrangler pages deploy`                                  |
| `@cloudflare/vite-plugin`            | `1.6.0`                   | Secrets served by the development server (a warning)                          |

Vite 8.1.7 and 8.2.5 also have the fix, but the checker accepts only 8.3.7 or later.

The checker does not read these, so check them yourself: `better-auth` ≥1.7.16, `react-router` ≥8.5.1,
`pnpm` ≥12.10.0, `pdfjs-dist` ≥6.2.108, and `prosemirror-view` ≥1.42.3.

1. **TLS in Rust:** change `tls-rustls` to `tls-rustls-aws-lc-rs` in sqlx, and `tokio-comp` to `tokio` in
   apalis-postgres. For openidconnect, follow [Login](../stack/rust.md#login). Then
   `cargo tree --invert ring` must find nothing, even if `Cargo.lock` still lists it, and you can copy the `ring` ban of the template's
   `deny.toml`. The reason is the
   [post-quantum key exchange](../stack/security.md#post-quantum-key-exchange).
2. **Rust templates:** new projects follow steps and `diff` blocks that CI applies as written. An existing project
   has nothing to change. If yours copied the job worker, check that the `Dockerfile` also copies the
   `worker` binary.
3. **Lint before a commit:** add `--no-error-on-unmatched-pattern` to `oxlint --fix` in lint-staged. Without
   it, a commit with only ignored files fails.
4. **Checker command:** npm 12 needs `--allow-git=root`, as the [guide](agent-consumption.md) shows.

## Blueprint 4.3 → 4.4

Configurations for 4.0 to 4.3 stay valid, and the checker asks for nothing new.

1. **Linter:** Oxlint is the new default. A project on ESLint may stay there. To move, follow the
   [steps in the template](../templates/oxlint.config.md#move-from-eslint).
2. **Cloudflare compatibility date:** if you copied `wrangler.jsonc` from the Rust templates of 4.2 or
   4.3, change `compatibility_date` from `2026-12-24` to `2026-12-06`. The pinned Wrangler cannot start
   with the old one.
3. **Queues and background jobs:** optional. Keep the queue that you have. The
   [rules](../stack/messaging.md#rules) are worth a check in any project with background work: a job that
   can run twice, a limit for retries, and an alert for the jobs that failed.
4. **Checker command:** the `npx` command in older documents ran the newest code. Name a release in it,
   as the [guide](agent-consumption.md) shows.

## Blueprint 4.2 → 4.3

Configurations for 4.0 to 4.2 stay valid, and no default changed.

1. **React and a Rust API in one repository:** follow the [template](../templates/react-rust.md). To move
   an existing project, start with the generated schemas, and replace the types written by hand one
   screen at a time.
2. **Projects that started from the Rust template:** the title and the author in `openapi.json` came
   from a library. Copy `Document` from [`src/lib.rs`](../templates/rust-api.md) and update the file. The
   example route now lives under `/api`; you do not have to move yours.
3. **ESLint:** if you generate schemas, ignore `src/shared/api/generated/`.

## Blueprint 4.1 → 4.2

Configurations for 4.0 and 4.1 stay valid, and no default of a frontend project changed.

1. **Rust projects:** select `rust` for a tool, an MCP server, or a library, and
   `rust-api` for an HTTP API. Follow [`agents/rust.md`](../agents/rust.md), and start
   from the [API template](../templates/rust-api.md). A Tauri app keeps `tauri-app`.
2. **Loading states:** a skeleton is now required while the UI loads data that it does
   not have yet. Replace spinners and blank areas as you change those screens; see the
   [template](../templates/loading-skeleton.md). The checker does not verify this rule.
3. **Threat model:** projects with `production-service` get a warning until they have a
   [`THREAT-MODEL.md`](../templates/threat-model.md). The score does not change.
4. **Security review:** changes to login, permissions, uploads, secrets, payments, or
   personal data need a [review of the diff](security-review.md).
5. **Installed skill:** run the `npx skills add` command again, because the skill now
   carries the Rust guide too.

## Blueprint 4.0 → 4.1

Configurations for 4.0 stay valid.

1. **Agent instructions:** if your project imports the blueprint's root `AGENTS.md` or
   copied `.cursor/rules/stack-blueprint.mdc`, use `agents/frontend.md` instead. The
   root `AGENTS.md` is now only for maintainers of the blueprint.
2. **Permanent choices:** move waivers that you keep renewing on purpose to `decisions`.
3. **Placeholder scripts:** replace required scripts such as `echo ok` with real ones.
4. **CI:** you can drop the clone and run
   `npx --yes --allow-git=root github:barrosohub/stack-blueprint#v4.15.1 check --project .`.
5. **Lint, optional:** add `stack-blueprint/eslint` from the
   [ESLint template](../templates/eslint.config.md).

## Blueprint 3.4 → 4.0

No technology changes. The project is now called Stack Blueprint, and the React and
Vite baseline moved from the `core` profile to the new `frontend` profile.

1. **Configuration:** set `blueprint_version` to `"4.0.0"` in `blueprint.config.json`.
   The 4.0 checker does not run against 3.x configurations.
2. **Profiles:** UI profiles (`browser-app`, `networked-app`, `component-platform`,
   `design-system`, `cloudflare-worker-app`, `electron-app`, `tauri-app`, `pwa`)
   already include `frontend`, so keep them as they are. If you selected only `core`
   or `production-service`, add `frontend`.
3. **Waivers:** nothing to do. IDs such as `core.react` still work for the requirements
   that moved to `frontend.*`. Use the new IDs in new waivers. `core.no-banned-packages`
   did not change.
4. **Reports:** scripts that read the JSON report must expect `frontend.*` instead of
   `core.*` for the moved requirements.
5. **Type checking:** if your `typecheck` script is `tsc --noEmit` and the root
   `tsconfig.json` only holds project references, change it to `tsc -b`. The old
   command checked nothing, so hidden type errors may surface.
6. **Paths:** replace `skills/apply-frontend-blueprint` with
   `skills/apply-stack-blueprint`, and `.cursor/rules/frontend-stack-blueprint.mdc`
   with `.cursor/rules/stack-blueprint.mdc`.
7. **Links:** update `$schema` and repository URLs to `barrosohub/stack-blueprint`.
   GitHub redirects the old ones.

## Blueprint 3.2 → 3.3

1. **Vite-First Build Policy:** confirm Vite ≥8 is the only bundler and Vitest
   the unit runner. Remove `webpack`, `@rspack/*`, `@rsbuild/core`, `parcel`,
   `react-scripts`, and `next` direct dependencies, or record a time-boxed
   `core.no-banned-packages` waiver with explicit developer approval. Since 4.11, an
   established project can [keep them with a decision](agent-consumption.md#decisions).
2. **Native-Speed Tooling Policy:** remove `@vitejs/plugin-react-oxc` in favor
   of `@vitejs/plugin-react` 6 (Oxc-based) and drop any esbuild minifier
   override so Vite 8 uses Oxc and Lightning CSS.
3. **Patch refresh:** follow [package-versions.md](package-versions.md) (Vite
   `8.4.2`, React Router `8.5.4`, Playwright `1.66.0`, MSW `3.0.10`, and the rest).

## Blueprint 3.0 → 3.1

Blueprint `3.1.0` (`2026-12-06`) is **fully additive and backward-compatible** for
existing `3.0.0` projects (same major line in `check-project-conformance.mjs`):

1. **No forced changes for non-Cloudflare apps:** Static browser apps, Vercel,
   Electron, Tauri, and PWA projects require zero changes (`blueprint_version`
   can stay `"3.0.0"` or be updated to `"3.1.0"`).
2. **Cloudflare Workers projects (optional upgrades):**
   - Enable [`profiles/cloudflare-worker-app.json`](../profiles/cloudflare-worker-app.json)
     in `blueprint.config.json` and define `"deploy": "wrangler deploy"` and
     `"preview": "wrangler preview"` scripts (`templates/wrangler.jsonc.md`).
   - Add `@cloudflare/vite-plugin@^1.72.0` when uniting Vite 8 with a Worker
     API/BFF runtime and local OpenTelemetry traces.
   - Adopt **Hyperdrive** (`targets/cloudflare-workers-static-assets.md` /
     `stack/data-access.md`) when Workers access Neon Postgres via Prisma 7,
     and **Turnstile** with mandatory server `siteverify` for public forms.
   - Use **Worker Previews** protected by **Cloudflare Access** for staging
     smoke tests and review [targets/cloudflare-platform-capabilities.md](../targets/cloudflare-platform-capabilities.md)
     before activating Durable Objects SQLite, Queues, Workflows, AI Gateway,
     Realtime, Browser Run, or Containers.

## Blueprint 2.0 → 3.0

When upgrading an existing Blueprint 2.0 project to 3.0.0 (`2026-12-06`):

1. **Runtime & package manager:** Move default CI and `.nvmrc` to **Node.js 26 LTS** (the newest release of 24 or 22 also works) and upgrade `pnpm` to **≥12** (`12.29.0` in `packageManager` and `pnpm/action-setup` `v6.1.1`).
2. **React & TypeScript types:** Ensure React is **≥19.2.9** (`19.3.1` current GA; `19.2.9`+ patches `CVE-2026-126187`, `GHSA-xqc2-xf4c-x3h3`, and `GHSA-h3gv-c5rc-p453`, which reach only an application with React Server Components). Replace deprecated global `JSX.Element` component return annotations with `React.JSX.Element` (or omit when inferred).
3. **Vitest 5 & Testing Library:** Upgrade to **Vitest ≥5.0.5** (`5.1.2` GA; patches `CVE-2026-112948`). Replace `vite-tsconfig-paths` in `vitest.config.ts` with Vitest 5's built-in `resolve: { tsconfigPaths: true }`. Upgrade `@testing-library/jest-dom` to **8.0.0** and install peer `@testing-library/dom` (`^10.4.2`).
4. **MSW 3:** Upgrade `msw` to **≥3.0** (`3.0.9`) and re-verify browser/node worker setup against the MSW v3 release notes (`templates/vitest.config.md` / `stack/build-and-test.md`).
5. **ESLint flat config:** Migrate `tseslint.config(...)` helpers in `eslint.config.ts` to ESLint 10's standard `defineConfig(...)` from `"eslint/config"` (`templates/eslint.config.md`).
6. **Zod 4 idioms:** Replace Zod v3 `.email()` / `.url()` method chains, `{ message: ... }`, and `.flatten()` calls with Zod 4 top-level `z.email()`, `z.url()`, `{ error: ... }`, and `z.flattenError(result.error)` (`templates/zod-form-example.md`, `templates/env-contract.md`).
7. **GA major bumps (when capability is enabled):**
   - `motion` **≥15.0.1** (`import from 'motion/react'`)
   - `storybook` **≥11.0.2** (`component-platform` profile)
   - `@tanstack/react-table` **≥9.3.1**, `mermaid` **≥12.4.1**, `react-intl` **≥12.2.3**, `@sentry/react` **≥11.23.0**
   - `electron` **≥45** (`45.6.1`), `@electron-forge/cli` **8.0.1** (use `release` workflows), and `vite-plugin-pwa` **≥2.0** (`2.0.0`, prefer `registerType: "prompt"`)
8. **Version pins to preserve:** Keep explicit `prisma@^7.10.1` / `@prisma/client@^7.10.1` (because npm `prisma@latest` points to Prisma 8, not yet promoted) and `@opentelemetry/api@~1.10.0` (peer range of `@opentelemetry/sdk-trace` 3.2.0, which replaces the deprecated `@opentelemetry/sdk-trace-web`).
9. **Conformance & profiles:** Update `blueprint.config.json` `blueprint_version` to `"3.0.0"`. Opt into `tauri-app` or `design-system` profiles only when active, and re-run `node scripts/check-project-conformance.mjs --project <path> --format json`.

## Blueprint 1.9 → 2.0

1. Upgrade the runtime to Node.js 24 LTS, or at minimum Node.js 22.22.
2. Pin `"packageManager": "pnpm@11.18.0"` and provision pnpm explicitly when
   Corepack is unavailable.
3. Upgrade TypeScript to 7, remove `baseUrl`, remove redundant `DOM.Iterable`,
   and use explicit ambient `types`.
4. Upgrade React to at least 19.2.7 before selecting React Router 8.
5. Upgrade Vite to 8 and `@vitejs/plugin-react` to 6. Replace duplicate aliases
   with Vite's `resolve.tsconfigPaths: true`.
6. Keep production source maps private: upload hidden maps to monitoring in CI
   and remove them from the published artifact.
7. Upgrade Vitest to 4, Playwright to 1.62, ESLint to 10, and pnpm to 11.18;
   run every clean-install quality gate before merging.
8. Existing Radix UI projects may stay on Radix. For new shadcn projects, declare
   Base UI with `--base base`; never silently regenerate an existing component set.
9. Prisma users must adopt the Prisma 7 ESM-first generator, explicit output,
   driver adapter, and `prisma.config.ts` environment loading.
10. Existing Cloudflare Pages sites may remain on Pages. Every new web front-end
    deploys to Workers Static Assets, the mandatory #1 default; migrate only through a parallel preview and
    tested rollback.

Do not combine all application migrations into an unreviewed dependency bump.
Land runtime/config prerequisites first, then tools, then optional capability changes.

## From Create React App (CRA) → Vite

1. Remove `react-scripts`: `pnpm remove react-scripts`
2. Install Vite: `pnpm add -D vite@^8.4.2 @vitejs/plugin-react`
3. Create `vite.config.ts` (see [templates/vite.config.md](../templates/vite.config.md))
4. Move `public/index.html` → `index.html` (root)
5. Add `<script type="module" src="/src/main.tsx"></script>` to `index.html`
6. Update `package.json` scripts:
   ```json
   {
     "dev": "vite",
     "typecheck": "tsc -b",
     "lint": "oxlint --deny-warnings",
     "build": "vite build",
     "preview": "vite preview"
   }
   ```
7. Remove CRA-specific env vars (`REACT_APP_` → `VITE_`)

## From webpack / Rspack / Parcel → Vite

1. Scaffold a reference app with `pnpm create vite@9.4.0 ref --template react-ts --no-interactive`
   and compare `vite.config.ts` and `index.html`.
2. Remove the old bundler, its CLI, dev server, and loaders/plugins.
3. Move the HTML entry to the root `index.html` with a module script tag.
4. Replace loaders with Vite-native handling (CSS, assets, JSON, Wasm) and
   plugins (`@vitejs/plugin-react`, `@tailwindcss/vite`).
5. Rename `process.env.*` client variables to `import.meta.env.VITE_*`.
6. Replace aliases with `resolve.tsconfigPaths: true` or subpath imports.
7. Run typecheck, lint, Vitest, `vite build`, and E2E before removing the old
   pipeline.

## From Next.js → Vite

Most projects should stay. Read [Next.js: Stay or Leave](nextjs.md) first: it says when leaving can make sense, and how to do it in a small and in
a large application.

## From Jest → Vitest

1. Remove Jest: `pnpm remove jest @types/jest ts-jest`
2. Install Vitest: `pnpm add -D vitest`
3. Create `vitest.config.ts` (see [templates/vitest.config.md](../templates/vitest.config.md))
4. Update test files: replace `jest.fn()` → `vi.fn()`, `jest.mock()` → `vi.mock()`
5. Most `expect` matchers work identically
6. Update `package.json`: `"test:unit": "vitest run"`

## From Redux → Zustand + TanStack Query

1. Identify state types: server state vs client state
2. **Server state** (API data) → migrate to TanStack Query
3. **Client state** (UI, preferences) → migrate to Zustand
4. Migrate one slice at a time
5. Remove Redux after full migration

## From styled-components / Emotion → Tailwind CSS

1. Install Tailwind: `pnpm add -D tailwindcss @tailwindcss/vite`
2. Install utilities: `pnpm add clsx tailwind-merge`
3. Create cn() helper (see [templates/cn-utility.md](../templates/cn-utility.md))
4. Migrate components one by one:
   - Replace `styled.div` → JSX with `className={cn(...)}`
   - Replace theme tokens → Tailwind utility classes
5. Remove styled-components/Emotion after full migration

## From Moment.js → date-fns

1. Install: `pnpm add date-fns`
2. Replace imports:
   - `moment()` → `new Date()`
   - `moment().format('YYYY-MM-DD')` → `format(new Date(), 'yyyy-MM-dd')`
   - `moment().add(7, 'days')` → `addDays(new Date(), 7)`
3. For timezones: `pnpm add @date-fns/tz` and use `TZDate`
4. Remove Moment: `pnpm remove moment`

## From chrono → jiff (Rust)

1. Install: `cargo add jiff@1 --features serde`
2. Replace the types:
   - `DateTime<Utc>` → `Timestamp`
   - `DateTime<Tz>` → `Zoned`
   - `NaiveDate` and `NaiveDateTime` → `civil::Date` and `civil::DateTime`
   - `Utc::now()` → `Timestamp::now()`
3. In sqlx, turn off the `chrono` feature and use the types of `jiff-sqlx`
4. Remove chrono with `cargo remove chrono`, and check what still brings it with `cargo tree --invert chrono`

A library that has chrono in its public types needs a waiver, with an owner and a date.

## From Formik → React Hook Form + Zod

1. Install: `pnpm add react-hook-form zod @hookform/resolvers`
2. Replace Formik components:
   - `<Formik>` → `useForm()`
   - `<Field>` → `register()`
   - `validationSchema` (Yup) → `resolver: zodResolver(schema)`
3. Migrate one form at a time
4. Remove Formik: `pnpm remove formik yup`

## From Cypress → Playwright

1. Preserve the stable Cypress suite while creating `playwright.config.ts` from
   [the template](../templates/playwright.config.md)
2. Migrate the smallest critical journey first and run it against the production build
3. Replace implementation selectors with role, label, and visible-name locators
4. Add Chromium, Firefox, and WebKit according to the documented browser target
5. Add axe checks and retain traces on first CI retry
6. Remove Cypress only after equivalent critical coverage passes reliably

## From Ad Hoc fetch/Axios Calls → Typed API Boundary

1. Inventory base URLs, headers, timeouts, retries, errors, and response assumptions
2. Create `src/shared/api/request.ts` from
   [templates/api-client.md](../templates/api-client.md)
3. Add Zod schemas at each external response boundary
4. Move caching, invalidation, and mutation lifecycle to TanStack Query
5. Add MSW scenarios for success, latency, cancellation, authorization, rate limit,
   server failure, and malformed payloads
6. Migrate one feature at a time; remove the old client only when no call sites remain

## From Raw import.meta.env → Typed Environment Contract

1. Inventory every environment variable and classify public versus server-only
2. Remove secrets from all `VITE_*` variables and rotate any previously exposed value
3. Create `src/config/env.ts` from
   [templates/env-contract.md](../templates/env-contract.md)
4. Replace feature-level `import.meta.env` reads with the typed `env` export
5. Add safe names/examples to `.env.example` and validate each deployment environment

## From Pre-Commit-Only Checks → Production CI

1. Keep Husky for local speed and add the
   [GitHub Actions CI baseline](../templates/github-actions-ci.md)
2. Make clean frozen install, typecheck, lint, unit/integration, and production build required
3. Add critical Playwright/accessibility journeys for deployed UI
4. Define route performance budgets and dependency review
5. Protect the default branch and preserve failure reports/traces
6. Add preview smoke, immutable release identity, rollout, and rollback before launch

## From “Modern Browsers” → Explicit Support Contract

1. Use Baseline Widely Available as the initial platform policy
2. Compare it with product analytics, contracts, WebViews, and assistive-technology needs
3. Document actual browser families/versions and the Playwright/runtime matrix
4. Add feature detection, progressive enhancement, fallbacks, and tests for exceptions
5. Review the policy on a scheduled cadence and before removing support

## Migration Strategy

1. **One thing at a time** — migrate one technology per sprint
2. **Tests first** — ensure tests exist before migrating
3. **Feature by feature** — migrate feature modules individually
4. **Kill the old** — remove old dependencies after migration complete
