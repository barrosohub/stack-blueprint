// A script that always ends well, or always fails, proves nothing: `echo ok`, `vitest run || true`, and the `test` that
// `npm init` writes. This reads only the end of a command, and never runs it.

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

// One result for each part between `;`, `&`, or lines. A text in quotes is not a command.
function results(command) {
  const parts = [];
  let step = "";
  let operator = null;
  let quote = null;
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
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index];
    const next = command[index + 1];
    // `2>&1` and `&>log` are not two commands.
    const isRedirection = /[<>]/.test(command[index - 1] ?? "") || next === ">";
    if (char === "\\" && quote !== "'") {
      step += char + (next ?? "");
      index += 1;
    } else if (quote) {
      if (char === quote) quote = null;
      step += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      step += char;
    } else if (char === next && joined[char + next]) {
      close(char + next);
      index += 1;
    } else if (/[;\n]/.test(char) || (char === "&" && !isRedirection)) {
      close(null);
    } else {
      step += char;
    }
  }
  close(null);
  return parts;
}

/** A line of a recipe or of a workflow, which stops at the first error. */
export const isPlaceholderLine = (command) =>
  results(command).every((result) => result !== null);

/** A script of package.json. Without `set -e`, only its last part decides. */
export const isPlaceholderScript = (command) =>
  /(?:^|[;&|\n])[^\S\n]*set\s[^;&|\n]*(?:-[a-z]*e|\berrexit\b)/.test(command)
    ? isPlaceholderLine(command.replace(/\bset\s[^;&|\n]*/g, ""))
    : results(command)
        .slice(-1)
        .every((result) => result !== null);
