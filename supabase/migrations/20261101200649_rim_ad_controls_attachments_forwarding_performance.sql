-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create table if not exists public.rim_platform_settings (
  id boolean primary key default true check (id = true),
  ads_enabled boolean not null default true,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.rim_platform_settings enable row level security;
drop policy if exists rim_platform_settings_read_authenticated on public.rim_platform_settings;
create policy rim_platform_settings_read_authenticated on public.rim_platform_settings
 for select to authenticated using (true);
drop policy if exists rim_platform_settings_admin_update on public.rim_platform_settings;
create policy rim_platform_settings_admin_update on public.rim_platform_settings
 for update to authenticated
 using (exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and (r.role='superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)))
 with check (exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and (r.role='superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)));
insert into public.rim_platform_settings(id,ads_enabled) values(true,true) on conflict(id) do nothing;

alter table public.chat_messages
 add column if not exists forwarded_from_user_id uuid references public.profiles(id) on delete set null,
 add column if not exists forwarded_from_message_id uuid references public.chat_messages(id) on delete set null;

update storage.buckets
 set file_size_limit=52428800,
     allowed_mime_types=array[
       'image/jpeg','image/png','image/webp','image/gif',
       'video/mp4','video/webm','video/quicktime',
       'audio/mpeg','audio/mp4','audio/aac','audio/ogg','audio/wav','audio/webm',
       'application/pdf','text/plain','application/zip','application/x-zip-compressed',
       'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
       'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
       'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
       'application/octet-stream'
     ]
 where id='chat-files';

create index if not exists chat_messages_conversation_created_idx
 on public.chat_messages(conversation_id, created_at desc);
create index if not exists chat_message_attachments_message_idx
 on public.chat_message_attachments(message_id);
create index if not exists ad_campaigns_status_placement_created_idx
 on public.ad_campaigns(status, placement, created_at desc);
create index if not exists ad_campaign_targets_channel_campaign_idx
 on public.ad_campaign_targets(channel_id, campaign_id)
 where target_type='channel';
create index if not exists ad_events_campaign_created_idx
 on public.ad_events(campaign_id, created_at desc);
