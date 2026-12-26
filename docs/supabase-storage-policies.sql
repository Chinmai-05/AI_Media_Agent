-- ==============================================================================
-- SocialAI — Supabase Storage Bucket & Row-Level Security (RLS) Policies
-- ==============================================================================
-- Keep this reference in sync with `supabase/migrations/20261222111737_social_ai_media_storage.sql`.
-- Server-side uploads via SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY bypass RLS
-- safely while enforcing workspace and user ownership in SocialAI API routes.

-- 1. Ensure the public media bucket exists with MIME & 50 MB size limits
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'social-ai-media',
  'social-ai-media',
  true,
  52428800,
  ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime']
)
ON CONFLICT (id) DO UPDATE
SET
  public = true,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Allow public read access ONLY to objects inside the social-ai-media bucket
--    (Required so Meta / Instagram Graph API servers can fetch media over HTTPS)
DROP POLICY IF EXISTS "Public read access for social-ai-media" ON storage.objects;
CREATE POLICY "Public read access for social-ai-media"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'social-ai-media');

-- 3. Restrict direct client writes/overwrites/deletes to the owning user's folder
--    Path convention: <user_id>/media/<file> or <user_id>/posts/<post_id>/<file>
DROP POLICY IF EXISTS "Authenticated users can upload into own folder" ON storage.objects;
CREATE POLICY "Authenticated users can upload into own folder"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'social-ai-media'
  AND (storage.foldername(name))[1] = (select auth.uid())::text
  AND name NOT LIKE '%..%'
);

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

DROP POLICY IF EXISTS "Authenticated users can delete own folder" ON storage.objects;
CREATE POLICY "Authenticated users can delete own folder"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'social-ai-media'
  AND (storage.foldername(name))[1] = (select auth.uid())::text
  AND name NOT LIKE '%..%'
);
