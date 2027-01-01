// What CONTRIBUTING.md asks from the text of a pull request.
import { nodes, parse, plainText } from "./markdown.mjs";

const GENERATED =
  /^(?:agents\/|llms(?:-full)?\.txt$|skills\/[^/]+\/references\/|pnpm-lock\.yaml$)/;
const MACHINE =
  /^(?:scripts|schemas|eslint|oxlint|\.githooks|\.github\/workflows)\/|^(?:commitlint\.config\.js|\.github\/CODEOWNERS)$/;
// What an agent obeys, in any folder, and the settings of its tools.
const OBEYED =
  /(?:^|\/)(?:AGENTS|CLAUDE|GEMINI)\.md$|^(?:docs\/agents|\.claude|\.agents|\.codex|\.vscode)\/|^\.mcp\.json$|^skills\/(?![^/]+\/references\/)/;
// Only a person can tell the level of these changes, so they give a warning.
const DOUBTS = [
  [/^profiles\//, 3, "changes more than text or a minimum"],
  [OBEYED, 3, "changes what an agent does"],
  [/^stack\.yaml$/, 4, "adds a technology or changes a default"],
  [
    /^(?:MANIFESTO\.md|agent-contract\.json|\.github\/CONTRIBUTING\.md)$/,
    4,
    "changes a rule",
  ],
];

// What protects the project, or tells somebody what to run. A change here after the last review needs another read. The generated guides
// come from files that are here.
const READ_AGAIN = [
  MACHINE,
  ...DOUBTS.map(([pattern]) => pattern),
  /^(?:templates\/|package\.json$)/,
  // What decides which code runs, and what a test proves.
  /^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.betterleaksignore|evals\/scenarios\.json)$|^tests\//,
  /^\.github\/(?:actions\/|(?:dependabot\.yml|SECURITY\.md|PULL_REQUEST_TEMPLATE\.md)$)/,
  // Pages with commands that people and agents copy.
  /^(?:README|targets\/own-server|guides\/(?:agent-consumption|new-project-setup|security-review))\.md$/,
];

// The name of a file comes from a stranger too, and the log of a workflow reads commands.
const shown = (path) => path.replace(/[^\p{L}\p{N} ./_@-]/gu, "?");

/**
 * The lowest level that the changed files allow, and the doubts that only a person can settle. `code` is what `changeOfCode` says.
 * @param {{ status: string, path: string, code?: "nothing" | "version" | "more" }[]} files
 */
export function levelOf(files) {
  const doubts = files
    .filter(({ path }) => !GENERATED.test(path))
    .flatMap(({ status, path }) => {
      const found = DOUBTS.filter(([pattern]) => pattern.test(path));
      if (status === "D") {
        found.push([null, 4, "removes a technology or a decision"]);
      }
      return found.map(([, level, when]) => ({
        level,
        text: `${shown(path)}: this is level ${level} if it ${when}`,
      }));
    });
  const adr = files.find(
    ({ status, path }) => status !== "M" && path.startsWith("docs/adr/"),
  );
  if (adr) return { level: 4, reason: "it adds or removes an ADR", doubts };
  const machine = files.find(({ path }) => MACHINE.test(path));
  if (machine)
    return { level: 3, reason: `it changes ${shown(machine.path)}`, doubts };
  const withCode = (change) =>
    files.find(({ path, code }) => code === change && !GENERATED.test(path));
  const command = withCode("more");
  if (command)
    return {
      level: 3,
      reason: `it changes a command, or another code that people copy, in ${shown(command.path)}`,
      doubts,
    };
  const version = withCode("version");
  return version
    ? {
        level: 2,
        reason: `it changes a version in the code of ${shown(version.path)}`,
        doubts,
      }
    : { level: 1, doubts };
}

/** @param {{ added: number, removed: number, path: string }[]} files */
export function changedLines(files) {
  return files
    .filter(({ path }) => !GENERATED.test(path))
    .reduce((sum, { added, removed }) => sum + added + removed, 0);
}

const tidy = (text) =>
  text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

const isEmpty = (text) => /^\W*(?:(?:todo|tbd|wip|pending)\b.*)?$/i.test(text);

const INLINE = new Set([
  "paragraph",
  "strong",
  "emphasis",
  "delete",
  "heading",
]);

/** The text of a node with the address of each link beside its words, so a line keeps what it links. Code, images, and HTML say nothing here. */
function withAddresses(node) {
  if (node.type === "break") return "\n";
  if (node.type === "link") return `${plainText(node)} <${node.url}>`;
  if (["code", "image", "definition", "html"].includes(node.type)) return "";
  if (!node.children) return plainText(node);
  return node.children
    .map(withAddresses)
    .join(INLINE.has(node.type) ? "" : "\n");
}

