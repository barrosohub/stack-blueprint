// Runs every week, not in a pull request. Lists what changed in the technologies that
// stack.yaml only watches. A change promotes nothing: `promote_when` does, with a test.
import { appendFileSync, readFileSync } from "node:fs";
import YAML from "yaml";
import { changes } from "./lib/watching.mjs";

const TIMEOUT_MS = 10_000;

class NoAnswer extends Error {}

async function get(url, headers = {}) {
  const response = await fetch(url, {
    headers: { "user-agent": "weekly-version-check", ...headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error) => {
    throw new NoAnswer(error.message);
  });
  const { status } = response;
  if (status === 404) return null;
  // Too many requests, or a site with a problem. That says nothing about the tool.
  if (status === 403 || status === 429 || status >= 500)
    throw new NoAnswer(`status ${status}`);
  if (!response.ok) throw new Error(`status ${status}`);
  return JSON.parse(await response.text());
}

const readers = {
  async crates(name) {
    const answer = await get(`https://crates.io/api/v1/crates/${name}`);
    return answer && { version: answer.crate.max_stable_version };
  },
  async pypi(name) {
    const answer = await get(`https://pypi.org/pypi/${name}/json`);
    if (!answer) return null;
    const { version, requires_python, license_expression, license } =
      answer.info;
    return {
      version,
      python: requires_python,
      license: license_expression ?? license,
    };
  },
  async github(name) {
    const token = process.env.GH_TOKEN;
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    const api = `https://api.github.com/repos/${name}`;
    const release = await get(`${api}/releases/latest`, headers);
    if (!release) return null;
    // The main branch can have the license of another version.
    const tag = encodeURIComponent(release.tag_name);
    const license = await get(`${api}/license?ref=${tag}`, headers);
    return {
      version: release.tag_name.replace(/^v/, ""),
      license_file: license?.sha,
    };
  },
};

const { watching } = YAML.parse(readFileSync("stack.yaml", "utf8"));
let incomplete = false;
const lines = await Promise.all(
  Object.values(watching.tools).flatMap(({ name: tool, sources }) =>
    sources.map(async (source) => {
      const place = `${tool}, ${source.name} on ${source.registry}`;
      try {
        const now = await readers[source.registry](source.name);
        return changes(source, now ?? { missing: true }).map(
          (change) => `- ${place}: ${change}`,
        );
      } catch (error) {
        if (!(error instanceof NoAnswer))
          return [`- ${place}: we do not understand the answer, so look at it`];
        console.log(`::warning::No answer about ${place}: ${error.message}`);
        incomplete = true;
        return [];
      }
    }),
  ),
);

const report = lines.flat().join("\n");
console.log(report || "Nothing changed in the technologies that we watch.");
if (process.env.GITHUB_OUTPUT) {
  const end = `end-${crypto.randomUUID()}`;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `report<<${end}\n${report}\n${end}\nincomplete=${incomplete}\n`,
  );
}
