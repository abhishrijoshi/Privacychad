import { useSyncExternalStore } from "react";

/** From here the full menu, the list and Review fit side by side. home.css uses the same width. */
const WIDE = "(min-width: 68.75rem)";

function query() {
  return typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null;
}

function subscribe(listener: () => void) {
  const media = query();
  media?.addEventListener("change", listener);
  return () => media?.removeEventListener("change", listener);
}

export function useWideWindow(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => query()?.matches ?? false,
    () => false,
  );
}
