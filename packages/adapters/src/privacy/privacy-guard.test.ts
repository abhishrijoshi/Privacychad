import type { Api, AssistantMessageEvent, Model } from "@earendil-works/pi-ai";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { afterEach, describe, expect, it, vi } from "vitest";
import { observedPiStream } from "../runtime/pi/usage/pi-usage.js";
import type { ModelEgressEvent } from "./privacy-guard.js";
import { privacyGuard } from "./privacy-guard.js";
import { PRIVACY_NOTE } from "./privacy-note.prompt.js";

const model: Model<Api> = {
  provider: "openrouter",
  id: "fixture",
  api: "openai-completions",
  name: "fixture",
  baseUrl: "https://model.example.test/v1",
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 4096,
  maxTokens: 256,
};

const KEY = "ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";

/** A provider that answers with the email it was sent, split mid-address across two chunks. */
function echoingProvider(sent: { body?: string; headers?: Headers }) {
  return async (_input: unknown, init?: RequestInit) => {
    sent.body = String(init?.body);
    sent.headers = new Headers(init?.headers);
    const email = /[a-z.]+\d+@example\.com/.exec(sent.body)?.[0] ?? "none";
    const frames = [`Writing to ${email.slice(0, 5)}`, `${email.slice(5)} now.`].map((content) => ({
      id: "test",
      choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }],
    }));
    frames.push({ id: "test", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] } as never);
    const body = `${frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join("")}data: [DONE]\n\n`;
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };
}

async function send(env: string | undefined) {
  vi.stubEnv("PRIVACY_GUARD", env);
  const sent: { body?: string; headers?: Headers } = {};
  const egress: ModelEgressEvent[] = [];
  const stream = observedPiStream(
    builtinModels(),
    model,
    {
      systemPrompt: "Help the user.",
      messages: [
        {
          role: "user",
          content: `Email alice@acme.com, phone +91 98765 43210, PAN ABCPE1234F. Token ${KEY}`,
          timestamp: 1,
        },
      ],
    },
    { apiKey: "fake-fixture-key", fetch: echoingProvider(sent) as typeof fetch },
    () => {},
    undefined,
    { operationKind: "answer", runId: `run-${env}` },
    { privacy: { secrets: [], onEgress: (event) => egress.push(event) } },
  );
  let streamed = "";
  for await (const event of stream as AsyncIterable<AssistantMessageEvent>) {
    if (event.type === "text_delta") streamed += event.delta;
  }
  return { sent, egress, streamed, result: await stream.result() };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("privacy guard in observedPiStream", () => {
  it("sends only fakes and streams the real values back", async () => {
    const { sent, egress, streamed, result } = await send("redact");
    expect(sent.body).not.toMatch(/alice@acme\.com|98765|ABCPE1234F|AbCdEfGhIjKl/);
    expect(sent.body).toContain("ghp_FAKE");
    expect(sent.headers?.get("user-agent")).toBe("privacy-client");
    expect([...sent.headers!.keys()].some((name) => name.startsWith("x-stainless"))).toBe(false);
    expect(streamed).toBe("Writing to alice@acme.com now.");
    expect(result.content).toEqual([{ type: "text", text: "Writing to alice@acme.com now." }]);
    expect(egress).toEqual([
      expect.objectContaining({
        mode: "redact",
        host: "model.example.test",
        runId: "run-redact",
        swapped: { email: 1, phone: 1, pan: 1, secret: 1 },
      }),
    ]);
  });

  it("tells a model with tools that private details are stand-ins, with the same words every time", async () => {
    const tools = [{ name: "t", description: "t", parameters: { type: "object" } }] as never;
    const prompt = async (text: string, withTools: boolean) => {
      const guard = privacyGuard(undefined, {}, undefined)!;
      const sent = await guard.context({
        systemPrompt: "Help.",
        messages: [{ role: "user", content: text, timestamp: 1 }],
        ...(withTools ? { tools } : {}),
      });
      return sent.systemPrompt;
    };
    expect(await prompt("mail alice@acme.com", true)).toBe(`Help.\n\n${PRIVACY_NOTE}`);
    expect(await prompt("hello", true)).toBe(`Help.\n\n${PRIVACY_NOTE}`);
    expect(await prompt("hello", false)).toBe("Help.");
  });

  it("sends the request untouched when turned off", async () => {
    const { sent, egress, streamed } = await send("off");
    expect(sent.body).toContain("alice@acme.com");
    expect(sent.body).toContain(KEY);
    expect(egress).toEqual([]);
    expect(streamed).toBe("Writing to none now.");
  });
});
