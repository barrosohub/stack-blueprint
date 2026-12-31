// Runs the scripts and the commands of targets/own-server.md with Docker: a deploy, versions that
// do not start, a backup, and a restore. A small web server takes the place of the API, `rclone
// serve s3` the place of R2, and this process the place of the monitor.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { available } from "./backend-project.mjs";
import {
  applyDocumentedChanges,
  template,
  writeDocumentedFiles,
  writeFile,
} from "./template-project.mjs";
import "./lib/use-own-git.mjs";

const PAGE = "../targets/own-server";
// Each part has its own server, so both run at the same time. Name one to run only that.
const PARTS = ["deploy", "restore"];
const part = process.argv[2];
const project = `blueprint-own-server-${process.pid}`;
const directory = resolve(tmpdir(), project);
const [repository, server, home] = ["repository", "server", "home"].map(
  (name) => resolve(directory, name),
);
const copies = resolve(home, "backups/api");
const bucket = `${project}-bucket`;
let composeFile;

// Asynchronous, because the monitor in this process answers while a script runs.
function start(command, args, cwd = server) {
  console.log(`$ ${command} ${args.join(" ")}`);
  return new Promise((done, fail) => {
    let output = "";
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, HOME: home },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (text) => (output += text));
    }
    child.on("error", fail);
    child.on("close", (status) => done({ status, output: output.trim() }));
  });
}

async function run(command, args, cwd) {
  const { status, output } = await start(command, args, cwd);
  assert.equal(status, 0, `${command} ${args.join(" ")} failed:\n${output}`);
  return output;
}

const compose = (...args) => run("docker", ["compose", ...args]);
const sql = (statement) =>
  compose(
    ...["exec", "-T", "db", "psql", "--username", "postgres"],
    ...["--dbname", "app", "--tuples-only", "--no-align", "--quiet"],
    ...["--set", "ON_ERROR_STOP=1", "--command", statement],
  );

// Another program that uses the database, such as a worker. It ends with the database.
async function session(statement) {
  const end = start("docker", [
    ...["compose", "exec", "-T", "db", "psql", "--username", "postgres", "app"],
    ...["--command", statement],
  ]);
  while (
    (await sql(
      "select count(*) from pg_stat_activity where wait_event = 'PgSleep'",
    )) === "0"
  );
  // In an object, because `await` would wait for the end of the promise.
  return { end };
}

function change(path, changes) {
  let content = readFileSync(resolve(repository, path), "utf8");
  for (const [before, after] of changes) {
    assert.equal(content.split(before).length, 2, `${path}: ${before}`);
    content = content.replace(before, () => after);
  }
  writeFile(repository, path, content);
}

// This web server ignores SIGTERM, and Docker would wait 30 seconds for each replacement.
const image = (command) =>
  `FROM busybox:1.37\nSTOPSIGNAL SIGKILL\nRUN mkdir /www && echo ok > /www/health\nCMD ${command}\n`;
const SERVES = image("httpd -f -p 8080 -h /www");

async function release(tag, dockerfile, compose = composeFile) {
  const git = (...args) =>
    run(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      repository,
    );
  writeFile(repository, "compose.yaml", compose);
  writeFile(repository, "Dockerfile", dockerfile);
  writeFile(repository, "version", tag);
  await git("add", ".");
  await git("commit", "--quiet", "--message", tag);
  await git("tag", tag);
}

const FAILS = [
  ...["stops", "no-image", "no-answer", "not-valid", "new-worker"],
  "no-tag",
];

