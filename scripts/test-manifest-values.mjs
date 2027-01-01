// Changes one value at a time, and asks for the rule that must refuse it. Each wrong value has a neighbour that is right.
// The packages are invented, so an ordinary update of stack.yaml never changes this file.
import {
  deepStrictEqual as equal,
  match,
  ok,
  rejects,
} from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import YAML from "yaml";
import { root, withNewestRelease } from "./lib/example-project.mjs";
import { loweredMinimums, valueFailures } from "./lib/manifest-values.mjs";
import { withRepositoryCopy } from "./lib/repository-copy.mjs";
import "./lib/use-own-git.mjs";

const read = () =>
  YAML.parse(`
blueprint_version: 1.4.0
web:
  tooling:
    loose: { current: 3.1.0, install: loose }
  alpha: { min: ">=2.3.0 <3.0.0", current: 2.4.1, install: "alpha @alpha/types" }
  caret: { min: ">=2.3.0 <3.0.0", current: 2.4.1, install: caret@^2.4.0 }
  exact: { min: ">=2.3.0 <3.0.0", current: 2.4.1, react_current: 1.0.0, install: "--save-exact exact@2.4.1 @exact/react@1.0.0" }
  pair: { current: "api 1.10.0; sdk-trace 3.2.0", install: "@pair/api@~1.10.0 @pair/sdk-trace@^3.2.0" }
  plugin: { current: 1.0.5, resolvers_current: 7.0.1, install: "plugin @form/resolvers" }
  kit: { current: 4.2.0, init: pnpm dlx started@4.2.0 init, alternatives: pnpm dlx started@4.2.0 init --base other }
  safe: { min: ">=6.2.1 <7.0.0", current: 6.5.0, install: safe, note: "6.2.1 fixes GHSA-aaaa-bbbb-cccc, in the reader." }
  shared: { current: 5.0.0, install: shared }
  storybook: { min: ">=11.0.0 <12.0.0", current: 11.0.5, install: "storybook @storybook/react-vite @storybook/addon-a11y" }
  scan: { default: Other, alternative: scanner, tool: scanner, current: 1.9.0, run: scanner@1.9.0 }
host:
  one:
    { tooling: deployer, tooling_min: ">=4.5.1 <5.0.0", tooling_current: 4.9.0, plugin: "@host/plugin", plugin_min: ">=1.6.0 <2.0.0",
      plugin_current: 1.7.2, plugin_install: "@host/plugin@^1.7.0", note: "Deployer 4.5.1 fixes CVE-2026-1, and the plugin 1.6.0 fixes CVE-2026-2." }
  two: { tooling: deployer, tooling_current: 4.9.0 }
rust:
  crates:
    zero: { min: ">=0.8.0 <0.9.0", current: 0.8.9, install: zero@0.8 }
    one: { min: ">=1.5.0 <2.0.0", current: 1.7.0, install: one@1 --features json, note: 1.5.0 excludes RUSTSEC-2026-1. }
    pinned: { min: ">=0.5.0 <0.6.0", current: 0.5.0, install: pinned@=0.5.0 }
    shared: { min: ">=1.0.0 <2.0.0", current: 1.30.0, install: shared@1 }
go:
  modules:
    api: { min: ">=2.3.0 <3.0.0", current: 2.4.1, install: example.com/a/api/v2@v2.4.1 }
python:
  packages:
    web: { min: ">=0.16.3 <0.17.0", current: 0.16.4, install: "web[async]>=0.16.3,<0.17" }
    tool: { min: ">=1.5.0 <2.0.0", current: 1.5.0, install: tool==1.5.0 }
`);

/** The invented file, or the one that is given, with other values by their path. */
function changed(values, stack = read()) {
  for (const [path, value] of Object.entries(values)) {
    const keys = path.split(".");
    const last = keys.pop();
    const place = keys.reduce((node, key) => node[key], stack);
    if (value === undefined) delete place[last];
    else place[last] = value;
  }
  return stack;
}

