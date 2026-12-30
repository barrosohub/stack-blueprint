// The npm packages that a project, its workspace, and the members of this workspace ask for.
import { dirname, resolve } from "node:path";
import YAML from "yaml";
import { globToRegExp } from "./glob.mjs";
import { readJson, readText } from "./project-files.mjs";

function readYaml(path) {
  const text = readText(path);
  try {
    return text === null ? null : YAML.parse(text);
  } catch (error) {
    throw new Error(`Invalid YAML in ${path}: ${error.message.split("\n")[0]}`);
  }
}

const sections = [
  "peerDependencies",
  "optionalDependencies",
  "devDependencies",
  "dependencies",
];

/** `catalog:` and `catalog:name` point to a list in the root: of pnpm, of Yarn, or of Bun. */
export function catalogReader(root) {
  let places;
  return (name, specifier) => {
    places ??= [
      readYaml(resolve(root, "pnpm-workspace.yaml")),
      readYaml(resolve(root, ".yarnrc.yml")),
      readJson(resolve(root, "package.json")),
      readJson(resolve(root, "package.json"))?.workspaces,
    ];
    const catalog = specifier.slice("catalog:".length).trim() || "default";
    for (const place of places) {
      const version =
        place?.catalogs?.[catalog]?.[name] ??
        (catalog === "default" ? place?.catalog?.[name] : undefined);
      if (typeof version === "string") return version;
    }
    return specifier;
  };
}

// The package that is really installed, so an alias counts as its target: `npm:react@19` or the file of a registry.
function targetOf(name, specifier) {
  const alias = specifier.match(/^npm:(@?[^@]+)(?:@(.*))?$/);
  if (alias) return [alias[1], alias[2] ?? ""];
  const file = specifier.match(
    /^https?:\/\/[^/]+\/(?:.*?\/)??((?:@[^/]+\/)?[^/]+)\/-\/[^/]+?-(\d+\.\d+\.\d+[^/]*?)\.tgz(?:[?#].*)?$/,
  );
  return file ? [decodeURIComponent(file[1]), file[2]] : [name, specifier];
}

/** "react" => its version or range, and a question to the lockfile. */
export function declaredPackages(manifest, fromCatalog, readInstalled) {
  const found = new Map();
  for (const section of sections) {
    const packages = manifest?.[section];
    if (!packages || typeof packages !== "object") continue;
    for (const [name, specifier] of Object.entries(packages)) {
      if (typeof specifier !== "string") continue;
      const [target, version] = targetOf(
        name,
        specifier.startsWith("catalog:")
          ? fromCatalog(name, specifier)
          : specifier,
      );
      found.set(target, {
        version,
        installed: () => readInstalled(name, specifier),
      });
    }
  }
  return found;
}

/** The folders of the other packages, when the project is the root of a workspace. */
export function memberFolders(projectRoot, manifest, projectFiles) {
  const patterns =
    readYaml(resolve(projectRoot, "pnpm-workspace.yaml"))?.packages ??
    manifest?.workspaces?.packages ??
    manifest?.workspaces;
  if (!Array.isArray(patterns)) return [];
  const names = patterns
    .filter((pattern) => typeof pattern === "string")
    .map((pattern) => pattern.replace(/^(!?)(?:\.\/)?(.*?)\/?$/, "$1$2"));
  const matches = (folder, excluded) =>
    names.some(
      (name) =>
        name.startsWith("!") === excluded &&
        globToRegExp(name.replace(/^!/, "")).test(folder),
    );
  return projectFiles
    .filter((path) => path.endsWith("/package.json"))
    .map((path) => dirname(path))
    .filter((folder) => matches(folder, false) && !matches(folder, true));
}
