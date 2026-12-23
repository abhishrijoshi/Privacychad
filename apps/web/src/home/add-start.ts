import type { Bot, LabFeature, Ticket } from "@rakazo/contracts";
import { parseLabs } from "@rakazo/contracts";
import type { HomeStartPriority, HomeTaskAttempt } from "@rakazo/core";
import { startHomeTask } from "@rakazo/core";
import type { RpcClient } from "../lib/query/rpc";

export type StartTaskInput = {
  text: string;
  bot: Pick<Bot, "id" | "name">;
  priority: HomeStartPriority;
  /** The same for every try with these words, so neither a chat nor the list gets them twice. */
  attempt: HomeTaskAttempt;
};

/** Starts one task with the agent the person picked; see `startHomeTask`. */
export async function startTask(
  { text, bot, priority, attempt }: StartTaskInput,
  rpc: RpcClient,
  labs: { read: () => readonly LabFeature[]; apply: (next: LabFeature[]) => void },
): Promise<"task" | "chat"> {
  const readTasks = async (): Promise<Ticket[]> =>
    (await rpc.tickets.list({ scope: "board" })).tickets;
  const task = await startHomeTask({ text, botId: bot.id, priority }, attempt, {
    labs: async () => labs.read(),
    turnOnTasks: async () => {
      const me = await rpc.preferences.update({ labToggle: { feature: "board", enabled: true } });
      labs.apply(parseLabs(me.labs));
    },
    knownTasks: readTasks,
    readTasks,
    create: (input) => rpc.tickets.create(input),
    sendToChat: (input) => rpc.threads.send(input),
  });
  return task ? "task" : "chat";
}
