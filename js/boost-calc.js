// Единый расчёт «Процента буста» — один и тот же для «Проверки буста», «ДКП Соло», «ДКП Пати», «Групп» и «Моего кабинета».
// Раньше формула была скопирована в пять мест (в кабинете — упрощённая: без «всё или ничего» и без минимального %),
// и цифры расходились. Любое изменение правил — только здесь.
//
// Правила:
//  • в счёт идут только НЕ скрытые пункты (hidden); порядок — разделы по sort_order/названию, пункты по sort_order/названию;
//  • соседние пункты с merged_with_prev склеиваются в блок (не через границу раздела/подраздела); если у любого пункта
//    блока стоит merge_all_required — блок даёт баллы только когда отмечены ВСЕ его пункты, иначе 0;
//  • процент = набранные баллы / сумма весов всех видимых пунктов × 100;
//  • «Минимальный % буста» (Админ-панель → «ДКП», loot_split_settings.min_boost_percent) выдаётся, только если у человека
//    не отмечено НИ ОДНОГО видимого пункта. Хоть одна отметка — считается реальный процент, даже если он ниже минимума;
//  • отметки сопоставляются с человеком по ключу ника (L2Nick.key из js/nick-match.js): ник в «Группах» может быть
//    написан чуть иначе, чем в переписи (под которым буст сохранён), — человек от этого не теряет буст в ДКП Пати.
//
// Использование:
//   const m = L2Boost.create({ sections, items, values, minPercent });   // values — строки boost_member_values
//   m.percent(nick), m.score(nick), m.max(), m.minApplied(nick), m.has(nick, itemId), m.set(nick, itemId, on),
//   m.ordered(), m.groups(), m.groupScore(group, nick), m.isAllRequired(group), m.anyMarked(nick)
(function(global){
  "use strict";

  // поля boost_items, нужные для расчёта (страницы добавляют к ним свои — icon, subtitle и т.д.)
  const ITEM_FIELDS = "id, section_id, name, weight, sort_order, subgroup, hidden, merged_with_prev, merge_all_required";

  function key(nick){
    const s = String(nick == null ? "" : nick).trim();
    try{ if(global.L2Nick && typeof global.L2Nick.key === "function") return global.L2Nick.key(s) || s; }catch(e){}
    return s;
  }
  const byOrder = (a, b) => (a.sort_order || 0) - (b.sort_order || 0) || String(a.name || "").localeCompare(String(b.name || ""));

  function create(opts){
    opts = opts || {};
    let sections = (opts.sections || []).slice();
    let items = (opts.items || []).map(x => ({ ...x, weight: Number(x.weight) || 0 }));
    let minPercent = Number(opts.minPercent) || 0;
    const marks = new Map(); // ключ ника -> Set(item_id)

    function set(nick, itemId, on){
      const k = key(nick);
      if(on){ if(!marks.has(k)) marks.set(k, new Set()); marks.get(k).add(itemId); }
      else if(marks.has(k)) marks.get(k).delete(itemId);
    }
    function setValues(rows){
      marks.clear();
      (rows || []).forEach(r => { if(r && r.enabled !== false) set(r.nickname, r.item_id, true); });
    }
    setValues(opts.values);

    function has(nick, itemId){ const s = marks.get(key(nick)); return !!(s && s.has(itemId)); }
    function itemsOfSection(secId){ return items.filter(i => i.section_id === secId).sort(byOrder); }
    function ordered(){ return sections.slice().sort(byOrder).flatMap(s => itemsOfSection(s.id)).filter(i => !i.hidden); }
    function mergeGroupsOf(list){
      const out = [];
      list.forEach(item => {
        const prev = out[out.length - 1];
        const sameBlock = prev && prev[0].section_id === item.section_id && (prev[0].subgroup || "") === (item.subgroup || "");
        if(item.merged_with_prev && sameBlock) prev.push(item);
        else out.push([item]);
      });
      return out;
    }
    function isAllRequired(group){ return group.length > 1 && group.some(i => i.merge_all_required); }
    function groupScore(group, nick){
      const on = group.filter(i => has(nick, i.id));
      if(isAllRequired(group)) return on.length === group.length ? group.reduce((s, i) => s + i.weight, 0) : 0;
      return on.reduce((s, i) => s + i.weight, 0);
    }
    function max(){ return ordered().reduce((s, i) => s + i.weight, 0); }
    function score(nick){ return mergeGroupsOf(ordered()).reduce((s, g) => s + groupScore(g, nick), 0); }
    function anyMarked(nick){ return ordered().some(i => has(nick, i.id)); }
    function minApplied(nick){ return minPercent > 0 && !anyMarked(nick); }
    function percent(nick){
      if(minApplied(nick)) return minPercent;
      const mx = max();
      return mx > 0 ? (score(nick) / mx) * 100 : 0;
    }

    return {
      key, has, set, setValues, ordered, itemsOfSection, isAllRequired, groupScore, max, score, anyMarked, minApplied, percent,
      groups: () => mergeGroupsOf(ordered()),
      mergeGroups: mergeGroupsOf,
      setStructure(s, it){ sections = (s || []).slice(); items = (it || []).map(x => ({ ...x, weight: Number(x.weight) || 0 })); },
      setMinPercent(v){ minPercent = Number(v) || 0; },
      get minPercent(){ return minPercent; },
    };
  }

  global.L2Boost = { create, key, ITEM_FIELDS };
})(window);
