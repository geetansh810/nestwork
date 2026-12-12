import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "./index.js";

describe("@nestwork/testkit", () => {
  it("exports its package name", () => {
    expect(PACKAGE_NAME).toBe("@nestwork/testkit");
  });
});
