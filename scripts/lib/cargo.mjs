// Reads Cargo projects without running cargo, so a check needs only Node.js.
import { dirname, relative, resolve } from "node:path";
import { parse } from "smol-toml";
import { withoutCodeComments } from "./code-comments.mjs";
import { globMatcher, pathIn } from "./glob.mjs";
import { isThere, readText } from "./project-files.mjs";

export function readToml(path) {
  const text = readText(path);
  if (text === null) return null;
  try {
    return parse(text);
  } catch (error) {
    throw new Error(`Invalid TOML in ${path}: ${error.message.split("\n")[0]}`);
  }
}

const isTable = (value) => typeof value === "object" && value !== null;
const inherits = (value) => isTable(value) && value.workspace === true;

// Replaces `workspace = true` with the value from the workspace manifest.
function withInheritance(manifest, workspace = {}) {
  const packageTable = Object.fromEntries(
    Object.entries(manifest.package ?? {}).map(([key, value]) => [
      key,
      inherits(value) ? workspace.package?.[key] : value,
    ]),
  );
  const lints = inherits(manifest.lints) ? workspace.lints : manifest.lints;
  return { ...manifest, package: packageTable, lints: lints ?? {} };
}

function directDependencies(manifest, workspace = {}) {
  const tables = [manifest, ...Object.values(manifest.target ?? {})].flatMap(
    (table) => [
      table.dependencies,
      table["dev-dependencies"],
      table["build-dependencies"],
    ],
  );
  return tables.filter(isTable).flatMap((table) =>
    Object.entries(table).map(([key, value]) => {
      const inherited = inherits(value);
      const spec = inherited ? workspace.dependencies?.[key] : value;
      return isTable(spec)
        ? {
            name: spec.package ?? key,
            version: spec.version,
            path: spec.path,
            inherited,
          }
        : { name: key, version: spec };
    }),
  );
}

// Cargo.lock lists what each crate really resolved to: "axum", or "axum 0.8.9"
// when the graph has more than one version.
function lockedVersions(lock, crateName) {
  const packages = lock?.package ?? [];
  const own = packages.find(
    ({ name, source }) => name === crateName && !source,
  );
  return new Map(
    (own?.dependencies ?? []).map((entry) => {
      const [name, version] = entry.split(" ");
      return [
        name,
        version ??
          packages.find((candidate) => candidate.name === name)?.version,
      ];
    }),
  );
}

// It comes before the code, with only comments and other attributes around it.
const forbidsUnsafe = (text) =>
  /^\s*(?:#!\[[^\]]*\]\s*)*?#!\[\s*forbid\s*\([^)]*\bunsafe_code\b/.test(
    withoutCodeComments(text ?? "", ".rs"),
  );

// `#![forbid(unsafe_code)]` in a file covers only its own target, so each library and program needs it.
function targetsForbidUnsafe(directory, manifest, projectFiles) {
  const paths = [
    manifest.lib?.path ?? "src/lib.rs",
    "src/main.rs",
    ...[manifest.bin ?? []].flat().map(({ path }) => path),
    ...projectFiles.filter((path) =>
      /^src\/bin\/(?:[^/]+|[^/]+\/main)\.rs$/.test(path),
    ),
  ].filter(
    (path) => typeof path === "string" && isThere(resolve(directory, path)),
  );
  return (
    paths.length > 0 &&
    paths.every((path) => forbidsUnsafe(readText(resolve(directory, path))))
  );
}

function memberDirectories(root, workspace, projectFiles) {
  const matches = (patterns, directory) =>
    (patterns ?? []).some((pattern) =>
      globMatcher(pattern.replace(/^\.\/|\/$/g, "")).test(directory),
    );
  return projectFiles
    .filter((path) => path.endsWith("/Cargo.toml"))
    .map((path) => dirname(path))
    .filter(
      (directory) =>
        matches(workspace.members, directory) &&
        !matches(workspace.exclude, directory),
    )
    .map((directory) => resolve(root, directory));
}

/**
 * Every crate that the project owns, with inheritance and the lockfile resolved.
 * Returns null when the project has no Cargo.toml.
 */
export function readCargoProject(projectRoot, workspaceRoot, projectFiles) {
  const manifest = readToml(resolve(projectRoot, "Cargo.toml"));
  if (!manifest) return null;

  const root = manifest.workspace
    ? projectRoot
    : (workspaceRoot ?? projectRoot);
  const workspace = manifest.workspace
    ? manifest.workspace
    : readToml(resolve(root, "Cargo.toml"))?.workspace;
  const lock = readToml(resolve(root, "Cargo.lock"));

  const filesIn = (directory) => {
    const start = pathIn(projectRoot, directory);
    return projectFiles
      .filter((path) => !start || path.startsWith(`${start}/`))
      .map((path) => (start ? path.slice(start.length + 1) : path));
  };
  const crates = new Map();
  const visit = (directory) => {
    if (crates.has(directory)) return;
    const source =
      directory === projectRoot
        ? manifest
        : readToml(resolve(directory, "Cargo.toml"));
    if (!source?.package) return;
    const locked = lockedVersions(lock, source.package.name);
    const dependencies = directDependencies(source, workspace);
    crates.set(directory, {
      name: source.package.name,
      manifest: withInheritance(source, workspace),
      library: Boolean(source.lib) || isThere(resolve(directory, "src/lib.rs")),
      forbidsUnsafe: targetsForbidUnsafe(directory, source, filesIn(directory)),
      dependencies: dependencies.map(({ name, version }) => ({
        name,
        // Without a lockfile, the manifest is the only evidence.
        version: locked.get(name) ?? version,
      })),
    });
    // Cargo makes path dependencies inside the workspace members, even unlisted ones.
    if (!manifest.workspace) return;
    for (const { path, inherited } of dependencies) {
      if (!path) continue;
      const target = resolve(inherited ? projectRoot : directory, path);
      if (!relative(projectRoot, target).startsWith("..")) visit(target);
    }
  };

  visit(projectRoot);
  if (manifest.workspace) {
    for (const directory of memberDirectories(
      projectRoot,
      manifest.workspace,
      projectFiles,
    )) {
      visit(directory);
    }
  }
  return { crates: [...crates.values()] };
}
