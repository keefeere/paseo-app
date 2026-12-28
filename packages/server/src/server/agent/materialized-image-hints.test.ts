import path from "node:path";
import { describe, expect, test } from "vitest";

import {
  formatMaterializedImageHint,
  materializedImageAsUploadedImage,
  recoverMaterializedImageHints,
  recoverTimelineItemImages,
} from "./materialized-image-hints.js";

const HOME = path.resolve("/srv/paseo-home");
const HASH = "8e67bf1da4296de2af903527519897ba8ec9a5f3dbe923e6f0a121b2e7236af3";
const IMAGE_PATH = path.join(HOME, "paseo-attachments", `${HASH}.png`);
const IMAGE = {
  id: HASH,
  fileName: `${HASH}.png`,
  mimeType: "image/png",
  size: 0,
  path: IMAGE_PATH,
};

describe("materializedImageAsUploadedImage", () => {
  test("names a content-hash image under paseo-attachments", () => {
    expect(materializedImageAsUploadedImage(IMAGE_PATH, HOME)).toEqual(IMAGE);
    expect(
      materializedImageAsUploadedImage(path.join(HOME, "paseo-attachments", `${HASH}.jpg`), HOME),
    ).toMatchObject({ mimeType: "image/jpeg" });
  });

  test("refuses any other path", () => {
    for (const candidate of [
      path.join(HOME, "uploads", `${HASH}.png`),
      path.join(HOME, "paseo-attachments", "nested", `${HASH}.png`),
      path.join(HOME, "paseo-attachments", "..", "daemon-keypair.json"),
      path.join(HOME, "paseo-attachments", `${HASH}.txt`),
      path.join(HOME, "paseo-attachments", "photo.png"),
      `paseo-attachments/${HASH}.png`,
    ]) {
      expect(materializedImageAsUploadedImage(candidate, HOME), candidate).toBeNull();
    }
  });
});

describe("recoverMaterializedImageHints", () => {
  test("turns a provider's image hint back into the user's image", () => {
    const item = {
      type: "user_message" as const,
      text: `1358 supports 26.71\n\n${formatMaterializedImageHint(IMAGE_PATH)}`,
      messageId: "eec63c9b",
    };
    expect(recoverMaterializedImageHints(item, HOME)).toEqual({
      type: "user_message",
      text: "1358 supports 26.71",
      messageId: "eec63c9b",
      images: [IMAGE],
    });
  });

  test("keeps the text around a hint in the middle and an image-only prompt empty", () => {
    const hint = formatMaterializedImageHint(IMAGE_PATH);
    expect(
      recoverMaterializedImageHints({ type: "user_message", text: `a\n\n${hint}\n\nb` }, HOME).text,
    ).toBe("a\n\nb");
    expect(recoverMaterializedImageHints({ type: "user_message", text: hint }, HOME)).toMatchObject(
      { text: "", images: [IMAGE] },
    );
  });

  test("leaves hints outside paseo-attachments as text and returns the same item", () => {
    const item = {
      type: "user_message" as const,
      text: formatMaterializedImageHint("/home/user/secret.png"),
    };
    expect(recoverMaterializedImageHints(item, HOME)).toBe(item);
    const plain = { type: "user_message" as const, text: "no images" };
    expect(recoverMaterializedImageHints(plain, HOME)).toBe(plain);
  });

  test("keeps images already on the row and does not repeat one", () => {
    const hint = formatMaterializedImageHint(IMAGE_PATH);
    const recovered = recoverMaterializedImageHints(
      { type: "user_message", text: `${hint}\n\n${hint}`, images: [IMAGE] },
      HOME,
    );
    expect(recovered.images).toEqual([IMAGE]);
  });

  test("recovers at most 16 images from one prompt", () => {
    const hints = Array.from({ length: 20 }, (_, index) =>
      formatMaterializedImageHint(
        path.join(HOME, "paseo-attachments", `${index.toString(16).padStart(64, "0")}.png`),
      ),
    ).join("\n\n");
    const recovered = recoverMaterializedImageHints({ type: "user_message", text: hints }, HOME);
    expect(recovered.images).toHaveLength(16);
    expect(recovered.text.match(/\[Image available at: /g)).toHaveLength(4);
  });
});

describe("recoverTimelineItemImages", () => {
  test("passes every item other than a user message through", () => {
    const item = { type: "assistant_message", text: formatMaterializedImageHint(IMAGE_PATH) };
    expect(recoverTimelineItemImages(item)).toBe(item);
  });
});
