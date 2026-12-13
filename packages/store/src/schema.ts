import type Database from "better-sqlite3";

// Projections keep key columns for lookups plus the full record as JSON, so a
// record can grow a field without a migration.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS events (
  seq     INTEGER PRIMARY KEY AUTOINCREMENT,
  at      INTEGER NOT NULL,
  type    TEXT NOT NULL,
  task_id INTEGER,
  run_id  TEXT,
  data    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_task ON events(task_id, seq);
CREATE INDEX IF NOT EXISTS events_type ON events(type, seq);

CREATE TABLE IF NOT EXISTS tasks     (id INTEGER PRIMARY KEY, state TEXT NOT NULL, doc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS steps     (task_id INTEGER NOT NULL, n INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (task_id, n));
CREATE TABLE IF NOT EXISTS runs      (id TEXT PRIMARY KEY, task_id INTEGER NOT NULL, doc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS approvals (id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL, pending INTEGER NOT NULL, doc TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS journal   (id INTEGER PRIMARY KEY, doc TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS snapshots (seq INTEGER PRIMARY KEY, taken_at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta      (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export const PROJECTION_TABLES = ["tasks", "steps", "runs", "approvals", "journal"] as const;
export type ProjectionTable = (typeof PROJECTION_TABLES)[number];

export function applySchema(db: Database.Database): void {
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.exec(SCHEMA);
}
