// Looks for insecure settings in the workflows of this repository and in the ones that our pages show.
// It needs Docker. The image is the one of the command in stack/security.md.
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { documentedWorkflows } from "./lib/documented-workflows.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");

const { current } = YAML.parse(read("stack.yaml")).security.workflow_scanning;
const image = read("stack/security.md").match(
  /ghcr\.io\/zizmorcore\/zizmor:([\d.]+)@sha256:[0-9a-f]{64}/,
);
if (image?.[1] !== current) {
  throw new Error(
    `stack/security.md must run zizmor ${current}, the version of stack.yaml, with a digest`,
  );
}

const pages = execFileSync("git", ["ls-files", "*.md"], {
  cwd: root,
  encoding: "utf8",
})
  .trim()
  .split("\n");
const files = pages.flatMap((page) => documentedWorkflows(page, read(page)));
const expected = [
  "/repo/.github/dependabot.yml",
  ...readdirSync(join(root, ".github/workflows"))
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => `/repo/.github/workflows/${name}`),
  ...files.map(([path]) => `/pages/${path}`),
];

const directory = mkdtempSync(join(tmpdir(), "blueprint-workflows-"));
try {
  for (const [path, content] of files) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
  const { status, error, stderr } = spawnSync(
    "docker",
    [
      ...["run", "--rm", "--network", "none"],
      ...["--volume", `${root}/.github:/repo/.github:ro`],
      ...["--volume", `${directory}:/pages:ro`],
      ...[image[0], "--offline", "--strict-collection"],
      ...["--min-severity", "medium", "/repo", "/pages"],
    ],
    { encoding: "utf8", stdio: ["ignore", "inherit", "pipe"] },
  );
  if (error) throw error;
  if (status !== 0) {
    process.stderr.write(stderr);
    process.exitCode = status ?? 1;
  } else {
    // An empty folder also has no findings.
    const audited = new Set(
      [...stderr.matchAll(/ completed (.+)$/gm)].map(([, path]) => path),
    );
    const missing = expected.filter((path) => !audited.has(path));
    if (missing.length > 0) {
      throw new Error(`zizmor did not read: ${missing.join(", ")}\n${stderr}`);
    }
    console.log(
      `Workflows OK: zizmor ${current} read ${expected.length} files.`,
    );
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
