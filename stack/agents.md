---
title: "AI Agents (optional)"
version: "4.12.1"
updated: "2026-12-29"
tier: 1
---

# AI Agents (optional)

An agent is a program in which a language model chooses the next step: which tool to call, with which arguments, and when
to stop. Most products that use a model do not need one. This page says when to use an agent, whether it needs a framework,
and which rules it must follow. The decision is [ADR-059](../docs/adr/0033-ai-agents.md).

## Do you need an agent?

Stop at the first line that solves the problem.

| The problem                                                         | Use                                                                           |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| You can write the rule                                              | Code, without a model                                                         |
| One text goes in and one answer comes out: classify, extract, write | One call of a model. Ask for an answer that matches a schema, and validate it |
| You know the steps, and some of them need a model                   | Your code runs the steps. A long one is a [background job](messaging.md)      |
| The next step depends on what the last one found                    | An agent                                                                      |

Each line costs more than the one before it. An agent sends the whole conversation again in every step, takes longer, and
can answer the same question in two ways. Use one when somebody can notice a mistake and undo it.

## Do you need a framework?

**Not for an agent that answers inside one request.** The SDK of the model and one loop are enough. In our
[Rust template](../templates/rust-agent.md), the loop is one file.

We asked the [same questions](../docs/research/2026-12-agent-frameworks.md) of six frameworks. All of them can stop
before a tool runs, and wait for a person. In none of them was the approval enough: the same one ran the tool
twice when it arrived again, or when the work stopped right after it.
The limits for each person, the record, and the rule "only once" are your code, with a framework or without it.

Add one when it gives you a part that you would have to write, and record which:

- a web page that shows the answer while it arrives and what each tool did, as in the [TypeScript template](../templates/typescript-agent.md);
- work that stops for days, or has branches, and continues after a restart;
- many model providers in the same product.

## Which one

A language model is HTTP and JSON, so it does not choose the language of the backend.
[Rust stays first](../rationale/why-rust-first.md).

| Language   | Choice                                                                                                                                       | State                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Rust       | **No framework:** the SDK of the model, and the [template](../templates/rust-agent.md)                                                       | Tested in CI, without the real Claude |
| TypeScript | [Vercel AI SDK](https://ai-sdk.dev/), and the [template](../templates/typescript-agent.md). Alternative: TanStack AI                         | Tested in CI, without the real Claude |
| Python     | [Pydantic AI](https://pydantic.dev/docs/ai/overview/), and the [template](../templates/python-agent.md). Alternatives: LangGraph, Google ADK | Tested in CI, without the real Claude |
| Go         | No framework: the SDK of the model, with the design of the Rust template                                                                     | Not tested                            |

The alternatives were only [compared](../docs/research/2026-12-agent-frameworks.md): no test in CI builds a project with them.
Tell the owner of the project before you use one.

- **[Rig](https://rig.rs/), in Rust:** below 1.0, and [its README](https://github.com/0xPlaygrounds/rig/blob/v0.47.2/README.md) says that
  "releases break APIs". A run that it saved can only continue
  in the same version, so an update loses what waits for an approval.
- **[Cloudflare Agents](https://developers.cloudflare.com/agents/):** below 1.0. Use it only for an agent that keeps a
  memory for each user on Workers, and record the reason. We have not tried it.
- **LangGraph** fits work with branches that continues for days. **Google ADK** fits a project that already uses Google
  Cloud and Gemini.
- **Voice** needs another kind of tool, and we chose none: [under evaluation](../backlog/under-evaluation.md).

## The rules

They hold for every language, with a framework or without it.

1. **A tool reads, or it proposes.** It does not change data, send a message, or spend money. It saves a proposal, and
   your code runs it after a person or a rule decides: [What an agent did](agent-records.md).
2. **The person comes from the session.** A tool has no argument that says whose data it reads, because the model fills in
   the arguments.
3. **An approval is for exact arguments, and works once.** The database guarantees it. A check in the code fails when two
   requests arrive together.
4. **The conversation stays on the server.** The browser sends the new text and an identifier. Three of the frameworks
   that we tried accept a history that the browser invented, with an approval inside.
5. **There is a limit for steps, time, size, and cost.** Count the cost for each person before the call, because an
   answer that nobody waits for is still paid. Set the spending limit of the provider too.
6. **What the model reads is not an order.** A page, an email, or a document can say "ignore your rules". No instruction
   stops this for certain. So one agent must not have the three together: private data, text from strangers, and a way to
   send something out.
7. **Show the answer as text.** An image that the browser loads can carry data to another host.
8. **The key stays on the server,** and the HTTP client follows no redirect. Five of the frameworks sent the conversation
   to the other host, and two of them sent the key too.
9. **Treat each end of an answer.** It can be complete, refused, cut, or empty. Never run a tool of a cut answer, and
   never show an empty one as an answer. An answer that was lost can still have a price.
10. **Code that a model wrote runs in an isolated machine or container.** A restricted interpreter is not one.
11. **Turn off the telemetry of the framework.** The model calls go to your own [traces](observability.md), without the
    text of the conversation.
12. **Install the exact version, and wait seven days** before you take a new one: `--save-exact` in npm, `@=` in Cargo, and
    in Python the `uv.lock`, installed with `--locked`. A range in `stack.yaml` only says which versions this blueprint
    accepts. Three packages for agents had
    [malicious releases](../docs/research/2026-12-agent-frameworks.md#malicious-releases) in 2026.

## What it costs

| Model               | Price                                                                                                                      | Limit                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| On your own machine | $0. llama.cpp or Ollama, with an open model                                                                                | Without a graphics card, a small model took 20 to 60 s to answer, in one try |
| On Workers AI       | $0 up to [10,000 Neurons a day](https://developers.cloudflare.com/workers-ai/platform/pricing/), and then $0.011 for 1,000 | On the free plan, it stops there                                             |
| Claude Opus 5.6     | [$4 for a million tokens in, and $20 out](https://platform.claude.com/docs/en/about-claude/pricing)                        | The limit that you set in the console                                        |

Prices read on `2026-12-27`. The text that goes in costs the most, because each step sends all of it again. **An example, and
not a measurement:** a question with 3 calls, each with 3,000 tokens in and 300 out, costs about $0.054 with Claude Opus 5.6.
A thousand of them cost $54.

[AI Gateway](managed-services.md#ai-gateway-proxy-optional-cloudflare-ai-gateway) can stand between your server and the
provider, to limit and to observe the calls.

## Test it

- **Without a model:** a small HTTP server gives the answers, so the tests are free and always the same. Test what goes
  wrong: a loop, arguments that do not match, a refusal, a cut answer, 429, a redirect, and two approvals at once.
- **With the model:** write 20 to 50 real questions with the expected result. Run them before you change the model, the
  instructions, or a tool. This costs money, so do not put it in every pull request.

## What we do not use

- **LiteLLM and CrewAI:** see the [comparison](../docs/research/2026-12-agent-frameworks.md#not-chosen).
- **AutoGen and Semantic Kernel:** Microsoft names Agent Framework as their successor.
