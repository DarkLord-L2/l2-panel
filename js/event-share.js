// «Итоги для Telegram» — готовые картинки по одному мероприятию, рисуются в браузере (canvas → PNG):
//   1) обложка 1280×720 — арт босса, название, дата, сколько было людей и пати;
//   2) итоги — цифры мероприятия, лучшие по килам / PvP / PvE, таблица пати;
//   3) участники — по пати, у каждого килы/смерти/урон и ДКП за этот ивент (страниц столько, сколько нужно).
// Данные собирает страница (reports.html) и передаёт сюда готовыми — модуль ничего не читает из базы.
//
// Стиль — спокойный «журнальный»: плоский тёмный фон, тонкие линии вместо рамок и плашек, крупные лёгкие цифры,
// один акцент (золото). Места 1–2–3 в событии — цветом самого числа (золото / серебро / бронза), без значков-точек.
//
//   L2EventShare.build({
//     clan: "Название клана",
//     event: { name, date: "2026-12-07", icon },            // icon — картинка мероприятия, если задана (необязательно)
//     parties: [{ label, leader, icon, rows: [{ nick, ava, cls, clsIcon, isLeader, kills, deaths, pvp, pve, dkp }] }],
//     dkp: true,                                            // показывать колонку ДКП
//     t: (key, fallback) => string,                         // перевод (L2I18n.t)
//     locale: "ru-RU",
//   }) → Promise<[{ kind, title, canvas }]>
(function(global){
  "use strict";

  const BG = "#0b0c0f", WHITE = "#f4f4f5", TEXT2 = "#a3a6ae", TEXT3 = "#62656e", GOLD = "#e8bd55";
  const LINE = "rgba(255,255,255,.08)", LINE2 = "rgba(255,255,255,.045)";
  // места 1–5 — ранги: даймонд, платина, золото, серебро, бронза (знак assets/rank-N.png с номером места)
  const FONT = `Inter, "Segoe UI", system-ui, sans-serif`;
  const F = (w, s) => `${w} ${s}px ${FONT}`;
  const BLANK = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='34' height='34'></svg>";

  // ---------- картинка мероприятия по названию: «Бафомет 07.12» → assets/events/baphomet.jpg ----------
  // (свою картинку мероприятия, если задана, берём, только когда название ни с чем не совпало)
  const ART = [
    [/baph|бафо|бафа|варномет/i, "baphomet", "Бафомет"],
    [/istina|истин|істин/i, "istina", "Истина"],
    [/salamand|саламанд/i, "salamander", "Саламандра"],
    [/belial|белиа|беліа|бэлиа|белиар/i, "belial", "Белиал"],
  ];
  const BOSSES = ART.map(([, key, label]) => ({ key, label, src: "assets/events/" + key + ".jpg" }));
  function artKeyFor(name){ const hit = ART.find(([re]) => re.test(String(name || ""))); return hit ? hit[1] : ""; }
  function artFor(name){
    const hit = ART.find(([re]) => re.test(String(name || "")));
    return hit ? "assets/events/" + hit[1] + ".jpg" : "";
  }
  const MEDAL_SRC = [1, 2, 3, 4, 5].map(n => "assets/rank-" + n + ".png?v=1"); // ?v — чтобы браузер не держал старые значки
  let medalImgs = [];

  // тонкое (300) и сверхжирное (800) начертание Inter на сайте не подключены — догружаем для картинок
  async function ensureFonts(){
    if(!document.querySelector("link[data-evshare-font]")){
      const l = document.createElement("link");
      l.rel = "stylesheet"; l.dataset.evshareFont = "1";
      l.href = "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap";
      await new Promise(res => { l.onload = l.onerror = res; document.head.appendChild(l); setTimeout(res, 2500); });
    }
    try{ await Promise.all(["300 40px Inter", "400 20px Inter", "500 20px Inter", "600 20px Inter", "700 20px Inter"].map(f => document.fonts.load(f))); }catch(e){}
    try{ await document.fonts.ready; }catch(e){}
  }

  // ---------- рисование ----------
  function loadImg(src){
    return new Promise(res => {
      if(!src || src === BLANK) return res(null);
      const im = new Image(); im.crossOrigin = "anonymous";
      im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
    });
  }
  async function loadAll(srcs){
    const m = new Map();
    await Promise.all([...new Set(srcs.filter(Boolean))].map(async s => m.set(s, await loadImg(s))));
    return m;
  }
  function rr(c, x, y, w, h, r){
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function fit(c, s, maxW){
    s = String(s == null ? "" : s);
    if(c.measureText(s).width <= maxW) return s;
    while(s.length > 1 && c.measureText(s + "…").width > maxW) s = s.slice(0, -1);
    return s + "…";
  }
  function text(c, s, x, y, font, color, align){
    c.font = font; c.fillStyle = color; c.textAlign = align || "left"; c.fillText(s, x, y); c.textAlign = "left";
    return c.measureText(s).width;
  }
  // разрядка (кикеры, заголовки капсом) — letterSpacing есть не во всех браузерах, рисуем по буквам
  function spacedW(c, s, font, sp){ c.font = font; let w = 0; for(const ch of String(s)) w += c.measureText(ch).width + sp; return Math.max(0, w - sp); }
  function spaced(c, s, x, y, font, color, sp, align){
    if(align === "right") x -= spacedW(c, s, font, sp);
    c.font = font; c.fillStyle = color; c.textAlign = "left";
    for(const ch of String(s)){ c.fillText(ch, x, y); x += c.measureText(ch).width + sp; }
    return x;
  }
  function spacedFit(c, s, font, sp, maxW){
    s = String(s || "");
    if(spacedW(c, s, font, sp) <= maxW) return s;
    while(s.length > 1 && spacedW(c, s + "…", font, sp) > maxW) s = s.slice(0, -1);
    return s + "…";
  }
  function hline(c, x1, x2, y, color){ c.fillStyle = color || LINE; c.fillRect(x1, Math.round(y), x2 - x1, 1); }
  function vline(c, x, y1, y2, color){ c.fillStyle = color || LINE; c.fillRect(Math.round(x), y1, 1, y2 - y1); }
  function ava(c, img, x, y, size, radius){
    const r = radius == null ? size / 2 : radius;
    c.save(); rr(c, x, y, size, size, r); c.fillStyle = "#1c1e23"; c.fill();
    if(img){ c.clip(); try{ c.drawImage(img, x, y, size, size); }catch(e){} }
    c.restore();
  }
  function crown(c, cx, cy, s, color){
    c.fillStyle = color || GOLD; c.beginPath();
    c.moveTo(cx - s, cy + s * .7); c.lineTo(cx - s, cy - s * .2); c.lineTo(cx - s * .5, cy + s * .25); c.lineTo(cx, cy - s * .6);
    c.lineTo(cx + s * .5, cy + s * .25); c.lineTo(cx + s, cy - s * .2); c.lineTo(cx + s, cy + s * .7); c.closePath(); c.fill();
  }
  // место: 1–5 — знак ранга (assets/rank-N.png) с номером на щите, дальше — просто номер
  const RANK_INK = ["#16246b", "#0b4a44", "#6a4206", "#3a424d", "#55260b"]; // цвет цифры на камне
  function medal(c, cx, cy, r, place){
    const img = place >= 1 && place <= 5 ? medalImgs[place - 1] : null;
    if(img){
      // rank-N.png — квадрат, эмблема почти во всю ширину; камень в центре щита — (0.498, 0.55) от размера
      const s = r * 3.3;
      try{ c.drawImage(img, cx - s * .498, cy - s * .55, s, s); }catch(e){}
      // цифра на весь щит: тёмная цвета ранга, со светлой каймой — как штамп на медали
      const fs = Math.round(r * 1.2), by = cy + fs * .37;
      c.save(); c.font = F(800, fs); c.textAlign = "center"; c.lineJoin = "round";
      c.lineWidth = Math.max(2.5, r * .26); c.strokeStyle = "rgba(255,255,255,.92)"; c.strokeText(String(place), cx, by);
      c.fillStyle = RANK_INK[place - 1]; c.fillText(String(place), cx, by);
      c.restore();
    } else {
      text(c, String(place), cx, cy + r * .4, F(500, Math.round(r * 1.1)), TEXT3, "center");
    }
  }
  // арт босса в шапке итогов/участников: приглушённо, справа, с растушёвкой вниз и влево
  function headerArt(c, img, W, h){
    if(!img) return;
    const k = h / img.height, iw = img.width * k;
    c.save(); c.globalAlpha = .42;
    try{ c.drawImage(img, W - iw, 0, iw, h); }catch(e){}
    c.restore();
    let g = c.createLinearGradient(W - iw, 0, W, 0); g.addColorStop(0, BG); g.addColorStop(.55, "rgba(11,12,15,.55)"); g.addColorStop(1, "rgba(11,12,15,.2)");
    c.fillStyle = g; c.fillRect(Math.max(0, W - iw - 2), 0, iw + 2, h);
    g = c.createLinearGradient(0, h * .3, 0, h); g.addColorStop(0, "rgba(11,12,15,0)"); g.addColorStop(1, BG);
    c.fillStyle = g; c.fillRect(0, 0, W, h + 1);
  }
  // шапка итогов/участников: кикер, заголовок капсом тонким шрифтом, дата · клан
  function pageHead(c, d, W, M, kicker, size){
    spaced(c, kicker.toUpperCase(), M, 78, F(600, 13), GOLD, 3.5);
    const title = String(d.event.name || "").toUpperCase();
    let s = size; while(s > 32 && spacedW(c, title, F(300, s), s * .06) > W - 2 * M) s -= 2;
    spaced(c, spacedFit(c, title, F(300, s), s * .06, W - 2 * M), M, 82 + s * 1.02, F(300, s), WHITE, s * .06);
    const sub = [dateLabel(d.event.date, d.locale), d.clan].filter(Boolean).join("   ·   ");
    text(c, sub, M, 82 + s * 1.02 + 38, F(400, 18), TEXT2);
    return 82 + s * 1.02 + 38;
  }
  // подпись раздела: «ЛУЧШИЕ В СОБЫТИИ ——————»
  function sectionTitle(c, s, x, y, w){
    const end = spaced(c, s.toUpperCase(), x, y, F(600, 13), GOLD, 3.5);
    hline(c, end + 18, x + w, y - 5, LINE);
  }
  function footer(c, W, H, M, t, d){
    hline(c, M, W - M, H - 62);
    spaced(c, (t("evShare.footer", "Кабинет клана") + (d.clan ? " · " + d.clan : "")).toUpperCase(), M, H - 30, F(500, 12), TEXT3, 2.5);
    const now = new Date();
    text(c, now.toLocaleDateString(d.locale, { day: "numeric", month: "long", year: "numeric" }) + ", " +
      String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0"), W - M, H - 30, F(400, 14), TEXT3, "right");
  }

  // ---------- числа и подписи ----------
  function makeFmt(locale){
    const nf = (n) => Math.round(n || 0).toLocaleString(locale);
    const short = (n) => {
      const a = Math.abs(n || 0);
      if(a >= 1e6) return (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + "M";
      if(a >= 1e5) return Math.round(n / 1e3) + "K";
      return nf(n);
    };
    const dkp = (n) => (Math.round((n || 0) * 100) / 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return { nf, short, dkp };
  }
  function dateLabel(iso, locale){
    if(!iso) return "";
    const d = new Date(iso + "T00:00:00");
    try{ return d.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }).replace(/\s*г\.$/, ""); }catch(e){ return iso; }
  }
  function plural(n, one, few, many){
    const m10 = n % 10, m100 = n % 100;
    if(m10 === 1 && m100 !== 11) return one;
    if(m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  }

  // ---------- подготовка данных ----------
  function prepare(d){
    const parties = (d.parties || []).filter(p => p.rows && p.rows.length).map(p => {
      const sum = (k) => p.rows.reduce((s, r) => s + (r[k] || 0), 0);
      const kills = sum("kills"), deaths = sum("deaths");
      return { ...p, people: p.rows.length, kills, deaths, kd: deaths > 0 ? kills / deaths : kills, pvp: sum("pvp"), pve: sum("pve"), dkp: sum("dkp") };
    });
    const all = parties.flatMap(p => p.rows);
    // места в мероприятии (у равных — одно место; нули мест не получают)
    const placesOf = (list, m) => { const vals = list.map(x => x[m] || 0); return new Map(list.map(x => [x, (x[m] || 0) > 0 ? vals.filter(v => v > (x[m] || 0)).length + 1 : 0])); };
    const places = {}, partyPlaces = {};
    ["kills", "pvp", "pve"].forEach(m => { places[m] = placesOf(all, m); partyPlaces[m] = placesOf(parties, m); });
    const top = (m) => all.filter(r => (r[m] || 0) > 0).sort((a, b) => b[m] - a[m] || a.nick.localeCompare(b.nick)).slice(0, 5);
    const kills = all.reduce((s, r) => s + (r.kills || 0), 0), deaths = all.reduce((s, r) => s + (r.deaths || 0), 0);
    return {
      parties, all, places, partyPlaces,
      tops: { kills: top("kills"), pvp: top("pvp"), pve: top("pve") },
      totals: { people: all.length, parties: parties.length, kills, deaths, kd: deaths > 0 ? kills / deaths : kills,
        pvp: all.reduce((s, r) => s + (r.pvp || 0), 0), pve: all.reduce((s, r) => s + (r.pve || 0), 0), dkp: all.reduce((s, r) => s + (r.dkp || 0), 0) },
    };
  }

  // ---------- 1. обложка ----------
  function drawCoverCard(d, P, fmt, t, imgs){
    const W = 1280, H = 720, M = 72;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const c = cv.getContext("2d"); c.textBaseline = "alphabetic";
    c.fillStyle = BG; c.fillRect(0, 0, W, H);
    const art = imgs.get(d.art);
    if(art){
      // арт во всю ширину сверху; при обрезке оставляем правую часть — там босс
      const ah = 500, k = Math.max(W / art.width, ah / art.height), iw = art.width * k, ih = art.height * k;
      c.save(); c.imageSmoothingQuality = "high";
      try{ c.drawImage(art, W - iw, 0, iw, ih); }catch(e){}
      c.restore();
      let g = c.createLinearGradient(0, 0, W * .62, 0); g.addColorStop(0, "rgba(11,12,15,.78)"); g.addColorStop(1, "rgba(11,12,15,0)");
      c.fillStyle = g; c.fillRect(0, 0, W, ah);
      g = c.createLinearGradient(0, ah * .4, 0, ah); g.addColorStop(0, "rgba(11,12,15,0)"); g.addColorStop(1, BG);
      c.fillStyle = g; c.fillRect(0, 0, W, ah + 1);
    }
    // тонкая рамка
    rr(c, 14, 14, W - 28, H - 28, 14); c.lineWidth = 1.5; c.strokeStyle = "rgba(232,189,85,.28)"; c.stroke();

    // верх: что это и чей клан
    let x = spaced(c, t("evShare.kicker", "Итоги события").toUpperCase(), M, 84, F(600, 14), GOLD, 4);
    if(d.clan){ x = spaced(c, "  ·  ", x, 84, F(600, 14), TEXT3, 0); spaced(c, d.clan.toUpperCase(), x, 84, F(600, 14), WHITE, 4); }

    // низ: дата, название, линия, итоги
    text(c, dateLabel(d.event.date, d.locale), M, 500, F(400, 22), TEXT2);
    const title = String(d.event.name || "").toUpperCase();
    let s = 96; while(s > 48 && spacedW(c, title, F(300, s), s * .05) > W - 2 * M) s -= 4;
    spaced(c, spacedFit(c, title, F(300, s), s * .05, W - 2 * M), M - 4, 512 + s * .9, F(300, s), WHITE, s * .05);
    hline(c, M, W - M, 634, "rgba(255,255,255,.14)");
    const T = P.totals;
    text(c, `${T.people} ${plural(T.people, t("evShare.person1", "участник"), t("evShare.person2", "участника"), t("evShare.person5", "участников"))}   ·   ${T.parties} ${t("evShare.partiesShort", "пати")}`,
      M, 676, F(400, 24), "#d6d8dd");
    const right = `PvP ${fmt.nf(T.pvp)}`;
    const rw = text(c, right, W - M, 676, F(400, 24), TEXT2, "right");
    text(c, `${fmt.nf(T.kills)} ${t("evShare.killsWord", "килов")}   ·   `, W - M - rw, 676, F(600, 24), GOLD, "right");
    return cv;
  }

  // ---------- 2. итоги ----------
  function drawSummary(d, P, fmt, t, imgs){
    const W = 1080, M = 56;
    const n = P.parties.length;
    const tableTop = 878, rowH = 58;
    const H = tableTop + n * rowH + 120;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const c = cv.getContext("2d"); c.textBaseline = "alphabetic";
    c.fillStyle = BG; c.fillRect(0, 0, W, H);
    headerArt(c, imgs.get(d.art), W, 330);
    pageHead(c, d, W, M, t("evShare.kicker", "Итоги события"), 58);

    // цифры мероприятия — строкой между двумя линиями
    const T = P.totals;
    const stats = [
      [String(T.people), t("evShare.tPeople", "Участников"), WHITE],
      [String(T.parties), t("evShare.tParties", "Пати"), WHITE],
      [fmt.nf(T.kills), t("evShare.tKills", "Килов") + "  ·  K:D " + T.kd.toFixed(2), WHITE],
      d.dkp ? [fmt.dkp(T.dkp), t("evShare.tDkp", "ДКП начислено"), GOLD] : [fmt.short(T.pvp), t("evShare.tPvp", "PvP урон"), GOLD],
    ];
    const sy = 248, sh = 124, cw = (W - 2 * M) / stats.length;
    hline(c, M, W - M, sy); hline(c, M, W - M, sy + sh);
    stats.forEach(([v, l, col], i) => {
      const x = M + i * cw + (i ? 28 : 0);
      if(i) vline(c, M + i * cw, sy + 22, sy + sh - 22);
      c.font = F(300, 54); text(c, fit(c, v, cw - 36), x, sy + 72, F(300, 54), col);
      spaced(c, spacedFit(c, l.toUpperCase(), F(600, 11), 2, cw - 40), x, sy + 100, F(600, 11), TEXT3, 2);
    });

    // лучшие в событии — три колонки без рамок
    sectionTitle(c, t("evShare.best", "Лучшие в событии"), M, 438, W - 2 * M);
    let cols = [["kills", t("evShare.mKills", "Килы")], ["pvp", t("evShare.mPvp", "PvP урон")], ["pve", t("evShare.mPve", "PvE урон")]].filter(([m]) => P.tops[m].length);
    if(!cols.length) cols = [["kills", t("evShare.mKills", "Килы")]];
    const gap = 40, bw = (W - 2 * M - gap * (cols.length - 1)) / cols.length;
    cols.forEach(([m, label], i) => {
      const x = M + i * (bw + gap);
      if(i) vline(c, x - gap / 2, 470, 764);
      text(c, label, x, 488, F(500, 15), TEXT2);
      const rows = P.tops[m];
      if(!rows.length) text(c, t("evShare.noData", "Нет данных"), x, 540, F(400, 16), TEXT3);
      rows.forEach((r, j) => {
        const ry = 512 + j * 48;
        medal(c, x + 18, ry + 17, 13, P.places[m].get(r));
        ava(c, imgs.get(r.ava), x + 46, ry + 2, 30);
        c.font = F(500, 17); text(c, fit(c, r.nick, bw - 154), x + 88, ry + 23, F(500, 17), WHITE);
        text(c, fmt.nf(r[m]), x + bw, ry + 23, F(600, 17), WHITE, "right");
      });
    });

    // пати — простая таблица на линиях
    sectionTitle(c, t("evShare.parties", "Пати"), M, 822, W - 2 * M);
    const hasPve = P.totals.pve > 0; // на чистом PvP столбец из нулей не рисуем
    const colX = hasPve ? { people: 560, kills: 664, deaths: 768, pvp: 896, pve: W - M } : { people: 620, kills: 740, deaths: 860, pvp: W - M };
    const hy = tableTop - 14;
    spaced(c, t("evShare.colPartyLeader", "Пати · ПЛ").toUpperCase(), M, hy, F(600, 11), TEXT3, 2);
    [["people", t("evShare.colPeople", "Людей")], ["kills", t("evShare.colKills", "Килы")], ["deaths", t("evShare.colDeaths", "Смерти")],
     ["pvp", t("evShare.colPvp", "PvP урон")], ["pve", t("evShare.colPve", "PvE урон")]].filter(([k]) => colX[k]).forEach(([k, l]) => spaced(c, l.toUpperCase(), colX[k], hy, F(600, 11), TEXT3, 2, "right"));
    hline(c, M, W - M, tableTop);
    P.parties.slice().sort((a, b) => b.kills - a.kills || b.pvp - a.pvp).forEach((p, i) => {
      const ry = tableTop + i * rowH;
      if(i) hline(c, M, W - M, ry, LINE2);
      medal(c, M + 18, ry + 29, 13, P.partyPlaces.kills.get(p) || i + 1);
      ava(c, imgs.get(p.icon), M + 46, ry + 13, 32, 8);
      c.font = F(600, 18); text(c, fit(c, p.label, 328), M + 92, ry + 27, F(600, 18), WHITE);
      if(p.leader){
        crown(c, M + 99, ry + 42, 6, GOLD);
        c.font = F(400, 14); text(c, fit(c, p.leader, 308), M + 112, ry + 47, F(400, 14), TEXT2);
      }
      const by = ry + 36;
      text(c, String(p.people), colX.people, by, F(400, 18), TEXT2, "right");
      text(c, fmt.nf(p.kills), colX.kills, by, F(600, 18), WHITE, "right");
      text(c, fmt.nf(p.deaths), colX.deaths, by, F(400, 18), TEXT2, "right");
      text(c, fmt.nf(p.pvp), colX.pvp, by, F(600, 18), WHITE, "right");
      if(hasPve) text(c, fmt.nf(p.pve), colX.pve, by, F(600, 18), WHITE, "right");
    });
    hline(c, M, W - M, tableTop + n * rowH);
    footer(c, W, H, M, t, d);
    return cv;
  }

  // ---------- 3. участники (по пати, на нескольких картинках) ----------
  const ROW = 40, BAR = 50, PAGE_MAX = 1260; // высота строки, плашки пати и «полезная» высота страницы
  function paginate(P){
    // кладём пати целиком, пока влезает; пати длиннее страницы режем с пометкой «продолжение»
    const pages = []; let cur = [], h = 0;
    P.parties.slice().sort((a, b) => b.kills - a.kills || b.pvp - a.pvp).forEach(p => {
      let rows = p.rows.slice().sort((a, b) => (b.isLeader ? 1 : 0) - (a.isLeader ? 1 : 0) || b.kills - a.kills || b.pvp - a.pvp || b.pve - a.pve);
      let cont = false;
      while(rows.length){
        const need = BAR + rows.length * ROW;
        if(cur.length && h + need > PAGE_MAX && h + BAR + 3 * ROW > PAGE_MAX){ pages.push(cur); cur = []; h = 0; }
        const fitN = Math.max(1, Math.floor((PAGE_MAX - h - BAR) / ROW));
        const take = rows.slice(0, fitN);
        cur.push({ party: p, rows: take, cont });
        h += BAR + take.length * ROW;
        rows = rows.slice(take.length);
        cont = true;
        if(rows.length){ pages.push(cur); cur = []; h = 0; }
      }
    });
    if(cur.length) pages.push(cur);
    return pages;
  }
  function drawMembers(d, P, fmt, t, imgs, chunk, pageNo, pageCount){
    const W = 1080, M = 48;
    const bodyH = chunk.reduce((s, b) => s + BAR + b.rows.length * ROW, 0);
    const top = 246, H = top + bodyH + 130;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const c = cv.getContext("2d"); c.textBaseline = "alphabetic";
    c.fillStyle = BG; c.fillRect(0, 0, W, H);
    headerArt(c, imgs.get(d.art), W, 260);
    const kick = t("evShare.members", "Участники") + (pageCount > 1 ? ` · ${pageNo} ${t("evShare.of", "из")} ${pageCount}` : "");
    pageHead(c, d, W, M, kick, 46);

    // шапка таблицы
    const hasPve = P.totals.pve > 0;
    const col = hasPve
      ? (d.dkp ? { cls: 330, kills: 668, deaths: 760, pvp: 866, pve: 960, dkp: W - M } : { cls: 360, kills: 712, deaths: 808, pvp: 920, pve: W - M })
      : (d.dkp ? { cls: 360, kills: 712, deaths: 808, pvp: 920, dkp: W - M } : { cls: 380, kills: 760, deaths: 866, pvp: W - M });
    const hy = top - 16;
    spaced(c, t("evShare.colNick", "Ник").toUpperCase(), M, hy, F(600, 11), TEXT3, 2);
    spaced(c, t("evShare.colClass", "Профессия").toUpperCase(), col.cls, hy, F(600, 11), TEXT3, 2);
    const heads = [["kills", t("evShare.colKills", "Килы")], ["deaths", t("evShare.colDeaths", "Смерти")], ["pvp", "PvP"]];
    if(hasPve) heads.push(["pve", "PvE"]);
    if(d.dkp) heads.push(["dkp", t("evShare.colDkp", "ДКП")]);
    heads.forEach(([k, l]) => spaced(c, l.toUpperCase(), col[k], hy, F(600, 11), k === "dkp" ? GOLD : TEXT3, 2, "right"));
    hline(c, M, W - M, top);

    let y = top;
    chunk.forEach(({ party: p, rows, cont }) => {
      // строка пати: лёгкая подложка, название капсом, справа итог пати
      c.fillStyle = "rgba(232,189,85,.06)"; c.fillRect(M, y + 8, W - 2 * M, BAR - 12);
      ava(c, imgs.get(p.icon), M + 12, y + 16, 22, 6);
      let x = spaced(c, spacedFit(c, p.label.toUpperCase(), F(600, 13), 2.5, 300), M + 46, y + 32, F(600, 13), GOLD, 2.5);
      if(p.leader) x = spaced(c, spacedFit(c, ("   " + t("evShare.pl", "ПЛ") + "  " + p.leader).toUpperCase(), F(500, 12), 2, 290), x, y + 32, F(500, 12), TEXT2, 2);
      if(cont) spaced(c, ("   · " + t("evShare.cont", "продолжение")).toUpperCase(), x, y + 32, F(500, 12), TEXT3, 2);
      text(c, `${p.people} ${t("evShare.ppl", "чел.")}   ·   ${fmt.nf(p.kills)} ${t("evShare.killsWord", "килов")}` + (d.dkp ? `   ·   ${t("evShare.colDkp", "ДКП")} ${fmt.dkp(p.dkp)}` : ""),
        W - M - 12, y + 32, F(400, 14), TEXT2, "right");
      y += BAR;
      rows.forEach((r, i) => {
        if(i) hline(c, M, W - M, y, LINE2);
        const by = y + 26;
        ava(c, imgs.get(r.ava), M + 10, y + 8, 24);
        c.font = F(r.isLeader ? 600 : 400, 17);
        const nick = fit(c, r.nick, col.cls - M - 80);
        const nw = text(c, nick, M + 46, by, F(r.isLeader ? 600 : 400, 17), r.isLeader ? GOLD : WHITE);
        if(r.isLeader) crown(c, M + 46 + nw + 14, by - 6, 6, GOLD);
        if(r.cls){
          ava(c, imgs.get(r.clsIcon), col.cls, y + 9, 22, 5);
          c.font = F(400, 15); text(c, fit(c, r.cls, col.kills - col.cls - 110), col.cls + 32, by, F(400, 15), TEXT2);
        }
        text(c, fmt.nf(r.kills), col.kills, by, F(500, 17), WHITE, "right");
        text(c, fmt.nf(r.deaths), col.deaths, by, F(400, 17), TEXT3, "right");
        text(c, fmt.nf(r.pvp), col.pvp, by, F(500, 17), WHITE, "right");
        if(hasPve) text(c, fmt.nf(r.pve), col.pve, by, F(500, 17), WHITE, "right");
        if(d.dkp) text(c, fmt.dkp(r.dkp), col.dkp, by, F(600, 17), GOLD, "right");
        y += ROW;
      });
    });
    hline(c, M, W - M, y);
    footer(c, W, H, M, t, d);
    return cv;
  }

  async function build(d){
    await ensureFonts();
    const t = d.t || ((k, fb) => fb);
    d.locale = d.locale || "ru-RU";
    const fmt = makeFmt(d.locale);
    const P = prepare(d);
    d.art = d.artChoice === "none" ? "" : d.artChoice ? "assets/events/" + d.artChoice + ".jpg" : (artFor(d.event.name) || d.event.icon || "");
    const imgs = await loadAll([d.art, ...MEDAL_SRC, ...P.parties.map(p => p.icon), ...P.all.flatMap(r => [r.ava, r.clsIcon])]);
    medalImgs = MEDAL_SRC.map(src => imgs.get(src));
    const out = [];
    out.push({ kind: "cover", title: t("evShare.imgCover", "Обложка"), canvas: drawCoverCard(d, P, fmt, t, imgs) });
    out.push({ kind: "summary", title: t("evShare.imgSummary", "Итоги"), canvas: drawSummary(d, P, fmt, t, imgs) });
    const pages = paginate(P);
    pages.forEach((pg, i) => {
      out.push({ kind: "members", title: t("evShare.imgMembers", "Участники") + (pages.length > 1 ? ` ${i + 1}/${pages.length}` : ""),
        canvas: drawMembers(d, P, fmt, t, imgs, pg, i + 1, pages.length) });
    });
    return out;
  }

  global.L2EventShare = { build, artFor, artKeyFor, BOSSES };
})(window);
