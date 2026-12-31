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
  //    v1.0.217 #43990 — 바코드 ↔ 확정 상품명 ↔ 앞면 초경량 지문(fp) 3종 세트를 함께 영구 저장
  var K_MY = 'pjs_my_barcodes';
  var K_FP = 'pjs_front_fp_v1';          // { [fingerprint]: { code, name, at, count } } — 복원 불가 소형 해시
  // 🧬 v1.0.218 — 앞면 벡터 지문 (MobileNet-V3 Small 1024차원 · int8 양자화 base64 = 1,024바이트/상품)
  //    { [code]: { e: base64(int8 x1024), s: scale, name, at } } · 복원 불가 · 기기 안
  var K_EMB = 'pjs_front_emb_v2';
  var EMB_MATCH = 0.86;      // 코사인 ≥ 0.86 → 같은 상품으로 일치
  var EMB_CANDIDATE = 0.78;  // 0.78~0.86 → 후보 힌트 (1탭 선택)
  var EMB_DIM = 1024;
  var EMB_MAX = 300;
  var K_REWARD = 'pjs_barcode_reward_v1'; // { date:'YYYY-MM-DD', codes:[], granted:false, grantedAt:0, total:0 }
  // 🎯 v1.0.217 #43870 — 실물 정답 사전 (기존 코레일팩 8801043037105 · 109g 는 절대 덮어쓰지 않는다!)
  var PINNED_ANSWERS = {
    '8801043047661': {
      code: '8801043047661', name: '농심 보글보글 부대찌개 큰사발면', brand: '농심', qty: '92g', spec: '92g',
      kcal: 410, category: '용기면', form: '용기면', storage: '팬트리(실온)', zone: 'pantry', loc: 'room_temp',
      src: 'pinned-answer', price: 0, note: '실물 정답 · 410 kcal · 용기면 · 팬트리(실온)'
    }
  };
  function pinnedAnswerGet(code) {
    var c = String(code || '').replace(/[^0-9]/g, '');
    var p = PINNED_ANSWERS[c];
    if (!p) return null;
    // 복사본 반환 (호출부가 수정해도 원본 사전 불변)
    return { code: p.code, name: p.name, brand: p.brand, qty: p.qty, spec: p.spec, kcal: p.kcal, category: p.category, form: p.form, storage: p.storage, zone: p.zone, loc: p.loc, src: p.src, price: p.price, note: p.note };
  }
  function myBarcodeGet(code) { var all = lsGet(K_MY, {}); return all[String(code || '').replace(/\D/g, '')] || null; }
  function myBarcodePut(code, item) {
    var c = String(code || '').replace(/\D/g, '');
    if (!c || !item || !item.name) return null;
    var all = lsGet(K_MY, {});
    var prev = all[c] || {};
    all[c] = {
      name: String(item.name).trim(), brand: item.brand || prev.brand || '', qty: item.qty || prev.qty || '',
      price: Number(item.price) || prev.price || 0, at: nowMs(), src: 'my',
      // v1.0.217 — 3종 세트 기억(상품명·용량/kcal·형태·보관위치·앞면 지문)
      kcal: Number(item.kcal) || Number(prev.kcal) || 0, category: item.category || prev.category || '',
      form: item.form || prev.form || '', storage: item.storage || prev.storage || '', zone: item.zone || prev.zone || '',
      fp: item.fp || item.fingerprint || prev.fp || '', fpAt: (item.fp || item.fingerprint) ? nowMs() : (prev.fpAt || 0),
      fpCount: ((Number(prev.fpCount) || 0) + ((item.fp || item.fingerprint) && item.fp !== prev.fp ? 1 : 0)) || (prev.fp ? 1 : 0),
      // 🧬 v1.0.218 — 앞면 1024차원 벡터 지문 (int8 base64 + scale)
      emb: item.emb || item.embedding || prev.emb || '', embScale: Number(item.embScale || item.embeddingScale || prev.embScale) || 0,
      embAt: (item.emb || item.embedding) ? nowMs() : (prev.embAt || 0)
    };
    lsSet(K_MY, all);
    return all[c];
  }
  /* ---------- 🖼️ 앞면 초경량 지문 저장소 (복원 불가 · 해시 거리 비교) ---------- */
  function hammingHex(a, b) {
    a = String(a || '').replace(/[^0-9a-f]/gi, '').toLowerCase(); b = String(b || '').replace(/[^0-9a-f]/gi, '').toLowerCase();
    if (!a || !b || a.length !== b.length) return 999;
    var d = 0;
    for (var i = 0; i < a.length; i++) {
      var x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
      while (x) { d += x & 1; x >>= 1; }
    }
    return d;
  }
  function fpPut(fp, info) {
    var f = String(fp || '').replace(/[^0-9a-f]/gi, '').toLowerCase();
    if (f.length < 8 || !info || !info.code) return null;
    var all = lsGet(K_FP, {});
    var prev = all[f] || {};
    all[f] = { code: String(info.code).replace(/\D/g, ''), name: String(info.name || prev.name || '').trim(), at: nowMs(), count: (Number(prev.count) || 0) + 1 };
    var keys = Object.keys(all);
    if (keys.length > 400) { keys.sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0); }); for (var i = 0; i < keys.length - 400; i++) delete all[keys[i]]; }
    lsSet(K_FP, all);
    return all[f];
  }
  /** 지문 하나로 내 기억에서 가장 가까운 바코드 상품 찾기 (해밍 거리 ≤ 10/64) */
  function findByFingerprint(fp) {
    var f = String(fp || '').replace(/[^0-9a-f]/gi, '').toLowerCase();
    if (f.length < 8) return null;
    var all = lsGet(K_FP, {});
    var best = null;
    Object.keys(all).forEach(function (k) {
      var dist = hammingHex(f, k);
      if (dist <= 10 && (!best || dist < best.distance)) {
        var e = all[k] || {}; var my = myBarcodeGet(e.code) || {};
        best = { distance: dist, fp: k, code: e.code, name: my.name || e.name || '', item: my.name ? my : null, at: e.at || 0 };
      }
    });
    return best;
  }
  /* ---------- 🧬 v1.0.218 앞면 벡터 지문 저장소 (int8 base64 · 복원 불가 · 기기 안) ---------- */
  function b64ToInt8(b64) {
    try {
      var s = String(b64 || ''); if (!s) return null;
      if (typeof atob !== 'function') return null;
      var bin = atob(s); var n = bin.length; if (!n) return null;
      var out = new Int8Array(n);
      for (var i = 0; i < n; i++) { var c = bin.charCodeAt(i); if (c > 127) c -= 256; out[i] = c; }
      return out;
    } catch (e) { return null; }
  }
  function embPut(code, b64, scale, name) {
    var c = String(code || '').replace(/\D/g, '');
    if (!c || !b64) return null;
    var q = b64ToInt8(b64); if (!q || q.length !== EMB_DIM) return null;
    var all = lsGet(K_EMB, {});
    all[c] = { e: String(b64), s: Number(scale) || 0, name: String(name || (all[c] && all[c].name) || '').trim(), at: nowMs() };
    var keys = Object.keys(all);
    if (keys.length > EMB_MAX) { keys.sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0); }); for (var i = 0; i < keys.length - EMB_MAX; i++) delete all[keys[i]]; }
    lsSet(K_EMB, all);
    return all[c];
  }
  function embGet(code) { var all = lsGet(K_EMB, {}); return all[String(code || '').replace(/\D/g, '')] || null; }
  function embDelete(code) { var all = lsGet(K_EMB, {}); var c = String(code || '').replace(/\D/g, ''); if (all[c]) { delete all[c]; lsSet(K_EMB, all); return true; } return false; }
  function embList() {
    var all = lsGet(K_EMB, {});
    return Object.keys(all).map(function (c) {
      var e = all[c] || {}; var my = myBarcodeGet(c) || {};
      return { code: c, name: my.name || e.name || '', at: e.at || 0 };
    }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  }
  /** 저장된 int8 벡터 → L2 정규화된 Float32Array (없으면 null) */
  function embVectorOf(code) {
    var e = embGet(code); if (!e || !e.e) return null;
    var q = b64ToInt8(e.e); if (!q || q.length !== EMB_DIM) return null;
    var sc = Number(e.s) || 0; var v = new Float32Array(EMB_DIM); var n = 0;
    for (var i = 0; i < EMB_DIM; i++) { v[i] = q[i] * sc; n += v[i] * v[i]; }
    n = Math.sqrt(n); if (n > 0) for (var j = 0; j < EMB_DIM; j++) v[j] /= n;
    return v;
  }
  function cosineArr(a, b) {
    if (!a || !b || a.length !== b.length) return 0;
    var dot = 0, na = 0, nb = 0;
    for (var i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    if (na <= 0 || nb <= 0) return 0;
    return dot / Math.sqrt(na * nb);
  }
  /** 1024차원 벡터로 내 기억(pjs_front_emb_v2)에서 가장 닮은 상품 찾기 (0원 · 기기 안) */
  function findByEmbedding(vec, opts) {
    if (!vec || vec.length !== EMB_DIM) return null;
    opts = opts || {};
    var match = opts.match != null ? Number(opts.match) : EMB_MATCH;
    var cand = opts.candidate != null ? Number(opts.candidate) : EMB_CANDIDATE;
    var all = lsGet(K_EMB, {});
    var best = null;
    Object.keys(all).forEach(function (c) {
      var v = embVectorOf(c); if (!v) return;
      var cos = cosineArr(vec, v);
      if (cos >= cand && (!best || cos > best.cosine)) {
        var my = myBarcodeGet(c) || {}; var e = all[c] || {};
        best = { code: c, name: my.name || e.name || '', item: my && my.name ? my : null, cosine: cos, tier: cos >= match ? 'match' : 'candidate', at: e.at || 0 };
      }
    });
    return best;
  }
  /** 3종 세트 기억 — 바코드 ↔ 확정 상품명 ↔ 앞면 초경량 지문(복원 불가) ↔ 🧬 벡터 지문을 동시에 영구 저장 */
  function rememberTriple(code, item) {
    item = item || {};
    var fp = item.fp || item.fingerprint || '';
    var emb = item.emb || item.embedding || '';
    var embScale = Number(item.embScale || item.embeddingScale) || 0;
    var saved = myBarcodePut(code, Object.assign({}, item, { fp: fp, emb: emb, embScale: embScale }));
    if (!saved) return null;
    if (fp) { try { fpPut(fp, { code: code, name: saved.name }); } catch (eFp) {} }
    if (emb) { try { embPut(code, emb, embScale, saved.name); } catch (eEmb) {} }
    return saved;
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
    // 📷 v1.0.219 — 바코드 아래 인쇄된 숫자가 "8 801043 047661" · "8-801043-047661" 처럼 끊겨 있어도 13자리로 이어 읽는다 (체크디짓 통과분만)
    var joined = t.replace(/(\d)[\s\-]+(?=\d)/g, '$1');
    if (joined !== t) {
      var re13j = /(?:^|[^0-9])((?:880|88)\d{11})(?![0-9])/g; var mj;
      while ((mj = re13j.exec(joined))) { if (validateEan(mj[1]).valid) add(mj[1]); }
    }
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
    // 🎯 v1.0.217 #43870 — 실물 정답 사전(핀포인트)을 내장 팩보다 먼저 (88.104.3047661 등)
    var pin = pinnedAnswerGet(code);
    if (pin) return Promise.resolve(enrichBarcodeResult({ ok: true, source: 'pinned-answer', kind: info.kind, item: pin, info: info, localOnly: true, stage: 1, confidence: 'confirmed' }, code, opts));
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
  /** 이번 가격 vs 내 구매 이력 비교 (v1.0.217 #43971/#43978) — "저번(12/30)엔 1,500원 → 오늘 1,700원 (+200원)" 1줄.
   *  · 참가격 전국 평균가 비교는 UI에서 제거하고 내 구매 이력 기준 비교만 1순위로 유지한다. */
  function priceCompare(code, price, opts) {
    opts = opts || {};
    var p = Math.round(Number(price) || 0);
    var hist = priceHistOf(code);
    var prev = null, prevAt = 0, min = null;
    for (var i = 0; i < hist.length; i++) { var h = hist[i]; if (!h || !(h.price > 0)) continue; if (prev == null || (Number(h.at) || 0) >= prevAt) { prev = h.price; prevAt = Number(h.at) || 0; } if (min == null || h.price < min) min = h.price; }
    var out = { code: code, price: p, prev: prev, prevAt: prevAt, prevDate: '', min: min, count: hist.length, diffPrev: 0, isLowest: false, line: '', unit: unitPrice(opts.qty || '', p) };
    if (!(p > 0)) return out;
    function won(n) { return Number(n).toLocaleString('ko-KR') + '원'; }
    if (prev != null && prev > 0) {
      out.diffPrev = p - prev;
      var d = new Date(prevAt || Date.now());
      var mmdd = (prevAt ? String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0') : '');
      out.prevDate = mmdd;
      var head = '저번' + (mmdd ? '(' + mmdd + ')' : '') + '엔 ' + won(prev) + ' → 오늘 ' + won(p);
      if (p > prev) out.line = head + ' (+' + won(p - prev) + ')' + (min != null && min < p ? ' · 최저 ' + won(min) : '');
      else if (p < prev) { out.isLowest = (min == null || p <= min); out.line = head + ' (-' + won(prev - p) + ')' + (out.isLowest ? ' · 최저가예요 🎉' : ' · 최저 ' + won(min)); }
      else { out.isLowest = (min == null || p <= min); out.line = head + ' (같은 값)' + (out.isLowest ? ' · 최저가예요 🎉' : ' · 최저 ' + won(min)); }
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

  /* ============================================================
   * 🔎 v1.0.217 #43978 — 0원 내장 바코드팩 키워드 역검색 (바코드 없어도 0원 매칭)
   * ------------------------------------------------------------
   * · 앞면 OCR/음성에서 읽힌 제조사 + 핵심 단어 + 용량/형태로 내장 팩(코레일·심평원·Open Facts)을 역검색.
   * · 경량 인덱스: assets/barcode-packs/reverse/{pack}.idx.gz — 이름 2글자(바이그램) → 100조각 비트마스크.
   *   · 필요할 때만(바코드 미스캔 시) 조각 1~3개를 lazy-load 한다 (기기 밖 전송 0 · 0원).
   * · 반드시 3중 불일치 검문(제조사 · 용량 30% · 식품군/포장)을 통과한 후보만 반환한다.
   * · 1등이 확실하면 best, 후보가 2개 이상이면 candidates(1초 선택 칩) 로 돌려준다.
   * ============================================================ */
  var REV_PACKS = ['korail', 'hira', 'off'];
  var _revIdx = { korail: null, hira: null, off: null };
  var _revIdxPending = { korail: null, hira: null, off: null };
  var _revChunkCache = {};
  var _revChunkPending = {};
  function b64ToBytes(b64) {
    try {
      var s = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      var bin = atob(s); var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch (e) { return new Uint8Array(0); }
  }
  function fetchBufferTimeout(url, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var to = setTimeout(function () { if (!done) { done = true; resolve(null); } }, ms || 6000);
      try {
        fetch(url).then(function (r) { return r.ok ? r.arrayBuffer() : null; }).then(function (b) { if (!done) { done = true; clearTimeout(to); resolve(b); } }).catch(function () { if (!done) { done = true; clearTimeout(to); resolve(null); } });
      } catch (e) { if (!done) { done = true; clearTimeout(to); resolve(null); } }
    });
  }
  function gunzipToText(buf) {
    try {
      if (!buf) return Promise.resolve('');
      var u8 = new Uint8Array(buf);
      // 서버가 Content-Encoding: gzip 으로 자동 해제해 줬으면 그대로 UTF-8 텍스트로 읽는다
      if (!(u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b)) {
        try { return Promise.resolve(new TextDecoder('utf-8').decode(u8)); } catch (eTd) { return Promise.resolve(''); }
      }
      if (typeof DecompressionStream === 'function' && typeof Response === 'function' && typeof Blob === 'function') {
        return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text().catch(function () { return ''; });
      }
    } catch (e) {}
    return Promise.resolve('');
  }
  function parseRevIndex(txt) {
    var out = { keys: [], map: {} };
    String(txt || '').split(/\n+/).forEach(function (ln) {
      ln = ln.trim(); if (!ln) return;
      if (ln.indexOf('#keys=') === 0) { out.keys = ln.slice(6).split(','); return; }
      var p = ln.indexOf(':'); if (p < 1) return;
      out.map[ln.slice(0, p)] = ln.slice(p + 1);
    });
    return out;
  }
  function loadRevIndex(pack) {
    if (_revIdx[pack]) return Promise.resolve(_revIdx[pack]);
    if (_revIdxPending[pack]) return _revIdxPending[pack];
    _revIdxPending[pack] = fetchBufferTimeout(PACK_BASE + 'reverse/' + pack + '.idx.gz', 6000).then(function (buf) {
      if (buf) {
        return gunzipToText(buf).then(function (txt) {
          if (txt) { _revIdx[pack] = parseRevIndex(txt); return _revIdx[pack]; }
          return loadRevIndexPlain(pack);
        });
      }
      // Android APK: aapt 가 .gz 자산을 풀어 .idx(평문)로 넣는다 → 평문 경로로 이어서 시도
      return loadRevIndexPlain(pack);
    });
    return _revIdxPending[pack];
  }
  function loadRevIndexPlain(pack) {
    return fetchTextTimeout(PACK_BASE + 'reverse/' + pack + '.idx', 6000).then(function (txt) {
      if (!txt || txt.indexOf('#keys=') !== 0) { _revIdx[pack] = false; return null; }
      _revIdx[pack] = parseRevIndex(txt);
      return _revIdx[pack];
    });
  }
  function loadRevChunk(pack, key) {
    var ck = pack + '|' + key;
    if (_revChunkCache[ck]) return Promise.resolve(_revChunkCache[ck]);
    if (_revChunkPending[ck]) return _revChunkPending[ck];
    _revChunkPending[ck] = fetchTextTimeout(PACK_BASE + pack + '/' + encodeURIComponent(key) + '.txt', 5000).then(function (txt) {
      var rows = [];
      String(txt || '').split(/\n+/).forEach(function (ln) {
        if (!ln) return; var bar = ln.indexOf('|'); if (bar < 1) return;
        var code = ln.slice(0, bar).replace(/[^0-9]/g, ''); if (!code) return;
        rows.push(parsePackLine(pack, code, ln));
      });
      _revChunkCache[ck] = rows; return rows;
    });
    return _revChunkPending[ck];
  }
  function revNorm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^가-힣a-z0-9]/g, ''); }
  var REV_STOP_UNITS = { kcal: 1, kg: 1, ml: 1, pack: 1, the: 1, and: 1, with: 1, for: 1 };
  /** 검색어 키 추출 — 한글 토막은 2글자 바이그램, 영문 단어는 3글자 이상 통째 토큰 (생성기와 동일 규칙 · 낱말 경계 넘지 않음) */
  function reverseQueryBigrams(text) {
    var toks = String(text || '').toLowerCase().split(/[^가-힣a-z0-9]+/);
    var out = [], seen = {};
    function add(k) { if (!k || seen[k]) return; if (REV_STOP_UNITS[k]) return; seen[k] = 1; out.push(k); }
    toks.forEach(function (tk) {
      if (!tk || /^[0-9]+$/.test(tk)) return;
      var hang = tk.replace(/[^가-힣]/g, '');
      for (var i = 0; i < hang.length - 1; i++) add(hang.slice(i, i + 2));
      var words = tk.match(/[a-z]{3,}/g) || [];
      words.forEach(function (w) { if (!REV_STOP_UNITS[w]) add(w); });
    });
    if (!out.length) {
      // 붙여 쓴 한글(공백 없음)만 마지막 보완 — 영문/숫자만 있으면 키 없음
      var sc = revNorm(text);
      for (var j = 0; j < sc.length - 1; j++) { var bg = sc.slice(j, j + 2); if (/^[가-힣]{2}$/.test(bg)) add(bg); }
    }
    return out;
  }
  function bigramsOfName(name) { return reverseQueryBigrams(name); }
  /** 후보 점수 — 3중 불일치 검문 실패는 -1 (반환 자체를 안 함) */
  function reverseScore(query, item) {
    try {
      var q = String(query || '');
      var candText = [item.name, item.brand || '', item.spec || item.qty || '', item.kcal ? item.kcal + ' kcal' : '', item.category || '', item.form || '', item.storage || ''].join(' ');
      var PSr = window.WooriProductSense;
      if (PSr && typeof PSr.mismatchReasons === 'function') {
        if (PSr.mismatchReasons(q, candText).length) return -1;
      }
      var qm = PSr && PSr.parseProductMeta ? PSr.parseProductMeta(q) : null;
      var qNorm = revNorm(q.replace(/(\d+(?:\.\d+)?)\s*(?:kg|g|ml|mL|L|l|kcal|입|개|봉|포|팩|병|캔|박스)/gi, ' '));
      var nNorm = revNorm(String(item.name || '').replace(/^.*?\)/, ''));
      if (!nNorm) nNorm = revNorm(item.name || '');
      var sim = 0;
      try { if (PSr && PSr.jamoSim) sim = PSr.jamoSim(qNorm, nNorm); } catch (eSim) {}
      var qTokens = String(q).split(/[^가-힣A-Za-z0-9]+/).filter(function (t) { return t.length >= 2 && !/^[0-9]+$/.test(t) && !/^[0-9]/.test(t) && !/^(?:kcal|kg|ml|g|l)$/i.test(t); });
      var nc = revNorm([item.name, item.brand || '', item.spec || '', item.category || ''].join(''));
      var tokHit = 0; qTokens.forEach(function (t) { if (nc.indexOf(revNorm(t)) >= 0) tokHit++; });
      var qb = bigramsOfName(q), nbSet = {}; bigramsOfName([item.name, item.brand || ''].join(' ')).forEach(function (b) { nbSet[b] = 1; });
      var bgHit = 0; qb.forEach(function (b) { if (nbSet[b]) bgHit++; });
      var bgRatio = qb.length ? bgHit / qb.length : 0;
      var score = sim * 5 + tokHit * 1.2 + bgRatio * 4;
      var cm = PSr && PSr.parseProductMeta ? PSr.parseProductMeta(candText) : null;
      if (qm && cm) {
        if (qm.maker && cm.maker && qm.maker === cm.maker) score += 1.5;
        if (qm.vol > 0 && cm.vol > 0) score += (Math.abs(qm.vol - cm.vol) / Math.max(qm.vol, cm.vol) < 0.05 ? 1.5 : 0);
        if (qm.kcal > 0 && cm.kcal > 0 && qm.kcal === cm.kcal) score += 0.8;
        if (qm.group && cm.group && qm.group === cm.group) score += 0.5;
      }
      // 최소 근거: 글자 유사도가 높거나, 핵심 바이그램이 절반 이상 겹치고 2개 이상
      if (!(sim >= 0.72 || (bgRatio >= 0.5 && bgHit >= 2) || (tokHit >= 2 && bgHit >= 1))) return -1;
      return Math.round(score * 100) / 100;
    } catch (e) { return -1; }
  }
  function revItemOut(it, score, pack) {
    return {
      code: it.code, name: it.name, brand: it.brand || '', qty: it.qty || it.spec || '', spec: it.spec || it.qty || '',
      kcal: Number(it.kcal) || 0, category: it.category || '', form: it.form || it.category || '',
      storage: it.storage || (it.zone === 'pantry' ? '팬트리(실온)' : ''), zone: it.zone || '',
      source: pack === 'pinned' ? 'pinned-answer' : (it.src || (pack + '-pack')), pack: pack, score: score
    };
  }
  /**
   * 🔎 역검색 본체 — query: 앞면 OCR/음성에서 읽힌 "제조사 + 핵심 단어 + 용량/형태" (또는 상품명)
   *   opts: { packs:['korail','off'], limit:3, maxChunks:3, skipPinned:false, onDetail }
   *   → { ok, query, keys, best, candidates, mode:'single'|'multiple'|'none', packsSearched }
   */
  function reverseSearch(query, opts) {
    opts = opts || {};
    var q = norm(query || '');
    var res = { ok: false, query: q, keys: [], best: null, candidates: [], mode: 'none', packsSearched: [] };
    if (!q) return Promise.resolve(res);
    var bgs = reverseQueryBigrams(q);
    res.keys = bgs;
    if (!bgs.length) return Promise.resolve(res);
    var candMap = {};
    function pushCand(code, item, score, pack) {
      if (!code || score < 0) return;
      var key = String(code).replace(/[^0-9]/g, '') || (pack + '|' + revNorm(item.name) + '|' + (item.spec || item.qty || ''));
      var prev = candMap[key];
      if (!prev || score > prev.score) candMap[key] = revItemOut(Object.assign({ code: code, src: item.src }, item), score, pack);
    }
    // ① 실물 정답 사전(핀포인트) 먼저 — 네트워크 없이 즉시
    if (!opts.skipPinned) {
      Object.keys(PINNED_ANSWERS).forEach(function (c) {
        var it = pinnedAnswerGet(c); var sc = reverseScore(q, it);
        if (sc >= 0) pushCand(c, it, sc + 0.01, 'pinned');
      });
    }
    var packs = (opts.packs && opts.packs.length) ? opts.packs.slice() : REV_PACKS.slice();
    var maxChunks = Math.max(1, Math.min(6, Number(opts.maxChunks) || 3));
    var chain = Promise.resolve();
    packs.forEach(function (pack) {
      chain = chain.then(function () {
        return loadRevIndex(pack).then(function (idx) {
          if (!idx || !idx.map) return;
          res.packsSearched.push(pack);
          // 바이그램 가중 투표 — 흔한 2글자는 낮은 가중치(1/조각수), 드문 2글자는 높은 가중치 → 조각 선택이 정확해진다
          var votes = {}, totalW = 0;
          bgs.forEach(function (bg) {
            var b64 = idx.map[bg]; if (!b64) return;
            var bytes = b64ToBytes(b64);
            var hitBits = [];
            for (var bit = 0; bit < idx.keys.length; bit++) {
              if (bytes[bit >> 3] && (bytes[bit >> 3] >> (bit & 7)) & 1) hitBits.push(idx.keys[bit]);
            }
            if (!hitBits.length) return;
            var w = 1 / Math.max(1, hitBits.length);
            totalW += w;
            for (var h = 0; h < hitBits.length; h++) votes[hitBits[h]] = (votes[hitBits[h]] || 0) + w;
          });
          var keys = Object.keys(votes).sort(function (a, b) { return votes[b] - votes[a]; });
          var need = Math.max(0.05, totalW * 0.34);
          var top = keys.filter(function (k) { return votes[k] >= need; }).slice(0, maxChunks);
          if (!top.length && keys.length) top = keys.slice(0, 1);
          var cchain = Promise.resolve();
          top.forEach(function (ck) {
            cchain = cchain.then(function () {
              return loadRevChunk(pack, ck).then(function (rows) {
                (rows || []).forEach(function (it) {
                  var sc = reverseScore(q, it);
                  if (sc >= 0) pushCand(it.code, it, sc, pack);
                });
              });
            });
          });
          return cchain;
        });
      });
    });
    return chain.then(function () {
      var list = Object.keys(candMap).map(function (k) { return candMap[k]; }).sort(function (a, b) { return b.score - a.score; });
      // 같은 이름·같은 용량 중복(심평원 동일 품목 다른 코드 등)은 1개로
      var seenName = {}, dedup = [];
      list.forEach(function (c) {
        var nk = revNorm(c.name) + '|' + revNorm(c.spec || c.qty || '');
        if (seenName[nk]) return; seenName[nk] = 1; dedup.push(c);
      });
      res.candidates = dedup.slice(0, Math.max(1, Number(opts.limit) || 5));
      if (res.candidates.length) {
        var top1 = res.candidates[0], top2 = res.candidates[1];
        var clear = !top2 || (top1.score - top2.score >= 1.2) || (top1.score >= 7 && top2.score < top1.score * 0.85);
        res.best = top1; res.mode = clear ? 'single' : 'multiple';
        // 1등이 확실하면 후보 1개만(선택 칩 있이 표시 가능), 불확실하면 상위 후보 전부
        res.ok = true;
      }
      return res;
    });
  }

  /* ---------- 🎁 v1.0.217 #43990 — 적자 0% 보상 공식 카운터 (로컬 표시) ---------- */
  var REWARD_RULE_TEXT = '신규 미등록 바코드 3건 기여 → AI 정밀 분석 +1회 (일 최대 +1회, 중복 바코드 제외)';
  function todayStrRev() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function rewardStatus() {
    var st = lsGet(K_REWARD, null) || { date: '', codes: [], granted: false, grantedAt: 0, total: 0 };
    var today = todayStrRev();
    if (st.date !== today) return { date: today, codes: [], count: 0, need: 3, granted: false, grantedAt: 0, remaining: 3, total: Number(st.total) || 0, rule: REWARD_RULE_TEXT };
    return { date: st.date, codes: (st.codes || []).slice(), count: (st.codes || []).length, need: 3, granted: !!st.granted, grantedAt: Number(st.grantedAt) || 0, remaining: Math.max(0, 3 - (st.codes || []).length), total: Number(st.total) || 0, rule: REWARD_RULE_TEXT };
  }
  /** 신규(미등록) 바코드를 내가 이름 붙여 기여했을 때 1건 기록 — 같은 날·같은 코드 중복 제외, 3건이면 AI 정밀 분석 +1회 */
  function noteContribution(code) {
    var c = String(code || '').replace(/[^0-9]/g, '');
    var today = todayStrRev();
    var st = lsGet(K_REWARD, null) || { date: today, codes: [], granted: false, grantedAt: 0, total: 0 };
    if (st.date !== today) st = { date: today, codes: [], granted: false, grantedAt: 0, total: Number(st.total) || 0 };
    if (!c) return rewardStatus();
    st.codes = Array.isArray(st.codes) ? st.codes : [];
    if (st.codes.indexOf(c) < 0) {
      st.codes.push(c); st.total = (Number(st.total) || 0) + 1;
      if (!st.granted && st.codes.length >= 3) { st.granted = true; st.grantedAt = nowMs(); }
      lsSet(K_REWARD, st);
    }
    return rewardStatus();
  }
  /** 오늘 보상(+1회 AI 정밀 분석)을 실제로 쓰는 소비 함수 — 중복 지급 불가 */
  function consumeReward() {
    var st = lsGet(K_REWARD, null); var today = todayStrRev();
    if (!st || st.date !== today || !st.granted || st.consumedAt) return false;
    st.consumedAt = nowMs(); lsSet(K_REWARD, st); return true;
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
    rememberTriple: rememberTriple,
    findByFingerprint: findByFingerprint,
    fpPut: fpPut,
    hammingHex: hammingHex,
    embPut: embPut,
    embGet: embGet,
    embDelete: embDelete,
    embList: embList,
    embVectorOf: embVectorOf,
    findByEmbedding: findByEmbedding,
    EMB_MATCH: EMB_MATCH,
    EMB_CANDIDATE: EMB_CANDIDATE,
    EMB_DIM: EMB_DIM,
    pinnedAnswerGet: pinnedAnswerGet,
    PINNED_ANSWERS: PINNED_ANSWERS,
    reverseSearch: reverseSearch,
    reverseQueryBigrams: reverseQueryBigrams,
    reverseScore: reverseScore,
    loadRevIndex: loadRevIndex,
    _resetReverseCache: function () { _revIdx = { korail: null, hira: null, off: null }; _revIdxPending = { korail: null, hira: null, off: null }; _revChunkCache = {}; _revChunkPending = {}; },
    REWARD_RULE_TEXT: REWARD_RULE_TEXT,
    rewardStatus: rewardStatus,
    noteContribution: noteContribution,
    consumeReward: consumeReward,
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
    _keys: { CACHE: K_CACHE, STORE: K_STORE, DAISO: K_DAISO, PENDING: K_PENDING, PRICE: K_PRICE, MY: K_MY, FP: K_FP, EMB: K_EMB, REWARD: K_REWARD }
  };
})();