equal(valueFailures(read()), []);

const unread = (path, word) =>
  `${path}: nobody reads ${JSON.stringify(word)} here. Write each package as its name, or with its version, without quotes. A new option enters scripts/lib/manifest-packages.mjs`;
const untested = (path, name, version) =>
  `${path}: the command has ${name}@${version}, and no entry has the tested version of ${name}. Add a field that ends in "_current", which starts in the schema`;
const tested = (command, version) =>
  `the command has ${command}, and ${version} is the tested version`;
for (const [values, ...messages] of [
  // The tested version is inside of its range, and the range has something inside.
  [
    { "web.alpha.current": "3.0.0" },
    "web.alpha.current: 3.0.0 is not in >=2.3.0 <3.0.0",
  ],
  [
    { "web.alpha.min": ">=2.4.2 <3.0.0" },
    "web.alpha.current: 2.4.1 is not in >=2.4.2 <3.0.0",
  ],
  [
    { "host.one.plugin_current": "1.5.9" },
    "host.one.plugin_current: 1.5.9 is not in >=1.6.0 <2.0.0",
    `host.one.plugin_install: ${tested("@host/plugin@^1.7.0", "1.5.9")}`,
  ],
  [
    { "web.alpha.min": ">=3.0.0 <2.0.0" },
    "web.alpha.min: nothing is in >=3.0.0 <2.0.0",
  ],
  // The minimum has the correction that its note names, also when it goes down by a major version.
  [
    { "web.safe.min": ">=6.2.0 <7.0.0" },
    'web.safe.min: the note says "6.2.1 fixes GHSA-aaaa-bbbb-cccc", and the range is >=6.2.0 <7.0.0',
  ],
  [
    { "web.safe.min": ">=5.0.0 <7.0.0" },
    'web.safe.min: the note says "6.2.1 fixes GHSA-aaaa-bbbb-cccc", and the range is >=5.0.0 <7.0.0',
  ],
  [
    { "rust.crates.one.min": ">=1.4.9 <2.0.0" },
    'rust.crates.one.min: the note says "1.5.0 excludes RUSTSEC-2026-1", and the range is >=1.4.9 <2.0.0',
  ],
  [
    { "host.one.tooling_min": ">=4.5.0 <5.0.0" },
    'host.one.tooling_min: the note says "4.5.1 fixes CVE-2026-1", and the range is >=4.5.0 <5.0.0',
  ],
  [
    {
      "host.one.note": "Nothing.",
      "host.one.plugin_note": "1.6.1 fixes CVE-2026-2.",
    },
    'host.one.plugin_min: the note says "1.6.1 fixes CVE-2026-2", and the range is >=1.6.0 <2.0.0',
  ],
  // Each form of a command installs the tested version, and nothing below the minimum.
  ...[
    ["web.caret.install", "caret@^3.0.0", "2.4.1"],
    ["web.caret.install", "caret@^2.5.0", "2.4.1"],
    ["web.caret.install", "caret@3", "2.4.1"],
    ["web.exact.install", "exact@2.4.2", "2.4.1"],
    ["web.pair.install", "@pair/api@~1.9.0", "1.10.0"],
    ["web.pair.install", "@pair/sdk-trace@^2.0.0", "3.2.0"],
    ["web.plugin.install", "@form/resolvers@^6.0.0", "7.0.1"],
    ["web.kit.init", "started@3", "4.2.0"],
    ["web.kit.alternatives", "started@4.1.0", "4.2.0"],
    ["rust.crates.zero.install", "zero@0.7", "0.8.9"],
    ["rust.crates.one.install", "one@2", "1.7.0"],
    ["rust.crates.pinned.install", "pinned@=0.5.1", "0.5.0"],
    ["go.modules.api.install", "example.com/a/api/v2@v2.4.0", "2.4.1"],
    ["python.packages.web.install", "web[async]>=0.17.0,<0.18", "0.16.4"],
    ["python.packages.tool.install", "tool==1.6.0", "1.5.0"],
  ].map(([path, command, version]) => [
    { [path]: commandWith(path, command) },
    `${path}: ${tested(command, version)}`,
  ]),
  [
    { "web.caret.install": "caret@^2.2.0" },
    "web.caret.install: caret@^2.2.0 accepts a version below >=2.3.0 <3.0.0",
  ],
  [
    { "python.packages.web.install": "web>=0.10.0,<0.17" },
    "python.packages.web.install: web>=0.10.0,<0.17 accepts a version below >=0.16.3 <0.17.0",
  ],
  [
    { "python.packages.web.install": "web<0.17.0,>=0.10" },
    "python.packages.web.install: web<0.17.0,>=0.10 accepts a version below >=0.16.3 <0.17.0",
  ],
  // Nothing above the range either: this one can install the next major version.
  ...[
    ["web.caret.install", "caret@>=2.4.0", ">=2.3.0 <3.0.0"],
    ["web.caret.install", "caret@>=2.4.0,<4", ">=2.3.0 <3.0.0"],
    ["web.caret.install", "caret@>=2.4.0,<=3.0.0", ">=2.3.0 <3.0.0"],
    ["rust.crates.zero.install", "zero@0", ">=0.8.0 <0.9.0"],
    ["python.packages.web.install", "web[async]>=0.16.3", ">=0.16.3 <0.17.0"],
  ].map(([path, command, range]) => [
    { [path]: commandWith(path, command) },
    `${path}: ${command} accepts a version above ${range}`,
  ]),
  // A form that says no version, or that this check does not read.
  [
    { "web.caret.install": "caret@latest" },
    "web.caret.install: caret@latest has no version to compare with 2.4.1. Use a form such as caret@^2.4.1",
  ],
  [
    { "python.packages.web.install": "web==0.16.*" },
    "python.packages.web.install: web==0.16.* has no version to compare with 0.16.4. Use a form such as web>=0.16.4,<0.17",
  ],
  [
    { "python.packages.web.install": "web!=0.16.0,>=0.10.0,<0.11" },
    "python.packages.web.install: web!=0.16.0,>=0.10.0,<0.11 has no version to compare with 0.16.4. Use a form such as web>=0.16.4,<0.17",
  ],
  [
    { "python.packages.tool.install": "tool==1.5.*" },
    "python.packages.tool.install: tool==1.5.* has no version to compare with 1.5.0. Use a form such as tool>=1.5.0,<2",
  ],
  [
    { "go.modules.api.install": "example.com/a/api/v2@latest" },
    "go.modules.api.install: example.com/a/api/v2@latest has no version to compare with 2.4.1. Use a form such as example.com/a/api/v2@v2.4.1",
  ],
  // The upper limit of a range counts too, and so does a range without one.
  [
    { "python.packages.web.install": "web>=0.16.3,<0.16.4" },
    `python.packages.web.install: ${tested("web>=0.16.3,<0.16.4", "0.16.4")}`,
  ],
  [
    { "python.packages.web.install": "web>=0.10" },
    "python.packages.web.install: web>=0.10 accepts a version above >=0.16.3 <0.17.0",
    "python.packages.web.install: web>=0.10 accepts a version below >=0.16.3 <0.17.0",
  ],
  // A companion that always has the version of the main package, in each form.
  ...["9", "^9.0.0", "10.0"].map((version) => [
    {
      "web.storybook.install": `storybook @storybook/react-vite@${version}`,
    },
    `web.storybook.install: ${tested(`@storybook/react-vite@${version}`, "11.0.5")}`,
    ...(version === "^9.0.0"
      ? [
          "web.storybook.install: @storybook/react-vite@^9.0.0 accepts a version below >=11.0.0 <12.0.0",
        ]
      : []),
  ]),
  [
    {
      "web.storybook.install": "storybook @storybook/addon-a11y@latest",
    },
    "web.storybook.install: @storybook/addon-a11y@latest has no version to compare with 11.0.5. Use a form such as @storybook/addon-a11y@^11.0.5",
  ],
  [
    { "web.storybook.addon_a11y_current": "11.0.4" },
    "web.storybook.addon_a11y_current: @storybook/addon-a11y has 11.0.4 here, and 11.0.5 in web.storybook",
  ],
  [
    { "web.scan.run": "scanner@1.8.0" },
    `web.scan.run: ${tested("scanner@1.8.0", "1.9.0")}`,
  ],
  // A word that is no package and no known option would leave the command without a check, so it is refused. An outside review found the
  // quotes, and the other forms came from the same question: what else disappears?
  ...[
    "'example.com/a/api/v2@v2.3.9'",
    '"example.com/a/api/v2@v2.3.9"',
    "\u2018example.com/a/api/v2@v2.3.9\u2019",
    "`example.com/a/api/v2@v2.3.9`",
    "https://example.com/a/api/v2@v2.3.9",
    "(example.com/a/api/v2@v2.3.9)",
    "{example.com/a/api/v2}@v2.3.9",
    "example.com/a/api/v2@@v2.3.9",
    "example.com/a/api/v2\\@v2.3.9",
    "example.com/a/api/v2\u200b@v2.3.9",
    "example.com/a/api/v2:v2.3.9",
    "example.com/a/api/v2#v2.3.9",
    "--package=example.com/a/api/v2@v2.3.9",
    "$MODULE",
  ].map((word) => [
    { "go.modules.api.install": word },
    unread("go.modules.api.install", word),
  ]),
  ...[
    // The word that is wrong comes after one that is right, before it, or far from its name.
    [
      "example.com/a/api/v2@v2.4.1 'example.com/b@v1.0.0'",
      "'example.com/b@v1.0.0'",
    ],
    ["-u example.com/a/api/v2@v2.4.1", "-u"],
    ["example.com/a/api/v2 @v2.3.9", "@v2.3.9"],
    ["example.com/a/api/v2 v2.3.9", "v2.3.9"],
    ["example.com/a/api/v2 2.3", "2.3"],
    // An option with a value takes one word, and that word is not a package with a version.
    ["example.com/a/api/v2@v2.4.1 --features", "--features"],
    ["example.com/a/api/v2@v2.4.1 --features b@v1.0.0", "--features b@v1.0.0"],
    // A review found these: a version that looks like a name.
    ["example.com/a/api/v2 v2.3.9-rc.1", "v2.3.9-rc.1"],
    ["example.com/a/api/v2 V2.3.9", "V2.3.9"],
    ["example.com/a/api/v2 V2", "V2"],
    ["example.com/a/api/v2 2.x", "2.x"],
    ["example.com/a/api/v2 version-2.3.9", "version-2.3.9"],
    ["example.com/a/api/v2/v2.3.9", "example.com/a/api/v2/v2.3.9"],
    ["example.com/a/api/v2-v2.3.9", "example.com/a/api/v2-v2.3.9"],
    ["api-2.3.9.tgz", "api-2.3.9.tgz"],
    ["example.com/a/api/v2 2-3-9", "2-3-9"],
    ["example.com/a/api/v2 v2-rc1", "v2-rc1"],
    ["example.com/a/api/v2 latest", "latest"],
    // It also hides as the value of an option, and a command without a package says nothing.
    ["example.com/a/api/v2 --features v2.3.9", "--features v2.3.9"],
    [" ", " "],
    ["--dev", "--dev"],
    // A line break or a bar would also break the table of the guide.
    ["example.com/a/api/v2@v2.4.1\n", "example.com/a/api/v2@v2.4.1\n"],
    ["example.com/a/api/v2@v2.4.1 | other", "|"],
    ["example.com/a/api/v2['b']@v2.4.1", "example.com/a/api/v2['b']@v2.4.1"],
  ].map(([command, word]) => [
    { "go.modules.api.install": command },
    unread("go.modules.api.install", word),
  ]),
  // Every field with a command, and not only the one that somebody tried.
  ...[
    ...["add", "add_dev", "alternatives", "dlx", "exec", "init"],
    ...["package_manifest", "plugins", "provision_here", "scaffold"],
    ...["theme_install", "types"],
  ].map((key) => [
    { [`web.kit.${key}`]: "pnpm dlx 'started@4.2.0' init" },
    unread(`web.kit.${key}`, "'started@4.2.0'"),
  ]),
  [
    { "host.two.tooling": "'deployer'" },
    unread("host.two.tooling", "'deployer'"),
  ],
  // A version of a package that no entry tested.
  [
    { "web.alpha.install": "alpha @alpha/types@^1.0.0" },
    untested("web.alpha.install", "@alpha/types", "^1.0.0"),
  ],
  ...["theme_install", "plugins", "alternatives", "types"].map((key) => [
    { [`web.kit.${key}`]: "other@1.0.0" },
    untested(`web.kit.${key}`, "other", "1.0.0"),
  ]),
  [
    { "rust.crates.zero.install": "zero@0.8 h2@0.4" },
    "rust.crates.zero.install: the command has h2@0.4, and no entry has the tested version of h2. Give it an entry",
  ],
  // The version in `tooling` is the one of `tooling_current`. Before, the text of the field was the name, and nothing compared them.
  [
    {
      "host.two": { tooling: "sender@1.0.0", tooling_current: "68.6.0" },
    },
    `host.two.tooling: ${tested("sender@1.0.0", "68.6.0")}`,
  ],
  [
    {
      "host.two": { tooling: "sender@latest", tooling_current: "68.6.0" },
    },
    "host.two.tooling: sender@latest has no version to compare with 68.6.0. Use a form such as sender@^68.6.0",
  ],
  // The path of a Go module has its major version too.
  [
    {
      "go.modules.api": {
        min: ">=3.0.0 <4.0.0",
        current: "3.0.1",
        install: "example.com/a/api/v2@v3.0.1",
      },
    },
    "go.modules.api.install: example.com/a/api/v2@v3.0.1 has v2 in its path, and another major version",
  ],
  // A text that the guides show, with marks around the package.
  [
    { "web.caret.role": "Add (caret@2.4.1-rc.1)." },
    "web.caret.role: caret@2.4.1-rc.1 has no version to compare with 2.4.1. Use a form such as caret@^2.4.1",
  ],
  [
    { "python.packages.web.role": "Routes (web<0.16)." },
    `python.packages.web.role: ${tested("web<0.16", "0.16.4")}`,
    "python.packages.web.role: web<0.16 accepts a version below >=0.16.3 <0.17.0",
  ],
  [
    { "web.caret.role": "Add (`other@1,caret@^1.0.0`)." },
    `web.caret.role: ${tested("caret@^1.0.0", "2.4.1")}`,
    "web.caret.role: caret@^1.0.0 accepts a version below >=2.3.0 <3.0.0",
  ],
  // Each tested version is of a package that the entry names, and a crate has the name of its entry.
  [
    { "web.pair.current": "apy 1.10.0; sdk-trace 3.2.0" },
    'web.pair.current: no package of this entry has the name "apy"',
    untested("web.pair.install", "@pair/api", "~1.10.0"),
  ],
  [
    { "web.plugin.install": "plugin" },
    'web.plugin.resolvers_current: no package of this entry has the name "resolvers"',
  ],
  [
    { "web.plugin.install": "plugin @form/myresolvers" },
    'web.plugin.resolvers_current: no package of this entry has the name "resolvers"',
  ],
  [
    { "python.packages.tool.install": "tol==1.5.0" },
    "python.packages.tool.install: the command installs tol, and the entry is tool",
  ],
  [
    { "rust.crates.zero.install": "zeroo@0.8" },
    "rust.crates.zero.install: the command installs zeroo, and the entry is zero",
  ],
  // The same package of the same registry has one version and one range.
  [
    { "host.two.tooling_current": "4.8.0" },
    "host.two.tooling_current: deployer has 4.8.0 here, and 4.9.0 in host.one",
  ],
  [
    { "host.two.tooling_min": ">=4.6.0 <5.0.0" },
    "host.two.tooling_min: deployer has >=4.6.0 <5.0.0 here, and >=4.5.1 <5.0.0 in host.one",
  ],
])
  equal(valueFailures(changed(values)), messages, JSON.stringify(values));

