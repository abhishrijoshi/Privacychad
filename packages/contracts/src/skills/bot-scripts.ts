import * as z from "zod";
import { Id } from "../ids.js";

/** A script a bot saved for a task it repeats; see BotScript in the database schema. */
export const BotScriptSchema = z.object({
  id: Id,
  botId: Id,
  name: z.string(),
  description: z.string(),
  language: z.enum(["bash", "python"]),
  inputs: z.array(z.object({ name: z.string(), description: z.string() })),
  /** routine: saved for a scheduled task; repeated: the same kind of request 3+ times a week. */
  reason: z.enum(["routine", "repeated"]),
  enabled: z.boolean(),
  runs: z.number().int(),
  failures: z.number().int(),
  lastRunAt: z.string().nullable(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
});
export type BotScript = z.infer<typeof BotScriptSchema>;
