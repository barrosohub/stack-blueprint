---
title: "ADR-068: A Command in a Page Is Code"
version: "4.15.1"
updated: "2027-01-01"
tier: 3
---

# ADR-068: A Command in a Page Is Code

- **Status:** Accepted (`2027-01-01`)
- **Decided by:** the owner, on `2027-01-01`: "sim, aprovo a ADR-068, pode publicar e fazer o merge", after a summary of the points below. Written by Claude Code with
  Claude Opus 5.6
- **Updates:** [ADR-052](0026-contribution-levels.md), the levels, and [ADR-066](0040-review-exemptions.md), point 5
- **Related:** [ADR-065](0039-independent-evidence.md)

## Context

The level of a pull request came from the names of its files. A page was text, so a changed command in a guide could enter with level 1: no checklist, and nobody else
who reads it. Release 4.14.0 had a command in the pages that could replace the `package.json` of a person with `{}`. Its pull request was of level 3 for another reason, a script.

An outside reading found two more problems in the check of pull requests:

- The line for an urgent fix, `Urgent security fix: no, see <link>`, turned the review off, and the log said that the owner allowed it. No pull request ever used the line.
- The check ran from the pull request that it was judging. A change could make its own rules easier.

## Decision

1. **What people can copy is code, in any page:** a block of code, and a short code with a space. The commands of `stack.yaml` and the fields of `package.json` count too. The changelog, the
   decisions, and the research do not, because nobody starts a project from them.
   - Only a version inside of it changed: level 2, with the official source and the tests. A version is `1.2.3`, or the numbers after an "@".
   - Anything else changed, such as a name, an argument, the order, a line that is gone, the hash of an action, or an exact version that is now a part of one: level 3, with the checklist
     and an independent review.
   - The words around it: level 1, as before.
2. **CI reads what changed,** and not only the name of the file. After a review, any change in this code is read again, also a version.
3. **No text allows a merge before the review.** An urgent security fix can still do it, and then CI stays red: the owner lifts the protection of `main` in the settings of GitHub for that merge, and puts it back.
   That is an act that only the owner does, and not a sentence that somebody reads.
4. **The rules that judge a pull request come from its base,** and run before any of its code.
5. **A rule justifies its cost.** A new rule of CONTRIBUTING says in its ADR which failure it prevents, what shows that it works, and what it costs. Every six months, and before a MAJOR
   version, the owner looks at what each rule caught, and decides which ones leave. The public reports say what each review found. The first time is 2027-07-01.

## Evidence

The new check, on the 67 merged pull requests that declared a level, from #43 to #114:

| What changed in the code that people copy | Pull requests | Would need a higher level                                           |
| ----------------------------------------- | ------------- | ------------------------------------------------------------------- |
| More than a version                       | 45            | 4, all of them releases, with steps of the migration guide (2 to 3) |
| Only a version                            | 9             | None: each one already declared level 2 or higher                   |
| Nothing                                   | 13            | None                                                                |

Those four releases have a way to cost nothing: a step with a command enters with the change that needs it, which already has a review.

The failure that the rule prevents is real, and the rule would not have seen everything: a command that was wrong from its first day, with a review that did not run it, still enters. The tests of
[ADR-065](0039-independent-evidence.md) are for that.

## Alternatives

- **Level 3 for every changed command, also for its version.** Each of the nine releases above that changed only versions would need a review for numbers that a test already compares.
- **Leave it as it is.** The author says the level, and the same author decides that a command is only text.
- **Only the blocks with a shell language.** A configuration, a Dockerfile, and a short command in a sentence are copied too. In the history, this catches none of the four releases.
- **A stricter line for the urgent fix,** with a link to a comment of the owner. An agent can write a comment for the owner, so the comment does not prove who decided.
- **`pull_request_target` for the whole check.** GitHub then also takes the workflow from the base. It is the trigger that gives a stranger more power when somebody makes a mistake, and it needs another
  required check in the settings. With one owner who reads the changes of a workflow, the base for the script is enough today.

## Consequences

- A correction of one argument in a guide takes one more session. The review reads a few lines. So does a page with commands that only gets another name, and a new hash of an action.
- **What CI still does not see:** a command or a name in one word, such as the name of a package, a command written as plain text, where a link to a script leads, a rule that changes only in
  words, and the workflow itself, which comes from the pull request. A change of a workflow is level 3, and the owner reads it. For a text that an agent obeys, such as a skill, CI gives a
  warning, because a person has to judge the words.
- A pull request that changes these rules follows the old ones until it merges.
- Two warnings leave, for `templates/` and for `package.json`, because CI now sees what they asked a person to look for.

## What would change this

- In the first look, on 2027-07-01, more than half of the reviews of a command found nothing. Then only some pages need them.
- The project gets a second maintainer. Then the approval on GitHub can replace the sections of the text.

## Versioning

**None.** It is about the work on this repository.

## Not verified

- How many of these reviews find a defect. The history shows the cost, and not the benefit.
