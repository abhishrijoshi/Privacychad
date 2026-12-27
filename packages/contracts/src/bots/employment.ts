import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";
import { botId } from "../rpc/inputs.js";

export const EMPLOYEE_GOAL_MAX_LENGTH = 4_000;
/** Messages and posts an employee sends in 24 hours before it asks again. */
export const EMPLOYEE_MESSAGES_PER_DAY = 25;

const goal = z.string().trim().min(1).max(EMPLOYEE_GOAL_MAX_LENGTH);

/** Employee mode on one agent: a goal it works on by itself until its owner stops it. */
const BotEmploymentSchema = z.object({
  goal: z.string(),
  /** `failed` is paused by the app, after its sessions kept failing. */
  state: z.enum(["working", "resting", "paused", "failed"]),
  /** Work sessions started in the last 24 hours. */
  sessions: z.number().int().nonnegative(),
  nextSessionAt: z.string().nullable(),
  /** What its latest session said it did. */
  lastNote: z.string().nullable(),
});
export type BotEmployment = z.infer<typeof BotEmploymentSchema>;

export const employmentContract = {
  get: oc.input(botId).output(BotEmploymentSchema.nullable()),
  /** Refused unless its person accepted the warning just now. */
  start: oc
    .input(z.object({ botId: Id, goal, acceptedRisks: z.literal(true) }))
    .output(BotEmploymentSchema),
  setGoal: oc.input(z.object({ botId: Id, goal })).output(BotEmploymentSchema),
  setPaused: oc.input(z.object({ botId: Id, paused: z.boolean() })).output(BotEmploymentSchema),
  stop: oc.input(botId).output(z.object({ ok: z.literal(true) })),
};
