import { HOME_NEWS_PLACE_MAX_LENGTH } from "@rakazo/contracts";
import { createStoredPreference } from "../lib/preferences/stored-preference";

/** The town the person typed for local news, kept in this browser only. Empty until they do. */
export const homeNewsPlace = createStoredPreference<string>({
  key: "rakazo.homeNewsPlace",
  parse: (raw) => raw?.trim().slice(0, HOME_NEWS_PLACE_MAX_LENGTH) ?? "",
  serialize: (value) => value || null,
});

const openings = createStoredPreference<number>({
  key: "rakazo.homeNewsOpening",
  parse: (raw) => {
    const count = Number(raw);
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
  },
  serialize: String,
});

let thisOpening: number | undefined;

/** Counts page loads, so each time the app opens the news moves on to its next lines. */
export function newsOpening(): number {
  if (thisOpening === undefined) {
    thisOpening = openings.get();
    openings.set(thisOpening + 1);
  }
  return thisOpening;
}
