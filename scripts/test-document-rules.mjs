// Proves the rules for the text of a pull request, and how links and dates are read.
import { deepStrictEqual as equal, match } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import YAML from "yaml";
import {
  externalLinks,
  isOffline,
  linkReport,
  endingExamples,
  oldDates,
  verdict,
} from "./lib/external-links.mjs";
import { changeOfCode } from "./lib/copied-code.mjs";
import { anchors, links, parse } from "./lib/markdown.mjs";
import { checklist, levelOf, review } from "./lib/pull-request.mjs";
import "./lib/use-own-git.mjs";

const form = readFileSync(".github/PULL_REQUEST_TEMPLATE.md", "utf8");
const contributing = readFileSync(".github/CONTRIBUTING.md", "utf8");
const questions = checklist(contributing);
if (questions.length < 10) throw new Error("CONTRIBUTING.md has no checklist");

const changed = (path, status = "M", code = "nothing") => [
  { status, path, code },
];
const page = changed("stack/tooling.md");
const script = changed("scripts/check-blueprint.mjs");
const adr = changed("docs/adr/0099-new-default.md", "A");
const text = (level, sections = {}) =>
  [
    `**Level:** ${level}`,
    ...Object.entries(sections).map(([name, body]) => `## ${name}\n\n${body}`),
  ].join("\r\n\r\n");
const answered = questions.map((line) => `- [x] ${line}`).join("\n");
const complete = {
  "Not verified": "Nothing",
  "Failure checklist": answered,
  "Independent review":
    "**Commit read:** `1234567`\n**Report:** https://example.com/report\n\nAfter it, only a typo.",
};
const commits = [`1234567${"a".repeat(33)}`, "b".repeat(40)];
const failures = (body, files, after = []) =>
  review({
    body,
    files,
    questions,
    commits,
    filesAfter: () => after.flatMap((path) => changed(path)),
  }).failures;

// The form without an answer never passes, and a small change needs one line.
equal(failures(form, page).length, 1);
equal(failures("", page).length, 1);
equal(failures(text(1), page), []);
for (const line of [
  "**Level**: 1",
  "**Level:** 1 (a typo)",
  "Level: 1\t",
  "- **level:** 1",
]) {
  equal(failures(line, page), [], line);
}
for (const line of [
  "**Level:** 5",
  "**Level:** 1 or 2",
  "**Level:** 12",
  "<!-- Level: 1 -->",
]) {
  equal(failures(line, page).length, 1, line);
}
match(failures(`<!--\n**Level:** 3\n-->\n${text(1)}`, script)[0], /level 3/);

// The files decide the lowest level, and the author can choose a higher one.
for (const path of [
  ...["scripts/a.mjs", "schemas/a.json", "eslint/index.js", "oxlint/index.js"],
  ...[".githooks/commit-msg", ".github/workflows/a.yml", ".github/CODEOWNERS"],
  "commitlint.config.js",
]) {
  equal(levelOf(changed(path)).level, 3, path);
}
equal(levelOf(adr).level, 4);
equal(levelOf(changed("docs/adr/0001-old.md", "D")).level, 4);
equal(levelOf(changed("docs/adr/0001-old.md")).level, 1);
match(failures(text(1), script)[0], /level 3 .* scripts\/check-blueprint/);
match(failures(text(3), adr)[0], /level 4 .* ADR/);
equal(failures(text(1), script).length, 3 + questions.length);
match(
  failures(text(1), changed("scripts/##[error]x.mjs"))[0],
  /scripts\/\?\?\?error\?x/,
);
equal(failures(text(3), page).length, 2 + questions.length);
equal(failures(text(3, complete), script), []);
equal(failures(text(4, complete), adr).length, 1);
equal(
  failures(
    text(4, { ...complete, "Decision of the owner and total cost": "$0" }),
    adr,
  ),
  [],
);

