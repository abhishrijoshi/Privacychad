import type { Context } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import type { PiiKind } from "./pii-detect.js";
import { pseudonymizeContext, restoreMessage } from "./privacy-context.js";
import { PseudonymMap } from "./pseudonymize.js";

const KEY = "ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";

describe("PseudonymMap", () => {
  it("swaps details for fakes and restores them", () => {
    const map = new PseudonymMap("redact");
    const text = "Email alice@acme.com or call +91 98765 43210.";
    const sent = map.pseudonymize(text);
    expect(sent).not.toContain("alice@acme.com");
    expect(sent).not.toContain("98765");
    expect(sent).toMatch(/@example\.com/);
    expect(map.restore(sent, "shown")).toBe(text);
  });

  it("gives a value the same fake every time, and different values different fakes", () => {
    const map = new PseudonymMap("redact");
    const first = map.pseudonymize("a@acme.com");
    expect(map.pseudonymize("again a@acme.com")).toBe(`again ${first}`);
    expect(map.pseudonymize("b@acme.com")).not.toBe(first);
  });

  it("leaves fakes from earlier turns alone instead of swapping them again", () => {
    const map = new PseudonymMap("redact");
    const fake = map.pseudonymize(KEY);
    expect(map.pseudonymize(`earlier reply used ${fake}`)).toBe(`earlier reply used ${fake}`);
  });

  it("keeps secrets as fakes in shown text but restores them for tools", () => {
    const map = new PseudonymMap("redact");
    const fake = map.pseudonymize(KEY);
    expect(fake).toMatch(/^ghp_FAKE/);
    expect(map.restore(fake, "shown")).toBe(fake);
    expect(map.restore(fake, "tool")).toBe(KEY);
  });

  it("never restores secrets in strict mode", () => {
    const map = new PseudonymMap("strict");
    const fake = map.pseudonymize(KEY);
    expect(fake).toBe("[REDACTED_SECRET_1]");
    expect(map.restore(fake, "tool")).toBe(fake);
  });

  it("restores only whole fakes", () => {
    const map = new PseudonymMap("redact");
    const fake = map.pseudonymize("10.1.2.3");
    expect(fake).toBe("192.0.2.1");
    expect(map.restore("192.0.2.1 and 192.0.2.10", "shown")).toBe("10.1.2.3 and 192.0.2.10");
  });

  it("holds back a fake split across streamed chunks", () => {
    const map = new PseudonymMap("redact");
    const fake = map.pseudonymize("alice@acme.com");
    const raw = `Write to ${fake.slice(0, 6)}`;
    const first = map.restoreStreamed(raw, 0, false, "shown");
    expect(first.text).toBe(raw.slice(0, first.next));
    expect(first.text).not.toContain(fake.slice(0, 6));
    const full = `${raw}${fake.slice(6)} today`;
    const rest = map.restoreStreamed(full, first.next, true, "shown");
    expect(first.text + rest.text).toBe("Write to alice@acme.com today");
  });
});

describe("pseudonymizeContext", () => {
  it("swaps every text the provider is sent, without changing the agent's own copy", () => {
    const map = new PseudonymMap("redact");
    const counts = new Map<PiiKind, number>();
    const context = {
      systemPrompt: "The user is alice@acme.com.",
      messages: [
        { role: "user", content: `My key is ${KEY}`, timestamp: 0 },
        {
          role: "assistant",
          content: [
            { type: "text", text: "Calling bob@acme.com" },
            { type: "toolCall", id: "1", name: "send", arguments: { to: "bob@acme.com" } },
          ],
          timestamp: 0,
        },
        {
          role: "toolResult",
          toolCallId: "1",
          toolName: "send",
          content: [{ type: "text", text: "sent to bob@acme.com" }],
          isError: false,
          timestamp: 0,
        },
      ],
    } as unknown as Context;
    const original = JSON.stringify(context);
    const sent = JSON.stringify(pseudonymizeContext(context, map, counts));
    expect(sent).not.toMatch(/acme\.com|AbCdEf/);
    expect(JSON.stringify(context)).toBe(original);
    expect(Object.fromEntries(counts)).toEqual({ email: 4, secret: 1 });
  });

  it("restores a reply's text and its tool-call arguments", () => {
    const map = new PseudonymMap("redact");
    const fakeEmail = map.pseudonymize("bob@acme.com");
    const fakeKey = map.pseudonymize(KEY);
    const reply = restoreMessage(
      {
        role: "assistant",
        content: [
          { type: "text", text: `Sending to ${fakeEmail} with ${fakeKey}` },
          { type: "toolCall", id: "1", name: "send", arguments: { to: fakeEmail, key: fakeKey } },
        ],
      } as never,
      map,
    );
    expect(reply.content).toEqual([
      { type: "text", text: `Sending to bob@acme.com with ${fakeKey}` },
      { type: "toolCall", id: "1", name: "send", arguments: { to: "bob@acme.com", key: KEY } },
    ]);
  });
});
