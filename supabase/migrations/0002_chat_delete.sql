-- Разрешаем участнику удалить только свои сообщения и файлы.
create policy "delete own messages" on public.messages
  for delete to authenticated
  using (sender_id = (select auth.uid()));

create policy "delete own chat media" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'chat-media'
    and public.is_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
