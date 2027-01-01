// Plants each defect that a rule of this repository must find: names, titles, decisions, words of `status`, versions, sibling rules, addresses
// of a release, bans, and gaps.
import { deepStrictEqual as equal, match } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decisionProblems, decisionRows } from "./lib/decision-records.mjs";
import { root } from "./lib/example-project.mjs";
import { kindProblems, pagesByKind } from "./lib/page-kinds.mjs";
import { nameProblem, titleProblem } from "./lib/page-names.mjs";
import { bansWithoutScope, filledGaps } from "./lib/page-claims.mjs";
import { commandsIn, missingAddresses } from "./lib/page-commands.mjs";
import { releasePages, startProblems } from "./lib/release-addresses.mjs";
import { withRepositoryCopy } from "./lib/repository-copy.mjs";
import { siblingProblems } from "./lib/sibling-rules.mjs";
import { statusProblems } from "./lib/status-words.mjs";
import { repeatedVersions, versionDrift } from "./lib/version-drift.mjs";

// The name of a page says its subject, and not a position or a version that can change.
for (const path of [
  "rationale/why-go-second.md",
  "rationale/why-rust-first.md",
  "guides/latest-versions.md",
  "stack/react-19.md",
  "guides/upgrade-v5.md",
  "rationale/why-go-2nd.md",
  "rationale/why-go-primary.md",
  "stack/react19.md",
  "guides/vite8.md",
]) {
  match(nameProblem(path) ?? "", /can change/, path);
}
for (const path of ["stack/Dates.md", "guides/cost_guide.md", "stack/a--b.md"])
  match(nameProblem(path) ?? "", /small letters/, path);
for (const path of ["rationale/go.md", "rationale/vercel-against-pages.md"])
  match(nameProblem(path) ?? "", /why-/, path);
for (const path of [
  "rationale/why-go.md",
  "rationale/electron-vs-tauri.md",
  "stack/STACK.md",
  "stack/graphics-3d.md",
  "stack/i18n.md",
  "rationale/why-cloudflare-d1.md",
  "guides/new-project-setup.md",
  "templates/tsconfig.json.md",
  "templates/DESIGN.example.md",
  "templates/Dockerfile.md",
  "templates/Cargo.toml.md",
  "templates/_headers.md",
  "stack/offline-first.md",
  "stack/secure-by-default.md",
  "stack/http-3.md",
  "guides/oauth-2.md",
  "guides/web3.md",
]) {
  equal(nameProblem(path), undefined, path);
}

// Each page of the stack and of the templates has a place in the index. An unknown one stops, and does not go to the web part.
const kinds = { Web: ["stack/ui.md"], "Every stack": ["stack/email.md"] };
const languages = { rust: "Rust", go: "Go" };
const known = [
  "stack/ui.md",
  "stack/email.md",
  "stack/rust.md",
  "stack/go-x.md",
];
equal(kindProblems(known, kinds, languages), []);
equal(pagesByKind(known, kinds, languages), {
  Web: ["stack/ui.md"],
  Rust: ["stack/rust.md"],
  Go: ["stack/go-x.md"],
  "Every stack": ["stack/email.md"],
});
for (const [pages, problem] of [
  [[...known, "stack/kotlin.md"], /^stack\/kotlin\.md: .*for which projects/],
  // A name that only starts with the letters of a language is another name.
  [[...known, "stack/google.md"], /^stack\/google\.md: .*for which projects/],
  [[...known, "stack/rusty-tools.md"], /^stack\/rusty-tools\.md: /],
  [known.slice(1), /^stack\/ui\.md: .*Take its line out/],
]) {
  const found = kindProblems(pages, kinds, languages);
  equal(found.length, 1, pages.join());
  match(found[0], problem);
}
match(
  kindProblems(known, { ...kinds, Other: ["stack/ui.md"] }, languages)[0],
  /^stack\/ui\.md: .*Web.*Other/,
);
// A page with a language at the start of its name has no line in a list.
match(
  kindProblems(
    known,
    {
      Web: ["stack/ui.md", "stack/rust.md"],
      "Every stack": ["stack/email.md"],
    },
    languages,
  )[0],
  /^stack\/rust\.md: .*Rust.*Web/,
);

