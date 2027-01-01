---
title: "ADR-067: Who Uses the Frontend Profile"
version: "4.15.1"
updated: "2026-12-31"
tier: 3
---

# ADR-067: Who Uses the Frontend Profile

- **Status:** Accepted (`2026-12-31`)
- **Decided by:** the owner, on `2026-12-31`: "sim, aprovo a ADR-067, pode publicar e fazer o merge", after the corrected proposal, with points 1 and 2 below, and its options. Written by Claude Code with Claude Opus 5.6
- **Related:** [ADR-032](0006-stack-blueprint-rename-and-neutral-core.md), which made the profile, [ADR-044](0018-choose-a-stack.md), and [ADR-063](0037-project-stage.md)

## Context

Three texts gave three answers to "which projects use `frontend`?":

- **The profile:** a project that ships or builds a React user interface.
- **The scenario `headless-react-hooks-package`:** also a package of hooks that shows nothing.
- **The skill,** since 4.4.1: also a TypeScript Worker with no page, with a recorded decision for each React and Vite requirement.

An agent that read the skill and one that read the guide chose differently for the same project. No text spoke about an API or a command-line tool in TypeScript.

The first proposal kept only React in the profile. Its review measured what that costs, on a small Worker:

| The Worker has                   | The checker says                                                                                               |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `frontend`, with three decisions | It passes. 11 requirements have evidence, such as TypeScript, Vitest, the lockfile, and no banned package      |
| No profile of a stack            | It does not run. `production-service` needs a profile of a stack too, so its 7 requirements are also not there |

## Decision

1. **React code for the web or a desktop app uses `frontend`,** with or without a screen. A library of hooks counts.
2. **TypeScript with no user interface uses it too, until it has its own profile:** a Worker, an API, or a command-line tool. Its owner records a decision for each of
   `frontend.react`, `frontend.vite`, and `frontend.vite-config` that it does not have.
3. **An interface in another framework, such as Vue, stays without a profile,** also when it is in TypeScript. The scenario `existing-vue-app` already asks for this.
4. **The answer is in one place:** `activation.when` of `profiles/frontend.json`, which the guides show. The skill sends the agent to that table and does not repeat it.

This chooses a profile, and not a language. A new backend still starts in Rust, as ADR-044 says.

## Alternatives

- **Only React.** The name of the profile would be exact, and a project in TypeScript would lose every check above.
- **Only a project with a screen in React.** A library of hooks would also lose them.
- **A profile of its own now.** It is the best end, and it is a new function. This decision only makes the texts agree, so the new profile is another proposal. It can be a MINOR
  version, because it fails no project that conforms.

## Consequences

- **The checker does not change,** and no project gets another result.
- The name `frontend` does not describe a Worker. The three decisions say so in the project.
- One more scenario, `typescript-worker-without-page`, asks an agent for this answer. No agent answered it yet. The profile brings the word `react`, so the scenario cannot refuse an answer that
  has it. It refuses a migration, a browser, and Storybook. Changed on 2026-12-31: a scenario can now name a word that the profile brings and the project does not need, and this one
  refuses an answer that lists `react` itself.

## What would change this

- The profile for TypeScript with no user interface exists. Then point 2 ends, and a project that follows it moves with a step in the migration guide.

## Versioning

**PATCH.** No project that conforms today has to change something. A Worker already had this answer in the skill. An API or a command-line tool in TypeScript had none, and now it has a profile that exists.
