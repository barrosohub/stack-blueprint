// The npm packages that a project, its workspace, and the members of this workspace ask for.
import { dirname, resolve } from "node:path";
import YAML from "yaml";
import { globMatcher } from "./glob.mjs";
import { readEvidence, readJson, readText } from "./project-files.mjs";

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

/** `catalog:` and `catalog:name` point to a list in the root: of pnpm, of Yarn, or of Bun. The first root wins. */
export function catalogReader(roots) {
  let places;
  return (name, specifier) => {
    places ??= roots.flatMap((root) => {
      const manifest = readJson(resolve(root, "package.json"));
      return [
        readYaml(resolve(root, "pnpm-workspace.yaml")),
        readYaml(resolve(root, ".yarnrc.yml")),
        manifest,
        manifest?.workspaces,
      ];
    });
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
  return file ? [file[1].replace(/%2f/i, "/"), file[2]] : [name, specifier];
}

/** "react" => its version or range, and a question to the lockfile. */
export function declaredPackages(manifest, fromCatalog, readInstalled) {
  const found = new Map();
  for (const section of sections) {
    const packages = manifest?.[section];
    if (!packages || typeof packages !== "object") continue;
    for (const [name, value] of Object.entries(packages)) {
      if (typeof value !== "string") continue;
      // Longer than any address, and an expression can take minutes on it.
      const specifier = value.slice(0, 1_000);
      const [target, version] = targetOf(
        name,
        specifier.startsWith("catalog:")
          ? fromCatalog(name, specifier)
          : specifier,
      );
      found.set(target, {
        version,
        sections: [...(found.get(target)?.sections ?? []), section],
        installed: () => readInstalled(name, specifier),
      });
    }
  }
  return found;
}

/** Another member only adds a warning, so one that is broken, as in a test of the project, does not stop the check. */
export function readMember(path) {
  try {
    return JSON.parse(readEvidence(path) ?? "{}");
  } catch {
    return {};
  }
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
        globMatcher(name.replace(/^!/, "")).test(folder),
    );
  return (
    projectFiles
      .filter((path) => path.endsWith("/package.json"))
      .map((path) => dirname(path))
      // pnpm leaves these out too.
      .filter((folder) => !/(?:^|\/)tests?(?:\/|$)/.test(folder))
      .filter((folder) => matches(folder, false) && !matches(folder, true))
  );
}
