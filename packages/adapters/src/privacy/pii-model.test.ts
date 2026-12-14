import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Context } from "@earendil-works/pi-ai";
import { describe, expect, it, vi } from "vitest";
import type { LearnedDetail } from "./pii-detect.js";
import type { EntityDetector } from "./pii-model.js";
import { entityDetector, privacyDetector, privacyModelEnabled } from "./pii-model.js";
import { privacyGuard } from "./privacy-guard.js";

/** A stand-in model that labels words from a table, one token per word. */
function tableModel(table: Record<string, string>, calls = { label: 0 }) {
  const words: string[] = [];
  return {
    calls,
    loader: async () => ({
      tokenIds(word: string) {
        words.push(word);
        return [words.length - 1];
      },
      async label(ids: number[][]) {
        calls.label += 1;
        return ids.map(([id]) => ({ label: table[words[id!]!] ?? "O", score: 0.99 }));
      },
    }),
  };
}

const TABLE = {
  Priya: "B-PER",
  Verma: "I-PER",
  Telibandha: "B-LOC",
  Raipur: "B-LOC",
  Infosys: "B-ORG",
};

describe("entityDetector", () => {
  it("finds people and fine-grained places, and keeps big places and organisations", async () => {
    const { loader } = tableModel(TABLE);
    const found = await entityDetector(loader).find([
      "Meet Priya Verma near Telibandha in Raipur, she works at Infosys.",
    ]);
    expect(found).toEqual([
      { kind: "name", value: "Priya Verma" },
      { kind: "place", value: "Telibandha" },
    ]);
  });

  it("checks each text once per process", async () => {
    const model = tableModel(TABLE);
    const detector = entityDetector(model.loader);
    await detector.find(["Ask Priya."]);
    await detector.find(["Ask Priya.", "Ask Priya."]);
    expect(model.calls.label).toBe(1);
  });

  it("skips text over its budget and leaves the rest to the rules", async () => {
    const detector = entityDetector(tableModel(TABLE).loader, { maxChars: 12 });
    expect(await detector.find(["Ask Priya.", "Ask Priya Verma now."])).toEqual([
      { kind: "name", value: "Priya" },
    ]);
  });

  it("finds nothing, without failing, when the model will not load", async () => {
    const detector = entityDetector(() => Promise.reject(new Error("no model")));
    expect(await detector.find(["Ask Priya."])).toEqual([]);
  });

  it("is off unless PRIVACY_MODEL is on", () => {
    expect(privacyModelEnabled({})).toBe(false);
    expect(privacyModelEnabled({ PRIVACY_MODEL: "on" })).toBe(true);
    expect(() => privacyModelEnabled({ PRIVACY_MODEL: "yes" })).toThrow();
  });
});

describe("privacy guard with the detection model", () => {
  it("hides a name the user wrote wherever it recurs, and leaves names only pages mention", async () => {
    vi.stubEnv("PRIVACY_GUARD", "redact");
    const seen: string[][] = [];
    const detector: EntityDetector = {
      async find(texts) {
        seen.push([...texts]);
        return texts.some((text) => text.includes("Priya"))
          ? ([{ kind: "name", value: "Priya Verma" }] satisfies LearnedDetail[])
          : [];
      },
    };
    const guard = privacyGuard("run-model", {}, detector)!;
    const context: Context = {
      systemPrompt: "Help the user.",
      messages: [
        { role: "user", content: "Write to Priya Verma about the trip.", timestamp: 1 },
        {
          role: "toolResult",
          toolCallId: "call-1",
          toolName: "read_email",
          content: [{ type: "text", text: "From: priya verma. Quote from Ratan Tata." }],
          isError: false,
          timestamp: 2,
        },
      ],
    };
    const sent = JSON.stringify(await guard.context(context));
    expect(sent).not.toMatch(/priya/i);
    expect(sent).toContain("Ratan Tata");
    // Tool results are never read by the model, only what people wrote.
    expect(seen.flat()).toEqual(["Help the user.", "Write to Priya Verma about the trip."]);
    vi.unstubAllEnvs();
  });
});

const MODEL_FOLDER = fileURLToPath(new URL("../../../../data/privacy-model", import.meta.url));

describe.skipIf(!existsSync(MODEL_FOLDER))("the real detection model", () => {
  it("finds an Indian name and neighbourhood and keeps the city", async () => {
    const detector = privacyDetector({ PRIVACY_MODEL: "on", PRIVACY_MODEL_PATH: MODEL_FOLDER })!;
    const found = await detector.find([
      "Meet my sister Priya Verma near Telibandha lake in Raipur.",
    ]);
    expect(found).toEqual(
      expect.arrayContaining([
        { kind: "name", value: "Priya Verma" },
        { kind: "place", value: "Telibandha" },
      ]),
    );
    expect(found.map((detail) => detail.value)).not.toContain("Raipur");
  });

  it("finds names typed all in lowercase", async () => {
    const detector = privacyDetector({ PRIVACY_MODEL: "on", PRIVACY_MODEL_PATH: MODEL_FOLDER })!;
    expect(await detector.find(["send the file to priya verma"])).toEqual([
      { kind: "name", value: "priya verma" },
    ]);
  });
});
