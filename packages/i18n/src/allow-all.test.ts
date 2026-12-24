import { expect, it } from "vitest";
import { allowAllTimeLeft } from "./allow-all.js";

const MINUTE = 60_000;

it("rounds the time left up to whole minutes and leaves out an empty part", () => {
  expect(allowAllTimeLeft(8 * 60 * MINUTE)).toBe("8 h left");
  expect(allowAllTimeLeft(8 * 60 * MINUTE - 1)).toBe("8 h left");
  expect(allowAllTimeLeft(7 * 60 * MINUTE + 59 * MINUTE)).toBe("7 h 59 min left");
  expect(allowAllTimeLeft(59 * MINUTE + 1)).toBe("1 h left");
  expect(allowAllTimeLeft(1)).toBe("1 min left");
});
