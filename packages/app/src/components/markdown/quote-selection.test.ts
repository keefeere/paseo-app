import { expect, it } from "vitest";
import { appendMarkdownQuote } from "./quote-selection";

it("quotes every line of the selection and keeps blank lines inside the quote", () => {
  expect(appendMarkdownQuote("", "first\r\n\r\nsecond")).toBe("> first\n>\n> second\n\n");
});

it("separates the quote from text already in the draft by one blank line", () => {
  expect(appendMarkdownQuote("Look at", "this")).toBe("Look at\n\n> this\n\n");
  expect(appendMarkdownQuote("Look at\n", "this")).toBe("Look at\n\n> this\n\n");
  expect(appendMarkdownQuote("Look at\n\n", "this")).toBe("Look at\n\n> this\n\n");
});

it("adds nothing for an empty selection", () => {
  expect(appendMarkdownQuote("draft", "  \n ")).toBeNull();
});
