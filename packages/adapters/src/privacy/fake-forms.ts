import { datesLike, holdsFakeDate, realDates } from "./fake-dates.js";
import {
  compactOf,
  intoLayout,
  isShaped,
  phoneParts,
  secretPrefix,
  valueKey,
  withCaseOf,
} from "./fake-values.js";
import type { PiiKind } from "./pii-detect.js";

/** One real value and its fake: bare characters for numbers and ids, otherwise its first spelling. */
export interface Swap {
  kind: PiiKind;
  real: string;
  fake: string;
  n: number;
}

/** A way a value may be written, and what to write in its place. */
export interface Form {
  source: string;
  write: (match: string) => string;
  /** The longest text `source` can match. */
  length: number;
  /** Letters and digits any match contains: a cheap test that keeps unused patterns uncompiled. */
  key: string;
  /** Exact spellings and secrets, where capitals matter; anything else matches in any case. */
  cased?: boolean;
  regex?: RegExp;
}

interface FormMatch {
  form: Form;
  start: number;
  end: number;
  text: string;
}

/**
 * Where `forms` match in `text`, never overlapping: the earliest match wins, then the form listed
 * first. Compiling one pattern for every value a run hides would cost more than the model call.
 */
export function findForms(text: string, forms: readonly Form[]): FormMatch[] {
  const compact = compactOf(text);
  const found: FormMatch[] = [];
  for (const form of forms) {
    if (!compact.includes(form.key)) continue;
    form.regex ??= new RegExp(form.source, form.cased ? "gu" : "giu");
    for (const match of text.matchAll(form.regex))
      found.push({ form, start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  found.sort((a, b) => a.start - b.start);
  let end = 0;
  return found.filter((match) => {
    if (match.start < end) return false;
    end = match.end;
    return true;
  });
}

/** `text` with each match replaced by what its form writes. */
export function replaceForms(text: string, forms: readonly Form[]): string {
  let output = "";
  let offset = 0;
  for (const { form, start, end, text: match } of findForms(text, forms)) {
    output += text.slice(offset, start) + form.write(match);
    offset = end;
  }
  return output + text.slice(offset);
}

/** A spelling of a fake already sent, which comes back exactly as the value was. */
export function exactForm(kind: PiiKind, fake: string, real: string): Form {
  const guard = kind === "email" || kind === "upi" || kind === "secret" ? END : `${END}(?!@)`;
  return {
    source: kind === "secret" ? escapeRegExp(fake) : `${START}${escapeRegExp(fake)}${guard}`,
    write: () => real,
    length: fake.length,
    key: compactOf(fake),
    cased: true,
  };
}

// A link writes a space or + before a value as %20 or %2B.
const START = String.raw`(?:(?<![\p{L}\p{N}])|(?<=%[0-9A-Fa-f]{2}))`;
const END = String.raw`(?![\p{L}\p{N}])`;
const SEPARATOR = String.raw`[ \t\xa0().\-\u2010-\u2015]{0,3}`;

export const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const whole = (source: string) => `${START}${source}${END}`;
const titled = (text: string) =>
  text.replace(/\p{L}+/gu, (word) => word[0]!.toUpperCase() + word.slice(1));

/** `chars` with any usual spacing between them, as forms and people write numbers. */
export function spaced(kind: PiiKind, chars: string): string {
  const separator = kind === "mac" ? "[:.\\- ]?" : chars.length < 8 ? "[ \\-]?" : SEPARATOR;
  return [...chars].join(separator);
}

const phoneSource = (national: string) =>
  String.raw`(?:(?:\+|00)?\d{1,3}${SEPARATOR})?${spaced("phone", national)}`;

/** A fake phone number as the model wrote it, with the real digits in its place. */
function realPhone(match: string, real: string): string {
  const { country, national } = phoneParts(real);
  const digits = match.replace(/\D/g, "");
  const prefix = digits.slice(0, digits.length - national.length);
  const code = prefix.replace(/^0+/, "");
  const written = intoLayout(match, national);
  // The fake looks American, so a +1 the real number does not have is the model's addition.
  if (code !== "1" || country === "1") return written;
  let seen = 0;
  let cut = 0;
  while (seen < prefix.length) if (/\d/.test(match[cut++]!)) seen++;
  const rest = written.slice(cut).replace(/^[\s.\-\u2010-\u2015]+/, "");
  return country ? `+${country} ${rest}` : rest;
}

/** The fake in other capitals, or joined into a link, with the real value written to match. */
function textForm(fake: string, real: string, end = END): Form {
  return {
    source: `${START}${escapeRegExp(fake).replace(/ /g, "\\s+")}${end}`,
    write: (match) => {
      // A name typed in lowercase still needs its capitals where the model wrote them.
      const capitalised = /^\p{Lu}/u.test(match) && match !== match.toUpperCase();
      return capitalised && real === real.toLowerCase() ? titled(real) : withCaseOf(match, real);
    },
    length: fake.length * 2,
    key: compactOf(fake),
  };
}

const addressForms = (fake: string, real: string): Form[] => [
  textForm(fake, real),
  textForm(fake.replace(/Street$/i, "St"), real),
];

function emailForms(fake: string, real: string): Form[] {
  const localOf = (email: string) => email.slice(0, email.lastIndexOf("@"));
  // The address means the same in any capitals, so it comes back as its owner wrote it.
  const as = (text: string, value: string, end = END): Form => ({
    source: `${START}${escapeRegExp(text)}${end}`,
    write: () => value,
    length: text.length,
    key: compactOf(text),
  });
  return [
    as(fake, real),
    as(encodeURIComponent(fake), encodeURIComponent(real)),
    as(localOf(fake), localOf(real), String.raw`(?![\p{L}\p{N}@]|%40)`),
  ];
}

/** A name's fake words, each paired with the real part it stands for. */
export function nameParts({ fake, real }: Swap): Array<{ fake: string; real: string }> {
  const [first, last] = fake.split(" ");
  const words = real.trim().split(/\s+/);
  if (!last || words.length < 2) return [];
  return [
    { fake: first!, real: words.slice(0, -1).join(" ") },
    { fake: last, real: words.at(-1)! },
  ];
}

const secretForms = (fake: string, real: string): Form[] => {
  const plain = exactForm("secret", fake, real);
  if (!fake.includes("\n")) return [plain];
  const escaped = fake.replace(/\n/g, "\\n");
  return [
    plain,
    {
      source: escapeRegExp(escaped),
      write: () => real.replace(/\r?\n/g, "\\n"),
      length: escaped.length,
      key: compactOf(escaped),
      cased: true,
    },
  ];
};

/** Every way the fake may come back from the model, with the real value in the same layout. */
export function formsOf(swap: Swap): Form[] {
  const { kind, fake, real, n } = swap;
  if (kind === "secret") return secretForms(fake, real);
  if (kind === "email" || kind === "upi") return emailForms(fake, real);
  if (kind === "dob") {
    const dates = realDates(real, n);
    const texts = [...dates.keys()].sort((a, b) => b.length - a.length);
    if (!texts.length) return [textForm(fake, real)];
    return [
      {
        source: `${START}(?:${texts.map(escapeRegExp).join("|")})(?!\\p{N})`,
        write: (match) => {
          const text = dates.get(match.toLowerCase()) ?? match;
          return /[a-z]/.test(match) ? text : text.toUpperCase();
        },
        length: texts[0]!.length,
        key: "80",
      },
    ];
  }
  if (kind === "phone")
    return [
      {
        source: whole(phoneSource(fake)),
        write: (match) => realPhone(match, real),
        length: (fake.length + 6) * 4,
        key: fake,
      },
    ];
  if (isShaped(kind)) {
    const chars = valueKey(kind, real);
    return [
      {
        source: whole(spaced(kind, fake)),
        write: (match) => intoLayout(match, chars),
        length: fake.length * 4,
        key: fake,
      },
    ];
  }
  if (kind === "gps") {
    const reals = real.split(/\s*,\s*/);
    return [
      textForm(fake, real),
      ...fake.split(", ").map((part, index) => textForm(part, reals[index] ?? part)),
    ];
  }
  if (kind === "address") return addressForms(fake, real);
  return [textForm(fake, real), ...nameParts(swap).map((part) => textForm(part.fake, part.real))];
}

/** The single words of a full name long enough to hide on their own. */
export const nameWords = (real: string) => {
  const words = real.trim().split(/\s+/);
  return words.length < 2 ? [] : words.filter((word) => (word.match(/\p{L}/gu)?.length ?? 0) >= 3);
};

/** The ways a real value already hidden may recur without the label that first gave it away. */
export function recurringForms({ kind, real }: Pick<Swap, "kind" | "real">): Form[] {
  const form = (source: string, key: string, cased = false): Form => ({
    source,
    key,
    write: (match) => match,
    length: 0,
    cased,
  });
  if (kind === "name")
    // A form splits a name into fields. Only capitalised words: "rose" is usually not a person.
    return nameWords(real).map((word) => {
      const spellings = [word, titled(word.toLowerCase()), word.toUpperCase()]
        .filter((each) => /^\p{Lu}/u.test(each) || !/\p{Ll}|\p{Lu}/u.test(each))
        .map(escapeRegExp);
      return form(whole(`(?:${[...new Set(spellings)].join("|")})`), compactOf(word), true);
    });
  if (kind === "dob") {
    const dates = datesLike(real).filter((text) => text.length >= 8);
    if (!dates.length) return [];
    const texts = dates.sort((a, b) => b.length - a.length).map(escapeRegExp);
    return [form(`${START}(?:${texts.join("|")})(?!\\p{N})`, "")];
  }
  if (!isShaped(kind)) return [];
  const chars = valueKey(kind, real);
  if (chars.length < 8) return [];
  return [form(whole(kind === "phone" ? phoneSource(chars) : spaced(kind, chars)), chars)];
}

/** The ways a real value may show on a page, for covering it in a screenshot. */
export function coverForms(
  value: Pick<Swap, "kind" | "real">,
): Array<{ source: string; cased?: boolean }> {
  const { kind, real } = value;
  if (kind === "secret")
    // A private key fills several lines, each drawn on its own.
    return real
      .split(/\r?\n/)
      .filter((line) => line.trim().length >= 4 && !line.startsWith("-----"))
      .map((line) => ({ source: escapeRegExp(line.trim()), cased: true }));
  const recurring = recurringForms(value).map(({ source, cased }) => ({ source, cased }));
  const written = isShaped(kind)
    ? whole(spaced(kind, valueKey(kind, real)))
    : whole(escapeRegExp(real.trim()).replace(/\s+/g, "\\s+"));
  return [...recurring, { source: written }];
}

/** Whether `text` still holds a recognisable piece of the fake. */
export function holdsFake(text: string, swap: Swap): boolean {
  const { kind, fake, real, n } = swap;
  const compact = compactOf(text);
  const holds = (chars: string) =>
    compact.includes(chars) && new RegExp(spaced(kind, chars), "iu").test(text);
  const lower = text.toLowerCase();
  switch (kind) {
    case "secret": {
      if (fake.startsWith("[")) return false;
      const pem = fake.startsWith("-----");
      const random = fake.slice(fake.indexOf("FAKE", pem ? 0 : secretPrefix(fake).length));
      return text.includes(random.slice(0, 12)) || (!pem && text.includes(fake.slice(-12)));
    }
    case "email":
      return lower.includes(fake.slice(0, fake.indexOf("@")));
    case "upi":
      return lower.includes("@upi-example");
    case "dob":
      return holdsFakeDate(text, real, n);
    case "phone":
      return holds(fake.slice(-7));
    case "aadhaar":
    case "card":
      return holds(fake.slice(0, 8)) || holds(fake.slice(-8));
    case "bank_account":
    case "iban":
      return holds(fake.slice(0, 8));
    case "pan":
      return holds(fake) || /\bZZZPZ\b/i.test(text);
    case "address":
      return /\bexample st(?:reet)?\b/i.test(text);
    case "name": {
      const [first, last] = fake.toLowerCase().split(" ");
      return (
        (last !== undefined && lower.includes(last)) ||
        (lower.includes(first!) && new RegExp(whole(escapeRegExp(first!)), "u").test(lower))
      );
    }
    case "place":
      return lower.includes(fake.toLowerCase());
    case "ip":
    case "gps":
      return text.includes(fake) && new RegExp(whole(escapeRegExp(fake)), "u").test(text);
    default:
      // Shorter ids are too plain to recognise inside other text.
      return compactOf(fake).length >= 8 && holds(fake);
  }
}
