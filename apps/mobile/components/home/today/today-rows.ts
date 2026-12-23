import type { HomeTask, HomeTasks } from "@rakazo/core";

/** Finished tasks shown before "Show all". */
export const DONE_SHOWN = 3;

export type TodaySection = "working" | "waiting" | "done";

export type TodayRow =
  /** The first thing that needs the person, on the filled card. */
  | { kind: "hero"; key: string; task: HomeTask }
  | { kind: "ask"; key: string; task: HomeTask }
  | { kind: "section"; key: string; section: TodaySection }
  | { kind: "task"; key: string; task: HomeTask }
  | { kind: "show_all"; key: string };

/** Today's list from top to bottom. Empty when there is no task at all. */
export function todayRows(tasks: HomeTasks, allDone: boolean): TodayRow[] {
  const rows: TodayRow[] = tasks.needsYou.map((task, index) => ({
    kind: index === 0 ? "hero" : "ask",
    key: task.key,
    task,
  }));
  const section = (name: TodaySection, listed: readonly HomeTask[]) => {
    if (!listed.length) return;
    rows.push({ kind: "section", key: `section:${name}`, section: name });
    for (const task of listed) rows.push({ kind: "task", key: task.key, task });
  };
  // Tasks no agent has started share the working list, but never call it working on their own.
  section(tasks.working.length ? "working" : "waiting", [...tasks.working, ...tasks.waiting]);
  section("done", allDone ? tasks.done : tasks.done.slice(0, DONE_SHOWN));
  if (!allDone && tasks.done.length > DONE_SHOWN) rows.push({ kind: "show_all", key: "show_all" });
  return rows;
}
