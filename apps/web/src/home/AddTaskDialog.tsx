import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { TICKET_DESCRIPTION_MAX_LENGTH } from "@rakazo/contracts";
import type { HomeStartPriority, HomeTaskAttempt } from "@rakazo/core";
import { HOME_PRIORITIES, newClientId } from "@rakazo/core";
import {
  BotAvatar,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  Label,
  toast,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Notice } from "../components/Notice";
import { getLabs, setLabs } from "../lib/bootstrap";
import { useQueryUserId, useSave, useSpaceQueries } from "../lib/query/query";
import { errorText } from "../lib/query/user-error";
import { HoldToTalkStrip } from "../pages/shell/composer/hold-to-talk";
import { readAddTaskDraft, writeAddTaskDraft } from "./add-draft";
import type { StartTaskInput } from "./add-start";
import { startTask } from "./add-start";
import { AddTalkButton, useAddTalk } from "./add-talk";
import "./parts.css";

export function AddTaskDialog({ text, onClose }: { text?: string; onClose: () => void }) {
  const { t } = useLingui();
  const userId = useQueryUserId();
  const queries = useSpaceQueries();
  const botsQuery = useQuery(queries.bots.list.queryOptions());
  const bots = (botsQuery.data ?? []).filter((bot) => !bot.archivedAt);
  const [words, setWords] = useState(() => text?.trim() || readAddTaskDraft(userId));
  const [botId, setBotId] = useState<string | null>(null);
  const [priority, setPriority] = useState<HomeStartPriority>("normal");
  const field = useRef<HTMLTextAreaElement>(null);
  const attempt = useRef<(HomeTaskAttempt & { of: string }) | null>(null);

  function edit(next: string) {
    setWords(next);
    writeAddTaskDraft(userId, next);
  }
  const latestWords = useRef(words);
  latestWords.current = words;
  const talk = useAddTalk((heard) => {
    const before = latestWords.current.trimEnd();
    edit(before ? `${before} ${heard}` : heard);
  });

  const start = useSave({
    save: (input: StartTaskInput, rpc) =>
      startTask(input, rpc, { read: getLabs, apply: setLabs }).then((went) => {
        writeAddTaskDraft(userId, "");
        const { name } = input.bot;
        toast.success(
          went === "task"
            ? t`${name} has your task.`
            : t`Tasks are off here, so ${name} got it in chat.`,
        );
      }),
    stale: [queries.tickets.list.key(), queries.runs.list.key(), queries.me.key()],
    closesScreen: true,
    onSaved: onClose,
  });

  const picked = bots.find((bot) => bot.id === botId);
  const tooLong = words.trim().length > TICKET_DESCRIPTION_MAX_LENGTH;
  const canStart = Boolean(words.trim() && picked) && !tooLong && !start.pending && !talk.recording;
  function run() {
    if (!canStart || !picked) return;
    // The same words, agent and priority tried again are one task; anything else is a new one.
    const of = JSON.stringify([words.trim(), picked.id, priority]);
    if (attempt.current?.of !== of) attempt.current = { of, nonce: newClientId() };
    start.run({
      text: words,
      bot: { id: picked.id, name: picked.name },
      priority,
      attempt: attempt.current,
    });
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    if (event.repeat || event.nativeEvent.isComposing) return;
    event.preventDefault();
    run();
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (start.pending) {
          details.cancel();
          return;
        }
        writeAddTaskDraft(userId, words);
        onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={field}
        aria-describedby={undefined}
        overlayClassName="hp-scrim supports-backdrop-filter:backdrop-blur-none"
        className="h-sheet hp-dialog flex max-h-[calc(100%-2rem)] w-[660px] flex-col gap-0 overflow-hidden p-5 sm:max-w-[calc(100%-2rem)] sm:p-7"
        onKeyDown={onKeyDown}
      >
        <DialogTitle className="sr-only">{t`Add task`}</DialogTitle>
        <div className="rk-scroll -mx-2 min-h-0 flex-1 overflow-y-auto px-2">
          <div className="flex flex-col-reverse items-end gap-3 sm:flex-row sm:items-start">
            <div className="w-full min-w-0 sm:flex-1">
              <HoldToTalkStrip talk={talk} />
              <textarea
                ref={field}
                hidden={talk.recording !== null}
                rows={3}
                // An empty box follows the page, so the hint starts on the right side of it.
                dir={words ? "auto" : undefined}
                aria-label={t`What do you need done?`}
                placeholder={t`What do you need done?`}
                value={words}
                disabled={start.pending}
                onChange={(event) => {
                  start.reset();
                  edit(event.target.value);
                }}
                className="hp-field field-sizing-content block max-h-[38vh] min-h-28 w-full resize-none bg-transparent text-heading1 font-medium outline-none"
              />
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <AddTalkButton talk={talk} />
              <DialogClose
                disabled={start.pending}
                className="hp-button"
                data-size="icon"
                aria-label={t`Close`}
              >
                <X size={20} aria-hidden="true" />
              </DialogClose>
            </div>
          </div>
          <p role="status" className="h-soft text-body empty:hidden">
            {talk.notice}
          </p>
          <AgentPicker
            bots={bots}
            loading={botsQuery.isPending}
            error={botsQuery.data ? null : botsQuery.error}
            onRetry={() => void botsQuery.refetch()}
            picked={botId}
            onPick={setBotId}
            disabled={start.pending}
          />
          {tooLong ? (
            <Notice tone="warning" className="mt-3">
              {t`That is too long for one task. Shorten it a little.`}
            </Notice>
          ) : null}
          {start.error ? (
            <Notice tone="error" className="mt-3">
              {errorText(start.error, t`The task did not start. Your words are still here.`)}
            </Notice>
          ) : null}
        </div>
        <div className="mt-5 flex flex-wrap items-stretch gap-3.5">
          <PriorityPicker value={priority} onChange={setPriority} disabled={start.pending} />
          <button
            type="button"
            className="hp-button min-w-40 flex-1 text-heading3"
            data-tone="strong"
            disabled={!canStart}
            onClick={run}
          >
            {start.pending ? t`Starting…` : t({ message: "Start", context: "task" })}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AgentPicker({
  bots,
  loading,
  error,
  onRetry,
  picked,
  onPick,
  disabled,
}: {
  bots: readonly Bot[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  picked: string | null;
  onPick: (botId: string) => void;
  disabled: boolean;
}) {
  const { t } = useLingui();
  const name = useId();
  if (error)
    return (
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Notice tone="error">{errorText(error, t`Could not load your agents.`)}</Notice>
        <button
          type="button"
          className="hp-button text-body-lg"
          data-size="small"
          onClick={onRetry}
        >
          {t`Try again`}
        </button>
      </div>
    );
  if (!loading && bots.length === 0)
    return (
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <p className="h-soft text-body-lg">{t`You have no agents yet.`}</p>
        <Link to="/app/new" className="hp-button text-body-lg" data-size="small">
          {t`Make an agent`}
        </Link>
      </div>
    );
  return (
    <fieldset className="mt-2 min-w-0" disabled={disabled} aria-busy={loading}>
      <legend className="px-1 pb-2 text-heading3 font-semibold">{t`Who should do it?`}</legend>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(6.75rem,30%),1fr))] gap-1">
        {loading
          ? [0, 1, 2, 3].map((index) => <span key={index} className="hp-blank m-1 h-24" />)
          : bots.map((bot) => {
              // Only what the person wrote about the agent themselves; never a made-up role.
              const about = bot.description.replace(/\s+/g, " ").trim();
              return (
                <Label
                  key={bot.id}
                  title={about || undefined}
                  className="hp-agent hp-choice relative flex min-w-0 cursor-pointer flex-col items-center gap-0 px-1.5 pt-2.5 pb-2 text-center font-normal text-inherit"
                >
                  <input
                    type="radio"
                    name={name}
                    value={bot.id}
                    checked={picked === bot.id}
                    onChange={() => onPick(bot.id)}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  <span aria-hidden="true" className="mb-1.5">
                    <BotAvatar
                      avatarSet={bot.avatarSet}
                      color={bot.color}
                      identity={bot.id}
                      size={50}
                      activity="idle"
                    />
                  </span>
                  <span className="line-clamp-2 max-w-full wrap-anywhere text-body-lg leading-snug font-semibold">
                    {bot.name}
                  </span>
                  {about ? (
                    <span className="h-soft mt-0.5 line-clamp-2 max-w-full text-body-sm leading-snug break-words">
                      {about}
                    </span>
                  ) : null}
                </Label>
              );
            })}
      </div>
    </fieldset>
  );
}

function PriorityPicker({
  value,
  onChange,
  disabled,
}: {
  value: HomeStartPriority;
  onChange: (priority: HomeStartPriority) => void;
  disabled: boolean;
}) {
  const { t } = useLingui();
  const name = useId();
  const labels: Record<HomeStartPriority, string> = {
    low: t`Low`,
    normal: t`Normal`,
    urgent: t`Urgent`,
  };
  return (
    <fieldset disabled={disabled} className="min-w-0 max-sm:w-full">
      <legend className="sr-only">{t`Priority`}</legend>
      <div className="hp-segments flex p-1">
        {HOME_PRIORITIES.map((priority) => (
          <Label
            key={priority}
            className="hp-segment hp-choice relative flex min-h-11 flex-1 cursor-pointer items-center justify-center px-4 text-body-lg font-semibold text-inherit"
          >
            <input
              type="radio"
              name={name}
              value={priority}
              checked={value === priority}
              onChange={() => onChange(priority)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
            {labels[priority]}
          </Label>
        ))}
      </div>
    </fieldset>
  );
}
