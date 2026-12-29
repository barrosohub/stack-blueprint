---
title: "I Installed a Malicious Package"
version: "4.10.0"
updated: "2026-12-29"
tier: 2
---

# I Installed a Malicious Package

Follow the steps in this order. You can do the first two with a phone. Fill in
[the table of keys](#the-keys-of-this-project) before you need it, and keep it where you can open it without your computer.

**Take the computer off the network before you revoke a key.** In 2026, some malicious packages watched the token that they
stole. When it stopped working, they ran a command of the attacker, and one of them was made to
[delete the home folder](https://infinum.com/blog/how-we-responded-to-mini-shai-hulud/). Without a network,
[this does not happen](https://isc.sans.edu/diary/33218).

If you are sure that no computer and no CI job installed the package, go to [step 4](#4-clean-the-project).

**With only one computer,** do the first two steps with a phone. Then save the proof, as step 3 begins, do step 6, and come
back to step 3. Make the installation disk on a borrowed computer.

## 1. Isolate

1. Turn off the Wi-Fi and take out the cable of each computer that installed it. Do not turn the computer off, and do not
   delete anything: it has the proof of what happened.
2. **Never connect that computer again** before you install it from zero, in step 6.
3. In GitHub, cancel the jobs that are running, and turn off Actions for the repository in Settings → Actions → General. Stop
   the automatic deploys of the host too.
4. Tell the people on the project not to install, pull, or open it.

A job in CI is also a computer. When a runner of GitHub installed the package, it disappears after the job, so there is
nothing to isolate: revoke every secret that the job could read. A runner of your own is like your computer.

## 2. Close the doors

Use a phone, or a computer that never had the package.

1. **End the sessions** of GitHub, email, the package registry, and the host. Change these passwords, and create new recovery
   codes. A stolen session can create new keys after you replace the old ones.
2. **Revoke the keys that publish, push code, or deploy.** Do not create the new ones yet: the repository may still have a
   workflow of the attacker.
3. **Look at what production runs.** When it may have the package, go back to a deploy from before the day when the bad version
   came out, or take the service down. Otherwise, the package also reads the new keys.
4. **Then the keys that open data:** the database, files, and backups. For a key that production uses, create the new one, put it
   in the host by hand, revoke the old one, and check that the old one fails. The web console of the host can do this without
   your SSH key.
5. **Then the rest:** everything that was in environment variables, `.env` files, `~/.ssh`, `~/.npmrc`, or the browser.

## 3. Find out what happened

**Save the proof in the first 24 hours,** because some of these packages delete their own files after that. Still without a
network, copy to a disk the files of the package, the history of the terminal, and the programs that start alone. Do not open
any of them.

Make a new clone on a clean computer. **Do not open it in an editor or with an agent, and do not install it.** Files in
`.vscode/` and `.claude/` can run commands when the folder opens.

| Question                       | Where to look                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| Which versions are malicious?  | The [GitHub Advisory Database](https://github.com/advisories), or [OSV](https://osv.dev)    |
| When did it enter the project? | `git log --all --oneline -S'name@1.2.3' -- pnpm-lock.yaml`                                  |
| Which jobs installed it?       | `gh run list --limit 1000 --created '>=2026-05-11'`, from the day when the version came out |

In `Cargo.lock`, `uv.lock`, and `package-lock.json`, the version is not on the line of the name. Search for `-S'"1.2.3"'`, and
read the change with `git show`.

**Did its code run?** In npm, it can run during the installation. pnpm blocks these scripts unless `allowBuilds` names the
package, but its code still runs when you start the project, its tests, or its build. In Rust, `build.rs` and macros run
during the build. When you are not sure, say yes.

## 4. Clean the project

1. **Read what can run a command,** and compare it with the last version that you trust: `.github/`, `.vscode/`, `.claude/`,
   `.cursor/`, `.husky/`, `.cargo/`, `.pnpmfile.*`, `pnpm-workspace.yaml`, and the scripts of `package.json`.
2. **Look for what nobody recognizes in GitHub:** commits, branches, tags, deploy keys, webhooks, apps, and runners. Read
   [your security log](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/reviewing-your-security-log),
   and the audit log of the organization.
3. **Bring back the manifest and the lockfile together** from the last good commit, also when another package brought the bad one.
   When you need a new lockfile, `pnpm install --lockfile-only` installs nothing. Read its diff. To see who brings the package,
   use `pnpm why -r name`, `cargo tree --locked --target all -i name`, or
   `uv tree --frozen --universal --invert --package name`.
4. **Clean or delete each branch** that step 3 found. An open pull request runs again when Actions is back.
5. **Delete the caches,** because a cache can bring the package back: `gh cache delete --all`, the Docker layers, and the
   caches of pnpm, npm, Cargo, and uv in each computer and in each runner of your own.

## 5. Create the new keys

1. Create each key that you revoked, with the smallest permission and a date to end.
2. Put them in the secret store, and turn GitHub Actions on again.
3. Run the CI, and deploy from it.

## 6. Install the computer again

When its code ran, install the system from zero. Nobody can prove that the computer is clean. Before that, still without a
network, copy your own files to a disk. Do not copy programs, projects, or configuration files: clone the projects again. Save
work that you did not push as a patch, and read it before you apply it.

## 7. Tell people, and write it down

- Look at what was published since that day: packages, images, and deploys. When you did not make a version, tell its users.
- Look in the host and in the database for new users, and for access from an unknown place.
- Write what happened, when, which keys you replaced, and what you changed so that it does not happen again.
- When personal data may have leaked, ask a lawyer about the time limit to report it.

## The keys of this project

Copy this table to the private notes of the project. Write where each key is, and **never the key**.

| Key                            | What it opens | Where to replace it                                                                                                                                         | Who can do it | Replaced on |
| ------------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------- |
| Sessions of GitHub             |               | [Settings → Sessions](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/viewing-and-managing-your-sessions)                    |               |             |
| Sessions of email and the host |               | The security page of each account                                                                                                                           |               |             |
| GitHub CLI, and other apps     |               | [Settings → Applications → Authorized OAuth Apps](https://docs.github.com/en/apps/oauth-apps/using-oauth-apps/reviewing-your-authorized-applications-oauth) |               |             |
| GitHub tokens                  |               | Settings → Developer settings                                                                                                                               |               |             |
| SSH keys of GitHub             |               | Settings → SSH and GPG keys, and the deploy keys of the repository                                                                                          |               |             |
| Secrets of GitHub Actions      |               | The repository → Settings → Secrets and variables                                                                                                           |               |             |
| npm, crates.io, or PyPI        |               | The site of the registry. [In npm](https://docs.npmjs.com/revoking-access-tokens)                                                                           |               |             |
| Cloudflare API token           |               | [Roll the token](https://developers.cloudflare.com/fundamentals/api/how-to/roll-token/). The old one stops at once                                          |               |             |
| Secrets of the Worker          |               | `wrangler secret put`, after you replace each one at its provider                                                                                           |               |             |
| SSH key of your own server     |               | `~/.ssh/authorized_keys` on the server                                                                                                                      |               |             |
| Password of the database       |               | `alter role`, and the secret store of the host                                                                                                              |               |             |
| Secret that signs sessions     |               | The secret store of the host. Everybody logs in again                                                                                                       |               |             |
| Client secrets of the login    |               | The console of each provider, such as Google                                                                                                                |               |             |
| Email, payments, and AI APIs   |               | The console of each provider                                                                                                                                |               |             |
| Keys of the backups            |               |                                                                                                                                                             |               |             |
|                                |               |                                                                                                                                                             |               |             |

## Before it happens

- [Wait before a new version](../stack/security.md#wait-before-a-new-version). A malicious one is usually found in hours or days.
- Give each key the smallest permission and a date to end.
- Publish and deploy from CI with a short token (OIDC), and not from your computer.
