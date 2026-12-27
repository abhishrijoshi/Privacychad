import { ORPCError } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import { requireAdmin } from "../auth/admins.js";
import type { RouterDeps } from "../router.js";
import type { RouterContext } from "../routes/context.js";

export function creatorRoutes({ deps, authed }: RouterContext) {
  const ok = { ok: true as const };
  return {
    list: authed.creators.list.handler(async ({ context }) =>
      (await requireCreators(deps, context.actor)).list(),
    ),
    save: authed.creators.save.handler(async ({ context, input }) => {
      await (await requireCreators(deps, context.actor)).save(input);
      return ok;
    }),
    attach: authed.creators.attach.handler(async ({ context, input }) => {
      await (await requireCreators(deps, context.actor)).attach(input.id, input.email);
      return ok;
    }),
    markPaid: authed.creators.markPaid.handler(async ({ context, input }) => {
      const creators = await requireCreators(deps, context.actor);
      await creators.markPaid(input.id, input.amountMinor, context.actor.userId);
      return ok;
    }),
  };
}

async function requireCreators(deps: RouterDeps, actor: Actor) {
  await requireAdmin(deps, actor.userId);
  if (!deps.billing?.creators)
    throw new ORPCError("NOT_FOUND", { message: "Payments are not set up on this server" });
  return deps.billing.creators;
}
