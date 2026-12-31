/* ============================================================
 * 포켓집사 — 🗣️ 말로 앱 기능·설정 제어 (WooriAppCommands · 0원 로컬)
 * ------------------------------------------------------------
 * "위에 뜨는 알림 바 꺼 줘", "비밀번호 걸어 줘", "엑셀로 뽑아 줘",
 * "냉장고 보여 줘", "지난달 비교 보여 줘", "검색해 줘" 처럼 생활 속 말로
 * 앱 기능·설정·화면 이동을 알아듣는다. (AI 호출 0 · 서버 0)
 *
 * 반환값:
 *   { hasCommand, ambiguous, command:{id,icon,label,detail}, candidates:[...], residualText, span }
 *   · 확실한 명령  → ambiguous:false · command 1개
 *   · 모호한 명령  → ambiguous:true  · candidates 2~3개 (확인 팝업에서 사용자가 고른다)
 *   · 기록 문장과 섞이면 명령 부분(span)을 떼고 residualText 만 남긴다.
 * ============================================================ */
(function () {
  'use strict';

  var OFF_RE = /(꺼|끄|꺼줘|끄고|숨겨|숨기|안\s*보이게|안\s*보이|감춰|없애|제거|치워|비활성|중지)/;
  var ON_RE = /(켜|켜줘|켜고|보이게|나오게|띄워|표시|활성|다시\s*켜|보여\s*줘)/;
  var OPEN_RE = /(보여|보여줘|보자|열어|열어줘|가줘|가\s*줘|들어가|이동|탭|화면|띄워|켜줘|열기|확인해|확인)/;
  var EXPORT_RE = /(뽑아|뽑아줘|저장|내보내|내보내줘|추출|만들어|다운|다운로드|받아|공유)/;

  /* ============================================================
   * 🗣️ 전국 사투리 · 생활 구어체 동의어 (0원 OCR · 말 통제 공용)
   * ============================================================ */
  var DIALECT_MAP = [
    [/(쪼매|쫌매|조매|쪼금|쫌|좀매|조깐|쫌만)/g, '조금'],
    [/(다\s*무따|다\s*무었다|다\s*먹었어|다\s*먹었다|다\s*묵었어|다\s*묵었다|다\s*먹어뿌라|다\s*먹어부러|다\s*써뿌라|다\s*썻다|다\s*썼어요|다\s*썼네|다\s*쓰고\s*없어|떨어졌어|떨어졌다|떨어짐|없어졌어)/g, '다 먹음'],
    [/(쪼매|조금|쫌)\s*남았(?:다|어|네|당|음)|(?:얼마\s*안\s*남았어|거의\s*없어)/g, '조금 남음'],
    [/(치아라|치워라|치우라|치우거라|지워\s*부러|지워\s*뿌라|지워\s*버려라|없애\s*줘|없애\s*부러|없애라|지워\s*봐라|지워버려|취소\s*해\s*줘|취소해\s*줘|취소해줘|취소해\s*부러|취소해\s*뿌라|무르\s*줘|무러\s*줘)/g, '지워 줘'],
    [/(고마\s*꺼라|꺼\s*부러|꺼\s*뿌라|꺼라|꺼\s*버려|꺼버려|꺼\s*줘라|꺼주라|꺼\s*봐라|꺼\s*놔라|끄\s*부러|끄\s*뿌라|끄\s*줘라)/g, '꺼 줘'],
    [/(바까\s*줘|바꿔\s*부러|바꿔\s*뿌라|바꾸라|바꿔라|바꿔\s*놔라|고쳐\s*부러|고쳐\s*뿌라|고쳐\s*라|고쳐\s*줘라|고쳐주라|바꿔줘라|바꿔주라)/g, '바꿔 줘'],
    [/(보여\s*주도|보여\s*줘라|보여\s*주라|띄워\s*봐라|띄워\s*봐|띄워\s*줘라|띄워\s*주라|보여\s*봐라)/g, '보여 줘'],
    [/(낼\s*모레|내일\s*모레|글피)/g, '모레'],
    [/(아까|방금\s*전|좀\s*전에|아까\s*좀\s*전|조금\s*전)/g, '방금'],
    [/(해\s*부러|해\s*뿌라|하래|하라|해라|해\s*놔라|해\s*놔|해\s*봐라|해\s*보라)/g, '해 줘'],
    [/(적어\s*봐라|적어\s*놔라|적어\s*부러|적어\s*뿌라|기록해\s*부러|기록해\s*뿌라|넣어\s*부러|넣어\s*뿌라)/g, '기록해 줘'],
    [/(머여|뭐여|뭐시기|뭐꼬|뭐당께|뭐당게)/g, '뭐야'],
    [/(카드로\s*긁었어|카드로\s*긁음|카드\s*긁었어|긁었어|긁었당|카드로\s*긁었당)/g, '카드로 결제'],
    [/(현금으로\s*냈어|현금으로\s*냄|현찰로\s*냈어|현찰)/g, '현금으로 결제'],
    [/(체크로\s*냈어|체크로\s*냄|체크카드로\s*냈어|체크로\s*결제)/g, '체크카드로 결제']
  ];
  function normalizeDialect(raw) {
    var t = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    for (var i = 0; i < DIALECT_MAP.length; i++) {
      try { t = t.replace(DIALECT_MAP[i][0], DIALECT_MAP[i][1]); } catch (e) {}
    }
    return t.replace(/\s+/g, ' ').trim();
  }
  function fmtWonShort(n) {
    n = Math.round(Number(n) || 0);
    if (Math.abs(n) >= 10000) return (Math.round(n / 1000) / 10).toLocaleString('ko-KR') + '만 원';
    return n.toLocaleString('ko-KR') + '원';
  }
  function parseWonToken(tok) {
    var s = String(tok || '').replace(/\s+/g, '');
    if (!s) return 0;
    try {
      if (window.WooriVoiceInput && typeof window.WooriVoiceInput.parseSpokenNumber === 'function') {
        var v = window.WooriVoiceInput.parseSpokenNumber(s, false);
        if (v !== '' && isFinite(Number(v)) && Number(v) > 0) return Number(v);
      }
    } catch (e) {}
    var m = /([0-9][0-9,]*(?:\.[0-9]+)?)(만|천|백|억)?/.exec(s.replace(/,/g, ''));
    if (!m) return 0;
    var n = Number(m[1]) || 0;
    if (m[2] === '만') n *= 10000; else if (m[2] === '천') n *= 1000; else if (m[2] === '백') n *= 100; else if (m[2] === '억') n *= 100000000;
    return Math.round(n);
  }
  function fridgeSlotLabelFromStorage(slot) {
    try {
      var labels = JSON.parse(localStorage.getItem('fridge_zone_labels_v1') || '{}') || {};
      if (labels[slot]) return String(labels[slot]);
      if (/^kimchi_/.test(slot)) {
        var m = { kimchi_top: '김치 상칸', kimchi_mid: '김치 중칸', kimchi_bot: '김치 하칸', kimchi_l: '김치 왼칸', kimchi_r: '김치 오른칸' };
        return m[slot] || slot;
      }
      if (/^fz3_/.test(slot)) {
        var p = slot.split('_'); var g = p[1], i = p[2];
        var gname = { main: '맞춤 선반', door: '문짝 칸', freezer: '냉동칸', drawer: '서랍' };
        return (gname[g] || '칸') + ' ' + i;
      }
    } catch (e) {}
    return slot;
  }
  function modeMeta(mode) {
    return ({ kimchi: { icon: '🥬', label: '김치' }, fridge: { icon: '❄️', label: '냉장' }, freezer: { icon: '🧊', label: '냉동' } })[mode] || { icon: '🧊', label: String(mode || '') };
  }

  var TABS = [
    { key: 'fridge', icon: '🧊', label: '냉장·식재료 탭 열기', re: /(냉장고|냉장|냉동고|냉동|식재료|냉장\s*탭)/ },
    { key: 'pantry', icon: '📦', label: '팬트리·창고 탭 열기', re: /(팬트리|펜트리|창고|비상식량)/ },
    { key: 'ledger', icon: '📒', label: '가계부 탭 열기', re: /(가계부|장부|지출\s*내역\s*탭|내역\s*탭)/ },
    { key: 'gamja', icon: '🐱', label: '애완동물 탭 열기', re: /(반려동물|애완동물|강아지|고양이|펫\s*탭|감자\s*탭)/ },
    { key: 'subs', icon: '🔁', label: '구독·고정비 탭 열기', re: /(구독|고정비|정기\s*결제|구독\s*탭)/ },
    { key: 'events', icon: '🎁', label: '경조사·모임 탭 열기', re: /(경조사|모임|생신|환갑|칠순|경조)/ },
    { key: 'car', icon: '🚗', label: '차량 관리 탭 열기', re: /(차량|자동차|내\s*차|차\s*탭)/ },
    { key: 'home', icon: '🏠', label: '우리집·계약 탭 열기', re: /(우리집|계약|전세|월세|관리비\s*탭|집\s*관리)/ },
    { key: 'asset', icon: '💼', label: '자산·주식 탭 열기', re: /(자산|주식|투자|연금|코인|isa)/i },
    { key: 'ins', icon: '🛡️', label: '보험 탭 열기', re: /(보험\s*탭|보험\s*목록|보험\s*화면|보험증권|가입한\s*보험)/ },
    { key: 'tax', icon: '🧾', label: '연말정산 탭 열기', re: /(연말\s*정산|연말정산\s*탭|세금\s*환급|환급액|절세)/ },
    { key: 'med', icon: '💊', label: '약·영양제 탭 열기', re: /(약\s*[·\/]?\s*영양제|영양제\s*탭|약통|복용약|약\s*탭)/ }
  ];

  var CMD = {
    quickbar_off: { id: 'quickbar_off', icon: '📌', label: '상단 알림 퀵 바 끄기', detail: '갤럭시 상단 알림창 맨 위의 바로가기 바를 숨겨요' },
    quickbar_on: { id: 'quickbar_on', icon: '📌', label: '상단 알림 퀵 바 켜기', detail: '상단 알림창에 바로가기 바를 다시 띄워요' },
    push_off: { id: 'push_off', icon: '🔔', label: '폰 푸시 알림 끄기', detail: '포켓집사가 보내는 알림을 멈춰요' },
    push_on: { id: 'push_on', icon: '🔔', label: '폰 푸시 알림 켜기', detail: '포켓집사 알림을 다시 받아요' },
    lock_on: { id: 'lock_on', icon: '🔒', label: '앱 잠금 설정하기', detail: '⚙️ 설정에서 4자리 PIN·지문 잠금을 켜요' },
    lock_off: { id: 'lock_off', icon: '🔓', label: '앱 잠금 끄기', detail: 'PIN을 확인한 뒤 앱 잠금을 꺼요' },
    export_csv: { id: 'export_csv', icon: '📄', label: '가계부 CSV(엑셀) 내보내기', detail: '엑셀에서 한글 안 깨지는 CSV 파일로 저장해요' },
    backup_json: { id: 'backup_json', icon: '💾', label: '전체 데이터 JSON 백업', detail: '모든 기록을 백업 파일 하나로 저장해요' },
    restore_json: { id: 'restore_json', icon: '📥', label: '백업 파일 불러오기(복원)', detail: '저장해 둔 백업 파일로 되돌려요' },
    open_search: { id: 'open_search', icon: '🔎', label: '가계부 검색 열기', detail: '가게명·금액·#태그로 내역을 찾아요' },
    open_compare: { id: 'open_compare', icon: '📈', label: '지난달 비교 보여 주기', detail: '지난달 이맘때보다 얼마나 덜/더 썼는지 보여 줘요' },
    open_trend: { id: 'open_trend', icon: '📊', label: '6개월 추이·요일 패턴 보기', detail: '월별 소비 추이와 요일별 소비 패턴을 보여 줘요' },
    open_settings: { id: 'open_settings', icon: '⚙️', label: '⚙️ 설정 열기', detail: '백업·CSV·앱 잠금 등 설정을 열어요' },
    open_ai: { id: 'open_ai', icon: '📸', label: 'AI 사진·캡처 자동 입력 열기', detail: '사진·캡처로 한 번에 기록하는 창을 열어요' },
    undo_last: { id: 'undo_last', icon: '↩️', label: '방금 기록한 내역 지우기', detail: '직전에 저장한 가계부 기록을 취소해요' },
    // 📱 v2.0.0 — 기기 사양 등급 (WooriDeviceTier 라우팅)
    tier_status: { id: 'tier_status', icon: '📱', label: '내 폰 사양 등급 보기', detail: '내 폰에 맞는 등급과 인식 팩을 알려 드려요' },
    tier_down: { id: 'tier_down', icon: '↓', label: '가볍게 낮추기 (기본형으로)', detail: '무거운 팩을 지우고 가장 빠르고 안정적인 기본형으로 바꿔요' },
    tier_up: { id: 'tier_up', icon: '↑', label: '성능 올리기', detail: '이 폰에 맞는 더 정밀한 팩을 안내해요' },
    tier_pack_clear: { id: 'tier_pack_clear', icon: '🧹', label: '받은 팩 지우기 (용량 비우기)', detail: '내려받은 고급 팩을 지워 저장공간을 비워요' }
  };

  var RULE_PREFIX = 'ai_rule_';
  var APP_CMD_SLUG_PREFIX = '명령_app_cmd_';

  function cmdOf(id, icon, label) {
    id = String(id || '');
    if (CMD[id]) return CMD[id];
    if (id.indexOf('open_tab:') === 0) {
      var key = id.slice(9);
      for (var i = 0; i < TABS.length; i++) if (TABS[i].key === key) return { id: id, icon: TABS[i].icon, label: TABS[i].label, detail: '' };
    }
    if (id.indexOf('fridge_mode:') === 0) {
      var fp = id.split(':');
      var mm = modeMeta(fp[2]);
      return { id: id, icon: mm.icon, label: fridgeSlotLabelFromStorage(fp[1]) + ' → ' + mm.label + ' 모드로 바꾸기', detail: '🥬 김치 · ❄️ 냉장 · 🧊 냉동 모드에 따라 색감·라벨·기본 유통기한이 바뀌어요' };
    }
    if (id.indexOf('card_target_set:') === 0) {
      var cp = id.split(':');
      var cname = ''; try { cname = decodeURIComponent(cp[1] || ''); } catch (e1) { cname = cp[1] || ''; }
      return { id: id, icon: '💳', label: cname + ' 월 실적 ' + fmtWonShort(Number(cp[2] || 0)) + ' 설정', detail: '가계부에서 이 카드 지출을 자동 합산해 남은 실적을 보여 줘요' };
    }
    if (id.indexOf('wallet_topup:') === 0) {
      var wp = id.split(':');
      var wname = ''; try { wname = decodeURIComponent(wp[1] || ''); } catch (e2) { wname = wp[1] || ''; }
      return { id: id, icon: '💳', label: wname + ' ' + fmtWonShort(Number(wp[2] || 0)) + ' 충전', detail: '충전 페이 잔액에 더하고 가계부에 충전(지출)으로 기록해요' };
    }
    if (id.indexOf('last_edit:') === 0) {
      var ep = id.slice(10).split('=');
      var fld = ep[0], val = ''; try { val = decodeURIComponent(ep.slice(1).join('=') || ''); } catch (e3) { val = ep.slice(1).join('=') || ''; }
      var flabel = { who: '결제자', amount: '금액', category: '카테고리', method: '결제수단', title: '내용', date: '날짜' }[fld] || fld;
      var vshow = fld === 'amount' ? fmtWonShort(Number(val)) : val;
      return { id: id, icon: '✏️', label: '방금 기록 ' + flabel + '을(를) ' + vshow + '(으)로 바꾸기', detail: '직전 저장한 내역을 고치고, 같은 가게 학습 규칙도 함께 교정해요' };
    }
    return { id: id, icon: icon || '✨', label: label || id, detail: '' };
  }

  function normPhrase(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function normKeyPhrase(s) { return normPhrase(s).replace(/[^0-9a-z가-힣]/g, ''); }
  /** ❓ 질문 문장인지 — 질문은 탭 열기 명령으로 실행하거나 학습하지 않는다 (2026-12-28) */
  function isQuestionPhrase(s) {
    var t = String(s == null ? '' : s).trim();
    if (!t) return false;
    if (/[?？]\s*$/.test(t)) return true;
    if (/(얼마|몇\s*(?:개|번|건|시|일)|있어|있나|없어|없나|언제|뭐야|뭔데|일까|인가요|나요|할까|됐어|야\s*$)/.test(t) && !/(열어|보여\s*줘|보여줘|이동해|가\s*줘|들어가|켜\s*줘|켜줘|해\s*줘|해줘|지워|삭제|바꿔|고쳐|등록해|추가해|설정해)/.test(t)) return true;
    return false;
  }

  /** 🧠 사용자가 모호한 명령 확인 팝업에서 고른 표현을 app_cmd 학습 규칙으로 기억한다 */
  function learn(phrase, commandId, opts) {
    var kw = normPhrase(phrase);
    var id = String(commandId || '').trim();
    if (!kw || !id) return null;
    // ❓ 질문 문장은 “탭 열기” 같은 앱 명령으로 학습하지 않는다
    if (isQuestionPhrase(kw)) return null;
    var slug = APP_CMD_SLUG_PREFIX + normKeyPhrase(kw).slice(0, 40);
    var c = cmdOf(id);
    var auto = !!(opts && opts.source === 'ai_auto');
    var obj = {
      slug: slug,
      title: '“' + kw.slice(0, 30) + '” → ' + c.label + ' (말로 실행)',
      value: '사용자가 “' + kw.slice(0, 40) + '”라고 말하면 ' + c.label + ' 기능을 확인 없이 바로 실행한다. (' + (auto ? 'AI가 실행하고 자동 저장' : '말·글로 직접 지정') + ')',
      source: (opts && opts.source) || 'manual',
      auto: auto || undefined,
      field: 'app_cmd',
      keyword: kw,
      result: id,
      updatedAt: new Date().toISOString()
    };
    try { localStorage.setItem(RULE_PREFIX + slug, JSON.stringify(obj)); } catch (e) {}
    return { slug: slug, field: 'app_cmd', keyword: kw, result: id, label: c.label, auto: auto };
  }

  /** 저장된 app_cmd 학습 규칙에서 이 표현에 맞는 기능을 찾는다 */
  function findLearned(text) {
    var key = normKeyPhrase(text);
    var full = normPhrase(text);
    if (!key) return null;
    var best = null;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(RULE_PREFIX) !== 0) continue;
        var o = null;
        try { o = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { o = null; }
        if (!o || o.field !== 'app_cmd' || !o.result) continue;
        var kwKey = normKeyPhrase(o.keyword || '');
        if (!kwKey || kwKey.length < 2) continue;
        var hit = (key === kwKey) || (key.indexOf(kwKey) >= 0) || (kwKey.indexOf(key) >= 0 && key.length >= 3) || (full && normPhrase(o.keyword) === full);
        if (!hit) continue;
        var score = kwKey.length + (key === kwKey ? 100 : 0);
        if (!best || score > best.score) best = { id: String(o.result), keyword: String(o.keyword || ''), slug: String(o.slug || ''), score: score };
      }
    } catch (e) {}
    return best;
  }

  /** 학습 규칙에 저장된 하위 표현이 본문에서 차지한 범위 (남은 기록 문장 계산용) */
  function learnedSpan(text, keyword) {
    var idx = normPhrase(text).indexOf(normPhrase(keyword));
    if (idx < 0) return null;
    // 원문에서 앞뒤 공백·조사만큼만 늘려 잡는다 (긴 문장에서 키워드 부분만 제거)
    return [idx, Math.min(text.length, idx + String(keyword).length + 2)];
  }

  function cleanResidual(s) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    var prev;
    do {
      prev = t;
      t = t.replace(/^(?:그리고|그러고|그런데|또|일단|잠깐|,|;|·|및|하고)\s*/g, '').trim();
      t = t.replace(/(?:,|;|·|\s|하고|그리고|또|및|해\s*주고|해주고|하고서|하구서|줘서|주고)+$/g, '').trim();
    } while (t !== prev);
    return t;
  }

  function spansOverlap(a, b) { return a[0] < b[1] && a[1] > b[0]; }

  /** 본문에서 명령 문구를 찾는다. 반환: { commands:[...], ambiguous:bool, candidates:[...], spans:[] } */
  function detect(raw) {
    var rawText = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    var text = normalizeDialect(rawText);
    var low = text.toLowerCase();
    var spans = [];
    var commands = [];
    var ambiguous = false;
    var candidates = [];

    // 🧠 0순위 — 예전에 사용자가 고른 표현(app_cmd 학습 규칙)이 있으면 확인 없이 바로 실행
    var learnedHit = text ? (findLearned(text) || findLearned(rawText)) : null;
    if (learnedHit) {
      var ls = learnedSpan(text, learnedHit.keyword) || [0, text.length];
      var resTxt = cleanResidual(text.slice(0, ls[0]) + ' ' + text.slice(ls[1]));
      return {
        hasCommand: true, ambiguous: false, command: cmdOf(learnedHit.id), candidates: [],
        residualText: /\d/.test(resTxt) ? resTxt : '', span: ls, spans: [ls], learned: true, learnedKeyword: learnedHit.keyword
      };
    }

    function addSpan(s, e) { spans.push([s, e]); }

    // 0) "위에 뜨는/맨 위에 나오는 … 꺼 줘", "위에 바 없애줘" 처럼 무엇을 끄는지 모호한 경우
    function checkGenericTopToggle() {
      var TOP = '((?:맨\\s*)?위(?:에|쪽)?\\s*(?:뜨는|나오는|있는|떠\\s*있는|보이는|뭔가|거|것|바|버튼|알림|아이콘|창)|화면\\s*(?:맨\\s*)?위(?:에|쪽)|상단(?:에|쪽)?\\s*(?:뜨는|있는|뭔가|거|바|알림))';
      var m = new RegExp(TOP + '\\s*(?:알림\\s*)?[^\\n]{0,8}?(?:꺼|끄|숨겨|숨기|안\\s*보이게|없애|제거|치워|꺼줘)[^\\n]{0,4}');
      var mOn = new RegExp(TOP + '\\s*(?:알림\\s*)?[^\\n]{0,8}?(?:켜|보이게|나오게|띄워)[^\\n]{0,4}');
      var hit = m.exec(text) || mOn.exec(text);
      if (!hit) return false;
      var isOn = !m.test(text) && mOn.test(text);
      ambiguous = true;
      candidates = isOn
        ? [cmdOf('quickbar_on'), cmdOf('push_on')]
        : [cmdOf('quickbar_off'), cmdOf('push_off')];
      addSpan(hit.index, hit.index + hit[0].length);
      return true;
    }

    // 0-a) 📱 v2.0.0 — 기기 사양 등급 명령 ("사양 낮춰줘" · "성능 올려줘" · "팩 지워줘" · "내 폰 몇 등급")
    (function () {
      if (commands.length) return;
      var TD = window.WooriDeviceTier;
      var id = (TD && typeof TD.routeIntent === 'function') ? TD.routeIntent(text) : null;
      if (!id) id = (TD && typeof TD.routeIntent === 'function') ? TD.routeIntent(rawText) : null;
      if (!id) return;
      commands.push(cmdOf(id));
      addSpan(0, text.length);
    })();

    // 1) 상단 퀵 바 (명시적으로 퀵 바·알림 바·상단 버튼을 말한 경우)
    (function () {
      var re = /(?:상단\s*(?:알림\s*)?(?:퀵\s*바|퀵바|바|버튼|알림)|(?:알림창\s*)?(?:퀵\s*바|퀵바|바로가기\s*바|알림\s*바|맨\s*위\s*바)|상단\s*알림)/g;
      var m;
      while ((m = re.exec(text)) !== null) {
        var wordStart = m.index;
        var wordEnd = m.index + m[0].length;
        var after = text.slice(wordEnd, wordEnd + 8);
        var vm = /^\s*(?:를|을|이|가|은|는|좀|쫌)?\s*(?:꺼|끄|켜|숨겨|숨기|안\s*보이게|없애|제거|치워|비활성|중지|보이게|나오게|띄워|표시)\s*(?:줘|줘요|주세요|고|서|면|까|둬|둬요|요)?/.exec(after);
        if (!vm) continue;
        var verb = vm[0];
        var off = /(꺼|끄|숨겨|숨기|안\s*보이게|없애|제거|치워|비활성|중지)/.test(verb);
        var on = !off && /(켜|보이게|나오게|띄워|표시)/.test(verb);
        if (!off && !on) continue;
        if (spans.length && spansOverlap([wordStart, wordEnd], spans[0])) continue;
        commands.push(off ? cmdOf('quickbar_off') : cmdOf('quickbar_on'));
        addSpan(wordStart, wordEnd + verb.length);
        // "위에 뜨는 알림 바 꺼 줘" — 앞의 '위에 뜨는' 같은 수식어도 명령 범위에 포함(뒤의 기록 문장은 건드리지 않음)
        var preStart = Math.max(0, wordStart - 10);
        var pre = text.slice(preStart, wordStart);
        var pm = /((?:맨\s*)?위에?\s*(?:뜨는|나오는|있는|떠\s*있는|보이는)|화면\s*(?:맨\s*)?위(?:에|쪽)?|상단)\s*(?:알림\s*)?$/.exec(pre);
        if (pm) spans[spans.length - 1][0] = preStart + pm.index;
        else {
          var pm2 = /((?:맨\s*)?위(?:에|쪽)?\s*|화면\s*(?:맨\s*)?위(?:에|쪽)?\s*|상단\s*)$/.exec(pre);
          if (pm2) spans[spans.length - 1][0] = preStart + pm2.index;
        }
        break;
      }
    })();

    // 2) 앱 잠금 (PIN · 비밀번호 · 남이 못 보게)
    (function () {
      if (commands.length) return;
      var re = /((?:비밀\s*번호|암호|잠금|잠가|잠궈|잠그|잠금\s*화면|앱\s*잠금|남이\s*(?:못\s*)?보게|남이\s*못보게|다른\s*사람이?\s*(?:못\s*)?보게|비밀\s*스럽게)[^\n]{0,16})/;
      var m = re.exec(text);
      if (!m) return;
      var seg = m[0];
      // "잠가 줘·잠궈 줘·비밀번호 걸어 줘" → 잠금 켜기 / "잠금 풀어·해제·꺼" → 잠금 끄기
      var lockOffRe = /(풀어|풀어줘|풀어\s*줘|해제|없애|꺼\s*줘|꺼줘|꺼|끄|지워|비활성|중지|안\s*할래|필요\s*없)/;
      if (lockOffRe.test(seg)) {
        commands.push(cmdOf('lock_off'));
      } else if (/(걸어|걸어줘|걸어\s*줘|잠가|잠궈|잠그|설정|해\s*줘|해줘|놓아|놓아줘|해\s*둬|해둬|켜|켜줘|켜\s*줘|만들어)/.test(seg)) {
        commands.push(cmdOf('lock_on'));
      } else {
        return;
      }
      addSpan(m.index, m.index + seg.length);
    })();

    // 3) CSV · 엑셀
    (function () {
      if (commands.length) return;
      var m = /((?:엑셀|csv|스프레드\s*시트|구글\s*시트|표\s*파일|가계부\s*파일)[^\n]{0,14})/i.exec(text);
      if (m && EXPORT_RE.test(m[0] + ' ' + text.slice(m.index + m[0].length, m.index + m[0].length + 8))) {
        var segLen = m[0].length;
        var tail = text.slice(m.index + segLen, m.index + segLen + 8);
        var tm = /^[^\n]{0,8}?(?:뽑아|뽑아줘|뽑아\s*줘|저장|내보내|내보내줘|내보내\s*줘|추출|만들어|만들어줘|다운|다운로드|받아|공유|줘)[^\n]{0,2}/.exec(tail);
        if (tm) segLen += tm[0].length;
        commands.push(cmdOf('export_csv'));
        addSpan(m.index, m.index + segLen);
        return;
      }
      // 구체적인 이름 없이 "파일로 저장/뽑아 줘" → CSV vs 백업 모호
      if (/(?:\d+)?\s*내역(?:을|이)?\s*(?:파일로|파일)\s*(?:뽑아|저장|내보내|추출|만들어)/.test(text) || /(?:파일로|파일)\s*(?:뽑아|저장|내보내|추출|만들어)\s*(?:줘|줘요|주세요|해)?/.test(text)) {
        var mg = /(?:파일로|파일)\s*(?:뽑아|저장|내보내|추출|만들어)[^\n]{0,8}/.exec(text) || /내역(?:을|이)?\s*(?:파일로|파일)\s*[^\n]{0,10}/.exec(text);
        ambiguous = true;
        candidates = [cmdOf('export_csv'), cmdOf('backup_json')];
        if (mg) addSpan(mg.index, mg.index + mg[0].length);
        return;
      }
    })();

    // 4) 백업 · 복원
    (function () {
      if (commands.length) return;
      var m = /((?:전체\s*)?(?:데이터|자료|기록)\s*(?:전부|모두|다)?\s*(?:백업|저장|보관)[^\n]{0,10}|백업\s*(?:파일)?\s*(?:해|해줘|해\s*줘|떠|만들어|저장|받아|다운|내려)[^\n]{0,8}|백업(?:을|이)?\s*(?:받아|해|저장))/.exec(text);
      var restore = /((?:백업\s*(?:파일)?|데이터)\s*(?:복원|되돌려|불러|올려|넣어)[^\n]{0,10}|(?:복원|되돌려|되돌리)[^\n]{0,8}|백업\s*불러[^\n]{0,6})/.exec(text);
      if (restore) {
        commands.push(cmdOf('restore_json'));
        addSpan(restore.index, restore.index + restore[0].length);
        return;
      }
      if (m) {
        // "데이터 저장"만 딱 말하면 백업(JSON)으로 확실하게 처리
        commands.push(cmdOf('backup_json'));
        addSpan(m.index, m.index + m[0].length);
      }
    })();

    // 5) 검색
    (function () {
      if (commands.length) return;
      var m = /((?:가계부|내역|장부|지출)\s*)?(?:검색(?:창|해|해줘|해\s*줘|하자|기|을|으로)?|찾아\s*줘|찾아줘)[^\n]{0,8}/.exec(text);
      if (!m) return;
      // "OOO 찾아 줘"처럼 특정 가게를 찾는 말도 검색 열기로 이어 준다
      if (/(검색|찾아)/.test(m[0])) {
        commands.push(cmdOf('open_search'));
        addSpan(m.index, m.index + m[0].length);
      }
    })();

    // 6) 지난달 비교 / 추이 그래프
    (function () {
      if (commands.length) return;
      var cmp = /((?:지난\s*달|저번\s*달|전\s*달)\s*(?:이맘때|같은\s*날|대비|이랑|과|와|보다|비교)?\s*(?:비교|비교해|얼마나|차이|보여|보여줘|보여\s*줘|알려|알려줘)[^\n]{0,8})/;
      var c = cmp.exec(text);
      if (c && /(지난\s*달|저번\s*달|전\s*달)/.test(c[0]) && /(비교|차이|이맘때|같은\s*날|대비|얼마나|보다)/.test(c[0])) {
        commands.push(cmdOf('open_compare'));
        addSpan(c.index, c.index + c[0].length);
        return;
      }
      var tr = /((?:6\s*개월|육\s*개월|여섯\s*달|월별|매달|요일별?|소비\s*패턴|지출\s*추이|소비\s*추이|그래프|차트)[^\n]{0,12})/.exec(text);
      if (tr && OPEN_RE.test(tr[0] + ' ' + text.slice(tr.index + tr[0].length, tr.index + tr[0].length + 6))) {
        commands.push(cmdOf('open_trend'));
        addSpan(tr.index, tr.index + tr[0].length);
        if (!OPEN_RE.test(tr[0])) {
          var tail = text.slice(tr.index + tr[0].length, tr.index + tr[0].length + 6);
          var tm = /^[^\n]{0,4}?(?:보여|보여줘|보기|열어|열기|봐|확인)[^\n]{0,2}/.exec(tail);
          if (tm && spans.length) spans[spans.length - 1][1] += tm[0].length;
        }
      }
    })();

    // 7) 설정 · AI 모달
    (function () {
      if (commands.length) return;
      var st = /((?:앱\s*)?설정\s*(?:창|화면|탭|을|으로|에)?\s*(?:열어|열어줘|열어\s*줘|보여|보여줘|보여\s*줘|들어가|켜줘|으로|에\s*가)?|설정창[^\n]{0,6}|설정\s*열[^\n]{0,4})/.exec(text);
      if (st && (/(열어|보여|들어가|켜|가)/.test(st[0]) || /^(?:앱\s*)?설정$/.test(text.trim()))) {
        commands.push(cmdOf('open_settings'));
        addSpan(st.index, st.index + st[0].length);
        return;
      }
      var ai = /((?:AI\s*(?:사진|캡처|자동\s*입력|입력)|사진\s*(?:으로|로)\s*기록|사진\s*찍어|캡처\s*올려|영수증\s*(?:찍|촬영|올려))[^\n]{0,8})/i.exec(text);
      if (ai && (OPEN_RE.test(ai[0]) || /(찍|촬영|올려|열어|켜)/.test(ai[0]))) {
        commands.push(cmdOf('open_ai'));
        addSpan(ai.index, ai.index + ai[0].length);
      }
    })();

    // 7-b) 🧊 김치냉장고 · 맞춤 3D 칸 모드 전환 — "김치냉장고 아래칸 냉동으로 바꿔 줘"
    (function () {
      if (commands.length || ambiguous) return;
      if (!/(김치\s*냉장고|맞춤\s*(?:선반|칸|서랍|보관)|냉장고\s*(?:칸|서랍)|아래칸|위칸|중칸|하칸|상칸|왼칸|오른칸)/.test(text)) return;
      if (!/(바꿔|바꾸|고쳐|설정|전환|해\s*줘|해줘|해\s*놔)/.test(text)) return;
      var t2 = text.replace(/김치\s*냉장고/g, '').replace(/맞춤\s*냉장고/g, '');
      var mode = '';
      if (/냉동/.test(t2)) mode = 'freezer';
      else if (/냉장/.test(t2)) mode = 'fridge';
      else if (/김치/.test(t2)) mode = 'kimchi';
      if (!mode) return;
      // 칸 후보: 김치냉장고 형태(스탠드 상·중·하 ↔ 뚜껑 좌·우)
      var form = 'stand'; try { form = localStorage.getItem('fridge_kimchi_form_v1') === 'lid' ? 'lid' : 'stand'; } catch (e0) {}
      var kSlots = form === 'lid' ? ['kimchi_l', 'kimchi_r'] : ['kimchi_top', 'kimchi_mid', 'kimchi_bot'];
      var slot = '';
      // 1) 직접 붙인 칸 이름(fridge_zone_labels_v1)과 겹치면 최우선
      try {
        var labs = JSON.parse(localStorage.getItem('fridge_zone_labels_v1') || '{}') || {};
        Object.keys(labs).forEach(function (sid) {
          if (slot) return;
          var nm = String(labs[sid] || '').replace(/\s+/g, '');
          if (nm.length >= 2 && text.replace(/\s+/g, '').indexOf(nm) >= 0) slot = sid;
        });
      } catch (e1) {}
      // 2) 맞춤 선반·문짝·냉동칸·서랍 N
      if (!slot) {
        var fm = /(?:맞춤\s*)?(선반|문짝\s*칸?|냉동\s*칸?|서랍)\s*(\d+)/.exec(text);
        if (fm) {
          var grp = fm[1].indexOf('선반') >= 0 ? 'main' : (fm[1].indexOf('문') >= 0 ? 'door' : (fm[1].indexOf('냉동') >= 0 ? 'freezer' : 'drawer'));
          slot = 'fz3_' + grp + '_' + Number(fm[2]);
        }
      }
      // 3) 김치냉장고 칸 위치 표현
      var isKimchiContext = /(김치\s*냉장고)/.test(text);
      if (!slot && isKimchiContext) {
        if (/(아래칸|하칸|밑칸|아래\s*서랍|아래쪽|맨\s*아래)/.test(text)) slot = form === 'lid' ? 'kimchi_r' : 'kimchi_bot';
        else if (/(중칸|중간|가운데)/.test(text)) slot = form === 'lid' ? 'kimchi_l' : 'kimchi_mid';
        else if (/(위칸|상칸|윗칸|맨\s*위|위쪽)/.test(text)) slot = form === 'lid' ? 'kimchi_l' : 'kimchi_top';
        else if (/(왼칸|왼쪽|좌측)/.test(text)) slot = 'kimchi_l';
        else if (/(오른칸|오른쪽|우측)/.test(text)) slot = 'kimchi_r';
      }
      if (!slot) {
        // 칸을 말하지 않으면 확인 팝업 (김치냉장고 칸 중 고르기)
        ambiguous = true;
        candidates = kSlots.map(function (sid) { return cmdOf('fridge_mode:' + sid + ':' + mode); });
        addSpan(0, text.length);
        return;
      }
      commands.push(cmdOf('fridge_mode:' + slot + ':' + mode));
      addSpan(0, text.length);
    })();

    // 7-c) 💳 카드 월 실적 설정 — "롯데카드 실적 40만원 설정해 줘"
    (function () {
      if (commands.length || ambiguous) return;
      if (!/(실적|최소|목표\s*실적|실적\s*목표)/.test(text)) return;
      if (!/(카드|페이|지역화폐|현금)/.test(text)) return;
      var ct = null;
      try { if (window.WooriCardTargets && typeof window.WooriCardTargets.parseText === 'function') ct = window.WooriCardTargets.parseText(text); } catch (e0) {}
      if (!ct || !ct.ok || !ct.card || !(ct.card.target > 0)) return;
      commands.push({ id: 'card_target_set:' + encodeURIComponent(ct.card.name) + ':' + ct.card.target, icon: '💳', label: ct.card.name + ' 월 실적 ' + fmtWonShort(ct.card.target) + ' 설정', detail: '' });
      addSpan(0, text.length);
    })();

    // 7-d) 💳 충전 페이 충전 — "여수페이 50만원 충전해 줘"
    (function () {
      if (commands.length || ambiguous) return;
      if (!/충전/.test(text)) return;
      var pm = /(섬섬\s*여수\s*페이|여수\s*페이|지역\s*화폐|지역사랑\s*상품권|네이버\s*페이\s*머니?|네이버\s*페이|카카오\s*페이\s*머니?|카카오\s*페이|토스\s*페이|쿠페이\s*머니?|쿠페이|삼성\s*페이|애플\s*페이|페이코|[가-힣A-Za-z]{1,8}\s*페이)/.exec(text);
      if (!pm) return;
      var payName = String(pm[1] || '').replace(/\s+/g, '');
      var rest = text.replace(pm[0], ' ');
      var am = /([0-9][0-9,]*(?:\.[0-9]+)?\s*(?:만|천|백|억)?\s*원?|[영공일이삼사오육칠팔구십백천만억조]{1,8}\s*원?)/g;
      var amount = 0, mm;
      while ((mm = am.exec(rest)) !== null) {
        var tok = String(mm[1] || '').trim();
        if (!tok || !/[0-9영공일이삼사오육칠팔구십백천만억조]/.test(tok)) continue;
        var v = parseWonToken(tok);
        if (v >= 1000) { amount = v; break; }
      }
      if (!(amount > 0)) return;
      if (amount < 10000) amount = amount * 10000;
      commands.push({ id: 'wallet_topup:' + encodeURIComponent(payName) + ':' + Math.round(amount), icon: '💳', label: payName + ' ' + fmtWonShort(amount) + ' 충전', detail: '' });
      addSpan(0, text.length);
    })();

    // 7-e) ↩️✏️ 방금·아까 기록 즉시 취소·수정 — "방금 거 지워 줘" · "방금 그거 은희가 낸 거로 바꿔 줘" · "아까 거 3만원 아니라 2만원이야"
    (function () {
      if (commands.length || ambiguous) return;
      var ref = /(방금|아까|직전|마지막\s*기록|방금\s*그거|방금\s*거|방금\s*기록|아까\s*그거|아까\s*거)/.exec(text);
      if (!ref) return;
      var delRe = /(지워|지우|삭제|취소|없애|무르|무러|되돌려|지워\s*줘|삭제해\s*줘|취소해\s*줘)/;
      var changeRe = /(바꿔|바꿔\s*줘|고쳐|수정|아니라|아니고|말고|아니야|아니라서|아니|땜에|땜시|→|->)/;
      if (!delRe.test(text) && !changeRe.test(text)) return;
      // 1) 금액 교정: "3만원 아니라 2만원" → 뒤의 금액(2만원)
      var amCorr = /([0-9][0-9,]*(?:\.[0-9]+)?\s*(?:만|천|백|억)?\s*원?|[영공일이삼사오육칠팔구십백천만억조]{1,8}\s*원?)\s*(?:아니라|아니고|말고|아니라서|아니야|아니|땜에|땜시|→|->)\s*([0-9][0-9,]*(?:\.[0-9]+)?\s*(?:만|천|백|억)?\s*원?|[영공일이삼사오육칠팔구십백천만억조]{1,8}\s*원?)/.exec(text);
      if (amCorr) {
        var newAmt = parseWonToken(amCorr[2]);
        if (newAmt >= 10000) {
          commands.push(cmdOf('last_edit:amount=' + newAmt));
          addSpan(0, text.length);
          return;
        }
      }
      // 2) 결제자 교정: "은희가 낸 거로 바꿔 줘"
      var who = '';
      try {
        var pn = JSON.parse(localStorage.getItem('people_names') || 'null');
        if (Array.isArray(pn)) {
          pn.forEach(function (nm) {
            if (!who && nm && nm.length >= 2 && text.indexOf(nm) >= 0 && /(낸|쓴|결제|사용|기록|걸로|로\s*바꿔|으로\s*바꿔|이\s*냈|가\s*냈|이\s*냄|가\s*냄)/.test(text)) who = nm;
          });
        }
      } catch (e1) {}
      if (who) {
        commands.push(cmdOf('last_edit:who=' + encodeURIComponent(who)));
        addSpan(0, text.length);
        return;
      }
      // 3) 금액으로만 바꿔: "방금 거 2만원으로 바꿔 줘"
      var amSet = /([0-9][0-9,]*(?:\.[0-9]+)?\s*(?:만|천|백|억)?\s*원?)\s*(?:으로|로)\s*(?:바꿔|고쳐|수정)/.exec(text);
      if (amSet) {
        var nv = parseWonToken(amSet[1]);
        if (nv >= 10000) { commands.push(cmdOf('last_edit:amount=' + nv)); addSpan(0, text.length); return; }
      }
      // 4) 삭제·취소
      if (delRe.test(text)) {
        commands.push(cmdOf('undo_last'));
        addSpan(0, text.length);
        return;
      }
    })();

    // 8) 탭 이동 (예: "냉장고 보여 줘", "차량 탭 열어 줘")
    (function () {
      if (commands.length) return;
      // ❓ 질문(“달걀 몇 개 있어” · “화장지 있어?”)은 탭 열기 명령으로 빠지지 않는다
      if (isQuestionPhrase(text)) return;
      for (var i = 0; i < TABS.length; i++) {
        var tb = TABS[i];
        var m = tb.re.exec(low);
        if (!m) continue;
        var after = text.slice(m.index + m[0].length, m.index + m[0].length + 14);
        var before = text.slice(Math.max(0, m.index - 8), m.index);
        if (!OPEN_RE.test(after) && !OPEN_RE.test(before) && !/(탭|화면)/.test(m[0])) continue;
        // "보여줘" 처럼 이어 붙은 말까지 span 에 넣는다
        var tailLen = 0;
        var tm = /^[^\n]{0,4}?(?:탭|화면)?\s*(?:열어\s*주세요|열어\s*줘|열어줘|열어|보여\s*주세요|보여\s*줘|보여줘|보여|가\s*줘|가줘|열기|이동|확인해\s*줘|확인해줘|확인|봐|보자)[^\n]{0,2}/.exec(after);
        if (!tm && /^(?:\s*탭|\s*화면)/.test(after)) tm = /^(?:\s*탭|\s*화면)[^\n]{0,8}/.exec(after);
        if (tm) tailLen = tm[0].length;
        commands.push(cmdOf('open_tab:' + tb.key, tb.icon, tb.label));
        addSpan(Math.max(0, m.index - 0), m.index + m[0].length + tailLen);
        break;
      }
    })();

    // 9) 위에서 아무것도 못 잡았으면 "위에 뜨는 거 꺼 줘" 같은 모호한 표현 확인
    if (!commands.length && !ambiguous) checkGenericTopToggle();

    if (!commands.length && !ambiguous) {
      return { hasCommand: false, ambiguous: false, command: null, candidates: [], residualText: text, span: null };
    }

    // 남은 문장(기록과 섞인 경우) 계산
    spans.sort(function (a, b) { return a[0] - b[0]; });
    var residual = '', cur = 0;
    for (var s = 0; s < spans.length; s++) {
      if (spans[s][0] < cur) continue;
      residual += text.slice(cur, spans[s][0]);
      cur = spans[s][1];
    }
    residual += text.slice(cur);
    residual = cleanResidual(residual);
    // 남은 문장이 너무 짧고 숫자/금액도 없으면 기록으로 보지 않는다
    if (!/\d/.test(residual) && residual.length < 2) residual = '';

    return {
      hasCommand: true,
      ambiguous: ambiguous,
      command: commands[0] || null,
      candidates: ambiguous ? candidates : [],
      residualText: residual,
      span: spans[0] || null,
      spans: spans
    };
  }

  function interpret(text) { return detect(text); }

  window.WooriAppCommands = {
    version: '1.2.0',
    interpret: interpret,
    learn: learn,
    findLearned: findLearned,
    cmdOf: cmdOf,
    normalizeDialect: normalizeDialect,
    isQuestionPhrase: isQuestionPhrase,
    DIALECT_MAP: DIALECT_MAP,
    parseWonToken: parseWonToken,
    APP_CMD_RULE_PREFIX: RULE_PREFIX + APP_CMD_SLUG_PREFIX,
    commands: CMD,
    _tabs: TABS
  };
})();
