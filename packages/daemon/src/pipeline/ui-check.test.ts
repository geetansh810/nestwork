import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hasNoUi } from "./ui-check.js";

const dir = mkdtempSync(join(tmpdir(), "nw-ui-"));
afterEach(() => rmSync(join(dir, "REQUIREMENTS.md"), { force: true }));
const says = (text: string) => {
  writeFileSync(join(dir, "REQUIREMENTS.md"), text);
  return hasNoUi(dir);
};

describe("whether a task has a UI", () => {
  it("skips design only when the requirements say there is none", () => {
    expect(says("Add a flag.\n\nUI: no\n")).toBe(true);
    expect(says("**UI:** no")).toBe(true);
    expect(says("UI: yes")).toBe(false);
    expect(says("The UI: nothing to say here")).toBe(false);
    expect(says("No line at all.")).toBe(false);
    expect(hasNoUi(join(dir, "missing"))).toBe(false);
  });
});
