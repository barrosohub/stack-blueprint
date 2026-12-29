---
title: "Template: Go with Postgres"
version: "4.11.0"
updated: "2026-12-29"
tier: 2
---

# Go with Postgres Template

Adds a database to the [Go API template](go-api.md), with pgx, sqlc, and goose. CI runs the tests on this
page against a real Postgres.

1. Create the files below, and make the [changes](#changes) to the files of the API.
2. Install [sqlc 1.32.0](https://docs.sqlc.dev/en/latest/overview/install.html), and run `sqlc generate`. It
   writes Go code to `internal/db` from your SQL. Commit that code.
3. Add the modules:

   ```sh
   go get github.com/jackc/pgx/v5@v5.14.1
   go get github.com/pressly/goose/v3@v3.30.2
   go mod tidy
   ```

4. Set `DATABASE_URL` in the environment. The tests create one database for each test on that server, and drop
   it at the end, so the user needs permission to create databases.
5. Run `just openapi`, because the API has new routes, and then `just ci`.

Run `sqlc generate` again after you change a query or a migration. sqlc reads the schema from the migrations,
so it needs no database.

The API applies the migrations when it starts. goose takes a lock, so instances that start together wait for
each other. The previous version also starts after a newer one added a migration, so you can go back.

In CI, add a Postgres and two steps to the job `check`. `sqlc diff` fails when the generated code is old:

```yaml
check:
  services:
    postgres:
      image: postgres:18
      env:
        POSTGRES_PASSWORD: postgres
      ports: ["5432:5432"]
      options: >-
        --health-cmd pg_isready --health-interval 2s --health-timeout 5s --health-retries 15
  env:
    DATABASE_URL: postgres://postgres:postgres@localhost:5432/postgres
  steps:
    # After the steps that the job already has.
    - uses: sqlc-dev/setup-sqlc@bac53b7fb28c039a6c7f5736fd1e89744021bdd6 # v5.0.0
      with:
        sqlc-version: "1.32.0"
    - run: sqlc diff
```

## The address of the database

Outside your own computer, the address ends with `?sslmode=verify-full`, and the API does not start without it.
Without the parameter, pgx sends the password and the data as plain text to a server that offers no TLS. With
`require`, it accepts any certificate, so another server can pretend to be the database.

- **Neon** and other services with a public certificate need nothing else.
- **A server with your own certificate authority:** add `&sslrootcert=/path/to/ca.pem`.
- **A private network without TLS,** such as the containers of one machine: add the host to `privateHosts` in
  `internal/db/connect.go`, and record why. Whoever can read that network can read the data.

Write the special characters of the password as percent codes, such as `%40` for `@`. With a plain `@`, a part of
the password becomes the name of the server, and a failed connection writes that name to the log.

With Neon, use the direct connection string, because the process keeps its own pool, and the migration lock
does not work through a transaction pooler. The connection offers the
[post-quantum key exchange](../stack/security.md#post-quantum-key-exchange) without any setting.

## Code

### `sqlc.yaml`

```yaml
version: "2"
sql:
  - engine: postgresql
    schema: internal/db/migrations
    queries: internal/db/queries
    gen:
      go:
        package: db
        out: internal/db
        sql_package: pgx/v5
        overrides:
          - db_type: timestamptz
            go_type: time.Time
```

### `internal/db/migrations/0001_notes.sql`

```sql
-- +goose Up
create table notes (
    id bigint generated always as identity primary key,
    text text not null check (char_length(text) between 1 and 500),
    created_at timestamptz not null default now()
);

-- +goose Down
drop table notes;
```

### `internal/db/queries/notes.sql`

```sql
-- name: CreateNote :one
insert into notes (text) values ($1)
returning id, text, created_at;

-- name: ReadNote :one
select id, text, created_at from notes where id = $1;
```

### `internal/db/connect.go`

```go
// Package db has the Postgres pool, the migrations, and the queries that sqlc generates.
package db

import (
	"context"
	"crypto/tls"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"
)

//go:embed migrations/*.sql
var migrations embed.FS

// localHosts are on this computer.
var localHosts = []string{"localhost", "127.0.0.1", "::1"}

// privateHosts have no TLS and are on a network that only you can read. Record why.
var privateHosts = []string{}

// Connect opens the pool and applies the migrations.
func Connect(ctx context.Context, url string) (*pgxpool.Pool, error) {
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("read DATABASE_URL: %w", err)
	}
	if err := requireVerifiedTLS(&config.ConnConfig.Config); err != nil {
		return nil, err
	}
	// Every instance has its own pool; keep the sum below the database limit.
	config.MaxConns = 5
	config.ConnConfig.ConnectTimeout = 3 * time.Second
	config.AfterConnect = readTimesAsUTC
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		return nil, fmt.Errorf("open the pool: %w", err)
	}
	if err := migrate(ctx, pool); err != nil {
		pool.Close()
		return nil, fmt.Errorf("apply migrations: %w", err)
	}
	return pool, nil
}

// requireVerifiedTLS refuses a connection that somebody on the way could read or answer.
func requireVerifiedTLS(config *pgconn.Config) error {
	verified := verifiedTLS(config.Host, config.TLSConfig)
	// Some modes, and addresses with several hosts, have more than one way to connect.
	for _, fallback := range config.Fallbacks {
		verified = verified && verifiedTLS(fallback.Host, fallback.TLSConfig)
	}
	if !verified {
		return errors.New("add sslmode=verify-full to DATABASE_URL")
	}
	return nil
}

func verifiedTLS(host string, settings *tls.Config) bool {
	trusted := strings.HasPrefix(host, "/") ||
		slices.Contains(localHosts, host) || slices.Contains(privateHosts, host)
	// pgx skips the verification of Go in every mode except verify-full.
	return trusted || (settings != nil && !settings.InsecureSkipVerify)
}

// pgx returns times in the zone of the computer, so the API would answer differently on
// each one.
func readTimesAsUTC(_ context.Context, connection *pgx.Conn) error {
	connection.TypeMap().RegisterType(&pgtype.Type{
		Name:  "timestamptz",
		OID:   pgtype.TimestamptzOID,
		Codec: &pgtype.TimestamptzCodec{ScanLocation: time.UTC},
	})
	return nil
}

func migrate(ctx context.Context, pool *pgxpool.Pool) error {
	files, err := fs.Sub(migrations, "migrations")
	if err != nil {
		return err
	}
	// goose does not lock by default. With the lock, instances that start together wait. They
	// try again every second, for up to a minute. The default is every five seconds.
	locker, err := lock.NewPostgresSessionLocker(lock.WithLockTimeout(1, 60))
	if err != nil {
		return err
	}
	connection := stdlib.OpenDBFromPool(pool)
	defer func() { _ = connection.Close() }()
	provider, err := goose.NewProvider(goose.DialectPostgres, connection, files,
		goose.WithSessionLocker(locker))
	if err != nil {
		return err
	}
	_, err = provider.Up(ctx)
	return err
}
```

### `internal/notes/notes.go`

```go
// Package notes is an example feature that stores data in Postgres.
package notes

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"example.com/api/internal/db"
)

// Note is what the API returns, separate from the row in the database.
type Note struct {
	ID        int64     `json:"id"`
	Text      string    `json:"text"`
	CreatedAt time.Time `json:"created_at"`
}

type createInput struct {
	Body struct {
		Text string `json:"text" minLength:"1" maxLength:"500"`
	}
}

type readInput struct {
	ID int64 `path:"id"`
}

type output struct {
	Body Note
}

// Register adds the routes of this feature.
func Register(api huma.API, queries *db.Queries) {
	huma.Register(api, huma.Operation{
		OperationID:   "create-note",
		Method:        http.MethodPost,
		Path:          "/notes",
		Summary:       "Create a note",
		DefaultStatus: http.StatusCreated,
	}, func(ctx context.Context, input *createInput) (*output, error) {
		text := strings.TrimSpace(input.Body.Text)
		// Postgres cannot store the character NUL in a text.
		if text == "" || strings.ContainsRune(text, 0) {
			return nil, huma.Error422UnprocessableEntity("text must have 1 to 500 characters, without NUL")
		}
		row, err := queries.CreateNote(ctx, text)
		if err != nil {
			return nil, fmt.Errorf("insert note: %w", err)
		}
		return &output{Body: Note(row)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "read-note",
		Method:      http.MethodGet,
		Path:        "/notes/{id}",
		Summary:     "Read a note",
		Errors:      []int{http.StatusNotFound},
	}, func(ctx context.Context, input *readInput) (*output, error) {
		row, err := queries.ReadNote(ctx, input.ID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, huma.Error404NotFound("the note was not found")
		}
		if err != nil {
			return nil, fmt.Errorf("select note: %w", err)
		}
		return &output{Body: Note(row)}, nil
	})
}
```

## Changes

Remove the lines with `-`, and add the lines with `+`. CI applies these blocks too.

### Change `internal/config/config.go`

```diff
 import (
+	"errors"
 	"fmt"
@@
 type Config struct {
-	Port uint16
+	Port        uint16
+	DatabaseURL string
 }
@@
 	}
-	return Config{Port: uint16(number)}, nil
+	databaseURL := os.Getenv("DATABASE_URL")
+	if databaseURL == "" {
+		return Config{}, errors.New("DATABASE_URL is missing")
+	}
+	return Config{Port: uint16(number), DatabaseURL: databaseURL}, nil
 }
```

### Change `internal/app/app.go`

```diff
 	"github.com/danielgtaylor/huma/v2/adapters/humago"
+	"github.com/jackc/pgx/v5/pgxpool"

 	"example.com/api/internal/clock"
+	"example.com/api/internal/db"
+	"example.com/api/internal/notes"
 )
@@
 // Handler is what main serves and what tests call.
-func Handler() http.Handler {
-	router, _ := routes()
+func Handler(pool *pgxpool.Pool) http.Handler {
+	router, _ := routes(db.New(pool))
 	router.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
@@
 func OpenAPI() *huma.OpenAPI {
-	_, api := routes()
+	_, api := routes(nil)
 	return api.OpenAPI()
@@
-func routes() (*http.ServeMux, huma.API) {
+func routes(queries *db.Queries) (*http.ServeMux, huma.API) {
 	router := http.NewServeMux()
@@
-	clock.Register(huma.NewGroup(api, "/api"))
+	group := huma.NewGroup(api, "/api")
+	clock.Register(group)
+	notes.Register(group, queries)
 	return router, api
```

### Change `cmd/api/main.go`

```diff
 	"example.com/api/internal/config"
+	"example.com/api/internal/db"
 )
@@
+	pool, err := db.Connect(ctx, settings.DatabaseURL)
+	if err != nil {
+		return err
+	}
+	defer pool.Close()
+
 	server := &http.Server{
 		Addr:    fmt.Sprintf(":%d", settings.Port),
-		Handler: app.Handler(),
+		Handler: app.Handler(pool),
 		// Without these limits, a slow client holds a connection forever.
```

### Change `internal/app/app_test.go`

These tests do not use the database, so they have no pool.

```diff
 func handler() http.Handler {
-	return Handler()
+	return Handler(nil)
 }
@@
 			defer slog.SetDefault(previous)

-			router, api := routes()
+			router, api := routes(nil)
 			huma.Get(api, "/fails", func(context.Context, *struct{}) (*answer, error) { return test.run() })
```

## Tests

### `internal/dbtest/dbtest.go`

```go
// Package dbtest gives each test its own database, with the migrations applied.
package dbtest

import (
	"context"
	"crypto/rand"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"example.com/api/internal/db"
)

// New returns a new database with the tables of the project.
func New(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool, err := db.Connect(t.Context(), Empty(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

// Empty creates a database next to the one in DATABASE_URL, and drops it after the test.
func Empty(t *testing.T) string {
	t.Helper()
	server := os.Getenv("DATABASE_URL")
	if server == "" {
		t.Fatal("set DATABASE_URL to a Postgres where the tests can create databases")
	}
	address, err := url.Parse(server)
	if err != nil {
		t.Fatal(err)
	}
	name := "test_" + strings.ToLower(rand.Text())
	execute(t, t.Context(), server, "create database "+name)
	address.Path = "/" + name
	t.Cleanup(func() {
		// The context of the test has already ended here.
		execute(t, context.Background(), server, "drop database "+name)
	})
	return address.String()
}

func execute(t *testing.T, ctx context.Context, server, statement string) {
	t.Helper()
	connection, err := pgx.Connect(ctx, server)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = connection.Close(ctx) }()
	if _, err := connection.Exec(ctx, statement); err != nil {
		t.Fatal(err)
	}
}
```

### `internal/db/connect_test.go`

```go
package db_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/pressly/goose/v3/lock"

	"example.com/api/internal/db"
	"example.com/api/internal/dbtest"
)

func TestRefusesAConnectionThatOthersCanReadOrAnswer(t *testing.T) {
	for _, url := range []string{
		"postgres://user@db.example.com/app",
		"postgres://user@db.example.com/app?sslmode=disable",
		"postgres://user@db.example.com/app?sslmode=prefer",
		"postgres://user@db.example.com/app?sslmode=require",
		"postgres://user@db.example.com/app?sslmode=verify-ca",
		"postgres://user@localhost,db.example.com/app?sslmode=require",
	} {
		_, err := db.Connect(t.Context(), url)
		if err == nil || !strings.Contains(err.Error(), "sslmode=verify-full") {
			t.Errorf("%s: got %v", url, err)
		}
	}
}

func TestAcceptsAVerifiedOrALocalConnection(t *testing.T) {
	// Nothing answers there, so the error comes from the network and not from the rule.
	for _, url := range []string{
		"postgres://user@127.0.0.2:1/app?sslmode=verify-full",
		"postgres://user@localhost:1/app",
		"postgres://user@/app?host=/nowhere",
	} {
		_, err := db.Connect(t.Context(), url)
		if err == nil || strings.Contains(err.Error(), "sslmode") {
			t.Errorf("%s: got %v", url, err)
		}
	}
}

func TestWaitsWhileAnotherInstanceAppliesTheMigrations(t *testing.T) {
	url := dbtest.Empty(t)
	other, err := pgx.Connect(t.Context(), url)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = other.Close(context.Background()) }()
	if _, err := other.Exec(t.Context(), "select pg_advisory_lock($1)", lock.DefaultLockID); err != nil {
		t.Fatal(err)
	}
	connected := make(chan error, 1)
	go func() {
		pool, err := db.Connect(t.Context(), url)
		if err == nil {
			pool.Close()
		}
		connected <- err
	}()
	select {
	case err := <-connected:
		t.Fatalf("did not wait: %v", err)
	case <-time.After(500 * time.Millisecond):
	}
	if _, err := other.Exec(t.Context(), "select pg_advisory_unlock($1)", lock.DefaultLockID); err != nil {
		t.Fatal(err)
	}
	if err := <-connected; err != nil {
		t.Fatal(err)
	}
}

func TestStartsAfterANewerVersionAddedAMigration(t *testing.T) {
	pool := dbtest.New(t)
	if _, err := pool.Exec(t.Context(),
		"insert into goose_db_version (version_id, is_applied) values (9999, true)"); err != nil {
		t.Fatal(err)
	}
	again, err := db.Connect(t.Context(), pool.Config().ConnString())
	if err != nil {
		t.Fatal(err)
	}
	again.Close()
}
```

### `internal/app/notes_test.go`

```go
package app

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"example.com/api/internal/dbtest"
)

func TestReadsBackACreatedNote(t *testing.T) {
	// The answer has the time in UTC, the "Z", also on a computer in another time zone.
	computer := time.Local
	time.Local = time.FixedZone("test", -3*60*60)
	t.Cleanup(func() { time.Local = computer })

	handler := Handler(dbtest.New(t))
	status, created := send(t, handler, http.MethodPost, "/api/notes", `{"text":" hello "}`)
	if status != http.StatusCreated ||
		!strings.Contains(created, `"text":"hello"`) || !strings.Contains(created, `Z"`) {
		t.Fatalf("got %d %s", status, created)
	}
	status, read := send(t, handler, http.MethodGet, "/api/notes/1", "")
	if status != http.StatusOK || read != created {
		t.Errorf("got %d %s, want %s", status, read, created)
	}
}

func TestRejectsATextThatPostgresCannotStore(t *testing.T) {
	handler := Handler(dbtest.New(t))
	for _, body := range []string{`{"text":""}`, `{"text":"  "}`, `{"text":"a\u0000b"}`, `{}`} {
		status, answer := send(t, handler, http.MethodPost, "/api/notes", body)
		if status != http.StatusUnprocessableEntity {
			t.Errorf("%s: got %d %s", body, status, answer)
		}
	}
}

func TestSaysWhichFieldIsWrong(t *testing.T) {
	_, answer := send(t, Handler(nil), http.MethodPost, "/api/notes", `{"text":""}`)
	if !strings.Contains(answer, `"location":"body.text"`) {
		t.Errorf("got %s", answer)
	}
}

func TestUnknownNoteIsNotFound(t *testing.T) {
	status, body := send(t, Handler(dbtest.New(t)), http.MethodGet, "/api/notes/1", "")
	if status != http.StatusNotFound || !strings.Contains(body, "the note was not found") {
		t.Errorf("got %d %s", status, body)
	}
}
```

## Data of each person

Use this part when the API has a login, and skip it when it has none. Each query has the person of the session, and not
only the ID, so a person reads, changes, and deletes only their own rows.
An ID of another person gets the same answer as one that does not exist, so the answer does not say that it exists. The
[security page](../stack/security.md#access-to-each-object) has the rules, also for keys, files, and caches.

**Connect your login.** The template has none, so until then these routes answer 401 to everybody. Write a middleware that reads
the session, and calls `person.With` when the session is valid. It lets the other requests pass, because each route with
`person.ID` refuses them. So `/health` stays open, and the tests below stay the same.

When the project has a table of users, add `references users (id) on delete cascade` to `person_id`. When the project has other
migrations, use a number higher than all of them: goose does not start when a lower one appears later.

**A route that does not ask for the person stays open to everybody,** such as the notes above. Ask for the person in each route
that is not public, and add it to the last test.

### `internal/db/migrations/0002_reminders.sql`

```sql
-- +goose Up
create table reminders (
    id bigint generated always as identity primary key,
    person_id bigint not null,
    text text not null check (char_length(text) between 1 and 500)
);

create index reminders_person on reminders (person_id, id);

-- +goose Down
drop table reminders;
```

### `internal/db/queries/reminders.sql`

```sql
-- Every query has person_id.

-- name: CreateReminder :one
insert into reminders (person_id, text) values ($1, $2)
returning id, text;

-- name: ListReminders :many
select id, text from reminders where person_id = $1 order by id desc limit 100;

-- name: ReadReminder :one
select id, text from reminders where id = $1 and person_id = $2;

-- name: ChangeReminder :one
update reminders set text = $3 where id = $1 and person_id = $2
returning id, text;

-- name: DeleteReminder :execrows
delete from reminders where id = $1 and person_id = $2;
```

### `internal/person/person.go`

```go
// Package person knows who sent the request.
package person

import (
	"context"

	"github.com/danielgtaylor/huma/v2"
)

type key struct{}

// With adds the person of the session. Your login calls it, and no route reads the person from
// the address or from the body.
func With(ctx context.Context, id int64) context.Context {
	return context.WithValue(ctx, key{}, id)
}

// ID returns the person of the session. Without one it fails, and the route answers 401.
func ID(ctx context.Context) (int64, error) {
	id, found := ctx.Value(key{}).(int64)
	if !found {
		return 0, huma.Error401Unauthorized("log in first")
	}
	return id, nil
}
```

### `internal/reminders/reminders.go`

```go
// Package reminders is an example feature with data of one person.
package reminders

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"example.com/api/internal/db"
	"example.com/api/internal/person"
)

