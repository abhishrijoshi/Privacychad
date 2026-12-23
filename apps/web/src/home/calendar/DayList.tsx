import { useLingui } from "@lingui/react/macro";
import type { Bot, CalendarEntry } from "@rakazo/contracts";
import type { HomeCalendarItem, HomeTask } from "@rakazo/core";
import { BotAvatar, SectionHeading } from "@rakazo/ui-web";
import { ArrowUp, CalendarDays, Check, Repeat, Video } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

/** The chosen day's things, under the words Today uses. */
export function DayList({
  items,
  bots,
  locale,
  onReview,
  onEntry,
}: {
  items: readonly HomeCalendarItem[];
  bots: ReadonlyMap<string, Bot>;
  locale: string;
  onReview: (task: HomeTask) => void;
  onEntry: (entry: CalendarEntry) => void;
}) {
  const { t } = useLingui();
  const sections = [
    { title: t`Needs you`, kinds: ["needs_you"] },
    { title: t`Working on it`, kinds: ["working"] },
    { title: t`Routines`, kinds: ["task"] },
    { title: t`Your calendar`, kinds: ["calendar"] },
    { title: t`Done`, kinds: ["done"] },
  ] satisfies { title: string; kinds: HomeCalendarItem["kind"][] }[];
  return sections.map(({ title, kinds }) => {
    const rows = items.filter((item) => kinds.some((kind) => kind === item.kind));
    return rows.length ? (
      <section key={title} aria-label={title} className="mt-6">
        <SectionHeading as="h4" className="mb-1 text-[0.9375rem] font-semibold text-inherit">
          {title}
        </SectionHeading>
        <ul>
          {rows.map((item) => (
            <li key={item.key}>
              <DayRow
                item={item}
                bot={item.botId ? bots.get(item.botId) : undefined}
                locale={locale}
                onReview={onReview}
                onEntry={onEntry}
              />
            </li>
          ))}
        </ul>
      </section>
    ) : null;
  });
}

function DayRow({
  item,
  bot,
  locale,
  onReview,
  onEntry,
}: {
  item: HomeCalendarItem;
  bot: Bot | undefined;
  locale: string;
  onReview: (task: HomeTask) => void;
  onEntry: (entry: CalendarEntry) => void;
}) {
  const { t } = useLingui();
  const { entry, task, time, kind } = item;
  const done = kind === "done";
  const name = bot?.name;
  const progress = task?.progress;
  const meeting = entry?.source === "meeting" || entry?.source === "meeting_booking";
  const title = item.title || name || t`Task`;
  // The section already says the state, so a row adds only what the section does not.
  const detail =
    kind === "calendar" || (done && entry)
      ? (entry?.notes ?? (meeting ? t`Meeting` : null))
      : progress
        ? t`${progress}% done`
        : (name ?? null);
  const hour =
    time && time.type !== "all_day"
      ? new Date(time.at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })
      : null;
  const when = !time
    ? null
    : hour === null
      ? t`All day`
      : time.type === "until"
        ? t`Until ${hour}`
        : hour;
  const Icon = done ? Check : meeting ? Video : kind === "task" ? Repeat : CalendarDays;
  const body = (
    <>
      <span
        aria-hidden="true"
        className={`grid w-9 shrink-0 place-items-center ${done ? "opacity-55" : ""}`}
      >
        {bot ? (
          <BotAvatar identity={bot.id} color={bot.color} avatarSet={bot.avatarSet} size={34} />
        ) : (
          <Icon className="h-soft size-6" strokeWidth={1.8} />
        )}
      </span>
      <span className="min-w-0 flex-1 text-start">
        <span dir="auto" className="line-clamp-2 font-medium break-words rtl:text-right">
          {title}
        </span>
        {detail ? (
          <span className={`block truncate text-[0.90625rem] ${done ? "" : "h-soft"}`}>
            {detail}
          </span>
        ) : null}
      </span>
      {task?.priority === "urgent" ? (
        <span className="flex shrink-0 items-center gap-1 text-[0.90625rem] font-medium">
          <ArrowUp aria-hidden="true" className="size-4" strokeWidth={2.4} />
          {t`Urgent`}
        </span>
      ) : null}
      {when ? (
        <span className={`shrink-0 text-[0.90625rem] tabular-nums ${done ? "" : "h-soft"}`}>
          {when}
        </span>
      ) : null}
    </>
  );
  if (kind === "needs_you" && task)
    return (
      <div className="h-cal-row">
        {body}
        <button
          type="button"
          aria-label={t`Review ${title}`}
          className="h-cal-button h-cal-strong"
          onClick={() => onReview(task)}
        >
          {t`Review`}
        </button>
      </div>
    );
  return (
    <RowTarget
      done={done}
      onPress={entry ? () => onEntry(entry) : undefined}
      to={
        task?.groupId
          ? `/app/g/${encodeURIComponent(task.groupId)}`
          : item.botId
            ? `/app/${encodeURIComponent(item.botId)}`
            : undefined
      }
    >
      {body}
    </RowTarget>
  );
}

function RowTarget({
  done,
  onPress,
  to,
  children,
}: {
  done: boolean;
  onPress: (() => void) | undefined;
  to: string | undefined;
  children: ReactNode;
}) {
  const row = `h-cal-row ${done ? "h-cal-done" : ""}`;
  if (onPress)
    return (
      <button type="button" className={`${row} h-cal-press`} onClick={onPress}>
        {children}
      </button>
    );
  return to ? (
    <Link to={to} className={`${row} h-cal-press`}>
      {children}
    </Link>
  ) : (
    <div className={row}>{children}</div>
  );
}
