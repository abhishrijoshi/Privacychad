import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EmailEmulator, FakeSandboxProvider, RazorpayBillingProvider } from "@rakazo/adapters";
import { asSystem } from "@rakazo/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const origin = "https://app.example.test";
const clientId = "test-client.apps.example.test";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

/** Google's token and key endpoints, answering for whichever person is signing in. */
let person: { sub: string; email: string; hd?: string };
let nonce = "";
function googleIdToken() {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "RS256", kid: "test" })}.${encode({
    iss: "https://accounts.google.com",
    aud: clientId,
    iat: now,
    exp: now + 600,
    name: "Demo Person",
    email_verified: true,
    nonce,
    ...person,
  })}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
}

const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

describe.skipIf(!databaseUrl)("signing up with Google", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let dataDir: string;
  const stamp = randomUUID().slice(0, 8);

  // Before each test, since the test setup puts the real one back after it.
  beforeEach(() => {
    const network = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === "https://oauth2.googleapis.com/token")
        return Response.json({
          access_token: "test-access-token",
          expires_in: 3600,
          token_type: "Bearer",
          id_token: googleIdToken(),
        });
      if (url === "https://www.googleapis.com/oauth2/v3/certs")
        return Response.json({
          keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test", alg: "RS256", use: "sig" }],
        });
      return network(input, init);
    });
  });
  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "rakazo-google-"));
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
      email: new EmailEmulator(),
      social: {
        providers: [{ id: "google", name: "Google", clientId, clientSecret: "test-secret" }],
      },
      billing: new RazorpayBillingProvider({
        keyId: "rzp_test_key",
        keySecret: "test-key-secret",
        webhookSecret: "test-webhook-secret",
        publicUrl: origin,
        apiBase: "https://razorpay.test",
        fetch: async () => Response.json({ count: 0, items: [] }),
      }),
    });
  });
  afterAll(async () => {
    await handles.stop();
    await rm(dataDir, { recursive: true, force: true });
  });

  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    handles.app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin, ...headers },
      body: JSON.stringify(body),
    });
  const billing = async (headers: Record<string, string>) => {
    const response = await post("/rpc/billing/status", {}, headers);
    expect(response.status).toBe(200);
    return ((await response.json()) as { json: Record<string, unknown> }).json;
  };
  /** The provider's page, up to the redirect back to this server. */
  function authorize(url: string) {
    const authorization = new URL(url);
    expect(authorization.origin).toBe("https://accounts.google.com");
    expect(authorization.searchParams.get("redirect_uri")).toBe(
      `${origin}/api/auth/callback/google`,
    );
    nonce = authorization.searchParams.get("nonce") ?? "";
    const query = new URLSearchParams({
      code: "test-code",
      state: authorization.searchParams.get("state")!,
    });
    return `${origin}/api/auth/callback/google?${query}`;
  }

  it("signs a browser in and offers the free trial without another email", async () => {
    person = { sub: `web-${stamp}`, email: `web${stamp}@gmail.com` };
    const start = await post("/api/auth/sign-in/social", {
      provider: "google",
      callbackURL: `${origin}/app`,
      newUserCallbackURL: `${origin}/onboarding`,
      errorCallbackURL: `${origin}/sign-in`,
      disableRedirect: true,
    });
    expect(start.status).toBe(200);
    const { url } = (await start.json()) as { url: string };
    const back = await handles.app.request(authorize(url), { headers: { cookie: cookies(start) } });
    expect(back.status).toBe(302);
    expect(back.headers.get("location")).toBe(`${origin}/onboarding`);
    await expect(billing({ cookie: cookies(back) })).resolves.toMatchObject({
      freeTrial: "ready",
      access: true,
    });
    const user = await asSystem(handles.prisma).user.findUniqueOrThrow({
      where: { email: person.email },
    });
    expect(user).toMatchObject({ emailVerified: true, name: "Demo Person" });
  });

  it("returns the phone app its session through its own link", async () => {
    person = { sub: `phone-${stamp}`, email: `phone${stamp}@gmail.com` };
    const native = { origin: "rakazo://", "x-skip-oauth-proxy": "true" };
    const start = await post(
      "/api/auth/sign-in/social",
      {
        provider: "google",
        callbackURL: "privacychad://sign-in",
        errorCallbackURL: "privacychad://sign-in",
        disableRedirect: true,
      },
      native,
    );
    expect(start.status).toBe(200);
    const { url } = (await start.json()) as { url: string };
    const state = start.headers
      .get("set-cookie")
      ?.match(/(?:^|,\s*)(?:__Secure-)?better-auth\.oauth_state=([^;,]*)/)?.[1];
    const params = new URLSearchParams({ authorizationURL: url });
    if (state) params.set("oauthState", decodeURIComponent(state));
    const proxy = await handles.app.request(
      `${origin}/api/auth/expo-authorization-proxy?${params}`,
    );
    expect(proxy.status).toBe(302);
    const back = await handles.app.request(authorize(proxy.headers.get("location")!), {
      headers: { cookie: cookies(proxy) },
    });
    expect(back.status).toBe(302);
    const app = new URL(back.headers.get("location")!);
    expect(`${app.protocol}//${app.host}`).toBe("privacychad://sign-in");
    expect(app.searchParams.get("error")).toBeNull();
    const token = app.searchParams.get("cookie")?.match(/session_token=([^;,\s]+)/)?.[1];
    // The app sends it as a bearer token.
    await expect(
      billing({ authorization: `Bearer ${decodeURIComponent(token!)}` }),
    ).resolves.toMatchObject({
      freeTrial: "ready",
      access: true,
    });
  });

  it("sends a Google account on someone else's mailbox back with a reason", async () => {
    person = { sub: `other-${stamp}`, email: `other-${stamp}@example.test` };
    const start = await post("/api/auth/sign-in/social", {
      provider: "google",
      callbackURL: `${origin}/app`,
      errorCallbackURL: `${origin}/sign-in`,
      disableRedirect: true,
    });
    const { url } = (await start.json()) as { url: string };
    const back = await handles.app.request(authorize(url), { headers: { cookie: cookies(start) } });
    const location = new URL(back.headers.get("location")!);
    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("error")).toBe("EMAIL_VERIFICATION_REQUIRED");
  });
});
