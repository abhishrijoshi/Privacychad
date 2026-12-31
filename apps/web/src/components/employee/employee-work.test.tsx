// @vitest-environment jsdom

import type { BotEmployment } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EmployeeWork } from "./employee-work";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const host = document.createElement("div");
let root = createRoot(host);
beforeEach(() => {
  root = createRoot(host);
});
afterEach(() => act(async () => root.unmount()));

const show = (on: Partial<BotEmployment>) =>
  act(async () =>
    root.render(
      <EmployeeWork
        on={{
          goal: "Sell",
          state: "resting",
          sessions: 1,
          nextSessionAt: null,
          nonstop: false,
          lastNote: null,
          plan: [],
          activity: [],
          ...on,
        }}
      />,
    ),
  );

it("shows the plan with open work first, its results, and what sessions did", async () => {
  await show({});
  expect(host.textContent).toContain("making a plan");
  await show({ state: "paused" });
  expect(host.textContent).toBe("");

  const open = Array.from({ length: 5 }, (_, n) => ({
    id: `${n + 2}`,
    title: `Piece ${n + 2}`,
    state: "open" as const,
    target: "3 replies",
  }));
  await show({
    plan: [
      {
        id: "1",
        title: "Listings",
        state: "done",
        result: "15 live",
        link: "https://example.com/",
      },
      ...open,
    ],
    activity: [{ at: "2027-01-02T09:00:00.000Z", done: "Wrote to 4 partners" }],
  });
  expect(host.textContent).toContain("Target: 3 replies");
  expect(host.textContent).toContain("Wrote to 4 partners");
  expect(host.textContent).not.toContain("Listings");
  await act(async () => host.querySelector("button")!.click());
  expect(host.textContent).toContain("Done. 15 live");
  expect(host.querySelector("a")!.getAttribute("href")).toBe("https://example.com/");
});
