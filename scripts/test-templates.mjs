// Follows the page for a new project in an empty folder, adds the other frontend templates, and runs the
// documented scripts, so a page or a template that does not work fails CI.
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { availableParallelism, tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  block,
  blockOf,
  documentedPackages,
  root,
  stack,
  template,
  writeDataPages,
  writeFile,
  writeLocales,
} from "./template-project.mjs";
import { followSteps, runCommands } from "./lib/setup-page.mjs";

// A person has no variable `CI`, and then Playwright uses a server that is already there, so it would test another project.
await new Promise((done, fail) => {
  const server = createServer();
  server.on("error", () =>
    fail(
      new Error(
        "Port 4173 is in use. Stop what uses it, such as the server of a run that was interrupted.",
      ),
    ),
  );
  server.listen(4173, "127.0.0.1", () => server.close(done));
});

/** Stops what a command left in the folder of this test, such as a server after a time limit. */
function stopLeftovers() {
  if (process.platform !== "linux") return;
  for (const id of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      if (readlinkSync(`/proc/${id}/cwd`).startsWith(`${folder}/`))
        process.kill(Number(id), "SIGKILL");
    } catch {
      // It ended, or it belongs to another person.
    }
  }
}

const folder = realpathSync(
  mkdtempSync(resolve(tmpdir(), "blueprint-templates-")),
);
// The name that step 1 gives to it.
const project = resolve(folder, "my-project");
const write = (path, content) => writeFile(project, path, content);

function run(command, args) {
  return new Promise((done) => {
    const child = spawn(command, args, {
      cwd: project,
      env: { ...process.env, CI: "true" },
    });
    let output = "";
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    child.on("error", (error) => done({ code: 1, output: error.message }));
    child.on("close", (code) => done({ code, output }));
  });
}

// One check per two cores: tsc, the linters, Vitest, and Vite are each CPU-bound.
async function runAll(checks) {
  const results = [];
  const queue = [...checks];
  const workers = Math.max(1, Math.floor(availableParallelism() / 2));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (queue.length > 0)
        results.push(await expectResult(...queue.shift()));
    }),
  );
  return results;
}

async function expectResult(name, args, passes, pattern) {
  const { code, output } = await run("pnpm", args);
  const ok = (code === 0) === passes && (!pattern || pattern.test(output));
  if (!ok) {
    console.error(
      `Template check failed: ${name} (exit ${code}, expected ${passes ? "success" : "failure"})\n${output}`,
    );
  }
  return ok;
}

const gates = [
  ["typecheck", ["typecheck"], true],
  ["lint", ["lint"], true],
  ["test:unit", ["test:unit"], true],
  ["build", ["build"], true],
];

/** The commands that install the packages of these templates. */
function installOf(...names) {
  const commands = names.flatMap((name) =>
    template(name).match(/^pnpm add .+$/gm),
  );
  return commands.join("\n");
}

