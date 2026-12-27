import { t } from "@lingui/core/macro";
import { AllowAllError } from "@rakazo/core";

// The 8 hours are ALLOW_ALL_HOURS, written out so each language can word them its own way.
export function allowAllLabel(): string {
  return t`Allow all for 8 hours`;
}

/** Whom it is for, and what still asks while it is on. */
export function allowAllNote(): string {
  return t`Only for this agent. Payments, deletes and server commands still ask.`;
}

/** Rounded up to whole minutes, so it never says there is no time left while there is some. */
export function allowAllTimeLeft(leftMs: number): string {
  const total = Math.ceil(leftMs / 60_000);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!hours) return t`${minutes} min left`;
  return minutes ? t`${hours} h ${minutes} min left` : t`${hours} h left`;
}

export function allowAllRunning(leftMs: number): string {
  const timeLeft = allowAllTimeLeft(leftMs);
  return t`Allowing all, ${timeLeft}`;
}

export function allowAllStopLabel(): string {
  return t`Stop allowing all`;
}

export function allowAllStartFailed(): string {
  return t`Could not turn on Allow all. Try again.`;
}

export function allowAllStopFailed(): string {
  return t`Could not stop it. Try again.`;
}

/** Why a press failed. `say` words an error the way the app does, `fallback` is the card's own. */
export function allowAllErrorText(
  error: unknown,
  say: (error: unknown, fallback: string) => string,
  fallback: string,
): string {
  if (!(error instanceof AllowAllError)) return say(error, fallback);
  if (error.step === "start") return say(error.cause, allowAllStartFailed());
  const reason = say(error.cause, fallback);
  return t`Allow all is on for 8 hours, but this answer did not go through. ${reason}`;
}
