// The commands that the checks of a project run: in its CI, its task runner, its scripts, and its own programs.
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathIn } from "./glob.mjs";
import { withoutCodeComments } from "./code-comments.mjs";
import { entriesOf, readEvidence } from "./project-files.mjs";
import { isPlaceholderLine } from "./shell-result.mjs";

const files = [
  "justfile",
  "Justfile",
  ".justfile",
  "Makefile",
  "Taskfile.yml",
  "Taskfile.yaml",
  "mise.toml",
  "noxfile.py",
  "tox.ini",
  "package.json",
  ".gitlab-ci.yml",
  ".woodpecker.yml",
  ".woodpecker.yaml",
  ".circleci/config.yml",
  ".buildkite/pipeline.yml",
  ".cirrus.yml",
  ".drone.yml",
  ".travis.yml",
  "azure-pipelines.yml",
  "bitbucket-pipelines.yml",
  "Earthfile",
  "Jenkinsfile",
];
const directories = [
  [".github/workflows", /\.ya?ml$/],
  [".forgejo/workflows", /\.ya?ml$/],
  [".gitea/workflows", /\.ya?ml$/],
  [".woodpecker", /\.ya?ml$/],
  ["scripts", /\.sh$/],
];

// Nobody writes such a line, and an expression can take minutes on it.
const MAX_LINE = 5_000;

const isCode = (path) => /(?:\.(?:go|rs)|Jenkinsfile)$/.test(path);
// The name of a step, or the description of a task.
const isName =
  /^\s*(?:-\s+)?(?:name|displayName|label|title|desc|description|summary)\s*:/;

// `echo "Step # 1" # two` => echo "Step # 1"
function withoutShellComment(line) {
  let quote = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "\\" && quote !== "'") index += 1;
    else if (quote) quote = char === quote ? null : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === "#" && /^$|\s/.test(line[index - 1] ?? "")) {
      return line.slice(0, index);
    }
  }
  return line;
}

