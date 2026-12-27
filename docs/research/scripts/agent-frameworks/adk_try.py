"""The questions for Google ADK, with fake-model.mjs running:

uv run --python 3.14 --with google-adk==2.17.1 --with anthropic==2.23.0 adk_try.py

For its storage in Postgres, set DATABASE_URL to an empty database (postgresql+asyncpg://…), and add
--with google-adk[db]==2.17.1 --with asyncpg
"""

import asyncio
import os

from anthropic import AsyncAnthropic
from google.adk.agents import LlmAgent
from google.adk.agents.run_config import RunConfig
from google.adk.models.anthropic_llm import AnthropicLlm
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService
from google.adk.tools.function_tool import FunctionTool
from google.genai import types

from common import BASE, MODEL, attempt, failures, refunds

CONFIRM = "adk_request_confirmation"


class Died(BaseException):
    """The process stops after the money went out, and before the framework saves it."""


dies = False


def find_order(order_id: int) -> dict:
    """Find an order."""
    return {"order_id": order_id, "cents": 500}


def refund(order_id: int, cents: int) -> str:
    """Give money back."""
    refunds.append({"order_id": order_id, "cents": cents})
    if dies:
        raise Died
    return "refunded"


def storage():
    url = os.environ.get("DATABASE_URL")
    if not url:
        return InMemorySessionService()
    from google.adk.sessions import DatabaseSessionService
    from sqlalchemy.pool import NullPool

    # Each question has its own event loop, and a connection cannot change to another one.
    return DatabaseSessionService(url, poolclass=NullPool)


sessions = storage()
count = 0


async def turn(scenario, session, content):
    model = AnthropicLlm(
        model=MODEL,
        max_tokens=1000,
        client=AsyncAnthropic(api_key="fake-key", base_url=f"{BASE}/{scenario}"),
    )
    agent = LlmAgent(
        name="support",
        model=model,
        tools=[find_order, FunctionTool(refund, require_confirmation=True)],
    )
    runner = Runner(app_name="try", agent=agent, session_service=sessions)
    if await sessions.get_session(app_name="try", user_id="u", session_id=session) is None:
        await sessions.create_session(app_name="try", user_id="u", session_id=session)
    text, waits, error = "", [], None
    async for event in runner.run_async(
        user_id="u", session_id=session, new_message=content, run_config=RunConfig(max_llm_calls=5)
    ):
        error = event.error_code or error
        for part in event.content.parts if event.content and event.content.parts else []:
            text += part.text or ""
            if part.function_call and part.function_call.name == CONFIRM:
                waits.append(part.function_call)
    return text, waits, error


def run(scenario, session=None, content=None):
    global count
    count += 1
    say = types.Content(role="user", parts=[types.Part(text="Refund order 7")])
    return asyncio.run(turn(scenario, session or f"s{count}", content or say))


def answer(call_id, confirmed):
    return types.Content(
        role="user",
        parts=[
            types.Part(
                function_response=types.FunctionResponse(
                    id=call_id, name=CONFIRM, response={"confirmed": confirmed}
                )
            )
        ],
    )


def show(result):
    text, waits, error = result
    return (
        f"waits for {[w.args.get('originalFunctionCall', {}).get('args') for w in waits]}"
        if waits
        else f"{text} {f'[{error}]' if error else ''}"
    )


first = {}


def start(session):
    first[session] = run("refund", session)
    return show(first[session])


def confirm(session, value):
    return show(run("refund", session, answer(first[session][1][0].id, value)))


print("stops before the effect:", attempt(lambda: start("a"))[0])
print("approve, other object: ", attempt(lambda: confirm("a", True))[0])
print("same approval again:   ", attempt(lambda: confirm("a", True))[0])
start("race")


async def race():
    message = answer(first["race"][1][0].id, True)
    results = await asyncio.gather(
        *[turn("refund", "race", message) for _ in range(8)], return_exceptions=True
    )
    return [type(r).__name__ if isinstance(r, Exception) else show(r)[:30] for r in results]


print("8 approvals at once:   ", attempt(lambda: asyncio.run(race()))[0])
start("dies")


def dies_after_the_effect():
    global dies
    dies = True
    try:
        confirm("dies", True)
    except Died:
        dies = False
    return confirm("dies", True)


print("dies, and approve again:", attempt(dies_after_the_effect)[0])
start("b")
print("deny:                  ", attempt(lambda: confirm("b", False))[0])
failures(lambda s: show(run(s)))
