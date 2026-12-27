"""Memory and time to import a package, in a new process:

    uv run --python 3.14 --with google-adk==2.17.1 --with anthropic==2.23.0 \\
        import_cost.py google.adk.agents google.adk.runners anthropic
"""

import importlib
import resource
import sys
import time

start = time.perf_counter()
for name in sys.argv[1:]:
    importlib.import_module(name)
memory = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024
print(f"{memory} MB, {time.perf_counter() - start:.2f} s")
