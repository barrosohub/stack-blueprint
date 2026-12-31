// Turns the documented templates into the files of a throwaway project.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { useOwnGit } from "./lib/own-git.mjs";

// A page runs `git init`, and the packages of a project can change its repository, as Husky does. Its own hook must work.
useOwnGit({ keepsHooks: true });

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const stack = YAML.parse(
  readFileSync(resolve(root, "stack.yaml"), "utf8"),
);

export function template(name) {
  return readFileSync(resolve(root, "templates", `${name}.md`), "utf8");
}

/** The first block of a page that starts with this text. With "## ", the first one after this heading. */
export function blockOf(path, start) {
  const text = readFileSync(resolve(root, path), "utf8");
  const isHeading = start.startsWith("## ");
  const place = isHeading ? (text.split(`\n${start}\n`)[1] ?? "") : text;
  for (const [, code] of place.matchAll(/```\w+\n([\s\S]*?)```/g)) {
    if (isHeading || code.trimStart().startsWith(start)) return code;
  }
  throw new Error(`${path}: no code block for ${start}`);
}

export const block = (name, start) => blockOf(`templates/${name}.md`, start);

export const SETUP_PAGE = "guides/new-project-setup.md";

// What a person copies from each page that the setup page links: the file, and how its block starts.
const COPIES = {
  "templates/tsconfig.json.md": {
    "tsconfig.json": "## `tsconfig.json`",
    "tsconfig.app.json": "## `tsconfig.app.json`",
    "tsconfig.node.json": "## `tsconfig.node.json`",
  },
  "templates/oxlint.config.md": { "oxlint.config.ts": "import {" },
  "templates/vite.config.md": { "vite.config.ts": "import" },
  "templates/vitest.config.md": {
    "vitest.config.ts": "import react",
    "src/test/setup.ts": "// src/test/setup.ts",
  },
  "templates/env-contract.md": {
    "src/config/env.ts": "// src/config/env.ts",
    ".env.example": "# .env.example",
  },
  "templates/playwright.config.md": {
    "playwright.config.ts": "// playwright.config.ts",
    "e2e/accessibility.spec.ts": "// e2e/accessibility.spec.ts",
    "e2e/phone.spec.ts": "// e2e/phone.spec.ts",
  },
  "templates/github-actions-ci.md": {
    ".github/workflows/ci.yml": "# .github/workflows/ci.yml",
  },
  "templates/github-actions-ci.md#required-package-scripts": {
    "package.json": "{",
  },
  "guides/agent-consumption.md#apply-to-a-repository": {
    "blueprint.config.json": "{",
  },
};

// The templates that a new project does not copy, and why.
const NOT_COPIED = {
  "templates/husky-setup.md":
    "the page has the files, and links it for a monorepo",
  "templates/dependabot.yml.md": "it works only on GitHub",
  "templates/performance-budgets.md": "a person chooses the numbers",
};

/** Copies the files of a linked page. A link that only explains something copies nothing. */
export function copyLinked(link, directory) {
  if (link.startsWith("templates/") && !COPIES[link] && !NOT_COPIED[link])
    throw new Error(`${link}: say in COPIES what a person copies from it`);
  for (const [path, start] of Object.entries(COPIES[link] ?? {})) {
    const code = blockOf(link.split("#")[0], start);
    if (path === "package.json") mergeJson(directory, path, JSON.parse(code));
    else writeFile(directory, path, code);
  }
}

function merge(target, source) {
  for (const [key, value] of Object.entries(source)) {
    const isObject =
      value !== null && typeof value === "object" && !Array.isArray(value);
    target[key] = isObject ? merge(target[key] ?? {}, value) : value;
  }
  return target;
}

export function mergeJson(directory, path, source) {
  const current = JSON.parse(readFileSync(resolve(directory, path), "utf8"));
  const content = JSON.stringify(merge(current, source), null, 2);
  writeFile(directory, path, `${content}\n`);
}

