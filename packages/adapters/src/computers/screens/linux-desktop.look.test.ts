import type { AdapterContext, ComputerRef } from "@rakazo/adapter-kit";
import { expect, it } from "vitest";
import { LinuxDesktop } from "./linux-desktop.js";

const context = {
  operationId: "test",
  traceId: "test",
  spaceId: "workspace-1",
  userId: "user-1",
  signal: new AbortController().signal,
} as AdapterContext;
const computer = { id: "sandbox-1", kind: "e2b", providerRef: "sandbox-1" } as ComputerRef;

function desktop(answer: { code: number; stdout: string }) {
  const commands: string[] = [];
  const inputs: string[] = [];
  const host = {
    environment: async () => ({
      homeDir: "/home/rakazo",
      workspaceDir: "/home/rakazo",
      browserProfilesDir: "/home/rakazo/.browser-profiles",
      displayStart: 1,
    }),
    run: async (_computer: ComputerRef, command: string) => {
      commands.push(command);
      return { code: 0, stdout: "" };
    },
    runWithInput: async (_computer: ComputerRef, command: string, input: string) => {
      commands.push(command);
      inputs.push(input);
      return answer;
    },
    screenUrl: async () => "http://screen.example",
  };
  return { screen: new LinuxDesktop(host), commands, inputs };
}

it("looks at browsers without a screen lease, setting up a screen or naming a tab in the command", async () => {
  const tabs = [
    { open: true, tabs: [{ id: "A".repeat(32), title: "Inbox", site: "mail.example" }] },
  ];
  const { screen, commands, inputs } = desktop({
    code: 0,
    stdout: JSON.stringify({ ok: true, browsers: tabs }),
  });
  expect(
    await screen.pageBrowser(computer, { command: "tabs", screens: ["bot-1"] }, context),
  ).toEqual({ ok: true, browsers: tabs });
  const tab = "B".repeat(32);
  await screen.pageBrowser(computer, { command: "tab_image", screen: "bot-1", tab }, context);
  expect(commands).toHaveLength(2);
  expect(commands[0]).toMatch(/rakazo-page-browser tabs$/);
  expect(commands[1]).not.toContain(tab);
  expect(inputs[1]).toContain(tab);
});

it("does not repeat what a failed look printed", async () => {
  const { screen } = desktop({ code: 1, stdout: "private page title" });
  expect(
    await screen.pageBrowser(computer, { command: "tabs", screens: ["bot-1"] }, context),
  ).toEqual({ ok: false, reason: "failed" });
});