async function testDeploy(address) {
  const deploy = (tag) => start("./deploy.sh", [tag]);
  const isPublished = async (tag) => {
    assert.equal(readFileSync(resolve(server, "version"), "utf8"), tag);
    assert.equal((await fetch(`${address}/health`)).status, 200);
  };

  // The checkout replaces the script while it runs. A shell that reads it in parts would run this.
  const script = readFileSync(resolve(repository, "deploy.sh"), "utf8");
  const other = script.replace(/^/gm, "exit 9\n");
  writeFile(repository, "deploy.sh", other);
  await release("v2", SERVES);
  writeFile(repository, "deploy.sh", script);
  await release("v3", SERVES);
  let result = await deploy("v2");
  assert.equal(result.status, 0, result.output);
  await isPublished("v2");
  await run("git", ["checkout", "--quiet", "v3"]);
  result = await deploy("v3");
  assert.equal(result.status, 0, result.output);

  await release("stops", image("false"));
  await release("no-image", "FROM busybox:1.37\nRUN false\n");
  await release("no-answer", image("httpd -f -p 8080 -h /tmp"));
  await release("not-valid", SERVES, `${composeFile}\nservices: {}\n`);
  const worker = "  worker: { image: busybox:1.37, command: sleep 600 }\n";
  await release(
    "new-worker",
    image("false"),
    composeFile.replace("\nservices:\n", (line) => line + worker),
  );
  // The connection ended in the middle of a deploy, so the folder has a version that never worked.
  await run("git", ["fetch", "--quiet", "--tags"]);
  await run("git", ["checkout", "--quiet", "stops"]);
  for (const tag of FAILS) {
    result = await deploy(tag);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, new RegExp(`${tag} failed`));
    assert.doesNotMatch(result.output, /does not answer either/);
    await isPublished("v3");
    const names = await compose("ps", "--services", "--orphans=true");
    assert.deepEqual(names.split("\n").sort(), ["api", "db"], tag);
  }

  // Git keeps an edit of a tracked file, and refuses the version. compose.override.yaml, which this
  // test has from the start, did not stop any deploy.
  await release("v4", SERVES, `${composeFile}# next version\n`);
  writeFile(server, "compose.yaml", `${composeFile}# edited on the server\n`);
  result = await deploy("v4");
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /would be overwritten by checkout:\s+compose/);
  writeFile(server, "compose.yaml", composeFile);
  result = await deploy("v4");
  assert.equal(result.status, 0, result.output);
  await isPublished("v4");
}

async function testBackup(reports) {
  const backup = async (status) => {
    reports.length = 0;
    const result = await start("./backup.sh", []);
    assert.equal(result.status === 0, status === "ok", result.output);
    assert.deepEqual(reports, [`/cron/backup/?status=${status}`]);
  };
  const local = () => readdirSync(copies);
  const remote = async () =>
    (await run("docker", ["exec", bucket, "ls", "/data/my-backups/api"]))
      .split("\n")
      .filter(Boolean);

  // The role is what the migration of the agent records creates.
  await sql(
    "create table notes (text text not null); create role app; grant select on notes to app;" +
      "insert into notes select 'note ' || n from generate_series(1, 1000) n",
  );
  await backup("ok");
  assert.deepEqual(local(), []);
  const [copy] = await remote();
  assert.match(copy, /^\d{8}T\d{6}Z\.dump$/);

  // The database stops in the middle of a copy.
  const lock = await session("begin; lock table notes; select pg_sleep(60)");
  const interrupted = backup("error");
  while (!local().length) await new Promise((done) => setTimeout(done, 100));
  await compose("kill", "db");
  await interrupted;
  await lock.end;
  assert.deepEqual(local(), []);
  await compose("up", "--detach", "--wait", "db");

  // The other place does not answer. The new copy stays for the next day, and an old one leaves.
  await run("docker", ["stop", bucket]);
  const old = resolve(copies, "20200101T000000Z.dump");
  writeFile(copies, "20200101T000000Z.dump", "old");
  utimesSync(old, new Date(0), new Date(0));
  await backup("error");
  assert.equal(local().length, 1);
  assert.notEqual(local()[0], "20200101T000000Z.dump");
  await run("docker", ["start", bucket]);
  await backup("ok");
  assert.deepEqual(local(), []);
  assert.equal((await remote()).length, 3);
  return copy;
}

