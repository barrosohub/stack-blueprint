// Turns the YAML of a page into files that a tool for GitHub Actions can read.
import YAML from "yaml";

const isMap = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const usesAction = (code) => /^\s*(?:- )?uses:\s/m.test(code);
const indent = (code) => code.replace(/^(?=.)/gm, "  ");

/** A part of a workflow becomes a complete one: the tool ignores a file that it does not recognize. */
function complete(code) {
  const value = YAML.parse(code);
  if (isMap(value?.jobs)) return [".github/workflows/page.yml", code];
  if (isMap(value?.runs)) return ["action.yml", code];
  if (Array.isArray(value?.updates)) return [".github/dependabot.yml", code];
  if (!usesAction(code)) return null;

  const jobs = isMap(value) ? Object.values(value) : [];
  if (jobs.length === 0 || !jobs.every((job) => Array.isArray(job?.steps))) {
    throw new Error("uses an action, but is not a workflow or a list of jobs");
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

/** The files of one page, each in a folder with the name of the page and the line of its block. */
export function documentedWorkflows(page, text) {
  const files = [];
  for (const { 1: margin, 2: body, index } of text.matchAll(
    /^( *)```ya?ml\n([^]*?)^\1```/gm,
  )) {
    const code = body.replaceAll(new RegExp(`^${margin}`, "gm"), "");
    const line = text.slice(0, index).split("\n").length;
    let file;
    try {
      file = complete(code);
    } catch (error) {
      throw new Error(`${page}:${line}: ${error.message}`, { cause: error });
    }
    if (file) files.push([`${page}/line-${line}/${file[0]}`, file[1]]);
  }
  return files;
}
