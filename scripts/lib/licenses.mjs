// What must stay true about the licenses, because a person or a scanner reads one file without the others.
import { createHash } from "node:crypto";

const SKILL = "skills/apply-stack-blueprint";
const GUIDES = ["frontend", "rust", "go", "python", "any-stack"];

/** The complete texts. After a change on purpose, read the file again, and write its new hash here. */
const TEXTS = {
  LICENSE: "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
  NOTICE: "7788d1c5d92f5fd955b1ce14dd62a7d49b3bf143f1fd12cf535439c13ebc673a",
  "templates/LICENSE-MIT":
    "f3af5d5e2fbbb6bc3fb86df881af264f6d2981affa224758f1baa61d226cb40c",
  "docs/agents/LICENSE":
    "0e7ac423bf2c6e223b7c5b156f8cf72da49d748e56a1641402c31f22ad07dbb5",
};
const COPYRIGHT = "Copyright 2026 Barroso Filho. License: Apache-2.0, https://";
// The list of what people can take under MIT. Read it again after a change.
const MIT_PARTS =
  "**What you copy into your project is also under the [MIT License](templates/LICENSE-MIT), at your choice:** `templates/`, `blueprint.config.example.json`, and the code blocks in `stack/`, `guides/`, `targets/`, `agents/`, `llms-full.txt`, this README, and the skill `apply-stack-blueprint`.\n";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** `read` returns the text of a file of the repository, or null when it does not exist. */
export function licenseFailures(read) {
  const failures = [];
  const need = (path, test, message) => {
    const text = read(path);
    if (text === null) failures.push(`${path}: the file is missing`);
    else if (!test(text)) failures.push(`${path}: ${message}`);
  };

  for (const [path, hash] of [
    ...Object.entries(TEXTS),
    [`${SKILL}/LICENSE`, TEXTS.LICENSE],
    [`${SKILL}/NOTICE`, TEXTS.NOTICE],
  ]) {
    need(
      path,
      (text) => sha256(text) === hash,
      "changed. Read scripts/lib/licenses.mjs",
    );
  }
  for (const path of [
    "llms.txt",
    "llms-full.txt",
    ...["agents", `${SKILL}/references`].flatMap((folder) =>
      GUIDES.map((guide) => `${folder}/${guide}.md`),
    ),
  ]) {
    // At the start, because people and models often read only the first lines.
    need(
      path,
      (text) => text.slice(0, 800).includes(COPYRIGHT),
      "needs the author and the license at the start",
    );
  }
  for (const [path, license] of [
    [`${SKILL}/SKILL.md`, "Apache-2.0. See LICENSE and NOTICE in this folder."],
    [".claude/skills/blueprint-maintenance/SKILL.md", "Apache-2.0"],
  ]) {
    need(
      path,
      (text) =>
        text
          .match(/^---\n([\s\S]*?)\n---\n/)?.[1]
          .split("\n")
          .includes(`license: ${license}`),
      `needs "license: ${license}" in the first lines`,
    );
  }
  need(
    "README.md",
    (text) =>
      text.includes("badge/License-Apache--2.0-") &&
      text.includes(
        "is open source under the [Apache License 2.0](LICENSE).",
      ) &&
      text.includes(MIT_PARTS),
    "needs the badge, the name of the license, and the parts that are also under MIT",
  );
  need(
    "package.json",
    (text) => {
      const { license, files } = JSON.parse(text);
      return (
        license === "Apache-2.0" &&
        ["LICENSE", "NOTICE"].every((name) => files.includes(name))
      );
    },
    "needs the license, and its files in `files`",
  );
  return failures;
}
