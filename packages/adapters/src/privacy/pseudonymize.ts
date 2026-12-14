import { randomBytes } from "node:crypto";
import type { DetectOptions, LearnedDetail, PiiKind } from "./pii-detect.js";
import { detectPii } from "./pii-detect.js";

export type PrivacyMode = "off" | "redact" | "strict";

/**
 * Where restored text goes. `shown` is what the person reads and keeps secrets as fakes;
 * `tool` is tool-call arguments, which run locally and need the real values.
 */
export type RestoreScope = "shown" | "tool";
type PatternScope = RestoreScope | "all";

const FAKE_NAMES = [
  ["Arlo", "Fenwick"],
  ["Juniper", "Hale"],
  ["Casimir", "Thorne"],
  ["Odessa", "Marlow"],
  ["Ferris", "Quill"],
  ["Linnea", "Ashby"],
  ["Thaddeus", "Vane"],
  ["Rosalind", "Pike"],
  ["Ignatius", "Bloom"],
  ["Marisol", "Wren"],
  ["Evander", "Crane"],
  ["Philippa", "Stroud"],
] as const;

/** Made-up neighbourhoods, for places the detection model found. */
const FAKE_PLACES = [
  "Lakeview Colony",
  "Cedar Park",
  "Willow Heights",
  "Maple Nagar",
  "Juniper Enclave",
  "Hazel Gardens",
  "Birchwood Layout",
  "Rosemary Vihar",
] as const;

const ALPHANUMERIC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

const pad = (value: number, width: number) => String(value).padStart(width, "0");

function randomText(length: number): string {
  const bytes = randomBytes(length);
  let text = "";
  for (const byte of bytes) text += ALPHANUMERIC[byte % ALPHANUMERIC.length];
  return text;
}

