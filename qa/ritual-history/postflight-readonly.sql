-- READ ONLY: no DO/DDL/DML, no row-level output, no auth/storage reads.
-- Derived from migration SHA-256 f1f732da6ef9b86f7a595708eb89dee77c62fee4832a5b6a4afbfec577055352.
-- Run as intended schema migration role, review all booleans before upgrade.
-- Counts and aggregate fingerprints only for the two ritual tables.
-- If data changes concurrently fingerprints may differ; do not infer deletion.
WITH refs AS (
 SELECT 'public.couple_rituals'::regclass::oid AS ritual,
        'public.ritual_completions'::regclass::oid AS mark,
        'authenticated'::regrole::oid AS authrole,
        'public.same_space(uuid)'::regprocedure::oid AS helper,
        'public.my_couple_id()'::regprocedure::oid AS cid_helper,
        'public.couple_members'::regclass::oid AS members,
        'public.couples'::regclass::oid AS spaces,
        'public.enforce_couple_capacity()'::regprocedure::oid AS capacity
), fn AS (
 SELECT to_regprocedure('public.ne_set_ritual_completion_v1(uuid,uuid,uuid,uuid,uuid,text,date,boolean)') AS fn
), checks AS (
 SELECT 'Restrictive current actor policy' AS check_name,
   (SELECT count(*)=4 FROM pg_policy WHERE polrelid=mark)
   AND EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=mark AND polname='ne_ritual_marks_current_actor'
     AND polcmd='r' AND NOT polpermissive AND polroles=ARRAY[authrole]::oid[]
     AND polwithcheck IS NULL AND replace(pg_get_expr(polqual,mark),'public.','')='same_space(user_id)') AS pass
 FROM refs
 UNION ALL
 SELECT 'Exact RPC source and security metadata',
   EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=fn.fn AND p.prosecdef AND p.provolatile='v'
     AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=""']
     AND md5(p.prosrc)='6b30e3b49c55d43c83f471c18c422b0f') FROM fn
 UNION ALL
 SELECT 'Browser mark reads only, RPC authenticated only',
   has_table_privilege('authenticated',mark,'SELECT')
   AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) role_name
      WHERE has_any_column_privilege(role_name,mark,'INSERT')
        OR has_any_column_privilege(role_name,mark,'UPDATE')
        OR has_table_privilege(role_name,mark,'DELETE')
        OR has_table_privilege(role_name,mark,'TRUNCATE')
        OR has_table_privilege(role_name,mark,'TRIGGER'))
   AND NOT has_any_column_privilege('anon',mark,'SELECT')
   AND coalesce(has_function_privilege('authenticated',fn.fn,'EXECUTE'),false)
   AND NOT coalesce(has_function_privilege('anon',fn.fn,'EXECUTE'),true)
 FROM refs CROSS JOIN fn
 UNION ALL
 SELECT 'Service ACL still permitted', has_table_privilege('service_role',mark,'SELECT')
   AND has_table_privilege('service_role',mark,'INSERT') AND has_table_privilege('service_role',mark,'DELETE')
 FROM refs
 UNION ALL
 SELECT 'Both ritual tables RLS enabled',
   (SELECT count(*)=2 FROM pg_class WHERE oid IN(ritual,mark) AND relkind='r' AND relrowsecurity)
 FROM refs
), fingerprints AS (
SELECT 'couple_rituals' AS table_name, count(*) AS row_count,
       md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' ORDER BY t.id), '')) AS fingerprint
FROM public.couple_rituals t
UNION ALL
SELECT 'ritual_completions', count(*),
       md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' ORDER BY t.id), ''))
FROM public.ritual_completions t
)
SELECT 'guard' AS result_type, check_name AS item, pass, NULL::bigint AS row_count, NULL::text AS fingerprint
FROM checks
UNION ALL
SELECT 'table', table_name, true, row_count, fingerprint FROM fingerprints
ORDER BY result_type,item;
