# SocialAI — Supabase Storage, Instagram Publishing & Performance Guide

## 1. Overview

SocialAI uses **Supabase Storage** as its centralized cloud media store so both **AI-generated images** and **user-uploaded images/videos** receive publicly accessible HTTPS URLs required by Instagram Graph API publishing (both immediate and scheduled).

- **Existing Instagram Authentication Preserved**: SocialAI continues to support your configured `IGA...` `INSTAGRAM_ACCESS_TOKEN` + `INSTAGRAM_USER_ID` (via `graph.instagram.com` / `INSTAGRAM_AUTH_METHOD=INSTAGRAM_LOGIN`), as well as interactive Instagram Login and Facebook Login OAuth connections.
- **No Secret Exposure**: `SUPABASE_SERVICE_ROLE_KEY`, `INSTAGRAM_ACCESS_TOKEN`, and encrypted OAuth tokens are strictly server-side and never returned in client responses.

---

## 2. Media Storage Workflow

1. **Upload or AI Generation**:
   - Manual uploads (`POST /api/media`) accept JPG, PNG, WEBP, GIF (up to 15 MB) and MP4, MOV (up to 50 MB).
   - AI-generated images (`POST /api/ai/image`) upload their generated binary directly to Supabase Storage before creating the `MediaAsset` record.
2. **Organized Object Paths**:
   - Post-scoped uploads: `<user_id>/posts/<post_id>/<timestamp>-<random>-<filename>`
   - Library uploads: `<user_id>/media/<timestamp>-<random>-<filename>`
3. **Deduplication & Failure Cleanup**:
   - Identical file buffers (`sha256` checksum) already stored with `uploadStatus = "READY"` in the active workspace reuse the existing asset instead of uploading duplicates.
   - If saving the `MediaAsset` DB row fails after a Supabase upload, SocialAI automatically removes the uploaded object from Supabase Storage to prevent orphaned files.
   - If a Supabase upload fails, no broken `MediaAsset` or publishing record is left behind.
4. **Local Upload Promotion Fallback**:
   - If an older workspace post references a local `/uploads/...` path in `LIVE` mode and Supabase Storage is configured, the publishing orchestrator and scheduler automatically upload and promote it to a public Supabase HTTPS URL before contacting Meta.

---

## 3. Supabase Bucket & Access Policies

- **Bucket Name**: `social-ai-media` (configured via `STORAGE_BUCKET` and `NEXT_PUBLIC_STORAGE_BUCKET`).
- **Bucket Visibility**: `public: true` (required for Meta/Instagram servers to download media directly over HTTPS), with 50 MB limit and allowed image/video MIME types.
- **SQL RLS Policies**: See [`docs/supabase-storage-policies.sql`](supabase-storage-policies.sql) for restricting direct client writes to `<user_id>/...` while keeping bucket-scoped public reads enabled.

---

## 4. Database Schema Additions

The `MediaAsset` model adds:
- `uploadedById`: User who uploaded or generated the media
- `storageProvider`: `"LOCAL" | "SUPABASE" | "S3" | "EXTERNAL_URL"`
- `storageBucket`: Supabase bucket name
- `uploadStatus`: `"UPLOADING" | "PROCESSING" | "READY" | "FAILED"`
- `uploadError`: Error details if an upload fails
- `sourceType`: `"UPLOAD" | "AI_IMAGE" | "AI_VIDEO" | "EXTERNAL_URL"`
- `checksum`: SHA-256 content hash for upload deduplication

Migration script: `prisma/migrations/20261222000000_supabase_media_storage/migration.sql`

---

## 5. Required Environment Variables (`.env`)

```env
STORAGE_PROVIDER="supabase"
STORAGE_BUCKET="social-ai-media"
NEXT_PUBLIC_STORAGE_BUCKET="social-ai-media"
NEXT_PUBLIC_SUPABASE_URL="https://<your-project>.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="<your-anon-key>"
SUPABASE_SERVICE_ROLE_KEY="<server-only-service-role-key>"

# Instagram Publishing (existing IGA... token configuration preserved)
INSTAGRAM_ACCESS_TOKEN="IGA..."
INSTAGRAM_USER_ID="<numeric-ig-user-id>"
INSTAGRAM_GRAPH_API_HOST="https://graph.instagram.com"
INSTAGRAM_AUTH_METHOD="INSTAGRAM_LOGIN"
```

---

## 6. Performance Fixes Included

- Added `getCurrentWorkspaceLite()` in `lib/auth/session.ts` for fast API route auth checks without eagerly loading nested `businessProfile`, `brandKit`, and all `socialAccounts` on every request.
- Parallelized independent queries in `/api/auth/me`, `/api/analytics`, `/api/notifications`, `/api/queue`, `/api/posts`, and `/api/ai/image`.
- Eliminated duplicate post refetching after `PUBLISH_NOW` and avoided N+1 sequential `postVariant` updates in `PATCH /api/posts/[id]`.
- Added in-process bucket verification caching (`ensureSupabaseBucketReady`) so uploads do not repeat `getBucket` round-trips.
- Added `AbortController` cancellation and search debouncing (250 ms) in dashboard pages (`media`, `posts`, `layout`, `overview`, `ai-studio`).
- Lazy-loaded the Media Library picker modal in Post Composer (`/dashboard/posts/new`) and added `loading="lazy"` + `decoding="async"` on media previews.
