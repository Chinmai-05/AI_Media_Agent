import path from "path";
import { uploadFile } from "@/lib/storage";
import { isPrivateOrLocalHostname, validatePublicHttpsUrl } from "./media";
import {
  InstagramMediaConversionError,
  prepareImageBufferForDelivery,
} from "./instagram-media";

export const TELEGRAM_MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_TELEGRAM_SOURCE_DOWNLOAD_BYTES = 35 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const VERIFY_TIMEOUT_MS = 10_000;

export class TelegramMediaError extends Error {
  code: string;
  retryable: boolean;

  constructor(message: string, opts?: { code?: string; retryable?: boolean }) {
    super(message);
    this.name = "TelegramMediaError";
    this.code = opts?.code || "TELEGRAM_MEDIA_ERROR";
    this.retryable = opts?.retryable ?? false;
  }
}

export type PreparedTelegramDelivery =
  | {
      mode: "public_url";
      publicUrl: string;
      mimeType: "image/jpeg" | "image/png";
      filename: string;
      converted: boolean;
      sizeBytes: number;
      width?: number;
      height?: number;
      storageKey?: string;
    }
  | {
      mode: "blob";
      blob: Blob;
      buffer: Buffer;
      mimeType: "image/jpeg" | "image/png";
      filename: string;
      converted: boolean;
      sizeBytes: number;
      width?: number;
      height?: number;
    };

function isSupabaseStorageConfigured(): boolean {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
  const key = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return Boolean(url && key);
}

function buildTelegramDeliveryFilename(sourceName: string, ext: ".jpg" | ".png"): string {
  const base = path.basename(sourceName, path.extname(sourceName)) || "telegram-media";
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 48) || "telegram-media";
  return `${cleaned}-tg${ext}`;
}

