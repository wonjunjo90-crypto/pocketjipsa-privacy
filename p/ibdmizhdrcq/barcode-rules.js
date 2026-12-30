/* ============================================================
 * 포켓집사 — 🏷️ 바코드 원천 규칙 모듈 (v1.0.209 · 0원 로컬 우선)
 * ------------------------------------------------------------
 * OCR·실시간 스캔·영수증 품목·제품 조회가 모두 이 모듈 하나만 쓴다.
 *   ① EAN-13 / EAN-8 / UPC-A 체크디지트 수학 검증
 *   ② 880… 소매 바코드: 13자리 그대로 키 → 로컬 캐시 → Open Food Facts / Open Beauty Facts(무료·키 없음)
 *      → 커뮤니티 사전 훅 → 식약처 훅(키 등록되면 자동 사용) → 모르면 unknown (AI 1회 또는 직접 등록 → 영구 학습)
 *   ③ 20~29 점내 가변 바코드: 1~2 접두 / 3~7 PLU / 8~12 가격(원) 또는 중량(g)
 *      → 전역 community-dict 절대 오염 금지 · (매장 + 앞 7자리) 로컬 키로만 저장 · OCR 라벨 이름 있으면 병합
 *   ④ 쿠팡 내부 ‘S…’ 바코드는 무시
 *   ⑤ 다이소 7자리 코드 [1038188] ↔ 품명·가격 로컬 사전
 *   ⑥ 영수증에 함께 찍힌 880 바코드·다이소 코드는 품명·매장·가격·카테고리와 함께 자동 학습
 *   ⑦ 화장품 3컷(앞면 이름/브랜드/용량 · 뒷면 정식명/판매원/SPF·PA·PAO · 바닥 EXP/MFG) 병합
 * ============================================================ */
