import { createHmac, randomBytes } from "node:crypto";
import { dateKey, fakeDateLike } from "./fake-dates.js";
import type { PiiKind } from "./pii-detect.js";

export type PrivacyMode = "off" | "redact" | "strict";

/** Rare words, so a fake name is never mistaken for an ordinary word or a real place. */
const FAKE_NAMES = [
  ["Arlo", "Fenwick"],
  ["Jorunn", "Halvardsen"],
  ["Casimir", "Thornley"],
  ["Odalys", "Marlowen"],
  ["Fenna", "Quillon"],
  ["Linnea", "Ashbury"],
  ["Thaddeus", "Vanterpool"],
  ["Rosalind", "Pikeworth"],
  ["Ignatius", "Bloomquist"],
  ["Marisol", "Wrenfield"],
  ["Evander", "Craneford"],
  ["Philippa", "Stroudley"],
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

/** Numbers and ids: the same characters whatever spaces, dashes or capitals surround them. */
const SHAPED_KINDS: ReadonlySet<PiiKind> = new Set([
  "phone",
  "card",
  "iban",
  "bank_account",
  "aadhaar",
  "pan",
  "ssn",
  "passport",
  "driving_licence",
  "vehicle",
  "postal_code",
  "mac",
]);
export const isShaped = (kind: PiiKind) => SHAPED_KINDS.has(kind);

const pad = (value: number, width: number) => String(value).padStart(width, "0").slice(-width);
export const compactOf = (text: string) => text.replace(/[^A-Za-z0-9]/g, "").toUpperCase();

/**
 * Characters for a secret's fake: random, or with a chat's key drawn from a keyed hash of the
 * real value, so the fake stays the same across the chat's runs but reveals nothing of the value.
 */
function fakeText(length: number, seed?: { key: Buffer; real: string; n: number }): string {
  let bytes = Buffer.alloc(0);
  if (seed)
    for (let block = 0; bytes.length < length; block += 1)
      bytes = Buffer.concat([
        bytes,
        createHmac("sha256", seed.key).update(`secret:${seed.n}:${block}:${seed.real}`).digest(),
      ]);
  else bytes = randomBytes(length);
  let text = "";
  for (const byte of bytes.subarray(0, length)) text += ALPHANUMERIC[byte % ALPHANUMERIC.length];
  return text;
}

/** How many fakes of a kind exist before they start looking odd: a keyed pick lands in this range. */
const FIRST_FAKES: Partial<Record<PiiKind, number>> = {
  name: 12,
  place: 8,
  ip: 254,
  dob: 192,
};

/** Where a chat's fake for `key` starts, picked by a keyed hash so the order details are met doesn't matter. */
export function keyedStart(seed: Buffer, kind: PiiKind, key: string): number {
  const pick = createHmac("sha256", seed).update(`${kind}:${key}`).digest().readUInt32BE(0);
  return pick % (FIRST_FAKES[kind] ?? 9000);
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
export function secretPrefix(value: string): string {
  const separated = /^(?:[A-Za-z0-9]{2,12}[-_]){1,3}/.exec(value)?.[0];
  if (separated && separated.length <= 16) return separated;
  return /^(?:AKIA|ASIA|AIza|eyJ)/.exec(value)?.[0] ?? "";
}

function fakeSecret(real: string, n: number, mode: PrivacyMode, key?: Buffer): string {
  if (mode === "strict") return `[REDACTED_SECRET_${n}]`;
  const seed = key ? { key, real, n } : undefined;
  if (real.startsWith("-----BEGIN"))
    return `-----BEGIN PRIVATE KEY-----\nFAKE${fakeText(60, seed)}\n-----END PRIVATE KEY-----`;
  const prefix = secretPrefix(real);
  return `${prefix}FAKE${fakeText(Math.max(16, real.length - prefix.length - 4), seed)}`;
}

/** A phone number's own digits, apart from its country code or leading 0. */
export function phoneParts(text: string): { country: string; national: string } {
  const digits = text.replace(/\D/g, "").replace(/^00/, "");
  if (digits.length === 11 && digits.startsWith("0"))
    return { country: "", national: digits.slice(1) };
  if (digits.length > 10 && digits.length <= 13)
    return { country: digits.slice(0, -10), national: digits.slice(-10) };
  const country = /^\s*\+(\d{1,3})[\s.-]/.exec(text)?.[1] ?? "";
  return digits.length - country.length >= 7
    ? { country, national: digits.slice(country.length) }
    : { country: "", national: digits };
}

/** Letters stay letters and digits stay digits, with `n` in the last digits. */
function sameShape(real: string, n: number, letter: string): string {
  const count = real.replace(/\D/g, "").length;
  const digits = pad(n, count);
  let next = 0;
  return real.replace(/[A-Z0-9]/g, (char) => (/\d/.test(char) ? digits[next++]! : letter));
}

/** The fake's own characters, as many as the real value has, for every kind in SHAPED_KINDS. */
function shapedFake(kind: PiiKind, real: string, n: number): string {
  const { length } = real;
  switch (kind) {
    case "phone": {
      // 555-0100 to 555-0199 are reserved for fiction; the area code keeps later ones apart.
      const area = 201 + Math.floor((n - 1) / 100);
      return `${area}55501${pad((n - 1) % 100, 2)}`.slice(-length).padStart(length, "2");
    }
    case "card": {
      const partial = `400000${"7193582".slice(0, length - 12)}${pad(n, 5)}`;
      return `${partial}${luhnCheckDigit(partial)}`;
    }
    case "iban":
      return `XX00TEST${pad(n, length - 8)}`;
    case "bank_account":
      return /^[A-Z]/.test(real)
        ? `TEST0${pad(n, 6)}`
        : `90${"41730625841730".slice(0, length - 6)}${pad(n, 4)}`;
    case "aadhaar":
      // Real ones never start with 0 or 1.
      return `19074402${pad(n, 4)}`;
    case "pan":
      return `ZZZPZ${pad(n, 4)}Z`;
    case "ssn":
      return `00000${pad(n, 4)}`;
    case "postal_code":
      return length >= 6 ? `09${pad(n, length - 2)}` : pad(n, length);
    case "mac":
      // Documentation range (RFC 7042).
      return `00005E0053${(n % 256).toString(16).toUpperCase().padStart(2, "0")}`;
    default:
      return sameShape(real, n, kind === "vehicle" ? "X" : "Z");
  }
}

/** What makes two spellings the same value: one key, one fake. */
export function valueKey(kind: PiiKind, real: string): string {
  if (kind === "secret" || kind === "ip" || kind === "gps") return real;
  if (kind === "phone") return phoneParts(real).national;
  if (kind === "dob") return dateKey(real);
  return isShaped(kind) ? compactOf(real) : real.trim().replace(/\s+/g, " ").toLowerCase();
}

/** `chars` in place of the letters and digits of `layout`, keeping its spacing and lowercase. */
export function intoLayout(layout: string, chars: string): string {
  const cased = /[a-z]/.test(layout) && !/[A-Z]/.test(layout) ? chars.toLowerCase() : chars;
  const extra = layout.replace(/[^A-Za-z0-9]/g, "").length - cased.length;
  let index = 0;
  return layout.replace(/[A-Za-z0-9]/g, (char) => {
    const at = index++ - extra;
    return at < 0 ? char : (cased[at] ?? "");
  });
}

/** `text` in the capitals `like` is written in, when those are all upper or all lower. */
export function withCaseOf(like: string, text: string): string {
  if (!/\p{L}/u.test(like)) return text;
  if (like === like.toUpperCase()) return text.toUpperCase();
  return like === like.toLowerCase() ? text.toLowerCase() : text;
}

const ROUNDS = ["", "el", "ix", "on", "ar", "us"];
const round = (n: number, size: number) => {
  const cycle = Math.floor((n - 1) / size);
  // Letters only: a form may refuse digits in a name.
  let suffix = ROUNDS[cycle % ROUNDS.length]!;
  for (let left = Math.floor(cycle / ROUNDS.length); left > 0; left = Math.floor(left / 26))
    suffix += String.fromCharCode(97 + (left % 26));
  return suffix;
};

/** The `n`th fake of a kind: bare characters for numbers and ids, otherwise text to send. */
export function makeFake(
  kind: PiiKind,
  real: string,
  n: number,
  mode: PrivacyMode,
  key?: Buffer,
): string {
  if (isShaped(kind)) return shapedFake(kind, valueKey(kind, real), n);
  const [first, last] = FAKE_NAMES[(n - 1) % FAKE_NAMES.length]!;
  switch (kind) {
    case "secret":
      return fakeSecret(real, n, mode, key);
    case "name": {
      const suffix = round(n, FAKE_NAMES.length);
      return /\s/.test(real.trim()) ? `${first}${suffix} ${last}${suffix}` : `${first}${suffix}`;
    }
    case "email":
      return `${first.toLowerCase()}.${last.toLowerCase()}${n}@example.com`;
    case "upi":
      return `${first.toLowerCase()}${n}@upi-example`;
    case "dob":
      return fakeDateLike(real, n);
    case "address":
      return `${100 + n} Example Street`;
    case "ip":
      if (real.includes(":")) return `2001:db8::${n.toString(16)}`;
      // Documentation ranges (RFC 5737), never routed.
      return n <= 254
        ? `192.0.2.${n}`
        : n <= 508
          ? `198.51.100.${n - 254}`
          : `203.0.113.${((n - 509) % 254) + 1}`;
    case "gps":
      return `0.${pad(n, 4)}00, 0.${pad(5000 + n, 4)}00`;
    default: {
      const place = FAKE_PLACES[(n - 1) % FAKE_PLACES.length]!;
      const cycle = Math.floor((n - 1) / FAKE_PLACES.length);
      return cycle ? `${place} ${cycle + 1}` : place;
    }
  }
}
