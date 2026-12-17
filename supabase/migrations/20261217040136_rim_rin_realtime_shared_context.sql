alter table public.rim_rin_chat_consents
  add column if not exists background_read_enabled boolean not null default false;

create table if not exists public.rim_rin_shared_context (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  sender_id uuid not null,
  body text not null,
  message_created_at timestamptz not null,
  captured_at timestamptz not null default now(),
  unique (user_id, message_id),
  constraint rim_rin_shared_context_body_length check (char_length(body) between 1 and 12000)
);

create index if not exists rim_rin_shared_context_user_chat_time_idx
  on public.rim_rin_shared_context (user_id, conversation_id, message_created_at desc);

alter table public.rim_rin_shared_context enable row level security;
revoke all on table public.rim_rin_shared_context from public, anon, authenticated;
grant select, insert, update, delete on table public.rim_rin_shared_context to service_role;
