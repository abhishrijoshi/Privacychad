import { securityEventMetadata } from "@rakazo/db";
import { describe, expect, it } from "vitest";
import { auditModelEgress } from "./model-egress-audit.js";

describe("auditModelEgress", () => {
  it("keeps the per-kind counts through the audit store's metadata filter", () => {
    const recorded: Parameters<Parameters<typeof auditModelEgress>[2] & object>[0][] = [];
    auditModelEgress(
      {
        mode: "redact",
        provider: "xai",
        model: "grok",
        host: "api.x.ai",
        swapped: { email: 1, phone: 1, secret: 1 },
        swaps: [],
        strippedHeaders: 8,
      },
      { spaceId: "space-1", botId: "bot-1" },
      async (input) => {
        recorded.push(input);
      },
    );
    expect(securityEventMetadata(recorded[0]?.metadata)).toMatchObject({
      swapped_total: 3,
      swapped_kinds: "1 email, 1 phone, 1 secret",
    });
  });
});
