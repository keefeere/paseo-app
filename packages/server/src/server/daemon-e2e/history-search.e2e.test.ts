import { expect, test, vi } from "vitest";
import { tmpdir } from "node:os";
import { createDaemonTestContext } from "../test-utils/index.js";

test("history search streams projected matches with chat-find anchors and respects filters", async () => {
  const ctx = await createDaemonTestContext();
  try {
    const { client } = ctx;
    const info = client.getLastServerInfoMessage()!;
    expect(info.features?.agentHistoryMessageSearch).toBe(true);
    const legacy = vi.spyOn(client, "getLastServerInfoMessage").mockReturnValueOnce({
      ...info,
      features: {
        ...info.features,
        agentHistoryMessageSearch: undefined,
        agentHistorySearch: true,
      },
    });
    await expect(client.searchAgentHistory({ query: "needle" })).rejects.toThrow("Update the host");
    legacy.mockRestore();
    const cwd = tmpdir();
    const a = await client.createAgent({ provider: "codex", cwd, title: "First" });
    const b = await client.createAgent({ provider: "codex", cwd, title: "Second" });
    const manager = ctx.daemon.daemon.agentManager;
    await manager.appendTimelineItem(a.id, { type: "user_message", text: "яка needle" });
    await manager.appendTimelineItem(b.id, { type: "assistant_message", text: "**needle**" });
    const ids: string[] = [];
    const page = await client.searchAgentHistory({ query: "needle", cwd }, (batch) =>
      ids.push(...batch.map((hit) => hit.agentId)),
    );
    expect(ids).toEqual([b.id, a.id]);
    expect(page.hits.map((hit) => hit.agentId)).toEqual(ids);
    expect(page).toMatchObject({ partial: false, nextCursor: null, error: null });
    const timeline = await client.fetchAgentTimeline(b.id, { direction: "tail", limit: 1 });
    expect(page.hits[0]).toMatchObject({
      epoch: timeline.epoch,
      seq: timeline.entries.at(-1)?.seqEnd,
      role: "assistant",
      terms: ["needle"],
    });
    expect((await client.searchAgentHistory({ query: "який" })).hits).toEqual([]);
    const words = await client.searchAgentHistory({
      query: "який",
      mode: "words",
      agentIds: [a.id],
    });
    expect(words.hits).toEqual([
      expect.objectContaining({ agentId: a.id, role: "user", terms: ["яка"] }),
    ]);
    expect(
      (await client.searchAgentHistory({ query: "needle", cwd: cwd + "/unrelated" })).hits,
    ).toEqual([]);
    expect((await client.searchAgentHistory({ query: "needle", agentIds: [] })).hits).toEqual([]);
    await client.archiveAgent(a.id);
    expect((await client.searchAgentHistory({ query: "needle", agentIds: [a.id] })).hits).toEqual(
      [],
    );
    expect(
      (
        await client.searchAgentHistory({
          query: "needle",
          includeArchived: true,
          agentIds: [a.id],
        })
      ).hits,
    ).toHaveLength(1);
    await expect(client.searchAgentHistory({ query: "needle", cursor: "invalid" })).rejects.toThrow(
      "Invalid search cursor",
    );
  } finally {
    await ctx.cleanup();
  }
}, 60000);
