import { createContext, useContext, useMemo, type ComponentType } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { markdownCopyDataSet, TRAILING_CODE_LINE_BREAKS } from "@/assistant-selection-copy/markup";

export interface MarkdownCodeBlock {
  /** Position among the message's code blocks, counting every code block in any language. */
  index: number;
  /** The block's code without its trailing line breaks. */
  code: string;
  /** Lowercase first word of the fence info string. */
  language: string;
}

export interface MarkdownCodeBlockAccessoryProps {
  block: MarkdownCodeBlock;
}

/**
 * Controls a surface renders below code blocks in some languages, such as plugin code-block
 * actions in an assistant message. The Markdown renderer keeps rendering the code itself.
 */
export interface CodeBlockAccessory {
  languages: ReadonlySet<string>;
  Component: ComponentType<MarkdownCodeBlockAccessoryProps>;
}

const NO_LANGUAGES: ReadonlySet<string> = new Set();

export const CodeBlockAccessoryContext = createContext<CodeBlockAccessory | null>(null);

/** Code blocks rendered by the earlier streaming parts of the same message. */
export const CodeBlockOffsetContext = createContext(0);

export function useCodeBlockAccessoryLanguages(): ReadonlySet<string> {
  return useContext(CodeBlockAccessoryContext)?.languages ?? NO_LANGUAGES;
}

/** The accessory below one code block of a Markdown part, or nothing when its language has none. */
export function CodeBlockAccessorySlot({
  partIndex,
  code,
  language,
}: {
  /** Position among the part's code blocks. */
  partIndex: number;
  code: string;
  language: string | null;
}) {
  const accessory = useContext(CodeBlockAccessoryContext);
  const offset = useContext(CodeBlockOffsetContext);
  const index = offset + partIndex;
  const block = useMemo<MarkdownCodeBlock | null>(
    () =>
      language === null
        ? null
        : { index, code: code.replace(TRAILING_CODE_LINE_BREAKS, ""), language },
    [index, code, language],
  );
  if (!accessory || !block || !accessory.languages.has(block.language)) return null;
  const Accessory = accessory.Component;
  // Selection copy and chat find skip the controls; they belong to no message text.
  return (
    <View style={styles.slot} dataSet={markdownCopyDataSet.ignore}>
      <Accessory block={block} />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  slot: {
    marginTop: theme.spacing[2],
    gap: theme.spacing[2],
  },
}));
