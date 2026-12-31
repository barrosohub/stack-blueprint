import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import YAML from "yaml";
import {
  profileGraphFailures,
  requirementIdFailures,
} from "./lib/profile-graph.mjs";
import {
  goContractFailures,
  npmContractFailures,
  npmPackages,
  pythonContractFailures,
  rustContractFailures,
} from "./lib/backend-contract.mjs";
import { versionDrift, versionsOf } from "./lib/version-drift.mjs";
import { withVersionTables } from "./lib/version-tables.mjs";

function profile(id, parents = []) {
  return [`profiles/${id}.json`, { id, extends: parents }];
}

assert.deepEqual(
  profileGraphFailures([
    profile("core"),
    profile("browser-app", ["core"]),
    profile("pwa", ["browser-app"]),
  ]),
  [],
);

assert.match(
  profileGraphFailures([
    profile("core"),
    profile("electron-app", ["production-service"]),
    profile("production-service", ["electron-app"]),
  ]).join("\n"),
  /inheritance cycle electron-app -> production-service -> electron-app/,
);

assert.match(
  profileGraphFailures([profile("browser-app", ["core"])]).join("\n"),
  /unknown parent profile core/,
);

assert.match(
  profileGraphFailures([profile("core"), profile("core")]).join("\n"),
  /duplicate profile id core/,
);

function requirements(id, ...files) {
  return [`profiles/${id}.json`, { id, requirements: { files } }];
}

assert.deepEqual(
  requirementIdFailures([
    requirements("core"),
    requirements("frontend", { id: "frontend.x", former_ids: ["core.x"] }),
  ]),
  [],
);

assert.match(
  requirementIdFailures([
    requirements("core", { id: "core.x" }),
    requirements("frontend", { id: "frontend.x", former_ids: ["core.x"] }),
  ]).join("\n"),
  /requirement id core\.x is already used in profiles\/core\.json/,
);

const axum = {
  min: ">=0.8.0 <0.9.0",
  current: "0.8.9",
  pre_1_0: "Maintained by the tokio team.",
};
const usesAxum = {
  id: "rust-api.framework",
  ecosystem: "cargo",
  any_of: ["axum"],
};
const edition = {
  id: "rust.edition",
  file: "Cargo.toml",
  key: "package.edition",
  any_of: ["2024"],
};

function rustFailures({
  crate = axum,
  requirement = usesAxum,
  setting = edition,
} = {}) {
  return rustContractFailures(
    {
      rust: {
        toolchain: { min: ">=1.94.0 <2.0.0", edition: "2024" },
        crates: { axum: crate },
        tools: {},
      },
    },
    [
      [
        "profiles/rust.json",
        { requirements: { packages: [requirement], settings: [setting] } },
      ],
    ],
  ).join("\n");
}

assert.equal(rustFailures(), "");
assert.match(
  rustFailures({ crate: { ...axum, pre_1_0: undefined } }),
  /below 1\.0 and needs a reason/,
);
assert.match(
  rustFailures({ crate: { ...axum, min: ">=0.8.0 <1.0.0" } }),
  /must stay inside the 0\.8 minor/,
);
assert.match(
  rustFailures({ crate: { ...axum, current: "1.0.0" } }),
  /so pre_1_0 must go/,
);
assert.match(
  rustFailures({ requirement: { ...usesAxum, any_of: ["rocket"] } }),
  /names rocket, which stack\.yaml lacks/,
);
assert.match(
  rustFailures({ setting: { ...edition, any_of: ["2021"] } }),
  /expects 2021, but stack\.yaml says 2024/,
);

const huma = { min: ">=2.41.0 <3.0.0", current: "2.41.0" };
const goFailures = ({ module = huma, minimum = ">=1.26.12 <2.0.0" } = {}) =>
  goContractFailures(
    {
      go: {
        toolchain: { min: ">=1.26.12 <2.0.0" },
        modules: { huma: module },
        tools: {},
      },
    },
    [
      [
        "profiles/go.json",
        {
          requirements: {
            packages: [],
            settings: [
              {
                id: "go.toolchain",
                file: "go.mod",
                key: "go",
                min_version: minimum,
              },
            ],
          },
        },
      ],
    ],
  ).join("\n");

assert.equal(goFailures(), "");
assert.match(
  goFailures({ module: { min: ">=0.51.0 <0.52.0", current: "0.51.3" } }),
  /go\.modules\.huma is below 1\.0 and needs a reason/,
);
assert.match(
  goFailures({ minimum: ">=1.20.0 <2.0.0" }),
  /but stack\.yaml says >=1\.26\.12 <2\.0\.0/,
);

