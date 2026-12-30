// The commands that the checks of a project run: in its CI, its task runner, its scripts, and its own programs.
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathIn } from "./glob.mjs";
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

/** Without the comments of Go, Rust, TypeScript, and JavaScript. A comment has a space before it, and a glob does not. */
export function withoutCodeComments(text) {
  const start = /(?:^|\s)\/\*/g;
  let kept = "";
  let at = 0;
  while (start.exec(text)) {
    const end = text.indexOf("*/", start.lastIndex);
    if (end < 0) break;
    kept += text.slice(at, start.lastIndex - 2);
    at = end + 2;
    start.lastIndex = at;
  }
  return (kept + text.slice(at)).replace(/(^|\s)\/\/.*$/gm, "$1");
}

const isCode = (path) => /(?:\.(?:go|rs)|Jenkinsfile)$/.test(path);
const isComment = /^\s*#/;
// The name of a step, or the description of a task.
const isName =
  /^\s*(?:-\s+)?(?:name|displayName|label|title|desc|description|summary)\s*:(?!.*\brun:)/;
const prints =
  /\be?print(?:ln)?!|\b(?:panic|bail|anyhow|trace|debug|info|warn|error)!|\b(?:fmt|log|slog|errors)\.\w+\(/;

// Comments, names, and printed text do not run anything, and `|| true` hides the result.
function executableText(path, content) {
  const text = isCode(path) ? withoutCodeComments(content) : content;
  return text
    .replace(/\\\r?\n\s*/g, " ")
    .split("\n")
    .map((line) => line.slice(0, MAX_LINE))
    .filter((line) =>
      isCode(path)
        ? !prints.test(line)
        : !isComment.test(line) && !isName.test(line),
    )
    .map((line) => (isCode(path) ? line : line.replace(/\s#\s.*$/, "")))
    .filter(
      (line) =>
        !isPlaceholderLine(line.replace(/^\s*(?:-\s+)?(?:run:\s*)?[@-]?/, "")),
    )
    .join("\n");
}

function scriptsOf(content) {
  try {
    return Object.values(JSON.parse(content).scripts ?? {}).join("\n");
  } catch {
    return "";
  }
}

// exec.Command("golangci-lint", "run") => exec.Command golangci-lint run
// Command::new("cargo").args(["fmt", "--check"]) => Command::new cargo fmt --check
const wordsOf = (code) =>
  code
    .replace(/\.(?:expect|context)\([^)\n]*\)/g, "")
    .replace(/\.args?\b|["'`,()[\]&]+/g, " ")
    .replace(/[ \t]+/g, " ");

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
    if (path.startsWith("../") || !existsSync(target)) return [];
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
