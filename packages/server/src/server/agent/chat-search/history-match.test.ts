import { expect, test } from "vitest";
import { historyMatcher, indexText } from "./history-match.js";

test("literal matches phrases and punctuation without regex syntax", () => {
  const matcher = historyMatcher("a.b");
  expect(matcher.match(["A.B axb a.b"])).toEqual({
    count: 2,
    terms: ["A.B", "a.b"],
    snippet: "A.B axb a.b",
  });
  expect(matcher.match(["a.", "b"])).toBeNull();
  expect(historyMatcher("  ").match(["abc"])).toBeNull();
  expect(historyMatcher("🍏").match(["🍏"])).toMatchObject({ count: 1 });
});
test("words confirms all stems in any order and returns original spellings", () => {
  const matcher = historyMatcher("який максимально", "words");
  expect(matcher.match(["Максимальна ціна яка?"])).toMatchObject({
    terms: ["Максимальна", "яка"],
    count: 2,
  });
  expect(matcher.match(["Яка ціна?"])).toBeNull();
  expect(historyMatcher("пам'ять", "words").match(["пам’ять"])).toMatchObject({
    terms: ["пам’ять"],
  });
  expect(historyMatcher("який", "words").match(["якір"])).toBeNull();
  expect(indexText(["яка"])).toContain(" як");
});
test("short and numeric tokens only match whole words", () => {
  const matcher = historyMatcher("250 Bq", "words");
  for (const s of ["1250 Bq", "250 Bqs", "2500 Bq", "250 мBq"])
    expect(matcher.match([s])).toBeNull();
  expect(matcher.match(["250 bq."])).toMatchObject({ count: 2 });
  expect(historyMatcher("я", "words").match(["яка"])).toBeNull();
  expect(historyMatcher("!!!", "words").match(["abc"])).toBeNull();
});
test("snippet is bounded around the first match", () => {
  const match = historyMatcher("needle").match(["a".repeat(900) + "needle" + "b".repeat(900)]);
  expect(match?.snippet).toContain("needle");
  expect(match?.snippet.length).toBeLessThan(300);
});
