// Proves which blocks of a page `pnpm check:workflows` reads, and which ones it refuses.
import { deepStrictEqual as equal, match, throws } from "node:assert";
import YAML from "yaml";
import { documentedWorkflows } from "./lib/documented-workflows.mjs";

const fence = (code, info = "yaml", mark = "```") =>
  `${mark}${info}\n${code}\n${mark}`;
const files = (block) => documentedWorkflows("page.md", `# Page\n\n${block}\n`);
const step = "- uses: actions/checkout@v7";

// A complete file stays as it is, however the page writes its block.
const workflow = `on: push\njobs:\n  a:\n    steps:\n      ${step}`;
const inside = (first, next) =>
  first + fence(workflow).replaceAll("\n", `\n${next}`);
for (const block of [
  fence(workflow),
  fence(workflow, "yml"),
  fence(workflow, "yaml "),
  fence(workflow, 'yaml title="ci.yml"'),
  fence(workflow, "yaml", "~~~"),
  fence(workflow, "yaml", "````"),
  inside("- ", "  "),
  inside("> ", "> "),
]) {
  equal(
    files(block),
    [["page.md/line-3/.github/workflows/page.yml", workflow]],
    block,
  );
}
equal(files(fence(workflow).replaceAll("\n", "\r\n")).length, 1);
for (const [code, path] of [
  ["version: 2\nupdates: []", ".github/dependabot.yml"],
  [`runs:\n  steps:\n    ${step}`, "action.yml"],
]) {
  equal(files(fence(code))[0][0], `page.md/line-3/${path}`);
}

// A part of a workflow becomes a complete one, also when its steps only run commands.
const [[path, part]] = files(
  fence(`a:\n  runs-on: x\n  steps:\n    ${step}\nb:\n  steps:\n    - run: ls`),
);
equal(path, "page.md/line-3/.github/workflows/page.yml");
const { on, permissions, jobs } = YAML.parse(part);
equal([on, permissions], ["pull_request", {}]);
equal([jobs.a["runs-on"], jobs.b["runs-on"]], ["x", "ubuntu-latest"]);
equal(jobs.a.steps, [{ uses: "actions/checkout@v7" }]);

for (const code of [`${step}\n- run: ls`, `steps:\n  ${step}\n  - run: ls`]) {
  const [[, steps]] = files(fence(code));
  equal(YAML.parse(steps).jobs.page.steps.length, 2, code);
  equal(YAML.parse(steps).jobs.page["runs-on"], "ubuntu-latest");
}

// A comment can accept a finding, so it stays on its line.
const accepted = `${step} # zizmor: ignore[artipacked]`;
for (const code of [
  accepted,
  `steps:\n  ${accepted}`,
  `a:\n  steps:\n    ${accepted}`,
]) {
  match(
    files(fence(code))[0][1],
    /checkout@v7 # zizmor: ignore\[artipacked\]\n/,
  );
}

// Other blocks are not workflows.
for (const block of [
  fence("services:\n  api:\n    image: x"),
  fence("job:\n  services:\n    db:\n      image: x"),
  fence("on: pull_request_target", "text"),
  fence("run:\n  timeout: 5m"),
  fence("type Page = {\n  uses: number;\n};", "ts"),
]) {
  equal(files(block), [], block);
}

// What looks like a workflow, and cannot be read, fails.
for (const block of [
  fence('a:\n  "uses": x'),
  fence("- package-ecosystem: npm"),
  fence("on:\n  pull_request_target:"),
  fence(`${workflow}\n---\n${workflow}`),
  fence(workflow, ""),
  fence(workflow, "text"),
  fence(` jobs:\n+  ${step}`, "diff"),
  fence(` jobs:\n   ${step}`, "diff"),
]) {
  throws(() => files(block), /^Error: page\.md:3: /, block);
}

console.log("Documented workflows OK.");