// The code that people copy decides too, in any file: its version alone is level 2, and anything else is level 3.
for (const path of ["guides/a.md", "README.md", "stack.yaml", "package.json"]) {
  equal(levelOf(changed(path, "M", "more")).level, 3, path);
  equal(levelOf(changed(path, "M", "version")).level, 2, path);
  equal(levelOf(changed(path)).level, 1, path);
}
equal(levelOf(changed("agents/rust.md", "M", "more")).level, 1);
match(
  failures(text(2), changed("guides/a.md", "M", "more"))[0],
  /level 3 .* command.* guides\/a\.md/,
);
match(
  failures(text(1), changed("guides/a.md", "M", "version"))[0],
  /level 2 .* version.* guides\/a\.md/,
);
equal(failures(text(2), changed("guides/a.md", "M", "version")), []);
// The higher one wins, in any order.
for (const files of [
  ["version", "more"],
  ["more", "version"],
])
  equal(
    levelOf(files.flatMap((code) => changed("guides/a.md", "M", code))).level,
    3,
  );

const fence = (code, language = "sh") =>
  `Text.\n\n\`\`\`${language}\n${code}\n\`\`\`\n`;
const change = (before, after, path = "guides/a.md") =>
  changeOfCode(path, before, after);
const start = fence("set -e\nnpx a@1.2.3 check --project b");
for (const [name, after, from = start] of [
  ["an argument", start.replace("--project b", "--project c")],
  ["a new option", start.replace("check", "check --run")],
  ["another program", start.replace("npx", "bunx")],
  ["another package", start.replace("a@", "b@")],
  ["a line that is gone", start.replace("set -e\n", "")],
  ["another order", fence("npx a@1.2.3 check --project b\nset -e")],
  ["a tag in place of a version", start.replace("1.2.3", "latest")],
  ["a wider range", start.replace("a@", "a@^")],
  ["a part of a version", start.replace("1.2.3", "1")],
  ["a part of an action", "`uses: a/b@v7`", "`uses: a/b@v7.0.1`"],
  ["a prerelease", start.replace("1.2.3", "1.3.0-rc.1")],
  ["a wider range of a part", "`pnpm add a@^8`", "`pnpm add a@8`"],
  ["a comment that is now a command", start.replace("set", "# set")],
  ["no block any more", "Text.\n"],
  ["one more block", `${start}\n${fence("rm -r b")}`],
  ["one more short command", `${start}\nRun \`npx a uninstall\`.\n`],
  ["one more in HTML", `${start}\n<pre>npx a uninstall</pre>\n`],
  ["one in HTML with empty lines", `${start}\n<code>\n\nnpx a b\n\n</code>\n`],
  ["one in the middle of a text", `${start}\nRun <code>npx a</code> now.\n`],
  ["one more in a list", `${start}\n1. Do it:\n\n       npx a uninstall\n`],
  ["one in a table", `${start}\n| a |\n| - |\n| \`npx a b\` |\n`],
])
  equal(change(from, after), "more", name);
for (const [name, after] of [
  ["the words around it", start.replace("Text", "Clearer text")],
  ["the words around a name in HTML", `${start}\n<b>Use <code>a</code></b>\n`],
  ["the name of the language", start.replace("```sh", "```bash")],
  ["the name of a tool", `${start}\nUse \`npx\`, and \`pnpm\`.\n`],
  ["the date in the header", `---\nupdated: "2026-12-31"\n---\n\n${start}`],
])
  equal(change(start, after), "nothing", name);
for (const [before, after] of [
  [start, start.replace("1.2.3", "1.3.0")],
  ["`pnpm add a@8`", "`pnpm add a@9`"],
  ["`pnpm add a@^8.1 b`", "`pnpm add a@^9.0 b`"],
  ["`a #v4.15.0 check`", "`a #v4.15.1 check`"],
  [
    fence('{ "blueprint_version": "4.15.0" }', "json"),
    fence('{ "blueprint_version": "4.15.1" }', "json"),
  ],
  [fence("FROM node:26.1.0-slim"), fence("FROM node:26.2.0-slim")],
])
  equal(change(before, after), "version", after);
// These look like a version, and change what the command does.
for (const [before, after] of [
  ["`serve --host 127.0.0.1`", "`serve --host 0.0.0.0`"],
  ["`ping 10.0.0.1`", "`ping 10.0.0.2`"],
  ["`ping 10.0.0.1`", "`ping 192.168.0.1`"],
  ["`run --cpus 0.5`", "`run --cpus 2.5`"],
  ["`serve -p 8080:80`", "`serve -p 80:80`"],
  ["`FROM node:26.1.0-slim`", "`FROM node:26.1.0-alpine`"],
  [`\`uses: a/b@${"1".repeat(40)}\``, `\`uses: a/b@${"2".repeat(39)}a\``],
])
  equal(change(before, after), "more", after);
