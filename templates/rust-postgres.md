---
title: "Template: Rust with Postgres"
version: "4.11.0"
updated: "2026-12-30"
tier: 2
---

# Rust with Postgres Template

Adds a database to the [Rust API template](rust-api.md) with sqlx. CI runs the tests on
this page against a real Postgres.

1. Add the crates:

   ```sh
   cargo add sqlx@0.9.1 --no-default-features --features macros,migrate,postgres,runtime-tokio,tls-rustls-aws-lc-rs
   cargo add jiff-sqlx@1.0.0 --features postgres
   ```

2. Create the files below, and make the [changes](#changes) to the files of the API.
3. Install the command-line tool. These features need no OpenSSL on your computer:

   ```bash
   cargo install --locked sqlx-cli@0.9.1 --no-default-features --features postgres,rustls,sqlx-toml
   ```

4. Set `DATABASE_URL` in the environment. Run `cargo sqlx migrate run` and then
   `cargo sqlx prepare`, and commit the `.sqlx` directory.
5. Run `just openapi`, because the API has new routes.

sqlx checks every `query!` against a real schema at compile time. It reads the schema from
`DATABASE_URL`, or from `.sqlx` when there is no database, as in the image build. Run
`cargo sqlx prepare` again after you change a query or a migration. This also applies to
`just openapi`, and to `pnpm contract` when the repository has a React app.

The connection uses `aws-lc-rs` for TLS, which offers the
[post-quantum key exchange](../stack/security.md#post-quantum-key-exchange). The shorter
feature, `tls-rustls`, means `ring`, which does not.

## The address of the database

Outside your own computer, the address ends with `?sslmode=verify-full`, and the API does not start without it.
Without the parameter, sqlx sends the password and the data as plain text to a server that offers no TLS. With
`require`, it accepts any certificate, so another server can pretend to be the database.

- **Neon** and other services with a public certificate need nothing else.
- **A server with your own certificate authority:** add `&sslrootcert=/path/to/ca.pem`.
- **A private network without TLS,** such as the containers of one machine: add the host to `PRIVATE_HOSTS` in
  `src/db.rs`, and record why. Whoever can read that network can read the data.

In CI, start a Postgres service, set `DATABASE_URL`, run `cargo sqlx migrate run` before
clippy, and add `cargo sqlx prepare --check` so that a stale `.sqlx` fails.

On Cloudflare Containers, store the URL with `npx wrangler@4.173.1 secret put DATABASE_URL`
(Node.js 22.19 or later),
pass it in the `env` of `container.start()`, and set `enableInternet` to `true`.

With Neon, use the direct connection string. The process keeps its own pool. The migration lock and the time limit of a
query do not work through a transaction pooler.

**A query has 7 seconds,** as a request, and then Postgres ends it. Without a limit, five slow queries keep the five
connections, and every other request fails until they end. A background job that needs more runs
`set local statement_timeout = '30s'` in its transaction. Migrations have no limit.

## Code

### `migrations/0001_notes.sql`

```sql
create table notes (
    id bigint generated always as identity primary key,
    text text not null check (char_length(text) between 1 and 500),
    idempotency_key text unique,
    created_at timestamptz not null default now()
);
```

### `build.rs`

```rust
// `sqlx::migrate!` embeds the migrations, so a new one must start a new build.
fn main() {
    println!("cargo:rerun-if-changed=migrations");
}
```

### `src/db.rs`

```rust
//! The Postgres pool, created once at startup.

use std::time::Duration;

use anyhow::{Context, ensure};
use sqlx::{
    ConnectOptions, PgPool,
    postgres::{PgConnectOptions, PgPoolOptions, PgSslMode},
};

use crate::guard::REQUEST_TIMEOUT;

// sqlx keeps the brackets of `@[::1]`, and `?host=::1` has none.
const LOCAL_HOSTS: [&str; 4] = ["localhost", "127.0.0.1", "[::1]", "::1"];
/// Hosts of a private network without TLS. Record the reason for each one.
const PRIVATE_HOSTS: &[&str] = &[];

/// Refuses a connection that somebody on the way could read or answer.
fn read_options(url: &str) -> anyhow::Result<PgConnectOptions> {
    // sqlx writes a parameter that it does not know to the log. The end of a password with `?` would be one.
    let parameters = url.split_once('?').map(|(_, parameters)| parameters);
    ensure!(
        !parameters.is_some_and(|parameters| parameters.contains('@')),
        "write `?` as %3F and `@` as %40 in the password and the parameters of DATABASE_URL"
    );
    let options: PgConnectOptions = url.parse().context("read DATABASE_URL")?;
    let host = options.get_host();
    let hostaddr = has_hostaddr(&options);
    let trusted = !hostaddr
        && (host.starts_with('/') || LOCAL_HOSTS.contains(&host) || PRIVATE_HOSTS.contains(&host));
    ensure!(
        trusted || matches!(options.get_ssl_mode(), PgSslMode::VerifyFull),
        "add sslmode=verify-full to DATABASE_URL{}",
        if hostaddr {
            ", or remove hostaddr and PGHOSTADDR"
        } else {
            ""
        }
    );
    Ok(options)
}

/// With `hostaddr`, in the address or in `PGHOSTADDR`, sqlx connects there, and `get_host` still says `localhost`.
fn has_hostaddr(options: &PgConnectOptions) -> bool {
    // Only the address that sqlx writes shows it, and that stops the program when a user or a host is not usual.
    let options = options.clone().username("user").host("host");
    let url = options.to_url_lossy();
    url.query_pairs().any(|(key, _)| key == "hostaddr")
}

pub async fn connect(url: &str) -> anyhow::Result<PgPool> {
    migrate(url).await?;
    // Without it, a query goes on after its request ended, and keeps its connection.
    let limit = [("statement_timeout", REQUEST_TIMEOUT.as_millis())];
    PgPoolOptions::new()
        // Every instance has its own pool; keep the sum below the database limit.
        .max_connections(5)
        .acquire_timeout(Duration::from_secs(3))
        .connect_with(read_options(url)?.options(limit))
        .await
        .context("connect to Postgres")
}

/// Changes the tables, without the limit of a query, because a large table can take minutes.
async fn migrate(url: &str) -> anyhow::Result<()> {
    let owner = PgPool::connect_with(read_options(url)?)
        .await
        .context("connect to Postgres")?;
    // sqlx takes a lock, so instances that start together do not collide.
    let mut migrations = sqlx::migrate!();
    // After a rollback, the database has a migration that this version does not know.
    migrations.set_ignore_missing(true);
    migrations.run(&owner).await.context("apply migrations")?;
    owner.close().await;
    Ok(())
}
```

### `src/notes.rs`

```rust
//! Example feature that stores data in Postgres.

use anyhow::Context;
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use utoipa::ToSchema;
use utoipa_axum::{router::OpenApiRouter, routes};

use crate::error::{ApiError, ErrorBody};

pub fn router() -> OpenApiRouter<PgPool> {
    OpenApiRouter::new()
        .routes(routes!(create_note))
        .routes(routes!(read_note))
}

#[derive(Deserialize, ToSchema)]
pub struct NewNote {
    pub text: String,
}

#[derive(Serialize, ToSchema)]
pub struct Note {
    pub id: i64,
    pub text: String,
    #[schema(value_type = String, format = DateTime)]
    pub created_at: Timestamp,
}

// sqlx has no jiff support of its own, so the row uses the jiff-sqlx type.
struct Row {
    id: i64,
    text: String,
    created_at: jiff_sqlx::Timestamp,
}

impl From<Row> for Note {
    fn from(row: Row) -> Self {
        Self {
            id: row.id,
            text: row.text,
            created_at: row.created_at.to_jiff(),
        }
    }
}

/// The same key in every attempt of one request, so that a repetition saves nothing.
fn idempotency_key(headers: &HeaderMap) -> Result<Option<&str>, ApiError> {
    let Some(key) = headers.get("idempotency-key") else {
        return Ok(None);
    };
    match key.to_str() {
        Ok(key) if (1..=100).contains(&key.len()) => Ok(Some(key)),
        _ => Err(ApiError::Invalid("Idempotency-Key is not valid")),
    }
}

/// Create a note.
#[utoipa::path(
    post,
    path = "/notes",
    params(("Idempotency-Key" = Option<String>, Header)),
    request_body = NewNote,
    responses((status = 201, body = Note), (status = 422, body = ErrorBody)),
)]
async fn create_note(
    State(pool): State<PgPool>,
    headers: HeaderMap,
    Json(input): Json<NewNote>,
) -> Result<(StatusCode, Json<Note>), ApiError> {
    let text = input.text.trim();
    // Postgres cannot store the character NUL in a text.
    if text.is_empty() || text.chars().count() > 500 || text.contains('\0') {
        return Err(ApiError::Invalid(
            "text must have 1 to 500 characters, without NUL",
        ));
    }
    let key = idempotency_key(&headers)?;
    // The key and the note are one row, so they are saved together. When two equal requests
    // arrive at the same time, the second one waits here for the first.
    let new = sqlx::query_as!(
        Row,
        r#"insert into notes (text, idempotency_key) values ($1, $2)
           on conflict (idempotency_key) do nothing
           returning id, text, created_at as "created_at: jiff_sqlx::Timestamp""#,
        text,
        key,
    )
    .fetch_optional(&pool)
    .await
    .context("insert note")?;
    let row = match new {
        Some(row) => row,
        None => sqlx::query_as!(
            Row,
            r#"select id, text, created_at as "created_at: jiff_sqlx::Timestamp"
               from notes where idempotency_key = $1"#,
            key,
        )
        .fetch_one(&pool)
        .await
        .context("select the note of a repeated request")?,
    };
    if row.text != text {
        return Err(ApiError::Invalid("Idempotency-Key was used for other data"));
    }
    Ok((StatusCode::CREATED, Json(row.into())))
}

/// Read a note.
#[utoipa::path(
    get,
    path = "/notes/{id}",
    params(("id" = i64, Path)),
    responses((status = 200, body = Note), (status = 404, body = ErrorBody)),
)]
async fn read_note(
    State(pool): State<PgPool>,
    Path(id): Path<i64>,
) -> Result<Json<Note>, ApiError> {
    let row = sqlx::query_as!(
        Row,
        r#"select id, text, created_at as "created_at: jiff_sqlx::Timestamp"
           from notes where id = $1"#,
        id,
    )
    .fetch_optional(&pool)
    .await
    .context("select note")?
    .ok_or(ApiError::NotFound("note"))?;
    Ok(Json(row.into()))
}
```

A client that gets no answer sends the request again. With the same `Idempotency-Key`, it gets the note that the
first request saved, and there is no second note. The jobs in
[Cloudflare Queues](cloudflare-queues.md) send this header. When the API has users, make the key unique for each
one, `unique (user_id, idempotency_key)`: otherwise a person could read the note of another one with a guessed key.
Start from [Data of each person](#data-of-each-person).

## Changes

Remove the lines with `-`, and add the lines with `+`. CI applies these blocks too.

### Change `src/lib.rs`

```diff
 pub mod config;
+pub mod db;
 pub mod error;
 pub mod guard;
+pub mod notes;
@@
 use axum::{Router, routing::get};
+use sqlx::PgPool;
@@
-fn routes() -> OpenApiRouter {
-    OpenApiRouter::with_openapi(Document::openapi()).nest("/api", clock::router())
+fn routes() -> OpenApiRouter<PgPool> {
+    let api = notes::router().merge(clock::router().with_state(()));
+    OpenApiRouter::with_openapi(Document::openapi()).nest("/api", api)
 }
@@
-pub fn app() -> Router {
-    let (router, _) = routes().split_for_parts();
+pub fn app(pool: PgPool) -> Router {
+    let (router, _) = routes().with_state(pool).split_for_parts();
```

### Change `src/config.rs`

```diff
     pub port: u16,
+    pub database_url: String,
@@
             port: port.parse().context("PORT must be a port number")?,
+            database_url: env::var("DATABASE_URL").context("DATABASE_URL is missing")?,
```

### Change `src/main.rs`

```diff
-use api::config::Config;
+use api::{config::Config, db};
@@
-    let router = api::app();
+    let pool = db::connect(&config.database_url).await?;
+    let router = api::app(pool);
```

### Change `compose.yaml`

On [your own server](../targets/own-server.md), write `DATABASE_URL=<address>` to `api.env`, which only you may
read. Git and Docker ignore it, like every `*.env` file.

```diff
       RUST_LOG: info
+    env_file: api.env
```

### Change `tests/http.rs`

These tests do not use the database, so their pool never connects.

```diff
 use serde_json::Value;
+use sqlx::postgres::PgPoolOptions;
 use tower::ServiceExt;
@@
-    let response = api::app().oneshot(request).await.unwrap();
+    let pool = PgPoolOptions::new()
+        .connect_lazy("postgres://localhost")
+        .unwrap();
+    let response = api::app(pool).oneshot(request).await.unwrap();
```

## Tests

### `tests/db.rs`

```rust
use std::{env, process::Command};

use sqlx::{ConnectOptions, PgPool};

#[sqlx::test]
async fn the_previous_version_starts_after_a_newer_migration(pool: PgPool) {
    sqlx::query(
        "insert into _sqlx_migrations (version, description, success, checksum, execution_time) \
         values (9999, 'from a newer version', true, '', 0)",
    )
    .execute(&pool)
    .await
    .unwrap();
    let url = pool.connect_options().to_url_lossy();
    api::db::connect(url.as_str()).await.unwrap();
}

#[tokio::test]
async fn a_remote_database_needs_a_verified_certificate() {
    for parameters in [
        "",
        "?sslmode=prefer",
        "?sslmode=require",
        "?sslmode=verify-ca",
    ] {
        let url = format!("postgres://user:postgres@db.example.com/app{parameters}");
        let error = api::db::connect(&url).await.unwrap_err();
        assert!(error.to_string().contains("sslmode=verify-full"), "{error}");
    }
}

#[sqlx::test]
async fn a_query_ends_with_the_time_of_its_request(pool: PgPool) {
    let url = pool.connect_options().to_url_lossy();
    let pool = api::db::connect(url.as_str()).await.unwrap();
    let limit: String = sqlx::query_scalar("show statement_timeout")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(limit, "7s");
}

#[tokio::test]
async fn a_password_with_a_question_mark_does_not_reach_the_log() {
    // The password is `12?end`.
    let url = ["postgres://user:12", "end@localhost/app"].join("?");
    let error = api::db::connect(&url).await.unwrap_err();
    assert!(error.to_string().contains("%3F"), "{error}");
}

// sqlx connects to `hostaddr` and `host`, and not to the name before the `/`. The last `sslmode` wins.
#[tokio::test]
async fn a_parameter_does_not_go_around_the_certificate() {
    for address in [
        "localhost/app?hostaddr=192.0.2.1",
        "localhost/app?host=192.0.2.1",
        "db.example.com/app?sslmode=verify-full&sslmode=disable",
    ] {
        let url = format!("postgres://user:postgres@{address}");
        let error = api::db::connect(&url).await.unwrap_err();
        assert!(error.to_string().contains("sslmode=verify-full"), "{error}");
    }
}

// A test cannot change its own environment without `unsafe`, so it starts itself again with the variable.
#[tokio::test]
async fn a_variable_does_not_go_around_the_certificate() {
    if env::var_os("PGHOSTADDR").is_none() {
        let output = Command::new(env::current_exe().unwrap())
            .args(["--exact", "a_variable_does_not_go_around_the_certificate"])
            .env("PGHOSTADDR", "192.0.2.1")
            .output()
            .unwrap();
        // With a wrong name, the program runs no test and has no error.
        let report = String::from_utf8_lossy(&output.stdout);
        assert!(report.contains("1 passed"), "{report}");
        return;
    }
    let url = "postgres://user:postgres@localhost/app";
    let error = api::db::connect(url).await.unwrap_err();
    assert!(error.to_string().contains("PGHOSTADDR"), "{error}");
}

// Nothing listens on port 1, so an address that passes the check gives the error of the connection.
#[tokio::test]
async fn a_local_database_needs_no_certificate() {
    let url = "postgres://user:postgres@[::1]:1/app";
    let error = api::db::connect(url).await.unwrap_err();
    assert_eq!(error.to_string(), "connect to Postgres");
}
```

### `tests/notes.rs`

```rust
use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode, header::CONTENT_TYPE},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

async fn send(app: &Router, request: Request<Body>) -> (StatusCode, Value) {
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&body).unwrap())
}

fn create(text: &str) -> Request<Body> {
    Request::post("/api/notes")
        .header(CONTENT_TYPE, "application/json")
        .body(Body::from(json!({ "text": text }).to_string()))
        .unwrap()
}

// Each test gets its own database with the migrations applied.
#[sqlx::test]
async fn reads_back_a_created_note(pool: PgPool) {
    let app = api::app(pool);
    let (status, created) = send(&app, create("hello")).await;
    assert_eq!(status, StatusCode::CREATED);

    let path = format!("/api/notes/{}", created["id"]);
    let request = Request::get(path).body(Body::empty()).unwrap();
    assert_eq!(send(&app, request).await, (StatusCode::OK, created));
}

fn create_with_key(text: &str, key: &str) -> Request<Body> {
    let mut request = create(text);
    let key = key.parse().unwrap();
    request.headers_mut().insert("idempotency-key", key);
    request
}

#[sqlx::test]
async fn a_repeated_request_saves_one_note(pool: PgPool) {
    let app = api::app(pool.clone());
    let (first, second) = tokio::join!(
        send(&app, create_with_key("hello", "a")),
        send(&app, create_with_key("hello", "a")),
    );
    assert_eq!(first.0, StatusCode::CREATED);
    assert_eq!(first, second);

    let (status, _) = send(&app, create_with_key("other", "a")).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let (status, _) = send(&app, create_with_key("hello", "")).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);

    let notes: i64 = sqlx::query_scalar("select count(*) from notes")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(notes, 1);
}

#[sqlx::test]
async fn rejects_a_text_that_it_cannot_save(pool: PgPool) {
    let app = api::app(pool);
    for text in ["  ", "\0", "a\0b"] {
        let (status, body) = send(&app, create(text)).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{text:?}");
        assert_eq!(body["code"], "invalid");
    }
}

#[sqlx::test]
async fn unknown_note_is_not_found(pool: PgPool) {
    let request = Request::get("/api/notes/1").body(Body::empty()).unwrap();
    let (status, body) = send(&api::app(pool), request).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "not_found");
}
```

## Data of each person

Use this part when the API has a [login](../stack/rust.md#login), and skip it when it has none. Each query has the
person of the session, and not only the ID, so a person reads, changes, and deletes only their own rows.
An ID of another person gets the same answer as one that does not exist, so the answer does not say that it exists. The
[security page](../stack/security.md#access-to-each-object) has the rules, also for keys, files, and caches.

**Connect your login.** The template has none, so until then these routes answer 401 to everybody. Write a middleware that reads
the session, and adds `Person` to the extensions of the request when the session is valid. It lets the other requests pass,
because each route with `Person` refuses them. So `/health` stays open, and the tests below stay the same. Add it in `app`, before
`guard::protect`, so that its own answers have a line in the log too.

When the project has a table of users, add `references users (id) on delete cascade` to `person_id`. When another migration
already has the number 0008, use the next free one.

**A route that does not ask for the person stays open to everybody,** such as the notes above. Ask for the person in each route
that is not public, and add it to the last test.

### `migrations/0008_reminders.sql`

```sql
create table reminders (
    id bigint generated always as identity primary key,
    person_id bigint not null,
    text text not null check (char_length(text) between 1 and 500)
);

create index reminders_person on reminders (person_id, id);
```

### Change `src/lib.rs`

```diff
 pub mod guard;
+pub mod login;
@@
 pub mod notes;
+pub mod reminders;
@@
-    let api = notes::router().merge(clock::router().with_state(()));
+    let api = notes::router()
+        .merge(reminders::router())
+        .merge(clock::router().with_state(()));
```

### Change `src/error.rs`

```diff
 pub enum ApiError {
+    #[error("log in first")]
+    LoggedOut,
@@
         let (status, code) = match &self {
+            Self::LoggedOut => (StatusCode::UNAUTHORIZED, "logged_out"),
```

### `src/login.rs`

```rust
//! Who sent the request.

use axum::{extract::FromRequestParts, http::request::Parts};

use crate::error::ApiError;

/// The person of the session. Your login adds it to the extensions of the request, and no route
/// reads it from the address or from the body.
#[derive(Clone, Copy)]
pub struct Person(pub i64);

impl<S: Sync> FromRequestParts<S> for Person {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, ApiError> {
        parts.extensions.get().copied().ok_or(ApiError::LoggedOut)
    }
}
```

### `src/reminders.rs`

```rust
//! Example feature with data of one person. Every query has `person_id`.

use anyhow::Context;
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use utoipa::ToSchema;
use utoipa_axum::{router::OpenApiRouter, routes};

use crate::{
    error::{ApiError, ErrorBody},
    login::Person,
};

pub fn router() -> OpenApiRouter<PgPool> {
    OpenApiRouter::new()
        .routes(routes!(create_reminder, list_reminders))
        .routes(routes!(read_reminder, change_reminder, delete_reminder))
}

#[derive(Deserialize, ToSchema)]
pub struct NewReminder {
    pub text: String,
}

impl NewReminder {
    // Postgres cannot store the character NUL in a text.
    fn text(&self) -> Result<&str, ApiError> {
        let text = self.text.trim();
        if text.is_empty() || text.chars().count() > 500 || text.contains('\0') {
            return Err(ApiError::Invalid(
                "text must have 1 to 500 characters, without NUL",
            ));
        }
        Ok(text)
    }
}

#[derive(Serialize, ToSchema)]
pub struct Reminder {
    pub id: i64,
    pub text: String,
}

/// Create a reminder.
#[utoipa::path(
    post,
    path = "/reminders",
    request_body = NewReminder,
    responses(
        (status = 201, body = Reminder),
        (status = 401, body = ErrorBody),
        (status = 422, body = ErrorBody),
    ),
)]
async fn create_reminder(
    State(pool): State<PgPool>,
    Person(person): Person,
    Json(input): Json<NewReminder>,
) -> Result<(StatusCode, Json<Reminder>), ApiError> {
    let reminder = sqlx::query_as!(
        Reminder,
        "insert into reminders (person_id, text) values ($1, $2) returning id, text",
        person,
        input.text()?,
    )
    .fetch_one(&pool)
    .await
    .context("insert reminder")?;
    Ok((StatusCode::CREATED, Json(reminder)))
}

/// List the last 100 reminders.
#[utoipa::path(
    get,
    path = "/reminders",
    responses((status = 200, body = Vec<Reminder>), (status = 401, body = ErrorBody)),
)]
async fn list_reminders(
    State(pool): State<PgPool>,
    Person(person): Person,
) -> Result<Json<Vec<Reminder>>, ApiError> {
    let reminders = sqlx::query_as!(
        Reminder,
        "select id, text from reminders where person_id = $1 order by id desc limit 100",
        person,
    )
    .fetch_all(&pool)
    .await
    .context("list reminders")?;
    Ok(Json(reminders))
}

/// Read a reminder.
#[utoipa::path(
    get,
    path = "/reminders/{id}",
    params(("id" = i64, Path)),
    responses(
        (status = 200, body = Reminder),
        (status = 401, body = ErrorBody),
        (status = 404, body = ErrorBody),
    ),
)]
async fn read_reminder(
    State(pool): State<PgPool>,
    Person(person): Person,
    Path(id): Path<i64>,
) -> Result<Json<Reminder>, ApiError> {
    let reminder = sqlx::query_as!(
        Reminder,
        "select id, text from reminders where id = $1 and person_id = $2",
        id,
        person,
    )
    .fetch_optional(&pool)
    .await
    .context("select reminder")?;
    reminder.map(Json).ok_or(ApiError::NotFound("reminder"))
}

/// Change a reminder.
#[utoipa::path(
    put,
    path = "/reminders/{id}",
    params(("id" = i64, Path)),
    request_body = NewReminder,
    responses(
        (status = 200, body = Reminder),
        (status = 401, body = ErrorBody),
        (status = 404, body = ErrorBody),
        (status = 422, body = ErrorBody),
    ),
)]
async fn change_reminder(
    State(pool): State<PgPool>,
    Person(person): Person,
    Path(id): Path<i64>,
    Json(input): Json<NewReminder>,
) -> Result<Json<Reminder>, ApiError> {
    let reminder = sqlx::query_as!(
        Reminder,
        "update reminders set text = $3 where id = $1 and person_id = $2 returning id, text",
        id,
        person,
        input.text()?,
    )
    .fetch_optional(&pool)
    .await
    .context("update reminder")?;
    reminder.map(Json).ok_or(ApiError::NotFound("reminder"))
}

/// Delete a reminder.
#[utoipa::path(
    delete,
    path = "/reminders/{id}",
    params(("id" = i64, Path)),
    responses(
        (status = 204),
        (status = 401, body = ErrorBody),
        (status = 404, body = ErrorBody),
    ),
)]
async fn delete_reminder(
    State(pool): State<PgPool>,
    Person(person): Person,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let deleted = sqlx::query!(
        "delete from reminders where id = $1 and person_id = $2",
        id,
        person,
    )
    .execute(&pool)
    .await
    .context("delete reminder")?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::NotFound("reminder"));
    }
    Ok(StatusCode::NO_CONTENT)
}
```

### `tests/reminders.rs`

```rust
use api::login::Person;
use axum::{
    Extension, Router,
    body::Body,
    http::{Method, Request, StatusCode, header::CONTENT_TYPE},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

const LIST: &str = "/api/reminders";

async fn send(app: &Router, method: Method, path: &str, text: &str) -> (StatusCode, Value) {
    let request = Request::builder()
        .method(method)
        .uri(path)
        .header(CONTENT_TYPE, "application/json")
        .body(Body::from(json!({ "text": text }).to_string()))
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    // The answer to a delete has no body.
    (status, serde_json::from_slice(&body).unwrap_or_default())
}

#[sqlx::test]
async fn a_person_cannot_reach_the_data_of_another(pool: PgPool) {
    let app = api::app(pool);
    let owner = app.clone().layer(Extension(Person(1)));
    let other = app.layer(Extension(Person(2)));
    let (status, reminder) = send(&owner, Method::POST, LIST, "mine").await;
    assert_eq!(status, StatusCode::CREATED);
    let path = format!("{LIST}/{}", reminder["id"]);

    for method in [Method::GET, Method::PUT, Method::DELETE] {
        let answer = send(&other, method.clone(), &path, "changed").await;
        assert_eq!(answer.0, StatusCode::NOT_FOUND, "{method}");
        let unknown = send(&other, method, "/api/reminders/999", "changed").await;
        assert_eq!(answer, unknown);
    }
    let list = send(&other, Method::GET, LIST, "").await;
    assert_eq!(list, (StatusCode::OK, json!([])));
    let list = send(&owner, Method::GET, LIST, "").await;
    assert_eq!(list, (StatusCode::OK, json!([reminder])));
}

#[sqlx::test]
async fn a_person_changes_and_deletes_their_own_data(pool: PgPool) {
    let app = api::app(pool).layer(Extension(Person(1)));
    let (_, reminder) = send(&app, Method::POST, LIST, "first").await;
    let path = format!("{LIST}/{}", reminder["id"]);
    let (status, changed) = send(&app, Method::PUT, &path, " second ").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(changed["text"], "second");
    let read = send(&app, Method::GET, &path, "").await;
    assert_eq!(read, (StatusCode::OK, changed));
    let (status, _) = send(&app, Method::PUT, &path, " ").await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let (status, _) = send(&app, Method::DELETE, &path, "").await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = send(&app, Method::GET, &path, "").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[sqlx::test]
async fn nobody_gets_in_without_a_login(pool: PgPool) {
    let app = api::app(pool);
    for (method, path) in [
        (Method::POST, LIST),
        (Method::GET, LIST),
        (Method::GET, "/api/reminders/1"),
        (Method::PUT, "/api/reminders/1"),
        (Method::DELETE, "/api/reminders/1"),
    ] {
        let (status, _) = send(&app, method, path, "text").await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
}
```

## A small graph

Links between rows are two columns in a table, and a recursive query follows them.
[Choose a Database](../stack/databases.md#graphs) says when this is not enough. Skip this part when the project does not
need it.

### `migrations/0003_note_links.sql`

```sql
-- A small graph: each row is a link from one note to another.
create table note_links (
    source_id bigint not null references notes (id) on delete cascade,
    target_id bigint not null references notes (id) on delete cascade,
    primary key (source_id, target_id)
);

create index note_links_target on note_links (target_id);
```

### Change `src/lib.rs`

```diff
 pub mod guard;
+pub mod links;
```

### `src/links.rs`

```rust
//! A small graph in the tables of the application: which notes lead to which.

use anyhow::Context;
use sqlx::PgPool;

/// Links one note to another. Repeating it changes nothing.
pub async fn link(pool: &PgPool, source_id: i64, target_id: i64) -> anyhow::Result<()> {
    sqlx::query!(
        "insert into note_links (source_id, target_id) values ($1, $2) on conflict do nothing",
        source_id,
        target_id,
    )
    .execute(pool)
    .await
    .context("insert link")?;
    Ok(())
}

/// The notes that `start` leads to in at most `steps` links, the closest first.
pub async fn reachable(pool: &PgPool, start: i64, steps: i64) -> anyhow::Result<Vec<i64>> {
    // `union` drops repeated rows, and the limit of steps ends a cycle.
    sqlx::query_scalar!(
        r#"with recursive reached (id, step) as (
               select $1::bigint, 0::bigint
               union
               select note_links.target_id, reached.step + 1
               from reached
               join note_links on note_links.source_id = reached.id
               where reached.step < $2
           )
           select id as "id!" from reached
           where id <> $1
           group by id
           order by min(step), id"#,
        start,
        steps,
    )
    .fetch_all(pool)
    .await
    .context("walk links")
}
```

### `tests/links.rs`

```rust
use api::links::{link, reachable};
use sqlx::PgPool;

#[sqlx::test]
async fn follows_links_up_to_the_limit(pool: PgPool) {
    for id in 1..=4_i64 {
        sqlx::query("insert into notes (id, text) overriding system value values ($1, 'note')")
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
    }
    // 1 -> 2 -> 3 -> 4, and 3 goes back to 1.
    for (source, target) in [(1, 2), (2, 3), (3, 4), (3, 1), (3, 1)] {
        link(&pool, source, target).await.unwrap();
    }
    assert_eq!(reachable(&pool, 1, 1).await.unwrap(), [2]);
    assert_eq!(reachable(&pool, 1, 2).await.unwrap(), [2, 3]);
    assert_eq!(reachable(&pool, 1, 50).await.unwrap(), [2, 3, 4]);
    assert_eq!(reachable(&pool, 4, 50).await.unwrap(), Vec::<i64>::new());
}

#[sqlx::test]
async fn rejects_a_link_to_a_note_that_does_not_exist(pool: PgPool) {
    assert!(link(&pool, 1, 2).await.is_err());
}
```
