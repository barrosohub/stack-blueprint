// Finds versions in the documentation that disagree with stack.yaml.
import { pinnedPackages, testedPackages } from "./manifest-packages.mjs";

// Names used in prose, such as "Vite ≥8.3.7", and their stack.yaml path.
const proseNames = {
  TypeScript: "core.typescript",
  React: "core.react",
  "React Router": "core.routing.react_router",
  Vite: "build.vite",
  Vitest: "test.vitest",
  pnpm: "tooling.pnpm",
  Playwright: "test.playwright",
  MSW: "test.network_mocking.msw",
  Storybook: "test.component_platform.storybook",
  Prisma: "data_access.prisma",
  "TanStack Query": "state.tanstack_query",
  "Tailwind CSS": "styling.tailwind",
  Motion: "styling.motion",
  Electron: "targets.electron",
  Rust: "rust.toolchain",
  axum: "rust.crates.axum",
  tokio: "rust.crates.tokio",
  sqlx: "rust.crates.sqlx",
  jiff: "rust.crates.jiff",
  Go: "go.toolchain",
  Python: "python.toolchain",
  FastAPI: "python.packages.fastapi",
};

// The images of Docker have other names.
const IMAGES = {
  go: "golang",
  uv: "ghcr.io/astral-sh/uv",
  semgrep: "semgrep/semgrep",
};

/** The versions that a page can give to each package. */
export function versionsOf(stack) {
  const packages = new Map();
  for (const { name, version } of [
    ...testedPackages(stack),
    // A page can repeat a version as the command has it, such as `^1.72.0`.
    ...pinnedPackages(stack),
  ])
    for (const one of [name, IMAGES[name]].filter(Boolean))
      packages.set(one, (packages.get(one) ?? new Set()).add(version));
  return packages;
}

export function documentedVersions(stack) {
  // A Python project names the lowest version that it accepts: "fastapi>=0.168.3,<0.169".
  const python = new Map(
    Object.entries({
      ...stack.python.packages,
      ...stack.python.tools,
      uv_build: stack.python.tools.uv,
    }).map(([name, { min, current }]) => [
      name,
      [min.match(/^>=(\S+)/)[1], current],
    ]),
  );

  const minimums = new Map();
  for (const [name, path] of Object.entries(proseNames)) {
    const spec = path.split(".").reduce((node, key) => node[key], stack);
    minimums.set(name, spec.min.match(/^>=(\d+\.\d+\.\d+)/)[1]);
  }
  return { packages: versionsOf(stack), python, minimums };
}

