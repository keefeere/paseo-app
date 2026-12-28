import { expect, it } from "vitest";
import { termRanges } from "./term-ranges";

it("marks every occurrence of every matched spelling, merging overlaps", () => {
  expect(termRanges("Максимальна ціна яка? яка", ["Максимальна", "яка"])).toEqual([
    { start: 0, length: 11 },
    { start: 17, length: 3 },
    { start: 22, length: 3 },
  ]);
  expect(termRanges("abcd", ["abc", "bcd"])).toEqual([{ start: 0, length: 4 }]);
  expect(termRanges("nothing here", ["", "absent"])).toEqual([]);
});
