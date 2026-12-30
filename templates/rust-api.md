---
title: "Template: Rust API"
version: "4.10.0"
updated: "2026-12-30"
tier: 2
---

# Rust API Template

A small axum API with every check of the [`rust-api`](../profiles/rust-api.json) profile.
CI builds a project from this page, runs its checks, and starts its image. The reasons
for each choice are in [Rust](../stack/rust.md).

To use it:

1. Create the files below. Rename the crate `api` in `Cargo.toml`, in the code
   (`api::`), and in the `Dockerfile`.
2. Install the tools: `cargo install --locked cargo-nextest@0.9.154 cargo-deny@0.22.3 just`.
3. Run `just openapi`, which writes `openapi.json` and `Cargo.lock`. Commit both.
4. Run `just ci`, then `cargo run` and open <http://localhost:8080/api/clock/America/Sao_Paulo>.
5. Replace `src/clock.rs` with your first feature.

Need a React app too? Continue with [React and Rust in one repository](react-rust.md).
Need a database? [Choose one](../stack/databases.md), and add [Rust with SQLite](rust-sqlite.md) or
[Rust with Postgres](rust-postgres.md) after this works. For updates of the
crates, the toolchain, and the image, copy the Rust entries of the
[Dependabot template](dependabot.yml.md).

## Project

### `Cargo.toml`

```toml
[package]
name = "api"
version = "0.1.0"
edition = "2024"
publish = false

[dependencies]
anyhow = "1.0.105"
axum = "0.8.9"
jiff = { version = "1.1.1", features = ["serde"] }
serde = { version = "1.0.230", features = ["derive"] }
thiserror = "2.0.24"
tokio = { version = "1.55.0", features = [
    "macros",
    "net",
    "rt-multi-thread",
    "signal",
    "sync",
    "time",
] }
tower-http = { version = "0.7.1", features = ["catch-panic", "set-header"] }
tracing = "0.1.45"
tracing-subscriber = { version = "0.3.24", features = ["env-filter", "json"] }
utoipa = "6.0.0"
utoipa-axum = "0.3.0"

[dev-dependencies]
http-body-util = "0.1.5"
serde_json = "1.0.157"
tower = { version = "0.5.3", features = ["util"] }

[lints.rust]
unsafe_code = "forbid"

[lints.clippy]
dbg_macro = "warn"
todo = "warn"
unwrap_used = "warn"

[profile.release]
lto = "thin"
strip = true
```

### `rust-toolchain.toml`

```toml
[toolchain]
channel = "1.101.0"
components = ["clippy", "rustfmt"]
```

### `clippy.toml`

```toml
allow-unwrap-in-tests = true
```

### `deny.toml`

Add a license to `allow` only after you check that the project may use it.

```toml
[advisories]
version = 2
unmaintained = "workspace"

[licenses]
version = 2
# Permissive licenses that the default crates use, including sqlx and its TLS stack.
allow = [
    "Apache-2.0",
    "BSD-3-Clause",
    "CDLA-Permissive-2.0",
    "ISC",
    "MIT",
    "Unicode-3.0",
    "Unlicense",
    "Zlib",
]
unused-allowed-license = "allow"
private = { ignore = true }

[bans]
multiple-versions = "warn"
# For openidconnect, see "Login" in the blueprint's stack/rust.md.
deny = [
    { crate = "chrono", use-instead = "jiff" },
    { crate = "ring", use-instead = "aws-lc-rs", reason = "no post-quantum key exchange" },
]

[sources]
unknown-registry = "deny"
unknown-git = "deny"
```

### `justfile`

```just
# The same checks that CI runs.
ci: format clippy test deny

format:
    cargo fmt --all --check

clippy:
    cargo clippy --workspace --all-targets --locked -- -D warnings

test:
    cargo nextest run --workspace --locked
    cargo test --workspace --doc --locked

deny:
    cargo deny check

# Run after you change a route or a schema, and commit the result.
openapi:
    UPDATE_OPENAPI=1 cargo test --test openapi
```

### `.gitignore`

```text
/target
*.env
.env.*
!.env.example
.dev.vars*
.wrangler/
```

## Code

### `src/main.rs`

