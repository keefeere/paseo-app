import { fromMarkdown } from "mdast-util-from-markdown";
import type { Definition, RootContent } from "mdast";

/** A run of Markdown the native library renders, or a block that needs a view of its own. */
export type NativeBlock =
  | { kind: "markdown"; id: string; source: string }
  | { kind: "mermaid"; id: string; source: string }
  | {
      kind: "code";
      id: string;
      /** The fence's Markdown, rendered by the library so it keeps highlighting and copy. */
      source: string;
      /** Position among the part's code blocks. */
      index: number;
      code: string;
      language: string;
    };

const NO_LANGUAGES: ReadonlySet<string> = new Set();
const FENCE = /```|~~~/;
const INDENTED_LINE = /^(?: {4}|\t)/m;

/** The lowercase first word of a fence info string, or null for an unlabelled block. */
export function codeBlockLanguage(info: string | null | undefined): string | null {
  return info?.trim().split(/\s+/)[0]?.toLowerCase() || null;
}

/**
 * Native enriched-markdown has no fenced-block override, so blocks that need a view of their own
 * leave its engine: Mermaid diagrams anywhere, and top-level fences in a language with a code-block
 * accessory. A fence nested in a list or quote stays in the text: slicing it out would carry the
 * container's markers and indentation into the code.
 */
export function splitNativeBlocks(
  markdown: string,
  accessoryLanguages: ReadonlySet<string> = NO_LANGUAGES,
): NativeBlock[] {
  const accessories = accessoryLanguages.size > 0 && FENCE.test(markdown);
  if (!accessories && !/mermaid/i.test(markdown))
    return [{ kind: "markdown", id: "0", source: markdown }];
  const segments: NativeBlock[] = [];
  const definitions = new Map<string, Definition>();
  let cursor = 0;
  let codeIndex = 0;
  function cut(start: number, end: number): void {
    if (start > cursor)
      segments.push({
        kind: "markdown",
        id: String(segments.length),
        source: markdown.slice(cursor, start),
      });
    cursor = end;
  }
  function visit(node: RootContent, topLevel: boolean): void {
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, node);
    if (node.type !== "code") {
      if ("children" in node) for (const child of node.children) visit(child, false);
      return;
    }
    const index = codeIndex++;
    const language = codeBlockLanguage(node.lang);
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (language === null || start === undefined || end === undefined) return;
    if (language === "mermaid") {
      cut(start, end);
      segments.push({ kind: "mermaid", id: String(segments.length), source: node.value });
    } else if (topLevel && accessoryLanguages.has(language)) {
      cut(start, end);
      segments.push({
        kind: "code",
        id: String(segments.length),
        source: markdown.slice(start, end),
        index,
        code: node.value,
        language,
      });
    }
  }
  for (const child of fromMarkdown(markdown).children) visit(child, true);
  if (cursor < markdown.length || segments.length === 0)
    segments.push({
      kind: "markdown",
      id: String(segments.length),
      source: markdown.slice(cursor),
    });
  // Prepend the document's first definitions after splitting, so fragment-local
  // duplicates cannot override them. Original source slices and fence offsets stay intact.
  if (segments.some((segment) => segment.kind !== "markdown")) {
    const referenceSource = [...definitions.values()]
      .map((node) => {
        const label = node.identifier.replace(/[\\[\]]/g, "\\$&");
        const url = node.url.replace(/[\\<>]/g, "\\$&");
        const title = node.title ? ` "${node.title.replace(/[\\"]/g, "\\$&")}"` : "";
        return `[${label}]: <${url}>${title}`;
      })
      .join("\n");
    if (referenceSource)
      for (const segment of segments) {
        if (segment.kind === "markdown") segment.source = `${referenceSource}\n\n${segment.source}`;
      }
  }
  return segments;
}

/**
 * Code blocks a closed streaming part renders, to number the blocks of the parts after it.
 * Closed `math` fences render as math, not code.
 */
export function countRenderedCodeBlocks(markdown: string): number {
  if (!FENCE.test(markdown) && !INDENTED_LINE.test(markdown)) return 0;
  let count = 0;
  function visit(node: RootContent): void {
    if (node.type === "code") {
      if (codeBlockLanguage(node.lang) !== "math") count += 1;
    } else if ("children" in node) {
      for (const child of node.children) visit(child);
    }
  }
  for (const child of fromMarkdown(markdown).children) visit(child);
  return count;
}
