import { othersReachBot, othersWroteToBot } from "@rakazo/adapters";
import { hasLab } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { requireAdmin } from "../auth/admins.js";
import type { RouterDeps } from "../router.js";

/**
 * Letting an agent run commands on the server itself takes the agent's own owner, who is a server
 * admin with the Labs feature on, and that nobody else can use the agent. Anyone who may edit the agent can turn it off.
 */
export async function requireServerAccessGrant(
  deps: Pick<RouterDeps, "prisma" | "env">,
  userId: string,
  bot: { id: string; spaceId: string; userId: string; access: string },
): Promise<void> {
  if (bot.userId !== userId)
    throw new ClientError("FORBIDDEN", "Only this agent's owner can let it use the server.");
  await requireAdmin(deps, userId);
  if (await othersReachBot(deps.prisma, bot))
    throw new ClientError(
      "BAD_REQUEST",
      "Other people can use or change this agent. Make it available only to you first.",
    );
  if (await othersWroteToBot(deps.prisma, bot))
    throw new ClientError(
      "BAD_REQUEST",
      "Someone else has written in this agent's chat, which it still reads. Clear the chat first, or use a new agent.",
    );
  const user = await deps.prisma.user.findUnique({ where: { id: userId }, select: { labs: true } });
  if (!deps.env.serverAccessInstalled || !hasLab(user?.labs, "server_access"))
    throw new ClientError("BAD_REQUEST", "Turn on Server access in Settings → Labs first.");
}
