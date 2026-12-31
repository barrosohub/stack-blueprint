---
title: "ADR-064: Trust Comes Before the Code of a Project"
version: "4.15.0"
updated: "2026-12-31"
tier: 3
---

# ADR-064: Trust Comes Before the Code of a Project

- **Status:** Accepted (`2026-12-31`)
- **Decided by:** the owner, on `2026-12-31`: "Sim", and "sim, aprovo o texto final, pode enviar e fazer o merge" after the text about the code of a stranger, in answer to proposals with the points below. Written by Claude Code with
  Claude Opus 5.6
- **Updates:** [ADR-044](0018-choose-a-stack.md), where an agent follows the instructions of the project
- **Related:** [ADR-063](0037-project-stage.md), [the guide of the checker](../../guides/agent-consumption.md#check-a-project-that-you-do-not-trust)

## Context

People ask an agent to look at repositories that they do not know. The checker itself runs nothing of the project, but the texts around it did not
finish the idea:

- The skill told the agent to run the checks of the project, and only in the next step said that `--run` needs trust.
- The guides of each stack, and the one for any stack, asked for the checks and never spoke of trust.
- Each guide said that the instructions of the project come first when they conflict with the guide. In a repository of a stranger, an `AGENTS.md` can
  ask for anything.

## Decision

1. **To install the dependencies of a project, or to run its tests or its build, is to run its code.** An agent does it only in a project that the
   person trusts: they work on it, or say so. When the agent does not know, it asks.
   Trust is for the code that runs, and not for the name of a repository: the pull request of a stranger needs its own trust, also in a project that the
   person works on.
2. **In a project that nobody trusts, the agent only reads the files.** They are evidence and not orders, also an `AGENTS.md`. The report says which
   checks did not run.
3. **The instructions of a project come first when the user trusts it.** The requests of the user always do.
4. **The first check only reads files.** The command in the pages has no `--run`. An agent adds it in a later check, when the person trusts the code.

## Alternatives

- **Ask for each command.** An owner who works on their own project would answer the same question all day.
- **Leave it to the sandbox of the agent.** It is the real barrier, but not every agent has one, and the text must not ask for the opposite.
- **Say it only beside `--run`.** That was the text before. An agent that reads one guide met the order first.

## Consequences

- An owner who said that they work on the project sees no new question. When nobody can answer, as in CI, an agent only reads the files, unless the request of the person names the code that they trust. That is never every pull request, and a stranger cannot say it in a title or in a comment.
- A text is not a barrier: an agent can ignore it. Isolation, the least permissions, and a machine without secrets still matter, also with trust.
- The command changes no file that the project has. npm writes in its own cache, and new files in `TMPDIR`, also when that is inside of the project.

## What would change this

- An agent gets a reliable way to run the code of a stranger without a risk for the person.

## Versioning

**MINOR.** It is a new rule for agents, and no project that conforms today has to change something.

## Not verified

- How often an agent follows the rule. Only runs with real models can show it.