(function () {
  'use strict';
  var K_CACHE = 'bc_cache_v1';
  var K_STORE = 'bc_store_var_v1';
  var K_DAISO = 'bc_daiso_v1';
  var K_PENDING = 'bc_unknown_v1';
  var MAX_CACHE = 600;

  function lsGet(k, def) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return (v && typeof v === 'object') ? v : def; } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function normKey(s) { return norm(s).toLowerCase().replace(/[\s()\[\]{}·\-_/.,'"~!?%*+=&]/g, ''); }
  function nowMs() { return Date.now(); }

  /* ---------- ① 체크디지트 ---------- */
  function validateEan(raw) {
    var code = String(raw == null ? '' : raw).replace(/[^0-9]/g, '');
    if (!code) return { valid: false, type: 'none', code: '' };
    var type = code.length === 13 ? 'EAN-13' : (code.length === 12 ? 'UPC-A' : (code.length === 8 ? 'EAN-8' : 'OTHER'));
    if (type === 'OTHER') return { valid: false, type: type, code: code };
    var digits = code.split('').map(Number);
    var check = digits.pop();
    var sum = 0;
    // 오른쪽(검사 숫자 바로 왼쪽)부터 가중치 3,1,3,1…
    for (var i = digits.length - 1, w = 3; i >= 0; i--, w = (w === 3 ? 1 : 3)) sum += digits[i] * w;
    var calc = (10 - (sum % 10)) % 10;
    return { valid: calc === check, type: type, code: code, expected: calc, actual: check };
  }
  /** 한 자리 오타 복구 시도 — 체크디지트가 맞는 후보 1개만 돌려준다 */
  function fixCheckDigit(raw) {
    var code = String(raw || '').replace(/[^0-9]/g, '');
    if (code.length !== 13 && code.length !== 12 && code.length !== 8) return [];
    var out = [];
    for (var p = 0; p < code.length; p++) {
      for (var d = 0; d <= 9; d++) {
        if (String(d) === code[p]) continue;
        var cand = code.slice(0, p) + d + code.slice(p + 1);
        if (validateEan(cand).valid) out.push(cand);
      }
    }
    return out;
  }

  /* ---------- ② 분류 ---------- */
  function isCoupangInternal(code) { return /^S[A-Z0-9]{5,}$/i.test(String(code || '').trim()); }
  function isStoreVar(code) {
    var c = String(code || '').replace(/[^0-9]/g, '');
    if (c.length !== 13) return false;
    var p2 = c.slice(0, 2);
    return p2 >= '20' && p2 <= '29';
  }
  function isDaisoCode(code) {
    var s = String(code || '').trim();
    return /^\[?\d{7}\]?$/.test(s) && !/^\d{8,}$/.test(s.replace(/[^0-9]/g, ''));
  }
  function parseStoreVar(code) {
    var c = String(code || '').replace(/[^0-9]/g, '');
    if (!isStoreVar(c)) return null;
    var val = Number(c.slice(7, 12));
    return { kind: 'store_var', code: c, prefix: c.slice(0, 2), plu: c.slice(2, 7), value: val, priceWon: val, weightG: null };
  }
  /** 20~29 가변 바코드: 8~12번째 숫자가 가격(원)인지 중량(g)인지 — 1000 이상이면 가격으로 본다 */
  function parseStoreVarSmart(code) {
    var p = parseStoreVar(code); if (!p) return null;
    if (p.value >= 1000) { p.priceWon = p.value; p.weightG = null; }
    else { p.priceWon = null; p.weightG = p.value; }
    return p;
  }
  function classify(raw) {
    var s = norm(raw);
    if (!s) return { kind: 'none' };
    if (isCoupangInternal(s)) return { kind: 'ignore', reason: 'coupang_internal', code: s };
    var digits = s.replace(/[^0-9]/g, '');
    if (isStoreVar(digits)) { var pv = parseStoreVarSmart(digits); pv.barcode = digits; return pv; }
    if (digits.length === 13 || digits.length === 12 || digits.length === 8) {
      var v = validateEan(digits);
      return { kind: 'retail', code: digits, type: v.type, valid: v.valid, country: digits.slice(0, 3), ean8: digits.length === 8 };
    }
    if (isDaisoCode(s)) return { kind: 'daiso', code: s.replace(/[^0-9]/g, '') };
    if (digits.length === 7) return { kind: 'daiso', code: digits };   // 다이소 7자리(대괄호 없는 경우)
    if (digits.length >= 6) return { kind: 'other', code: digits };
    return { kind: 'other', code: s };
  }
  /** 글자 속 바코드 후보 추출 — 영수증 OCR 텍스트에서 880… 13자리·다이소 7자리[..]를 찾는다 */
  function extractCodesFromText(text) {
    var t = String(text || '');
    var out = []; var seen = {};
    function add(code, raw) { code = String(code || '').replace(/[^0-9]/g, ''); if (!code || seen[code]) return; seen[code] = 1; out.push({ code: code, raw: raw || code }); }
    var re13 = /(?:^|[^0-9])((?:880|88)\d{11})(?![0-9])/g; var m;
    while ((m = re13.exec(t))) { if (validateEan(m[1]).valid) add(m[1]); }
    var reD = /\[(\d{7})\]/g;
    while ((m = reD.exec(t))) add(m[1], m[0]);
    var reVar = /(?:^|[^0-9])(2[0-9]\d{11})(?![0-9])/g;
    while ((m = reVar.exec(t))) { var v = m[1]; if (validateEan(v).valid) add(v); }
    return out;
  }

  /* ---------- ③ 로컬 캐시 ---------- */
  function cacheGet(code) { var c = lsGet(K_CACHE, {}); return c[code] || null; }
  function cachePut(code, item) {
    if (!code || !item || !item.name) return null;
    var c = lsGet(K_CACHE, {});
    var prev = c[code] || {};
    c[code] = {
      code: code, name: norm(item.name || prev.name), brand: norm(item.brand || prev.brand || ''),
      store: norm(item.store || prev.store || ''), price: Number(item.price != null ? item.price : (prev.price || 0)) || 0,
      category: norm(item.category || prev.category || ''), qty: norm(item.qty || prev.qty || ''),
      src: item.src || prev.src || 'manual', count: (Number(prev.count) || 0) + 1, at: nowMs()
    };
    var keys = Object.keys(c);
    if (keys.length > MAX_CACHE) { keys.sort(function (a, b) { return (c[a].at || 0) - (c[b].at || 0); }); for (var i = 0; i < keys.length - MAX_CACHE; i++) delete c[keys[i]]; }
    lsSet(K_CACHE, c); return c[code];
  }
  function cacheCount() { return Object.keys(lsGet(K_CACHE, {})).length; }

  function storeVarKey(code, store) {
    var c = String(code || '').replace(/[^0-9]/g, '');
    return ('store|' + normKey(store || '미지정') + '|' + c.slice(0, 7));
  }
  function storeVarGet(code, store) { var d = lsGet(K_STORE, {}); return d[storeVarKey(code, store)] || null; }
  function storeVarPut(code, store, item) {
    if (!isStoreVar(code) || !item || !item.name) return null;
    var d = lsGet(K_STORE, {}); var k = storeVarKey(code, store);
    var p = parseStoreVarSmart(code);
    d[k] = { key: k, code: String(code).replace(/[^0-9]/g, ''), store: norm(store || ''), name: norm(item.name), price: Number(item.price != null ? item.price : (p && p.priceWon) || 0) || 0, category: norm(item.category || ''), at: nowMs(), count: ((d[k] && d[k].count) || 0) + 1 };
    lsSet(K_STORE, d); return d[k];
  }
  function daisoGet(code) { var d = lsGet(K_DAISO, {}); return d[String(code).replace(/[^0-9]/g, '')] || null; }
  function daisoPut(code, item) {
    var c = String(code || '').replace(/[^0-9]/g, ''); if (c.length !== 7 || !item || !item.name) return null;
    var d = lsGet(K_DAISO, {}); d[c] = { code: c, name: norm(item.name), price: Number(item.price || 0) || 0, category: norm(item.category || ''), at: nowMs(), count: ((d[c] && d[c].count) || 0) + 1 };
    lsSet(K_DAISO, d); return d[c];
  }

  /* ---------- ④ 무료 공개 DB (키 없음) ---------- */
  function fetchJsonTimeout(url, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var to = setTimeout(function () { if (!done) { done = true; resolve(null); } }, ms || 4500);
      try {
        fetch(url, { headers: { 'Accept': 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (!done) { done = true; clearTimeout(to); resolve(j); } }).catch(function () { if (!done) { done = true; clearTimeout(to); resolve(null); } });
      } catch (e) { if (!done) { done = true; clearTimeout(to); resolve(null); } }
    });
  }
  function fetchOff(kind, code) {
    var host = kind === 'beauty' ? 'https://world.openbeautyfacts.org' : 'https://world.openfoodfacts.org';
    var url = host + '/api/v2/product/' + encodeURIComponent(code) + '.json?fields=product_name,product_name_ko,brands,quantity,categories_tags,generic_name';
    return fetchJsonTimeout(url, 4500).then(function (j) {
      if (!j || Number(j.status) !== 1 || !j.product) return null;
      var p = j.product;
      var name = norm(p.product_name_ko || p.product_name || p.generic_name || '');
      if (!name) return null;
      var cats = Array.isArray(p.categories_tags) ? p.categories_tags.join(' ') : '';
      return { code: code, name: name, brand: norm(p.brands || ''), qty: norm(p.quantity || ''), category: /beverage|drink|water|coffee/i.test(cats) ? '음료' : (/snack|chips|candy|biscuit/i.test(cats) ? '과자' : ''), src: kind === 'beauty' ? 'openbeautyfacts' : 'openfoodfacts' };
    });
  }
  /** 커뮤니티 사전 훅 (선택) — window.WooriBarcodeCommunity.lookup(code) → Promise<item|null> */
  function communityLookup(code) {
    try { var cc = window.WooriBarcodeCommunity; if (cc && typeof cc.lookup === 'function') return Promise.resolve(cc.lookup(code)).catch(function () { return null; }); } catch (e) {}
    return Promise.resolve(null);
  }
  /** 식약처(식품안전나라 I2570) 훅 (선택 · 키 등록되면 자동 사용, 없으면 null) */
  function safetyLookup(code) {
    try { var f = window.WooriFoodSafetyLookup; if (f && typeof f.lookup === 'function') return Promise.resolve(f.lookup(code)).catch(function () { return null; }); } catch (e) {}
    return Promise.resolve(null);
  }

  /** 코드 하나를 끝까지 해석: 로컬 → OFF/OBF → 커뮤니티 → 식약처 훅 → unknown */
  function resolveCode(raw, opts) {
    opts = opts || {};
    var info = classify(raw);
    if (info.kind === 'ignore' || info.kind === 'none') return Promise.resolve({ ok: false, kind: info.kind, info: info });
    var code = info.code;
    if (info.kind === 'store_var') {
      var sv = storeVarGet(code, opts.store || '');
      if (sv) return Promise.resolve({ ok: true, source: 'local-store-var', kind: 'store_var', item: sv, info: info, localOnly: true });
      return Promise.resolve({ ok: false, kind: 'store_var', info: info, localOnly: true, reason: 'store_var_unseen' });
    }
    if (info.kind === 'daiso') {
      var dg = daisoGet(code);
      if (dg) return Promise.resolve({ ok: true, source: 'local-daiso', kind: 'daiso', item: dg, info: info });
      return Promise.resolve({ ok: false, kind: 'daiso', info: info, reason: 'daiso_unknown' });
    }
    if (info.kind === 'retail' && info.valid === false) {
      var fixed = fixCheckDigit(code);
      return Promise.resolve({ ok: false, kind: 'retail', info: info, reason: 'bad_checkdigit', candidates: fixed.slice(0, 3) });
    }
    var lc = cacheGet(code);
    if (lc) return Promise.resolve({ ok: true, source: 'local-cache', kind: info.kind, item: lc, info: info });
    if (opts.noNetwork) return Promise.resolve({ ok: false, kind: info.kind, info: info, reason: 'offline_miss' });
    var isBeauty = !!opts.beauty;
    var chain = fetchOff(isBeauty ? 'beauty' : 'food', code).then(function (it) {
      if (it) return it;
      return fetchOff(isBeauty ? 'food' : 'beauty', code);
    }).then(function (it) {
      if (it) return it;
      return communityLookup(code);
    }).then(function (it) {
      if (it) return it;
      return safetyLookup(code);
    }).then(function (it) {
      if (it && it.name) { var saved = cachePut(code, it); return { ok: true, source: it.src || 'community', kind: info.kind, item: saved, info: info }; }
      // 모르는 코드 — 대기 목록에 남긴다 (AI 1회 물어보거나 직접 등록하면 영구 캐시)
      var pd = lsGet(K_PENDING, {}); pd[code] = { code: code, at: nowMs() }; lsSet(K_PENDING, pd);
      return { ok: false, kind: info.kind, info: info, reason: 'unknown' };
    });
    return chain;
  }

  /* ---------- ⑤ 영수증·라벨 텍스트에서 자동 학습 ---------- */
  /** 영수증 OCR 본문에서 "880바코드 … 품명 … 금액" 또는 "품명 … 880바코드" 줄을 찾아 로컬 캐시에 영구 학습 */
  function learnFromReceiptText(text, opts) {
    opts = opts || {};
    var t = String(text || '');
    var store = opts.store || ''; var learned = [];
    var lines = t.split(/\n+/).map(function (x) { return norm(x); }).filter(Boolean);
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var m = /(?:^|\s|\()((?:880|88)\d{11})(?:\s|\)|$)/.exec(ln);
      if (m && validateEan(m[1]).valid) {
        var code = m[1];
        var rest = ln.replace(m[1], ' ').replace(/[\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
        // 같은 줄에 품명이 있으면, 없으면 아래 1~2줄의 품명 줄을 본다
        var nameCand = rest.replace(/^[\d,.\s*x]+/, '').replace(/[\d,]+원?$/, '').trim();
        if (!nameCand || nameCand.length < 2 || /^[\d\s.,]+$/.test(nameCand) || !/[가-힣A-Za-z]/.test(nameCand)) {
          var n1 = lines[i + 1] || ''; var n2 = lines[i + 2] || '';
          nameCand = /[가-힣A-Za-z]{2,}/.test(n1.replace(/\d{6,}/g, '')) ? n1.replace(/^[\d\s.+*-]+/, '').trim() : (n2.replace(/^[\d\s.+*-]+/, '').trim());
        }
        // 금액: 같은 줄 또는 아래 1~2줄에서 "수량 금액" 패턴
        var amt = 0;
        var am = /(\d{1,3}(?:,\d{3})+|\d{3,6})(?:\s*원)?\s*$/.exec(rest);
        if (am) amt = Number(am[1].replace(/,/g, '')) || 0;
        if (!amt) { var nx = (lines[i + 1] || '') + ' ' + (lines[i + 2] || ''); var an = /(\d{1,3}(?:,\d{3})+)\s*$/.exec(nx.trim()); if (an) amt = Number(an[1].replace(/,/g, '')) || 0; }
        if (nameCand && nameCand.length >= 2 && nameCand.length <= 40) {
          var saved = cachePut(code, { name: nameCand, store: store, price: amt, src: 'receipt', category: opts.category || '' });
          learned.push({ code: code, name: saved.name, price: amt, src: 'receipt' });
        }
      }
    }
    // 다이소 7자리 코드 [1038188] ↔ 품명·가격
    var reD = /\[(\d{7})\]/g, dm;
    while ((dm = reD.exec(t))) {
      var dc = dm[1]; var line = (t.split('\n').find(function (x) { return x.indexOf('[' + dc + ']') >= 0; }) || '');
      var nmD = line.replace('[' + dc + ']', ' ').replace(/[\d,]+원?/g, ' ').replace(/\s+/g, ' ').trim();
      var prD = /([\d,]+)\s*원/.exec(line.slice(line.indexOf('[' + dc + ']')));
      if (nmD && nmD.length >= 2 && /[가-힣A-Za-z]/.test(nmD)) {
        var sd = daisoPut(dc, { name: nmD, price: prD ? Number(prD[1].replace(/,/g, '')) : 0 });
        if (sd) learned.push({ code: dc, name: sd.name, price: sd.price, src: 'daiso' });
      }
    }
    return learned;
  }
  /** OCR 품목과 바코드를 짝지어 영구 학습 — 영수증에 바코드·품목이 인라인으로 찍힌 경우 (emart24·동울산마트 등) */
  function learnItemsWithBarcodes(items, text, store) {
    var codes = extractCodesFromText(text);
    var out = [];
    (items || []).forEach(function (it) {
      if (!it || !it.name) return;
      var nk = normKey(it.name);
      if (!nk) return;
      // 텍스트에서 같은 줄에 품목 이름이 있는 바코드만 짝짓는다 (없으면 짝짓지 않음 — 바코드 날조 금지)
      var lines = String(text || '').split(/\n+/);
      for (var li = 0; li < lines.length; li++) {
        var line = lines[li];
        if (normKey(line).indexOf(nk.slice(0, Math.min(6, nk.length))) < 0) continue;
        var mc = /((?:880|88)\d{11})/.exec(line);
        if (!mc || !validateEan(mc[1]).valid) continue;
        var saved = cachePut(mc[1], { name: it.name, store: store || '', price: it.amount || 0, src: 'receipt', category: '' });
        out.push({ code: mc[1], name: saved.name, price: it.amount || 0 });
        break;
      }
    });
    return out;
  }

  /* ---------- ⑥ 화장품 3컷 병합 ---------- */
  function mergeCosmeticFrames(frames) {
    var out = { name: '', brand: '', shade: '', volume: '', officialName: '', distributor: '', spf: '', pa: '', pao: 0, exp: '', mfg: '', lot: '' };
    (frames || []).forEach(function (f) {
      var t = String(f || '');
      var flat = t.replace(/[ \t]+/g, ' ');
      var m;
      if ((m = /(SPF\s*\d{1,3}\s*\+{0,4}(?:\s*PA\+{1,4})?)/i.exec(flat))) out.spf = norm(m[1]).toUpperCase();
      if (!out.pa && (m = /(PA\+{1,4})/i.exec(flat))) out.pa = m[1].toUpperCase();
      if ((m = /\b(6|12|24)\s*M\b/.exec(flat)) || (m = /개봉\s*후\s*(6|12|24)\s*개월/.exec(flat))) out.pao = Number(m[1]);
      // EXP / MFG — 로트번호(예: 4X7K, B24A)는 날짜로 인정하지 않는다
      var em = /(?:EXP|EA|사용기한|유통기한)\s*[:.]?\s*(20\d{2})\s*[.\-\/년]\s*(\d{1,2})(?:\s*[.\-\/월]\s*(\d{1,2}))?/i.exec(flat) || /(20\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/.exec(flat);
      if (em) out.exp = em[1] + '-' + String(em[2]).padStart(2, '0') + (em[3] ? '-' + String(em[3]).padStart(2, '0') : '');
      var mm = /(?:MFG|제조|제조일)\s*[:.]?\s*(20\d{2})\s*[.\-\/년]\s*(\d{1,2})(?:\s*[.\-\/월]\s*(\d{1,2}))?/i.exec(flat);
      if (mm) out.mfg = mm[1] + '-' + String(mm[2]).padStart(2, '0') + (mm[3] ? '-' + String(mm[3]).padStart(2, '0') : '');
      var lm = /(?:LOT|제조번호|로트)\s*[:.]?\s*([A-Z0-9]{4,10})/i.exec(flat);
      if (lm && !/\d{4}/.test(lm[1].slice(0, 2))) out.lot = lm[1];
      if (!out.officialName && (m = /(?:정식\s*품명|제품명|품명)\s*[:：]?\s*([^\n]{2,40})/.exec(flat))) out.officialName = norm(m[1]);
      if (!out.distributor && (m = /(?:판매원|화장품책임판매업자|책임판매원|유통전문판매원)\s*[:：]?\s*([^\n]{2,30})/.exec(flat))) out.distributor = norm(m[1]);
      if (!out.volume && (m = /(\d{2,4})\s*(ml|mL|ML|g)\b/.exec(flat))) out.volume = m[1] + m[2];
      if (!out.shade && (m = /(?:호\s*수|컬러|색상|SHADE)\s*[:：]?\s*([0-9A-Za-z가-힣]{1,10})/i.exec(flat))) out.shade = norm(m[1]);
    });
    return out;
  }

  function pendingList() { return lsGet(K_PENDING, {}); }

  window.WooriBarcodeRules = {
    version: '1.0.0',
    validateEan: validateEan,
    fixCheckDigit: fixCheckDigit,
    classify: classify,
    parseStoreVar: parseStoreVar,
    parseStoreVarSmart: parseStoreVarSmart,
    isStoreVar: isStoreVar,
    isDaisoCode: isDaisoCode,
    isCoupangInternal: isCoupangInternal,
    extractCodesFromText: extractCodesFromText,
    cacheGet: cacheGet, cachePut: cachePut, cacheCount: cacheCount,
    storeVarKey: storeVarKey, storeVarGet: storeVarGet, storeVarPut: storeVarPut,
    daisoGet: daisoGet, daisoPut: daisoPut,
    resolveCode: resolveCode,
    learnFromReceiptText: learnFromReceiptText,
    learnItemsWithBarcodes: learnItemsWithBarcodes,
    mergeCosmeticFrames: mergeCosmeticFrames,
    pendingList: pendingList,
    _keys: { CACHE: K_CACHE, STORE: K_STORE, DAISO: K_DAISO, PENDING: K_PENDING }
  };
})();
