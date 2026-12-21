/**
 * Saved scripts: a bot that keeps doing the same task saves a script for it on its own computer,
 * so later runs call one command instead of the model redoing every step. Only repeated tasks
 * qualify: a scheduled task, or the same kind of request three or more times in seven days.
 * A script runs through the bot's normal shell tool, so Network access, the privacy guard and
 * every approval rule still apply. Three failures in a row turn it off until it is saved again.
 */

export const SCRIPTS_FOLDER = ".privacychad/scripts";
export const REPEAT_WINDOW_DAYS = 7;
export const REPEAT_MIN_RUNS = 3;
export const REPEAT_SIMILARITY = 0.5;
export const MAX_FAILURES = 3;
export const MAX_SCRIPT_BYTES = 64 * 1024;
export const MAX_SCRIPTS_PER_BOT = 50;
const MAX_INPUTS = 10;

export type ScriptLanguage = "bash" | "python";
export type ScriptReason = "routine" | "repeated";

export interface ScriptInput {
  name: string;
  description: string;
}

export interface SaveScriptArgs {
  name: string;
  description: string;
  language: ScriptLanguage;
  script: string;
  inputs: ScriptInput[];
}

/** A file-safe name: lower case letters, digits and hyphens, at most 48. */
export function scriptSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}

export function scriptPath(name: string, language: ScriptLanguage): string {
  return `${SCRIPTS_FOLDER}/${scriptSlug(name)}.${language === "python" ? "py" : "sh"}`;
}

