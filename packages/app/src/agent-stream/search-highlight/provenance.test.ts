import { describe, expect, it } from "vitest";
import {
  alignBlockRanges,
  buildSearchSnippet,
  extractSearchableBlocks,
  resolveMessageSearchHighlight,
  resolveNativeSegmentHighlight,
  selectRenderedBlockMatch,
  splitTextByHighlightRanges,
} from "./provenance";

describe("search-highlight provenance & alignment", () => {
  it("extracts searchable blocks matching server semantics for markdown, entities, code, and softbreaks", () => {
    const markdown = [
      "First **bold** &amp; `code` [link](https://example.com) line 1\nline 2",
      "",
      "```ts",
      "const count = 42;",
      "```",
      "",
      "> Quoted paragraph",
    ].join("\n");

    expect(extractSearchableBlocks(markdown, "assistant")).toEqual([
      "First bold & code link line 1\nline 2",
      "const count = 42;\n",
      "Quoted paragraph",
    ]);
    expect(extractSearchableBlocks("user\r\ntext", "user")).toEqual(["user\ntext"]);
  });

  it("resolves repeat/duplicate blocks unambiguously using server blockIndex", () => {
    const markdown = ["Same block with foo.", "", "Same block with foo."].join("\n");
    const block = "Same block with foo.";
    const ranges = [{ start: 16, length: 3 }];
    const snippet = buildSearchSnippet(block, ranges);

    const first = resolveMessageSearchHighlight({
      text: markdown,
      role: "assistant",
      blockIndex: 0,
      snippet,
      ranges,
    });
    expect(first).toEqual({
      blockIndex: 0,
      blockText: block,
      occurrenceIndex: 0,
      expectedMatchCount: 2,
      ranges,
    });

    const second = resolveMessageSearchHighlight({
      text: markdown,
      role: "assistant",
      blockIndex: 1,
      snippet,
      ranges,
    });
    expect(second).toEqual({
      blockIndex: 1,
      blockText: block,
      occurrenceIndex: 1,
      expectedMatchCount: 2,
      ranges,
    });
  });

  it("fails closed when blockIndex is missing (old daemon) or snippet/ranges do not match", () => {
    const markdown = "Hello world";
    const ranges = [{ start: 6, length: 5 }];
    const snippet = buildSearchSnippet(markdown, ranges);

    expect(
      resolveMessageSearchHighlight({
        text: markdown,
        role: "assistant",
        blockIndex: undefined,
        snippet,
        ranges,
      }),
    ).toBeNull();

    expect(
      resolveMessageSearchHighlight({
        text: markdown,
        role: "assistant",
        blockIndex: 0,
        snippet: "different snippet",
        ranges,
      }),
    ).toBeNull();

    expect(
      resolveMessageSearchHighlight({
        text: markdown,
        role: "assistant",
        blockIndex: 0,
        snippet,
        ranges: [{ start: 0, length: 99 }],
      }),
    ).toBeNull();
  });

  it("recovers a unique verified block when a tool call splits an assistant turn, but fails closed on duplicate ambiguity", () => {
    const uniqueSuffix = "Only one block with рендерінг here.";
    const ranges = [{ start: 20, length: 9 }];
    const snippet = buildSearchSnippet(uniqueSuffix, ranges);

    expect(
      resolveMessageSearchHighlight({
        text: uniqueSuffix,
        role: "assistant",
        blockIndex: 4,
        snippet,
        ranges,
      }),
    ).toMatchObject({
      blockIndex: 0,
      blockText: uniqueSuffix,
      occurrenceIndex: 0,
      expectedMatchCount: 1,
    });

    const duplicatedSuffix = `${uniqueSuffix}\n\n${uniqueSuffix}`;
    expect(
      resolveMessageSearchHighlight({
        text: duplicatedSuffix,
        role: "assistant",
        blockIndex: 4,
        snippet,
        ranges,
      }),
    ).toBeNull();
  });

  it("aligns ranges across whitespace variations, stripped code trailing newlines, Unicode, and native attachment placeholders", () => {
    // Code block trailing newline stripped by renderer
    expect(
      alignBlockRanges("const value = 1;\n", "const value = 1;", [{ start: 6, length: 5 }]),
    ).toEqual([{ start: 6, length: 5 }]);

    // Softbreak / multiple spaces normalized
    expect(alignBlockRanges("alpha  \nbeta", "alpha beta", [{ start: 8, length: 4 }])).toEqual([
      { start: 6, length: 4 },
    ]);

    // Native inline image placeholder U+FFFC in rendered text
    expect(alignBlockRanges("see foo bar", "see \uFFFCfoo bar", [{ start: 4, length: 3 }])).toEqual(
      [{ start: 5, length: 3 }],
    );

    // Unicode surrogate pairs + Cyrillic + Turkish İ
    const unicode = "İ😀 привіт рендер";
    const start = unicode.indexOf("рендер");
    expect(alignBlockRanges(unicode, unicode, [{ start, length: 6 }])).toEqual([
      { start, length: 6 },
    ]);

    // Non-whitespace mismatch fails closed
    expect(alignBlockRanges("hello world", "hello earth", [{ start: 0, length: 5 }])).toBeNull();
    expect(alignBlockRanges("hello", "hello extra", [{ start: 0, length: 5 }])).toBeNull();
  });

  it("selects the exact duplicate rendered block even when earlier non-matching blocks shift indices", () => {
    const resolved = {
      blockIndex: 2,
      blockText: "Repeat line with needle",
      occurrenceIndex: 1,
      expectedMatchCount: 2,
      ranges: [{ start: 17, length: 6 }],
    };

    // An extra rendered header shifted indices by +1
    const match = selectRenderedBlockMatch(
      ["Admonition title", "Repeat line with needle", "Other", "Repeat line with needle"],
      resolved,
    );
    expect(match).toEqual({
      renderedBlockIndex: 3,
      ranges: [{ start: 17, length: 6 }],
    });

    // Ambiguous when rendered copy count does not match source count and direct index is wrong
    expect(selectRenderedBlockMatch(["Repeat line with needle"], resolved)).toBeNull();
  });

  it("maps native multi-segment markdown around Mermaid fences and fails closed if match is inside Mermaid", () => {
    const seg0 = "Repeat paragraph with alpha.";
    const seg1 = "Repeat paragraph with alpha.\n\nOther paragraph.";
    const full = `${seg0}\n\n\`\`\`mermaid\ngraph TD\n  A-->B\n\`\`\`\n\n${seg1}`;
    const ranges = [{ start: 22, length: 5 }];
    const resolved = resolveMessageSearchHighlight({
      text: full,
      role: "assistant",
      blockIndex: 2,
      snippet: buildSearchSnippet("Repeat paragraph with alpha.", ranges),
      ranges,
    });
    expect(resolved).not.toBeNull();

    expect(resolveNativeSegmentHighlight([seg0, seg1], resolved!)).toEqual({
      segmentIndex: 1,
      blockText: "Repeat paragraph with alpha.",
      occurrenceIndex: 0,
      expectedMatchCount: 1,
      ranges,
    });

    // Match inside the Mermaid fence itself is absent from markdown segments -> fail closed
    const mermaidResolved = resolveMessageSearchHighlight({
      text: full,
      role: "assistant",
      blockIndex: 1,
      snippet: buildSearchSnippet("graph TD\n  A-->B\n", [{ start: 0, length: 5 }]),
      ranges: [{ start: 0, length: 5 }],
    });
    expect(mermaidResolved).not.toBeNull();
    expect(resolveNativeSegmentHighlight([seg0, seg1], mermaidResolved!)).toBeNull();
  });

  it("splits plain user message text into non-overlapping highlighted slices", () => {
    expect(
      splitTextByHighlightRanges("alpha beta alpha", [
        { start: 11, length: 5 },
        { start: 0, length: 5 },
      ]),
    ).toEqual([
      { key: "0:mark", text: "alpha", highlighted: true },
      { key: "5:plain", text: " beta ", highlighted: false },
      { key: "11:mark", text: "alpha", highlighted: true },
    ]);

    // Overlapping ranges merge cleanly without duplicating characters
    expect(
      splitTextByHighlightRanges("abcdef", [
        { start: 1, length: 3 },
        { start: 2, length: 3 },
      ]),
    ).toEqual([
      { key: "0:plain", text: "a", highlighted: false },
      { key: "1:mark", text: "bcde", highlighted: true },
      { key: "5:plain", text: "f", highlighted: false },
    ]);
  });
});
