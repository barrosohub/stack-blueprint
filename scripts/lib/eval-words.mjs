/** The words that an agent may use in its answer: those of the profiles, and those that a scenario expects or forbids. */
export function evalWords(profiles, scenarios) {
  const words = (own, expected) =>
    [
      ...new Set([
        ...profiles.flatMap((profile) => profile[own]),
        ...scenarios.flatMap((scenario) =>
          expected.flatMap((key) => scenario[key]),
        ),
      ]),
    ].sort();
  return {
    profiles: profiles.map(({ id }) => id),
    capabilities: words("capabilities", [
      "required_capabilities",
      "forbidden_capabilities",
    ]),
    checks: words("required_checks", ["required_checks"]),
  };
}
