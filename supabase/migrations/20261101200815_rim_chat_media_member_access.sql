-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

drop policy if exists rim_chat_files_conversation_member_read on storage.objects;
create policy rim_chat_files_conversation_member_read on storage.objects
 for select to authenticated
 using (
   bucket_id='chat-files'
   and exists (
     select 1
     from public.chat_messages m
     join public.chat_message_attachments a on a.message_id=m.id
     where a.storage_path=objects.name
       and public.app_is_conversation_member(m.conversation_id)
   )
 );
drop policy if exists rim_chat_images_conversation_member_read on storage.objects;
create policy rim_chat_images_conversation_member_read on storage.objects
 for select to authenticated
 using (
   bucket_id='chat-files'
   and exists (
     select 1
     from public.chat_messages m
     where m.image_path=objects.name
       and public.app_is_conversation_member(m.conversation_id)
   )
 );
create index if not exists chat_messages_forwarded_from_idx
 on public.chat_messages(forwarded_from_user_id)
 where forwarded_from_user_id is not null;
