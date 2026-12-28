import { describe, expect, it } from "vitest";
import type {
  AgentHistorySearchHit,
  AgentHistorySearchPayload,
} from "@getpaseo/client/internal/daemon-client";
import { createSearchSession } from "@/search";
import { parseMessageQuery } from "@/command-center/message-search";
import { createMessageSearchSource, type MessageSearchClient } from "./source";

function hit(agentId: string, seq: number): AgentHistorySearchHit {
  return {
    agentId,
    epoch: "epoch",
    seq,
    role: "assistant",
    count: 1,
    terms: ["invoice"],
    snippet: "the invoice total",
    timestamp: "2026-12-28T10:00:00.000Z",
  };
}

function payload(
  hits: AgentHistorySearchHit[],
  nextCursor: string | null = null,
): AgentHistorySearchPayload {
  return { requestId: "request", hits, partial: false, nextCursor, error: null };
}

interface Call {
  query: string;
  mode: string;
  cursor?: string;
}

function client(pages: Record<string, AgentHistorySearchPayload | Error>, calls: Call[]) {
  return {
    async searchAgentHistory(options) {
      calls.push({ query: options.query, mode: options.mode, cursor: options.cursor });
      const page = pages[options.cursor ?? "first"];
      if (!page) throw new Error(`No page ${options.cursor}`);
      if (page instanceof Error) throw page;
      return page;
    },
  } satisfies MessageSearchClient;
}

async function settle(session: { getSnapshot(): { pending: boolean; loadingMore: boolean } }) {
  await expect
    .poll(() => {
      const snapshot = session.getSnapshot();
      return snapshot.pending || snapshot.loadingMore;
    })
    .toBe(false);
}

describe("message search source", () => {
  it("lists every host's hits, pages hosts that have more, and keys hits by host", async () => {
    const callsA: Call[] = [];
    const callsB: Call[] = [];
    const session = createSearchSession({
      debounceMs: 0,
      sources: [
        createMessageSearchSource({
          hosts: () => [
            {
              serverId: "a",
              client: client(
                { first: payload([hit("agent-1", 4)], "next"), next: payload([hit("agent-2", 9)]) },
                callsA,
              ),
            },
            { serverId: "b", client: client({ first: payload([hit("agent-1", 4)]) }, callsB) },
          ],
        }),
      ],
    });
    session.ask("invoice", { mode: "words" });
    await settle(session);
    expect(
      session
        .getSnapshot()
        .rows.map((row) => row.key)
        .sort(),
    ).toEqual(["message:a:agent-1:epoch:4", "message:b:agent-1:epoch:4"]);
    expect(session.getSnapshot().hasMore).toBe(true);
    session.loadMore();
    await settle(session);
    expect(session.getSnapshot().rows.map((row) => row.key)).toContain("message:a:agent-2:epoch:9");
    expect(callsA).toEqual([
      { query: "invoice", mode: "words", cursor: undefined },
      { query: "invoice", mode: "words", cursor: "next" },
    ]);
    expect(callsB).toHaveLength(1);
    session.close();
  });

  it("keeps the hits of hosts that answered when another host fails", async () => {
    const session = createSearchSession({
      debounceMs: 0,
      sources: [
        createMessageSearchSource({
          hosts: () => [
            { serverId: "a", client: client({ first: new Error("offline") }, []) },
            { serverId: "b", client: client({ first: payload([hit("agent-1", 4)]) }, []) },
          ],
        }),
      ],
    });
    session.ask("invoice", { mode: "words" });
    await settle(session);
    expect(session.getSnapshot().rows.map((row) => row.value.serverId)).toEqual(["b"]);
    expect(session.getSnapshot().errors.map((error) => error.message)).toEqual(["offline"]);
    session.close();
  });

  it("asks no host for a query too short to search", () => {
    const calls: Call[] = [];
    const source = createMessageSearchSource({
      hosts: () => [{ serverId: "a", client: client({}, calls) }],
    });
    expect(source.search("a", { mode: "words" }, new AbortController().signal)).toEqual({
      now: [],
    });
    expect(calls).toEqual([]);
  });
});

describe("parseMessageQuery", () => {
  it("matches words by default and a quoted phrase literally", () => {
    expect(parseMessageQuery("  який максимально ")).toEqual({
      query: "який максимально",
      scope: { mode: "words" },
    });
    expect(parseMessageQuery('"250 Bq"')).toEqual({ query: "250 Bq", scope: { mode: "literal" } });
    expect(parseMessageQuery("a")).toBeNull();
    expect(parseMessageQuery('" "')).toBeNull();
  });
});
