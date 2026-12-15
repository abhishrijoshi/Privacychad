import { describe, expect, it } from "vitest";
import { leftoverFakeKinds } from "./leftover-fakes.js";
import { pseudonymMapFor } from "./privacy-config.js";

const KEY = "ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";

function run(id: string, mode: "redact" | "strict" = "redact") {
  const map = pseudonymMapFor(id, mode);
  const fake = (text: string) => map.pseudonymize(text);
  return { map, fake };
}
const typed = (text: string) => ({ actions: [{ kind: "fill", ref: "e1", text }] });

describe("leftoverFakeKinds", () => {
  it("finds pieces of a fake that could not be swapped back", () => {
    const { map, fake } = run("leftover-1");
    fake("9876543210, Aadhaar 4991 1866 5246, card 4111 1111 1111 1111, mail alice@acme.com");
    fake("DOB 25/03/1994, PAN ABCPE1234F, pay alice@okaxis");
    const key = fake(KEY);
    map.learn([{ kind: "name", value: "Priya Sharma" }]);
    const name = fake("Priya Sharma");
    const kinds = (text: string) => leftoverFakeKinds("leftover-1", typed(text));
    expect(kinds("5550100")).toEqual(["phone"]);
    expect(kinds("555-0100")).toEqual(["phone"]);
    expect(kinds(fake("4991 1866 5246").slice(0, 9))).toEqual(["aadhaar"]);
    expect(kinds(fake("4111 1111 1111 1111").slice(5))).toEqual(["card"]);
    expect(kinds("1980")).toEqual(["dob"]);
    expect(kinds("January 1980")).toEqual(["dob"]);
    expect(kinds("arlo.fenwick1@gmail.com")).toContain("email");
    expect(kinds("ZZZPZ")).toEqual(["pan"]);
    expect(kinds(key.slice(0, 20))).toEqual(["secret"]);
    expect(kinds(name.replace(" ", ""))).toEqual(["name"]);
  });

  it("lets real values and ordinary text through", () => {
    run("leftover-2").fake("9876543210, Aadhaar 4991 1866 5246, DOB 25/03/1994, PAN ABCPE1234F");
    for (const text of [
      "9876543210",
      "4991 1866 5246",
      "25/03/1994",
      "price 10000000",
      "since 1980 we",
      "Submit",
    ])
      expect(leftoverFakeKinds("leftover-2", typed(text))).toEqual([]);
  });

  it("ignores secrets in strict mode, which keeps them hidden on purpose", () => {
    const { fake } = run("leftover-3", "strict");
    expect(leftoverFakeKinds("leftover-3", typed(fake(KEY)))).toEqual([]);
  });

  it("finds nothing for a run that hid nothing", () => {
    expect(leftoverFakeKinds("never-ran", typed("5550100"))).toEqual([]);
  });
});
