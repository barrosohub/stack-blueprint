// What the public registries say about a package. They need no key, and cost nothing.
const TIMEOUT_MS = 30_000;
/** Most malicious packages are found in days. */
const YOUNG_DAYS = 30;
/** The document of one npm package can have 30 MB. */
const AT_THE_SAME_TIME = 6;

class NoAnswer extends Error {}

/** The text, or null when the registry does not have the name. Every other answer proves nothing. */
async function get(url, accept) {
  let response;
  let text;
  try {
    response = await fetch(url, {
      headers: {
        "user-agent": "stack-blueprint",
        ...(accept ? { accept } : {}),
      },
      // The name goes only to the registry.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await response.text();
  } catch {
    throw new NoAnswer("the registry did not answer");
  }
  if (response.status === 404 || response.status === 410) return null;
  if (response.status !== 200)
    throw new NoAnswer(`the registry answered ${response.status}`);
  return text;
}

function json(text) {
  if (text === null) return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    // The page of a proxy, or of the network of a hotel.
  }
  if (typeof value !== "object" || value === null)
    throw new NoAnswer("the answer is not from the registry");
  return value;
}

/** A page of a proxy can be valid JSON too, so each answer must be about the name. */
function mustBe(isIt) {
  if (!isIt) throw new NoAnswer("the answer is not from the registry");
}

// `sort` puts a date that is missing at the end.
const oldest = (dates) =>
  dates.sort((a, b) => Date.parse(a) - Date.parse(b))[0];

async function npm(name) {
  const answer = json(
    await get(`https://registry.npmjs.org/${name.replace("/", "%2f")}`),
  );
  if (answer === null) return null;
  mustBe(answer.name === name);
  const versions = Object.keys(answer.versions ?? {});
  // A name whose versions were all removed stays in the registry.
  if (versions.length === 0) return null;
  const latest = answer["dist-tags"]?.latest;
  if (latest?.endsWith("-security"))
    return {
      gone: "npm keeps this name empty, because its package was removed",
    };
  const { deprecated, repository } = answer.versions[latest] ?? {};
  return {
    // The name can be older than what is there now.
    created: oldest(versions.map((version) => answer.time?.[version])),
    signs: [
      deprecated && "its author marked it as deprecated",
      latest && !repository && "it names no source code",
    ],
  };
}

async function crate(name) {
  const id = name.toLowerCase();
  const folder =
    id.length < 3
      ? id.length
      : id.length === 3
        ? `3/${id[0]}`
        : `${id.slice(0, 2)}/${id.slice(2, 4)}`;
  const text = await get(`https://index.crates.io/${folder}/${id}`);
  if (text === null) return null;
  // One line for each version.
  const versions = text.trim().split("\n").map(json);
  mustBe(versions.every((one) => one.name?.toLowerCase() === id));
  return {
    realName: versions[0].name,
    created: oldest(versions.map(({ pubtime }) => pubtime)),
    signs: [versions.every(({ yanked }) => yanked) && "its author withdrew it"],
  };
}

/** `cargo add serde-json` adds `serde_json`. */
async function crates(name) {
  for (const same of new Set([
    name,
    name.replaceAll("-", "_"),
    name.replaceAll("_", "-"),
  ])) {
    const found = await crate(same);
    if (found) return found;
  }
  return null;
}

async function pypi(name) {
  const id = name.toLowerCase().replace(/[-_.]+/g, "-");
  const answer = json(
    await get(
      `https://pypi.org/simple/${id}/`,
      "application/vnd.pypi.simple.v1+json",
    ),
  );
  if (answer === null) return null;
  mustBe(answer.name === id && Array.isArray(answer.files));
  const { files } = answer;
  // `archived`, `deprecated`, or `quarantined`, which PyPI uses for a suspect.
  const status = answer["project-status"]?.status ?? "active";
  if (status === "quarantined")
    return { gone: "PyPI put it in quarantine, because it can be malicious" };
  return {
    created: oldest(files.map((file) => file["upload-time"])),
    signs: [
      status !== "active" && `PyPI says that it is ${status}`,
      files.length === 0 && "it has no files",
      files.length > 0 &&
        files.every(({ yanked }) => yanked) &&
        "its author withdrew it",
    ],
  };
}

async function go(name) {
  // The proxy writes a capital letter as `!` and the small one.
  const address = (module) =>
    `https://proxy.golang.org/${module.replace(/[A-Z]/g, (letter) => `!${letter.toLowerCase()}`)}`;
  // `go get` also takes a package inside a module, and the proxy knows only modules. A module can be only a host.
  let module = name;
  let latest = json(await get(`${address(module)}/@latest`));
  while (latest === null && module.includes("/")) {
    module = module.slice(0, module.lastIndexOf("/"));
    latest = json(await get(`${address(module)}/@latest`));
  }
  if (latest === null) return null;
  mustBe(typeof latest.Version === "string");
  // `/v5` is another module, and the project is as old as the one without it.
  const project = module.replace(/\/v\d+$/, "");
  const [manifest, list] = await Promise.all([
    get(`${address(module)}/@v/${latest.Version}.mod`),
    get(`${address(project)}/@v/list`),
  ]);
  const [first] = (list ?? "")
    .split("\n")
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  return {
    realName: module,
    onlyModule: module !== name,
    // Without a tag, the only date is the one of the last commit.
    created:
      first && json(await get(`${address(project)}/@v/${first}.info`))?.Time,
    signs: [
      /^\/\/ Deprecated:/m.test(manifest ?? "") &&
        "its author marked it as deprecated",
    ],
  };
}

/**
 * `text` refuses a second name, such as "zod@4,react@19": its answer would be only about the first.
 * `known` is a package that surely exists. When it is missing too, something else answers for the registry.
 */
export const registries = {
  npm: {
    ask: npm,
    known: "react",
    banned: "packages",
    // `zod`, `zod@4`, or `@types/node@latest`. After the `@`, a `:` or a `/` names another place or another package.
    text: /^((?:@[\w~][\w.~-]*\/)?[a-z\d~][\w.~-]*)(?:@(?!\.*$|~$)[^@,:/\s]*)?$/i,
    isPrivate: (name) => name.startsWith("@"),
  },
  crates: {
    ask: crates,
    known: "serde",
    banned: "crates",
    text: /^([a-z][\w-]*)(?:@[^@,:/\s]*(?:,[<>=~^*\d][^@,:/\s]*)*)?$/i,
    isPrivate: () => false,
  },
  pypi: {
    ask: pypi,
    known: "requests",
    banned: "pypi",
    // `fastapi[standard]>=0.168,<0.169 ; python_version > "3.13"`
    text: /^([a-z\d](?:[\w.-]*[a-z\d])?)\s*(?:\[[\w\s,.-]*\])?\s*(?:(?:[<>=!~]=?=?\s*[\w.*+!-]+\s*,?\s*)*)(?:;\s*\(*(?:python_|os_|sys_|platform_|implementation_|extra)[^/;\n]*)?$/i,
    isPrivate: () => false,
  },
  go: {
    ask: go,
    known: "github.com/google/uuid",
    banned: "modules",
    text: /^([a-z\d-]+(?:\.[a-z\d-]+)+(?:\/[\w.~-]+)*)(?:@[^@,:\s]*)?$/i,
    isPrivate: () => true,
  },
};

/** The name in what an install command takes. Null for an option, a path, an address, a file, or another place. */
export function nameIn(registry, text) {
  const name = registries[registry].text.exec(text)?.[1];
  // `discord.py` and `github.com/nats-io/nats.go` are packages, so only the names of real files are refused.
  const isFile =
    /\.(?:tgz|tar|gz|bz2|xz|zip|whl|egg)$|^(?:setup\.py|pyproject\.toml|requirements[\w-]*\.txt|[^/]+\.go)$/i.test(
      name ?? "",
    );
  return name && !isFile && !name.includes("/.") ? name : null;
}

async function answerFor(registry, name, now, banned) {
  try {
    const found = await registries[registry].ask(name);
    if (found === null) return { name, state: "missing" };
    if (found.gone) return { name, state: "missing", text: found.gone };
    const { realName = name, created, onlyModule } = found;
    // `python-jose` and `Python_Jose` are one package, and so are the major versions of a Go module.
    const plain =
      registry === "pypi"
        ? name.toLowerCase().replace(/[-_.]+/g, "-")
        : realName.replace(/\/v\d+$/, "");
    const days = Math.floor((now - Date.parse(created)) / 86_400_000);
    const signs = [
      days < YOUNG_DAYS && "it is very new",
      ...found.signs,
      ...banned
        .filter((entry) => entry[registries[registry].banned]?.includes(plain))
        .map(({ reason }) => `the blueprint does not recommend it (${reason})`),
    ].filter(Boolean);
    const text = [
      realName === name ? "exists" : `${realName} exists`,
      Number.isNaN(days) ? "its age is unknown" : `${days} days old`,
    ].join(", ");
    if (signs.length > 0)
      return {
        name,
        state: "look",
        text: `${text}. LOOK: ${signs.join(", ")}`,
        onlyModule,
      };
    return { name, state: onlyModule ? "module" : "exists", text, onlyModule };
  } catch (error) {
    // A registry can also change the form of its answer.
    const reason =
      error instanceof NoAnswer
        ? error.message
        : "we do not understand the answer";
    return { name, state: "unknown", text: `no answer: ${reason}` };
  }
}

/** Asks about each name, and says what the registry proves. `banned` is the list of stack.yaml. */
export async function lookUp(registry, names, banned = [], now = Date.now()) {
  const answers = [];
  const waiting = [...names.entries()];
  const work = async () => {
    for (let one = waiting.shift(); one; one = waiting.shift()) {
      const [index, name] = one;
      answers[index] = await answerFor(registry, name, now, banned);
    }
  };
  await Promise.all(Array.from({ length: AT_THE_SAME_TIME }, work));
  if (!answers.some(({ state }) => state === "missing")) return answers;
  const { known, isPrivate } = registries[registry];
  const { state } = await answerFor(registry, known, now, []);
  return answers.map((answer) => {
    if (answer.state !== "missing") return answer;
    if (state !== "exists")
      return {
        ...answer,
        state: "unknown",
        text: `no answer: something between you and the registry also hides ${known}`,
      };
    const orPrivate = isPrivate(answer.name) ? ", or it is private" : "";
    return { ...answer, text: answer.text ?? `DOES NOT EXIST${orPrivate}` };
  });
}
