import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { HomeScreen } from "@rakazo/core";
import { errorStatus, homeScreens, isHomeScreenOpen } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Alert, FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { isServerReachable, subscribeServerReachable } from "../../../lib/api/api";
import { useSpaceChanges } from "../../../lib/api/roster-signals";
import { errorText } from "../../../lib/api/user-error";
import type { AgentBrowser } from "../../../lib/computers/all-browsers";
import { bringTabForward, loadAllBrowsers } from "../../../lib/computers/all-browsers";
import { useHomeNav } from "../../../lib/home/home-nav";
import { tabsInterval } from "../../../lib/home/screens-refresh";
import type { HomeData } from "../../../lib/home/use-home-data";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { useAppForeground } from "../../../lib/platform/app-foreground";
import { accountQuery, queryClient, refreshRpcQueries } from "../../../lib/query/query";
import {
  activeOrganization,
  openInboxChat,
  useOrganizations,
} from "../../../lib/spaces/organizations";
import { LoadingIndicator } from "../../ui/loading-indicator";
import {
  HOME_CARD_INSET,
  HOME_GUTTER,
  HomeButton,
  HomeIconButton,
  HomeText,
  HomeTopBar,
} from "../ui";
import { HeroScreen, ScreenTile } from "./ScreenTile";

const GAP = 9;
const TILE_MIN_WIDTH = 210;
const HERO_BESIDE_ROOM = 640;