function luhnCheckDigit(partial: string): number {
  let sum = 0;
  for (let index = 0; index < partial.length; index++) {
    let digit = Number(partial[partial.length - 1 - index]);
    if (index % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return (10 - (sum % 10)) % 10;
}

/** The readable start of a key, such as `sk-ant-api03-` or `ghp_`, kept so the fake looks like one. */
function secretPrefix(value: string): string {
  const separated = /^(?:[A-Za-z0-9]{2,12}[-_]){1,3}/.exec(value)?.[0];
  if (separated && separated.length <= 16) return separated;
  return /^(?:AKIA|ASIA|AIza|eyJ)/.exec(value)?.[0] ?? "";
}

function fakeSecret(real: string, n: number, mode: PrivacyMode): string {
  if (mode === "strict") return `[REDACTED_SECRET_${n}]`;
  if (real.startsWith("-----BEGIN")) {
    return `-----BEGIN PRIVATE KEY-----\nFAKE${randomText(60)}\n-----END PRIVATE KEY-----`;
  }
  const prefix = secretPrefix(real);
  return `${prefix}FAKE${randomText(Math.max(16, real.length - prefix.length - 4))}`;
}

function fakeValue(kind: PiiKind, real: string, n: number, mode: PrivacyMode): string {
  const [first, last] = FAKE_NAMES[(n - 1) % FAKE_NAMES.length]!;
  const cycle = Math.floor((n - 1) / FAKE_NAMES.length);
  const suffix = cycle ? String(cycle + 1) : "";
  switch (kind) {
    case "secret":
      return fakeSecret(real, n, mode);
    case "name":
      return /\s/.test(real.trim()) ? `${first} ${last}${suffix}` : `${first}${suffix}`;
    case "email":
      return `${first.toLowerCase()}.${last.toLowerCase()}${n}@example.com`;
    case "upi":
      return `${first.toLowerCase()}${n}@upi-example`;
    case "phone":
      // 555-0100 to 555-0199 are reserved for fiction.
      return n <= 100 ? `+1 555 01${pad(n - 1, 2)}` : `+1 555 01${pad((n - 1) % 100, 2)} x${n}`;
    case "card": {
      const partial = `400000000${pad(n, 6)}`;
      return `${partial}${luhnCheckDigit(partial)}`.replace(/(\d{4})(?=\d)/g, "$1 ");
    }
    case "iban":
      return `XX00TEST${pad(n, 10)}`;
    case "bank_account":
      return /^[A-Z]{4}0/.test(real) ? `TEST0${pad(n, 6)}` : `0000${pad(n, 8)}`;
    case "aadhaar":
      return `1000 0000 ${pad(n, 4)}`;
    case "pan":
      return `ZZZPZ${pad(n, 4)}Z`;
    case "ssn":
      return `000-00-${pad(n, 4)}`;
    case "passport":
      return `Z${pad(n, 7)}`;
    case "driving_licence":
      return `DL-TEST-${pad(n, 6)}`;
    case "vehicle":
      return `XX 00 ZZ ${pad(n, 4)}`;
    case "dob":
      return new Date(Date.UTC(1980, 0, n)).toISOString().slice(0, 10);
    case "address":
      return `${100 + n} Example Street`;
    case "postal_code":
      return pad(n, Math.max(5, real.replace(/\D/g, "").length));
    case "ip":
      if (real.includes(":")) return `2001:db8::${n.toString(16)}`;
      // Documentation ranges (RFC 5737), never routed.
      return n <= 254
        ? `192.0.2.${n}`
        : n <= 508
          ? `198.51.100.${n - 254}`
          : `203.0.113.${((n - 509) % 254) + 1}`;
    case "mac":
      // Documentation range (RFC 7042).
      return `00:00:5E:00:53:${(n % 256).toString(16).toUpperCase().padStart(2, "0")}`;
    case "gps":
      return `0.${pad(n, 4)}00, 0.${pad(n, 4)}00`;
    case "place": {
      const place = FAKE_PLACES[(n - 1) % FAKE_PLACES.length]!;
      const round = Math.floor((n - 1) / FAKE_PLACES.length);
      return round ? `${place} ${round + 1}` : place;
    }
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface Fake {
  real: string;
  kind: PiiKind;
}

/**
 * One run's swap table. Each real value gets one fake for the whole run, so the model sees a
 * consistent conversation and the prompt cache keeps working across turns. Held only in memory.
 */
export class PseudonymMap {
  private readonly fakeFor = new Map<string, string>();
  private readonly realFor = new Map<string, Fake>();
  private readonly issued = new Map<PiiKind, number>();
  private patterns: Partial<Record<PatternScope, RegExp | null>> = {};
  private knownSecrets: readonly string[] = [];
  private readonly learned = new Map<string, LearnedDetail>();

  constructor(
    readonly mode: Exclude<PrivacyMode, "off">,
    private readonly knownNames: readonly string[] = [],
  ) {}

  /** The run's secret list grows as tools reveal values, so it is refreshed on every call. */
  setKnownSecrets(secrets: readonly string[]): void {
    this.knownSecrets = secrets;
  }

  /** Names and places the detection model found, hidden from now on wherever they recur. */
  learn(details: readonly LearnedDetail[]): void {
    for (const detail of details) {
      const key = detail.value.trim().toLowerCase();
      // A value the run already swapped out is a fake the model saw, never a real one to hide.
      if (key && !this.learned.has(key) && !this.realFor.has(detail.value.trim()))
        this.learned.set(key, detail);
    }
  }

  get longestFake(): number {
    let longest = 0;
    for (const fake of this.realFor.keys()) longest = Math.max(longest, fake.length);
    return longest;
  }

  /**
   * `text` with each detail swapped for its fake; `counts` gains one per swap made, and `used`
   * gains each fake put in.
   */
  pseudonymize(text: string, counts?: Map<PiiKind, number>, used?: Set<string>): string {
    if (!text) return text;
    const options: DetectOptions = {
      knownSecrets: this.knownSecrets,
      knownNames: this.knownNames,
      learned: [...this.learned.values()],
    };
    const matches = detectPii(text, options);
    if (!matches.length) return text;
    // History the model already answered carries fakes from earlier turns; keep them as they are.
    const fakes = [...text.matchAll(this.pattern("all") ?? /$^/g)].map(
      (match) => [match.index ?? 0, (match.index ?? 0) + match[0].length] as const,
    );
    let output = "";
    let offset = 0;
    for (const match of matches) {
      if (fakes.some(([start, end]) => match.start < end && start < match.end)) continue;
      const fake = this.fakeOf(match.kind, match.value);
      output += text.slice(offset, match.start) + fake;
      used?.add(fake);
      offset = match.end;
      counts?.set(match.kind, (counts.get(match.kind) ?? 0) + 1);
    }
    return output + text.slice(offset);
  }

  /** The real value behind `fake`, and its kind. */
  swapOf(fake: string): Readonly<Fake> | undefined {
    return this.realFor.get(fake);
  }

  /** `text` with each fake swapped back; secrets come back only for tool arguments. */
  restore(text: string, scope: RestoreScope): string {
    const pattern = this.pattern(scope);
    if (!pattern || !text) return text;
    return text.replace(pattern, (fake) => this.realFor.get(fake)?.real ?? fake);
  }

  /**
   * Restores `raw` from `from` up to the point a later chunk can no longer change, for text that
   * arrives in pieces: a fake split across two chunks is held until it is complete.
   */
  restoreStreamed(raw: string, from: number, final: boolean, scope: RestoreScope) {
    const pattern = this.pattern(scope);
    const cut = final ? raw.length : Math.max(from, raw.length - this.longestFake);
    if (!pattern) return { text: raw.slice(from, cut), next: cut };
    let text = "";
    let position = from;
    for (const match of raw.matchAll(pattern)) {
      const start = match.index ?? 0;
      if (start < from) continue;
      if (start >= cut) break;
      text += raw.slice(position, start) + (this.realFor.get(match[0])?.real ?? match[0]);
      position = start + match[0].length;
    }
    const next = Math.max(position, cut);
    return { text: text + raw.slice(position, next), next };
  }

  private fakeOf(kind: PiiKind, real: string): string {
    const known = this.fakeFor.get(real);
    if (known) return known;
    const n = (this.issued.get(kind) ?? 0) + 1;
    this.issued.set(kind, n);
    const fake = fakeValue(kind, real, n, this.mode);
    this.fakeFor.set(real, fake);
    this.realFor.set(fake, { real, kind });
    this.patterns = {};
    return fake;
  }

  private pattern(scope: PatternScope): RegExp | null {
    if (this.patterns[scope] !== undefined) return this.patterns[scope]!;
    const fakes = [...this.realFor]
      .filter(
        ([, { kind }]) =>
          scope === "all" || kind !== "secret" || (scope === "tool" && this.mode !== "strict"),
      )
      .map(([fake]) => fake)
      .sort((a, b) => b.length - a.length);
    const pattern = fakes.length
      ? new RegExp(
          `(?<![\\p{L}\\p{N}_])(?:${fakes.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}_])`,
          "gu",
        )
      : null;
    this.patterns[scope] = pattern;
    return pattern;
  }
}