const python = { min: ">=3.11.0 <4.0.0" };
const pythonFailures = ({ fastapi = {}, minimum = python.min } = {}) =>
  pythonContractFailures(
    {
      python: {
        toolchain: python,
        packages: {
          fastapi: {
            min: ">=0.168.3 <0.169.0",
            current: "0.168.5",
            pre_1_0: "The reason.",
            ...fastapi,
          },
        },
        tools: {},
      },
    },
    [
      [
        "profiles/python.json",
        {
          requirements: {
            packages: [],
            settings: [
              {
                id: "python.toolchain",
                file: "pyproject.toml",
                key: "project.requires-python",
                min_version: minimum,
              },
            ],
          },
        },
      ],
    ],
  ).join("\n");

assert.equal(pythonFailures(), "");
assert.match(
  pythonFailures({ fastapi: { pre_1_0: undefined } }),
  /python\.packages\.fastapi is below 1\.0 and needs a reason/,
);
assert.match(
  pythonFailures({ minimum: ">=3.10.0 <4.0.0" }),
  /but stack\.yaml says >=3\.11\.0 <4\.0\.0/,
);

// The names in stack.yaml that are not a package, and an `install` with an option and a pin.
const npmStack = {
  design_system: {
    design_md: {
      min: ">=0.4.0 <0.6.0",
      current: "0.5.0",
      install: "@google/design.md@0.5.0",
    },
  },
  agents: {
    min: ">=7.1.20 <8.0.0",
    current: "7.1.20",
    install: "--save-exact ai@7.1.21 zod@^4.6.7",
  },
  zod: { min: ">=4.6.6 <5.0.0", current: "4.6.7", install: "zod" },
  icons: { current: "1.0.0", install: "without-minimum" },
  i18n: { min: "1.2.3", current: "1.2.3", install: "exact-version" },
  core: { min: ">=19.2.9 <20.0.0", current: "19.3.1", install: "react" },
  rust: {
    crates: {
      react: { current: "0.1.0", install: "react@0.1" },
      zod: { current: "0.1.0", install: "zod@=0.1.0" },
    },
  },
  security: { scanning: { tool: "semgrep", current: "1.190.0" } },
  targets: {
    electron: {
      forge_min: ">=8.0.0 <9.0.0",
      forge_current: "8.0.1",
      tooling: "@electron-forge/cli",
    },
    tauri: {
      min: ">=2.11.1 <3.0.0",
      current: "2.13.1",
      install: "@tauri-apps/cli",
      api: "@tauri-apps/api",
      api_min: ">=2.11.1 <3.0.0",
      api_current: "2.13.0",
    },
    cloudflare_workers_static_assets: {
      tooling: "wrangler",
      tooling_min: ">=4.59.1 <5.0.0",
      tooling_current: "4.173.1",
      vite_plugin: "@cloudflare/vite-plugin",
      vite_plugin_min: ">=1.6.0 <2.0.0",
      vite_plugin_current: "1.72.2",
    },
  },
  test: {
    component_platform: {
      storybook: { min: ">=11.0.0 <12.0.0", current: "11.0.5" },
    },
  },
};
const npmFailures = (name, range) =>
  npmContractFailures(npmPackages(npmStack), [
    [
      "profiles/any.json",
      {
        requirements: {
          packages: [{ id: "any.id", any_of: [name], min_version: range }],
        },
      },
    ],
  ]).join("\n");

