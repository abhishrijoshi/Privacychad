import { describe, expect, it } from "vitest";
import { homeNewsLines } from "./home-news.js";

describe("homeNewsLines", () => {
  it("moves on at each opening and wraps without repeating a line", () => {
    const items = ["a", "b", "c", "d", "e"];
    expect(homeNewsLines(items, 0)).toEqual(["a", "b", "c"]);
    expect(homeNewsLines(items, 1)).toEqual(["d", "e", "a"]);
    expect(homeNewsLines(items, 2)).toEqual(["b", "c", "d"]);
  });

  it("shows what there is when that is three or fewer", () => {
    expect(homeNewsLines([], 4)).toEqual([]);
    expect(homeNewsLines(["a", "b"], 7)).toEqual(["a", "b"]);
  });
});