// The header and the first heading give one title.
const page = (title, heading) =>
  `---\ntitle: "${title}"\n---\n\n\`\`\`sh\n# a comment\n\`\`\`\n\n# ${heading}\n`;
equal(titleProblem(page("Go API Template", "Go API Template")), undefined);
match(
  titleProblem(page("Template: Go API", "Go API Template")),
  /Template: Go/,
);
match(titleProblem('---\ntitle: "Dates"\n---\n\nNo heading.\n'), /no heading/);
equal(titleProblem("# A page without a header\n"), undefined);
equal(
  titleProblem(page("The `cn()` Utility", "The `cn()` Utility")),
  undefined,
);
equal(titleProblem(page("The cn() Utility", "The `cn()` Utility")), undefined);
equal(titleProblem(page('Say \\"Yes\\": When', 'Say "Yes": When')), undefined);
equal(titleProblem("---\ntitle: 'It''s Go'\n---\n\n# It's Go\n"), undefined);
match(titleProblem("---\ntitle: A: B\n---\n\n# A: B\n"), /quotes/);
equal(titleProblem(page("Map<K> in Rust", "Map<K> in Rust")), undefined);

// A decision has one number, one owner, and one line in the index, and the decision that it changes says so.
const record = (number, title, lines) =>
  `# ADR-${number}: ${title}\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\n## Context\n`;
const accepted = "**Status:** Accepted (`2027-01-02`)";
const owner = '**Decided by:** the owner, on `2027-01-02`: "sim"';
const good = {
  "0031-records.md": record("057", "Records", [accepted, owner]),
  "0032-python.md": record("058", "Python", [
    accepted,
    owner,
    "**Changes:** [ADR-044](0018-stack.md), which had no Python. The rest of [ADR-057](0031-records.md) stays valid",
  ]),
  "0018-stack.md": record("044", "Choose", [
    accepted,
    "**Updated by:** [ADR-058](0032-python.md)",
  ]),
};
const problems = (changes) => decisionProblems({ ...good, ...changes });
equal(problems({}), []);
for (const [name, text, expected] of [
  ["0033-agents.md", record("058", "Agents", [accepted, owner]), /ADR-059/],
  [
    "0032-again.md",
    record("058", "Again", [accepted, owner]),
    /another record has this number/,
  ],
  ["0033-agents.md", record("059", "Agents", [accepted]), /Decided by/],
  [
    "0033-agents.md",
    record("059", "Agents", [accepted, "**Decided by:** Some Agent 1.0"]),
    /Decided by/,
  ],
  [
    "0033-agents.md",
    record("059", "Agents", [accepted, owner, "**Replaces:** ADR-057"]),
    /"Replaces" is not one of/,
  ],
  [
    "0033-agents.md",
    record("059", "Agents", [accepted, owner, "**Changes:** ADR-057, a bit"]),
    /link to ADR-057/,
  ],
  ["0033-agents.md", record("059", "Agents", [owner]), /Status/],
  ["33-agents.md", record("059", "Agents", [accepted, owner]), /next number/],
  [
    "0018-stack.md",
    record("044", "Choose", [accepted]),
    /0018-stack\.md: ADR-058 changes it/,
  ],
]) {
  const found = problems({ [name]: text });
  equal(found.length, 1, found.join("; "));
  match(found[0], expected);
}
// A decision that changes two others tells both, in any of the forms that the records use, and with any line ending.
const twoChanged = (label, value) =>
  problems({
    "0033-agents.md": record("059", "Agents", [
      accepted,
      `${owner}. Written by an agent\n  in the next line`,
      `**${label}:** ${value}`,
    ]).replaceAll("\n", "\r\n"),
  }).length;
