import type { HomeTask } from "@rakazo/core";
import type { HomeTab } from "../../../lib/home/home-nav";

/** What the rail beside an open chat asks of the shell underneath it. */
export type HomeRequest = { tab: HomeTab; review?: HomeTask };

let waiting: HomeRequest | null = null;
const listeners = new Set<() => void>();

export function requestHome(request: HomeRequest) {
  waiting = request;
  for (const listener of listeners) listener();
}

export const waitingHomeRequest = () => waiting;

/** Hands the request over once. */
export function takeHomeRequest(): HomeRequest | null {
  const request = waiting;
  waiting = null;
  return request;
}

export function subscribeHomeRequest(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
