/** Commands that only print files. `sed` can run commands, so only its plain line ranges count. */
const READERS = /^(?:cat|head|tail|wc|grep|sort|uniq|cut|ls|echo|pwd|cd|date)$/;
const SED_RANGE = /^sed\s+-n\s+(['"]?)\d+(?:,\d+)?p\1(?=\s|$)/;
const NOTE = /\.md$/i;
/** Reads that take a folder or plain words, never a file's text. */
const NAMES_ONLY = /^(?:ls|echo|pwd|cd|date)$/;

function readsNotes(part: string): boolean {
  const command = part.trim().replace(SED_RANGE, "cat");
  const words = command.split(/\s+/).map((word) => word.replace(/^["']|["']$/g, ""));
  const [name = "", ...rest] = words;
  if (!READERS.test(name)) return false;
  if (NAMES_ONLY.test(name)) return true;
  // Anything that could be a path has to be a note. A bare name without an ending could be one too,
  // so only options, numbers and grep's search words, which hold no slash or dot, are let by.
  return rest.every(
    (word) => word === "" || word.startsWith("-") || NOTE.test(word) || !/[./~]/.test(word),
  );
}

/**
 * Whether a call only reads the agent's own notes: Markdown files in its workspace, printed as they
 * are. A command that also downloads, writes, substitutes or runs anything else is not one.
 */
export function readsOwnNotes(name: string, args: Record<string, unknown>): boolean {
  if (name === "read_file") return typeof args.path === "string" && NOTE.test(args.path.trim());
  if (name !== "shell" || typeof args.command !== "string") return false;
  const command = args.command.replace(/\s2>\s?(?:\/dev\/null|&1)/g, " ");
  if (/[`$<>\\(){}]/.test(command)) return false;
  const parts = command.split(/&&|\|\||[;|\n]/).filter((part) => part.trim());
  return parts.length > 0 && !/(^|[^&])&([^&]|$)/.test(command) && parts.every(readsNotes);
}
