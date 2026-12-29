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

/** Why a file of answers cannot be used. The last of two answers would win without a word, and one with a wrong ID would disappear. */
export function fileProblems(results, scenarios) {
  if (!Array.isArray(results)) return ["it has no list of results"];
  const seen = new Set();
  return results.flatMap((result) => {
    const id = result?.scenario_id;
    if (!scenarios.some((scenario) => scenario.id === id))
      return [`unknown scenario ${JSON.stringify(id)}`];
    if (result.withdrawn) return [];
    if (seen.has(id)) return [`two answers for ${id}`];
    seen.add(id);
    return [];
  });
}

/** What a new run keeps of a file: the withdrawn answers as a record, and the answers that need no new question. */
export function keptAnswers(results) {
  const valid = results.filter(({ error, withdrawn }) => !error && !withdrawn);
  return {
    withdrawn: results.filter(({ withdrawn }) => withdrawn),
    answered: new Map(valid.map((result) => [result.scenario_id, result])),
  };
}
