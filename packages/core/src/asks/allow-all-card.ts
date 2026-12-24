import type { AllowAllStatus } from "@rakazo/contracts";
import { isApprovalAskBlock } from "../runs/action-approval.js";

/** A clock that only runs forward and that nobody can set, unlike the device's own time. */
export const steadyNow = (): number => performance.now();

/** An "Allow all" answer with its end on this device's steady clock, taken as the answer arrived. */
export type AllowAllReading = AllowAllStatus & { endsAt: number | null };

export function allowAllReading(status: AllowAllStatus, now = steadyNow()): AllowAllReading {
  return { ...status, endsAt: status.active ? now + status.remainingMs : null };
}

/**
 * Whether a card offers "Allow all": only one the server marked as something it would have let
 * through, that still waits and has a plain Allow. A payment never does, whatever its mark says.
 */
export function offersAllowAll(block: {
  kind: string;
  allowAll?: boolean;
  status?: string;
  expired?: boolean;
  receipt?: unknown;
  approvalEffectId?: string;
  actions?: Array<{ id: string; label: string }>;
}): boolean {
  return (
    block.allowAll === true &&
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
