---
title: "Template: Python API"
version: "4.10.0"
updated: "2026-12-30"
tier: 2
---

# Python API Template

A small HTTP API with every check of the [`python-api`](../profiles/python-api.json) profile. CI builds a project
from this page, runs its checks, and starts its image.

Python is for work that depends on its libraries. Read [when to use it](../stack/python.md#when-to-use-it)
first. The reasons for each choice on this page are in [Python](../stack/python.md).

To use it:

1. Install [uv 0.14.0](https://docs.astral.sh/uv/getting-started/installation/) and
   [just](https://just.systems/man/en/packages.html). uv downloads Python when your computer does not have it.
2. Create the files below.
3. Run `uv lock`, and then `just openapi`, which writes `openapi.json`. Commit it together with `uv.lock`.
4. Run `just ci`, then `uv run python -m api` and open <http://localhost:8080/api/clock/America/Sao_Paulo>.
5. Replace `src/api/clock` with your first feature.

Need a React app too? See [below](#with-a-react-app). Need a database?
Add [Python with Postgres](python-postgres.md) after this works. For updates, copy the Python entry of the
[Dependabot template](dependabot.yml.md).

## Project

### `pyproject.toml`

```toml
[project]
name = "api"
version = "0.1.0"
requires-python = "==3.14.*"
dependencies = [
    "fastapi>=0.168.3,<0.169",
    "pydantic-settings>=2.16.4,<3",
    "structlog>=26.1.0,<27",
    "tzdata>=2026.1",
    "uvicorn>=0.58.0,<0.59",
]

[dependency-groups]
dev = [
    "httpx2>=2.18.0,<3",
    "pip-audit>=2.10.1,<3",
    "pytest>=9.2.0,<10",
    "ruff>=0.17.8,<0.18",
    "ty==1.5.0",
]

[build-system]
requires = ["uv_build>=0.14.0,<0.15"]
build-backend = "uv_build"

[tool.uv]
# No `required-version`: Dependabot runs its own uv, and stops when the version differs.
# A new release waits a week, because a malicious one is usually found in days.
exclude-newer = "7 days"
# A package without a wheel runs its own code during the installation.
no-build = true

[tool.ruff]
line-length = 100

[tool.ruff.lint]
select = [
    "E", "F", "W", "I", "UP", "B", "SIM", "C4", "RET", "PTH", "RUF", "PGH",
    "ANN", # a type for every parameter and result
    "ASYNC", # a blocking call stops every request
    "BLE", # a broad `except` hides defects
    "DTZ", # a time without a zone
    "FAST", # FastAPI
    "G", "LOG", # logs keep their fields
    "PT", # pytest
    "S", # security
    "T20", # print
    "TID",
]

[tool.ruff.lint.flake8-tidy-imports.banned-api]
"requests".msg = "Use httpx2, which has an async client."
"httpx".msg = "Use httpx2, its continuation."
"psycopg2".msg = "Use asyncpg."
"jose".msg = "Use PyJWT."
"pickle".msg = "It runs code from the data. Use JSON."

[tool.ruff.lint.per-file-ignores]
"tests/**" = ["S101"]

[tool.ty.terminal]
error-on-warning = true

[tool.pytest]
strict = true
testpaths = ["tests"]
filterwarnings = ["error"]
```

### `justfile`

```just
# The same checks that CI runs.
ci: lint types test vulnerabilities

# Fails when uv.lock does not match pyproject.toml.
export UV_LOCKED := "1"

lint:
    uv run ruff check
    uv run ruff format --check

types:
    uv run ty check

test:
    uv run pytest

vulnerabilities:
    uv run pip-audit --skip-editable

# Run after you change a route or a type that it uses, and commit the result.
openapi:
    UPDATE_OPENAPI=1 uv run pytest -k test_the_committed_contract_is_current
```

### `.gitignore`

```text
.venv
*.env
.env.*
!.env.example
.dev.vars*
```

`uv lock` uses only releases that are at least a week old, also when Dependabot runs it. When pip-audit finds a
vulnerability and the fix cannot wait, add
`exclude-newer-package = { name-of-the-package = false }` under `[tool.uv]`, and remove it a week later. Name also the
packages that come with the fix, such as `botocore` with `boto3`: without them, uv keeps the old version.

## Code

### `src/api/__init__.py`

```python
"""The HTTP API."""
```

### `src/api/__main__.py`

```python
"""Starts the server: `python -m api`."""

import uvicorn

from api.app import REQUEST_SECONDS, create_app
from api.config import Settings
from api.logs import configure_logs


def main() -> None:
    configure_logs()
    settings = Settings()
    uvicorn.run(
        create_app(),
        host="0.0.0.0",  # noqa: S104 - a container receives requests from outside of it
        port=settings.port,
        log_config=None,
        access_log=False,
        server_header=False,
        # Finishes the open requests. The time must stay below the 10 seconds of Docker.
        timeout_graceful_shutdown=REQUEST_SECONDS + 1,
    )


if __name__ == "__main__":
    main()
```

### `src/api/config.py`

```python
"""The settings, read from the environment once, at startup."""

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """A wrong or missing value stops the start, and not the first request that needs it."""

    # A failed check would print the value, which can have a password.
    model_config = SettingsConfigDict(hide_input_in_errors=True)

    port: int = Field(default=8080, ge=1, le=65535)
```

### `src/api/logs.py`

```python
"""Logs in JSON, one line for each event, also from the libraries."""

import logging
import sys

import structlog


def configure_logs() -> None:
    shared = [
        structlog.contextvars.merge_contextvars,
        structlog.stdlib.add_log_level,
        structlog.stdlib.add_logger_name,
        structlog.processors.TimeStamper(fmt="iso", utc=True),
    ]
    structlog.configure(
        processors=[*shared, structlog.stdlib.ProcessorFormatter.wrap_for_formatter],
        logger_factory=structlog.stdlib.LoggerFactory(),
        cache_logger_on_first_use=True,
    )
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        structlog.stdlib.ProcessorFormatter(
            foreign_pre_chain=shared,
            processors=[
                structlog.stdlib.ProcessorFormatter.remove_processors_meta,
                structlog.processors.format_exc_info,
                structlog.processors.JSONRenderer(),
            ],
        )
    )
    logging.basicConfig(handlers=[handler], level=logging.INFO, force=True)
    # It writes the whole address of each request, which can have a key.
    logging.getLogger("httpx2").setLevel(logging.WARNING)
```

### `src/api/errors.py`

```python
"""Every error has the same shape, and none shows its cause to the client."""

from collections.abc import Sequence
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException

# Their text can repeat the input. To send a text of your own, raise `PydanticCustomError`.
UNSAFE_ERRORS = {"assertion_error", "union_tag_invalid", "value_error"}


class Problem(BaseModel):
    """An error, in the format of RFC 9457."""

    title: str
    status: int
    detail: str
    errors: list[str] = []


class ProblemResponse(JSONResponse):
    media_type = "application/problem+json"


def problem(status: int, detail: str, errors: Sequence[str] = ()) -> ProblemResponse:
    title = HTTPStatus(status).phrase if status in HTTPStatus else "Error"
    body = Problem(title=title, status=status, detail=detail, errors=list(errors))
    return ProblemResponse(body.model_dump(), status)


async def _http_error(_: Request, error: Exception) -> ProblemResponse:
    assert isinstance(error, HTTPException)  # noqa: S101 - the type that we register below
    # The detail of a library can be something else than a text.
    response = problem(error.status_code, str(error.detail))
    response.headers.update(error.headers or {})
    return response


async def _validation_error(_: Request, error: Exception) -> ProblemResponse:
    assert isinstance(error, RequestValidationError)  # noqa: S101 - the type that we register below
    # FastAPI also sends back the input, which can be a password.
    errors = [
        f"{'.'.join(map(str, item['loc']))}: "
        f"{'the value is not valid' if item['type'] in UNSAFE_ERRORS else item['msg']}"
        for item in error.errors()
    ]
    return problem(422, "the request is not valid", errors)


async def _unexpected(_: Request, _error: Exception) -> ProblemResponse:
    # The server writes the cause to the log.
    return problem(500, "something went wrong")


def add_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(HTTPException, _http_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(Exception, _unexpected)
```

### `src/api/guard.py`

```python
"""What happens around every request: a log line, a time limit, and a check of the origin."""

import asyncio
import time
from collections.abc import Awaitable, Callable
from urllib.parse import urlsplit

import structlog
from fastapi import HTTPException, Request
from starlette.datastructures import Headers, MutableHeaders
from starlette.middleware.body_limit import MAX_BODY_SIZE_SCOPE_KEY
from starlette.requests import HTTPConnection
from starlette.types import ASGIApp, Message, Receive, Scope, Send
from starlette.websockets import WebSocketClose

from api.errors import problem

log = structlog.stdlib.get_logger(__name__)


class Guard:
    def __init__(self, app: ASGIApp, seconds: float) -> None:
        self.app = app
        self.seconds = seconds

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "websocket" and from_another_site(scope):
            await WebSocketClose(code=1008)(scope, receive, send)
            return
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        start = time.perf_counter()
        status = 500  # It stays when the code fails.
        started = False

        async def record(message: Message) -> None:
            nonlocal status, started
            if message["type"] == "http.response.start":
                status, started = message["status"], True
                # Cloudflare would keep /api/me/export.csv for two hours, and give it to another
                # person. A route with public data sets another value.
                MutableHeaders(scope=message).setdefault("cache-control", "no-store")
            await send(message)

        try:
            if from_another_site(scope):
                await problem(403, "the request comes from another site")(scope, receive, record)
                return
            try:
                async with asyncio.timeout(self.seconds) as limit:
                    scope["time_limit"] = limit
                    await self.app(scope, receive, record)
            except TimeoutError:
                if not limit.expired() or started:
                    raise
                await problem(503, "the request took too long")(scope, receive, record)
        finally:
            log.info(
                "request",
                method=scope["method"],
                route=getattr(scope.get("route"), "path", None),
                status=status,
                duration_ms=round((time.perf_counter() - start) * 1000),
            )


async def refuse_a_large_body(connection: HTTPConnection) -> None:
    """FastAPI answers 413, but runs a route that does not read the body before that."""
    limit = connection.scope.get(MAX_BODY_SIZE_SCOPE_KEY)
    if limit is not None and int(connection.headers.get("content-length", 0)) > limit:
        raise HTTPException(413)


def time_limit(seconds: float) -> Callable[[Request], Awaitable[None]]:
    """Another limit for one route: `dependencies=[Depends(time_limit(60))]`."""

    async def change(request: Request) -> None:
        limit: asyncio.Timeout = request.scope["time_limit"]
        limit.reschedule(asyncio.get_running_loop().time() + seconds)

    return change


def from_another_site(scope: Scope) -> bool:
    """A form or a script on another site that acts with the cookies of the user."""
    # A WebSocket has no method here.
    if scope.get("method") in {"GET", "HEAD", "OPTIONS"}:
        return False
    headers = Headers(scope=scope)
    if site := headers.get("sec-fetch-site"):
        return site not in {"same-origin", "none"}
    # An old browser sends only the origin. A program that is not a browser sends neither.
    origin = headers.get("origin")
    return origin is not None and urlsplit(origin).netloc != headers.get("host")
```

### `src/api/app.py`

```python
"""Builds the application, separate from the start of the server so that tests can call it."""

from fastapi import Depends, FastAPI
from fastapi.responses import PlainTextResponse

from api import clock
from api.errors import Problem, add_error_handlers
from api.guard import Guard, refuse_a_large_body

# A request may take this long. Docker waits 10 seconds for a container to stop.
REQUEST_SECONDS = 7

ERROR = {
    "description": "The request failed",
    "content": {"application/problem+json": {"schema": Problem.model_json_schema()}},
}


def create_app() -> FastAPI:
    app = FastAPI(
        title="api",
        version="0.1.0",
        # A route can have another limit, with the same parameter.
        max_body_size=1024 * 1024,
        dependencies=[Depends(refuse_a_large_body)],
        # It would send the client to http://, because the TLS ends at the tunnel.
        redirect_slashes=False,
        # The contract is a file in the repository. The page with the documentation would load
        # scripts from another server.
        openapi_url=None,
        docs_url=None,
        redoc_url=None,
        responses={"default": ERROR},
        generate_unique_id_function=lambda route: route.name,
    )
    add_error_handlers(app)
    app.add_middleware(Guard, seconds=REQUEST_SECONDS)

    app.include_router(clock.router)

    @app.api_route("/health", methods=["GET", "HEAD"], include_in_schema=False)
    async def health() -> PlainTextResponse:
        return PlainTextResponse("ok")

    return app
```

### `src/api/clock/__init__.py`

```python
"""An example feature. Each feature is one package with its own routes, types, and logic."""

from datetime import UTC, datetime
from functools import cache
from typing import Annotated
from zoneinfo import ZoneInfo, available_timezones

from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel

# The log shows the path of this router, without the prefix of another one that includes it.
router = APIRouter(prefix="/api")


class CurrentTime(BaseModel):
    """The time in one time zone."""

    time_zone: str
    now: datetime
    offset_seconds: int


@router.get("/clock/{area}/{city}")
async def current_time(
    area: Annotated[str, Path(examples=["America"])],
    city: Annotated[str, Path(examples=["Sao_Paulo"])],
) -> CurrentTime:
    """Read the time in a time zone."""
    name = f"{area}/{city}"
    if name not in time_zones():
        raise HTTPException(404, "the time zone was not found")
    return time_in(ZoneInfo(name), datetime.now(UTC))


@cache
def time_zones() -> set[str]:
    return available_timezones()


def time_in(zone: ZoneInfo, now: datetime) -> CurrentTime:
    offset = now.astimezone(zone).utcoffset()
    seconds = 0 if offset is None else int(offset.total_seconds())
    return CurrentTime(time_zone=zone.key, now=now, offset_seconds=seconds)
```

### A route that needs other limits

- **More time,** such as for a model or an answer that arrives in parts. The limit also ends a stream in the middle:

  ```python
  @router.post("/summaries", dependencies=[Depends(time_limit(60))])
  ```

  When the server stops, Uvicorn still waits only 8 seconds. A longer request ends there.

- **A larger body,** such as a file: `@router.post("/files", max_body_size=20 * 1024 * 1024)`.
- **A WebSocket** gets only the check of the origin. It has no time limit and no log line.

## Tests

### `tests/conftest.py`

```python
from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.app import create_app


@pytest.fixture
def app() -> FastAPI:
    return create_app()


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    # An answer 500 is what the client sees, so the tests see it too.
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client
```

### `tests/test_app.py`

```python
import asyncio
import json
import os
import subprocess
import sys
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Annotated, Literal

import pytest
from fastapi import Depends, FastAPI, HTTPException, WebSocket
from fastapi.openapi.utils import get_openapi
from fastapi.responses import PlainTextResponse, StreamingResponse
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field, field_validator
from starlette.websockets import WebSocketDisconnect
from structlog.testing import capture_logs

from api.guard import Guard, time_limit

CONTRACT = Path(__file__).parent.parent / "openapi.json"


def test_health(client: TestClient) -> None:
    response = client.get("/health")
    assert (response.status_code, response.text) == (200, "ok")
    assert client.head("/health").status_code == 200


def test_clock(client: TestClient) -> None:
    response = client.get("/api/clock/America/Sao_Paulo")
    assert response.status_code == 200
    assert response.json()["time_zone"] == "America/Sao_Paulo"


def test_the_log_has_the_whole_route(client: TestClient) -> None:
    with capture_logs() as logs:
        client.get("/api/clock/America/Sao_Paulo")
    assert logs[0]["route"] == "/api/clock/{area}/{city}"


@pytest.mark.parametrize("path", ["Nowhere/Town", "America/Argentina", "..%2F..%2Fetc/passwd"])
def test_an_unknown_zone_is_not_found(client: TestClient, path: str) -> None:
    response = client.get(f"/api/clock/{path}")
    assert response.status_code == 404
    assert response.headers["content-type"] == "application/problem+json"


def test_a_slash_at_the_end_does_not_redirect(client: TestClient) -> None:
    response = client.get("/api/clock/America/Sao_Paulo/", follow_redirects=False)
    assert response.status_code == 404


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_the_documentation_is_not_public(client: TestClient, path: str) -> None:
    assert client.get(path).status_code == 404


def test_the_cause_of_an_error_stays_in_the_log(app: FastAPI, client: TestClient) -> None:
    @app.get("/fails")
    async def fails() -> None:
        raise RuntimeError("password authentication failed for user admin")

    with capture_logs() as logs:
        response = client.get("/fails")
    assert response.status_code == 500
    assert response.json()["detail"] == "something went wrong"
    assert (logs[0]["route"], logs[0]["status"]) == ("/fails", 500)


def test_an_invalid_request_does_not_send_the_input_back(app: FastAPI, client: TestClient) -> None:
    class Login(BaseModel):
        code: int

    @app.post("/login")
    async def login(_: Login) -> None: ...

    response = client.post("/login", json={"code": "correct horse"})
    assert response.status_code == 422
    assert "horse" not in response.text
    assert response.json()["errors"][0].startswith("body.code: ")


def test_the_text_of_a_validator_is_not_sent(app: FastAPI, client: TestClient) -> None:
    class Cat(BaseModel):
        kind: Literal["cat"]

    class Dog(BaseModel):
        kind: Literal["dog"]

    class Visit(BaseModel):
        pet: Annotated[Cat | Dog, Field(discriminator="kind")]
        code: str

        @field_validator("code")
        @classmethod
        def refuse(cls, code: str) -> str:
            raise ValueError(f"unknown code {code}")

    @app.post("/visits")
    async def create(_: Visit) -> None: ...

    response = client.post("/visits", json={"pet": {"kind": "horse"}, "code": "horse"})
    assert response.status_code == 422
    assert response.json()["errors"] == [
        "body.pet: the value is not valid",
        "body.code: the value is not valid",
    ]


@pytest.mark.parametrize("status", [409, 499])
def test_an_error_of_a_library_keeps_its_status(
    app: FastAPI, client: TestClient, status: int
) -> None:
    @app.get("/taken")
    async def taken() -> None:
        raise HTTPException(status, {"code": "taken"})

    response = client.get("/taken")
    assert (response.status_code, response.json()["status"]) == (status, status)
    assert "taken" in response.json()["detail"]


def test_a_large_body_is_refused_before_the_route_runs(app: FastAPI, client: TestClient) -> None:
    runs = 0

    @app.post("/pay")
    async def pay() -> None:
        nonlocal runs
        runs += 1

    @app.post("/echo")
    async def echo(body: dict[str, str]) -> dict[str, str]:
        return body

    @app.post("/files", max_body_size=2 * 1024 * 1024)
    async def save() -> None: ...

    def chunks() -> Iterator[bytes]:
        yield b'{"text": "'
        for _ in range(17):
            yield b"a" * 64 * 1024

    json_type = {"content-type": "application/json"}
    large = "a" * (1024 * 1024 + 1)
    assert client.post("/echo", json={"text": "a" * 1000}).status_code == 200
    assert client.post("/pay", content=large).status_code == 413
    assert runs == 0
    assert client.post("/files", content=large).status_code == 200
    # Without a declared size.
    assert client.post("/echo", content=chunks(), headers=json_type).status_code == 413


@pytest.mark.parametrize(
    ("headers", "status"),
    [
        ({"sec-fetch-site": "cross-site"}, 403),
        ({"sec-fetch-site": "same-site"}, 403),
        ({"origin": "https://another.example"}, 403),
        ({"origin": "null"}, 403),
        ({"sec-fetch-site": "same-origin"}, 404),
        ({"origin": "http://testserver"}, 404),
        ({}, 404),
    ],
)
def test_another_site_cannot_write(
    client: TestClient, headers: dict[str, str], status: int
) -> None:
    assert client.post("/api/anything", headers=headers).status_code == status


def test_another_site_cannot_open_a_websocket(app: FastAPI, client: TestClient) -> None:
    @app.websocket("/talk")
    async def talk(socket: WebSocket) -> None:
        await socket.accept()
        await socket.send_text("hello")

    with client.websocket_connect("/talk", headers={"origin": "http://testserver"}) as socket:
        assert socket.receive_text() == "hello"
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect("/talk", headers={"origin": "https://another.example"}),
    ):
        pass


def test_no_shared_cache_keeps_an_answer(app: FastAPI, client: TestClient) -> None:
    @app.get("/api/me/export.csv")
    async def export() -> PlainTextResponse:
        return PlainTextResponse("private")

    @app.get("/api/prices.csv")
    async def prices() -> PlainTextResponse:
        return PlainTextResponse("1", headers={"cache-control": "public, max-age=60"})

    for path in ("/api/clock/America/Sao_Paulo", "/api/me/export.csv", "/api/missing.csv"):
        assert client.get(path).headers["cache-control"] == "no-store"
    assert client.get("/api/prices.csv").headers["cache-control"] == "public, max-age=60"


def test_a_slow_request_ends() -> None:
    app = FastAPI()
    cancelled = False

    @app.get("/slow")
    async def slow() -> None:
        nonlocal cancelled
        try:
            await asyncio.sleep(10)
        except asyncio.CancelledError:
            cancelled = True
            raise

    app.add_middleware(Guard, seconds=0.05)
    response = TestClient(app).get("/slow")
    assert response.status_code == 503
    assert cancelled


def test_one_route_can_have_another_limit() -> None:
    app = FastAPI()

    async def words() -> AsyncIterator[str]:
        for word in ("one ", "two ", "three"):
            await asyncio.sleep(0.05)
            yield word

    @app.get("/words", dependencies=[Depends(time_limit(10))])
    async def stream() -> StreamingResponse:
        return StreamingResponse(words())

    app.add_middleware(Guard, seconds=0.05)
    assert TestClient(app).get("/words").text == "one two three"


def test_every_log_line_is_json_and_none_has_an_address() -> None:
    # In another process, because it changes the logs of the whole process.
    code = """
import logging
from api.logs import configure_logs
configure_logs()
logging.getLogger("httpx2").info("GET https://example.com/?key=horse")
try:
    raise RuntimeError("the cause")
except RuntimeError:
    logging.getLogger("uvicorn.error").exception("failed")
"""
    result = subprocess.run(  # noqa: S603 - the text above, and nothing from outside
        [sys.executable, "-c", code], check=True, capture_output=True, text=True
    )
    [line] = [json.loads(line) for line in result.stdout.splitlines()]
    assert (line["event"], line["level"], line["logger"]) == ("failed", "error", "uvicorn.error")
    assert "RuntimeError: the cause" in line["exception"]


def test_the_committed_contract_is_current(app: FastAPI) -> None:
    """Fails when openapi.json is stale. `just openapi` updates it."""
    contract = get_openapi(title=app.title, version=app.version, routes=app.routes)
    current = json.dumps(contract, indent=2) + "\n"
    if "UPDATE_OPENAPI" in os.environ:
        CONTRACT.write_text(current)
    assert CONTRACT.read_text() == current, "run `just openapi`"
```

### `tests/test_clock.py`

```python
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from api.clock import time_in


def test_the_offset_is_the_one_of_the_zone() -> None:
    epoch = datetime.fromtimestamp(0, UTC)
    assert time_in(ZoneInfo("America/Sao_Paulo"), epoch).offset_seconds == -3 * 60 * 60
```

### `tests/test_config.py`

```python
import pytest
from pydantic import ValidationError

from api.config import Settings


@pytest.mark.parametrize("port", ["eighty", "70000", "-1"])
def test_refuses_a_wrong_port_and_does_not_show_it(
    monkeypatch: pytest.MonkeyPatch, port: str
) -> None:
    monkeypatch.setenv("PORT", port)
    with pytest.raises(ValidationError, match="port") as error:
        Settings()
    assert port not in str(error.value)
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
    timeout-minutes: 15
    env:
      # Fails when uv.lock does not match pyproject.toml.
      UV_LOCKED: "1"
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: astral-sh/setup-uv@36300bab3f61b84e19f32b6bd26b7897f3c7e951 # v10.4.2
        with:
          version: "0.14.0"
      - run: uv run ruff check
      - run: uv run ruff format --check
      - run: uv run ty check
      - run: uv run pytest
      - run: uv run pip-audit --skip-editable

  image:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - run: docker build --tag api .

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

It has Python, your code, and the packages that run it. The tools and the tests stay out. It runs as a user
without privileges, on x86-64 and on Arm.

### `Dockerfile`

```dockerfile
# syntax=docker/dockerfile:1
FROM ghcr.io/astral-sh/uv:0.14.0 AS uv

FROM python:3.14.11-slim-trixie AS build
COPY --from=uv /uv /bin/
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY src ./src
RUN uv sync --locked --no-dev --no-editable

FROM python:3.14.11-slim-trixie
COPY --from=build /app/.venv /app/.venv
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/app/.venv/bin/python", "-m", "api"]
```

### `.dockerignore`

```text
*.env
.env.*
.dev.vars*
.git
.venv
```

## With a React app

Follow [React and Rust in one repository](react-rust.md), with this API in `apps/api`. The web app needs no
change, because both APIs publish the same kind of contract. For development, start this API with
`uv run python -m api` where that page says `cargo run`. Two files differ. The root `package.json`:

```json
{
  "private": true,
  "packageManager": "pnpm@12.29.0",
  "scripts": {
    "contract": "cd apps/api && UPDATE_OPENAPI=1 uv run pytest -k test_the_committed_contract_is_current && cd ../.. && pnpm --filter web contract"
  }
}
```

And the job `api` in `.github/workflows/ci.yml`:

```yaml
api:
  runs-on: ubuntu-latest
  timeout-minutes: 15
  defaults:
    run:
      working-directory: apps/api
  env:
    UV_LOCKED: "1"
  steps:
    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      with:
        persist-credentials: false
    - uses: astral-sh/setup-uv@36300bab3f61b84e19f32b6bd26b7897f3c7e951 # v10.4.2
      with:
        version: "0.14.0"
        working-directory: apps/api
    - run: uv run ruff check
    - run: uv run ruff format --check
    - run: uv run ty check
    # Also fails when openapi.json is stale.
    - run: uv run pytest
    - run: uv run pip-audit --skip-editable
```

## Where to run it

- **By default, on [your own server](../targets/own-server.md).** Copy the
  [`compose.yaml` of the Rust template](rust-api.md#composeyaml), and delete its `environment`, which is only for Rust.
  CI starts the image of this page with that file. With Postgres, also write `DATABASE_URL=<address>` in `api.env`, and
  add `env_file: api.env` to the service `api`. CI does not start that combination.
- **Next step:** [Cloudflare Containers](../targets/cloudflare-containers.md), with the `wrangler.jsonc` and the
  Worker of the [Rust template](rust-api.md#cloudflare-containers). They start an image, in any language. We
  test them only with the Rust image.
- **Not tested on Workers.** Cloudflare [runs Python and FastAPI there](https://developers.cloudflare.com/workers/languages/python/),
  but not this image, and not every package.
