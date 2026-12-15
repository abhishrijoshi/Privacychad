import { describe, expect, it } from "vitest";
import type { PiiKind } from "./pii-detect.js";
import { PseudonymMap } from "./pseudonymize.js";

const compact = (text: string) => text.replace(/[^A-Za-z0-9]/g, "");
const grouped = (text: string, separator = " ") =>
  compact(text).replace(/(.{4})(?=.)/g, `$1${separator}`);
const lower = (text: string) => text.toLowerCase();
const upper = (text: string) => text.toUpperCase();

/** How a model or a form may rewrite a value; applied to the fake, it must give the real one. */
type Layout = (value: string) => string;

const KEY = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
const PEM = "-----BEGIN PRIVATE KEY-----\nMIIabc123\nxyz789==\n-----END PRIVATE KEY-----";

/** A kind added without a layout here fails typecheck, so no detail ships untested. */
const CASES: Record<PiiKind, Array<{ text: string; real: string; layouts: Layout[] }>> = {
  phone: [
    {
      text: "call 9876543210",
      real: "9876543210",
      layouts: [
        (v) => `${v.slice(0, 5)} ${v.slice(5)}`,
        (v) => `${v.slice(0, 5)}-${v.slice(5)}`,
        (v) => `(${v.slice(0, 3)}) ${v.slice(3, 6)}-${v.slice(6)}`,
        (v) => `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6)}`,
        (v) => `+91${v}`,
        (v) => `+91 ${v}`,
        (v) => `91${v}`,
        (v) => `0091${v}`,
        (v) => `0${v}`,
      ],
    },
    {
      text: "call +91 98765 43210",
      real: "+91 98765 43210",
      layouts: [compact, (v) => `+${compact(v)}`],
    },
    { text: "call +44 7911 123456", real: "+44 7911 123456", layouts: [compact] },
  ],
  aadhaar: [
    {
      text: "Aadhaar 4991 1866 5246",
      real: "4991 1866 5246",
      layouts: [compact, (v) => grouped(v, "-")],
    },
  ],
  pan: [
    {
      text: "PAN ABCPE1234F",
      real: "ABCPE1234F",
      layouts: [lower, (v) => `${v.slice(0, 5)} ${v.slice(5, 9)} ${v.slice(9)}`],
    },
  ],
  card: [
    {
      text: "card 4111 1111 1111 1111",
      real: "4111 1111 1111 1111",
      layouts: [compact, (v) => grouped(v, "-")],
    },
    {
      text: "card 378282246310005",
      real: "378282246310005",
      layouts: [(v) => `${v.slice(0, 4)} ${v.slice(4, 10)} ${v.slice(10)}`],
    },
  ],
  iban: [
    {
      text: "IBAN GB82 WEST 1234 5698 7654 32",
      real: "GB82 WEST 1234 5698 7654 32",
      layouts: [compact, lower],
    },
  ],
  bank_account: [
    { text: "account number 123456789012", real: "123456789012", layouts: [grouped] },
    { text: "IFSC HDFC0001234", real: "HDFC0001234", layouts: [lower] },
  ],
  ssn: [{ text: "SSN 123-45-6789", real: "123-45-6789", layouts: [compact] }],
  passport: [
    {
      text: "passport K1234567",
      real: "K1234567",
      layouts: [lower, (v) => `${v.slice(0, 1)} ${v.slice(1)}`],
    },
  ],
  driving_licence: [
    {
      text: "DL KA0120110012345",
      real: "KA0120110012345",
      layouts: [lower, (v) => `${v.slice(0, 4)} ${v.slice(4)}`],
    },
  ],
  vehicle: [
    {
      text: "car MH 12 AB 1234",
      real: "MH 12 AB 1234",
      layouts: [compact, lower, (v) => v.replace(/ /g, "-")],
    },
  ],
  postal_code: [
    { text: "pincode 560001", real: "560001", layouts: [(v) => `${v.slice(0, 3)} ${v.slice(3)}`] },
  ],
  mac: [
    {
      text: "mac AC:DE:48:00:11:22",
      real: "AC:DE:48:00:11:22",
      layouts: [lower, (v) => v.replace(/:/g, "-")],
    },
  ],
  email: [
    {
      text: "mail alice@acme.com",
      real: "alice@acme.com",
      layouts: [encodeURIComponent, (v) => v.split("@")[0]!],
    },
  ],
  upi: [{ text: "pay alice@okaxis", real: "alice@okaxis", layouts: [encodeURIComponent] }],
  address: [{ text: "at 221 Baker Street", real: "221 Baker Street", layouts: [upper] }],
  ip: [{ text: "host 10.1.2.3", real: "10.1.2.3", layouts: [(v) => `${v}:80`] }],
  gps: [
    {
      text: "at 12.971599, 77.594566",
      real: "12.971599, 77.594566",
      layouts: [(v) => v.split(", ")[0]!, (v) => v.split(", ")[1]!],
    },
  ],
  name: [
    {
      text: "ask Priya Sharma",
      real: "Priya Sharma",
      layouts: [
        upper,
        lower,
        (v) => v.split(" ")[0]!,
        (v) => v.split(" ")[1]!,
        (v) => upper(v.split(" ").reverse().join("/")),
      ],
    },
  ],
  place: [{ text: "in Indiranagar", real: "Indiranagar", layouts: [upper] }],
  dob: [
    {
      text: "DOB 25/03/1994",
      real: "25/03/1994",
      layouts: [(v) => v.replace(/\//g, "-"), (v) => v.split("/").reverse().join("-")],
    },
  ],
  secret: [
    {
      text: `key sk-ant-api03-${KEY}`,
      real: `sk-ant-api03-${KEY}`,
      layouts: [(v) => `KEY="${v}"`, (v) => `x_${v}`, encodeURIComponent],
    },
    { text: `key ghp_${KEY}`, real: `ghp_${KEY}`, layouts: [(v) => `https://${v}@github.com/a/b`] },
    { text: "password=Hunter2!xYz9", real: "Hunter2!xYz9", layouts: [(v) => `"${v}"`] },
    { text: PEM, real: PEM, layouts: [(v) => v.replace(/\n/g, "\\n")] },
    {
      text: `key ghp_${KEY}`,
      real: `ghp_${KEY}`,
      layouts: [(v) => Buffer.from(`user:${v}`).toString("base64")],
    },
  ],
};

function mapFor(text: string) {
  const map = new PseudonymMap("redact", ["Priya Sharma"]);
  map.learn([{ kind: "place", value: "Indiranagar" }]);
  const sent = map.pseudonymize(text);
  return { map, sent };
}

const fakeIn = (text: string, real: string, sent: string) => {
  const start = text.indexOf(real);
  return sent.slice(start, sent.length - (text.length - start - real.length));
};

describe("a fake retyped in another layout", () => {
  const rows = Object.entries(CASES).flatMap(([kind, cases]) =>
    cases.flatMap(({ text, real, layouts }) =>
      [(value: string) => value, ...layouts].map((layout) => ({
        kind,
        text,
        real,
        layout,
        expected: layout(real),
      })),
    ),
  );
  it.each(rows)("comes back real: $kind as $expected", ({ text, real, layout, expected }) => {
    const { map, sent } = mapFor(text);
    expect(sent).not.toContain(real);
    const typed = layout(fakeIn(text, real, sent));
    expect(typed).not.toBe(expected);
    expect(map.restore(typed, "tool")).toBe(expected);
    expect(map.restore(`{"v":"${typed}"}, next`, "tool")).toBe(`{"v":"${expected}"}, next`);
    expect(map.leftovers(map.restore(typed, "tool"))).toEqual([]);
  });
});

describe("fakes", () => {
  it("keep a phone number's shape and country code", () => {
    expect(mapFor("9876543210").sent).toBe("2015550100");
    expect(mapFor("+91 98765 43210").sent).toBe("+91 20155 50100");
  });

  it("are one per value, however it is written", () => {
    const { map } = mapFor("9876543210");
    expect(map.pseudonymize("+91 98765 43210")).toBe("+91 20155 50100");
    expect(map.pseudonymize("on file: 919876543210")).toBe("on file: 912015550100");
    expect(map.pseudonymize("9876543211")).not.toBe("2015550100");
  });

  it("stay distinct and reversible for many values of a kind", () => {
    const map = new PseudonymMap("redact");
    const reals = Array.from({ length: 250 }, (_, index) => String(9876500000 + index));
    const fakes = reals.map((real) => map.pseudonymize(real));
    expect(new Set(fakes).size).toBe(250);
    expect(fakes.map((fake) => map.restore(fake, "tool"))).toEqual(reals);
    const names = Array.from({ length: 80 }, (_, index) => `Realname${index} Family${index}`);
    map.learn(names.map((value) => ({ kind: "name", value })));
    const hidden = names.map((name) => map.pseudonymize(name));
    expect(new Set(hidden.flatMap((name) => name.split(" "))).size).toBe(160);
    expect(hidden.map((name) => map.restore(name, "tool"))).toEqual(names);
  });

  it("come back inside links and in the capitals a form wants", () => {
    const { map } = mapFor("9876543210");
    expect(map.restore("?p=%2B912015550100", "tool")).toBe("?p=%2B919876543210");
    const typed = mapFor("ask priya sharma").map;
    expect(typed.restore("Arlo Fenwick", "tool")).toBe("Priya Sharma");
    expect(typed.restore("ARLO", "tool")).toBe("PRIYA");
    expect(typed.restore("arlo fenwick", "tool")).toBe("priya sharma");
  });

  it("drop a +1 the model added to a number written without a country code", () => {
    const { map } = mapFor("9876543210");
    expect(map.restore("+1 201 555 0100", "tool")).toBe("987 654 3210");
    expect(map.restore("+12015550100", "tool")).toBe("9876543210");
  });

  it("hide a recurring detail that has lost its label", () => {
    const { map } = mapFor("account number 123456789012");
    expect(map.pseudonymize("saved: 1234 5678 9012")).not.toContain("1234");
    const password = mapFor("password=Hunter2!xYz9").map;
    expect(password.pseudonymize("typed Hunter2!xYz9 again")).not.toContain("Hunter2");
  });

  it("are never learned as real names", () => {
    const { map } = mapFor("ask Priya Sharma");
    map.learn([
      { kind: "name", value: "Fenwick" },
      { kind: "name", value: "Arlo Fenwick" },
    ]);
    expect(map.pseudonymize("Dear Fenwick")).toBe("Dear Fenwick");
    expect(map.restore("Fenwick", "tool")).toBe("Sharma");
  });

  it("are shared between a full name and its parts", () => {
    const { map } = mapFor("ask Priya Sharma");
    map.learn([{ kind: "name", value: "Priya" }]);
    expect(map.pseudonymize("Priya")).toBe("Arlo");
  });
});

describe("patterns that cover a screenshot", () => {
  const { map } = mapFor(
    "ask Priya Sharma, 9876543210, Aadhaar 4991 1866 5246, DOB 25/03/1994, mail alice@acme.com",
  );
  const covers = (text: string) =>
    map
      .coverPatterns()
      .some(({ source, cased }) => new RegExp(source, cased ? "u" : "iu").test(text));

  it.each([
    "Priya",
    "SHARMA",
    "priya sharma",
    "+91 98765 43210",
    "4991-1866-5246",
    "1994-03-25",
    "Alice@Acme.com",
  ])("find %s", (text) => expect(covers(text)).toBe(true));

  it.each(["the sharp price", "Rs 12,564 on 18 Dec", "Arlo Fenwick"])("leave %s", (text) =>
    expect(covers(text)).toBe(false),
  );
});

describe("a hidden full name", () => {
  it("stays hidden in split fields, with the matching part of its fake", () => {
    const { map } = mapFor("ask Priya Sharma");
    const page = 'textbox "First name": Priya; textbox "Last name": Sharma; SHARMA/PRIYA';
    const sent = map.pseudonymize(page);
    expect(sent).toBe('textbox "First name": Arlo; textbox "Last name": Fenwick; FENWICK/ARLO');
    expect(map.restore(sent, "tool")).toBe(page);
  });

  it("gives its parts one fake, whichever was seen first", () => {
    const map = new PseudonymMap("redact");
    map.learn([{ kind: "name", value: "Sharma" }]);
    const alone = map.pseudonymize("Sharma");
    map.learn([{ kind: "name", value: "Priya Sharma" }]);
    const [, last] = map.pseudonymize("Priya Sharma").split(" ");
    expect(map.pseudonymize("Sharma")).toBe(last);
    expect(map.restore(alone, "tool")).toBe("Sharma");
    const together = new PseudonymMap("redact");
    together.learn([
      { kind: "name", value: "Sharma" },
      { kind: "name", value: "Priya Sharma" },
    ]);
    expect(together.pseudonymize("Sharma, Priya Sharma")).toBe("Fenwick, Arlo Fenwick");
  });

  it("leaves lowercase words and short parts readable", () => {
    const map = new PseudonymMap("redact", ["Rose Li"]);
    map.pseudonymize("Rose Li");
    expect(map.pseudonymize("prices rose; Li-ion battery")).toBe("prices rose; Li-ion battery");
  });
});

describe("birth dates", () => {
  it("come back in the common formats when day and month are clear", () => {
    const { map, sent } = mapFor("DOB 25/03/1994");
    expect(sent).toBe("DOB 13/01/1980");
    for (const [typed, real] of [
      ["1980-01-13", "1994-03-25"],
      ["13 Jan 1980", "25 Mar 1994"],
      ["13 January 1980", "25 March 1994"],
      ["January 13, 1980", "March 25, 1994"],
      ["01/13/1980", "03/25/1994"],
      ["13JAN1980", "25MAR1994"],
      ["19800113", "19940325"],
      ["1980-01-13T00:00:00Z", "1994-03-25T00:00:00Z"],
    ] as const)
      expect(map.restore(typed, "tool")).toBe(real);
  });

  it("are not guessed when day and month could be swapped", () => {
    const { map, sent } = mapFor("DOB 12/03/1994");
    expect(map.restore(sent, "tool")).toBe("DOB 12/03/1994");
    expect(map.restore("13-01-1980", "tool")).toBe("12-03-1994");
    expect(map.restore("1980-01-13", "tool")).toBe("1980-01-13");
    expect(map.leftovers("1980-01-13")).toEqual(["dob"]);
  });
});

describe("restoring", () => {
  it("leaves longer and unrelated numbers alone", () => {
    const { map } = mapFor("9876543210, Aadhaar 4991 1866 5246, DOB 25/03/1994");
    for (const text of [
      "92015550100777",
      "order 1980",
      "555 items",
      "total 10000000",
      "a2015550100b",
    ])
      expect(map.restore(text, "tool")).toBe(text);
  });

  it("never shows a secret in chat or restores one in strict mode, in any layout", () => {
    const { map, sent } = mapFor(PEM);
    const escaped = sent.replace(/\n/g, "\\n");
    expect(map.restore(escaped, "shown")).toBe(escaped);
    const strict = new PseudonymMap("strict");
    const hidden = strict.pseudonymize(`key ghp_${KEY}`);
    expect(strict.restore(hidden, "tool")).toBe(hidden);
    const encoded = Buffer.from(hidden).toString("base64");
    expect(strict.restore(encoded, "tool")).toBe(encoded);
  });

  it("swaps a reformatted number back at every split of a streamed reply", () => {
    const { map } = mapFor("+91 98765 43210");
    const raw = "I entered (201) 555-0100 and +91-20155-50100 for you.";
    for (let split = 0; split <= raw.length; split++) {
      const first = map.restoreStreamed(raw.slice(0, split), 0, false, "shown");
      const rest = map.restoreStreamed(raw, first.next, true, "shown");
      expect(first.text + rest.text).toBe("I entered (987) 654-3210 and +91-98765-43210 for you.");
    }
  });
});
