-- L2 Clan Cabinet — стиль интерфейса «Хром» (js/theme-chrome.css) вместо удалённого «Строгого» (minimal).
-- Выполнить в Supabase Dashboard → SQL Editor (после schema_ui_style.sql). Повторный запуск безопасен.
-- Разрешённые значения теперь: 'default' / 'chrome'. Кланы, у которых был «Строгий», переводятся на «Хром».

update public.clans set ui_style = 'chrome' where ui_style = 'minimal';

create or replace function public.update_clan_ui_style(p_style text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.current_role_key() <> 'glavadmin' then
    raise exception 'forbidden';
  end if;
  if p_style not in ('default', 'chrome') then
    raise exception 'unknown style';
  end if;

  update public.clans
  set ui_style = p_style
  where id = public.current_clan_id();
end;
$$;

grant execute on function public.update_clan_ui_style(text) to authenticated;
