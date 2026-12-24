-- Семейный чат: схема, RLS, счётчик прочтений, Storage.
-- Создавайте проект Supabase в регионе "Central EU (Frankfurt) / eu-central-1".
-- В Authentication → Sign In / Providers: включите "Allow anonymous sign-ins".
-- Чат использует authenticated-RLS для анонимных сессий, имя хранится в профиле.

-- ───────────────────────── Таблицы ─────────────────────────

create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at   timestamptz not null default now()
);

create table public.messages (
  id                uuid primary key default gen_random_uuid(),
  -- seq: монотонный номер сообщения; по нему считаются прочтения
  seq               bigint generated always as identity unique,
  sender_id         uuid not null references public.profiles(id) on delete cascade,
  kind              text not null check (kind in ('text','voice','video_note','image','video')),
  body              text check (body is null or char_length(body) <= 4000),
  media_path        text,
  media_mime        text,
  media_bytes       bigint,
  media_duration_ms integer,
  media_name        text,
  created_at        timestamptz not null default now(),
  edited_at         timestamptz,
  constraint messages_shape check (
    (kind = 'text' and body is not null and char_length(btrim(body)) > 0 and media_path is null)
    or (kind <> 'text' and media_path is not null)
  )
);

-- Указатель прочтения: один ряд на участника ("прочитал всё до seq N").
-- Так в БД идёт одна запись на открытие чата, а не по строке на каждое сообщение.
create table public.read_state (
  user_id       uuid primary key references public.profiles(id) on delete cascade,
  last_read_seq bigint not null default 0,
  updated_at    timestamptz not null default now()
);

-- ───────────────────────── Новый пользователь ─────────────────────────

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''),
                  split_part(new.email, '@', 1), 'Family'), 40)
  );
  insert into public.read_state (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── Доступ ─────────────────────────

create or replace function public.is_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()))
$$;

revoke all on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated;

alter table public.profiles   enable row level security;
alter table public.messages   enable row level security;
alter table public.read_state enable row level security;

revoke all on public.profiles, public.messages, public.read_state from anon;

create policy "members read profiles" on public.profiles
  for select to authenticated using (public.is_member());
create policy "update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "members read messages" on public.messages
  for select to authenticated using (public.is_member());
create policy "send as yourself" on public.messages
  for insert to authenticated
  with check (public.is_member() and sender_id = (select auth.uid()));
create policy "edit own messages" on public.messages
  for update to authenticated
  using (sender_id = (select auth.uid()))
  with check (sender_id = (select auth.uid()));
create policy "delete own messages" on public.messages
  for delete to authenticated
  using (sender_id = (select auth.uid()));

create policy "members read read_state" on public.read_state
  for select to authenticated using (public.is_member());
-- Прямых insert/update/delete для read_state нет: меняется только через mark_read().

-- Редактировать можно только текст; edited_at ставит сервер.
create or replace function public.messages_guard_update()
returns trigger language plpgsql as $$
begin
  if (new.id, new.seq, new.sender_id, new.kind, new.media_path, new.media_mime,
      new.media_bytes, new.media_duration_ms, new.media_name, new.created_at)
     is distinct from
     (old.id, old.seq, old.sender_id, old.kind, old.media_path, old.media_mime,
      old.media_bytes, old.media_duration_ms, old.media_name, old.created_at)
  then
    raise exception 'only the message text can be edited';
  end if;
  if new.body is distinct from old.body then
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  return new;
end $$;

create trigger messages_guard_update
  before update on public.messages
  for each row execute function public.messages_guard_update();

-- ───────────────────────── Счётчик прочтений ─────────────────────────
-- Вызывается клиентом, когда сообщение реально видно на экране.
-- Указатель только растёт и не может уйти дальше последнего сообщения.
-- Лишних записей нет (where ... <), поэтому нет лишних Realtime-событий.

create or replace function public.mark_read(p_seq bigint)
returns void language sql security definer set search_path = '' as $$
  update public.read_state
     set last_read_seq = least(p_seq, coalesce((select max(seq) from public.messages), 0)),
         updated_at    = now()
   where user_id = (select auth.uid())
     and last_read_seq < least(p_seq, coalesce((select max(seq) from public.messages), 0));
$$;

revoke all on function public.mark_read(bigint) from public, anon;
grant execute on function public.mark_read(bigint) to authenticated;

-- Счётчик = сколько участников, КРОМЕ автора, прочитали сообщение.
-- Клиент считает то же самое локально по read_state (через Realtime);
-- view нужен для отчётов, push-уведомлений и тестов.
create view public.message_read_counts with (security_invoker = true) as
select m.id as message_id,
       count(r.user_id)::int as read_count
  from public.messages m
  left join public.read_state r
    on r.last_read_seq >= m.seq and r.user_id <> m.sender_id
 group by m.id;

-- ───────────────────────── Realtime ─────────────────────────

alter publication supabase_realtime add table public.messages, public.read_state, public.profiles;

-- ───────────────────────── Storage: оригиналы без сжатия ─────────────────────────
-- Приватный бакет. Файлы лежат как есть; доступ только по подписанным ссылкам.
-- Лимит 2 ГБ на файл; общий лимит проекта (Storage → Settings) должен быть не меньше
-- (больше 50 МБ — только на платном плане).

insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-media', 'chat-media', false, 2147483648)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy "members read chat media" on storage.objects
  for select to authenticated
  using (bucket_id = 'chat-media' and public.is_member());

create policy "members upload to own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-media'
    and public.is_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "delete own chat media" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'chat-media'
    and public.is_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
