-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

alter table public.feed_posts add column if not exists title text not null default '';
alter table public.feed_posts add column if not exists content_format text not null default 'plain' check(content_format in ('plain','markdown','rich'));
alter table public.feed_posts add column if not exists language_code text not null default 'ru';
alter table public.feed_posts add column if not exists topic_ids uuid[] not null default '{}';
alter table public.feed_posts add column if not exists published_at timestamptz;
alter table public.feed_posts add column if not exists edited_version integer not null default 1;
alter table public.feed_posts add column if not exists is_pinned boolean not null default false;
alter table public.feed_posts add column if not exists content_labels text[] not null default '{}';
alter table public.feed_posts add column if not exists deleted_at timestamptz;
create index if not exists feed_posts_public_timeline_idx on public.feed_posts(published_at desc nulls last,id desc) where deleted_at is null and visibility='public';
create index if not exists feed_posts_author_timeline_idx on public.feed_posts(author_id,created_at desc,id desc);
create index if not exists feed_posts_topics_gin_idx on public.feed_posts using gin(topic_ids);
create table if not exists public.rim_feed_topics(id uuid primary key default gen_random_uuid(),slug text not null unique,parent_id uuid references public.rim_feed_topics(id) on delete set null,name_key text not null,description_key text,icon text,is_active boolean not null default true,sort_order integer not null default 0,created_at timestamptz not null default now());
create table if not exists public.rim_feed_post_topics(post_id uuid not null references public.feed_posts(id) on delete cascade,topic_id uuid not null references public.rim_feed_topics(id) on delete cascade,confidence numeric(5,4),source text not null default 'author' check(source in ('author','classifier','moderator')),created_at timestamptz not null default now(),primary key(post_id,topic_id));
create table if not exists public.rim_feed_post_media(id uuid primary key default gen_random_uuid(),post_id uuid not null references public.feed_posts(id) on delete cascade,owner_id uuid not null references auth.users(id) on delete cascade,storage_path text not null,media_type text not null check(media_type in ('image','video','audio','document')),mime_type text,byte_size bigint,width integer,height integer,duration_ms integer,alt_text text,sort_order integer not null default 0,created_at timestamptz not null default now());
create table if not exists public.rim_feed_post_saves(post_id uuid not null references public.feed_posts(id) on delete cascade,user_id uuid not null references auth.users(id) on delete cascade,collection_name text not null default 'saved',created_at timestamptz not null default now(),primary key(post_id,user_id));
create table if not exists public.rim_feed_post_views(id bigint generated always as identity primary key,post_id uuid not null references public.feed_posts(id) on delete cascade,viewer_id uuid references auth.users(id) on delete set null,anonymous_key_hash text,viewed_at timestamptz not null default now(),dwell_ms integer not null default 0 check(dwell_ms>=0),source text not null default 'home',check(viewer_id is not null or anonymous_key_hash is not null));
create table if not exists public.rim_feed_post_reactions(post_id uuid not null references public.feed_posts(id) on delete cascade,user_id uuid not null references auth.users(id) on delete cascade,reaction text not null,created_at timestamptz not null default now(),primary key(post_id,user_id));
create table if not exists public.rim_feed_post_reposts(id uuid primary key default gen_random_uuid(),post_id uuid not null references public.feed_posts(id) on delete cascade,user_id uuid not null references auth.users(id) on delete cascade,commentary text not null default '',created_at timestamptz not null default now(),unique(post_id,user_id));
create table if not exists public.rim_feed_post_reports(id uuid primary key default gen_random_uuid(),post_id uuid not null references public.feed_posts(id) on delete cascade,reporter_id uuid not null references auth.users(id) on delete cascade,reason text not null,details text not null default '',status text not null default 'open' check(status in ('open','reviewing','resolved','rejected')),created_at timestamptz not null default now(),unique(post_id,reporter_id));
create table if not exists public.rim_feed_post_drafts(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,title text not null default '',body text not null default '',media_manifest jsonb not null default '[]'::jsonb,visibility text not null default 'public',language_code text not null default 'ru',updated_at timestamptz not null default now());
create table if not exists public.rim_feed_post_schedule(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,post_id uuid references public.feed_posts(id) on delete set null,payload jsonb not null,publish_at timestamptz not null,status text not null default 'queued' check(status in ('queued','publishing','published','cancelled','failed')),created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create table if not exists public.rim_feed_hashtags(id uuid primary key default gen_random_uuid(),normalized_tag text not null unique,display_tag text not null,post_count bigint not null default 0,created_at timestamptz not null default now());
create table if not exists public.rim_feed_post_hashtags(post_id uuid not null references public.feed_posts(id) on delete cascade,hashtag_id uuid not null references public.rim_feed_hashtags(id) on delete cascade,primary key(post_id,hashtag_id));
create table if not exists public.rim_feed_post_mentions(post_id uuid not null references public.feed_posts(id) on delete cascade,mentioned_user_id uuid not null references auth.users(id) on delete cascade,created_at timestamptz not null default now(),primary key(post_id,mentioned_user_id));
create index if not exists rim_feed_post_topics_topic_idx on public.rim_feed_post_topics(topic_id,post_id);
create index if not exists rim_feed_media_post_idx on public.rim_feed_post_media(post_id,sort_order);
create index if not exists rim_feed_saves_user_idx on public.rim_feed_post_saves(user_id,created_at desc);
create index if not exists rim_feed_views_post_idx on public.rim_feed_post_views(post_id,viewed_at desc);
create index if not exists rim_feed_reactions_post_idx on public.rim_feed_post_reactions(post_id,reaction);
create index if not exists rim_feed_schedule_due_idx on public.rim_feed_post_schedule(publish_at) where status='queued';
