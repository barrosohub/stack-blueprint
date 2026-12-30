import { relative, sep } from "node:path";

/** The path of something in the project, with "/" on every system, as in a glob or a report. */
export const pathIn = (root, path) => relative(root, path).split(sep).join("/");

// `*.spec.ts` against `login.spec.ts`. It goes back only to the last `*`, so a long pattern takes no time.
function matchesName(pattern, name) {
  let [at, inName, star, afterStar] = [0, 0, -1, 0];
  while (inName < name.length) {
    if (pattern[at] === "*") {
      star = at;
      at += 1;
      afterStar = inName;
    } else if (at < pattern.length && pattern[at] === name[inName]) {
      at += 1;
      inName += 1;
    } else if (star >= 0) {
      afterStar += 1;
      at = star + 1;
      inName = afterStar;
    } else {
      return false;
    }
  }
  return /^\**$/.test(pattern.slice(at));
}

/**
 * `**` is any number of folders, and at the end it is everything inside. A pattern can come from a project, so this is
 * not a regular expression: one with many stars would take years.
 */
export function globMatcher(pattern) {
  const parts = pattern.split("/");
  const last = parts.length - 1;
  // From `**`, the next part can start at once.
  const withNext = (states) => {
    for (let index = 0; index < last; index += 1) {
      if (states[index] && parts[index] === "**") states[index + 1] = true;
    }
    return states;
  };
  return {
    test(path) {
      let states = withNext([true]);
      for (const name of path.split("/")) {
        const next = [];
        for (const [index, part] of parts.entries()) {
          if (!states[index]) continue;
          if (part === "**") {
            next[index] = true;
            if (index === last) next[last + 1] = true;
          } else if (matchesName(part, name)) {
            next[index + 1] = true;
          }
        }
        states = withNext(next);
      }
      return Boolean(states[last + 1]);
    },
  };
}

/** Whether a folder that the pattern names is this folder, or can be inside it. */
export function reaches(pattern, folder) {
  const parts = pattern.replace(/^\.\/|\/$/g, "").split("/");
  const names = folder.split("/");
  for (const [index, name] of names.entries()) {
    if (parts[index] === "**") return true;
    if (!parts[index] || !matchesName(parts[index], name)) return false;
  }
  return true;
}