// Reminder is what the API returns, without the person.
type Reminder struct {
	ID   int64  `json:"id"`
	Text string `json:"text"`
}

type newReminder struct {
	Text string `json:"text" minLength:"1" maxLength:"500"`
}

type createInput struct {
	Body newReminder
}

type oneInput struct {
	ID int64 `path:"id"`
}

type changeInput struct {
	ID   int64 `path:"id"`
	Body newReminder
}

type output struct {
	Body Reminder
}

type listOutput struct {
	Body []Reminder
}

// Register adds the routes of this feature.
func Register(api huma.API, queries *db.Queries) {
	huma.Post(api, "/reminders", func(ctx context.Context, input *createInput) (*output, error) {
		owner, err := person.ID(ctx)
		if err != nil {
			return nil, err
		}
		text, err := clean(input.Body.Text)
		if err != nil {
			return nil, err
		}
		row, err := queries.CreateReminder(ctx, db.CreateReminderParams{PersonID: owner, Text: text})
		return answer(Reminder(row), err)
	}, func(operation *huma.Operation) { operation.DefaultStatus = http.StatusCreated })

	huma.Get(api, "/reminders", func(ctx context.Context, _ *struct{}) (*listOutput, error) {
		owner, err := person.ID(ctx)
		if err != nil {
			return nil, err
		}
		rows, err := queries.ListReminders(ctx, owner)
		if err != nil {
			return nil, fmt.Errorf("list reminders: %w", err)
		}
		// An empty list is `[]` in the answer, and not `null`.
		list := make([]Reminder, 0, len(rows))
		for _, row := range rows {
			list = append(list, Reminder(row))
		}
		return &listOutput{Body: list}, nil
	})

	huma.Get(api, "/reminders/{id}", func(ctx context.Context, input *oneInput) (*output, error) {
		owner, err := person.ID(ctx)
		if err != nil {
			return nil, err
		}
		row, err := queries.ReadReminder(ctx, db.ReadReminderParams{ID: input.ID, PersonID: owner})
		return answer(Reminder(row), err)
	})

	huma.Put(api, "/reminders/{id}", func(ctx context.Context, input *changeInput) (*output, error) {
		owner, err := person.ID(ctx)
		if err != nil {
			return nil, err
		}
		text, err := clean(input.Body.Text)
		if err != nil {
			return nil, err
		}
		row, err := queries.ChangeReminder(ctx, db.ChangeReminderParams{ID: input.ID, PersonID: owner, Text: text})
		return answer(Reminder(row), err)
	})

	huma.Delete(api, "/reminders/{id}", func(ctx context.Context, input *oneInput) (*struct{}, error) {
		owner, err := person.ID(ctx)
		if err != nil {
			return nil, err
		}
		deleted, err := queries.DeleteReminder(ctx, db.DeleteReminderParams{ID: input.ID, PersonID: owner})
		if err == nil && deleted == 0 {
			err = pgx.ErrNoRows
		}
		_, err = answer(Reminder{}, err)
		return nil, err
	})
}

