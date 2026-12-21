import type { CodeNetworkPolicy } from "@rakazo/adapter-kit";
import { DEFAULT_ALLOWED_SITES, NetworkAccessLevelSchema } from "@rakazo/contracts";

/** Computer kinds whose provider enforces Network access for commands. */
const ENFORCING_KINDS = new Set(["docker"]);

interface NetworkAccessReader {
  user: {
    findUnique(args: {
      where: { id: string };
      select: { networkAccess: true; allowedSites: true };
    }): PromiseLike<{ networkAccess: string; allowedSites: string[] } | null>;
  };
}

/**
 * The person's Network access for a command on this computer, or undefined where the provider
 * can't enforce it. A setting that can't be read falls back to the default, Limited with the
 * default sites, never to Full.
 */
export async function codeNetworkFor(
  prisma: NetworkAccessReader,
  userId: string | null | undefined,
  kind: string | null | undefined,
): Promise<CodeNetworkPolicy | undefined> {
  if (!kind || !ENFORCING_KINDS.has(kind)) return undefined;
  const fallback: CodeNetworkPolicy = { level: "limited", sites: [...DEFAULT_ALLOWED_SITES] };
  if (!userId) return fallback;
  const user = await prisma.user
    .findUnique({ where: { id: userId }, select: { networkAccess: true, allowedSites: true } })
    .then(
      (row) => row,
      () => null,
    );
  if (!user) return fallback;
  const level = NetworkAccessLevelSchema.safeParse(user.networkAccess);
  return { level: level.success ? level.data : "limited", sites: [...user.allowedSites] };
}
