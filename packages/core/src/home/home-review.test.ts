import type { MessageBlock } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import type { AskBlock } from "./home-review.js";
import { askOutcome, homeReview, pendingAsk } from "./home-review.js";

const ask = (extra: Partial<AskBlock> = {}): AskBlock => ({
  kind: "ask",
  text: "Which day?",
  status: "pending",
  ...extra,
});
const approval = { approvalEffectId: "effect-1" };
const keys = { to: "to", body: "body", subject: "subject" };

describe("homeReview", () => {
  it("carries the whole address, subject and text of an email", () => {
    expect(
      homeReview(
        ask({
          ...approval,
          text: "Gmail",
          outgoingDraft: {
            source: "Gmail",
            values: { kind: "email", to: "sam@example.test", subject: "Hello", body: "Hi Sam" },
            keys,
          },
        }),
      ),
    ).toEqual({
      kind: "send",
      via: "Gmail",
      channel: "email",
      to: "sam@example.test",
      subject: "Hello",
      body: "Hi Sam",
    });
  });

  it("names everyone the agent's own email goes to, copies included", () => {
    expect(
      homeReview(
        ask({
          ...approval,
          text: "Send email to ada@example\\.test \\(Cc: sam@example\\.test\\)?",
          detail: "Hello\n\nHi both",
          emailEnvelope: { to: ["ada@example.test"], cc: ["sam@example.test"] },
        }),
      ),
    ).toEqual({
      kind: "send",
      via: "email",
      channel: "email",
      to: "ada@example.test, sam@example.test",
      subject: "Hello",
      body: "Hi both",
    });
  });

  it("names no recipient for a public post", () => {
    const review = homeReview(
      ask({
        ...approval,
        outgoingDraft: {
          source: "X",
          values: { kind: "post", body: "Hello all" },
          keys: { body: "text" },
        },
      }),
    );
    expect(review).toMatchObject({ kind: "send", channel: "post", to: null, subject: null });
  });

  it("reads a payment's site from its title and its total as the page wrote it", () => {
    expect(
      homeReview(
        ask({
          ...approval,
          text: "Pay on shop\\_one.example.test?",
          receipt: {
            button: "Place order",
            items: [{ name: "Two seats", amount: "₹11,840" }],
            more: { count: 3, atLeast: true },
            amount: "₹11,840",
            amountSource: "page",
          },
        }),
      ),
    ).toEqual({
      kind: "pay",
      site: "shop_one.example.test",
      total: "₹11,840",
      totalFrom: "page",
      pageTotal: null,
      items: [{ name: "Two seats", amount: "₹11,840" }],
      more: { count: 3, atLeast: true },
      button: "Place order",
    });
  });

  it("takes the site at the end of a saved card's payment, not one inside the card's name", () => {
    expect(
      homeReview(
        ask({
          ...approval,
          text: "Pay with Card on file.example.test on shop.example.test?",
          receipt: { items: [], amount: "$5", amountSource: "button", total: "$20" },
        }),
      ),
    ).toMatchObject({
      site: "shop.example.test",
      total: "$5",
      totalFrom: "button",
      pageTotal: "$20",
    });
  });

  it("leaves an unknown site and total unknown", () => {
    expect(
      homeReview(
        ask({
          ...approval,
          text: "Complete a payment on this page?",
          receipt: { items: [], amountSource: "page" },
        }),
      ),
    ).toMatchObject({ kind: "pay", site: null, total: null, button: null });
  });

  it("never carries what a secret request asks for", () => {
    expect(homeReview(ask({ input: "secret", text: "Your password", detail: "x" }))).toEqual({
      kind: "secret",
    });
  });

  it("keeps any other card as its question and detail", () => {
    expect(homeReview(ask({ detail: "Both work." }))).toEqual({
      kind: "question",
      text: "Which day?",
      detail: "Both work.",
    });
  });
});

describe("pendingAsk", () => {
  it("finds the card that still waits, past settled ones and other blocks", () => {
    const waiting = ask({ text: "Now?" });
    const blocks: MessageBlock[] = [
      { kind: "text", text: "Hello" },
      ask({ status: "answered", answer: "Monday" }),
      ask({ expired: true }),
      ask({ input: "secret", dismissed: true }),
      waiting,
    ];
    expect(pendingAsk(blocks)).toBe(waiting);
    expect(askOutcome(blocks)).toBeNull();
    expect(pendingAsk(blocks.slice(0, 4))).toBeNull();
  });
});

describe("askOutcome", () => {
  it.each([
    [ask({ ...approval, status: "answered", answer: "allow" }), "approved"],
    [ask({ ...approval, status: "answered", answer: "always" }), "approved"],
    [ask({ ...approval, status: "answered", answer: "deny" }), "denied"],
    [ask({ ...approval, status: "answered", answer: "deny", expired: true }), "expired"],
    [ask({ status: "answered", input: "secret", dismissed: true }), "dismissed"],
    [ask({ status: "answered", answer: "Monday" }), "answered"],
  ] as const)("says how a settled card ended", (block, outcome) => {
    expect(askOutcome([block])).toBe(outcome);
  });

  it("says nothing when there is no card", () => {
    expect(askOutcome([{ kind: "text", text: "Hello" }])).toBeNull();
  });
});
