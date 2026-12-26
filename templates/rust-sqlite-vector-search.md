---
title: "Template: Vector Search in Rust with SQLite"
version: "4.5.1"
updated: "2026-12-26"
tier: 2
---

# Vector Search in Rust with SQLite Template

Adds search by meaning to the [Rust with SQLite template](rust-sqlite.md), with no new crate and no server. Read
[Vector Search](../stack/vector-search.md) first: it says when a project needs this. CI runs the tests on this page.

1. In the project of that template, run:

   ```bash
   cargo add tokio@1.55.0 --features sync
   ```

2. Create the files below, and make the [change](#change) to `src/lib.rs`.
3. Set `DIMENSIONS` to the size that your embedding model returns, and the length in the migration to 4 times that
   number. All rows must come from one model. SQLite cannot see a mix of two models with the same size, so create every
   embedding again when you change the model.
4. Run `cargo sqlx migrate run --ignore-missing` and `cargo sqlx prepare`.
5. In a [background job](rust-sqlite-jobs.md), read the `content` of the document, split it into parts of a few paragraphs, leave
   out the empty ones, and create an embedding for each part. Then call `passages::save` with the same `content`. The call to the model is slow
   and can fail, so it does not belong in the request that saves the text. `save` replaces every passage of the document,
   so the job can run twice. When the text changed in the meantime, `save` stores nothing and returns `false`: the job of
   the new text does the work.
6. When the text of a document changes, call `passages::remove` and enqueue its job, all in the transaction that changes
   the text. The passages of a deleted document disappear with it. If your project archives documents instead, call
   `remove` for them too, and add that condition to the `select` in `save`.

**A migration that copies `documents` to a new table and drops the old one also deletes every passage.** Enqueue a job
for every document after it.

The search reads every passage of one tenant and compares it with the question. The answer is exact, and the time grows
with the passages of that tenant only. SQLite keeps the vectors in the same file, transaction, and backup as the text.

**Load:** two searches run at the same time, and the others wait for their turn, so the rest of the API keeps its
connections. On two cores, that gave about 125 searches a second for a tenant with 1,000 texts, 27 with 5,000, and 7 with
20,000. When people ask more often than that, the wait grows.

## Code

### `migrations/0004_passages.sql`

```sql
-- When your project already has this table, use its name here and in `src/passages.rs`, and replace the statement with the
-- key that `passages` needs: create unique index documents_id_tenant on documents (id, tenant_id);
create table documents (
    id integer primary key,
    tenant_id integer not null,
    content text not null,
    unique (id, tenant_id)
) strict;

create table passages (
    id integer primary key,
    tenant_id integer not null,
    document_id integer not null,
    part integer not null,
    content text not null check (content <> ''),
    -- 1,536 numbers of 4 bytes. All rows come from one embedding model.
    embedding blob not null check (length(embedding) = 6144),
    unique (document_id, part),
    foreign key (document_id, tenant_id) references documents (id, tenant_id)
        on delete cascade on update cascade
) strict;

create index passages_tenant on passages (tenant_id);
```

### `src/passages.rs`

```rust
//! Finds the passages whose meaning is closest to a question, by reading all of one tenant.

use anyhow::{Context, ensure};
use sqlx::{SqliteExecutor, SqlitePool};
use tokio::sync::Semaphore;

/// The size that the embedding model returns. The migration has the same size in bytes.
pub const DIMENSIONS: usize = 1536;

/// Rows in memory at the same time: about 1.5 MB.
const PAGE: i64 = 256;

/// A search keeps a connection and a core busy. The pool has 10 connections, and the API needs the others.
static SEARCHES: Semaphore = Semaphore::const_new(2);

/// One part of a document, with the embedding of that part.
pub struct Passage {
    pub content: String,
    pub embedding: Vec<f32>,
}

#[derive(Debug, PartialEq)]
pub struct Match {
    pub id: i64,
    pub document_id: i64,
    pub content: String,
    /// 1 for the same direction, and -1 for the opposite one.
    pub similarity: f32,
}

/// Replaces the passages of a document. `text` is what the job read before it asked the model. Returns
/// false when the document changed or disappeared since then, and stores nothing.
pub async fn save(
    pool: &SqlitePool,
    document_id: i64,
    text: &str,
    passages: &[Passage],
) -> anyhow::Result<bool> {
    let embeddings = passages
        .iter()
        .map(|passage| to_bytes(&passage.embedding))
        .collect::<anyhow::Result<Vec<_>>>()?;
    // Waits for another write to finish, so the text cannot change after the check.
    let mut transaction = pool.begin_with("begin immediate").await?;
    let tenant_id = sqlx::query_scalar!(
        "select tenant_id from documents where id = $1 and content = $2",
        document_id,
        text,
    )
    .fetch_optional(&mut *transaction)
    .await
    .context("read the document")?;
    let Some(tenant_id) = tenant_id else {
        return Ok(false);
    };
    remove(&mut *transaction, document_id).await?;
    for (part, (passage, embedding)) in (0_i64..).zip(passages.iter().zip(embeddings)) {
        sqlx::query!(
            "insert into passages (tenant_id, document_id, part, content, embedding)
             values ($1, $2, $3, $4, $5)",
            tenant_id,
            document_id,
            part,
            passage.content,
            embedding,
        )
        .execute(&mut *transaction)
        .await
        .context("insert passage")?;
    }
    transaction.commit().await?;
    Ok(true)
}

/// Takes a document out of the search. Call it in the transaction that changes the text.
pub async fn remove(executor: impl SqliteExecutor<'_>, document_id: i64) -> anyhow::Result<()> {
    sqlx::query!("delete from passages where document_id = $1", document_id)
        .execute(executor)
        .await
        .context("delete passages")?;
    Ok(())
}

/// The closest passages of one tenant, the closest first.
pub async fn nearest(
    pool: &SqlitePool,
    tenant_id: i64,
    question: &[f32],
    limit: usize,
) -> anyhow::Result<Vec<Match>> {
    let question = unit(question)?;
    let _turn = SEARCHES.acquire().await?;
    // One transaction, so that every page reads the same moment.
    let mut transaction = pool.begin().await?;
    let mut best: Vec<(f32, i64)> = Vec::new();
    let mut last = i64::MIN;
    loop {
        let rows = sqlx::query!(
            "select id, embedding from passages
             where tenant_id = $1 and id > $2 order by id limit $3",
            tenant_id,
            last,
            PAGE,
        )
        .fetch_all(&mut *transaction)
        .await
        .context("read passages")?;
        let Some(row) = rows.last() else { break };
        last = row.id;
        best.extend(
            rows.iter()
                .map(|row| (similarity(&question, &row.embedding), row.id)),
        );
        best.sort_by(|a, b| b.0.total_cmp(&a.0));
        best.truncate(limit);
    }
    let mut matches = Vec::with_capacity(best.len());
    for (similarity, id) in best {
        let row = sqlx::query!(
            "select document_id, content from passages where id = $1",
            id
        )
        .fetch_one(&mut *transaction)
        .await
        .context("read the text of a passage")?;
        matches.push(Match {
            id,
            document_id: row.document_id,
            content: row.content,
            similarity,
        });
    }
    Ok(matches)
}

/// The same direction with length 1, so that a product is enough to compare two of them.
fn unit(embedding: &[f32]) -> anyhow::Result<Vec<f32>> {
    ensure!(
        embedding.len() == DIMENSIONS,
        "expected {DIMENSIONS} dimensions, and got {}",
        embedding.len()
    );
    let length = embedding.iter().map(|x| x * x).sum::<f32>().sqrt();
    ensure!(length.is_normal(), "the embedding has no direction");
    Ok(embedding.iter().map(|x| x / length).collect())
}

fn to_bytes(embedding: &[f32]) -> anyhow::Result<Vec<u8>> {
    let unit = unit(embedding)?;
    Ok(unit.into_iter().flat_map(f32::to_le_bytes).collect())
}

fn similarity(question: &[f32], embedding: &[u8]) -> f32 {
    let (numbers, _) = embedding.as_chunks::<4>();
    question
        .iter()
        .zip(numbers)
        .map(|(a, b)| a * f32::from_le_bytes(*b))
        .sum()
}
```

## Change

Add the line with `+`. CI applies this block too.

### Change `src/lib.rs`

```diff
 pub mod notes;
+pub mod passages;
```

## Tests

### `tests/passages.rs`

```rust
use std::{
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};

use api::{
    db,
    passages::{DIMENSIONS, Passage, nearest, remove, save},
};
use sqlx::SqlitePool;
use tempfile::{TempDir, tempdir};
use tokio::task::JoinSet;

/// A vector that points mostly to one axis, so the similarities are known.
fn embedding(axis: usize, noise: f32) -> Vec<f32> {
    let mut vector = vec![0.0; DIMENSIONS];
    vector[axis] = 1.0;
    vector[axis + 1] = noise;
    vector
}

async fn document(pool: &SqlitePool, tenant: i64, content: &str) -> i64 {
    sqlx::query_scalar("insert into documents (tenant_id, content) values ($1, $2) returning id")
        .bind(tenant)
        .bind(content)
        .fetch_one(pool)
        .await
        .unwrap()
}

fn passage(content: &str, embedding: Vec<f32>) -> Passage {
    Passage {
        content: content.to_owned(),
        embedding,
    }
}

/// Adds a document with one passage.
async fn add(pool: &SqlitePool, tenant: i64, content: &str, embedding: Vec<f32>) -> i64 {
    let id = document(pool, tenant, content).await;
    let passages = [passage(content, embedding)];
    assert!(save(pool, id, content, &passages).await.unwrap());
    id
}

async fn found(pool: &SqlitePool, tenant: i64) -> Vec<String> {
    let matches = nearest(pool, tenant, &embedding(0, 0.0), 10).await.unwrap();
    matches.into_iter().map(|found| found.content).collect()
}

/// A database in a file, because the one in memory does not let others write during a read.
async fn with_documents(count: i16) -> (SqlitePool, TempDir) {
    let directory = tempdir().unwrap();
    let url = format!("sqlite://{}/app.db", directory.path().display());
    let pool = db::connect(&url).await.unwrap();
    for n in 0..count {
        let noise = f32::from(n) / 100.0;
        add(&pool, 1, &format!("old {n}"), embedding(0, noise)).await;
    }
    (pool, directory)
}

#[tokio::test]
async fn finds_the_closest_passages_of_one_tenant() {
    let pool = db::connect("sqlite::memory:").await.unwrap();
    // More than two pages. The closest passage has the least noise, and is not the first one.
    for n in 0..600_i16 {
        let noise = f32::from(n - 400) / 100.0 + 0.001;
        add(&pool, 1, &format!("text {n}"), embedding(0, noise)).await;
    }
    add(&pool, 2, "of another tenant", embedding(0, 0.0)).await;

    // The length of the question does not matter.
    let question: Vec<f32> = embedding(0, 0.0).iter().map(|x| x * 7.0).collect();
    let matches = nearest(&pool, 1, &question, 3).await.unwrap();
    let texts: Vec<&str> = matches.iter().map(|found| &*found.content).collect();
    assert_eq!(texts, ["text 400", "text 399", "text 401"]);
    assert!((matches[0].similarity - 1.0).abs() < 1e-5);

    assert_eq!(found(&pool, 2).await, ["of another tenant"]);
    assert!(found(&pool, 3).await.is_empty());
}

#[tokio::test]
async fn a_job_that_runs_twice_leaves_one_passage_for_each_part() {
    let pool = db::connect("sqlite::memory:").await.unwrap();
    let id = document(&pool, 1, "first second").await;
    let first = passage("first", embedding(0, 0.0));
    let second = passage("second", embedding(0, 0.5));
    let parts = [first, second];
    for _ in 0..2 {
        assert!(save(&pool, id, "first second", &parts).await.unwrap());
        assert_eq!(found(&pool, 1).await, ["first", "second"]);
    }
    // Another way to split the same text can have fewer parts.
    assert!(save(&pool, id, "first second", &parts[1..]).await.unwrap());
    assert_eq!(found(&pool, 1).await, ["second"]);
}

#[tokio::test]
async fn a_late_job_does_not_bring_an_old_text_back() {
    let (pool, _directory) = with_documents(0).await;
    let id = add(&pool, 1, "the price is 10", embedding(0, 0.0)).await;
    let other = add(&pool, 1, "the price is 10", embedding(0, 0.0)).await;

    let mut change = pool.begin_with("begin immediate").await.unwrap();
    sqlx::query("update documents set content = 'the price is 20' where id = $1")
        .bind(id)
        .execute(&mut *change)
        .await
        .unwrap();
    remove(&mut *change, id).await.unwrap();
    // This job read the old text, and finishes while the change is not visible yet.
    let late = tokio::spawn({
        let pool = pool.clone();
        async move {
            let old = [passage("the price is 10", embedding(0, 0.0))];
            save(&pool, id, "the price is 10", &old).await
        }
    });
    tokio::time::sleep(Duration::from_millis(200)).await;
    change.commit().await.unwrap();
    assert!(!late.await.unwrap().unwrap());

    // The other document still has this text.
    let matches = nearest(&pool, 1, &embedding(0, 0.0), 10).await.unwrap();
    let documents: Vec<i64> = matches.iter().map(|found| found.document_id).collect();
    assert_eq!(documents, [other]);
}

#[tokio::test]
async fn a_deleted_document_leaves_the_search() {
    let pool = db::connect("sqlite::memory:").await.unwrap();
    let id = add(&pool, 1, "old", embedding(0, 0.0)).await;
    add(&pool, 1, "new", embedding(0, 0.5)).await;
    sqlx::query("delete from documents where id = $1")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(found(&pool, 1).await, ["new"]);
    let late = [passage("old", embedding(0, 0.0))];
    assert!(!save(&pool, id, "old", &late).await.unwrap());
}

#[tokio::test]
async fn a_document_takes_its_passages_to_another_tenant() {
    let pool = db::connect("sqlite::memory:").await.unwrap();
    add(&pool, 1, "text", embedding(0, 0.0)).await;
    sqlx::query("update documents set tenant_id = 2")
        .execute(&pool)
        .await
        .unwrap();
    assert!(found(&pool, 1).await.is_empty());
    assert_eq!(found(&pool, 2).await, ["text"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_search_sees_one_moment_while_others_write() {
    let (pool, _directory) = with_documents(400).await;
    let writer = tokio::spawn({
        let pool = pool.clone();
        async move {
            // The closest passages change all the time, and the tenant always has about 400.
            for n in 0..400_i16 {
                sqlx::query("delete from documents where content = $1")
                    .bind(format!("old {n}"))
                    .execute(&pool)
                    .await
                    .unwrap();
                add(&pool, 1, &format!("new {n}"), embedding(0, 9.0)).await;
            }
        }
    });
    let mut searches = 0;
    while !writer.is_finished() {
        let found = nearest(&pool, 1, &embedding(0, 0.0), 50).await.unwrap();
        assert_eq!(found.len(), 50);
        searches += 1;
    }
    writer.await.unwrap();
    assert!(searches > 10, "only {searches} searches during the writes");
}

#[tokio::test(flavor = "multi_thread")]
async fn many_searches_leave_connections_for_the_rest_of_the_api() {
    let (pool, _directory) = with_documents(600).await;
    let finished = Arc::new(AtomicUsize::new(0));
    let mut searches = JoinSet::new();
    for _ in 0..30 {
        let (pool, finished) = (pool.clone(), finished.clone());
        searches.spawn(async move {
            let found = nearest(&pool, 1, &embedding(0, 0.0), 3).await;
            finished.fetch_add(1, Ordering::Relaxed);
            found
        });
    }
    tokio::time::sleep(Duration::from_millis(20)).await;
    let before = finished.load(Ordering::Relaxed);
    sqlx::query("select 1").execute(&pool).await.unwrap();
    let waited = finished.load(Ordering::Relaxed) - before;
    // The pool has 10 connections. Without the limit, this query waits for about 20 searches.
    assert!(waited < 10, "waited for {waited} searches");
    while let Some(found) = searches.join_next().await {
        assert_eq!(found.unwrap().unwrap().len(), 3);
    }
}

#[tokio::test]
async fn refuses_an_embedding_without_a_direction_or_of_another_model() {
    let pool = db::connect("sqlite::memory:").await.unwrap();
    let id = document(&pool, 1, "text").await;
    for wrong in [
        vec![0.0; DIMENSIONS],
        vec![f32::NAN; DIMENSIONS],
        vec![1.0; 3],
    ] {
        assert!(nearest(&pool, 1, &wrong, 3).await.is_err());
        let passages = [passage("text", wrong)];
        assert!(save(&pool, id, "text", &passages).await.is_err());
    }
}
```
