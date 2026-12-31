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
import {
  externalLinks,
  isOffline,
  oldDates,
  verdict,
} from "./lib/external-links.mjs";
import { anchors, links, parse } from "./lib/markdown.mjs";
import { checklist, levelOf, review } from "./lib/pull-request.mjs";

const form = readFileSync(".github/PULL_REQUEST_TEMPLATE.md", "utf8");
const contributing = readFileSync(".github/CONTRIBUTING.md", "utf8");
const questions = checklist(contributing);
if (questions.length < 10) throw new Error("CONTRIBUTING.md has no checklist");

const changed = (path, status = "M") => [{ status, path }];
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
    "It read `1234567`: https://example.com/report. After it, only a typo.",
};
const commits = [`1234567${"a".repeat(33)}`, "b".repeat(40)];
const failures = (body, files, after = []) =>
  review({ body, files, questions, commits, filesAfter: () => after }).failures;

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
  ["templates/ci.md", 3],
  ["profiles/rust.json", 3],
  ["package.json", 3],
  ["stack.yaml", 4],
  ["agent-contract.json", 4],
  ["MANIFESTO.md", 4],
  [".github/CONTRIBUTING.md", 4],
]) {
  equal([warnings(level - 1, path), warnings(level, path)], [1, 0], path);
}
equal(warnings(3, "stack/rust.md", "D"), 1);
equal(warnings(3, "agents/rust.md", "D"), 0);

// Somebody can open the report, and see what was read. A commit that is only on the computer of the author proves nothing.
const ofReview = (body, level = 3) =>
  failures(
    text(level, {
      ...complete,
      "Independent review": body,
      "Decision of the owner and total cost": "$0",
    }),
    script,
  );
for (const [body, message] of [
  ["A session read `1234567`. The report is not public.", /link the report/i],
  ["The [report](https://example.com/report) says yes.", /name the commit/i],
  ["It read `7654321`: https://example.com/report", /name the commit/i],
  ["It read 1234: https://example.com/report", /name the commit/i],
]) {
  equal(ofReview(body).length, 1, body);
  match(ofReview(body)[0], message, body);
}
for (const body of [
  "It read `1234567`: https://example.com/report",
  `It read ${commits[1]}. [The report](https://example.com/report).`,
  "- First read of 1234567: <https://example.com/report>\n- Second read of `bbbbbbb`: https://example.com/2",
]) {
  equal(ofReview(body), [], body);
  equal(ofReview(body, 4), [], body);
}
// Nobody decides that their own change to a protection needs no other read.
for (const [after, count] of [
  [["scripts/check-blueprint.mjs"], 1],
  [["agent-contract.json", "agents/rust.md"], 1],
  [["skills/apply-stack-blueprint/SKILL.md"], 1],
  [[".github/CONTRIBUTING.md"], 1],
  [["templates/rust-api.md"], 1],
  [["guides/nextjs.md", "docs/adr/0040-a.md", "DECISIONS.md"], 0],
  [["llms.txt", "agents/rust.md"], 0],
  [[], 0],
]) {
  equal(
    failures(text(3, complete), script, after).length,
    count,
    after.join(", "),
  );
}
match(
  failures(text(3, complete), script, ["scripts/a.mjs"])[0],
  /scripts\/a\.mjs changed after 1234567\./,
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
  git("commit", "--quiet", "--no-gpg-sign", "--message", "test");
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
      "Independent review": `It read ${sha}: https://example.com/report`,
    });
  match(run(reviewed(accent), base, accent), /^0 [^]*Pull request text OK/);
  match(run(reviewed(five), base, accent), /^1 [^]*scripts\/ação\.mjs changed/);
  match(run(reviewed(base), base, accent), /^1 [^]*name the commit/);
  match(run(reviewed("f".repeat(40)), base, accent), /^1 [^]*name the commit/);
  const words = commit({ "stack/d.md": "words\n" });
  match(run(reviewed(accent), base, words), /^0 [^]*Pull request text OK/);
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
