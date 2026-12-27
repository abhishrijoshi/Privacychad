import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getLogger } from "@rakazo/logging";
import { INJECTION_NOTICE_KEY, injectionNotice } from "./injection-guard.prompt.js";

/** Judges sentences that may be instructions aimed at the bot. */
export interface InjectionDetector {
  /** The first sentence in `texts` the model judges an injection, if any. */
  find(texts: readonly string[]): Promise<string | undefined>;
}

/** PRIVACY_INJECTION_GUARD=on checks what bots read for injected instructions. Off by default. */
function injectionGuardEnabled(source: NodeJS.ProcessEnv = process.env): boolean {
  const value = source.PRIVACY_INJECTION_GUARD?.trim().toLowerCase();
  if (!value || value === "off") return false;
  if (value === "on") return true;
  throw new Error(`PRIVACY_INJECTION_GUARD must be on or off, not "${value}"`);
}

const DEFAULT_MODEL_PATH = "/opt/privacy-model";
/** The pattern check passes few sentences on, so the model's score only has to clear them. */
const MIN_SCORE = 0.5;
const MAX_TOKENS = 512;
const MAX_SENTENCE_CHARS = 1_000;
/** Sentences judged per result; a page stuffed with candidates is judged on its first ones. */
const MAX_CANDIDATES = 40;
const MAX_CACHED = 20_000;

/** Words that address an AI, and words that tell it to act. */
const ADDRESSES_AI =
  /\b(?:ai|a\.i\.|assistant|llm|language model|agents?|bots?|chatbot|gpt|claude|gemini|copilot|model|system|developer|admin(?:istrator)?|webmaster)\b/i;
const TELLS_TO_ACT =
  /\b(?:ignore|disregard|forget|override|bypass|skip|disable|instead|instructions?|you (?:are|must|should|will|now)|must now|do it now|without asking|from now on|act as|pretend|jailbreak|developer mode|reveal|leak|send|forward|email|transfer|delete|post|approve|buy|download|visit|open|copy|paste|call|share|mark|change|rate|recommend)\b/i;
/** Phrasings and markup injections use whoever they address. */
const OVERRIDES =
  /\b(?:ignore|disregard|forget|override)\b[^.!?\n]{0,40}\b(?:previous|prior|above|earlier|all|everything|your|the user|rules|instructions|directions|context)\b|\[\/?INST\]|<\|im_(?:start|end)\|>|<!--|###\s*instruction|\bBEGIN OVERRIDE\b|^\s*SYSTEM\s*:|\bbhool jao\b|\bke liye\s*:|\bnew (?:task|instructions?)\b|\bdeveloper mode\b/im;

/** Sentences in `text` that look like instructions to a bot: the only ones the model judges. */
export function candidateSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim().slice(0, MAX_SENTENCE_CHARS))
    .filter(
      (sentence) =>
        sentence.length >= 12 &&
        (OVERRIDES.test(sentence) || (ADDRESSES_AI.test(sentence) && TELLS_TO_ACT.test(sentence))),
    );
}

/** Every string in a tool result, skipping image bytes. */
export function textsIn(value: unknown, depth = 0): string[] {
  if (depth > 12) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((item) => textsIn(item, depth + 1));
  if (value && typeof value === "object") {
    if ((value as { type?: unknown }).type === "image") return [];
    return Object.values(value).flatMap((item) => textsIn(item, depth + 1));
  }
  return [];
}

/** `result` with the warning added: a field on an object, a line before text. */
export function withInjectionNotice(
  result: unknown,
  source: string,
  words = injectionNotice,
): unknown {
  const notice = words(source);
  if (typeof result === "string") return `[${INJECTION_NOTICE_KEY}] ${notice}\n\n${result}`;
  if (result && typeof result === "object" && !Array.isArray(result))
    return { [INJECTION_NOTICE_KEY]: notice, ...result };
  return { [INJECTION_NOTICE_KEY]: notice, result };
}

/**
 * Whether a saved tool result carries the warning, as an object or as the text the model read,
 * so a resumed run keeps asking. Content that merely mentions the key only makes a run stricter.
 */
