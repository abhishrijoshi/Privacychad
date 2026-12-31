import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";

/** Runs every cleanup even when one fails, then reports the first failure. */
export async function allThenThrow(work: readonly (Promise<unknown> | undefined)[]) {
  const failed = (await Promise.allSettled(work)).find((outcome) => outcome.status === "rejected");
  if (failed) throw failed.reason;
}

/** Cuts off the apps this person signed in to privacychad through MCP sign-in. */
export async function revokeMcpOAuthGrants(
  prisma: Pick<PrismaClient, "oauthConsent" | "oauthRefreshToken" | "oauthAccessToken">,
  userId: string,
) {
  await prisma.oauthConsent.deleteMany({ where: { userId } });
  await prisma.oauthRefreshToken.deleteMany({ where: { userId } });
  await prisma.oauthAccessToken.deleteMany({ where: { userId } });
}

/** Installed page apps and MCP clients hold their own tokens, which outlive a session. */
export function revokeAccountWideGrants(
  prisma: Pick<
    PrismaClient,
    "pageApp" | "oauthConsent" | "oauthRefreshToken" | "oauthAccessToken"
  >,
  userId: string,
) {
  return runAsSystem("revoke page apps and MCP sign-ins with every sign-in", () =>
    allThenThrow([
      prisma.pageApp.deleteMany({ where: { userId } }),
      revokeMcpOAuthGrants(prisma, userId),
    ]),
  );
}
