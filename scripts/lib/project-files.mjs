// Reads the files of a project that nobody checked yet. A pipe never answers, a device such as `/dev/zero` fills the
// memory of the computer, and a link can lead to a file of another project. So only a normal file is read, and a link
// must stay inside the repository.
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative } from "node:path";

const MAX_BYTES = 50_000_000;
const NO_PERMISSION = "gives no permission to read it";
const isLocked = ({ code }) => code === "EACCES" || code === "EPERM";

let places = [];
/** The folders that a link must not leave. */
export function stayInside(directories) {
  places = directories.map((directory) => realpathSync(directory));
}

/** What the check did not read, with the reason, and which of them are folders. */
export const notRead = new Map();
export const lockedFolders = new Set();

/** Unlike `existsSync`, it stops at a folder without permission, and does not call its files missing. */
export function isThere(path) {
  try {
    return statSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch (error) {
    if (error.code === "ENOTDIR") return false;
    throw error;
  }
}

function reasonToRefuse(path) {
  const file = statSync(path);
  if (!file.isFile()) return "is not a normal file";
  if (file.size > MAX_BYTES) return "has more than 50 MB";
  const target = realpathSync(path);
  const isInside = (place) => {
    const way = relative(place, target);
    return !way.startsWith("..") && !isAbsolute(way);
  };
  return places.length === 0 || places.some(isInside)
    ? null
    : "is a link to a place outside the project";
}

/** The text, or null without the file. It stops at a file that it must not read, because nobody can say what it has. */
export function readText(path) {
  if (!isThere(path)) return null;
  const reason = reasonToRefuse(path);
  if (reason) throw Object.assign(new Error(`${path} ${reason}`), { reason });
  // Some editors on Windows write this mark at the start.
  return readFileSync(path, "utf8").replace(/^\uFEFF/, "");
}

export function readJson(path) {
  const text = readText(path);
  try {
    return text === null ? null : JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON in ${path}: ${error.message}`);
  }
}

/** The same for a file that only proves something: the report names it, and it counts as missing. */
export function readEvidence(path) {
  try {
    return readText(path);
  } catch (error) {
    const reason = isLocked(error) ? NO_PERMISSION : error.reason;
    if (!reason) throw error;
    notRead.set(path, reason);
    return null;
  }
}

/** The folder can have the data of a database that runs in a container, which only its user reads. */
export function entriesOf(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (!isLocked(error)) throw error;
    notRead.set(directory, NO_PERMISSION);
    lockedFolders.add(directory);
    return [];
  }
}
