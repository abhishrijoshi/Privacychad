import { hideEncodedForms } from "./encoded-forms.js";
import type { Form, Swap } from "./fake-forms.js";
import {
  coverForms,
  exactForm,
  findForms,
  formsOf,
  holdsFake,
  nameParts,
  nameWords,
  recurringForms,
  replaceForms,
} from "./fake-forms.js";
import type { PrivacyMode } from "./fake-values.js";
import {
  intoLayout,
  isShaped,
  keyedStart,
  makeFake,
  phoneParts,
  valueKey,
  withCaseOf,
} from "./fake-values.js";
import type { DetectOptions, LearnedDetail, PiiKind } from "./pii-detect.js";
import { detectPii } from "./pii-detect.js";

export type { PrivacyMode } from "./fake-values.js";

/**
 * Where restored text goes. `shown` is what the person reads and keeps secrets as fakes;
 * `tool` is tool-call arguments, which run locally and need the real values.
 */
export type RestoreScope = "shown" | "tool";
type PatternScope = RestoreScope | "all";

interface Fake {
  real: string;
  kind: PiiKind;
}

const BASE64 = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{24,}={0,2}(?![A-Za-z0-9+/_=-])/g;

/**
 * One run's swap table. Each real value gets one fake for the whole run, so the model sees a
 * consistent conversation and the prompt cache keeps working across turns. Held only in memory.
 *
 * Models and forms rewrite values: a phone number loses its spaces, an id its capitals. So a fake
 * is recognised in any usual layout (fake-forms.ts), and the real value takes the same layout.
 */
export class PseudonymMap {
  private readonly fakeFor = new Map<string, string>();
  private readonly realFor = new Map<string, Fake>();
  private readonly swaps = new Map<string, Swap>();
  private readonly taken = new Set<string>();
  private readonly issued = new Map<PiiKind, number>();
  /** Spellings already sent, then every other layout they may come back in; longest first. */
  private exact: Array<{ kind: PiiKind; form: Form }> = [];
  private layouts: Array<{ kind: PiiKind; form: Form }> = [];
  private recurring: Array<{ kind: PiiKind; form: Form }> = [];
  private forms: Partial<Record<PatternScope, Form[]>> = {};
  private longest = 0;
  private knownSecrets: readonly string[] = [];
  private readonly learned = new Map<string, LearnedDetail>();

  /**
   * With a chat's `key`, each fake is picked by a keyed hash of its real value, so every run of
   * the chat sends the same text and the provider's prompt cache stays valid. Without one, fakes
   * are numbered in the order details are met.
   */
  constructor(
    readonly mode: Exclude<PrivacyMode, "off">,
    private readonly knownNames: readonly string[] = [],
    private readonly key?: Buffer,
  ) {}

  /** The run's secret list grows as tools reveal values, so it is refreshed on every call. */
  setKnownSecrets(secrets: readonly string[]): void {
    this.knownSecrets = secrets;
  }

  /** Names and places the detection model found, hidden from now on wherever they recur. */
  learn(details: readonly LearnedDetail[]): void {
    for (const detail of details) {
      const key = detail.value.trim().toLowerCase();
      // Words of a fake the model saw are never a real name to hide.
      if (key && !this.learned.has(key) && !this.isFake(key)) this.learned.set(key, detail);
    }
  }

  /** The longest text a fake may come back as; 0 when nothing was swapped. */
  get longestFake(): number {
    return this.longest;
  }

