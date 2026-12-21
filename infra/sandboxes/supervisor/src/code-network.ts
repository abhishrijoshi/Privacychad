import type Docker from "dockerode";
import { z } from "zod";
import { runContainerCommand } from "./exec.js";

/**
 * Network access for the commands a bot runs (Settings > Network access). Full runs a command as
 * the bot's user as before. Limited and None run it under the code group, which the computer's
 * firewall lets reach only the filter proxy, and point the usual proxy variables at that proxy.
 * The browser and the desktop keep the bot's own group and are not limited.
 */
export const CODE_GROUP_USER = "1000:1001";
const PROXY_URL = "http://127.0.0.1:3128";
const HELPER = "/usr/local/bin/rakazo-code-net";
const SETUP_TIMEOUT_MS = 20_000;
const SITE = /^(\*\.)?(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

export const codeNetworkSchema = z.object({
  level: z.enum(["full", "limited", "none"]),
  sites: z.array(z.string().max(300)).max(200),
});
export type CodeNetwork = z.infer<typeof codeNetworkSchema>;

export interface CodeNetworkSetup {
  user: string;
  env: string[];
  level: "limited" | "none";
  /** How long the blocked log was before the command, so only its own refusals are read. */
  blockedOffset: number;
}

type Run = typeof runContainerCommand;

function cleanSites(sites: readonly string[]) {
  return [
    ...new Set(
      sites
        .map((site) => site.trim().toLowerCase())
        .filter((site) => SITE.test(site) && !/^\d+$/.test(site.split(".").at(-1) ?? "")),
    ),
  ];
}

export function proxyEnvironment(): string[] {
  const local = "localhost,127.0.0.1,::1";
  return [
    `HTTP_PROXY=${PROXY_URL}`,
    `HTTPS_PROXY=${PROXY_URL}`,
    `ALL_PROXY=${PROXY_URL}`,
    `http_proxy=${PROXY_URL}`,
    `https_proxy=${PROXY_URL}`,
    `all_proxy=${PROXY_URL}`,
    `NO_PROXY=${local}`,
    `no_proxy=${local}`,
    `npm_config_proxy=${PROXY_URL}`,
    `npm_config_https_proxy=${PROXY_URL}`,
  ];
}

/**
 * Puts the limits in place before a command, or returns undefined for Full. Throws when they
 * cannot be set, so the caller refuses the command instead of running it unlimited.
 */
export async function prepareCodeNetwork(
  container: Docker.Container,
  policy: CodeNetwork | undefined,
  run: Run = runContainerCommand,
): Promise<CodeNetworkSetup | undefined> {
  if (!policy || policy.level === "full") return undefined;
  const result = await run(
    container,
    [
      "/usr/bin/python3",
      "-I",
      HELPER,
      "prepare",
      JSON.stringify({ level: policy.level, sites: cleanSites(policy.sites) }),
    ],
    { user: "0:0", privileged: true, workingDir: "/", timeoutMs: SETUP_TIMEOUT_MS },
  );
  const offset = Number.parseInt(result.stdout.trim(), 10);
  if (result.code !== 0 || !Number.isSafeInteger(offset) || offset < 0) {
    throw new Error(result.stderr.trim() || `setup exited with ${result.code}`);
  }
  return {
    user: CODE_GROUP_USER,
    env: proxyEnvironment(),
    level: policy.level,
    blockedOffset: offset,
  };
}

/** The sites the filter refused while the command ran, at most 20. */
export async function blockedSince(
  container: Docker.Container,
  setup: CodeNetworkSetup,
  run: Run = runContainerCommand,
): Promise<string[]> {
  try {
    const result = await run(
      container,
      ["/usr/bin/python3", "-I", HELPER, "blocked", String(setup.blockedOffset)],
      { workingDir: "/", timeoutMs: SETUP_TIMEOUT_MS },
    );
    if (result.code !== 0) return [];
    return result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 20);
  } catch {
    return [];
  }
}

export function blockedNote(hosts: readonly string[], level: "limited" | "none"): string {
  if (hosts.length === 0) return "";
  const list = hosts.join(", ");
  return level === "none"
    ? `\n[privacychad] Network access is off for commands on this computer, so ${list} was not reached. The person can change this in Settings > Network access.\n`
    : `\n[privacychad] ${list} is not on the allowed sites list, so it was not reached. Ask the person to add it in Settings > Network access, or to choose Full.\n`;
}

export function setupFailedNote(level: "limited" | "none", error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  const name = level === "none" ? "None" : "Limited";
  return `[privacychad] Network access is set to ${name}, but its limits could not be set on this computer, so the command did not run (${reason}). The person can choose Full in Settings > Network access to run commands without limits.\n`;
}
