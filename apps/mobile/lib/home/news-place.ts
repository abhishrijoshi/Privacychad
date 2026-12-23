import { HomeNewsInput } from "@rakazo/contracts";
import { createDevicePreference } from "../preferences/device-preference";

/** The place as the server takes it, or null when what was typed is too short or too long. */
export function newsPlaceFrom(typed: string | null): string | null {
  const parsed = HomeNewsInput.safeParse({ place: (typed ?? "").replace(/\s+/g, " ") });
  return parsed.success ? parsed.data.place : null;
}

/** The town the person typed for Today's news. Null until they add one, and after they remove it. */
export const newsPlacePreference = createDevicePreference<string | null>({
  key: "rakazo.homeNewsPlace",
  parse: newsPlaceFrom,
  serialize: (value) => value,
});
