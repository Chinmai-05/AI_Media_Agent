import path from "path";
import sharp, { type Metadata } from "sharp";
import { uploadFile } from "@/lib/storage";
import {
  resolvePublicMediaUrl,
  validateRemoteMediaAccessibility,
} from "./media";
import { validateInstagramImageUrl } from "./instagram";

const DOWNLOAD_TIMEOUT_MS = 25_000;
const MAX_SOURCE_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const INSTAGRAM_MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const INSTAGRAM_JPEG_QUALITY = 90;
const INSTAGRAM_JPEG_FALLBACK_QUALITY = 82;

const CONVERTIBLE_RASTER_FORMATS = new Set([
  "webp",
  "gif",
  "tiff",
  "avif",
  "heif",
  "bmp",
]);

export class InstagramMediaConversionError extends Error {
  code: string;
  retryable: boolean;

  constructor(message: string, opts?: { code?: string; retryable?: boolean }) {
    super(message);
    this.name = "InstagramMediaConversionError";
    this.code = opts?.code || "INSTAGRAM_MEDIA_ERROR";
    this.retryable = opts?.retryable ?? false;
  }
}

export interface PreparedImageBufferResult {
  buffer: Buffer;
  mimeType: "image/jpeg" | "image/png";
  ext: ".jpg" | ".png";
  converted: boolean;
  sourceFormat: string;
  width: number;
  height: number;
}

export interface PreparedInstagramMediaResult {
  deliveryUrl: string;
  originalUrl: string;
  converted: boolean;
  mimeType: string;
  sourceFormat?: string;
  width?: number;
  height?: number;
  storageKey?: string;
  storageBucket?: string;
}

/**
 * Inspects file header magic bytes to reject HTML/text masquerading as images
 * and identify common formats independently of file extensions.
 */
export function detectImageSignature(buffer: Buffer): string | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString("ascii") === "GIF87a" ||
      buffer.subarray(0, 6).toString("ascii") === "GIF89a")
  ) {
    return "gif";
  }

  const headText = buffer.subarray(0, 64).toString("utf8").trimStart().toLowerCase();
  if (headText.startsWith("<!doctype") || headText.startsWith("<html") || headText.startsWith("{")) {
    return "non-image";
  }
  if (headText.startsWith("<svg") || (headText.startsWith("<?xml") && headText.includes("<svg"))) {
    return "svg";
  }

  return null;
}

