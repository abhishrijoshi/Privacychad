import path from "node:path";
import type { ProcessEvent } from "@rakazo/adapter-kit";
import { redactSecrets } from "@rakazo/core";
import { sandboxCommandTimeoutMs } from "@rakazo/core/node/sandbox-command";
import { bestEffort } from "@rakazo/logging";
import type {
  HostComputerEnvironment,
  HostComputerRequest,
} from "../../computers/host/host-computer-protocol.js";
import { nativeShellCommandArgv } from "../../computers/host/native-shell.js";
import {
  isRunningShellCommand,
  observeShellCommand,
  SHELL_STILL_RUNNING_NOTICE,
} from "../../computers/sandbox/shell-command-stream.js";
import type { RunContext } from "../assembly/run-context.js";
import type { ToolCall } from "./run-tool-gate.js";

/** The working directory on a person's computer or server: their home or a folder inside it. */
export function hostShellCwd(environment: HostComputerEnvironment, cwd: unknown): string {
  const paths = environment.platform === "win32" ? path.win32 : path.posix;
  const requested = typeof cwd === "string" ? cwd.trim() : "";
  if (!requested || requested === "~") return environment.home;
  const expanded = /^~[\\/]/.test(requested)
    ? paths.join(environment.home, requested.slice(2))
    : requested;
  const resolved = paths.resolve(environment.home, expanded);
  const relative = paths.relative(environment.home, resolved);
  if (relative === ".." || relative.startsWith(`..${paths.sep}`) || paths.isAbsolute(relative))
    throw new Error("cwd must be inside the user's home folder; cd elsewhere within the command");
  return resolved;
}

export async function lastDeviceValue<T>(values: AsyncIterable<T>): Promise<T> {
  let result: { value: T } | undefined;
  for await (const value of values) result = { value };
  if (!result) throw new Error("no response");
  return result.value;
}

/** Runs a call's command on a real machine, outside any sandbox. */
export async function runHostShell(
  ctx: RunContext,
  call: ToolCall,
  host: {
    request: <T>(input: HostComputerRequest, signal: AbortSignal) => AsyncIterable<T>;
    /** Starts the error the bot reads when the command did not finish. */
    failed: string;
  },
) {
  const { bot, runId } = ctx;
  const { signal } = ctx.context;
  const base = { botId: bot.id, runId };
  try {
    // The host only executes for a provisioned bot; provisioning is idempotent.
    await lastDeviceValue(host.request({ ...base, method: "provision" }, signal));
    const environment = await lastDeviceValue(
      host.request<HostComputerEnvironment>({ ...base, method: "environment" }, signal),
    );
    const observed = await observeShellCommand(
      host.request<ProcessEvent>(
        {
          ...base,
          method: "execute",
          command: {
            argv: nativeShellCommandArgv(String(call.args.command ?? ""), environment),
            cwd: hostShellCwd(environment, call.args.cwd),
            timeoutMs: sandboxCommandTimeoutMs(),
          },
        },
        signal,
      ),
      { secrets: ctx.secrets },
    );
    if (!observed.completion) return call.finish(observed.result);
    // Its outcome is read by the observer below; a late failure must not go unhandled.
    void bestEffort("finish a command still running", observed.completion);
    const returned = await call.finish({ ...observed.result, notice: SHELL_STILL_RUNNING_NOTICE });
    if (isRunningShellCommand(returned)) call.observer?.onShellStillRunning?.(observed.completion);
    return returned;
  } catch (error) {
    if (signal.aborted) throw error;
    const reason = redactSecrets(
      error instanceof Error ? error.message : "command failed",
      ctx.secrets,
    );
    return call.finish({ error: `${host.failed}: ${reason}` });
  }
}
