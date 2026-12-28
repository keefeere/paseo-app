import path from "node:path";
import { describe, expect, test } from "vitest";
import { createDownloadSaver, parseDownloadInput, resolveDownloadPath } from "./downloads.js";

const DIRECTORY = path.join(path.sep, "home", "me", "Downloads");

describe("desktop download saver", () => {
  test("saves the bytes into Downloads under a name that collides with nothing", async () => {
    const written = new Map<string, Uint8Array>();
    const save = createDownloadSaver({
      directory: () => DIRECTORY,
      exists: (candidate) => candidate === path.join(DIRECTORY, "report.pdf"),
      writeFile: async (target, bytes) => {
        written.set(target, bytes);
      },
    });
    const bytes = new Uint8Array([1, 2, 3]);

    const [first, second] = await Promise.all([
      save({ fileName: "report.pdf", bytes }),
      save({ fileName: "report.pdf", bytes }),
    ]);

    expect(first).toBe(path.join(DIRECTORY, "report (1).pdf"));
    expect(second).toBe(path.join(DIRECTORY, "report (2).pdf"));
    expect(written.get(first)).toBe(bytes);
  });

  test("never writes outside Downloads, whatever the file name", () => {
    const none = () => false;
    expect(resolveDownloadPath(DIRECTORY, "../../etc/passwd", none)).toBe(
      path.join(DIRECTORY, ".._.._etc_passwd"),
    );
    expect(resolveDownloadPath(DIRECTORY, "..", none)).toBe(path.join(DIRECTORY, "download"));
    expect(resolveDownloadPath(DIRECTORY, "  ", none)).toBe(path.join(DIRECTORY, "download"));
  });

  test("refuses a request without a name or bytes", () => {
    expect(() => parseDownloadInput(null)).toThrow("A download is required.");
    expect(() => parseDownloadInput({ fileName: 1, bytes: new Uint8Array() })).toThrow("file name");
    expect(() => parseDownloadInput({ fileName: "a", bytes: [1] })).toThrow("bytes");
  });
});