const [PWA_INSTALL] = readFileSync(
  resolve(root, "targets/pwa.md"),
  "utf8",
).match(/pnpm add -D vite-plugin-pwa@[^`]+/);

try {
  // 1. A person who follows the page, and adds nothing. Not here: steps 9 and 11, the mocks of an API, and the steps
  // after 13. Step 10 comes later, because a project can skip it.
  const start = [1, 2, 3, 4, 5, 6, 7, 8, 12];
  followSteps(start, folder, { skip: ["Network Contract Mocks"] });
  const verify = [];
  followSteps([13], project, {
    run: (code) => verify.push(...code.split("\n")),
  });
  const commit = (message) =>
    runCommands(
      `git add --all\ngit -c user.name=test -c user.email=test@example.com commit -m "${message}"`,
      project,
    );
  commit("chore: start");
  // The hook of step 3 must also refuse a bad file.
  write("src/bad.ts", "export const bad = (value: any): unknown => value;\n");
  let refused = "nothing";
  try {
    commit("chore: a bad file");
  } catch ({ message }) {
    refused = message;
  }
  if (!refused.includes("no-explicit-any"))
    throw new Error(`The hook did not refuse a bad file: ${refused}`);
  runCommands("git reset -q --hard", project);
  const results = [];
  for (const line of verify) {
    try {
      runCommands(line, project);
      results.push(true);
    } catch ({ message }) {
      console.error(`Template check failed: ${line}\n${message}`);
      results.push(false);
    }
  }
  const left = runCommands("git status --porcelain", project);
  if (left.trim() !== "") {
    throw new Error(`The checks left files that Git does not ignore:\n${left}`);
  }

  // 2. The same person adds shadcn/ui, and the other pages about the interface.
  followSteps([10], project);
  if (existsSync(resolve(project, "@"))) {
    throw new Error("shadcn/ui wrote its files to a folder named @");
  }
  writeDataPages(project);
  write(
    "src/features/contact/ContactForm.tsx",
    block("zod-form-example", "import { useForm }"),
  );
  write(
    "src/features/auth/components/LoginForm.tsx",
    blockOf("stack/forms.md", "import { useForm }"),
  );
  writeLocales(project);
  runCommands(
    `${installOf("zod-form-example", "loading-skeleton")}\npnpm add ${stack.i18n.formatjs.install}`,
    project,
  );
  cpSync(resolve(root, "tests/fixtures/frontend"), project, {
    recursive: true,
  });
  results.push(...(await runAll(gates)));
  // After the build, which it needs.
  const e2e = ["test:e2e", "--project=chromium"];
  results.push(await expectResult("test:e2e", e2e, true));

  // 3. The same project gets a service worker. Nothing here looks at its icons.
  const offline = "e2e/pwa.spec.ts";
  for (const path of ["vite.config.ts", offline])
    write(path, blockOf("targets/pwa.md", `// ${path}`));
  runCommands(PWA_INSTALL, project);
  results.push(
    ...(await runAll(gates.filter(([name]) => name !== "test:unit"))),
  );
  results.push(await expectResult("offline", [...e2e, offline], true));

  // The gates must also reject bad code, not just accept good code.
  write("src/broken.ts", 'export const broken: number = "text";\n');
  const rejected = {
    "no-explicit-any": "export const unsafe = (value: any): unknown => value;",
    "stack-blueprint/no-deep-relative-imports":
      'export { cn } from "../../../shared/utils/cn";',
    "stack-blueprint/no-banned-packages": 'export { default } from "moment";',
    "stack-blueprint/no-raw-client-env":
      "export const url: unknown = import.meta.env.VITE_API_BASE_URL;",
  };
  // The exception for the files of shadcn/ui is only about their style.
  const generated = "src/shared/components/ui/rejected.ts";
  const writeRejected = () => {
    for (const [index, code] of Object.values(rejected).entries())
      write(`src/rejected/a/b/${index}.ts`, `${code}\n`);
    write(generated, `${rejected["stack-blueprint/no-banned-packages"]}\n`);
  };
  writeRejected();
  // Oxlint writes "plugin(rule)", and ESLint writes "plugin/rule". Every rule must
  // appear, in any order.
  const everyRule = new RegExp(
    Object.keys(rejected)
      .map((name) => `(?=[\\s\\S]*${name.replace("/", "[/(]")})`)
      .join(""),
  );
  results.push(
    ...(await runAll([
      ["typecheck rejects", ["typecheck"], false, /TS2322/],
      ["lint rejects", ["exec", "oxlint", "src/rejected"], false, everyRule],
      [
        "lint rejects it from shadcn/ui",
        ["exec", "oxlint", generated],
        false,
        /no-banned-packages/,
      ],
    ])),
  );

  // The same project on ESLint, the approved alternative.
  rmSync(resolve(project, "src/rejected"), { recursive: true });
  rmSync(resolve(project, generated));
  rmSync(resolve(project, "src/broken.ts"));
  write("eslint.config.js", block("eslint.config", "import js"));
  const manifest = JSON.parse(readFileSync(resolve(project, "package.json")));
  Object.assign(
    manifest.devDependencies,
    documentedPackages(["eslint.config"]),
    {
      "stack-blueprint": manifest.devDependencies["stack-blueprint"],
    },
  );
  write("package.json", JSON.stringify(manifest));
  const eslintInstall = await run("pnpm", ["install", "--no-frozen-lockfile"]);
  if (eslintInstall.code !== 0) {
    throw new Error(`ESLint install failed:\n${eslintInstall.output}`);
  }
  const eslint = ["exec", "eslint", ".", "--max-warnings=0"];
  results.push(await expectResult("eslint", eslint, true));
  writeRejected();
  results.push(await expectResult("eslint rejects", eslint, false, everyRule));
  results.push(
    await expectResult(
      "eslint rejects it from shadcn/ui",
      ["exec", "eslint", generated],
      false,
      /no-banned-packages/,
    ),
  );

  if (results.includes(false)) process.exitCode = 1;
  else
    console.log(
      `Template tests OK: ${results.length} checks on a generated project.`,
    );
} finally {
  stopLeftovers();
  rmSync(folder, { recursive: true, force: true });
}
