import { offeredBuiltinToolNames } from "@rakazo/contracts";
import { expect, it } from "vitest";
import {
  memoryProviderConnectionLabel,
  memoryProviderDescriptors,
} from "../memory/memory-provider-factory.js";
import { deploymentMessagingDescriptor } from "../messaging/deployment-messaging-codecs.js";
import { configuredBillingProviders } from "../providers/billing/configured.js";
import { selectBuiltinToolsForRun } from "../runs/tools/run-tool-selection.js";

it("tells bots nothing about features that wait for the owner's choice", () => {
  const tools = selectBuiltinToolsForRun({
    graphicalToolsAllowed: true,
    groupId: null,
    trigger: "user",
    semanticMemoryEnabled: true,
    historyRetrievalEnabled: true,
    messagingChannelRun: false,
    hasTeammates: true,
    hasGroups: true,
    fleetManagement: true,
    collectionsEnabled: true,
  });
  const names = tools.map((tool) => tool.name);
  expect(names).toEqual(expect.arrayContaining(["save_collection", "message_bot"]));
  expect(names).not.toContain("emit_event");
  expect(JSON.stringify(tools)).not.toMatch(/event topic|published as an event|build a page on/);
  expect(offeredBuiltinToolNames()).not.toContain("emit_event");
});

it("leaves waiting services and settings out of the forms and refuses them", () => {
  const providers = memoryProviderDescriptors();
  expect(providers.map((entry) => entry.id)).toContain("honcho");
  expect(providers.map((entry) => entry.id)).not.toContain("caura");
  expect(memoryProviderConnectionLabel("caura", {})).toBeUndefined();
  expect(JSON.stringify(providers)).not.toContain("indexNotes");
  expect(deploymentMessagingDescriptor("telegram").fields.map((field) => field.key)).toEqual([
    "botToken",
    "webhookSecret",
  ]);
  const appStoreBillingConfig = JSON.stringify({
    issuerId: "issuer",
    keyId: "key",
    privateKey: "unused",
    bundleId: "test.example.app",
  });
  expect(configuredBillingProviders({ appStoreBillingConfig }).stores).toEqual([]);
});
