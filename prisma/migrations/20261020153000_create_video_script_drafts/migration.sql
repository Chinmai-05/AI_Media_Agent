CREATE TABLE "VideoScriptDraft" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "contentType" TEXT NOT NULL DEFAULT 'video_script',
  "title" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "durationSeconds" INTEGER NOT NULL,
  "language" TEXT NOT NULL,
  "tone" TEXT NOT NULL,
  "topic" TEXT NOT NULL,
  "briefJson" TEXT NOT NULL DEFAULT '{}',
  "scriptJson" TEXT NOT NULL,
  "caption" TEXT,
  "hashtags" TEXT,
  "idempotencyKey" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "VideoScriptDraft_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VideoScriptDraft_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "VideoScriptDraft_idempotencyKey_key" ON "VideoScriptDraft"("idempotencyKey");
CREATE INDEX "VideoScriptDraft_workspaceId_updatedAt_idx" ON "VideoScriptDraft"("workspaceId", "updatedAt");
CREATE INDEX "VideoScriptDraft_createdById_idx" ON "VideoScriptDraft"("createdById");
