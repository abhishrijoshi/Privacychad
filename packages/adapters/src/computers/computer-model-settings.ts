import type { AgentRunModel } from "@rakazo/adapter-kit";
import { isModelCredentialRejected } from "@rakazo/adapter-kit";
import { modelRoleConnectionId } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { appliedModelRole } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { PINNED_PROVIDER_NOT_CONNECTED } from "../models/model-selection.js";
import { isTerminalModelSetupError } from "../runs/turn/run-model.js";
import { restoreTurnCheckpoint } from "../runs/turn/turn-checkpoint.js";
import { computerTarget } from "../runtime/pi/tools/pi-runtime-computer-mode.js";

type Resolve = (
  provider: string,
  id: string,
  connectionId?: string,
  thinkingLevel?: string,
) => Promise<AgentRunModel>;

/**
 * The member's model for a role that takes over part of a run (computer, steps): the first of
 * their choices that can run. None set, none usable, or the main model itself leaves the main
 * model doing that work.
 */
export async function resolveRoleRunModel(
  deps: {
    prisma: PrismaClient;
    resolve: Resolve;
    /** The connection that serves a choice saved without one. */
    connectionFor: (provider: string, modelId: string) => Promise<string | undefined>;
  },
  scope: { userId: string; spaceId: string },
  main: AgentRunModel,
  role: "computer" | "steps",
): Promise<AgentRunModel | undefined> {
  // A paused turn pins both identities by connection, so a hosted main model cannot switch.
  if (!main.connectionId) return undefined;
  const { primary, backups } = await appliedModelRole(deps.prisma, scope, role);
  for (const choice of primary ? [primary, ...backups] : []) {
    try {
      const connectionId =
        modelRoleConnectionId(choice) ??
        (await deps.connectionFor(choice.provider, choice.modelId));
      if (!connectionId) continue;
      if (
        choice.provider === main.provider &&
        choice.modelId === main.id &&
        connectionId === main.connectionId
      )
        return undefined;
      const model = await deps.resolve(
        choice.provider,
        choice.modelId,
        connectionId,
        choice.thinkingLevel ?? undefined,
      );
      // The same check the runtime runs, so a model it would refuse never breaks the run.
      computerTarget(model);
      return model;
    } catch (error) {
      getLogger().warn(`${role}_model.unavailable`, {
        "model.provider": choice.provider,
        "error.message": error instanceof Error ? error.message : String(error),
      });
    }
  }
  return undefined;
}

const LOST_PIN_MESSAGES = new Set([
  "Pinned turn model is unavailable",
  "Turn checkpoint requires its pinned connection",
  "Backup model credential is no longer available",
  // The model's provider connection was removed.
  PINNED_PROVIDER_NOT_CONNECTED,
]);

export const PINNED_COMPUTER_MODEL_LOST_RUN_ERROR =
  "A model this paused task was using is no longer connected, so it cannot continue. Reconnect the account or start the task again.";

/** Whether a paused turn lost its model or account permanently. */
export function isLostPinnedModel(error: unknown): boolean {
  return (
    isTerminalModelSetupError(error) ||
    isModelCredentialRejected(error) ||
    (error instanceof Error && LOST_PIN_MESSAGES.has(error.message))
  );
}

/** Resolve only the model and connection pairs saved in the turn checkpoint. */
export function turnCheckpointModelResolver(
  blob: string | undefined,
  main: AgentRunModel,
  resolve: Resolve,
) {
  if (!blob) return undefined;
  // Legacy checkpoint compatibility/replay stays with the executor's existing policy.
  let envelope: unknown;
  try {
    envelope = JSON.parse(blob);
  } catch {
    return undefined;
  }
  if (
    !envelope ||
    typeof envelope !== "object" ||
    (!("computerMode" in envelope) && !("backupModel" in envelope))
  )
    return undefined;
  const checkpoint = restoreTurnCheckpoint(blob, main);
  const pins = checkpoint.computerMode
    ? [checkpoint.computerMode.main, checkpoint.computerMode.computer]
    : checkpoint.backupModel
      ? [checkpoint.backupModel]
      : [];
  if (!pins.length) return undefined;
  const has = (provider: string, id: string, connectionId?: string) =>
    pins.some(
      (pin) => pin.provider === provider && pin.id === id && pin.connectionId === connectionId,
    );
  const resolver = async (provider: string, id: string, connectionId?: string) => {
    const pin = pins.find(
      (candidate) =>
        candidate.provider === provider &&
        candidate.id === id &&
        candidate.connectionId === connectionId,
    );
    if (!pin || !connectionId) throw new Error("Turn checkpoint requires its pinned connection");
    const model = await resolve(provider, id, connectionId, pin.thinkingLevel ?? undefined);
    if (
      model.connectionId !== connectionId ||
      model.provider !== provider ||
      model.id !== id ||
      (model.oauth ? "oauth" : "api-key") !== pin.auth
    )
      throw new Error("Pinned turn model is unavailable");
    return model;
  };
  return Object.assign(resolver, {
    checkpoint,
    has,
    hasModel: (provider: string, id: string) =>
      pins.some((pin) => pin.provider === provider && pin.id === id),
  });
}
