// Proves that no workflow of a page escapes `pnpm check:workflows`.
import { deepStrictEqual as equal, match, throws } from "node:assert";
import YAML from "yaml";
import { documentedWorkflows } from "./lib/documented-workflows.mjs";

const page = (code, margin = "") =>
  `# Page\n\n${`\`\`\`yaml\n${code}\n\`\`\``.replace(/^/gm, margin)}\n`;
const files = (text) => documentedWorkflows("page.md", text);
const step = "- uses: actions/checkout@v7";

// A complete file stays as it is, also inside a list.
const workflow = `on: push\njobs:\n  a:\n    steps:\n      ${step}`;
for (const margin of ["", "   "]) {
  equal(files(page(workflow, margin)), [
    ["page.md/line-3/.github/workflows/page.yml", `${workflow}\n`],
  ]);
}
equal(
  files(page("version: 2\nupdates: []"))[0][0],
  "page.md/line-3/.github/dependabot.yml",
);
equal(
  files(page(`runs:\n  steps:\n    ${step}`))[0][0],
  "page.md/line-3/action.yml",
);

// A part of a workflow becomes a complete one, with what the page wrote.
const [[path, part]] = files(
  page(`a:\n  runs-on: x\n  steps:\n    ${step}\nb:\n  steps:\n    ${step}`),
);
equal(path, "page.md/line-3/.github/workflows/page.yml");
const { jobs } = YAML.parse(part);
equal([jobs.a["runs-on"], jobs.b["runs-on"]], ["x", "ubuntu-latest"]);
equal(jobs.a.steps, [{ uses: "actions/checkout@v7" }]);

// Other YAML is not a workflow, and a part that the script does not understand fails.
equal(files(page("services:\n  api:\n    image: x")), []);
for (const code of [step, `steps:\n  ${step}`, `a:\n  steps: x\n  uses: y`]) {
  throws(() => files(page(code)), /^Error: page\.md:3: /, code);
}
match(part, /^on: pull_request\npermissions: \{\}\n/);

console.log("Documented workflows: PASS");
