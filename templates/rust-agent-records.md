---
title: "Template: Records of an Agent in Postgres"
version: "4.8.0"
updated: "2026-12-30"
tier: 2
---

# Records of an Agent in Postgres Template

Saves what an AI agent asked for, who decided, and what came out, in the Postgres that the project already
has. Read [What an agent did](../stack/agent-records.md) first: it says when a project needs this, and what it
does not prove. For SQLite, use [the other template](rust-sqlite-agent-records.md).

It adds to the [Rust with Postgres template](rust-postgres.md). CI runs the tests on this page against a real
Postgres. Two of them kill the process: between the record and the effect, and after another service did its
part.

1. Add the crates:

   ```sh
   cargo add uuid@1.30.0 --features v7
   cargo add sha2@0.11.3
   cargo add getrandom@0.4.4
   cargo add serde_json@1.0.157
   cargo add sqlx@0.9.1 --features uuid
   ```

2. Create the files below, and make the [changes](#changes) to the files of the project. `credits` is an example
   with two effects. Replace it with what your agent does.
3. Run `cargo sqlx migrate run` and then `cargo sqlx prepare`, as before.
4. Give the [second user of the database](#two-users-of-the-database) a password, and start the API with it.

The tests create users and databases, so the owner in `DATABASE_URL` on your computer must be a superuser, as in the
official image of Postgres.

## Two users of the database

The API logs in as `app`. This user can add a record. It cannot change one, delete one, choose its time, or turn
off the triggers. The owner of the tables can, so the API must not have that password. It does not start with it.

The migration creates `app` without a password. Give it one, as the owner. `psql` comes with Postgres. It asks for
the password, so it stays out of the history of the shell:

```sh
psql "<address of the owner>" --command "alter role app login" --command "\password app"
```

When the address has `sslmode=verify-full`, add `&sslrootcert=system` to it, only for `psql`.

| Where                 | The owner                                                                        | `app`                                   |
| --------------------- | -------------------------------------------------------------------------------- | --------------------------------------- |
| Your computer         | `DATABASE_URL`, as before. sqlx reads it to check the queries, and the tests too | `app.env`                               |
| Your own server       | `owner.env`, which only the service `migrate` reads                              | `api.env`                               |
| Cloudflare Containers | `owner.env` on your computer. The Worker never gets it                           | The secret `DATABASE_URL` of the Worker |

Each file has one line, `DATABASE_URL="<address>"`, and Git ignores it, like every `*.env` file.

**On your computer,** build with the owner, and start with `app`:

```sh
cargo build && (set -a && . ./app.env && exec ./target/debug/api)
```

**On your own server,** the first time, in this order:

1. Create `owner.env` with the address of the owner, as the [guide](../targets/own-server.md) creates `tunnel.env`.
2. Run `docker compose run --rm --build migrate`. It creates `app`. The old API keeps running.
3. Give `app` its password, with the command above.
4. Change the address in `api.env` to the one of `app`, and publish this version with
   [`./deploy.sh <version>`](../targets/own-server.md#deploysh). When it fails, the previous version needs the address of the owner
   again: see "Rollback" below.

**For Cloudflare Containers,** apply the migrations from your computer before the deploy, with the owner of that
database in `owner.env`:

```sh
cargo build && (set -a && . ./owner.env && exec ./target/debug/api migrate)
```

- **Several projects on one Postgres server:** a user belongs to the whole server, and every database accepts it.
  Give each project its own name instead of `app`, or one project can read the data of another.
- **Neon:** a user that you create in the console is an
  [administrator](https://neon.com/docs/manage/roles). Use the `app` of the migration. We did not try this page
  on Neon.
- **Rollback:** a version from before this change applies the migrations when it starts, which `app` must not do. To
  go back to it, put the address of the owner in `api.env` again.
- A worker also logs in as `app`. With the jobs template, make [these changes](#with-background-jobs).

## How an action happens

1. The code that receives the tool call of the model checks the arguments, and calls `propose`, which saves them. Keep
   the identifier with the tool call, because a call that arrives twice must not become two proposals.
2. A person or a rule decides, and `decide` saves it. Show the person the `arguments` of `agent_record_details`, and
   not what the model says about them. Check the permission of the person first. The function takes a connection, so
   you can save a job in the same transaction.
3. The effect happens, in one of two ways:
   - **In this database,** as in `give_credit`. The effect and its record are saved in one transaction.
   - **In another service,** as in `refund`. The service receives the identifier of the decision as the
     idempotency key. The record says `failed` only after a final answer that nothing happened. A timeout, 401, 409,
     429, or 500 is not one, so it saves no outcome: another attempt may have moved the money.

A repetition of an action that has an outcome does nothing, and is not an error. So a job can run twice.

Read the arguments from `Approved`, and never from the request that says "approved".

## What to run, and when

This page has the functions, and no schedule. Call them from a [background job](rust-jobs.md) or a timer.

- **Every few minutes:** `unfinished(&pool, 15)`. Alert when it returns something. The action may have happened,
  so ask the other service with the same identifier, and save the answer with `finish`. You can also call `refund`
  again while that service remembers the key: its documentation says for how long. For an action that can never
  work, save `Failed` with `finish`.
- **Once a day:** `delete_old_details`. The day in `delete_details_after` is also the last day of the approval. An older
  backup still has the text.
- **When the project no longer needs old records,** the owner deletes them in one transaction. Five years is only
  an example: the project decides, with legal advice.

  ```sql
  begin;
  alter table agent_records disable trigger agent_records_append_only;
  delete from agent_records where recorded_at < now() - interval '5 years';
  alter table agent_records enable trigger agent_records_append_only;
  commit;
  ```

## Files

### `migrations/0005_agent_records.sql`

```sql
-- The API connects as `app`, which owns no table. The owner of the tables gives it a password.
do $$
begin
    create role app nologin;
exception
    -- A role belongs to the whole server, so another database may already have it.
    when duplicate_object or unique_violation then null;
end
$$;
grant select, insert, update, delete on all tables in schema public to app;
grant usage on all sequences in schema public to app;
do $$
begin
    -- Only the owner applies migrations.
    revoke all on _sqlx_migrations from app;
exception
    -- Another program than sqlx ran this file.
    when undefined_table then null;
end
$$;

-- What an agent asked for, who decided, and what came out. Rows are only added.
create table agent_records (
    seq bigint generated always as identity primary key,
    schema_version smallint not null default 1,
    decision_id uuid not null,
    kind text not null check (kind in ('proposed', 'allowed', 'denied', 'executed', 'failed')),
    agent text not null,
    model text,
    rules_version text not null,
    on_behalf_of text not null,
    decided_by text check ((decided_by is null) = (kind = 'proposed')),
    action text not null,
    arguments_digest bytea not null check (octet_length(arguments_digest) = 32),
    reason_code text,
    trace_id text,
    recorded_at timestamptz not null default clock_timestamp()
);
create unique index agent_records_one_proposal on agent_records (decision_id)
    where kind = 'proposed';
create unique index agent_records_one_verdict on agent_records (decision_id)
    where kind in ('allowed', 'denied');
create unique index agent_records_one_outcome on agent_records (decision_id)
    where kind in ('executed', 'failed');

-- The only place for personal data, because these rows can be deleted.
create table agent_record_details (
    decision_id uuid primary key,
    salt bytea not null check (octet_length(salt) = 32),
    arguments text not null,
    stated_reason text,
    delete_after date not null
);

create function reject_agent_record_change() returns trigger language plpgsql as $$
begin
    raise exception 'agent_records is append-only';
end
$$;
create trigger agent_records_append_only before update or delete on agent_records
    for each row execute function reject_agent_record_change();
create trigger agent_records_no_truncate before truncate on agent_records
    for each statement execute function reject_agent_record_change();

grant select on agent_records to app;
-- Without `seq` and `recorded_at`, so the API cannot choose the order or the time of a record.
grant insert (
    decision_id, kind, agent, model, rules_version, on_behalf_of, decided_by, action,
    arguments_digest, reason_code, trace_id
) on agent_records to app;
grant select, insert, delete on agent_record_details to app;

-- For the tables of later migrations.
alter default privileges in schema public grant select, insert, update, delete on tables to app;
alter default privileges in schema public grant usage on sequences to app;
```

### `migrations/0006_credits.sql`

```sql
create table credits (
    decision_id uuid primary key,
    customer_id bigint not null,
    cents bigint not null check (cents > 0)
);
```

### `src/agent_records.rs`

```rust
//! What an AI agent asked for, who decided, and what came out.
//!
//! The code that runs the action calls these functions. The model never does.

use anyhow::{Context, ensure};
use jiff::{Timestamp, civil::Date};
use sha2::{Digest, Sha256};
use sqlx::{Connection, PgConnection, PgPool};
use uuid::Uuid;

/// An action that an agent wants to do.
pub struct Proposal<'a> {
    pub agent: &'a str,
    pub model: Option<&'a str>,
    /// The version of the rules, or of the prompt, that the agent followed.
    pub rules_version: &'a str,
    /// The internal identifier of a person. Never a name, an e-mail address, or a document number.
    pub on_behalf_of: &'a str,
    pub action: &'a str,
    /// The exact text that somebody approves, for example JSON.
    pub arguments: &'a str,
    /// What the model wrote. It does not prove the reason.
    pub stated_reason: Option<&'a str>,
    pub trace_id: Option<&'a str>,
    /// The last day of the approval. After it, the arguments and the stated reason are deleted,
    /// because they can have personal data.
    pub delete_details_after: Date,
}

pub enum Verdict {
    Allowed,
    Denied,
}

pub enum Outcome {
    Executed,
    Failed,
}

/// An action that somebody allowed, and that has no outcome yet.
pub struct Approved {
    pub action: String,
    /// The text that somebody approved. Never act on another one.
    pub arguments: String,
}

/// A proposal that nobody decided yet.
pub struct Waiting {
    pub id: Uuid,
    pub on_behalf_of: String,
    pub action: String,
    /// What somebody approves or denies.
    pub arguments: String,
    pub stated_reason: Option<String>,
    pub proposed_at: Timestamp,
}

/// An allowed action without an outcome. It may have happened: ask the other service.
pub struct Unfinished {
    pub id: Uuid,
    pub action: String,
    pub allowed_at: Timestamp,
}

/// Stops a program that connects as the owner of the tables, who can change the records.
pub async fn check_role(pool: &PgPool) -> anyhow::Result<()> {
    // Not `current_user`: whoever logs in as the owner can go back to that role.
    let can_change = sqlx::query_scalar!(
        r#"select has_table_privilege(session_user, oid, 'update')
               or pg_has_role(session_user, relowner, 'member') as "can!"
           from pg_class where oid = 'agent_records'::regclass"#
    )
    .fetch_one(pool)
    .await
    .context("read the permissions")?;
    ensure!(
        !can_change,
        "connect with the user app, and not with the owner of the tables"
    );
    Ok(())
}

/// Without the salt, somebody could guess a short argument, such as a document number.
fn digest(salt: &[u8], arguments: &str) -> [u8; 32] {
    Sha256::new()
        .chain_update(salt)
        .chain_update(arguments)
        .finalize()
        .into()
}

/// Saves what the agent asked for, and returns the identifier of the decision.
pub async fn propose(
    connection: &mut PgConnection,
    proposal: &Proposal<'_>,
) -> anyhow::Result<Uuid> {
    let id = Uuid::now_v7();
    let mut salt = [0; 32];
    getrandom::fill(&mut salt).context("make a salt")?;
    let mut transaction = connection.begin().await.context("begin")?;
    sqlx::query!(
        "insert into agent_record_details (decision_id, salt, arguments, stated_reason, delete_after)
         values ($1, $2, $3, $4, $5)",
        id,
        &salt,
        proposal.arguments,
        proposal.stated_reason,
        jiff_sqlx::Date::from(proposal.delete_details_after) as _,
    )
    .execute(&mut *transaction)
    .await
    .context("insert details")?;
    sqlx::query!(
        "insert into agent_records (decision_id, kind, agent, model, rules_version, on_behalf_of,
             action, arguments_digest, trace_id)
         values ($1, 'proposed', $2, $3, $4, $5, $6, $7, $8)",
        id,
        proposal.agent,
        proposal.model,
        proposal.rules_version,
        proposal.on_behalf_of,
        proposal.action,
        &digest(&salt, proposal.arguments),
        proposal.trace_id,
    )
    .execute(&mut *transaction)
    .await
    .context("insert proposal")?;
    transaction.commit().await.context("commit")?;
    Ok(id)
}

/// The proposals that wait for a decision, from the oldest: all of them, or only those of a person.
pub async fn waiting(
    connection: &mut PgConnection,
    on_behalf_of: Option<&str>,
) -> anyhow::Result<Vec<Waiting>> {
    let rows = sqlx::query!(
        r#"select decision_id, on_behalf_of, action, arguments, stated_reason,
               recorded_at as "recorded_at: jiff_sqlx::Timestamp"
           from agent_records proposed join agent_record_details using (decision_id)
           where kind = 'proposed'
               and ($1::text is null or on_behalf_of = $1)
               and delete_after >= current_date
               and not exists (
                   select from agent_records
                   where decision_id = proposed.decision_id and kind in ('allowed', 'denied')
               )
           order by seq
           limit 100"#,
        on_behalf_of,
    )
    .fetch_all(connection)
    .await
    .context("select proposals")?;
    let waiting = rows.into_iter().map(|row| Waiting {
        id: row.decision_id,
        on_behalf_of: row.on_behalf_of,
        action: row.action,
        arguments: row.arguments,
        stated_reason: row.stated_reason,
        proposed_at: row.recorded_at.to_jiff(),
    });
    Ok(waiting.collect())
}

/// Saves the decision about a proposal. There is only one for each proposal.
///
/// `decided_by` is the person of the session, after you checked their permission, or the name of
/// the rule. Never take it from the model or from the body of a request.
pub async fn decide(
    connection: &mut PgConnection,
    id: Uuid,
    verdict: Verdict,
    decided_by: &str,
    reason_code: Option<&str>,
) -> anyhow::Result<()> {
    let kind = match verdict {
        Verdict::Allowed => "allowed",
        Verdict::Denied => "denied",
    };
    let result = sqlx::query!(
        "insert into agent_records (decision_id, kind, agent, model, rules_version, on_behalf_of,
             decided_by, action, arguments_digest, reason_code, trace_id)
         select decision_id, $2, agent, model, rules_version, on_behalf_of,
             $3, action, arguments_digest, $4, trace_id
         from agent_records
         where decision_id = $1 and kind = 'proposed'",
        id,
        kind,
        decided_by,
        reason_code,
    )
    .execute(connection)
    .await
    .context("insert verdict")?;
    ensure!(result.rows_affected() == 1, "there is no proposal {id}");
    Ok(())
}

/// The action that somebody allowed, with the arguments that they saw.
///
/// `None` says that it already has an outcome, so a job that runs again has nothing to do.
pub async fn approved(connection: &mut PgConnection, id: Uuid) -> anyhow::Result<Option<Approved>> {
    let finished = sqlx::query_scalar!(
        r#"select exists (
               select from agent_records
               where decision_id = $1 and kind in ('executed', 'failed')
           ) as "finished!""#,
        id,
    )
    .fetch_one(&mut *connection)
    .await
    .context("look for an outcome")?;
    if finished {
        return Ok(None);
    }
    let row = sqlx::query!(
        "select action, arguments_digest, salt, arguments
         from agent_records join agent_record_details using (decision_id)
         where decision_id = $1 and kind = 'allowed' and delete_after >= current_date",
        id,
    )
    .fetch_optional(connection)
    .await
    .context("select approval")?
    .with_context(|| format!("nobody allowed {id}, or its last day is over"))?;
    ensure!(
        digest(&row.salt, &row.arguments)[..] == row.arguments_digest,
        "the arguments of {id} are not the ones that somebody allowed"
    );
    Ok(Some(Approved {
        action: row.action,
        arguments: row.arguments,
    }))
}

/// Saves what came out of an allowed action. It fails when there is already an outcome.
///
/// Call it by hand too: after the other service says what happened, or for an action that can
/// never work. `reason_code` is a code of this project, without personal data.
pub async fn finish(
    connection: &mut PgConnection,
    id: Uuid,
    outcome: Outcome,
    reason_code: Option<&str>,
) -> anyhow::Result<()> {
    let kind = match outcome {
        Outcome::Executed => "executed",
        Outcome::Failed => "failed",
    };
    let result = sqlx::query!(
        "insert into agent_records (decision_id, kind, agent, model, rules_version, on_behalf_of,
             decided_by, action, arguments_digest, reason_code, trace_id)
         select decision_id, $2, agent, model, rules_version, on_behalf_of,
             decided_by, action, arguments_digest, $3, trace_id
         from agent_records
         where decision_id = $1 and kind = 'allowed'",
        id,
        kind,
        reason_code,
    )
    .execute(connection)
    .await
    .context("insert outcome")?;
    ensure!(result.rows_affected() == 1, "nobody allowed {id}");
    Ok(())
}

/// The actions that somebody allowed more than `minutes` ago, and that have no outcome.
pub async fn unfinished(pool: &PgPool, minutes: i32) -> anyhow::Result<Vec<Unfinished>> {
    let rows = sqlx::query!(
        r#"select decision_id, action, recorded_at as "recorded_at: jiff_sqlx::Timestamp"
           from agent_records allowed
           where kind = 'allowed'
               and recorded_at <= now() - make_interval(mins => $1)
               and not exists (
                   select from agent_records
                   where decision_id = allowed.decision_id and kind in ('executed', 'failed')
               )
           order by seq"#,
        minutes,
    )
    .fetch_all(pool)
    .await
    .context("select unfinished actions")?;
    let unfinished = rows.into_iter().map(|row| Unfinished {
        id: row.decision_id,
        action: row.action,
        allowed_at: row.recorded_at.to_jiff(),
    });
    Ok(unfinished.collect())
}

/// Deletes the details whose last day is over. Run it once a day. The records stay.
pub async fn delete_old_details(pool: &PgPool) -> anyhow::Result<u64> {
    let result = sqlx::query!("delete from agent_record_details where delete_after < current_date")
        .execute(pool)
        .await
        .context("delete old details")?;
    Ok(result.rows_affected())
}
```

### `src/credits.rs`

```rust
//! Example of an agent with two effects: a credit in this database, and a refund in another service.

use anyhow::{Context, ensure};
use serde::Deserialize;
use sqlx::PgPool;
use uuid::Uuid;

use crate::agent_records::{self, Outcome};

pub const GIVE_CREDIT: &str = "give_credit";
pub const REFUND: &str = "refund";

#[derive(Deserialize)]
struct Credit {
    customer_id: i64,
    cents: i64,
}

/// An effect in this database. The record and the credit are saved together, or not at all.
///
/// `Ok` says that the action has an outcome, also when an earlier call saved it.
pub async fn give_credit(pool: &PgPool, id: Uuid) -> anyhow::Result<()> {
    let mut transaction = pool.begin().await.context("begin")?;
    let Some(approved) = agent_records::approved(&mut transaction, id).await? else {
        return Ok(());
    };
    ensure!(approved.action == GIVE_CREDIT, "{id} is another action");
    // First the record: of two attempts at the same time, one stops here.
    agent_records::finish(&mut transaction, id, Outcome::Executed, None).await?;
    let credit: Credit = serde_json::from_str(&approved.arguments).context("read arguments")?;
    sqlx::query!(
        "insert into credits (decision_id, customer_id, cents) values ($1, $2, $3)",
        id,
        credit.customer_id,
        credit.cents,
    )
    .execute(&mut *transaction)
    .await
    .context("insert credit")?;
    transaction.commit().await.context("commit")
}

/// The final answer of the other service.
pub enum Answer {
    Done,
    /// The money did not move, and never will with this key. The text is a code of this project,
    /// because a message of the service can have personal data.
    Refused(&'static str),
}

/// An effect in another service. The approval is already saved before the call.
///
/// `send` gets the idempotency key and the arguments. Everything that is not a final answer is an
/// error: a timeout, 401, 409, 429, 500, or a text that it cannot read. The money may have moved, so
/// nothing is saved, and [`agent_records::unfinished`] finds the action.
///
/// `Ok` says that the action has an outcome, which can be `failed`.
pub async fn refund<F>(pool: &PgPool, id: Uuid, send: F) -> anyhow::Result<()>
where
    F: AsyncFnOnce(Uuid, &str) -> anyhow::Result<Answer>,
{
    let mut connection = pool.acquire().await.context("connect")?;
    let Some(approved) = agent_records::approved(&mut connection, id).await? else {
        return Ok(());
    };
    drop(connection);
    ensure!(approved.action == REFUND, "{id} is another action");
    let (outcome, reason) = match send(id, &approved.arguments).await? {
        Answer::Done => (Outcome::Executed, None),
        Answer::Refused(reason) => (Outcome::Failed, Some(reason)),
    };
    let mut connection = pool.acquire().await.context("connect")?;
    agent_records::finish(&mut connection, id, outcome, reason).await
}
```

## Changes

Remove the lines with `-`, and add the lines with `+`. CI applies these blocks too.

### Change `src/lib.rs`

```diff
 //! The HTTP application, separate from `main` so that tests can call it.

+pub mod agent_records;
@@
 pub mod config;
+pub mod credits;
```

### Change `src/db.rs`

The API no longer applies the migrations when it starts. `api migrate` does.

```diff
 pub async fn connect(url: &str) -> anyhow::Result<PgPool> {
-    let pool = PgPoolOptions::new()
+    PgPoolOptions::new()
@@
         .connect_with(read_options(url)?)
         .await
+        .context("connect to Postgres")
+}
+
+/// Changes the tables. It needs the address of their owner, which the API must not have.
+pub async fn migrate(url: &str) -> anyhow::Result<()> {
+    let owner = PgPool::connect_with(read_options(url)?)
+        .await
         .context("connect to Postgres")?;
@@
-    migrations.run(&pool).await.context("apply migrations")?;
-    Ok(pool)
+    migrations.run(&owner).await.context("apply migrations")
```

### Change `src/main.rs`

```diff
-use std::net::Ipv4Addr;
+use std::{env, net::Ipv4Addr};
@@
-use anyhow::Context;
+use anyhow::{Context, ensure};
+use api::agent_records;
@@
     let config = Config::from_env()?;
+    if let Some(command) = env::args().nth(1) {
+        ensure!(command == "migrate", "unknown command: {command}");
+        return db::migrate(&config.database_url).await;
+    }
@@
     let pool = db::connect(&config.database_url).await?;
+    agent_records::check_role(&pool).await?;
```

### Change `tests/db.rs`

```diff
-    api::db::connect(url.as_str()).await.unwrap();
+    api::db::migrate(url.as_str()).await.unwrap();
```

### Change `compose.yaml`

Docker Compose applies the migrations before it starts the API.

```diff
 services:
+  migrate:
+    build: .
+    command: migrate
+    env_file: owner.env
+    read_only: true
+    cap_drop: [ALL]
+    security_opt: ["no-new-privileges:true"]
+
@@
     build: .
     restart: unless-stopped
+    depends_on: { migrate: { condition: service_completed_successfully } }
```

When a migration fails in `docker compose up`, the new API does not start, and the old one is already gone. To
find that out first, run `docker compose run --rm --build migrate`. A failure there leaves the old API running. Do the
same for a migration that takes long, because `up` stops the API before it.

## With background jobs

The [jobs template](rust-jobs.md) creates its tables when a program starts, which `app` must not do. Move that to
`migrate`, and let `app` use the tables. After these changes, CI logs in as `app` with the API and the worker, and
the worker finishes a job.

#### Change `src/db.rs`

```diff
-    migrations.run(&owner).await.context("apply migrations")
+    migrations
+        .run(&owner)
+        .await
+        .context("apply migrations")?;
+    crate::receipts::setup(&owner).await?;
+    sqlx::raw_sql(
+        "grant usage on schema apalis to app;
+         grant select, insert, update, delete on all tables in schema apalis to app;
+         revoke all on apalis._sqlx_migrations from app",
+    )
+    .execute(&owner)
+    .await
+    .context("let app use the jobs")?;
+    Ok(())
```

#### Change `src/main.rs`

```diff
-use api::{config::Config, db, receipts};
+use api::{config::Config, db};
@@
-    receipts::setup(&pool).await?;
```

#### Change `src/bin/worker.rs`

```diff
-use api::{db, receipts};
+use api::{agent_records, db, receipts};
@@
-    receipts::setup(&pool).await?;
+    agent_records::check_role(&pool).await?;
```

#### Change `justfile`

`just run api` and `just run worker` then log in as `app`:

```diff
-    set -a && . ./.env && set +a && exec ./target/debug/{{name}}
+    set -a && . ./.env && . ./app.env && set +a && exec ./target/debug/{{name}}
```

## Tests

### `tests/agent_records.rs`

```rust
use std::{
    env, process,
    process::{Child, Command},
    time::Duration,
};

use anyhow::bail;
use api::{
    agent_records::{self, Outcome, Proposal, Verdict},
    credits::{self, Answer, GIVE_CREDIT, REFUND},
};
use jiff::civil::{Date, date};
use sqlx::{
    AssertSqlSafe, ConnectOptions, PgPool,
    postgres::{PgConnectOptions, PgPoolOptions},
};
use tokio::{task::JoinSet, time::sleep};
use uuid::Uuid;

/// The last day of an approval.
const FAR: Date = date(2999, 12, 31);
const OUTCOMES: &str = "select count(*) from agent_records where kind in ('executed', 'failed')";
const CREDITS: &str = "select count(*) from credits";
const PAYMENTS: &str = "select count(*) from payments";

/// Connects as the API does. The migrations already ran as the owner.
async fn connect_as_app(options: PgPoolOptions, owner: PgConnectOptions) -> PgPool {
    let app = owner.options([("role", "app")]);
    options.connect_with(app).await.unwrap()
}

async fn propose(pool: &PgPool, action: &str) -> Uuid {
    propose_until(pool, action, FAR).await
}

async fn propose_until(pool: &PgPool, action: &str, last_day: Date) -> Uuid {
    let proposal = Proposal {
        agent: "support",
        model: Some("a-model"),
        rules_version: "2026-12-26",
        on_behalf_of: "customer-7",
        action,
        arguments: r#"{ "customer_id": 7, "cents": 500 }"#,
        stated_reason: Some("The package was late."),
        trace_id: None,
        delete_details_after: last_day,
    };
    let mut connection = pool.acquire().await.unwrap();
    agent_records::propose(&mut connection, &proposal)
        .await
        .unwrap()
}

async fn decide(pool: &PgPool, id: Uuid, verdict: Verdict) -> anyhow::Result<()> {
    let mut connection = pool.acquire().await?;
    agent_records::decide(&mut connection, id, verdict, "employee-3", None).await
}

async fn propose_and_allow(pool: &PgPool, action: &str) -> Uuid {
    let id = propose(pool, action).await;
    decide(pool, id, Verdict::Allowed).await.unwrap();
    id
}

async fn count(pool: &PgPool, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
}

/// This test program again, in another process, with only the function `child`.
fn start_child(owner: &PgConnectOptions, id: Uuid) -> Child {
    Command::new(env::current_exe().unwrap())
        .args(["--exact", "child", "--ignored"])
        .env("CHILD_DATABASE_URL", owner.to_url_lossy().as_str())
        .env("CHILD_DECISION", id.to_string())
        .spawn()
        .unwrap()
}

#[tokio::test]
#[ignore = "other tests start it"]
async fn child() {
    let url = env::var("CHILD_DATABASE_URL").unwrap();
    let id = env::var("CHILD_DECISION").unwrap().parse().unwrap();
    let pool = connect_as_app(PgPoolOptions::new(), url.parse().unwrap()).await;
    let mut connection = pool.acquire().await.unwrap();
    let approved = agent_records::approved(&mut connection, id)
        .await
        .unwrap()
        .unwrap();
    if approved.action == GIVE_CREDIT {
        credits::give_credit(&pool, id).await.unwrap();
    } else {
        credits::refund(&pool, id, async |key, _| {
            pay(&pool, key).await;
            // The money moved, and this process dies before it saves the outcome.
            process::abort()
        })
        .await
        .unwrap();
    }
}

/// Another service that nobody may call.
async fn never(_: Uuid, _: &str) -> anyhow::Result<Answer> {
    panic!("the refund was sent")
}

/// Another service, which knows the idempotency key.
async fn pay(pool: &PgPool, key: Uuid) {
    sqlx::query("insert into payments values ($1) on conflict do nothing")
        .bind(key)
        .execute(pool)
        .await
        .unwrap();
}

async fn create_payments(owner: &PgConnectOptions) {
    let owner = PgPool::connect_with(owner.clone()).await.unwrap();
    sqlx::query("create table payments (id uuid primary key)")
        .execute(&owner)
        .await
        .unwrap();
}

#[sqlx::test]
async fn a_proposal_waits_until_somebody_decides(options: PgPoolOptions, owner: PgConnectOptions) {
    let pool = connect_as_app(options, owner).await;
    let open = propose(&pool, REFUND).await;
    for verdict in [Verdict::Allowed, Verdict::Denied] {
        let id = propose(&pool, REFUND).await;
        decide(&pool, id, verdict).await.unwrap();
    }
    // Nobody can allow this one anymore.
    propose_until(&pool, REFUND, date(2020, 1, 1)).await;
    let mut connection = pool.acquire().await.unwrap();
    for person in [None, Some("customer-7")] {
        let waiting = agent_records::waiting(&mut connection, person).await;
        let ids: Vec<_> = waiting
            .unwrap()
            .iter()
            .map(|proposal| proposal.id)
            .collect();
        assert_eq!(ids, [open]);
    }
    let waiting = agent_records::waiting(&mut connection, Some("customer-8")).await;
    assert!(waiting.unwrap().is_empty());
}

#[sqlx::test]
async fn an_effect_and_its_record_are_saved_together(
    options: PgPoolOptions,
    owner: PgConnectOptions,
) {
    let pool = connect_as_app(options, owner).await;
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;
    credits::give_credit(&pool, id).await.unwrap();
    assert_eq!(count(&pool, CREDITS).await, 1);
    assert_eq!(count(&pool, OUTCOMES).await, 1);

    // The credit of this decision is already there, so its record must not stay either.
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;
    sqlx::query("insert into credits values ($1, 7, 500)")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    credits::give_credit(&pool, id).await.unwrap_err();
    assert_eq!(count(&pool, OUTCOMES).await, 1);
}

#[sqlx::test]
async fn a_killed_process_leaves_no_record_without_its_effect(
    options: PgPoolOptions,
    owner: PgConnectOptions,
) {
    let pool = connect_as_app(options, owner.clone()).await;
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;

    // This lock holds the other process between the record and the effect.
    let owner_pool = PgPool::connect_with(owner.clone()).await.unwrap();
    let mut lock = owner_pool.begin().await.unwrap();
    sqlx::query("lock table credits in access exclusive mode")
        .execute(&mut *lock)
        .await
        .unwrap();
    let mut child = start_child(&owner, id);
    let blocked = "select count(*) from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'";
    while count(&owner_pool, blocked).await == 0 {
        assert!(child.try_wait().unwrap().is_none(), "the process ended");
        sleep(Duration::from_millis(50)).await;
    }
    child.kill().unwrap();
    child.wait().unwrap();
    lock.rollback().await.unwrap();

    // Postgres may need a moment to see that the process is gone. The second try works.
    credits::give_credit(&pool, id).await.unwrap();
    assert_eq!(count(&pool, OUTCOMES).await, 1);
    assert_eq!(count(&pool, CREDITS).await, 1);
}

#[sqlx::test]
async fn finds_a_payment_whose_process_died(options: PgPoolOptions, owner: PgConnectOptions) {
    let pool = connect_as_app(options, owner.clone()).await;
    create_payments(&owner).await;
    let id = propose_and_allow(&pool, REFUND).await;
    let status = start_child(&owner, id).wait().unwrap();
    assert!(!status.success());

    let unfinished = agent_records::unfinished(&pool, 0).await.unwrap();
    assert_eq!(unfinished.len(), 1);
    assert_eq!(unfinished[0].id, id);
    assert_eq!(count(&pool, PAYMENTS).await, 1);
    // Not old enough to be a problem.
    assert!(
        agent_records::unfinished(&pool, 15)
            .await
            .unwrap()
            .is_empty()
    );

    // The same key again: the other service does not pay twice.
    credits::refund(&pool, id, async |key, _| {
        pay(&pool, key).await;
        Ok(Answer::Done)
    })
    .await
    .unwrap();
    assert_eq!(count(&pool, PAYMENTS).await, 1);
    assert!(
        agent_records::unfinished(&pool, 0)
            .await
            .unwrap()
            .is_empty()
    );
}

#[sqlx::test]
async fn only_a_final_answer_is_an_outcome(options: PgPoolOptions, owner: PgConnectOptions) {
    let pool = connect_as_app(options, owner).await;
    let id = propose_and_allow(&pool, REFUND).await;
    // Another call with the same key may be moving the money in this moment.
    for answer in ["timeout", "409: this key is in use", "500"] {
        credits::refund(&pool, id, async |_, _| bail!(answer))
            .await
            .unwrap_err();
    }
    assert_eq!(count(&pool, OUTCOMES).await, 0);

    let refused = async |_, _: &str| Ok(Answer::Refused("card_closed"));
    credits::refund(&pool, id, refused).await.unwrap();
    let failed = "select count(*) from agent_records
        where kind = 'failed' and reason_code = 'card_closed'";
    assert_eq!(count(&pool, failed).await, 1);
    // The card may be open now, but the record already says that nothing happened.
    credits::refund(&pool, id, never).await.unwrap();
}

#[sqlx::test]
async fn nothing_happens_without_an_approval(options: PgPoolOptions, owner: PgConnectOptions) {
    let pool = connect_as_app(options, owner).await;
    let id = propose(&pool, GIVE_CREDIT).await;
    credits::give_credit(&pool, id).await.unwrap_err();
    decide(&pool, id, Verdict::Denied).await.unwrap();
    credits::give_credit(&pool, id).await.unwrap_err();
    credits::give_credit(&pool, Uuid::nil()).await.unwrap_err();
    decide(&pool, Uuid::nil(), Verdict::Allowed)
        .await
        .unwrap_err();

    // The money moves before the outcome is saved, so the check must come before the call.
    let refund = propose(&pool, REFUND).await;
    credits::refund(&pool, refund, never).await.unwrap_err();
    decide(&pool, refund, Verdict::Denied).await.unwrap();
    credits::refund(&pool, refund, never).await.unwrap_err();

    let mut connection = pool.acquire().await.unwrap();
    agent_records::finish(&mut connection, refund, Outcome::Executed, None)
        .await
        .unwrap_err();
    drop(connection);

    // An approval is for one action.
    let refund = propose_and_allow(&pool, REFUND).await;
    credits::give_credit(&pool, refund).await.unwrap_err();
    let credit = propose_and_allow(&pool, GIVE_CREDIT).await;
    credits::refund(&pool, credit, never).await.unwrap_err();
    assert_eq!(count(&pool, CREDITS).await, 0);
    assert_eq!(count(&pool, OUTCOMES).await, 0);
}

#[sqlx::test]
async fn nothing_happens_with_other_arguments(options: PgPoolOptions, owner: PgConnectOptions) {
    let pool = connect_as_app(options, owner).await;
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;
    sqlx::query(
        "with old as (delete from agent_record_details returning *)
         insert into agent_record_details
         select decision_id, salt, replace(arguments, '500', '900000'), stated_reason, delete_after
         from old",
    )
    .execute(&pool)
    .await
    .unwrap();
    credits::give_credit(&pool, id).await.unwrap_err();
    assert_eq!(count(&pool, CREDITS).await, 0);
    assert_eq!(count(&pool, OUTCOMES).await, 0);

    // Because of the salt, nobody can compare the arguments of two decisions.
    propose(&pool, GIVE_CREDIT).await;
    let digests = "select count(distinct arguments_digest) from agent_records";
    assert_eq!(count(&pool, digests).await, 2);
}

#[sqlx::test]
async fn a_decision_has_one_proposal_and_one_verdict(
    options: PgPoolOptions,
    owner: PgConnectOptions,
) {
    let pool = connect_as_app(options, owner).await;
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;
    decide(&pool, id, Verdict::Denied).await.unwrap_err();
    decide(&pool, id, Verdict::Allowed).await.unwrap_err();
    sqlx::query(
        "insert into agent_records (decision_id, kind, agent, rules_version, on_behalf_of, action,
             arguments_digest)
         select decision_id, kind, agent, rules_version, on_behalf_of, 'refund', arguments_digest
         from agent_records where kind = 'proposed'",
    )
    .execute(&pool)
    .await
    .unwrap_err();
}

#[sqlx::test]
async fn an_action_has_one_outcome(options: PgPoolOptions, owner: PgConnectOptions) {
    let pool = connect_as_app(options, owner).await;
    let id = propose_and_allow(&pool, REFUND).await;
    credits::refund(&pool, id, async |_, _| Ok(Answer::Done))
        .await
        .unwrap();
    // The other service may have forgotten the key, so nobody sends it again.
    credits::refund(&pool, id, never).await.unwrap();

    // Another process may have read the approval before the outcome was there.
    let mut connection = pool.acquire().await.unwrap();
    for outcome in [Outcome::Executed, Outcome::Failed] {
        agent_records::finish(&mut connection, id, outcome, None)
            .await
            .unwrap_err();
    }
    assert_eq!(count(&pool, OUTCOMES).await, 1);
}

#[sqlx::test]
async fn twenty_attempts_have_one_effect(options: PgPoolOptions, owner: PgConnectOptions) {
    let pool = connect_as_app(options, owner).await;
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;
    let mut attempts = JoinSet::new();
    for _ in 0..20 {
        let pool = pool.clone();
        attempts.spawn(async move { credits::give_credit(&pool, id).await.is_ok() });
    }
    assert!(attempts.join_all().await.contains(&true));
    assert_eq!(count(&pool, CREDITS).await, 1);
    assert_eq!(count(&pool, OUTCOMES).await, 1);
    // A job that runs again after the effect is done, and not an error.
    credits::give_credit(&pool, id).await.unwrap();
    assert_eq!(count(&pool, CREDITS).await, 1);
}

#[sqlx::test]
async fn nobody_changes_a_record(options: PgPoolOptions, owner: PgConnectOptions) {
    let owner_pool = PgPool::connect_with(owner.clone()).await.unwrap();
    let pool = connect_as_app(options, owner.clone()).await;
    propose_and_allow(&pool, GIVE_CREDIT).await;
    for sql in [
        "update agent_records set decided_by = 'employee-4'",
        "delete from agent_records",
        "truncate agent_records",
        "drop table agent_records",
        "alter table agent_records disable trigger all",
        "delete from _sqlx_migrations",
        "insert into agent_records (decision_id, kind, agent, rules_version, on_behalf_of,
             decided_by, action, arguments_digest, recorded_at)
         select decision_id, 'executed', agent, rules_version, on_behalf_of, 'employee-3', action,
             arguments_digest, '2020-01-01'
         from agent_records limit 1",
        "insert into agent_records (seq, decision_id, kind, agent, rules_version, on_behalf_of,
             decided_by, action, arguments_digest)
         overriding system value
         select -1, decision_id, 'executed', agent, rules_version, on_behalf_of, 'employee-3',
             action, arguments_digest
         from agent_records limit 1",
    ] {
        let error = sqlx::query(sql).execute(&pool).await.unwrap_err();
        let code = error.as_database_error().unwrap().code().unwrap();
        assert_eq!(code, "42501", "{sql}: {error}");
    }
    // The owner has the permission, and the triggers stop a mistake.
    for sql in [
        "update agent_records set decided_by = 'employee-4'",
        "delete from agent_records",
        "truncate agent_records",
    ] {
        let error = sqlx::query(sql).execute(&owner_pool).await.unwrap_err();
        assert!(error.to_string().contains("append-only"), "{sql}: {error}");
    }
}

#[sqlx::test]
async fn the_api_does_not_start_as_the_owner(options: PgPoolOptions, owner: PgConnectOptions) {
    let owner_pool = PgPool::connect_with(owner.clone()).await.unwrap();
    agent_records::check_role(&owner_pool).await.unwrap_err();
    // This login has the role `app` now, and can become the owner again.
    let pool = connect_as_app(options, owner.clone()).await;
    agent_records::check_role(&pool).await.unwrap_err();

    // A user belongs to the whole server, so this test does not touch the password of `app`.
    let name = format!("app_{}", Uuid::now_v7().simple());
    let run = async |sql: String| {
        let sql = AssertSqlSafe(sql);
        sqlx::raw_sql(sql).execute(&owner_pool).await.unwrap()
    };
    run(format!(
        "create role {name} login password 'test' in role app"
    ))
    .await;
    let login = owner.clone().username(&name).password("test");
    let login = PgPool::connect_with(login).await.unwrap();
    let as_app = agent_records::check_role(&login).await;
    // It has no permission of the owner, until it says `set role`.
    let owner = owner.get_username();
    run(format!("grant {owner} to {name} with inherit false")).await;
    let as_member = agent_records::check_role(&login).await;
    login.close().await;
    run(format!("drop role {name}")).await;
    as_app.unwrap();
    as_member.unwrap_err();
}

#[sqlx::test]
async fn old_details_go_and_the_records_stay(options: PgPoolOptions, owner: PgConnectOptions) {
    const ALL: &str = "select string_agg(agent_records::text, '' order by seq) from agent_records";
    let pool = connect_as_app(options, owner).await;
    let id = propose_until(&pool, REFUND, date(2000, 1, 1)).await;
    decide(&pool, id, Verdict::Allowed).await.unwrap();
    // The approval is over, also before something deletes the details.
    credits::refund(&pool, id, never).await.unwrap_err();
    let before: String = sqlx::query_scalar(ALL).fetch_one(&pool).await.unwrap();
    assert!(!before.contains("cents"));

    assert_eq!(agent_records::delete_old_details(&pool).await.unwrap(), 1);
    let after: String = sqlx::query_scalar(ALL).fetch_one(&pool).await.unwrap();
    assert_eq!(before, after);

    // The other service can still say what happened to an old action.
    assert_eq!(agent_records::unfinished(&pool, 0).await.unwrap().len(), 1);
    let mut connection = pool.acquire().await.unwrap();
    agent_records::finish(&mut connection, id, Outcome::Executed, Some("asked_later"))
        .await
        .unwrap();
    drop(connection);
    assert!(
        agent_records::unfinished(&pool, 0)
            .await
            .unwrap()
            .is_empty()
    );
}
```
