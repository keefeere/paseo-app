import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { View, Text } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import { PaneFind, findShortcutPlatform, isFindShortcut, type PaneFindHandle } from "@/pane-find";
import { Button } from "@/components/ui/button";
import { usePaneFocus } from "@/panels/pane-context";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { hasActiveOverlay } from "@/keyboard";
import { isImeComposingKeyboardEvent } from "@/utils/keyboard-ime";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { planTimelinePromptJump } from "@/timeline/timeline-sync-plan";
import { consumeChatSearchJump, useChatSearchJump } from "@/message-search/jump";
import { ChatFindModel, type ChatFindFailure } from "./model";
import { findMessageMatches } from "./ranges.web";
import { createFindViewport } from "./viewport.web";
import type { ChatFindProps, ChatFindExpansionProps } from "./types";

const SelectedMessage = createContext<string | null>(null);
const FAILURE_TEXT: Record<ChatFindFailure, string> = {
  connection: "paneFind.connectionFailure",
  historyChanged: "paneFind.historyChangedFailure",
  reveal: "paneFind.revealFailure",
};
const WIDGET_DATASET = { chatFindWidget: "true" };
const ROOT_STYLE = {
  display: "flex",
  flex: 1,
  minHeight: 0,
  position: "relative",
  outline: "none",
} as const;
let nextHighlightId = 0;

/**
 * The message chat find has landed on, for surfaces that must keep it addressable:
 * the row that lifts its render cap, and the web virtualizer that has to mount every
 * block row of it so the whole message can be counted and highlighted.
 */
export function useChatFindSelectedMessageId(): string | null {
  return useContext(SelectedMessage);
}

export function ChatFindExpansion({ messageId, children }: ChatFindExpansionProps) {
  return children(useChatFindSelectedMessageId() === messageId);
}

export function ChatFind({
  agentId,
  serverId,
  epoch,
  rewindSeq,
  items,
  viewportRef,
  revealLoadedMessage,
  visibleMessageIds,
  children,
}: ChatFindProps) {
  const { t } = useTranslation();
  const widget = useRef<PaneFindHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  const bindings = useRef({ viewportRef, revealLoadedMessage, visibleMessageIds });
  bindings.current = { viewportRef, revealLoadedMessage, visibleMessageIds };
  const [highlightName] = useState(() => `paseo-chat-find-${++nextHighlightId}`);
  const { isInteractive } = usePaneFocus();
  const active = useRetainedPanelActive();
  const model = useMemo(
    () =>
      new ChatFindModel({
        search(query, cursor) {
          const client = getHostRuntimeStore().getClient(serverId);
          if (!client) return Promise.reject(new Error("Host disconnected"));
          return client.searchAgentTimeline({ agentId, query, cursor });
        },
        load(targetEpoch, seq) {
          return getHostRuntimeStore().fetchAgentTimeline(
            serverId,
            agentId,
            planTimelinePromptJump({ epoch: targetEpoch, seq }),
          );
        },
        ...createFindViewport({
          getBindings: () => bindings.current,
          getRoot: () => root.current,
          highlightName,
        }),
      }),
    [agentId, serverId, highlightName],
  );
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
  const termsHighlightName = `${highlightName}-terms`;
  // A message search result opens find on its first matched spelling, at its message, and
  // marks every term the host matched there: a words search can match several spellings.
  const jump = useChatSearchJump(serverId, agentId);
  const [jumpTerms, setJumpTerms] = useState<{ query: string; terms: readonly string[] } | null>(
    null,
  );
  useEffect(() => {
    if (!jump || !active) return;
    consumeChatSearchJump(jump);
    const query = jump.terms[0]!;
    setJumpTerms({ query, terms: jump.terms });
    model.openAt(query, jump.seq);
  }, [active, jump, model]);
  const markedTerms = state.open && jumpTerms?.query === state.query ? jumpTerms.terms : null;
  const markedMessageId = state.phase === "ready" ? state.selectedItemId : null;
  useEffect(() => {
    if (!markedTerms || !markedMessageId) return;
    const ranges = markedTerms.flatMap((term) =>
      findMessageMatches(root.current, markedMessageId, term),
    );
    if (ranges.length === 0) return;
    CSS.highlights.set(termsHighlightName, new Highlight(...ranges));
    return () => {
      CSS.highlights.delete(termsHighlightName);
    };
  }, [markedMessageId, markedTerms, termsHighlightName]);
  useEffect(() => {
    model.updateHistory(epoch, items, rewindSeq);
  }, [model, epoch, items, rewindSeq]);
  useEffect(() => () => model.close(), [model]);
  useEffect(() => {
    if (!active) model.close();
  }, [active, model]);
  useEffect(() => {
    if (!active || !isInteractive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || hasActiveOverlay() || isImeComposingKeyboardEvent(event))
        return;
      if (isFindShortcut(event, findShortcutPlatform())) {
        event.preventDefault();
        model.open();
        widget.current?.focus();
      }
    };
    // React Native TextInput stops bubbling key events, including from the composer.
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [active, isInteractive, model]);
  const close = useCallback(() => {
    model.close();
    viewportRef.current?.focus?.();
  }, [model, viewportRef]);
  let status = "";
  if (state.phase === "searching") status = t("paneFind.searching");
  else if (state.phase === "loading") status = t("paneFind.loading");
  else if (state.phase === "error") status = t("paneFind.failed");
  else if (state.query.trim())
    status = state.count
      ? t("paneFind.position", { current: state.occurrence + 1, total: state.count })
      : t("paneFind.noMatches");
  return (
    <div ref={root} tabIndex={-1} style={ROOT_STYLE}>
      <style>{`::highlight(${termsHighlightName}) { background-color: ${styles.termHighlight.backgroundColor}; } ::highlight(${highlightName}) { background-color: ${styles.highlight.backgroundColor}; color: ${styles.highlight.color}; }`}</style>
      <SelectedMessage.Provider value={state.selectedItemId}>{children}</SelectedMessage.Provider>
      {state.open && (
        <View style={styles.overlay} dataSet={WIDGET_DATASET}>
          <PaneFind
            ref={widget}
            query={state.query}
            status={status}
            canNavigate={state.phase === "ready" && state.count > 0}
            onQueryChange={model.setQuery}
            onNext={model.next}
            onPrevious={model.previous}
            onClose={close}
          />
          {state.failure && (
            <View style={styles.error}>
              <Text style={styles.errorText}>{t(FAILURE_TEXT[state.failure])}</Text>
              <Button size="sm" variant="ghost" onPress={model.retry}>
                {t("paneFind.retry")}
              </Button>
            </View>
          )}
        </View>
      )}
    </div>
  );
}
const styles = StyleSheet.create((theme) => ({
  overlay: {
    position: "absolute",
    top: theme.spacing[2],
    right: theme.spacing[3],
    zIndex: 10,
    maxWidth: "100%",
  },
  error: {
    flexDirection: "row",
    alignItems: "center",
    padding: theme.spacing[2],
    backgroundColor: theme.colors.surface1,
  },
  errorText: { color: theme.colors.foreground, fontSize: theme.fontSize.sm, flex: 1 },
  highlight: { backgroundColor: theme.colors.statusWarning, color: theme.colors.surface0 },
  termHighlight: { backgroundColor: theme.colors.statusWarningTint },
}));