export async function prepareImageBufferForDelivery(params: {
  buffer: Buffer;
  originalFilename?: string;
  maxBytes?: number;
  targetLabel?: string;
}): Promise<PreparedImageBufferResult> {
  const {
    buffer,
    maxBytes = INSTAGRAM_MAX_IMAGE_BYTES,
    targetLabel = "Instagram",
  } = params;
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new InstagramMediaConversionError(`Image file is empty and cannot be published to ${targetLabel}.`, {
      code: "EMPTY_IMAGE",
      retryable: false,
    });
  }

  const signature = detectImageSignature(buffer);
  if (signature === "non-image") {
    throw new InstagramMediaConversionError(
      "Downloaded media was HTML or JSON rather than a valid image file.",
      { code: "INVALID_IMAGE_CONTENT", retryable: false },
    );
  }
  if (signature === "svg") {
    throw new InstagramMediaConversionError(
      `SVG vector files are not supported by ${targetLabel} publishing. Upload a JPEG, PNG, or WebP raster image.`,
      { code: "UNSUPPORTED_IMAGE_FORMAT", retryable: false },
    );
  }

  let metadata: Metadata;
  try {
    metadata = await sharp(buffer, { limitInputPixels: 100_000_000 }).metadata();
  } catch (err: any) {
    throw new InstagramMediaConversionError(
      `Image file is corrupt or unreadable and cannot be published to ${targetLabel} (${err?.message || "decode failed"}).`,
      { code: "CORRUPT_IMAGE", retryable: false },
    );
  }

  const format = (metadata.format || "").toLowerCase();
  const width = metadata.width || 0;
  const height = metadata.height || 0;

  if (!format || width <= 0 || height <= 0) {
    throw new InstagramMediaConversionError(
      "Image file has invalid dimensions or unreadable format metadata.",
      { code: "CORRUPT_IMAGE", retryable: false },
    );
  }

  if (format === "jpeg" && buffer.length <= maxBytes) {
    return {
      buffer,
      mimeType: "image/jpeg",
      ext: ".jpg",
      converted: false,
      sourceFormat: "jpeg",
      width,
      height,
    };
  }

  if (format === "png" && buffer.length <= maxBytes) {
    return {
      buffer,
      mimeType: "image/png",
      ext: ".png",
      converted: false,
      sourceFormat: "png",
      width,
      height,
    };
  }

  if (format !== "jpeg" && format !== "png" && !CONVERTIBLE_RASTER_FORMATS.has(format)) {
    throw new InstagramMediaConversionError(
      `Unsupported image format '${format}' for ${targetLabel} publishing. Use JPEG, PNG, or WebP.`,
      { code: "UNSUPPORTED_IMAGE_FORMAT", retryable: false },
    );
  }

  try {
    // Preserve aspect ratio & visual quality while flattening any alpha channel onto white for valid JPEG output
    const qualitySteps = [INSTAGRAM_JPEG_QUALITY, INSTAGRAM_JPEG_FALLBACK_QUALITY, 72];
    let convertedBuffer: Buffer | null = null;

    for (const q of qualitySteps) {
      const candidate = await sharp(buffer, { limitInputPixels: 100_000_000 })
        .rotate()
        .flatten({ background: { r: 255, g: 255, b: 255 } })
        .jpeg({ quality: q })
        .toBuffer();
      convertedBuffer = candidate;
      if (candidate.length <= maxBytes) break;
    }

    // If still oversized (e.g. ultra-high-resolution uncompressed image), step down dimensions preserving aspect ratio
    if (convertedBuffer && convertedBuffer.length > maxBytes) {
      for (const maxEdge of [2560, 2048, 1600, 1280]) {
        const candidate = await sharp(buffer, { limitInputPixels: 100_000_000 })
          .rotate()
          .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
          .flatten({ background: { r: 255, g: 255, b: 255 } })
          .jpeg({ quality: INSTAGRAM_JPEG_FALLBACK_QUALITY })
          .toBuffer();
        convertedBuffer = candidate;
        if (candidate.length <= maxBytes) break;
      }
    }

    if (!convertedBuffer || convertedBuffer.length > maxBytes) {
      throw new InstagramMediaConversionError(
        `Converted JPEG exceeds ${targetLabel}'s ${Math.round(maxBytes / (1024 * 1024))} MB image size limit.`,
        { code: "IMAGE_TOO_LARGE", retryable: false },
      );
    }

    const verifiedMeta = await sharp(convertedBuffer).metadata();
    if (verifiedMeta.format !== "jpeg" || !verifiedMeta.width || !verifiedMeta.height) {
      throw new Error("Converted output failed JPEG verification");
    }

    return {
      buffer: convertedBuffer,
      mimeType: "image/jpeg",
      ext: ".jpg",
      converted: true,
      sourceFormat: format,
      width: verifiedMeta.width,
      height: verifiedMeta.height,
    };
  } catch (err: any) {
    if (err instanceof InstagramMediaConversionError) throw err;
    throw new InstagramMediaConversionError(
      `Failed to convert ${format.toUpperCase()} image to JPEG for ${targetLabel} publishing: ${err?.message || "conversion error"}.`,
      { code: "IMAGE_CONVERSION_FAILED", retryable: false },
    );
  }
}

/**
 * Inspects actual image content bytes using sharp (never relying on filename alone),
 * preserves valid JPEG/PNG without re-encoding, and converts WebP or other
 * supported raster formats into JPEG (quality ~90, original dimensions preserved).
 */
export async function prepareInstagramImageBuffer(params: {
  buffer: Buffer;
  originalFilename?: string;
}): Promise<PreparedImageBufferResult> {
  return prepareImageBufferForDelivery({
    ...params,
    maxBytes: INSTAGRAM_MAX_IMAGE_BYTES,
    targetLabel: "Instagram",
  });
}

function buildDeliveryFilename(originalUrl: string, ext: ".jpg" | ".png"): string {
  try {
    const pathname = new URL(originalUrl).pathname;
    const base = path.basename(pathname, path.extname(pathname)) || "instagram-media";
    const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 48) || "instagram-media";
    return `${cleaned}-ig${ext}`;
  } catch {
    return `instagram-media-ig${ext}`;
  }
}

/**
 * Ensures an Instagram image URL serves publicly accessible JPEG or PNG bytes.
 * Automatically downloads WebP/convertible images, converts them to JPEG via sharp,
 * and uploads a delivery variant to Supabase Storage (`social-ai-media`) without
 * altering or duplicating the user's original MediaAsset record.
 */
