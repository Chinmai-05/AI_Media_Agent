-- Additive SQLite migration for Supabase Storage metadata, upload status tracking, and deduplication on MediaAsset.
ALTER TABLE "MediaAsset" ADD COLUMN "uploadedById" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "storageProvider" TEXT NOT NULL DEFAULT 'LOCAL';
ALTER TABLE "MediaAsset" ADD COLUMN "storageBucket" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "uploadStatus" TEXT NOT NULL DEFAULT 'READY';
ALTER TABLE "MediaAsset" ADD COLUMN "uploadError" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "sourceType" TEXT NOT NULL DEFAULT 'UPLOAD';
ALTER TABLE "MediaAsset" ADD COLUMN "checksum" TEXT;

CREATE INDEX IF NOT EXISTS "MediaAsset_workspaceId_uploadStatus_idx" ON "MediaAsset"("workspaceId", "uploadStatus");
CREATE INDEX IF NOT EXISTS "MediaAsset_workspaceId_checksum_idx" ON "MediaAsset"("workspaceId", "checksum");
