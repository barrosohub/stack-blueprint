import { relative, sep } from "node:path";

/** The path of something in the project, with "/" on every system, as in a glob or a report. */
export const pathIn = (root, path) => relative(root, path).split(sep).join("/");

export function globToRegExp(pattern) {
  let regex = "^";
  let index = 0;
  while (index < pattern.length) {
    if (pattern.slice(index, index + 3) === "**/") {
      regex += "(?:.*/)?";
      index += 3;
    } else if (pattern.slice(index, index + 2) === "**") {
      regex += ".*";
      index += 2;
    } else if (pattern[index] === "*") {
      regex += "[^/]*";
      index += 1;
    } else {
      regex += pattern[index].replace(/[.+?^${}()|[\]\\]/g, "\\$&");
      index += 1;
    }
  }
  regex += "$";
  return new RegExp(regex);
}
