import type { LegendListRef } from "@legendapp/list/react-native";
import { getStreamItemMessageId, type StreamItem } from "@/types/stream";

export function findNativeMessageJumpRow(
  rows: readonly StreamItem[],
  messageId: string,
): string | undefined {
  return rows.find((item) => getStreamItemMessageId(item) === messageId)?.id;
}

export function resolveNativeMessageJumpRow(input: {
  rows: readonly StreamItem[];
  messageId: string | undefined;
  isActive: boolean;
  isListPlaced: boolean;
  isEndPinned: boolean;
}): string | undefined {
  if (
    input.messageId === undefined ||
    !input.isActive ||
    !input.isListPlaced ||
    input.isEndPinned
  ) {
    return undefined;
  }
  return findNativeMessageJumpRow(input.rows, input.messageId);
}

export async function scrollNativeMessageIntoView(
  list: Pick<LegendListRef, "scrollToKey">,
  rowId: string,
  topInset: number,
  onError: (error: unknown) => void,
): Promise<void> {
  try {
    await list.scrollToKey({ key: rowId, animated: false, viewPosition: 0, viewOffset: topInset });
  } catch (error) {
    onError(error);
  }
}
