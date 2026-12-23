import { useSyncExternalStore } from "react";
import type { StoredPreference } from "./stored-preference";
import { createStoredPreference } from "./stored-preference";
import type { AppDesign } from "./ui-design";
import { designStorageKey, uiDesignPreference } from "./ui-design";

/**
 * A preference each design keeps for itself. It reads as the value of the design in use, and its
 * subscribers hear about a switch between designs as well as a change to the value.
 */
export function createDesignPreference<T extends string>({
  key,
  parse,
}: {
  key: string;
  /** Receives null when the design has nothing saved, so it also decides each design's default. */
  parse: (raw: string | null, design: AppDesign) => T;
}): StoredPreference<T> {
  const forDesign = (design: AppDesign) =>
    createStoredPreference<T>({
      key: designStorageKey(key, design),
      parse: (raw) => parse(raw, design),
      serialize: (value) => value,
    });
  const saved = { home: forDesign("home"), classic: forDesign("classic") };
  const inUse = () => saved[uiDesignPreference.get()];

  const get = () => inUse().get();
  const subscribe = (listener: () => void) => {
    const stops = [uiDesignPreference, saved.home, saved.classic].map((part) =>
      part.subscribe(listener),
    );
    return () => {
      for (const stop of stops) stop();
    };
  };
  return {
    get,
    set: (value) => inUse().set(value),
    subscribe,
    use: () => useSyncExternalStore(subscribe, get, get),
  };
}
