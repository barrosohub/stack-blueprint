// What the tests of the Go and of the Python templates share. The API goes to `apps/api`, and
// the web half of the React template to `apps/web`, in a new directory.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  block,
  root,
  stack,
  template,
  writeDocumentedFiles,
  writeFile,
  writeFrontend,
} from "./template-project.mjs";

export function available(name, ready) {
  // Among the machines of GitHub, only the ones with Linux run Linux containers and a database.
  if (process.platform !== "linux" && process.env.CI) {
    console.log(`Skipped: CI has ${name} only on Linux.`);
    return false;
  }
  if (ready) return true;
  if (process.env.CI) throw new Error(`${name} is required in CI`);
  console.log(`Skipped: ${name} is not available.`);
  return false;
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      return await fetch(url, { signal: AbortSignal.timeout(5000) });
    } catch {
      await new Promise((done) => setTimeout(done, 200));
    }
  }
  throw new Error(`${url} did not answer`);
}

/** `language` is the first word of the template and of the profile: `go` for `go-api`. */
export function backendProject(language) {
  const directory = mkdtempSync(resolve(tmpdir(), `blueprint-${language}-`));
  const api = resolve(directory, "apps/api");
  const image = `blueprint-${language}-template`;
  const page = `${language}-api`;
  mkdirSync(resolve(directory, ".git"));

  function run(command, args, options = {}) {
    console.log(`$ ${command} ${args.join(" ")}`);
    const result = spawnSync(command, args, {
      cwd: options.cwd ?? api,
      encoding: "utf8",
      stdio: options.capture ? ["ignore", "pipe", "inherit"] : "inherit",
      env: { ...process.env, ...options.env },
      // On Windows, pnpm is a command file, which needs a shell.
      shell: process.platform === "win32" && command === "pnpm",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      if (options.capture) console.log(result.stdout);
      throw new Error(`${command} ${args[0]} failed`);
    }
    return result.stdout?.trim();
  }

  function writeApi() {
    writeDocumentedFiles(page, api);
    writeFile(
      api,
      "blueprint.config.json",
      JSON.stringify({
        blueprint_version: stack.blueprint_version,
        profiles: [page],
      }),
    );
  }

  // The command of `just openapi`.
  function updateContract() {
    const [, command] = template(page).match(
      /^openapi:\n +UPDATE_OPENAPI=1 (.+)$/m,
    );
    const [program, ...args] = command.split(" ");
    run(program, args, { env: { UPDATE_OPENAPI: "1" } });
  }

  /** `count` is how many commands the profile has. */
  function conforms(count) {
    const checker = resolve(root, "scripts/check-project-conformance.mjs");
    const report = JSON.parse(
      run(
        process.execPath,
        [checker, "--project", api, "--run", "--format", "json"],
        { capture: true },
      ),
    );
    if (report.summary.checks_passed !== count) {
      throw new Error(
        `${report.summary.checks_passed} checks ran, not ${count}`,
      );
    }
  }

  // The same screen that react-rust.md reads from the Rust API.
  function testContract() {
    const orval = template("react-rust").match(/orval@\^(\d+\.\d+\.\d+)/)[1];
    writeFrontend(resolve(directory, "apps/web"), {
      name: "web",
      packageManager: undefined,
      scripts: { contract: "orval" },
      devDependencies: { orval },
    });
    writeDocumentedFiles("react-rust", directory, {
      skip: ["apps/api/", ".github/", "package.json"],
    });
    writeFile(directory, "package.json", block(page, "{"));
    const env = { CI: "true" };
    run("pnpm", ["install", "--no-frozen-lockfile"], { cwd: directory, env });
    run("pnpm", ["contract"], { cwd: directory, env });
    run("pnpm", ["--filter", "web", "typecheck"], { cwd: directory, env });
  }

  async function testImage() {
    run("docker", ["build", "--tag", image, "."]);
    const id = run(
      "docker",
      ["run", "--detach", "--publish", "127.0.0.1::8080", image],
      { capture: true },
    );
    try {
      const address = run("docker", ["port", id, "8080"], { capture: true });
      // The second path also proves that the image has a time zone database.
      for (const path of ["/health", "/api/clock/America/Sao_Paulo"]) {
        const response = await waitFor(`http://${address}${path}`);
        if (!response.ok) throw new Error(`${path}: ${response.status}`);
      }
      // Another code would mean that SIGTERM stopped the API before it could finish.
      run("docker", ["stop", "--time", "10", id]);
      const code = run(
        "docker",
        ["inspect", "--format", "{{.State.ExitCode}}", id],
        { capture: true },
      );
      if (code !== "0") throw new Error(`exit code ${code} after SIGTERM`);
      // Also the lines of the libraries.
      const logs = run("docker", ["logs", id], { capture: true }).split("\n");
      const events = logs.map((line) => JSON.parse(line));
      if (!events.some(({ route }) => route === "/api/clock/{area}/{city}")) {
        throw new Error("the log has no line for the request");
      }
    } finally {
      run("docker", ["logs", id]);
      run("docker", ["rm", "--force", id]);
    }
  }

  // The page tells the reader to copy the file of the Rust template, without the settings of
  // Rust.
  async function testCompose() {
    const file = template("rust-api").match(/^name: my-app\n[^]+?(?=^```)/m)[0];
    const settings = /^ {4}environment:\n {6}RUST_LOG: info\n/m;
    if (!settings.test(file)) throw new Error("compose.yaml: no environment");
    writeFile(api, "compose.yaml", file.replace(settings, ""));
    writeFile(api, "tunnel.env", "TUNNEL_TOKEN=not-a-token\n");
    // The real file opens no port, and the tunnel stays out because it needs an account.
    const services = { api: { image, ports: ["127.0.0.1::8080"] } };
    writeFile(api, "compose.test.yaml", JSON.stringify({ services }));
    const files = ["--file", "compose.yaml", "--file", "compose.test.yaml"];
    const compose = (args, options) =>
      run(
        "docker",
        ["compose", "--project-name", image, ...files, ...args],
        options,
      );
    try {
      compose(["up", "--detach", "--no-build", "api"]);
      const address = compose(["port", "api", "8080"], { capture: true });
      const response = await waitFor(`http://${address}/health`);
      if (!response.ok) throw new Error(`compose: ${response.status}`);
    } finally {
      compose(["logs", "api"]);
      compose(["down", "--volumes"]);
    }
  }

  // The image of an agent: the owner applies the migrations, and the API logs in as `app`.
  async function testAgentImage(owner, app) {
    const agent = `blueprint-${language}-agent`;
    const start = ["run", "--rm", "--network", "host", "--read-only"];
    run("docker", ["build", "--tag", agent, "."]);
    const databaseUrl = (address) => ["--env", `DATABASE_URL=${address}`];
    run("docker", [...start, ...databaseUrl(owner), agent, "migrate"]);
    const settings = [
      ...["--env", "PORT=18080"],
      ...["--env", "ANTHROPIC_API_KEY=not-a-key"],
    ];
    const asOwner = spawnSync(
      "docker",
      [...start, ...settings, ...databaseUrl(owner), agent],
      { encoding: "utf8", timeout: 30_000 },
    );
    if (!`${asOwner.stdout}${asOwner.stderr}`.includes("connect as app")) {
      throw new Error(`the image starts as the owner: ${asOwner.stderr}`);
    }
    const id = run(
      "docker",
      [...start, "--detach", ...settings, ...databaseUrl(app), agent],
      { capture: true },
    );
    try {
      const url = "http://127.0.0.1:18080";
      const health = await waitFor(`${url}/health`);
      if (!health.ok) throw new Error(`as app: ${health.status}`);
      // The template has no login, so nobody gets an answer.
      const response = await fetch(`${url}/api/assistant`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          conversation: crypto.randomUUID(),
          text: "Hello",
        }),
      });
      if (response.status !== 500) {
        throw new Error(`without a login: ${response.status}`);
      }
    } finally {
      run("docker", ["logs", id]);
      run("docker", ["stop", id]);
    }
  }

  return {
    api,
    run,
    writeApi,
    updateContract,
    conforms,
    testContract,
    async testContainers() {
      const docker = spawnSync("docker", ["version"]).status === 0;
      if (!available("Docker", docker)) return;
      await testImage();
      await testCompose();
    },
    async testAgentImage(owner, app) {
      const docker = spawnSync("docker", ["version"]).status === 0;
      if (available("Docker", docker)) await testAgentImage(owner, app);
    },
    remove: () => rmSync(directory, { recursive: true, force: true }),
  };
}
