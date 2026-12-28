import { setImmediate, setTimeout } from "node:timers/promises";
import type { AgentHistorySearchHit, AgentHistorySearchRequest } from "@getpaseo/protocol/messages";
import type { DaemonDatabase, ReadSql, WriteSql } from "../../../database/index.js";
import type { ProjectedTimelineRow } from "../../timeline-projection.js";
import { searchableBlocks } from "../../chat-search/index.js";
import { historyMatcher, indexText } from "../../chat-search/history-match.js";

// The durable queue is part of the same transaction as the projection. A stream
// only invalidates one document, not a growing FTS string on every chunk. Triggers
// also cover a downgrade to a daemon that doesn't know about this additive migration.
export const HISTORY_SEARCH_SCHEMA = `
CREATE VIRTUAL TABLE timeline_search_fts USING fts5(
  text, tokenize='trigram case_sensitive 1', detail=none, content='', contentless_delete=1
);
CREATE TABLE timeline_search_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope_id INTEGER NOT NULL,
  seq_start INTEGER NOT NULL,
  dirty INTEGER NOT NULL DEFAULT 1,
  UNIQUE(scope_id, seq_start),
  FOREIGN KEY(scope_id,seq_start) REFERENCES timeline_rows(scope_id,seq_start) ON DELETE CASCADE
);
CREATE INDEX timeline_search_pending ON timeline_search_docs(id) WHERE dirty=1;
CREATE TABLE timeline_search_backfill (remaining INTEGER NOT NULL, high INTEGER NOT NULL);
INSERT INTO timeline_search_backfill SELECT rowid,rowid FROM timeline_rows ORDER BY rowid DESC LIMIT 1;
CREATE TRIGGER timeline_search_insert AFTER INSERT ON timeline_rows
WHEN NEW.item_type IN ('user_message','assistant_message') AND NEW.retired_by IS NULL
 AND (SELECT subagent_id FROM timeline_scopes WHERE id=NEW.scope_id) IS NULL
BEGIN
 INSERT INTO timeline_search_docs(scope_id,seq_start) VALUES(NEW.scope_id,NEW.seq_start);
END;
CREATE TRIGGER timeline_search_merge AFTER UPDATE OF seq_end ON timeline_rows
WHEN NEW.item_type IN ('user_message','assistant_message') AND NEW.retired_by IS NULL
BEGIN
 UPDATE timeline_search_docs SET dirty=1 WHERE scope_id=NEW.scope_id AND seq_start=NEW.seq_start AND dirty=0;
END;
CREATE TRIGGER timeline_search_retire AFTER UPDATE OF retired_by ON timeline_rows
WHEN NEW.retired_by IS NOT NULL
BEGIN
 DELETE FROM timeline_search_docs WHERE scope_id=NEW.scope_id AND seq_start=NEW.seq_start;
END;
CREATE TRIGGER timeline_search_invalidate AFTER UPDATE OF dirty ON timeline_search_docs
WHEN OLD.dirty=0 AND NEW.dirty=1
BEGIN
 DELETE FROM timeline_search_fts WHERE rowid=OLD.id;
END;
CREATE TRIGGER timeline_search_delete AFTER DELETE ON timeline_search_docs WHEN OLD.dirty=0
BEGIN
 DELETE FROM timeline_search_fts WHERE rowid=OLD.id;
END;
`;

export type HistorySearchInput = Pick<
  AgentHistorySearchRequest,
  "query" | "mode" | "cursor" | "limit"
> & {
  agents: ReadonlySet<string>;
  since?: number;
  wireEpoch?: (epoch: string, retirements: number) => string;
};
export interface HistorySearchPage {
  hits: AgentHistorySearchHit[];
  partial: boolean;
  nextCursor: string | null;
}
interface DocumentRow {
  id: number;
  scope_id: number;
  seq_start: number;
}
interface Candidate extends DocumentRow {
  agent_id: string;
  epoch: string;
  retirement_count: number;
}
type ReadRow = (sql: ReadSql, scope: number, start: number) => ProjectedTimelineRow;

function blocks(row: ProjectedTimelineRow) {
  const item = row.item;
  if (item.type !== "user_message" && item.type !== "assistant_message") return [];
  const text = item.text.replace(/\r/g, "");
  return item.type === "assistant_message" ? searchableBlocks(text) : [text];
}

