import { describe, expect, it, vi } from "vitest";
import { chatImageFetchUrl, createChatImageProxy } from "./chat-image-proxy.js";

describe("chatImageFetchUrl", () => {
  it("drops the query and fragment, which could carry chat data", () => {
    expect(chatImageFetchUrl("https://cdn.example.com/a/photo.png?q=secret#frag")).toBe(
      "https://cdn.example.com/a/photo.png",
    );
  });

  it.each([
    ["plain http", "http://cdn.example.com/photo.png"],
    ["another port", "https://cdn.example.com:8443/photo.png"],
    ["a user name", "https://user@cdn.example.com/photo.png"],
    ["a long path segment", `https://cdn.example.com/${"a".repeat(121)}.png`],
    ["a long path", `https://cdn.example.com/${"abcdefghij/".repeat(26)}x.png`],
    ["a long host label", `https://${"a".repeat(41)}.example.com/photo.png`],
    ["not a URL", "photo.png"],
    ["a data URL", "data:image/png;base64,AAAA"],
  ])("refuses %s", (_name, url) => {
    expect(chatImageFetchUrl(url)).toBeUndefined();
  });
});

describe("createChatImageProxy", () => {
  it("answers no image for a refused address without fetching", async () => {
    const fetch = vi.fn();
    const proxy = createChatImageProxy({ fetch: fetch as unknown as typeof globalThis.fetch });
    expect(await proxy.image("http://cdn.example.com/photo.png")).toEqual({ image: null });
    expect(fetch).not.toHaveBeenCalled();
  });
});