function read(markdown) {
  const sections = new Map();
  let level;
  let section;
  for (const node of parse(markdown).children) {
    if (node.type === "heading" && node.depth === 2) {
      section = { text: "", items: [], lines: [] };
      sections.set(tidy(plainText(node)).toLowerCase(), section);
      continue;
    }
    const text = plainText(node);
    // The form says "1, 2, 3, or 4", which is not an answer.
    level ??= text.match(
      /^\W*level\s*:\s*([1-4])\b(?!\s*(?:,|\/|or|and)\s*\d)/im,
    )?.[1];
    if (!section) continue;
    section.text = tidy(`${section.text} ${text}`);
    section.lines.push(...withAddresses(node).split("\n"));
    for (const item of nodes(node)) {
      if (typeof item.checked !== "boolean") continue;
      section.items.push({ done: item.checked, text: tidy(plainText(item)) });
    }
  }
  return { level: Number(level), sections };
}

const CHECKLIST = "failure checklist";

export const checklist = (contributing) =>
  (read(contributing).sections.get(CHECKLIST)?.items ?? []).map(
    ({ text }) => text,
  );

/** What comes after a name and a colon at the start of a line, such as "Report: https://…". */
const valuesOf = (name, { lines }) =>
  lines
    .map((line) => line.match(new RegExp(`^\\W*${name}\\s*:(.*)`, "i"))?.[1])
    .filter((value) => value !== undefined);

// The page of a pull request or of a commit is not a report. A comment there has a part after the "#".
const hasReport = (value) =>
  [...value.matchAll(/<(https:\/\/[^>]+)>/g)].some(
    ([, url]) => !/\/(?:pull\/\d+|commit\/)[^#]*#?$/.test(url),
  );

/**
 * What the section about the review must have: a report that somebody can open, and the commit that was read, which is in the pull
 * request. Each one has its own line, because a sentence can name a commit that nobody read, or link something else.
 */
function reviewProblems(section, commits, filesAfter) {
  const problems = [];
  if (!valuesOf("report", section).some(hasReport)) {
    problems.push(
      'Independent review: write a line "Report: <full https address>". A comment in the pull request is enough, without private data.',
    );
  }
  const read = valuesOf("commit read", section)
    .map((value) => value.match(/^\W*([0-9a-f]{7,40})\b/i)?.[1].toLowerCase())
    .filter(Boolean);
  const last = commits.findLast((commit) =>
    read.some((name) => commit.startsWith(name)),
  );
  if (!last) {
    return [
      ...problems,
      'Independent review: write a line "Commit read: <commit>" for each read. The commit must be in this pull request.',
    ];
  }
  const changed = filesAfter(last)
    .filter(
      ({ path, code }) =>
        READ_AGAIN.some((pattern) => pattern.test(path)) ||
        (code !== "nothing" && !GENERATED.test(path)),
    )
    .map(({ path }) => shown(path));
  if (changed.length > 0) {
    problems.push(
      `Independent review: ${changed.join(", ")} changed after ${last.slice(0, 7)}, here or in a merge of the base. Somebody must read that part, and the section has a line for it.`,
    );
  }
  return problems;
}

/**
 * Returns what is missing in the text, and what a person should look at. The text
 * comes from a stranger, so no message repeats it.
 * `commits` are the ones of the pull request, from the oldest to the newest, and `filesAfter` gives the files that changed after one of them.
 */
export function review({ body, files, questions, commits, filesAfter }) {
  const { level: declared, sections } = read(body);
  const { level, reason, doubts } = levelOf(files);
  if (!declared) {
    return {
      failures: ["Write one level in the first line: **Level:** 1"],
      warnings: [],
    };
  }
  const warnings = doubts
    .filter((doubt) => doubt.level > declared)
    .map(({ text }) => text);
  const failures = [];
  if (declared < level) {
    failures.push(`This is level ${level} or higher, because ${reason}.`);
  }
  const effective = Math.max(declared, level);
  if (effective < 3) return { failures, warnings };

  const required = ["Not verified", "Independent review"];
  if (effective === 4) required.push("Decision of the owner and total cost");
  for (const name of required) {
    if (isEmpty(sections.get(name.toLowerCase())?.text ?? "")) {
      failures.push(`Fill in the section "${name}".`);
    }
  }
  const report = sections.get("independent review");
  if (report && !isEmpty(report.text)) {
    failures.push(...reviewProblems(report, commits, filesAfter));
  }
  const answers = sections.get(CHECKLIST)?.items ?? [];
  for (const question of questions) {
    const answer = answers.find(({ text }) => text.startsWith(question));
    if (!answer) {
      failures.push(`Failure checklist: copy the line "${question}"`);
    } else if (!answer.done && isEmpty(answer.text.slice(question.length))) {
      failures.push(`Failure checklist: test it or say why not: "${question}"`);
    }
  }
  return { failures, warnings };
}
