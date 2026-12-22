import { expect, it, vi } from "vitest";
import { loadAllBrowsers, loadSpaceBrowsers } from "./all-browsers";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../api/api", () => ({
  rpc,
  captureApiRequestContext: async () => ({
    apiBase: "https://example.test",
    headers: { authorization: "fixture" },
  }),
}));

const bot = (id: string) => ({ id, name: id }) as never;
const browser = (botId: string) => ({ botId, open: true, tabs: [] });
/** Answers each Space's list from `answers`; an Error is thrown. */
function answer(answers: Record<string, unknown>) {
  rpc.mockImplementation(async (_proc, _input, options) => {
    const value = answers[options.requestContext.headers["x-rakazo-space-id"]];
    if (value instanceof Error) throw value;
    return value;
  });
}

it("asks each Space for its own bots' browsers and leaves out one that fails", async () => {
  answer({
    home: [browser("a"), browser("gone")],
    work: new Error("offline"),
    shared: [browser("c")],
  });
  const browsers = await loadSpaceBrowsers([
    { id: "home", bots: [bot("a")] },
    { id: "work", bots: [bot("b")] },
    { id: "empty", bots: [] },
    { id: "shared", bots: [bot("c")] },
  ]);
  expect(browsers.map(({ spaceId, bot: { id } }) => [spaceId, id])).toEqual([
    ["home", "a"],
    ["shared", "c"],
  ]);
  expect(rpc).toHaveBeenCalledTimes(3);
});

it("reports the failure when no Space answers", async () => {
  answer({ home: new Error("offline") });
  await expect(loadSpaceBrowsers([{ id: "home", bots: [bot("a")] }])).rejects.toThrow("offline");
});

it("keeps to the organization the inbox shows", async () => {
  rpc.mockImplementation(async (proc: string, _input, options) =>
    proc === "spaces/list"
      ? {
          spaces: [
            { id: "home", inboxOrganizationId: "one", bots: [bot("a")] },
            { id: "other", inboxOrganizationId: "two", bots: [bot("b")] },
          ],
        }
      : [browser(options.requestContext.headers["x-rakazo-space-id"] === "home" ? "a" : "b")],
  );
  expect((await loadAllBrowsers("one")).map((agent) => agent.bot.id)).toEqual(["a"]);
  expect((await loadAllBrowsers()).map((agent) => agent.bot.id)).toEqual(["a", "b"]);
});
