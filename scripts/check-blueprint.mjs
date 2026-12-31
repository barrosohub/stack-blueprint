import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { decisionProblems, readDecisions } from "./lib/decision-records.mjs";
import { anchors, links, parse } from "./lib/markdown.mjs";
import { nameProblem, oldAddresses, titleProblem } from "./lib/page-names.mjs";
import { siblingProblems } from "./lib/sibling-rules.mjs";
import { statusProblems } from "./lib/status-words.mjs";
import { bansWithoutScope, filledGaps } from "./lib/page-claims.mjs";
import { releasePages, startProblems } from "./lib/release-addresses.mjs";
import {
  documentedVersions,
  repeatedVersions,
  versionDrift,
} from "./lib/version-drift.mjs";
import { recommendedPackages } from "./lib/watching.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];

function stopWithFailures() {
  console.error("Blueprint integrity check failed:\n");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

function read(path) {
  return readFileSync(resolve(root, path), "utf8");
}

function requireText(path, expected, label = expected) {
  const content = read(path);
  if (!content.includes(expected)) {
    failures.push(`${path}: missing ${label}`);
  }
}

const stackYaml = read("stack.yaml");
const version = stackYaml.match(/^blueprint_version: "([^"]+)"$/m)?.[1];
const updated = stackYaml.match(/^updated: "([^"]+)"$/m)?.[1];
const packageVersion = JSON.parse(read("package.json")).version;
const contractVersion = JSON.parse(
  read("agent-contract.json"),
).blueprint_version;

if (!version || !updated) {
  failures.push("stack.yaml: blueprint_version or updated is missing");
}

if (version !== packageVersion || version !== contractVersion) {
  failures.push(
    "Version drift: stack.yaml, package.json, and agent-contract.json must match",
  );
}

const versionSurfaces = [
  ["README.md", `version-${version}-2563EB`],
  ["backlog/ROADMAP.md", `## Current: v${version} (${updated})`],
];

for (const [path, expected] of versionSurfaces) {
  requireText(path, expected, `version marker ${expected}`);
}

// The protection of `main` asks for `ci-ok` only, so it must wait for every other job.
const { jobs } = YAML.parse(read(".github/workflows/blueprint-integrity.yml"));
for (const job of Object.keys(jobs)) {
  if (job !== "ci-ok" && !jobs["ci-ok"].needs.includes(job)) {
    failures.push(`blueprint-integrity.yml: ci-ok does not wait for ${job}`);
  }
}

const agentFiles = [
  "AGENTS.md",
  "agents/frontend.md",
  "agents/rust.md",
  "agents/go.md",
  "agents/python.md",
  "agents/any-stack.md",
  "llms.txt",
  "llms-full.txt",
];

for (const guide of ["frontend", "rust", "go", "python", "any-stack"]) {
  requireText(
    "AGENTS.md",
    `(agents/${guide}.md)`,
    `pointer to the ${guide} guide`,
  );
}

// AGENTS.md is the only root entry point. By default, Claude Code reads it only when
// no CLAUDE.md exists, so a new CLAUDE.md would hide it.
for (const removed of [
  "CLAUDE.md",
  ".claude/CLAUDE.md",
  ".cursorrules",
  ".github/copilot-instructions.md",
  ".cursor/rules/stack-blueprint.mdc",
]) {
  if (existsSync(resolve(root, removed))) {
    failures.push(`${removed}: removed legacy entry point must not return`);
  }
}

