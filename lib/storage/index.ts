import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import {
  ALLOWED_MEDIA_MIME_TYPES,
  deleteFromSupabaseStorage,
  uploadToSupabaseStorage,
} from "./supabase";

export type StorageProviderKind = "LOCAL" | "SUPABASE" | "S3";

export interface UploadOptions {
  userId?: string;
  workspaceId?: string;
  postId?: string;
  checksum?: string;
  providerOverride?: StorageProviderKind;
}

export interface UploadResult {
  url: string;
  filename: string;
  sizeBytes: number;
  mimeType: string;
  storageKey?: string;
  storageProvider: StorageProviderKind;
  storageBucket?: string;
  checksum: string;
}

const MAX_IMAGE_SIZE = 15 * 1024 * 1024; // 15MB
const MAX_VIDEO_SIZE = 50 * 1024 * 1024; // 50MB

export function normalizeMimeType(rawMime: string, filename?: string): string {
  const cleaned = (rawMime || "").split(";")[0].trim().toLowerCase();
  if (cleaned === "image/jpg") return "image/jpeg";
  if (cleaned) return cleaned;

  const ext = filename ? path.extname(filename).toLowerCase() : "";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".mp4") return "video/mp4";
  if (ext === ".mov") return "video/quicktime";
  return "";
}

export function resolveActiveStorageProvider(): StorageProviderKind {
  const raw = (process.env.STORAGE_PROVIDER || "").trim().toLowerCase();
  if (raw === "supabase") return "SUPABASE";
  if (raw === "s3") return "S3";
  if (raw === "local") return "LOCAL";

  // Auto-detect Supabase if credentials are configured and STORAGE_PROVIDER wasn't forced to local
  if (
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL)?.trim() &&
    (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim()
  ) {
    return "SUPABASE";
  }

  return "LOCAL";
}

export function computeBufferChecksum(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export async function uploadFile(
  buffer: Buffer,
  originalFilename: string,
  mimeType: string,
  options: UploadOptions = {},
): Promise<UploadResult> {
  if (!buffer || buffer.length === 0) {
    throw new Error("Cannot upload an empty media file.");
  }

  const normalizedMime = normalizeMimeType(mimeType, originalFilename);
  if (!ALLOWED_MEDIA_MIME_TYPES.includes(normalizedMime as any)) {
    throw new Error(
      `Unsupported file type: ${mimeType || "unknown"}. Supported formats: JPG, PNG, WEBP, GIF, MP4, MOV.`,
    );
  }

  const isVideo = normalizedMime.startsWith("video/");
  const maxSize = isVideo ? MAX_VIDEO_SIZE : MAX_IMAGE_SIZE;
  if (buffer.length > maxSize) {
    throw new Error(
      `File exceeds maximum size of ${maxSize / (1024 * 1024)}MB (${(buffer.length / (1024 * 1024)).toFixed(1)}MB provided).`,
    );
  }

  const checksum = options.checksum || computeBufferChecksum(buffer);
  const provider = options.providerOverride || resolveActiveStorageProvider();

  if (provider === "SUPABASE") {
    const ownerId = options.userId || options.workspaceId || "workspace";
    return await uploadToSupabaseStorage({
      buffer,
      originalFilename,
      mimeType: normalizedMime,
      userId: ownerId,
      postId: options.postId,
      checksum,
    });
  }

  const ext = path.extname(originalFilename) || (isVideo ? ".mp4" : ".jpg");
  const randomId = crypto.randomBytes(16).toString("hex");
  const uniqueFilename = `${Date.now()}-${randomId}${ext}`;

  if (provider === "S3") {
    return {
      url: `https://${process.env.STORAGE_BUCKET}.s3.${process.env.STORAGE_REGION}.amazonaws.com/uploads/${uniqueFilename}`,
      filename: uniqueFilename,
      sizeBytes: buffer.length,
      mimeType: normalizedMime,
      storageKey: `uploads/${uniqueFilename}`,
      storageProvider: "S3",
      storageBucket: process.env.STORAGE_BUCKET,
      checksum,
    };
  }

  // Local storage provider
  const uploadDir = path.join(process.cwd(), "public", "uploads");
  await fs.mkdir(uploadDir, { recursive: true });
  const filePath = path.join(uploadDir, uniqueFilename);
  await fs.writeFile(filePath, buffer);

  return {
    url: `/uploads/${uniqueFilename}`,
    filename: uniqueFilename,
    sizeBytes: buffer.length,
    mimeType: normalizedMime,
    storageKey: filePath,
    storageProvider: "LOCAL",
    checksum,
  };
}

export async function deleteFile(
  storageKey?: string,
  url?: string,
  opts?: { storageProvider?: string | null; storageBucket?: string | null },
): Promise<boolean> {
  if (!storageKey && !url) return false;

  const isSupabaseUrl = Boolean(url && url.includes("/storage/v1/object/public/"));
  const provider = opts?.storageProvider?.toUpperCase() || (isSupabaseUrl ? "SUPABASE" : undefined);

  try {
    if (provider === "SUPABASE" || isSupabaseUrl) {
      return await deleteFromSupabaseStorage({
        storageKey,
        url,
        bucket: opts?.storageBucket || undefined,
      });
    }

    if (provider === "S3" || process.env.STORAGE_PROVIDER === "s3") {
      return true;
    }

    const filename = storageKey ? path.basename(storageKey) : path.basename(url || "");
    if (!filename) return false;
    const filePath = path.join(process.cwd(), "public", "uploads", filename);
    await fs.unlink(filePath);
    return true;
  } catch (err) {
    console.warn("File deletion skipped or file not found:", err);
    return false;
  }
}

/**
 * Promotes a locally stored `/uploads/...` asset to Supabase Storage when
 * Supabase Storage is enabled so live Instagram/Facebook publishing receives
 * a publicly accessible HTTPS URL.
 */
export async function promoteLocalMediaToSupabaseIfNeeded(opts: {
  storageUrl: string;
  storageKey?: string | null;
  mimeType?: string;
  originalName?: string;
  userId?: string;
  postId?: string;
}): Promise<UploadResult | null> {
  if (resolveActiveStorageProvider() !== "SUPABASE") {
    return null;
  }

  const trimmedUrl = (opts.storageUrl || "").trim();
  if (!trimmedUrl.startsWith("/uploads/")) {
    return null;
  }

  const safeFilename = path.basename(trimmedUrl);
  const localPath = path.join(process.cwd(), "public", "uploads", safeFilename);
  try {
    const buffer = await fs.readFile(localPath);
    const inferredMime = normalizeMimeType(opts.mimeType || "", safeFilename) || "image/png";
    return await uploadFile(buffer, opts.originalName || safeFilename, inferredMime, {
      userId: opts.userId,
      postId: opts.postId,
      providerOverride: "SUPABASE",
    });
  } catch {
    return null;
  }
}
