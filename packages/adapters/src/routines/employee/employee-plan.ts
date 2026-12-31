import type { EmployeePlanItem } from "@rakazo/contracts";
import { EmployeePlanItemSchema } from "@rakazo/contracts";
import { z } from "zod";
import type { employeePlanArgs } from "./employee.tool-definition.js";
import { EMPLOYEE_REST_MINUTES } from "./employee.tool-definition.js";

const MINUTE_MS = 60_000;
/** Finished pieces beyond this are dropped, oldest first; open ones never are. */
const MAX_ITEMS = 60;
/** Sessions in a row without progress before its rests grow by themselves. */
const STALLED_AFTER = 3;

const planSchema = z
  .object({ runId: z.string(), at: z.string(), items: z.array(EmployeePlanItemSchema) })
  .nullable()
  .catch(null);
type EmployeePlan = NonNullable<z.infer<typeof planSchema>>;

export function employeePlan(stored: unknown): EmployeePlan | null {
  return planSchema.parse(stored ?? null);
}

/** Work it can do now: open, or waiting for a time that has come. */
export function openWork(plan: EmployeePlan | null, now: Date): EmployeePlanItem[] {
  return (plan?.items ?? []).filter(
    ({ state, until }) =>
      state === "open" || (state === "waiting" && until !== undefined && new Date(until) <= now),
  );
}

/** The plan with these changes: an item with a known id is changed, any other is added. */
export function changedPlan(
  plan: EmployeePlan | null,
  changes: z.infer<typeof employeePlanArgs>["items"],
  run: { id: string; now: Date },
): { plan: EmployeePlan } | { error: string } {
  const items = new Map((plan?.items ?? []).map((item) => [item.id, item]));
  let last = Math.max(0, ...[...items.keys()].map((id) => Number(id) || 0));
  for (const { id, waitMinutes, needsOwner, ...change } of changes) {
    const known = id === undefined ? undefined : items.get(id);
    if (id !== undefined && !known) return { error: `The plan has no piece ${id}.` };
    const title = change.title ?? known?.title;
    if (!title) return { error: "A new piece needs a title." };
    const state = change.state ?? known?.state ?? "open";
    if (change.state === "waiting" && waitMinutes === undefined && !needsOwner)
      return {
        error: `"${title}" waits for what? Give waitMinutes, or needsOwner with what the owner must do in result. If only this session cannot do it, leave it open.`,
      };
    const until =
      state !== "waiting"
        ? undefined
        : waitMinutes === undefined
          ? change.state
            ? undefined
            : known?.until
          : new Date(run.now.getTime() + waitMinutes * MINUTE_MS).toISOString();
    const key = known?.id ?? String(++last);
    items.set(key, { ...known, ...change, id: key, title, state, until });
  }
  const all = [...items.values()];
  let extra = all.length - MAX_ITEMS;
  const kept = all.filter(
    ({ state }) => !(extra > 0 && (state === "done" || state === "dropped") && extra--),
  );
  if (kept.length > MAX_ITEMS)
    return { error: `Keep at most ${MAX_ITEMS} pieces. Finish or drop some first.` };
  return {
    plan: { runId: plan?.runId ?? run.id, at: plan?.at ?? run.now.toISOString(), items: kept },
  };
}

/** At the nonstop pace. Longer than the shortest rest only when nothing in the plan can be done now, or it is stuck. */
export function employeeRestMinutes(input: {
  stalled: number;
  asked: number | undefined;
  /** A suspicious page kept this session from some of its work. */
  blocked: boolean;
  plan: EmployeePlan | null;
  now: Date;
}): number {
  const { min, max } = EMPLOYEE_REST_MINUTES;
  const { stalled, asked, blocked, plan, now } = input;
  const slowed = stalled >= STALLED_AFTER ? 15 * 2 ** Math.min(stalled - STALLED_AFTER, 8) : min;
  const waiting = (plan?.items ?? []).filter(({ state }) => state === "waiting");
  const idle = !blocked && waiting.length > 0 && openWork(plan, now).length === 0;
  const due = waiting.flatMap(({ until }) =>
    until ? [Math.ceil((new Date(until).getTime() - now.getTime()) / MINUTE_MS)] : [],
  );
  const rest = idle ? Math.min(asked ?? max, ...due) : min;
  return Math.min(max, Math.max(min, slowed, rest));
}
