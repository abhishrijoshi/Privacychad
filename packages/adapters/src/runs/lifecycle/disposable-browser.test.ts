import type { AdapterContext, ComputerRef } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import type { DisposableBrowserDeps } from "./disposable-browser.js";
import { forgetBrowserAfterTask } from "./disposable-browser.js";

const screen = {
  computer: { kind: "fake", providerRef: "box" } as unknown as ComputerRef,
  context: {} as AdapterContext,
  computerId: "computer-1",
};

function deps(overrides: Partial<DisposableBrowserDeps> = {}) {
  const pageBrowser = vi.fn(async () => ({ ok: true }));
  return {
    pageBrowser,
    deps: {
      pageBrowser,
      runOwner: async () => ({ status: "completed", userId: "user-1" }),
      userLabs: async () => ["disposable_browser"],
      computerShared: async () => false,
      ...overrides,
    } satisfies DisposableBrowserDeps,
  };
}

describe("disposable browser", () => {
  it("empties the browser after a finished task when the lab is on", async () => {
    const { deps: d, pageBrowser } = deps();
    expect(await forgetBrowserAfterTask(d, { id: "run-1" }, screen)).toBe("forgot");
    expect(pageBrowser).toHaveBeenCalledWith(
      screen.computer,
      { command: "forget" },
      screen.context,
    );
  });

  it("leaves the browser alone when the lab is off", async () => {
    const { deps: d, pageBrowser } = deps({ userLabs: async () => ["privacy_activity"] });
    expect(await forgetBrowserAfterTask(d, { id: "run-1" }, screen)).toBe("skipped");
    expect(pageBrowser).not.toHaveBeenCalled();
  });

  it("keeps the browser while the task only waits on the person", async () => {
    for (const status of ["waiting_input", "waiting_takeover", "running"]) {
      const { deps: d, pageBrowser } = deps({
        runOwner: async () => ({ status, userId: "user-1" }),
      });
      expect(await forgetBrowserAfterTask(d, { id: "run-1" }, screen)).toBe("skipped");
      expect(pageBrowser).not.toHaveBeenCalled();
    }
  });

  it("keeps the browser while another run uses the same computer", async () => {
    const { deps: d, pageBrowser } = deps({ computerShared: async () => true });
    expect(await forgetBrowserAfterTask(d, { id: "run-1" }, screen)).toBe("skipped");
    expect(pageBrowser).not.toHaveBeenCalled();
  });

  it("never fails the run when the computer cannot forget", async () => {
    const { deps: d } = deps({
      pageBrowser: async () => {
        throw new Error("older computer image");
      },
    });
    expect(await forgetBrowserAfterTask(d, { id: "run-1" }, screen)).toBe("failed");
    const refused = deps({ pageBrowser: async () => ({ ok: false, reason: "profile" }) });
    expect(await forgetBrowserAfterTask(refused.deps, { id: "run-1" }, screen)).toBe("failed");
  });
});
