// Compares the images of two APIs that have the same routes: memory, processor time, and size.
// It needs Linux, Docker, and a Postgres on this computer, with an empty database for
// each image.
//
//   node measure-api-images.mjs <image> <address of its database> ...
//
// The API runs with the network of the computer, so `localhost` is the Postgres. The load
// comes from this process, on the same computer: read the processor time of each request,
// and not the number of requests per second. Each round measures every image once, so a
// change in the computer reaches all of them. The last lines are the medians.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Agent, request } from "node:http";

const pairs = process.argv.slice(2);
const rounds = 5;
const requests = 10_000;
const connections = 32;
const port = 18_080;

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();
const pause = (time) => new Promise((done) => setTimeout(done, time));

function memory(pid) {
  const status = readFileSync(`/proc/${pid}/status`, "utf8");
  return Number(status.match(/VmRSS:\s+(\d+)/)[1]) / 1024;
}

// The time that the process used, in milliseconds. Linux counts it in 1/100 of a second.
function processorTime(pid) {
  const fields = readFileSync(`/proc/${pid}/stat`, "utf8")
    .replace(/^.*\) /, "")
    .split(" ");
  return (Number(fields[11]) + Number(fields[12])) * 10;
}

function send(agent, method, path, body) {
  return new Promise((done, fail) => {
    const call = request(
      { agent, method, path, port, host: "127.0.0.1" },
      (response) => {
        response.resume().on("end", () => done(response.statusCode));
      },
    );
    call.on("error", fail);
    if (body) call.setHeader("Content-Type", "application/json");
    call.end(body);
  });
}

async function load(pid, method, path, body, expected) {
  const agent = new Agent({ keepAlive: true, maxSockets: connections });
  const before = processorTime(pid);
  let left = requests;
  await Promise.all(
    Array.from({ length: connections }, async () => {
      while (left-- > 0) {
        const status = await send(agent, method, path, body);
        if (status !== expected) throw new Error(`${path}: ${status}`);
      }
    }),
  );
  agent.destroy();
  return ((processorTime(pid) - before) * 1000) / requests;
}

async function withApi(image, databaseUrl, work) {
  const id = docker(
    ...["run", "--detach", "--network", "host"],
    ...["--env", `PORT=${port}`, "--env", `DATABASE_URL=${databaseUrl}`, image],
  );
  try {
    await pause(5000);
    return await work(docker("inspect", "--format", "{{.State.Pid}}", id));
  } finally {
    docker("rm", "--force", id);
  }
}

async function addNote() {
  const status = await send(
    undefined,
    "POST",
    "/api/notes",
    '{"text":"hello"}',
  );
  if (status !== 201) throw new Error(`cannot create a note: ${status}`);
}

async function measure(pid) {
  const idle = memory(pid);
  const read = await load(pid, "GET", "/api/notes/1", undefined, 200);
  return [idle, read, memory(pid)];
}

const line = (name, values) =>
  console.log([name, ...values.map((value) => value.toFixed(1))].join(" | "));

const images = [];
for (let index = 0; index < pairs.length; index += 2) {
  const [image, databaseUrl] = pairs.slice(index);
  await withApi(image, databaseUrl, addNote);
  images.push({ image, databaseUrl, results: [] });
}

console.log("image | idle MB | read a note µs | after the load MB");
for (let round = 0; round < rounds; round += 1) {
  for (const { image, databaseUrl, results } of images) {
    results.push(await withApi(image, databaseUrl, measure));
    line(image, results.at(-1));
  }
}
for (const { image, results } of images) {
  const median = (column) =>
    results.map((result) => result[column]).sort((a, b) => a - b)[
      Math.floor(rounds / 2)
    ];
  line(`median: ${image}`, [0, 1, 2].map(median));
}
