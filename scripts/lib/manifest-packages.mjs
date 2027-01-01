// The packages of stack.yaml: the name of each one, its registry, and the version that was tested. Every script that needs a package of
// stack.yaml asks here, so all of them see the same ones.

/** Every object of the file, with its path. */
export function* entriesOf(node, path = "") {
  if (!node || typeof node !== "object") return;
  if (!Array.isArray(node)) yield [path, node];
  for (const [key, child] of Object.entries(node))
    yield* entriesOf(child, path ? `${path}.${key}` : key);
}

/** The registry of an entry. The names of two registries are not the same package. The scanners of `security` come from none of them. */
export const registryOf = (path) =>
  path.match(/^(?:rust|go|python|security)(?=\.)/)?.[0] ?? "npm";

// The options that a command of stack.yaml can have, and the ones that take the next word.
const OPTIONS = new Set([
  "-D",
  "--dev",
  "--frozen-lockfile",
  "--global",
  "--locked",
  "--no-default-features",
  "--no-interactive",
  "--save-exact",
]);
const OPTIONS_WITH_A_VALUE = new Set([
  "--base",
  "--features",
  "--preset",
  "--template",
]);
// A field of package.json, and a name that the reader fills in.
const OTHER_WORDS = /^(?:packageManager:|<[\w-]+>(?:@<[\w-]+>)?)$/;

/** The packages of a command, and the words that are neither a package nor one of the words above. Only a space is between two words. */
function readCommand(command) {
  const words = command.split(" ").filter(Boolean);
  const packages = [];
  const unread = [];
  for (let index = 0; index < words.length; index++) {
    const text = words[index];
    if (OPTIONS.has(text) || OTHER_WORDS.test(text)) continue;
    if (OPTIONS_WITH_A_VALUE.has(text)) {
      const value = words[++index] ?? "";
      if (!/^\w[\w+,/:-]*$/.test(value)) unread.push(`${text} ${value}`.trim());
      continue;
    }
    const [, name, version, range] =
      text.match(
        /^((?:@[\w.-]+\/)?\w[\w./-]*)(?:\[[\w,-]+\])?(?:@([^\s@]+)|([!=<>~].*))?$/,
      ) ?? [];
    // A version, or a tag, that lost its package, and one in a name, such as `a/b/v3.10.0`. A module such as github.com/go-gl/glfw/v3.3/glfw
    // would need an exception here.
    if (
      !name ||
      /^v?\d+(?:$|[._-])|\d\.(?:\d|x)|^(?:latest|next)$/i.test(name)
    ) {
      unread.push(text);
      continue;
    }
    // "create vite@9" is the package create-vite.
    const start = words[index - 1] === "create" ? "create-" : "";
    packages.push({ text, name: `${start}${name}`, spec: version ?? range });
  }
  // An option alone, or a space, tells nobody what to install.
  if (packages.length === 0 && unread.length === 0) unread.push(command);
  return { packages, unread };
}

/** The packages of a command: `vite@^8.3.7`, `axum@0.8`, `github.com/a/b/v2@v2.41.0`, `sqlalchemy[asyncio]>=2.1.9,<3`. */
export const packagesIn = (command = "") => readCommand(command).packages;

// Packages that have the version of another one in every release, so an entry only needs one version for them. Look at the registry before
// you add one: the API and the CLI of Tauri, for example, do not.
const SAME_RELEASE = {
  react: ["react-dom"],
  lexical: ["@lexical/react"],
  storybook: ["@storybook/addon-a11y", "@storybook/react-vite"],
  tailwindcss: ["@tailwindcss/vite"],
};

/**
 * The tested packages of an entry. `current` is of the first package of the command, and `resolvers_current` is of the one with
 * "resolvers" in its name. No name means that the entry has no such package.
 */
