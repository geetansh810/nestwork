import { useSyncExternalStore } from "react";
import type { ViewModel } from "./types.js";

/** Screens redraw at most this often, however fast events arrive (design doc section 7). */
export const MAX_REDRAWS_PER_SECOND = 30;
const THROTTLE_MS = Math.floor(1000 / MAX_REDRAWS_PER_SECOND);

type Listener = () => void;

/** One store feeds every screen. Updates are batched: many events in a burst make one redraw. */
export class DashboardStore {
  private current: ViewModel;
  private readonly listeners = new Set<Listener>();
  private timer: NodeJS.Timeout | undefined;
  private pending = false;
  private version = 0;
  /** How many times subscribers were notified; the render-count debug output and tests read it. */
  notifications = 0;

  constructor(initial: ViewModel) {
    this.current = initial;
  }

  get snapshot(): ViewModel {
    return this.current;
  }

  /** Counts changes, so React sees a new snapshot only when something changed. */
  get revision(): number {
    return this.version;
  }

  set(next: ViewModel): void {
    this.current = next;
    this.version++;
    if (this.timer) {
      this.pending = true;
      return;
    }
    this.flush();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.pending) {
        this.pending = false;
        this.flush();
      }
    }, THROTTLE_MS);
    this.timer.unref();
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.listeners.clear();
  }

  private flush(): void {
    this.notifications++;
    for (const listener of this.listeners) listener();
  }
}

export function useDashboard(store: DashboardStore): ViewModel {
  useSyncExternalStore(store.subscribe, () => store.revision);
  return store.snapshot;
}
