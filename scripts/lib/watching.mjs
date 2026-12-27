// The technologies in `watching` of stack.yaml: known, and not recommended.

/** The packages of one registry, with the tool that each one belongs to. */
export function watchedPackages({ tools }, registry) {
  return Object.entries(tools).flatMap(([id, tool]) =>
    (tool.packages[registry] ?? []).map((name) => ({ id, tool, name })),
  );
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const INSTALL =
  /\b(?:cargo add|go get|npm (?:i|install)|npx|pip install|pnpm (?:add|dlx)|uv add)\b.*/gi;

/**
 * Where a watched package comes back as a recommendation. A template or a profile has no reason
 * to name one. `prose` can, so only its install commands count.
 */
export function recommendedPackages({ tools }, texts, prose = []) {
  const places = [
    ...texts,
    ...prose.map(([place, text]) => [
      place,
      (text.match(INSTALL) ?? []).join("\n"),
    ]),
  ];
  return Object.values(tools).flatMap(({ name, packages }) => {
    const names = Object.values(packages).flat().map(escaped).join("|");
    // Also `surrealdb-core`, which belongs to the same project.
    const word = new RegExp(`(?<![\\w-])(?:${names})`, "i");
    return places
      .filter(([, text]) => word.test(text))
      .map(([place]) => `${place} names ${name}, which is only watched`);
  });
}

// A patch does not remove a blocker, and a line for each one would hide the rest.
const line = (version) => version.split(".").slice(0, 2).join(".");

// The text of a registry goes to an issue, so it must not become a link or a mention.
const quoted = (text) =>
  text
    ? `\`${String(text)
        .replaceAll(/[`\s]+/g, " ")
        .slice(0, 60)}\``
    : "missing";

/** What changed in a source since somebody last read it. `now` is what the registry says. */
export function changes(source, now) {
  if (now.missing) return ["it is not there any more"];
  if (!now.version) return ["the answer has no version, so look at it"];
  const found = [];
  if (line(now.version) !== line(source.version)) {
    found.push(
      `version ${quoted(source.version)} is now ${quoted(now.version)}`,
    );
  }
  for (const [key, label] of [
    ["license", "license"],
    ["python", "Python"],
  ]) {
    if (source[key] && now[key] !== source[key]) {
      found.push(`${label} ${quoted(source[key])} is now ${quoted(now[key])}`);
    }
  }
  if (source.license_file && now.license_file !== source.license_file) {
    found.push("the text of the license changed");
  }
  return found;
}
