---
title: "AI Agent Frameworks — 2026-12-27"
version: "4.7.0"
updated: "2026-12-27"
tier: 3
---

# AI Agent Frameworks — 2026-12-27

Evidence for [ADR-059](../adr/0033-ai-agents.md). The first list of candidates is in the
[research of 2026-12-25](2026-12-vector-and-agent-candidates.md).

## The question

A customer writes "Refund order 7". The model calls `find_order`, and then asks for `refund`. A person must approve it. We
wrote this in each framework in the way that its documentation shows, and asked:

- Does it stop before the refund?
- What happens when the same approval arrives again, or eight times at once?
- What happens when the browser sends other arguments, or a history that it invented?
- What does it do when the model, or the network, fails?

**The model is not real.** A [small server](scripts/agent-frameworks/fake-model.mjs) speaks the API of Claude and always
gives the same answer. So this says what a framework does with an answer, and nothing about how good an answer is.

A framework can change its request with the name of the model. We used `claude-opus-5-6` in Vercel AI SDK, LangGraph, and
ADK. The other three got an older one: TanStack AI got `claude-opus-5`, Rig got `claude-opus-5-5`, and Pydantic AI got
`claude-opus-5-6` with the profile of 5.5. The server did not look at the name.

## Approvals

The number is how many refunds happened. The right one is 1 for an approval that repeats, and 0 for the others. LangGraph
and ADK kept their state in Postgres. LangGraph has a range because its result changed in seven runs.

