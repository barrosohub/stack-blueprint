// Renders every agent-facing file from stack.yaml, agent-contract.json, and
// profiles/. Nothing in the generated files is written by hand.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { SAFE_START } from "./lib/release-addresses.mjs";
import { decisionRows, readDecisions } from "./lib/decision-records.mjs";
import { titleInHeader } from "./lib/markdown.mjs";
import { oldAddresses } from "./lib/page-names.mjs";
import { withVersionTables } from "./lib/version-tables.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2];

if (!new Set(["--write", "--check"]).has(mode)) {
  console.error(
    "Usage: node scripts/generate-agent-entrypoints.mjs --write|--check",
  );
  process.exit(2);
}

// A wrong value would go to every file, and each copy would agree with the others. So nothing is written before the sources are right.
const sources = spawnSync(
  process.execPath,
  [resolve(root, "scripts/validate-machine-contracts.mjs")],
  { encoding: "utf8" },
);
if (sources.status !== 0) {
  console.error(sources.stderr);
  process.exit(1);
}

const read = (path) => readFileSync(resolve(root, path), "utf8");
const stack = YAML.parse(read("stack.yaml"));
const contract = JSON.parse(read("agent-contract.json"));

if (stack.blueprint_version !== contract.blueprint_version) {
  throw new Error("stack.yaml and agent-contract.json versions differ");
}

const repository = "https://github.com/barrosohub/stack-blueprint";
const notice =
  "Generated from stack.yaml, agent-contract.json, and profiles/. Do not edit; run pnpm generate:agents.";
// Each copy needs its license, because people take one file without the repository.
const license = `Copyright 2026 Barroso Filho. License: Apache-2.0, ${repository}/blob/main/NOTICE`;
const bullets = (items) => items.map(({ rule }) => `- ${rule}`).join("\n");

function at(path) {
  const value = path.split(".").reduce((node, key) => node?.[key], stack);
  if (value === undefined) throw new Error(`stack.yaml: ${path} is missing`);
  return value;
}

// Technology, stack.yaml path, and when it applies. Versions come from the path.
const frontendTechnologies = [
  ["TypeScript", "core.typescript", "Always"],
  ["React", "core.react", "Always"],
  ["Vite", "build.vite", "Always"],
  ["Vitest", "test.vitest", "Always"],
  ["pnpm", "tooling.pnpm", "Always"],
  ["Oxlint", "quality.oxlint", "Always"],
  ["Prettier", "quality.prettier", "Always"],
  ["TanStack Router", "core.routing.tanstack_router", "Routing, default"],
  ["React Router", "core.routing.react_router", "Routing, or SSR"],
  ["Playwright", "test.playwright", "Deployed UI"],
  ["axe for Playwright", "test.accessibility.axe_playwright", "Deployed UI"],
  ["TanStack Query", "state.tanstack_query", "Server state"],
  ["Zod", "forms.zod", "Forms and external data"],
  ["MSW", "test.network_mocking.msw", "Tests against APIs"],
  ["Zustand", "state.zustand", "Shared client state"],
  ["React Hook Form", "forms.react_hook_form", "Forms"],
  ["Base UI", "ui.base_ui", "UI primitives, default"],
  ["Tailwind CSS", "styling.tailwind", "Styling"],
  ["Motion", "styling.motion", "Drag, gestures, and springs"],
  ["date-fns", "dates.date_fns", "Dates"],
  ["Lucide", "icons.lucide", "Icons, default"],
  ["react-intl", "i18n.formatjs", "Translation"],
  ["Lexical", "content.lexical", "Rich text"],
  ["Prisma", "data_access.prisma", "Relational data on a server or edge"],
  ["Better Auth", "auth.better_auth", "Login"],
  ["Sentry", "observability.sentry", "Production errors"],
  ["Storybook", "test.component_platform.storybook", "Shared components"],
  ["Electron", "targets.electron", "Desktop app"],
  ["vite-plugin-pwa", "targets.pwa", "Installable or offline app"],
];

