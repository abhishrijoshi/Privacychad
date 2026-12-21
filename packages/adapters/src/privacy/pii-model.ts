import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getLogger } from "@rakazo/logging";
import type { LearnedDetail } from "./pii-detect.js";
import { privacyMode } from "./privacy-config.js";
import { isPublicPlace } from "./public-places.js";

/** Finds people and specific places in text the user wrote. */
export interface EntityDetector {
  find(texts: readonly string[]): Promise<LearnedDetail[]>;
}

/** PRIVACY_MODEL=on runs the local name and place detector before each model call. Off by default. */
export function privacyModelEnabled(source: NodeJS.ProcessEnv = process.env): boolean {
  const value = source.PRIVACY_MODEL?.trim().toLowerCase();
  if (!value || value === "off") return false;
  if (value === "on") return true;
  throw new Error(`PRIVACY_MODEL must be on or off, not "${value}"`);
}

const DEFAULT_MODEL_PATH = "/opt/privacy-model";
/** Tokens per window, under the model's 512 with room for its start and end markers. */
const WINDOW_TOKENS = 384;
/** Words a window repeats from the one before, so a name on the boundary is seen whole. */
const WINDOW_OVERLAP_WORDS = 16;
const MIN_SCORE = 0.5;
/** New text checked per model call; past it, or past the time limit, the rules still run. */
const MAX_CHARS_PER_CALL = 200_000;
const MAX_MS_PER_CALL = 3_000;
const MAX_CACHED_TEXTS = 20_000;
const MAX_CACHED_WORDS = 50_000;

interface Word {
  text: string;
  start: number;
  end: number;
}

interface Ner {
  tokenIds(word: string): number[];
  /** For each word, its label and confidence, read at the word's first token. */
  label(ids: number[][]): Promise<Array<{ label: string; score: number }>>;
}

const WORD = /[\p{L}\p{M}\p{N}]+|[^\s\p{L}\p{M}\p{N}]/gu;

