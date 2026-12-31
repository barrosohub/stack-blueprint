// For a test that makes its own Git repository. A hook, and `git rebase --exec`, say in GIT_DIR and in other variables which repository
// they are about. Then `git init` in a temporary folder changes the repository of the person.
import { execFileSync } from "node:child_process";

// Git has the list. The settings in it are of the person, and the network can need them.
const aboutRepository = execFileSync("git", ["rev-parse", "--local-env-vars"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((name) => name && !name.startsWith("GIT_CONFIG"));

/**
 * An environment in which Git looks for the repository from its folder, as in a terminal. A commit has no signature, and no hook of the
 * person runs. A test that installs its own hook keeps them.
 */
export function ownGit(env, { keepsHooks = false } = {}) {
  const first = Number(env.GIT_CONFIG_COUNT ?? 0);
  const settings = [
    ["commit.gpgSign", "false"],
    ["tag.gpgSign", "false"],
    ...(keepsHooks ? [] : [["core.hooksPath", "/dev/null"]]),
  ];
  return {
    ...Object.fromEntries(
      Object.entries(env).filter(([name]) => !aboutRepository.includes(name)),
    ),
    ...Object.fromEntries(
      settings.flatMap(([key, value], index) => [
        [`GIT_CONFIG_KEY_${first + index}`, key],
        [`GIT_CONFIG_VALUE_${first + index}`, value],
      ]),
    ),
    GIT_CONFIG_COUNT: String(first + settings.length),
  };
}
