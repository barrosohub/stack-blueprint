---
title: "Template: Vector Search in Rust with Postgres"
version: "4.5.1"
updated: "2026-12-26"
tier: 2
---

# Vector Search in Rust with Postgres Template

Adds search by meaning to the [Rust with Postgres template](rust-postgres.md) with pgvector. Read
[Vector Search](../stack/vector-search.md) first: it says when a project needs this. CI runs the tests on
this page against pgvector 0.8.7, the version that Neon offers.

1. Add the crate:

   ```sh
   cargo add pgvector@0.4.2 --features halfvec,sqlx
   ```

2. Create the files below, and make the [change](#change) to `src/lib.rs`.
3. Set `DIMENSIONS` and the size of the column to the size that your embedding model returns.
4. For local tests and CI, use the image `pgvector/pgvector:0.8.7-pg18` in place of `postgres:18`.
5. In a [background job](rust-jobs.md), read the `content` of the document, split it into parts of a few paragraphs, leave
   out the empty ones, and create an embedding for each part. Then call `passages::save` with the same `content`. The
   call to the model is slow and can fail, so it does not belong in the request that saves the text. `save` replaces
   every passage of the document, so the job can run twice. When the text changed in the meantime, `save` stores nothing
   and returns `false`: the job of the new text does the work.
6. When the text of a document changes, call `passages::remove` and enqueue its job, all in the transaction that changes
   the text. The passages of a deleted document disappear with it. If your project archives documents instead, call
   `remove` for them too, and add that condition to the `select` in `save`.
   When one transaction changes several documents, take them in the order of their `id`, or two of them can stop each other.

The template has no vector index on purpose. It compares the question with every passage of one tenant,
which is exact, and fast while a tenant has few thousand passages.

## Add an index for a large tenant

Do this when the search of one tenant misses its target time. Give that tenant an index of its own. Run it by hand
in production, so that writes continue while Postgres builds it:

```sql
create index concurrently passages_embedding_42 on passages
using hnsw (embedding halfvec_cosine_ops) where tenant_id = 42;
```

The code does not change, and the other tenants keep their exact answers. Write down which tenants have an index,
because no migration creates it. When the command fails, drop the invalid index that stays behind.

**Do not create one index for all tenants.** Postgres also uses it for the small ones, and their answers become
wrong and slower. Nothing shows it, because an answer still has all its rows.
[What we measured](../stack/vector-search.md#what-we-measured) has the numbers, and
[pgvector](https://github.com/pgvector/pgvector#multitenancy) says the same.

The answers of the large tenant are now approximate. Compare them with the exact ones, for real questions: run the
same query with `order by (embedding <=> $2) + 0`, which cannot use the index. When too many are missing, search
more of the index: add `set local hnsw.ef_search = 200` to `nearest`. The default is 40, and a higher number is
slower.

For many large tenants, pgvector recommends a table with one partition for each. We did not test that.

## Code

### `migrations/0004_passages.sql`

```sql
create extension if not exists vector;

-- When your project already has this table, use its name here and in `src/passages.rs`, and replace the statement with the
-- key that `passages` needs: create unique index documents_id_tenant on documents (id, tenant_id);
create table documents (
    id bigint generated always as identity primary key,
    tenant_id bigint not null,
    content text not null,
    unique (id, tenant_id)
);

create table passages (
    id bigint generated always as identity primary key,
    tenant_id bigint not null,
    document_id bigint not null,
    part integer not null,
    content text not null check (content <> ''),
    -- Half precision: half the storage of `vector`. All rows come from one embedding model.
    embedding halfvec(1536) not null check (l2_norm(embedding) > 0),
    unique (document_id, part),
    foreign key (document_id, tenant_id) references documents (id, tenant_id)
        on delete cascade on update cascade
);

create index passages_tenant on passages (tenant_id);
```

### `src/passages.rs`

```rust
//! Finds the passages whose meaning is closest to a question.

use anyhow::{Context, ensure};
use pgvector::HalfVector;
use sqlx::{PgConnection, PgPool};

/// The size that the embedding model returns, and the size of the column.
pub const DIMENSIONS: usize = 1536;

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
    /// 0 for the same direction, and 2 for the opposite one.
    pub distance: f64,
}

/// Replaces the passages of a document. `text` is what the job read before it asked the model. Returns
/// false when the document changed or disappeared since then, and stores nothing.
pub async fn save(
    pool: &PgPool,
    document_id: i64,
    text: &str,
    passages: &[Passage],
) -> anyhow::Result<bool> {
    let embeddings = passages
        .iter()
        .map(|passage| to_half(&passage.embedding))
        .collect::<anyhow::Result<Vec<_>>>()?;
    let mut transaction = pool.begin().await?;
    // The lock waits for a change of the text that has not finished, and for another job of this document.
    let tenant_id = sqlx::query_scalar!(
        "select tenant_id from documents where id = $1 and content = $2 for no key update",
        document_id,
        text,
    )
    .fetch_optional(&mut *transaction)
    .await
    .context("read the document")?;
    let Some(tenant_id) = tenant_id else {
        return Ok(false);
    };
    remove(&mut transaction, document_id).await?;
    for (part, (passage, embedding)) in (0_i32..).zip(passages.iter().zip(embeddings)) {
        sqlx::query!(
            "insert into passages (tenant_id, document_id, part, content, embedding)
             values ($1, $2, $3, $4, $5)",
            tenant_id,
            document_id,
            part,
            passage.content,
            embedding as _,
        )
        .execute(&mut *transaction)
        .await
        .context("insert passage")?;
    }
    transaction.commit().await?;
    Ok(true)
}

/// Takes a document out of the search. Call it in the transaction that changes the text, before or after
/// the change.
pub async fn remove(connection: &mut PgConnection, document_id: i64) -> anyhow::Result<()> {
    // Without this lock, a job could save the old text between `remove` and the change.
    sqlx::query!(
        "select id from documents where id = $1 for no key update",
        document_id
    )
    .fetch_optional(&mut *connection)
    .await
    .context("lock the document")?;
    sqlx::query!("delete from passages where document_id = $1", document_id)
        .execute(connection)
        .await
        .context("delete passages")?;
    Ok(())
}

/// The closest passages of one tenant, the closest first.
pub async fn nearest(
    pool: &PgPool,
    tenant_id: i64,
    question: &[f32],
    limit: i64,
) -> anyhow::Result<Vec<Match>> {
    let question = to_half(question)?;
    let mut transaction = pool.begin().await?;
    // Both only matter for a tenant with an index of its own. Without the first one, the index
    // finds at most 40 rows. Without the second one, Postgres may reuse a plan that fits every
    // tenant, and that plan cannot use the index.
    sqlx::raw_sql(
        "set local hnsw.iterative_scan = strict_order;
         set local plan_cache_mode = force_custom_plan",
    )
    .execute(&mut *transaction)
    .await
    .context("prepare the search")?;
    let matches = sqlx::query_as!(
        Match,
        r#"select id, document_id, content, embedding <=> $2 as "distance!"
           from passages
           where tenant_id = $1
           order by embedding <=> $2
           limit $3"#,
        tenant_id,
        question as _,
        limit,
    )
    .fetch_all(&mut *transaction)
    .await
    .context("search passages")?;
    transaction.commit().await?;
    Ok(matches)
}

fn to_half(embedding: &[f32]) -> anyhow::Result<HalfVector> {
    ensure!(
        embedding.len() == DIMENSIONS,
        "expected {DIMENSIONS} dimensions, and got {}",
        embedding.len()
    );
    Ok(HalfVector::from_f32_slice(embedding))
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
use std::time::Duration;

use api::passages::{DIMENSIONS, Passage, nearest, remove, save};
use pgvector::HalfVector;
use sqlx::{
    PgConnection, PgPool,
    postgres::{PgConnectOptions, PgPoolOptions},
};

/// A vector that points mostly to one axis, so the distances are known.
fn embedding(axis: usize, noise: f32) -> Vec<f32> {
    let mut vector = vec![0.0; DIMENSIONS];
    vector[axis] = 1.0;
    vector[axis + 1] = noise;
    vector
}

async fn document(pool: &PgPool, tenant: i64, content: &str) -> i64 {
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
async fn add(pool: &PgPool, tenant: i64, content: &str, embedding: Vec<f32>) -> i64 {
    let id = document(pool, tenant, content).await;
    let passages = [passage(content, embedding)];
    assert!(save(pool, id, content, &passages).await.unwrap());
    id
}

async fn found(pool: &PgPool, tenant: i64) -> Vec<String> {
    let matches = nearest(pool, tenant, &embedding(0, 0.0), 10).await.unwrap();
    matches.into_iter().map(|found| found.content).collect()
}

/// Tenant 1 has 1,500 random passages, and 100 small tenants have 10 each.
async fn seed(pool: &PgPool) {
    sqlx::query(
        "with texts as (
             insert into documents (tenant_id, content)
             select case when n <= 1500 then 1 else 2 + n % 100 end, 'document ' || n
             from generate_series(1, 2500) n
             returning id, tenant_id, content
         )
         insert into passages (tenant_id, document_id, part, content, embedding)
         select tenant_id, id, 0, content,
                (select array_agg(random() - 0.5) from generate_series(1, $1) where id > 0)::halfvec
         from texts",
    )
    .bind(DIMENSIONS as i64)
    .execute(pool)
    .await
    .unwrap();
}

/// The right answer: an index cannot sort by a sum.
async fn exact(pool: &PgPool, tenant: i64, question: &[f32]) -> Vec<i64> {
    sqlx::query_scalar(
        "select id from passages where tenant_id = $1 order by (embedding <=> $2) + 0 limit 5",
    )
    .bind(tenant)
    .bind(HalfVector::from_f32_slice(question))
    .fetch_all(pool)
    .await
    .unwrap()
}

#[sqlx::test]
async fn a_job_that_runs_twice_leaves_one_passage_for_each_part(pool: PgPool) {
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

async fn change_text(connection: &mut PgConnection, id: i64) {
    sqlx::query("update documents set content = 'the price is 20' where id = $1")
        .bind(id)
        .execute(connection)
        .await
        .unwrap();
}

#[sqlx::test]
async fn a_late_job_does_not_bring_an_old_text_back(pool: PgPool) {
    let other = add(&pool, 1, "the price is 10", embedding(0, 0.0)).await;
    for remove_first in [true, false] {
        let id = add(&pool, 1, "the price is 10", embedding(0, 0.0)).await;
        let mut change = pool.begin().await.unwrap();
        if remove_first {
            remove(&mut change, id).await.unwrap();
        } else {
            change_text(&mut change, id).await;
        }
        // This job read the old text, and finishes in the middle of the change.
        let late = tokio::spawn({
            let pool = pool.clone();
            async move {
                let old = [passage("the price is 10", embedding(0, 0.0))];
                save(&pool, id, "the price is 10", &old).await
            }
        });
        tokio::time::sleep(Duration::from_millis(200)).await;
        if remove_first {
            change_text(&mut change, id).await;
        } else {
            remove(&mut change, id).await.unwrap();
        }
        change.commit().await.unwrap();
        assert!(!late.await.unwrap().unwrap());

        // The other document still has this text.
        let matches = nearest(&pool, 1, &embedding(0, 0.0), 10).await.unwrap();
        let documents: Vec<i64> = matches.iter().map(|found| found.document_id).collect();
        assert_eq!(documents, [other]);
    }
}

#[sqlx::test]
async fn a_document_takes_its_passages_to_another_tenant(pool: PgPool) {
    add(&pool, 1, "text", embedding(0, 0.0)).await;
    sqlx::query("update documents set tenant_id = 2")
        .execute(&pool)
        .await
        .unwrap();
    assert!(found(&pool, 1).await.is_empty());
    assert_eq!(found(&pool, 2).await, ["text"]);
}

#[sqlx::test]
async fn a_deleted_document_leaves_the_search(pool: PgPool) {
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

#[sqlx::test]
async fn returns_the_closest_passages_of_the_tenant_first(pool: PgPool) {
    add(&pool, 1, "far", embedding(10, 0.0)).await;
    add(&pool, 1, "near", embedding(0, 0.5)).await;
    add(&pool, 1, "same", embedding(0, 0.0)).await;
    add(&pool, 2, "another tenant", embedding(0, 0.0)).await;

    assert_eq!(found(&pool, 1).await, ["same", "near", "far"]);
    assert_eq!(found(&pool, 2).await, ["another tenant"]);
    let matches = nearest(&pool, 1, &embedding(0, 0.0), 1).await.unwrap();
    assert!(matches[0].distance.abs() < 0.001);
}

#[sqlx::test]
async fn rejects_vectors_that_cannot_be_compared(pool: PgPool) {
    let id = document(&pool, 1, "text").await;
    for wrong in [vec![1.0, 2.0], vec![0.0; DIMENSIONS]] {
        let passages = [passage("text", wrong)];
        assert!(save(&pool, id, "text", &passages).await.is_err());
    }
    assert!(nearest(&pool, 1, &[1.0], 10).await.is_err());
}

#[sqlx::test]
async fn an_index_for_a_large_tenant_leaves_the_others_exact(
    options: PgPoolOptions,
    connect: PgConnectOptions,
) {
    // Without a sort, Postgres uses the vector index for every tenant that it can.
    let vector_index = connect.clone().options([("enable_sort", "off")]);
    let pool = options
        .clone()
        // Postgres reuses a plan only after five searches in one connection.
        .max_connections(1)
        .connect_with(vector_index)
        .await
        .unwrap();
    seed(&pool).await;
    sqlx::raw_sql(
        "create index passages_embedding_1 on passages
         using hnsw (embedding halfvec_cosine_ops) where tenant_id = 1;
         analyze passages",
    )
    .execute(&pool)
    .await
    .unwrap();
    let question = embedding(0, 0.3);

    // More rows than one step of the index finds, and more searches than Postgres plans one by one.
    for _ in 0..10 {
        let found = nearest(&pool, 1, &question, 60).await.unwrap();
        assert_eq!(found.len(), 60);
        // The index rounds the vectors once more, so two close neighbours may change places.
        assert!(found.is_sorted_by(|a, b| a.distance <= b.distance + 1e-4));
    }
    for tenant in 2..102 {
        let found = nearest(&pool, tenant, &question, 5).await.unwrap();
        let ids: Vec<i64> = found.iter().map(|found| found.id).collect();
        assert_eq!(
            ids,
            exact(&pool, tenant, &question).await,
            "tenant {tenant}"
        );
    }

    // Postgres counts the searches of a connection after it closes.
    pool.close().await;
    let pool = options.connect_with(connect).await.unwrap();
    let mut searches = 0;
    for _ in 0..50 {
        searches = sqlx::query_scalar(
            "select idx_scan from pg_stat_user_indexes where indexrelname = 'passages_embedding_1'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        if searches >= 10 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(searches, 10_i64);
}
```
