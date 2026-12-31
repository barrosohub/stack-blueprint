#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import YAML from "yaml";
import { readCargoProject, readToml } from "./lib/cargo.mjs";
import { MAX_LINE, readAutomation } from "./lib/automation.mjs";
import { hasText, isDocument } from "./lib/documents.mjs";
import { pipelinesIn, runsForPullRequests } from "./lib/pipelines.mjs";
import { withoutCodeComments } from "./lib/code-comments.mjs";
import { globMatcher, pathIn, reaches } from "./lib/glob.mjs";
import { readGoProject } from "./lib/go.mjs";
import { installedVersionReader } from "./lib/package-lock.mjs";
import {
  entriesOf,
  isThere,
  lockedFolders,
  MAX_BYTES,
  notRead,
  readEvidence,
  readJson,
  stayInside,
} from "./lib/project-files.mjs";
import {
  catalogReader,
  declaredPackages,
  memberFolders,
  readMember,
} from "./lib/npm-packages.mjs";
import { isPlaceholderLine, isPlaceholderScript } from "./lib/shell-result.mjs";
import { runsUnitTests } from "./lib/unit-tests.mjs";
import {
  declaresUvWorkspace,
  normalized,
  readPythonProject,
} from "./lib/python.mjs";
import { pythonCommands } from "./lib/python-commands.mjs";
import { watchedPackages } from "./lib/watching.mjs";

const blueprintRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validateConsumerConfig = ajv.compile(
  JSON.parse(
    readFileSync(
      resolve(blueprintRoot, "schemas/consumer-config.schema.json"),
      "utf8",
    ),
  ),
);

