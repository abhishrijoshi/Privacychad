import { useLingui } from "@lingui/react/macro";
import type { HomeScreen } from "@rakazo/core";
import { isHomeScreenOpen } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Image, StyleSheet, View } from "react-native";
import { isServerReachable, subscribeServerReachable } from "../../../lib/api/api";
import type { AgentBrowser } from "../../../lib/computers/all-browsers";
import { PICTURE_FRESH_MS, pictureInterval, pictureTurn } from "../../../lib/home/screens-refresh";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { useMobileTokens } from "../../../lib/native/native";
import { queryClient, rpcQuery } from "../../../lib/query/query";
import { NativeSymbol } from "../../native/native-symbol";
import { HomeText } from "../ui";

/** The shape of an agent's browser, until its first picture tells. */
const PAGE_RATIO = 1.38;

type Still = { tabId: string; image: string };

/**
 * The tab in front, read while it can be seen and kept only in memory. The last picture stays until
 * the next one is drawn, so a refresh never blinks.
 */
function useStill({
  agent,
  screen,
  visible,
}: {
  agent: AgentBrowser;
  screen: HomeScreen;
  visible: boolean;
}): { image: string | null; live: boolean } {
  const reachable = useSyncExternalStore(subscribeServerReachable, isServerReachable);
  const open = isHomeScreenOpen(screen);
  const tabId = screen.tab?.id ?? "";
  const { state } = screen;
  const read = rpcQuery("computer/browserTabImage", { botId: agent.bot.id, tabId }, agent.spaceId);
  const { data, error, isPending, refetch } = useQuery(
    {
      ...read,
      queryFn: (context) => pictureTurn(async () => read.queryFn(context), context.signal),
      enabled: visible && open,
      staleTime: PICTURE_FRESH_MS,
      gcTime: 0,
      refetchOnMount: "always",
      refetchInterval: (query) => pictureInterval({ open, state }, query.state.error),
    },
    queryClient,
  );
  const drawn = data?.image ?? null;
  const [last, setLast] = useState<Still | null>(null);
  if (drawn && (last?.image !== drawn || last.tabId !== tabId)) setLast({ tabId, image: drawn });

  // A tab that was never in front may draw too late for the first still.
  const undrawn = data !== undefined && !drawn;
  const askedAgain = useRef(false);
  useEffect(() => {
    if (!undrawn || askedAgain.current) return;
    askedAgain.current = true;
    void refetch();
  }, [undrawn, refetch]);

  // An agent that stops, or starts to wait, leaves its page as it ended: one more look at it.
  const seenState = useRef(state);
  useEffect(() => {
    if (seenState.current === state) return;
    seenState.current = state;
    if (visible && open && state !== "working") void refetch();
  }, [state, visible, open, refetch]);

  // Another tab's picture only stands in while its own is on the way.
  const keep = open && last && (last.tabId === tabId || isPending);
  return {
    image: keep ? last.image : null,
    live: visible && open && reachable && state === "working" && drawn !== null && !error,
  };
}

export function ScreenPicture({
  agent,
  screen,
  visible,
  aspectRatio,
  radius,
  onLive,
}: {
  agent: AgentBrowser;
  screen: HomeScreen;
  visible: boolean;
  aspectRatio: number;
  radius: number;
  /** Tells the tile, whose label a screen reader hears in place of the badge. */
  onLive?: (live: boolean) => void;
}) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const tokens = useMobileTokens();
  const { image, live } = useStill({ agent, screen, visible });
  const [shown, setShown] = useState<string | null>(null);
  const [pageRatio, setPageRatio] = useState(PAGE_RATIO);
  useEffect(() => onLive?.(live), [live, onLive]);
  // The new picture loads on top of the one on screen, which goes once it is drawn.
  const layers = image ? [...new Set([shown, image])].filter((uri) => uri !== null) : [];
  return (
    <View
      style={[styles.frame, { aspectRatio, borderRadius: radius, backgroundColor: palette.quiet }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {image && shown ? null : (
        <View style={styles.empty}>
          <NativeSymbol ios="globe" android="globe-outline" size={22} color={palette.soft} />
          {screen.tab?.site ? (
            <HomeText
              variant="small"
              color={palette.soft}
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
            >
              {screen.tab.site}
            </HomeText>
          ) : null}
        </View>
      )}
      {layers.map((uri) => (
        <Image
          key={uri}
          source={{ uri }}
          // Android keeps decoded pictures only in memory for data addresses.
          fadeDuration={0}
          resizeMode="cover"
          style={[
            styles.image,
            // A page wider than the frame would leave a gap under it.
            { aspectRatio: Math.min(pageRatio, aspectRatio) },
            screen.state === "idle" && styles.faded,
          ]}
          onLoad={({ nativeEvent: { source } }) => {
            if (source?.width && source.height) setPageRatio(source.width / source.height);
            setShown(uri);
          }}
          accessibilityIgnoresInvertColors
        />
      ))}
      {live ? (
        <View style={[styles.live, { backgroundColor: palette.hero }]}>
          <View style={[styles.dot, { backgroundColor: tokens.workingDot }]} />
          <HomeText maxFontSizeMultiplier={1.2} color={palette.heroInk} style={styles.liveWord}>
            {t`Live`}
          </HomeText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: "100%", overflow: "hidden" },
  faded: { opacity: 0.45 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 12 },
  // The top of the page at full width, as All browsers shows it.
  image: { position: "absolute", top: 0, start: 0, end: 0 },
  live: {
    position: "absolute",
    end: 8,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 9,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  liveWord: { fontSize: 12.5, lineHeight: 16 },
});
