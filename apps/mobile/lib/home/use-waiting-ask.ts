import type { AskBlock, HomeReview, HomeTask } from "@rakazo/core";

/** The card a waiting task asks its question on. */
export function useWaitingAsk(_task: HomeTask): {
  block: AskBlock | null;
  review: HomeReview | null;
  loading: boolean;
  error: unknown;
} {
  return { block: null, review: null, loading: false, error: null };
}
