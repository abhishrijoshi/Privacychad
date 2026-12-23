import { buildSkillMd } from "@rakazo/core";

/**
 * Docs pages the privacychad skill may fetch without asking. Upstream's skill pointed at
 * rakazo.com, which describes Rakazo (its plans, billing and downloads) and would hear from this
 * server whenever someone asked a how-to question; privacychad has no docs site of its own yet,
 * so the list is empty and the skill answers from the run's own facts. Fixed URLs only, so a
 * fetch can't carry anything out of a run.
 */
export const RAKAZO_DOCS_URLS: readonly string[] = [];

/**
 * Built-in Agent Skills (SKILL.md recipes) available to every user.
 * Only generic how-tos; no account-specific content.
 * Descriptions show in the / picker (truncated at 72) and inject every turn in the skills catalog.
 */
const SKILLS: Array<{ name: string; description: string; body: string }> = [
  {
    name: "Grill Me",
    description: "Interview me relentlessly about a plan or design until we align.",
    body: `Interview the user relentlessly about every aspect of their plan or design until you reach a shared understanding. Walk down each branch of the decision tree, resolving dependencies between decisions one by one. For each question, provide your recommended answer.

Ask one question at a time.

If a question can be answered by exploring the codebase or available context, explore it instead of asking.`,
  },
  {
    name: "privacychad",
    description: "How to use privacychad: chat apps, computers, billing, hosting",
    body: `Answer questions about privacychad itself briefly, from currentRun, find_tool and what you can see of this account. privacychad has no docs site to link; never send people to another product's docs or website. Never invent menus, buttons, or steps you haven't verified. Account-specific facts (credit balance, plan, usage) live in the app: point to the screen that shows them, and say so when you can't tell which screen.

Check currentRun and find_tool. Verify menus before suggesting them. Supported providers may be unconfigured. A working computer can lack dev sandboxes.`,
  },
];

export const BUILTIN_AGENT_SKILLS: Array<{
  name: string;
  description: string;
  content: string;
}> = SKILLS.map(({ name, description, body }) => ({
  name,
  description,
  content: buildSkillMd({ name, description, body }),
}));
