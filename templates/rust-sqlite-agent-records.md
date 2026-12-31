---
title: "Agent Records Template in Rust with SQLite"
version: "4.14.0"
updated: "2026-12-31"
tier: 2
---

# Agent Records Template in Rust with SQLite

Saves what an AI agent asked for, who decided, and what came out, in the SQLite file that the project already
has. Read [What an agent did](../stack/agent-records.md) first: it says when a project needs this, and what it
does not prove. For Postgres, use [the other template](rust-agent-records.md).

It adds to the [Rust with SQLite template](rust-sqlite.md). CI runs the tests on this page. Two of them kill the
process: between the record and the effect, and after another service did its part.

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
3. Run `cargo sqlx migrate run` and then `cargo sqlx prepare`, as before. With the
   [jobs template](rust-sqlite-jobs.md), add `--ignore-missing` to the first one.

## The limit of SQLite

SQLite has no users. The triggers stop a mistake in the code, and nothing more: whoever opens the file can drop
the table or the triggers. When the API must not be able to change a record, use Postgres.

- Keep `synchronous` at its default, `full`. With `normal`, a power failure can lose the last records.
- A migration that rebuilds `agent_records` drops its triggers. Create them again in the same migration.

## How an action happens

The steps are the same as in Postgres. Read [how an action happens](rust-agent-records.md#how-an-action-happens).

## What to run, and when

This page has the functions, and no schedule. Call them from a [background job](rust-sqlite-jobs.md) or a timer.

- **Every few minutes:** `unfinished(&pool, 15)`. Alert when it returns something. The action may have happened,
  so ask the other service with the same identifier, and save the answer with `finish`. For an action that can never
  work, save `Failed` with `finish`.
- **Once a day:** `delete_old_details`. The day in `delete_details_after` is also the last day of the approval. An older
  backup still has the text.
- **When the project no longer needs old records:** write a migration that drops the trigger
  `agent_records_no_delete`, deletes by `recorded_at`, and creates the trigger again.

## Files

### `migrations/0005_agent_records.sql`

```sql
-- What an agent asked for, who decided, and what came out. Rows are only added.
create table agent_records (
    seq integer primary key autoincrement constraint agent_records_order check (seq > 0),
    schema_version integer not null default 1,
    decision_id text not null,
    kind text not null check (kind in ('proposed', 'allowed', 'denied', 'executed', 'failed')),
    agent text not null,
    model text,
    rules_version text not null,
    on_behalf_of text not null,
    decided_by text check ((decided_by is null) = (kind = 'proposed')),
    action text not null,
    arguments_digest blob not null check (length(arguments_digest) = 32),
    reason_code text,
    trace_id text,
    recorded_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) strict;
create unique index agent_records_one_proposal on agent_records (decision_id)
    where kind = 'proposed';
create unique index agent_records_one_verdict on agent_records (decision_id)
    where kind in ('allowed', 'denied');
create unique index agent_records_one_outcome on agent_records (decision_id)
    where kind in ('executed', 'failed');

-- The only place for personal data, because these rows can be deleted.
create table agent_record_details (
    decision_id text primary key,
    salt blob not null check (length(salt) = 32),
    arguments text not null,
    stated_reason text,
    delete_after text not null
) strict;

create trigger agent_records_no_update before update on agent_records
begin
    select raise(abort, 'agent_records is append-only');
end;
create trigger agent_records_no_delete before delete on agent_records
begin
    select raise(abort, 'agent_records is append-only');
end;
-- `insert or replace` deletes the old row without the trigger above.
create trigger agent_records_no_replace before insert on agent_records
when exists (
    select 1 from agent_records
    where seq = new.seq
        or (decision_id = new.decision_id and (
            kind = new.kind
            or (kind in ('allowed', 'denied') and new.kind in ('allowed', 'denied'))
            or (kind in ('executed', 'failed') and new.kind in ('executed', 'failed'))
        ))
)
begin
    select raise(abort, 'agent_records is append-only');
end;
-- Inside one statement, 'now' is always the same moment.
create trigger agent_records_no_other_time before insert on agent_records
when new.recorded_at <> strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
begin
    select raise(abort, 'agent_records sets the time');
end;
```

### `migrations/0006_credits.sql`

```sql
create table credits (
    decision_id text primary key,
    customer_id integer not null,
    cents integer not null check (cents > 0)
) strict;
```

### `src/agent_records.rs`

```rust
//! What an AI agent asked for, who decided, and what came out.
//!
//! The code that runs the action calls these functions. The model never does.

use anyhow::{Context, ensure};
use jiff::{Timestamp, civil::Date};
use sha2::{Digest, Sha256};
use sqlx::{SqliteConnection, SqlitePool};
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

/// An allowed action without an outcome. It may have happened: ask the other service.
pub struct Unfinished {
    pub id: Uuid,
    pub action: String,
    pub allowed_at: Timestamp,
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
pub async fn propose(pool: &SqlitePool, proposal: &Proposal<'_>) -> anyhow::Result<Uuid> {
    let id = Uuid::now_v7();
    let key = id.to_string();
    let mut salt = [0; 32];
    getrandom::fill(&mut salt).context("make a salt")?;
    let salt = &salt[..];
    let digest = &digest(salt, proposal.arguments)[..];
    let delete_after = proposal.delete_details_after.to_string();
    let mut transaction = pool.begin_with("begin immediate").await.context("begin")?;
    sqlx::query!(
        "insert into agent_record_details (decision_id, salt, arguments, stated_reason, delete_after)
         values ($1, $2, $3, $4, $5)",
        key,
        salt,
        proposal.arguments,
        proposal.stated_reason,
        delete_after,
    )
    .execute(&mut *transaction)
    .await
    .context("insert details")?;
    sqlx::query!(
        "insert into agent_records (decision_id, kind, agent, model, rules_version, on_behalf_of,
             action, arguments_digest, trace_id)
         values ($1, 'proposed', $2, $3, $4, $5, $6, $7, $8)",
        key,
        proposal.agent,
        proposal.model,
        proposal.rules_version,
        proposal.on_behalf_of,
        proposal.action,
        digest,
        proposal.trace_id,
    )
    .execute(&mut *transaction)
    .await
    .context("insert proposal")?;
    transaction.commit().await.context("commit")?;
    Ok(id)
}

/// Saves the decision about a proposal. There is only one for each proposal.
///
/// `decided_by` is the person of the session, after you checked their permission, or the name of
/// the rule. Never take it from the model or from the body of a request.
pub async fn decide(
    connection: &mut SqliteConnection,
    id: Uuid,
    verdict: Verdict,
    decided_by: &str,
    reason_code: Option<&str>,
) -> anyhow::Result<()> {
    let key = id.to_string();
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
        key,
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
pub async fn approved(
    connection: &mut SqliteConnection,
    id: Uuid,
) -> anyhow::Result<Option<Approved>> {
    let key = id.to_string();
    let finished = sqlx::query_scalar!(
        r#"select exists (
               select 1 from agent_records
               where decision_id = $1 and kind in ('executed', 'failed')
           ) as "finished!: bool""#,
        key,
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
         where decision_id = $1 and kind = 'allowed' and delete_after >= date('now')",
        key,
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
    connection: &mut SqliteConnection,
    id: Uuid,
    outcome: Outcome,
    reason_code: Option<&str>,
) -> anyhow::Result<()> {
    let key = id.to_string();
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
        key,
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
pub async fn unfinished(pool: &SqlitePool, minutes: u32) -> anyhow::Result<Vec<Unfinished>> {
    let rows = sqlx::query!(
        r#"select decision_id as "id: uuid::fmt::Hyphenated", action,
               recorded_at as "recorded_at: jiff_sqlx::Timestamp"
           from agent_records allowed
           where kind = 'allowed'
               and recorded_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || $1 || ' minutes')
               and not exists (
                   select 1 from agent_records
                   where decision_id = allowed.decision_id and kind in ('executed', 'failed')
               )
           order by seq"#,
        minutes,
    )
    .fetch_all(pool)
    .await
    .context("select unfinished actions")?;
    let unfinished = rows.into_iter().map(|row| Unfinished {
        id: row.id.into(),
        action: row.action,
        allowed_at: row.recorded_at.to_jiff(),
    });
    Ok(unfinished.collect())
}

/// Deletes the details whose last day is over. Run it once a day. The records stay.
pub async fn delete_old_details(pool: &SqlitePool) -> anyhow::Result<u64> {
    let result = sqlx::query!("delete from agent_record_details where delete_after < date('now')")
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
use sqlx::SqlitePool;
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
pub async fn give_credit(pool: &SqlitePool, id: Uuid) -> anyhow::Result<()> {
    let mut transaction = pool.begin_with("begin immediate").await.context("begin")?;
    let Some(approved) = agent_records::approved(&mut transaction, id).await? else {
        return Ok(());
    };
    ensure!(approved.action == GIVE_CREDIT, "{id} is another action");
    // First the record: of two attempts at the same time, one stops here.
    agent_records::finish(&mut transaction, id, Outcome::Executed, None).await?;
    let credit: Credit = serde_json::from_str(&approved.arguments).context("read arguments")?;
    let key = id.to_string();
    sqlx::query!(
        "insert into credits (decision_id, customer_id, cents) values ($1, $2, $3)",
        key,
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
pub async fn refund<F>(pool: &SqlitePool, id: Uuid, send: F) -> anyhow::Result<()>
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

Without this, SQLite keeps a deleted text in the file until it needs the space.

```diff
-        .journal_mode(SqliteJournalMode::Wal);
+        .journal_mode(SqliteJournalMode::Wal)
+        // Deleted text does not stay in the free pages of the file.
+        .pragma("secure_delete", "on");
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
use sqlx::{ConnectOptions, SqlitePool};
use tokio::{task::JoinSet, time::sleep};
use uuid::Uuid;

/// The last day of an approval.
const FAR: Date = date(2999, 12, 31);
const OUTCOMES: &str = "select count(*) from agent_records where kind in ('executed', 'failed')";
const CREDITS: &str = "select count(*) from credits";
const PAYMENTS: &str = "select count(*) from payments";

async fn propose(pool: &SqlitePool, action: &str) -> Uuid {
    propose_until(pool, action, FAR).await
}

async fn propose_until(pool: &SqlitePool, action: &str, last_day: Date) -> Uuid {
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
    agent_records::propose(pool, &proposal).await.unwrap()
}

async fn decide(pool: &SqlitePool, id: Uuid, verdict: Verdict) -> anyhow::Result<()> {
    let mut connection = pool.acquire().await?;
    agent_records::decide(&mut connection, id, verdict, "employee-3", None).await
}

async fn propose_and_allow(pool: &SqlitePool, action: &str) -> Uuid {
    let id = propose(pool, action).await;
    decide(pool, id, Verdict::Allowed).await.unwrap();
    id
}

async fn count(pool: &SqlitePool, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
}

/// This test program again, in another process, with only the function `child`.
fn start_child(pool: &SqlitePool, id: Uuid) -> Child {
    Command::new(env::current_exe().unwrap())
        .args(["--exact", "child", "--ignored"])
        .env(
            "CHILD_DATABASE_URL",
            pool.connect_options().to_url_lossy().as_str(),
        )
        .env("CHILD_DECISION", id.to_string())
        .spawn()
        .unwrap()
}

#[tokio::test]
#[ignore = "other tests start it"]
async fn child() {
    let url = env::var("CHILD_DATABASE_URL").unwrap();
    let id = env::var("CHILD_DECISION").unwrap().parse().unwrap();
    let pool = SqlitePool::connect(&url).await.unwrap();
    let mut connection = pool.acquire().await.unwrap();
    let approved = agent_records::approved(&mut connection, id)
        .await
        .unwrap()
        .unwrap();
    drop(connection);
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
async fn pay(pool: &SqlitePool, key: Uuid) {
    sqlx::query("insert into payments values ($1) on conflict do nothing")
        .bind(key.to_string())
        .execute(pool)
        .await
        .unwrap();
}

async fn create_payments(pool: &SqlitePool) {
    sqlx::query("create table payments (id text primary key) strict")
        .execute(pool)
        .await
        .unwrap();
}

#[sqlx::test]
async fn an_effect_and_its_record_are_saved_together(pool: SqlitePool) {
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;
    credits::give_credit(&pool, id).await.unwrap();
    assert_eq!(count(&pool, CREDITS).await, 1);
    assert_eq!(count(&pool, OUTCOMES).await, 1);

    // The credit of this decision is already there, so its record must not stay either.
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;
    sqlx::query("insert into credits values ($1, 7, 500)")
        .bind(id.to_string())
        .execute(&pool)
        .await
        .unwrap();
    credits::give_credit(&pool, id).await.unwrap_err();
    assert_eq!(count(&pool, OUTCOMES).await, 1);
}

#[sqlx::test]
async fn a_killed_process_leaves_no_record_without_its_effect(pool: SqlitePool) {
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;

    // Counting to the end of this view takes years, so the other process stops at the credit.
    for sql in [
        "create view numbers as
         with recursive n (i) as (select 1 union all select i + 1 from n) select i from n",
        "create trigger wait before insert on credits
         begin select raise(abort, 'the end') from numbers where i < 0; end",
    ] {
        sqlx::query(sql).execute(&pool).await.unwrap();
    }
    let mut child = start_child(&pool, id);
    // The other process has the only lock for writing when this one cannot get it.
    let mut other = pool.acquire().await.unwrap();
    sqlx::query("pragma busy_timeout = 0")
        .execute(&mut *other)
        .await
        .unwrap();
    while sqlx::query("begin immediate")
        .execute(&mut *other)
        .await
        .is_ok()
    {
        sqlx::query("rollback").execute(&mut *other).await.unwrap();
        assert!(child.try_wait().unwrap().is_none(), "the process ended");
        sleep(Duration::from_millis(20)).await;
    }
    sleep(Duration::from_millis(200)).await;
    assert!(child.try_wait().unwrap().is_none(), "the process ended");
    child.kill().unwrap();
    child.wait().unwrap();
    drop(other);

    assert_eq!(count(&pool, OUTCOMES).await, 0);
    assert_eq!(count(&pool, CREDITS).await, 0);
    sqlx::query("drop trigger wait")
        .execute(&pool)
        .await
        .unwrap();
    credits::give_credit(&pool, id).await.unwrap();
    assert_eq!(count(&pool, OUTCOMES).await, 1);
    assert_eq!(count(&pool, CREDITS).await, 1);
}

#[sqlx::test]
async fn finds_a_payment_whose_process_died(pool: SqlitePool) {
    create_payments(&pool).await;
    let id = propose_and_allow(&pool, REFUND).await;
    let status = start_child(&pool, id).wait().unwrap();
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
async fn only_a_final_answer_is_an_outcome(pool: SqlitePool) {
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
async fn nothing_happens_without_an_approval(pool: SqlitePool) {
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
async fn nothing_happens_with_other_arguments(pool: SqlitePool) {
    let id = propose_and_allow(&pool, GIVE_CREDIT).await;
    sqlx::query("update agent_record_details set arguments = replace(arguments, '500', '900000')")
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
async fn a_decision_has_one_proposal_and_one_verdict(pool: SqlitePool) {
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
async fn an_action_has_one_outcome(pool: SqlitePool) {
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
async fn twenty_attempts_have_one_effect(pool: SqlitePool) {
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
async fn nobody_changes_a_record(pool: SqlitePool) {
    propose_and_allow(&pool, GIVE_CREDIT).await;
    for sql in [
        "update agent_records set decided_by = 'employee-4'",
        "delete from agent_records",
        "insert or replace into agent_records select * from agent_records where kind = 'allowed'",
        "insert or replace into agent_records (decision_id, kind, agent, rules_version, on_behalf_of,
             decided_by, action, arguments_digest)
         select decision_id, 'denied', agent, rules_version, on_behalf_of, 'employee-4', action,
             arguments_digest
         from agent_records where kind = 'allowed'",
        "insert into agent_records (decision_id, kind, agent, rules_version, on_behalf_of,
             decided_by, action, arguments_digest, recorded_at)
         select decision_id, 'executed', agent, rules_version, on_behalf_of, 'employee-3', action,
             arguments_digest, '2020-01-01T00:00:00.000Z'
         from agent_records where kind = 'allowed'",
        "insert into agent_records (seq, decision_id, kind, agent, rules_version, on_behalf_of,
             decided_by, action, arguments_digest)
         select -1, decision_id, 'executed', agent, rules_version, on_behalf_of, 'employee-3',
             action, arguments_digest
         from agent_records where kind = 'allowed'",
    ] {
        let error = sqlx::query(sql).execute(&pool).await.unwrap_err();
        assert!(error.to_string().contains("agent_records"), "{sql}: {error}");
    }
    let allowed = "select count(*) from agent_records
        where kind = 'allowed' and decided_by = 'employee-3'";
    assert_eq!(count(&pool, allowed).await, 1);
}

#[sqlx::test]
async fn old_details_go_and_the_records_stay(pool: SqlitePool) {
    const ALL: &str = "select group_concat(seq || kind || decision_id || hex(arguments_digest)
        || on_behalf_of || recorded_at) from agent_records";
    let id = propose_until(&pool, REFUND, date(2000, 1, 1)).await;
    decide(&pool, id, Verdict::Allowed).await.unwrap();
    // The approval is over, also before something deletes the details.
    credits::refund(&pool, id, never).await.unwrap_err();
    let before: String = sqlx::query_scalar(ALL).fetch_one(&pool).await.unwrap();

    // As the API connects, because that also erases the text from the file.
    let options = pool.connect_options();
    let api = api::db::connect(options.to_url_lossy().as_str())
        .await
        .unwrap();
    assert_eq!(agent_records::delete_old_details(&api).await.unwrap(), 1);
    sqlx::query("pragma wal_checkpoint(truncate)")
        .execute(&api)
        .await
        .unwrap();
    let file = std::fs::read(options.get_filename()).unwrap();
    let reason = b"The package was late.";
    assert!(!file.windows(reason.len()).any(|text| text == reason));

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