```rust
use std::{net::Ipv4Addr, time::Duration};

use anyhow::Context;
use api::config::Config;
use tokio::{
    net::TcpListener,
    signal::unix::{SignalKind, signal},
    sync::oneshot,
    time::sleep,
};
use tracing_subscriber::EnvFilter;

/// Longer than a request may take, and shorter than the 10 seconds that Docker waits.
const SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(8);

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(filter)
        .init();

    let config = Config::from_env()?;
    // Hosts stop a container with SIGTERM; Ctrl+C sends SIGINT.
    let mut terminate = signal(SignalKind::terminate()).context("SIGTERM handler")?;
    let (stopping, stopped) = oneshot::channel();
    let shutdown = async move {
        tokio::select! {
            _ = terminate.recv() => {}
            _ = tokio::signal::ctrl_c() => {}
        }
        tracing::info!("shutting down");
        let _ = stopping.send(());
    };
    // Somebody who sends half a request would keep the process open.
    let too_long = async move {
        let _ = stopped.await;
        sleep(SHUTDOWN_TIMEOUT).await;
    };

    let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, config.port)).await?;
    tracing::info!(address = %listener.local_addr()?, "listening");
    let router = api::app();
    let server = axum::serve(listener, router).with_graceful_shutdown(shutdown);
    tokio::select! {
        result = server.into_future() => result?,
        () = too_long => tracing::warn!("closed the connections that did not end"),
    }
    // A return would wait for the work of `spawn_blocking`, for as long as it takes.
    std::process::exit(0)
}
```

### `src/lib.rs`

````rust
//! The HTTP application, separate from `main` so that tests can call it.

pub mod clock;
pub mod config;
pub mod error;
pub mod guard;

use axum::{Router, routing::get};
use utoipa::{OpenApi as _, openapi::OpenApi};
use utoipa_axum::router::OpenApiRouter;

/// Takes the title and the version from `Cargo.toml`.
#[derive(utoipa::OpenApi)]
struct Document;

fn routes() -> OpenApiRouter {
    OpenApiRouter::with_openapi(Document::openapi()).nest("/api", clock::router())
}

/// Describes the routes, without starting anything.
///
/// ```
/// assert!(api::openapi().paths.paths.contains_key("/api/clock/{area}/{city}"));
/// ```
pub fn openapi() -> OpenApi {
    routes().into_openapi()
}

/// Builds the router that `main` serves and that tests call.
pub fn app() -> Router {
    let (router, _) = routes().split_for_parts();
    let router = router.route("/health", get(|| async { "ok" }));
    // axum already limits request bodies to 2 MB.
    guard::protect(router, guard::REQUEST_TIMEOUT)
}
````

### `src/config.rs`

```rust
//! Settings from the environment, read once at startup.

use std::env;

use anyhow::Context;

pub struct Config {
    pub port: u16,
}

impl Config {
    /// Fails at startup, instead of on the first request that needs the value.
    pub fn from_env() -> anyhow::Result<Self> {
        let port = env::var("PORT").unwrap_or_else(|_| "8080".to_owned());
        Ok(Self {
            port: port.parse().context("PORT must be a port number")?,
        })
    }
}
```

### `src/error.rs`

