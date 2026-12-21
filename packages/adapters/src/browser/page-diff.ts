/** The page the model last saw whole in this run, for sending only what changed after a step. */
export interface PageMemory {
  url: string;
  tree: string;
  /** Diffs sent since the model last saw the whole page. */
  diffs: number;
}

/** Below this many lines a page is cheap enough to send whole. */
const MIN_LINES = 40;
/** Past this share of changed lines the whole page reads better than a diff. */
const MAX_CHANGED_SHARE = 0.4;
/** After this many diffs in a row the whole page goes again, so older context never goes stale. */
const MAX_DIFFS_IN_A_ROW = 4;
/** Removed lines are listed up to this many; past it, only their count. */
const MAX_REMOVED_LISTED = 30;

export const PAGE_DIFF_HEADER =
  "Same page as your last look. Only lines that changed are listed; every other line, and its ref, is as before. Call browser_snapshot to see the whole page.";

function counts(lines: readonly string[]) {
  const map = new Map<string, number>();
  for (const line of lines) map.set(line, (map.get(line) ?? 0) + 1);
  return map;
}

/** Lines of `next` that `previous` does not hold as often, and the reverse, keeping their order. */
export function changedLines(previous: readonly string[], next: readonly string[]) {
  const before = counts(previous);
  const after = counts(next);
  const added: string[] = [];
  const seenAdded = new Map<string, number>();
  for (const line of next) {
    const used = (seenAdded.get(line) ?? 0) + 1;
    seenAdded.set(line, used);
    if (used > (before.get(line) ?? 0)) added.push(line);
  }
  const removed: string[] = [];
  const seenRemoved = new Map<string, number>();
  for (const line of previous) {
    const used = (seenRemoved.get(line) ?? 0) + 1;
    seenRemoved.set(line, used);
    if (used > (after.get(line) ?? 0)) removed.push(line);
  }
  return { added, removed };
}

/**
 * A page result as the model should read it. After a step on the same page the model last saw
 * whole, only the lines that changed go in place of the page: the refs on unchanged lines still
 * point at the same controls, since a line is unchanged only with its ref. Everything else (a new
 * page, a big change, a small page, an explicit look, a few diffs in a row) sends the page whole.
 * Nothing is hidden: a diff names how to get the whole page, and less of the page leaves at all.
 */
export function pageDiffForModel<T>(
  result: T,
  memory: { last?: PageMemory },
  options: { whole?: boolean } = {},
): T {
  if (!result || typeof result !== "object") return result;
  const view = result as { tree?: unknown; url?: unknown; ok?: unknown; error?: unknown };
  if (typeof view.tree !== "string" || typeof view.url !== "string") return result;
  const previous = memory.last;
  const sendWhole = () => {
    memory.last = { url: view.url as string, tree: view.tree as string, diffs: 0 };
    return result;
  };
  if (
    options.whole ||
    view.error !== undefined ||
    !previous ||
    previous.url !== view.url ||
    previous.diffs >= MAX_DIFFS_IN_A_ROW
  )
    return sendWhole();
  const before = previous.tree.split("\n");
  const after = view.tree.split("\n");
  if (after.length < MIN_LINES) return sendWhole();
  const { added, removed } = changedLines(before, after);
  if ((added.length + removed.length) / Math.max(before.length, after.length) > MAX_CHANGED_SHARE)
    return sendWhole();
  // The model's picture of the page is now the new page: later diffs are against it.
  memory.last = { url: view.url, tree: view.tree, diffs: previous.diffs + 1 };
  const listedRemoved = removed.slice(0, MAX_REMOVED_LISTED);
  const lines = [
    PAGE_DIFF_HEADER,
    added.length ? "Added or changed:" : "Nothing was added or changed.",
    ...added,
    ...(removed.length ? ["Gone:", ...listedRemoved.map((line) => `- ${line.trim()}`)] : []),
    ...(removed.length > listedRemoved.length
      ? [`…and ${removed.length - listedRemoved.length} more lines gone.`]
      : []),
  ];
  return { ...result, tree: lines.join("\n") } as T;
}
