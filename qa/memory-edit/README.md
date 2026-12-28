# Memory editing and diary scope QA

Isolated PostgreSQL 15 fixture (local socket only, synthetic UUIDs, no external calls).
The generated types and post-Cine metadata-only catalog identified `milestones` with
RLS enabled, one authenticated SELECT policy `USING (true)`, owner-only INSERT,
UPDATE and DELETE, and an enabled updated_at trigger. Notes had same-space SELECT
and owner-only UPDATE. Catalog also confirmed safe search_path, definer and
authenticated-only execution of the two membership helpers; the deployed SQL source
is not exposed by metadata, so the production migration explicitly pins both helper
bodies to the independently reviewed repository definitions. It fails closed on drift.

`run.sh` recreates that policy shape (minimal synthetic columns), extracts the exact
hardened membership helper definitions and owner UPDATE / notes SELECT from the
versioned migrations, and tests the exact new migration. It verifies transactional
rejection of extra policies, repeat-safe application, unchanged row fingerprint,
owner/current partner SELECT, outsider and anon denial even with GRANT, post-unlink
denial, and owner-only writes with zero-row CAS. No production connection is made.
This is not a claim about live policy contents after any deployment.

```sh
bash qa/memory-edit/run.sh
```

Browser tests use real app routes and a synthetic REST/auth mock. Use a local
production-style build with synthetic keys, then:

```sh
QA_APP_URL=http://127.0.0.1:18924 QA_BACKEND_URL=http://127.0.0.1:18765 node qa/browser-memory-edit.cjs
```
