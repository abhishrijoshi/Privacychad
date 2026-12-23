import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The installer copies only this one file to the server, so it must start with nothing beside it.
test("the server connector starts from an empty folder", { timeout: 60_000 }, async () => {
  const root = path.resolve(import.meta.dirname, "..");
  const home = mkdtempSync(path.join(tmpdir(), "server-connector-"));
  let child;
  try {
    execFileSync(process.execPath, [path.join(root, "scripts/build-server-connector.mjs")]);
    const file = path.join(home, "server-connector.mjs");
    copyFileSync(path.join(root, "apps/api/dist/server-connector.mjs"), file);
    mkdirSync(path.join(home, "run"));
    writeFileSync(path.join(home, "token"), "ab".repeat(32));
    child = spawn(process.execPath, [file, home], { cwd: home, stdio: ["ignore", "pipe", "pipe"] });
    const said = await new Promise((resolve, reject) => {
      let errors = "";
      child.stderr.on("data", (chunk) => {
        errors += chunk;
      });
      child.stdout.once("data", (chunk) => resolve(String(chunk)));
      child.once("exit", () => reject(new Error(errors)));
    });
    assert.match(said, /ready/);
    assert.ok(existsSync(path.join(home, "run/connector.sock")));
  } finally {
    child?.kill();
    rmSync(home, { recursive: true, force: true });
  }
});
