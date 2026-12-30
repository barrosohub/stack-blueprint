// Runs the Worker of templates/rust-api.md with a container that exists only in this process. It proves
// what a real one must not learn from a customer: a deploy replaces the version that is running. It
// needs no network and no Docker, and the time in it is not real.
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import { block } from "./template-project.mjs";

const PLATFORM = 'import { DurableObject } from "cloudflare:workers";';
const source = block("rust-api", "// Receives every request and forwards it");
assert.ok(source.includes(PLATFORM), "the Worker imports another platform");
const code = stripTypeScriptTypes(
  source.replace(
    PLATFORM,
    "class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
  ),
);
const { Api, default: worker } = await import(
  `data:text/javascript,${encodeURIComponent(code)}`
);

let now = 0;
const waiting = [];
globalThis.scheduler = {
  wait: (duration) =>
    new Promise((done) => waiting.push({ at: now + duration, done })),
};

/** Moves the time to the next wait, until the work ends. */
async function run(work) {
  let result;
  work.then(
    (value) => (result = { value }),
    (error) => (result = { error }),
  );
  for (let turn = 0; turn < 2000; turn += 1) {
    await new Promise(setImmediate);
    if (result?.error) throw result.error;
    if (result) return result.value;
    waiting.sort((one, other) => one.at - other.at);
    const next = waiting.shift();
    if (!next) continue;
    now = next.at;
    next.done();
  }
  throw new Error("the Worker did not answer");
}

/** One machine of Cloudflare. It goes on when a deploy creates the object again. */
function machine({
  startsIn = 400,
  obeys = true,
  answers = () => true,
  fails = false,
  image = "version-1",
} = {}) {
  const events = [];
  let current = null;
  const stop = (reason) => {
    events.push(`${reason} ${current.image}`);
    const { stopped } = current;
    current = null;
    // Cloudflare says it with an error when the program ends with another code than 0.
    stopped(fails ? Promise.reject(new Error("exit code 1")) : undefined);
  };
  const container = {
    images: { base: image },
    get running() {
      return current !== null;
    },
    start(options) {
      if (current) throw new Error("the container is already running");
      let stopped;
      const end = new Promise((done) => (stopped = done));
      end.catch(() => {});
      current = { image: options.image, at: now + startsIn, stopped, end };
      events.push(`start ${options.image}`);
    },
    // Cloudflare says that the image is empty while a container starts.
    inspect: async () =>
      current && { image: now < current.at ? "" : current.image, labels: {} },
    monitor: () => current?.end ?? Promise.resolve(),
    signal(number) {
      events.push(`signal ${number} ${current.image}`);
      if (obeys) scheduler.wait(1000).then(() => current && stop("end"));
    },
    async destroy() {
      await scheduler.wait(100);
      stop("destroy");
    },
    async setInactivityTimeout(duration) {
      events.push(`sleep after ${duration / 60_000} minutes`);
    },
    getTcpPort: () => ({
      async fetch(request) {
        const { pathname } = new URL(request.url ?? request);
        if (pathname === "/health") events.push("health");
        if (!current || now < current.at) throw new Error("connection refused");
        return new Response(current.image, {
          status: answers(current.image) ? 200 : 503,
        });
      },
    }),
  };
  return {
    events,
    container,
    stop: () => stop("sleep"),
    count: (name) => events.filter((event) => event === name).length,
    // Each deploy of the Worker creates the object again, with the images of its version.
    deploy(version) {
      container.images = { base: version };
      return new Api({ container });
    },
  };
}

const get = async (api) => {
  const response = await api.fetch(new Request("https://app.example.com/api"));
  return response.text();
};

