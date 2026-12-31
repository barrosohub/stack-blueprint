// A copy of this repository, for a test that plants a defect and runs the real scripts.
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { root } from "./example-project.mjs";

/**
 * Gives `use` the path of a file in the copy, and a way to run one of its scripts from another folder. The copy has the files that Git
 * knows and the new ones, and it does not stay after a failure.
 */
export async function withRepositoryCopy(use) {
  const folder = mkdtempSync(resolve(tmpdir(), "blueprint-copy-"));
  const copy = (...path) => resolve(folder, "copy", ...path);
  try {
    const files = execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: root, encoding: "utf8" },
    );
    for (const file of files.split("\0").filter(Boolean)) {
      // A link of the repository, or a file that this change removes.
      if (!lstatSync(resolve(root, file), { throwIfNoEntry: false })?.isFile())
        continue;
      mkdirSync(dirname(copy(file)), { recursive: true });
      cpSync(resolve(root, file), copy(file));
    }
    symlinkSync(resolve(root, "node_modules"), copy("node_modules"));
    const run = (script, ...args) =>
      spawnSync(process.execPath, [copy("scripts", script), ...args], {
        cwd: folder,
        encoding: "utf8",
      });
    await use({ copy, run });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
