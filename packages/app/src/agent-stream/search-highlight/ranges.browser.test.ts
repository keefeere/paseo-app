import { afterEach, expect, it } from "vitest";
import { buildSearchSnippet, resolveMessageSearchHighlight } from "./provenance";
import { findMessageHighlightRanges } from "./ranges.web";

afterEach(() => {
  document.body.replaceChildren();
});

function rowWithBlocks(blocksHtml: string, messageId = "message-1") {
  const root = document.createElement("div");
  const row = document.createElement("div");
  row.dataset.messageId = messageId;
  row.innerHTML = `<div data-message-text="true">${blocksHtml}</div>`;
  root.append(row);
  document.body.append(root);
  return root;
}

it("highlights only the server-matched duplicate block (blockIndex provenance)", () => {
  const markdown = "Repeated paragraph with needle.\n\nRepeated paragraph with needle.";
  const ranges = [{ start: 24, length: 6 }];
  const resolved = resolveMessageSearchHighlight({
    text: markdown,
    role: "assistant",
    blockIndex: 1,
    snippet: buildSearchSnippet("Repeated paragraph with needle.", ranges),
    ranges,
  });

  const root = rowWithBlocks(
    "<p id='b0'>Repeated paragraph with needle.</p><p id='b1'>Repeated paragraph with needle.</p>",
  );
  const domRanges = findMessageHighlightRanges(root, "message-1", resolved);
  expect(domRanges.map((r) => r.toString())).toEqual(["needle"]);
  expect(domRanges[0]?.startContainer.parentElement?.id).toBe("b1");
});

it("maps authoritative ranges across inline formatting, HTML entities, code spans, and Unicode", () => {
  const markdown = "İ😀 **картинка** &amp; `render_fn` [прекрасна](https://example.com)";
  const blockText = "İ😀 картинка & render_fn прекрасна";
  const r1 = { start: blockText.indexOf("картинка"), length: "картинка".length };
  const r2 = { start: blockText.indexOf("render_fn"), length: "render_fn".length };
  const resolved = resolveMessageSearchHighlight({
    text: markdown,
    role: "assistant",
    blockIndex: 0,
    snippet: buildSearchSnippet(blockText, [r1, r2]),
    ranges: [r1, r2],
  });

  const root = rowWithBlocks(
    '<p>İ😀 <strong>картинка</strong> &amp; <code>render_fn</code> <a href="https://example.com">прекрасна</a></p>',
  );
  const domRanges = findMessageHighlightRanges(root, "message-1", resolved);
  expect(domRanges.map((r) => r.toString())).toEqual(["картинка", "render_fn"]);
});

it("maps ranges accurately across <br> hard softbreaks inside a paragraph", () => {
  const markdown = "first line\nsecond line target";
  const blockText = "first line\nsecond line target";
  const ranges = [{ start: blockText.indexOf("target"), length: 6 }];
  const resolved = resolveMessageSearchHighlight({
    text: markdown,
    role: "assistant",
    blockIndex: 0,
    snippet: buildSearchSnippet(blockText, ranges),
    ranges,
  });

  const root = rowWithBlocks("<p>first line<br>second line target</p>");
  const domRanges = findMessageHighlightRanges(root, "message-1", resolved);
  expect(domRanges.map((r) => r.toString())).toEqual(["target"]);
});

it("maps exact-mode multiple occurrences inside a fenced code block with stripped trailing newline", () => {
  const markdown = "Intro\n\n```ts\nconst a = 250;\nconst b = 250;\n```";
  const blockText = "const a = 250;\nconst b = 250;\n";
  const ranges = [
    { start: 10, length: 3 },
    { start: 25, length: 3 },
  ];
  const resolved = resolveMessageSearchHighlight({
    text: markdown,
    role: "assistant",
    blockIndex: 1,
    snippet: buildSearchSnippet(blockText, ranges),
    ranges,
  });

  const root = rowWithBlocks(
    '<p>Intro</p><div data-paseo-markdown-tag="pre"><span>const a = 250;\nconst b = 250;</span><button>Copy</button></div>',
  );
  const domRanges = findMessageHighlightRanges(root, "message-1", resolved);
  expect(domRanges.map((r) => r.toString())).toEqual(["250", "250"]);
});

it("ignores controls and hidden spans when aligning block text", () => {
  const markdown = "Visible text only";
  const ranges = [{ start: 8, length: 4 }];
  const resolved = resolveMessageSearchHighlight({
    text: markdown,
    role: "assistant",
    blockIndex: 0,
    snippet: buildSearchSnippet(markdown, ranges),
    ranges,
  });

  const root = rowWithBlocks(
    '<p>Visible text only<button>Copy</button><span data-paseo-markdown-ignore="true">ignored</span></p>',
  );
  const domRanges = findMessageHighlightRanges(root, "message-1", resolved);
  expect(domRanges.map((r) => r.toString())).toEqual(["text"]);
});

it("fails closed when provenance is null, message is missing, or DOM text diverges", () => {
  const markdown = "Expected text";
  const ranges = [{ start: 0, length: 8 }];
  const resolved = resolveMessageSearchHighlight({
    text: markdown,
    role: "assistant",
    blockIndex: 0,
    snippet: buildSearchSnippet(markdown, ranges),
    ranges,
  });

  const matchingRoot = rowWithBlocks("<p>Expected text</p>");
  expect(findMessageHighlightRanges(matchingRoot, "message-1", null)).toEqual([]);
  expect(findMessageHighlightRanges(matchingRoot, "message-2", resolved)).toEqual([]);

  const divergedRoot = rowWithBlocks("<p>Completely different rendered text</p>");
  expect(findMessageHighlightRanges(divergedRoot, "message-1", resolved)).toEqual([]);
});