// answer says the same when the row is of another person and when it does not exist.
func answer(reminder Reminder, err error) (*output, error) {
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, huma.Error404NotFound("the reminder was not found")
	}
	if err != nil {
		return nil, fmt.Errorf("query reminders: %w", err)
	}
	return &output{Body: reminder}, nil
}

func clean(text string) (string, error) {
	text = strings.TrimSpace(text)
	// Postgres cannot store the character NUL in a text.
	if text == "" || strings.ContainsRune(text, 0) {
		return "", huma.Error422UnprocessableEntity("text must have 1 to 500 characters, without NUL")
	}
	return text, nil
}
```

### Change `internal/app/app.go`

```diff
 	"example.com/api/internal/notes"
+	"example.com/api/internal/reminders"
 )
@@
 	notes.Register(group, queries)
+	reminders.Register(group, queries)
```

### `internal/app/reminders_test.go`

```go
package app

import (
	"net/http"
	"strings"
	"testing"

	"example.com/api/internal/dbtest"
	"example.com/api/internal/person"
)

// as is the login of the tests.
func as(id int64, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r.WithContext(person.With(r.Context(), id)))
	})
}

func TestAPersonCannotReachTheDataOfAnother(t *testing.T) {
	handler := Handler(dbtest.New(t))
	owner, other := as(1, handler), as(2, handler)
	status, reminder := send(t, owner, http.MethodPost, "/api/reminders", `{"text":"mine"}`)
	if status != http.StatusCreated || !strings.Contains(reminder, `"id":1,`) {
		t.Fatalf("got %d %s", status, reminder)
	}
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete} {
		status, answer := send(t, other, method, "/api/reminders/1", `{"text":"changed"}`)
		if status != http.StatusNotFound {
			t.Errorf("%s: got %d %s", method, status, answer)
		}
		if _, unknown := send(t, other, method, "/api/reminders/999", `{"text":"changed"}`); answer != unknown {
			t.Errorf("%s: got %s, and %s for an unknown ID", method, answer, unknown)
		}
	}
	if _, list := send(t, other, http.MethodGet, "/api/reminders", ""); strings.TrimSpace(list) != "[]" {
		t.Errorf("got %s", list)
	}
	if _, read := send(t, owner, http.MethodGet, "/api/reminders/1", ""); read != reminder {
		t.Errorf("got %s, want %s", read, reminder)
	}
}

