import { describe, expect, it } from "vitest";
import type { PageMemory } from "./page-diff.js";
import { changedLines, PAGE_DIFF_HEADER, pageDiffForModel } from "./page-diff.js";

const page = (n: number, extra: string[] = []) =>
  [...Array.from({ length: n }, (_, i) => `- link "Item ${i}" [ref=e${i}]`), ...extra].join("\n");
const url = "https://shop.example/cart";

describe("page diffs", () => {
  it("sends the first look and a new page whole", () => {
    const memory: { last?: PageMemory } = {};
    const first = { ok: true, url, tree: page(60) };
    expect(pageDiffForModel(first, memory)).toBe(first);
    const other = { ok: true, url: "https://shop.example/pay", tree: page(60) };
    expect(pageDiffForModel(other, memory)).toBe(other);
  });

  it("sends only what changed after a step on the same page", () => {
    const memory: { last?: PageMemory } = {};
    pageDiffForModel({ url, tree: page(60, ['- status "Cart is empty"']) }, memory);
    const next = pageDiffForModel(
      { ok: true, url, tree: page(60, ['- status "1 item in cart"']) },
      memory,
    );
    expect(next.tree).toBe(
      [
        PAGE_DIFF_HEADER,
        "Added or changed:",
        '- status "1 item in cart"',
        "Gone:",
        '- - status "Cart is empty"',
      ].join("\n"),
    );
  });

  it("sends the page whole after a big change, on a small page, or when asked to look", () => {
    const memory: { last?: PageMemory } = {};
    pageDiffForModel({ url, tree: page(60) }, memory);
    const big = { url, tree: page(60).replaceAll("Item", "Product") };
    expect(pageDiffForModel(big, memory)).toBe(big);
    const small: { last?: PageMemory } = {};
    pageDiffForModel({ url, tree: page(10) }, small);
    const smallNext = { url, tree: page(10, ["- text Done"]) };
    expect(pageDiffForModel(smallNext, small)).toBe(smallNext);
    const look = { url, tree: page(60, ["- text Done"]) };
    expect(pageDiffForModel(look, memory, { whole: true })).toBe(look);
  });

  it("sends the page whole again after a few diffs in a row", () => {
    const memory: { last?: PageMemory } = {};
    pageDiffForModel({ url, tree: page(60) }, memory);
    const shapes = [1, 2, 3, 4, 5].map((step) =>
      pageDiffForModel({ url, tree: page(60, [`- text Step ${step}`]) }, memory),
    );
    expect(shapes.slice(0, 4).every((r) => r.tree.startsWith(PAGE_DIFF_HEADER))).toBe(true);
    expect(shapes[4]!.tree.startsWith(PAGE_DIFF_HEADER)).toBe(false);
  });

  it("counts repeated lines, so one more copy of a line shows as added", () => {
    expect(changedLines(["a", "b", "b"], ["a", "b", "b", "b"])).toEqual({
      added: ["b"],
      removed: [],
    });
  });
});
