-- Source recovery for the already-applied production migration 20261209064722.
-- Reconstructed from the live PostgreSQL catalog because the original SQL source
-- was absent from the repository. This definition supports clean local replay and
-- migration-history parity; production already records this version as applied.

create table public.rim_rin_feedback (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  conversation_id uuid,
  message_id uuid not null,
  rating smallint not null,
  reason text,
  response_excerpt text not null default ''::text,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint rim_rin_feedback_pkey primary key (id),
  constraint rim_rin_feedback_rating_check check (rating = any (array[-1, 1])),
  constraint rim_rin_feedback_reason_check check (reason is null or length(reason) <= 500),
  constraint rim_rin_feedback_response_excerpt_check check (length(response_excerpt) <= 3000),
  constraint rim_rin_feedback_user_id_fkey foreign key (user_id)
    references auth.users(id) on delete cascade,
  constraint rim_rin_feedback_user_id_message_id_key unique (user_id, message_id)
);

create index rim_rin_feedback_created_idx
  on public.rim_rin_feedback using btree (created_at desc);

alter table public.rim_rin_feedback enable row level security;

-- Feedback is accessed only through the authenticated RIN Edge Function's
-- service-role client. No direct anon/authenticated Data API access is granted.
revoke all on table public.rim_rin_feedback from public, anon, authenticated;
grant all privileges on table public.rim_rin_feedback to service_role;
