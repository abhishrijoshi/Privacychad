import { Trans, useLingui } from "@lingui/react/macro";
import type { HomeTask } from "@rakazo/core";
import { Dialog, DialogContent, DialogTitle } from "@rakazo/ui-web";
import { X } from "lucide-react";
import { ReviewPanel } from "./ReviewPanel";
import { useHomeData } from "./use-home-data";

/** One card can ask twice, so a task answered once is a new review when it asks again. */
export const reviewKey = (task: HomeTask) => `${task.key}:${task.waitingMessageId ?? ""}`;

/** Where this review stands among everything waiting, a way to close it, and the review itself. */
export function ReviewFrame({
  task,
  onClose,
  onDone,
}: {
  task: HomeTask;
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
        {position > 0 && total > 1 ? (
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
        <ReviewPanel key={reviewKey(current)} task={current} onDone={onDone} />
      </div>
    </div>
  );
}

/** Review anywhere but beside Today's list: over the page, and full height on phones. */
export function ReviewDialog({ task, onClose }: { task: HomeTask; onClose: () => void }) {
  const { refresh } = useHomeData();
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
          task={task}
          onClose={onClose}
          onDone={() => {
            onClose();
            void refresh();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
