/** What was typed in Add task and not started, per person, for as long as the page lives. */
const drafts = new Map<string, string>();

export const readAddTaskDraft = (userId: string | null) => drafts.get(userId ?? "") ?? "";

export function writeAddTaskDraft(userId: string | null, text: string): void {
  if (text.trim()) drafts.set(userId ?? "", text);
  else drafts.delete(userId ?? "");
}
