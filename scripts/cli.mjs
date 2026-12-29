#!/usr/bin/env node
// Each command is a program of its own, and reads its own options.
if (process.argv[2] === "package") await import("./ask-about-packages.mjs");
else await import("./check-project-conformance.mjs");
