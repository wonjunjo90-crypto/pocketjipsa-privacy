/* ============================================================
 * 포켓집사 — 🧠 가계부·냉장고 교차 추론 (WooriCrossSense) · v1.0.214
 * ------------------------------------------------------------
 *  · 중복 구매 감지   — "저번에 산 우유 또 샀어?" · 냉장고/팬트리/약에 이미 있으면 선제 경고
 *  · 재고 소진 예측   — 구매 이력의 구매 주기 + 현재 수량으로 "다음에 떨어질 때" 예측
 *  · 임박 재료 레시피 — 유통기한 임박 재료를 쓰는 0원 로컬 레시피(재료 패턴 일반 규칙)
 *  · 단가·가격 상승   — 내 구매 이력·바코드 가격이력 기준 비교(저번(MM/DD)엔 → 오늘) → 비싸졌으면 쿠팡 제휴(AF9461572)
 *  전부 이 기기 안에서 0원으로 계산한다 · 서버 AI 호출 0 · 외부 요청 0
 * ============================================================ */
(function () {
  'use strict';
  var VERSION = '1.0.214';
  var K_PURCHASE = 'pjs_purchase_log_v1';
  var COUPANG_TAG = 'AF9461572';

  function LS() { return window.localStorage; }
  function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function todayIso(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseIso(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return null; var d = new Date(+m[1], +m[2] - 1, +m[3], 12); return isNaN(d.getTime()) ? null : d; }
  function diffDays(iso, today) { var a = parseIso(iso), b = parseIso(today || todayIso()); if (!a || !b) return null; return Math.round((a.getTime() - b.getTime()) / 86400000); }
  function addDays(iso, n) { var d = parseIso(iso); if (!d) return ''; d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function won(n) { try { return Math.round(Number(n) || 0).toLocaleString('ko-KR') + '원'; } catch (e) { return String(n) + '원'; } }
  function normKey(s) { return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, ''); }
  function jsim(a, b) { try { if (window.WooriProductSense && window.WooriProductSense.jamoSim) return window.WooriProductSense.jamoSim(a, b); } catch (e) {} return normKey(a) === normKey(b) ? 1 : 0; }
  function sameName(a, b) { var x = normKey(a), y = normKey(b); if (!x || !y) return false; if (x === y) return true; if (x.length >= 2 && y.length >= 2 && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0)) return true; return jsim(a, b) >= 0.78; }
  function getJ(k, d) { try { var v = LS().getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function setJ(k, v) { try { LS().setItem(k, JSON.stringify(v)); } catch (e) {} }
  function coupangUrl(q) { return 'https://www.coupang.com/np/search?q=' + encodeURIComponent(String(q || '생필품').trim() || '생필품') + '&sorter=salePriceAsc&lptag=' + COUPANG_TAG; }

  /* ---------------- 재고 읽기 ---------------- */
  function loadStock(opts) {
    opts = opts || {};
    var out = [];
    try {
      for (var i = 0; i < LS().length; i++) {
        var k = LS().key(i); if (!k) continue;
        var kind = '', label = '';
        if (k.indexOf('custom_') === 0) { kind = 'fridge'; label = '냉장'; }
        else if (k.indexOf('pantry_item_') === 0) { kind = 'pantry'; label = '팬트리'; }
        else if (k.indexOf('med_item_') === 0) { kind = 'med'; label = '약'; }
        else continue;
        if (k.indexOf('item_') === 0) continue;
        var o = getJ(k, null); if (!o || !o.name) continue;
        if (o.deleted || o.status === 'deleted' || o.status === 'consumed' || o.status === 'discarded' || /waste|consumed|discarded|cleared/.test(String(o.kind || ''))) continue;
        var qty = Number(o.qty); if (!isFinite(qty)) qty = 1;
        if (qty <= 0) continue;
        out.push({ key: k, kind: kind, kindLabel: label, name: String(o.name), qty: qty, expiry: o.expiry || '', dday: o.expiry ? diffDays(o.expiry, opts.today) : null, zone: o.zone || '', loc: o.loc || '', cat: o.cat || '', obj: o });
      }
    } catch (e) {}
    return out;
  }
  function locLabel(it) {
    if (!it) return '';
    if (it.kind === 'fridge') return it.zone === 'freezer' ? '냉동' : '냉장';
    if (it.kind === 'pantry') return it.cat === 'bath' ? '욕실·생활' : '팬트리';
    return '약';
  }

  /* ---------------- 구매 이력 ---------------- */
  function loadPurchases() { var a = getJ(K_PURCHASE, []); return Array.isArray(a) ? a : []; }
  function recordPurchases(items, meta) {
    meta = meta || {};
    var log = loadPurchases(); var date = meta.date || todayIso();
    (items || []).forEach(function (x) {
      if (!x) return;
      var name = typeof x === 'string' ? x : (x.name || (x.data && x.data.name) || '');
      if (!name) return;
      var qty = Number(x.qty || (x.data && x.data.qty)) || 1;
      var price = Number(x.price || (x.data && x.data.price)) || 0;
      log.push({ date: date, name: String(name), qty: qty, price: price, store: meta.store || meta.merchant || '', at: Date.now() });
    });
    setJ(K_PURCHASE, log.slice(-600));
    return log.length;
  }
  function purchaseHistory(name, opts) {
    opts = opts || {};
    return loadPurchases().filter(function (p) { return p && p.name && sameName(p.name, name); })
      .filter(function (p) { return !opts.before || String(p.date || '') <= String(opts.before); })
      .sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')) || (Number(a.at) || 0) - (Number(b.at) || 0); });
  }

  /* ---------------- 1) 중복 구매 감지 ---------------- */
  function duplicateWarning(name, opts) {
    opts = opts || {};
    var today = opts.today || todayIso();
    var nm = String(name || '').trim();
    var out = { dup: false, name: nm, where: [], recent: null, level: 'none', line: '' };
    if (nm.length < 1) return out;
    var stock = loadStock({ today: today });
    stock.forEach(function (it) {
      if (it.kind === 'med' && opts.foodOnly) return;
      if (sameName(it.name, nm)) out.where.push({ key: it.key, kind: it.kind, kindLabel: locLabel(it), name: it.name, qty: it.qty, expiry: it.expiry, dday: it.dday });
    });
    // 최근 구매 이력 (기본 7일)
    var days = opts.recentDays != null ? Number(opts.recentDays) : 7;
    var hist = purchaseHistory(nm).filter(function (p) { var dd = diffDays(p.date, today); return dd != null && dd <= 0 && dd >= -days; });
    if (hist.length) {
      var last = hist[hist.length - 1]; var ago = Math.abs(diffDays(last.date, today));
      out.recent = { date: last.date, daysAgo: ago, price: last.price || 0, store: last.store || '' };
    }
    var parts = [];
    if (out.where.length) {
      out.dup = true; out.level = 'warn';
      var w = out.where[0];
      parts.push('🧊 ' + w.kindLabel + '에 이미 ' + w.name + ' ' + w.qty + '개' + (w.expiry ? ' (D' + (w.dday >= 0 ? '-' + w.dday : '+' + Math.abs(w.dday)) + ')' : '') + ' 있어요');
      if (out.where.length > 1) parts.push('외 ' + (out.where.length - 1) + '곳');
    }
    if (out.recent) {
      if (!out.dup) { out.dup = true; out.level = 'info'; }
      parts.push((out.recent.daysAgo === 0 ? '오늘' : (out.recent.daysAgo === 1 ? '어제' : out.recent.daysAgo + '일 전')) + (out.recent.store ? ' ' + out.recent.store + '에서' : '') + ' 샀어요' + (out.recent.price ? ' (' + won(out.recent.price) + ')' : ''));
    }
    if (out.dup) out.line = parts.join(' · ') + ' — 또 사요?';
    return out;
  }

  /* ---------------- 2) 재고 소진 예측 ---------------- */
  function depletionForecast(opts) {
    opts = opts || {};
    var today = opts.today || todayIso();
    var soonWindow = opts.soonWindow != null ? Number(opts.soonWindow) : 2;
    var stock = loadStock({ today: today }).filter(function (it) { return it.kind !== 'med'; });
    var out = { items: [], soon: [], alerts: [], line: '' };
    var seen = {};
    stock.forEach(function (it) {
      var k = normKey(it.name); if (!k || seen[k]) return; seen[k] = 1;
      var hist = purchaseHistory(it.name, { before: today });
      if (hist.length < 2) { out.items.push({ name: it.name, qty: it.qty, reason: 'insufficient', history: hist.length }); return; }
      var dates = []; var uniq = {};
      hist.forEach(function (p) { if (!uniq[p.date]) { uniq[p.date] = 1; dates.push(p.date); } });
      if (dates.length < 2) { out.items.push({ name: it.name, qty: it.qty, reason: 'insufficient', history: hist.length }); return; }
      var sum = 0, n = 0;
      for (var i = 1; i < dates.length; i++) { var dd = diffDays(dates[i], dates[i - 1]); if (dd != null && dd > 0) { sum += dd; n++; } }
      if (!n) { out.items.push({ name: it.name, qty: it.qty, reason: 'insufficient', history: hist.length }); return; }
      var cycleDays = Math.max(1, Math.round(sum / n));
      var lastBuy = dates[dates.length - 1];
      var runsOut = addDays(lastBuy, cycleDays);
      var daysLeft = diffDays(runsOut, today);
      var soon = daysLeft <= soonWindow;
      var dTxt = daysLeft > 0 ? ('D-' + daysLeft) : (daysLeft === 0 ? '오늘' : (Math.abs(daysLeft) + '일 지남'));
      var line = '🧊 ' + it.name + ' — ' + cycleDays + '일마다 사요(최근 ' + lastBuy + ') · 다음 구매 예상 ' + runsOut + ' (' + dTxt + ') · 지금 ' + it.qty + '개';
      var row = { name: it.name, qty: it.qty, cycleDays: cycleDays, lastBuy: lastBuy, runsOut: runsOut, daysLeft: daysLeft, soon: soon, reason: 'cycle', line: line };
      out.items.push(row);
      if (soon) { out.soon.push(it.name); out.alerts.push(row); }
    });
    out.items.sort(function (a, b) { return (a.daysLeft == null ? 999 : a.daysLeft) - (b.daysLeft == null ? 999 : b.daysLeft); });
    out.alerts.sort(function (a, b) { return a.daysLeft - b.daysLeft; });
    out.line = out.alerts.length ? ('⏰ 곧 떨어질 때가 됐어요: ' + out.alerts.map(function (x) { return x.name + (x.daysLeft < 0 ? ' (' + Math.abs(x.daysLeft) + '일 지남)' : ' (' + (x.daysLeft === 0 ? '오늘' : 'D-' + x.daysLeft) + ')'); }).join(', ')) : '';
    return out;
  }

  /* ---------------- 3) 임박 재료 → 0원 로컬 레시피 ---------------- */
  var RECIPES = [
    { menu: '두부김치찌개', need: [/두부/, /김치/] },
    { menu: '김치찌개', need: [/김치/, /돼지|목살|삼겹|고기|참치|스팸|햄/] },
    { menu: '두부조림', need: [/두부/, /대파|쪽파|파$|계란|달걀|양파/] },
    { menu: '된장찌개', need: [/된장/, /두부|감자|대파|양파|애호박/] },
    { menu: '계란말이', need: [/계란|달걀/, /대파|쪽파|양파|당근|치즈|햄|스팸/] },
    { menu: '우유계란찜', need: [/우유/, /계란|달걀/] },
    { menu: '프렌치토스트', need: [/우유/, /빵|식빵/] },
    { menu: '치즈 계란말이', need: [/치즈/, /계란|달걀/] },
    { menu: '군만두·만둣국', need: [/만두/] },
    { menu: '부대찌개', need: [/스팸|햄|소시지/, /김치|두부|라면|떡/] },
    { menu: '토마토 파스타', need: [/파스타|스파게티|토마토소스/, /양파|토마토|마늘/] },
    { menu: '닭볶음탕', need: [/닭|치킨/] },
    { menu: '제육볶음', need: [/삼겹살|목살|돼지|앞다리/, /양파|대파|고추장|고춧가루/] },
    { menu: '소고기 불고기', need: [/소고기|불고기|등심|차돌/] },
    { menu: '야채 볶음밥', need: [/양배추|당근|애호박|채소|야채/, /계란|달걀|밥|햄|스팸/] },
    { menu: '과일 샐러드', need: [/사과|바나나|딸기|포도|키위|귤/] },
    { menu: '요거트 과일볼', need: [/요거트|우유/, /사과|바나나|딸기|포도|블루베리|견과|아몬드/] },
    { menu: '시금치 나물', need: [/시금치|나물|고사리|콩나물/] },
    { menu: '참치 샐러드', need: [/참치캔|참치/, /양상추|양배추|상추|오이|토마토/] },
    { menu: '오이 무침', need: [/오이/] },
    { menu: '감자 수프', need: [/감자/, /우유|양파/] },
    { menu: '애호박 부침', need: [/애호박|호박/, /부침가루|밀가루|계란|달걀/] },
    { menu: '두부부침', need: [/두부/] },
    { menu: '계란후라이', need: [/계란|달걀/] },
    { menu: '핫밀크·우유죽', need: [/우유/] },
    { menu: '빵 토스트', need: [/빵|식빵/] },
    { menu: '라면 한 그릇', need: [/라면|컵라면/] },
    { menu: '닭가슴살 샐러드', need: [/닭가슴살/, /채소|양상추|방울토마토|브로콜리|양배추/] },
    { menu: '두부 샐러드', need: [/두부/, /양상추|토마토|오이|양배추/] },
    { menu: '떡볶이', need: [/떡볶이|떡/, /고추장|어묵|라면|치즈/] }
  ];
  function expiryRecipes(opts) {
    opts = opts || {};
    var today = opts.today || todayIso();
    var windowN = opts.window != null ? Number(opts.window) : 3;
    var stock = loadStock({ today: today });
    // 이번 장바구니(저장 전 품목)도 재료로 함께 본다 — 품목({name,…})과 저장용 액션({kind,data:{name,…}}) 둘 다 받는다
    (opts.extra || []).forEach(function (x) {
      if (!x) return;
      var d = x.data || x;
      var exName = x.name || d.name || ''; if (!exName) return;
      var ex = x.expiry || d.expiry || '';
      var kd = x.kind || '';
      stock.push({ key: 'extra', kind: kd === 'pantry_item' ? 'pantry' : (kd === 'med_item' ? 'med' : 'fridge'), name: String(exName), qty: Number(x.qty || d.qty) || 1, expiry: ex, dday: ex ? diffDays(ex, today) : null });
    });
    var food = stock.filter(function (it) { return it.kind !== 'med'; });
    var urgent = food.filter(function (it) { return it.dday != null && it.dday <= windowN; }).sort(function (a, b) { return a.dday - b.dday; });
    var out = { urgent: urgent.map(function (x) { return x.name; }), recipes: [], line: '' };
    if (!urgent.length) { out.line = '임박 재료가 없어요'; return out; }
    var names = food.map(function (it) { return it.name; });
    function findIn(re, list) { for (var i = 0; i < list.length; i++) if (re.test(list[i])) return list[i]; return ''; }
    RECIPES.forEach(function (rec, ri) {
      var needHits = [], ok = true;
      for (var n = 0; n < rec.need.length; n++) {
        var hit = findIn(rec.need[n], names);
        if (!hit) { ok = false; break; }
        needHits.push(hit);
      }
      if (!ok) return;
      var uses = [];
      urgent.forEach(function (u) {
        for (var n2 = 0; n2 < rec.need.length; n2++) {
          if (!rec.need[n2].test(u.name)) continue;
          // 같은 재료의 비슷한 이름(찌개용 두부·두부)은 한 번만 표시
          var dupUse = uses.some(function (x) { return sameName(x, u.name); });
          if (!dupUse) uses.push(u.name);
          break;
        }
      });
      if (!uses.length) return;
      var score = uses.length * 10 + needHits.length - ri * 0.001;
      out.recipes.push({ menu: rec.menu, uses: uses, need: needHits, missing: [], score: score, line: '🍳 ' + rec.menu + ' — 임박 ' + uses.join('·') + ' 사용' });
    });
    out.recipes.sort(function (a, b) { return b.score - a.score; });
    out.recipes = out.recipes.slice(0, 3);
    out.line = out.recipes.length ? ('🍳 임박 재료로: ' + out.recipes.map(function (r) { return r.menu + '(' + r.uses.join('·') + ')'; }).join(' · ')) : ('임박 재료(' + out.urgent.join(', ') + ')로 바로 되는 레시피는 없어요 — 재료를 더 채워 보세요');
    return out;
  }

  /* ---------------- 4) 단가·가격 상승 감지 + 쿠팡 제휴 ---------------- */
  function priceRiseCheck(name, price, opts) {
    opts = opts || {};
    var today = opts.today || todayIso();
    var p = Math.round(Number(price) || 0);
    var out = { found: false, name: name, price: p, prev: null, prevDate: '', diff: 0, pct: 0, rose: false, line: '', link: null, coupangUrl: '', unit: null, ref: null, source: '' };
    if (!name) return out;
    // ① 이전 구매 이력 (오늘 이전 것 중 마지막 가격)
    var hist = purchaseHistory(name, { before: opts.before || today }).filter(function (h) { return h.price > 0 && String(h.date || '') < today; });
    var prev = null, prevDate = '';
    if (hist.length) { var last = hist[hist.length - 1]; prev = Number(last.price); prevDate = last.date || ''; out.source = 'purchase'; }
    // ② 바코드 가격 이력 (있으면 우선)
    if (opts.code) {
      try {
        var BR = window.WooriBarcodeRules; if (BR && BR.priceHistOf) { var ph = BR.priceHistOf(opts.code).filter(function (h) { return h && h.price > 0; }); if (ph.length) { prev = Number(ph[ph.length - 1].price); prevDate = ph[ph.length - 1].at ? new Date(ph[ph.length - 1].at).toISOString().slice(0, 10) : ''; out.source = 'barcode'; } }
      } catch (eBC) {}
    }
    // 💰 v1.0.217 #43971/#43978 — 내 구매 이력 기준 비교 1순위: "저번(MM/DD)엔 ○○원 → 오늘 ○○원"
    if (prev != null && p > 0) {
      out.found = true; out.prev = prev; out.prevDate = prevDate; out.diff = p - prev;
      out.pct = prev > 0 ? Math.round((p - prev) / prev * 1000) / 10 : 0;
      out.rose = p - prev > 0;
      var mmdd = prevDate ? String(prevDate).slice(5).replace('-', '/') : '';
      var head = '저번' + (mmdd ? '(' + mmdd + ')' : '') + '엔 ' + won(prev) + ' → 오늘 ' + won(p);
      if (out.rose) out.line = '📈 ' + name + ' ' + head + ' (+' + won(p - prev) + ' · 저번보다 ' + won(p - prev) + ' 비싸요 +' + out.pct + '%)';
      else if (p < prev) out.line = '📉 ' + name + ' ' + head + ' (-' + won(prev - p) + ' · 저번보다 ' + won(prev - p) + ' 싸요)';
      else out.line = '➖ ' + name + ' ' + head + ' (저번과 같은 가격이에요)';
    }
    // ③ (내부 참고용 · UI에는 표시하지 않음) 시세 평균 대조 — 내 구매 이력이 없을 때만 계산해 두고 화면에는 내력 비교만 보여 준다
    try {
      var B2 = window.WooriBarcodeRules;
      if (B2 && B2.matchPriceRefSync) {
        var m = B2.matchPriceRefSync(name);
        if (m && m.ref && p > 0) {
          out.ref = { name: m.ref.name, avg: m.ref.avg, lo: m.ref.lo, hi: m.ref.hi };
          var d = p - m.ref.avg;
          out.ref.line = d > 0 ? ('평균 ' + won(m.ref.avg) + '보다 ' + won(d) + ' 비싸요' + (m.ref.lo && m.ref.lo < p ? ' (최저 ' + won(m.ref.lo) + ')' : '')) : (d < 0 ? ('평균 ' + won(m.ref.avg) + '보다 ' + won(-d) + ' 싸요 🎉' + (m.ref.lo && p <= m.ref.lo ? ' · 최저가 수준' : '')) : ('평균(' + won(m.ref.avg) + ')과 같은 가격이에요'));
          if (!out.found) { out.found = true; out.rose = d > 0; out.source = 'price-ref'; out.line = '🏷️ ' + name + ' ' + out.ref.line; }
        }
      }
    } catch (eRef) {}
    // ④ 단가 비교 — 용량이 다르면 100g/100ml 당으로 (이전 구매의 용량이 이름·옵션에 있을 때)
    if (opts.qty && window.WooriBarcodeRules && window.WooriBarcodeRules.unitPrice) {
      try {
        var u = window.WooriBarcodeRules.unitPrice(opts.qty, p);
        if (u) { out.unit = u; out.line += (out.line ? ' · ' : '') + u.line; }
      } catch (eU) {}
    }
    // 비싸졌으면 1탭 쿠팡 제휴 링크
    if (out.rose) { out.coupangUrl = coupangUrl(name); out.link = { label: '🛒 쿠팡에서 더 싸게 찾기', url: out.coupangUrl, sponsored: true }; }
    return out;
  }

  /* ---------------- 바구니 미리보기 힌트 (quick-record 연결) ---------------- */
  function previewHints(actions, opts) {
    opts = opts || {};
    var today = opts.today || todayIso();
    var hints = [];
    var seen = {};
    (actions || []).forEach(function (a) {
      if (!a || !a.data) return;
      if (a.kind !== 'fridge_item' && a.kind !== 'pantry_item' && a.kind !== 'med_item') return;
      var nm = a.data.name || a.title || '';
      if (!nm || seen['d:' + normKey(nm)]) return; seen['d:' + normKey(nm)] = 1;
      var w = duplicateWarning(nm, { today: today });
      if (w.dup) hints.push({ icon: '🧊', kind: 'dup', text: w.line });
    });
    try {
      var ex = expiryRecipes({ today: today, extra: (actions || []).filter(function (a) { return a && a.data && a.data.expiry; }) });
      if (ex.recipes && ex.recipes.length) hints.push({ icon: '🍳', kind: 'recipe', text: ex.line });
    } catch (eR) {}
    (actions || []).forEach(function (a) {
      if (!a || !a.data || !a.data.price) return;
      if (a.kind !== 'fridge_item' && a.kind !== 'pantry_item') return;
      var pr = priceRiseCheck(a.data.name, a.data.price, { today: today });
      // v1.0.217 — UI에는 내 구매 이력 기준 비교(저번(MM/DD)엔 → 오늘)만 1순위로 표시 (시세 평균 문구 배지 없음)
      if (pr.found && pr.rose && pr.source !== 'price-ref') hints.push({ icon: '📈', kind: 'price', text: pr.line + (pr.coupangUrl ? ' · ' + pr.coupangUrl : '') });
    });
    return hints.slice(0, 4);
  }

  /* ---------------- 감자 말 질문 (0원 로컬) ---------------- */
  function answerText(t, opts) {
    t = String(t || '').trim(); if (!t) return null;
    opts = opts || {};
    var today = opts.today || todayIso();
    // ① "우유 또 샀어?" / "우유 이미 있어?"
    var dm = /^(.+?)\s*(?:또\s*(?:샀|샀어|샀어요|사게|샀나)|이미\s*(?:있|샀)|또\s*있|중복(?:이야|인가|돼)?)\??$/.exec(t);
    if (dm) {
      var nm = dm[1].replace(/^(?:그|이|저|방금|아까|내가|오늘)\s*/g, '').replace(/\s*(?:거|것)$/g, '').trim();
      if (nm.length >= 1) {
        var w = duplicateWarning(nm, { today: today });
        if (w.dup) return { kind: 'plus', op: 'answer', icon: '🧊', title: '🧊 ‘' + nm + '’ 이미 있어요', lines: [w.line].concat(w.where.length ? ['💡 다 먹고 나서 사도 돼요 — 먼저 산 것부터 써요.'] : []), focus: { tab: 'fridge' } };
        return { kind: 'plus', op: 'answer', icon: '🧊', title: '🧊 ‘' + nm + '’은(는) 없어요', lines: ['냉장고·팬트리·약에 ‘' + nm + '’ 재고가 없어요. 사도 돼요.'], focus: { tab: 'fridge' } };
      }
    }
    // ② "뭐가 곧 떨어져?" / "다음에 뭐 사야 돼?"
    if (/(?:뭐|무엇|어떤\s*것).*(?:떨어|다\s*쓸|다\s*소진|모자라)|떨어질\s*때\s*(?:됐|다\s*됐|돼)|다음\s*(?:구매|살\s*때|장볼)|재고\s*(?:예측|소진)/.test(t)) {
      var f = depletionForecast({ today: today });
      var fl = f.alerts.length ? f.alerts.map(function (x) { return x.line; }) : ['지금은 구매 주기상 곧 떨어질 품목이 없어요. (구매 이력이 2번 이상 쌓이면 주기를 계산해요)'];
      return { kind: 'plus', op: 'answer', icon: '⏰', title: '⏰ 곧 떨어질 때가 된 재고 ' + f.alerts.length + '개', lines: fl.slice(0, 4), focus: { tab: 'fridge' } };
    }
    // ③ "임박 재료로 뭐 해먹지?" / "유통기한 임박 레시피"
    if (/(?:임박|유통\s*기한|소비\s*기한|곧\s*상하).*(?:레시피|메뉴|요리|해\s*먹|뭐\s*먹|저녁|반찬)|(?:레시피|뭐\s*해\s*먹|저녁\s*뭐).*(?:임박|유통|재료)/.test(t)) {
      var r = expiryRecipes({ today: today });
      if (r.recipes.length) return { kind: 'plus', op: 'answer', icon: '🍳', title: '🍳 임박 재료 레시피 ' + r.recipes.length + '개', lines: r.recipes.map(function (x) { return x.line; }).concat(['임박 재료: ' + r.urgent.join(', ') + ' · 0원 로컬 레시피(서버 호출 없음)']), focus: { tab: 'fridge' } };
      return { kind: 'plus', op: 'answer', icon: '🍳', title: '🍳 임박 재료가 없어요', lines: [r.line], focus: { tab: 'fridge' } };
    }
    // ④ "우유 3500원 비싸졌어?" / "우유 단가 얼마야?"
    var pm = /^(.+?)\s*(\d[\d,]*)\s*원(?:짜리)?\s*(?:.*)?(?:비싸|비싸졌|올랐|올라|어때|비교)/.exec(t);
    if (pm) {
      var pname = pm[1].replace(/^(?:그|이|저|방금|지금)\s*/g, '').trim();
      var price = Number(pm[2].replace(/,/g, '')) || 0;
      if (pname && price > 0) {
        var pr = priceRiseCheck(pname, price, { today: today });
        var hasHistPrice = pr.found && pr.source !== 'price-ref';
        var pl = hasHistPrice ? [pr.line] : ['이전 구매 기록이 없어서 비교할 수 없어요.'];
        if (hasHistPrice && pr.link) pl.push(pr.link.label + ' → ' + pr.coupangUrl + ' (쿠팡 파트너스 활동의 일환으로 수수료를 받을 수 있습니다)');
        return { kind: 'plus', op: 'answer', icon: pr.rose ? '📈' : '🏷️', title: (pr.rose ? '📈 ‘' + pname + '’ ' : '🏷️ ‘' + pname + '’ ') + '가격 비교', lines: pl, focus: { tab: 'ledger' } };
      }
    }
    return null;
  }

  window.WooriCrossSense = {
    version: VERSION,
    loadStock: loadStock,
    loadPurchases: loadPurchases,
    recordPurchases: recordPurchases,
    purchaseHistory: purchaseHistory,
    duplicateWarning: duplicateWarning,
    depletionForecast: depletionForecast,
    expiryRecipes: expiryRecipes,
    priceRiseCheck: priceRiseCheck,
    previewHints: previewHints,
    answerText: answerText,
    coupangUrl: coupangUrl,
    sameName: sameName,
    _keys: { PURCHASE: K_PURCHASE, COUPANG_TAG: COUPANG_TAG }
  };
})();