equal(change("", start), "more");
equal(change(start, ""), "more");
// Other names for the same kind of page, and a file that nobody could read, such as a submodule with the name of a page.
for (const path of ["guides/a.markdown", "guides/a.mdx", "guides/A.MD"])
  equal(change(start, fence("rm -r b"), path), "more", path);
equal(change(undefined, start), "more");
// The record of the past teaches nobody what to run.
for (const path of ["CHANGELOG.md", "docs/adr/0001-a.md", "docs/research/a.md"])
  equal(change(start, "Text.\n", path), "nothing", path);

// The commands of stack.yaml enter the guides, and the ones of package.json run here.
const stack = (install, role = "a") =>
  `web:\n  a: { role: "${role}", current: "1.2.3", install: "${install}" }\n`;
const inStack = (before, after) => change(before, after, "stack.yaml");
equal(inStack(stack("a@1.2.3"), stack("a@1.2.4")), "version");
equal(inStack(stack("a@1.2.3"), stack("b@1.2.3")), "more");
equal(inStack(stack("a@1.2.3"), stack("a@1.2.3 --dev")), "more");
equal(inStack(stack("a"), stack("a", "another text")), "nothing");
equal(inStack(stack("a"), "web: [\n"), "more");
const inPackage = (before, after) =>
  change(JSON.stringify(before), JSON.stringify(after), "package.json");
equal(inPackage({ scripts: { a: "b" } }, { scripts: { a: "b c" } }), "more");
equal(inPackage({ bin: { a: "b" } }, { bin: { a: "c" } }), "more");
const installs = (version) => ({ dependencies: { a: version } });
equal(inPackage(installs("1.2.3"), installs("1.2.4")), "version");
equal(inPackage(installs("1.2.3"), installs("npm:b@1.2.3")), "more");
equal(inPackage({}, installs("1.2.3")), "more");
equal(inPackage({ files: ["a"] }, { files: ["a", "b"] }), "more");
equal(inPackage({ description: "a" }, { description: "b" }), "nothing");

// What only a person can tell is a warning, until the author chooses that level.
const warnings = (level, path, status) =>
  review({
    body: text(level),
    files: changed(path, status),
    questions,
    commits,
  }).warnings.length;
equal(warnings(1, "stack/tooling.md"), 0);
for (const [path, level] of [
  ["profiles/rust.json", 3],
  ["skills/a/SKILL.md", 3],
  ["AGENTS.md", 3],
  [".claude/skills/a/SKILL.md", 3],
  ["stack.yaml", 4],
  ["agent-contract.json", 4],
  ["MANIFESTO.md", 4],
  [".github/CONTRIBUTING.md", 4],
]) {
  equal([warnings(level - 1, path), warnings(level, path)], [1, 0], path);
}
equal(warnings(3, "stack/rust.md", "D"), 1);
equal(warnings(3, "agents/rust.md", "D"), 0);

// Somebody can open the report, and see what was read. A commit that is only on the computer of the author proves nothing, and neither does
// a commit in a sentence, which can say that nobody read it.
const ofReview = (body, level = 3) =>
  failures(
    text(level, {
      ...complete,
      "Independent review": body,
      "Decision of the owner and total cost": "$0",
    }),
    script,
  );
