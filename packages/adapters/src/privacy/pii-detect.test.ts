import { describe, expect, it } from "vitest";
import { detectPii } from "./pii-detect.js";

const found = (text: string, options?: Parameters<typeof detectPii>[1]) =>
  detectPii(text, options).map(({ kind, value }) => [kind, value]);

describe("detectPii", () => {
  it.each([
    ["mail alice.smith@acme.co.uk today", "email", "alice.smith@acme.co.uk"],
    ["call +91 98765 43210 now", "phone", "+91 98765 43210"],
    ["call 9876543210", "phone", "9876543210"],
    ["call (415) 555-2671", "phone", "(415) 555-2671"],
    ["card 4111 1111 1111 1111 exp", "card", "4111 1111 1111 1111"],
    ["IBAN GB82 WEST 1234 5698 7654 32", "iban", "GB82 WEST 1234 5698 7654 32"],
    ["PAN ABCPE1234F", "pan", "ABCPE1234F"],
    ["SSN 123-45-6789", "ssn", "123-45-6789"],
    ["passport no: K1234567", "passport", "K1234567"],
    ["DOB: 14/02/1991", "dob", "14/02/1991"],
    ["pay me at alice@okaxis", "upi", "alice@okaxis"],
    ["account number 123456789012", "bank_account", "123456789012"],
    ["IFSC HDFC0001234", "bank_account", "HDFC0001234"],
    ["car MH 12 AB 1234", "vehicle", "MH 12 AB 1234"],
    ["server at 203.0.113.9", "ip", "203.0.113.9"],
    ["mac 3C:22:FB:12:34:56", "mac", "3C:22:FB:12:34:56"],
    ["at 12.971599, 77.594566", "gps", "12.971599, 77.594566"],
    ["ship to 221 Baker Street, London", "address", "221 Baker Street"],
    ["pincode: 560001", "postal_code", "560001"],
    ["my pan is abcpe1234f", "pan", "abcpe1234f"],
    ["pan card: ABCPE 1234 F", "pan", "ABCPE 1234 F"],
    ["ABCPE-1234-F", "pan", "ABCPE-1234-F"],
    ["my birthday is 25/03/1994", "dob", "25/03/1994"],
    ["date of birth is 25 March 1994", "dob", "25 March 1994"],
    ["my passport number is K1234567", "passport", "K1234567"],
    ["account number is 123456789012", "bank_account", "123456789012"],
    ["whatsapp 919876543210", "phone", "919876543210"],
    ["api key: 9fQ2xLr7Tz1mWv8KpB3n", "secret", "9fQ2xLr7Tz1mWv8KpB3n"],
    ["access token is 9fQ2xLr7Tz1mWv8KpB3n", "secret", "9fQ2xLr7Tz1mWv8KpB3n"],
  ])("finds %s", (text, kind, value) => {
    expect(found(text)).toContainEqual([kind, value]);
  });

  it("finds an Aadhaar number only when its check digit is right", () => {
    expect(found("Aadhaar 4991 1866 5246")).toContainEqual(["aadhaar", "4991 1866 5246"]);
    expect(found("Aadhaar 4991 1866 5247")).not.toContainEqual(["aadhaar", "4991 1866 5247"]);
  });

  it.each([
    ["sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"],
    ["sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123"],
    ["sk-or-v1-0123456789abcdef0123456789abcdef0123456789abcdef"],
    ["ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"],
    ["github_pat_11ABCDEFG0123456789_abcdefghijklmnop"],
    ["AKIAIOSFODNN7EXAMPLE"],
    ["AIzaSyA-1234567890abcdefghijklmnopqrstu"],
    ["xoxb-1234567890-abcdefghij"],
    ["sk_live_AbCdEfGhIjKlMnOp1234"],
    [
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
    ],
  ])("finds the key %s", (key) => {
    expect(found(`use ${key} please`)).toEqual([["secret", key]]);
  });

  it("finds secrets by their label and leaves the label readable", () => {
    expect(found("Authorization: Bearer abcDEF123456ghiJKL789")).toEqual([
      ["secret", "abcDEF123456ghiJKL789"],
    ]);
    expect(found("password=hunter2!!")).toEqual([["secret", "hunter2!!"]]);
    expect(found("api_key: 9fQ2xLr7Tz1mWv8KpB3n")).toEqual([["secret", "9fQ2xLr7Tz1mWv8KpB3n"]]);
    expect(found("postgres://admin:s3cretPass@db.internal/app")).toEqual([
      ["secret", "s3cretPass"],
    ]);
    expect(found("GET /data?token=abcdef123456")).toEqual([["secret", "abcdef123456"]]);
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----";
    expect(found(pem)).toEqual([["secret", pem]]);
  });

  it("finds a secret the run already knows, whatever its shape", () => {
    expect(found("the code is plainwordsecret", { knownSecrets: ["plainwordsecret"] })).toEqual([
      ["secret", "plainwordsecret"],
    ]);
  });

  it("finds listed names as whole words in any case", () => {
    expect(
      found("ask priya sharma, not Priyanka", { knownNames: ["Priya Sharma", "Priya"] }),
    ).toEqual([["name", "priya sharma"]]);
  });

  it.each([
    ["a card number that fails the Luhn check", "4111 1111 1111 1112"],
    ["a git commit hash", "commit 3f786850e387550fdab836ed7e6dc881de23001b"],
    ["a UUID", "id 123e4567-e89b-12d3-a456-426614174000"],
    ["a low-entropy token value", "token: aaaaaaaaaaaaaaaa"],
    ["a version number", "node 24.15.0"],
    ["loopback", "listen on 127.0.0.1"],
    [
      "words after a label",
      "passport is required, the pan is hot, birthday is soon, api key is missing",
    ],
    ["a lowercase product code", "model hello1234x"],
    ["a plain sentence", "The meeting is on Tuesday at 10."],
  ])("ignores %s", (_, text) => {
    expect(found(text)).toEqual([]);
  });

  it("never returns overlapping matches", () => {
    const matches = detectPii(
      "key sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz0123 mail a@b.io +1 415 555 2671",
    );
    for (const [index, match] of matches.entries()) {
      expect(match.start).toBeGreaterThanOrEqual(matches[index - 1]?.end ?? 0);
    }
  });
});
