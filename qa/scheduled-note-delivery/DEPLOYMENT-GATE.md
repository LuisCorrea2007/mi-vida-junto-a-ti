# Scheduled notes deployment gate (candidate only)

Exact feature migration `20261228211000_private_scheduled_notes.sql` is
unchanged at SHA-256
`c0ac4ba63071ac9f05c04b17f2e3fbd9912536beac5b6bb62033a895303753e7`.

The historical post-Cine structural catalog (not a fresh observation)
reported explicit UPDATE table grants on public.couple_members to anon
and authenticated, no UPDATE/INSERT/ALL RLS policy, exactly two policies
(owner DELETE, own/current-space SELECT), one enabled capacity trigger,
and unique user_id. PR26/27 did not change these membership grants.
The exact candidate guard forbids UPDATE privilege even when RLS
would deny updates; this is a likely deployment blocker. Actual current
body hash, permissions, default, publication and generation constraints
must all be checked again; cannot infer from the older catalog.

Source compatibility: six direct `.from("couple_members")` uses in
published main 1cfadeda and scheduled-note candidate are SELECT only:
use-couple, duel-online, cinema, notes, ritual-journey and notify.
Ajustes creates/joins/issues invitations using existing RPC; no
direct browser membership UPDATE was found. This is source evidence,
not proof of all external clients. Keep service role, authenticated
SELECT/DELETE and invitation RPCs intact.

## Exact source-generated files

    python3 qa/scheduled-note-delivery/prepare-deploy-checks.py --check

- `deploy-preflight-readonly.sql`: 29 guard rows (four exact migration
  compound conditions + 12 independent effective INSERT/UPDATE/
  TRUNCATE/TRIGGER table/column diagnostics + 13 prior preflight checks).
  Five server-side aggregate count + hash rows for notes,
  note_attachments, note_reactions, note_replies and surprises. No
  individual IDs, fingerprint rows, contents, function bodies,
  credentials, Auth/Storage data, or membership row reads.
- `deploy-postflight-readonly.sql`: exact five existing postflight
  checks (all 15 functions + ACL/SECURITY, RLS/no policies, membership
  private schema access, no Realtime publication, idempotency constraint)
  and same five historical table fingerprints. No read of the new
  private scheduled-notes table itself.
- `candidate-membership-update-acl.sql`: **not installed and not
  approved for production**, separate minimal transaction that revokes
  only explicit table/column UPDATE from anon/authenticated if drift is present. PUBLIC UPDATE must be absent; never revoke PUBLIC.
  Pins all other original guard conditions and eight direct ACL provenance checks, two exact existing member
  policies with RLS, capacity/source body, expected retained privileges,
  no browser bypass role; fail closed if any unknown drift. Reasserts
  exact original feature guards under transaction after repair. No
  new grants, no row DML, no data backfill or membership edits. Source
  migration remains unchanged.

## Procedure

1. Prove generated SELECTs and repair in isolated PostgreSQL:
   `bash qa/scheduled-note-delivery/run-deploy-preflight-lab.sh`.
   Fixture reproduces explicit browser UPDATE and an additional
   column grant, exact feature RED, unrelated guard drift refusal,
   then ACL-only repair + exact 29/29, create/invite/join/read/unlink
   compatibility in rolled-back fixture, feature migration + postflight
   5/5, PUBLIC table/column and inherited/grant-option/delegated UPDATE refusal, and unchanged all five feature fingerprints plus synthetic
   membership fingerprint. This is a separate PG resource slot;
   do not run against production to debug.
2. Fresh authorized deploy preflight for actual Lovable project,
   verify exact pasted SQL; require all **29/29** except only the
   six predicted UPDATE-related false rows if legacy grants remain:
   migration:membership_identity_authorization,
   members_browser_no_forge, member_table:anon:UPDATE,
   member_table:authenticated:UPDATE, member_column:anon:UPDATE,
   member_column:authenticated:UPDATE. If only one role still has
   UPDATE, diagnose that narrower mismatch; never assume the exact
   old snapshot remains current. Other false/missing checks block.
