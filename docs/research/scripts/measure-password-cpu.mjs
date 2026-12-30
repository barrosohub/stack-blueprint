// Measures the processor time that Better Auth uses to check one password in the runtime of Workers.
// It needs Linux and the network, and no account of Cloudflare:
//
//   node measure-password-cpu.mjs
//
// It creates a Worker in a temporary folder and starts it with `wrangler dev`. The local runtime has
// the same code as Cloudflare, on this computer and not on one of theirs.
import { execFileSync, spawn } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

const packages = ["better-auth@1.7.32", "wrangler@4.173.1"];
const rounds = 5;
const checks = 20;
const port = 18_811;
const url = `http://127.0.0.1:${port}/`;
const directory = mkdtempSync(resolve(tmpdir(), "measure-password-"));

const files = {
  "package.json": { name: "measure", private: true, type: "module" },
  "wrangler.json": {
    name: "measure",
    main: "worker.js",
    compatibility_date: "2026-12-06",
    compatibility_flags: ["nodejs_compat"],
  },
};
const worker = `import { hashPassword, verifyPassword } from "better-auth/crypto";

const typed = "twelve words";
let hash;
export default {
  async fetch() {
    hash ??= await hashPassword(typed);
    return new Response(String(await verifyPassword({ hash, password: typed })));
  },
};
`;

const stat = (pid) =>
  readFileSync(`/proc/${pid}/stat`, "utf8")
    .replace(/^.*\) /, "")
    .split(" ");

/** The processes that this script started, and the ones that they started. */
function family(pid) {
  const children = readdirSync("/proc").filter((name) => {
    try {
      return /^\d+$/.test(name) && stat(name)[1] === String(pid);
    } catch {
      return false; // It ended.
    }
  });
  return [pid, ...children.flatMap(family)];
}

// In milliseconds. Linux counts it in 1/100 of a second.
const processorTime = (pids) =>
  pids.reduce((sum, pid) => {
    const fields = stat(pid);
    return sum + (Number(fields[11]) + Number(fields[12])) * 10;
  }, 0);

const check = async () => {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if ((await response.text()) !== "true") throw new Error("wrong password");
};

let server;
try {
  for (const [name, content] of Object.entries(files))
    writeFileSync(resolve(directory, name), JSON.stringify(content));
  writeFileSync(resolve(directory, "worker.js"), worker);
  execFileSync("npm", ["install", "--no-audit", "--no-fund", ...packages], {
    cwd: directory,
  });
  server = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      ...["dev", "--ip", "127.0.0.1", "--port", String(port)],
      ...["--inspector-port", String(port + 1)],
    ],
    { cwd: directory, stdio: "ignore" },
  );
  for (let attempt = 0; ; attempt += 1) {
    try {
      await check();
      break;
    } catch (error) {
      if (attempt === 60) throw error;
      await pause(500);
    }
  }
  const pids = family(server.pid);
  const results = [];
  for (let round = 0; round < rounds; round += 1) {
    const before = processorTime(pids);
    for (let count = 0; count < checks; count += 1) await check();
    results.push((processorTime(pids) - before) / checks);
  }
  console.log(`${packages.join(", ")}: ${rounds} rounds of ${checks} checks`);
  console.log(`ms of processor time for each: ${results.join(", ")}`);
} finally {
  if (server) for (const pid of family(server.pid).reverse()) process.kill(pid);
  rmSync(directory, { recursive: true, force: true });
}
