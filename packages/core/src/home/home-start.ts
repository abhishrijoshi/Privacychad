import type { CreateTicketInput, Ticket, TicketPriority } from "@rakazo/contracts";
import { hasLab, TICKET_DESCRIPTION_MAX_LENGTH, TICKET_TITLE_MAX_LENGTH } from "@rakazo/contracts";
import { sliceWellFormed } from "../primitives/slice-well-formed.js";

/** What Add task offers. A task can also be `high`, set on the task board. */
export const HOME_PRIORITIES = ["low", "normal", "urgent"] as const satisfies TicketPriority[];
export type HomeStartPriority = (typeof HOME_PRIORITIES)[number];

/**
 * A task's title and details from the words someone typed or said: the first line, shortened at a
 * word when it is too long. The whole text goes along whenever the title does not hold all of it.
 */
export function taskFromText(text: string): { title: string; description?: string } {
  const full = text.trim();
  const [first = "", ...more] = full.split(/[\r\n]+/);
  const line = first.replace(/\s+/g, " ").trim();
  if (line.length <= TICKET_TITLE_MAX_LENGTH && more.length === 0) return { title: line };
  return {
    title: shorten(line),
    description: sliceWellFormed(full, TICKET_DESCRIPTION_MAX_LENGTH),
  };
}

function shorten(line: string): string {
  if (line.length <= TICKET_TITLE_MAX_LENGTH) return line;
  const cut = sliceWellFormed(line, TICKET_TITLE_MAX_LENGTH - 1);
  const space = cut.lastIndexOf(" ");
  // Text without spaces, or one very long word, is cut where it stands.
  return `${(space > cut.length / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export type HomeTaskStart = { text: string; botId: string; priority: HomeStartPriority };

/**
 * What a failed start leaves for the next try of the same words. An answer can get lost after the
 * server acted, so trying again first looks for what the last try may have made.
 */
export type HomeTaskAttempt = {
  /** Sent with the chat message, which the server accepts once. */
  readonly nonce: string;
  /** Tasks that were there before the first try. */
  seen?: ReadonlySet<string>;
  /** The server refused tasks, so the words went to the agent's chat. */
  inChat?: boolean;
};

export type HomeTaskPorts = {
  /** The features that are on for the account. */
  labs: () => Promise<readonly string[] | undefined>;
  /** Turns tasks on for the account and leaves its other features as they are. */
  turnOnTasks: () => Promise<unknown>;
  /** The board as last read; it only has to be read when it never was. */
  knownTasks: () => Promise<readonly Ticket[]>;
  /** The board as the server has it now. */
  readTasks: () => Promise<readonly Ticket[]>;
  create: (input: CreateTicketInput) => Promise<Ticket>;
  sendToChat: (input: { botId: string; text: string; clientNonce: string }) => Promise<unknown>;
};

/**
 * Starts one task: turns tasks on if they are off, then gives it to the agent the person picked,
 * which wakes the agent. A server without tasks, or one that refuses this one (an agent someone
 * else shared), gets the words in that agent's chat instead, so the work still starts. Resolves to
 * the new task, or null when it went to the chat.
 */
export async function startHomeTask(
  start: HomeTaskStart,
  attempt: HomeTaskAttempt,
  ports: HomeTaskPorts,
): Promise<Ticket | null> {
  if (!attempt.inChat) {
    try {
      return await asTask(start, attempt, ports);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      attempt.inChat = true;
    }
  }
  await ports.sendToChat({
    botId: start.botId,
    text: start.text.trim(),
    clientNonce: attempt.nonce,
  });
  return null;
}

async function asTask(start: HomeTaskStart, attempt: HomeTaskAttempt, ports: HomeTaskPorts) {
  const input: CreateTicketInput = {
    ...taskFromText(start.text),
    priority: start.priority,
    assigneeBotId: start.botId,
  };
  const create = async () => {
    if (!attempt.seen) {
      attempt.seen = new Set((await ports.knownTasks()).map((task) => task.id));
      return ports.create(input);
    }
    const { seen } = attempt;
    const made = (await ports.readTasks()).find(
      (task) =>
        !seen.has(task.id) &&
        task.title === input.title &&
        (task.description ?? undefined) === input.description &&
        task.assigneeBotId === input.assigneeBotId &&
        task.priority === input.priority,
    );
    return made ?? ports.create(input);
  };
  if (!hasLab(await ports.labs(), "board")) {
    await ports.turnOnTasks();
    return create();
  }
  try {
    return await create();
  } catch (error) {
    // What the app last read can be out of date: tasks may have been turned off elsewhere.
    if (!isRefusal(error)) throw error;
    await ports.turnOnTasks();
    return create();
  }
}

/** The server answered and did nothing, unlike a lost connection or a fault half way. */
function isRefusal(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && [400, 403, 404, 405, 501].includes(status);
}
