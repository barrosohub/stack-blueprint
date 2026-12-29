---
title: "ADR-063: The Stage of the Project Comes First"
version: "4.10.0"
updated: "2026-12-29"
tier: 3
---

# ADR-063: The Stage of the Project Comes First

- **Status:** Accepted (`2026-12-29`)
- **Decided by:** the owner, on `2026-12-29`: "temos que ter uma trava nos nossos manifestos sobre isso", and "sim, pode começar pela
  trava em branch local", after a proposal with the points below. Written by Claude Code with Claude Opus 5.6
- **Updates:** [ADR-030](0004-vite-first-native-speed-tooling.md), the exception of decision 2
- **Related:** [ADR-050](0024-manifesto.md), [ADR-044](0018-choose-a-stack.md), [the guide](../../guides/project-stage.md)

## Context

The README said "If your project already has a stack, keep it". Three things said something else:

- **A banned package accepted only a waiver with a date.** So a healthy product with Redux or webpack had two ways out: a
  migration that nobody asked for, or a new date each time.
- **Nothing asked an agent to find out what the project is** before it recommends. A new repository and a product with thousands
  of customers got the same advice.
- **In a technology that we do not cover, the skill stopped.** Security and accessibility do not depend on the language, and the
  person got no help with them.

## Decision

1. **An agent says the stage first:** new, small, or established. What decides is who depends on the project, and what a mistake or a
   change costs. Commits, lines, and age are only hints. When it is not clear, the agent asks, and the project counts as established.
2. **An agent does not propose a migration in an established project** unless a person asks for it. Security has no stage: it always
   reports a dependency with a known vulnerability, without a maintainer, or without support. It proposes first the corrected version of
   the same one, and another library only when no such version exists.
3. **An existing project can keep a banned technology with a decision,** without a date. The decision names each package. Without a
   waiver, a new one still fails.
4. **What is not safe cannot stay without a date.** An entry with `unsafe` in `stack.yaml` has a known defect without a correction, or no
   maintainer. The manifesto puts safety first.
5. **A technology that we do not cover gets practices and no approval:** no profile, no checker, and no score. The page
   `agents/any-stack.md` is generated, and goes with the skill.

## Alternatives

- **Measure commits and lines in the checker.** An import has one commit, generated code has many lines, and neither says if
  somebody uses the project. A wrong number would look like a fact.
- **Write the stage in `blueprint.config.json`.** The checker cannot verify it, and it changes with time. The report of the agent is
  enough today.
- **Remove the bans.** A new project would lose the reason why they exist.
- **Say KISS, DRY, YAGNI, and clean code by name.** An agent can use a slogan to rewrite code that works. The page has questions
  that somebody can answer, such as who uses this part today.

## Consequences

- No project that passes today fails. A waiver that exists keeps working.
- A new project can also record this decision, because the checker does not know the stage. The owner and the date stay in the
  report, and an agent may not write the decision alone.
- A checker before 4.11 refuses a configuration with `packages`. The skill on `main` already describes it, so the release follows the merge.
- A waiver still covers every banned package that the decision does not name.
- We need the support dates of the technology in each review of `unsafe`. Today eight entries have it. We did not decide
  about Formik and Emotion, which had their last release in 2025-11 and 2024-12, without a notice that they ended.

## What would change this

- The checker gets a reliable sign of use in production.
- We start to cover another language. Its projects then leave `any-stack.md`.

## Versioning

**MINOR.** It adds a field, a page, and rules for agents. No ban ends: each one stays for a new project, and only the exception of an existing
one changes.

## Not verified

- How agents of other companies follow the rule. The [scenarios](../../evals/README.md) for it have no scored answer yet.
