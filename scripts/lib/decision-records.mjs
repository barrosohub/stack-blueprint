// The records in docs/adr/. The index in DECISIONS.md comes from them, so nobody writes a decision twice.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { withoutHeader } from "./markdown.mjs";

const FOLDER = "docs/adr";
/** The first 26 decisions are pages of rationale/, so the file 0001 has the decision ADR-027. */
const BEFORE_THE_FILES = 26;
/** Older records do not say who decided. */
const FIRST_WITH_OWNER = 57;
/** The entries that say which decision this one changes. */
const CHANGES = [
  "Changes",
  "Updates",
  "Supersedes",
  "Supersedes / Updates",
  "Completes",
];
const LABELS = [
  ...["Status", "Date", "Decided by", ...CHANGES],
  ...["Updated by", "Related"],
];

/** The text of each record, by the name of its file. */
export const readDecisions = (root) =>
  Object.fromEntries(
    readdirSync(resolve(root, FOLDER))
      .filter((name) => name.endsWith(".md"))
      .sort()
      .map((name) => [name, readFileSync(resolve(root, FOLDER, name), "utf8")]),
  );

const adr = (number) => `ADR-${String(number).padStart(3, "0")}`;
const LINK = /\[[^\]]*\]\([^)]*\)/;
const LINKS = new RegExp(`(?:${LINK.source}(?:,? and |, )?)+`);

/** The files behind the first links. A later link can be a decision that stays valid. */
const changedFiles = (text) =>
  [
    ...(text.match(LINKS)?.[0] ?? "").matchAll(
      /\]\((?:\.\/)?(\d{4}-[a-z0-9-]+\.md)/g,
    ),
  ].map(([, file]) => file);

function parse(name, text) {
  // An entry goes on in the next line when that one has spaces and starts no other entry.
  const head = withoutHeader(text)
    .replaceAll("\r\n", "\n")
    .split(/^## /m)[0]
    .replace(/\n[ \t]+(?!- )/g, " ");
  const entries = [...head.matchAll(/^- (?:\*\*)?([^:*]+):(?:\*\*)? (.+)$/gm)];
  const valuesOf = (labels) =>
    entries.filter(([, label]) => labels.includes(label)).map((one) => one[2]);
  const [status = ""] = valuesOf(["Status"]);
  const [date = ""] = valuesOf(["Date"]);
  return {
    name,
    file: Number(name.match(/^(\d{4})-[a-z0-9-]+\.md$/)?.[1]),
    number: Number(head.match(/^# ADR-(\d{3}): /m)?.[1]),
    title: head.match(/^# ADR-\d{3}: (.+)$/m)?.[1],
    hasState: /^(?:Accepted|Superseded by)\b/.test(status),
    isSuperseded: status.startsWith("Superseded"),
    // The day in the state of a replaced record is the one of the change, and not of the decision.
    date: (status.startsWith("Superseded") ? date : `${status} ${date}`).match(
      /\d{4}-\d{2}-\d{2}/,
    )?.[0],
    hasOwner: valuesOf(["Decided by"]).some((one) =>
      /\d{4}-\d{2}-\d{2}/.test(one),
    ),
    unknown: entries
      .map((one) => one[1])
      .filter((one) => !LABELS.includes(one)),
    changes: valuesOf(CHANGES).flatMap(changedFiles),
    // "ADR-057" without a link points to nothing, and then nobody can see that it changed.
    withoutLink: valuesOf(CHANGES).flatMap(
      (value) =>
        value
          .replaceAll(new RegExp(LINK, "g"), "[]")
          .match(/^[^[]*?(ADR-\d{3})/)?.[1] ?? [],
    ),
    updatedBy: [...valuesOf(["Updated by"]), status].join(" "),
  };
}

/** What is wrong in the records, from the result of `readDecisions`. */
export function decisionProblems(files) {
  const records = Object.entries(files).map(([name, text]) =>
    parse(name, text),
  );
  return records.flatMap((record) => {
    const { name, file, number } = record;
    const path = `${FOLDER}/${name}`;
    if (!file) {
      return [
        `${path}: use the next number and small letters, such as 0099-queues.md`,
      ];
    }
    if (records.find((other) => other.file === file) !== record) {
      return [`${path}: another record has this number. Use the next one`];
    }
    const expected = file + BEFORE_THE_FILES;
    if (number !== expected) {
      return [
        `${path}: this file has the decision ${adr(expected)}, so the heading starts with "# ${adr(expected)}: "`,
      ];
    }
    const found = [];
    if (!record.hasState || !record.date) {
      found.push(
        `${path}: needs the state and the day, as in "- **Status:** Accepted (\`2027-01-31\`)", or "- **Status:** Superseded by <link>" and "- **Date:** \`2027-01-31\`"`,
      );
    }
    if (number >= FIRST_WITH_OWNER && !record.hasOwner) {
      found.push(
        `${path}: needs who decided, with the words of that person, the day, and the agent, as in "- **Decided by:** the owner, on \`2027-01-31\`: \\"yes, do it\\". Written by <agent and model>"`,
      );
    }
    for (const label of record.unknown) {
      found.push(`${path}: "${label}" is not one of ${LABELS.join(", ")}`);
    }
    for (const one of record.withoutLink) {
      found.push(`${path}: add the link to ${one}, which this record changes`);
    }
    for (const other of records) {
      if (
        other.changes.includes(name) &&
        !record.updatedBy.includes(other.name)
      ) {
        found.push(
          `${path}: ${adr(other.number)} changes it, so say it here: "- **Updated by:** [${adr(other.number)}](${other.name}): <what changed>"`,
        );
      }
    }
    return found;
  });
}

/** The rows of the index: number, title, date, and link. */
export const decisionRows = (files) =>
  Object.entries(files)
    .map(([name, text]) => parse(name, text))
    .sort((a, b) => a.number - b.number)
    .map(({ name, number, title, date, isSuperseded }) => [
      adr(number),
      title.replaceAll("|", "\\|") + (isSuperseded ? " (superseded)" : ""),
      date,
      `[${name}](${FOLDER}/${name})`,
    ]);