export function testedOf(path, entry) {
  // `tooling` is also the name of a group of entries.
  const packages = ["install", "plugins", "tooling"]
    .filter((key) => typeof entry[key] === "string")
    .flatMap((key) => packagesIn(entry[key]));
  const started = packagesIn(entry.init).find(({ spec }) => spec);
  const first =
    (packagesIn(entry.install)[0] ?? started)?.name ??
    entry.tool ??
    entry.default ??
    // "rust.toolchain" is Rust.
    path
      .replace(/\.toolchain$/, "")
      .split(".")
      .at(-1);
  const nameOf = ({ name }) => `-${name.replace(/[@/]+/g, "-")}-`;
  const withName = (label) =>
    (
      packages.find(({ name }) => name.split("/").at(-1) === label) ??
      packages.find((one) => nameOf(one).endsWith(`-${label}-`)) ??
      packages.find((one) => nameOf(one).includes(`-${label}-`))
    )?.name;
  const tested = Object.keys(entry)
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
          ? (packagesIn(entry[start])[0]?.name ??
            packagesIn(entry[`${start}_install`])[0]?.name ??
            withName(label))
          : first;
        return { key, label, name, version, range };
      });
    });
  return tested.flatMap((one) => [
    one,
    ...(SAME_RELEASE[one.name] ?? []).map((name) => ({ ...one, name })),
  ]);
}

/** Each tested package of the file, with its registry, its name, its version, its range, and its place. */
export const testedPackages = (stack) =>
  [...entriesOf(stack)].flatMap(([path, entry]) =>
    testedOf(path, entry).map((tested) => ({
      ...tested,
      path,
      registry: registryOf(path),
    })),
  );

/** Each command of an entry, with its field. A note is a text, and can speak about another version. */
export const commandsOf = (entry) =>
  Object.entries(entry).filter(
    ([key, value]) => typeof value === "string" && !/(?:^|_)note$/.test(key),
  );

// The fields that hold a command, or the names of packages. Any other field is a text, where a word can be anything.
const COMMAND_FIELD =
  /^(?:(?:.+_)?install|add|add_dev|alternatives|dlx|exec|init|package_manifest|plugins|provision_.+|scaffold|tooling|types)$/;

export const isCommandField = (key) => COMMAND_FIELD.test(key);

/** The words of each command of an entry that nobody reads, with the field. A version can hide there, so none of them is right. */
export const unreadWordsOf = (entry) =>
  commandsOf(entry)
    .filter(([key]) => isCommandField(key))
    .flatMap(([key, value]) =>
      // Only this field has more than one command.
      (key === "alternatives" ? value.split(" | ") : [value]).flatMap(
        (command) => readCommand(command).unread.map((word) => ({ key, word })),
      ),
    );

const PINNED_IN_TEXT =
  /(?<![\w/@.-])(?:@[\w.-]+\/)?\w[\w./-]*(?:\[[\w,-]+\])?(?:@(?:[v^~=<>]*\d+(?:\.\w+)*(?:-\w[\w.]*\w)?|latest\b|next\b)|[!=<>~]=?\d+(?:\.\w+)*(?:,[!=<>~]=?\d+(?:\.\w+)*)*)/g;

/** The packages that a field names. In a text, any mark can be around each one, and only the ones with a version count. */
export const packagesOfField = (key, value) =>
  isCommandField(key)
    ? packagesIn(value)
    : (value.match(PINNED_IN_TEXT) ?? []).flatMap(packagesIn);

/** Each package that a command of the file names with a whole version, such as `ai@7.1.20` or `vite@^8.3.7`. */
export const pinnedPackages = (stack) =>
  [...entriesOf(stack)].flatMap(([path, entry]) =>
    commandsOf(entry).flatMap(([, command]) =>
      packagesIn(command).flatMap(({ name, spec }) => {
        const version = spec?.match(/^v?[\^~=]?(\d+\.\d+\.\d+)$/)?.[1];
        return version ? [{ name, version, registry: registryOf(path) }] : [];
      }),
    ),
  );
