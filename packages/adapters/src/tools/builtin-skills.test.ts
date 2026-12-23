import { describe, expect, it } from "vitest";
import { BUILTIN_AGENT_SKILLS, RAKAZO_DOCS_URLS } from "./builtin-skills.prompt.js";

describe("privacychad skill", () => {
  it("links nothing and names no other product's docs", () => {
    const skill = BUILTIN_AGENT_SKILLS.find((s) => s.name === "privacychad")!;
    expect(skill.content).not.toMatch(/https?:\/\//);
    expect(skill.content).not.toMatch(/rakazo|elie222/i);
    // Nothing is fetched without asking on the skill's behalf.
    expect(RAKAZO_DOCS_URLS).toEqual([]);
  });
});
