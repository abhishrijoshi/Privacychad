import type { ConnectorTool } from "@rakazo/adapter-kit";
import { z } from "zod";

export const EMPLOYEE_REPORT_TOOL = "employee_report";
/** Minutes between two sessions: at least, and at most. */
export const EMPLOYEE_REST_MINUTES = { min: 5, max: 180 };

export const employeeReportArgs = z.object({
  progress: z.boolean().describe("Whether this session moved the goal forward."),
  note: z
    .string()
    .trim()
    .min(1)
    .max(600)
    .describe("For your next session: what you did, what you learned and what to do next."),
  restMinutes: z
    .number()
    .int()
    .min(EMPLOYEE_REST_MINUTES.min)
    .max(EMPLOYEE_REST_MINUTES.max)
    .optional()
    .describe("Rest longer when nothing useful can be done until later."),
  important: z
    .boolean()
    .optional()
    .describe("The owner should read your final reply now, not in the morning summary."),
});

export const employeeReportTool: ConnectorTool = {
  name: EMPLOYEE_REPORT_TOOL,
  description:
    "End this work session: say what it did and how long to rest. Call it once, just before your final reply. Never put secrets in the note.",
  inputSchema: z.toJSONSchema(employeeReportArgs, { io: "input" }),
};
