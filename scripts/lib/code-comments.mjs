// Removes the comments of a source file, and keeps its strings: `"GET /*"` starts no comment, and `// GET /*` starts only one.

// Where the string or the character that starts here ends.
function endOfString(text, at, path) {
  const quote = text[at];
  const isRust = path.endsWith(".rs");
  // In Go, a backslash is only a character here.
  if (quote === "`" && path.endsWith(".go")) {
    const end = text.indexOf("`", at + 1);
    return end < 0 ? text.length : end + 1;
  }
  if (isRust && quote === "r") {
    const marks = /r(#*)"/y;
    marks.lastIndex = at;
    const start = marks.exec(text);
    if (!start || /\w/.test(text[at - 1] ?? "")) return at + 1;
    const end = text.indexOf(`"${start[1]}`, marks.lastIndex);
    return end < 0 ? text.length : end + 1 + start[1].length;
  }
  // In Rust, `'a` is a lifetime, and only `'x'` is a character.
  if (isRust && quote === "'") {
    const character = /'(?:\\.[^'\n]{0,10}|[^\\'\n])'/uy;
    character.lastIndex = at;
    return character.test(text) ? character.lastIndex : at + 1;
  }
  const hasLines = quote === "`" || (isRust && quote === '"');
  for (let index = at + 1; index < text.length; index += 1) {
    if (text[index] === "\\") index += 1;
    else if (text[index] === quote) return index + 1;
    // An apostrophe in the text of a page, as in `<p>Don't</p>`.
    else if (text[index] === "\n" && !hasLines) return index;
  }
  return text.length;
}

/** For Go, Rust, TypeScript, JavaScript, and the pipelines of Jenkins. */
export function withoutCodeComments(text, path) {
  const isRust = path.endsWith(".rs");
  const interesting = isRust ? /["'r/]/g : /["'`/]/g;
  let kept = "";
  let from = 0;
  // A `/*` that nothing closes is not a comment, as in the text of a page.
  let isClosed = true;
  for (let found = interesting.exec(text); found;) {
    const at = found.index;
    const pair = text.slice(at, at + 2);
    // The `//` of an address and the `/*` of a glob have something before them.
    const isComment =
      (pair === "//" || pair === "/*") &&
      /^$|[\s({,;]/.test(text[at - 1] ?? "");
    const end =
      isComment && (pair === "//" || isClosed)
        ? text.indexOf(pair === "//" ? "\n" : "*/", at + 2)
        : -1;
    if (isComment && pair === "/*" && end < 0) isClosed = false;
    if (end >= 0 || (isComment && pair === "//")) {
      kept += text.slice(from, at);
      from = end < 0 ? text.length : pair === "//" ? end : end + 2;
      interesting.lastIndex = from;
    } else {
      interesting.lastIndex =
        found[0] === "/" ? at + 1 : endOfString(text, at, path);
    }
    found = interesting.exec(text);
  }
  return kept + text.slice(from);
}
