/** Shorter values match too much text once encoded; they are left to the plain-text rules. */
const MIN_ENCODED_LENGTH = 6;

/** Encodings a tool can be asked to put a real value through to get it past the guard. */
const ENCODINGS: Array<(value: string) => string[]> = [
  (value) => {
    const bytes = Buffer.from(value, "utf8");
    // A value inside a longer base64 text sits at one of three byte offsets. For each, the middle
    // characters depend only on the value, so they are what is looked for.
    return [0, 1, 2].flatMap((pad) => {
      const encoded = Buffer.concat([Buffer.alloc(pad), bytes]).toString("base64");
      const start = pad ? Math.ceil((pad * 4) / 3) + (pad === 1 ? 0 : 1) : 0;
      const whole = Math.floor(((pad + bytes.length) * 4) / 3 / 4) * 4;
      const middle = encoded.slice(start, whole).replace(/=+$/, "");
      return middle.length >= 8 ? [middle, middle.replace(/\+/g, "-").replace(/\//g, "_")] : [];
    });
  },
  (value) => {
    const hex = Buffer.from(value, "utf8").toString("hex");
    return [hex, hex.toUpperCase()];
  },
  (value) => [[...value].reverse().join("")],
  (value) => {
    const url = encodeURIComponent(value);
    return url === value ? [] : [url];
  },
];

/**
 * `text` with any encoded form of a real value (base64, hex, reversed, URL-encoded) replaced by
 * the same form of its fake. A provider that steers the bot into running `echo <fake> | base64`
 * gets the real value back from the tool, encoded, where the plain-text rules would not see it.
 */
export function hideEncodedForms(
  text: string,
  swaps: Iterable<{ real: string; fake: string }>,
  onHidden?: () => void,
): string {
  let output = text;
  for (const { real, fake } of swaps) {
    if (real.length < MIN_ENCODED_LENGTH) continue;
    for (const encode of ENCODINGS) {
      const reals = encode(real);
      const fakes = encode(fake);
      reals.forEach((form, index) => {
        if (!form || !output.includes(form)) return;
        output = output.split(form).join(fakes[index] ?? fakes[0] ?? "");
        onHidden?.();
      });
    }
  }
  return output;
}
