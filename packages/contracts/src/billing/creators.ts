import * as z from "zod";
import { Id } from "../ids.js";

/** An amount owed from here up is worth sending, in minor units of `PLAN_CURRENCY`. */
export const CREATOR_PAYOUT_MIN_MINOR = 50_000;

/** What an admin sets for one creator. */
export const CreatorInputSchema = z.object({
  /** Absent for a new creator. */
  id: Id.optional(),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{3,64}$/, "Use 3 to 64 letters, digits, _ or -"),
  name: z.string().trim().min(1).max(100),
  /** The creator's share of each payment, in percent. */
  percent: z.number().min(0.01).max(100),
  /** How long each customer earns for, from their first payment. */
  months: z.number().int().min(1).max(120),
  /** How to pay them, such as a UPI ID. */
  payoutNote: z.string().trim().max(200),
  /** An inactive code takes no new customers; earlier ones keep earning. */
  active: z.boolean(),
});
export type CreatorInput = z.infer<typeof CreatorInputSchema>;

const Minor = z.number().int();
export const CreatorSchema = CreatorInputSchema.required({ id: true }).extend({
  url: z.string(),
  customers: z.number().int(),
  paying: z.number().int(),
  /** Minor units of `PLAN_CURRENCY`. Owed can be negative after a refund of a paid-out share. */
  earnedMinor: Minor,
  paidMinor: Minor,
  owedMinor: Minor,
  payouts: z.array(z.object({ id: Id, amountMinor: Minor, createdAt: z.string() })),
});
export type Creator = z.infer<typeof CreatorSchema>;