export function writeFile(directory, path, content) {
  const target = resolve(directory, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

// The lowest documented version of each package, for reproducible runs.
export function documentedPackages(names) {
  return Object.assign(
    {},
    ...names.map((name) => packagesIn(`templates/${name}.md`, template(name))),
  );
}

function packagesIn(path, text) {
  const packages = {};
  for (const [, line] of text.matchAll(/^pnpm add (.+)$/gm)) {
    for (const raw of line.split(/\s+/)) {
      const spec = raw.replaceAll('"', "");
      if (spec.startsWith("-")) continue;
      const at = spec.indexOf("@", 1);
      if (at === -1) throw new Error(`${path}: ${spec} has no version`);
      packages[spec.slice(0, at)] = spec.slice(at + 1).replace(/[\^~]/, "");
    }
  }
  return packages;
}

// For a template where every "### `path`" heading is followed by the whole file. A page can have
// more files for another case, under a deeper heading.
export function writeDocumentedFiles(
  name,
  directory,
  { skip = [], heading = "###" } = {},
) {
  let count = 0;
  for (const part of template(name)
    .split(new RegExp(`^${heading} \``, "m"))
    .slice(1)) {
    const path = part.slice(0, part.indexOf("`"));
    if (skip.some((prefix) => path.startsWith(prefix))) continue;
    // A block that contains ``` has a longer fence.
    const code = part.match(/^(`{3,})\w+\n([\s\S]*?)^\1$/m)?.[2];
    if (!code) throw new Error(`templates/${name}.md: no block for ${path}`);
    writeFile(directory, path, code);
    count += 1;
  }
  if (count === 0) throw new Error(`templates/${name}.md: no files`);
}

// For a template that changes files of another one. Every "### Change `path`" heading
// is followed by a diff block, whose parts are separated by "@@" lines. A page can have
// more changes for another case, under a deeper heading.
export function applyDocumentedChanges(name, directory, heading = "###") {
  const changes = template(name)
    .split(new RegExp(`^${heading} Change \``, "m"))
    .slice(1);
  if (changes.length === 0) throw new Error(`templates/${name}.md: no changes`);
  for (const change of changes) {
    const path = change.slice(0, change.indexOf("`"));
    const diff = change.match(/^```diff\n([\s\S]*?)^```$/m)?.[1];
    if (!diff) throw new Error(`templates/${name}.md: no diff for ${path}`);
    let content = readFileSync(resolve(directory, path), "utf8");
    for (const part of diff.split(/^@@\n/m)) {
      const lines = part.trimEnd().split("\n");
      const side = (sign) =>
        lines
          .filter((line) => line === "" || line[0] === " " || line[0] === sign)
          .map((line) => `${line.slice(1)}\n`)
          .join("");
      const before = side("-");
      if (content.split(before).length !== 2) {
        throw new Error(
          `templates/${name}.md: ${path} must contain this once:\n${before}`,
        );
      }
      content = content.replace(before, () => side("+"));
    }
    writeFile(directory, path, content);
  }
}

// The files that a page writes or changes under one kind of heading.
export function documentedPaths(name, heading = "###") {
  const headings = new RegExp(`^${heading} (?:Change )?\`([^\`]+)\``, "gm");
  return [...template(name).matchAll(headings)].map(([, path]) => path);
}

// The project of the setup page, written without its commands, with the pages that read data. `manifest` replaces
// fields of package.json. `pnpm test:templates` follows the same page command by command.
export function writeFrontend(project, manifest = {}) {
  const write = (path, content) => writeFile(project, path, content);
  const setup = readFileSync(resolve(root, SETUP_PAGE), "utf8");
  const { scripts } = JSON.parse(block("github-actions-ci", "{"));
  write(
    "package.json",
    JSON.stringify({
      private: true,
      type: "module",
      packageManager: `pnpm@${stack.tooling.pnpm.current}`,
      ...manifest,
      scripts: { ...scripts, ...manifest.scripts },
      dependencies: {
        react: stack.core.react.current,
        "react-dom": stack.core.react.current,
      },
      devDependencies: {
        "@types/react": "19.3.4",
        "@types/react-dom": "19.3.0",
        "@vitejs/plugin-react": stack.build.vite.plugin_react_current,
        vite: stack.build.vite.current,
        // Step 11 and the ones after step 13 are only for some projects.
        ...packagesIn(
          SETUP_PAGE,
          setup.replace(
            /^## Step 11[^]*?(?=^## Step 12)|^## Step 14[^]*/gm,
            "",
          ),
        ),
        ...documentedPackages(["loading-skeleton"]),
        // This checkout, packed like the release that the page pins.
        "stack-blueprint": `file:${root}`,
        ...manifest.devDependencies,
      },
    }),
  );
  // What Vite creates.
  write(
    "index.html",
    '<!doctype html><html lang="en"><head><title>Fixture</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n',
  );

  for (const page of [
    "tsconfig.json",
    "oxlint.config",
    "vite.config",
    "vitest.config",
    "env-contract",
    "playwright.config",
  ]) {
    copyLinked(`templates/${page}.md`, project);
  }
  for (const path of [
    "src/main.tsx",
    "src/app/App.tsx",
    "src/app/App.test.tsx",
  ])
    write(path, blockOf(SETUP_PAGE, `// ${path}`));
  write("src/app/app.css", blockOf(SETUP_PAGE, "/* src/app/app.css */"));
  write("src/shared/utils/cn.ts", blockOf(SETUP_PAGE, "import { clsx"));
  writeDataPages(project);
}

/** The typed fetch boundary, the client of TanStack Query, the change of the person, and a list with every state. */
export function writeDataPages(project) {
  for (const [name, path] of [
    ["api-client", "src/shared/api/request.ts"],
    ["loading-skeleton", "src/shared/components/ui/skeleton.tsx"],
    ["loading-skeleton", "src/features/users/components/UserList.tsx"],
    ["loading-skeleton", "src/features/users/components/UserList.test.tsx"],
  ]) {
    writeFile(project, path, block(name, `// ${path}`));
  }
  for (const path of [
    "src/shared/api/query-client.ts",
    "src/shared/api/session.ts",
  ])
    writeFile(project, path, blockOf("stack/state-and-data.md", `// ${path}`));
}

/** The provider of the language, with a second language that goes from right to left. */
export function writeLocales(project) {
  const page = "stack/i18n.md";
  const provider = "src/app/LocaleProvider.tsx";
  writeFile(project, provider, blockOf(page, `// ${provider}`));
  const english = blockOf(page, "{\n");
  writeFile(project, "src/i18n/en.json", english);
  writeFile(project, "src/i18n/ar.json", english.replace("Hello", "مرحبا"));
}
