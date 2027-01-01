// Checks the text of a pull request against CONTRIBUTING.md. It reads the event file of
// GitHub Actions, because the text comes from a stranger and must not enter a command.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { changeOfCode, readerOf } from "./lib/copied-code.mjs";
import { changedLines, checklist, review } from "./lib/pull-request.mjs";

const MAX_LINES = 400;
const { pull_request: pull } = JSON.parse(
  readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"),
);

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 2 ** 28 });
// With "-z", Git does not change the names that have an accent or a quote.
const diff = (option, from, to) =>
  git("diff", "-z", "--no-renames", option, from, to).split("\0").slice(0, -1);

/** The files that changed between two commits, and what changed in the code that people copy from each one. */
function filesBetween(from, to) {
  const names = diff("--name-status", from, to);
  const found = [];
  for (let i = 0; i < names.length; i += 2) {
    const [status, path] = names.slice(i, i + 2);
    const before = status === "A" ? "" : textIn(from, path);
    const after = status === "D" ? "" : textIn(to, path);
    found.push({ status, path, code: changeOfCode(path, before, after) });
  }
  return found;
}

/** The text of a file in a commit, or nothing when it is no file, such as a submodule. Git would write the name of the file in the log. */
function textIn(commit, path) {
  if (!readerOf(path)) return "";
  const { status, stdout } = spawnSync("git", ["show", `${commit}:${path}`], {
    encoding: "utf8",
    maxBuffer: 2 ** 28,
  });
  return status === 0 ? stdout : undefined;
}

// A change on the base after the start of this pull request is not a part of it.
const start = git("merge-base", pull.base.sha, pull.head.sha).trim();
const files = filesBetween(start, pull.head.sha);
const lines = changedLines(
  diff("--numstat", start, pull.head.sha).map((line) => {
    const [added, removed, path] = line.split("\t");
    // Git writes "-" for a binary file.
    return { added: Number(added) || 0, removed: Number(removed) || 0, path };
  }),
);
if (lines > MAX_LINES) {
  console.log(
    `::warning::${lines} changed lines without the generated files. Split it, or say why you cannot.`,
  );
}

if (pull.user.login === "dependabot[bot]") {
  console.log("Dependabot writes its own text, so there is no form to check.");
  process.exit(0);
}

// From the base, so that a pull request cannot remove the questions that it must answer.
const questions = checklist(
  git("show", `${pull.base.sha}:.github/CONTRIBUTING.md`),
);
if (questions.length === 0) throw new Error("the base has no checklist");

const { failures, warnings } = review({
  body: pull.body ?? "",
  files,
  questions,
  commits: git(
    ...["rev-list", "--reverse", `${pull.base.sha}..${pull.head.sha}`],
  )
    .trim()
    .split("\n"),
  // What this pull request changed, now or when somebody read it: a protection that was taken back after the read also counts.
  filesAfter(commit) {
    const startOfRead = git("merge-base", pull.base.sha, commit).trim();
    const own = new Set([
      ...files.map(({ path }) => path),
      ...diff("--name-only", startOfRead, commit),
    ]);
    return filesBetween(commit, pull.head.sha).filter(({ path }) =>
      own.has(path),
    );
  },
});
for (const warning of warnings) console.log(`::warning::${warning}.`);
if (failures.length > 0) {
  console.error("The text of the pull request is not complete:\n");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log("Pull request text OK.");