const link = "Report: https://example.com/report";
const wasRead = "Commit read: 1234567";
for (const level of [3, 4]) {
  for (const [body, ...messages] of [
    [`${wasRead}. The report is not public.`, /Report: <full/],
    // The commit and the report can be right in another line, and the one that counts says no.
    [
      `${wasRead}\nReport: not public\n\nSee https://example.com/a.`,
      /Report: <full/,
    ],
    [
      `${wasRead}\nReport: https://github.com/a/b/pull/7/files`,
      /Report: <full/,
    ],
    [`${wasRead}\nReport: https://github.com/a/b/pull/7#`, /Report: <full/],
    [`Not a commit read: 1234567\n\n${link}`, /Commit read: <commit>/],
    [`\`\`\`\n${wasRead}\n\`\`\`\n\n${link}`, /Commit read: <commit>/],
    [
      `${wasRead}\n\nReport: ![report](https://example.com/a.png)`,
      /Report: <full/,
    ],
    [`${wasRead}\n\nReport: http://example.com/report`, /Report: <full/],
    [`${wasRead}\n\nReport: [report](../report.md)`, /Report: <full/],
    [`${wasRead}\n\nReport: https://github.com/a/b/pull/7`, /Report: <full/],
    [
      `${wasRead}\n\nReport: https://github.com/a/b/commit/1234567`,
      /Report: <full/,
    ],
    [`${wasRead}\n\nNot public.\n\n[x]: https://example.com`, /Report: <full/],
    [`${wasRead}\n\nReport: \`https://example.com/report\``, /Report: <full/],
    [link, /Commit read: <commit>/],
    [`Commit read: 7654321\n\n${link}`, /Commit read: <commit>/],
    [`Commit read: 1234\n\n${link}`, /Commit read: <commit>/],
    [`Nobody read 1234567.\n\n${link}`, /Commit read: <commit>/],
    ["All is well.", /Report: <full/, /Commit read: <commit>/],
  ]) {
    const found = ofReview(body, level);
    equal(found.length, messages.length, `${level} ${body}\n${found}`);
    for (const [index, message] of messages.entries())
      match(found[index], message, body);
  }
  for (const body of [
    `${wasRead}\n\n${link}`,
    `**Commit read:** \`${commits[1]}\`\n**Report:** [here](https://example.com/report)`,
    `- Commit read: 1234567\n- Commit read: BBBBBBB\n- ${link}`,
    `Commit read: [1234567](https://github.com/a/b/commit/1234567)\n\n${link}`,
    `${wasRead}\n\nReport: https://github.com/a/b/pull/7#issuecomment-1`,
    `${wasRead}\nReport: https://github.com/a/b/commit/1234567#commitcomment-1`,
    `**Commit read:** 1234567  \n**Report:** https://example.com/report`,
    `**Commit read:**\`1234567\`\n\n${link}`,
    `${link}\r\n${wasRead}`,
  ])
    equal(ofReview(body, level), [], `${level} ${body}`);
}

// No text lets a pull request merge before its review. The first line here had a "no" and a link, and the check read it as a yes.
for (const words of [
  "no, see https://github.com/a/b/pull/7#issuecomment-1",
  "https://github.com/a/b/pull/7#issuecomment-1",
  "the owner said so",
])
  equal(ofReview(`Urgent security fix: ${words}`).length, 2, words);

// Nobody decides that their own change to a protection needs no other read.
const again = (...after) => failures(text(3, complete), script, after).length;
for (const path of [
  ...["scripts/a.mjs", "schemas/a.json", "eslint/index.js", "oxlint/index.js"],
  ...[".githooks/commit-msg", ".github/workflows/a.yml", ".github/CODEOWNERS"],
  ...["commitlint.config.js", "templates/a.md", "profiles/a.json"],
  ...["package.json", "stack.yaml", "MANIFESTO.md", "agent-contract.json"],
  ...[".github/CONTRIBUTING.md", ".github/PULL_REQUEST_TEMPLATE.md"],
  ...["AGENTS.md", "apps/web/CLAUDE.md", "docs/agents/a.md", ".mcp.json"],
  ...[".claude/skills/a/SKILL.md", ".agents/a", ".codex/a", ".vscode/a.json"],
  ...["skills/a/SKILL.md", "skills/a/agents/openai.yaml", "skills/a/run.sh"],
  ...["pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc", "tests/a.json"],
  ...[".betterleaksignore", ".github/dependabot.yml", ".github/SECURITY.md"],
  ...[".github/actions/a/action.yml", "evals/scenarios.json", "README.md"],
  ...["targets/own-server.md", "guides/agent-consumption.md"],
  ...["guides/new-project-setup.md", "guides/security-review.md"],
])
  equal([again(path), again("a.txt", path)], [1, 1], path);
for (const path of [
  ...["guides/nextjs.md", "stack/ui.md", "docs/adr/0040-a.md", "DECISIONS.md"],
  ...["llms.txt", "agents/rust.md", "skills/a/references/rust.md"],
  ...["CHANGELOG.md", "backlog/ROADMAP.md", "evals/README.md"],
])
  equal(again(path), 0, path);
