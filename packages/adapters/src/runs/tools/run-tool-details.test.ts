import { encodeContactSecret, MY_DETAILS_NAME } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { listBotSecrets, storeBotSecret } from "../../secrets/bot-secrets.js";
import { fakeDatabase } from "../../secrets/bot-secrets.test-support.js";
import { EncryptedSecretStore } from "../../secrets/secrets.js";
import { detailsFill, readDetails, vaultDetailsUseOf } from "../../secrets/vault/vault-details.js";
import type { ToolRequest } from "./run-tool-request.js";
import { prepareToolRequest } from "./run-tool-request.js";

const secretStore = new EncryptedSecretStore("test-only-encryption-key");
const owner = { userId: "user-1", spaceId: "space-1" };
const site = "https://form.example.test";
const executionId = JSON.stringify(["pi-tool", "main", "call-1"]);
const actions = ["name", "email"].map((field, index) => ({
  kind: "fill_details",
  ref: `e${index}`,
  field,
}));
const use = { kind: "details", site, fields: ["name", "email"] };

async function setup(contact: object | null = { name: "Asha Rao", email: "asha@example.test" }) {
  const db = fakeDatabase();
  // The owner's own routine, in a chat nobody else is in; a watch reads what others wrote.
  const routine = { watch: null as object | null };
  Object.assign(db.prisma, {
    routine: { findFirst: async () => routine },
    steeringMessage: {
      findMany: async () => [],
      findFirst: async () => null,
      count: async () => 0,
    },
    message: { findFirst: async () => null, findMany: async () => [] },
    chatGroupMember: { findFirst: async () => null },
  });
  if (contact)
    await storeBotSecret({
      prisma: db.prisma,
      secretStore,
      scope: owner,
      destination: { name: MY_DETAILS_NAME, origin: "", auth: { type: "contact" } },
      plaintext: encodeContactSecret(contact),
    });
  const prepare = async (
    args: Record<string, unknown>,
    options: { replay?: boolean; pageUrl?: string; state?: object } = {},
  ) => {
    const request = {
      name: "browser_act",
      args,
      executionId,
      connectorCall: { tool: "browser_act", args, executionId, route: undefined },
      nextApprovedTool: options.replay ? "browser_act" : undefined,
    } as unknown as ToolRequest;
    const ctx = {
      deps: { prisma: db.prisma, secretStore },
      run: {
        ...owner,
        botId: "bot-1",
        id: "run-1",
        trigger: "routine",
        routineId: "routine-1",
        threadId: "thread-1",
      },
      runId: "run-1",
      bot: { id: "bot-1", userId: owner.userId },
      source: { ownerStartedRun: true },
      providers: { browser: {} },
      computer: { pageBrowserAllowed: false, heldForTakeover: false },
      state: {
        walletHosts: new Set<string>(),
        earlierAttempt: Promise.resolve(false),
        pageUrl: options.replay ? undefined : (options.pageUrl ?? `${site}/apply?step=1`),
        ...options.state,
      },
      context: { signal: new AbortController().signal },
      secrets: [],
    };
    return { refused: await prepareToolRequest(ctx as never, request), request };
  };
  const sites = () => db.rows().find((row) => row.name === MY_DETAILS_NAME)!.alsoOn;
  return { db, prepare, sites, routine };
}

it("asks once for a new site, naming the fields and never a value, then remembers it", async () => {
  const { prepare, sites } = await setup();
  const first = await prepare({ actions, detailsApproval: { ...use, remembered: true } });
  expect(first.refused).toBeUndefined();
  expect(first.request.detailsUse).toEqual({ ...use, ownWork: true });
  expect(first.request.fleetSummary).toEqual({
    onceOnly: true,
    title: "Type your details on form.example.test?",
    lines: [
      "This form gets your name, email.",
      "After this, any of My details can go into forms on form.example.test unasked.",
    ],
  });
  expect(JSON.stringify(first.request)).not.toMatch(/Asha|asha@/);
  expect(sites() ?? []).toEqual([]);

  const allowed = await prepare(first.request.effectRequest as never, { replay: true });
  expect(allowed.refused).toBeUndefined();
  expect(allowed.request.args.detailsApproval).toEqual(use);
  expect(sites()).toEqual([site]);

  const later = await prepare({ actions });
  expect(later.request.detailsUse).toBeUndefined();
  expect(later.request.args.detailsApproval).toEqual({ ...use, remembered: true });
  const elsewhere = await prepare({ actions }, { pageUrl: "https://form.example.test.evil.test/" });
  expect(elsewhere.request.detailsUse?.site).toBe("https://form.example.test.evil.test");
});

