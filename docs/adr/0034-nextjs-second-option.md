---
title: "ADR-060: Next.js as a Second Option"
version: "4.8.1"
updated: "2026-12-28"
tier: 3
---

# ADR-060: Next.js as a Second Option

- **Status:** Proposed (`2026-12-28`)
- **Decided by:** the owner, on `2026-12-28`: an existing project with Next.js gets its own profile and is not asked to
  rewrite, a new project uses Next.js only with a recorded reason, and Vite with React stays first. The details on this page
  wait for the approval of the owner. Written by Claude Code with Claude Opus 5.6
- **Updates:** [ADR-030](0004-vite-first-native-speed-tooling.md), decision 2 for `next`, and decision 3
- **Related:** [the evidence](../research/2026-12-nextjs.md), [the template](../../templates/nextjs.md),
  [ADR-044](0018-choose-a-stack.md)

## Context

ADR-030 bans `next` for every project. The only ways out were a rewrite, or a waiver with an end date. So a healthy
product in Next.js failed the check, and the blueprint gave it nothing: no lowest version, no rule for its server
functions, and no template. It needs that help: Next.js published 59 advisories in 2026, and 25 are high or critical.

## Decision

1. **Vite with React stays first.** The ban of `next` stays for every project that does not select the new profile.
2. **The profile `nextjs-app` is for a project that already uses Next.js.** It takes the place of `frontend`, so it asks for
   nothing of Vite. It accepts what a healthy project has: any test runner, any linter, TypeScript 5 or later.
3. **A new project uses Next.js only with a recorded reason,** in `docs/adr/`. "We know it" and "it is popular" are not enough. A
   good reason is a part that Vite with React Router does not give, and that the project needs. Without the record, the
   checker warns.
4. **The lowest versions are 15.5.31 and 16.5.2.** The number is the last version that an advisory of Next.js asks for, and
   not the newest one. It comes from the list of Next.js, because the general one is weeks late.
5. **Line 15 leaves the profile when its support ends,** on `2027-01-31`.
6. **Each server function checks the person and the input itself.** The proxy is never the only check.
7. **An own server with Docker is the tested place.** OpenNext and vinext stay under evaluation, and Vercel needs a
   recorded reason, as before.

## Alternatives

- **Keep the ban, and give a waiver without an end.** The project would pass, and still get no rule and no template.
- **Remove the ban.** Then an agent could put Next.js in a new project, or next to Vite, and nobody would see it.
- **Let `frontend` accept Next.js or Vite.** Every profile with a page extends `frontend`, so each of them would need two
  versions of its requirements.
- **vinext, because it runs on Vite.** It is not Next.js, and its authors say that it does not replace every application yet.

## Consequences

- A project that passes today still passes. Nothing changes without the new profile.
- A profile can now say which other one it replaces, a ban can name the profile where it ends, and a lowest version can
  have several lines, with `||`.
- These profiles do not work with `nextjs-app` yet, because their requirements name parts of Vite: `networked-app`,
  `component-platform`, `pwa`, and `cloudflare-worker-app`.
- Somebody must read the blog of Next.js each month, and raise the two numbers. A program can compare them with the list.
- The template uses no Cache Components, because they do not work with a nonce. Next.js 17 turns them on for
  every project, so review the template before 17.

## What would change this

- vinext or OpenNext says that it is ready for production, with the proxy and the cache complete.
- Next.js 17 arrives.
- The number of high defects in a year falls, or the general list gets them on the same day.

## Evidence

- [The lists, the lines, and the documentation](../research/2026-12-nextjs.md), read on `2026-12-28`.
- CI builds the [template](../../templates/nextjs.md), opens it in a browser, sends a server function without the page, and starts
  the image.

## Not verified

- A deploy to Cloudflare or to Vercel.
- The template with Next.js 15.
- The profile in a real project. We have only examples.

## Cost

$0. Next.js is MIT, and the image runs on any server.
