// Follows guides/new-project-setup.md like a person who knows nothing else: it runs the commands of a step,
// writes the files that the step shows, and copies the files of the templates that it links. What the page forgets
// stays missing, and the checks of the project fail. It does not read the sentences, so an instruction that is only
// in a sentence has no test. Neither has the folder for the hooks of shadcn/ui, which its first components do not use.
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { posix, resolve } from "node:path";
import {
  copyLinked,
  mergeJson,
  root,
  SETUP_PAGE,
  writeFile,
} from "../template-project.mjs";
import { nodes, parse, plainText } from "./markdown.mjs";
import { ownGit } from "./own-git.mjs";

// On Windows, the first `bash` of the PATH can be the one of WSL.
const BASH =
  process.platform === "win32"
    ? "C:\\Program Files\\Git\\bin\\bash.exe"
    : "bash";

// What a person runs, with three differences: this checkout in place of the release, only one of the three browsers,
// and its libraries, which a computer in CI does not have.
const commandsOf = (code) =>
  code
    .replaceAll(
      /github:barrosohub\/stack-blueprint#v[\d.]+/g,
      () => `file:${root}`,
    )
    .replace(
      "playwright install",
      `playwright install${process.env.CI ? " --with-deps" : ""} chromium`,
    )
    .replace("pnpm test:e2e", "pnpm test:e2e --project=chromium");

/**
 * Runs commands in the shell, and returns what they wrote. On Linux they have a terminal, as for a person, so a command
 * that asks a question gets no answer and fails.
 */
export function runCommands(code, directory) {
  // The second in which each command started, for the error of a slow step.
  const times = `${directory}.times`;
  const script = `exec 9>'${times}'\nBASH_XTRACEFD=9 PS4='$SECONDS s: '\nset -ex -o pipefail\n${commandsOf(code)}`;
  const [command, ...args] =
    process.platform === "linux"
      ? // Without a width, the progress line of shadcn/ui never ends.
        ["script", "-qefc", `stty cols 120 rows 40\n${script}`, "/dev/null"]
      : [BASH, "-c", script];
  const { status, stdout, stderr, error } = spawnSync(command, args, {
    cwd: directory,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    // The packages of Ubuntu that a browser needs once took more than three minutes in CI.
    timeout: 300_000,
    maxBuffer: 50_000_000,
    env: {
      // The page runs `git init`, and the hook that it installs must work.
      ...ownGit(process.env, { keepsHooks: true }),
      SHELL: "/bin/bash",
      // A person does not have these. With them, some tools ask nothing, and Playwright does not build.
      CI: undefined,
      CONTINUOUS_INTEGRATION: undefined,
      GITHUB_ACTIONS: undefined,
      // The lowest version that the page accepts, so that few new releases change this test. The packages that shadcn/ui
      // chooses, and its components, are always the current ones.
      pnpm_config_resolution_mode: "lowest-direct",
    },
  });
  const started = readFileSync(times, "utf8");
  rmSync(times);
  if (status !== 0) {
    throw new Error(
      `Exit ${error?.code ?? status}:\n${code}\n${`${stdout}${stderr}`.slice(-20_000)}\nCommands:\n${started}`,
    );
  }
  return stdout;
}

/** The content of each step, without the parts whose headings are in `skip`. */
function readSteps(skip) {
  const steps = {};
  let step;
  let isSkipped = false;
  const page = parse(readFileSync(resolve(root, SETUP_PAGE), "utf8"));
  for (const node of page.children) {
    if (node.type === "heading") {
      const title = plainText(node);
      if (node.depth === 2) {
        step = [];
        const number = title.match(/^Step (\d+)/)?.[1];
        if (number) steps[number] = step;
      }
      isSkipped = skip.includes(title);
    } else if (!isSkipped) {
      step?.push(node);
    }
  }
  return steps;
}

/**
 * Follows these steps in order, and returns the folder where they end. `skip` has the headings of what only some
 * projects need. `run` receives the commands.
 */
export function followSteps(
  numbers,
  folder,
  { skip = [], run = runCommands } = {},
) {
  const steps = readSteps(skip);
  for (const number of numbers) {
    if (!steps[number]) throw new Error(`${SETUP_PAGE}: no step ${number}`);
    // The file that the text before a block names, such as "Add to `package.json`".
    let named;
    for (const node of steps[number]) {
      const { lang, value } = node;
      if (node.type !== "code") {
        for (const child of nodes(node)) {
          if (
            child.type === "inlineCode" &&
            /^[\w./-]+\.\w+$/.test(child.value)
          )
            named = child.value;
          if (child.type === "link")
            copyLinked(
              posix.join(posix.dirname(SETUP_PAGE), child.url),
              folder,
            );
        }
      } else if (lang === "bash") {
        run(value, folder);
        // The next commands continue in the folder where these ones ended.
        const moved = value.match(/^cd (\S+)$/m)?.[1];
        if (moved) folder = resolve(folder, moved);
      } else if (lang === "json") {
        mergeJson(folder, named, JSON.parse(value));
      } else if (lang) {
        const path =
          value.match(/^(?:\/\/|\/\*|<!--) (\S+\.\w+)/)?.[1] ?? named;
        if (!path) throw new Error(`Step ${number}: a block without a file`);
        writeFile(folder, path, `${value}\n`);
      }
    }
  }
  return folder;
}
