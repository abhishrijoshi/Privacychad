import {
  OUT_OF_MEMORY_ADVICE,
  OUT_OF_MEMORY_REASON,
} from "../../computers/screens/computer-screens.js";

/** Why the model got no screenshot, and what to do instead. */
export function screenshotWithheld(reason: string | undefined): string {
  // Nothing uncovered goes to the model here either; the stall is named so the bot stops retrying.
  if (reason === OUT_OF_MEMORY_REASON)
    return `No screenshot: this computer is out of memory, so its browser has stalled and private details on the screen could not be covered. ${OUT_OF_MEMORY_ADVICE}`;
  const because =
    reason === "other_window"
      ? "a window other than the browser is open, and private details in it cannot be covered"
      : reason === "menu"
        ? "an open dropdown or menu is showing, and private details in it cannot be covered"
        : reason === "document"
          ? "the page shows a document whose private details cannot be covered"
          : reason === "address_bar"
            ? "the page's address or title holds a private detail"
            : reason === "no_table"
              ? "this worker does not have the run's private details, so it cannot cover them"
              : "private details on the screen could not be covered";
  return `No screenshot: ${because}. Work from browser_snapshot and browser_act instead; they show and type private details as stand-ins. Do not retry the screenshot unless the screen changed.`;
}
