/* ============================================================
 * 포켓집사 — 🗣️ v2.0.2 한국어 NLU·대화·즉답 교차 통합 (nlu-v202.js)
 * ------------------------------------------------------------
 *  · input-physics.js(667줄) 100% 보존 + symspellpy-ko / korean-corrector(MIT) 방식
 *    자모 분해·바이그램 띄어쓰기 보강 오타 교정
 *  · idiolect-core(MIT) Confirmed-Only Phonetic NMS — 사용자가 확인·수정한 개인 표현만 학습
 *  · semCache / local-semantic-cache / smart-ai-cache(MIT) 4단 캐싱
 *    (정확 일치 → 단어 퍼지 Jaccard → 해싱 벡터 코사인 0.95↑ · 슬롯 분리 → AI 호출+저장)
 *  · 직전 3턴 문맥 · 확인 우선 · 긍정/부정 의도 전체 판별 · 음성 확인 대기 3~5초
 *  · 체감 대기 0초 즉답 UX · 시스템 설정 질문 확인 후 열기
 * ============================================================ */
(function (root) {
  'use strict';

  var VERSION = '2.0.2';
  var K_PERSONAL = 'pjs_nlu202_personal_v1';   // Confirmed-Only 개인 사전
  var K_SHORTCUT = 'pjs_nlu202_shortcuts_v1';  // 명령 단축사전 (성공 확정만)
  var K_TURNS = 'pjs_nlu202_turns_v1';

  var CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  var JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  var JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

  function nfc(s) { try { return String(s == null ? '' : s).normalize('NFC'); } catch (e) { return String(s == null ? '' : s); } }
  function readJSON(k, def) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? def : v; } catch (e) { return def; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function isSyl(ch) { var c = ch.charCodeAt(0) - 0xAC00; return c >= 0 && c <= 11171; }

  /* ---------------- 자모 분해 / 음운 유사도 (symspellpy-ko · korean-corrector 방식) ---------------- */
  function decompose(s) {
    var out = '';
    s = nfc(s);
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (isSyl(ch)) {
        var c = ch.charCodeAt(0) - 0xAC00;
        var cho = Math.floor(c / 588), jung = Math.floor((c % 588) / 28), jong = c % 28;
        out += CHO[cho] + JUNG[jung] + JONG[jong];
      } else if (/[가-힣ㄱ-ㅣA-Za-z0-9]/.test(ch)) out += ch.toLowerCase();
      else out += ' ';
    }
    return out.replace(/\s+/g, ' ').trim();
  }
  function compactJamo(s) { return decompose(s).replace(/\s+/g, ''); }
  function bigrams(s) {
    var t = String(s || '').replace(/\s+/g, ' ').trim();
    var out = [];
    for (var i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
    if (t.length === 1) out.push(t);
    return out;
  }
  function diceBigram(a, b) {
    var A = bigrams(compactJamo(a)), B = bigrams(compactJamo(b));
    if (!A.length || !B.length) return 0;
    var map = {}, hit = 0, total = 0;
    A.forEach(function (x) { map[x] = (map[x] || 0) + 1; total++; });
    B.forEach(function (x) { total++; if (map[x] > 0) { map[x]--; hit++; } });
    return (2 * hit) / total;
  }
  /** 자모 편집거리 유사도 (0~1) — 받침 탈락·연음·모음 혼동에 강하다 */
  function jamoSimilarity(a, b) {
    var A = compactJamo(a), B = compactJamo(b);
    if (A === B) return 1;
    var m = A.length, n = B.length;
    if (!m || !n) return 0;
    var prev = new Array(n + 1), cur;
    for (var j = 0; j <= n; j++) prev[j] = j;
    for (var i = 1; i <= m; i++) {
      cur = [i];
      for (var k = 1; k <= n; k++) {
        var cost = A[i - 1] === B[k - 1] ? 0 : 1;
        cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + cost);
      }
      prev = cur;
    }
    return 1 - prev[n] / Math.max(m, n);
  }
  /** 띄어쓰기 분리 보강 (symspellpy-ko 방식) — 복합어가 붙어 있어도 사전어와 자모 유사도로 후보 제시 */
  function splitCandidates(text, dictionary) {
    var t = String(text || '').replace(/\s+/g, '');
    var dict = dictionary || [];
    var out = [];
    dict.forEach(function (w) { if (w && w.length >= 2 && t.indexOf(w) >= 0) out.push({ word: w, at: t.indexOf(w) }); });
    out.sort(function (a, b) { return b.word.length - a.word.length; });
    return out.slice(0, 10);
  }

  /* ---------------- 원천 오타 규칙 (실기기 제보 12-31) ---------------- */
  // "카드별 월 수 있죠 삼성카드 등록해 줘" → "카드별 월 실적 삼성카드 등록해 줘"
  var TYPO_RULES = [
    [/(?:카드)?별?\s*월\s*수\s*있\s*죠|월\s*수\s*있\s*죠|월\s*수\s*있지|월\s*실적\s*수\s*있|카드별\s*월\s*수|월\s*실정|월\s*수\s*죠/g, '월 실적'],
    [/(?:실정|실정치|실적치)\s*(?:목표|등록|알려)/g, '실적 목표'],
    [/(?:카드)\s*(?:벌|별)\s*(?:월)?/g, '카드별 월 ']
  ];
  function applyTypoRules(s) {
    var t = String(s || '');
    for (var i = 0; i < TYPO_RULES.length; i++) { try { t = t.replace(TYPO_RULES[i][0], TYPO_RULES[i][1]); } catch (e) {} }
    return t.replace(/\s+/g, ' ').trim();
  }
  function parseCardTargetRegister(text) {
    var t = applyTypoRules(nfc(text));
    if (!/(카드\s*실적|월\s*실적|실적\s*목표|실적)/.test(t)) return null;
    var want = /(등록|설정|정해|바꿔|목표|보여|얼마|조회)/.test(t);
    if (!want) return null;
    var cards = ['삼성카드', '신한카드', '현대카드', 'KB국민카드', '국민카드', '롯데카드', '하나카드', '우리카드', 'NH농협카드', '농협카드', 'BC카드', '카카오뱅크', '토스뱅크'];
    var card = '';
    for (var i = 0; i < cards.length; i++) { if (t.indexOf(cards[i].replace(/카드$/, '')) >= 0 || t.indexOf(cards[i]) >= 0) { card = cards[i]; break; } }
    return { intent: 'card_target_register', card: card, query: /(얼마|보여|조회)/.test(t), normalized: t };
  }

  /* ---------------- Confirmed-Only Phonetic NMS (idiolect-core) ---------------- */
  function personalDict() { var d = readJSON(K_PERSONAL, []); return Array.isArray(d) ? d : []; }
  /** 사용자가 확인·수정한 표현만 저장 — 미확인 추정은 절대 학습하지 않는다 */
  function confirmPhrase(heard, canonical, opts) {
    opts = opts || {};
    if (opts.confirmed === false) return null;    // Confirmed-Only 원칙
    heard = nfc(heard).trim(); canonical = nfc(canonical).trim();
    if (!heard || !canonical || heard === canonical) return null;
    var arr = personalDict();
    var key = compactJamo(heard) + '→' + compactJamo(canonical);
    var hit = null; for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].key === key) { hit = arr[i]; break; }
    if (hit) { hit.count = (Number(hit.count) || 1) + 1; hit.at = Date.now(); }
    else { hit = { key: key, heard: heard, canonical: canonical, count: 1, at: Date.now(), source: opts.source || 'user-confirm' }; arr.push(hit); }
    if (arr.length > 300) arr = arr.slice(-300);
    writeJSON(K_PERSONAL, arr);
    return hit;
  }
  function learnConfirmedFromCorrection(recognized, corrected) { return confirmPhrase(recognized, corrected, { confirmed: true, source: 'correction' }); }
  function phoneticLookup(phrase, opts) {
    opts = opts || {};
    var t = nfc(phrase).trim(); if (!t) return null;
    var arr = personalDict(); var best = null, bestScore = 0;
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i]; if (!e) continue;
      var sc = Math.max(jamoSimilarity(t, e.heard), diceBigram(t, e.heard));
      if (e.heard === t) sc = 1;
      if (sc > bestScore) { bestScore = sc; best = e; }
    }
    var thr = Number(opts.threshold) || 0.86;
    if (best && bestScore >= thr) return { canonical: best.canonical, score: Math.round(bestScore * 100) / 100, heard: best.heard };
    return null;
  }
  function listPersonal() { return personalDict().slice(); }

  /* ---------------- 4단 캐싱 (semCache · local-semantic-cache · smart-ai-cache) ---------------- */
  var SEM_THRESHOLD = 0.95;
  var cache = { exact: {}, fuzzy: [], semantic: [], stats: { exact: 0, fuzzy: 0, semantic: 0, miss: 0, ai: 0 } };
  var STOP = /(주세요|해줘|해\s*줘|좀|그거|이거|저거|있죠|있는지|알려줘|보여줘|할래|할게|해|줘|요|은|는|이|가|을|를|의|에|에서|으로|로|도|만|와|과)$/;

  function slotOf(text) {
    // 슬롯 분리 — '커피값'(금액/카테고리)과 '식비'(카테고리)가 섞이지 않게 동사·대상 슬롯을 분리한다
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var m = /(얼마|얼마나|얼마야|얼마예요|얼마인가|합계|총액|합\s*쳐|더해|찾아|검색|등록|추가|삭제|지워|숨겨|숨김|켜|꺼|보여|열어|바꿔|설정|취소|되돌려|냉장고|가계부|예산|실적|약|영양제|구독|생신|차량)/g;
    var verbs = []; var mm; while ((mm = m.exec(t))) if (verbs.indexOf(mm[1]) < 0) verbs.push(mm[1]);
    var rest = t.replace(STOP, '').replace(/[\s?!.,~]+/g, '').trim();
    return { verbs: verbs.sort().join(','), rest: rest };
  }
  function tokenSet(text) {
    var t = String(text || '').replace(STOP, '').replace(/[^\w가-힣ㄱ-ㅣ\s]/g, ' ').trim();
    var parts = t.split(/\s+/).filter(Boolean); var set = {};
    parts.forEach(function (p) { set[p] = 1; });
    return set;
  }
  function jaccard(a, b) {
    var A = tokenSet(a), B = tokenSet(b); var ka = Object.keys(A), kb = Object.keys(B);
    if (!ka.length || !kb.length) return 0;
    var inter = 0; ka.forEach(function (k) { if (B[k]) inter++; });
    return inter / (ka.length + kb.length - inter);
  }
  /** 0MB 내장 해싱 벡터 (64차원 FNV-1a bigram 해시 → 코사인) */
  function hashVector(text) {
    var v = new Array(64).fill(0);
    var bg = bigrams(compactJamo(text));
    for (var i = 0; i < bg.length; i++) {
      var h = 2166136261;
      for (var j = 0; j < bg[i].length; j++) { h ^= bg[i].charCodeAt(j); h = (h * 16777619) >>> 0; }
      v[h & 63] += 1;
    }
    return v;
  }
  function cosine(a, b) {
    var dot = 0, na = 0, nb = 0;
    for (var i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    if (!na || !nb) return 0;
    return dot / Math.sqrt(na * nb);
  }
  function normKey(text) { return String(text || '').replace(/\s+/g, '').replace(/[?!.,~]/g, '').toLowerCase(); }
  function cacheStore(text, value, slot) {
    var k = normKey(text);
    var entry = { key: k, text: String(text || ''), value: value, slot: slot || slotOf(text), vec: hashVector(text), at: Date.now() };
    cache.exact[k] = entry;
    cache.fuzzy.push(entry); if (cache.fuzzy.length > 200) cache.fuzzy.shift();
    cache.semantic.push(entry); if (cache.semantic.length > 200) cache.semantic.shift();
    return entry;
  }
  function cacheGet(text) {
    var k = normKey(text); if (!k) return null;
    // 1단: 정확 일치 (<0.1ms)
    if (cache.exact[k]) { cache.stats.exact++; return { stage: 1, value: cache.exact[k].value, score: 1 }; }
    // 2단: 단어 퍼지 Jaccard (<1ms) — 슬롯이 같을 때만
    var slot = slotOf(text);
    var best = null, bs = 0;
    for (var i = cache.fuzzy.length - 1; i >= 0; i--) {
      var e = cache.fuzzy[i]; if (!e) continue;
      if (e.slot.verbs !== slot.verbs) continue;            // 슬롯 분리 (동사 축이 다르면 비교 안 함)
      // 단어 Jaccard + (띄어쓰기 없는 한국어 보강) 자모 바이그램 Dice 중 큰 값
      var s = Math.max(jaccard(text, e.text), diceBigram(text, e.text));
      if (s > bs) { bs = s; best = e; }
    }
    if (best && bs >= 0.8) { cache.stats.fuzzy++; return { stage: 2, value: best.value, score: Math.round(bs * 100) / 100 }; }
    // 3단: 해싱 벡터 코사인 — 보수적 기준선 0.95↑ + 슬롯(동사) 일치 필수
    var vec = hashVector(text); var bestS = null, cs = 0;
    for (var j = cache.semantic.length - 1; j >= 0; j--) {
      var e2 = cache.semantic[j]; if (!e2) continue;
      if (e2.slot.verbs !== slot.verbs) continue;
      var c = cosine(vec, e2.vec);
      if (c > cs) { cs = c; bestS = e2; }
    }
    if (bestS && cs >= SEM_THRESHOLD) { cache.stats.semantic++; return { stage: 3, value: bestS.value, score: Math.round(cs * 100) / 100 }; }
    cache.stats.miss++;
    return null;
  }
  /** 4단: 캐시 히트 없으면 handler 호출 후 저장 (handler 결과 성공·확정일 때만) */
  function cacheRun(text, handler, opts) {
    opts = opts || {};
    var hit = cacheGet(text);
    if (hit) return { hit: true, stage: hit.stage, value: hit.value, score: hit.score };
    var val = handler();
    if (val && opts.save !== false) cacheStore(text, val, slotOf(text));
    if (val) cache.stats.ai++;
    return { hit: false, stage: 4, value: val, score: 0 };
  }
  function cacheStats() { return Object.assign({}, cache.stats, { size: cache.fuzzy.length, threshold: SEM_THRESHOLD }); }
  function cacheClear() { cache.exact = {}; cache.fuzzy = []; cache.semantic = []; cache.stats = { exact: 0, fuzzy: 0, semantic: 0, miss: 0, ai: 0 }; }

  /* ---------------- 명령 단축사전 (말투 → 앱 액션 · Confirmed-Only) ---------------- */
  function shortcuts() { var s = readJSON(K_SHORTCUT, []); return Array.isArray(s) ? s : []; }
  function rememberShortcut(phrase, actionId, opts) {
    opts = opts || {};
    if (opts.confirmed === false) return null;
    phrase = nfc(phrase).trim(); actionId = String(actionId || '').trim();
    if (!phrase || !actionId) return null;
    var arr = shortcuts();
    var hit = arr.filter(function (x) { return x && x.actionId === actionId && x.norm === normKey(phrase); })[0];
    if (hit) { hit.count = (Number(hit.count) || 1) + 1; hit.at = Date.now(); }
    else { hit = { norm: normKey(phrase), phrase: phrase, actionId: actionId, count: 1, at: Date.now(), slot: slotOf(phrase) }; arr.push(hit); }
    if (arr.length > 200) arr = arr.slice(-200);
    writeJSON(K_SHORTCUT, arr);
    return hit;
  }
  function lookupShortcut(text) {
    var arr = shortcuts(); var k = normKey(text);
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].norm === k) return { actionId: arr[i].actionId, score: 1, via: 'exact' };
    var slot = slotOf(text); var best = null, bs = 0;
    for (var j = 0; j < arr.length; j++) {
      var e = arr[j]; if (!e) continue;
      if (e.slot && slot.verbs && e.slot.verbs !== slot.verbs) continue;
      var sc = Math.max(jaccard(text, e.phrase), jamoSimilarity(text, e.phrase));
      if (sc > bs) { bs = sc; best = e; }
    }
    if (best && bs >= 0.86) return { actionId: best.actionId, score: Math.round(bs * 100) / 100, via: 'fuzzy' };
    return null;
  }

  /* ---------------- 긍정 / 부정 의도 전체 판별 ---------------- */
  var YES_WORDS = ['그래', '그래라', '그래요', '응', '응응', '어', '어어', '좋아', '좋아요', 'ㅇㅋ', 'ㅇㅋㅇㅋ', 'ㄱㄱ', '고고', '고', '콜', '오케이', '오키', 'ok', 'okay', 'yes', '네', '넵', '넹', '예', '예스', '맞아', '맞아요', '그렇게 해', '그렇게 해줘', '그렇게 해 줘', '그리해', '열어', '열어줘', '열어 줘', '해줘', '해 줘', '해라', '당연', '당연하지', '당근', '좋아 그래', '그럼', '그렇게 하자', '하자', '진행', '확인', 'ㅇ'];
  var NO_WORDS = ['아니', '아니야', '아뇨', '아니요', '노', 'no', 'ㄴㄴ', '노노', '됐어', '됐어요', '됐다', '냅둬', '냅둬요', '나둬', '놔둬', '놓아둬', '취소', '취소해', '취소해줘', '싫어', '싫어요', '하지마', '하지 마', '하지마요', '그만', '그만해', '그만둬', '필요없어', '필요 없어', '안돼', '안 돼', '안해', '안 해', '안할래', '안 할래', '패스', '스킵', 'skip', 'stop', '중지', '그러지마', '그러지 마', '그러지마요'];
  function normalizePolarityText(text) {
    return nfc(text).replace(/[.!?~ㅋㅎ]+$/g, '').replace(/^[\s"'“”]+|[\s"'“”]+$/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  /** 'yes' | 'no' | 'ambiguous' — 단어 1개 땜질이 아니라 전체 표현 목록·결합 규칙으로 판별 */
  function classifyPolarity(text) {
    var t = normalizePolarityText(text);
    if (!t) return 'ambiguous';
    // 구두점·웃음(ㅋㅋ) 제거 후에도 판정
    var compact = t.replace(/\s+/g, '');
    var negHit = false, posHit = false;
    for (var i = 0; i < NO_WORDS.length; i++) {
      var w = NO_WORDS[i].toLowerCase().replace(/\s+/g, '');
      if (compact === w || compact.indexOf(w) === 0 && compact.length <= w.length + 2) { negHit = true; break; }
      if (compact.length <= 6 && compact.indexOf(w) >= 0) { negHit = true; break; }
    }
    if (negHit) return 'no';
    for (var j = 0; j < YES_WORDS.length; j++) {
      var y = YES_WORDS[j].toLowerCase().replace(/\s+/g, '');
      if (compact === y || (compact.indexOf(y) === 0 && compact.length <= y.length + 2)) { posHit = true; break; }
      if (compact.length <= 5 && compact.indexOf(y) >= 0 && y.length >= 2) { posHit = true; break; }
    }
    if (posHit) return 'yes';
    // 확인 질문에 대한 자연스러운 대답("그렇게 해 줘", "안 그러면 안 돼" 등)
    if (/(그렇게|그리|그거|네가|알아서)\s*(해|하자|해줘|해 줘)/.test(t) && !/(말|하지|말고)/.test(t)) return 'yes';
    if (/(하지\s*마|안\s*할래|안\s*그래|필요\s*없|그럴\s*필요)/.test(t)) return 'no';
    if (/(할래|해줄래|해\s*줄래|해줘)/.test(t) && !/^(뭐|누가|언제|왜)/.test(t) && /(열어|켜|보여|등록|실행|해)/.test(t)) return 'yes';
    return 'ambiguous';
  }

  /* ---------------- 직전 3턴 문맥 기억 + 지시어 해석 ---------------- */
  var turns = [];
  function pushTurn(role, text, meta) {
    turns.push({ role: role || 'user', text: String(text || ''), meta: meta || null, at: Date.now() });
    if (turns.length > 12) turns = turns.slice(-12);
    try { writeJSON(K_TURNS, turns.slice(-6)); } catch (e) {}
    return turns.slice(-3);
  }
  function getContext(n) { return turns.slice(-1 * (Number(n) || 3)); }
  function restoreTurns() { if (!turns.length) { var s = readJSON(K_TURNS, []); if (Array.isArray(s)) turns = s.slice(-6); } return turns; }
  function resetTurns() { turns = []; writeJSON(K_TURNS, []); }
  var DEIXIS_RE = /(그거|그것|그걸|그게|아까\s*거|아까\s*그거|방금\s*거|방금\s*그거|그\s*거|저거|이거|무겁나|무거워\?|그럼|그럼\s*그거|걔|그\s*때|방금\s*전)/;
  function resolveReference(text) {
    var t = nfc(text).trim();
    if (!DEIXIS_RE.test(t)) return { isReference: false, text: t, topic: null };
    restoreTurns();
    var lastUser = null, lastAny = null;
    for (var i = turns.length - 1; i >= 0; i--) {
      if (!turns[i]) continue;
      if (!lastAny) lastAny = turns[i];
      if (turns[i].role === 'user' && turns[i].text !== t && !DEIXIS_RE.test(turns[i].text)) { lastUser = turns[i]; break; }
    }
    var topic = lastUser || lastAny;
    return { isReference: true, text: t, topic: topic ? topic.text : null, topicMeta: topic ? topic.meta : null, fused: topic ? (t.replace(DEIXIS_RE, topic.text) + ' [' + t + ']') : t };
  }

  /* ---------------- 확인 우선 + 시스템 설정 질문 ---------------- */
  function proposeConfirmQuestion(actionLabel, question) {
    return {
      question: question || ((actionLabel || '그것') + ' 열어 드릴까요?'),
      chips: [{ id: 'yes', label: '네' }, { id: 'no', label: '아니요' }],
      voiceWaitMs: 4000,               // 질문 직후 음성 3~5초 자동 대기
      waiting: true
    };
  }
  /** 확인 질문에 대한 대답 처리 — 긍정일 때만 실행, 부정은 취소, 애매하면 버튼 유지 */
  function handleReply(pending, replyText) {
    var pol = classifyPolarity(replyText);
    if (pol === 'yes') return { run: true, polarity: 'yes', action: pending };
    if (pol === 'no') return { run: false, polarity: 'no', cancelled: true };
    return { run: false, polarity: 'ambiguous', keepButtons: true };
  }
  var SYSTEM_SETTINGS = [
    { id: 'network', label: '네트워크 설정', re: /(인터넷|와이파이|와이파이|wifi|wi-?fi|네트워크|모바일\s*데이터|데이터\s*켜|비행기\s*모드)/i, action: 'android.settings.WIFI_SETTINGS' },
    { id: 'bluetooth', label: '블루투스 설정', re: /(블루투스|블투|blue\s*tooth)/i, action: 'android.settings.BLUETOOTH_SETTINGS' },
    { id: 'sound', label: '소리 설정', re: /(소리|음량|벨소리|무음|진동)/, action: 'android.settings.SOUND_SETTINGS' },
    { id: 'location', label: '위치 설정', re: /(위치|GPS|지피에스|위치\s*켜)/i, action: 'android.settings.LOCATION_SOURCE_SETTINGS' },
    { id: 'notif', label: '알림 설정', re: /(알림\s*권한|알림\s*접근|알림\s*설정|알림\s*켜)/, action: 'android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS' }
  ];
  /** "인터넷 좀 켜줘" → "직접 못 켜요! [네트워크 설정] 열어 드릴까요?" (먼저 묻고 긍정 시 Settings 오픈) */
  function handleSystemSettingsRequest(text) {
    var t = nfc(text);
    if (!/(켜|꺼|열어|바꿔|잡아|설정)/.test(t)) return null;
    for (var i = 0; i < SYSTEM_SETTINGS.length; i++) {
      var s = SYSTEM_SETTINGS[i];
      if (!s.re.test(t)) continue;
      return {
        cannotDirectly: true, settingId: s.id, settingLabel: s.label, action: s.action,
        question: '직접 못 켜요! [' + s.label + '] 열어 드릴까요?',
        chips: [{ id: 'yes', label: '네' }, { id: 'no', label: '아니요' }],
        message: '직접 못 켜요! [' + s.label + '] 열어 드릴까요?'
      };
    }
    return null;
  }
  function openSystemSetting(action, opts) {
    opts = opts || {};
    try {
      if (typeof opts.open === 'function') { opts.open(action); return { ok: true, opened: 'callback', action: action }; }
      var C = root.Capacitor;
      var P = C && C.Plugins && (C.Plugins.PocketSystemSettings || C.Plugins.DeviceSettings || C.Plugins.App);
      if (P && typeof P.openAndroidSettings === 'function') { P.openAndroidSettings({ action: action }); return { ok: true, opened: 'native', action: action }; }
      // Capacitor App 플러그인은 설정 딥링크를 지원하지 않으므로 브라우저·웹 시뮬레이션에서는 기록만 남긴다
      return { ok: false, opened: 'unavailable', action: action };
    } catch (e) { return { ok: false, opened: 'error', action: action, error: String(e && e.message || e) }; }
  }

  /* ---------------- 체감 대기 0초 즉답 UX ---------------- */
  var UX = { spinnerDeadlineMs: 300, fallbackMs: 3000, firstResponseMs: 0 };
  /** 로컬 1차 결과 먼저 표시 → AI 결과는 뒤에서 조용히 덧입힘. 3초 초과 시 빠른 모델로 폴백 */
  function immediateFirst(localResult, aiPromise, handlers) {
    handlers = handlers || {};
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (localResult && typeof handlers.onLocal === 'function') { try { handlers.onLocal(localResult); } catch (e) {} }
    var state = { localShown: !!localResult, elapsedMs: 0, fallbackSuggested: false, aiDone: false };
    if (aiPromise && typeof aiPromise.then === 'function') {
      var timer = setTimeout(function () {
        if (state.aiDone) return;
        state.fallbackSuggested = true;
        if (typeof handlers.onSlow === 'function') handlers.onSlow({ fallbackModel: 'fast', elapsedMs: elapsedNow() });
      }, Number(handlers.fallbackMs) || UX.fallbackMs);
      aiPromise.then(function (v) {
        state.aiDone = true; clearTimeout(timer); state.elapsedMs = elapsedNow();
        if (typeof handlers.onAi === 'function') handlers.onAi(v, state);
        return v;
      }, function (e) { state.aiDone = true; clearTimeout(timer); if (typeof handlers.onError === 'function') handlers.onError(e); });
    }
    return state;
    function elapsedNow() { var n = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); return Math.round(n - t0); }
  }
  function shouldFallback(elapsedMs, modelSpeed) { return Number(elapsedMs) > UX.fallbackMs && modelSpeed !== 'fast'; }
  function spinnerPolicy() { return { emptySpinner: false, firstFeedbackMs: UX.spinnerDeadlineMs, fallbackMs: UX.fallbackMs, stream: true, label: '확인 중…' }; }

  /* ---------------- 통합 파이프라인 ---------------- */
  function normalizeInput(text) {
    var t = nfc(text);
    try { if (root.WooriAppCommands && typeof root.WooriAppCommands.normalizeDialect === 'function') t = root.WooriAppCommands.normalizeDialect(t); } catch (e) {}
    t = applyTypoRules(t);
    var ph = phoneticLookup(t);
    if (ph) { t = t.replace(ph.heard, ph.canonical); }
    return t.replace(/\s+/g, ' ').trim();
  }
  function analyzeUtterance(text) {
    var normalized = normalizeInput(text);
    var sys = handleSystemSettingsRequest(normalized);
    var card = parseCardTargetRegister(normalized);
    var polarity = classifyPolarity(normalized);
    var ref = resolveReference(normalized);
    var sc = lookupShortcut(normalized);
    var cached = cacheGet(normalized);
    return {
      raw: nfc(text), normalized: normalized, systemSettings: sys, cardTarget: card,
      polarity: polarity, reference: ref, shortcut: sc, cache: cached
    };
  }

  /* ---------------- 확인 질문 1탭 칩 UI ([네] | [아니요]) + 음성 3~5초 자동 대기 ---------------- */
  function openConfirmUi(question, opts) {
    opts = opts || {};
    if (typeof document === 'undefined') return null;
    var old = document.getElementById('nluConfirmCard'); if (old && old.parentNode) old.parentNode.removeChild(old);
    var card = document.createElement('div');
    card.id = 'nluConfirmCard';
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-label', '감자집사 확인 질문');
    card.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(84px + env(safe-area-inset-bottom, 0px));width:min(calc(100% - 20px),460px);z-index:1360;background:#FFFFFF;border:1.5px solid #C9DFD5;border-radius:18px;padding:12px 14px;box-shadow:0 12px 28px -10px rgba(15,23,42,.45);box-sizing:border-box;display:flex;flex-direction:column;gap:9px;font-family:inherit;';
    card.innerHTML = '<div style="display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:900;color:#176B48;"><img src="assets/cheese-tabby/default-192.png" alt="감자집사" style="width:26px;height:26px;border-radius:50%;object-fit:cover;border:1.5px solid #176B48;background:#fff;"><span>감자집사</span></div>'
      + '<div id="nluConfirmQuestion" style="font-size:14px;font-weight:800;line-height:1.4;color:#14211B;word-break:keep-all;"></div>'
      + '<div style="display:flex;gap:7px;"><button type="button" id="nluConfirmYes" style="flex:1 1 0;height:42px;border-radius:13px;border:0;background:#176B48;color:#fff;font-family:inherit;font-size:13.5px;font-weight:900;cursor:pointer;">네</button><button type="button" id="nluConfirmNo" style="flex:1 1 0;height:42px;border-radius:13px;border:1.5px solid #D7DCE3;background:#fff;color:#14211B;font-family:inherit;font-size:13.5px;font-weight:800;cursor:pointer;">아니요</button></div>'
      + '<div style="font-size:10.5px;color:#6B7F77;font-weight:700;line-height:1.4;">🎙️ 말로도 대답할 수 있어요 — 잠시 기다려 주세요 (' + Math.round((opts.voiceWaitMs || 4000) / 100) / 10 + '초)</div>';
    document.body.appendChild(card);
    document.getElementById('nluConfirmQuestion').textContent = String(question || '');
    var done = false;
    function finish(choice) {
      if (done) return; done = true;
      try { card.parentNode && card.parentNode.removeChild(card); } catch (e) {}
      var res = handleReply(opts.action || question, choice === 'yes' ? '네' : (choice === 'no' ? '아니요' : choice));
      if (typeof opts.onAnswer === 'function') { try { opts.onAnswer(choice, res); } catch (e2) {} }
    }
    document.getElementById('nluConfirmYes').onclick = function () { finish('yes'); };
    document.getElementById('nluConfirmNo').onclick = function () { finish('no'); };
    return card;
  }

  var api = {
    VERSION: VERSION,
    // 자모·바이그램
    decompose: decompose, compactJamo: compactJamo, bigrams: bigrams, diceBigram: diceBigram,
    jamoSimilarity: jamoSimilarity, splitCandidates: splitCandidates,
    // 오타 규칙
    applyTypoRules: applyTypoRules, parseCardTargetRegister: parseCardTargetRegister,
    // Confirmed-Only 개인 사전
    confirmPhrase: confirmPhrase, learnConfirmedFromCorrection: learnConfirmedFromCorrection,
    phoneticLookup: phoneticLookup, listPersonal: listPersonal,
    // 4단 캐시 · 단축사전
    SEM_THRESHOLD: SEM_THRESHOLD, slotOf: slotOf, jaccard: jaccard, hashVector: hashVector, cosine: cosine,
    cacheStore: cacheStore, cacheGet: cacheGet, cacheRun: cacheRun, cacheStats: cacheStats, cacheClear: cacheClear,
    rememberShortcut: rememberShortcut, lookupShortcut: lookupShortcut, shortcuts: shortcuts,
    // 의도·문맥
    classifyPolarity: classifyPolarity, pushTurn: pushTurn, getContext: getContext, restoreTurns: restoreTurns, resetTurns: resetTurns,
    resolveReference: resolveReference,
    // 확인·시스템 설정
    proposeConfirmQuestion: proposeConfirmQuestion, handleReply: handleReply, openConfirmUi: openConfirmUi,
    handleSystemSettingsRequest: handleSystemSettingsRequest, openSystemSetting: openSystemSetting,
    SYSTEM_SETTINGS: SYSTEM_SETTINGS,
    // 즉답 UX
    UX: UX, immediateFirst: immediateFirst, shouldFallback: shouldFallback, spinnerPolicy: spinnerPolicy,
    // 통합
    normalizeInput: normalizeInput, analyzeUtterance: analyzeUtterance,
    _keys: { K_PERSONAL: K_PERSONAL, K_SHORTCUT: K_SHORTCUT, K_TURNS: K_TURNS },
    _reset: function () { try { localStorage.removeItem(K_PERSONAL); localStorage.removeItem(K_SHORTCUT); localStorage.removeItem(K_TURNS); } catch (e) {} cacheClear(); resetTurns(); }
  };
  root.WooriNLU202 = api;
  try { if (typeof module !== 'undefined' && module && module.exports) module.exports = api; } catch (eExp) {}
})(typeof window !== 'undefined' ? window : globalThis);