const cases = {
  async "the requests at the start share one container"() {
    const host = machine();
    const api = host.deploy("version-1");
    const texts = await run(Promise.all([get(api), get(api), get(api)]));
    assert.deepEqual(texts, ["version-1", "version-1", "version-1"]);
    assert.equal(host.count("start version-1"), 1);
    assert.equal(host.count("sleep after 10 minutes"), 1);
  },

  async "a container that is ready gets the request at once"() {
    const host = machine();
    const api = host.deploy("version-1");
    await run(get(api));
    const checks = host.count("health");
    await run(get(api));
    assert.equal(host.count("health"), checks);
  },

  async "a deploy replaces the version that is running"() {
    const host = machine();
    await run(get(host.deploy("version-1")));
    const api = host.deploy("version-2");
    const texts = await run(Promise.all([get(api), get(api)]));
    assert.deepEqual(texts, ["version-2", "version-2"]);
    assert.deepEqual(
      host.events.filter((event) => !/^(health|sleep)/.test(event)),
      [
        "start version-1",
        "signal 15 version-1",
        "end version-1",
        "start version-2",
      ],
    );
  },

  async "a deploy does not wait forever for the old version"() {
    const host = machine({ obeys: false });
    await run(get(host.deploy("version-1")));
    const before = now;
    assert.equal(await run(get(host.deploy("version-2"))), "version-2");
    assert.equal(host.count("destroy version-1"), 1);
    // The longest request of the template takes 10 seconds.
    assert.ok(now - before > 10_000 && now - before < 30_000);
  },

  async "a deploy replaces a version that ends with an error"() {
    const host = machine({ fails: true });
    await run(get(host.deploy("version-1")));
    assert.equal(await run(get(host.deploy("version-2"))), "version-2");
  },

  async "a deploy replaces a version that was still starting"() {
    const host = machine();
    host.container.start({ image: "version-1" });
    assert.equal(await run(get(host.deploy("version-2"))), "version-2");
  },

  async "the same version goes on when it was still starting"() {
    const host = machine();
    host.container.start({ image: "version-1" });
    assert.equal(await run(get(host.deploy("version-1"))), "version-1");
    assert.equal(host.count("start version-1"), 1);
  },

  async "the same version goes on after Cloudflare moves the object"() {
    const host = machine();
    await run(get(host.deploy("version-1")));
    await run(get(host.deploy("version-1")));
    assert.equal(host.count("start version-1"), 1);
    assert.equal(host.count("signal 15 version-1"), 0);
  },

  async "a container that needs a long time to start is not stopped"() {
    const host = machine({ startsIn: 40_000 });
    const api = host.deploy("version-1");
    let text;
    for (let request = 0; !text && request < 12; request += 1)
      text = await run(get(api)).catch(() => undefined);
    assert.equal(text, "version-1");
    assert.equal(host.count("start version-1"), 1);
    assert.equal(host.count("signal 15 version-1"), 0);
  },

  async "a container that starts again must be ready again"() {
    let healthy = true;
    const host = machine({ answers: () => healthy });
    const api = host.deploy("version-1");
    await run(get(api));
    host.stop();
    healthy = false;
    await assert.rejects(run(get(api)), /did not become ready/);
    await assert.rejects(run(get(api)), /did not become ready/);
  },

  async "a container that went to sleep starts again"() {
    const host = machine();
    const api = host.deploy("version-1");
    await run(get(api));
    host.stop();
    assert.equal(await run(get(api)), "version-1");
    assert.equal(host.count("start version-1"), 2);
  },

  async "a version that does not start fails, and the next one works"() {
    const host = machine({ answers: (version) => version !== "version-1" });
    const api = host.deploy("version-1");
    await assert.rejects(run(get(api)), /did not become ready/);
    await assert.rejects(run(get(api)), /did not become ready/);
    assert.equal(await run(get(host.deploy("version-2"))), "version-2");
  },

  async "each request goes to one instance of the pool"() {
    const names = new Set();
    const env = {
      API: {
        getByName(name) {
          names.add(name);
          return { fetch: () => new Response(name) };
        },
      },
    };
    for (let time = 0; time < 100; time += 1) worker.fetch(null, env);
    assert.deepEqual([...names].sort(), ["api-0", "api-1"]);
  },
};

const failures = [];
for (const [name, test] of Object.entries(cases)) {
  waiting.length = 0;
  try {
    await test();
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  }
}
if (failures.length) {
  console.error(failures.join("\n\n"));
  process.exit(1);
}
console.log(`Container Worker OK: ${Object.keys(cases).length} cases.`);
