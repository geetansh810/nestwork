import Database from "better-sqlite3";
import {
  type Approval,
  type EventType,
  type JournalEntry,
  type NestworkEvent,
  type Run,
  type Step,
  type Task,
} from "@nestwork/core";
import { PROJECTION_TABLES, applySchema } from "./schema.js";
import { applyEvent } from "./reducer.js";

export interface AppendInput {
  type: EventType;
  taskId?: number;
  runId?: string;
  data?: Record<string, unknown>;
  at?: number;
}

export interface EventQuery {
  afterSeq?: number;
  /** The newest `limit` matches instead of the oldest, still returned oldest first. */
  tail?: boolean;
  taskId?: number;
  types?: EventType[];
  limit?: number;
}

export type NewTask = Omit<Task, "id" | "state" | "currentStep"> &
  Partial<Pick<Task, "state" | "currentStep">>;

export type Listener = (event: NestworkEvent) => void;

const LAST_APPLIED = "last_applied_seq";
const REPLAY_BATCH = 1000;

interface EventRow {
  seq: number;
  at: number;
  type: EventType;
  task_id: number | null;
  run_id: string | null;
  data: string;
}

function toEvent(row: EventRow): NestworkEvent {
  return {
    seq: row.seq,
    at: row.at,
    type: row.type,
    ...(row.task_id !== null && { taskId: row.task_id }),
    ...(row.run_id !== null && { runId: row.run_id }),
    data: JSON.parse(row.data) as Record<string, unknown>,
  };
}

export class EventStore {
  private readonly listeners = new Set<Listener>();

  private constructor(private readonly db: Database.Database) {}

  static open(path: string): EventStore {
    const db = new Database(path);
    applySchema(db);
    const store = new EventStore(db);
    store.catchUp();
    return store;
  }

  close(): void {
    this.db.close();
  }

  /** Appends one event and updates the projections in the same transaction. */
  append(input: AppendInput): NestworkEvent {
    const event = this.db.transaction(() => this.insert(input))();
    this.emit(event);
    return event;
  }

  /** Appends several events atomically: all of them land, or none do. */
  appendAll(inputs: AppendInput[]): NestworkEvent[] {
    const events = this.db.transaction(() => inputs.map((input) => this.insert(input)))();
    for (const event of events) this.emit(event);
    return events;
  }

  /** Allocates the next task id and appends `task.queued` in one transaction. */
  queueTask(input: NewTask): Task {
    const event = this.db.transaction(() => {
      const row = this.db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM tasks").get() as {
        id: number;
      };
      const task: Task = { state: "queued", currentStep: 0, ...input, id: row.id };
      return this.insert({ type: "task.queued", taskId: task.id, data: { task } });
    })();
    this.emit(event);
    return event.data["task"] as Task;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  events(query: EventQuery = {}): NestworkEvent[] {
    const where: string[] = ["seq > ?"];
    const params: unknown[] = [query.afterSeq ?? 0];
    if (query.taskId !== undefined) {
      where.push("task_id = ?");
      params.push(query.taskId);
    }
    if (query.types?.length) {
      where.push(`type IN (${query.types.map(() => "?").join(",")})`);
      params.push(...query.types);
    }
    const limit = query.limit ? ` LIMIT ${Math.trunc(query.limit)}` : "";
    const order = query.tail ? "DESC" : "ASC";
    const rows = this.db
      .prepare(`SELECT * FROM events WHERE ${where.join(" AND ")} ORDER BY seq ${order}${limit}`)
      .all(...params) as EventRow[];
    if (query.tail) rows.reverse();
    return rows.map(toEvent);
  }

  /** The most recent event of a type, e.g. the last usage report. */
  latest(type: EventType): NestworkEvent | undefined {
    const row = this.db
      .prepare("SELECT * FROM events WHERE type = ? ORDER BY seq DESC LIMIT 1")
      .get(type) as EventRow | undefined;
    return row ? toEvent(row) : undefined;
  }

