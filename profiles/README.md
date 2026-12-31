# Project Profiles

Profiles turn the blueprint into an explicit, composable contract. There are three
kinds, declared in `activation.mode`:

- `always`: `core`, the language-neutral rules every project inherits.
- `stack`: the technology baseline. Every project must resolve to at least one:
  `frontend`, `rust`, `go`, or `python`.
- `capability-gated`: optional. Select one only when repository evidence or product
  requirements activate the capability.

Every UI profile already extends `frontend`, `rust-api` extends `rust`, `go-api` extends `go`,
and `python-api` extends `python`.
`production-service` extends none of them, because
it is language-neutral, so it cannot be selected alone.

| Profile                 | Activate when                                                              |
| ----------------------- | -------------------------------------------------------------------------- |
| `core`                  | Always                                                                     |
| `frontend`              | React code, or TypeScript with no UI, when no UI profile below applies     |
| `rust`                  | A Rust command-line tool, MCP server, or library is built                  |
| `rust-api`              | A Rust project serves an HTTP API                                          |
| `go`                    | A Go command-line tool, operator, or library is built                      |
| `go-api`                | A Go project serves an HTTP API                                            |
| `python`                | A model, a data pipeline, a tool, or a library is built in Python          |
| `python-api`            | A Python project serves an HTTP API                                        |
| `browser-app`           | An interactive UI runs in browsers                                         |
| `networked-app`         | The frontend consumes remote data                                          |
| `production-service`    | Real users or business operations depend on a deployment                   |
| `component-platform`    | The repository owns reusable components or a design system                 |
| `design-system`         | The product activates an explicit root `DESIGN.md` visual contract         |
| `cloudflare-worker-app` | A React app deploys static assets or an edge runtime to Cloudflare Workers |
| `electron-app`          | Desktop/native Electron capabilities are required                          |
| `tauri-app`             | Desktop/mobile Tauri capabilities with a Rust backend are required         |
| `pwa`                   | Installability, offline behavior, or service workers are required          |

Requirements marked `"scope": "workspace"` (lockfile) or `"repository"` (runbooks) may also be
satisfied from the root of the monorepo or of the repository that contains the project. With `"pipeline"`, only a file in the
root of the repository counts, and a workflow must run for a pull request. A package marked `"exact": true` needs one version, and not a
range, and one marked `"development": true` must be in `devDependencies`. Scripts marked
`"run": true` are the ones `--run` executes; never mark a script that deploys,
publishes, or needs a browser or a device.

`none_of` leaves out paths that `any_of` also finds, such as `**/*_test.go`: a test proves nothing about the program.

`other_places` accepts a file in a folder that other files use too, only when the file also has one of its texts. For
example, `tests/` has unit tests, so a browser test there must import `@playwright/test`.

The profiles of Rust, Go, and Python use three more fields:

- `settings` reads one key of a TOML file. `Cargo.toml` is read for every crate, with
  workspace inheritance. `go.mod` is not TOML, and has only the key `go`, the Go version of each module. `pyproject.toml` is read for
  every project of a uv workspace.
- `"ecosystem": "cargo"` in `packages` checks crates. Their ranges come from
  `stack.yaml`, so the profile only names them.
- `commands` finds a command in CI, a task runner file, or `scripts/`, and `--run`
  executes it.

When a requirement is renamed, its previous ID stays in `former_ids`, so waivers that
consumers already recorded keep working.

Each profile is validated by
[`schemas/profile.schema.json`](../schemas/profile.schema.json). A consuming
repository records selected profiles in `blueprint.config.json` and may attach
owned, expiring waivers and permanent, owned decisions. Run the conformance checker described in
[`guides/agent-consumption.md`](../guides/agent-consumption.md) to produce a
machine-readable or Markdown report.
