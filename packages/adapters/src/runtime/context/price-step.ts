import type { Api, Model } from "@earendil-works/pi-ai";

/**
 * Some models charge a higher rate for the whole request once its prompt passes a size, cached
 * tokens included: Claude Haiku 5.5 costs five times as much past 100,000 tokens. A transcript is
 * kept below that size when the usual trim gets it there and saves more than it costs.
 */

/** Aim this far below the step, since sizes are estimates. */
const STEP_MARGIN = 0.95;
/** A trim must leave this much of that free, so the next calls append instead of trimming again. */
const STEP_HEADROOM = 0.8;
/** How many further calls a trim may take to pay for itself; how many follow is not known. */
const CALLS_TO_PAY_OFF = 4;

export const PRICE_STEP_SETTINGS = {
  margin: STEP_MARGIN,
  headroom: STEP_HEADROOM,
  callsToPayOff: CALLS_TO_PAY_OFF,
} as const;

type Rates = { input: number; cacheRead: number; cacheWrite: number };

/** The rates a prompt of this size is charged, once it is close enough to a step to count as past. */
function ratesAt(cost: Model<Api>["cost"], tokens: number): Rates {
  let rates: Rates & { above: number } = { ...cost, above: 0 };
  for (const tier of cost.tiers ?? [])
    if (tokens > tier.inputTokensAbove * STEP_MARGIN && tier.inputTokensAbove > rates.above)
      rates = { ...tier, above: tier.inputTokensAbove };
  return rates;
}

/**
 * Whether sending the trimmed transcript instead of the longer one avoids a higher price step and
 * pays off within a few calls. Token counts are the policy's estimates; `scale` is how many tokens
 * the provider counted for each estimated one. `rewrittenTokens` is what the trim writes to the
 * cache again, nothing extra when no cache is warm.
 */
export function priceStepPaysOff(
  cost: Model<Api>["cost"] | undefined,
  longerTokens: number,
  trimmedTokens: number,
  rewrittenTokens: number,
  scale: number,
): boolean {
  if (!cost?.tiers?.length) return false;
  const longer = longerTokens * scale;
  const trimmed = trimmedTokens * scale;
  const now = ratesAt(cost, longer);
  const then = ratesAt(cost, trimmed / STEP_HEADROOM);
  const read = (rates: Rates) => rates.cacheRead || rates.input;
  if (read(then) >= read(now)) return false;
  const savedPerCall = longer * read(now) - trimmed * read(then);
  const extraWrite = Math.max(0, (then.cacheWrite || then.input) - read(then));
  return rewrittenTokens * scale * extraWrite <= CALLS_TO_PAY_OFF * savedPerCall;
}

/** Provider tokens per estimated token from one call, or undefined when it says too little. */
export function tokenScale(
  usage: {
    inputTokens?: number | null;
    cacheReadTokens?: number | null;
    cacheWriteTokens?: number | null;
  },
  estimatedTokens: number,
): number | undefined {
  // Without the cached count the prompt's size is unknown.
  if (usage.inputTokens == null || usage.cacheReadTokens == null) return undefined;
  const counted = usage.inputTokens + usage.cacheReadTokens + (usage.cacheWriteTokens ?? 0);
  if (!(counted > 0) || !(estimatedTokens > 0)) return undefined;
  const scale = counted / estimatedTokens;
  // Tokenizers differ by far less; anything else is a miscount.
  return scale >= 0.5 && scale <= 2 ? scale : undefined;
}