func TestAPersonChangesAndDeletesTheirOwnData(t *testing.T) {
	handler := as(1, Handler(dbtest.New(t)))
	send(t, handler, http.MethodPost, "/api/reminders", `{"text":"first"}`)
	for _, step := range []struct {
		method, body string
		status       int
		answer       string
	}{
		{http.MethodPut, `{"text":" second "}`, http.StatusOK, `"text":"second"`},
		{http.MethodGet, "", http.StatusOK, `"text":"second"`},
		{http.MethodPut, `{"text":" "}`, http.StatusUnprocessableEntity, "1 to 500 characters"},
		{http.MethodDelete, "", http.StatusNoContent, ""},
		{http.MethodGet, "", http.StatusNotFound, "the reminder was not found"},
	} {
		status, answer := send(t, handler, step.method, "/api/reminders/1", step.body)
		if status != step.status || !strings.Contains(answer, step.answer) {
			t.Errorf("%s %s: got %d %s", step.method, step.body, status, answer)
		}
	}
}

func TestNobodyGetsInWithoutALogin(t *testing.T) {
	handler := Handler(dbtest.New(t))
	for _, route := range []struct{ method, path string }{
		{http.MethodPost, "/api/reminders"},
		{http.MethodGet, "/api/reminders"},
		{http.MethodGet, "/api/reminders/1"},
		{http.MethodPut, "/api/reminders/1"},
		{http.MethodDelete, "/api/reminders/1"},
	} {
		status, answer := send(t, handler, route.method, route.path, `{"text":"text"}`)
		if status != http.StatusUnauthorized {
			t.Errorf("%s %s: got %d %s", route.method, route.path, status, answer)
		}
	}
}
```
