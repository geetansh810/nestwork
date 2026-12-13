import { Box } from "ink";
import { describe, expect, it } from "vitest";
import { demoModel } from "../demo/index.js";
import { renderScreen } from "../testing.js";
import { Header, KeyBar, TabBar } from "./Chrome.js";
import { Meter } from "./Meter.js";
import { Owlly, owllyState, type OwllyState } from "./Owlly.js";
import { Panel } from "./Panel.js";
import { PipelineBar, pipelineCells } from "./PipelineBar.js";
import { Row, type Column } from "./Table.js";

const vm = demoModel();
const at = (columns: number, rows = 36) => ({ columns, rows });

describe("Header, TabBar and KeyBar", () => {
  it("standard width (120)", () => {
    const out = renderScreen(
      <Box flexDirection="column">
        <Header repo={vm.repo} counts={vm.counts} />
        <TabBar active={1} />
        <KeyBar
          keys={[
            { k: "enter", label: "open" },
            { k: "a", label: "approve" },
            { k: "q", label: "quit" },
          ]}
          face="needsYou"
        />
      </Box>,
      at(120),
    );
    expect(out).toMatchSnapshot();
  });

  it("narrow width (80) uses the short forms", () => {
    const out = renderScreen(
      <Box flexDirection="column">
        <Header repo={vm.repo} counts={vm.counts} />
        <TabBar active={2} />
      </Box>,
      at(80),
    );
    expect(out).toContain("nestwork_ shop-web ⎇ main · gated");
    expect(out).toContain("●4 ◐2 ‖1 ○8");
    expect(out).toContain("2 log");
    expect(out).toMatchSnapshot();
  });

  it("ascii mode swaps every symbol", () => {
    const out = renderScreen(
      <Box flexDirection="column">
        <Header repo={vm.repo} counts={vm.counts} />
        <TabBar active={1} />
      </Box>,
      at(120),
      { ascii: true },
    );
    expect(out).not.toMatch(/[●◐‖○✓⎇─━]/);
    expect(out).toMatchSnapshot();
  });
});

describe("Meter", () => {
  it("draws the bar with a cap marker", () => {
    const out = renderScreen(
      <Meter
        label="cpu"
        valueText="61%"
        suffix="/ cap 75"
        percent={61}
        capPercent={75}
        tone="ok"
        width={28}
      />,
      at(40),
    );
    expect(out).toMatchSnapshot();
    expect(out).toContain("│");
  });

  it("compact form is one line", () => {
    const out = renderScreen(
      <Meter label="cpu" valueText="61%" percent={61} tone="ok" width={26} compact />,
      at(80),
    );
    expect(out.trim().split("\n")).toHaveLength(1);
    expect(out).toMatchSnapshot();
  });
});

describe("PipelineBar", () => {
  it("has 17 cells, one per step", () => {
    expect(pipelineCells(7)).toHaveLength(17);
  });
  it("marks done, now, todo and skipped", () => {
    const cells = pipelineCells(11, [2, 12]);
    expect(cells[0]).toBe("done");
    expect(cells[2]).toBe("skipped");
    expect(cells[11]).toBe("now");
    expect(cells[12]).toBe("skipped");
    expect(cells[16]).toBe("todo");
  });
  it("renders the sample tasks", () => {
    const out = renderScreen(
      <Box flexDirection="column">
        {vm.tasks.map((t) => (
          <Box key={t.id}>
            <PipelineBar step={t.step} skipped={t.skipped} />
          </Box>
        ))}
      </Box>,
      at(40),
    );
    expect(out).toMatchSnapshot();
  });
});

describe("Panel and Row", () => {
  const columns: Column[] = [
    { width: 12, header: "agent" },
    { width: 8 },
    { width: "flex" },
    { width: 7, align: "right" },
  ];
  it("draws a titled rounded panel with aligned rows", () => {
    const out = renderScreen(
      <Panel title="agents" count={vm.agents.length} width={60}>
        {vm.agents.slice(0, 3).map((a, i) => (
          <Row
            key={a.name}
            columns={columns}
            selected={i === 0}
            cells={[a.name, a.model, a.text, `${Math.round(a.tokens / 1000)}k`]}
          />
        ))}
      </Panel>,
      at(80),
    );
    expect(out).toMatchSnapshot();
    expect(out).toContain("╭");
  });
  it("uses +-| borders in ascii mode", () => {
    const out = renderScreen(<Panel title="queue" count={3} width={30} />, at(40), { ascii: true });
    expect(out).toContain("+");
    expect(out).not.toContain("╭");
  });
});

describe("Owlly", () => {
  const states: OwllyState[] = [
    "idle",
    "blink",
    "thinking",
    "needsYou",
    "done",
    "worried",
    "sleeping",
    "error",
  ];
  it("draws all eight states", () => {
    const out = renderScreen(
      <Box>
        {states.map((s) => (
          <Box key={s} marginRight={2}>
            <Owlly state={s} reducedMotion />
          </Box>
        ))}
      </Box>,
      at(120),
    );
    expect(out).toMatchSnapshot();
  });

  it("picks the highest-priority state", () => {
    expect(owllyState({ error: true, needsYou: 2 })).toBe("error");
    expect(owllyState({ needsYou: 2, nearCap: true })).toBe("needsYou");
    expect(owllyState({ nearCap: true, planning: true, running: 3 })).toBe("worried");
    expect(owllyState({ planning: true, running: 3 })).toBe("thinking");
    expect(owllyState({ justDone: true, running: 1 })).toBe("done");
    expect(owllyState({ running: 0 })).toBe("sleeping");
    expect(owllyState({ night: true, running: 4 })).toBe("sleeping");
    expect(owllyState({ running: 4 })).toBe("idle");
  });

  it("is a face only at the small size, and nothing when off", () => {
    expect(renderScreen(<Owlly state="needsYou" size="face" />, at(20)).trim()).toBe("(O,O)");
    expect(renderScreen(<Owlly state="idle" size="off" />, at(20)).trim()).toBe("");
  });
});
