export const MAX_ATTACHED_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHED_IMAGES = 10;
export const MAX_IMAGE_DIMENSION = 2048;
export const SUPPORTED_IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type SupportedImageMimeType = typeof SUPPORTED_IMAGE_MIME_TYPES[number];

export interface Base64ImageAttachment {
  data: string;
  mimeType: string;
}

/** Infer only the image formats accepted by the prompt API when browsers omit MIME. */
export function inferImageMimeType(type: unknown, name = ""): SupportedImageMimeType | null {
  const mime = typeof type === "string" ? type.toLowerCase().trim() : "";
  if ((SUPPORTED_IMAGE_MIME_TYPES as readonly string[]).includes(mime)) return mime as SupportedImageMimeType;
  if (mime) return null;
  const extension = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  switch (extension) {
    case "png": return "image/png";
    case "jpg":
    case "jpeg": return "image/jpeg";
    case "webp": return "image/webp";
    case "gif": return "image/gif";
    default: return null;
  }
}

export type ImageAttachmentIssue = "no-images" | "unsupported" | "too-large" | "too-many" | "read-failed" | "gif-too-large";

export function classifyImageFile(file: { type?: unknown; name?: unknown; size?: unknown }): ImageAttachmentIssue | null {
  const mime = inferImageMimeType(file.type, typeof file.name === "string" ? file.name : "");
  if (!mime) return "unsupported";
  if (typeof file.size !== "number" || file.size < 0) return "read-failed";
  if (file.size > MAX_ATTACHED_IMAGE_BYTES) return "too-large";
  return null;
}

/**
 * Merge browser clipboard representations. ClipboardItem and FileList often
 * contain the same physical item; de-duplicate only inside this one paste.
 */
export function mergeClipboardImageFiles<T extends { type?: unknown; name?: unknown; size?: unknown; lastModified?: unknown }>(
  itemFiles: readonly T[],
  files: readonly T[],
): T[] {
  const keyOf = (file: T) => `${typeof file.type === "string" ? file.type : ""}|${typeof file.name === "string" ? file.name : ""}|${typeof file.size === "number" ? file.size : ""}|${typeof file.lastModified === "number" ? file.lastModified : ""}`;
  const result = [...itemFiles];
  const itemObjects = new Set(itemFiles);
  const itemKeys = new Set(itemFiles.map(keyOf).filter((key) => key !== "|||"));
  for (const file of files) {
    if (itemObjects.has(file)) continue;
    const key = keyOf(file);
    // Only collapse a FileList entry that duplicates a ClipboardItem entry.
    // Never collapse two distinct files from the same clipboard collection.
    if (key !== "|||" && itemKeys.has(key)) continue;
    result.push(file);
  }
  return result;
}

function isBase64DataChar(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a)
    || (code >= 0x61 && code <= 0x7a)
    || (code >= 0x30 && code <= 0x39)
    || code === 0x2b
    || code === 0x2f;
}

export function getBase64DecodedByteLength(data: string): number | null {
  if (!data || data.length % 4 !== 0) return null;
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  const dataEnd = data.length - padding;
  for (let index = 0; index < dataEnd; index += 1) {
    if (!isBase64DataChar(data.charCodeAt(index))) return null;
  }
  for (let index = dataEnd; index < data.length; index += 1) {
    if (data[index] !== "=") return null;
  }
  return (data.length / 4) * 3 - padding;
}

export function isBase64ImageWithinLimits(value: unknown): value is Base64ImageAttachment {
  if (!value || typeof value !== "object") return false;
  const image = value as Partial<Base64ImageAttachment>;
  if (typeof image.data !== "string" || inferImageMimeType(image.mimeType) === null) return false;
  const bytes = getBase64DecodedByteLength(image.data);
  return bytes !== null && bytes <= MAX_ATTACHED_IMAGE_BYTES;
}

/** Return an API-safe error for prompt, steering, and follow-up image arrays. */
export function validateAgentImages(value: unknown): string | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) return "images must be an array";
  if (value.length > MAX_ATTACHED_IMAGES) return `A message can include at most ${MAX_ATTACHED_IMAGES} images`;
  for (const image of value) {
    if (!image || typeof image !== "object" || (image as { type?: unknown }).type !== "image") return "Each attachment must be an image";
    if (!isBase64ImageWithinLimits(image)) return `Each image must be valid base64 image data (PNG, JPEG, WebP, or GIF) of ${MAX_ATTACHED_IMAGE_BYTES / (1024 * 1024)}MB or smaller`;
  }
  return null;
}