for (const [name, range] of [
  ["@google/design.md", ">=0.4.0 <0.6.0"],
  ["exact-version", "1.2.3"],
  ["react", ">=19.2.9 <20.0.0"],
  ["react-dom", ">=19.2.9 <20.0.0"],
  ["ai", ">=7.1.20 <8.0.0"],
  ["zod", ">=4.6.6 <5.0.0"],
  ["wrangler", ">=4.59.1 <5.0.0"],
  ["@cloudflare/vite-plugin", ">=1.6.0 <2.0.0"],
  ["@electron-forge/cli", ">=8.0.0 <9.0.0"],
  ["@storybook/react-vite", ">=11.0.0 <12.0.0"],
  ["@tauri-apps/cli", ">=2.11.1 <3.0.0"],
  // It has no release for each one of the CLI, so it has its own version.
  ["@tauri-apps/api", ">=2.11.1 <3.0.0"],
]) {
  assert.equal(npmFailures(name, range), "", `${name} ${range}`);
}
for (const [name, range, expected] of [
  // The range of 4.8.1, while the guide installed 0.5.0.
  [
    "@google/design.md",
    "0.4.0",
    /expects 0\.4\.0, but stack\.yaml installs @google\/design\.md@0\.5\.0/,
  ],
  ["@google/design.md", ">=0.4.0 <0.5.0", /installs @google/],
  ["ai", ">=7.1.21 <8.0.0", /installs ai@7\.1\.20$/m],
  ["ai", ">=7.1.20 <7.1.21", /installs ai@7\.1\.21$/m],
  ["wrangler", "^4.0.0", /installs wrangler@4\.173\.1/],
  // What the page of versions said, while the profile refused it.
  ["wrangler", ">=4.0.0 <5.0.0", /but stack\.yaml says >=4\.59\.1 <5\.0\.0/],
  [
    "@cloudflare/vite-plugin",
    ">=1.0.0 <2.0.0",
    /but stack\.yaml says >=1\.6\.0 <2\.0\.0/,
  ],
  [
    "@electron-forge/cli",
    ">=8.0.1 <9.0.0",
    /but stack\.yaml says >=8\.0\.0 <9\.0\.0/,
  ],
  ["react", ">=19.0.0 <20.0.0", /but stack\.yaml says >=19\.2\.9 <20\.0\.0/],
  ["preact", ">=10.0.0 <11.0.0", /names preact, which stack\.yaml lacks/],
  // A scanner that does not come from npm.
  ["semgrep", ">=1.0.0 <2.0.0", /names semgrep, which stack\.yaml lacks/],
  // The page would say "any", while the profile refuses an older version.
  ["without-minimum", ">=1.0.0 <2.0.0", /but stack\.yaml says no minimum/],
]) {
  assert.match(npmFailures(name, range), expected, `${name} ${range}`);
}

const versions = {
  packages: new Map([
    ["vite", new Set(["8.4.2"])],
    ["pnpm", new Set(["12.29.0"])],
    ["axum", new Set(["0.8.9"])],
    ["go", new Set(["1.27.5"])],
    ["golang", new Set(["1.27.5"])],
    ["example.com/web/v2", new Set(["2.4.0"])],
    ["rust", new Set(["1.101.0"])],
    ["python", new Set(["3.14.11"])],
    ["ghcr.io/astral-sh/uv", new Set(["0.14.0"])],
  ]),
  python: new Map([
    ["fastapi", ["0.168.3", "0.168.5"]],
    ["ty", ["1.5.0", "1.5.0"]],
  ]),
  minimums: new Map([
    ["React", "19.2.9"],
    ["React Router", "8.0.0"],
    ["Rust", "1.94.0"],
  ]),
};

for (const text of [
  "pnpm add -D vite@8.4.2",
  "pnpm create vite@9.4.0 app",
  "React ≥19.2.9 and React Router ≥8",
  "Rust ≥1.94",
  "| Vite | ≥8.0 | 8.4.2 | `vite` |",
  "| Other | 2.0.0 | `pnpm add other` |",
  'axum = "0.8.9"\nchannel = "1.101.0"\nother = "1.2.3"',
  "go get example.com/web/v2@v2.4.0\ngo mod edit -go=1.27.5",
  "FROM golang:1.27.5-trixie AS build",
  "go 1.27.5\nrequire example.com/web/v2 v2.4.0",
  "FROM python:3.14.11-slim-trixie\nFROM ghcr.io/astral-sh/uv:0.14.0 AS uv",
  '"fastapi>=0.168.3,<0.169"\n"ty==1.5.0"\n"other>=1.2.3"',
  '"fastapi[standard]>=0.168,<0.169"',
]) {
  assert.deepEqual(versionDrift(text, versions), [], text);
}

for (const text of [
  "pnpm add -D vite@8.4.1",
  "React ≥19.2.8",
  // Half of the minimum accepts 19.2.8, which has a published vulnerability.
  "React ≥19",
  "React >= 19.2",
  "React Router ≥7",
  "Rust ≥1.85",
  "| Vite | ≥8.0 | 8.3.0 | `vite` |",
  'axum = "0.8.8"',
  'axum = { version = "0.8.8", features = ["ws"] }',
  'channel = "1.100.0"',
  "go get example.com/web/v2@v2.3.9",
  "go mod edit -go=1.26.0",
  "FROM golang:1.26.0-trixie AS build",
  "\texample.com/web/v2 v2.3.9",
  "FROM python:3.13.1-slim",
  "FROM ghcr.io/astral-sh/uv:0.13.7 AS uv",
  '"fastapi>=0.167.0,<0.168"',
  '"fastapi[standard]>=0.167"',
  '"ty==1.4.0"',
]) {
  assert.equal(versionDrift(text, versions).length, 1, text);
}

