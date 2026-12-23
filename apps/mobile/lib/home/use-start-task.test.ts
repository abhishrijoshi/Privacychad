import { deferred, flush } from "@rakazo/core/test-async";
import { beforeEach, expect, it, vi } from "vitest";
import { queryClient, rpcQuery } from "../query/query";
import {
  changeTaskDraft,
  closeTaskDraft,
  openTaskDraft,
  startTaskDraft,
  taskDraft,
} from "./use-start-task";

const app = vi.hoisted(() => ({ spaceId: "space-a", rpc: vi.fn(), alert: vi.fn() }));
vi.mock("../api/api", () => ({
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => app.spaceId,
  captureApiRequestContext: async () => ({ apiBase: "https://app.example.test", headers: {} }),
  isServerReachable: () => true,
  subscribeServerReachable: () => () => {},
  rpc: app.rpc,
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../native/haptics", () => ({ hapticSuccess: vi.fn() }));

const ticket = { id: "new", title: "Book a train" };
const sent = (proc: string) => app.rpc.mock.calls.filter(([called]) => called === proc);
let create: () => Promise<unknown>;

beforeEach(() => {
  app.spaceId = "space-a";
  queryClient.clear();
  create = async () => ticket;
  app.rpc.mockReset();
  app.rpc.mockImplementation(async (proc: string) => {
    if (proc === "me") return { labs: ["board"] };
    if (proc === "tickets/list") return { tickets: [{ id: "old" }] };
    if (proc === "tickets/create") return create();
    return {};
  });
  changeTaskDraft({ text: "" });
  closeTaskDraft();
  openTaskDraft();
});

it("starts nothing until the person has picked an agent", async () => {
  changeTaskDraft({ text: "Book a train" });
  expect(taskDraft()).toMatchObject({ botId: null, priority: "normal" });
  expect(await startTaskDraft()).toBe(false);
  expect(app.rpc).not.toHaveBeenCalled();
});

it("makes one task however often Start is pressed, and shows it at once", async () => {
  const answer = deferred<unknown>();
  create = () => answer.promise;
  changeTaskDraft({ text: "Book a train", botId: "bot-1" });
  const first = startTaskDraft();
  expect(await startTaskDraft()).toBe(false);
  closeTaskDraft();
  openTaskDraft();
  expect(taskDraft().starting).toBe(true);
  expect(await startTaskDraft()).toBe(false);
  await flush();
  answer.resolve(ticket);
  expect(await first).toBe(true);
  expect(sent("tickets/create")).toHaveLength(1);
  expect(taskDraft()).toMatchObject({ text: "", botId: null, starting: false });
  const board = queryClient.getQueryData(rpcQuery("tickets/list", { scope: "board" }).queryKey);
  expect(board?.tickets.map((task) => task.id)).toEqual(["new", "old"]);
});

it("keeps the words and says why when a start fails", async () => {
  create = async () => {
    throw new Error("The agent is being moved.");
  };
  changeTaskDraft({ text: "Book a train", botId: "bot-1", priority: "urgent" });
  expect(await startTaskDraft()).toBe(false);
  expect(taskDraft()).toEqual({
    text: "Book a train",
    botId: "bot-1",
    priority: "urgent",
    starting: false,
    error: "The agent is being moved.",
  });
});

it("keeps unsent words when the sheet closes, but not the picked agent", () => {
  changeTaskDraft({ text: "Book a train", botId: "bot-1" });
  closeTaskDraft();
  openTaskDraft("Then a hotel");
  expect(taskDraft()).toMatchObject({ text: "Book a train\nThen a hotel", botId: null });
});

it("does not carry a draft into another Space", () => {
  changeTaskDraft({ text: "Book a train" });
  app.spaceId = "space-b";
  expect(taskDraft().text).toBe("");
});