```rust
//! The error type that every handler returns.

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("{0} was not found")]
    NotFound(&'static str),
    #[error("{0}")]
    Invalid(&'static str),
    #[error("the request comes from another site")]
    AnotherSite,
    #[error("the request took too long")]
    TooSlow,
    #[error("internal error")]
    Internal(#[from] anyhow::Error),
}

#[derive(Serialize, ToSchema)]
pub struct ErrorBody {
    /// Stable identifier that a client can match on.
    pub code: &'static str,
    pub message: String,
}

impl ErrorBody {
    /// For the errors that axum answers by itself. Its own text can repeat what the client sent.
    pub fn of(status: StatusCode) -> Self {
        let (code, message) = match status {
            StatusCode::UNAUTHORIZED => ("logged_out", "log in first"),
            StatusCode::FORBIDDEN => ("forbidden", "this is not allowed"),
            StatusCode::CONFLICT => ("conflict", "the data changed, load it again"),
            StatusCode::TOO_MANY_REQUESTS => ("too_many", "too many requests, wait a little"),
            StatusCode::NOT_FOUND => ("not_found", "this address was not found"),
            StatusCode::METHOD_NOT_ALLOWED => ("method_not_allowed", "this method is not allowed"),
            StatusCode::PAYLOAD_TOO_LARGE => ("too_large", "the body is too large"),
            StatusCode::UNSUPPORTED_MEDIA_TYPE => ("not_json", "the body must be JSON"),
            StatusCode::UNPROCESSABLE_ENTITY => {
                ("invalid", "a field is missing or has another type")
            }
            _ if status.is_client_error() => ("bad_request", "the request is not valid"),
            _ => ("internal", "internal error"),
        };
        Self {
            code,
            message: message.to_owned(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code) = match &self {
            Self::NotFound(_) => (StatusCode::NOT_FOUND, "not_found"),
            Self::Invalid(_) => (StatusCode::UNPROCESSABLE_ENTITY, "invalid"),
            Self::AnotherSite => (StatusCode::FORBIDDEN, "another_site"),
            // Not 408, which lets a browser send the same request again.
            Self::TooSlow => (StatusCode::SERVICE_UNAVAILABLE, "too_slow"),
            Self::Internal(error) => {
                // The cause goes to the log; the client only sees "internal error".
                tracing::error!(error = format!("{error:#}"), "request failed");
                (StatusCode::INTERNAL_SERVER_ERROR, "internal")
            }
        };
        let message = self.to_string();
        (status, Json(ErrorBody { code, message })).into_response()
    }
}
```

### `src/guard.rs`

```rust
//! What happens around every request: a line in the log, a time limit, and a check of the origin.

use std::{
    any::Any,
    time::{Duration, Instant},
};

use anyhow::anyhow;
use axum::{
    Json, Router,
    extract::{MatchedPath, Request, State},
    http::{
        HeaderValue, Method,
        header::{
            CACHE_CONTROL, CONTENT_ENCODING, CONTENT_LENGTH, CONTENT_TYPE, HOST, ORIGIN, UPGRADE,
        },
    },
    middleware::{self, Next},
    response::{IntoResponse, Response},
};
use tokio::time::timeout;
use tower_http::{catch_panic::CatchPanicLayer, set_header::SetResponseHeaderLayer};
use tracing::Instrument;

use crate::error::{ApiError, ErrorBody};

/// The browser waits 10 seconds, and Docker waits the same for a container to stop.
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(7);

/// Protects the routes of `router`. Routes that need more time have their own router and limit:
/// `app().merge(protect(slow_routes, limit))`.
pub fn protect(router: Router, limit: Duration) -> Router {
    router
        .layer(CatchPanicLayer::custom(answer_panic))
        .layer(middleware::from_fn_with_state(limit, guard))
        // Cloudflare would keep /api/me/export.csv for two hours, and give it to another person.
        // A route with public data sets another value.
        .layer(SetResponseHeaderLayer::if_not_present(
            CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        ))
}

async fn guard(State(limit): State<Duration>, request: Request, next: Next) -> Response {
    let start = Instant::now();
    // The route has no identifier and no text of a person, as the address can have.
    let route = request.extensions().get::<MatchedPath>();
    let span = tracing::info_span!(
        "request",
        method = %request.method(),
        route = route.map(MatchedPath::as_str),
    );
    let response = if from_another_site(&request) {
        ApiError::AnotherSite.into_response()
    } else {
        timeout(limit, next.run(request))
            .instrument(span.clone())
            .await
            .unwrap_or_else(|_| ApiError::TooSlow.into_response())
    };
    let response = with_error_body(response);
    let (status, seconds) = (response.status().as_u16(), start.elapsed().as_secs_f64());
    span.in_scope(|| tracing::info!(status, seconds, "answered"));
    response
}

/// A form or a script on another site that acts with the cookies of the person.
fn from_another_site(request: &Request) -> bool {
    let headers = request.headers();
    let reads = [Method::GET, Method::HEAD, Method::OPTIONS].contains(request.method());
    // A WebSocket starts with GET, and can change data.
    if reads && !headers.contains_key(UPGRADE) {
        return false;
    }
    if let Some(site) = headers.get("sec-fetch-site") {
        return site != "same-origin" && site != "none";
    }
    // An old browser sends only the origin. A program that is not a browser sends neither.
    let host = headers.get(HOST).and_then(|host| host.to_str().ok());
    headers.get(ORIGIN).is_some_and(|origin| {
        let origin = origin.to_str().ok().and_then(|text| text.split_once("://"));
        origin.is_none_or(|(_, origin)| Some(origin) != host)
    })
}

/// Without an answer, the connection would close, and the log would not name the route.
fn answer_panic(cause: Box<dyn Any + Send>) -> Response {
    let text = cause.downcast_ref::<&str>().copied();
    let text = text.or_else(|| cause.downcast_ref::<String>().map(String::as_str));
    ApiError::Internal(anyhow!("panic: {}", text.unwrap_or("unknown"))).into_response()
}

/// axum answers some errors as text, or with nothing. The contract promises `ErrorBody` in each one.
fn with_error_body(mut response: Response) -> Response {
    let status = response.status();
    let kind = response.headers().get(CONTENT_TYPE);
    let kind = kind.and_then(|kind| kind.to_str().ok()?.split(';').next());
    // Your own answer stays, also with `; charset=utf-8`, or as `application/problem+json`.
    let json = kind.is_some_and(|kind| kind.trim().ends_with("json"));
    if json || !(status.is_client_error() || status.is_server_error()) {
        return response;
    }
    let (parts, body) = Json(ErrorBody::of(status)).into_response().into_parts();
    *response.body_mut() = body;
    // The others stay, such as `Retry-After`.
    response.headers_mut().remove(CONTENT_LENGTH);
    response.headers_mut().remove(CONTENT_ENCODING);
    response.headers_mut().extend(parts.headers);
    response
}
```

