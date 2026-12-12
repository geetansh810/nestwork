import { Box } from "ink";
import { useEffect, useState } from "react";
import { TOKENS } from "../theme/tokens.js";
import { T, type Tone } from "./primitives.js";

export type OwllyState = keyof typeof TOKENS.owlly.states | "idle";
export type OwllySize = "full" | "face" | "off";

const STATE_KEY: Record<string, keyof typeof TOKENS.owlly.states> = {
  idle: "idle",
  blink: "blink",
  thinking: "thinking",
  needsYou: "needsYou",
  done: "done",
  worried: "worried",
  sleeping: "sleeping",
  error: "error",
};

export interface OwllyInputs {
  error?: boolean;
  needsYou?: number;
  nearCap?: boolean;
  failing?: boolean;
  planning?: boolean;
  justDone?: boolean;
  running?: number;
  night?: boolean;
}

/** Owlly's state from daemon state: the highest-priority thing that is true. */
export function owllyState(input: OwllyInputs): OwllyState {
  if (input.error) return "error";
  if ((input.needsYou ?? 0) > 0) return "needsYou";
  if (input.nearCap || input.failing) return "worried";
  if (input.planning) return "thinking";
  if (input.justDone) return "done";
  if (input.night || (input.running ?? 0) === 0) return "sleeping";
  return "idle";
}

const ROLE: Record<string, Tone> = {
  text: "text",
  focus: "focus",
  needsYou: "needsYou",
  ok: "ok",
  paused: "paused",
  muted: "muted",
  failed: "failed",
};

export const owllyFace = (state: OwllyState): string =>
  (TOKENS.owlly.face as Record<string, string>)[state] ?? TOKENS.owlly.face.idle;

export function OwllyFace({ state }: { state: OwllyState }) {
  const role = ROLE[TOKENS.owlly.states[STATE_KEY[state] ?? "idle"].role] ?? "text";
  return <T role={role}>{owllyFace(state)}</T>;
}

/** Idle blinks at a random 4 to 6 seconds; thinking glances; nothing moves when motion is reduced. */
function useFrame(state: OwllyState, reducedMotion: boolean): string[] | undefined {
  const [alt, setAlt] = useState(false);
  useEffect(() => {
    if (reducedMotion || (state !== "idle" && state !== "thinking")) return;
    const [min, max] = TOKENS.owlly.animation.blinkEverySeconds as readonly [number, number];
    let timer: NodeJS.Timeout;
    const schedule = () => {
      const wait = state === "thinking" ? 700 : (min + Math.random() * (max - min)) * 1000;
      timer = setTimeout(() => {
        setAlt(true);
        timer = setTimeout(
          () => {
            setAlt(false);
            schedule();
          },
          state === "thinking" ? 700 : 150,
        );
      }, wait);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [state, reducedMotion]);
  if (!alt) return undefined;
  if (state === "idle") return [...TOKENS.owlly.states.blink.lines];
  const [top, , legs, feet] = TOKENS.owlly.states.thinking.lines;
  return [top, TOKENS.owlly.states.thinking.altEyes, legs, feet] as string[];
}

export function Owlly({
  state,
  size = "full",
  reducedMotion = false,
}: {
  state: OwllyState;
  size?: OwllySize;
  reducedMotion?: boolean;
}) {
  const frame = useFrame(state, reducedMotion);
  if (size === "off") return null;
  if (size === "face") return <OwllyFace state={state} />;
  const spec = TOKENS.owlly.states[STATE_KEY[state] ?? "idle"];
  const role = ROLE[spec.role] ?? "text";
  const lines = frame ?? [...spec.lines];
  return (
    <Box flexDirection="column">
      {lines.map((line, i) => (
        <T key={i} role={role}>
          {line}
        </T>
      ))}
    </Box>
  );
}
