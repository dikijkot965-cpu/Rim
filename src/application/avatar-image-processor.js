import { MESSAGE_IMAGE_MAX_BYTES } from "../domain/message.js";
const SUPPORTED_IMAGE_TYPES = /* @__PURE__ */ new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif"
]);
const MAX_AVATAR_BYTES = 3 * 1024 * 1024;
const MAX_AVATAR_PIXELS = 4e7;
const MAX_OUTPUT_SIZE = 1024;
const MAX_CHAT_IMAGE_DIMENSION = 2560;
const CHAT_IMAGE_TYPES = /* @__PURE__ */ new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
async function isAnimatedWebP(file) {
  if (file.type !== "image/webp" || typeof file.arrayBuffer !== "function") return false;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 16) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, false) !== 1380533830 || view.getUint32(8, false) !== 1464156752) return false;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunk = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    if (chunk === "ANIM" || chunk === "ANMF") return true;
    const size = view.getUint32(offset + 4, true);
    offset += 8 + size + (size & 1);
  }
  return false;
}
async function prepareChatImage(file, {
  documentRef = globalThis.document,
  createImageBitmapRef = globalThis.createImageBitmap,
  maxPixels = MAX_AVATAR_PIXELS,
  maxDimension = MAX_CHAT_IMAGE_DIMENSION
} = {}) {
  if (!file || !CHAT_IMAGE_TYPES.has(String(file.type || "").toLowerCase())) {
    throw new Error("\u041F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u044E\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E JPG, PNG, WebP \u0438 GIF.");
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MESSAGE_IMAGE_MAX_BYTES) {
    throw new Error("\u0420\u0430\u0437\u043C\u0435\u0440 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u044F \u043D\u0435 \u0441\u043E\u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u043B\u0438\u043C\u0438\u0442\u0443 RIM.");
  }
  if (file.type === "image/gif") return file;
  if (await isAnimatedWebP(file)) {
    throw new Error("\u0410\u043D\u0438\u043C\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 WebP \u043D\u0435\u043B\u044C\u0437\u044F \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E \u043F\u0435\u0440\u0435\u043A\u043E\u0434\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0431\u0435\u0437 \u043F\u043E\u0442\u0435\u0440\u0438 \u043A\u0430\u0434\u0440\u043E\u0432. \u041E\u0442\u043F\u0440\u0430\u0432\u044C\u0442\u0435 \u0435\u0433\u043E \u043A\u0430\u043A \u0444\u0430\u0439\u043B.");
  }
  if (typeof createImageBitmapRef !== "function" || typeof documentRef?.createElement !== "function") {
    throw new Error("\u0411\u0440\u0430\u0443\u0437\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u0443\u044E \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0443 \u0444\u043E\u0442\u043E. \u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D\u043E.");
  }
  if (!Number.isInteger(maxDimension) || maxDimension < 1 || maxDimension > 8192) {
    throw new Error("\u041D\u0435\u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B\u0439 \u043C\u0430\u043A\u0441\u0438\u043C\u0430\u043B\u044C\u043D\u044B\u0439 \u0440\u0430\u0437\u043C\u0435\u0440 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u044F.");
  }
  let bitmap;
  try {
    bitmap = await createImageBitmapRef(file);
    const width = Number(bitmap.width) || 0;
    const height = Number(bitmap.height) || 0;
    if (!width || !height || width * height > maxPixels) {
      throw new Error("\u0420\u0430\u0437\u043C\u0435\u0440 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u044F \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0432\u0435\u043B\u0438\u043A \u0434\u043B\u044F \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0439 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0438.");
    }
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const outputWidth = Math.max(1, Math.round(width * scale));
    const outputHeight = Math.max(1, Math.round(height * scale));
    const canvas = documentRef.createElement("canvas");
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("\u0411\u0440\u0430\u0443\u0437\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0443 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0439.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, outputWidth, outputHeight);
    const encoded = await new Promise((resolve) => canvas.toBlob(resolve, file.type, 0.92));
    if (!encoded || encoded.type !== file.type) {
      throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0435\u0440\u0435\u043A\u043E\u0434\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0444\u043E\u0442\u043E \u0431\u0435\u0437 \u043F\u043E\u0442\u0435\u0440\u0438 \u0444\u043E\u0440\u043C\u0430\u0442\u0430. \u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D\u043E.");
    }
    return encoded;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C \u0444\u043E\u0442\u043E.");
  } finally {
    try {
      bitmap?.close?.();
    } catch {
    }
  }
}
async function prepareAvatarImage(file, {
  documentRef = globalThis.document,
  createImageBitmapRef = globalThis.createImageBitmap,
  maxBytes = MAX_AVATAR_BYTES,
  maxPixels = MAX_AVATAR_PIXELS,
  outputSize = 512
} = {}) {
  if (!file) return null;
  if (!SUPPORTED_IMAGE_TYPES.has(String(file.type || "").toLowerCase())) {
    throw new Error("\u041F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u044E\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E JPG, PNG, WebP \u0438 GIF.");
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > maxBytes) {
    throw new Error("\u0410\u0432\u0430\u0442\u0430\u0440 \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u0440\u0430\u0437\u043C\u0435\u0440\u043E\u043C \u043E\u0442 1 \u0431\u0430\u0439\u0442\u0430 \u0434\u043E 3 \u041C\u0411.");
  }
  if (!Number.isInteger(outputSize) || outputSize < 1 || outputSize > MAX_OUTPUT_SIZE) {
    throw new Error("\u041D\u0435\u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B\u0439 \u0440\u0430\u0437\u043C\u0435\u0440 \u0432\u044B\u0445\u043E\u0434\u043D\u043E\u0433\u043E \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u044F.");
  }
  if (!Number.isFinite(maxPixels) || maxPixels < 1) {
    throw new Error("\u041D\u0435\u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B\u0439 \u043B\u0438\u043C\u0438\u0442 \u0440\u0430\u0437\u043C\u0435\u0440\u0430 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u044F.");
  }
  if (typeof createImageBitmapRef !== "function" || typeof documentRef?.createElement !== "function") {
    return file;
  }
  let bitmap;
  try {
    bitmap = await createImageBitmapRef(file);
    const width = Number(bitmap.width) || 0;
    const height = Number(bitmap.height) || 0;
    if (!width || !height) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u0442\u044C \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435.");
    if (width * height > maxPixels) {
      throw new Error("\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0431\u043E\u043B\u044C\u0448\u043E\u0435 \u0434\u043B\u044F \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0438 \u0430\u0432\u0430\u0442\u0430\u0440\u0430.");
    }
    const side = Math.min(width, height);
    const canvas = documentRef.createElement("canvas");
    canvas.width = outputSize;
    canvas.height = outputSize;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("\u0411\u0440\u0430\u0443\u0437\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0443 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0439.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      (width - side) / 2,
      (height - side) / 2,
      side,
      side,
      0,
      0,
      outputSize,
      outputSize
    );
    const blob = await new Promise(
      (resolve) => canvas.toBlob(resolve, "image/webp", 0.9)
    );
    if (!blob) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u0438\u0442\u044C \u0430\u0432\u0430\u0442\u0430\u0440.");
    if (typeof globalThis.File === "function") {
      return new globalThis.File([blob], "rim-avatar.webp", {
        type: "image/webp",
        lastModified: Date.now()
      });
    }
    return blob;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C \u0430\u0432\u0430\u0442\u0430\u0440.");
  } finally {
    try {
      bitmap?.close?.();
    } catch {
    }
  }
}
export {
  prepareAvatarImage,
  prepareChatImage
};
