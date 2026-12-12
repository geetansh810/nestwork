import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "./index.js";

describe("@nestwork/adapter-claude", () => {
  it("exports its package name", () => {
    expect(PACKAGE_NAME).toBe("@nestwork/adapter-claude");
  });
});
