// Source-only, no service calls. An expected RED means the current implementation
// does not enforce a possible release/private-seal contract. This script is not a
// product unit test and does not decide the ambiguous legacy notes semantics.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root,p),"utf8");
const routes = "src/routes/_authenticated/";
const list = read(routes+"notas.index.tsx");
const detail = read(routes+"notas.$id.tsx");
const caps = read(routes+"capsulas.tsx");
const search = read("src/components/global-search.tsx");
const album = read(routes+"libro.tsx");
const panel = read(routes+"panel.tsx");
const timeline = read("src/components/memory-timeline.tsx");
const memories = read("src/components/recuerdos.tsx");
const policy = read("supabase/migrations/20260908044135_d65f5e60-af38-4b09-8d3a-3c5aaa3247ba.sql");
const capsPolicy=read("supabase/migrations/20260908155930_6aad0aff-ef2b-4e6a-bd0e-ddcaccd72c79.sql");
const checks = [
  ["Notes copy is ambiguous date-only metadata, not an explicit seal", list.includes("Programar (opcional)") && /id="s"\s+type="date"/.test(list)],
  ["Notes list fetches full title/body and schedule, with no schedule filter", /select\("id, title, content, category, is_favorite, created_at, user_id, scheduled_date"\)/.test(list) && !/\.(?:lte|gt|eq)\("scheduled_date"/.test(list)],
  ["Detail downloads full note and renders title/body without date gate", detail.includes('.from("notes").select("*")') && detail.includes("{note.content}") && !detail.includes("scheduled_date")],
  ["Notes follow current pair only in source RLS, without release date", /CREATE POLICY notes_select ON public.notes FOR SELECT TO authenticated USING \(public.same_space\(user_id\)\);/.test(policy)],
  ["Search and favorites fetch note titles without schedule fields", search.includes('.select("id, title, category")') && search.includes('.select("id, title")') && !search.includes("scheduled_date")],
  ["Annual shared album includes note body and printable export without schedule", album.includes('.select("id, title, content, category, created_at")') && album.includes("window.print()") && !album.includes("scheduled_date")],
  ["Dashboard latest note query has no visibility date", panel.includes('.select("id, title, category, created_at, user_id")') && !panel.includes("scheduled_date")],
  ["Timeline and anniversary receive future note titles before UI exclusion", timeline.includes('.select("id,title,created_at,is_archived,scheduled_date")') && memories.includes('.select("id, title, created_at, scheduled_date")') && memories.includes("scheduled > now")],
  ["Cápsula promises nobody can read before release, but loads author body", caps.includes("Nadie puede leerlo antes.") && caps.includes('.select("id, user_id, title, content, open_at, opened_at, created_at")')],
  ["Capsule source RLS exempts author from time gate", /USING \(user_id = auth.uid\(\) OR \(public.same_space\(user_id\) AND open_at <= now\(\)\)\);/.test(capsPolicy)],
  ["Capsule update policy scope is owner/pair without date or column constraint", /CREATE POLICY "capsules_update"[\s\S]*?USING \(user_id = auth.uid\(\) OR public.same_space\(user_id\)\) WITH CHECK \(user_id = auth.uid\(\) OR public.same_space\(user_id\)\);/.test(capsPolicy)],
  ["Child reads are child-author scope only, not parent gate", ["replies_select","reactions_select","attachments_select"].every(name=>policy.includes(`CREATE POLICY ${name}`) && policy.includes("USING (public.same_space(user_id));")) && detail.includes('.eq("note_id", id)')],
];
for(const [name, observed] of checks) console.log(`${observed?"RED/evidence":"NOT OBSERVED"}: ${name}`);
assert(checks.every(([,observed])=>observed),"Pinned source no longer matches; review findings");
console.log(`${checks.length} source observations reproduced. No network/read of real data.`);
