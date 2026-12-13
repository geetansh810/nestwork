import type { DetailState } from "./screens/Detail.js";

export const MAX_PAGE = 6;
const RECENT_LIMIT = 5;

export type Modal =
  | { kind: "approval"; index: number; typing: boolean; feedback: string; full: boolean }
  | { kind: "palette"; query: string; selected: number }
  | { kind: "help" }
  | { kind: "transcript"; title: string; lines: string[]; offset: number }
  | { kind: "newTask"; text: string };

export interface UiState {
  page: number;
  /** Index into the agents list on the overview. */
  selected: number;
  detail: DetailState | null;
  modal: Modal | null;
  /** Palette item ids, newest first. */
  recent: string[];
  toast: string | null;
}

export type UiAction =
  | { type: "page"; page: number }
  | { type: "move"; delta: number; count: number }
  | { type: "openDetail"; agent: string; tab?: number }
  | { type: "closeDetail" }
  | { type: "detailTab"; tab: number }
  | { type: "detailFile"; delta: number; count: number }
  | { type: "detailScroll"; delta: number }
  | { type: "detailAgent"; agent: string }
  | { type: "modal"; modal: Modal | null }
  | { type: "approvalIndex"; index: number }
  | { type: "approvalTyping"; typing: boolean }
  | { type: "approvalFeedback"; feedback: string }
  | { type: "approvalFull"; full: boolean }
  | { type: "paletteQuery"; query: string }
  | { type: "paletteMove"; delta: number; count: number }
  | { type: "newTaskText"; text: string }
  | { type: "recent"; id: string }
  | { type: "toast"; text: string | null };

export const initialUi = (page = 1): UiState => ({
  page,
  selected: 0,
  detail: null,
  modal: null,
  recent: [],
  toast: null,
});

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function uiReducer(state: UiState, action: UiAction): UiState {
  switch (action.type) {
    case "page":
      return action.page >= 0 && action.page <= MAX_PAGE
        ? { ...state, page: action.page, detail: null }
        : state;
    case "move":
      return {
        ...state,
        selected:
          action.count === 0 ? 0 : clamp(state.selected + action.delta, 0, action.count - 1),
      };
    case "openDetail":
      return {
        ...state,
        page: 1,
        detail: { agent: action.agent, tab: action.tab ?? 1, file: 0, scroll: 0 },
      };
    case "closeDetail":
      return { ...state, detail: null };
    case "detailTab":
      return state.detail
        ? { ...state, detail: { ...state.detail, tab: clamp(action.tab, 1, 4), scroll: 0 } }
        : state;
    case "detailFile":
      return state.detail
        ? {
            ...state,
            detail: {
              ...state.detail,
              file:
                action.count === 0
                  ? 0
                  : clamp(state.detail.file + action.delta, 0, action.count - 1),
              scroll: 0,
            },
          }
        : state;
    case "detailScroll":
      return state.detail
        ? {
            ...state,
            detail: { ...state.detail, scroll: Math.max(0, state.detail.scroll + action.delta) },
          }
        : state;
    case "detailAgent":
      return state.detail
        ? { ...state, detail: { ...state.detail, agent: action.agent, file: 0, scroll: 0 } }
        : state;
    case "modal":
      return { ...state, modal: action.modal };
    case "approvalIndex":
      return state.modal?.kind === "approval"
        ? {
            ...state,
            modal: {
              ...state.modal,
              index: action.index,
              typing: false,
              feedback: "",
              full: false,
            },
          }
        : state;
    case "approvalTyping":
      return state.modal?.kind === "approval"
        ? { ...state, modal: { ...state.modal, typing: action.typing } }
        : state;
    case "approvalFeedback":
      return state.modal?.kind === "approval"
        ? { ...state, modal: { ...state.modal, feedback: action.feedback } }
        : state;
    case "approvalFull":
      return state.modal?.kind === "approval"
        ? { ...state, modal: { ...state.modal, full: action.full } }
        : state;
    case "paletteQuery":
      return state.modal?.kind === "palette"
        ? { ...state, modal: { ...state.modal, query: action.query, selected: 0 } }
        : state;
    case "paletteMove":
      return state.modal?.kind === "palette"
        ? {
            ...state,
            modal: {
              ...state.modal,
              selected:
                action.count === 0
                  ? 0
                  : clamp(state.modal.selected + action.delta, 0, action.count - 1),
            },
          }
        : state;
    case "newTaskText":
      return state.modal?.kind === "newTask"
        ? { ...state, modal: { ...state.modal, text: action.text } }
        : state;
    case "recent":
      return {
        ...state,
        recent: [action.id, ...state.recent.filter((id) => id !== action.id)].slice(
          0,
          RECENT_LIMIT,
        ),
      };
    case "toast":
      return { ...state, toast: action.text };
  }
}
