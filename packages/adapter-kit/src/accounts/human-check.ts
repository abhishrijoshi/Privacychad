import type { AdapterDescriptor } from "../types.js";

/** What the check's own page loads and runs; the server adds the policy that allows only this. */
export interface HumanCheckPage {
  /** Origins the check loads scripts and frames from. */
  origins: readonly string[];
  /** The vendor's script. */
  scriptUrl: string;
  /**
   * Runs once `scriptUrl` has loaded. It draws the check in the element `check`, and calls the
   * page's `passed(token)`, `failed()`, `show()` when the person has something to do, and `hide()`.
   */
  setup: string;
}

/** Tells a person from a script when an account is made, for a deployment that turned it on. */
export interface HumanCheckProvider {
  describe(): AdapterDescriptor<{ humanCheck: true }>;
  page(options: { theme: "light" | "dark"; locale: string }): HumanCheckPage;
  /**
   * Whether `token` came from a check passed on this deployment's own page. Each token counts once.
   * Rejects with `HumanCheckUnavailableError` when the vendor gives no answer.
   */
  verify(token: string, signal?: AbortSignal): Promise<boolean>;
}

/** The vendor did not answer, so nothing is known about the person. */
export class HumanCheckUnavailableError extends Error {
  constructor(options?: ErrorOptions) {
    super("The human check is unavailable", options);
    this.name = "HumanCheckUnavailableError";
  }
}