### `src/clock.rs`

```rust
//! Example feature. Each feature is one module with its own routes, types, and tests.

use axum::{Json, extract::Path};
use jiff::{Timestamp, tz::TimeZone};
use serde::Serialize;
use utoipa::ToSchema;
use utoipa_axum::{router::OpenApiRouter, routes};

use crate::error::{ApiError, ErrorBody};

pub fn router() -> OpenApiRouter {
    OpenApiRouter::new().routes(routes!(current_time))
}

#[derive(Serialize, ToSchema)]
pub struct CurrentTime {
    pub time_zone: String,
    // utoipa does not know jiff 1.x, so the schema is written by hand.
    #[schema(value_type = String, format = DateTime)]
    pub now: Timestamp,
    /// Offset from UTC, in seconds.
    pub offset_seconds: i32,
}

/// Current time in an IANA time zone.
#[utoipa::path(
    get,
    path = "/clock/{area}/{city}",
    params(("area" = String, Path), ("city" = String, Path)),
    responses(
        (status = 200, description = "The current time", body = CurrentTime),
        (status = 404, description = "Unknown time zone", body = ErrorBody),
    ),
)]
async fn current_time(
    Path((area, city)): Path<(String, String)>,
) -> Result<Json<CurrentTime>, ApiError> {
    let time_zone = format!("{area}/{city}");
    Ok(Json(time_in(time_zone, Timestamp::now())?))
}

fn time_in(time_zone: String, now: Timestamp) -> Result<CurrentTime, ApiError> {
    let zone = TimeZone::get(&time_zone).map_err(|_| ApiError::NotFound("time zone"))?;
    Ok(CurrentTime {
        time_zone,
        now,
        offset_seconds: zone.to_offset(now).seconds(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uses_the_offset_of_the_zone() {
        let time = time_in("America/Sao_Paulo".to_owned(), Timestamp::UNIX_EPOCH).unwrap();
        assert_eq!(time.offset_seconds, -3 * 60 * 60);
    }
}
```

## Tests

### `tests/http.rs`

```rust
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

async fn get(path: &str) -> (StatusCode, Vec<u8>) {
    let request = Request::get(path).body(Body::empty()).unwrap();
    let response = api::app().oneshot(request).await.unwrap();
    let status = response.status();
    // Without it, Cloudflare can keep the answer and give it to another person.
    assert_eq!(response.headers()["cache-control"], "no-store", "{path}");
    let body = response.into_body().collect().await.unwrap().to_bytes();
    (status, body.to_vec())
}

#[tokio::test]
async fn health_is_ok() {
    assert_eq!(get("/health").await, (StatusCode::OK, b"ok".to_vec()));
}

#[tokio::test]
async fn returns_the_time_of_a_zone() {
    let (status, body) = get("/api/clock/America/Sao_Paulo").await;
    let body: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["time_zone"], "America/Sao_Paulo");
}

#[tokio::test]
async fn unknown_zone_is_a_json_404() {
    let (status, body) = get("/api/clock/Nowhere/Town").await;
    let body: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "not_found");
}

#[tokio::test]
async fn unknown_address_is_a_json_404() {
    let (status, body) = get("/api/missing.csv").await;
    let body: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "not_found");
}
```

