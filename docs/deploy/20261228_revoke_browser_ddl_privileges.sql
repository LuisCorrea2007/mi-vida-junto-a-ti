-- Optional broad but narrow-privilege hardening: every existing ordinary/partitioned
-- public table. Does not access row data. TRUNCATE bypasses RLS; TRIGGER is not
-- required by app API. REFERENCES intentionally unchanged by this migration.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='90s';
DO $$
DECLARE t record; r text; p text; rel_name text; before_acl jsonb; after_acl jsonb;
BEGIN
  IF to_regrole('anon') IS NULL OR to_regrole('authenticated') IS NULL OR to_regrole('service_role') IS NULL THEN
    RAISE EXCEPTION 'ddl privilege preflight: missing API role';
  END IF;
  FOR t IN SELECT c.oid,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname
  LOOP
    rel_name=format('public.%I',t.relname);
    -- Compare effective table CRUD, service-role privileges, and
    -- REFERENCES for browser roles before/after. Column grants are untouched.
    -- Abort whole transaction if existing table privilege changes.
    SELECT jsonb_object_agg(role_name||':'||priv,has_table_privilege(role_name,t.oid,priv))
    INTO before_acl
    FROM (VALUES ('anon'),('authenticated'),('service_role')) roles(role_name)
    CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('REFERENCES'),('TRUNCATE'),('TRIGGER')) privileges(priv)
    WHERE role_name='service_role' OR priv NOT IN ('TRUNCATE','TRIGGER');
    EXECUTE format('REVOKE TRUNCATE,TRIGGER ON TABLE %s FROM PUBLIC,anon,authenticated',rel_name);
    SELECT jsonb_object_agg(role_name||':'||priv,has_table_privilege(role_name,t.oid,priv))
    INTO after_acl
    FROM (VALUES ('anon'),('authenticated'),('service_role')) roles(role_name)
    CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('REFERENCES'),('TRUNCATE'),('TRIGGER')) privileges(priv)
    WHERE role_name='service_role' OR priv NOT IN ('TRUNCATE','TRIGGER');
    IF before_acl IS DISTINCT FROM after_acl THEN
      RAISE EXCEPTION 'ddl privilege postflight: existing CRUD/service privilege changed: %',rel_name;
    END IF;
    FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
      FOREACH p IN ARRAY ARRAY['TRUNCATE','TRIGGER'] LOOP
        IF has_table_privilege(r,t.oid,p) THEN
          RAISE EXCEPTION 'ddl privilege postflight: effective inherited % still available for % on %',p,r,rel_name;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;
COMMIT;