const both = "[ADR-057](0031-records.md) and [ADR-044](0018-stack.md)";
equal(twoChanged("Changes", `${both}, which had no agent`), 2);
equal(twoChanged("Supersedes / Updates", `Extends ${both}.`), 2);
equal(twoChanged("Changes", both.replace(" and ", ", ")), 2);
equal(twoChanged("Changes", both.replace(" and ", ". It keeps ")), 1);
equal(twoChanged("Related", both), 0);
equal(twoChanged("Changes", "[ADR-057](./0031-records.md#decision)"), 1);
equal(
  twoChanged(
    "Changes",
    `the default of [a page](../../stack/ui.md). ${both} stay valid`,
  ),
  0,
);
// A record that another one replaces can say it in its state.
const replaced = {
  "0031-records.md": record("057", "Records", [
    "**Status:** Superseded by [ADR-059](0033-agents.md) (`2027-02-03`)",
    "**Date:** `2027-01-02`",
    owner,
  ]),
  "0033-agents.md": record("059", "Agents | Tools", [
    accepted,
    owner,
    "**Supersedes:** [ADR-057](0031-records.md)",
  ]),
};
equal(problems(replaced), []);
equal(decisionRows(replaced)[0][2], "2027-01-02");
match(
  problems({
    ...replaced,
    "0031-records.md": replaced["0031-records.md"].replace(
      /^- .*Date.*\n/m,
      "",
    ),
  }).join("; "),
  /\*\*Date:/,
);
equal(
  decisionRows(replaced).map(([, title]) => title),
  ["Records (superseded)", "Agents \\| Tools"],
);
equal(
  decisionRows(good).map(([number]) => number),
  ["ADR-044", "ADR-057", "ADR-058"],
);
equal(decisionRows(good)[1], [
  "ADR-057",
  "Records",
  "2027-01-02",
  "[0031-records.md](docs/adr/0031-records.md)",
]);

// Rust, Go, and Python have the same rules, or a written reason.
const rules = (...ids) => ids.map((id) => ({ id, level: "required" }));
const same = rules("rust.tests", "go.tests", "python.tests");
const reasons = {
  names: [["rust.new-crates", "go.new-modules", "python.new-packages"]],
  different: {
    unsafe: { rust: "required", why: "Only Rust has the word." },
  },
};
equal(siblingProblems(same, { names: [], different: {} }), []);
match(
  siblingProblems(rules("rust.tests", "go.tests"), {
    names: [],
    different: {},
  })[0],
  /"tests" .* python/,
);
match(
  siblingProblems([...same.slice(1), { id: "rust.tests", level: "default" }], {
    names: [],
    different: {},
  })[0],
  /"tests" .*rust: default, go: required, python: required/,
);
const named = rules(
  ...["rust.new-crates", "go.new-modules", "python.new-packages"],
  "rust.unsafe",
);
equal(siblingProblems(named, reasons), []);
match(siblingProblems(same, reasons).join("; "), /"unsafe" .* no longer/);
// The reason is for one difference, and not for every later one.
for (const extra of [
  [{ id: "go.unsafe", level: "required" }],
  [{ id: "java.tests", level: "required" }],
]) {
  equal(siblingProblems([...named, ...extra], reasons).length, 1);
}
equal(
  siblingProblems(
    named.map((rule) =>
      rule.id === "rust.unsafe" ? { ...rule, level: "default" } : rule,
    ),
    reasons,
  ).length,
  1,
);

// No new word of `status`, and a word that nobody uses leaves the list.
const states = (...words) => ({ a: words.map((status) => ({ status })) });
equal(
  statusProblems(states("default", "optional"), ["default", "optional"]),
  [],
);
match(statusProblems(states("default", "blessed"), ["default"])[0], /blessed/);
match(statusProblems(states("default"), ["default", "legacy"])[0], /legacy/);

// A page has the whole minimum. "Vitest ≥5" hid a published vulnerability of 5.0.4.
const versions = {
  packages: new Map(),
  python: new Map(),
  minimums: new Map([
    ["Vitest", "5.0.5"],
    ["Vite", "8.0.0"],
  ]),
};
equal(versionDrift("Vitest ≥5, Vite ≥8", versions), [
  "Vitest ≥5 disagrees with stack.yaml (≥5.0.5)",
]);
equal(versionDrift("Vitest ≥5.0.5, Vite ≥8.0", versions), []);
equal(versionDrift("This page uses Vitest ≥5.", versions).length, 1);
// What another product requires is not our minimum.
equal(versionDrift("Storybook 11 requires Vite ≥6.4.0", versions), []);

// The README and CONTEXT.md lead to the page of the versions, so they have none that can get old.
const table =
  "| Package | Minimum | Tested |\n| --- | --- | --- |\n| Vitest | ≥5.0.5 | 5.1.2 |\n| Vite | ≥8.0 | 8.4.2 |\n| Python | ≥3.13 | 3.14.1 |";
