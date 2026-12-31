// What a page tells somebody to run, and where it leads. The tests give both to the real checker and to the real release.
import { releasePages } from "./release-addresses.mjs";

const COMMAND =
  /(?:npx|npm exec|pnpm (?:exec|dlx)) [^`\n]*?stack-blueprint(?:#v\S+)? ([A-Za-z]+)([^`\n]*)/g;

/** The arguments of a command, as a shell gives them: without quotes, and without what comes after the command. */
export function argumentsOf(text) {
  const words = [];
  for (const [part, double, single, plain] of text.matchAll(
    /"([^"]*)"|'([^']*)'|(<[^>]*>|[^\s"'<>|&;()]+)|[>|&;()]/g,
  )) {
    // A comment, the end of a parenthesis, a pipe, or another command.
    if (/^(?:#|[>|&;()])/.test(part)) break;
    words.push(double ?? single ?? plain);
  }
  return words;
}

/** The commands of the checker in a page, with their arguments. A name with a typing mistake is there too, so that the test refuses it. */
export function commandsIn(text) {
  return [...text.replace(/\\\n\s*/g, "").matchAll(COMMAND)].map(
    ([, name, rest]) => ({ name, args: argumentsOf(rest) }),
  );
}

/** The addresses of one release in a text that lead to a page, or to a part of a page, that `has` does not find. */
export function missingAddresses(text, version, has) {
  const places = releasePages(text)
    .filter((address) => address.version === version)
    .filter(({ page, anchor }) => !has(page, anchor))
    .map(({ page, anchor }) => (anchor ? `${page}#${anchor}` : page));
  return [...new Set(places)];
}
