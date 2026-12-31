// Runs every configuration that a page shows. Each one passes in the project that it is for. One with an exception fails without it, so no
// page teaches an exception that nobody needs. With `--released`, the checker is the one of the last release, which is what people run.
import { deepStrictEqual as equal, ok, throws } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  failuresOf,
  root,
  version,
  withChecker,
} from "./lib/example-project.mjs";
import { endingExamples } from "./lib/external-links.mjs";
import { anchors, parse } from "./lib/markdown.mjs";
import { commandsIn, missingAddresses } from "./lib/page-commands.mjs";
import { releasePages } from "./lib/release-addresses.mjs";

const read = (path) => readFileSync(resolve(root, path), "utf8");
// In any kind of block, so that an example in another form also needs a case.
const examplesIn = (path) =>
  (path.endsWith(".json")
    ? [read(path)]
    : [...read(path).matchAll(/^ *(`{3,}|~{3,}).*\n([^]*?)^ *\1$/gm)].map(
        ([, , code]) => code,
      )
  ).filter((code) =>
    /"?(?:profiles|decisions|waivers)"?: \[|"blueprint_version"|"(?:decided|expires)": "\d{4}|"id": "[a-z-]+\.[a-z-]+"/.test(
      code,
    ),
  );

// What the last release answers in another way: the name of a case, a whole command such as `check --project . --new-option`, or the page of
// an address with its part, such as `guides/new.md#part`. One name waits in every page. The page says it, with the version. The list is empty
// in the pull request of a release.
const NOT_IN_LAST_RELEASE = [];

/** The decision of an example, once for each requirement. Only the one about banned packages names them. */
const decisionsFor = (example, ids) =>
  ids.map((id) =>
    id === example.id ? example : { ...example, id, packages: undefined },
  );
const base = { blueprint_version: version, profiles: ["browser-app"] };
const withoutVitest = (project) =>
  project.manifest((manifest) => {
    delete manifest.devDependencies.vitest;
    manifest.scripts["test:unit"] = "node --test";
  });
const withRedux = (project) =>
  project.manifest(({ dependencies }) => {
    dependencies.redux = "5.0.1";
    dependencies["react-redux"] = "9.2.0";
  });
const withApi = (project) => {
  project.manifest(({ dependencies }) => {
    dependencies.zod = "4.6.6";
    dependencies["@tanstack/react-query"] = "5.60.0";
  });
  for (const path of [
    "src/shared/api/request.ts",
    "src/config/env.ts",
    "src/test/mocks/handlers.ts",
  ])
    project.write(path, "export {};\n");
};
const withNext = (project) => {
  project.manifest(({ dependencies, devDependencies, scripts }) => {
    dependencies.next = "16.5.2";
    delete devDependencies.vite;
    scripts.build = "next build";
  });
  project.remove("vite.config.ts");
  project.rename("vitest.config.ts", "vitest.config.mts");
};

// The table of the page about Next.js: what each row is about. The page says which package the decision must also name.
const NEXT = {
  "The unit tests do not use Vitest": {
    change(project) {
      withoutVitest(project);
      project.remove("vitest.config.mts");
    },
  },
  "They use Jest": {
    change: (project) =>
      project.manifest(({ devDependencies }) => {
        devDependencies.jest = "30.2.0";
      }),
  },
  "The project cannot use TypeScript 7 yet": {
    change: (project) =>
      project.manifest(({ devDependencies }) => {
        devDependencies.typescript = "6.0.2";
      }),
  },
};
const nextTable = read("guides/nextjs.md")
  .split(/^\| When .*\n\| -.*\n/m)[1]
  .split("\n\n")[0]
  .split("\n")
  .map((line) => line.split("|").map((cell) => cell.trim()))
  .map(([, when, decisions]) => [
    when,
    [...decisions.matchAll(/`([^`]+)`/g)].map(([, code]) => code),
  ]);
const nextRows = Object.fromEntries(
  nextTable.map(([when, codes]) => [
    when,
    codes.filter((code) => code.includes(".")),
  ]),
);
/** A name without a dot is a package, and `packages` is the field where it goes. */
const nextPackages = Object.fromEntries(
  nextTable.map(([when, codes]) => [
    when,
    codes.filter((code) => !code.includes(".") && code !== "packages"),
  ]),
);

// For each example of a page, in its order: the project that it is for, the whole configuration, and what fails without the exceptions.
const EXAMPLES = {
  "README.md": [{ config: (example) => example, needs: [] }],
  "guides/agent-consumption.md": [
    { config: (example) => example, needs: [] },
    {
      change: withoutVitest,
      config: (example) => ({ ...base, ...example }),
      needs: ["frontend.vitest"],
    },
    {
      change: withRedux,
      config: (example) => ({ ...base, decisions: [example] }),
      needs: ["core.no-banned-packages"],
    },
  ],
  "guides/nextjs.md": [
    {
      change: withNext,
      config: (example) => ({
        ...base,
        decisions: decisionsFor(example, nextRows.Always),
      }),
      needs: nextRows.Always.toSorted(),
    },
  ],
  "skills/apply-stack-blueprint/SKILL.md": [
    {
      change(project) {
        withoutVitest(project);
        withRedux(project);
        withApi(project);
      },
      config: (example) => ({ ...example, blueprint_version: version }),
      needs: ["core.no-banned-packages", "frontend.vitest", "networked.msw"],
    },
  ],
  "blueprint.config.example.json": [
    {
      change(project) {
        withApi(project);
        project.manifest(({ dependencies, scripts }) => {
          dependencies.msw = "3.0.10";
          scripts.ci = "pnpm typecheck && pnpm test:unit";
        });
        const text = "# Plan\n\nThe owner of this plan is the web team.\n";
        project.write("performance-budgets.json", "{}\n");
        project.write("RELEASE.md", text);
        project.write(
          ".github/workflows/ci.yml",
          "on: pull_request\njobs:\n  ci:\n    steps:\n      - run: pnpm run ci\n",
        );
        project.write(".git/HEAD", "ref: refs/heads/main\n");
      },
      config: (example) => example,
      needs: ["production.rollback-runbook"],
    },
  ],
};

// The examples of `evals/` are answers of an agent, and `pnpm eval:self-test` reads them.
const tracked = execFileSync(
  "git",
  ["-C", root, "ls-files", "*.md", "blueprint.config.example.json"],
  {
    encoding: "utf8",
  },
)
  .trim()
  .split("\n")
  .filter((path) => !/^(?:docs|evals)\/|^CHANGELOG\.md$/.test(path));
const pages = tracked.filter(
  (path) => !/^(?:agents|skills\/.*\/references)\//.test(path),
);
equal(
  Object.fromEntries(
    pages
      .map((path) => [path, examplesIn(path).length])
      .filter(([, count]) => count > 0),
  ),
  Object.fromEntries(
    Object.entries(EXAMPLES).map(([path, cases]) => [path, cases.length]),
  ),
  "each example of a configuration needs a case here",
);

equal(
  Object.keys(nextRows),
  ["Always", ...Object.keys(NEXT)],
  "each row of guides/nextjs.md",
);

/**
 * The exceptions of an example. One with a date in the past still shows the form, so the clock does not break a pull request. The weekly run
 * lists the examples that end soon, and a release does not leave with one that ended.
 */
const exceptionsOf = ({ decisions = [], waivers = [] }) => ({
  decisions,
  waivers: waivers.map((one) =>
    Date.parse(one.expires) < Date.now()
      ? { ...one, expires: "9999-12-31" }
      : one,
  ),
});

const isPublished = withChecker((proof) => {
  const { checker, newProject, released, source, folder } = proof;
  let count = 0;
  const waiting = released ? NOT_IN_LAST_RELEASE : [];
  const found = new Set();
  /** A case that waits must fail with the last release, or it hides one that works. */
  function run(name, proof) {
    if (!waiting.includes(name)) return proof();
    found.add(name);
    throws(proof, undefined, `${name} works in ${source}: take it out`);
    return null;
  }
  function prove(name, { change, complete, needs }) {
    const project = newProject();
    change?.(project);
    // All that the page shows goes to the checker, so a field that does not exist is refused.
    const { decisions: _, waivers: __, ...rest } = complete;
    const exceptions = exceptionsOf(complete);
    project.configure({ ...rest, ...exceptions });
    equal(failuresOf(checker, project), [], name);
    equal(
      Object.values(exceptions)
        .flat()
        .map(({ id }) => id)
        .sort(),
      needs,
      `${name}: an exception that nobody needs`,
    );
    project.configure(rest);
    equal(failuresOf(checker, project), needs, `${name}, without exceptions`);
    count += 1;
    return project;
  }

  for (const [path, cases] of Object.entries(EXAMPLES)) {
    const examples = examplesIn(path);
    for (const [index, { change, config, needs }] of cases.entries()) {
      const complete = config(JSON.parse(examples[index]));
      const name = `${path}, example ${index + 1}`;
      run(name, () => prove(name, { change, complete, needs }));
    }
  }

  const example = JSON.parse(examplesIn("guides/nextjs.md")[0]);
  for (const [when, { change }] of Object.entries(NEXT)) {
    const names = nextPackages[when];
    const ids = [...new Set([...nextRows.Always, ...nextRows[when]])];
    const packages = [...example.packages, ...names];
    const name = `Next.js: ${when}`;
    const project = run(name, () =>
      prove(name, {
        change(one) {
          withNext(one);
          change(one);
        },
        complete: {
          ...base,
          decisions: decisionsFor({ ...example, packages }, ids),
        },
        needs: ids.toSorted(),
      }),
    );
    if (names.length === 0 || !project) continue;
    project.configure({ ...base, decisions: decisionsFor(example, ids) });
    equal(failuresOf(checker, project), [example.id], `${when}, not named`);
  }

  // The proof itself refuses an exception that nobody needs, and one with a wrong name.
  for (const id of ["frontend.typescript", "frontend.vitst"]) {
    const complete = { ...base, decisions: decisionsFor(example, [id]) };
    throws(() => prove(id, { complete, needs: [] }), id);
  }

  // Every command of a page has a name that the checker knows. `check` runs whole, in a project that conforms. The place of the project is
  // ours, and `--run` would run its scripts. `package` would ask a registry, so only its words are read.
  const registries = checker(["package", "--help"], newProject())
    .stdout.match(/<([^>]+)>/)[1]
    .split("|");
  function runsWell(name, args) {
    if (name === "package") {
      const [registry, first] = args;
      ok(
        registry?.startsWith("<") || registries.includes(registry),
        `no registry ${registry}`,
      );
      ok(first, "no name of a package");
      return;
    }
    equal(name, "check", `the checker has no command ${name}`);
    const project = newProject();
    project.configure(base);
    const { status, stderr } = checker(
      [name, ...args.filter((arg) => arg !== "--run")],
      project,
    );
    equal(status, 0, stderr);
  }
  const commands = tracked.flatMap((path) =>
    commandsIn(read(path)).map(({ name, args }) => ({
      path,
      name,
      args: args.map((arg, index) =>
        args[index - 1] === "--project" ? "." : arg,
      ),
    })),
  );
  const wrong = [];
  const known = new Map();
  for (const { path, name, args } of commands) {
    const command = [name, ...args].join(" ");
    if (!known.has(command)) {
      try {
        run(command, () => runsWell(name, args));
        known.set(command, null);
      } catch (error) {
        known.set(command, error.message);
      }
    }
    if (known.get(command))
      wrong.push(`${path}: ${command}: ${known.get(command)}`);
  }
  // Every wrong one at once, so that a run in CI is enough.
  equal(wrong, [], "commands that a person cannot run");

  // `check-blueprint` compares the addresses with this checkout, which can have a part of a page that the release does not.
  const has = (page, anchor) => {
    const file = resolve(folder, page);
    return (
      existsSync(file) &&
      (!anchor ||
        !page.endsWith(".md") ||
        anchors(parse(readFileSync(file, "utf8"))).has(anchor))
    );
  };
  let addresses = 0;
  if (released) {
    // The files of the release, and not the ones of this checkout, which has every page that it leads to.
    ok(folder !== root, "the release is this checkout");
    const missing = tracked.flatMap((path) => {
      addresses += releasePages(read(path)).filter(
        ({ version: tag }) => tag === version,
      ).length;
      return missingAddresses(read(path), version, has).map((place) => ({
        path,
        place,
      }));
    });
    for (const { place } of missing)
      if (waiting.includes(place)) found.add(place);
    equal(
      missing
        .filter(({ place }) => !waiting.includes(place))
        .map(({ path, place }) => `${path}: ${place}`),
      [],
      `${source} does not have these. Lead to another page, or put the page in NOT_IN_LAST_RELEASE`,
    );
    ok(addresses > 0, "no address of the release was compared");
  }

  // The proofs themselves refuse a wrong command and a wrong address, or a green run says nothing.
  throws(() => runsWell("check", ["--project", ".", "--format", "yaml"]));
  throws(() => runsWell("Check", []));
  throws(() => runsWell("package", ["npm"]));
  equal(
    missingAddresses(
      `https://github.com/barrosohub/stack-blueprint/blob/v${version}/README.md#nothing-here`,
      version,
      has,
    ),
    ["README.md#nothing-here"],
  );
  equal(
    [...found].sort(),
    waiting.toSorted(),
    "NOT_IN_LAST_RELEASE has a name that no case has",
  );
  console.log(
    `Examples OK: ${count} configurations, ${commands.length} commands, and ${addresses} addresses, with the checker of ${source}.`,
  );
});
if (!isPublished) {
  equal(NOT_IN_LAST_RELEASE, [], "a release has no such case");
  for (const path of pages)
    equal(endingExamples(read(path), 0), [], `${path}: an example that ended`);
}
