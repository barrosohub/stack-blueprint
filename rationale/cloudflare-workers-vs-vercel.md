---
title: "Cloudflare Workers vs Vercel"
updated: "2026-12-30"
tier: 3
---

# Cloudflare Workers vs Vercel

## Decision (2026-12-11, ADR-031)

Cloudflare is the mandatory #1 deployment platform for every web front-end
(Cloudflare-First Deployment Policy, ADR-031): use Workers Static Assets, plus
`@cloudflare/vite-plugin` when a Worker runtime is needed. Cloudflare Pages is
legacy and supported for existing Pages projects only; never choose it for a new
project, even on request. Vercel, Netlify, and other hosts are used only on
explicit developer request or a recorded constraint that rules Cloudflare out.

## Decision History

### 2026-12-30 — Pages leaves the comparison

The decision does not change. Pages is not a choice for a new project, so the
table compares Workers with Vercel, and the page has their names. Cloudflare
[says the same](https://developers.cloudflare.com/pages/): start with Workers. Pages
[continues to work](https://blog.cloudflare.com/full-stack-development-on-cloudflare-workers/), but the
new features go to Workers. Read on 2026-12-30.

What the page said about Pages is still true for a project that
[already runs there](../targets/cloudflare-pages.md): it uses Pages Functions and
Wrangler, and it may keep its Git flow.

### 2026-07-30 — Workers Static Assets as the new-project Cloudflare default

Use Workers Static Assets for new Cloudflare frontend projects. Keep Cloudflare
Pages supported for existing projects and explicit Git-integrated static flows.
Keep Vercel as an approved alternative.

Superseded on 2026-12-11 by the Cloudflare-First decision above: Pages is now
legacy/existing-only, and Vercel is no longer a peer alternative.

### 2026-03-09 — Cloudflare Pages as the priority cloud target (ADR-019)

Use Cloudflare Pages as the priority cloud frontend deployment target when a
project needs cloud hosting and does not specify a provider. Keep Vercel as the
approved secondary option.

Superseded on 2026-07-30 by Workers Static Assets as the new-project Cloudflare
default.

## Reasons

1. **Current platform path** — Workers Static Assets serves static Vite output
   and can add request-time Worker behavior without changing deployment products.
2. **Migration restraint** — Existing Pages projects are supported; a default
   change is not sufficient reason to migrate a healthy production site.
3. **Capability boundaries** — Hosting on Workers does not imply D1, KV, or R2.
4. **Provider flexibility** — Vercel, Netlify, or another host is used only on
   explicit developer request or when a recorded constraint rules Cloudflare out.

## Comparison Matrix

| Dimension                | Workers Static Assets | Vercel                |
| ------------------------ | --------------------- | --------------------- |
| Blueprint status         | Mandatory #1 default  | Explicit request only |
| Optional request runtime | Worker                | Vercel Functions      |
| CLI path                 | Wrangler              | Vercel CLI            |

## Agent Behavior

If the project needs cloud frontend hosting:

1. Use Workers Static Assets for every new web project
2. Use Vercel, Netlify, or another host only when the developer explicitly requests it or a recorded constraint rules Cloudflare out
3. Keep an existing Pages project where it is, unless a migration has an approved benefit
4. Keep all choices in `targets/`, not in the mandatory core stack

## Status

Workers Static Assets is the mandatory #1 default. Pages remains supported only
as a legacy target for existing Pages projects; Vercel remains supported only on
explicit request or a recorded constraint that rules Cloudflare out.
