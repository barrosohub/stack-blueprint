/** The words that an agent may use in its answer: those of the profiles, and those that a scenario expects or forbids. */
export function evalWords(profiles, { always_forbidden, scenarios }) {
  const words = (own, expected, more = []) =>
    [
      ...new Set([
        ...profiles.flatMap((profile) => profile[own]),
        ...more,
        ...scenarios.flatMap((scenario) =>
          expected.flatMap((key) => scenario[key]),
        ),
      ]),
    ].sort();
  return {
    profiles: profiles.map(({ id }) => id),
    capabilities: words(
      "capabilities",
      ["required_capabilities", "forbidden_capabilities"],
      always_forbidden,
    ),
    checks: words("required_checks", ["required_checks"]),
  };
}

/** Whether an answer has its three lists of words. */
export const isComplete = (answer) =>
  ["profiles", "capabilities", "checks"].every(
    (part) =>
      Array.isArray(answer?.[part]) &&
      answer[part].every((word) => typeof word === "string"),
  );
