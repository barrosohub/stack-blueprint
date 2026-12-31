// For a test that makes its own Git repository. Import it before the test runs Git.
// A hook, and `git rebase --exec`, say in GIT_DIR which repository they are about. Then `git init` in a temporary folder changes the
// repository of the person. The settings of the person can also ask for a signature, or run a hook, for a commit of the test.
for (const name of Object.keys(process.env))
  if (name.startsWith("GIT_")) delete process.env[name];

const settings = {
  "commit.gpgSign": "false",
  "tag.gpgSign": "false",
  "core.hooksPath": "/dev/null",
};
process.env.GIT_CONFIG_COUNT = String(Object.keys(settings).length);
for (const [index, [key, value]] of Object.entries(settings).entries()) {
  process.env[`GIT_CONFIG_KEY_${index}`] = key;
  process.env[`GIT_CONFIG_VALUE_${index}`] = value;
}
