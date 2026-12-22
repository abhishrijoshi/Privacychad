import * as z from "zod";

/**
 * How much of the network the code a bot runs on its computer may reach (its shell, scripts and
 * installs). The browser is not covered. Limited reaches only the sites on the person's list.
 */
export const NETWORK_ACCESS_LEVELS = ["limited", "full", "none"] as const;
export const NetworkAccessLevelSchema = z.enum(NETWORK_ACCESS_LEVELS);
export type NetworkAccessLevel = z.infer<typeof NetworkAccessLevelSchema>;
export const DEFAULT_NETWORK_ACCESS: NetworkAccessLevel = "limited";

/** Package registries and GitHub, so installs and code tasks work on Limited from the start. */
export const DEFAULT_ALLOWED_SITES = [
  "registry.npmjs.org",
  "registry.yarnpkg.com",
  "pypi.org",
  "files.pythonhosted.org",
  "crates.io",
  "static.crates.io",
  "index.crates.io",
  "proxy.golang.org",
  "sum.golang.org",
  "rubygems.org",
  "repo.maven.apache.org",
  "repo1.maven.org",
  "github.com",
  "*.github.com",
  "*.githubusercontent.com",
  "codeload.github.com",
] as const;

export const MAX_ALLOWED_SITES = 200;
const MAX_SITE_LENGTH = 253;
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
/** Top-level domains a wildcard may not sit directly on, beyond any single label. */
const WIDE_SUFFIXES = new Set(["co.uk", "com.au", "co.in", "co.jp", "com.br", "co.nz", "co.za"]);
const PRIVATE_NAMES = new Set(["localhost", "localhost.localdomain", "local", "internal"]);

export type AllowedSiteCheck =
  | { ok: true; site: string }
  | {
      ok: false;
      reason: "empty" | "address" | "ip" | "too_wide" | "private" | "invalid" | "too_long";
    };

/**
 * One allowed site as the person typed it, checked and tidied: `www.example.com`, or
 * `*.example.com` for every subdomain. A pasted address keeps only its host. IP addresses, a bare
 * `*`, a wildcard on a whole top-level domain and private names are refused.
 */
export function checkAllowedSite(input: string): AllowedSiteCheck {
  let value = input.trim().toLowerCase();
  if (!value) return { ok: false, reason: "empty" };
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(value)) {
    try {
      const url = new URL(value);
      // A site, not a page: an address with a path, query or port names more than a site.
      if (url.pathname !== "/" || url.search || url.hash || url.port || url.username)
        return { ok: false, reason: "address" };
      value = url.hostname;
    } catch {
      return { ok: false, reason: "address" };
    }
  }
  if (/[/?#@:\s]/.test(value)) return { ok: false, reason: "address" };
  value = value.replace(/\.$/, "");
  if (value.length > MAX_SITE_LENGTH) return { ok: false, reason: "too_long" };
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value) || value.includes("["))
    return { ok: false, reason: "ip" };
  const wildcard = value.startsWith("*.");
  const host = wildcard ? value.slice(2) : value;
  if (value === "*" || host.includes("*")) return { ok: false, reason: "too_wide" };
  const labels = host.split(".");
  if (!labels.every((label) => LABEL.test(label))) return { ok: false, reason: "invalid" };
  if (PRIVATE_NAMES.has(host) || /\.(local|localhost|internal|lan|home\.arpa)$/.test(host))
    return { ok: false, reason: "private" };
  if (labels.length < 2) return { ok: false, reason: wildcard ? "too_wide" : "invalid" };
  if (wildcard && WIDE_SUFFIXES.has(host)) return { ok: false, reason: "too_wide" };
  if (/^\d+$/.test(labels.at(-1)!)) return { ok: false, reason: "ip" };
  return { ok: true, site: value };
}

/** Whether a host name is on the list: an exact entry, or under a `*.` entry. */
export function siteAllowed(host: string, sites: readonly string[]): boolean {
  const name = host.trim().toLowerCase().replace(/\.$/, "");
  if (!name) return false;
  return sites.some((site) =>
    site.startsWith("*.")
      ? name.endsWith(site.slice(1)) && name.length > site.length - 1
      : name === site,
  );
}

export const AllowedSiteSchema = z
  .string()
  .max(MAX_SITE_LENGTH + 16)
  .transform((value, ctx) => {
    const checked = checkAllowedSite(value);
    if (!checked.ok) {
      ctx.addIssue({ code: "custom", message: `Not an allowed site: ${checked.reason}` });
      return z.NEVER;
    }
    return checked.site;
  });

export const NetworkAccessSchema = z.object({
  level: NetworkAccessLevelSchema,
  sites: z.array(z.string()),
  defaults: z.array(z.string()),
});
export type NetworkAccess = z.infer<typeof NetworkAccessSchema>;

export const NetworkAccessUpdateSchema = z
  .object({
    level: NetworkAccessLevelSchema.optional(),
    /** The whole list, replacing the saved one. */
    sites: z.array(AllowedSiteSchema).max(MAX_ALLOWED_SITES).optional(),
  })
  .refine((patch) => patch.level !== undefined || patch.sites !== undefined, {
    message: "Nothing to update",
  });

/** What the proxy answers, and the bot reads, when code reaches for a site that is not allowed. */
export function blockedSiteMessage(host: string, level: NetworkAccessLevel): string {
  return level === "none"
    ? `Network access is off for code on this computer, so ${host} was not reached. The person can change this in Settings > Advanced > Network access.`
    : `${host} is not on the allowed sites list, so it was not reached. Ask the person to add ${host} in Settings > Advanced > Network access, or to choose Full.`;
}