const requiredFiles = [
  "stack/advanced-capabilities.md",
  "rationale/why-advanced-capabilities.md",
  "stack/design-system.md",
  "rationale/why-design-md.md",
  "templates/DESIGN.example.md",
  "templates/wrangler.jsonc.md",
  "stack/reliability.md",
  "stack/security.md",
  "stack/api-boundaries.md",
  "rationale/why-production-reliability.md",
  "targets/browser.md",
  "targets/cloudflare-platform-capabilities.md",
  "templates/github-actions-ci.md",
  "templates/playwright.config.md",
  "templates/env-contract.md",
  "templates/api-client.md",
  "templates/performance-budgets.md",
  "templates/dependabot.yml.md",
  "agent-contract.json",
  "blueprint.config.example.json",
  "schemas/stack.schema.json",
  "schemas/profile.schema.json",
  "schemas/agent-contract.schema.json",
  "schemas/consumer-config.schema.json",
  "profiles/core.json",
  "profiles/frontend.json",
  "profiles/browser-app.json",
  "profiles/networked-app.json",
  "profiles/production-service.json",
  "profiles/component-platform.json",
  "profiles/design-system.json",
  "profiles/cloudflare-worker-app.json",
  "profiles/electron-app.json",
  "profiles/tauri-app.json",
  "profiles/pwa.json",
  "profiles/rust.json",
  "profiles/rust-api.json",
  "profiles/go.json",
  "profiles/go-api.json",
  "profiles/python.json",
  "profiles/python-api.json",
  "rationale/why-cloudflare-turnstile.md",
  "rationale/why-cloudflare-hyperdrive.md",
  "skills/apply-stack-blueprint/SKILL.md",
  "guides/agent-consumption.md",
  "evals/scenarios.json",
  "scripts/validate-machine-contracts.mjs",
  "scripts/generate-agent-entrypoints.mjs",
  "scripts/check-project-conformance.mjs",
  "scripts/run-agent-evals.mjs",
  "scripts/lib/cargo.mjs",
  "scripts/lib/glob.mjs",
  "scripts/lib/profile-graph.mjs",
  "scripts/lib/backend-contract.mjs",
  "scripts/lib/go.mjs",
  "scripts/lib/python.mjs",
  "scripts/lib/python-commands.mjs",
  "scripts/lib/version-drift.mjs",
  "scripts/lib/version-tables.mjs",
  "scripts/test-conformance.mjs",
  "scripts/test-machine-contracts.mjs",
  "scripts/test-templates.mjs",
  "scripts/test-rust-templates.mjs",
  "scripts/test-go-templates.mjs",
  "scripts/test-python-templates.mjs",
  "scripts/test-security-template.mjs",
  "guides/security-review.md",
  "templates/threat-model.md",
  "templates/security-review-ci.md",
  "docs/adr/0010-security-review.md",
  "stack/rust.md",
  "targets/cloudflare-containers.md",
  "templates/rust-api.md",
  "templates/rust-postgres.md",
  "scripts/test-eslint-preset.mjs",
  "eslint/index.js",
  "skills/apply-stack-blueprint/references/frontend.md",
  "skills/apply-stack-blueprint/references/rust.md",
  "skills/apply-stack-blueprint/references/go.md",
  "skills/apply-stack-blueprint/references/python.md",
  ".github/workflows/blueprint-integrity.yml",
  ".github/dependabot.yml",
  "docs/research/2026-12-stack-refresh.md",
  "docs/adr/0002-frontend-stack-3-modernization.md",
  "docs/adr/0003-cloudflare-2026-ecosystem-expansion.md",
  "docs/adr/0004-vite-first-native-speed-tooling.md",
  "docs/adr/0005-cloudflare-first-deployment-and-entrypoint-streamlining.md",
  "docs/adr/0006-stack-blueprint-rename-and-neutral-core.md",
  "docs/adr/0007-generated-guides-and-rule-levels.md",
  "docs/adr/0008-eslint-preset-and-installable-skill.md",
  "docs/adr/0009-rust-stack.md",
  "docs/adr/0010-security-review.md",
  "docs/adr/0011-agents-md-only.md",
  "docs/adr/0012-python-stack-foundation.md",
  "docs/adr/0013-react-and-rust-in-one-repository.md",
  "docs/adr/0014-email-providers.md",
  "stack/email.md",
  "docs/adr/0015-secret-scanning.md",
  "docs/adr/0016-oxlint-default-linter.md",
  "oxlint/index.js",
  "oxlint/plugin.js",
  "templates/oxlint.config.md",
  "docs/adr/0017-lowest-total-cost.md",
  "docs/adr/0018-choose-a-stack.md",
  "docs/adr/0019-scan-agent-skills-and-code.md",
  "docs/adr/0020-queues-and-background-jobs.md",
  "docs/adr/0021-post-quantum-key-exchange.md",
  "docs/adr/0022-choose-a-database.md",
  "docs/adr/0023-vector-search.md",
  "MANIFESTO.md",
  "docs/adr/0024-manifesto.md",
  "docs/adr/0025-own-server-for-rust.md",
  "docs/adr/0026-contribution-levels.md",
  "docs/adr/0027-five-vector-databases.md",
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/SECURITY.md",
  "targets/own-server.md",
  "docs/adr/0028-go-second-backend-language.md",
  "docs/adr/0030-watched-technologies.md",
  "docs/adr/0031-agent-records.md",
  "stack/agent-records.md",
  "templates/rust-agent-records.md",
  "templates/rust-sqlite-agent-records.md",
  "docs/adr/0033-ai-agents.md",
  "docs/research/2026-12-agent-frameworks.md",
  "stack/agents.md",
  "templates/rust-agent.md",
  "templates/typescript-agent.md",
  "templates/python-agent.md",
  "scripts/check-watching.mjs",
  "scripts/lib/watching.mjs",
  "stack/go.md",
  "docs/adr/0032-python-stack.md",
  "stack/python.md",
  "templates/python-api.md",
  "templates/python-postgres.md",
  "templates/go-api.md",
  "templates/go-postgres.md",
  "rationale/why-go.md",
  "stack/databases.md",
  "stack/vector-search.md",
  "templates/rust-sqlite.md",
  "templates/rust-sqlite-jobs.md",
  "templates/rust-sqlite-vector-search.md",
  "templates/rust-vector-search.md",
  "templates/rust-qdrant.md",
  "stack/messaging.md",
  "templates/cloudflare-queues.md",
  "templates/postgres-jobs.md",
  "templates/rust-jobs.md",
  "templates/rust-mcp.md",
  "scripts/test-queue-templates.mjs",
  "guides/cost.md",
  "rationale/why-rust.md",
  "templates/react-rust.md",
  "docs/research/2026-12-vite-ecosystem-and-2027-horizon.md",
];

