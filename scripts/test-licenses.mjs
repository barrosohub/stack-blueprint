import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { licenseFailures } from "./lib/licenses.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const original = (path) =>
  existsSync(resolve(root, path))
    ? readFileSync(resolve(root, path), "utf8")
    : null;
const failuresWith = (changed, text) =>
  licenseFailures((path) => (path === changed ? text : original(path)));

assert.deepEqual(licenseFailures(original), []);

const SKILL = "skills/apply-stack-blueprint";
const skills = [
  `${SKILL}/SKILL.md`,
  ".claude/skills/blueprint-maintenance/SKILL.md",
];
const mit = ["templates/LICENSE-MIT", "docs/agents/LICENSE"];
const generated = [
  ...["llms.txt", "llms-full.txt"],
  ...["frontend", "rust", "go", "python", "any-stack"].flatMap((guide) => [
    `agents/${guide}.md`,
    `${SKILL}/references/${guide}.md`,
  ]),
];
const files = [
  ...["LICENSE", "NOTICE", `${SKILL}/LICENSE`, `${SKILL}/NOTICE`],
  ...["README.md", "package.json"],
  ...[...skills, ...mit, ...generated],
];
for (const path of files) {
  assert.deepEqual(failuresWith(path, null), [`${path}: the file is missing`]);
}

const cases = [
  ...["LICENSE", `${SKILL}/LICENSE`].map((path) => [
    path,
    "Version 2.0, January 2004",
    "Version 2.0",
  ]),
  ...["NOTICE", `${SKILL}/NOTICE`].flatMap((path) => [
    [path, "Barroso Filho", "Somebody"],
    [path, /\nThis product includes[^]*/, "\n"],
    [path, /$/, "\nEverything has the MIT License.\n"],
  ]),
  ...mit.flatMap((path) => [
    [path, "Copyright (c) 2026 ", "Copyright (c) 2026 Not "],
    [path, "free of charge", "for a fee"],
  ]),
  ...generated.flatMap((path) => [
    [path, "License: Apache-2.0", ""],
    // The notice at the end does not count.
    [path, /^([^]*?)(Copyright 2026 [^\n]*)([^]*)$/, "$1$3\n$2"],
  ]),
  ...skills.flatMap((path) => [
    [path, "license: Apache-2.0", "license: MIT"],
    [path, "license: Apache-2.0", "license: Apache-2.0 OR MIT"],
    [path, /^([^]*?)(license: [^\n]*\n)([^]*)$/, "$1$3\n$2"],
  ]),
  ["README.md", "License-Apache--2.0-", "License-MIT-"],
  ["README.md", "under the [Apache License 2.0](LICENSE)", "under MIT"],
  ["README.md", "also under the [MIT License]", "only under the [MIT License]"],
  ["README.md", "and the code blocks in `stack/`", "and `stack/`"],
  ["package.json", '"license": "Apache-2.0"', '"license": "MIT"'],
  ["package.json", '"NOTICE",', ""],
];
for (const [path, from, to] of cases) {
  const text = original(path);
  const changed = text.replace(from, to);
  assert.notEqual(changed, text, `${path} does not have ${from}`);
  const [failure, ...others] = failuresWith(path, changed);
  assert.ok(failure?.startsWith(`${path}: `), `accepted: ${from} → ${to}`);
  assert.deepEqual(others, []);
}

console.log(
  `License tests OK: ${files.length} missing files and ${cases.length} changes refused.`,
);
