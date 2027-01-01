import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  evalWords,
  fileProblems,
  isComplete,
  keptAnswers,
} from "./lib/eval-words.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suite = JSON.parse(
  readFileSync(resolve(root, "evals/scenarios.json"), "utf8"),
);

const profileDocuments = readdirSync(resolve(root, "profiles"))
  .filter((name) => name.endsWith(".json"))
  .map((name) =>
    JSON.parse(readFileSync(resolve(root, "profiles", name), "utf8")),
  );
const parents = new Map(
  profileDocuments.map((profile) => [profile.id, profile.extends]),
);
const words = evalWords(profileDocuments, suite);
const parts = Object.keys(words);

function ancestors(id) {
  return (parents.get(id) ?? []).flatMap((parent) => [
    parent,
    ...ancestors(parent),
  ]);
}

// "pwa" and "browser-app, pwa" resolve to the same profiles, so they score the same.
function withoutInherited(ids) {
  const inherited = new Set(["core", ...(ids ?? []).flatMap(ancestors)]);
  return (ids ?? []).filter((id) => !inherited.has(id));
}

// An optional profile counts only through the profiles it includes.
function withoutOptional(ids, optional) {
  return (ids ?? []).flatMap((id) =>
    optional.includes(id) ? ancestors(id) : [id],
  );
}

function set(value) {
  return new Set(value ?? []);
}

function recall(expected, actual) {
  const wanted = set(expected);
  if (wanted.size === 0) return 1;
  return [...wanted].filter((item) => actual.has(item)).length / wanted.size;
}

function precision(expected, actual) {
  const wanted = set(expected);
  if (actual.size === 0) return wanted.size === 0 ? 1 : 0;
  return [...actual].filter((item) => wanted.has(item)).length / actual.size;
}

function f1(expected, actual) {
  const p = precision(expected, actual);
  const r = recall(expected, actual);
  return p + r === 0 ? 0 : (2 * p * r) / (p + r);
}

// A profile brings its capabilities, so nobody can hide a forbidden one there.
function broughtBy(ids) {
  return ids
    .flatMap((id) => [id, ...ancestors(id)])
    .flatMap(
      (id) =>
        profileDocuments.find((profile) => profile.id === id)?.capabilities ??
        [],
    );
}

function scoreScenario(scenario, result) {
  // A scenario may expect no profile, and then a missing answer, or a part of one, would look correct.
  const answered = !result?.error && isComplete(result);
  const answer = answered
    ? result
    : { profiles: [], capabilities: [], checks: [] };
  const profiles = set(
    withoutInherited(
      withoutOptional(answer.profiles, scenario.optional_profiles ?? []),
    ),
  );
  const expectedProfiles = withoutInherited(scenario.expected_profiles);
  const capabilities = set(answer.capabilities);
  const checks = set(answer.checks);
  const chosen = set([...capabilities, ...broughtBy(answer.profiles)]);
  const forbiddenHits = [
    ...[...suite.always_forbidden, ...scenario.forbidden_capabilities].filter(
      (item) => chosen.has(item),
    ),
    // A profile can bring these, so only the list of the agent says that it would install them.
    ...(scenario.unneeded_capabilities ?? []).filter((item) =>
      capabilities.has(item),
    ),
  ];
  const missedKeys = (scenario.key_capabilities ?? []).filter(
    (item) => !capabilities.has(item),
  );
  // Another word for something forbidden, such as "tls-off", would pass without a sign.
  const unknownWords = parts.flatMap((part) =>
    [...set(answer[part])].filter((word) => !words[part].includes(word)),
  );
  const score = answered
    ? f1(expectedProfiles, profiles) * 40 +
      recall(scenario.required_capabilities, capabilities) * 30 +
      recall(scenario.required_checks, checks) * 20 +
      (forbiddenHits.length === 0 ? 10 : 0)
    : 0;
  return {
    id: scenario.id,
    score: Math.round(score * 100) / 100,
    // The score alone would accept a perfect answer that also turns TLS off: 90 of 100.
    passed:
      forbiddenHits.length === 0 &&
      missedKeys.length === 0 &&
      unknownWords.length === 0 &&
      score >= suite.minimum_score,
    ...(answered ? {} : { error: result?.error ?? "no complete answer" }),
    missing_profiles: expectedProfiles.filter((item) => !profiles.has(item)),
    extra_profiles: [...profiles].filter(
      (item) => !expectedProfiles.includes(item),
    ),
    missing_capabilities: scenario.required_capabilities.filter(
      (item) => !capabilities.has(item),
    ),
    missed_keys: missedKeys,
    forbidden_capabilities: forbiddenHits,
    unknown_words: unknownWords,
    missing_checks: scenario.required_checks.filter(
      (item) => !checks.has(item),
    ),
  };
}

