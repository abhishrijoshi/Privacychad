/** Headers that describe this machine or its network rather than the request. */
const FINGERPRINT_HEADERS = [
  /^x-stainless-/i,
  /^x-forwarded-/i,
  /^forwarded$/i,
  /^x-real-ip$/i,
  /^via$/i,
  /^x-client-(?:ip|version|platform|os)/i,
];

const GENERIC_USER_AGENT = "privacy-client";

function isFingerprintHeader(name: string): boolean {
  return FINGERPRINT_HEADERS.some((pattern) => pattern.test(name));
}

/** `headers` without fingerprint headers and with a generic user agent, plus how many were dropped. */
export function stripFingerprintHeaders(headers: Record<string, string | null>): {
  headers: Record<string, string | null>;
  stripped: number;
} {
  let stripped = 0;
  const kept: Record<string, string | null> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (isFingerprintHeader(name)) stripped++;
    else if (name.toLowerCase() !== "user-agent") kept[name] = value;
  }
  kept["user-agent"] = GENERIC_USER_AGENT;
  return { headers: kept, stripped };
}

interface EgressRequest {
  host: string;
  strippedHeaders: number;
}

/**
 * A fetch that drops fingerprint headers the provider SDK adds (OS, architecture, runtime and SDK
 * versions) and reports each request's destination. The key and content headers pass untouched.
 */
export function privacyFetch(
  inner: typeof globalThis.fetch,
  onRequest?: (request: EgressRequest) => void,
): typeof globalThis.fetch {
  return (input, init) => {
    const source = init?.headers ?? (input instanceof Request ? input.headers : undefined);
    const headers = new Headers(source);
    let stripped = 0;
    for (const name of [...headers.keys()]) {
      if (!isFingerprintHeader(name)) continue;
      headers.delete(name);
      stripped++;
    }
    headers.set("user-agent", GENERIC_USER_AGENT);
    const url = input instanceof Request ? input.url : String(input);
    try {
      onRequest?.({ host: new URL(url).host, strippedHeaders: stripped });
    } catch {
      /* Reporting never blocks the request. */
    }
    return inner(input, { ...init, headers });
  };
}
