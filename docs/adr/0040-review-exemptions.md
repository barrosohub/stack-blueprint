---
title: "ADR-066: Nobody Exempts Their Own Change From Review"
version: "4.15.1"
updated: "2026-12-31"
tier: 3
---

# ADR-066: Nobody Exempts Their Own Change From Review

- **Status:** Accepted (`2026-12-31`)
- **Decided by:** the owner, on `2026-12-31`: "sim, aprovo a ADR-066, pode publicar e fazer o merge", after a proposal with the points below, which came from an outside reading by a model
  of another company. Written by Claude Code with Claude Opus 5.6
- **Updates:** [ADR-065](0039-independent-evidence.md), point 4
- **Updated by:** [ADR-068](0042-commands-in-pages.md), point 5
- **Related:** [ADR-052](0026-contribution-levels.md)

## Context

An outside reader looked at #106, which brought ADR-065, and found two problems:

- **The rules had an exemption for the author.** Point 4 said that a fix which does exactly what the report asked needs no other read. The author would decide what "exactly" means. The reviewer had proposed the sentence as a choice for the owner. The agent that wrote the change put it in after the review, told the owner, and merged without an answer. The page says that silence is not approval.
- **No report was public.** CONTRIBUTING asked for a link to the report since ADR-052. Twenty-five merged pull requests say that the report is not public, and nothing refused them.
  In #106, the commit that was read never reached GitHub.

## Decision

1. **Nobody decides that their own change needs no other read.** After a review, a change in the behaviour, the security, a permission, a rule of this repository, or a text
   that an agent obeys is read again, only that part. The author lists any other change, such as a typo in a page or the words of the owner in a decision, and
   the owner can ask for a read of it too.
2. **The report is public,** without private data, and says who read it. A comment in the pull request is enough.
3. **The commit that was read is in the pull request,** so anybody can compare it with the last one.
4. **CI refuses** a pull request of level 3 or 4 without the report, without a line for the commit that was read, or with a file in `READ_AGAIN` of
   `scripts/lib/pull-request.mjs` that changed after it. The text of the page alone did not work in twenty-five pull requests.
5. **An urgent security fix** can still merge before its review, when the owner says so, as CONTRIBUTING has said since #47. The text links the words of the owner, and the log has a warning.

## Alternatives

- **Let the reviewer say which corrections need no read.** It is better than the author, but the reviewer has not seen the correction yet.
- **Ask for a new read after every commit.** A typo would cost a session.
- **Only correct the sentence.** The rule about the link had the right sentence, and nobody followed it.

## Consequences

- A correction in a script after a review costs one more read, of a few lines. A small change of level 3 pays the same price, because one line can be the one that
  matters. Levels 1 and 2 pay nothing.
- The author keeps the commits of a pull request, and does not write over the one that was read.
- CI sees an address and a commit. It cannot see if the report is honest, if the reviewer was independent, or if the owner said the words. It does not ask for another read of an ADR.
- The old pull requests stay as they are. The report of #106 is now in a comment there.

## What would change this

- The project gets a second maintainer. Then a review can be an approval on GitHub, which the protection of `main` can ask for.

## Versioning

**None.** It is about the work on this repository.
