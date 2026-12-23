import { ORPCError } from "@orpc/server";
import { loadUserIncomingCalls } from "@rakazo/adapters";
import type { RouterContext } from "../routes/context.js";
import { HEARTBEAT, withHeartbeats } from "../routes/shared.js";

/**
 * The refusal comes before the stream: thrown inside it, the answer would already be a 200, and a
 * client would take it for a dropped connection and reconnect at once, for ever.
 */
export function incomingCallStream({ authed, deps }: RouterContext) {
  return authed.notifications.subscribeCalls.handler(async ({ context }) => {
    const { followIncomingCalls } = deps.events;
    if (!deps.env?.phoneCallsEnabled || !followIncomingCalls) throw new ORPCError("NOT_FOUND");
    const { userId } = context.actor;
    const signals = withHeartbeats(context, (signal) => followIncomingCalls(userId, signal));
    return (async function* () {
      for await (const next of signals) {
        yield next === HEARTBEAT
          ? { type: "heartbeat" as const }
          : {
              type: "incoming.calls" as const,
              payload: {
                calls: await loadUserIncomingCalls(deps.prisma, userId),
              },
            };
      }
    })();
  });
}
