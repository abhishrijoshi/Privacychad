import { Trans, useLingui } from "@lingui/react/macro";
import type { PrivacyActivity } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { queryClient } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";
import { errorText } from "../../lib/query/user-error";
import { Notice } from "../Notice";

const PAGE_SIZE = 50;

function ActivityRow({ item }: { item: PrivacyActivity }) {
  const { t, i18n } = useLingui();
  const [open, setOpen] = useState(false);
  const hidden = item.swaps.length;
  const summary = (
    <>
      <div className="flex flex-wrap justify-between gap-x-4">
        <span className="min-w-0 break-words">
          {item.provider}/{item.model}
        </span>
        <span className="flex items-center gap-1 text-muted-foreground">
          {hidden ? t`${hidden} hidden` : t`Nothing hidden`}
          {hidden ? (
            <ChevronDown
              aria-hidden
              className={`size-4 transition-transform ${open ? "rotate-180" : ""}`}
            />
          ) : null}
        </span>
      </div>
      <div className="flex flex-wrap justify-between gap-x-4 text-body-sm text-muted-foreground">
        {item.botName ? <span className="min-w-0 break-words">{item.botName}</span> : null}
        <time dateTime={item.createdAt}>
          {new Date(item.createdAt).toLocaleString(i18n.locale)}
        </time>
      </div>
    </>
  );
  return (
    <li className="text-body">
      {hidden ? (
        <button
          type="button"
          aria-expanded={open}
          className="block w-full px-4 py-3 text-left"
          onClick={() => setOpen((value) => !value)}
        >
          {summary}
        </button>
      ) : (
        <div className="px-4 py-3">{summary}</div>
      )}
      {open ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 px-4 pb-3 text-body-sm">
          {item.swaps.map((swap) => (
            <div key={`${swap.kind}:${swap.fake}`} className="contents">
              <dt className="text-muted-foreground">{swap.kind}</dt>
              <dd className="break-all font-mono">
                {swap.masked} → {swap.fake}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </li>
  );
}

/** The signed-in person's model requests in the open Space, newest first, with what each hid. */
export function PrivacyActivityLog() {
  const { t } = useLingui();
  const log = useInfiniteQuery(
    {
      queryKey: ["privacy-activity"],
      queryFn: ({ pageParam }) =>
        rpc.privacy.activity({ limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) }),
      // Read fresh each time the page opens; nothing is kept once it closes.
      gcTime: 0,
      refetchOnWindowFocus: "always",
      initialPageParam: null as string | null,
      getNextPageParam: (page) => page.nextCursor,
    },
    queryClient,
  );
  const items = log.data?.pages.flatMap((page) => page.items) ?? [];
  const nextCursor = log.data?.pages.at(-1)?.nextCursor ?? null;
  return (
    <section data-testid="privacy-activity" className="space-y-4">
      {log.isError ? (
        <Notice tone="error">{errorText(log.error, t`Could not load privacy activity.`)}</Notice>
      ) : null}
      {log.isSuccess && items.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">
          <Trans>No model requests since you turned this on.</Trans>
        </p>
      ) : null}
      {items.length > 0 ? (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {items.map((item) => (
            <ActivityRow key={item.id} item={item} />
          ))}
        </ul>
      ) : null}
      {nextCursor ? (
        <Button
          variant="outline"
          disabled={log.isFetchingNextPage}
          onClick={() => void log.fetchNextPage()}
        >
          <Trans>Load more</Trans>
        </Button>
      ) : null}
    </section>
  );
}
