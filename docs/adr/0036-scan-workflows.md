---
title: "ADR-062: Scan the Workflows with zizmor"
version: "4.10.0"
updated: "2026-12-29"
tier: 3
---

# ADR-062: Scan the Workflows with zizmor

- **Status:** Accepted (`2026-12-28`)
- **Decided by:** the owner, on `2026-12-28`: "Ponha o zizmor no CI, com versão fixa, e em stack/security.md como
  recomendado". Written by Claude Code with Claude Opus 5.6
- **Related:** [ADR-041](0015-secret-scanning.md), [ADR-045](0019-scan-agent-skills-and-code.md)

## Context

- The blueprint asked for pinned actions and minimum permissions, and had no general rule about the other ways to attack a
  workflow. One template warned about `pull_request_target`, and no page mentioned shared caches.
- On 2026-05-11, an attacker combined these two, and
  [published 84 malicious versions of TanStack packages](https://tanstack.com/blog/npm-supply-chain-compromise-postmortem).
- People copy our workflows, and nothing checked them.

## Decision

1. **zizmor is recommended** for a project with GitHub Actions. It is not required, and the checker does not look for it.
2. **This repository runs it in CI,** on its own workflows and on the ones that its pages show. A finding of medium or
   high severity fails.
3. **The official image, pinned by digest, without network.** A new vulnerability cannot make a pull request fail that
   did not change a workflow, and nothing leaves the machine.
4. **The security page has the two rules of that attack,** because a tool finds only a part of these mistakes.

## What we saw

zizmor `1.33.1` on 2026-12-28, before this change:

| Where              | High | Medium | Findings                                               |
| ------------------ | ---- | ------ | ------------------------------------------------------ |
| This repository    | 0    | 14     | 12 checkouts that keep the token, 2 Dependabot entries |
| Our template pages | 0    | 19     | 13 checkouts that keep the token, 6 Dependabot entries |

None of our files had the two mistakes of the attack. Two of the 13 checkouts were in a part of a workflow, which zizmor
ignores, so our script completes these parts first.

We put these mistakes back, one at a time, and `pnpm check:workflows` failed each time: a checkout without the setting in
our workflow, in a template, and in a part of a workflow; a Dependabot entry without `cooldown`; and `pull_request_target`
in a template.

It does not find everything. A workflow that publishes on a push to `main` with a shared cache, as TanStack had, gave no
finding. The same workflow with the trigger `release` gave one of high severity.

## Alternatives

- **CodeQL for GitHub Actions:** free only on public repositories, and it does not read our pages.
- **OpenSSF Scorecard:** gives a grade to the whole project, and most of it is not about workflows.
- **actionlint:** its main purpose is to find errors, such as a wrong type, and not insecure settings.
- **The lockfile of GitHub Actions:** solves another problem. None of our 8 actions uses another action, so it would add
  little today. It stays [under evaluation](../../backlog/under-evaluation.md), and we look at it again by 2027-03-31.

## Consequences

- **MINOR.** No project stops conforming.
- Two findings of low severity stay: a workflow that calls another one with `./`, and one global npm install with an exact
  version in the [security review workflow](../../templates/security-review-ci.md).
- Nobody updates the digest of the image automatically. The same is true for Betterleaks.

## What would change this

- zizmor stops receiving releases, or GitHub offers the same check on private repositories without a cost.
