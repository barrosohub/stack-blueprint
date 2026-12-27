"""Processor time to read one note by its key, in three ways: the session of the template,
SQLAlchemy without the session, and asyncpg alone. No HTTP.

Run it in a project made from templates/python-postgres.md, with the address of a local
database in DATABASE_URL:

    uv run python measure-python-reads.py

It creates one note. Each round measures the three ways once, and the last line is the median.
"""

import asyncio
import os
import statistics
import time
from collections.abc import Awaitable, Callable

import asyncpg
from api.db import migrate, open_pool
from api.notes import NoteRow
from sqlalchemy import insert, text
from sqlalchemy.ext.asyncio import async_sessionmaker

READS = 3_000
TASKS = 16
ROUNDS = 5
QUERY = "select id, text, created_at from notes where id = "


async def measure(read: Callable[[], Awaitable[object]]) -> float:
    for _ in range(100):
        assert await read() is not None
    left = READS

    async def task() -> None:
        nonlocal left
        while left > 0:
            left -= 1
            await read()

    start = time.process_time()
    await asyncio.gather(*(task() for _ in range(TASKS)))
    return (time.process_time() - start) / READS * 1_000_000


async def main() -> None:
    address = os.environ["DATABASE_URL"]
    engine = open_pool(address)
    await migrate(engine)
    async with engine.begin() as connection:
        note = await connection.scalar(insert(NoteRow).values(text="hello").returning(NoteRow.id))
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    pool = await asyncpg.create_pool(address, min_size=5, max_size=5)

    async def with_session() -> object:
        async with sessions() as session:
            return await session.get(NoteRow, note)

    async def without_session() -> object:
        async with engine.connect() as connection:
            return (await connection.execute(text(f"{QUERY}:id"), {"id": note})).one()

    async def asyncpg_alone() -> object:
        return await pool.fetchrow(f"{QUERY}$1", note)

    ways = [with_session, without_session, asyncpg_alone]
    results = [[await measure(way) for way in ways] for _ in range(ROUNDS)]
    print("round |", " | ".join(way.__name__ for way in ways))
    for index, result in enumerate(results, 1):
        print(index, "|", " | ".join(f"{value:.0f} µs" for value in result))
    medians = [statistics.median(column) for column in zip(*results, strict=True)]
    print("median |", " | ".join(f"{value:.0f} µs" for value in medians))
    await pool.close()
    await engine.dispose()


asyncio.run(main())