for (const path of requiredFiles) {
  if (!existsSync(resolve(root, path))) {
    failures.push(`${path}: required file is missing`);
  }
}

const exampleConfig = JSON.parse(read("blueprint.config.example.json"));
if (exampleConfig.blueprint_version !== version) {
  failures.push(
    `blueprint.config.example.json: blueprint_version (${exampleConfig.blueprint_version}) must match ${version}`,
  );
}
for (const waiver of exampleConfig.waivers ?? []) {
  if (updated && waiver.expires < updated) {
    failures.push(
      `blueprint.config.example.json: waiver ${waiver.id} expires (${waiver.expires}) before stack updated date (${updated})`,
    );
  }
}

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.name === ".git" || entry.name === "node_modules") return [];
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const frontmatterDirs = [
  "stack",
  "targets",
  "guides",
  "backlog",
  "rationale",
  "templates",
];
// The index has only the files of these folders, and the rest of this file reads only files. So a folder, or a link to one, stops here.
const notFiles = frontmatterDirs.flatMap((dir) =>
  readdirSync(resolve(root, dir), { withFileTypes: true })
    .filter((entry) => !entry.isFile())
    .map(({ name }) => `${dir}/${name}`),
);
if (notFiles.length > 0) {
  failures.push(
    ...notFiles.map(
      (path) =>
        `${path}: this is not a file, so no index has its pages. Put each page in the folder above`,
    ),
  );
  stopWithFailures();
}
for (const dir of frontmatterDirs) {
  for (const name of readdirSync(resolve(root, dir)).sort()) {
    if (!name.endsWith(".md")) continue;
    const relPath = `${dir}/${name}`;
    if (relPath === "templates/DESIGN.example.md") continue;
    const content = read(relPath);
    const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!frontmatter) {
      failures.push(`${relPath}: missing YAML frontmatter`);
      continue;
    }
    const block = frontmatter[1];
    for (const key of ["title:", "updated:", "tier:"]) {
      if (!new RegExp(`^${key}`, "m").test(block)) {
        failures.push(`${relPath}: frontmatter missing ${key}`);
      }
    }
  }
}

