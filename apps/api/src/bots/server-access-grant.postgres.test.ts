import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import type { PrismaClient } from "@rakazo/db";
import { createDb, provisionMessagingIdentity, runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("letting an agent use the server (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let identity: { userId: string; spaceId: string; botId: string };
  const address = `server-grant-${randomUUID()}@rakazo.test`;
  const system = <T>(run: () => Promise<T>) => runAsSystem("server grant test", run);

  beforeAll(() =>
    system(async () => {
      db = createDb(process.env.DATABASE_URL!);
      prisma = db.prisma;
      identity = await provisionMessagingIdentity(prisma, { provider: "email", address });
    }),
  );
  afterAll(() =>
    system(async () => {
      if (identity) {
        await prisma.messagingIdentity.deleteMany({ where: { address } });
        await prisma.organization.deleteMany({ where: { id: identity.spaceId } });
        await prisma.user.deleteMany({ where: { id: identity.userId } });
      }
      await db.prisma.$disconnect();
      await db.pool.end();
    }),
  );
  const account = (data: { serverAdmin?: boolean; labs?: string[] }) =>
    system(() =>
      prisma.user.update({
        where: { id: identity.userId },
        data: { emailVerified: true, serverAdmin: true, labs: ["server_access"], ...data },
      }),
    );
  beforeEach(async () => {
    await account({});
    await system(() =>
      prisma.bot.update({ where: { id: identity.botId }, data: { serverAccessAt: null } }),
    );
  });

  const client = (serverAccessInstalled = true) =>
    createRouterClient(
      createRouter({
        prisma,
        env: { serverAccessInstalled },
        events: {
          notify: vi.fn(async () => undefined),
          publishRosterChange: vi.fn(async () => undefined),
        },
      } as unknown as RouterDeps),
      {
        context: {
          actor: {
            spaceId: identity.spaceId,
            userId: identity.userId,
            email: address,
            isDeploymentOwner: false,
          },
        },
      },
    );
  const since = async () =>
    (await system(() => prisma.bot.findUniqueOrThrow({ where: { id: identity.botId } })))
      .serverAccessAt;
  const set = (serverAccess: boolean, installed?: boolean) =>
    client(installed).bots.update({ botId: identity.botId, serverAccess });

  it("turns on for a server admin with the lab on, keeps its start, and turns off", async () => {
    await set(true);
    const first = await since();
    expect(first).toBeInstanceOf(Date);
    await system(() =>
      prisma.bot.update({ where: { id: identity.botId }, data: { serverApprovedAt: new Date() } }),
    );
    await set(true);
    expect(await since()).toEqual(first);
    await client().bots.update({ botId: identity.botId, name: "Renamed" });
    expect(await since()).toEqual(first);
    // Losing the role must not lock the switch on.
    await account({ serverAdmin: false });
    await set(false);
    const off = await system(() => prisma.bot.findUniqueOrThrow({ where: { id: identity.botId } }));
    expect([off.serverAccessAt, off.serverApprovedAt]).toEqual([null, null]);
  });

  it("refuses without the admin role, the lab or the connector", async () => {
    await account({ serverAdmin: false });
    await expect(set(true)).rejects.toThrow("Admins only");
    await account({ labs: [] });
    await expect(set(true)).rejects.toThrow("Labs");
    await account({});
    await expect(set(true, false)).rejects.toThrow("Labs");
    expect(await since()).toBeNull();
  });

  it("is off on a copy of the agent", async () => {
    await set(true);
    const copy = await client().bots.duplicate({ botId: identity.botId });
    const row = await system(() => prisma.bot.findUniqueOrThrow({ where: { id: copy.id } }));
    expect(row.serverAccessAt).toBeNull();
  });

  it("ends with the lab, and does not come back with it", async () => {
    const toggle = (enabled: boolean) =>
      client().preferences.update({ labToggle: { feature: "server_access", enabled } });
    await set(true);
    // The answer to a preferences save needs more of the app than this test has.
    await toggle(false).catch(() => undefined);
    expect(await since()).toBeNull();
    await toggle(true).catch(() => undefined);
    expect(await since()).toBeNull();
  });

  it("offers the lab only to a server admin", async () => {
    const toggle = (enabled: boolean) =>
      client().preferences.update({ labToggle: { feature: "server_access", enabled } });
    await account({ serverAdmin: false, labs: [] });
    await expect(toggle(true)).rejects.toThrow("Admins only");
  });
});
