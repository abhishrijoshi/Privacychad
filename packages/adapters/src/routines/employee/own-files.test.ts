import { describe, expect, it } from "vitest";
import { deletesOwnFiles } from "./own-files.js";

describe("deletesOwnFiles", () => {
  it.each([
    "rm -rf growth/devto growth/ph 2>/dev/null; df -h .",
    "rm -rf /home/agent/.cache /home/agent/.config/chromium",
    "ls && rm notes.md",
    "rm -rf growth/tmp/../terms",
    'rm -rf "$DIR"/tmp/x',
    "rm -rf growth/tmp/a growth/terms",
    "sudo /bin/rm -f core.*",
    "find . -name '*.png' -delete",
    "find growth -type f -exec rm {} +",
    "ls *.png | xargs rm",
    "git clean -fdx",
    'bash -c "rm -rf growth"',
  ])("sees %s", (command) => expect(deletesOwnFiles(command)).toBe(true));

  it.each([
    "rm -rf growth/tmp/*.* 2>/dev/null; df -h . | tail -1",
    "rm -f /tmp/t.py",
    "find growth/tmp/pages -name '*.html' -delete",
    "ls -la growth; cat growth/terms/make.py",
    "mv growth/a.md growth/b.md",
    "find . -name '*.md'",
  ])("lets %s run", (command) => expect(deletesOwnFiles(command)).toBe(false));
});
