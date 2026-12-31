---
title: "Security & Supply Chain"
version: "4.15.0"
updated: "2026-12-31"
tier: 1
scope: "mandatory"
---

# Security & Supply Chain

> For the web interface and for the backend. Browser code is public code. Treat every client-delivered value as observable
> and every external response as untrusted.

## Environment Contract

- In the web interface, validate public configuration once in `src/config/env.ts` and export a typed object.
- Fail at startup/build when required configuration is absent or malformed.
- In Vite, every `VITE_*` value can be exposed in the client bundle. It MUST NOT
  contain secrets, private keys, service-role tokens, or privileged credentials.
- Keep server/edge configuration in a separate server-only module and validate it there. In Rust, that is
  `src/config.rs` in the [API template](../templates/rust-api.md).
- Keep server secrets in the secret store of the host: `wrangler secret put` on Cloudflare, or the
  environment of the service on your own server. Never put them in the image or in the repository.
- Never read ad hoc environment variables throughout features.
- Maintain `.env.example` with names and safe example values only.

Use [templates/env-contract.md](../templates/env-contract.md) as the baseline for `VITE_*` values.

## Dependency and Build Integrity

Every maintained production repository MUST:

1. Commit exactly one package-manager lockfile.
2. Install from the lockfile in CI: `pnpm install --frozen-lockfile`, `--locked` in each cargo
   command, or `UV_LOCKED=1` in a Python project.
