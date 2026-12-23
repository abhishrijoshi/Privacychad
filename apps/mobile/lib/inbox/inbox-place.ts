import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";

let offset = 0;

/**
 * Where the chat list was left. On a wide window the Today design shows it in two places, its
 * Chats tab and beside an open chat, and both read as one list.
 */
export const inboxPlace = () => offset;

export function rememberInboxPlace(event: NativeSyntheticEvent<NativeScrollEvent>) {
  offset = event.nativeEvent.contentOffset.y;
}
