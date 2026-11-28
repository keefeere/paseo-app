/** Append a plain-text selection as Markdown without replacing any draft text. */
export function appendMarkdownQuote(draft: string, selection: string): string | null {
  const text = selection.replace(/\r\n?/g, "\n").trim();
  if (!text) return null;
  const quote = text
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
  let separator = "";
  if (draft && !draft.endsWith("\n\n")) {
    separator = draft.endsWith("\n") ? "\n" : "\n\n";
  }
  return `${draft}${separator}${quote}\n\n`;
}
