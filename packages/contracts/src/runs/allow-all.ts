import * as z from "zod";
import { Id } from "../ids.js";

/** How long "Allow all" lasts once pressed. The server's clock decides when it ends. */
export const ALLOW_ALL_HOURS = 8;

/**
 * One person's "Allow all" for one of their agents: until it ends, only that agent's payments,
 * deletes and server commands ask them.
 * Clients count down from `remainingMs`, never from the device's own clock.
 */
export const AllowAllStatusSchema = z.object({
  active: z.boolean(),
  /** When it ends, or null when it is off. For showing a time, not for deciding anything. */
  until: z.string().nullable(),
  /** Time left by the server's clock; 0 when it is off. */
  remainingMs: z.number().int().nonnegative(),
});
export type AllowAllStatus = z.infer<typeof AllowAllStatusSchema>;

/** An agent it runs for now. */
export const AllowAllAgentSchema = z.object({
  botId: Id,
  name: z.string(),
  remainingMs: AllowAllStatusSchema.shape.remainingMs,
});
export type AllowAllAgent = z.infer<typeof AllowAllAgentSchema>;