for (const dir of [...frontmatterDirs, "docs/adr", "docs/research"]) {
  for (const name of readdirSync(resolve(root, dir)).sort()) {
    if (!name.endsWith(".md")) continue;
    const path = `${dir}/${name}`;
    const title = titleProblem(read(path));
    if (title) failures.push(`${path}: ${title}`);
    // A record keeps the name of its day, and decisionProblems reads it.
    if (dir.startsWith("docs/") || oldAddresses.includes(path)) continue;
    const problem = nameProblem(path);
    if (problem) failures.push(problem);
  }
}

for (const path of oldAddresses) {
  if (!existsSync(resolve(root, path))) {
    failures.push(
      `${path}: releases lead here, so the page stays until the next major version`,
    );
  }
}

failures.push(
  ...siblingProblems(JSON.parse(read("agent-contract.json")).rules),
  ...statusProblems(YAML.parse(stackYaml)),
  ...decisionProblems(readDecisions(root)),
);

// A test skips the deeper headings of a page unless it names them, so code there could have no test.
const templateTests = readdirSync(resolve(root, "scripts"))
  .filter((name) => name.startsWith("test-") && name.endsWith(".mjs"))
  .map((name) => read(`scripts/${name}`).replace(/^\s*\/\/.*$/gm, ""))
  .join("\n");
