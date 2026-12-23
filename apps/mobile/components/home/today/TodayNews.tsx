import { useLingui } from "@lingui/react/macro";
import type { HomeNewsItem } from "@rakazo/contracts";
import { HOME_NEWS_PLACE_MAX_LENGTH } from "@rakazo/contracts";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import type { HomeNews } from "../../../lib/home/news-lines";
import { newsPlaceFrom, newsPlacePreference } from "../../../lib/home/news-place";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { openExternalUrl } from "../../../lib/platform/open-url";
import { NativeSymbol } from "../../native/native-symbol";
import { HOME_CARD_INSET, HOME_GUTTER, HomeButton, HomeIconButton, HomeText } from "../ui";

/**
 * Three headlines about the town the person typed. A server without news, or one that cannot
 * answer, leaves the space empty, except right after someone typed a town and waits to see it work.
 */
export function TodayNews({ news }: { news: HomeNews }) {
  const { t } = useLingui();
  const [editing, setEditing] = useState(false);
  const [justTyped, setJustTyped] = useState(false);
  const { place, lines, state } = news;
  const edit = () => setEditing(true);
  if (place === undefined) return null;
  if (editing)
    return (
      <PlaceEditor
        place={place}
        onClose={() => setEditing(false)}
        onSave={(next) => {
          setJustTyped(next !== null);
          setEditing(false);
          void newsPlacePreference.set(next);
        }}
      />
    );
  if (place === null) return <QuietLine text={t`Add your town for local news`} onPress={edit} />;
  if (lines.length)
    return (
      <View style={styles.news}>
        <View style={styles.lines}>
          {lines.map((item) => (
            <NewsLine key={item.id} item={item} />
          ))}
        </View>
        <HomeIconButton
          label={t`Change the town for news, now ${place}`}
          icon={{ ios: "ellipsis", android: "ellipsis-horizontal" }}
          onPress={edit}
          size={28}
        />
      </View>
    );
  if (state === "ready" || (state === "failed" && justTyped))
    return <QuietLine text={t`No news for ${place} right now`} onPress={edit} />;
  if (state === "loading" && justTyped)
    return <QuietLine text={t`Looking for news near ${place}`} onPress={edit} />;
  return null;
}

function NewsLine({ item }: { item: HomeNewsItem }) {
  const palette = useHomePalette();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${item.title}, ${item.source}`}
      onPress={() => void openExternalUrl(item.url)}
      style={({ pressed }) => [styles.line, pressed && styles.pressed]}
    >
      <View style={styles.lineIcon}>
        <NativeSymbol ios="newspaper" android="newspaper-outline" size={16} color={palette.soft} />
      </View>
      <View style={styles.lineText}>
        <HomeText variant="small" color={palette.soft} numberOfLines={2}>
          {item.title}
        </HomeText>
        <HomeText variant="small" color={palette.done} numberOfLines={1} style={styles.source}>
          {item.source}
        </HomeText>
      </View>
    </Pressable>
  );
}

function QuietLine({ text, onPress }: { text: string; onPress: () => void }) {
  const palette = useHomePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLiveRegion="polite"
      onPress={onPress}
      style={({ pressed }) => [styles.quiet, pressed && styles.pressed]}
    >
      <NativeSymbol ios="mappin" android="location-outline" size={16} color={palette.soft} />
      <HomeText variant="small" color={palette.soft} style={styles.lineText}>
        {text}
      </HomeText>
    </Pressable>
  );
}

function PlaceEditor({
  place,
  onSave,
  onClose,
}: {
  place: string | null;
  onSave: (place: string | null) => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const [typed, setTyped] = useState(place ?? "");
  const next = newsPlaceFrom(typed);
  const label = t`Town for local news`;
  const save = () => {
    if (next) onSave(next);
  };
  return (
    <View style={styles.editor}>
      <HomeText variant="small" color={palette.soft} style={styles.editorLabel}>
        {label}
      </HomeText>
      <View style={styles.editorRow}>
        <TextInput
          accessibilityLabel={label}
          autoFocus
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={HOME_NEWS_PLACE_MAX_LENGTH}
          onChangeText={setTyped}
          onSubmitEditing={save}
          placeholder={t`Town or city`}
          placeholderTextColor={palette.done}
          returnKeyType="done"
          selectionColor={palette.pick}
          style={[styles.input, { backgroundColor: palette.card, color: palette.ink }]}
          value={typed}
        />
        <HomeButton label={t`Save`} size="small" disabled={!next} onPress={save} />
      </View>
      <View style={styles.editorRow}>
        <HomeButton label={t`Cancel`} tone="quiet" size="small" onPress={onClose} />
        {place ? (
          <HomeButton
            label={t`Remove town`}
            tone="quiet"
            size="small"
            onPress={() => onSave(null)}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  news: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingStart: HOME_GUTTER,
    paddingEnd: HOME_CARD_INSET,
    paddingTop: 5,
    gap: 4,
  },
  lines: { flex: 1 },
  line: { flexDirection: "row", gap: 9, minHeight: 44, paddingVertical: 4 },
  lineIcon: { paddingTop: 2 },
  lineText: { flexShrink: 1 },
  source: { fontSize: 13, lineHeight: 17 },
  quiet: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 9,
    minHeight: 44,
    marginHorizontal: HOME_GUTTER,
  },
  editor: { gap: 9, paddingHorizontal: HOME_CARD_INSET, paddingVertical: 10 },
  editorLabel: { paddingHorizontal: HOME_GUTTER - HOME_CARD_INSET },
  editorRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 9 },
  input: {
    flex: 1,
    minWidth: 160,
    minHeight: 44,
    borderRadius: 22,
    paddingHorizontal: 18,
    paddingVertical: 8,
    fontSize: 16,
  },
  pressed: { opacity: 0.72 },
});
