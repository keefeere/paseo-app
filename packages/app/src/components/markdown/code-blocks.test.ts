import { describe, expect, it } from "vitest";
import { codeBlockLanguage, countRenderedCodeBlocks, splitNativeBlocks } from "./code-blocks";

const BASH = new Set(["bash"]);

describe("codeBlockLanguage", () => {
  it("reads the lowercase first word of the fence info", () => {
    expect(codeBlockLanguage("Bash title=run.sh")).toBe("bash");
    expect(codeBlockLanguage("  ")).toBeNull();
    expect(codeBlockLanguage(undefined)).toBeNull();
  });
});

describe("splitNativeBlocks", () => {
  it("leaves Markdown whole when no block needs its own view", () => {
    const source = "Text\n\n```bash\nls\n```";
    expect(splitNativeBlocks(source)).toEqual([{ kind: "markdown", id: "0", source }]);
    expect(splitNativeBlocks("Plain text", BASH)).toEqual([
      { kind: "markdown", id: "0", source: "Plain text" },
    ]);
  });

  it("cuts top-level fences in accessory languages, numbered among every code block", () => {
    const source = [
      "Intro",
      "",
      "```ts",
      "const a = 1;",
      "```",
      "",
      "    indented code",
      "",
      "```Bash run",
      "ls -la",
      "```",
      "",
      "Outro",
    ].join("\n");
    expect(splitNativeBlocks(source, BASH)).toEqual([
      {
        kind: "markdown",
        id: "0",
        source: "Intro\n\n```ts\nconst a = 1;\n```\n\n    indented code\n\n",
      },
      {
        kind: "code",
        id: "1",
        source: "```Bash run\nls -la\n```",
        index: 2,
        code: "ls -la",
        language: "bash",
      },
      { kind: "markdown", id: "2", source: "\n\nOutro" },
    ]);
  });

  it("keeps fences nested in lists and quotes in the text but still counts them", () => {
    const source =
      "- item\n\n  ```bash\n  nested\n  ```\n\n> ```bash\n> quoted\n> ```\n\n```bash\nlast\n```";
    const segments = splitNativeBlocks(source, BASH);
    expect(segments.map((segment) => segment.kind)).toEqual(["markdown", "code"]);
    expect(segments[1]).toMatchObject({ index: 2, code: "last" });
  });

  it("splits Mermaid diagrams and accessory fences in one pass", () => {
    const source = "```mermaid\ngraph TD\nA-->B\n```\n\n```bash\nls\n```";
    expect(splitNativeBlocks(source, BASH)).toEqual([
      { kind: "mermaid", id: "0", source: "graph TD\nA-->B" },
      { kind: "markdown", id: "1", source: "\n\n" },
      { kind: "code", id: "2", source: "```bash\nls\n```", index: 1, code: "ls", language: "bash" },
    ]);
  });

  it("carries reference definitions across an accessory fence", () => {
    const segments = splitNativeBlocks(
      "[Before][file]\n\n```bash\nls\n```\n\n[After][file]\n\n[file]: src/file.ts",
      BASH,
    );
    for (const segment of segments.filter((candidate) => candidate.kind === "markdown"))
      expect(segment.source).toContain("[file]: <src/file.ts>");
  });
});

describe("countRenderedCodeBlocks", () => {
  it("counts fenced and indented code but not math fences", () => {
    expect(countRenderedCodeBlocks("No code here.")).toBe(0);
    expect(
      countRenderedCodeBlocks(
        "```ts\na\n```\n\n```math\nx^2\n```\n\n    indented\n\n- item\n\n  ```bash\n  b\n  ```",
      ),
    ).toBe(3);
  });
});