async function resolveSourceBytes(
  rawUrlOrPath: string,
  fetchImpl: typeof fetch,
): Promise<{
  buffer: Buffer;
  filename: string;
  sourceKind: "data_uri" | "local" | "remote_https";
  headerMimeType?: string;
  resolvedUrl?: string;
}> {
  const trimmed = (rawUrlOrPath || "").trim();
  if (!trimmed) {
    throw new TelegramMediaError("No media URL or path was provided for Telegram.", {
      code: "EMPTY_MEDIA_URL",
      retryable: false,
    });
  }

  // 1. Data URI
  if (trimmed.startsWith("data:")) {
    const match = trimmed.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      throw new TelegramMediaError("Malformed base64 image data URI for Telegram.", {
        code: "INVALID_DATA_URI",
        retryable: false,
      });
    }
    const headerMimeType = match[1].toLowerCase().trim();
    const buffer = Buffer.from(match[2], "base64");
    const ext = headerMimeType === "image/png" ? ".png" : headerMimeType === "image/webp" ? ".webp" : ".jpg";
    return {
      buffer,
      filename: `telegram-upload-${Date.now()}${ext}`,
      sourceKind: "data_uri",
      headerMimeType,
    };
  }

  // 2. Check URL vs local /uploads/...
  let mediaPath = trimmed;
  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    parsedUrl = null;
  }

  if (parsedUrl) {
    const host = parsedUrl.hostname.toLowerCase();
    const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
    if (isLocalHost) {
      mediaPath = parsedUrl.pathname;
    } else {
      const urlErr = validatePublicHttpsUrl(trimmed, "Telegram");
      if (urlErr) {
        throw new TelegramMediaError(urlErr, { code: "INVALID_MEDIA_URL", retryable: false });
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
      try {
        const res = await fetchImpl(trimmed, {
          method: "GET",
          redirect: "follow",
          signal: controller.signal,
        });

        // Prevent SSRF via open redirects onto private/local networks
        if (res.url) {
          const finalErr = validatePublicHttpsUrl(res.url, "Telegram");
          if (finalErr) {
            throw new TelegramMediaError(finalErr, { code: "INVALID_MEDIA_REDIRECT", retryable: false });
          }
        }

        if (!res.ok) {
          throw new TelegramMediaError(
            `Could not download source image for Telegram (HTTP ${res.status}).`,
            { code: "SOURCE_DOWNLOAD_FAILED", retryable: res.status >= 500 || res.status === 429 },
          );
        }

        const headerMimeType = (res.headers.get("content-type") || "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        if (headerMimeType && (headerMimeType.startsWith("text/") || headerMimeType.includes("json"))) {
          throw new TelegramMediaError(
            `Telegram expected an image URL but received '${headerMimeType}'.`,
            { code: "INVALID_MEDIA_CONTENT_TYPE", retryable: false },
          );
        }

        const contentLengthHeader = Number(res.headers.get("content-length") || 0);
        if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_TELEGRAM_SOURCE_DOWNLOAD_BYTES) {
          throw new TelegramMediaError(
            "Source image exceeds the 35 MB download limit for Telegram preparation.",
            { code: "SOURCE_IMAGE_TOO_LARGE", retryable: false },
          );
        }

        const arrayBuf = await res.arrayBuffer();
        if (arrayBuf.byteLength === 0) {
          throw new TelegramMediaError("Downloaded source image for Telegram was empty.", {
            code: "EMPTY_IMAGE",
            retryable: false,
          });
        }
        if (arrayBuf.byteLength > MAX_TELEGRAM_SOURCE_DOWNLOAD_BYTES) {
          throw new TelegramMediaError(
            "Source image exceeds the 35 MB download limit for Telegram preparation.",
            { code: "SOURCE_IMAGE_TOO_LARGE", retryable: false },
          );
        }

        const fileNameFromUrl = path.basename(decodeURIComponent(parsedUrl.pathname || "")) || `telegram-${Date.now()}`;
        return {
          buffer: Buffer.from(arrayBuf),
          filename: fileNameFromUrl,
          sourceKind: "remote_https",
          headerMimeType: headerMimeType || undefined,
          resolvedUrl: trimmed,
        };
      } catch (err: any) {
        if (err instanceof TelegramMediaError) throw err;
        if (err?.name === "AbortError") {
          throw new TelegramMediaError(
            "Timed out while downloading image for Telegram publishing.",
            { code: "SOURCE_DOWNLOAD_TIMEOUT", retryable: true },
          );
        }
        throw new TelegramMediaError(
          `Failed to download image for Telegram: ${err?.message || "network error"}.`,
          { code: "SOURCE_DOWNLOAD_FAILED", retryable: true },
        );
      } finally {
        clearTimeout(timeout);
      }
    }
  } else if (/^https?:\/\//i.test(trimmed)) {
    throw new TelegramMediaError("Telegram media URL is malformed.", {
      code: "INVALID_MEDIA_URL",
      retryable: false,
    });
  }

  // 3. Safe local file under public/uploads
  if ((mediaPath.startsWith("/uploads/") || mediaPath.startsWith("uploads/")) && typeof window === "undefined") {
    const fs = await import("fs/promises");
    const fileName = path.basename(decodeURIComponent(mediaPath.split(/[?#]/)[0]));
    const publicRoot = path.resolve(process.cwd(), "public", "uploads");
    const fullPath = path.resolve(publicRoot, fileName);
    if (path.dirname(fullPath) !== publicRoot) {
      throw new TelegramMediaError("Invalid local upload path for Telegram media.", {
        code: "INVALID_LOCAL_PATH",
        retryable: false,
      });
    }
    let buffer: Buffer;
    try {
      buffer = await fs.readFile(fullPath);
    } catch {
      throw new TelegramMediaError(`Local media file '${fileName}' was not found in public/uploads.`, {
        code: "LOCAL_FILE_MISSING",
        retryable: false,
      });
    }
    return {
      buffer,
      filename: fileName,
      sourceKind: "local",
    };
  }

  throw new TelegramMediaError(
    "Telegram requires media stored in public/uploads or on a public HTTPS URL.",
    { code: "UNSUPPORTED_MEDIA_SOURCE", retryable: false },
  );
}

/**
 * Verifies an HTTPS delivery URL is anonymously reachable (without auth headers)
 * and serves the expected image MIME type (e.g. image/jpeg or image/png) under 10 MB.
 */
export async function verifyAnonymousTelegramImageUrl(
  url: string,
  expectedMimeType: "image/jpeg" | "image/png",
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; contentType?: string; error?: string }> {
  const urlErr = validatePublicHttpsUrl(url, "Telegram");
  if (urlErr) return { ok: false, error: urlErr };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
  try {
    let res = await fetchImpl(url, {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal,
    });
    if (res.status === 405 || res.status === 501) {
      res = await fetchImpl(url, {
        method: "GET",
        headers: { Range: "bytes=0-0" },
        redirect: "follow",
        signal: controller.signal,
      });
    }
    if (!res.ok) {
      return {
        ok: false,
        error: `Prepared Telegram image URL is not anonymously accessible (HTTP ${res.status}).`,
      };
    }

    const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const contentLength = Number(res.headers.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > TELEGRAM_MAX_PHOTO_BYTES) {
      return {
        ok: false,
        contentType,
        error: "Prepared Telegram image URL exceeds Telegram's 10 MB photo limit.",
      };
    }

    const validMimes = expectedMimeType === "image/png" ? ["image/png", "image/jpeg", "image/jpg"] : ["image/jpeg", "image/jpg"];
    if (contentType && !validMimes.includes(contentType)) {
      return {
        ok: false,
        contentType,
        error: `Prepared Telegram image URL served '${contentType}' instead of '${expectedMimeType}'.`,
      };
    }

    return { ok: true, contentType: contentType || expectedMimeType };
  } catch (err: any) {
    return {
      ok: false,
      error: `Could not verify anonymous accessibility of Telegram image URL: ${err?.message || "network error"}.`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Downloads source image, converts WebP/unsupported formats or >10 MB images into JPEG
 * via sharp (< 10 MB), uploads to Supabase Storage (`social-ai-media`) when configured
 * without creating duplicate MediaAsset records, and verifies anonymous HTTPS access.
 */
export async function prepareTelegramMediaForPublishing(
  params: {
    rawUrlOrPath: string;
    userId?: string;
    postId?: string;
  },
  deps?: {
    fetchImpl?: typeof fetch;
    uploadFileImpl?: typeof uploadFile;
  },
): Promise<PreparedTelegramDelivery> {
  const fetchImpl = deps?.fetchImpl || fetch;
  const uploadFileImpl = deps?.uploadFileImpl || uploadFile;
  const supabaseAvailable = Boolean(deps?.uploadFileImpl) || isSupabaseStorageConfigured();

  const source = await resolveSourceBytes(params.rawUrlOrPath, fetchImpl);

  let prepared;
  try {
    prepared = await prepareImageBufferForDelivery({
      buffer: source.buffer,
      originalFilename: source.filename,
      maxBytes: TELEGRAM_MAX_PHOTO_BYTES,
      targetLabel: "Telegram",
    });
  } catch (err: any) {
    if (err instanceof InstagramMediaConversionError) {
      throw new TelegramMediaError(err.message, {
        code: err.code,
        retryable: err.retryable,
      });
    }
    throw new TelegramMediaError(
      err?.message || "Failed to prepare image for Telegram publishing.",
      { code: "TELEGRAM_IMAGE_PREPARATION_FAILED", retryable: false },
    );
  }

  const deliveryFilename = buildTelegramDeliveryFilename(source.filename, prepared.ext);
  const normalizedHeaderMime =
    source.headerMimeType === "image/jpg" ? "image/jpeg" : source.headerMimeType;
  const sourceExt = path.extname(source.filename).toLowerCase();
  const hasCompatibleExt =
    prepared.ext === ".jpg" ? /^\.jpe?g$/.test(sourceExt) : sourceExt === ".png";
  const sourceAlreadyMatches =
    source.sourceKind === "remote_https" &&
    Boolean(source.resolvedUrl) &&
    !prepared.converted &&
    hasCompatibleExt &&
    normalizedHeaderMime === prepared.mimeType;

  // Data URIs carry bytes inline; return converted/validated Blob directly for FormData sendPhoto
  if (source.sourceKind === "data_uri") {
    return {
      mode: "blob",
      blob: new Blob([new Uint8Array(prepared.buffer)], { type: prepared.mimeType }),
      buffer: prepared.buffer,
      mimeType: prepared.mimeType,
      filename: deliveryFilename,
      converted: prepared.converted,
      sizeBytes: prepared.buffer.length,
      width: prepared.width,
      height: prepared.height,
    };
  }

  // 1. If original is already a verified public HTTPS JPEG/PNG <= 10 MB, verify anonymous reachability first
  if (sourceAlreadyMatches && source.resolvedUrl) {
    const check = await verifyAnonymousTelegramImageUrl(
      source.resolvedUrl,
      prepared.mimeType,
      fetchImpl,
    );
    if (check.ok) {
      return {
        mode: "public_url",
        publicUrl: source.resolvedUrl,
        mimeType: prepared.mimeType,
        filename: source.filename,
        converted: false,
        sizeBytes: prepared.buffer.length,
        width: prepared.width,
        height: prepared.height,
      };
    }
  }

  // 2. Upload converted/delivery image to public `social-ai-media` bucket when Supabase Storage is available
  if (supabaseAvailable) {
    let uploaded;
    try {
      uploaded = await uploadFileImpl(prepared.buffer, deliveryFilename, prepared.mimeType, {
        userId: params.userId,
        postId: params.postId,
        providerOverride: "SUPABASE",
      });
    } catch (uploadErr: any) {
      throw new TelegramMediaError(
        `Failed to upload prepared Telegram image to Supabase Storage: ${uploadErr?.message || "storage error"}.`,
        { code: "TELEGRAM_STORAGE_UPLOAD_FAILED", retryable: Boolean(uploadErr?.retryable) },
      );
    }

    const verification = await verifyAnonymousTelegramImageUrl(
      uploaded.url,
      prepared.mimeType,
      fetchImpl,
    );
    if (!verification.ok) {
      throw new TelegramMediaError(
        verification.error || "Prepared Telegram image URL is not anonymously accessible.",
        { code: "TELEGRAM_DELIVERY_URL_UNREACHABLE", retryable: false },
      );
    }

    return {
      mode: "public_url",
      publicUrl: uploaded.url,
      mimeType: prepared.mimeType,
      filename: deliveryFilename,
      converted: prepared.converted,
      sizeBytes: prepared.buffer.length,
      width: prepared.width,
      height: prepared.height,
      storageKey: uploaded.storageKey,
    };
  }

  // 3. Fallback to multipart Blob upload when Supabase Storage is unconfigured (e.g. local/demo/offline unit tests)
  return {
    mode: "blob",
    blob: new Blob([new Uint8Array(prepared.buffer)], { type: prepared.mimeType }),
    buffer: prepared.buffer,
    mimeType: prepared.mimeType,
    filename: deliveryFilename,
    converted: prepared.converted,
    sizeBytes: prepared.buffer.length,
    width: prepared.width,
    height: prepared.height,
  };
}
