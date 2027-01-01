---
name: blueprint-maintenance
description: >
  Internal maintenance skill for the Stack Blueprint repository.
  Use this skill when updating, reviewing, or evolving any part of the
  blueprint's documentation, stack decisions, versions, or architecture.
  Covers safe update procedures, cross-reference validation, version
  bumps, technology evaluation, and protection of consolidated decisions.
compatibility: Designed for Claude Code, VSCode Copilot, Codex, and Antigravity.
license: Apache-2.0
metadata:
  author: barrosohub
  version: "1.7"
  internal: true
---

# Blueprint Maintenance

> This skill governs how agents safely maintain and evolve the
> Stack Blueprint. Follow every step rigorously. This repo is designed
> to survive decades — treat every edit with surgical precision.

## Golden Rule

**NEVER remove or weaken a consolidated decision without what level 4 of
CONTRIBUTING requires.** Stable decisions are the foundation of trust.
If in doubt, ADD context — don't delete existing content.

## Universal Invariants (Technology-Agnostic)

These invariants apply regardless of framework, language, or tooling:

1. **Single source of truth** — every project must define one canonical artifact
   for versions/rules (manifest/config/spec) and all other docs derive from it.
2. **No multi-surface drift** — if a rule exists in more than one file, all
   must be updated in the same change set.
3. **Deterministic terminology** — one canonical term per concept; avoid synonyms
   that can confuse agents and automation.
4. **Explicit temporality** — temporal claims must include concrete versions/dates;
   avoid ambiguous language about "latest/current" without context.
5. **Traceable decision lifecycle** — decisions move explicitly through
   under-evaluation → active → deprecated, with rationale and migration guidance.
6. **Non-silent removals** — no silent deletion of consolidated decisions,
   technologies, or architecture principles.

---

## Before ANY Edit

### 1. Identify the Level

[CONTRIBUTING](../../../.github/CONTRIBUTING.md) is the only place with the levels, the evidence, the failure
checklist, what an agent may not do, the commit types, and the version of each change. Read it first, find
the level of your change, and do what that level requires.

### 2. Verify Current State

Before editing, ALWAYS:

```
1. Read the FULL content of the file you plan to edit
2. Read stack.yaml to know current pinned versions
3. Read DECISIONS.md to know existing ADRs
4. Read backlog/deprecated.md to verify banned list
5. Check backlog/under-evaluation.md for status
```

### 3. Cross-Reference with Official Sources

**MANDATORY for any version bump or technology claim:**

- Go to the OFFICIAL documentation site of the technology
- Verify the LATEST stable release version
- Check for breaking changes, deprecations, security advisories
- Verify Node.js compatibility requirements
- Never trust cached knowledge — always verify against CURRENT data

#### Official Sources Registry

| Technology           | Official Source                                                                     |
| -------------------- | ----------------------------------------------------------------------------------- |
| React                | https://react.dev/blog                                                              |
| TypeScript           | https://devblogs.microsoft.com/typescript/                                          |
| Vite                 | https://vite.dev/blog , https://vite.dev/releases                                   |
| Vitest               | https://github.com/vitest-dev/vitest/releases                                       |
| Tailwind CSS         | https://tailwindcss.com/blog , https://github.com/tailwindlabs/tailwindcss/releases |
| TanStack Router      | https://github.com/TanStack/router/releases                                         |
| TanStack Query       | https://github.com/TanStack/query/releases                                          |
| TanStack Store       | https://tanstack.com/store                                                          |
| Zustand              | https://github.com/pmndrs/zustand/releases                                          |
| React Router         | https://github.com/remix-run/react-router/releases                                  |
| Radix UI             | https://github.com/radix-ui/primitives/releases                                     |
| React Hook Form      | https://github.com/react-hook-form/react-hook-form/releases                         |
| Zod                  | https://github.com/colinhacks/zod/releases                                          |
| date-fns             | https://github.com/date-fns/date-fns/releases                                       |
| Motion               | https://motion.dev/docs/react-upgrade-guide                                         |
| Lexical              | https://github.com/facebook/lexical/releases                                        |
| Electron             | https://github.com/electron/electron/releases                                       |
| Tauri                | https://github.com/tauri-apps/tauri/releases                                        |
| Sentry               | https://github.com/getsentry/sentry-javascript/releases                             |
| Claude Code          | https://docs.anthropic.com/en/docs/claude-code                                      |
| Copilot instructions | https://docs.github.com/en/copilot                                                  |
| react-markdown       | https://github.com/remarkjs/react-markdown                                          |
| TanStack Table       | https://tanstack.com/table/latest                                                   |
| Recharts             | https://recharts.github.io/                                                         |
| Mermaid              | https://mermaid.js.org/                                                             |
| CodeMirror           | https://codemirror.net/docs/                                                        |
| xterm.js             | https://github.com/xtermjs/xterm.js                                                 |
| node-pty             | https://github.com/microsoft/node-pty                                               |
| Yjs                  | https://docs.yjs.dev/                                                               |
| PDF.js               | https://mozilla.github.io/pdf.js/                                                   |
| DESIGN.md            | https://github.com/google-labs-code/design.md                                       |

