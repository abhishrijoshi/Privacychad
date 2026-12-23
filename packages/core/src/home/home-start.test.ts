import type { CreateTicketInput, Ticket } from "@rakazo/contracts";
import { TICKET_TITLE_MAX_LENGTH } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import type { HomeTaskAttempt, HomeTaskStart } from "./home-start.js";
import { startHomeTask, taskFromText } from "./home-start.js";

describe("taskFromText", () => {
  it("keeps one short line as the title alone", () => {
    expect(taskFromText("  Book a   train \n")).toEqual({ title: "Book a train" });
  });

  it("titles longer notes with their first line and keeps every word", () => {
    expect(taskFromText("\nBook a train\n\n- window seat\n- after 9")).toEqual({
      title: "Book a train",
      description: "Book a train\n\n- window seat\n- after 9",
    });
  });

  it("shortens a long line at a word and keeps the whole of it", () => {
    const text = "find a quiet hotel near the station ".repeat(10).trim();
    const { title, description } = taskFromText(text);
    expect(title.length).toBeLessThanOrEqual(TICKET_TITLE_MAX_LENGTH);
    expect(title.endsWith("…")).toBe(true);
    expect(text.split(" ")).toContain(title.slice(0, -1).split(" ").at(-1));
    expect(description).toBe(text);
  });

  it("never cuts an emoji in half when a line has no spaces", () => {
    const { title } = taskFromText(`a${"🚆".repeat(TICKET_TITLE_MAX_LENGTH)}`);
    expect(title.length).toBeLessThanOrEqual(TICKET_TITLE_MAX_LENGTH);
    expect(() => encodeURIComponent(title)).not.toThrow();
  });
});

const start: HomeTaskStart = { text: "Book a train", botId: "bot-1", priority: "urgent" };
const refused = (status = 404) => Object.assign(new Error("Not found"), { status });

/** An account and its board, refusing tasks while the feature is off as the server does. */
function account({ labs = ["mail"], tasks = [] as Ticket[] } = {}) {
  const state = { labs: [...labs], tasks: [...tasks] };
  const board = async () => {
    if (!state.labs.includes("board")) throw refused();
    return state.tasks;
  };
  const ports = {
    labs: vi.fn(async (): Promise<readonly string[]> => [...state.labs]),
    turnOnTasks: vi.fn(async () => {
      state.labs.push("board");
    }),
    knownTasks: vi.fn(board),
    readTasks: vi.fn(board),
    create: vi.fn(async (input: CreateTicketInput) => {
      await board();
      const task = { id: `task-${state.tasks.length + 1}`, description: null, ...input } as Ticket;
      state.tasks.push(task);
      return task;
    }),
    sendToChat: vi.fn(async (_input: { botId: string; text: string; clientNonce: string }) => {}),
  };
  return { state, ports };
}
const newAttempt = (): HomeTaskAttempt => ({ nonce: "nonce-1" });

describe("startHomeTask", () => {
  it("gives the task to the picked agent", async () => {
    const { ports, state } = account({ labs: ["board"] });
    await startHomeTask(start, newAttempt(), ports);
    expect(state.tasks).toMatchObject([
      { title: "Book a train", assigneeBotId: "bot-1", priority: "urgent" },
    ]);
    expect(ports.turnOnTasks).not.toHaveBeenCalled();
    expect(ports.sendToChat).not.toHaveBeenCalled();
  });

  it("turns tasks on first and leaves the other features alone", async () => {
    const { ports, state } = account({ labs: ["mail", "calendar"] });
    await startHomeTask(start, newAttempt(), ports);
    expect(state.labs).toEqual(["mail", "calendar", "board"]);
    expect(state.tasks).toHaveLength(1);
  });

  it("turns tasks on when they were turned off since the app last looked", async () => {
    const { ports, state } = account();
    ports.labs.mockResolvedValue(["board"]);
    await startHomeTask(start, newAttempt(), ports);
    expect(ports.turnOnTasks).toHaveBeenCalledOnce();
    expect(state.tasks).toHaveLength(1);
  });

  it.each([400, 403, 404])("sends the words to the agent's chat on a %i refusal", async (code) => {
    const { ports, state } = account();
    ports.create.mockRejectedValue(refused(code));
    expect(await startHomeTask(start, newAttempt(), ports)).toBeNull();
    expect(state.tasks).toHaveLength(0);
    expect(ports.sendToChat.mock.calls).toEqual([
      [{ botId: "bot-1", text: "Book a train", clientNonce: "nonce-1" }],
    ]);
  });

  it("does not turn a lost connection into a chat message", async () => {
    const { ports } = account({ labs: ["board"] });
    ports.create.mockRejectedValue(new TypeError("Network request failed"));
    await expect(startHomeTask(start, newAttempt(), ports)).rejects.toThrow();
    expect(ports.sendToChat).not.toHaveBeenCalled();
  });

  it("finds the task a lost answer already made instead of making a second", async () => {
    const older = { id: "old", description: null, title: "Book a train" } as Ticket;
    const { ports, state } = account({
      labs: ["board"],
      tasks: [{ ...older, assigneeBotId: "bot-1", priority: "urgent" }],
    });
    const create = ports.create.getMockImplementation()!;
    ports.create.mockImplementationOnce(async (input) => {
      await create(input);
      throw new TypeError("Network request failed");
    });
    const attempt = newAttempt();
    await expect(startHomeTask(start, attempt, ports)).rejects.toThrow();
    expect((await startHomeTask(start, attempt, ports))?.id).toBe("task-2");
    expect(state.tasks).toHaveLength(2);
  });

  it("repeats a chat message under the same nonce", async () => {
    const { ports } = account();
    ports.turnOnTasks.mockRejectedValue(refused(400));
    ports.sendToChat.mockRejectedValueOnce(new TypeError("Network request failed"));
    const attempt = newAttempt();
    await expect(startHomeTask(start, attempt, ports)).rejects.toThrow();
    await startHomeTask(start, attempt, ports);
    expect(ports.sendToChat.mock.calls.map(([sent]) => sent.clientNonce)).toEqual([
      "nonce-1",
      "nonce-1",
    ]);
    expect(ports.create).not.toHaveBeenCalled();
  });
});
