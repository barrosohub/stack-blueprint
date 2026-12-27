// Builds the Go project documented in templates/, runs the checker on it with --run,
// starts its image, and reads its contract from the web half of the React template.
// Docker and DATABASE_URL are optional on a workstation and required in CI.
import { available, backendProject } from "./backend-project.mjs";
import {
  applyDocumentedChanges,
  template,
  writeDocumentedFiles,
} from "./template-project.mjs";

const project = backendProject("go");

// The commands that a page tells the reader to run, in the same order.
function addModules(name) {
  for (const [, command] of template(name).matchAll(
    /^ *go ((?:mod|get) .+)$/gm,
  )) {
    project.run("go", command.split(" "));
  }
}

function check() {
  project.updateContract();
  project.run("go", ["mod", "tidy", "-diff"]);
  // The lint, the tests, and the vulnerability scan.
  project.conforms(3);
}

try {
  project.writeApi();
  addModules("go-api");
  check();
  project.testContract();
  await project.testContainers();
  if (available("DATABASE_URL", process.env.DATABASE_URL)) {
    writeDocumentedFiles("go-postgres", project.api);
    applyDocumentedChanges("go-postgres", project.api);
    project.run("sqlc", ["generate"]);
    addModules("go-postgres");
    check();
  }
  console.log("Go templates OK.");
} finally {
  project.remove();
}