function wordsOf(text: string): Word[] {
  return [...text.matchAll(WORD)].map((match) => ({
    text: match[0],
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
}

/** Greetings, titles and pronouns the model sometimes tags as a person on their own. */
const NOT_NAMES = new Set([
  "i",
  "me",
  "my",
  "dear",
  "hi",
  "hello",
  "hey",
  "mr",
  "mrs",
  "ms",
  "dr",
  "sir",
  "madam",
  "god",
]);

function keep(kind: "PER" | "LOC", value: string): LearnedDetail | undefined {
  if (value.length < 2 || !/\p{L}/u.test(value)) return undefined;
  if (kind === "PER")
    return NOT_NAMES.has(value.toLowerCase()) ? undefined : { kind: "name", value };
  return isPublicPlace(value) ? undefined : { kind: "place", value };
}

/** The people and fine-grained places in `text`, from labels per word. */
async function entitiesIn(ner: Ner, text: string): Promise<LearnedDetail[]> {
  const words = wordsOf(text);
  const ids = words.map((word) => ner.tokenIds(word.text));
  const labels: Array<{ label: string; score: number } | undefined> = [];
  for (let start = 0; start < words.length; ) {
    let end = start;
    let tokens = 0;
    while (end < words.length && (end === start || tokens + ids[end]!.length <= WINDOW_TOKENS)) {
      tokens += ids[end]!.length;
      end += 1;
    }
    const window = await ner.label(ids.slice(start, end));
    // A word two windows share keeps the first window's reading.
    window.forEach((reading, index) => {
      labels[start + index] ??= reading;
    });
    if (end >= words.length) break;
    start = Math.max(start + 1, end - WINDOW_OVERLAP_WORDS);
  }
  const found: LearnedDetail[] = [];
  let open: { kind: "PER" | "LOC"; from: number; to: number; score: number } | undefined;
  const close = () => {
    if (open && open.score >= MIN_SCORE) {
      const detail = keep(open.kind, text.slice(words[open.from]!.start, words[open.to]!.end));
      if (detail) found.push(detail);
    }
    open = undefined;
  };
  for (const [index, reading] of labels.entries()) {
    const [tag, kind] = (reading?.label ?? "O").split("-") as [string, string | undefined];
    if (kind !== "PER" && kind !== "LOC") close();
    else if (tag === "I" && open?.kind === kind && open.to === index - 1) {
      open.to = index;
      open.score = Math.min(open.score, reading!.score);
    } else {
      close();
      open = { kind, from: index, to: index, score: reading!.score };
    }
  }
  close();
  return found;
}

async function loadNer(folder: string): Promise<Ner> {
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
  const tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig);
  const labels = config.id2label as Record<string, string>;
  const cls = tokenizer.token_to_id("[CLS]");
  const sep = tokenizer.token_to_id("[SEP]");
  const unknown = tokenizer.token_to_id("[UNK]") ?? 0;
  if (cls === undefined || sep === undefined)
    throw new Error("privacy model tokenizer has no [CLS] or [SEP]");
  // Two threads leave the rest of the machine to the app and its computers.
  const session = await ort.InferenceSession.create(join(folder, "onnx", "model_quantized.onnx"), {
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
    graphOptimizationLevel: "all",
  });
  const tokenCache = new Map<string, number[]>();
  return {
    tokenIds(word) {
      const cached = tokenCache.get(word);
      if (cached) return cached;
      const tokens: string[] = tokenizer.tokenize(word, { add_special_tokens: false });
      const ids = tokens.map((token) => tokenizer.token_to_id(token) ?? unknown);
      if (tokenCache.size >= MAX_CACHED_WORDS) tokenCache.clear();
      tokenCache.set(word, ids.length ? ids : [unknown]);
      return tokenCache.get(word)!;
    },
    async label(words) {
      const sequence = [cls, ...words.flat(), sep];
      const firstToken: number[] = [];
      let position = 1;
      for (const word of words) {
        firstToken.push(position);
        position += word.length;
      }
      const shape = [1, sequence.length];
      const feeds: Record<string, InstanceType<typeof ort.Tensor>> = {
        input_ids: new ort.Tensor("int64", BigInt64Array.from(sequence, BigInt), shape),
        attention_mask: new ort.Tensor("int64", new BigInt64Array(sequence.length).fill(1n), shape),
      };
      if (session.inputNames.includes("token_type_ids"))
        feeds.token_type_ids = new ort.Tensor("int64", new BigInt64Array(sequence.length), shape);
      const output = await session.run(feeds);
      const logits = output[session.outputNames[0]!]!.data as Float32Array;
      const width = Object.keys(labels).length;
      return firstToken.map((at) => {
        const row = logits.subarray(at * width, at * width + width);
        let best = 0;
        for (let index = 1; index < width; index++) if (row[index]! > row[best]!) best = index;
        let sum = 0;
        for (const value of row) sum += Math.exp(value - row[best]!);
        return { label: labels[String(best)] ?? "O", score: 1 / sum };
      });
    },
  };
}

/**
 * A detector over `loader`'s model. Each text is checked once per process, a call stops taking
 * new text past its size or time budget, and a model that fails to load or run leaves the rules
 * to work alone: a model call never fails because of the detector.
 */
export function entityDetector(
  loader: () => Promise<Ner>,
  limits: { maxChars?: number; maxMs?: number } = {},
): EntityDetector {
  let ner: Promise<Ner | null> | undefined;
  let warned = false;
  const warn = (message: string, error?: unknown) => {
    if (warned) return;
    warned = true;
    getLogger().warn(message, error instanceof Error ? { error: error.message } : {});
  };
  const cache = new Map<string, LearnedDetail[]>();
  return {
    async find(texts) {
      ner ??= loader().catch((error: unknown) => {
        warn("privacy: the detection model did not load, so only the rules hide details", error);
        return null;
      });
      const model = await ner;
      if (!model) {
        if (privacyMode() === "strict") throw new PrivacyCheckUnavailable();
        return [];
      }
      const deadline = Date.now() + (limits.maxMs ?? MAX_MS_PER_CALL);
      let budget = limits.maxChars ?? MAX_CHARS_PER_CALL;
      const found: LearnedDetail[] = [];
      for (const text of new Set(texts)) {
        if (!text.trim()) continue;
        const key = createHash("sha256").update(text).digest("base64url");
        let details = cache.get(key);
        if (!details) {
          if (Date.now() > deadline || text.length > budget) {
            warn("privacy: the detection model skipped text over its budget; the rules still ran");
            continue;
          }
          budget -= text.length;
          try {
            details = await entitiesIn(model, text);
          } catch (error) {
            warn("privacy: the detection model failed, so only the rules hide details", error);
            if (privacyMode() === "strict") throw new PrivacyCheckUnavailable();
            continue;
          }
          if (cache.size >= MAX_CACHED_TEXTS) cache.delete(cache.keys().next().value!);
          cache.set(key, details);
        }
        found.push(...details);
      }
      return found;
    },
  };
}

/**
 * Whether `text` is typed in lowercase: almost no word starts with a capital. The cased model
 * finds names by their capitals, so it misses these, and the uncased one reads them instead.
 */
function typedInLowercase(text: string): boolean {
  const words = text.match(/\p{L}+/gu) ?? [];
  if (!words.length) return false;
  const capitalised = words.filter((word) => /^\p{Lu}/u.test(word)).length;
  return capitalised / words.length < 0.1;
}

/** Sends each text to the model that reads its casing. */
function routedDetector(cased: EntityDetector, uncased: EntityDetector): EntityDetector {
  return {
    async find(texts) {
      const lower = texts.filter(typedInLowercase);
      const rest = texts.filter((text) => !typedInLowercase(text));
      const [fromLower, fromRest] = await Promise.all([
        lower.length ? uncased.find(lower) : [],
        rest.length ? cased.find(rest) : [],
      ]);
      return [...fromRest, ...fromLower];
    },
  };
}

const shared = new Map<string, EntityDetector>();

/** The process's detector, or undefined when PRIVACY_MODEL is off. */
export function privacyDetector(
  source: NodeJS.ProcessEnv = process.env,
): EntityDetector | undefined {
  if (!privacyModelEnabled(source)) return undefined;
  const folder = source.PRIVACY_MODEL_PATH?.trim() || DEFAULT_MODEL_PATH;
  let detector = shared.get(folder);
  if (!detector) {
    detector = routedDetector(
      entityDetector(() => loadNer(join(folder, "cased"))),
      entityDetector(() => loadNer(join(folder, "uncased"))),
    );
    shared.set(folder, detector);
  }
  return detector;
}

/**
 * Strict mode sends nothing it could not check: when the name model is missing or fails, the model
 * call is refused instead of going out on the rules alone.
 */
export class PrivacyCheckUnavailable extends Error {
  constructor() {
    super(
      "The privacy check could not run, so nothing was sent to the model. Try again in a moment; if it keeps happening, the server's name detection model is missing.",
    );
    this.name = "PrivacyCheckUnavailable";
  }
}
