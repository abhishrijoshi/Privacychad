import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";
import { botId } from "../rpc/inputs.js";

export const EMPLOYEE_GOAL_MAX_LENGTH = 4_000;
/** Messages and posts an employee sends in 24 hours before it asks again. */
export const EMPLOYEE_MESSAGES_PER_DAY = 25;

/** One piece of work toward the goal, as the agent keeps it in its plan. */
export const EmployeePlanItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** What counts as reached, as a number where there is one. */
  target: z.string().optional(),
  state: z.enum(["open", "waiting", "done", "dropped"]),
  /** For `waiting`: when to look again. Without it, it waits for the owner. */
  until: z.string().optional(),
  result: z.string().optional(),
  link: z.string().optional(),
});
export type EmployeePlanItem = z.infer<typeof EmployeePlanItemSchema>;

const goal = z.string().trim().min(1).max(EMPLOYEE_GOAL_MAX_LENGTH);

/** Employee mode on one agent: a goal it works on by itself until its owner stops it. */
const BotEmploymentSchema = z.object({
  goal: z.string(),
  /** Day and night with short rests, instead of an hour of rest and quiet nights. */
  nonstop: z.boolean().default(false),
  /** `failed` is paused by the app, after its sessions kept failing. */
  state: z.enum(["working", "resting", "paused", "failed"]),
  /** Work sessions started in the last 24 hours. */
  sessions: z.number().int().nonnegative(),
  nextSessionAt: z.string().nullable(),
  /** What its latest session said it did. */
  lastNote: z.string().nullable(),
  /** Its plan, in its own order. Empty until the first session has written it. */
  plan: z.array(EmployeePlanItemSchema).default([]),
  /** What its latest sessions did, newest first. */
  activity: z.array(z.object({ at: z.string(), done: z.string() })).default([]),
});
export type BotEmployment = z.infer<typeof BotEmploymentSchema>;

export const employmentContract = {
  get: oc.input(botId).output(BotEmploymentSchema.nullable()),
  /** Refused unless its person accepted the warning just now. */
  start: oc
    .input(
      z.object({
        botId: Id,
        goal,
        nonstop: z.boolean().optional(),
        acceptedRisks: z.literal(true),
      }),
    )
    .output(BotEmploymentSchema),
  setGoal: oc.input(z.object({ botId: Id, goal })).output(BotEmploymentSchema),
  setNonstop: oc.input(z.object({ botId: Id, nonstop: z.boolean() })).output(BotEmploymentSchema),
  setPaused: oc.input(z.object({ botId: Id, paused: z.boolean() })).output(BotEmploymentSchema),
  stop: oc.input(botId).output(z.object({ ok: z.literal(true) })),
};
