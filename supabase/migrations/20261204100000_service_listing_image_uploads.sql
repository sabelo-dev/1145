INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'service-listing-images',
  'service-listing-images',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Service listing images are public" ON storage.objects;
CREATE POLICY "Service listing images are public" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'service-listing-images');

DROP POLICY IF EXISTS "Providers upload their own service listing images" ON storage.objects;
CREATE POLICY "Providers upload their own service listing images" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'service-listing-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.service_my_provider_id() IS NOT NULL
  );

DROP POLICY IF EXISTS "Providers update their own service listing images" ON storage.objects;
CREATE POLICY "Providers update their own service listing images" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'service-listing-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.service_my_provider_id() IS NOT NULL
  )
  WITH CHECK (
    bucket_id = 'service-listing-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.service_my_provider_id() IS NOT NULL
  );

DROP POLICY IF EXISTS "Providers delete their own service listing images" ON storage.objects;
CREATE POLICY "Providers delete their own service listing images" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'service-listing-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.service_my_provider_id() IS NOT NULL
  );
