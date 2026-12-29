// Looks for insecure settings in the workflows of this repository and in the ones that our pages show.
// It needs Docker. The image comes from the page, so the documented command is the one that runs.
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { documentedWorkflows } from "./lib/documented-workflows.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");

const image = read("stack/security.md").match(
  /ghcr\.io\/zizmorcore\/zizmor:[\d.]+@sha256:[0-9a-f]{64}/,
)?.[0];
if (!image) throw new Error("stack/security.md: no zizmor image with a digest");

const pages = execFileSync("git", ["ls-files", "*.md"], {
  cwd: root,
  encoding: "utf8",
})
  .trim()
  .split("\n");
const files = pages.flatMap((page) => documentedWorkflows(page, read(page)));
if (!files.some(([path]) => path.startsWith("templates/github-actions-ci.md/")))
  throw new Error("The workflow of templates/github-actions-ci.md is missing");

const directory = mkdtempSync(join(tmpdir(), "blueprint-workflows-"));
try {
  for (const [path, content] of files) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
  console.log(`${files.length} files from the pages, and this repository`);
  const { status, error } = spawnSync(
    "docker",
    [
      ...["run", "--rm", "--network", "none"],
      ...["--volume", `${root}/.github:/repo/.github:ro`],
      ...["--volume", `${directory}:/pages:ro`],
      ...[image, "--offline", "--strict-collection"],
      ...["--min-severity", "medium", "/repo", "/pages"],
    ],
    { stdio: "inherit" },
  );
  if (error) throw error;
  process.exitCode = status ?? 1;
} finally {
  rmSync(directory, { recursive: true, force: true });
}
