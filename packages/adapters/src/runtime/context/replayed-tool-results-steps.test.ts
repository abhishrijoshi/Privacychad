import type { Context } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { projectReplayedToolResultsInSteps } from "./replayed-tool-results.js";
import { ToolResultRecovery } from "./tool-result-recovery.js";

const STEP = 10_000;
const result = (id: string, bytes: number) =>
  ({
    role: "toolResult",
    toolName: "web_fetch",
    toolCallId: id,
    content: [{ type: "text", text: `${id}:`.padEnd(bytes, "x") }],
    timestamp: 0,
    isError: false,
    rakazoHistory: true,
  }) as Context["messages"][number];
const turn = (count: number) => ({
  messages: Array.from({ length: count }, (_, index) => result(`r${index}`, 4_000)),
});
const cutIds = (context: Context) =>
  context.messages.flatMap((message) =>
    message.role === "toolResult" &&
    message.content[0]?.type === "text" &&
    !message.content[0].text.startsWith(`${message.toolCallId}:`)
      ? [message.toolCallId]
      : [],
  );

describe("earlier tool results cut in steps", () => {
  it("leaves small histories alone", () => {
    const context = turn(4);
    expect(
      projectReplayedToolResultsInSteps(context, new ToolResultRecovery(), STEP, undefined),
    ).toBe(context);
  });

  it("keeps between one and two steps of the newest text whole", () => {
    const recovery = new ToolResultRecovery();
    const projected = projectReplayedToolResultsInSteps(turn(10), recovery, STEP, undefined);
    // 40,000 bytes: 30,000 are cut, whole results only, oldest first.
    expect(cutIds(projected)).toEqual(["r0", "r1", "r2", "r3", "r4", "r5", "r6"]);
  });

  it("keeps the same cut while new results add up to less than a step", () => {
    const recovery = new ToolResultRecovery();
    const before = cutIds(projectReplayedToolResultsInSteps(turn(10), recovery, STEP, undefined));
    // One more 4,000-byte result: 44,000 bytes still cut at 30,000.
    const after = cutIds(projectReplayedToolResultsInSteps(turn(11), recovery, STEP, undefined));
    expect(after).toEqual(before);
    // Three more reach 52,000: the cut moves one step, to 40,000.
    expect(cutIds(projectReplayedToolResultsInSteps(turn(13), recovery, STEP, undefined))).toEqual([
      "r0",
      "r1",
      "r2",
      "r3",
      "r4",
      "r5",
      "r6",
      "r7",
      "r8",
      "r9",
    ]);
  });

  it("lets the bot read a cut result back whole", () => {
    const recovery = new ToolResultRecovery();
    const projected = projectReplayedToolResultsInSteps(turn(10), recovery, STEP, undefined);
    const first = projected.messages[0]!;
    if (first.role !== "toolResult" || first.content[0]?.type !== "text")
      throw new Error("no notice");
    const id = /id "([^"]+)"/.exec(first.content[0].text)?.[1];
    let text = "";
    for (let page = 0; page < 10; page++) {
      const next = JSON.parse(recovery.read({ id, offset: text.length }));
      text += next.text;
      if (next.nextOffset === undefined) break;
    }
    expect(text).toBe(`r0:`.padEnd(4_000, "x"));
  });
});
