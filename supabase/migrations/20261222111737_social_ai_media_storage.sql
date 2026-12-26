-- ==============================================================================
-- SocialAI — Supabase Storage Bucket & Row-Level Security (RLS) Migration
-- Target project: dxflwusixfjslvcpzppg
-- ==============================================================================
-- Scope:
--   1. Creates/updates ONLY the `social-ai-media` storage bucket.
--   2. Configures explicit SELECT, INSERT, UPDATE, and DELETE policies on
--      `storage.objects` scoped to `bucket_id = 'social-ai-media'`.
--   3. Contains NO sample/test tables, NO test data inserts,
--      NO destructive table drops/truncates, and NO `ALTER TABLE` statements on
--      Supabase-managed `storage` tables (`storage.objects` already has RLS enabled).
-- ==============================================================================

-- 1. Create or update the public media bucket for Meta/Instagram media fetching
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'social-ai-media',
  'social-ai-media',
  true,
  52428800,
  ARRAY[
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/quicktime'
  ]
)
ON CONFLICT (id) DO UPDATE
SET
  public = true,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Public read access ONLY for objects in `social-ai-media`
--    Required so Meta / Instagram Graph API servers can fetch published media
--    over HTTPS, and required alongside INSERT + UPDATE for Storage upserts.
DROP POLICY IF EXISTS "Public read access for social-ai-media" ON storage.objects;
CREATE POLICY "Public read access for social-ai-media"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'social-ai-media');

-- 3. Authenticated upload (INSERT) restricted to the user's own top-level folder
--    Path convention: <user_id>/media/<file> or <user_id>/posts/<post_id>/<file>
--    Note: Server-side uploads via SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY
--    bypass RLS while enforcing SocialAI workspace & user ownership in API routes.
DROP POLICY IF EXISTS "Authenticated users can upload into own folder" ON storage.objects;
CREATE POLICY "Authenticated users can upload into own folder"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'social-ai-media'
  AND (storage.foldername(name))[1] = (select auth.uid())::text
  AND name NOT LIKE '%..%'
);

-- 4. Authenticated update (UPDATE) restricted to the user's own top-level folder
--    Includes both USING and WITH CHECK so rows cannot be reassigned across folders.
DROP POLICY IF EXISTS "Authenticated users can update own folder" ON storage.objects;
CREATE POLICY "Authenticated users can update own folder"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'social-ai-media'
  AND (storage.foldername(name))[1] = (select auth.uid())::text
  AND name NOT LIKE '%..%'
)
WITH CHECK (
  bucket_id = 'social-ai-media'
  AND (storage.foldername(name))[1] = (select auth.uid())::text
  AND name NOT LIKE '%..%'
);

-- 5. Authenticated delete (DELETE) restricted to the user's own top-level folder
DROP POLICY IF EXISTS "Authenticated users can delete own folder" ON storage.objects;
CREATE POLICY "Authenticated users can delete own folder"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'social-ai-media'
  AND (storage.foldername(name))[1] = (select auth.uid())::text
  AND name NOT LIKE '%..%'
);
