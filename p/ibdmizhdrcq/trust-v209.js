/* ============================================================
 * 포켓집사 — 🔁 v2.0.9 trust-v202 실연결 다리 (trust-v209.js)
 * ------------------------------------------------------------
 *  · `www/trust-v202.js` 의 기존 함수를 실제 알림·가계부 흐름에 연결한다(중복 제작 금지):
 *      anomalyCheck · pairCancel · isNonSpend · shouldCountAsExpense · isWithin10MinDup ·
 *      dedupeTransactions · takeSnapshot · restoreSnapshot · crossCheckLedger ·
 *      mergeReceiptIntoAlert(ai-assistant 에서 호출) · lookupCorrection · uncertainField
 *  · 내 계좌 간 이체(동일 금액 ±5분 출금+입금) 자동 짝맞춤 · 본인 이름 이체 후보 카드 ·
 *    같은 은행 다중 계좌 구별(마스킹 조각 + 잔액 수학 연속성 검산) · 결제 취소 짝맞춤.
 *  · 저장소는 기기 안(localStorage)에만 둔다 — 외부 전송 0건.
 * ============================================================ */
(function (root) {
  'use strict';

  function T() { return root.WooriTrustV202 || null; }
  function ls() { try { return root.localStorage; } catch (e) { return null; } }
  function readJSON(k, def) {
    try { var raw = ls().getItem(k); var v = raw == null ? null : JSON.parse(raw); return v == null ? def : v; } catch (e) { return def; }
  }
  function writeJSON(k, v) { try { ls().setItem(k, JSON.stringify(v)); } catch (e) {} }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function won(n) { return Math.round(Number(n) || 0).toLocaleString('ko-KR'); }
  function toast(msg) { try { var h = root.WooriAppHooks; if (h && typeof h.toast === 'function') { h.toast(msg); return; } } catch (e) {} try { if (typeof root.__pocketToast === 'function') root.__pocketToast(msg); } catch (e2) {} }
  function reloadAll() {
    try { if (root.WooriAppHooks && typeof root.WooriAppHooks.reloadAll === 'function') { root.WooriAppHooks.reloadAll(); return; } } catch (e) {}
    try { if (root.WooriAIApp && typeof root.WooriAIApp.reloadAll === 'function') root.WooriAIApp.reloadAll(); } catch (e2) {}
  }
  function people() {
    try { var p = JSON.parse(ls().getItem('people_names') || '[]'); if (Array.isArray(p) && p.length) return p.map(String); } catch (e) {}
    try { return (root.WooriAppHooks && root.WooriAppHooks.people) || ['원준']; } catch (e2) { return ['원준']; }
  }

  /* ============================================================
   * 1) 🏦 통장 잔액 관찰 노트 — 같은 은행 다중 계좌 구별(마스킹 조각 + 잔액 연속성 검산)
   * ============================================================ */
  var K_ACC = 'pjs_bank_accounts_v1';
  var K_XPEND = 'pjs_internal_xfer_pending_v1';
  var K_XLOG = 'pjs_internal_xfers_v1';
  var PAIR_WINDOW_MS = 5 * 60 * 1000;
  var PENDING_TTL_MS = 24 * 3600 * 1000;

  function readAccounts() { var o = readJSON(K_ACC, {}); return (o && typeof o === 'object') ? o : {}; }
  function writeAccounts(o) { writeJSON(K_ACC, o); }
  function normMask(s) { return String(s || '').replace(/\s+/g, ''); }
  /** 마스킹 번호 조각 비교 — 별표(*) 앞 숫자 부분이 서로 같거나 포함관계면 같은 계좌 후보 */
  function sameMask(a, b) {
    a = normMask(a); b = normMask(b);
    if (!a || !b) return false;
    if (a === b) return true;
    var ax = a.split('*')[0], bx = b.split('*')[0];
    if (ax && bx && (ax === bx || ax.indexOf(bx) === 0 || bx.indexOf(ax) === 0)) return true;
    return false;
  }
  function continuityOk(acc, direction, amount, balanceAfter) {
    if (!acc || acc.balance == null || balanceAfter == null) return false;
    var prev = Number(acc.balance), cur = Number(balanceAfter), amt = Math.round(Number(amount) || 0);
    if (!isFinite(prev) || !isFinite(cur) || !(amt > 0)) return false;
    return direction === '지출' ? (prev - amt === cur) : (prev + amt === cur);
  }
  function acctLabelOf(parsed) {
    var bank = String((parsed && parsed.bankName) || '').trim();
    var acct = String((parsed && (parsed.bankAccount || parsed.accountMasked)) || '').trim();
    if (!acct && parsed && parsed.bankHolder) acct = parsed.bankHolder;
    return ((bank ? bank + ' ' : '') + (acct || '계좌')).trim();
  }
  function acctBaseKey(bank, masked, name) {
    return String(bank || '') + '|' + (normMask(masked) || String(name || '') || 'account');
  }
  /** 알림 1건의 통장 잔액을 관찰 노트에 반영. 연속성(직전 ± 금액 = 현재)이 1원까지 맞는 계좌를 최우선으로 찾는다. */
  function observeBank(parsed, direction) {
    var p = parsed || {};
    var bank = String(p.bankName || '').trim();
    var masked = normMask(p.accountMasked || p.bankAccount || '');
    var acctName = String(p.bankAccount || p.accountMasked || '').trim();
    var bal = (p.bankBalance != null && isFinite(Number(p.bankBalance))) ? Number(p.bankBalance) : null;
    if (!bank && !masked && !acctName) return null;
    var amt = Math.abs(Math.round(Number(p.amount) || 0));
    var book = readAccounts();
    var keys = Object.keys(book);
    var sameBank = keys.filter(function (k) { var a = book[k]; return a && (a.bankName || '') === bank && !a.deleted; });
    var pick = null, continuity = null, distinct = null;

    // ① 잔액 수학 연속성 검산 — 직전 잔액에서 이 금액을 더하거나 빼서 딱 맞는 계좌
    for (var i = 0; i < sameBank.length; i++) {
      var a = book[sameBank[i]];
      if (continuityOk(a, direction, amt, bal)) { pick = sameBank[i]; continuity = true; break; }
    }
    // ② 마스킹 조각이 같거나 포함관계인 계좌
    if (!pick) {
      for (var j = 0; j < sameBank.length; j++) {
        var b = book[sameBank[j]];
        if (masked && b.masked && sameMask(b.masked, masked)) { pick = sameBank[j]; continuity = bal != null && b.balance != null ? continuityOk(b, direction, amt, bal) : null; break; }
        if (!masked && acctName && (b.accountName || '') === acctName) { pick = sameBank[j]; continuity = bal != null && b.balance != null ? continuityOk(b, direction, amt, bal) : null; break; }
      }
    }
    // ③ 같은 은행에 마스킹이 다른 다른 계좌가 이미 있으면 '다른 통장'으로 새로 기록
    if (!pick) {
      var conflict = sameBank.some(function (k) { var b = book[k]; return masked && b.masked && !sameMask(b.masked, masked); });
      distinct = conflict ? true : null;
      var baseKey = acctBaseKey(bank, masked, acctName);
      var nk = baseKey, n = 2;
      while (book[nk] && !book[nk].deleted && !(masked && sameMask(book[nk].masked, masked))) { nk = baseKey + '#' + (n++); }
      pick = nk;
    }
    var acc = book[pick] || { id: pick, bankName: bank, masked: masked, accountName: acctName, label: acctLabelOf(p), createdAt: Date.now(), history: [] };
    if (masked) acc.masked = masked;
    if (acctName) acc.accountName = acctName;
    if (!acc.label) acc.label = acctLabelOf(p);
    if (bal != null) acc.balance = bal;
    acc.updatedAt = Date.now();
    acc.lastDirection = direction;
    if (continuity === true) acc.continuityVerified = (Number(acc.continuityVerified) || 0) + 1;   // 잔액 연속성 1원 일치 누적
    if (continuity === false) acc.continuityMiss = (Number(acc.continuityMiss) || 0) + 1;
    if (direction === '지출' && acc.balance != null) acc.lastOutBalance = acc.balance;   // 출금 후 잔액 (다음 입금과의 연속성 검산용)
    if (direction === '수입' && acc.balance != null) acc.lastInBalance = acc.balance;
    acc.lastAmount = amt;
    book[pick] = acc;
    writeAccounts(book);
    return { key: pick, account: acc, continuity: continuity, distinctFromMasked: distinct, label: acc.label, balance: acc.balance };
  }
  /** 다음 알림이 같은 통장인지 — 직전 잔액에서 이 금액을 출금했을 때 현재 잔액이 되는지 1원 단위 검산 */
  function verifyContinuity(bankName, masked, direction, amount, balanceAfter) {
    var book = readAccounts();
    var keys = Object.keys(book);
    for (var i = 0; i < keys.length; i++) {
      var a = book[keys[i]];
      if (!a || a.deleted) continue;
      if (bankName && a.bankName && a.bankName !== bankName) continue;
      if (masked && a.masked && !sameMask(a.masked, masked)) continue;
      if (continuityOk(a, direction, amount, balanceAfter)) return { ok: true, key: keys[i], account: a };
    }
    return { ok: false };
  }

  /* ============================================================
   * 2) 내 계좌 간 이체 — 동일 금액 ±5분 출금+입금 짝맞춤 / 본인 이름 이체 후보
   * ============================================================ */
  function occurredAtOf(text, postedAt, dateStr) {
    var s = String(text || '');
    var dateMs = 0;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) {
      var dp = String(dateStr).split('-').map(Number);
      dateMs = new Date(dp[0], dp[1] - 1, dp[2], 12, 0, 0).getTime();
    }
    // 알림이 실제로 뜬 시각(postedAt)이 가장 정확 — 본문에 날짜·시간이 없으면 그대로 postedAt 을 쓴다
    var nowMs = Number(postedAt) || dateMs || Date.now();
    var y = new Date(nowMs).getFullYear();
    var m = /(?:^|\s)(\d{1,2})[\/.](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
    if (m) {
      var dt = new Date(y, Number(m[1]) - 1, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5] || 0));
      if (dt.getTime() - nowMs > 180 * 86400000) dt.setFullYear(y - 1);
      else if (nowMs - dt.getTime() > 180 * 86400000) dt.setFullYear(y + 1);
      return dt.getTime();
    }
    var tm = /(?:^|\s)(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s|$)/.exec(s);
    if (tm) {
      var d = new Date(nowMs);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(tm[1]), Number(tm[2]), Number(tm[3] || 0)).getTime();
    }
    return nowMs;
  }
  function isoOf(ms) { var d = new Date(Number(ms) || Date.now()); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function ymdOf(ms) { var d = new Date(Number(ms) || Date.now()); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function ownNames() {
    var names = people().slice();
    try { var nm = JSON.parse(ls().getItem('user_profile_v1') || 'null'); if (nm && nm.name) names.push(String(nm.name)); } catch (e) {}
    try { if (root.APP_CONFIG && root.APP_CONFIG.USER_NAME) names.push(String(root.APP_CONFIG.USER_NAME)); } catch (e2) {}
    return names.filter(function (x) { return x && String(x).length >= 2; });
  }
  function hasOwnName(text) {
    var s = String(text || '').replace(/\s+/g, '');
    var names = ownNames();
    for (var i = 0; i < names.length; i++) if (s.indexOf(names[i]) >= 0) return names[i];
    return '';
  }
  function isBankNotifParsed(p) {
    return !!(p && (p.notifKind === 'woori' || p.notifKind === 'bank') && Number(p.amount) > 0 && (p.direction === '지출' || p.direction === '수입') && !p.payTopup && !p.cancel && !p.isCancel);
  }
  function listTx() {
    var out = [];
    try {
      for (var i = 0; i < ls().length; i++) {
        var k = ls().key(i);
        if (!k || k.indexOf('tx_') !== 0) continue;
        try { var t = JSON.parse(ls().getItem(k)); if (t && !t.deleted) { t._key = k; out.push(t); } } catch (e) {}
      }
    } catch (e2) {}
    return out;
  }
  function txOccMs(t) {
    if (!t) return 0;
    var m = (t.meta && typeof t.meta === 'object') ? t.meta : {};
    var v = Number(m.occurredAtMs || t.occurredAtMs) || 0;
    if (v) return v;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(t.date || ''))) { var p = String(t.date).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12, 0, 0).getTime(); }
    return 0;
  }
  function isBankyTx(t) {
    if (!t) return false;
    var m = (t.meta && typeof t.meta === 'object') ? t.meta : {};
    if (m.notifKind === 'woori' || m.notifKind === 'bank') return true;
    return t.method === '계좌이체' && /알림 자동 기입|계좌(출금|입금)/.test(String(t.note || ''));
  }
  function readPending() {
    var a = readJSON(K_XPEND, []);
    if (!Array.isArray(a)) return [];
    var now = Date.now();
    return a.filter(function (x) { return x && x.id && (now - (Number(x.createdAt) || now)) < PENDING_TTL_MS; });
  }
  function writePending(a) { writeJSON(K_XPEND, (a || []).slice(-30)); renderPendingBox(); }
  function pendingAsSeen(p) {
    var pp = p._parsed || p;
    return { rawKey: pp.rawKey || p.rawKey || '', dedupeKey: pp.dedupeKey || p.dedupeKey || '', amount: p.amount || pp.amount, merchant: p.merchant || pp.merchant || p.title || '', title: p.title || pp.title || '', date: p.date || pp.date || '', direction: p.direction || pp.direction || '' };
  }

  function findTxPair(parsed, occurredMs, direction) {
    var want = direction === '지출' ? '수입' : '지출';
    var amt = Math.round(Number(parsed.amount) || 0);
    if (!(amt > 0) || !occurredMs) return null;
    var txs = listTx();
    for (var i = 0; i < txs.length; i++) {
      var t = txs[i];
      var m = (t.meta && typeof t.meta === 'object') ? t.meta : {};
      if (m.internalTransfer) continue;
      if (t.type !== want) continue;
      if (Math.round(Number(t.amount) || 0) !== amt) continue;
      if (!isBankyTx(t)) continue;
      var tm = Number(m.occurredAtMs) || 0;
      if (!tm) continue;                       // 시각을 모르는 옛 기록은 5분 짝맞춤 대상에서 제외(추측 금지)
      if (Math.abs(tm - occurredMs) > PAIR_WINDOW_MS) continue;
      return t;
    }
    return null;
  }
  function findPendingPair(parsed, occurredMs, direction) {
    var want = direction === '지출' ? '수입' : '지출';
    var amt = Math.round(Number(parsed.amount) || 0);
    var arr = readPending();
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      if (!p || p.direction !== want) continue;
      if (Math.round(Number(p.amount) || 0) !== amt) continue;
      if (Math.abs((Number(p.occurredAtMs) || 0) - occurredMs) > PAIR_WINDOW_MS) continue;
      return p;
    }
    return null;
  }

  function sideOf(parsedLike) {
    var p = parsedLike || {};
    var pi = p._parsed || p;
    var m = (pi.meta && typeof pi.meta === 'object') ? pi.meta : ((p.meta && typeof p.meta === 'object') ? p.meta : {});
    var bank = String(pi.bankName || p.bankName || m.bankName || '').trim();
    var acct = String(pi.bankAccount || pi.accountMasked || p.bankAccount || p.accountMasked || m.bankAccount || '').trim();
    var holder = String(pi.bankHolder || p.bankHolder || m.bankHolder || '').trim();
    var bal = (pi.bankBalance != null) ? pi.bankBalance : ((p.bankBalance != null) ? p.bankBalance : (m.bankBalance != null ? m.bankBalance : null));
    return { bank: bank, account: acct, holder: holder, balance: bal, label: acctLabelOf({ bankName: bank, bankAccount: acct, bankHolder: holder }) };
  }

  function showBubble(res) {
    try {
      var f = root.WooriGamjaFab;
      if (f && typeof f.showNotice === 'function') { f.showNotice(res); return true; }
      if (f && typeof f.showResult === 'function') { f.showResult(res); return true; }
    } catch (e) {}
    try { if (res && res.title) toast(String(res.title) + (res.lines && res.lines[0] ? ' · ' + res.lines[0] : '')); } catch (e2) {}
    return false;
  }

  function recordXferLog(entry) {
    var arr = readJSON(K_XLOG, []); if (!Array.isArray(arr)) arr = [];
    arr.push(Object.assign({ at: Date.now() }, entry || {}));
    writeJSON(K_XLOG, arr.slice(-100));
  }

  function buildInternalTransferTx(outSide, inSide, amount, occurredMs, noteExtra) {
    var tr = T();
    var ymd = ymdOf(occurredMs);
    var id = 'tx_' + ymd.replace(/-/g, '') + '_x' + Date.now().toString(36) + Math.floor(Math.random() * 90 + 10).toString(36);
    var fromLabel = outSide ? outSide.label : '출금 통장';
    var toLabel = inSide ? inSide.label : '입금 통장';
    var tx = {
      id: id, type: '이체', fixed: false, date: ymd, category: '이체', method: '계좌이체',
      title: '내 계좌 간 이체', amount: Math.round(Number(amount) || 0), who: people()[0] || '원준',
      note: '🔁 내 계좌 간 이체 · ' + fromLabel + ' → ' + toLabel + (noteExtra ? ' · ' + noteExtra : ''),
      transferMeta: { direction: '내 계좌 간 이체', fromLabel: fromLabel, toLabel: toLabel, amount: Math.round(Number(amount) || 0), balanceApplied: false, applied: [], appliedAt: '' }
    };
    if (tr && typeof tr.buildMeta === 'function') {
      tx = tr.buildMeta(tx, { source: 'alert', occurredAt: isoOf(occurredMs), merchantNorm: '내계좌간이체', verified: true });
    }
    tx.meta = Object.assign({}, tx.meta || {}, {
      ledgerKind: 'transfer', internalTransfer: true, occurredAtMs: Number(occurredMs) || Date.now(),
      pairId: 'xf_' + Date.now().toString(36),
      fromBank: outSide ? outSide.bank : '', fromAccount: outSide ? outSide.account : '', fromBalance: outSide ? outSide.balance : null, fromHolder: outSide ? outSide.holder : '',
      toBank: inSide ? inSide.bank : '', toAccount: inSide ? inSide.account : '', toBalance: inSide ? inSide.balance : null, toHolder: inSide ? inSide.holder : '',
      transferRule: 'same_amount_5min'
    });
    try { ls().setItem(id, JSON.stringify(tx)); } catch (e) {}
    return tx;
  }

  /** 새 알림 1건이 반대쪽 기존 기록/대기 후보와 ±5분·동일 금액이면 내 계좌 간 이체로 확정 */
  function finalizePair(newParsed, matched, wasPending, hooks) {
    var tr = T();
    var dir = newParsed.direction;
    var amt = Math.round(Number(newParsed.amount) || 0);
    var occ = Number(newParsed.__occurredAtMs) || Date.now();
    var newSide = sideOf(newParsed);
    var otherSideRaw = wasPending ? matched._parsed : matched;
    var otherSide = sideOf(otherSideRaw);
    var otherOcc = wasPending ? (Number(matched.occurredAtMs) || occ) : (txOccMs(matched) || occ);
    // 같은 순간이 아니어도 ±5분 안 — 기록 날짜는 먼저 일어난 쪽 기준
    occ = Math.min(occ, otherOcc) || occ;
    var outSide = dir === '지출' ? newSide : otherSide;
    var inSide = dir === '수입' ? newSide : otherSide;
    if (outSide.balance == null && inSide.balance == null) { /* 잔액 없이도 짝은 확정 */ }

    // 통장 잔액 관찰 — 양쪽 통장 모두 갱신(수입 0 · 지출 0)
    var obOut = null, obIn = null;
    try {
      if (dir === '지출') { obOut = observeBank(newParsed, '지출'); if (wasPending) obIn = observeBank(matched._parsed, '수입'); else if (matched) obIn = observeBank({ bankName: otherSide.bank, bankAccount: otherSide.account, bankBalance: otherSide.balance, amount: amt }, '수입'); }
      else { obIn = observeBank(newParsed, '수입'); if (wasPending) obOut = observeBank(matched._parsed, '지출'); else if (matched) obOut = observeBank({ bankName: otherSide.bank, bankAccount: otherSide.account, bankBalance: otherSide.balance, amount: amt }, '지출'); }
    } catch (eObs) {}

    var tx = null;
    if (wasPending) {
      // 양쪽 모두 대기 후보였음 → 1건의 '내 계좌 간 이체' 기록 생성
      tx = buildInternalTransferTx(outSide, inSide, amt, occ, '알림 짝맞춤(±5분·동일 금액)');
      try { ls().setItem(tx.id, JSON.stringify(tx)); } catch (e0) {}
      var arrP = readPending().filter(function (x) { return x.id !== matched.id; });
      writePending(arrP);
      try { if (hooks && hooks.markSeen) hooks.markSeen(pendingAsSeen(matched)); } catch (eMs1) {}
      try { if (hooks && hooks.markSeen) hooks.markSeen(newParsed); } catch (eMs2) {}
    } else if (matched) {
      // 먼저 자동 기입된 반대쪽 기록(지출 또는 수입)을 1건의 '내 계좌 간 이체'로 전환한다
      var mm = (matched.meta && typeof matched.meta === 'object') ? matched.meta : {};
      var pairId = 'xf_' + Date.now().toString(36);
      matched.type = '이체'; matched.category = '이체'; matched.method = '계좌이체'; matched.fixed = false;
      matched.title = '내 계좌 간 이체';
      matched.note = (String(matched.note || '').replace(/\s*·\s*🔁 내 계좌 간 이체.*$/, '')) + ' · 🔁 내 계좌 간 이체 · ' + (outSide.label || '출금') + ' → ' + (inSide.label || '입금') + ' · 알림 짝맞춤(±5분·동일 금액)';
      matched.transferMeta = { direction: '내 계좌 간 이체', fromLabel: outSide.label || '출금', toLabel: inSide.label || '입금', amount: amt, balanceApplied: false, applied: [], appliedAt: '' };
      matched.meta = Object.assign({}, mm, {
        ledgerKind: 'transfer', internalTransfer: true, pairId: pairId, occurredAtMs: Number(matched.meta && matched.meta.occurredAtMs) || occ, occurredAt: isoOf(occ),
        fromBank: outSide.bank, fromAccount: outSide.account, fromBalance: outSide.balance, fromHolder: outSide.holder,
        toBank: inSide.bank, toAccount: inSide.account, toBalance: inSide.balance, toHolder: inSide.holder,
        transferRule: 'same_amount_5min', verified: true
      });
      try { ls().setItem(matched._key || matched.id, JSON.stringify(matched)); } catch (e1) {}
      tx = matched;
      try { if (hooks && hooks.markSeen) hooks.markSeen(newParsed); } catch (eMs3) {}
    }
    if (!tx) return null;
    try { recordXferLog({ kind: 'auto', txId: tx.id, amount: amt, occurredAtMs: occ, from: outSide, to: inSide, continuityOut: obOut && obOut.continuity, continuityIn: obIn && obIn.continuity }); } catch (eL) {}
    try { if (tr && typeof tr.recordAutoHistory === 'function') tr.recordAutoHistory({ label: '🔁 내 계좌 간 이체 자동 짝맞춤 · ' + (outSide.label || '출금') + ' → ' + (inSide.label || '입금'), amount: amt, txId: tx.id, source: 'internal-transfer' }); } catch (eH) {}
    try { reloadAll(); } catch (eR) {}
    var lines = [
      (outSide.label || '출금') + ' → ' + (inSide.label || '입금'),
      won(amt) + '원 · 수입 0원 · 지출 0원 (예산·합계에 안 잡혀요)'
    ];
    var balBits = [];
    if (outSide.balance != null) balBits.push((outSide.bank || '출금') + ' 잔액 ' + won(outSide.balance) + '원');
    if (inSide.balance != null) balBits.push((inSide.bank || '입금') + ' 잔액 ' + won(inSide.balance) + '원');
    if (balBits.length) lines.push('통장 잔액 갱신 · ' + balBits.join(' · '));
    if (obOut && obOut.continuity === true) lines.push('🔎 직전 잔액 − 출금 = 현재 잔액 1원 일치 (같은 통장 확인)');
    if (obIn && obIn.continuity === true) lines.push('🔎 직전 잔액 + 입금 = 현재 잔액 1원 일치 (같은 통장 확인)');
    showBubble({ icon: '🔁', title: '내 계좌 간 이체로 자동 짝맞췄어요', lines: lines, keepBrief: true });
    trackAnomalyDecision(tx, { internalTransfer: true });
    return { added: true, internalTransfer: true, parsed: newParsed, tx: tx };
  }

  function trackAnomalyDecision(tx, extra) {
    try {
      window.__pjsLastTrust209 = Object.assign({ at: Date.now(), txId: tx && tx.id, flags: [], message: '' }, extra || {});
    } catch (e) {}
  }

  /** 본인 이름이 적요/송금인에 있는 은행 알림 → 월급·지출 자동 단정 금지, 이체 후보/확인 카드 */
  function queueTransferCandidate(parsed, combined, occurredMs, hooks) {
    var arr = readPending();
    var amt = Math.round(Number(parsed.amount) || 0);
    var dup = arr.some(function (x) { return x && x.rawKey && parsed.rawKey && x.rawKey === parsed.rawKey && Math.round(Number(x.amount) || 0) === amt && Math.abs((Number(x.occurredAtMs) || 0) - occurredMs) < 60000; });
    if (!dup) {
      var snap = {};
      ['amount', 'merchant', 'title', 'date', 'type', 'direction', 'method', 'category', 'who', 'noteDraft', 'rawKey', 'dedupeKey', 'bankName', 'bankAccount', 'accountMasked', 'bankHolder', 'bankBalance', 'notifKind', 'payName', 'cardName', 'payTopup', 'installmentMonths', 'tags'].forEach(function (k) { if (parsed[k] !== undefined) snap[k] = parsed[k]; });
      snap.raw = String(parsed.raw || '').slice(0, 300);
      arr.push({
        id: 'xpend_' + Date.now().toString(36) + Math.floor(Math.random() * 90 + 10).toString(36),
        createdAt: Date.now(), occurredAtMs: occurredMs, amount: amt, direction: parsed.direction,
        merchant: parsed.merchant || '', title: parsed.title || parsed.merchant || '은행 입출금',
        date: parsed.date || ymdOf(occurredMs), rawKey: parsed.rawKey || '', dedupeKey: parsed.dedupeKey || '',
        bankName: parsed.bankName || '', bankAccount: parsed.bankAccount || parsed.accountMasked || '', bankHolder: parsed.bankHolder || '',
        bankBalance: parsed.bankBalance != null ? parsed.bankBalance : null, ownName: hasOwnName(combined) || '',
        _parsed: snap
      });
      writePending(arr);
    }
    try { if (hooks && hooks.markSeen) hooks.markSeen(parsed); } catch (e) {}
    try { toast('🔁 본인 이름이 보여 이체 후보로 담았어요 · 알림 창에서 1탭으로 골라 주세요'); } catch (e2) {}
    try { trackAnomalyDecision(null, { pendingTransfer: true, amount: amt }); } catch (e3) {}
    return { added: false, pendingTransfer: true, parsed: parsed };
  }

  /** processQueueItem 맨 앞에서 호출 — 취소 짝맞춤 · 내 계좌 간 이체 자동 짝맞춤/후보 */
  function beforeQueueItem(parsed, ctx) {
    if (!parsed) return null;
    ctx = ctx || {};
    var hooks = ctx.hooks || {};
    var combined = String(ctx.combined || '');
    // 모든 알림 파싱 결과에 실제 발생 시각(ms) 부착 — addTxFromParsed 가 meta.occurredAtMs 로 저장한다
    try {
      if (!parsed.__occurredAtMs) {
        parsed.__occurredAtMs = occurredAtOf(combined, ctx.item && ctx.item.postedAt, parsed.date);
        parsed.__occurredAtIso = isoOf(parsed.__occurredAtMs);
        if (!parsed.hasDate) parsed.date = ymdOf(parsed.__occurredAtMs);
      }
    } catch (e0) {}

    // ① 결제 취소 짝맞춤 (trust-v202 pairCancel 실연결)
    if (parsed.cancel || parsed.isCancel) {
      var cr = handleCancelPair(parsed, combined, hooks);
      if (cr) return { __handled: true, result: cr };
      return null;
    }
    // ② 은행 입출금 알림 — 내 계좌 간 이체 짝맞춤 / 본인 이름 후보
    if (isBankNotifParsed(parsed)) {
      var occ = Number(parsed.__occurredAtMs) || Date.now();
      var dir = parsed.direction;
      // 반대쪽 대기 후보와 ±5분·동일 금액 → 자동 짝맞춤 (무조건 내 계좌 간 이체)
      var pp = findPendingPair(parsed, occ, dir);
      if (pp) {
        var resP = finalizePair(parsed, pp, true, hooks);
        if (resP) return { __handled: true, result: resP };
      }
      // 반대쪽 기존 기록과 ±5분·동일 금액 → 자동 짝맞춤
      var tp = findTxPair(parsed, occ, dir);
      if (tp) {
        var resT = finalizePair(parsed, tp, false, hooks);
        if (resT) return { __handled: true, result: resT };
      }
      // 본인 이름이 적요/송금인에 있으면 월급·지출 자동 단정 금지 → 이체 후보/확인 카드
      var own = hasOwnName(combined);
      if (own) {
        return { __handled: true, result: queueTransferCandidate(parsed, combined, occ, hooks) };
      }
      // 통장 잔액 관찰(짝이 안 된 일반 은행 알림도 계좌 노트만 조용히 갱신)
      try { observeBank(parsed, dir); } catch (eObs) {}
    }
    return null;
  }

  /* ---- 결제 취소 ↔ 원거래 짝맞춤 (WooriTrustV202.pairCancel) ---- */
  function handleCancelPair(parsed, combined, hooks) {
    var tr = T(); if (!tr || typeof tr.pairCancel !== 'function') return null;
    var amt = Math.round(Number(parsed.amount) || 0);
    var merch = String(parsed.merchant || '').trim();
    if (!(amt > 0)) {
      // 취소 알림에 금액이 없으면 원문에서 금액을 찾아 본다
      var am = /([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{4,})\s*원/.exec(String(combined || ''));
      if (am) amt = Number(String(am[1]).replace(/,/g, ''));
    }
    var txs = listTx();
    var occ = Number(parsed.__occurredAtMs) || Date.now();
    var refund = { id: 'refund_' + Date.now().toString(36), amount: amt, title: merch || '결제취소', merchant: merch, date: ymdOf(occ), at: occ, type: '지출', meta: {} };
    var cands = txs.map(function (t) { return t; });
    var pair = null;
    try { pair = tr.pairCancel(refund, cands, { amount: amt, merchant: merch, windowMs: 7 * 86400000 }); } catch (eP) { pair = null; }
    if (!pair || !pair.original) return null;
    var orig = pair.original;
    // pairCancel 이 원거래에 meta.refunded/linkedRefund 를 세팅했다 → 저장
    orig.meta = Object.assign({}, orig.meta || {}, { refunded: true, refundedAt: Date.now(), refundInfo: { merchant: merch, date: ymdOf(occ), raw: String(combined || '').slice(0, 200) } });
    orig.note = (String(orig.note || '').replace(/\s*·\s*↩️ 결제 취소 짝맞춤.*$/, '')) + ' · ↩️ 결제 취소 짝맞춤' + (merch ? ' (' + merch + ')' : '');
    try { ls().setItem(orig._key || orig.id, JSON.stringify(orig)); } catch (eS) {}
    try { if (hooks && hooks.markSeen) hooks.markSeen(parsed); } catch (eM) {}
    try { trackAnomalyDecision(orig, { cancelPaired: true, refundAmount: amt }); } catch (eTk) {}
    try { recordXferLog({ kind: 'cancel_pair', txId: orig.id, amount: amt, merchant: merch }); } catch (eL) {}
    try { reloadAll(); } catch (eR) {}
    showBubble({ icon: '↩️', title: '결제 취소를 원거래와 짝맞췄어요', lines: [(orig.title || merch || '결제') + ' ' + won(amt) + '원', '이번 달 지출 합계에서 빠졌어요 (중복 차감 없음)'] });
    return { added: false, cancelPaired: true, tx: orig, parsed: parsed };
  }

  /* ============================================================
   * 3) 이상치 경고 — WooriTrustV202.anomalyCheck 실연결 + 감자집사 말풍선
   * ============================================================ */
  function budgetState() {
    try { var h = root.WooriAppHooks; if (h && typeof h.getBudgetState === 'function') return h.getBudgetState(); } catch (e) {}
    return null;
  }
  function anomalyContextFor(tx) {
    var tr = T();
    var all = listTx();
    var id = tx && tx.id;
    var use = all.filter(function (t) { return t && t.id !== id && !(t.meta && t.meta.internalTransfer); });
    var amt = Math.abs(Number(tx && tx.amount) || 0);
    var occ = txOccMs(tx) || Date.now();
    var from = occ - 30 * 86400000;
    var spends = [];
    for (var i = 0; i < use.length; i++) {
      var t = use[i];
      if (!tr || typeof tr.shouldCountAsExpense !== 'function' || !tr.shouldCountAsExpense(t)) continue;
      if (tr.getMeta && tr.getMeta(t).refunded) continue;
      var tm = txOccMs(t);
      if (tm && (tm < from || tm > occ)) continue;
      spends.push(Number(t.amount) || 0);
    }
    var avg = spends.length >= 3 ? Math.round(spends.reduce(function (s, x) { return s + x; }, 0) / spends.length) : 0;
    var bs = budgetState();
    var monthBudget = bs && Number(bs.total) > 0 ? Number(bs.total) : 0;
    var isSpend = tr && typeof tr.shouldCountAsExpense === 'function' ? tr.shouldCountAsExpense(tx) : (tx && tx.type === '지출');
    var remainAfter = (bs && isSpend && bs.remain != null) ? Number(bs.remain) : null;
    // 동일 금액 출금·입금 동시 발생 — 반대 방향 같은 금액이 60분 안에 따로 있으면
    var samePair = false;
    var oppType = (tx && tx.type === '지출') ? '수입' : (tx && tx.type === '수입' ? '지출' : '');
    if (oppType) {
      for (var j = 0; j < use.length; j++) {
        var u = use[j];
        if (u.type !== oppType) continue;
        if (Math.round(Number(u.amount) || 0) !== amt) continue;
        var um = txOccMs(u);
        if (um && occ && Math.abs(um - occ) <= 60 * 60000) { samePair = true; break; }
      }
    }
    return { avgAmount: avg, monthBudget: monthBudget, remainAfter: remainAfter, sameAmountPair: samePair };
  }
  function beforeAutoEntry(parsed) {
    var tr = T(); if (!tr || typeof tr.takeSnapshot !== 'function') return null;
    try {
      var label = String((parsed && (parsed.title || parsed.merchant)) || '알림') + ' ' + won(parsed && parsed.amount) + '원';
      return tr.takeSnapshot('알림 자동 기입 전 (' + label + ')');
    } catch (e) { return null; }
  }
  function afterAutoEntry(tx, parsed, combined, item) {
    if (!tx) return null;
    var tr = T(); if (!tr) return null;
    try {
      if (typeof tr.recordAutoHistory === 'function' && tx.type === '지출') {
        tr.recordAutoHistory({ label: '🔔 ' + (tx.title || '알림') + ' ' + won(tx.amount) + '원', amount: tx.amount, txId: tx.id, source: 'alert' });
      }
    } catch (eH) {}
    if (tx.type !== '지출') return null;
    var ctx = anomalyContextFor(tx);
    var res = null;
    try { res = (typeof tr.anomalyCheck === 'function') ? tr.anomalyCheck(tx, ctx) : null; } catch (eA) { res = null; }
    if (!res || !res.warn) { try { trackAnomalyDecision(tx, { flags: [], message: '' }); } catch (e0) {} return res; }
    var flags = (res.flags || []).map(function (f) { return f.code; });
    try { window.__pjsLastAnomaly = { txId: tx.id, flags: flags, messages: (res.flags || []).map(function (f) { return f.message; }), message: res.message, at: Date.now(), title: tx.title, amount: tx.amount }; } catch (eW) {}
    try { trackAnomalyDecision(tx, { flags: flags, message: res.message }); } catch (e1) {}
    // 감자집사 말풍선 + [이체로 바꾸기] / [맞아요, 지출]
    var lines = [String(tx.title || '결제') + ' · ' + won(tx.amount) + '원'];
    (res.flags || []).slice(0, 2).forEach(function (f) { lines.push('⚠️ ' + f.message); });
    lines.push('맞으면 그대로 두고, 내 계좌 사이 이동이면 [이체로 바꾸기]를 눌러 주세요');
    showBubble({
      icon: '⚠️', title: '큰 지출이 기록됐어요 — 한 번만 확인해 주세요', lines: lines,
      choices: [
        { key: 'trust209:to-transfer', label: '🔁 이체로 바꾸기', primary: true },
        { key: 'trust209:keep-spend', label: '맞아요, 지출' }
      ]
    });
    return res;
  }

  /** [🔁 이체로 바꾸기] — 지출 기록을 내 계좌 간 이체로 바꾸고 같은 금액 반대쪽 기록이 있으면 합친다 */
  function convertTxToTransfer(txId) {
    var tr = T();
    var key = txId;
    var raw = ls().getItem(key);
    if (!raw) return { ok: false, reason: 'not_found' };
    var tx = null; try { tx = JSON.parse(raw); } catch (e) { return { ok: false, reason: 'parse' }; }
    if (!tx) return { ok: false, reason: 'empty' };
    try { if (tr && typeof tr.takeSnapshot === 'function') tr.takeSnapshot('이체로 바꾸기 전'); } catch (eS) {}
    var amt = Math.round(Number(tx.amount) || 0);
    var occ = txOccMs(tx);
    // 반대쪽(같은 금액 수입) 짝이 60분 안에 따로 있으면 하나로 합친다(수입·지출 0원)
    var partner = null;
    var all = listTx();
    for (var i = 0; i < all.length; i++) {
      var u = all[i];
      if (u.id === tx.id || u._key === key) continue;
      if (u.type !== '수입' && u.type !== '지출') continue;
      if (u.type === tx.type) continue;
      if (Math.round(Number(u.amount) || 0) !== amt) continue;
      var um = txOccMs(u) || 0;
      if (!um || !occ || Math.abs(um - occ) > 60 * 60000) continue;
      partner = u; break;
    }
    var m = (tx.meta && typeof tx.meta === 'object') ? tx.meta : {};
    tx.type = '이체'; tx.category = '이체'; tx.method = '계좌이체'; tx.fixed = false;
    if (!tx.title || /카카조|입출금통장|조원준|카카오뱅크|우리은행/.test(String(tx.title))) tx.title = '내 계좌 간 이체';
    tx.note = String(tx.note || '') + ' · 🔁 이체로 바꿈(확인)';
    var fromLabel = (m.fromBank || '') + ' ' + (m.fromAccount || ''), toLabel = (m.toBank || '') + ' ' + (m.toAccount || '');
    if (!m.fromBank) fromLabel = tx.type === '이체' && tx.transferMeta ? (tx.transferMeta.fromLabel || '출금 통장') : '출금 통장';
    tx.transferMeta = Object.assign({ direction: '내 계좌 간 이체', fromLabel: String(fromLabel).trim(), toLabel: String(toLabel).trim(), amount: amt, balanceApplied: false, applied: [], appliedAt: '' }, tx.transferMeta || {});
    tx.meta = Object.assign({}, m, { ledgerKind: 'transfer', internalTransfer: true, userConvertedTransfer: true, partnerMergedId: partner ? partner.id : '' });
    if (partner) { try { ls().removeItem(partner._key || partner.id); } catch (eP) {} }
    try { ls().setItem(key, JSON.stringify(tx)); } catch (eSave) {}
    try { if (tr && typeof tr.recordAutoHistory === 'function') tr.recordAutoHistory({ label: '🔁 이체로 바꾸기 · ' + tx.title + ' ' + won(amt) + '원' + (partner ? ' (반대쪽 1건 합침)' : ''), amount: amt, txId: tx.id, source: 'trust209-convert' }); } catch (eH) {}
    try { reloadAll(); } catch (eR) {}
    try { window.__pjsLastTrust209 = { at: Date.now(), txId: tx.id, convertedTransfer: true, mergedPartnerId: partner ? partner.id : '', flags: [], message: '' }; } catch (eT) {}
    return { ok: true, tx: tx, mergedPartnerId: partner ? partner.id : '' };
  }

  /** 감자집사 말풍선 [이체로 바꾸기] / [맞아요, 지출] 클릭 처리 */
  function pick(key, res) {
    var k = String(key || '');
    var ctx = window.__pjsLastTrust209 || {};
    if (k === 'trust209:to-transfer') {
      var r = convertTxToTransfer(ctx.txId);
      if (!r.ok) { toast('바꿀 기록을 찾지 못했어요'); return { icon: '⚠️', title: '기록을 찾지 못했어요', lines: [] }; }
      toast('🔁 내 계좌 간 이체로 바꿨어요 — 수입 0원 · 지출 0원');
      return { icon: '🔁', title: '내 계좌 간 이체로 바꿨어요', lines: [(r.tx.title || '내 계좌 간 이체') + ' · ' + won(r.tx.amount) + '원', '수입 0원 · 지출 0원 — 예산·합계에서 빠졌어요' + (r.mergedPartnerId ? ' · 반대쪽 기록 1건도 합쳤어요' : '')] };
    }
    if (k === 'trust209:keep-spend') {
      try {
        if (ctx.txId) { var raw = ls().getItem(ctx.txId); if (raw) { var tx = JSON.parse(raw); tx.meta = Object.assign({}, tx.meta || {}, { confirmedSpend: true, confirmedSpendAt: Date.now() }); ls().setItem(ctx.txId, JSON.stringify(tx)); } }
      } catch (e) {}
      toast('✅ 지출로 확정했어요');
      return { icon: '✅', title: '지출로 그대로 둘게요', lines: ['확인해 주셔서 고마워요 — 다음부턴 이런 큰 금액은 먼저 물어볼게요'] };
    }
    if (k === 'trust209:dismiss') return { icon: '👍', title: '확인했어요', lines: [] };
    return null;
  }

  /* ============================================================
   * 4) 이체 후보 확인 카드 UI (알림 모달 안)
   * ============================================================ */
  function renderPendingBox() {
    var box = root.document && root.document.getElementById('notifTransferPendingBox');
    var list = root.document && root.document.getElementById('notifTransferPendingList');
    if (!box || !list) return;
    var arr = readPending();
    if (!arr.length) { box.style.display = 'none'; list.innerHTML = ''; return; }
    box.style.display = '';
    list.innerHTML = arr.map(function (p) {
      var balTxt = p.bankBalance != null ? ' · 잔액 ' + won(p.bankBalance) + '원' : '';
      var acct = [p.bankName, p.bankAccount].filter(Boolean).join(' ');
      var sub = (p.date || '') + (acct ? ' · ' + acct : '') + balTxt;
      var name = hasOwnName((p.title || '') + ' ' + (p.merchant || '') + ' ' + (p.bankHolder || '')) || p.ownName || '';
      return '<div class="notif-pending-item" data-notif-xpend="' + esc(p.id) + '" style="display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid var(--line,#E5E7EB);border-radius:10px;background:#fff;">' +
        '<div><div class="notif-pending-title" style="font-weight:800;font-size:13px;">' + esc((p.merchant || p.title || '은행 입출금') + ' · ' + won(p.amount) + '원 (' + (p.direction === '수입' ? '입금' : '출금') + ')') + '</div>' +
        '<div class="notif-pending-meta" style="font-size:11px;color:var(--quiet,#5B6170);line-height:1.4;">' + esc(sub) + '</div>' +
        '<div style="font-size:11px;color:var(--quiet,#5B6170);line-height:1.4;">' + (name ? '본인 이름(' + esc(name) + ')이 보여 지출·수입으로 단정하지 않았어요. ' : '') + '같은 금액 반대쪽 입출금이 5분 안에 오면 자동으로 내 계좌 간 이체로 짝맞춤해요.</div></div>' +
        '<div class="notif-pending-actions" style="display:flex;gap:6px;flex-wrap:wrap;">' +
          '<button type="button" class="btn-primary" data-xpend-act="transfer" data-xpend-id="' + esc(p.id) + '" style="height:34px;font-size:12px;padding:0 10px;">🔁 내 계좌 이체</button>' +
          '<button type="button" class="btn-soft" data-xpend-act="income" data-xpend-id="' + esc(p.id) + '" style="height:34px;font-size:12px;padding:0 10px;">수입(월급 등)</button>' +
          '<button type="button" class="btn-soft" data-xpend-act="spend" data-xpend-id="' + esc(p.id) + '" style="height:34px;font-size:12px;padding:0 10px;">지출</button>' +
          '<button type="button" class="btn-soft danger" data-xpend-act="dismiss" data-xpend-id="' + esc(p.id) + '" style="height:34px;font-size:12px;padding:0 10px;">무시</button>' +
        '</div></div>';
    }).join('');
    list.querySelectorAll('[data-xpend-act]').forEach(function (b) {
      b.onclick = function () { answerPending(b.getAttribute('data-xpend-id'), b.getAttribute('data-xpend-act')); };
    });
  }
  function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function answerPending(id, choice) {
    var arr = readPending();
    var it = null; for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) { it = arr[i]; break; }
    if (!it) { renderPendingBox(); return null; }
    var tr = T();
    var hooks = null;
    try { hooks = { markSeen: root.WooriNotificationLedger && root.WooriNotificationLedger.markSeen, addTxFromParsed: root.WooriNotificationLedger && root.WooriNotificationLedger.addTxFromParsed }; } catch (e) {}
    arr = arr.filter(function (x) { return x.id !== id; });
    if (choice === 'dismiss') { writePending(arr); toast('건너뛰었어요'); return { ok: true, dismissed: true }; }
    try { if (tr && typeof tr.takeSnapshot === 'function') tr.takeSnapshot('이체 후보 확인 전'); } catch (eS) {}
    if (choice === 'transfer') {
      // 반대 방향·같은 금액의 대기 후보가 함께 있으면 두 쪽을 하나의 '내 계좌 간 이체'로 합셔 기록
      var opp = arr.find(function (x) { return x && x.id !== it.id && x.direction !== it.direction && Math.round(Number(x.amount) || 0) === Math.round(Number(it.amount) || 0); });
      var outP = it.direction === '지출' ? it : opp, inP = it.direction === '수입' ? it : opp;
      var sideOut = outP ? sideOf(outP) : null, sideIn = inP ? sideOf(inP) : null;
      var tx = buildInternalTransferTx(sideOut, sideIn, it.amount, Number((outP || it).occurredAtMs) || Number(it.occurredAtMs) || Date.now(), '직접 확인');
      try { ls().setItem(tx.id, JSON.stringify(tx)); } catch (e0) {}
      try { if (outP) observeBank(outP._parsed || outP, '지출'); if (inP) observeBank(inP._parsed || inP, '수입'); } catch (e1) {}
      if (opp) arr = arr.filter(function (x) { return x.id !== opp.id; });
      writePending(arr);
      try { if (hooks && hooks.markSeen) hooks.markSeen(it._parsed || it); if (opp && hooks && hooks.markSeen) hooks.markSeen(opp._parsed || opp); } catch (e2) {}
      try { if (tr && typeof tr.recordAutoHistory === 'function') tr.recordAutoHistory({ label: '🔁 내 계좌 간 이체(직접 확인) · ' + it.title, amount: it.amount, txId: tx.id, source: 'internal-transfer' }); } catch (e3) {}
      try { recordXferLog({ kind: 'manual', txId: tx.id, amount: it.amount, occurredAtMs: it.occurredAtMs, direction: it.direction }); } catch (e4) {}
      toast('🔁 내 계좌 간 이체로 기록했어요 — 수입 0원 · 지출 0원');
      try { reloadAll(); } catch (e5) {}
      showBubble({ icon: '🔁', title: '내 계좌 간 이체로 기록했어요', lines: [(it.title || '은행 입출금') + ' · ' + won(it.amount) + '원', '수입 0원 · 지출 0원 — 예산·합계에 잡히지 않아요'] });
      return { ok: true, tx: tx };
    }
    if (choice === 'income' || choice === 'spend') {
      var p = Object.assign({}, it._parsed || {});
      p.type = choice === 'income' ? '수입' : '지출';
      p.direction = p.type;
      p.category = choice === 'income' ? (/월급|급여|상여|보너스/.test(String(it.rawKey || '') + ' ' + String(p.raw || '')) ? '급여' : '부수입·기타수입') : (p.category && p.category !== '기타' ? p.category : '기타');
      p.method = '계좌이체';
      p.canAutoAdd = true;
      p.title = p.title || (choice === 'income' ? '입금' : '지출');
      p.__occurredAtMs = Number(it.occurredAtMs) || Date.now();
      var tx2 = null;
      try { tx2 = hooks && hooks.addTxFromParsed ? hooks.addTxFromParsed(p, { note: p.noteDraft || ('알림 자동 기입 · ' + (p.bankName || '계좌') + (choice === 'income' ? ' 계좌입금' : ' 계좌출금')) }) : null; } catch (e6) {}
      writePending(arr);
      toast((choice === 'income' ? '💰 수입' : '💸 지출') + '(으)로 기록했어요: ' + (it.title || '') + ' ' + won(it.amount) + '원');
      try { reloadAll(); } catch (e7) {}
      return { ok: true, tx: tx2 };
    }
    writePending(arr);
    return { ok: false, reason: 'unknown_choice' };
  }

  /* ============================================================
   * 5) 복구점 · 교차 검산 · 중복 점검 (trust-v202 실연결)
   * ============================================================ */
  function latestSnapshot() { var tr = T(); if (!tr || typeof tr.listSnapshots !== 'function') return null; var list = tr.listSnapshots(); return (list && list.length) ? list[list.length - 1] : null; }
  function restoreLatestSnapshot() {
    var tr = T(); if (!tr || typeof tr.restoreSnapshot !== 'function') return { ok: false };
    var snap = latestSnapshot(); if (!snap) return { ok: false, reason: 'no_snapshot' };
    var r = null; try { r = tr.restoreSnapshot(snap.id); } catch (e) { return { ok: false }; }
    try { reloadAll(); } catch (e2) {}
    if (r && r.ok) toast('🛟 직전 복구점으로 되돌렸어요 (' + (snap.reason || '자동 복구점') + ')');
    return r || { ok: false };
  }
  function crossCheck(txs) {
    var tr = T(); if (!tr || typeof tr.crossCheckLedger !== 'function') return null;
    var r = null; try { r = tr.crossCheckLedger(txs || listTx()); } catch (e) { r = null; }
    try { window.__pjsCrossCheck = Object.assign({ at: Date.now() }, r || {}); } catch (e2) {}
    try { if (r && r.ok === false && root.console && console.warn) console.warn('[trust209] 교차 검산 불일치', r.diffs); } catch (e3) {}
    return r;
  }
  function auditDuplicates(txs) {
    var tr = T(); if (!tr || typeof tr.dedupeTransactions !== 'function') return null;
    var list = txs || listTx();
    var dd = null; try { dd = tr.dedupeTransactions(list.slice()); } catch (e) { dd = null; }
    var dups = dd ? dd.filter(function (t) { return t && t._dupCount > 1; }) : [];
    try { window.__pjsDupAudit = { at: Date.now(), groups: dups.length, extras: dd ? (list.length - dd.length) : 0 }; } catch (e2) {}
    return { groups: dups.length, total: list.length, kept: dd ? dd.length : list.length };
  }
  function medianOrAvg(txs) {
    var tr = T(); if (!tr || typeof tr.shouldCountAsExpense !== 'function') return 0;
    var arr = (txs || []).filter(function (t) { return t && tr.shouldCountAsExpense(t); }).map(function (t) { return Number(t.amount) || 0; });
    if (arr.length < 3) return 0;
    return Math.round(arr.reduce(function (s, x) { return s + x; }, 0) / arr.length);
  }

  root.WooriTrust209 = {
    VERSION: '2.0.9',
    beforeQueueItem: beforeQueueItem,
    beforeAutoEntry: beforeAutoEntry,
    afterAutoEntry: afterAutoEntry,
    pick: pick,
    convertTxToTransfer: convertTxToTransfer,
    handleCancelPair: handleCancelPair,
    observeBank: observeBank,
    verifyContinuity: verifyContinuity,
    sameMask: sameMask,
    readAccounts: readAccounts,
    readPending: readPending,
    renderPendingBox: renderPendingBox,
    answerPending: answerPending,
    restoreLatestSnapshot: restoreLatestSnapshot,
    latestSnapshot: latestSnapshot,
    crossCheck: crossCheck,
    auditDuplicates: auditDuplicates,
    anomalyContextFor: anomalyContextFor,
    hasOwnName: hasOwnName,
    occurredAtOf: occurredAtOf,
    _keys: { K_ACC: K_ACC, K_XPEND: K_XPEND, K_XLOG: K_XLOG, PAIR_WINDOW_MS: PAIR_WINDOW_MS },
    _reset: function () { try { [K_ACC, K_XPEND, K_XLOG].forEach(function (k) { ls().removeItem(k); }); } catch (e) {} }
  };
  try { if (typeof module !== 'undefined' && module && module.exports) module.exports = root.WooriTrust209; } catch (eExp) {}
})(typeof window !== 'undefined' ? window : globalThis);
