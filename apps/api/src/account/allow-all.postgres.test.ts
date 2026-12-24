import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import type { PrismaClient } from "@rakazo/db";
import { createDb, provisionMessagingIdentity, runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("Allow all for its own person (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let identity: { userId: string; spaceId: string };
  const address = `allow-all-api-${randomUUID()}@rakazo.test`;
  const system = <T>(run: () => Promise<T>) => runAsSystem("allow all test", run);
  const publishSpaceChange = vi.fn(async () => undefined);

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

  const client = (context: { sessionId?: string; signedOut?: boolean }) =>
    createRouterClient(
      createRouter({ prisma, env: {}, events: { publishSpaceChange } } as unknown as RouterDeps),
      {
        context: {
          actor: context.signedOut
            ? null
            : { ...identity, email: address, isDeploymentOwner: false },
          sessionId: context.sessionId,
        },
      },
    );

  it("starts, shows and stops for a session of the app, and tells its other windows", async () => {
    const { allowAll } = client({ sessionId: "session-1" });
    expect(await allowAll.get()).toEqual({ active: false, until: null, remainingMs: 0 });
    const started = await allowAll.start();
    expect(started.active).toBe(true);
    expect(started.remainingMs).toBeGreaterThan(7.9 * 60 * 60 * 1000);
    expect(await allowAll.get()).toMatchObject({ active: true, until: started.until });
    expect(await allowAll.stop()).toEqual({ active: false, until: null, remainingMs: 0 });
    expect(await allowAll.get()).toMatchObject({ active: false });
    expect(publishSpaceChange).toHaveBeenCalledTimes(2);
  });

  it("is refused without one: an API key, an MCP or OAuth client, or nobody", async () => {
    // Each of them acts as its person, and none carries a session.
    const { allowAll } = client({});
    for (const call of [allowAll.get, allowAll.start, allowAll.stop])
      await expect(call()).rejects.toThrow("Open the app");
    await expect(client({ signedOut: true, sessionId: "x" }).allowAll.start()).rejects.toThrow();
    expect(await system(() => prisma.approvalGrant.count({ where: identityUser() }))).toBe(0);
  });
  const identityUser = () => ({ userId: identity.userId });
});
