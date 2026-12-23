import type { HomeTask } from "@rakazo/core";
import { expect, it } from "vitest";
import { chooseReview, closeReview, NO_REVIEW } from "./review-choice";

const task = (key: string, waitingMessageId = `${key}-1`): HomeTask => ({
  key,
  waitingMessageId,
  state: "needs_you",
  title: key,
  priority: "normal",
  botId: null,
  botName: null,
  groupId: null,
  ticketId: null,
  runId: null,
  progress: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const [a, b, urgent] = [task("a"), task("b"), task("urgent")];

it("offers the first task and never swaps it for a newer one", () => {
  const first = chooseReview(NO_REVIEW, [a, b], null);
  expect(first.task).toBe(a);
  const later = chooseReview(first, [urgent, a, b], null);
  expect(later.task).toBe(a);
  expect(chooseReview(later, [urgent, a, b], null)).toBe(later);
});

it("shows the opened task and keeps it when another sheet replaces the request", () => {
  const opened = chooseReview(NO_REVIEW, [a, b], "b");
  expect(opened.task).toBe(b);
  expect(chooseReview(opened, [a, b], null).task).toBe(b);
});

it("moves on after an answer, rests when all are closed, and opens a closed one again", () => {
  const closedA = closeReview(chooseReview(NO_REVIEW, [a, b], null));
  // The answered task can stay in the list until the next read.
  const next = chooseReview(closedA, [a, b], null);
  expect(next.task).toBe(b);
  const none = chooseReview(closeReview(next), [a, b], null);
  expect(none.task).toBeNull();
  expect(chooseReview(none, [a, b], "a").task).toBe(a);
  // A new question from the same task is offered.
  expect(chooseReview(none, [task("a", "a-2"), b], null).task?.waitingMessageId).toBe("a-2");
});
