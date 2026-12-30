import type { HumanCheckPage, HumanCheckProvider } from "@rakazo/adapter-kit";
import { HumanCheckUnavailableError } from "@rakazo/adapter-kit";
import { readBoundedJsonResponse } from "@rakazo/core";
import { z } from "zod";

const ORIGIN = "https://challenges.cloudflare.com";
/** Set on the check and compared on verification, so a token made for another form is refused. */
const ACTION = "sign-up";
const MAX_TOKEN_LENGTH = 2_048;
const MAX_RESPONSE_BYTES = 8_192;

const verificationSchema = z.object({
  success: z.boolean(),
  hostname: z.string().nullish(),
  action: z.string().nullish(),
  "error-codes": z.array(z.string()).optional(),
  // Only Cloudflare's published test secrets set this; their answers name no real host or action.
  metadata: z.object({ result_with_testing_key: z.boolean().nullish() }).nullish(),
});

export interface TurnstileConfig {
  siteKey: string;
  secretKey: string;
}

/** Cloudflare Turnstile. The person's address is not sent on, only the token their browser got. */
export class TurnstileHumanCheck implements HumanCheckProvider {
  constructor(
    private readonly config: TurnstileConfig,
    /** The hosts this deployment serves the check's page on. */
    private readonly hostnames: readonly string[],
    private readonly dependencies: { fetch?: typeof fetch; timeoutMs?: number } = {},
  ) {}

  describe() {
    return {
      id: "turnstile",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { humanCheck: true as const },
    };
  }

  page({ theme, locale }: { theme: "light" | "dark"; locale: string }): HumanCheckPage {
    const options = JSON.stringify({
      sitekey: this.config.siteKey,
      action: ACTION,
      theme,
      language: locale.toLowerCase(),
      size: "flexible",
      // Nearly everyone passes unseen; the box shows only when Cloudflare wants a click.
      appearance: "interaction-only",
      "refresh-expired": "auto",
    }).replaceAll("<", "\\u003c");
    return {
      origins: [ORIGIN],
      scriptUrl: `${ORIGIN}/turnstile/v0/api.js?render=explicit`,
      setup: `turnstile.render("#check", Object.assign(${options}, {
        callback: passed,
        "error-callback": () => { failed(); return true; },
        "unsupported-callback": failed,
        "before-interactive-callback": show,
        "after-interactive-callback": hide,
      }));`,
    };
  }

  async verify(token: string, signal?: AbortSignal): Promise<boolean> {
    if (!token || token.length > MAX_TOKEN_LENGTH) return false;
    const timeout = AbortSignal.timeout(this.dependencies.timeoutMs ?? 5_000);
    let result: z.infer<typeof verificationSchema>;
    try {
      const response = await (this.dependencies.fetch ?? fetch)(
        `${ORIGIN}/turnstile/v0/siteverify`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ secret: this.config.secretKey, response: token }),
          redirect: "error",
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        },
      );
      result = verificationSchema.parse(
        await readBoundedJsonResponse(response, MAX_RESPONSE_BYTES),
      );
    } catch (cause) {
      throw new HumanCheckUnavailableError({ cause });
    }
    if (!result.success) {
      const codes = result["error-codes"] ?? [];
      // Cloudflare's own fault, or a wrong secret here: neither says anything about the person.
      if (codes.some((code) => code === "internal-error" || code.endsWith("-input-secret")))
        throw new HumanCheckUnavailableError({ cause: new Error(codes.join(", ")) });
      return false;
    }
    if (result.metadata?.result_with_testing_key) return true;
    return result.action === ACTION && this.hostnames.includes(result.hostname ?? "");
  }
}
