// Turns the YAML of a page into files that a tool for GitHub Actions can read.
import YAML from "yaml";
import { nodes, parse } from "./markdown.mjs";

const isMap = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isJob = (value) =>
  isMap(value) && ("steps" in value || "runs-on" in value);
const hasKey = (value, names) =>
  value !== null &&
  typeof value === "object" &&
  Object.entries(value).some(
    ([key, child]) => names.includes(key) || hasKey(child, names),
  );

const isStep = (value) => isMap(value) && ("run" in value || "uses" in value);
const isSteps = (value) =>
  Array.isArray(value) && value.length > 0 && value.every(isStep);

/** The jobs of a part of a workflow, or null when it is something else. */
function jobsOf(value, node) {
  if (isSteps(value)) return { page: { steps: node } };
  if (isSteps(value?.steps)) return { page: node };
  if (isMap(value) && Object.values(value).some(isJob)) return node;
  return null;
}

/** A part of a workflow becomes a complete one: the tool ignores a file that it does not recognize. */
function complete(code) {
  const value = YAML.parse(code);
  if (isMap(value?.jobs)) return [".github/workflows/page.yml", code];
  if (isMap(value?.runs)) return ["action.yml", code];
  if (Array.isArray(value?.updates)) return [".github/dependabot.yml", code];

  // The nodes keep the comments, because one of them can accept a finding.
  const jobs = jobsOf(value, YAML.parseDocument(code).contents);
  if (jobs) {
    const workflow = new YAML.Document({ on: "pull_request", permissions: {} });
    workflow.set("jobs", workflow.createNode(jobs));
    // A page can show only what a job adds.
    for (const { key } of workflow.get("jobs").items) {
      const path = ["jobs", key.value ?? key, "runs-on"];
      if (!workflow.hasIn(path)) workflow.setIn(path, "ubuntu-latest");
    }
    return [".github/workflows/page.yml", workflow.toString({ lineWidth: 0 })];
  }
  if (hasKey(value, ["uses", "package-ecosystem", "pull_request_target"])) {
    throw new Error("a part of a workflow that the script does not understand");
  }
  return null;
}

/** An action has a version or a path, so the property `uses` of other code does not count. */
const HIDDEN_WORKFLOW =
  /^\+?\s*(?:- +)?["']?(?:uses["']?\s*:\s*["']?(?:[.$]\/|[\w./-]+@)|pull_request_target["']?\s*:)/m;

/** The files of one page, each in a folder with the name of the page and the line of its block. */
export function documentedWorkflows(page, text) {
  const files = [];
  for (const { type, lang, value, position } of nodes(parse(text))) {
    if (type !== "code") continue;
    const { line } = position.start;
    try {
      if (/^ya?ml\b/i.test(lang ?? "")) {
        const file = complete(value);
        if (file) files.push([`${page}/line-${line}/${file[0]}`, file[1]]);
      } else if (HIDDEN_WORKFLOW.test(value)) {
        throw new Error(
          "looks like a workflow: show it in a yaml block, and not as a diff",
        );
      }
    } catch (error) {
      throw new Error(`${page}:${line}: ${error.message}`, { cause: error });
    }
  }
  return files;
}
