import type { AllowAllAgent } from "@rakazo/contracts";
import { isApprovalAskBlock } from "../runs/action-approval.js";

/** A clock that only runs forward and that nobody can set, unlike the device's own time. */
export const steadyNow = (): number => performance.now();

/** An agent "Allow all" runs for, with its end on this device's steady clock. */
export type AllowAllReading = Pick<AllowAllAgent, "botId" | "name"> & { endsAt: number };

/** Taken as the answer arrived. */
export function allowAllReading(agent: AllowAllAgent, now = steadyNow()): AllowAllReading {
  return { botId: agent.botId, name: agent.name, endsAt: now + agent.remainingMs };
}

/** The agents it runs for once `botId` was started, with its reading, or stopped, without one. */
export function withAllowAllChange(
  agents: readonly AllowAllReading[] | undefined,
  botId: string,
  started?: AllowAllReading,
): AllowAllReading[] {
  const others = (agents ?? []).filter((agent) => agent.botId !== botId);
  return started ? [...others, started] : others;
}

type AllowAllCard = {
  kind: string;
  approvalBotId?: string;
  allowAll?: boolean;
  status?: string;
  expired?: boolean;
  receipt?: unknown;
  approvalEffectId?: string;
  actions?: Array<{ id: string; label: string }>;
};

/**
 * Whether a card offers "Allow all": only one the server marked as something it would have let
 * through, that still waits and has a plain Allow. A payment never does, whatever its mark says.
 * It turns on for the card's agent, so a card that names none has nothing to offer.
 */
export function offersAllowAll<T extends AllowAllCard>(
  block: T,
): block is T & { approvalBotId: string } {
  return (
    block.allowAll === true &&
    Boolean(block.approvalBotId) &&
    block.status !== "answered" &&
    !block.expired &&
    !block.receipt &&
    isApprovalAskBlock(block)
  );
}

/** Which half of "Allow all" on a card failed: before it began, or with it on and the card open. */
export class AllowAllError extends Error {
  readonly step: "start" | "answer";
  constructor(step: "start" | "answer", cause: unknown) {
    super(cause instanceof Error ? cause.message : "Allow all failed", { cause });
    this.name = "AllowAllError";
    this.step = step;
  }
}

/** Starts "Allow all", and only once it is on answers the card. */
export async function allowAllThenAnswer<T>(
  start: () => Promise<unknown>,
  answer: () => Promise<T>,
): Promise<T> {
  try {
    await start();
  } catch (error) {
    throw new AllowAllError("start", error);
  }
  try {
    return await answer();
  } catch (error) {
    throw new AllowAllError("answer", error);
  }
}
