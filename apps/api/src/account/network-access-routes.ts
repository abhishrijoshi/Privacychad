import type { NetworkAccess, NetworkAccessLevel } from "@rakazo/contracts";
import { DEFAULT_ALLOWED_SITES, NetworkAccessLevelSchema } from "@rakazo/contracts";
import { accountPreferencesChangesScope } from "@rakazo/db";
import type { RouterContext } from "../routes/context.js";

const SELECT = { networkAccess: true, allowedSites: true } as const;

function networkAccessDto(
  row: { networkAccess: string; allowedSites: string[] } | null,
): NetworkAccess {
  const level = NetworkAccessLevelSchema.safeParse(row?.networkAccess);
  return {
    // An unknown stored level reads as the safe default.
    level: level.success ? level.data : ("limited" satisfies NetworkAccessLevel),
    sites: row?.allowedSites ?? [...DEFAULT_ALLOWED_SITES],
    defaults: [...DEFAULT_ALLOWED_SITES],
  };
}

/** The person's Network access setting: it belongs to them, across the Spaces they use. */
export function networkAccessRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  return {
    networkAccess: {
      get: authed.networkAccess.get.handler(async ({ context }) =>
        networkAccessDto(
          await deps.prisma.user.findUnique({
            where: { id: context.actor.userId },
            select: SELECT,
          }),
        ),
      ),
      update: authed.networkAccess.update.handler(async ({ context, input }) => {
        const row = await deps.prisma.user.update({
          where: { id: context.actor.userId },
          data: {
            ...(input.level ? { networkAccess: input.level } : {}),
            ...(input.sites ? { allowedSites: [...new Set(input.sites)] } : {}),
          },
          select: SELECT,
        });
        await deps.events.publishSpaceChange?.(
          accountPreferencesChangesScope(context.actor.userId),
          "preferences",
        );
        return networkAccessDto(row);
      }),
    },
  };
}