for (const text of [
  "This needs Vitest ≥5.",
  "**Vitest** ≥5",
  "| Vitest | ≥5.0.5 |",
  "Vitest 5 (`>=5.0.4`)",
  "Vitest `5.0.5`",
  "Vite 7",
  "Vitest v5.0.5",
  "Vitest 5 (`5.0.5`)",
  "| **Vitest** | 5.0.5 |",
  "`prisma@^6.1.0`",
]) {
  equal(repeatedVersions(text, table).length, 1, text);
}
equal(
  repeatedVersions(
    "Vite 8, Vitest 5, and Some Agent (v2.1.277). `stack-blueprint#v4.13.0`. Up to 4.8.2, MIT. Crates below 1.0.\n" +
      "Vite, Vitest, and Python. 30 scenarios, and Lighthouse ≥90.\n| Python | 4 |",
    table,
  ),
  [],
);

// An address of a release leads to a page that the next one has, in every form that GitHub accepts.
const site = "github.com/barrosohub/stack-blueprint";
const why = { version: "4.13.0", page: "rationale/why-go.md" };
for (const [text, ...expected] of [
  [
    `See [why](https://${site}/blob/v4.13.0/rationale/why-go.md#when).`,
    { ...why, anchor: "when" },
  ],
  [`https://${site}/tree/v4.13.0/rationale/why-go.md.`, why],
  [`https://${site}/raw/refs/tags/v4.13.0/rationale/why-go.md`, why],
  [`https://${site}/blame/v4.13.0/rationale/why-go.md`, why],
  [
    "https://raw.githubusercontent.com/barrosohub/stack-blueprint/v4.13.0/rationale/why-go.md",
    why,
  ],
  [`<https://${site}/blob/v4.13.0/rationale/why-go.md>`, why],
  [`<td>https://${site}/blob/v4.13.0/rationale/why-go.md</td>`, why],
  [`|https://${site}/blob/v4.13.0/rationale/why-go.md?plain=1|`, why],
  [`https://${site}/blob/v4.13.0/rationale/why-<name>.md`],
  [`https://${site}/blob/main/rationale/why-go.md`],
  ["github:barrosohub/stack-blueprint#v4.13.0 check"],
]) {
  const pages = releasePages(text).map(({ anchor, ...rest }) =>
    anchor ? { ...rest, anchor } : rest,
  );
  equal(pages, expected, text);
}

// The words that a shell gives to the checker, from each form that a page can have.
const tool = "npx --yes github:barrosohub/stack-blueprint#v4.13.0";
for (const [page, ...found] of [
  [`${tool} check --project .`, ["check", "--project", "."]],
  [`${tool} check \\\n  --format json`, ["check", "--format", "json"]],
  [
    `(cd "$d" && ${tool} check --project "a b") # why`,
    ["check", "--project", "a b"],
  ],
  [
    `${tool} check --format 'json' > report.json`,
    ["check", "--format", "json"],
  ],
  [`${tool} check --project . || true`, ["check", "--project", "."]],
  [`${tool} check --project . && pnpm build`, ["check", "--project", "."]],
  [`| \`${tool} check --format json\` | why |`, ["check", "--format", "json"]],
  [`${tool} check --project <project>`, ["check", "--project", "<project>"]],
  [
    `${tool} package <npm|go> <name>...`,
    ["package", "<npm|go>", "<name>", "..."],
  ],
  [`npm exec -- github:barrosohub/stack-blueprint Check`, ["Check"]],
  [`pnpm exec stack-blueprint check   # Compare`, ["check"]],
  ["The checker of stack-blueprint reads files."],
])
  equal(
    commandsIn(page).map(({ name, args }) => [name, ...args]),
    found,
    page,
  );
const inRelease = (page, part) => page === "README.md" && part !== "new";
for (const [address, missing] of [
  ["v4.13.0/README.md", []],
  ["v4.13.0/README.md#old", []],
  ["v4.13.0/README.md#new", ["README.md#new"]],
  ["v4.13.0/guides/new.md", ["guides/new.md"]],
  ["v4.12.0/guides/new.md", []],
])
  equal(
    missingAddresses(
      `See https://github.com/barrosohub/stack-blueprint/blob/${address}`,
      "4.13.0",
      inRelease,
    ),
    missing,
    address,
  );