---

## Update Procedures

"Versions" in CONTRIBUTING says the version of each change.

### A. Version Bump

```
1. Verify new version on official source
2. Check breaking changes between current → new
3. Update stack.yaml (single source of truth for versions)
4. Update stack/<layer>.md where the tech is documented
5. Update CHANGELOG.md with the bump
6. Run pnpm generate:agents, then pnpm check. It sees only some forms of a version, so also
   search for the old one: git grep -nF '<old version>'
```

### Values That the Checks Read

`schemas/stack.schema.json` has every field of `stack.yaml`, so a new field starts there. `pnpm generate:agents` checks these
forms before it writes, and CI compares the minimums with the last release:

- **Tested version** (`current`, and the names that end in `_current`): three numbers, such as `1.2.0`. A prerelease has none.
- **Command** (`install`, `init`, and the others): each package with a tested version accepts that version. A tag such as
  `@latest` does not say which version it is. When a command names a second package with a version, give that package a
  `<name>_current`. Only the program in `scaffold` needs none. A crate, and a package of Python, has the name of its entry.
- **Each word of a command** is a package or an option of `scripts/lib/manifest-packages.mjs`. Write no quotes, no address with
  `https://`, and no version apart from its package or in its name. A new option needs a line there.
- **Correction of a vulnerability**: write `1.2.3 fixes GHSA-…` or `1.2.3 excludes CVE-…` in the note, only for the minimum
  of the same entry. The check reads no other form.
- **Lower minimum**: write why in `lowered`, with the last release: `after 4.15.0: 7.50 has the same API`. `tooling_min` has
  `tooling_lowered`. The reason can stay after the next release, and it does not excuse another one.
- **File of this repository**: a path such as `stack/rust.md`, also in a note, leads to a file that exists.

### B. Add New Technology

```
1. Answer "Adding or replacing a technology" in CONTRIBUTING, in the issue

2. Create documentation:
   - stack/<layer>.md — add section or new file
   - docs/adr/ — the decision. A rationale/why-<tech>.md is optional
   - templates/<tech>.md — config template if applicable
   - For DESIGN.md, keep the blueprint example under `templates/`; only a
     consuming product with a visual identity may activate it at repository root
   - Update stack.yaml with install commands
   - Update the table in stack/STACK.md, the complete reference
   - Add or update its rule in agent-contract.json, add it to the technology list in
     scripts/generate-agent-entrypoints.mjs, and run pnpm generate:agents

3. Record it:
   - Add it to CHANGELOG.md, under Unreleased
   - Run pnpm generate:agents, which adds the decision to DECISIONS.md
```

### C. Remove Technology

```
⚠️ THIS IS THE MOST DANGEROUS OPERATION

1. Write an issue and an ADR that explain:
   - Why the tech is being removed
   - What replaces it (if anything)
   - Migration path for existing projects
   - Impact on documentation

2. Move tech from stack files to backlog/deprecated.md
3. Add migration guidance to guides/migration-paths.md
4. Update stack.yaml and agent-contract.json, then run pnpm generate:agents
5. Explain it in CHANGELOG.md, under Unreleased

NEVER silently remove a technology. Always leave a trail.
```

### D. Update Architecture Principle

```
1. This changes the FOUNDATION of the blueprint
2. Requires an issue, an ADR, and the owner's decision
3. Must NOT contradict existing principles without explicit note
4. Update stack/architecture.md
5. Update its rule in agent-contract.json, then run pnpm generate:agents
```

### E. Release

**First, ask for an outside reading** of the pages that changed. The reader is a person, or a model of another company than the one
that wrote them, because a second session of the same model can miss the same things. The questions are always these:

- Does each command and example work in the release that the page names?
- Does the page promise something that only `main` has?
- Does each "never", "only", and "always" say for which projects it is, and what its exceptions are?
- Does every text for agents have the warnings that the text for people has?
- Does each sentence about the checker agree with what it does?
- Does a page say that something does not exist, and it does?

Reproduce each finding before you correct it, and look for the same mistake in the other pages. When a rule could have found it, add the rule
with the wrong sentence as its test.

A release is its own pull request:

