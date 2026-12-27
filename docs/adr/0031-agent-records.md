---
title: "ADR-057: Record What Agents Do in the Database of the Project"
version: "4.6.0"
updated: "2026-12-26"
tier: 3
---

# ADR-057: Record What Agents Do in the Database of the Project

- **Status:** Accepted (`2026-12-26`)
- **Decided by:** the owner, on `2026-12-26`: "confirmo as quatro da Devolutiva 5". Written by Claude Code with Claude Opus 5.6
- **Related:** [What an agent did](../../stack/agent-records.md), [ADR-050](0024-manifesto.md),
  [ADR-056](0030-watched-technologies.md),
  [agent framework criteria](../research/2026-12-vector-and-agent-candidates.md#what-an-agent-framework-must-prove)

## Context

The blueprint said nothing about how to know, later, what an AI agent did and who allowed it. One line of the research asked
an agent framework to record each call. A framework, a log, and a trace can all lose the answer, and the first one changes
with the framework.

The owner asked for a rule, and answered four questions: the rule is required, but only when a model causes effects; a digest
outside the database is documented, without a template; the weekly workflow may open issues; and the ADR of Semantica names the
owner's contribution. The last two are in [ADR-056](0030-watched-technologies.md).

## Decision

1. **When a model can cause an effect,** the code that runs the action records what was asked, who allowed it, and what came
   out. The rule is `activation.agent-records` in the contract, so it is in every guide.
2. **The record is a table in the database of the project,** where rows are only added. An effect in that database is saved in
   the same transaction. Before an effect in another service, the approval is already saved.
3. **Personal data goes in a second table,** whose rows can be deleted. A digest with a random salt joins the two.
4. **In Postgres, the API logs in as `app`,** which does not own the tables. A command, `api migrate`, applies the migrations as
   the owner. The API and the worker do not start with a user that can change a record.
5. **There are templates in Rust** for Postgres and SQLite. For Go, TypeScript, and Cloudflare D1, only the rules.
6. **Agents that write code keep using ADRs,** with a line **Decided by**.

The request differs from the result in seven places:

| The request                                        | The result                                                                                                                             |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| The rule `agents.record-effects`, level `required` | `activation.agent-records`. A rule with a level belongs to one stack, and this one belongs to all of them                              |
| One template for both databases                    | Two pages, as for the jobs, because the tests and the migrations differ                                                                |
| `decided_by` is never empty                        | It is empty in a proposal, because nobody has decided. A check accepts it only there                                                   |
| An approval has no last day                        | It has one, the same day that its arguments are deleted                                                                                |
| An action can run again with the same key          | Not after it has an outcome. [Stripe](https://docs.stripe.com/api/idempotent_requests), for example, may forget a key after 24 hours   |
| The role `app`, without saying how to use it       | The API refuses to start as the owner. A login of the owner that only switches to the role `app` can switch back, so it is refused too |
| SQLite: three triggers                             | A fourth one refuses a record with another time                                                                                        |

## Evidence

CI runs the ten tests that the request asked for, on Postgres and on SQLite. Both kill a process between the record and the
effect, and after another service did its part.

We broke 29 protections in Postgres and 24 in SQLite, one at a time, on `2026-12-26`. A test failed each time, and the code
without a change passed. For example, without the comparison of the arguments, `nothing_happens_with_other_arguments` fails.
In SQLite, an index and a trigger both stop a second verdict, so that case breaks both, as do two others.

An independent review found that an action could run again after its outcome, and 23 smaller points. The pull request has
the answers.

One decision uses about 950 bytes with its indexes: 772 in the three records and 173 in the details. So a million decisions
need about 1 GB. We inserted 100,000 invented decisions with short texts in Postgres 18.7, once, on `2026-12-26`, with
[this script](../research/scripts/agent-records-size.sql).

**Not verified:** the numbers in the request come from another computer, and we did not repeat them. We tried no other
language, no D1, no Neon, no power failure, and no digest outside the database.

## Cost

$0: two tables in the database that the project already has. The API needs one more command in its deploy, and a second
password.

## How to leave

Drop the two tables and the call in the code that acts. Nothing else depends on them. The role `app` can stay: an API that
does not own its tables is safer in any case.

## What would change this decision

- A project must prove to somebody outside that no row changed: then level 2 gets a template.
- An agent framework saves its state in the same transaction as the effect, and lets us keep the table.
- A standard for these records becomes final. The [backlog](../../backlog/under-evaluation.md) has the drafts.

## Alternatives

- **OpenTelemetry or Sentry:** for defects. They can drop a span, and they keep a sample.
- **Semantica, or a graph database:** [ADR-056](0030-watched-technologies.md) says what stops us. A table answers who did what,
  when, by which rule, and who allowed it.
- **A library for audit trails:** there are many, they are new, and each has its own format. We tried none.
- **A chain of digests in each write:** every decision would wait for the one before it.
- **The names of a draft standard:** they still change. A project can export to them from the table.

## Versioning

**MINOR.** It is a new rule for new work. The checker asks nothing new, and no project starts to fail.
