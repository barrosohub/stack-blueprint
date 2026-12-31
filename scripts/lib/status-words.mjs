// The words of `status` in stack.yaml. There are too many, and a proposal for the next major version keeps only a few.
// Other programs can read them, so until then the list can only get shorter.
export const knownWords = [
  "alternative",
  "approved-alternative",
  "capability-gated",
  "core",
  "default",
  "fallback",
  "legacy-existing-only",
  "mandatory",
  "mandatory-by-applicable-profile",
  "mandatory-default-top-priority",
  "mandatory-for-agent-consumption",
  "mandatory-top-priority",
  "mandatory-when-networked",
  "optional",
  "optional-budget-implementation",
  "optional-capability-gated",
  "optional-when-provider-does-not-collect",
  "primary",
  "priority",
  "provisional-optional",
  "recommended",
  "recommended-optional",
  "required-for-user-facing-deployed-apps",
  "secondary-optional",
  "supported-accessibility-alternative",
  "supported-alternative",
  "supported-option",
  "supported-option-beta",
  "under-evaluation",
  "watching",
];

/** The words that are new, and the ones that nothing uses. */
export function statusProblems(stack, known = knownWords) {
  const used = new Map();
  (function visit(node, path) {
    if (!node || typeof node !== "object") return;
    if (typeof node.status === "string" && !used.has(node.status)) {
      used.set(node.status, path);
    }
    for (const [key, child] of Object.entries(node)) {
      visit(child, path ? `${path}.${key}` : key);
    }
  })(stack, "");
  return [
    ...[...used]
      .filter(([word]) => !known.includes(word))
      .map(
        ([word, path]) =>
          `stack.yaml: ${path}.status is "${word}", which is a new word. Use one of scripts/lib/status-words.mjs`,
      ),
    ...known
      .filter((word) => !used.has(word))
      .map(
        (word) =>
          `scripts/lib/status-words.mjs: nothing uses "${word}", so remove it`,
      ),
  ];
}
