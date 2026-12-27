import type { ConnectorTool } from "@rakazo/adapter-kit";
import { z } from "zod";

export const EMPLOYEE_REPORT_TOOL = "employee_report";
export const EMPLOYEE_PLAN_TOOL = "employee_plan";
/** Minutes between two sessions: at least, and at most. */
export const EMPLOYEE_REST_MINUTES = { min: 5, max: 60 };
const MAX_WAIT_MINUTES = 30 * 24 * 60;

export const employeeReportArgs = z.object({
  progress: z
    .boolean()
    .describe(
      "Whether this session finished something that moves the goal forward. Checking for replies is not progress.",
    ),
  done: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .describe(
      "One plain line for the owner: what this session finished, with numbers and names. No plans, no excuses.",
    ),
  note: z
    .string()
    .trim()
    .min(1)
    .max(1_000)
    .describe("For your next session: what you learned and where to go on."),
  restMinutes: z
    .number()
    .int()
    .min(EMPLOYEE_REST_MINUTES.min)
    .max(EMPLOYEE_REST_MINUTES.max)
    .optional()
    .describe("Counts only when every piece of the plan is waiting."),
  important: z
    .boolean()
    .optional()
    .describe(
      "Your final reply goes to the owner now: a real result, a problem, or a decision only they can make. Routine progress is not.",
    ),
});

export const employeeReportTool: ConnectorTool = {
  name: EMPLOYEE_REPORT_TOOL,
  description:
    "End this work session: say what it finished and what comes next. Call it once, just before your final reply, and only after doing the work. Never put secrets in it.",
  inputSchema: z.toJSONSchema(employeeReportArgs, { io: "input" }),
};

export const employeePlanArgs = z.object({
  items: z
    .array(
      z.object({
        id: z.string().optional().describe("The piece to change. Leave out to add a new one."),
        title: z.string().trim().min(1).max(160).optional().describe("The work, in plain words."),
        target: z
          .string()
          .trim()
          .max(160)
          .optional()
          .describe("What counts as reached, as a number where you can: 15 listings live."),
        state: z
          .enum(["open", "waiting", "done", "dropped"])
          .optional()
          .describe(
            "waiting: nothing can be done on it until a time, or until the owner does something. Work that only this session cannot do stays open: the next one starts in minutes. dropped: it does not work.",
          ),
        waitMinutes: z
          .number()
          .int()
          .min(1)
          .max(MAX_WAIT_MINUTES)
          .optional()
          .describe("With waiting: when to look again."),
        needsOwner: z
          .boolean()
          .optional()
          .describe(
            "With waiting, in place of waitMinutes: only the owner can unblock it, such as paying or signing in. Say in result what they must do.",
          ),
        result: z
          .string()
          .trim()
          .max(300)
          .optional()
          .describe("What came of it so far, in numbers."),
        link: z
          .url({ protocol: /^https?$/ })
          .max(500)
          .optional()
          .describe("Where the owner can see it."),
      }),
    )
    .max(20)
    .describe("Pieces to add or change. Empty to only read the plan."),
});

export const employeePlanTool: ConnectorTool = {
  name: EMPLOYEE_PLAN_TOOL,
  description:
    "Read and keep your plan toward the goal; the owner sees it. Answers with the whole plan. Update a piece as soon as something changed on it. Never put secrets in it.",
  inputSchema: z.toJSONSchema(employeePlanArgs, { io: "input" }),
};
