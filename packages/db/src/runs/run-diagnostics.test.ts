import { expect, it } from "vitest";
import { readRunDiagnostics } from "./run-diagnostics.js";

const scope = { userId: "owner", spaceId: "space", threadId: "chat" };

it("separates server wait from tool time without leaking stored text into public reports", async () => {
  const run = {
    id: "private-run",
    status: "failed",
    trigger: "user",
    error: "private-provider-message",
    modelProvider: "private-host",
    sourceMessage: { createdAt: new Date(0) },
    createdAt: new Date(1000),
    startedAt: new Date(2000),
    firstResponseAt: new Date(300000),
    completedAt: new Date(305000),
    _count: { attempts: 2 },
  };
  const usage = (
    provider: string,
    model: string,
    totalTokens: number,
    operationKind = "answer",
  ) => ({
    provider,
    model,
    operationKind,
    _sum: { totalTokens },
  });
  const events = [
    { name: "shell", durationMs: 2000, outcome: "succeeded", executionId: "private-id" },
    { name: "private-connector", durationMs: 280000, outcome: "error", error: "private-error" },
  ].map((payload) => ({ id: "private-event", payload }));
  const db = {
    run: { findFirst: async () => run },
    event: { findMany: async () => events },
    usageRecord: {
      groupBy: async () => [
        usage("anthropic", "private-model", 100),
        usage("private-host", "private-steps-model", 14),
        usage("openai", "private-judge", 5, "review"),
      ],
    },
  };
  const report = await readRunDiagnostics(db as never, scope);
  expect(report).toContain("First response: 5m 00s");
  expect(report).toContain("Waiting to start: 1s");
  expect(report).toContain("Start to first response: 4m 58s");
  expect(report).toContain("other · 4m 40s · error\nshell · 2s · succeeded");
  expect(report).toContain("Provider: anthropic\nModels used: 2");
  expect(report).toContain("Tokens: 119");
  expect(report?.replace("privacychad", "")).not.toContain("private");
});

it("does not substitute the latest run for a missing or out-of-chat message", async () => {
  const db = { message: { findFirst: async () => null } };
  expect(await readRunDiagnostics(db as never, scope, { messageId: "missing" })).toBeNull();
});
