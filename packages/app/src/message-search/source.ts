import type {
  AgentHistorySearchHit,
  AgentHistorySearchPayload,
} from "@getpaseo/client/internal/daemon-client";
import type { SearchBatches, SearchHit, SearchSource } from "@/search";
import { onOnlineHostFeaturesChange, selectHostFeature } from "@/runtime/host-features";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { toErrorMessage } from "@/utils/error-messages";

/** Hits per host page. The host caps a page at 200. */
const PAGE_SIZE = 50;
/** Shorter queries match nearly every message and only cost the host a scan. */
export const MESSAGE_SEARCH_MIN_QUERY_LENGTH = 2;

export type MessageSearchMode = "literal" | "words";

export interface MessageSearchScope {
  mode: MessageSearchMode;
}

/** One message a host found, with the host it came from. */
export interface MessageSearchHit extends AgentHistorySearchHit {
  serverId: string;
}

/** The slice of a daemon client the source calls. */
export interface MessageSearchClient {
  searchAgentHistory(
    options: { query: string; mode: MessageSearchMode; limit: number; cursor?: string },
    onHits?: (hits: AgentHistorySearchHit[]) => void,
  ): Promise<AgentHistorySearchPayload>;
}

export interface MessageSearchHost {
  serverId: string;
  client: MessageSearchClient;
}

export interface MessageSearchSourceOptions {
  /** The hosts to search. Default: every online host that supports message search. */
  hosts?: () => readonly MessageSearchHost[];
}

/** Whether a host can search chat transcripts. `agentHistorySearch` alone lists agents. */
export function canSearchMessages(serverId: string): boolean {
  return selectHostFeature(useSessionStore.getState(), serverId, "agentHistoryMessageSearch");
}

function onlineSearchHosts(): MessageSearchHost[] {
  const runtime = getHostRuntimeStore();
  const hosts: MessageSearchHost[] = [];
  for (const { serverId } of runtime.getHosts()) {
    const client = runtime.getClient(serverId);
    if (!client || runtime.getSnapshot(serverId)?.connectionStatus !== "online") continue;
    if (canSearchMessages(serverId)) hosts.push({ serverId, client });
  }
  return hosts;
}

function hitKey(hit: MessageSearchHit): string {
  return `message:${hit.serverId}:${hit.agentId}:${hit.epoch}:${hit.seq}`;
}

function toSearchHits(serverId: string, hits: readonly AgentHistorySearchHit[]) {
  return hits.map<SearchHit<MessageSearchHit>>((hit) => {
    const value = { ...hit, serverId };
    return { key: hitKey(value), value };
  });
}

interface HostCursor {
  host: MessageSearchHost;
  cursor: string;
}

/**
 * Searches chat transcripts on every host that supports it. Each host's first page lands as one
 * `later` batch, in the order the hosts answer. Hosts that have more hits page through `older`,
 * one host page per `loadMore()`.
 */
export function createMessageSearchSource(
  options: MessageSearchSourceOptions = {},
): SearchSource<MessageSearchScope, MessageSearchHit> {
  const hostsOf = options.hosts ?? onlineSearchHosts;

  return {
    id: "messages",

    search(query, scope, signal) {
      const search = query.trim();
      if (search.length < MESSAGE_SEARCH_MIN_QUERY_LENGTH) return { now: [] };
      const hosts = hostsOf();
      if (hosts.length === 0) return { now: [] };
      const more: HostCursor[] = [];

      async function page(host: MessageSearchHost, cursor?: string) {
        try {
          return await host.client.searchAgentHistory({
            query: search,
            mode: scope.mode,
            limit: PAGE_SIZE,
            ...(cursor ? { cursor } : {}),
          });
        } catch (error) {
          throw new Error(toErrorMessage(error), { cause: error });
        }
      }

      async function* later(): SearchBatches<MessageSearchHit> {
        const pending = new Map(
          hosts.map((host) => [
            host.serverId,
            page(host).then(
              (payload) => ({ host, payload, error: null }),
              (error: unknown) => ({ host, payload: null, error }),
            ),
          ]),
        );
        // One host failing must not hide the others' hits, so it is reported after they answer.
        let failure: unknown = null;
        while (pending.size > 0) {
          const { host, payload, error } = await Promise.race(pending.values());
          pending.delete(host.serverId);
          if (signal.aborted) return;
          if (!payload) {
            failure ??= error;
            continue;
          }
          if (payload.nextCursor) more.push({ host, cursor: payload.nextCursor });
          yield toSearchHits(host.serverId, payload.hits);
        }
        if (failure) throw failure;
      }

      const older: SearchBatches<MessageSearchHit> = {
        async *[Symbol.asyncIterator]() {
          while (more.length > 0) {
            const next = more[0]!;
            const payload = await page(next.host, next.cursor);
            if (payload.nextCursor) next.cursor = payload.nextCursor;
            else more.shift();
            yield toSearchHits(next.host.serverId, payload.hits);
          }
        },
      };

      return { now: [], later: later(), older };
    },

    // The host decides what matches. A typed change asks it again.
    stillMatches: () => false,

    onChanged(listener) {
      if (options.hosts) return () => {};
      return onOnlineHostFeaturesChange(["agentHistoryMessageSearch"], listener);
    },
  };
}
