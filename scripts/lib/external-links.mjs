/** Names that RFC 2606 and RFC 6761 reserve, and that nobody can register. */
const RESERVED = /(^|\.)(example(\.(com|net|org))?|test|invalid|localhost)$/;
/** The code of a template calls these. They have no page to open. */
const NOT_PAGES = /^(api\.anthropic\.com|.*\.ingest\.(\w+\.)?sentry\.io)$/;

/** The addresses in a text, without examples and placeholders. */
export function externalLinks(text) {
  // A parenthesis belongs to the address only when it opens there too.
  const found = text.matchAll(/https?:\/\/(?:\([^\s()]*\)|[^\s()<>"'`|\\])+/g);
  return [...found]
    .map(([url]) => url.replace(/[.,;:*]+$/, "").split("#")[0])
    .filter((url) => {
      if (!URL.canParse(url) || /[{}$[\]…]/.test(url)) return false;
      const { hostname } = new URL(url);
      return (
        hostname.includes(".") &&
        !/^[\d.]+$/.test(hostname) &&
        !RESERVED.test(hostname) &&
        !NOT_PAGES.test(hostname)
      );
    });
}

/** The dates of "read on 2026-12-26" and "as of 2026-12-26" that are older than the limit. */
export function oldDates(text, maxDays, now = Date.now()) {
  const found = text.matchAll(
    /\b(?:(?:read|checked|verified)\b[^.|]{0,60}?\bon|as\s+of)\s+`?(\d{4}-\d{2}-\d{2})/gi,
  );
  return [...found]
    .map(([, date]) => date)
    .filter((date) => now - Date.parse(date) > maxDays * 86_400_000);
}

/** The dates of the exceptions in the examples of a text that end before the limit. A person who copies one gets a check that fails. */
export function endingExamples(text, days, now = Date.now()) {
  return [...text.matchAll(/"expires": "(\d{4}-\d{2}-\d{2})"/g)]
    .map(([, date]) => date)
    .filter(
      (date) =>
        date < new Date(now + days * 86_400_000).toISOString().slice(0, 10),
    );
}

/** The text of the weekly report. Without one, the workflow opens no issue. */
export function linkReport({ offline, gone, old, ending, maxDays }) {
  return [
    ...(offline
      ? ["- Most links gave no answer. Look at the network of the run."]
      : []),
    ...gone.map((line) => `- Broken link in ${line}`),
    ...old.map((line) => `- Older than ${maxDays} days in ${line}`),
    ...ending.map((line) => `- An example ends soon, or ended, in ${line}`),
  ].join("\n");
}

/** What an answer or an error proves about the page. Many sites refuse a script with 403 or 429. */
export function verdict({ status, code }) {
  if (status >= 200 && status < 300) return "ok";
  return status === 404 || status === 410 || code === "ENOTFOUND"
    ? "gone"
    : "unknown";
}

/** With no network every site looks gone, so one failed run must not accuse them all. */
export const isOffline = ({ ok, gone, unknown }) =>
  ok.length < gone.length + unknown.length;
