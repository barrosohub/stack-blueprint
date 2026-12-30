// Finds the commands that a Python project runs. Tools such as `mypy` and `pytest` run without
// another word, so their name alone, in a comment or in an installation, proves nothing.
import { resolve } from "node:path";
import { readToml } from "./cargo.mjs";
import { readEvidence } from "./project-files.mjs";

const installation =
  /\b(?:pip3?|pipx|poetry|pdm|uv(?:\s+(?:tool|pip))?)\s+(?:install|add|sync)\b[^&|;]*/g;

const withoutNames = (text) =>
  text
    .split("\n")
    // The name of a step, of a job, or of a recipe.
    .filter((line) => !/^\s*(?:(?:-\s+)?name:.*|[\w-]+:\s*)$/.test(line))
    .map((line) => line.replace(/\s#.*$/, "").replace(installation, ""))
    .join("\n");

const matches = (text, pattern) =>
  [...text.matchAll(pattern)].map(([match, group]) => group ?? match);

// session.run("ruff", "check") => ruff check
const noxCommands = (text) =>
  matches(text, /\.run(?:_always)?\(([^)]{0,2000})\)/g).map((words) =>
    words.replace(/["'\s]*,\s*["']?|["']/g, " "),
  );

const toxCommands = (text) =>
  matches(text, /^commands\w*\s*=.*(?:\n[ \t]+.*)*/gm);

const ruffAction = (text) =>
  /\bruff-action\b/.test(text)
    ? text.replace(/\bargs:\s*["']?(?=(?:check|format)\b)/g, "args: ruff ")
    : text;

const hookCommands = {
  ruff: "ruff check",
  "ruff-check": "ruff check",
  "ruff-format": "ruff format --check",
  ty: "ty check",
};

// A hook that changes a file fails, so the one that formats is also a check.
const hooks = (text) => [
  ...matches(text, /^[ \t]*(?:-\s+)?id:\s*["']?([\w-]+)/gm).map(
    (id) => hookCommands[id] ?? id,
  ),
  ...matches(text, /^[ \t]*(?:-\s+)?entry:\s*(.+)$/gm),
];

const descriptions = ["help", "env", "args", "deps", "uses"];

// ["ruff", "check"] is one command, and [{ cmd = "mypy" }, { cmd = "pytest" }] has two.
function commandsIn(value) {
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.every((item) => typeof item === "string")
      ? [value.join(" ")]
      : value.flatMap(commandsIn);
  }
  return Object.entries(value)
    .filter(([name]) => !descriptions.includes(name))
    .flatMap(([, item]) => commandsIn(item));
}

function toxTables(value) {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([name, item]) =>
    name.startsWith("commands") ? commandsIn(item) : toxTables(item),
  );
}

function manifestCommands(root) {
  const { poe, pdm, hatch, tox } =
    readToml(resolve(root, "pyproject.toml"))?.tool ?? {};
  return [
    ...commandsIn(poe?.tasks),
    ...commandsIn(pdm?.scripts),
    ...Object.values(hatch?.envs ?? {}).flatMap(({ scripts }) =>
      commandsIn(scripts),
    ),
    ...toxTables(tox),
  ];
}

function commandsOf({ path, text }) {
  if (path === "noxfile.py") return noxCommands(text).join("\n");
  if (path === "tox.ini") return toxCommands(text).join("\n");
  return withoutNames(ruffAction(text));
}

/** `automation` has the files that every stack can use, with their text. */
export function pythonCommands(roots, automation) {
  const found = automation.map((file) => ({
    path: file.path,
    text: commandsOf(file),
  }));
  const runsHooks = found.some(({ text }) =>
    /\b(?:pre-commit|prek)\s+run\b|\bpre-commit\/action\b|\bprek-action\b/.test(
      text,
    ),
  );
  for (const root of roots) {
    const config = runsHooks
      ? readEvidence(resolve(root, ".pre-commit-config.yaml"))
      : null;
    if (config) {
      found.push({
        path: ".pre-commit-config.yaml",
        text: hooks(config).join("\n"),
      });
    }
    found.push(
      { path: "pyproject.toml", text: manifestCommands(root).join("\n") },
      {
        path: "tox.toml",
        text: toxTables(readToml(resolve(root, "tox.toml"))).join("\n"),
      },
    );
  }
  return found;
}
