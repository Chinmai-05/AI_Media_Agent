import crypto from "crypto";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const DEFAULT_BUCKET = "social-ai-media";
const IMAGE_TIMEOUT_MS = 30_000;
const VIDEO_TIMEOUT_MS = 90_000;
const MAX_UPLOAD_ATTEMPTS = 3;

export const ALLOWED_MEDIA_MIME_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
] as const;

export class SupabaseStorageError extends Error {
  code: string;
  status?: number;
  retryable: boolean;

  constructor(message: string, opts: { code: string; status?: number; retryable?: boolean }) {
    super(message);
    this.name = "SupabaseStorageError";
    this.code = opts.code;
    this.status = opts.status;
    this.retryable = opts.retryable ?? false;
  }
}

export interface SupabaseStorageConfig {
  url: string;
  serviceRoleKey: string;
  bucket: string;
}

export function getSupabaseStorageConfig(): SupabaseStorageConfig {
  if (typeof window !== "undefined") {
    throw new SupabaseStorageError(
      "Supabase Storage server client cannot be used in browser code.",
      { code: "SUPABASE_CLIENT_FORBIDDEN", retryable: false },
    );
  }

  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const serviceRoleKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  const bucket = (
    process.env.STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_STORAGE_BUCKET ||
    DEFAULT_BUCKET
  ).trim();

  if (!url) {
    throw new SupabaseStorageError(
      "Supabase URL is missing. Set NEXT_PUBLIC_SUPABASE_URL in your environment configuration.",
      { code: "SUPABASE_CONFIG_MISSING", retryable: false },
    );
  }
  try {
    const parsed = new URL(url);
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
    if (parsed.protocol !== "https:" && !isLocalHttp) {
      throw new Error("URL must use HTTPS");
    }
  } catch {
    throw new SupabaseStorageError(
      "NEXT_PUBLIC_SUPABASE_URL must be a valid HTTPS Supabase project URL (or local Supabase URL during local dev).",
      { code: "SUPABASE_CONFIG_INVALID", retryable: false },
    );
  }

  if (!serviceRoleKey) {
    throw new SupabaseStorageError(
      "SUPABASE_SERVICE_ROLE_KEY is missing (or set SUPABASE_SECRET_KEY). Configure your server-side Supabase secret key in .env.local.",
      { code: "SUPABASE_CONFIG_MISSING", retryable: false },
    );
  }

  if (!bucket) {
    throw new SupabaseStorageError(
      "Supabase storage bucket name is missing. Set STORAGE_BUCKET (or NEXT_PUBLIC_STORAGE_BUCKET).",
      { code: "SUPABASE_CONFIG_MISSING", retryable: false },
    );
  }

  return { url, serviceRoleKey, bucket };
}

function createTimeoutFetch(timeoutMs: number, baseFetch: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const mergedInit: RequestInit = {
        ...init,
        signal: init?.signal ?? controller.signal,
      };
      return await baseFetch(input, mergedInit);
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createSupabaseStorageAdminClient(
  config: SupabaseStorageConfig,
  opts?: { timeoutMs?: number; fetchImpl?: typeof fetch },
): SupabaseClient {
  const fetchWithTimeout = createTimeoutFetch(opts?.timeoutMs ?? IMAGE_TIMEOUT_MS, opts?.fetchImpl ?? fetch);
  return createClient(config.url, config.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: fetchWithTimeout,
    },
  });
}

function sanitizeSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return cleaned || fallback;
}

export function buildSupabaseStoragePath(params: {
  userId?: string;
  postId?: string;
  originalFilename: string;
  mimeType: string;
}): { objectPath: string; filename: string } {
  const safeUser = sanitizeSegment(params.userId || "workspace", "workspace");
  const isVideo = params.mimeType.startsWith("video/");
  const rawExt = path.extname(params.originalFilename).toLowerCase();
  const safeExt = /^\.[a-z0-9]{1,8}$/.test(rawExt)
    ? rawExt
    : params.mimeType === "image/png"
    ? ".png"
    : params.mimeType === "image/webp"
    ? ".webp"
    : params.mimeType === "image/gif"
    ? ".gif"
    : params.mimeType === "video/quicktime"
    ? ".mov"
    : isVideo
    ? ".mp4"
    : ".jpg";

  const baseName = sanitizeSegment(
    path.basename(params.originalFilename, rawExt),
    "media",
  ).slice(0, 36);
  const randomId = crypto.randomBytes(12).toString("hex");
  const uniqueFilename = `${Date.now()}-${randomId}-${baseName}${safeExt}`;

  const objectPath = params.postId
    ? `${safeUser}/posts/${sanitizeSegment(params.postId, "post")}/${uniqueFilename}`
    : `${safeUser}/media/${uniqueFilename}`;

  return { objectPath, filename: uniqueFilename };
}

