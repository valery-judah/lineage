// Text helpers that the extension host and the webviews share, so both write hashes, counts, and
// paths the same way.

/** How many characters of a commit hash Lineage shows. */
export const SHORT_SHA_LENGTH = 7;

/** A commit hash cut to the length Lineage shows: "142711e". */
export function shortSha(sha: string): string {
  return sha.slice(0, SHORT_SHA_LENGTH);
}

/** A full commit hash: 40 hex digits, or 64 in a repository that uses SHA-256. */
const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;

/** A version as Lineage shows it: a full commit hash cut to 7 characters, a name as it is. */
export function refLabel(ref: string): string {
  return FULL_SHA.test(ref) ? shortSha(ref) : ref;
}

/** "1 file", "2 files". `many` is for words that take more than an "s": "2 branches". */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Joins the facts that aren't empty with " · ": "↑2 ↓1 · origin/main". */
export function joinFacts(...facts: readonly (string | false | null | undefined)[]): string {
  return facts.filter((fact): fact is string => !!fact).join(' · ');
}

/** A path from the repository root, split into the file's name and its folder ('' at the root). */
export function splitPath(filePath: string): { name: string; folder: string } {
  const slash = filePath.lastIndexOf('/');
  return { name: filePath.slice(slash + 1), folder: slash < 0 ? '' : filePath.slice(0, slash) };
}
