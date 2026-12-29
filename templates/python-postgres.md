---
title: "Template: Python with Postgres"
version: "4.11.0"
updated: "2026-12-29"
tier: 2
---

# Python with Postgres Template

Adds a database to the [Python API template](python-api.md), with SQLAlchemy, asyncpg, and Alembic. CI runs the
tests on this page against a real Postgres.

1. Create the files below. `tests/conftest.py` replaces the one of the API. Make the [changes](#changes) to the
   other files.
2. Run `uv lock`.
3. Start a Postgres on your computer, and set its address:

   ```bash
   docker run --detach --name api-postgres --publish 127.0.0.1:5432:5432 --env POSTGRES_PASSWORD=postgres postgres:18
   export DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres
   ```

   The tests create one database for each test on that server, and drop it at the end, so another user needs
   permission to create databases.

4. Run `just openapi`, because the API has new routes, and then `just ci`. `uv run python -m api` starts the
   API, and creates the tables.

## After you change a model

Write the next migration, with the next free number. Alembic compares the models with the database, so the database needs the migrations that you
already have:

```bash
uv run alembic upgrade head
uv run alembic revision --autogenerate --rev-id 0002 -m "add a column"
```

Read the new file: Alembic does not see everything, such as a new `check` or a column with a new name. A test fails when
a model has a table, a column, or an index that the migrations do not create.

The API applies the migrations when it starts. The code takes a lock, so instances that start together wait for
each other.

- **You can go back only when the old code works with the new tables.** The previous version starts after a newer migration,
  and writes a warning. When that migration added a required column without a default, its inserts fail. Add the column
  as optional, and make it required in a later version.
- **`create index concurrently` fails here,** because the migrations run in one transaction. For a large table, create that index
  by hand before the deploy. Then write the migration with `if_not_exists=True`.

In CI, add a Postgres to the job `check`:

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
    UV_LOCKED: "1"
    DATABASE_URL: postgres://postgres:postgres@localhost:5432/postgres
```

The secret scan finds the password of this test database. It protects nothing, so
[ignore that value](../stack/security.md#secrets-in-the-repository).

## The address of the database

Outside your own computer, the address ends with `?sslmode=verify-full`, and the API does not start without it.
asyncpg would accept a server without TLS, and with `require` it accepts any certificate, so another server can
pretend to be the database.

- **Neon** and other services with a public certificate need nothing else. Remove `channel_binding` from the
  address that Neon shows, because asyncpg does not know it.
- **A server with your own certificate authority:** add `&sslrootcert=/path/to/ca.pem`.
- **A private network without TLS,** such as the containers of one machine: add the host to `PRIVATE_HOSTS` in
  `src/api/db/__init__.py`, and record why. Whoever can read that network can read the data.

Write the special characters of the password as percent codes, such as `%40` for `@`.

With Neon, use the direct connection string, because the process keeps its own pool. The connection offers the
[post-quantum key exchange](../stack/security.md#post-quantum-key-exchange) when Python has OpenSSL 3.5 or later, as
in the image of this template.

## Code

### `src/api/db/__init__.py`

```python
"""The Postgres pool and the migrations."""

import ssl
import time
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any, ClassVar

import asyncpg
import structlog
from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi import Depends, Request
from sqlalchemy import Connection, DateTime, event, text
from sqlalchemy.engine import make_url
from sqlalchemy.engine.interfaces import DBAPIConnection, ExceptionContext
from sqlalchemy.exc import DisconnectionError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import ConnectionPoolEntry

log = structlog.stdlib.get_logger(__name__)

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}

# These have no TLS and are on a network that only you can read. Record why.
PRIVATE_HOSTS: set[str] = set()

# A connection that nobody used for this time answers a query before a request gets it.
IDLE_SECONDS = 1

# Any number, the same in every version of this application.
MIGRATION_LOCK = 7_310_562


class Base(DeclarativeBase):
    """The parent of every table."""

    type_annotation_map: ClassVar[dict[Any, Any]] = {datetime: DateTime(timezone=True)}