### `tests/guard.rs`

```rust
use std::{future::pending, time::Duration};

use api::guard::protect;
use axum::{
    Json, Router,
    body::Body,
    http::{
        Method, Request, Response, StatusCode,
        header::{CONTENT_ENCODING, CONTENT_LENGTH, CONTENT_TYPE, RETRY_AFTER},
    },
    routing::{get, post},
};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

const LIMIT: Duration = Duration::from_millis(50);

async fn panics() {
    panic!("a mistake in the code");
}

/// Routes that go wrong, with the protection of the application.
async fn send(request: Request<Body>) -> Response<Body> {
    let headers = [
        (CONTENT_ENCODING, "gzip"),
        (CONTENT_LENGTH, "3"),
        (RETRY_AFTER, "9"),
    ];
    let json = [(CONTENT_TYPE, "application/json; charset=utf-8")];
    let own = r#"{"code":"already_paid","message":"this order is paid"}"#;
    let router = Router::new()
        .route("/panics", get(panics))
        .route("/hangs", get(pending::<()>))
        .route("/number", post(|Json(_): Json<u8>| async { "ok" }))
        .route("/proxy", get((StatusCode::BAD_GATEWAY, headers, "bad")))
        .route("/own", get((StatusCode::CONFLICT, json, own)))
        .route("/empty", get(StatusCode::TOO_MANY_REQUESTS))
        .route("/works", get("ok").post("ok"));
    protect(router, LIMIT).oneshot(request).await.unwrap()
}

/// The status, and the `code` of an answer that must have the shape of the contract.
async fn error(request: Request<Body>) -> (StatusCode, String) {
    let response = send(request).await;
    let status = response.status();
    assert_eq!(response.headers()["cache-control"], "no-store");
    let length = response.headers().get(CONTENT_LENGTH).cloned();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    assert!(length.is_none_or(|length| length == body.len().to_string()));
    let body: Value = serde_json::from_slice(&body).unwrap();
    assert!(body["message"].is_string());
    (status, body["code"].as_str().unwrap().to_owned())
}

fn read(path: &str) -> Request<Body> {
    Request::get(path).body(Body::empty()).unwrap()
}

#[tokio::test]
async fn a_panic_is_a_500() {
    let expected = (StatusCode::INTERNAL_SERVER_ERROR, "internal".to_owned());
    assert_eq!(error(read("/panics")).await, expected);
}

#[tokio::test]
async fn a_request_that_takes_too_long_is_a_503() {
    let expected = (StatusCode::SERVICE_UNAVAILABLE, "too_slow".to_owned());
    assert_eq!(error(read("/hangs")).await, expected);
}

#[tokio::test]
async fn an_error_of_axum_has_the_shape_of_the_contract() {
    let number = |kind: &str, body: &str| {
        let request = Request::post("/number").header(CONTENT_TYPE, kind);
        request.body(Body::from(body.to_owned())).unwrap()
    };
    let large = "1".repeat(3_000_000);
    for (request, status, code) in [
        (read("/nowhere"), 404, "not_found"),
        (read("/number"), 405, "method_not_allowed"),
        (number("application/json", "?"), 400, "bad_request"),
        (number("application/json", &large), 413, "too_large"),
        (number("application/json", "\"text\""), 422, "invalid"),
        (number("text/plain", "1"), 415, "not_json"),
        (read("/proxy"), 502, "internal"),
        (read("/own"), 409, "already_paid"),
        (read("/empty"), 429, "too_many"),
    ] {
        let answer = error(request).await;
        assert_eq!((answer.0.as_u16(), answer.1.as_str()), (status, code));
    }
    let response = send(read("/proxy")).await;
    assert_eq!(response.headers()[RETRY_AFTER], "9");
    assert!(!response.headers().contains_key(CONTENT_ENCODING));
}

#[tokio::test]
async fn refuses_a_change_from_another_site() {
    for (method, headers, allowed) in [
        (Method::POST, &[("sec-fetch-site", "same-origin")][..], true),
        (Method::POST, &[("sec-fetch-site", "cross-site")], false),
        // Another subdomain of the same domain.
        (Method::POST, &[("sec-fetch-site", "same-site")], false),
        // A program, and not a browser.
        (Method::POST, &[], true),
        // An old browser.
        (Method::POST, &[("origin", "https://example.com")], true),
        (Method::POST, &[("origin", "https://other.com")], false),
        (Method::POST, &[("origin", "null")], false),
        (Method::GET, &[("sec-fetch-site", "cross-site")], true),
        (
            Method::GET,
            &[("sec-fetch-site", "cross-site"), ("upgrade", "websocket")],
            false,
        ),
    ] {
        let mut request = Request::builder().method(method).uri("/works");
        request = request.header("host", "example.com");
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let response = send(request.body(Body::empty()).unwrap()).await;
        let expected = if allowed { 200 } else { 403 };
        assert_eq!(response.status().as_u16(), expected, "{headers:?}");
    }
}
```