/** The command of a path, with this package in place of the one that has the same name. */
function commandWith(path, command) {
  const nameOf = (word) => word.match(/^@?[\w./-]+/)?.[0];
  return path
    .split(".")
    .reduce((node, key) => node[key], read())
    .split(" ")
    .map((word) => (nameOf(word) === nameOf(command) ? command : word))
    .join(" ");
}

for (const values of [
  // Both ends of a range.
  { "web.alpha.current": "2.3.0" },
  { "web.alpha.current": "2.99.9" },
  // Ordinary updates.
  { "web.caret.current": "2.9.0" },
  {
    "web.exact.current": "2.5.0",
    "web.exact.install": "--save-exact exact@2.5.0 @exact/react@1.0.0",
  },
  { "web.safe.min": ">=7.0.0 <8.0.0", "web.safe.current": "7.0.1" },
  {
    "rust.crates.zero.min": ">=0.9.0 <0.10.0",
    "rust.crates.zero.current": "0.9.1",
    "rust.crates.zero.install": "zero@0.9",
  },
  {
    "host.one.tooling_current": "4.10.0",
    "host.two.tooling_current": "4.10.0",
  },
  // Cargo reads a version as a caret, a part of a version stays open, and another package has its own version.
  { "rust.crates.one.install": "one@1.5.0" },
  { "rust.crates.one.install": "one@1.6" },
  { "web.caret.install": "caret@2" },
  { "web.caret.install": "caret@>=2.4.0,<2.9" },
  { "web.caret.install": "caret@>=2.4.0,<=2.99.0" },
  // The same command with the options that the file uses, in another order, and with more spaces.
  { "web.exact.install": "exact@2.4.1  @exact/react@1.0.0 --save-exact" },
  {
    "rust.crates.one.install":
      "one@1 --no-default-features --features json,dep:tls,tls/full,c++ --dev",
  },
  { "web.kit.init": "pnpm dlx started@4.2.0 init --base base --preset nova" },
  { "web.kit.alternatives": "started@4.2.0 --base a | started@4.2.0 --base b" },
  // The last part of a name wins, in any order.
  {
    "web.plugin.install": "plugin @form/other-resolvers @form/resolvers@^7.0.0",
  },
  { "web.kit.dlx": "pnpm dlx <package>@<validated-major> <command>" },
  // A text that is no command can have any word.
  { "web.alpha.role": 'It\'s "fast" (v2) & small' },
  { "python.packages.web.role": "Routes (web>=0.16.3,<0.17)." },
  {
    "go.modules.api": {
      min: ">=3.0.0 <4.0.0",
      current: "3.0.1",
      install: "example.com/a/api/v3@v3.0.1",
    },
  },
  {
    "web.caret.role":
      "[caret@^2.4.0](https://example.com/caret@1.0.0), **caret@^2.4.1**.",
  },
  { "web.kit.scaffold": "pnpm create started@9.9.9" },
  { "web.pair.install": "@pair/sdk-trace@^3.0.0 @pair/api@^1.0.0" },
  // The name at the end wins over the same word in the middle, and "_" is "-" in a crate and in a package of Python.
  { "rust.crates.two_words": { current: "1.0.0", install: "two_words@1" } },
  {
    "web.plugin.install": "plugin @form/resolvers-old @form/resolvers@^7.0.0",
  },
  {
    "python.packages.two-words": {
      current: "1.0.0",
      install: "two_words>=1.0.0,<2",
    },
  },
  // A note without an advisory, and one about another package of the command.
  { "web.safe.note": "6.4.0 fixes a slow type." },
  {
    "web.plugin.min": ">=1.0.0 <2.0.0",
    "web.plugin.note": "@form/resolvers 1.7.1 fixes GHSA-aaaa-bbbb-cccc.",
  },
  // A new major version, with the note about the old one, also when the entry has another package.
  {
    "host.one.tooling_min": ">=5.0.0 <6.0.0",
    "host.one.tooling_current": "5.1.0",
    "host.two.tooling_current": "5.1.0",
  },
  // Two packages with the same major version: one of them has the correction.
  {
    "host.one.tooling_min": ">=4.6.0 <5.0.0",
    "host.one.plugin_min": ">=4.0.0 <5.0.0",
    "host.one.plugin_current": "4.0.1",
    "host.one.plugin_install": "@host/plugin@^4.0.0",
    "host.one.note": "Deployer 4.5.1 fixes CVE-2026-1.",
  },
  // An entry without a command, and one without a tested version.
  { "web.shared.install": undefined },
  { "web.safe.current": undefined },
])
  equal(valueFailures(changed(values)), [], JSON.stringify(values));

