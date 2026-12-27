// Builds the Python project documented in templates/, runs the checker on it with --run,
// starts its image, and reads its contract from the web half of the React template.
// Docker and DATABASE_URL are optional on a workstation and required in CI.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { available, backendProject } from "./backend-project.mjs";
import {
  applyDocumentedChanges,
  template,
  writeDocumentedFiles,
  writeFile,
} from "./template-project.mjs";

const project = backendProject("python");

function check() {
  project.run("uv", ["lock"]);
  project.updateContract();
  // The lint, the formatting, the types, the tests, and the vulnerability scan.
  project.conforms(5);
}

// The commands of the page after a change of a model, on a database of their own.
function writeMigration(server) {
  const name = `blueprint_${process.pid}`;
  const sql = (statement) =>
    project.run("uv", [
      ...["run", "python", "-c"],
      "import asyncio, asyncpg, sys\nasync def main():\n    await (await asyncpg.connect(sys.argv[1])).execute(sys.argv[2])\nasyncio.run(main())",
      server,
      statement,
    ]);
  const file = "src/api/notes/__init__.py";
  const model = readFileSync(resolve(project.api, file), "utf8");
  const column = "    text: Mapped[str] = mapped_column(Text)\n";
  if (!model.includes(column)) throw new Error("the model has no text");
  writeFile(
    project.api,
    file,
    model.replace(
      column,
      `${column}    author: Mapped[str | None] = mapped_column(Text)\n`,
    ),
  );
  const commands = template("python-postgres").match(/^uv run alembic .+$/gm);
  if (commands?.length !== 2) throw new Error("the page has other commands");
  const address = new URL(server);
  address.pathname = name;
  sql(`create database ${name}`);
  try {
    for (const command of commands) {
      project.run("sh", ["-c", command], {
        env: { DATABASE_URL: address.href },
      });
    }
  } finally {
    sql(`drop database ${name} with (force)`);
  }
  // The new file passes the lint, and the tests find the column in it.
  project.conforms(5);
}

try {
  project.writeApi();
  check();
  project.testContract();
  await project.testContainers();
  if (available("DATABASE_URL", process.env.DATABASE_URL)) {
    writeDocumentedFiles("python-postgres", project.api);
    applyDocumentedChanges("python-postgres", project.api);
    check();
    writeMigration(process.env.DATABASE_URL);
  }
  console.log("Python templates OK.");
} finally {
  project.remove();
}
