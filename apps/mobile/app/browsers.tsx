import { useLingui } from "@lingui/react/macro";
import { allBrowsersSummary } from "@rakazo/i18n/browser-tabs";
import { typeScale } from "@rakazo/ui-tokens";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, FlatList, RefreshControl, StyleSheet, Text } from "react-native";
import { AgentBrowserSection } from "../components/computers/agent-browser-section";
import { EmptyState } from "../components/ui/empty-state";
import { LoadingIndicator } from "../components/ui/loading-indicator";
import { useSpaceChanges } from "../lib/api/roster-signals";
import { errorText } from "../lib/api/user-error";
import type { AgentBrowser } from "../lib/computers/all-browsers";
import { bringTabForward, loadAllBrowsers } from "../lib/computers/all-browsers";
import { useContentBottomInset } from "../lib/layout/content-bottom-inset";
import { useSideInsets } from "../lib/layout/side-insets";
import { native, useThemedStyles } from "../lib/native/native";
import { accountQuery } from "../lib/query/query";
import { useScreenQuery } from "../lib/query/screen-query";
import { openInboxChat } from "../lib/spaces/organizations";

/** Every bot's browser in one place, each in the bot's own color. */
export default function AllBrowsersScreen() {
  const { t } = useLingui();
  const router = useRouter();
  const styles = useThemedStyles(createStyles);
  const sideInsets = useSideInsets();
  const contentBottomInset = useContentBottomInset();
  const { organizationId } = useLocalSearchParams<{ organizationId?: string }>();
  const { data, error, isPending, refetch } = useScreenQuery(
    accountQuery(`all-browsers:${organizationId ?? ""}`, () => loadAllBrowsers(organizationId)),
  );
  useSpaceChanges("runs", () => refetch(), useIsFocused(), { onForeground: false });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  /** Opens the bot's computer, with the tab in front unless the bot is working in its browser. */
  function open({ spaceId, bot }: AgentBrowser, tabId?: string | null) {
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

  if (isPending) return <LoadingIndicator />;
  return (
    <FlatList
      style={[styles.screen, sideInsets]}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.content, { paddingBottom: contentBottomInset + 16 }]}
      data={data ?? []}
      keyExtractor={({ bot }) => bot.id}
      // Each section on screen asks for its tabs' pictures, so the ones far below wait.
      initialNumToRender={4}
      windowSize={3}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={native.secondaryLabel}
          onRefresh={() => {
            setRefreshing(true);
            void refetch().finally(() => setRefreshing(false));
          }}
        />
      }
      ListHeaderComponent={
        data?.length ? (
          <Text style={styles.summary}>
            {expandedId
              ? t`Tap a tab to open it`
              : allBrowsersSummary(data.map(({ browser }) => browser))}
          </Text>
        ) : undefined
      }
      ListEmptyComponent={
        error ? (
          <EmptyState
            title={errorText(error, t`Could not load the browsers.`)}
            action={{ label: t`Try again`, onPress: () => void refetch() }}
          />
        ) : (
          <EmptyState
            title={t`No browsers yet`}
            message={t`When an agent opens a website, its tabs show here.`}
          />
        )
      }
      renderItem={({ item }) => (
        <AgentBrowserSection
          agent={item}
          expanded={expandedId === item.bot.id}
          collapsed={expandedId !== null && expandedId !== item.bot.id}
          onToggle={() => setExpandedId(expandedId === item.bot.id ? null : item.bot.id)}
          onOpenTab={(tab) => open(item, tab.id)}
          onOpenBrowser={() => open(item)}
        />
      )}
    />
  );
}

function createStyles() {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: native.page },
    content: { paddingHorizontal: 16, paddingTop: 4, gap: 12, flexGrow: 1 },
    summary: { ...typeScale.secondary, color: native.secondaryLabel },
  });
}
