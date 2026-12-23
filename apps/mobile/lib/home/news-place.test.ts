import * as SecureStore from "expo-secure-store";
import { expect, it } from "vitest";
import { newsPlaceFrom, newsPlacePreference } from "./news-place";

it("takes a typed town, tidied, and refuses what the server would refuse", () => {
  expect(newsPlaceFrom("  New   Delhi ")).toBe("New Delhi");
  expect(newsPlaceFrom(" a ")).toBeNull();
  expect(newsPlaceFrom("x".repeat(200))).toBeNull();
  expect(newsPlaceFrom(null)).toBeNull();
});

it("leaves nothing on the phone once the town is removed", async () => {
  await newsPlacePreference.set("Springfield");
  expect(await SecureStore.getItemAsync("rakazo.homeNewsPlace")).toBe("Springfield");
  await newsPlacePreference.set(null);
  expect(await SecureStore.getItemAsync("rakazo.homeNewsPlace")).toBeNull();
});
