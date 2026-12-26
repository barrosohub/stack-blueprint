---
title: "Why Go Second for the Backend"
updated: "2026-12-26"
tier: 3
---

# Why Go Second for the Backend

## Decision

[Rust comes first](why-rust-first.md). Use Go for a new backend when you can name one of the reasons below
([ADR-054](../docs/adr/0028-go-second-backend-language.md)).

## When Go is the better choice

| Situation                                                               | Choice                                  |
| ----------------------------------------------------------------------- | --------------------------------------- |
| New API, worker, command-line tool, or MCP server, with no other reason | Rust                                    |
| Kubernetes operator, or Terraform provider                              | **Go:** their official tools are in Go  |
| A required official SDK exists in Go, and not in Rust                   | **Go**                                  |
| The team that will maintain it knows Go, and not Rust                   | **Go,** with the reason recorded        |
| The project already has a server in Go                                  | **Go:** keep it, with its framework     |
| Machine learning, or a library that exists only in Python               | Python, which is not supported here yet |
| A free host on Cloudflare Workers is a requirement                      | Rust or TypeScript                      |

## Reasons

1. **It also costs little to keep running.** An API from our template, with Postgres, uses about 11 MB of
   memory when idle, against 7 MB in Rust. In these two templates, a request that reads the database costs about the
   same processor time when both log each request. See [what we measured](#what-we-measured).
2. **It is quick to learn and to build.** The language is small, and a change compiles in seconds.
3. **The standard library does most of the work:** routes, TLS with the
   [post-quantum key exchange](../stack/security.md#post-quantum-key-exchange), structured logs, and
   protection against requests from other sites.

## Why not first

- **The compiler checks less.** A forgotten error, a `nil` pointer, or a data race compiles. The linter and
  the race detector find some of them, and only in code that the tests run.
- **It does not run natively on Cloudflare Workers,** so it has one free host less than Rust.
- **Our Rust stack covers more:** login, jobs, SQLite, vector search, and MCP servers have tested templates.
  [Go has none of them yet](../stack/go.md#not-covered-yet).

## What we measured

The same small API, from our templates for [Go](../templates/go-postgres.md) and [Rust](../templates/rust-postgres.md).
Each number is the median of five rounds, in the first and in the second of two runs:

|                                       | Rust, as in the template | Rust, with a log line for each request | Go, as in the template |
| ------------------------------------- | ------------------------ | -------------------------------------- | ---------------------- |
| Memory when idle                      | 7.0 and 7.0 MB           | 6.9 and 6.9 MB                         | 11.4 and 11.4 MB       |
| Memory after 10,000 requests          | 8.7 and 8.8 MB           | 8.8 and 8.7 MB                         | 17.7 and 17.5 MB       |
| Processor time to read a note         | 188 and 190 µs           | 224 and 222 µs                         | 233 and 231 µs         |
| Image: download, and size on the disk | 15 MB, 48 MB             | the same                               | 5 MB, 15 MB            |

- **Compare the last two columns.** The Go template logs each request, and the Rust one does not by default. As they
  are, the Go template uses 23% more processor time than the one in Rust. When both log, the difference is 4%.
- **The size of the image does not compare the languages.** The program in Rust is the smaller one: 8.9 MB, against
  11.7 MB in Go. Its base image also brings the C library, the C++ library, and OpenSSL.
- **How:** on 2026-12-26, with 32 connections. Rust 1.101.0, axum 0.8.9, and sqlx 0.9.1; Go 1.27.5, Huma 2.41.0, and
  pgx 5.14.1; and Postgres 18.7. The computer has two Arm Neoverse-N1 cores and Docker 29.10.2.
  [The script](../docs/research/scripts/measure-api-images.mjs) runs with
  `node measure-api-images.mjs <image> <database address> ...`. For the second column, the image had
  `RUST_LOG=info,tower_http::trace::on_response=debug`. The sizes come from `docker images --tree`, `docker export`, and
  `tar`.
- **Limits:** the load and the database ran on the same computer, and other programs were also running. The
  notes are small, there is no TLS, and we did not measure requests per second, a long run, or a large heap. We left out
  a route without the database, because its time changed by about 50% from one run to the next.

Rust keeps the first place for its memory and for the reasons above. When a decision depends on speed, measure your own
service.