3. Enable the dependency graph, Dependabot alerts and scheduled version updates.
4. Check the dependencies in pull requests. In Rust, run `cargo deny check`. In Go, run govulncheck. In Python, run pip-audit. In npm, run Dependency Review,
   which needs a public repository or
   [GitHub Code Security](https://docs.github.com/en/code-security/concepts/supply-chain-security/about-dependency-review),
   or `pnpm audit` when you have neither.
5. Enable CodeQL, which also covers Rust. On a private repository without GitHub Code Security, run
   [Semgrep](#code-scanning-without-codeql) instead.
6. Run [Betterleaks](https://github.com/betterleaks/betterleaks) in CI on the code and the whole history, and
   enable GitHub secret scanning and push protection where the plan supports them.
7. Pin GitHub Actions to verified full commit SHAs and grant minimum job permissions.
8. Review install scripts, newly added maintainers, transitive growth, licenses, and
   native binaries for high-impact dependencies.
9. Generate provenance/SBOM artifacts when publishing reusable packages or desktop binaries.

Start scheduled updates from
[templates/dependabot.yml.md](../templates/dependabot.yml.md).

Automated update pull requests MUST pass the same tests as human-authored changes.
Do not auto-merge major upgrades or security-sensitive runtime packages without review.

### Wait Before a New Version

**Recommended:** wait 7 days before you install a new version. A malicious one is usually found and removed in hours or
days. The same wait is in the [Dependabot template](../templates/dependabot.yml.md).

| Tool          | Without a setting                                                                                    | To wait 7 days                                                                                                                                                      | To let one urgent fix pass                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| pnpm 11 or 12 | [1 day](https://pnpm.io/settings/dependency-resolution#minimumreleaseage), but see below             | `minimumReleaseAge: 10080` in `pnpm-workspace.yaml`                                                                                                                 | `name@1.2.3` in the list `minimumReleaseAgeExclude`                               |
| npm 11.17     | No wait                                                                                              | [`min-release-age=7`](https://docs.npmjs.com/cli/v11/using-npm/config#min-release-age) in `.npmrc`                                                                  | `min-release-age-exclude[]=name`                                                  |
| Cargo 1.100   | No wait                                                                                              | [`global-min-publish-age = "7 days"`](https://doc.rust-lang.org/cargo/reference/config.html#registryglobal-min-publish-age) in `[registry]` of `.cargo/config.toml` | `CARGO_RESOLVER_INCOMPATIBLE_PUBLISH_AGE=allow cargo update name --precise 1.2.3` |
| uv            | No wait                                                                                              | [`exclude-newer = "7 days"`](https://docs.astral.sh/uv/reference/settings/#exclude-newer) in `[tool.uv]`                                                            | `exclude-newer-package = { name = false }`                                        |
| Go            | No setting. Go [never takes a newer version alone](https://go.dev/ref/mod#minimal-version-selection) | Look at the date of the version before `go get`                                                                                                                     | `go get name@v1.2.3`                                                              |

Read on 2026-12-28, and tested on that day with pnpm 12.29.0, npm 11.19.1, Cargo 1.100.0, and uv 0.13.6.

- **Write the setting of pnpm, also when 1 day is enough.** With only its default, pnpm installs a release of the same day
  when the command asks for that version, and adds the exception to `pnpm-workspace.yaml` alone. With the setting, it
  refuses in CI, and asks in a terminal. Answer no.
- **CI checks the age again.** `pnpm install --frozen-lockfile` fails when the lockfile has a version that is too new. The
  pull request of an urgent fix needs the exception too, whoever opens it.
- **Name also the packages that come with the fix.** In npm and uv, an exception for `oxlint` or `boto3` alone does not
  include `@oxlint/*` or `botocore`. npm wrote a lockfile without them, which only `npm ci` refuses, and uv
  kept the old version without an error.
- **In Cargo, the next `cargo update` goes back to the version with the vulnerability.** To prevent it, write the new version in
  `Cargo.toml`, also when another crate brings this one. In that week, `cargo update` without a name then fails. Update one
  crate at a time, with its name.
- **Write the reason and the date next to the exception,** with the identifier of the vulnerability. Remove it a week later.

If the bad version is already installed, follow [this guide](../guides/malicious-package.md).

### Packages That Nobody Published

A language model can invent the name of a package. In a [study of 2025](https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen)
with 16 models, at least 5.2% of the packages that commercial models named did not exist, and 21.7% with open models. An attacker can register one
of these names and wait. This is called slopsquatting.

**Ask before you install,** because the script of a malicious package can run during the install. An agent starts the command outside of the
repository, because `npx` [obeys its `.npmrc`](../guides/agent-consumption.md#check-a-project-that-you-do-not-trust), with the command in step 8 of
[the skill](../skills/apply-stack-blueprint/SKILL.md). This one is for a person:

```sh
npx --yes --allow-git=root github:barrosohub/stack-blueprint#v4.15.0 package npm zod react-hook-form
```

It asks `npm`, `crates`, `pypi`, or `go`, without a key and without a cost. The exit code is the answer:

| Code | What it means                                                                                                                                                                                                                          |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Each package exists, without a sign                                                                                                                                                                                                    |
| 1    | One does not exist, or its registry took it away: npm keeps the name empty, or PyPI put it in quarantine                                                                                                                               |
| 2    | No answer, or a wrong command. It proves nothing. Behind a company proxy, set `NODE_USE_ENV_PROXY=1`                                                                                                                                   |
| 3    | Read the last lines first. One has a sign: it is younger than 30 days, its author withdrew or deprecated it, PyPI archived it, it has no files, it names no source code, or we do not recommend it. Or only its Go module is confirmed |

- **A package that exists is not proved good.** The attack works because somebody registered the name. Read its page, and compare the name with the one in the
  official documentation of the tool.
- **Not every registry has every sign.** Only npm says if a package names its source code. The age of a Go module without a tag is unknown. For a package
  inside a Go module, the registry confirms only the module.
- **The names go to the public registry,** so do not ask about a private package. The command never reads your project.

### Which Vulnerability First

A security fix can pass the wait, and this order says when it is worth it. These limits are our goals, and not a law:

1. **It is already being exploited, and your service is on the internet:** fix it in 3 days. The
   [catalog of CISA](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) lists these vulnerabilities, and 3 days
   is also the limit that it gives to most of the recent ones.
2. **Your code can reach it:** fix it next. govulncheck answers this for Go. For the others, look for the function that the
   advisory names.
3. **The rest:** with the normal updates, and with the wait.

**No score does not mean low risk.** Since 2026-04-15, the American database NVD
[adds details only to some vulnerabilities](https://www.nist.gov/news-events/news/2026/04/nist-updates-nvd-operations-address-record-cve-growth).
Look also in the [GitHub Advisory Database](https://github.com/advisories) and in [OSV](https://osv.dev).

### Secrets in the Repository

The CI templates for [frontend](../templates/github-actions-ci.md), [Rust](../templates/rust-api.md#ci), [Go](../templates/go-api.md#ci), [Python](../templates/python-api.md#ci), and
[both](../templates/react-rust.md) have the Betterleaks job. Betterleaks is the
successor of Gitleaks, by the same author. A project that already runs Gitleaks can keep it.

To check before a push, run the same image in the project:

```sh
docker run --rm --network none --volume "$PWD:/repo:ro" ghcr.io/betterleaks/betterleaks:v2.0.3 git /repo --redact
```

When it finds a secret:

1. **Replace the secret at its provider first,** unless a [malicious package](../guides/malicious-package.md) took it: then
   isolate the computer first. Anyone with a copy of the repository may have the secret, and
   deleting it from the code does not remove it from the history.
2. Move the new value to the secret store of the host.
3. Only then, ignore the old value. Create `.betterleaksignore` with the SHA-256 of the value, and a
   comment that says why. Add `--ignore-file /repo/.betterleaksignore` to the job, because the file is
   not read by default.

A public test value, such as the password of the CI database, goes to the same file. To get the line
without leaving the value in the shell history, run
`docker run --rm -it ghcr.io/betterleaks/betterleaks:v2.0.3 fingerprint`.

- Keep `--redact`, so the report does not write the secret to the CI log.
- Keep `--network none`, and do not use `-v` or `-a`: they send the secret to its provider to test it.
- Do not raise `--confidence`. It hides real API keys and passwords.

### Code Scanning Without CodeQL

CodeQL is free on public repositories. A private one needs a GitHub Code Security license. Without it, run
[Semgrep Community Edition](https://github.com/semgrep/semgrep) in CI:

```sh
docker run --rm --volume "$PWD:/src:ro" semgrep/semgrep:1.190.0@sha256:7addb2e70ff1a67e571b3b5ace219c6148b3cb0ba533008a6e1cf5d6ef164402 semgrep scan --config p/default --metrics=off --error
```

- It downloads the rules from semgrep.dev and scans on your machine. `--metrics=off` sends no usage data.
- It looks at one file at a time. In [our test](../docs/adr/0019-scan-agent-skills-and-code.md#what-we-saw)
  it missed an SQL injection and a command injection, so it does not replace a
  [security review](../guides/security-review.md).

### GitHub Actions Workflows

A workflow runs code with a token of your repository, so treat it as production code.

- **Never run code from a fork in a workflow with `pull_request_target`.** Its jobs can read the secrets of the
  repository. Use `pull_request`. The same risk exists in `workflow_run` and `issue_comment`. [Since 2026-12-02](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/),
  GitHub blocks `pull_request_target`
  [by default](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target#default-policy-for-pull_request_target),
  but only in public repositories.
- **Never share a cache between pull requests and a release.** In the workflow that publishes or deploys, set
  [`cache-mode: none`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#cache-mode).
- **Give `persist-credentials: false` to each `actions/checkout`.** Without it, the token stays in a file that every
  later step can read. Keep the credential only in a job that pushes or fetches, and write the reason next to it.

On 2026-05-11, an attacker used the first two mistakes together, and
[published 84 malicious versions of 42 TanStack packages](https://tanstack.com/blog/npm-supply-chain-compromise-postmortem).
No npm token was stolen.

**Recommended:** [zizmor](https://docs.zizmor.sh/) finds many of these mistakes. Run it after
each change in a workflow, or in CI:

```sh
docker run --rm --network none --volume "$PWD:/repo:ro" ghcr.io/zizmorcore/zizmor:1.33.1@sha256:ecd3ffe6158de1322e05a044ed43749bee12b1dccb7e1a7859bc6ac4b2a1c516 --offline --strict-collection --min-severity medium /repo
```

- It does not see a shared cache in a workflow that publishes on a push to `main`, which is how the TanStack release ran.
  It also accepts `persist-credentials: true` without a reason. Check both by hand.
- `--strict-collection` fails when it cannot read a workflow. Without it, that file is skipped.
- `--offline` skips the checks that ask GitHub, such as whether an action has a known vulnerability.
- To accept a finding, write `# zizmor: ignore[name-of-the-rule]` and the reason on its line.
- It reads the workflow, and not the scripts that the workflow calls. A clean result is not proof.

### Third-Party Agent Skills

A skill is text and scripts that run with the permissions of your agent. Before you install one that you
did not write:

1. Download it into an empty folder, and scan it with
   [SkillSpector](https://github.com/NVIDIA/SkillSpector). It needs [uv](https://docs.astral.sh/uv/):

   ```sh
   uvx skillspector@2.14.0 scan ./the-skill --no-llm --fail-on-findings
   ```

2. Read `SKILL.md` and every script. A clean scan does not prove that a skill is safe.
3. Install one commit or tag that you read, not the newest version.

- Keep `--fail-on-findings`. Without it, a skill with a prompt injection and a script from the internet
  passed with exit code 0 in our test.
- `--no-llm` keeps the text of the skill away from a model provider.
- An alert can be wrong. Read it, and record the ones you accept with `--baseline`.

## Browser Security Baseline

- Escape by default and avoid DOM injection sinks such as `innerHTML`.
- Sanitize untrusted rich content with an allowlist; never rely on regex sanitization.
- Start Content Security Policy in report-only mode, remove violations, then enforce it.
- Avoid `unsafe-inline` and `unsafe-eval`; use nonces or hashes when inline code is unavoidable.
- Adopt Trusted Types for DOM XSS-sensitive applications when the declared browser
  matrix supports it, with progressive enhancement for older clients.
- Restrict frames, connections, workers, media, forms, and navigation to required origins.
- Validate `postMessage` origin and payload. Never use `*` for privileged messages.
- Set security headers at the hosting/runtime layer, not in React components.

Desktop targets add their own process, IPC, navigation, permission, and update rules.

## Credentials, Sessions, and Storage

- Prefer server-managed `HttpOnly`, `Secure`, appropriately `SameSite` cookies for web sessions.
- Never persist service credentials or privileged tokens in localStorage, IndexedDB,
  Zustand persistence, source code, build arguments, or telemetry.
- Treat browser storage as user-controlled and readable after XSS.
- Require CSRF protection where cookie-based authenticated mutations cross trust boundaries.
- For public forms and auth abuse protection, prefer **Cloudflare Turnstile** with mandatory server-side `siteverify` checks; never trust widget tokens client-side only.
- Gate private staging and preview environments (such as Worker Previews) with **Cloudflare Access** or equivalent perimeter authentication.
- Keep authorization on the trusted server; hiding UI is not authorization.

### Private Files and the Cache of Cloudflare

An answer without `Cache-Control` can reach another person. Cloudflare
[keeps it for 120 minutes](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/) when the address
ends in an extension of its list, such as `.csv`, `.pdf`, `.xlsx`, `.zip`, or `.jpg`. A cookie in the request is not one
of its exceptions, so `/api/me/export.csv` of one customer can go to the next one. Read on 2026-12-30.

- Send `Cache-Control: no-store` in every answer of an API, and let a public route set another value. The templates for
  [Rust](../templates/rust-api.md), [Go](../templates/go-api.md), and [Python](../templates/python-api.md) do it, with a
  test. In Python, the 500 of an unexpected error does not have it, and Cloudflare does not keep a 500.
- A Worker that forwards the request does not change this: its `fetch` reads the same cache.
- JSON and HTML are not on the list, but a Cache Rule such as "cache everything" adds them.
- A session or a permission that comes from a database through Hyperdrive has [another cache](managed-services.md#hyperdrive-cache).

## Access to Each Object

A login says who the person is. It does not say which rows they can read or change, and the ID in an address is easy to
change. This is the [first risk](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/) of
the OWASP list for APIs. In every route with data of a person:

1. **Put the person in the `where` of the query,** together with the ID, to read, list, change, and delete. A check after the
   query is easy to forget in the next route.
2. **Take the person from the session,** and never from the address, the body, or a header such as `X-User-Id`.
3. **Answer 404 and not 403,** with the same text as for an ID that does not exist. A 403 says that it exists.
4. **Test each route with two people.** The second one gets 404, and the data of the first one stays the same. Test also
   that the first one can change and delete it: a route that always answers 404 passes the other test.

The person is also part of an idempotency key, of the key of a cache, of the name of a file, and of a job. An ID that is hard
to guess does not replace the check, because people share addresses, and logs keep them. With
numbers in sequence, a new ID shows how many rows exist, so use a random UUID when that is private. When a team shares data,
put the team in the `where`, after you check in the same query or transaction that the person is in it.

The templates with Postgres have the code and these tests: [Rust](../templates/rust-postgres.md#data-of-each-person),
[Go](../templates/go-postgres.md#data-of-each-person), and [Python](../templates/python-postgres.md#data-of-each-person). The
[agents](agents.md) also refuse the conversation of another person.

## Connections to the Database

Outside the same machine, connect to Postgres with `sslmode=verify-full`, and make the program stop at startup without
it. The defaults do not protect you:

| `sslmode`     | sqlx (Rust)                                        | `pg` 8 (Node.js)                                 |
| ------------- | -------------------------------------------------- | ------------------------------------------------ |
| Not set       | Plain text, when the server offers no TLS          | Plain text, even when the server offers TLS      |
| `require`     | Encrypted, and accepts the certificate of anybody  | Checks the certificate, but version 9 changes it |
| `verify-full` | Encrypted, and checks the certificate and the host | The same                                         |

pgx (Go) behaves like sqlx. asyncpg (Python) also connects without TLS when the server offers none, and accepts any
certificate with `require`. The templates for [Rust](../templates/rust-postgres.md#the-address-of-the-database),
[Go](../templates/go-postgres.md#the-address-of-the-database),
[Python](../templates/python-postgres.md#the-address-of-the-database), and
[TypeScript](../templates/postgres-jobs.md#srcdatabasets) do this. A private network without TLS is an exception to
record: name the host, who can reach that network, and when to review it.

Check what the driver uses, and not only the name before the `/`. `host` and `hostaddr` after the `?` change the server,
and with two `sslmode`, sqlx and `pg` use the last one. The templates refuse an address that gets around the certificate
this way.

## Post-Quantum Key Exchange

Someone can record encrypted traffic today and open it when quantum computers are able to. The hybrid key
exchange `X25519MLKEM768` protects against that. It costs nothing, and most platforms already use it. It protects only a
connection that requires TLS and [checks the certificate](#connections-to-the-database): otherwise, someone in the
middle can answer in place of the server.

- Accept TLS 1.3 on every new public endpoint. The hybrid exchange does not exist in TLS 1.2. Cloudflare
  offers it to visitors [by default](https://developers.cloudflare.com/ssl/post-quantum-cryptography/pqc-cloudflare-products/).
- Offer it on outgoing connections too: database, login provider, queue, and storage.

  | Client  | What it needs                                                                         |
  | ------- | ------------------------------------------------------------------------------------- |
  | Rust    | rustls with `aws-lc-rs`, as in the [template](../templates/rust-postgres.md)          |
  | Go      | Nothing: it is on by default. Do not set `CurvePreferences`                           |
  | Node.js | OpenSSL 3.5 or later: check with `node -p process.versions.openssl`                   |
  | Python  | OpenSSL 3.5 or later: check with `python -c "import ssl; print(ssl.OPENSSL_VERSION)"` |

- Neon [already accepts it](https://neon.com/blog/post-quantum-tls-for-postgres). For your own Postgres, use
  version 18 or later, with OpenSSL 3.5 or later:

  ```ini
  ssl_groups = 'X25519MLKEM768:secp384r1:X25519:secp256r1'
  ssl_min_protocol_version = 'TLSv1.3'
  ```

- For your own web server, [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) uses it without a
  change in the server, on every plan.
- Cloudflare does not say whether Hyperdrive and `connect()` use it towards an external database, so do not
  promise it for those connections.
- Keep the classical exchange as a second option. Cloudflare's **Post-quantum hybrid** setting removes it,
  and then an origin without support answers with
  [error 525](https://developers.cloudflare.com/ssl/post-quantum-cryptography/pqc-to-origin/).
- Never write or combine cryptographic algorithms yourself.

Write "post-quantum key exchange", not "quantum-safe". Certificates and signed tokens are still classical, so
keep tokens short-lived and choose their key by identifier (`kid`), so that the algorithm can change.

## Telemetry and Privacy

- Define allowed event fields and prohibited PII before enabling telemetry.
- Scrub URLs, headers, request bodies, user text, and identifiers before export. Sentry sends some of them by default:
  the [example](observability.md#setup) turns that off, and says what remains.
- Session replay is opt-in, sampled, masked, and subject to product/legal approval.
- Honor consent and regional requirements before analytics or experimentation initialization.
- Document retention, access, sampling, data region, and deletion ownership.
- Never upload source maps publicly; send them to the provider during release and remove them
  from public artifacts when the deployment model requires it.

## Security Review Triggers

Require an explicit threat review when a change introduces authentication, payments,
untrusted HTML/Markdown, file upload/download, cross-origin messaging, browser extensions,
desktop IPC, native modules, cryptography, new third-party scripts, or privileged APIs.

Follow the [security review guide](../guides/security-review.md) for the review, the
[threat model](../templates/threat-model.md), and the optional
[review of each pull request](../templates/security-review-ci.md).

## Official References

- [Vite environment variables](https://vite.dev/guide/env-and-mode)
- [GitHub supply-chain security](https://docs.github.com/code-security/supply-chain-security/understanding-your-software-supply-chain/about-supply-chain-security)
- [Secure use of GitHub Actions](https://docs.github.com/en/actions/reference/security/secure-use)
- [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP)
- [Trusted Types](https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API)
- [Cloudflare Turnstile verification](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
