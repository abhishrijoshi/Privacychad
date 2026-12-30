import type { HumanCheckMessage } from "@rakazo/contracts";

/** How long a check that needs nothing from the person may take. */
const QUIET_TIMEOUT_MS = 15_000;
/** Once it shows a box, the person has this long to press it. */
const SHOWN_TIMEOUT_MS = 120_000;

/**
 * The sign-up check's tokens, from the page that runs it. Each works once and is handed out once,
 * so after one is used the next `take` loads the page again.
 */
export class HumanCheckTokens {
  private token: string | undefined;
  private stale = false;
  private waiting: ((token: string | null) => void) | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly reload: () => void) {}

  receive(message: HumanCheckMessage): void {
    if (message.state === "passed") {
      this.stale = false;
      if (this.waiting) this.finish(message.token);
      else this.token = message.token;
    } else if (message.state === "failed") {
      this.finish(null);
      this.token = undefined;
      this.stale = true;
    } else if (message.state === "shown" && this.waiting) this.wait(SHOWN_TIMEOUT_MS);
  }

  /** The next unused token, or null when the check failed or did not answer in time. */
  take(): Promise<string | null> {
    this.finish(null);
    if (this.stale) {
      this.stale = false;
      this.token = undefined;
      this.reload();
    }
    const { token } = this;
    if (token) {
      this.token = undefined;
      this.stale = true;
      return Promise.resolve(token);
    }
    return new Promise((resolve) => {
      this.waiting = resolve;
      this.wait(QUIET_TIMEOUT_MS);
    });
  }

  /** Ends a wait whose form has closed. */
  stop(): void {
    this.finish(null);
  }

  private wait(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish(null), ms);
  }

  private finish(token: string | null): void {
    clearTimeout(this.timer);
    const { waiting } = this;
    this.waiting = undefined;
    if (!waiting) return;
    this.stale = true;
    waiting(token);
  }
}
