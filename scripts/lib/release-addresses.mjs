// What an address of this repository must say when it names a release, and how an agent must start the checker.

const ADDRESS =
  /barrosohub\/stack-blueprint\/(?:(?:blob|tree|raw|blame)\/)?(?:refs\/tags\/)?v(\d+\.\d+\.\d+)\/([^\s()[\]"'`#?|!]*)(?:#([\w-]*\w))?/g;

/** The pages of a release that a text leads to. One with a part to fill in, such as `why-<name>.md`, has no address yet. */
export function releasePages(text) {
  return [...text.matchAll(ADDRESS)]
    .map(([, version, found, anchor]) => {
      // The end of a tag, and of an address between "<" and ">", is not a part to fill in.
      const page = found.split("</")[0].replace(/^([^<]*?)>.*$/, "$1");
      return { version, page: page.replace(/[.,;:_*]+$/, ""), anchor };
    })
    .filter(({ page }) => page && !/[<>*{}$]/.test(page));
}

// An agent checks repositories that it does not know. `npx` obeys the `.npmrc` of the one where it starts, or of a folder above
// without a `package.json` between them, and one line there can run a program. An agent can also lose a `cd` of an earlier call.
// `cd "$(mktemp -d)"` stays in the project when there is no temporary folder, so the folder has a name, and the file goes there by
// that name. When TMPDIR is inside of a project, npm still finds its workspace and its `.npmrc`, without `--workspaces=false`. The
// parentheses leave the person in their own folder. The folder stays, because an `rm -rf` with a variable is worse in a text that
// agents copy. `pnpm test:agent-commands` runs the commands.
export const SAFE_START = `(d=$(mktemp -d) && echo '{}' > "\${d:?}/package.json" && cd "$d" && npx --workspaces=false `;

/** What is wrong with the commands of the checker in a text for agents. */
export function startProblems(text) {
  return text
    .replace(/\\\n\s*/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /stack-blueprint#\S+ +(?:check|package)\b/.test(line))
    .flatMap((line) => [
      ...(line.startsWith(SAFE_START)
        ? []
        : [`start the command with: ${SAFE_START}`]),
      ...(/ check\b/.test(line) && !/ --project "<absolute path/.test(line)
        ? ['the command needs --project "<absolute path>"']
        : []),
      ...(/ --run\b/.test(line)
        ? [
            "a command that starts outside of the project runs none of its code: take --run out",
          ]
        : []),
    ]);
}