def open_pool(address: str) -> AsyncEngine:
    """Every process has its own pool; keep the sum below the limit of the database."""
    url = make_url(address)
    settings = {"sslmode", "sslrootcert"}
    if unknown := url.query.keys() - settings:
        raise ValueError(f"DATABASE_URL has a parameter that asyncpg does not know: {unknown}")
    engine = create_async_engine(
        url.set(drivername="postgresql+asyncpg").difference_update_query(settings),
        connect_args={
            "ssl": tls(url.host, url.query.get("sslmode"), url.query.get("sslrootcert")),
            "timeout": 3,
        },
        pool_size=5,
        max_overflow=0,
        pool_timeout=3,
        # An error shows the query, and without this its values too, which can be private.
        hide_parameters=True,
    )
    event.listen(engine.sync_engine, "handle_error", _hide_the_row)
    event.listen(engine.sync_engine, "checkin", _remember_the_time)
    event.listen(engine.sync_engine, "checkout", _refuse_a_closed_connection)
    return engine


def _hide_the_row(context: ExceptionContext) -> None:
    # Postgres adds the values of the row, such as the e-mail that already exists. The log would
    # have them.
    cause = context.original_exception.__cause__
    if isinstance(cause, asyncpg.PostgresError):
        vars(cause).update(detail=None)


def _remember_the_time(_: object, entry: ConnectionPoolEntry) -> None:
    entry.info["used"] = time.monotonic()


# The database closes connections when it restarts, and Neon also when nobody uses it.
# `pool_pre_ping` finds them too, with three more messages to the database for each request.
def _refuse_a_closed_connection(
    connection: DBAPIConnection, entry: ConnectionPoolEntry, _: object
) -> None:
    used = entry.info.get("used")
    if used is None or time.monotonic() - used < IDLE_SECONDS:
        return
    try:
        connection.cursor().execute("select 1")
    except Exception as error:
        # The pool opens another one.
        raise DisconnectionError from error


def tls(host: str | None, mode: object, authority: object) -> ssl.SSLContext | None:
    """Refuses a connection that somebody on the way could read or answer."""
    if host in LOCAL_HOSTS | PRIVATE_HOSTS and mode in {None, "disable"}:
        return None
    if mode != "verify-full":
        raise ValueError("add sslmode=verify-full to DATABASE_URL")
    # asyncpg would look for a file in the home directory, and not for the certificates of the
    # system.
    return ssl.create_default_context(cafile=str(authority) if authority else None)


async def migrate(engine: AsyncEngine) -> None:
    async with engine.connect() as connection:
        await connection.run_sync(_upgrade)


def _upgrade(connection: Connection) -> None:
    # Alembic takes no lock. With this one, processes that start together wait for each other.
    with connection.begin():
        connection.execute(text("select pg_advisory_xact_lock(:key)"), {"key": MIGRATION_LOCK})
        config = Config()
        config.set_main_option("script_location", str(Path(__file__).parent / "migrations"))
        known = {script.revision for script in ScriptDirectory.from_config(config).walk_revisions()}
        current = MigrationContext.configure(connection).get_current_revision()
        if current is not None and current not in known:
            # A newer version was here, and somebody went back to this one.
            log.warning("the database is newer than this version", revision=current)
            return
        config.attributes["connection"] = connection
        command.upgrade(config, "head")


def _sessions(request: Request) -> async_sessionmaker[AsyncSession]:
    sessions: async_sessionmaker[AsyncSession] = request.app.state.sessions
    return sessions


# Use it as `async with sessions.begin() as session:`. It commits before the answer. A dependency
# with `yield` commits after the client already received a 201.
Sessions = Annotated[async_sessionmaker[AsyncSession], Depends(_sessions)]
```

### `src/api/db/migrations/env.py`

```python
"""Alembic runs this file. The API calls it when it starts, and `alembic` on your computer."""