// The command of an agent is safe as it is, because the agent can lose a `cd` of an earlier call, or forget a sentence.
const start = `(d=$(mktemp -d) && echo '{}' > "\${d:?}/package.json" && cd "$d" && `;
const npx =
  "npx --workspaces=false --yes github:barrosohub/stack-blueprint#v4.13.0";
const check = `${npx} check --project "<absolute path>" --format json`;
for (const text of [
  start + check,
  `   ${start}${npx} package npm <name>`,
  `${start}npx --workspaces=false --yes \\\n  github:barrosohub/stack-blueprint#v4.13.0 check --project "<absolute path>"`,
  "The checker of the Stack Blueprint reads files.",
])
  equal(startProblems(text), [], text);
for (const text of [
  check,
  `${npx} package npm <name>`,
  `Start it outside of the repository, in an empty folder.\n${check}`,
  `cd "$(mktemp -d)"\n${check}`,
  `cd "$(mktemp -d)" && ${check}`,
  `Run \`${start}${check}\` first.`,
  `pnpm dlx github:barrosohub/stack-blueprint#v4.13.0 check --project "<absolute path>"`,
  `${start}${npx} check --project .`,
  `${start}${npx} check --format json --project=.`,
  `${start}${npx} check`,
  `${start}${check} --run`,
  // Inside of a workspace, this one obeys the project.
  start + check.replace(" --workspaces=false", ""),
  // Without a temporary folder, this one writes in the project.
  `cd "$(mktemp -d)" && echo '{}' > package.json && ${check}`,
])
  equal(startProblems(text).length, 1, text);

// A page that forbids a library says for which projects. These sentences were on the pages, and made an agent ask for a migration.
const banned = [
  { name: "redux", packages: ["redux"] },
  { name: "mobx", packages: ["mobx"] },
  { name: "formik", packages: ["formik"] },
  { name: "next.js", packages: ["next"] },
  { name: "moment", packages: ["moment"] },
  { name: "css-in-js (any)" },
  { name: "deep relative imports" },
];
const inRules = (...lines) => `# Page\n\n## Rules\n\n${lines.join("\n")}\n`;
for (const line of [
  "- NEVER use Formik — React Hook Form is the standard",
  "- NO Redux, NO MobX — Zustand is the standard",
  "- Tailwind is the ONLY styling solution — no CSS-in-JS, ever",
  "- date-fns is the standard — no Moment.js, no Luxon",
  "Do not scaffold with Create React App, Next.js, or webpack.",
  "- **Never** use Formik",
  "Do not use `redux`.",
  "Redux is forbidden.",
  "- No Redux.",
  "- no Moment.js",
  "Avoid Formik, because nobody maintains it.",
  "Redux is not allowed.",
  "Do not\nuse Redux.",
  "Create a new folder in the project. NEVER use Redux.",
])
  equal(bansWithoutScope(inRules(line), banned).length, 1, line);
for (const text of [
  inRules("- NEVER use Formik in a new project"),
  inRules(
    "- NO Redux — Zustand is the standard",
    "- **In a project that exists,** a library that works can stay.",
  ),
  inRules("- NEVER use Formik", "", "### Exceptions").replace(
    "## Rules",
    "## Rules for a new React app\n\nThese are for a new project.",
  ),
  inRules("- Redux keeps the state in one object", "- NEVER store a secret"),
  inRules("```ts", "// NEVER use Formik", "```"),
  inRules("- At this moment, do not use a cache"),
  inRules("- NEVER use Formik, in any project"),
  inRules("- NEVER use Redux in a new\nproject"),
  inRules("- Do not use Next.js 16.5.1: 16.5.2 corrects it"),
])
  equal(bansWithoutScope(text, banned), [], text);

// A gap leaves the list when the language gets its template.
const gaps = `## Not covered yet\n\n| Need | What to do today |\n| --- | --- |\n| Login | Ask |\n| Background jobs | Ask |\n\n## Hosting\n\n| Agent | x |\n`;
equal(filledGaps(gaps, "go", ["go-api", "rust-jobs", "go-postgres"]), []);
equal(filledGaps(gaps, "go", ["go-jobs"]), [
  '"background jobs" is not a gap: it has the template go-jobs',
]);
equal(filledGaps(gaps, "python", ["python-login"]).length, 1);
equal(filledGaps("# Rust\n", "rust", ["rust-jobs"]), []);
equal(filledGaps("# Go\n", "go", []).length, 1);
equal(filledGaps(gaps, "go", ["go-auth", "go-queue"]).length, 2);
equal(filledGaps(gaps.replace("Login", "Rapid tests"), "go", ["go-api"]), []);

