import { describe, expect, it } from "vitest";
import { appendMarkdownQuote } from "./quote-selection";

describe("appendMarkdownQuote", () => {
  it("keeps the existing draft and separates it from the quote", () => {
    for (const draft of ["My draft", "My draft\n", "My draft\n\n"]) {
      expect(appendMarkdownQuote(draft, "selected text")).toBe("My draft\n\n> selected text\n\n");
    }
  });

  it("normalizes newlines and preserves paragraph breaks", () => {
    expect(appendMarkdownQuote("", " one\r\n\r\ntwo ")).toBe("> one\n>\n> two\n\n");
  });

  it("ignores blank selections", () => {
    expect(appendMarkdownQuote("My draft", " \n ")).toBeNull();
  });
});
