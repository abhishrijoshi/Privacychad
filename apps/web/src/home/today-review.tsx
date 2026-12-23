import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { HomeTask } from "@rakazo/core";
import { homeReviewId, nextHomeReview } from "@rakazo/core";
import { Dialog, DialogContent, DialogTitle } from "@rakazo/ui-web";
import { X } from "lucide-react";
import { useState } from "react";
import { ReviewPanel } from "./ReviewPanel";
import { useHomeData } from "./use-home-data";

/** Long enough to read that there is nothing more, and for a last question to still arrive. */
const OVER_MS = 4_000;

/** Stays in place from one question to the next, and closes when nothing else can come. */
export function useReviewQueue(opened: HomeTask | undefined, onClose: () => void) {
  const { tasks, refresh } = useHomeData();
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [last, setLast] = useState<HomeTask | null>(null);
  const next = last ? nextHomeReview(tasks, last, answered) : null;
  const between = next === "working" || next === "over" ? next : null;
  // What the person opened themselves always comes first.
  const task = opened && !answered.has(homeReviewId(opened)) ? opened : null;
  useTimeout(
    () => {
      setLast(null);
      onClose();
    },
    !task && between === "over" ? OVER_MS : null,
  );
  return {
    answered,
    task: task ?? (next && typeof next === "object" ? next : last),
    between: task ? null : between,
    answer: (done: HomeTask) => {
      setAnswered((current) => new Set(current).add(homeReviewId(done)));
      setLast(done);
      void refresh();
    },
    close: () => {
      setLast(null);
      onClose();
    },
  };
}

/** Where this review stands among everything waiting, a way to close it, and the review itself. */
export function ReviewFrame({
  task,
  between = null,
  onClose,
  onDone,
}: {
  task: HomeTask;
  /** The task is answered, and its agent may still ask again. */
  between?: "working" | "over" | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useLingui();
  const { needsYou } = useHomeData().tasks;
  const position = needsYou.findIndex((waiting) => waiting.key === task.key) + 1;
  const total = needsYou.length;
  // The newest copy, so an answer given elsewhere shows here too.
  const current = needsYou[position - 1] ?? task;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-5 pb-1 sm:px-8 sm:pt-6">
        {position > 0 && total > 1 && !between ? (
          <span className="h-quiet rounded-full px-3 py-1 text-body-lg font-medium tabular-nums">
            <Trans>
              {position} of {total}
            </Trans>
          </span>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t`Close review`}
          className="h-button size-11 rounded-full p-0"
        >
          <X size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <div className="rk-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-2 pb-5 sm:px-8 sm:pb-6">
        {between ? (
          <BetweenReviews task={task} over={between === "over"} />
        ) : (
          <ReviewPanel key={homeReviewId(current)} task={current} onDone={onDone} />
        )}
      </div>
    </div>
  );
}

function BetweenReviews({ task, over }: { task: HomeTask; over: boolean }) {
  const { t } = useLingui();
  const name = task.botName ?? t`Your agent`;
  return (
    <div role="status" className="grid flex-1 place-content-center gap-2 py-16 text-center">
      <p className="text-heading3 font-semibold">
        {over ? t`Nothing else needs you right now.` : t`${name} is working on it`}
      </p>
      {over ? null : (
        <p className="h-soft text-body-lg">{t`If it needs anything else, it asks right here.`}</p>
      )}
    </div>
  );
}

/** Review anywhere but beside Today's list: over the page, and full height on phones. */
export function ReviewDialog({ task, onClose }: { task: HomeTask; onClose: () => void }) {
  const queue = useReviewQueue(task, onClose);
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="hp-scrim supports-backdrop-filter:backdrop-blur-none"
        className="h-sheet flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden rounded-[30px] p-0 text-(--h-ink) sm:h-[720px] sm:max-w-[520px]"
      >
        <DialogTitle className="sr-only">
          <Trans>Review</Trans>
        </DialogTitle>
        <ReviewFrame
          task={queue.task ?? task}
          between={queue.between}
          onClose={onClose}
          onDone={() => queue.answer(queue.task ?? task)}
        />
      </DialogContent>
    </Dialog>
  );
}
