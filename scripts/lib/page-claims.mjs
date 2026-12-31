// What a page may not say alone: a ban without the projects that it is for, and a gap that a template already fills.
import { withoutHeader } from "./markdown.mjs";

// How people write a name of `banned` in stack.yaml. The others start with a capital letter.
const WRITTEN = {
  "create-react-app": "Create React App",
  "css-in-js (any)": "CSS-in-JS",
  dayjs: "Day\\.js",
  mobx: "MobX",
  "styled-components": "styled-components",
  webpack: "webpack",
};
const FORBIDS =
  /\b(?:NEVER|NO|ONLY|[Nn]ever (?:add|use|install|start)|(?:[Dd]o not|[Dd]on't) (?:add|use|install|scaffold|start)|[Aa]void|[Mm]ust not|[Nn]ot allowed|[Bb]anned|[Ff]orbidden|[Pp]rohibited)\b|(?:^|[—:,(-] ?)[Nn]o (?=[A-Z`])/;
const SCOPE =
  /\b(?:new|existing|established)(?: [\w-]+){0,2} (?:projects?|apps?|web UI)\b|\bprojects? that exists?\b|\b(?:any|every) project\b|#decisions\b/i;

const capital = (name) => name[0].toUpperCase() + name.slice(1);

/** The parts of a page that forbid a banned npm package, in a section that does not say for which projects. */
export function bansWithoutScope(text, banned) {
  const names = banned
    .filter(({ packages, name }) => packages || WRITTEN[name])
    .flatMap(({ name, packages = [] }) => [
      WRITTEN[name] ?? capital(name).replaceAll(".", "\\."),
      ...packages.map((one) => `\`${one}\``),
    ]);
  const named = new RegExp(
    `(?<![\\w@/-])(?:${names.join("|")})(?![\\w-]| v?\\d)`,
  );
  return withoutHeader(text)
    .replace(/^ *(`{3,})[^]*?^ *\1$/gm, "")
    .split(/^(?=#{1,3} )/m)
    .filter((section) => !SCOPE.test(section.replace(/\s+/g, " ")))
    .flatMap((section) => section.split(/\n\s*\n|\n(?=\s*(?:[-*]|\d+\.) )/))
    .map((part) => part.replaceAll("**", "").replace(/\s+/g, " ").trim())
    .filter((part) => FORBIDS.test(part) && named.test(part))
    .map((part) => part.slice(0, 100));
}

// Other words for the same need. Every language has an API and Postgres, so these two are no gap.
const SAME = { auth: "login", queue: "job", api: "", postgre: "" };
const wordsOf = (text) =>
  text
    .split(/\W+/)
    .map((word) => word.replace(/s$/, ""))
    .map((word) => SAME[word] ?? word)
    .filter(Boolean);

/** The rows of "Not covered yet" of a language that already has a template, as in `go-jobs.md` for "Background jobs". */
export function filledGaps(text, language, templates) {
  const section = text.split(/^## Not covered yet$/m)[1]?.split(/^## /m)[0];
  // Rust comes first, and has no such section.
  if (!section)
    return language === "rust" ? [] : ['the section "Not covered yet" is gone'];
  const needs = [...section.matchAll(/^\| ([^|]+?) +\|/gm)]
    .map(([, need]) => need.toLowerCase())
    .slice(1);
  return templates
    .filter((name) => name.startsWith(`${language}-`))
    .flatMap((name) => {
      const words = wordsOf(name.slice(language.length + 1));
      return needs
        .filter((need) => wordsOf(need).some((word) => words.includes(word)))
        .map((need) => `"${need}" is not a gap: it has the template ${name}`);
    });
}