// A test that makes its own Git repository does not write in the one of the person, also when a hook runs the test. This reads the
// calls that start with `init`. A test that builds the project of a page is safe through template-project.mjs, and another way needs a
// case below. This file has the command only inside of a text.
const scripts = readdirSync(resolve(root, "scripts"), { recursive: true });
const sourceOf = (name) =>
  readFileSync(resolve(root, "scripts", name), "utf8").replace(
    /^\s*\/\/.*$/gm,
    "",
  );
const makesRepository =
  /(?:\bgit\(|"git",\s*\[)\s*(?:"-C",[^,]+,\s*)?"init"|["`]git init\b/;
equal(
  scripts
    .filter(
      (name) => /\.mjs$/.test(name) && name !== "test-repository-rules.mjs",
    )
    .filter((name) => makesRepository.test(sourceOf(name)))
    .filter(
      (name) => !/^import "[./\w]*\/use-own-git\.mjs";$/m.test(sourceOf(name)),
    ),
  [],
);
const folder = mkdtempSync(join(tmpdir(), "blueprint-git-"));
try {
  const module = (name) => `import "${new URL(name, import.meta.url)}";`;
  const init = `
    const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
    git("init", "--quiet");`;
  const commit = `
    git("commit", "--quiet", "--allow-empty", "--message", "x");
    git("tag", "--message", "x", "v1");
    console.log(git("config", "user.name"), git("config", "user.email"));`;
  // A hook that refuses each commit.
  const hooks = join(folder, "hooks");
  mkdirSync(hooks);
  writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n", {
    mode: 0o755,
  });
  // On the computer of a person who signs with a key that is not here.
  const signs = [
    ["user.email", "person@localhost"],
    ["commit.gpgSign", "true"],
    ["tag.gpgSign", "true"],
    ["gpg.program", "false"],
  ];
  for (const [name, start, settings, isProtected] of [
    [
      "alone",
      module("lib/use-own-git.mjs"),
      [...signs, ["core.hooksPath", hooks]],
      true,
    ],
    ["project", module("template-project.mjs"), signs, true],
    // Without a module, Git writes in the folder of the person, so the two above prove something.
    ["unprotected", "", [], false],
  ]) {
    const [person, own] = ["person", "own"].map((one) =>
      join(folder, `${name}-${one}`),
    );
    for (const path of [person, own]) mkdirSync(path);
    const written = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `${start} import { execFileSync } from "node:child_process"; ${init} ${isProtected ? commit : ""}`,
      ],
      {
        cwd: own,
        encoding: "utf8",
        env: {
          ...process.env,
          ...Object.fromEntries(
            settings.flatMap(([key, value], at) => [
              [`GIT_CONFIG_KEY_${at}`, key],
              [`GIT_CONFIG_VALUE_${at}`, value],
            ]),
          ),
          GIT_CONFIG_COUNT: String(settings.length),
          // As in a hook of `git -c user.name="A person" push`.
          GIT_CONFIG_PARAMETERS: "'user.name'='A person'",
          GIT_DIR: person,
          GIT_INDEX_FILE: join(person, "index"),
        },
      },
    );
    equal(readdirSync(person).length === 0, isProtected, name);
    equal(existsSync(join(own, ".git")), isProtected, name);
    equal(written.trim(), isProtected ? "A person person@localhost" : "", name);
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}

