// Asks the public registry about packages before an install. A language model can invent a name, and an attacker can
// register it. The person or the agent gives each name, so this program never reads a project to find them: a list that
// it made alone could send the name of a private package.
import { readFileSync } from "node:fs";
import YAML from "yaml";
import { lookUp, nameIn, registries } from "./lib/registries.mjs";

const usage = `Usage: stack-blueprint package <${Object.keys(registries).join("|")}> <name>...

Run it before you install. It asks the public registry about each name, so do not ask about a private package.

Exit code 0: each package exists, without a sign to look at. That does not prove that it is good.
          1: one of them does not exist, or its registry took it away.
          2: there is no answer, or the command is wrong.
          3: read the last lines first. One has a sign, or only its Go module is confirmed.`;

const [registry, ...given] = process.argv.slice(3);
if ([registry, ...given].includes("--help")) {
  console.log(usage);
} else if (!Object.hasOwn(registries, registry ?? "") || given.length === 0) {
  console.error(usage);
  process.exitCode = 2;
} else {
  const names = given.map((text) => nameIn(registry, text));
  const wrong = given.filter((_, index) => names[index] === null);
  if (wrong.length > 0) {
    console.error(
      `I cannot read the name of a package in: ${wrong.join(", ")}. Give only the names. Nothing was asked.`,
    );
    process.exitCode = 2;
  } else {
    const { banned } = YAML.parse(
      readFileSync(new URL("../stack.yaml", import.meta.url), "utf8"),
    );
    const answers = await lookUp(registry, [...new Set(names)], banned);
    for (const { name, text } of answers) console.log(`${name}: ${text}`);
    const those = (wanted) =>
      answers
        .filter(wanted)
        .map(({ name }) => name)
        .join(", ");
    // The last lines say everything that is not good, because a long list hides it.
    const missing = those(({ state }) => state === "missing");
    const unknown = those(({ state }) => state === "unknown");
    const look = those(({ state }) => state === "look");
    const module = those(({ onlyModule }) => onlyModule);
    if (missing)
      console.log(
        `Do not install: ${missing}. Do not guess another name. Look for the package in the official documentation.`,
      );
    if (unknown)
      console.log(
        `Not confirmed: ${unknown}. No answer proves nothing, so ask again before you install.`,
      );
    if (look) console.log(`Read the signs before you install: ${look}.`);
    if (module)
      console.log(
        `Only the module is confirmed: ${module}. Look for the package in its documentation.`,
      );
    if (!missing && !unknown && !look && !module)
      console.log(
        "A package that exists is not proved good. Read its page before you install it.",
      );
    process.exitCode = missing ? 1 : unknown ? 2 : look || module ? 3 : 0;
  }
}
