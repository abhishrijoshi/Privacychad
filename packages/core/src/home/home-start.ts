import type { TicketPriority } from "@rakazo/contracts";
import { TICKET_TITLE_MAX_LENGTH } from "@rakazo/contracts";
import { sliceWellFormed } from "../primitives/slice-well-formed.js";

/** What Add task offers, in its order. It starts on `normal`. */
export const HOME_PRIORITIES = [
  "low",
  "normal",
  "urgent",
] as const satisfies readonly TicketPriority[];

/** One box of words as a task: short text is its title, anything longer is kept whole below it. */
export function taskFromText(text: string): { title: string; description?: string } {
  const whole = text.trim();
  const [first = ""] = whole.split("\n");
  const line = first.replace(/\s+/g, " ").trim();
  if (whole === first.trim() && line.length <= TICKET_TITLE_MAX_LENGTH) return { title: line };
  if (line.length <= TICKET_TITLE_MAX_LENGTH) return { title: line, description: whole };
  const cut = sliceWellFormed(line, TICKET_TITLE_MAX_LENGTH - 1);
  const word = cut.lastIndexOf(" ");
  const kept = word > TICKET_TITLE_MAX_LENGTH / 2 ? cut.slice(0, word) : cut;
  return { title: `${kept}…`, description: whole };
}
