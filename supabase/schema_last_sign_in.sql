-- L2 Clan Cabinet — когда каждый пользователь клана последний раз входил на сайт.
-- Время входа хранится в auth.users (служебная схема — сайт её напрямую не видит). Эта функция отдаёт только
-- id + время последнего входа и только клан-лидеру (роль glavadmin) — для «Пульта КЛа» и «Админ-панель → Пользователи».
-- Без этого файла всё работает, просто не показывается «последний вход».
-- Выполнить в Supabase Dashboard → SQL Editor. Повторный запуск безопасен.

create or replace function public.clan_users_last_sign_in()
returns table (id uuid, last_sign_in_at timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.last_sign_in_at
  from auth.users u
  join public.profiles p on p.id = u.id
  where p.clan_id = public.current_clan_id()
    and public.current_role_key() = 'glavadmin'
$$;

revoke all on function public.clan_users_last_sign_in() from public, anon;
grant execute on function public.clan_users_last_sign_in() to authenticated;
