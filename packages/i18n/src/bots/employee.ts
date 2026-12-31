import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import type { BotEmployment, EmployeePlanItem } from "@rakazo/contracts";

export function employeeModeLabel(): string {
  return t`Employee mode`;
}

export function employeeModeNote(): string {
  return t`Give this agent a goal and it works on it by itself.`;
}

export function employeeGoalLabel(): string {
  return t`Goal`;
}

export function employeeGoalExample(): string {
  return t`Find new customers for my shop and keep a list of who replied`;
}

export function employeeNonstopLabel(): string {
  return t`Work nonstop`;
}

export function employeeNonstopNote(): string {
  return t`Day and night with 5 minutes of rest, which uses much more AI. When off, it rests an hour between sessions and doesn't start any from 11 PM to 7 AM.`;
}

export function employeeWarningTitle(): string {
  return t`Let this agent work on its own?`;
}

export function employeeStillAsks(): string {
  return t`Payments, deletes and commands on your server still ask you first. You can pause it or turn it off at any time.`;
}

export function employeeAcceptLabel(): string {
  return t`I understand the risks`;
}

/** What the person accepts each time they turn it on; the last two only where they apply. */
export function employeeRisks(on: {
  serverAccess: boolean;
  neverAsk: boolean;
}): Array<{ id: string; title: string; text: string }> {
  return [
    {
      id: "acts",
      title: t`It acts without asking.`,
      text: t`It can message, email and post to people as you. Sent messages can't be taken back.`,
    },
    {
      id: "tricked",
      title: t`It can be tricked.`,
      text: t`A web page, email or file could mislead it into sharing private information or doing something harmful. The app checks for this, but can't catch everything.`,
    },
    {
      id: "reach",
      title: t`It can use what you've connected.`,
      text: t`That includes its apps, saved logins, files and memory. Disconnect anything it doesn't need first.`,
    },
    {
      id: "cost",
      title: t`It costs money.`,
      text: t`It works all day on your AI model, and at night too when set to nonstop. Set a spending limit with your AI provider.`,
    },
    {
      id: "changes",
      title: t`It changes itself.`,
      text: t`Every 6 hours it can rewrite its instructions and skills, and change your routines. Your routines come back when you turn it off.`,
    },
    {
      id: "mistakes",
      title: t`It makes mistakes.`,
      text: t`You are responsible for what it does. Check its work often.`,
    },
    ...(on.serverAccess
      ? [
          {
            id: "server",
            title: t`It can use your server.`,
            text: t`"Use my server" is on. Instructions it rewrites also guide the commands it runs there for you.`,
          },
        ]
      : []),
    ...(on.neverAsk
      ? [
          {
            id: "never",
            title: t`Approvals are set to Never ask.`,
            text: t`Outside Employee mode, this agent acts in your chats and routines without asking too.`,
          },
        ]
      : []),
  ];
}

export function employeeStatus({ state, nextSessionAt, sessions }: BotEmployment): string {
  if (state === "paused") return t`Paused`;
  if (state === "failed") return t`Paused because its sessions kept failing`;
  const today = t`Sessions in the last 24 hours: ${sessions}`;
  if (state === "working") return `${t`Working now`}. ${today}`;
  if (!nextSessionAt) return `${t`Resting`}. ${today}`;
  const time = new Date(nextSessionAt).toLocaleTimeString(i18n.locale || undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return `${t`Next session at ${time}`}. ${today}`;
}

export function employeeSaveFailed(): string {
  return t`Could not change Employee mode. Try again.`;
}

/** Marks an agent in the chat list while Employee mode is on. */
export function employeeBadge(): string {
  return t`Employee`;
}

export function employeePlanLabel(): string {
  return t`Work plan`;
}

export function employeeActivityLabel(): string {
  return t`What it did`;
}

export function employeeMakingPlan(): string {
  return t`It is making a plan. You'll get it in the chat.`;
}

export function employeeShowAll(count: number): string {
  return t`Show all (${count})`;
}

const clock = (at: string) =>
  new Date(at).toLocaleString(i18n.locale || undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export const employeeActivityTime = clock;

/** Where a piece of the plan stands, with what came of it. */
export function employeePlanDetail({ state, until, target, result }: EmployeePlanItem): string {
  const time = until ? clock(until) : "";
  const standing =
    state === "done"
      ? t`Done`
      : state === "dropped"
        ? t`Dropped`
        : state === "waiting"
          ? until
            ? t`Waiting until ${time}`
            : t`Waiting for you`
          : null;
  return [standing, result || (target ? t`Target: ${target}` : null)].filter(Boolean).join(". ");
}

const ORDER = { open: 0, waiting: 1, done: 2, dropped: 3 };

/** What it works on first, then what waits, then what is finished. */
export function employeePlanInOrder(plan: readonly EmployeePlanItem[]): EmployeePlanItem[] {
  return [...plan].sort((a, b) => ORDER[a.state] - ORDER[b.state]);
}
