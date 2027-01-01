import { MESSAGE_IMAGE_MAX_BYTES } from '../domain/message.ts';
const SUPPORTED_IMAGE_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif'
]);
const MAX_AVATAR_BYTES = 3 * 1024 * 1024;
const MAX_AVATAR_PIXELS = 40_000_000;
const MAX_OUTPUT_SIZE = 1024;

const MAX_CHAT_IMAGE_DIMENSION = 2560;
const CHAT_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

async function isAnimatedWebP(file: Blob): Promise<boolean> {
  if (file.type !== 'image/webp' || typeof file.arrayBuffer !== 'function') return false;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 16) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, false) !== 0x52494646 || view.getUint32(8, false) !== 0x57454250) return false;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunk = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    if (chunk === 'ANIM' || chunk === 'ANMF') return true;
    const size = view.getUint32(offset + 4, true);
    offset += 8 + size + (size & 1);
  }
  return false;
}

/**
 * Re-encodes ordinary chat photos through a fresh canvas so EXIF/IPTC/XMP
 * metadata (including GPS coordinates and camera identifiers) is not uploaded.
 * GIF is passed through unchanged because canvas would discard animation;
 * animated WebP is rejected rather than silently flattened.
 */
export async function prepareChatImage(
  file: Blob,
  {
    documentRef = globalThis.document,
    createImageBitmapRef = globalThis.createImageBitmap,
    maxPixels = MAX_AVATAR_PIXELS,
    maxDimension = MAX_CHAT_IMAGE_DIMENSION
  }: PrepareAvatarImageOptions & { readonly maxDimension?: number } = {}
): Promise<Blob> {
  if (!file || !CHAT_IMAGE_TYPES.has(String(file.type || '').toLowerCase())) {
    throw new Error('Поддерживаются только JPG, PNG, WebP и GIF.');
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MESSAGE_IMAGE_MAX_BYTES) {
    throw new Error('Размер изображения не соответствует лимиту RIM.');
  }
  if (file.type === 'image/gif') return file;
  if (await isAnimatedWebP(file)) {
    throw new Error('Анимированный WebP нельзя безопасно перекодировать без потери кадров. Отправьте его как файл.');
  }
  if (typeof createImageBitmapRef !== 'function' || typeof documentRef?.createElement !== 'function') {
    throw new Error('Браузер не поддерживает безопасную обработку фото. Изображение не загружено.');
  }
  if (!Number.isInteger(maxDimension) || maxDimension < 1 || maxDimension > 8192) {
    throw new Error('Недопустимый максимальный размер изображения.');
  }
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmapRef(file);
    const width = Number(bitmap.width) || 0;
    const height = Number(bitmap.height) || 0;
    if (!width || !height || width * height > maxPixels) {
      throw new Error('Размер изображения слишком велик для безопасной обработки.');
    }
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const outputWidth = Math.max(1, Math.round(width * scale));
    const outputHeight = Math.max(1, Math.round(height * scale));
    const canvas = documentRef.createElement('canvas');
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Браузер не поддерживает обработку изображений.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, outputWidth, outputHeight);
    const encoded = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, file.type, 0.92));
    if (!encoded || encoded.type !== file.type) {
      throw new Error('Не удалось перекодировать фото без потери формата. Изображение не загружено.');
    }
    return encoded;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Не удалось безопасно обработать фото.');
  } finally {
    try { bitmap?.close?.(); } catch { /* release is best effort */ }
  }
}


export interface PrepareAvatarImageOptions {
  readonly documentRef?: Pick<Document, 'createElement'>;
  readonly createImageBitmapRef?: typeof globalThis.createImageBitmap;
  readonly maxBytes?: number;
  readonly maxPixels?: number;
  readonly outputSize?: number;
}

/** Validate and center-crop a profile image into a predictable 512px WebP avatar. */
export async function prepareAvatarImage(
  file: Blob | null | undefined,
  {
    documentRef = globalThis.document,
    createImageBitmapRef = globalThis.createImageBitmap,
    maxBytes = MAX_AVATAR_BYTES,
    maxPixels = MAX_AVATAR_PIXELS,
    outputSize = 512
  }: PrepareAvatarImageOptions = {}
): Promise<File | Blob | null> {
  if (!file) return null;
  if (!SUPPORTED_IMAGE_TYPES.has(String(file.type || '').toLowerCase())) {
    throw new Error('Поддерживаются только JPG, PNG, WebP и GIF.');
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > maxBytes) {
    throw new Error('Аватар должен быть размером от 1 байта до 3 МБ.');
  }
  if (!Number.isInteger(outputSize) || outputSize < 1 || outputSize > MAX_OUTPUT_SIZE) {
    throw new Error('Недопустимый размер выходного изображения.');
  }
  if (!Number.isFinite(maxPixels) || maxPixels < 1) {
    throw new Error('Недопустимый лимит размера изображения.');
  }
  if (typeof createImageBitmapRef !== 'function' || typeof documentRef?.createElement !== 'function') {
    return file;
  }

  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmapRef(file);
    const width = Number(bitmap.width) || 0;
    const height = Number(bitmap.height) || 0;
    if (!width || !height) throw new Error('Не удалось прочитать изображение.');
    if (width * height > maxPixels) {
      throw new Error('Изображение слишком большое для обработки аватара.');
    }
    const side = Math.min(width, height);
    const canvas = documentRef.createElement('canvas');
    canvas.width = outputSize;
    canvas.height = outputSize;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Браузер не поддерживает обработку изображений.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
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
    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(resolve, 'image/webp', 0.9)
    );
    if (!blob) throw new Error('Не удалось подготовить аватар.');
    if (typeof globalThis.File === 'function') {
      return new globalThis.File([blob], 'rim-avatar.webp', {
        type: 'image/webp',
        lastModified: Date.now()
      });
    }
    return blob;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Не удалось обработать аватар.');
  } finally {
    try { bitmap?.close?.(); } catch { /* release is best effort */ }
  }
}