```
1. Choose the version from the entries under Unreleased and the "Versions" table
2. Update blueprint_version and updated in stack.yaml
3. Move the entries in CHANGELOG.md to the new version, finish its section in guides/migration-paths.md, and
   update backlog/ROADMAP.md. A step with a command entered with its change. One that is new here makes the release level 3
4. Find every other place with the old version, and change each one that is not history:
   git grep -nF '<old version>' -- ':!CHANGELOG.md' ':!llms*.txt' ':!agents' ':!skills/*/references/*'
5. Give the new version to the header of each page whose text changed since the last release
6. Run pnpm generate:agents, then pnpm check. It knows only some of these places, so do not skip step 4
7. After the merge, the owner publishes the release, or asks an agent to do it
```

---

## File Sync Checklist

When editing stack rules or technologies, these files may need updates:

```
ALWAYS check:
□ stack.yaml                    (machine-readable source of truth)
□ stack/STACK.md                (complete reference)
□ stack/<specific-layer>.md     (detail file)

□ agent-contract.json           (rules, each `required` or `default`)

THEN run pnpm generate:agents, which writes agents/*.md, llms.txt, llms-full.txt, the tables of
guides/package-versions.md, the texts of guides/agent-consumption.md, and the decisions of docs/adr/ in DECISIONS.md.

IF version changed:
□ CHANGELOG.md
□ stack.yaml blueprint_version

IF technology added/removed:
□ docs/adr/ (pnpm generate:agents writes DECISIONS.md), and rationale/why-*.md if the page exists
□ backlog/deprecated.md or backlog/under-evaluation.md
□ README.md (the table of the stacks)
```

## Mandatory Drift Audit (Before Merge)

When `stack.yaml`, project profiles, or agent policy changes:

1. Update the corresponding schema and `agent-contract.json`.
2. Regenerate the agent files with `pnpm generate:agents`.
3. Add or update a golden scenario when profile or capability selection changes.
4. Run `pnpm check`; never edit a generated file directly.

Run the automated integrity gate first:

```bash
pnpm check
```

It validates schemas, generated files, the conformance fixture, eval self-tests,
release markers, documented versions, required canonical files, and local Markdown
links. The following manual checks remain useful for reviewing the
semantic intent of a change:

Run these checks whenever stack rules, versions, or agent files changed:

```
1. Version parity:
   rg -n 'blueprint_version|^version: "'

2. Rule parity: compare the changed rule in agent-contract.json with stack/STACK.md
   and the layer page

3. Automated integrity, schemas, generated parity, conformance fixture, and evals:
   pnpm check
```

If any mismatch appears, do not finalize the change until drift is resolved.

## If Git History Is Insufficient

When the repository has minimal commit history (for example, most files are
still staged as new), historical diff cannot prove whether something was
removed previously. In this case you MUST:

1. Explicitly report this limitation in the review.
2. Perform snapshot integrity checks (file presence, link integrity, rule parity).
3. Avoid claims about historical removals unless proven by commit history.

---

## Safety Guards

### What MUST NOT Be Done

1. **Never delete existing rationale** — if a decision changes, ADD the
   new rationale alongside the old one with dates
2. **Never remove a banned technology** from `backlog/deprecated.md`
   without a MAJOR version and an ADR
3. **Never change `stack.yaml` schema** without updating this skill
4. **Never edit a generated file** — `agents/*.md`, `llms.txt`, `llms-full.txt`,
   and the marked tables of `guides/package-versions.md`, `guides/agent-consumption.md`, and `DECISIONS.md` come from `pnpm generate:agents`
5. **Never use cached/memorized versions** — always verify against
   official release pages before claiming a version number
6. **Never merge changes that break the tiered structure** (Tier 0-4)

### What MUST Be Done

1. **Always read the full file** before editing any line
2. **Always grep for the old value** after replacing, to catch duplicates
3. **Always update CHANGELOG.md** for any non-trivial change
4. **Always cross-reference official docs** for version claims
5. **Always preserve markdown frontmatter** (title, version, updated, tier)
6. **Always update the `updated` field** in YAML frontmatter of modified files
7. **Always test relative links** between documents after structural changes
8. **Always run `pnpm check`** before finalizing a change

---

## Annual Review Process

At least once per year (recommended: Q1), perform a full stack audit:

```
1. For EACH technology in stack.yaml:
   a. Visit the official release page
   b. Note the latest stable version
   c. Check for security advisories
   d. Check for deprecation notices
   e. Check if our minimum version is still supported

2. For EACH technology in backlog/under-evaluation.md:
   a. Check if it reached v1 / stability threshold
   b. Update ETA column
   c. Promote to stack or archive if appropriate

3. For EACH technology in backlog/deprecated.md:
   a. Verify it's still deprecated (hasn't been revived)
   b. Ensure migration paths are still accurate

4. Review backlog/ROADMAP.md:
   a. Move completed items
   b. Add newly identified opportunities
   c. Update timelines

5. Record the audit in CHANGELOG.md, and release it
```
