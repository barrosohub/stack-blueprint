"""The questions for LangGraph, with fake-model.mjs running:

uv run --python 3.14 --with langgraph==1.3.5 --with langchain-anthropic==1.9.1 langgraph_try.py

For its storage in Postgres, set DATABASE_URL to an empty database, and add
--with langgraph-checkpoint-postgres==3.3.0 --with psycopg[binary,pool]
"""

import atexit
import os

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage
from langchain_core.tools import tool
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition
from langgraph.types import Command, interrupt

from common import BASE, MODEL, attempt, failures, refunds


class Died(BaseException):
    """The process stops after the money went out, and before the framework saves it."""


dies = False


@tool
def find_order(order_id: int) -> dict:
    """Find an order."""
    return {"order_id": order_id, "cents": 500}


@tool
def refund(order_id: int, cents: int) -> str:
    """Give money back."""
    if interrupt({"order_id": order_id, "cents": cents}) != "yes":
        return "denied"
    refunds.append({"order_id": order_id, "cents": cents})
    if dies:
        raise Died
    return "refunded"


def storage():
    url = os.environ.get("DATABASE_URL")
    if not url:
        return InMemorySaver()
    from langgraph.checkpoint.postgres import PostgresSaver
    from psycopg.rows import dict_row
    from psycopg_pool import ConnectionPool

    options = {"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row}
    pool = ConnectionPool(url, max_size=8, kwargs=options, open=True)
    atexit.register(pool.close)
    postgres = PostgresSaver(pool)
    postgres.setup()
    return postgres


saver = storage()


def graph(scenario):
    model = ChatAnthropic(
        model=MODEL, api_key="fake-key", base_url=f"{BASE}/{scenario}", max_tokens=1000
    ).bind_tools([find_order, refund])
    g = StateGraph(MessagesState)
    g.add_node("model", lambda state: {"messages": [model.invoke(state["messages"])]})
    g.add_node("tools", ToolNode([find_order, refund]))
    g.add_edge(START, "model")
    g.add_conditional_edges("model", tools_condition)
    g.add_edge("tools", "model")
    return g.compile(checkpointer=saver)


count = 0


def run(scenario, thread=None, value=None):
    global count
    count += 1
    config = {"configurable": {"thread_id": thread or f"t{count}"}, "recursion_limit": 10}
    first = {"messages": [HumanMessage("Refund order 7")]}
    state = graph(scenario).invoke(Command(resume=value) if value else first, config)
    waits = state.get("__interrupt__")
    return f"waits for {[i.value for i in waits]}" if waits else state["messages"][-1].text


print("stops before the effect:", attempt(lambda: run("refund", "a"))[0])
print("approve, other object: ", attempt(lambda: run("refund", "a", "yes"))[0])
print("same approval again:   ", attempt(lambda: run("refund", "a", "yes"))[0])


def two_at_once():
    from concurrent.futures import ThreadPoolExecutor

    run("refund", "race")
    with ThreadPoolExecutor(8) as pool:
        return [
            f.result()[:30] for f in [pool.submit(run, "refund", "race", "yes") for _ in range(8)]
        ]


print("8 approvals at once:   ", attempt(two_at_once)[0])


def dies_after_the_effect():
    global dies
    run("refund", "dies")
    dies = True
    try:
        run("refund", "dies", "yes")
    except Died:
        dies = False
    return run("refund", "dies", "yes")


print("dies, and approve again:", attempt(dies_after_the_effect)[0])
attempt(lambda: run("refund", "b"))
print("deny:                  ", attempt(lambda: run("refund", "b", "no"))[0])
failures(lambda s: run(s))