  /**
   * `text` with each detail swapped for its fake; `counts` gains one per swap made, and `used`
   * gains each fake put in.
   */
  pseudonymize(text: string, counts?: Map<PiiKind, number>, used?: Set<string>): string {
    if (!text) return text;
    if (this.swaps.size) text = hideEncodedForms(text, this.swaps.values());
    const options: DetectOptions = {
      knownSecrets: [...this.knownSecrets, ...this.swappedSecrets()],
      knownNames: this.knownNames,
      learned: [...this.learned.values()],
    };
    const matches = this.withRecurring(text, detectPii(text, options));
    if (!matches.length) return text;
    // History the model already answered carries fakes from earlier turns; keep them as they are.
    const fakes = findForms(text, this.formsFor("all")).map(
      (match) => [match.start, match.end] as const,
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
    const forms = this.formsFor(scope);
    if (!forms.length || !text) return text;
    const restored = replaceForms(text, forms);
    return scope === "tool"
      ? restored.replace(BASE64, (token) => reencoded(token, forms))
      : restored;
  }

  /** Every real value this run hides, as patterns to find it on a page before a screenshot. */
  coverPatterns(): Array<{ source: string; cased?: boolean }> {
    const patterns = new Map<string, { source: string; cased?: boolean }>();
    for (const swap of this.swaps.values())
      for (const pattern of coverForms(swap)) patterns.set(pattern.source, pattern);
    for (const [real, fake] of this.fakeFor) {
      const kind = this.realFor.get(fake)?.kind;
      if (kind && kind !== "secret")
        for (const pattern of coverForms({ kind, real })) patterns.set(pattern.source, pattern);
    }
    return [...patterns.values()];
  }

  /** The kinds of detail whose fakes `text` still holds a recognisable piece of. */
  leftovers(text: string): PiiKind[] {
    const kinds = new Set<PiiKind>();
    for (const swap of this.swaps.values())
      if (!kinds.has(swap.kind) && holdsFake(text, swap)) kinds.add(swap.kind);
    return [...kinds];
  }

  /**
   * Restores `raw` from `from` up to the point a later chunk can no longer change, for text that
   * arrives in pieces: a fake split across two chunks is held until it is complete.
   */
  restoreStreamed(raw: string, from: number, final: boolean, scope: RestoreScope) {
    const forms = this.formsFor(scope);
    const cut = final ? raw.length : Math.max(from, raw.length - this.longestFake);
    let text = "";
    let position = from;
    for (const { form, start, end, text: match } of findForms(raw, forms)) {
      if (start < from) continue;
      if (start >= cut) break;
      text += raw.slice(position, start) + form.write(match);
      position = end;
    }
    const next = Math.max(position, cut);
    return { text: text + raw.slice(position, next), next };
  }

  private fakeOf(kind: PiiKind, real: string): string {
    const known = this.fakeFor.get(real);
    if (known) return known;
    const fake = this.written(kind, real);
    this.fakeFor.set(real, fake);
    if (!this.realFor.has(fake)) {
      this.realFor.set(fake, { real, kind });
      this.add(this.exact, kind, [exactForm(kind, fake, real)]);
    }
    return fake;
  }

  /** The value's fake, in the spacing and capitals this spelling of it uses. */
  private written(kind: PiiKind, real: string): string {
    if (kind === "name") {
      const part = this.namePart(real);
      if (part) return withCaseOf(real, part);
    }
    const { fake, n } = this.swapFor(kind, real);
    if (kind === "phone") return intoLayout(real, fake.slice(-phoneParts(real).national.length));
    if (isShaped(kind)) return intoLayout(real, fake);
    if (kind === "dob") return makeFake(kind, real, n, this.mode, this.key);
    return kind === "secret" ? fake : withCaseOf(real, fake);
  }

  /** The fake for one word of a full name this run knows, so both are the same person. */
  private namePart(word: string): string | undefined {
    const key = word.trim().toLowerCase();
    const holds = (name: string) => nameWords(name).some((each) => each.toLowerCase() === key);
    for (const name of [
      ...this.knownNames,
      ...[...this.learned.values()].map(({ value }) => value),
    ])
      if (holds(name)) this.swapFor("name", name);
    for (const swap of this.swaps.values()) {
      if (swap.kind !== "name" || !holds(swap.real)) continue;
      const part = nameParts(swap).find(({ real }) => real.toLowerCase().split(" ").includes(key));
      if (part) return part.fake;
    }
    return undefined;
  }

  private swapFor(kind: PiiKind, real: string): Swap {
    const key = `${kind}:${valueKey(kind, real)}`;
    const known = this.swaps.get(key);
    if (known) return known;
    let n = this.key
      ? keyedStart(this.key, kind, valueKey(kind, real))
      : (this.issued.get(kind) ?? 0);
    let fake: string;
    // Short values have few fakes; past those, two may share one rather than loop forever.
    let tries = 0;
    do fake = makeFake(kind, real, ++n, this.mode, this.key);
    while (this.taken.has(`${kind}:${fake}`) && ++tries < 1000);
    this.taken.add(`${kind}:${fake}`);
    if (!this.key) this.issued.set(kind, n);
    const swap = { kind, real, fake, n };
    this.swaps.set(key, swap);
    this.add(this.layouts, kind, formsOf(swap));
    for (const form of recurringForms(swap)) this.recurring.push({ kind, form });
    // A part that had a fake of its own takes the full name's from now on; the old one still works.
    if (kind === "name")
      for (const word of nameWords(real))
        for (const spelling of this.fakeFor.keys())
          if (spelling.toLowerCase() === word.toLowerCase()) this.fakeFor.delete(spelling);
    return swap;
  }

  private isFake(text: string): boolean {
    const words = new Set(
      [...this.swaps.values()]
        .filter(({ kind }) => kind === "name" || kind === "place" || kind === "address")
        .flatMap(({ fake }) => fake.toLowerCase().split(" ")),
    );
    return text.split(/\s+/).every((word) => words.has(word));
  }

  private swappedSecrets(): string[] {
    return [...this.swaps.values()].flatMap(({ kind, real }) => (kind === "secret" ? [real] : []));
  }

  /** `matches` plus details already hidden that recur here in another layout or without a label. */
  private withRecurring(text: string, matches: ReturnType<typeof detectPii>) {
    if (!this.recurring.length) return matches;
    const kinds = new Map(this.recurring.map(({ kind, form }) => [form, kind]));
    const again = findForms(text, [...kinds.keys()]).map(({ form, start, end, text: value }) => ({
      kind: kinds.get(form)!,
      start,
      end,
      value,
    }));
    const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
      a.start < b.end && b.start < a.end;
    const inside = (a: { start: number; end: number }, b: { start: number; end: number }) =>
      a.end - a.start < b.end - b.start;
    const added = again.filter(
      (each) => !matches.some((match) => overlaps(each, match) && inside(each, match)),
    );
    return [
      ...matches.filter((match) => !added.some((each) => overlaps(each, match))),
      ...added,
    ].sort((a, b) => a.start - b.start);
  }

  private add(list: Array<{ kind: PiiKind; form: Form }>, kind: PiiKind, forms: Form[]): void {
    for (const form of forms) {
      list.push({ kind, form });
      this.longest = Math.max(this.longest, form.length + 1);
    }
    list.sort((a, b) => b.form.length - a.form.length);
    this.forms = {};
  }

  private formsFor(scope: PatternScope): Form[] {
    this.forms[scope] ??= [...this.exact, ...this.layouts].flatMap(({ kind, form }) =>
      scope === "all" || kind !== "secret" || (scope === "tool" && this.mode !== "strict")
        ? [form]
        : [],
    );
    return this.forms[scope];
  }
}

/** Base64 text, such as a Basic login, with any fake inside it swapped back. */
function reencoded(token: string, forms: readonly Form[]): string {
  const bytes = Buffer.from(token, "base64");
  const text = bytes.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(bytes)) return token;
  const restored = replaceForms(text, forms);
  if (restored === text) return token;
  const encoded = Buffer.from(restored, "utf8").toString(
    /[-_]/.test(token) ? "base64url" : "base64",
  );
  return token.length % 4 && !token.endsWith("=") ? encoded.replace(/=+$/, "") : encoded;
}
