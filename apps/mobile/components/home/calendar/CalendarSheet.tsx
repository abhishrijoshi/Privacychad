import { useLingui } from "@lingui/react/macro";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeData } from "../../../lib/home/use-home-data";
import { HomeSheet } from "../ui";
import { CalendarContent } from "./CalendarContent";

/** The sheet's own edges and handle, around the content. */
const SHEET_EDGES = 80;

/** The month behind the date on Today. */
export function CalendarSheet({ data, onClose }: { data: HomeData; onClose: () => void }) {
  const { t } = useLingui();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return (
    <HomeSheet label={t`Calendar`} onClose={onClose}>
      {/* Always tall: a shorter day must not move the month under the finger. */}
      <View style={{ minHeight: height - insets.top - insets.bottom - SHEET_EDGES }}>
        <CalendarContent data={data} onClose={onClose} />
      </View>
    </HomeSheet>
  );
}
