/* ============================================================
 * 포켓집사 — 🧠 WooriAILearningRules (AI 학습 규칙 공통 조회 · 0원 최우선)
 * ------------------------------------------------------------
 * ✨ AI 정밀 분석·사용자 수정으로 저장된 `🧠 학습 규칙`을
 * 앱의 모든 0원 자동 입력 경로가 **같은 규칙·같은 기준으로 가장 먼저** 조회하도록 모은다.
 *   · ⚡ 무료 OCR · 한 줄 입력 · 🎤 음성 입력 · 빠른 기록  (free-ocr.js / quick-record.js / voice-input.js)
 *   · 🔔 상단 알림 자동 읽기 · [공유] · 붙여넣기          (notification-ledger.js)
 *
 * 저장 위치(호환):
 *   1) localStorage `ai_rule_<slug>` — 현재 실제 저장·가구 동기화(household_kv) 형식
 *      { slug, title, value, source, field, keyword, result, cycleMonths?, petKind? }
 *   2) localStorage `ai_learning_rules` — 규칙 배열 JSON(또는 { rules: [...] })이 있으면 함께 읽는다.
 *   3) 예전 형식 `분류_<field>_<키워드>` 슬러그 + 문장 value 도 그대로 해석한다.
 *
 * 외부 서버 호출 0 · AI 비용 0원. 읽기 전용(규칙을 쓰지 않는다).
 * ============================================================ */
