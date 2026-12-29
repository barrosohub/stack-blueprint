// What the public registries say about a package. They need no key, and cost nothing.
const TIMEOUT_MS = 30_000;
/** Most malicious packages are found in days. */
const YOUNG_DAYS = 30;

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

const oldest = (dates) =>
  dates
    .filter((date) => !Number.isNaN(Date.parse(date)))
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];

async function npm(name) {
  const answer = json(
    await get(`https://registry.npmjs.org/${name.replace("/", "%2f")}`),
  );
  const versions = Object.keys(answer?.versions ?? {});
  // A name whose versions were all removed stays in the registry.
  if (versions.length === 0) return null;
  const latest = answer["dist-tags"]?.latest;
  if (latest?.endsWith("-security"))
    return {
      gone: "npm keeps this name empty, because its package was removed",
    };
  const { deprecated, repository } = answer.versions[latest] ?? {};
  return {
    created: answer.time?.created,
    signs: [
      deprecated && "its author marked it as deprecated",
      latest && !repository && "it names no source code",
    ],
  };
}

async function crates(name) {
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
  return {
    created: oldest(versions.map(({ pubtime }) => pubtime)),
    signs: [versions.every(({ yanked }) => yanked) && "its author withdrew it"],
  };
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
  // `archived`, `deprecated`, or `quarantined`, which PyPI uses for a suspect.
  const status = answer["project-status"]?.status ?? "active";
  const { files } = answer;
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
  const latest = json(await get(`${address(name)}/@latest`));
  if (latest === null) return null;
  // `/v5` is another module, and the project is as old as the one without it.
  const project = name.replace(/\/v\d+$/, "");
  const [manifest, list] = await Promise.all([
    get(`${address(name)}/@v/${latest.Version}.mod`),
    get(`${address(project)}/@v/list`),
  ]);
  const [first] = (list ?? "")
    .split("\n")
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  return {
    // Without a tag, the only date is the one of the last commit.
    created:
      first && json(await get(`${address(project)}/@v/${first}.info`))?.Time,
    signs: [
      /^\/\/ Deprecated:/m.test(manifest ?? "") &&
        "its author marked it as deprecated",
    ],
  };
}

/** `known` is a package that surely exists. When it is missing too, something else answers for the registry. */
export const registries = {
  npm: {
    ask: npm,
    known: "react",
    banned: "packages",
    name: /^(?:@[\w.~-]+\/)?[\w.~-]+$/,
  },
  crates: {
    ask: crates,
    known: "serde",
    banned: "crates",
    name: /^[a-z][\w-]*$/i,
  },
  pypi: {
    ask: pypi,
    known: "requests",
    banned: "pypi",
    name: /^[a-z\d](?:[\w.-]*[a-z\d])?$/i,
  },
  go: {
    ask: go,
    known: "github.com/google/uuid",
    banned: "modules",
    name: /^[\w-]+(?:\.[\w-]+)+(?:\/[\w.~-]+)*$/,
  },
};

/** The name in what an install command accepts, such as `zod@4` or `fastapi[standard]>=0.168`. Null for a path or an address. */
export function nameIn(registry, text) {
  const name =
    registry === "pypi"
      ? text.replace(/(?:\[[^\]]*\])?\s*(?:[<>=!~].*)?$/, "")
      : text.replace(/(?!^)@[^/]*$/, "");
  return registries[registry].name.test(name) ? name : null;
}

async function answerFor(registry, name, now, banned) {
  try {
    const found = await registries[registry].ask(name);
    if (found === null) return { name, state: "missing" };
    if (found.gone) return { name, state: "missing", text: found.gone };
    // `python-jose` and `Python_Jose` are one package, and so are the major versions of a Go module.
    const plain =
      registry === "pypi"
        ? name.toLowerCase().replace(/[-_.]+/g, "-")
        : name.replace(/\/v\d+$/, "");
    const days = Math.floor((now - Date.parse(found.created)) / 86_400_000);
    const signs = [
      days < YOUNG_DAYS && "it is very new",
      ...found.signs,
      ...banned
        .filter((entry) => entry[registries[registry].banned]?.includes(plain))
        .map(({ reason }) => `the blueprint does not recommend it (${reason})`),
    ].filter(Boolean);
    const age = Number.isNaN(days) ? "its age is unknown" : `${days} days old`;
    return {
      name,
      state: "exists",
      text: `exists, ${age}${signs.length > 0 ? `. LOOK: ${signs.join(", ")}` : ""}`,
    };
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
  const answers = await Promise.all(
    names.map((name) => answerFor(registry, name, now, banned)),
  );
  if (!answers.some(({ state }) => state === "missing")) return answers;
  const { known } = registries[registry];
  const { state } = await answerFor(registry, known, now, []);
  return answers.map((answer) => {
    if (answer.state !== "missing") return answer;
    if (state !== "exists")
      return {
        ...answer,
        state: "unknown",
        text: `no answer: something between you and the registry also hides ${known}`,
      };
    const orPrivate = answer.name.startsWith("@") ? ", or it is private" : "";
    return { ...answer, text: answer.text ?? `DOES NOT EXIST${orPrivate}` };
  });
}
