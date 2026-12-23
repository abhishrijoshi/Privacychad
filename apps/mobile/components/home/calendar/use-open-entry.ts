import { useLingui } from "@lingui/react/macro";
import type { CalendarEntry } from "@rakazo/contracts";
import { hasLab } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import type { AlertButton } from "react-native";
import { Alert } from "react-native";
import { errorText } from "../../../lib/api/user-error";
import { queryClient, rpcQuery, useSave } from "../../../lib/query/query";

/** What the full calendar opens for an entry: its details and what can be done with it. */
export function useOpenEntry({
  openChat,
  onLeave,
}: {
  openChat: (botId: string) => void;
  /** Called before another screen opens over the sheet. */
  onLeave: () => void;
}) {
  const { t } = useLingui();
  const router = useRouter();
  const labs = useQuery(rpcQuery("me"), queryClient).data?.labs;
  const stale = [rpcQuery("calendar/range", { from: "", to: "" }).queryKey.slice(0, -1)];
  const onFailed = (cause: Error) => Alert.alert(t`Calendar`, errorText(cause, t`Try again.`));
  const finish = useSave({
    save: (recordId: string, send) =>
      send("calendar/updateEntry", { recordId, status: "done" as const }),
    stale,
    onFailed,
  });
  const remove = useSave({
    save: (recordId: string, send) => send("calendar/deleteEntry", { recordId }),
    stale,
    onFailed,
  });
  return (entry: CalendarEntry, time: string) => {
    const { recordId, collectionId, botId } = entry;
    const buttons: AlertButton[] = [];
    if (entry.editable && recordId) {
      if (entry.status !== "done")
        buttons.push({ text: t`Mark done`, onPress: () => finish.run(recordId) });
      buttons.push({
        text: t`Delete`,
        style: "destructive",
        onPress: () => remove.run(recordId),
      });
    }
    // Android shows three buttons at most, so the CRM comes only where nothing else needs the room.
    if (collectionId && hasLab(labs, "collections") && buttons.length < 2)
      buttons.push({
        text: t`Open in CRM`,
        onPress: () => {
          onLeave();
          router.push({ pathname: "/collections", params: { collectionId } });
        },
      });
    if (entry.source === "routine" && botId)
      buttons.push({ text: t`Open chat`, onPress: () => openChat(botId) });
    buttons.push({ text: t`Close`, style: "cancel" });
    Alert.alert(entry.title, [time, entry.notes].filter(Boolean).join("\n\n"), buttons, {
      cancelable: true,
    });
  };
}
