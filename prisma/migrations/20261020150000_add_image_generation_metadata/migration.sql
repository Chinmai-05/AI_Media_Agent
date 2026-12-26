-- Additive SQLite migration. Existing media rows remain valid with NULL metadata.
ALTER TABLE "MediaAsset" ADD COLUMN "generationPrompt" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "negativePrompt" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "generationSettings" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "modelName" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "generatedAt" DATETIME;
ALTER TABLE "MediaAsset" ADD COLUMN "seed" INTEGER;
