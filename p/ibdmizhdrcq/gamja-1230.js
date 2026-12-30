/* ============================================================
 * 포켓집사 — 🐱 감자 12/30 확장 두뇌 (0원 로컬 · WooriGamja1230)
 * ------------------------------------------------------------
 * · 형용사·상태 질문 ("유통기한 짧은 거", "제일 비싼 거", "아직 안 낸 고정비", "곧 만기")
 * · 탭·카드 순서 명령 + 사용법 설명 + [제가 대신 바꿔 드릴까요?] 1탭 확인
 * · 목적별 모으기 통장 (✈️ 여행 · 🎨 취미 · 🛍️ 큰 지출 · 🛟 비상금) 말 명령
 * · 사고·병원·진료과·수술 키워드별 보험 보장내역 조회 (참고용 안내)
 * · 부정/예외 ("냉장고엔 넣지 말고 가계부만") · 금액 정정 ("5만원 아니고 5만 5천원")
 * · 모든 기능은 gamja-1229(prNormalize·plus) 위에 얹혀 공통 한국어 두뇌를 공유한다.
 * ============================================================ */
(function () {
  'use strict';
  var LS = window.localStorage;

  function g(k, d) { try { var v = LS.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function gj(k, d) { try { var v = JSON.parse(LS.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function sj(k, v) { try { LS.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function p2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function isoOf(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function todayIso() { return isoOf(new Date()); }
  function addDays(iso, n) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return ''; var d = new Date(+m[1], +m[2] - 1, +m[3], 12); d.setDate(d.getDate() + n); return isoOf(d); }
  function diffDays(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return null; var d = new Date(+m[1], +m[2] - 1, +m[3], 12); var t = new Date(); t.setHours(12, 0, 0, 0); return Math.round((d - t) / 86400000); }
  function fmt(n) { try { return Math.round(Number(n) || 0).toLocaleString('ko-KR'); } catch (e) { return String(Math.round(Number(n) || 0)); } }
  function won(n) { return fmt(n) + '원'; }
  function normKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, ''); }
  function readPrefix(prefix) {
    var out = [];
    try { for (var i = 0; i < LS.length; i++) { var k = LS.key(i); if (k && k.indexOf(prefix) === 0) { var o = gj(k, null); if (o != null) out.push({ key: k, obj: o }); } } } catch (e) {}
    return out;
  }
  function loadTx() { return readPrefix('tx_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && !o.deleted; }); }
  function loadFridge() { return readPrefix('custom_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && o.name && !o.deleted && (o.status || 'active') === 'active'; }); }
  function loadFridgeAll() { return readPrefix('custom_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && o.name && !o.deleted; }); }
  function loadMed() { return readPrefix('med_item_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name; }); }
  function loadIns() { return readPrefix('ins_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && !o.deleted; }); }
  function loadFplans() { return readPrefix('fplan_').map(function (e) { return { key: e.key, obj: e.obj }; }).filter(function (x) { return x.obj && x.obj.title; }); }
  function people() { var a = gj('people_names', []); if (!Array.isArray(a) || !a.length) a = ['나']; return a; }
  function ans(title, lines, extra) { var o = { ok: true, icon: '🐱', title: title || '', message: '', lines: lines || [], undo: false, focus: null }; if (extra) for (var k in extra) o[k] = extra[k]; return o; }

  /* ============================================================
   * 1) 형용사·상태 질문 (정렬·상태 조회)
   * ============================================================ */
  function qExpiryShort(t) {
    if (!/(유통기한|소비기한|기한|먼저\s*먹|빨리\s*먹|곧\s*상|상할|임박|급한\s*거|급해|언제\s*먹)/.test(t)) return null;
    if (!/(짧|빨리|곧|임박|급|먼저|상하|상할|먹어야|남은|가까)/.test(t)) return null;
    var items = loadFridge().filter(function (o) { return o.expiry || (o.zone && o.zone !== 'pantry'); });
    if (!items.length) return { kind: 'plus', op: 'g1230-answer', title: '🧊 냉장고에 등록된 식재료가 없어요', lines: ['사진이나 “우유 12월 31일까지 냉장”처럼 말해서 넣어 보세요.'] };
    items.forEach(function (o) { o._d = o.expiry ? diffDays(o.expiry) : 9999; });
    items.sort(function (a, b) { return a._d - b._d; });
    var top = items.slice(0, 6);
    var lines = top.map(function (o, i) {
      var d = o.expiry ? (o._d < 0 ? ('만료 +' + Math.abs(o._d) + '일') : (o._d === 0 ? 'D-DAY' : 'D-' + o._d)) : '기한 미입력';
      return (i + 1) + '. ' + o.name + (o.qty > 1 ? ' ×' + o.qty : '') + ' — ' + d + (o.expiry ? ' (' + o.expiry + ')' : '');
    });
    var urg = items.filter(function (o) { return o._d <= 3; }).length;
    return { kind: 'plus', op: 'g1230-answer', title: '⏰ 유통기한 짧은 것부터 ' + top.length + '개예요', lines: lines.concat([urg ? ('이 중 ' + urg + '개는 3일 안에 먹어야 해요 — “' + top[0].name + ' 다 먹었어”라고 말하면 정리해 드려요.') : '3일 안에 급한 품목은 없어요.']), choices: [{ key: 'tab:fridge', label: '🧊 냉장고 열기' }] };
  }
  function qMostExpensive(t) {
    if (!/(제일|가장)\s*(비싼|큰|많이\s*쓴|높은)|비싼\s*거|큰\s*지출|돈\s*많이\s*쓴/.test(t)) return null;
    var ym = todayIso().slice(0, 7);
    var txs = loadTx().filter(function (x) { return String(x.date || '').indexOf(ym) === 0 && (x.type || '지출') === '지출' && Number(x.amount) > 0; });
    if (!txs.length) return { kind: 'plus', op: 'g1230-answer', title: '이번 달 지출이 아직 없어요', lines: ['지출을 기록하면 가장 큰 지출을 바로 알려 드려요.'] };
    txs.sort(function (a, b) { return Number(b.amount) - Number(a.amount); });
    if (/많이\s*쓴|카테고리|어디에\s*많이/.test(t)) {
      var byCat = {};
      txs.forEach(function (x) { var c = x.category || '기타'; byCat[c] = (byCat[c] || 0) + Number(x.amount); });
      var cats = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; }).slice(0, 5);
      return { kind: 'plus', op: 'g1230-answer', title: '📊 이번 달 많이 쓴 카테고리 TOP ' + cats.length, lines: cats.map(function (c, i) { return (i + 1) + '. ' + c + ' ' + won(byCat[c]); }) };
    }
    var top = txs.slice(0, 5);
    return { kind: 'plus', op: 'g1230-answer', title: '💸 이번 달 가장 큰 지출 TOP ' + top.length, lines: top.map(function (x, i) { return (i + 1) + '. ' + (x.title || x.merchant || '지출') + ' ' + won(x.amount) + ' · ' + (x.date || '').slice(5); }).concat(['합계 ' + won(txs.reduce(function (s, x) { return s + Number(x.amount); }, 0)) + ' · ' + txs.length + '건']) };
  }
  function qUnpaidFixed(t) {
    if (!/(안\s*낸|못\s*낸|남은|아직|낼\s*(?:고정비|돈)|미납)/.test(t) || !/(고정비|고정\s*지출|납부|낼\s*거|청구|월세|보험료)/.test(t)) return null;
    var ym = todayIso().slice(0, 7);
    var plans = loadFplans();
    if (!plans.length) return { kind: 'plus', op: 'g1230-answer', title: '등록된 고정비 예정 항목이 없어요', lines: ['🔁 구독·고정비 탭에서 [＋ 추가]로 월세·보험·구독을 넣어 두면 매달 납부 여부를 챙겨 드려요.'], choices: [{ key: 'tab:subs', label: '🔁 고정비 열기' }] };
    var monthTxs = loadTx().filter(function (x) { return String(x.date || '').indexOf(ym) === 0 && (x.type || '지출') === '지출'; });
    var unpaid = [];
    plans.forEach(function (p) {
      var title = String(p.obj.title || '');
      var amt = Number(p.obj.amount) || 0;
      var hit = monthTxs.some(function (x) { return (amt > 0 && Math.abs(Number(x.amount) - amt) <= Math.max(100, amt * 0.02) && (normKey(x.title).indexOf(normKey(title).slice(0, 2)) >= 0 || /고정지출\s*1탭\s*납부/.test(String(x.note || '')))) || (normKey(title).length >= 2 && normKey(x.title).indexOf(normKey(title).slice(0, 2)) >= 0); });
      if (!hit) unpaid.push({ title: title, amount: amt, day: p.obj.day || '' });
    });
    if (!unpaid.length) return { kind: 'plus', op: 'g1230-answer', title: '✅ 이번 달 고정비는 모두 납부됐어요', lines: [plans.length + '개 항목 모두 기록을 찾았어요.'] };
    return { kind: 'plus', op: 'g1230-answer', title: '📌 아직 안 낸 고정비 ' + unpaid.length + '개', lines: unpaid.map(function (u) { return '· ' + u.title + ' ' + won(u.amount) + (u.day ? ' (' + String(u.day).slice(5).replace('-', '/') + ' 예정)' : ''); }).concat(['합계 ' + won(unpaid.reduce(function (s, u) { return s + u.amount; }, 0)) + ' — 🔁 고정비 탭에서 [1탭 납부]로 바로 체크할 수 있어요.']), choices: [{ key: 'tab:subs', label: '🔁 고정비 열기' }] };
  }
  function qDueSoon(t) {
    if (!/(곧|이번\s*달|다음\s*달|가까|얼마\s*안|만기|갱신|끝나|종료)/.test(t)) return null;
    if (!/(만기|갱신|종료|끝나|보험|계약|자동차검사|검사)/.test(t)) return null;
    var soon = [];
    loadIns().forEach(function (p) {
      var d = p.renewDate ? diffDays(p.renewDate) : (p.endDate ? diffDays(p.endDate) : null);
      if (d != null && d >= -30 && d <= 60) soon.push({ kind: '보험', name: ((p.company || '') + ' ' + (p.name || '')).trim(), date: p.renewDate || p.endDate, d: d, owner: p.owner || '' });
    });
    try {
      var car = gj('car_info_v1', {}) || {};
      if (car.inspDate) { var dd = diffDays(String(car.inspDate).length === 7 ? car.inspDate + '-01' : car.inspDate); if (dd != null && dd >= -30 && dd <= 60) soon.push({ kind: '자동차검사', name: '자동차 정기검사', date: car.inspDate, d: dd }); }
      if (car.insDate) { var di = diffDays(car.insDate); if (di != null && di >= -30 && di <= 60) soon.push({ kind: '자동차보험', name: '자동차보험 만기', date: car.insDate, d: di }); }
    } catch (e) {}
    try {
      var lease = gj('lease_info_v1', null) || gj('home_lease_v1', null);
      if (lease && (lease.endDate || lease.contractEnd)) { var dl = diffDays(lease.endDate || lease.contractEnd); if (dl != null && dl >= -30 && dl <= 120) soon.push({ kind: '집계약', name: '임대차 계약 만기', date: lease.endDate || lease.contractEnd, d: dl }); }
    } catch (e2) {}
    if (!soon.length) { return { kind: 'plus', op: 'g1230-answer', title: '📅 60일 안에 만기·갱신되는 항목이 없어요', lines: ['보험 갱신일·자동차검사·계약 만기를 등록해 두면 여기서 미리 알려 드려요.'] }; }
    soon.sort(function (a, b) { return a.d - b.d; });
    return { kind: 'plus', op: 'g1230-answer', title: '📅 곧 만기·갱신되는 것 ' + soon.length + '건', lines: soon.map(function (s) { return '· [' + s.kind + '] ' + s.name + ' — ' + s.date + ' (' + (s.d < 0 ? '지남 ' + Math.abs(s.d) + '일' : 'D-' + s.d) + ')'; }) };
  }

  /* ============================================================
   * 2) 탭·카드 순서 명령 + 사용법 + 1탭 확인
   * ============================================================ */
  var TAB_WORDS = [
    ['가계부', 'ledger'], ['냉장', 'fridge'], ['식재료', 'fridge'], ['냉동', 'fridge'], ['팬트리', 'pantry'], ['창고', 'pantry'],
    ['애완', 'gamja'], ['반려', 'gamja'], ['강아지', 'gamja'], ['고양이', 'gamja'], ['감자', 'gamja'],
    ['고정비', 'subs'], ['구독', 'subs'], ['경조사', 'events'], ['모임', 'events'], ['차량', 'car'], ['자동차', 'car'],
    ['우리집', 'home'], ['계약', 'home'], ['자산', 'asset'], ['주식', 'asset'], ['보험', 'ins'], ['연말정산', 'tax'], ['세무', 'tax'], ['약', 'med'], ['영양제', 'med']
  ];
  var TAB_LABEL = { ledger: '📒 가계부', fridge: '🧊 냉장·식재료', pantry: '📦 팬트리·창고', gamja: '🐱 애완동물', subs: '🔁 구독·고정비', events: '🎁 경조사·모임', car: '🚗 차량 관리', home: '🏠 우리집·계약', asset: '💼 자산·주식', ins: '🛡️ 보험', tax: '🧾 연말정산', med: '💊 약·영양제' };
  var DEFAULT_TAB_ORDER = ['ledger', 'fridge', 'pantry', 'gamja', 'subs', 'events', 'car', 'home', 'asset', 'ins', 'tax', 'med'];
  function currentTabOrder() {
    var raw = gj('hub_tab_order', null);
    var arr = [];
    if (Array.isArray(raw)) raw.forEach(function (k) { if (DEFAULT_TAB_ORDER.indexOf(k) >= 0 && arr.indexOf(k) < 0) arr.push(k); });
    DEFAULT_TAB_ORDER.forEach(function (k) { if (arr.indexOf(k) < 0) arr.push(k); });
    return arr;
  }
  function findTabInText(t) {
    for (var i = 0; i < TAB_WORDS.length; i++) if (t.indexOf(TAB_WORDS[i][0]) >= 0) return TAB_WORDS[i][1];
    return '';
  }
  function findTabsInText(t) {
    var out = [];
    TAB_WORDS.forEach(function (p) { if (t.indexOf(p[0]) >= 0 && out.indexOf(p[1]) < 0) out.push(p[1]); });
    return out;
  }
  var LEDGER_CARDS = [
    ['요약', 'hubLedgerHero'], ['목표', 'hubLedgerHero'], ['달력', 'ledgerCalendarCard'], ['카드 실적', 'cardTargetCard'],
    ['반복', 'repeatSuggestCard'], ['소비 추이', 'spendTrendCard'], ['페이', 'payWalletCard'], ['오늘 챙길', 'todayActionBar']
  ];
  function findCardInText(t) {
    for (var i = 0; i < LEDGER_CARDS.length; i++) if (t.indexOf(LEDGER_CARDS[i][0]) >= 0) return LEDGER_CARDS[i][1];
    return '';
  }
  function reloadAll() { try { if (window.WooriAppHooks && WooriAppHooks.reloadAll) WooriAppHooks.reloadAll(); } catch (e) {} }

  function orderCommand(t) {
    // 순서/위치 변경 의사 확인
    var wantsOrder = /(순서|위치|자리|순을|자리를)/.test(t) || /탭\s*\d+\s*번|^\s*\d+\s*번\s*탭/.test(t);
    var isChange = /(바꿔|바꾸|바꿀|옮겨|옮기|놔|놓아|해\s*줘|해줘|로\s*(?:해|만들)|으로\s*(?:해|만들)|올려|내려|맨\s*(?:앞|위|뒤|뒤로)|번으로|번에)/.test(t);
    var isHowtoPat = /(어떻게|사용법|바꾸는\s*(?:법|방법)|바꾸는법|(?:방법|법)\s*(?:알려|뭐)|알려\s*줘|어디서\s*(?:바꿔|바꾸|하는)|가능해\??$|뭐야\??$)/.test(t);
    var isHowto = isHowtoPat && /(순서|위치|자리|탭|카드)/.test(t);
    var isReset = /(원래대로|처음대로|기본\s*순서|초기화|되돌려\s*(?:줘|놓아)?$)/.test(t) && /(순서|탭|카드|배치|자리)/.test(t + ' 순서');
    var tabsIn = findTabsInText(t);
    var cardA = '', cardB = '';
    if (/카드/.test(t)) {
      // "목표랑 달력 순서 바꿔" — 카드 이름 2개 찾기
      var found = [];
      LEDGER_CARDS.forEach(function (c) { if (t.indexOf(c[0]) >= 0 && found.indexOf(c[1]) < 0) found.push(c[1]); });
      cardA = found[0] || ''; cardB = found[1] || '';
    }
    var plan = '';
    var mNum = /(?:(\S+?)\s*(?:탭|카드)?\s*)?(\d{1,2})\s*번(?:으로|에|째|자리)/.exec(t) || /(\d{1,2})\s*번(?:으로|에)\s*(?:탭|카드)?\s*(\S+)/.exec(t);
    if (!wantsOrder && !isReset && !mNum) return null;
    if (/(탭|카드)\s*순서|순서.*(바꾸|알려|사용법)|위치.*(바꾸|알려|사용법)|자리.*(바꾸|알려)|탭.*번|카드.*순서/.test(t) || wantsOrder) {
      if (isReset) {
        if (!isChange && !isHowto && !/(순서|탭|카드)/.test(t)) return null;
        plan = /카드/.test(t) ? 'card-reset:ledger' : 'tab-reset';
      } else if (cardA && cardB) {
        plan = 'card-swap:ledger:' + cardA + ':' + cardB;
      } else if (cardA && !cardB && mNum) {
        plan = 'card-move:ledger:' + cardA + ':' + (/^\d+$/.test(mNum[1] || '') ? mNum[1] : mNum[2]);
      } else if (tabsIn.length >= 2 && /(바꿔|바꾸|서로|자리)/.test(t)) {
        plan = 'tab-swap:' + tabsIn[0] + ':' + tabsIn[1];
      } else if (tabsIn.length >= 1 && mNum) {
        var num = /^\d+$/.test(mNum[1] || '') ? Number(mNum[1]) : Number(mNum[2]);
        if (num >= 1 && num <= 12) plan = 'tab-move:' + tabsIn[0] + ':' + (num - 1);
      } else if (tabsIn.length >= 1 && /(맨\s*앞|맨\s*위|제일\s*앞|제일\s*위|첫\s*번|맨\s*뒤|맨\s*끝|마지막)/.test(t)) {
        var pos = /(뒤|끝|마지막)/.test(t) ? 11 : 0;
        plan = 'tab-move:' + tabsIn[0] + ':' + pos;
      }
    }
    if (!plan) {
      if (isHowto && /(순서|위치|자리|탭|카드|순을)/.test(t)) {
        return { kind: 'plus', op: 'g1230-answer', icon: '🧑‍🏫', title: '🔀 순서 바꾸는 법', lines: [
          '① 상단 탭은 길게 눌러 끌어서 옮기거나, ⚙️ 메뉴 편집에서 위·아래로 바꿔요.',
          '② 가계부 카드는 [↕️ 순서] 버튼을 누르면 ▲ 위로 / ▼ 아래로 버튼이 생겨요.',
          '③ 저한테 “가계부랑 냉장고 위치 바꿔 줘”, “냉장고를 1번으로”, “목표랑 달력 순서 바꿔”라고 말해도 돼요.'
        ], choices: (function () { var p = ''; if (tabsIn.length >= 2) p = 'tab-swap:' + tabsIn[0] + ':' + tabsIn[1]; else if (cardA && cardB) p = 'card-swap:ledger:' + cardA + ':' + cardB; else if (tabsIn[0]) p = 'tab-move:' + tabsIn[0] + ':0'; if (!p) return [{ key: 'order-mode', label: '↕️ 순서 바꾸기 열기' }]; return [{ key: 'g1230:order:' + p, label: '🙋 제가 대신 바꿔 드릴까요?', primary: true }, { key: 'order-mode', label: '↕️ 직접 바꾸기' }]; })() };
      }
      return null;
    }
    if (isHowto && !isChange) {
      return { kind: 'plus', op: 'g1230-answer', icon: '🧑‍🏫', title: '🔀 이렇게 바꿀 수 있어요', lines: [describeOrderPlan(plan)], choices: [{ key: 'g1230:order:' + plan, label: '🙋 제가 대신 바꿔 드릴까요?', primary: true }, { key: 'dismiss', label: '아니요, 나중에 할게요' }] };
    }
    return { kind: 'plus', op: 'g1230-order', plan: plan, text: t };
  }
  function describeOrderPlan(plan) {
    var p = String(plan || '').split(':');
    if (p[0] === 'tab-swap') return '상단 탭 순서를 ' + (TAB_LABEL[p[1]] || p[1]) + ' ↔ ' + (TAB_LABEL[p[2]] || p[2]) + ' 자리를 서로 바꿔 드릴게요.';
    if (p[0] === 'tab-move') return (TAB_LABEL[p[1]] || p[1]) + ' 탭을 ' + (Number(p[2]) + 1) + '번 자리로 옮겨 드릴게요.';
    if (p[0] === 'tab-reset') return '상단 탭 순서를 기본 순서로 되돌려 드릴게요.';
    if (p[0] === 'card-reset') return '가계부 카드 순서를 기본 순서로 되돌려 드릴게요.';
    if (p[0] === 'card-swap') return '가계부 카드의 ' + p[2] + ' ↔ ' + p[3] + ' 자리를 서로 바꿔 드릴게요.';
    if (p[0] === 'card-move') return '가계부 카드 ' + p[2] + ' 을(를) ' + (Number(p[3]) + 1) + '번 자리로 옮겨 드릴게요.';
    return '순서를 바꿔 드릴게요.';
  }
  function snap() { try { return window.WooriGamjaBrain && WooriGamjaBrain.snapshotKeys ? WooriGamjaBrain.snapshotKeys() : null; } catch (e) { return null; } }
  function finish(before, label) { try { if (before && window.WooriGamjaBrain && WooriGamjaBrain.finishUndo) WooriGamjaBrain.finishUndo(before, label, { byGamja: true, kind: 'edit' }); } catch (e) {} }
  function execOrder(plan) {
    var p = String(plan || '').split(':');
    var before = snap();
    var msg = '';
    if (p[0] === 'tab-reset') { LS.removeItem('hub_tab_order'); msg = '상단 탭을 기본 순서로 되돌렸어요'; }
    else if (p[0] === 'tab-swap' || p[0] === 'tab-move') {
      var ord = currentTabOrder();
      if (p[0] === 'tab-swap') {
        var ia = ord.indexOf(p[1]), ib = ord.indexOf(p[2]);
        if (ia < 0 || ib < 0) return ans('탭을 찾지 못했어요', [p[1] + ' / ' + p[2]]);
        var tmp = ord[ia]; ord[ia] = ord[ib]; ord[ib] = tmp;
        msg = (TAB_LABEL[p[1]] || p[1]) + ' ↔ ' + (TAB_LABEL[p[2]] || p[2]) + ' 자리를 바꿨어요';
      } else {
        var i0 = ord.indexOf(p[1]); if (i0 < 0) return ans('탭을 찾지 못했어요', []);
        var to = Math.max(0, Math.min(11, Number(p[2]) || 0));
        ord.splice(i0, 1); ord.splice(to, 0, p[1]);
        msg = (TAB_LABEL[p[1]] || p[1]) + ' 탭을 ' + (to + 1) + '번 자리로 옮겼어요';
      }
      sj('hub_tab_order', ord);
    } else if (p[0] === 'card-reset') { LS.removeItem('hub_card_order_' + (p[1] || 'ledger')); msg = '가계부 카드를 기본 순서로 되돌렸어요'; }
    else if (p[0] === 'card-swap' || p[0] === 'card-move') {
      var hub = p[1] || 'ledger';
      var saved = gj('hub_card_order_' + hub, null);
      var cur = [];
      try {
        var rootEl = document.getElementById(hub === 'ledger' ? 'hubLedger' : ('hub' + hub));
        if (rootEl) Array.prototype.forEach.call(rootEl.children, function (el) { if (el.dataset && el.dataset.cardKey) cur.push(el.dataset.cardKey); });
      } catch (e0) {}
      if (!cur.length && Array.isArray(saved)) cur = saved.slice();
      if (!cur.length) cur = ['hubLedgerHero', 'ledgerCalendarCard', 'todayActionBar', 'cardTargetCard', 'repeatSuggestCard', 'spendTrendCard', 'payWalletCard'];
      if (p[0] === 'card-swap') {
        var ca = cur.indexOf(p[2]), cb = cur.indexOf(p[3]);
        if (ca < 0 || cb < 0) { cur = ['hubLedgerHero', 'ledgerCalendarCard'].concat(cur.filter(function (k) { return k !== 'hubLedgerHero' && k !== 'ledgerCalendarCard'; })); ca = cur.indexOf(p[2]); cb = cur.indexOf(p[3]); }
        if (ca < 0 || cb < 0) return ans('카드를 찾지 못했어요', [p[2] + ' / ' + p[3]]);
        var tt = cur[ca]; cur[ca] = cur[cb]; cur[cb] = tt;
        msg = '카드 ' + p[2] + ' ↔ ' + p[3] + ' 자리를 바꿨어요';
      } else {
        var cc = cur.indexOf(p[2]);
        if (cc < 0) cc = cur.indexOf(p[2]) >= 0 ? cur.indexOf(p[2]) : -1;
        if (cc < 0) return ans('카드를 찾지 못했어요', [p[2]]);
        var toC = Math.max(0, Math.min(cur.length - 1, Number(p[3]) || 0));
        cur.splice(cc, 1); cur.splice(toC, 0, p[2]);
        msg = '카드 ' + p[2] + ' 을(를) ' + (toC + 1) + '번 자리로 옮겼어요';
      }
      sj('hub_card_order_' + hub, cur);
    } else return ans('알아듣지 못했어요', []);
    finish(before, '순서 변경');
    try { if (window.WooriAppHooks && WooriAppHooks.applyHubNames) WooriAppHooks.applyHubNames(); } catch (e1) {}
    try { if (window.WooriAppHooks && WooriAppHooks.applyCardOrder) WooriAppHooks.applyCardOrder('ledger'); } catch (e2) {}
    reloadAll();
    var o = ans('🔀 ' + msg, ['마음에 안 들면 [↩️ 방금 전으로 되돌리기] 또는 “방금 거 취소해 줘”라고 말해 주세요.'], { undo: true });
    o.message = o.title; return o;
  }

  /* ============================================================
   * 3) 🎯 목적별 모으기 통장 (자산 탭)
   * ============================================================ */
  var PURPOSE_EMOJI = [[/여행|휴가|트립/, '✈️'], [/취미|운동|헬스|골프|낚시|캠핑|사진|악기|피아노/, '🎨'], [/쇼핑|큰\s*지출|가전|컴퓨터|노트북|휴대폰|자동차|차\b|결혼|집/, '🛍️'], [/비상|비상금|예비|저축/, '🛟'], [/공부|교육|학원|책/, '📚'], [/의료|병원|건강/, '🏥'], [/경조사|모임/, '🎁']];
  function purposeEmoji(name) { for (var i = 0; i < PURPOSE_EMOJI.length; i++) if (PURPOSE_EMOJI[i][0].test(name)) return PURPOSE_EMOJI[i][1]; return '🎯'; }
  function loadPurposeFunds() { return readPrefix('purpose_fund_').map(function (e) { return { key: e.key, obj: e.obj }; }).filter(function (x) { return x.obj && x.obj.name && !x.obj.deleted; }); }
  function findPurposeByName(t) {
    var funds = loadPurposeFunds();
    var nk = normKey(t);
    for (var i = 0; i < funds.length; i++) { var nn = normKey(funds[i].obj.name); if (nn && nk.indexOf(nn) >= 0) return funds[i]; }
    // 별칭: '여행'(✈️), '비상금'(🛟), '취미'(🎨)
    for (var j = 0; j < funds.length; j++) { var em = funds[j].obj.emoji || purposeEmoji(funds[j].obj.name); if (em && t.indexOf(em) >= 0) return funds[j]; }
    return null;
  }
  function parseMoney(t) {
    var m = /([0-9][0-9,]*)\s*(만|천|백)?\s*원?/.exec(t);
    var s = t.replace(/,/g, '');
    var mm = /(\d+(?:\.\d+)?)\s*(만|천)?\s*원?/.exec(s);
    var ko = window.WooriGamjaPlus && WooriGamjaPlus.parseKoNum ? WooriGamjaPlus.parseKoNum(s.replace(/[^영공일이삼사오육칠팔구십백천만억]/g, '')) : 0;
    if (ko > 0) return ko;
    if (!mm) return 0;
    var v = Number(mm[1]) || 0;
    if (mm[2] === '만') v *= 10000; else if (mm[2] === '천') v *= 1000;
    return Math.round(v);
  }
  function purposeIntent(t) {
    var hasPurposeWord = /(목적|모으기|모으는|통장|여행\s*자금|비상금|취미\s*자금)/.test(t);
    if (!hasPurposeWord) return null;
    // 목록
    if (/(목록|보여|뭐\s*있|어떤\s*통장|목적\s*통장|모으는\s*통장)/.test(t) && !/(만들|추가|넣|모았|적립|빼|포함|제외)/.test(t)) {
      var funds = loadPurposeFunds();
      if (!funds.length) return { kind: 'plus', op: 'g1230-answer', title: '🎯 목적별 모으기 통장이 없어요', lines: ['“여행 통장 만들어 줘”, “비상금 통장 50만원 목표로 추가해 줘”처럼 말해 보세요. 💼 자산 탭에서도 만들 수 있어요.'], choices: [{ key: 'tab:asset', label: '💼 자산 열기' }] };
      return { kind: 'plus', op: 'g1230-answer', title: '🎯 목적별 모으기 통장 ' + funds.length + '개', lines: funds.map(function (f) { var o = f.obj; return (o.emoji || '🎯') + ' ' + o.name + ' — ' + won(o.balance || 0) + (o.goal ? ' / 목표 ' + won(o.goal) : '') + ' · ' + (o.inTotal ? '총자산 포함' : '총자산 제외(쓸 돈)'); }), choices: [{ key: 'tab:asset', label: '💼 자산 열기' }] };
    }
    // 총자산 포함/제외 토글
    if (/(총\s*자산|순자산|자산\s*합계)/.test(t) && /(포함|제외|빼|넣)/.test(t)) {
      var fT = findPurposeByName(t);
      if (!fT) return null;
      var inc = /(포함|넣)/.test(t) && !/(제외|빼)/.test(t);
      var beforeT = snap();
      fT.obj.inTotal = inc; fT.obj.updatedAt = Date.now(); sj(fT.key, fT.obj);
      finish(beforeT, '목적 통장 총자산 반영');
      reloadAll();
      return { kind: 'plus', op: 'g1230-answer', title: '🎯 ‘' + fT.obj.name + '’ 을(를) ' + (inc ? '총자산에 포함' : '총자산에서 제외 (쓸 돈)') + '했어요', lines: [inc ? '이제 💼 자산 합계에 이 통장 잔액이 더해져요.' : '이제 💼 자산 합계에는 안 잡히고 ‘쓸 돈’ 통장으로만 보여요.'], undo: true };
    }
    // 금액 입출금
    var amt = parseMoney(t);
    if (amt > 0 && /(넣|모았|모으|적립|입금|저축|채웠|썼|사용|출금|뺐)/.test(t) && /(통장|모으기|여행|비상금|취미|목적)/.test(t)) {
      var f2 = findPurposeByName(t);
      if (!f2) return null;
      var before2 = snap();
      var isOut = /(썼|사용|출금|뺐|꺼내)/.test(t) && !/(넣|모았|적립|입금)/.test(t);
      f2.obj.balance = Math.max(0, (Number(f2.obj.balance) || 0) + (isOut ? -amt : amt));
      f2.obj.updatedAt = Date.now(); sj(f2.key, f2.obj);
      finish(before2, '목적 통장 입출금'); reloadAll();
      return { kind: 'plus', op: 'g1230-answer', title: (isOut ? '💸 ' : '💰 ') + (f2.obj.emoji || '🎯') + ' ‘' + f2.obj.name + '’ ' + (isOut ? '-' : '+') + won(amt), lines: ['현재 모인 금액 ' + won(f2.obj.balance) + (f2.obj.goal ? ' / 목표 ' + won(f2.obj.goal) + ' (' + Math.min(100, Math.round(f2.obj.balance / f2.obj.goal * 100)) + '%)' : '')], undo: true };
    }
    // 생성
    if (/(만들|추가|개설|시작|생성)/.test(t)) {
      var nmM = /([가-힣A-Za-z0-9\s]{1,16}?)\s*(?:목적\s*)?(?:모으기\s*|모으는\s*|저축\s*)?통장/.exec(t);
      var nm = nmM ? nmM[1].replace(/(새|새로운|나|제|내|목적|모으기|모으는|저축|여행준비)/g, ' ').replace(/\s+/g, ' ').trim() : '';
      if (!nm) { var nm2 = /(여행|취미|비상금|큰\s*지출|쇼핑|결혼|차|집|공부)\s*(?:자금|비용)?/.exec(t); nm = nm2 ? nm2[1].replace(/\s+/g, ' ') : ''; }
      if (!nm) return { kind: 'plus', op: 'g1230-answer', title: '🎯 어떤 목적으로 모을까요?', lines: ['예: “여행 통장 만들어 줘”, “비상금 통장 100만원 목표로 추가해 줘”'], choices: [{ key: 'g1230:purpose-add:여행', label: '✈️ 여행 통장' }, { key: 'g1230:purpose-add:비상금', label: '🛟 비상금 통장' }] };
      var id = 'purpose_fund_' + Date.now().toString(36);
      var obj = { id: id, name: nm, emoji: purposeEmoji(nm), goal: amt > 0 ? amt : 0, balance: 0, inTotal: false, note: '', createdAt: Date.now(), updatedAt: Date.now() };
      var before3 = snap(); sj(id, obj); finish(before3, '목적 통장 추가'); reloadAll();
      return { kind: 'plus', op: 'g1230-answer', title: obj.emoji + ' ‘' + nm + '’ 모으기 통장을 만들었어요', lines: ['💼 자산 탭 → 🎯 목적별 모으기 통장에 있어요.' + (obj.goal ? ' 목표 ' + won(obj.goal) : '') + ' · 기본은 총자산 제외(쓸 돈)로 두었어요 — “' + nm + ' 통장 총자산에 포함해”라고 말하면 바뀌어요.'], undo: true, choices: [{ key: 'tab:asset', label: '💼 자산에서 보기' }] };
    }
    return null;
  }

  /* ============================================================
   * 4) 🛡️ 보험 보장내역 조회 (사고·병원·진료과·수술 키워드)
   * ============================================================ */
  var INS_KW_RULES = [
    { re: /감자|강아지|고양이|반려|동물병원|예방접종|중성화/, label: '반려동물', pet: true, kws: ['반려', '펫', '동물', '개', '고양이', '예방', '사상충', '중성화', '수술', '병원'] },
    { re: /교통사고|자동차\s*사고|차\s*사고|운전\s*중|뺑소니/, label: '교통사고', kws: ['교통', '자동차', '운전자', '대인', '대물', '후유장해', '상해', '골절'] },
    { re: /입원|병원에?\s*(?:갔|다녀|왔|입원)|수술|응급실/, label: '병원·입원·수술', kws: ['입원', '수술', '질병', '상해', '실손', '진단', '응급', '처치', '치료'] },
    { re: /치과|충치|임플란트|교정|사랑니|잇몸/, label: '치과', kws: ['치아', '치과', '충치', '임플란트', '보존', '보철', '교정', '스케일링'] },
    { re: /안과|눈\s*(?:아파|병원|수술)|라식|라섹|백내장|시력/, label: '안과', kws: ['시력', '눈', '안과', '라식', '라섹', '백내장', '안구'] },
    { re: /피부과|피부\s*(?:병원|질환)|여드름|화상/, label: '피부과', kws: ['피부', '여드름', '화상', '흉터', '아토피'] },
    { re: /정형외과|골절|관절|허리|디스크|인대|어깨|무릎/, label: '정형외과', kws: ['골절', '관절', '척추', '디스크', '인대', '정형', '근골격'] },
    { re: /한의원|한방|추나|침\s*(?:맞|치료)/, label: '한의원', kws: ['한방', '한의', '추나', '침', '한약'] },
    { re: /암|중대한\s*질병|뇌졸중|심근경색/, label: '중대질병', kws: ['암', '중대한', '뇌출혈', '뇌졸중', '심근경색', '진단비'] },
  ];
  function insCoverageIntent(t) {
    // 💸 v1.0.212 — "진료비 3만원 나왔어"처럼 금액+결제동사가 있으면 보장내역 안내가 아니라 가계부 기록이다
    if (/\d[\d,]*\s*(?:만|천|백)?\s*원/.test(t) && /(나왔어|나왔어요|썼어|썼어요|냈어|냈어요|결제했어|결제|기록)/.test(t)) return null;
    var isAsk = /(보험|보장|실손|청구|보상|담보|들어놨어|들어둔\s*거|뭐\s*되|얼마\s*받)/.test(t);
    var isIncident = /(사고|다쳤|다치|입원|수술|아파|아팠|병원|진료|치과|안과|피부과|정형외과|한의원|응급|골절|화상|암|중대한|동물병원|중성화|예방접종|가\s*왔어|갔다\s*와)/.test(t);
    if (!isIncident && !(isAsk && /(보장|담보|뭐\s*있|뭐야|내용|정리|청구)/.test(t))) return null;
    var pols = loadIns();
    if (!pols.length) return null;   // 등록 보험이 없으면 다른 두뇌가 처리
    var rule = null;
    for (var i = 0; i < INS_KW_RULES.length; i++) if (INS_KW_RULES[i].re.test(t)) { rule = INS_KW_RULES[i]; break; }
    // 반려동물이면 owner 가 반려동물/감자 인 보험 우선
    function isPetPolicy(p) { return /(반려|감자|펫|동물)/.test(String(p.owner || '') + ' ' + String(p.name || '') + ' ' + String(p.category || '')); }
    var pool = pols;
    if (rule && rule.pet) { var pets = pols.filter(isPetPolicy); if (pets.length) pool = pets; }
    else if (rule) { var nonPet = pols.filter(function (p) { return !isPetPolicy(p); }); if (nonPet.length) pool = nonPet; }
    if (rule) {
      var hits = [];
      pool.forEach(function (p) {
        var covs = Array.isArray(p.coverages) ? p.coverages : [];
        var covText = covs.join(' ');
        var hay = covText + ' ' + String(p.summary || '') + ' ' + String(p.name || '') + ' ' + String(p.note || '') + ' ' + String(p.payInfo || '');
        var matched = covs.filter(function (c) { return rule.kws.some(function (k) { return String(c).indexOf(k) >= 0; }); });
        var hayHit = rule.kws.some(function (k) { return hay.indexOf(k) >= 0; });
        if (matched.length || hayHit) hits.push({ p: p, matched: matched });
      });
      if (!hits.length) {
        var anyCov = pool.slice(0, 5).map(function (p) { return '· ' + ((p.company || '') + ' ' + (p.name || '')).trim() + (p.summary ? ' — ' + p.summary : ''); });
        return { kind: 'plus', op: 'g1230-answer', icon: '🛡️', title: '🛡️ ‘' + rule.label + '’ 관련 보장 항목은 등록된 보험에서 못 찾았어요', lines: ['등록된 보험: ' + pool.length + '건'].concat(anyCov).concat(['세부 보장 항목(coverages)을 ✏️ 수정에서 추가해 두면 키워드로 더 정확히 찾아 드려요.', '참고용 안내예요 — 최종 보장 여부는 보험사 약관·상담으로 확인해 주세요.']) };
      }
      var lines = [];
      hits.forEach(function (h) {
        var p = h.p;
        lines.push('📄 ' + ((p.company || '') + ' ' + (p.name || '')).trim() + (p.owner ? ' (' + p.owner + ')' : ''));
        if (h.matched.length) lines.push('  → 관련 보장: ' + h.matched.slice(0, 4).join(' / '));
        if (p.summary) lines.push('  요약: ' + p.summary);
      });
      lines.push('🧾 청구 준비물: 진단서(또는 진료확인서) · 진료비 영수증 · 진료비 세부내역서 · 진료기록지');
      lines.push('※ 참고용 안내예요 — 실제 보장·지급 여부는 보험사 약관과 상담으로 확인해 주세요.');
      return { kind: 'plus', op: 'g1230-answer', icon: '🛡️', title: '🛡️ ‘' + rule.label + '’ 관련 보장 ' + hits.length + '건을 찾았어요', lines: lines, choices: [{ key: 'tab:ins', label: '🛡️ 보험 탭 열기' }] };
    }
    // 일반 보험 보장 조회
    var ll = pool.slice(0, 8).map(function (p) {
      var covs = Array.isArray(p.coverages) && p.coverages.length ? p.coverages.slice(0, 3).join(' / ') : (p.summary || '세부 보장 미입력');
      return '· ' + ((p.company || '') + ' ' + (p.name || '')).trim() + (p.owner ? ' (' + p.owner + ')' : '') + (p.premium ? ' · ' + (p.cycle === '연납' ? '연 ' : '월 ') + fmt(p.premium) + '원' : '') + '\n   → ' + covs;
    });
    return { kind: 'plus', op: 'g1230-answer', icon: '🛡️', title: '🛡️ 등록된 보험 ' + pool.length + '건의 보장내역이에요', lines: ll.concat(['“교통사고 났어”, “치과 갔다 왔어”, “수술했어”처럼 말씀하시면 관련 보장을 골라서 알려 드려요.', '※ 참고용 안내예요 — 최종 보장 여부는 보험사 약관·상담으로 확인해 주세요.']), choices: [{ key: 'tab:ins', label: '🛡️ 보험 탭 열기' }] };
  }

  /* ============================================================
   * 4.5) 🧮 배당 · 🔄 DRIP · ⏰ 적립식 자동매수 (2026-12-30 추가 합류 · 0원 로컬)
   * ============================================================ */
  function amtOf(text) {
    var s = String(text || '').replace(/,/g, ' ');
    var y = window.WooriGamjaPlus;
    try { if (y && y.parseWonLoose) { var v = y.parseWonLoose(s); if (v > 0) return Math.round(v); } } catch (e0) {}
    var m = /(\d+(?:\.\d+)?)\s*(억|만|천)?\s*원?/.exec(s);
    if (m) { var n = Number(m[1]); var u = m[2]; if (u === '억') n *= 100000000; else if (u === '만') n *= 10000; else if (u === '천') n *= 1000; if (n > 0) return Math.round(n); }
    try { if (y && y.parseKoNum) { var v2 = y.parseKoNum(String(text).replace(/원/g, '')); if (v2 > 0) return Math.round(v2); } } catch (e1) {}
    return 0;
  }
  var ASSET_STOP_KO = /^(매주|매달|매월|요일|자동매수|자동|적립식|규칙|등록|추가|해줘|해|줘|오늘|내일|배당|재투자|금액|만원|원|주식|종목|매수|샀어|샀어요|샀다|들어온|들어왔어|입금|수령|그리고|로|으로|걸로|가지고|다시|같은|이번|다음|매일)$/;
  function assetSymbolFromText(t) {
    var A = window.WooriAssetTools; if (!A) return '';
    // 1) 보유 종목(주식·연금·코인) 이름/티커가 문장에 있으면 그 종목
    var all = [];
    try {
      ['asset_stk_', 'asset_pen_stk_', 'asset_coin_'].forEach(function (pfx) { readPrefix(pfx).forEach(function (e) { if (e.obj) all.push({ symbol: e.obj.symbol || '', name: e.obj.name || '' }); }); });
    } catch (e0) {}
    var up = String(t || '').toUpperCase();
    for (var i = 0; i < all.length; i++) {
      var a = all[i]; var sym = String(a.symbol || '').toUpperCase();
      if (sym && sym.length >= 2 && up.indexOf(sym) >= 0) return a.symbol;
      if (a.name && t.indexOf(a.name) >= 0) return a.symbol || a.name;
    }
    // 2) 영문 티커 토큰
    var mt = /\b([A-Za-z][A-Za-z0-9.\-]{1,7})\b/.exec(String(t || '').replace(/drip|DRIP|on|off|AI|USD|KRW/gi, ' '));
    if (mt) return mt[1].toUpperCase();
    // 3) 6자리 종목코드
    var md = /\b(\d{6})\b/.exec(t); if (md) return md[1];
    // 4) 한글 종목명 토큰 (금액·주기 단어 제외)
    var words = String(t || '').split(/\s+/);
    for (var j = 0; j < words.length; j++) {
      var w = words[j].replace(/[^가-힣A-Za-z0-9]/g, '');
      if (w.length >= 2 && /[가-힣]/.test(w) && !ASSET_STOP_KO.test(w) && !/요일$/.test(w) && !/\d/.test(w)) return w;
    }
    return '';
  }
  function assetDivIntent(t) {
    var A = window.WooriAssetTools; if (!A) return null;
    // 🔄 DRIP 켜기/끄기
    if (/(drip|재투자|자동\s*재투자)/i.test(t) && /(켜|꺼|끄|해제|on|off|설정|중지|멈춰)/i.test(t) && !/(배당.*(들어|입금|수령|받았))/.test(t)) {
      var symD = assetSymbolFromText(t.replace(/(drip|재투자|자동\s*재투자|켜줘|켜|꺼줘|꺼|끄|해제|중지|멈춰|설정|해|줘|on|off|배당)/gi, ' '));
      if (!symD) return { kind: 'plus', op: 'g1230-answer', icon: '🔄', title: '🔄 어느 종목의 배당 재투자를 바꿀까요?', lines: ['예: “SCHD 배당 재투자 켜줘”, “삼성전자 DRIP 꺼줘”'], choices: [{ key: 'tab:asset', label: '💼 자산·주식 열기' }] };
      var onD = !/(꺼|끄|해제|off|중지|멈춰)/i.test(t);
      return { kind: 'plus', op: 'g1230-asset', act: 'drip', symbol: symD, on: onD, text: t };
    }
    // ⏰ 자동매수 목록/오늘 예정
    if (/(자동\s*매수|적립식)/.test(t) && /(목록|보여|뭐|어떤|규칙\s*(?:있|알려)|있어|알려|예정|오늘|도래)/.test(t) && !/(등록|추가|설정|해\s*줘|만들|해줘|시켜)/.test(t)) {
      return { kind: 'plus', op: 'g1230-asset', act: 'ab-list', text: t };
    }
    // ⏰ 자동매수 등록: "매주 화요일 SCHD 10만원 자동매수", "매달 15일 005930 20만원 자동매수 등록해줘"
    if (/(자동\s*매수|적립식|자동\s*으로\s*(?:사|매수))/.test(t) && /(매주|매달|매월|주마다|월마다|\d+\s*일|요일)/.test(t) && /(등록|추가|해\s*줘|해줘|설정|만들|시켜|해\s*$)/.test(t) && !/(목록|보여|뭐|어떤|있어|알려|취소|삭제|꺼|끄)/.test(t)) {
      var cyc = /(매주|주마다|weekly)/.test(t) ? 'weekly' : 'monthly';
      var day = NaN;
      if (cyc === 'weekly') { var mw = /(일|월|화|수|목|금|토)요일/.exec(t); day = mw ? ['일','월','화','수','목','금','토'].indexOf(mw[1]) : NaN; if (isNaN(day)) day = 1; }
      else { var md = /(\d{1,2})\s*일/.exec(t); day = md ? Math.min(28, Math.max(1, Number(md[1]))) : 1; }
      var amtT = /(\d[\d,.]*\s*(?:억|만|천)?\s*원|(?:[영공일이삼사오육칠팔구십백천만]{3,})\s*원)/.exec(t);
      var amount = amtT ? amtOf(amtT[1]) : 0; if (!amount) amount = amtOf(t);
      var symA = assetSymbolFromText(t.replace(/\d[\d,.]*\s*(?:억|만|천)?\s*원?/g, ' ').replace(/(일|월|화|수|목|금|토)요일|\d{1,2}\s*일|매주|매달|매월|자동\s*매수|적립식|자동으로|등록|추가|해\s*줘|해줘|설정|만들|시켜/g, ' '));
      if (symA && amount > 0) return { kind: 'plus', op: 'g1230-asset', act: 'ab-add', symbol: symA, cycle: cyc, day: day, amount: amount, text: t };
      return { kind: 'plus', op: 'g1230-answer', icon: '⏰', title: '⏰ 자동매수 규칙을 조금만 더 구체적으로 알려 주세요', lines: ['예: “매주 화요일 SCHD 10만원 자동매수”, “매달 15일 005930 20만원 자동매수 등록해줘”'], choices: [{ key: 'tab:asset', label: '💼 자산·주식에서 직접 추가' }] };
    }
    // 💰 배당 수령 (+ 재투자)
    if (/배당/.test(t) && /(들어|입금|수령|받았|지급|들어왔|들어온|나왔|꽂힌|찍혔)/.test(t) && !/(목록|보여|뭐가|어떤|수익률|계산|미리|예상\s*배당|배당\s*일정)/.test(t)) {
      var symDiv = assetSymbolFromText(t.split('배당')[0] || t) || assetSymbolFromText(t);
      var afterDiv = t.split('배당').slice(1).join('배당');
      var amtDiv = amtOf(afterDiv);
      if (!symDiv || !(amtDiv > 0)) return { kind: 'plus', op: 'g1230-answer', icon: '💰', title: '💰 배당 종목과 금액을 알려 주세요', lines: ['예: “SCHD 배당 15만원 들어왔어”, “SCHD 배당 15만원 들어온 걸로 리얼티인컴 2주 샀어”'], choices: [{ key: 'tab:asset', label: '💼 배당 기록 열기' }] };
      // 재투자 매수 대상·주수
      var mBuy = /(?:걸로|로|으로|가지고|재투자(?:해서|해)?)\s*([A-Za-z0-9.\-가-힣]{2,12})\s*(\d+(?:\.\d+)?)\s*주/.exec(t) || /([A-Za-z0-9.\-가-힣]{2,12})\s*(\d+(?:\.\d+)?)\s*주\s*(?:샀|매수|사|샀어|샀어요|샀다|구입|산|담았)/.exec(t);
      var buySym = '', buyShares = 0;
      if (mBuy) { buySym = mBuy[1]; buyShares = Number(mBuy[2]) || 0; }
      return { kind: 'plus', op: 'g1230-asset', act: 'div', symbol: symDiv, amount: amtDiv, buySym: buySym, buyShares: buyShares, text: t };
    }
    return null;
  }
  function execAssetIntent(intent) {
    var A = window.WooriAssetTools; if (!A) return ans('⚠️ 자산 도구를 불러오지 못했어요', []);
    var reload = function () { try { if (window.WooriAppHooks && WooriAppHooks.reloadAll) WooriAppHooks.reloadAll(); } catch (e) {} };
    if (intent.act === 'drip') {
      A.setDrip(intent.symbol, !!intent.on); reload();
      return ans((intent.on ? '🔄 ' : '⬜ ') + intent.symbol + ' 배당 자동 재투자(DRIP)를 ' + (intent.on ? '켰어요' : '껐어요'), [intent.on ? '배당이 들어오면 그 배당금으로 같은 종목을 다시 사요.' : '배당은 그냥 수령 기록만 해요.'], { choices: [{ key: 'tab:asset', label: '💼 자산·주식 열기' }] });
    }
    if (intent.act === 'ab-add') {
      var rules = A.loadAutoBuyRules();
      rules.push({ id: 'ab_' + Date.now().toString(36), symbol: intent.symbol, cycle: intent.cycle, day: intent.day, amount: intent.amount, startDate: A.assetIsoDate(), active: true, createdAt: Date.now() });
      A.saveAutoBuyRules(rules); reload();
      var when = intent.cycle === 'weekly' ? ('매주 ' + ['일','월','화','수','목','금','토'][intent.day] + '요일') : ('매달 ' + intent.day + '일');
      var nx = A.autoBuyNextDate(rules[rules.length - 1], A.assetIsoDate());
      return ans('⏰ 적립식 자동매수 규칙을 등록했어요', [when + ' · ' + intent.symbol + ' · ' + won(intent.amount), '다음 예정일 ' + nx + ' — 매수일이 되면 🔔 1탭 확인([체결 확인]/[미체결·건너뛰기])으로만 반영하고, 예수금이 부족하면 ⚠️ 미체결 예상으로 막아 드려요.'], { choices: [{ key: 'tab:asset', label: '💼 자산·주식 열기' }] });
    }
    if (intent.act === 'ab-list') {
      var rl = A.loadAutoBuyRules();
      if (!rl.length) return ans('⏰ 등록된 자동매수 규칙이 없어요', ['“매주 화요일 SCHD 10만원 자동매수”처럼 말하면 등록해 드려요.'], { choices: [{ key: 'tab:asset', label: '💼 자산·주식 열기' }] });
      var today = A.assetIsoDate(); var dep = A.assetDepositTotal(); var hasD = (A.assetDepositAccounts() || []).length > 0;
      var lines = rl.map(function (r) {
        var due = A.autoBuyIsDue(r, today);
        var w = r.cycle === 'weekly' ? ('매주 ' + ['일','월','화','수','목','금','토'][r.day] + '요일') : ('매달 ' + r.day + '일');
        var st = due ? (r.failStatus === 'insufficient' || !hasD || dep < r.amount ? '⚠️ 잔액 부족 미체결/예수금 부족 — ' : '🔔 오늘 자동매수 예정 — ') : ('다음 ' + A.autoBuyNextDate(r, r.lastDoneDate || today) + ' · ');
        return '· ' + r.symbol + ' ' + w + ' ' + won(r.amount) + ' → ' + st + '예수금 ' + (hasD ? won(dep) : '미등록');
      });
      return ans('⏰ 적립식 자동매수 규칙 ' + rl.length + '개', lines.concat(['매수일이 되면 자산·주식 탭의 [🔔 체결 확인] 1탭으로만 체결을 반영해요.']), { choices: [{ key: 'tab:asset', label: '💼 자산·주식 열기' }] });
    }
    if (intent.act === 'div') {
      var mkt = A.assetMktNow(); var fx = mkt.fx || 1350;
      var amountKrw = Math.round(intent.amount);
      var date = todayIso();
      var divId = 'asset_div_' + Date.now().toString(36);
      var cur = A.assetFindStock(intent.symbol);
      var isUsd = cur ? A.assetStockInfo(cur.s, mkt).isUsd : /^[A-Z][A-Z.\-]{0,6}$/.test(String(intent.symbol).toUpperCase()) && !/^\d{6}$/.test(intent.symbol);
      var noteParts = ['감자 말로 기록'];
      var resLines = [];
      if (intent.buySym && intent.buyShares > 0) {
        var rr = A.reinvestDividend({ symbol: intent.symbol, amountKrw: amountKrw, buySymbol: intent.buySym, shares: intent.buyShares, date: date });
        if (rr && rr.ok) { noteParts.push('🔄 재투자 → ' + rr.msg); resLines.push('🔄 ' + intent.amount + '원 배당으로 → ' + rr.msg); }
        else resLines.push('⚠️ 재투자 못 함: ' + (rr && rr.msg || ''));
      } else if (A.isDripOn(intent.symbol)) {
        var rr2 = A.reinvestDividend({ symbol: intent.symbol, amountKrw: amountKrw, buySymbol: intent.symbol, date: date });
        if (rr2 && rr2.ok) { noteParts.push('🔄 DRIP 자동 재투자 → ' + rr2.msg); resLines.push('🔄 DRIP 켜져 있어서 자동 재투자 → ' + rr2.msg); }
      }
      var divObj = { id: divId, symbol: String(intent.symbol).toUpperCase(), date: date, currency: 'KRW', amount: intent.amount, note: noteParts.join(' · '), reinvested: resLines.length > 0 };
      sj(divId, divObj);
      reload();
      return ans('💰 ' + intent.symbol + ' 배당 ' + won(intent.amount) + ' 기록했어요', resLines.concat(['📅 ' + date + ' · 💰 배당금 수령 기록에 추가됐어요 (연 예상 배당도 다시 계산됐어요).']), { choices: [{ key: 'tab:asset', label: '💼 자산·주식 열기' }] });
    }
    return ans('', []);
  }

  /* ============================================================
   * 5) 부정/예외 · 금액 정정 전처리
   * ============================================================ */
  function preCorrections(t) {
    var out = String(t || '');
    var notes = [];
    // "5만원 아니고 5만 5천원" → 뒤 금액으로 정정
    var mc = /([0-9][0-9,]*\s*(?:만|천)?\s*원?)\s*(?:아니고|아니라|말고|아니야)\s*([0-9][0-9,]*\s*(?:만|천)?\s*원?)/.exec(out);
    if (mc) { out = out.replace(mc[0], mc[2]); notes.push('amount-corrected'); }
    // 한글 금액 정정: "삼만원 아니고 삼만오천원"
    var mk = /([영공일이삼사오육칠팔구십백천만]{2,}원?)\s*(?:아니고|아니라|말고|아니야)\s*([영공일이삼사오육칠팔구십백천만]{2,}원?)/.exec(out);
    if (mk) { out = out.replace(mk[0], mk[2]); if (notes.indexOf('amount-corrected') < 0) notes.push('amount-corrected'); }
    return { text: out, notes: notes };
  }
  function isNegativePhrase(t) { return /(냉장고(?:엔|에는|에)?\s*(?:넣지\s*말|넣지\s*마|빼|말고)|팬트리(?:엔|에는|에)?\s*(?:넣지\s*말|빼|말고)|가계부만|지출만\s*(?:기록|적)|(?:냉장고|식재료).{0,6}(?:기록|추가)\s*하지\s*마)/.test(t); }

  /* ============================================================
   * 6) interpret / execute
   * ============================================================ */
  /* 🧴 화장품 · 스킨케어 — "선크림 오늘 뜯었어 12개월짜리" */
  var COSMETIC_RE = /(선크림|썬크림|선스틱|자외선차단|로션|세럼|크림|토너|스킨|에센스|앰플|화장품|립밤|립스틱|마스크팩|샴푸|컨디셔너|바디로션|핸드크림|쿠션|파운데이션|향수|미스트|클렌저|폼클렌징)/;
  function cosmeticIntent(t) {
    if (!COSMETIC_RE.test(t)) return null;
    if (!/(뜯었|뜯|개봉|열었|열었어|짜리|개월|사용기한|EXP|PAO|등록|추가|샀어)/i.test(t)) return null;
    var name = (COSMETIC_RE.exec(t) || ['화장품'])[0];
    var mm = /(\d{1,2})\s*(?:개월|M|m|달)/.exec(t); var pao = mm ? Number(mm[1]) : 0;
    if (!pao) pao = /24/.test(t) ? 24 : 12;
    var opened = /(오늘|뜯었|뜯|개봉|열었|열었어)/.test(t) ? todayIso() : '';
    var expM = /(20\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/.exec(t);
    var exp = expM ? (expM[1] + '-' + p2(Number(expM[2])) + '-' + p2(Number(expM[3]))) : '';
    return { kind: 'plus', op: 'g1230-cosmetic', name: name, paoMonths: pao, openedDate: opened, expiry: exp, text: t };
  }
  function execCosmetic(intent) {
    var W = window.WooriCosmetic; if (!W) return ans('⚠️ 화장품 관리 기능을 불러오지 못했어요', []);
    var id = 'cos_' + Date.now().toString(36);
    var o = { id: id, name: intent.name, cat: 'cosmetic', cosmetic: true, qty: 1, expiry: intent.expiry || '', paoMonths: intent.paoMonths || 0, openedDate: intent.openedDate || '', note: '감자 말로 기록' };
    localStorage.setItem('pantry_item_' + id, JSON.stringify(o));
    try { var e = W.effective(o); if (window.WooriAppHooks && WooriAppHooks.reloadAll) WooriAppHooks.reloadAll(); } catch (e0) {}
    var lines = [];
    if (o.openedDate) lines.push('🔓 개봉 ' + o.openedDate + ' · PAO ' + o.paoMonths + 'M → ' + W.addMonths(o.openedDate, o.paoMonths) + '까지 (미개봉 EXP가 더 빠르면 그 날짜가 우선이에요)');
    if (o.expiry) lines.push('📅 미개봉 EXP ' + o.expiry);
    lines.push('📦 팬트리 · 창고 탭의 🧴 화장품 · 스킨케어에 등록했어요.');
    return ans('🧴 ' + o.name + ' 화장품 등록했어요', lines, { choices: [{ key: 'tab:pantry', label: '📦 팬트리에서 보기' }] });
  }
  function interpret1230(t) {
    var x;
    if ((x = qExpiryShort(t))) return x;
    if ((x = qMostExpensive(t))) return x;
    if ((x = qUnpaidFixed(t))) return x;
    if ((x = qDueSoon(t))) return x;
    if ((x = insCoverageIntent(t))) return x;
    if ((x = orderCommand(t))) return x;
    if ((x = purposeIntent(t))) return x;
    if ((x = assetDivIntent(t))) return x;
    if ((x = cosmeticIntent(t))) return x;
    return null;
  }
  function exec1230(intent) {
    var op = intent.op;
    if (op === 'g1230-answer') return ans(intent.title, intent.lines, { choices: intent.choices, icon: intent.icon || '🐱', undo: !!intent.undo });
    if (op === 'g1230-order') return execOrder(intent.plan);
    if (op === 'g1230-asset') return execAssetIntent(intent);
    if (op === 'g1230-cosmetic') return execCosmetic(intent);
    return ans('', []);
  }
  function pick1230(key, res) {
    key = String(key || '');
    if (key.indexOf('g1230:order:') === 0) return execOrder(key.slice(11));
    if (key.indexOf('g1230:purpose-add:') === 0) {
      var nm = key.slice(18);
      var B = window.WooriGamjaBrain;
      var it = B.interpret('"' + nm + ' 통장 만들어 줘"', { _g1230: true });
      return B.execute(it);
    }
    if (key === 'g1230:open-asset') { try { window.WooriAppHooks && WooriAppHooks.switchHub('asset'); } catch (e) {} return null; }
    return null;
  }

  function install() {
    var B = window.WooriGamjaBrain;
    if (!B || B.__g1230Installed) return;
    var prevInterpret = B.interpret, prevExecute = B.execute;
    B.interpret = function (rawText, opts) {
      opts = opts || {};
      var text = String(rawText == null ? '' : rawText).replace(/\s+/g, ' ').trim();
      if (text && !opts._g1230) {
        try { if (window.WooriGamjaPlus && WooriGamjaPlus.preNormalize) text = WooriGamjaPlus.preNormalize(text); } catch (e0) {}
        var cor = preCorrections(text); text = cor.text;
        var pre = null;
        try { pre = interpret1230(text); } catch (e1) { pre = null; }
        if (pre) return pre;
        var o2 = {}; for (var kk in opts) o2[kk] = opts[kk]; o2._g1230 = true;
        var out = prevInterpret(text, o2);
        // 🚫 부정/예외 — "냉장고엔 넣지 말고 가계부만"
        if (out && Array.isArray(out.actions) && isNegativePhrase(text)) {
          var isFridgeNeg = /(냉장고|식재료).{0,8}(?:넣지\s*말|넣지\s*마|빼|말고|하지\s*마)/.test(text);
          var isPantryNeg = /팬트리.{0,8}(?:넣지\s*말|빼|말고|하지\s*마)/.test(text);
          var hasTx = out.actions.some(function (a) { return a && a.kind === 'tx'; });
          if (hasTx || !/(냉장고|팬트리)/.test(text)) {
            out.actions = out.actions.filter(function (a) { if (!a) return false; if (isFridgeNeg && (a.kind === 'fridge_item' || a.kind === 'fridge')) return false; if (isPantryNeg && (a.kind === 'pantry_item' || a.kind === 'pantry')) return false; return true; });
            if (out.summary) out.summary = String(out.summary) + ' · 말씀하신 대로 냉장고/팬트리엔 넣지 않았어요';
            out.negativeFiltered = true;
          }
        }
        if (cor.notes.length && out && out.actions) { out.corrected = true; }
        return out;
      }
      return prevInterpret(rawText, opts);
    };
    B.execute = function (intent, opts) {
      if (intent && intent.kind === 'plus' && String(intent.op || '').indexOf('g1230') === 0) return exec1230(intent);
      return prevExecute(intent, opts);
    };
    B.__g1230Installed = true;
  }
  try { install(); } catch (e) {}

  window.WooriGamja1230 = {
    version: '1.0.0',
    interpret: interpret1230,
    execute: exec1230,
    pick: pick1230,
    preCorrections: preCorrections,
    isNegativePhrase: isNegativePhrase,
    loadPurposeFunds: loadPurposeFunds,
    purposeEmoji: purposeEmoji,
    insCoverageIntent: insCoverageIntent,
    assetDivIntent: assetDivIntent,
    cosmeticIntent: cosmeticIntent,
    currentTabOrder: currentTabOrder,
    execOrder: execOrder,
    _reinstall: install
  };
})();
