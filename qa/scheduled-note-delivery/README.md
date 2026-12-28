# QA de notas para una fecha

**Estado:** laboratorio PG GREEN; interfaz fuente candidata, aún sin build/TS global ni navegación real.

Base publicada ced4db86; no cambios a prod. La migración privada no reinterpreta notes legacy ni publica su tabla. La funcionalidad no crea notificaciones, adjuntos, cron ni archivos.

## PostgreSQL sintético ejecutado
- RED 50f524ed esperó exit1 por MISSING_FEATURE: scheduled_note_binding_v1, fixture/huellas intactas.
- GREEN 7635389273861d2e36b6c79c329bc51a3683e956, SQL SHA256 c0ac4ba63071ac9f05c04b17f2e3fbd9912536beac5b6bb62033a895303753e7, runner exit0. 38 assertion calls +15 expected-error calls, anon denial, version collision, all-tables publication, three generation guard mutations. Four concurrent probes with PgSleep and observed blocked PID: competing CAS, unlink during publish, unlink during get, unlink during list. Last two denied payload following unlink committed while read blocked.
- Legacy synthetic fingerprint 049afc4dd0fd1f95cea21881ccd23649 unchanged. Private test cluster stopped and temp removed. Preview EXPLAIN ANALYZE 15 calls / 928.425ms on loaded Mac (61.9ms average, not production latency).
- Replay run refuses existing version before writes. Guard preflight real catalog and security review still needed; do not apply production independently.

## Cliente
- Pure Bun targeted parser/scope + existing Lumen membership invalidation: RED expected missing module/actor gate/related key, GREEN 21 tests, 133 assertions including deterministic pinned-bearer ABA, late/aborted responses, account/token drift, wrong JWT subject and detail ID mismatch. SDK actual version 2.115.0 one-shot fake-fetch contract PASS: explicit request Authorization remains A despite asynchronous ambient B, default control sends B, abort forwarded. No raw token output; verify exact session identity before/after and observed auth generation, key scopes include original membership row IDs. TSX/TS/CJS syntax transpilation only (not full TypeScript verification).
- UI contains dedicated opt-in tab, explicit local time and IANA zone preview, require fold choice, no notifications or automatic publication push, owner views/cancel soft, explicit availability and link-changed statuses; received refresh on open/focus/reconnect/membership invalidation/poll. After membership changes, prior received detail not rendered; backend reauthorizes; already viewed/authorized response can't be retracted. Poll 20s visible only, no guarantee of instant revocation, no persistent cache.
- Legacy date renamed to organization-only; backup explicit exclusion of opt-in notes v1. No global search/timeline/shared export preview added. Search per authorized page. No hard deletion. No auto-retarget; cancelled content retained only owner. Draft/attempt UUID kept in memory through unverified offline/hidden states, controls disabled until fresh verification, discard only explicit close or verified changed generation/account. Browser source covers visibility retention, successful commit with lost ACK then offline→online exact same UUID/one row, synthetic BroadcastChannel ABA.

## Next gates (not performed)
- Full TS, Bun, compiled integrated preview, independent source review.
- Run isolated PG suite only in assigned Mac slot: qa/scheduled-note-delivery/run-pg.sh. Real REST/Realtime raw tests (current PG proves publication/ACL only).
- Run mocked browser only against loopback compiled preview: QA_APP_URL=http://127.0.0.1:18924 QA_BACKEND_URL=http://127.0.0.1:18765 QA_OUTPUT_DIR=/tmp/ne-scheduled-note-browser node qa/scheduled-note-delivery/browser.cjs. Uses synthetic login, intercepted RPC, no real accounts; deny outside URLs, actual legacy DML/storage. Assertions cover 280px/DPR4/text200 dialog, legacy unaffected, no per-keystroke preview, fold explicit, stale CAS, due/received and revalidation. Source-only harness, not yet executed. Extend remaining D24–D32 cases before final release (edit/publish-now/cancel success, detail/error, wide/landscape, global search/export/backup). D35–D37 harness additions unexecuted.
- User-facing rollout and any DB DDL only after root review/QA and exact metadata preflight, no external account creation or cost.