// Also in a page that is in no list, when somebody can copy what changed. Here the version counts too. A generated page has its source here.
for (const [code, problems, path = "guides/migration-paths.md"] of [
  ["more", 1],
  ["version", 1],
  ["nothing", 0],
  ["more", 0, "agents/rust.md"],
]) {
  const { failures: found } = review({
    body: text(3, complete),
    files: script,
    questions,
    commits,
    filesAfter: () => changed(path, "M", code),
  });
  equal(found.length, problems, code);
}
match(
  failures(text(3, complete), script, ["scripts/a.mjs"])[0],
  /scripts\/a\.mjs changed after 1234567,/,
);
// The small levels need no review, so they need no report.
equal(failures(text(2), page), []);

// Any form of the list counts. An empty answer, a promise, and a comment do not.
const [first] = questions;
const last = questions.at(-1);
const withLine = (question, line) =>
  failures(
    text(3, {
      ...complete,
      "Failure checklist": answered.replace(`- [x] ${question}`, line),
    }),
    script,
  ).length;
equal(withLine(first, ""), 1);
equal(withLine(first, `- [ ] ${first}`), 1);
equal(withLine(first, `- [ ] ${first} TODO`), 1);
equal(withLine(last, `- [ ] ${last}\n\nA text after the list.`), 1);
equal(withLine(first, `- [ ] ${first} No process: this is a page.`), 0);
equal(withLine(first, `- [ ] ${first}\n  No process: this is a page.`), 0);
equal(
  withLine(
    first,
    `- [ ] **${first}** No process.\n\n  \`\`\`sh\n  ## not a section\n  \`\`\`\n`,
  ),
  0,
);
for (const change of [
  (list) => list.replaceAll("- [x]", "* [X]"),
  (list) => list.replaceAll("- [x]", "  - [x]"),
  (list) => list.replaceAll('"', "”").replaceAll("'", "’"),
]) {
  equal(
    failures(
      text(3, { ...complete, "Failure checklist": change(answered) }),
      script,
    ),
    [],
  );
}
for (const empty of ["<!-- hi -->", "TODO: ask", "-", "pending"]) {
  equal(
    failures(text(3, { ...complete, "Independent review": empty }), script)
      .length,
    1,
    empty,
  );
}
equal(
  failures(text(3, complete).replace("Not verified", "Not Verified"), script),
  [],
);

// The rules of the base run before any step that can run code of the pull request.
const { steps } = YAML.parse(
  readFileSync(".github/workflows/commit-messages.yml", "utf8"),
).jobs["conventional-commits"];
const own = steps.filter(({ run }) => run);
equal(
  own.slice(0, 2).map((step) => [step.run, step["working-directory"] ?? "."]),
  [
    [
      "pnpm install --frozen-lockfile --ignore-scripts --ignore-workspace",
      "base",
    ],
    ["node base/scripts/check-pull-request.mjs", "."],
  ],
);
equal(
  steps.find((step) => step.with?.path === "base").with.ref,
  "${{ github.event.pull_request.base.sha }}",
);
// What comes after it also runs when it fails, so one run shows every problem.
for (const step of own.slice(2))
  equal(step.if, "${{ !cancelled() }}", step.name);

// The real command, in a repository with real commits.
const folder = mkdtempSync(join(tmpdir(), "pull-request-"));
const git = (...args) =>
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    {
      cwd: folder,
      encoding: "utf8",
    },
  ).trim();