/** What each agent's browser shows right now, the ones that need the person first. */
export function ScreensTab({ data, initial }: { data: HomeData; initial: string }) {
  const { t } = useLingui();
  const router = useRouter();
  const nav = useHomeNav();
  const palette = useHomePalette();
  const insets = useSafeAreaInsets();
  const reachable = useSyncExternalStore(subscribeServerReachable, isServerReachable);
  const [width, setWidth] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const focused = useIsFocused();
  const foreground = useAppForeground();
  // On a phone a sheet covers the screens; beside them, on a tablet, it does not.
  const covered = nav.sheet !== null && (!nav.wide || nav.sheet.kind !== "review");
  const visible = focused && foreground && nav.tab === "screens" && !covered;

  const organizations = useOrganizations(visible);
  const organizationId = activeOrganization(organizations.data)?.id;
  const query = useQuery(
    {
      ...accountQuery(`all-browsers:${organizationId ?? ""}`, () =>
        loadAllBrowsers(organizationId),
      ),
      enabled: visible && !organizations.isPending,
      staleTime: 0,
      refetchInterval: (current) =>
        current.state.error ? false : tabsInterval(screensOf(current.state.data ?? [], data)),
    },
    queryClient,
  );
  const { refetch } = query;
  useSpaceChanges("runs", () => refetch(), visible, { onForeground: false });

  const agents = useMemo(
    () => new Map(query.data?.map((agent) => [agent.bot.id, agent])),
    [query.data],
  );
  const screens = useMemo(() => screensOf(query.data ?? [], data), [query.data, data]);
  const [first] = screens;
  const hero = first?.state === "needs_you" && first.task ? first : null;
  const others = hero ? screens.slice(1) : screens;
  const count = screens.filter(isHomeScreenOpen).length;
  // A server from before this list has no screens to show, which is not a failure to report.
  const failed = !query.data && query.error && errorStatus(query.error) !== 404;
  const loading = query.isPending;

  const room = width - HOME_CARD_INSET * 2;
  const columns = Math.min(4, Math.max(2, Math.floor((room + GAP) / (TILE_MIN_WIDTH + GAP))));
  const tileWidth = (room - GAP * (columns - 1)) / columns;

  /** The live view, with this tab in front unless its agent is working in the browser. */
  function open({ spaceId, bot }: AgentBrowser, tabId: string | null | undefined) {
    void openInboxChat(
      spaceId,
      () => {
        const show = () =>
          router.push({ pathname: "/computer", params: { botId: bot.id, name: bot.name } });
        if (!tabId) return show();
        void bringTabForward(bot.id, tabId).then(show);
      },
      () => Alert.alert(t`Could not switch spaces`, t`Try again.`),
    );
  }

  async function refresh() {
    setRefreshing(true);
    await bestEffort(
      "refresh the screens",
      Promise.all([refetch(), data.refresh(), refreshRpcQueries("computer/browserTabImage")]),
    );
    setRefreshing(false);
  }

  function props(screen: HomeScreen) {
    const agent = agents.get(screen.botId);
    return agent && { agent, screen, visible, onOpen: () => open(agent, screen.tab?.id) };
  }

  const allBrowsers = (
    <HomeIconButton
      label={t`All browsers`}
      icon={{ ios: "globe", android: "globe-outline" }}
      onPress={() =>
        router.push({ pathname: "/browsers", params: organizationId ? { organizationId } : {} })
      }
    />
  );
  const heroProps = hero && props(hero);
  const header = (
    <>
      <View style={styles.heading}>
        <View style={styles.headingWords}>
          <HomeText variant="section" color={palette.soft}>
            {reachable
              ? t`Live now`
              : query.data
                ? t`Offline. This is what was last seen.`
                : t`Offline`}
          </HomeText>
          <HomeText variant="title" accessibilityRole="header">
            {loading || failed
              ? t`Screens`
              : count
                ? plural(count, { one: "# screen open", other: "# screens open" })
                : t`No screens open right now`}
          </HomeText>
        </View>
        {nav.wide ? allBrowsers : null}
      </View>
      {heroProps ? <HeroScreen {...heroProps} beside={room >= HERO_BESIDE_ROOM} /> : null}
    </>
  );
  const nothing = loading ? (
    <LoadingIndicator color={palette.soft} style={styles.loading} />
  ) : (
    <View style={styles.nothing}>
      <HomeText color={palette.soft} style={styles.nothingWords}>
        {failed
          ? errorText(query.error, t`Could not load the screens.`)
          : t`When an agent opens a website, you can watch it here.`}
      </HomeText>
      {failed ? (
        <HomeButton
          label={t`Try again`}
          tone="quiet"
          size="small"
          busy={query.isFetching}
          onPress={() => void refetch()}
          style={styles.retry}
        />
      ) : null}
    </View>
  );
  return (
    <View style={styles.fill} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {/* The rail beside a wide window already holds the way to Settings. */}
      {nav.wide ? (
        <View style={{ height: insets.top + 10 }} />
      ) : (
        <HomeTopBar initial={initial} onSettings={nav.openSettings}>
          {allBrowsers}
        </HomeTopBar>
      )}
      {width ? (
        <FlatList
          // React Native cannot change a list's columns once it is drawn.
          key={columns}
          data={others}
          keyExtractor={(screen) => screen.botId}
          numColumns={columns}
          columnWrapperStyle={styles.row}
          contentContainerStyle={{ paddingBottom: nav.bottomRoom }}
          showsVerticalScrollIndicator={false}
          // Each tile on screen asks for its picture, so the ones far below wait.
          initialNumToRender={3}
          windowSize={3}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor={palette.soft}
              colors={[palette.ink]}
              progressBackgroundColor={palette.card}
              onRefresh={() => void refresh()}
            />
          }
          ListHeaderComponent={header}
          ListEmptyComponent={hero ? undefined : nothing}
          renderItem={({ item }) => {
            const tile = props(item);
            return tile ? <ScreenTile {...tile} style={{ width: tileWidth }} /> : null;
          }}
        />
      ) : null}
    </View>
  );
}

function screensOf(agents: readonly AgentBrowser[], data: HomeData): HomeScreen[] {
  return homeScreens({
    browsers: agents.map((agent) => agent.browser),
    bots: agents.map((agent) => agent.bot),
    tasks: data.tasks,
  });
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: HOME_GUTTER,
    paddingTop: 8,
    paddingBottom: 14,
  },
  headingWords: { flex: 1, minWidth: 0, gap: 3 },
  row: { gap: GAP, paddingHorizontal: HOME_CARD_INSET, marginTop: GAP },
  loading: { marginTop: 48 },
  nothing: { paddingHorizontal: HOME_GUTTER, gap: 14 },
  nothingWords: { fontWeight: "400", lineHeight: 23 },
  retry: { alignSelf: "flex-start" },
});