// The toolchain, and then every library and tool of a backend language.
const backendTechnologies = (title, language, groups) => [
  [title, `${language}.toolchain`, "Always"],
  ...groups.flatMap((group) =>
    Object.entries(stack[language][group]).map(([name, { role, status }]) => [
      name,
      `${language}.${group}.${name}`,
      status === "default" ? role : `${role} (${status})`,
    ]),
  ),
];

// What differs between the guides besides rules, versions, and profiles.
const guides = {
  frontend: {
    title: "Stack Blueprint: Frontend Guide",
    technologies: frontendTechnologies,
    bans: stack.banned.filter(
      ({ crates, modules, pypi }) => !crates && !modules && !pypi,
    ),
    details: `Details and examples for each layer: ${repository}/tree/main/stack`,
    run: `Only in a project that the person trusts, add \`--run\` to also execute its typecheck, lint, unit test, and build
scripts, because that runs its code. Without it, the score only shows that files, versions, and scripts exist.`,
  },
  rust: {
    title: "Stack Blueprint: Rust Guide",
    technologies: backendTechnologies("Rust", "rust", ["crates", "tools"]),
    bans: stack.banned.filter(({ crates }) => crates),
    details: `Add a crate with \`cargo add\` and a tool with \`cargo install\`. Crates marked
"alternative" or "optional" replace a default; do not add them next to it.

- Reasons and examples: ${repository}/blob/main/stack/rust.md
- A complete API to start from: ${repository}/blob/main/templates/rust-api.md
- Hosting and its limits: ${repository}/blob/main/targets/own-server.md`,
    run: `The checker needs Node.js, but not Rust. Only in a project that the person trusts, add \`--run\` to also execute formatting,
clippy, the tests, and cargo-deny, because that runs its code. Without it, the score only shows that files, versions,
and commands exist.`,
  },
  go: {
    title: "Stack Blueprint: Go Guide",
    technologies: backendTechnologies("Go", "go", ["modules", "tools"]),
    bans: stack.banned.filter(({ modules }) => modules),
    details: `Add a module with \`go get\`, and govulncheck with \`go get -tool\`. golangci-lint and
sqlc are release binaries.

- Reasons and examples: ${repository}/blob/main/stack/go.md
- A complete API to start from: ${repository}/blob/main/templates/go-api.md
- When to choose Go: ${repository}/blob/main/rationale/why-go.md`,
    run: `The checker needs Node.js, but not Go. Only in a project that the person trusts, add \`--run\` to also execute golangci-lint, the
tests, and govulncheck, because that runs its code. Without it, the score only shows that files, versions, and
commands exist.`,
  },
  python: {
    title: "Stack Blueprint: Python Guide",
    technologies: backendTechnologies("Python", "python", [
      "packages",
      "tools",
    ]),
    bans: stack.banned.filter(({ pypi }) => pypi),
    details: `Add a package with \`uv add\`, and a tool with \`uv add --dev\`. uv is a release binary.
Packages marked "alternative" replace FastAPI; do not add them next to it.

- When to choose Python, reasons, and examples: ${repository}/blob/main/stack/python.md
- A complete API to start from: ${repository}/blob/main/templates/python-api.md`,
    run: `The checker needs Node.js, but not Python. Only in a project that the person trusts, add \`--run\` to also execute Ruff, ty, the
tests, and pip-audit with uv, because that runs its code. Without it, the score only shows that files, versions, and
commands exist.`,
  },
};

function table(headers, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const widths = headers.map((header, column) =>
    Math.max(3, header.length, ...rows.map((row) => row[column].length)),
  );
  const pad = (cells) => cells.map((cell, i) => cell.padEnd(widths[i]));
  return [
    line(pad(headers)),
    line(widths.map((width) => "-".repeat(width))),
    ...rows.map((row) => line(pad(row))),
  ].join("\n");
}

const profiles = readdirSync(resolve(root, "profiles"))
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => JSON.parse(read(`profiles/${name}`)));

const profileById = new Map(profiles.map((profile) => [profile.id, profile]));

