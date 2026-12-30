// Whether a document says something. Only a person can say if it is true.
export const isDocument = (path) => /\.mdx?$/.test(path);

// Enough for one sentence, when no title says that the document is about this subject.
const MIN_LETTERS = 20;

const isTitle = (line) => /^#{1,6}\s/.test(line) || /^<h[1-6][\s>]/i.test(line);
const saysSomething = (line) => /[\p{L}\p{N}]/u.test(line);

// The block at the start, such as `title: Rollback` between two lines of `---`. A line of `---` can also only divide a text.
function splitMetadata(content) {
  const [block, , metadata] =
    content.match(/^(---|\+\+\+)\n(\s*[\w-]+\s*[:=][^]*?)\n\1(?:\n|$)/) ?? [];
  return { metadata: metadata ?? "", body: content.slice(block?.length ?? 0) };
}

/** A title with a text below it, or a text of some words. Comments do not count. */
export function hasText(content) {
  const { metadata, body } = splitMetadata(content.replace(/\r\n?/g, "\n"));
  // A list below a key, such as the colors of a DESIGN.md.
  if (/^[ \t]+\S/m.test(metadata)) return true;
  const lines = body
    .replace(/<!--[^]*?(?:-->|$)/g, "")
    .split("\n")
    .map((line) => line.trim());
  const isUnderlined = (index) =>
    lines[index] !== "" && /^(?:=+|-+)$/.test(lines[index + 1] ?? "");
  const title = lines.findIndex(
    (line, index) => isTitle(line) || isUnderlined(index),
  );
  const below = lines.slice(title + 1);
  if (
    (title >= 0 || /^title\s*[:=]/m.test(metadata)) &&
    below.some((line) => saysSomething(line) && !isTitle(line))
  ) {
    return true;
  }
  const text = lines.filter((line) => !isTitle(line)).join("");
  return (text.match(/\p{L}/gu)?.length ?? 0) >= MIN_LETTERS;
}
