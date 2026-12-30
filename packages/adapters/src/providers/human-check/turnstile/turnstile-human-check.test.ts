import { HumanCheckUnavailableError } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { TurnstileHumanCheck } from "./turnstile-human-check.js";

const config = { siteKey: "site-key", secretKey: "secret-key" };
const passed = { success: true, action: "sign-up", hostname: "app.example.test" };

function check(answer: () => Response | Promise<Response>, timeoutMs?: number) {
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => answer());
  const provider = new TurnstileHumanCheck(config, ["app.example.test"], { fetch, timeoutMs });
  return { fetch, provider };
}

describe("TurnstileHumanCheck", () => {
  it("accepts a token Cloudflare confirms for this form and host", async () => {
    const { fetch, provider } = check(() => Response.json(passed));
    expect(await provider.verify("token")).toBe(true);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(JSON.parse(String(init?.body))).toEqual({ secret: "secret-key", response: "token" });
  });

  it.each([
    ["refused", { success: false, "error-codes": ["invalid-input-response"] }],
    ["used before or expired", { success: false, "error-codes": ["timeout-or-duplicate"] }],
    ["made on another site", { ...passed, hostname: "other.example.test" }],
    ["made for another form", { ...passed, action: "contact" }],
    ["without a host", { success: true, action: "sign-up" }],
  ])("refuses a token %s", async (_name, answer) => {
    expect(await check(() => Response.json(answer)).provider.verify("token")).toBe(false);
  });

  it.each(["", "x".repeat(2_049)])("refuses a malformed token without asking", async (token) => {
    const { fetch, provider } = check(() => Response.json(passed));
    expect(await provider.verify(token)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["its own error", () => Response.json({ success: false, "error-codes": ["internal-error"] })],
    [
      "a wrong secret",
      () => Response.json({ success: false, "error-codes": ["invalid-input-secret"] }),
    ],
    ["a gateway page", () => new Response("<html>", { status: 502 })],
    ["no connection", () => Promise.reject(new TypeError("fetch failed"))],
  ])("says the check is unavailable, not failed, on %s", async (_name, answer) => {
    await expect(check(answer).provider.verify("token")).rejects.toBeInstanceOf(
      HumanCheckUnavailableError,
    );
  });

  it("stops waiting for an answer that does not come", async () => {
    const fetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
        ),
    );
    const provider = new TurnstileHumanCheck(config, ["app.example.test"], {
      fetch,
      timeoutMs: 10,
    });
    await expect(provider.verify("token")).rejects.toBeInstanceOf(HumanCheckUnavailableError);
  });

  it("puts the public key on the page and never the secret", () => {
    const page = check(() => Response.json(passed)).provider.page({
      theme: "dark",
      locale: "pt-BR",
    });
    expect(page.setup).toContain('"sitekey":"site-key"');
    expect(page.setup).toContain('"language":"pt-br"');
    expect(JSON.stringify(page)).not.toContain("secret-key");
  });
});
