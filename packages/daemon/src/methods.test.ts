import { describe, expect, it } from "vitest";
import { modelAlias } from "./methods.js";

describe("modelAlias", () => {
  it("maps full model ids to their family", () => {
    expect(modelAlias("claude-haiku-5-5")).toBe("haiku");
    expect(modelAlias("claude-sonnet-5-5")).toBe("sonnet");
    expect(modelAlias("opus")).toBe("opus");
    expect(modelAlias("custom-model")).toBe("custom-model");
  });
});
