# Shared integrity regression
Run on a disposable local PostgreSQL cluster (Unix socket only):
`qa/shared-integrity/run.sh red` (expected nonzero on baseline) and
`qa/shared-integrity/run.sh green` (candidate twice, restore synthetic backup, all checks pass).

Baseline: main at 940f122f; exact migrations plus previously applied Lumen owner
and DDL hardening. Metadata on production read-only confirms same-space RLS,
owner guard for tasks but editable completion fields, and unrestricted author/id
updates on trivia and watchlist. No production data queried or changed by QA.

Scope: tasks retain collaboration and server-generated completion records, valid
assignment, reopening; trivia first response belongs to partner, judgment to
author, history immutable; watchlist remains collaborative with immutable identity.
Schema migration does not update existing rows. Qualified trigger functions have
an empty search_path. Dedicated backup restoration in a throwaway database compares
fingerprints before/after. Existing session with current_user=authenticated is
subject to guards; privileged service/maintenance role remains trusted by design.
Production application requires explicit approval, metadata match, and verification.
