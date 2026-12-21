// @vitest-environment jsdom

import type { BotScript } from "@rakazo/contracts";
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const scriptsApi = vi.hoisted(() => ({
  list: vi.fn(),
  run: vi.fn(async () => ({ runId: "run-1" })),
  remove: vi.fn(async () => ({ ok: true as const })),
}));
vi.mock("../../../lib/query/rpc", () => {
  const client = { botScripts: scriptsApi };
  return {
    rpc: client,
    rpcForSpace: () => client,
    createSpaceRpc: () => client,
    selectedSpaceId: () => null,
  };
});
vi.mock("@rakazo/ui-web", () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  ),
  SectionHeading: ({
    variant: _variant,
    ...props
  }: ComponentProps<"h3"> & { variant?: string }) => <h3 {...props} />,
}));

import { SavedScriptsSection } from "./saved-scripts-section";

function script(id: string, name: string, enabled = true): BotScript {
  return {
    id,
    botId: "bot-fixture",
    name,
    description: `${name} every week`,
    language: "bash",
    inputs: [],
    reason: "routine",
    enabled,
    runs: 2,
    failures: enabled ? 0 : 3,
    lastRunAt: null,
    lastError: enabled ? null : "exited with 1",
    createdAt: "2026-12-22T00:00:00.000Z",
  };
}

let queryClient: QueryClient;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  queryClient.clear();
  scriptsApi.list.mockReset();
  scriptsApi.run.mockClear();
  scriptsApi.remove.mockClear();
  vi.unstubAllGlobals();
});

async function mount(scripts: BotScript[], canEdit = true) {
  scriptsApi.list.mockResolvedValue(scripts);
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <SavedScriptsSection botId="bot-fixture" canEdit={canEdit} />
      </QueryClientProvider>,
    ),
  );
  await act(flush);
}

function button(name: string) {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  if (!found) throw new Error(`Missing button: ${name}`);
  return found;
}

it("stays hidden when the bot has saved none", async () => {
  await mount([]);
  expect(scriptsApi.list).toHaveBeenCalledWith({ botId: "bot-fixture" }, expect.anything());
  expect(container.textContent).toBe("");
});

it("lists scripts and runs or deletes one", async () => {
  const off = script("s2", "post-update", false);
  await mount([script("s1", "sales-report"), off]);
  expect(container.querySelector("h3")?.textContent).toBe("Saved scripts");
  expect(container.textContent).toContain("sales-report every week");
  expect(container.textContent).toContain("Turned off after failing three times in a row");
  expect(button("Run post-update").disabled).toBe(true);
  await act(async () => button("Run sales-report").click());
  await act(flush);
  expect(scriptsApi.run).toHaveBeenCalledWith({ scriptId: "s1" });
  scriptsApi.list.mockResolvedValue([off]);
  await act(async () => button("Delete sales-report").click());
  await act(flush);
  expect(scriptsApi.remove).toHaveBeenCalledWith({ scriptId: "s1" });
  expect(container.textContent).not.toContain("sales-report every week");
});

it("shows no buttons to someone who can't change the bot", async () => {
  await mount([script("s1", "sales-report")], false);
  expect(container.querySelectorAll("button")).toHaveLength(0);
});
