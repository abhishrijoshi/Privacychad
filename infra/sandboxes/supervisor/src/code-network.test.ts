import type Docker from "dockerode";
import { describe, expect, it, vi } from "vitest";
import {
  blockedNote,
  blockedSince,
  CODE_GROUP_USER,
  prepareCodeNetwork,
  setupFailedNote,
} from "./code-network.js";

const container = {} as Docker.Container;

describe("Network access for commands", () => {
  it("leaves Full and an unset policy alone", async () => {
    const run = vi.fn();
    expect(await prepareCodeNetwork(container, undefined, run)).toBeUndefined();
    expect(await prepareCodeNetwork(container, { level: "full", sites: [] }, run)).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });

  it("sets up Limited as root and runs the command in the code group through the filter", async () => {
    const run = vi.fn().mockResolvedValue({ stdout: "42\n", stderr: "", code: 0 });
    const setup = await prepareCodeNetwork(
      container,
      {
        level: "limited",
        sites: ["PyPI.org", "*.github.com", "*", "*.com", "10.0.0.1", "pypi.org"],
      },
      run,
    );
    expect(setup).toMatchObject({ user: CODE_GROUP_USER, level: "limited", blockedOffset: 42 });
    expect(setup?.env).toContain("HTTPS_PROXY=http://127.0.0.1:3128");
    const [, argv, options] = run.mock.calls[0] ?? [];
    expect(argv.slice(0, 4)).toEqual([
      "/usr/bin/python3",
      "-I",
      "/usr/local/bin/rakazo-code-net",
      "prepare",
    ]);
    expect(JSON.parse(argv[4])).toEqual({ level: "limited", sites: ["pypi.org", "*.github.com"] });
    expect(options).toMatchObject({ user: "0:0", privileged: true });
  });

  it("fails closed when the limits cannot be set", async () => {
    const run = vi.fn().mockResolvedValue({ stdout: "", stderr: "nft: no such table", code: 1 });
    await expect(prepareCodeNetwork(container, { level: "none", sites: [] }, run)).rejects.toThrow(
      "nft: no such table",
    );
    expect(setupFailedNote("none", new Error("x"))).toContain("did not run");
  });

  it("reports the sites a command was refused, as the bot's user", async () => {
    const run = vi
      .fn()
      .mockResolvedValue({ stdout: "evil.example\nother.example\n", stderr: "", code: 0 });
    const hosts = await blockedSince(
      container,
      { user: CODE_GROUP_USER, env: [], level: "limited", blockedOffset: 7 },
      run,
    );
    expect(hosts).toEqual(["evil.example", "other.example"]);
    const call = run.mock.calls[0] ?? [];
    expect(call[1]).toContain("7");
    expect(call[2]?.privileged).toBeUndefined();
    expect(blockedNote(hosts, "limited")).toContain("not on the allowed sites list");
    expect(blockedNote([], "limited")).toBe("");
  });
});
