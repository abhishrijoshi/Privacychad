// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { botComputerPath, useRequestedComputer } from "./open-browser";

it("opens the computer an address asks for once, when its bot has loaded", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const open = vi.fn();
  let address = "";
  function Chat({ loaded }: { loaded: string | undefined }) {
    const { pathname, search } = useLocation();
    address = pathname + search;
    useRequestedComputer(loaded, open);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const show = (loaded: string | undefined) =>
    act(async () =>
      root.render(
        <MemoryRouter initialEntries={[`${botComputerPath("bot-b")}&m=1`]}>
          <Routes>
            <Route path="/app/:botId" element={<Chat loaded={loaded} />} />
          </Routes>
        </MemoryRouter>,
      ),
    );
  await show(undefined);
  // The chat shown before is still the active one.
  await show("bot-a");
  expect(open).not.toHaveBeenCalled();
  await show("bot-b");
  await show("bot-b");
  expect(open.mock.calls).toEqual([["bot-b"]]);
  expect(address).toBe("/app/bot-b?m=1");
  await act(async () => root.unmount());
});