// Bound the walk by physical rows, not matches: a million tool calls must
// not turn a single backfill step into a table scan. Negative keys preserve
// newest-first order below all messages committed since the migration.
function enqueueOlder(sql: WriteSql): void {
  const state = sql.get<{ remaining: number; high: number }>(
    "SELECT * FROM timeline_search_backfill",
  );
  if (!state) return;
  const rows = sql.all<{
    id: number;
    scope_id: number;
    seq_start: number;
    item_type: string;
    retired_by: number | null;
  }>(
    "SELECT rowid AS id,scope_id,seq_start,item_type,retired_by FROM timeline_rows WHERE rowid<=? ORDER BY rowid DESC LIMIT 128",
    state.remaining,
  );
  for (const row of rows) {
    if (
      row.retired_by !== null ||
      (row.item_type !== "user_message" && row.item_type !== "assistant_message")
    )
      continue;
    sql.run(
      "INSERT OR IGNORE INTO timeline_search_docs(id,scope_id,seq_start) SELECT ?,id,? FROM timeline_scopes WHERE id=? AND subagent_id IS NULL",
      row.id - state.high - 1,
      row.seq_start,
      row.scope_id,
    );
  }
  if (rows.length < 128) sql.run("DELETE FROM timeline_search_backfill");
  else sql.run("UPDATE timeline_search_backfill SET remaining=?", rows[rows.length - 1]!.id - 1);
}

function pending(sql: ReadSql) {
  return (
    !!sql.get("SELECT 1 FROM timeline_search_docs WHERE dirty=1 LIMIT 1") ||
    !!sql.get("SELECT 1 FROM timeline_search_backfill")
  );
}

export class TimelineHistorySearch {
  private warming?: Promise<void>;
  constructor(
    private readonly database: DaemonDatabase,
    private readonly readRow: ReadRow,
  ) {}

  private async warm() {
    while (this.database.read(pending)) {
      this.database.write((sql) => {
        const deadline = performance.now() + 5;
        const queue = sql.all<DocumentRow>(
          "SELECT id,scope_id,seq_start FROM timeline_search_docs WHERE dirty=1 ORDER BY id DESC LIMIT 32",
        );
        if (!queue.length) {
          enqueueOlder(sql);
          return;
        }
        for (const doc of queue) {
          const row = this.readRow(sql, doc.scope_id, doc.seq_start);
          sql.run(
            "INSERT INTO timeline_search_fts(rowid,text) VALUES(?,?)",
            doc.id,
            indexText(blocks(row)),
          );
          sql.run("UPDATE timeline_search_docs SET dirty=0 WHERE id=?", doc.id);
          if (performance.now() >= deadline) break;
        }
      });
      await setImmediate();
    }
  }

  async search(input: HistorySearchInput): Promise<HistorySearchPage> {
    const before = input.cursor === undefined ? Number.MAX_SAFE_INTEGER : Number(input.cursor);
    if (
      !Number.isSafeInteger(before) ||
      (input.cursor !== undefined && String(before) !== input.cursor)
    )
      throw new Error("Invalid search cursor");
    if (!input.query.trim() || !input.agents.size)
      return { hits: [], nextCursor: null, partial: false };
    const matcher = historyMatcher(input.query, input.mode);
    // One shared lazy backfill. Large histories can outlive a request; clients
    // see partial=true and can repeat the search after indexing catches up.
    this.warming ??= this.warm().finally(() => {
      this.warming = undefined;
    });
    await Promise.race([this.warming, setTimeout(150, undefined, { ref: false })]);
    return this.database.read((sql) => {
      const hits: AgentHistorySearchHit[] = [];
      const partial = pending(sql);
      const limit = input.limit ?? 50;
      const deadline = performance.now() + 20;
      const source = matcher.fts
        ? "timeline_search_fts f CROSS JOIN timeline_search_docs d ON d.id=f.rowid"
        : "timeline_search_docs d";
      const id = matcher.fts ? "f.rowid" : "d.id";
      const candidates = sql.iterate<Candidate>(
        `SELECT d.id,d.scope_id,d.seq_start,s.agent_id,s.epoch,s.retirement_count FROM ${source}
     CROSS JOIN timeline_scopes s ON s.id=d.scope_id
     WHERE ${matcher.fts ? "timeline_search_fts MATCH ? AND " : ""}${id} < ? AND d.dirty=0 ORDER BY ${id} DESC`,
        ...(matcher.fts ? [matcher.fts, before] : [before]),
      );
      let scanned = 0;
      let last: number | undefined;
      for (const doc of candidates) {
        if (last !== undefined && ++scanned % 8 === 0 && performance.now() >= deadline)
          return { hits, partial, nextCursor: String(last) };
        last = doc.id;
        if (!input.agents.has(doc.agent_id)) continue;
        const row = this.readRow(sql, doc.scope_id, doc.seq_start);
        if (input.since !== undefined && Date.parse(row.timestamp) < input.since) continue;
        const match = matcher.match(blocks(row));
        if (!match) continue;
        if (hits.length === limit) return { hits, partial, nextCursor: String(doc.id + 1) };
        hits.push({
          agentId: doc.agent_id,
          epoch: input.wireEpoch?.(doc.epoch, doc.retirement_count) ?? doc.epoch,
          seq: row.seqEnd,
          role: row.item.type === "user_message" ? "user" : "assistant",
          timestamp: row.timestamp,
          ...match,
        });
      }
      return { hits, partial, nextCursor: null };
    });
  }
}
