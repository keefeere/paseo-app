import path from "node:path";
import type { UploadedImage } from "@getpaseo/protocol/agent-types";

import { resolvePaseoHome } from "../paseo-home.js";

/** Under `$PASEO_HOME`: images Paseo writes to disk for a provider, named by content hash. */
export const MATERIALIZED_IMAGE_DIR_NAME = "paseo-attachments";

const MATERIALIZED_IMAGE_FILE = /^([0-9a-f]{64})\.(png|jpg|webp|gif|bmp|tiff)$/;
const MIME_TYPE_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  tiff: "image/tiff",
};

/**
 * The prompt text a provider receives for an image its model cannot take inline. Pi and OMP
 * write it (`renderTextOnlyImageHint`), and the provider's transcript keeps it as the prompt.
 */
export function formatMaterializedImageHint(filePath: string): string {
  return `[Image available at: ${filePath}]`;
}

const IMAGE_HINT_MARKER = "[Image available at: ";
const IMAGE_HINT = /\n{0,2}\[Image available at: ([^\]\n]{1,1024})\]\n{0,2}/g;
/** A prompt rarely carries more; past this the remaining hints stay as text. */
const MAX_RECOVERED_IMAGES = 16;

/**
 * Names a file Paseo materialized under `paseo-attachments` as a user image the app can show.
 * Any other path, or a name that is not a content hash with an image extension, is not one.
 */
export function materializedImageAsUploadedImage(
  filePath: string,
  paseoHome: string = resolvePaseoHome(),
): UploadedImage | null {
  if (!path.isAbsolute(filePath)) return null;
  const resolved = path.resolve(filePath);
  if (path.dirname(resolved) !== path.resolve(paseoHome, MATERIALIZED_IMAGE_DIR_NAME)) {
    return null;
  }
  const fileName = path.basename(resolved);
  const match = MATERIALIZED_IMAGE_FILE.exec(fileName);
  if (!match) return null;
  return {
    id: match[1],
    fileName,
    mimeType: MIME_TYPE_BY_EXTENSION[match[2]],
    // Unknown without reading the file; the app treats a non-positive size as unknown.
    size: 0,
    path: resolved,
  };
}

interface UserMessageItem {
  type: "user_message";
  text: string;
  images?: UploadedImage[];
}

/**
 * A user prompt sent to a text-only model is stored as the provider saw it: each image became an
 * `[Image available at: <path>]` line. For the user those lines are their images, so the row a
 * client receives shows the images and drops the lines. Stored history keeps the provider text,
 * which provider-history checks compare against. Only paths under `paseo-attachments` are read
 * back; any other hint stays text.
 */
export function recoverMaterializedImageHints<T extends UserMessageItem>(
  item: T,
  paseoHome: string = resolvePaseoHome(),
): T {
  if (!item.text.includes(IMAGE_HINT_MARKER)) return item;
  const images = [...(item.images ?? [])];
  const known = new Set(images.map((image) => image.path));
  let recovered = 0;
  const text = item.text.replace(IMAGE_HINT, (hint: string, hintPath: string) => {
    if (recovered >= MAX_RECOVERED_IMAGES) return hint;
    const image = materializedImageAsUploadedImage(hintPath, paseoHome);
    if (!image) return hint;
    recovered += 1;
    if (!known.has(image.path)) {
      known.add(image.path);
      images.push(image);
    }
    return "\n\n";
  });
  if (recovered === 0) return item;
  return { ...item, text: text.trim(), images };
}

/** `recoverMaterializedImageHints` for any timeline item; other items pass through. */
export function recoverTimelineItemImages<T extends { type: string }>(item: T): T {
  if (item.type !== "user_message") return item;
  const userMessage = item as unknown as UserMessageItem;
  if (typeof userMessage.text !== "string") return item;
  const recovered = recoverMaterializedImageHints(userMessage);
  return recovered === userMessage ? item : (recovered as unknown as T);
}
