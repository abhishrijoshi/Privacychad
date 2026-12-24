import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useNow } from "@rakazo/chat-ui/hooks";
import type { HomeTask } from "@rakazo/core";
import { homeReviewId } from "@rakazo/core";
import { Skeleton } from "@rakazo/ui-web";
import { ChevronRight, Plus } from "lucide-react";
import type { ComponentProps } from "react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AllowAllStrip } from "../components/approvals/allow-all";
import { Notice } from "../components/Notice";
import { errorText } from "../lib/query/user-error";
import { HOME_PATHS, useHomeNav } from "./home-nav";
import { PhoneMenu } from "./menu";
import { NeedsYouCards, TaskLines } from "./today-list";
import { TodayNews } from "./today-news";
import { ReviewFrame, useReviewQueue } from "./today-review";
import { TodaySearch } from "./today-search";
import { TodaySignIn } from "./today-sign-in";
import { useHomeData } from "./use-home-data";
import { useWideWindow } from "./use-wide-window";

/** Often enough that the date turns over soon after midnight on a page left open. */
const DATE_REFRESH_MS = 60_000;

/** What needs the person, what is being worked on and what is done, with Review beside it. */
export function TodayPage() {
  const nav = useHomeNav();
  const data = useHomeData();
  const wide = useWideWindow();
  const [closed, setClosed] = useState(false);
  const queue = useReviewQueue(nav.reviewing ?? undefined, () => undefined);
  // An answered card stays in the list until the next read, and must not open again meanwhile.
  const next = data.tasks.needsYou.find((task) => !queue.answered.has(homeReviewId(task)));
  const shown = wide ? (queue.task ?? (closed ? undefined : next)) : undefined;

  function openReview(task: HomeTask) {
    setClosed(false);
    nav.openReview(task);
  }
  function finishReview(task: HomeTask) {
    nav.closeReview();
    queue.answer(task);
  }

  return (
    <div className="h-page flex h-full min-w-0">
      <main className="rk-scroll min-w-0 flex-1 overflow-y-auto">
        <div className="@container relative mx-auto w-full max-w-[760px] px-4 pt-3 pb-10 sm:px-8 md:pt-8">
          <TodayHeader data={data} />
          <AllowAllStrip home className="mb-3" />
          <TodayTasks data={data} reviewing={shown ?? null} onReview={openReview} />
        </div>
      </main>
      {shown ? (
        <ReviewColumn
          task={shown}
          between={queue.between}
          onClose={() => {
            setClosed(true);
            queue.close();
            nav.closeReview();
          }}
          onDone={() => finishReview(shown)}
        />
      ) : null}
    </div>
  );
}

function ReviewColumn(props: ComponentProps<typeof ReviewFrame>) {
  const { t } = useLingui();
  return (
    <aside
      aria-label={t`Review`}
      className="h-sheet w-[clamp(380px,34vw,500px)] shrink-0 border-s border-(--h-line)"
    >
      <ReviewFrame {...props} />
    </aside>
  );
}

type Data = ReturnType<typeof useHomeData>;

function TodayHeader({ data }: { data: Data }) {
  const { i18n } = useLingui();
  const now = useNow(DATE_REFRESH_MS);
  const date = i18n.date(new Date(now), { weekday: "long", day: "numeric", month: "long" });
  return (
    <header className="pb-4">
      <div className="pb-3 md:hidden">
        <PhoneMenu />
      </div>
      <div className="absolute end-4 top-3 sm:end-8 md:top-7">
        <TodaySearch bots={data.bots} />
      </div>
      <div className="px-1.5 md:pe-14">
        <Link
          to={HOME_PATHS.calendar}
          className="h-soft -ms-1 inline-flex min-h-8 items-center gap-1 rounded-lg px-1 text-body-lg font-medium hover:text-(--h-ink) pointer-coarse:min-h-11"
        >
          {date}
          <ChevronRight size={16} strokeWidth={2.3} aria-hidden="true" className="rtl:rotate-180" />
          <span className="sr-only">
            <Trans>Open the calendar</Trans>
          </span>
        </Link>
        <Headline data={data} />
      </div>
      <div className="px-1.5 pt-1">
        <TodaySignIn />
        <TodayNews />
      </div>
    </header>
  );
}

/** Everything on Today together, to tell an empty day from a quiet one. */
function taskCount({ tasks }: Data): number {
  return tasks.needsYou.length + tasks.working.length + tasks.waiting.length + tasks.done.length;
}

function Headline({ data }: { data: Data }) {
  const { t } = useLingui();
  const count = data.tasks.needsYou.length;
  const text =
    data.loading || data.error
      ? t`Today`
      : count > 0
        ? t`${plural(count, { one: "# thing needs you", other: "# things need you" })}`
        : taskCount(data) === 0
          ? t`What do you need done?`
          : t`Nothing needs you`;
  return (
    <div aria-live="polite" className="h-headline">
      <h1>{text}</h1>
    </div>
  );
}

function TodayTasks({
  data,
  reviewing,
  onReview,
}: {
  data: Data;
  reviewing: HomeTask | null;
  onReview: (task: HomeTask) => void;
}) {
  const { t } = useLingui();
  const nav = useHomeNav();
  const { tasks } = data;
  const bots = useMemo(() => new Map(data.bots.map((bot) => [bot.id, bot])), [data.bots]);
  if (data.loading)
    return (
      <div role="status" aria-label={t`Loading your tasks`} className="grid gap-3">
        <Skeleton className="h-36 rounded-[26px]" />
        <Skeleton className="h-16 rounded-[26px]" />
        <Skeleton className="h-16 rounded-[26px]" />
      </div>
    );
  if (data.error)
    return (
      <div className="grid justify-items-start gap-3">
        <Notice tone="error">{errorText(data.error, t`Could not load your tasks.`)}</Notice>
        <button
          type="button"
          onClick={() => void data.refresh()}
          className="h-button text-body-lg font-semibold"
        >
          <Trans>Try again</Trans>
        </button>
      </div>
    );
  if (taskCount(data) === 0)
    return (
      <button
        type="button"
        onClick={() => nav.openAddTask()}
        className="h-button h-button-strong min-h-[54px] text-body-lg font-semibold"
      >
        <Plus size={20} strokeWidth={2.4} aria-hidden="true" />
        <Trans>Add task</Trans>
      </button>
    );
  const started = tasks.working.length + tasks.waiting.length > 0;
  return (
    <div className="grid gap-6">
      {tasks.needsYou.length > 0 ? (
        <NeedsYouCards
          tasks={tasks.needsYou}
          bots={bots}
          reviewingKey={reviewing?.key ?? null}
          onReview={onReview}
        />
      ) : null}
      <div
        className={`grid gap-6 ${started && tasks.done.length > 0 ? "@xl:grid-cols-2 @xl:gap-3" : ""}`}
      >
        {started ? (
          <div className="grid content-start gap-6">
            <TaskLines heading={<Trans>Working on it</Trans>} tasks={tasks.working} bots={bots} />
            <TaskLines heading={<Trans>Not started yet</Trans>} tasks={tasks.waiting} bots={bots} />
          </div>
        ) : null}
        <TaskLines heading={<Trans>Done</Trans>} tasks={tasks.done} bots={bots} done />
      </div>
    </div>
  );
}
