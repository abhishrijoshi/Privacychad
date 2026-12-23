import { useLingui } from "@lingui/react/macro";
import type { HomeTask } from "@rakazo/core";
import type { ReactNode } from "react";
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import type { HomeTab } from "../../../lib/home/home-nav";
import { useHomeNav } from "../../../lib/home/home-nav";
import type { HomeData } from "../../../lib/home/use-home-data";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { useTodayColumns } from "../../../lib/home/use-today-columns";
import { useSplitView } from "../../../lib/layout/split-view";
import { HomeText } from "../ui";
import { HomeRail } from "./HomeRail";
import { subscribeHomeRequest, takeHomeRequest, waitingHomeRequest } from "./home-request";
import { InsetsBesideRail } from "./InsetsBesideRail";
import { ReviewBeside } from "./ReviewBeside";
import { chooseReview, closeReview, NO_REVIEW } from "./review-choice";

const NONE_YET: readonly HomeTask[] = [];

/**
 * The tabs, with the rail and a second column where the window has room for them. A phone goes
 * through here too: every tab keeps its place in the tree, so folding or turning the device keeps
 * what was typed and scrolled.
 */
export function WideHome({
  data,
  initial,
  tabs,
}: {
  data: HomeData;
  initial: string;
  tabs: Record<HomeTab, ReactNode>;
}) {
  const nav = useHomeNav();
  const { inboxFits, inboxWidth, foldGap } = useSplitView();
  const columns = useTodayColumns();
  const opened = nav.sheet?.kind === "review" ? nav.sheet.task.key : null;
  const [choice, setChoice] = useState(NO_REVIEW);
  // Until every list is in, the first task may not be the first; offering one would pin it.
  const review = chooseReview(choice, data.loading ? NONE_YET : data.tasks.needsYou, opened);
  if (review !== choice) setChoice(review);
  useHomeRequests();
  const covered = nav.sheet !== null && !(opened && nav.tab === "today" && columns.review);

  return (
    <View
      style={styles.frame}
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
    >
      {nav.wide ? (
        <HomeRail place={nav.tab} needsYou={data.tasks.needsYou.length} initial={initial} />
      ) : null}
      <InsetsBesideRail rail={nav.wide}>
        <View style={styles.fill}>
          <Pane shown={nav.tab === "today"}>
            <View style={nav.wide ? { width: columns.today } : styles.fill}>{tabs.today}</View>
            {columns.review ? (
              <ReviewBeside
                task={review.task}
                opened={review.task !== null && review.task.key === opened}
                gap={columns.gap}
                data={data}
                onDone={() => {
                  setChoice(closeReview(review));
                  if (opened) nav.closeSheet();
                }}
              />
            ) : null}
          </Pane>
          <Pane shown={nav.tab === "chats"}>
            <View style={inboxFits ? { width: inboxWidth } : styles.fill}>{tabs.chats}</View>
            {inboxFits ? <NoChatOpen gap={foldGap} /> : null}
          </Pane>
          {nav.tab === "screens" ? <Pane shown>{tabs.screens}</Pane> : null}
        </View>
      </InsetsBesideRail>
    </View>
  );
}

/** What the rail beside a chat asked for, once this screen is back in front. */
function useHomeRequests() {
  const nav = useHomeNav();
  const request = useSyncExternalStore(
    subscribeHomeRequest,
    waitingHomeRequest,
    waitingHomeRequest,
  );
  const take = useEffectEvent(() => {
    const next = takeHomeRequest();
    if (!next) return;
    nav.setTab(next.tab);
    if (next.review) nav.openReview(next.review);
    else nav.closeSheet();
  });
  useEffect(() => {
    if (request) take();
  }, [request]);
}

function Pane({ shown, children }: { shown: boolean; children: ReactNode }) {
  return (
    <View
      style={shown ? styles.pane : styles.hidden}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
    >
      {children}
    </View>
  );
}

function NoChatOpen({ gap }: { gap: number }) {
  const { t } = useLingui();
  const palette = useHomePalette();
  return (
    <View style={[styles.noChat, { marginStart: gap, borderColor: palette.line }]}>
      <HomeText color={palette.soft} style={styles.noChatWords}>{t`Pick a chat`}</HomeText>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, flexDirection: "row" },
  fill: { flex: 1 },
  pane: { flex: 1, flexDirection: "row", justifyContent: "center" },
  hidden: { display: "none" },
  noChat: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    borderStartWidth: StyleSheet.hairlineWidth,
  },
  noChatWords: { textAlign: "center" },
});