import asyncio

from alembic import context
from sqlalchemy import Connection

import api.app  # noqa: F401 - it knows every table
from api.config import Settings
from api.db import Base, open_pool


def run(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()


async def connect_and_run() -> None:
    engine = open_pool(Settings().database_url.get_secret_value())
    async with engine.begin() as connection:
        await connection.run_sync(run)
    await engine.dispose()


if (connection := context.config.attributes.get("connection")) is None:
    asyncio.run(connect_and_run())
else:
    run(connection)
```

### `src/api/db/migrations/script.py.mako`

```mako
"""${message}."""

import sqlalchemy as sa
from alembic import op

revision = ${repr(up_revision)}
down_revision = ${repr(down_revision)}


def upgrade() -> None:
    ${upgrades if upgrades else "pass"}


def downgrade() -> None:
    ${downgrades if downgrades else "pass"}
```

### `src/api/db/migrations/versions/0001_notes.py`

```python
"""Create notes."""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None


def upgrade() -> None:
    op.create_table(
        "notes",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("char_length(text) between 1 and 500", name="notes_text_check"),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("notes")
```

### `src/api/notes/__init__.py`

```python
"""An example feature that stores data in Postgres."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import BigInteger, CheckConstraint, Identity, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from api.db import Base, Sessions

router = APIRouter(prefix="/api")


class NoteRow(Base):
    __tablename__ = "notes"
    __table_args__ = (
        CheckConstraint("char_length(text) between 1 and 500", name="notes_text_check"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class NewNote(BaseModel):
    # Postgres cannot store the character NUL in a text.
    text: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=500, pattern=r"^[^\x00]*$"
        ),
    ]


class Note(BaseModel):
    """What the API returns, separate from the row in the database."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    text: str
    created_at: datetime


# The largest number that the column accepts.
NoteId = Annotated[int, Path(ge=1, le=2**63 - 1)]


@router.post("/notes", status_code=201)
async def create_note(new: NewNote, sessions: Sessions) -> Note:
    """Create a note."""
    async with sessions.begin() as session:
        row = NoteRow(text=new.text)
        session.add(row)
        await session.flush()
        return Note.model_validate(row)


@router.get("/notes/{note_id}")
async def read_note(note_id: NoteId, sessions: Sessions) -> Note:
    """Read a note."""
    async with sessions() as session:
        row = await session.get(NoteRow, note_id)
    if row is None:
        raise HTTPException(404, "the note was not found")
    return Note.model_validate(row)
```

## Changes

Remove the lines with `-`, and add the lines with `+`. CI applies these blocks too.

### Change `pyproject.toml`

```diff
 requires-python = "==3.14.*"
 dependencies = [
+    "alembic>=1.20,<2",
+    "asyncpg>=0.32,<0.33",
     "fastapi>=0.168.3,<0.169",
     "pydantic-settings>=2.16.4,<3",
+    "sqlalchemy[asyncio]>=2.1.9,<3",
     "structlog>=26.1.0,<27",
     "tzdata>=2026.1",
@@
 error-on-warning = true

+[tool.alembic]
+script_location = "%(here)s/src/api/db/migrations"
+
+[[tool.alembic.post_write_hooks]]
+name = "ruff"
+type = "exec"
+executable = "ruff"
+options = "format REVISION_SCRIPT_FILENAME"
+
 [tool.pytest]
 strict = true
```

### Change `src/api/config.py`

```diff
 """The settings, read from the environment once, at startup."""

-from pydantic import Field
+from pydantic import Field, SecretStr
 from pydantic_settings import BaseSettings, SettingsConfigDict
@@
     port: int = Field(default=8080, ge=1, le=65535)
+    # Hidden when something prints the settings.
+    database_url: SecretStr
```

### Change `src/api/app.py`

```diff
 """Builds the application, separate from the start of the server so that tests can call it."""
+
+from collections.abc import AsyncGenerator
+from contextlib import asynccontextmanager

 from fastapi import Depends, FastAPI
 from fastapi.responses import PlainTextResponse
+from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

-from api import clock
+from api import clock, notes
+from api.db import migrate
 from api.errors import Problem, add_error_handlers
 from api.guard import Guard, refuse_a_large_body
@@
-def create_app() -> FastAPI:
+def create_app(engine: AsyncEngine) -> FastAPI:
+    @asynccontextmanager
+    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
+        await migrate(engine)
+        yield
+        await engine.dispose()
+
     app = FastAPI(
+        lifespan=lifespan,
         title="api",
         version="0.1.0",
@@
         generate_unique_id_function=lambda route: route.name,
     )
+    app.state.sessions = async_sessionmaker(engine, expire_on_commit=False)
     add_error_handlers(app)
     app.add_middleware(Guard, seconds=REQUEST_SECONDS)

     app.include_router(clock.router)
+    app.include_router(notes.router)

     @app.api_route("/health", methods=["GET", "HEAD"], include_in_schema=False)
```

### Change `src/api/__main__.py`

```diff
 from api.app import REQUEST_SECONDS, create_app
 from api.config import Settings
+from api.db import open_pool
 from api.logs import configure_logs
@@
     settings = Settings()
     uvicorn.run(
-        create_app(),
+        create_app(open_pool(settings.database_url.get_secret_value())),
         host="0.0.0.0",  # noqa: S104 - a container receives requests from outside of it
         port=settings.port,
```

## Tests

### `tests/conftest.py`

```python
import asyncio
import os
import secrets
from collections.abc import Iterator

import asyncpg
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url

from api.app import create_app
from api.db import open_pool


@pytest.fixture
def anyio_backend() -> str:
    """The async tests run with asyncio."""
    return "asyncio"


@pytest.fixture
def database() -> Iterator[str]:
    """An empty database next to the one in DATABASE_URL. The test drops it at the end."""
    server = os.environ["DATABASE_URL"]
    name = f"test_{secrets.token_hex(8)}"
    asyncio.run(execute(server, f"create database {name}"))
    yield make_url(server).set(database=name).render_as_string(hide_password=False)
    asyncio.run(execute(server, f"drop database {name} with (force)"))


async def execute(server: str, statement: str) -> None:
    connection = await asyncpg.connect(server)
    try:
        await connection.execute(statement)
    finally:
        await connection.close()


@pytest.fixture
def app(database: str) -> FastAPI:
    return create_app(open_pool(database))


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    # An answer 500 is what the client sees, so the tests see it too.
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client
```

### `tests/test_db.py`

```python
import asyncio
import secrets
import ssl
import traceback

import asyncpg
import pytest
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError

import api.app  # noqa: F401 - it knows every table
from api import db
from api.config import Settings
from api.db import MIGRATION_LOCK, Base, migrate, open_pool, tls

pytestmark = pytest.mark.anyio


@pytest.mark.parametrize(
    "address",
    [
        "postgres://user@db.example.com/app",
        "postgres://user@db.example.com/app?sslmode=disable",
        "postgres://user@db.example.com/app?sslmode=prefer",
        "postgres://user@db.example.com/app?sslmode=require",
        "postgres://user@db.example.com/app?sslmode=verify-ca",
        "postgres://user@localhost,db.example.com/app",
        "postgres://user@/app",
    ],
)
def test_refuses_a_connection_that_others_can_read_or_answer(address: str) -> None:
    with pytest.raises(ValueError, match="sslmode=verify-full"):
        open_pool(address)


def test_verifies_the_certificate_and_the_name_of_the_server() -> None:
    context = tls("db.example.com", "verify-full", None)
    assert context is not None
    assert context.verify_mode is ssl.CERT_REQUIRED
    assert context.check_hostname
    with pytest.raises(FileNotFoundError):
        tls("db.example.com", "verify-full", "/no/such/file.pem")


def test_the_settings_hide_the_password(monkeypatch: pytest.MonkeyPatch) -> None:
    password = secrets.token_hex(8)
    monkeypatch.setenv("DATABASE_URL", f"postgres://user:{password}@localhost/app")
    assert password not in repr(Settings())


def test_refuses_a_parameter_that_could_change_the_server() -> None:
    with pytest.raises(ValueError, match="host"):
        open_pool("postgres://user@localhost/app?host=db.example.com")


@pytest.mark.parametrize(
    "address",
    [
        "postgres://user@127.0.0.2:1/app?sslmode=verify-full",
        "postgres://user@localhost:1/app",
        "postgres://user@localhost:1/app?sslmode=disable",
    ],
)
async def test_accepts_a_verified_or_a_local_connection(address: str) -> None:
    # Nothing answers there, so the error comes from the network and not from the rule.
    with pytest.raises(OSError, match="Connect call failed"):
        await migrate(open_pool(address))


async def test_replaces_a_connection_that_the_server_closed(
    database: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(db, "IDLE_SECONDS", 0)
    engine = open_pool(database)
    async with engine.connect() as connection:
        process = await connection.scalar(text("select pg_backend_pid()"))
    other = await asyncpg.connect(database)
    await other.execute("select pg_terminate_backend($1)", process)
    await other.close()
    async with engine.connect() as connection:
        assert await connection.scalar(text("select pg_backend_pid()")) != process
    await engine.dispose()


async def test_an_error_does_not_show_the_values(database: str) -> None:
    engine = open_pool(database)
    async with engine.connect() as connection:
        with pytest.raises(DBAPIError, match="division by zero") as error:
            await connection.execute(text("select 1 / 0 where :name <> ''"), {"name": "horse"})
    await engine.dispose()
    assert "horse" not in str(error.value)


async def test_the_log_of_an_error_does_not_show_the_row(database: str) -> None:
    value = secrets.token_hex(300)
    engine = open_pool(database)
    await migrate(engine)
    async with engine.connect() as connection:
        with pytest.raises(IntegrityError, match="notes_text_check") as error:
            await connection.execute(
                text("insert into notes (text) values (:text)"), {"text": value}
            )
    await engine.dispose()
    assert value[:9] not in "".join(traceback.format_exception(error.value))


async def test_waits_while_another_process_migrates(database: str) -> None:
    other = await asyncpg.connect(database)
    await other.execute("select pg_advisory_lock($1)", MIGRATION_LOCK)
    engine = open_pool(database)
    migration = asyncio.create_task(migrate(engine))
    done, _ = await asyncio.wait([migration], timeout=0.5)
    assert not done
    await other.close()
    await migration
    await engine.dispose()


async def test_starts_after_a_newer_version_added_a_migration(database: str) -> None:
    engine = open_pool(database)
    await migrate(engine)
    async with engine.begin() as connection:
        await connection.execute(text("update alembic_version set version_num = 'newer'"))
    await migrate(engine)
    await engine.dispose()


async def test_the_migrations_create_the_tables_of_the_models(database: str) -> None:
    engine = open_pool(database)
    await migrate(engine)
    async with engine.connect() as connection:
        differences = await connection.run_sync(
            lambda sync: compare_metadata(MigrationContext.configure(sync), Base.metadata)
        )
    await engine.dispose()
    assert differences == [], "run `uv run alembic revision --autogenerate`"
```

### `tests/test_notes.py`

```python
import pytest
from fastapi.testclient import TestClient


def test_reads_back_a_created_note(client: TestClient) -> None:
    created = client.post("/api/notes", json={"text": " hello "})
    assert created.status_code == 201
    assert created.json()["text"] == "hello"
    assert created.json()["created_at"].endswith("Z")
    read = client.get(f"/api/notes/{created.json()['id']}")
    assert (read.status_code, read.json()) == (200, created.json())


@pytest.mark.parametrize(
    "body",
    [
        '{"text": ""}',
        '{"text": "  "}',
        r'{"text": "a\u0000b"}',
        r'{"text": "\ud800"}',
        f'{{"text": "{"a" * 501}"}}',
        "{}",
    ],
)
def test_rejects_a_text_that_postgres_cannot_store(client: TestClient, body: str) -> None:
    response = client.post("/api/notes", content=body, headers={"content-type": "application/json"})
    assert response.status_code == 422
    assert response.json()["errors"][0].startswith("body.text: ")


@pytest.mark.parametrize(("note_id", "status"), [("1", 404), ("0", 422), (str(2**63), 422)])
def test_an_unknown_note(client: TestClient, note_id: str, status: int) -> None:
    assert client.get(f"/api/notes/{note_id}").status_code == status
```

## Data of each person

Use this part when the API has a login, and skip it when it has none. Each query has the person of the session, and not
only the ID, so a person reads, changes, and deletes only their own rows.
An ID of another person gets the same answer as one that does not exist, so the answer does not say that it exists. The
[security page](../stack/security.md#access-to-each-object) has the rules, also for keys, files, and caches.

**Connect your login.** The template has none, so until then these routes answer 401 to everybody. In `person()`, read the
session from its cookie, and return the person when it is valid. The tests below stay the same.

- When the project has a table of users, add `ForeignKey("users.id", ondelete="CASCADE")` to `person_id`.
- When the project already has a migration `0002`, first change the numbers in `0002_reminders.py`.
- When you add the [agent](python-agent.md) later, change the numbers in `0002_agent.py`, and keep `reminders` in the line
  `from api import …` of `src/api/app.py`.

**A route that does not ask for the person stays open to everybody,** such as the notes above. Ask for the person in each route
that is not public, and add it to the last test.

#### `src/api/db/migrations/versions/0002_reminders.py`

```python
"""Create reminders."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade() -> None:
    op.create_table(
        "reminders",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("person_id", sa.BigInteger(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.CheckConstraint("char_length(text) between 1 and 500", name="reminders_text_check"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("reminders_person", "reminders", ["person_id", "id"])


def downgrade() -> None:
    op.drop_table("reminders")
```

#### `src/api/person.py`

```python
"""Who sent the request."""

from typing import Annotated

from fastapi import Depends, HTTPException


async def person() -> int:
    """The person of the session. Put your login here, and read the session from its cookie.

    FastAPI fills the other parameters of this function from the address, where anybody can write.
    """
    raise HTTPException(401, "log in first")


Person = Annotated[int, Depends(person)]
```

#### `src/api/reminders/__init__.py`

```python
"""An example feature with data of one person. Every query has `person_id`."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import BigInteger, CheckConstraint, Identity, Index, Text, delete, select, update
from sqlalchemy.orm import Mapped, mapped_column

from api.db import Base, Sessions
from api.person import Person

router = APIRouter(prefix="/api")


class ReminderRow(Base):
    __tablename__ = "reminders"
    __table_args__ = (
        CheckConstraint("char_length(text) between 1 and 500", name="reminders_text_check"),
        Index("reminders_person", "person_id", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    person_id: Mapped[int] = mapped_column(BigInteger)
    text: Mapped[str] = mapped_column(Text)


class NewReminder(BaseModel):
    # Postgres cannot store the character NUL in a text.
    text: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=500, pattern=r"^[^\x00]*$"
        ),
    ]


class Reminder(BaseModel):
    """What the API returns, without the person."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    text: str


# The largest number that the column accepts.
ReminderId = Annotated[int, Path(ge=1, le=2**63 - 1)]


def _found(row: ReminderRow | None) -> Reminder:
    """Says the same when the row is of another person and when it does not exist."""
    if row is None:
        raise HTTPException(404, "the reminder was not found")
    return Reminder.model_validate(row)


@router.post("/reminders", status_code=201)
async def create_reminder(new: NewReminder, person: Person, sessions: Sessions) -> Reminder:
    """Create a reminder."""
    async with sessions.begin() as session:
        row = ReminderRow(person_id=person, text=new.text)
        session.add(row)
        await session.flush()
        return Reminder.model_validate(row)


@router.get("/reminders")
async def list_reminders(person: Person, sessions: Sessions) -> list[Reminder]:
    """List the last 100 reminders."""
    mine = select(ReminderRow).where(ReminderRow.person_id == person)
    async with sessions() as session:
        rows = await session.scalars(mine.order_by(ReminderRow.id.desc()).limit(100))
        return [Reminder.model_validate(row) for row in rows]


@router.get("/reminders/{reminder_id}")
async def read_reminder(reminder_id: ReminderId, person: Person, sessions: Sessions) -> Reminder:
    """Read a reminder."""
    one = select(ReminderRow).where(ReminderRow.id == reminder_id, ReminderRow.person_id == person)
    async with sessions() as session:
        return _found(await session.scalar(one))


@router.put("/reminders/{reminder_id}")
async def change_reminder(
    reminder_id: ReminderId, new: NewReminder, person: Person, sessions: Sessions
) -> Reminder:
    """Change a reminder."""
    change = (
        update(ReminderRow)
        .where(ReminderRow.id == reminder_id, ReminderRow.person_id == person)
        .values(text=new.text)
        .returning(ReminderRow)
    )
    async with sessions.begin() as session:
        return _found(await session.scalar(change))


@router.delete("/reminders/{reminder_id}", status_code=204)
async def delete_reminder(reminder_id: ReminderId, person: Person, sessions: Sessions) -> None:
    """Delete a reminder."""
    one = delete(ReminderRow).where(ReminderRow.id == reminder_id, ReminderRow.person_id == person)
    async with sessions.begin() as session:
        _found(await session.scalar(one.returning(ReminderRow)))
```

#### Change `src/api/app.py`

```diff
-from api import clock, notes
+from api import clock, notes, reminders
@@
     app.include_router(notes.router)
+    app.include_router(reminders.router)
```

#### `tests/test_reminders.py`

```python
from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.person import person


@pytest.fixture
def act_as(app: FastAPI) -> Callable[[int], None]:
    """The login of the tests."""

    def act(who: int) -> None:
        app.dependency_overrides[person] = lambda: who

    return act


def test_a_person_cannot_reach_the_data_of_another(
    client: TestClient, act_as: Callable[[int], None]
) -> None:
    act_as(1)
    reminder = client.post("/api/reminders", json={"text": "mine"}).json()
    path = f"/api/reminders/{reminder['id']}"

    act_as(2)
    for method, body in [("GET", None), ("PUT", {"text": "changed"}), ("DELETE", None)]:
        answer = client.request(method, path, json=body)
        assert answer.status_code == 404, method
        unknown = client.request(method, "/api/reminders/999", json=body)
        assert answer.json() == unknown.json()
    assert client.get("/api/reminders").json() == []

    act_as(1)
    assert client.get("/api/reminders").json() == [reminder]


def test_a_person_changes_and_deletes_their_own_data(
    client: TestClient, act_as: Callable[[int], None]
) -> None:
    act_as(1)
    reminder = client.post("/api/reminders", json={"text": "first"}).json()
    path = f"/api/reminders/{reminder['id']}"
    changed = client.put(path, json={"text": " second "})
    assert (changed.status_code, changed.json()["text"]) == (200, "second")
    assert client.get(path).json() == changed.json()
    assert client.put(path, json={"text": " "}).status_code == 422
    assert client.delete(path).status_code == 204
    assert client.get(path).status_code == 404


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", "/api/reminders"),
        ("GET", "/api/reminders"),
        ("GET", "/api/reminders/1"),
        ("PUT", "/api/reminders/1"),
        ("DELETE", "/api/reminders/1"),
    ],
)
def test_nobody_gets_in_without_a_login(client: TestClient, method: str, path: str) -> None:
    assert client.request(method, path, json={"text": "text"}).status_code == 401
```
