// Changes one value of stack.yaml at a time, and asks for the rule that must refuse it. Each wrong value has a neighbour that is right.
import { deepStrictEqual as equal, match } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import YAML from "yaml";
import { withChecker } from "./lib/example-project.mjs";
import {
  loweredEntries,
  loweredMinimums,
  valueFailures,
} from "./lib/manifest-values.mjs";

const source = readFileSync("stack.yaml", "utf8");
const read = () => YAML.parse(source);

/** A copy of the file with other values, by their path. */
function changed(values) {
  const stack = read();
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

const huma = "go.modules.huma";
const humaAt = (version) =>
  read().go.modules.huma.install.replace(/@v[\d.]+/, `@v${version}`);
const manager = "tooling.package_manager";
const worker = "targets.cloudflare_workers_static_assets";
const agent = "advanced_capabilities.agents.vercel_ai_sdk.install";
const traces = "observability.opentelemetry.install";
for (const [values, ...messages] of [
  // The tested version is inside of its range, at both ends.
  [
    { [`${huma}.min`]: ">=2.42.0 <3.0.0" },
    /huma: 2\.41\.0 is not in/,
    /huma: .*installs 2\.41\.0/,
  ],
  [
    { [`${huma}.current`]: "3.0.0", [`${huma}.install`]: humaAt("3.0.0") },
    /huma: 3\.0\.0 is not in/,
    /installs 3\.0\.0/,
  ],
  [
    { [`${huma}.install`]: humaAt("2.40.9") },
    /huma: .*installs 2\.40\.9/,
    /huma: .*huma\/v2@v2\.40\.9.*2\.41\.0 is the tested/,
  ],
  // A tested version is a version, with a range or without one.
  [{ "core.react.current": "latest" }, /react: "latest" is not a version/],
  [{ "styling.clsx.current": "latest" }, /clsx: "latest" is not a version/],
  // The command can install the tested version. Each form: a part of a version, a caret, a whole one, an option before the package, a second package, `dlx`.
  [
    { "rust.crates.axum.install": "axum@0.7" },
    /axum: .*axum@0\.7.* is the tested/,
  ],
  [
    { "rust.crates.serde.install": "serde@2 --features derive" },
    /serde: .*serde@2.* is the tested/,
  ],
  [
    { "i18n.formatjs.install": "react-intl@^13.0.0" },
    /formatjs: .*installs 13\.0\.0/,
    /formatjs: .*react-intl@\^13\.0\.0.* is the tested/,
  ],
  [
    { [`${huma}.install`]: humaAt("2.41.5") },
    /huma: .*huma\/v2@v2\.41\.5.*2\.41\.0 is the tested/,
  ],
  [
    {
      [agent]:
        read().advanced_capabilities.agents.vercel_ai_sdk.install.replace(
          "ai@7.1.20",
          "ai@6.0.0",
        ),
    },
    /vercel_ai_sdk: .*installs 6\.0\.0/,
    /vercel_ai_sdk: .*ai@6\.0\.0.*7\.1\.20 is the tested/,
  ],
  [
    { [traces]: "@opentelemetry/api@~1.10.0 @opentelemetry/sdk-trace@^2.0.0" },
    /opentelemetry: .*sdk-trace@\^2\.0\.0.*3\.2\.0 is the tested/,
  ],
  [
    { [traces]: "@opentelemetry/api@~1.9.0 @opentelemetry/sdk-trace@^3.2.0" },
    /opentelemetry: .*api@~1\.9\.0.*1\.10\.0 is the tested/,
  ],
  [
    { "ui.shadcn_ui.init": "pnpm dlx shadcn@3.0.0 init" },
    /shadcn has the version 3\.0\.0.*ui\.shadcn_ui has 4\.24\.1/,
  ],
  [
    { [`${worker}.vite_plugin_current`]: "1.5.9" },
    /vite_plugin_current: .*vite-plugin@\^1\.72\.0.*1\.5\.9 is the tested/,
    /vite_plugin.*1\.5\.9 is not in/,
  ],
  // A range that nothing can satisfy, or that nobody can read.
  [
    { [`${huma}.min`]: ">=3.0.0 <2.0.0" },
    /huma: ">=3\.0\.0 <2\.0\.0" is not a range/,
  ],
  [{ [`${huma}.min`]: "2.41" }, /huma: "2\.41" is not a range/],
  // The minimum has the correction that its own note names.
  [
    { "rust.crates.tokio.min": ">=1.0.0 <2.0.0" },
    /tokio: .*1\.54\.1 fixes.*minimum is 1\.0\.0/,
  ],
  [
    { "auth.better_auth.min": ">=1.6.0 <2.0.0" },
    /better_auth: .*1\.7\.16 fixes.*minimum is 1\.6\.0/,
  ],
  [
    { [`${worker}.tooling_min`]: ">=4.59.0 <5.0.0" },
    /static_assets: .*4\.59\.1 fixes.*minimum is 4\.59\.0/,
  ],
  // The same package has the same values in each place.
  [
    { [`${manager}.current`]: "12.28.0" },
    /pnpm has the version 12\.29\.0, and tooling\.package_manager has 12\.28\.0/,
  ],
  [
    {
      "tooling.pnpm.provision_without_corepack":
        "npm install --global pnpm@12.1.0",
    },
    /pnpm.*12\.1\.0.*12\.29\.0/,
  ],
  [
    {
      "targets.vercel.tooling_current": undefined,
      "targets.cloudflare_pages.tooling_current": "4.0.0",
    },
    /wrangler.*4\.0\.0.*4\.173\.1/,
  ],
  // A number that cannot be.
  [{ "reliability.core_web_vitals.lcp_good_ms": -1 }, /lcp_good_ms: -1/],
  // A name with a typing mistake is not a new field.
  [{ "core.react.curent": "19.2.9" }, /react: unknown field "curent"/],
]) {
  const found = valueFailures(changed(values));
  const name = `${JSON.stringify(values)}\n${found.join("\n")}`;
  for (const message of messages) match(found.join("\n"), message, name);
  // And nothing else: a repeated value can be wrong in more than one place.
  equal(
    found.filter((one) => !messages.some((message) => message.test(one))),
    [],
    name,
  );
}

for (const values of [
  // The lowest version that the range accepts, and the last one below its limit.
  { [`${huma}.current`]: "2.41.0", [`${huma}.install`]: humaAt("2.41.0") },
  { [`${huma}.current`]: "2.99.9", [`${huma}.install`]: humaAt("2.99.9") },
  { [`${huma}.min`]: ">=2.40.0 <3.0.0" },
  { "rust.crates.tokio.min": ">=1.54.2 <2.0.0" },
  // Cargo reads a version as a caret, and `~` lets only the last number grow.
  { "rust.crates.axum.install": "axum@0.8.1" },
  { "rust.crates.serde.install": "serde@1.0 --features derive" },
  { "i18n.formatjs.install": "react-intl@^12.0.0" },
  { [traces]: "@opentelemetry/api@~1.10.0 @opentelemetry/sdk-trace@^3.0.0" },
  { "styling.clsx.current": "2.1.2" },
  { "reliability.core_web_vitals.lcp_good_ms": 2000 },
  { "core.react.note": "A text about nothing." },
])
  equal(valueFailures(changed(values)), [], JSON.stringify(values));

// Between two releases, a minimum only goes down with a reason that somebody wrote.
const axum = "rust.crates.axum.min";
const lower = { [axum]: ">=0.7.0 <0.9.0" };
equal(loweredMinimums(read(), read()), []);
equal(loweredMinimums(changed({ [axum]: ">=0.8.5 <0.9.0" }), read()), []);
match(
  loweredMinimums(changed(lower), read())[0],
  /axum\.min: .*0\.8\.0.*0\.7\.0/,
);
equal(
  loweredMinimums(
    changed({
      ...lower,
      "rust.crates.axum.lowered": "0.7 still gets fixes (ADR-099)",
    }),
    read(),
  ),
  [],
);
equal(loweredMinimums(changed({ "rust.crates.axum": undefined }), read()), []);
// A reason that stays would excuse the next lower minimum too.
const old = changed({ "rust.crates.axum.lowered": "A reason of another day" });
match(
  loweredMinimums(old, read())[0],
  /axum: nothing is lower.*Take "lowered" out/,
);
equal(loweredEntries(read()), []);
equal(loweredEntries(old), ["rust.crates.axum"]);

// With `--released`, which CI runs, the minimums of this checkout against the ones that people have.
if (process.argv.includes("--released")) {
  const isPublished = withChecker(({ folder }) =>
    equal(
      loweredMinimums(
        read(),
        YAML.parse(readFileSync(resolve(folder, "stack.yaml"), "utf8")),
      ),
      [],
    ),
  );
  // The pull request of a release takes the reasons out.
  if (!isPublished) equal(loweredEntries(read()), []);
}

console.log("Manifest values OK.");
