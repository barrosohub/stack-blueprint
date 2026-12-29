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
const release = (name, more = {}, created = OLD) => ({
  name,
  "dist-tags": { latest: "1.0.0" },
  versions: { "1.0.0": { repository: "x", ...more } },
  time: { created: OLD, "1.0.0": created },
});
const files = (name, list = [{ "upload-time": OLD }], more = {}) => ({
  name,
  files: list,
  ...more,
});
const KNOWN = {
  [npm("react")]: release("react"),
  "https://index.crates.io/se/rd/serde": `{"name":"serde","yanked":false,"pubtime":"${OLD}"}`,
  [pypi("requests")]: files("requests"),
  [goProxy("github.com/google/uuid/@latest")]: { Version: "v1.0.0" },
};
const ask = async (registry, table, names, banned) => {
  answering({ ...KNOWN, ...table });
  const answers = await lookUp(registry, names, banned, NOW);
  return answers.map(({ state, text }) => `${state}: ${text}`);
};
const one = async (...parts) => (await ask(...parts))[0];

// The name in what an install command takes. Everything else is refused, because its text can have a private name.
const REFUSED = [
  "",
  "-D",
  "--save-dev",
  "..",
  "../private",
  "./private",
  "/home/me/private",
  "git+ssh://git@h.test/private.git",
  "https://h.test/private.tgz",
  "private@workspace:*",
  "private@file:../private",
  "private@npm:other@1",
  "private-1.0.0.tgz",
  "private-1.0.tar.gz",
  "private.zip",
  "a?b=c",
  "a b",
  "zod@4 react@19",
  "private@1 --registry=h.test",
];
for (const [registry, right, wrong] of [
  [
    "npm",
    {
      zod: "zod",
      "zod@^4.6.6": "zod",
      "@tanstack/react-query@latest": "@tanstack/react-query",
      "@types/node": "@types/node",
      JSONStream: "JSONStream",
      "socket.io": "socket.io",
      "zod@~4": "zod",
      "robots.txt": "robots.txt",
      "@_scope/name": "@_scope/name",
    },
    [
      "acme/private",
      "@acme",
      "@acme/.private",
      "private@github:acme/private",
      "private@..",
      "private@~",
      "zod@4,private@1",
      "zod@4,private",
    ],
  ],
  [
    "crates",
    {
      "axum@0.8": "axum",
      "axum@>=0.8,<0.9": "axum",
      serde_json: "serde_json",
      a: "a",
    },
    ["a.b", "a/b", "1a", "serde@1,private@1", "serde@1,private"],
  ],
  [
    "pypi",
    {
      "fastapi[standard]>=0.168,<0.169": "fastapi",
      "ruamel.yaml == 0.18": "ruamel.yaml",
      "torch~=2.9 ; python_version > '3.13'": "torch",
      "torch; (extra == 'gpu')": "torch",
      PyYAML: "PyYAML",
      "discord.py": "discord.py",
      "torch==2.0.0-rc1": "torch",
    },
    [
      "private @ git+https://h.test/private",
      "private@git+https://h.test/private",
      "private==1 --index-url https://h.test/simple",
      "private-1.0-py3-none-any.whl",
      "requirements.txt",
      "requirements-dev.txt",
      "pyproject.toml",
      "setup.py",
      "-e .",
      "fastapi; private",
      "fastapi>=1,private",
      "fastapi; python_version > '3.13'\nprivate",
      "fastapi; python_version > '3.13'; private",
    ],
  ],
  [
    "go",
    {
      "github.com/jackc/pgx/v5@v5.14.1": "github.com/jackc/pgx/v5",
      "gopkg.in/yaml.v3": "gopkg.in/yaml.v3",
      "gocloud.dev": "gocloud.dev",
      "github.com/nats-io/nats.go": "github.com/nats-io/nats.go",
      "h.test/a/b@feature/branch": "h.test/a/b",
      "golang.org/x/vuln/cmd/govulncheck": "golang.org/x/vuln/cmd/govulncheck",
    },
    [
      "fmt",
      "net/http",
      "./...",
      "h.test/a/../b",
      "main.go",
      "h.test/a@v1,h.test/b@v1",
    ],
  ],
]) {
  for (const [text, name] of Object.entries(right))
    assert.equal(nameIn(registry, text), name, `${registry} ${text}`);
  for (const text of [...REFUSED, ...wrong])
    assert.equal(nameIn(registry, text), null, `${registry} ${text}`);
}

