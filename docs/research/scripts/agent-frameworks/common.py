"""What the questions for the Python frameworks share. They need fake-model.mjs running."""

import json
import os
import time
import urllib.request

BASE = os.environ.get("FAKE", "http://127.0.0.1:48101")
MODEL = os.environ.get("MODEL", "claude-opus-5-6")
SCENARIOS = [
    "two",
    "loop",
    "badargs",
    "unknown",
    "cut",
    "refusal",
    "e401",
    "e429",
    "e500",
    "e529",
    "html",
    "redirect",
]
refunds: list[dict] = []


def requests(clear: bool = False) -> list[dict]:
    r = urllib.request.Request(f"{BASE}/requests", method="DELETE" if clear else "GET")
    return json.load(urllib.request.urlopen(r))


def attempt(f):
    """Runs f, and says how many refunds happened."""
    refunds.clear()
    try:
        value = f()
        return f"{len(refunds)} refund(s) {json.dumps(refunds)} | {str(value)[:110]!r}", value
    except Exception as error:
        return (
            f"{len(refunds)} refund(s) | THROWS {type(error).__name__}: {str(error)[:130]!r}",
            None,
        )


def failures(run):
    print("--- failures")
    for s in SCENARIOS:
        requests(clear=True)
        start = time.monotonic()
        out, _ = attempt(lambda s=s: run(s))
        seen = requests()
        other = [q for q in seen if q["headers"]["host"].startswith("localhost")]
        extra = (
            f"| other host got {len(other)}, key {other[0]['headers'].get('x-api-key') if other else None}"
            if s == "redirect"
            else ""
        )
        print(
            f"{s}:".ljust(10),
            out,
            f"| requests {len(seen)}, {round((time.monotonic() - start) * 1000)} ms",
            extra,
        )
