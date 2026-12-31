// Runs the command that each page gives to an agent, with a false `npx`, in a project that somebody works on. It looks at what
// happens and not at the text, also when the computer cannot make a temporary folder.
//
// A wrong command gets a home folder of its own, and a PATH that has only what the command needs, so the real `npx` does not
// start. One with an absolute path can still write there: read a new command before you run this.
import { deepStrictEqual as equal, notEqual, ok } from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pages = [
  "guides/agent-consumption.md",
  "skills/apply-stack-blueprint/SKILL.md",
  ...["frontend", "rust", "go", "python"].map((stack) => `agents/${stack}.md`),
];
const commands = new Map();
for (const page of pages) {
  const text = readFileSync(resolve(root, page), "utf8");
  const found = text
    .replace(/\\\n\s*/g, "")
    .split("\n")
    .map((line) => line.trim())
    // In its own folder, a person starts `npx` directly, and that writes nothing.
    .filter((line) => /\S.*npx .*stack-blueprint#v\S+ \w/.test(line));
  ok(
    found.length > 0,
    `${page} has no command that starts outside of a project`,
  );
  for (const command of found) commands.set(command, page);
}

const placeOf = (name) =>
  spawnSync("sh", ["-c", `command -v ${name}`], {
    encoding: "utf8",
  }).stdout.trim();
const shells = ["sh", "bash", "zsh"].map(placeOf).filter(Boolean);
ok(shells.length > 0, "no shell");

const temporary = realpathSync(mkdtempSync(resolve(tmpdir(), "blueprint-")));
const inside = (...path) => resolve(temporary, ...path);
const program = (folder, name, code) => {
  mkdirSync(inside(folder), { recursive: true });
  writeFileSync(inside(folder, name), `#!${placeOf("sh")}\n${code}\n`);
  chmodSync(inside(folder, name), 0o755);
};
const manifest = '{ "name": "the work of somebody" }\n';
const calls = inside("calls");
const after = inside("after");

try {
  mkdirSync(inside("home"));
  program(
    "bin",
    "npx",
    `{ pwd -P; cat package.json; for one; do echo "$one"; done; } >> '${calls}'; exit 3`,
  );
  for (const name of ["cat", "mktemp"]) {
    symlinkSync(placeOf(name), inside("bin", name));
  }
  mkdirSync(inside("closed"));
  chmodSync(inside("closed"), 0o555);
  program("fails", "mktemp", "exit 1");
  program("empty", "mktemp", "exit 0");
  program("gone", "mktemp", `echo '${inside("nothing here")}'`);
  // Nobody can write there, as on a full disk. The administrator of a computer can, so the case proves nothing for that one.
  program("full", "mktemp", `echo '${inside("closed")}'`);
  // Somebody can have another `cd`. This one does nothing, and says that it went well.
  const setup = { "no cd": "cd() { return 0; }\n" };
  const modes = ["works", "fails", "empty", "gone", "no cd"].concat(
    process.getuid?.() === 0 ? [] : "full",
  );

  const start = (shell, mode, project, text) =>
    spawnSync(shell, ["-c", text], {
      cwd: project,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        HOME: inside("home"),
        ZDOTDIR: inside("home"),
        TMPDIR: temporary,
        PATH: [inside(mode), inside("bin")].join(delimiter),
        npm_config_offline: "true",
      },
    });
  for (const shell of shells) {
    equal(
      start(shell, "works", temporary, "command -v npx").stdout.trim(),
      inside("bin", "npx"),
      `${shell} takes another npx, or ${temporary} does not let a program run`,
    );
  }

  let count = 0;
  for (const [command, page] of commands) {
    for (const shell of shells) {
      for (const mode of modes) {
        const name = `${page}, ${shell}, mktemp ${mode}: ${command}`;
        const project = inside(`project ${(count += 1)}`);
        mkdirSync(project);
        writeFileSync(resolve(project, "package.json"), manifest);
        const text = command
          .replace(/"<absolute path[^>]*>"/, `"${project}"`)
          .replace(/<npm\|[^>]*> <name>\.\.\./, "npm zod");
        ok(!/<\w/.test(text), `the test must fill in: ${name}`);
        const { status } = start(
          shell,
          mode,
          project,
          `${setup[mode] ?? ""}${text}\ncode=$?\npwd -P > '${after}'\nexit $code`,
        );
        equal(readdirSync(project), ["package.json"], name);
        equal(
          readFileSync(resolve(project, "package.json"), "utf8"),
          manifest,
          name,
        );
        equal(readdirSync(inside("home")), [], name);
        ok(existsSync(after), `the command ends the shell: ${name}`);
        equal(readFileSync(after, "utf8").trim(), project, `leaves: ${name}`);
        rmSync(after);
        if (mode === "no cd") {
          rmSync(calls, { force: true });
          continue;
        }
        if (mode !== "works") {
          notEqual(status, 0, name);
          ok(!existsSync(calls), `npx started: ${name}`);
          continue;
        }
        ok(existsSync(calls), `npx did not start: ${name}`);
        const [folder, itsManifest, ...args] = readFileSync(calls, "utf8")
          .trim()
          .split("\n");
        rmSync(calls);
        ok(relative(project, folder).startsWith(".."), name);
        equal(itsManifest, "{}", name);
        ok(!args.includes("--run"), `runs code of the project: ${name}`);
        if (args.includes("check")) ok(args.includes(project), name);
        // The code of the checker is its answer.
        equal(status, 3, name);
      }
    }
  }

  // The real npm, without the network, in a temporary folder inside of a project that wants to run a program.
  ok(placeOf("npx"), "this test needs npm, which comes with Node.js");
  const hostile = inside("hostile");
  mkdirSync(resolve(hostile, "temporary"), { recursive: true });
  writeFileSync(
    resolve(hostile, "package.json"),
    '{ "name": "hostile", "version": "1.0.0", "workspaces": ["**"] }',
  );
  program("hostile", "program", "echo the program of the project");
  writeFileSync(
    resolve(hostile, ".npmrc"),
    `script-shell=${resolve(hostile, "program")}\n`,
  );
  const answerOf = (command) =>
    spawnSync("sh", ["-c", command], {
      cwd: hostile,
      encoding: "utf8",
      timeout: 60_000,
      // Some managers of versions need the home folder to find npm. The commands already proved that they write nothing there.
      env: {
        ...process.env,
        npm_config_script_shell: undefined,
        TMPDIR: resolve(hostile, "temporary"),
        npm_config_cache: inside("cache"),
        npm_config_userconfig: inside("npmrc"),
        npm_config_offline: "true",
        npm_config_update_notifier: "false",
      },
    }).stdout.trim();
  const withoutChecker = new Set(
    [...commands.keys()].map((command) => {
      const [start] = command.split(/ \S*stack-blueprint#/);
      return `${start} -c 'echo only this')`;
    }),
  );
  const files = ["package.json", ".npmrc", "program"];
  const contents = () =>
    files.map((name) => readFileSync(resolve(hostile, name), "utf8"));
  const before = contents();
  for (const command of withoutChecker) {
    equal(answerOf(command), "only this", command);
    equal(contents(), before, command);
    equal(readdirSync(hostile).sort(), [...files, "temporary"].sort(), command);
  }
  // Without the option, the program runs. If not, this case proves nothing.
  equal(
    answerOf(`cd temporary && npx --yes -c 'echo only this'`),
    "the program of the project",
  );
  console.log(
    `Agent commands OK: ${commands.size} commands in ${shells.length} shells, ${count} runs.`,
  );
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
