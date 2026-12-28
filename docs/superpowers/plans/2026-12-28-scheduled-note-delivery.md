# Scheduled Note Delivery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opt-in future text notes become visible only to author or captured, still-current recipient at server release time.
**Architecture:** Private schema table out of publication, explicit versioned RPCs, no direct browser grants, RLS defense. Dedicated Notes tab, never copy into legacy notes or send notification.
**Tech Stack:** PostgreSQL 15+, TS React/Supabase, Bun, existing Aurora components and QA Chromium.
**Spec:** docs/superpowers/specs/2026-12-28-scheduled-note-delivery-design.md

## Global constraints
- Base ced4db86e3d6691d8936c1ba6b7efb0a3bb57e8e; historical notes and existing capsules/child fixes unchanged.
- Authenticated narrow APIs, exact stable membership rows + current two-person space; server clocks, owner-only mutations with CAS and no hard delete. No external calls, media, children, push, worker, persistent browser cache.
- No production access or source push from isolated agent. Run isolated fixture/red/green in authorized slots only. No QA with real private data.

## Review focus
- Rejoining same couple ID and same partner account must not re-release (D05).
- Concurrent revocation while mutation waits; server clock checked after lock (D12, D15).
- Publication FOR ALL TABLES/schema and default role ACL; table never emitted raw (D18/D22).
- DST fold requires explicit candidate, gap rejected, timezone spoof fails (D20/D21).
- Error/offline/stale scope while detail mounted; body disappears (D28).

### Task 1: SQL private contract + synthetic PG
Files: qa/scheduled-note-delivery/{fixture.sql,run-pg.sh,cases.sql}; supabase/migrations/20261228211000_private_scheduled_notes.sql.
Interfaces: public.scheduled_note_binding_v1() -> jsonb (owner member id, recipient member id, recipient id, couple id or null); public.scheduled_note_time_v1(local_time timestamp, zone_name text) -> jsonb array {instant,offset_minutes}; public.scheduled_note_create_v1(request_id uuid, owner_member uuid, recipient_member uuid, local_time timestamp, zone_name text, instant timestamptz, note_title text,note_content text,note_category text) -> jsonb {id,revision}; public.scheduled_note_list_v1(box text, after_at timestamptz DEFAULT NULL, after_id uuid DEFAULT NULL, page_limit integer DEFAULT 30) -> jsonb {server_now, items}; public.scheduled_note_get_v1(note_id uuid) -> jsonb|null; public.scheduled_note_edit_v1(note_id uuid, expected_revision bigint, local_time timestamp,zone_name text,instant timestamptz,note_title text,note_content text,note_category text) -> jsonb; public.scheduled_note_transition_v1(note_id uuid, expected_revision bigint, action text) -> jsonb (cancel or publish_now only). All JSON response field names exact snake_case. List/detail body fields: id, revision, title, content (only detail), category, release_at (effective), local_time, zone_name, original_release_at, status (pending, available, cancelled, link_changed), created_at, updated_at, is_owner, recipient_id only for owner. Cards owner can read regardless of link, received list only authorized due. No caller-supplied owner/account other than binding tokens; actor=auth.uid().
- [ ] Write SQL fixture/test-first D01-D21; run --red expected absent RPCs, fail specific feature assertion, not fixture crash.
- [ ] Add migration in single transaction, guard publication and table/schema/RPC collision + effective ACL roles. Implement private helpers and table, grant only versioned RPC. Stable membership verification using two IDs + exact pair; after lock revalidate and current clock. New owner-only backup RPC deferred; explicit UI excludes until included.
- [ ] Run GREEN twice separate clean DB, migration rerun either explicit safe refusal or equivalent no writes to existing schema; fingerprint legacy exact. Concurrent separate psql sessions with verified blocking barrier, no sleeps alone. Benchmark bounded preview in PG; raw REST/Realtime environment later.
- [ ] Independently review definer/search_path/grants/policies, lock order, status and time boundaries; commit migration standalone after tests.

### Task 2: Typed client contract and time input
Files: src/lib/scheduled-notes.ts, src/lib/scheduled-notes.test.ts; src/integrations/supabase/types.ts with generated function signatures or typed adapter following project convention.
- [ ] Test API parsers fail closed malformed server payload, civil minute exact, input validation bounds, timezone preview roundtrip choice always invalidated if inputs change, server time authoritative. Bun RED targeted.
- [ ] Implement adapter with AbortSignal, narrow RPC only; typed responses, not client auth. Use query keys for actor plus binding generation and owner vs received.
- [ ] Bun GREEN targeted then full suite + TS. Commit independently.

### Task 3: Notes tab and scoped lifecycle
Files: src/components/scheduled-notes.tsx, src/routes/_authenticated/notas.index.tsx, scoped cache hook if needed, src/components/private-backup-settings.tsx exclusion label.
- [ ] Add browser test-first mocked backend D24-D32; mount actual Notes entry and prove missing tab RED. Assert normal notes unaffected and zero legacy mutations, notifications, uploads for scheduled operations.
- [ ] Build tab; create dialog verification and explicit timezone fold selection; owner edit/cancel/publish confirmation; received view no predate. Only owner details with current own actor; received fresh binding tokens, abort/purge on error/logout/rejoin/focus. Validate rendering after late query results.
- [ ] Mock-backed browser test 280@4/200% and independent wider, include offline/stale CAS and server due. No global search/export/timeline leak, no shared route changes.
- [ ] Full Bun, TS, build, integration QA, independent review. Root owns production gate; source stays isolated until accepted.
