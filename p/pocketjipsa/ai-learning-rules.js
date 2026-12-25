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
      // 1) 구조화된 규칙
      if (field && keyword && result) {
        var ruleObj = { field: field, keyword: keyword, result: result, slug: slug, source: r.source || '' };
        if (Number(r.cycleMonths) > 0) ruleObj.cycleMonths = Math.max(1, Math.round(Number(r.cycleMonths)));
        if (r.petKind) ruleObj.petKind = String(r.petKind);
        out.push(ruleObj);
      }
      // 2) 예전 형식: slug '분류_<field>_<키워드>' + value의 "항상 ..."
      var m = /^분류_(category|method|who|fixed)_(.+)$/.exec(slug);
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
   * 텍스트·가맹점 정규화값으로 학습 규칙 찾기 — 가맹점 일치(포함)에 가중치
   * ⚠️ 결제자(who)·결제수단(method)은 가게 상호(가맹점) 일치로 덮어쓰지 않는다.
   *    · method: 카드·페이·뱅크 같은 결제수단 키워드가 원문에 있을 때만 적용
   *    · who: 가맹점 이름을 뺀 나머지 원문에 키워드가 있을 때만 적용
   */
  function findLearned(textNorm, merchantNorm, field, validOptions, parsedRules) {
    var rules = Array.isArray(parsedRules) ? parsedRules : all();
    var best = null;
    var strictField = (field === 'method' || field === 'who');
    var textNoMerchant = textNorm || '';
    if (strictField && merchantNorm) {
      textNoMerchant = String(textNorm || '').split(String(merchantNorm)).join('');
    }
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
      if (!hitMerchant && !hitText) continue;
      var score = kw.length + (hitMerchant ? 100 : 0) + (merchantNorm === kw ? 50 : 0);
      if (!best || score > best.score) best = { result: res, keyword: r.keyword, slug: r.slug, score: score, source: r.source };
    }
    return best;
  }

  /** (원문, 가맹점, field) 편의 — 문자열을 알아서 정규화 */
  function findInText(text, merchant, field, validOptions, parsedRules) {
    return findLearned(normKey(text || ''), normKey(merchant || ''), field, validOptions, parsedRules);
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

  window.WooriAILearningRules = {
    version: '1.0.0',
    RULE_PREFIX: RULE_PREFIX,
    ALT_KEY: ALT_KEY,
    normKey: normKey,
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
    tab: function (text, parsedRules) { return findTabRule(text, parsedRules); }
  };
})();
