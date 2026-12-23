import { useSyncExternalStore } from "react";

/** Less than this is the browser's own bars sliding away, not a keyboard. */
const KEYBOARD_MIN_PX = 150;

function subscribe(listener: () => void) {
  const viewport = window.visualViewport;
  viewport?.addEventListener("resize", listener);
  return () => viewport?.removeEventListener("resize", listener);
}

function keyboardOpen() {
  const viewport = window.visualViewport;
  // Pinching in shrinks the viewport too, so its scale is taken back out.
  return Boolean(
    viewport && window.innerHeight - viewport.height * viewport.scale > KEYBOARD_MIN_PX,
  );
}

/** Whether a touch keyboard covers the bottom of the page. */
export function useKeyboardOpen(): boolean {
  return useSyncExternalStore(subscribe, keyboardOpen, () => false);
}
