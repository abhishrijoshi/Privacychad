import { bestEffort } from "@rakazo/logging";
import type Docker from "dockerode";

/**
 * A computer at its memory limit does not run out loudly: the kernel keeps reclaiming, Chromium
 * waits in uninterruptible sleep, and every page command times out as if the page were busy. The
 * supervisor reads the limit from outside the computer, which still answers then, so a page
 * command can say what is wrong and stop adding processes to a computer that has no room for them.
 */
const FULL_SHARE = 0.97;
/** Past this share a computer still works, but draws nothing it can do without. */
const NEAR_SHARE = 0.9;
/** A computer found full is read again before each page command for this long. */
const WATCH_AFTER_FULL_MS = 120_000;
const READING_TIMEOUT_MS = 2_000;

export type MemoryFull = { usedBytes: number; limitBytes: number };

const fullAt = new Map<string, number>();

type MemoryStats = {
  usage?: number;
  limit?: number;
  stats?: Record<string, number | undefined>;
};

/** Whether this reading is at the limit. Idle file cache is freed before anything stalls, so it is left out. */
export function memoryAtLimit(
  memory: MemoryStats | undefined,
  share = FULL_SHARE,
): MemoryFull | undefined {
  const limit = memory?.limit ?? 0;
  const idleFileCache = memory?.stats?.total_inactive_file ?? memory?.stats?.inactive_file ?? 0;
  const used = Math.max(0, (memory?.usage ?? 0) - idleFileCache);
  return limit > 0 && used >= limit * share ? { usedBytes: used, limitBytes: limit } : undefined;
}

async function readMemory(container: Docker.Container): Promise<MemoryStats | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stats = await bestEffort(
    "read a computer's memory",
    Promise.race([
      Promise.resolve().then(() => container.stats({ stream: false, "one-shot": true })),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("memory reading timed out")), READING_TIMEOUT_MS);
      }),
    ]),
  ).finally(() => clearTimeout(timer));
  return stats?.memory_stats;
}

/** Reads the computer's memory now. A reading that fails or takes too long counts as not full. */
export async function readMemoryFull(
  container: Docker.Container,
  now: () => number = Date.now,
): Promise<MemoryFull | undefined> {
  const full = memoryAtLimit(await readMemory(container));
  if (full) fullAt.set(container.id, now());
  else fullAt.delete(container.id);
  return full;
}

/**
 * Before a page command: only a computer found full in the last two minutes is read, so a healthy
 * one costs nothing, and a full one is answered without starting the page browser inside it.
 */
export async function stillFull(
  container: Docker.Container,
  now: () => number = Date.now,
): Promise<MemoryFull | undefined> {
  const at = fullAt.get(container.id);
  if (at === undefined) return undefined;
  if (now() - at > WATCH_AFTER_FULL_MS) {
    fullAt.delete(container.id);
    return undefined;
  }
  return readMemoryFull(container, now);
}

/**
 * Whether a computer is close enough to its limit that a picture of a background tab, which makes
 * Chromium draw the page and starts an image resize beside it, could tip it over.
 */
export async function memoryNearLimit(container: Docker.Container): Promise<boolean> {
  return memoryAtLimit(await readMemory(container), NEAR_SHARE) !== undefined;
}

const gigabytes = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);

/**
 * The page browser's answer when the computer is out of memory. `ran` says whether the command
 * started, so a step that may have happened is marked uncertain. The text names no page.
 */
export function outOfMemoryAnswer(full: MemoryFull, command: string, ran: boolean) {
  const uncertain = command === "act" && ran;
  return {
    ok: false,
    reason: "out_of_memory",
    uncertain,
    error: `This computer is out of memory (${gigabytes(full.usedBytes)} of ${gigabytes(
      full.limitBytes,
    )} GB in use), so its browser has stalled${ran ? "" : " and nothing was done"}. ${
      uncertain ? "The step may or may not have happened: check the page once it answers. " : ""
    }Do not retry right away: wait about a minute, stop any command you started that may still be running, and close tabs you opened and no longer need. Tell the user this computer ran out of memory; if it keeps happening, it needs a higher memory limit.`,
  };
}