(function () {
  'use strict';

  var RULE_PREFIX = 'ai_rule_';
  var ALT_KEY = 'ai_learning_rules';
  // 학습 규칙 키워드 → 탭/구역 (예: med · fridge:freezer · pantry:laundry · subs · car …)
  var LEARNED_TAB_RE = /^(fridge|pantry|med|gamja|home|subs|asset|events|car)(?::\s*([a-z_]+))?$/;

  function normKey(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, '');
  }

  function readStorageRules() {
    var out = [];
    try {
      var LS = window.localStorage;
      if (!LS) return out;
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf(RULE_PREFIX) !== 0) continue;
        var raw = LS.getItem(k);
        if (!raw) continue;
        try {
          var obj = JSON.parse(raw);
          if (obj && typeof obj === 'object') {
            obj.slug = obj.slug || k.slice(RULE_PREFIX.length);
            out.push(obj);
          }
        } catch (e) {}
      }
    } catch (e) {}
    return out;
  }

  /** `ai_learning_rules` 키(배열 또는 {rules:[]})가 있으면 규칙 목록으로 읽는다 */
  function readAltRules() {
    var out = [];
    try {
      var LS = window.localStorage;
      if (!LS) return out;
      var raw = LS.getItem(ALT_KEY);
      if (!raw) return out;
      var obj = JSON.parse(raw);
      var arr = Array.isArray(obj) ? obj : (obj && Array.isArray(obj.rules) ? obj.rules : []);
      arr.forEach(function (r, idx) {
        if (!r || typeof r !== 'object') return;
        var item = {};
        for (var key in r) { try { item[key] = r[key]; } catch (e) {} }
        if (!item.slug) item.slug = String(item.field || 'rule') + '_' + String(item.keyword || idx) + '_' + idx;
        out.push(item);
      });
    } catch (e) {}
    return out;
  }

  /** localStorage 의 모든 학습 규칙 원본(ai_rule_* + ai_learning_rules) */
  function readRawRules() {
    var out = readStorageRules();
    var alt = readAltRules();
    if (!alt.length) return out;
    var seen = {};
    out.forEach(function (r) {
      try { seen[String(r.field || '') + '|' + normKey(r.keyword || '') + '|' + normKey(r.result || '')] = true; } catch (e) {}
    });
    alt.forEach(function (r) {
      var k = String(r.field || '') + '|' + normKey(r.keyword || '') + '|' + normKey(r.result || '');
      if (seen[k]) return;
      seen[k] = true;
      out.push(r);
    });
    return out;
  }

  /**
   * 학습 규칙 원본 → 정규화된 규칙 배열
   *   1) 구조화 규칙 { field, keyword, result }
   *   2) 예전 형식 slug `분류_<field>_<키워드>` + 문장 value
   *   3) 직접 쓴 규칙 "가게 → 카테고리" / "가게는 카테고리"
   */
  function parseRuleObjects(rawRules) {
    var out = [];
    (rawRules || []).forEach(function (r) {
      if (!r) return;
      var slug = String(r.slug || '');
      var value = String(r.value || '');
      var title = String(r.title || '');
      var field = String(r.field || '');
      var keyword = String(r.keyword || '');
      var result = String(r.result || '');
      // 1) 구조화된 규칙 (ignore_notif 알림 차단 규칙은 result 가 비어 있어도 '차단'으로 본다)
      if (field && keyword && (result || isIgnoreField(field))) {
        var ruleObj = { field: field === 'ignore_notif' ? 'ignore_notif' : field, keyword: keyword, result: result || '차단', slug: slug, source: r.source || '' };
        if (Number(r.cycleMonths) > 0) ruleObj.cycleMonths = Math.max(1, Math.round(Number(r.cycleMonths)));
        if (r.petKind) ruleObj.petKind = String(r.petKind);
        out.push(ruleObj);
      }
      // 2) 예전 형식: slug '분류_<field>_<키워드>' + value의 "항상 ..."
      var m = /^분류_(category|method|who|fixed|installment|tag)_(.+)$/.exec(slug);
      if (m) {
        var kw = m[2].replace(/_/g, ' ').trim();
        var res = result;
        if (!res) {
          var vm = /항상\s*"([^"]+)"/.exec(value);
          if (!vm) vm = /→\s*"?([^"(\n]+)/.exec(title);
          if (vm) res = String(vm[1]).trim();
        }
        if (kw && res) {
          var dup = out.some(function (x) { return x.field === m[1] && normKey(x.keyword) === normKey(kw) && String(x.result) === String(res); });
          if (!dup) out.push({ field: m[1], keyword: kw, result: res, slug: slug, source: r.source || '' });
        }
      }
      // 3) 사용자가 직접 쓴 규칙: "가게 → 카테고리" / "가게는 카테고리" 패턴
      if (!field && value) {
        var mm = /^(.{2,30}?)\s*(?:→|->|은|는|:)\s*(.+)$/.exec(value);
        if (mm) {
          var kw2 = String(mm[1]).replace(/["']/g, '').trim();
          var res2 = String(mm[2]).replace(/["'.]/g, '').trim();
          var dup3 = out.some(function (x) { return x.field === 'category' && normKey(x.keyword) === normKey(kw2) && x.result === res2; });
          if (kw2 && res2 && res2.length <= 12 && !dup3) out.push({ field: 'category', keyword: kw2, result: res2, slug: slug, source: r.source || 'manual' });
        }
      }
    });
    return out;
  }

  function all() {
    return parseRuleObjects(readRawRules());
  }

  // 💳 결제수단(method) 학습 키워드로 인정하는 카드·페이·뱅크 문구만 (가게 상호는 결제수단 학습 키워드가 아니다)
  var PAY_METHOD_KW_RE = /(카드|체크|페이|뱅크|은행|월렛|화폐|상품권|현금|이체|간편결제|계좌)/;

  /**
   * 🏪 가게 이름 꼬리표 떼기 (정규화) — (주)·주식회사·지점명(OO점/여수점)·결제대행 접두사(네이버페이_ 등)를 제거한 핵심 상호.
   *    → 다른 지점·다른 결제대행 경유 결제도 같은 가게로 학습 규칙·사전에 2차 매칭한다.
   */
  function merchantCore(s) {
    var t = String(s == null ? '' : s).normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    // 결제대행·페이 접두사: "네이버페이_보람주유소", "카카오페이 - 스타벅스"
    t = t.replace(/^(?:네이버\s*페이|카카오\s*페이|토스\s*페이|쿠\s*페이|삼성\s*페이|애플\s*페이|페이코|간편결제|Naver\s*Pay|Kakao\s*Pay)[\s_:：·\-|]+/i, '');
    // 법인 표기 제거
    t = t.replace(/\(주\)|\(유\)|\(사\)|주식회사|유한회사|㈜/g, '').replace(/\s+/g, ' ').trim();
    // 끝에 붙은 지점 괄호 "(시전동)" "(여수점)" 제거
    t = t.replace(/\s*\([^)]*\)\s*$/, '').trim();
    // 지점·본점 표기
    t = t.replace(/\s*(?:지점|본점)$/, '').trim();
    if (!/편의점$/.test(t)) {
      var bm = /^(.{2,}?)\s*([가-힣]{1,4}(?:동|읍|면|구|시|리)?점)$/.exec(t);
      if (bm) t = bm[1].trim();
    }
    return normKey(t);
  }

  /**
   * 텍스트·가맹점 정규화값으로 학습 규칙 찾기 — 가맹점 일치(포함)에 가중치
   * ⚠️ 결제자(who)·결제수단(method)은 가게 상호(가맹점) 일치로 덮어쓰지 않는다.
   *    · method: 카드·페이·뱅크 같은 결제수단 키워드가 원문에 있을 때만 적용
   *    · who: 가맹점 이름을 뺀 나머지 원문에 키워드가 있을 때만 적용
   */
  function findLearned(textNorm, merchantNorm, field, validOptions, parsedRules, merchantAltNorm) {
    var rules = Array.isArray(parsedRules) ? parsedRules : all();
    var best = null;
    var strictField = (field === 'method' || field === 'who');
    var textNoMerchant = textNorm || '';
    if (strictField && merchantNorm) {
      textNoMerchant = String(textNorm || '').split(String(merchantNorm)).join('');
    }
    // 🏪 꼬리표(지점·법인·결제대행 접두사)를 뺀 핵심 상호로 2차 매칭
    var altNorm = merchantAltNorm != null ? String(merchantAltNorm) : merchantCore(merchantNorm || '');
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (!r || r.field !== field) continue;
      var res = String(r.result || '').trim();
      if (!res) continue;
      if (validOptions && validOptions.length && validOptions.indexOf(res) < 0) continue;
      var kw = normKey(r.keyword);
      if (!kw || kw.length < 2) continue;
      if (strictField) {
        // 상호 일치 금지 — 원문(가맹점 제외)에 키워드가 직접 있을 때만
        if (field === 'method' && !PAY_METHOD_KW_RE.test(String(r.keyword || ''))) continue;
        if (!textNoMerchant || textNoMerchant.indexOf(kw) < 0) continue;
        var sScore = kw.length;
        if (!best || sScore > best.score) best = { result: res, keyword: r.keyword, slug: r.slug, score: sScore, source: r.source };
        continue;
      }
      var hitMerchant = !!(merchantNorm && (merchantNorm === kw || merchantNorm.indexOf(kw) >= 0 || kw.indexOf(merchantNorm) >= 0));
      var hitText = !!(textNorm && textNorm.indexOf(kw) >= 0);
      var hitAlt = false;
      if (!hitMerchant && !hitText && altNorm && altNorm.length >= 2) {
        var kwCore = merchantCore(r.keyword);
        if (kwCore && kwCore.length >= 2 && (altNorm === kwCore || altNorm.indexOf(kwCore) >= 0 || kwCore.indexOf(altNorm) >= 0)) hitAlt = true;
      }
      if (!hitMerchant && !hitText && !hitAlt) continue;
      var score = kw.length + (hitMerchant ? 100 : 0) + (merchantNorm === kw ? 50 : 0) + (hitAlt ? 80 : 0);
      if (!best || score > best.score) best = { result: res, keyword: r.keyword, slug: r.slug, score: score, source: r.source };
    }
    return best;
  }

  /** (원문, 가맹점, field) 편의 — 문자열을 알아서 정규화 */
  function findInText(text, merchant, field, validOptions, parsedRules) {
    return findLearned(normKey(text || ''), normKey(merchant || ''), field, validOptions, parsedRules, merchantCore(merchant || ''));
  }

  /** 카테고리 학습 규칙 — 없으면 null (키워드 사전은 호출한 쪽이 이어서 본다) */
  function classify(text, merchant, validCategories, parsedRules) {
    var hit = findInText(text, merchant, 'category', validCategories, parsedRules);
    if (!hit) return null;
    return { category: hit.result, byRule: true, rule: hit };
  }

  /** 결제수단 학습 규칙 */
  function method(text, merchant, validMethods, parsedRules) {
    return findInText(text, merchant, 'method', validMethods, parsedRules);
  }

  /** 결제자 학습 규칙 */
  function who(text, merchant, people, parsedRules) {
    return findInText(text, merchant, 'who', people, parsedRules);
  }

  /** 탭/구역 학습 규칙 (예: 키워드 → fridge:freezer · pantry:laundry · med · subs) */
  function findTabRule(text, parsedRules) {
    var tNorm = normKey(text || '');
    var rules = Array.isArray(parsedRules) ? parsedRules : all();
    if (!tNorm || !rules.length) return null;
    var best = null;
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (!r || r.field !== 'tab') continue;
      var res = String(r.result || '').trim();
      var m = LEARNED_TAB_RE.exec(res);
      if (!m) continue;
      var kw = normKey(r.keyword);
      if (!kw || kw.length < 2) continue;
      var hit = tNorm.indexOf(kw) >= 0 || (kw.indexOf(tNorm) >= 0 && tNorm.length >= 2);
      if (!hit) continue;
      var score = kw.length + (tNorm === kw ? 100 : 0);
      if (!best || score > best.score) {
        best = {
          tab: m[1], sub: m[2] || '', keyword: String(r.keyword || ''), result: res, score: score,
          source: r.source || '', cycleMonths: Number(r.cycleMonths) || 0, petKind: String(r.petKind || '')
        };
      }
    }
    return best;
  }

  /* ============================================================
   * 🗣️ 자연어 학습 규칙 명령 (2026-12-26 · 원준·은희 전용판)
   * ------------------------------------------------------------
   * "앞으로 보람주유소는 차량·유지 변동비로 기억해 줘"
   * "파티용품은 팬트리에 넣지 마"
   * "스타벅스 학습 규칙 지워 줘"
   * 처럼 말·글로 명령하면 WooriAILearningRules 에 직접 추가·수정·삭제한다.
   * 기록 문장과 섞여 있으면("오늘 보람주유소 5만 원 주유했고 앞으로 …") 명령 부분만
   * 떼어내고 나머지(residualText)는 0원 기록 파서/AI 로 넘긴다.
   * ============================================================ */
  var FALLBACK_CATEGORIES = ['식비', '카페·간식', '배달·외식', '편의점', '술·유흥', '베이커리·디저트', '식재료·반찬', '주거·월세', '공과금·관리비', '통신비', '구독·OTT', '생필품·마트', '세탁·수선', '가구·인테리어', '가전·디지털', '식물·원예', '집수리·청소', '택배·우편', '육아·가족', '사진·인쇄', '주유·충전', '세차·정비', '주차', '통행료', '대중교통·택시', '항공·철도', '쇼핑', '의류·잡화', '화장품·뷰티', '미용·관리', '보험', '병원·진료', '약국', '치과', '영양제·건강식품', '안경·렌즈', '운동·헬스', '여가·문화', '영화·공연', '취미·레저', '캠핑·아웃도어', '게임·앱결제', '여행·숙박', '도서·문구', '교육·자기계발', '시험·자격증', '반려동물', '펫병원·미용', '경조사·선물', '축의·조의금', '모임·회비', '기부·후원', '세금·금융', '대출이자·수수료', '관공서·과태료', '법률·세무', '위약금·취소수수료', '업무·부업', '용돈', '기타'];
  var FALLBACK_METHODS = ['신용카드', '체크카드', '지역화폐', '간편결제(페이)', '계좌이체', '현금', '기타'];
  var TAB_WORDS = [
    { re: /(냉동실|냉동고|냉동칸|냉동)/, result: 'fridge:freezer' },
    { re: /(냉장실|냉장고|냉장칸|냉장)/, result: 'fridge:fridge' },
    { re: /(팬트리|펜트리|창고)/, result: 'pantry' },
    { re: /(약\s*[·\/]?\s*영양제|약통|영양제)/, result: 'med' },
    { re: /(구독\s*[·\/]?\s*고정비|고정비\s*탭)/, result: 'subs' },
    { re: /(반려동물|애완동물)/, result: 'gamja' },
    { re: /(차량\s*관리|차량\s*탭)/, result: 'car' }
  ];
  function tabLabel(res) {
    return ({ 'fridge:freezer': '🧊 냉동', 'fridge:fridge': '🧊 냉장', 'pantry': '📦 팬트리', 'med': '💊 약·영양제', 'subs': '🔁 구독·고정비', 'gamja': '🐾 반려동물', 'car': '🚗 차량' })[res] || res;
  }
  function slugify(v) {
    var s = String(v == null ? '' : v).normalize('NFKC').replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 50);
    return s || 'rule';
  }
  function optName(v) {
    if (v && typeof v === 'object') return String(v.name || v.label || v.value || '').trim();
    return String(v == null ? '' : v).trim();
  }
  // 🥬 식재료 보관 칸 슬롯 id → 사람이 읽는 이름 (food_zone 학습 규칙 설명용)
  var FOOD_SLOT_LABEL = {
    fridge_veg: '냉장 신선·야채칸', fridge_shelf_top: '냉장 상단 선반', fridge_shelf_mid: '냉장 중단 선반',
    fridge_door_l: '냉장 왼쪽 문짝', fridge_door_r: '냉장 오른쪽 문짝', fridge_door: '냉장 문짝',
    fridge_egg: '계란·멀티수납', freezer: '냉동실', room_temp: '상온·양념장',
    kimchi_top: '김치냉장고 상칸', kimchi_mid: '김치냉장고 중칸', kimchi_bot: '김치냉장고 하칸', kimchi_l: '김치냉장고 왼칸', kimchi_r: '김치냉장고 오른칸'
  };
  function commandUniverse(opts) {
    var cats = [];
    function addCat(c) { var n = optName(c); if (n && cats.indexOf(n) < 0) cats.push(n); }
    if (opts && Array.isArray(opts.categories)) opts.categories.forEach(addCat);
    try {
      if (window.WooriAIApp && Array.isArray(window.WooriAIApp.categories)) window.WooriAIApp.categories.forEach(addCat);
    } catch (e) {}
    FALLBACK_CATEGORIES.forEach(addCat);
    var methods = [];
    function addMethod(m) { var n = optName(m); if (n && methods.indexOf(n) < 0) methods.push(n); }
    if (opts && Array.isArray(opts.methods)) opts.methods.forEach(addMethod);
    try {
      if (window.WooriAIApp && Array.isArray(window.WooriAIApp.methods)) window.WooriAIApp.methods.forEach(addMethod);
    } catch (e2) {}
    FALLBACK_METHODS.forEach(addMethod);
    return { cats: cats, methods: methods };
  }
  // 🔁 예전 카테고리 이름으로 말해도 가장 가까운 새 60종 카테고리로 기억한다
  var LEGACY_CAT_ALIAS = { '교통·주유': '주유·충전', '차량·유지': '세차·정비', '생활·마트': '생필품·마트', '의료·건강': '병원·진료' };
  function pickCategory(text, cats) {
    var s = String(text || ''), best = '';
    for (var i = 0; i < cats.length; i++) {
      var c = String(cats[i] || '');
      if (c.length >= 2 && s.indexOf(c) >= 0 && c.length > best.length) best = c;
    }
    if (!best) {
      Object.keys(LEGACY_CAT_ALIAS).forEach(function (oldN) {
        if (s.indexOf(oldN) >= 0 && cats.indexOf(LEGACY_CAT_ALIAS[oldN]) >= 0 && !best) best = LEGACY_CAT_ALIAS[oldN];
      });
    }
    return best;
  }
  function pickMethod(text, methods) {
    var s = String(text || '');
    if (/체크\s*카드/.test(s)) return '체크카드';
    if (/신용\s*카드/.test(s)) return '신용카드';
    var best = '';
    for (var i = 0; i < methods.length; i++) {
      var m = String(methods[i] || '');
      if (!m || m === '기타') continue;
      if (s.indexOf(m) >= 0 && m.length > best.length) best = m;
    }
    return best;
  }
  function cleanResidual(s) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    var prev;
    do {
      prev = t;
      t = t.replace(/(?:,|;|·|\s|그리고|그러고|또|및|했고|했구|하고|이고|있고|구매했고|썼고|쓰고|먹고|사고|갔고|왔고|와서|가서|해서|되어서)+$/g, '').trim();
    } while (t !== prev);
    t = t.replace(/^(?:그리고|그러고|그런데|또|,|;|및)\s+/g, '').trim();
    return t;
  }
  /** 카테고리 이름을 자연어 단어에서 느슨하게 찾는다 ("생활비" → 생활·마트/생필품·마트) */
  function pickCategoryLoose(text, cats) {
    var c = pickCategory(text, cats);
    if (c) return c;
    var v = String(text || '').replace(/(?:로|으로|비용|비|값|용|비로)$/g, '').trim();
    if (!v) return '';
    for (var i = 0; i < cats.length; i++) { var c2 = String(cats[i] || ''); if (c2.length >= 2 && (c2.indexOf(v) >= 0 || v.indexOf(c2) >= 0)) return c2; }
    var SYN = { '생활': ['생활', '생필품'], '장보기': ['식재료', '장보기'], '마트': ['마트', '생필품'], '밥': ['식비'], '커피': ['카페'], '택시': ['택시', '대중교통'], '약': ['약국'], '술': ['술'] };
    var keys = Object.keys(SYN);
    for (var k = 0; k < keys.length; k++) {
      if (v.indexOf(keys[k]) >= 0) {
        for (var j = 0; j < SYN[keys[k]].length; j++) {
          for (var h = 0; h < cats.length; h++) { var c3 = String(cats[h] || ''); if (c3.indexOf(SYN[keys[k]][j]) >= 0) return c3; }
        }
      }
    }
    return '';
  }
  function parseRememberValue(valText, cats, methods) {
    var val = String(valText || '').trim();
    var out = {};
    var cat = pickCategory(val, cats);
    if (cat) out.category = cat;
    var meth = pickMethod(val, methods);
    if (meth) out.method = meth;
    if (/고정\s*비|고정\s*지출/.test(val)) out.fixed = '1';
    else if (/변동\s*비|변동\s*지출/.test(val)) out.fixed = '0';
    // 🔁 할부 개월수 — "3개월 할부" / "할부 6개월" / "일시불" → installment 규칙
    var im = /(\d{1,3})\s*(?:개월|회)\s*(?:무이자\s*)?(?:할부)?/.exec(val) || /할부\s*(\d{1,3})\s*(?:개월|회)/.exec(val);
    if (im) {
      var inN = Number(im[1] || im[2]);
      if (inN >= 1 && inN <= 120) out.installment = String(inN);
    } else if (/일시불/.test(val)) {
      out.installment = '1';
    }
    // 🏷️ #태그 — "#제주여행" → tag 규칙
    var tgm = /#([0-9A-Za-z가-힣_]{1,20})/.exec(val);
    if (tgm && !/^[0-9]+$/.test(tgm[1])) out.tag = tgm[1];
    for (var i = 0; i < TAB_WORDS.length; i++) { if (TAB_WORDS[i].re.test(val)) { out.tab = TAB_WORDS[i].result; break; } }
    return out;
  }

  /**
   * 자연어 문장에서 학습 규칙 명령을 뽑는다.
   * 반환: { hasCommand, commands:[{action:'upsert'|'delete', field, keyword, result}], residualText }
   */
  function interpretCommand(rawText, opts) {
    opts = opts || {};
    var text = String(rawText == null ? '' : rawText).trim();
    var result = { hasCommand: false, commands: [], residualText: text, spans: [] };
    if (!text) return result;
    var U = commandUniverse(opts);
    var spans = [];
    var commands = [];
    function overlaps(s, e) { for (var i = 0; i < spans.length; i++) { if (s < spans[i][1] && e > spans[i][0]) return true; } return false; }
    var m;

    // 1) 삭제 명령 — "스타벅스 학습 규칙 지워 줘" / "스타벅스 규칙 삭제해"
    var delRe = /(?:앞으로\s*)?([^\s,;。.\n]{1,24}?)(?:의|은|는|이|가)?\s*(?:학습\s*)?(?:규칙|기억)\s*(?:을|를)?\s*(?:지워|지우|삭제|없애|잊어|빼|제거)\s*(?:줘|주세요|줘요|라|어|버려|버려줘)*/g;
    while ((m = delRe.exec(text))) {
      var kdel = String(m[1] || '').replace(/(?:의|은|는|이|가)$/, '').trim();
      if (!kdel || overlaps(m.index, m.index + m[0].length)) continue;
      commands.push({ action: 'delete', field: '', keyword: kdel, result: '' });
      spans.push([m.index, m.index + m[0].length]);
    }
    // 2-b) 🔕 알림 자동등록 차단 해제 — "모임통장 알림 자동등록 다시 허용해 줘" / "모임통장 알림 차단 풀어줘"
    var ignDelRe = /(?:앞으로(?:는)?\s*)?([^,;。.\n]{1,24}?)\s*(?:알림|문자|알림톡|푸시)\s*(?:은|는|이|가)?\s*(?:자동\s*등록\s*|자동\s*기입\s*)?(?:다시\s*)?(?:허용해|허용|해제해|해제|풀어\s*줘|풀어줘|풀어|받아\s*줘|받아줘|복구해\s*줘|복구해줘|복구|다시\s*기록해\s*줘|다시\s*기록해줘|다시\s*기록해|다시\s*기록|지워\s*줘|지워줘|지워|지우|삭제해|삭제|없애)\s*(?:줘|주세요|줘요|라|어|버려|버려줘)*/g;
    while ((m = ignDelRe.exec(text))) {
      var kid = String(m[1] || '').replace(/(?:의|은|는|이|가)$/, '').trim();
      if (!kid || overlaps(m.index, m.index + m[0].length)) continue;
      commands.push({ action: 'ignore_remove', field: 'ignore_notif', keyword: kid, result: '' });
      spans.push([m.index, m.index + m[0].length]);
    }
    // 2-c) 🔕 알림 자동등록 차단 — 원천 규칙 (v1.0.209)
    //   · "9538은 내 용돈통장이라 알림떠도 기록 무시" → keyword 9538 · note 용돈통장
    //   · "끝자리 0424 통장은 이체라 넣지 마" → 0424 · "모임통장 알림 오면 자동기록 빼줘" → 모임통장
    //   · "카카오페이 충전 알림 무시해" → 카카오페이 충전 · ("알림 떠도/와도/올 때/오는 거/뜨면" + "기록" 동사 포함)
    function ignCleanNote(x) {
      var t = String(x || '').replace(/^[\s,·\-]+|[\s,·\-]+$/g, '');
      t = t.replace(/^(?:앞으로(?:는)?|이제|나의|내|제|우리)\s+/, '').replace(/(?:은|는|이|가|을|를|도|의|라서|이라|니까|라|야|요)+$/g, '').trim();
      return t.slice(0, 24);
    }
    function extractIgnoreKeyword(cl) {
      if (!cl) return null;
      var s0 = String(cl);
      var mHint = /(?:내|제|나의|우리)?\s*([가-힣A-Za-z0-9]*(?:통장|페이|카드|계좌|뱅킹|박스)[가-힣A-Za-z0-9]*)/.exec(s0);
      var hint = mHint ? ignCleanNote(mHint[1]) : '';
      // ① 끝자리/끝4자리 숫자
      var m = /(?:끝\s*(?:자리|4\s*자리|네\s*자리)|끝자리)\s*(?:번호)?\s*(\d{2,6})/.exec(s0);
      if (m) return { keyword: m[1], note: hint };
      // ② 3~6자리 숫자 코드 (계좌·카드 끝자리·통장 번호 조각)
      var m2 = /(?:^|[^\d])(\d{3,6})(?!\d)/.exec(s0);
      if (m2) {
        var rest = s0.replace(m2[0], ' ').replace(/\d{3,6}/g, ' ');
        var nm = /(?:내|제|나의|우리)?\s*([가-힣A-Za-z0-9]*(?:통장|페이|카드|계좌|뱅킹|박스|용돈|월급|적금|예금)[가-힣A-Za-z0-9]*)/.exec(rest);
        return { keyword: m2[1], note: nm ? ignCleanNote(nm[1]) : hint };
      }
      // ③ '알림/문자/알림톡/푸시' 앞의 이름 ("모임통장", "카카오페이 충전")
      var m3 = /^(.*?)\s*(?:의\s*)?(?:알림|문자|알림톡|푸시)/.exec(s0);
      if (m3) {
        var k3 = String(m3[1] || '');
        k3 = k3.replace(/\s*(?:이라서|이라|라서|이니까|니까|거라서|이어서|여서|해서)\s*.*$/, '').replace(/(?:은|는|이|가|을|를|도)\s*$/, '').trim();
        k3 = k3.replace(/^(?:앞으로(?:는)?|이제)\s+/, '').replace(/^(?:내|제|나의|우리)\s+/, '').trim();
        if (k3.length > 16) { var mNoun = /([가-힣A-Za-z0-9]{2,14}(?:통장|페이|카드|계좌|뱅킹|박스|충전)?)$/.exec(k3); if (mNoun) k3 = mNoun[1]; }
        if (k3.length >= 2) return { keyword: k3, note: '' };
      }
      // ④ 알림 단어가 없는 문장 ("끝자리 0424 통장은 이체라 넣지 마") — 이유 연결어 앞부분에서 뽑기
      var partA = s0.split(/\s*(?:이라서|이라|라서|이니까|니까|거라서|이어서|여서|해서)/)[0];
      partA = partA.replace(/(?:알림|문자|알림톡|푸시|자동\s*기록|자동\s*기입|자동\s*등록|기록|기입|등록|입력|저장|무시|차단|제외|막아|빼|넣지|하지|말아|줘|주세요|해|요)+/g, ' ').replace(/\s+/g, ' ').trim();
      partA = partA.replace(/^(?:앞으로(?:는)?|이제|내|제|나의|우리)\s+/, '').replace(/(?:은|는|이|가|을|를|도)\s*$/, '').trim();
      if (partA.length > 20) { var mN2 = /([가-힣A-Za-z0-9]{2,14}(?:통장|페이|카드|계좌|뱅킹|박스)?)$/.exec(partA); if (mN2) partA = mN2[1]; }
      if (partA.length >= 2) return { keyword: partA, note: hint };
      return null;
    }
    var ignClauses = text.split(/[,\n;。]+/).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    if (!ignClauses.length) ignClauses = [text];
    ignClauses.forEach(function (cl) {
      if (/(냉장고|냉동|팬트리|재고|창고|장바구니)/.test(cl)) return;
      if (/(?:말고|대신|아니라)/.test(cl)) return;   // "쿠팡은 식비 말고 생활비로 잡아줘" 같은 분류 문장은 여기서 처리하지 않는다
      var hasNotifCtx = /(알림|문자|알림톡|푸시|기록|기입|자동\s*등록|통장|계좌|카드|페이)/.test(cl);
      if (!hasNotifCtx) return;
      var neg = /(무시|차단|빼\s*(?:줘|주세요)?|빼줘|제외|막아|넣지\s*마|넣지\s*말|기록\s*하지\s*마|기록하지마|기록\s*말아|하지\s*마|하지\s*말|안\s*해\s*줘|안\s*해줘|안\s*해|안\s*돼|안\s*되게|중단)/.test(cl);
      if (!neg) return;
      var st = text.indexOf(cl); if (st < 0) st = 0;
      var en = st + cl.length;
      if (overlaps(st, en)) return;
      var ex = extractIgnoreKeyword(cl);
      if (!ex || !ex.keyword || ex.keyword.length < 2) return;
      commands.push({ action: 'upsert', field: 'ignore_notif', keyword: ex.keyword, result: '차단', note: ex.note || '' });
      spans.push([st, en]);
    });
    // 2-f) 🔁 카테고리 교정 명령 — "쿠팡은 식비 말고 생활비로 잡아줘" / "쿠팡은 식비 말고 생활비로 기억해"
    var catFixRe = /(?:앞으로(?:는)?\s*)?([^\s,;。.\n]{1,20}?)(?:은|는|이|가)?\s+(?:[^\s,;。.\n]{1,16}?\s*(?:말고|대신|아니라)\s+)?([^\s,;。.\n]{1,16}?)(?:으로|로)\s*(?:잡아\s*(?:줘|주세요|줘요)?|분류해\s*(?:줘|주세요)?|처리해\s*(?:줘|주세요)?|기억해\s*(?:줘|주세요|줘요)?|해\s*줘|해줘)/g;
    while ((m = catFixRe.exec(text))) {
      var kcf = String(m[1] || '').replace(/(?:의|은|는|이|가)$/, '').trim();
      var vcf = String(m[2] || '').replace(/^(?:앞으로\s+|그냥\s+)/, '').trim();
      if (!kcf || kcf.length < 2 || !vcf || overlaps(m.index, m.index + m[0].length)) continue;
      var catPick = pickCategoryLoose(vcf, U.cats);
      if (!catPick) continue;
      commands.push({ action: 'upsert', field: 'category', keyword: kcf, result: catPick });
      spans.push([m.index, m.index + m[0].length]);
    }
    // 2) 재고 제외 명령 — "파티용품은 팬트리에 넣지 마"
    var noStockRe = /([^\s,;。.\n]{1,24}?)(?:은|는|이|가)?\s*(?:팬트리|냉장고|냉동고|재고|창고|식재료|장바구니)\s*(?:에|에는|에다)?\s*(?:넣지\s*(?:마|말|말아|말아줘|마줘|마요)|등록하지\s*(?:마|말)|추가하지\s*(?:마|말)|빼\s*줘|빼줘|제외해\s*줘|제외해)/g;
    while ((m = noStockRe.exec(text))) {
      var kns = String(m[1] || '').replace(/(?:의|은|는|이|가)$/, '').trim();
      if (!kns || overlaps(m.index, m.index + m[0].length)) continue;
      commands.push({ action: 'upsert', field: 'no_stock', keyword: kns, result: '1' });
      spans.push([m.index, m.index + m[0].length]);
    }
    // 2-e) 🥬 식재료 보관 칸 학습 — "식빵은 냉동실에 넣어줘" / "대파는 야채칸으로 기억해줘" / "양파 상온 보관으로 기억해"
    var fzRe = /(?:앞으로(?:는)?\s*)?([^\s,;。.\n]{1,20}?)(?:은|는|이|가)?\s*(냉동실|냉동칸|냉동|냉장실|야채칸|신선야채실|신선칸|상단\s*선반|중단\s*선반|왼쪽\s*문짝|오른쪽\s*문짝|문짝|상온\s*[·\/]?\s*양념장|상온|실온)\s*(?:에|으로|로|쪽)?\s*(?:넣어\s*(?:줘|주세요|줘요|둬|놔)?|보관해\s*(?:줘|주세요|줘요)?|기억해\s*(?:줘|주세요|줘요)?|저장해\s*(?:줘|주세요|줘요)?|두라고\s*(?:해|해줘)|넣어둬|넣어놔)/g;
    while ((m = fzRe.exec(text))) {
      var kfz = String(m[1] || '').replace(/(?:의|은|는|이|가)$/, '').trim();
      var phz = String(m[2] || '').replace(/\s+/g, '');
      if (!kfz || kfz.length < 2 || overlaps(m.index, m.index + m[0].length)) continue;
      var slotR = /냉동/.test(phz) ? 'freezer' : (/(상온|실온|양념장)/.test(phz) ? 'room_temp' : (/왼쪽/.test(phz) ? 'fridge_door_l' : (/오른쪽|문짝/.test(phz) ? 'fridge_door_r' : (/(상단|선반)/.test(phz) ? 'fridge_shelf_top' : (/중단/.test(phz) ? 'fridge_shelf_mid' : 'fridge_veg')))));
      commands.push({ action: 'upsert', field: 'food_zone', keyword: kfz, result: slotR });
      spans.push([m.index, m.index + m[0].length]);
    }
    // 3) 기억(학습) 명령 — "앞으로 보람주유소는 차량·유지 변동비로 기억해 줘"
    var memRe = /(?:앞으로(?:는)?\s*)?([^\s,;。.\n]{1,24}?)(?:은|는|이|가)\s*([^\n;。]{1,40}?)\s*(?:으로|로)?\s*(?:기억해|외워|학습해|알아\s*둬|알아둬|암기해|기억하자)\s*(?:줘|주세요|줘요|라|어)?/g;
    while ((m = memRe.exec(text))) {
      var krem = String(m[1] || '').replace(/(?:의|은|는|이|가)$/, '').trim();
      if (!krem || overlaps(m.index, m.index + m[0].length)) continue;
      var parsedVal = parseRememberValue(m[2], U.cats, U.methods);
      if (!Object.keys(parsedVal).length) continue;
      if (parsedVal.category) commands.push({ action: 'upsert', field: 'category', keyword: krem, result: parsedVal.category });
      if (parsedVal.method) commands.push({ action: 'upsert', field: 'method', keyword: krem, result: parsedVal.method });
      if (parsedVal.fixed != null) commands.push({ action: 'upsert', field: 'fixed', keyword: krem, result: parsedVal.fixed });
      if (parsedVal.installment) commands.push({ action: 'upsert', field: 'installment', keyword: krem, result: parsedVal.installment });
      if (parsedVal.tag) commands.push({ action: 'upsert', field: 'tag', keyword: krem, result: parsedVal.tag });
      if (parsedVal.tab) commands.push({ action: 'upsert', field: 'tab', keyword: krem, result: parsedVal.tab });
      spans.push([m.index, m.index + m[0].length]);
    }
    if (!commands.length) return result;
    spans.sort(function (a, b) { return a[0] - b[0]; });
    var residual = '', cur = 0;
    for (var i = 0; i < spans.length; i++) { residual += text.slice(cur, spans[i][0]); cur = spans[i][1]; }
    residual += text.slice(cur);
    result.hasCommand = true;
    result.commands = commands;
    result.spans = spans;
    result.residualText = cleanResidual(residual);
    return result;
  }

  function readAllRuleEntries() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(RULE_PREFIX) !== 0) continue;
        var raw = localStorage.getItem(k);
        if (!raw) continue;
        var o = null; try { o = JSON.parse(raw); } catch (e) { o = null; }
        if (o && typeof o === 'object') out.push({ key: k, obj: o });
      }
    } catch (e) {}
    return out;
  }

  /** 명령을 WooriAILearningRules 저장소(ai_rule_*)에 실제로 적용한다. 결과 배열을 돌려준다. */
  function applyCommands(commands, opts) {
    var list = Array.isArray(commands) ? commands : [];
    var results = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c) continue;
      var kw = String(c.keyword || '').trim();
      if (!kw) continue;
      var kwN = normKey(kw);
      if (!kwN) continue;
      if (c.action === 'ignore_remove') {
        var remIgn = removeIgnoreRule(kw);
        results.push({ action: 'delete', field: 'ignore_notif', keyword: kw, count: remIgn, ok: remIgn > 0 });
        continue;
      }
      if (c.action === 'delete') {
        var removed = 0;
        var entries = readAllRuleEntries();
        for (var j = 0; j < entries.length; j++) {
          var o = entries[j].obj || {};
          var ok = false;
          var okw = normKey(o.keyword || '');
          if (okw && (okw === kwN || okw.indexOf(kwN) >= 0 || kwN.indexOf(okw) >= 0)) ok = true;
          if (!ok) {
            var mm = /^분류_[a-z]+_(.+)$/.exec(String(entries[j].key).slice(RULE_PREFIX.length));
            if (mm && normKey(mm[1].replace(/_/g, ' ')).indexOf(kwN) >= 0) ok = true;
          }
          if (ok) { try { localStorage.removeItem(entries[j].key); removed++; } catch (e) {} }
        }
        try {
          var alt = localStorage.getItem(ALT_KEY);
          if (alt) {
            var parsed = JSON.parse(alt);
            var arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.rules) ? parsed.rules : null);
            if (arr) {
              var keep = arr.filter(function (r) {
                if (!r) return false;
                var k2 = normKey(r.keyword || '');
                if (!k2) return true;
                return !(k2 === kwN || k2.indexOf(kwN) >= 0 || kwN.indexOf(k2) >= 0);
              });
              if (keep.length !== arr.length) {
                removed += (arr.length - keep.length);
                localStorage.setItem(ALT_KEY, JSON.stringify(Array.isArray(parsed) ? keep : Object.assign({}, parsed, { rules: keep })));
              }
            }
          }
        } catch (e2) {}
        results.push({ action: 'delete', keyword: kw, count: removed, ok: removed > 0 });
        continue;
      }
      var field = String(c.field || '').trim();
      var resultVal = String(c.result == null ? '' : c.result).trim();
      if (!field || !resultVal) continue;
      // 🎤 말·글자 바꿈 규칙은 전용 저장(ai_rule_voice_replace_*)으로
      if (field === VOICE_FIELD) {
        var sv = saveVoiceReplaceRule(kw, resultVal, { source: 'manual' });
        if (sv) results.push({ action: sv.action, field: VOICE_FIELD, keyword: sv.keyword, result: sv.result, label: sv.keyword + ' → ' + sv.result, slug: sv.slug });
        continue;
      }
      var entries2 = readAllRuleEntries();
      var found = null;
      for (var e = 0; e < entries2.length; e++) {
        var o2 = entries2[e].obj || {};
        if (o2.field === field && normKey(o2.keyword || '') === kwN) { found = entries2[e]; break; }
      }
      var isIgn = isIgnoreField(field);
      if (isIgn) field = 'ignore_notif';
      if (field === 'food_zone') { field = 'food_zone'; resultVal = FOOD_SLOT_LABEL[resultVal] ? resultVal : 'fridge_veg'; }
      var slug = found ? String(found.key).slice(RULE_PREFIX.length) : ((isIgn ? '명령_ignore_notif_' : (field === 'food_zone' ? '명령_food_zone_' : (field === 'no_stock' ? '명령_no_stock_' : '분류_' + field + '_'))) + slugify(kw));
      var resTxt = isIgn ? '알림 자동등록 안 함' : (field === 'food_zone' ? (FOOD_SLOT_LABEL[resultVal] || resultVal) : (field === 'fixed' ? (resultVal === '1' ? '고정비' : '변동비') : (field === 'tab' ? tabLabel(resultVal) : (field === 'no_stock' ? '재고에 넣지 않음' : (field === 'installment' ? (resultVal === '1' ? '일시불' : resultVal + '개월 할부') : (field === 'tag' ? '#' + resultVal : (field === 'app_cmd' ? (resultVal + ' 기능 실행') : resultVal)))))));
      var objNew = {
        slug: slug,
        title: kw + ' → ' + resTxt + (isIgn ? ((c.note ? ' (' + c.note + ')' : '') + ' (알림 자동 기입 차단)') : (field === 'food_zone' ? ' (보관 칸 학습)' : ' (말·글로 기억)')),
        value: kw + (isIgn ? (' 알림은 앞으로 자동등록하지 않는다.' + (c.note ? (' (' + c.note + ' 알림)') : '') + ' (사용자가 직접 차단)') : (field === 'food_zone' ? ('은(는) 앞으로 ' + resTxt + '에 보관한다. (식재료 보관 칸)') : ('은(는) 앞으로 ' + resTxt + (field === 'no_stock' ? ' — 냉장고·팬트리 재고에 자동 등록하지 않는다.' : '로 정리한다. (사용자가 말·글로 직접 지정)')))),
        source: 'manual',
        field: field,
        keyword: kw,
        result: isIgn ? '차단' : resultVal,
        note: isIgn ? String(c.note || '') : undefined,
        updatedAt: new Date().toISOString()
      };
      try { localStorage.setItem(RULE_PREFIX + slug, JSON.stringify(objNew)); } catch (e3) {}
      results.push({ action: found ? 'update' : 'add', field: field, keyword: kw, result: resultVal, label: resTxt, slug: slug });
    }
    return results;
  }

  /** 적용 결과 → 사람이 읽는 한 줄 안내 목록 (토스트·피드백 카드 공용) */
  function describeResults(results) {
    var lines = [];
    (results || []).forEach(function (r) {
      if (!r) return;
      if (r.action === 'delete') {
        lines.push(r.ok ? ('🧠 학습 규칙 지움: ' + r.keyword + ' (' + r.count + '개)') : ('학습 규칙을 찾지 못했어요: ' + r.keyword));
      } else {
        lines.push('🧠 학습 규칙 ' + (r.action === 'update' ? '수정' : '저장') + ': ' + r.keyword + ' → ' + r.label);
      }
    });
    return lines;
  }

  /* ============================================================
   * 🔕 알림 자동등록 차단 규칙 (ignore_notif)
   * ------------------------------------------------------------
   * · 말·글로 "모임통장 알림 자동등록 막아줘" 또는 앱의 1탭 차단 버튼으로 저장한다.
   * · keyword(통장명·계좌 끝자리·가게 이름 등)가 알림 원문·가맹점에 들어 있으면
   *   알림 자동 기입(notification-ledger)을 건너뛴다. 계좌번호를 하드코딩하지 않고
   *   알림에서 뽑아낸 패턴을 그대로 기억한다.
   * ============================================================ */
  function isIgnoreField(field) {
    var f = String(field || '').trim().toLowerCase();
    return f === 'ignore_notif' || f === 'no_notif' || f === 'notif_ignore';
  }
  function listIgnoreRules(parsedRules) {
    var rules = Array.isArray(parsedRules) ? parsedRules : all();
    var out = [];
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (!r || !isIgnoreField(r.field)) continue;
      var kw = String(r.keyword || '').trim();
      if (!kw) continue;
      var kwn = normKey(kw);
      var dup = false;
      for (var j = 0; j < out.length; j++) { if (normKey(out[j].keyword) === kwn) { dup = true; break; } }
      if (dup) continue;
      out.push({ keyword: kw, slug: r.slug || '', source: r.source || '' });
    }
    return out;
  }
  /** 알림 원문·가맹점이 차단 규칙(ignore_notif)에 걸리는지 → 규칙 또는 null */
  function findIgnoreRule(text, merchant, parsedRules) {
    var rules = Array.isArray(parsedRules) ? parsedRules : all();
    var tn = normKey(text || '');
    var mn = normKey(merchant || '');
    var best = null;
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (!r || !isIgnoreField(r.field)) continue;
      var kwRaw = String(r.keyword || '').trim();
      var kw = normKey(kwRaw);
      if (!kw || kw.length < 2) continue;
      var hit = (tn && tn.indexOf(kw) >= 0) || (mn && mn.indexOf(kw) >= 0);
      if (!hit) continue;
      if (!best || kw.length > best.score) best = { keyword: kwRaw, slug: r.slug || '', field: 'ignore_notif', score: kw.length };
    }
    return best;
  }
  /** 키워드로 알림 차단 규칙 추가(이미 있으면 그대로) */
  function addIgnoreRule(keyword) {
    var kw = String(keyword == null ? '' : keyword).trim();
    if (!kw) return null;
    var res = applyCommands([{ action: 'upsert', field: 'ignore_notif', keyword: kw, result: '차단' }]);
    return (res && res[0]) || null;
  }
  /** 키워드에 해당하는 알림 차단 규칙(ignore_notif)만 삭제 — 다른 학습 규칙은 건드리지 않는다 */
  function removeIgnoreRule(keyword) {
    var kwN = normKey(keyword || '');
    if (!kwN) return 0;
    var removed = 0;
    var entries = readAllRuleEntries();
    for (var i = 0; i < entries.length; i++) {
      var o = entries[i].obj || {};
      if (!isIgnoreField(o.field)) continue;
      var k2 = normKey(o.keyword || '');
      if (k2 && (k2 === kwN || k2.indexOf(kwN) >= 0 || kwN.indexOf(k2) >= 0)) {
        try { localStorage.removeItem(entries[i].key); removed++; } catch (e) {}
      }
    }
    try {
      var alt = localStorage.getItem(ALT_KEY);
      if (alt) {
        var parsed = JSON.parse(alt);
        var arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.rules) ? parsed.rules : null);
        if (arr) {
          var keep = arr.filter(function (r) {
            if (!r || !isIgnoreField(r.field)) return true;
            var k3 = normKey(r.keyword || '');
            return !(k3 && (k3 === kwN || k3.indexOf(kwN) >= 0 || kwN.indexOf(k3) >= 0));
          });
          if (keep.length !== arr.length) {
            removed += (arr.length - keep.length);
            localStorage.setItem(ALT_KEY, JSON.stringify(Array.isArray(parsed) ? keep : Object.assign({}, parsed, { rules: keep })));
          }
        }
      }
    } catch (e2) {}
    return removed;
  }

  /* ============================================================
   * 🎤 말·글자 자동 바꿈 규칙 (voice_replace · 2026-12-27)
   * ------------------------------------------------------------
   * · 음성 입력·글자 입력에서 특정 표현을 다른 표현으로 자동 치환한다.
   *   예: "한 모" → "1모" · "비타민 디" → "비타민D" · "스타벅스" 오인식 교정
   * · 저장: localStorage `ai_rule_voice_replace_<slug>` — 다른 ai_rule_* 처럼 household_kv 로 가족 간 동기화된다.
   * · 음성 입력 칸을 사용자가 고치면 voice-input.js 가 자동으로 저장하고,
   *   🧠 학습 규칙 관리 창에서 직접 추가(+)·수정(✏️)·삭제(🗑️)할 수 있다.
   * ============================================================ */
  var VOICE_FIELD = 'voice_replace';
  function normPhrase(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function isVoiceReplaceRule(r) {
    return !!(r && typeof r === 'object' && String(r.field || '').trim() === VOICE_FIELD);
  }
  /** 말·글자 바꿈 규칙 목록 — 긴 표현부터 치환되도록 길이 내림차순, 같은 표현은 가장 최근 규칙만 */
  function listVoiceReplaceRules() {
    var raw = readRawRules();
    var list = [];
    (raw || []).forEach(function (r, idx) {
      if (!isVoiceReplaceRule(r)) return;
      var kw = normPhrase(r.keyword), res = normPhrase(r.result);
      if (!kw || !res || kw === res) return;
      list.push({ keyword: kw, result: res, slug: String(r.slug || ''), source: String(r.source || ''), updatedAt: String(r.updatedAt || ''), idx: idx });
    });
    list.sort(function (a, b) {
      if (b.keyword.length !== a.keyword.length) return b.keyword.length - a.keyword.length;
      return String(b.updatedAt).localeCompare(String(a.updatedAt));
    });
    var seen = {}, out = [];
    list.forEach(function (r) {
      var k = normKey(r.keyword);
      if (!k || seen[k]) return;
      seen[k] = 1;
      out.push({ keyword: r.keyword, result: r.result, slug: r.slug, source: r.source });
    });
    return out;
  }
  /** 말·글자 바꿈 규칙을 문장에 적용한다 (긴 표현부터 한 번씩 치환) */
  function applyVoiceReplace(text, parsedRules) {
    var t = String(text == null ? '' : text);
    if (!t) return t;
    var list;
    if (Array.isArray(parsedRules)) {
      list = [];
      parsedRules.forEach(function (r) { if (isVoiceReplaceRule(r)) { var kw = normPhrase(r.keyword), res = normPhrase(r.result); if (kw && res && kw !== res) list.push({ keyword: kw, result: res }); } });
      list.sort(function (a, b) { return b.keyword.length - a.keyword.length; });
    } else {
      list = listVoiceReplaceRules();
    }
    for (var i = 0; i < list.length; i++) {
      var kw = list[i].keyword, res = list[i].result;
      if (!kw || kw === res) continue;
      if (t.indexOf(kw) < 0) continue;
      t = t.split(kw).join(res);
    }
    return t;
  }
  /** 말·글자 바꿈 규칙 저장/수정 — 같은 표현 규칙이 있으면 그 키를 그대로 갱신한다. opts.key 를 주면 그 키를 수정 */
  function saveVoiceReplaceRule(keyword, result, opts) {
    opts = opts || {};
    var kw = normPhrase(keyword), res = normPhrase(result);
    if (!kw || !res || kw === res) return null;
    var LS = window.localStorage;
    if (!LS) return null;
    var entries = readAllRuleEntries();
    var slug = '';
    var i, o, k;
    if (opts.key && String(opts.key).indexOf(RULE_PREFIX) === 0) {
      var givenSlug = String(opts.key).slice(RULE_PREFIX.length);
      var gExists = false;
      for (i = 0; i < entries.length; i++) { if (entries[i].key === opts.key) { gExists = true; break; } }
      if (gExists) slug = givenSlug;
    }
    if (!slug) {
      for (i = 0; i < entries.length; i++) {
        o = entries[i].obj || {};
        if (String(o.field || '') !== VOICE_FIELD) continue;
        if (normKey(o.keyword || '') === normKey(kw)) { slug = String(entries[i].key).slice(RULE_PREFIX.length); break; }
      }
    }
    var isNew = !slug;
    if (!slug) {
      var base = 'voice_replace_' + slugify(kw).slice(0, 36);
      slug = base;
      var n = 2;
      while (LS.getItem(RULE_PREFIX + slug)) { slug = base + '_' + n; n++; }
    }
    var old = null;
    try { old = JSON.parse(LS.getItem(RULE_PREFIX + slug) || 'null'); } catch (e) { old = null; }
    var obj = {
      slug: slug,
      title: kw + ' → ' + res,
      value: '“' + kw + '” → “' + res + '” (말·글자 자동 바꿈)',
      source: (old && old.source) || opts.source || 'manual',
      field: VOICE_FIELD,
      keyword: kw,
      result: res,
      updatedAt: new Date().toISOString()
    };
    try { LS.setItem(RULE_PREFIX + slug, JSON.stringify(obj)); } catch (e2) { return null; }
    return { key: RULE_PREFIX + slug, slug: slug, keyword: kw, result: res, action: isNew ? 'add' : 'update' };
  }
  function deleteVoiceReplaceRule(key) {
    var k = String(key || '');
    if (!k || k.indexOf(RULE_PREFIX) !== 0) return false;
    try {
      var o = JSON.parse(window.localStorage.getItem(k) || 'null');
      if (o && o.field && String(o.field) !== VOICE_FIELD) return false;
      window.localStorage.removeItem(k);
      return true;
    } catch (e) { return false; }
  }

  /* ============================================================
   * 🎯 칸 분배 자동 학습 규칙 (field_route · 2026-12-27)
   * ------------------------------------------------------------
   * · 통합 마이크로 말한 내용이 “어느 칸에 들어갈지” 사용자가 선택하거나
   *   채워진 값을 지우고 다른 빈 칸으로 옮겨 저장하면 keyword → targetKey 로 기억한다.
   *   예: “세탁실” → loc · “조형인” → owner · “공복” → note
   * · 저장: localStorage `ai_rule_field_route_<slug>` — 다른 ai_rule_* 처럼 household_kv 로 가족 간 동기화.
   * · 통합 마이크 분배(smartFillModalFields)가 가장 먼저 확인해, 해당 표현은 그 칸으로 보내고
   *   제목·이름에서 뺀다. 🧠 학습 규칙 관리 창에서 확인·삭제할 수 있다.
   * ============================================================ */
  var FIELD_ROUTE = 'field_route';
  function isFieldRouteRule(r) {
    return !!(r && typeof r === 'object' && String(r.field || '').trim() === FIELD_ROUTE);
  }
  function routeTargetOf(r) {
    return String((r && (r.targetKey || r.result)) || '').trim();
  }
  /** 칸 분배 규칙 목록 — 긴 표현부터, 같은 표현은 가장 최근 규칙만 */
  function listFieldRouteRules() {
    var raw = readRawRules();
    var list = [];
    (raw || []).forEach(function (r, idx) {
      if (!isFieldRouteRule(r)) return;
      var kw = normPhrase(r.keyword), tk = routeTargetOf(r);
      if (!kw || !tk) return;
      list.push({ keyword: kw, targetKey: tk, targetLabel: normPhrase(r.targetLabel || ''), slug: String(r.slug || ''), source: String(r.source || ''), updatedAt: String(r.updatedAt || ''), idx: idx });
    });
    list.sort(function (a, b) {
      if (b.keyword.length !== a.keyword.length) return b.keyword.length - a.keyword.length;
      return String(b.updatedAt).localeCompare(String(a.updatedAt));
    });
    var seen = {}, out = [];
    list.forEach(function (r) {
      var k = normKey(r.keyword);
      if (!k || seen[k]) return;
      seen[k] = 1;
      out.push({ keyword: r.keyword, targetKey: r.targetKey, targetLabel: r.targetLabel, slug: r.slug, source: r.source });
    });
    return out;
  }
  function escapeReStr(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  /** 키워드가 문장 안에 있는지 — 공백은 유연하게(\s*), 앞뒤 한국어 단어 경계 허용(조사 포함) */
  function keywordSpanInText(text, keyword) {
    var t = String(text == null ? '' : text);
    var kw = normPhrase(keyword);
    if (!t || !kw) return null;
    var parts = kw.split(/\s+/).map(escapeReStr);
    var re = new RegExp(parts.join('\\s*'), 'gi');
    var m;
    while ((m = re.exec(t)) !== null) {
      var s = m.index, e = s + m[0].length;
      var before = s > 0 ? t.charAt(s - 1) : '';
      var after = t.slice(e);
      if (before && /[가-힣A-Za-z0-9]/.test(before)) continue;
      if (after && /^[가-힣A-Za-z0-9]/.test(after) && !/^(?:이|가|은|는|을|를|의|에|께|꺼|거|요|님|씨|도|만|과|와|랑|이랑|하고|부터|까지|으로|로)(?=$|[^가-힣])/.test(after)) continue;
      return { start: s, end: e, text: m[0] };
    }
    return null;
  }
  /** 문장에서 일치하는 칸 분배 규칙들을 긴 표현 우선으로 돌려준다 (원문 위치 포함) */
  function findFieldRoutes(text, parsedRules) {
    var rules = Array.isArray(parsedRules) ? parsedRules.filter(isFieldRouteRule).map(function (r) {
      return { keyword: normPhrase(r.keyword), targetKey: routeTargetOf(r), targetLabel: normPhrase(r.targetLabel || ''), slug: String(r.slug || '') };
    }) : listFieldRouteRules();
    var t = String(text == null ? '' : text);
    if (!t || !rules.length) return [];
    rules.sort(function (a, b) { return b.keyword.length - a.keyword.length; });
    var taken = [], out = [];
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (!r.keyword || !r.targetKey) continue;
      var span = keywordSpanInText(t, r.keyword);
      if (!span) continue;
      var overlap = false;
      for (var j = 0; j < taken.length; j++) { if (span.start < taken[j][1] && span.end > taken[j][0]) { overlap = true; break; } }
      if (overlap) continue;
      taken.push([span.start, span.end]);
      out.push({ keyword: r.keyword, targetKey: r.targetKey, targetLabel: r.targetLabel, slug: r.slug, start: span.start, end: span.end, text: span.text });
    }
    out.sort(function (a, b) { return a.start - b.start; });
    return out;
  }
  /** 칸 분배 규칙 저장/수정 — 같은 표현 규칙이 있으면 그 키를 그대로 갱신한다 */
  function saveFieldRouteRule(keyword, targetKey, opts) {
    opts = opts || {};
    var kw = normPhrase(keyword), tk = String(targetKey == null ? '' : targetKey).trim();
    if (!kw || !tk) return null;
    var LS = window.localStorage;
    if (!LS) return null;
    var entries = readAllRuleEntries();
    var slug = '', i, o;
    if (opts.key && String(opts.key).indexOf(RULE_PREFIX) === 0) {
      for (i = 0; i < entries.length; i++) { if (entries[i].key === opts.key) { slug = String(opts.key).slice(RULE_PREFIX.length); break; } }
    }
    if (!slug) {
      for (i = 0; i < entries.length; i++) {
        o = entries[i].obj || {};
        if (String(o.field || '') !== FIELD_ROUTE) continue;
        if (normKey(o.keyword || '') === normKey(kw)) { slug = String(entries[i].key).slice(RULE_PREFIX.length); break; }
      }
    }
    var isNew = !slug;
    if (!slug) {
      var base = 'field_route_' + slugify(kw).slice(0, 36);
      slug = base;
      var n = 2;
      while (LS.getItem(RULE_PREFIX + slug)) { slug = base + '_' + n; n++; }
    }
    var old = null;
    try { old = JSON.parse(LS.getItem(RULE_PREFIX + slug) || 'null'); } catch (e) { old = null; }
    var label = normPhrase(opts.targetLabel || (old && old.targetLabel) || '');
    var obj = {
      slug: slug,
      title: kw + ' → ' + (label || tk) + (label ? ' (' + tk + ')' : ''),
      value: '“' + kw + '”은(는) ' + (label || tk) + ' 칸으로 넣고 이름·제목에서는 뺀다. (칸 분배 학습)',
      source: opts.source || (old && old.source) || 'manual',
      field: FIELD_ROUTE,
      keyword: kw,
      targetKey: tk,
      targetLabel: label,
      result: tk,
      updatedAt: new Date().toISOString()
    };
    try { LS.setItem(RULE_PREFIX + slug, JSON.stringify(obj)); } catch (e2) { return null; }
    return { key: RULE_PREFIX + slug, slug: slug, keyword: kw, targetKey: tk, targetLabel: label, action: isNew ? 'add' : 'update' };
  }
  function deleteFieldRouteRule(key) {
    var k = String(key || '');
    if (!k || k.indexOf(RULE_PREFIX) !== 0) return false;
    try {
      var o = JSON.parse(window.localStorage.getItem(k) || 'null');
      if (o && o.field && String(o.field) !== FIELD_ROUTE) return false;
      window.localStorage.removeItem(k);
      return true;
    } catch (e) { return false; }
  }

  /** 🥬 식재료 보관 칸 학습 — 사용자가 지정한 품목 보관 칸(food_zone) 규칙 찾기 */
  function findFoodZone(text, parsedRules) {
    var rules = Array.isArray(parsedRules) ? parsedRules : all();
    var tn = normKey(text || '');
    if (!tn) return null;
    var best = null;
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (!r || String(r.field || '') !== 'food_zone') continue;
      var kw = normKey(r.keyword || '');
      var res = String(r.result || '').trim();
      if (!kw || kw.length < 1 || !res) continue;
      if (tn.indexOf(kw) < 0) continue;
      if (!best || kw.length > best.score) best = { slot: res, result: res, keyword: String(r.keyword || ''), slug: r.slug || '', score: kw.length };
    }
    return best;
  }

  /** '재고에 넣지 마' 로 기억한 품목인지 — 일회성 품목 제외 필터(isOneTimeItem)가 함께 쓴다 */
  function isNoStock(text) {
    var tn = normKey(text || '');
    if (!tn) return false;
    var rules = all();
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (!r || r.field !== 'no_stock') continue;
      var kw = normKey(r.keyword || '');
      if (kw && kw.length >= 2 && tn.indexOf(kw) >= 0) return true;
    }
    return false;
  }

  window.WooriAILearningRules = {
    version: '1.2.0',
    RULE_PREFIX: RULE_PREFIX,
    ALT_KEY: ALT_KEY,
    normKey: normKey,
    merchantCore: merchantCore,
    readRawRules: readRawRules,
    parseRuleObjects: parseRuleObjects,
    all: all,
    count: function () { return all().length; },
    findLearned: findLearned,
    findInText: findInText,
    classify: classify,
    method: method,
    who: who,
    findTabRule: findTabRule,
    tab: function (text, parsedRules) { return findTabRule(text, parsedRules); },
    interpretCommand: interpretCommand,
    applyCommands: applyCommands,
    describeResults: describeResults,
    isNoStock: isNoStock,
    isIgnoreField: isIgnoreField,
    listIgnoreRules: listIgnoreRules,
    findIgnoreRule: findIgnoreRule,
    addIgnoreRule: addIgnoreRule,
    removeIgnoreRule: removeIgnoreRule,
    findFoodZone: findFoodZone,
    VOICE_FIELD: VOICE_FIELD,
    isVoiceReplaceRule: isVoiceReplaceRule,
    listVoiceReplaceRules: listVoiceReplaceRules,
    applyVoiceReplace: applyVoiceReplace,
    saveVoiceReplaceRule: saveVoiceReplaceRule,
    deleteVoiceReplaceRule: deleteVoiceReplaceRule,
    FIELD_ROUTE: FIELD_ROUTE,
    isFieldRouteRule: isFieldRouteRule,
    listFieldRouteRules: listFieldRouteRules,
    findFieldRoutes: findFieldRoutes,
    keywordSpanInText: keywordSpanInText,
    saveFieldRouteRule: saveFieldRouteRule,
    deleteFieldRouteRule: deleteFieldRouteRule
  };
})();
