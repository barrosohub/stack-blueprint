---
title: "ADR-056: Say What We Only Watch"
version: "4.6.0"
updated: "2026-12-26"
tier: 3
---

# ADR-056: Say What We Only Watch

- **Status:** Accepted (`2026-12-26`)
- **Related:** `watching` in [stack.yaml](../../stack.yaml), [Choose a database](../../stack/databases.md),
  [ADR-048](0022-choose-a-database.md), [ADR-050](0024-manifesto.md)

## Context

We looked at SurrealDB, FalkorDB, and Semantica, and do not recommend them today. Only a table in the backlog said so. An
agent that reads `stack.yaml` or its guide did not know that we had looked, or why it must not propose them.

A similar entry, `state.tanstack_store`, has the status `under-evaluation` next to an install command. An agent can read
that as an invitation.

## Decision

1. **`stack.yaml` has a section `watching`.** Each entry says what the technology is for, what stops it, what would promote
   it, and what to use instead. The schema refuses `install`, `min`, and `current` there.
2. **Agents do not propose or install what is in it.** When the user asks for one, they show its blockers first and record
   the decision. The guides name the three.
3. **The checker only warns.** A project may have a good reason, and a recorded decision silences the warning.
4. **`pnpm check` keeps them out** of every other part of `stack.yaml`, the contract, the profiles, the templates, and the
   install commands of every page. A page may still compare them with something.
5. **A weekly check compares** the version, the license, and the range of Python with the registries, and writes what
   changed in the issue of the weekly run. A registry that gives no answer closes no issue. A new version promotes nothing.
   Only `promote_when` does, with a test.

The owner of the project asked for it on `2026-12-26`: the three stay registered, with their limits, and without being a
suggestion.

## Evidence

Read on `2026-12-26` in the registries, the repositories, and the licenses:

| Technology    | What we confirmed                                                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SurrealDB** | The license of 4.0 allows production, but not a database service for others. The crate `4.1.5` brings chrono                                                            |
| **FalkorDB**  | The server `6.4.0` has the SSPL or the AGPL, at your choice. The clients have the MIT license                                                                           |
| **Semantica** | `0.8.0` asks for Python `>=3.11.5,<3.14`. In a test of the owner, a stopped process lost the decisions that were only in its default graph. We did not repeat that test |

They publish their security advisories, which is a good sign: 106 for SurrealDB and 14 for Semantica on that day. We did not
read them all.

**Conflict of interest:** the owner of this repository contributed two corrections to Semantica, `#2402` and `#2403` in its
changelog.

## Cost

$0. The tables that we recommend instead live in the database that the project already has.

## How to leave

Delete the entry, its row in the backlog, and its cases in `scripts/test-watching.mjs` and `scripts/test-conformance.mjs`.
The decision of a project about it has no effect any more.

## What would change this decision

The `promote_when` of each entry. A second one: the list gets long, and nobody reads the weekly issue.

## Alternatives

- **Only the backlog:** what we had. Agents do not read it.
- **`banned`:** it fails a project, and nothing is wrong with one that chose them with open eyes.
- **An entry with `install` and a status:** an agent copies the command.
- **A new issue for each release:** SurrealDB alone publishes several patches in a month. The check ignores patches, and one
  issue has everything.

## Versioning

**MINOR.** The checker shows a new warning, and no project starts to fail.
