import { TICKET_TITLE_MAX_LENGTH } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { taskFromText } from "./home-start.js";

it("keeps a short line as the title alone", () => {
  expect(taskFromText("  Book a   train ")).toEqual({ title: "Book a train" });
});

it("keeps every word of longer text below its title", () => {
  expect(taskFromText("Book a train\nMorning, two seats")).toEqual({
    title: "Book a train",
    description: "Book a train\nMorning, two seats",
  });
  const long = "word ".repeat(80).trim();
  const task = taskFromText(long);
  expect(task.title.length).toBeLessThanOrEqual(TICKET_TITLE_MAX_LENGTH);
  expect(task.title.endsWith("word…")).toBe(true);
  expect(task.description).toBe(long);
});
