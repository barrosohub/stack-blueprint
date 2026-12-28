---
title: "ADR-059: An Agent Proposes, and the Project Acts"
version: "4.7.0"
updated: "2026-12-27"
tier: 3
---

# ADR-059: An Agent Proposes, and the Project Acts

- **Status:** Accepted (`2026-12-27`)
- **Decided by:** the owner, on `2026-12-27`, for Cloudflare Agents and for voice: "confirmo as duas recomendações". On
  the same day, for no framework in Rust, Vercel AI SDK, Pydantic AI, and the rule `activation.agents`: "sim, confirmo as
  três e pode abrir o PR". Written by Claude Code with Claude Opus 5.6
- **Related:** [AI agents](../../stack/agents.md), [the comparison](../research/2026-12-agent-frameworks.md),
  [ADR-044](0018-choose-a-stack.md), [ADR-057](0031-agent-records.md)

## Context

The owner asked the blueprint to cover agent frameworks, and gave a list of 18. The
[criteria](../research/2026-12-vector-and-agent-candidates.md#what-an-agent-framework-must-prove) said to answer first
whether a project needs one.

We ran one scenario in six frameworks: a model finds an order and asks for a refund, and a person approves it.
All of them stop before the refund. In none of them does the approval alone guarantee one refund: the refund and its
record are two steps, and the process can die between them.

## Decision

1. **An agent is the last option,** after code, one call, and steps that the code controls.
2. **A tool never causes an effect.** It reads, or it saves a proposal. The code of the project runs the action, with the
   records of [ADR-057](0031-agent-records.md).
3. **No framework is the default** for an agent that answers inside one request. Rust has a tested template with the
   official SDK of Claude, and with a second provider for a model on your own machine.
4. **When a framework gives a part that the project needs,** it is Vercel AI SDK for TypeScript, with TanStack AI as the
   alternative, and Pydantic AI for Python, with LangGraph and Google ADK as alternatives. Each stays "in test" until a
   template runs in CI. [TypeScript](../../templates/typescript-agent.md) has one since `2026-12-27`, and
   [Python](../../templates/python-agent.md) since `2026-12-28`.
5. **Cloudflare Agents, below 1.0,** needs a recorded reason: an agent with a memory for each user on Workers.
6. **Pipecat and LiveKit Agents, for voice,** are under evaluation. We choose none now.
7. **The contract has the rule `activation.agents`,** for every stack.

## Alternatives

- **One framework in every language.** The candidates that exist in several languages did not show a result that pays for the
  dependency, and none of them has a stable release for Rust.
- **Rig for Rust.** It has many providers, and it can save a run and continue it later. But only the same version can
  continue it, and its own example of an approval that survives a restart writes the loop by hand.
- **Do nothing.** The blueprint already required a record of each effect, and did not say how a model may cause one.

## Consequences

- A project without an agent has nothing to change.
- `propose` in the [records template](../../templates/rust-agent-records.md) now takes a connection, so that a proposal
  and the message that asked for it are saved together. A project that copied the page can keep its version.
- The crate `anthropic` is a beta, below 1.0. Its version is exact, one file uses it, and the second provider can replace
  it. Version 0.5.0 is from `2026-12-22`, so the wait of seven days ends on `2026-12-29`. Review it on `2027-03-31`.
- The four packages of Vercel AI SDK have exact versions of `2026-12-23`, so their wait ends on `2026-12-30`.

## What would change this

- A framework saves its record in the same transaction as the effect, in the database of the project.
- `agents` of Cloudflare or `rig` reaches 1.0.
- A project needs an agent that works for days. Then compare LangGraph with a [background job](../../stack/messaging.md).

## Evidence

- [The comparison](../research/2026-12-agent-frameworks.md) of six frameworks, with the programs that repeat it. The same
  approval, sent again, ran the tool twice in four of them. In the other two, it ran twice when the work stopped
  right after the effect, also with their storage in Postgres. LangGraph ran it 4 to 7 times for eight approvals at once.
- The template has 23 tests for the agent, 10 for the providers, and 3 for the route, next to the ones of the records. CI
  builds the page, runs them, and talks to the example program.
- We broke 73 protections, one at a time. A test failed for each one, and it was the test of that protection. The pull
  request has the list.
- An independent review of the first version found 24 problems, and the page has the corrections. The worst ones: an answer
  that was lost counted as free, and the first question was lost together with its proposal.
- One conversation with a real open model, from the question to the credit.

## Not verified

- An answer of Claude. The tests use a stand-in for its API. One conversation used a real open model, Granite 4.2 3B.
- The other frameworks of the list of the owner. We compared six.
- Whether the answers of an agent are good. Each project measures its own.
- Cloudflare Agents, voice, streaming, and Go.

## Cost

$0 for the template and its tests. The model is the only part with a price, and it is $0 on your own machine. The table is in
[AI agents](../../stack/agents.md#what-it-costs).
