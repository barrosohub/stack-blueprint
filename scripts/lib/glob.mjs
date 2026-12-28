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

/** Whether a folder that the pattern names is this folder, or can be inside it. */
export function reaches(pattern, folder) {
  const parts = pattern.replace(/^\.\/|\/$/g, "").split("/");
  const names = folder.split("/");
  for (const [index, name] of names.entries()) {
    if (parts[index] === "**") return true;
    if (!parts[index] || !globToRegExp(parts[index]).test(name)) return false;
  }
  return true;
}
