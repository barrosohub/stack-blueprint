// The tables of guides/package-versions.md, from stack.yaml. A second copy written by hand once told people
// to accept versions of Wrangler with a published vulnerability, which the profile already refused.
import { testedOf } from "./manifest-packages.mjs";

// Name in the page, path in stack.yaml, and the keys when they are not `min`, `current`, and `install`.
// Only `current` is for a package that stack.yaml has inside another entry. It never takes the minimum of that entry.
const sections = {
  core: [
    ["TypeScript", "core.typescript"],
    ["React", "core.react"],
    ["TanStack Router", "core.routing.tanstack_router"],
    ["React Router", "core.routing.react_router"],
    ["Vite", "build.vite"],
    ["Vitest", "test.vitest"],
    ["Testing Library, for React components", "test.testing_library"],
    [
      "@testing-library/dom",
      "test.testing_library",
      { current: "dom_current" },
    ],
    [
      "@testing-library/jest-dom",
      "test.testing_library",
      { current: "jest_dom_current" },
    ],
  ],
  reliability: [
    ["Playwright", "test.playwright"],
    ["axe for Playwright", "test.accessibility.axe_playwright"],
    ["MSW", "test.network_mocking.msw"],
    ["web-vitals", "reliability.tooling.web_vitals"],
    ["Lighthouse CI", "reliability.tooling.lighthouse_ci"],
    ["Storybook", "test.component_platform.storybook"],
  ],
  contract: [["Orval", "api_boundaries.contract_generator"]],
  tooling: [
    ["pnpm", "tooling.pnpm", { install: "provision_without_corepack" }],
    [
      "Node.js",
      "tooling.runtime",
      { min: "default_requires", current: "default_line" },
    ],
    ["Bun, as an alternative runtime", "tooling.bun"],
  ],
  quality: [
    ["Oxlint", "quality.oxlint"],
    ["oxlint-tsgolint", "quality.oxlint", { current: "tsgolint_current" }],
    ["Prettier", "quality.prettier"],
    ["Husky", "quality.husky"],
    ["lint-staged", "quality.lint_staged"],
    ["ESLint, the alternative", "quality.eslint"],
    ["@eslint/js", "quality.eslint", { current: "eslint_js_current" }],
    [
      "typescript-eslint",
      "quality.eslint",
      { current: "typescript_eslint_current" },
    ],
    [
      "eslint-plugin-react-hooks",
      "quality.eslint",
      { current: "react_hooks_current" },
    ],
    [
      "eslint-plugin-react-refresh",
      "quality.eslint",
      { current: "react_refresh_current" },
    ],
  ],
  ui: [
    ["Base UI, the default", "ui.base_ui"],
    ["Radix", "ui.radix"],
    ["React Aria", "ui.react_aria"],
    ["shadcn/ui", "ui.shadcn_ui", { install: "init" }],
    ["Floating UI", "ui.floating_ui"],
    ["Embla Carousel", "ui.embla_carousel"],
    ["cmdk", "ui.cmdk"],
  ],
  styling: [
    ["Tailwind CSS", "styling.tailwind"],
    ["clsx", "styling.clsx"],
    ["tailwind-merge", "styling.tailwind_merge"],
    ["Motion", "styling.motion"],
  ],
  design: [["DESIGN.md", "design_system.design_md"]],
  data: [["Prisma ORM", "data_access.prisma"]],
  auth: [["Better Auth", "auth.better_auth"]],
  state: [
    ["Zustand", "state.zustand"],
    ["TanStack Query", "state.tanstack_query"],
    ["React Hook Form", "forms.react_hook_form"],
    ["Zod", "forms.zod"],
    [
      "@hookform/resolvers",
      "forms.react_hook_form",
      { current: "resolvers_current" },
    ],
    ["date-fns", "dates.date_fns"],
    ["@date-fns/tz", "dates.date_fns_tz"],
  ],
  content: [
    ["Lexical", "content.lexical"],
    ["ProseMirror", "content.prosemirror"],
    ["Shiki", "content.shiki"],
  ],
  i18n: [["Format.js with react-intl", "i18n.formatjs"]],
  observability: [
    ["Sentry", "observability.sentry"],
    ["OpenTelemetry", "observability.opentelemetry"],
    ["Statsig", "observability.statsig"],
  ],
  advanced: [
    ["Markdown", "advanced_capabilities.markdown.react_markdown"],
    ["Markdown of GitHub (GFM)", "advanced_capabilities.markdown.remark_gfm"],
    ["Sanitization", "advanced_capabilities.markdown.rehype_sanitize"],
    ["Data tables", "advanced_capabilities.data_table.tanstack_table"],
    ["Charts", "advanced_capabilities.charts.recharts"],
    ["Diagrams", "advanced_capabilities.diagrams.mermaid"],
    ["3D", "advanced_capabilities.graphics_3d.three"],
    ["Agent in TypeScript", "advanced_capabilities.agents.vercel_ai_sdk"],
    ["Code editor", "advanced_capabilities.code_editor.codemirror"],
    ["Terminal", "advanced_capabilities.terminal.xterm"],
    ["PTY host", "advanced_capabilities.terminal.node_pty"],
    ["Collaboration", "advanced_capabilities.collaboration.yjs"],
    ["PDF", "advanced_capabilities.pdf.pdfjs"],
  ],
  icons: [
    ["Lucide, the default", "icons.lucide"],
    ["Phosphor", "icons.phosphor"],
    ["Tabler", "icons.tabler"],
    ["Iconoir", "icons.iconoir"],
  ],
  targets: [
    [
      "Wrangler, for Cloudflare Workers",
      "targets.cloudflare_workers_static_assets",
      { min: "tooling_min", current: "tooling_current", install: "tooling" },
    ],
    [
      "Cloudflare plugin for Vite",
      "targets.cloudflare_workers_static_assets",
      {
        min: "vite_plugin_min",
        current: "vite_plugin_current",
        install: "vite_plugin_install",
      },
    ],
    [
      "Vercel CLI, only on request",
      "targets.vercel",
      { current: "tooling_current", install: "tooling" },
    ],
    ["Electron", "targets.electron"],
    [
      "Electron Forge",
      "targets.electron",
      { min: "forge_min", current: "forge_current", install: "tooling" },
    ],
    [
      "electron-updater, only with electron-builder",
      "targets.electron",
      {
        min: "updater_min",
        current: "updater_current",
        install: "updater_install",
      },
    ],
    ["Tauri", "targets.tauri"],
    ["vite-plugin-pwa", "targets.pwa"],
  ],
};