function stacksOf(id) {
  const { activation, extends: parents } = profileById.get(id);
  return activation.mode === "stack" ? [id] : parents.flatMap(stacksOf);
}

// A guide lists its own profiles and the ones that belong to no stack.
function profilesFor(stackId) {
  return profiles.filter(({ id }) => {
    const stacks = stacksOf(id);
    return stacks.length === 0 || stacks.includes(stackId);
  });
}

function rulesFor(stackId, level) {
  return contract.rules.filter(
    (rule) => rule.stack === stackId && rule.level === level,
  );
}

const watched = Object.values(stack.watching.tools)
  .map(({ name }) => name)
  .join(", ");

// What an existing project can do with a banned technology that it already has.
function exceptions(bans) {
  const unsafe = bans.filter((ban) => ban.unsafe);
  const keep =
    'The owner of an existing project can keep one with a decision that names its packages as in the registry: `packages: ["next"]` for next.js. ';
  const reasons = unsafe.map(({ name, reason }) => `${name} (${reason})`);
  return `${unsafe.length < bans.length ? keep : ""}These have a known defect or no maintainer, so an existing project needs a waiver with a date, and a plan to leave them: ${reasons.join("; ")}.`;
}

function guide(stackId) {
  const { title, technologies, bans, details, run } = guides[stackId];
  return `# ${title}

> Rules for projects that use the Stack Blueprint \`${stack.blueprint_version}\` (${stack.updated}).
> The requests of the user come first, and so do the instructions of a project that the user trusts. When they
> conflict with this guide, follow them and say so.

## Before you change anything

${bullets(contract.foundations)}

## Required

A new project follows all of them. In an existing one, small or established, they apply too, and you add what is missing in small steps.
Only for structure, hosting, or a tool that does the same job, keep what works, and offer the owner a recorded decision. A scan for
vulnerabilities and a supported version are security, and not a choice of tool.

${bullets(rulesFor(stackId, "required"))}

## Defaults

Use these in a new project. In an existing project, keep a different choice that
works and suggest recording it as a decision, instead of migrating without being asked.

${bullets(rulesFor(stackId, "default"))}

## Never

${bullets(contract.prohibited)}
- Do not add a banned technology: ${bans.map(({ name }) => name).join(", ")}. ${exceptions(bans)}
- Only watched today: ${watched}. The reasons, and what to use instead: ${repository}/blob/main/stack.yaml

## Technologies

Install a row only when the project needs it. "Tested" is the version the blueprint
was verified with, not necessarily the newest one.

${table(
  ["Technology", "Range", "Tested", "When", "Install"],
  technologies.map(([name, path, when]) => {
    const { min, current, install } = at(path);
    return [
      name,
      min ? `\`${min}\`` : "any",
      String(current),
      when,
      install ? `\`${install}\`` : "",
    ];
  }),
)}

${details}

## Profiles

${bullets(contract.activation_rules)}

${table(
  ["Profile", "Use it when"],
  profilesFor(stackId).map(({ id, activation }) => [
    `\`${id}\``,
    activation.when,
  ]),
)}

## Check the project

Use this whole command in one call. It starts in a new temporary folder and changes no file of the project, because \`npx\` obeys the \`.npmrc\` of the
repository where it starts, and one line there can run a program. The new \`package.json\` keeps npm from looking in the folders above. When the computer cannot make the folder, nothing runs.

\`\`\`sh
${SAFE_START}--yes --allow-git=root github:barrosohub/stack-blueprint#v${stack.blueprint_version} check --project "<absolute path>")
\`\`\`

Without a report and without a message of the checker, \`npx\` failed, and the project has no result.

${run}
`;
}

