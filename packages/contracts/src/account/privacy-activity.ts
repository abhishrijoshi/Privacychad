import * as z from "zod";
import { Id } from "../ids.js";

/** Days a request's swaps are kept before they are deleted. */
export const PRIVACY_ACTIVITY_RETENTION_DAYS = 7;

/** One detail the privacy guard hid: its kind, the real value masked, and the fake sent instead. */
export const PrivacySwapSchema = z.object({
  kind: z.string().max(32),
  masked: z.string().max(64),
  fake: z.string().max(64),
});
export type PrivacySwap = z.infer<typeof PrivacySwapSchema>;

const PrivacyActivitySchema = z.object({
  id: Id,
  createdAt: z.string(),
  botName: z.string().nullable(),
  provider: z.string(),
  model: z.string(),
  host: z.string(),
  swaps: z.array(PrivacySwapSchema),
});
export type PrivacyActivity = z.infer<typeof PrivacyActivitySchema>;

export const PrivacyActivityListInputSchema = z.object({
  /** The id of the last request on the previous page; the next page starts just after it. */
  cursor: Id.optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export const PrivacyActivityPageSchema = z.object({
  items: z.array(PrivacyActivitySchema),
  nextCursor: Id.nullable(),
});
export type PrivacyActivityPage = z.infer<typeof PrivacyActivityPageSchema>;