for (const file of readdirSync(resolve(root, "templates"))) {
  if (/^#{5,} (?:Change )?`/m.test(read(`templates/${file}`))) {
    failures.push(`templates/${file}: no test reads code under "#####"`);
  }
  for (const [heading, use] of [
    [/^#### `/m, "writeDocumentedFiles"],
    [/^#### Change `/m, "applyDocumentedChanges"],
  ]) {
    const name = file.replace(/\.md$/, "");
    const test = new RegExp(`${use}\\(\\s*"${name}",[^;]*"####"`);
    if (heading.test(read(`templates/${file}`)) && !test.test(templateTests)) {
      failures.push(`templates/${file}: no test uses the "####" headings`);
    }
  }
}

const staleScanFiles = [
  ...agentFiles,
  ...[
    "stack",
    "targets",
    "templates",
    "guides",
    "rationale",
    "backlog",
  ].flatMap((dir) =>
    readdirSync(resolve(root, dir))
      .filter((name) => name.endsWith(".md"))
      .map((name) => `${dir}/${name}`)
      .filter((relPath) => relPath !== "guides/migration-paths.md"),
  ),
];

// Mentions introduced by "formerly" are intentional.
const formerName =
  /(?<!formerly `?(?:apply-)?)frontend[- ](?:stack[- ])?blueprint/i;

const stalePatterns = [
  { label: "former blueprint name", regex: formerName },
  { label: "Electron >=33", regex: /Electron\s*(?:≥|>=)\s*33\b/i },
  { label: "Electron >=43", regex: /Electron\s*(?:≥|>=)\s*43\b/i },
  { label: "5.60.60 typo", regex: /\b5\.60\.60\b/ },
  { label: "CLOUDFLARE PAGES priority", regex: /CLOUDFLARE PAGES \(priority/ },
  { label: "Temporal Stage 3", regex: /\bStage 3\b/ },
  { label: "automatic Zustand replacement", regex: /will replace Zustand/i },
  { label: "bare JSX.Element", regex: /(?<!React\.)\bJSX\.Element\b/ },
  {
    label: "deprecated @vitejs/plugin-react-oxc install",
    regex: /(?:pnpm add|npm install|install:)[^\n]*@vitejs\/plugin-react-oxc/,
  },
  {
    label: "tsc --noEmit script (checks nothing with project references)",
    regex: /"typecheck":\s*"tsc --noEmit"/,
  },
  {
    label: "unsupported @better-auth/cli",
    regex: /@better-auth\/cli/,
  },
  {
    label: "deprecated @opentelemetry/sdk-trace-web install",
    regex: /(?:pnpm add|install:)[^\n]*@opentelemetry\/sdk-trace-web/,
  },
  {
    label: "legacy @tanstack/router-devtools",
    regex: /@tanstack\/router-devtools/,
  },
  {
    label: "esbuild minifier on Vite 8",
    regex: /minify:\s*["']esbuild["']/,
  },
];

const versions = documentedVersions(YAML.parse(stackYaml));

for (const [path, content] of [
  // `pnpm test:readme` compares this block with the report of the checker, so it cannot get old.
  ["README.md", read("README.md").replace(/^```text\n[^]*?^```$/gm, "")],
  ["CONTEXT.md", read("CONTEXT.md")],
]) {
  for (const repeated of repeatedVersions(
    content,
    read("guides/package-versions.md"),
  )) {
    failures.push(`${path}: ${repeated}`);
  }
}

for (const relPath of staleScanFiles) {
  const content = read(relPath);
  // Rationale and backlog pages record what was true on their date.
  if (!/^(?:rationale|backlog)\//.test(relPath)) {
    for (const drift of versionDrift(content, versions)) {
      failures.push(`${relPath}: ${drift}`);
    }
  }
  for (const { label, regex } of stalePatterns) {
    if (regex.test(content)) {
      failures.push(`${relPath}: stale reference (${label})`);
    }
  }
  if (relPath.startsWith("templates/")) {
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
      if (
        /\bnpm install\b/.test(line) &&
        !/\bnpm install (?:--global|-g) \S+@\d/.test(line)
      ) {
        failures.push(
          `${relPath}: legacy npm install command (${line.trim()})`,
        );
      }
    }
  }
}

for (const path of [
  "README.md",
  "CONTEXT.md",
  "package.json",
  "stack.yaml",
  "agent-contract.json",
  ".claude/skills/blueprint-maintenance/SKILL.md",
  ...readdirSync(resolve(root, "schemas")).map((name) => `schemas/${name}`),
]) {
  if (formerName.test(read(path))) {
    failures.push(`${path}: stale reference (former blueprint name)`);
  }
}

// Install commands pin a release tag; it must be the release they are part of.
const releaseTag =
  /barrosohub\/stack-blueprint(?:#|\/(?:(?:blob|tree|raw|blame)\/)?(?:refs\/tags\/)?)v(\d+\.\d+\.\d+)/g;
const withoutTag =
  /(?:github:|skills add '?)barrosohub\/stack-blueprint(?!#)|barrosohub\/stack-blueprint\/main\/agents\//;
// An agent follows the addresses of its guide, so they lead to the same release.
const agentGuide = /^(?:agents|skills\/apply-stack-blueprint)\//;
const toMain = /barrosohub\/stack-blueprint\/(?:blob|tree)\/main\/(?!NOTICE)/;
const keepsOldText = /^(?:CHANGELOG\.md|docs\/|evals\/results\/)/;

// The security skill runs with the agent's permissions, so documents name one commit.
const { source: reviewSkill, commit: reviewCommit } =
  YAML.parse(stackYaml).security.review_skill;
for (const path of [
  "guides/security-review.md",
  "templates/security-review-ci.md",
]) {
  const commits = read(path)
    .split("\n")
    .filter((line) => line.includes(reviewSkill) || /^\s+ref: /.test(line))
    .flatMap((line) => line.match(/\b[0-9a-f]{40}\b/g) ?? []);
  if (commits.length === 0 || commits.some((sha) => sha !== reviewCommit)) {
    failures.push(`${path}: must pin ${reviewSkill} to ${reviewCommit}`);
  }
}

// A page that forbids a library says for which projects, and a gap leaves the list when it has a template.
const templates = readdirSync(resolve(root, "templates")).map((name) =>
  name.replace(/\.md$/, ""),
);
for (const path of [
  "README.md",
  "CONTEXT.md",
  ...["stack", "guides", "targets", "templates", "rationale"].flatMap(
    (folder) =>
      readdirSync(resolve(root, folder))
        .filter((name) => name.endsWith(".md"))
        .map((name) => `${folder}/${name}`),
  ),
]) {
  for (const part of bansWithoutScope(
    read(path),
    YAML.parse(stackYaml).banned,
  )) {
    failures.push(`${path}: say for which projects this is: "${part}"`);
  }
  const language = path.match(/^stack\/(go|python|rust)\.md$/)?.[1];
  if (!language) continue;
  for (const gap of filledGaps(read(path), language, templates))
    failures.push(`${path}: ${gap}`);
}

// What stack.yaml only watches must not come back as a recommendation somewhere else.
const { watching, ...recommended } = YAML.parse(stackYaml);
const pagesIn = (...directories) =>
  directories.flatMap((dir) =>
    readdirSync(resolve(root, dir)).map((name) => [
      `${dir}/${name}`,
      read(`${dir}/${name}`),
    ]),
  );
failures.push(
  ...recommendedPackages(
    watching,
    [
      ["stack.yaml", YAML.stringify(recommended)],
      ["agent-contract.json", read("agent-contract.json")],
      ...pagesIn("profiles", "templates"),
    ],
    [
      ["stack.yaml", stackYaml],
      ...pagesIn("stack", "targets", "guides", "rationale", "backlog"),
    ],
  ),
);

const checkedExtensions = new Set([".md", ".mdc"]);
const anchorsOf = new Map();

function hasAnchor(file, anchor) {
  if (!anchorsOf.has(file)) {
    anchorsOf.set(file, anchors(parse(readFileSync(file, "utf8"))));
  }
  return anchorsOf.get(file).has(anchor);
}

for (const [id, { use_instead: target }] of Object.entries(watching.tools)) {
  const [path, anchor] = target.split("#");
  if (
    !existsSync(resolve(root, path)) ||
    (anchor && !hasAnchor(resolve(root, path), anchor))
  ) {
    failures.push(`stack.yaml: watching.tools.${id} points to ${target}`);
  }
}

for (const absolutePath of walk(root)) {
  const metadata = lstatSync(absolutePath);
  if (
    metadata.isSymbolicLink() ||
    !metadata.isFile() ||
    !checkedExtensions.has(extname(absolutePath))
  ) {
    continue;
  }

  const source = readFileSync(absolutePath, "utf8");
  for (const [reference, tag] of source.matchAll(releaseTag)) {
    if (tag !== version)
      failures.push(
        `${absolutePath.slice(root.length + 1)}: ${reference} must pin v${version}`,
      );
  }
  const path = absolutePath.slice(root.length + 1);
  // The next release has the files of today, so its addresses must lead to one of them.
  for (const { page, anchor } of releasePages(source)) {
    const file = resolve(root, page);
    if (keepsOldText.test(path)) continue;
    if (
      !existsSync(file) ||
      (anchor && file.endsWith(".md") && !hasAnchor(file, anchor))
    )
      failures.push(
        `${path}: the next release has no ${page}${anchor ? `#${anchor}` : ""}`,
      );
  }
  if (agentGuide.test(path)) {
    for (const problem of startProblems(source))
      failures.push(`${path}: ${problem}`);
  }
  if (
    (withoutTag.test(source) && !keepsOldText.test(path)) ||
    (agentGuide.test(path) && toMain.test(source))
  ) {
    failures.push(
      `${path}: an address of barrosohub/stack-blueprint needs v${version}`,
    );
  }
  for (const target of links(parse(source))) {
    if (/^(?:https?:|mailto:)/i.test(target)) continue;

    let address = target;
    try {
      address = decodeURIComponent(target);
    } catch {
      // A "%" that is not a code: look for the name as it is.
    }
    const [filePart, anchor] = address.split("#");
    const resolved = filePart
      ? resolve(dirname(absolutePath), filePart.split("?", 1)[0])
      : absolutePath;
    if (
      !existsSync(resolved) ||
      (anchor && resolved.endsWith(".md") && !hasAnchor(resolved, anchor))
    ) {
      failures.push(`${path}: broken link ${target}`);
    }
    if (oldAddresses.includes(resolved.slice(root.length + 1))) {
      failures.push(`${path}: ${target} is an old address. Link the new page`);
    }
  }
}

if (failures.length > 0) stopWithFailures();

console.log(
  `Blueprint integrity OK: v${version}, ${agentFiles.length} agent files, internal links valid.`,
);
