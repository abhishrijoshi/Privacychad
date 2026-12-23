import { chmod, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ProcessEvent } from "@rakazo/adapter-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HostComputerRequest } from "./host-computer-protocol.js";
import { startHostComputerServer } from "./host-computer-server.js";
import { serverAccessFromEnv } from "./server-access.js";

const token = "cd".repeat(32);

describe.skipIf(process.platform === "win32")("server connector", () => {
  let root: string;
  let socketPath: string;
  let server: Awaited<ReturnType<typeof startHostComputerServer>>;
  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "server-access-")));
    socketPath = path.join(root, "c.sock");
    server = await startHostComputerServer({ root, token, socketPath });
    await chmod(socketPath, 0o666);
    server.setEnabled(true);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await server.close();
    await rm(root, { recursive: true, force: true });
  });

  const base = { botId: "bot-1", runId: "run-1" };
  const connect = (with_ = token) =>
    serverAccessFromEnv({ SERVER_ACCESS_SOCKET: socketPath, SERVER_ACCESS_TOKEN: with_ })!.host;
  async function all<T>(host: ReturnType<typeof connect>, request: HostComputerRequest) {
    const values: T[] = [];
    for await (const value of host.stream<T>(request, new AbortController().signal))
      values.push(value);
    return values;
  }
  const shell = (command: string): HostComputerRequest => ({
    ...base,
    method: "execute",
    command: { argv: ["/bin/sh", "-c", command] },
  });

  it("runs commands over the socket and opens no port", async () => {
    vi.stubEnv("SERVER_ACCESS_PROBE", "leaked");
    const host = connect();
    await all(host, { ...base, method: "provision" });
    const events = await all<ProcessEvent>(host, shell('echo "out:$SERVER_ACCESS_PROBE:"; exit 3'));
    expect(events).toContainEqual({ type: "stdout", data: "out::\n" });
    expect(events.at(-1)).toMatchObject({ type: "exit", code: 3 });
    expect(server.port).toBe(0);
  });

  it("refuses another token", async () => {
    await expect(all(connect("ef".repeat(32)), { ...base, method: "provision" })).rejects.toThrow(
      "server connector refused",
    );
  });

  it("kills the command when its run stops", async () => {
    const host = connect();
    await all(host, { ...base, method: "provision" });
    const stop = new AbortController();
    let pid = 0;
    await expect(
      (async () => {
        for await (const event of host.stream<ProcessEvent>(
          shell("echo $$; exec sleep 60"),
          stop.signal,
        )) {
          if (event.type === "stdout") pid = Number(event.data);
          stop.abort();
        }
      })(),
    ).rejects.toThrow();
    expect(pid).toBeGreaterThan(0);
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 5000 });
  });

  it("says the command never started when the connector is stopped", async () => {
    const host = connect();
    await server.close();
    await expect(all(host, { ...base, method: "provision" })).rejects.toThrow("never started");
  });

  it("is off without both settings", () => {
    expect(serverAccessFromEnv({ SERVER_ACCESS_SOCKET: socketPath })).toBeUndefined();
    expect(serverAccessFromEnv({ SERVER_ACCESS_TOKEN: token })).toBeUndefined();
  });
});
