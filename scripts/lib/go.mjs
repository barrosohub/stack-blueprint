// Reads Go modules without running go, so a check needs only Node.js.
import { dirname, resolve } from "node:path";
import { isInside, isThere, notRead, readText } from "./project-files.mjs";

// The arguments of each directive, both `require a v1` and the lines of `require ( … )`.
function directives(text) {
  const found = [];
  let block = null;
  for (const raw of text.split(/\r?\n/)) {
    const [code, comment = ""] = raw.split("//");
    // Go also accepts `require(`, with no space.
    const words = code.replace(/[()]/g, " $& ").split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    if (block) {
      if (words[0] === ")") block = null;
      else found.push({ name: block, words, comment: comment.trim() });
    } else if (words[1] === "(") {
      block = words[0];
    } else {
      const [name, ...rest] = words;
      found.push({ name, words: rest, comment: comment.trim() });
    }
  }
  return found;
}

const unquoted = (word) => word?.replace(/^["`]|["`]$/g, "");

const versionOf = (word) => word?.replace(/^v/, "");

// `replace a => b v2` builds with b, and `replace a v1 => b v2` only instead of that
// version. A replacement by a directory keeps the module.
function replacements(entries) {
  return entries
    .filter(({ name }) => name === "replace")
    .map(({ words }) => {
      const arrow = words.indexOf("=>");
      const [name, onlyVersion] = words.slice(0, arrow).map(unquoted);
      const [target, version] = words.slice(arrow + 1).map(unquoted);
      return { name, onlyVersion, target, version };
    })
    .filter(({ version }) => version);
}

function afterReplacement(dependency, replaced) {
  const found = replaced.find(
    ({ name, onlyVersion }) =>
      name === dependency.name &&
      (!onlyVersion || versionOf(onlyVersion) === dependency.version),
  );
  return found
    ? { name: found.target, version: versionOf(found.version) }
    : dependency;
}

function readModule(path) {
  const entries = directives(readText(path));
  const replaced = replacements(entries);
  const values = (name) =>
    entries
      .filter((entry) => entry.name === name)
      .map(({ words }) => unquoted(words[0]));
  const value = (name) => values(name)[0];
  if (!value("module")) throw new Error(`${path} names no module`);
  // Go builds with the newer of the two: `go 1.26.0` and `toolchain go1.27.5`.
  const versions = [
    value("go"),
    value("toolchain")?.match(/^go(\d.*)$/)?.[1],
  ].filter(Boolean);
  return {
    directory: dirname(path),
    name: value("module"),
    tools: values("tool"),
    goVersion: versions
      .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
      .at(-1),
    dependencies: entries
      .filter(
        ({ name, comment }) =>
          name === "require" && !comment.startsWith("indirect"),
      )
      .map(({ words }) => ({
        name: unquoted(words[0]),
        version: versionOf(words[1]),
      }))
      .map((dependency) => afterReplacement(dependency, replaced)),
  };
}

/** The folders that `go.work` uses, or the project. */
export function goFolders(projectRoot) {
  const text = readText(resolve(projectRoot, "go.work"));
  const names = text
    ? directives(text)
        .filter(({ name }) => name === "use")
        .map(({ words }) => unquoted(words[0]))
    : ["."];
  return names
    .map((name) => resolve(projectRoot, name))
    .filter((folder) => isThere(folder));
}

/**
 * Every module that the project owns: those that its go.work uses, or its own go.mod.
 * Returns null when the project has neither file.
 */
export function readGoProject(projectRoot) {
  const paths = [
    ...new Set(
      goFolders(projectRoot).map((folder) => resolve(folder, "go.mod")),
    ),
  ]
    .filter(isThere)
    // On one computer, a workspace can use the repository next to it, which has its own check.
    .filter((path) => {
      if (isInside(path)) return true;
      notRead.set(path, "is outside the project");
      return false;
    });
  return paths.length > 0 ? { modules: paths.map(readModule) } : null;
}
