---
title: "ADR-061: Apache 2.0, and Also MIT for What You Copy"
version: "4.9.0"
updated: "2026-12-28"
tier: 3
---

# ADR-061: Apache 2.0, and Also MIT for What You Copy

- **Status:** Accepted (`2026-12-28`). It starts with the version after 4.8.2
- **Decided by:** the owner, on `2026-12-28`: "prefiro adoção, pode trocar para Apache 2.0". Written by Claude Code with
  Claude Opus 5.6
- **Related:** [LICENSE](../../LICENSE), [NOTICE](../../NOTICE)

## Context

Versions up to 4.8.2 have the MIT License. It keeps the copyright line, and says nothing about patents, about the name of the
project, or about marking the files that somebody changed. The project wants to be easy to adopt, also in a company, and to
keep its credit.

## Decision

1. **The repository has the Apache License 2.0,** with the official text. Whoever distributes it keeps the license. A
   modified version also keeps the credit of the [NOTICE](../../NOTICE), and marks the files that changed.
2. **What people copy into their project is also under the MIT License, at their choice:** `templates/`,
   `blueprint.config.example.json`, and the code blocks. The [README](../../README.md#license) has the list. MIT asks only for
   its short notice.
3. **Versions up to 4.8.2 stay under MIT.** Nobody loses a right that they already have.
4. **Each generated guide and the installed skill carry the notice,** because people take them without the repository.
5. **A contribution has the license of the part that it changes.**
6. **This is a MINOR version,** because no conforming project has to change something.

## Alternatives

| License                | Why not                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| Only MIT, as until now | No words about patents, the name, or the files that somebody changed                                            |
| AGPL-3.0               | It keeps modified versions open, but many companies do not accept it, also in development tools                 |
| PolyForm Shield        | It forbids a product that competes. It is not open source, and a user cannot easily judge what "competes" means |
| FSL                    | Also forbids a product that competes, until each version becomes Apache-2.0 or MIT after two years              |
| A noncommercial one    | It forbids the use inside a company                                                                             |

## What the license does not do

- It does not stop a closed product, a sale, or a competitor. Each one keeps the license and the credit.
- It covers the text, and not the idea. Somebody can write the same idea again, with other words and other code.
- It gives no right to the name "Stack Blueprint" or to the logo, except to say where the work comes from (section 6).

## Consequences

- **A project that follows the blueprint keeps its own license.**
- **A copy of the skill inside another repository** keeps the `LICENSE` and the `NOTICE` that come with it.
- **The npm package shows `Apache-2.0`,** and that is right for every file in it.
- Material of other people keeps its license: the outlines of the font Inter in the logo, and `docs/agents/`, adapted from the
  skills of Matt Pocock.

## What would change this

- The two licenses confuse the people who use the templates.
