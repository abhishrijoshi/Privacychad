import { redactedRanges } from "@rakazo/core";

export type PiiKind =
  | "secret"
  | "email"
  | "upi"
  | "phone"
  | "card"
  | "iban"
  | "bank_account"
  | "aadhaar"
  | "pan"
  | "ssn"
  | "passport"
  | "driving_licence"
  | "vehicle"
  | "dob"
  | "address"
  | "postal_code"
  | "ip"
  | "mac"
  | "gps"
  | "name"
  | "place";

interface PiiMatch {
  kind: PiiKind;
  start: number;
  end: number;
  value: string;
}

export interface DetectOptions {
  /** Exact values the run already knows are secret: model keys, bot secrets, vault items. */
  knownSecrets?: readonly string[];
  /** People and places the user listed as private. */
  knownNames?: readonly string[];
  /** Names and places the detection model found earlier in this run, matched wherever they recur. */
  learned?: readonly LearnedDetail[];
}

/** A name or place the detection model found, to hide wherever it appears. */
export interface LearnedDetail {
  kind: "name" | "place";
  value: string;
}

interface Rule {
  kind: PiiKind;
  pattern: RegExp;
  /** Capture group holding the value; the label around it stays readable. */
  group?: number;
  valid?: (value: string) => boolean;
}

const digits = (value: string) => value.replace(/\D/g, "");

