-- Synthetic minimum notes/hijos shape from generated types and catalog.
-- Capsules DDL and membership helpers are loaded unchanged from repo.
CREATE TABLE public.notes(
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 title text NOT NULL, content text NOT NULL, scheduled_date date, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.note_replies(
 id uuid PRIMARY KEY, note_id uuid NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, content text NOT NULL
);
CREATE TABLE public.note_reactions(
 id uuid PRIMARY KEY, note_id uuid NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, reaction_type text NOT NULL,
 UNIQUE(note_id,user_id,reaction_type)
);
CREATE TABLE public.note_attachments(
 id uuid PRIMARY KEY, note_id uuid NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, file_path text NOT NULL, url text
);
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.note_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.note_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.note_attachments ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notes,public.note_replies,public.note_reactions,public.note_attachments,public.time_capsules TO authenticated,anon;
CREATE POLICY notes_select ON public.notes FOR SELECT TO authenticated USING(public.same_space(user_id));
CREATE POLICY notes_insert ON public.notes FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id);
CREATE POLICY notes_update ON public.notes FOR UPDATE TO authenticated USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);
CREATE POLICY notes_delete ON public.notes FOR DELETE TO authenticated USING(auth.uid()=user_id);
CREATE POLICY replies_select ON public.note_replies FOR SELECT TO authenticated USING(public.same_space(user_id));
CREATE POLICY replies_insert ON public.note_replies FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id);
CREATE POLICY replies_delete ON public.note_replies FOR DELETE TO authenticated USING(auth.uid()=user_id);
CREATE POLICY reactions_select ON public.note_reactions FOR SELECT TO authenticated USING(public.same_space(user_id));
CREATE POLICY reactions_insert ON public.note_reactions FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id);
CREATE POLICY reactions_delete ON public.note_reactions FOR DELETE TO authenticated USING(auth.uid()=user_id);
CREATE POLICY attachments_select ON public.note_attachments FOR SELECT TO authenticated USING(public.same_space(user_id));
CREATE POLICY attachments_insert ON public.note_attachments FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id);
CREATE POLICY attachments_delete ON public.note_attachments FOR DELETE TO authenticated USING(auth.uid()=user_id);
INSERT INTO auth.users(id) VALUES
 ('a1111111-1111-4111-8111-111111111111'),
 ('a2222222-2222-4222-8222-222222222222'),
 ('a3333333-3333-4333-8333-333333333333'),
 ('a4444444-4444-4444-8444-444444444444')
;
INSERT INTO public.couples(id,code,created_by) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-000000000001','qa-scheduled-pair','a1111111-1111-4111-8111-111111111111');
INSERT INTO public.couple_members(couple_id,user_id) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-000000000001','a1111111-1111-4111-8111-111111111111'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-000000000001','a2222222-2222-4222-8222-222222222222');
DO $$BEGIN
 IF (SELECT count(*) FROM public.couple_members WHERE couple_id='aaaaaaaa-aaaa-4aaa-8aaa-000000000001')<>2
 THEN RAISE EXCEPTION 'synthetic actor membership fixture collision'; END IF;
END$$;
INSERT INTO public.notes(id,user_id,title,content,scheduled_date) VALUES
 ('bbbbbbbb-bbbb-4bbb-8bbb-000000000001','a1111111-1111-4111-8111-111111111111','QA FUTURE','QA_NOTE_FUTURE_BODY',current_date+30),
 ('bbbbbbbb-bbbb-4bbb-8bbb-000000000002','a1111111-1111-4111-8111-111111111111','QA PAST','QA_NOTE_PAST_BODY',current_date-30),
 ('bbbbbbbb-bbbb-4bbb-8bbb-000000000003','a1111111-1111-4111-8111-111111111111','QA NO DATE','QA_NOTE_IMMEDIATE_BODY',null);
INSERT INTO public.note_replies VALUES
 ('cccccccc-cccc-4ccc-8ccc-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-000000000001','a1111111-1111-4111-8111-111111111111','QA_REPLY_FUTURE'),
 ('cccccccc-cccc-4ccc-8ccc-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-000000000002','a2222222-2222-4222-8222-222222222222','QA_OLD_PARTNER_REPLY');
INSERT INTO public.note_reactions VALUES
 ('dddddddd-dddd-4ddd-8ddd-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-000000000001','a1111111-1111-4111-8111-111111111111','heart');
INSERT INTO public.note_attachments VALUES
 ('eeeeeeee-eeee-4eee-8eee-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-000000000001','a1111111-1111-4111-8111-111111111111','QA/future-file',NULL);
INSERT INTO public.time_capsules(id,user_id,title,content,open_at) VALUES
 ('ffffffff-ffff-4fff-8fff-000000000001','a1111111-1111-4111-8111-111111111111','QA SEALED','QA_FUTURE_SEALED_BODY',now()+interval '1 day'),
 ('ffffffff-ffff-4fff-8fff-000000000002','a1111111-1111-4111-8111-111111111111','QA DUE','QA_DUE_UNOPENED_BODY',now()-interval '1 day');
CREATE PUBLICATION supabase_realtime FOR TABLE public.notes,public.note_replies,public.note_reactions,public.note_attachments,public.time_capsules;
