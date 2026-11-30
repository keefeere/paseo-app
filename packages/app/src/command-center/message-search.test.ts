import type { AgentMessagesSearchPayload } from "@getpaseo/client/internal/daemon-client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { searchHost, type MessageSearchHit } from "./message-search";

vi.mock("@/runtime/host-runtime", () => ({
  getHostRuntimeStore: vi.fn(),
}));

function makeHit(index: number): AgentMessagesSearchPayload["hits"][number] {
  return {
    agentId: `agent-${index}`,
    agentTitle: `Agent ${index}`,
    workspaceId: "ws-1",
    workspaceName: "Paseo",
    projectName: "Paseo",
    branch: "main",
    cwd: "/repo",
    archived: false,
    epoch: "epoch-1",
    seq: index,
    role: "assistant",
    occurredAt: new Date(1_700_000_000_000 + index * 1000).toISOString(),
    snippet: `match ${index}`,
    ranges: [{ start: 0, length: 5 }],
    score: index,
  };
}

describe("searchHost pagination partial flag", () => {
  const searchAgentMessages = vi.fn();

  beforeEach(() => {
    searchAgentMessages.mockReset();
    vi.mocked(getHostRuntimeStore).mockReturnValue({
      getClient: () => ({ searchAgentMessages }),
    } as unknown as ReturnType<typeof getHostRuntimeStore>);
  });

  it("marks results partial when hitting the 40-hit client cap with a remaining cursor", async () => {
    const fortyHits = Array.from({ length: 40 }, (_, i) => makeHit(i));
    searchAgentMessages.mockResolvedValueOnce({
      hits: fortyHits,
      nextCursor: 40,
      partial: false,
    });

    const pages: MessageSearchHit[][] = [];
    const result = await searchHost("srv-1", "match", true, (pageHits) => pages.push(pageHits));

    expect(searchAgentMessages).toHaveBeenCalledTimes(1);
    expect(pages).toHaveLength(1);
    expect(result.hits).toHaveLength(40);
    expect(result.partial).toBe(true);
  });

  it("marks results partial when exhausting the 3-page client cap with a remaining cursor", async () => {
    searchAgentMessages
      .mockResolvedValueOnce({ hits: [makeHit(1)], nextCursor: 10, partial: false })
      .mockResolvedValueOnce({ hits: [makeHit(2)], nextCursor: 20, partial: false })
      .mockResolvedValueOnce({ hits: [makeHit(3)], nextCursor: 30, partial: false });

    const result = await searchHost("srv-1", "match", true, () => {});

    expect(searchAgentMessages).toHaveBeenCalledTimes(3);
    expect(result.hits).toHaveLength(3);
    expect(result.partial).toBe(true);
  });

  it("keeps partial false when the host finishes with nextCursor null", async () => {
    searchAgentMessages
      .mockResolvedValueOnce({ hits: [makeHit(1)], nextCursor: 10, partial: false })
      .mockResolvedValueOnce({ hits: [makeHit(2)], nextCursor: null, partial: false });

    const result = await searchHost("srv-1", "match", false, () => {});

    expect(searchAgentMessages).toHaveBeenCalledTimes(2);
    expect(result.hits).toHaveLength(2);
    expect(result.partial).toBe(false);
  });

  it("preserves host-reported partial true even when nextCursor is null", async () => {
    searchAgentMessages.mockResolvedValueOnce({
      hits: [makeHit(1)],
      nextCursor: null,
      partial: true,
    });

    const result = await searchHost("srv-1", "match", true, () => {});

    expect(result.partial).toBe(true);
  });
});
