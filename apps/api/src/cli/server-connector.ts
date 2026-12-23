// Runs on the self-hosted server itself, outside Docker, as the account that installed it
// (infra/compose/server-access.sh). It runs the commands of agents their owner allowed, for
// whoever holds the token, over a unix socket only the worker container is given. Built as one
// file with no dependencies, so the server needs nothing else.
import { chmod, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { startHostComputerServer } from "@rakazo/adapters/host-computer-server";

const home = process.argv[2];
if (!home) throw new Error("Usage: server-connector.mjs <folder>");
const token = (await readFile(path.join(home, "token"), "utf8")).trim();
const socketPath = path.join(home, "run", "connector.sock");
// Left behind when the last process was killed; a live one is stopped by its service first.
await rm(socketPath, { force: true });
const server = await startHostComputerServer({
  root: path.join(home, "workspaces"),
  token,
  socketPath,
});
// The container's account can differ from this one. The folder above is private to this account
// and every request needs the token.
await chmod(socketPath, 0o666);
server.setEnabled(true);
process.stdout.write("Server connector is ready.\n");

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    void server.close().finally(() => process.exit(0));
  });
}