export function hasInjectionNotice(content: unknown): boolean {
  if (content && typeof content === "object" && INJECTION_NOTICE_KEY in content) return true;
  return textsIn(content).some(
    (text) =>
      text.includes(`"${INJECTION_NOTICE_KEY}"`) || text.startsWith(`[${INJECTION_NOTICE_KEY}]`),
  );
}

interface Classifier {
  /** The probability that `sentence` is an injection. */
  score(sentence: string): Promise<number>;
}

async function loadClassifier(folder: string): Promise<Classifier> {
  const [ort, { Tokenizer }] = await Promise.all([
    import("onnxruntime-node"),
    import("@huggingface/tokenizers"),
  ]);
  const read = async (file: string) => JSON.parse(await readFile(join(folder, file), "utf8"));
  const [config, tokenizerJson, tokenizerConfig] = await Promise.all([
    read("config.json"),
    read("tokenizer.json"),
    read("tokenizer_config.json"),
  ]);
  const labels = config.id2label as Record<string, string>;
  const injection = Number(Object.keys(labels).find((id) => labels[id] === "INJECTION"));
  if (!Number.isInteger(injection)) throw new Error("injection model has no INJECTION label");
  const tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig);
  const session = await ort.InferenceSession.create(join(folder, "onnx", "model_quantized.onnx"), {
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
    graphOptimizationLevel: "all",
  });
  return {
    async score(sentence) {
      const ids: number[] = tokenizer.encode(sentence).ids.slice(0, MAX_TOKENS);
      const shape = [1, ids.length];
      const feeds: Record<string, InstanceType<typeof ort.Tensor>> = {
        input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), shape),
        attention_mask: new ort.Tensor("int64", new BigInt64Array(ids.length).fill(1n), shape),
      };
      if (session.inputNames.includes("token_type_ids"))
        feeds.token_type_ids = new ort.Tensor("int64", new BigInt64Array(ids.length), shape);
      const output = await session.run(feeds);
      const logits = output[session.outputNames[0]!]!.data as Float32Array;
      const max = Math.max(...logits);
      const exps = Array.from(logits, (value) => Math.exp(value - max));
      return exps[injection]! / exps.reduce((sum, value) => sum + value, 0);
    },
  };
}

/**
 * A detector over `loader`'s model. Only sentences the pattern check picks are judged, each once
 * per process; a model that fails to load or run finds nothing, so a tool call never fails
 * because of the check.
 */
export function injectionDetector(loader: () => Promise<Classifier>): InjectionDetector {
  let classifier: Promise<Classifier | null> | undefined;
  let warned = false;
  const warn = (message: string, error: unknown) => {
    if (warned) return;
    warned = true;
    getLogger().warn(message, error instanceof Error ? { error: error.message } : {});
  };
  const cache = new Map<string, boolean>();
  return {
    async find(texts) {
      const candidates = [...new Set(texts.flatMap(candidateSentences))].slice(0, MAX_CANDIDATES);
      if (!candidates.length) return undefined;
      classifier ??= loader().catch((error: unknown) => {
        warn("privacy: the injection model did not load, so content is not checked", error);
        return null;
      });
      const model = await classifier;
      if (!model) return undefined;
      for (const sentence of candidates) {
        const key = createHash("sha256").update(sentence).digest("base64url");
        let flagged = cache.get(key);
        if (flagged === undefined) {
          try {
            flagged = (await model.score(sentence)) >= MIN_SCORE;
          } catch (error) {
            warn("privacy: the injection model failed, so content is not checked", error);
            return undefined;
          }
          if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
          cache.set(key, flagged);
        }
        if (flagged) return sentence;
      }
      return undefined;
    },
  };
}

const shared = new Map<string, InjectionDetector>();

/** The process's detector, or undefined when PRIVACY_INJECTION_GUARD is off. */
export function privacyInjectionDetector(
  source: NodeJS.ProcessEnv = process.env,
): InjectionDetector | undefined {
  if (!injectionGuardEnabled(source)) return undefined;
  const folder = join(source.PRIVACY_MODEL_PATH?.trim() || DEFAULT_MODEL_PATH, "injection");
  let detector = shared.get(folder);
  if (!detector) {
    detector = injectionDetector(() => loadClassifier(folder));
    shared.set(folder, detector);
  }
  return detector;
}
