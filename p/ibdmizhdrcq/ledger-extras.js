/* ============================================================
 * 포켓집사 — 🏷️ #태그 · 🔁 할부 분할 공통 도구 (WooriTxUtil)
 * ------------------------------------------------------------
 * · #태그 추출/정리: 메모·제목·한 줄 입력·OCR·AI 결과 어디서든 같은 규칙으로 읽는다.
 * · 할부 분할: 총액 N개월 → 이번 달부터 N개월 동안
 *     매달 Math.floor(total/N)원, 첫 달에 나머지 보정
 *     제목 뒤에 (1/N)…(N/N), instGroup 그룹 ID로 한꺼번에 삭제/관리.
 * · 외부 호출 0 · 의존성 0 (free-ocr.js · ai-assistant.js · notification-ledger.js · quick-record.js · index.html 에서 사용)
 * ============================================================ */
(function () {
  'use strict';

  function pad2(n) { var s = String(n); return s.length < 2 ? ('0' + s) : s; }

  function normTag(t) {
    return String(t == null ? '' : t).replace(/^#+/, '').replace(/[\s#]+/g, '').trim().slice(0, 20);
  }

  /** 글 안의 #태그를 뽑는다 — "#제주여행", "여행 #집들이" → ['제주여행','집들이'] (숫자만 있는 #1 등은 제외) */
  function extractTags(text) {
    var out = [];
    var s = String(text == null ? '' : text);
    if (!s) return out;
    var re = /(^|[^0-9A-Za-z가-힣_#])#([0-9A-Za-z가-힣_]{1,20})/g;
    var m;
    while ((m = re.exec(s)) !== null) {
      var tg = normTag(m[2]);
      if (!tg) continue;
      if (/^[0-9]+$/.test(tg)) continue;       // #1호선 같은 숫자-only 제외
      if (out.indexOf(tg) < 0) out.push(tg);
    }
    return out;
  }

  function normalizeTags(arr) {
    var out = [];
    if (typeof arr === 'string') return parseTagInput(arr);
    (arr || []).forEach(function (t) {
      var tg = normTag(t);
      if (tg && !/^[0-9]+$/.test(tg) && out.indexOf(tg) < 0) out.push(tg);
    });
    return out;
  }

  /** 입력된 태그 문자열("제주여행 #집들이, 여행")을 정리 */
  function parseTagInput(text) {
    var out = [];
    String(text == null ? '' : text).split(/[\s,]+/).forEach(function (w) {
      var tg = normTag(w);
      if (tg && !/^[0-9]+$/.test(tg) && out.indexOf(tg) < 0) out.push(tg);
    });
    return out;
  }

  function mergeTags() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) {
      normalizeTags(arguments[i]).forEach(function (t) { if (out.indexOf(t) < 0) out.push(t); });
    }
    return out;
  }

  /** tx 객체에서 태그 모으기 (저장된 tags + 메모/제목의 #태그) */
  function tagsOfTx(t) {
    if (!t) return [];
    return mergeTags(t.tags, extractTags(t.note || ''), extractTags(t.title || ''));
  }

  /** 오늘 날짜 기준 add 개월 뒤의 같은 날짜 (YYYY-MM-DD · 그 달에 없는 날짜는 말일로 보정) */
  function addMonthsIso(ymd, add) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return ymd;
    var y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
    var total = y * 12 + mo + (Number(add) || 0);
    var ny = Math.floor(total / 12), nmo = total % 12;
    var lastDay = new Date(ny, nmo + 1, 0).getDate();
    return ny + '-' + pad2(nmo + 1) + '-' + pad2(Math.min(d, lastDay));
  }

  /** 총액을 N개월로 나눈 분할 금액 — 1~120개월
   *  · 연 이자율 0%: 매달 floor(total/N), 첫 달에 나머지 보정 (기존과 동일)
   *  · 연 이자율 >0%: 원리금균등 상환 — 월 납부액 = P·r / (1 − (1+r)^−n), 회차별 이자·원금 분해(마지막 회차 잔액 정산) */
  function installmentPlan(total, months, annualRatePct) {
    var n = Math.max(1, Math.min(120, Math.round(Number(months) || 1)));
    var t = Math.max(0, Math.round(Number(total) || 0));
    var rate = Math.max(0, Math.min(100, Number(annualRatePct) || 0));
    var amounts = [], monthly, first, i;
    if (rate > 0 && n >= 2 && t > 0) {
      var r = rate / 100 / 12;
      var pmt = Math.round(t * r / (1 - Math.pow(1 + r, -n)));
      var bal = t, sum = 0;
      for (i = 0; i < n; i++) {
        var payAmt;
        if (i === n - 1) {
          payAmt = Math.max(0, Math.round(bal * (1 + r)));
          bal = 0;
        } else {
          var interest = bal * r;
          var principal = pmt - interest;
          if (principal <= 0) principal = 0;
          payAmt = Math.round(principal + interest);
          bal -= principal;
        }
        amounts.push(payAmt); sum += payAmt;
      }
      monthly = pmt;
      first = amounts[0];
      return { months: n, monthly: monthly, first: first, amounts: amounts, totalPaid: sum, rate: rate };
    }
    monthly = Math.floor(t / n);
    first = t - monthly * (n - 1);
    for (i = 0; i < n; i++) amounts.push(i === 0 ? first : monthly);
    return { months: n, monthly: monthly, first: first, amounts: amounts, totalPaid: t, rate: 0 };
  }

  function base36() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  /** 할부 분할 tx 목록 만들기 — base.id 는 1회차(이번 달)에 그대로 쓰고 나머지는 _i2.. */
  function buildInstallmentEntries(base, months) {
    var n = Math.max(2, Math.min(120, Math.round(Number(months) || 1)));
    var rate = Math.max(0, Number(base.instRate) || 0);
    var plan = installmentPlan(base.amount, n, rate);
    var groupId = base.instGroup || ('inst_' + base36());
    var origTitle = String(base.instTitle || base.title || '').replace(/\s*\(\d+\/\d+\)\s*$/, '').trim() || '지출';
    var out = [];
    for (var i = 0; i < n; i++) {
      var e = JSON.parse(JSON.stringify(base));
      e.id = i === 0 ? base.id : (base.id + '_i' + (i + 1));
      e.date = addMonthsIso(base.date, i);
      e.amount = plan.amounts[i];
      e.title = origTitle + ' (' + (i + 1) + '/' + n + ')';
      e.instTitle = origTitle;
      e.instGroup = groupId;
      e.instSeq = i + 1;
      e.instTotal = n;
      e.instMonthly = plan.monthly;
      e.instFirst = plan.first;
      e.instTotalAmount = plan.totalPaid;
      e.instFree = rate > 0 ? false : !!base.instFree;
      if (rate > 0) { e.instRate = rate; e.instPrincipal = Math.max(0, Math.round(Number(base.amount) || 0)); }
      out.push(e);
    }
    return out;
  }

  /** 그룹 ID 로 모인 할부 항목 모두 */
  function findGroup(groupId) {
    var out = [];
    if (!groupId) return out;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('tx_') !== 0) continue;
        try {
          var o = JSON.parse(localStorage.getItem(k));
          if (o && !o.deleted && o.instGroup === groupId) out.push(o);
        } catch (e) {}
      }
    } catch (e) {}
    out.sort(function (a, b) { return (a.instSeq || 0) - (b.instSeq || 0); });
    return out;
  }

  /** 그룹 ID 로 할부 항목 한꺼번에 삭제 */
  function deleteGroup(groupId, onEach) {
    var list = findGroup(groupId);
    list.forEach(function (tx) {
      try { localStorage.removeItem(tx.id); } catch (e) {}
      if (typeof onEach === 'function') { try { onEach(tx); } catch (e) {} }
    });
    return list.length;
  }

  /** tx 목록을 localStorage 에 저장 (같은 id 가 이미 있으면 덮어쓴다) */
  function saveEntries(entries) {
    (entries || []).forEach(function (e) {
      try { localStorage.setItem(e.id, JSON.stringify(e)); } catch (err) {}
    });
    return entries;
  }

  function baseTxId(date) {
    return 'tx_' + String(date || '').replace(/-/g, '') + '_' + base36();
  }

  /** 할부 개월수 표기 — "일시불" / "3개월" */
  function installmentLabel(t) {
    var n = Number(t && t.instTotal) || 0;
    if (n >= 2) return n + '개월' + (t.instFree ? ' 무이자' : (Number(t.instRate) > 0 ? ' · 연 ' + t.instRate + '%' : '')) + ' (' + (t.instSeq || 1) + '/' + n + ')';
    return '일시불';
  }

  /* ============================================================
   * 🔁 반복 패턴 자동 제안 · ↩️ 방금 저장한 내역 기억 (2026-12-26)
   * ------------------------------------------------------------
   * · "방금 거 지워 줘" · "아까 거 3만원 아니라 2만원이야" 같은 말·글 즉시 수정을 위해
   *   마지막으로 저장한 거래(tx) id 를 localStorage 에 기억한다.
   * · 같은 상호·금액대가 2~3회 이상 반복되면 "매달 고정비/재주문 알림으로 등록할까요?" 후보를 돌려준다.
   * ============================================================ */
  var LAST_TX_KEY = 'last_saved_tx_v1';
  function markLastSaved(obj) {
    try {
      if (!obj || !obj.id) return;
      localStorage.setItem(LAST_TX_KEY, JSON.stringify({ id: obj.id, ts: Date.now(), title: obj.title || '', amount: Number(obj.amount) || 0 }));
    } catch (e) {}
  }
  function lastSavedInfo() {
    try {
      var o = JSON.parse(localStorage.getItem(LAST_TX_KEY) || 'null');
      return (o && o.id) ? o : null;
    } catch (e) { return null; }
  }
  function clearLastSaved() { try { localStorage.removeItem(LAST_TX_KEY); } catch (e) {} }

  function repeatKeyOf(title) {
    return String(title == null ? '' : title).toLowerCase().replace(/[\s\d\.,·\-_/()\[\]{}#]+/g, '').slice(0, 24);
  }
  function readAllTxFromStorage() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('tx_') !== 0) continue;
        try {
          var o = JSON.parse(localStorage.getItem(k));
          if (o && !o.deleted && o.date && typeof o.amount === 'number' && (o.type || '지출') === '지출') out.push(o);
        } catch (e) {}
      }
    } catch (e2) {}
    return out;
  }
  /** 💳 결제수단·페이·지역화폐·카드·은행명은 장소(반복 소비)가 아니다 — 반복 후보에서 원천 제외 */
  function isPaymentLabel(title, tx) {
    var t = String(title == null ? '' : title).trim();
    if (!t) return true;
    try {
      var pd = window.WooriPayDict;
      if (pd && pd.byName && pd.byName(t)) return true;
      if (pd && pd.matchText && pd.matchText(t)) return true;
    } catch (e) {}
    try {
      var ct = window.WooriCardTargets;
      if (ct && ct.list) {
        var cards = ct.list();
        for (var i = 0; i < cards.length; i++) {
          var c = cards[i];
          var nm = String(c.name || '').replace(/카드$/, '');
          if (nm.length >= 2 && t.indexOf(nm) >= 0) return true;
          if (c.keyword && t.indexOf(c.keyword) >= 0) return true;
        }
      }
    } catch (e2) {}
    if (/(페이|pay|카드|은행|뱅킹|계좌|통장|충전|이체|송금|결제|자동이체|체크|현금|상품권)/i.test(t)) return true;
    if (tx) {
      var m = String(tx.method || tx.pay || '');
      if (m === '지역화폐' || m === '간편결제(페이)' || m === '계좌이체' || m === '이체') return true;
    }
    return false;
  }
  /** 동일 상호·금액대 반복 패턴 → 매달 고정비 / 재주문 알림 제안 후보 */
  function detectRepeatPatterns(txs) {
    var list = Array.isArray(txs) ? txs.filter(function (t) { return t && (t.type || '지출') === '지출' && !t.deleted && t.date && !t.fixed; }) : readAllTxFromStorage();
    var groups = {};
    list.forEach(function (t) {
      var key = repeatKeyOf(t.title || '');
      if (!key || key.length < 2) return;
      if (/이체|충전/.test(String(t.title || ''))) return;
      if (isPaymentLabel(t.title || '', t)) return;          // 💳 페이·지역화폐·카드·은행명은 반복 소비 후보에서 제외
      (groups[key] = groups[key] || { key: key, title: String(t.title || '').trim(), items: [] }).items.push(t);
    });
    var out = [];
    Object.keys(groups).forEach(function (key) {
      var g = groups[key];
      var months = {};
      g.items.forEach(function (t) { months[String(t.date || '').slice(0, 7)] = 1; });
      var monthN = Object.keys(months).length;
      var cnt = g.items.length;
      if (!(cnt >= 3 || (cnt >= 2 && monthN >= 2))) return;
      try {
        if (localStorage.getItem('repeat_dismissed_' + key) === '1') return;
        if (localStorage.getItem('repeat_registered_' + key)) return;
      } catch (e) {}
      // 이미 고정비 예정 항목에 같은 이름이 있으면 제안하지 않는다
      var already = false;
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && k.indexOf('fplan_') === 0) {
            var fp = JSON.parse(localStorage.getItem(k) || '{}');
            if (fp && repeatKeyOf(fp.title || '') === key) { already = true; break; }
          }
        }
      } catch (e2) {}
      if (already) return;
      g.items.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
      var last = g.items[g.items.length - 1];
      var sum = g.items.reduce(function (s, t) { return s + (Number(t.amount) || 0); }, 0);
      var avg = Math.round(sum / cnt);
      out.push({
        key: key, title: last.title || g.title, count: cnt, months: monthN,
        avgAmount: avg, lastAmount: Number(last.amount) || 0, lastDate: last.date,
        dayOfMonth: Number(String(last.date || '').slice(8, 10)) || 1,
        category: last.category || '기타', who: last.who || '', method: last.method || last.pay || '',
        lastId: last.id,
        history: g.items.slice(-6).map(function (t) { return { date: t.date || '', title: t.title || g.title, amount: Number(t.amount) || 0 }; })
      });
    });
    out.sort(function (a, b) { return b.count - a.count || b.avgAmount - a.avgAmount; });
    return out.slice(0, 4);
  }
  function dismissRepeat(key) { try { localStorage.setItem('repeat_dismissed_' + key, '1'); } catch (e) {} }
  function markRepeatRegistered(key, type) { try { localStorage.setItem('repeat_registered_' + key, type || 'fixed'); } catch (e) {} }

  window.WooriTxUtil = {
    version: '1.2.0',
    markLastSaved: markLastSaved,
    lastSavedInfo: lastSavedInfo,
    clearLastSaved: clearLastSaved,
    repeatKeyOf: repeatKeyOf,
    detectRepeatPatterns: detectRepeatPatterns,
    isPaymentLabel: isPaymentLabel,
    dismissRepeat: dismissRepeat,
    markRepeatRegistered: markRepeatRegistered,
    normTag: normTag,
    extractTags: extractTags,
    normalizeTags: normalizeTags,
    parseTagInput: parseTagInput,
    mergeTags: mergeTags,
    tagsOfTx: tagsOfTx,
    addMonthsIso: addMonthsIso,
    installmentPlan: installmentPlan,
    buildInstallmentEntries: buildInstallmentEntries,
    findGroup: findGroup,
    deleteGroup: deleteGroup,
    saveEntries: saveEntries,
    baseTxId: baseTxId,
    installmentLabel: installmentLabel
  };
})();