function luhn(value: string): boolean {
  const number = digits(value);
  if (number.length < 13 || number.length > 19) return false;
  let sum = 0;
  for (let index = 0; index < number.length; index++) {
    let digit = Number(number[number.length - 1 - index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/** Aadhaar numbers end in a Verhoeff check digit, which rules out most other 12-digit numbers. */
function verhoeff(value: string): boolean {
  const number = digits(value);
  let check = 0;
  for (let index = 0; index < number.length; index++) {
    const digit = Number(number[number.length - 1 - index]);
    check = VERHOEFF_D[check]![VERHOEFF_P[index % 8]![digit]!]!;
  }
  return check === 0;
}

function iban(value: string): boolean {
  const compact = value.replace(/\s/g, "").toUpperCase();
  if (compact.length < 15 || compact.length > 34) return false;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const code = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of code) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** Shannon entropy per character; random tokens score high, words and repeats score low. */
export function entropy(value: string): number {
  const counts = new Map<string, number>();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const share = count / value.length;
    bits -= share * Math.log2(share);
  }
  return bits;
}

const looksRandom = (value: string) =>
  value.length >= 12 && entropy(value) >= 3.2 && /\d/.test(value) && /[A-Za-z]/.test(value);

const phoneDigits = (value: string) => {
  const count = digits(value).length;
  return count >= 10 && count <= 15;
};

const LABEL = String.raw`(?:\s*(?:no\.?|num(?:ber)?|#))?\s*[:\-]?\s*(?:is\s+)?`;

/** Earlier rules win where matches overlap, so specific shapes come before general ones. */
const RULES: Rule[] = [
  {
    kind: "secret",
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  { kind: "secret", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { kind: "secret", pattern: /\bsk-or-v\d-[A-Za-z0-9]{32,}/g },
  { kind: "secret", pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g },
  { kind: "secret", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/g },
  { kind: "secret", pattern: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g },
  { kind: "secret", pattern: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { kind: "secret", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { kind: "secret", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { kind: "secret", pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { kind: "secret", pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { kind: "secret", pattern: /\bhf_[A-Za-z0-9]{30,}\b/g },
  {
    kind: "secret",
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  },
  { kind: "secret", pattern: /\b(?:Bearer|Basic|Token)\s+([A-Za-z0-9._~+/=-]{16,})/g, group: 1 },
  {
    kind: "secret",
    pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:([^\s@/]{3,})@/gi,
    group: 1,
  },
  {
    kind: "secret",
    pattern:
      /[?&](?:token|key|api_?key|access_token|secret|password|sig|signature|auth)=([^&\s#"']{8,})/gi,
    group: 1,
  },
  {
    kind: "secret",
    pattern: /\b(?:passw(?:or)?d|pwd|passphrase)\b["']?\s*(?:is|[:=])\s*["']?([^\s"',;]{6,})/gi,
    group: 1,
  },
  {
    kind: "secret",
    pattern:
      /\b(?:secret|api[\s_-]?key|access[\s_-]?key|access[\s_-]?token|auth[\s_-]?token|token|client[\s_-]?secret|private[\s_-]?key|credential)s?\b["']?\s*(?:is|[:=])\s*["']?([^\s"',;]{12,})/gi,
    group: 1,
    valid: looksRandom,
  },
  {
    kind: "iban",
    pattern: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?\b/g,
    valid: iban,
  },
  { kind: "card", pattern: /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, valid: luhn },
  {
    kind: "aadhaar",
    pattern: /(?<![\w-])[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?![\w-])/g,
    valid: verhoeff,
  },
  {
    kind: "bank_account",
    pattern: new RegExp(String.raw`\b(?:a\/c|acct|account)${LABEL}(\d{9,18})\b`, "gi"),
    group: 1,
  },
  { kind: "bank_account", pattern: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g },
  {
    kind: "upi",
    pattern:
      /\b[A-Za-z0-9._-]{2,}@(?:ok(?:axis|sbi|hdfcbank|icici)|ybl|ibl|axl|paytm|upi|apl|ptyes|ptsbi|ikwik|freecharge|axisbank|sbi|hdfcbank|icici|kotak)\b/gi,
  },
  {
    kind: "email",
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g,
  },
  { kind: "pan", pattern: /\b[A-Z]{3}[PCHFATBLJG][A-Z][\s-]?\d{4}[\s-]?[A-Z]\b/g },
  {
    kind: "pan",
    pattern: new RegExp(
      String.raw`\bpan(?:\s+card)?${LABEL}([A-Z]{5}[\s-]?\d{4}[\s-]?[A-Z])\b`,
      "gi",
    ),
    group: 1,
  },
  { kind: "ssn", pattern: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g },
  {
    kind: "passport",
    pattern: new RegExp(String.raw`\bpassport${LABEL}([A-Z0-9]{6,9})\b`, "gi"),
    group: 1,
    valid: (value) => /\d/.test(value),
  },
  {
    kind: "driving_licence",
    pattern: new RegExp(
      String.raw`\b(?:driving\s+licen[cs]e|driver'?s?\s+licen[cs]e|DL)${LABEL}([A-Z0-9-]{8,20})\b`,
      "gi",
    ),
    group: 1,
    valid: (value) => /\d{4}/.test(value),
  },
  { kind: "vehicle", pattern: /\b[A-Z]{2}[\s-]?\d{1,2}[\s-]?[A-Z]{1,3}[\s-]?\d{4}\b/g },
  {
    kind: "dob",
    pattern:
      /\b(?:DOB|D\.O\.B\.?|date\s+of\s+birth|birth\s*da(?:te|y)|born(?:\s+on)?)\s*[:-]?\s*(?:is\s+)?(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/gi,
    group: 1,
  },
  { kind: "mac", pattern: /\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g },
  {
    kind: "ip",
    pattern: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
    valid: (value) => !/^(?:127\.|0\.0\.0\.0$|255\.255\.255\.)/.test(value),
  },
  { kind: "ip", pattern: /\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b/gi },
  {
    kind: "gps",
    pattern:
      /(?<![\d.])-?(?:[1-8]?\d\.\d{4,}|90\.0{4,})\s*,\s*-?(?:1[0-7]\d|\d{1,2})\.\d{4,}(?![\d.])/g,
  },
  {
    kind: "phone",
    pattern: /(?<![\w+])\+\d{1,3}[\s.-]?(?:\(?\d{1,5}\)?[\s.-]?){1,4}\d{2,5}(?!\d)/g,
    valid: phoneDigits,
  },
  { kind: "phone", pattern: /(?<![\d+])91[6-9]\d{9}(?!\d)/g },
  { kind: "phone", pattern: /(?<![\d+])0?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g },
  { kind: "phone", pattern: /(?<!\d)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/g },
  {
    kind: "address",
    pattern:
      /\b\d{1,6}[A-Za-z]?,?\s+(?:[A-Z][a-z]+\.?\s+){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Boulevard|Blvd|Drive|Dr|Court|Ct|Way|Place|Pl|Terrace|Close|Crescent|Marg|Nagar|Colony|Layout|Cross|Main)\b\.?/g,
  },
  {
    kind: "postal_code",
    pattern:
      /\b(?:pin\s*code|pincode|PIN|zip(?:\s*code)?|postcode|postal\s+code)\s*[:-]?\s*(\d{5,6}(?:-\d{4})?)\b/gi,
    group: 1,
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Personal details and secrets in `text`, in order and never overlapping. */
export function detectPii(text: string, options: DetectOptions = {}): PiiMatch[] {
  const found: Array<PiiMatch & { priority: number }> = [];
  for (const [start, end] of redactedRanges(
    text,
    (options.knownSecrets ?? []).filter((secret) => secret.length >= 8),
  )) {
    found.push({ kind: "secret", start, end, value: text.slice(start, end), priority: -1 });
  }
  RULES.forEach((rule, priority) => {
    for (const match of text.matchAll(rule.pattern)) {
      const value = rule.group === undefined ? match[0] : match[rule.group];
      if (!value || (rule.valid && !rule.valid(value))) continue;
      const offset = rule.group === undefined ? 0 : match[0].lastIndexOf(value);
      const start = (match.index ?? 0) + offset;
      found.push({ kind: rule.kind, start, end: start + value.length, value, priority });
    }
  });
  // Listed names first, so a value both listed and learned keeps the listed kind.
  const exact = new Map<string, "name" | "place">();
  for (const { kind, value } of [
    ...(options.knownNames ?? []).map((value) => ({ kind: "name" as const, value })),
    ...(options.learned ?? []),
  ]) {
    const key = value.trim();
    if (key.length >= 2 && !exact.has(key.toLowerCase())) exact.set(key.toLowerCase(), kind);
  }
  if (exact.size) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])(?:${[...exact.keys()]
        .map(escapeRegExp)
        .sort((a, b) => b.length - a.length)
        .join("|")})(?![\\p{L}\\p{N}])`,
      "giu",
    );
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      found.push({
        kind: exact.get(match[0].toLowerCase()) ?? "name",
        start,
        end: start + match[0].length,
        value: match[0],
        priority: RULES.length,
      });
    }
  }
  found.sort(
    (a, b) => a.priority - b.priority || b.end - b.start - (a.end - a.start) || a.start - b.start,
  );
  const kept: PiiMatch[] = [];
  for (const { priority: _, ...match } of found) {
    if (kept.some((other) => match.start < other.end && other.start < match.end)) continue;
    kept.push(match);
  }
  return kept.sort((a, b) => a.start - b.start);
}
