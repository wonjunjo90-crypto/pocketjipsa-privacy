/* ============================================================
 * 포켓집사 — 🐱 만능 비서 감자 두뇌 (WooriGamjaBrain · 0원 로컬)
 * ------------------------------------------------------------
 * 감자가 어느 탭·어느 입구(감자 버튼 · 상단 퀵 바 · 위젯 · 빠른 기록 ·
 * AI 모달)에서 불려도, 앱 전체 12개 탭의 데이터를 실시간으로 읽어
 * 조회·수정·삭제·이동·복합 기록을 0원으로 처리한다.
 *
 *  · 조회: "이번 달 식비 얼마 썼어?" · "냉장고 곧 상하는 거 뭐야?" ·
 *          "감자 다음 접종 언제야?" · "오늘 약 먹었어?" …
 *  · 수정·삭제: "방금 적은 스타벅스 지워 줘" · "방금 적은 거 롯데카드로 바꿔 줘" …
 *  · 길잡이: "카드 실적 어디서 봐?" · "연말정산 서류 어디 올려?" → 탭 이동 + 강조
 *  · 복합: "이마트 3만원 롯데카드 사고 우유랑 두부 1모 냉장고에 넣어 줘"
 *  · 영수증 유통기한: "우유 1월 5일, 두부 12월 30일" 일괄 채우기
 *  · 사진·촬영 의도: "영수증 찍을래" → 촬영/앨범 선택 카드
 *  · 되돌리기: "방금 거 취소해 줘" → 직전 실행 원복
 *  · 개인정보 제외: 계좌번호·비밀번호·주민번호·카드번호·전화번호는 절대 읽거나 넘기지 않는다.
 * ============================================================ */
(function () {
  'use strict';
  var VERSION = '1.0.0';
  var LS = window.localStorage;
  var K_UNDO = 'gamja_undo_last_v1';
  var K_EXP_PENDING = 'gamja_expiry_pending_v1';
  var K_EXP_MUTE = 'gamja_expiry_mute_v1';
  var K_LAST_CTX = 'gamja_last_ctx_v1';
  var K_CHAT = 'gamja_chat_ctx_v1';

  /* ---------------- 공통 유틸 ---------------- */
  function p2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function isoOf(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function todayIso() { return isoOf(new Date()); }
  function nowHM() { var d = new Date(); return p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function dateOf(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return null; return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0); }
  function addIso(iso, days) { var d = dateOf(iso) || new Date(); d.setDate(d.getDate() + days); return isoOf(d); }
  function diffDays(iso) { var d = dateOf(iso); if (!d) return null; var t = new Date(); t.setHours(12, 0, 0, 0); return Math.round((d - t) / 86400000); }
  function fmt(n) { try { return Math.round(Number(n) || 0).toLocaleString('ko-KR'); } catch (e) { return String(Math.round(Number(n) || 0)); } }
  function won(n) { return fmt(n) + '원'; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function readPrefix(prefix) {
    var out = [];
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf(prefix) !== 0) continue;
        try { var o = JSON.parse(LS.getItem(k)); if (o && typeof o === 'object') out.push({ key: k, obj: o }); } catch (e) {}
      }
    } catch (e) {}
    return out;
  }
  function readJSON(key, def) { try { var v = JSON.parse(LS.getItem(key) || 'null'); return v == null ? def : v; } catch (e) { return def; } }
  function writeJSON(key, v) { try { LS.setItem(key, JSON.stringify(v)); } catch (e) {} }
  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function normKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, ''); }

  /* ============================================================
   * 🗣️ 전국 사투리 정규화 · 명령/질문 vs 기록 판별 (0원 로컬)
   * ------------------------------------------------------------
   * 말을 들으면 가장 먼저 “질문·명령”인지 “기록”인지 판별한다.
   *   · 질문·명령 → 받아 적기(빠른 기록) 창을 열지 않고 감자 말풍선/해당 화면으로
   *   · 기록     → 빠른 기록 미리보기로
   * ============================================================ */
  var GAMJA_DIALECT_RULES = [
    // 질문 어미 (경상·전라·충청·제주)
    [/(?:우짜|우야|우예|어째|어떻게)\s*(?:됐노|됐능교|됐능겨|됐능가|됐나|됐는교|됐어|됐심니꺼|됐습니꺼|됐습니까|되노|되나|돼)/g, '어떻게 됐어'],
    [/(?:얼매나|얼마나|얼매)\s*(?:썼노|썼능겨|썼능교|썼능가|썼나|쓰노|썼어)/g, '얼마나 썼어'],
    [/(?:얼매나|얼마나|얼매)\s*(?:나갔노|나갔능겨|나갔능교|나갔능가|나갔나|나갔어)/g, '얼마나 나갔어'],
    [/(?:뭐|뭘|무슨)\s*(?:샀노|샀능교|샀능겨|샀능가|샀나)/g, '뭐 샀어'],
    [/(?:뭐|뭘|무슨)\s*(?:썼능교|썼능겨|썼노|썼능가|썼나)/g, '뭐 썼어'],
    [/(?:어딨노|어디\s*있노|어디\s*있능교|어디\s*있능가|어디\s*있능겨)/g, '어디 있어'],
    [/(?:어디\s*갔노|어디\s*가노|어디\s*갔능교|어디\s*갔능겨)/g, '어디 갔어'],
    [/(?:남았능가|남았능겨|남았능교|남았노|남았나)/g, '남았어'],
    [/(?:읎나|읍나|없능가|없능겨|없능교|없노|없나)/g, '없어'],
    [/(?:됐능겨|됐능교|됐능가|됐노|되능가|되능겨|되노)/g, '됐어'],
    [/(?:샀능교|샀능겨|샀능가|샀노|샀나)/g, '샀어'],
    [/(?:썼능겨|썼능교|썼능가|썼노|썼나)/g, '썼어'],
    [/(?:나갔능겨|나갔능교|나갔능가|나갔노|나갔나)/g, '나갔어'],
    [/(?:먹었노|먹었능겨|먹었능가|먹었능교)/g, '먹었어'],
    // 삭제·취소 (지워/치워/빼/없애/취소 + 부러·뿌라·뻐 등)
    [/(?:지워|지우|치워|치우|빼|없애|뺄)\s*(?:부러|뿌라|뻐라|뻐|버라|봐라|놔라)/g, '지워 줘'],
    [/취소\s*해?\s*(?:뻐|부러|뿌라|뻐라)/g, '취소해 줘'],
    // 수정 (바꿔/고쳐/옮겨 + 부러·뿌라·뻐 등)
    [/(?:바꿔|바꾸|고쳐|고치|옮겨|옮기)\s*(?:뻐|부러|뿌라|뻐라|놔라|줘라)/g, '바꿔 줘'],
    // 기록 (적어 놔/놔라 · 써 놔 · 넣어 놔/뿌라 · 올려 놔/줘)
    [/(?:적어|써|기록해)\s*(?:놔라|놔|뿌라|부러|뻐|줘라|주라)/g, '기록해 줘'],
    [/(넣어|담아|채워|올려)\s*(?:놔라|놔|뿌라|부러|뻐|줘라|주라)/g, '$1 줘']
  ];
  function dialectNormalize(raw) {
    var t = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    for (var i = 0; i < GAMJA_DIALECT_RULES.length; i++) { try { t = t.replace(GAMJA_DIALECT_RULES[i][0], GAMJA_DIALECT_RULES[i][1]); } catch (e) {} }
    try { if (window.WooriAppCommands && typeof window.WooriAppCommands.normalizeDialect === 'function') t = window.WooriAppCommands.normalizeDialect(t); } catch (e2) {}
    // 남은 사투리 의문 어미(~노? · ~능겨? · ~능교?) — 문장 끝 동사 뒤에만 붙는 경우
    t = t.replace(/([가-힣])(?:노|능겨|능교|능가)\s*\??\s*$/, function (m, ch) { return ch + '어?'; });
    return t.replace(/\s+/g, ' ').trim();
  }

  var CLS_QUESTION = /(어떻게|얼마|얼매|뭐|뭘|뭔|무슨|몇|어디|어딨|언제|누구|누가|왜|어때|어떤|어느|있어|있나|없어|없나|읎나|남았|됐|되나|돼|나왔|나갔|알려|보여|확인|찾아|가르쳐|뭐야|뭐지|먹었|챙겼)/;
  var CLS_COMMAND = /(지워|지우|삭제|없애|빼\s*줘|뺄래|바꿔|바꾸|고쳐|수정|변경|옮겨|옮기|열어|닫아|숨겨|숨기|보이|켜|꺼\s*줘|꺼줘|꺼|등록해|추가해|만들어|정리해|설정|기억해|들어가|데려|멈춰|그만|시작해|보내|공유해|백업|복원|내보내|검색해|찾아줘|알려줘|보여줘|취소)/;
  var CLS_RECORD_VERB = /(적어|기록해|기록|써\s*놔|써놔|넣어|담아|채워|올려|샀|사고|쓰고|썼|냈|결제|먹었|먹음|구매|사야|떨어졌|다\s*먹음|올릴래|샀어|N빵|엔빵|나눠|내\s*몫|몫만|남았어|뿐이야)/;
  var CLS_HARD_CMD = /(어떻게|얼마|얼매|뭐|뭘|몇|어디|어딨|언제|누가|누구|왜|어때|알려|보여|숨겨|열어|지워|지우|삭제|취소|바꿔|고쳐|수정|변경|옮겨|옮기|찾아줘|검색해|등록해|추가해|만들어|설정|기억해|공유해|연결)/;
  /** 말·글을 “질문·명령(command) / 기록(record) / 모호(ambiguous)”로 판별 */
  function classifyUtterance(raw) {
    var t = dialectNormalize(raw);
    var out = { type: 'ambiguous', text: t, raw: String(raw == null ? '' : raw), why: [] };
    if (!t) { out.type = 'empty'; return out; }
    // 🧠 [기록으로 적기]로 실제 저장까지 끝낸 말투는 질문이 아니라 기록으로 기억한다 (2026-12-28)
    if (isRecordPhrase(t)) { out.type = 'record'; out.why = ['학습된 기록 표현']; return out; }
    // 🧠 [이대로 기억하기]로 가르친 질문 의도 키워드가 들어 있으면 질문·명령으로 본다
    try {
      var li = learnedIntents(); var tnk = normKey(t);
      for (var ii = 0; ii < li.length; ii++) {
        var kwk = normKey(li[ii] && li[ii].keyword);
        if (kwk && kwk.length >= 2 && tnk.indexOf(kwk) >= 0) { out.type = 'command'; out.why = ['학습된 질문 의도']; return out; }
      }
    } catch (eLi) {}
    var hasQMark = /\?|？/.test(t);
    var qHit = CLS_QUESTION.test(t);
    var hasQ = hasQMark || qHit;
    var hasCmd = CLS_COMMAND.test(t);
    var hasWon = parseWon(t) > 0 || /(\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원)/.test(t);
    var hasRecVerb = CLS_RECORD_VERB.test(t);
    var recMarker = /(적어\s*놔|적어\s*줘|써\s*놔|써\s*줘|기록해\s*놔|기록해\s*줘|넣어\s*놔|넣어\s*줘|올려\s*놔|올려\s*줘)/.test(t);
    var lifeRec = /(냉장고|냉동|냉장|팬트리|약|영양제|유통기한|소비기한)/.test(t) && /(넣어|넣|담아|채워|추가|등록|사야|떨어졌|먹음|먹었)/.test(t);
    if (hasQ || hasCmd) {
      // 금액이 들어간 과거형 기록(예: “스타벅스 4500원 썼어”)은 질문·명령 신호가 없으면 기록으로 본다
      if (hasWon && hasRecVerb && !CLS_HARD_CMD.test(t) && !hasQMark) { out.type = 'record'; out.why = ['금액+기록동사']; return out; }
      if (hasWon && hasRecVerb && hasQMark) { out.type = 'ambiguous'; out.why = ['금액+기록동사+물음표']; return out; }
      out.type = 'command'; out.why = [qHit ? '질문' : '', hasQMark ? '물음표' : '', hasCmd ? '명령' : ''].filter(Boolean); return out;
    }
    if (hasWon || recMarker || lifeRec || hasRecVerb) {
      out.type = 'record'; out.why = [hasWon ? '금액' : '', recMarker ? '기록표현' : '', lifeRec ? '생활기록' : '', hasRecVerb ? '기록동사' : ''].filter(Boolean); return out;
    }
    return out;   // 신호 없음 → 말풍선에서 1탭 선택으로 묻는다
  }

  /** 🗓️ 월급날(매월 시작일) 기준 주기 — settings: ledger_cycle_start (1~28, 기본 1) */
  function getCycleStartDay() { var d = Number(LS.getItem('ledger_cycle_start') || 1); return (d >= 1 && d <= 28) ? Math.floor(d) : 1; }
  function cycleRangeForAnchor(y, m, sd) {
    sd = sd || getCycleStartDay();
    if (sd <= 1) { var last = new Date(y, m, 0).getDate(); return { from: ymOf(y, m) + '-01', to: ymOf(y, m) + '-' + p2(last), sd: 1 }; }
    var ny = y, nm = m + 1; if (nm > 12) { nm = 1; ny = y + 1; }
    return { from: ymOf(y, m) + '-' + p2(sd), to: ymOf(ny, nm) + '-' + p2(sd - 1), sd: sd };
  }
  function currentCycleRange() {
    var now = new Date(); var y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
    var sd = getCycleStartDay();
    var ay = y, am = m;
    if (sd > 1 && d < sd) { am = m - 1; if (am < 1) { am = 12; ay = y - 1; } }
    return cycleRangeForAnchor(ay, am, sd);
  }

  /** 🔒 개인정보 제외 — 계좌번호·카드번호·주민번호·전화번호·비밀번호류는 지운다 */
  function scrubPrivate(text) {
    var t = String(text == null ? '' : text);
    // 라벨이 붙은 개인정보 구문
    t = t.replace(/(계좌\s*번호|계좌|비밀\s*번호|비번|비밀번호|주민\s*(?:등록)?\s*번호|주민번호|인증\s*번호|카드\s*번호|전화\s*번호|휴대폰\s*번호|연락처|초대\s*코드|공동\s*방\s*코드)\s*[:：]?\s*[0-9A-Za-z\-]{4,}/g, '$1 [제외]');
    // 긴 숫자열(계좌·카드·주민·전화 등) 마스킹 — 연도·금액(6자리 이상 금액 포함)은 살리되 010-…·12-34 등 패턴과 10자리 이상은 지운다
    t = t.replace(/(?<!\d)\d{2,6}-\d{2,7}(?!\d)/g, '[제외]');
    t = t.replace(/(?<!\d)01[016789][-\s]?\d{3,4}[-\s]?\d{4}(?!\d)/g, '[제외]');
    t = t.replace(/(?<!\d)\d{10,}(?!\d)/g, function (m) {
      // 10자리 이상 숫자: 금액(원) 표기 없이 단독이면 개인번호로 본다
      return m.length >= 10 ? '[제외]' : m;
    });
    return t;
  }
  function sanitizeTitle(s) {
    // 기록 제목에 우연히 들어간 긴 숫자·비밀번호류 제거
    var t = scrubPrivate(String(s || '')).replace(/\[제외\]/g, '').replace(/\s+/g, ' ').trim();
    return t;
  }

  /* ---------------- 데이터 로더 (실시간) ---------------- */
  function peopleNames() {
    var pn = readJSON('people_names', null);
    if (Array.isArray(pn) && pn.length) return pn.filter(Boolean);
    return ['원준', '은희'];
  }
  function loadTx() {
    var out = [];
    readPrefix('tx_').forEach(function (e) { var o = e.obj; if (o && o.id && !o.deleted) out.push(o); });
    return out;
  }
  function txTypeOf(t) {
    if (!t) return '지출';
    var ty = t.type != null ? t.type : (t.txType != null ? t.txType : '');
    if (ty === '저축·이체') return '저축·투자';
    if (ty === '') { if (String(t.category || '') === '수입') return '수입'; return '지출'; }
    return String(ty);
  }
  function txFixedOf(t) {
    if (!t) return false;
    if (txTypeOf(t) !== '지출') return false;
    // index.html txFixed 와 동일: fixed===true 이거나, fixed 값이 없을 때만 카테고리 '고정비'(이전 데이터)
    if (t.fixed === true || t.fixed === 'true' || t.fixed === 1) return true;
    return (t.fixed === undefined || t.fixed === null) && String(t.category || '') === '고정비';
  }
  function loadFridge() {
    var out = [];
    readPrefix('custom_').concat(readPrefix('item_')).forEach(function (e) {
      var o = e.obj; if (!o || !o.name || o.deleted) return;
      // index.html 과 동일 — consumed(다 먹음)·discarded(버림)·cleared(비움)는 재고에서 뺀다
      if (o.status === 'consumed' || o.status === 'discarded' || o.status === 'cleared') return;
      out.push(o);
    });
    return out;
  }
  function loadPantry() { return readPrefix('pantry_item_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name && !o.deleted; }); }
  function loadMed() { return readPrefix('med_item_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name; }); }
  function medLogToday() { return readJSON('med_log_' + todayIso(), {}) || {}; }
  function loadVaccines() { return readPrefix('gvac_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name && !o.deleted; }); }
  function loadLogs() { return readPrefix('glog_').map(function (e) { return e.obj; }).filter(function (o) { return o && !o.deleted; }); }
  function loadFilters() { return readPrefix('home_filter_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name && !o.deleted; }); }
  function loadFixedPlans() {
    var mo = new Date().getMonth() + 1;
    return readPrefix('fplan_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.title && !o.deleted; }).map(function (o) {
      if (o.seasonalAmounts) {
        var wm = Array.isArray(o.seasonalAmounts.winterMonths) ? o.seasonalAmounts.winterMonths : [11, 12, 1, 2, 3, 4];
        var amt = wm.indexOf(mo) >= 0 ? Number(o.seasonalAmounts.winterAmount) : Number(o.seasonalAmounts.offAmount);
        var cc = {}; for (var k in o) cc[k] = o[k]; cc.amount = amt; return cc;
      }
      return o;
    });
  }
  /** index.html matchFixedPlanTx 와 같은 규칙으로 이번 달 고정비 납부 여부를 판정한다 */
  function matchFixedPlanTx(p, monthTxs) {
    var t = String((p && p.title) || '');
    return (monthTxs || []).filter(function (tx) {
      var txt = String(tx.title || '') + ' ' + String(tx.note || '');
      if (t.indexOf('명절') >= 0) return /명절/.test(txt);
      if (t.indexOf('생신') >= 0) return /생신/.test(txt);
      if (t.indexOf('환갑') >= 0 || t.indexOf('칠순') >= 0) return /환갑|칠순/.test(txt);
      if (t.indexOf('자동차보험') >= 0) return /자동차보험/.test(txt);
      if (t.indexOf('월세') >= 0) return !!tx.fixed && /월세/.test(txt);
      if (t.indexOf('관리비') >= 0) return /관리비/.test(txt);
      if (/보험|실손|손해|생명|화재|라이프/.test(t)) {
        var isIns = tx.category === '보험' || tx.category === '의료·건강' || !!tx.fixed;
        var hasInsKw = /보험|실손|손해|생명|화재|라이프/.test(txt);
        var pn = peopleNames();
        var namesOwner = pn.some(function (n) { return n && t.indexOf(n) >= 0; });
        var ownerMatch = pn.some(function (n) { return n && t.indexOf(n) >= 0 && tx.who === n; });
        return isIns && hasInsKw && (ownerMatch || !namesOwner);
      }
      if (t.indexOf('가스') >= 0) return /가스/.test(txt);
      if (/반려|병원비/.test(t)) return !!tx.fixed && /병원비|반려|동물/.test(txt);
      if (/구독|멤버십|알림/.test(t)) return /구독|멤버십|알림|카드/.test(txt);
      return !!tx.fixed && t.split(/[\s·()\/,]+/).filter(function (w) { return w.length >= 2; }).some(function (w) { return txt.indexOf(w) >= 0; });
    });
  }
  function loadIns() { return readPrefix('ins_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name && !o.deleted && !o._skip; }); }
  function loadWallets() { return readPrefix('pay_wallet_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name && !o.deleted; }); }
  function loadCards() { try { return (window.WooriCardTargets && window.WooriCardTargets.list) ? window.WooriCardTargets.list() : []; } catch (e) { return []; } }
  function loadVaccineNext() {
    var arr = loadVaccines().filter(function (v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v.nextDate || '')); });
    arr.sort(function (a, b) { return String(a.nextDate).localeCompare(String(b.nextDate)); });
    return arr;
  }
  function loadFiltersWithDday() {
    var out = [];
    loadFilters().forEach(function (f) {
      var last = String(f.lastDate || ''), cyc = Number(f.cycleDays) || 0;
      if (!last || !cyc) { out.push({ name: f.name, dday: null }); return; }
      var d = dateOf(last); if (!d) return;
      d.setDate(d.getDate() + cyc);
      var next = isoOf(d);
      out.push({ name: f.name, dday: diffDays(next), next: next });
    });
    return out;
  }
  function planDayOf(p) {
    var s = String(p.day == null ? '' : p.day);
    var m = /(\d{1,2})\s*일/.exec(s) || /^(\d{1,2})$/.exec(s.trim());
    return m ? Number(m[1]) : null;
  }
  function fixedPaidThisMonth(p) {
    var ym = todayIso().slice(0, 7);
    var monthTx = loadTx().filter(function (t) { return txTypeOf(t) === '지출' && String(t.date || '').indexOf(ym) === 0; });
    return matchFixedPlanTx(p, monthTx).length > 0;
  }

  /* ---------------- 우리 집 말·별칭 사전 (0원 기본) ---------------- */
  var NICKNAME_SYN = [
    ['아아', '아이스 아메리카노'], ['아아', '아메리카노'], ['뜨아', '따뜻한 아메리카노'], ['뜨아', '아메리카노'],
    ['얼죽아', '아이스 아메리카노'], ['아샷추', '아이스티 샷 추가'], ['복숭아 아이스티', '아이스티'],
    ['삼겹', '삼겹살'], ['대패', '대패삼겹살'], ['목살', '돼지 목살'], ['꽃갈비', '소갈비'],
    ['라면', '라면'], ['컵라면', '컵라면'], ['분식', '김밥·떡볶이'], ['떡볶', '떡볶이'],
    ['모래', '고양이 모래'], ['사료', '반려동물 사료'], ['간식', '간식'], ['배변패드', '애견 패드'],
    ['집세', '월세'], ['집값', '주거·월세'], ['전기', '전기세'], ['가스', '가스비'], ['수도', '수도세'],
    ['관리비', '관리비'], ['통신', '통신비'], ['핸드폰', '통신비'], ['휴대폰', '통신비'], ['인터넷', '통신비'],
    ['주유', '주유·충전'], ['기름', '주유·충전'], ['세차', '세차·정비'], ['검사', '자동차 검사'],
    ['약값', '약국'], ['병원비', '병원·진료'], ['치과비', '치과'], ['영양제', '영양제·건강식품'],
    ['배달', '배달·외식'], ['편의점', '편의점'], ['마트', '생필품·마트'], ['장보기', '식비'],
    ['옷', '의류·잡화'], ['신발', '의류·잡화'], ['화장품', '화장품·뷰티'], ['미용실', '미용·관리'],
    ['넷플', '넷플릭스'], ['유튜브', '구독·OTT'], ['구독', '구독·OTT'], ['게임', '게임·앱결제'],
    ['축의', '축의·조의금'], ['조의', '축의·조의금'], ['선물', '경조사·선물'], ['회비', '모임·회비'],
    ['주차', '주차'], ['택시', '대중교통·택시'], ['버스', '대중교통·택시'], ['지하철', '대중교통·택시'],
    ['영화', '영화·공연'], ['책', '도서·문구'], ['문구', '도서·문구'], ['학원', '교육·자기계발'], ['교재', '시험·자격증']
  ];
  function nicknameExpansions(word) {
    var w = normKey(word); var out = [];
    if (!w) return out;
    NICKNAME_SYN.forEach(function (p) { if (normKey(p[0]) === w && out.indexOf(p[1]) < 0) out.push(p[1]); });
    return out;
  }
  function expandNicknameText(t) {
    // 사용자가 말·글로 배운 voice_replace 규칙이 있으면 그것을 우선 적용
    var s = String(t || '');
    try { if (window.WooriAILearningRules && typeof WooriAILearningRules.applyVoiceReplace === 'function') s = WooriAILearningRules.applyVoiceReplace(s) || s; } catch (e) {}
    return norm(s);
  }

  /* ---------------- 오늘의 감자 브리핑 · 뱃지 ---------------- */
  function medDueToday() {
    var items = loadMed(); var log = medLogToday(); var hm = nowHM(); var out = [];
    items.forEach(function (m) {
      if (log[m.id] || log[m.name]) return;
      var times = String(m.times || '').match(/\d{2}:\d{2}/g) || [];
      if (!times.length) { out.push(m); return; }
      if (times.some(function (t) { return t <= hm; })) out.push(m);
    });
    return out;
  }
  function expiringSoon(days) {
    days = days == null ? 3 : days;
    var out = [];
    loadFridge().forEach(function (it) {
      var dd = diffDays(it.expiry); if (dd == null) return;
      if (dd <= days) out.push({ name: it.name, expiry: it.expiry, dday: dd, obj: it });
    });
    out.sort(function (a, b) { return a.dday - b.dday; });
    return out;
  }
  function unpaidFixed() {
    var out = []; var day = new Date().getDate();
    loadFixedPlans().forEach(function (p) {
      var pd = planDayOf(p); if (pd == null) return;
      if (pd <= day && !fixedPaidThisMonth(p)) out.push(p);
    });
    return out;
  }
  function expiryMuteState() { var m = readJSON(K_EXP_MUTE, null); return (m && typeof m === 'object') ? { all: !!m.all, names: Array.isArray(m.names) ? m.names : [] } : { all: false, names: [] }; }
  function expiryMutedFor(name) { var m = expiryMuteState(); if (m.all) return true; var k = normKey(name); return m.names.some(function (n) { var nk = normKey(n); return nk && (k.indexOf(nk) >= 0 || nk.indexOf(k) >= 0); }); }
  function muteExpiry(names, all) {
    var m = expiryMuteState();
    if (all) m.all = true;
    (names || []).forEach(function (n) { if (n && m.names.indexOf(n) < 0) m.names.push(String(n)); });
    writeJSON(K_EXP_MUTE, m);
    // 끄기로 한 품목은 대기 목록에서도 뺀다
    var pend = pendingExpiryRaw().filter(function (x) { return all ? false : !expiryMutedFor(x.name); });
    writeJSON(K_EXP_PENDING, pend.map(function (x) { return { name: x.name, at: x.at || Date.now() }; }));
    return m;
  }
  function unmuteExpiry() { writeJSON(K_EXP_MUTE, { all: false, names: [] }); }
  /** 영수증·사진으로 냉장고에 막 들어온 유통기한 없는 품목 — 대기 목록 + 실제 아직 비어 있는 것만 */
  function pendingExpiryRaw() { var p = readJSON(K_EXP_PENDING, []); return Array.isArray(p) ? p : []; }
  function pendingExpiry() {
    var fridge = loadFridge();
    var out = [];
    pendingExpiryRaw().forEach(function (x) {
      var nm = typeof x === 'string' ? x : (x && x.name); if (!nm) return;
      var hit = null;
      for (var i = 0; i < fridge.length; i++) { if (normKey(fridge[i].name) === normKey(nm) || normKey(fridge[i].name).indexOf(normKey(nm)) >= 0) { hit = fridge[i]; break; } }
      if (!hit) return;
      if (hit.expiry) return;                 // 이미 채워짐
      if (expiryMutedFor(hit.name)) return;  // 그만 묻기
      out.push(hit);
    });
    return out;
  }
  function setExpiryPending(names) {
    var arr = pendingExpiryRaw().slice();
    (names || []).forEach(function (n) { if (n && !arr.some(function (x) { return normKey(x.name || x) === normKey(n); })) arr.push({ name: String(n), at: Date.now() }); });
    writeJSON(K_EXP_PENDING, arr);
  }
  function clearExpiryPendingByName(names) {
    var nk = (names || []).map(normKey);
    var arr = pendingExpiryRaw().filter(function (x) { var k = normKey(x.name || x); return !nk.some(function (n) { return n && (k === n || k.indexOf(n) >= 0 || n.indexOf(k) >= 0); }); });
    writeJSON(K_EXP_PENDING, arr);
  }

  /** 📅 30일 안에 만기가 오는 챙길 일 — 보험·자동차보험·전세계약·필터·접종 */
  function dueWithin30() {
    var out = [];
    function push(kind, icon, name, iso, tab) { var dd = diffDays(iso); if (dd == null || dd > 30) return; out.push({ kind: kind, icon: icon, name: name, date: iso, dday: dd, tab: tab }); }
    loadIns().forEach(function (x) { if (/^\d{4}-\d{2}-\d{2}$/.test(String(x.endDate || ''))) push('ins', '🛡️', x.name + ' 만기', x.endDate, 'ins'); });
    try { var car = readJSON('car_info', null); if (car) { if (car.insExp) push('car', '🚗', '자동차보험 만기', car.insExp, 'car'); if (car.inspExp) push('car', '🚗', '정기검사', car.inspExp, 'car'); if (car.nextService) push('car', '🚗', '다음 정비', car.nextService, 'car'); } } catch (e) {}
    try { var lease = readJSON('home_lease', null); if (lease && lease.endDate) push('lease', '🏠', (lease.title || '우리집') + ' 계약 만기', lease.endDate, 'home'); } catch (e2) {}
    loadFiltersWithDday().forEach(function (f) { if (f.dday != null && f.dday <= 30) out.push({ kind: 'filter', icon: '🚿', name: f.name + ' 필터 교체', date: f.next, dday: f.dday, tab: 'home' }); });
    loadVaccineNext().forEach(function (v) { push('vaccine', '💉', v.name + ' 접종', v.nextDate, 'gamja'); });
    out.sort(function (a, b) { return a.dday - b.dday; });
    return out;
  }

  /** 🍳 냉장고 임박·보유 재료로 오늘 저녁 메뉴 1~2개*/ 
  function dinnerSuggest() {
    var fr = loadFridge(); if (!fr.length) return null;
    var urg = expiringSoon(3).map(function (x) { return x.obj; });
    var pool = urg.concat(fr.filter(function (x) { return urg.indexOf(x) < 0; }));
    var names = pool.map(function (x) { return String(x.name || ''); });
    function has(re) { for (var i = 0; i < names.length; i++) if (re.test(names[i])) return names[i]; return ''; }
    var recipes = [
      { need: [/두부/, /김치/], menu: '두부김치찌개', why: '두부+김치' },
      { need: [/두부/, /대파|계란/], menu: '두부조림', why: '두부+대파·계란' },
      { need: [/두부/, /고기|돼지|소/], menu: '두부 두루치기', why: '두부+고기' },
      { need: [/우유/, /계란/], menu: '우유계란찜', why: '우유+계란' },
      { need: [/우유/, /빵|식빵/], menu: '프렌치토스트', why: '우유+빵' },
      { need: [/계란/, /대파|파|양파/], menu: '계란말이·계란찜', why: '계란+대파' },
      { need: [/대파/, /고기|오징어|어묵|햄/], menu: '대파볶음', why: '대파+고기·햄' },
      { need: [/김치/, /돼지|고기|찬/], menu: '김치찌개', why: '김치' },
      { need: [/만두/], menu: '만둣국·군만두', why: '냉동만두' },
      { need: [/스팸|햄|소시지/], menu: '부대찌개', why: '햄·소시지' },
      { need: [/파스타|스파게티|토마토소스/], menu: '토마토 파스타', why: '파스타면' },
      { need: [/치즈/], menu: '치즈 계란말이', why: '치즈' },
      { need: [/닭|치킨/], menu: '닭볶음탕', why: '닭고기' },
      { need: [/소고기|불고기|목살|삼겹/], menu: '고기구이·제육볶음', why: '고기' },
      { need: [/된장/, /두부|감자|대파/], menu: '된장찌개', why: '된장' },
      { need: [/야채|채소|양배추|당근/], menu: '볶음밥·샐러드', why: '채소' }
    ];
    var menus = [], used = {};
    for (var r = 0; r < recipes.length && menus.length < 2; r++) {
      var rec = recipes[r]; var ok = true, why = [];
      for (var k = 0; k < rec.need.length; k++) { var hit = has(rec.need[k]); if (!hit) { ok = false; break; } why.push(hit); }
      if (!ok) continue;
      if (used[rec.menu]) continue; used[rec.menu] = 1;
      menus.push({ menu: rec.menu, why: why.join(' + ') });
    }
    if (!menus.length && pool.length) {
      menus.push({ menu: names[0] + ' 활용 볶음밥·찌개', why: names.slice(0, 2).join(' + ') });
    }
    if (!menus.length) return null;
    return { menus: menus, urgent: urg.slice(0, 4).map(function (x) { return x.name; }) };
  }

  /** 🏷️ v2.0.8 — 알림 제목에서 문맥 있는 짧은 값만 뽑는다 (D-3 · 3개 · 80% · 12,000원). 문맥 없는 맨 끝 숫자 추출 금지 */
  function briefTokenOf(text) {
    var t = String(text || '');
    var dd = /D\s*-\s*(\d+)/i.exec(t);
    if (dd) return 'D-' + dd[1];
    if (/D-?day/i.test(t)) return 'D-day';
    var pct = /(\d+(?:\.\d+)?)\s*%/.exec(t);
    if (pct) return pct[1] + '%';
    var cnt = /(\d+)\s*(개|건|회|일|알|포|정|모|봉|팩|병|캔)/.exec(t);
    if (cnt) return cnt[1] + cnt[2];
    var won = /(\d[\d,]*)\s*원/.exec(t);
    if (won) return won[1] + '원';
    return '';
  }
  /** 🔔 v2.0.8 — 오늘의 자동 알림 단일 소스(상단 🔔 smartAlertBadge 와 같은 목록)만 사용해 감자집사 왼쪽 칩·개수를 센다 */
  function activeSmartAlertsForBrief() {
    try {
      if (window.WooriSmartAlerts && typeof window.WooriSmartAlerts.active === 'function') return window.WooriSmartAlerts.active() || [];
    } catch (e0) {}
    try {
      if (window.HouseAppBridge && typeof window.HouseAppBridge.getAlerts === 'function') {
        var all = window.HouseAppBridge.getAlerts() || [];
        var pln = window.PocketLocalNotif;
        var acked = function (k) { try { return !!(pln && typeof pln.isAckedToday === 'function' && k && pln.isAckedToday(k)); } catch (eA) { return false; } };
        return all.filter(function (a) { return a && !acked(a.notifKey); });
      }
    } catch (e1) {}
    return null;
  }
  function brief() {
    var out = { count: 0, parts: [], line: '', text: '' };
    try {
      var alerts = activeSmartAlertsForBrief();
      if (alerts) {
        out.source = 'smartAlerts';
        out.alerts = alerts;
        out.count = alerts.length;
        out.parts = alerts.map(function (a) {
          var title = String((a && a.title) || '').trim();
          return { icon: (a && a.icon) || '🔔', text: title, tab: (a && a.tab) || '', level: (a && a.level) || 'mid', token: briefTokenOf(title) };
        });
        // 🌙 저녁 시간대 — 임박 재료 조합으로 오늘 저녁 메뉴 1~2개 미리 짚어 주기 (칩 개수에는 포함하지 않음)
        try {
          var hh = new Date().getHours();
          if (hh >= 17) { var dn = dinnerSuggest(); if (dn) out.dinner = dn; }
        } catch (eDn0) {}
        out.line = out.parts.slice(0, 3).map(function (p) { return p.icon + ' ' + p.text; }).join(' · ');
        out.text = out.line;
        return out;
      }
      // 폴백(앱 초기화 전 테스트 등): 기존 계산
      var med = medDueToday();
      var exp = expiringSoon(3);
      var pend = pendingExpiry();
      var fix = unpaidFixed();
      if (med.length) out.parts.push({ icon: '💊', text: '오늘 약 ' + med.length + '개 아직', tab: 'med' });
      if (exp.length) {
        var over = exp.filter(function (x) { return x.dday < 0; }).length;
        out.parts.push({ icon: '🥬', text: (over ? '기한 지난 재료 ' + over + '개' : '유통기한 임박 ' + exp.length + '개'), tab: 'fridge' });
      }
      if (pend.length) out.parts.push({ icon: '🧾', text: '영수증 유통기한 ' + pend.length + '개 미입력', tab: 'fridge' });
      if (fix.length) out.parts.push({ icon: '🔁', text: '미납 고정비 ' + fix.length + '개', tab: 'subs' });
      var vac = loadVaccineNext().filter(function (v) { var dd = diffDays(v.nextDate); return dd != null && dd <= 30; });
      if (vac.length) out.parts.push({ icon: '💉', text: '🐱 접종 ' + (diffDays(vac[0].nextDate) < 0 ? '지남' : 'D-' + diffDays(vac[0].nextDate)), tab: 'gamja' });
      var due30 = dueWithin30().filter(function (d) { return d.kind !== 'vaccine'; });
      out.due30 = due30;
      var insDue = due30.filter(function (d) { return d.kind === 'ins'; })[0];
      var carDue = due30.filter(function (d) { return d.kind === 'car'; })[0];
      var leaseDue = due30.filter(function (d) { return d.kind === 'lease'; })[0];
      var fltDue = due30.filter(function (d) { return d.kind === 'filter'; });
      if (insDue) out.parts.push({ icon: '🛡️', text: '보험 만기 ' + ddayTxt(insDue.dday), tab: 'ins' });
      if (carDue) out.parts.push({ icon: '🚗', text: carDue.name + ' ' + ddayTxt(carDue.dday), tab: 'car' });
      if (leaseDue) out.parts.push({ icon: '🏠', text: '전세 만기 ' + ddayTxt(leaseDue.dday), tab: 'home' });
      if (fltDue.length) out.parts.push({ icon: '🚿', text: '필터 교체 ' + fltDue.length + '개', tab: 'home' });
      out.count = med.length + exp.length + pend.length + fix.length + vac.length + due30.length;
      out.med = med; out.expiring = exp; out.pending = pend; out.unpaid = fix;
      try {
        var hh2 = new Date().getHours();
        if (hh2 >= 17) {
          var dn2 = dinnerSuggest();
          if (dn2) { out.dinner = dn2; if (out.parts.length < 3) out.parts.push({ icon: '🍳', text: '저녁 ' + dn2.menus[0].menu, tab: 'fridge' }); }
        }
      } catch (eDn1) {}
      out.line = out.parts.slice(0, 3).map(function (p) { return p.icon + ' ' + p.text; }).join(' · ');
      out.text = out.line;
    } catch (e) {}
    return out;
  }
  function badgeCount() { try { return brief().count; } catch (e) { return 0; } }

  /* ---------------- 날짜·금액 말 파서 ---------------- */
  function parseWon(text) {
    var t = String(text || '');
    // 숫자 + 만/천/백 + 원  ("3만원" → 30000)
    var m = /(\d[\d,]*(?:\.\d+)?)\s*(만|천|백|억)?\s*원/.exec(t);
    if (m) {
      var n = Number(String(m[1]).replace(/,/g, '')) || 0;
      if (m[2] === '만') n *= 10000; else if (m[2] === '천') n *= 1000; else if (m[2] === '백') n *= 100; else if (m[2] === '억') n *= 100000000;
      return Math.round(n);
    }
    // 한글 금액 "삼만원"·"만오천원"
    var km = /([영공일이삼사오육칠팔구십백천만억조]{2,})\s*원/.exec(t);
    if (km) {
      try {
        if (window.WooriVoiceInput && window.WooriVoiceInput.parseSpokenNumber) {
          var v = window.WooriVoiceInput.parseSpokenNumber(km[1], false);
          if (v && Number(v) > 0) return Math.round(Number(v));
        }
        if (window.WooriAppCommands && window.WooriAppCommands.parseWonToken) return Math.round(window.WooriAppCommands.parseWonToken(km[1] + '원') || 0);
      } catch (e) {}
    }
    return 0;
  }
  /** 금액 표기를 숫자+'원'으로 펼친다 ("3만원" → "30000원") — 0원 로컬 파서가 알아듣도록 */
  function expandAmounts(text) {
    return String(text || '').replace(/(\d[\d,]*(?:\.\d+)?)\s*(만|천|백|억)\s*원/g, function (mm, num, unit) {
      var n = Number(String(num).replace(/,/g, '')) || 0;
      if (unit === '만') n *= 10000; else if (unit === '천') n *= 1000; else if (unit === '백') n *= 100; else if (unit === '억') n *= 100000000;
      return Math.round(n) + '원';
    });
  }
  /* ---------------- 🗓️ 요일 · 주말 · 단독 일자 (2026-12-27) ---------------- */
  var WEEKDAY_IDX = { '일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6 };
  function mondayOfWeek(now) {
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
    var dow = (d.getDay() + 6) % 7;   // 월=0 … 일=6
    d.setDate(d.getDate() - dow);
    return d;
  }
  var WEEKDAY_RE = /(?:(지난|이번|다음)\s*주(?:간)?\s*|(지난|이번|다음)\s*)?(월|화|수|목|금|토|일)\s*(?:요일|욜)/;
  /** "지난 토요일" · "이번 주 수요일" · "금요일" → YYYY-MM-DD (요일 표현 없으면 '') */
  function weekdayIso(text) {
    var t = String(text || '');
    var m = WEEKDAY_RE.exec(t);
    if (!m) return '';
    var qual = String(m[1] || m[2] || '');
    var idx = WEEKDAY_IDX[m[3]];
    var now = new Date();
    if (m[1]) {   // "지난주 / 이번 주 / 다음 주 X요일" — 월요일 시작 주 기준
      var d = new Date(mondayOfWeek(now).getTime());
      d.setDate(d.getDate() + ((idx + 6) % 7));
      if (m[1] === '지난') d.setDate(d.getDate() - 7);
      else if (m[1] === '다음') d.setDate(d.getDate() + 7);
      return isoOf(d);
    }
    if (qual === '지난') { var back = ((now.getDay() - idx + 7) % 7) || 7; return addIso(todayIso(), -back); }
    if (qual === '다음') { var fwd = ((idx - now.getDay() + 7) % 7) || 7; return addIso(todayIso(), fwd); }
    if (qual === '이번') { var d2 = new Date(mondayOfWeek(now).getTime()); d2.setDate(d2.getDate() + ((idx + 6) % 7)); return isoOf(d2); }
    var back2 = (now.getDay() - idx + 7) % 7;   // 오늘 포함 가장 최근 그 요일
    return addIso(todayIso(), -back2);
  }
  /** "지난 주말" / "이번 주말" / "주말" → { from: 토, to: 일, label } */
  function weekendRange(text) {
    var t = String(text || '');
    if (!/주말/.test(t)) return null;
    var mon = mondayOfWeek(new Date());
    var sat = new Date(mon.getTime()); sat.setDate(sat.getDate() + 5);
    var sun = new Date(mon.getTime()); sun.setDate(sun.getDate() + 6);
    var past = /지난\s*주말|저번\s*주말|전\s*주말|지난주\s*주말/.test(t);
    if (past) { sat.setDate(sat.getDate() - 7); sun.setDate(sun.getDate() - 7); }
    return { from: isoOf(sat), to: isoOf(sun), label: past ? '지난 주말' : '이번 주말' };
  }
  var BARE_DAY_STOP_AFTER = /^\s*(?:치|동안|간|만에|만|째|짜리|분|전|후|뒤|안|이내|쯤|정도|씩|이상|이하|넘|당|마다|부터|까지)/;
  /** 월 없이 "20일"만 말한 단독 일자 → 이번 달 그 날 YYYY-MM-DD ("30일치·15일 동안·며칠·일일" 오인식 제외) */
  function bareDayIso(text) {
    var t = String(text || '');
    var now = new Date(); var y = now.getFullYear(), mo = now.getMonth() + 1;
    var re = /(\d{1,2})\s*일/g, m;
    while ((m = re.exec(t))) {
      var day = Number(m[1]);
      if (day < 1 || day > 31) continue;
      var before = t.slice(0, m.index).replace(/\s+$/, '');
      if (/월$/.test(before)) continue;                                  // "12월 20일"
      if (/\d{4}\s*[-년./]\s*\d{1,2}\s*[-월./]$/.test(before)) continue; // "2026-12-20일"
      if (/\d{1,2}\s*[\/.]$/.test(before)) continue;                     // "12/20일"
      var after = t.slice(re.lastIndex);
      if (BARE_DAY_STOP_AFTER.test(after)) continue;                     // "30일치" · "15일 동안"
      var dt = new Date(y, mo - 1, day, 12, 0, 0);
      if (dt.getMonth() !== mo - 1) continue;
      return y + '-' + p2(mo) + '-' + p2(day);
    }
    return '';
  }
  /** 날짜 말 → YYYY-MM-DD (rollover: 지난 달-일이면 내년) */
  function parseDateText(text, opts) {
    var t = String(text || ''); var now = new Date();
    if (/오늘/.test(t)) return todayIso();
    if (/내일/.test(t)) return addIso(todayIso(), 1);
    if (/모레/.test(t)) return addIso(todayIso(), 2);
    if (/그저께|그제|엊그제/.test(t)) return addIso(todayIso(), -2);
    if (/어제/.test(t)) return addIso(todayIso(), -1);
    // 🗓️ 주중·요일 표현 ("지난 토요일", "이번 주 수요일", "금요일")
    var wkD = weekdayIso(t); if (wkD) return wkD;
    var m = /(\d{4})\s*[-년./]\s*(\d{1,2})\s*[-월./]\s*(\d{1,2})/.exec(t);
    if (m) return m[1] + '-' + p2(m[2]) + '-' + p2(m[3]);
    m = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(t);
    if (m) {
      var mo = Number(m[1]), d = Number(m[2]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        var curY = now.getFullYear();
        var cand = new Date(curY, mo - 1, d, 12, 0, 0);
        var base = new Date(); base.setHours(0, 0, 0, 0);
        if ((opts && opts.rollover) && cand < base) cand = new Date(curY + 1, mo - 1, d, 12, 0, 0);
        return isoOf(cand);
      }
    }
    m = /(\d{1,2})\s*[\/.\-]\s*(\d{1,2})/.exec(t);
    if (m) {
      var mo2 = Number(m[1]), d2 = Number(m[2]);
      if (mo2 >= 1 && mo2 <= 12 && d2 >= 1 && d2 <= 31) {
        var y2 = now.getFullYear(); var c2 = new Date(y2, mo2 - 1, d2, 12, 0, 0);
        if (c2 < new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0)) c2 = new Date(y2 + 1, mo2 - 1, d2, 12, 0, 0);
        return isoOf(c2);
      }
    }
    if (opts && opts.allowBareDay) { var bdD = bareDayIso(t); if (bdD) return bdD; }
    return '';
  }

  /* ---------------- 기간 파서 ---------------- */
  function ymOf(y, m) { return y + '-' + p2(m); }
  function parsePeriod(text) {
    var t = String(text || ''); var now = new Date(); var y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
    function mk(label, from, to) { return { label: label, from: from, to: to, ym: from.slice(0, 7) }; }
    function mdLabel(iso) { var dt = dateOf(iso); return dt ? ((dt.getMonth() + 1) + '월 ' + dt.getDate() + '일') : iso; }
    if (/그제|그저께/.test(t)) { var x2 = addIso(todayIso(), -2); return mk('그제', x2, x2); }
    if (/어제/.test(t)) { var x1 = addIso(todayIso(), -1); return mk('어제', x1, x1); }
    if (/오늘|금일/.test(t)) return mk('오늘', todayIso(), todayIso());
    // 📅 주말 범위 — "지난 주말" / "이번 주말" / "주말"
    var wknd = weekendRange(t);
    if (wknd) {
      return { label: wknd.label + ' (' + mdLabel(wknd.from).replace('월 ', '/').replace('일', '') + '~' + mdLabel(wknd.to).replace('월 ', '/').replace('일', '') + ')',
        from: wknd.from, to: wknd.to, ym: wknd.from.slice(0, 7), range: true };
    }
    // 📅 요일 표현 — "지난 토요일" / "이번 주 수요일" / "금요일에"
    var wkIso = weekdayIso(t);
    if (wkIso) return { label: mdLabel(wkIso), from: wkIso, to: wkIso, ym: wkIso.slice(0, 7), single: true };
    // 📅 날짜 범위 — "15일부터 20일까지" / "이번 달 1일~10일" / "12월 15일~20일" / "지난달 5일~10일"
    var rm = /(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일\s*(?:부터|에서|~|〜|–|—|-)\s*(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일?/.exec(t);
    if (rm) {
      var rmA = Number(rm[2]), rmB = Number(rm[4]);
      var rmM, rmY = y;
      if (rm[1] || rm[3]) { rmM = Number(rm[1] || rm[3]); if (rmM > m) rmY = y - 1; }
      else if (/지난\s*달|지난달|저번\s*달|저번달|전\s*달|전달|지난\s*월/.test(t)) { rmY = m === 1 ? y - 1 : y; rmM = m === 1 ? 12 : m - 1; }
      else rmM = m;
      if (rmM >= 1 && rmM <= 12 && rmA >= 1 && rmB >= 1 && rmA <= rmB && rmB <= 31) {
        var rmFrom = ymOf(rmY, rmM) + '-' + p2(rmA), rmTo = ymOf(rmY, rmM) + '-' + p2(rmB);
        return { label: rmM + '월 ' + rmA + '일~' + rmB + '일', from: rmFrom, to: rmTo, ym: ymOf(rmY, rmM), range: true };
      }
    }
    if (/이번\s*주|이번주|금주/.test(t)) { var dow = (now.getDay() + 6) % 7; var mon = addIso(todayIso(), -dow); return mk('이번 주', mon, todayIso()); }
    if (/지난\s*주|지난주|저번\s*주|저번주|전\s*주/.test(t)) { var dow2 = (now.getDay() + 6) % 7; var mon2 = addIso(todayIso(), -dow2 - 7); return mk('지난주', mon2, addIso(mon2, 6)); }
    if (/이번\s*달|이번달|이달|금월|당월/.test(t)) { return mk('이번 달', ymOf(y, m) + '-01', todayIso()); }
    if (/지난\s*달|지난달|저번\s*달|저번달|전\s*달|전달|지난\s*월/.test(t)) { var py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; var lastD = new Date(py, pm, 0).getDate(); return mk('지난달', ymOf(py, pm) + '-01', ymOf(py, pm) + '-' + p2(lastD)); }
    if (/이번\s*분기|이번분기/.test(t)) { var qm = Math.floor((m - 1) / 3) * 3 + 1; return mk('이번 분기', ymOf(y, qm) + '-01', todayIso()); }
    if (/올해|올\s*해|금년|1년|일년/.test(t)) { return mk('올해', y + '-01-01', todayIso()); }
    if (/이번\s*년|올\s*한\s*해/.test(t)) return mk('올해', y + '-01-01', todayIso());
    var mm = /(\d{1,2})\s*월(?:\s*(\d{1,2})\s*일)?/.exec(t);
    if (mm) {
      var mo = Number(mm[1]); if (mo >= 1 && mo <= 12) {
        var yy = y; if (mo > m) yy = y - 1;
        // 📅 “12월 23일” 처럼 일(日)까지 있으면 그 하루만 (월 전체가 아니라 YYYY-MM-DD ~ YYYY-MM-DD)
        if (mm[2]) {
          var dd1 = Number(mm[2]);
          var ld1 = new Date(yy, mo, 0).getDate();
          if (dd1 >= 1 && dd1 <= ld1) {
            var iso1 = ymOf(yy, mo) + '-' + p2(dd1);
            return { label: mo + '월 ' + dd1 + '일', from: iso1, to: iso1, ym: ymOf(yy, mo), single: true };
          }
        }
        var ld = new Date(yy, mo, 0).getDate();
        return mk(mo + '월', ymOf(yy, mo) + '-01', ymOf(yy, mo) + '-' + p2(ld));
      }
    }
    // 📅 월 없이 "20일" 단독 → 명령 시점의 이번 달 그 날
    var bdIso = bareDayIso(t);
    if (bdIso) return { label: mdLabel(bdIso), from: bdIso, to: bdIso, ym: bdIso.slice(0, 7), single: true };
    return null;
  }

  /* ---------------- 카테고리 사전 ---------------- */
  var CAT_SYN = [
    ['식비', ['식비']], ['카페·간식', ['카페', '커피', '간식', '디저트카페']], ['배달·외식', ['배달', '외식', '외식비']],
    ['편의점', ['편의점', '편의점비']], ['술·유흥', ['술값', '술', '유흥', '술자리']], ['베이커리·디저트', ['베이커리', '빵', '케이크', '제과']],
    ['식재료·반찬', ['식재료', '반찬', '장보기']], ['주거·월세', ['월세', '집세', '주거', '주거비']], ['공과금·관리비', ['관리비', '공과금', '전기세', '전기요금', '가스비', '수도세', '수도요금', '난방비']],
    ['통신비', ['통신비', '핸드폰', '휴대폰', '인터넷비']], ['구독·OTT', ['구독', '구독료', 'OTT', '넷플릭스']], ['생필품·마트', ['생필품', '마트', '생활용품']],
    ['세탁·수선', ['세탁', '수선']], ['가구·인테리어', ['가구', '인테리어']], ['가전·디지털', ['가전', '디지털', '전자기기']], ['식물·원예', ['식물', '원예', '화분']],
    ['집수리·청소', ['집수리', '청소', '수리비']], ['택배·우편', ['택배', '우편', '택배비']], ['육아·가족', ['육아', '아이', '가족']], ['사진·인쇄', ['사진관', '인쇄', '사진인화']],
    ['주유·충전', ['주유', '기름값', '주유비', '충전']], ['세차·정비', ['세차', '정비', '차량정비', '엔진오일']], ['주차', ['주차', '주차비']], ['통행료', ['통행료', '하이패스']],
    ['대중교통·택시', ['대중교통', '버스', '지하철', '택시', '교통비']], ['항공·철도', ['항공', '기차', 'KTX', '철도']], ['쇼핑', ['쇼핑', '인터넷쇼핑']],
    ['의류·잡화', ['의류', '옷', '신발', '잡화']], ['화장품·뷰티', ['화장품', '뷰티', '코스메틱']], ['미용·관리', ['미용', '이발', '머리', '미용실', '네일']],
    ['보험', ['보험료', '보험']], ['병원·진료', ['병원', '진료', '병원비', '진료비']], ['약국', ['약국', '약값']], ['치과', ['치과']],
    ['영양제·건강식품', ['영양제', '건강식품', '비타민']], ['안경·렌즈', ['안경', '렌즈', '콘택트']], ['운동·헬스', ['헬스', '운동', '헬스장', '요가', '필라테스']],
    ['여가·문화', ['여가', '문화생활', '문화비']], ['영화·공연', ['영화', '공연', '영화관', '콘서트']], ['취미·레저', ['취미', '레저']], ['캠핑·아웃도어', ['캠핑', '아웃도어']],
    ['게임·앱결제', ['게임', '앱결제']], ['여행·숙박', ['여행', '숙박', '호텔', '펜션']], ['도서·문구', ['도서', '책', '문구', '책값']], ['교육·자기계발', ['교육', '학원', '강의', '수강료']],
    ['시험·자격증', ['시험', '자격증', '응시료', '교재']], ['반려동물', ['반려동물', '사료', '간식비']], ['펫병원·미용', ['동물병원', '펫병원', '펫미용']],
    ['경조사·선물', ['경조사', '선물', '선물비']], ['축의·조의금', ['축의금', '조의금', '부의금', '축의', '조의']], ['모임·회비', ['모임', '회비', '모임비']], ['기부·후원', ['기부', '후원']],
    ['세금·금융', ['세금', '금융', '수수료']], ['대출이자·수수료', ['대출이자', '이자', '대출']], ['관공서·과태료', ['과태료', '관공서', '범칙금']], ['법률·세무', ['법률', '세무', '변호사']],
    ['업무·부업', ['업무', '부업']], ['용돈', ['용돈']]
  ];
  function findCategoryInText(text) {
    var t = String(text || '');
    var cats = []; try { var arr = loadTx(); arr.forEach(function (x) { if (x.category && cats.indexOf(x.category) < 0) cats.push(x.category); }); } catch (e) {}
    // 1) 실제 기록에 있는 카테고리 이름 그대로
    for (var i = 0; i < cats.length; i++) { if (cats[i].length >= 2 && t.indexOf(cats[i]) >= 0) return cats[i]; }
    // 2) 동의어 사전 — 긴 낱말 우선
    var best = null;
    for (var j = 0; j < CAT_SYN.length; j++) {
      for (var k = 0; k < CAT_SYN[j][1].length; k++) {
        var w = CAT_SYN[j][1][k];
        if (t.indexOf(w) >= 0 && (!best || w.length > best.len)) best = { cat: CAT_SYN[j][0], len: w.length };
      }
    }
    return best ? best.cat : '';
  }
  /* ---------------- 🧠 내 기기 별칭(alias) 학습 — ai_rule_*(field: alias) ---------------- */
  var ALIAS_FIELD = 'alias';
  function aliasRuleList() {
    var out = [];
    try {
      var L = window.WooriAILearningRules;
      var arr = (L && typeof L.all === 'function') ? L.all() : [];
      arr.forEach(function (r) { if (r && String(r.field || '') === ALIAS_FIELD && r.keyword && r.result) out.push(r); });
    } catch (e) {}
    return out;
  }
  function saveAlias(keyword, result) {
    var kw = String(keyword || '').trim(), rs = String(result || '').trim();
    if (!kw || !rs) return null;
    try {
      if (window.WooriAILearningRules && typeof WooriAILearningRules.applyCommands === 'function') {
        return WooriAILearningRules.applyCommands([{ action: 'upsert', field: ALIAS_FIELD, keyword: kw, result: rs }], { categories: [], methods: [] });
      }
    } catch (e) {}
    return null;
  }
  function methodOfName(name) {
    var n = String(name || '').trim();
    if (!n) return '';
    if (n === '신용카드' || n === '체크카드' || n === '현금' || n === '계좌이체' || n === '지역화폐' || n.indexOf('간편결제') >= 0) return n;
    if (/체크/.test(n)) return '체크카드';
    if (/여수\s*페이|섬섬|지역화폐|지역사랑|온누리/.test(n)) return '지역화폐';
    if (/페이|월렛/.test(n)) return '간편결제(페이)';
    if (/현금/.test(n)) return '현금';
    if (/이체/.test(n)) return '계좌이체';
    if (/카드/.test(n)) return '신용카드';
    return '';
  }
  function cardListSafe() { try { return loadCards() || []; } catch (e) { return []; } }
  /** 문장 속 학습된 별칭 → 결과 (kind: 'who' | 'method' | '' any) */
  function aliasHitInText(text, kind) {
    var tn = normKey(text || '');
    if (!tn) return null;
    var rules = aliasRuleList(); var best = null;
    var pn = peopleNames(), cards = cardListSafe();
    for (var i = 0; i < rules.length; i++) {
      var k = normKey(rules[i].keyword || ''); if (k.length < 1) continue;
      if (tn.indexOf(k) < 0) continue;
      var rs = String(rules[i].result || '');
      if (kind === 'who' && pn.indexOf(rs) < 0) continue;
      if (kind === 'method' && !methodOfName(rs) && !cards.some(function (c) { return String(c.name || '') === rs; })) continue;
      if (!best || k.length > best.len) best = { keyword: String(rules[i].keyword || ''), result: rs, len: k.length };
    }
    return best;
  }
  function methodInText(text) {
    var t = String(text || '');
    var alM = aliasHitInText(t, 'method');
    if (alM) { var am = methodOfName(alM.result); if (am) return am; }
    if (/체크\s*카드/.test(t)) return '체크카드';
    if (/신용\s*카드/.test(t)) return '신용카드';
    if (/현금/.test(t)) return '현금';
    if (/계좌\s*이체|이체/.test(t)) return '계좌이체';
    if (/여수\s*페이|지역\s*화폐|지역사랑\s*상품권/.test(t)) return '지역화폐';
    if (/간편\s*결제|카카오\s*페이|네이버\s*페이|삼성\s*페이|토스\s*페이|페이코|페이/.test(t)) return '간편결제(페이)';
    if (/[가-힣A-Za-z]{1,8}카드/.test(t)) return '신용카드';   // 롯데카드·신한카드 등
    return '';
  }
  function whoInText(text) {
    var t = String(text || ''); var pn = peopleNames(); var hit = '';
    var alWho = aliasHitInText(t, 'who'); if (alWho) return alWho.result;
    pn.forEach(function (n) { if (n && t.indexOf(n) >= 0) hit = n; });
    if (hit) return hit;
    if (/남편|신랑|내가|내\s|^내\s| 나\s/.test(t) && pn[0]) return pn[0];
    if (/아내|와이프|마누라|부인/.test(t) && (pn[1] || pn[0])) return pn[1] || pn[0];
    return '';
  }

  /* ---------------- 마지막 항목 · 최근 대화 기억 ---------------- */
  function getLastCtx() { return readJSON(K_LAST_CTX, null); }
  function setLastCtx(ctx) { var o = ctx || {}; o.at = Date.now(); writeJSON(K_LAST_CTX, o); return o; }
  function pushChat(role, text) {
    var arr = readJSON(K_CHAT, []); if (!Array.isArray(arr)) arr = [];
    arr.push({ role: role, text: String(text || '').slice(0, 160), at: Date.now() });
    if (arr.length > 8) arr = arr.slice(arr.length - 8);
    writeJSON(K_CHAT, arr);
  }
  function recentChat() { var a = readJSON(K_CHAT, []); return Array.isArray(a) ? a : []; }

  /* ---------------- 되돌리기 스냅샷 ---------------- */
  var UNDO_PREFIXES = ['tx_', 'custom_', 'item_', 'pantry_item_', 'med_item_', 'med_log_', 'gvac_', 'glog_', 'gweight_', 'fplan_', 'ins_', 'home_filter_', 'home_lease', 'pay_wallet_', 'sub_', 'event_', 'parent_', 'evgift_', 'car_info', 'card_targets_v1', 'ai_rule_', 'gamja_expiry_pending_v1'];
  function snapshotKeys() {
    var out = {};
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i); if (!k) continue;
        var keep = false;
        for (var j = 0; j < UNDO_PREFIXES.length; j++) if (k.indexOf(UNDO_PREFIXES[j]) === 0) { keep = true; break; }
        if (keep) out[k] = LS.getItem(k);
      }
    } catch (e) {}
    return out;
  }
  function diffSnapshot(before, after) {
    var ops = [];
    var k;
    for (k in after) { if (!(k in before) || before[k] !== after[k]) ops.push({ key: k, prev: (k in before) ? before[k] : null }); }
    for (k in before) { if (!(k in after)) ops.push({ key: k, prev: before[k] }); }
    // gamja 자체 키는 되돌리기 기록에 남기지 않는다
    ops = ops.filter(function (o) { return o.key !== K_UNDO && o.key !== K_CHAT && o.key !== K_LAST_CTX; });
    return ops;
  }
  function saveUndo(ops, label, opts) {
    if (!ops || !ops.length) return null;
    var rec = { at: Date.now(), label: String(label || ''), byGamja: !(opts && opts.byGamja === false), kind: (opts && opts.kind) || '', ops: ops.slice(0, 200) };
    writeJSON(K_UNDO, rec);
    return rec;
  }
  function getUndo() { var u = readJSON(K_UNDO, null); if (!u || !Array.isArray(u.ops)) return null; if (Date.now() - (u.at || 0) > 30 * 60 * 1000) return null; return u; }
  /** 저장 전 스냅샷과 지금을 비교해 되돌리기 기록을 남긴다 (빠른 기록·AI 저장 공용) */
  function finishUndo(beforeSnap, label, opts) {
    if (!beforeSnap) return null;
    var after = snapshotKeys();
    var ops = diffSnapshot(beforeSnap, after);
    if (!ops.length) return null;
    // 저장 직후의 새 기록이 하나뿐이고 tx 한 건이면 기존 앱 명령(undo_last)에 양보하도록 byGamja=false 유지
    return saveUndo(ops, label, opts || { byGamja: false, kind: 'save' });
  }
  function clearUndo() { try { LS.removeItem(K_UNDO); } catch (e) {} }
  /** 스냅샷으로 감싸 실행 → 바뀐 키를 되돌리기 기록으로 저장 */
  function runWithUndo(label, opts, fn) {
    var before = snapshotKeys();
    var res = fn();
    var after = snapshotKeys();
    var ops = diffSnapshot(before, after);
    if (ops.length) saveUndo(ops, label, opts);
    return { res: res, undoOps: ops };
  }
  function undoLast() {
    var u = getUndo(); if (!u) return { ok: false, message: '↩️ 되돌릴 최근 작업이 없어요.' };
    var restored = 0, removed = 0, learned = 0;
    u.ops.forEach(function (o) {
      // ↩️ 되돌리기 = 원래 값이 맞다 → 내 집 규칙에 즉시 학습 + 공동 사전 추천이 달랐다면 오답 차감
      if (o.key.indexOf('tx_') === 0) {
        try {
          var prevO = o.prev ? JSON.parse(o.prev) : null;
          var curRaw = LS.getItem(o.key); var curO = curRaw ? JSON.parse(curRaw) : null;
          if (prevO && prevO.title && prevO.category && (!curO || curO.category !== prevO.category)) {
            if (window.WooriAILearningRules && WooriAILearningRules.applyCommands) {
              var lr = WooriAILearningRules.applyCommands([{ action: 'upsert', field: 'category', keyword: String(prevO.title), result: String(prevO.category) }], { categories: [], methods: [] });
              if (lr && lr.length) learned++;
            }
            if (window.WooriCommunityDict && typeof window.WooriCommunityDict.lookup === 'function' && typeof window.WooriCommunityDict.downvote === 'function') {
              var cdP = WooriCommunityDict.lookup(prevO.title);
              if (cdP && cdP !== prevO.category) WooriCommunityDict.downvote(prevO.title, cdP);
            }
          }
        } catch (eLr) {}
      }
      try {
        if (o.prev == null) { LS.removeItem(o.key); removed++; }
        else { LS.setItem(o.key, o.prev); restored++; }
      } catch (e) {}
    });
    clearUndo();
    try { if (window.WooriAppHooks && window.WooriAppHooks.reloadAll) window.WooriAppHooks.reloadAll(); } catch (e1) {}
    return { ok: true, message: '↩️ ' + (u.label || '직전 작업') + '을(를) 되돌렸어요' + (learned ? ' · 원래 값으로 학습 규칙도 되돌렸어요' : ''), restored: restored, removed: removed, learned: learned };
  }

  /* ============================================================
   * 1) 길잡이 — "어디서 봐?" → 탭 이동 + 강조
   * ============================================================ */
  var GUIDES = [
    { re: /카드\s*(?:월\s*)?실적|실적\s*(?:목표|관리)/, tab: 'ledger', sel: '#cardTargetCard', name: '💳 카드 월 실적', msg: '💳 카드 월 실적은 가계부 탭 아래쪽 ‘카드 월 실적’ 카드에서 봐요. 지금 바로 그 카드로 이동했어요!' },
    { re: /연말\s*정산\s*(?:서류|영수증|원천징수|자료)|원천\s*징수|영수증\s*올(?:려|리)|급여\s*명세서/, tab: 'tax', sel: '#taxDocCard', name: '🧾 연말정산 서류', msg: '🧾 연말정산 서류(원천징수영수증·급여명세서)는 연말정산 탭의 ‘연말정산 서류 올리기’ 카드에서 올려요. 바로 이동했어요!' },
    { re: /연말\s*정산/, tab: 'tax', sel: '', name: '🧾 연말정산', msg: '🧾 연말정산은 위쪽 탭의 🧾 연말정산 탭에서 봐요. 바로 이동했어요!' },
    { re: /냉장고\s*(?:사진|찍|카메라)|냉장.*사진/, tab: 'fridge', sel: '#fridgeUnifiedCameraBtn', name: '🧊 냉장고 사진', msg: '🧊 냉장고 사진은 냉장·식재료 탭 위쪽 📷 사진 버튼에서 찍어요. 바로 이동했어요!' },
    { re: /유통\s*기한|소비\s*기한|상하는\s*(?:거|것|재료)|임박한\s*재료/, tab: 'fridge', sel: '#fridgeList', name: '🥬 유통기한', msg: '🥬 유통기한은 냉장·식재료 탭에서 품목마다 D-day로 보여 줘요. 바로 이동했어요!' },
    { re: /약\s*(?:추가|등록)|영양제\s*(?:추가|등록)|복용\s*(?:추가|등록)/, tab: 'med', sel: '#medList', name: '💊 약·영양제', msg: '💊 약·영양제는 💊 약·영양제 탭의 ‘+ 약·영양제 추가’에서 등록해요. 바로 이동했어요!' },
    { re: /고정\s*비|구독/, tab: 'subs', sel: '', name: '🔁 구독·고정비', msg: '🔁 구독·고정비는 🔁 탭에서 봐요. 바로 이동했어요!' },
    { re: /필터\s*교체|정수기|공기청정기\s*필터|샤워기\s*필터|필터/, tab: 'home', sel: '#homeFilterList', name: '🚿 필터 교체', msg: '🚿 필터 교체 주기는 🏠 우리집·계약 탭의 ‘필터 교체 주기’ 카드에서 봐요. 바로 이동했어요!' },
    { re: /자산|주식|예금|적금|연금|코인|isa/i, tab: 'asset', sel: '', name: '💼 자산·주식', msg: '💼 자산·주식·예금은 💼 자산·주식 탭에서 봐요. 바로 이동했어요!' },
    { re: /보험/, tab: 'ins', sel: '', name: '🛡️ 보험', msg: '🛡️ 보험은 🛡️ 보험 탭에서 봐요. 바로 이동했어요!' },
    { re: /경조사|생신|축의금|조의금|모임/, tab: 'events', sel: '', name: '🎁 경조사·모임', msg: '🎁 경조사·생신은 🎁 경조사·모임 탭에서 봐요. 바로 이동했어요!' },
    { re: /차량|자동차|정비|주유|검사|엔진오일/, tab: 'car', sel: '', name: '🚗 차량 관리', msg: '🚗 차량·정비·보험 만기는 🚗 차량 관리 탭에서 봐요. 바로 이동했어요!' },
    { re: /접종|예방\s*접종|백신|반려동물|감자\s*(?:기록|건강|몸무게)/, tab: 'gamja', sel: '#petVaccineCard', name: '💉 접종 수첩', msg: '💉 반려동물 접종 수첩은 🐾 애완동물 탭의 ‘예방접종 수첩’ 카드에서 봐요. 바로 이동했어요!' },
    { re: /팬트리|창고|비상\s*식량/, tab: 'pantry', sel: '', name: '📦 팬트리·창고', msg: '📦 팬트리·창고는 📦 팬트리·창고 탭에서 봐요. 바로 이동했어요!' }
  ];
  function guideQuery(text) {
    var t = String(text || '');
    if (!/(어디|어딨|어디에|어디서|어느\s*탭|어떻게|뭐\s*눌러|어떤\s*버튼|보려면|보려고\s*하면|가려면|찾아가|어디로)/.test(t)) {
      // "카드 실적 보여 줘" 같은 직접 이동도 길잡이로
      if (!/(보여\s*줘|열어\s*줘|열어줘|가\s*줘|가줘|데려|이동)/.test(t)) return null;
    }
    // 🔧 학습 규칙·백업·설정 등 앱 기능 길잡이
    if (/학습\s*규칙|규칙\s*(?:관리|보기|목록)/.test(t)) return { kind: 'guide', special: 'rules', tab: '', sel: '', name: '🧠 학습 규칙', msg: '🧠 학습 규칙은 AI 입력 창 아래 ‘학습된 우리집 규칙 보기/관리’에서 봐요. 바로 열었어요!' };
    if (/백업|복원|CSV|엑셀|내보내/.test(t)) return { kind: 'guide', special: 'settings', tab: '', sel: '', name: '⚙️ 설정', msg: '⚙️ 백업·CSV 내보내기는 ⚙️ 설정 창에서 해요. 바로 열었어요!' };
    if (/위젯|퀵\s*바|퀵바|알림\s*바/.test(t)) return { kind: 'guide', special: 'settings', tab: '', sel: '', name: '📌 위젯·퀵 바', msg: '📌 상단 알림 퀵 바·홈 화면 위젯 설정은 ⚙️ 설정 창에서 해요. 바로 열었어요!' };
    if (/앱\s*잠금|비밀번호\s*잠금|지문/.test(t)) return { kind: 'guide', special: 'settings', tab: '', sel: '', name: '🔒 앱 잠금', msg: '🔒 앱 잠금(PIN·지문)은 ⚙️ 설정 창에서 켜요. 바로 열었어요!' };
    for (var i = 0; i < GUIDES.length; i++) {
      if (GUIDES[i].re.test(t)) {
        var g = GUIDES[i];
        return { kind: 'guide', tab: g.tab, sel: g.sel, name: g.name, msg: g.msg };
      }
    }
    return null;
  }

  /* ============================================================
   * 2) 가계부 조회
   * ============================================================ */
  function txInPeriod(tx, per) {
    var d = String(tx.date || '');
    if (!per) return true;
    return d >= per.from && d <= per.to;
  }
  var K_LAST_QCTX = 'gamja_last_query_ctx_v1';
  function getQueryCtx() { var c = readJSON(K_LAST_QCTX, null); return (c && c.period && typeof c.period.from === 'string') ? c : null; }
  function saveQueryCtx(c) { try { c.at = Date.now(); writeJSON(K_LAST_QCTX, c); } catch (e) {} }

  /* ---------------- 🚫 제외 조건 ("빼고 / 말고 / 제외") ---------------- */
  function parseExclusions(rawText) {
    var t = String(rawText || '');
    var out = { fixed: false, cats: [], methods: [], who: [], kws: [], labels: [], any: false };
    if (!/(빼고|말고|말구|제외|빼면|이외|외에)/.test(t)) return { ex: out, rest: t };
    var re2 = /([가-힣A-Za-z0-9·]{1,12}(?:\s+[가-힣A-Za-z0-9·]{1,12}){0,3})\s*(?:빼고|말고|말구|제외하고|제외|빼면|이외에는|이외|외에는|외에)/g;
    var m, rs = [];
    while ((m = re2.exec(t))) {
      var full = m[0];
      var phrase = full.replace(/\s*(?:빼고|말고|말구|제외하고|제외|빼면|이외에는|이외|외에는|외에)$/, '').trim();
      // 앞쪽에 붙은 기간 표현("이번 달", "지난달", "어제"…)은 제외 대상에서 뺀다
      phrase = phrase.replace(/^(?:(?:이번|지난|저번|전|다음|올|이달|금월|당월|지난달|이번달)\s*(?:달|주|해|년|월)?|오늘|어제|그제|그저께|올해|금년)\s+/g, '').trim();
      if (!phrase) continue;
      rs.push([m.index, m.index + full.length]);
      out.any = true;
      var label = phrase;
      var matched = false;
      var fixedHit = /고정\s*비|고정\s*지출|구독|정기\s*결제/.test(phrase);
      if (fixedHit) { out.fixed = true; matched = true; if (out.labels.indexOf('고정비') < 0) out.labels.push('고정비'); }
      // ‘고정비’ 안의 ‘정비’(세차·정비) 같은 오인식 방지 — 고정비 단어를 걷어낸 뒤 카테고리 검사
      var phraseForCat = fixedHit ? phrase.replace(/고정\s*비|고정\s*지출|구독|정기\s*결제/g, ' ').trim() : phrase;
      if (phraseForCat) {
        var catX = findCategoryInText(phraseForCat);
        if (catX) { if (out.cats.indexOf(catX) < 0) out.cats.push(catX); if (out.labels.indexOf(catX) < 0) out.labels.push(catX); matched = true; }
        var methX = methodInText(phraseForCat);
        if (methX) { if (out.methods.indexOf(methX) < 0) out.methods.push(methX); if (out.labels.indexOf(label) < 0) out.labels.push(label); matched = true; }
        var whoX = whoInText(phraseForCat);
        if (whoX) { if (out.who.indexOf(whoX) < 0) out.who.push(whoX); if (out.labels.indexOf(whoX) < 0) out.labels.push(whoX); matched = true; }
      }
      if (!matched) {
        var kwX = label.replace(/(?:은|는|이|가|을|를|도|하고|랑|이랑|와|과|에서|에|로|으로)$/, '').trim();
        if (kwX) { if (out.kws.indexOf(kwX) < 0) out.kws.push(kwX); if (out.labels.indexOf(kwX) < 0) out.labels.push(kwX); }
      }
    }
    if (!rs.length) { out.any = /(빼고|말고|말구|제외|빼면|이외|외에)/.test(t); return { ex: out, rest: t }; }
    var rest = ''; var last = 0;
    rs.forEach(function (r) { rest += t.slice(last, r[0]) + ' '; last = r[1]; });
    rest += t.slice(last);
    return { ex: out, rest: rest.replace(/\s+/g, ' ').trim() };
  }

  /** 카드사·카드 약칭 감지 — 정확한 카드명이면 known, 약칭·발급사만 말했으면 partial(되묻기) */
  function cardCandidatesFor(token) {
    var tk = normKey(token);
    if (!tk) return [];
    return cardListSafe().filter(function (c) {
      var n = normKey(c.name || ''), k = normKey(c.keyword || '');
      return (n && n.indexOf(tk) >= 0) || (k && (k.indexOf(tk) >= 0 || tk.indexOf(k) >= 0));
    });
  }
  function cardMentionIn(t) {
    var text = String(t || ''); var tn = normKey(text);
    var cards = cardListSafe(); if (!cards.length) return null;
    for (var i = 0; i < cards.length; i++) {
      var nm = String(cards[i].name || '');
      if (normKey(nm).length >= 2 && tn.indexOf(normKey(nm)) >= 0) return { kind: 'known', token: nm, card: cards[i] };
    }
    var al = aliasHitInText(text, 'method');
    if (al && /카드|페이/.test(al.result)) {
      var alCard = cards.filter(function (c) { return normKey(c.name) === normKey(al.result); })[0];
      if (alCard) return { kind: 'known', token: al.keyword, card: alCard };
    }
    for (var j = 0; j < cards.length; j++) {
      var c = cards[j];
      var core = normKey(c.name || '').replace(/카드$/, '').replace(/체크$/, '').replace(/신용$/, '');
      var kw = normKey(c.keyword || '');
      var toks = [core, kw].filter(function (x) { return x && x.length >= 2; });
      for (var k = 0; k < toks.length; k++) {
        if (tn.indexOf(toks[k]) >= 0) {
          // 이미 학습된 별칭이면 통과 (위 aliasHitInText 에서 known 처리)
          var cands = cardCandidatesFor(toks[k]);
          if (cands.length === 1) return { kind: 'known', token: toks[k], card: c };
          if (cands.length > 1) {
            var hasOwnAlias = aliasRuleList().some(function (r) { return normKey(r.keyword) === toks[k] || normKey(r.keyword) === normKey(c.name); });
            if (hasOwnAlias) {
              var hitAl = aliasRuleList().filter(function (r) { return normKey(r.keyword) === toks[k] || normKey(r.keyword) === normKey(c.name); })[0];
              var hc = cards.filter(function (x) { return normKey(x.name) === normKey(hitAl && hitAl.result); })[0];
              if (hc) return { kind: 'known', token: toks[k], card: hc };
            }
            return { kind: 'partial', token: toks[k], matches: cands };
          }
        }
      }
    }
    return null;
  }

  /* ============================================================
   * 8-c) 🧮 복수 날짜·기간·제외·비교·통계 지출 조회 원천 엔진 (v1.0.209)
   *  3축 분리: ① 포함(matchAll) ② 제외(exclude) ③ 연산(합/평균/비교/순위/횟수)
   *  · 응답: 적용 조건 1줄 + 핵심 숫자 1줄 + 날짜별/달별 소계 + 고정비/변동비 구분
   * ============================================================ */
  var MQ_STOP = /^(?:쓴|쓴돈|돈|지출|소비|합|합계|총|총합|합쳐|얼마|얼마야|이번|지난|저번|전|올해|올|주|달|년|내역|목록|비교|차이|평균|하루|계산|구해|알려|줘|주세요|해|봐|어디|뭐|뭘|무슨|몇|번|건|회|인지|였지|이었어|이야|야|까|데|때|정도|기준|포함|전체|모두|다|합산|구간|동안|안에|중에|에서|에|로|으로|만|을|를|은|는|이|가|도)$/;
  var MQ_CAT_EXTRA = { '편의점': ['CU', 'CU편의점', 'GS25', '세븐일레븐', '7-ELEVEN', '7eleven', '이마트24', 'emart24', '미니스톱', 'StoryWay'], '카페·간식': ['스타벅스', '투썸', '메가커피', '컴포즈', '빽다방', '이디야'], '배달·외식': ['배달의민족', '배민', '쿠팡이츠', '요기요'], '대중교통·택시': ['카카오T', '카카오택시', '우버'], '생필품·마트': ['다이소', '이마트', '홈플러스', '롯데마트', '마트'] };
  function mqSynWords(cat) {
    var out = [];
    for (var i = 0; i < CAT_SYN.length; i++) { if (CAT_SYN[i][0] === cat) out = out.concat(CAT_SYN[i][1]); }
    out = out.concat(MQ_CAT_EXTRA[cat] || []);
    if (out.indexOf(cat) < 0) out.push(cat);
    return out;
  }
  function mqCatMatch(x, cat) {
    if (String(x.category || '') === cat) return true;
    var hay = String(x.title || '') + ' ' + String(x.note || '');
    var ws = mqSynWords(cat);
    for (var i = 0; i < ws.length; i++) { if (ws[i] && ws[i].length >= 2 && hay.indexOf(ws[i]) >= 0) return true; }
    return false;
  }
  function mqDow(iso) { var dt = new Date(String(iso) + 'T12:00:00'); return isNaN(dt) ? -1 : dt.getDay(); }
  function mqDaysInMonth(yy, mo) { return new Date(yy, mo, 0).getDate(); }
  function mqMd(iso) { var p = String(iso || '').split('-'); return Number(p[1]) + '월 ' + Number(p[2]) + '일'; }

  function multiAxisQuery(rawText) {
    var t = String(rawText || '').trim();
    if (!t) return null;
    if (/(카드\s*실적|실적\s*(?:얼마|남|달성|목표)|카드\s*달성)/.test(t)) return null;
    if (/(구독|보험|자산|주식|연금|코인|필터|영양제|냉장고|팬트리|반려|경조사|차량|연말정산|약|접종|백신|복용|먹었|챙겼)/.test(t) && !/(지출|내역|썼|소비|결제|샀|구매|카드값|투자|돈|합|얼마|빼고|제외|말고)/.test(t)) return null;
    if (!/(썼|쓰는|쓴|지출|나갔|나간|나왔|얼마|얼매|몇|합계|총|총합|합쳐|합|평균|목록|내역|가장|제일|수입|벌|들어온|결제|카드값|소비|생활비|샀|구매|갔어|갔나|갔니|방문|들렀|먹었|마셨|비교|차이|순위|top|TOP|탑|빼고|빼면|제외|말고|말구|없이)/.test(t)) return null;
    var now = new Date(); var y = now.getFullYear(); var m = now.getMonth() + 1; var today = todayIso();
    var pn = peopleNames();

    /* ----- ② 제외 조건 파싱 (빼고/제외/말고/없이) ----- */
    var ex = { days: [], months: [], weekend: false, weekday: false, fixed: false, variable: false, cats: [], methods: [], who: [], kws: [], raws: [], labels: [], any: false };
    var exSpans = [];
    var exRe = /(?:빼고|빼면|빼서|빼\s*줘|제외(?:하고|해서|하면|한|해|는)?|말고|말구|없이|이외(?:에는|에|는)?|외에(?:는)?)/g;
    var mm;
    while ((mm = exRe.exec(t))) {
      var preStart = Math.max(0, mm.index - 40);
      var pre = t.slice(preStart, mm.index);
      var toks = pre.split(/[\s,]+/).filter(Boolean);
      var took = []; var fam0 = '';
      function exFam(tkv) {
        if (/^\d{1,2}\s*일$/.test(tkv)) return 'day';
        if (/^\d{1,2}\s*월$/.test(tkv)) return 'month';
        if (/^(?:주말|평일|주중)$/.test(tkv)) return 'dow';
        if (/^(?:고정비|고정\s*지출|변동비|변동\s*지출|구독|정기\s*결제)$/.test(tkv)) return 'fixed';
        if (pn.indexOf(tkv) >= 0 || /^(?:내|내가|나)$/.test(tkv)) return 'who';
        return '';
      }
      for (var ti = toks.length - 1; ti >= 0 && took.length < 6; ti--) {
        var rawTk = toks[ti]; var tk = rawTk.replace(/(?:은|는|이|가|을|를|도)$/, '');
        if (!tk) continue;
        if (/^(?:거|꺼|것|그|이|저)$/.test(tk)) continue;
        if (/^(?:앞으로|아까|방금|다|모두|전부|좀|그리고|근데|하지만)$/.test(tk)) break;
        if (MQ_STOP.test(tk)) break;
        var fam = exFam(tk);
        if (took.length) {
          // 같은 종류(날짜 나열·같은 사람 등)만 이어서 제외한다 — "24일 25일 고정비 빼고"에서 24·25일이 함께 빠지지 않게
          if (!fam || fam !== fam0 || fam0 === 'fixed' || fam0 === 'who') break;
        } else { fam0 = fam; }
        took.unshift(tk);
        if (!fam) break;
      }
      if (!took.length) continue;
      var s0 = t.lastIndexOf(took[0], mm.index); if (s0 < 0 || mm.index - s0 > 46) s0 = mm.index;
      exSpans.push([s0, mm.index + mm[0].length]);
      took.forEach(function (tkx) {
        var c = String(tkx).replace(/(?:은|는|이|가|을|를|도)$/, '');
        var mD = /^(\d{1,2})\s*일$/.exec(c);
        if (mD) { ex.days.push(Number(mD[1])); ex.labels.push(c); ex.any = true; return; }
        var mMo = /^(\d{1,2})\s*월$/.exec(c);
        if (mMo) { ex.months.push(Number(mMo[1])); ex.labels.push(c); ex.any = true; return; }
        if (/^(?:주말|토요일|일요일)$/.test(c)) { ex.weekend = true; ex.labels.push('주말'); ex.any = true; return; }
        if (/^(?:평일|주중)$/.test(c)) { ex.weekday = true; ex.labels.push('평일'); ex.any = true; return; }
        if (/^(?:고정비|고정\s*지출|구독|정기\s*결제|고정)$/.test(c)) { ex.fixed = true; ex.labels.push('고정비'); ex.any = true; return; }
        if (/^(?:변동비|변동\s*지출)$/.test(c)) { ex.variable = true; ex.labels.push('변동비'); ex.any = true; return; }
        if (pn.indexOf(c) >= 0) { ex.who.push(c); ex.labels.push(c); ex.any = true; return; }
        if (c === '내' || c === '내가' || c === '나') { ex.who.push(pn[0] || '나'); ex.labels.push((pn[0] || '나') + ' 거'); ex.any = true; return; }
        var cCat = findCategoryInText(c);
        if (cCat) { ex.cats.push(cCat); ex.raws.push(c); ex.labels.push(cCat); ex.any = true; return; }
        var cMeth = methodInText(c);
        if (cMeth) { ex.methods.push(cMeth); ex.labels.push(c); ex.any = true; return; }
        ex.kws.push(c); ex.raws.push(c); ex.labels.push(c); ex.any = true;
      });
    }
    // work = 제외 구문을 지운 포함 문장
    var work = ''; var lastI = 0;
    exSpans.sort(function (a, b) { return a[0] - b[0]; });
    exSpans.forEach(function (sp) { if (sp[0] < lastI) return; work += t.slice(lastI, sp[0]) + ' '; lastI = sp[1]; });
    work += t.slice(lastI);

    /* ----- ① 포함 조건 파싱 ----- */
    var inc = { days: [], ranges: [], months: [], cat: '', catWord: '', meth: '', who: '', kw: '', weekend: false, weekday: false, fixedOnly: false };
    var workNoRange = work;
    // 날짜 범위: "24~26일", "24일부터 26일까지", "12월 15일~20일"
    var rgM = /(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일?\s*(?:부터|에서|~|〜|–|—|-)\s*(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일(?:\s*까지)?/.exec(work);
    if (rgM) {
      var rMo = Number(rgM[1] || rgM[3] || m); var rY = y; if (rMo > m) rY = y - 1;
      var rA = Number(rgM[2]), rB = Number(rgM[4]);
      if (rA >= 1 && rB >= rA && rB <= 31) {
        inc.ranges.push({ y: rY, m: rMo, a: rA, b: rB });
        workNoRange = work.replace(rgM[0], ' ');
      }
    }
    // 명시 날짜: "12월 24일" / "24일"
    var dayRe = /(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일/g; var dm;
    while ((dm = dayRe.exec(workNoRange))) {
      var dMo = Number(dm[1] || m); var dY = y; if (dMo > m) dY = y - 1;
      var dd = Number(dm[2]);
      if (dd >= 1 && dd <= 31 && !/까지|부터/.test(workNoRange.slice(dm.index, dm.index + dm[0].length + 3))) inc.days.push({ y: dY, m: dMo, d: dd });
    }
    // 월: "10월 11월" / "12월"
    var monRe = /(?<!\d)(\d{1,2})\s*월(?!\s*\d{1,2}\s*일)/g; var mo;
    while ((mo = monRe.exec(workNoRange))) {
      var mv = Number(mo[1]); if (mv >= 1 && mv <= 12) {
        var usedInRange = inc.ranges.some(function (r) { return r.m === mv; }) || inc.days.some(function (x) { return x.m === mv; });
        if (!usedInRange && inc.months.indexOf(mv) < 0) inc.months.push(mv);
      }
    }
    // 기간 키워드
    var perKey = '';
    if (/지난\s*주|지난주|저번\s*주|저번주|전\s*주/.test(workNoRange)) perKey = '지난주';
    else if (/이번\s*주|이번주|금주/.test(workNoRange)) perKey = '이번주';
    else if (/지난\s*달|지난달|저번\s*달|저번달|전\s*달|전달/.test(workNoRange)) perKey = '지난달';
    else if (/이번\s*달|이번달|이달|금월|당월/.test(workNoRange)) perKey = '이번달';
    else if (/올해|올\s*해|금년/.test(workNoRange)) perKey = '올해';
    else if (/어제/.test(workNoRange)) perKey = '어제';
    else if (/그제|그저께/.test(workNoRange)) perKey = '그제';
    else if (/오늘|금일/.test(workNoRange)) perKey = '오늘';
    if (/(?:^|\s|빼고\s*)주말(?:\s|에는|에|은|는)?/.test(workNoRange) && !ex.weekend) inc.weekend = true;
    if (/(?:^|\s)평일(?:\s|에는|에|은|는)?/.test(workNoRange)) inc.weekday = true;
    if (/(?:^|\s)고정비(?:\s+|\s*$)/.test(workNoRange)) inc.fixedOnly = true;
    var incCatWordM = (function () {
      var best = null;
      for (var i = 0; i < CAT_SYN.length; i++) for (var k = 0; k < CAT_SYN[i][1].length; k++) { var w = CAT_SYN[i][1][k]; if (workNoRange.indexOf(w) >= 0 && (!best || w.length > best.len)) best = { cat: CAT_SYN[i][0], w: w, len: w.length }; }
      return best;
    })();
    inc.cat = findCategoryInText(workNoRange) || (incCatWordM ? incCatWordM.cat : '');
    inc.catWord = incCatWordM ? incCatWordM.w : '';
    inc.meth = methodInText(workNoRange);
    inc.who = whoInText(workNoRange);

    /* ----- ③ 연산 ----- */
    var isAvg = /평균|하루\s*평균|월\s*평균/.test(t);
    var isCount = /몇\s*(?:번|건|회|개)/.test(t) || /횟수/.test(t) || /몇\s*번\s*(?:갔|방문|들|썼|시켰|샀)/.test(t);
    var topHit = /(?:제일|가장)\s*많이\s*(?:쓴|나간)\s*날|(?:제일|가장)\s*(?:많이|큰)\s*(?:지출|결제|쓴\s*거|쓴\s*것)|최대\s*지출|(?:^|\s)(?:top|탑|순위|랭킹)\b/i.test(t);
    var topN = 3; var tNm = /(?:top|탑|순위|상위)\s*(\d+)/i.exec(t); if (tNm) topN = Math.max(1, Math.min(10, Number(tNm[1])));
    var isCompare = /(?:비교|차이|vs\.?|versus|대비|얼마나\s*(?:더|적게|많이)\s*(?:썼|나갔)|더\s*(?:많이|적게)\s*(?:썼|나갔))/.test(t);
    var isSum = /(?:합|합쳐|총합|합계|모두\s*합|다\s*합|모아)/.test(t);

    // 이 엔진이 맡을 만큼 '복수·제외·연산' 요소가 있는지
    var strong = inc.days.length + inc.ranges.length + inc.months.length + (ex.any ? 1 : 0) + (isCompare ? 1 : 0) + (topHit ? 1 : 0) + (isCount ? 1 : 0) + (isAvg ? 1 : 0) + ((inc.weekend || inc.weekday) ? 1 : 0);
    if (inc.days.length === 1 && inc.ranges.length === 0 && !ex.any && !isCompare && !topHit && !isCount && !isAvg) return null;   // 단일 날짜 단순 조회는 기존 엔진
    if (strong < 1) return null;

    var txAll = loadTx();
    var isIncome = /수입|벌었|들어온\s*돈|버는\s*돈/.test(t);
    var kind = isIncome ? '수입' : '지출';

    function inRange(x, from, to) { var d = String(x.date || ''); return d >= from && d <= to; }
    function dowOk(x) {
      var dw = mqDow(x.date);
      if (ex.weekend && (dw === 0 || dw === 6)) return false;
      if (ex.weekday && dw > 0 && dw < 6) return false;
      if (inc.weekend && !(dw === 0 || dw === 6)) return false;
      if (inc.weekday && !(dw > 0 && dw < 6)) return false;
      return true;
    }
    function exDayMonthOk(x) {
      var ds = String(x.date || '');
      if (ex.days.length && ex.days.indexOf(Number(ds.slice(8, 10))) >= 0) return false;
      if (ex.months.length && ex.months.indexOf(Number(ds.slice(5, 7))) >= 0) return false;
      return true;
    }
    function filterList(base, opts) {
      opts = opts || {};
      return base.filter(function (x) {
        if (txTypeOf(x) !== kind) return false;
        if (!opts.skipScope && opts.scope && !opts.scope(x)) return false;
        if (!opts.skipScope && !exDayMonthOk(x)) return false;
        if (!dowOk(x)) return false;
        if (ex.fixed && txFixedOf(x)) return false;
        if (ex.variable && !txFixedOf(x)) return false;
        if (inc.fixedOnly && !txFixedOf(x)) return false;
        if (ex.cats.some(function (c) { return mqCatMatch(x, c); })) return false;
        if (ex.raws.length && ex.raws.some(function (k) { var nk = normKey(k); return nk && (normKey(x.title).indexOf(nk) >= 0 || normKey(x.note).indexOf(nk) >= 0); })) return false;
        if (ex.who.length && ex.who.indexOf(String(x.who || '')) >= 0) return false;
        if (ex.methods.length && ex.methods.some(function (mt) { return String(x.method || '').indexOf(String(mt).replace('(페이)', '')) >= 0; })) return false;
        if (inc.cat && !mqCatMatch(x, inc.cat)) return false;
        if (inc.who && String(x.who || '') !== inc.who) return false;
        if (inc.meth && String(x.method || '').indexOf(inc.meth.replace('(페이)', '')) < 0) return false;
        return true;
      });
    }
    function sumOf(arr) { return arr.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0); }
    function fmtW(n) { return Number(Math.round(n)).toLocaleString('ko-KR') + '원'; }
    var exLabel = ex.labels.length ? ('제외: ' + ex.labels.join(', ')) : '';
    function buildRes(icon, title, lines, extra) {
      var r = { kind: 'answer', icon: icon || (isIncome ? '💵' : '📒'), title: title, lines: lines, focus: { tab: 'ledger' } };
      if (extra) for (var k in extra) r[k] = extra[k];
      return r;
    }
    function periodScopeOf(key) {
      if (key === '어제') { var a1 = addIso(today, -1); return { from: a1, to: a1, label: '어제', single: true }; }
      if (key === '그제') { var a2 = addIso(today, -2); return { from: a2, to: a2, label: '그제', single: true }; }
      if (key === '오늘') return { from: today, to: today, label: '오늘', single: true };
      if (key === '이번달') return { from: y + '-' + p2(m) + '-01', to: today, label: m + '월 (이번 달)' };
      if (key === '지난달') { var py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; var ld = mqDaysInMonth(py, pm); return { from: py + '-' + p2(pm) + '-01', to: py + '-' + p2(pm) + '-' + p2(ld), label: (pm) + '월 (지난달)' }; }
      if (key === '이번주') { var dow = (now.getDay() + 6) % 7; return { from: addIso(today, -dow), to: today, label: '이번 주 (' + addIso(today, -dow).slice(5).replace('-', '/') + '~' + today.slice(5).replace('-', '/') + ')' }; }
      if (key === '지난주') { var dow2 = (now.getDay() + 6) % 7; var mon2 = addIso(today, -dow2 - 7); var sun2 = addIso(mon2, 6); return { from: mon2, to: sun2, label: '지난주 (' + mon2.slice(5).replace('-', '/') + '~' + sun2.slice(5).replace('-', '/') + ')' }; }
      if (key === '올해') return { from: y + '-01-01', to: today, label: '올해 (' + y + '년 1/1~' + Number(today.slice(5, 7)) + '/' + Number(today.slice(8, 10)) + ')' };
      return null;
    }
    function monthScope(mo) { var yy = y; if (mo > m) yy = y - 1; var full = (yy === y && mo === m) ? today : (yy + '-' + p2(mo) + '-' + p2(mqDaysInMonth(yy, mo))); return { from: yy + '-' + p2(mo) + '-01', to: full, label: mo + '월' + (yy !== y ? ' ' + yy : '') }; }

    /* ----- 비교 ----- */
    if (isCompare) {
      var pairs = [];
      if (inc.days.length >= 2) {
        pairs = inc.days.slice(0, 5).map(function (dobj) { return { label: mqMd(dobj.y + '-' + p2(dobj.m) + '-' + p2(dobj.d)), from: dobj.y + '-' + p2(dobj.m) + '-' + p2(dobj.d), to: dobj.y + '-' + p2(dobj.m) + '-' + p2(dobj.d) }; });
      } else if (/지난\s*달|지난달|저번\s*달|저번달|전월/.test(t) && /이번\s*달|이번달|이달|금월|당월/.test(t)) {
        pairs = [periodScopeOf('지난달'), periodScopeOf('이번달')];
      } else if (/지난\s*주|지난주|저번\s*주|저번주/.test(t) && /이번\s*주|이번주/.test(t)) {
        pairs = [periodScopeOf('지난주'), periodScopeOf('이번주')];
      } else if (/주말/.test(t) && /평일/.test(t)) {
        var base = perKey ? periodScopeOf(perKey) : periodScopeOf('이번달');
        var rw = filterList(txAll, { scope: function (x) { return inRange(x, base.from, base.to); } });
        var wkEnd = rw.filter(function (x) { var dw = mqDow(x.date); return dw === 0 || dw === 6; });
        var wkDay = rw.filter(function (x) { var dw = mqDow(x.date); return dw > 0 && dw < 6; });
        var sE = sumOf(wkEnd), sD = sumOf(wkDay);
        var hdr = [base.label + ' 전체', exLabel].filter(Boolean).join(' · ');
        return buildRes(isIncome ? '💵' : '📒', '⚖️ ' + base.label + ' 주말 vs 평일 비교', [
          '📌 적용: ' + hdr,
          '주말 ' + fmtW(sE) + ' (' + wkEnd.length + '건) vs 평일 ' + fmtW(sD) + ' (' + wkDay.length + '건)',
          '차이 ' + (sD - sE >= 0 ? '평일이 +' : '주말이 +') + fmtW(Math.abs(sD - sE)) + (wkEnd.length ? ' · 주말 하루 평균 ' + fmtW(sE / new Set(wkEnd.map(function (x) { return x.date; })).size) : ''),
          '주말 ' + Math.round(sE / Math.max(1, sE + sD) * 100) + '% · 평일 ' + Math.round(sD / Math.max(1, sE + sD) * 100) + '%'
        ]);
      } else if (/(지난달|지난\s*달|전월|지난주|지난\s*주|어제)\s*(?:이랑|과|와)?\s*(?:대비|비교|차이)/.test(t) && !/이번|오늘/.test(t)) {
        var cur = /지난\s*주|지난주/.test(t) ? periodScopeOf('이번주') : (/어제/.test(t) ? periodScopeOf('오늘') : periodScopeOf('이번달'));
        var prev = /지난\s*주|지난주/.test(t) ? periodScopeOf('지난주') : (/어제/.test(t) ? periodScopeOf('어제') : periodScopeOf('지난달'));
        pairs = [prev, cur];
      } else if (inc.months.length >= 2) {
        pairs = inc.months.slice(0, 4).map(monthScope);
      }
      if (pairs.length >= 2) {
        var rows = pairs.map(function (p) {
          var pv = Object.assign({}, p, { label: p.label || '' });
          var l = filterList(txAll, { scope: function (x) { return inRange(x, pv.from, pv.to); } });
          return { label: pv.label, sum: sumOf(l), cnt: l.length };
        });
        var lines = ['📌 적용: ' + pairs.map(function (p) { return p.label; }).join(' vs ') + (exLabel ? ' · ' + exLabel : '')];
        rows.forEach(function (r2) { lines.push('· ' + r2.label + ': ' + fmtW(r2.sum) + ' (' + r2.cnt + '건)'); });
        for (var ci = 1; ci < rows.length; ci++) {
          var df = rows[ci].sum - rows[ci - 1].sum;
          lines.push(rows[ci].label + ' − ' + rows[ci - 1].label + ' = ' + (df >= 0 ? '+' : '-') + fmtW(Math.abs(df)) + (df >= 0 ? ' (' + rows[ci].label + '이 더 썼어요)' : ' (' + rows[ci - 1].label.replace(/ \(.*\)/, '') + '이 더 썼어요)') + (rows[ci - 1].sum > 0 ? ' · ' + (df >= 0 ? '+' : '-') + Math.round(Math.abs(df) / rows[ci - 1].sum * 100) + '%' : ''));
        }
        return buildRes(isIncome ? '💵' : '📒', '⚖️ ' + rows.map(function (r3) { return r3.label.replace(/ \(.*\)/, ''); }).join(' vs ') + ' 비교', lines);
      }
    }

    /* ----- 조회 범위 결정 ----- */
    var scopeFn = null, scopeDates = null, scopeLabel = '', spanDays = 0, monthBreak = false, dayLabels = [];
    if (inc.ranges.length) {
      var rg = inc.ranges[0]; var dset = [];
      for (var dd2 = rg.a; dd2 <= rg.b; dd2++) dset.push(rg.y + '-' + p2(rg.m) + '-' + p2(dd2));
      scopeDates = dset; scopeLabel = rg.m + '월 ' + rg.a + '일~' + rg.b + '일 (' + dset.length + '일)';
    } else if (inc.days.length) {
      var dsorted = inc.days.slice().sort(function (a, b) { return (a.m - b.m) || (a.d - b.d); });
      scopeDates = dsorted.map(function (o) { return o.y + '-' + p2(o.m) + '-' + p2(o.d); });
      scopeLabel = dsorted.map(function (o) { return (o.m !== m ? o.m + '월 ' : '') + o.d + '일'; }).join('·');
      if (inc.months.length) scopeLabel = inc.months.map(function (mo2) { return mo2 + '월 '; }).join('') + scopeLabel;
    } else if (perKey) {
      var ps = periodScopeOf(perKey); scopeLabel = ps.label;
      scopeFn = (function (f, to) { return function (x) { return inRange(x, f, to); }; })(ps.from, ps.to);
      spanDays = Math.round((new Date(ps.to + 'T12:00:00') - new Date(ps.from + 'T12:00:00')) / 86400000) + 1;
    } else if (inc.months.length) {
      var mss = inc.months.map(monthScope);
      if (mss.length === 1) { scopeLabel = mss[0].label; scopeFn = (function (f, to) { return function (x) { return inRange(x, f, to); }; })(mss[0].from, mss[0].to); spanDays = Math.round((new Date(mss[0].to + 'T12:00:00') - new Date(mss[0].from + 'T12:00:00')) / 86400000) + 1; }
      else { scopeDates = null; scopeLabel = inc.months.map(function (mo3) { return mo3 + '월'; }).join('·'); scopeFn = function (x) { var mo4 = Number(String(x.date || '').slice(5, 7)); return inc.months.indexOf(mo4) >= 0; }; spanDays = 60; }
    } else {
      var defp = periodScopeOf('이번달'); scopeLabel = defp.label;
      scopeFn = (function (f, to) { return function (x) { return inRange(x, f, to); }; })(defp.from, defp.to);
      spanDays = Math.round((new Date(defp.to + 'T12:00:00') - new Date(defp.from + 'T12:00:00')) / 86400000) + 1;
    }
    var scopeFilter = scopeDates ? function (x) { return scopeDates.indexOf(String(x.date || '')) >= 0; } : scopeFn;
    var list = filterList(txAll, { scope: scopeFilter });

    var filterBits = [];
    if (inc.cat) filterBits.push(inc.cat);
    if (inc.who) filterBits.push(inc.who);
    if (inc.meth) filterBits.push(inc.meth);
    if (inc.weekend) filterBits.push('주말만');
    if (inc.weekday) filterBits.push('평일만');
    if (inc.fixedOnly) filterBits.push('고정비만');
    var hdr = '📌 적용: ' + scopeLabel + (isIncome ? ' 수입' : ' 지출') + (filterBits.length ? ' · ' + filterBits.join(' · ') : '') + (exLabel ? ' · ' + exLabel : '');
    var sum = sumOf(list), cnt = list.length;
    try { saveQueryCtx({ period: scopeDates ? { from: scopeDates[0], to: scopeDates[scopeDates.length - 1] } : null, cat: inc.cat || '', meth: inc.meth || '', who: inc.who || '', kw: '' }); } catch (eQc) { if (inc.cat || inc.who) {} }
    if (!cnt) {
      return buildRes('📒', '📒 ' + scopeLabel + (isIncome ? ' 수입' : ' 지출') + ' 0원', [hdr, '이 조건에 맞는 ' + (isIncome ? '수입' : '지출') + ' 기록이 없어요.', '날짜·제외 조건을 바꿔 다시 물어보시거나 [🤖 AI에게 묻기]를 눌러 주세요.']);
    }
    // 날짜별/달별 소계
    var byDay = {};
    list.forEach(function (x) { var d = String(x.date || ''); byDay[d] = (byDay[d] || 0) + (Number(x.amount) || 0); });
    var dayKeys = Object.keys(byDay).sort();
    var fixedSum = sumOf(list.filter(txFixedOf)), varSum = sum - fixedSum;
    var splitTxt = '고정비 ' + fmtW(fixedSum) + ' · 변동비 ' + fmtW(varSum);

    // 📜 v1.0.216 #43610 — “상세 / 내역 / 목록 / 리스트 / 건별 / 결제상세 / 영수증 / 뭐 썼어” 요청이면
    //    합계 1줄은 맨 위 보조 요약으로만 두고, 바로 아래에 날짜별 건별 거래(가맹점·금액·분류·결제수단)를 전부 펼쳐 스크롤 카드로 보여 준다.
    //    ([상세 내역 펼치기] 같은 추가 버튼 없이 즉시 펼침 — 합계·평균·갯수·최대·비교 같은 연산 요청이 명시될 때만 합계 카드 유지)
    var wantDetail = /(상세|내역|목록|리스트|건별|하나씩|하나하나|결제\s*상세|상세\s*내역|상세내역|영수증|뭐\s*(?:썼|샀|결제)|뭘\s*(?:썼|샀|결제)|무슨\s*(?:거|걸|것)|어디에\s*썼|뭐에\s*썼)/.test(t);
    var detailAgg = isAvg || isCount || topHit || isCompare;
    if (wantDetail && !detailAgg) {
      var byDayD = {};
      list.forEach(function (x) { var d = String(x.date || ''); if (!byDayD[d]) byDayD[d] = []; byDayD[d].push(x); });
      var dkeysD = Object.keys(byDayD).sort();
      var dl = [hdr, '합계 ' + fmtW(sum) + ' · ' + cnt + '건 · ' + splitTxt];
      dkeysD.forEach(function (d) {
        var items = byDayD[d].slice().sort(function (a, b) { return (Number(b.amount) || 0) - (Number(a.amount) || 0) || String(a.title || '').localeCompare(String(b.title || '')); });
        var daySum = items.reduce(function (s2, x) { return s2 + (Number(x.amount) || 0); }, 0);
        dl.push('— ' + mqMd(d) + ' (' + ['일', '월', '화', '수', '목', '금', '토'][mqDow(d)] + ') · ' + items.length + '건 · ' + fmtW(daySum) + ' —');
        items.forEach(function (x) {
          dl.push('· ' + String(x.title || '지출') + ' ' + fmtW(x.amount) + ' · ' + (x.category || '기타') + (x.method ? ' · ' + x.method : '') + (x.who ? ' · ' + x.who : ''));
        });
      });
      return buildRes(isIncome ? '💵' : '📒', (isIncome ? '💵 ' : '📒 ') + scopeLabel + (filterBits.length ? ' · ' + filterBits.join('·') : '') + (isIncome ? ' 수입 내역' : ' 지출 내역'), dl, { listScroll: true });
    }

    if (topHit) {
      // 제일 많이 쓴 날 / 최대 지출 TOP N
      var isDayRank = /날|날짜/.test(t) || !/지출|결제|거|것/.test(t);
      if (isDayRank) {
        var rankedDays = dayKeys.map(function (d) { return { d: d, v: byDay[d], n: list.filter(function (x) { return x.date === d; }).length }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, topN);
        var l2 = [hdr, '총 ' + fmtW(sum) + ' · ' + cnt + '건 · ' + splitTxt];
        rankedDays.forEach(function (r, i) { l2.push((i + 1) + '. ' + mqMd(r.d) + ' (' + ['일', '월', '화', '수', '목', '금', '토'][mqDow(r.d)] + ') ' + fmtW(r.v) + ' · ' + r.n + '건'); });
        return buildRes('📒', '🏆 ' + scopeLabel + ' 제일 많이 쓴 날 TOP ' + rankedDays.length, l2);
      }
      var rankedTx = list.slice().sort(function (a, b) { return (Number(b.amount) || 0) - (Number(a.amount) || 0); }).slice(0, topN);
      var l3 = [hdr, '총 ' + fmtW(sum) + ' · ' + cnt + '건 · ' + splitTxt];
      rankedTx.forEach(function (x, i) { l3.push((i + 1) + '. ' + mqMd(x.date) + ' · ' + (x.title || '지출') + ' ' + fmtW(x.amount) + ' · ' + (x.category || '기타')); });
      return buildRes('📒', '🏆 ' + scopeLabel + ' 최대 ' + (isIncome ? '수입' : '지출') + ' TOP ' + rankedTx.length, l3);
    }

    if (isCount) {
      var l4 = [hdr, '총 ' + cnt + '번 · 합계 ' + fmtW(sum) + ' · ' + splitTxt];
      var recent = list.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 6);
      recent.forEach(function (x) { l4.push('· ' + mqMd(x.date) + ' ' + (x.title || '') + ' ' + fmtW(x.amount)); });
      if (cnt > 6) l4.push('… 외 ' + (cnt - 6) + '건');
      return buildRes('📒', '🔢 ' + scopeLabel + (inc.cat ? ' ' + inc.cat : (isIncome ? ' 수입' : ' 지출')) + ' ' + cnt + '번', l4);
    }

    if (isAvg) {
      var daysUsed = scopeDates ? new Set(list.map(function (x) { return x.date; })).size : Math.max(1, Math.round((new Date((scopeFn && dayKeys.length ? dayKeys[dayKeys.length - 1] : today) + 'T12:00:00') - new Date((scopeDates ? scopeDates[0] : (perKey ? periodScopeOf(perKey).from : (y + '-' + p2(m) + '-01'))) + 'T12:00:00')) / 86400000) + 1);
      if (scopeDates) daysUsed = scopeDates.length;
      var monthsUsed = Math.max(1, new Set(dayKeys.map(function (d) { return d.slice(0, 7); })).size);
      var l5 = [hdr, '총 ' + fmtW(sum) + ' · ' + cnt + '건 · ' + splitTxt];
      l5.push('하루 평균 ' + fmtW(sum / Math.max(1, daysUsed)) + ' (' + daysUsed + '일 기준)');
      if (monthsUsed > 1) l5.push('한 달 평균 ' + fmtW(sum / monthsUsed) + ' (' + monthsUsed + '개월 기준)');
      l5.push('기록 있는 날 ' + dayKeys.length + '일');
      return buildRes('📒', '📊 ' + scopeLabel + ' 지출 평균', l5);
    }

    // 합계(기본)
    var lines = [hdr, '합계 ' + fmtW(sum) + ' · ' + cnt + '건 · ' + splitTxt];
    if (spanDays > 45) {
      var byMon = {};
      list.forEach(function (x) { var mm2 = String(x.date || '').slice(0, 7); byMon[mm2] = (byMon[mm2] || 0) + (Number(x.amount) || 0); });
      var mkeys = Object.keys(byMon).sort();
      lines.push('— 달별 소계 —');
      mkeys.slice(-12).forEach(function (mk) { lines.push('· ' + Number(mk.slice(5, 7)) + '월: ' + fmtW(byMon[mk])); });
    } else {
      lines.push('— 날짜별 소계 —');
      var showDays = dayKeys.slice(0, 12);
      showDays.forEach(function (d) { var n = list.filter(function (x) { return x.date === d; }).length; lines.push('· ' + mqMd(d) + ': ' + fmtW(byDay[d]) + ' (' + n + '건)'); });
      if (dayKeys.length > showDays.length) lines.push('… 외 ' + (dayKeys.length - showDays.length) + '일');
    }
    return buildRes(isIncome ? '💵' : '📒', (isIncome ? '💵 ' : '📒 ') + scopeLabel + (filterBits.length ? ' · ' + filterBits.join('·') : '') + (isIncome ? ' 수입 합계' : ' 지출 합계'), lines);
  }

  function ledgerQuery(text) {
    var t = String(text || '');
    var exRes = parseExclusions(t); var ex = exRes.ex; var tMain = exRes.rest;
    var hasQ = /(얼마|얼매|몇\s*(?:건|번|개|회)|뭐|뭘|무슨|어디|어때|어떻게(?:\s*돼|\s*됐|\s*되|\s*됨|\s*나왔|\s*나갔|\s*야|\s*지)?|알려|보여|확인|남았|남은|썼|쓰는|쓴|나갔|나간|나왔|합계|총액|평균|가장\s*많|제일\s*많|제일\s*큰|최대|목록|내역|지출|소비|언제|있어|없어|샀|샀어|샀나|구매|\?|？)/.test(t);
    if (!hasQ) return null;
    // 다른 탭(카드 실적·고정비·보험·자산·냉장고…) 질문은 가계부 조회가 가로채지 않는다 (지출·내역·썼 같은 가계부 단어가 없을 때)
    if (/(카드\s*실적|실적\s*(?:얼마|남|달성|목표)|카드\s*달성)/.test(t)) return null;
    if (/(고정비|구독|보험|자산|주식|연금|코인|필터|영양제|냉장고|팬트리|반려|경조사|차량|연말정산|약|접종|백신|복용|먹었|챙겼)/.test(t) && !/(지출|내역|썼|소비|결제|샀|구매|카드값|투자)/.test(t)) return null;
    var txAll = loadTx();
    // 🧮 복수 날짜·기간·제외·비교·통계 원천 엔진 (v1.0.209) — 해당되면 먼저 처리
    try { var _mqRes = multiAxisQuery(t); if (_mqRes) return _mqRes; } catch (eMq) { try { console.warn('multiAxisQuery', eMq); } catch (e0) {} }
    var per = parsePeriod(t);
    // 🔗 직전 조회 맥락 이어받기 — “방금 물어본 거 그 중에 제일 큰 지출 뭐야” · “그중에 뭐가 제일 커?”
    var followUp = /(방금\s*물어|방금\s*물어본|아까\s*물어|그\s*중에|그\s*중|그중|거기서|그\s*날|그날|그\s*때|그때|위에서|방금\s*거\s*중|아까\s*그\s*거)/.test(t);
    var lastQC = getQueryCtx();
    var cat = findCategoryInText(tMain);
    var meth = methodInText(tMain);
    var who = whoInText(tMain);
    var cardHit = null; try { cardHit = cardMentionIn(tMain); } catch (eCm0) {}
    var cardName = (cardHit && cardHit.kind === 'known') ? String(cardHit.card.name || '') : '';
    if (followUp && lastQC) {
      if (!per) per = lastQC.period;
      if (!cat && lastQC.cat && !/지출|수입|내역|얼마|큰|많/.test(lastQC.cat)) cat = lastQC.cat;
      if (!meth && lastQC.meth) meth = lastQC.meth;
      if (!who && lastQC.who) who = lastQC.who;
    }
    var hasLedgerWord = /(가계부|지출|수입|예산|쓴\s*돈|쓴돈|소비|결제|내역|기록|계좌|카드값|생활비)/.test(t) || !!followUp;
    var hasShopWord = /(뭐|뭘|무슨|어떤)\s*(?:샀|사|썼|쓰|구매)/.test(t);
    var askBiggest = /(가장\s*큰|제일\s*큰|최대|가장\s*비싼|제일\s*비싼|제일\s*많이\s*(?:쓴|나간|쓴\s*거)|가장\s*많이\s*(?:쓴|나간)|제일\s*큰\s*거|가장\s*큰\s*거)/.test(t);

    // 예산 남은 돈 (월급날 설정이 있으면 설정일~다음달 설정일 전날 주기로 계산)
    if (/(남은\s*(?:돈|예산|금액|한도)|예산\s*(?:얼마|남)|하루\s*(?:에\s*)?얼마|쓸\s*수\s*있|얼마나\s*쓸|남았어|남았나|남은\s*변동)/.test(t) && !cat) {
      var now = new Date();
      var cr = currentCycleRange();
      var total = Number(LS.getItem('plan_total') || 0);
      if (!(total > 0)) {
        return { kind: 'answer', icon: '💰', title: '💰 이번 달 예산', lines: ['예산(plan_total)을 아직 설정하지 않았어요.', '가계부 탭에서 월 예산을 정하면 남은 돈·하루 가능 금액을 알려 드릴게요.'], focus: { tab: 'ledger' } };
      }
      var monthTx = txAll.filter(function (x) { return txTypeOf(x) === '지출' && String(x.date || '') >= cr.from && String(x.date || '') <= cr.to; });
      var varSpent = monthTx.filter(function (x) { return !txFixedOf(x); }).reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
      var fixedSpent = monthTx.filter(txFixedOf).reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
      var planned = loadFixedPlans().reduce(function (s, p) { return s + (Number(p.amount) || 0); }, 0);
      var varBudget = Math.max(0, total - Math.max(planned, fixedSpent));
      var remain = varBudget - varSpent;
      var rd = Math.max(1, Math.round((dateOf(cr.to) - new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)) / 86400000) + 1);
      var daily = remain > 0 ? Math.floor(remain / rd) : 0;
      var cycTxt = cr.sd > 1 ? (' (' + cr.from.slice(5).replace('-', '/') + '~' + cr.to.slice(5).replace('-', '/') + ')') : '';
      return {
        kind: 'answer', icon: '💰', title: '💰 ' + (now.getMonth() + 1) + '월 남은 변동 예산' + cycTxt,
        lines: [
          (remain >= 0 ? '남은 변동 예산 ' + won(remain) : '변동 예산 ' + won(Math.abs(remain)) + ' 초과!'),
          '변동 소비 ' + won(varSpent) + ' / 변동 예산 ' + won(varBudget) + ' · 지금까지 ' + monthTx.length + '건',
          remain > 0 ? ('남은 ' + rd + '일 동안 하루 ' + won(daily) + '까지 쓸 수 있어요.') : '오늘부터는 지출을 줄여 보세요.'
        ], focus: { tab: 'ledger' }
      };
    }

    // 최근·방금 기록
    if (/(방금\s*(?:적은|기록한|쓴)?\s*(?:거|것|내역|기록)|마지막\s*기록|최근\s*(?:기록|내역)|방금\s*뭐|방금\s*적은\s*거\s*뭐)/.test(t)) {
      var recent = txAll.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)); });
      var lastInfo = null; try { lastInfo = window.WooriTxUtil && WooriTxUtil.lastSavedInfo ? WooriTxUtil.lastSavedInfo() : null; } catch (e) {}
      var lastTx = lastInfo ? txAll.filter(function (x) { return x.id === lastInfo.id; })[0] : recent[0];
      if (!lastTx) return { kind: 'answer', icon: '📒', title: '📒 최근 기록', lines: ['아직 가계부 기록이 없어요.'] };
      return { kind: 'answer', icon: '📒', title: '📒 가장 최근 기록', lines: [lastTx.date + ' · ' + lastTx.title + ' · ' + won(lastTx.amount), '카테고리 ' + (lastTx.category || '-') + ' · 결제 ' + (lastTx.method || '-') + ' · ' + (lastTx.who || '-')], focus: { tab: 'ledger' } };
    }

    // 카테고리/기간/결제자/수단별 조회 또는 키워드 검색 조회
    var isIncome = /수입|벌었|들어온\s*돈|버는\s*돈/.test(t);
    if (!per && !cat && !who && !meth && !hasLedgerWord && !hasShopWord && !cardName && !ex.any && !/(얼마|얼매|얼마나)/.test(t) && !/몇\s*(?:번|회|건)/.test(t)) return null;
    if (!/(썼|쓰는|쓴|지출|나갔|나간|나왔|얼마|얼매|몇|합계|총|평균|목록|내역|가장|제일|수입|벌|들어온|결제|카드값|소비|생활비|어떻게|샀|구매|갔어|갔나|갔니|방문|들렀|먹었|마셨)/.test(t)) return null;
    // 기간 없이 "이번 달/지난달" 같은 말도 없고 단순히 "얼마 썼어?" 만 있으면 이번 달
    var perEff = per || { label: '이번 달', from: todayIso().slice(0, 7) + '-01', to: todayIso() };
    var singleDay = !!(perEff && perEff.from === perEff.to);
    // 🛡️ 조건어(단독 일자·요일·제외)가 있는데 못 뽑았으면 대충 ‘이번 달’ 전체로 답하지 않는다
    var unparsedDay = /\d{1,2}\s*일/.test(tMain) && !per;
    var unparsedWd = /(?:월|화|수|목|금|토|일)\s*(?:요일|욜)/.test(tMain) && !per;
    var unparsedEx = /(?:빼고|말고|말구|제외)/.test(tMain) && !ex.any;
    if (unparsedDay || unparsedWd || unparsedEx) {
      return { kind: 'fallback-ai', text: t, title: '🤖 조건을 정확히 못 읽었어요',
        lines: ['‘' + t + '’의 날짜·제외 조건을 확실히 알아듣지 못해서 이번 달 전체로 대신 답하지 않을게요.',
          '아래 [🤖 AI에게 묻기]를 누르면 AI가 조건까지 읽어서 답해요.'] };
    }

    // 키워드 검색: "스타벅스 얼마 썼어?" / "이마트 어디서 썼어?"
    var kwTitle = '';
    (function () {
      var m = /(?:^|\s)(?:내가|은희가|원준이)?\s*([가-힣A-Za-z0-9]{2,12}?)(?:에|에서|로|으로|는|은|가|이)?\s*(?:에)?\s*얼마|([가-힣A-Za-z0-9]{2,12}?)\s*(?:에서|에)\s*썼|([가-힣A-Za-z0-9]{2,12}?)\s*(?:얼마나|몇\s*번|몇\s*건)/.exec(stripDateExpr(tMain));
      if (m) {
        var w = (m[1] || m[2] || m[3] || '').trim();
        var stop = /^(이번|지난|저번|전|오늘|어제|그제|우리|집|총|전체|모두|가장|제일|내|내가|은희|원준|이달|올해|이번달|지난달|저번달)$/;
        var stopWords = ['이번달', '지난달', '저번달', '오늘', '어제', '총', '전체', '가장', '제일', '이번주', '지난주', '이번', '지난', '저번', '올해', '내가', '은희가', '원준이', '우리집', '생활비', '카드값', '용돈', '수입', '지출', '소비', '돈'];
        if (w && !stop.test(w) && stopWords.indexOf(w) < 0 && !CAT_SYN.some(function (c) { return c[1].indexOf(w) >= 0; })) kwTitle = w;
      }
    })();
    var list = txAll.filter(function (x) {
      var ty = txTypeOf(x);
      // 🐛 수입·이체·저축·투자가 지출 조회·가장 큰 지출에 절대 섞이지 않도록: 지출 질문이면 ty === '지출'만 허용
      if (isIncome) { if (ty !== '수입') return false; }
      else { if (ty !== '지출') return false; }
      if (!txInPeriod(x, perEff)) return false;
      if (cat && String(x.category || '') !== cat) return false;
      if (meth && String(x.method || '').indexOf(meth.replace('(페이)', '')) < 0) return false;
      if (who && String(x.who || '') !== who) return false;
      if (kwTitle && String(x.title || '').indexOf(kwTitle) < 0 && String(x.note || '').indexOf(kwTitle) < 0) {
        // 🧠 우리 집 줄임말·별칭 사전으로도 찾아본다 (예: “아아” → 아이스 아메리카노·아메리카노)
        var alts = nicknameExpansions(kwTitle); var hitAlt = false;
        for (var ai = 0; ai < alts.length; ai++) { if (String(x.title || '').indexOf(alts[ai]) >= 0) { hitAlt = true; break; } }
        if (!hitAlt) return false;
      }
      return true;
    });
    // 🚫 제외 조건 필터 — 빼고/말고/제외한 항목은 실제로 합계·목록에서 뺀다 (절대 반대로 포함하지 않음)
    if (ex.any) {
      if (ex.fixed) list = list.filter(function (x) { return !txFixedOf(x); });
      if (ex.cats.length) list = list.filter(function (x) { return ex.cats.indexOf(String(x.category || '')) < 0; });
      if (ex.methods.length) list = list.filter(function (x) { var mth = String(x.method || ''); return !ex.methods.some(function (mm) { return mth.indexOf(mm.replace('(페이)', '')) >= 0 || (mm === '간편결제(페이)' && /페이/.test(mth)); }); });
      if (ex.who.length) list = list.filter(function (x) { return ex.who.indexOf(String(x.who || '')) < 0; });
      if (ex.kws.length) list = list.filter(function (x) { return !ex.kws.some(function (k) { var nk = normKey(k); return nk && (normKey(x.title).indexOf(nk) >= 0 || normKey(x.note).indexOf(nk) >= 0); }); });
    }
    // 💳 카드 지정 필터 — 정확한 카드명(또는 학습된 별칭 → 카드명)이 나오면 그 카드 결제만
    if (cardName) {
      var ckName = normKey(cardName);
      var tc = cardListSafe().filter(function (c) { return normKey(c.name) === ckName; })[0] || { name: cardName, keyword: '' };
      var tk2 = normKey(tc.keyword || '');
      var others = cardListSafe().filter(function (c) { return normKey(c.name) !== ckName; }).map(function (c) { return normKey(c.name); });
      list = list.filter(function (x) {
        var hay = normKey(String(x.note || '') + ' ' + String(x.title || '') + ' ' + String(x.method || '') + ' ' + String(x.cardName || '') + ' ' + String(x.cardTargetName || ''));
        if (hay.indexOf(ckName) >= 0) return true;
        if (others.some(function (o) { return o.length >= 3 && hay.indexOf(o) >= 0; })) return false;
        if (tc.last4 && hay.indexOf(normKey(tc.last4)) >= 0) return true;
        return !!(tk2 && tk2.length >= 2 && hay.indexOf(tk2) >= 0);
      });
    }
    var sum = list.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
    var cnt = list.length;
    var labelParts = [perEff.label]; if (who) labelParts.push(who); if (cardName) labelParts.push(cardName); if (cat) labelParts.push(cat); if (meth) labelParts.push(meth); if (kwTitle) labelParts.push('‘' + kwTitle + '’');
    (ex.any ? ex.labels : []).forEach(function (lb) { if (labelParts.indexOf(lb + ' 제외') < 0) labelParts.push(lb + ' 제외'); });
    var lpStr = labelParts.join(' · ');
    var title = (isIncome ? '💵 ' : '📒 ') + lpStr + (isIncome ? (lpStr.indexOf('수입') >= 0 ? '' : ' 수입') : (lpStr.indexOf('지출') >= 0 ? '' : ' 지출'));
    // 🔗 다음 “그 중에…” 질문을 이어받기 위해 이번 조회 조건을 기억한다
    try { saveQueryCtx({ period: perEff, cat: cat || '', meth: meth || '', who: who || '', kw: kwTitle || '' }); } catch (eQc) {}
    if (!cnt) {
      var zeroLine = singleDay
        ? (perEff.label + '에는' + (kwTitle ? ' ‘' + kwTitle + '’ ' : ' ') + '기록된 ' + (isIncome ? '수입' : '지출') + '이 없어요.')
        : ('기록이 없어요.' + (kwTitle ? ' ‘' + kwTitle + '’은(는) ' + perEff.label + '에 없어요.' : ''));
      return { kind: 'answer', icon: isIncome ? '💵' : '📒', title: title, lines: [zeroLine], focus: { tab: 'ledger' } };
    }
    var lines = [];
    if (/(가장\s*많|제일\s*많|어디에|뭐에|어느\s*카테고리|카테고리별|분류별|항목별)/.test(t) && !cat) {
      var byCat = {};
      list.forEach(function (x) { var c = String(x.category || '기타'); byCat[c] = (byCat[c] || 0) + (Number(x.amount) || 0); });
      var ranked = Object.keys(byCat).map(function (c) { return { c: c, v: byCat[c] }; }).sort(function (a, b) { return b.v - a.v; });
      lines.push('총 ' + won(sum) + ' · ' + cnt + '건');
      ranked.slice(0, 5).forEach(function (r, i) { lines.push((i + 1) + '. ' + r.c + ' ' + won(r.v) + ' (' + Math.round(r.v / sum * 100) + '%)'); });
      return { kind: 'answer', icon: '📒', title: labelParts.join(' · ') + ' 카테고리별 지출', lines: lines, focus: { tab: 'ledger' } };
    }
    // 📜 “내역 보여 줘 / 뭐 썼어 / 목록” → 합계·요약이 아니라 건별 전체 내역을 말풍선 스크롤 목록으로 (2026-12-28)
    var wantList = /(내역|목록|리스트|상세|건별|전부\s*보여|전체\s*보여|다\s*보여|하나씩|하나하나|뭐\s*썼|뭘\s*썼|뭐\s*샀|뭘\s*샀|무슨\s*(?:거|걸|것)|뭐에\s*썼|어디에\s*썼|뭐\s*샀어|뭐\s*샀나|결제상세|영수증)/.test(t);
    if (wantList && !askBiggest) {
      var fullList = list.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || (Number(b.amount) || 0) - (Number(a.amount) || 0); });
      lines.push('총 ' + won(sum) + ' · ' + cnt + '건' + (cnt > 1 ? ' (평균 ' + won(sum / cnt) + ')' : '') + ' · 전체 내역');
      fullList.forEach(function (x, i) {
        lines.push((i + 1) + '. ' + String(x.date).slice(5) + ' · ' + x.title + ' · ' + won(x.amount) + ' · ' + (x.category || '기타') + (x.method ? ' · ' + x.method : '') + (x.who ? ' · ' + x.who : ''));
      });
      return { kind: 'answer', icon: isIncome ? '💵' : '📒', title: title, lines: lines, listScroll: true, focus: { tab: 'ledger' } };
    }
    lines.push('총 ' + won(sum) + ' · ' + cnt + '건' + (cnt > 1 ? ' (평균 ' + won(sum / cnt) + ')' : ''));
    var top = list.slice().sort(function (a, b) { return (Number(b.amount) || 0) - (Number(a.amount) || 0); }).slice(0, 3);
    var rankList = singleDay || hasShopWord;
    if ((cnt > 1 || askBiggest) && (!rankList || askBiggest)) { lines.push('가장 큰 지출: ' + top[0].title + ' ' + won(top[0].amount) + ' (' + String(top[0].date).slice(5) + ')'); }
    if (rankList) {
      // 📅 특정 날짜(하루) 조회 · “뭐 샀어” → 상위 내역 리스트를 바로 보여 준다
      list.slice().sort(function (a, b) { return (Number(b.amount) || 0) - (Number(a.amount) || 0) || String(b.date).localeCompare(String(a.date)); }).slice(0, 6).forEach(function (x, i) {
        lines.push((i + 1) + '. ' + x.title + ' ' + won(x.amount) + ' · ' + (x.category || '기타') + (singleDay ? '' : ' (' + String(x.date).slice(5) + ')'));
      });
    } else if (cnt <= 5) { list.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).forEach(function (x) { lines.push(String(x.date).slice(5) + ' ' + x.title + ' ' + won(x.amount) + ' · ' + (x.category || '')); }); }
    else { lines.push('최근: ' + String(list[0].date).slice(5) + ' ' + list[0].title + ' ' + won(list[0].amount)); }
    return { kind: 'answer', icon: isIncome ? '💵' : '📒', title: title, lines: lines, focus: { tab: 'ledger' } };
  }

  /* ============================================================
   * 3-0) 💼 자산 평가액 — index.html renderAssetHub 와 같은 계산식 (환율·시세·연금·코인·부채)
   * ============================================================ */
  function assetSummary() {
    var mkt = {}; try { mkt = readJSON('asset_market_cache', {}) || {}; } catch (e0) {}
    var fx = Number(mkt.fx_usdkrw || 0) || 0;
    try { var mfx = Number(LS.getItem('asset_manual_fx') || 0); if (mfx > 0) fx = mfx; } catch (e1) {}
    if (!fx) fx = 1350;
    var quotes = mkt.quotes || {};
    function keys(prefix) { return readPrefix(prefix).map(function (e) { return e.obj; }).filter(function (o) { return o && typeof o === 'object' && o.id && !o.deleted; }); }
    var stocks = keys('asset_stk_'), penStks = keys('asset_pen_stk_');
    var pens = keys('asset_pen_').filter(function (p) { return String(p.id || '').indexOf('asset_pen_stk_') !== 0; });
    var coins = keys('asset_coin_'), accts = keys('asset_acct_');
    var rows = [];
    var stockVal = 0, stockCost = 0, annualDiv = 0;
    stocks.forEach(function (s) {
      var symKey = String(s.symbol || '').trim().toUpperCase();
      var q = quotes[symKey] || quotes[symKey + '.KS'] || quotes[symKey + '.KQ'] || null;
      var currency = String(s.currency || (q && q.currency) || (/^\d{6}$/.test(symKey) || /\.KS$|\.KQ$/.test(symKey) ? 'KRW' : 'USD')).toUpperCase();
      var rate = currency === 'USD' ? fx : 1;
      var qty = Number(s.qty || 0);
      var avg = Number(s.avgPrice || 0);
      var curPrice = q && q.price != null ? Number(q.price) : avg;
      var val = Math.round(curPrice * qty * rate);
      var cost = (s.avgKrw && Number(s.avgKrw) > 0) ? Math.round(Number(s.avgKrw) * qty) : Math.round(avg * qty * rate);
      stockVal += val; stockCost += cost;
      var divPerShare = (s.manualAnnualDiv !== '' && s.manualAnnualDiv != null && Number(s.manualAnnualDiv) >= 0) ? Number(s.manualAnnualDiv) : Number((q && q.annual_div) || 0);
      annualDiv += Math.round(divPerShare * qty * rate);
      rows.push({ name: s.name || (q && q.name) || symKey, value: val, kind: '주식', pnl: val - cost });
    });
    var penStkVal = 0, penCash = 0;
    penStks.forEach(function (s) {
      var symKey = String(s.symbol || '').trim().toUpperCase();
      var q = quotes[symKey] || quotes[symKey + '.KS'] || quotes[symKey + '.KQ'] || null;
      var qty = Number(s.qty || 0);
      var avg = Number(s.avgKrw || s.avgPrice || 0);
      var curPrice = q && q.price != null ? Number(q.price) : avg;
      penStkVal += Math.round(curPrice * qty);
    });
    pens.forEach(function (p) {
      var linked = penStks.filter(function (s) { return s.penId === p.id; });
      var linkedVal = 0;
      linked.forEach(function (s) {
        var symKey = String(s.symbol || '').trim().toUpperCase();
        var q = quotes[symKey] || quotes[symKey + '.KS'] || quotes[symKey + '.KQ'] || null;
        var cp = q && q.price != null ? Number(q.price) : Number(s.avgKrw || s.avgPrice || 0);
        linkedVal += Math.round(cp * Number(s.qty || 0));
      });
      var cashBal = Number(p.cashBalance || 0);
      var dispBal = linked.length ? (linkedVal + cashBal) : Number(p.balance || 0);
      penCash += linked.length ? cashBal : Number(p.balance || 0);
      rows.push({ name: p.name || '연금', value: dispBal, kind: '연금' });
    });
    var coinVal = 0;
    coins.forEach(function (c) {
      var rawSym = String(c.symbol || '').trim().toUpperCase();
      var qSym = rawSym && rawSym.indexOf('-') < 0 ? rawSym + '-USD' : rawSym;
      var q = quotes[qSym] || quotes[rawSym] || null;
      var qty = Number(c.qty || 0);
      var avgKrw = Number(c.avgKrw || 0);
      var curKrw = q && q.price != null ? Math.round(Number(q.price) * fx) : avgKrw;
      var val = Math.round(curKrw * qty);
      coinVal += val;
      rows.push({ name: c.name || rawSym || '코인', value: val, kind: '코인' });
    });
    var acctAssets = 0, acctDebt = 0;
    accts.forEach(function (a) {
      var bal = Number(a.balance || 0);
      if (a.kind === 'debt') { acctDebt += bal; rows.push({ name: a.name || '대출', value: -bal, kind: '부채' }); }
      else { acctAssets += bal; rows.push({ name: a.name || '계좌', value: bal, kind: '예금' }); }
    });
    var walletVal = 0;
    readPrefix('pay_wallet_').forEach(function (e) { var w = e.obj; if (w && w.name && !w.deleted) { var b = Number(w.balance || 0); walletVal += b; rows.push({ name: w.name, value: b, kind: '페이' }); } });
    // index.html totalAssets = 주식 + 연금(주식형+현금) + 코인 + 예금, totalDebt = 대출 계좌, netWorth = 총자산 - 부채
    var totalAssets = stockVal + penStkVal + penCash + coinVal + acctAssets;
    var netWorth = totalAssets - acctDebt;
    return { totalAssets: totalAssets, totalDebt: acctDebt, netWorth: netWorth, stockVal: stockVal, stockCost: stockCost, penVal: penStkVal + penCash, coinVal: coinVal, acctAssets: acctAssets, walletVal: walletVal, annualDiv: annualDiv, fx: fx, rows: rows };
  }

  /* ============================================================
   * 3) 생활 데이터 조회 (냉장고·팬트리·약·반려동물·고정비·카드·필터·보험·자산·경조사)
   * ============================================================ */
  function lifeQuery(text) {
    var t = String(text || '');
    if (!/(\?|？|얼마|뭐|뭔|몇|언제|있어|없어|알려|보여|확인|임박|상하|떨어|부족|남았|남은|먹었|했어|됐어|돼\?|줘\s*$|어때|뭐야|뭐지|있나)/.test(t)) return null;

    // 🧊 냉장고 임박/만료
    if (/(냉장고|냉동|재료|식재료|반찬|음식)/.test(t) && /(상하|임박|유통|소비\s*기한|기한|곧|다\s*된|버려|먹어|먹을|뭐\s*있|뭐가\s*있|남았|줄어|없는|떨어)/.test(t)) {
      var fr = loadFridge();
      if (/(상하|임박|유통|소비\s*기한|기한|곧|다\s*된|버려|먹어|먹을)/.test(t)) {
        var ex = [];
        fr.forEach(function (it) { var dd = diffDays(it.expiry); if (dd != null && dd <= 5) ex.push({ n: it.name, dd: dd, e: it.expiry, q: it.qty }); });
        ex.sort(function (a, b) { return a.dd - b.dd; });
        if (!ex.length) return { kind: 'answer', icon: '🥬', title: '🥬 유통기한 임박 재료', lines: ['5일 안에 상하는 재료가 없어요. 👍'], focus: { tab: 'fridge' } };
        return {
          kind: 'answer', icon: '🥬', title: '🥬 곧 상하는 재료 ' + ex.length + '개',
          lines: ex.slice(0, 6).map(function (x) { return (x.dd < 0 ? '⚠️ ' + Math.abs(x.dd) + '일 지남' : x.dd === 0 ? '오늘까지' : 'D-' + x.dd) + ' · ' + x.n + ' (' + x.e + ')'; }),
          focus: { tab: 'fridge' }
        };
      }
      var zones = { fridge: [], freezer: [], storage: [] };
      fr.forEach(function (it) { var z = ['fridge', 'freezer', 'storage'].indexOf(it.zone) >= 0 ? it.zone : 'fridge'; zones[z].push(it.name + (Number(it.qty) > 1 ? '×' + it.qty : '')); });
      var all = fr.map(function (it) { return it.name; });
      // "냉장고에 우유 있어?"
      var hitName = /(?:냉장고|냉동실|냉장실)에?\s*([가-힣A-Za-z0-9]{1,10})(?:이|가|은|는)?\s*(?:있어|있나|없어|없나|있을까)/.exec(t);
      if (hitName && !/뭐|뭔|얼마|언제/.test(hitName[1])) {
        var nm = hitName[1]; var found = fr.filter(function (it) { return String(it.name).indexOf(nm) >= 0; })[0];
        if (found) return { kind: 'answer', icon: '🧊', title: '🧊 냉장고에 ‘' + nm + '’ 있어요', lines: [found.name + ' · 수량 ' + (found.qty || 1) + ' · ' + (found.expiry ? '유통기한 ' + found.expiry + ' (' + ddayTxt(diffDays(found.expiry)) + ')' : '유통기한 미입력')], focus: { tab: 'fridge' } };
        return { kind: 'answer', icon: '🧊', title: '🧊 냉장고에 ‘' + nm + '’ 없어요', lines: ['등록된 품목 ' + fr.length + '개: ' + all.slice(0, 8).join(', ') + (all.length > 8 ? ' 외' : '')], focus: { tab: 'fridge' } };
      }
      return {
        kind: 'answer', icon: '🧊', title: '🧊 냉장고 재고 ' + fr.length + '개',
        lines: [
          '냉장 ' + zones.fridge.length + '개: ' + (zones.fridge.slice(0, 6).join(', ') || '없음'),
          '냉동 ' + zones.freezer.length + '개: ' + (zones.freezer.slice(0, 6).join(', ') || '없음'),
          zones.storage.length ? ('상온 ' + zones.storage.length + '개: ' + zones.storage.slice(0, 6).join(', ')) : ''
        ].filter(Boolean), focus: { tab: 'fridge' }
      };
    }
    // 📦 팬트리
    if (/(팬트리|창고|비상\s*식량)/.test(t)) {
      var pn = loadPantry();
      var low = pn.filter(function (p) { return Number(p.qty == null ? 0 : p.qty) <= Number(p.minQty == null ? 1 : p.minQty); });
      if (/(부족|떨어|없는|없어|채워|필요|주문|사야)/.test(t)) {
        if (!low.length) return { kind: 'answer', icon: '📦', title: '📦 팬트리 부족한 품목', lines: ['기준 수량보다 적은 품목이 없어요. (' + pn.length + '개 보유)'], focus: { tab: 'pantry' } };
        return { kind: 'answer', icon: '📦', title: '📦 팬트리 부족한 품목 ' + low.length + '개', lines: low.slice(0, 8).map(function (p) { return p.name + ' · ' + p.qty + '개 (기준 ' + (p.minQty == null ? 1 : p.minQty) + '개)'; }), focus: { tab: 'pantry' } };
      }
      return { kind: 'answer', icon: '📦', title: '📦 팬트리 품목 ' + pn.length + '개', lines: pn.length ? [pn.slice(0, 8).map(function (p) { return p.name + ' ' + (p.qty || 0) + '개'; }).join(', ') + (pn.length > 8 ? ' 외' : '')] : ['팬트리는 비어 있어요.'], focus: { tab: 'pantry' } };
    }
    // 💊 약·영양제
    if (/(약|영양제|비타민|복용|먹을\s*약|엽산|유산균)/.test(t) && /(먹었|먹을|챙겼|남았|뭐|뭔|어떤|언제|있어|돼|됐|체크|리스트|목록)/.test(t)) {
      var meds = loadMed(); var log = medLogToday();
      if (!meds.length) return { kind: 'answer', icon: '💊', title: '💊 약·영양제', lines: ['등록된 약·영양제가 없어요. 💊 약·영양제 탭에서 추가해 주세요.'], focus: { tab: 'med' } };
      var due = medDueToday();
      var taken = meds.filter(function (m) { return log[m.id] || log[m.name]; });
      if (/먹었|챙겼|체크|됐|돼/.test(t)) {
        return {
          kind: 'answer', icon: '💊', title: taken.length ? ('💊 오늘 ' + taken.length + '/' + meds.length + '개 복용' ) : '💊 아직 오늘 약을 안 챙겼어요',
          lines: [
            '✅ 먹음: ' + (taken.map(function (m) { return m.name + (m.owner ? '(' + m.owner + ')' : ''); }).join(', ') || '없음'),
            '⏳ 아직: ' + (meds.filter(function (m) { return !(log[m.id] || log[m.name]); }).map(function (m) { return m.name + (m.times ? ' ' + String(m.times).split(/\s+/).slice(0, 2).join(' ') : ''); }).join(', ') || '없음')
          ], focus: { tab: 'med' }
        };
      }
      return { kind: 'answer', icon: '💊', title: '💊 등록된 약·영양제 ' + meds.length + '종', lines: meds.slice(0, 8).map(function (m) { return (log[m.id] ? '✅ ' : '⏳ ') + m.name + (m.owner ? ' · ' + m.owner : '') + (m.times ? ' · ' + m.times : '') + (m.note ? ' · ' + m.note : ''); }), focus: { tab: 'med' } };
    }
    // 🐾 반려동물 접종·몸무게
    if (/(접종|예방\s*접종|백신|감자|강아지|고양이|반려동물|몸무게|병원)/.test(t)) {
      var vn = loadVaccineNext();
      if (/(접종|백신|예방)/.test(t)) {
        if (!vn.length) return { kind: 'answer', icon: '💉', title: '💉 다음 접종', lines: ['등록된 접종 기록이 없어요. 🐾 애완동물 탭의 예방접종 수첩에서 기록해 주세요.'], focus: { tab: 'gamja' } };
        var ve = vn[0]; var vd = diffDays(ve.nextDate);
        return {
          kind: 'answer', icon: '💉', title: '💉 다음 접종: ' + ve.name + (ve.dose ? ' ' + ve.dose : ''),
          lines: [ve.nextDate + (vd != null ? ' (' + ddayTxt(vd) + ')' : '') + (ve.hospital ? ' · ' + ve.hospital : ''), '지난 접종일 ' + (ve.date || '-') + (ve.cycleMonths ? ' · ' + ve.cycleMonths + '개월 주기' : '')], focus: { tab: 'gamja' }
        };
      }
      var lg = loadLogs().slice().sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
      // ⚖️ 몸무게는 index.html 처럼 gweight_ 에 따로 저장된다 (kg 필드)
      var wts = readPrefix('gweight_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.kg != null && o.date; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      var wtLine = wts.length ? (wts[0].date + ' · 몸무게 ' + wts[0].kg + 'kg' + (wts[0].note ? ' · ' + wts[0].note : '')) : '';
      var petLines = (wtLine ? [wtLine] : []).concat(lg.slice(0, 4).map(function (x) { return x.date + ' · ' + (x.title || '') + (x.note ? ' · ' + x.note : ''); }));
      return { kind: 'answer', icon: '🐾', title: '🐾 최근 반려동물 기록', lines: petLines.length ? petLines : ['최근 기록이 없어요.'], focus: { tab: 'gamja' } };
    }
    // 🔁 고정비
    if (/(고정비|구독|월세|정기\s*결제|미납|납부할|낼\s*돈|자동이체)/.test(t)) {
      var plans = loadFixedPlans();
      var unpaid = unpaidFixed();
      if (/(미납|낼\s*것|낼\s*돈|아직|안\s*냈|남았|뭐야|뭔데|뭐가|있어)/.test(t)) {
        if (!unpaid.length) return { kind: 'answer', icon: '🔁', title: '🔁 낼 고정비', lines: ['이번 달 낼 고정비를 모두 냈어요. (' + plans.length + '개 예정)'], focus: { tab: 'subs' } };
        return { kind: 'answer', icon: '🔁', title: '🔁 아직 안 낸 고정비 ' + unpaid.length + '개', lines: unpaid.slice(0, 8).map(function (p) { return p.title + ' ' + won(p.amount) + (planDayOf(p) ? ' · 매달 ' + planDayOf(p) + '일' : ''); }), focus: { tab: 'subs' } };
      }
      var psum = plans.reduce(function (s, p) { return s + (Number(p.amount) || 0); }, 0);
      return { kind: 'answer', icon: '🔁', title: '🔁 고정비·구독 ' + plans.length + '개 · ' + won(psum), lines: plans.slice(0, 8).map(function (p) { return p.title + ' ' + won(p.amount) + (planDayOf(p) ? ' (' + planDayOf(p) + '일)' : ''); }), focus: { tab: 'subs' } };
    }
    // 💳 카드 실적
    if (/(카드|실적|페이)/.test(t) && /(실적|얼마나|남았|남은|달성|목표|써야)/.test(t)) {
      var cards = loadCards();
      if (!cards.length) return { kind: 'answer', icon: '💳', title: '💳 카드 월 실적', lines: ['등록된 카드 실적 목표가 없어요. 가계부 탭 ‘카드 월 실적’ 카드에서 추가해 주세요.'], focus: { tab: 'ledger', sel: '#cardTargetCard' } };
      var ym = todayIso().slice(0, 7);
      var sumArr = [];
      try { sumArr = window.WooriCardTargets.summary(loadTx(), ym) || []; } catch (e) { sumArr = []; }
      if (!sumArr.length) return { kind: 'answer', icon: '💳', title: '💳 카드 월 실적', lines: cards.map(function (c) { return c.name + ' 목표 ' + won(c.target); }), focus: { tab: 'ledger', sel: '#cardTargetCard' } };
      return {
        kind: 'answer', icon: '💳', title: '💳 이번 달 카드 실적',
        lines: sumArr.map(function (s) { return s.name + ': ' + won(s.spent) + ' / ' + won(s.target) + (s.achieved ? ' · 달성 🎉' : ' · 남은 ' + won(s.remain) + ' (' + s.pct + '%)'); }),
        focus: { tab: 'ledger', sel: '#cardTargetCard' }
      };
    }
    // 🚿 필터 교체
    if (/필터/.test(t)) {
      var fl = loadFiltersWithDday().filter(function (f) { return f.dday != null; }).sort(function (a, b) { return a.dday - b.dday; });
      if (!fl.length) return { kind: 'answer', icon: '🚿', title: '🚿 필터 교체', lines: ['등록된 필터가 없어요. 🏠 우리집·계약 탭에서 추가해 주세요.'], focus: { tab: 'home', sel: '#homeFilterList' } };
      return { kind: 'answer', icon: '🚿', title: '🚿 필터 교체 일정', lines: fl.slice(0, 6).map(function (f) { return f.name + ' · ' + (f.dday < 0 ? Math.abs(f.dday) + '일 지남' : f.dday === 0 ? '오늘 교체' : 'D-' + f.dday) + ' (' + f.next + ')'; }), focus: { tab: 'home', sel: '#homeFilterList' } };
    }
    // 🛡️ 보험 — index.html renderInsHub 와 동일: 월납만 월 합계에 더하고 연납은 연납 별도로 보여 준다
    if (/보험/.test(t) && /(얼마|몇|뭐|목록|총|나와|납입|료)/.test(t)) {
      var insAll = loadIns();
      var monthlyI = insAll.reduce(function (s, x) { return s + (x.cycle === '연납' ? 0 : (Number(x.premium) || 0)); }, 0);
      var annualI = insAll.reduce(function (s, x) { return s + (x.cycle === '연납' ? (Number(x.premium) || 0) : 0); }, 0);
      var insLines = insAll.length
        ? insAll.slice(0, 8).map(function (x) { return x.name + (x.owner ? ' (' + x.owner + ')' : '') + ' · ' + (x.cycle === '연납' ? '연납 ' : '월납 ') + won(x.premium); })
        : ['등록된 보험이 없어요.'];
      return { kind: 'answer', icon: '🛡️', title: '🛡️ 보험 ' + insAll.length + '건 · 월 ' + won(monthlyI) + (annualI ? ' (연납 별도 ' + won(annualI) + ')' : ''), lines: insLines, focus: { tab: 'ins' } };
    }
    // 💼 자산 — index.html renderAssetHub 와 같은 평가액(실시간 시세·환율 캐시, 연금, 코인, 예금, 부채)
    if (/(자산|주식|예금|적금|연금|코인|isa)/i.test(t) && /(얼마|총|합계|잔액|평가|수익|수익률|목록|있어|뭐|순자산|빚|대출)/.test(t)) {
      var as = assetSummary();
      var asLines = [];
      if (!as.rows.length) {
        asLines = ['등록된 자산이 없어요. 💼 자산·주식 탭에서 계좌·주식·연금을 추가해 주세요.'];
      } else {
        asLines.push('총 자산 ' + won(as.totalAssets) + (as.totalDebt > 0 ? ' · 부채 ' + won(as.totalDebt) + ' · 순자산 ' + won(as.netWorth) : ' · 순자산 ' + won(as.netWorth)));
        if (as.stockVal) asLines.push('📈 주식 평가액 ' + won(as.stockVal) + ' (평가손익 ' + (as.stockVal - as.stockCost >= 0 ? '+' : '') + won(as.stockVal - as.stockCost) + ')');
        if (as.penVal) asLines.push('🛡️ 연금 평가액 ' + won(as.penVal));
        if (as.coinVal) asLines.push('🪙 코인 평가액 ' + won(as.coinVal));
        if (as.acctAssets) asLines.push('🏦 예금·적금 ' + won(as.acctAssets));
        if (as.walletVal) asLines.push('💳 충전 페이 잔액 ' + won(as.walletVal));
        as.rows.slice().sort(function (a, b) { return Math.abs(b.value) - Math.abs(a.value); }).slice(0, 8).forEach(function (r) { asLines.push('· [' + r.kind + '] ' + r.name + ' ' + won(r.value)); });
      }
      return { kind: 'answer', icon: '💼', title: '💼 자산 ' + as.rows.length + '개 · 순자산 ' + won(as.netWorth), lines: asLines, focus: { tab: 'asset' } };
    }
    // 🎁 경조사·생신
    if (/(생신|생일|환갑|칠순|경조사|축의금|조의금|결혼식|돌잔치|제사|모임)/.test(t) && /(언제|다음|뭐|있어|남았|몇|목록|가까)/.test(t)) {
      var pars = readPrefix('parent_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name && !o.deleted; });
      return { kind: 'answer', icon: '🎁', title: '🎁 생신·경조사', lines: pars.length ? pars.slice(0, 8).map(function (p) { return p.name + (p.mmdd ? ' · ' + p.mmdd : '') + (p.calendar ? ' (' + p.calendar + ')' : ''); }) : ['등록된 생신·경조사가 없어요.'], focus: { tab: 'events' } };
    }
    // 🚗 차량
    if (/(차량|자동차|정비|검사|보험\s*만기|주행거리|주유)/.test(t) && /(언제|얼마|뭐|남았|있어|언제야|몇)/.test(t)) {
      var car = readJSON('car_info', null);
      if (!car) return { kind: 'answer', icon: '🚗', title: '🚗 차량 관리', lines: ['등록된 차량 정보가 없어요.'], focus: { tab: 'car' } };
      var cl = [];
      if (car.model) cl.push('차량: ' + car.model);
      if (car.odo) cl.push('주행거리: ' + fmt(car.odo) + 'km');
      if (car.insExp) cl.push('보험 만기: ' + car.insExp + ' (' + ddayTxt(diffDays(car.insExp)) + ')');
      if (car.inspExp) cl.push('정기검사: ' + car.inspExp + ' (' + ddayTxt(diffDays(car.inspExp)) + ')');
      if (car.nextService) cl.push('다음 정비: ' + car.nextService + ' (' + ddayTxt(diffDays(car.nextService)) + ')');
      return { kind: 'answer', icon: '🚗', title: '🚗 내 차 관리', lines: cl.length ? cl : ['차량 정보가 비어 있어요.'], focus: { tab: 'car' } };
    }
    return null;
  }
  function ddayTxt(dd) { if (dd == null) return '-'; if (dd < 0) return Math.abs(dd) + '일 지남'; if (dd === 0) return '오늘'; return 'D-' + dd; }

  /* ============================================================
   * 3-a-2) 🛒 최저가 찾기 — “두부 떨어졌어 최저가 찾아 줘” / “고양이 모래 사야 해 최저가”
   * ============================================================ */
  function shopQuery(text) {
    var t = String(text || '');
    if (!/(최저가|최저\s*가격|가격\s*찾아|가격\s*비교|싸게\s*(?:사|찾|구)|어디서\s*사|구매\s*링크|사야\s*해|사야해|주문할래|떨어졌)/.test(t)) return null;
    if (/(얼마\s*썼|지출|내역|예산|실적|탭|숨겨|숨기|보여\s*줘|켜\s*줘)/.test(t) && !/(최저가|사야|떨어졌)/.test(t)) return null;
    // 품목명 추출 — 동사·수식어를 걷어낸다
    var item = t
      .replace(/최저가(?:로|를)?|최저\s*가격|가격\s*(?:찾아|비교|알려)\s*(?:줘|줘요|주세요)?|구매\s*(?:링크|해\s*줘|할래)?|주문할래|사야\s*해|사야해|사야\s*돼|싸게\s*(?:사|찾아)\s*(?:줘|줘요)?|어디서\s*사(?:지|야)?|찾아\s*(?:줘|줘요|주세요)?|알아봐\s*(?:줘|줘요)?|떨어졌어요|떨어졌어|떨어졌|다\s*먹었어|다\s*먹음|다\s*썼어|다\s*썼|다\s*떨어졌|없어졌어|부족해|재고\s*없어|재고\s*떨어/g, ' ')
      .replace(/(?:을|를|이|가|은|는|도|로|으로|에|에서|좀|한번|한\s*번|지금|빨리|빠르게|급해|급한데)$/g, ' ')
      .replace(/(?:은|는|이|가|을|를|도|좀)$/g, '')
      .replace(/[?!.,~]+$/g, '').replace(/\s+/g, ' ').trim();
    if (item.length > 24) item = item.split(/\s+/).slice(0, 3).join(' ');
    var empty = /(떨어졌|다\s*썼|다\s*먹음|다\s*먹었|없어졌|재고\s*없|부족해)/.test(t);
    if (!item) return null;
    return { kind: 'shop', item: item, empty: empty, text: t };
  }
  function shopExecute(intent) {
    var item = String(intent && intent.item || '').trim() || '생필품';
    return {
      ok: true, icon: '🛒', title: '🛒 ' + item + ' 최저가', shopItem: item, tab: intent.empty ? 'fridge' : 'ledger',
      lines: [intent.empty ? ('📦 ' + item + '이(가) 떨어졌어요! 최저가 찾아볼까요?') : ('아래 버튼으로 쿠팡·네이버 쇼핑 가격낮은순을 바로 열어 드려요.'), '쿠팡 파트너스 활동의 일환으로 일정액의 수수료를 제공받을 수 있습니다.'],
      message: ''
    };
  }
  function stockEmptyIntent(text) {
    var t = String(text || '');
    if (!/(최저가|찾아|사야|보기|열어|볼까|살까)/.test(t)) return null;
    var m = /(?:최저가|가격|사야|찾아|보기|열어|볼까|살까)/.test(t) ? null : null;
    return null;
  }

  /* ============================================================
   * 3-b) 🧠 소비 원인 코칭 · 🍳 오늘 뭐 먹지
   * ============================================================ */
  function monthRange(offset) {
    var now = new Date(); var y = now.getFullYear(), m = now.getMonth() + offset; var d = new Date(y, m, 1);
    var yy = d.getFullYear(), mm = d.getMonth() + 1; var ld = new Date(yy, mm, 0).getDate();
    return { ym: ymOf(yy, mm), from: ymOf(yy, mm) + '-01', to: ymOf(yy, mm) + '-' + p2(ld), month: mm };
  }

  /* ============================================================
   * 3-a-2) 🔁 고정비·구독 한 항목 조회 — “넷플릭스 얼마야” · “월세 언제 나가?”
   * ============================================================ */
  function fixedPlanQuery(text) {
    var t = String(text || '');
    var listAsk = /(목록|리스트|뭐\s*있|뭐야|뭐지|보여|알려)/.test(t) && /(고정비|구독|정기\s*결제|매달\s*나가는)/.test(t) && !/(지출|내역|썼|소비|통계|비교)/.test(t);
    if (listAsk) {
      var pl = loadFixedPlans();
      if (!pl.length) return { kind: 'answer', icon: '🔁', title: '🔁 고정비·구독 목록', lines: ['아직 등록된 고정비·구독이 없어요. 구독·고정비 탭에서 추가해 주세요.'], focus: { tab: 'subs' } };
      var tot = pl.reduce(function (a2, p2x) { return a2 + (Number(p2x.amount) || 0); }, 0);
      return { kind: 'answer', icon: '🔁', title: '🔁 고정비·구독 ' + pl.length + '개 · ' + won(tot), lines: pl.slice(0, 8).map(function (p2x) { return '· ' + (p2x.title || '고정비') + ' ' + won(p2x.amount) + (p2x.day ? ' (' + p2x.day + '일)' : ''); }), focus: { tab: 'subs' } };
    }
    if (!/(얼마|금액|언제|며칠|납부|나가|나와|냈|있어|뭐야|뭐지)/.test(t)) return null;
    if (/(지출|내역|썼|소비|통계|비교|중에|어느|어디서)/.test(t)) return null;
    var plans = loadFixedPlans();
    var nt = normKey(t);
    var hit = plans.filter(function (p) {
      var k = normKey(p.title || '');
      if (k.length >= 2 && (nt.indexOf(k) >= 0 || (k.length >= 4 && nt.indexOf(k.slice(0, 2) + k.slice(-2)) >= 0))) return true;
      // 낱말 하나만 말해도 찾는다 — "넷플릭스 얼마야" ↔ "넷플릭스·멜론"
      var toks = String(p.title || '').split(/[^가-힣A-Za-z0-9]+/).map(normKey).filter(function (w) { return w.length >= 2; });
      return toks.some(function (w) { return nt.indexOf(w) >= 0; });
    });
    if (!hit.length) return null;
    if (hit.length > 1) return null;
    var p = hit[0];
    var paid = fixedPaidThisMonth(p);
    var lines = ['💰 ' + won(p.amount) + ' · ' + (p.day || '매월') + (paid ? ' · 이번 달 납부 완료 ✅' : ' · 이번 달 납부 전')];
    if (p.memo || p.note) lines.push(String(p.memo || p.note));
    return { kind: 'answer', icon: '🔁', title: '🔁 ' + p.title, lines: lines, focus: { tab: 'subs' } };
  }

  /* ============================================================
   * 3-a-3) 📊 비교 질문 — “지난달이랑 이번 달 중에 언제 더 썼어?” · “식비랑 카페 중 뭐가 더 많아?”
   * ============================================================ */
  function hasBatchim(w) { var s = String(w || '').trim(); if (!s) return false; var c = s.charCodeAt(s.length - 1); if (c < 0xAC00 || c > 0xD7A3) return false; return ((c - 0xAC00) % 28) !== 0; }
  function josaIga(w) { return w + (hasBatchim(w) ? '이' : '가'); }
  function compareQuery(text) {
    var t = String(text || '');
    if (!/(비교|중에|중|보다|vs|VS|어느\s*(?:쪽|게|거)|뭐가\s*더|언제\s*더|어디가\s*더|더\s*(?:많|썼|쓰|나갔|컸|큰)|많아|많지|적어|적지|높아|낮아)/.test(t)) return null;
    if (/(만들어|등록해|추가해|넣어|바꿔|고쳐|지워|지우|삭제|옮겨|해지|적어\s*줘|기록해)/.test(t)) return null;
    var txAll = loadTx();
    var isIncome = /수입|벌었|들어온\s*돈/.test(t);
    function sumOf(list) { return list.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0); }
    function typeOk(x) { var ty = txTypeOf(x); if (isIncome) return ty === '수입'; return (ty === '지출' || ty === '저축·투자'); }
    // 1) 기간 비교
    var periods = [];
    function addPeriod(p) { if (p && !periods.some(function (x) { return x.from === p.from && x.to === p.to; })) periods.push(p); }
    var PER_PAT = [['그제', /그제|그저께/], ['어제', /어제/], ['오늘', /오늘|금일/], ['이번 주', /이번\s*주/], ['지난주', /지난\s*주|지난주|저번\s*주/], ['이번 달', /이번\s*달|이번달|이달|금월|당월/], ['지난달', /지난\s*달|지난달|저번\s*달|저번달|전\s*달|전달/], ['이번 분기', /이번\s*분기/], ['올해', /올해|올\s*해|금년/]];
    var hitsP = [];
    PER_PAT.forEach(function (n) { var m = n[1].exec(t); if (m) hitsP.push({ at: m.index, label: n[0] }); });
    hitsP.sort(function (a, b) { return a.at - b.at; });
    hitsP.forEach(function (h) { addPeriod(parsePeriod(h.label)); });
    if (periods.length < 2) {
      var mm0 = /(\d{1,2})\s*월(?:\s*(\d{1,2})\s*일)?/g; var m1;
      while ((m1 = mm0.exec(t))) { addPeriod(parsePeriod(m1[0])); }
    }
    if (periods.length >= 2) {
      var pA = periods[0], pB = periods[1];
      var listA = txAll.filter(function (x) { return typeOk(x) && txInPeriod(x, pA); });
      var listB = txAll.filter(function (x) { return typeOk(x) && txInPeriod(x, pB); });
      var sA = sumOf(listA), sB = sumOf(listB);
      var diff = Math.abs(sA - sB);
      var lines = [pA.label + ' ' + won(sA) + ' · ' + listA.length + '건', pB.label + ' ' + won(sB) + ' · ' + listB.length + '건'];
      lines.push(sA === sB ? ('둘이 똑같아요 (' + won(sA) + ').') : (josaIga(sA > sB ? pA.label : pB.label) + ' ' + won(diff) + ' 더 ' + (isIncome ? '벌었어요' : '썼어요') + '.'));
      return { kind: 'answer', icon: '📊', title: '📊 ' + pA.label + ' vs ' + pB.label + (isIncome ? ' 수입 비교' : ' 지출 비교'), lines: lines, focus: { tab: 'ledger' } };
    }
    // 2) 카테고리 비교 — 문장에서 카테고리 두 개를 뽑는다
    var catHits = [];
    function addCat(c) { if (c && catHits.indexOf(c) < 0) catHits.push(c); }
    var chunks = t.split(/\s*(?:이랑|랑|와|과|하고|vs\.?|VS|중에서|중에|중|보다|,|\/)\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
    chunks.forEach(function (c) { addCat(findCategoryInText(c)); });
    if (catHits.length < 2) {
      for (var i = 0; i < CAT_SYN.length && catHits.length < 2; i++) {
        for (var j = 0; j < CAT_SYN[i][1].length; j++) {
          var w = CAT_SYN[i][1][j];
          if (w && w.length >= 2 && t.indexOf(w) >= 0) { addCat(CAT_SYN[i][0]); break; }
        }
      }
    }
    if (catHits.length >= 2) {
      var cA = catHits[0], cB = catHits[1];
      var per = parsePeriod(t) || { label: '이번 달', from: todayIso().slice(0, 7) + '-01', to: todayIso() };
      var lA = txAll.filter(function (x) { return typeOk(x) && txInPeriod(x, per) && String(x.category || '') === cA; });
      var lB = txAll.filter(function (x) { return typeOk(x) && txInPeriod(x, per) && String(x.category || '') === cB; });
      var a = sumOf(lA), b = sumOf(lB);
      var lines2 = [cA + ' ' + won(a) + ' · ' + lA.length + '건', cB + ' ' + won(b) + ' · ' + lB.length + '건'];
      lines2.push(a === b ? ('둘이 똑같아요 (' + won(a) + ').') : (josaIga(a > b ? cA : cB) + ' ' + won(Math.abs(a - b)) + ' 더 많아요.'));
      return { kind: 'answer', icon: '📊', title: '📊 ' + cA + ' vs ' + cB + ' · ' + per.label + ' 비교', lines: lines2, focus: { tab: 'ledger' } };
    }
    return null;
  }

  function coachQuery(text) {
    var t = String(text || '');
    if (!/(어디서|어디에|뭐에|무엇에)\s*(많이|제일|가장|주로)|낭비|절약|아껴|줄여|왜\s*돈|돈이\s*많이|많이\s*나갔|많이\s*썼|과소비|새는\s*돈|왜\s*이렇게/.test(t)) return null;
    var tx = loadTx(); var cur = monthRange(0), prev = monthRange(-1);
    function sum(list) { var s = 0; list.forEach(function (x) { s += Number(x.amount) || 0; }); return s; }
    var curTx = tx.filter(function (x) { return txTypeOf(x) === '지출' && String(x.date || '') >= cur.from && String(x.date || '') <= cur.to; });
    var prevTx = tx.filter(function (x) { return txTypeOf(x) === '지출' && String(x.date || '') >= prev.from && String(x.date || '') <= prev.to; });
    var curSum = sum(curTx), prevSum = sum(prevTx);
    if (!curTx.length && !prevTx.length) return { kind: 'answer', icon: '🧠', title: '🧠 소비 원인 코칭', lines: ['아직 기록이 없어요. 며칠 써 보면 어디서 많이 쓰는지 짚어 드릴게요.'], focus: { tab: 'ledger' } };
    function byKey(list, fn) { var m = {}; list.forEach(function (x) { var k = fn(x); m[k] = (m[k] || 0) + (Number(x.amount) || 0); }); return m; }
    var curCat = byKey(curTx, function (x) { return String(x.category || '기타'); });
    var prevCat = byKey(prevTx, function (x) { return String(x.category || '기타'); });
    var cats = {}; Object.keys(curCat).forEach(function (k) { cats[k] = 1; }); Object.keys(prevCat).forEach(function (k) { cats[k] = 1; });
    var inc = Object.keys(cats).map(function (k) { return { k: k, d: (curCat[k] || 0) - (prevCat[k] || 0), cur: curCat[k] || 0, prev: prevCat[k] || 0 }; })
      .filter(function (x) { return x.d > 0; }).sort(function (a, b) { return b.d - a.d; });
    var lines = [];
    lines.push('이번 달 지출 ' + won(curSum) + ' · 지난달(' + prev.month + '월) ' + won(prevSum) + (curSum > prevSum ? ' · ' + won(curSum - prevSum) + ' 더 썼어요' : (curSum < prevSum ? ' · ' + won(prevSum - curSum) + ' 덜 썼어요' : ' · 같아요')));
    var top = inc.slice(0, 2);
    if (top.length) {
      top.forEach(function (x, i) {
        lines.push((i + 1) + '. ' + x.k + ' ' + won(x.cur) + ' — ' + (x.prev ? ('지난달보다 ' + won(x.d) + ' 늘었어요') : ('지난달엔 없다가 ' + won(x.cur) + ' 새로 썼어요')));
      });
    } else lines.push('지난달보다 늘어난 카테고리가 없어요. 👍');
    var curMer = byKey(curTx, function (x) { return String(x.title || '').slice(0, 14); });
    var topMer = Object.keys(curMer).map(function (k) { return { k: k, v: curMer[k] }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 3);
    if (topMer.length) lines.push('가맹점: ' + topMer.map(function (m) { return m.k + ' ' + won(m.v); }).join(' · '));
    var coach = top.length
      ? (top[0].k + '이(가) ' + won(top[0].d) + ' 늘었어요 — 다음 달 ' + top[0].k + ' 예산을 10% 줄이면 월 ' + won(Math.round(top[0].cur * 0.1)) + '을 아낄 수 있어요.')
      : '이번 달은 지난달보다 아낀 달이에요 — 이 흐름 그대로 유지해 봐요!';
    lines.push('💡 ' + coach);
    return { kind: 'answer', icon: '🧠', title: '🧠 소비 원인 코칭 · ' + cur.month + '월 vs ' + prev.month + '월', lines: lines, focus: { tab: 'ledger' } };
  }
  function dinnerQuery(text) {
    var t = String(text || '');
    if (!/(저녁|점심|한\s*끼|뭐\s*먹|뭐먹|메뉴|반찬)/.test(t)) return null;
    if (!/(뭐|추천|먹지|먹을|메뉴|알려|있어|골라|뭐가\s*좋)/.test(t)) return null;
    var dn = dinnerSuggest();
    if (!dn) return { kind: 'answer', icon: '🍳', title: '🍳 오늘 메뉴 추천', lines: ['냉장고에 등록된 재료가 없어요. 냉장·식재료 탭에 재료를 넣어 두시면 맞춤 메뉴를 짚어 드릴게요.'], focus: { tab: 'fridge' } };
    var lines = dn.menus.map(function (m, i) { return (i + 1) + '. ' + m.menu + ' (' + m.why + ' 활용)'; });
    if (dn.urgent.length) lines.push('⏰ 먼저 쓰면 좋은 재료: ' + dn.urgent.join(', '));
    lines.push('다 먹은 재료는 냉장고 탭에서 “다 먹었어”라고 말해 주세요.');
    return { kind: 'answer', icon: '🍳', title: '🍳 오늘 메뉴 추천 — 냉장고 임박 재료 우선', lines: lines, focus: { tab: 'fridge' } };
  }

  /* ============================================================
   * 4) 수정·삭제 (가계부·냉장고·약)
   * ============================================================ */
  /** 문장에서 날짜 지정(“12월 25일”, “어제”, “지난주 화요일”, “20일”, “2026-12-25”)을 뽑는다 */
  function extractTargetDate(text) {
    var q = String(text || '');
    var tm = /(오늘|어제|그저께|그제|엊그제)/.exec(q);
    if (tm) return addIso(todayIso(), tm[1] === '오늘' ? 0 : ((tm[1] === '어제') ? -1 : -2));
    var dm = /(\d{4})\s*[-년./]\s*(\d{1,2})\s*[-월./]\s*(\d{1,2})/.exec(q);
    if (dm) return dm[1] + '-' + p2(dm[2]) + '-' + p2(dm[3]);
    if (/\d{1,2}\s*월\s*\d{1,2}\s*일|(?:지난|이번|다음)\s*주\s*(?:월|화|수|목|금|토|일)\s*요일?|\d{1,2}\s*[\/.]\s*\d{1,2}/.test(q)) {
      var dd = parseDateText(q, {}); if (dd) return dd;
    }
    var wk = weekdayIso(q); if (wk) return wk;
    var bd = bareDayIso(q); if (bd) return bd;
    return '';
  }
  function dateLabelOf(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); if (!m) return String(iso || ''); return Number(m[2]) + '월 ' + Number(m[3]) + '일'; }
  function stripDateExpr(q) {
    return String(q || '')
      .replace(/(\d{4})\s*[-년./]\s*(\d{1,2})\s*[-월./]\s*(\d{1,2})\s*(?:일|날)?\s*(?:기록|내역|지출|결제)?\s*(?:중|에서|에|께|의)?/g, ' ')
      .replace(/\d{1,2}\s*월\s*\d{1,2}\s*일\s*(?:날)?\s*(?:기록|내역|지출|결제)?\s*(?:중|에서|에|께|의)?/g, ' ')
      .replace(/(?:지난|이번|다음)\s*주(?:간)?\s*(?:월|화|수|목|금|토|일)\s*(?:요일|욜)\s*(?:날)?\s*(?:기록|내역|지출|결제)?\s*(?:중|에서|에)?/g, ' ')
      .replace(/(?:지난|이번|다음)\s*(?:월|화|수|목|금|토|일)\s*(?:요일|욜)\s*(?:날)?\s*(?:기록|내역|지출|결제)?\s*(?:중|에서|에)?/g, ' ')
      .replace(/(?:지난|이번|다음)\s*주말\s*(?:기록|내역|지출|결제)?\s*(?:중|에서|에)?/g, ' ')
      .replace(/\d{1,2}\s*일\s*(?:날)?\s*(?:기록|내역|지출|결제)?\s*(?:중|에서|에|께|의)?/g, ' ')
      .replace(/(?:그저께|그제|엊그제|오늘|어제)\s*(?:기록|내역|지출|결제)?\s*(?:중|에서|에)?/g, ' ')
      .replace(/\d{1,2}\s*[\/.]\s*\d{1,2}\s*(?:기록|내역)?\s*(?:중|에서|에)?/g, ' ')
      .replace(/(?:부터|까지)\s*(?:기록|내역|지출|결제)?\s*(?:중|에서|에)?/g, ' ');
  }
  function findTxMatches(text) {
    var tx = loadTx();
    var qRaw = String(text || '');
    var dateIso = '';
    try { dateIso = extractTargetDate(qRaw); } catch (eD0) {}
    var q = dateIso ? stripDateExpr(qRaw) : qRaw;
    // 키워드: 조사/동사/수식어를 걷어낸 가게 이름 추출
    var cand = '';
    var m = /(?:방금|아까|직전|최근|마지막)\s*(?:에\s*)?(?:적은|기록한|쓴|입력한)?\s*(?:거|것|기록|내역)?\s*([가-힣A-Za-z0-9]{2,14})?\s*(?:을|를|이|가|은|는)?\s*(?:지워|지우|삭제|취소|없애|바꿔|고쳐|수정|변경)/.exec(q);
    if (m && m[1]) cand = m[1];
    if (!cand) {
      var m2 = /([가-힣A-Za-z0-9]{2,14}?)\s*(?:기록|내역|지출|결제)?\s*(?:을|를|이|가|은|는)?\s*(?:지워|지우|삭제|취소|없애|바꿔|고쳐|수정|변경)/.exec(q);
      if (m2) cand = m2[1];
    }
    var stop = /^(방금|아까|직전|최근|마지막|거|것|기록|내역|그거|그것|이거|저거|오늘|어제|지난|지난달|이번달|금액|카테고리|결제|수단|날짜|내용|메모|기록을|그|이|저|전부|모두|다|전체|모든|항목|지출|이번|지난주|적은|쓴)$/;
    if (cand && stop.test(cand)) cand = '';
    // 🧹 “오늘 적은 스타벅스 다 지워 줘”처럼 일괄 삭제 표현(전부·모두·다)이 섞여도 가게·항목 이름만 뽑는다
    if (!cand) {
      var qTokens = q.replace(/(?:지워|지우|삭제|취소|없애|제거|해지)\s*(?:해\s*줘|해줘|줘|줘요|주세요|버려|버려요)?\s*\??\s*$/g, ' ').split(/\s+/).filter(Boolean);
      var dropTok = /^(?:전부|모두|전체|모든|모조리|싹|다|좀|줘|줘요|주세요|적은|기록한|쓴|입력한|방금|아까|직전|최근|마지막|거|것|기록|내역|지출|결제|항목|날짜|일자|중|에서|에|을|를|이|가|은|는|의|해|삭제|지워|지우|취소|없애|해지|버려)$/;
      var kept = qTokens.filter(function (w) { return w && !dropTok.test(w) && !dropTok.test(w.replace(/(?:을|를|이|가|은|는|의|에서|에)$/, '')); })
        .map(function (w) { return w.replace(/(?:을|를|이|가|은|는|의|에서|에)$/, ''); }).filter(function (w) { return w && !dropTok.test(w); });
      var qClean = kept.join(' ').trim();
      if (qClean && qClean.indexOf(' ') < 0 && qClean.length >= 2 && qClean.length <= 16 && !stop.test(qClean)) cand = qClean;
    }
    var amt = parseWon(q);
    var per = parsePeriod(q);
    var list = tx.slice();
    if (dateIso) list = list.filter(function (x) { return String(x.date || '').slice(0, 10) === dateIso; });
    else if (per && !(/방금|아까|직전|최근|마지막/.test(q))) list = list.filter(function (x) { return txInPeriod(x, per); });
    if (cand) {
      var cl = cand.toLowerCase();
      var hit = list.filter(function (x) { return String(x.title || '').toLowerCase().indexOf(cl) >= 0 || String(x.note || '').toLowerCase().indexOf(cl) >= 0; });
      if (hit.length) list = hit; else if (!amt) return { list: [], cand: cand, amt: amt, per: per, dateIso: dateIso };
    }
    if (amt) list = list.filter(function (x) { return Number(x.amount) === amt; });
    list.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)); });
    return { list: list, cand: cand, amt: amt, per: per, dateIso: dateIso };
  }

  function txEditFields(text) {
    // 값 추출
    var t = String(text || '');
    var out = { field: '', value: '' };
    var amt = 0;
    var amSet = /(?:금액|값|가격)?\s*(?:을|를)?\s*(\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?\s*원|[영일이삼사오육칠팔구십백천만]{2,}\s*원)\s*(?:으로|로)\s*(?:바꿔|고쳐|수정|변경|해)/.exec(t) || /(\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?\s*원)\s*(?:이야|야|이야\s*$)/.exec(t);
    if (amSet) { amt = parseWon(amSet[1]); if (amt > 0) { out.field = 'amount'; out.value = String(amt); return out; } }
    var corr = /([0-9][0-9,]*(?:\.[0-9]+)?\s*(?:만|천|백)?\s*원)\s*(?:아니라|아니고|말고|아니야|아니)\s*([0-9][0-9,]*(?:\.[0-9]+)?\s*(?:만|천|백)?\s*원)/.exec(t);
    if (corr) { var nv = parseWon(corr[2]); if (nv > 0) { out.field = 'amount'; out.value = String(nv); return out; } }
    // 카테고리
    var cat = '';
    var catM = /(?:카테고리|분류|항목)\s*(?:을|를|은|는)?\s*([가-힣A-Za-z·\s]{2,14}?)(?:으로|로)\s*(?:바꿔|고쳐|수정|변경|해)/.exec(t);
    if (catM) cat = findCategoryInText(catM[1]) || findCategoryInText(t);
    if (!cat && /(?:카테고리|분류)\s*(?:을|를)?\s*(?:바꿔|고쳐|수정)/.test(t)) cat = findCategoryInText(t.replace(/카테고리|분류|바꿔|고쳐|주|줘|해/g, ' '));
    if (!cat && /(?:으로|로)\s*(?:바꿔|고쳐|수정|변경)/.test(t)) {
      // "식비로 바꿔 줘" 처럼 카테고리 낱말만 있는 경우
      var seg = /([가-힣A-Za-z·]{2,12}?)\s*(?:으로|로)\s*(?:바꿔|고쳐|수정|변경)/.exec(t);
      if (seg && !methodInText(seg[1]) && !whoInText(seg[1]) && !/(카드|현금|이체|페이|은희|원준)/.test(seg[1])) {
        var c2 = findCategoryInText(seg[1]); if (c2) cat = c2;
      }
    }
    if (cat) { out.field = 'category'; out.value = cat; return out; }
    // 결제수단
    var meth = methodInText(t);
    if (meth && /(?:결제\s*수단|결제|카드|수단|로|으로)?.*(?:바꿔|고쳐|수정|변경|해)/.test(t)) { out.field = 'method'; out.value = meth; var cnM = /([가-힣A-Za-z]{2,8}카드)/.exec(t); out.cardName = (cnM && !/^(?:신용|체크)카드$/.test(cnM[1])) ? cnM[1] : ''; return out; }
    // 결제자
    var who = whoInText(t);
    if (who && /(?:결제자|낸\s*사람|누가|이름)?.*(?:으로|가|이|로)?\s*(?:바꿔|고쳐|수정|변경)/.test(t)) { out.field = 'who'; out.value = who; return out; }
    // 날짜
    var d = parseDateText(t, { rollover: false });
    if (d && /(?:날짜|일자|날|언제)?.*(?:으로|로)?\s*(?:바꿔|고쳐|수정|변경)/.test(t)) { out.field = 'date'; out.value = d; return out; }
    // 내용/제목
    var ttl = /(?:내용|제목|이름)\s*(?:을|를|은|는)?\s*([^\s].{1,30}?)(?:으로|로)\s*(?:바꿔|고쳐|수정|변경)/.exec(t);
    if (ttl) { out.field = 'title'; out.value = String(ttl[1]).trim(); return out; }
    // 메모 추가
    var note = /메모\s*(?:에|에다|에\s*)?(.{1,40}?)\s*(?:추가|넣어|적어|쓰고|붙여)\s*(?:줘|줘요|주세요)?/.exec(t) || /메모로\s*(.{1,40}?)\s*(?:해|바꿔|고쳐)/.exec(t);
    if (note) { out.field = 'noteAdd'; out.value = String(note[1]).trim(); return out; }
    return out;
  }


  /** 🗓️ 날짜 이동 — “12월 23일 스타벅스 25일로 옮겨 줘” · “어제 이마트 오늘로 옮겨 줘” */
  function tryMoveDate(text) {
    var t = String(text || '');
    if (!/(옮겨|옮기|미뤄|당겨|날짜\s*(?:를|를요)?\s*(?:바꿔|바꾸|변경|수정)|일자\s*(?:를|를요)?\s*(?:바꿔|바꾸|변경|수정))/.test(t)) return null;
    // 1) 새 날짜 — “…로/으로 옮겨·바꿔” 바로 앞의 날짜 표현
    var toRe = /(?:(\d{4})\s*[-년./]\s*(\d{1,2})\s*[-월./]\s*(\d{1,2})\s*일?|(\d{1,2})\s*월\s*(\d{1,2})\s*일|(\d{1,2})\s*[\/.]\s*(\d{1,2})|(\d{1,2})\s*일|(오늘|어제|그저께|그제|엊그제|내일|모레))\s*(?:로|으로)?\s*(?:옮겨|옮기|바꿔|바꾸|고쳐|수정|변경|미뤄|당겨)/;
    var m = toRe.exec(t);
    if (!m) return null;
    var before = t.slice(0, m.index).trim();
    var after = t.slice(m.index + m[0].length).trim();
    var rest = (before + ' ' + after).replace(/\s+/g, ' ').trim();
    // 2) 원래 날짜(있으면) — 남은 문장에서 첫 날짜 표현
    var fromIso = '';
    var fromRe = /(\d{4})\s*[-년./]\s*(\d{1,2})\s*[-월./]\s*(\d{1,2})\s*일?|(\d{1,2})\s*월\s*(\d{1,2})\s*일|(오늘|어제|그저께|그제|엊그제|내일|모레)|(지난|이번|다음)\s*주\s*(월|화|수|목|금|토|일)\s*요일?|(\d{1,2})\s*[\/.]\s*(\d{1,2})/;
    var fm = fromRe.exec(rest);
    if (fm) {
      fromIso = parseDateText(fm[0], {});
      rest = (rest.slice(0, fm.index) + ' ' + rest.slice(fm.index + fm[0].length)).replace(/\s+/g, ' ').trim();
    }
    // 3) 새 날짜 확정 — “25일” 처럼 일(日)만 있으면 원래 날짜(없으면 오늘)의 달 기준, 지났으면 다음 달
    var toIso = '';
    var baseIso = fromIso || todayIso();
    if (m[1]) toIso = m[1] + '-' + p2(m[2]) + '-' + p2(m[3]);
    else if (m[4]) toIso = parseDateText(m[4] + '월 ' + m[5] + '일', {});
    else if (m[6]) toIso = parseDateText(m[6] + '/' + m[7], {});
    else if (m[8]) {
      var bd = dateOf(baseIso); var day = Number(m[8]);
      if (bd && day >= 1 && day <= 31) {
        var cand = new Date(bd.getFullYear(), bd.getMonth(), day, 12, 0, 0);
        if (cand < bd) cand = new Date(bd.getFullYear(), bd.getMonth() + 1, day, 12, 0, 0);
        toIso = isoOf(cand);
      }
    } else if (m[9]) toIso = parseDateText(m[9], {});
    if (!toIso) return null;
    if (fromIso && fromIso === toIso) return null;
    // 4) 옮길 내역 찾기 — 원래 날짜(있으면) 기준, 없으면 전체에서 최근 일치
    var titleKey = rest.replace(/(?:기록|내역|지출|결제|항목|거|것|을|를|이|가|은|는|에|에서|중|날짜|일자|로|으로|좀|줘|줘요|주세요)/g, ' ').replace(/\s+/g, ' ').trim();
    if (/^\d+$/.test(titleKey)) titleKey = '';
    var amt = parseWon(rest);
    var pool = loadTx();
    if (fromIso) pool = pool.filter(function (x) { return String(x.date || '').slice(0, 10) === fromIso; });
    var hit = pool;
    if (titleKey) {
      var tk = titleKey.toLowerCase();
      var byTitle = pool.filter(function (x) { return String(x.title || '').toLowerCase().indexOf(tk) >= 0 || String(x.note || '').toLowerCase().indexOf(tk) >= 0; });
      if (byTitle.length) hit = byTitle;
      else if (!amt) return { kind: 'delete', target: 'tx', items: [], cand: titleKey, dateIso: fromIso, missing: true, moveDate: true, toIso: toIso };
    }
    if (amt) { var byAmt = hit.filter(function (x) { return Number(x.amount) === amt; }); if (byAmt.length) hit = byAmt; }
    if (!hit.length) return null;
    hit = hit.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)); });
    var target = hit[0];
    return { kind: 'edit', target: 'tx', items: [target], field: 'date', value: toIso, moveFrom: fromIso || String(target.date || '').slice(0, 10), fromTitle: target.title, label: '날짜' };
  }

  function tryEdit(text) {
    var t = String(text || '');
    // 🗓️ 날짜 이동(“12월 23일 스타벅스 25일로 옮겨 줘”)을 먼저 본다
    var mv = null; try { mv = tryMoveDate(t); } catch (eMv) {}
    if (mv) return mv;
    var editVerb = /(바꿔|바꾸|고쳐|고치|수정|변경|바꿔\s*줘|고쳐\s*줘|고쳐줘|추가해|넣어\s*줘|메모|옮겨|옮기|미뤄|미루|당겨|당기)/.test(t);
    if (!editVerb) return null;
    // 1) 냉장고 유통기한 수정 — "우유 유통기한 1월 5일로 바꿔 줘" / "두부 소비기한 바꿔"
    var fridgeExp = /(?:유통\s*기한|소비\s*기한|기한|날짜)\s*(?:을|를|은|는)?\s*(.*?)(?:으로|로)?\s*(?:바꿔|고쳐|수정|변경)/.exec(t);
    if (fridgeExp && /(유통\s*기한|소비\s*기한)/.test(t) && loadFridge().length) {
      var fdate = parseDateText(t, { rollover: true });
      var fr = loadFridge();
      var target = fr.filter(function (it) { return normKey(t).indexOf(normKey(it.name)) >= 0 || (normKey(it.name).length >= 2 && normKey(t).indexOf(normKey(it.name).slice(0, 2)) >= 0); })[0];
      if (!target) { var lc = getLastCtx() || {}; if (lc.kind === 'fridge' && lc.id) target = fr.filter(function (it) { return it.id === lc.id; })[0]; }
      if (target && fdate) return { kind: 'edit', target: 'fridge', item: target, field: 'expiry', value: fdate, label: '유통기한' };
      if (target && !fdate) return null;
    }
    // 2) 약 복용시간·메모 수정 — "비타민D 시간 8시로 바꿔 줘" · "비타민D 저녁 7시로 바꿔"
    var medTime = /(?:복용\s*)?시간\s*(?:을|를|은|는)?\s*(.{1,20}?)\s*(?:으로|로)?\s*(?:바꿔|고쳐|수정|변경|옮겨|옮기|미뤄|미루|당겨)/.exec(t);
    if (!medTime && loadMed().length && /(\d{1,2})\s*시/.test(t) && /(바꿔|고쳐|수정|변경|옮겨|옮기)/.test(t) && loadMed().some(function (m) { var nk = normKey(m.name); return nk.length >= 2 && normKey(t).indexOf(nk) >= 0; })) {
      medTime = [t, t];
    }
    if (medTime && loadMed().length) {
      var medKw = /^(.{1,10}?)\s*(?:복용\s*)?시간/.exec(t) || /^(.{1,10}?)\s*(?:아침|점심|저녁|밤|낮|새벽)?\s*\d{1,2}\s*시/.exec(t);
      var mkwKey = medKw ? normKey(medKw[1]) : '';
      var mtarget = loadMed().filter(function (m) { return normKey(t).indexOf(normKey(m.name)) >= 0; })[0];
      if (!mtarget && mkwKey) mtarget = loadMed().filter(function (m) { return normKey(m.name).indexOf(mkwKey) >= 0 || mkwKey.indexOf(normKey(m.name)) >= 0 || normKey(m.name).slice(0, 2) === mkwKey.slice(0, 2); })[0];
      if (!mtarget) mtarget = loadMed().filter(function (m) { var nk = normKey(m.name); return nk.length >= 2 && normKey(t).indexOf(nk.slice(0, 2)) >= 0; })[0];
      if (mtarget) {
        var tm = /(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분?)?/.exec((medTime[1] || '') + ' ' + t);
        if (tm) {
          var hh = Number(tm[1]);
          if (/오후|저녁|밤/.test(t) && hh < 12) hh += 12;
          if (/아침/.test(t) && hh === 12) hh = 0;
          var mi = Number(tm[2] || 0);
          return { kind: 'edit', target: 'med', item: mtarget, field: 'times', value: p2(hh) + ':' + p2(mi), label: '복용 시간' };
        }
        return null;
      }
      // 여러 약 중 어느 약인지 모르면 1탭 선택으로 묻는다
      if (!mtarget && /시간/.test(t) && loadMed().length) {
        var mtm2 = /(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분?)?/.exec((medTime[1] || '') + ' ' + t);
        if (mtm2) {
          var hh2 = Number(mtm2[1]);
          if (/오후|저녁|밤/.test(t) && hh2 < 12) hh2 += 12;
          if (/아침/.test(t) && hh2 === 12) hh2 = 0;
          var val2 = p2(hh2) + ':' + p2(Number(mtm2[2] || 0));
          return { kind: 'clarify', icon: '💊', why: 'med-time', title: '💊 어느 약의 복용 시간을 바꿀까요?',
            lines: ['‘' + val2 + '’(으)로 바꿀 약을 골라 주세요.'],
            options: loadMed().map(function (m) { return { key: 'med', label: m.name + (m.owner ? ' (' + m.owner + ')' : ''), value: m.id }; }),
            value: val2, after: 'med-time', then: t };
        }
      }
    }
    // 3) 가계부 기록 수정
    var fx = txEditFields(t);
    if (!fx.field) {
      // 🧐 ‘스타벅스 바꿔 줘’처럼 무엇을 바꿀지 말하지 않았으면 → 내역 고르기(1건이면 바로 수정 창)로 안내한다
      var mtNo = null; try { mtNo = findTxMatches(t); } catch (eMn) {}
      if (mtNo && mtNo.cand && mtNo.list && mtNo.list.length) {
        if (mtNo.list.length > 1) return { kind: 'pick-tx', action: 'edit-ask', items: mtNo.list.slice(0, 4), total: mtNo.list.length, cand: mtNo.cand };
        return { kind: 'edit-ask', items: [mtNo.list[0]], cand: mtNo.cand };
      }
      return null;
    }
    if (fx.field === 'who' || fx.field === 'category' || fx.field === 'method' || fx.field === 'noteAdd' || fx.field === 'title') {
      // 방금 거/아까 거 형태는 기존 앱 명령(last_edit)이 더 확실하니 양보
      if (/(방금|아까|직전)\s*(?:거|그거|것|기록)/.test(t) && (fx.field === 'who' || fx.field === 'amount') && !/(적은|쓴)\s*[가-힣A-Za-z0-9]{2,}/.test(t)) return null;
    }
    var mt = findTxMatches(t);
    var list = mt.list;
    var named = !!mt.cand;
    // 🗣️ 대화체(“방금 적은 스타벅스 롯데카드로 바꿔 줘”) — 값 표현 뒤에 가게 이름이 오면 대상을 못 찾으므로 문장 속 실제 기록 제목으로 다시 찾는다
    if (!list.length) {
      var dateF = mt.dateIso || '';
      var byTitle = loadTx().filter(function (x) {
        if (dateF && String(x.date || '').slice(0, 10) !== dateF) return false;
        var first = String(x.title || '').split(/\s+/)[0];
        return first.length >= 2 && t.indexOf(first) >= 0;
      });
      byTitle.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)); });
      if (byTitle.length) { list = byTitle; named = true; mt = { list: list, cand: String(byTitle[0].title || '').split(/\s+/)[0], amt: mt.amt, per: mt.per, dateIso: dateF }; }
    }
    // "거기/그거/방금" 지시어 → 마지막 항목
    var lastCtx = getLastCtx();
    if (!list.length || (!named && /(방금|아까|직전|거기|그거|그\s*거)/.test(t))) {
      if (lastCtx && lastCtx.kind === 'tx' && lastCtx.id) {
        var byId = loadTx().filter(function (x) { return x.id === lastCtx.id; });
        if (byId.length) list = byId;
      } else if (/(방금|아까|직전)/.test(t)) {
        try { var li = window.WooriTxUtil && WooriTxUtil.lastSavedInfo ? WooriTxUtil.lastSavedInfo() : null; if (li) { var bt = loadTx().filter(function (x) { return x.id === li.id; }); if (bt.length) list = bt; } } catch (e) {}
      }
    }
    if (!list.length) return null;
    // 지시어(방금/거기/그거)만 있고 새 가게 이름이 없으면 최신 1건
    if (/(방금|아까|직전|거기|그거)/.test(t) && list.length > 1) list = list.slice(0, 1);
    // 🧐 같은 이름이 여러 건인데 “전부/모두”가 아니면 임의로 고치지 않고 1탭 선택 버튼으로 묻는다
    var wildEdit = /(전부|모두|전체|모든)\s*(?:바꿔|고쳐|수정|변경|옮겨)/.test(t);
    if (list.length > 1 && !wildEdit) {
      return { kind: 'pick-tx', action: 'edit', items: list.slice(0, 4), total: list.length, cand: (mt && mt.cand) || String(list[0].title || ''), field: fx.field, value: fx.value, cardName: fx.cardName || '' };
    }
    if (list.length > 5) list = list.slice(0, 5);
    return { kind: 'edit', target: 'tx', items: list, field: fx.field, value: fx.value, cardName: fx.cardName || '' };
  }

  function tryDelete(text) {
    var t = String(text || '');
    var delVerb = /(지워|지우|삭제|없애|빼\s*줘|뺄래|빼줘|지워\s*줘|지워줘|제거|취소해\s*줘|취소해줘|취소\s*줘|해지)/.test(t);
    var undoLike = /(되돌려|되돌리|원복|원래대로|돌려|되돌려\s*줘|실행\s*취소|방금\s*거\s*취소|방금\s*취소|아까\s*거\s*취소)/.test(t);
    if (!delVerb && !undoLike) return null;
    if (undoLike) return null; // undo 는 별도 처리
    // 냉장고 품목 빼기 — 냉장고에서 우유 빼 줘 / 우유 다 먹었어 빼 줘
    if (/(냉장고|냉동|팬트리)/.test(t) && /(빼|지워|삭제|없애|제거)/.test(t)) {
      var fr = loadFridge();
      var hit = fr.filter(function (it) { return normKey(t).indexOf(normKey(it.name)) >= 0 && normKey(it.name).length >= 2; })[0];
      if (!hit) hit = fr.filter(function (it) { var nk = normKey(it.name); return nk.length >= 2 && normKey(t).indexOf(nk.slice(0, 2)) >= 0; })[0];
      if (hit) return { kind: 'delete', target: 'fridge', item: hit };
      return { kind: 'delete', target: 'fridge', item: null, missing: true, cand: '냉장고 품목' };
    }
    // 💊 약·영양제 삭제 — “비타민D 삭제해 줘”
    if (/(약|영양제|비타민|유산균|엽산|오메가|약통)/.test(t) && loadMed().length) {
      var medsD = loadMed();
      var mhit = medsD.filter(function (m) { return normKey(t).indexOf(normKey(m.name)) >= 0 && normKey(m.name).length >= 2; })[0];
      if (!mhit) mhit = medsD.filter(function (m) { var nk = normKey(m.name); return nk.length >= 2 && normKey(t).indexOf(nk.slice(0, 2)) >= 0; })[0];
      if (mhit) return { kind: 'delete', target: 'med', item: mhit };
    }
    // 🔁 구독·고정비 해지/삭제 — “넷플릭스 구독 해지해 줘”
    if (/(구독|고정비|멤버십|정기\s*결제|해지)/.test(t)) {
      var subHit = null;
      var fplans = loadFixedPlans();
      for (var si = 0; si < fplans.length && !subHit; si++) {
        var fk = normKey(fplans[si].title);
        if (fk.length >= 2 && (normKey(t).indexOf(fk) >= 0 || (fk.length >= 4 && normKey(t).indexOf(fk.slice(0, 2)) >= 0))) subHit = { store: 'fplan', id: fplans[si].id, key: fplans[si].id, title: fplans[si].title, amount: fplans[si].amount };
      }
      if (!subHit) {
        var sns = readPrefix('subnote_');
        for (var ni = 0; ni < sns.length && !subHit; ni++) {
          var nt = normKey(sns[ni].obj.title || '');
          if (nt.length >= 2 && normKey(t).indexOf(nt) >= 0) subHit = { store: 'subnote', id: sns[ni].obj.id || sns[ni].key, key: sns[ni].key, title: sns[ni].obj.title || '' };
        }
      }
      if (subHit) return { kind: 'delete', target: 'sub', item: subHit, text: t };
    }
    // 가계부 기록 삭제
    var mt = findTxMatches(t);
    var named = !!mt.cand;
    var hasAmt = mt.amt > 0;
    var hasPer = !!mt.per;
    var list = mt.list;
    var lastCtx = getLastCtx();
    if (!named && !hasAmt && !hasPer && !mt.dateIso) {
      // 이름 없이 "방금 거 지워" → 기존 앱 명령 undo_last 에 양보
      return null;
    }
    if (!list.length && named && mt.dateIso) return { kind: 'delete', target: 'tx', items: [], cand: mt.cand, dateIso: mt.dateIso, missing: true };
    if (!list.length && mt.dateIso && !named && !hasAmt) return { kind: 'delete', target: 'tx', items: [], cand: '', dateIso: mt.dateIso, missing: true };
    if (!list.length && (named || hasAmt)) return null;
    if (!list.length && lastCtx && lastCtx.kind === 'tx' && lastCtx.id) {
      list = loadTx().filter(function (x) { return x.id === lastCtx.id; });
    }
    if (!list.length) return null;
    // 🗑️ “전부/모두/다” 일괄 삭제는 바로 지우지 않고 감자 말풍선에서 먼저 확인한다
    var wildBulk = /(전부|모두|전체|모든|모조리|싹|다\s*(?:지워|지우|삭제|없애|빼|해지)|다\s*$)/.test(t);
    if (wildBulk) {
      return { kind: 'delete-confirm', target: 'tx', items: list.slice(0, 50), cand: mt.cand, dateIso: mt.dateIso || '', wild: true };
    }
    // 🧐 같은 이름이 여러 건이면 임의로 최신 1건만 지우지 않고 1탭 선택 버튼으로 묻는다
    if (list.length > 1) {
      return { kind: 'pick-tx', action: 'delete', items: list.slice(0, 4), total: list.length, cand: mt.cand || String(list[0].title || ''), dateIso: mt.dateIso || '' };
    }
    return { kind: 'delete', target: 'tx', items: list.slice(0, 5), cand: mt.cand, dateIso: mt.dateIso || '' };
  }

  /* ============================================================
   * 5) 영수증 유통기한 일괄 채우기 — "우유 1월 5일, 두부 12월 30일"
   * ============================================================ */
  function parseExpiryFill(text, targets) {
    var t = String(text || '');
    var list = targets || pendingExpiry();
    var pool = list.length ? list : loadFridge();
    var segs = t.split(/[,，;·\n]|그리고|하고|및/).map(function (s) { return s.trim(); }).filter(Boolean);
    var out = [];
    segs.forEach(function (seg) {
      var d = parseDateText(seg, { rollover: true });
      if (!d) return;
      var rest = seg.replace(/\d{4}\s*[-년./]\s*\d{1,2}\s*[-월./]\s*\d{1,2}\s*일?/, '').replace(/\d{1,2}\s*월\s*\d{1,2}\s*일?/, '').replace(/(?:유통\s*기한|소비\s*기한|기한|까지|로|으로|은|는|이|가)/g, ' ').replace(/\s+/g, ' ').trim();
      var rk = normKey(rest);
      var hit = null;
      if (rk) {
        for (var i = 0; i < pool.length; i++) { var nk = normKey(pool[i].name); if (nk && (rk.indexOf(nk) >= 0 || nk.indexOf(rk) >= 0 || nk.slice(0, 2) === rk.slice(0, 2))) { hit = pool[i]; break; } }
        if (!hit) { for (var j = 0; j < pool.length; j++) { var nk2 = normKey(pool[j].name); if (rk.length >= 2 && nk2.indexOf(rk.slice(0, 2)) >= 0) { hit = pool[j]; break; } } }
      }
      if (hit && !out.some(function (x) { return x.name === hit.name; })) out.push({ name: hit.name, item: hit, date: d });
      else if (rk && !hit) out.push({ name: rest, item: null, date: d, miss: true });
    });
    return out;
  }
  function applyExpiryFill(pairs) {
    var ok = [], miss = [];
    var fridge = loadFridge();
    (pairs || []).forEach(function (p) {
      if (!p || !p.date) return;
      var it = p.item || fridge.filter(function (x) { return normKey(x.name) === normKey(p.name) || normKey(x.name).indexOf(normKey(p.name)) >= 0; })[0];
      if (!it) { miss.push(p.name); return; }
      var key = it._key || ('custom_' + it.id);
      // _key 는 로더에서 안 붙지만 custom_/item_ 둘 중 존재하는 키를 찾는다
      if (!LS.getItem(key)) key = (LS.getItem('item_' + it.id) ? 'item_' + it.id : 'custom_' + it.id);
      var obj = readJSON(key, null) || it;
      delete obj._key;
      obj.expiry = p.date;
      obj.kind = 'exact';
      try { LS.setItem(key, JSON.stringify(obj)); ok.push({ name: obj.name, date: p.date }); } catch (e) {}
    });
    if (ok.length) clearExpiryPendingByName(ok.map(function (x) { return x.name; }));
    return { ok: ok, miss: miss };
  }

  /* ============================================================
   * 6) 사진·촬영 의도
   * ============================================================ */
  function photoIntent(text) {
    var t = String(text || '');
    // 금액이 들어간 기록 문장은 사진 의도가 아니다
    if (/(\d[\d,]*\s*(?:만|천|백)?\s*원)/.test(t) && /(썼|샀|냈|쓰고|결제|사고|기록)/.test(t)) return null;
    var noun = /(영수증|사진|캡처|캡쳐|스크린샷|카메라|명세서|증빙|서류|계약서|약통|보험증권|화면)/.test(t);
    var want = /(찍|촬영|올려|올릴|올리고|올리|켜|열어|틀|스캔|정리|넣을|넣어|필요|쓸래|쓸게|찍어|보여)/.test(t);
    if (!noun) return null;
    if (!want) {
      if (!/^(?:사진|카메라|영수증|캡처|캡쳐)(?:\s*(?:으로|로))?\s*(?:줘|줘요|켜|열어)?\??$/.test(t)) return null;
    }
    var where = 'any';
    if (/(냉장고|냉동|식재료|재료)/.test(t)) where = 'fridge';
    else if (/(연말\s*정산|서류|명세서|원천|증빙|보험증권|계약서)/.test(t)) where = 'doc';
    else if (/(영수증|결제|캡처|캡쳐|카드값|가계부)/.test(t)) where = 'receipt';
    return { kind: 'photo', where: where, text: t };
  }
  function photoQuestion(intent) {
    var w = (intent && intent.where) || 'any';
    if (w === 'fridge') return { title: '📷 냉장고 사진이 필요해 보여요!', lead: '냉장고 문을 연 사진이나 영수증을 올려 주세요. 어떻게 올릴까요?' };
    if (w === 'doc') return { title: '📷 사진 촬영이나 캡처 이미지가 필요해 보여요!', lead: '연말정산 서류는 사진 촬영·캡처·파일 어느 것이든 0원으로 읽어요. 어떻게 올릴까요?' };
    return { title: '📷 사진 촬영이나 캡처 이미지가 필요해 보여요!', lead: '영수증·결제 화면·캡처 중 편한 방법으로 올려 주세요. 어떻게 올릴까요?' };
  }

  /* ============================================================
   * 6-b) 🐾 반려동물 이름 ↔ 식재료 이름 겹침 — 문맥 판별 / 1탭 선택
   * ============================================================ */
  function petRouteCheck(text) {
    try {
      if (!window.WooriVoiceInput || typeof window.WooriVoiceInput.gamjaContext !== 'function') return null;
      var ctx = window.WooriVoiceInput.gamjaContext(text);
      if (ctx !== 'ambiguous') return null;
      var names = (window.WooriVoiceInput.petNamesRegistered ? window.WooriVoiceInput.petNamesRegistered() : []);
      if (!names.length) return null;   // 🐾 반려동물 탭에 등록된 펫이 0마리면 묻지 않고 식재료로 직행
      var hit = '';
      for (var i = 0; i < names.length; i++) { if (names[i] && text.indexOf(names[i]) >= 0) { hit = names[i]; break; } }
      if (!hit) return null;
      return { kind: 'context-ask', name: hit, text: text };
    } catch (e) { return null; }
  }
  function savePetRoute(name, route) {
    try {
      if (window.WooriVoiceInput && typeof WooriVoiceInput.saveContextRoute === 'function') return WooriVoiceInput.saveContextRoute(name, route);
      if (window.WooriAILearningRules && WooriAILearningRules.applyCommands) return !!(WooriAILearningRules.applyCommands([{ action: 'upsert', field: 'context_route', keyword: name, result: route === 'pet' ? 'pet' : 'fridge' }]) || []).length;
    } catch (e) {}
    return false;
  }

  /* ============================================================
   * 6-c) 🙈 안 쓰는 탭 숨기기/보이기 (0원 말로 제어)
   * ============================================================ */
  var TAB_SYN = [
    ['fridge', ['냉장고', '냉장', '냉동']], ['pantry', ['팬트리', '창고', '수납']], ['gamja', ['반려동물', '애완동물', '애완', '펫', '강아지', '고양이']],
    ['subs', ['구독', '고정비']], ['events', ['경조사', '모임', '이벤트']], ['car', ['차량', '자동차', '차 관리']], ['home', ['우리집', '집 계약', '집관리', '집 관리', '계약']],
    ['asset', ['자산', '주식', '투자']], ['ins', ['보험']], ['tax', ['연말정산']], ['med', ['약', '영양제', '복용']], ['ledger', ['가계부', '지출', '예산']]
  ];
  function tabHideIntent(t) {
    var s = String(t || '').replace(/\s+/g, ' ').trim();
    if (!/(탭|메뉴)/.test(s)) return null;
    var hide = /(숨겨|숨기|숨김|꺼\s*줘|꺼줘|꺼\s*버|꺼버|감춰|치워|없애|빼\s*줘|빼줘|지워)/.test(s);
    var show = /(보여|보이|다시\s*켜|켜\s*줘|켜줘|복구|살려|되돌려|다시\s*나오|나오게|드러내)/.test(s);
    if (!hide && !show) return null;
    if (hide && show) { hide = !/(다시\s*보여|보여\s*줘|복구)/.test(s); show = !hide; }
    var named = null;
    for (var i = 0; i < TAB_SYN.length; i++) { for (var j = 0; j < TAB_SYN[i][1].length; j++) { if (s.indexOf(TAB_SYN[i][1][j]) >= 0) { named = TAB_SYN[i][0]; break; } } if (named) break; }
    if (!named) return null;
    return { kind: hide ? 'tab-hide' : 'tab-show', tab: named };
  }
  function readHiddenTabs() { try { var a = JSON.parse(LS.getItem('hub_tab_hidden') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function writeHiddenTabs(a) { try { LS.setItem('hub_tab_hidden', JSON.stringify(Array.from(new Set(a)))); } catch (e) {} }
  function tabHideExecute(intent) {
    var tab = intent.tab; var label = (TAB_SYN.filter(function (x) { return x[0] === tab; })[0] || ['', [tab]])[1][0];
    var hidden = readHiddenTabs();
    if (intent.kind === 'tab-hide') {
      if (tab === 'ledger') return { ok: false, icon: '🙈', title: '🙈 가계부 탭은 숨기지 않아요', lines: ['대신 다른 탭을 숨길 수 있어요. 예: “차량 탭 숨겨 줘”'], message: '' };
      if (hidden.indexOf(tab) < 0) hidden.push(tab);
      writeHiddenTabs(hidden);
      try { if (window.WooriAppHooks && WooriAppHooks.applyHubNames) WooriAppHooks.applyHubNames(); } catch (e) {}
      try { var cur = document.querySelector('.hub-view.active'); if (cur && cur.id === 'hub' + tab.charAt(0).toUpperCase() + tab.slice(1) && window.WooriAppHooks && WooriAppHooks.switchHub) WooriAppHooks.switchHub('ledger'); } catch (e2) {}
      return { ok: true, icon: '🙈', title: '🙈 ' + label + ' 탭을 숨겼어요', lines: ['☰ 전체 · ✏️ 상부 메뉴 수정에서 언제든 다시 켤 수 있어요.'], message: '', focus: { tab: 'ledger' } };
    }
    hidden = hidden.filter(function (k) { return k !== tab; });
    writeHiddenTabs(hidden);
    try { if (window.WooriAppHooks && WooriAppHooks.applyHubNames) WooriAppHooks.applyHubNames(); } catch (e3) {}
    return { ok: true, icon: '👀', title: '👀 ' + label + ' 탭을 다시 보이게 했어요', lines: ['상단 탭에 다시 나타났어요.'], message: '' };
  }


  /* ============================================================
   * 6-d) 🏠 공용 가계부 · 가족 공유 방 (아이폰 연결 · 내 코드 · 공용 가계부 시작)
   * ============================================================ */
  function shareInfo() {
    var code = '', joined = false, configured = false;
    try { code = String(LS.getItem('household_code') || ''); joined = !!LS.getItem('household_id'); } catch (e) {}
    try {
      if (window.HouseSync && typeof window.HouseSync.state === 'function') {
        var st = window.HouseSync.state() || {};
        if (st.code) code = String(st.code);
        joined = !!st.joined || joined;
        configured = !!st.configured;
      }
    } catch (e2) {}
    return { code: code, joined: !!joined && !!code, configured: configured };
  }
  function shareAskChoices() {
    return [
      { key: 'share-create', label: '✨ 새 공용 방 만들기', primary: true },
      { key: 'share-join', label: '🔑 코드로 들어가기' }
    ];
  }
  function shareCodeChoices() {
    return [
      { key: 'share-invite', label: '📤 초대 링크 보내기', primary: true },
      { key: 'share-copy', label: '📋 코드 복사' },
      { key: 'share-open', label: '🏠 공유 창 열기' }
    ];
  }
  function shareIntent(text) {
    var t = String(text || '');
    if (!t) return null;
    // 1) 내 코드 · 초대 코드 물어보기
    if (/(?:초대\s*코드|공유\s*코드|방\s*코드|내\s*코드|우리\s*코드|가구\s*코드|집\s*코드)/.test(t)) {
      if (/(알려|보여|뭐|뭔|뭐야|뭐지|무슨|확인|줘|불러|말해|가르쳐|있어|있나|\?|알려줘)/.test(t)) return { kind: 'share-code', text: t };
    }
    // 2) 공용 가계부 시작 · 공용 방 만들어 줘
    if (/(공용\s*가계부|공유\s*가계부|공용\s*방|공유\s*방|공용\s*가구|가족\s*방|우리집\s*공용|우리집\s*공유)/.test(t)) return { kind: 'share-start', text: t };
    // 3) 가족 · 아이폰 연결 / 같이 쓰기 / 공유 창 열어 줘
    if (/(아이폰|가족|아내|남편|와이프|신랑|은희|집사람|우리집|둘이|서로)\s*(?:이랑|랑|와|과|하고|이|가|을|를|도)?\s*(?:연결|공유|함께\s*쓰|같이\s*쓰|같이\s*쓸|함께\s*쓸|같이\s*쓰자|함께\s*쓰자|초대)/.test(t)) return { kind: 'share-open', text: t };
    if (/(공유\s*창|공유\s*화면|공유\s*열어|연결\s*창|초대\s*창|초대\s*하기|같이\s*쓰기|함께\s*쓰기|같이\s*쓸래|함께\s*쓸래|같이\s*쓸게|함께\s*쓸게|같이\s*쓰자|함께\s*쓰자|공유\s*해\s*줘|공유\s*해줘|공유\s*하기|공유\s*할래)/.test(t)) return { kind: 'share-open', text: t };
    if (/^(?:연결\s*해\s*줘|연결\s*해줘|친구\s*연결|공용\s*연결|공용\s*초대)\??$/.test(t)) return { kind: 'share-open', text: t };
    return null;
  }
  function shareExecute(intent) {
    var si = shareInfo();
    var code = si.code;
    var invite = '';
    try { if (code && window.HouseSync && typeof window.HouseSync.inviteUrl === 'function') invite = window.HouseSync.inviteUrl(code); } catch (e0) {}
    if (intent.kind === 'share-code') {
      if (code) {
        return { kind: 'answer', ok: true, icon: '🏠', title: '🏠 우리집 공유 방 코드 · ' + code, code: code, lines: [
          '초대 코드: ' + code,
          (si.joined ? '지금 가족과 연결돼 있어요.' : '아직 이 폰은 연결 전이에요 — 가족 폰에서 이 코드를 입력하면 연결돼요.'),
          invite ? ('초대 링크: ' + invite) : '가족 폰에서 🏠 우리집 공용 연결 → 초대 코드로 참여에 이 코드를 입력하세요.'
        ], choices: shareCodeChoices(), message: '' };
      }
      return { kind: 'answer', ok: true, icon: '🏠', title: '🏠 아직 공유 방이 없어요', lines: ['아직 공유 방이 없어요. 아래 버튼으로 바로 만들 수 있어요.'], choices: shareAskChoices(), message: '' };
    }
    if (intent.kind === 'share-start') {
      if (code && si.joined) {
        return { kind: 'answer', ok: true, icon: '🏠', title: '🏠 공용 가계부 사용 중 · ' + code, code: code, lines: [
          '이미 가족과 같은 공용 가계부를 쓰고 있어요.',
          '초대 코드: ' + code,
          invite ? ('초대 링크: ' + invite) : '가족 폰에서 이 코드를 입력하면 연결돼요.'
        ], choices: shareCodeChoices(), message: '' };
      }
      if (code && !si.joined) {
        return { kind: 'answer', ok: true, icon: '🏠', title: '🏠 공유 방 코드가 있어요 · ' + code, code: code, lines: [
          '저장된 초대 코드: ' + code,
          '아직 이 폰은 연결 전이에요. 아래 [🔑 코드로 들어가기]로 연결을 마쳐 주세요.'
        ], choices: [{ key: 'share-join', label: '🔑 코드로 들어가기', primary: true }, { key: 'share-open', label: '🏠 공유 창 열기' }], message: '' };
      }
      return { kind: 'answer', ok: true, icon: '🏠', title: '🏠 가족과 함께 쓰는 공용 가계부를 시작할까요?', askShare: true, lines: [
        '한 명이 [✨ 새 공용 방 만들기]를 누르면 6자리 초대 코드와 초대 링크가 생겨요.',
        '가족 폰은 [🔑 코드로 들어가기]로 코드를 넣거나 초대 링크를 열면 바로 연결돼요.'
      ], choices: shareAskChoices(), message: '' };
    }
    // share-open — 공유 창을 바로 열고, 코드가 있으면 말풍선에도 표시
    var lines2 = code
      ? ['지금 연결된 방 코드: ' + code, '공유 창을 바로 열었어요. 초대 코드·초대 링크를 복사해 가족 폰에 보내 주세요.']
      : ['공유 창을 바로 열었어요. [🏠 새 가구 만들기]로 방을 만들거나 초대 코드로 참여할 수 있어요.'];
    if (invite) lines2.push('초대 링크: ' + invite);
    return { kind: 'answer', ok: true, icon: '🏠', title: code ? ('🏠 우리집 공용 연결 · 코드 ' + code) : '🏠 우리집 공용 연결', code: code, lines: lines2, choices: code ? shareCodeChoices() : shareAskChoices(), shareOpen: true, message: '🏠 공유 창을 열었어요' + (code ? ' · 코드 ' + code : '') };
  }

  /* ============================================================
   * 6-e) 📅 경조사·생신 · 차량·보험 · 집 계약 조회 (2026-12-27)
   * ============================================================ */
  function otherTabQuery(text) {
    var t = String(text || '');
    // 🎁 경조사 — "작년에 형한테 얼마 보냈어?" / "올해 축의금 얼마 받았어?"
    if (/(보냈|보낸|냈어|냈어요|줬어|줬어요|드렸|받았|받은)/.test(t) && /(얼마|몇|내역|목록|합계|총)/.test(t)) {
      var gifts = readPrefix('evgift_').map(function (e) { return e.obj; }).filter(function (g) { return g && (Number(g.amount) || 0) > 0 && g.name; });
      if (gifts.length) {
        var dir = /(받았|받은)/.test(t) ? 'recv' : 'sent';
        var yr = new Date().getFullYear();
        if (/작년|지난해|전년/.test(t)) yr -= 1; else if (/재작년/.test(t)) yr -= 2;
        var tn = normKey(t);
        var hitG = gifts.filter(function (g) { var nk = normKey(g.name); return nk && nk.length >= 2 && tn.indexOf(nk) >= 0; });
        if (!hitG.length) hitG = gifts.filter(function (g) { var nk = normKey(g.name); return nk.length >= 1 && tn.indexOf(nk) >= 0; });
        var scope = hitG.length ? hitG : gifts;
        var inYr = scope.filter(function (g) { return String(g.date || '').slice(0, 4) === String(yr) && (g.dir || 'sent') === dir; });
        var tot = inYr.reduce(function (sm, g) { return sm + (Number(g.amount) || 0); }, 0);
        var whoLbl = hitG.length ? String(hitG[0].name) : '경조사';
        var act = dir === 'recv' ? '받은' : '보낸';
        var gl = inYr.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 6).map(function (g) { return '· ' + g.date + ' ' + g.name + ' ' + won(g.amount) + (g.note ? ' · ' + g.note : ''); });
        return { kind: 'answer', icon: '🎁', title: '🎁 ' + yr + '년 ' + whoLbl + '에게 ' + act + ' 경조사 ' + won(tot),
          lines: [inYr.length ? (inYr.length + '건 · 합계 ' + won(tot)) : (yr + '년 ‘' + whoLbl + '’에게 ' + act + ' 경조사 기록이 없어요.')].concat(gl),
          focus: { tab: 'events' } };
      }
    }
    // 🎂 다음 생신 — "다음 생신 누구야?" / "이번 달 생신 누구야?"
    if (/(생신|생일)/.test(t) && /(누구|누가|다음|다가오|가까|언제|뭐|몇|목록|임박)/.test(t)) {
      var pars = readPrefix('parent_').map(function (e) { return e.obj; }).filter(function (p) { return p && !p.deleted && (p.name || p.role) && (p.mmdd || p.bday); });
      if (!pars.length) return { kind: 'answer', icon: '🎂', title: '🎂 다음 생신', lines: ['등록된 가족 생신이 없어요. 🎁 경조사·모임 탭에서 추가해 주세요.'], focus: { tab: 'events' } };
      var today0 = new Date(); today0 = new Date(today0.getFullYear(), today0.getMonth(), today0.getDate(), 12, 0, 0);
      var rows = pars.map(function (p) {
        var md = String(p.mmdd || p.bday || '').trim();
        var m = /^(\d{1,2})\s*[-./]\s*(\d{1,2})$/.exec(md); if (!m) return null;
        var mm3 = Number(m[1]), dd3 = Number(m[2]);
        if (mm3 < 1 || mm3 > 12 || dd3 < 1 || dd3 > 31) return null;
        var yr0 = today0.getFullYear();
        var dt = new Date(yr0, mm3 - 1, dd3, 12, 0, 0);
        if (dt < today0) dt = new Date(yr0 + 1, mm3 - 1, dd3, 12, 0, 0);
        var dday = Math.round((dt - today0) / 86400000);
        var cal = (String(p.calType || '').toLowerCase() === 'lunar' || String(p.calType) === '음력') ? '음력' : '양력';
        return { name: String(p.name || p.role || '가족'), mm: mm3, day: dd3, iso: isoOf(dt), dday: dday, cal: cal };
      }).filter(Boolean).sort(function (a, b) { return a.dday - b.dday; });
      if (!rows.length) return null;
      var top = rows[0];
      var lines = rows.slice(0, 6).map(function (r) { return (r === top ? '👉 ' : '· ') + r.name + ' · ' + r.mm + '월 ' + r.day + '일 (' + r.cal + ') · ' + (r.dday === 0 ? '오늘' : 'D-' + r.dday); });
      return { kind: 'answer', icon: '🎂', title: '🎂 다음 생신은 ' + top.name + ' — ' + top.mm + '월 ' + top.day + '일 (' + ddayTxt(top.dday) + ')', lines: lines, focus: { tab: 'events' } };
    }
    // 🚗 자동차보험 만기·검사·정비 — "자동차보험 언제 만기야?"
    if (/(자동차|차량|내\s*차|차\s*보험)/.test(t) && /(보험|만기|검사|정비|오일|타이어|주행)/.test(t)) {
      var car = readJSON('car_info', null);
      var pol = readJSON('car_policy_auto', null);
      if (!car && !pol) return { kind: 'answer', icon: '🚗', title: '🚗 차량 관리', lines: ['등록된 차량 정보가 없어요. 🚗 차량 관리 탭에서 넣어 주세요.'], focus: { tab: 'car' } };
      var exp = (car && car.insExp) || '';
      if (!exp && pol && pol.period) { var pm = /(\d{4}-\d{2}-\d{2})\s*[~\-]\s*(\d{4}-\d{2}-\d{2})/.exec(pol.period); if (pm) exp = pm[2]; }
      var cl = [];
      if (car && car.model) cl.push('차량: ' + car.model);
      if (exp) cl.push('자동차보험 만기: ' + exp + ' (' + ddayTxt(diffDays(exp)) + ')' + (pol && pol.premium ? ' · 보험료 ' + won(pol.premium) : ''));
      if (car && car.inspExp) cl.push('정기검사: ' + car.inspExp + ' (' + ddayTxt(diffDays(car.inspExp)) + ')');
      if (car && car.nextService) cl.push('다음 정비: ' + car.nextService + ' (' + ddayTxt(diffDays(car.nextService)) + ')');
      return { kind: 'answer', icon: '🚗', title: '🚗 자동차보험 만기' + (exp ? ' · ' + exp + ' (' + ddayTxt(diffDays(exp)) + ')' : ''), lines: cl.length ? cl : ['만기일이 등록되어 있지 않아요.'], focus: { tab: 'car' } };
    }
    // 🏠 우리집 전세 보증금·계약 만기 — "우리집 전세 보증금 얼마였지?"
    if (/(우리집|집\s*계약|보증금|전세|계약\s*만기|임대차)/.test(t) && /(보증금|만기|월세|전세|계약|얼마|언제|뭐)/.test(t) && !/(월세|집세|관리비).*(썼|나갔|나간|지출)/.test(t)) {
      var lease = readJSON('home_lease', null);
      if (!lease) return { kind: 'answer', icon: '🏠', title: '🏠 우리집·계약', lines: ['등록된 집 계약 정보가 없어요. 🏠 우리집·계약 탭에서 넣어 주세요.'], focus: { tab: 'home' } };
      var dep = lease.depositAmount != null ? Number(lease.depositAmount) : (Number(String(lease.deposit || '').replace(/[^0-9]/g, '')) || 0);
      var ll = [];
      if (lease.contractType || lease.name || lease.address) ll.push([lease.contractType || '', lease.name || lease.address || ''].filter(Boolean).join(' · '));
      ll.push('보증금 ' + won(dep) + (Number(lease.monthlyRent) > 0 ? ' · 월세 ' + won(lease.monthlyRent) : ''));
      if (lease.startDate || lease.endDate) ll.push('계약 기간: ' + (lease.startDate || '?') + ' ~ ' + (lease.endDate || '?') + (lease.endDate ? ' (' + ddayTxt(diffDays(lease.endDate)) + ')' : ''));
      return { kind: 'answer', icon: '🏠', title: '🏠 ' + (lease.name || lease.address || '우리집') + ' 전세 보증금 ' + won(dep), lines: ll, focus: { tab: 'home' } };
    }
    return null;
  }

  /* ============================================================
   * 6-f) 📦 재고 차감(먹었어) vs 개수 맞춤(남았어) · 🚿 필터 교체일 · 🔁 고정비 등록 · 🔀 복합 명령
   * ============================================================ */
  function stockNameCore(n) {
    return normKey(n).replace(/(?:[0-9]+(?:\.[0-9]+)?(?:구|개|모|입|봉지|봉|팩|병|캔|통|l|ml|g|kg|장|알|줄|단|판|세트|박스|상자|x\d+))+$/g, '');
  }
  function tryStockAdjust(text) {
    var t = String(text || '');
    var qtySet = /(?:수량|개수)\s*(?:을|를|은|는)?\s*(\d{1,3})\s*(?:개|모|판|봉지|봉|병|캔|통|잔|장|알|줄|단|팩|입|구)?\s*(?:으로|로)?\s*(?:바꿔|고쳐|수정|변경)/.exec(t) || /^(.+?)\s*(\d{1,3})\s*(?:개|모|판|봉지|봉|병|캔|통|잔|장|알|줄|단|팩|입|구)\s*(?:으로|로)?\s*(?:바꿔|고쳐|수정|변경)/.exec(t);
    if (!/(먹었어|먹었다|먹음|소진|다\s*먹|다\s*썼|남았어|남았다|남음|뿐이야|뿐이다|만\s*남)/.test(t) && !qtySet) return null;
    if (/(\d[\d,]*\s*(?:만|천|백)?\s*원)/.test(t)) return null;   // 금액이 있으면 가계부 기록
    var setMode = (/(남았어|남았다|남음|뿐이야|뿐이다)/.test(t) && !/먹었어|먹었다|먹음|소진|다\s*먹/.test(t)) || !!qtySet;
    var consume = !setMode;
    var tt = t; try { if (window.WooriVoiceInput && typeof WooriVoiceInput.convertKoreanQuantities === 'function') tt = WooriVoiceInput.convertKoreanQuantities(t) || t; } catch (eK) {}
    var nt = normKey(tt);
    function findStock(list, kind) {
      var best = null;
      list.forEach(function (it) {
        var nk = normKey(it.name), core = stockNameCore(it.name);
        var score = 0;
        if (nk && nt.indexOf(nk) >= 0) score = 100 + nk.length;
        else if (core && core.length >= 2 && nt.indexOf(core) >= 0) score = 50 + core.length;
        else if (core.length >= 2 && nt.indexOf(core.slice(0, 2)) >= 0) score = 20 + core.length;
        if (score > (best ? best.score : 0)) best = { it: it, kind: kind, score: score };
      });
      return best;
    }
    var hit = findStock(loadFridge(), 'fridge') || findStock(loadPantry(), 'pantry');
    if (!hit) return null;
    var qm = /(?:^|\s)(\d{1,3})\s*(?:개|모|판|봉지|봉|병|캔|통|잔|장|알|줄|단|팩|입|구)?(?=\s|$|[남먹뿐다썼소])/.exec(tt + ' ');
    var n = qm ? Number(qm[1]) : 1;
    if (qtySet) n = Number(qtySet[1] || qtySet[2]) || n;
    if (!(n >= 0)) n = 1;
    if (consume && n < 1) n = 1;
    var it = hit.it;
    var action = hit.kind === 'pantry'
      ? { kind: 'pantry_item', tab: 'pantry', title: it.name, data: { name: it.name, cat: it.cat || 'food', qty: n, minQty: it.minQty == null ? 1 : it.minQty, loc: it.loc || '', note: it.note || '', qtyMode: consume ? 'consume' : 'set' } }
      : { kind: 'fridge_item', tab: 'fridge', title: it.name, data: { name: it.name, zone: it.zone || 'fridge', loc: it.loc || '', qty: n, expiry: it.expiry || '', note: it.note || '', qtyMode: consume ? 'consume' : 'set' } };
    return { kind: 'actions', actions: [action], text: t };
  }

  function tryFilterReplace(text) {
    var t = String(text || '');
    if (!/(갈았|갈아|교체|교환|끼웠|끼우|바꿨어|바꿨다|바꿈|새\s*필터)/.test(t)) return null;
    var raw = readPrefix('home_filter_').map(function (e) { return { key: e.key, obj: e.obj }; }).filter(function (x) { return x.obj && x.obj.name && !x.obj.deleted; });
    if (!raw.length) return null;
    var nt = normKey(t);
    var GENERIC_TOK = /^(필터|교체|주기|정수|정수기|교환)$/;
    var hits = raw.filter(function (x) {
      var nm = String(x.obj.name || '');
      var nk = normKey(nm);
      if (nk.length >= 2 && nt.indexOf(nk) >= 0) return true;
      var toks = nm.split(/\s+/).map(normKey).filter(function (w) { return w && w.length >= 2 && !GENERIC_TOK.test(w); });
      return toks.some(function (w) { return nt.indexOf(w) >= 0; });
    });
    var iso = extractTargetDate(t) || todayIso();
    if (!hits.length) {
      if (!/(필터|정수기|공기청정|샤워기|세면대|배수구|제습기|가습기)/.test(t)) return null;
      if (raw.length === 1) hits = raw;
      else return { kind: 'clarify', icon: '🚿', why: 'filter', title: '🚿 어떤 필터를 교체했나요?',
        lines: ['고른 필터의 최근 교체일을 ' + iso + '(으)로 다시 맞춰 둘게요.'],
        options: raw.map(function (x) { return { key: 'filter', label: String(x.obj.name), value: x.key }; }), iso: iso, after: 'filter-reset', then: t };
    }
    return { kind: 'filter-reset', keys: hits.map(function (x) { return x.key; }), iso: iso, text: t };
  }

  function tryFixedAdd(text) {
    var t = String(text || '');
    if (!/(고정비|고정\s*지출|구독|정기\s*결제)/.test(t)) return null;
    if (!/(넣어|추가|등록|기억|만들어|올려)/.test(t)) return null;
    var amt = parseWon(t); if (!(amt > 0)) return null;
    var dayM = /(\d{1,2})\s*일/.exec(t);
    var day = dayM ? Number(dayM[1]) : 0;
    var nm = expandAmounts(t).replace(/\d[\d,]*\s*원/g, ' ').replace(/\d{1,2}\s*일/g, ' ');
    nm = nm.replace(/(?:매달|매월|매\s*달|한\s*달에|고정비|고정\s*지출|구독|정기\s*결제|에다|으로|로|넣어\s*줘|넣어줘|넣어|추가해\s*줘|추가해|추가|등록해\s*줘|등록해|등록|기억해\s*줘|기억해|만들어\s*줘|만들어|올려\s*줘|올려|줘요|주세요|줘|해|좀|에)/g, ' ');
    nm = nm.replace(/\s+/g, ' ').trim();
    if (!nm) nm = '고정비';
    var cat = /월세/.test(nm) ? '주거·월세' : (/구독|넷플|유튜브|멜론|티빙/.test(nm) ? '구독·OTT' : (findCategoryInText(nm) || '고정비'));
    return { kind: 'fixed-add', title: nm, amount: amt, day: day ? (day + '일') : '', category: cat, text: t };
  }

  /** 🔀 한 문장에 기록 + 다른 질문·명령 — "스타벅스 4,500원 기록하고 이번 달 카페 얼마야?" */
  function splitMultiCommand(text) {
    var t = String(text || '');
    if (!t) return null;
    var m = /^(.+?(?:기록하고서?|기록\s*후|적고|적은\s*뒤|기록한\s*뒤|결제하고|냈고|샀고|쓰고|사고|넣고))\s*(.+)$/.exec(t);
    if (!m) return null;
    var a = String(m[1] || '').trim(), b = String(m[2] || '').trim();
    if (!b) return null;
    var bIsQuery = /(얼마|얼매|뭐|뭔|몇|어떻게|알려|보여|있어|없어|언제|누구|남았|어때|\?|？)/.test(b) && !/(냉장고|냉동|팬트리|넣어|담아|채워|추가해|등록해|기록해|적어)/.test(b);
    if (!bIsQuery) return null;
    if (!/\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원/.test(a)) return null;
    var aStr = a.replace(/(?:기록하고서?|기록\s*후|적고|적은\s*뒤|기록한\s*뒤|결제하고|냈고|샀고|쓰고|사고|넣고)\s*$/, ' ').trim();
    var acts = [];
    var txA = null; try { txA = buildTxAction(aStr, null, t); } catch (e2) {}
    if (txA) acts.push(txA);
    var more = null; try { more = parseActions(aStr, null); } catch (e3) {}
    if (more) more.forEach(function (x) { if (x && x.kind !== 'tx') acts.push(x); });
    if (!acts.length) return null;
    return { kind: 'multi', actions: acts, queryText: b, recordText: aStr, text: t };
  }

  /* ============================================================
   * 7) 복합 문장 → actions (가계부 지출 + 냉장고·팬트리·약 등 동시)
   * ============================================================ */
  function splitClauses(t) {
    var s = String(t || '').replace(/\s+/g, ' ').trim();
    // "사고/쓰고/결제하고/내고/샀고" 같은 연결 어미에서 나눈다
    s = s.replace(/([가-힣A-Za-z0-9])\s*(사고|쓰고|결제하고|결제\s*하고|내고|냈고|샀고|구매하고|먹고\s|마시고\s|이체하고|보내고)\s+/g, '$1 $2|');
    s = s.replace(/\s+(?:그리고|그러고|또|및)\s+/g, ' | ');
    s = s.replace(/\s*[,，;]\s*/g, ' | ');
    return s.split(/\s*\|\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function stripTrailingVerb(s) {
    return String(s || '').replace(/\s*(?:냉장고|냉장실|냉동고|냉동실|팬트리|창고|상온|실온|야채칸|위칸|아래칸|선반|문짝|서랍|칸)?\s*(?:에|에는|에다|으로|로)?\s*(?:넣어|넣고|넣어\s*줘|넣어줘|추가해|추가|등록해|등록|기록해|기록|사줘|사\s*줘|둬|둬요|놔|보관해|보관|올려|담아|채워|채워\s*줘|채워줘|줘|줘요|주세요)\s*(?:줘|줘요|주세요|둬|놔)?\s*$/, '').replace(/\s*(?:줘|줘요|주세요)\s*$/, '').trim();
  }
  var ITEM_UNITS = '모|개|봉지|봉|팩|병|캔|통|판|알|줄|장|포기|단|다발|망|상자|박스|세트|묶음|조각|컵|잔|그릇|인분|마리|근|킬로그램|키로그램|킬로|키로|kg|그램|g|리터|L|ml|밀리리터|송이|뿌리|쪽|개입|스푼|숟가락|정|포|캡슐|주|권|벌|켤레|자루|입|구';
  function parseItemToken(tok) {
    var s = String(tok || '').trim();
    try { if (window.WooriVoiceInput && window.WooriVoiceInput.convertKoreanQuantities) s = window.WooriVoiceInput.convertKoreanQuantities(s); } catch (e) {}
    var qty = 1, name = s;
    var m = new RegExp('(\\d+(?:\\.\\d+)?)\\s*(' + ITEM_UNITS + ')\\s*$', 'i').exec(s);
    if (m) { qty = Math.max(1, Math.round(Number(m[1]) * (Number(m[1]) % 1 ? 2 : 1))); if (Number(m[1]) % 1) qty = Math.max(1, Math.round(Number(m[1]))); name = s.slice(0, m.index).trim(); }
    return { name: sanitizeTitle(name), qty: qty, unit: m ? m[2] : '' };
  }
  function splitItemList(phrase) {
    var p = String(phrase || '').replace(/\s+/g, ' ').trim();
    var parts = p.split(/(?<=[가-힣A-Za-z0-9])\s*(?:이랑|랑|하고는|하고|와|과|및|,)|\s+(?:그리고)\s+/).map(function (x) { return x.trim(); }).filter(Boolean);
    // '와/과'가 낱말 안에 든 경우(사과·과자)는 위 정규식이 경계 조건으로 걸러 준다
    if (parts.length <= 1) return [p].filter(Boolean);
    return parts;
  }
  function detectZoneOf(text) {
    var t = String(text || '');
    if (/냉동/.test(t)) return 'freezer';
    if (/팬트리|창고|비상\s*식량/.test(t)) return 'pantry';
    if (/약|영양제|비타민|유산균|엽산/.test(t)) return 'med';
    if (/상온|실온/.test(t)) return 'storage';
    return 'fridge';
  }
  function lifeIntent(text) {
    var t = String(text || '');
    // 🧊 냉장고 칸 모드 명령(“윗칸은 차갑게 해둬” 등)은 기록이 아니다 — 앱 명령·AI에 양보
    if (/(칸|모드).*(차갑|시원|얼려|얼리|냉동|냉장|바꿔|해\s*둬|해\s*놔|설정)|(차갑게|얼려|얼리|냉동으로|냉장으로|모드로|해\s*둬|해\s*놔).*(칸|모드)/.test(t)) return false;
    if (/(냉장고|냉동실|냉동고|냉장실|팬트리|창고|식재료|재료|유통기한|소비기한|(?:에|으로|로)\s*넣어|넣어\s*줘|넣어줘|담아|채워|약\s*(?:추가|넣)|영양제\s*(?:추가|넣))/i.test(t)) return true;
    // 🐾 반려동물 이름이 식재료 문맥으로 판별된 경우 (“감자 1박스 상온”)
    try {
      if (window.WooriVoiceInput && WooriVoiceInput.gamjaContext && WooriVoiceInput.gamjaContext(t) === 'fridge' && /(상온|냉장|냉동|넣|박스|봉지|봉|\d+\s*(?:모|개|알|kg))/.test(t)) return true;
    } catch (e) {}
    return false;
  }
  function txIntent(text) {
    var t = String(text || '');
    if (/(\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원)/.test(t) && /(지출|썼|쓰고|사고|샀|결제|냈|내고|쓰고서|긁|마트|편의점|카페|커피|약국|병원|주유|배달|구독|월세|관리비|통신비|보험|학원|주차|택시|버스|지하철|영화|쇼핑|쿠팡|네이버|이마트|롯데|스타벅스|(?:^|\s)[가-힣A-Za-z]{2,}\s+(?:에서|에)\s*(?:샀|사고|썼|쓰고|결제|냈|내고))/i.test(t) && !/^\s*(?:우유|두부|계란|사과|배추|양파|대파|고기|쌀|라면|김치|물|음료|콜라)\s.*(?:냉장|넣어|담아)/.test(t)) return true;
    if (/(\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원)/.test(t) && /(사고|쓰고|샀|냈|결제|썼|N빵|엔빵|나눠|내\s*몫|몫만)/.test(t)) return true;
    return false;
  }
  /** 🏷️ 할인·더치페이(N빵) — 실결제액 / 총액 ÷ N 계산 */
  function amountMathOf(c) {
    var t = String(c || '');
    // 1) 더치페이 N빵 — "4명 N빵 6만 원 내 몫만"
    var nm = /(\d{1,2})\s*(?:명|인)/.exec(t);
    var shareHint = /(?:N빵|엔빵|n빵|나눠|나눠서|더치페이|각자|내\s*몫|몫만|1인당|한\s*사람\s*몫)/.test(t);
    if (nm && shareHint) {
      var n = Number(nm[1]) || 0;
      var total = parseWon(t);
      if (n >= 2 && total > 0) return { kind: 'dutch', n: n, total: total, amount: Math.round(total / n) };
    }
    // 2) 할인 — "치킨 28,000원인데 3,000원 할인받아 25,000원 냈어"
    if (/(할인|깎|에누리|캐시백|포인트\s*(?:사용|차감))/.test(t)) {
      var amts = []; var re = /(\d[\d,]*(?:\.\d+)?)\s*(만|천|백|억)?\s*원/g, mm;
      while ((mm = re.exec(t))) {
        var v = Number(String(mm[1]).replace(/,/g, '')) || 0;
        if (mm[2] === '만') v *= 10000; else if (mm[2] === '천') v *= 1000; else if (mm[2] === '백') v *= 100; else if (mm[2] === '억') v *= 100000000;
        amts.push({ v: Math.round(v), i: mm.index });
      }
      if (amts.length >= 2) {
        var total2 = amts[0].v;
        var dIdx = t.search(/(?:할인|깎|에누리|캐시백|포인트\s*(?:사용|차감))/);
        var beforeAmts = amts.filter(function (a) { return a.i < dIdx; });
        var dAmt = beforeAmts.length ? beforeAmts[beforeAmts.length - 1].v : 0;
        if (dAmt === total2 && amts.length >= 3) dAmt = amts[1].v;
        var cash = null;
        var cm = /(\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원)\s*(?:을|를|이|가)?\s*(?:내|냈|냈다|냄|결제|썼|샀|지불|나갔|쟀)/.exec(t);
        if (cm) cash = parseWon(cm[1]);
        if (!cash && amts.length >= 2) { var lastV = amts[amts.length - 1].v; if (lastV !== dAmt && lastV !== total2) cash = lastV; }
        if (!cash) cash = Math.max(0, total2 - dAmt);
        if (cash > 0) return { kind: 'discount', total: total2, discount: dAmt, amount: cash };
      }
    }
    return null;
  }
  function cleanMathTitle(c) {
    var s = String(c || '');
    s = s.replace(/\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원/g, ' ');
    s = s.replace(/(?:^|\s)\d{1,2}\s*(?:명|인)(?:이서|이랑|하고|이|가|은|는)?/g, ' ');
    s = s.replace(/(?:N빵|엔빵|n빵|더치페이|나눠서|나눠|각자|1인당|한\s*사람\s*몫|내\s*몫만|내\s*몫|몫만|몫|할인\s*받아|할인\s*받고|할인받아|할인받고|할인|깎아서|깎고|깎|에누리|캐시백|포인트\s*사용|포인트\s*차감|쿠폰)/g, ' ');
    s = s.replace(/(?:인데|이고|에서|에는|에|은|는|이|가|을|를|도|으로|로|받아|받고|해서|하고|냈어|냈다|냄|냈음|결제했어|결제|썼어|샀어|샀다|지불|기록해\s*줘|기록하고|기록|줘|줘요|주세요|좀)/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }
  function buildTxAction(clause, ctx, origFull) {
    var c = expandAmounts(String(clause || '').replace(/\s*(?:사고|쓰고|결제하고|결제|내고|냈고|샀고|구매하고|썼고|쓰고서|긁고)\s*$/, '').trim());
    if (!parseWon(c)) return null;
    // 🏷️ 할인·더치페이(N빵) 계산 — 실결제액(또는 총액 ÷ N)으로 기록
    var mathRes = null; try { mathRes = amountMathOf(c); } catch (eAm) {}
    // 1) 0원 로컬 파서에 먼저 물어본다 (학습 규칙·카테고리 사전 활용)
    var txAct = null;
    try {
      var F = window.WooriFreeOCR;
      if (F && F.buildResult) {
        var r = F.buildResult('', c, ctx || {}, { ocrConfidence: null });
        if (r && Array.isArray(r.actions)) txAct = r.actions.filter(function (a) { return a && a.kind === 'tx'; })[0] || null;
      }
    } catch (e) {}
    var amount = (mathRes && mathRes.amount > 0) ? mathRes.amount : parseWon(c);
    var method = methodInText(c); if (!method && /카드/.test(origFull || '')) method = methodInText(origFull) || '';
    var who = whoInText(c) || whoInText(origFull || '') || peopleNames()[0];
    if (txAct && txAct.data) {
      var d = txAct.data;
      if (amount > 0 && Number(d.amount) !== amount) d.amount = amount;   // 쉼표 금액(4,500원)을 0원 파서가 500으로 읽는 경우 보정
      if (!d.title) {
        d.title = sanitizeTitle(c.replace(/(\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원)/g, ' ').replace(/(신용\s*카드|체크\s*카드|현금|계좌\s*이체|[가-힣A-Za-z]{1,8}카드|[가-힣]{1,6}\s*페이)/g, ' ').replace(/\s+/g, ' ').trim()) || '지출';
      }
      if (method && /카드|현금|이체|페이/.test(d.method || '')) {
        // '롯데카드' 같은 개별 카드명 → 신용카드/체크카드로 정규화하되 이름은 메모에 남긴다
        d.method = method;
        var cardName = /([가-힣A-Za-z]{2,8}카드)/.exec(origFull || '');
        if (cardName && !/^(?:신용|체크)카드$/.test(cardName[1])) d.note = ((d.note ? d.note + ' · ' : '') + cardName[1] + ' 결제');
      }
      if (!d.who) d.who = who;
      if (!d.category || d.category === '기타') {
        var fc = findCategoryInText(c); if (fc) d.category = fc;
        else {
          // 🧠 줄임말·별칭으로 카테고리 힌트 (예: “아아” → 카페·간식)
          for (var nk = 0; nk < NICKNAME_SYN.length; nk++) { if (c.indexOf(NICKNAME_SYN[nk][0]) >= 0) { var nc = findCategoryInText(NICKNAME_SYN[nk][1]); if (nc) { d.category = nc; break; } } }
        }
      }
      if (mathRes) {
        var ct = cleanMathTitle(c);
        if (!ct) ct = (mathRes.kind === 'dutch' ? (mathRes.n + '명 N빵') : (mathRes.kind === 'discount' ? '할인 지출' : ''));
        if (ct) { d.title = ct; }
        if (mathRes.kind === 'discount') d.note = ((d.note ? d.note + ' · ' : '') + '할인 반영 (원금 ' + won(mathRes.total) + (mathRes.discount ? ' · 할인 ' + won(mathRes.discount) : '') + ')');
        else if (mathRes.kind === 'dutch') d.note = ((d.note ? d.note + ' · ' : '') + mathRes.n + '명 N빵 내 몫 ' + won(amount) + ' (총 ' + won(mathRes.total) + ')');
      }
      txAct.title = d.title;
      return txAct;
    }
    // 2) 수동 조립
    var title = sanitizeTitle(c.replace(/(\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원)/g, ' ').replace(/(신용\s*카드|체크\s*카드|현금|계좌\s*이체|간편\s*결제|지역\s*화폐|[가-힣A-Za-z]{1,8}카드|[가-힣]{1,6}\s*페이|에서|에)/g, ' ').replace(/\s+/g, ' ').trim()) || '지출';
    // 🧠 줄임말만单独으로 쓴 제목(“아아 4,500원”)은 기본 사전으로 풀어 써 준다
    if (/^(아아|뜨아|얼죽아|삼겹|떡볶|넷플|축의|조의)$/.test(title)) { var ex = nicknameExpansions(title); if (ex.length) { cat2 = findCategoryInText(ex[0]) || cat2; title = ex[0]; } }
    if (mathRes) {
      var ct2 = cleanMathTitle(c);
      if (ct2) title = sanitizeTitle(ct2);
      else if (mathRes.kind === 'dutch') title = mathRes.n + '명 N빵';
      else if (mathRes.kind === 'discount') title = '할인 지출';
    }
    var cat2 = findCategoryInText(c) || '기타';
    var cardNm = /([가-힣A-Za-z]{2,8}카드)/.exec(c);
    return {
      kind: 'tx', tab: 'ledger', title: title, _originSource: 'free_ocr',
      data: {
        date: todayIso(), type: '지출', fixed: false, category: cat2, method: method || '신용카드', title: title,
        amount: amount, who: who, note: '감자 말로 기록 (0원)' + (mathRes && mathRes.kind === 'discount' ? ' · 할인 반영 (원금 ' + won(mathRes.total) + (mathRes.discount ? ' · 할인 ' + won(mathRes.discount) : '') + ')' : '') + (mathRes && mathRes.kind === 'dutch' ? ' · ' + mathRes.n + '명 N빵 내 몫 (총 ' + won(mathRes.total) + ')' : '') + (cardNm && !/^(?:신용|체크)카드$/.test(cardNm[1]) ? ' · ' + cardNm[1] + ' 결제' : ''), installmentMonths: 1, instFree: false, tags: []
      }
    };
  }
  function buildLifeActions(clause, ctx) {
    var t = String(clause || '').trim();
    var zone = detectZoneOf(t);
    var expiry = parseDateText(t, { rollover: true });
    var etc = t.replace(/(?:유통\s*기한|소비\s*기한)\s*(?:은|는|이|가)?\s*/g, ' ');
    var body = stripTrailingVerb(etc);
    body = body.replace(new RegExp('\\s*(?:냉장고|냉장실|냉동고|냉동실|냉동|냉장|팬트리|창고|상온|실온|약통|약칸)\\s*(?:에|에는|으로|로|쪽)?\\s*', 'g'), ' ')
      .replace(/\s*(?:유통\s*기한|소비\s*기한|기한)\s*/, ' ')
      .replace(new RegExp('\\s*' + '(?:' + /\d{4}\s*[-년./]\s*\d{1,2}\s*[-월./]\s*\d{1,2}\s*일?|\d{1,2}\s*월\s*\d{1,2}\s*일?|오늘|내일|모레/.source + ')\\s*(?:까지|에|로|으로)?', 'g'), ' ')
      .replace(/\s+/g, ' ').trim();
    var tokens = splitItemList(body);
    var out = [];
    tokens.forEach(function (tk) {
      var it = parseItemToken(tk);
      if (!it.name || it.name.length < 1) return;
      if (/^(?:뭐|뭔|거|것|이거|그거)$/.test(it.name)) return;
      if (zone === 'med') {
        out.push({ kind: 'med_item', tab: 'med', title: it.name, data: { name: it.name, owner: whoInText(t) || '', times: '', note: '감자 말로 기록 (0원)' }, _originSource: 'free_ocr' });
        return;
      }
      if (zone === 'pantry') {
        out.push({ kind: 'pantry_item', tab: 'pantry', title: it.name, data: { name: it.name, cat: 'food', qty: it.qty, minQty: 1, loc: '팬트리', note: '감자 말로 기록 (0원)' }, _originSource: 'free_ocr' });
        return;
      }
      var tip = ''; try { if (window.WooriFoodStorage && window.WooriFoodStorage.tipOf) tip = window.WooriFoodStorage.tipOf(it.name) || ''; } catch (e) {}
      out.push({
        kind: 'fridge_item', tab: 'fridge', title: it.name, _originSource: 'free_ocr',
        data: { name: it.name, zone: zone === 'freezer' ? 'freezer' : (zone === 'storage' ? 'storage' : 'fridge'), loc: '', qty: it.qty, price: 0, expiry: expiry || '', boughtDate: '', note: (expiry ? '소비기한 ' + expiry + ' · ' : '') + '감자 말로 기록 (0원)', tip: tip }
      });
    });
    return out;
  }
  function parseActions(text, ctx) {
    var t = norm(text);
    if (!t) return null;
    var actions = [];
    // 1) 문법적으로 복합 문장이면 절로 나눈다
    var clauses = splitClauses(t);
    if (clauses.length === 1 && /(?:냉장고|냉동|팬트리|약|영양제)/.test(t) && /(?:넣어|담아|채워|추가|등록|넣어\s*줘)/.test(t) && /(?:랑|와|과|하고|이랑|및|,)/.test(t)) {
      // 이름 나열이 있는데 절이 안 나뉜 경우 그대로 life 처리
      if (txIntent(t) && /(?:만|천|백)?\s*원/.test(t)) {
        // "이마트 3만원 산거 우유랑 두부 냉장고" 같은 변형 — 금액 앞뒤로 자른다
        var idx = t.search(/(?:냉장고|냉동|팬트리)/);
        if (idx > 0) clauses = [t.slice(0, idx).trim(), t.slice(idx).trim()];
      }
    }
    clauses.forEach(function (cl) {
      var isTx = txIntent(cl) && !(!lifeIntent(cl) ? false : false);
      var isLife = lifeIntent(cl);
      if (isTx && isLife) {
        // 한 절에 둘 다 — 금액 부분 앞은 tx, 뒤는 life 로
        var mAmt = /(\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원)/.exec(cl);
        if (mAmt) {
          var txPart = cl.slice(0, mAmt.index + mAmt[0].length + 14).replace(/(?:사고|쓰고|넣고|하고)/, ' ').trim();
          var rest = cl.slice(mAmt.index + mAmt[0].length);
          var txA = buildTxAction(txPart, ctx, t); if (txA) actions.push(txA);
          var restLife = rest.replace(/^(?:\s*(?:에|에서|로|으로|사고|쓰고|결제하고|결제|내고|냈고|샀고))*\s*/, '');
          buildLifeActions(restLife, ctx).forEach(function (a) { actions.push(a); });
          return;
        }
      }
      if (isTx) { var a = buildTxAction(cl, ctx, t); if (a) actions.push(a); return; }
      if (isLife) {
        var ls = buildLifeActions(cl, ctx);
        ls.forEach(function (x) { actions.push(x); });
        return;
      }
    });
    if (!actions.length) return null;
    // 같은 품목 중복 제거
    var seen = {}; actions = actions.filter(function (a) { var k = a.kind + ':' + (a.data && a.data.name || a.data && a.data.title || ''); if (seen[k]) return false; seen[k] = 1; return true; });
    return actions;
  }

  /* ============================================================
   * 8) 통합 해석 — interpret / execute
   * ============================================================ */
  function interpret(rawText, opts) {
    opts = opts || {};
    var text = String(rawText == null ? '' : rawText).replace(/\s+/g, ' ').trim();
    if (!text) return { kind: 'none' };
    // 🗣️ 전국 사투리 정규화 (확장 규칙 + 앱 명령 사전) — 가장 먼저
    var t = dialectNormalize(text);
    t = t.replace(/([가-힣A-Za-z0-9])(치아라|치워라|치우라|지워\s*부러|지워\s*뿌라|지워버려)/g, '$1 지워 줘');
    // 🎤 받아쓰기 “30,000원” 같은 쉼표 금액은 로컬 파서가 읽도록 숫자만 남긴다
    t = t.replace(/(?<=\d),(?=\d{3})/g, '');
    t = norm(t);

    // 🔀 한 문장 복합 명령 — “스타벅스 4,500원 기록하고 이번 달 카페 얼마야?”
    if (!(opts && opts.skipMulti)) {
      var mu = null; try { mu = splitMultiCommand(t); } catch (eMu) {}
      if (mu) return mu;
    }

    // 0) 🔁 영수증 유통기한 전부/그만 묻기 말 명령
    if (/(유통\s*기한|소비\s*기한).*(그만|묻지\s*마|묻지\s*말|물어보지\s*마|안\s*물어|끄|중지|꺼)/.test(t) || /(영수증\s*유통기한|유통기한)\s*(을|는|은)?\s*(그만|꺼|끄)/.test(t)) {
      return { kind: 'expiry-mute', all: true, text: t };
    }
    if (/(유통\s*기한|소비\s*기한).*(다시\s*물어|물어\s*봐|물어줘|켜\s*줘|다시\s*묻)/.test(t)) return { kind: 'expiry-unmute', text: t };

    // 1) 📷 사진·촬영 의도 (단 “연말정산 서류 어디 올려?” 같은 길잡이 질문은 길잡이 먼저)
    if (/어디/.test(t)) { var gq0 = null; try { gq0 = guideQuery(t); } catch (e0g) {} if (gq0) return gq0; }
    var pi = photoIntent(t);
    if (pi) return pi;

    // 2) 🇰🇷 영수증 유통기한 일괄 채우기 — 대기 품목이 있고 날짜가 들어 있으면
    var pend = pendingExpiry();
    if (pend.length && /\d{1,2}\s*월\s*\d{1,2}\s*일|\d{4}-\d{2}-\d{2}/.test(t)) {
      var pairs = parseExpiryFill(t, pend.length ? pend : null);
      if (pairs.length && pairs.some(function (p) { return p.item; })) return { kind: 'expiry', pairs: pairs, text: t };
    }
    // 냉장고 품목 유통기한 바로 채우기 — "우유 1월 5일, 두부 12월 30일" (대기 없이도 냉장고에 있는 품목이면)
    if (/^[^]{0,60}?\d{1,2}\s*월\s*\d{1,2}\s*일/.test(t) && !/(썼|샀|냈|결제|바꿔|고쳐|지워)/.test(t)) {
      var p2a = parseExpiryFill(t, null);
      if (p2a.length && p2a.some(function (p) { return p.item; })) return { kind: 'expiry', pairs: p2a, text: t };
    }

    // 2-b) 🙈 안 쓰는 탭 숨기기/보이기
    var thi = tabHideIntent(t);
    if (thi) return thi;
    // 2-c) 🐾 반려동물 이름 ↔ 식재료 이름 문맥이 뚜렷하지 않으면 1탭 선택으로 묻는다 (학습 데이터는 내 기기에만)
    var prc = petRouteCheck(t);
    if (prc) return prc;

    // 3-a) 🛒 최저가 찾기/구매 요청은 앱 명령(검색 열기 등)보다 먼저 감자가 잡는다
    var shq0 = null; try { shq0 = shopQuery(t); } catch (eSh0) {}
    if (shq0) return shq0;

    // 3) ↩️ 되돌리기 / 취소
    if (/(되돌려|되돌리|원복|원래대로|돌려\s*줘|실행\s*취소|^취소$|^방금\s*취소|방금\s*거\s*취소|아까\s*거\s*취소|그거\s*취소)/.test(t)) {
      var u = getUndo();
      if (u && (u.byGamja || u.ops.length > 1)) return { kind: 'undo', text: t };
      return { kind: 'none' };
    }
    // "방금 거 지워 줘" — 감자가 수정·삭제한 직후면 그 작업을 되돌린다
    if (/^(?:방금|아까|직전)\s*(?:거|그거|것|기록|작업)?\s*(?:을|를)?\s*(?:지워|지우|없애|삭제|취소)\s*(?:줘|줘요|주세요)?\??$/.test(t)) {
      var u2 = getUndo();
      if (u2 && u2.byGamja) return { kind: 'undo', text: t };
      return { kind: 'none' };
    }

    // 3-a-2) 🏠 공용 가계부 · 가족 공유 방 (아이폰 연결 · 내 코드 알려 줘 · 공용 가계부 시작할래)
    var shi = null; try { shi = shareIntent(t); } catch (eShi) {}
    if (shi) return shi;

    // 3-b) 🗣️ 앱 기능 명령(냉장고 칸 모드·카드 실적 설정·탭 열기·잠금·퀵바 등)은 기존 앱 명령이 먼저 처리하도록 양보
    //      (단 ‘방금 거 지워/바꿔’ 같은 직전 기록 명령과, 금액이 섞인 기록 문장은 감자 두뇌가 처리)
    try {
      var acPre = window.WooriAppCommands && WooriAppCommands.interpret ? WooriAppCommands.interpret(t) : null;
      if (acPre && acPre.hasCommand && acPre.ambiguous) return { kind: 'none' };   // 모호한 앱 명령 → 앱 명령의 후보 선택 팝업에 양보
      if (acPre && acPre.hasCommand && !acPre.ambiguous && acPre.command && acPre.command.id && !/^(undo_last|last_edit:)/.test(String(acPre.command.id))) {
        var residP = String(acPre.residualText || '').trim();
        if (!residP || !/\d/.test(residP)) return { kind: 'none' };
      }
    } catch (eAcPre) {}

    // 3-b2) 🚿 필터 교체일 리셋 · 🔁 고정비 반복 등록 · 📦 재고 차감/맞춤 (조회·수정보다 먼저)
    var flr = null; try { flr = tryFilterReplace(t); } catch (eFlr) {}
    if (flr) return flr;
    var fxa = null; try { fxa = tryFixedAdd(t); } catch (eFxa) {}
    if (fxa) return fxa;
    var stk = null; try { stk = tryStockAdjust(t); } catch (eStk) {}
    if (stk) return stk;

    // 3-c) ✏️ 수정 · 🗑️ 삭제 — “넷플릭스 구독 해지해 줘”·“우유 유통기한 …”·“쿠팡 지워 줘”는 조회보다 먼저 처리한다
    var edPre = null; try { edPre = tryEdit(t); } catch (e3p) {}
    if (edPre) return edPre;
    var dlPre = null; try { dlPre = tryDelete(t); } catch (e4p) {}
    if (dlPre) return dlPre;

    // 4) 📒 조회 — 비교 질문 → 소비 코칭·메뉴 추천 → 가계부(날짜·기간·지출/수입/소비/얼마 질문 우선) → 길잡이 → 생활
    //    🧮 복수 날짜·제외·비교·통계 원천 엔진(v1.0.209)이 해당되면 비교 질문보다 먼저 정확히 답한다
    var mqx = null; try { mqx = multiAxisQuery(t); } catch (eMx) { mqx = null; }
    if (mqx) return mqx;
    var cmpq = null; try { cmpq = compareQuery(t); } catch (eCmp) {}
    if (cmpq) return cmpq;
    var cq = null; try { cq = coachQuery(t); } catch (eCq) {}
    if (cq) return cq;
    var dq = null; try { dq = dinnerQuery(t); } catch (eDq) {}
    if (dq) return dq;
    // 🎁 경조사·생신 · 🚗 자동차보험 만기 · 🏠 집 계약(보증금) 조회 — 가계부 ‘이번 달’ 조회보다 먼저
    var otq = null; try { otq = otherTabQuery(t); } catch (eOtq) {}
    if (otq) return otq;
    // 🔎 전 탭 품목 단독 조회 · 생활 동의어 · 발음 오차 퍼지 매칭 · 잔액/수익/공제/약/접종 (2026-12-28)
    var ilq = null; try { ilq = detailLookupQuery(t); } catch (eIlq) {}
    if (ilq) return ilq;
    // 💳 카드 약칭(예: “신한”)이 여러 카드에 걸리면 대충 답하지 않고 1탭 선택으로 되묻는다
    var cardAsk = null;
    try { cardAsk = (!/카드\s*실적/.test(t) && !/\d[\d,]*(?:\.\d+)?\s*(?:만|천|백|억)?\s*원/.test(t) && /(얼마|쓴|썼|지출|내역|조회|알려|봐|나와|나갔)/.test(t)) ? cardMentionIn(t) : null; } catch (eCardAsk) {}
    if (cardAsk && cardAsk.kind === 'partial') {
      return { kind: 'clarify', icon: '💳', title: '💳 ‘' + cardAsk.token + '’이(가) 어떤 카드인지 골라 주세요',
        lines: ['어느 카드인지 고르면 이 기기에 ‘' + cardAsk.token + ' → 카드명’으로 기억해서 다음부터는 바로 알아들어요.'],
        options: cardAsk.matches.map(function (c) { return { key: 'card', label: String(c.name), value: String(c.name) }; }),
        learn: { keyword: cardAsk.token }, after: 'rerun', then: t };
    }
    // 🛡️ “보험 얼마 나와?” · 🔁 “넷플릭스 얼마야” → 보험·고정비 탭 기준으로 먼저 답한다 (가계부 카테고리 조회보다 우선)
    if (/보험/.test(t) && /(나와|나가|납입|보험료|가입|만기|목록|뭐|어떤|몇|얼마)/.test(t) && !/썼\b|지출|결제|이번\s*달.*보험.*썼/.test(t)) {
      var insq = null; try { insq = lifeQuery(t); } catch (eInsq) {}
      if (insq) return insq;
    }
    var fpq = null; try { fpq = fixedPlanQuery(t); } catch (eFpq) {}
    if (fpq) return fpq;
    var lq = null; try { lq = ledgerQuery(t); } catch (e1) {}
    if (lq) return lq;
    // 4-b) 🧭 길잡이
    var gq = guideQuery(t);
    if (gq) return gq;
    var sq = null; try { sq = lifeQuery(t); } catch (e2) {}
    if (sq) return sq;

    // 6) ✏️ 수정 → 🗑️ 삭제
    var ed = null; try { ed = tryEdit(t); } catch (e3) {}
    if (ed) return ed;
    var dl = null; try { dl = tryDelete(t); } catch (e4) {}
    if (dl) return dl;

    // 7) 🧾 기록(단일·복합) → 0원 로컬 action
    var acts = null; try { acts = parseActions(t, opts.ctx); } catch (e5) {}
    if (acts && acts.length) return { kind: 'actions', actions: acts, text: t };

    return { kind: 'none' };
  }

  /** 즉시 실행형 의도(조회·길잡이·수정·삭제·되돌리기·유통기한·사진확인·학습)를 실행한다 */
  function execute(intent, opts) {
    opts = opts || {};
    intent = intent || {};
    var out = { ok: false, icon: '🐱', title: '', message: '', lines: [], undo: false, focus: null, needsPhotoChoice: false };
    function reloadAll() { try { if (window.WooriAppHooks && window.WooriAppHooks.reloadAll) window.WooriAppHooks.reloadAll(); } catch (e) {} }
    function toast(msg, undoFn) {
      out.message = msg;
      try {
        if (undoFn && window.WooriAppHooks && window.WooriAppHooks.undoToast) window.WooriAppHooks.undoToast(msg, undoFn, 9000, '↩️ 되돌리기');
        else if (window.WooriAppHooks && window.WooriAppHooks.toast) window.WooriAppHooks.toast(msg);
      } catch (e) {}
    }
    var k = intent.kind;
    if (k === 'clarify') {
      out.ok = true; out.icon = intent.icon || '🤔'; out.title = intent.title || '🤔 헷갈려요 — 골라 주세요';
      out.lines = intent.lines || []; out.message = ''; out.text = intent.then || intent.text || '';
      out.choices = (intent.options || []).map(function (o, i) { return { key: 'clarify:' + i, label: o.label, primary: i === 0 }; });
      try { window.__gamjaClarifyPending = intent; } catch (eCl) {}
      return out;
    }
    if (k === 'fallback-ai') {
      out.ok = true; out.icon = '🤖'; out.title = intent.title || '🤖 조건을 정확히 못 읽었어요';
      out.lines = intent.lines || []; out.message = ''; out.text = intent.text || '';
      out.choices = [{ key: 'ask-ai', label: '🤖 AI에게 묻기', primary: true }, { key: 'say-again', label: '🎙️ 다시 말하기' }, { key: 'record-open', label: '📝 기록으로 적기' }];
      return out;
    }
    if (k === 'filter-reset') {
      var fraw = readPrefix('home_filter_').map(function (e) { return { key: e.key, obj: e.obj }; }).filter(function (x) { return x.obj && x.obj.name && !x.obj.deleted; });
      var want = intent.keys || []; if (intent.key) want = [intent.key];
      var beforeF = snapshotKeys(); var changedF = [];
      var isoF = intent.iso || todayIso();
      want.forEach(function (kk) {
        var ent = fraw.filter(function (x) { return x.key === kk; })[0]; if (!ent) return;
        var o = ent.obj; var hist = Array.isArray(o.history) ? o.history.filter(function (dd) { return /^\d{4}-\d{2}-\d{2}$/.test(dd); }) : [];
        if (!hist.length && o.lastDate && /^\d{4}-\d{2}-\d{2}$/.test(o.lastDate)) hist.push(o.lastDate);
        if (hist.indexOf(isoF) < 0) hist.push(isoF);
        hist.sort();
        o.history = hist; o.lastDate = hist[hist.length - 1];
        try { LS.setItem(ent.key, JSON.stringify(o)); changedF.push({ name: o.name, lastDate: o.lastDate, cycleDays: Number(o.cycleDays) || 60 }); } catch (e) {}
      });
      if (!changedF.length) { out.ok = false; out.icon = '🚿'; out.title = '🚿 필터 교체'; out.lines = ['교체할 필터를 찾지 못했어요']; return out; }
      saveUndo(diffSnapshot(beforeF, snapshotKeys()), '‘' + changedF[0].name + '’ 필터 교체일', { byGamja: true, kind: 'edit' });
      reloadAll();
      out.ok = true; out.undo = true; out.icon = '🚿'; out.title = '🚿 필터 교체일을 맞췄어요';
      out.lines = changedF.map(function (c) {
        var nxt = addIso(c.lastDate, c.cycleDays);
        return '‘' + c.name + '’ 최근 교체일 → ' + c.lastDate + ' · 다음 교체 ' + nxt + ' (' + ddayTxt(diffDays(nxt)) + ')';
      });
      out.message = '🚿 ' + changedF.map(function (c) { return '‘' + c.name + '’'; }).join(', ') + ' 교체일을 ' + isoF + '(으)로 맞췄어요';
      toast(out.message, function () { undoLast(); reloadAll(); });
      return out;
    }
    if (k === 'fixed-add') {
      var beforeFa = snapshotKeys();
      var fplist = readPrefix('fplan_').map(function (e) { return { key: e.key, obj: e.obj }; }).filter(function (x) { return x.obj && !x.obj.deleted; });
      var exf = fplist.filter(function (x) { return normKey(x.obj.title) === normKey(intent.title); })[0];
      var fid = exf ? (exf.obj.id || exf.key) : ('fplan_' + Math.random().toString(36).slice(2, 8));
      var fkey = exf ? exf.key : fid;
      var fobj = exf ? exf.obj : { id: fid };
      fobj.title = intent.title; fobj.amount = intent.amount;
      if (intent.day) fobj.day = intent.day;
      fobj.category = intent.category || fobj.category || '고정비';
      fobj.active = true; fobj.updatedAt = todayIso();
      try { LS.setItem(fkey, JSON.stringify(fobj)); } catch (e) {}
      saveUndo(diffSnapshot(beforeFa, snapshotKeys()), '‘' + intent.title + '’ 고정비 등록', { byGamja: true, kind: 'save' });
      reloadAll();
      out.ok = true; out.undo = true; out.icon = '🔁'; out.title = '🔁 고정비에 넣었어요';
      out.lines = ['‘' + intent.title + '’ ' + won(intent.amount) + (intent.day ? ' · 매달 ' + intent.day : '') + ' · ' + (intent.category || '고정비'), '이번 달 낼 고정비 목록에 바로 보여요.'];
      out.message = '🔁 ‘' + intent.title + '’ ' + won(intent.amount) + '을(를) 고정비에 넣었어요';
      toast(out.message, function () { undoLast(); reloadAll(); });
      return out;
    }
    if (k === 'answer') {
      out.ok = true; out.icon = intent.icon || '🐱'; out.title = intent.title || ''; out.lines = intent.lines || []; out.focus = intent.focus || null;
      if (intent.focus && intent.focus.tab) out.tab = intent.focus.tab;
      out.focusSel = intent.focus && intent.focus.sel || '';
      out.message = '';
      if (intent.choices && intent.choices.length) out.choices = intent.choices;
      if (intent.askShare) out.askShare = true;
      if (intent.listScroll) out.listScroll = true;
      if (intent.ask) out.ask = intent.ask;
      if (intent.code) out.code = intent.code;
      if (intent.shareOpen) { try { if (window.HouseSync && typeof window.HouseSync.open === 'function') window.HouseSync.open(); } catch (eSh1) {} out.message = intent.message || out.message; }
      return out;
    }
    if (k === 'share-code' || k === 'share-start' || k === 'share-open') {
      var shr = null; try { shr = shareExecute(intent); } catch (eShr) {}
      if (shr) {
        out.ok = !!shr.ok; out.icon = shr.icon || '🏠'; out.title = shr.title || ''; out.lines = shr.lines || []; out.message = shr.message || '';
        if (shr.choices) out.choices = shr.choices;
        if (shr.code) out.code = shr.code;
        if (shr.askShare) out.askShare = true;
        if (shr.shareOpen) {
          try { if (window.HouseSync && typeof window.HouseSync.open === 'function') window.HouseSync.open(); } catch (eSh2) {}
          try { if (window.WooriAppHooks && WooriAppHooks.toast) WooriAppHooks.toast(out.message || '🏠 공유 창을 열었어요'); } catch (eSh3) {}
        }
        return out;
      }
    }
    if (k === 'guide') {
      out.ok = true; out.icon = '🧭'; out.title = intent.name || '🧭 길잡이'; out.lines = [intent.msg || ''];
      if (intent.special === 'rules') { try { if (window.WooriAssistant && WooriAssistant.rules) WooriAssistant.rules(); } catch (e) {} }
      else if (intent.special === 'settings') { try { if (window.WooriAppHooks && WooriAppHooks.runCommand) WooriAppHooks.runCommand('open_settings'); } catch (e) {} }
      else if (intent.tab) {
        try { if (window.WooriAppHooks && WooriAppHooks.switchHub) WooriAppHooks.switchHub(intent.tab); else if (window.WooriAIApp && WooriAIApp.switchHub) WooriAIApp.switchHub(intent.tab); } catch (e) {}
        out.tab = intent.tab;
        out.focusSel = intent.sel || '';
      }
      out.message = intent.msg || '';
      toast(out.message);
      return out;
    }
    if (k === 'undo') {
      var ur = undoLast();
      out.ok = !!ur.ok; out.icon = '↩️'; out.title = '↩️ 되돌리기'; out.lines = [ur.message];
      reloadAll(); toast(ur.message);
      return out;
    }
    if (k === 'expiry-mute') {
      muteExpiry([], true); out.ok = true; out.icon = '🙅'; out.title = '🧾 영수증 유통기한 묻기 끄기';
      out.lines = ['앞으로 영수증·사진으로 들어온 품목의 유통기한은 먼저 묻지 않을게요.', '다시 물어보게 하려면 “영수증 유통기한 다시 물어봐”라고 말해 주세요.']; out.message = '🙅 앞으로 유통기한은 묻지 않을게요';
      toast(out.message); return out;
    }
    if (k === 'expiry-unmute') {
      unmuteExpiry(); out.ok = true; out.icon = '🔔'; out.title = '🧾 영수증 유통기한 다시 묻기';
      out.lines = ['다시 영수증 품목의 유통기한을 먼저 물어볼게요.']; out.message = '🔔 유통기한 다시 물어보기 켜짐';
      toast(out.message); return out;
    }
    if (k === 'expiry') {
      var before = snapshotKeys();
      var ap = applyExpiryFill(intent.pairs || []);
      var after = snapshotKeys();
      var ops = diffSnapshot(before, after);
      if (ops.length) saveUndo(ops, '유통기한 입력', { byGamja: true, kind: 'expiry' });
      reloadAll();
      var okLines = ap.ok.map(function (x) { return '✅ ' + x.name + ' → ' + x.date; });
      var missLines = ap.miss.map(function (n) { return '❓ ‘' + n + '’은 냉장고에서 못 찾았어요'; });
      out.ok = ap.ok.length > 0; out.icon = '🧾'; out.title = '🧾 유통기한 ' + ap.ok.length + '개를 채웠어요'; out.lines = okLines.concat(missLines);
      out.message = ap.ok.length ? ('🧾 유통기한 ' + ap.ok.length + '개를 채웠어요: ' + ap.ok.map(function (x) { return x.name + ' ' + x.date; }).join(', ')) : '유통기한을 채울 품목을 못 찾았어요';
      out.undo = out.ok;
      toast(out.message, out.ok ? function () { undoLast(); reloadAll(); } : null);
      if (ap.ok.length) setLastCtx({ kind: 'fridge', id: ap.ok[0].name, title: ap.ok[0].name });
      return out;
    }
    if (k === 'photo') {
      out.ok = true; out.icon = '📷'; out.title = '📷 사진 올리기'; out.needsPhotoChoice = true; out.photoIntent = intent;
      out.message = '';
      return out;
    }
    if (k === 'tab-hide' || k === 'tab-show') return tabHideExecute(intent);
    if (k === 'shop') return shopExecute(intent);
    if (k === 'context-ask') {
      out.ok = true; out.icon = '🐾'; out.title = '🐾 ‘' + intent.name + '’ — 반려동물일까요, 식재료일까요?'; out.needsContextChoice = true; out.stateName = intent.name;
      out.lines = ['어느 쪽인지 골라 주시면 다음부터는 문맥으로 자동으로 알아들어요.']; out.message = '';
      return out;
    }
    if (k === 'edit') return execEdit(intent, out, reloadAll, toast);
    if (k === 'delete') return execDelete(intent, out, reloadAll, toast);
    if (k === 'edit-ask') {
      var eitem = (intent.items || [])[0];
      if (!eitem) return out;
      out.ok = true; out.action = 'open-edit'; out.item = eitem;
      out.icon = '✏️'; out.title = '✏️ ‘' + eitem.title + '’ ' + won(eitem.amount) + '원';
      out.lines = ['수정 창을 열었어요. 바꿀 내용을 고치고 저장해 주세요.'];
      out.message = '';
      return out;
    }
    if (k === 'pick-tx') {
      var pitems = intent.items || [];
      var pname = String(intent.cand || '').trim() || (intent.action === 'edit' ? '수정할' : '');
      out.ok = true; out.icon = '🧐'; out.title = '🧐 어떤 내역일까요?';
      out.lines = [intent.action === 'delete'
        ? ('‘' + pname + '’ 내역이 여러 건 있어요. 어떤 걸까요?')
        : ('‘' + pname + '’ 내역이 여러 건 있어요. 어떤 걸 바꿀까요?')];
      if (intent.action === 'edit-ask') out.lines.push('고르면 수정 창이 열려요.');
      out.choices = pitems.map(function (x, i) {
        return { key: 'pick-tx:' + i, label: String(x.date).slice(5) + ' ' + x.title + ' · ' + won(x.amount), primary: i === 0 };
      });
      out.message = '';
      try { window.__gamjaPickPending = intent; } catch (ePk) {}
      return out;
    }
    if (k === 'delete-confirm') {
      var citems = intent.items || [];
      var ctot = citems.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
      out.ok = true; out.icon = '🗑️'; out.title = '🗑️ 모두 삭제할까요?';
      out.lines = [citems.length + '건(합계 ' + won(ctot) + ') 찾았어요. 정말 모두 삭제할까요?']
        .concat(citems.slice(0, 5).map(function (x) { return '· ' + String(x.date).slice(5) + ' ' + x.title + ' ' + won(x.amount); }));
      if (citems.length > 5) out.lines.push('… 외 ' + (citems.length - 5) + '건');
      out.choices = [{ key: 'bulk-delete', label: '🗑️ 모두 삭제', primary: true }, { key: 'dismiss', label: '취소' }];
      out.message = '';
      try { window.__gamjaBulkPending = intent; } catch (eBp) {}
      return out;
    }
    return out;
  }

  function execEdit(intent, out, reloadAll, toast) {
    out.icon = '✏️'; out.title = '✏️ 기록 수정';
    if (intent.target === 'fridge') {
      var item = intent.item; var key = LS.getItem('custom_' + item.id) ? ('custom_' + item.id) : ('item_' + item.id);
      var obj = readJSON(key, null); if (!obj) { out.lines = ['품목을 찾지 못했어요']; return out; }
      var before = snapshotKeys();
      obj.expiry = intent.value; obj.kind = 'exact';
      LS.setItem(key, JSON.stringify(obj));
      var ops = diffSnapshot(before, snapshotKeys());
      saveUndo(ops, '‘' + obj.name + '’ 유통기한 변경', { byGamja: true, kind: 'edit' });
      reloadAll();
      out.ok = true; out.lines = ['‘' + obj.name + '’ 유통기한 → ' + intent.value];
      out.message = '✏️ ‘' + obj.name + '’ 유통기한을 ' + intent.value + '(으)로 바꿨어요';
      toast(out.message, function () { undoLast(); reloadAll(); });
      setLastCtx({ kind: 'fridge', id: obj.id, name: obj.name });
      out.undo = true;
      return out;
    }
    if (intent.target === 'med') {
      var m = intent.item; var mk = LS.getItem('med_item_' + m.id) ? ('med_item_' + m.id) : (LS.getItem(m.id) ? m.id : ('med_item_' + m.id)); var mo = readJSON(mk, null); if (!mo) { out.lines = ['약을 찾지 못했어요']; return out; }
      var beforeM = snapshotKeys(); mo.times = intent.value; LS.setItem(mk, JSON.stringify(mo));
      saveUndo(diffSnapshot(beforeM, snapshotKeys()), '‘' + mo.name + '’ 복용 시간 변경', { byGamja: true, kind: 'edit' });
      reloadAll(); out.ok = true; out.lines = ['‘' + mo.name + '’ 복용 시간 → ' + intent.value];
      out.message = '✏️ ‘' + mo.name + '’ 복용 시간을 ' + intent.value + '(으)로 바꿨어요';
      toast(out.message, function () { undoLast(); reloadAll(); }); out.undo = true; return out;
    }
    // 가계부 기록 수정
    var items = intent.items || []; if (!items.length) return out;
    var field = intent.field, val = intent.value;
    var flabel = { who: '결제자', amount: '금액', category: '카테고리', method: '결제수단', title: '내용', date: '날짜', noteAdd: '메모' }[field] || field;
    var beforeT = snapshotKeys();
    var changed = [];
    items.forEach(function (it) {
      var key = 'tx_' + it.id; var o = readJSON(key, null) || readJSON(it.id, null);
      var realKey = LS.getItem('tx_' + it.id) ? ('tx_' + it.id) : it.id;
      o = readJSON(realKey, null); if (!o) return;
      if (field === 'amount') o.amount = Math.round(Number(val) || 0);
      else if (field === 'who') o.who = String(val);
      else if (field === 'category') o.category = String(val);
      else if (field === 'method') { o.method = String(val); if (intent.cardName) o.note = (o.note ? o.note + ' · ' : '') + intent.cardName + ' 결제'; }
      else if (field === 'title') o.title = String(val);
      else if (field === 'date') o.date = String(val);
      else if (field === 'noteAdd') o.note = (o.note ? o.note + ' · ' : '') + String(val);
      else return;
      LS.setItem(realKey, JSON.stringify(o));
      changed.push(o);
    });
    if (!changed.length) return out;
    // 🧠 같은 가게 학습 규칙도 함께 교정 (카테고리·결제수단·결제자) — 되돌리기 스냅샷보다 먼저 저장해야 되돌릴 때 규칙도 같이 원복된다
    var ruleNote = '';
    try {
      if ((field === 'category' || field === 'method' || field === 'who') && window.WooriAILearningRules && WooriAILearningRules.applyCommands) {
        var res = WooriAILearningRules.applyCommands([{ action: 'upsert', field: field, keyword: String(changed[0].title || ''), result: String(val) }], { categories: [], methods: [] });
        if (res && res.length) ruleNote = ' · 학습 규칙도 함께 교정했어요';
      }
    } catch (e) {}
    // 👎 공동 사전 추천과 다른 값으로 고쳤으면 그 추천을 내린다 (오염 방어)
    try {
      if (field === 'category' && window.WooriCommunityDict && typeof window.WooriCommunityDict.lookup === 'function' && typeof window.WooriCommunityDict.downvote === 'function') {
        var cdPrev = window.WooriCommunityDict.lookup(changed[0].title);
        if (cdPrev && cdPrev !== String(val)) window.WooriCommunityDict.downvote(changed[0].title, cdPrev);
      }
    } catch (eCd) {}
    var opsT = diffSnapshot(beforeT, snapshotKeys());
    saveUndo(opsT, field === 'date' && intent.moveFrom ? ('‘' + (changed[0].title || '') + '’ 날짜 이동') : ('‘' + (changed[0].title || '') + '’ ' + flabel + ' 변경'), { byGamja: true, kind: 'edit' });
    reloadAll();
    try { if (window.WooriTxUtil && WooriTxUtil.markLastSaved) WooriTxUtil.markLastSaved(changed[0]); } catch (e2) {}
    setLastCtx({ kind: 'tx', id: changed[0].id, title: changed[0].title });
    out.ok = true; out.undo = true;
    var vshow = field === 'amount' ? won(val) : val;
    if (field === 'date' && intent.moveFrom) {
      out.title = '🗓️ 날짜 이동';
      out.lines = changed.map(function (c) { return '🗓️ ‘' + c.title + '’ ' + won(c.amount) + ': ' + dateLabelOf(intent.moveFrom) + ' → ' + dateLabelOf(c.date); });
      out.message = '🗓️ ‘' + changed[0].title + '’을(를) ' + dateLabelOf(intent.moveFrom) + '에서 ' + dateLabelOf(changed[0].date) + '(으)로 옮겼어요';
      toast(out.message, function () { undoLast(); reloadAll(); });
      return out;
    }
    out.title = '✏️ 기록 수정';
    out.lines = changed.map(function (c) { return '‘' + c.title + '’ ' + c.date + ' · ' + won(c.amount) + ' → ' + flabel + ' ' + vshow; });
    out.message = '✏️ ‘' + changed[0].title + '’ ' + flabel + '을(를) ' + vshow + '(으)로 바꿨어요' + ruleNote;
    toast(out.message, function () { undoLast(); reloadAll(); });
    return out;
  }

  function execDelete(intent, out, reloadAll, toast) {
    out.icon = '🗑️'; out.title = '🗑️ 기록 삭제';
    if (intent.target === 'sub') {
      var sitem = intent.item || {}; var skey = sitem.key;
      if (!skey) return out;
      var beforeS = snapshotKeys();
      if (sitem.store === 'fplan') { var so = readJSON(skey, null) || { id: sitem.id }; so.deleted = true; try { LS.setItem(skey, JSON.stringify(so)); } catch (eS0) {} }
      else { try { LS.removeItem(skey); } catch (eS1) {} }
      saveUndo(diffSnapshot(beforeS, snapshotKeys()), '‘' + sitem.title + '’ 구독 해지', { byGamja: true, kind: 'delete' });
      reloadAll(); out.ok = true; out.undo = true;
      out.title = '🗑️ 구독·고정비 해지';
      out.lines = ['🔁 ‘' + sitem.title + '’ 구독·고정비를 목록에서 뺐어요' + (sitem.amount ? ' (예정 ' + won(sitem.amount) + ')' : '')];
      out.message = '🗑️ ‘' + sitem.title + '’ 구독을 해지했어요';
      toast(out.message, function () { undoLast(); reloadAll(); });
      return out;
    }
    if (intent.target === 'med') {
      var mitem = intent.item || {}; var mkey = LS.getItem('med_item_' + mitem.id) ? ('med_item_' + mitem.id) : (LS.getItem(mitem.id) ? mitem.id : null);
      if (!mkey) return out;
      var beforeM2 = snapshotKeys(); try { LS.removeItem(mkey); } catch (eMd) {}
      saveUndo(diffSnapshot(beforeM2, snapshotKeys()), '‘' + mitem.name + '’ 약·영양제 삭제', { byGamja: true, kind: 'delete' });
      reloadAll(); out.ok = true; out.undo = true;
      out.title = '🗑️ 약·영양제 삭제';
      out.lines = ['💊 ‘' + mitem.name + '’을(를) 목록에서 뺐어요'];
      out.message = '🗑️ ‘' + mitem.name + '’ 약·영양제를 삭제했어요';
      toast(out.message, function () { undoLast(); reloadAll(); });
      return out;
    }
    if (intent.target === 'fridge') {
      if (!intent.item) { out.ok = false; out.lines = ['냉장고에서 ‘' + (intent.cand || '그 품목') + '’을(를) 찾지 못했어요']; out.message = '냉장고에서 품목을 찾지 못했어요'; return out; }
      var item = intent.item; var key = LS.getItem('custom_' + item.id) ? ('custom_' + item.id) : ('item_' + item.id);
      var obj = readJSON(key, null); if (!obj) return out;
      var before = snapshotKeys(); LS.removeItem(key);
      saveUndo(diffSnapshot(before, snapshotKeys()), '‘' + obj.name + '’ 냉장고에서 빼기', { byGamja: true, kind: 'delete' });
      reloadAll(); out.ok = true; out.undo = true;
      out.lines = ['냉장고에서 ‘' + obj.name + '’을(를) 뺐어요']; out.message = '🗑️ 냉장고에서 ‘' + obj.name + '’을(를) 뺐어요';
      toast(out.message, function () { undoLast(); reloadAll(); });
      return out;
    }
    if (!(intent.items || []).length && intent.missing) {
      out.ok = false; out.title = '🗑️ 기록 삭제';
      if (!intent.cand && intent.dateIso) {
        out.message = dateLabelOf(intent.dateIso) + '에는 지출 기록이 없어요';
        out.lines = [out.message, '다른 날짜거나 가게 이름을 함께 말해 주세요.'];
        return out;
      }
      out.message = (intent.dateIso ? dateLabelOf(intent.dateIso) + ' 기록 중 ' : '') + '‘' + (intent.cand || '') + '’를 찾지 못했어요';
      out.lines = [out.message, '날짜나 가게 이름을 다시 확인해 주세요.'];
      return out;
    }
    var items = intent.items || []; if (!items.length) return out;
    var beforeT = snapshotKeys(); var removed = [];
    items.forEach(function (it) {
      var realKey = LS.getItem('tx_' + it.id) ? ('tx_' + it.id) : it.id;
      if (LS.getItem(realKey)) { LS.removeItem(realKey); removed.push(it); }
    });
    if (!removed.length) return out;
    saveUndo(diffSnapshot(beforeT, snapshotKeys()), '‘' + removed[0].title + '’ 삭제', { byGamja: true, kind: 'delete' });
    try { if (window.WooriTxUtil && WooriTxUtil.clearLastSaved) WooriTxUtil.clearLastSaved(); } catch (e) {}
    reloadAll(); out.ok = true; out.undo = true;
    out.lines = removed.map(function (c) { return '🗑️ ' + c.date + ' · ' + c.title + ' ' + won(c.amount); });
    if (intent.dateIso) out.lines.push('🗓️ ' + dateLabelOf(intent.dateIso) + ' 기록에서 찾았어요');
    out.message = removed.length === 1 ? ('🗑️ ‘' + removed[0].title + '’ ' + won(removed[0].amount) + ' 기록을 지웠어요') : ('🗑️ 가계부 기록 ' + removed.length + '건을 지웠어요');
    toast(out.message, function () { undoLast(); reloadAll(); });
    return out;
  }

  /* ============================================================
   * 8-b) 🔤 생활 동의어 · 발음 오차(퍼지) · 전 탭 품목 단독 조회 (2026-12-28)
   * ------------------------------------------------------------
   * · "화장지 몇 개 있어" · "두루마이 휴지 몇 개 있어" · "달걀 몇 개야" 처럼
   *   탭 이름(냉장고·팬트리) 없이 품목만 물어도 찾아서 개수·위치·유통기한을 답한다.
   * · "비상금 통장에 얼마 있어" · "네이버페이 잔액 얼마야" · "ISA 지금 수익 얼마야" ·
   *   "올해 카드 공제 얼마나 채웠어" · "오늘 엽산 먹었어" · "감자 심장사상충 언제야" 같은
   *   단독 질문도 0원으로 답한다.
   * · 사용자가 [이대로 기억하기]로 가르친 동의어(gamja_synonyms_v1)를 함께 쓴다.
   * ============================================================ */
  var K_SYNONYMS = 'gamja_synonyms_v1';
  var K_PHRASE_LEARN = 'gamja_phrase_learn_v1';
  var SYN_GROUPS = [
    ['화장지', '두루마리 휴지', '두루마리', '롤휴지', '롤 화장지', '휴지'],
    ['생수', '물', '먹는물', '병물'],
    ['달걀', '계란'],
    ['우유', '밀크'],
    ['세탁세제', '빨래세제'],
    ['주방세제', '설거지세제', '식기세척제'],
    ['핸드워시', '손세정제'],
    ['키친타월', '키친타올', '페이퍼타월'],
    ['고무장갑', '주방장갑'],
    ['행주', '위생행주', '주방행주'],
    ['물티슈', '물휴지'],
    ['면도날', '면도기날'],
    ['클렌저', '폼클렌저', '세안제'],
    ['청소포', '물걸레 청소포', '물걸레포'],
    ['바디워시', '샤워젤'],
    ['종량제봉투', '쓰레기봉투'],
    ['사료', '캣푸드', '펫푸드'],
    ['스타벅스', '스벅']
  ];
  var _synIndexCache = null;
  function synIndex() {
    if (_synIndexCache) return _synIndexCache;
    var idx = {};
    function add(a, b) { a = normKey(a); b = normKey(b); if (!a || !b || a === b) return; if (!idx[a]) idx[a] = {}; idx[a][b] = 1; }
    SYN_GROUPS.forEach(function (g) {
      var keys = g.map(normKey).filter(Boolean);
      keys.forEach(function (k) { keys.forEach(function (o) { if (o !== k) add(k, o); }); });
    });
    var learned = readJSON(K_SYNONYMS, []);
    if (Array.isArray(learned)) learned.forEach(function (p) { if (p && p.from && p.to) { add(p.from, p.to); add(p.to, p.from); } });
    try { aliasRuleList().forEach(function (r) { if (r && r.keyword && r.result) add(r.keyword, r.result); }); } catch (e) {}
    _synIndexCache = idx;
    return idx;
  }
  function synonymKeysOf(k) { var idx = synIndex(); return idx[k] ? Object.keys(idx[k]) : []; }

  /** 🧠 단어·동의어만 학습 — 숫자·금액·개인정보(긴 번호·전화·이메일)는 저장하지 않는다 */
  function learnSynonym(from, to) {
    var f = String(from == null ? '' : from).replace(/\s+/g, ' ').trim().slice(0, 20);
    var tt = String(to == null ? '' : to).replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!f || !tt) return false;
    if (normKey(f) === normKey(tt)) return false;
    if (/[0-9]/.test(f) || /[0-9]/.test(tt)) return false;
    if (/@|https?:|01[016789]|계좌|비밀|주민|인증/.test(f + ' ' + tt)) return false;
    var arr = readJSON(K_SYNONYMS, []); if (!Array.isArray(arr)) arr = [];
    arr = arr.filter(function (p) { return p && !(normKey(p.from) === normKey(f) && normKey(p.to) === normKey(tt)); });
    arr.push({ from: f, to: tt, at: Date.now() });
    writeJSON(K_SYNONYMS, arr.slice(-200));
    _synIndexCache = null;
    return true;
  }
  function synonymList() { var a = readJSON(K_SYNONYMS, []); return Array.isArray(a) ? a : []; }

  /** 🗣️ 질문 의도 학습 (예: "~몇 개 있어" → 재고 조회) — 숫자·금액은 저장하지 않는다 */
  function learnQuestionIntent(info) {
    info = info || {};
    var kw = String(info.keyword == null ? '' : info.keyword).replace(/\s+/g, ' ').trim().slice(0, 24);
    if (!kw || /[0-9]/.test(kw)) return false;
    if (/@|https?:|01[016789]|계좌|비밀|주민|인증/.test(kw)) return false;
    var o = readJSON(K_PHRASE_LEARN, {}); if (!o || typeof o !== 'object') o = {};
    if (!Array.isArray(o.intents)) o.intents = [];
    o.intents = o.intents.filter(function (x) { return x && normKey(x.keyword) !== normKey(kw); });
    o.intents.push({ keyword: kw, intent: String(info.intent || '').slice(0, 60), kind: String(info.kind || '').slice(0, 20), at: Date.now() });
    if (o.intents.length > 100) o.intents = o.intents.slice(-100);
    writeJSON(K_PHRASE_LEARN, o);
    return true;
  }
  /** 🗣️ “이 말투는 질문이 아니라 기록” — 실제 저장까지 끝낸 말을 기억한다 */
  function learnRecordPhrase(text) {
    var t = norm(text); if (!t || t.length > 60) return false;
    var k = normKey(t).slice(0, 48); if (!k) return false;
    var o = readJSON(K_PHRASE_LEARN, {}); if (!o || typeof o !== 'object') o = {};
    if (!Array.isArray(o.records)) o.records = [];
    if (!o.records.some(function (x) { return normKey(x) === k; })) {
      o.records.push(t);
      if (o.records.length > 200) o.records = o.records.slice(-200);
    }
    writeJSON(K_PHRASE_LEARN, o);
    return true;
  }
  function isRecordPhrase(text) {
    var t = norm(text); if (!t) return false;
    var o = readJSON(K_PHRASE_LEARN, {}); if (!o || !Array.isArray(o.records)) return false;
    var k = normKey(t); if (!k) return false;
    return o.records.some(function (x) { var xk = normKey(x); return xk && (xk === k || (xk.length >= 5 && k.indexOf(xk) >= 0) || (k.length >= 5 && xk.indexOf(k) >= 0)); });
  }
  function learnedIntents() { var o = readJSON(K_PHRASE_LEARN, {}); return (o && Array.isArray(o.intents)) ? o.intents : []; }

  /* ---------------- 발음 오차(한 글자) · 품목 매칭 ---------------- */
  function editLe1(a, b) {
    if (a === b) return true;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    if (la === lb) {
      var diff = 0;
      for (var i = 0; i < la; i++) { if (a.charAt(i) !== b.charAt(i)) { diff++; if (diff > 1) return false; } }
      return diff === 1;
    }
    var s = la < lb ? a : b, l = la < lb ? b : a;
    var i2 = 0, j = 0, skips = 0;
    while (i2 < s.length && j < l.length) {
      if (s.charAt(i2) === l.charAt(j)) { i2++; j++; }
      else { skips++; j++; if (skips > 1) return false; }
    }
    return true;
  }
  var ITEM_UNIT_TOKEN = /^[0-9]+(?:\.[0-9]+)?(?:구|개|모|입|봉지|봉|팩|병|캔|통|l|ml|g|kg|장|알|줄|단|판|세트|박스|상자|롤|x[0-9]+)+$/i;
  function itemTokens(name) {
    return String(name || '').replace(/\s+/g, ' ').trim().split(/[\s\/·,()\[\]\-+]+/).map(normKey).filter(function (x) { return x && !ITEM_UNIT_TOKEN.test(x); });
  }
  var QUERY_STOP = ['있어', '있어요', '있나', '있나요', '있지', '있을까', '없어', '없어요', '없나', '없나요', '몇', '개', '개요', '개야', '개지', '개인지', '몇개', '얼마', '얼마나', '언제', '어디', '뭐', '뭔', '뭔데', '무슨', '어떤', '오늘', '이번', '이번달', '우리집', '우리', '집', '혹시', '남았어', '남았나', '남았', '남은', '떨어졌어', '떨어졌', '부족해', '부족한', '알려줘', '알려', '보여줘', '보여', '확인', '재고', '개수', '수량', '유통기한', '소비기한', '까지', '언제까지', '먹었어', '먹었나', '먹어', '먹을', '챙겼어', '돼', '지금', '좀', '그거', '거', '것', '안에', '에', '에서', '은', '는', '이', '가', '을', '를', '도', '의', '에', '로', '으로', '랑', '와', '과', '하고', '만', '야', '요', '카드', '현금', '통장', '계좌', '예산', '돈', '수입', '지출', '실적', '공제'];
  function queryTokens(text) {
    var out = [];
    String(text || '').replace(/[?!.,~"'()\[\]{}]/g, ' ').split(/\s+/).forEach(function (w) {
      var k = normKey(w); if (!k) return;
      var variants = [k];
      var stripped = k.replace(/(은|는|이|가|을|를|도|의|에|에서|엔|로|으로|랑|이랑|와|과|하고|만|까지|부터|보다|야|요)$/, '');
      if (stripped && stripped !== k && stripped.length >= 2) variants.push(stripped);
      variants.forEach(function (v) { if (v && out.indexOf(v) < 0) out.push(v); });
    });
    return out;
  }
  function itemCandidatesFromQuery(text) {
    var out = [];
    queryTokens(text).forEach(function (tk) {
      if (tk.length < 2) return;
      if (QUERY_STOP.indexOf(tk) >= 0) return;
      if (/^[0-9]+$/.test(tk)) return;
      if (out.indexOf(tk) < 0) out.push(tk);
    });
    return out;
  }
  /** 질문 문장과 품목 이름의 일치 점수 (정확 > 동의어 > 한 글자 발음 오차 > 부분 포함) */
  function matchScoreAgainstText(text, name) {
    var nm = normKey(name); if (!nm) return 0;
    var tn = normKey(text); if (!tn) return 0;
    if (nm.length >= 2 && tn.indexOf(nm) >= 0) return 100 + Math.min(nm.length, 20);
    var nameToks = itemTokens(name);
    var toks = queryTokens(text);
    var qVars = {};
    var phrases = [];
    toks.forEach(function (tk, i) {
      var lk = tk; if (lk) qVars[lk] = 1;
      synonymKeysOf(tk).forEach(function (s) { qVars[s] = 1; });
      if (i + 1 < toks.length) { var big = tk + toks[i + 1]; phrases.push(big); var sb = synonymKeysOf(big); for (var bi = 0; bi < sb.length; bi++) qVars[sb[bi]] = 1; }
    });
    var qKeys = Object.keys(qVars);
    var score = 0;
    // 학습한 동의어·표현이 품목 전체 이름과 같으면 가장 높은 점수
    for (var qfi = 0; qfi < qKeys.length; qfi++) {
      var qfv = qKeys[qfi]; if (!qfv || qfv.length < 2) continue;
      if (qfv === nm) { score = Math.max(score, 92); break; }
      if (nm.length >= 3 && qfv.length >= 3 && nm.indexOf(qfv) >= 0) { score = Math.max(score, 80); }
    }
    nameToks.forEach(function (nt) {
      if (nt.length < 2) return;
      var syns = synonymKeysOf(nt);
      for (var qi = 0; qi < qKeys.length; qi++) {
        var qv = qKeys[qi]; if (!qv) continue;
        if (qv === nt) { score = Math.max(score, 70 + Math.min(nt.length, 15)); continue; }
        if (syns.indexOf(qv) >= 0) { score = Math.max(score, 65 + Math.min(nt.length, 12)); continue; }
        if (qv.length < 2) continue;
        if (nt.length >= 3 && qv.length >= 3 && editLe1(nt, qv)) { score = Math.max(score, 55 + Math.min(nt.length, 10)); continue; }
        if (nt.length >= 3 && qv.length >= 2 && nt.indexOf(qv) >= 0) { score = Math.max(50); continue; }
        if (qv.length >= 2 && nt.length >= 3 && qv.indexOf(nt) >= 0) { score = Math.max(48); continue; }
      }
    });
    if (!score && tn.length >= 2 && nm.indexOf(tn) >= 0) score = 45;
    return score;
  }
  function queryHeadWord(text, name) {
    var best = '', bs = 0;
    queryTokens(text).forEach(function (tk) { var s = matchScoreAgainstText(tk, name); if (s > bs) { bs = s; best = tk; } });
    return best || (itemCandidatesFromQuery(text)[0] || '');
  }
  function topItemMatches(text, items) {
    var scored = [];
    (items || []).forEach(function (it) {
      var s = matchScoreAgainstText(text, it.name);
      if (s > 0) scored.push({ src: it.src, name: it.name, obj: it.obj, score: s, q: queryHeadWord(text, it.name) });
    });
    if (!scored.length) return [];
    scored.sort(function (a, b) { return b.score - a.score; });
    var top = scored[0].score;
    return scored.filter(function (x) { return x.score >= top - 5; }).slice(0, 6);
  }
  function fridgeLocLabel(loc) {
    var s = String(loc || '').trim(); if (!s) return '';
    try {
      var custom = readJSON('fridge_zone_labels_v1', {});
      if (custom && custom[s]) return String(custom[s]);
    } catch (e) {}
    var map = { fridge_veg: '신선·야채칸', fridge_door: '문짝', fridge_door_l: '왼쪽 문짝', fridge_door_r: '오른쪽 문짝', fridge_shelf_top: '위 선반', fridge_shelf_mid: '중간 선반', fridge_egg: '달걀칸', freezer: '냉동실', freezer_door: '냉동 문짝', room_temp: '실온', fridge: '냉장실' };
    return map[s] || '';
  }
  function fridgeZoneLabel(zone, loc) {
    var z = String(zone || '');
    if (z === 'freezer') return '냉동';
    if (z === 'storage') return '실온·팬트리';
    return '냉장';
  }

  /* ---------------- 재고 품목 단독 조회 ---------------- */
  function stockItemLookup(t) {
    if (!t) return null;
    if (/(썼|쓰는|쓴|지출|내역|결제|카드값|수입|월급|예산|잔액|실적|공제|환급|최저가|주문|사야|사자|살까|가격|쓸\s*수|남은\s*돈|남은\s*예산|용돈)/.test(t)) return null;
    var wants = /(몇\s*(?:개|개요|개야|개지|개인지|개나|병|봉|봉지|박스|팩|롤|장|모|알|통|줄)|있어|있나|있나요|있지|있을까|없어|없나|없어요|남았|남은|얼마나\s*(?:있|남)|어디\s*(?:있|에\s*있|야|보관|두)|유통\s*기한|소비\s*기한|언제까지|떨어졌|부족해|부족한|재고)/.test(t);
    if (!wants) return null;
    var items = [];
    loadFridge().forEach(function (o) { items.push({ src: 'fridge', name: String(o.name || ''), obj: o }); });
    loadPantry().forEach(function (o) { items.push({ src: 'pantry', name: String(o.name || ''), obj: o }); });
    var ms = topItemMatches(t, items);
    if (ms.length) {
      if (ms.length === 1) {
        var m = ms[0], o = m.obj;
        if (m.src === 'fridge') {
          var qty = Number(o.qty == null ? 1 : o.qty);
          var zl = fridgeZoneLabel(o.zone, o.loc);
          var ll = fridgeLocLabel(o.loc);
          var expTxt = o.expiry ? ('유통기한 ' + o.expiry + ' (' + ddayTxt(diffDays(o.expiry)) + ')') : '유통기한 미입력';
          return {
            kind: 'answer', icon: '🧊', title: '🧊 ‘' + m.name + '’ 재고',
            lines: [m.name + ' · 수량 ' + qty + '개 · ' + zl + (ll ? ' · ' + ll : '') + ' · ' + expTxt, qty <= 0 ? '다 쓴 상태로 표시돼 있어요.' : ''].filter(Boolean),
            focus: { tab: 'fridge' }
          };
        }
        var pq = Number(o.qty == null ? 0 : o.qty), minQ = Number(o.minQty == null ? 1 : o.minQty);
        var lowTxt = (o.minQty != null && pq <= minQ) ? ('🚨 부족 · 재주문 필요 (기준 ' + minQ + '개)') : ('기준 ' + minQ + '개');
        return {
          kind: 'answer', icon: '📦', title: '📦 ‘' + m.name + '’ 재고',
          lines: [m.name + ' · 수량 ' + pq + '개 · ' + lowTxt + (o.loc ? ' · ' + o.loc : '')],
          focus: { tab: 'pantry' }
        };
      }
      var lines = ms.slice(0, 5).map(function (x) {
        var oo = x.obj; var where = x.src === 'fridge' ? fridgeZoneLabel(oo.zone, oo.loc) : '팬트리';
        return '· ' + x.name + ' · ' + (oo.qty == null ? 0 : oo.qty) + '개 · ' + where;
      });
      return { kind: 'answer', icon: '🔎', title: '🔎 ‘' + (ms[0].q || '') + '’ 관련 재고 ' + ms.length + '개', lines: lines, focus: { tab: ms[0].src } };
    }
    // 등록된 재고에 없음 — 품목 이름을 물은 게 분명할 때만 없다고 답한다
    var cands = itemCandidatesFromQuery(t);
    if (cands.length && /(몇\s*(?:개|병|봉|봉지|박스|팩|롤|장|모|알|통|줄)|있어|있나|없어|없나|어디\s*(?:있|보관)|유통\s*기한|소비\s*기한|재고)/.test(t) && !/(먹었|복용|먹어|챙겼)/.test(t)) {
      var nm = cands[0];
      return {
        kind: 'answer', icon: '🔎', title: '🔎 ‘' + nm + '’ 재고',
        lines: ['냉장고·팬트리에 ‘' + nm + '’은(는) 없어요.', '등록된 재고: 냉장 ' + loadFridge().length + '개 · 팬트리 ' + loadPantry().length + '개'],
        focus: { tab: 'fridge' }
      };
    }
    return null;
  }

  /* ---------------- 약·영양제 단독 조회 ---------------- */
  function medAnswer(mm, text) {
    var log = medLogToday();
    var first = mm[0];
    var lines = [];
    mm.slice(0, 4).forEach(function (x) {
      var m = x.obj; var taken = !!(log[m.id] || log[m.name]);
      lines.push(m.name + ' — ' + (taken ? '✅ 오늘 먹음' : '⏳ 아직 안 먹음') + (m.times ? ' · ' + m.times : '') + (m.owner ? ' · ' + m.owner : '') + (m.note ? ' · ' + m.note : ''));
    });
    var title = '💊 ‘' + first.name + '’';
    if (/(몇\s*시|언제|시간)/.test(text) && first.obj.times) title = '⏰ ‘' + first.name + '’ 복용 시간 · ' + first.obj.times;
    else if (/(먹었|챙겼|먹어|복용)/.test(text)) title = '💊 ‘' + first.name + '’ 오늘 복용';
    return { kind: 'answer', icon: '💊', title: title, lines: lines, focus: { tab: 'med' } };
  }
  function medItemLookup(t) {
    if (!/(먹었|먹어|먹나|챙겼|먹을|복용|몇\s*시|언제|시간|있어|있나|남았|뭐야|뭔데|어디)/.test(t)) return null;
    if (!/(먹|복용|챙|약|영양제|비타민|엽산|오메가|유산균|철분|칼슘|마그네슘|몇\s*시|시간|용법)/.test(t)) return null;
    var meds = loadMed(); if (!meds.length) return null;
    var items = meds.map(function (m) { return { src: 'med', name: String(m.name || ''), obj: m }; });
    var mm = topItemMatches(t, items);
    if (!mm.length) return null;
    return medAnswer(mm, t);
  }

  /* ---------------- 반려동물 접종·기록 세부 조회 ---------------- */
  function petDetailLookup(t) {
    if (!/(감자|반려|강아지|고양이|펫|접종|백신|예방|사상충|광견병|구충|항체|동물병원|병원\s*수첩|몸무게|체중)/.test(t)) return null;
    var vn = loadVaccines();
    if (vn.length && /(접종|백신|예방|사상충|광견병|구충|항체|언제|다음|남았|있어|뭐야|일정|기록)/.test(t)) {
      var vitems = vn.map(function (v) { return { src: 'gamja', name: String(v.name || ''), obj: v }; });
      var vm = topItemMatches(t, vitems);
      if (vm.length) {
        var v = vm[0].obj; var dd = v.nextDate ? diffDays(v.nextDate) : null;
        var vl = [];
        vl.push((v.name || '') + (v.dose ? ' ' + v.dose : '') + ' · 다음 접종 ' + (v.nextDate || '미정') + (dd != null ? ' (' + ddayTxt(dd) + ')' : ''));
        if (v.date) vl.push('지난 접종 ' + v.date + (v.cycleMonths ? ' · ' + v.cycleMonths + '개월 주기' : ''));
        if (v.hospital) vl.push('병원 ' + v.hospital);
        if (v.note) vl.push(String(v.note));
        return { kind: 'answer', icon: '💉', title: '💉 ' + (v.name || '접종') + ' 다음 일정', lines: vl, focus: { tab: 'gamja' } };
      }
    }
    var logs = loadLogs();
    if (logs.length && /(기록|수첩|진료|마지막|최근|언제|뭐)/.test(t)) {
      var litems = logs.map(function (l) { return { src: 'gamja', name: String(l.title || ''), obj: l }; });
      var lm = topItemMatches(t, litems);
      if (lm.length) {
        var l = lm[0].obj;
        return { kind: 'answer', icon: '🐾', title: '🐾 ' + (l.title || '기록'), lines: [String(l.date || '') + (l.note ? ' · ' + l.note : '')], focus: { tab: 'gamja' } };
      }
    }
    return null;
  }

  /* ---------------- 통장·페이 잔액 조회 ---------------- */
  function balanceLookup(t) {
    var hasBankWord = /(잔액|통장|계좌|페이|충전|적금|예금|청약|대출|빚)/.test(t);
    if (!hasBankWord && !/(얼마|있어|있나|남았|남아)/.test(t)) return null;
    if (!/(얼마|잔액|남아|남았|있어|있나|있지|얼마나|모아|모은|들어\.?있)/.test(t)) return null;
    if (/(썼|쓰는|쓴|지출|내역|결제|카드값|샀|구매|실적|공제|환급)/.test(t)) return null;
    if (/(복용|먹었|먹어|챙겼|약|영양제|비타민|엽산|오메가|유산균)/.test(t)) return null;
    var wals = loadWallets();
    if (wals.length && /(페이|충전|월렛)/.test(t)) {
      var witems = wals.map(function (w) { return { src: 'wallet', name: String(w.name || ''), obj: w }; });
      var wm = topItemMatches(t, witems);
      if (wm.length === 1) {
        var w = wm[0].obj;
        return { kind: 'answer', icon: '💳', title: '💳 ‘' + w.name + '’ 잔액 ' + won(w.balance), lines: [w.name + ' 잔액 ' + won(w.balance) + (w.owner ? ' · ' + w.owner : '')], focus: { tab: 'ledger' } };
      }
      if (wm.length > 1) {
        return { kind: 'answer', icon: '💳', title: '💳 ‘' + (wm[0].q || '페이') + '’ 관련 페이 잔액 ' + wm.length + '개', lines: wm.map(function (x) { return '· ' + x.name + ' ' + won(x.obj.balance) + (x.obj.owner ? ' · ' + x.obj.owner : ''); }), focus: { tab: 'ledger' } };
      }
      if (!/통장|계좌|적금|예금|청약|대출/.test(t)) {
        return { kind: 'answer', icon: '💳', title: '💳 충전 페이 잔액 ' + wals.length + '개', lines: wals.slice(0, 8).map(function (w2) { return '· ' + w2.name + ' ' + won(w2.balance) + (w2.owner ? ' · ' + w2.owner : ''); }), focus: { tab: 'ledger' } };
      }
    }
    var accts = readPrefix('asset_acct_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && o.name && !o.deleted; });
    if (!accts.length) return null;
    var aitems = accts.map(function (a) { return { src: 'acct', name: String(a.name), obj: a }; });
    var am = topItemMatches(t, aitems);
    function kLabel(k) { return ({ cash: '예금·현금', saving: '적금·청약', isa: 'ISA·연금', debt: '대출·부채' })[k] || '계좌'; }
    if (am.length === 1) {
      var a = am[0].obj; var isDebt = a.kind === 'debt';
      return {
        kind: 'answer', icon: isDebt ? '💸' : '🏦',
        title: (isDebt ? '💸 ‘' + a.name + '’ 대출 잔액 ' : '🏦 ‘' + a.name + '’ 잔액 ') + won(a.balance),
        lines: [a.name + ' · ' + kLabel(a.kind) + ' · 잔액 ' + won(a.balance) + (a.note ? ' · ' + a.note : '')],
        focus: { tab: 'asset' }
      };
    }
    if (am.length > 1) {
      return { kind: 'answer', icon: '🏦', title: '🏦 ‘' + (am[0].q || '계좌') + '’ 관련 계좌 ' + am.length + '개', lines: am.slice(0, 6).map(function (x) { return '· ' + x.obj.name + ' ' + won(x.obj.balance) + ' (' + kLabel(x.obj.kind) + ')'; }), focus: { tab: 'asset' } };
    }
    if (/(통장|계좌|예금|적금|청약|대출)/.test(t)) {
      return { kind: 'answer', icon: '🏦', title: '🏦 등록된 통장·계좌 ' + accts.length + '개', lines: accts.slice(0, 8).map(function (a2) { return '· ' + a2.name + ' ' + won(a2.balance) + ' (' + kLabel(a2.kind) + ')'; }), focus: { tab: 'asset' } };
    }
    return null;
  }

  /* ---------------- ISA · 종목 수익 조회 ---------------- */
  function investLookup(t) {
    var as = assetSummary();
    var rows = as.rows || [];
    if (/isa/i.test(t)) {
      var accts = readPrefix('asset_acct_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && o.name && !o.deleted && (String(o.kind) === 'isa' || /isa/i.test(String(o.name))); });
      var stks = readPrefix('asset_stk_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && !o.deleted && (/isa/i.test(String(o.group || '')) || /isa/i.test(String(o.name || ''))); });
      var lines = []; var totalVal = 0, totalPnl = 0, hasPnl = false;
      accts.forEach(function (a) { totalVal += Number(a.balance) || 0; lines.push('· ' + a.name + ' 잔액 ' + won(a.balance) + ' · ISA·연금'); });
      stks.forEach(function (s) {
        var r = rows.filter(function (x) { return String(x.name) === String(s.name); })[0];
        var v = r ? Number(r.value) || 0 : 0; totalVal += v;
        if (r && r.pnl != null) { var p = Number(r.pnl) || 0; totalPnl += p; hasPnl = true; lines.push('· ' + s.name + ' 평가액 ' + won(v) + ' · 수익 ' + (p >= 0 ? '+' : '') + won(p)); }
        else lines.push('· ' + s.name + ' 평가액 ' + won(v));
      });
      if (!lines.length) return { kind: 'answer', icon: '💼', title: '💼 ISA', lines: ['ISA·연금으로 등록된 자산이 없어요. 💼 자산·주식 탭에서 추가해 주세요.'], focus: { tab: 'asset' } };
      return { kind: 'answer', icon: '💼', title: '💼 ISA 평가액 ' + won(totalVal) + (hasPnl ? ' · 수익 ' + (totalPnl >= 0 ? '+' : '') + won(totalPnl) : ''), lines: lines, focus: { tab: 'asset' } };
    }
    if (/(수익|평가|손익|얼마|있어|남았|뭐야|어때)/.test(t) && rows.length) {
      var items = rows.map(function (r) { return { src: 'asset', name: String(r.name || ''), obj: r }; });
      var mm = topItemMatches(t, items);
      if (mm.length === 1) {
        var r1 = mm[0].obj;
        var l1 = ['평가액 ' + won(r1.value) + (r1.pnl != null ? ' · 평가손익 ' + (r1.pnl >= 0 ? '+' : '') + won(r1.pnl) : '') + (r1.kind ? ' · ' + r1.kind : '')];
        return { kind: 'answer', icon: '💼', title: '💼 ‘' + r1.name + '’ ' + (r1.pnl != null ? ('수익 ' + (r1.pnl >= 0 ? '+' : '') + won(r1.pnl)) : ('평가액 ' + won(r1.value))), lines: l1, focus: { tab: 'asset' } };
      }
    }
    if (/(수익|평가|손익)/.test(t) && /(주식|투자|자산|전체|총)/.test(t)) {
      var pnl = as.stockVal - as.stockCost;
      return { kind: 'answer', icon: '💼', title: '💼 투자 수익 ' + (pnl >= 0 ? '+' : '') + won(pnl), lines: ['주식 평가액 ' + won(as.stockVal) + ' · 투자원금 ' + won(as.stockCost) + ' · 수익률 ' + (as.stockCost ? (pnl / as.stockCost * 100).toFixed(1) + '%' : '-'), '연금 평가액 ' + won(as.penVal) + ' · 코인 ' + won(as.coinVal)], focus: { tab: 'asset' } };
    }
    return null;
  }

  /* ---------------- 연말정산 카드 소득공제 조회 ---------------- */
  function taxCardQuery(t) {
    var Y = window.WooriYearend;
    var nowY = new Date().getFullYear();
    var yr = nowY;
    if (/작년|지난해|전년/.test(t)) yr = nowY - 1; else if (/재작년/.test(t)) yr = nowY - 2;
    var ym = /(20\d{2})\s*년/.exec(t); if (ym) yr = Number(ym[1]);
    var yd = null; try { yd = Y && Y.getYearData ? Y.getYearData(yr) : null; } catch (e) { yd = null; }
    if (!yd) yd = { gross: { A: 0, B: 0 }, extraCard: { A: {}, B: {} } };
    var people = peopleNames();
    var agg = { A: { credit: 0, check: 0, transit: 0, market: 0, culture: 0 }, B: { credit: 0, check: 0, transit: 0, market: 0, culture: 0 } };
    var EXCL = ['보험', '세금·금융', '대출이자·수수료', '관공서·과태료', '법률·세무', '위약금·취소수수료', '이체'];
    var MED = ['병원·진료', '약국', '치과', '안경·렌즈', '의료·건강'];
    loadTx().forEach(function (x) {
      if (txTypeOf(x) !== '지출' || String(x.date || '').indexOf(yr + '-') !== 0) return;
      var amt = Number(x.amount) || 0; if (!(amt > 0)) return;
      var key = (x.who === people[1] && people[1] !== people[0]) ? 'B' : 'A';
      var cat = String(x.category || ''); var text = String(x.title || '') + ' ' + String(x.note || '');
      if (EXCL.indexOf(cat) >= 0) return;
      if (MED.indexOf(cat) >= 0 && !/보험|실손|라이프|생명|손해/.test(text)) return;
      var meth = String(x.method || '');
      var isTransit = cat === '대중교통·택시' || /버스|지하철|택시|카카오\s*T|티머니|KTX|SRT|코레일|철도/.test(text);
      var isMarket = /전통시장|상인회|전통\s*시장/.test(text);
      var isCulture = cat === '영화·공연' || cat === '도서·문구' || /CGV|메가박스|롯데시네마|교보문고|예스24|알라딘|영화관|공연장/.test(text);
      var isCheck = meth === '체크카드' || meth === '현금' || meth === '지역화폐' || /체크|여수페이|지역화폐/.test(text);
      var isCredit = meth === '신용카드' || meth === '간편결제(페이)' || /신용|카드\s*승인|일시불|할부/.test(text);
      if (isTransit) { agg[key].transit += amt; return; }
      if (isMarket) { agg[key].market += amt; return; }
      if (isCulture) { agg[key].culture += amt; return; }
      if (isCheck) { agg[key].check += amt; return; }
      if (isCredit) { agg[key].credit += amt; return; }
    });
    var lines = []; var totDed = 0;
    [['A', 0], ['B', 1]].forEach(function (p) {
      var key = p[0], idx = p[1];
      if (idx === 1 && people.length < 2 && !(Number((yd.gross || {}).B) > 0)) return;
      var nm = people[idx] || ('사용자 ' + (idx + 1));
      var ec = (yd.extraCard && yd.extraCard[key]) || {};
      var a = agg[key];
      var c = { credit: a.credit + (Number(ec.credit) || 0), check: a.check + (Number(ec.check) || 0), transit: a.transit + (Number(ec.transit) || 0), market: a.market + (Number(ec.market) || 0), culture: a.culture + (Number(ec.culture) || 0) };
      var gross = Number((yd.gross || {})[key]) || 0;
      var sumC = c.credit + c.check + c.transit + c.market + c.culture;
      var calc = null; try { calc = (Y && Y.calcCardDeduction) ? Y.calcCardDeduction(gross, c) : null; } catch (e2) { calc = null; }
      lines.push(nm + ': 신용 ' + won(c.credit) + ' · 체크/현금 ' + won(c.check) + ' · 대중교통 ' + won(c.transit) + ' · 전통시장 ' + won(c.market) + ' · 합계 ' + won(sumC));
      if (calc && gross > 0) {
        totDed += Number(calc.deduction) || 0;
        var remainT = Math.max(0, calc.threshold - sumC);
        lines.push('  문턱(총급여 25%) ' + won(calc.threshold) + (calc.over > 0 ? (' · 문턱 넘음 → 카드 소득공제 예상 ' + won(calc.deduction)) : (' · 문턱까지 ' + won(remainT) + ' 남음')));
      } else {
        lines.push('  총급여를 입력하면 25% 문턱과 카드 소득공제를 계산해요.');
      }
    });
    if (!lines.length) return null;
    return { kind: 'answer', icon: '🧾', title: '🧾 ' + yr + '년 카드 소득공제' + (totDed ? ' 예상 ' + won(totDed) : ''), lines: lines, focus: { tab: 'tax' } };
  }

  /** 전 탭 품목·잔액·수익·공제 단독 조회 통합 진입점 */
  function detailLookupQuery(text) {
    var t = String(text || '').trim();
    if (!t) return null;
    if (/(연말\s*정산|카드\s*공제|소득\s*공제|세액\s*공제|공제.*채웠|채웠.*공제|카드.*공제|공제.*얼마)/.test(t) && !/(지출|내역|썼어|결제|샀)/.test(t)) {
      var tq = null; try { tq = taxCardQuery(t); } catch (e1) {}
      if (tq) return tq;
    }
    if (/(isa|주식|투자|수익|평가액|평가\s*손익|손익)/i.test(t) && /(얼마|수익|평가|손익|있어|남았|뭐야|알려|어때)/.test(t)) {
      var iq = null; try { iq = investLookup(t); } catch (e2) {}
      if (iq) return iq;
    }
    var bq = null; try { bq = balanceLookup(t); } catch (e3) {}
    if (bq) return bq;
    var mq = null; try { mq = medItemLookup(t); } catch (e4) {}
    if (mq) return mq;
    var pq = null; try { pq = petDetailLookup(t); } catch (e5) {}
    if (pq) return pq;
    var sq = null; try { sq = stockItemLookup(t); } catch (e6) {}
    if (sq) return sq;
    return null;
  }

  /* ============================================================
   * 8-c) 🤖 [AI에게 묻기] 실시간 데이터 컨텍스트 (2026-12-28)
   * ------------------------------------------------------------
   * 감자 말풍선 안에서 바로 ai-assistant(mode:"ask")에 보내는 우리집 실시간 데이터.
   * · 금액·수량·날짜·품목은 실시간 원본에서 읽되, 계좌·전화·긴 번호 같은 개인정보는 지운다
   * · 학습(단어·의도)에는 절대 넘기지 않는다
   * ============================================================ */
  function askContext() {
    var out = {};
    try {
      var now = new Date();
      var ym = todayIso().slice(0, 7);
      var tx = loadTx();
      var people = peopleNames();
      var monthTx = tx.filter(function (x) { return String(x.date || '').indexOf(ym) === 0; });
      var mExp = monthTx.filter(function (x) { return txTypeOf(x) === '지출'; });
      var mInc = monthTx.filter(function (x) { return txTypeOf(x) === '수입'; });
      var catMap = {}; var methMap = {};
      mExp.forEach(function (x) { var c = String(x.category || '기타'); catMap[c] = (catMap[c] || 0) + (Number(x.amount) || 0); var m = String(x.method || '기타'); methMap[m] = (methMap[m] || 0) + (Number(x.amount) || 0); });
      function mapRows(o) { return Object.keys(o).map(function (k) { return { name: k, amount: o[k] }; }).sort(function (a, b) { return b.amount - a.amount; }); }
      var recent = tx.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)); }).slice(0, 100);
      out.ledger = {
        month: ym,
        monthExpenseTotal: mExp.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0),
        monthIncomeTotal: mInc.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0),
        monthExpenseCount: mExp.length,
        monthByCategory: mapRows(catMap).slice(0, 12),
        monthByMethod: mapRows(methMap).slice(0, 8),
        recentTx: recent.map(function (x) { return { date: x.date, type: txTypeOf(x), title: sanitizeTitle(x.title), amount: Number(x.amount) || 0, category: x.category || '', method: x.method || '', who: x.who || '', fixed: txFixedOf(x) }; })
      };
      out.fridge = loadFridge().slice(0, 80).map(function (o) { return { name: o.name, qty: Number(o.qty == null ? 1 : o.qty), zone: fridgeZoneLabel(o.zone, o.loc), loc: fridgeLocLabel(o.loc), expiry: o.expiry || '', dday: o.expiry ? diffDays(o.expiry) : null }; });
      out.pantry = loadPantry().slice(0, 80).map(function (o) { return { name: o.name, qty: Number(o.qty == null ? 0 : o.qty), minQty: o.minQty == null ? null : Number(o.minQty), cat: o.cat || '', loc: o.loc || '' }; });
      var mlog = medLogToday();
      out.meds = loadMed().slice(0, 40).map(function (m) { return { name: m.name, owner: m.owner || '', times: m.times || '', note: m.note || '', takenToday: !!(mlog[m.id] || mlog[m.name]) }; });
      out.wallets = loadWallets().slice(0, 20).map(function (w) { return { name: w.name, balance: Number(w.balance) || 0, owner: w.owner || '' }; });
      try {
        var as = assetSummary();
        out.assets = { totalAssets: as.totalAssets, totalDebt: as.totalDebt, netWorth: as.netWorth, stockVal: as.stockVal, stockCost: as.stockCost, penVal: as.penVal, coinVal: as.coinVal, acctAssets: as.acctAssets, walletVal: as.walletVal, rows: (as.rows || []).slice(0, 30).map(function (r) { return { name: r.name, kind: r.kind, value: r.value, pnl: r.pnl != null ? r.pnl : null }; }) };
      } catch (eA) {}
      try {
        out.accounts = readPrefix('asset_acct_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && o.name && !o.deleted; }).slice(0, 20).map(function (a) { return { name: a.name, kind: ({ cash: '예금·현금', saving: '적금·청약', isa: 'ISA·연금', debt: '대출·부채' })[a.kind] || a.kind, balance: Number(a.balance) || 0 }; });
      } catch (eAc) {}
      out.insurance = loadIns().slice(0, 30).map(function (x) { return { name: x.name, owner: x.owner || '', premium: Number(x.premium) || 0, cycle: x.cycle || '월납', endDate: x.endDate || '' }; });
      out.fixed = loadFixedPlans().slice(0, 30).map(function (p) { return { title: p.title, amount: Number(p.amount) || 0, day: p.day || '', paidThisMonth: fixedPaidThisMonth(p) }; });
      out.cards = []; try { if (window.WooriCardTargets && WooriCardTargets.summary) out.cards = WooriCardTargets.summary(tx, ym).map(function (s) { return { name: s.name, target: s.target, spent: s.spent, remaining: s.remain, achieved: !!s.achieved }; }); } catch (eC) {}
      out.pets = {};
      try {
        var prof = readJSON('pet_profile', null); if (prof && prof.name) out.pets.profile = { name: prof.name, species: prof.species || '' };
        out.pets.vaccines = loadVaccines().slice(0, 20).map(function (v) { return { name: v.name, dose: v.dose || '', date: v.date || '', nextDate: v.nextDate || '', dday: v.nextDate ? diffDays(v.nextDate) : null, hospital: v.hospital || '', note: v.note || '' }; });
        out.pets.recentLogs = loadLogs().slice(-10).map(function (l) { return { date: l.date || '', title: l.title || '', note: l.note || '', weightKg: l.weightKg || '' }; });
        var wts = readPrefix('gweight_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.kg != null && o.date; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
        if (wts.length) out.pets.latestWeight = { date: wts[0].date, kg: Number(wts[0].kg) };
      } catch (eP) {}
      try { out.filters = loadFiltersWithDday().slice(0, 12); } catch (eF) {}
      try { var car = readJSON('car_info', null); if (car) out.car = car; } catch (eCar) {}
      try { var lease = readJSON('home_lease', null); if (lease) out.homeLease = { name: lease.name || lease.address || '', contractType: lease.contractType || '', depositAmount: lease.depositAmount != null ? lease.depositAmount : null, monthlyRent: lease.monthlyRent != null ? lease.monthlyRent : null, startDate: lease.startDate || '', endDate: lease.endDate || '' }; } catch (eL) {}
      try { out.events = readPrefix('evgift_').map(function (e) { return e.obj; }).filter(function (g) { return g && g.name; }).slice(-20).map(function (g) { return { dir: g.dir || 'sent', name: g.name, amount: Number(g.amount) || 0, date: g.date || '' }; }); } catch (eEv) {}
      try {
        var yr = String(new Date().getFullYear());
        var yd = readJSON('tax_year_' + yr, null) || {};
        out.tax = { year: Number(yr), gross: yd.gross || {}, extraCard: yd.extraCard || {}, manual: yd.manual || {} };
      } catch (eT) {}
      try { out.brief = brief().line; } catch (eB) {}
      out.today = todayIso();
      out.people = people;
      // 🗣️ 2026-12-29 — 감자가 직전 대화 2~3마디 + 지금 열린 탭 + 방금 찍은 사진/직전 저장 항목 맥락을 함께 받는다
      try {
        var chatArr = recentChat().slice(-6).map(function (c) { return { role: String(c.role || ''), text: String(c.text || '').slice(0, 160) }; });
        if (chatArr.length) out.conversation = chatArr;
      } catch (eCv) {}
      try {
        var av = document.querySelector('.hub-view.active');
        var ak = (av && av.id && av.id.indexOf('hub') === 0) ? av.id.slice(3).toLowerCase() : '';
        if (ak) out.currentTab = ak;
      } catch (eTb) {}
      try { var lc = readJSON('pjs_last_capture_v1', null); if (lc && lc.items && lc.items.length) out.lastCapture = { at: lc.at || 0, summary: lc.summary || '', items: lc.items.slice(0, 8).map(function (x) { return { kind: x.kind, name: x.name, expiry: x.expiry || '', note: x.note || '', amount: x.amount || 0, currency: x.currency || '' }; }) }; } catch (eLc) {}
      try { var ls = readJSON('pjs_last_saved_v1', null); if (ls && ls.items && ls.items.length) out.lastSaved = { at: ls.at || 0, items: ls.items.slice(0, 8).map(function (x) { return { kind: x.kind, name: x.name, amount: x.amount || 0 }; }) }; } catch (eLs) {}
    } catch (e) {}
    try { return JSON.parse(scrubPrivate(JSON.stringify(out))); } catch (e3) { return out; }
  }

  /* ============================================================
   * 9) 개인정보 제외 AI 컨텍스트(생활 데이터 자동 반영)
   * ============================================================ */
  function aiContext() {
    var out = { patterns: {}, fridge: {}, pantry: {}, med: {}, pets: {}, fixed: {}, rules: [], cards: [], filters: [], brief: '' };
    try {
      var ym = todayIso().slice(0, 7);
      var tx = loadTx();
      var monthTx = tx.filter(function (x) { return txTypeOf(x) === '지출' && String(x.date || '').indexOf(ym) === 0; });
      var byCat = {};
      monthTx.forEach(function (x) { var c = String(x.category || '기타'); byCat[c] = (byCat[c] || 0) + (Number(x.amount) || 0); });
      var top = Object.keys(byCat).map(function (c) { return { category: c, amount: byCat[c] }; }).sort(function (a, b) { return b.amount - a.amount; }).slice(0, 8);
      var total = monthTx.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
      var recentTx = tx.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 5).map(function (x) { return { date: x.date, title: sanitizeTitle(x.title), amount: Number(x.amount) || 0, category: x.category, method: x.method, who: x.who }; });
      var planTotal = Number(LS.getItem('plan_total') || 0);
      var varSpent = monthTx.filter(function (x) { return !txFixedOf(x); }).reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
      out.patterns = { month: ym, total: total, varSpent: varSpent, planTotal: planTotal, remain: planTotal ? Math.max(0, planTotal - varSpent) : null, txCount: monthTx.length, topCategories: top, recentTx: recentTx };
      var fr = loadFridge();
      out.fridge = { count: fr.length, urgent: expiringSoon(5).slice(0, 10).map(function (x) { return { name: x.name, expiry: x.expiry, dday: x.dday }; }), names: fr.slice(0, 30).map(function (x) { return x.name; }), noExpiry: fr.filter(function (x) { return !x.expiry && x.kind !== 'no_exp'; }).slice(0, 15).map(function (x) { return x.name; }) };
      var pn = loadPantry();
      out.pantry = { count: pn.length, low: pn.filter(function (p) { return Number(p.minQty || 0) > 0 && Number(p.qty || 0) <= Number(p.minQty); }).map(function (p) { return p.name; }).slice(0, 15), names: pn.slice(0, 20).map(function (p) { return p.name; }) };
      var meds = loadMed(); var mlog = medLogToday();
      out.med = { items: meds.slice(0, 20).map(function (m) { return { name: m.name, owner: m.owner || '', times: m.times || '', note: m.note || '', takenToday: !!(mlog[m.id] || mlog[m.name]) }; }), uncheckedToday: medDueToday().map(function (m) { return m.name; }) };
      out.pets = { vaccines: loadVaccineNext().slice(0, 10).map(function (v) { return { name: v.name, dose: v.dose || '', nextDate: v.nextDate, dday: diffDays(v.nextDate) }; }), recentLogs: loadLogs().slice(-5).map(function (l) { return { date: l.date, title: l.title, weightKg: l.weightKg || '' }; }) };
      out.fixed = { plans: loadFixedPlans().slice(0, 20).map(function (p) { return { title: sanitizeTitle(p.title), amount: Number(p.amount) || 0, day: p.day || '', unpaid: unpaidFixed().some(function (u) { return u.id === p.id; }) }; }) };
      out.cards = []; try { if (window.WooriCardTargets && WooriCardTargets.summary) out.cards = WooriCardTargets.summary(tx, ym).map(function (s) { return { name: s.name, target: s.target, spent: s.spent, achieved: !!s.achieved }; }); } catch (e1) {}
      out.filters = loadFiltersWithDday().slice(0, 10);
      try { out.rules = readPrefix('ai_rule_').map(function (e) { return String(e.obj.title || '').slice(0, 80); }).filter(Boolean).slice(-40); } catch (e2) {}
      out.brief = brief().line;
    } catch (e) {}
    // 🔒 개인정보 제외 — 문자열 전체를 한 번 더 거른다
    try { return JSON.parse(scrubPrivate(JSON.stringify(out))); } catch (e3) { return out; }
  }

  /* ============================================================
   * 10) 브레인 진단·확장 API
   * ============================================================ */
  window.WooriGamjaBrain = {
    version: VERSION,
    scrubPrivate: scrubPrivate,
    brief: brief,
    badgeCount: badgeCount,
    medDueToday: medDueToday,
    expiringSoon: expiringSoon,
    unpaidFixed: unpaidFixed,
    pendingExpiry: pendingExpiry,
    setExpiryPending: setExpiryPending,
    clearExpiryPendingByName: clearExpiryPendingByName,
    expiryMutedFor: expiryMutedFor,
    muteExpiry: muteExpiry,
    unmuteExpiry: unmuteExpiry,
    parseExpiryFill: parseExpiryFill,
    applyExpiryFill: applyExpiryFill,
    photoQuestion: photoQuestion,
    petRouteCheck: petRouteCheck,
    extractTargetDate: extractTargetDate,
    shopQuery: shopQuery,
    stripDateExpr: stripDateExpr,
    savePetRoute: savePetRoute,
    parseActions: parseActions,
    coachQuery: coachQuery,
    dinnerQuery: dinnerQuery,
    dinnerSuggest: dinnerSuggest,
    dueWithin30: dueWithin30,
    nicknameExpansions: nicknameExpansions,
    interpret: interpret,
    execute: execute,
    ledgerQuery: ledgerQuery,
    lifeQuery: lifeQuery,
    guideQuery: guideQuery,
    findTxMatches: findTxMatches,
    getLastCtx: getLastCtx,
    setLastCtx: setLastCtx,
    pushChat: pushChat,
    recentChat: recentChat,
    getUndo: getUndo,
    finishUndo: finishUndo,
    undoLast: undoLast,
    clearUndo: clearUndo,
    snapshotKeys: snapshotKeys,
    runWithUndo: runWithUndo,
    saveUndo: saveUndo,
    aiContext: aiContext,
    loadTx: loadTx,
    loadFridge: loadFridge,
    loadMed: loadMed,
    loadPantry: loadPantry,
    parsePeriod: parsePeriod,
    classifyUtterance: classifyUtterance,
    dialectNormalize: dialectNormalize,
    shareIntent: shareIntent,
    shareInfo: shareInfo,
    tryMoveDate: tryMoveDate,
    parseExclusions: parseExclusions,
    weekdayIso: weekdayIso,
    weekendRange: weekendRange,
    bareDayIso: bareDayIso,
    cardMentionIn: cardMentionIn,
    aliasRuleList: aliasRuleList,
    saveAlias: saveAlias,
    amountMathOf: amountMathOf,
    tryFilterReplace: tryFilterReplace,
    tryFixedAdd: tryFixedAdd,
    tryStockAdjust: tryStockAdjust,
    splitMultiCommand: splitMultiCommand,
    otherTabQuery: otherTabQuery,
    compareQuery: compareQuery,
    fixedPlanQuery: fixedPlanQuery,
    assetSummary: assetSummary,
    matchFixedPlanTx: matchFixedPlanTx,
    clarifyPick: function (idx) {
      var p = null; try { p = window.__gamjaClarifyPending; } catch (e) {}
      if (!p || !p.options || !p.options[idx]) return { ok: false, icon: '🤔', title: '선택한 항목이 없어요', lines: [], message: '' };
      var opt = p.options[idx];
      try { window.__gamjaClarifyPending = null; } catch (e2) {}
      if (p.learn && p.learn.keyword && opt.value) saveAlias(p.learn.keyword, opt.value);
      if (p.after === 'rerun' && p.then) return { __clarifyRerun: true, text: String(p.then) };
      if (p.after === 'med-time' && opt.value) {
        var med = loadMed().filter(function (m) { return m.id === opt.value || m.name === opt.value; })[0];
        if (med) return execute({ kind: 'edit', target: 'med', item: med, field: 'times', value: p.value });
      }
      if (p.after === 'filter-reset' && opt.value) {
        return execute({ kind: 'filter-reset', keys: [opt.value], iso: p.iso || todayIso() });
      }
      return { ok: false, icon: '🤔', title: '처리하지 못했어요', lines: [], message: '' };
    },
    pickTx: function (idx) {
      var pi = null; try { pi = window.__gamjaPickPending; } catch (e) {}
      if (!pi || !pi.items || !pi.items[idx]) return { ok: false, icon: '🧐', title: '선택한 내역이 없어요', lines: [], message: '' };
      var item = pi.items[idx];
      var res = null;
      if (pi.action === 'delete') res = execute({ kind: 'delete', target: 'tx', items: [item], dateIso: pi.dateIso || '', cand: pi.cand || '' });
      else if (pi.action === 'edit-ask') res = execute({ kind: 'edit-ask', items: [item], cand: pi.cand || '' });
      else res = execute({ kind: 'edit', target: 'tx', items: [item], field: pi.field, value: pi.value, cardName: pi.cardName || '' });
      try { window.__gamjaPickPending = null; } catch (e2) {}
      return res;
    },
    confirmBulkDelete: function () {
      var bi = null; try { bi = window.__gamjaBulkPending; } catch (e) {}
      if (!bi) return { ok: false, icon: '🗑️', title: '삭제할 내역이 없어요', lines: [], message: '' };
      var res = execute({ kind: 'delete', target: 'tx', items: bi.items, dateIso: bi.dateIso || '', cand: bi.cand || '' });
      try { window.__gamjaBulkPending = null; } catch (e2) {}
      return res;
    },
    getCycleStartDay: getCycleStartDay,
    currentCycleRange: currentCycleRange,
    cycleRangeForAnchor: cycleRangeForAnchor,
    parseDateText: parseDateText,
    parseWon: parseWon,
    expandAmounts: expandAmounts,
    askContext: askContext,
    detailLookupQuery: detailLookupQuery,
    learnSynonym: learnSynonym,
    synonymList: synonymList,
    learnQuestionIntent: learnQuestionIntent,
    learnRecordPhrase: learnRecordPhrase,
    isRecordPhrase: isRecordPhrase,
    learnedIntents: learnedIntents,
    matchScoreAgainstText: matchScoreAgainstText
  };
})();
