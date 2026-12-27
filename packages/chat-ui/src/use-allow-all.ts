import type { AllowAllAgent } from "@rakazo/contracts";
import type { AllowAllReading } from "@rakazo/core";
import { allowAllReading, steadyNow, withAllowAllChange } from "@rakazo/core";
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

type Agents = AllowAllReading[];

/**
 * "Allow all" for one agent, from the shared read of all of them. `server` sends the change and
 * `write` puts its outcome into that read.
 */
export function useAgentAllowAll(
  botId: string | undefined,
  read: { data: Agents | undefined; isPending: boolean; refetch: () => Promise<unknown> },
  server: {
    start: (input: { botId: string }) => Promise<AllowAllAgent>;
    stop: (input: { botId: string }) => Promise<unknown>;
  },
  write: (update: (agents: Agents | undefined) => Agents) => Promise<unknown>,
) {
  const endsAt = read.data?.find((agent) => agent.botId === botId)?.endsAt ?? null;
  const leftMs = useAllowAllTimeLeft(endsAt, () => void read.refetch());

  async function change(action: "start" | "stop"): Promise<void> {
    if (!botId) return;
    try {
      const started =
        action === "start" ? allowAllReading(await server.start({ botId })) : undefined;
      if (!started) await server.stop({ botId });
      await write((agents) => withAllowAllChange(agents, botId, started));
    } catch (error) {
      // The server may have done it before the answer was lost.
      void read.refetch();
      throw error;
    }
  }
  return {
    /** Nothing has said yet whether it is on. */
    loading: read.isPending,
    running: leftMs > 0,
    leftMs,
    start: () => change("start"),
    stop: () => change("stop"),
  };
}