// The same reader for a stack.yaml that is invented: a page repeats the version of each package, also of one inside of another entry.
const invented = versionsOf({
  web: {
    tooling: { group: { current: "3.1.0", install: "grouped" } },
    form: {
      min: ">=4.0.0 <5.0.0",
      current: "4.6.7",
      resolvers_current: "7.0.13",
      install: "form @hooks/resolvers",
    },
    exact: { current: "7.1.20", install: "--save-exact exact@7.1.20" },
    pair: {
      current: "api 1.10.0; sdk-trace 3.2.0",
      install: "@pair/api@~1.10.0 @pair/sdk-trace@^3.2.0",
    },
    kit: {
      current: "4.24.1",
      init: "pnpm dlx kit@4.24.1 init",
      scaffold: "pnpm create kit@2.0.0 <project>",
    },
    host: {
      tooling: "deployer",
      tooling_current: "4.9.0",
      plugin: "@host/plugin",
      plugin_current: "1.7.2",
      plugin_install: "@host/plugin@^1.7.0",
    },
    storybook: { current: "11.0.5", install: "storybook" },
    lexical: { current: "0.54.0", install: "lexical" },
    tilde: { current: "1.10.2", install: "tilde@~1.10.0" },
    manager: { default: "managed", current: "12.29.0" },
    tailwindcss: { current: "4.3.5", install: "tailwindcss @tailwindcss/vite" },
  },
  security: {
    scanning: { default: "Other", tool: "semgrep", current: "1.190.0" },
  },
  rust: {
    toolchain: { current: "1.101.0" },
    crates: { axum: { current: "0.8.9", install: "axum@0.8" } },
  },
  go: { toolchain: { current: "1.27.5" }, modules: {} },
  python: {
    toolchain: { current: "3.14.11" },
    packages: {
      db: {
        min: ">=2.1.9 <3.0.0",
        current: "2.1.10",
        install: "db[async]>=2.1.9,<3",
      },
    },
    tools: {
      uv: {
        min: ">=0.14.0 <0.15.0",
        current: "0.14.0",
        install: "uv==0.14.0",
      },
    },
  },
});
const driftOf = (text) =>
  versionDrift(text, {
    packages: invented,
    python: new Map(),
    minimums: new Map([["Form", "4.0.0"]]),
  });
assert.deepEqual(
  Object.fromEntries(
    [...invented].map(([name, found]) => [name, [...found].join()]),
  ),
  {
    grouped: "3.1.0",
    form: "4.6.7",
    "@hooks/resolvers": "7.0.13",
    exact: "7.1.20",
    "@pair/api": "1.10.0",
    "@pair/sdk-trace": "3.2.0",
    kit: "4.24.1",
    "create-kit": "2.0.0",
    deployer: "4.9.0",
    "@host/plugin": "1.7.2,1.7.0",
    storybook: "11.0.5",
    "@storybook/addon-a11y": "11.0.5",
    "@storybook/react-vite": "11.0.5",
    lexical: "0.54.0",
    "@lexical/react": "0.54.0",
    tilde: "1.10.2,1.10.0",
    managed: "12.29.0",
    tailwindcss: "4.3.5",
    "@tailwindcss/vite": "4.3.5",
    rust: "1.101.0",
    axum: "0.8.9",
    go: "1.27.5",
    golang: "1.27.5",
    python: "3.14.11",
    db: "2.1.10",
    uv: "0.14.0",
    "ghcr.io/astral-sh/uv": "0.14.0",
    semgrep: "1.190.0",
    "semgrep/semgrep": "1.190.0",
  },
);
for (const text of [
  "pnpm add @hooks/resolvers@99.0.0",
  "pnpm add @pair/sdk-trace@^2.0.0",
  "pnpm add @pair/api@~1.9.0",
  "pnpm create kit@1.0.0 app",
  "| Go | 1.20.0 | `go version` |",
  "docker run --rm semgrep/semgrep:1.100.0@sha256:7addb2",
  "pnpm add -D @host/plugin@^1.6.0",
])
  assert.equal(driftOf(text).length, 1, text);
