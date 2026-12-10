import type { AdapterContext } from "@rakazo/adapter-kit";
import { hasLab } from "@rakazo/contracts";
import type { PrismaClient, PrivacyActivityInput } from "@rakazo/db";
import { recordPrivacyActivity, runAsSystem } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { auditModelEgress } from "./model-egress-audit.js";
import type { ModelEgressEvent } from "./privacy-guard.js";

// A model call checks its owner's labs at most this often, not once per request.
const LABS_TTL_MS = 60_000;

interface ActivityDeps {
  record: (input: PrivacyActivityInput) => Promise<unknown>;
  userLabs: (userId: string) => Promise<readonly string[] | null | undefined>;
  now?: () => number;
}

/**
 * Saves what each model request hid, for the Privacy activity page, for owners with that lab on.
 * Everyone else's requests save nothing here.
 */
export function privacyActivityRecorder(deps: ActivityDeps) {
  const now = deps.now ?? Date.now;
  const labs = new Map<string, { at: number; enabled: Promise<boolean> }>();
  const enabledFor = (userId: string) => {
    const cached = labs.get(userId);
    if (cached && now() - cached.at < LABS_TTL_MS) return cached.enabled;
    const enabled = deps.userLabs(userId).then(
      (stored) => hasLab(stored, "privacy_activity"),
      () => false,
    );
    labs.set(userId, { at: now(), enabled });
    return enabled;
  };

  return (event: ModelEgressEvent, context: Partial<AdapterContext> | undefined): void => {
    const { spaceId, userId } = context ?? {};
    if (!spaceId || !userId) return;
    void bestEffort(
      "record privacy activity",
      enabledFor(userId).then((enabled) =>
        enabled
          ? deps.record({
              spaceId,
              userId,
              botId: context?.botId ?? null,
              runId: event.runId ?? context?.runId ?? null,
              provider: event.provider,
              model: event.model,
              host: event.host,
              swaps: event.swaps,
            })
          : undefined,
      ),
    );
  };
}

/** Each model request's audit entry, plus its Privacy activity row for owners with the lab on. */
export function modelEgressRecorder(prisma: PrismaClient) {
  const activity = privacyActivityRecorder({
    record: (input) => recordPrivacyActivity(prisma, input),
    userLabs: async (userId) =>
      (
        await runAsSystem("read labs for privacy activity", () =>
          prisma.user.findUnique({ where: { id: userId }, select: { labs: true } }),
        )
      )?.labs,
  });
  return (event: ModelEgressEvent, context: Partial<AdapterContext> | undefined) => {
    auditModelEgress(event, context);
    activity(event, context);
  };
}
