// Rust, Go, and Python answer the same questions. A rule that only one of them has is often one that somebody forgot.
const languages = ["rust", "go", "python"];
/** Rules with no sibling. */
const others = ["frontend", "any"];

const required = "required";
export const knownDifferences = {
  /** One rule, with the word of each language. */
  names: [
    ["rust.new-crates", "go.new-modules", "python.new-packages"],
    ["rust.async", "go.concurrency", "python.async"],
  ],
  /** The level in each language that has the rule, and why the others do not have the same. */
  different: {
    unsafe: { rust: required, why: "Only Rust has the word." },
    types: {
      python: required,
      why: "The compilers of Rust and Go already ask for each type.",
    },
    transactions: {
      python: required,
      why: "Only FastAPI has a dependency that ends after the client has the answer.",
    },
    dates: {
      rust: "default",
      why: "Go and Python use their standard library.",
    },
    login: {
      rust: "default",
      why: "Go and Python have no tested login yet, and their pages say so.",
    },
    tls: {
      rust: "default",
      go: required,
      python: required,
      why: "To make it equal is a decision of the owner, because a required rule changes.",
    },
  },
};

const FILE = "scripts/lib/sibling-rules.mjs";

/** The rules that differ without a reason, and the reasons that are no longer true. */
export function siblingProblems(
  rules,
  { names, different } = knownDifferences,
) {
  const subjectOf = (id) =>
    (names.find((group) => group.includes(id))?.[0] ?? id).replace(
      /^\w+\./,
      "",
    );
  const found = [];
  const subjects = new Map(Object.keys(different).map((name) => [name, {}]));
  for (const { id, level } of rules) {
    const [language] = id.split(".");
    if (others.includes(language)) continue;
    if (!languages.includes(language)) {
      found.push(
        `agent-contract.json: nothing compares the rule "${id}" with its siblings. Add "${language}" to ${FILE}`,
      );
      continue;
    }
    const subject = subjectOf(id);
    subjects.set(subject, { ...subjects.get(subject), [language]: level });
  }
  for (const [subject, levels] of subjects) {
    const known = different[subject];
    const isSame = new Set(languages.map((one) => levels[one])).size === 1;
    if (known && isSame) {
      found.push(
        `the rule "${subject}" is no longer different: remove its reason from ${FILE}`,
      );
    } else if (
      known ? languages.some((one) => levels[one] !== known[one]) : !isSame
    ) {
      const all = languages.map((one) => `${one}: ${levels[one] ?? "missing"}`);
      found.push(
        `agent-contract.json: the rule "${subject}" is not the same (${all.join(", ")}). Correct it, or write the levels and the reason in ${FILE}`,
      );
    }
  }
  return found;
}
