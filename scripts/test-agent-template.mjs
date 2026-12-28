// Runs the tests of the agent in TypeScript against a real Postgres, with an HTTP server in the
// place of the model. The agent in Rust is in the script of the Rust templates.
// DATABASE_URL is optional on a workstation and required in CI.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { available } from "./backend-project.mjs";
import {
  applyDocumentedChanges,
  block,
  documentedPackages,
  root,
  writeDocumentedFiles,
  writeFile,
} from "./template-project.mjs";

const project = mkdtempSync(resolve(tmpdir(), "blueprint-agent-"));

function run(...args) {
  console.log(`$ pnpm ${args.join(" ")}`);
  const result = spawnSync("pnpm", args, { cwd: project, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`pnpm ${args.join(" ")} failed`);
}

try {
  // The page takes the migrations, the check of the address, and tsconfig.json from other pages.
  writeDocumentedFiles("rust-agent-records", project, {
    skip: ["src/", "tests/"],
  });
  writeDocumentedFiles("rust-agent", project, {
    skip: ["src/", "tests/", "examples/"],
  });
  writeDocumentedFiles("postgres-jobs", project, {
    skip: ["migrations/", "src/receipts.ts", "src/worker.ts", "test/"],
  });
  writeDocumentedFiles("typescript-agent", project);
  applyDocumentedChanges("typescript-agent", project);
  writeFile(project, "oxlint.config.ts", block("oxlint.config", "import {"));
  writeFile(
    project,
    "package.json",
    JSON.stringify({
      name: "typescript-agent",
      private: true,
      type: "module",
      dependencies: {
        ...documentedPackages(["oxlint.config", "typescript-agent"]),
        // This checkout, packed like the release that the template pins.
        "stack-blueprint": `file:${root}`,
      },
    }),
  );
  run("install", "--no-frozen-lockfile");
  run("exec", "tsc");
  run("exec", "oxlint", "--deny-warnings");
  if (available("DATABASE_URL", process.env.DATABASE_URL)) {
    run("exec", "vitest", "run");
  }
  console.log("typescript-agent OK.");
} finally {
  rmSync(project, { recursive: true, force: true });
}
