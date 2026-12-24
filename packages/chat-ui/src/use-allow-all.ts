import { steadyNow } from "@rakazo/core";
import { useEffect, useEffectEvent, useState } from "react";
import { useTimeout } from "./hooks.js";

const MINUTE_MS = 60_000;

/**
 * The time left on "Allow all", 0 when it is off, drawn again as each minute ends. `endsAt` is on
 * the steady clock, so a wrong or changed device time never moves it. `onEnded` runs when it
 * reaches zero, to ask the server.
 */
export function useAllowAllTimeLeft(endsAt: number | null, onEnded: () => void): number {
  // A new object each time, so the next wait always starts even if the clock reads the same.
  const [clock, setClock] = useState(() => ({ endsAt, now: steadyNow() }));
  if (clock.endsAt !== endsAt) setClock({ endsAt, now: steadyNow() });
  const left = endsAt === null ? 0 : Math.max(0, endsAt - clock.now);
  useTimeout(
    () => setClock({ endsAt, now: steadyNow() }),
    left > 0 ? left - (Math.ceil(left / MINUTE_MS) - 1) * MINUTE_MS : null,
    clock,
  );
  const ended = endsAt !== null && left === 0;
  const end = useEffectEvent(onEnded);
  useEffect(() => {
    if (ended) end();
  }, [ended, endsAt]);
  return left;
}
