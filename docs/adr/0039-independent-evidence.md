---
title: "ADR-065: A Protection Needs Evidence From Outside of Itself"
version: "4.15.0"
updated: "2026-12-31"
tier: 3
---

# ADR-065: A Protection Needs Evidence From Outside of Itself

- **Status:** Accepted (`2026-12-31`)
- **Decided by:** the owner, on `2026-12-31`: "Sim!", and "sim, pode incluir a frase, abrir o PR e fazer o merge" about point 5, after proposals with
  the points below, which came from an outside reading by a model of another company. A review made the words exact. Written by Claude Code with Claude Opus 5.6
- **Updated by:** [ADR-066](0040-review-exemptions.md). The last sentence of point 4 entered after the review and without a decision of the owner, and is
  not valid
- **Related:** [ADR-052](0026-contribution-levels.md), [ADR-064](0038-trust-before-code.md)

## Context

Release 4.14.0 had a command that could replace a file of the person (#104 corrected it). The page, the generator, the rule, and the test of the rule had the same
wrong assumption: that `mktemp` always gives a folder. They agreed with each other, so everything was green. An outside reader made `mktemp` fail, and
found it. The report is not public.

Two more things came up in the work on #104, and no commit shows them:

- The first form of the new test could write in the home folder of the person who runs it. A reviewer found it before the pull request.
- An older test, `command-in-azure` in `scripts/test-conformance.mjs`, also passes when the protection that it is there to prove is removed. Its correction comes
  in another pull request.

## Decision

Six short rules enter [CONTRIBUTING](../../.github/CONTRIBUTING.md), and no other page repeats the text:

1. **Something would show it if this change were wrong.** The author names it. A test looks at the effect, and not only at a text that the same change wrote.
2. **A step can fail, or give an empty answer where it needs one.** No step that depends on it starts, and nothing that the person had is lost.
3. **A new test fails because of the defect,** and a similar case that is correct still passes.
4. **A review is of one commit.** A later change in the behaviour, a permission, or a text that an agent obeys needs another read, only of that part. A fix that
   does exactly what the report asked needs a test, and not another read.
5. **Trust in a pull request is for the commits that a person read.** [ADR-064](0038-trust-before-code.md) does not change. This is how a person gives that
   trust in this repository. Dependabot has its own rule.
6. **New text is in English.** It was the practice, with one page of research as the exception, and no page said it. A quote stays as it was said.

## Alternatives

- **A page with all the principles.** The outside reader wrote one with ten sections. Few people would read it, and the checklist is answered in each pull
  request of level 3 or 4.
- **The same text in AGENTS.md, the manifesto, and the skill.** They already lead to CONTRIBUTING.
- **A report with seventeen sections for each change.** The form already asks for the level, the evidence, the checklist, and what was not verified.

## Consequences

- A pull request of level 3 or 4 answers two more lines. One that is open today gets the new lines when its base has them.
- A change after a review can need one more session. The rule keeps that session small.
- The rules ask for a thought. CI accepts a tick, so the reviewer looks for the words.

## What would change this

- The same kind of mistake comes back with the lines answered. Then the checklist is not enough, and the check must read the change.

## Versioning

**None.** It is about the work on this repository.
