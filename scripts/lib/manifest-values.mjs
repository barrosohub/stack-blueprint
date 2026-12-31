// Values of stack.yaml that must agree with each other. The schema says which fields exist and their form, and it comes first.
import {
  compareSemver,
  lowestVersion,
  parseSemver,
  satisfiesRange,
} from "./semver.mjs";

/** Every object of the file, with its path. */
function* entriesOf(node, path = "") {
  if (!node || typeof node !== "object") return;
  if (!Array.isArray(node)) yield [path, node];
  for (const [key, child] of Object.entries(node))
    yield* entriesOf(child, path ? `${path}.${key}` : key);
}

const isBelow = (a, b) => compareSemver(a, b) < 0;
const isIn = (version, range) => satisfiesRange(parseSemver(version), range);
const registryOf = (path) => path.match(/^(?:rust|go|python)(?=\.)/)?.[0];

/** The minimums of an entry, with the fields that have the same start: `min` with `current`, and `tooling_min` with `tooling_current`. */
const minimumsOf = (entry) =>
  Object.keys(entry)
    .filter((key) => /(?:^|_)min$/.test(key))
    .map((key) => ({
      key,
      range: entry[key],
      currentKey: key.replace(/min$/, "current"),
      reasonKey: key.replace(/min$/, "lowered"),
    }));

/** The packages of a command: `vite@^8.3.7`, `axum@0.8`, `github.com/a/b/v2@v2.41.0`, `sqlalchemy[asyncio]>=2.1.9,<3`. */
function packagesIn(command = "") {
  const words = command.split(/\s+/);
  return words.flatMap((text, index) => {
    const [, name, version, range] =
      text.match(
        /^(@?\w[\w./-]*)(?:\[[^\]]*\])?(?:@([^\s@]+)|([!=<>~].*))?$/,
      ) ?? [];
    if (!name) return [];
    // "create vite@9" is the package create-vite.
    const start = words[index - 1] === "create" ? "create-" : "";
    return [{ text, name: `${start}${name}`, spec: version ?? range }];
  });
}

/** What a command accepts, as a range. A tag such as `latest` can be any version, so it has none, and `==26.*` is not read. */
function rangeOf(spec, registry) {
  const clauses = spec.split(",");
  if (clauses.every((one) => /^(?:[<>]=?|==)\d+(?:\.\d+){0,2}$/.test(one)))
    return clauses.join(" ");
  const [, sign, version] =
    spec.match(/^v?([\^~=]?)(\d+(?:\.\d+){0,2})$/) ?? [];
  if (!version) return null;
  // Cargo reads a version without a sign as a caret.
  const isCaret = sign === "^" || (sign === "" && registry === "rust");
  const parts = version.split(".").map(Number);
  const last = parts.length - 1;
  if (last === 2 && !isCaret && sign !== "~") return `=${version}`;
  // The number that cannot grow: with a caret, the first one that is not zero, and with `~`, the second one.
  const firstSet = parts.findIndex((part) => part > 0);
  const held = isCaret && firstSet >= 0 ? firstSet : Math.min(last, 1);
  const next = [...parts.slice(0, held), parts[held] + 1];
  return `>=${version} <${next.join(".")}`;
}

/** How the command of a registry names a package with its tested version. */
function formOf(registry, name, version) {
  if (registry === "go") return `${name}@v${version}`;
  if (registry !== "python") return `${name}@^${version}`;
  const { major, minor } = parseSemver(version);
  return `${name}>=${version},<${major === 0 ? `0.${minor + 1}` : major + 1}`;
}

/**
 * The tested packages of an entry. `current` is of the first package of the command, and `resolvers_current` is of the one with
 * "resolvers" in its name. No name means that the entry has no such package.
 */
function testedOf(path, entry) {
  // `tooling` is also the name of a group of entries.
  const packages = ["install", "plugins", "tooling"]
    .filter((key) => typeof entry[key] === "string")
    .flatMap((key) => packagesIn(entry[key]));
  const started = packagesIn(entry.init).find(({ spec }) => spec);
  const first =
    (packagesIn(entry.install)[0] ?? started)?.name ??
    entry.tool ??
    entry.default ??
    path.split(".").at(-1);
  const nameOf = ({ name }) => `-${name.replace(/[@/]+/g, "-")}-`;
  const withName = (label) =>
    (
      packages.find((one) => nameOf(one).endsWith(`-${label}-`)) ??
      packages.find((one) => nameOf(one).includes(`-${label}-`))
    )?.name;
  return Object.keys(entry)
    .filter((key) => /(?:^|_)current$/.test(key))
    .flatMap((key) => {
      const start = key.replace(/_?current$/, "");
      const range = entry[key.replace(/current$/, "min")];
      // Two packages in one value: "api 1.10.0; sdk-trace 3.2.0".
      return entry[key].split("; ").map((value) => {
        const [version, label = start.replaceAll("_", "-")] = value
          .split(" ")
          .reverse();
        const name = label
          ? (entry[start] ??
            packagesIn(entry[`${start}_install`])[0]?.name ??
            withName(label))
          : first;
        return { key, label, name, version, range };
      });
    });
}

function rangeFailures(path, entry) {
  return minimumsOf(entry).flatMap(({ key, range, currentKey }) => {
    if (!isBelow(lowestVersion(range), parseSemver(range.split("<")[1])))
      return [`${path}.${key}: nothing is in ${range}`];
    const current = entry[currentKey];
    return current && !isIn(current, range)
      ? [`${path}.${currentKey}: ${current} is not in ${range}`]
      : [];
  });
}

