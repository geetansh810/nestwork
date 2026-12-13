import { Box } from "ink";
import { Panel } from "../components/Panel.js";
import { T, type Tone } from "../components/primitives.js";
import { useLayout } from "../layout.js";
import { useTheme } from "../theme/theme.js";
import {
  DEFAULTS,
  SETTINGS_PANELS,
  editableSettings,
  formatSetting,
  getPath,
  type Setting,
} from "./settings-defs.js";

export interface SettingsState {
  /** Index into the editable rows. */
  focus: number;
  /** Text being typed into a text or number row, or null. */
  editing: string | null;
  /** Values changed here, shown at once and winning over the config until it catches up. */
  local: Record<string, unknown>;
}

export const initialSettings = (): SettingsState => ({ focus: 0, editing: null, local: {} });

const PANEL_COLUMNS = 3;
const PANEL_GAP = 1;

export const valueOf = (
  config: Record<string, unknown>,
  local: Record<string, unknown>,
  path: string,
): unknown => (path in local ? local[path] : getPath(config, path));

function Row({
  setting,
  value,
  focused,
  editing,
  width,
}: {
  setting: Setting;
  value: unknown;
  focused: boolean;
  editing: string | null;
  width: number;
}) {
  const theme = useTheme();
  const shown =
    focused && editing !== null
      ? // The end is where the typing happens, so a long value scrolls off to the left.
        `${editing.slice(-Math.floor(width / 2))}${theme.ascii ? "_" : "▍"}`
      : formatSetting(setting, value);
  const arrows = focused && editing === null && setting.path && setting.kind.t !== "text";
  const tone: Tone | undefined =
    setting.kind.t === "readonly"
      ? (setting.kind.tone ?? "muted")
      : setting.kind.t === "toggle"
        ? value
          ? "ok"
          : "muted"
        : undefined;
  return (
    <Box
      width={width}
      {...(focused && theme.c("selection") && { backgroundColor: theme.c("selection") })}
    >
      <T role="focus">{focused ? theme.symbol("selEdge") : " "}</T>
      <Box flexGrow={1}>
        <T {...(focused && { role: "textStrong" as const })} wrap="truncate-end">
          {setting.label}
        </T>
      </Box>
      <Box flexShrink={0} marginLeft={1}>
        {arrows ? <T role="muted">{`${theme.ascii ? "<" : "‹"} `}</T> : null}
        <T {...(tone && { role: tone })} wrap="truncate-end">
          {shown}
        </T>
        {arrows ? <T role="muted">{` ${theme.ascii ? ">" : "›"}`}</T> : null}
      </Box>
    </Box>
  );
}

/** Screen 13: nine panels of settings. Changes go to the daemon, which validates them and writes config.yaml. */
export function Settings({
  config,
  state,
}: {
  config: Record<string, unknown>;
  state: SettingsState;
}) {
  const { width, breakpoint } = useLayout();
  const narrow = breakpoint === "narrow" || breakpoint === "minimal";
  const editable = editableSettings();
  const focusedRow = editable[state.focus];
  const columns = narrow ? 1 : PANEL_COLUMNS;
  const each = Math.floor((width - PANEL_GAP * (columns - 1)) / columns) - 1;
  const theme = useTheme();

  const panels = SETTINGS_PANELS.map((panel, i) => ({ panel, i }));
  // At 80 columns the panels stack; show from the focused one so it is never off screen.
  const shown = narrow ? panels.slice(Math.max(0, (focusedRow?.panel ?? 0) - 0)) : panels;
  const rows: (typeof panels)[] = [];
  for (let at = 0; at < shown.length; at += columns) rows.push(shown.slice(at, at + columns));

  const help = focusedRow?.setting;
  const def = help?.path ? getPath(DEFAULTS, help.path) : undefined;
  return (
    <Box flexDirection="column" width={width}>
      {rows.map((row, r) => (
        <Box key={r} columnGap={PANEL_GAP}>
          {row.map(({ panel, i }) => (
            <Panel
              key={panel.title}
              title={
                panel.note
                  ? `${panel.title} ${theme.symbol("separator")} ${panel.note}`
                  : panel.title
              }
              width={each}
              focused={focusedRow?.panel === i}
            >
              {panel.settings.map((setting) => (
                <Row
                  key={setting.label}
                  setting={setting}
                  value={setting.path ? valueOf(config, state.local, setting.path) : undefined}
                  focused={focusedRow?.setting === setting}
                  editing={state.editing}
                  width={each - 4}
                />
              ))}
            </Panel>
          ))}
        </Box>
      ))}
      {help ? (
        <Panel title="">
          <Box justifyContent="space-between">
            <Box flexShrink={1}>
              <T role="muted">{`${help.label} ${theme.symbol("separator")} `}</T>
              <T wrap="truncate-end">{help.help}</T>
            </Box>
            {def !== undefined ? (
              <Box flexShrink={0} marginLeft={2}>
                <T role="muted">{`default ${formatSetting(help, def)}`}</T>
              </Box>
            ) : null}
          </Box>
        </Panel>
      ) : null}
    </Box>
  );
}
