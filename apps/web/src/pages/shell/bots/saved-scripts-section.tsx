import { Trans, useLingui } from "@lingui/react/macro";
import type { BotScript } from "@rakazo/contracts";
import { writeSaved } from "@rakazo/core/query";
import { Button, SectionHeading } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, Trash2 } from "lucide-react";
import { useSave, useSpaceQueries } from "../../../lib/query/query";

const NO_SCRIPTS: BotScript[] = [];

/**
 * Scripts the bot saved for tasks it repeats. Each runs through the bot's own shell, under
 * Network access and every approval rule; Run asks the bot to run it now.
 */
export function SavedScriptsSection({ botId, canEdit }: { botId: string; canEdit: boolean }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const list = queries.botScripts.list.queryOptions({ input: { botId } });
  const { data } = useQuery({ ...list, refetchOnMount: "always" });
  const scripts = data ?? NO_SCRIPTS;
  const run = useSave({
    failed: t`Could not start the script`,
    save: async (input: { scriptId: string }, rpc) => {
      await rpc.botScripts.run(input);
    },
  });
  const remove = useSave({
    failed: t`Could not delete the script`,
    stale: [list.queryKey],
    save: async (input: { scriptId: string }, rpc) => {
      await rpc.botScripts.remove(input);
      await writeSaved(queryClient, list.queryKey, (current) =>
        current?.filter((script) => script.id !== input.scriptId),
      );
    },
  });

  if (!scripts.length) return null;

  return (
    <div className="mt-6" data-testid="bot-saved-scripts">
      <SectionHeading variant="label" className="mb-2">
        <Trans>Saved scripts</Trans>
      </SectionHeading>
      <div className="rounded-xl bg-muted/50 p-4">
        <p className="mb-2 text-body-sm text-muted-foreground">
          <Trans>
            Saved for tasks this bot repeats, so it runs one command instead of redoing each step.
          </Trans>
        </p>
        {scripts.map((script) => (
          <div
            key={script.id}
            data-testid="saved-script"
            className="-mx-2.5 flex items-start gap-2 rounded-lg px-2.5 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-body-sm font-medium">{script.name}</div>
              <div className="text-body-sm text-muted-foreground">{script.description}</div>
              <div className="text-caption text-muted-foreground">
                {script.enabled ? (
                  script.reason === "routine" ? (
                    <Trans>For a scheduled task · run {script.runs} times</Trans>
                  ) : (
                    <Trans>For a repeated request · run {script.runs} times</Trans>
                  )
                ) : (
                  <Trans>Turned off after failing three times in a row</Trans>
                )}
              </div>
            </div>
            {canEdit ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t`Run ${script.name}`}
                  disabled={!script.enabled || run.pending}
                  onClick={() => run.run({ scriptId: script.id })}
                >
                  <Play className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t`Delete ${script.name}`}
                  disabled={remove.pending}
                  onClick={() => remove.run({ scriptId: script.id })}
                >
                  <Trash2 className="size-4" />
                </Button>
              </>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
