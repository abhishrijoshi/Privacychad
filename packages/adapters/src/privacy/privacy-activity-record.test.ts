import { flush } from "@rakazo/core/test-async";
import type { PrivacyActivityInput } from "@rakazo/db";
import { describe, expect, it } from "vitest";
import { privacyActivityRecorder } from "./privacy-activity-record.js";
import type { ModelEgressEvent } from "./privacy-guard.js";

const event: ModelEgressEvent = {
  mode: "redact",
  provider: "xai",
  model: "grok",
  host: "api.x.ai",
  runId: "run-1",
  swapped: { email: 1 },
  swaps: [{ kind: "email", masked: "al••••om", fake: "arlo.fenwick1@example.com" }],
  strippedHeaders: 8,
};

function setup(labs: Record<string, string[]>) {
  const recorded: PrivacyActivityInput[] = [];
  const lookups: string[] = [];
  let clock = 0;
  const record = privacyActivityRecorder({
    record: async (input) => recorded.push(input),
    userLabs: async (userId) => {
      lookups.push(userId);
      return labs[userId];
    },
    now: () => clock,
  });
  return { record, recorded, lookups, advance: (ms: number) => (clock += ms) };
}

describe("privacyActivityRecorder", () => {
  it("saves a request's swaps only for owners with the lab on", async () => {
    const { record, recorded } = setup({ on: ["privacy_activity"], off: ["board"] });
    record(event, { spaceId: "space-1", userId: "on", botId: "bot-1" });
    record(event, { spaceId: "space-1", userId: "off", botId: "bot-1" });
    await flush();
    expect(recorded).toEqual([
      {
        spaceId: "space-1",
        userId: "on",
        botId: "bot-1",
        runId: "run-1",
        provider: "xai",
        model: "grok",
        host: "api.x.ai",
        swaps: event.swaps,
      },
    ]);
  });

  it("saves nothing for a request outside a person's Space", async () => {
    const { record, recorded, lookups } = setup({ on: ["privacy_activity"] });
    record(event, { userId: "on" });
    record(event, undefined);
    await flush();
    expect(recorded).toEqual([]);
    expect(lookups).toEqual([]);
  });

  it("reads an owner's labs once a minute, not once per request", async () => {
    const { record, lookups, advance } = setup({ on: ["privacy_activity"] });
    record(event, { spaceId: "space-1", userId: "on" });
    record(event, { spaceId: "space-1", userId: "on" });
    await flush();
    expect(lookups).toEqual(["on"]);
    advance(60_000);
    record(event, { spaceId: "space-1", userId: "on" });
    await flush();
    expect(lookups).toEqual(["on", "on"]);
  });
});