export async function prepareInstagramMediaForPublishing(
  params: {
    rawUrl: string;
    userId?: string;
    postId?: string;
    forceInspectContent?: boolean;
  },
  deps?: {
    fetchImpl?: typeof fetch;
    uploadFileImpl?: typeof uploadFile;
  },
): Promise<PreparedInstagramMediaResult> {
  const fetchImpl = deps?.fetchImpl || fetch;
  const uploadFileImpl = deps?.uploadFileImpl || uploadFile;
  const resolvedUrl = resolvePublicMediaUrl(params.rawUrl);

  const accessibility = await validateRemoteMediaAccessibility(
    resolvedUrl,
    {
      platform: "INSTAGRAM",
      expectedKind: "image",
      allowConvertibleImageMime: true,
    },
    fetchImpl,
  );

  if (!accessibility.accessible) {
    throw new InstagramMediaConversionError(
      accessibility.error || "Instagram media URL is not publicly accessible.",
      { code: "MEDIA_UNREACHABLE", retryable: false },
    );
  }

  let urlPathname = "";
  try {
    urlPathname = new URL(resolvedUrl).pathname;
  } catch {
    urlPathname = resolvedUrl;
  }

  const hasValidExt = /\.(jpe?g|png)$/i.test(urlPathname);
  const headerMime = accessibility.contentType;
  const hasJpegOrPngHeader =
    headerMime === "image/jpeg" || headerMime === "image/jpg" || headerMime === "image/png";

  // Preserve fast HEAD preflight when extension and MIME both already confirm JPEG or PNG
  if (!params.forceInspectContent && hasValidExt && hasJpegOrPngHeader) {
    return {
      deliveryUrl: resolvedUrl,
      originalUrl: resolvedUrl,
      converted: false,
      mimeType: headerMime === "image/jpg" ? "image/jpeg" : headerMime,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

  let sourceBuffer: Buffer;
  try {
    const response = await fetchImpl(resolvedUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new InstagramMediaConversionError(
        `Could not download source image for Instagram conversion (HTTP ${response.status}).`,
        { code: "MEDIA_DOWNLOAD_FAILED", retryable: response.status >= 500 || response.status === 429 },
      );
    }

    const arrayBuf = await response.arrayBuffer();
    if (arrayBuf.byteLength === 0) {
      throw new InstagramMediaConversionError("Source image URL returned empty content.", {
        code: "EMPTY_IMAGE",
        retryable: false,
      });
    }
    if (arrayBuf.byteLength > MAX_SOURCE_DOWNLOAD_BYTES) {
      throw new InstagramMediaConversionError(
        "Source image exceeds the 25 MB maximum download limit for Instagram processing.",
        { code: "IMAGE_TOO_LARGE", retryable: false },
      );
    }
    sourceBuffer = Buffer.from(arrayBuf);
  } catch (err: any) {
    if (err instanceof InstagramMediaConversionError) throw err;
    if (err?.name === "AbortError") {
      throw new InstagramMediaConversionError(
        "Timed out while downloading image for Instagram format preparation.",
        { code: "MEDIA_DOWNLOAD_TIMEOUT", retryable: true },
      );
    }
    throw new InstagramMediaConversionError(
      `Failed to download image for Instagram preparation: ${err?.message || "network error"}.`,
      { code: "MEDIA_DOWNLOAD_FAILED", retryable: true },
    );
  } finally {
    clearTimeout(timeout);
  }

  const prepared = await prepareInstagramImageBuffer({
    buffer: sourceBuffer,
    originalFilename: path.basename(urlPathname),
  });

  const normalizedHeaderMime = headerMime === "image/jpg" ? "image/jpeg" : headerMime;
  const needsDeliveryUpload =
    prepared.converted ||
    !hasValidExt ||
    (Boolean(normalizedHeaderMime) && normalizedHeaderMime !== prepared.mimeType);

  if (!needsDeliveryUpload) {
    return {
      deliveryUrl: resolvedUrl,
      originalUrl: resolvedUrl,
      converted: false,
      mimeType: prepared.mimeType,
      sourceFormat: prepared.sourceFormat,
      width: prepared.width,
      height: prepared.height,
    };
  }

  const deliveryFilename = buildDeliveryFilename(resolvedUrl, prepared.ext);
  let uploaded;
  try {
    uploaded = await uploadFileImpl(prepared.buffer, deliveryFilename, prepared.mimeType, {
      userId: params.userId,
      postId: params.postId,
      providerOverride: "SUPABASE",
    });
  } catch (uploadErr: any) {
    throw new InstagramMediaConversionError(
      `Failed to upload converted JPEG delivery image to Supabase Storage: ${uploadErr?.message || "storage error"}.`,
      { code: "DELIVERY_UPLOAD_FAILED", retryable: Boolean(uploadErr?.retryable) },
    );
  }

  const deliveryUrlError = validateInstagramImageUrl(uploaded.url);
  if (deliveryUrlError) {
    throw new InstagramMediaConversionError(deliveryUrlError, {
      code: "DELIVERY_URL_INVALID",
      retryable: false,
    });
  }

  return {
    deliveryUrl: uploaded.url,
    originalUrl: resolvedUrl,
    converted: prepared.converted,
    mimeType: prepared.mimeType,
    sourceFormat: prepared.sourceFormat,
    width: prepared.width,
    height: prepared.height,
    storageKey: uploaded.storageKey,
    storageBucket: uploaded.storageBucket,
  };
}
