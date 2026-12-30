// A script that always ends well, or always fails, proves nothing: `echo ok`, `vitest run || true`, and the `test` that
// `npm init` writes. This reads only the end of a command, and never runs it.
const words = /"(?:\\[^]|[^"\\])*"|'[^']*'|&&|\|\||[;\n]|[^"'&|;\n]+|[^]/g;

// "ok" and "fail" are known before the command runs. `null` depends on the work.
function resultOf(step) {
  if (/^(?:(?:echo|printf)\b[^|]*|true|:|exit(?:\s+0)?)$/.test(step)) {
    return "ok";
  }
  return /^(?:false|exit\s+[1-9]\d*)$/.test(step) ? "fail" : null;
}

const joined = {
  "&&": (before, next) => {
    if (before === "fail" || next === "fail") return "fail";
    return before === "ok" ? next : null;
  },
  "||": (before, next) => {
    if (before === "ok" || next === "ok") return "ok";
    return before === "fail" ? next : null;
  },
};

// One result for each part between `;` or lines.
function results(command) {
  const parts = [];
  let step = "";
  let operator = null;
  const close = (next) => {
    const text = step.trim();
    step = "";
    if (text && operator) {
      parts.push(joined[operator](parts.pop(), resultOf(text)));
    } else if (text) {
      parts.push(resultOf(text));
    }
    operator = next;
  };
  for (const [word] of command.matchAll(words)) {
    if (word === ";" || word === "\n") close(null);
    else if (joined[word]) close(word);
    else step += word;
  }
  close(null);
  return parts;
}

/** A script of package.json. Without `set -e`, only its last part decides. */
export const isPlaceholderScript = (command) =>
  results(command)
    .slice(-1)
    .every((result) => result !== null);

/** A line of a recipe or of a workflow, which can stop at the first error. */
export const isPlaceholderLine = (command) =>
  results(command).every((result) => result !== null);
