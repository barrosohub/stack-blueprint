// The projects that prove the examples of the pages, and the checker that reads them.
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const { version } = JSON.parse(
  readFileSync(resolve(root, "package.json"), "utf8"),
);

/** A copy of the project of a version that has what its profile `browser-app` asks for, with a way to change it. */
function browserProject(files, folder) {
  const path = mkdtempSync(resolve(folder, "project-"));
  cpSync(
    resolve(files, "tests/fixtures/conformance/compliant-browser-app"),
    path,
    { recursive: true },
  );
  return {
    path,
    /** `change` receives the manifest, and changes it. */
    manifest(change) {
      const file = resolve(path, "package.json");
      const content = JSON.parse(readFileSync(file, "utf8"));
      change(content);
      writeFileSync(file, JSON.stringify(content));
    },
    configure: (config) =>
      writeFileSync(
        resolve(path, "blueprint.config.json"),
        JSON.stringify(config),
      ),
    write(name, content) {
      mkdirSync(dirname(resolve(path, name)), { recursive: true });
      writeFileSync(resolve(path, name), content);
    },
    rename: (from, to) => renameSync(resolve(path, from), resolve(path, to)),
    remove: (name) => rmSync(resolve(path, name)),
  };
}

/** Runs the checker of a folder with the arguments of a person, inside of the project. */
const checkerOf =
  (folder) =>
  (args, { path }) =>
    spawnSync(process.execPath, [resolve(folder, "scripts/cli.mjs"), ...args], {
      cwd: path,
      encoding: "utf8",
    });

/** The IDs of what fails, or the message when the checker could not run. */
export function failuresOf(checker, project) {
  const { status, stdout, stderr } = checker(
    ["check", "--project", ".", "--format", "json"],
    project,
  );
  if (status === 2) throw new Error(stderr);
  return JSON.parse(stdout)
    .findings.filter(
      ({ status: one, severity }) => one === "fail" && severity === "error",
    )
    .map(({ id }) => id)
    .sort();
}

/**
 * The files of the release that the pages tell people to run, or null when it is not published yet, as in the pull request of a
 * release. Without the tag in this checkout it needs the network, and clones the release into the folder: a fetch with a depth here
 * would cut the history of the person.
 */
function releasedFiles(folder) {
  const tag = `v${version}`;
  const files = resolve(folder, "release");
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  if (git("tag", "--list", tag) === tag) {
    const archive = resolve(folder, "release.tar");
    git("archive", "--output", archive, tag);
    mkdirSync(files);
    execFileSync("tar", ["-x", "-f", archive, "-C", files]);
  } else {
    const origin = git("remote", "get-url", "origin");
    if (git("ls-remote", origin, `refs/tags/${tag}`) === "") return null;
    git(
      ...["-c", "advice.detachedHead=false", "clone", "--quiet"],
      ...["--depth", "1", "--branch", tag, origin, files],
    );
  }
  symlinkSync(resolve(root, "node_modules"), resolve(files, "node_modules"));
  return files;
}

/**
 * Gives a proof the checker of this checkout, or the one of the last release with `--released`, and new projects. Everything goes to a
 * temporary folder, which does not stay after a failure. Returns false when there is no such release yet.
 */
export function withChecker(prove) {
  const released = process.argv.includes("--released");
  const folder = mkdtempSync(resolve(tmpdir(), "blueprint-examples-"));
  try {
    const files = released ? releasedFiles(folder) : root;
    if (files === null) {
      console.log(`Skipped: v${version} is not published yet.`);
      return false;
    }
    prove({
      checker: checkerOf(files),
      newProject: () => browserProject(files, folder),
      released,
      folder: files,
      source: released ? `v${version}` : "this checkout",
    });
    return true;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
