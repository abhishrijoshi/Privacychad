import { Trans, useLingui } from "@lingui/react/macro";
import {
  allowAllLabel,
  allowAllNote,
  allowAllRunning,
  allowAllStartFailed,
  allowAllStopFailed,
  allowAllStopLabel,
} from "@rakazo/i18n/allow-all";
import { Button, cn } from "@rakazo/ui-web";
import { ShieldCheck } from "lucide-react";
import { useId } from "react";
import { useReadFirst } from "../../home/review-answer";
import { useSave } from "../../lib/query/query";
import { SwitchRow } from "../../pages/shell/bots/bot-settings-sections";
import { SettingsRow } from "../settings/SettingsRows";
import { useAllowAll, useAllowAllAgents } from "./use-allow-all";

/** A finger gets 44px to hit while the button keeps the height of its size. */
const TOUCH_AREA =
  "relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2";

function useStop(stop: () => Promise<void>) {
  return useSave({ save: stop, failed: allowAllStopFailed() });
}

const stopLabel = (name?: string) =>
  name ? `${allowAllStopLabel()}: ${name}` : allowAllStopLabel();

/**
 * The quiet third answer on a card that `offersAllowAll`: it turns "Allow all" on for the card's agent
 * and then gives the card's own Allow. Only a press on it does this, never a shortcut.
 */
export function AllowAllButton({
  botId,
  home = false,
  busy,
  disabled,
  onPress,
}: {
  botId: string;
  /** Drawn for the Today design's Review instead of a chat card. */
  home?: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: (start: () => Promise<void>) => void;
}) {
  const { t } = useLingui();
  const noteId = useId();
  const { loading, running, start } = useAllowAll(botId);
  const readFirst = useReadFirst();
  if (loading || running) return null;
  const label = busy ? t`One moment…` : allowAllLabel();
  const note = allowAllNote();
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

/** On a waiting approval, while "Allow all" runs for its agent. Nothing when it is off. */
export function AllowAllStrip({
  botId,
  name,
  home = false,
  className,
}: {
  botId: string | undefined;
  /** Said where the strip is not on a card of that agent. */
  name?: string;
  home?: boolean;
  className?: string;
}) {
  const { running, leftMs, stop } = useAllowAll(botId);
  const stopping = useStop(stop);
  if (!running) return null;
  const button = {
    type: "button" as const,
    "aria-label": stopLabel(name),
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
        {name ? <span className="block wrap-anywhere font-semibold">{name}</span> : null}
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

/** On Today: every agent it runs for, each with its own time left and Stop. */
export function AllowAllStrips({ className }: { className?: string }) {
  return useAllowAllAgents().map(({ botId, name }) => (
    <AllowAllStrip key={botId} home botId={botId} name={name} className={className} />
  ));
}

function RunningRow({ botId, name }: { botId: string; name: string }) {
  const { running, leftMs, stop } = useAllowAll(botId);
  const stopping = useStop(stop);
  if (!running) return null;
  return (
    <SettingsRow
      label={name}
      description={<span className="tabular-nums">{allowAllRunning(leftMs)}</span>}
      control={
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className={TOUCH_AREA}
          aria-label={stopLabel(name)}
          disabled={stopping.pending}
          onClick={() => stopping.run()}
        >
          <Trans>Stop</Trans>
        </Button>
      }
    />
  );
}

/** Approval settings: the agents it runs for. It starts on a card or in an agent's own settings. */
export function AllowAllSettingsRows() {
  return useAllowAllAgents().map(({ botId, name }) => (
    <RunningRow key={botId} botId={botId} name={name} />
  ));
}

/** An agent's own settings: start it, or see the time left and stop it. */
export function AllowAllSwitch({
  id,
  bot,
  me,
}: {
  id: string;
  bot: { id: string; ownerId?: string };
  me: { userId: string } | null | undefined;
}) {
  // It acts as the agent's owner, so nobody else is offered it.
  return me && bot.ownerId === me.userId ? <OwnSwitch id={id} botId={bot.id} /> : null;
}

function OwnSwitch({ id, botId }: { id: string; botId: string }) {
  const { loading, running, leftMs, start, stop } = useAllowAll(botId);
  const starting = useSave({ save: start, failed: allowAllStartFailed() });
  const stopping = useStop(stop);
  return (
    <>
      <SwitchRow
        id={id}
        label={allowAllLabel()}
        checked={running}
        disabled={loading || starting.pending || stopping.pending}
        onChange={(checked) => (checked ? starting.run() : stopping.run())}
      />
      <p className="pb-3 text-caption text-muted-foreground tabular-nums">
        {running ? allowAllRunning(leftMs) : allowAllNote()}
      </p>
    </>
  );
}
