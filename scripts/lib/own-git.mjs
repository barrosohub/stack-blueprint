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
 * Makes each Git command of this process, and of what it starts, look for the repository from its folder, as in a terminal. A commit has
 * no signature, and no hook of the person runs, except what the person gives with `git -c`. A test that installs its own hook keeps
 * the hooks.
 */
export function useOwnGit({ keepsHooks = false } = {}) {
  const { env } = process;
  for (const name of aboutRepository) delete env[name];
  const first = Number(env.GIT_CONFIG_COUNT ?? 0);
  const settings = [
    ["commit.gpgSign", "false"],
    ["tag.gpgSign", "false"],
    ...(keepsHooks ? [] : [["core.hooksPath", "/dev/null"]]),
  ];
  for (const [index, [key, value]] of settings.entries()) {
    env[`GIT_CONFIG_KEY_${first + index}`] = key;
    env[`GIT_CONFIG_VALUE_${first + index}`] = value;
  }
  env.GIT_CONFIG_COUNT = String(first + settings.length);
}
