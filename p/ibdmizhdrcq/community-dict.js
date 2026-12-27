/* ============================================================
 * 포켓집사 — 🤝 익명 가게 카테고리 공동 사전 (선택 동의 · Opt-in)
 * ------------------------------------------------------------
 * · 사용자가 동의한 경우에만 "가게명 → 카테고리" 짝(단일 업종 가게만)을
 *   익명으로 공유/조회한다.
 * · 절대 보내지 않는 것: 사용자 ID · 기기 ID · 금액 · 날짜 · 결제자 · 메모 · 계좌/전화번호
 * · 전송 전 클라이언트에서 100% 필터링(서버 Edge Function 에서도 동일 필터 재검증).
 * · 조회 우선순위(무료 OCR · 한 줄 · 음성 · 알림 파서 공통):
 *     내 🧠 학습 규칙 → 익명 공동 사전(로컬 캐시) → 기본 키워드 사전 → AI
 * · 오프라인·미배포 시에도 로컬 캐시만으로 안전하게 폴백한다.
 * ============================================================ */
(function () {
  'use strict';

  var OPTIN_KEY = 'community_dict_optin';      // '1' = 동의
  var CACHE_KEY = 'community_dict_cache';      // { ts, map: { keyword: category } }
  var QUEUE_KEY = 'community_dict_queue';      // [{ keyword, category, ts }]
  var LAST_PULL_KEY = 'community_dict_last_pull';
  // 👎 오답 차감(하향 투표) 대기열 — 사용자가 공동 사전 추천을 다른 값으로 고치거나 되돌리면 그 표를 내린다
  var DOWN_QUEUE_KEY = 'community_dict_down_queue';        // [{ keyword, category, ts }]
  var FOOD_DOWN_QUEUE_KEY = 'community_dict_food_down_queue'; // [{ keyword, zone, ts }]
  // 🥬 식재료 보관 칸 공동 통계 (2026-12-27) — 품목명 → 보관 칸(슬롯 id) 익명 투표
  var FOOD_CACHE_KEY = 'community_dict_food_cache';    // { ts, map: { keyword: zone } }
  var FOOD_QUEUE_KEY = 'community_dict_food_queue';    // [{ keyword, zone, ts }]
  var FOOD_LAST_PULL_KEY = 'community_dict_food_last_pull';
  var FOOD_ZONES = ['fridge_veg', 'fridge_shelf_top', 'fridge_shelf_mid', 'fridge_door_l', 'fridge_door_r', 'fridge_door', 'fridge_egg', 'freezer', 'room_temp', 'kimchi_top', 'kimchi_mid', 'kimchi_bot', 'kimchi_l', 'kimchi_r'];
  var FOOD_ALLOWED_RE = /^[가-힣A-Za-z()\s·&.\-]+$/;
  var REFRESH_MS = 12 * 3600 * 1000;           // 12시간마다 갱신
  var CACHE_TTL_MS = 7 * 24 * 3600 * 1000;     // 7일 지난 캐시는 안전하게 비움

  // 🏬 종합몰·결제대행·배달 플랫폼 — 업종이 하나로 정해지지 않아 카테고리 공유 제외
  var MULTI_PURPOSE_RE = /쿠팡(?!이츠)|네이버(?!페이\+?$)|카카오(?!이츠)|토스(?:페이|뱅크)?|이마트|롯데마트|홈플러스|G마켓|지마켓|옥션|11번가|십일번가|SSG|에스에스지|다이소|올리브영|위메프|티몬|알리익스프레스|테무|코스트코|하나로마트|농협하나로|GS25|CU|세븐일레븐|이마트24|미니스톱|컬리|오늘의집|무신사|지그재그|에이블리|브랜디|패션플러스|하프클럽|아이디어스|배달의민족|배민|요기요|배달특급|땡겨요|먹깨비/;
  // 개인정보 가능성 — 숫자·전화번호·계좌번호·이메일·URL·카드/승인 같은 거래 용어
  var DIGIT_RE = /[0-9０-９]/;
  // 한글로 적은 전화번호·계좌번호 (예: 공일공 일이삼사 오육칠팔) — 숫자 음절이 4개 이상 연달하면 차단
  var SPELLED_NUM_RE = /(?:공|영|일|이|삼|사|오|육|칠|팔|구)[\s.-]*(?:공|영|일|이|삼|사|오|육|칠|팔|구)[\s.-]*(?:공|영|일|이|삼|사|오|육|칠|팔|구)[\s.-]*(?:공|영|일|이|삼|사|오|육|칠|팔|구)/;
  var EMAIL_URL_RE = /(@|https?:|www\.|\.(?:com|kr|net|ly|me|io|co|gg|to|tv|app|xyz|shop|store|link|site|online|top|info|biz|cc|jp|cn|us|uk|de|ru)|\/)/i;
  var TRANSACTION_WORD_RE = /(승인|결제|취소|잔액|입금|출금|이체|카드|페이|계좌|송금|충전|사용|합계|할인|포인트|적립|캐시백|보험료|관리비|월세|공과금|요금|납부|자동이체)/;
  // 공과금·금융·통신 기관/상품 이름 — 개인의 납부·보험·예금 상황이 드러날 수 있어 제외 (예: 한국전력 · 국민건강보험 · 삼성화재 · 신한은행 · SKT)
  var UTILITY_FIN_RE = /(전력|전기|가스|수도|상수도|하수도|통신|휴대폰|인터넷|케이티|유플러스|은행|증권|캐피탈|저축은행|새마을금고|금고|신협|우체국|농협|축협|수협|보험|화재|해상|생명|연금|건강보험|국민건강|국세|지방세|재산세|자동차세|과태료|범칙금|벌금|학자금|등록금|대출|이자|원리금|할부|청구서|영수증)/;
  var BAD_NAME_RE = /(원준|은희|은히)/;         // 가족 이름(개인정보)이 상호에 섞인 경우 제외
  /** 🔒 개인·반려동물 고유명사 목록 (앱에 등록된 반려동물 이름·가족 구성원 이름) — 공동 사전에 절대 올리지 않는다 */
  function privateNameList() {
    var out = [];
    function add(v) { var s = String(v == null ? '' : v).trim(); if (s && s !== '우리 아이' && out.indexOf(s) < 0) out.push(s); }
    try {
      var pp = JSON.parse(lsGet('pet_profile') || 'null'); if (pp && pp.name) add(pp.name);
      var px = JSON.parse(lsGet('pet_names_extra') || 'null'); if (Array.isArray(px)) px.forEach(add);
      var pn = JSON.parse(lsGet('people_names') || 'null'); if (Array.isArray(pn)) pn.forEach(add);
      var ppl = JSON.parse(lsGet('people') || 'null'); if (Array.isArray(ppl)) ppl.forEach(add);
    } catch (e) {}
    return out;
  }
  function isPrivateKeyword(k) {
    var nk = String(k == null ? '' : k).toLowerCase().replace(/\s+/g, '');
    if (!nk) return false;
    var list = privateNameList();
    for (var i = 0; i < list.length; i++) {
      var nn = String(list[i]).toLowerCase().replace(/\s+/g, '');
      if (nn.length >= 1 && nk.indexOf(nn) >= 0) return true;
    }
    return BAD_NAME_RE.test(nk);
  }
  // 사람 이름 가능성 — '○○님·○○씨·○○고객·○○회원' 같은 호칭이 붙은 짧은 이름 제외 (예: 홍길동님)
  var PERSON_TITLE_RE = /^[가-힣]{2,4}\s*(?:님|씨|고객|회원|님께|님에게)$/;
  // 허용 문자: 한글·영문·공백·가운데점·괄호(주) 정도만
  var ALLOWED_RE = /^[가-힣A-Za-z()주㈜\s·&.\-]+$/;
  var SUFFIX_TRIM_RE = /\s*(?:본점|지점|점)$/;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /** 🏠 원준·은희 전용판(personal)에서는 익명 공동 사전을 쓰지 않는다(스토어 전용 · 개인정보 안전 유지). */
  function isPersonalEdition() {
    try { var c = window.APP_CONFIG || {}; return c.EDITION === 'personal' || c.AI_UNLIMITED === true; } catch (e) { return false; }
  }
  function isOptedIn() {
    if (isPersonalEdition()) return false;
    return lsGet(OPTIN_KEY) === '1';
  }

  function normKeyword(name) { return String(name == null ? '' : name).replace(/\s+/g, ' ').trim(); }

  /**
   * 익명 공유 가능한 "단일 업종 가게명" 인지 검사하고 정규화된 키워드를 돌려준다.
   * 부적합하면 '' (절대 전송하지 않음).
   */
  function sanitizeMerchant(name) {
    var k = normKeyword(name).replace(SUFFIX_TRIM_RE, '').trim();
    if (!k) return '';
    if (k.length < 2 || k.length > 24) return '';
    if (DIGIT_RE.test(k)) return '';                    // 숫자·전화번호·계좌·사업자번호 등 차단
    if (SPELLED_NUM_RE.test(k)) return '';              // 한글 전화번호·계좌번호 차단
    if (EMAIL_URL_RE.test(k)) return '';
    if (!ALLOWED_RE.test(k)) return '';
    if (MULTI_PURPOSE_RE.test(k)) return '';            // 종합몰·결제대행·배달 플랫폼·편의점 제외
    if (TRANSACTION_WORD_RE.test(k)) return '';         // 거래·공과금 용어(개인 금융정보 맥락) 제외
    if (UTILITY_FIN_RE.test(k)) return '';              // 공과금·금융·통신 기관/상품 이름 제외
    if (BAD_NAME_RE.test(k)) return '';
    if (isPrivateKeyword(k)) return '';                // 🔒 반려동물·가족 고유명사가 섞인 말은 공동 사전에 올리지 않는다
    if (PERSON_TITLE_RE.test(k)) return '';             // '○○님' 같은 사람 이름 호칭 제외
    // 짧은 한글 이름(사람 이름 가능성: 1~3자) 제외 — 띄어쓰기가 있어도 제외 (예: 김 철수)
    var hangul = (k.match(/[가-힣]/g) || []).length;
    if (hangul > 0 && hangul <= 3) return '';
    if (hangul === 0 && k.length < 4) return '';
    if (/^(.)\1{2,}$/.test(k.replace(/\s/g, ''))) return '';
    return k;
  }

  function sanitizeCategory(cat, valid) {
    var c = String(cat == null ? '' : cat).trim();
    if (!c || c.length > 20) return '';
    if (valid && valid.length && valid.indexOf(c) < 0) return '';
    return c;
  }

  /** 🥬 식재료 품목명 정리 — 익명 보관 통계용 (숫자·수량·친족 이름·거래 용어 제외, 2~20자) */
  function sanitizeFoodKeyword(name) {
    var k = normKeyword(name).replace(/\s+/g, ' ').trim();
    if (!k) return '';
    if (k.length < 2 || k.length > 20) return '';
    if (DIGIT_RE.test(k)) return '';
    if (SPELLED_NUM_RE.test(k)) return '';
    if (EMAIL_URL_RE.test(k)) return '';
    if (!FOOD_ALLOWED_RE.test(k)) return '';
    if (TRANSACTION_WORD_RE.test(k)) return '';
    if (UTILITY_FIN_RE.test(k)) return '';
    if (BAD_NAME_RE.test(k)) return '';
    if (isPrivateKeyword(k)) return '';                // 🔒 반려동물·가족 고유명사 차단
    if (PERSON_TITLE_RE.test(k)) return '';
    return k;
  }
  function sanitizeFoodZone(zone) {
    var z = String(zone == null ? '' : zone).trim();
    return FOOD_ZONES.indexOf(z) >= 0 ? z : '';
  }
  function readFoodCache() {
    try {
      var raw = JSON.parse(lsGet(FOOD_CACHE_KEY) || 'null');
      if (!raw || typeof raw !== 'object' || !raw.map) return { ts: 0, map: {} };
      if (raw.ts && (Date.now() - raw.ts) > CACHE_TTL_MS) return { ts: 0, map: {} };
      return { ts: raw.ts || 0, map: raw.map || {} };
    } catch (e) { return { ts: 0, map: {} }; }
  }
  function foodNorm(s) { return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/\s+/g, ''); }
  /** 🔎 익명 식재료 보관 칸 조회 — 품목명 → 보관 칸 슬롯 id (없으면 '') */
  function lookupFoodZone(name) {
    if (!isOptedIn()) return '';
    var k = sanitizeFoodKeyword(name);
    if (!k) return '';
    var cache = readFoodCache();
    var map = cache.map || {};
    if (map[k]) return map[k];
    var kn = foodNorm(k);
    var best = '', bestLen = 0;
    for (var key in map) {
      if (!Object.prototype.hasOwnProperty.call(map, key)) continue;
      var kk = foodNorm(key);
      if (!kk) continue;
      if (kk === kn) return map[key];
      if (kn.indexOf(kk) >= 0 && kk.length > bestLen) { best = map[key]; bestLen = kk.length; }
    }
    return best;
  }
  /** 익명 보관 칸 투표 전송 (동의한 경우에만 · 실패해도 무해한 대기열에 남김) */
  function contributeFoodZone(name, zone) {
    if (!isOptedIn()) return false;
    var k = sanitizeFoodKeyword(name);
    var z = sanitizeFoodZone(zone);
    if (!k || !z) return false;
    try {
      var cache = readFoodCache();
      cache.map[k] = z; cache.ts = Date.now();
      lsSet(FOOD_CACHE_KEY, JSON.stringify(cache));
    } catch (e) {}
    try {
      var q = JSON.parse(lsGet(FOOD_QUEUE_KEY) || '[]');
      if (!Array.isArray(q)) q = [];
      var exists = q.some(function (x) { return x && foodNorm(x.keyword) === foodNorm(k) && x.zone === z; });
      if (!exists) q.push({ keyword: k, zone: z, ts: Date.now() });
      if (q.length > 50) q = q.slice(-50);
      lsSet(FOOD_QUEUE_KEY, JSON.stringify(q));
    } catch (e2) {}
    flushFoodQueue();
    return true;
  }
  function flushFoodQueue() {
    var url = endpoint(); var key = anonKey();
    if (!url || !key || !isOptedIn()) return Promise.resolve(false);
    var q;
    try { q = JSON.parse(lsGet(FOOD_QUEUE_KEY) || '[]'); } catch (e) { q = []; }
    if (!Array.isArray(q) || !q.length) return Promise.resolve(true);
    var batch = q.slice(0, 20);
    var sent = batch.map(function (x) { return { keyword: x.keyword, zone: x.zone }; }); // 금액·날짜·ID 등 일절 미포함
    try {
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key, 'apikey': key },
        body: JSON.stringify({ op: 'food_zone_contribute', items: sent })
      }).then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        var cur; try { cur = JSON.parse(lsGet(FOOD_QUEUE_KEY) || '[]'); } catch (e) { cur = []; }
        var done = {}; sent.forEach(function (x) { done[x.keyword + '\u0000' + x.zone] = 1; });
        cur = (Array.isArray(cur) ? cur : []).filter(function (x) { return !(x && done[x.keyword + '\u0000' + x.zone]); });
        lsSet(FOOD_QUEUE_KEY, JSON.stringify(cur));
        return true;
      }).catch(function () { return false; });
    } catch (e3) { return Promise.resolve(false); }
  }
  /** 🥬 익명 식재료 보관 칸 목록 갱신 — 서버가 3명 이상 + 60% 이상 일치한 칸만 내려준다 */
  function refreshFoodZones(force) {
    if (!isOptedIn()) return Promise.resolve(false);
    var url = endpoint(); var key = anonKey();
    if (!url || !key) return Promise.resolve(false);
    var last = Number(lsGet(FOOD_LAST_PULL_KEY) || 0);
    if (!force && last && (Date.now() - last) < REFRESH_MS) return Promise.resolve(false);
    return fetch(url + '?op=food_zone_list', { headers: { 'Authorization': 'Bearer ' + key, 'apikey': key } })
      .then(function (res) { if (!res.ok) throw new Error('http ' + res.status); return res.json(); })
      .then(function (data) {
        var map = (data && data.map) || {};
        var clean = {};
        Object.keys(map).forEach(function (k) {
          var sk = sanitizeFoodKeyword(k);
          var z = sanitizeFoodZone(map[k]);
          if (sk && z) clean[sk] = z;
        });
        lsSet(FOOD_CACHE_KEY, JSON.stringify({ ts: Date.now(), map: clean }));
        lsSet(FOOD_LAST_PULL_KEY, String(Date.now()));
        return true;
      }).catch(function () { return false; });
  }

  function readCache() {
    try {
      var raw = JSON.parse(lsGet(CACHE_KEY) || 'null');
      if (!raw || typeof raw !== 'object' || !raw.map) return { ts: 0, map: {} };
      if (raw.ts && (Date.now() - raw.ts) > CACHE_TTL_MS) return { ts: 0, map: {} };
      return { ts: raw.ts || 0, map: raw.map || {} };
    } catch (e) { return { ts: 0, map: {} }; }
  }

  /** 🔎 익명 공동 사전 조회 — 상호 → 카테고리 (없으면 '') */
  function lookup(merchant) {
    if (!isOptedIn()) return '';
    var k = sanitizeMerchant(merchant);
    if (!k) return '';
    var cache = readCache();
    var map = cache.map || {};
    if (map[k]) return map[k];
    // 정규화 키(공백 제거)로도 시도
    var kn = k.replace(/\s+/g, '');
    for (var key in map) {
      if (Object.prototype.hasOwnProperty.call(map, key) && key.replace(/\s+/g, '') === kn) return map[key];
    }
    return '';
  }

  /** 공유 대기열에 넣고(동의한 경우에만) 서버로 전송 */
  function contribute(merchant, category, opts) {
    if (!isOptedIn()) return false;
    var k = sanitizeMerchant(merchant);
    var c = sanitizeCategory(category, (opts && opts.validCategories) || null);
    if (!k || !c) return false;
    // 로컬 캐시에도 즉시 반영 (내가 아는 가게는 바로 조회됨)
    try {
      var cache = readCache();
      cache.map[k] = c; cache.ts = Date.now();
      lsSet(CACHE_KEY, JSON.stringify(cache));
    } catch (e) {}
    try {
      var q = JSON.parse(lsGet(QUEUE_KEY) || '[]');
      if (!Array.isArray(q)) q = [];
      var exists = q.some(function (x) { return x && x.keyword === k && x.category === c; });
      if (!exists) q.push({ keyword: k, category: c, ts: Date.now() });
      if (q.length > 50) q = q.slice(-50);
      lsSet(QUEUE_KEY, JSON.stringify(q));
    } catch (e) {}
    flushQueue();
    return true;
  }

  /** 👎 익명 오답 차감 — 사용자가 공동 사전 추천과 다른 값으로 수정·되돌리면 그 카테고리 표를 내린다 (동의한 경우에만) */
  function downvote(merchant, category) {
    if (!isOptedIn()) return false;
    var k = sanitizeMerchant(merchant);
    var c = sanitizeCategory(category);
    if (!k || !c) return false;
    // 로컬 캐시에서도 그 추천을 지운다 (이 기기에서 다시 추천되지 않도록)
    try {
      var cache = readCache();
      if (cache.map && cache.map[k] === c) { delete cache.map[k]; lsSet(CACHE_KEY, JSON.stringify(cache)); }
    } catch (e) {}
    try {
      var q = JSON.parse(lsGet(DOWN_QUEUE_KEY) || '[]');
      if (!Array.isArray(q)) q = [];
      if (!q.some(function (x) { return x && x.keyword === k && x.category === c; })) q.push({ keyword: k, category: c, ts: Date.now() });
      if (q.length > 50) q = q.slice(-50);
      lsSet(DOWN_QUEUE_KEY, JSON.stringify(q));
    } catch (e2) {}
    flushDownQueue();
    return true;
  }
  function flushDownQueue() {
    var url = endpoint(); var key = anonKey();
    if (!url || !key || !isOptedIn()) return Promise.resolve(false);
    var q; try { q = JSON.parse(lsGet(DOWN_QUEUE_KEY) || '[]'); } catch (e) { q = []; }
    if (!Array.isArray(q) || !q.length) return Promise.resolve(true);
    var batch = q.slice(0, 20);
    var sent = batch.map(function (x) { return { keyword: x.keyword, category: x.category }; });
    try {
      return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key, 'apikey': key }, body: JSON.stringify({ op: 'downvote', items: sent }) })
        .then(function (res) {
          if (!res.ok) throw new Error('http ' + res.status);
          var cur; try { cur = JSON.parse(lsGet(DOWN_QUEUE_KEY) || '[]'); } catch (e) { cur = []; }
          var done = {}; sent.forEach(function (x) { done[x.keyword + '\u0000' + x.category] = 1; });
          cur = (Array.isArray(cur) ? cur : []).filter(function (x) { return !(x && done[x.keyword + '\u0000' + x.category]); });
          lsSet(DOWN_QUEUE_KEY, JSON.stringify(cur));
          return true;
        }).catch(function () { return false; });
    } catch (e3) { return Promise.resolve(false); }
  }
  /** 👎 익명 식재료 보관 칸 오답 차감 */
  function downvoteFoodZone(name, zone) {
    if (!isOptedIn()) return false;
    var k = sanitizeFoodKeyword(name); var z = sanitizeFoodZone(zone);
    if (!k || !z) return false;
    try {
      var cache = readFoodCache();
      if (cache.map && cache.map[k] === z) { delete cache.map[k]; lsSet(FOOD_CACHE_KEY, JSON.stringify(cache)); }
    } catch (e) {}
    try {
      var q = JSON.parse(lsGet(FOOD_DOWN_QUEUE_KEY) || '[]');
      if (!Array.isArray(q)) q = [];
      if (!q.some(function (x) { return x && foodNorm(x.keyword) === foodNorm(k) && x.zone === z; })) q.push({ keyword: k, zone: z, ts: Date.now() });
      if (q.length > 50) q = q.slice(-50);
      lsSet(FOOD_DOWN_QUEUE_KEY, JSON.stringify(q));
    } catch (e2) {}
    flushFoodDownQueue();
    return true;
  }
  function flushFoodDownQueue() {
    var url = endpoint(); var key = anonKey();
    if (!url || !key || !isOptedIn()) return Promise.resolve(false);
    var q; try { q = JSON.parse(lsGet(FOOD_DOWN_QUEUE_KEY) || '[]'); } catch (e) { q = []; }
    if (!Array.isArray(q) || !q.length) return Promise.resolve(true);
    var batch = q.slice(0, 20);
    var sent = batch.map(function (x) { return { keyword: x.keyword, zone: x.zone }; });
    try {
      return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key, 'apikey': key }, body: JSON.stringify({ op: 'food_zone_downvote', items: sent }) })
        .then(function (res) {
          if (!res.ok) throw new Error('http ' + res.status);
          var cur; try { cur = JSON.parse(lsGet(FOOD_DOWN_QUEUE_KEY) || '[]'); } catch (e) { cur = []; }
          var done = {}; sent.forEach(function (x) { done[x.keyword + '\u0000' + x.zone] = 1; });
          cur = (Array.isArray(cur) ? cur : []).filter(function (x) { return !(x && done[x.keyword + '\u0000' + x.zone]); });
          lsSet(FOOD_DOWN_QUEUE_KEY, JSON.stringify(cur));
          return true;
        }).catch(function () { return false; });
    } catch (e3) { return Promise.resolve(false); }
  }

  function endpoint() {
    try {
      var cfg = window.APP_CONFIG || {};
      if (cfg.COMMUNITY_DICT_FUNCTION_URL) return cfg.COMMUNITY_DICT_FUNCTION_URL;
      if (cfg.SUPABASE_URL) return String(cfg.SUPABASE_URL).replace(/\/+$/, '') + '/functions/v1/community-dict';
    } catch (e) {}
    return '';
  }
  function anonKey() {
    try { return (window.APP_CONFIG && window.APP_CONFIG.SUPABASE_ANON_KEY) || ''; } catch (e) { return ''; }
  }

  function flushQueue() {
    var url = endpoint(); var key = anonKey();
    if (!url || !key || !isOptedIn()) return Promise.resolve(false);
    var q;
    try { q = JSON.parse(lsGet(QUEUE_KEY) || '[]'); } catch (e) { q = []; }
    if (!Array.isArray(q) || !q.length) return Promise.resolve(true);
    var batch = q.slice(0, 20);
    var sent = batch.map(function (x) { return { keyword: x.keyword, category: x.category }; }); // 금액·날짜·ID 등 일절 미포함
    try {
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key, 'apikey': key },
        body: JSON.stringify({ op: 'contribute', items: sent })
      }).then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        // 성공한 만큼 대기열에서 제거
        var cur; try { cur = JSON.parse(lsGet(QUEUE_KEY) || '[]'); } catch (e) { cur = []; }
        var done = {}; sent.forEach(function (x) { done[x.keyword + '\u0000' + x.category] = 1; });
        cur = (Array.isArray(cur) ? cur : []).filter(function (x) { return !(x && done[x.keyword + '\u0000' + x.category]); });
        lsSet(QUEUE_KEY, JSON.stringify(cur));
        return true;
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  /** 공동 사전 목록 갱신 (동의한 경우에만) */
  function refresh(force) {
    if (!isOptedIn()) return Promise.resolve(false);
    var url = endpoint(); var key = anonKey();
    if (!url || !key) return Promise.resolve(false);
    var last = Number(lsGet(LAST_PULL_KEY) || 0);
    if (!force && last && (Date.now() - last) < REFRESH_MS) return Promise.resolve(false);
    return fetch(url + '?op=list', { headers: { 'Authorization': 'Bearer ' + key, 'apikey': key } })
      .then(function (res) { if (!res.ok) throw new Error('http ' + res.status); return res.json(); })
      .then(function (data) {
        var map = (data && data.map) || {};
        var clean = {};
        Object.keys(map).forEach(function (k) {
          var sk = sanitizeMerchant(k);
          var c = String(map[k] || '').trim().slice(0, 20);
          if (sk && c) clean[sk] = c;
        });
        lsSet(CACHE_KEY, JSON.stringify({ ts: Date.now(), map: clean }));
        lsSet(LAST_PULL_KEY, String(Date.now()));
        // 🥬 익명 식재료 보관 칸 공동 통계도 함께 갱신 (실패해도 무해)
        try { refreshFoodZones(force); flushFoodQueue(); } catch (eF) {}
        return true;
      }).catch(function () { return false; });
  }

  function setOptIn(on) {
    if (isPersonalEdition()) { lsSet(OPTIN_KEY, '0'); return false; }
    var val = on ? '1' : '0';
    lsSet(OPTIN_KEY, val);
    if (on) {
      refresh(true);
      flushQueue();
      flushFoodQueue();
    } else {
      // 동의 철회: 대기열 폐기 (이미 캐시된 공개 사전은 로컬에 남겨 두되 조회에는 동의가 필요)
      lsSet(QUEUE_KEY, '[]');
      lsSet(FOOD_QUEUE_KEY, '[]');
      lsSet(DOWN_QUEUE_KEY, '[]');
      lsSet(FOOD_DOWN_QUEUE_KEY, '[]');
    }
    return val === '1';
  }

  window.WooriCommunityDict = {
    isOptedIn: isOptedIn,
    setOptIn: setOptIn,
    sanitizeMerchant: sanitizeMerchant,
    sanitizeCategory: sanitizeCategory,
    lookup: lookup,
    contribute: contribute,
    downvote: downvote,
    flushDownQueue: flushDownQueue,
    downvoteFoodZone: downvoteFoodZone,
    flushFoodDownQueue: flushFoodDownQueue,
    refresh: refresh,
    flushQueue: flushQueue,
    sanitizeFoodKeyword: sanitizeFoodKeyword,
    isPrivateKeyword: isPrivateKeyword,
    privateNameList: privateNameList,
    sanitizeFoodZone: sanitizeFoodZone,
    lookupFoodZone: lookupFoodZone,
    contributeFoodZone: contributeFoodZone,
    flushFoodQueue: flushFoodQueue,
    refreshFoodZones: refreshFoodZones,
    FOOD_ZONES: FOOD_ZONES,
    _keys: { OPTIN_KEY: OPTIN_KEY, CACHE_KEY: CACHE_KEY, QUEUE_KEY: QUEUE_KEY, LAST_PULL_KEY: LAST_PULL_KEY, FOOD_CACHE_KEY: FOOD_CACHE_KEY, FOOD_QUEUE_KEY: FOOD_QUEUE_KEY, FOOD_LAST_PULL_KEY: FOOD_LAST_PULL_KEY, DOWN_QUEUE_KEY: DOWN_QUEUE_KEY, FOOD_DOWN_QUEUE_KEY: FOOD_DOWN_QUEUE_KEY },
    _multiPurposeRe: MULTI_PURPOSE_RE
  };

  // UI 토글(설정 · 첫 온보딩) 바인딩
  function syncCheckboxes() {
    try {
      var on = isOptedIn();
      ['communityDictToggle', 'obCommunityDict'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.checked = on;
      });
    } catch (e) {}
  }
  function bindUI() {
    try {
      if (isPersonalEdition()) {
        // 전용판: 스토어 전용 기능(익명 가게 사전 동의 UI) 숨김
        var sbox = document.getElementById('communityDictSettingBox');
        if (sbox) sbox.style.display = 'none';
        var obc = document.getElementById('obCommunityDict');
        if (obc && obc.closest) { var row = obc.closest('label'); if (row) row.style.display = 'none'; }
        return;
      }
      syncCheckboxes();
      ['communityDictToggle', 'obCommunityDict'].forEach(function (id) {
        var el = document.getElementById(id);
        if (!el || el.dataset.cdBound) return;
        el.dataset.cdBound = '1';
        el.addEventListener('change', function () {
          setOptIn(!!el.checked);
          syncCheckboxes();
          try { if (window.pocketBackShowToast) window.pocketBackShowToast(el.checked ? '🤝 익명 가게 카테고리 공유를 켰어요 (가게명·카테고리만 익명 공유)' : '🤝 익명 가게 카테고리 공유를 껐어요'); } catch (e2) {}
        });
      });
      var openBtn = document.getElementById('editHubNamesBtn');
      if (openBtn && !openBtn.dataset.cdBound) {
        openBtn.dataset.cdBound = '1';
        openBtn.addEventListener('click', function () { setTimeout(syncCheckboxes, 30); });
      }
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUI);
  else bindUI();

  // 앱 시작 시 (동의한 경우에만) 백그라운드 갱신
  try {
    if (isOptedIn()) {
      setTimeout(function () { refresh(false); flushQueue(); refreshFoodZones(false); flushFoodQueue(); }, 2500);
    }
  } catch (e) {}
})();
