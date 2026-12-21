import { DEFAULT_ALLOWED_SITES } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { codeNetworkFor } from "./code-network.js";

function prisma(row: { networkAccess: string; allowedSites: string[] } | null | Error) {
  return {
    user: {
      findUnique: vi.fn(() => (row instanceof Error ? Promise.reject(row) : Promise.resolve(row))),
    },
  };
}

describe("codeNetworkFor", () => {
  it("passes the person's setting for Docker computers", async () => {
    const db = prisma({ networkAccess: "none", allowedSites: ["pypi.org"] });
    expect(await codeNetworkFor(db, "u1", "docker")).toEqual({
      level: "none",
      sites: ["pypi.org"],
    });
    expect(db.user.findUnique).toHaveBeenCalledWith({
      where: { id: "u1" },
      select: { networkAccess: true, allowedSites: true },
    });
  });

  it("sends nothing for providers that can't enforce it", async () => {
    const db = prisma({ networkAccess: "none", allowedSites: [] });
    expect(await codeNetworkFor(db, "u1", "daytona")).toBeUndefined();
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  it("falls back to Limited, never Full, when the setting can't be read", async () => {
    const limited = { level: "limited", sites: [...DEFAULT_ALLOWED_SITES] };
    expect(await codeNetworkFor(prisma(null), "u1", "docker")).toEqual(limited);
    expect(await codeNetworkFor(prisma(new Error("db down")), "u1", "docker")).toEqual(limited);
    expect(await codeNetworkFor(prisma(null), undefined, "docker")).toEqual(limited);
    expect(
      await codeNetworkFor(prisma({ networkAccess: "weird", allowedSites: [] }), "u1", "docker"),
    ).toEqual({ level: "limited", sites: [] });
  });
});
