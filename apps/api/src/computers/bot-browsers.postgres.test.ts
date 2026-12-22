import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import type { ComputerRef, PageBrowserCommand, PageBrowserResult } from "@rakazo/adapter-kit";
import { LocalAgentHomeStore } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { browserProfilePathForScreen } from "@rakazo/core/node/desktop-runtime";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, createThreadEvents, memberComputerScopeKey } from "@rakazo/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

// The runtime login applies row-level security as a deployment does; the owner login seeds.
const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const enabled =
  process.env.VERIFY_DATABASE && runtimeUrl && migrationUrl && runtimeUrl !== migrationUrl;

const TAB = "0123456789ABCDEF0123456789ABCDEF";
const JPEG = `/9j/${"A".repeat(40)}`;

describe.skipIf(!enabled)("all bots' browsers (PostgreSQL)", () => {
  const suffix = randomBytes(4).toString("hex");
  const teamRef = `team-ref-${suffix}`;
  const id = (name: string) => `browsers-${name}-${suffix}`;
  const organizationId = id("org");
  const spaceId = id("space");
  const otherSpaceId = id("other-space");
  // Alice owns the Space; Bob and Carol are members. Dave owns another Space.
  const [alice, bob, carol, dave] = [id("alice"), id("bob"), id("carol"), id("dave")];
  // Everyone's bot and Bob's picked-members-only bot share the Team Computer.
  const [shared, bobs, personal, onMac, daves] = [
    id("shared"),
    id("bobs"),
    id("personal"),
    id("mac"),
    id("daves"),
  ];
  let owner: ReturnType<typeof createDb>;
  let app: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let dataDir: string;
  let teamId: string;
  let answer: (request: PageBrowserCommand) => object;
  const pageBrowser = vi.fn(
    async (_computer: ComputerRef, request: PageBrowserCommand): Promise<PageBrowserResult> => ({
      ok: true,
      ...answer(request),
    }),
  );
  const sandbox = {
    pageBrowser,
    billsWhileRunning: vi.fn(() => false),
    isRunning: vi.fn(async () => true),
  };
  const jobs = { cancel: vi.fn(), enqueue: vi.fn(), enqueueIn: vi.fn(), close: vi.fn() };

  const as = (userId: string, space = spaceId) => {
    const actor: Actor = {
      spaceId: space,
      userId,
      email: `${userId}@rakazo.test`,
      isDeploymentOwner: false,
    };
    const deps = {
      prisma: app.prisma,
      env: {},
      events: createThreadEvents(app.prisma),
      jobs,
      sandbox,
      home: new LocalAgentHomeStore(dataDir),
      dataDir,
    } as unknown as RouterDeps;
    return createRouterClient(createRouter(deps), { context: { actor } }).computer;
  };
  const asked = () => pageBrowser.mock.calls.map(([computer, request]) => [computer.id, request]);
  /** What a bot's page browser leaves in its profile. */
  async function leaveTabs(homeKey: string, botId: string, saved: unknown) {
    const profile = browserProfilePathForScreen(botId).split("/").at(-1)!;
    const folder = join(dataDir, "homes", homeKey, ".browser-profiles", profile);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "rakazo-last-tabs.json"), JSON.stringify(saved));
  }

  beforeAll(async () => {
    owner = createDb(migrationUrl!);
    app = createDb(runtimeUrl!, { poolMax: 4 });
    system = asSystem(owner.prisma);
    dataDir = await mkdtemp(join(process.cwd(), ".bot-browsers-test-"));
    const createdAt = new Date();
    await system.organization.create({
      data: { id: organizationId, name: "Team", slug: organizationId, createdAt },
    });
    for (const space of [spaceId, otherSpaceId])
      await system.space.create({ data: { id: space, organizationId, name: space } });
    for (const [userId, role, space] of [
      [alice, "owner", spaceId],
      [bob, "member", spaceId],
      [carol, "member", spaceId],
      [dave, "owner", otherSpaceId],
    ] as const) {
      await system.user.create({
        data: { id: userId, name: userId, email: `${userId}@rakazo.test`, emailVerified: true },
      });
      await system.member.create({
        data: { id: `${userId}-member`, organizationId, userId, role, createdAt },
      });
      await system.spaceMember.create({
        data: { id: `${userId}-space`, spaceId: space, organizationId, userId, role, createdAt },
      });
    }
    const computer = (key: string, userId: string, space: string, extra: object) =>
      system.computer.create({
        data: {
          spaceId: space,
          userId,
          scope: "team",
          scopeKey: `${key}-${suffix}`,
          homeKey: `${key}-home-${suffix}`,
          kind: "docker",
          state: "running",
          providerRef: `${key}-ref-${suffix}`,
          ...extra,
        },
      });
    teamId = (await computer("team", alice, spaceId, {})).id;
    const template = await computer("personal", alice, spaceId, { scope: "dedicated" });
    const mac = await computer("mac", alice, spaceId, { scope: "dedicated", kind: "desktop" });
    const davesPc = await computer("daves", dave, otherSpaceId, {});
    for (const [botId, userId, space, computerId, extra] of [
      [shared, alice, spaceId, teamId, {}],
      [bobs, bob, spaceId, teamId, { access: "selected" }],
      [personal, alice, spaceId, template.id, { conversationMode: "private" }],
      [onMac, alice, spaceId, mac.id, {}],
      [daves, dave, otherSpaceId, davesPc.id, {}],
    ] as const) {
      await system.bot.create({
        data: {
          id: botId,
          spaceId: space,
          userId,
          name: botId,
          color: "#000",
          computerId,
          ...extra,
        },
      });
      await system.thread.create({ data: { spaceId: space, botId, userId } });
    }
    // Only Bob has used the private bot, on a computer of Bob's own.
    await computer("bobs-own", bob, spaceId, {
      scope: "member",
      scopeKey: memberComputerScopeKey(personal, bob),
      memberBotId: personal,
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    answer = (request) =>
      request.command === "tabs"
        ? {
            browsers: request.screens.map((screen) => ({
              open: true,
              tabs: [{ id: TAB, title: `Tab of ${screen}`, site: "news.test" }],
            })),
          }
        : request.command === "tab_image"
          ? { image: JPEG }
          : {};
  });

  afterAll(async () => {
    if (!owner) return;
    await system.space.deleteMany({ where: { id: { in: [spaceId, otherSpaceId] } } });
    await system.user.deleteMany({ where: { id: { in: [alice, bob, carol, dave] } } });
    await system.organization.deleteMany({ where: { id: organizationId } });
    await owner.prisma.$disconnect();
    await owner.pool.end();
    await app.prisma.$disconnect();
    await app.pool.end();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  it("lists only the browsers a person can already open, and asks about no other", async () => {
    const seen = async (userId: string, space?: string) =>
      (await as(userId, space).browsers()).map((browser) => browser.botId).sort();
    // The Space's owner sees every bot, but not a member's own computer with the private one.
    expect(await seen(alice)).toEqual([shared, bobs].sort());
    expect(await seen(bob)).toEqual([shared, bobs, personal].sort());
    pageBrowser.mockClear();
    expect(await seen(carol)).toEqual([shared]);
    // Bob's bot is on the same computer; Carol's look names it nowhere.
    expect(asked()).toEqual([[teamRef, { command: "tabs", screens: [shared] }]]);
    expect(await seen(dave, otherSpaceId)).toEqual([daves]);
  });

  it("refuses the picture and the tab of a browser the person cannot open", async () => {
    for (const [userId, botId] of [
      [carol, bobs],
      [carol, daves],
      [dave, shared],
    ] as const) {
      const computer = as(userId, userId === dave ? otherSpaceId : spaceId);
      await expect(computer.browserTabImage({ botId, tabId: TAB })).rejects.toThrow();
      await expect(computer.openBrowserTab({ botId, tabId: TAB })).rejects.toThrow();
    }
    // Carol has no computer with the private bot, and is not shown Bob's.
    expect(await as(carol).browserTabImage({ botId: personal, tabId: TAB })).toEqual({
      image: null,
    });
    expect(await as(carol).openBrowserTab({ botId: personal, tabId: TAB })).toEqual({
      opened: false,
    });
    expect(pageBrowser).not.toHaveBeenCalled();
    expect(await as(bob).browserTabImage({ botId: bobs, tabId: TAB })).toEqual({
      image: `data:image/jpeg;base64,${JPEG}`,
    });
  });

  it("leaves no trace that would keep a computer awake", async () => {
    const before = await system.computer.findUniqueOrThrow({ where: { id: teamId } });
    await as(alice).browsers();
    await as(alice).browserTabImage({ botId: shared, tabId: TAB });
    expect(await system.computer.findUniqueOrThrow({ where: { id: teamId } })).toEqual(before);
    expect(jobs.enqueue).not.toHaveBeenCalled();
    expect(jobs.enqueueIn).not.toHaveBeenCalled();
  });

  it("reads a sleeping bot's last tabs without reaching its computer", async () => {
    await leaveTabs(`team-home-${suffix}`, shared, {
      tabs: [{ title: "Docs", site: "docs.test" }],
    });
    await leaveTabs(`team-home-${suffix}`, bobs, { tabs: [{ title: 7 }] });
    const only = async (userId: string) =>
      (await as(userId).browsers()).filter((browser) => browser.botId !== personal);
    const asleep = [
      { botId: shared, open: false, tabs: [{ id: null, title: "Docs", site: "docs.test" }] },
      { botId: bobs, open: false, tabs: [] },
    ];
    await system.computer.update({ where: { id: teamId }, data: { state: "suspended" } });
    try {
      expect(await only(alice)).toEqual(expect.arrayContaining(asleep));
      expect(await as(alice).browserTabImage({ botId: shared, tabId: TAB })).toEqual({
        image: null,
      });
      expect(await as(alice).openBrowserTab({ botId: shared, tabId: TAB })).toEqual({
        opened: false,
      });
      expect(asked().filter(([computerId]) => computerId === teamRef)).toEqual([]);
    } finally {
      await system.computer.update({ where: { id: teamId }, data: { state: "running" } });
    }
    // Billed by the minute and paused by its provider: a command would start it again.
    sandbox.billsWhileRunning.mockReturnValue(true);
    sandbox.isRunning.mockResolvedValue(false);
    pageBrowser.mockClear();
    expect(await only(alice)).toEqual(expect.arrayContaining(asleep));
    expect(pageBrowser).not.toHaveBeenCalled();
    sandbox.billsWhileRunning.mockReturnValue(false);
    sandbox.isRunning.mockResolvedValue(true);
  });

  it("says when a running computer's tabs could not be read, never that there are none", async () => {
    const first = async () => (await as(carol).browsers())[0];
    pageBrowser.mockRejectedValueOnce(new Error("My private inbox"));
    expect(await first()).toMatchObject({ botId: shared, open: false, unread: "busy" });
    pageBrowser.mockResolvedValueOnce({ ok: false, reason: "failed" });
    expect(await first()).toMatchObject({ open: false, unread: "busy" });
    pageBrowser.mockResolvedValueOnce({ ok: false, reason: "old_image" });
    expect(await first()).toMatchObject({ open: false, unread: "old_computer" });
    // One browser on the computer that does not answer.
    pageBrowser.mockResolvedValueOnce({
      ok: true,
      browsers: [{ open: false, unread: true, tabs: [] }],
    });
    expect(await first()).toMatchObject({ open: false, unread: "busy" });
    // Its container stopped, so it is asleep.
    pageBrowser.mockResolvedValueOnce({ ok: false, reason: "asleep" });
    expect(await first()).not.toHaveProperty("unread");
  });

  it("shows nothing a computer sends that is not a tab or a picture", async () => {
    answer = (request) =>
      request.command === "tabs"
        ? { browsers: [{ open: true, tabs: [{ id: "../close", title: "x", site: "" }] }] }
        : { image: "PHN2Zz48c2NyaXB0Pg==" };
    expect((await as(carol).browsers())[0]).toMatchObject({ open: false });
    expect(await as(carol).browserTabImage({ botId: shared, tabId: TAB })).toEqual({ image: null });
  });

  it("never switches the tab under a working bot or a person in control", async () => {
    const open = () => as(alice).openBrowserTab({ botId: shared, tabId: TAB });
    expect(await open()).toEqual({ opened: true });
    pageBrowser.mockClear();
    const control = (controlUserId: string) =>
      system.computer.update({
        where: { id: teamId },
        data: {
          controlHolder: "user",
          controlUserId,
          controlBotId: shared,
          controlLeaseId: `lease-${suffix}`,
          controlLeaseExpiresAt: new Date(Date.now() + 60_000),
        },
      });
    await control(bob);
    expect(await open()).toEqual({ opened: false });
    await control(alice);
    expect(await open()).toEqual({ opened: true });
    await system.computer.update({
      where: { id: teamId },
      data: {
        controlHolder: "none",
        controlUserId: null,
        controlBotId: null,
        controlLeaseId: null,
        controlLeaseExpiresAt: null,
      },
    });
    pageBrowser.mockClear();
    await system.computerExecutionLease.create({
      data: {
        computerId: teamId,
        botId: shared,
        runId: `run-${suffix}`,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    expect(await open()).toEqual({ opened: false });
    expect(pageBrowser).not.toHaveBeenCalled();
    // Looking on stays possible while it works.
    expect((await as(alice).browserTabImage({ botId: shared, tabId: TAB })).image).toBeTruthy();
  });
});
