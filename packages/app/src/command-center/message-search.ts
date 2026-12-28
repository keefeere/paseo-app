import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createSearchSession, type SearchSession, type SearchSnapshot } from "@/search";
import {
  createMessageSearchSource,
  MESSAGE_SEARCH_MIN_QUERY_LENGTH,
  type MessageSearchHit,
  type MessageSearchScope,
} from "@/message-search/source";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { useSessionStore } from "@/stores/session-store";
import type { CommandCenterInteraction } from "./interaction";
import { availableCommandCenterTabs, resolveCommandCenterTab } from "./tabs";

export interface CommandCenterMessageSearch {
  /** The Messages tab asked the hosts for this query. Otherwise the snapshot is stale. */
  asked: boolean;
  snapshot: SearchSnapshot<MessageSearchHit>;
}

const IDLE: CommandCenterMessageSearch = {
  asked: false,
  snapshot: {
    query: "",
    rows: [],
    pending: false,
    landed: false,
    hasMore: false,
    loadingMore: false,
    errors: [],
  },
};

/**
 * What a typed query asks the hosts. A query in double quotes is one literal phrase; anything
 * else matches its words in any order and form, so "який максимально" finds "Максимальна … яка".
 */
export function parseMessageQuery(
  input: string,
): { query: string; scope: MessageSearchScope } | null {
  const trimmed = input.trim();
  const quoted = /^"(.+)"$/u.exec(trimmed);
  const query = quoted ? quoted[1]!.trim() : trimmed;
  if (query.length < MESSAGE_SEARCH_MIN_QUERY_LENGTH) return null;
  return { query, scope: { mode: quoted ? "literal" : "words" } };
}

function createCommandCenterMessageSearch() {
  const listeners = new Set<() => void>();
  let state = IDLE;
  let session: SearchSession<MessageSearchScope, MessageSearchHit> | null = null;
  let asked = false;
  let lastAsk: string | null = null;

  function refresh() {
    if (!session) return;
    const snapshot = session.getSnapshot();
    if (asked === state.asked && snapshot === state.snapshot) return;
    state = { asked, snapshot };
    for (const listener of listeners) listener();
  }

  function show(view: { messagesTab: boolean; query: string }) {
    if (!session) return;
    const parsed = view.messagesTab ? parseMessageQuery(view.query) : null;
    if (!parsed) {
      asked = false;
      lastAsk = null;
      refresh();
      return;
    }
    const key = `${parsed.scope.mode}:${parsed.query}`;
    if (key === lastAsk) return;
    lastAsk = key;
    asked = true;
    session.ask(parsed.query, parsed.scope);
    refresh();
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open(view: { messagesTab: boolean; query: string }) {
      session = createSearchSession({ sources: [createMessageSearchSource()] });
      session.subscribe(refresh);
      show(view);
    },
    show,
    loadMore() {
      if (asked) session?.loadMore();
    },
    close() {
      session?.close();
      session = null;
      asked = false;
      lastAsk = null;
      state = IDLE;
      for (const listener of listeners) listener();
    },
  };
}

function readView(interaction: CommandCenterInteraction) {
  const store = useKeyboardShortcutsStore.getState();
  const tab = resolveCommandCenterTab(store.commandCenterTab, availableCommandCenterTabs());
  return {
    messagesTab: tab === "messages" && store.commandCenterSublist === null,
    query: interaction.getSnapshot().query,
  };
}

/** The transcript search behind the Messages tab while Command Center is open. */
export function useCommandCenterMessageSearch(input: {
  open: boolean;
  interaction: CommandCenterInteraction;
}): { search: CommandCenterMessageSearch; loadMore(): void } {
  const [model] = useState(createCommandCenterMessageSearch);
  const { open, interaction } = input;
  useLayoutEffect(() => {
    if (!open) return;
    model.open(readView(interaction));
    const show = () => model.show(readView(interaction));
    const stopQuery = interaction.subscribe(show);
    const stopTab = useKeyboardShortcutsStore.subscribe(show);
    return () => {
      stopQuery();
      stopTab();
      model.close();
    };
  }, [interaction, model, open]);
  const search = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
  return { search, loadMore: model.loadMore };
}

/** Whether any connected host can search chat transcripts. */
export function useHasMessageSearchHost(): boolean {
  return useSessionStore((state) =>
    Object.values(state.sessions).some(
      (session) => session?.serverInfo?.features?.agentHistoryMessageSearch === true,
    ),
  );
}
