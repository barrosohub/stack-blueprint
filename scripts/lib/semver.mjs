// Reads and compares versions. One place, so stack.yaml and the projects of other people are read in the same way.

export function parseSemver(value) {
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

export function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === null) return 1;
  if (b.prerelease === null) return -1;
  return a.prerelease < b.prerelease ? -1 : 1;
}

// The lowest version that a range allows: `>=8.1 <9` => 8.1, and `<9` allows any old version.
export function lowestVersion(range) {
  const limits = range
    .replace(/([<>=~^])\s+/g, "$1")
    .split(/[\s,]+/)
    .filter(Boolean);
  return parseSemver(limits.find((limit) => !limit.startsWith("<")) ?? "0.0.0");
}

export function satisfiesRange(parsedVersion, range) {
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