// A name that exists, and one that somebody invented.
assert.deepEqual(
  await ask("npm", { [npm("zod")]: release("zod") }, ["zod", "invented"]),
  ["exists: exists, 2554 days old", "missing: DOES NOT EXIST"],
);
assert.equal(
  await one("npm", {}, ["@acme/invented"]),
  "missing: DOES NOT EXIST, or it is private",
);
assert.match(await one("npm", { [npm("gone")]: 410 }, ["gone"]), /^missing/);
assert.match(
  await one(
    "npm",
    { [npm("empty")]: { name: "empty", time: { created: OLD } } },
    ["empty"],
  ),
  /^missing/,
  "every version was removed",
);
assert.match(
  await one(
    "npm",
    {
      [npm("crossenv")]: {
        name: "crossenv",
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
assert.equal(
  await one("go", {}, ["h.test/invented"]),
  "missing: DOES NOT EXIST, or it is private",
);
assert.match(
  await one(
    "pypi",
    {
      [pypi("a")]: files("a", undefined, {
        "project-status": { status: "quarantined" },
      }),
    },
    ["a"],
  ),
  /^missing: PyPI put it in quarantine/,
);
// `cargo add serde-json` adds `serde_json`, and the other way around.
for (const [real, name] of [
  ["ab_c", "ab-c"],
  ["ab-c", "ab_c"],
]) {
  const table = {
    [`https://index.crates.io/${real.slice(0, 2)}/${real.slice(2)}/${real}`]: `{"name":"${real}","pubtime":"${OLD}"}`,
  };
  assert.equal(
    await one("crates", table, [name]),
    `exists: ${real} exists, 2554 days old`,
  );
}
await ask("crates", {}, ["abcdef"]);
assert.equal(asked.length, 2, "one question, and the one about serde");
// A package that has only versions under other tags.
assert.equal(
  await one(
    "npm",
    {
      [npm("next-only")]: {
        ...release("next-only"),
        "dist-tags": { next: "1.0.0" },
      },
    },
    ["next-only"],
  ),
  "exists: exists, 2554 days old",
);

// The address of each name.
const limits = [];
const { timeout } = AbortSignal;
AbortSignal.timeout = (time) => {
  limits.push(time);
  return timeout.call(AbortSignal, time);
};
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
  // Without it, PyPI answers with a page for people.
  if (registry === "pypi")
    assert.equal(
      asked[0].headers.accept,
      "application/vnd.pypi.simple.v1+json",
    );
}

assert.deepEqual([...new Set(limits)], [30_000]);
AbortSignal.timeout = timeout;

// No answer proves nothing, whatever its form is.
for (const answer of [
  "down",
  ...[301, 403, 429, 500].flatMap((status) => [
    status,
    { status, body: release("zod") },
  ]),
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
// A page that is valid JSON, and does not come from the registry.
for (const [registry, address] of [
  ["npm", npm("zod")],
  ["crates", "https://index.crates.io/3/z/zod"],
  ["pypi", pypi("zod")],
  ["go", goProxy("h.test/zod/@latest")],
]) {
  const name = registry === "go" ? "h.test/zod" : "zod";
  for (const answer of [
    {},
    [],
    { error: "Log in first" },
    release("other"),
    files("other"),
    { name: "zod", files: 1, versions: [1], "dist-tags": { latest: 1 } },
  ]) {
    // One line of the index of crates.io says only this.
    if (registry === "crates" && answer.name === "zod") continue;
    const text = await one(registry, { [address]: answer }, [name]);
    assert.match(text, /^unknown/, `${registry} ${JSON.stringify(answer)}`);
  }
}
assert.match(
  await one(
    "npm",
    { [npm("zod")]: { ...release("zod"), "dist-tags": { latest: 1 } } },
    ["zod"],
  ),
  /we do not understand the answer$/,
);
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
      // The name is from 2020, and what is there now is new.
      [npm("young")]: release(
        "young",
        { deprecated: "x", repository: undefined },
        "2026-12-26T12:00:00Z",
      ),
    },
    ["young"],
  ),
  "look: exists, 3 days old. LOOK: it is very new, its author marked it as deprecated, it names no source code",
);
assert.equal(
  await signs("npm", { [npm("a")]: release("a", {}, "2026-11-29T12:00:00Z") }, [
    "a",
  ]),
  undefined,
  "30 days",
);
const crate = "https://index.crates.io/ab/cd/abcdef";
assert.equal(
  await signs(
    "crates",
    {
      [crate]: `{"name":"abcdef","yanked":true,"pubtime":"${OLD}"}\n{"name":"abcdef","yanked":true}\n`,
    },
    ["abcdef"],
  ),
  "its author withdrew it",
);
assert.equal(
  await one(
    "crates",
    {
      [crate]: `{"name":"abcdef","yanked":true,"pubtime":"2026-12-20T00:00:00Z"}\n{"name":"abcdef","yanked":false,"pubtime":"${OLD}"}`,
    },
    ["abcdef"],
  ),
  "exists: exists, 2554 days old",
  "the oldest version gives the age",
);
for (const [list, more, sign] of [
  [
    undefined,
    { "project-status": { status: "archived" } },
    "PyPI says that it is archived",
  ],
  [[], {}, "it has no files"],
  [[{ "upload-time": OLD, yanked: "broken" }], {}, "its author withdrew it"],
  [
    [{ "upload-time": OLD, yanked: true }, { "upload-time": OLD }],
    {},
    undefined,
  ],
]) {
  const table = { [pypi("a")]: files("a", list, more) };
  assert.equal(await signs("pypi", table, ["a"]), sign);
}
assert.equal(
  await one("pypi", { [pypi("a")]: files("a", [{}]) }, ["a"]),
  "exists: exists, its age is unknown",
);
const module = {
  [goProxy("h.test/a/v6/@latest")]: { Version: "v6.0.0" },
  [goProxy("h.test/a/v6/@v/v6.0.0.mod")]: "// Deprecated: no.\nmodule a\n",
  [goProxy("h.test/a/@v/list")]: "v1.10.0\nv1.2.0\n",
  [goProxy("h.test/a/@v/v1.2.0.info")]: { Time: OLD },
};
assert.equal(
  await one("go", module, ["h.test/a/v6"]),
  "look: exists, 2554 days old. LOOK: its author marked it as deprecated",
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
// `go get` takes a package inside a module, and a module can be only a host. The registry confirms only the module.
for (const [at, name] of [
  ["h.test/x/sync", "h.test/x/sync/errgroup/inside"],
  ["h.test", "h.test/blob"],
]) {
  assert.equal(
    await one(
      "go",
      {
        [goProxy(`${at}/@latest`)]: { Version: "v0.1.0" },
        [goProxy(`${at}/@v/list`)]: "v0.1.0",
        [goProxy(`${at}/@v/v0.1.0.info`)]: { Time: OLD },
      },
      [name],
    ),
    `module: ${at} exists, 2554 days old`,
  );
}
assert.match(
  await one("go", { [goProxy("h.test/x/@latest")]: 500 }, ["h.test/x/y"]),
  /^unknown/,
);
const banned = [
  { reason: "Use PyJWT", pypi: ["python-jose"] },
  { reason: "Use b", modules: ["h.test/a"] },
];
assert.match(
  await signs(
    "pypi",
    { [pypi("python-jose")]: files("python-jose") },
    ["Python_Jose"],
    banned,
  ),
  /the blueprint does not recommend it \(Use PyJWT\)/,
);
for (const name of ["h.test/a/v6", "h.test/a/v6/request"])
  assert.match(await signs("go", module, [name], banned), /\(Use b\)/);

// The answers keep the order of the names, and few are asked at the same time.
{
  const names = Array.from({ length: 30 }, (_, index) => `p${index}`);
  let now = 0;
  let most = 0;
  globalThis.fetch = async (url) => {
    most = Math.max(most, (now += 1));
    await new Promise((done) =>
      setTimeout(done, 30 - Number(url.match(/\d+$/)[0])),
    );
    now -= 1;
    return Response.json(release(url.split("/").at(-1)));
  };
  const answers = await lookUp("npm", names, [], NOW);
  assert.deepEqual(
    answers.map(({ name }) => name),
    names,
  );
  assert.equal(most, 6);
}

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
  if (url.includes("invented") || url.includes("inside")) return new Response("", { status: 404 });
  if (url.startsWith("https://proxy.golang.org")) return Response.json({ Version: "v1.0.0" });
  const name = url.split("/").at(-1);
  const deprecated = name === "old" ? "x" : undefined;
  return Response.json({ name, "dist-tags": { latest: "1.0.0" }, versions: { "1.0.0": { repository: "x", deprecated } }, time: { "1.0.0": "2020-01-01T00:00:00Z" } });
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
  result = run("package", "npm", "zod", "invented", "no-answer", "old");
  assert.equal(result.status, 1, "a missing name wins");
  // Each thing that is not good is in the last lines, also in a long list.
  assert.match(
    result.output,
    /Do not install: invented\.[^\n]*\nNot confirmed: no-answer\.[^\n]*\nRead the signs before you install: old\.\n$/,
  );
  assert.doesNotMatch(result.output, /not proved good/);
  result = run("package", "npm", "old", "no-answer");
  assert.equal(result.status, 2);
  result = run("package", "npm", "zod", "old");
  assert.equal(result.status, 3);
  result = run("package", "go", "h.test/module/inside");
  assert.equal(result.status, 3);
  assert.match(
    result.output,
    /Only the module is confirmed: h\.test\/module\/inside\.[^\n]*\n$/,
  );
  // A module with a sign keeps this line too.
  result = run("package", "go", "github.com/golang/mock/inside");
  assert.equal(result.status, 3);
  assert.match(result.output, /\nRead the signs [^\n]*\nOnly the module is /);
  result = run("package", "npm", "redux");
  assert.equal(result.status, 3);
  assert.match(result.output, /does not recommend it \(Use Zustand\)/);
  // One wrong word stops everything, so that no name leaves by accident.
  result = run("package", "npm", "zod", "../private");
  assert.deepEqual([result.status, result.asked], [2, ""]);
  for (const args of [
    ["package"],
    ["package", "npm"],
    ["package", "x", "y"],
    ["package", "toString", "y"],
  ]) {
    result = run(...args);
    assert.deepEqual([result.status, result.asked], [2, ""], args.join(" "));
    assert.match(result.output, /^Usage:/);
  }
  for (const args of [
    ["--help"],
    ["npm", "--help"],
    ["npm", "zod", "--help"],
  ]) {
    result = run("package", ...args);
    assert.deepEqual([result.status, result.asked], [0, ""], args.join(" "));
  }
  // Every other command is the checker, which uses no network.
  result = run("check", "--help");
  assert.match(result.output, /^Usage: stack-blueprint check/);
  assert.deepEqual([result.status, result.asked], [0, ""]);

  // What `npx` gets: the file of `bin`, and every file that the command reads. npm 11 answers with a list, and npm 12
  // with an object.
  const root = fileURLToPath(new URL("..", import.meta.url));
  const { bin } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const packed = spawnSync("npm", ["pack", "--dry-run", "--json"], {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  const paths = Object.values(JSON.parse(packed.stdout))[0].files.map(
    ({ path }) => path,
  );
  assert.equal(bin["stack-blueprint"], "scripts/cli.mjs");
  for (const path of [
    bin["stack-blueprint"],
    "scripts/ask-about-packages.mjs",
    "scripts/check-project-conformance.mjs",
    "scripts/lib/registries.mjs",
    "stack.yaml",
  ])
    assert.ok(paths.includes(path), `${path} is not in the package`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
console.log("Package command tests OK.");
