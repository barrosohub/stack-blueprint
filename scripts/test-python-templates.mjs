// Builds the Python project documented in templates/, runs the checker on it with --run,
// starts its image, and reads its contract from the web half of the React template.
// Docker and DATABASE_URL are optional on a workstation and required in CI.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { testAgentChat } from "./agent-chat.mjs";
import { available, backendProject } from "./backend-project.mjs";
import {
  applyDocumentedChanges,
  documentedPaths,
  template,
  writeDocumentedFiles,
  writeFile,
} from "./template-project.mjs";

const project = backendProject("python");
const VERSIONS = "src/api/db/migrations/versions";

function check() {
  project.run("uv", ["lock"]);
  project.updateContract();
  // The lint, the formatting, the types, the tests, and the vulnerability scan.
  project.conforms(5);
}

// The first value of a statement, as text.
const QUERY = `import asyncio, asyncpg, sys
async def main():
    connection = await asyncpg.connect(sys.argv[1])
    print(await connection.fetchval(sys.argv[2]))
    await connection.close()
asyncio.run(main())`;
const sql = (address, statement) =>
  project.run("uv", ["run", "python", "-c", QUERY, address, statement], {
    capture: true,
  });

async function withDatabase(use) {
  const address = new URL(process.env.DATABASE_URL);
  const name = `blueprint_${process.pid}`;
  sql(process.env.DATABASE_URL, `create database ${name}`);
  address.pathname = name;
  try {
    await use(address.href);
  } finally {
    sql(process.env.DATABASE_URL, `drop database ${name} with (force)`);
  }
}

// The commands of the page after a change of a model. `id` is the number of the migration.
async function writeMigration(id) {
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
  await withDatabase((address) => {
    for (const command of commands) {
      project.run(
        "sh",
        ["-c", command.replace("--rev-id 0002", `--rev-id ${id}`)],
        {
          env: { DATABASE_URL: address },
        },
      );
    }
  });
  // The new file passes the lint, and the tests find the column in it.
  project.conforms(5);
}

// The owner of the tables applies the migrations, and the API logs in as `app`.
async function testAgentPrograms(owner) {
  const app = new URL(owner);
  [app.username, app.password] = ["app", "app"];
  const env = { ...process.env, DATABASE_URL: app.href };
  const migrate = ["run", "python", "-m", "api", "migrate"];
  // The second time is the next deploy, which has nothing to do.
  for (let deploy = 0; deploy < 2; deploy += 1) {
    project.run("uv", migrate, { env: { DATABASE_URL: owner } });
  }
  sql(owner, "alter role app login password 'app'");
  await testAgentChat("uv", ["run", "python", "dev/chat.py"], {
    cwd: project.api,
    env: { ...env, PYTHONUNBUFFERED: "1" },
    waits: '[waits: give_credit {"customer_id": 7, "cents": 500}]',
    credits: () => sql(owner, "select coalesce(sum(cents), 0) from credits"),
  });
  await project.testAgentImage(owner, app.href);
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
    await writeMigration("0002");

    // The next two parts bring their own 0002, so the project goes back to the one before each.
    rmSync(resolve(project.api, VERSIONS, "0002_add_a_column.py"));
    writeDocumentedFiles("python-postgres", project.api);
    const before = documentedPaths("python-postgres", "####").map((path) => {
      const file = resolve(project.api, path);
      return [file, existsSync(file) ? readFileSync(file, "utf8") : null];
    });
    writeDocumentedFiles("python-postgres", project.api, { heading: "####" });
    applyDocumentedChanges("python-postgres", project.api, "####");
    check();
    for (const [file, content] of before) {
      if (content === null) rmSync(file, { force: true });
      else writeFile(project.api, file, content);
    }

    const migrations = resolve(project.api, "src/api/db");
    for (const page of ["rust-agent-records", "rust-agent"]) {
      const skip = ["src/", "tests/", "examples/"];
      writeDocumentedFiles(page, migrations, { skip });
    }
    writeDocumentedFiles("python-agent", project.api);
    applyDocumentedChanges("python-agent", project.api);
    project.run("uv", ["lock"]);
    project.updateContract();
    await writeMigration("0003");
    await withDatabase(testAgentPrograms);
  }
  console.log("Python templates OK.");
} finally {
  project.remove();
}
