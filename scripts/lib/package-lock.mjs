// The version of an npm package that is installed, read from the lockfile.
//
// `package.json` has a range, such as `^19.0.0`, and the lockfile has the version that everyone gets. The lockfile
// counts only when it still agrees with the range in `package.json`: after a change without an install, it describes
// another project. A lockfile that this module cannot read is never an error, only no evidence.
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import YAML from "yaml";

const sections = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

const declares = (manifest, name, specifier) =>
  sections.some((section) => manifest?.[section]?.[name] === specifier);

// The lockfile of pnpm can be large, and can have two documents. Only `importers` says what each project asked for, and
// only the part of this project is parsed, because a repository can have thousands.
function pnpmImporters(text, place) {
  const keys = [place, `'${place}'`, `"${place}"`].map((key) => `  ${key}:`);
  const blocks = [];
  let inImporters = false;
  let block = null;
  for (const line of text.split("\n")) {
    if (/^\S/.test(line)) {
      inImporters = line === "importers:";
      block = null;
    } else if (inImporters && /^ {2}\S/.test(line)) {
      block = keys.includes(line) ? [] : null;
      if (block) blocks.push(block);
    } else {
      block?.push(line);
    }
  }
  return blocks.map((lines) => YAML.parse(lines.join("\n")));
}

function readPnpm(text, place) {
  const importers = pnpmImporters(text, place || ".");
  return (name, specifier) => {
    for (const importer of importers) {
      for (const section of sections) {
        const entry = importer?.[section]?.[name];
        // `19.3.1(react@19.3.1)` has its peers, and an alias has its target: `typescript@7.1.2`.
        if (entry?.specifier === specifier) {
          return entry.version.split("(")[0].split("@").at(-1);
        }
      }
    }
    return null;
  };
}

function readNpm(text, place) {
  const { packages } = JSON.parse(text);
  return (name, specifier) => {
    if (!declares(packages?.[place], name, specifier)) return null;
    // Node.js looks in the folder of the project first, and then in each one above it.
    const folders = place.split("/").filter(Boolean);
    for (let depth = folders.length; depth >= 0; depth -= 1) {
      const path = [...folders.slice(0, depth), "node_modules", name].join("/");
      if (packages[path]) return packages[path].version;
    }
    return null;
  };
}

// Yarn 1 has its own format, and newer versions use YAML, but both put the version under a line with every range.
function readYarn(text) {
  const versions = new Map();
  let ranges = [];
  // A line with more than 1,024 characters of ranges starts with `? `, and has its `:` in the next line.
  for (const line of text.replace(/^\? (.+)\n:$/gm, "$1:").split("\n")) {
    if (/^[^\s#].*:$/.test(line)) {
      ranges = line.slice(0, -1).replaceAll('"', "").split(/,\s*/);
      continue;
    }
    const version = line.match(/^ {2}version:? "?([^\s"]+)"?$/)?.[1];
    if (version) for (const range of ranges) versions.set(range, version);
  }
  return (name, specifier) =>
    versions.get(`${name}@${specifier}`) ??
    versions.get(`${name}@npm:${specifier}`);
}

function readBun(text, place) {
  // JSON with a comma after the last item.
  const { workspaces, packages } = JSON.parse(
    text.replace(/,(\s*[}\]])/g, "$1"),
  );
  const workspace = workspaces?.[place];
  return (name, specifier) => {
    if (!declares(workspace, name, specifier)) return null;
    const [entry] =
      packages[`${workspace.name}/${name}`] ?? packages[name] ?? [];
    return entry?.replace(/^.+@/, "");
  };
}

const readers = {
  "pnpm-lock.yaml": readPnpm,
  "package-lock.json": readNpm,
  "npm-shrinkwrap.json": readNpm,
  "yarn.lock": readYarn,
  "bun.lock": readBun,
  // Binary. It is here because a second lockfile next to it proves nothing.
  "bun.lockb": () => null,
};

// A link can point outside the project, or to a device that never ends.
const MAX_BYTES = 50_000_000;
const isReadable = (path) => {
  const file = lstatSync(path);
  return file.isFile() && file.size <= MAX_BYTES;
};

function readLockfile(roots) {
  const found = roots.flatMap((root) =>
    Object.keys(readers)
      .filter((name) => existsSync(resolve(root, name)))
      .map((name) => ({ root, name })),
  );
  // With two lockfiles, nothing says which one the install reads. npm ignores one that is left in a workspace member.
  if (found.length !== 1) return null;
  const [{ root, name }] = found;
  const path = resolve(root, name);
  if (!isReadable(path)) return null;
  const text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  // A merge that nobody finished has the versions of both sides.
  if (/^<{7} /m.test(text)) return null;
  const place = relative(root, roots[0]).split(sep).join("/");
  return readers[name](text, place);
}

/** `roots` has the project first, and then the workspaces around it. The file is read at the first question. */
export function installedVersionReader(roots) {
  let find;
  return (name, specifier) => {
    try {
      find ??= readLockfile(roots) ?? (() => null);
      const version = find(name, specifier);
      return typeof version === "string" && /^\d+\.\d+\.\d+/.test(version)
        ? version
        : null;
    } catch {
      find = () => null;
      return null;
    }
  };
}
