/* ============================================================
 * 포켓집사 — 🏷️ 바코드 원천 규칙 모듈 (v1.0.209 · 0원 로컬 우선)
 * ------------------------------------------------------------
 * OCR·실시간 스캔·영수증 품목·제품 조회가 모두 이 모듈 하나만 쓴다.
 *   ① EAN-13 / EAN-8 / UPC-A 체크디지트 수학 검증
 *   ② 880… 소매 바코드: 13자리 그대로 키 → 로컬 캐시 → 내장 공공 바코드팩(코레일유통 편의점 → 심평원 의약품)
 *      → Open Food / Beauty / Pet Food Facts(무료·키 없음) → 커뮤니티 사전 훅 → 식약처 훅 → UPCitemdb 무료 훅 → 모르면 unknown
 *   ⑧ 내장 공공 팩(v1.0.210 · www/assets/barcode-packs/, 필요할 때 조각 1개만 lazy-load):
 *      - korail : 코레일유통(주) 역사내 편의점 취급상품 목록(공공데이터포털, 이용허락범위 제한 없음)
 *      - hira   : 건강보험심사평가원 약가마스터 의약품표준코드(공공저작물 제1유형 · 출처표시)
 *      - off    : Open Food/Beauty/Pet/Products Facts 한국 슬라이스(880 또는 south-korea · ODbL)
 *      - recall : 식품안전정보원 회수판매중지 변경내역 → checkRecall(code) 경고
 *      출처 표기: 공공저작물 제1유형 / 코레일유통 / 식품안전정보원 / Contains data from Open Food Facts / Open Beauty Facts / Open Pet Food Facts / Open Products Facts, ODbL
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
  // 🏷️ v1.0.215 #43168 — 사용자가 이름을 1회 고쳐 등록한 내 바코드 (영구)
  var K_MY = 'pjs_my_barcodes';
  function myBarcodeGet(code) { var all = lsGet(K_MY, {}); return all[String(code || '').replace(/\D/g, '')] || null; }
  function myBarcodePut(code, item) {
    var c = String(code || '').replace(/\D/g, '');
    if (!c || !item || !item.name) return null;
    var all = lsGet(K_MY, {});
    var prev = all[c] || {};
    all[c] = { name: String(item.name).trim(), brand: item.brand || prev.brand || '', qty: item.qty || prev.qty || '', price: Number(item.price) || prev.price || 0, at: nowMs(), src: 'my' };
    lsSet(K_MY, all);
    return all[c];
  }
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
  var OFF_HOSTS = { food: 'https://world.openfoodfacts.org', beauty: 'https://world.openbeautyfacts.org', pet: 'https://world.openpetfoodfacts.org' };
  function fetchOff(kind, code) {
    var host = OFF_HOSTS[kind] || OFF_HOSTS.food;
    var url = host + '/api/v2/product/' + encodeURIComponent(code) + '.json?fields=product_name,product_name_ko,brands,quantity,categories_tags,generic_name';
    return fetchJsonTimeout(url, 4500).then(function (j) {
      if (!j || Number(j.status) !== 1 || !j.product) return null;
      var p = j.product;
      var name = norm(p.product_name_ko || p.product_name || p.generic_name || '');
      if (!name) return null;
      var cats = Array.isArray(p.categories_tags) ? p.categories_tags.join(' ') : '';
      return { code: code, name: name, brand: norm(p.brands || ''), qty: norm(p.quantity || ''), category: /beverage|drink|water|coffee/i.test(cats) ? '음료' : (/snack|chips|candy|biscuit/i.test(cats) ? '과자' : ''), src: kind === 'beauty' ? 'openbeautyfacts' : (kind === 'pet' ? 'openpetfoodfacts' : 'openfoodfacts') };
    });
  }
  /** UPCitemdb 무료(Explorer/trial) 훅 — 키 없이 하루 소량 조회. 수입품·공산품 최후 보조 */
  function upcItemDbLookup(code) {
    var url = 'https://api.upcitemdb.com/prod/trial/lookup?upc=' + encodeURIComponent(code);
    return fetchJsonTimeout(url, 4500).then(function (j) {
      if (!j || !Array.isArray(j.items) || !j.items.length) return null;
      var it = j.items[0] || {};
      var name = norm(it.title || it.description || '');
      if (!name) return null;
      return { code: code, name: name, brand: norm(it.brand || ''), qty: norm(it.size || ''), category: '', src: 'upcitemdb' };
    });
  }

  /* ---------- ⑧ 내장 공공 바코드팩 (v1.0.210 · 조각 lazy-load) ---------- */
  var PACK_BASE = 'assets/barcode-packs/';
  var K_PACK_META = 'bc_pack_meta_v1';
  var _packChunk = { korail: {}, hira: {}, off: {} };      // pack -> chunkKey -> {code: item} | false(miss)
  var _packPending = { korail: {}, hira: {}, off: {} };    // pack -> chunkKey -> Promise
  var _recallMem = null, _recallPending = null, _packMetaMem = null;
  function fetchTextTimeout(url, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var to = setTimeout(function () { if (!done) { done = true; resolve(''); } }, ms || 5000);
      try {
        fetch(url).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) { if (!done) { done = true; clearTimeout(to); resolve(String(t || '')); } }).catch(function () { if (!done) { done = true; clearTimeout(to); resolve(''); } });
      } catch (e) { if (!done) { done = true; clearTimeout(to); resolve(''); } }
    });
  }
  function packChunkKey(code) { return String(code || '').slice(5, 7) || 'xx'; }
  function parsePackLine(pack, code, line) {
    var cols = line.split('|');
    if (pack === 'hira') return { code: code, name: norm(cols[1]), brand: norm(cols[2]), spec: norm(cols[3]), qty: norm(cols[3]), medType: norm(cols[4] || ''), category: '', src: 'hira-pack' };
    if (pack === 'off') {
      var srcMap = { food: 'openfoodfacts-pack', beauty: 'openbeautyfacts-pack', pet: 'openpetfoodfacts-pack', products: 'openproductsfacts-pack' };
      var srcTag = cols[5] || 'food';
      return { code: code, name: norm(cols[1]), brand: norm(cols[2]), qty: norm(cols[3]), spec: norm(cols[3]), category: norm(cols[4] || ''), src: srcMap[srcTag] || 'openfoodfacts-pack' };
    }
    return { code: code, name: norm(cols[1]), brand: '', spec: norm(cols[2]), qty: norm(cols[2]), category: norm(cols[3] || ''), src: 'korail-pack' };
  }
  function loadPackChunk(pack, key) {
    if (!pack || !_packChunk[pack]) return Promise.resolve(null);
    if (_packChunk[pack][key] !== undefined) return Promise.resolve(_packChunk[pack][key] || null);
    if (_packPending[pack][key]) return _packPending[pack][key];
    var url = PACK_BASE + pack + '/' + encodeURIComponent(key) + '.txt';
    _packPending[pack][key] = fetchTextTimeout(url, 6000).then(function (txt) {
      var map = {};
      if (txt) {
        var lines = txt.split(/\n+/);
        for (var i = 0; i < lines.length; i++) {
          var ln = lines[i]; if (!ln) continue;
          var bar = ln.indexOf('|'); if (bar < 1) continue;
          var code = ln.slice(0, bar).replace(/[^0-9]/g, '');
          if (!code) continue;
          map[code] = parsePackLine(pack, code, ln);
        }
      }
      _packChunk[pack][key] = (Object.keys(map).length ? map : false);
      return _packChunk[pack][key] || null;
    });
    return _packPending[pack][key];
  }
  /** 내장 팩 조회 — 로컬 캐시 미스 뒤 korail → hira → off(Open*Facts 한국 슬라이스) 순서. 해당 조각 1개만 불러온다 (0원·오프라인) */
  function packLookup(code) {
    var digits = String(code || '').replace(/[^0-9]/g, '');
    if (digits.length < 7) return Promise.resolve(null);
    var key = packChunkKey(digits);
    return loadPackChunk('korail', key).then(function (m) {
      if (m && m[digits]) return m[digits];
      return loadPackChunk('hira', key).then(function (h) {
        if (h && h[digits]) return h[digits];
        return loadPackChunk('off', key).then(function (o) { return (o && o[digits]) || null; });
      });
    });
  }
  /** 회수·판매중지 변경내역(식품안전정보원) — 바코드로 조회. active=true 는 현재 회수 유효 */
  function loadRecall() {
    if (_recallMem) return Promise.resolve(_recallMem);
    if (_recallPending) return _recallPending;
    _recallPending = fetchJsonTimeout(PACK_BASE + 'recall.json', 5000).then(function (arr) {
      var byCode = {};
      var list = Array.isArray(arr) ? arr : [];
      for (var i = 0; i < list.length; i++) {
        var r = list[i] || {}; var c = String(r.c || '').replace(/[^0-9]/g, '');
        if (!c) continue;
        (byCode[c] || (byCode[c] = [])).push(r);
        var p = String(r.p || '').replace(/[^0-9]/g, '');
        if (p && p !== c) (byCode[p] || (byCode[p] = [])).push(r);
      }
      _recallMem = { rows: list.length, byCode: byCode };
      return _recallMem;
    });
    return _recallPending;
  }
  /** 회수 경고 확인 — found / active(현재 회수중) / items[{reason,expiry,date,active}] */
  function checkRecall(code) {
    var digits = String(code || '').replace(/[^0-9]/g, '');
    if (digits.length < 6) return Promise.resolve({ found: false, active: false, items: [] });
    return loadRecall().then(function (rc) {
      var hits = (rc && rc.byCode && rc.byCode[digits]) || [];
      var items = hits.map(function (r) { return { reason: norm(r.r), expiry: norm(r.e), mfg: norm(r.m), date: norm(r.d), active: String(r.a || 'N') === 'Y', note: norm(r.n) }; });
      // 현재 회수중(active) 항목을 앞으로
      items.sort(function (a, b) { return (b.active ? 1 : 0) - (a.active ? 1 : 0); });
      return { found: items.length > 0, active: items.some(function (x) { return x.active; }), items: items };
    });
  }
  /** 버전·출처(attribution) 표기용 메타 — 설정/정보 화면에서 사용 */
  function packMeta() {
    var POSON = '바코드 상품 정보 출처: 코레일유통(주) 역사내 편의점 취급상품 목록·분류체계(공공데이터포털, 이용허락범위 제한 없음) · 건강보험심사평가원 약가마스터 의약품표준코드(공공저작물 제1유형, 출처표시) · 식품안전정보원 회수판매중지 변경내역(공공데이터포털) · Contains data from Open Food Facts / Open Beauty Facts / Open Pet Food Facts / Open Products Facts, ODbL';
    if (_packMetaMem) return Promise.resolve(_packMetaMem);
    return fetchJsonTimeout(PACK_BASE + 'meta.json', 4000).then(function (m) {
      _packMetaMem = m || { attribution: POSON, version: '1.0.210' };
      if (!_packMetaMem.attribution) _packMetaMem.attribution = POSON;
      try { localStorage.setItem(K_PACK_META, JSON.stringify({ version: _packMetaMem.version, attribution: _packMetaMem.attribution, at: nowMs() })); } catch (e) {}
      return _packMetaMem;
    });
  }
  function packMetaSync() {
    if (_packMetaMem && _packMetaMem.attribution) return _packMetaMem.attribution;
    try { var c = JSON.parse(localStorage.getItem(K_PACK_META) || 'null'); if (c && c.attribution) return c.attribution; } catch (e) {}
    return '바코드 상품 정보 출처: 코레일유통(주)·건강보험심사평가원(공공저작물 제1유형, 출처표시)·식품안전정보원·Contains data from Open Food Facts / Open Beauty Facts / Open Pet Food Facts / Open Products Facts, ODbL';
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
      if (sv) return Promise.resolve({ ok: true, source: 'local-store-var', kind: 'store_var', item: sv, info: info, localOnly: true, confidence: 'confirmed', badge: badgeOf('confirmed'), stage: 2 });
      return Promise.resolve({ ok: false, kind: 'store_var', info: info, localOnly: true, reason: 'store_var_unseen', confidence: 'none', badge: badgeOf('none'), stage: 1, clues: parseLabelClues(opts.labelText || ''), searchLinks: searchLinks(code) });
    }
    if (info.kind === 'daiso') {
      var dg = daisoGet(code);
      if (dg) return Promise.resolve({ ok: true, source: 'local-daiso', kind: 'daiso', item: dg, info: info, confidence: 'confirmed', badge: badgeOf('confirmed'), stage: 2 });
      return Promise.resolve({ ok: false, kind: 'daiso', info: info, reason: 'daiso_unknown', confidence: 'none', badge: badgeOf('none'), stage: 2, clues: parseLabelClues(opts.labelText || ''), searchLinks: searchLinks(code) });
    }
    if (info.kind === 'retail' && info.valid === false) {
      var fixed = fixCheckDigit(code);
      return Promise.resolve({ ok: false, kind: 'retail', info: info, reason: 'bad_checkdigit', candidates: fixed.slice(0, 3), confidence: 'none', badge: badgeOf('none') });
    }
    var lc = myBarcodeGet(code);
    if (lc) return Promise.resolve(enrichBarcodeResult({ ok: true, source: 'my-barcode', kind: info.kind, item: lc, info: info, localOnly: true, stage: 1 }, code, opts));
    lc = cacheGet(code);
    if (lc) return Promise.resolve(enrichBarcodeResult({ ok: true, source: 'local-cache', kind: info.kind, item: lc, info: info, stage: 2 }, code, opts));
    // ① 내장 공공 바코드팩 (코레일유통 편의점 → 심평원 의약품) — 로컬 파일, 0원·오프라인. 조각 1개만 lazy-load
    var packP = packLookup(code).then(function (pit) {
      if (pit && pit.name) { var savedPack = cachePut(code, pit); return { ok: true, source: pit.src || 'barcode-pack', kind: info.kind, item: savedPack, info: info, stage: 1 }; }
      return null;
    });
    return packP.then(function (hit) {
      if (hit) return enrichBarcodeResult(hit, code, opts);
      if (opts.noNetwork) return enrichBarcodeResult({ ok: false, kind: info.kind, info: info, reason: 'offline_miss' }, code, opts);
      var isBeauty = !!opts.beauty;
      var order = opts.noFallbackNet ? [] : (isBeauty ? ['beauty', 'food', 'pet'] : ['food', 'beauty', 'pet']);
      var chain = Promise.resolve(null);
      order.forEach(function (kind) {
        chain = chain.then(function (it) { return it || fetchOff(kind, code); });
      });
      return chain.then(function (it) {
        if (it) return it;
        return communityLookup(code);
      }).then(function (it) {
        if (it) return it;
        return safetyLookup(code);
      }).then(function (it) {
        if (it) return it;
        return opts.noFallbackNet ? null : upcItemDbLookup(code);
      }).then(function (it) {
        if (it && it.name) { var saved = cachePut(code, it); return enrichBarcodeResult({ ok: true, source: it.src || 'community', kind: info.kind, item: saved, info: info, stage: 3 }, code, opts); }
        // 모르는 코드 — 대기 목록에 남긴다 (AI 1회 물어보거나 직접 등록하면 영구 캐시)
        var pd = lsGet(K_PENDING, {}); pd[code] = { code: code, at: nowMs() }; lsSet(K_PENDING, pd);
        return enrichBarcodeResult({ ok: false, kind: info.kind, info: info, reason: 'unknown', stage: 3 }, code, opts);
      });
    });
  }

  /* ============================================================
   * 🏷️ v1.0.211 — 4단계 조회 사다리 · 신뢰도 3단 배지 · 옆 글씨 교차검증 · 가격 비교
   * ------------------------------------------------------------
   * ① 확실 ✓   : 내장 공공팩 / 개인 사전(수동·영수증 학습) / 옆 글씨 교차검증 통과
   * ② 확인 필요: 온라인 단일 출처(Open*Facts 라이브·UPCitemdb 등)만으로 찾음 — 교차검증 안 됨
   * ③ 미등록   : 어디에도 없음 — 단서(읽힌 글씨)만 보여 주고 앞면·직접등록·1탭 검색으로 안내(억지 추측 금지)
   * ============================================================ */
  var K_PRICE = 'bc_price_hist_v1';
  function badgeOf(conf) { return conf === 'confirmed' ? '확실 ✓' : (conf === 'check' ? '확인 필요' : '미등록'); }
  function isPackSource(src) { return /-pack$/.test(String(src || '')) || src === 'local-daiso' || src === 'local-store-var'; }
  /** 바코드 옆 글씨(OCR)에서 단서를 뽑는다 — 용량·열량·제조사 */
  function parseLabelClues(text) {
    var t = String(text || '');
    var out = { qty: '', kcal: 0, maker: '', raw: norm(t).slice(0, 80) };
    var q = /(\d+(?:\.\d+)?)\s*(kg|g|ml|mL|ML|L|l)(?![A-Za-z])/.exec(t);
    if (q) out.qty = q[1] + q[2].toLowerCase();
    var k = /(\d{2,4})\s*(?:kcal|Kcal|KCAL|칼로리)/.exec(t);
    if (k) out.kcal = Number(k[1]) || 0;
    var mk = /(?:제조\s*원?|제조사|제조자|유통전문판매원|판매원)\s*[:：]?\s*([^\n]{2,18})/.exec(t);
    if (mk) out.maker = norm(mk[1]);
    return out;
  }
  /** 바코드+옆 글씨 교차검증 — 항목 이름·브랜드·용량이 글씨와 서로 맞는지 */
  function crossCheckLabel(item, labelText) {
    var lt = String(labelText || '');
    if (!item || !lt.trim()) return { checked: false, matched: false, notes: [] };
    var ltK = normKey(lt); var notes = [];
    var nameK = normKey(item.name || ''); var brandK = normKey(item.brand || ''); var qtyK = normKey(item.qty || item.spec || '');
    var volumeNum = (/(\d+(?:\.\d+)?)\s*(?:kg|g|ml|l)\b/i.exec(lt) || [])[1] || '';
    var nameHit = false;
    if (nameK.length >= 2) {
      for (var i = 0; i + 2 <= nameK.length; i += 2) { var seg = nameK.slice(i, i + 2); if (seg.length >= 2 && ltK.indexOf(seg) >= 0) { nameHit = true; break; } }
    }
    var brandHit = !!(brandK && brandK.length >= 2 && ltK.indexOf(brandK) >= 0);
    var qtyHit = !!(volumeNum && (qtyK.indexOf(volumeNum) >= 0 || ltK.indexOf(volumeNum) >= 0) && qtyK.indexOf(volumeNum) >= 0);
    if (nameHit) notes.push('이름 일치');
    if (brandHit) notes.push('제조사·브랜드 일치');
    if (qtyHit) notes.push('용량 일치');
    return { checked: true, matched: nameHit || brandHit || qtyHit, notes: notes };
  }
  /** 결과에 신뢰도·배지·단서·검색 링크·가격 비교 한 줄을 붙인다 */
  function enrichBarcodeResult(r, code, opts) {
    opts = opts || {};
    var clues = parseLabelClues(opts.labelText || '');
    r.clues = clues;
    if (r.ok && r.item) {
      var src = String(r.source || r.item.src || '');
      var xc = crossCheckLabel(r.item, opts.labelText || '');
      r.crossCheck = xc;
      var conf;
      if (isPackSource(src) || r.item.src === 'manual' || r.item.src === 'receipt') conf = 'confirmed';
      else if (r.stage === 1) conf = 'confirmed';
      else if (xc.checked && xc.matched) conf = 'confirmed';
      else conf = 'check';
      // 온라인 라이브 단일 출처는 옆 글씨 교차검증 실패 시 '확인 필요'
      if ((/open(food|beauty|pet|products)facts$/.test(src) || src === 'upcitemdb') && !(xc.checked && xc.matched)) conf = 'check';
      r.confidence = conf; r.badge = badgeOf(conf);
      if (!r.stage) r.stage = isPackSource(src) ? 1 : 2;
    } else {
      r.confidence = 'none'; r.badge = badgeOf('none');
      r.searchLinks = searchLinks(code);
      if (!r.stage) r.stage = 3;
    }
    return r;
  }
  /** 미등록 바코드 — 1탭 외부 검색 링크 (네이버·구글) */
  function searchLinks(code) {
    var c = String(code || '').replace(/[^0-9A-Za-z]/g, '');
    if (!c) return [];
    var q = encodeURIComponent(c + ' 바코드');
    return [
      { label: '🔎 네이버에서 이 번호 찾기', engine: 'naver', url: 'https://m.search.naver.com/search.naver?query=' + q },
      { label: '🔎 구글에서 이 번호 찾기', engine: 'google', url: 'https://www.google.com/search?q=' + q }
    ];
  }
  /** 직접 등록(4단계) — 개인 사전 영구 학습(pjs_my_barcodes) + 공용 사전 후보 제출 · 가격 이력 기록 */
  function registerManual(code, item, opts) {
    opts = opts || {};
    var c = String(code || '').replace(/[^0-9]/g, '');
    if (!c || !item || !item.name) return null;
    var mine = myBarcodePut(c, item);
    var saved = cachePut(c, { name: item.name, brand: item.brand || '', qty: item.qty || '', price: item.price || 0, store: opts.store || '', src: 'manual', category: item.category || '' });
    if (mine) saved.my = true;
    try { if (window.WooriBarcodeCommunity && typeof window.WooriBarcodeCommunity.contribute === 'function') window.WooriBarcodeCommunity.contribute(c, { name: saved.name, brand: saved.brand || '' }); } catch (e) {}
    if (item.price > 0) recordPrice(c, item.price, { store: opts.store || '', qty: saved.qty || '' });
    return saved;
  }
  /* ---------- 💰 같은 바코드 최저가·단위당 단가 기억 ---------- */
  function readPriceHist() { return lsGet(K_PRICE, {}); }
  function priceHistOf(code) { var all = readPriceHist(); return Array.isArray(all[String(code || '').replace(/[^0-9]/g, '')]) ? all[String(code || '').replace(/[^0-9]/g, '')] : []; }
  function recordPrice(code, price, opts) {
    opts = opts || {};
    var c = String(code || '').replace(/[^0-9]/g, '');
    var p = Math.round(Number(price) || 0);
    if (!c || !(p > 0)) return null;
    var all = readPriceHist();
    var arr = Array.isArray(all[c]) ? all[c] : [];
    if (arr.length && arr[arr.length - 1].price === p && arr[arr.length - 1].store === (opts.store || '')) { arr[arr.length - 1].at = nowMs(); }
    else arr.push({ price: p, store: norm(opts.store || ''), qty: norm(opts.qty || ''), at: nowMs() });
    all[c] = arr.slice(-20);
    lsSet(K_PRICE, all);
    return all[c];
  }
  function unitPrice(qtyText, price) {
    var t = String(qtyText || '');
    var p = Math.round(Number(price) || 0);
    var m = /(\d+(?:\.\d+)?)\s*(kg|g|ml|mL|ML|L|l)(?![A-Za-z])/.exec(t);
    if (!m || !(p > 0)) return null;
    var val = Number(m[1]); var u = m[2].toLowerCase();
    var isMass = (u === 'kg' || u === 'g');
    var base = u === 'kg' ? val * 1000 : (u === 'g' ? val : (u === 'l' ? val * 1000 : val));
    if (!(base > 0)) return null;
    var per100 = Math.round((p / base) * 100);
    return { per100: per100, unit: '100' + (isMass ? 'g' : 'ml'), line: '100' + (isMass ? 'g' : 'ml') + '당 ' + per100.toLocaleString('ko-KR') + '원' };
  }
  /* ---------- 🇰🇷 참가격(한국소비자원) 전국 평균가 비교 — v1.0.212 ---------- */
  var _priceRefMem = null, _priceRefPending = null;
  function loadPriceRef() {
    if (_priceRefMem) return Promise.resolve(_priceRefMem);
    if (_priceRefPending) return _priceRefPending;
    _priceRefPending = fetchJsonTimeout(PACK_BASE + 'price-ref.json', 4000).then(function (j) {
      var rows = (j && Array.isArray(j.rows)) ? j.rows : [];
      _priceRefMem = { inspect: (j && j.inspect) || '', source: (j && j.source) || '', rows: rows.map(function (r) { return { name: norm(r[0]), avg: Number(r[1]) || 0, lo: Number(r[2]) || 0, hi: Number(r[3]) || 0, cat: norm(r[4] || '') }; }) };
      return _priceRefMem;
    });
    return _priceRefPending;
  }
  function priceRefKey(s) { return String(s || '').replace(/\(.*?\)/g, ' ').replace(/[\s·,.\-()\[\]]/g, '').toLowerCase(); }
  function priceRefTokens(s) { return String(s || '').replace(/\(.*?\)/g, ' ').split(/[\s·,.\-()\[\]\/]+/).map(function (x) { return x.length >= 2 ? x.toLowerCase() : ''; }).filter(Boolean); }
  /** 상품명(부분·자모 유사 포함)으로 참가격 요약 찾기 — 동기 버전(캐시된 경우만) */
  function matchPriceRefSync(name) {
    if (!_priceRefMem || !_priceRefMem.rows || !_priceRefMem.rows.length) return null;
    return matchPriceRefIn(_priceRefMem.rows, name);
  }
  function matchPriceRefIn(rows, name) {
    var key = priceRefKey(name); if (key.length < 2) return null;
    var toks = priceRefTokens(name);
    var best = null;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i]; var rk = priceRefKey(r.name); if (rk.length < 2) continue;
      var sc = 0;
      if (rk === key) sc = 1;
      else if (rk.indexOf(key) >= 0 || key.indexOf(rk) >= 0) sc = 0.85 + 0.1 * Math.min(key.length, rk.length) / Math.max(key.length, rk.length);
      else {
        var rt = priceRefTokens(r.name), hit = 0;
        for (var t = 0; t < toks.length; t++) { for (var u = 0; u < rt.length; u++) { if (rt[u] === toks[t]) { hit++; break; } } }
        if (toks.length && hit) sc = 0.5 * hit / toks.length;
        try { var PS = window.WooriProductSense; if (PS && PS.jamoSim) { var js = PS.jamoSim(key, rk); if (js > 0.72 && js > sc) sc = js * 0.95; } } catch (eJ) {}
      }
      if (sc >= 0.72 && (!best || sc > best.score)) best = { ref: r, score: sc };
    }
    return best;
  }
  /** 참가격 전국 평균가와 비교 1줄 — 예: "전국 평균 1,474원보다 226원 비싸요 (최저 1,290원)" / "전국 평균보다 400원 싸요 🎉" */
  function priceRefCompareAsync(name, price) {
    return loadPriceRef().then(function (mem) {
      var m = matchPriceRefIn(mem.rows, name);
      if (!m) return { found: false, line: '' };
      var r = m.ref, p = Math.round(Number(price) || 0), line = '';
      if (p > 0 && r.avg > 0) {
        var d = p - r.avg;
        if (d > 0) line = '전국 평균 ' + r.avg.toLocaleString('ko-KR') + '원보다 ' + d.toLocaleString('ko-KR') + '원 비싸요' + (r.lo && r.lo < p ? ' (최저 ' + r.lo.toLocaleString('ko-KR') + '원)' : '');
        else if (d < 0) line = '전국 평균 ' + r.avg.toLocaleString('ko-KR') + '원보다 ' + (-d).toLocaleString('ko-KR') + '원 싸요 🎉' + (r.lo && p <= r.lo ? ' · 최저가 수준' : '');
        else line = '전국 평균(' + r.avg.toLocaleString('ko-KR') + '원)과 같은 가격이에요';
      } else line = '전국 평균 ' + r.avg.toLocaleString('ko-KR') + '원' + (r.lo ? ' (최저 ' + r.lo.toLocaleString('ko-KR') + '원)' : '');
      return { found: true, name: r.name, avg: r.avg, lo: r.lo, hi: r.hi, cat: r.cat, inspect: mem.inspect, score: m.score, line: line + ' · 참가격 ' + (mem.inspect || '') };
    }).catch(function () { return { found: false, line: '' }; });
  }
  /** 이번 가격 vs 저번·최저 비교 — "저번보다 200원 비싸요" / "최저가예요" 1줄 */
  function priceCompare(code, price, opts) {
    opts = opts || {};
    var p = Math.round(Number(price) || 0);
    var hist = priceHistOf(code);
    var prev = null, min = null;
    for (var i = 0; i < hist.length; i++) { var h = hist[i]; if (!h || !(h.price > 0)) continue; if (prev == null) prev = h.price; if (min == null || h.price < min) min = h.price; }
    var out = { code: code, price: p, prev: prev, min: min, count: hist.length, diffPrev: 0, isLowest: false, line: '', unit: unitPrice(opts.qty || '', p) };
    if (!(p > 0)) return out;
    if (prev != null && prev > 0) {
      out.diffPrev = p - prev;
      if (p > prev) out.line = '저번보다 ' + (p - prev).toLocaleString('ko-KR') + '원 비싸요' + (min != null && min < p ? ' · 최저 ' + min.toLocaleString('ko-KR') + '원' : '');
      else if (p < prev) { out.isLowest = (min == null || p <= min); out.line = '저번보다 ' + (prev - p).toLocaleString('ko-KR') + '원 싸요' + (out.isLowest ? ' · 최저가예요 🎉' : ' · 최저 ' + min.toLocaleString('ko-KR') + '원'); }
      else { out.isLowest = (min == null || p <= min); out.line = '저번과 같은 값이에요' + (out.isLowest ? ' · 최저가예요 🎉' : ' · 최저 ' + min.toLocaleString('ko-KR') + '원'); }
    } else {
      out.isLowest = true;
      out.line = '처음 보는 가격이에요 — 이 바코드의 기준 가격으로 기억할게요';
    }
    if (out.unit) out.line += (out.line ? ' · ' : '') + out.unit.line;
    return out;
  }
  /** 4단계 사다리 — resolveCode 결과에 단계·배지·단서·검색 링크·가격 비교를 함께 돌려준다 */
  function lookupLadder(raw, opts) {
    opts = opts || {};
    return resolveCode(raw, opts).then(function (r) {
      try {
        r.clues = r.clues || parseLabelClues(opts.labelText || '');
        if (r.ok && r.item) {
          var cmp = (opts.price > 0) ? priceCompare((r.info && r.info.code) || raw, opts.price, { qty: (opts.qty || r.item.qty || r.item.spec || '') }) : null;
          if (cmp) r.priceCompare = cmp;
          r.summaryLine = (r.badge || badgeOf(r.confidence)) + ' · ' + (r.item.name || '') + (r.item.brand ? ' · ' + r.item.brand : '') + (r.item.qty || r.item.spec ? ' · ' + (r.item.qty || r.item.spec) : '') + (r.crossCheck && r.crossCheck.notes && r.crossCheck.notes.length ? ' · 교차검증: ' + r.crossCheck.notes.join(' ') : '') + (cmp && cmp.line ? ' · ' + cmp.line : '');
        } else {
          r.summaryLine = '미등록 — ' + (r.clues && (r.clues.qty || r.clues.kcal || r.clues.maker) ? ('읽힌 단서: ' + [r.clues.qty, r.clues.kcal ? r.clues.kcal + 'kcal' : '', r.clues.maker].filter(Boolean).join(' · ') + ' · ') : '') + '앞면을 비추거나 번호로 직접 찾아 주세요';
        }
      } catch (e) {}
      return r;
    });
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
    lookupLadder: lookupLadder,
    badgeOf: badgeOf,
    parseLabelClues: parseLabelClues,
    crossCheckLabel: crossCheckLabel,
    searchLinks: searchLinks,
    registerManual: registerManual,
    myBarcodeGet: myBarcodeGet,
    myBarcodePut: myBarcodePut,
    priceCompare: priceCompare,
    recordPrice: recordPrice,
    loadPriceRef: loadPriceRef,
    matchPriceRefSync: matchPriceRefSync,
    priceRefCompareAsync: priceRefCompareAsync,
    priceHistOf: priceHistOf,
    unitPrice: unitPrice,
    packLookup: packLookup,
    loadPackChunk: loadPackChunk,
    packChunkKey: packChunkKey,
    checkRecall: checkRecall,
    packMeta: packMeta,
    packMetaSync: packMetaSync,
    upcItemDbLookup: upcItemDbLookup,
    learnFromReceiptText: learnFromReceiptText,
    learnItemsWithBarcodes: learnItemsWithBarcodes,
    mergeCosmeticFrames: mergeCosmeticFrames,
    pendingList: pendingList,
    _keys: { CACHE: K_CACHE, STORE: K_STORE, DAISO: K_DAISO, PENDING: K_PENDING, PRICE: K_PRICE }
  };
})();
