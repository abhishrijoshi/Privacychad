import type { PrivacySwap } from "@rakazo/contracts";
import type { PseudonymMap } from "./pseudonymize.js";

/** PRIVACY_SHOW_SWAPS=true prints each request's swaps to the server's terminal. Off by default. */
export function showSwaps(source: NodeJS.ProcessEnv = process.env): boolean {
  const value = source.PRIVACY_SHOW_SWAPS?.trim().toLowerCase();
  if (!value || value === "false") return false;
  if (value === "true") return true;
  throw new Error(`PRIVACY_SHOW_SWAPS must be true or false, not "${value}"`);
}

/** Enough of a real value to recognise it, never enough to recover it. */
function masked(kind: string, real: string): string {
  const flat = real.replace(/\s+/g, " ");
  if (kind === "secret") return flat.length >= 16 ? `${flat.slice(0, 4)}…${flat.slice(-4)}` : "•••";
  if (flat.length <= 6) return "•".repeat(flat.length);
  return `${flat.slice(0, 2)}${"•".repeat(Math.min(flat.length - 4, 12))}${flat.slice(-2)}`;
}

function shortFake(fake: string): string {
  const flat = fake.replace(/\s+/g, " ");
  return flat.length > 28 ? `${flat.slice(0, 24)}…` : flat;
}

/** One request's swaps: kind, the real value masked, and the fake sent instead. */
export function swapList(used: Iterable<string>, map: PseudonymMap): PrivacySwap[] {
  const swaps: PrivacySwap[] = [];
  for (const fake of used) {
    const swap = map.swapOf(fake);
    if (swap)
      swaps.push({ kind: swap.kind, masked: masked(swap.kind, swap.real), fake: shortFake(fake) });
  }
  return swaps;
}

/** One request's swaps as terminal lines. */
export function describeSwaps(target: string, swaps: readonly PrivacySwap[]): string {
  const lines = swaps.map(({ kind, masked, fake }) => `  ${kind.padEnd(12)} ${masked} → ${fake}`);
  if (!lines.length) return `[privacy] ${target}: nothing swapped\n`;
  return `[privacy] ${target}: ${lines.length} swapped\n${lines.join("\n")}\n`;
}