### `tests/openapi.rs`

```rust
//! Fails when `openapi.json` is stale. `just openapi` updates it.

use std::{env, fs};

const PATH: &str = "openapi.json";

#[test]
fn committed_document_is_current() {
    let current = api::openapi().to_pretty_json().unwrap() + "\n";
    if env::var_os("UPDATE_OPENAPI").is_some() {
        fs::write(PATH, &current).unwrap();
    }
    let committed = fs::read_to_string(PATH).unwrap_or_default();
    assert!(
        committed == current,
        "openapi.json is stale; run `just openapi`"
    );
}
```

## CI

### `.github/workflows/ci.yml`

```yaml
name: CI

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Install the pinned Rust version
        run: rustup toolchain install
      - uses: Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0 # v2.9.3
      - uses: taiki-e/install-action@f3a5dec8ce3745cc672898b7480dc5425573cb87 # v2.91.8
        with:
          tool: cargo-nextest@0.9.154,cargo-deny@0.22.3
      - run: cargo fmt --all --check
      - run: cargo clippy --workspace --all-targets --locked -- -D warnings
      - run: cargo nextest run --workspace --locked
      - run: cargo test --workspace --doc --locked
      - run: cargo deny check

  image:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - run: docker build --platform linux/amd64 --tag api .

  secret-scan:
    name: Secret scan
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: Checkout with the whole history
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false

      - name: Reject secrets in the code and its history
        run: >-
          docker run --rm --network none --volume "$PWD:/repo:ro"
          ghcr.io/betterleaks/betterleaks:v2.0.3@sha256:71cbc4c4a4e5778ee99f178c0ddd1cfd5c7df2619c95b159fe3514e0dab27cf3
          git /repo --redact
```

## Image

The same image runs on your own server and on Cloudflare Containers.

### `Dockerfile`

```dockerfile
# syntax=docker/dockerfile:1
FROM rust:1-slim-trixie AS build
WORKDIR /src
# Installs the version pinned in rust-toolchain.toml.
COPY rust-toolchain.toml .
RUN rustup toolchain install
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked && cp target/release/api /api

# Has CA certificates and time zones, but no shell. Runs as a non-root user.
FROM gcr.io/distroless/cc-debian13:nonroot
COPY --from=build /api /api
EXPOSE 8080
ENTRYPOINT ["/api"]
```

### `.dockerignore`

```text
*.env
.env.*
.dev.vars*
.git
.wrangler
target
```

## Your own server

The default. Follow [Your own server](../targets/own-server.md): it has the steps for the tunnel, and what
you have to keep up to date.

### `compose.yaml`

```yaml
# Names the containers and the volumes. Each project on a server needs its own.
name: my-app

services:
  # No port is open: only the tunnel reaches the API, at http://api:8080.
  api:
    build: .
    restart: unless-stopped
    # Longer than the longest request, or a deploy cuts it.
    stop_grace_period: 30s
    environment:
      RUST_LOG: info
    read_only: true
    tmpfs: /tmp
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    logging:
      options: { max-size: 10m, max-file: "5" }

  tunnel:
    image: cloudflare/cloudflared:2026.12.2@sha256:1984c699f48667554b8249e4f4953bf3d217ec20a9f6974a3770fb79712087e4
    command: tunnel --no-autoupdate run
    restart: unless-stopped
    # TUNNEL_TOKEN=<token>. Keep it out of the repository.
    env_file: tunnel.env
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    logging:
      options: { max-size: 10m, max-file: "5" }
```

