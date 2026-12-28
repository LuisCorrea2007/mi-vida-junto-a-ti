CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA storage TO authenticated,anon;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.buckets TO authenticated,anon;
CREATE POLICY old_buckets_broad ON storage.buckets FOR ALL TO authenticated,anon USING(true) WITH CHECK(true);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text REFERENCES storage.buckets(id),name text,metadata jsonb,UNIQUE(bucket_id,name));
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated,anon;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
-- Intentionally permissive existing policy, to test isolation from other buckets.
CREATE POLICY old_broad ON storage.objects FOR ALL TO authenticated,anon USING(true) WITH CHECK(true);
INSERT INTO public.private_messages(id,user_id,content) VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111','legacy');
INSERT INTO public.private_messages(id,user_id,content) VALUES('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','44444444-4444-4444-8444-444444444444','legacy unpaired');
