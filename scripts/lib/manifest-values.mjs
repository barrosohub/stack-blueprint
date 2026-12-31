// Values of stack.yaml that must agree with each other. Each rule looks at every entry of the file, so a new entry has it too.
import { compareSemver, parseSemver, satisfiesRange } from "./semver.mjs";

const RANGE = /^>=(\d+\.\d+\.\d+) <(\d+\.\d+\.\d+)$/;
// The names that an entry with a version can have. A typing mistake would be a new name, and nothing would read it.
const FIELDS = new Set(
  `add add_dev alternative alternatives binary bundler canonical choose_existing_when choose_new_when commit css_minifier current
   default disable_scripts dlx edition engine eslint_js_current evaluated exec export file forge_current forge_min
   foundation init install install_plugins lowered min mode model_current name naming node_requires note
   package_manifest performance_policy plugin_react_current plugins policy pre_1_0 priority provider provision_bundled_corepack provision_without_corepack react_hooks_current react_refresh_current
   required_checks resolvers_current role scaffold scope source spec_version ssr_policy state_current status terminal tool
   tooling tooling_current tooling_min transformer tsgolint_current type types typescript_eslint_current updater updater_current updater_install updater_min
   updater_note use variants verify vite_plugin vite_plugin_current vite_plugin_install vite_plugin_min`.split(
    /\s+/,
  ),
);

/** Every object of the file, with its path. */
function* entriesOf(node, path = "") {
  if (!node || typeof node !== "object") return;
  if (!Array.isArray(node)) yield [path, node];
  for (const [key, child] of Object.entries(node))
    yield* entriesOf(child, path ? `${path}.${key}` : key);
}

/** The minimums of an entry with what belongs to each one: `min` with `current`, and `tooling_min` with `tooling_current`. */
const minimumsOf = (entry) =>
  Object.keys(entry)
    .filter((key) => /(?:^|_)min$/.test(key))
    .map((key) => {
      const of = (field) => entry[key.replace(/min$/, field)];
      return {
        key,
        range: String(entry[key]),
        current: of("current"),
        install: of("install"),
      };
    });

const lowestOf = (range) => parseSemver(range.match(RANGE)[1]);

function isRange(range) {
  const [, lowest, limit] = range.match(RANGE) ?? [];
  return (
    lowest !== undefined &&
    compareSemver(parseSemver(lowest), parseSemver(limit)) < 0
  );
}

/** The version that a command installs of its first package, when it names a whole one: `github.com/a/b/v2@v2.41.0`, `vite@^8.3.7`. */
const installedBy = (install) =>
  String(install ?? "")
    .split(" ")[0]
    .match(/.@v?[\^~]?(\d+\.\d+\.\d+)$/)?.[1];

function rangeFailures(path, entry) {
  return minimumsOf(entry).flatMap(({ key, range, current, install }) => {
    const place = key === "min" ? path : `${path}.${key}`;
    if (!isRange(range)) {
      return [`${place}: "${range}" is not a range, such as ">=1.2.0 <2.0.0"`];
    }
    const pinned = installedBy(install);
    return [
      ...(current && !satisfiesRange(parseSemver(current), range)
        ? [`${place}: ${current} is not in ${range}`]
        : []),
      ...(pinned && !satisfiesRange(parseSemver(pinned), range)
        ? [`${place}: the command installs ${pinned}, which is not in ${range}`]
        : []),
    ];
  });
}

/** A note such as "1.54.1 fixes RUSTSEC-2026-0384" is why the minimum is there, so the minimum has that version. */
function noteFailures(path, entry) {
  const lowest = minimumsOf(entry)
    .filter(({ range }) => isRange(range))
    .map(({ range }) => ({ range, version: lowestOf(range) }));
  const notes = Object.keys(entry)
    .filter((key) => key.endsWith("note"))
    .map((key) => entry[key])
    .join("\n");
  return [...notes.matchAll(/(\d+\.\d+\.\d+) (?:fixes|excludes)\b/g)].flatMap(
    ([text, corrected]) => {
      const version = parseSemver(corrected);
      // An entry with two packages has two minimums, and a note about each one.
      const same = lowest.filter((one) => one.version.major === version.major);
      return same
        .filter((one) => compareSemver(one.version, version) < 0)
        .map(
          (one) =>
            `${path}: the note says "${text}", and the minimum is ${one.range.match(RANGE)[1]}`,
        );
    },
  );
}

