// The workflows of a repository, and which of them run for a pull request.
import { resolve } from "node:path";
import YAML from "yaml";
import { filesIn, readEvidence } from "./project-files.mjs";

// GitHub, Forgejo, and Gitea read these only in the root of the repository, whatever a package has.
const directories = [
  ".github/workflows",
  ".forgejo/workflows",
  ".gitea/workflows",
];

export const workflowsIn = (root) =>
  directories.flatMap((directory) => filesIn(root, directory, /\.ya?ml$/));

/** The same with the folder of Woodpecker, for a pattern such as `.woodpecker/*.yml`. */
export const pipelinesIn = (root) => [
  ...workflowsIn(root),
  ...filesIn(root, ".woodpecker", /\.ya?ml$/),
];

// `on: push`, `on: [push, pull_request]`, and `on: { push: { branches: [main] } }`
function eventsOf(content) {
  let on;
  try {
    on = YAML.parse(content)?.on;
  } catch {
    return {};
  }
  if (typeof on === "string") return { [on]: null };
  if (Array.isArray(on)) {
    return Object.fromEntries(on.map((event) => [event, null]));
  }
  return on && typeof on === "object" ? on : {};
}

const listOf = (value) => [value ?? []].flat();

// Without `types`, it starts for each new commit.
function startsForPullRequest(events) {
  if (!("pull_request" in events)) return false;
  const types = listOf(events.pull_request?.types);
  return (
    types.length === 0 ||
    types.includes("synchronize") ||
    types.includes("opened")
  );
}

// A push to the branch of a pull request starts it too, unless the workflow names only branches such as `main`, or only
// tags.
function startsForPushToAnotherBranch(events) {
  if (!("push" in events)) return false;
  const push = events.push ?? {};
  if ("branches" in push) {
    return listOf(push.branches).some((branch) =>
      /^[^!].*\*|^\*/.test(String(branch)),
    );
  }
  return (
    "branches-ignore" in push || !("tags" in push || "tags-ignore" in push)
  );
}

/** Whether the new commits of a pull request start it. Another service decides that in its own settings. */
export function runsForPullRequests(root, path) {
  if (!directories.some((directory) => path.startsWith(`${directory}/`))) {
    return true;
  }
  const events = eventsOf(readEvidence(resolve(root, path)) ?? "");
  return startsForPullRequest(events) || startsForPushToAnotherBranch(events);
}
