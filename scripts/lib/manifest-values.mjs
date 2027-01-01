// Values of stack.yaml that must agree with each other. The schema says which fields exist and their form, and it comes first.
import {
  compareSemver,
  lowestVersion,
  parseSemver,
  satisfiesRange,
} from "./semver.mjs";
import {
  commandsOf,
  entriesOf,
  isCommandField,
  packagesIn,
  packagesOfField,
  registryOf,
  testedOf,
  unreadWordsOf,
} from "./manifest-packages.mjs";

const isBelow = (a, b) => compareSemver(a, b) < 0;
const isIn = (version, range) => satisfiesRange(parseSemver(version), range);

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

/** If something that a command accepts is above the limit of a range such as ">=2.3.0 <3.0.0". One exact version has no limit to compare. */
function isAbove(accepted, range) {
  if (accepted.startsWith("=")) return false;
  const [, sign, limit] = accepted.match(/(?:^| )(<=?)(\S+)/) ?? [];
  const last = parseSemver(range.split("<")[1]);
  if (!limit) return true;
  const order = compareSemver(parseSemver(limit), last);
  return sign === "<=" ? order >= 0 : order > 0;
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
function packageFailures(all) {
  const failures = [];
  const entries = [];
  for (const [path, entry] of all) {
    const unread = unreadWordsOf(entry);
    // Without one of its words, the rest of an entry can look wrong.
    if (unread.length === 0) entries.push([path, entry]);
    for (const { key, word } of unread)
      failures.push(
        `${path}.${key}: nobody reads ${JSON.stringify(word)} here. Write each package as its name, or with its version, without quotes. A new option enters scripts/lib/manifest-packages.mjs`,
      );
  }
  const known = new Map();
  const idOf = (path, name) => `${registryOf(path)} ${name}`;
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

  for (const [path, entry] of entries) {
    for (const [key, value] of commandsOf(entry)) {
      for (const { text, name, spec } of packagesOfField(key, value)) {
        const tested = known.get(idOf(path, name));
        if (!spec) continue;
        if (!tested) {
          // The program that starts a project is not a part of it, so it has no entry.
          if (isCommandField(key) && key !== "scaffold")
            failures.push(
              `${path}.${key}: the command has ${text}, and no entry has the tested version of ${name}. ${
                registryOf(path) === "npm"
                  ? 'Add a field that ends in "_current", which starts in the schema'
                  : "Give it an entry"
              }`,
            );
          continue;
        }
        const accepted = rangeOf(spec, registryOf(path));
        if (!accepted) {
          const form = formOf(registryOf(path), name, tested.version);
          failures.push(
            `${path}.${key}: ${text} has no version to compare with ${tested.version}. Use a form such as ${form}`,
          );
          continue;
        }
        // Go reads the major version in the path too, and the command fails when they are not the same one.
        const inPath =
          registryOf(path) === "go" && name.match(/\/v(\d+)(?:\/|$)/)?.[1];
        if (inPath && Number(inPath) !== lowestVersion(accepted).major)
          failures.push(
            `${path}.${key}: ${text} has v${inPath} in its path, and another major version`,
          );
        if (!isIn(tested.version, accepted))
          failures.push(
            `${path}.${key}: the command has ${text}, and ${tested.version} is the tested version`,
          );
        else if (tested.range && isAbove(accepted, tested.range))
          failures.push(
            `${path}.${key}: ${text} accepts a version above ${tested.range}`,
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
