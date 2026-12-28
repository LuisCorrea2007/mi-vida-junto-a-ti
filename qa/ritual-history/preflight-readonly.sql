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
), checks AS (
SELECT 'Ritual RLS mismatch'::text AS check_name,
       coalesce(NOT ((SELECT count(*) FROM pg_class WHERE oid IN(ritual,mark) AND relkind='r' AND relrowsecurity)<>2), false) AS pass
FROM refs
UNION ALL
SELECT 'Ritual identity/period columns mismatch'::text AS check_name,
       coalesce(NOT ((SELECT count(*) FROM pg_attribute WHERE attrelid=ritual AND attnum>0 AND NOT attisdropped
  AND ((attname IN('id','user_id') AND atttypid='uuid'::regtype AND attnotnull)
   OR (attname='cadence' AND atttypid='text'::regtype AND attnotnull)))<>3
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid=mark AND attnum>0 AND NOT attisdropped
  AND ((attname IN('id','ritual_id','user_id') AND atttypid='uuid'::regtype AND attnotnull)
   OR (attname='period' AND atttypid='date'::regtype AND attnotnull)))<>4), false) AS pass
FROM refs
UNION ALL
SELECT 'Ritual constraints mismatch'::text AS check_name,
       coalesce(NOT (NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=ritual AND contype='p' AND convalidated AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=ritual AND attname='id')]::smallint[])
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=mark AND contype='p' AND convalidated AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='id')]::smallint[])
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=mark AND contype='u' AND convalidated AND NOT condeferrable
  AND conname='ritual_completions_ritual_id_user_id_period_key'
  AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='ritual_id'),
                   (SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='user_id'),
                   (SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='period')]::smallint[])
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=mark AND contype='f' AND convalidated AND confrelid=ritual AND confdeltype='c'
  AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=mark AND attname='ritual_id')]::smallint[]
  AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=ritual AND attname='id')]::smallint[])
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=ritual AND contype='c' AND convalidated AND conname='couple_rituals_cadence_check'
  AND regexp_replace(replace(lower(pg_get_constraintdef(oid)),'::text',''),'\s','','g')='check((cadence=any(array[''daily'',''weekly''])))')), false) AS pass
FROM refs
UNION ALL
SELECT 'Duplicate ritual marks; review, no automatic cleanup'::text AS check_name,
       coalesce(NOT (EXISTS(SELECT 1 FROM public.ritual_completions GROUP BY ritual_id,user_id,period HAVING count(*)>1)), false) AS pass
FROM refs
UNION ALL
SELECT 'Existing ritual completion policy changed; review'::text AS check_name,
       coalesce(NOT ((SELECT count(*) FROM pg_policy WHERE polrelid=mark)<>3
 OR EXISTS(SELECT FROM pg_policy WHERE polrelid=mark AND (polroles<>ARRAY[authrole]::oid[] OR NOT polpermissive))
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=mark AND polname='ritual_checks_read' AND polcmd='r' AND polwithcheck IS NULL
  AND regexp_replace(replace(lower(pg_get_expr(polqual,mark)),'public.',''),'\s','','g')=
   '(exists(select1fromcouple_ritualsrwhere((r.id=ritual_completions.ritual_id)and((r.user_id=auth.uid())orsame_space(r.user_id)))))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=mark AND polname='ritual_checks_insert' AND polcmd='a' AND polqual IS NULL
  AND regexp_replace(replace(lower(pg_get_expr(polwithcheck,mark)),'public.',''),'\s','','g')=
   '((user_id=auth.uid())and(exists(select1fromcouple_ritualsrwhere((r.id=ritual_completions.ritual_id)and((r.user_id=auth.uid())orsame_space(r.user_id))))))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=mark AND polname='ritual_checks_delete' AND polcmd='d' AND polwithcheck IS NULL AND pg_get_expr(polqual,mark)='(user_id = auth.uid())')), false) AS pass
FROM refs
UNION ALL
SELECT 'Existing ritual ownership policy changed; review'::text AS check_name,
       coalesce(NOT ((SELECT count(*) FROM pg_policy WHERE polrelid=ritual)<>4
 OR EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND (polroles<>ARRAY[authrole]::oid[] OR NOT polpermissive))
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND polname='rituals_read' AND polcmd='r' AND polwithcheck IS NULL
  AND replace(pg_get_expr(polqual,ritual),'public.','')='((auth.uid() = user_id) OR same_space(user_id))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND polname='rituals_insert' AND polcmd='a' AND polqual IS NULL AND pg_get_expr(polwithcheck,ritual)='(auth.uid() = user_id)')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND polname='rituals_update' AND polcmd='w' AND pg_get_expr(polqual,ritual)='(auth.uid() = user_id)' AND pg_get_expr(polwithcheck,ritual)='(auth.uid() = user_id)')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=ritual AND polname='rituals_delete' AND polcmd='d' AND polwithcheck IS NULL AND pg_get_expr(polqual,ritual)='(auth.uid() = user_id)')), false) AS pass
FROM refs
UNION ALL
SELECT 'Membership helper mismatch'::text AS check_name,
       coalesce(NOT (NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=helper AND p.prosecdef AND p.provolatile='s' AND p.prorettype='boolean'::regtype
  AND p.proconfig=ARRAY['search_path=pg_catalog'] AND regexp_replace(lower(p.prosrc),'\s','','g')=
    'select_user=auth.uid()orexists(select1frompublic.couple_membersotherwhereother.user_id=_userandother.couple_id=public.my_couple_id());')
 OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=cid_helper AND p.prosecdef AND p.provolatile='s' AND p.prorettype='uuid'::regtype
  AND p.proconfig=ARRAY['search_path=pg_catalog'] AND regexp_replace(lower(p.prosrc),'\s','','g')=
    'selectm.couple_idfrompublic.couple_membersmwherem.user_id=auth.uid()and(selectcount(*)frompublic.couple_membersxwherex.couple_id=m.couple_id)<=2limit1;')
 OR NOT has_function_privilege('authenticated',helper,'EXECUTE') OR has_function_privilege('anon',helper,'EXECUTE')
 OR NOT has_function_privilege('authenticated',cid_helper,'EXECUTE') OR has_function_privilege('anon',cid_helper,'EXECUTE')), false) AS pass
FROM refs
UNION ALL
SELECT 'Membership uniqueness/capacity mismatch'::text AS check_name,
       coalesce(NOT ((SELECT count(*) FROM pg_class WHERE oid IN(members,spaces) AND relkind='r' AND relrowsecurity)<>2
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid=members AND attname IN('user_id','couple_id')
  AND attnum>0 AND NOT attisdropped AND atttypid='uuid'::regtype AND attnotnull)<>2
 OR NOT EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_index i ON i.indexrelid=c.conindid
  WHERE c.conrelid=members AND c.contype='u' AND c.convalidated AND NOT c.condeferrable
   AND c.conname='couple_members_user_id_key' AND i.indisunique AND i.indisvalid AND i.indisready
   AND c.conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=members AND attname='user_id')]::smallint[])
 OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid=members AND tgname='couple_members_capacity'
  AND tgfoid=capacity AND tgtype=7 AND tgenabled='O' AND NOT tgisinternal AND tgnargs=0 AND tgqual IS NULL)
 OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=capacity AND p.prosecdef AND p.provolatile='v'
  AND p.prorettype='trigger'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog']
  AND regexp_replace(lower(p.prosrc),'\s','','g')=
    'beginperform1frompublic.coupleswhereid=new.couple_idforupdate;ifnotfoundor(selectcount(*)frompublic.couple_memberswherecouple_id=new.couple_id)>=2thenraiseexception''space_unavailable''usingerrcode=''23514'';endif;returnnew;end')
 OR has_function_privilege('authenticated',capacity,'EXECUTE') OR has_function_privilege('anon',capacity,'EXECUTE')), false) AS pass
