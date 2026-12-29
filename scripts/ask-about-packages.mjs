// Asks the public registry about packages before an install. A language model can invent a name, and an attacker can
// register it. The person or the agent gives each name, so this program never reads a project to find them: a list that
// it made alone could send the name of a private package.
import { readFileSync } from "node:fs";
import YAML from "yaml";
import { nameIn, lookUp, registries } from "./lib/registries.mjs";

const usage = `Usage: stack-blueprint package <${Object.keys(registries).join("|")}> <name>...

Run it before you install. It asks the public registry about each name, so do not ask about a private package.
Exit code 0: each package exists. Read the signs too. 1: one of them does not exist. 2: there is no answer.`;

const [registry, ...given] = process.argv.slice(3);
if (registry === "--help") {
  console.log(usage);
} else if (!(registry in registries) || given.length === 0) {
  console.error(usage);
  process.exitCode = 2;
} else {
  const names = given.map((text) => nameIn(registry, text));
  const wrong = given.filter((_, index) => names[index] === null);
  if (wrong.length > 0) {
    console.error(
      `Not the name of a package in ${registry}: ${wrong.join(", ")}. Nothing was asked.`,
    );
    process.exitCode = 2;
  } else {
    const { banned } = YAML.parse(
      readFileSync(new URL("../stack.yaml", import.meta.url), "utf8"),
    );
    const answers = await lookUp(registry, [...new Set(names)], banned);
    for (const { name, text } of answers) console.log(`${name}: ${text}`);
    if (answers.some(({ state }) => state === "missing")) {
      console.log(
        "Do not guess another name. Look for the package in the official documentation.",
      );
      process.exitCode = 1;
    } else if (answers.some(({ state }) => state === "unknown")) {
      console.log("No answer proves nothing. Try again before you install.");
      process.exitCode = 2;
    } else {
      console.log(
        "A package that exists is not proved good. Read its page before you install it.",
      );
    }
  }
}
