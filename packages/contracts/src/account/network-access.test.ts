import { describe, expect, it } from "vitest";
import {
  checkAllowedSite,
  DEFAULT_ALLOWED_SITES,
  NetworkAccessUpdateSchema,
  siteAllowed,
} from "./network-access.js";

describe("allowed sites", () => {
  it("takes an exact site or every subdomain, tidied", () => {
    expect(checkAllowedSite(" WWW.Example.com. ")).toEqual({ ok: true, site: "www.example.com" });
    expect(checkAllowedSite("*.example.com")).toEqual({ ok: true, site: "*.example.com" });
    expect(checkAllowedSite("https://docs.example.com")).toEqual({
      ok: true,
      site: "docs.example.com",
    });
  });

  it("refuses addresses with a path, IPs, wide wildcards and private names", () => {
    expect(checkAllowedSite("https://example.com/page")).toEqual({ ok: false, reason: "address" });
    expect(checkAllowedSite("example.com/page")).toEqual({ ok: false, reason: "address" });
    expect(checkAllowedSite("10.0.0.5")).toEqual({ ok: false, reason: "ip" });
    expect(checkAllowedSite("[::1]")).toMatchObject({ ok: false });
    expect(checkAllowedSite("*")).toEqual({ ok: false, reason: "too_wide" });
    expect(checkAllowedSite("*.com")).toEqual({ ok: false, reason: "too_wide" });
    expect(checkAllowedSite("*.co.uk")).toEqual({ ok: false, reason: "too_wide" });
    expect(checkAllowedSite("a.*.example.com")).toEqual({ ok: false, reason: "too_wide" });
    expect(checkAllowedSite("localhost")).toEqual({ ok: false, reason: "private" });
    expect(checkAllowedSite("printer.local")).toEqual({ ok: false, reason: "private" });
    expect(checkAllowedSite("")).toEqual({ ok: false, reason: "empty" });
    expect(checkAllowedSite("bad_name.com")).toEqual({ ok: false, reason: "invalid" });
  });

  it("matches a host exactly or under a wildcard", () => {
    const sites = ["www.example.com", "*.github.com"];
    expect(siteAllowed("www.example.com", sites)).toBe(true);
    expect(siteAllowed("example.com", sites)).toBe(false);
    expect(siteAllowed("api.github.com", sites)).toBe(true);
    expect(siteAllowed("github.com", sites)).toBe(false);
    expect(siteAllowed("evilgithub.com", sites)).toBe(false);
    expect(siteAllowed("api.github.com.evil.test", sites)).toBe(false);
  });

  it("ships defaults that all pass the same check", () => {
    for (const site of DEFAULT_ALLOWED_SITES)
      expect(checkAllowedSite(site)).toEqual({ ok: true, site });
  });

  it("refuses an update with a bad site, or nothing in it", () => {
    expect(NetworkAccessUpdateSchema.safeParse({ sites: ["*"] }).success).toBe(false);
    expect(NetworkAccessUpdateSchema.safeParse({}).success).toBe(false);
    expect(NetworkAccessUpdateSchema.parse({ level: "full", sites: ["Example.com"] })).toEqual({
      level: "full",
      sites: ["example.com"],
    });
  });
});
