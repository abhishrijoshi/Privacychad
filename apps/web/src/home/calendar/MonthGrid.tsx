import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import type { HomeCalendarItem } from "@rakazo/core";
import { firstDayOfWeek, homeMonthWeeks, localDateKey } from "@rakazo/core";
import {
  BotAvatar,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@rakazo/ui-web";
import { Check } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { dayForKey } from "./day-keys";

/** What fits in a day before the rest becomes a number. */
const CHIPS = 3;

/** One month. The whole day is the control; its chips only hint at the list beside it. */
export function MonthGrid({
  label,
  day,
  today,
  locale,
  items,
  bots,
  onPick,
}: {
  label: string;
  day: Date;
  today: Date;
  locale: string;
  items: ReadonlyMap<string, HomeCalendarItem[]>;
  bots: ReadonlyMap<string, Bot>;
  onPick: (day: Date) => void;
}) {
  const { t } = useLingui();
  const weekStartsOn = firstDayOfWeek(locale);
  const weeks = useMemo(() => homeMonthWeeks(day, weekStartsOn), [day, weekStartsOn]);
  // Every month has a week with all seven days in it.
  const names = weeks.find((week) => week.every(Boolean)) ?? [];
  const dayKey = localDateKey(day);
  const todayKey = localDateKey(today);
  const chosen = useRef<HTMLButtonElement>(null);
  const movedByKey = useRef(false);
  // Focus follows the day a key moved to, which may be in another month.
  useEffect(() => {
    if (movedByKey.current) chosen.current?.focus();
    movedByKey.current = false;
  }, [dayKey]);
  return (
    <Table role="grid" aria-label={label} className="h-cal-grid">
      <TableHeader>
        <TableRow className="h-cal-week h-soft">
          {names.map((date) =>
            date ? (
              <TableHead
                key={date.getDay()}
                scope="col"
                aria-label={date.toLocaleDateString(locale, { weekday: "long" })}
                className="h-cal-name"
              >
                {date.toLocaleDateString(locale, { weekday: "short" })}
              </TableHead>
            ) : null,
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {weeks.map((week, row) => (
          <TableRow key={week.find(Boolean)?.getDate()} className="h-cal-week h-cal-days">
            {week.map((date, column) => {
              if (!date) return <TableCell key={`${row}-${names[column]?.getDay()}`} />;
              const key = localDateKey(date);
              const held = items.get(key) ?? [];
              const count = held.length;
              const full = date.toLocaleDateString(locale, { dateStyle: "full" });
              const things = count
                ? plural(count, { one: "# thing", other: "# things" })
                : t`Nothing planned`;
              const shown = held.slice(0, count > CHIPS ? CHIPS - 1 : CHIPS);
              const more = count - shown.length;
              return (
                <TableCell key={key}>
                  <button
                    type="button"
                    ref={key === dayKey ? chosen : undefined}
                    tabIndex={key === dayKey ? 0 : -1}
                    aria-label={`${full}, ${things}`}
                    aria-pressed={key === dayKey}
                    aria-current={key === todayKey ? "date" : undefined}
                    data-past={key < todayKey || undefined}
                    className="h-cal-day"
                    onClick={() => onPick(date)}
                    onKeyDown={(event) => {
                      if (event.altKey || event.ctrlKey || event.metaKey) return;
                      const next = dayForKey(event.key, date, {
                        weekStartsOn,
                        rtl: getComputedStyle(event.currentTarget).direction === "rtl",
                        today,
                      });
                      if (!next) return;
                      event.preventDefault();
                      movedByKey.current = localDateKey(next) !== dayKey;
                      onPick(next);
                    }}
                  >
                    <span className="h-cal-number">
                      {date.toLocaleDateString(locale, { day: "numeric" })}
                    </span>
                    {count ? <span className="h-cal-dot" /> : null}
                    <span aria-hidden="true" className="h-cal-chips">
                      {shown.map((item) => {
                        const bot = item.botId ? bots.get(item.botId) : undefined;
                        return (
                          <span key={item.key} data-kind={item.kind} className="h-cal-chip">
                            {item.kind === "done" ? (
                              <Check className="size-3.5 shrink-0" strokeWidth={2.3} />
                            ) : bot ? (
                              <BotAvatar
                                identity={bot.id}
                                color={bot.color}
                                avatarSet={bot.avatarSet}
                                size={17}
                              />
                            ) : null}
                            <span dir="auto" className="truncate">
                              {item.title || bot?.name}
                            </span>
                          </span>
                        );
                      })}
                      {more > 0 ? (
                        <span className="h-cal-more h-soft">
                          <Trans>{more} more</Trans>
                        </span>
                      ) : null}
                    </span>
                  </button>
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
