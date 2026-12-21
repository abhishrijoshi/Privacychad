import { describe, expect, it, vi } from "vitest";
import {
  afterScriptRun,
  parseSaveScriptArgs,
  repeatedTaskReason,
  requestSimilarity,
  scriptCommand,
  scriptPath,
  scriptRunBy,
  scriptSlug,
  scriptsForModel,
} from "./bot-scripts.js";

describe("saved scripts", () => {
  it("names files safely", () => {
    expect(scriptSlug("Weekly Sales Report!")).toBe("weekly-sales-report");
    expect(scriptSlug("../../etc/passwd")).toBe("etc-passwd");
    expect(scriptPath("Post to LinkedIn", "python")).toBe(
      ".privacychad/scripts/post-to-linkedin.py",
    );
  });

  it("quotes inputs for the shell", () => {
    expect(scriptCommand(".privacychad/scripts/a.sh", "bash", ["it's", "$(rm -rf /)"])).toBe(
      "bash ~/.privacychad/scripts/a.sh 'it'\\''s' '$(rm -rf /)'",
    );
  });

  it("checks what the bot sends", () => {
    expect(parseSaveScriptArgs({ name: "", description: "x", script: "echo" })).toHaveProperty(
      "error",
    );
    expect(parseSaveScriptArgs({ name: "a", description: "", script: "echo" })).toHaveProperty(
      "error",
    );
    expect(parseSaveScriptArgs({ name: "a", description: "x", script: " " })).toHaveProperty(
      "error",
    );
    expect(
      parseSaveScriptArgs({ name: "a", description: "x", script: "x".repeat(70_000) }),
    ).toHaveProperty("error");
    expect(
      parseSaveScriptArgs({
        name: "a",
        description: "x",
        script: "echo $1",
        language: "ruby",
        inputs: [{ name: "url", description: "page" }],
      }),
    ).toEqual({
      name: "a",
      description: "x",
      language: "bash",
      script: "echo $1",
      inputs: [{ name: "url", description: "page" }],
    });
  });

  it("finds the script a command runs", () => {
    expect(scriptRunBy("bash ~/.privacychad/scripts/report.sh 'x'")).toBe(
      ".privacychad/scripts/report.sh",
    );
    expect(scriptRunBy("cd /tmp && python3 /home/rakazo/.privacychad/scripts/a-b.py")).toBe(
      ".privacychad/scripts/a-b.py",
    );
    expect(scriptRunBy("cat ~/.privacychad/scripts/report.sh")).toBeUndefined();
    expect(scriptRunBy("bash ~/.privacychad/scripts/report.shx")).toBeUndefined();
  });

  it("turns a script off after three failures in a row, and a success resets the count", () => {
    const now = new Date("2026-12-22T00:00:00Z");
    expect(afterScriptRun({ runs: 4, failures: 2 }, 1, now)).toEqual({
      runs: 5,
      failures: 3,
      lastRunAt: now,
      lastError: "exited with 1",
      enabled: false,
    });
    expect(afterScriptRun({ runs: 4, failures: 2 }, 0, now)).toEqual({
      runs: 5,
      failures: 0,
      lastRunAt: now,
      lastError: null,
    });
  });

  it("measures how alike two requests are", () => {
    expect(requestSimilarity([1, 2, 3, 4], [1, 2, 3, 5])).toBeCloseTo(0.6);
    expect(requestSimilarity([], [1])).toBe(0);
  });

  it("shows the bot how to run each script, and why one is off", () => {
    const base = {
      id: "s",
      description: "d",
      language: "bash",
      path: ".privacychad/scripts/a.sh",
      inputs: [{ name: "day", description: "" }],
      reason: "routine",
      runs: 1,
      lastRunAt: null,
      createdAt: new Date(),
    };
    const [on, off] = scriptsForModel([
      { ...base, name: "a", enabled: true, failures: 0, lastError: null },
      { ...base, name: "b", enabled: false, failures: 3, lastError: "exited with 2" },
    ]);
    expect(on?.run).toBe("bash ~/.privacychad/scripts/a.sh '<day>'");
    expect(off?.run).toBeUndefined();
    expect(off?.note).toContain("Turned off");
  });
});

describe("repeatedTaskReason", () => {
  const run = { id: "r1", routineId: null, botId: "b", userId: "u", sourceMessageId: "m1" };
  function db(current: number[], others: number[][]) {
    return {
      message: { findUnique: vi.fn().mockResolvedValue({ searchTokens: current }) },
      run: {
        findMany: vi.fn().mockResolvedValue([
          { id: "r1", sourceMessage: { searchTokens: current } },
          ...others.map((tokens, index) => ({
            id: `o${index}`,
            sourceMessage: { searchTokens: tokens },
          })),
        ]),
      },
    };
  }

  it("allows scheduled tasks", async () => {
    expect(await repeatedTaskReason(db([], []), { ...run, routineId: "rt" })).toBe("routine");
  });

  it("allows the same kind of request three times in a week", async () => {
    const prisma = db(
      [1, 2, 3, 4],
      [
        [1, 2, 3, 9],
        [1, 2, 3, 4],
        [7, 8],
      ],
    );
    expect(await repeatedTaskReason(prisma, run)).toBe("repeated");
    const query = prisma.run.findMany.mock.calls[0]?.[0];
    expect(query?.where).toMatchObject({ botId: "b", userId: "u" });
  });

  it("refuses a request seen fewer than three times", async () => {
    expect(await repeatedTaskReason(db([1, 2, 3, 4], [[1, 2, 3, 4], [9]]), run)).toBeUndefined();
    expect(
      await repeatedTaskReason(db([1], []), { ...run, sourceMessageId: null }),
    ).toBeUndefined();
  });
});
