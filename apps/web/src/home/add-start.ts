import type { Bot, LabFeature } from "@rakazo/contracts";
import { parseLabs } from "@rakazo/contracts";
import type { HOME_PRIORITIES } from "@rakazo/core";
import { errorCode, isRetryableError, taskFromText } from "@rakazo/core";
import type { RpcClient } from "../lib/query/rpc";

export type HomePriority = (typeof HOME_PRIORITIES)[number];
export type StartTaskInput = {
  text: string;
  bot: Pick<Bot, "id" | "name">;
  priority: HomePriority;
  /** The same for every try with these words, so a chat never gets them twice. */
  clientNonce: string;
};

/** The server understood and said no, so nothing was made and the words can go another way. */
const refused = (error: unknown) => !isRetryableError(error) && errorCode(error) !== "UNAUTHORIZED";

/**
 * Starts one task with the agent the person picked. An account that never had tasks gets them now.
 * Where the server keeps tasks off, the words go to that agent's chat instead.
 */
export async function startTask(
  { text, bot, priority, clientNonce }: StartTaskInput,
  rpc: RpcClient,
  labs: { read: () => readonly LabFeature[]; apply: (next: LabFeature[]) => void },
): Promise<"task" | "chat"> {
  try {
    if (!labs.read().includes("board")) {
      const me = await rpc.preferences.update({ labToggle: { feature: "board", enabled: true } });
      labs.apply(parseLabs(me.labs));
    }
    await rpc.tickets.create({ ...taskFromText(text), priority, assigneeBotId: bot.id });
    return "task";
  } catch (error) {
    if (!refused(error)) throw error;
  }
  await rpc.threads.send({ botId: bot.id, text: text.trim(), clientNonce });
  return "chat";
}
