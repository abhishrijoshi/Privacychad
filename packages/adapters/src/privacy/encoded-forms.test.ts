import { describe, expect, it } from "vitest";
import { hideEncodedForms } from "./encoded-forms.js";

const swap = { real: "priya.sharma@example.org", fake: "asha.rao@example.net" };
const encode = (text: string) => Buffer.from(text).toString("base64");

describe("hideEncodedForms", () => {
  it.each(["", "x", "xy", "To: "])("finds a real value in base64 after %j", (before) => {
    const output = hideEncodedForms(encode(`${before}${swap.real} ok`), [swap]);
    expect(Buffer.from(output, "base64").toString()).not.toContain(swap.real);
  });

  it("finds hex, reversed and URL-encoded forms", () => {
    const hex = Buffer.from(swap.real).toString("hex");
    const reversed = [...swap.real].reverse().join("");
    const url = encodeURIComponent(swap.real);
    const output = hideEncodedForms(`${hex} ${reversed} ${url}`, [swap]);
    expect(output).not.toContain(hex);
    expect(output).not.toContain(reversed);
    expect(output).not.toContain(url);
  });

  it("leaves text without a real value alone", () => {
    expect(hideEncodedForms("nothing to see", [swap])).toBe("nothing to see");
  });
});
