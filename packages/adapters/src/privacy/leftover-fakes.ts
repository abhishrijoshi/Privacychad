import type { PiiKind } from "./pii-detect.js";
import { existingPseudonymMap } from "./privacy-config.js";

/**
 * The kinds of detail whose fakes are still recognisable in a tool call after the swap back:
 * retyped in pieces, or in a way that does not say what the real value should look like. Such a
 * call must not run, or a site would get a made-up phone number or name.
 */
export function leftoverFakeKinds(runId: string, args: unknown): PiiKind[] {
  const map = existingPseudonymMap(runId);
  if (!map) return [];
  const kinds = new Set<PiiKind>();
  const visit = (value: unknown) => {
    if (typeof value === "string" || typeof value === "number")
      for (const kind of map.leftovers(String(value))) kinds.add(kind);
    else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  visit(args);
  return [...kinds];
}
