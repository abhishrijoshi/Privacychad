// @vitest-environment jsdom
import { Toaster } from "@rakazo/ui-web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  recordMessageSent,
  resetStarPromptSessionForTests,
  STAR_PROMPT_DISMISSED_KEY,
  STAR_PROMPT_SENT_KEY,
} from "./github-star-prompt";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  localStorage.clear();
  resetStarPromptSessionForTests();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Toaster />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const prompt = () => document.querySelector('[aria-label="Star on GitHub"]');

async function send(times: number) {
  for (let i = 0; i < times; i++) await act(async () => recordMessageSent());
}

it("never asks while privacychad has no repository to star", async () => {
  await send(8);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(prompt()).toBeNull();
  expect(localStorage.getItem(STAR_PROMPT_SENT_KEY)).toBeNull();
  expect(localStorage.getItem(STAR_PROMPT_DISMISSED_KEY)).toBeNull();
});
