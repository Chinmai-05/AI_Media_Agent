-- Additive SQLite migration for Meta OAuth flows, account metadata, and publishing attempt tracking.
ALTER TABLE "SocialAccount" ADD COLUMN "authProvider" TEXT;
ALTER TABLE "SocialAccount" ADD COLUMN "linkedPageId" TEXT;
ALTER TABLE "SocialAccount" ADD COLUMN "linkedPageName" TEXT;
ALTER TABLE "SocialAccount" ADD COLUMN "accountType" TEXT;
ALTER TABLE "SocialAccount" ADD COLUMN "lastError" TEXT;

ALTER TABLE "SocialAccountCredential" ADD COLUMN "authProvider" TEXT;
ALTER TABLE "SocialAccountCredential" ADD COLUMN "tokenType" TEXT;
ALTER TABLE "SocialAccountCredential" ADD COLUMN "lastRefreshedAt" DATETIME;

ALTER TABLE "PublishingAttempt" ADD COLUMN "socialAccountId" TEXT;

CREATE TABLE IF NOT EXISTS "OAuthPendingSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT,
    "flow" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "payloadEncrypted" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "OAuthPendingSession_workspaceId_expiresAt_idx" ON "OAuthPendingSession"("workspaceId", "expiresAt");

