import type { ReactNode } from "react";
import { View } from "react-native";
import type { HomeTab } from "../../../lib/home/home-nav";
import type { HomeData } from "../../../lib/home/use-home-data";

export function WideHome(_props: {
  data: HomeData;
  initial: string;
  tabs: Record<HomeTab, ReactNode>;
}) {
  return <View />;
}
