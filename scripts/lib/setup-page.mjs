// Follows guides/new-project-setup.md like a person who knows nothing else: it runs the commands of a step,
// writes the files that the step shows, and copies the files of the templates that it links. What the page forgets
// stays missing, and the checks of the project fail.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import {
  copyLinked,
  mergeJson,
  root,
  SETUP_PAGE,
  writeFile,
} from "../template-project.mjs";
import { nodes, parse, plainText } from "./markdown.mjs";

// On Windows, the first `bash` of the PATH can be the one of WSL.
const BASH =
  process.platform === "win32"
    ? "C:\\Program Files\\Git\\bin\\bash.exe"
    : "bash";

// Three differences from what a person runs. A computer in CI has no libraries for a browser.
const commandsOf = (code) =>
  code
    .replaceAll(
      /github:barrosohub\/stack-blueprint#v[\d.]+/g,
      () => `file:${root}`,
    )
    .replace(
      "playwright install",
      `playwright install${process.env.CI ? " --with-deps" : ""} chromium`,
    );

/** Runs commands in the shell, and returns what they wrote. */
export function runCommands(code, directory) {
  const { status, stdout, stderr, error } = spawnSync(
    BASH,
    ["-e", "-o", "pipefail", "-c", commandsOf(code)],
    {
      cwd: directory,
      encoding: "utf8",
      // An agent has no terminal to answer a question.
      stdio: ["ignore", "pipe", "pipe"],
      // The lowest version that the page accepts, so that a new release does not change this test.
      env: { ...process.env, pnpm_config_resolution_mode: "lowest-direct" },
    },
  );
  if (error) throw error;
  if (status !== 0) {
    throw new Error(`Exit ${status}:\n${code}\n${stdout}${stderr}`);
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