function argumentsFrom(argv) {
  const options = { project: ".", format: "markdown" };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--project" || value === "--config" || value === "--format") {
      options[value.slice(2)] = argv[index + 1];
      index += 1;
    } else if (value === "--run") {
      options.run = true;
    } else if (value === "check" && index === 0) {
      continue;
    } else if (value === "--help") {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${value}`);
    }
  }
  if (!new Set(["json", "markdown"]).has(options.format)) {
    throw new Error("--format must be json or markdown");
  }
  return options;
}

function loadProfiles() {
  const profiles = new Map();
  for (const name of readdirSync(resolve(blueprintRoot, "profiles")).sort()) {
    if (!name.endsWith(".json")) continue;
    const profile = JSON.parse(
      readFileSync(resolve(blueprintRoot, "profiles", name), "utf8"),
    );
    profiles.set(profile.id, profile);
  }
  return profiles;
}

const stack = YAML.parse(
  readFileSync(resolve(blueprintRoot, "stack.yaml"), "utf8"),
);

const contract = JSON.parse(
  readFileSync(resolve(blueprintRoot, "agent-contract.json"), "utf8"),
);
const blueprintPage = (path) =>
  `https://github.com/barrosohub/stack-blueprint/blob/v${contract.blueprint_version}/${path}`;

function bannedNames(field, entries = stack.banned) {
  return [...new Set(entries.flatMap((entry) => entry[field] ?? []))];
}

const BANNED = "core.no-banned-packages";
const REGISTRIES = ["packages", "crates", "modules", "pypi"];

// A Go module has another name in each major version, `jwt-go/v4`, and PyPI reads `Python_Jose` as `python-jose`.
const withoutMajor = (module) => module.replace(/\/v\d+$/, "");
const bannedInPyPI = new Set(bannedNames("pypi"));
const canonicalName = (name) =>
  bannedInPyPI.has(normalized(name)) ? normalized(name) : withoutMajor(name);

// A project can keep a banned package that works, but not one with a known defect or without a maintainer. That one can
// only wait for a date, in a waiver.
function checkNamedPackages(exceptions, kind) {
  const names = (entries) =>
    REGISTRIES.flatMap((field) => bannedNames(field, entries));
  const known = names(stack.banned);
  const unsafe = names(stack.banned.filter((entry) => entry.unsafe));
  const refuse = (message) => {
    throw new Error(`Invalid consumer config: ${message}`);
  };
  for (const { id, packages } of exceptions) {
    if (id !== BANNED) {
      if (!packages) continue;
      refuse(`only a ${kind} for ${BANNED} has packages, not ${id}`);
    }
    if (!packages) {
      if (kind === "waiver") continue;
      refuse(
        `a decision for ${BANNED} needs packages, with the name of each one to keep`,
      );
    }
    for (const name of packages) {
      const isKnown = known.includes(canonicalName(name));
      if (isKnown && kind === "waiver") continue;
      // The guides show the name of the technology, such as `next.js`.
      const technology = stack.banned.find(
        (entry) => entry.name.toLowerCase() === name.toLowerCase(),
      );
      if (
        kind === "decision" &&
        (unsafe.includes(canonicalName(name)) || technology?.unsafe)
      ) {
        refuse(
          `${name} has a known defect or no maintainer, so it accepts only an expiring waiver`,
        );
      }
      if (isKnown) continue;
      if (!technology) refuse(`${name} is not a banned package`);
      const own = names([technology]);
      refuse(
        own.length > 0
          ? `${name} is the name of a technology. Write its packages: ${own.join(", ")}`
          : `the checker does not look for ${name}, so it needs no ${kind}`,
      );
    }
  }
}

function resolveProfiles(selected, available) {
  const ordered = [];
  const visiting = new Set();
  const visited = new Set();

  function visit(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error(`Profile cycle detected at ${id}`);
    const profile = available.get(id);
    if (!profile) throw new Error(`Unknown profile: ${id}`);
    visiting.add(id);
    for (const parent of profile.extends) visit(parent);
    visiting.delete(id);
    visited.add(id);
    ordered.push(profile);
  }

  for (const id of selected) visit(id);
  return ordered;
}

// Waivers may still name a requirement by an ID it had in an earlier release.
function withCurrentIds(waivers, catalog) {
  const currentIds = new Map();
  for (const profile of catalog.values()) {
    for (const requirement of Object.values(profile.requirements).flat()) {
      for (const formerId of requirement.former_ids ?? []) {
        currentIds.set(formerId, requirement.id);
      }
    }
  }
  return waivers.map((waiver) => ({
    ...waiver,
    id: currentIds.get(waiver.id) ?? waiver.id,
  }));
}

// A crate or a package that nobody can read would count as correct, so the check stops.
function assertReadableMembers(projectRoot, workspaces) {
  const members = workspaces.flatMap((workspace) => workspace?.members ?? []);
  for (const directory of lockedFolders) {
    const folder = pathIn(projectRoot, directory);
    if (members.some((pattern) => reaches(pattern, folder))) {
      throw new Error(
        `No permission to read ${folder}, which can hold a member of the workspace`,
      );
    }
  }
}

// In a monorepo, some evidence (lockfile, CI, runbooks) lives in the workspace
// root. Only the nearest ancestor that declares a workspace counts.
function workspaceRootOf(projectRoot, declaresWorkspace) {
  let directory = projectRoot;
  while (!existsSync(resolve(directory, ".git"))) {
    const parent = dirname(directory);
    if (parent === directory) return null;
    directory = parent;
    if (declaresWorkspace(directory)) return directory;
  }
  return null;
}

// GitHub runs only the workflows in the root of the repository, whatever the
// project declares.
function repositoryRootOf(projectRoot) {
  let directory = projectRoot;
  while (!existsSync(resolve(directory, ".git"))) {
    const parent = dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
  return directory;
}

function declaresPackageWorkspace(directory) {
  if (existsSync(resolve(directory, "pnpm-workspace.yaml"))) return true;
  return Boolean(readJson(resolve(directory, "package.json"))?.workspaces);
}

function declaresCargoWorkspace(directory) {
  return Boolean(readToml(resolve(directory, "Cargo.toml"))?.workspace);
}

// Many projects run their unit tests with `test`. The name in the requirement wins when both exist. A requirement with a
// decision or a waiver keeps its own name, so that `--run` does not start what the project left out.
function scriptNameFor({ id, name, alternatives = [] }, scripts, excepted) {
  if (scripts[name] || excepted.has(id)) return name;
  return alternatives.find((other) => runsUnitTests(other, scripts)) ?? name;
}

const packageManagerByLockfile = {
  "pnpm-lock.yaml": "pnpm",
  "package-lock.json": "npm",
  "yarn.lock": "yarn",
  "bun.lock": "bun",
  "bun.lockb": "bun",
};

// A project without package.json keeps its commands in a task runner file.
function readRecipes(projectRoot) {
  const tasks = readToml(resolve(projectRoot, "mise.toml"))?.tasks ?? {};
  return {
    ...Object.fromEntries(
      Object.entries(tasks).map(([name, task]) => [
        name,
        [task.run ?? task, task.depends ?? []]
          .flat(2)
          .flatMap((step) => step.tasks ?? step.task ?? step)
          .filter((command) => typeof command === "string")
          .join("; "),
      ]),
    ),
    ...readRecipeFile(projectRoot),
  };
}

function readRecipeFile(projectRoot) {
  const path = ["justfile", "Justfile", ".justfile", "Makefile"]
    .map((name) => resolve(projectRoot, name))
    .find((candidate) => existsSync(candidate));
  const recipes = {};
  let current = null;
  const text = path ? readEvidence(path) : null;
  const lines = text?.split("\n") ?? [];
  for (const line of lines.map((whole) => whole.slice(0, MAX_LINE))) {
    const header = line.match(/^@?([A-Za-z_][\w-]*)[^:=]*:(?!=)\s*([^#]*)/);
    if (header) {
      current = header[1];
      recipes[current] = header[2].trim();
    } else if (/^\s+\S/.test(line) && current) {
      const command = line.trim().replace(/^[@-]+/, "");
      if (command.startsWith("#")) continue;
      recipes[current] = [recipes[current], command].filter(Boolean).join("; ");
    } else if (/^\S/.test(line)) {
      current = null;
    }
  }
  return recipes;
}

function appliesTo(command, cargoProject) {
  return (
    command.when !== "library" ||
    Boolean(cargoProject?.crates.some(({ library }) => library))
  );
}

function execute(name, program, args, command, cwd) {
  console.error(`Running ${program} ${args.join(" ")}...`);
  const started = Date.now();
  const { status, error } = spawnSync(program, args, {
    cwd,
    // Script output goes to stderr so stdout stays a valid report.
    stdio: ["ignore", 2, 2],
    shell: process.platform === "win32",
  });
  if (error) console.error(`Could not start ${program}: ${error.message}`);
  return {
    script: name,
    command,
    status: status === 0 ? "pass" : "fail",
    exit_code: status,
    duration_ms: Date.now() - started,
  };
}

// Some modules only list tools, and every Go command fails in a module without code.
function modulesWithCode(modules) {
  const directories = modules.map(({ directory }) => directory);
  const found = modules.filter(
    ({ directory }) =>
      walkProjectFiles(directory).some(
        (file) =>
          file.endsWith(".go") &&
          !directories.some(
            (other) =>
              other.startsWith(`${directory}${sep}`) &&
              resolve(directory, file).startsWith(`${other}${sep}`),
          ),
      ) ||
      [...lockedFolders].some((folder) =>
        folder.startsWith(`${directory}${sep}`),
      ),
  );
  return found.length > 0 ? found : modules;
}

// A Go workspace has no command that checks all of its modules, so each one runs its own.
function goCommands(command, goProject, projectRoot) {
  const { install } = stack.go.tools.govulncheck;
  return modulesWithCode(goProject?.modules ?? []).map(
    ({ directory, tools }) => ({
      // A project may scan with an action or an installed program, and not with `go tool`.
      command: tools.includes(install.split("@")[0])
        ? command
        : command.replace("go tool govulncheck", `go run ${install}`),
      cwd: directory,
      place: relative(projectRoot, directory),
    }),
  );
}

function runChecks(
  roots,
  profiles,
  scripts,
  { cargoProject, goProject, pythonProject, excepted },
) {
  const [projectRoot] = roots;
  const lockfile = Object.keys(packageManagerByLockfile).find((name) =>
    roots.some((root) => existsSync(resolve(root, name))),
  );
  const manager = packageManagerByLockfile[lockfile] ?? "pnpm";
  const names = profiles.flatMap(({ requirements }) =>
    requirements.scripts
      .filter(({ run }) => run)
      .map((requirement) => scriptNameFor(requirement, scripts, excepted)),
  );
  const commands =
    cargoProject || goProject || pythonProject
      ? profiles.flatMap(({ requirements }) => requirements.commands ?? [])
      : [];
  return [
    ...[...new Set(names)]
      .filter((name) => scripts[name])
      .map((name) =>
        execute(name, manager, ["run", name], scripts[name], projectRoot),
      ),
    ...commands
      .filter((command) => appliesTo(command, cargoProject))
      .flatMap(({ name, command }) =>
        (name.startsWith("go:")
          ? goCommands(command, goProject, projectRoot)
          : [{ command, cwd: projectRoot }]
        ).map((step) => {
          const [program, ...args] = step.command.split(" ");
          const label = step.place
            ? `${step.command} (in ${step.place})`
            : step.command;
          return execute(name, program, args, label, step.cwd);
        }),
      ),
  ];
}

function walkProjectFiles(projectRoot) {
  const files = [];

  function walk(directory) {
    const entries = entriesOf(directory);
    const has = (file) => entries.some(({ name }) => name === file);
    // Build caches, such as Cargo's target directory, mark themselves.
    if (has("CACHEDIR.TAG")) return;
    // A Python virtual environment.
    if (has("pyvenv.cfg")) return;
    // The code of other people, which `go mod vendor` copies.
    if (basename(directory) === "vendor" && has("modules.txt")) return;
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const absolutePath = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        walk(absolutePath);
      } else if (entry.isFile()) {
        files.push(relative(projectRoot, absolutePath).replace(/\\/g, "/"));
      }
    }
  }

  if (existsSync(projectRoot) && lstatSync(projectRoot).isDirectory()) {
    walk(projectRoot);
  }
  return files.sort();
}

function fileMatchesRequirement(absolutePath, contentAnyOf) {
  const content = readEvidence(absolutePath, MAX_BYTES)?.trim();
  if (!content) return false;
  if (isDocument(absolutePath) && !hasText(content)) return false;
  if (!contentAnyOf) return true;

  // A comment says what to do, and does nothing.
  const code = absolutePath.endsWith(".py")
    ? content.replace(/(^|\s)#.*$/gm, "$1")
    : /\.(?:go|[cm]?[jt]sx?)$/.test(absolutePath)
      ? withoutCodeComments(content, absolutePath)
      : content;
  const normalized = code.toLowerCase();
  return contentAnyOf.some((expected) =>
    normalized.includes(expected.toLowerCase()),
  );
}

function matchingPaths(projectRoot, projectFiles, requirement) {
  const matched = [];
  const seen = new Set();

  for (const pattern of requirement.any_of) {
    if (!pattern.includes("*")) {
      if (seen.has(pattern)) continue;
      if (
        fileMatchesRequirement(
          resolve(projectRoot, pattern),
          requirement.content_any_of,
        )
      ) {
        seen.add(pattern);
        matched.push(pattern);
      }
      continue;
    }

    const matcher = globMatcher(pattern);
    const excluded = (requirement.none_of ?? []).map(globMatcher);
    for (const filePath of projectFiles) {
      if (seen.has(filePath) || !matcher.test(filePath)) continue;
      if (excluded.some((other) => other.test(filePath))) continue;
      if (
        fileMatchesRequirement(
          resolve(projectRoot, filePath),
          requirement.content_any_of,
        )
      ) {
        seen.add(filePath);
        matched.push(filePath);
      }
    }
  }

  return matched;
}

// Unit tests live in `tests/` too, so a file in such a place also needs a text that only the right ones have.
function matchingElsewhere(projectRoot, projectFiles, requirement) {
  const { any_of, content_any_of } = requirement.other_places;
  return matchingPaths(projectRoot, projectFiles, {
    ...requirement,
    any_of,
  }).filter((path) =>
    fileMatchesRequirement(resolve(projectRoot, path), content_any_of),
  );
}

function parseSemver(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed === "*" ||
    trimmed === "latest" ||
    /^(?:workspace:|catalog:|file:|link:|git\+|https?:|npm:)/i.test(trimmed)
  ) {
    return null;
  }
  const match = trimmed.match(
    /(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/,
  );
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
    prerelease: match[4] ?? null,
  };
}

function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === null) return 1;
  if (b.prerelease === null) return -1;
  return a.prerelease < b.prerelease ? -1 : 1;
}

// Specifiers such as `catalog:` or `workspace:*` point to a version declared
// elsewhere, so package.json alone cannot prove or disprove them.
function isIndirectSpecifier(specifier) {
  return /^[a-z][a-z0-9+.-]*:|\//i.test(specifier.trim());
}

// The version of a folder next to the project, which a lockfile writes as `0.0.0-use.local`.
const isInWorkspace = (specifier) =>
  /^(?:workspace|link|file|portal):/.test(specifier);

// `^19.0.0 || ^20.0.0`, and not a tag that has a number, such as `next-19`, or a range with `*`, which has no limit.
function isVersionRange(specifier) {
  return specifier
    .trim()
    .split(/\s*\|\|\s*|\s+/)
    .every((part) =>
      /^(?:[\^~]|[<>]=?|=)?v?(?:\d+(?:\.(?:\d+|[xX*])){0,2}|\d+\.\d+\.\d+[-+][\w.+-]+)$|^(?:-|[\^~]|[<>]=?|=)$/.test(
        part,
      ),
    );
}

const isExactVersion = (specifier) =>
  /^=?v?\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(specifier.trim());

// The lowest version that a range allows: `>=8.1 <9` => 8.1, and `<9` allows any old version.
function lowestVersion(range) {
  const limits = range
    .replace(/([<>=~^])\s+/g, "$1")
    .split(/[\s,]+/)
    .filter(Boolean);
  return parseSemver(limits.find((limit) => !limit.startsWith("<")) ?? "0.0.0");
}

function specifierSatisfiesRange(specifier, range) {
  // A catalog without this package installs nothing.
  if (/^catalog:/.test(specifier)) return false;
  if (isIndirectSpecifier(specifier)) {
    // `github:facebook/react#v18.0.0` names its version, and a branch or a commit does not.
    const tag = specifier.match(
      /#(?:semver:)?(?:[\^~]|>=)?v?(\d+\.\d+\.\d+\S*)$/,
    );
    return !tag || satisfiesRange(parseSemver(tag[1]), range);
  }
  // Dist-tags and wildcards (`latest`, `next`, `*`) are unbounded: never compatible.
  return specifier.split("||").every((alternative) => {
    const lowest = lowestVersion(alternative);
    return lowest !== null && satisfiesRange(lowest, range);
  });
}

function satisfiesRange(parsedVersion, range) {
  const clauses = range.trim().split(/\s+/).filter(Boolean);
  for (const clause of clauses) {
    const match = clause.match(/^(>=|<=|>|<|=)?(.+)$/);
    if (!match) return false;
    const operator = match[1] ?? "=";
    const target = parseSemver(match[2]);
    if (!target) return false;
    const cmp = compareSemver(parsedVersion, target);
    if (operator === ">=" && cmp < 0) return false;
    if (operator === "<=" && cmp > 0) return false;
    if (operator === ">" && cmp <= 0) return false;
    if (operator === "<" && cmp >= 0) return false;
    if (operator === "=" && cmp !== 0) return false;
  }
  return true;
}

function requirementSatisfied(requirement, matches) {
  return requirement.match_count === undefined
    ? matches.length > 0
    : matches.length === requirement.match_count;
}

function observedMatches(matches) {
  if (matches.length === 0) return null;
  return matches.length === 1 ? matches[0] : matches;
}

function valueAt(table, key) {
  const value = key.split(".").reduce((node, part) => node?.[part], table);
  // A Cargo lint is either "forbid" or { level = "forbid", priority = 1 }.
  return value?.level ?? value;
}

function settingValues(
  requirement,
  roots,
  { cargoProject, goProject, pythonProject },
) {
  if (requirement.file === "pyproject.toml") {
    return (pythonProject?.projects ?? [])
      .filter(({ isProject }) => isProject)
      .map(({ name, pythonVersion }) => ({
        owner: name,
        value: pythonVersion,
      }));
  }
  if (requirement.file === "go.mod") {
    return (goProject?.modules ?? []).map(({ name, goVersion }) => ({
      owner: name,
      value: goVersion,
    }));
  }
  if (requirement.file === "Cargo.toml") {
    return (cargoProject?.crates ?? []).map(
      ({ name, manifest, forbidsUnsafe }) => ({
        owner: name,
        value:
          requirement.key === "lints.rust.unsafe_code" && forbidsUnsafe
            ? "forbid"
            : valueAt(manifest, requirement.key),
      }),
    );
  }
  const root = roots.find((directory) =>
    existsSync(resolve(directory, requirement.file)),
  );
  return root
    ? [
        {
          owner: requirement.file,
          value: valueAt(
            readToml(resolve(root, requirement.file)),
            requirement.key,
          ),
        },
      ]
    : [];
}

// "lints.rust.unsafe_code = not set (api, worker)"
function describeSettings(key, entries) {
  const owners = new Map();
  for (const { owner, value } of entries) {
    const label = `${key} = ${value ?? "not set"}`;
    owners.set(label, [...(owners.get(label) ?? []), owner]);
  }
  return [...owners].map(([label, names]) => `${label} (${names.join(", ")})`);
}

// "axum" => ["0.8.9"], from every crate or module of the project.
function versionsByName(owners = []) {
  const found = new Map();
  for (const { dependencies } of owners) {
    for (const { name, version } of dependencies) {
      const versions = found.get(name) ?? [];
      const value = version ?? "unknown version";
      if (!versions.includes(value)) versions.push(value);
      found.set(name, versions);
    }
  }
  return found;
}

function inspectProject({
  roots,
  packageRoot,
  repositoryRoot,
  projectFiles,
  packageJson,
  cargoProject,
  goProject,
  pythonProject,
  profiles,
  waivers,
  decisions,
  excepted,
}) {
  const [projectRoot, ...workspaceRoots] = roots;
  const fromCatalog = catalogReader([projectRoot, packageRoot].filter(Boolean));
  const ownPackages = declaredPackages(
    packageJson,
    fromCatalog,
    installedVersionReader(roots),
  );
  // A monorepo can install its tools in the root, and Node.js finds them there. The root proves that a tool is
  // installed, but its other packages are not of this project.
  const rootPackages = declaredPackages(
    packageRoot && readJson(resolve(packageRoot, "package.json")),
    fromCatalog,
    installedVersionReader([packageRoot]),
  );
  const ownVersions = (name) =>
    ownPackages.has(name) ? [ownPackages.get(name).version] : [];
  const members = memberFolders(projectRoot, packageJson, projectFiles).map(
    (folder) => ({
      folder,
      packages: declaredPackages(
        readMember(resolve(projectRoot, folder, "package.json")),
        fromCatalog,
        () => null,
      ),
    }),
  );
  const crateVersions = versionsByName(cargoProject?.crates);
  const moduleVersions = versionsByName(goProject?.modules);
  const pythonVersions = versionsByName(pythonProject?.projects);
  const packageScripts = packageJson?.scripts ?? {};
  const scripts = { ...readRecipes(projectRoot), ...packageScripts };
  const evidenceRoots = [...new Set([...roots, repositoryRoot])].filter(
    Boolean,
  );
  // Without Git, the outermost folder that declares a workspace.
  const repository =
    repositoryRoot ??
    roots.reduce((outer, root) => (root.length < outer.length ? root : outer));
  const automation = readAutomation(evidenceRoots, repository);
  const automationOf = {
    python: pythonProject ? pythonCommands(evidenceRoots, automation) : [],
  };
  const decisionById = new Map(
    decisions.map((decision) => [decision.id, decision]),
  );
  const waiverById = new Map(waivers.map((waiver) => [waiver.id, waiver]));
  const today = new Date().toISOString().slice(0, 10);
  const findings = [];

  function add(
    profileId,
    category,
    requirement,
    satisfied,
    observed,
    { kept = [], decided = true, waived = true } = {},
  ) {
    const decision = decisionById.get(requirement.id);
    const waiver = waiverById.get(requirement.id);
    const activeWaiver = waiver && waiver.expires >= today;
    const status = satisfied
      ? "pass"
      : decision && decided
        ? "decided"
        : activeWaiver && waived
          ? "waived"
          : "fail";
    findings.push({
      profile: profileId,
      category,
      id: requirement.id,
      severity: requirement.severity,
      status,
      description: requirement.description,
      expected: requirement.expected ??
        requirement.any_of ?? [requirement.name],
      observed,
      needs_reading:
        (satisfied &&
          ["files", "evidence"].includes(category) &&
          [observed].flat().some(isDocument)) ||
        undefined,
      kept: kept.length > 0 ? kept : undefined,
      waiver: activeWaiver ? waiver : undefined,
      decision,
      expired_waiver: Boolean(waiver && !activeWaiver),
    });
  }

  const pipelinesFor = (requirement) =>
    matchingPaths(repository, pipelinesIn(repository), requirement);

  const otherPlaces = {
    workspace: workspaceRoots,
    repository: evidenceRoots.slice(1),
  };

  // Where a requirement lets its files be: the project, and for some of them also the workspace or the repository.
  function evidenceFor(requirement) {
    if (requirement.scope === "pipeline") {
      return pipelinesFor(requirement).filter((path) =>
        runsForPullRequests(repository, path),
      );
    }
    const lookups = [
      () => matchingPaths(projectRoot, projectFiles, requirement),
      () =>
        requirement.other_places
          ? matchingElsewhere(projectRoot, projectFiles, requirement)
          : [],
      ...(otherPlaces[requirement.scope] ?? []).map(
        (root) => () => matchingPaths(root, [], requirement),
      ),
    ];
    for (const lookup of lookups) {
      const matches = lookup();
      if (matches.length > 0) return matches;
    }
    return [];
  }

  // What is there and does not count yet, so that a person knows what to correct.
  function incomplete(requirement) {
    if (requirement.scope === "pipeline") {
      return pipelinesFor(requirement).map(
        (path) => `${path}, which does not run for pull requests`,
      );
    }
    return requirement.any_of
      .filter((path) => isDocument(path) && !path.includes("*"))
      .flatMap((path) => {
        const content = [projectRoot, ...(otherPlaces[requirement.scope] ?? [])]
          .map((root) => readEvidence(resolve(root, path)))
          .find(Boolean);
        if (!content) return [];
        return hasText(content)
          ? [
              `${path}, which has no ${requirement.content_any_of?.join(" or ")}`,
            ]
          : [`${path}, which has no text yet`];
      });
  }

  for (const profile of profiles) {
    for (const category of ["files", "evidence"]) {
      for (const requirement of profile.requirements[category]) {
        const matches = evidenceFor(requirement);
        add(
          profile.id,
          category,
          {
            ...requirement,
            expected: [
              ...requirement.any_of,
              ...(requirement.other_places?.any_of ?? []),
            ],
          },
          requirementSatisfied(requirement, matches),
          observedMatches(
            matches.length > 0 ? matches : incomplete(requirement),
          ),
        );
      }
    }
    for (const requirement of profile.requirements.settings ?? []) {
      const values = settingValues(requirement, roots, {
        cargoProject,
        goProject,
        pythonProject,
      });
      const accepted = ({ value }) =>
        requirement.any_of
          ? requirement.any_of.includes(value)
          : typeof value === "string" &&
            specifierSatisfiesRange(value, requirement.min_version);
      const rejected = values.filter((entry) => !accepted(entry));
      add(
        profile.id,
        "settings",
        {
          ...requirement,
          expected: [
            `${requirement.file}: ${requirement.key} = ${(requirement.any_of ?? [requirement.min_version]).join(" or ")}`,
          ],
        },
        values.length > 0 && rejected.length === 0,
        observedMatches(
          describeSettings(
            requirement.key,
            rejected.length > 0 ? rejected : values,
          ),
        ),
      );
    }
    for (const requirement of profile.requirements.packages) {
      const isCrate = requirement.ecosystem === "cargo";
      const versionsOf = (name) =>
        isCrate
          ? (crateVersions.get(name) ?? [])
          : [ownPackages.get(name) ?? rootPackages.get(name)]
              .filter(Boolean)
              .map(({ version }) => version);
      // The range of a crate comes from stack.yaml; an npm range from the profile.
      const rangeOf = (name) =>
        isCrate ? stack.rust.crates[name].min : requirement.min_version;
      const present = requirement.any_of.filter(
        (name) => versionsOf(name).length > 0,
      );
      if (!isCrate && !requirement.min_version) {
        add(
          profile.id,
          "packages",
          requirement,
          requirementSatisfied(requirement, present),
          observedMatches(present),
        );
        continue;
      }

      const valid = [];
      const wrong = [];
      for (const name of present) {
        const range = rangeOf(name);
        const declared = isCrate
          ? null
          : (ownPackages.get(name) ?? rootPackages.get(name));
        const known = versionsOf(name);
        // A range says what the next install may bring, and only the lockfile says what the project has: `^19.0.0` can
        // already have a new version, `>=19` one above the limit, and an address does not name any. `latest` has no
        // limit, so the lockfile does not help it.
        const needsLockfile = (version) =>
          isIndirectSpecifier(version)
            ? !isInWorkspace(version)
            : isVersionRange(version) && !isExactVersion(version);
        const installed =
          declared && known.some(needsLockfile) ? declared.installed() : null;
        const rejected = known.filter(
          (version) =>
            !specifierSatisfiesRange(
              installed && needsLockfile(version) ? installed : version,
              range,
            ),
        );
        if (requirement.exact && !known.every(isExactVersion)) {
          wrong.push(
            `${name}@${known.join(", ")} (expected an exact version, without ^ or ~)`,
          );
          continue;
        }
        const places = [ownPackages, rootPackages].flatMap(
          (packages) => packages.get(name)?.sections ?? [],
        );
        if (requirement.development && !places.includes("devDependencies")) {
          wrong.push(
            `${name} in ${places.join(" and ")} (expected in devDependencies)`,
          );
          continue;
        }
        if (rejected.length === 0) {
          valid.push(name);
          continue;
        }
        for (const version of rejected) {
          wrong.push(
            `${name}@${version}${installed ? `, installed ${installed}` : ""} (expected ${range})`,
          );
        }
      }

      const satisfied = requirementSatisfied(requirement, valid);
      const observed = satisfied
        ? observedMatches(valid)
        : observedMatches(wrong);
      add(
        profile.id,
        "packages",
        {
          ...requirement,
          expected: requirement.any_of.map(
            (name) => `${name} (${rangeOf(name)})`,
          ),
        },
        satisfied,
        observed,
      );
    }
    for (const requirement of profile.requirements.scripts) {
      // `--run` starts these with the package manager, so a recipe is not enough.
      const source = requirement.run && packageJson ? packageScripts : scripts;
      const name = scriptNameFor(requirement, source, excepted);
      const command = source[name];
      const refused = requirement.alternatives?.find((other) => source[other]);
      add(
        profile.id,
        "scripts",
        {
          ...requirement,
          expected: [requirement.name, ...(requirement.alternatives ?? [])],
        },
        Boolean(command) &&
          !(packageScripts[name] ? isPlaceholderScript : isPlaceholderLine)(
            command,
          ),
        command
          ? `${name}: ${command}`
          : refused && !excepted.has(requirement.id)
            ? `${refused}: ${source[refused]} (does not show that it runs only unit tests, and ends)`
            : null,
      );
    }
    for (const requirement of profile.requirements.commands ?? []) {
      if (!appliesTo(requirement, cargoProject)) continue;
      const pattern = new RegExp(requirement.pattern);
      const matches = (automationOf[profile.id] ?? automation).filter(
        ({ text }) => pattern.test(text),
      );
      add(
        profile.id,
        "commands",
        { ...requirement, expected: [requirement.command] },
        matches.length > 0,
        observedMatches([...new Set(matches.map(({ path }) => path))]),
      );
    }
  }

  const bannedModules = new Set(bannedNames("modules"));
  const installedBanned = [
    ...bannedNames("packages").flatMap((name) =>
      ownVersions(name).map((version) => [name, version]),
    ),
    ...bannedNames("crates").flatMap((name) =>
      (crateVersions.get(name) ?? []).map((version) => [name, version]),
    ),
    ...[...moduleVersions]
      .filter(([name]) => bannedModules.has(withoutMajor(name)))
      .flatMap(([name, versions]) =>
        versions.map((version) => [name, version]),
      ),
    ...bannedNames("pypi").flatMap((name) =>
      (pythonVersions.get(name) ?? []).map((version) => [name, version]),
    ),
  ];
  // A decision covers only the packages that it names. A waiver can name them too, and without names it covers all the
  // others.
  const isNamedIn = (exception) => {
    const names = (exception?.packages ?? []).map(canonicalName);
    return ([name]) => names.includes(canonicalName(name));
  };
  const isKept = isNamedIn(decisionById.get(BANNED));
  const waiver = waiverById.get(BANNED);
  const isActive = Boolean(waiver && waiver.expires >= today);
  const isWaived = waiver?.packages ? isNamedIn(waiver) : () => true;
  const described = (entries) => entries.map((entry) => entry.join("@"));
  const kept = described(installedBanned.filter(isKept));
  const leaving = installedBanned.filter((entry) => !isKept(entry));
  const uncovered = leaving.filter((entry) => !isWaived(entry));
  const others = described(uncovered.length > 0 ? uncovered : leaving);
  add(
    "core",
    "packages",
    {
      id: BANNED,
      description: "No banned technologies are installed.",
      severity: "error",
      expected: ["no banned packages"],
    },
    installedBanned.length === 0,
    observedMatches(others.length > 0 ? others : kept),
    { kept, decided: others.length === 0, waived: uncovered.length === 0 },
  );

  // Only a warning: an example or the pages of the documentation can have another stack, and each application has its own
  // check, which fails.
  const inMembers = members.flatMap(({ folder, packages }) =>
    bannedNames("packages")
      .filter((name) => packages.has(name))
      .map((name) => [name, `${packages.get(name).version} in ${folder}`])
      .filter(
        (entry) =>
          !isKept(entry) && !(isActive && waiver.packages && isWaived(entry)),
      ),
  );
  if (inMembers.length > 0) {
    add(
      "core",
      "packages",
      {
        id: "core.banned-in-members",
        description:
          "Another package of this workspace has a banned technology. Run the check there, or record a decision.",
        severity: "warning",
        expected: ["no banned packages in the members"],
      },
      false,
      observedMatches(described(inMembers)),
    );
  }

  // Only a warning, and only for a project that has one: the choice may be a good one there.
  const watched = new Map();
  for (const [registry, versionsOf] of [
    ["npm", ownVersions],
    ["crates", (name) => crateVersions.get(name) ?? []],
    [
      "go",
      (name) =>
        [...moduleVersions]
          .filter(([module]) => withoutMajor(module) === name)
          .flatMap(([, versions]) => versions),
    ],
    ["pypi", (name) => pythonVersions.get(name) ?? []],
  ]) {
    for (const { id, tool, name } of watchedPackages(
      stack.watching,
      registry,
    )) {
      const found = versionsOf(name).map((version) => `${name}@${version}`);
      if (found.length === 0) continue;
      watched.set(id, {
        tool,
        found: [...(watched.get(id)?.found ?? []), ...found],
      });
    }
  }
  for (const [id, { tool, found }] of watched) {
    add(
      "core",
      "packages",
      {
        id: `core.watching-${id}`,
        description: `The blueprint does not recommend ${tool.name}. Record a decision to keep it.`,
        severity: "warning",
        expected: [tool.use_instead],
      },
      false,
      `${found.join(", ")}. ${tool.blockers.join(" ")} See ${tool.use_instead}`,
    );
  }

  return findings;
}

function reportFor(
  projectRoot,
  configPath,
  config,
  profiles,
  findings,
  checks,
  versionNotice,
) {
  const count = (...statuses) =>
    findings.filter(
      ({ severity, status }) =>
        severity === "error" && statuses.includes(status),
    ).length;
  const enforced = findings.filter(({ severity }) => severity === "error");
  const passed = count("pass", "waived", "decided");
  const failed = count("fail");
  const executed = checks !== null;
  const failedChecks = (checks ?? []).filter(({ status }) => status === "fail");
  return {
    schema_version: "1.1",
    generated_at: new Date().toISOString(),
    project: projectRoot,
    config: configPath,
    blueprint_version: config.blueprint_version,
    ...(versionNotice ? { version_notice: versionNotice } : {}),
    ...(notRead.size > 0
      ? {
          not_read: [...notRead].map(([path, reason]) => ({
            path: pathIn(projectRoot, path) || ".",
            reason,
          })),
        }
      : {}),
    selected_profiles: config.profiles,
    resolved_profiles: profiles.map(({ id }) => id),
    status: failed + failedChecks.length === 0 ? "pass" : "fail",
    verification: executed ? "executed" : "evidence-only",
    score:
      enforced.length === 0
        ? 100
        : Math.round((passed / enforced.length) * 100),
    summary: {
      passed,
      failed,
      warnings: findings.filter(
        ({ severity, status }) => severity === "warning" && status === "fail",
      ).length,
      waived: findings.filter(({ status }) => status === "waived").length,
      decided: findings.filter(({ status }) => status === "decided").length,
      ...(executed
        ? {
            checks_passed: checks.length - failedChecks.length,
            checks_failed: failedChecks.length,
          }
        : {}),
    },
    ...(executed ? { checks } : {}),
    findings,
  };
}

// A project must not write a command for its CI, which is `::error::` at the start of a line in GitHub Actions, and
// `##[error]` or `##vso[…]` anywhere in GitHub and in Azure Pipelines.
const harmless = (text) =>
  text
    .replace(/##(?=[\w.]*\[)/g, "## ")
    .replace(/[^\P{Cc}\n]+/gu, " ")
    .replace(/(^|\n)([^\S\n]*)::/g, "$1$2: :");

// The text of one cell of a table, which adds no cell and no line.
const cell = (text) =>
  harmless(text.replace(/[\s\p{Cc}]+/gu, " ")).replace(/\\+\|?|\|/g, (found) =>
    found.endsWith("|") ? `${found.slice(0, -1).repeat(2)}\\|` : found,
  );

function missingConfig(path) {
  const stacks = [...loadProfiles().values()]
    .filter(({ activation }) => activation.mode === "stack")
    .map(({ id }) => id);
  const example = {
    blueprint_version: contract.blueprint_version,
    profiles: [stacks[0]],
  };
  return `Missing consumer config: ${path}
Create it with the profiles that the project uses. For example:

${JSON.stringify(example, null, 2)}

Each project needs one of these: ${stacks.join(", ")}. All profiles: ${blueprintPage("profiles/README.md")}`;
}

const listOf = (value) => (Array.isArray(value) ? value.join(", ") : value);

function describeProblem({ id, description, expected, observed, ...finding }) {
  const found = listOf(observed) ?? "nothing";
  // An old version already says what the profile expects.
  const wanted = found.includes("(expected ")
    ? ""
    : ` Expected: ${expected.join(" or ")}.`;
  const expired = finding.expired_waiver ? " Its waiver expired." : "";
  return `- \`${id}\`: ${cell(`${description} Found: ${found}.${wanted}`)}${expired}`;
}

function markdown(report) {
  const lines = [
    "# Stack Blueprint Conformance",
    "",
    `- Status: **${report.status.toUpperCase()}**`,
    `- Evidence score: **${report.score}%** (files, versions, and scripts that exist)`,
    report.checks
      ? `- Executed checks: **${report.summary.checks_passed} of ${report.checks.length} passed**`
      : "- Executed checks: **none**; add `--run` to run the project's own checks",
    `- Profiles: ${report.resolved_profiles.map((id) => `\`${id}\``).join(", ")}`,
    `- Findings: ${report.summary.passed} passed, ${report.summary.failed} failed, ${report.summary.waived} waived, ${report.summary.decided} decided, ${report.summary.warnings} warnings`,
  ];
  if (report.version_notice) {
    lines.push(`- Note: ${report.version_notice}`);
  }
  for (const { path, reason } of report.not_read ?? []) {
    lines.push(
      `- Not read, so what it has does not count: \`${cell(path)}\` ${reason}`,
    );
  }
  const problems = report.findings.filter(({ status }) => status === "fail");
  for (const [title, severity] of [
    ["What to correct", "error"],
    ["Warnings", "warning"],
  ]) {
    const found = problems.filter((finding) => finding.severity === severity);
    if (found.length === 0) continue;
    lines.push("", `## ${title}`, "", ...found.map(describeProblem));
  }
  if (report.summary.failed > 0) {
    lines.push(
      "",
      `For a difference that the project wants, see [decisions and waivers](${blueprintPage("guides/agent-consumption.md#decisions")}).`,
    );
  }
  const documents = report.findings.filter((finding) => finding.needs_reading);
  if (documents.length > 0) {
    lines.push(
      "",
      "## What a person must read",
      "",
      "These documents exist and have a text. The checker cannot say if the text is true.",
      "",
      ...documents.map(
        ({ id, observed }) => `- \`${id}\`: ${cell(listOf(observed))}`,
      ),
    );
  }
  lines.push(
    "",
    "## All requirements",
    "",
    "| Status | Severity | Requirement | Profile | Evidence |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const finding of report.findings) {
    const evidence = listOf(finding.observed) ?? finding.expected.join(" or ");
    const kept =
      finding.kept && finding.status !== "decided"
        ? `. Kept by a decision: ${finding.kept.join(", ")}`
        : "";
    const expired =
      finding.status === "fail" && finding.expired_waiver
        ? " (its waiver expired)"
        : "";
    lines.push(
      `| ${finding.status} | ${finding.severity} | \`${finding.id}\` | \`${finding.profile}\` | ${cell(evidence + kept)}${expired} |`,
    );
  }
  if (report.checks) {
    lines.push("", "| Check | Result | Command |", "| --- | --- | --- |");
    for (const check of report.checks) {
      lines.push(
        `| \`${check.script}\` | ${check.status} | \`${cell(check.command)}\` |`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

try {
  const options = argumentsFrom(process.argv.slice(2));
  if (options.help) {
    console.log(
      "Usage: stack-blueprint check [--project <path>] [--config <path>] [--format json|markdown] [--run]\n\n--run also executes the project's own checks: the typecheck, lint, unit test, and build scripts, and the checks of a Rust, Go, or Python project.\n\nAnother command asks if a package exists before you install it: stack-blueprint package --help",
    );
    process.exit(0);
  }
  const projectRoot = resolve(options.project);
  const configPath = options.config
    ? resolve(
        isAbsolute(options.config)
          ? options.config
          : resolve(projectRoot, options.config),
      )
    : resolve(projectRoot, "blueprint.config.json");
  const repositoryRoot = repositoryRootOf(projectRoot);
  // A person can name a configuration in another place, but a project cannot.
  if (!isThere(projectRoot)) throw new Error(`No such folder: ${projectRoot}`);
  if (!options.config) {
    stayInside([projectRoot, repositoryRoot].filter(Boolean));
  }
  const config = readJson(configPath);
  if (config === null) throw new Error(missingConfig(configPath));
  // Without a repository, the manifests above the project say where its workspace starts.
  stayInside(repositoryRoot ? [projectRoot, repositoryRoot] : []);
  if (!validateConsumerConfig(config)) {
    const details = (validateConsumerConfig.errors ?? [])
      .map(
        (error) =>
          `${error.instancePath || "/"}: ${error.message ?? "invalid value"}`,
      )
      .join("; ");
    throw new Error(`Invalid consumer config: ${details}`);
  }
  const supportedVersion = contract.blueprint_version;
  const parsedConsumer = parseSemver(config.blueprint_version);
  const parsedSupported = parseSemver(supportedVersion);
  if (
    !parsedConsumer ||
    !parsedSupported ||
    parsedConsumer.major !== parsedSupported.major ||
    parsedConsumer.minor > parsedSupported.minor
  ) {
    throw new Error(
      `Consumer config targets blueprint ${config.blueprint_version ?? "<missing>"}; this checker supports ${supportedVersion} (major ${parsedSupported?.major ?? "?"}.x). See guides/migration-paths.md`,
    );
  }
  const versionNotice =
    config.blueprint_version !== supportedVersion
      ? `Consumer config targets ${config.blueprint_version}; checked against ${supportedVersion}.`
      : null;

  const profileCatalog = loadProfiles();
  const profiles = resolveProfiles(config.profiles, profileCatalog);
  if (!profiles.some(({ activation }) => activation.mode === "stack")) {
    const stackIds = [...profileCatalog.values()]
      .filter(({ activation }) => activation.mode === "stack")
      .map(({ id }) => id);
    throw new Error(
      `No stack profile selected; add one of: ${stackIds.join(", ")}. If the project uses none of these stacks, do not add a profile: see ${blueprintPage("agents/any-stack.md")}`,
    );
  }
  const waivers = withCurrentIds(config.waivers ?? [], profileCatalog);
  const decisions = withCurrentIds(config.decisions ?? [], profileCatalog);
  const decidedIds = decisions.map(({ id }) => id);
  const exceptionIds = [
    ...waivers.map(({ id }) => id),
    // A project can keep one banned package, and have a date to leave another one.
    ...new Set(decidedIds.filter((id) => id !== BANNED)),
  ];
  if (
    new Set(decidedIds).size !== decidedIds.length ||
    new Set(exceptionIds).size !== exceptionIds.length
  ) {
    throw new Error(
      "Invalid consumer config: waiver IDs must be unique, and a requirement cannot have both a waiver and a decision",
    );
  }
  checkNamedPackages(decisions, "decision");
  checkNamedPackages(waivers, "waiver");
  // A Cargo.toml says nothing about a project that did not select a Rust profile.
  const usesRust = profiles.some(({ id }) => id === "rust");
  const cargoRoot = usesRust
    ? workspaceRootOf(projectRoot, declaresCargoWorkspace)
    : null;
  const usesPython = profiles.some(({ id }) => id === "python");
  const uvRoot = usesPython
    ? workspaceRootOf(projectRoot, declaresUvWorkspace)
    : null;
  const packageRoot = workspaceRootOf(projectRoot, declaresPackageWorkspace);
  const roots = [
    ...new Set([projectRoot, packageRoot, cargoRoot, uvRoot]),
  ].filter(Boolean);
  stayInside([...roots, repositoryRoot].filter(Boolean));
  const packageJson = readJson(resolve(projectRoot, "package.json"));
  const projectFiles = walkProjectFiles(projectRoot);
  const cargoProject = usesRust
    ? readCargoProject(projectRoot, cargoRoot, projectFiles)
    : null;
  const goProject = profiles.some(({ id }) => id === "go")
    ? readGoProject(projectRoot, Boolean(repositoryRoot))
    : null;
  const pythonProject = usesPython
    ? readPythonProject(projectRoot, uvRoot, projectFiles)
    : null;
  assertReadableMembers(projectRoot, [
    cargoProject && readToml(resolve(projectRoot, "Cargo.toml")).workspace,
    pythonProject &&
      readToml(resolve(projectRoot, "pyproject.toml")).tool?.uv?.workspace,
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const excepted = new Set(
    [...decisions, ...waivers.filter(({ expires }) => expires >= today)].map(
      ({ id }) => id,
    ),
  );
  const findings = inspectProject({
    roots,
    packageRoot,
    repositoryRoot,
    projectFiles,
    packageJson,
    cargoProject,
    goProject,
    pythonProject,
    profiles,
    waivers,
    decisions,
    excepted,
  });
  // With an exception for each requirement, an empty folder, or the wrong one, would pass.
  if (
    !findings.some(
      ({ id, status }) =>
        status === "fail" || (status === "pass" && id !== BANNED),
    )
  ) {
    throw new Error(
      `Nothing in ${projectRoot} proves any requirement. Is it the folder of the project?`,
    );
  }
  const checks = options.run
    ? runChecks(roots, profiles, packageJson?.scripts ?? {}, {
        cargoProject,
        goProject,
        pythonProject,
        excepted,
      })
    : null;
  const report = reportFor(
    projectRoot,
    configPath,
    config,
    profiles,
    findings,
    checks,
    versionNotice,
  );
  console.log(
    options.format === "json"
      ? JSON.stringify(report, null, 2)
      : markdown(report),
  );
  if (report.status === "fail") process.exitCode = 1;
} catch (error) {
  console.error(`Conformance check could not run: ${harmless(error.message)}`);
  process.exitCode = 2;
}
