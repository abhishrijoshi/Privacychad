import type {
  ComputerActionRequest,
  ComputerObservation,
  ComputerRef,
  PageBrowserResult,
  ScreenCoverPattern,
} from "@rakazo/adapter-kit";
import { retry } from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
import { existingPseudonymMap, privacyMode } from "../../privacy/privacy-config.js";
import type { RunContext } from "../assembly/run-context.js";
import { screenshotWithheld } from "./run-screen-cover.prompt.js";

type Screen = Pick<RunContext, "runId" | "context"> & { deps: Pick<RunContext["deps"], "sandbox"> };

/** A page still drawing may show a detail after it was covered; a second look usually settles it. */
const RETRYABLE = new Set(["failed", "missed", "slow_page"]);

/** The screen may show a private detail; `reason` is a fixed word that holds none itself. */
class Uncovered extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/**
 * A screenshot for the model with the run's private details covered, or why there is none. The
 * image goes to the model's provider, so one that may show a real detail is never returned.
 */
export async function observeCovered(
  ctx: Screen,
  computer: ComputerRef,
): Promise<ComputerObservation | { error: string }> {
  const table = existingPseudonymMap(ctx.runId);
  // No table in this process (a restart, another worker, or an evicted run): the screen may still
  // show details from before, and nothing here knows what to cover. In strict mode no screenshot
  // goes out then; redact mode keeps today's behaviour so computer use still works there.
  if (!table && privacyMode() === "strict") {
    getLogger().info("privacy: a screenshot was withheld from the model", { reason: "no_table" });
    return { error: screenshotWithheld("no_table") };
  }
  const patterns = table?.coverPatterns() ?? [];
  if (!patterns.length) return ctx.deps.sandbox.observe(computer, ctx.context);
  try {
    return await retry(() => capture(ctx, computer, patterns), {
      attempts: 2,
      delayMs: 0,
      retryable: (error) => error instanceof Uncovered && RETRYABLE.has(error.reason),
      signal: ctx.context.signal,
    });
  } catch (error) {
    if (!(error instanceof Uncovered)) throw error;
    getLogger().info("privacy: a screenshot was withheld from the model", {
      reason: error.reason,
    });
    return { error: screenshotWithheld(error.reason) };
  }
}

async function capture(
  ctx: Screen,
  computer: ComputerRef,
  patterns: ScreenCoverPattern[],
): Promise<ComputerObservation> {
  const before = await page(ctx, computer, "cover", patterns);
  if (!before.ok) {
    // Frames before the one that failed may be covered already.
    await page(ctx, computer, "uncover", patterns);
    throw new Uncovered(before.reason ?? "failed");
  }
  let after: PageBrowserResult = { ok: false };
  let observation: ComputerObservation;
  try {
    observation = await ctx.deps.sandbox.observe(computer, ctx.context);
  } finally {
    after = await page(ctx, computer, "uncover", patterns);
  }
  if (!after.ok) throw new Uncovered(after.reason ?? "failed");
  if (after.missed !== false) throw new Uncovered("missed");
  return observation;
}

/** `sandbox.act`, with the screenshot it ends in covered; `withheld` says why there is none. */
export async function actCovered(
  ctx: Screen,
  computer: ComputerRef,
  request: ComputerActionRequest,
): Promise<{ completed: number; observation?: ComputerObservation; withheld?: string }> {
  const table = existingPseudonymMap(ctx.runId);
  const hides = Boolean(table?.coverPatterns().length) || (!table && privacyMode() === "strict");
  if (!hides || request.observe === false)
    return ctx.deps.sandbox.act(computer, request, ctx.context);
  const { completed } = await ctx.deps.sandbox.act(
    computer,
    { ...request, observe: false },
    ctx.context,
  );
  const observation = await observeCovered(ctx, computer);
  return "error" in observation
    ? { completed, withheld: observation.error }
    : { completed, observation };
}

async function page(
  ctx: Screen,
  computer: ComputerRef,
  command: "cover" | "uncover",
  patterns: ScreenCoverPattern[],
): Promise<PageBrowserResult> {
  try {
    return (
      (await ctx.deps.sandbox.pageBrowser?.(computer, { command, patterns }, ctx.context)) ?? {
        ok: false,
      }
    );
  } catch {
    return { ok: false };
  }
}
