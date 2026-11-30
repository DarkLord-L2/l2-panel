// «Конструктор буста» — настройка разделов и пунктов «Проверки буста» в отдельном окне во весь экран.
// План/дизайн: docs/superpowers/plans/2026-11-30-boost-builder.md
//
// Слева — дерево (разделы → пункты → подзаголовки; наборы пунктов — скобкой). Справа — настройки выбранного
// простыми вопросами: главное сверху, редкое свёрнуто в «Ещё»; справа закреплён предпросмотр «как увидит участник»
// и «как выглядит в таблице». Всё сохраняется само (без кнопки «Сохранить»).
//
// Слова интерфейса ↔ данные (логика та же, что была — boost_sections / boost_items / boost_class_values /
// boost_section_class_images, расчёт — js/boost-calc.js):
//   «Сколько баллов даёт»            → boost_items.weight
//   «Подсказка под названием»        → boost_items.subtitle
//   «Одинаковый для всех классов?»   → нет = boost_items.per_class + строки boost_class_values (название/картинка/подсказка
//                                       по классу); да = per_class false и строк по классам нет
//   «Набор»                          → соседние пункты с merged_with_prev; «только целиком» = merge_all_required на всех
//   «Учитывать в проверке» (выкл)    → boost_items.hidden
//   «Подзаголовок»                   → boost_items.subgroup; «Широкая карточка» → full_width
//
//   L2BoostBuilder.open({ db, clanId, focusItemId?, onClose?(changed) })
(function(global){
  "use strict";

  const T = (k, ru) => (global.L2I18n ? global.L2I18n.t("gearCheck.b." + k, ru) : ru);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  const BLANK = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='34' height='34'></svg>";
  const safeImg = (u, fb) => (global.l2SafeImg ? global.l2SafeImg(u, fb) : (u || fb || ""));
  const classIcon = (n) => (global.L2_CLASS_ICON && n) ? global.L2_CLASS_ICON(n) : null;
  const byOrder = (a, b) => (a.sort_order || 0) - (b.sort_order || 0) || String(a.name || "").localeCompare(String(b.name || ""));
  const fmtW = (w) => String(Math.round(Number(w) * 100) / 100);
  // классы — по ролям (танки, хилы, баф, маги, саммонеры, ближний бой, кинжалы, лучники; js/classes.js), а не по алфавиту
  const sortClasses = (names) => global.L2_SORT_CLASSES ? global.L2_SORT_CLASSES(names) : [...names].sort((a, b) => a.localeCompare(b));
  const groupOf = (n) => (global.L2_CLASS_GROUP_OF ? global.L2_CLASS_GROUP_OF(n) : null);
  const groupLabel = (g) => g ? `${g.emoji} ${T("grp_" + g.key, g.label)}` : T("grpOther", "Другие");
  // <option>-ы классов, разложенные по ролям в <optgroup>
  function classOptions(names, selected){
    let h = "", cur;
    sortClasses(names).forEach(c => {
      const g = groupOf(c), key = g ? g.key : "_";
      if(key !== cur){ if(cur !== undefined) h += "</optgroup>"; h += `<optgroup label="${esc(groupLabel(g))}">`; cur = key; }
      h += `<option${c === selected ? " selected" : ""}>${esc(c)}</option>`;
    });
    return h + (cur !== undefined ? "</optgroup>" : "");
  }
  // строки таблицы по классам с подзаголовком роли перед каждой группой
  function withGroupHeaders(names, rowHtml, cols){
    let h = "", cur;
    sortClasses(names).forEach(c => {
      const g = groupOf(c), key = g ? g.key : "_";
      if(key !== cur){ h += `<tr class="bb-grp"><td colspan="${cols}">${esc(groupLabel(g))}</td></tr>`; cur = key; }
      h += rowHtml(c);
    });
    return h;
  }

  // ---------- картинки: те же размеры, что раньше в gear-check.html ----------
  function downscale(file, maxSize, mime, quality){
    return new Promise((resolve, reject) => {
      const img = new Image(), reader = new FileReader();
      reader.onload = () => { img.src = reader.result; };
      reader.onerror = reject;
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        c.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL(mime || "image/png", quality));
      };
      img.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  const ICON = [96, "image/png"], SHOT = [1400, "image/jpeg", 0.82];
  function pickImage(spec){
    return new Promise(res => {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = "image/*";
      inp.onchange = async () => { const f = inp.files && inp.files[0]; res(f ? await downscale(f, ...spec) : null); };
      inp.click();
    });
  }
  async function pastedImage(e, spec){
    const it = [...((e.clipboardData && e.clipboardData.items) || [])].find(i => i.type && i.type.startsWith("image/"));
    if(!it) return null;
    e.preventDefault();
    return downscale(it.getAsFile(), ...spec);
  }
  function debounce(fn, ms){ let t = 0; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.flush = (...a) => { clearTimeout(t); fn(...a); }; return f; }

  // ---------- стили (переменные темы — работает и в «Обычном», и в «Хроме») ----------
  const STYLE = `
  .bb-overlay{ position:fixed; inset:0; z-index:1200; background: var(--bg); display:flex; flex-direction:column; color: var(--text); }
  .bb-head{ display:flex; align-items:center; gap:12px; padding:12px 18px; border-bottom:1px solid var(--border); flex:none; flex-wrap:wrap; }
  .bb-head h2{ margin:0; font-size:17px; }
  /* кнопки — сразу после заголовка, не у правого края: там поверх страницы висит виджет профиля оболочки */
  .bb-head .bb-actions{ display:flex; gap:8px; order:1; }
  .bb-head .bb-sum{ order:2; color: var(--text-dim); font-size:12.5px; }
  .bb-body{ flex:1; min-height:0; display:grid; grid-template-columns: 320px minmax(0,1fr); }
  .bb-tree{ border-right:1px solid var(--border); overflow:auto; padding:10px 8px 24px; background: var(--panel); }
  .bb-tree input[type=search]{ width:100%; margin:0 0 8px; }
  .bb-sec{ display:flex; align-items:center; gap:6px; padding:7px 8px; border-radius:6px; cursor:pointer; font-weight:600; font-size:13px; margin-top:6px; }
  .bb-sec .car{ width:14px; color: var(--text-dim); flex:none; text-align:center; }
  .bb-sec .w{ margin-left:auto; color: var(--text-dim); font-weight:500; font-size:12px; font-variant-numeric: tabular-nums; }
  .bb-sg{ padding:6px 8px 2px 30px; font-size:11px; letter-spacing:.06em; text-transform:uppercase; color: var(--text-dim); }
  .bb-item{ display:flex; align-items:center; gap:7px; padding:5px 8px 5px 28px; border-radius:6px; cursor:pointer; font-size:13px; }
  .bb-item img{ width:20px; height:20px; border-radius:4px; object-fit:cover; flex:none; background: var(--panel-2); }
  .bb-item .nm{ min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .bb-item .w{ margin-left:auto; color: var(--text-dim); font-size:12px; font-variant-numeric: tabular-nums; flex:none; }
  .bb-item.is-hidden .nm, .bb-item.is-hidden img{ opacity:.45; }
  .bb-sec:hover, .bb-item:hover{ background: rgba(255,255,255,.04); }
  .bb-sec.sel, .bb-item.sel{ background: var(--accent-soft); box-shadow: inset 2px 0 0 var(--gold); }
  .bb-chain{ margin-left:22px; border-left:2px solid var(--accent-line); }
  .bb-chain .bb-item{ padding-left:8px; }
  .bb-chain.all{ border-left-style:double; border-left-width:3px; }
  .bb-chip{ flex:none; font-size:10px; line-height:15px; padding:0 5px; border-radius:8px; border:1px solid var(--border-lit); color: var(--text-dim); }
  .bb-add{ padding:5px 8px 5px 28px; font-size:12.5px; color: var(--text-dim); cursor:pointer; border-radius:6px; }
  .bb-add:hover{ color: var(--text); background: rgba(255,255,255,.04); }
  .bb-legend{ margin:16px 6px 0; padding-top:10px; border-top:1px solid var(--border); font-size:11.5px; color: var(--text-dim); line-height:1.7; }
  .bb-legend i{ display:inline-block; width:0; height:12px; border-left:2px solid var(--accent-line); margin:0 6px -2px 2px; }
  .bb-legend i.all{ border-left:3px double var(--accent-line); }
  .bb-edit{ overflow:auto; padding:18px 22px 40px; }
  .bb-page{ display:grid; grid-template-columns: minmax(0, 780px) minmax(240px, 300px); gap:22px; align-items:start; }
  .bb-form{ display:flex; flex-direction:column; gap:14px; min-width:0; }
  .bb-aside{ position:sticky; top:0; display:flex; flex-direction:column; gap:12px; }
  .bb-status{ font-size:12px; color: var(--text-dim); min-height:16px; }
  .bb-status.ok{ color: var(--ok); } .bb-status.err{ color: var(--danger-lit); }
  .bb-q{ border:1px solid var(--border); border-radius: var(--radius); padding:12px 14px; background: var(--panel); }
  .bb-q > .t{ font-size:13.5px; font-weight:600; margin:0 0 4px; }
  .bb-q > .d{ font-size:12px; color: var(--text-dim); margin:0 0 10px; line-height:1.5; }
  .bb-q label.r{ display:flex; align-items:flex-start; gap:8px; font-size:13px; margin:6px 0; cursor:pointer; line-height:1.4; }
  .bb-q label.r input{ margin-top:3px; flex:none; }
  .bb-q label.r small{ display:block; color: var(--text-dim); font-size:12px; }
  .bb-namerow{ display:flex; gap:12px; align-items:center; }
  .bb-namerow input{ flex:1; min-width:0; font-size:15px; font-weight:600; }
  .bb-icon{ width:56px; height:56px; border-radius:8px; border:1px dashed var(--border-lit); background: var(--panel-2); display:flex; align-items:center; justify-content:center; cursor:pointer; flex:none; outline:none; }
  .bb-icon:focus{ border-color: var(--gold); }
  .bb-icon img{ width:100%; height:100%; object-fit:cover; border-radius:7px; }
  .bb-icon .ph{ font-size:10px; color: var(--text-dim); text-align:center; line-height:1.2; padding:2px; }
  .bb-weightrow{ display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .bb-weightrow input{ width:90px; }
  .bb-weightrow .eq{ font-size:12.5px; color: var(--text-dim); }
  .bb-toggle{ display:flex; align-items:center; gap:10px; font-size:13px; cursor:pointer; }
  .bb-set{ display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:4px 0 8px; }
  .bb-set .m{ display:inline-flex; align-items:center; gap:6px; padding:3px 9px 3px 4px; border-radius:14px; border:1px solid var(--border-lit); font-size:12.5px; background: var(--panel-2); }
  .bb-set .m.me{ border-color: var(--gold); }
  .bb-set .m img{ width:18px; height:18px; border-radius:50%; object-fit:cover; }
  .bb-set .plus{ color: var(--text-dim); }
  .bb-btnrow{ display:flex; flex-wrap:wrap; gap:8px; margin-top:6px; }
  .bb-cls{ width:100%; border-collapse:collapse; font-size:13px; font-family: inherit; }
  .bb-cls th{ text-align:left; font-size:11px; color: var(--text-dim); font-weight:600; padding:4px 6px; text-transform:none; letter-spacing:0; }
  .bb-cls td{ padding:4px 6px; border-top:1px solid var(--border); vertical-align:middle; }
  .bb-cls td.c{ white-space:nowrap; }
  .bb-cls tr.bb-grp td{ border-top:none; padding:12px 6px 4px; font-size:11.5px; font-weight:600; color: var(--text-dim); letter-spacing:.04em; }
  .bb-cls td.c img{ width:20px; height:20px; border-radius:4px; vertical-align:middle; margin-right:6px; }
  .bb-cls input[type=text]{ width:100%; min-width:90px; }
  .bb-cls .bb-icon{ width:34px; height:34px; }
  .bb-cls .x{ background:none; border:none; color: var(--text-dim); cursor:pointer; font-size:15px; }
  .bb-cls .x:hover{ color: var(--danger-lit); }
  .bb-tools{ display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; }
  .bb-tools select{ min-width:180px; }
  details.bb-more{ border:1px solid var(--border); border-radius: var(--radius); background: var(--panel); }
  details.bb-more > summary{ cursor:pointer; padding:11px 14px; font-size:13px; font-weight:600; list-style:none; }
  details.bb-more > summary::-webkit-details-marker{ display:none; }
  details.bb-more > summary::before{ content:"▸ "; color: var(--text-dim); }
  details.bb-more[open] > summary::before{ content:"▾ "; }
  details.bb-more .in{ padding:0 14px 12px; display:flex; flex-direction:column; gap:12px; }
  .bb-field{ display:flex; flex-direction:column; gap:5px; }
  .bb-field > span{ font-size:12.5px; font-weight:600; }
  .bb-field > small{ font-size:12px; color: var(--text-dim); }
  .bb-card{ border:1px solid var(--border); border-radius: var(--radius); padding:12px; background: var(--panel); }
  .bb-card h4{ margin:0 0 8px; font-size:12px; color: var(--text-dim); font-weight:600; text-transform:uppercase; letter-spacing:.06em; }
  .bb-prev{ display:flex; align-items:center; gap:10px; padding:9px 12px; border:1px solid var(--border); border-radius:8px; background: var(--panel-2); }
  .bb-prev img{ width:34px; height:34px; border-radius:6px; object-fit:cover; }
  .bb-prev .nm{ font-weight:600; font-size:13px; }
  .bb-prev .sub{ font-size:11.5px; color: var(--text-dim); }
  .bb-prev .tg{ margin-left:auto; width:30px; height:16px; border-radius:8px; background: var(--ok); position:relative; flex:none; }
  .bb-prev .tg::after{ content:""; position:absolute; right:2px; top:2px; width:12px; height:12px; border-radius:50%; background:#fff; }
  .bb-prev + .bb-prev{ margin-top:6px; }
  .bb-col{ border:1px solid var(--border); border-radius:8px; padding:8px; text-align:center; font-size:12px; background: var(--panel-2); }
  .bb-col .ics{ display:flex; justify-content:center; gap:3px; align-items:center; }
  .bb-col .ics img{ width:26px; height:26px; border-radius:5px; }
  .bb-col .wt{ display:inline-block; margin-left:4px; padding:0 5px; border-radius:7px; background: var(--accent-soft); font-size:11px; }
  .bb-col .nm{ margin-top:4px; }
  .bb-hint{ font-size:12px; color: var(--text-dim); line-height:1.5; }
  .bb-foot{ display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .bb-shot{ border:1px dashed var(--border-lit); border-radius:8px; min-height:90px; display:flex; align-items:center; justify-content:center; padding:8px; cursor:pointer; outline:none; color: var(--text-dim); font-size:12px; text-align:center; }
  .bb-shot:focus{ border-color: var(--gold); }
  .bb-shot img{ max-width:100%; max-height:200px; border-radius:6px; }
  .bb-empty{ color: var(--text-dim); font-size:13px; padding:30px 0; }
  .bb-mini{ padding:3px 9px; font-size:12px; }
  @media (max-width:1250px){ .bb-page{ grid-template-columns: minmax(0,1fr); } .bb-aside{ position:static; } }
  @media (max-width:800px){
    .bb-body{ grid-template-columns: 1fr; grid-template-rows: 38vh minmax(0,1fr); }
    .bb-tree{ border-right:none; border-bottom:1px solid var(--border); }
    .bb-edit{ padding:14px; }
  }`;
  function injectCss(){
    if(document.getElementById("bbCss")) return;
    const s = document.createElement("style"); s.id = "bbCss"; s.textContent = STYLE;
    document.head.appendChild(s);
  }

  // ======================================================================================
  function open(opts){
    injectCss();
    const db = opts.db, clanId = opts.clanId;
    let sections = [], items = [];
    let cv = new Map();      // `${item_id}|${class}` -> { name, value_text, icon }
    let secImgs = new Map(); // `${section_id}|${class}` -> image
    let memberClassNames = new Set();
    let sel = null;          // { type: "item"|"section", id }
    let changed = false, query = "", prevCls = "";
    let pendingClasses = new Set(); // классы, добавленные в таблицу, но ещё ничего не заполнено (в базу не пишутся)
    const diffOpen = new Set();     // пункты, где выбрали «у разных классов своё», но ещё не заполнили ни одного класса
    const collapsed = new Set();

    const ov = document.createElement("div");
    ov.className = "bb-overlay";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.innerHTML =
      `<div class="bb-head"><h2>⚙ ${esc(T("title", "Конструктор буста"))}</h2><span class="bb-sum" id="bbSum"></span>` +
      `<div class="bb-actions"><button class="btn" id="bbAddSec">+ ${esc(T("addSection", "Раздел"))}</button>` +
      `<button class="btn btn-primary" id="bbDone">${esc(T("done", "Готово"))}</button></div></div>` +
      `<div class="bb-body"><div class="bb-tree" id="bbTree"></div><div class="bb-edit" id="bbEdit"></div></div>`;
    document.body.appendChild(ov);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const $ = (id) => ov.querySelector("#" + id);

    function onKey(e){
      if(e.key !== "Escape") return;
      const a = document.activeElement;
      if(a && ov.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)){ a.blur(); return; } // Esc в поле — просто выйти из поля
      close();
    }
    document.addEventListener("keydown", onKey);
    $("bbDone").addEventListener("click", close);
    $("bbAddSec").addEventListener("click", addSection);

    let flushers = []; // отложенные автосохранения полей — дописать перед закрытием/сменой выбора
    function flushAll(){ const f = flushers; flushers = []; f.forEach(fn => { try{ fn(); }catch(e){} }); }
    function close(){
      flushAll();
      document.removeEventListener("keydown", onKey);
      setTimeout(() => {
        ov.remove();
        document.body.style.overflow = prevOverflow;
        if(opts.onClose) opts.onClose(changed);
      }, 400); // дать отложенным сохранениям уйти
    }

    let lastStatus = null; // последняя надпись «Сохранено/ошибка» — переживает перерисовку редактора (на 5 секунд)
    function status(kind, text){
      lastStatus = { kind, text, at: Date.now() };
      const el = ov.querySelector("#bbStatus");
      if(!el) return;
      el.className = "bb-status" + (kind ? " " + kind : "");
      el.textContent = text;
    }
    async function run(promise){
      status("", T("saving", "Сохраняю…"));
      const r = await promise;
      if(r && r.error){ status("err", T("saveFailed", "Не удалось сохранить: ") + r.error.message); throw r.error; }
      changed = true;
      status("ok", T("savedAuto", "✓ Сохранено"));
      return r;
    }

    // ---------- данные ----------
    async function load(){
      const [s, it, c, si, mc] = await Promise.all([
        db.from("boost_sections").select("id, name, sort_order, reference_image").order("sort_order"),
        db.from("boost_items").select("id, section_id, name, icon, weight, sort_order, subtitle, per_class, full_width, subgroup, hidden, merged_with_prev, merge_all_required").order("sort_order"),
        db.from("boost_class_values").select("item_id, class_name, value_text, name, icon"),
        db.from("boost_section_class_images").select("section_id, class_name, image"),
        db.from("member_classes").select("class_name"),
      ]);
      const err = [s, it].find(r => r.error);
      if(err) throw err.error;
      sections = (s.data || []).slice().sort(byOrder);
      items = (it.data || []).map(x => ({ ...x, weight: Number(x.weight) }));
      cv = new Map(); (c.data || []).forEach(r => cv.set(r.item_id + "|" + r.class_name, { name: r.name || "", value_text: r.value_text || "", icon: r.icon || "" }));
      secImgs = new Map(); (si.data || []).forEach(r => secImgs.set(r.section_id + "|" + r.class_name, r.image));
      memberClassNames = new Set((mc.data || []).map(r => r.class_name).filter(Boolean));
    }
    const itemById = (id) => items.find(i => i.id === id);
    const secById = (id) => sections.find(s => s.id === id);
    const itemsOf = (secId) => items.filter(i => i.section_id === secId).sort(byOrder);
    const listOf = (secId, sg) => itemsOf(secId).filter(i => (i.subgroup || "") === (sg || ""));
    function subgroupsOf(secId){
      const out = [];
      itemsOf(secId).forEach(i => { if(i.subgroup && !out.includes(i.subgroup)) out.push(i.subgroup); });
      return out;
    }
    function blocksOf(list){
      const out = [];
      list.forEach(i => { if(i.merged_with_prev && out.length) out[out.length - 1].push(i); else out.push([i]); });
      return out;
    }
    const blockOf = (it) => blocksOf(listOf(it.section_id, it.subgroup)).find(b => b.some(i => i.id === it.id)) || [it];
    const maxWeight = () => items.filter(i => !i.hidden).reduce((s, i) => s + i.weight, 0);
    const classRowsOf = (itemId) => { const m = new Map(); cv.forEach((v, k) => { const [iid, cls] = k.split("|"); if(iid === itemId) m.set(cls, v); }); return m; };
    function allClasses(){
      const set = new Set((global.L2_CLASSES || []).map(c => c.name));
      memberClassNames.forEach(c => set.add(c));
      cv.forEach((_, k) => set.add(k.split("|")[1]));
      secImgs.forEach((_, k) => set.add(k.split("|")[1]));
      return sortClasses([...set].filter(Boolean));
    }
    // записать порядок раздела как в дереве: без подзаголовка, потом подзаголовки; replaceList — новый порядок одного списка
    async function writeSectionOrder(secId, sg, replaceList){
      const sg0 = sg || "";
      const full = [
        ...(sg0 ? listOf(secId, "") : (replaceList || listOf(secId, ""))),
        ...subgroupsOf(secId).flatMap(s => s === sg0 && replaceList ? replaceList : listOf(secId, s)),
      ];
      const rows = full.map((it, i) => ({ it, so: i * 10 })).filter(r => r.it.sort_order !== r.so);
      const res = await Promise.all(rows.map(r => db.from("boost_items").update({ sort_order: r.so }).eq("id", r.it.id)));
      const bad = res.find(r => r.error); if(bad) throw bad.error;
      rows.forEach(r => { r.it.sort_order = r.so; });
    }
    async function patchItem(it, patch){
      await run(db.from("boost_items").update(patch).eq("id", it.id));
      Object.assign(it, patch);
    }

    // ---------- дерево ----------
    function renderSummary(){
      const visible = items.filter(i => !i.hidden).length;
      $("bbSum").textContent = T("summary", "{s} разделов · {n} пунктов (скрыто {h}) · максимум {m} баллов")
        .replace("{s}", sections.length).replace("{n}", items.length).replace("{h}", items.length - visible).replace("{m}", fmtW(maxWeight()));
    }
    function itemRow(i){
      const chips = [];
      if(i.per_class || classRowsOf(i.id).size) chips.push(`<span class="bb-chip" title="${esc(T("chipClassTitle", "У разных классов своё"))}">${esc(T("chipClass", "классы"))}</span>`);
      if(i.hidden) chips.push(`<span class="bb-chip">${esc(T("chipHidden", "не считается"))}</span>`);
      const on = sel && sel.type === "item" && sel.id === i.id;
      return `<div class="bb-item${on ? " sel" : ""}${i.hidden ? " is-hidden" : ""}" data-item="${esc(i.id)}">` +
        `<img src="${safeImg(i.icon, BLANK)}" alt="" /><span class="nm">${esc(i.name)}</span>${chips.join("")}<span class="w">${fmtW(i.weight)}</span></div>`;
    }
    function blocksHtml(list){
      return blocksOf(list).map(b => {
        if(b.length === 1) return itemRow(b[0]);
        const all = b.some(i => i.merge_all_required);
        const title = all ? T("chainAllTitle", "Набор: баллы только если отмечено всё") : T("chainTitle", "Набор: баллы за каждый отмеченный");
        return `<div class="bb-chain${all ? " all" : ""}" title="${esc(title)}">${b.map(itemRow).join("")}</div>`;
      }).join("");
    }
    function renderTree(){
      renderSummary();
      const tree = $("bbTree");
      const q = query.trim().toLowerCase();
      let h = `<input type="search" id="bbSearch" placeholder="${esc(T("search", "Найти пункт или раздел"))}" value="${esc(query)}" />`;
      if(!sections.length) h += `<p class="bb-empty">${esc(T("noSections", "Разделов пока нет. Нажмите «+ Раздел» вверху."))}</p>`;
      sections.forEach(sec => {
        const secItems = itemsOf(sec.id);
        const matchSec = !q || sec.name.toLowerCase().includes(q);
        const matchItems = q ? secItems.filter(i => i.name.toLowerCase().includes(q)) : secItems;
        if(q && !matchSec && !matchItems.length) return;
        const open = q ? true : !collapsed.has(sec.id);
        const sum = secItems.filter(i => !i.hidden).reduce((s, i) => s + i.weight, 0);
        const on = sel && sel.type === "section" && sel.id === sec.id;
        h += `<div class="bb-sec${on ? " sel" : ""}" data-sec="${esc(sec.id)}"><span class="car" data-toggle="${esc(sec.id)}">${open ? "▾" : "▸"}</span>` +
             `<span>${esc(sec.name)}</span><span class="w" title="${esc(T("secWTitle", "баллы · пунктов"))}">${fmtW(sum)} · ${secItems.length}</span></div>`;
        if(!open) return;
        if(q && !matchSec){ h += matchItems.map(itemRow).join(""); return; }
        h += blocksHtml(listOf(sec.id, ""));
        subgroupsOf(sec.id).forEach(sg => { h += `<div class="bb-sg">${esc(sg)}</div>` + blocksHtml(listOf(sec.id, sg)); });
        h += `<div class="bb-add" data-add="${esc(sec.id)}">+ ${esc(T("addItem", "Пункт"))}</div>`;
      });
      h += `<div class="bb-legend">${esc(T("legendW", "Число справа — сколько баллов даёт пункт."))}<br>` +
           `<i></i>${esc(T("legendSet", "набор: баллы за каждый отмеченный"))}<br>` +
           `<i class="all"></i>${esc(T("legendSetAll", "набор: баллы, только если отмечено всё"))}</div>`;
      tree.innerHTML = h;
      const s = $("bbSearch");
      s.addEventListener("input", () => { query = s.value; const pos = s.selectionStart; renderTree(); const n = $("bbSearch"); n.focus(); n.setSelectionRange(pos, pos); });
      tree.querySelectorAll("[data-toggle]").forEach(el => el.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = el.dataset.toggle;
        collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id);
        renderTree();
      }));
      tree.querySelectorAll("[data-sec]").forEach(el => el.addEventListener("click", () => select({ type: "section", id: el.dataset.sec })));
      tree.querySelectorAll("[data-item]").forEach(el => el.addEventListener("click", () => select({ type: "item", id: el.dataset.item })));
      tree.querySelectorAll("[data-add]").forEach(el => el.addEventListener("click", () => addItem(el.dataset.add)));
      const selEl = tree.querySelector(".sel");
      if(selEl && selEl.scrollIntoView) selEl.scrollIntoView({ block: "nearest" });
    }

    function select(next){
      flushAll();
      sel = next;
      pendingClasses = new Set();
      renderTree();
      renderEditor();
    }
    function refresh(){ const st = $("bbEdit").scrollTop; renderTree(); renderEditor(); $("bbEdit").scrollTop = st; }

    // ---------- структура ----------
    async function addSection(){
      flushAll();
      const name = prompt(T("sectionNamePrompt", "Название раздела:"));
      if(!name || !name.trim()) return;
      const sort = sections.length ? Math.max(...sections.map(s => s.sort_order || 0)) + 10 : 0;
      const { data, error } = await db.from("boost_sections").insert({ clan_id: clanId, name: name.trim(), sort_order: sort }).select("id").single();
      if(error){ alert(error.message); return; }
      changed = true;
      await load();
      select({ type: "section", id: data.id });
    }
    async function addItem(secId){
      flushAll();
      const list = itemsOf(secId);
      const sort = list.length ? Math.max(...list.map(i => i.sort_order || 0)) + 10 : 0;
      const { data, error } = await db.from("boost_items").insert({
        clan_id: clanId, section_id: secId, name: T("newItemName", "Новый пункт"), weight: 1, sort_order: sort,
      }).select("id").single();
      if(error){ alert(error.message); return; }
      changed = true;
      collapsed.delete(secId);
      await load();
      select({ type: "item", id: data.id });
      const n = $("bbName"); if(n){ n.focus(); n.select(); }
    }
    // ▲▼ — двигает весь набор пункта (набор не разрывается)
    async function moveItemBlock(it, dir){
      const list = listOf(it.section_id, it.subgroup);
      const blocks = blocksOf(list);
      const idx = blocks.findIndex(b => b.some(i => i.id === it.id)), to = idx + dir;
      if(idx < 0 || to < 0 || to >= blocks.length) return;
      [blocks[idx], blocks[to]] = [blocks[to], blocks[idx]];
      try{
        status("", T("saving", "Сохраняю…"));
        await writeSectionOrder(it.section_id, it.subgroup, blocks.flat());
        changed = true; status("ok", T("savedAuto", "✓ Сохранено"));
      }catch(e){ status("err", T("saveFailed", "Не удалось сохранить: ") + e.message); }
      refresh();
    }
    async function moveSection(sec, dir){
      const idx = sections.findIndex(s => s.id === sec.id), to = idx + dir;
      if(to < 0 || to >= sections.length) return;
      const list = sections.slice();
      [list[idx], list[to]] = [list[to], list[idx]];
      const res = await Promise.all(list.map((s, i) => s.sort_order === i * 10 ? null : db.from("boost_sections").update({ sort_order: i * 10 }).eq("id", s.id)).filter(Boolean));
      const bad = res.find(r => r.error);
      if(bad) alert(bad.error.message);
      changed = true;
      await load(); refresh();
    }

    // ---------- набор (соседние пункты, засчитываются вместе) ----------
    // вынуть пункт из набора, не разрывая остальных: из начала/конца — просто отцепить; из середины — переставить
    // его сразу за набор, чтобы оставшиеся пункты так и остались вместе
    async function leaveSet(it){
      const b = blockOf(it);
      if(b.length < 2) return;
      const idx = b.findIndex(i => i.id === it.id);
      if(idx === 0){
        await patchItem(b[1], { merged_with_prev: false });
      } else if(idx === b.length - 1){
        await patchItem(it, { merged_with_prev: false });
      } else {
        await patchItem(it, { merged_with_prev: false });
        const list = listOf(it.section_id, it.subgroup).filter(i => i.id !== it.id);
        const tail = b[b.length - 1];
        list.splice(list.findIndex(i => i.id === tail.id) + 1, 0, it);
        await writeSectionOrder(it.section_id, it.subgroup, list);
      }
      if(it.merge_all_required) await patchItem(it, { merge_all_required: false });
      const rest = b.filter(i => i.id !== it.id);
      if(rest.length === 1 && rest[0].merge_all_required) await patchItem(rest[0], { merge_all_required: false });
    }
    async function joinNeighbor(it, dir){
      const b = blockOf(it), list = listOf(it.section_id, it.subgroup);
      if(dir < 0){
        const head = b[0];
        if(list.findIndex(i => i.id === head.id) <= 0) return;
        await patchItem(head, { merged_with_prev: true });
      } else {
        const tail = b[b.length - 1];
        const next = list[list.findIndex(i => i.id === tail.id) + 1];
        if(!next) return;
        await patchItem(next, { merged_with_prev: true });
      }
      // правило подсчёта — одно на весь набор: подтягиваем к тому, что было у этого набора
      const nb = blockOf(it), want = nb.some(i => i.merge_all_required);
      for(const i of nb){ if(!!i.merge_all_required !== want) await patchItem(i, { merge_all_required: want }); }
    }
    async function setAllRequired(it, want){
      for(const i of blockOf(it)){ if(!!i.merge_all_required !== want) await patchItem(i, { merge_all_required: want }); }
    }

    // ---------- редактор ----------
    function renderEditor(){
      flushers = [];
      const box = $("bbEdit");
      if(!sel){ box.innerHTML = `<p class="bb-empty">${esc(T("pickHint", "Выберите раздел или пункт слева — здесь появятся его настройки."))}</p>`; return; }
      if(sel.type === "section") renderSectionEditor(box);
      else renderItemEditor(box);
      if(lastStatus && Date.now() - lastStatus.at < 5000){ const el = ov.querySelector("#bbStatus"); if(el){ el.className = "bb-status" + (lastStatus.kind ? " " + lastStatus.kind : ""); el.textContent = lastStatus.text; } }
    }

    // ===== пункт =====
    function renderItemEditor(box){
      const it = itemById(sel.id);
      if(!it){ sel = null; return renderEditor(); }
      const rows = classRowsOf(it.id);
      pendingClasses.forEach(c => { if(!rows.has(c)) rows.set(c, { name: "", value_text: "", icon: "" }); });
      const differs = !!it.per_class || rows.size > 0 || diffOpen.has(it.id);
      const list = listOf(it.section_id, it.subgroup);
      const b = blockOf(it);
      const head = b[0], tail = b[b.length - 1];
      const above = list[list.findIndex(i => i.id === head.id) - 1] || null;
      const below = list[list.findIndex(i => i.id === tail.id) + 1] || null;
      const allReq = b.length > 1 && b.some(i => i.merge_all_required);
      const bSum = b.reduce((s, i) => s + i.weight, 0);
      const mx = maxWeight();
      const share = !it.hidden && mx > 0 ? it.weight / mx * 100 : 0;
      const classes = allClasses();
      const sec = secById(it.section_id);
      const otherItemsWithCv = items.filter(i => i.id !== it.id && classRowsOf(i.id).size);
      if(prevCls && !classes.includes(prevCls)) prevCls = "";
      const chip = (i) => `<span class="m${i.id === it.id ? " me" : ""}"><img src="${safeImg(i.icon, BLANK)}" alt="" />${esc(i.name)} <small>${fmtW(i.weight)}</small></span>`;

      box.innerHTML = `<div class="bb-page"><div class="bb-form">
        <div class="bb-status" id="bbStatus">${esc(T("autoSaveHint", "Изменения сохраняются сами."))}</div>

        <div class="bb-q"><p class="t">${esc(T("qName", "Что отмечаем у участника"))}</p>
          <p class="d">${esc(T("qNameD", "Название и картинка — так пункт выглядит в таблице и у участника. Картинка: клик — выбрать файл, или выделите квадрат и нажмите Ctrl+V."))}</p>
          <div class="bb-namerow">
            <div class="bb-icon" id="bbIcon" tabindex="0">${it.icon ? `<img src="${safeImg(it.icon, BLANK)}" alt="" />` : `<span class="ph">${esc(T("iconPh", "картинка"))}</span>`}</div>
            <input type="text" id="bbName" value="${esc(it.name)}" placeholder="${esc(T("namePh", "Например, Агатион"))}" />
          </div>
          ${it.icon ? `<div class="bb-btnrow"><button class="btn bb-mini" id="bbIconClear">${esc(T("removeIcon", "Убрать картинку"))}</button></div>` : ""}
        </div>

        <div class="bb-q"><p class="t">${esc(T("qWeight", "Сколько баллов даёт"))}</p>
          <p class="d">${esc(T("qWeightD", "Отметили этот пункт у участника — ему добавляется столько баллов. Процент буста = набранные баллы ÷ сумма баллов всех пунктов."))}</p>
          <div class="bb-weightrow"><input type="number" id="bbWeight" step="0.25" min="0.25" value="${esc(it.weight)}" />
            <span class="eq" id="bbShare">${it.hidden ? esc(T("notCounted", "сейчас не учитывается")) : esc(T("share", "= {p}% буста из {m} возможных баллов").replace("{p}", share.toFixed(1)).replace("{m}", fmtW(mx)))}</span></div>
        </div>

        <div class="bb-q"><p class="t">${esc(T("qClasses", "Одинаковый ли пункт у всех классов?"))}</p>
          <p class="d">${esc(T("qClassesD", "Например, «Агатион» — у всех один. А «Баф» у каждого класса свой код, у бижи — своё название и иконка."))}</p>
          <label class="r"><input type="radio" name="bbCls" value="same"${!differs ? " checked" : ""}/> <span>${esc(T("clsSame", "Да, одинаковый"))}</span></label>
          <label class="r"><input type="radio" name="bbCls" value="diff"${differs ? " checked" : ""}/> <span>${esc(T("clsDiff", "Нет, у разных классов своё"))}<small>${esc(T("clsDiffD", "своё название, картинка или подсказка для каждого класса"))}</small></span></label>
          <div class="bb-field" style="margin-top:10px;"><span>${esc(differs ? T("qSubAll", "Подсказка под названием — для всех, у кого нет своей") : T("qSub", "Подсказка под названием"))} <small style="font-weight:400;color:var(--text-dim);">${esc(T("optional", "(необязательно)"))}</small></span>
            <input type="text" id="bbSub" value="${esc(it.subtitle || "")}" placeholder="${esc(T("subPh", "Например, «4 ячейки» или «на CP +4»"))}" />
            <small>${esc(T("qSubD", "Мелкий текст под названием у участника — что именно нужно."))}</small></div>
          ${!differs ? "" : `
            <p class="bb-hint" style="margin:12px 0 6px;">${esc(T("clsTableD", "Заполните только то, что у класса отличается. Пустая ячейка — класс видит общее название, картинку и подсказку сверху. Классы, которых нет в таблице, тоже видят общее."))}</p>
            ${rows.size ? `<table class="bb-cls"><thead><tr><th>${esc(T("clsCol", "Класс"))}</th><th>${esc(T("clsName", "Название для класса"))}</th><th>${esc(T("clsIcon", "Картинка"))}</th><th>${esc(T("clsSub", "Подсказка"))}</th><th></th></tr></thead><tbody>
              ${withGroupHeaders([...rows.keys()], cls => { const r = rows.get(cls); const ci = classIcon(cls); return `<tr data-cls="${esc(cls)}">
                <td class="c">${ci ? `<img src="${esc(ci)}" alt="" />` : ""}${esc(cls)}</td>
                <td><input type="text" data-f="name" value="${esc(r.name)}" placeholder="${esc(it.name)}" /></td>
                <td><div class="bb-icon" data-f="icon" tabindex="0" title="${esc(T("iconTitle", "Клик — выбрать файл, или выделите и нажмите Ctrl+V. Правый клик — убрать."))}">${r.icon ? `<img src="${safeImg(r.icon, BLANK)}" alt="" />` : `<span class="ph">—</span>`}</div></td>
                <td><input type="text" data-f="value_text" value="${esc(r.value_text)}" placeholder="${esc(T("clsSubPh", "например, код баффа"))}" /></td>
                <td><button class="x" data-del="${esc(cls)}" title="${esc(T("clsRemove", "Убрать класс"))}">✕</button></td></tr>`; }, 5)}
              </tbody></table>` : `<p class="bb-hint">${esc(T("clsEmpty", "Добавьте класс ниже."))}</p>`}
            <div class="bb-tools">
              <select id="bbClsAdd"><option value="">${esc(T("clsAddPh", "+ добавить класс…"))}</option>${classOptions(classes.filter(c => !rows.has(c)))}</select>
              ${otherItemsWithCv.length ? `<select id="bbClsCopy"><option value="">${esc(T("clsCopyPh", "взять классы из другого пункта…"))}</option>${otherItemsWithCv.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select>` : ""}
            </div>`}
        </div>

        <div class="bb-q"><p class="t">${esc(T("qSet", "Набор — считать вместе с соседними пунктами"))}</p>
          <p class="d">${esc(T("qSetD", "Например, «CP 100» и «CP 50» — одна колонка в таблице и одна карточка у участника, но у каждого свой переключатель."))}</p>
          ${b.length > 1 ? `
            <div class="bb-set">${b.map(chip).join('<span class="plus">+</span>')}</div>
            <p class="bb-hint" style="margin:8px 0 2px;">${esc(T("scoreHow", "Как считать баллы за набор:"))}</p>
            <label class="r"><input type="radio" name="bbAll" value="sum"${!allReq ? " checked" : ""}/> <span>${esc(T("scoreSum", "За каждый отмеченный отдельно"))}<small>${esc(T("scoreSumD", "{list} — что отмечено, то и засчитано").replace("{list}", b.map(i => `${i.name} ${fmtW(i.weight)}`).join(" + ")))}</small></span></label>
            <label class="r"><input type="radio" name="bbAll" value="all"${allReq ? " checked" : ""}/> <span>${esc(T("scoreAll", "Только всё вместе"))}<small>${esc(T("scoreAllD", "{w} балла, если отмечено всё; не хватает хоть одного — 0").replace("{w}", fmtW(bSum)))}</small></span></label>
            <div class="bb-btnrow">
              ${above ? `<button class="btn bb-mini" id="bbJoinUp">⬆ ${esc(T("joinUp", "добавить в набор «{n}»").replace("{n}", above.name))}</button>` : ""}
              ${below ? `<button class="btn bb-mini" id="bbJoinDown">⬇ ${esc(T("joinDown", "добавить в набор «{n}»").replace("{n}", below.name))}</button>` : ""}
              <button class="btn bb-mini" id="bbLeave">${esc(T("leaveSet", "Убрать «{n}» из набора").replace("{n}", it.name))}</button>
            </div>` : `
            <p class="bb-hint">${esc(T("setAlone", "Сейчас пункт сам по себе."))}</p>
            ${above || below ? `<div class="bb-btnrow">
              ${above ? `<button class="btn bb-mini" id="bbJoinUp">⬆ ${esc(T("joinWithUp", "в набор с «{n}»").replace("{n}", above.name))}</button>` : ""}
              ${below ? `<button class="btn bb-mini" id="bbJoinDown">⬇ ${esc(T("joinWithDown", "в набор с «{n}»").replace("{n}", below.name))}</button>` : ""}
            </div><p class="bb-hint" style="margin-top:6px;">${esc(T("setOnlyNeighbors", "В набор можно объединить только соседние пункты — порядок меняется кнопками ▲▼ в «Ещё»."))}</p>`
            : `<p class="bb-hint">${esc(T("setNoNeighbors", "Рядом нет других пунктов — объединять не с чем."))}</p>`}`}
        </div>

        <div class="bb-q"><label class="bb-toggle"><input type="checkbox" id="bbCount"${!it.hidden ? " checked" : ""}/> <span><b>${esc(T("qCount", "Учитывать в проверке"))}</b></span></label>
          <p class="d" style="margin:6px 0 0;">${esc(T("qCountD", "Выключите, если пункт временно не нужен: он пропадёт из таблицы и не будет считаться, но отметки участников сохранятся — включите обратно, и всё вернётся."))}</p>
        </div>

        <details class="bb-more" id="bbMore"><summary>${esc(T("more", "Ещё: раздел, порядок, подзаголовок, вид"))}</summary><div class="in">
          <div class="bb-field"><span>${esc(T("section", "Раздел"))}</span>
            <select id="bbSec">${sections.map(s => `<option value="${esc(s.id)}"${s.id === it.section_id ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select>
            <small>${esc(T("sectionD", "Перенос в другой раздел ставит пункт в конец и убирает его из набора."))}</small></div>
          <div class="bb-field"><span>${esc(T("order", "Порядок в разделе"))}</span>
            <div class="bb-btnrow" style="margin:0;"><button class="btn bb-mini" id="bbUp">▲ ${esc(T("upTitle", "выше"))}</button><button class="btn bb-mini" id="bbDown">▼ ${esc(T("downTitle", "ниже"))}</button></div>
            <small>${esc(T("orderD", "Двигается вместе со своим набором."))}</small></div>
          <div class="bb-field"><span>${esc(T("subgroup", "Подзаголовок внутри раздела"))}</span>
            <input type="text" id="bbSg" list="bbSgList" value="${esc(it.subgroup || "")}" placeholder="${esc(T("subgroupPh", "пусто — без подзаголовка"))}" />
            <datalist id="bbSgList">${subgroupsOf(it.section_id).map(s => `<option value="${esc(s)}"></option>`).join("")}</datalist>
            <small>${esc(T("subgroupD", "Пункты с одинаковым подзаголовком идут отдельной группой с этой подписью (например «Эликсиры» внутри «Разное»)."))}</small></div>
          <label class="bb-toggle"><input type="checkbox" id="bbWide"${it.full_width ? " checked" : ""}/> ${esc(T("wide", "Широкая карточка у участника — на всю строку"))}</label>
        </div></details>

        <div class="bb-foot"><button class="btn btn-danger" id="bbDel">${esc(T("deleteItem", "Удалить пункт совсем"))}</button></div>
      </div>

      <div class="bb-aside">
        <div class="bb-card"><h4>${esc(T("prevTitle", "Участник видит"))}</h4>
          ${differs ? `<select id="bbPrevCls" style="width:100%;margin-bottom:8px;"><option value="">${esc(T("prevAny", "класс без своих значений"))}</option>${classOptions([...rows.keys()], prevCls)}</select>` : ""}
          <div id="bbPrev"></div></div>
        <div class="bb-card"><h4>${esc(T("prevTable", "В таблице — колонка"))}</h4><div id="bbCol"></div></div>
        <div class="bb-card"><h4>${esc(T("prevWhere", "Где лежит"))}</h4><div class="bb-hint">${esc(sec ? sec.name : "")}${it.subgroup ? " → " + esc(it.subgroup) : ""}</div></div>
      </div></div>`;
      renderPreview(it);
      wireItem(it, rows, differs);
    }
    function renderPreview(it){
      const prev = $("bbPrev"), col = $("bbCol");
      if(!prev || !col) return;
      const rows = classRowsOf(it.id);
      const b = blockOf(it);
      // те же правила, что у участника в gear-check.html (nameFor/iconFor/subtitleFor): своё для класса, иначе общее
      const card = (i) => {
        const r = prevCls ? classRowsOf(i.id).get(prevCls) : null;
        const name = (r && r.name) || i.name, icon = (r && r.icon) || i.icon;
        const sub = (r && r.value_text) || i.subtitle || "";
        return `<div class="bb-prev"><img src="${safeImg(icon, BLANK)}" alt="" /><div><div class="nm">${esc(name)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}</div><span class="tg"></span></div>`;
      };
      prev.innerHTML = b.map(card).join("") + (b.length > 1 ? `<p class="bb-hint" style="margin:6px 0 0;">${esc(T("prevSetNote", "Набор — одна карточка, у каждого пункта свой переключатель."))}</p>` : "");
      const all = b.length > 1 && b.some(i => i.merge_all_required);
      col.innerHTML = it.hidden ? `<p class="bb-hint">${esc(T("prevHidden", "Не учитывается — в таблице колонки нет."))}</p>` :
        `<div class="bb-col"><div class="ics">${b.map(i => `<img src="${safeImg(i.icon, BLANK)}" alt="" />`).join("")}<span class="wt">${fmtW(b.reduce((s, i) => s + i.weight, 0))}</span></div>` +
        `<div class="nm">${esc(b.map(i => i.name).join(" + "))}</div></div>` +
        (b.length > 1 ? `<p class="bb-hint" style="margin:6px 0 0;">${esc(all ? T("prevColAll", "Балл в строке — только если отмечено всё.") : T("prevColSum", "Балл в строке — сумма отмеченного."))}</p>` : "");
    }
    function wireItem(it, rows, differs){
      // название / подсказка — сохраняются, когда перестали печатать (и при уходе с поля)
      const autosave = (field, getVal, after) => {
        const save = debounce(async () => {
          const v = getVal();
          if(v === undefined || it[field] === v) return;
          try{ await patchItem(it, { [field]: v }); renderTree(); renderPreview(it); if(after) after(); }catch(e){}
        }, 700);
        flushers.push(() => save.flush());
        return save;
      };
      const nameEl = $("bbName");
      const saveName = autosave("name", () => { const v = nameEl.value.trim(); if(!v){ status("err", T("errName", "Введите название.")); return undefined; } return v; });
      nameEl.addEventListener("input", saveName); nameEl.addEventListener("blur", () => saveName.flush());
      const wEl = $("bbWeight");
      const saveW = autosave("weight", () => {
        const w = Number(wEl.value);
        if(!isFinite(w) || w <= 0 || w > 1000){ status("err", T("errWeight", "Баллы — число больше 0.")); return undefined; }
        return w;
      }, () => { const mx = maxWeight(); $("bbShare").textContent = it.hidden ? T("notCounted", "сейчас не учитывается") : T("share", "= {p}% буста из {m} возможных баллов").replace("{p}", (mx > 0 ? it.weight / mx * 100 : 0).toFixed(1)).replace("{m}", fmtW(mx)); });
      wEl.addEventListener("input", saveW); wEl.addEventListener("blur", () => saveW.flush());
      const subEl = ov.querySelector("#bbSub");
      if(subEl){
        const saveSub = autosave("subtitle", () => subEl.value.trim() || null);
        subEl.addEventListener("input", saveSub); subEl.addEventListener("blur", () => saveSub.flush());
      }
      const icon = $("bbIcon");
      const setIcon = async (u) => { if(!u) return; try{ await patchItem(it, { icon: u }); refresh(); }catch(e){} };
      icon.addEventListener("click", async () => setIcon(await pickImage(ICON)));
      icon.addEventListener("paste", async (e) => setIcon(await pastedImage(e, ICON)));
      const clr = ov.querySelector("#bbIconClear");
      if(clr) clr.addEventListener("click", async () => { try{ await patchItem(it, { icon: null }); refresh(); }catch(e){} });

      // одинаковый для всех / своё по классам
      ov.querySelectorAll('input[name="bbCls"]').forEach(r => r.addEventListener("change", async () => {
        try{
          if(r.value === "diff"){
            diffOpen.add(it.id); // в базу ничего не пишем, пока не заполнен хоть один класс
          } else {
            const saved = classRowsOf(it.id);
            if(saved.size && !confirm(T("clsSameConfirm", "Убрать своё для {n} классов? Все классы будут видеть общее название, картинку и подсказку.").replace("{n}", saved.size))){ refresh(); return; }
            if(saved.size){ await run(db.from("boost_class_values").delete().eq("item_id", it.id)); [...saved.keys()].forEach(c => cv.delete(it.id + "|" + c)); }
            pendingClasses = new Set();
            diffOpen.delete(it.id);
            if(it.per_class) await patchItem(it, { per_class: false });
          }
        }catch(e){}
        refresh();
      }));
      // per_class = «у пункта есть подсказки по классам» — держим в соответствии с таблицей (нужен для пометки
      // «нет значения для этого класса» у участника и для плашки «Баф» в кабинете)
      const syncPerClass = async () => {
        const anyText = [...classRowsOf(it.id).values()].some(v => v.value_text);
        if(!!it.per_class !== anyText) await patchItem(it, { per_class: anyText });
        if(classRowsOf(it.id).size) diffOpen.add(it.id);
      };
      // таблица по классам: каждая ячейка сохраняется сама; строка, где всё пусто, из базы убирается
      const saveRow = async (cls) => {
        const r = rows.get(cls);
        const row = { clan_id: clanId, item_id: it.id, class_name: cls, name: String(r.name || "").trim() || null, value_text: String(r.value_text || "").trim() || null, icon: r.icon || null };
        try{
          if(row.name || row.value_text || row.icon){
            await run(db.from("boost_class_values").upsert(row, { onConflict: "item_id,class_name" }));
            cv.set(it.id + "|" + cls, { name: row.name || "", value_text: row.value_text || "", icon: row.icon || "" });
            pendingClasses.delete(cls);
          } else if(cv.has(it.id + "|" + cls)){
            await run(db.from("boost_class_values").delete().eq("item_id", it.id).eq("class_name", cls));
            cv.delete(it.id + "|" + cls);
            pendingClasses.add(cls);
          }
          await syncPerClass();
          renderPreview(it);
        }catch(e){}
      };
      ov.querySelectorAll(".bb-cls tr[data-cls]").forEach(tr => {
        const cls = tr.dataset.cls, r = rows.get(cls);
        tr.querySelectorAll("input[data-f]").forEach(inp => {
          const s = debounce(() => { if(r[inp.dataset.f] !== inp.value){ r[inp.dataset.f] = inp.value; saveRow(cls); } }, 700);
          flushers.push(() => s.flush());
          inp.addEventListener("input", s); inp.addEventListener("blur", () => s.flush());
          inp.addEventListener("focus", () => { if(prevCls !== cls){ prevCls = cls; const ps = $("bbPrevCls"); if(ps) ps.value = cls; renderPreview(it); } });
        });
        const ic = tr.querySelector(".bb-icon");
        const setI = async (u) => { if(!u) return; r.icon = u; await saveRow(cls); refresh(); };
        ic.addEventListener("click", async () => setI(await pickImage(ICON)));
        ic.addEventListener("paste", async (e) => setI(await pastedImage(e, ICON)));
        ic.addEventListener("contextmenu", async (e) => { e.preventDefault(); if(r.icon){ r.icon = ""; await saveRow(cls); refresh(); } });
        tr.querySelector("[data-del]").addEventListener("click", async () => {
          pendingClasses.delete(cls);
          if(cv.has(it.id + "|" + cls)){
            try{ await run(db.from("boost_class_values").delete().eq("item_id", it.id).eq("class_name", cls)); cv.delete(it.id + "|" + cls); await syncPerClass(); }catch(e){}
          }
          if(prevCls === cls) prevCls = "";
          refresh();
        });
      });
      const add = ov.querySelector("#bbClsAdd");
      if(add) add.addEventListener("change", () => { const c = add.value; if(!c) return; pendingClasses.add(c); prevCls = c; refresh(); const inp = ov.querySelector(`tr[data-cls="${CSS.escape(c)}"] input[data-f="name"]`); if(inp) inp.focus(); });
      const cp = ov.querySelector("#bbClsCopy");
      if(cp) cp.addEventListener("change", async () => {
        const src = cp.value; if(!src) return;
        const from = classRowsOf(src);
        if(!confirm(T("clsCopyConfirm", "Взять {n} классов из «{name}»? Совпадающие классы будут перезаписаны.").replace("{n}", from.size).replace("{name}", (itemById(src) || {}).name || ""))){ cp.value = ""; return; }
        const up = [...from.entries()].map(([cls, v]) => ({ clan_id: clanId, item_id: it.id, class_name: cls, name: v.name || null, value_text: v.value_text || null, icon: v.icon || null }));
        try{
          await run(db.from("boost_class_values").upsert(up, { onConflict: "item_id,class_name" }));
          up.forEach(r => cv.set(it.id + "|" + r.class_name, { name: r.name || "", value_text: r.value_text || "", icon: r.icon || "" }));
          await syncPerClass();
        }catch(e){}
        refresh();
      });
      const ps = ov.querySelector("#bbPrevCls");
      if(ps) ps.addEventListener("change", () => { prevCls = ps.value; renderPreview(it); });

      // набор
      const act = (fn) => async () => { try{ await fn(); }catch(e){} refresh(); };
      const ju = ov.querySelector("#bbJoinUp"); if(ju) ju.addEventListener("click", act(() => joinNeighbor(it, -1)));
      const jd = ov.querySelector("#bbJoinDown"); if(jd) jd.addEventListener("click", act(() => joinNeighbor(it, 1)));
      const lv = ov.querySelector("#bbLeave"); if(lv) lv.addEventListener("click", act(() => leaveSet(it)));
      ov.querySelectorAll('input[name="bbAll"]').forEach(r => r.addEventListener("change", act(() => setAllRequired(it, r.value === "all"))));

      $("bbCount").addEventListener("change", act(() => patchItem(it, { hidden: !$("bbCount").checked })));
      $("bbWide").addEventListener("change", act(() => patchItem(it, { full_width: $("bbWide").checked })));
      const more = $("bbMore");
      more.addEventListener("toggle", () => { moreOpen = more.open; });
      if(moreOpen) more.open = true;
      $("bbUp").addEventListener("click", () => { flushAll(); moveItemBlock(it, -1); });
      $("bbDown").addEventListener("click", () => { flushAll(); moveItemBlock(it, 1); });
      $("bbSec").addEventListener("change", act(async () => {
        const to = $("bbSec").value;
        await leaveSet(it);
        const target = itemsOf(to);
        await patchItem(it, { section_id: to, subgroup: null, merged_with_prev: false, merge_all_required: false, sort_order: target.length ? Math.max(...target.map(i => i.sort_order || 0)) + 10 : 0 });
      }));
      const sgEl = $("bbSg");
      sgEl.addEventListener("change", act(async () => {
        const v = sgEl.value.trim() || null;
        if((it.subgroup || null) === v) return;
        await leaveSet(it);
        const target = itemsOf(it.section_id);
        await patchItem(it, { subgroup: v, merged_with_prev: false, merge_all_required: false, sort_order: target.length ? Math.max(...target.map(i => i.sort_order || 0)) + 10 : 0 });
      }));
      $("bbDel").addEventListener("click", async () => {
        if(!confirm(T("confirmDeleteItem", "Удалить пункт «{name}» совсем? Отметки участников по нему тоже удалятся. Если пункт просто временно не нужен — выключите «Учитывать в проверке».").replace("{name}", it.name))) return;
        try{ await leaveSet(it); await run(db.from("boost_items").delete().eq("id", it.id)); }catch(e){ return; }
        await load();
        sel = { type: "section", id: it.section_id };
        renderTree(); renderEditor();
      });
    }
    let moreOpen = false;

    // ===== раздел =====
    function renderSectionEditor(box){
      const sec = secById(sel.id);
      if(!sec){ sel = null; return renderEditor(); }
      const imgs = new Map();
      secImgs.forEach((v, k) => { const [sid, cls] = k.split("|"); if(sid === sec.id) imgs.set(cls, v); });
      pendingClasses.forEach(c => { if(!imgs.has(c)) imgs.set(c, null); });
      const its = itemsOf(sec.id), sum = its.filter(i => !i.hidden).reduce((s, i) => s + i.weight, 0);
      const classes = allClasses().filter(c => !imgs.has(c));
      const shot = (img, attr) => `<div class="bb-shot" ${attr} tabindex="0">${img ? `<img src="${safeImg(img, BLANK)}" alt="" />` : esc(T("shotPh", "Кликните, чтобы выбрать файл, или кликните и нажмите Ctrl+V"))}</div>`;
      box.innerHTML = `<div class="bb-page"><div class="bb-form">
        <div class="bb-status" id="bbStatus">${esc(T("autoSaveHint", "Изменения сохраняются сами."))}</div>
        <div class="bb-q"><p class="t">${esc(T("qSecName", "Название раздела"))}</p>
          <input type="text" id="bbSecName" value="${esc(sec.name)}" style="width:100%;font-weight:600;" />
          <p class="d" style="margin:8px 0 0;">${esc(T("secStats", "{n} пунктов · {w} баллов в счёте").replace("{n}", its.length).replace("{w}", fmtW(sum)))}</p>
          <div class="bb-btnrow"><button class="btn" id="bbSecAddItem">+ ${esc(T("addItemTo", "Пункт в этот раздел"))}</button>
            <button class="btn bb-mini" id="bbSecUp">▲ ${esc(T("upTitle", "выше"))}</button><button class="btn bb-mini" id="bbSecDown">▼ ${esc(T("downTitle", "ниже"))}</button></div>
        </div>
        <div class="bb-q"><p class="t">${esc(T("shotTitleH", "Картинка-подсказка к разделу"))} <small style="font-weight:400;color:var(--text-dim);">${esc(T("optional", "(необязательно)"))}</small></p>
          <p class="d">${esc(T("shotHint", "Например, скрин «кому какая бижа». Участник увидит значок 🖼 у раздела и откроет картинку своего класса, если она есть, иначе общую."))}</p>
          <div class="bb-field"><span>${esc(T("shotCommon", "Общая — для всех"))}</span>${shot(sec.reference_image, 'data-shot=""')}
            ${sec.reference_image ? `<div><button class="btn bb-mini" id="bbShotClear">${esc(T("remove", "Убрать"))}</button></div>` : ""}</div>
          ${sortClasses([...imgs.keys()]).map(cls => `<div class="bb-field" style="margin-top:12px;"><span>${esc(T("shotFor", "Для класса {c}").replace("{c}", cls))} <button class="btn bb-mini" data-shot-del="${esc(cls)}">${esc(T("remove", "Убрать"))}</button></span>${shot(imgs.get(cls), `data-shot="${esc(cls)}"`)}</div>`).join("")}
          <div class="bb-tools"><select id="bbShotAdd"><option value="">${esc(T("shotAddPh", "+ своя картинка для класса…"))}</option>${classOptions(classes)}</select></div>
        </div>
        <div class="bb-foot"><button class="btn btn-danger" id="bbSecDel">${esc(T("deleteSection", "Удалить раздел"))}</button></div>
      </div><div class="bb-aside"></div></div>`;
      const nameEl = $("bbSecName");
      const saveName = debounce(async () => {
        const v = nameEl.value.trim();
        if(!v){ status("err", T("errName", "Введите название.")); return; }
        if(v === sec.name) return;
        try{ await run(db.from("boost_sections").update({ name: v }).eq("id", sec.id)); sec.name = v; renderTree(); }catch(e){}
      }, 700);
      flushers.push(() => saveName.flush());
      nameEl.addEventListener("input", saveName); nameEl.addEventListener("blur", () => saveName.flush());
      $("bbSecUp").addEventListener("click", () => { flushAll(); moveSection(sec, -1); });
      $("bbSecDown").addEventListener("click", () => { flushAll(); moveSection(sec, 1); });
      $("bbSecAddItem").addEventListener("click", () => addItem(sec.id));
      ov.querySelectorAll("[data-shot]").forEach(el => {
        const cls = el.dataset.shot;
        const put = async (u) => {
          if(!u) return;
          try{
            if(cls){
              await run(db.from("boost_section_class_images").upsert({ clan_id: clanId, section_id: sec.id, class_name: cls, image: u }, { onConflict: "section_id,class_name" }));
              secImgs.set(sec.id + "|" + cls, u); pendingClasses.delete(cls);
            } else {
              await run(db.from("boost_sections").update({ reference_image: u }).eq("id", sec.id)); sec.reference_image = u;
            }
          }catch(e){}
          refresh();
        };
        el.addEventListener("click", async () => put(await pickImage(SHOT)));
        el.addEventListener("paste", async (e) => put(await pastedImage(e, SHOT)));
      });
      const clr = ov.querySelector("#bbShotClear");
      if(clr) clr.addEventListener("click", async () => { try{ await run(db.from("boost_sections").update({ reference_image: null }).eq("id", sec.id)); sec.reference_image = null; }catch(e){} refresh(); });
      ov.querySelectorAll("[data-shot-del]").forEach(b => b.addEventListener("click", async () => {
        const cls = b.dataset.shotDel;
        pendingClasses.delete(cls);
        if(secImgs.has(sec.id + "|" + cls)){
          try{ await run(db.from("boost_section_class_images").delete().eq("section_id", sec.id).eq("class_name", cls)); secImgs.delete(sec.id + "|" + cls); }catch(e){}
        }
        refresh();
      }));
      $("bbShotAdd").addEventListener("change", (e) => { const c = e.target.value; if(!c) return; pendingClasses.add(c); refresh(); const z = ov.querySelector(`[data-shot="${CSS.escape(c)}"]`); if(z) z.focus(); });
      $("bbSecDel").addEventListener("click", async () => {
        if(!confirm(T("confirmDeleteSection", "Удалить раздел «{name}» со всеми его пунктами ({n})? Отметки участников по ним тоже удалятся.").replace("{name}", sec.name).replace("{n}", its.length))) return;
        try{ await run(db.from("boost_sections").delete().eq("id", sec.id)); }catch(e){ return; }
        await load(); sel = null; renderTree(); renderEditor();
      });
    }

    // ---------- старт ----------
    $("bbTree").innerHTML = `<p class="bb-empty">${esc(T("loading", "Загрузка…"))}</p>`;
    load().then(() => {
      const focus = opts.focusItemId && itemById(opts.focusItemId);
      if(focus) sel = { type: "item", id: focus.id };
      else if(sections[0]) sel = { type: "section", id: sections[0].id };
      renderTree(); renderEditor();
    }).catch(e => {
      $("bbEdit").innerHTML = `<p class="bb-status err">${esc(T("loadFailed", "Не удалось загрузить: ") + (e.message || e))}</p>`;
    });
  }

  global.L2BoostBuilder = { open };
})(window);