// Between two releases, a minimum only goes down with a reason that names the last one.
const since = (values) => loweredMinimums(changed(values), read());
const lower = { "web.alpha.min": ">=2.2.0 <3.0.0" };
const say = 'Say why in "lowered": "after 1.4.0: <reason>"';
equal(since({}), []);
equal(since({ "web.alpha.min": ">=2.4.0 <3.0.0" }), []);
equal(since({ "web.alpha": undefined }), []);
equal(since(lower), [
  `web.alpha.min: it is >=2.3.0 <3.0.0 in v1.4.0, and >=2.2.0 <3.0.0 here. ${say}`,
]);
equal(since({ "web.alpha.min": undefined }), [
  `web.alpha.min: it is >=2.3.0 <3.0.0 in v1.4.0, and none here. ${say}`,
]);
equal(
  since({ ...lower, "web.alpha.lowered": "after 1.4.0: 2.2 has the same API" }),
  [],
);
// The reason can stay after that release, and it does not excuse the next one, or the other minimum of the entry.
equal(since({ "web.alpha.lowered": "after 1.3.0: another day" }), []);
equal(
  since({ ...lower, "web.alpha.lowered": "after 1.3.0: another day" }).length,
  1,
);
equal(
  since({
    "host.one.plugin_min": ">=1.5.0 <2.0.0",
    "host.one.tooling_lowered": "after 1.4.0: the other one",
  }).length,
  1,
);
equal(
  since({
    "host.one.plugin_min": ">=1.5.0 <2.0.0",
    "host.one.plugin_lowered": "after 1.4.0: 1.5 has the same API",
  }),
  [],
);

