// For which projects each page of stack/ and templates/ is. llms.txt shows them in this order.
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

/** The folders with pages. */
export const pageFolders = [
  "stack",
  "targets",
  "guides",
  "backlog",
  "rationale",
  "templates",
];

/** What is in a folder of pages and is not a file. The index and the checks read only files, so a page in there would disappear. */
export const notFiles = (root) =>
  pageFolders.flatMap((folder) =>
    readdirSync(resolve(root, folder), { withFileTypes: true })
      .filter((entry) => !entry.isFile())
      .map(
        ({ name }) =>
          `${folder}/${name}: this is a folder or a link. Put each page as a file in the folder above`,
      ),
  );

/** The name of a page says its language: `rust.md`, `rust-api.md`. A new language needs one line here. */
export const languages = { rust: "Rust", go: "Go", python: "Python" };

/** The pages without a language in their name. A new one needs a line, because no page is for the web only because nobody said it. */
export const kinds = {
  "React and TypeScript": [
    "stack/STACK.md",
    "stack/advanced-capabilities.md",
    "stack/api-boundaries.md",
    "stack/architecture.md",
    "stack/auth.md",
    "stack/build-and-test.md",
    "stack/content.md",
    "stack/core.md",
    "stack/data-access.md",
    "stack/dates.md",
    "stack/design-system.md",
    "stack/forms.md",
    "stack/graphics-3d.md",
    "stack/i18n.md",
    "stack/icons.md",
    "stack/state-and-data.md",
    "stack/styling.md",
    "stack/tooling.md",
    "stack/ui.md",
    "templates/DESIGN.example.md",
    "templates/animation.md",
    "templates/api-client.md",
    "templates/cloudflare-queues.md",
    "templates/cn-utility.md",
    "templates/env-contract.md",
    "templates/eslint.config.md",
    "templates/github-actions-ci.md",
    "templates/husky-setup.md",
    "templates/loading-skeleton.md",
    "templates/oxlint.config.md",
    "templates/playwright.config.md",
    "templates/postgres-jobs.md",
    "templates/project-structure.md",
    "templates/tailwind.config.md",
    "templates/three-scene.md",
    "templates/tsconfig.json.md",
    "templates/typescript-agent.md",
    "templates/vite.config.md",
    "templates/vitest.config.md",
    "templates/wrangler.jsonc.md",
    "templates/zod-form-example.md",
  ],
  "Every stack": [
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
  ],
};

const languageOf = (path, names) =>
  Object.entries(names).find(([start]) =>
    new RegExp(`/${start}(?:-[^/]*)?\\.md$`).test(path),
  )?.[1];

const placesOf = (path, lists, names) =>
  [
    languageOf(path, names),
    ...Object.keys(lists).filter((kind) => lists[kind].includes(path)),
  ].filter(Boolean);

/** The pages that have no place in the index, or two, and the lines of the lists without a page. */
export function kindProblems(pages, lists = kinds, names = languages) {
  const listed = Object.values(lists).flat();
  return [
    ...pages.flatMap((path) => {
      const places = placesOf(path, lists, names);
      if (places.length === 1) return [];
      return places.length === 0
        ? [
            `${path}: say for which projects it is. Start its name with a language, such as rust-, or add a line in scripts/lib/page-kinds.mjs`,
          ]
        : [`${path}: it has more than one place: ${places.join(", ")}`];
    }),
    ...listed
      .filter((path) => !pages.includes(path))
      .map(
        (path) =>
          `${path}: this page has no place in the index any more. Take its line out of scripts/lib/page-kinds.mjs`,
      ),
  ];
}

/** The pages of each kind: the first list, the languages, and the other lists. */
export function pagesByKind(pages, lists = kinds, names = languages) {
  const [first, ...others] = Object.keys(lists);
  return Object.fromEntries(
    [first, ...Object.values(names), ...others].map((kind) => [
      kind,
      pages.filter((path) => placesOf(path, lists, names).includes(kind)),
    ]),
  );
}