// For a project that the blueprint does not cover. It names no version, profile, or score.
function anyStackGuide() {
  const only = (items, ids) =>
    ids.map((id) => items.find((one) => one.id === id));
  return `# Stack Blueprint: Any Stack

> Practices from the Stack Blueprint \`${stack.blueprint_version}\` (${stack.updated}) for a project in a language or
> framework that it does not cover. The requests of the user come first, and so do the instructions of
> a project that the user trusts.

## Say this first

- "The Stack Blueprint does not cover this technology yet." It covers React with TypeScript, Rust, Go, and Python. For
  anything else, such as C#, Ruby on Rails, PHP, Angular, or Vue, only this page applies.
- Select no profile, do not run the checker, and give no score. Do not say that the project follows or passes the blueprint.
- Do not propose another language or framework. When a part of the repository is in a covered one, use its guide for that part.
- Start with the two or three practices that lower the most risk in this project, and show where each one is missing after
  you read the code. In an empty repository, say which ones to start with. Do not apply the whole list.

## Before you change anything

${bullets(
  only(contract.foundations, [
    "foundation.inspect",
    "foundation.trust",
    "foundation.stage",
    "foundation.preflight",
    "foundation.security-review",
    "foundation.priorities",
    "foundation.cost",
  ]),
)}

## Practices

${bullets(rulesFor("any", "required"))}

## Never

${bullets(
  only(contract.prohibited, ["prohibited.secrets", "prohibited.unread-skill"]),
)}
`;
}

function titleOf(path) {
  try {
    return titleInHeader(read(path));
  } catch {
    throw new Error(`${path}: the header is not YAML. Put the title in quotes`);
  }
}