## Cloudflare Containers

The next step, when nobody can operate a server. Read
[Cloudflare Containers](../targets/cloudflare-containers.md) first: it has the limits, the cost, and the
beta status of the scheduling policy used here. Skip these two files when the API runs on your own server.

Deploy with `npx wrangler@4.173.1 deploy`. It needs Docker, Node.js 22.19 or
later, and the Workers Paid plan.

### `wrangler.jsonc`

```jsonc
{
  "name": "api",
  "main": "worker/index.ts",
  "compatibility_date": "2026-12-06",
  "observability": { "enabled": true },
  "containers": [
    {
      "class_name": "Api",
      "scheduling_policy": "durable_object",
      "images": { "base": { "dockerfile": "./Dockerfile" } },
    },
  ],
  "durable_objects": {
    "bindings": [{ "name": "API", "class_name": "Api" }],
  },
  "exports": {
    "Api": { "type": "durable-object", "storage": "sqlite" },
  },
}
```

### `worker/index.ts`

```ts
// Receives every request and forwards it to a container that runs the Rust API.
import { DurableObject } from "cloudflare:workers";

interface Env {
  API: DurableObjectNamespace<Api>;
}

const PORT = 8080;
// Containers do not scale on their own. Each name is one instance.
const INSTANCES = 2;
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
// Longer than the longest request, or a deploy cuts it.
const STOP_TIMEOUT_MS = 15 * 1000;
const SIGTERM = 15;

export class Api extends DurableObject<Env> {
  private isReady = false;
  private starting: Promise<void> | undefined;

  async fetch(request: Request): Promise<Response> {
    // A deploy creates this object again, so its first request looks at the image too.
    if (!this.isReady || !this.ctx.container!.running) {
      // Concurrent requests share one startup. A failed one can be tried again.
      this.starting ??= this.start().finally(() => {
        this.starting = undefined;
      });
      await this.starting;
    }

    const url = new URL(request.url);
    url.protocol = "http:";
    return this.ctx
      .container!.getTcpPort(PORT)
      .fetch(new Request(url, request));
  }

  private async start(): Promise<void> {
    const container = this.ctx.container!;
    this.isReady = false;
    await this.stopPreviousVersion();
    if (!container.running) {
      container.start({
        image: container.images.base,
        instance: "lite",
        env: { PORT: String(PORT) },
        // Set to true when the API calls a database or another service.
        enableInternet: false,
      });
    }
    await container.setInactivityTimeout(IDLE_TIMEOUT_MS);

    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        const response = await container
          .getTcpPort(PORT)
          .fetch("http://container/health", {
            signal: AbortSignal.timeout(1000),
          });
        await response.body?.cancel();
        if (response.ok) {
          this.isReady = true;
          return;
        }
      } catch {
        // The process is not listening yet.
      }
      await scheduler.wait(200);
    }
    throw new Error("The API did not become ready");
  }

  /** Cloudflare does not replace a container that is running, so a deploy needs this. */
  private async stopPreviousVersion(): Promise<void> {
    const container = this.ctx.container!;
    let info = await container.inspect();
    // The image is empty while a container starts.
    for (let attempt = 0; info?.image === "" && attempt < 50; attempt++) {
      await scheduler.wait(200);
      info = await container.inspect();
    }
    if (!info || info.image === container.images.base) return;
    // It can be the right version, so nothing stops it. The next request looks again.
    if (info.image === "") throw new Error("The container is still starting");

    container.signal(SIGTERM);
    await Promise.race([
      container.monitor().catch(() => {}),
      scheduler.wait(STOP_TIMEOUT_MS),
    ]);
    if (container.running) await container.destroy();
  }
}

export default {
  fetch(request, env) {
    const instance = Math.floor(Math.random() * INSTANCES);
    return env.API.getByName(`api-${instance}`).fetch(request);
  },
} satisfies ExportedHandler<Env>;
```