/** A note such as "1.54.1 fixes RUSTSEC-2026-0384" is why the minimum is there, so the minimum has that version. */
function noteFailures(path, entry) {
  const minimums = minimumsOf(entry).map((one) => ({
    ...one,
    lowest: lowestVersion(one.range),
  }));
  const others = packagesIn(entry.install)
    .slice(1)
    .map(({ name }) => name);
  const notes = Object.keys(entry)
    .filter((key) => /(?:^|_)note$/.test(key))
    .map((key) => entry[key])
    .join("\n");
  return [
    ...notes.matchAll(
      /(?:(\S+) )?((\d+\.\d+\.\d+) (?:fixes|excludes) (?:GHSA|CVE|RUSTSEC|PYSEC|GO)-[\w-]+)/g,
    ),
  ].flatMap(([, before, text, fixed]) => {
    if (others.includes(before)) return [];
    const version = parseSemver(fixed);
    // The note is about a minimum of its major version, or one whose range still has the version without the correction.
    const minimumsOfIt = minimums.filter(
      ({ range, lowest }) =>
        lowest.major === version.major || isIn(fixed, range),
    );
    const below = minimumsOfIt.filter(({ lowest }) => isBelow(lowest, version));
    // Two packages can have the same major version. The note is about one of them.
    if (below.length < minimumsOfIt.length) return [];
    return below.map(
      ({ key, range }) =>
        `${path}.${key}: the note says "${text}", and the range is ${range}`,
    );
  });
}

/** The same package of the same registry has one version and one range, and every command that names it installs that version. */
function packageFailures(entries) {
  const failures = [];
  const known = new Map();
  const idOf = (path, name) => `${registryOf(path) ?? "npm"} ${name}`;
  for (const [path, entry] of entries)
    for (const { key, label, name, version, range } of testedOf(path, entry)) {
      if (!name) {
        failures.push(
          `${path}.${key}: no package of this entry has the name "${label}"`,
        );
        continue;
      }
      const first = known.get(idOf(path, name));
      if (!first || (range && !first.range))
        known.set(idOf(path, name), {
          version,
          range,
          path,
          ...first,
          ...(range && { range }),
        });
      for (const [field, here, there] of [
        [key, version, first?.version],
        [key.replace(/current$/, "min"), range, first?.range],
      ])
        if (here && there && here !== there)
          failures.push(
            `${path}.${field}: ${name} has ${here} here, and ${there} in ${first.path}`,
          );
    }

  for (const [path, entry] of entries)
    for (const [key, value] of Object.entries(entry)) {
      if (typeof value !== "string" || /(?:^|_)note$/.test(key)) continue;
      for (const { text, name, spec } of packagesIn(value)) {
        const tested = known.get(idOf(path, name));
        if (!spec || !tested) continue;
        const accepted = rangeOf(spec, registryOf(path));
        if (!accepted) {
          const form = formOf(registryOf(path), name, tested.version);
          failures.push(
            `${path}.${key}: ${text} has no version to compare with ${tested.version}. Use a form such as ${form}`,
          );
          continue;
        }
        if (!isIn(tested.version, accepted))
          failures.push(
            `${path}.${key}: the command has ${text}, and ${tested.version} is the tested version`,
          );
        // A part of a version, such as `axum@0.8`, leaves the lowest one to the lock file.
        const isPart = /^[v^~]?\d+(?:\.\d+)?$/.test(spec);
        if (
          !isPart &&
          tested.range &&
          isBelow(lowestVersion(accepted), lowestVersion(tested.range))
        )
          failures.push(
            `${path}.${key}: ${text} accepts a version below ${tested.range}`,
          );
      }
    }
  return failures;
}

/** A crate, and a package of Python, has the name of its entry, so a typing mistake does not install another one. Both read "_" as "-". */
function entryNameFailures(path, { install }) {
  const entry = path.match(/^(?:rust|python)\.\w+\.([^.]+)$/)?.[1];
  const [first] = packagesIn(install);
  const same = (name) => name.replaceAll("_", "-");
  return entry && first && same(first.name) !== same(entry)
    ? [
        `${path}.install: the command installs ${first.name}, and the entry is ${entry}`,
      ]
    : [];
}

/** What is wrong with the values of a stack.yaml that its schema accepts, with the path of each one. */
export function valueFailures(stack) {
  const entries = [...entriesOf(stack)];
  return [
    ...entries.flatMap(([path, entry]) => [
      ...rangeFailures(path, entry),
      ...noteFailures(path, entry),
      ...entryNameFailures(path, entry),
    ]),
    ...packageFailures(entries),
  ];
}

/**
 * The minimums that are lower than in a release, or that are gone. The checker reads some of them, so a lower one accepts a project that
 * it refused before. The entry can say why in `lowered`, with the version of that release. So the reason can stay, and it does not excuse
 * the next one.
 */
export function loweredMinimums(stack, released) {
  const now = new Map(entriesOf(stack));
  const last = released.blueprint_version;
  return [...entriesOf(released)].flatMap(([path, before]) => {
    const entry = now.get(path);
    if (!entry) return [];
    return minimumsOf(before)
      .filter(
        ({ key, range, reasonKey }) =>
          !(
            entry[key] &&
            !isBelow(lowestVersion(entry[key]), lowestVersion(range))
          ) && !entry[reasonKey]?.startsWith(`after ${last}: `),
      )
      .map(
        ({ key, range, reasonKey }) =>
          `${path}.${key}: it is ${range} in v${last}, and ${entry[key] ?? "none"} here. Say why in "${reasonKey}": "after ${last}: <reason>"`,
      );
  });
}