const commit = (files) => {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  git("add", ".");
  git("commit", "--quiet", "--message", "test");
  return git("rev-parse", "HEAD");
};
const command = resolve("scripts/check-pull-request.mjs");
const event = join(folder, "..", `${folder.split("/").at(-1)}.json`);
const run = (body, base, head, login = "somebody") => {
  writeFileSync(
    event,
    JSON.stringify({
      pull_request: {
        body,
        user: { login },
        base: { sha: base },
        head: { sha: head },
      },
    }),
  );
  const result = spawnSync("node", [command], {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, GITHUB_EVENT_PATH: event },
  });
  return `${result.status} ${result.stdout}${result.stderr}`;
};
try {
  git("init", "--quiet", "--initial-branch", "main");
  const base = commit({
    ".github/CONTRIBUTING.md": contributing,
    "stack/a.md": "a\n",
  });
  git("switch", "--quiet", "--create", "work");
  const small = commit({ "stack/a.md": "b\n" });
  match(run("::error::$(id)", base, small), /^1 [^]*Write one level/);
  match(run(null, base, small), /^1 [^]*Write one level/);
  equal(run(text(1), base, small), "0 Pull request text OK.\n");

  const lines = "line\n".repeat(399);
  const generated = { "llms-full.txt": lines, "agents/rust.md": lines };
  const four = commit({ "stack/b.md": lines.slice(5), ...generated });
  equal(run(text(1), base, four), "0 Pull request text OK.\n");
  const five = commit({ "stack/c.md": "line\n" });
  match(run(text(1), base, five), /^0 ::warning::401 changed lines/);

  // Git writes this name between quotes, unless the command asks for the real one.
  const accent = commit({ "scripts/ação.mjs": "" });
  match(run(text(1), base, accent), /^1 [^]*level 3 .* scripts\/ação\.mjs/);
  match(run(text(3), base, accent, "dependabot[bot]"), /^0 [^]*Dependabot/);

  git("switch", "--quiet", "--create", "moved", base);
  git("mv", "stack/a.md", "scripts-a.md");
  equal(run(text(1), base, commit({})).match(/::warning::/g).length, 1);
  git("switch", "--quiet", "work");

  // The review is of a commit of this pull request, and a script that changed after it needs another read.
  const reviewed = (sha) =>
    text(3, {
      ...complete,
      "Independent review": `Commit read: ${sha}\n\nReport: https://example.com/report`,
    });
  match(run(reviewed(accent), base, accent), /^0 [^]*Pull request text OK/);
  match(run(reviewed(five), base, accent), /^1 [^]*scripts\/ação\.mjs changed/);
  match(run(reviewed(base), base, accent), /^1 [^]*Commit read: <commit>/);
  match(
    run(reviewed("f".repeat(40)), base, accent),
    /^1 [^]*Commit read: <commit>/,
  );
  // With two reads, the newest one counts, in any order of the text.
  for (const both of [
    `${five}\nCommit read: ${accent}`,
    `${accent}\nCommit read: ${five}`,
  ])
    match(run(reviewed(both), base, accent), /^0 [^]*Pull request text OK/);
  const words = commit({ "stack/d.md": "words\n" });
  match(run(reviewed(accent), base, words), /^0 [^]*Pull request text OK/);
  // The same page with a command that somebody can copy, after the read and alone.
  const copied = commit({ "stack/d.md": "words, and `rm -r a`\n" });
  match(run(reviewed(accent), base, copied), /^1 [^]*stack\/d\.md changed/);
  match(run(text(2), words, copied), /^1 [^]*level 3 .* stack\/d\.md/);
  match(run(text(3, complete), words, copied), /^1 [^]*Commit read/);
  git("reset", "--quiet", "--hard", words);
  // A script that the reviewer read, and that the author took away after it.
  git("rm", "--quiet", "scripts/ação.mjs");
  match(run(reviewed(accent), base, commit({})), /^1 [^]*ação\.mjs changed/);
  git("reset", "--quiet", "--hard", words);
  // A submodule with the name of a page is no file, and its name does not reach the log as it is.
  const name = "x\n::error::hello\ny.md";
  const unknown = "1".repeat(40);
  git("update-index", "--add", "--cacheinfo", `160000,${unknown},${name}`);
  git("commit", "--quiet", "--message", "test");
  const module = run(text(1), words, git("rev-parse", "HEAD"));
  match(module, /^1 [^]*level 3 .* x\?\?\?error/);
  equal(/^::error/m.test(module), false, module);
  git("reset", "--quiet", "--hard", words);
  git("switch", "--quiet", "main");
  const ahead = commit({ "scripts/of-main.mjs": "" });
  git("switch", "--quiet", "work");
  git("merge", "--quiet", "--no-gpg-sign", "--message", "test", "main");
  const merged = git("rev-parse", "HEAD");
  match(run(reviewed(accent), ahead, merged), /^0 [^]*Pull request text OK/);

  // The questions come from the base, and a change on the base is not of this pull request.
  const easy = commit({ ".github/CONTRIBUTING.md": "# Contributing\n" });
  match(run(text(3), base, easy), /^1 [^]*copy the line/);
  git("switch", "--quiet", "main");
  const later = commit({ "scripts/other.mjs": "" });
  equal(run(text(1), later, small), "0 Pull request text OK.\n");
} finally {
  rmSync(folder, { recursive: true });
  rmSync(event, { force: true });
}