const bucketReadyCache = new Map<string, Promise<void>>();

export function resetSupabaseBucketCache(): void {
  bucketReadyCache.clear();
}

export async function ensureSupabaseBucketReady(
  client: SupabaseClient,
  bucket: string,
): Promise<void> {
  const existing = bucketReadyCache.get(bucket);
  if (existing) {
    return existing;
  }

  const checkPromise = (async () => {
    const { data, error } = await client.storage.getBucket(bucket);
    if (error) {
      const msg = error.message || "";
      const isNotFound = /not\s*found/i.test(msg) || (error as any)?.statusCode === "404" || (error as any)?.status === 404;
      if (isNotFound) {
        const { error: createErr } = await client.storage.createBucket(bucket, {
          public: true,
          fileSizeLimit: 50 * 1024 * 1024,
          allowedMimeTypes: [...ALLOWED_MEDIA_MIME_TYPES],
        });
        if (createErr && !/already\s*exists/i.test(createErr.message || "")) {
          throw new SupabaseStorageError(
            `Supabase Storage bucket '${bucket}' does not exist and could not be created: ${createErr.message}`,
            { code: "SUPABASE_BUCKET_ERROR", status: (createErr as any)?.status, retryable: false },
          );
        }
        return;
      }

      throw new SupabaseStorageError(
        `Could not verify Supabase Storage bucket '${bucket}': ${msg}`,
        { code: "SUPABASE_BUCKET_ERROR", status: (error as any)?.status, retryable: true },
      );
    }

    if (data && data.public === false) {
      const { error: updateErr } = await client.storage.updateBucket(bucket, {
        public: true,
        fileSizeLimit: 50 * 1024 * 1024,
        allowedMimeTypes: [...ALLOWED_MEDIA_MIME_TYPES],
      });
      if (updateErr) {
        throw new SupabaseStorageError(
          `Supabase bucket '${bucket}' is private (Instagram requires public HTTPS URLs) and could not be updated to public: ${updateErr.message}`,
          { code: "SUPABASE_BUCKET_PRIVATE", retryable: false },
        );
      }
    }
  })().catch((err) => {
    bucketReadyCache.delete(bucket);
    throw err;
  });

  bucketReadyCache.set(bucket, checkPromise);
  return checkPromise;
}

export interface SupabaseUploadResult {
  url: string;
  filename: string;
  sizeBytes: number;
  mimeType: string;
  storageKey: string;
  storageBucket: string;
  storageProvider: "SUPABASE";
  checksum: string;
}

function isTransientStorageError(error: any): boolean {
  const status = Number(error?.statusCode ?? error?.status);
  if (Number.isFinite(status)) {
    return status === 429 || status >= 500;
  }
  const msg = String(error?.message || "");
  return /timeout|timed\s*out|network|fetch failed|econnreset|abort/i.test(msg);
}

