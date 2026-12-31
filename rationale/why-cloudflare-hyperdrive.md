---
title: "Why Cloudflare Hyperdrive"
version: "4.14.0"
updated: "2026-12-31"
tier: 3
---

# Why Cloudflare Hyperdrive

## Decision

Recommend **Cloudflare Hyperdrive** whenever a Cloudflare Worker connects to
**Neon Postgres** or another external PostgreSQL database (including Prisma 7
driver-adapter setups).

## Reasons

1. **Solves TCP/TLS edge latency:** Establishing fresh Postgres TLS connections per
   isolate invocation is slow; Hyperdrive pools connections globally across
   Cloudflare's network.
2. **Preserves full Postgres + Neon choice:** Keeps **Neon Postgres** (ADR-014)
   and **Prisma 7** (ADR-020) without forcing teams onto SQLite semantics (D1)
   merely because the API layer runs on Workers.
3. **Recommended by both providers:** Officially documented and recommended by
   both Neon and Cloudflare for Workers workloads, and included across Workers plans.
4. **A cache for reads, which is on by default:** It accelerates read-heavy queries, and it
   can also answer with a session that you already ended. Turn it off for sessions and
   permissions: see [Hyperdrive Cache](../stack/managed-services.md#hyperdrive-cache).

## Boundaries

- Do not add Hyperdrive to static-only frontends or apps already using D1 for
  SQLite-native edge data.
- Keep Hyperdrive bindings (`env.HYPERDRIVE`) and Postgres credentials strictly inside
  trusted Workers, never exposed to client code.

## Status

⭐ Recommended optional (GA) — Official bridge whenever Cloudflare Workers access
Neon Postgres or external PostgreSQL.
