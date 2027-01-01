// What people and agents copy from a file: the code of a page, the commands of stack.yaml, and the scripts of package.json.
import YAML from "yaml";
import { nodes, parse, plainText } from "./markdown.mjs";
import { commandsOf, entriesOf, isCommandField } from "./manifest-packages.mjs";

// The record of the past. Nobody starts a project from it.
const HISTORY = /^(?:CHANGELOG\.md$|docs\/(?:adr|research)\/)/;

const hasSpace = (code) => /\s/.test(code);

const codeOfHtml = (html) =>
  [...html.matchAll(/<(code|pre)\b[^>]*>([^]*?)(?:<\/\1>|$)/gi)]
    .map(([, , code]) => code.trim())
    .filter(hasSpace);

/** Each block of code, and each short code with a space, such as `pnpm ci --prod`. A name alone, such as `vite`, runs nothing. */
function codeOfPage(text) {
  return [...nodes(parse(text))].flatMap((node) => {
    if (node.type === "code") return [node.value];
    if (node.type === "inlineCode") return [node.value].filter(hasSpace);
    // Each mark of HTML is a part, and the words of the code can be another one.
    const parts = node.type === "html" ? [node] : (node.children ?? []);
    return parts.some(({ type }) => type === "html")
      ? codeOfHtml(
          parts
            .map((part) =>
              part.type === "html" ? part.value : plainText(part),
            )
            .join(""),
        )
      : [];
  });
}

const commandsOfStack = (text) =>
  [...entriesOf(YAML.parse(text))].flatMap(([path, entry]) =>
    commandsOf(entry)
      .filter(([key]) => isCommandField(key))
      .map(([key, value]) => `${path}.${key}: ${value}`),
  );

function commandsOfPackage(text) {
  const { scripts = {}, bin = {} } = JSON.parse(text);
  return [scripts, bin].flatMap((commands) => Object.entries(commands).flat());
}

const readerOf = (path) => {
  if (path === "stack.yaml") return commandsOfStack;
  if (path === "package.json") return commandsOfPackage;
  return path.endsWith(".md") && !HISTORY.test(path) ? codeOfPage : undefined;
};

// Three numbers, or what comes after "@", as in `vite@8`. A sign, such as "^", stays, because it changes what the command accepts, and so does
// an address, such as 127.0.0.1.
const VERSION =
  /(?<![\d.])\d+\.\d+\.\d+(?:-(?:alpha|beta|canary|next|rc)[\w.]*)?(?![\d.]*\d)|(?<=@[v^~=]*)\d+(?:\.\d+)?(?![\w.])/g;

/**
 * What changed in the code that people copy from a file: "nothing", "version", or "more", which is a name, an argument, the order, or a part
 * that is new or gone.
 */
export function changeOfCode(path, before, after) {
  const read = readerOf(path);
  if (!read) return "nothing";
  let codes;
  try {
    codes = [before, after].map((text) => (text ? read(text) : []));
  } catch {
    // A file that nobody can read can say anything.
    return "more";
  }
  const isSame = (change) => {
    const [old, now] = codes.map((code) => JSON.stringify(code.map(change)));
    return old === now;
  };
  if (isSame((code) => code)) return "nothing";
  return isSame((code) => code.replace(VERSION, "0.0.0")) ? "version" : "more";
}
