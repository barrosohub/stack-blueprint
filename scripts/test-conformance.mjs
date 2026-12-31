import assert from "node:assert/strict";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = resolve(
  root,
  "tests/fixtures/conformance/compliant-browser-app",
);
const rustFixture = resolve(
  root,
  "tests/fixtures/conformance/compliant-rust-api",
);
const goFixture = resolve(root, "tests/fixtures/conformance/compliant-go-api");
const pythonFixture = resolve(
  root,
  "tests/fixtures/conformance/compliant-python-api",
);
const { version } = JSON.parse(
  readFileSync(resolve(root, "package.json"), "utf8"),
);
const checker = resolve(root, "scripts/check-project-conformance.mjs");
const temporaryRoot = mkdtempSync(resolve(tmpdir(), "blueprint-conformance-"));
const cases = [];
const folders = new Set();
// Folders without permission, which must open again before they can be deleted.
const locked = [];

// "frontend.react" => the results that the cases saw: "pass", "fail".
const seen = new Map();

function requirementsOf(file) {
  const profile = readFileSync(resolve(root, "profiles", file), "utf8");
  return Object.values(JSON.parse(profile).requirements).flat();
}

// Each requirement of a profile needs a case where it passes and a case where it fails. One that cannot pass refuses
// every project, and one that cannot fail checks nothing.
function unproven() {
  return readdirSync(resolve(root, "profiles"))
    .filter((name) => name.endsWith(".json"))
    .flatMap(requirementsOf)
    .flatMap(({ id }) =>
      ["pass", "fail"]
        .filter((status) => !seen.get(id)?.has(status))
        .map((status) => `${id}: ${status}`),
    );
}

// After a wrong case, another checker can still wait for a pipe, and nothing else ends it.
const running = new Set();
process.on("exit", () => {
  for (const child of running) child.kill("SIGKILL");
});

function run(project, flags, env, format) {
  return new Promise((done, fail) => {
    const child = spawn(
      process.execPath,
      [
        ...[checker, "check", "--project", project],
        ...(format ? ["--format", format] : []),
        ...flags,
      ],
      // A checker that waits for a file never ends.
      { env: { ...process.env, ...env }, timeout: 60_000 },
    );
    running.add(child);
    let output = "";
    let report = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
      report += chunk;
    });
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", fail);
    child.on("close", (status) => {
      running.delete(child);
      done({ status, output, report });
    });
  });
}

function checkFixture(
  source,
  name,
  mutate,
  expectedStatus,
  expectedText,
  { flags = [], env = {}, project: directory = ".", format = "json" } = {},
) {
  // A name such as `case/apps/web` puts the project inside `case`, and two cases can run at the same time.
  const [folder] = name.split("/");
  assert(!folders.has(folder), `two cases use the folder ${folder}`);
  folders.add(folder);
  cases.push(async () => {
    const project = resolve(temporaryRoot, name);
    cpSync(source, project, { recursive: true });
    mutate(project);
    const { status, output, report } = await run(
      resolve(project, directory),
      flags,
      env,
      format,
    );
    assert.equal(
      status,
      expectedStatus,
      `${name}: expected exit ${expectedStatus}\n${output}`,
    );
    assert.match(output, expectedText, name);
    if (!report.startsWith("{")) return;
    for (const { id, status } of JSON.parse(report).findings) {
      seen.set(id, (seen.get(id) ?? new Set()).add(status));
    }
  });
}

function check(name, mutate, expectedStatus, expectedText, flags = []) {
  checkFixture(fixture, name, mutate, expectedStatus, expectedText, { flags });
}

function checkRust(name, mutate, expectedStatus, expectedText, options) {
  checkFixture(
    rustFixture,
    `rust-${name}`,
    mutate,
    expectedStatus,
    expectedText,
    options,
  );
}

function checkGo(name, mutate, expectedStatus, expectedText, options) {
  checkFixture(
    goFixture,
    `go-${name}`,
    mutate,
    expectedStatus,
    expectedText,
    options,
  );
}

function checkPython(name, mutate, expectedStatus, expectedText, options) {
  checkFixture(
    pythonFixture,
    `python-${name}`,
    mutate,
    expectedStatus,
    expectedText,
    options,
  );
}

// Every case has its own project copy, so cases can run side by side.
async function runCases() {
  const queue = [...cases];
  await Promise.all(
    Array.from({ length: availableParallelism() }, async () => {
      while (queue.length > 0) await queue.shift()();
    }),
  );
}

