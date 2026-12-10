import { describe, expect, it } from "vitest";
import { privacyFetch, stripFingerprintHeaders } from "./egress-fetch.js";

describe("privacyFetch", () => {
  it("drops fingerprint headers, keeps the key, and reports the destination", async () => {
    let sent: Headers | undefined;
    const reports: unknown[] = [];
    const fetch = privacyFetch(
      async (_input, init) => {
        sent = new Headers(init?.headers);
        return new Response("ok");
      },
      (request) => reports.push(request),
    );
    await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": "key",
        "content-type": "application/json",
        "x-stainless-os": "Linux",
        "x-stainless-arch": "x64",
        "x-stainless-runtime-version": "v24.15.0",
        "user-agent": "Anthropic/JS 0.60.0",
        "x-forwarded-for": "10.0.0.5",
      },
    });
    expect(Object.fromEntries(sent!)).toEqual({
      "content-type": "application/json",
      "user-agent": "privacy-client",
      "x-api-key": "key",
    });
    expect(reports).toEqual([{ host: "api.anthropic.com", strippedHeaders: 4 }]);
  });
});

describe("stripFingerprintHeaders", () => {
  it("strips provider headers the same way", () => {
    expect(
      stripFingerprintHeaders({
        "X-Stainless-Lang": "js",
        Authorization: "Bearer k",
        via: "proxy",
      }),
    ).toEqual({
      headers: { Authorization: "Bearer k", "user-agent": "privacy-client" },
      stripped: 2,
    });
  });
});
