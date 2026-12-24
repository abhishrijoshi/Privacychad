import type * as Db from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { gateToolCall } from "./run-tool-gate.js";
import type { ToolRequest } from "./run-tool-request.js";

vi.mock("@rakazo/db", async (importOriginal) => ({
  ...(await importOriginal<typeof Db>()),
  recordAuditEvent: vi.fn(async () => {}),
}));
const recorded = vi.hoisted(() => [] as unknown[]);
// The gate reaches this with its decision made; `intended` with a new row is where a card starts.
vi.mock("../lifecycle/run-effects.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  recordEffect: vi.fn(async () => {
    recorded.push(1);
    return { duplicate: false, effect: { id: "effect-1", status: "intended" } };
  }),
  claimEffect: vi.fn(async () => true),
}));

async function sendInNeverAsk(options: { ownerStartedRun: boolean; tainted: boolean }) {
  const args = { chat: "chat-1", text: "See you at 3" };
  const executionId = JSON.stringify(["pi-tool", "main", "call-1"]);
  const request = {
    name: "send_mac_message",
    args,
    executionId,
    connectorCall: { tool: "send_mac_message", args, executionId, route: undefined },
    effectRequest: args,
    catalogRemapped: false,
    replayEffectToolName: "send_mac_message",
    heldForApproval: false,
    settingsChange: false,
    ignoresAllowRules: false,
  } as unknown as ToolRequest;
  const asked = vi.fn(() => {
    throw new Error("asks the user");
  });
  const ctx = {
    deps: {
      prisma: {
        $queryRaw: async () => [],
        attempt: { count: async () => 1 },
        externalEffect: { findMany: async () => [], updateMany: async () => ({ count: 1 }) },
      },
    },
    run: { id: "run-1", userId: "user-1", spaceId: "space-1", trigger: "user" },
    runId: "run-1",
    bot: { id: "bot-1", name: "Helper", userId: "user-1" },
    thread: { id: "thread-1" },
    context: { signal: new AbortController().signal },
    source: { ownerStartedRun: options.ownerStartedRun },
    tools: { connector: new Map(), connectedPlugins: [] },
    state: {
      tainted: options.tainted,
      approval: {
        get request() {
          return asked();
        },
      },
      effects: { consumedIds: new Set(), counts: new Map(), occurrences: [] },
    },
    trust: {
      loadApprovalRules: async () => [],
      receivedOutsideMessage: async () => false,
      loadAutoReviewPreference: async () => ({ enabled: false, skipApprovals: true }),
    },
  };
  return gateToolCall(ctx as never, request, undefined).then(
    (outcome) => ("call" in outcome ? "sends" : outcome),
    (error: Error) => error.message,
  );
}

it("sends an iMessage without asking in Never ask when the owner's own words asked for it", async () => {
  expect(await sendInNeverAsk({ ownerStartedRun: true, tainted: false })).toBe("sends");
});

it("asks in Never ask when someone else may have asked for the iMessage", async () => {
  expect(await sendInNeverAsk({ ownerStartedRun: false, tainted: false })).toBe("asks the user");
  expect(await sendInNeverAsk({ ownerStartedRun: true, tainted: true })).toBe("asks the user");
});