try {
  const fixtureLock = readFileSync(resolve(fixture, "pnpm-lock.yaml"), "utf8");
  assert.match(fixtureLock, /react:\s*\n\s*specifier: 19\.3\.1/);
  assert.match(fixtureLock, /typescript:\s*\n\s*specifier: 7\.0\.2/);
  assert.match(fixtureLock, /vite:\s*\n\s*specifier: 8\.4\.1/);
  assert.match(fixtureLock, /vitest:\s*\n\s*specifier: 5\.1\.2/);

  const fixtureTsconfig = readFileSync(
    resolve(fixture, "tsconfig.json"),
    "utf8",
  );
  assert.match(fixtureTsconfig, /"types": \["vite\/client"\]/);
  assert.doesNotMatch(fixtureTsconfig, /"baseUrl"/);

  const fixtureVite = readFileSync(resolve(fixture, "vite.config.ts"), "utf8");
  assert.match(fixtureVite, /tsconfigPaths: true/);
  assert.match(fixtureVite, /sourcemap: false/);

  check("compliant", () => {}, 0, /"status": "pass"/);

  check(
    "invalid-waiver",
    (project) => {
      const path = resolve(project, "blueprint.config.json");
      const config = JSON.parse(readFileSync(path, "utf8"));
      config.waivers = [{ id: "core.react", expires: "9999-99-99" }];
      writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    },
    2,
    /Invalid consumer config/,
  );

  check(
    "duplicate-lockfiles",
    (project) =>
      writeFileSync(
        resolve(project, "package-lock.json"),
        '{"lockfileVersion": 3}\n',
      ),
    1,
    /frontend\.lockfile/,
  );

  check(
    "duplicate-yarn-lock",
    (project) =>
      writeFileSync(resolve(project, "yarn.lock"), "# yarn lockfile v1\n"),
    1,
    /frontend\.lockfile/,
  );

  check(
    "glob-e2e-pass",
    (project) =>
      renameSync(
        resolve(project, "e2e/smoke.spec.ts"),
        resolve(project, "e2e/primary-journey.spec.ts"),
      ),
    0,
    /"status": "pass"/,
  );

  check(
    "placeholder-e2e",
    (project) =>
      writeFileSync(resolve(project, "e2e/smoke.spec.ts"), "export {};\n"),
    1,
    /browser\.e2e-suite/,
  );

  check(
    "placeholder-playwright",
    (project) =>
      writeFileSync(
        resolve(project, "playwright.config.ts"),
        "export default {};\n",
      ),
    1,
    /browser\.playwright-config/,
  );

  check(
    "empty-evidence",
    (project) =>
      writeFileSync(resolve(project, "docs/browser-support.md"), "\n"),
    1,
    /browser\.support-policy/,
  );

  check(
    "banned-package-fail",
    (project) => {
      const pkgPath = resolve(project, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.dependencies.redux = "5.0.1";
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    },
    1,
    /core\.no-banned-packages/,
  );

  check(
    "banned-bundler-fail",
    (project) => {
      const pkgPath = resolve(project, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.devDependencies.webpack = "5.101.0";
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    },
    1,
    /core\.no-banned-packages/,
  );

  check(
    "banned-next-fail",
    (project) => {
      const pkgPath = resolve(project, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.dependencies.next = "16.0.0";
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    },
    1,
    /core\.no-banned-packages/,
  );

  check(
    "banned-package-waived",
    (project) => {
      const pkgPath = resolve(project, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.dependencies.redux = "5.0.1";
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

      const configPath = resolve(project, "blueprint.config.json");
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      config.waivers = [
        {
          id: "core.no-banned-packages",
          reason: "Incremental migration off Redux",
          owner: "frontend-platform",
          expires: "2099-12-31",
        },
      ];
      writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
    },
    0,
    /"status": "pass"/,
  );

  check(
    "outdated-major-fail",
    (project) => {
      const pkgPath = resolve(project, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.devDependencies.vitest = "4.1.10";
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    },
    1,
    /vitest@4\.1\.10 \(expected >=5\.0\.5 <6\.0\.0\)/,
  );

  for (const [name, specifier] of [
    ["latest", "latest"],
    ["dist-tag", "next"],
    ["wildcard", "*"],
    ["empty", ""],
  ]) {
    check(
      `unbounded-${name}-fail`,
      (project) => {
        const pkgPath = resolve(project, "package.json");
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
        pkg.dependencies.react = specifier;
        writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
      },
      1,
      /react@(?:latest|next|\*)? \(expected >=19\.2\.9 <20\.0\.0\)/,
    );
  }

  for (const [name, mutatePackage, status, expected] of [
    [
      "typescript-side-by-side-pass",
      (pkg) => {
        pkg.devDependencies["@typescript/native"] = "npm:typescript@^7.0.2";
        pkg.devDependencies.typescript = "npm:@typescript/typescript6@^6.0.2";
      },
      0,
      /"status": "pass"/,
    ],
    [
      "typescript-6-only-fail",
      (pkg) => {
        pkg.devDependencies.typescript = "npm:@typescript/typescript6@^6.0.2";
      },
      1,
      /frontend\.typescript/,
    ],
    [
      "aliased-latest-fail",
      (pkg) => {
        pkg.dependencies.react = "npm:react@latest";
      },
      1,
      /react@latest \(expected/,
    ],
    [
      "aliased-banned-package-fail",
      (pkg) => {
        pkg.dependencies.store = "npm:redux@5.0.1";
      },
      1,
      /redux@5\.0\.1/,
    ],
  ]) {
    check(
      name,
      (project) => {
        const pkgPath = resolve(project, "package.json");
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
        mutatePackage(pkg);
        writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
      },
      status,
      expected,
    );
  }

  for (const [name, specifier] of [
    ["workspace", "workspace:*"],
    ["git", "github:facebook/react"],
  ]) {
    check(
      `indirect-${name}-pass`,
      (project) => {
        const pkgPath = resolve(project, "package.json");
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
        pkg.dependencies.react = specifier;
        writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
      },
      0,
      /"status": "pass"/,
    );
  }

  check(
    "major-mismatch",
    (project) => {
      const configPath = resolve(project, "blueprint.config.json");
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      config.blueprint_version = "3.4.0";
      writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
    },
    2,
    new RegExp(
      `Consumer config targets blueprint 3\\.4\\.0; this checker supports ${version.replaceAll(".", "\\.")} .*migration-paths\\.md`,
    ),
  );

  check(
    "patch-drift-notice",
    (project) => {
      const configPath = resolve(project, "blueprint.config.json");
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      config.blueprint_version = "4.0.1";
      writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
    },
    0,
    /"version_notice"[\s\S]*"status": "pass"/,
  );

  function withConfig(changes, mutatePackage = () => {}) {
    return (project) => {
      const configPath = resolve(project, "blueprint.config.json");
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      writeFileSync(
        configPath,
        `${JSON.stringify({ ...config, ...changes }, null, 2)}\n`,
      );
      const pkgPath = resolve(project, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      mutatePackage(pkg);
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    };
  }

  function waiver(id) {
    return { id, reason: "Test", owner: "test", expires: "2099-12-31" };
  }

  const withoutReact = (pkg) => delete pkg.dependencies.react;

  check(
    "react-missing-fail",
    withConfig({}, withoutReact),
    1,
    /"id": "frontend\.react",\s*"severity": "error",\s*"status": "fail"/,
  );

  for (const id of ["core.react", "frontend.react"]) {
    check(
      `waiver-${id}`,
      withConfig({ waivers: [waiver(id)] }, withoutReact),
      0,
      /"id": "frontend\.react",\s*"severity": "error",\s*"status": "waived"/,
    );
  }

  check(
    "waiver-former-and-current-id",
    withConfig({ waivers: [waiver("core.react"), waiver("frontend.react")] }),
    2,
    /waiver IDs must be unique/,
  );

  check(
    "frontend-only-pass",
    withConfig({ profiles: ["frontend"] }),
    0,
    /"resolved_profiles": \[\s*"core",\s*"frontend"\s*\]/,
  );

  for (const id of ["core", "production-service"]) {
    check(
      `no-stack-${id}`,
      withConfig({ profiles: [id] }),
      2,
      /No stack profile selected; add one of: frontend[^\n]*do not add a profile/,
    );
  }

  check(
    "networked-shared-api",
    (project) => {
      const pkgPath = resolve(project, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.dependencies.zod = "4.6.7";
      pkg.dependencies["@tanstack/react-query"] = "5.108.6";
      pkg.devDependencies.msw = "3.0.9";
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

      const configPath = resolve(project, "blueprint.config.json");
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      config.profiles = ["browser-app", "networked-app"];
      writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

      mkdirSync(resolve(project, "src/shared/api"), { recursive: true });
      mkdirSync(resolve(project, "src/config"), { recursive: true });
      mkdirSync(resolve(project, "src/test/mocks"), { recursive: true });
      writeFileSync(
        resolve(project, "src/shared/api/request.ts"),
        "export async function request() { return null; }\n",
      );
      writeFileSync(
        resolve(project, "src/config/env.ts"),
        "export const env = {};\n",
      );
      writeFileSync(
        resolve(project, "src/test/mocks/handlers.ts"),
        "export const handlers = [];\n",
      );
    },
    0,
    /"status": "pass"/,
  );

  check(
    "cloudflare-worker-pass",
    (project) => {
      const pkgPath = resolve(project, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.devDependencies.wrangler = "4.171.0";
      pkg.devDependencies["@cloudflare/vite-plugin"] = "1.72.0";
      pkg.scripts.deploy = "wrangler deploy";
      pkg.scripts.preview = "wrangler preview";
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

      const configPath = resolve(project, "blueprint.config.json");
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      config.profiles = ["browser-app", "cloudflare-worker-app"];
      writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

      writeFileSync(
        resolve(project, "wrangler.jsonc"),
        '{\n  "name": "sample",\n  "compatibility_date": "2026-12-06",\n  "assets": { "directory": "./dist" }\n}\n',
      );
    },
    0,
    /"status": "pass"/,
  );

  check(
    "cloudflare-worker-missing-config",
    (project) => {
      const pkgPath = resolve(project, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.devDependencies.wrangler = "4.171.0";
      pkg.scripts.deploy = "wrangler deploy";
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

      const configPath = resolve(project, "blueprint.config.json");
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      config.profiles = ["browser-app", "cloudflare-worker-app"];
      writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
    },
    1,
    /cf\.wrangler-config/,
  );

  function decision(id) {
    return { id, reason: "Test", owner: "test", decided: "2026-12-24" };
  }

  check(
    "decision-does-not-expire",
    withConfig({ decisions: [decision("core.react")] }, withoutReact),
    0,
    /"decided": 1[\s\S]*"id": "frontend\.react",\s*"severity": "error",\s*"status": "decided"/,
  );

  check(
    "decision-and-waiver-conflict",
    withConfig({
      decisions: [decision("frontend.react")],
      waivers: [waiver("core.react")],
    }),
    2,
    /cannot have both a waiver and a decision/,
  );

  const BANNED = "core.no-banned-packages";
  const keep = (...packages) => ({ ...decision(BANNED), packages });
  const withPackages =
    (...names) =>
    (pkg) => {
      for (const name of names) pkg.dependencies[name] = "1.0.0";
    };
  const banned = (status, observed) =>
    new RegExp(
      `"id": "core\\.no-banned-packages",[^{]*"status": "${status}"[^{]*"observed": \\[?\\s*"${observed}"`,
    );
  for (const [name, config, installed, code, expected] of [
    [
      "kept",
      { decisions: [keep("redux", "next")] },
      ["redux", "next"],
      0,
      banned("decided", 'redux@1\\.0\\.0",\\s*"next@1\\.0\\.0'),
    ],
    [
      "kept-does-not-cover-another",
      { decisions: [keep("redux")] },
      ["redux", "moment"],
      1,
      banned("fail", "moment@1\\.0\\.0"),
    ],
    [
      "kept-with-a-waiver-for-another",
      { decisions: [keep("redux")], waivers: [waiver(BANNED)] },
      ["redux", "react-scripts"],
      0,
      /"id": "core\.no-banned-packages",[^{]*"status": "waived"[^{]*"observed": "react-scripts@1\.0\.0",\s*"kept": \[\s*"redux@1\.0\.0"\s*\],[^}]*\},\s*"decision": \{/,
    ],
    [
      "kept-with-an-old-waiver",
      {
        decisions: [keep("redux")],
        waivers: [{ ...waiver(BANNED), expires: "2020-01-01" }],
      },
      ["redux"],
      0,
      banned("decided", "redux@1\\.0\\.0"),
    ],
    [
      "kept-does-not-renew-a-waiver",
      {
        decisions: [keep("redux")],
        waivers: [{ ...waiver(BANNED), expires: "2020-01-01" }],
      },
      ["redux", "react-scripts"],
      1,
      banned("fail", "react-scripts@1\\.0\\.0"),
    ],
    [
      "kept-and-absent",
      { decisions: [keep("redux")] },
      [],
      0,
      /"id": "core\.no-banned-packages",[^{]*"status": "pass"/,
    ],
    [
      "kept-without-names",
      { decisions: [decision(BANNED)] },
      [],
      2,
      /needs packages, with the name of each one to keep/,
    ],
    [
      "kept-unsafe",
      { decisions: [keep("react-scripts")] },
      [],
      2,
      /react-scripts has a known defect or no maintainer/,
    ],
    [
      "kept-unknown",
      { decisions: [keep("left-pad")] },
      [],
      2,
      /left-pad is not a banned package\n/,
    ],
    [
      "kept-unsafe-by-the-name-of-the-technology",
      { decisions: [keep("Create-React-App")] },
      [],
      2,
      /Create-React-App has a known defect or no maintainer/,
    ],
    [
      "kept-without-a-package",
      { decisions: [keep("any (type)")] },
      [],
      2,
      /the checker does not look for any \(type\), so it needs no decision/,
    ],
    [
      "kept-by-the-name-of-the-technology",
      { decisions: [keep("next.js")] },
      [],
      2,
      /next\.js is the name of a technology\. Write its packages: next\n/,
    ],
    [
      "kept-twice",
      { decisions: [keep("redux"), keep("next")] },
      [],
      2,
      /IDs must be unique/,
    ],
    [
      "packages-in-another-decision",
      { decisions: [{ ...decision("frontend.react"), packages: ["redux"] }] },
      [],
      2,
      /only a decision for core\.no-banned-packages has packages/,
    ],
  ]) {
    check(
      `banned-${name}`,
      withConfig(config, withPackages(...installed)),
      code,
      expected,
    );
  }

  // The report for people shows it too.
  check(
    "banned-kept-in-markdown",
    withConfig(
      { decisions: [keep("redux")] },
      withPackages("redux", "react-scripts"),
    ),
    1,
    /\| fail \| error \| `core\.no-banned-packages` \| `core` \| react-scripts@1\.0\.0\. Kept by a decision: redux@1\.0\.0 \|/,
    ["--format", "markdown"],
  );

  // `unsafe` counts in every registry.
  for (const [checkIt, name] of [
    [checkRust, "chrono"],
    [checkGo, "github.com/dgrijalva/jwt-go"],
    [checkGo, "github.com/golang/protobuf"],
    [checkPython, "python-jose"],
  ]) {
    checkIt(
      `banned-kept-${name.replaceAll("/", "-")}`,
      (project) => {
        const path = resolve(project, "blueprint.config.json");
        const config = JSON.parse(readFileSync(path, "utf8"));
        config.decisions = [keep(name)];
        writeFileSync(path, JSON.stringify(config));
      },
      2,
      new RegExp(`${name} has a known defect or no maintainer`),
    );
  }

  // The decisions that guides/agent-consumption.md gives to a project that stays on webpack, with another test runner.
  const onWebpack =
    (...ids) =>
    (project) => {
      withConfig(
        {
          decisions: [
            keep("webpack", "jest", "redux"),
            ...ids.map((id) => decision(id)),
          ],
        },
        (pkg) => {
          delete pkg.devDependencies.vite;
          delete pkg.devDependencies.vitest;
          withPackages("webpack", "jest", "redux")(pkg);
        },
      )(project);
      rmSync(resolve(project, "vite.config.ts"));
      rmSync(resolve(project, "vitest.config.ts"));
    };
  check(
    "established-project-on-webpack",
    onWebpack(
      "frontend.vite",
      "frontend.vite-config",
      "frontend.vitest",
      "frontend.vitest-config",
    ),
    0,
    /"status": "pass"[\s\S]*"decided": 5\n/,
  );
  check(
    "established-project-without-a-decision",
    onWebpack("frontend.vite", "frontend.vite-config", "frontend.vitest"),
    1,
    /"id": "frontend\.vitest-config",[^{]*"status": "fail"/,
  );

  // A watched technology is only a warning, and a decision silences it.
  const withSurrealdb = (pkg) => (pkg.dependencies.surrealdb = "2.2.2");
  const watched = (warnings, status) =>
    new RegExp(
      `"status": "pass"[\\s\\S]*"score": 100[\\s\\S]*"warnings": ${warnings},[\\s\\S]*` +
        `"id": "core\\.watching-surrealdb",\\s*"severity": "warning",\\s*"status": "${status}"` +
        `[\\s\\S]*"observed": "surrealdb@[^"]*The license of the server forbids[^"]*See stack/databases\\.md`,
    );
  check(
    "watched-package-warns",
    withConfig({}, withSurrealdb),
    0,
    watched(1, "fail"),
  );
  check(
    "watched-package-decided",
    withConfig(
      { decisions: [decision("core.watching-surrealdb")] },
      withSurrealdb,
    ),
    0,
    watched(0, "decided"),
  );
  checkRust(
    "watched-crate-warns",
    (project) => {
      const path = resolve(project, "Cargo.toml");
      const text = readFileSync(path, "utf8");
      writeFileSync(
        path,
        text.replace("[dependencies]\n", '[dependencies]\nsurrealdb = "4"\n'),
      );
    },
    0,
    watched(1, "fail"),
  );
  checkGo(
    "watched-module-warns",
    (project) => {
      const path = resolve(project, "go.mod");
      const line = "\nrequire github.com/surrealdb/surrealdb.go/v2 v2.0.0\n";
      writeFileSync(path, `${readFileSync(path, "utf8")}${line}`);
    },
    0,
    /"warnings": 1,[\s\S]*"observed": "github\.com\/surrealdb\/surrealdb\.go@2/,
  );
  check(
    "watched-alias-warns",
    withConfig({}, (pkg) => (pkg.dependencies.db = "npm:surrealdb")),
    0,
    /"warnings": 1,[\s\S]*"id": "core\.watching-surrealdb"/,
  );
  check("nothing-watched", () => {}, 0, /^(?![\s\S]*core\.watching)/);

  for (const command of ["echo ok", "true", "exit 0", "echo 'no tests yet'"]) {
    check(
      `placeholder-script-${command.replaceAll(/\W+/g, "-")}`,
      withConfig({}, (pkg) => (pkg.scripts["test:unit"] = command)),
      1,
      /"id": "frontend\.script-unit",\s*"severity": "error",\s*"status": "fail"/,
    );
  }

  check(
    "script-with-echo-prefix-pass",
    withConfig({}, (pkg) => (pkg.scripts.lint = "echo linting && eslint .")),
    0,
    /"verification": "evidence-only"/,
  );

  // The app sits in <name>/apps/web and the only lockfile is in the root.
  const inMonorepo = (declaresWorkspace) => (project) => {
    const root = resolve(project, "../..");
    mkdirSync(resolve(root, ".git"));
    renameSync(
      resolve(project, "pnpm-lock.yaml"),
      resolve(root, "pnpm-lock.yaml"),
    );
    rmSync(resolve(project, "pnpm-workspace.yaml"));
    if (declaresWorkspace) {
      writeFileSync(
        resolve(root, "pnpm-workspace.yaml"),
        "packages:\n  - apps/*\n",
      );
    }
  };

  check("workspace-lockfile/apps/web", inMonorepo(true), 0, /"status": "pass"/);

  check(
    "unrelated-parent-lockfile/apps/web",
    inMonorepo(false),
    1,
    /"id": "frontend\.lockfile",\s*"severity": "error",\s*"status": "fail"/,
  );

  // npm is always available with Node.js, so these cases run real scripts.
  const useNpm = (scripts) => (project) => {
    rmSync(resolve(project, "pnpm-lock.yaml"));
    writeFileSync(resolve(project, "package-lock.json"), "{}\n");
    withConfig({}, (pkg) => Object.assign(pkg.scripts, scripts))(project);
  };
  const succeeds = 'node -e "process.exit(0)"';
  const passingScripts = {
    typecheck: succeeds,
    lint: succeeds,
    "test:unit": succeeds,
    build: succeeds,
    "test:e2e": 'node -e "process.exit(9)"',
  };

  check(
    "run-pass",
    useNpm(passingScripts),
    0,
    /"verification": "executed"[\s\S]*"checks_passed": 4,\s*"checks_failed": 0/,
    ["--run"],
  );

  check(
    "run-fail",
    useNpm({ ...passingScripts, build: 'node -e "process.exit(3)"' }),
    1,
    /"script": "build",[\s\S]*?"status": "fail",\s*"exit_code": 3/,
    ["--run"],
  );

  const edit = (path, from, to) => (project) => {
    const file = resolve(project, path);
    const content = readFileSync(file, "utf8");
    assert.ok(content.includes(from), `${path} has no ${from}`);
    writeFileSync(file, content.replace(from, to));
  };
  const all =
    (...mutations) =>
    (project) =>
      mutations.forEach((mutate) => mutate(project));
  const remove = (path) => (project) =>
    rmSync(resolve(project, path), { recursive: true });
  const write = (path, content) => (project) => {
    mkdirSync(dirname(resolve(project, path)), { recursive: true });
    writeFileSync(resolve(project, path), content);
  };
  const finding = (id, status) =>
    new RegExp(
      `"id": "${id.replaceAll(".", "\\.")}",\\s*"severity": "error",\\s*"status": "${status}"`,
    );

  // Cut from what each tool wrote for a root with React 18 and an app with React 19, where Vite has another name.
  // `place` is the folder of the app, or nothing when the app has its own lockfile.
  const lockfiles = {
    "pnpm-lock.yaml": (place, react) => `---
lockfileVersion: '9.0'

importers:

  .:
    packageManagerDependencies:
      pnpm:
        specifier: 12.29.0
        version: 12.29.0

---
lockfileVersion: '9.0'

importers:
${
  place &&
  `
  .:
    dependencies:
      react:
        specifier: ^18.0.0
        version: 18.3.1
`
}
  ${place || "."}:
    dependencies:
      react:
        specifier: ^19.0.0
        version: ${react}
    devDependencies:
      bundler:
        specifier: npm:vite@^8.0.0
        version: vite@8.4.6(yaml@2.9.1)

packages:

  react@${react}:
    resolution: {integrity: sha512-x}
`,
    "package-lock.json": (place, react) =>
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          ...(place && { "": { dependencies: { react: "^18.0.0" } } }),
          [place]: {
            dependencies: { react: "^19.0.0" },
            devDependencies: { bundler: "npm:vite@^8.0.0" },
          },
          ...(place && { "node_modules/react": { version: "18.3.1" } }),
          [`${place && `${place}/`}node_modules/react`]: { version: react },
          "node_modules/bundler": { name: "vite", version: "8.4.6" },
        },
      }),
    "yarn.lock": (place, react) => `# yarn lockfile v1


"bundler@npm:vite@^8.0.0":
  version "8.4.6"
  dependencies:
    postcss "^8.5.35"

react@^18.0.0:
  version "18.3.1"

react@^19.0.0, react@^19.0.1:
  version "${react}"
`,
    "yarn.lock (new)": (place, react) => `__metadata:
  version: 10

"bundler@npm:vite@^8.0.0":
  version: 8.4.6
  resolution: "vite@npm:8.4.6"

"react@npm:^18.0.0":
  version: 18.3.1

"react@npm:^19.0.0, react@npm:^19.0.1":
  version: ${react}
  resolution: "react@npm:${react}"
`,
    "bun.lock": (place, react) => `{
  "lockfileVersion": 2,
  "workspaces": {
    ${place && '"": { "name": "root", "dependencies": { "react": "^18.0.0", }, },'}
    "${place}": {
      "name": "web",
      "dependencies": {
        "react": "^19.0.0",
      },
      "devDependencies": { "bundler": "npm:vite@^8.0.0", },
    },
  },
  "packages": {
    "bundler": ["vite@8.4.6", "", {}, "sha512-x"],
    "react": ["react@${place ? "18.3.1" : react}", "", {}, "sha512-x"],
    ${place && `"web/react": ["react@${react}", "", {}, "sha512-x"],`}
  }
}
`,
  };
  const withRanges =
    (react = "^19.0.0") =>
    (project) =>
      withConfig({}, (pkg) => {
        pkg.dependencies.react = react;
        delete pkg.devDependencies.vite;
        pkg.devDependencies.bundler = "npm:vite@^8.0.0";
      })(project);
  const withLockfile = (tool, place, content) => (project) => {
    const folder = place ? resolve(project, "../..") : project;
    rmSync(resolve(project, "pnpm-lock.yaml"));
    if (place) {
      rmSync(resolve(project, "pnpm-workspace.yaml"));
      mkdirSync(resolve(folder, ".git"));
      writeFileSync(
        resolve(folder, "package.json"),
        '{ "workspaces": ["apps/*"] }\n',
      );
      writeFileSync(
        resolve(folder, "pnpm-workspace.yaml"),
        "packages:\n  - apps/*\n",
      );
    }
    writeFileSync(resolve(folder, tool.split(" ")[0]), content);
  };
  const reactFails = (observed) =>
    new RegExp(
      `"id": "frontend\\.react",\\s*"severity": "error",\\s*"status": "fail"[\\s\\S]*?"observed": "${observed.replaceAll(/[.^]/g, "\\$&")} \\(expected`,
    );
  for (const [tool, lockfile] of Object.entries(lockfiles)) {
    for (const place of ["", "apps/web"]) {
      const at = `${tool.replaceAll(/\W+/g, "-")}${place && `-workspace/${place}`}`;
      check(
        `installed-new-${at}`,
        all(withRanges(), withLockfile(tool, place, lockfile(place, "19.3.1"))),
        0,
        /"status": "pass"/,
      );
      check(
        `installed-old-${at}`,
        all(withRanges(), withLockfile(tool, place, lockfile(place, "19.1.0"))),
        1,
        reactFails("react@^19.0.0, installed 19.1.0"),
      );
    }
    // The range changed after the last install, so the lockfile describes another project.
    check(
      `lockfile-out-of-date-${tool.replaceAll(/\W+/g, "-")}`,
      all(
        withRanges("^19.1.0"),
        withLockfile(tool, "", lockfile("", "19.3.1")),
      ),
      1,
      reactFails("react@^19.1.0"),
    );
    // `latest` has no limit: the next install can bring any version.
    check(
      `installed-latest-${tool.replaceAll(/\W+/g, "-")}`,
      all(
        withRanges("latest"),
        withLockfile(
          tool,
          "",
          lockfile("", "19.3.1").replaceAll("^19.0.0", "latest"),
        ),
      ),
      1,
      reactFails("react@latest"),
    );
    check(
      `broken-lockfile-${tool.replaceAll(/\W+/g, "-")}`,
      all(withRanges(), withLockfile(tool, "", "importers:\n  [{\n")),
      1,
      reactFails("react@^19.0.0"),
    );
  }
  // A tag with a number is not a range, and `*` in a range has no limit.
  for (const [name, specifier] of [
    ["tag", "19-x-y"],
    ["old-tag", "next-19"],
    ["no-limit", "^19.0.0 || *"],
    ["range-or-tag", "^19.0.0 || latest"],
  ]) {
    check(
      `installed-with-${name}`,
      all(
        withRanges(specifier),
        withLockfile(
          "package-lock.json",
          "",
          lockfiles["package-lock.json"]("", "19.3.1").replaceAll(
            "^19.0.0",
            specifier,
          ),
        ),
      ),
      1,
      finding("frontend.react", "fail"),
    );
  }
  // The profile asks for another lockfile, but this one still says what is installed.
  check(
    "installed-new-shrinkwrap",
    all(
      withRanges(),
      withLockfile(
        "npm-shrinkwrap.json",
        "",
        lockfiles["package-lock.json"]("", "19.3.1"),
      ),
    ),
    1,
    finding("frontend.react", "pass"),
  );
  // Yarn starts a line with `?` when the ranges have more than 1,024 characters.
  const manyRanges = Array.from(
    { length: 70 },
    (_, i) => `react@npm:^19.0.${i}`,
  );
  check(
    "installed-new-yarn-long-line",
    all(
      withRanges(),
      withLockfile(
        "yarn.lock (new)",
        "",
        lockfiles["yarn.lock (new)"]("", "19.3.1").replace(
          /^"react@npm:\^19.*$/m,
          `? "${manyRanges.join(", ")}"\n:`,
        ),
      ),
    ),
    0,
    /"status": "pass"/,
  );
  // The part of another project is not read, and pnpm puts some names in quotes.
  check(
    "installed-new-pnpm-only-this-project/apps/web",
    all(
      withRanges(),
      withLockfile(
        "pnpm-lock.yaml",
        "apps/web",
        lockfiles["pnpm-lock.yaml"]("apps/web", "19.3.1")
          .replace("  apps/web:", "  'apps/web':")
          .replace("\npackages:", "\n  apps/other:\n    [{\n\npackages:"),
      ),
    ),
    0,
    /"status": "pass"/,
  );
  check(
    "installed-version-of-another-type",
    all(
      withRanges(),
      withLockfile(
        "package-lock.json",
        "",
        lockfiles["package-lock.json"]("", ["19.3.1"]),
      ),
    ),
    1,
    reactFails("react@^19.0.0"),
  );
  for (const tool of ["pnpm-lock.yaml", "yarn.lock"]) {
    check(
      `broken-lockfile-conflict-${tool.replaceAll(/\W+/g, "-")}`,
      all(
        withRanges(),
        withLockfile(
          tool,
          "",
          `${lockfiles[tool]("", "19.3.1")}\n<<<<<<< HEAD\n=======\n>>>>>>> other\n`,
        ),
      ),
      1,
      reactFails("react@^19.0.0"),
    );
  }
  for (const [other, content] of [
    ["bun.lock", lockfiles["bun.lock"]("", "19.1.0")],
    ["bun.lockb", "binary"],
    ["npm-shrinkwrap.json", lockfiles["package-lock.json"]("", "19.1.0")],
  ]) {
    check(
      `two-lockfiles-${other.replaceAll(/\W+/g, "-")}`,
      all(
        withRanges(),
        withLockfile(
          "package-lock.json",
          "",
          lockfiles["package-lock.json"]("", "19.3.1"),
        ),
        write(other, content),
      ),
      1,
      reactFails("react@^19.0.0"),
    );
  }
  // npm ignores a lockfile that is left in a member of a workspace.
  check(
    "two-lockfiles-in-a-workspace/apps/web",
    all(
      withRanges(),
      withLockfile(
        "package-lock.json",
        "apps/web",
        lockfiles["package-lock.json"]("apps/web", "19.1.0"),
      ),
      write("package-lock.json", lockfiles["package-lock.json"]("", "19.3.1")),
    ),
    1,
    reactFails("react@^19.0.0"),
  );
  // On Windows, only an administrator can make a link.
  if (process.platform !== "win32") {
    check(
      "lockfile-out-of-the-project",
      all(
        withRanges(),
        withLockfile(
          "package-lock.json",
          "",
          lockfiles["package-lock.json"]("", "19.3.1"),
        ),
        (project) => {
          const path = resolve(project, "package-lock.json");
          renameSync(path, resolve(temporaryRoot, "elsewhere.json"));
          symlinkSync(resolve(temporaryRoot, "elsewhere.json"), path);
        },
      ),
      1,
      reactFails("react@^19.0.0"),
    );
  }
  check(
    "lockfile-out-of-size",
    all(
      withRanges(),
      withLockfile(
        "package-lock.json",
        "",
        lockfiles["package-lock.json"]("", "19.3.1") + " ".repeat(50_000_000),
      ),
    ),
    1,
    reactFails("react@^19.0.0"),
  );
  // Many projects name their unit tests `test`.
  const unitTests = (scripts) =>
    withConfig({}, (pkg) => {
      delete pkg.scripts["test:unit"];
      Object.assign(pkg.scripts, scripts);
    });
  check(
    "script-test-pass",
    unitTests({ test: "vitest run" }),
    0,
    /"observed": "test: vitest run"/,
  );
  for (const [name, command] of [
    ["missing", undefined],
    ["empty", "echo ok"],
    ["npm-init", 'echo "Error: no test specified" && exit 1'],
    ["playwright", "playwright test"],
    ["also-browser", "vitest run && playwright test"],
    ["browser-mode", "vitest run --browser"],
    ["other-script", "npm run test:all"],
    ["also-other-script", "vitest run && npm run test:all"],
    ["unknown-program", "node scripts/test.js"],
    ["printed", "echo vitest"],
    ["watch", "jest --watch"],
    ["watch-command", "vitest watch"],
    ["watch-short", "mocha -w"],
  ]) {
    check(
      `script-test-${name}-fail`,
      unitTests({ test: command }),
      1,
      finding("frontend.script-unit", "fail"),
    );
  }
  check(
    "script-test-browser-before-fail",
    unitTests({ test: "vitest run", pretest: "playwright install" }),
    1,
    finding("frontend.script-unit", "fail"),
  );
  check(
    "script-test-says-why",
    unitTests({ test: "playwright test" }),
    1,
    /"observed": "test: playwright test \(does not show/,
  );
  for (const [name, command] of [
    ["workers", "jest -w 4"],
    ["no-watch", "vitest --watch=false"],
    ["without-e2e", "vitest run --exclude e2e/**"],
    ["after-types", "tsc --noEmit && npx --yes vitest run"],
    ["variable", "NODE_ENV=test node --import tsx --test"],
    ["path", "node --no-warnings node_modules/jest/bin/jest.js"],
    ["bun", "bun test"],
  ]) {
    check(
      `script-test-${name}-pass`,
      unitTests({ test: command }),
      0,
      finding("frontend.script-unit", "pass"),
    );
  }
  const npmScripts = (scripts) => (project) => {
    useNpm(passingScripts)(project);
    withConfig({}, (pkg) => {
      delete pkg.scripts["test:unit"];
      Object.assign(pkg.scripts, scripts);
    })(project);
  };
  const nodeTest = "node --test unit.mjs";
  check(
    "run-test-pass",
    all(npmScripts({ test: nodeTest }), write("unit.mjs", "")),
    0,
    /"checks_passed": 4,\s*"checks_failed": 0[\s\S]*"script": "test",/,
    ["--run"],
  );
  check(
    "run-test-fail",
    all(npmScripts({ test: nodeTest }), write("unit.mjs", "throw 1;")),
    1,
    /"checks_passed": 3,\s*"checks_failed": 1[\s\S]*"script": "test",/,
    ["--run"],
  );
  check(
    "run-never-starts-a-browser",
    npmScripts({ test: 'node -e "process.exit(9)" playwright' }),
    1,
    /"checks_passed": 3,\s*"checks_failed": 0/,
    ["--run"],
  );
  // A project that has no unit tests, and said so, passed before `test` was accepted.
  for (const [kind, exception] of [
    ["decisions", decision],
    ["waivers", waiver],
  ]) {
    check(
      `run-never-starts-with-${kind}`,
      all(
        npmScripts({ test: nodeTest }),
        write("unit.mjs", "throw 1;"),
        withConfig({ [kind]: [exception("frontend.script-unit")] }),
      ),
      0,
      /"checks_passed": 3,\s*"checks_failed": 0/,
      ["--run"],
    );
  }
  check(
    "run-unit-before-test",
    all(
      npmScripts({ "test:unit": succeeds, test: nodeTest }),
      write("unit.mjs", "throw 1;"),
    ),
    0,
    /"checks_passed": 4,\s*"checks_failed": 0[\s\S]*"script": "test:unit",/,
    ["--run"],
  );

  checkRust("compliant", () => {}, 0, /"status": "pass"/);

  check(
    "config-without-waivers",
    withConfig({ waivers: undefined }),
    0,
    /"status": "pass"/,
  );

  check(
    "frontend-ignores-cargo",
    write(
      "Cargo.toml",
      '[package]\nname = "tool"\n[dependencies]\nchrono = "0.4"\n',
    ),
    0,
    /"status": "pass"/,
  );

  // `--run` starts the scripts with pnpm, so a Makefile does not replace them.
  check(
    "script-only-in-makefile",
    all(
      withConfig({}, (pkg) => delete pkg.scripts.lint),
      write("Makefile", "lint:\n\toxlint\n"),
    ),
    1,
    finding("frontend.script-lint", "fail"),
  );

  checkRust(
    "toolchain-without-channel",
    write("rust-toolchain.toml", '[toolchain]\nprofile = "minimal"\n'),
    1,
    /toolchain\.channel = not set/,
  );

  for (const [name, path, from, to, id] of [
    ["channel-stable", "rust-toolchain.toml", "1.101.0", "stable", "toolchain"],
    [
      "channel-nightly",
      "rust-toolchain.toml",
      "1.101.0",
      "nightly-2026-12-01",
      "toolchain",
    ],
    ["channel-old", "rust-toolchain.toml", "1.101.0", "1.85.0", "toolchain"],
    ["old-edition", "Cargo.toml", '"2024"', '"2021"', "edition"],
    ["unsafe-denied", "Cargo.toml", '"forbid"', '"deny"', "unsafe-code"],
    ["clippy-comment", "justfile", "cargo clippy", "# cargo clippy", "clippy"],
    ["deny-printed", "justfile", "cargo deny", "echo cargo deny", "deny"],
    [
      "format-writes",
      "justfile",
      "cargo fmt --all --check",
      "cargo fmt --all",
      "format",
    ],
    ["no-doctest", "justfile", "--doc", "--lib", "doctest"],
    ["cargo-test", "justfile", "cargo nextest run", "cargo test", "test"],
  ]) {
    checkRust(name, edit(path, from, to), 1, finding(`rust.${id}`, "fail"));
  }

  checkRust(
    "lint-table",
    edit("Cargo.toml", '"forbid"', '{ level = "forbid", priority = 1 }'),
    0,
    finding("rust.unsafe-code", "pass"),
  );

  checkRust(
    "no-lockfile",
    remove("Cargo.lock"),
    1,
    finding("rust.lockfile", "fail"),
  );

  checkRust(
    "invalid-toml",
    write("Cargo.toml", "[package\n"),
    2,
    /Invalid TOML in .*Cargo\.toml/,
  );

  // The lockfile decides the version, not the shorter range in the manifest.
  checkRust(
    "manifest-range",
    edit("Cargo.toml", 'axum = "0.8.9"', 'axum = "0.8"'),
    0,
    finding("rust-api.framework", "pass"),
  );

  checkRust(
    "locked-old-axum",
    edit(
      "Cargo.lock",
      'name = "axum"\nversion = "0.8.9"',
      'name = "axum"\nversion = "0.7.9"',
    ),
    1,
    /axum@0\.7\.9 \(expected >=0\.8\.0 <0\.9\.0\)/,
  );

  checkRust(
    "renamed-crate",
    edit(
      "Cargo.toml",
      'axum = "0.8.9"',
      'web = { package = "axum", version = "0.8" }',
    ),
    0,
    finding("rust-api.framework", "pass"),
  );

  checkRust(
    "alternative-framework",
    all(
      edit("Cargo.toml", 'axum = "0.8.9"', 'actix-web = "4.25.0"'),
      remove("Cargo.lock"),
    ),
    1,
    finding("rust-api.framework", "pass"),
  );

  checkRust(
    "banned-crate",
    edit(
      "Cargo.toml",
      "[dev-dependencies]",
      '[dev-dependencies]\nchrono = "0.4"',
    ),
    1,
    /"id": "core\.no-banned-packages",[\s\S]*?"observed": "chrono@0\.4"/,
  );

  checkRust(
    "binary-only",
    all(remove("src/lib.rs"), edit("justfile", "--doc", "--lib")),
    0,
    /^(?![\s\S]*rust\.doctest)[\s\S]*"status": "pass"/,
  );

  checkRust(
    "checks-in-ci",
    all(
      remove("justfile"),
      write(
        ".github/workflows/rust.yml",
        [
          "- run: cargo fmt --all --check",
          "- run: cargo clippy -- -D warnings",
          "- run: |",
          "    cargo nextest run \\",
          "      --locked",
          "    cargo test \\",
          "      --doc",
          "- uses: EmbarkStudios/cargo-deny-action@v2",
        ].join("\n"),
      ),
    ),
    0,
    /"status": "pass"/,
  );

  // Cargo copies sources under target/ when it packages a crate.
  checkRust(
    "ignores-target",
    all(
      remove("tests"),
      write(
        "target/CACHEDIR.TAG",
        "Signature: 8a477f597d28d172789f06886806bc55\n",
      ),
      write("target/package/api/tests/health.rs", "#[test]\nfn ok() {}\n"),
    ),
    1,
    finding("rust-api.integration-tests", "fail"),
  );

  const production = edit(
    "blueprint.config.json",
    '"rust-api"',
    '"rust-api", "production-service"',
  );
  checkRust(
    "ci-recipe",
    production,
    1,
    finding("production.script-ci", "pass"),
  );
  // A missing threat model is a warning, and an empty file is not a threat model.
  checkRust(
    "threat-model",
    all(
      production,
      write(
        "THREAT-MODEL.md",
        "## Principals\n\n- P1 A visitor without an account\n",
      ),
    ),
    1,
    /"id": "production\.threat-model",\s*"severity": "warning",\s*"status": "pass"/,
  );
  checkRust(
    "threat-model-empty",
    all(production, write("THREAT-MODEL.md", "# Threat model\n")),
    1,
    /"id": "production\.threat-model",\s*"severity": "warning",\s*"status": "fail"/,
  );
  checkRust(
    "ci-recipe-placeholder",
    all(
      production,
      edit("justfile", "ci: format clippy test deny", "ci:\n    @echo ok"),
    ),
    1,
    finding("production.script-ci", "fail"),
  );

  // A package.json that only pins Wrangler does not hide the recipes.
  checkRust(
    "ci-recipe-with-package-json",
    all(
      production,
      write("package.json", '{ "devDependencies": { "wrangler": "4.173.1" } }'),
    ),
    1,
    finding("production.script-ci", "pass"),
  );
  const miseTasks = (ci) =>
    write(
      "mise.toml",
      [
        "[tasks]",
        'format = "cargo fmt --all --check"',
        'test = ["cargo nextest run", "cargo test --doc"]',
        "[tasks.clippy]",
        'run = "cargo clippy -- -D warnings"',
        "[tasks.deny]",
        'run = "cargo deny check"',
        "[tasks.ci]",
        ci,
      ].join("\n"),
    );
  checkRust(
    "mise-tasks",
    all(remove("justfile"), miseTasks('depends = ["format", "test"]')),
    0,
    /"status": "pass"/,
  );
  for (const [name, ci, status] of [
    ["depends", 'depends = ["format", "clippy", "test", "deny"]', "pass"],
    ["steps", 'run = [{ tasks = ["format", "test"] }]', "pass"],
    ["placeholder", 'run = "echo ok"', "fail"],
  ]) {
    checkRust(
      `mise-ci-${name}`,
      all(production, remove("justfile"), miseTasks(ci)),
      1,
      finding("production.script-ci", status),
    );
  }

  // The crate sits in <name>/apps/api, and nothing declares a workspace.
  const rootWorkflow = (project) => {
    const repository = resolve(project, "../..");
    mkdirSync(resolve(repository, ".git"));
    renameSync(resolve(project, "justfile"), resolve(repository, "justfile"));
    write(
      ".github/workflows/ci.yml",
      "on: pull_request\njobs:\n  check:\n    steps:\n      - run: just format clippy test deny\n",
    )(repository);
    write(
      "RELEASE.md",
      "# Release\n\nAna starts the release, and reads the log.\n",
    )(repository);
  };
  checkRust("root-ci/apps/api", rootWorkflow, 0, /"status": "pass"/);
  for (const id of ["ci", "release-runbook"]) {
    checkRust(
      `root-${id}-production/apps/api`,
      all(production, rootWorkflow),
      1,
      finding(`production.${id}`, "pass"),
    );
  }

  // A Cargo workspace keeps shared settings, and the lockfile, in its root.
  const toWorkspace = (project) => {
    const member = resolve(project, "crates/api");
    mkdirSync(member, { recursive: true });
    for (const name of ["src", "tests", "Cargo.toml"]) {
      renameSync(resolve(project, name), resolve(member, name));
    }
    all(
      edit(
        "crates/api/Cargo.toml",
        'edition = "2024"',
        "edition.workspace = true",
      ),
      edit(
        "crates/api/Cargo.toml",
        'axum = "0.8.9"',
        "axum = { workspace = true }",
      ),
      edit(
        "crates/api/Cargo.toml",
        '[lints.rust]\nunsafe_code = "forbid"',
        "[lints]\nworkspace = true",
      ),
      write(
        "Cargo.toml",
        [
          "[workspace]",
          'resolver = "3"',
          'members = ["crates/*"]',
          "[workspace.package]",
          'edition = "2024"',
          "[workspace.dependencies]",
          'axum = "0.8.9"',
          "[workspace.lints.rust]",
          'unsafe_code = "forbid"',
        ].join("\n"),
      ),
    )(project);
  };
  checkRust("workspace-root", toWorkspace, 0, /"status": "pass"/);

  checkRust(
    "workspace-member",
    all(toWorkspace, (project) => {
      mkdirSync(resolve(project, ".git"));
      renameSync(
        resolve(project, "blueprint.config.json"),
        resolve(project, "crates/api/blueprint.config.json"),
      );
    }),
    0,
    /"status": "pass"/,
    { project: "crates/api" },
  );

  checkRust(
    "workspace-crate-without-lints",
    all(
      toWorkspace,
      write(
        "crates/worker/Cargo.toml",
        '[package]\nname = "worker"\nedition.workspace = true\n',
      ),
    ),
    1,
    /unsafe_code = not set \(worker\)/,
  );

  checkGo("compliant", () => {}, 0, /"status": "pass"/);
  for (const [name, path, from, to, id] of [
    ["old-version", "go.mod", "go 1.27.5", "go 1.24.0", "go.toolchain"],
    ["old-patch", "go.mod", "go 1.27.5", "go 1.26.1", "go.toolchain"],
    ["no-race", "justfile", " -race", "", "go.test"],
    [
      "lint-comment",
      "justfile",
      "    golangci-lint run",
      "    # golangci-lint run",
      "go.lint",
    ],
    [
      "no-scan",
      "justfile",
      "go tool govulncheck",
      "go vet",
      "go.vulnerabilities",
    ],
    [
      "no-time-limit",
      "cmd/api/main.go",
      "ReadHeaderTimeout: 5 * time.Second,",
      "",
      "go-api.server-limits",
    ],
    ["other-logs", "cmd/api/main.go", '"log/slog"', '"log"', "go-api.logs"],
  ]) {
    checkGo(name, edit(path, from, to), 1, finding(id, "fail"));
  }
  checkGo("no-module", remove("go.mod"), 1, finding("go.module", "fail"));
  // An old `go` line with a newer toolchain builds with the newer one.
  checkGo(
    "toolchain-line",
    edit("go.mod", "go 1.27.5", "go 1.24.0\n\ntoolchain go1.27.5"),
    0,
    finding("go.toolchain", "pass"),
  );
  // The fixture has golang/protobuf as an indirect module, which it did not choose.
  checkGo(
    "banned-module",
    edit("go.mod", " v1.5.4 // indirect", " v1.5.4"),
    1,
    /"observed": "github\.com\/golang\/protobuf@1\.5\.4"/,
  );
  const addToModule = (line) => edit("go.mod", "\ntool ", `\n${line}\n\ntool `);
  for (const [name, line, observed] of [
    [
      "banned-major-version",
      "require github.com/dgrijalva/jwt-go/v4 v4.0.0-preview1",
      "github.com/dgrijalva/jwt-go/v4@4.0.0-preview1",
    ],
    [
      "banned-without-space",
      "require(\n\tgithub.com/golang/mock v1.6.0\n)",
      "github.com/golang/mock@1.6.0",
    ],
    [
      "banned-quoted",
      'require "github.com/golang/mock" v1.6.0',
      "github.com/golang/mock@1.6.0",
    ],
    [
      "banned-replacement",
      "require go.uber.org/mock v0.6.0\n\nreplace go.uber.org/mock => github.com/golang/mock v1.6.0",
      "github.com/golang/mock@1.6.0",
    ],
  ]) {
    checkGo(
      name,
      addToModule(line),
      1,
      new RegExp(`"observed": "${observed}"`),
    );
  }
  checkGo(
    "banned-and-replaced",
    addToModule(
      "require github.com/dgrijalva/jwt-go v3.2.0+incompatible\n\nreplace github.com/dgrijalva/jwt-go => github.com/golang-jwt/jwt v3.2.2+incompatible",
    ),
    0,
    finding("core.no-banned-packages", "pass"),
  );
  checkGo(
    "module-without-name",
    edit("go.mod", "module example.com/api", ""),
    2,
    /go\.mod names no module/,
  );
  // The copies of `go mod vendor` prove nothing about the project.
  checkGo(
    "vendor-is-not-evidence",
    all(
      edit("cmd/api/main.go", "ReadHeaderTimeout: 5 * time.Second,", ""),
      write("vendor/modules.txt", "# example.com/other v1.0.0\n"),
      write("vendor/example.com/other/main.go", "// ReadHeaderTimeout\n"),
    ),
    1,
    finding("go-api.server-limits", "fail"),
  );
  checkGo(
    "checks-in-taskfile",
    all(
      remove("justfile"),
      write(
        "Taskfile.yml",
        [
          "tasks:",
          "  check:",
          "    cmds:",
          "      - golangci-lint --verbose run",
          "      - go test -race ./...",
          "      - govulncheck ./...",
        ].join("\n"),
      ),
    ),
    0,
    /"status": "pass"/,
  );
  for (const [name, from, to, id, status] of [
    ["test-in-variable", "go test", "$(GO) test", "go.test", "pass"],
    ["test-race-off", " -race", " -race=false", "go.test", "fail"],
    ["gotestsum", "go test -race", "gotestsum -- -race", "go.test", "pass"],
    // kubebuilder writes this Makefile for every operator.
    [
      "lint-in-variable",
      "golangci-lint run",
      '"$(GOLANGCI_LINT)" run --fix',
      "go.lint",
      "pass",
    ],
    [
      "lint-with-flags",
      "golangci-lint run",
      "golangci-lint --verbose -c .golangci.yml run",
      "go.lint",
      "pass",
    ],
    [
      "lint-only-installed",
      "golangci-lint run",
      "install golangci-lint and run the tests",
      "go.lint",
      "fail",
    ],
  ]) {
    checkGo(
      name,
      edit("justfile", from, to),
      status === "pass" ? 0 : 1,
      finding(id, status),
    );
  }
  checkGo(
    "taskfile-description",
    all(
      remove("justfile"),
      write(
        "Taskfile.yml",
        "tasks:\n  check:\n    desc: golangci-lint run, go test -race ./..., and govulncheck\n",
      ),
    ),
    1,
    finding("go.lint", "fail"),
  );
  // Go ignores this replacement, because the project uses another version.
  checkGo(
    "banned-with-unused-replacement",
    addToModule(
      "require github.com/dgrijalva/jwt-go v3.2.0+incompatible\n\nreplace github.com/dgrijalva/jwt-go v3.1.0+incompatible => github.com/golang-jwt/jwt v3.2.2+incompatible",
    ),
    1,
    finding("core.no-banned-packages", "fail"),
  );
  checkGo(
    "older-toolchain-line",
    edit("go.mod", "go 1.27.5", "go 1.27.5\n\ntoolchain go1.26.1"),
    0,
    finding("go.toolchain", "pass"),
  );
  checkGo(
    "checks-in-ci",
    all(
      remove("justfile"),
      write(
        ".github/workflows/ci.yml",
        [
          "- uses: golangci/golangci-lint-action@v10",
          "- run: go test -race ./...",
          "- uses: golang/govulncheck-action@v1",
        ].join("\n"),
      ),
    ),
    0,
    /"status": "pass"/,
  );
  checkGo(
    "workspace",
    all(
      write("go.work", "go 1.27.5\n\nuse (\n\t.\n\t./tools // generators\n)\n"),
      write("tools/go.mod", "module example.com/tools\n\ngo 1.23.0\n"),
    ),
    1,
    /go = 1\.23\.0 \(example\.com\/tools\)/,
  );
  // Go ignores a module in the root that the workspace does not use.
  checkGo(
    "workspace-without-the-root",
    all(
      edit("go.mod", "go 1.27.5", "go 1.24.0"),
      write("go.work", "go 1.27.5\n\nuse ./worker\n"),
      write("worker/go.mod", "module example.com/worker\n\ngo 1.27.5\n"),
    ),
    0,
    finding("go.toolchain", "pass"),
  );
  check(
    "frontend-ignores-go",
    write(
      "go.mod",
      "module example.com/tool\n\ngo 1.20\n\nrequire github.com/golang/mock v1.6.0\n",
    ),
    0,
    /"status": "pass"/,
  );

  // A stand-in for cargo, because these cases test the checker, not the crates.
  const fakeCargo = (failing) => (project) => {
    mkdirSync(resolve(project, "bin"));
    writeFileSync(
      resolve(project, "bin/cargo"),
      `#!/bin/sh\n[ "$1" = "${failing}" ] && exit 3\nexit 0\n`,
      { mode: 0o755 },
    );
  };
  const withFakeCargo = (name) => ({
    flags: ["--run"],
    env: {
      PATH: `${resolve(temporaryRoot, `rust-${name}`, "bin")}:${process.env.PATH}`,
    },
  });
  checkRust(
    "run-pass",
    fakeCargo(),
    0,
    /"checks_passed": 5,\s*"checks_failed": 0/,
    withFakeCargo("run-pass"),
  );
  checkRust(
    "run-fail",
    fakeCargo("deny"),
    1,
    /"script": "rust:deny",\s*"command": "cargo deny check",\s*"status": "fail",\s*"exit_code": 3/,
    withFakeCargo("run-fail"),
  );
  checkRust("run-without-cargo", () => {}, 1, /Could not start cargo/, {
    flags: ["--run"],
    env: { PATH: temporaryRoot },
  });

  // Stand-ins for go and golangci-lint. They write what they were asked to run, and where.
  const fakeGo = (failing) => (project) => {
    mkdirSync(resolve(project, "bin"));
    for (const name of ["go", "golangci-lint"]) {
      writeFileSync(
        resolve(project, "bin", name),
        `#!/bin/sh\necho "ran ${name} $* in \${PWD##*/}"\n[ "$1" = "${failing}" ] && exit 3\nexit 0\n`,
        { mode: 0o755 },
      );
    }
  };
  const withFakeGo = (name) => ({
    flags: ["--run"],
    env: {
      PATH: `${resolve(temporaryRoot, `go-${name}`, "bin")}:${process.env.PATH}`,
    },
  });
  checkGo(
    "run-pass",
    fakeGo(),
    0,
    /ran go tool govulncheck \.\/\.\.\. in[^]*"checks_passed": 3,\s*"checks_failed": 0/,
    withFakeGo("run-pass"),
  );
  checkGo(
    "run-fail",
    fakeGo("test"),
    1,
    /"script": "go:test",\s*"command": "go test -race \.\/\.\.\.",\s*"status": "fail",\s*"exit_code": 3/,
    withFakeGo("run-fail"),
  );
  // Without a `tool` line, `go tool govulncheck` does not exist.
  checkGo(
    "run-scan-without-tool",
    all(edit("go.mod", "tool golang.org/x/vuln/cmd/govulncheck", ""), fakeGo()),
    0,
    /ran go run golang\.org\/x\/vuln\/cmd\/govulncheck@v[\d.]+ \.\/\.\.\. in/,
    withFakeGo("run-scan-without-tool"),
  );
  checkGo(
    "run-workspace",
    all(
      write("go.work", "go 1.27.5\n\nuse (\n\t.\n\t./worker\n\t./tools\n)\n"),
      write("worker/go.mod", "module example.com/worker\n\ngo 1.27.5\n"),
      write("worker/main.go", "package main\n\nfunc main() {}\n"),
      // This module only lists tools, and has no code to check.
      write("tools/go.mod", "module example.com/tools\n\ngo 1.27.5\n"),
      fakeGo(),
    ),
    0,
    /ran go test -race \.\/\.\.\. in worker[^]*"checks_passed": 6/,
    withFakeGo("run-workspace"),
  );

  checkPython("compliant", () => {}, 0, /"status": "pass"/);
  const requires = (range) =>
    edit("pyproject.toml", '"==3.14.*"', `"${range}"`);
  for (const [name, mutate, status, observed] of [
    ["old", requires(">=3.10"), "fail", "3.10.0"],
    ["upper-first", requires("<4,>=3.12.4"), "pass", "3.12.4"],
    ["compatible", requires("~=3.9"), "fail", "3.9.0"],
    // The version that runs counts, and not the oldest one that also works.
    [
      "pinned",
      all(requires(">=3.10"), write(".python-version", "3.14\n")),
      "pass",
      "3.14.0",
    ],
    [
      "pinned-old",
      write(".python-version", "cpython-3.9.21\n"),
      "fail",
      "3.9.21",
    ],
    [
      "poetry",
      write(
        "pyproject.toml",
        '[tool.poetry]\nname = "api"\n\n[tool.poetry.dependencies]\npython = "^3.10"\n',
      ),
      "fail",
      "3.10.0",
    ],
    [
      "pinned-with-a-comment",
      write(".python-version", "# Not 3.9 any more\n3.14\n"),
      "pass",
      "3.14.0",
    ],
    [
      "poetry-table",
      write(
        "pyproject.toml",
        '[tool.poetry]\nname = "api"\n\n[tool.poetry.dependencies]\npython = { version = "^3.12" }\n',
      ),
      "pass",
      "3.12.0",
    ],
  ]) {
    checkPython(
      `version-${name}`,
      mutate,
      status === "pass" ? 0 : 1,
      new RegExp(
        `${finding("python.toolchain", status).source}[^}]*requires-python = ${observed.replaceAll(".", "\\.")} \\(api\\)`,
      ),
    );
  }
  checkPython(
    "without-pyproject",
    remove("pyproject.toml"),
    1,
    finding("python.project", "fail"),
  );
  checkPython(
    "without-lockfile",
    remove("uv.lock"),
    1,
    finding("python.lockfile", "fail"),
  );
  checkPython(
    "lockfile-of-poetry",
    all(remove("uv.lock"), write("poetry.lock", "package = []\n")),
    0,
    finding("python.lockfile", "pass"),
  );
  const jose = '[[package]]\nname = "python-jose"\nversion = "3.5.0"\n';
  const lockJose = edit("uv.lock", "[[package]]", `${jose}\n[[package]]`);
  const bannedJose = /"observed": "python-jose@3\.5\.0"/;
  for (const [name, from, to] of [
    [
      "dependency",
      '"structlog',
      '"Python_Jose[cryptography]>=3.5", "structlog',
    ],
    ["group", '"pytest', '"python.jose ; python_version > \'3\'", "pytest'],
    [
      "extra",
      "[dependency-groups]",
      '[project.optional-dependencies]\nlogin = ["python-jose"]\n\n[dependency-groups]',
    ],
    [
      "poetry",
      "[dependency-groups]",
      '[tool.poetry.group.main.dependencies]\npython-jose = "^3.5"\n\n[dependency-groups]',
    ],
    [
      "pdm",
      "[dependency-groups]",
      '[tool.pdm.dev-dependencies]\ntest = ["python-jose"]\n\n[dependency-groups]',
    ],
    [
      "hatch",
      "[dependency-groups]",
      '[tool.hatch.envs.default]\ndependencies = ["python-jose"]\n\n[dependency-groups]',
    ],
  ]) {
    checkPython(
      `banned-in-${name}`,
      all(edit("pyproject.toml", from, to), lockJose),
      1,
      bannedJose,
    );
  }
  checkPython(
    "banned-in-pylock",
    all(
      edit("pyproject.toml", '"structlog', '"python-jose", "structlog'),
      remove("uv.lock"),
      write("pylock.toml", jose.replace("package", "packages")),
    ),
    1,
    bannedJose,
  );
  // The package of another package: the project cannot remove it.
  checkPython(
    "banned-only-in-the-lock",
    lockJose,
    0,
    finding("core.no-banned-packages", "pass"),
  );
  checkPython(
    "watched",
    edit("pyproject.toml", '"structlog', '"semantica", "structlog'),
    0,
    /"id": "core\.watching-semantica",\s*"severity": "warning",\s*"status": "fail"/,
  );
  for (const [name, from, to, id, status] of [
    ["mypy", "ty check", "mypy src", "python.types", "pass"],
    ["ty-is-a-word", "uv run ty check", "party check", "python.types", "fail"],
    ["format-writes", "format --check", "format", "python.format", "fail"],
    ["other-linter", "ruff check", "flake8", "python.lint", "fail"],
    [
      "uv-audit",
      "uv run pip-audit --skip-editable",
      "uv --preview-features audit-command audit",
      "python.vulnerabilities",
      "pass",
    ],
    [
      "uv-lock",
      "uv run pip-audit --skip-editable",
      "uv lock --check",
      "python.vulnerabilities",
      "fail",
    ],
  ]) {
    checkPython(
      name,
      edit("justfile", from, to),
      status === "pass" ? 0 : 1,
      finding(id, status),
    );
  }
  checkPython(
    "checks-in-ci",
    all(
      remove("justfile"),
      write(
        ".github/workflows/ci.yml",
        [
          "- uses: astral-sh/ruff-action@v4",
          "- run: uvx ruff@0.17.8 format --check .",
          "- run: uv run ty check",
          "- run: uv run pytest",
          "- uses: pypa/gh-action-pip-audit@v1",
        ].join("\n"),
      ),
    ),
    0,
    /"status": "pass"/,
  );
  const instead = (...files) =>
    all(
      remove("justfile"),
      ...files.map(([path, lines]) => write(path, lines.join("\n"))),
    );
  const audit = "uvx pip-audit";
  // Each project runs the five checks in its own way.
  for (const [name, ...files] of [
    [
      "nox",
      [
        "noxfile.py",
        [
          "@nox.session",
          "def lint(session: nox.Session) -> None:",
          '    session.install("ruff")',
          '    session.run("ruff", "check")',
          "    session.run('ruff', 'format', '--check', '.')",
          '    session.run("mypy", "src")',
          '    session.run("python", "-m", "pytest")',
          "    session.run(",
          '        "pip-audit",',
          "    )",
        ],
      ],
    ],
    [
      "tox",
      [
        "tox.ini",
        [
          "[testenv]",
          "deps = -r requirements.txt",
          "commands =",
          "    ruff check",
          "    ruff format --check",
          "    mypy src",
          "    pytest",
          "    pip-audit",
        ],
      ],
    ],
    [
      "tox-toml",
      [
        "tox.toml",
        [
          "[env_run_base]",
          'commands = [["pytest", "tests"], ["pip-audit"]]',
          "[env.lint]",
          'commands = [["ruff", "check"], ["ruff", "format", "--check"], ["mypy", "src"]]',
        ],
      ],
    ],
    [
      "pre-commit",
      [
        ".pre-commit-config.yaml",
        [
          "repos:",
          "  - repo: https://github.com/astral-sh/ruff-pre-commit",
          "    hooks:",
          "      - id: ruff-check",
          "      - id: ruff-format",
          "  - repo: local",
          "    hooks:",
          "      - id: types",
          "        entry: uv run mypy src",
        ],
      ],
      [
        ".github/workflows/ci.yml",
        [
          "- run: uvx pre-commit run --all-files",
          "- run: uv run pytest",
          `- run: ${audit}`,
        ],
      ],
    ],
    [
      "gitlab",
      [
        ".gitlab-ci.yml",
        [
          "check:",
          "  script:",
          "    - ruff check && ruff format --check",
          "    - pip install mypy && mypy src",
          "    - python manage.py test",
          `    - ${audit}`,
        ],
      ],
    ],
    [
      "ruff-action",
      [
        ".github/workflows/ci.yml",
        [
          "- uses: astral-sh/ruff-action@v4",
          "- uses: astral-sh/ruff-action@v4",
          "  with:",
          "    args: 'format --check'",
          "- run: mypy src",
          "- run: pytest",
          `- run: ${audit}`,
        ],
      ],
    ],
  ]) {
    checkPython(`checks-in-${name}`, instead(...files), 0, /"status": "pass"/);
  }
  checkPython(
    "checks-in-poe",
    all(
      remove("justfile"),
      edit(
        "pyproject.toml",
        "[dependency-groups]",
        [
          "[tool.poe.tasks]",
          'lint = "ruff check"',
          'format.cmd = "ruff format --check"',
          'types = ["mypy", "src"]',
          'test.sequence = [{ cmd = "pytest" }, { cmd = "pip-audit" }]',
          "",
          "[dependency-groups]",
        ].join("\n"),
      ),
    ),
    0,
    /"status": "pass"/,
  );
  // These name a tool, and do not run it.
  for (const [name, ...files] of [
    [
      "installation",
      [
        ".github/workflows/ci.yml",
        [
          "- run: pip install ruff mypy pytest pip-audit",
          "- run: uv tool install mypy",
        ],
      ],
    ],
    [
      "step-name",
      [
        ".github/workflows/ci.yml",
        ["mypy:", "  steps:", "    - name: Run mypy", "      run: make all"],
      ],
    ],
    [
      "comment",
      [".github/workflows/ci.yml", ["- run: make all # ruff check, mypy"]],
    ],
    ["tox-deps", ["tox.ini", ["[testenv:mypy]", "deps =", "    mypy"]]],
    ["nox-install", ["noxfile.py", ['    session.install("mypy")']]],
    [
      "pre-commit-that-nobody-runs",
      [".pre-commit-config.yaml", ["- id: mypy"]],
      [".github/workflows/ci.yml", ["- run: make all"]],
    ],
  ]) {
    checkPython(
      `types-in-${name}`,
      instead(...files),
      1,
      finding("python.types", "fail"),
    );
  }
  checkPython(
    "types-in-a-help-text",
    all(
      edit("justfile", "uv run ty check", "true"),
      edit(
        "pyproject.toml",
        "[dependency-groups]",
        '[tool.poe.tasks]\nall = { cmd = "make", help = "Run mypy" }\n\n[dependency-groups]',
      ),
    ),
    1,
    finding("python.types", "fail"),
  );
  // A project that exists keeps its framework.
  for (const [name, app, test] of [
    [
      "flask",
      'app.config["MAX_CONTENT_LENGTH"] = 1024 * 1024',
      "client = create_app().test_client()",
    ],
    [
      "aiohttp",
      "app = web.Application()",
      "async def test_health(aiohttp_client):",
    ],
    [
      "django",
      "from django.urls import path",
      "@pytest.mark.django_db\ndef test_health(client):",
    ],
  ]) {
    checkPython(
      `framework-${name}`,
      all(
        write("src/api/app.py", `import structlog\n${app}\n`),
        write("tests/test_app.py", `${test}\n`),
      ),
      0,
      /"status": "pass"/,
    );
  }
  checkPython(
    "body-limit-in-a-comment",
    edit(
      "src/api/app.py",
      "max_body_size",
      "title='a')  # TODO: max_body_size",
    ),
    1,
    finding("python-api.body-limit", "fail"),
  );
  checkPython(
    "without-body-limit",
    edit("src/api/app.py", "max_body_size=1024 * 1024", ""),
    1,
    finding("python-api.body-limit", "fail"),
  );
  // The packages in a virtual environment prove nothing about the project.
  checkPython(
    "environment-is-not-evidence",
    all(
      edit("src/api/app.py", "max_body_size=1024 * 1024", ""),
      write("env/pyvenv.cfg", "home = /usr/bin\n"),
      write("env/lib/fastapi/applications.py", "max_body_size = None\n"),
    ),
    1,
    finding("python-api.body-limit", "fail"),
  );
  // The lockfile of a workspace is in its root, and each member has its own Python.
  const member =
    '[project]\nname = "worker"\nversion = "0.1.0"\nrequires-python = ">=3.10"\n';
  checkPython(
    "workspace",
    all(
      edit(
        "pyproject.toml",
        "[dependency-groups]",
        '[tool.uv.workspace]\nmembers = ["packages/*"]\nexclude = ["packages/old"]\n\n[dependency-groups]',
      ),
      write("packages/worker/pyproject.toml", member),
      write("packages/old/pyproject.toml", member.replace("worker", "old")),
    ),
    1,
    /"observed": "project\.requires-python = 3\.10\.0 \(worker\)"/,
  );
  checkPython(
    "workspace-member",
    (project) => {
      const api = resolve(project, "apps/api");
      mkdirSync(api, { recursive: true });
      for (const name of readdirSync(project)) {
        if (name === "apps" || name === "uv.lock") continue;
        renameSync(resolve(project, name), resolve(api, name));
      }
      mkdirSync(resolve(project, ".git"));
      writeFileSync(
        resolve(project, "pyproject.toml"),
        '[tool.uv.workspace]\nmembers = ["apps/*"]\n',
      );
    },
    0,
    finding("python.lockfile", "pass"),
    { project: "apps/api" },
  );
  check(
    "frontend-ignores-python",
    write(
      "pyproject.toml",
      '[project]\nname = "scripts"\nrequires-python = ">=3.8"\ndependencies = ["python-jose"]\n',
    ),
    0,
    /"status": "pass"/,
  );

  const fakeUv = (failing) => (project) => {
    mkdirSync(resolve(project, "bin"));
    writeFileSync(
      resolve(project, "bin/uv"),
      `#!/bin/sh\n[ "$3" = "${failing}" ] && exit 3\nexit 0\n`,
      { mode: 0o755 },
    );
  };
  const withFakeUv = (name) => ({
    flags: ["--run"],
    env: {
      PATH: `${resolve(temporaryRoot, `python-${name}`, "bin")}:${process.env.PATH}`,
    },
  });
  checkPython(
    "run-pass",
    fakeUv(),
    0,
    /"checks_passed": 5,\s*"checks_failed": 0/,
    withFakeUv("run-pass"),
  );
  checkPython(
    "run-fail",
    fakeUv("ty"),
    1,
    /"script": "python:types",\s*"command": "uv run --locked ty check",\s*"status": "fail",\s*"exit_code": 3/,
    withFakeUv("run-fail"),
  );

  // A rule of the checker for each of these cases. Before them, all could break together, and every test passed.
  const [major, minor] = version.split(".").map(Number);
  const react = (specifier) =>
    withConfig({}, (pkg) => (pkg.dependencies.react = specifier));
  const expiredWaiver = { ...waiver("frontend.react"), expires: "2020-01-01" };
  check(
    "expired-waiver-fail",
    withConfig({ waivers: [expiredWaiver] }, withoutReact),
    1,
    new RegExp(
      `${finding("frontend.react", "fail").source}[^}]*"expired_waiver": true`,
    ),
  );
  for (const [name, specifier, status] of [
    ["first-version", "19.2.9", "pass"],
    ["prerelease-of-the-first-version", "19.2.9-rc.1", "fail"],
    ["next-major", "20.0.0", "fail"],
  ]) {
    check(
      `react-${name}`,
      react(specifier),
      status === "pass" ? 0 : 1,
      finding("frontend.react", status),
    );
  }
  check(
    "config-of-a-newer-minor",
    withConfig({ blueprint_version: `${major}.${minor + 1}.0` }),
    2,
    /Consumer config targets blueprint/,
  );
  // A library asks the application for React.
  check(
    "peer-dependency-pass",
    withConfig({}, (pkg) => {
      pkg.peerDependencies = { react: pkg.dependencies.react };
      delete pkg.dependencies.react;
    }),
    0,
    finding("frontend.react", "pass"),
  );
  check(
    "score-counts-failures",
    withConfig({}, withoutReact),
    1,
    /"score": \d\d,/,
  );
  check(
    "other-config",
    (project) => {
      withConfig(
        { waivers: [waiver("frontend.react")] },
        withoutReact,
      )(project);
      renameSync(
        resolve(project, "blueprint.config.json"),
        resolve(project, "other.json"),
      );
      write("blueprint.config.json", "{}\n")(project);
    },
    0,
    finding("frontend.react", "waived"),
    ["--config", "other.json"],
  );
  // npm, Yarn, and Bun name their workspaces in package.json.
  check(
    "package-json-workspace/apps/web",
    all(inMonorepo(false), (project) =>
      write(
        "package.json",
        '{ "workspaces": ["apps/*"] }\n',
      )(resolve(project, "../..")),
    ),
    0,
    finding("frontend.lockfile", "pass"),
  );
  for (const [manager, lockfile] of [
    ["yarn", "yarn.lock"],
    ["bun", "bun.lock"],
    ["bun", "bun.lockb"],
  ]) {
    checkFixture(
      fixture,
      `run-with-${lockfile}`,
      all(remove("pnpm-lock.yaml"), write(lockfile, "# lockfile\n")),
      1,
      new RegExp(`Running ${manager} run typecheck`),
      { flags: ["--run"], env: { PATH: temporaryRoot } },
    );
  }

  const append = (path, text) => (project) =>
    write(
      path,
      `${readFileSync(resolve(project, path), "utf8")}\n${text}\n`,
    )(project);
  checkRust(
    "without-toolchain-file",
    remove("rust-toolchain.toml"),
    1,
    finding("rust.toolchain", "fail"),
  );
  for (const table of ["target.'cfg(unix)'.dependencies", "build-dependencies"])
    checkRust(
      `banned-in-${table.replaceAll(/\W+/g, "-")}`,
      append("Cargo.toml", `[${table}]\nchrono = "0.4"`),
      1,
      /"observed": "chrono@0\.4"/,
    );
  const oldCrate = '[package]\nname = "old"\nedition = "2018"\n';
  checkRust(
    "workspace-exclude",
    all(
      append(
        "Cargo.toml",
        '[workspace]\nmembers = ["crates/*"]\nexclude = ["crates/old"]',
      ),
      write("crates/old/Cargo.toml", oldCrate),
    ),
    0,
    finding("rust.edition", "pass"),
  );
  // Cargo makes this crate a member, although `members` does not name it.
  const withPathCrate = all(
    edit(
      "Cargo.toml",
      "[dependencies]\n",
      '[dependencies]\nold = { path = "old" }\n',
    ),
    append("Cargo.toml", "[workspace]"),
    write("old/Cargo.toml", oldCrate),
  );
  checkRust(
    "workspace-path-crate",
    withPathCrate,
    1,
    /package\.edition = 2018 \(old\)/,
  );
  checkRust(
    "checks-in-makefile",
    (project) =>
      renameSync(resolve(project, "justfile"), resolve(project, "Makefile")),
    0,
    /"status": "pass"/,
  );
  checkRust(
    "checks-in-shell-script",
    (project) => {
      const recipes = readFileSync(resolve(project, "justfile"), "utf8");
      write("scripts/ci.sh", recipes.replace(/^\s+/gm, ""))(project);
      remove("justfile")(project);
    },
    0,
    /"status": "pass"/,
  );
  checkPython(
    "installed-package-is-not-evidence",
    all(
      edit("src/api/app.py", "max_body_size=1024 * 1024", ""),
      write("node_modules/node-gyp/app.py", "max_body_size = 1\n"),
    ),
    1,
    finding("python-api.body-limit", "fail"),
  );
  checkPython(
    "banned-in-uv",
    all(
      append("pyproject.toml", '[tool.uv]\ndev-dependencies = ["python-jose"]'),
      lockJose,
    ),
    1,
    bannedJose,
  );

  // The report that people read, which is the default.
  const checkReport = (name, mutate, expectedStatus, expectedText, flags) =>
    checkFixture(
      fixture,
      `report-${name}`,
      mutate,
      expectedStatus,
      expectedText,
      { flags, format: null },
    );
  checkReport(
    "pass",
    () => {},
    0,
    /^- Status: \*\*PASS\*\*\n- Evidence score: \*\*100%\*\*[^]*^\| pass \| error \| `frontend\.react` \| `frontend` \| react \|$/m,
  );
  checkReport(
    "fail",
    react("18.3.1"),
    1,
    /^- Status: \*\*FAIL\*\*\n- Evidence score: \*\*\d\d%\*\*[^]* 1 failed, [^]*^\| fail \| error \| `frontend\.react` \| `frontend` \| react@18\.3\.1 \(expected >=19\.2\.9 <20\.0\.0\) \|$/m,
  );
  // What failed comes before the table, with the reason.
  checkReport(
    "problems-first",
    withConfig({}, (pkg) => {
      pkg.dependencies.react = "18.3.1";
      delete pkg.devDependencies.vitest;
    }),
    1,
    /^## What to correct\n\n- `frontend\.react`: React is installed\. Found: react@18\.3\.1 \(expected [^\n)]*\)\.\n- `frontend\.vitest`: Vitest is installed\. Found: nothing\. Expected: vitest \([^\n)]*\)\.\n[^]*^## All requirements$/m,
  );
  checkReport("no-problem", () => {}, 0, /^(?![^]*What to correct)/);
  checkReport(
    "missing",
    withConfig({}, withoutReact),
    1,
    /^\| fail \| error \| `frontend\.react` \| `frontend` \| react \(>=19\.2\.9 <20\.0\.0\) \|$/m,
  );
  checkReport(
    "waived",
    withConfig({ waivers: [waiver("frontend.react")] }, withoutReact),
    0,
    /^- Status: \*\*PASS\*\*[^]* 1 waived, [^]*^\| waived \| error \| `frontend\.react`(?![^\n]*expired)/m,
  );
  checkReport(
    "expired-waiver",
    withConfig({ waivers: [expiredWaiver] }, withoutReact),
    1,
    /^- Status: \*\*FAIL\*\*[^]* 0 waived, [^]*^\| fail \| error \| `frontend\.react` [^\n]* \(its waiver expired\) \|$/m,
  );
  checkReport(
    "run-fail",
    useNpm({ ...passingScripts, build: 'node -e "process.exit(3)" || exit 3' }),
    1,
    /^- Status: \*\*FAIL\*\*[^]*^- Executed checks: \*\*3 of 4 passed\*\*$[^]*^\| `build` \| fail \| `node -e "process\.exit\(3\)" \\\|\\\| exit 3` \|$/m,
    ["--run"],
  );
  // The text of a project adds no cell, no line, and no command of GitHub Actions.
  const hostile =
    "vitest a\\| b || true\n::error::forged\r\u001b[2K##[error]no";
  const harmless =
    "vitest a\\\\\\| b \\|\\| true ::error::forged [2K## [error]no";
  checkReport(
    "hostile-script",
    withConfig({}, (pkg) => (pkg.scripts["test:unit"] = hostile)),
    0,
    new RegExp(
      `^\\| pass \\| error \\| \`frontend\\.script-unit\` \\| \`frontend\` \\| test:unit: ${harmless.replaceAll(/[\\|[]/g, "\\$&")} \\|$`,
      "m",
    ),
  );

  check(
    "missing-config",
    remove("blueprint.config.json"),
    2,
    new RegExp(
      `Missing consumer config: [^]*"blueprint_version": "${version.replaceAll(".", "\\.")}",\\s*"profiles": \\[\\s*"frontend"\\s*\\][^]* one of these: frontend, go, python, rust\\.`,
    ),
  );
  check(
    "broken-package-json",
    write("package.json", "{ nope"),
    2,
    /Invalid JSON in \S+package\.json: /,
  );
  check(
    "byte-order-mark",
    (project) => {
      for (const path of ["package.json", "blueprint.config.json"]) {
        const text = readFileSync(resolve(project, path), "utf8");
        write(path, `\uFEFF${text}`)(project);
      }
    },
    0,
    /"status": "pass"/,
  );

  // A file that never ends, or that a link brings from outside the project. The case is never /dev/zero, because a
  // checker that reads it takes all the memory of the computer.
  if (process.platform !== "win32") {
    const pipe = (path) => (project) => {
      mkdirSync(dirname(resolve(project, path)), { recursive: true });
      rmSync(resolve(project, path), { force: true });
      execFileSync("mkfifo", [resolve(project, path)]);
    };
    const link = (path, target) => (project) => {
      mkdirSync(dirname(resolve(project, path)), { recursive: true });
      rmSync(resolve(project, path), { force: true });
      symlinkSync(target, resolve(project, path));
    };
    const listed = (path, reason) =>
      new RegExp(`"path": "${path}",\\s*"reason": "${reason}"`);
    const secret = resolve(temporaryRoot, "secret-of-another-project");
    writeFileSync(secret, "ci:\n    deploy --token hunter2\n");
    for (const path of ["justfile", ".github/workflows/ci.yml"]) {
      const name = path.replaceAll("/", "-");
      check(
        `pipe-${name}`,
        pipe(path),
        0,
        listed(path, "is not a normal file"),
      );
      check(
        `device-${name}`,
        link(path, "/dev/null"),
        0,
        listed(path, "is not a normal file"),
      );
      check(
        `link-outside-${name}`,
        all(
          withConfig({ profiles: ["browser-app", "production-service"] }),
          link(path, secret),
        ),
        1,
        new RegExp(
          `^(?![^]*hunter2)[^]*${listed(path, "is outside the project").source}`,
        ),
      );
    }
    check(
      "link-inside",
      all(
        withConfig({ profiles: ["browser-app", "production-service"] }),
        write("tools/just", "ci:\n    pnpm lint\n"),
        link("justfile", "tools/just"),
      ),
      1,
      finding("production.script-ci", "pass"),
    );
    // Without these files nobody can say what the project has, so the check stops.
    for (const path of ["package.json", "blueprint.config.json"]) {
      check(`pipe-${path}`, pipe(path), 2, /is not a normal file/);
      check(
        `link-outside-${path}`,
        link(path, secret),
        2,
        /^(?![^]*deploy)[^]*is outside the project/,
      );
    }
    checkRust(
      "pipe-Cargo.lock",
      pipe("Cargo.lock"),
      2,
      /Cargo\.lock is not a normal file/,
    );
    checkGo("pipe-go.mod", pipe("go.mod"), 2, /go\.mod is not a normal file/);
    checkPython(
      "pipe-python-version",
      pipe(".python-version"),
      2,
      /\.python-version is not a normal file/,
    );
  }

  // Windows has no such permissions, and an administrator can read everything.
  if (process.platform !== "win32" && process.getuid() !== 0) {
    const lock = (path) => (project) => {
      const folder = resolve(project, path);
      mkdirSync(folder, { recursive: true });
      chmodSync(folder, 0o000);
      locked.push(folder);
    };
    const skipped = (folder, id, status) =>
      new RegExp(
        `"path": "${folder}",\\s*"reason": "gives no permission to read it"[^]*${finding(id, status).source}`,
      );
    check(
      "locked-folder-pass",
      lock("data/postgres"),
      0,
      skipped("data/postgres", "frontend.react", "pass"),
    );
    checkReport(
      "locked-folder",
      lock("data/postgres"),
      0,
      /^- Status: \*\*PASS\*\*[^]*^- Not read, so what it has does not count: `data\/postgres` gives no permission to read it$/m,
    );
    for (const [folder, id] of [
      ["e2e", "browser.e2e-suite"],
      ["docs", "browser.support-policy"],
    ]) {
      check(
        `locked-evidence-${folder}`,
        lock(folder),
        1,
        skipped(folder, id, "fail"),
      );
    }
    checkRust(
      "locked-scripts",
      all(remove("justfile"), lock("scripts")),
      1,
      skipped("scripts", "rust.test", "fail"),
    );
    checkRust(
      "locked-folder-in-workspace",
      all(toWorkspace, lock("data")),
      0,
      skipped("data", "rust.unsafe-code", "pass"),
    );
    // Without these, a crate or a module that nobody can read would count as correct.
    for (const [name, mutate] of [
      ["crate", all(toWorkspace, lock("crates/worker"))],
      [
        "crates",
        all(
          append("Cargo.toml", '[workspace]\nmembers = ["crates/*"]'),
          lock("crates"),
        ),
      ],
      ["path-crate", all(withPathCrate, lock("old"))],
      ["library", lock("src")],
    ]) {
      checkRust(`locked-${name}`, mutate, 2, /(?:No permission|EACCES)/);
    }
    checkGo(
      "locked-module",
      all(
        write("go.work", "go 1.27.5\n\nuse (\n\t.\n\t./worker\n)\n"),
        lock("worker"),
      ),
      2,
      /EACCES/,
    );
    checkGo(
      "locked-code-of-a-module",
      all(
        write("go.work", "go 1.27.5\n\nuse (\n\t.\n\t./worker\n)\n"),
        write("worker/go.mod", "module example.com/worker\n\ngo 1.27.5\n"),
        lock("worker/cmd"),
      ),
      1,
      /"command": "go test -race \.\/\.\.\. \(in worker\)"/,
      { flags: ["--run"], env: { PATH: temporaryRoot } },
    );
    checkPython(
      "locked-project",
      all(
        append(
          "pyproject.toml",
          '[tool.uv.workspace]\nmembers = ["packages/**"]',
        ),
        lock("packages/team/worker"),
      ),
      2,
      /No permission to read packages\/team\/worker/,
    );
  }

  // The files that our pages name, and the versions of stack.yaml, for each profile on top of the frontend.
  const { design_system, forms, state, targets, test } = YAML.parse(
    readFileSync(resolve(root, "stack.yaml"), "utf8"),
  );
  const workers = targets.cloudflare_workers_static_assets;
  const storybook = test.component_platform.storybook.current;
  const page = "# Title\n\nWhat this project does, and who decides.\n";
  const additions = {
    "networked-app": {
      packages: {
        zod: forms.zod.current,
        "@tanstack/react-query": state.tanstack_query.current,
        msw: test.network_mocking.msw.current,
      },
      files: {
        "src/shared/api/client.ts": "export const get = fetch;\n",
        "src/config/env.ts": "export const env = {};\n",
        "src/test/mocks/handlers.ts": "export const handlers = [];\n",
      },
    },
    "cloudflare-worker-app": {
      packages: {
        wrangler: workers.tooling_current,
        "@cloudflare/vite-plugin": workers.vite_plugin_current,
      },
      scripts: { deploy: "wrangler deploy", preview: "wrangler preview" },
      files: {
        "wrangler.jsonc":
          '{ "compatibility_date": "2026-12-06", "assets": { "directory": "./dist" } }\n',
      },
    },
    "component-platform": {
      packages: {
        "@storybook/react-vite": storybook,
        "@storybook/addon-a11y": storybook,
      },
      scripts: { storybook: "storybook dev" },
      files: {
        ".storybook/main.ts": "export default {};\n",
        "src/button.stories.tsx": "export const Primary = {};\n",
        "docs/visual-testing.md": page,
      },
    },
    "design-system": {
      packages: { "@google/design.md": design_system.design_md.current },
      scripts: {
        "design:lint": "designmd lint DESIGN.md",
        "design:check": "pnpm design:lint && git diff --exit-code",
      },
      files: { "DESIGN.md": page, "src/app/design-tokens.css": "@theme {}\n" },
    },
    "electron-app": {
      packages: {
        electron: targets.electron.current,
        "@electron-forge/cli": targets.electron.forge_current,
      },
      scripts: { package: "electron-forge package" },
      files: {
        "forge.config.ts": "export default {};\n",
        "src/preload/index.ts": "export {};\n",
        "docs/electron-security.md": page,
      },
    },
    "tauri-app": {
      packages: {
        "@tauri-apps/cli": targets.tauri.current,
        "@tauri-apps/api": targets.tauri.api_current,
      },
      scripts: { tauri: "tauri" },
      files: {
        "src-tauri/tauri.conf.json": "{}\n",
        "src-tauri/Cargo.toml": '[package]\nname = "desktop"\n',
        "src-tauri/capabilities/default.json": "{}\n",
      },
    },
    pwa: {
      packages: { "vite-plugin-pwa": targets.pwa.current },
      files: {
        "vite.config.ts": "export default { plugins: [VitePWA()] };\n",
        "e2e/pwa.spec.ts": 'test("works offline", async () => {});\n',
        "docs/pwa-cache-policy.md": page,
      },
    },
    "production-service": {
      scripts: { ci: "pnpm lint && pnpm build" },
      files: {
        ".github/workflows/ci.yml":
          "on: pull_request\njobs:\n  check:\n    steps:\n      - run: pnpm run ci\n",
        "docs/performance-budgets.md": page,
        "docs/release-runbook.md": page,
        "docs/rollback-runbook.md": page,
        "docs/observability.md": page,
        "THREAT-MODEL.md": `## Principals\n\n- P1 A visitor without an account\n`,
      },
    },
  };
  // The files, packages, and scripts of a project, with nothing behind their names.
  const hollow = ({ packages = {}, scripts = {}, files }) => ({
    packages: Object.fromEntries(
      Object.keys(packages).map((name) => [name, "0.0.1"]),
    ),
    scripts: Object.fromEntries(
      Object.keys(scripts).map((name) => [name, "echo ok"]),
    ),
    files: Object.fromEntries(Object.keys(files).map((path) => [path, "\n"])),
  });
  const everyRequirement = (profile, status) => {
    const results = requirementsOf(`${profile}.json`).map(
      ({ id, severity }) =>
        `(?=[^]*"id": "${id.replaceAll(".", "\\.")}",\\s*"severity": "${severity}",\\s*"status": "${status}")`,
    );
    return new RegExp(`^${results.join("")}`);
  };
  for (const [id, addition] of Object.entries(additions)) {
    for (const [name, status, { packages, scripts, files }] of [
      ["complete", "pass", addition],
      ["hollow", "fail", hollow(addition)],
    ]) {
      check(
        `${name}-${id}`,
        all(
          withConfig({ profiles: ["browser-app", id] }, (pkg) => {
            Object.assign(pkg.devDependencies, packages);
            Object.assign(pkg.scripts, scripts);
          }),
          ...Object.entries(files).map(([path, text]) => write(path, text)),
        ),
        status === "pass" ? 0 : 1,
        everyRequirement(id, status),
      );
    }
  }
  check(
    "hollow-browser-app",
    (project) => {
      withConfig({}, (pkg) => {
        // This package needs no version, so it counts when it is there.
        delete pkg.devDependencies["@axe-core/playwright"];
        const { packages, scripts } = hollow({
          packages: { ...pkg.dependencies, ...pkg.devDependencies },
          scripts: pkg.scripts,
          files: {},
        });
        Object.assign(pkg, {
          dependencies: packages,
          devDependencies: {},
          scripts,
        });
      })(project);
      for (const { name, parentPath } of readdirSync(project, {
        recursive: true,
        withFileTypes: true,
      }).filter((entry) => entry.isFile())) {
        if (!/^(?:package|blueprint\.config)\.json$/.test(name))
          writeFileSync(resolve(parentPath, name), "\n");
      }
    },
    1,
    everyRequirement("browser-app", "fail"),
  );
  check(
    "without-package-json",
    remove("package.json"),
    1,
    finding("frontend.package-json", "fail"),
  );
  checkRust(
    "without-manifest",
    remove("Cargo.toml"),
    1,
    finding("rust.cargo-manifest", "fail"),
  );
  for (const [checkStack, path, id] of [
    [checkRust, "deny.toml", "rust.deny-config"],
    [checkGo, ".golangci.yml", "go.lint-config"],
    [checkGo, "internal/app/app_test.go", "go-api.integration-tests"],
    [checkPython, "src/api/app.py", "python-api.logs"],
    [checkPython, "tests/test_app.py", "python-api.integration-tests"],
  ]) {
    checkStack(`empty-${id}`, write(path, "\n"), 1, finding(id, "fail"));
  }
  for (const [crate, id] of [
    ["tokio", "rust-api.runtime"],
    ["tracing", "rust-api.tracing"],
  ]) {
    checkRust(
      `old-${crate}`,
      edit(
        "Cargo.lock",
        `name = "${crate}"\nversion = "`,
        `name = "${crate}"\nversion = "0.0.`,
      ),
      1,
      finding(id, "fail"),
    );
  }
  // Healthy projects that 4.8.1 refused, each with one that must still fail.
  const rename = (from, to) => (project) => {
    mkdirSync(dirname(resolve(project, to)), { recursive: true });
    renameSync(resolve(project, from), resolve(project, to));
  };
  for (const [designVersion, status] of [
    ["0.3.0", "fail"],
    ["0.4.0", "pass"],
    ["0.5.0", "pass"],
    ["0.6.0", "fail"],
  ]) {
    check(
      `healthy-design-${designVersion}`,
      all(
        withConfig({ profiles: ["design-system"] }, (pkg) => {
          pkg.devDependencies["@google/design.md"] = designVersion;
          pkg.scripts["design:lint"] = "designmd lint DESIGN.md";
          pkg.scripts["design:check"] = "pnpm design:lint";
        }),
        write("DESIGN.md", "# Design\n\nCalm, with one accent color.\n"),
        write("src/app/design-tokens.css", "@theme {}\n"),
      ),
      status === "pass" ? 0 : 1,
      finding("design.cli", status),
    );
  }

  for (const path of [
    "tests/example.spec.ts",
    "e2e/tests/smoke.spec.ts",
    "e2e/auth/login.spec.ts",
    "tests/e2e/login.test.ts",
  ]) {
    check(
      `healthy-e2e-${path.replaceAll("/", "-")}`,
      rename("e2e/smoke.spec.ts", path),
      0,
      finding("browser.e2e-suite", "pass"),
    );
  }
  for (const [name, text] of [
    ["unit", 'import { test } from "vitest";\ntest("adds", () => {});\n'],
    [
      "unit-with-comment",
      '// Not for @playwright/test.\nimport { test } from "vitest";\ntest("adds", () => {});\n',
    ],
    ["empty", 'import { expect } from "@playwright/test";\n'],
  ]) {
    check(
      `healthy-e2e-${name}-fail`,
      all(remove("e2e"), write("tests/sum.spec.ts", text)),
      1,
      finding("browser.e2e-suite", "fail"),
    );
  }
  // `finding` looks for an error, and both requirements of the PWA are errors.
  const pwa = withConfig({ profiles: ["pwa"] });
  check(
    "healthy-pwa-suite",
    all(pwa, rename("e2e/smoke.spec.ts", "tests/pwa.spec.ts")),
    1,
    finding("pwa.offline-suite", "pass"),
  );
  check(
    "healthy-pwa-suite-unit-fail",
    all(pwa, write("tests/pwa.spec.ts", 'import { test } from "vitest";\n')),
    1,
    finding("pwa.offline-suite", "fail"),
  );

  const configFiles = (extension) =>
    all(
      ...["vite", "vitest", "playwright"].map((tool) =>
        rename(`${tool}.config.ts`, `${tool}.config.${extension}`),
      ),
    );
  for (const extension of ["mts", "cts", "js", "mjs", "cjs"]) {
    // Either file is enough for Vitest, so each case has only one of the two.
    check(
      `healthy-config-${extension}`,
      all(configFiles(extension), remove(`vitest.config.${extension}`)),
      0,
      /"status": "pass"/,
    );
    check(
      `healthy-config-vitest-${extension}`,
      all(configFiles(extension), remove(`vite.config.${extension}`)),
      1,
      finding("frontend.vitest-config", "pass"),
    );
  }
  for (const id of [
    "frontend.vite-config",
    "frontend.vitest-config",
    "browser.playwright-config",
  ]) {
    check(
      `healthy-config-json-${id}-fail`,
      configFiles("json"),
      1,
      finding(id, "fail"),
    );
  }
  for (const [name, text, status] of [
    ["pass", "VitePWA()", "pass"],
    ["without-plugin-fail", "react()", "fail"],
  ]) {
    check(
      `healthy-pwa-manifest-${name}`,
      all(pwa, configFiles("mjs"), write("vite.config.mjs", text)),
      1,
      finding("pwa.manifest", status),
    );
  }

  const docTests = "cargo test --workspace --doc --locked";
  for (const [name, command, status] of [
    ["all", "cargo test --workspace --locked", "pass"],
    ["bare", "cargo test", "pass"],
    ["toolchain", "cargo +1.94.0 test --all-features", "pass"],
    ["harness", "cargo test --locked -- --test-threads=1", "pass"],
    ["next-command", "cargo test && cargo build --lib", "pass"],
    ["all-targets-fail", "cargo test --all-targets --locked", "fail"],
    ["one-target-fail", "cargo test --locked --test=health", "fail"],
    ["filter-fail", "cargo test health", "fail"],
    ["ignored-fail", "cargo test -- --ignored", "fail"],
    ["no-run-fail", "cargo test --locked --no-run", "fail"],
  ]) {
    checkRust(
      `healthy-doctest-${name}`,
      edit("justfile", docTests, command),
      status === "pass" ? 0 : 1,
      finding("rust.doctest", status),
    );
  }
  checkRust(
    "healthy-doctest-step-name-fail",
    all(
      edit("justfile", docTests, "cargo build"),
      write(
        ".github/workflows/ci.yml",
        "- name: Run cargo test\n  run: cargo test --lib\n",
      ),
    ),
    1,
    finding("rust.doctest", "fail"),
  );

  // Checks that run in another place than GitHub Actions or a justfile.
  const recipes = readFileSync(resolve(rustFixture, "justfile"), "utf8")
    .split("\n")
    .filter((line) => /^\s+\S/.test(line))
    .map((line) => line.trim());
  const checksIn = (path, before) =>
    all(
      remove("justfile"),
      write(path, recipes.map((line) => `${before}${line}\n`).join("")),
    );
  for (const path of [
    ".woodpecker.yml",
    ".woodpecker.yaml",
    ".woodpecker/ci.yaml",
    ".forgejo/workflows/ci.yml",
    ".gitea/workflows/ci.yml",
    ".circleci/config.yml",
    ".buildkite/pipeline.yml",
    ".cirrus.yml",
    ".drone.yml",
    ".travis.yml",
    "azure-pipelines.yml",
    "bitbucket-pipelines.yml",
    "Earthfile",
    "Jenkinsfile",
  ]) {
    const name = path.replaceAll("/", "-");
    checkRust(`ci-${name}`, checksIn(path, "  - "), 0, /"status": "pass"/);
  }
  checkRust(
    "ci-comment-in-Jenkinsfile",
    checksIn("Jenkinsfile", "  // "),
    1,
    finding("rust.clippy", "fail"),
  );
  checkRust(
    "ci-unknown-file",
    checksIn("docs/ci.yml", "  - "),
    1,
    finding("rust.clippy", "fail"),
  );

  // A program of the repository that starts the tools.
  const xtask = (command) =>
    all(
      remove("justfile"),
      write("ci.sh", "cargo xtask\n"),
      write(".gitlab-ci.yml", command),
      write(
        "xtask/src/main.rs",
        `fn main() {\n${recipes
          .map((line) => {
            const [program, ...words] = line.split(" ");
            return `    run(Command::new("${program}").args([${words.map((word) => `"${word}"`).join(", ")}]));\n`;
          })
          .join("")}}\n`,
      ),
    );
  for (const [name, command, status] of [
    ["alias", "check:\n  script:\n    - cargo xtask ci\n", "pass"],
    [
      "package",
      "check:\n  script: cargo run --locked -p xtask -- ci\n",
      "pass",
    ],
    ["not-started", "check:\n  script: cargo build\n", "fail"],
    ["other-program", "check:\n  script: cargo run -p xtask-old\n", "fail"],
  ]) {
    for (const id of ["rust.format", "rust.clippy", "rust.test"]) {
      checkRust(
        `xtask-${name}-${id}`,
        xtask(command),
        status === "pass" ? 0 : 1,
        finding(id, status),
      );
    }
  }
  const lintWith = (path, text) =>
    all(
      edit("justfile", "golangci-lint run", "go run ./tools/lint"),
      write(path, text),
    );
  const startsLint =
    'package main\n\nfunc main() {\n\texec.Command("golangci-lint", "run").Run()\n}\n';
  for (const [name, path, text, status] of [
    ["pass", "tools/lint/main.go", startsLint, "pass"],
    ["test-fail", "tools/lint/main_test.go", startsLint, "fail"],
    ["other-folder-fail", "tools/other/main.go", startsLint, "fail"],
    [
      "comment-fail",
      "tools/lint/main.go",
      '// exec.Command("golangci-lint", "run")\n',
      "fail",
    ],
  ]) {
    checkGo(
      `lint-in-a-program-${name}`,
      lintWith(path, text),
      status === "pass" ? 0 : 1,
      finding("go.lint", status),
    );
  }

  // The attribute covers one library or program, and the lints table covers all of them.
  const inCode = (...paths) =>
    all(
      edit("Cargo.toml", 'unsafe_code = "forbid"', ""),
      ...["src/lib.rs", "src/main.rs", "src/bin/tool.rs"].map((path) =>
        write(
          path,
          `${paths.includes(path) ? "#![forbid(missing_docs, unsafe_code)]" : "// #![forbid(unsafe_code)]"}\nfn x() {}\n`,
        ),
      ),
    );
  for (const [name, paths, status] of [
    ["each", ["src/lib.rs", "src/main.rs", "src/bin/tool.rs"], "pass"],
    ["not-lib", ["src/main.rs", "src/bin/tool.rs"], "fail"],
    ["not-main", ["src/lib.rs", "src/bin/tool.rs"], "fail"],
    ["not-bin", ["src/lib.rs", "src/main.rs"], "fail"],
  ]) {
    checkRust(
      `forbid-in-code-${name}`,
      inCode(...paths),
      status === "pass" ? 0 : 1,
      finding("rust.unsafe-code", status),
    );
  }
  checkRust(
    "forbid-in-code-without-code",
    all(edit("Cargo.toml", 'unsafe_code = "forbid"', ""), remove("src")),
    1,
    finding("rust.unsafe-code", "fail"),
  );

  // The tools in the root of a monorepo.
  const toolsInRoot = (tools) => (project) => {
    inMonorepo(true)(project);
    withConfig({}, (pkg) => {
      for (const name of Object.keys(tools)) delete pkg.devDependencies[name];
    })(project);
    write(
      "package.json",
      JSON.stringify({ private: true, devDependencies: tools }),
    )(resolve(project, "../.."));
  };
  check(
    "tools-in-root-pass/apps/web",
    toolsInRoot({ typescript: "7.0.2", vitest: "5.1.2" }),
    0,
    finding("frontend.vitest", "pass"),
  );
  check(
    "tools-in-root-old/apps/web",
    toolsInRoot({ vitest: "4.0.0" }),
    1,
    finding("frontend.vitest", "fail"),
  );
  check(
    "banned-in-root-is-not-of-this-project/apps/web",
    toolsInRoot({ vitest: "5.1.2", redux: "5.0.1" }),
    0,
    finding("core.no-banned-packages", "pass"),
  );

  // What a rule already did not allow, and the checker did not see.
  const react19 = (specifier) =>
    withConfig({}, (pkg) => (pkg.dependencies.react = specifier));
  const inCatalog = (specifier, path, text) =>
    all(react19(specifier), write(path, text));
  for (const [name, mutate, status] of [
    [
      "pnpm",
      inCatalog(
        "catalog:",
        "pnpm-workspace.yaml",
        "catalog:\n  react: ^19.3.0\n",
      ),
      "pass",
    ],
    [
      "pnpm-named",
      inCatalog(
        "catalog:ui",
        "pnpm-workspace.yaml",
        "catalogs:\n  ui:\n    react: 19.3.1\n",
      ),
      "pass",
    ],
    [
      "pnpm-default",
      inCatalog(
        "catalog:default",
        "pnpm-workspace.yaml",
        "catalog:\n  react: 19.3.1\n",
      ),
      "pass",
    ],
    [
      "yarn",
      inCatalog("catalog:", ".yarnrc.yml", "catalog:\n  react: 19.3.1\n"),
      "pass",
    ],
    [
      "bun",
      withConfig({}, (pkg) => {
        pkg.dependencies.react = "catalog:";
        pkg.workspaces = { packages: [], catalog: { react: "19.3.1" } };
      }),
      "pass",
    ],
    [
      "alias",
      inCatalog(
        "catalog:",
        "pnpm-workspace.yaml",
        "catalog:\n  react: npm:react@19.3.1\n",
      ),
      "pass",
    ],
    [
      "old-fail",
      inCatalog(
        "catalog:",
        "pnpm-workspace.yaml",
        "catalog:\n  react: ^18.3.1\n",
      ),
      "fail",
    ],
    [
      "other-name-fail",
      inCatalog(
        "catalog:ui",
        "pnpm-workspace.yaml",
        "catalog:\n  react: 19.3.1\n",
      ),
      "fail",
    ],
    ["without-entry-fail", react19("catalog:"), "fail"],
  ]) {
    check(
      `catalog-${name}`,
      mutate,
      status === "pass" ? 0 : 1,
      finding("frontend.react", status),
    );
  }
  check(
    "catalog-broken",
    inCatalog("catalog:", "pnpm-workspace.yaml", "catalog: [\n"),
    2,
    /Invalid YAML in \S+pnpm-workspace\.yaml/,
  );
  // Without a lockfile that knows the version, only the lowest version of the range counts.
  for (const [name, specifier, status] of [
    ["all-new", "^19.2.9 || ~19.3.0", "pass"],
    ["spaces", ">= 19.2.9 < 20", "pass"],
    ["limit-first", "<20 >=19.2.9", "pass"],
    ["one-old", ">=19.2.9 || ^17.0.0", "fail"],
    ["only-a-limit", "<19.9.0", "fail"],
    [
      "registry-file",
      "https://registry.npmjs.org/react/-/react-19.3.1.tgz",
      "pass",
    ],
    [
      "old-registry-file",
      "https://registry.npmjs.org/react/-/react-18.3.1.tgz",
      "fail",
    ],
  ]) {
    check(
      `range-${name}`,
      react19(specifier),
      status === "pass" ? 0 : 1,
      finding("frontend.react", status),
    );
  }
  check(
    "git-with-an-old-version-in-the-lockfile",
    all(
      react19("github:facebook/react#v18.3.1"),
      edit(
        "pnpm-lock.yaml",
        "specifier: 19.3.1\n        version: 19.3.1",
        "specifier: github:facebook/react#v18.3.1\n        version: 18.3.1",
      ),
    ),
    1,
    /"observed": "react@github:facebook\/react#v18\.3\.1, installed 18\.3\.1/,
  );

  // A banned package under another section, another name, or in another member.
  check(
    "banned-optional",
    withConfig({}, (pkg) => (pkg.optionalDependencies = { redux: "5.0.1" })),
    1,
    banned("fail", "redux@5\\.0\\.1"),
  );
  for (const [name, specifier, observed] of [
    [
      "file",
      "https://registry.npmjs.org/redux/-/redux-5.0.1.tgz",
      "redux@5\\.0\\.1",
    ],
    [
      "scoped-file",
      "https://npm.example.com/a/@reduxjs/toolkit/-/toolkit-2.0.0.tgz",
      "@reduxjs/toolkit@2\\.0\\.0",
    ],
    ["alias", "npm:@reduxjs/toolkit@2.0.0", "@reduxjs/toolkit@2\\.0\\.0"],
  ]) {
    check(
      `banned-other-name-${name}`,
      withConfig({}, (pkg) => (pkg.dependencies.store = specifier)),
      1,
      banned("fail", observed),
    );
  }
  const packageIn = (path, name) =>
    write(`${path}/package.json`, `{ "dependencies": { "${name}": "5.0.1" } }`);
  const inWorkspace = (...others) =>
    all(
      write(
        "pnpm-workspace.yaml",
        "packages:\n  - ./packages/*/\n  - '!packages/old'\n",
      ),
      ...others,
    );
  for (const [name, mutate, folder] of [
    ["pnpm", inWorkspace(packageIn("packages/ui", "redux")), "packages/ui"],
    [
      "npm",
      all(
        withConfig({}, (pkg) => (pkg.workspaces = ["packages/**"])),
        packageIn("packages/a/ui", "redux"),
      ),
      "packages/a/ui",
    ],
    [
      "yarn",
      all(
        withConfig({}, (pkg) => (pkg.workspaces = { packages: ["ui"] })),
        packageIn("ui", "redux"),
      ),
      "ui",
    ],
    ["excluded", inWorkspace(packageIn("packages/old", "redux")), null],
    ["not-a-member", inWorkspace(packageIn("examples/ui", "redux")), null],
    ["without-workspace", packageIn("packages/ui", "redux"), null],
    [
      "kept",
      inWorkspace(
        withConfig({ decisions: [keep("redux")] }),
        packageIn("packages/ui", "redux"),
      ),
      null,
    ],
    [
      "leaving",
      inWorkspace(
        withConfig({ waivers: [{ ...waiver(BANNED), packages: ["redux"] }] }),
        packageIn("packages/ui", "redux"),
      ),
      null,
    ],
  ]) {
    check(
      `banned-in-member-${name}`,
      mutate,
      0,
      folder
        ? new RegExp(
            `"warnings": 1,[^]*"id": "core\\.banned-in-members",\\s*"severity": "warning",\\s*"status": "fail",[^]*"observed": "redux@5\\.0\\.1 in ${folder}"`,
          )
        : /^(?![^]*banned-in-members)[^]*"status": "pass"/,
    );
  }

  // A waiver can name what leaves.
  const leaves = (...packages) => ({ ...waiver(BANNED), packages });
  for (const [name, config, packages, status, observed] of [
    [
      "named",
      { waivers: [leaves("redux")] },
      ["redux"],
      "waived",
      "redux@1\\.0\\.0",
    ],
    [
      "unsafe",
      { waivers: [leaves("react-scripts")] },
      ["react-scripts"],
      "waived",
      "react-scripts@1\\.0\\.0",
    ],
    [
      "added-later",
      { waivers: [leaves("redux")] },
      ["redux", "react-scripts"],
      "fail",
      "react-scripts@1\\.0\\.0",
    ],
    [
      "expired",
      { waivers: [{ ...leaves("redux"), expires: "2020-01-01" }] },
      ["redux"],
      "fail",
      "redux@1\\.0\\.0",
    ],
    [
      "with-decision",
      { waivers: [leaves("react-scripts")], decisions: [keep("redux")] },
      ["redux", "react-scripts"],
      "waived",
      "react-scripts@1\\.0\\.0",
    ],
    [
      "with-decision-and-another",
      { waivers: [leaves("react-scripts")], decisions: [keep("redux")] },
      ["redux", "react-scripts", "jest"],
      "fail",
      "jest@1\\.0\\.0",
    ],
    // As before: without names, it covers all.
    [
      "without-names",
      { waivers: [waiver(BANNED)] },
      ["redux", "react-scripts"],
      "waived",
      "redux@1\\.0\\.0",
    ],
  ]) {
    check(
      `waiver-${name}`,
      withConfig(config, withPackages(...packages)),
      status === "fail" ? 1 : 0,
      banned(status, observed),
    );
  }
  for (const [name, config, message] of [
    [
      "unknown",
      { waivers: [leaves("lodash")] },
      /lodash is not a banned package/,
    ],
    [
      "technology",
      { waivers: [leaves("next.js")] },
      /next\.js is the name of a technology\. Write its packages: next/,
    ],
    [
      "other-requirement",
      { waivers: [{ ...waiver("frontend.react"), packages: ["redux"] }] },
      /only a waiver for core\.no-banned-packages has packages/,
    ],
    ["empty", { waivers: [leaves()] }, /Invalid consumer config/],
  ]) {
    check(`waiver-names-${name}`, withConfig(config), 2, message);
  }
  // The same package with another spelling.
  const withDecisions = (config) => (project) => {
    const path = resolve(project, "blueprint.config.json");
    const before = JSON.parse(readFileSync(path, "utf8"));
    write(
      "blueprint.config.json",
      JSON.stringify({ ...before, ...config }),
    )(project);
  };
  const jwt = "github.com/dgrijalva/jwt-go/v4";
  checkGo(
    "major-version-is-unsafe-too",
    withDecisions({ decisions: [keep(jwt)] }),
    2,
    /jwt-go\/v4 has a known defect/,
  );
  for (const name of [jwt, "github.com/dgrijalva/jwt-go"]) {
    checkGo(
      `waiver-major-version-${name.split("/").at(-1)}`,
      all(
        addToModule(`require ${jwt} v4.0.0-preview1`),
        withDecisions({ waivers: [leaves(name)] }),
      ),
      0,
      banned("waived", "github\\.com/dgrijalva/jwt-go/v4@4\\.0\\.0-preview1"),
    );
  }
  checkPython(
    "spelling-is-unsafe-too",
    withDecisions({ decisions: [keep("Python_Jose")] }),
    2,
    /Python_Jose has a known defect/,
  );

  // A script with a result that is known before it runs.
  const [never, may] = ["fail", "pass"];
  for (const [index, [command, status]] of [
    ['echo "Error: no test specified" && exit 1', never],
    ["exit 1", never],
    ["vitest run || true", never],
    ["vitest run || echo failed", never],
    ["vitest run 2>&1 || :", never],
    ["vitest run; exit 0", never],
    ["vitest run && exit 1", never],
    ["echo one && echo two", never],
    ["vitest run || exit 1", may],
    ["vitest run && echo done", may],
    ["rm -f report || true && vitest run", may],
    ["echo start; vitest run", may],
    ["vitest run;", may],
    ['vitest run -t "a || true || b"', may],
    ["vitest run | tee report", may],
  ].entries()) {
    check(
      `known-result-${index}`,
      withConfig({}, (pkg) => (pkg.scripts["test:unit"] = command)),
      status === "pass" ? 0 : 1,
      finding("frontend.script-unit", status),
    );
  }
  const clippy =
    "cargo clippy --workspace --all-targets --locked -- -D warnings";
  for (const [name, command, status] of [
    ["hidden", `${clippy} || true`, "fail"],
    ["message", `${clippy}; echo done`, "pass"],
    ["exit", `${clippy} || exit 1`, "pass"],
  ]) {
    checkRust(
      `result-${name}-recipe`,
      edit("justfile", clippy, command),
      status === "pass" ? 0 : 1,
      finding("rust.clippy", status),
    );
    checkRust(
      `result-${name}-workflow`,
      all(
        edit("justfile", clippy, "cargo build"),
        write(".github/workflows/ci.yml", `      - run: ${command}\n`),
      ),
      status === "pass" ? 0 : 1,
      finding("rust.clippy", status),
    );
  }

  // Each line of a recipe has its own result, and the recipe stops at the first error.
  checkRust(
    "ci-recipe-with-a-message-at-the-end",
    all(
      withDecisions({ profiles: ["rust-api", "production-service"] }),
      write(
        "justfile",
        `ci:\n${recipes.map((line) => `    ${line}\n`).join("")}    echo done\n`,
      ),
    ),
    1,
    finding("production.script-ci", "pass"),
  );

  // A test or a comment proves nothing about the program.
  const limit = "\t\tReadHeaderTimeout: 5 * time.Second,\n";
  for (const [name, mutate] of [
    ["test", write("internal/app/limits_test.go", `package app\n${limit}`)],
    ["comment", write("internal/app/limits.go", `package app\n//${limit}`)],
  ]) {
    checkGo(
      `limits-only-in-a-${name}`,
      all(edit("cmd/api/main.go", limit, ""), mutate),
      1,
      finding("go-api.server-limits", "fail"),
    );
  }
  for (const path of [
    "tests/helpers.py",
    "src/api/test_app.py",
    "conftest.py",
  ]) {
    checkPython(
      `limits-only-in-${path.replaceAll("/", "-")}`,
      all(
        edit("src/api/app.py", "max_body_size=1024 * 1024", ""),
        write(path, "app = FastAPI(max_body_size=1)\n"),
      ),
      1,
      finding("python-api.body-limit", "fail"),
    );
  }
  check(
    "commented-browser-test",
    write("e2e/smoke.spec.ts", '// test("opens", async () => {});\n'),
    1,
    finding("browser.e2e-suite", "fail"),
  );

  // What an independent review found: first the healthy projects.
  const inParent = (path, text) => (project) =>
    write(path, text)(resolve(project, "../.."));
  check(
    "monorepo-without-git/apps/web",
    inParent("package.json", '{ "workspaces": ["apps/*"] }'),
    0,
    /"status": "pass"/,
  );
  checkRust(
    "monorepo-without-git/apps/api",
    inParent("Cargo.toml", '[workspace]\nmembers = ["apps/*"]\n'),
    0,
    /"status": "pass"/,
  );
  check("folder-that-does-not-exist", () => {}, 2, /No such folder: /, [
    "--project",
    resolve(temporaryRoot, "nowhere"),
  ]);
  for (const [name, text, project] of [
    ["root", "catalog:\n  react: 19.3.1\n", null],
    ["own", "catalog:\n  vue: ^3\n", "catalog:\n  react: 19.3.1\n"],
  ]) {
    check(
      `catalog-in-${name}/apps/web`,
      all(
        inMonorepo(true),
        inParent("pnpm-workspace.yaml", `packages:\n  - apps/*\n${text}`),
        react19("catalog:"),
        project ? write("pnpm-workspace.yaml", project) : () => {},
      ),
      0,
      finding("frontend.react", "pass"),
    );
  }
  check(
    "tool-in-root-with-a-range/apps/web",
    all(
      toolsInRoot({ vitest: ">=5.0.0" }),
      inParent(
        "pnpm-lock.yaml",
        "importers:\n\n  .:\n    devDependencies:\n      vitest:\n        specifier: '>=5.0.0'\n        version: 5.1.2\n",
      ),
    ),
    0,
    finding("frontend.vitest", "pass"),
  );
  check(
    "workspace-package-in-yarn",
    all(
      remove("pnpm-lock.yaml"),
      withConfig({}, (pkg) => (pkg.devDependencies.vite = "workspace:*")),
      write(
        "yarn.lock",
        '"vite@workspace:*, vite@workspace:packages/vite":\n  version: 0.0.0-use.local\n',
      ),
    ),
    0,
    finding("frontend.vite", "pass"),
  );
  check(
    "broken-member",
    inWorkspace(write("packages/ui/package.json", "{ nope")),
    0,
    /"status": "pass"/,
  );
  check(
    "member-in-a-test",
    all(
      write("pnpm-workspace.yaml", "packages:\n  - packages/**\n"),
      packageIn("packages/ui/test/old", "redux"),
    ),
    0,
    /^(?![^]*banned-in-members)[^]*"status": "pass"/,
  );
  check(
    "expired-waiver-and-a-member",
    inWorkspace(
      withConfig({ waivers: [{ ...leaves("redux"), expires: "2020-01-01" }] }),
      packageIn("packages/ui", "redux"),
    ),
    0,
    /"id": "core\.banned-in-members"/,
  );
  for (const [name, command, status] of [
    ["set-e", "set -e; vitest run; echo done", may],
    ["set-e-without-work", "set -e; echo done", never],
    ["background", "echo Building & vite build", may],
    ["redirection", "echo ok 2>&1", never],
    ["redirection-of-both", "echo ok &> log", never],
    ["redirection-of-work", "vitest run 2>&1", may],
    ["background-and-message", "vitest run & echo started", never],
  ]) {
    check(
      `known-result-${name}`,
      withConfig({}, (pkg) => (pkg.scripts["test:unit"] = command)),
      status === "pass" ? 0 : 1,
      finding("frontend.script-unit", status),
    );
  }
  checkRust(
    "mise-task-with-lines",
    all(
      withDecisions({ profiles: ["rust-api", "production-service"] }),
      remove("justfile"),
      write(
        "mise.toml",
        `[tasks.ci]\nrun = """\n${recipes.join("\n")}\necho all good\n"""\n`,
      ),
    ),
    1,
    finding("production.script-ci", "pass"),
  );
  const starts = (command) => edit("justfile", "golangci-lint run", command);
  checkGo(
    "go-run-with-a-file",
    all(
      starts("go run -race ./tools/lint/main.go"),
      write("tools/lint/main.go", startsLint),
    ),
    0,
    finding("go.lint", "pass"),
  );
  checkGo(
    "go-run-outside",
    all(starts("go run ./../go-run-outside-lint"), (project) =>
      write("main.go", startsLint)(resolve(project, "../go-run-outside-lint")),
    ),
    1,
    new RegExp(`^(?![^]*"not_read")[^]*${finding("go.lint", "fail").source}`),
  );
  checkGo(
    "go-work-with-a-neighbour",
    all(
      write("go.work", "go 1.27.5\n\nuse (\n\t.\n\t../neighbour\n)\n"),
      (project) =>
        write(
          "go.mod",
          "module example.com/neighbour\n\ngo 1.20\n",
        )(resolve(project, "../neighbour")),
      (project) => mkdirSync(resolve(project, ".git")),
    ),
    0,
    /"path": "\.\.\/neighbour\/go\.mod",\s*"reason": "is outside the project"/,
  );
  if (process.platform !== "win32") {
    check(
      "tsconfig-link-inside",
      all(rename("tsconfig.json", "config/tsconfig.json"), (project) =>
        symlinkSync("config/tsconfig.json", resolve(project, "tsconfig.json")),
      ),
      0,
      finding("frontend.typescript-config", "pass"),
    );
    check(
      "link-to-a-folder-with-points",
      all(write("..data/just", "ci:\n    vitest run\n"), (project) =>
        symlinkSync("..data/just", resolve(project, "justfile")),
      ),
      0,
      /^(?![^]*"not_read")/,
    );
    check(
      "pipe-is-listed",
      all(remove("vite.config.ts"), (project) =>
        execFileSync("mkfifo", [resolve(project, "vite.config.ts")]),
      ),
      1,
      /"path": "vite\.config\.ts",\s*"reason": "is not a normal file"/,
    );
  }

  // Then what still passed.
  for (const [name, specifier, status] of [
    ["old-tag", "github:facebook/react#v18.0.0", "fail"],
    ["old-tag-without-host", "facebook/react#v18.0.0", "fail"],
    ["old-semver", "github:facebook/react#semver:^18.0.0", "fail"],
    ["new-tag", "github:facebook/react#v19.3.1", "pass"],
    ["branch", "github:facebook/react#main", "pass"],
  ]) {
    check(
      `git-${name}`,
      react19(specifier),
      status === "pass" ? 0 : 1,
      finding("frontend.react", status),
    );
  }
  for (const [name, before, status] of [
    ["block-comment", "/*\n#![forbid(unsafe_code)]\n*/\n", "fail"],
    [
      "raw-string",
      'const X: &str = r#"\n#![forbid(unsafe_code)]\n"#;\n',
      "fail",
    ],
    [
      "after-docs",
      "//! Docs.\n#![cfg_attr(docsrs, feature(doc_cfg))]\n#![forbid(\n    unsafe_code\n)]\n",
      "pass",
    ],
  ]) {
    checkRust(
      `forbid-in-a-${name}`,
      all(
        edit("Cargo.toml", 'unsafe_code = "forbid"', ""),
        remove("src"),
        write("src/main.rs", `${before}fn main() {}\n`),
      ),
      status === "pass" ? 0 : 1,
      finding("rust.unsafe-code", status),
    );
  }
  checkGo(
    "printed-in-a-program",
    all(
      starts("go run ./tools/lint"),
      write(
        "tools/lint/main.go",
        'package main\n\nfunc main() {\n\tfmt.Println("install golangci-lint run it")\n}\n',
      ),
    ),
    1,
    finding("go.lint", "fail"),
  );
  for (const [name, text, status] of [
    [
      "name-of-a-step",
      "- script: cargo build\n  displayName: cargo test\n",
      "fail",
    ],
    ["comment-at-the-end", "- run: cargo nextest run # cargo test\n", "fail"],
    [
      "filter-after-a-package",
      "- run: cargo test --package api health\n",
      "fail",
    ],
    ["package", "- run: cargo test --package api --features a,b\n", "pass"],
    ["exclude", "- run: cargo test --workspace --exclude api 2>&1\n", "pass"],
    ["threads", "- run: cargo test -p api -- --test-threads 1\n", "pass"],
    ["name-and-command", "- { name: tests, run: cargo test }\n", "pass"],
  ]) {
    checkRust(
      `doctest-${name}`,
      all(
        edit("justfile", docTests, "cargo build"),
        write("azure-pipelines.yml", text),
      ),
      status === "pass" ? 0 : 1,
      finding("rust.doctest", status),
    );
  }
  checkGo(
    "limits-only-in-a-block-comment",
    edit("cmd/api/main.go", limit, `/*\n${limit}*/\n`),
    1,
    finding("go-api.server-limits", "fail"),
  );
  check(
    "globs-are-not-comments",
    all(
      withConfig({ profiles: ["pwa"] }),
      write(
        "vite.config.ts",
        'export default { a: ["src/*.ts"], plugins: [VitePWA()], b: ["e2e/*/x"] };\n',
      ),
    ),
    1,
    finding("pwa.manifest", "pass"),
  );

  // The second look: a large lockfile, other forms of a comment, and other ways to start a command.
  const growing = (path) => (project) =>
    append(path, `#${" ".repeat(6_000_000)}`)(project);
  check("large-lockfile", growing("pnpm-lock.yaml"), 0, /"status": "pass"/);
  checkRust("large-lockfile", growing("Cargo.lock"), 0, /"status": "pass"/);
  checkPython("large-lockfile", growing("uv.lock"), 0, /"status": "pass"/);
  const workflow = ".github/workflows/ci.yml";
  const action = (name, fields) =>
    write(
      workflow,
      `steps:\n  - name: Run cargo clippy\n    uses: ${name}\n    with:${fields}\n  - run: cargo build\n`,
    );
  for (const [name, from, mutate, id, status] of [
    [
      "cargo-clippy",
      clippy,
      action(
        "actions-rs/cargo@v1",
        "\n      command: clippy\n      args: -- -D warnings",
      ),
      "rust.clippy",
      "pass",
    ],
    [
      "cargo-build",
      clippy,
      action("actions-rs/cargo@v1", "\n      command: build"),
      "rust.clippy",
      "fail",
    ],
    [
      "cargo-fmt",
      "cargo fmt --all --check",
      action(
        "actions-rs/cargo@v1",
        " { command: fmt, args: --all -- --check }",
      ),
      "rust.format",
      "pass",
    ],
    [
      "rustfmt",
      "cargo fmt --all --check",
      action("actions-rust-lang/rustfmt@v1", " {}"),
      "rust.format",
      "pass",
    ],
  ]) {
    checkRust(
      `action-${name}`,
      all(edit("justfile", from, "cargo build"), mutate),
      status === "pass" ? 0 : 1,
      finding(id, status),
    );
  }
  const goHead = (text) =>
    all(
      edit("cmd/api/main.go", "package main\n", `package main\n\n${text}\n`),
      append("cmd/api/main.go", 'var cron = "*/5 * * * *"\n\n/* The end. */'),
    );
  for (const [name, text] of [
    ["line-comment", "// Serves GET /* from the embedded files."],
    ["string", 'var route = "GET /*"'],
    ["escaped-string", 'var route = "\\" /*"'],
    ["lines-in-a-string", "var route = `a\n /* b`"],
    ["character", "var quote = '\"'"],
    ["open-string", "var route = `a \\`"],
  ]) {
    checkGo(`comment-in-a-${name}`, goHead(text), 0, /"status": "pass"/);
  }
  check(
    "comment-in-a-browser-test",
    (project) => {
      const path = "e2e/smoke.spec.ts";
      const text = readFileSync(resolve(project, path), "utf8");
      write(
        path,
        `// Blocks /* of the API.\n${text}\nconst accept = 'text/html, */*';\n`,
      )(project);
    },
    0,
    /"status": "pass"/,
  );
  for (const [name, command] of [
    ["hash-in-quotes", 'echo "Step # 1" && golangci-lint run'],
    ["hash-in-an-expression", "sed 's/ # .*//' a > b && golangci-lint run"],
  ]) {
    checkGo(`comment-${name}`, starts(command), 0, finding("go.lint", "pass"));
  }
  checkGo(
    "comment-after-the-command",
    starts("go build # golangci-lint run"),
    1,
    finding("go.lint", "fail"),
  );
  for (const [name, manifest, status] of [
    [
      "lint-staged",
      '{ "lint-staged": { "*.go": ["golangci-lint run"] } }',
      "pass",
    ],
    ["scripts", '{ "scripts": { "lint": "golangci-lint run" } }', "pass"],
    ["description", '{ "description": "golangci-lint run" }', "fail"],
  ]) {
    checkGo(
      `lint-in-package-json-${name}`,
      all(starts("go build"), write("package.json", manifest)),
      status === "pass" ? 0 : 1,
      finding("go.lint", status),
    );
  }
  checkGo(
    "recipe-named-title",
    all(starts("go build"), write("Makefile", "title: ; golangci-lint run\n")),
    0,
    finding("go.lint", "pass"),
  );
  check(
    "known-result-errexit",
    withConfig({}, (pkg) => {
      pkg.scripts["test:unit"] = "set -o errexit; vitest run; echo done";
    }),
    0,
    finding("frontend.script-unit", "pass"),
  );
  const xtaskWith = (body) =>
    all(
      edit("justfile", docTests, "cargo xtask"),
      write("xtask/src/main.rs", `fn main() -> Result<()> {\n${body}\n}\n`),
    );
  for (const [name, body, status] of [
    [
      "status",
      '    Command::new("cargo").args(["test", "--workspace"]).status()?;',
      "pass",
    ],
    ["macro", '    cmd!(sh, "cargo test --workspace").run()?;', "pass"],
    [
      "lines",
      '    Command::new("cargo")\n        // Here.\n        .current_dir(root())\n        .env("A", "1")\n        .arg("test")\n        .args([\n            "--workspace",\n        ])\n        .status()?;',
      "pass",
    ],
    [
      "filter",
      '    Command::new("cargo").args(["test", "health"]).status()?;',
      "fail",
    ],
    ["error", '    build().expect("run cargo test first");', "fail"],
  ]) {
    checkRust(
      `xtask-doctest-${name}`,
      xtaskWith(body),
      status === "pass" ? 0 : 1,
      finding("rust.doctest", status),
    );
  }
  for (const [name, body, status] of [
    [
      "one-line",
      '\tif err := exec.Command("golangci-lint", "run").Run(); err != nil { log.Fatal(err) }',
      "pass",
    ],
    [
      "print-over-lines",
      '\tfmt.Println(\n\t\t"use golangci-lint run",\n\t)',
      "fail",
    ],
  ]) {
    checkGo(
      `lint-in-a-program-${name}`,
      lintWith(
        "tools/lint/main.go",
        `package main\n\nfunc main() {\n${body}\n}\n`,
      ),
      status === "pass" ? 0 : 1,
      finding("go.lint", status),
    );
  }
  for (const [command, status] of [
    ["cargo test --workspace\r", "pass"],
    ['cargo test --features "a b"', "pass"],
    ["cargo test --target ${{ matrix.target }}", "pass"],
    ["cargo test --artifact-dir out", "pass"],
    ["cargo test -- --format json --color always", "pass"],
    ["cargo test {{args}}", "pass"],
    ["cargo test $(ARGS)", "pass"],
    ["cargo test -h", "fail"],
    ['cargo test --features "a b" health', "fail"],
  ]) {
    checkRust(
      `doctest-form-${command.replaceAll(/\W+/g, "-")}`,
      all(
        edit("justfile", docTests, "cargo build"),
        write(workflow, `  - run: ${command}\n  - run: cargo build\n`),
      ),
      status === "pass" ? 0 : 1,
      finding("rust.doctest", status),
    );
  }
  // Without a repository, `go.work` says what belongs together.
  const besides = (name) => (project) => {
    const folder = `${name}-lib`;
    write("go.work", `go 1.27.5\n\nuse (\n\t.\n\t../${folder}\n)\n`)(project);
    write(
      "go.mod",
      "module example.com/lib\n\ngo 1.27.5\n\nrequire github.com/dgrijalva/jwt-go v3.2.0\n",
    )(resolve(project, "..", folder));
  };
  checkGo(
    "neighbour-without-git",
    besides("without-git"),
    1,
    banned("fail", "github\\.com/dgrijalva/jwt-go@3\\.2\\.0"),
  );
  if (process.platform !== "win32") {
    const elsewhere = resolve(temporaryRoot, "folder-of-another-project");
    mkdirSync(elsewhere);
    writeFileSync(resolve(elsewhere, "customer.yml"), "- run: x\n");
    check(
      "folder-outside-shows-no-names",
      (project) => {
        mkdirSync(resolve(project, ".github"));
        symlinkSync(elsewhere, resolve(project, ".github/workflows"));
      },
      0,
      /^(?![^]*customer)[^]*"path": "\.github\/workflows",\s*"reason": "is outside the project"/,
    );
    check(
      "link-to-itself",
      (project) => symlinkSync("justfile", resolve(project, "justfile")),
      0,
      /"reason": "is a link to itself"/,
    );
  }

  // The third look: the forms of an action, comments that are none, and Jenkins.
  const inWorkflow = (from, text) =>
    all(edit("justfile", from, "cargo build"), write(workflow, text));
  for (const [name, text, status] of [
    [
      "commented-step",
      "- run: ./build\n#  - uses: actions-rs/cargo@v1\n#    with:\n#      command: clippy\n",
      "fail",
    ],
    [
      "commented-field",
      "- uses: actions-rs/cargo@v1\n  with:\n    # command: clippy\n    command: build\n",
      "fail",
    ],
    [
      "other-action",
      "- uses: x/y@v1\n  with:\n    command: clippy\n- uses: actions-rs/cargo@v1\n  with:\n    command: build\n",
      "fail",
    ],
    ["clippy-action", "- uses: giraffate/clippy-action@v1\n", "pass"],
    ["clippy-check", "- uses: actions-rs-plus/clippy-check@v2\n", "pass"],
    ["rs-clippy-check", "- uses: clechasseur/rs-clippy-check@v4\n", "pass"],
  ]) {
    checkRust(
      `clippy-in-an-action-${name}`,
      inWorkflow(clippy, text),
      status === "pass" ? 0 : 1,
      finding("rust.clippy", status),
    );
  }
  checkRust(
    "list-over-lines-in-a-program",
    all(
      edit("justfile", "cargo fmt --all --check", "cargo xtask"),
      write(
        "xtask/src/main.rs",
        'fn main() {\n    Command::new("cargo")\n        .args([\n            "fmt",\n            "--all",\n            "--check",\n        ])\n        .status();\n}\n',
      ),
    ),
    0,
    finding("rust.format", "pass"),
  );
  for (const [name, before] of [
    ["folded", " >-\n      --all"],
    ["indented", " >2-\n      --all"],
    ["plain", " --all"],
  ]) {
    checkRust(
      `arguments-over-lines-${name}`,
      inWorkflow(
        "cargo fmt --all --check",
        `- uses: actions-rs/cargo@v1\n  with:\n    command: fmt\n    args:${before}\n      -- --check\n- run: x\n`,
      ),
      0,
      finding("rust.format", "pass"),
    );
  }
  checkRust(
    "arguments-over-lines-with-a-filter",
    inWorkflow(
      docTests,
      "- uses: actions-rs/cargo@v1\n  with:\n    command: test\n    args: >-\n      health\n",
    ),
    1,
    finding("rust.doctest", "fail"),
  );
  for (const [name, command, status] of [
    ["echo", "echo 'skipping cargo clippy'", "fail"],
    ["comment", "sh '''\n# cargo clippy\n'''", "fail"],
    ["hidden", "sh 'cargo clippy || true'", "fail"],
    ["shell", "sh 'cargo clippy --all-targets' // Here.", "pass"],
    ["lines", "sh '''\n      cargo clippy\n    '''", "pass"],
    ["fields", "sh(script: 'cargo clippy', returnStatus: false)", "pass"],
    ["quotes", 'sh "echo \\"x\\" && cargo clippy"', "pass"],
    ["stage", "stage('cargo clippy') { steps { sh 'x' } }", "fail"],
    ["one-line", "steps { echo 'no cargo clippy' }", "fail"],
    ["one-line-command", "stage('x') { steps { sh 'cargo clippy' } }", "pass"],
  ]) {
    checkRust(
      `jenkins-${name}`,
      all(
        edit("justfile", clippy, "cargo build"),
        write(
          "Jenkinsfile",
          `stage('x') {\n  steps {\n    ${command}\n  }\n}\n`,
        ),
      ),
      status === "pass" ? 0 : 1,
      finding("rust.clippy", status),
    );
  }
  for (const [name, text] of [
    ["unstable", "- run: cargo test -- --format=json -Z unstable-options\n"],
    ["list", "script: [cargo test, cargo build]\n"],
  ]) {
    checkRust(
      `doctest-in-a-${name}`,
      inWorkflow(docTests, text),
      0,
      finding("rust.doctest", "pass"),
    );
  }
  for (const [name, line] of [
    ["expression", "const x = /[/*]/g;"],
    ["page", "const x = <p>Routes: /* and /api</p>;"],
    ["backtick", "const x = /`/g; const y = `a /* b`;"],
    ["template", "const x = `a ${`b /* c`} d`;"],
    ["apostrophe", "const x = <p>Don't /* do</p>;"],
  ]) {
    check(
      `no-comment-in-an-${name}`,
      (project) => {
        const path = "e2e/smoke.spec.ts";
        const text = readFileSync(resolve(project, path), "utf8");
        write(path, `${line}\n${text}`)(project);
      },
      0,
      finding("browser.e2e-suite", "pass"),
    );
  }
  check(
    "no-comment-in-a-closed-expression",
    write(
      "e2e/smoke.spec.ts",
      'const x = /[/*]/g;\ntest("opens", async () => {});\nconst accept = "*/*";\n',
    ),
    0,
    finding("browser.e2e-suite", "pass"),
  );
  checkRust(
    "forbid-after-a-raw-string",
    all(
      edit("Cargo.toml", 'unsafe_code = "forbid"', ""),
      remove("src"),
      write(
        "src/main.rs",
        '#![doc = r#"a "\n /* b"#]\n#![forbid(unsafe_code)]\nfn main() {}\n/* The end. */\n',
      ),
    ),
    0,
    finding("rust.unsafe-code", "pass"),
  );
  checkRust(
    "comment-after-a-lifetime",
    all(
      edit("justfile", clippy, "cargo xtask"),
      write(
        "xtask/src/main.rs",
        "fn main() {}\nfn a<'a>() {} // cargo clippy isn't here\n",
      ),
    ),
    1,
    finding("rust.clippy", "fail"),
  );
  checkGo(
    "no-escape-in-a-raw-string",
    goHead("var a = `\\`\nvar b = `src /* all`"),
    0,
    /"status": "pass"/,
  );
  if (process.platform !== "win32") {
    checkGo(
      "neighbour-without-git-is-a-link",
      all(
        write("go.work", "go 1.27.5\n\nuse (\n\t.\n\t./lib\n)\n"),
        (project) => {
          const name = "module-of-another-project";
          write(
            name,
            "module example.com/customer\n\ngo 1.20\n",
          )(resolve(project, ".."));
          mkdirSync(resolve(project, "lib"));
          symlinkSync(`../../${name}`, resolve(project, "lib/go.mod"));
        },
      ),
      2,
      /^(?![^]*customer)[^]*lib\/go\.mod is outside the project/,
    );
    checkGo(
      "neighbour-without-git-opens-no-link",
      all(
        withDecisions({ profiles: ["go-api", "production-service"] }),
        write("go.work", "go 1.27.5\n\nuse (\n\t.\n\t../private\n)\n"),
        (project) => {
          const folder = resolve(project, "../private");
          write("go.mod", "module example.com/p\n\ngo 1.27.5\n")(folder);
          write("justfile", "ci:\n    deploy --token hunter2\n")(folder);
          remove("justfile")(project);
          symlinkSync("../private/justfile", resolve(project, "justfile"));
        },
      ),
      1,
      /^(?![^]*hunter2)[^]*"path": "justfile",\s*"reason": "is outside the project"/,
    );
  }

  // And the hostile ones. Each of them took minutes, or never ended. A case has 60 seconds.
  const first = (line) => (project) => {
    const path = resolve(project, "justfile");
    writeFileSync(path, `x:\n    ${line}\n\n${readFileSync(path, "utf8")}`);
  };
  check(
    "slow-folders-of-a-workspace",
    all(
      withConfig({}, (pkg) => {
        pkg.workspaces = [`${"**/".repeat(12)}zz`, `${"*a".repeat(40)}b`];
      }),
      write(`${"a/".repeat(40)}package.json`, "{}"),
      write(`${"a".repeat(200)}/package.json`, "{}"),
    ),
    0,
    /"status": "pass"/,
  );
  checkReport(
    "slow-text",
    withConfig(
      {},
      (pkg) => (pkg.scripts["test:unit"] = `vitest ${"\\".repeat(500_000)}`),
    ),
    0,
    /^- Status: \*\*PASS\*\*/m,
  );
  for (const [name, checkStack, line] of [
    ["cargo-run", checkRust, "cargo run ".repeat(100_000)],
    ["cargo-test", checkRust, "cargo test  --lib ".repeat(100_000)],
    ["quotes", checkRust, '"\\'.repeat(500_000)],
    ["lint-options", checkGo, `golangci-lint${" --a".repeat(60)} x`],
    ["uv-options", checkPython, `uv${" --a".repeat(60)} x`],
  ]) {
    checkStack(`slow-${name}`, first(line), 0, /"status": "pass"/);
  }
  for (const [name, text] of [
    ["comments", " /*"],
    ["escapes", "`\\`"],
    ["quotes", '"\\'],
  ]) {
    checkGo(
      `slow-${name}`,
      write("internal/app/slow.go", `package app\n${text.repeat(500_000)}`),
      0,
      /"status": "pass"/,
    );
  }
  checkGo(
    "slow-program",
    all(
      first("go run ./tools/slow"),
      write(
        "tools/slow/main.go",
        `package main\n${"\n".repeat(500_000)}${"fmt.Println(".repeat(200_000)}`,
      ),
    ),
    0,
    /"status": "pass"/,
  );
  for (const [name, text] of [
    ["lines", "\n"],
    ["returns", "\r"],
  ]) {
    check(
      `slow-${name}-in-a-name`,
      withConfig({ decisions: [keep(`a${text.repeat(400_000)}b`)] }),
      2,
      /is not a banned package/,
    );
  }
  check(
    "slow-workflow",
    write(".github/workflows/ci.yml", "\n".repeat(400_000)),
    0,
    /"status": "pass"/,
  );
  check(
    "slow-script",
    withConfig({}, (pkg) => {
      pkg.scripts["test:unit"] = `vitest run${"\n".repeat(400_000)}x`;
    }),
    0,
    /"status": "pass"/,
  );
  checkRust(
    "slow-jenkins",
    write("Jenkinsfile", `${`sh ${"'".repeat(4_900)}\ry\n`.repeat(200)}`),
    0,
    /"status": "pass"/,
  );
  checkRust(
    "slow-names",
    write(".github/workflows/ci.yml", `${"a-".repeat(2_400)}\n`.repeat(1_000)),
    0,
    /"status": "pass"/,
  );
  checkRust(
    "slow-recipe",
    append("justfile", "a".repeat(400_000)),
    0,
    /"status": "pass"/,
  );
  checkPython(
    "slow-version",
    write(".python-version", `${"1".repeat(400_000)}\n`),
    0,
    finding("python.toolchain", "pass"),
  );
  checkPython(
    "slow-hooks",
    all(
      append("justfile", "hooks:\n    pre-commit run"),
      write(".pre-commit-config.yaml", "\n".repeat(400_000)),
    ),
    0,
    /"status": "pass"/,
  );
  // No line of its own, and no command in a line.
  // `(?<![^])` is the start of the text. With `m`, `^` is the start of any line, also of one after the command.
  const noCommand = /(?<![^])(?![^]*^\s*::)(?![^]*##\w*(?:\.\w+)?\[)[^]/m;
  for (const [name, mutate, status] of [
    ["package-json", write("package.json", "\n::error file=x::owned"), 2],
    [
      "name-in-a-decision",
      withConfig({ decisions: [keep("a\n::error::owned")] }),
      2,
    ],
    [
      "azure",
      withConfig({}, (pkg) => {
        pkg.dependencies.redux = "##vso[task.setvariable variable=x]y";
      }),
      1,
    ],
  ]) {
    checkReport(`command-in-${name}`, mutate, status, noCommand);
  }
  // The project of production-service in <name>/apps/web, inside a Git repository.
  const pipeline = (text) => `name: Checks\n${text}\njobs: {}\n`;
  const onPullRequests = pipeline("on: pull_request");
  const inRepository = (path, content) => (project) => {
    const repository = resolve(project, "../..");
    mkdirSync(resolve(repository, ".git"));
    withConfig({ profiles: ["browser-app", "production-service"] })(project);
    write(path, content)(repository);
  };
  check(
    "pipeline-in-a-package/apps/web",
    inRepository("apps/web/.github/workflows/ci.yml", onPullRequests),
    1,
    finding("production.ci", "fail"),
  );
  check(
    "pipeline-with-another-name/apps/web",
    inRepository(".github/workflows/tests.yaml", onPullRequests),
    1,
    finding("production.ci", "pass"),
  );

  for (const [name, events, status] of [
    ["for-each-push", "on: push", "pass"],
    ["for-a-push-to-any-branch", "on: { push: { branches: ['**'] } }", "pass"],
    [
      "for-a-push-to-some-branches",
      "on: { push: { branches: [main, 'feature/**'] } }",
      "pass",
    ],
    [
      "for-a-push-to-other-branches",
      "on: { push: { branches-ignore: [main], tags: ['v*'] } }",
      "pass",
    ],
    [
      "with-a-cleanup",
      "on: { push: null, pull_request: { types: [closed] } }",
      "pass",
    ],
    ["only-after-the-merge", "on: { push: { branches: [main] } }", "fail"],
    ["without-some-tags", "on: { push: { tags-ignore: ['v*'] } }", "fail"],
    ["with-a-wrong-event", "on: true", "fail"],
    ["only-for-a-release", "on: { push: { tags: ['v*'] } }", "fail"],
    ["only-by-hand", "on: workflow_dispatch", "fail"],
    [
      "when-somebody-closes-it",
      "on: { pull_request: { types: [closed] } }",
      "fail",
    ],
  ]) {
    check(
      `pipeline-${name}/apps/web`,
      inRepository(".github/workflows/ci.yml", pipeline(events)),
      1,
      finding("production.ci", status),
    );
  }
  for (const [name, path, content] of [
    ["gitlab", ".gitlab-ci.yml", "check:\n  script: pnpm run ci\n"],
    ["woodpecker", ".woodpecker/check.yaml", "steps: []\n"],
    ["forgejo", ".forgejo/workflows/check.yml", onPullRequests],
    [
      "list",
      ".github/workflows/check.yml",
      pipeline("on: [push, pull_request]"),
    ],
    [
      "map",
      ".github/workflows/check.yml",
      pipeline("on:\n  pull_request:\n    branches: [main]"),
    ],
  ]) {
    check(
      `pipeline-of-${name}/apps/web`,
      inRepository(path, content),
      1,
      finding("production.ci", "pass"),
    );
  }
  const checksOfRust = (path) => (project) => {
    mkdirSync(resolve(project, "../../.git"));
    remove("justfile")(project);
    write(
      path,
      pipeline("on: pull_request").replace(
        "{}",
        '{ check: { steps: [{ run: "cargo fmt --all --check" }] } }',
      ),
    )(project);
  };
  for (const [name, path, status] of [
    ["a-package", ".github/workflows/ci.yml", "fail"],
    ["the-root", "../../.github/workflows/ci.yml", "pass"],
    // The file of the root can include it, or the settings of the service name it.
    ["a-package-in-another-service", ".gitlab-ci.yml", "pass"],
  ]) {
    checkRust(
      `format-in-the-pipeline-of-${name}/apps/api`,
      checksOfRust(path),
      1,
      finding("rust.format", status),
    );
  }
  // What npm wrote for a range without the limit of the profile, which is React 19.
  const withReact = (range, installed) => (project) => {
    withConfig({}, (pkg) => {
      pkg.dependencies.react = range;
    })(project);
    remove("pnpm-lock.yaml")(project);
    const pkg = JSON.parse(
      readFileSync(resolve(project, "package.json"), "utf8"),
    );
    const packages = Object.entries({
      ...pkg.devDependencies,
      react: installed,
    }).map(([name, version]) => [
      `node_modules/${name}`,
      { version: version.replace(/^\D+/, "") },
    ]);
    write(
      "package-lock.json",
      JSON.stringify({
        lockfileVersion: 3,
        packages: Object.fromEntries([["", pkg], ...packages]),
      }),
    )(project);
  };
  for (const [name, range, installed, status, result] of [
    ["above", ">=19.2.9", "20.0.0", 1, "fail"],
    ["above-another-limit", ">=19.2.9 <21", "20.0.0", 1, "fail"],
    ["inside", ">=19.2.9", "19.3.1", 0, "pass"],
  ]) {
    check(
      `open-range-${name}`,
      withReact(range, installed),
      status,
      finding("frontend.react", result),
    );
  }
  const withTool = (profile, name, version, section) => (project) => {
    withConfig({ profiles: ["browser-app", profile] })(project);
    withConfig({}, (pkg) => {
      delete pkg.devDependencies[name];
      pkg[section] = { ...pkg[section], [name]: version };
    })(project);
  };
  for (const [name, version, status] of [
    ["exact", design_system.design_md.current, "pass"],
    ["range", `^${design_system.design_md.current}`, "fail"],
  ]) {
    check(
      `design-tool-with-an-${name}-version`,
      withTool(
        "design-system",
        "@google/design.md",
        version,
        "devDependencies",
      ),
      1,
      finding("design.cli", status),
    );
  }
  check(
    "wrangler-also-for-who-installs-it",
    all(
      withTool(
        "cloudflare-worker-app",
        "wrangler",
        "^4.173.1",
        "devDependencies",
      ),
      withConfig({}, (pkg) => {
        pkg.peerDependencies = { wrangler: "^4.173.1" };
      }),
    ),
    1,
    finding("cf.wrangler", "pass"),
  );
  // The package only says that it works with the tool, and the workspace installs it.
  check(
    "wrangler-of-the-workspace/apps/web",
    all(
      withTool(
        "cloudflare-worker-app",
        "wrangler",
        "^4.173.1",
        "peerDependencies",
      ),
      (project) => {
        const workspace = resolve(project, "../..");
        write("pnpm-workspace.yaml", "packages: [apps/*]\n")(workspace);
        write(
          "package.json",
          JSON.stringify({ devDependencies: { wrangler: "^4.173.1" } }),
        )(workspace);
      },
    ),
    1,
    finding("cf.wrangler", "pass"),
  );
  for (const [section, status] of [
    ["devDependencies", "pass"],
    ["dependencies", "fail"],
  ]) {
    check(
      `wrangler-in-${section}`,
      withTool("cloudflare-worker-app", "wrangler", "^4.173.1", section),
      1,
      finding("cf.wrangler", status),
    );
  }
  const plan = "Ana starts the version before this one.\n";
  for (const [name, content, status] of [
    ["with-one-letter", "x\n", "fail"],
    [
      "with-only-titles",
      "# Rollback of this version\n\n## The owner\n",
      "fail",
    ],
    ["with-a-comment", `# Rollback\n\n<!-- ${plan} -->\n`, "fail"],
    ["with-only-metadata", `---\ntitle: ${plan}---\n`, "fail"],
    [
      "with-windows-metadata",
      "---\r\ntier: 3 of these levels\r\n---\r\nx",
      "fail",
    ],
    ["with-a-short-text", "# Rollback\n\nAna starts it.\n", "pass"],
    ["with-numbers", "# Browsers\n\n> 0.5%, last 2 versions\n", "pass"],
    ["in-chinese", "# 回滚计划\n\n由安娜执行回滚。\n", "pass"],
    [
      "with-limits",
      "Wait while p95 < 200 ms, and go back when errors > 1%.\n",
      "pass",
    ],
    ["with-a-line-below", `${plan}---\n`, "pass"],
    ["that-starts-with-a-line", `---\n\n${plan}\n---\n`, "pass"],
    [
      "with-tokens",
      "---\ntitle: Design\ncolors:\n  accent: red\n---\n",
      "pass",
    ],
    ["with-a-title-and-text", `# Rollback\n\n${plan}`, "pass"],
    ["without-a-title", plan, "pass"],
    ["with-html", `<h1 align="center">Rollback</h1>\n\n${plan}`, "pass"],
    [
      "with-metadata-and-text",
      `+++\ntitle = "Rollback"\n+++\n\n${plan}`,
      "pass",
    ],
  ]) {
    check(
      `document-${name}`,
      all(
        withConfig({ profiles: ["browser-app", "production-service"] }),
        write("docs/rollback-runbook.md", content),
      ),
      1,
      finding("production.rollback-runbook", status),
    );
  }
  check(
    "document-of-threats-with-only-titles",
    all(
      withConfig({ profiles: ["browser-app", "production-service"] }),
      write("THREAT-MODEL.md", "# Threat model\n\n## Principals\n"),
    ),
    1,
    /"id": "production\.threat-model",\s*"severity": "warning",\s*"status": "fail"/,
  );
  // What a person has to correct, and not "nothing".
  for (const [name, path, content, text] of [
    [
      "document",
      "docs/rollback-runbook.md",
      "x\n",
      "docs/rollback-runbook.md, which has no text yet",
    ],
    [
      "pipeline",
      ".github/workflows/ci.yml",
      pipeline("on: workflow_dispatch"),
      ".github/workflows/ci.yml, which does not run for pull requests",
    ],
    [
      "model",
      "THREAT-MODEL.md",
      `# Threats\n\n${plan}`,
      "THREAT-MODEL.md, which has no ## Principals",
    ],
  ]) {
    checkFixture(
      fixture,
      `reason-of-a-${name}`,
      all(
        withConfig({ profiles: ["browser-app", "production-service"] }),
        write(path, content),
      ),
      1,
      new RegExp(`Found: ${text.replaceAll(".", "\\.")}`),
      { format: "markdown" },
    );
  }
  checkFixture(
    fixture,
    "reason-of-a-document-in-the-root/apps/web",
    all(inRepository("ROLLBACK.md", "x\n")),
    1,
    /Found: ROLLBACK\.md, which has no text yet/,
    { format: "markdown" },
  );

  // The files exist, and the checker cannot say if they are true.
  for (const [format, text] of [
    [
      "json",
      /"id": "browser\.support-policy"[^}]*"status": "pass"[^}]*"needs_reading": true/,
    ],
    [
      "markdown",
      /## What a person must read\n\n[^#]*docs\/browser-support\.md/,
    ],
  ]) {
    checkFixture(fixture, `document-to-read-in-${format}`, () => {}, 0, text, {
      format,
    });
  }
  // Values that are not what a manifest should have.
  check(
    "address-with-a-wrong-escape",
    withConfig({}, (pkg) => {
      pkg.dependencies.x = "https://r.example/%zz/-/foo-1.2.3.tgz";
    }),
    0,
    /"status": "pass"/,
  );
  for (const [name, table] of [
    ["bin", '[bin]\nname = "x"'],
    ["lib", "[lib]\npath = 5"],
  ]) {
    checkRust(
      `manifest-with-a-wrong-${name}`,
      append("Cargo.toml", table),
      0,
      /"status": "pass"/,
    );
  }

  // Exceptions for everything do not make an empty folder conform.
  const everything = ["frontend.json", "browser-app.json"]
    .flatMap(requirementsOf)
    .map(({ id }) => decision(id));
  check(
    "empty-folder",
    (project) => {
      withDecisions({ decisions: everything })(project);
      for (const name of readdirSync(project)) {
        if (name !== "blueprint.config.json") remove(name)(project);
      }
    },
    2,
    /Nothing in \S+ proves any requirement/,
  );
  check(
    "exception-for-each-other-requirement",
    withDecisions({
      decisions: everything.filter(({ id }) => id !== "frontend.package-json"),
    }),
    0,
    /"status": "pass"/,
  );

  await runCases();
  assert.deepEqual(
    unproven(),
    [],
    "Add a case for each requirement that has none",
  );
} finally {
  for (const folder of locked) chmodSync(folder, 0o755);
  rmSync(temporaryRoot, { recursive: true, force: true });
}

console.log(
  `Conformance checker tests OK: ${cases.length} positive and negative cases.`,
);