// Runs the commands of "Restore a copy", in the order of the page.
async function testRestore(copy) {
  const section = template(PAGE)
    .split("### Restore a copy")[1]
    .split(/^## /m)[0];
  const blocks = [...section.matchAll(/^ *```sh\n([^]*?)^ *```$/gm)];
  const commands = blocks.map(([, code]) => {
    const command = code.replaceAll("20261228T030000Z.dump", copy);
    return () => start("sh", ["-e", "-c", command]);
  });
  assert.equal(commands.length, 5);
  const [bring, empty, user, restore, clean] = commands;
  const ok = async (command) => {
    const { status, output } = await command();
    assert.equal(status, 0, output);
  };
  const rows = () => sql("select count(*) || max(text) from notes");
  const expected = await rows();

  await sql("delete from notes");
  await ok(bring);
  const worker = await session("select pg_sleep(60)");
  await ok(empty);
  await worker.end;
  await ok(user).catch(() => {}); // This server has the user already.
  await ok(restore);
  assert.equal(await rows(), expected);
  await ok(clean);

  // A new server.
  await compose("down", "--volumes");
  rmSync(home, { recursive: true });
  mkdirSync(home);
  await ok(bring);
  await ok(empty);
  const { status, output } = await restore();
  assert.notEqual(status, 0);
  assert.match(output, /role "app" does not exist/);
  assert.equal(await sql("select to_regclass('notes') is null"), "t");
  await ok(user);
  await ok(restore);
  assert.equal(await rows(), expected);
  await ok(clean);
  assert.match(await compose("ps", "api"), /Up/);
  assert.deepEqual(readdirSync(resolve(home, "restore")), []);
}

async function testCopies(reports) {
  await run("docker", [
    ...["run", "--detach", "--name", bucket, "--entrypoint", "sh"],
    ...["rclone/rclone:1.76.1", "-c"],
    "mkdir -p /data/my-backups && exec rclone serve s3 --addr :8080 --auth-key key,secret /data",
  ]);
  const host = await run("docker", [
    ...[
      "inspect",
      "--format",
      "{{.NetworkSettings.Networks.bridge.IPAddress}}",
    ],
    bucket,
  ]);
  writeFile(
    server,
    "r2.env",
    `RCLONE_CONFIG_R2_TYPE=s3
RCLONE_CONFIG_R2_PROVIDER=Other
RCLONE_CONFIG_R2_ENDPOINT=http://${host}:8080
RCLONE_CONFIG_R2_ACCESS_KEY_ID=key
RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=secret
RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
`,
  );
  await testRestore(await testBackup(reports));
}

const free = async () => {
  const probe = createServer().listen(0, "127.0.0.1");
  await new Promise((done) => probe.once("listening", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
};

const reports = [];
const monitor = createServer((request, response) => {
  reports.push(request.url);
  response.end();
}).listen(0, "127.0.0.1");

const docker = spawnSync("docker", ["compose", "version"]).status === 0;
if (!part) {
  const ends = PARTS.map((name) => {
    const child = spawn(process.execPath, [process.argv[1], name], {
      stdio: "inherit",
    });
    return new Promise((done) => child.on("close", done));
  });
  if ((await Promise.all(ends)).some((code) => code !== 0))
    process.exitCode = 1;
} else if (available("Docker", docker)) {
  try {
    const address = `http://127.0.0.1:${await free()}`;
    for (const path of [repository, server, home]) {
      mkdirSync(path, { recursive: true });
    }
    await run("git", ["init", "--quiet"], repository);
    writeFile(
      repository,
      "compose.yaml",
      template("rust-api").match(/^name: my-app\n[^]+?(?=^```)/m)[0],
    );
    applyDocumentedChanges(PAGE, repository);
    writeDocumentedFiles(PAGE, repository, { skip: ["compose.yaml"] });
    writeFile(repository, ".gitignore", "*.env\n");
    change("compose.yaml", [["name: my-app", `name: ${project}`]]);
    change("deploy.sh", [
      ["https://api.example.com", address],
      ["TRIES=20", "TRIES=2"],
    ]);
    change("backup.sh", [
      [
        "https://o1.ingest.sentry.io/api/2/cron/backup/public-key/",
        `http://127.0.0.1:${monitor.address().port}/cron/backup/`,
      ],
    ]);
    for (const script of ["deploy.sh", "backup.sh"]) {
      chmodSync(resolve(repository, script), 0o755);
    }
    composeFile = readFileSync(resolve(repository, "compose.yaml"), "utf8");
    await release("v1", SERVES);

    await run("git", ["clone", "--quiet", repository, server], directory);
    // The settings of this server only. The tunnel stays out because it needs an account.
    const services = {
      api: { ports: [`${address.slice("http://".length)}:8080`] },
      tunnel: { profiles: ["with-an-account"] },
    };
    writeFile(server, "compose.override.yaml", JSON.stringify({ services }));
    writeFile(server, "tunnel.env", "TUNNEL_TOKEN=not-a-token\n");
    writeFile(server, "db.env", "POSTGRES_PASSWORD=test\nPOSTGRES_DB=app\n");
    await compose("up", "--detach", "--build", "--wait");
    await (part === "deploy" ? testDeploy(address) : testCopies(reports));
    console.log(`Own server OK: ${part}.`);
  } finally {
    await start("docker", ["rm", "--force", "--volumes", bucket], directory);
    await start("docker", [
      ...["compose", "--project-name", project, "down"],
      ...["--volumes", "--rmi", "local"],
    ]);
    rmSync(directory, { recursive: true, force: true });
  }
}
monitor.close();
