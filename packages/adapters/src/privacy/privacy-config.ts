import { hkdfSync } from "node:crypto";
import { getLogger } from "@rakazo/logging";
import type { PrivacyMode } from "./pseudonymize.js";
import { PseudonymMap } from "./pseudonymize.js";

export function privacyMode(source: NodeJS.ProcessEnv = process.env): PrivacyMode {
  const value = source.PRIVACY_GUARD?.trim().toLowerCase();
  if (!value) return "redact";
  if (value === "off" || value === "redact" || value === "strict") return value;
  throw new Error(`PRIVACY_GUARD must be off, redact or strict, not "${value}"`);
}

/** Names and places to always hide, comma separated: people the user writes about by name. */
function privacyKnownNames(source: NodeJS.ProcessEnv = process.env): string[] {
  return (source.PRIVACY_KNOWN_NAMES ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

const RUN_MAP_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_RUN_MAPS = 512;
const runMaps = new Map<string, { map: PseudonymMap; used: number }>();

/**
 * The chat's key for picking fakes, from the server's own secret: every run of the chat picks the
 * same fakes, another chat picks unrelated ones, and without the secret no one can tell which
 * real value a fake stands for. Undefined outside a chat or without the secret.
 */
function standInKey(
  chatId: string | undefined,
  source: NodeJS.ProcessEnv = process.env,
): Buffer | undefined {
  const secret = source.BETTER_AUTH_SECRET;
  if (!chatId || !secret) return undefined;
  return Buffer.from(hkdfSync("sha256", secret, chatId, "privacy stand-ins", 32));
}

/**
 * The run's swap table, so every model call in a run uses the same fakes. A call outside a run
 * gets its own table. Tables live only in this process's memory and expire with disuse.
 */
export function pseudonymMapFor(
  runId: string | undefined,
  mode: Exclude<PrivacyMode, "off">,
  now = Date.now(),
  chatId?: string,
): PseudonymMap {
  const key = standInKey(chatId);
  if (!runId) return new PseudonymMap(mode, privacyKnownNames(), key);
  for (const [id, entry] of runMaps) {
    if (now - entry.used > RUN_MAP_TTL_MS) runMaps.delete(id);
  }
  const existing = runMaps.get(runId);
  if (existing && existing.map.mode === mode) {
    existing.used = now;
    // Least recently used goes first: a long run must not lose its table to newer ones.
    runMaps.delete(runId);
    runMaps.set(runId, existing);
    return existing.map;
  }
  const map = new PseudonymMap(mode, privacyKnownNames(), key);
  runMaps.set(runId, { map, used: now });
  if (runMaps.size > MAX_RUN_MAPS) runMaps.delete(runMaps.keys().next().value!);
  return map;
}

/** The run's swap table if this process holds one, without starting one. */
export function existingPseudonymMap(runId: string): PseudonymMap | undefined {
  return runMaps.get(runId)?.map;
}

const warnedPaths = new Set<string>();

/**
 * Whether content may leave through `path`, which does not pass the guard: refused in strict
 * mode, and otherwise allowed with a warning, once per path, so the gap stays visible.
 */
export function allowUnguardedEgress(
  path: string,
  source: NodeJS.ProcessEnv = process.env,
): boolean {
  const mode = privacyMode(source);
  if (mode === "off") return true;
  if (!warnedPaths.has(`${mode}:${path}`)) {
    warnedPaths.add(`${mode}:${path}`);
    getLogger().warn(
      mode === "strict"
        ? "privacy: turned off, it would send content without the privacy guard"
        : "privacy: content goes out without the privacy guard",
      { path, mode },
    );
  }
  return mode !== "strict";
}

/** Throws in strict mode, for a request a person started and should hear the reason for. */
export function assertGuardedEgress(path: string, source: NodeJS.ProcessEnv = process.env): void {
  if (!allowUnguardedEgress(path, source)) {
    throw new Error(
      `${path} would send content without the privacy guard, which PRIVACY_GUARD=strict does not allow`,
    );
  }
}

const TELEMETRY_SETTINGS = [
  "SENTRY_DSN",
  "SENTRY_BROWSER_DSN",
  "AXIOM_TOKEN",
  "OTEL_EXPORTER_OTLP_ENDPOINT",
  "ANALYTICS_KEY",
  "AUDIT_LOG_WEBHOOK_URL",
];

/** Telemetry that is switched on while the guard is, named so the operator can turn it off. */
export function warnAboutTelemetry(source: NodeJS.ProcessEnv = process.env): string[] {
  if (privacyMode(source) === "off") return [];
  const enabled = TELEMETRY_SETTINGS.filter((name) => source[name]?.trim());
  if (source.ANALYTICS_PROVIDER && source.ANALYTICS_PROVIDER !== "none")
    enabled.push("ANALYTICS_PROVIDER");
  if (source.OTEL_CAPTURE_CONTENT === "true") enabled.push("OTEL_CAPTURE_CONTENT");
  // Session transcripts are written to DATA_DIR unencrypted.
  if (source.PI_SESSION_RECORDING === "true") enabled.push("PI_SESSION_RECORDING");
  if (enabled.length) {
    getLogger().warn(
      "privacy: telemetry is on while the privacy guard is; unset these settings to keep data local",
      { settings: enabled },
    );
  }
  return enabled;
}