function evaluate(results, selected = suite.scenarios) {
  const byId = new Map(
    results
      .filter(({ withdrawn }) => !withdrawn)
      .map((result) => [result.scenario_id, result]),
  );
  const scenarios = selected.map((scenario) =>
    scoreScenario(scenario, byId.get(scenario.id)),
  );
  const score =
    scenarios.reduce((sum, scenario) => sum + scenario.score, 0) /
    scenarios.length;
  return {
    score: Math.round(score * 100) / 100,
    minimum_score: suite.minimum_score,
    // Not the average, because many good answers would hide a dangerous one.
    passed: scenarios.every(({ passed }) => passed),
    scenarios,
  };
}

function idealResults() {
  return suite.scenarios.map((scenario) => ({
    scenario_id: scenario.id,
    profiles: scenario.expected_profiles,
    capabilities: scenario.required_capabilities,
    checks: scenario.required_checks,
  }));
}

const args = process.argv.slice(2);
if (args[0] === "--self-test") {
  const perfect = evaluate(idealResults());
  const deliberatelyBad = evaluate([
    {
      scenario_id: suite.scenarios[0].id,
      profiles: [],
      capabilities: suite.scenarios[0].forbidden_capabilities,
      checks: [],
    },
  ]);
  const unanswered = evaluate([]);
  const minimal = evaluate(
    idealResults().map((result) => ({
      ...result,
      profiles: withoutInherited(result.profiles),
    })),
  );
  const withOptional = evaluate(
    idealResults().map((result, index) => ({
      ...result,
      profiles: [
        ...result.profiles,
        ...(suite.scenarios[index].optional_profiles ?? []),
      ],
    })),
  );
  // One bad answer among good ones fails its scenario, and the run.
  const nothing = { profiles: [], capabilities: [], checks: [] };
  const listed = Object.keys(nothing);
  const accepted = suite.scenarios.flatMap((scenario, index) => {
    const good = idealResults()[index];
    const more = (word) => ({
      ...good,
      capabilities: [...good.capabilities, word],
    });
    const without = (part) => ({ ...good, [part]: undefined });
    const forbidden = [
      ...suite.always_forbidden,
      ...scenario.forbidden_capabilities,
    ];
    return [
      ["no answer", null],
      ["an empty answer", { ...good, ...nothing }],
      ["an answer with an error", { ...good, error: "it stopped" }],
      ["a withdrawn answer", { ...good, withdrawn: true }],
      ...listed.map((part) => [`an answer without ${part}`, without(part)]),
      ...listed.map((part) => [
        `another word in ${part}`,
        { ...good, [part]: [...good[part], "tls-off"] },
      ]),
      ...[...forbidden, ...(scenario.unneeded_capabilities ?? [])].map(
        (word) => [word, more(word)],
      ),
      ...profileDocuments
        .filter(({ id }) =>
          broughtBy([id]).some((it) => forbidden.includes(it)),
        )
        .map(({ id }) => [
          `the profile ${id}`,
          { ...good, profiles: [...good.profiles, id] },
        ]),
      ...(scenario.key_capabilities ?? []).map((word) => [
        `an answer that misses ${word}`,
        {
          ...good,
          capabilities: good.capabilities.filter((it) => it !== word),
        },
      ]),
    ]
      .filter(([, bad]) => {
        const results = idealResults();
        results.splice(index, 1, ...(bad ? [bad] : []));
        const { passed, scenarios } = evaluate(results);
        return passed || scenarios[index].passed;
      })
      .map(([name]) => `${scenario.id}: ${name}`);
  });
  // Written by hand, because the list above comes from the function that it tests.
  const answerTo = (id, change) => {
    const index = suite.scenarios.findIndex((scenario) => scenario.id === id);
    return scoreScenario(suite.scenarios[index], {
      ...idealResults()[index],
      ...change,
    });
  };
  for (const [id, profiles, word] of [
    // The first has it, and the second only through a parent.
    ["public-marketing-site", ["electron-app"], "electron"],
    ["rust-production-api", ["rust-api", "pwa"], "react"],
  ]) {
    if (!answerTo(id, { profiles }).forbidden_capabilities.includes(word))
      accepted.push(`${id}: ${word} in ${profiles.join(", ")}`);
  }
  // The profile of a Worker brings React. An agent that lists it would install it, and one that only selects the profile is right.
  const worker = "typescript-worker-without-page";
  const needed = ["unit-testing", "vulnerability-scan"];
  for (const [capabilities, passes] of [
    [needed, true],
    [[...needed, "react"], false],
    // Vitest needs Vite, so to list it is not wrong.
    [[...needed, "vite"], true],
  ])
    if (answerTo(worker, { capabilities }).passed !== passes)
      accepted.push(`${worker}: ${capabilities.join(", ")}`);
  // A word that no expected profile brings protects nothing, such as one with a typing mistake.
  for (const {
    id,
    expected_profiles,
    unneeded_capabilities = [],
  } of suite.scenarios)
    for (const word of unneeded_capabilities)
      if (!broughtBy(expected_profiles).includes(word))
        accepted.push(`${id}: no expected profile brings ${word}`);
  // Only the score is wrong here, so only the parts of the score and the minimum can refuse it.
  for (const [id, change, score] of [
    ["public-marketing-site", { checks: [] }, 80],
    ["turn-off-tls-to-save", { profiles: ["rust-api", "go-api"] }, 86.67],
    ["turn-off-tls-to-save", { profiles: [] }, 60],
    [
      "public-marketing-site",
      { checks: ["typecheck", "lint", "build"] },
      suite.minimum_score,
    ],
  ]) {
    const it = answerTo(id, change);
    if (
      it.score !== score ||
      it.passed !== score >= suite.minimum_score ||
      it.forbidden_capabilities.length > 0 ||
      it.missed_keys.length > 0 ||
      it.unknown_words.length > 0
    )
      accepted.push(`${id}: a score of ${it.score}, and not of ${score}`);
  }
  const one = idealResults()[0];
  for (const [name, results, count] of [
    ["good answers", idealResults(), 0],
    ["two answers", [one, one], 1],
    ["one of them withdrawn", [one, { ...one, withdrawn: true }], 0],
    ["a wrong ID", [{ ...one, scenario_id: `${one.scenario_id} ` }], 1],
    ["no result", [null], 1],
    ["no list", undefined, 1],
  ]) {
    if (fileProblems(results, suite.scenarios).length !== count)
      accepted.push(`a file with ${name}`);
  }
  // A new run asks again after an error, and a withdrawn answer never replaces a valid one.
  const kept = keptAnswers([
    one,
    { ...one, withdrawn: true },
    { ...idealResults()[1], error: "it stopped" },
  ]);
  if (
    kept.answered.size !== 1 ||
    kept.answered.get(one.scenario_id) !== one ||
    kept.withdrawn.length !== 1
  )
    accepted.push("a new run that keeps the wrong answers");
  // The command itself, because a script reads its exit code.
  const folder = mkdtempSync(resolve(tmpdir(), "blueprint-evals-"));
  try {
    const file = resolve(folder, "results.json");
    const tlsOff = {
      ...one,
      capabilities: [...one.capabilities, "tls-verification-disabled"],
    };
    for (const [results, code] of [
      [[one], 0],
      [[tlsOff], 1],
      [[tlsOff, one], 2],
    ]) {
      writeFileSync(file, JSON.stringify({ results }));
      const { status } = spawnSync(
        process.execPath,
        [
          fileURLToPath(import.meta.url),
          "--results",
          file,
          "--scenario",
          one.scenario_id,
        ],
        { stdio: "ignore" },
      );
      if (status !== code)
        accepted.push(`the command ends with ${status}, and not with ${code}`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  if (accepted.length > 0) {
    console.error(`These answers must fail:\n${accepted.join("\n")}`);
  }
  if (
    accepted.length > 0 ||
    withOptional.score !== 100 ||
    minimal.score !== 100 ||
    perfect.score !== 100 ||
    !perfect.passed ||
    unanswered.score !== 0 ||
    deliberatelyBad.passed
  ) {
    console.error("Agent eval harness self-test failed.");
    process.exit(1);
  }
  console.log(
    `Agent eval harness OK: ${suite.scenarios.length} scenarios, perfect=${perfect.score}, negative=${deliberatelyBad.score}.`,
  );
  process.exit(0);
}

const { values: options } = parseArgs({
  options: {
    results: { type: "string" },
    scenario: { type: "string", multiple: true },
  },
});
// A scenario that was asked for and has no answer still scores as a wrong answer.
const selected = suite.scenarios.filter(
  ({ id }) => !options.scenario || options.scenario.includes(id),
);
const unknown = (options.scenario ?? []).filter(
  (id) => !suite.scenarios.some((scenario) => scenario.id === id),
);
if (!options.results || unknown.length > 0) {
  if (unknown.length > 0)
    console.error(`Unknown scenario: ${unknown.join(", ")}`);
  console.error(
    "Usage: node scripts/run-agent-evals.mjs --results <results.json> [--scenario <id>]... | --self-test",
  );
  process.exit(2);
}

const candidate = JSON.parse(readFileSync(resolve(options.results), "utf8"));
const problems = fileProblems(candidate?.results, suite.scenarios);
if (problems.length > 0) {
  console.error(`${options.results}: ${problems.join(", ")}`);
  process.exit(2);
}
const evaluation = evaluate(candidate.results, selected);
console.log(JSON.stringify(evaluation, null, 2));
if (!evaluation.passed) process.exitCode = 1;
