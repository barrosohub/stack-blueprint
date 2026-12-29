// Tests `stack-blueprint package` without a network. A stand-in for `fetch` answers, and keeps every address.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lookUp, nameIn } from "./lib/registries.mjs";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const OLD = "2020-01-01T00:00:00Z";
let asked = [];

/** Answers from a table: a text, an object, a status with or without a body, or a network that fails. Any other address does not exist. */
function answering(table) {
  asked = [];
  globalThis.fetch = async (url, options) => {
    asked.push({ url, ...options });
    const answer = table[url];
    if (answer === "down") throw new TypeError("fetch failed");
    if (typeof answer === "number") return new Response("", { status: answer });
    if (answer === undefined) return new Response("", { status: 404 });
    if (answer.status) return Response.json(answer.body, answer);
    return new Response(
      typeof answer === "string" ? answer : JSON.stringify(answer),
    );
  };
}

const npm = (name) => `https://registry.npmjs.org/${name}`;
const pypi = (name) => `https://pypi.org/simple/${name}/`;
const goProxy = (path) => `https://proxy.golang.org/${path}`;
const release = (more = {}, created = OLD) => ({
  "dist-tags": { latest: "1.0.0" },
  versions: { "1.0.0": { repository: "x", ...more } },
  time: { created },
});
const KNOWN = {
  [npm("react")]: release(),
  "https://index.crates.io/se/rd/serde": `{"yanked":false,"pubtime":"${OLD}"}`,
  [pypi("requests")]: { files: [{ "upload-time": OLD }] },
  [goProxy("github.com/google/uuid/@latest")]: { Version: "v1.0.0" },
};
const ask = async (registry, table, names, banned) => {
  answering({ ...KNOWN, ...table });
  const answers = await lookUp(registry, names, banned, NOW);
  return answers.map(({ state, text }) => `${state}: ${text}`);
};
const one = async (...parts) => (await ask(...parts))[0];

// The name in what an install command accepts. A path or an address is never asked.
for (const [registry, text, name] of [
  ["npm", "zod", "zod"],
  ["npm", "zod@^4.6.6", "zod"],
  ["npm", "@tanstack/react-query@latest", "@tanstack/react-query"],
  ["npm", "@types/node", "@types/node"],
  ["npm", "../private", null],
  ["npm", "/home/me/private", null],
  ["npm", "acme/private", null],
  ["npm", "git+ssh://git@h.test/private.git", null],
  ["npm", "https://h.test/private.tgz", null],
  ["npm", "a?b=c", null],
  ["crates", "axum@0.8", "axum"],
  ["crates", "../private", null],
  ["pypi", "fastapi[standard]>=0.168,<0.169", "fastapi"],
  ["pypi", "ruamel.yaml == 0.18", "ruamel.yaml"],
  ["pypi", "private @ git+https://h.test/private", null],
  ["go", "github.com/jackc/pgx/v5@v5.14.1", "github.com/jackc/pgx/v5"],
  ["go", "gopkg.in/yaml.v3", "gopkg.in/yaml.v3"],
  ["go", "../private", null],
  ["go", "fmt", null],
]) {
  assert.equal(nameIn(registry, text), name, `${registry} ${text}`);
}

// A name that exists, and one that somebody invented.
assert.deepEqual(
  await ask("npm", { [npm("zod")]: release() }, ["zod", "invented"]),
  ["exists: exists, 2554 days old", "missing: DOES NOT EXIST"],
);
assert.equal(
  await one("npm", {}, ["@acme/invented"]),
  "missing: DOES NOT EXIST, or it is private",
);
assert.match(await one("npm", { [npm("gone")]: 410 }, ["gone"]), /^missing/);
assert.match(
  await one("npm", { [npm("empty")]: { time: { created: OLD } } }, ["empty"]),
  /^missing/,
  "every version was removed",
);
assert.match(
  await one(
    "npm",
    {
      [npm("crossenv")]: {
        "dist-tags": { latest: "0.0.2-security" },
        versions: { "0.0.2-security": {} },
      },
    },
    ["crossenv"],
  ),
  /^missing: npm keeps this name empty/,
);
for (const registry of ["crates", "pypi"])
  assert.match(await one(registry, {}, ["invented"]), /^missing/, registry);