function titles(directory) {
  return readdirSync(resolve(root, directory))
    .filter(
      (name) =>
        name.endsWith(".md") && !oldAddresses.includes(`${directory}/${name}`),
    )
    .sort()
    .map((name) => {
      const path = `${directory}/${name}`;
      const title = titleOf(path) ?? read(path).match(/^# (.+)$/m)?.[1];
      return `- [${title}](${path})`;
    })
    .join("\n");
}

// The name of a file says its language, as in `rust-api.md`. These pages are for more than one stack, and the others are for React.
const everyStack = new Set([
  "stack/agent-records.md",
  "stack/agents.md",
  "stack/databases.md",
  "stack/email.md",
  "stack/managed-services.md",
  "stack/messaging.md",
  "stack/observability.md",
  "stack/reliability.md",
  "stack/security.md",
  "stack/vector-search.md",
  "templates/dependabot.yml.md",
  "templates/performance-budgets.md",
  "templates/react-rust.md",
  "templates/security-review-ci.md",
  "templates/threat-model.md",
]);
const languages = { rust: "Rust", go: "Go", python: "Python" };

function titlesByStack(directory) {
  const groups = Object.fromEntries(
    ["React and TypeScript", ...Object.values(languages), "Every stack"].map(
      (name) => [name, []],
    ),
  );
  const links = titles(directory).split("\n");
  for (const path of everyStack) {
    if (
      path.startsWith(`${directory}/`) &&
      !links.some((link) => link.endsWith(`(${path})`))
    ) {
      throw new Error(`llms.txt lists ${path}, which is missing`);
    }
  }
  for (const link of links) {
    const [, path, prefix] = link.match(/\(([^()]*\/(\w+)[^()]*)\)$/);
    const group = everyStack.has(path) ? "Every stack" : languages[prefix];
    groups[group ?? "React and TypeScript"].push(link);
  }
  return Object.entries(groups)
    .map(([name, group]) => `### ${name}\n\n${group.join("\n")}`)
    .join("\n\n");
}

// The guide of a release leads to the pages of that release. On main, they can already say something else.
const pinned = (text) =>
  text.replaceAll(
    new RegExp(`${repository}/(blob|tree)/main/`, "g"),
    `${repository}/$1/v${stack.blueprint_version}/`,
  );

const generated = [
  ...Object.keys(guides).map((id) => [id, pinned(guide(id))]),
  ["any-stack", pinned(anyStackGuide())],
];

/** Replaces what is between two marks of a page. The text around them is written by hand. */
function withPart(path, name, content) {
  const page = read(path);
  const parts = page.split(
    new RegExp(`(?<=<!-- ${name} -->\\n)[^]*(?=<!-- /${name} -->)`),
  );
  if (parts.length !== 2) throw new Error(`${path} lost its <!-- ${name} -->`);
  return `${parts[0]}\n${content}\n\n${parts[1]}`;
}

/** One row for each requirement that asks for a text in a file. */
function searchedTexts() {
  const codes = (items) => items.map((item) => `\`${item}\``).join(", ");
  const text = ({ content_any_of }) =>
    content_any_of ? codes(content_any_of) : "no text";
  return profiles.flatMap(({ requirements }) =>
    [requirements.files, requirements.evidence]
      .flatMap((items) => items ?? [])
      .filter((item) => item.content_any_of || item.other_places)
      .map((item) => {
        const { id, any_of, none_of, other_places: other } = item;
        return [
          `\`${id}\``,
          codes(any_of) + (none_of ? `, and not ${codes(none_of)}` : ""),
          text(item) +
            (other ? `. In ${codes(other.any_of)}, also ${text(other)}` : ""),
        ];
      }),
  );
}

const outputs = new Map([
  // The copy exists because an installed skill has only the files in its own folder.
  ...generated.flatMap(([id, text]) =>
    ["agents", "skills/apply-stack-blueprint/references"].map((directory) => [
      `${directory}/${id}.md`,
      `<!-- ${notice}\n     ${license} -->\n\n${text}`,
    ]),
  ),
  // Only the tables of this page are generated. The text around them is written by hand.
  [
    "guides/package-versions.md",
    withVersionTables(read("guides/package-versions.md"), stack, table),
  ],
  [
    "DECISIONS.md",
    withPart(
      "DECISIONS.md",
      "decisions",
      table(
        ["#", "Decision", "Date", "Record"],
        decisionRows(readDecisions(root)),
      ),
    ),
  ],
  [
    "guides/agent-consumption.md",
    withPart(
      "guides/agent-consumption.md",
      "texts",
      table(["Requirement", "Files", "One of these texts"], searchedTexts()),
    ),
  ],
  // An installed skill leaves the repository, so the license goes with it.
  ...["LICENSE", "NOTICE"].map((name) => [
    `skills/apply-stack-blueprint/${name}`,
    read(name),
  ]),
  [
    "llms-full.txt",
    `STACK BLUEPRINT v${stack.blueprint_version} (${stack.updated})
Repository: ${repository}
${license}
${notice}

${generated.map(([, text]) => text).join("\n")}`,
  ],
  [
    "llms.txt",
    `# Stack Blueprint

> Technology decisions, rules, and checks for coding agents. Version ${stack.blueprint_version}
> (${stack.updated}). It covers frontends in React, and backends and tools in Rust, Go, or Python. ${notice}
> ${license}

Using the blueprint in a project? Read only the guide for its stack first, then open the
page for the layer you are changing.

## Start here

- [Frontend guide](agents/frontend.md): rules, defaults, versions, and profiles
- [Rust guide](agents/rust.md): the same for Rust APIs, tools, and libraries
- [Go guide](agents/go.md): the same for Go, the second choice for a backend
- [Python guide](agents/python.md): the same for Python, for work that depends on its libraries
- [Any stack](agents/any-stack.md): practices for a project in a technology that the blueprint does not cover
- [stack.yaml](stack.yaml): versions and install commands, the source of truth
- [Apply the blueprint](skills/apply-stack-blueprint/SKILL.md): agent skill
- [Changing this repository](AGENTS.md): for maintainers only

## Stack

${titlesByStack("stack")}

## Deployment targets

${titles("targets")}

## Guides

${titles("guides")}

## Templates

${titlesByStack("templates")}

## Optional

${titles("rationale")}
${titles("backlog")}
`,
  ],
]);

const drift = [];
for (const [path, expected] of outputs) {
  const target = resolve(root, path);
  if (mode === "--write") {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, expected);
    continue;
  }
  let current = null;
  try {
    current = readFileSync(target, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (current !== expected) drift.push(path);
}

if (drift.length > 0) {
  console.error("Generated files are stale. Run pnpm generate:agents:");
  for (const path of drift) console.error(`- ${path}`);
  process.exit(1);
}

console.log(
  `${mode === "--write" ? "Generated" : "Verified"} ${outputs.size} agent files.`,
);