// The validator and the generator stop, say where, and write nothing: in a copy of the repository, with one wrong value.
await withRepositoryCopy(async ({ copy, run }) => {
  const source = readFileSync(resolve(root, "stack.yaml"), "utf8");
  const { core, rust, go, python } = YAML.parse(source);
  const wider = ({ min }) => min.replace(/<.*/, "<999.0.0");
  const generated = ["agents/any-stack.md", "agents/frontend.md", "llms.txt"];
  const contents = () =>
    generated.map((file) => readFileSync(copy(file), "utf8"));
  for (const file of generated) writeFileSync(copy(file), "old");

  for (const [values, message] of [
    [
      { "core.react.min": ">=1.0.0 <2.0.0" },
      /core\.react\.current: .* is not in/,
    ],
    // A range that is right alone, and that the profile does not have.
    [
      { "core.react.min": wider(core.react) },
      /profiles\/\w+\.json: .* but stack\.yaml says .*<999\.0\.0/,
    ],
    [
      {
        "rust.toolchain.min": wider(rust.toolchain),
        "go.toolchain.min": wider(go.toolchain),
        "python.toolchain.min": wider(python.toolchain),
      },
      / rust\.toolchain expects [^]* go\.toolchain expects [^]* python\.toolchain expects /,
    ],
    [{ "core.react.min": "19" }, /\/core\/react\/min: must match/],
    [{ "core.react.current": "latest" }, /\/core\/react\/current: must match/],
    [
      { "core.react.install": ["react"] },
      /\/core\/react\/install: must be string/,
    ],
    [{ "core.react.curent": "19.0.0" }, /\/core\/react: .*curent/],
    [{ "tooling.bun.mim": ">=1.0.0 <2.0.0" }, /\/tooling\/bun: .*mim/],
    [
      { "reliability.core_web_vitals.lcp_god_ms": 2500 },
      /vitals: .*lcp_god_ms/,
    ],
    [
      { "reliability.core_web_vitals.lcp_good_ms": -1 },
      /lcp_good_ms: must be > 0/,
    ],
    [
      { "agent_contracts.canonical": "package.json" },
      /canonical: must be equal/,
    ],
    [
      { "reliability.policy": "stack/nothing.md" },
      /stack\/nothing\.md does not exist/,
    ],
  ]) {
    writeFileSync(
      copy("stack.yaml"),
      YAML.stringify(changed(values, YAML.parse(source))),
    );
    for (const { status, stderr } of [
      run("validate-machine-contracts.mjs"),
      run("generate-agent-entrypoints.mjs", "--write"),
    ]) {
      equal(status, 1, JSON.stringify(values));
      match(stderr, message);
      ok(!/^\s+at /m.test(stderr), `This is a crash:\n${stderr}`);
    }
    equal(contents(), ["old", "old", "old"], JSON.stringify(values));
  }

  // With the real file the same copy works and writes, so the ones above stopped because of the value.
  writeFileSync(copy("stack.yaml"), source);
  equal(run("validate-machine-contracts.mjs").stderr, "");
  equal(run("generate-agent-entrypoints.mjs", "--write").stderr, "");
  ok(!contents().includes("old"));

  // The newest release, in a repository with three tags: this version when it is published, or the one before it. A tag above this
  // version is not a release.
  const git = (...args) => execFileSync("git", args, { cwd: copy() });
  git("init", "--quiet");
  git("remote", "add", "origin", copy());
  const module = `${pathToFileURL(copy("scripts/lib/example-project.mjs"))}`;
  const isComparedWith = async (version) => {
    writeFileSync(copy("package.json"), JSON.stringify({ version }));
    const project = await import(`${module}?${version}`);
    let found;
    project.withNewestRelease((path) => {
      found = readFileSync(resolve(path, "stack.yaml"), "utf8");
    });
    return found;
  };
  await rejects(isComparedWith("1.0.0"), /no release to compare with/);
  for (const tag of ["v1.9.0", "v1.10.0", "v9.9.9"]) {
    writeFileSync(copy("stack.yaml"), tag);
    git("add", "--force", "stack.yaml");
    const author = ["-c", "user.name=test", "-c", "user.email=test@localhost"];
    git(...author, "commit", "--quiet", "--message", tag);
    git("tag", tag);
  }
  equal(await isComparedWith("1.9.0"), "v1.9.0");
  equal(await isComparedWith("2.0.0"), "v1.10.0");
  // With the tag here, nobody needs the network.
  git("remote", "remove", "origin");
  equal(await isComparedWith("1.10.0"), "v1.10.0");
});

// With `--released`, which CI runs, the minimums of this checkout against the ones that people have.
if (process.argv.includes("--released")) {
  const stackOf = (path) =>
    YAML.parse(readFileSync(resolve(path, "stack.yaml"), "utf8"));
  withNewestRelease((files) =>
    equal(loweredMinimums(stackOf(root), stackOf(files)), []),
  );
}

console.log("Manifest values OK.");