export async function uploadToSupabaseStorage(params: {
  buffer: Buffer;
  originalFilename: string;
  mimeType: string;
  userId?: string;
  postId?: string;
  checksum?: string;
  client?: SupabaseClient;
  config?: SupabaseStorageConfig;
}): Promise<SupabaseUploadResult> {
  const config = params.config || getSupabaseStorageConfig();
  const isVideo = params.mimeType.startsWith("video/");
  const client =
    params.client ||
    createSupabaseStorageAdminClient(config, {
      timeoutMs: isVideo ? VIDEO_TIMEOUT_MS : IMAGE_TIMEOUT_MS,
    });

  await ensureSupabaseBucketReady(client, config.bucket);

  const { objectPath, filename } = buildSupabaseStoragePath({
    userId: params.userId,
    postId: params.postId,
    originalFilename: params.originalFilename,
    mimeType: params.mimeType,
  });

  const checksum =
    params.checksum || crypto.createHash("sha256").update(params.buffer).digest("hex");

  let lastError: any = null;
  for (let attempt = 1; attempt <= MAX_UPLOAD_ATTEMPTS; attempt++) {
    try {
      const { error } = await client.storage.from(config.bucket).upload(objectPath, params.buffer, {
        contentType: params.mimeType,
        cacheControl: "31536000",
        upsert: false,
      });

      if (error) {
        lastError = error;
        if (attempt < MAX_UPLOAD_ATTEMPTS && isTransientStorageError(error)) {
          await new Promise((r) => setTimeout(r, 300 * attempt));
          continue;
        }
        throw new SupabaseStorageError(
          `Supabase Storage upload failed: ${error.message || "unknown storage error"}`,
          {
            code: "SUPABASE_UPLOAD_FAILED",
            status: Number((error as any)?.statusCode ?? (error as any)?.status) || undefined,
            retryable: isTransientStorageError(error),
          },
        );
      }

      const { data: urlData } = client.storage.from(config.bucket).getPublicUrl(objectPath);
      const publicUrl = urlData?.publicUrl;
      if (!publicUrl || !publicUrl.startsWith("https://")) {
        throw new SupabaseStorageError(
          `Supabase did not return a valid public HTTPS URL for '${objectPath}'. Verify bucket '${config.bucket}' public access settings.`,
          { code: "SUPABASE_PUBLIC_URL_INVALID", retryable: false },
        );
      }

      return {
        url: publicUrl,
        filename,
        sizeBytes: params.buffer.length,
        mimeType: params.mimeType,
        storageKey: objectPath,
        storageBucket: config.bucket,
        storageProvider: "SUPABASE",
        checksum,
      };
    } catch (err: any) {
      if (err instanceof SupabaseStorageError) {
        throw err;
      }
      lastError = err;
      if (attempt < MAX_UPLOAD_ATTEMPTS && isTransientStorageError(err)) {
        await new Promise((r) => setTimeout(r, 300 * attempt));
        continue;
      }
      throw new SupabaseStorageError(
        `Supabase Storage upload failed: ${err?.message || "network error"}`,
        { code: "SUPABASE_UPLOAD_FAILED", retryable: isTransientStorageError(err) },
      );
    }
  }

  throw new SupabaseStorageError(
    `Supabase Storage upload failed after ${MAX_UPLOAD_ATTEMPTS} attempts: ${lastError?.message || "unknown error"}`,
    { code: "SUPABASE_UPLOAD_FAILED", retryable: true },
  );
}

export function extractSupabaseObjectPath(storageKey?: string, publicUrl?: string, bucket?: string): string | null {
  if (storageKey && !storageKey.startsWith("/") && !/^[A-Za-z]:\\/.test(storageKey)) {
    return storageKey;
  }
  if (publicUrl) {
    try {
      const parsed = new URL(publicUrl);
      const marker = "/storage/v1/object/public/";
      const idx = parsed.pathname.indexOf(marker);
      if (idx !== -1) {
        const remainder = parsed.pathname.slice(idx + marker.length);
        const slashIdx = remainder.indexOf("/");
        if (slashIdx !== -1) {
          const urlBucket = remainder.slice(0, slashIdx);
          if (!bucket || urlBucket === bucket) {
            return decodeURIComponent(remainder.slice(slashIdx + 1));
          }
        }
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function deleteFromSupabaseStorage(params: {
  storageKey?: string;
  url?: string;
  bucket?: string;
  client?: SupabaseClient;
  config?: SupabaseStorageConfig;
}): Promise<boolean> {
  try {
    const config = params.config || getSupabaseStorageConfig();
    const bucket = params.bucket || config.bucket;
    const objectPath = extractSupabaseObjectPath(params.storageKey, params.url, bucket);
    if (!objectPath) return false;

    const client = params.client || createSupabaseStorageAdminClient(config);
    const { error } = await client.storage.from(bucket).remove([objectPath]);
    if (error) {
      console.warn("[Supabase Storage] Failed to delete object:", error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn("[Supabase Storage] Delete skipped:", err?.message || err);
    return false;
  }
}