assert.match(await one("go", {}, ["h.test/invented"]), /^missing/);

// The address of each name.
for (const [registry, name, address] of [
  ["npm", "@tanstack/react-query", npm("@tanstack%2freact-query")],
  ["crates", "a", "https://index.crates.io/1/a"],
  ["crates", "h2", "https://index.crates.io/2/h2"],
  ["crates", "Syn", "https://index.crates.io/3/s/syn"],
  ["crates", "Inflector", "https://index.crates.io/in/fl/inflector"],
  ["pypi", "Ruamel_.Yaml", pypi("ruamel-yaml")],
  [
    "go",
    "github.com/BurntSushi/toml",
    goProxy("github.com/!burnt!sushi/toml/@latest"),
  ],
]) {
  await ask(registry, {}, [name]);
  assert.equal(asked[0].url, address);
  // A registry that sends us to another host would send the name there.
  assert.equal(asked[0].redirect, "error");
  assert.ok(asked[0].signal instanceof AbortSignal);
}

// No answer proves nothing, whatever its form is.
for (const answer of [
  "down",
  301,
  403,
  429,
  500,
  { status: 500, body: release() },
  "<html>Welcome to the hotel",
  "null",
  "1",
]) {
  assert.match(
    await one("npm", { [npm("zod")]: answer }, ["zod"]),
    /^unknown: no answer/,
    `npm ${JSON.stringify(answer)}`,
  );
}
for (const [registry, address, answer] of [
  ["npm", npm("zod"), { versions: { 1: {} }, "dist-tags": { latest: 1 } }],
  ["pypi", pypi("zod"), {}],
  ["pypi", pypi("zod"), { files: [null] }],
  ["crates", "https://index.crates.io/3/z/zod", "null"],
]) {
  const text = await one(registry, { [address]: answer }, ["zod"]);
  assert.match(text, /^unknown/, `${registry} ${JSON.stringify(answer)}`);
}
// A proxy that hides everything also hides a package that surely exists.
assert.match(
  await one("npm", { [npm("react")]: 404 }, ["zod"]),
  /^unknown: no answer: .* also hides react$/,
);
assert.match(await one("npm", { [npm("react")]: "down" }, ["zod"]), /^unknown/);
const login = { error: "Log in first" };
assert.match(
  await one("npm", { [npm("react")]: login, [npm("zod")]: login }, ["zod"]),
  /^unknown/,
  "a proxy that answers with JSON of its own",
);

