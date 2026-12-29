---
title: "I Installed a Malicious Package"
version: "4.9.0"
updated: "2026-12-28"
tier: 2
---

# I Installed a Malicious Package

Follow the steps in this order. Fill in [the table of keys](#the-keys-of-this-project) before you need it, and keep it
where you can open it without your computer.

**Do not revoke a key first.** In 2026, a malicious package watched the GitHub token that it stole, and
[deleted the home folder of the user](https://infinum.com/blog/how-we-responded-to-mini-shai-hulud/) when the token was
revoked. Take the computer off the network, and only then revoke.

## 1. Isolate the computer

1. Turn off the network of the computer. Do not turn the computer off, and do not delete anything: you may need to know
   what ran.
2. Stop the deploys, and the workflows that publish. Cancel the ones that are running.
3. Tell the people who work on the project not to install anything, and not to pull.

A job in CI is also a computer. When the package was installed there, the attacker may have every secret that the job
could read.

## 2. Find out what happened

Use another computer, and a new clone. Do not install the packages of the project in it.

| Question                       | Where to look                                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Which versions are malicious?  | The [GitHub advisory](https://github.com/advisories), or [OSV](https://osv.dev)                                        |
| When did it enter the project? | `git log -S 'name@1.2.3' -- pnpm-lock.yaml`, with the format of your lockfile                                          |
| Who brought it?                | `pnpm why -r name`, `cargo tree --locked -i name`, `uv tree --frozen --invert --package name`, or `go mod why -m name` |
| Which jobs installed it?       | `gh run list --created '>=2026-05-11'`, from the day when the version came out                                         |

The commands of the third line read the lockfile, and install nothing in the project.

**Did its code run?** In npm, it can run during the installation. pnpm blocks these scripts unless `allowBuilds` names the
package, but its code still runs when you start the project, its tests, or its build. In Rust, `build.rs` and macros run
during the build. When you are not sure, say yes.

If its code did not run, remove the version (step 4), and stop there.

## 3. Replace the keys

Do this **from another computer**. Replace every key that the infected one could read, also in environment variables,
`~/.ssh`, `~/.npmrc`, the GitHub CLI, and the browser.

1. First, the keys that publish packages, push code, or deploy.
2. Then the ones that open data: the database, files, and backups.
3. Then the rest.

Revoke the old key. A new key next to an old one that still works solves nothing.

## 4. Remove the package

1. Go back to the last good version in the manifest, and generate the lockfile again. Read its diff.
2. Delete the caches: `gh cache delete --all` in CI. A cache can bring the package back.
3. Install the infected computer again, from zero, when the code ran. Nobody can prove that it is clean.

## 5. Look for what the attacker left

- In the repository: commits, branches, tags, and workflows that nobody recognizes. Look also in `package.json`,
  `.vscode/`, and `.claude/`, because they can run commands.
- In GitHub: new deploy keys, webhooks, apps, and tokens. Read
  [your security log](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/reviewing-your-security-log).
- In what you published since that day: packages, images, and deploys. When you did not make a version, tell its users.
- In the host and the database: new users, and access from an unknown place.

## 6. Write it down

Write what happened, when, which keys you replaced, and what you changed so that it does not happen again. When personal
data may have leaked, ask a lawyer about the time limit to report it.

## The keys of this project

Copy this table to the private notes of the project. Write where each key is, and **never the key**.

| Key                          | What it opens | Where to replace it                                                                     | Who can do it | Replaced on |
| ---------------------------- | ------------- | --------------------------------------------------------------------------------------- | ------------- | ----------- |
| GitHub tokens and SSH keys   |               | GitHub → Settings → Developer settings, and SSH keys                                    |               |             |
| Secrets of GitHub Actions    |               | The repository → Settings → Secrets and variables                                       |               |             |
| npm, crates.io, or PyPI      |               | The site of the registry. [In npm](https://docs.npmjs.com/revoking-access-tokens)       |               |             |
| Cloudflare API token         |               | [Roll the token](https://developers.cloudflare.com/fundamentals/api/how-to/roll-token/) |               |             |
| Secrets of the Worker        |               | `wrangler secret put`, after you replace each one at its provider                       |               |             |
| SSH key of your own server   |               | `~/.ssh/authorized_keys` on the server                                                  |               |             |
| Password of the database     |               | `alter role`, and the secret store of the host                                          |               |             |
| Secret that signs sessions   |               | The secret store of the host. Everybody logs in again                                   |               |             |
| Client secrets of the login  |               | The console of each provider, such as Google                                            |               |             |
| Email, payments, and AI APIs |               | The console of each provider                                                            |               |             |
| Keys of the backups          |               |                                                                                         |               |             |
|                              |               |                                                                                         |               |             |

## Before it happens

- [Wait before a new version](../stack/security.md#wait-before-a-new-version). A malicious one is usually found in hours or days.
- Give each key the smallest permission and a date to end.
- Publish and deploy from CI with a short token (OIDC), and not from your computer.