// The real scripts stop, say what to do, and write nothing. "unknown" is no language, so a new language does not change this test.
await withRepositoryCopy(({ copy, run }) => {
  const index = () => readFileSync(copy("llms.txt"), "utf8");
  const generate = () => run("generate-agent-entrypoints.mjs", "--write");
  writeFileSync(copy("llms.txt"), "old");
  cpSync(copy("stack/dates.md"), copy("stack/unknown.md"));
  const unknown = generate();
  equal(unknown.status, 1, unknown.stderr);
  match(unknown.stderr, /stack\/unknown\.md: say for which projects it is/);
  equal(index(), "old");
  // The same page with a language in its name has a place.
  renameSync(copy("stack/unknown.md"), copy("stack/go-dates.md"));
  equal(generate().stderr, "");
  match(index(), /### Go\n\n[^#]*\(stack\/go-dates\.md\)/);

  // A text with a bar or a line break would break its row, and a reader would see another version in the column.
  const source = readFileSync(copy("stack.yaml"), "utf8");
  for (const role of ['"HTTP | framework"', '"HTTP\\nframework"']) {
    writeFileSync(
      copy("stack.yaml"),
      source.replace(/(?<=  axum:\n +role: ).*/, role),
    );
    const { status, stderr } = generate();
    equal(status, 1, stderr);
    match(stderr, /^- .*HTTP.*: a cell of a table/m);
    equal(/^\s+at /m.test(stderr), false, stderr);
  }
  writeFileSync(copy("stack.yaml"), source);
  // The title of a decision can have a bar, which its row writes as "\\|".
  const adr = copy("docs/adr/0041-frontend-profile-scope.md");
  const decision = readFileSync(adr, "utf8");
  writeFileSync(adr, decision.replaceAll("Who Uses", "Workers | Who Uses"));
  equal(generate().stderr, "");
  match(readFileSync(copy("DECISIONS.md"), "utf8"), /Workers \\\| Who Uses/);
  writeFileSync(adr, decision);

  // A folder, and a link to one, together with what was already wrong.
  mkdirSync(copy("stack/web"));
  renameSync(copy("stack/go-dates.md"), copy("stack/web/dates.md"));
  symlinkSync(copy("guides"), copy("templates/linked"));
  writeFileSync(
    copy("package.json"),
    JSON.stringify({
      ...JSON.parse(readFileSync(copy("package.json"))),
      version: "0.0.1",
    }),
  );
  const folders = [
    /^- stack\/web: this is a folder or a link/m,
    /^- templates\/linked: this is a folder or a link/m,
  ];
  const before = index();
  for (const [{ status, stderr }, expected] of [
    [run("check-blueprint.mjs"), [/^- Version drift: /m, ...folders]],
    // The generator alone said that all was well, without the page.
    [run("generate-agent-entrypoints.mjs", "--check"), folders],
    [generate(), folders],
  ]) {
    equal(status, 1, stderr);
    for (const message of expected) match(stderr, message);
    equal(/^\s+at /m.test(stderr), false, stderr);
  }
  equal(index(), before);
});

// A Worker with no page reads the frontend guide too. So only these are for every project, and a package for React says so.
const rows = readFileSync(resolve(root, "agents/frontend.md"), "utf8")
  .split("\n")
  .filter((line) => /^\| .*\|$/.test(line))
  .map((line) => line.split("|").map((cell) => cell.trim()))
  .filter((cells) => cells.length === 7);
equal(
  rows
    .filter((cells) => /^(?:Always|Every)/.test(cells[4]))
    .map(([, name]) => name),
  ["TypeScript", "Vitest", "pnpm", "Oxlint", "Prettier"],
);
equal(
  rows
    .filter(
      ([, , , , when, install]) =>
        /\b(?:react|vite)\b/.test(install) &&
        !/React|UI|Icons|Styling|components|page|app/.test(when),
    )
    .map(([, name]) => name),
  [],
);

await withRepositoryCopy(({ copy, run }) => {
  // The check reads the values of stack.yaml, and not how somebody wrote them. A page with another version of a package that only has a
  // place inside of another entry is refused, and nothing else.
  const change = (path, from, to) =>
    writeFileSync(
      copy(path),
      readFileSync(copy(path), "utf8").replace(from, to),
    );
  change("stack.yaml", /^(blueprint_version|updated): "(.*)"$/gm, "$1: '$2'");
  change("stack/forms.md", /$/, "\n`pnpm add @hookform/resolvers@99.0.0`\n");
  equal(
    run("check-blueprint.mjs")
      .stderr.split("\n")
      .filter((line) => line.startsWith("- "))
      .map((line) => line.replace(/\(.*/, "")),
    ["- stack/forms.md: @hookform/resolvers@99.0.0 disagrees with stack.yaml "],
  );
});

console.log("Repository rules OK.");
