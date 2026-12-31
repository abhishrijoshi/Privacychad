import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EmailEmulator, FakeSandboxProvider } from "@rakazo/adapters";
import { HUMAN_CHECK_HEADER } from "@rakazo/contracts";
import { asSystem } from "@rakazo/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const origin = "https://app.example.test";
const password = "a long enough password";

describe.skipIf(!databaseUrl)("the human check on new accounts", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let dataDir: string;
  const email = new EmailEmulator();
  const stamp = randomUUID().slice(0, 8);
  const address = (name: string) => `${name}-${stamp}@example.test`;
  /** Cloudflare's side: each issued token works once. */
  const tokens = new Set<string>();
  let reachable = true;
  const issue = () => {
    const token = randomUUID();
    tokens.add(token);
    return token;
  };

  // Before each test, since the test setup puts the real one back after it.
  beforeEach(() => {
    reachable = true;
    const network = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url !== "https://challenges.cloudflare.com/turnstile/v0/siteverify")
        return network(input, init);
      if (!reachable) throw new TypeError("fetch failed");
      const { response } = JSON.parse(String(init?.body)) as { response: string };
      return tokens.delete(response)
        ? Response.json({ success: true, action: "sign-up", hostname: "app.example.test" })
        : Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
    });
  });
  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "rakazo-human-"));
    handles = await createApp({
      databaseUrl: databaseUrl!,
      dataDir,
      sandboxProvider: "fake",
      sandbox: new FakeSandboxProvider(),
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      signupAllowlist: "",
      webOrigin: origin,
      authUrl: origin,
      email,
      turnstile: { siteKey: "test-site-key", secretKey: "test-secret-key" },
    });
  });
  afterAll(async () => {
    await handles.stop();
    await rm(dataDir, { recursive: true, force: true });
  });

  const post = (path: string, body: object, token?: string) =>
    handles.app.request(`/api/auth/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        ...(token ? { [HUMAN_CHECK_HEADER]: token } : {}),
      },
      body: JSON.stringify(body),
    });
  const signUp = (to: string, token?: string) =>
    post("sign-up/email", { email: to, password, name: "Ada" }, token);
  const sendCode = (to: string, token?: string) =>
    post("email-otp/send-verification-otp", { email: to, type: "sign-in" }, token);
  const exists = async (to: string) =>
    Boolean(
      await asSystem(handles.prisma).user.findUnique({
        where: { email: to },
        select: { id: true },
      }),
    );
  const mailed = (to: string) => email.sent.filter((message) => String(message.to) === to).length;

  it("tells apps to ask, and serves the check's page with its own policy", async () => {
    const capabilities = await handles.app.request("/api/auth/capabilities");
    expect(await capabilities.json()).toMatchObject({ humanCheck: true });
    const page = await handles.app.request("/api/human-check?theme=dark&locale=pt-BR");
    expect(page.status).toBe(200);
    const policy = page.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'self'");
    const html = await page.text();
    const nonce = /script-src 'nonce-([^']+)'/.exec(policy)?.[1];
    expect(html).toContain(`<script nonce="${nonce}">`);
    expect(html).toContain("test-site-key");
    expect(html).not.toContain("test-secret-key");
    const odd = await handles.app.request(
      `/api/human-check?theme=${encodeURIComponent('"><script>')}&locale=${encodeURIComponent("</script>")}`,
    );
    expect(await odd.text()).toContain('"language":"auto"');
  });

  it("makes a password account only with a check that passes", async () => {
    const to = address("password");
    const missing = await signUp(to);
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ code: "HUMAN_CHECK_REQUIRED" });
    const made = await signUp(to, "made-up");
    expect(made.status).toBe(403);
    expect(await made.json()).toMatchObject({ code: "HUMAN_CHECK_FAILED" });
    reachable = false;
    const down = await signUp(to, issue());
    expect(down.status).toBe(503);
    expect(await down.json()).toMatchObject({ code: "HUMAN_CHECK_UNAVAILABLE" });
    expect(await exists(to)).toBe(false);
    reachable = true;

    const token = issue();
    expect((await signUp(to, token)).status).toBe(200);
    expect(await exists(to)).toBe(true);
    const again = await signUp(address("reused"), token);
    expect(again.status).toBe(403);
    expect(await exists(address("reused"))).toBe(false);
  });

  it("refuses another path to the same sign-up", async () => {
    for (const path of ["sign-up/email/", "sign-up//email", "sign-up/email?x=1", "Sign-Up/Email"])
      expect((await post(path, { email: address("path"), password, name: "Ada" })).ok).toBe(false);
    expect(await exists(address("path"))).toBe(false);
  });

  it("mails a code to a new address only after the check, and says the same either way", async () => {
    const to = address("code");
    const without = await sendCode(to);
    expect(without.status).toBe(200);
    expect(mailed(to)).toBe(0);
    const known = address("known");
    await signUp(known, issue());
    const before = mailed(known);
    const existing = await sendCode(known.toUpperCase());
    expect(existing.status).toBe(200);
    expect(await existing.json()).toEqual(await without.json());
    // Delivery runs after the answer.
    await vi.waitFor(() => expect(mailed(known)).toBe(before + 1));

    expect((await sendCode(to, "made-up")).status).toBe(403);
    expect(mailed(to)).toBe(0);
    expect((await sendCode(to, issue())).status).toBe(200);
    await vi.waitFor(() => expect(mailed(to)).toBe(1));
  });

  it("asks nothing of someone signing in with a password", async () => {
    const to = address("returning");
    await signUp(to, issue());
    reachable = false;
    const response = await post("sign-in/email", { email: to, password });
    expect(((await response.json()) as { code?: string }).code ?? "").not.toMatch(/HUMAN_CHECK/);
  });
});
