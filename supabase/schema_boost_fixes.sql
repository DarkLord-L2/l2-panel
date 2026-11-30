-- L2 Clan Cabinet — «Проверка буста»: исправления 2026-11-30
-- Выполнить в Supabase Dashboard → SQL Editor (после schema_gear_check*.sql, schema_platform_admin.sql,
-- schema_owner_console.sql). Повторный запуск безопасен.

-- ---------- 1. Лидер пати может отмечать буст своей группе, даже если ник в «Группах» написан чуть иначе ----------
-- Раньше политика требовала ТОЧНОГО совпадения ника в clan_group_members и в boost_member_values (там — написание
-- из переписи). Если в «Группах» ник набран другим регистром или похожими буквами (кириллица/латиница, 0/O, l/I),
-- страница разрешала лидеру отметку, а база отказывала. Теперь сравниваем по «мягкому» ключу — та же схема,
-- что looseNick в разделах: нижний регистр, кириллица→латиница для похожих букв, 0→o, l→i, только буквы/цифры.
create or replace function public.l2_nick_key(p text)
returns text
language sql
immutable
as $$
  select regexp_replace(
    translate(lower(coalesce(p, '')), 'авекмнорстухё0l', 'abekmhopctyxeoi'),
    '[^a-zа-я0-9]', '', 'g')
$$;

drop policy if exists "boost_member_values_write_party_leader" on public.boost_member_values;
create policy "boost_member_values_write_party_leader" on public.boost_member_values for all
  using (
    clan_id = public.current_clan_id()
    and exists (
      select 1
      from public.clan_group_members cgm
      join public.clan_groups cg on cg.id = cgm.group_id
      join public.profiles p on p.id = auth.uid()
      where cg.id = p.party_id
        and cg.leader_nickname is not null
        and public.l2_nick_key(cg.leader_nickname) = public.l2_nick_key(p.nickname)
        and public.l2_nick_key(cgm.nickname) = public.l2_nick_key(boost_member_values.nickname)
        and public.l2_nick_key(boost_member_values.nickname) <> ''
    )
  )
  with check (
    clan_id = public.current_clan_id()
    and exists (
      select 1
      from public.clan_group_members cgm
      join public.clan_groups cg on cg.id = cgm.group_id
      join public.profiles p on p.id = auth.uid()
      where cg.id = p.party_id
        and cg.leader_nickname is not null
        and public.l2_nick_key(cg.leader_nickname) = public.l2_nick_key(p.nickname)
        and public.l2_nick_key(cgm.nickname) = public.l2_nick_key(boost_member_values.nickname)
        and public.l2_nick_key(boost_member_values.nickname) <> ''
    )
  );

-- ---------- 2. Вес пункта — только больше 0 ----------
-- 0 или отрицательный вес ломал процент (мог уйти ниже 0 или выше 100). not valid — старые строки не проверяются
-- (сейчас все веса положительные), но новые и изменённые — да.
alter table public.boost_items drop constraint if exists boost_items_weight_positive;
alter table public.boost_items add constraint boost_items_weight_positive check (weight > 0) not valid;

-- ---------- 3. Скриншоты разделов по классам — те же права, что у остальных таблиц буста ----------
-- Таблицу добавили после schema_platform_admin.sql, и её политики проверяли клан через profiles напрямую — то есть
-- без учёта блокировки клана/срока оплаты (current_clan_id). Приводим к общему виду.
drop policy if exists "boost_section_class_images_select" on public.boost_section_class_images;
create policy "boost_section_class_images_select" on public.boost_section_class_images for select
  using (clan_id = public.current_clan_id());

drop policy if exists "boost_section_class_images_write_admins" on public.boost_section_class_images;
create policy "boost_section_class_images_write_admins" on public.boost_section_class_images for all
  using (public.current_role_key() in ('glavadmin','admin') and clan_id = public.current_clan_id())
  with check (public.current_role_key() in ('glavadmin','admin') and clan_id = public.current_clan_id());
