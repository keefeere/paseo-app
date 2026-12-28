import { expect, it } from "vitest";
import { getAutoDismissDelayMs } from "./download-toast-policy";

it("keeps failures and saved files until dismissed and closes a plain completion", () => {
  expect(getAutoDismissDelayMs({ status: "error" })).toBeNull();
  expect(getAutoDismissDelayMs({ status: "downloading" })).toBeNull();
  expect(getAutoDismissDelayMs({ status: "complete", savedPath: "/tmp/a.txt" })).toBeNull();
  expect(getAutoDismissDelayMs({ status: "complete" })).toBe(3000);
});