// GitHub gave these anchors to the same headings.
const document = [
  "# Queues & Background Jobs",
  "## The `deny.toml` file",
  "## [Email](email.md): what to choose?",
  "```sh\n# not a heading\n[usage](#usage)\n```  ",
  "## Test",
  "## Test",
  "## 🚀 Start in São Paulo",
  "## Declaring _program_ variable",
  '<!-- <h3>Hidden</h3> <a href="hidden.md"> -->\n<h3 align="center">In <b>HTML</b></h3>',
  '<a id="by-hand" href="page.md">x</a>',
  "[one](one.md) and ![two](two.png) and [three][3]\n\n[3]: <three.md#a>",
].join("\n\n");
equal(
  [...anchors(parse(document))],
  [
    "queues--background-jobs",
    "the-denytoml-file",
    "email-what-to-choose",
    "test",
    "test-1",
    "-start-in-são-paulo",
    "declaring-program-variable",
    "in-html",
    "by-hand",
  ],
);
equal(links(parse(document)), [
  "email.md",
  "page.md",
  "one.md",
  "two.png",
  "three.md#a",
]);

equal(
  externalLinks(
    "[a](https://a.dev/x#y), (see https://b.dev/z). `http://localhost:80` http://api:8080/x " +
      "<https://c.dev/w_(v)> https://api.example.com/ https://d.dev/{id} http://127.0.0.1/",
  ),
  ["https://a.dev/x", "https://b.dev/z", "https://c.dev/w_(v)"],
);
// Reserved names are examples. A real site can still have one of them inside its name.
equal(
  externalLinks(
    "https://another.example https://a.example.net/x https://example.org https://a.test/ https://a.invalid " +
      "https://app.localhost:3000 https://myexample.com https://example.dev https://test.dev",
  ),
  ["https://myexample.com", "https://example.dev", "https://test.dev"],
);
// The code of a template calls an address that has no page. The site of the same company still counts.
equal(
  externalLinks(
    "https://api.anthropic.com/v1 https://o1.ingest.sentry.io/api/2/cron/x/ https://o1.ingest.us.sentry.io/ https://docs.sentry.io/a https://www.anthropic.com/b",
  ),
  ["https://docs.sentry.io/a", "https://www.anthropic.com/b"],
);
// The weekly report has a line for each kind of news, and is empty without any.
const nothing = { offline: false, gone: [], old: [], ending: [], maxDays: 90 };
equal(linkReport(nothing), "");
for (const [news, line] of [
  [{ offline: true }, /network/],
  [{ gone: ["a.md: https://a.dev"] }, /Broken link in a\.md/],
  [{ old: ["a.md: 2026-01-01"] }, /Older than 90 days in a\.md/],
  [{ ending: ["a.md: 2027-06-30"] }, /example ends soon.* in a\.md/],
])
  match(linkReport({ ...nothing, ...news }), line);
// An example that somebody copies has a date that still helps. The day of the limit is still good.
const example = `{ "expires": "2027-06-30" }, { "decided": "2020-01-01" }`;
for (const [now, days, count] of [
  ["2026-12-31", 90, 0],
  ["2027-05-01", 90, 1],
  ["2027-06-29", 0, 0],
  ["2027-06-30T12:00Z", 0, 0],
  ["2027-07-01", 0, 1],
]) {
  equal(endingExamples(example, days, Date.parse(now)).length, count, now);
}
equal(
  oldDates(
    "Read on 2026-01-01. Limits were read\non 2026-01-02. Read on the official pages on " +
      "2026-01-03. Checked on 2026-04-01. Released on 2025-01-01. As of `2025-12-01`, free.",
    90,
    Date.parse("2026-04-03"),
  ),
  ["2026-01-01", "2026-01-02", "2025-12-01"],
);
equal(
  [
    { status: 200 },
    { status: 404 },
    { status: 410 },
    { code: "ENOTFOUND" },
  ].map(verdict),
  ["ok", "gone", "gone", "gone"],
);
equal(
  [
    { status: 403 },
    { status: 429 },
    { status: 500 },
    { code: "EAI_AGAIN" },
    {},
  ].map(verdict),
  Array(5).fill("unknown"),
);
equal(isOffline({ ok: [1, 2], gone: [3], unknown: [4] }), false);
equal(isOffline({ ok: [1], gone: [3], unknown: [4] }), true);

console.log("Document rules OK.");
