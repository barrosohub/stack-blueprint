// Reads Python projects without running Python, so a check needs only Node.js.
import { existsSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { readToml } from "./cargo.mjs";
import { globMatcher } from "./glob.mjs";
import { readText } from "./project-files.mjs";

const lockfiles = ["uv.lock", "pylock.toml", "poetry.lock", "pdm.lock"];

/** The registry treats `Django_Ninja` and `django-ninja` as the same package. */
export const normalized = (name) => name.toLowerCase().replace(/[-_.]+/g, "-");

// "fastapi[standard]>=0.168.3,<0.169; python_version > '3.13'" names fastapi.
const packageOf = (requirement) =>
  normalized(requirement.match(/^\s*([\w.-]+)/)?.[1] ?? "");

function directDependencies(manifest) {
  const { project = {}, tool = {} } = manifest;
  const { poetry = {}, uv = {}, pdm = {}, hatch = {} } = tool;
  const requirements = [
    project.dependencies,
    uv["dev-dependencies"],
    ...Object.values(pdm["dev-dependencies"] ?? {}),
    ...Object.values(hatch.envs ?? {}).flatMap((environment) => [
      environment.dependencies ?? [],
      environment["extra-dependencies"] ?? [],
    ]),
    ...Object.values(project["optional-dependencies"] ?? {}),
    ...Object.values(manifest["dependency-groups"] ?? {}),
  ]
    .flat()
    // `{ include-group = "test" }` repeats another group.
    .filter((requirement) => typeof requirement === "string")
    .map(packageOf);
  // Poetry has tables: `fastapi = "^0.168"`.
  const tables = [
    poetry.dependencies,
    poetry["dev-dependencies"],
    ...Object.values(poetry.group ?? {}).map((group) => group.dependencies),
  ];
  const names = tables
    .flatMap((table) => Object.keys(table ?? {}))
    .filter((name) => name !== "python")
    .map(normalized);
  return [...new Set([...requirements, ...names])].filter(Boolean);
}

// One package can have two versions, for two systems.
function lockedVersions(directories) {
  const path = directories
    .flatMap((directory) => lockfiles.map((name) => resolve(directory, name)))
    .find((candidate) => existsSync(candidate));
  const lock = path ? readToml(path) : {};
  const versions = new Map();
  for (const { name, version } of lock.package ?? lock.packages ?? []) {
    const key = normalized(name);
    versions.set(key, [...(versions.get(key) ?? []), version]);
  }
  return versions;
}

// "3.14" => "3.14.0"
function fullVersion(text, pattern) {
  // A version is short, and an expression can take minutes on a long text.
  const version = text?.slice(0, 1_000).match(pattern)?.[1];
  return version && [...version.split("."), "0", "0"].slice(0, 3).join(".");
}

// The version that runs, or else the lowest one that the project accepts.
function pythonVersion(manifest, directories) {
  const path = directories
    .map((directory) => resolve(directory, ".python-version"))
    .find((candidate) => existsSync(candidate));
  const pinned = path
    ? fullVersion(readText(path).replace(/#.*$/gm, ""), /(\d+\.\d+(?:\.\d+)?)/)
    : undefined;
  // Poetry also has a table: `python = { version = "^3.12" }`.
  const { python } = manifest.tool?.poetry?.dependencies ?? {};
  const accepted =
    manifest.project?.["requires-python"] ?? python?.version ?? python;
  return (
    pinned ??
    fullVersion(
      accepted,
      /(?:^|[,\s])(?:[=~]?=?=|>=?|~|\^)?\s*(\d+(?:\.\d+){0,2})/,
    )
  );
}

function members(directory, workspace, projectFiles) {
  const matches = (patterns, name) =>
    (patterns ?? []).some((pattern) =>
      globMatcher(pattern.replace(/\/$/, "")).test(name),
    );
  return projectFiles
    .filter((file) => file.endsWith("/pyproject.toml"))
    .map((file) => dirname(file))
    .filter(
      (name) =>
        matches(workspace.members, name) && !matches(workspace.exclude, name),
    )
    .map((name) => resolve(directory, name));
}

export function declaresUvWorkspace(directory) {
  return Boolean(
    readToml(resolve(directory, "pyproject.toml"))?.tool?.uv?.workspace,
  );
}

/**
 * The project, and the members of its uv workspace. Returns null when it has no
 * pyproject.toml.
 */
export function readPythonProject(projectRoot, workspaceRoot, projectFiles) {
  const root = readToml(resolve(projectRoot, "pyproject.toml"));
  if (!root) return null;
  const { workspace } = root.tool?.uv ?? {};
  const directories = [
    projectRoot,
    ...(workspace ? members(projectRoot, workspace, projectFiles) : []),
  ];
  const projects = directories.map((directory) => {
    const manifest = readToml(resolve(directory, "pyproject.toml"));
    const places = [directory, projectRoot, workspaceRoot].filter(Boolean);
    const versions = lockedVersions(places);
    return {
      name:
        manifest.project?.name ??
        manifest.tool?.poetry?.name ??
        (relative(projectRoot, directory) || "pyproject.toml"),
      // The root of a workspace can have no project of its own.
      isProject: Boolean(manifest.project ?? manifest.tool?.poetry),
      pythonVersion: pythonVersion(manifest, places),
      dependencies: directDependencies(manifest).flatMap((name) =>
        (versions.get(name) ?? [undefined]).map((version) => ({
          name,
          version,
        })),
      ),
    };
  });
  return { projects };
}