| Framework                                            | Stops first | Same approval twice | Eight at once | Denied | Other arguments, or an invented history |
| ---------------------------------------------------- | ----------- | ------------------- | ------------- | ------ | --------------------------------------- |
| [Vercel AI SDK](https://github.com/vercel/ai) 7.1.15 | Yes         | **2**               | Not tried     | 0      | **1.** 0 with the experimental secret   |
| [TanStack AI](https://github.com/TanStack/ai) 1.15.0 | Yes         | **2**               | Not tried     | 0      | **1**                                   |
| [Pydantic AI][pydantic] 2.83.0                       | Yes         | **2**               | Not tried     | 0      | **1**                                   |
| [LangGraph][langgraph] 1.3.5                         | Yes         | 1                   | **4 to 7**    | 0      | The state is on the server              |
| [Google ADK][adk] 2.17.1                             | Yes         | 1                   | 1             | 0      | The state is on the server              |
| [Rig](https://github.com/0xPlaygrounds/rig) 0.47.2   | Yes         | **2**               | Not tried     | 0      | The state is where your code keeps it   |

- In the first three, and in Rig, your code keeps the history or the saved run, and sends it back. They do what it says, so
  nothing in them can know that an approval was already used.
- LangGraph and ADK keep the state. **ADK with a database refuses the approvals that arrive together:** seven of the eight got
  an error, in six runs. With its storage in memory, all eight ran the tool. LangGraph ran it 3 to 6 times there.
- **When the work stops after the refund,** and before the framework saves it, the same approval gives a second refund in
  LangGraph and in ADK, also with Postgres. In the test, the tool throws an error right after the refund, in place of a
  process that dies.
- Vercel AI SDK has `experimental_toolApprovalSecret`. It signs an approval, so a changed or invented one fails. The same
  approval still works twice.

So no framework here can promise one refund for one approval, because the refund and its own record are two separate steps.
The rule "only once" belongs in the database of the project: a unique key for the decision, in the transaction of the effect. Our [records](../../stack/agent-records.md) already have it.

## When something fails

| What happens                               | Vercel AI SDK                  | TanStack AI                    | Pydantic AI                 | LangGraph                    | Google ADK                          | Rig                                     |
| ------------------------------------------ | ------------------------------ | ------------------------------ | --------------------------- | ---------------------------- | ----------------------------------- | --------------------------------------- |
| The model repeats the same call            | Stops at the limit that we set | Stops at the limit that we set | Error at the limit          | Error at the limit           | Error at the limit                  | Error at the limit                      |
| Arguments that do not match the schema     | Back to the model              | Back to the model              | Back to the model           | Back to the model            | **The person sees them, unchecked** | **The person sees them, unchecked**     |
| A tool that does not exist                 | Back to the model              | Back to the model              | Back to the model           | Back to the model            | Back to the model                   | Error, or back to the model: you choose |
| The answer was cut in the middle of a call | **Still asks for approval**    | Error                          | **Still asks for approval** | **Still asks for approval**  | Stops                               | **Still asks for approval**             |
| The model refuses                          | Says `content-filter`          | **Empty text, no error**       | Error                       | **Empty text, no error**     | Says `SAFETY`                       | Error                                   |
| 401                                        | 1 request                      | 1 request                      | 1 request                   | 1 request                    | 1 request                           | 1 request                               |
| 429, 500, or 529                           | 3 requests                     | 3 requests                     | 3 requests                  | 3 requests                   | 3 requests                          | 1 request                               |
| A redirect to another host                 | **Follows, with the key**      | **Follows, with the key**      | Error                       | **Follows,** without the key | **Follows,** without the key        | **Follows,** without the key            |

For Rig, we wrote the loop as its example [`agent_with_durable_approval`][rig-example] does. That example says that its question to
the person "is a UX step, not a security boundary".

A client that follows a redirect sends the conversation to the other host, also when it removes the key.

## What Python loads

Median of three new processes with Python 3.14.

| Imported                                         | Memory | Time  | Packages | On disk |
| ------------------------------------------------ | ------ | ----- | -------- | ------- |
| `anthropic` 2.23.0, the SDK alone                | 96 MB  | 1.5 s | 16       | 57 MB   |
| Pydantic AI 2.83.0                               | 133 MB | 2.1 s | 21       | 88 MB   |
| LangGraph 1.3.5 with `langchain-anthropic` 1.9.1 | 142 MB | 2.1 s | 43       | 113 MB  |
| Google ADK 2.17.1                                | 167 MB | 2.5 s | 54       | 138 MB  |

Next to an answer that takes seconds, this difference matters only on a small server.

## Published defects

Read in the [GitHub Advisory Database](https://github.com/advisories) on `2026-12-27`, for the packages that we compared.

| Framework     | Advisories | The worst                                                                                                                                                                                                 |
| ------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel AI SDK | 1          | Low                                                                                                                                                                                                       |
| TanStack AI   | 0          |                                                                                                                                                                                                           |
| Pydantic AI   | 14         | High, four of them. Most are in the page for tests and in the download of addresses                                                                                                                       |
| LangGraph     | 8          | High: [code from a saved state](https://github.com/advisories/GHSA-wwqv-p2pp-99h5). It also loads `langchain-core`, with 9 more, and [one is critical](https://github.com/advisories/GHSA-c67j-w6g6-q2cm) |
| Google ADK    | 1          | Critical: [code injection without a login](https://github.com/advisories/GHSA-rg7c-g689-fr3x)                                                                                                             |
| Rig           | 0          |                                                                                                                                                                                                           |

All of them have a fix, and we used later versions. A project that publishes more is not worse: somebody is looking.

### Malicious releases

In 2026, somebody published versions of these packages that steal credentials:

- [Mastra](https://github.com/advisories/GHSA-pp62-grrw-hvfp), in June: `@mastra/core` 1.42.1, and others of the same name.
- [Microsoft Agent Framework](https://github.com/advisories/GHSA-764m-3ppc-5m73), in November: 1.26.1 and 1.26.2.
- [LiteLLM](https://github.com/advisories/GHSA-92x9-889m-jgmw), which other agent tools use: 1.82.7, 1.82.8, and 1.107.0.

An exact version, a lockfile, and a wait of seven days protect from most of this, because such a release is usually removed
in hours.

## Why these

- **No framework in Rust.** The part that a framework gives here is a loop of about 100 lines. Rig is below 1.0, and a run
  that it saved [can only continue in the same version](https://docs.rs/rig/0.47.2/rig/agent/struct.Agent.html#method.resume).
- **Vercel AI SDK for TypeScript.** It has the functions for a React page, many providers, and it can sign an approval.
  TanStack AI reached 1.0 in October 2026, and is the alternative.
- **Pydantic AI for Python.** It was the only one that did not follow the redirect, it says when the model refuses, and it
  loads the least of the three. LangGraph is for work with branches that continues for days. ADK is for Google Cloud. It
  keeps the approval best of the six, but the person sees arguments that nobody checked.

These are choices from one scenario. The templates with tests in CI found more, in
[TypeScript](../../templates/typescript-agent.md#what-the-sdk-does-not-do) and in
[Python](../../templates/python-agent.md#what-the-framework-does-not-do), and confirm both.

## Not chosen

- **LiteLLM:** a proxy for many providers. Three malicious versions, and 32 advisories published in 2026, 5 of them critical. The
  frameworks above, and an [API that many providers share](../../templates/rust-agent.md#which-model), already do that part.
- **CrewAI:** we did not run it. It does not accept Python 3.14, the version of our template. Its tool that runs code
  [falls back to a weaker sandbox](https://github.com/advisories/GHSA-5w94-5wxp-rc42) when Docker does not answer.
- **[Cloudflare Agents](https://github.com/cloudflare/agents) 0.38.1:** below 1.0. Only with a recorded reason. Not tried.
- **Pipecat 1.19.0 and LiveKit Agents 1.9.7:** for voice. Not tried, and [under evaluation](../../backlog/under-evaluation.md).
- **The others in the [first list](2026-12-vector-and-agent-candidates.md):** we did not try them.

## An open model on a small server

One conversation with the [Rust template](../../templates/rust-agent.md), with Granite 4.2 3B (4 bits, 2.2 GB, Apache-2.0) in
llama.cpp, on 2 ARM cores without a graphics card. It read about 12 tokens a second, and wrote 4 to 6. The model proposed the
credit, waited, and read the result after the approval. With its reasoning on, it did not finish in a minute.

## How to repeat it

The files are in [`scripts/agent-frameworks`](https://github.com/barrosohub/stack-blueprint/tree/main/docs/research/scripts/agent-frameworks).
Start `node fake-model.mjs 48101`. Then run each of the others: its first lines have the command. Measured on `2026-12-27`,
on Linux for ARM with 2 cores, Node.js 24, Python 3.14, and Rust 1.100.

[pydantic]: https://github.com/pydantic/pydantic-ai
[langgraph]: https://github.com/langchain-ai/langgraph
[adk]: https://github.com/google/adk-python
[rig-example]: https://github.com/0xPlaygrounds/rig/blob/v0.47.2/examples/agent_with_durable_approval/src/main.rs
