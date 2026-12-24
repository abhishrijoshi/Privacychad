// @vitest-environment jsdom
import { allowAllReading } from "@rakazo/core";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAllowAllTimeLeft } from "./use-allow-all";

const MINUTE = 60_000;
let root: Root;
let left: number;
const ended = vi.fn();

function TimeLeft({ endsAt }: { endsAt: number | null }) {
  left = useAllowAllTimeLeft(endsAt, ended);
  return null;
}
const show = (endsAt: number | null) => act(() => root.render(<TimeLeft endsAt={endsAt} />));
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const reading = (remainingMs: number) =>
  // `until` is hours off this device's clock, as when its time is set wrong.
  allowAllReading({ active: true, until: "2001-01-01T00:00:00.000Z", remainingMs }).endsAt;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  ended.mockReset();
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("counts down by minutes whatever the device's own clock says or is changed to", () => {
  vi.setSystemTime("2040-05-05T05:05:05Z");
  show(reading(2.5 * MINUTE));
  expect(Math.ceil(left / MINUTE)).toBe(3);
  vi.setSystemTime("1999-01-01T00:00:00Z");
  pass(0.5 * MINUTE + 10);
  expect(Math.ceil(left / MINUTE)).toBe(2);
  vi.setSystemTime("2060-01-01T00:00:00Z");
  pass(MINUTE);
  expect(Math.ceil(left / MINUTE)).toBe(1);
  expect(ended).not.toHaveBeenCalled();
  pass(MINUTE);
  expect(left).toBe(0);
  expect(ended).toHaveBeenCalledOnce();
});

it("starts from the full time when it is turned on long after the screen opened", () => {
  show(null);
  expect(left).toBe(0);
  pass(30 * MINUTE);
  show(reading(480 * MINUTE));
  expect(left).toBe(480 * MINUTE);
  show(null);
  expect(left).toBe(0);
  pass(481 * MINUTE);
  expect(ended).not.toHaveBeenCalled();
});
