import { Trans } from "@lingui/react/macro";
import { EMPLOYEE_GOAL_MAX_LENGTH } from "@rakazo/contracts";
import {
  employeeAcceptLabel,
  employeeGoalExample,
  employeeGoalLabel,
  employeeModeLabel,
  employeeModeNote,
  employeeNonstopLabel,
  employeeNonstopNote,
  employeeRisks,
  employeeSaveFailed,
  employeeStatus,
  employeeStillAsks,
  employeeWarningTitle,
} from "@rakazo/i18n/employee";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Textarea,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { SettingsCard, SwitchRow } from "../../pages/shell/bots/bot-settings-sections";
import { EmployeeWork } from "./employee-work";

/** The agent's own owner gives it a goal to work on by itself, or pauses and ends that. */
export function EmployeeMode({
  bot,
  me,
}: {
  bot: { id: string; ownerId?: string; serverAccess?: boolean };
  me: { userId: string } | null | undefined;
}) {
  if (!me || bot.ownerId !== me.userId) return null;
  return (
    <div className="mt-6">
      <SettingsCard>
        <OwnEmployeeMode botId={bot.id} serverAccess={bot.serverAccess === true} />
      </SettingsCard>
    </div>
  );
}

function OwnEmployeeMode({ botId, serverAccess }: { botId: string; serverAccess: boolean }) {
  const id = useId();
  const { employment } = useSpaceQueries();
  const read = useQuery(employment.get.queryOptions({ input: { botId } }));
  const [editing, setEditing] = useState(false);
  const stale = [employment.get.queryKey({ input: { botId } })];
  const failed = employeeSaveFailed();
  const stop = useSave<void>({ save: (_, rpc) => rpc.employment.stop({ botId }), stale, failed });
  const pause = useSave({
    save: (paused: boolean, rpc) => rpc.employment.setPaused({ botId, paused }),
    stale,
    failed,
  });
  const pace = useSave({
    save: (nonstop: boolean, rpc) => rpc.employment.setNonstop({ botId, nonstop }),
    stale,
    failed,
  });
  // A server from before Employee mode, or a read that failed: nothing to turn on.
  if (read.isError && !read.data) return null;
  const on = read.data ?? null;
  const paused = on?.state === "paused" || on?.state === "failed";
  return (
    <>
      <SwitchRow
        id={id}
        label={employeeModeLabel()}
        checked={on !== null}
        disabled={read.isPending || stop.pending}
        onChange={(checked) => (checked ? setEditing(true) : stop.run())}
      />
      <div className="pb-3 text-caption text-muted-foreground">
        {on ? (
          <>
            <p className="tabular-nums">{employeeStatus(on)}</p>
            <p className="mt-2 line-clamp-3 wrap-anywhere text-foreground" dir="auto">
              {on.goal}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={pause.pending}
                onClick={() => pause.run(!paused)}
              >
                {paused ? <Trans>Resume</Trans> : <Trans>Pause</Trans>}
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => setEditing(true)}>
                <Trans>Edit goal</Trans>
              </Button>
            </div>
            <NonstopRow
              id={`${id}-nonstop`}
              checked={on.nonstop}
              disabled={pace.pending}
              onChange={(nonstop) => pace.run(nonstop)}
            />
            <EmployeeWork on={on} />
          </>
        ) : (
          <p>{employeeModeNote()}</p>
        )}
      </div>
      {editing ? (
        <GoalDialog
          botId={botId}
          goal={on?.goal ?? null}
          serverAccess={serverAccess}
          stale={stale}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </>
  );
}

function NonstopRow(props: {
  id: string;
  checked: boolean;
  disabled: boolean;
  onChange: (nonstop: boolean) => void;
}) {
  return (
    <div>
      <SwitchRow {...props} label={employeeNonstopLabel()} />
      <p className="text-caption text-muted-foreground">{employeeNonstopNote()}</p>
    </div>
  );
}

/** The goal, and when it is not on yet, the warning its person accepts first. */
function GoalDialog({
  botId,
  goal: saved,
  serverAccess,
  stale,
  onClose,
}: {
  botId: string;
  goal: string | null;
  serverAccess: boolean;
  stale: readonly (readonly unknown[])[];
  onClose: () => void;
}) {
  const ids = useId();
  const queries = useSpaceQueries();
  const starting = saved === null;
  const approvals = useQuery({
    ...queries.autoReview.get.queryOptions({ input: {} }),
    enabled: starting,
  });
  const [goal, setGoal] = useState(saved ?? "");
  const [nonstop, setNonstop] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const save = useSave({
    save: (next: string, rpc) =>
      starting
        ? rpc.employment.start({ botId, goal: next, nonstop, acceptedRisks: true })
        : rpc.employment.setGoal({ botId, goal: next }),
    stale,
    failed: employeeSaveFailed(),
    onSaved: onClose,
  });
  const ready = goal.trim() !== "" && (!starting || accepted);
  return (
    <Dialog open onOpenChange={(open) => !open && !save.pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{starting ? employeeWarningTitle() : <Trans>Edit goal</Trans>}</DialogTitle>
        </DialogHeader>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) save.run(goal.trim());
          }}
        >
          <div className="flex max-h-[60dvh] flex-col gap-4 overflow-y-auto p-0.5">
            <Field>
              <FieldLabel htmlFor={`${ids}-goal`}>{employeeGoalLabel()}</FieldLabel>
              <Textarea
                id={`${ids}-goal`}
                autoFocus
                rows={3}
                dir="auto"
                maxLength={EMPLOYEE_GOAL_MAX_LENGTH}
                placeholder={employeeGoalExample()}
                value={goal}
                disabled={save.pending}
                onChange={(event) => setGoal(event.target.value)}
              />
            </Field>
            {starting ? (
              <>
                <NonstopRow
                  id={`${ids}-nonstop`}
                  checked={nonstop}
                  disabled={save.pending}
                  onChange={setNonstop}
                />
                <ul className="flex list-disc flex-col gap-2 ps-5 text-body-sm">
                  {employeeRisks({
                    serverAccess,
                    neverAsk: approvals.data?.mode === "never",
                  }).map(({ id, title, text }) => (
                    <li key={id}>
                      <strong className="font-semibold">{title}</strong> {text}
                    </li>
                  ))}
                </ul>
                <p className="text-body-sm">{employeeStillAsks()}</p>
                <Field orientation="horizontal">
                  <Checkbox
                    id={`${ids}-accept`}
                    checked={accepted}
                    disabled={save.pending}
                    onCheckedChange={(checked) => setAccepted(checked === true)}
                  />
                  <FieldLabel htmlFor={`${ids}-accept`} className="text-foreground">
                    {employeeAcceptLabel()}
                  </FieldLabel>
                </Field>
              </>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={save.pending} onClick={onClose}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!ready || save.pending}>
              {starting ? <Trans>Turn on</Trans> : <Trans>Save</Trans>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
