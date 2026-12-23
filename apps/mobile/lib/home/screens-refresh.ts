import type { HomeScreenState } from "@rakazo/core";
import { isRetryableError } from "@rakazo/core";

/** How long a picture counts as fresh, the same as on All browsers. */
export const PICTURE_FRESH_MS = 15_000;
const PICTURE_RETRY_MS = 60_000;
/** An agent changes tabs without a signal, so while one works its tab in front is looked up again. */
const TABS_REFRESH_MS = 30_000;
/** The server draws this many of a computer's tabs at once, so asking for more only queues there. */
const PICTURES_AT_ONCE = 3;

/** Only a screen an agent works on moves; the rest keep the picture they were opened with. */
export function pictureInterval(
  screen: { open: boolean; state: HomeScreenState },
  error: unknown,
): number | false {
  if (!screen.open || screen.state !== "working") return false;
  if (!error) return PICTURE_FRESH_MS;
  // A refusal is the server's answer; asking again would only repeat it.
  return isRetryableError(error) ? PICTURE_RETRY_MS : false;
}

export function tabsInterval(screens: readonly { state: HomeScreenState }[]): number | false {
  return screens.some((screen) => screen.state === "working") ? TABS_REFRESH_MS : false;
}

/**
 * Runs at most `max` reads at a time, the rest in the order they asked. One that is no longer
 * wanted leaves the line without ever being sent.
 */
export function createTurns(max: number) {
  let running = 0;
  const waiting: Array<() => void> = [];
  return async function inTurn<T>(read: () => Promise<T>, signal: AbortSignal): Promise<T> {
    signal.throwIfAborted();
    if (running < max) running += 1;
    else {
      await new Promise<void>((resolve, reject) => {
        const leave = () => {
          waiting.splice(waiting.indexOf(start), 1);
          reject(signal.reason);
        };
        const start = () => {
          signal.removeEventListener("abort", leave);
          resolve();
        };
        signal.addEventListener("abort", leave, { once: true });
        waiting.push(start);
      });
    }
    try {
      return await read();
    } finally {
      // The read that ends hands over its place, so the count stays as it is.
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}

export const pictureTurn = createTurns(PICTURES_AT_ONCE);
