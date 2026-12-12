import { Box, useApp, useInput, useWindowSize } from "ink";
import { useEffect, useMemo, useReducer } from "react";
import { T } from "./components/primitives.js";
import { LayoutProvider, makeLayout } from "./layout.js";
import type { Actions } from "./model/actions.js";
import { noActions } from "./model/actions.js";
import { DashboardStore, useDashboard } from "./model/store.js";
import { Overview } from "./screens/Overview.js";
import { Shell } from "./screens/Shell.js";
import { ThemeProvider, makeTheme, type ThemeOptions } from "./theme/theme.js";

export interface UiState {
  page: number;
  selected: number;
}

type UiAction = { type: "page"; page: number } | { type: "move"; delta: number; count: number };

export const MAX_PAGE = 6;

export function uiReducer(state: UiState, action: UiAction): UiState {
  switch (action.type) {
    case "page":
      return action.page >= 1 && action.page <= MAX_PAGE ? { ...state, page: action.page } : state;
    case "move": {
      if (action.count === 0) return { ...state, selected: 0 };
      return {
        ...state,
        selected: Math.max(0, Math.min(action.count - 1, state.selected + action.delta)),
      };
    }
  }
}

export interface AppProps {
  store: DashboardStore;
  actions?: Actions | undefined;
  theme?: ThemeOptions;
  reducedMotion?: boolean;
  /** Fixed size for tests; otherwise the terminal's. */
  size?: { columns: number; rows: number };
  initialPage?: number;
}

function Placeholder({ title }: { title: string }) {
  return (
    <Box marginTop={1}>
      <T role="muted">{`${title} arrives in a later step.`}</T>
    </Box>
  );
}

function Screen({
  page,
  selected,
  store,
}: {
  page: number;
  selected: number;
  store: DashboardStore;
}) {
  const vm = useDashboard(store);
  return (
    <Shell vm={vm} page={page}>
      {vm.daemon === "off" ? (
        <Box marginTop={1} flexDirection="column">
          <T role="needsYou">Daemon is off. Run `owl up`.</T>
          <T role="muted">The dashboard connects on its own when it starts.</T>
        </Box>
      ) : page === 1 ? (
        <Overview vm={vm} selected={selected} />
      ) : (
        <Placeholder
          title={
            ["", "overview", "work log", "modules", "journal", "cost", "settings"][page] ?? "page"
          }
        />
      )}
    </Shell>
  );
}

/** The dashboard: pages, selection and keys. Screens only draw; this holds what the person is looking at. */
export function App({ store, theme, size, initialPage = 1 }: AppProps) {
  const { exit } = useApp();
  const window = useWindowSize();
  const columns = size?.columns ?? window.columns;
  const rows = size?.rows ?? window.rows;
  const [ui, dispatch] = useReducer(uiReducer, { page: initialPage, selected: 0 });
  const vm = useDashboard(store);
  const themeValue = useMemo(() => makeTheme(theme), [theme]);

  useInput((input, key) => {
    if (input === "q") exit();
    else if (/^[1-6]$/.test(input)) dispatch({ type: "page", page: Number(input) });
    else if (key.upArrow || input === "k")
      dispatch({ type: "move", delta: -1, count: vm.agents.length });
    else if (key.downArrow || input === "j")
      dispatch({ type: "move", delta: 1, count: vm.agents.length });
  });

  useEffect(() => () => undefined, []);

  return (
    <ThemeProvider theme={themeValue}>
      <LayoutProvider layout={makeLayout(columns, rows)}>
        <Screen page={ui.page} selected={ui.selected} store={store} />
      </LayoutProvider>
    </ThemeProvider>
  );
}

export { noActions };
