import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { CalendarEntry } from "@rakazo/contracts";
import { homeStepMonth, localDateKey } from "@rakazo/core";
import { SectionHeading, Spinner } from "@rakazo/ui-web";
import { Check, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { errorText } from "../lib/query/user-error";
import { useWorkspaceApps } from "../lib/use-lab";
import { useRedrawAtMidnight } from "../pages/shell/chat/use-redraw-at-midnight";
import { CalendarEntryDetailDialog, CreateCalendarEntryDialog } from "../pages/space/Calendar";
import "./calendar/calendar.css";
import { DayList } from "./calendar/DayList";
import { MonthGrid } from "./calendar/MonthGrid";
import { useHomeCalendar } from "./calendar/use-home-calendar";
import { useHomeNav } from "./home-nav";
import { useHomeData } from "./use-home-data";

/** The app's language, written the way this browser's region writes it when they agree. */
function dateLocale(uiLocale: string): string {
  return navigator.language.split("-")[0] === uiLocale ? navigator.language : uiLocale;
}

/** The whole month, with the chosen day's list beside it. */
export function HomeCalendarPage() {
  const { t, i18n } = useLingui();
  const locale = dateLocale(i18n.locale);
  const nav = useHomeNav();
  const data = useHomeData();
  const collectionsEnabled = useWorkspaceApps().some((app) => app.id === "collections");
  const today = useRedrawAtMidnight();
  // Null follows today, so a page left open overnight moves on with it.
  const [picked, setPicked] = useState<Date | null>(null);
  const day = picked ?? today;
  const todayKey = localDateKey(today);
  const isToday = localDateKey(day) === todayKey;
  const calendar = useHomeCalendar({ data, day, today });
  const items = calendar.items.get(localDateKey(day)) ?? [];
  const bots = useMemo(() => new Map(data.bots.map((bot) => [bot.id, bot])), [data.bots]);
  const [creating, setCreating] = useState(false);
  const [opened, setOpened] = useState<CalendarEntry | null>(null);
  const pick = (date: Date) => setPicked(localDateKey(date) === todayKey ? null : date);

  const month = day.toLocaleDateString(locale, {
    month: "long",
    ...(day.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
  return (
    <main className="h-page h-cal">
      <div className="h-cal-frame">
        <div className="h-cal-month">
          <div className="flex flex-wrap items-center gap-2.5">
            <SectionHeading
              as="h2"
              aria-live="polite"
              className="text-inherit me-auto text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-semibold tracking-tight"
            >
              {month}
            </SectionHeading>
            {isToday ? null : (
              <button type="button" className="h-cal-button" onClick={() => setPicked(null)}>
                {t`Today`}
              </button>
            )}
            <button
              type="button"
              aria-label={t`Previous month`}
              className="h-cal-button h-cal-round"
              onClick={() => pick(homeStepMonth(day, -1, today))}
            >
              <ChevronLeft aria-hidden="true" className="size-5 rtl:rotate-180" />
            </button>
            <button
              type="button"
              aria-label={t`Next month`}
              className="h-cal-button h-cal-round"
              onClick={() => pick(homeStepMonth(day, 1, today))}
            >
              <ChevronRight aria-hidden="true" className="size-5 rtl:rotate-180" />
            </button>
          </div>
          <div aria-hidden="true" className="h-cal-legend h-soft">
            <span>
              <i className="bg-[color-mix(in_srgb,var(--h-warn)_42%,var(--h-warn-fill))]" />
              {t`Needs you`}
            </span>
            <span>
              <i className="bg-[color-mix(in_srgb,var(--h-pick)_45%,var(--h-quiet))]" />
              {t`Task`}
            </span>
            <span>
              <i className="shadow-[inset_0_0_0_1.5px_var(--h-soft)]" />
              {t`Your calendar`}
            </span>
            <span>
              <Check className="size-4" strokeWidth={2.3} />
              {t`Done`}
            </span>
          </div>
          <MonthGrid
            label={month}
            day={day}
            today={today}
            locale={locale}
            items={calendar.items}
            bots={bots}
            onPick={pick}
          />
        </div>
        <aside className="h-sheet h-cal-side" aria-busy={calendar.loading}>
          <div aria-live="polite">
            <p className="h-soft text-base font-medium">
              {isToday
                ? t`Today`
                : items.length
                  ? plural(items.length, { one: "# thing that day", other: "# things that day" })
                  : day.toLocaleDateString(locale, { year: "numeric" })}
            </p>
            <SectionHeading className="text-inherit text-[1.625rem] leading-tight font-semibold tracking-tight">
              {day.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}
            </SectionHeading>
          </div>
          <DayList
            items={items}
            bots={bots}
            locale={locale}
            onReview={nav.openReview}
            onEntry={setOpened}
          />
          {calendar.loading ? (
            <div className="py-6">
              <Spinner />
            </div>
          ) : calendar.error ? (
            <div role="alert" className="mt-6 flex flex-col items-start gap-3">
              <p className="h-soft">{errorText(calendar.error, t`Could not load calendar.`)}</p>
              <button type="button" className="h-cal-button" onClick={calendar.refetch}>
                {t`Try again`}
              </button>
            </div>
          ) : items.length ? null : (
            <p className="h-soft mt-6">{t`Nothing planned`}</p>
          )}
          {calendar.turnOn ? (
            <button
              type="button"
              className="h-cal-button mt-6 w-full"
              disabled={calendar.turnOn.pending}
              onClick={calendar.turnOn.run}
            >
              {t`Turn on calendar`}
            </button>
          ) : calendar.on ? (
            <button
              type="button"
              className="h-cal-button mt-6 w-full"
              onClick={() => setCreating(true)}
            >
              <Plus aria-hidden="true" className="size-5" />
              {t`Add to calendar`}
            </button>
          ) : null}
        </aside>
      </div>
      <CreateCalendarEntryDialog
        open={creating}
        onOpenChange={setCreating}
        onSaved={calendar.refetch}
      />
      {opened ? (
        <CalendarEntryDetailDialog
          entry={opened}
          collectionsEnabled={collectionsEnabled}
          onClose={() => setOpened(null)}
          onChanged={() => {
            setOpened(null);
            calendar.refetch();
          }}
        />
      ) : null}
    </main>
  );
}