/** The packages that an entry is about, with the version of each one. */
function* packagesOf(path, entry) {
  if (entry.tooling_current)
    yield [entry.tooling, entry.tooling_current, entry.tooling_min];
  if (!entry.current) return;
  // The entries of pnpm have no command that installs it. They say its name in another way. A toolchain is of its language.
  const last = path.split(".").at(-1);
  const name = entry.install
    ? entry.install.split(" ")[0].replace(/(.)@v?[\^~]?\d.*$/, "$1")
    : (entry.default ?? (last === "toolchain" ? path : last));
  yield [name, entry.current, entry.min];
}

/** The same package has one version and one range in the whole file, also inside of a command such as `corepack use pnpm@12.29.0`. */
function repeatFailures(entries) {
  const known = new Map();
  const failures = [];
  const compare = (name, value, what, path) => {
    const first = known.get(`${name} ${what}`);
    if (!first) known.set(`${name} ${what}`, { value, path });
    else if (first.value !== value)
      failures.push(
        `${path}: ${name} has the ${what} ${value}, and ${first.path} has ${first.value}`,
      );
  };
  for (const [path, entry] of entries)
    for (const [name, version, range] of packagesOf(path, entry)) {
      compare(name, version, "version", path);
      if (range) compare(name, range, "range", path);
    }
  for (const [path, entry] of entries)
    for (const [key, value] of Object.entries(entry)) {
      if (typeof value !== "string" || /note$|install$/.test(key)) continue;
      for (const [, name, version] of value.matchAll(
        // "create vite@9" is the package create-vite.
        /(?<!create )(?<![\w./-])(@?[\w./-]+)@(\d+\.\d+\.\d+)(?![\w.-])/g,
      ))
        if (known.has(`${name} version`))
          compare(name, version, "version", `${path}.${key}`);
    }
  return failures;
}

function shapeFailures(path, entry) {
  const unknown =
    entry.install || entry.min || entry.current || entry.evaluated
      ? Object.keys(entry).filter(
          (key) => !FIELDS.has(key) && typeof entry[key] !== "object",
        )
      : [];
  return [
    ...unknown.map((key) => `${path}: unknown field "${key}"`),
    ...Object.entries(entry)
      .filter(([, value]) => typeof value === "number" && value < 0)
      .map(([key, value]) => `${path}.${key}: ${value} cannot be`),
  ];
}

/** What is wrong with the values of stack.yaml, with the path of each one. */
export function valueFailures(stack) {
  const entries = [...entriesOf(stack)];
  return [
    ...entries.flatMap(([path, entry]) => [
      ...shapeFailures(path, entry),
      ...rangeFailures(path, entry),
      ...noteFailures(path, entry),
    ]),
    ...repeatFailures(entries),
  ];
}

/**
 * The minimums that went down since a release. The checker reads some of them, so a lower one accepts a project that it refused before.
 * An entry can say why in `lowered`. A reason that explains nothing must go, or it would also excuse the next one.
 */
export function loweredMinimums(stack, released) {
  const before = new Map(entriesOf(released));
  return [...entriesOf(stack)].flatMap(([path, entry]) => {
    const lower = minimumsOf(entry).filter(({ key, range }) => {
      const old = before.get(path)?.[key];
      return (
        old &&
        isRange(range) &&
        isRange(old) &&
        compareSemver(lowestOf(range), lowestOf(old)) < 0
      );
    });
    if (entry.lowered) {
      return lower.length > 0
        ? []
        : [
            `${path}: nothing is lower than in the last release. Take "lowered" out.`,
          ];
    }
    return lower.map(
      ({ key, range }) =>
        `${path}.${key}: the last release has ${before.get(path)[key].match(RANGE)[1]}, and now it is ${range.match(RANGE)[1]}. Say why in "lowered".`,
    );
  });
}

/** The entries that explain a lower minimum. A release has none, because the next one compares with it. */
export const loweredEntries = (stack) =>
  [...entriesOf(stack)]
    .filter(([, entry]) => entry.lowered)
    .map(([path]) => path);