/** The command a bot types to run a script with its inputs, each quoted for the shell. */
export function scriptCommand(path: string, language: ScriptLanguage, values: string[]): string {
  const quoted = values.map((value) => `'${value.replace(/'/g, `'\\''`)}'`);
  return [language === "python" ? "python3" : "bash", `~/${path}`, ...quoted].join(" ");
}

export function parseSaveScriptArgs(
  args: Record<string, unknown>,
): SaveScriptArgs | { error: string } {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  const description = typeof args.description === "string" ? args.description.trim() : "";
  const script = typeof args.script === "string" ? args.script : "";
  const language = args.language === "python" ? "python" : "bash";
  if (!scriptSlug(name)) return { error: "Give the script a short name with letters or digits." };
  if (!description) return { error: "Say in one line what the script does and when to use it." };
  if (!script.trim()) return { error: "The script is empty." };
  if (new TextEncoder().encode(script).length > MAX_SCRIPT_BYTES) {
    return { error: `Keep the script under ${MAX_SCRIPT_BYTES / 1024} KB.` };
  }
  const rawInputs = Array.isArray(args.inputs) ? args.inputs : [];
  if (rawInputs.length > MAX_INPUTS)
    return { error: `A script takes at most ${MAX_INPUTS} inputs.` };
  const inputs: ScriptInput[] = [];
  for (const raw of rawInputs) {
    const input = raw as Record<string, unknown> | null;
    const inputName = typeof input?.name === "string" ? input.name.trim() : "";
    if (!inputName) return { error: "Each input needs a name." };
    inputs.push({
      name: inputName.slice(0, 64),
      description: typeof input?.description === "string" ? input.description.slice(0, 200) : "",
    });
  }
  return {
    name: name.slice(0, 80),
    description: description.slice(0, 300),
    language,
    script,
    inputs,
  };
}

/** Share of words the two requests have in common, from their search tokens (0 to 1). */
export function requestSimilarity(a: readonly number[], b: readonly number[]): number {
  const left = new Set(a);
  const right = new Set(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared / (left.size + right.size - shared);
}

interface RepeatRun {
  id: string;
  routineId: string | null;
  botId: string;
  userId: string;
  sourceMessageId: string | null;
}

export interface RepeatReader {
  run: {
    findMany(args: {
      where: {
        botId: string;
        userId: string;
        createdAt: { gte: Date };
        sourceMessageId: { not: null };
      };
      select: { id: true; sourceMessage: { select: { searchTokens: true } } };
      take: number;
      orderBy: { createdAt: "desc" };
    }): PromiseLike<{ id: string; sourceMessage: { searchTokens: number[] } | null }[]>;
  };
  message: {
    findUnique(args: {
      where: { id: string };
      select: { searchTokens: true };
    }): PromiseLike<{ searchTokens: number[] } | null>;
  };
}

/**
 * Why this run may save a script, or undefined when the task is not a repeated one. Only the
 * stored search tokens of the person's own requests are compared, never their text.
 */
export async function repeatedTaskReason(
  prisma: RepeatReader,
  run: RepeatRun,
  now: Date = new Date(),
): Promise<ScriptReason | undefined> {
  return (await repeatedTaskMatch(prisma, run, now))?.reason;
}

/** As repeatedTaskReason, with the latest earlier run of the same kind when there is one. */
export async function repeatedTaskMatch(
  prisma: RepeatReader,
  run: RepeatRun,
  now: Date = new Date(),
): Promise<{ reason: ScriptReason; previousRunId?: string } | undefined> {
  if (run.routineId) return { reason: "routine" };
  if (!run.sourceMessageId) return undefined;
  const current = await prisma.message.findUnique({
    where: { id: run.sourceMessageId },
    select: { searchTokens: true },
  });
  if (!current || current.searchTokens.length === 0) return undefined;
  const since = new Date(now.getTime() - REPEAT_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const recent = await prisma.run.findMany({
    where: {
      botId: run.botId,
      userId: run.userId,
      createdAt: { gte: since },
      sourceMessageId: { not: null },
    },
    select: { id: true, sourceMessage: { select: { searchTokens: true } } },
    take: 200,
    orderBy: { createdAt: "desc" },
  });
  let similar = 1;
  let previousRunId: string | undefined;
  for (const other of recent) {
    if (other.id === run.id || !other.sourceMessage) continue;
    if (
      requestSimilarity(current.searchTokens, other.sourceMessage.searchTokens) >= REPEAT_SIMILARITY
    ) {
      similar += 1;
      previousRunId ??= other.id;
    }
    if (similar >= REPEAT_MIN_RUNS) return { reason: "repeated", previousRunId };
  }
  return undefined;
}

/**
 * The saved script a shell command runs, by its path under the scripts folder, so the command's
 * outcome can be counted against it. Undefined for any other command.
 */
export function scriptRunBy(command: string): string | undefined {
  const match = command.match(
    /(?:^|[\s;&|(])(?:bash|sh|python3?)\s+(?:~\/|\$HOME\/|\/home\/[a-z_][a-z0-9_-]*\/)?(\.privacychad\/scripts\/[a-z0-9-]+\.(?:sh|py))(?=$|[\s;&|)])/,
  );
  return match?.[1];
}

/** The counters after a run: a success resets failures, the third failure in a row turns it off. */
export function afterScriptRun(
  state: { runs: number; failures: number },
  exitCode: number,
  now: Date = new Date(),
) {
  const failed = exitCode !== 0;
  const failures = failed ? state.failures + 1 : 0;
  // Only the exit code is kept: the output can hold the person's data and stays in the chat.
  return {
    runs: state.runs + 1,
    failures,
    lastRunAt: now,
    lastError: failed ? `exited with ${exitCode}` : null,
    ...(failures >= MAX_FAILURES ? { enabled: false } : {}),
  };
}

export interface ScriptListItem {
  id: string;
  name: string;
  description: string;
  language: string;
  path: string;
  inputs: unknown;
  reason: string;
  enabled: boolean;
  runs: number;
  failures: number;
  lastRunAt: Date | null;
  lastError: string | null;
  createdAt: Date;
}

/** How the bot sees its saved scripts: what each does and the exact command to run it. */
export function scriptsForModel(scripts: readonly ScriptListItem[]) {
  return scripts.map((script) => {
    const inputs = Array.isArray(script.inputs) ? (script.inputs as ScriptInput[]) : [];
    return {
      name: script.name,
      description: script.description,
      enabled: script.enabled,
      run: script.enabled
        ? scriptCommand(
            script.path,
            script.language === "python" ? "python" : "bash",
            inputs.map((input) => `<${input.name}>`),
          )
        : undefined,
      inputs,
      ...(script.enabled
        ? {}
        : { note: "Turned off after failing three times in a row. Fix it and save it again." }),
      ...(script.lastError && script.failures > 0 ? { lastError: script.lastError } : {}),
    };
  });
}
