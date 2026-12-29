# Nuestra historia implementation plan

> REQUIRED SUB-SKILL: superpowers:executing-plans or subagent-driven-development. Tests first, scoped commands on Mac, browser/build only in root slot.

Goal: mensual recap, conteos honestos, preview/export privados, integración con álbum anual.
Architecture: existing five timeline reads + derived selectors, no duplicate backend. Separate pinned access utility for authenticated RLS requests and photo Blob lifecycle. No external data or schema.
Spec: docs/superpowers/specs/2026-12-28-nuestra-historia-design.md

1. Pure helpers src/lib/history-recap.ts + test: date month validation/step, deterministic latest, dedup by kind:id, coverage per source (>=limit partial), count and photos, no false empty. Run targeted Bun RED/GREEN.
2. Access boundary src/lib/history-access.ts + tests (pure auth/session helper reuse, exact scope snapshot, safe storage path and no-store Blob). Reuse runPinnedScheduledRpc from existing checked client; no modify shared auth/media. Timeline 5 queries continue primary keys/invalidation, fresh scoped result, gcTime0 and all errors fail-closed. Export read before/after exact scope and selection, no stale download. Preserve existing PDF.
3. MemoryTimeline component: recap hero, controls, selection integration, lazy accessible photos, book year link; old filters and CTA remain. Recap source same rows, labels partial. Source-only browser harness later: 280@4/text200, full/partial, empty/error/revocation, exact photo deep link, export scope, wide, no external.
4. Libro route/AlbumFlipbook scoped read/print: capture membership actor+pair, no cache cross account, query AbortSignal, print only after fresh RLS validation and explicit action; keep year/flip and PDF. Distinguish bounds, no private scheduled note link. Add year search validator and deep link. Avoid unsafe implicit location.
5. Review exact source, then root coordinates TS/build/browser/regression. No production or push.
