-- 0003: вход только по коду семьи + закрытый канал для звонков.
--
-- Зачем. В 0001 любой человек со ссылкой на сайт мог войти анонимно под любым именем и стать «участником»:
-- профиль создавался автоматически, а политики RLS пускают всех, у кого есть профиль. То есть чат, фото и видео
-- семьи были открыты любому, кто нашёл адрес. Здесь вход проверяется кодом, который вы раздаёте родственникам.
--
-- Порядок:
--   1) выполните этот файл целиком;
--   2) задайте код ОДИН раз:  select public.set_family_invite('придумайте-длинный-код');
--   3) Dashboard → Realtime → Settings → выключите "Allow public access".
-- Пока код не задан, новые входы блокируются (так безопаснее, чем пускать всех).
-- Уже вошедшие устройства продолжают работать.

create extension if not exists pgcrypto with schema extensions;

-- ───────────── Код семьи (хранится только хеш) ─────────────

create table if not exists public.family_invite (
  id        boolean primary key default true check (id),  -- всегда одна строка
  code_hash text not null
);
alter table public.family_invite enable row level security;      -- политик нет: читать может только функция ниже
revoke all on public.family_invite from anon, authenticated;

create or replace function public.set_family_invite(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_code is null or char_length(btrim(p_code)) < 8 then
    raise exception 'family code must be at least 8 characters';
  end if;
  insert into public.family_invite (id, code_hash)
  values (true, extensions.crypt(btrim(p_code), extensions.gen_salt('bf')))
  on conflict (id) do update set code_hash = excluded.code_hash;
end $$;
revoke all on function public.set_family_invite(text) from public, anon, authenticated;

-- ───────────── Новый пользователь: профиль только при верном коде ─────────────

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_hash text;
  v_code text := btrim(coalesce(new.raw_user_meta_data->>'invite_code', ''));
begin
  select code_hash into v_hash from public.family_invite where id;
  if v_hash is null or extensions.crypt(v_code, v_hash) <> v_hash then
    raise exception 'invalid family invite code' using errcode = '28000';
  end if;

  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''),
                  split_part(new.email, '@', 1), 'Family'), 40)
  );
  insert into public.read_state (user_id) values (new.id);

  -- код не должен оставаться в данных пользователя (и попадать в его токен)
  update auth.users set raw_user_meta_data = raw_user_meta_data - 'invite_code' where id = new.id;
  return new;
end $$;

-- ───────────── Звонки: закрытый Realtime-канал ─────────────
-- Сигналы звонка (кто звонит, кто присоединился) больше не доступны по одному публичному ключу.
-- Клиент подключается с private: true (см. FamilyCall.tsx).

drop policy if exists "members receive family call signals" on realtime.messages;
drop policy if exists "members send family call signals" on realtime.messages;

create policy "members receive family call signals" on realtime.messages
  for select to authenticated
  using (
    public.is_member()
    and (select realtime.topic()) = 'family-call-room-v1'
    and realtime.messages.extension = 'broadcast'
  );

create policy "members send family call signals" on realtime.messages
  for insert to authenticated
  with check (
    public.is_member()
    and (select realtime.topic()) = 'family-call-room-v1'
    and realtime.messages.extension = 'broadcast'
  );
