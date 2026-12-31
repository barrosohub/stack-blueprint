// The name and the title of a page. Both stay true when a version or an order of preference changes.
import { parse, plainText, titleInHeader, withoutHeader } from "./markdown.mjs";

/** Pages that only lead to a new name. They stay until the next major version. */
export const oldAddresses = [
  "rationale/cloudflare-pages-vs-vercel.md",
  "rationale/why-go-second.md",
  "rationale/why-rust-first.md",
];

// The index of a folder has capital letters.
const indexes = ["stack/STACK.md", "targets/TARGETS.md", "backlog/ROADMAP.md"];
/** Words and numbers that belong to the name of the subject. Add yours when it never changes. */
const properNames = [
  ...["offline-first", "local-first", "mobile-first", "by-default"],
  ...["second-factor", "http-2", "http-3", "oauth-2"],
];
const position =
  "first|second|third|primary|secondary|last|latest|current|newest|default|preferred|best|\\d+(?:st|nd|rd|th)";
const technologies =
  "react|vite|vitest|node|typescript|next|nextjs|tailwind|prisma|eslint|python|rust|go|zod|pnpm|bun";
const canChange = new RegExp(
  `^(?:${position}|v?\\d+|(?:${technologies})\\d+)$`,
);

/** Why the name of a page is not good, or undefined. */
export function nameProblem(path) {
  if (indexes.includes(path)) return undefined;
  const name = path.replace(/^.*\//, "").replace(/\.md$/, "");
  const words = properNames
    .toSorted((a, b) => b.length - a.length)
    .reduce((rest, one) => rest.replace(one, ""), name);
  const word = words.split(/[-.]/).find((part) => canChange.test(part));
  if (word) {
    return `${path}: "${word}" can change, so it is not for a name. If it never does, as in http-3, add the name to properNames in scripts/lib/page-names.mjs`;
  }
  // A template can have the name of the file that it gives, such as tsconfig.json.md or Dockerfile.md.
  const isFileName = path.startsWith("templates/") && /^[\w.-]+$/.test(name);
  if (!isFileName && !/^[a-z0-9]+(?:[-.][a-z0-9]+)*$/.test(name)) {
    return `${path}: use small letters, with one "-" between the words`;
  }
  if (path.startsWith("rationale/") && !/^why-|-vs-/.test(name)) {
    return `${path}: a rationale is why-<subject>.md, or <one>-vs-<other>.md`;
  }
  return undefined;
}

/** Why the title in the header is not the first heading, or undefined. */
export function titleProblem(text) {
  let title;
  try {
    title = titleInHeader(text);
  } catch {
    return "the header is not YAML. Put the title between quotes";
  }
  if (!title) return undefined;
  const heading = parse(withoutHeader(text)).children.find(
    ({ type, depth }) => type === "heading" && depth === 1,
  );
  if (!heading)
    return `the header has the title "${title}", and the page has no heading. Add the same one`;
  // The title can have the same marks as the heading, such as `code`, or only its text.
  const found = plainText(heading);
  const [marked] = parse(`# ${title}`).children;
  return found === title || found === plainText(marked)
    ? undefined
    : `the header has the title "${title}", and the first heading is "${found}". Make them the same`;
}
