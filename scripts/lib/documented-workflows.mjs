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
const indent = (code) => code.replace(/^(?=.)/gm, "  ");

/** A part of a workflow becomes a complete one: the tool ignores a file that it does not recognize. */
function complete(code) {
  const value = YAML.parse(code);
  if (isMap(value?.jobs)) return [".github/workflows/page.yml", code];
  if (isMap(value?.runs)) return ["action.yml", code];
  if (Array.isArray(value?.updates)) return [".github/dependabot.yml", code];

  const jobs = isMap(value) ? Object.values(value) : [];
  if (!jobs.some(isJob)) {
    if (!hasKey(value, ["uses", "package-ecosystem", "pull_request_target"]))
      return null;
    throw new Error("a part of a workflow that the script does not understand");
  }
  // A page can show only what a job adds.
  const document = YAML.parseDocument(code);
  for (const { key } of document.contents.items) {
    const path = [key.value, "runs-on"];
    if (!document.hasIn(path)) document.setIn(path, "ubuntu-latest");
  }
  return [
    ".github/workflows/page.yml",
    `on: pull_request\npermissions: {}\njobs:\n${indent(String(document))}`,
  ];
}

const HIDDEN_WORKFLOW =
  /^\s*(?:- +)?["']?(?:uses|pull_request_target)["']?\s*:/m;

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
        throw new Error("looks like a workflow, so its block must say yaml");
      }
    } catch (error) {
      throw new Error(`${page}:${line}: ${error.message}`, { cause: error });
    }
  }
  return files;
}