const block = /(<!-- versions:([a-z0-9]+) -->\n)[\s\S]*?(<!-- \/versions -->)/g;

/** Writes the tables into the page, between its marks. Refuses a page or a stack.yaml that lacks one of them. */
export function withVersionTables(page, stack, table) {
  const used = new Set();
  const rows = (id) =>
    sections[id].map(([name, path, keys = {}]) => {
      const node = path.split(".").reduce((value, key) => value?.[key], stack);
      if (!node) throw new Error(`stack.yaml: ${path} is missing`);
      // The row of a package inside another entry does not stand for that entry.
      const isInside = Object.keys(keys).join() === "current";
      const inside = isInside
        ? testedOf(path, node).find(({ key }) => key === keys.current)?.name
        : undefined;
      if (!isInside) used.add(node);
      else if (!inside)
        throw new Error(
          `stack.yaml: ${path}.${keys.current} has no package in its entry`,
        );
      const read = (key) => {
        const value = node[keys[key] ?? key];
        if (keys[key] && value === undefined) {
          throw new Error(`stack.yaml: ${path}.${keys[key]} is missing`);
        }
        return value;
      };
      const install = inside ?? read("install");
      const range = isInside ? undefined : read("min");
      if (range && !/^>=\d+\.\d+\.\d+( <\d+\.\d+\.\d+)?$/.test(range)) {
        throw new Error(
          `stack.yaml: ${path} needs a range as ">=1.2.3 <2.0.0", and not "${range}"`,
        );
      }
      const minimum = range?.match(/^>=(\d+\.\d+)(?:\.0)?(\S*)/);
      return [
        name,
        minimum ? `≥${minimum[1]}${minimum[2]}` : "any",
        String(read("current") ?? "not tested"),
        install ? `\`${install}\`` : "",
      ];
    });

  const found = [];
  const text = page.replaceAll(block, (_, start, id, end) => {
    if (!sections[id]) throw new Error(`Unknown table of versions: ${id}`);
    found.push(id);
    return `${start}\n${table(["Package", "Minimum", "Tested", "Install"], rows(id))}\n\n${end}`;
  });
  const lost = Object.keys(sections).filter(
    (id) => found.filter((one) => one === id).length !== 1,
  );
  if (lost.length > 0) {
    throw new Error(`The page needs each table once: ${lost.join(", ")}`);
  }

  // A new package of stack.yaml would stay out of the page without this.
  const { rust, go, python, watching, ...web } = stack;
  (function visit(node, path) {
    if (!node || typeof node !== "object") return;
    const known = used.has(node) || node.status === "under-evaluation";
    // The install command of CI is not a package.
    if (node.install && !known && path !== "quality.ci") {
      throw new Error(
        `${path} is in no table of scripts/lib/version-tables.mjs`,
      );
    }
    for (const [key, child] of Object.entries(node)) {
      visit(child, path ? `${path}.${key}` : key);
    }
  })(web, "");
  return text;
}