for (const text of [
  "pnpm add @hooks/resolvers@7.0.13",
  "pnpm add --save-exact exact@7.1.20",
  "pnpm add -D @host/plugin@1.7.2",
  "pnpm create form@1.0.0 app",
  // The first word of a command is not always the package.
  '| HTTP client | `uv add "db>=2.1.9,<3"` |',
  "| Module | 5.14.1 | `go get example.com/other/v5@v5.14.1` |",
  "pnpm add tilde@~1.10.0",
  // As the command has it.
  "pnpm add -D @host/plugin@^1.7.0",
])
  assert.deepEqual(driftOf(text), [], text);

// The tables of guides/package-versions.md, with the real sources, and one thing changed in each case.
const realStack = () => YAML.parse(readFileSync("stack.yaml", "utf8"));
const versionsPage = readFileSync("guides/package-versions.md", "utf8");
const rowsOnly = (headers, rows) =>
  rows.map((row) => row.join(" | ")).join("\n");
const tablesOf = (change = () => {}, page = versionsPage) => {
  const stack = realStack();
  change(stack);
  return withVersionTables(page, stack, rowsOnly);
};
const tables = tablesOf();
for (const row of [
  "Wrangler, for Cloudflare Workers | ≥4.59.1 | 4.173.1 | `wrangler`",
  "Cloudflare plugin for Vite | ≥1.6 | 1.72.2 | `@cloudflare/vite-plugin@^1.72.0`",
  "electron-updater, only with electron-builder | ≥6.3 | 6.8.11 | `electron-updater`",
  "ProseMirror | ≥1.42.3 | 1.44.1 | `prosemirror-view prosemirror-state prosemirror-model`",
  "Code editor | ≥6.0 | 6.44.3 | `@codemirror/view @codemirror/state @codemirror/commands @codemirror/language`",
  "DESIGN.md | ≥0.4 | 0.5.0 | `@google/design.md@0.5.0`",
  "Node.js | ≥22.22 | 26 LTS | ",
  // It does not take the minimum of ESLint, which is another package.
  "typescript-eslint | any | 8.75.0 | `typescript-eslint`",
  "Bun, as an alternative runtime | ≥1.4.4 | not tested | ",
  "TypeScript | ≥7.0 | 7.0.2 | `typescript`",
  "cmdk | any | 1.1.1 | `cmdk`",
]) {
  assert.ok(tables.includes(`\n${row}\n`), row);
}
assert.doesNotMatch(tables, /TanStack Store/, "under evaluation");
// The page on the disk has the same rows, also if the generator stops writing them.
const onDisk = versionsPage.replace(/ +/g, " ");
const generatedRows = tables
  .split("\n")
  .filter((line) => /^[^|]+ \| /.test(line));
assert.ok(generatedRows.length > 60, `only ${generatedRows.length} rows`);
for (const row of generatedRows) {
  assert.ok(onDisk.includes(`\n| ${row.trim()} |`), `not on the page: ${row}`);
}
assert.match(
  tablesOf((stack) => (stack.build.vite.min = ">=8.9.1 <9.0.0")),
  /\nVite \| ≥8\.9\.1 \|/,
);
assert.equal(
  tablesOf(undefined, tables),
  tables,
  "a second run changes nothing",
);
for (const [change, expected] of [
  [(stack) => delete stack.build.vite, /build\.vite is missing/],
  [(stack) => (stack.build.vite.min = "^8.3.7"), /build\.vite needs a range/],
  [(stack) => (stack.build.vite.min = "<9.0.0 >=8.3.7"), /needs a range/],
  [(stack) => (stack.build.vite.min = ">=8.3.7 <next"), /needs a range/],
  [
    (stack) => (stack.quality.oxlint.install = "oxlint"),
    /quality\.oxlint\.tsgolint_current has no package in its entry/,
  ],
  [
    (stack) => delete stack.targets.electron.updater_min,
    /targets\.electron\.updater_min is missing/,
  ],
  [
    (stack) => (stack.icons.other = { current: "1.0.0", install: "other" }),
    /icons\.other is in no table/,
  ],
]) {
  assert.throws(() => tablesOf(change), expected);
}
for (const [page, expected] of [
  [versionsPage.replace("versions:core", "versions:cores"), /Unknown table/],
  [versionsPage.replace("<!-- versions:core -->", ""), /each table once: core/],
  [
    `${versionsPage}\n<!-- versions:core -->\n<!-- /versions -->\n`,
    /once: core/,
  ],
]) {
  assert.throws(() => tablesOf(undefined, page), expected);
}

console.log(
  "Machine-contract graph tests OK: valid, cycle, parent, duplicate, requirement ids, versions of npm, Rust, Go, and Python, version drift.",
);
