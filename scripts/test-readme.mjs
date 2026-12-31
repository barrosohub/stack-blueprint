// Compares the README with the checker: the first configuration passes, the report at the top is the one that the checker writes, and
// the profiles and the commands exist. With `--released`, the checker is the one of the last release, which is what people run.
// It does not install the skill, and does not ask a registry.
import { deepStrictEqual as equal, match, ok } from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { root, version, withChecker } from "./lib/example-project.mjs";

const readme = readFileSync(resolve(root, "README.md"), "utf8");
const blocks = (language) =>
  [
    ...readme.matchAll(new RegExp(`^\`\`\`${language}\n([^]*?)^\`\`\`$`, "gm")),
  ].map(([, code]) => code);
const [report, ...otherReports] = blocks("text");
const [config] = blocks("json");
const commands = blocks("sh")
  .flatMap((code) => code.trim().split("\n"))
  .map(
    (line) =>
      line.match(/^npx .*github:barrosohub\/stack-blueprint#v\S+ (.+)$/)?.[1],
  )
  .filter(Boolean)
  .map((line) => line.split(" "));

withChecker(({ checker, newProject, released }) => {
  const project = newProject();
  const run = (args) => checker(args, project);

  // The first configuration of the page, and its command, in a project that has what the profile asks for.
  project.configure(JSON.parse(config));
  const check = commands.find(([name]) => name === "check");
  const healthy = run(check);
  equal(healthy.status, 0, healthy.stdout + healthy.stderr);

  // The three problems that the page tells about.
  project.manifest((manifest) => {
    manifest.devDependencies.vitest = "5.0.0";
    manifest.scripts["test:unit"] = "echo ok";
    manifest.dependencies.moment = "2.30.1";
  });
  const broken = run(check);
  equal(broken.status, 1, broken.stderr);

  // The text of the report belongs to this code: after a higher minimum, the last release still writes the old one.
  if (released) return;

  // The page shows a part of the report, in its order, without the signs of Markdown.
  equal(otherReports, [], "the README shows one report");
  match(report, /^- Status: FAIL\n- Findings: /);
  const lines = broken.stdout
    .split("\n")
    .map((line) => line.replace(/[*`]|^#+ /g, ""));
  let from = 0;
  for (const line of report.split("\n").filter(Boolean)) {
    const place = lines.indexOf(line, from);
    ok(place !== -1, `README.md: the checker does not write "${line}"`);
    from = place + 1;
  }
  // And all that is wrong, so the page hides nothing.
  const corrections = (all) => {
    const rest = all.slice(all.indexOf("What to correct") + 1);
    const end = rest.findIndex((line) => line && !line.startsWith("- "));
    return rest.slice(0, end === -1 ? undefined : end).filter(Boolean);
  };
  equal(corrections(report.split("\n")), corrections(lines));
  equal(corrections(lines).length, 3);
  ok(
    readme.includes("We put three problems in an example project"),
    "README.md: say how many problems the example has, and that we put them there",
  );
});

const profiles = readdirSync(resolve(root, "profiles"))
  .filter((name) => name.endsWith(".json"))
  .map((name) => name.replace(".json", ""));
const section = readme.split("\n## Profiles\n")[1].split("\n## ")[0];
equal(
  [
    ...new Set([...section.matchAll(/`([^`]+)`/g)].map(([, name]) => name)),
  ].sort(),
  profiles.sort(),
  "README.md: the section names every profile, and no other",
);
for (const [, name] of readme
  .match(/^For an API, use .+$/m)[0]
  .matchAll(/`([^`]+)`/g)) {
  ok(profiles.includes(name), `README.md: no profile ${name}`);
}
const skill = readme.match(/^npx skills add .* --skill (\S+)$/m)[1];
ok(
  existsSync(resolve(root, "skills", skill, "SKILL.md")),
  `README.md: no skill ${skill}`,
);
equal(JSON.parse(config).blueprint_version, version);

console.log(
  `README OK: ${commands.length} commands and ${profiles.length} profiles.`,
);
