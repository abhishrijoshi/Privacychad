type WaitingFeature =
  /** Pages that read and change lists, and pages shared with everyone in a Space. */
  | "small_apps"
  /** `emit_event`, and routines that start when another bot publishes an event. */
  | "space_events"
  /** Copying Chrome sign-ins to bot computers. Also needs BROWSER_SYNC_ENABLED=true. */
  | "browser_sync"
  /** Starting in the chat that was open last instead of on the home screen. */
  | "reopen_last_chat"
  /** Chats of every signed-in account together in the phone's inbox. */
  | "all_accounts_inbox"
  /** A bot answering a person's own Telegram chats. Also needs TELEGRAM_BUSINESS_MODE=on. */
  | "telegram_business"
  /** Caura as an outside memory service. */
  | "caura_memory"
  /** Sending copies of a bot's saved notes to the outside memory service. */
  | "memory_note_copies"
  /** Paying through Apple on iPhone. Also needs APP_STORE_BILLING_CONFIG. */
  | "app_store_billing"
  /** Tagging teammates with @ in a single-bot chat the whole Space shares. */
  | "mention_teammates";

/**
 * Finished features that wait for the owner's choice. While a name is listed no screen shows the
 * feature, bots are not told about it and the server refuses it. Delete the name to switch it on.
 */
export const WAITING_FEATURES = new Set<WaitingFeature>([
  "small_apps",
  "space_events",
  "browser_sync",
  "reopen_last_chat",
  "all_accounts_inbox",
  "telegram_business",
  "caura_memory",
  "memory_note_copies",
  "app_store_billing",
  "mention_teammates",
]);

export const featureOn = (feature: WaitingFeature): boolean => !WAITING_FEATURES.has(feature);
