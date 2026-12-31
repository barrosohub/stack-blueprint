---
title: "ADR-067: The Frontend Profile Is for React Code"
version: "4.15.0"
updated: "2026-12-31"
tier: 3
---

# ADR-067: The Frontend Profile Is for React Code

- **Status:** Proposed (`2026-12-31`)
- **Decided by:** nobody yet: OWNER-QUOTE. The proposal, with the three options below, was written by Claude Code with Claude Opus 5.6
- **Related:** [ADR-032](0006-stack-blueprint-rename-and-neutral-core.md), which made the profile

## Context

Three texts gave three answers to "which projects use `frontend`?":

- **The profile:** a project that ships or builds a React user interface.
- **The scenario `headless-react-hooks-package`:** also a package of hooks that shows nothing.
- **The skill:** also a TypeScript Worker with no page, with a recorded decision for each React and Vite requirement.

An agent that reads the skill and one that reads the guide choose differently for the same project. The third answer also asks a project to write why it does not have React, item by item, and
then gives a score that says little about it.

## Decision

1. **`frontend` is for a project with React code, with or without a screen.** A library of hooks uses it.
2. **TypeScript without React has no profile yet.** The agent says so, selects no profile, gives no score, and uses [the guide for any stack](../../agents/any-stack.md), as for
   any technology that the blueprint does not cover. The templates in TypeScript for [queues](../../templates/cloudflare-queues.md), [jobs](../../templates/postgres-jobs.md), and
   [agents](../../templates/typescript-agent.md) stay.
3. **The answer is in one place:** `activation.when` of `profiles/frontend.json`, which the guides show. The skill sends the agent to that table and repeats nothing.

## Alternatives

- **Only a project with a screen in React.** A library of hooks would lose the profile that fits it, and its scenario.
- **Every project in TypeScript.** It is what the skill said. The profile requires React, so each project without it needs a decision for each of those requirements.
- **A new profile for TypeScript without React.** It is a good answer for a Worker, and it is a new function. It can come with the next major version.

## Consequences

- **The checker does not change.** A project that already has `frontend` for a Worker, with its decisions, gets the same result.
- A new Worker with no page gets advice, and no score.
- One more scenario, `typescript-worker-without-page`, asks an agent for this answer.

## What would change this

- Several people ask for a score for a TypeScript backend or Worker. Then a profile of its own is worth its cost.

## Versioning

**PATCH.** The texts disagreed, and now they do not. No project that conforms today has to change something.
