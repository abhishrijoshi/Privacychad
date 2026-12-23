import type { HomeTask } from "@rakazo/core";
import { View } from "react-native";
import type { HomeData } from "../../../lib/home/use-home-data";

/** On a phone, Review as a sheet. */
export function ReviewSheet(_props: { task: HomeTask; data: HomeData; onClose: () => void }) {
  return <View />;
}

/** The same content without a sheet around it, for the side panel on a wide window. */
export function ReviewPanel(_props: { task: HomeTask; data: HomeData; onDone: () => void }) {
  return <View />;
}