3. If UPDATE drift confirmed, run exact separate
   `deploy-acl-shape-readonly.sql` (8 booleans, metadata only) to prove
   explicit owner-granted browser UPDATE, PUBLIC absence, no grant
   options/delegated grants, no membership inheritance to an UPDATE
   grantee or owner/cross-browser role. All 8/8 must be true. Review
   and authorize separately the tested ACL-only transaction; do not weaken original feature guard.
   Recheck preflight 29/29 and all five fingerprints after repair.
   If repair returns uncertain result, inspect metadata only; no
   repeat blindly. If no UPDATE drift, skip repair altogether.
4. Apply exact feature migration once only after final QA and current
   frontend publication readiness, then postflight 5/5 and fresh
   unchanged aggregate hashes. Concurrent legitimate user edits
   may change hashes; stop and reconcile, do not infer deletion or
   overwrite rows. Publish approved frontend promptly.
5. No production real-note creation, send, edit or delete tests.

### Isolated verification result

PG15.19 (local private Unix socket, synthetic auth/users, no network to
production), exact source bca8ce3f: `run-deploy-preflight-lab.sh` exited
0. With legacy direct UPDATE on both browser roles and additional
authenticated per-column UPDATE, six expected checks red, original
feature guard rejects before creating schema. Disabled capacity
trigger separately rejects ACL repair before changing privileges.
After restoration, exact ACL repair succeeds: 29/29 preflight checks,
preserved membership and all five historical count/fingerprint values.
Authenticated create, issue invite, join, SELECT and own DELETE unlink
work in rollback; direct UPDATE raises insufficient_privilege.
Exact scheduled migration then passes 5/5 postflight checks with
unchanged aggregate values and no raw synthetic canary returned.
Cluster stopped and temp fixture removed. This verifies source and
synthetic PostgreSQL behavior, does not authorize applying production.

### Independent P2 hardening and repeat laboratory proof

The first candidate could revoke PUBLIC UPDATE, affecting an unrelated
role with only that effective grant. Superseded; do not execute its
old SHA. The exact new repair 1bbc007b2bb839657babc157b6cae34fb800981912e8e26d7f7b39cdcceef36f
requires all eight ACL provenance checks again under the existing
membership lock. Only explicit anon/authenticated UPDATE is revoked;
all unrelated effective grant paths are rejected and unrelated explicit
ACL identity (column, grantor, grantee, privilege and grant option) is
fingerprinted internally before/after. PUBLIC is neither targeted nor
altered. Trusted admin concurrency is not inferred safe; serialize
deployment and stop if unexpected drift. The former role permissions
and unrelated roles remain intact; the unchanged feature SQL still
performs exact preconditions.

The new read-only ACL provenance SELECT SHA-256
1ca820f4f0b7ffb2a31b50492aaee77bd04bf1ea2799d9aec54b870147dc3590
returns only eight booleans. No row, role names beyond known role labels,
actual ACL records or internal fingerprints are returned. The existing
pre/post SELECT and feature SQL digests remain unchanged.

Repeated isolated PG15.19 runner EXIT0: PUBLIC table UPDATE available
to unrelated qa_public_only and PUBLIC column UPDATE are refused with
unchanged permissions/fingerprints; inherited-role UPDATE, grant
option/delegated UPDATE, and unrelated capacity drift are independently
refused atomically. Exact direct provenance 8/8, ACL-only repair,
retained unrelated role grants and member fingerprint, original 29/29,
create/issue/join/SELECT/DELETE unlink rollback, final 5/5 and five
historical fingerprint pairs unchanged. No production modification.

## Versioned release order
The exact independently reviewed ACL candidate is additionally preserved byte-for-byte
as `supabase/migrations/20261228210900_scope_member_update_acl.sql` (SHA256
`1bbc007b2bb839657babc157b6cae34fb800981912e8e26d7f7b39cdcceef36f`).
This precedes `20261228211000_private_scheduled_notes.sql` in a fresh
ordered migration. The live deployment is explicitly guarded and manual:
verify original six expected UPDATE reds and all eight provenance booleans,
apply the ACL transaction once, recheck original 29/29 plus unchanged legacy
fingerprints, apply the feature transaction once, then verify 5/5 postflight.
Never replay an uncertain transaction or apply this historical repair to an
already-tight schema; use fresh metadata verification instead.
