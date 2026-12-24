-- 0004: семейная фотолента без отображения имён авторов.
-- Выполнить в Supabase SQL Editor после 0001 и при наличии 0003.

create table if not exists public.family_photos (
  id uuid primary key default gen_random_uuid(),
  uploader_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null unique,
  mime_type text not null check (mime_type like 'image/%'),
  created_at timestamptz not null default now()
);

create table if not exists public.family_photo_likes (
  photo_id uuid not null references public.family_photos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (photo_id, user_id)
);

create table if not exists public.family_photo_comments (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.family_photos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

alter table public.family_photos enable row level security;
alter table public.family_photo_likes enable row level security;
alter table public.family_photo_comments enable row level security;

revoke all on public.family_photos, public.family_photo_likes, public.family_photo_comments from anon;

create policy "members read family photos" on public.family_photos
  for select to authenticated using (public.is_member());
create policy "members upload family photos" on public.family_photos
  for insert to authenticated with check (public.is_member() and uploader_id = (select auth.uid()));
create policy "delete own family photos" on public.family_photos
  for delete to authenticated using (public.is_member() and uploader_id = (select auth.uid()));

create policy "members read photo likes" on public.family_photo_likes
  for select to authenticated using (public.is_member());
create policy "like as yourself" on public.family_photo_likes
  for insert to authenticated with check (public.is_member() and user_id = (select auth.uid()));
create policy "remove own like" on public.family_photo_likes
  for delete to authenticated using (public.is_member() and user_id = (select auth.uid()));

create policy "members read photo comments" on public.family_photo_comments
  for select to authenticated using (public.is_member());
create policy "comment as yourself" on public.family_photo_comments
  for insert to authenticated with check (public.is_member() and user_id = (select auth.uid()));
create policy "delete own photo comments" on public.family_photo_comments
  for delete to authenticated using (public.is_member() and user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit)
values ('family-photos', 'family-photos', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy "members read family photos storage" on storage.objects
  for select to authenticated using (bucket_id = 'family-photos' and public.is_member());
create policy "members upload family photos storage" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'family-photos' and public.is_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "delete own family photos storage" on storage.objects
  for delete to authenticated using (
    bucket_id = 'family-photos' and public.is_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

alter publication supabase_realtime add table public.family_photos, public.family_photo_likes, public.family_photo_comments;
