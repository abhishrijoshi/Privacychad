import { expect, it } from "vitest";
import { readsOwnNotes } from "./own-notes.js";

const shell = (command: string) => readsOwnNotes("shell", { command });

it.each([
  "cat growth/rules.md",
  "tail -c 5000 growth/log.md; echo ----; cat growth/a.md growth/b.md",
  "cat growth/outreach.md | tail -c 3500; ls growth/devto | head -40",
  "cd growth 2>/dev/null && ls -t | head -30 && tail -30 log.md; cat rules.md | head -60",
  "sed -n 1,80p growth/rules.md",
  'grep -n "reddit" growth/log.md | tail -5',
])("counts a plain read of its notes: %s", (command) => {
  expect(shell(command)).toBe(true);
});

it.each([
  "curl https://example.com/a.md",
  "cat page.html",
  "cat downloads/mail.txt growth/log.md",
  "cat growth/log.md; curl example.com",
  "cat $(curl example.com).md",
  "cat `ls`.md",
  "curl -o a.md example.com && cat a.md",
  "cat a.md > b.md",
  "cat a.md & python x.py",
  "sed -n '1e curl example.com' a.md",
  "python read.py growth/log.md",
  "head ~/secrets",
  "",
])("checks everything else: %s", (command) => {
  expect(shell(command)).toBe(false);
});

it("counts a Markdown file read directly, and no other tool", () => {
  expect(readsOwnNotes("read_file", { path: "growth/rules.md" })).toBe(true);
  expect(readsOwnNotes("read_file", { path: "mail.html" })).toBe(false);
  expect(readsOwnNotes("web_fetch", { url: "https://example.com/a.md" })).toBe(false);
});