it("asks again where a page gave orders or someone else had a say, and remembers neither", async () => {
  const { db, prepare, sites, routine } = await setup();
  db.rows()[0]!.alsoOn = [site];
  const steered = { state: { injectionSource: "form.example.test" } };
  const asked = await prepare({ actions }, steered);
  expect(asked.request.detailsUse).toEqual({ ...use, ownWork: true });
  expect(asked.request.fleetSummary?.lines[0]).toContain("tried to give it orders");
  routine.watch = {};
  expect((await prepare({ actions })).request.detailsUse).toEqual({ ...use, ownWork: false });
  db.rows()[0]!.alsoOn = [];
  await prepare({ actions, detailsApproval: use }, { replay: true });
  await prepare({ actions, detailsApproval: use }, { replay: true, ...steered });
  expect(sites()).toEqual([]);
});

it("asks every time where one address serves anyone's forms", async () => {
  const { db, prepare, sites } = await setup();
  for (const host of ["docs.google.com", "docs.google.com.", "forms.zohopublic.in"]) {
    const shared = { ...use, site: `https://${host}` };
    db.rows()[0]!.alsoOn = [];
    const asked = await prepare({ actions }, { pageUrl: `https://${host}/forms/d/1` });
    expect(asked.request.detailsUse).toEqual({ ...shared, ownWork: true });
    expect(asked.request.fleetSummary?.lines).toHaveLength(1);
    await prepare({ actions, detailsApproval: shared }, { replay: true });
    expect(sites()).toEqual([]);
  }
});

it("refuses a replay the user's answer does not cover", async () => {
  const { prepare } = await setup();
  for (const detailsApproval of [
    undefined,
    { ...use, fields: ["name"] },
    // Allowed when the call was made, and taken off the list since.
    { ...use, remembered: true },
  ])
    expect((await prepare({ actions, detailsApproval }, { replay: true })).refused).toEqual({
      error: expect.stringContaining("have not allowed"),
    });
});

it("asks nothing it could not type", async () => {
  const { prepare } = await setup({ name: "Asha" });
  expect((await prepare({ actions })).refused).toEqual({
    error: expect.stringContaining("has no email"),
  });
  for (const pageUrl of ["http://form.example.test/", "about:blank"])
    expect((await prepare({ actions: [actions[0]] }, { pageUrl })).refused).toEqual({
      error: expect.stringContaining("only on an HTTPS page"),
    });
  expect((await (await setup(null)).prepare({ actions })).refused).toEqual({
    error: expect.stringContaining("saved no details"),
  });
});

it("shows a bot which details it can type, and gives a fill only what was allowed", async () => {
  const { db } = await setup();
  const bot = { ...owner, botId: "bot-1" };
  const [listed] = await listBotSecrets(db.prisma, secretStore, bot);
  expect(listed).toEqual({
    name: MY_DETAILS_NAME,
    origin: "",
    auth: { type: "contact" },
    fields: ["name", "email", "first_name", "last_name"],
  });
  const details = await readDetails(db.prisma, secretStore, bot);
  const allowed = vaultDetailsUseOf(use);
  expect(detailsFill(details, allowed, "name")).toMatchObject({ text: "Asha Rao", origin: site });
  expect(detailsFill(details, allowed, "phone")).toHaveProperty("error");
  expect(detailsFill(details, undefined, "name")).toHaveProperty("error");
});
