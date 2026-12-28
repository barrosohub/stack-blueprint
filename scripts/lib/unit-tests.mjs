// Whether a script such as `test` runs unit tests, and only those.
//
// With `--run` the checker starts it. So it must name a program that runs unit tests, end without help, and never open
// a browser. A script that starts other test scripts hides what they do, so it does not count.
const programs = new Set([
  "ava",
  "jasmine",
  "jest",
  "mocha",
  "tap",
  "uvu",
  "vitest",
]);

// They start the program that comes after them, as in `npx vitest run`.
const launchers = new Set([
  "bun",
  "bunx",
  "c8",
  "cross-env",
  "exec",
  "node",
  "npm",
  "npx",
  "nyc",
  "pnpm",
  "tsx",
  "yarn",
]);

const excludedTests = /--(?:exclude|testPathIgnorePatterns)[= ]\S+/g;
const opensBrowser =
  /\bbrowser\b|playwright|cypress|puppeteer|testcafe|nightwatch|wdio|webdriver|karma|storybook|\bwtr\b|web-test-runner|lhci|(?:\b|_)e2e/i;
const otherTestScripts = /\btest:/;
// In Jest, `-w 4` is the number of workers.
const neverEnds =
  /\s(?:--(?:watch|watchAll|ui)(?=\s|$|=(?!false))|--watch-|-w(?=\s*$|\s+\D))|\bvitest\s+(?:watch|dev)\b/;

function startsUnitTests(step) {
  const words = step.trim().split(/\s+/);
  const nodeTests = words.includes("--test");
  for (const [index, word] of words.entries()) {
    const next = words[index + 1];
    if (word === "bun" && next === "test") return true;
    if (nodeTests && /^(?:node|tsx)$/.test(word) && next?.startsWith("-")) {
      return true;
    }
    // An option or a variable too, as in `NODE_ENV=test npx --yes vitest run`.
    if (launchers.has(word) || /^(?:-|\w+=)/.test(word)) continue;
    const program = word.split(/[\\/]/).at(-1);
    return programs.has(program.replace(/\.[cm]?js$/, ""));
  }
  return false;
}

export function runsUnitTests(name, scripts) {
  if (typeof scripts[name] !== "string") return false;
  // Package managers run `pretest` and `posttest` too.
  const everything = [`pre${name}`, name, `post${name}`]
    .map((script) => scripts[script] ?? "")
    .join("\n")
    .replace(excludedTests, "");
  return (
    ![opensBrowser, otherTestScripts, neverEnds].some((pattern) =>
      pattern.test(everything),
    ) && scripts[name].split(/[;&|\n]+/).some(startsUnitTests)
  );
}
