import type { PrivacyActivityPage, PrivacySwap } from "@rakazo/contracts";

/** Pages of 100 model requests read for one bot's hidden details: a busy week can hold more. */
const PAGES_READ = 20;

/**
 * What the privacy guard hid in one bot's requests. The log holds every bot's model requests for a
 * week, newest first, so this bot's can sit many pages back: pages are read until the log ends, up
 * to a bound. `partial` says the bound was reached and older ones were not read.
 */
export async function hiddenForBot(
  botName: string,
  page: (cursor: string | undefined) => Promise<PrivacyActivityPage>,
): Promise<{ swaps: PrivacySwap[]; partial: boolean }> {
  const seen = new Set<string>();
  const swaps: PrivacySwap[] = [];
  let cursor: string | undefined;
  for (let read = 0; read < PAGES_READ; read += 1) {
    const result = await page(cursor);
    for (const item of result.items) {
      if (item.botName !== botName) continue;
      for (const swap of item.swaps) {
        if (seen.has(swap.fake)) continue;
        seen.add(swap.fake);
        swaps.push(swap);
      }
    }
    if (!result.nextCursor) return { swaps, partial: false };
    cursor = result.nextCursor;
  }
  return { swaps, partial: true };
}