FROM refs
UNION ALL
SELECT 'Membership browser ACL/policy mismatch'::text AS check_name,
       coalesce(NOT ((SELECT count(*) FROM pg_policy WHERE polrelid=members)<>2
 OR (SELECT count(*) FROM pg_policy WHERE polrelid=spaces)<>1
 OR EXISTS(SELECT FROM pg_policy WHERE polrelid IN(members,spaces) AND (polroles<>ARRAY[authrole]::oid[] OR NOT polpermissive))
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=members AND polname='couple_members_select' AND polcmd='r'
   AND polwithcheck IS NULL AND replace(pg_get_expr(polqual,members),'public.','')='((user_id = auth.uid()) OR (couple_id = my_couple_id()))')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=members AND polname='couple_members_delete' AND polcmd='d'
   AND polwithcheck IS NULL AND pg_get_expr(polqual,members)='(user_id = auth.uid())')
 OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=spaces AND polname='couples_select' AND polcmd='r'
   AND polwithcheck IS NULL AND replace(pg_get_expr(polqual,spaces),'public.','')='(id = my_couple_id())')
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) role_name
   WHERE has_any_column_privilege(role_name,members,'INSERT')
    OR has_table_privilege(role_name,members,'TRUNCATE') OR has_table_privilege(role_name,members,'TRIGGER')
    OR has_any_column_privilege(role_name,spaces,'INSERT') OR has_any_column_privilege(role_name,spaces,'UPDATE')
    OR has_table_privilege(role_name,spaces,'DELETE') OR has_table_privilege(role_name,spaces,'TRUNCATE')
    OR has_table_privilege(role_name,spaces,'TRIGGER'))
 OR NOT has_table_privilege('authenticated',members,'SELECT')
 OR NOT has_table_privilege('authenticated',members,'DELETE')
 OR NOT has_table_privilege('service_role',members,'INSERT')), false) AS pass
FROM refs
UNION ALL
SELECT 'Unexpected browser column privileges; review'::text AS check_name,
       coalesce(NOT (EXISTS(SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) g
  WHERE a.attrelid=mark AND a.attnum>0 AND NOT a.attisdropped
   AND g.grantee IN(0::oid,'anon'::regrole::oid,authrole))), false) AS pass
FROM refs
UNION ALL
SELECT 'Service role ACL mismatch'::text AS check_name,
       coalesce(NOT (NOT has_table_privilege('service_role',mark,'SELECT') OR NOT has_table_privilege('service_role',mark,'INSERT') OR NOT has_table_privilege('service_role',mark,'DELETE')), false) AS pass
FROM refs
UNION ALL
SELECT 'RPC and restrictive policy not already installed',
 to_regprocedure('public.ne_set_ritual_completion_v1(uuid,uuid,uuid,uuid,uuid,text,date,boolean)') IS NULL
 AND NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=mark AND polname='ne_ritual_marks_current_actor')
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
