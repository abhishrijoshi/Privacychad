import { bestEffort } from "@rakazo/logging";
import { detectImageMimeType } from "../media/image-mime-type.js";
import type { ResolveHostname } from "../network/network-address.js";
import { fetchSafeWebBytes } from "./web-ssrf.js";

/** Photos in replies are larger than icons; this still keeps one answer small enough for RPC. */
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;
const MAX_CONCURRENT = 4;
const MAX_CACHED_IMAGES = 500;
const MAX_CACHED_BYTES = 64 * 1024 * 1024;
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const MISSING_TTL_MS = 10 * 60 * 1000;
/**
 * An image address in a bot reply can carry chat data in its path as well as its query. Real
 * image paths are short; long ones, or one long segment, look like encoded data and are refused.
 */
const MAX_PATH_LENGTH = 256;
const MAX_SEGMENT_LENGTH = 120;
const MAX_HOST_LABEL_LENGTH = 40;

/** `image` is a `data:image/...` URL, or null when the address was refused or held no image. */
export type ChatImageAnswer = { image: string | null };

export type ChatImageProxy = {
  image(url: string): Promise<ChatImageAnswer>;
};

export type ChatImageProxyOptions = {
  fetch?: typeof globalThis.fetch;
  resolveHostname?: ResolveHostname;
  now?: () => number;
};

/**
 * The address the server fetches for a chat image, or undefined when it is refused: https on the
 * default port only, with no user name, password, query or fragment, and no path or host label
 * long enough to hold encoded data.
 */
export function chatImageFetchUrl(input: string): string | undefined {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return undefined;
  if (url.hostname.split(".").some((label) => label.length > MAX_HOST_LABEL_LENGTH))
    return undefined;
  if (url.pathname.length > MAX_PATH_LENGTH) return undefined;
  if (url.pathname.split("/").some((segment) => segment.length > MAX_SEGMENT_LENGTH))
    return undefined;
  return `${url.origin}${url.pathname}`;
}

/**
 * Loads images that bot replies link to on the server, so the reader's browser never contacts the
 * image's host. Only the address without its query and fragment is fetched (see
 * `chatImageFetchUrl`), every hop goes through the SSRF-checked fetch, only raster images are
 * returned, and nothing identifying the reader (cookies, referrer, their IP) reaches the host.
 */
export function createChatImageProxy(options: ChatImageProxyOptions = {}): ChatImageProxy {
  const now = options.now ?? Date.now;
  const cache = new Map<string, { image: string | null; expiresAt: number }>();
  const inFlight = new Map<string, Promise<ChatImageAnswer>>();
  let cachedBytes = 0;
  let running = 0;

  const forget = (key: string) => {
    cachedBytes -= cache.get(key)?.image?.length ?? 0;
    cache.delete(key);
  };
  const remember = (key: string, image: string | null) => {
    forget(key);
    cache.set(key, { image, expiresAt: now() + (image ? FOUND_TTL_MS : MISSING_TTL_MS) });
    cachedBytes += image?.length ?? 0;
    while (cache.size > MAX_CACHED_IMAGES || cachedBytes > MAX_CACHED_BYTES) {
      forget(cache.keys().next().value!);
    }
  };

  return {
    async image(input) {
      const url = chatImageFetchUrl(input);
      if (!url) return { image: null };
      const cached = cache.get(url);
      if (cached && cached.expiresAt > now()) {
        cache.delete(url);
        cache.set(url, cached);
        return { image: cached.image };
      }
      const pending = inFlight.get(url);
      if (pending) return pending;
      // A busy server answers "no image" without remembering it, so a later tap can try again.
      if (running >= MAX_CONCURRENT) return { image: null };
      running += 1;
      // A failed fetch is logged, so images that never load on a server can be traced.
      const lookup = bestEffort("load an image in a reply", fetchChatImage(url, options))
        .then((loaded): ChatImageAnswer => {
          const image = loaded ?? null;
          remember(url, image);
          return { image };
        })
        .finally(() => {
          running -= 1;
          inFlight.delete(url);
        });
      inFlight.set(url, lookup);
      return lookup;
    },
  };
}

async function fetchChatImage(url: string, options: ChatImageProxyOptions): Promise<string | null> {
  const response = await fetchSafeWebBytes(url, {
    fetch: options.fetch,
    resolveHostname: options.resolveHostname,
    timeoutMs: FETCH_TIMEOUT_MS,
    maxBytes: IMAGE_MAX_BYTES,
    maxRedirects: MAX_REDIRECTS,
    allowedPorts: [443],
    // A redirect is held to the same rules, so it cannot add a query the first address lacked.
    allowRedirect: (next) => chatImageFetchUrl(next.href) === `${next.origin}${next.pathname}`,
    headers: { accept: "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.8" },
  });
  if (response.status < 200 || response.status >= 300) return null;
  // The bytes decide the type: an SVG or HTML body labelled as an image is not shown.
  const mime = detectImageMimeType(response.body);
  if (!mime) return null;
  return `data:${mime};base64,${Buffer.from(response.body).toString("base64")}`;
}
