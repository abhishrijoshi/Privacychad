import type { HomeNews } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { appHandler, handle } from "../router-test-support.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "owner@example.test",
  isDeploymentOwner: false,
};

async function askNews(
  about: HomeNews["about"] | undefined,
  as: Actor | null = actor,
  labs: string[] = ["news"],
) {
  const response = await handle(
    appHandler({ prisma: {}, ...(about ? { homeNews: { about } } : {}) } as unknown as RouterDeps),
    new Request("http://localhost/rpc/home/news", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { place: " Lisbon " } }),
    }),
    { prefix: "/rpc", context: { actor: as, userLabs: labs } },
  );
  return { status: response.status, body: await response.json() };
}

describe("home/news", () => {
  it("answers a signed-in person with headlines for the place they typed", async () => {
    const about = vi.fn<HomeNews["about"]>(async () => []);
    expect(await askNews(about)).toEqual({ status: 200, body: { json: { items: [] } } });
    expect(about).toHaveBeenCalledWith("user-1", "Lisbon");
  });

  it("looks nothing up for someone signed out", async () => {
    const about = vi.fn<HomeNews["about"]>(async () => []);
    expect((await askNews(about, null)).status).toBe(401);
    expect(about).not.toHaveBeenCalled();
  });

  it("looks nothing up until the person turns news on in Labs", async () => {
    const about = vi.fn<HomeNews["about"]>(async () => []);
    expect((await askNews(about, actor, [])).status).toBe(404);
    expect(about).not.toHaveBeenCalled();
  });

  it("answers as a missing call when this server turned news off", async () => {
    expect((await askNews(undefined)).status).toBe(404);
  });

  it("answers an outage with its own code", async () => {
    const about = async () => {
      throw new ClientError("SERVICE_UNAVAILABLE", "Try later", "HOME_NEWS_UNAVAILABLE");
    };
    expect(await askNews(about)).toMatchObject({
      status: 503,
      body: { json: { code: "HOME_NEWS_UNAVAILABLE" } },
    });
  });
});