// The signs.
const signs = async (...parts) => (await one(...parts)).split("LOOK: ")[1];
assert.equal(
  await one(
    "npm",
    {
      [npm("young")]: release(
        { deprecated: "x", repository: undefined },
        "2026-12-26T12:00:00Z",
      ),
    },
    ["young"],
  ),
  "exists: exists, 3 days old. LOOK: it is very new, its author marked it as deprecated, it names no source code",
);
assert.equal(
  await signs("npm", { [npm("a")]: release({}, "2026-11-29T12:00:00Z") }, [
    "a",
  ]),
  undefined,
  "30 days",
);
const crate = "https://index.crates.io/ab/cd/abcdef";
assert.equal(
  await signs(
    "crates",
    { [crate]: `{"yanked":true,"pubtime":"${OLD}"}\n{"yanked":true}\n` },
    ["abcdef"],
  ),
  "its author withdrew it",
);
assert.equal(
  await one(
    "crates",
    {
      [crate]: `{"yanked":true,"pubtime":"2026-12-20T00:00:00Z"}\n{"yanked":false,"pubtime":"${OLD}"}`,
    },
    ["abcdef"],
  ),
  "exists: exists, 2554 days old",
  "the oldest version gives the age",
);
for (const [answer, sign] of [
  [
    {
      files: [{ "upload-time": OLD }],
      "project-status": { status: "quarantined" },
    },
    "PyPI says that it is quarantined",
  ],
  [{ files: [] }, "it has no files"],
  [
    { files: [{ "upload-time": OLD, yanked: "broken" }] },
    "its author withdrew it",
  ],
  [
    { files: [{ "upload-time": OLD, yanked: true }, { "upload-time": OLD }] },
    undefined,
  ],
]) {
  assert.equal(await signs("pypi", { [pypi("a")]: answer }, ["a"]), sign);
}
const module = {
  [goProxy("h.test/a/v6/@latest")]: { Version: "v6.0.0" },
  [goProxy("h.test/a/v6/@v/v6.0.0.mod")]: "// Deprecated: no.\nmodule a\n",
  [goProxy("h.test/a/@v/list")]: "v1.10.0\nv1.2.0\n",
  [goProxy("h.test/a/@v/v1.2.0.info")]: { Time: OLD },
};
assert.equal(
  await one("go", module, ["h.test/a/v6"]),
  "exists: exists, 2554 days old. LOOK: its author marked it as deprecated",
  "a new major version of an old project",
);
assert.equal(
  await one(
    "go",
    { [goProxy("h.test/b/@latest")]: { Version: "v0.0.0-x", Time: OLD } },
    ["h.test/b"],
  ),
  "exists: exists, its age is unknown",
  "the date of the last commit is not the age",
);
const banned = [
  { reason: "Use PyJWT", pypi: ["python-jose"] },
  { reason: "Use b", modules: ["h.test/a"] },
];
assert.match(
  await signs(
    "pypi",
    { [pypi("python-jose")]: { files: [{ "upload-time": OLD }] } },
    ["Python_Jose"],
    banned,
  ),
  /the blueprint does not recommend it \(Use PyJWT\)/,
);
assert.match(await signs("go", module, ["h.test/a/v6"], banned), /\(Use b\)/);

// The command.
const temporary = mkdtempSync(join(tmpdir(), "blueprint-package-"));
try {
  const stub = join(temporary, "stub.mjs");
  const log = join(temporary, "asked.log");
  writeFileSync(
    stub,
    `import { appendFileSync } from "node:fs";
globalThis.fetch = async (url) => {
  appendFileSync(${JSON.stringify(log)}, url + "\\n");
  if (url.includes("no-answer")) throw new TypeError("fetch failed");
  if (url.includes("invented")) return new Response("", { status: 404 });
  return new Response(${JSON.stringify(JSON.stringify(release()))});
};\n`,
  );
  const cli = fileURLToPath(new URL("cli.mjs", import.meta.url));
  const run = (...args) => {
    writeFileSync(log, "");
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ["--import", pathToFileURL(stub).href, cli, ...args],
      { encoding: "utf8" },
    );
    return {
      status,
      output: stdout + stderr,
      asked: readFileSync(log, "utf8"),
    };
  };
  let result = run("package", "npm", "zod@4", "zod");
  assert.equal(result.status, 0, result.output);
  assert.equal(result.asked, `${npm("zod")}\n`, "one name is asked once");
  assert.match(result.output, /not proved good/);
  result = run("package", "npm", "zod", "invented", "no-answer");
  assert.equal(result.status, 1, "a missing name wins");
  assert.match(result.output, /invented: DOES NOT EXIST[^]*Do not guess/);
  result = run("package", "npm", "zod", "no-answer");
  assert.equal(result.status, 2);
  assert.match(result.output, /No answer proves nothing/);
  result = run("package", "npm", "redux");
  assert.match(result.output, /does not recommend it \(Use Zustand\)/);
  // One wrong word stops everything, so that no name leaves by accident.
  result = run("package", "npm", "zod", "../private");
  assert.deepEqual([result.status, result.asked], [2, ""]);
  for (const args of [["package"], ["package", "npm"], ["package", "x", "y"]]) {
    result = run(...args);
    assert.deepEqual([result.status, result.asked], [2, ""], args.join(" "));
    assert.match(result.output, /^Usage:/);
  }
  assert.equal(run("package", "--help").status, 0);
  // Every other command is the checker, which uses no network.
  result = run("check", "--help");
  assert.match(result.output, /^Usage: stack-blueprint check/);
  assert.deepEqual([result.status, result.asked], [0, ""]);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
console.log("Package command tests OK.");
