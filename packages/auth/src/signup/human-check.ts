import type { HumanCheckProvider } from "@rakazo/adapter-kit";
import { HumanCheckUnavailableError } from "@rakazo/adapter-kit";
import { HUMAN_CHECK_HEADER } from "@rakazo/contracts";
import { getLogger } from "@rakazo/logging";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { SEND_SIGN_IN_CODE_PATH } from "../sign-in-code.js";

/**
 * Asks for a passed human check where an email address can make an account: password sign-up, and
 * the emailed code that creates one on first use. Signing in with a password, a passkey or a
 * provider is left alone, so people who have an account are not asked.
 *
 * A code request without a check still reaches an existing account. For an unknown address nothing
 * is sent and the answer is the same, so replies do not reveal which accounts exist.
 */
export function humanCheck(provider: HumanCheckProvider): BetterAuthPlugin {
  return {
    id: "human-check",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/sign-up/email" || ctx.path === SEND_SIGN_IN_CODE_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const token = ctx.headers?.get(HUMAN_CHECK_HEADER);
            if (token) return requirePassed(provider, token);
            if (ctx.path === "/sign-up/email")
              throw new APIError("BAD_REQUEST", {
                code: "HUMAN_CHECK_REQUIRED",
                message: "Update the app to make an account, or sign up on the website",
              });
            const email = String(ctx.body?.email ?? "")
              .trim()
              .toLowerCase();
            if (!(await ctx.context.internalAdapter.findUserByEmail(email)))
              return ctx.json({ success: true });
          }),
        },
      ],
    },
  };
}

async function requirePassed(provider: HumanCheckProvider, token: string): Promise<void> {
  let passed: boolean;
  try {
    passed = await provider.verify(token);
  } catch (error) {
    if (!(error instanceof HumanCheckUnavailableError)) throw error;
    getLogger().error("human check unavailable", error);
    throw new APIError("SERVICE_UNAVAILABLE", {
      code: "HUMAN_CHECK_UNAVAILABLE",
      message: "The human check is not answering. Try again in a moment.",
    });
  }
  if (!passed)
    throw new APIError("FORBIDDEN", {
      code: "HUMAN_CHECK_FAILED",
      message: "Could not confirm you’re human. Try again.",
    });
}
