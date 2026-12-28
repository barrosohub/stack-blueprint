---
title: "What an Agent Did (optional)"
version: "4.7.0"
updated: "2026-12-27"
tier: 1
---

# What an Agent Did (optional)

An AI agent refunds a customer, and somebody asks later: who allowed this, and which arguments did they see? A log
can lose the answer. A table in the database that the project already has can keep it. It costs $0, and adds no
tool. The decision is [ADR-057](../docs/adr/0031-agent-records.md).

## Two kinds of agent

| The agent          | Example                                | Where its decisions go                                                                                                      |
| ------------------ | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Writes code        | It chose a library for the project     | An ADR, the commit, and the pull request. A line **Decided by** in the ADR names who approved, and the agent with its model |
| Runs in production | It refunded a customer, or refused one | The table `agent_records`, as this page says                                                                                |

Do not add a second format, or another folder, for the first kind.

## When a project needs it

Record an action when a model can cause an effect outside its own answer: it writes or deletes data, sends a
message, spends money, changes a permission, or decides something about a person.

A chat that only reads and answers does not need it.

## The rules

1. **The code that runs the action writes the record.** The model never does, not even with a tool.
2. **An effect in the same database** is saved in the same transaction as its record.
3. **An effect in another service:** save `allowed` and commit before the call. Save `executed` or `failed` after a final
   answer.
4. **No record, no effect.** When the record cannot be saved, the action does not happen.
5. **An approval is for exact arguments,** and has a last day. The code compares their digest before it acts. The person
   sees the arguments that the table has, and not what the model says about them.
6. **The identifier of the decision is the idempotency key** that the other service receives. That service forgets
   old keys, so an action that already has an outcome is not sent again.
7. **Who decided comes from the session,** or is the name of a rule. Never take it from the text of the model, or from
   the body of the request.
8. **Personal data stays in `agent_record_details`,** whose rows can be deleted. In the records, a person is an
   internal identifier.
9. **What the model says is not the reason.** `stated_reason` is only what it wrote. The version of the rules and
   `reason_code` explain a decision. Do not save the internal reasoning of the model. `reason_code` is a code of the
   project, and never the message of another service, which can have personal data.
10. **Telemetry is not a record.** Keep the `trace_id` in the record, to find one from the other.

## What happens when something stops

|                                                                  | The effect is in this database                         | The effect is in another service                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| The process dies in the middle                                   | Nothing was saved. Try again                           | The record says `allowed`, and has no outcome. Ask the other service with the same identifier |
| The other service gives a final answer that nothing happened     |                                                        | The record says `failed`                                                                      |
| It answers 401, 409, 429, 500, or text that the code cannot read |                                                        | No outcome. The key may be in use by another attempt, which moves the money                   |
| The other service times out                                      |                                                        | No outcome: the money may have moved. A timeout is not `failed`                               |
| An effect can never work                                         | Nothing was saved. A person or the code saves `failed` | The same                                                                                      |
| Two processes act together                                       | One works. The other fails, or has nothing to do       | Both send the same key, so the other service must do it once. One saves the outcome           |

Something must look for the actions without an outcome every few minutes, and alert. On Neon Free, look once an hour: a
database that somebody asks every few minutes [never pauses](../guides/cost.md#free-limits-that-matter-here).

## Templates

- An agent in [Rust](../templates/rust-agent.md), [TypeScript](../templates/typescript-agent.md), or
  [Python](../templates/python-agent.md) uses the tables of the first page below, and shows how a model proposes an action.
- [Rust with Postgres](../templates/rust-agent-records.md): the API cannot change a record, because it is not the
  owner of the table.
- [Rust with SQLite](../templates/rust-sqlite-agent-records.md): the triggers stop a mistake in the code, and not
  somebody who can open the file.

For Go, TypeScript, and Cloudflare D1, the rules are the same, and nothing is tested yet. D1 runs a
[`batch()`](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch) in one transaction, which is the place
to start. But a statement that changes no row does not stop a batch. So the effect must read from the record that the
batch just wrote (`insert into credits select … from agent_records where …`), or it happens without a record. Each
decision writes about four rows and their indexes, and the free plan
[limits the rows written in a day](../guides/cost.md#free-limits-that-matter-here).

## How long to keep it

- **The details:** each one has a last day, and a job deletes them once a day. A backup keeps them longer, so limit its
  age too.
- **The records:** only the owner of the table deletes old ones, by date.
- An identifier of a person is still personal data while the project knows whose it is.
- The project decides how long, with legal advice. This page does not make a project comply with the LGPD, the AI Act, or
  any other rule.

## How much proof you need

| Level                              | When                                                                    | What it adds                                                          | Cost                                                                         |
| ---------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **1. The table**                   | Always, when a model causes effects                                     | What this page says                                                   | $0, in the database that you have                                            |
| **2. A digest outside of it**      | Money, an audit, or a contract asks for proof that nobody changed a row | One small file a day in object storage                                | Fits the [free limits of R2](../guides/cost.md#free-limits-that-matter-here) |
| **3. A receipt that others check** | Somebody outside must verify it without trusting you                    | Nothing yet: the [formats are drafts](../backlog/under-evaluation.md) | Evaluate it in the project                                                   |

There is no template for level 2, because no project has needed it. This is how it would work:

- At 01:00 UTC, a job reads the records of the day before, in the order of `seq`. It computes a SHA-256 that starts
  with the digest of the day before that one, and saves `{ day, records, previous, sha256 }`. To verify, compute it
  again and compare. A transaction that is still open at that time is missed, so keep them short.
- An R2 [bucket lock](https://developers.cloudflare.com/r2/buckets/bucket-locks/) stops a change of the file. Whoever
  administers the account can remove the lock. The credential of the job must not be the one of the API, and must not
  change the settings of the bucket.
- Do not chain the digests in each write. Every decision would wait for the one before it.

## What a record does not prove

- It shows what the application wrote. An attacker who controls the application can write a false approval.
- Level 2 finds a change after the fact. It does not find a lie, or an action that nobody recorded.

## What does not replace it

- **OpenTelemetry and Sentry** find defects. They can drop a span, and they keep only a sample:
  [Observability](observability.md).
- **Tools to debug and evaluate prompts,** such as Langfuse, Phoenix, and MLflow, have another job.
- **Semantica** and other context graphs: `watching` in [stack.yaml](../stack.yaml) says what stops us.
- **The agent framework.** It must let your code act before and after each tool. The record is yours, so it stays when
  you change the framework.
