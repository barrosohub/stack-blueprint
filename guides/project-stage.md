---
title: "Start From the Project You Have"
version: "4.15.1"
updated: "2026-12-31"
tier: 1
---

# Start From the Project You Have

A good choice for a new project can be a bad change in one that thousands of people use. So the stage of the project comes
before the recommendation.

## Which stage

| Stage           | How to recognize it                                                         | What the blueprint offers                                                                                 |
| --------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **New**         | Empty, or only what a generator wrote                                       | The defaults for its stack                                                                                |
| **Small**       | It has code, nobody depends on it, and the team can still change it cheaply | Security and tests first. Then an agent may offer one replacement, with its cost, and wait for the answer |
| **Established** | People depend on it, it has real data, or a change is expensive             | The stack stays. Better security, tests, and accessibility in what is there, in small steps               |

**What decides is who depends on it, and what a mistake costs.** These are only hints:

- **Commits:** a large project can have one commit, because somebody imported it.
- **Lines:** generated code and copied libraries make a small project look large.
- **Age:** an old prototype is still a prototype, and a product can have users in its second week.
- **Signs of real use:** a deploy to production, monitoring, a changelog with versions, migrations of a database, several
  authors, or issues of customers.

The repository often does not show who uses it. Then ask: "Does somebody depend on this today, and does it have real data?"
Until you have the answer, treat it as established. A monorepo can have one stage for each app.

## In a small project

Offer a replacement only when it solves a problem that the project has. Show what it costs in work, what it breaks, and what
happens if nothing changes. One at a time.

## In an established project

1. **Look for risk first:** versions without support, known vulnerabilities, secrets in the repository, and routes that show the
   data of another person.
2. **Write a test** for what a change could break.
3. **Improve what is there,** in changes that one person can review and that can go back.
4. **Keep a library that works,** also when we recommend another one. The owner records it as a
   [decision](agent-consumption.md#decisions), without a date to leave. One with a known defect or without a maintainer needs a date.

"Our tool is faster" and "the blueprint recommends it" are not reasons to migrate.

**Security has no stage.** An agent always reports a dependency with a known vulnerability, without a maintainer, or without support. It
proposes first the corrected or supported version of the same one: an old Next.js needs a newer Next.js, and not another framework. It
proposes another library only when no such version exists, with a date. A decision keeps a library, and not an old version of it: stay on a supported version without known
vulnerabilities.

### When somebody asks for a migration

It can make sense when a problem was measured and could not be solved where it is, when the technology lost its support, or when
that part will be written again anyway. Then:

1. Try to solve the problem in the current technology, and write what you tried.
2. Test the change with one real part, and measure the same problem again.
3. Move one part at a time, with both versions running, and test how to go back.
4. Write what would make you stop in the middle. Half a migration must also be a place where the project can stay.

The [migration guide](migration-paths.md) has the steps for each technology. For Next.js, [another page](nextjs.md) helps to decide.

## A technology that we do not cover

The blueprint covers TypeScript with React or with no user interface, Rust, Go, and Python. In another one, such as C#, Ruby on Rails, PHP, Angular, or
Vue, an agent says so first. It selects no profile, does not run the checker, and gives no score, because a score would look like
an approval. It can still help with [the practices that are true in every technology](../agents/any-stack.md): security,
dependencies, access, accessibility, tests, and simple code. KISS, DRY, YAGNI, and clean code are there as questions that somebody can
answer, such as who uses this part today, because a slogan can be a reason to rewrite code that works. It does not propose another
language.