// The action has the command in its fields: `command: fmt` and `args: --all -- --check`.
function commandsOfCargoAction(text) {
  const steps = text.split(/^\s*-\s(?=.*:)/m);
  return steps
    .filter((step) => /\buses:\s*["']?actions-rs\/cargo@/.test(step))
    .map((step) => {
      const [, command = ""] = step.match(/\bcommand:\s*["']?([\w-]+)/) ?? [];
      const [, args = ""] = step.match(/\bargs:\s*(.*)/) ?? [];
      return `cargo ${command} ${args}`;
    });
}

// Comments, names, and printed text do not run anything, and `|| true` hides the result.
function executableText(path, content) {
  const lines = content.replace(/\r\n/g, "\n");
  if (isCode(path)) return withoutCodeComments(lines, path);
  const isYaml = /\.ya?ml$/.test(path);
  const text = lines.replace(/\\\n\s*/g, " ");
  return [...text.split("\n"), ...(isYaml ? commandsOfCargoAction(text) : [])]
    .map((line) => line.slice(0, MAX_LINE))
    .filter((line) => !(isYaml && isName.test(line)))
    .map(withoutShellComment)
    .filter(
      (line) =>
        !isPlaceholderLine(line.replace(/^\s*(?:-\s+)?(?:run:\s*)?[@-]?/, "")),
    )
    .join("\n");
}

// The fields of package.json where tools read commands.
const commandFields = [
  "scripts",
  "lint-staged",
  "wireit",
  "husky",
  "simple-git-hooks",
  "nx",
];

function commandsOf(value) {
  if (typeof value === "string") return [value];
  return value && typeof value === "object"
    ? Object.values(value).flatMap(commandsOf)
    : [];
}

function scriptsOf(content) {
  try {
    const manifest = JSON.parse(content);
    return commandFields
      .flatMap((field) => commandsOf(manifest[field]))
      .join("\n");
  } catch {
    return "";
  }
}

const calls = (names) =>
  new RegExp(
    `(?:${names})\\s*\\((?:"(?:\\\\.|[^"\\\\\\n]){0,2000}"|\\([^()\\n]{0,200}\\)|[^()"]){0,200}\\)`,
    "g",
  );
const prints = calls(
  String.raw`\b(?:e?print(?:ln)?|panic|bail|anyhow|trace|debug|info|warn|error)!|\b(?:fmt|log|slog|errors)\.\w+`,
);
const settings = calls(
  String.raw`\.(?:expect|context|env|env_remove|envs|current_dir|dir|stdin|stdout|stderr)`,
);

// exec.Command("golangci-lint", "run").Run() => golangci-lint run
// Command::new("cargo").args(["fmt", "--check"]).status()? => cargo fmt --check
const wordsOf = (code) =>
  code
    .replace(prints, "")
    .replace(settings, "")
    .replace(/\n(?:[ \t]*\n)+/g, "\n")
    .replace(/\n[ \t]*(?=\.)/g, "")
    .replace(/([[(,])\s*\n\s*/g, "$1 ")
    .replace(/\.args?\b/g, " ")
    // Another method ends the command.
    .replace(/\.\w+\(|[;?]/g, "\n")
    .replace(/["'`,()[\]&]+/g, " ")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((line) => line.slice(0, MAX_LINE))
    .join("\n");

// The places that `go run ./tools/lint`, `go run ./main.go`, and `cargo xtask` start.
function startedPlaces(text) {
  return text.split(/[&|;\n]+/).flatMap((step) => {
    const words = step
      .replace(/["'`]/g, " ")
      .split(/\s+/)
      .filter((word) => word && !word.startsWith("+"));
    const go = words.findIndex(
      (word, index) => word === "go" && words[index + 1] === "run",
    );
    const program =
      go >= 0 && words.slice(go + 2).find((word) => !word.startsWith("-"));
    const cargo = words.slice(words.indexOf("cargo") + 1);
    const startsXtask =
      words.includes("cargo") &&
      (cargo[0] === "xtask" ||
        (cargo[0] === "run" &&
          cargo.some(
            (word, index) =>
              /^(?:-p|--package)=xtask$/.test(word) ||
              (/^(?:-p|--package)$/.test(word) && cargo[index + 1] === "xtask"),
          )));
    return [
      ...(program && program.startsWith("./") ? [program] : []),
      ...(startsXtask ? ["xtask/src"] : []),
    ];
  });
}

// A project can have its checks in a program of its own, which the CI starts.
function programsStartedBy(text, root) {
  return [...new Set(startedPlaces(text))].flatMap((place) => {
    const target = resolve(root, place);
    const path = pathIn(root, target);
    if (/^\.\.(?:\/|$)/.test(path) || !existsSync(target)) return [];
    const sources = statSync(target).isDirectory()
      ? entriesOf(target).map(({ name }) => (path ? `${path}/${name}` : name))
      : [path];
    return sources
      .filter((source) => /(?<!_test)\.(?:go|rs)$/.test(source))
      .map((source) => {
        const content = readEvidence(resolve(root, source)) ?? "";
        return { path: source, text: wordsOf(executableText(source, content)) };
      });
  });
}

export function readAutomation(roots) {
  return roots.flatMap((root) => {
    const paths = [
      ...files,
      ...directories.flatMap(([directory, pattern]) =>
        existsSync(resolve(root, directory))
          ? entriesOf(resolve(root, directory))
              .filter(({ name }) => pattern.test(name))
              .map(({ name }) => `${directory}/${name}`)
          : [],
      ),
    ];
    return paths
      .map((path) => ({ path, content: readEvidence(resolve(root, path)) }))
      .filter(({ content }) => content !== null)
      .map(({ path, content }) => ({
        path,
        text: executableText(
          path,
          path === "package.json" ? scriptsOf(content) : content,
        ),
      }))
      .flatMap((file) => [file, ...programsStartedBy(file.text, root)]);
  });
}
