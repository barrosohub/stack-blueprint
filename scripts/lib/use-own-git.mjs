// Import this in a test that makes a repository, and every Git command of the test is about that one.
import { ownGit } from "./own-git.mjs";

const env = ownGit(process.env);
for (const name of Object.keys(process.env))
  if (!(name in env)) delete process.env[name];
Object.assign(process.env, env);
