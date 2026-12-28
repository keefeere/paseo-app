import path from "node:path";

// The renderer fetches a download itself (the app window must never navigate to a host URL),
// so Chromium's download manager only sees a blob and the saved path stays unknown. Saving the
// bytes here puts the file in Downloads under a name that collides with nothing, and hands the
// path back so the app can offer Open and Open folder.

export interface DesktopDownloadInput {
  fileName: string;
  bytes: Uint8Array;
}

export function parseDownloadInput(input: unknown): DesktopDownloadInput {
  if (!input || typeof input !== "object") throw new Error("A download is required.");
  const { fileName, bytes } = input as Record<string, unknown>;
  if (typeof fileName !== "string") throw new Error("A download file name is required.");
  if (!(bytes instanceof Uint8Array)) throw new Error("Download bytes are required.");
  return { fileName, bytes };
}

/** A file in `directory` named like `fileName` that does not exist yet: `name (1).ext` and on. */
export function resolveDownloadPath(
  directory: string,
  fileName: string,
  exists: (candidate: string) => boolean,
): string {
  const cleaned = fileName
    .replaceAll("\0", "_")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .trim();
  const safeName = cleaned === "" || cleaned === "." || cleaned === ".." ? "download" : cleaned;
  const ext = path.extname(safeName);
  const base = safeName.slice(0, safeName.length - ext.length);
  let candidate = path.join(directory, safeName);
  for (let suffix = 1; exists(candidate); suffix += 1) {
    candidate = path.join(directory, `${base} (${suffix})${ext}`);
  }
  return candidate;
}

export function createDownloadSaver(deps: {
  directory: () => string;
  exists: (candidate: string) => boolean;
  writeFile: (target: string, bytes: Uint8Array) => Promise<void>;
}) {
  // Two saves of the same name can overlap before either file exists on disk.
  const reserved = new Set<string>();
  return async function save(input: unknown): Promise<string> {
    const { fileName, bytes } = parseDownloadInput(input);
    const target = resolveDownloadPath(
      deps.directory(),
      fileName,
      (candidate) => reserved.has(candidate) || deps.exists(candidate),
    );
    reserved.add(target);
    try {
      await deps.writeFile(target, bytes);
    } finally {
      reserved.delete(target);
    }
    return target;
  };
}