export function versionDrift(content, { packages, python, minimums }) {
  const drift = [];

  for (const [, create = "", named, version] of content.matchAll(
    // `pnpm create vite@x` installs create-vite, not vite.
    /(?<![\w/@.-])(create )?(@?[a-z][\w.-]*(?:\/[\w.-]+)*)@[v^~]?(\d+\.\d+\.\d+)\b/g,
  )) {
    const name = `${create.trim() && "create-"}${named}`;
    const allowed = packages.get(name);
    if (allowed && !allowed.has(version)) {
      drift.push(
        `${name}@${version} disagrees with stack.yaml (${[...allowed].join(", ")})`,
      );
    }
  }

  // Cargo.toml lines such as `axum = "0.8.9"` or `jiff = { version = "1.1.1" }`.
  for (const [, name, version] of content.matchAll(
    /^([a-z][\w-]*) = (?:\{ version = )?"(\d+\.\d+\.\d+)"/gm,
  )) {
    const allowed = packages.get(name === "channel" ? "rust" : name);
    if (allowed && !allowed.has(version)) {
      drift.push(
        `${name} = "${version}" disagrees with stack.yaml (${[...allowed].join(", ")})`,
      );
    }
  }

  // "go 1.27.5" and "require example.com/a v1.2.3" in go.mod, "go mod edit -go=1.27.5",
  // and the images "golang:1.27.5-trixie", "semgrep/semgrep:1.190.0", and "ghcr.io/astral-sh/uv:0.14.0".
  for (const [, name, version] of content.matchAll(
    /(?:^|[\s-])(go|golang|python|[a-z][\w.-]*\/[\w./-]+)(?: v?|=|:)(\d+\.\d+\.\d+)\b/gm,
  )) {
    const allowed = packages.get(name);
    if (allowed && !allowed.has(version)) {
      drift.push(
        `${name} ${version} disagrees with stack.yaml (${[...allowed].join(", ")})`,
      );
    }
  }

  for (const [, name, version] of content.matchAll(
    /(?<![\w.-])([a-z][\w-]*)(?:\[[\w,]+\])?(?:>=|==)(\d+(?:\.\d+)+)/g,
  )) {
    const allowed = python.get(name);
    if (
      allowed &&
      !allowed.some(
        (known) => known === version || known.startsWith(`${version}.`),
      )
    ) {
      drift.push(
        `${name} ${version} disagrees with stack.yaml (${allowed.join(", ")})`,
      );
    }
  }

  // Table rows such as "| Vite | ≥8.0 | 8.4.2 | `vite` |".
  for (const [row] of content.matchAll(/^\|.*\|$/gm)) {
    const found = row.match(/(?<![\w.@^~-])\d+\.\d+\.\d+(?![\w.-])/g);
    if (!found) continue;
    for (const [, name] of row.matchAll(
      /`(?!pnpm |go (?:get|install|mod|run) |uv (?:add|pip|python|run|tool) )(@?[a-z][\w./-]*)(?: [^`]*)?`/g,
    )) {
      const allowed = packages.get(name);
      if (allowed && !found.some((version) => allowed.has(version))) {
        drift.push(
          `table row for ${name} shows ${found.join(", ")}, not ${[...allowed].join(", ")} from stack.yaml`,
        );
      }
    }
  }

  const names = [...minimums.keys()].sort((a, b) => b.length - a.length);
  for (const [, name, version] of content.matchAll(
    new RegExp(
      `(?<![\\w-])(?<!\\b(?:require|need)s? )(${names.join("|")})\\s*(?:≥|>=)\\s*(\\d+(?:\\.\\d+)*)`,
      "g",
    ),
  )) {
    const minimum = minimums.get(name);
    // "≥5" is enough for 5.0.0, and not for 5.0.5: the difference can be a published vulnerability.
    if (minimum.replace(/(\.0)+$/, "") !== version.replace(/(\.0)+$/, "")) {
      drift.push(`${name} ≥${version} disagrees with stack.yaml (≥${minimum})`);
    }
  }

  return drift;
}

/**
 * The lines that repeat the version of a package, for a page that leads to `guides/package-versions.md` instead.
 * `tables` is the text of that page, which has the name and the versions of each package.
 */
export function repeatedVersions(content, tables) {
  const majors = new Map(
    [...tables.matchAll(/^\| ([^|]+?) +\| ≥(\d+)[^|]*\| (\d+)/gm)].map(
      ([, name, minimum, tested]) => [name, [Number(minimum), Number(tested)]],
    ),
  );
  const names = [...majors.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const number = "\\d+(?:\\.\\w+)*";
  const named = new RegExp(
    `(?<![\\w-])(${names.join("|")})([\\s|(]+)(≥|>=)?\\s*v?(${number})(?: \\((≥|>=)?\\s*(${number}))?`,
    "g",
  );
  // Node.js has more than one major version that is supported.
  const isBetween = (one, [minimum, tested]) => one >= minimum && one <= tested;
  const isOld = ([, name, between, sign, first, secondSign, second = ""]) =>
    [sign, secondSign].some(Boolean) ||
    [first, second].some((one) => one.includes(".")) ||
    (!between.includes("|") && !isBetween(first, majors.get(name)));
  return content.split("\n").flatMap((line) => {
    const text = line.replace(/[*`]/g, "");
    const found =
      text.match(/[\w/-]+@[\^~]?\d+(?:\.\w+)*/)?.[0] ??
      [...text.matchAll(named)].find(isOld)?.[0];
    return found
      ? `"${found.trim()}" can get old here: name only the major version, and link guides/package-versions.md`
      : [];
  });
}