  lastSeq(): number {
    const row = this.db.prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM events").get() as {
      seq: number;
    };
    return row.seq;
  }

  tasks(state?: Task["state"]): Task[] {
    return this.docs<Task>(
      state
        ? "SELECT doc FROM tasks WHERE state = ? ORDER BY id"
        : "SELECT doc FROM tasks ORDER BY id",
      ...(state ? [state] : []),
    );
  }

  task(id: number): Task | undefined {
    return this.docs<Task>("SELECT doc FROM tasks WHERE id = ?", id)[0];
  }

  steps(taskId: number): Step[] {
    return this.docs<Step>("SELECT doc FROM steps WHERE task_id = ? ORDER BY n", taskId);
  }

  runs(taskId?: number): Run[] {
    return taskId === undefined
      ? this.docs<Run>("SELECT doc FROM runs ORDER BY rowid")
      : this.docs<Run>("SELECT doc FROM runs WHERE task_id = ? ORDER BY rowid", taskId);
  }

  run(id: string): Run | undefined {
    return this.docs<Run>("SELECT doc FROM runs WHERE id = ?", id)[0];
  }

  approvals(options: { pending?: boolean; taskId?: number } = {}): Approval[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (options.pending !== undefined) {
      where.push("pending = ?");
      params.push(options.pending ? 1 : 0);
    }
    if (options.taskId !== undefined) {
      where.push("task_id = ?");
      params.push(options.taskId);
    }
    const clause = where.length ? ` WHERE ${where.join(" AND ")}` : "";
    return this.docs<Approval>(`SELECT doc FROM approvals${clause} ORDER BY id`, ...params);
  }

  journal(): JournalEntry[] {
    return this.docs<JournalEntry>("SELECT doc FROM journal ORDER BY id");
  }

  /** Allocates the next entry id and appends `journal.added` in one transaction. */
  addJournal(input: Omit<JournalEntry, "id">): JournalEntry {
    const event = this.db.transaction(() => {
      // Removed ids are never reused: older events still name them.
      const row = this.db
        .prepare(
          "SELECT COALESCE(MAX(CAST(json_extract(data, '$.entry.id') AS INTEGER)), 0) + 1 AS id FROM events WHERE type = 'journal.added'",
        )
        .get() as { id: number };
      return this.insert({
        type: "journal.added",
        ...(input.taskId !== undefined && { taskId: input.taskId }),
        data: { entry: { ...input, id: row.id } },
      });
    })();
    this.emit(event);
    return event.data["entry"] as JournalEntry;
  }

  /** Stores the current projections so a restart replays only newer events. */
  snapshot(): number {
    return this.db.transaction(() => {
      const seq = this.lastApplied();
      const data: Record<string, unknown[]> = {};
      for (const table of PROJECTION_TABLES) {
        data[table] = this.db.prepare(`SELECT * FROM ${table}`).all();
      }
      this.db
        .prepare("INSERT OR REPLACE INTO snapshots (seq, taken_at, data) VALUES (?, ?, ?)")
        .run(seq, Date.now(), JSON.stringify(data));
      return seq;
    })();
  }

  /** Throws the projections away and rebuilds them from the latest snapshot plus newer events. */
  rebuild(options: { fromSnapshot?: boolean } = {}): void {
    this.db.transaction(() => {
      this.clearProjections();
      let from = 0;
      const snap = options.fromSnapshot
        ? (this.db.prepare("SELECT seq, data FROM snapshots ORDER BY seq DESC LIMIT 1").get() as
            { seq: number; data: string } | undefined)
        : undefined;
      if (snap) {
        this.restore(JSON.parse(snap.data) as Record<string, Record<string, unknown>[]>);
        from = snap.seq;
      }
      this.replayFrom(from);
    })();
  }

  /** Projections as plain data, for comparing two stores or a store against its own replay. */
  dump(): Record<string, unknown[]> {
    const out: Record<string, unknown[]> = {};
    for (const table of PROJECTION_TABLES) {
      out[table] = this.db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
    }
    return out;
  }

  private insert(input: AppendInput): NestworkEvent {
    const at = input.at ?? Date.now();
    const data = input.data ?? {};
    const result = this.db
      .prepare("INSERT INTO events (at, type, task_id, run_id, data) VALUES (?, ?, ?, ?, ?)")
      .run(at, input.type, input.taskId ?? null, input.runId ?? null, JSON.stringify(data));
    const event: NestworkEvent = {
      seq: Number(result.lastInsertRowid),
      at,
      type: input.type,
      ...(input.taskId !== undefined && { taskId: input.taskId }),
      ...(input.runId !== undefined && { runId: input.runId }),
      data,
    };
    applyEvent(this.db, event);
    this.setLastApplied(event.seq);
    return event;
  }

  private emit(event: NestworkEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private docs<T>(sql: string, ...params: unknown[]): T[] {
    return (this.db.prepare(sql).all(...params) as { doc: string }[]).map(
      (row) => JSON.parse(row.doc) as T,
    );
  }

  private lastApplied(): number {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(LAST_APPLIED) as
      { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  private setLastApplied(seq: number): void {
    this.db
      .prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)")
      .run(LAST_APPLIED, String(seq));
  }

  private clearProjections(): void {
    for (const table of PROJECTION_TABLES) this.db.exec(`DELETE FROM ${table}`);
    this.setLastApplied(0);
  }

  private restore(data: Record<string, Record<string, unknown>[]>): void {
    for (const table of PROJECTION_TABLES) {
      for (const row of data[table] ?? []) {
        const columns = Object.keys(row);
        this.db
          .prepare(
            `INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`,
          )
          .run(...columns.map((c) => row[c]));
      }
    }
  }

  private replayFrom(seq: number): void {
    let last = seq;
    for (;;) {
      const batch = this.db
        .prepare("SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT ?")
        .all(last, REPLAY_BATCH) as EventRow[];
      for (const row of batch) {
        applyEvent(this.db, toEvent(row));
        last = row.seq;
      }
      if (batch.length < REPLAY_BATCH) break;
    }
    this.setLastApplied(last);
  }

  /** On open, apply any event the projections have not seen yet. */
  private catchUp(): void {
    const applied = this.lastApplied();
    if (applied >= this.lastSeq()) return;
    this.db.transaction(() => this.replayFrom(applied))();
  }
}
