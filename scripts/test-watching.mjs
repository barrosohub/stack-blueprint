// Proves the rules for `watching` in stack.yaml, and the weekly script with saved answers.
import { deepStrictEqual as equal, match } from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import YAML from "yaml";
import { changes, recommendedPackages } from "./lib/watching.mjs";

const stack = YAML.parse(readFileSync("stack.yaml", "utf8"));
const [id, tool] = Object.entries(stack.watching.tools)[0];

// Nothing in the section can be read as an invitation to install.
const ajv = addFormats(new Ajv2020({ strict: true }));
const valid = ajv.compile(
  JSON.parse(readFileSync("schemas/stack.schema.json", "utf8")),
);
const withTool = (change) => {
  const copy = structuredClone(stack);
  copy.watching.tools[id] = { ...copy.watching.tools[id], ...change };
  return valid(copy);
};
equal(withTool({}), true);
for (const field of ["install", "min", "current"]) {
  equal(withTool({ [field]: "1.0.0" }), false, field);
}
for (const field of Object.keys(tool)) {
  equal(withTool({ [field]: undefined }), false, `without ${field}`);
}
equal(withTool({ status: "default" }), false);

const recommended = (text) =>
  recommendedPackages(stack.watching, [["templates/x.md", text]]);
equal(recommended("cargo add surrealdb@4").length, 1);
equal(recommended('SurrealDB = "4"').length, 1);
equal(recommended("cargo add my-surrealdb-notes"), []);
equal(recommended("cargo add surrealdb-core").length, 1);
equal(recommended("pnpm add react"), []);
// A page can compare two technologies, and cannot say how to install a watched one.
const inProse = (text) =>
  recommendedPackages(stack.watching, [], [["stack/x.md", text]]).length;
equal(inProse("Unlike SurrealDB, Postgres has row-level security."), 0);
equal(inProse("Run `go get github.com/FalkorDB/falkordb-go/v2`."), 1);
equal(inProse("Run `pip install semantica`."), 1);

const source = {
  version: "0.8.0",
  license: "MIT",
  python: "<3.14",
  license_file: "a",
};
equal(changes(source, source), []);
equal(changes(source, { ...source, version: "0.8.9" }), []);
equal(changes(source, { ...source, version: "0.9.0" }).length, 1);
equal(changes(source, { ...source, version: "1.8.0" }).length, 1);
equal(changes(source, { ...source, license: null, license_file: "b" }), [
  "license `MIT` is now missing",
  "the text of the license changed",
]);
equal(changes(source, { missing: true }).length, 1);
equal(changes(source, { version: null }).length, 1);
equal(changes({ version: "1.0.0" }, source).length, 1);
equal(changes({ version: "1.0" }, { version: "2.0`\n@owner" }), [
  "version `1.0` is now `2.0 @owner`",
]);

// The script itself. Its `fetch` gives what stack.yaml says, except for one address.
function answers(address, body) {
  const crates = ({ version }) => ({ crate: { max_stable_version: version } });
  const pypi = ({ version, license, python }) => ({
    info: { version, license, requires_python: python },
  });
  const saved = Object.fromEntries(
    Object.values(stack.watching.tools)
      .flatMap(({ sources }) => sources)
      .flatMap((entry) => {
        const { registry, name, version, license_file } = entry;
        if (registry === "crates")
          return [[`https://crates.io/api/v1/crates/${name}`, crates(entry)]];
        if (registry === "pypi")
          return [[`https://pypi.org/pypi/${name}/json`, pypi(entry)]];
        const api = `https://api.github.com/repos/${name}`;
        return [
          [`${api}/releases/latest`, { tag_name: `v${version}` }],
          // The license of the version that people use, and not the one of the main branch.
          [`${api}/license?ref=v${version}`, { sha: license_file }],
        ];
      }),
  );
  if (address && !saved[address]) throw new Error(`No source: ${address}`);
  return { ...saved, ...(address ? { [address]: body } : {}) };
}

function run(address, body) {
  const stub = `
    const saved = ${JSON.stringify(answers(address, body))};
    globalThis.fetch = async (url, { headers, signal }) => {
      const body = saved[url];
      const token = headers.authorization === "Bearer secret";
      if (token !== url.startsWith("https://api.github.com/"))
        throw new Error("The token goes to GitHub, and nowhere else: " + url);
      if (!signal) throw new Error("No time limit: " + url);
      if (body === undefined) throw new Error("Not saved: " + url);
      if (body === "offline") throw new TypeError("fetch failed");
      if (typeof body === "number") return new Response("", { status: body });
      if (typeof body === "string") return new Response(body);
      return Response.json(body);
    };`;
  const directory = mkdtempSync(join(tmpdir(), "blueprint-watching-"));
  const outputs = join(directory, "outputs");
  writeFileSync(outputs, "");
  const child = spawn(
    process.execPath,
    [
      "--import",
      `data:text/javascript,${encodeURIComponent(stub)}`,
      "scripts/check-watching.mjs",
    ],
    { env: { ...process.env, GH_TOKEN: "secret", GITHUB_OUTPUT: outputs } },
  );
  return new Promise((done) => {
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (status) => {
      const [, , report, incomplete] = readFileSync(outputs, "utf8").match(
        /^report<<(\S+)\n([\s\S]*)\n\1\nincomplete=(.*)\n$/,
      );
      rmSync(directory, { recursive: true });
      done({ status, output, report, incomplete });
    });
  });
}

const crate = "https://crates.io/api/v1/crates/falkordb";
const python = "https://pypi.org/pypi/semantica/json";
const [, server] = stack.watching.tools.surrealdb.sources;
const license = `https://api.github.com/repos/${server.name}/license?ref=v${server.version}`;
const [semantica] = stack.watching.tools.semantica.sources;
const cases = [
  ["nothing new", undefined, undefined, /^Nothing changed/],
  [
    "a new version",
    crate,
    { crate: { max_stable_version: "99.0.0" } },
    /^- FalkorDB, falkordb on crates: version `\S+` is now `99\.0\.0`\n$/,
  ],
  [
    "a new range of Python",
    python,
    {
      info: {
        ...{ version: semantica.version, license: semantica.license },
        requires_python: ">=3.99",
      },
    },
    /^- Semantica, semantica on pypi: Python `\S+` is now `>=3\.99`\n$/,
  ],
  [
    "a new license",
    license,
    { sha: "0".repeat(40) },
    /^- SurrealDB, .* the text of the license changed\n$/,
  ],
  [
    "a page instead of an answer",
    crate,
    "<html>",
    /^- FalkorDB, .* look at it/,
  ],
  ["an answer with another form", crate, {}, /^- FalkorDB, .* look at it/],
  [
    "an answer without a version",
    crate,
    { crate: { max_stable_version: null } },
    /^- FalkorDB, .* has no version/,
  ],
  ["a package that is gone", crate, 404, /^- FalkorDB, .* not there any more/],
  ["a site that is down", crate, 503, /^::warning::.*503\nNothing changed/],
  ["no network", crate, "offline", /^::warning::.*failed\nNothing changed/],
];
await Promise.all(
  cases.map(async ([name, address, body, expected]) => {
    const { status, output, report, incomplete } = await run(address, body);
    equal(status, 0, `${name}: ${output}`);
    match(output, expected, name);
    // The workflow reads these two. An issue stays open when the list is incomplete.
    equal(report !== "", /^- /m.test(output), name);
    equal(incomplete, String(output.startsWith("::warning::")), name);
  }),
);

console.log("Watched technologies OK.");
