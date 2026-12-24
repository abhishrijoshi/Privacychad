import { Trans, useLingui } from "@lingui/react/macro";
import {
  allowAllLabel,
  allowAllRunning,
  allowAllStartFailed,
  allowAllStillAsks,
  allowAllStopFailed,
  allowAllStopLabel,
} from "@rakazo/i18n/allow-all";
import { Button, cn } from "@rakazo/ui-web";
import { ShieldCheck } from "lucide-react";
import { useId } from "react";
import { useReadFirst } from "../../home/review-answer";
import { useSave } from "../../lib/query/query";
import { SettingsRow } from "../settings/SettingsRows";
import { useAllowAll } from "./use-allow-all";

/** A finger gets 44px to hit while the button keeps the height of its size. */
const TOUCH_AREA =
  "relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2";

function useStop(stop: () => Promise<void>) {
  return useSave({ save: stop, failed: allowAllStopFailed() });
}

/**
 * The quiet third answer on a card that `offersAllowAll`: it turns "Allow all" on and then gives
 * the card's own Allow. Only a press on it does this, never a shortcut.
 */
export function AllowAllButton({
  home = false,
  busy,
  disabled,
  onPress,
}: {
  /** Drawn for the Today design's Review instead of a chat card. */
  home?: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: (start: () => Promise<void>) => void;
}) {
  const { t } = useLingui();
  const noteId = useId();
  const { loading, running, start } = useAllowAll();
  const readFirst = useReadFirst();
  if (loading || running) return null;
  const label = busy ? t`One moment…` : allowAllLabel();
  const note = allowAllStillAsks();
  return home ? (
    <div className="mt-2.5 text-center">
      <button
        type="button"
        className="hp-link h-soft px-3 text-body-lg"
        aria-describedby={noteId}
        disabled={disabled}
        // Review opens the next question by itself, so a press meant for the last one is not taken.
        onClick={readFirst(() => onPress(start))}
      >
        {label}
      </button>
      <p id={noteId} className="h-soft text-body">
        {note}
      </p>
    </div>
  ) : (
    <div className="mt-2">
      <Button
        type="button"
        variant="ghost"
        className="-ms-2.5 h-auto min-h-8 whitespace-normal py-1 text-start text-muted-foreground pointer-coarse:py-3"
        aria-describedby={noteId}
        disabled={disabled}
        onClick={() => onPress(start)}
      >
        {label}
      </Button>
      <p id={noteId} className="text-body-sm text-muted-foreground">
        {note}
      </p>
    </div>
  );
}

/** While "Allow all" runs: how long it still does, and the way to end it. Nothing when it is off. */
export function AllowAllStrip({ home = false, className }: { home?: boolean; className?: string }) {
  const { running, leftMs, stop } = useAllowAll();
  const stopping = useStop(stop);
  if (!running) return null;
  const button = {
    type: "button" as const,
    "aria-label": allowAllStopLabel(),
    disabled: stopping.pending,
    onClick: () => stopping.run(),
  };
  return (
    <div
      data-testid="allow-all-strip"
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1",
        home ? "h-card min-h-14 py-1.5 ps-4.5 pe-1.5 text-body-lg" : "text-body-sm",
        className,
      )}
    >
      <ShieldCheck
        size={home ? 18 : 15}
        aria-hidden="true"
        className={cn("shrink-0", home ? "h-soft" : "text-muted-foreground")}
      />
      <span
        className={cn("min-w-0 flex-1 basis-32 tabular-nums", home ? "" : "text-muted-foreground")}
      >
        {allowAllRunning(leftMs)}
      </span>
      {home ? (
        <button {...button} className="h-button shrink-0 text-body-lg font-semibold">
          <Trans>Stop</Trans>
        </button>
      ) : (
        <Button {...button} variant="secondary" size="sm" className={TOUCH_AREA}>
          <Trans>Stop</Trans>
        </Button>
      )}
    </div>
  );
}

/** Approval settings: start it, or see the time left and stop it. */
export function AllowAllSettingsRow() {
  const { t } = useLingui();
  const { loading, running, leftMs, start, stop } = useAllowAll();
  const starting = useSave({ save: start, failed: allowAllStartFailed() });
  const stopping = useStop(stop);
  const pending = starting.pending || stopping.pending;
  return (
    <SettingsRow
      label={
        <span className="tabular-nums">{running ? allowAllRunning(leftMs) : allowAllLabel()}</span>
      }
      description={allowAllStillAsks()}
      control={
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className={TOUCH_AREA}
          aria-label={running ? allowAllStopLabel() : t`Start allowing all for 8 hours`}
          disabled={loading || pending}
          onClick={() => (running ? stopping.run() : starting.run())}
        >
          {running ? <Trans>Stop</Trans> : <Trans>Start</Trans>}
        </Button>
      }
    />
  );
}
