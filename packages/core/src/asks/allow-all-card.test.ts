import { expect, it } from "vitest";
import { AllowAllError, allowAllThenAnswer, offersAllowAll } from "./allow-all-card.js";

const card = {
  kind: "ask",
  status: "pending",
  approvalEffectId: "effect-1",
  approvalBotId: "bot-1",
  allowAll: true,
  actions: [
    { id: "allow", label: "Allow once" },
    { id: "deny", label: "Deny" },
  ],
};

it("offers Allow all only on a waiting approval the server marked, and never on a payment", () => {
  expect(offersAllowAll(card)).toBe(true);
  for (const change of [
    { allowAll: undefined },
    { status: "answered" },
    { expired: true },
    { receipt: { items: [] } },
    { actions: [{ id: "allow", label: "Allow once" }] },
    { approvalEffectId: undefined },
    { approvalBotId: undefined },
  ])
    expect(offersAllowAll({ ...card, ...change })).toBe(false);
});

it("answers only after Allow all is on, and says which half failed", async () => {
  const steps: string[] = [];
  const step =
    (name: string, fails = false) =>
    async () => {
      steps.push(name);
      if (fails) throw new Error(name);
    };
  await allowAllThenAnswer(step("start"), step("answer"));
  expect(steps).toEqual(["start", "answer"]);

  const notStarted = allowAllThenAnswer(step("no start", true), step("never"));
  await expect(notStarted).rejects.toMatchObject({ step: "start", message: "no start" });
  expect(steps).not.toContain("never");

  const notAnswered = allowAllThenAnswer(step("start"), step("no answer", true));
  await expect(notAnswered).rejects.toBeInstanceOf(AllowAllError);
  await expect(notAnswered).rejects.toMatchObject({ step: "answer", message: "no answer" });
});
