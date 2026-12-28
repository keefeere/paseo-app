import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Button } from "@/components/ui/button";
import { getDesktopHost } from "@/desktop/host";
import { getAutoDismissDelayMs } from "@/stores/download-toast-policy";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet, useUnistyles } from "react-native-unistyles";
import Check from "lucide-react-native/icons/check";
import X from "lucide-react-native/icons/x";
import XCircle from "lucide-react-native/icons/circle-x";
import { useDownloadStore, formatSpeed, formatEta, type Download } from "@/stores/download-store";

function getDownloadStatusText(download: Download, t: TFunction): string {
  if (download.status === "downloading") {
    if (download.progress) {
      return `${Math.round(download.progress.percent * 100)}% · ${formatSpeed(download.progress.speed)} · ${formatEta(download.progress.eta)}`;
    }
    return t("common.states.starting");
  }
  if (download.status === "complete") return t("common.states.downloadComplete");
  return download.message ?? t("common.states.downloadFailed");
}

export function DownloadToast() {
  const { theme } = useUnistyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const downloads = useDownloadStore((state) => state.downloads);
  const activeDownloadId = useDownloadStore((state) => state.activeDownloadId);
  const dismissDownload = useDownloadStore((state) => state.dismissDownload);
  const dismissTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeDownload = activeDownloadId ? downloads.get(activeDownloadId) : null;

  useEffect(() => {
    if (dismissTimeoutRef.current) {
      clearTimeout(dismissTimeoutRef.current);
      dismissTimeoutRef.current = null;
    }

    const delay = activeDownload ? getAutoDismissDelayMs(activeDownload) : null;
    if (activeDownload && delay !== null) {
      dismissTimeoutRef.current = setTimeout(() => {
        dismissDownload(activeDownload.id);
      }, delay);
    }

    return () => {
      if (dismissTimeoutRef.current) {
        clearTimeout(dismissTimeoutRef.current);
      }
    };
  }, [activeDownload, dismissDownload]);

  const containerStyle = useMemo(
    () => [styles.container, { bottom: theme.spacing[4] + insets.bottom }],
    [theme.spacing, insets.bottom],
  );

  const handleDismiss = useCallback(() => {
    if (activeDownload) {
      dismissDownload(activeDownload.id);
    }
  }, [activeDownload, dismissDownload]);

  if (!activeDownload) {
    return null;
  }

  return (
    <View style={containerStyle} pointerEvents="box-none">
      <View style={styles.toast}>
        {activeDownload.status === "downloading" ? (
          <LoadingSpinner size="small" color={theme.colors.foreground} />
        ) : null}
        {activeDownload.status === "complete" ? (
          <Check size={18} color={theme.colors.primary} />
        ) : null}
        {activeDownload.status !== "downloading" && activeDownload.status !== "complete" ? (
          <XCircle size={18} color={theme.colors.destructive} />
        ) : null}
        <View style={styles.textContainer}>
          <Text style={styles.fileName} numberOfLines={1}>
            {activeDownload.fileName}
          </Text>
          <Text style={styles.status}>{getDownloadStatusText(activeDownload, t)}</Text>
          {activeDownload.status === "downloading" && activeDownload.progress && (
            <View style={styles.progressBar}>
              <ProgressFill percent={activeDownload.progress.percent} />
            </View>
          )}
          {activeDownload.savedPath ? (
            <SavedFileActions key={activeDownload.id} path={activeDownload.savedPath} />
          ) : null}
        </View>
        {activeDownload.status !== "downloading" && (
          <Pressable onPress={handleDismiss} hitSlop={8} style={styles.dismiss}>
            <X size={16} color={theme.colors.foregroundMuted} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

type FileAction = "open" | "reveal";

/** Open the file the desktop app saved, or show it in its folder. */
function SavedFileActions({ path }: { path: string }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<FileAction | null>(null);
  const [failed, setFailed] = useState<FileAction | null>(null);
  const run = useCallback(
    async (action: FileAction) => {
      const editor = getDesktopHost()?.editor;
      const perform = action === "open" ? editor?.openDefaultApp : editor?.revealPath;
      setPending(action);
      setFailed(null);
      try {
        if (!perform) throw new Error("The desktop app cannot open files");
        await perform({ path });
      } catch (error) {
        console.warn("[DownloadToast] Failed to open a downloaded file", error);
        setFailed(action);
      } finally {
        setPending(null);
      }
    },
    [path],
  );
  const open = useCallback(() => void run("open"), [run]);
  const reveal = useCallback(() => void run("reveal"), [run]);
  return (
    <View style={styles.actions}>
      <View style={styles.actionRow}>
        <Button
          size="sm"
          variant="secondary"
          loading={pending === "open"}
          disabled={pending !== null}
          onPress={open}
          testID="download-toast-open"
        >
          {t("downloads.open")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          loading={pending === "reveal"}
          disabled={pending !== null}
          onPress={reveal}
          testID="download-toast-open-folder"
        >
          {t("downloads.openFolder")}
        </Button>
      </View>
      {failed ? (
        <Text style={styles.actionError}>
          {t(failed === "open" ? "downloads.openFailed" : "downloads.openFolderFailed")}
        </Text>
      ) : null}
    </View>
  );
}

function ProgressFill({ percent }: { percent: number }) {
  const width: `${number}%` = `${Math.round(percent * 100)}%`;
  const fillStyle = useMemo(() => [styles.progressFill, { width }], [width]);
  return <View style={fillStyle} />;
}

const styles = StyleSheet.create((theme) => ({
  container: {
    position: "absolute",
    left: theme.spacing[4],
    right: theme.spacing[4],
    zIndex: 1000,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    backgroundColor: theme.colors.surface2,
    borderRadius: theme.borderRadius.lg,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    paddingVertical: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
    ...theme.shadow.md,
  },
  textContainer: {
    flex: 1,
    gap: theme.spacing[1],
  },
  fileName: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
  },
  status: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  progressBar: {
    height: 3,
    backgroundColor: theme.colors.surface2,
    borderRadius: theme.borderRadius.full,
    marginTop: theme.spacing[1],
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: theme.colors.primary,
    borderRadius: theme.borderRadius.full,
  },
  dismiss: {
    padding: theme.spacing[1],
  },
  actions: {
    marginTop: theme.spacing[1],
    gap: theme.spacing[1],
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  actionError: {
    color: theme.colors.destructive,
    fontSize: theme.fontSize.sm,
  },
}));
