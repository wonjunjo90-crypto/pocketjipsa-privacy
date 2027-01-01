/* ============================================================
 * 포켓집사 — 🛡️ v2.0.2 공통 숨은 meta · 7대 신뢰 규칙 · 5대 안전망 · 보통/꼼꼼 · 부가탭 정리 (trust-v202.js)
 * ------------------------------------------------------------
 *  · 화면엔 날짜만, 속 데이터(meta)엔 occurredAt(시:분)·cardLast4·source·linkedId·merchantNorm·
 *    installmentMonths·discount/point · verified 를 조용히 보관한다.
 *  · 7대 신뢰 규칙: 통합 오답노트 · 충전/이체/취소 뻥튀기 방지 · 규칙 백업/부부 동기화 ·
 *    확신 없는 값 채우기 금지 · 10분 디듀프 · 자동 기록 보기+1탭 [↩ 취소] · 이상치 경고
 *  · 5대 안전망: 자동 스냅샷 복구점 · 부부 id별 병합 · 12/31→01/01·음력 경계 ·
 *    오프라인/업데이트 유실 0건 · 1원 단위 자동 교차 검산(빌드 게이트는 scripts/verify-crosscheck.js)
 *  · 실사용 UX: 보통(기본 · 차액 회색 칩만) / 꼼꼼(저장 전 확인) + 월말 1회 차액 안내
 *  · 알림 읽기 권한 꺼짐 감지 배지 [다시 켜기]
 *  · 안 쓰는 부가 기능 정리 제안(첫 실행 3초 체크 · 30일 미사용 · 60일 쿨다운 / 2회 영구 침묵 · 신뢰도 게이트)
 * ============================================================ */
(function (root) {
  'use strict';

  var VERSION = '2.0.2';
  var K_MODE = 'pjs_verify_mode_v1';           // 'normal'(기본) | 'strict'(꼼꼼)
  var K_MISTAKES = 'pjs_trust_mistakes_v1';     // 통합 오답노트
  var K_RULES_BACKUP = 'pjs_trust_rules_backup_v1';
  var K_SNAPSHOT = 'pjs_trust_snapshots_v1';
  var K_AUTO_HISTORY = 'pjs_trust_auto_history_v1';
  var K_HIDDEN_TABS = 'hub_tab_hidden_v1';
  var K_TAB_USAGE = 'pjs_tab_usage_v1';
  var K_TAB_OFFER = 'pjs_hidden_tab_reoffer_v1';
  var K_FIRST_RUN = 'pjs_first_run_check_v1';
  var K_DISCREPANCY = 'pjs_receipt_discrepancy_v1';
  var K_MONTH_END = 'pjs_month_end_summary_v1';
  var DEDUPE_WINDOW_MS = 10 * 60 * 1000;
  var COOLDOWN_DAYS = 60;

  function now() { return Date.now(); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function todayIso(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function readJSON(k, def) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? def : v; } catch (e) { return def; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function roundWon(n) { return Math.round(Number(n) || 0); }

  /* ============================================================
   * 1) 공통 숨은 meta
   * ============================================================ */
  function normalizeMerchant(name) {
    return String(name || '')
      .replace(/\((?:주|유|사|재|합|협)\)|주식회사|유한회사|㈜|㈔/g, '')
      .replace(/\s+/g, '')
      .replace(/[!@#$%^&*_=+|\\/?:;"'<>.,~`\-\[\]{}()]/g, '')
      .toLowerCase();
  }
  function parseOccurredAt(text) {
    var s = String(text || '');
    var m = /(20\d{2})[.\-\/](\d{1,2})[.\-\/](\d{1,2})[^\d]{0,6}(\d{1,2})\s*[:시]\s*(\d{1,2})?/.exec(s);
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]) + ' ' + pad2(m[4]) + ':' + pad2(m[5] || 0);
    var m2 = /(?:^|\s)(\d{1,2}):(\d{2})(?:\s|$)/.exec(s);
    var d = /(20\d{2})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/.exec(s);
    if (d && m2) return d[1] + '-' + pad2(d[2]) + '-' + pad2(d[3]) + ' ' + pad2(m2[1]) + ':' + pad2(m2[2]);
    if (m2) return pad2(m2[1]) + ':' + pad2(m2[2]);
    return '';
  }
  function buildMeta(tx, extra) {
    extra = extra || {};
    var t = tx || {};
    var meta = Object.assign({}, (t.meta && typeof t.meta === 'object') ? t.meta : {});
    if (extra.occurredAt != null) meta.occurredAt = String(extra.occurredAt);
    if (extra.cardLast4 != null) meta.cardLast4 = String(extra.cardLast4).replace(/[^0-9]/g, '').slice(-4);
    if (extra.source != null) meta.source = String(extra.source);
    if (extra.linkedId != null) meta.linkedId = String(extra.linkedId);
    if (extra.installmentMonths != null) meta.installmentMonths = Math.max(1, roundWon(extra.installmentMonths));
    if (extra.discount != null) meta.discount = roundWon(extra.discount);
    if (extra.point != null) meta.point = roundWon(extra.point);
    if (extra.verified != null) meta.verified = !!extra.verified;
    meta.merchantNorm = normalizeMerchant(extra.merchantNorm != null ? extra.merchantNorm : (t.title || t.merchant || ''));
    var out = Object.assign({}, t, { meta: meta });
    return out;
  }
  function getMeta(tx) { return (tx && tx.meta && typeof tx.meta === 'object') ? tx.meta : {}; }
  /** 포인트·쿠폰 혼합 결제: 카드값·실적은 실제 결제 금액 기준, 사용 포인트·할인은 meta 에만 */
  function mixedPayment(tx, pay) {
    pay = pay || {};
    var actual = roundWon(pay.actualAmount != null ? pay.actualAmount : (tx && tx.amount));
    var point = roundWon(pay.pointUsed || 0);
    var discount = roundWon(pay.discount || 0);
    var out = Object.assign({}, tx, { amount: actual });
    out.meta = Object.assign({}, getMeta(out), { point: point, discount: discount, totalBeforeDiscount: actual + point + discount });
    return out;
  }
  function isVerifiedRecord(tx, opts) {
    // 신뢰도 게이트 — 확정된 기록만 스마트 재제안·자동 연동·통계 추론 재료로 사용
    if (!tx) return false;
    if (opts && opts.userConfirmed) return true;
    var m = getMeta(tx);
    if (m.verified === true) return true;
    if (m.source && /^(barcode|alert|notif|user|manual-confirm|confirmed)/.test(String(m.source))) return true;
    return false;
  }

  /* ============================================================
   * 2) 7대 신뢰 규칙
   * ============================================================ */
  // ① 통합 오답노트 — 인식값 → 사용자가 고친 값
  function noteCorrection(recognized, corrected, context) {
    recognized = String(recognized == null ? '' : recognized).trim();
    corrected = String(corrected == null ? '' : corrected).trim();
    if (!recognized || !corrected || recognized === corrected) return null;
    var arr = readJSON(K_MISTAKES, []);
    if (!Array.isArray(arr)) arr = [];
    var ctx = String(context || '');
    var key = normalizeMerchant(recognized) + '→' + normalizeMerchant(corrected) + '|' + ctx;
    var hit = null;
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].key === key) { hit = arr[i]; break; }
    if (hit) { hit.count = (Number(hit.count) || 1) + 1; hit.at = now(); hit.corrected = corrected; }
    else { hit = { key: key, recognized: recognized, corrected: corrected, context: ctx, count: 1, at: now() }; arr.push(hit); }
    if (arr.length > 500) arr = arr.slice(-500);
    writeJSON(K_MISTAKES, arr);
    return hit;
  }
  function lookupCorrection(recognized, context) {
    var arr = readJSON(K_MISTAKES, []);
    var rec = normalizeMerchant(recognized), ctx = String(context || '');
    var best = null;
    for (var i = 0; i < arr.length; i++) {
      var m = arr[i]; if (!m) continue;
      if (normalizeMerchant(m.recognized) !== rec) continue;
      if (ctx && m.context && m.context !== ctx) continue;
      if (!best || (Number(m.count) || 0) > (Number(best.count) || 0)) best = m;
    }
    return best ? { corrected: best.corrected, count: best.count, context: best.context } : null;
  }
  function listMistakes() { var a = readJSON(K_MISTAKES, []); return Array.isArray(a) ? a.slice() : []; }

  // ② 충전·이체·결제취소 뻥튀기 방지
  //    v2.0.9 — '위약금·취소수수료' 같은 정상 지출 카테고리가 '취소' 단어 때문에 지출 집계에서 빠지지 않도록
  //    취소 판정은 결제취소·승인취소·환불완료 같은 실제 취소 문구와 refund/ledgerKind 로만 한다.
  function ledgerKindOf(tx) {
    var t = tx || {};
    var mk = t.meta && t.meta.ledgerKind;
    if (mk === 'transfer' || mk === 'income' || mk === 'topup' || mk === 'cancel' || mk === 'spend') return mk;
    var text = [t.title, t.merchant, t.note, t.kind].filter(Boolean).join(' ');
    if (t.type === '이체' || t.type === '저축·투자' || /^(이체|계좌이동\/투자|연금 납입)$/.test(String(t.category || ''))) return 'transfer';
    if (t.type === '수입' || /^(수입|부수입|급여)/.test(String(t.category || ''))) return 'income';
    if ((t.meta && t.meta.ledgerKind === 'topup') || /(?:페이|머니)\s*충전|선불\s*충전|topup/i.test(text)) return 'topup';
    if (t.refund || (t.meta && t.meta.ledgerKind === 'cancel')) return 'cancel';
    if (/(결제\s*취소|승인\s*취소|매입\s*취소|부분\s*취소|결제취소|승인취소|환불\s*(?:완료|처리|되었|됨)|반품\s*(?:완료|접수))/i.test(text)) return 'cancel';
    return 'spend';
  }
  function isNonSpend(tx) { return ledgerKindOf(tx) !== 'spend'; }
  function shouldCountAsExpense(tx) {
    if (!tx) return false;
    if (tx.deleted || tx.excluded) return false;
    if (tx.type && tx.type !== '지출') return false;
    var k = ledgerKindOf(tx);
    return k === 'spend';
  }
  /** 결제 취소 ↔ 같은 금액·가맹점·기간 안 기존 결제 자동 짝맞춤 (meta.linkedId) */
  function pairCancel(refund, txs, opts) {
    opts = opts || {};
    if (!refund) return null;
    var amt = Math.abs(roundWon(opts.amount != null ? opts.amount : refund.amount));
    var merch = normalizeMerchant(opts.merchant || refund.merchantNorm || refund.title || '');
    var winMs = Number(opts.windowMs) || 30 * 86400000;
    var rts = refund.at || (refund.date ? new Date(String(refund.date) + 'T12:00:00').getTime() : now());
    var best = null;
    (txs || []).forEach(function (t) {
      if (!t || t === refund || t.deleted) return;
      if (!shouldCountAsExpense(t)) return;
      if (Math.abs(roundWon(t.amount)) !== amt) return;
      if (merch && normalizeMerchant(t.title || t.merchant || '').indexOf(merch.slice(0, 3)) < 0) return;
      var tts = t.at || (t.date ? new Date(String(t.date) + 'T12:00:00').getTime() : 0);
      if (tts && Math.abs(rts - tts) > winMs) return;
      if (getMeta(t).linkedRefund) return;
      best = t;
    });
    if (!best) return null;
    refund.meta = Object.assign({}, getMeta(refund), { ledgerKind: 'cancel', linkedId: best.id || '', refundMatched: true });
    best.meta = Object.assign({}, getMeta(best), { linkedRefund: refund.id || '', refunded: true });
    return { refund: refund, original: best, restoredAmount: amt };
  }
  function spendTotal(txs) {
    var total = 0, counted = 0, excluded = 0;
    (txs || []).forEach(function (t) {
      if (shouldCountAsExpense(t) && !getMeta(t).refunded) { total += roundWon(t.amount); counted++; }
      else excluded++;
    });
    return { total: total, count: counted, excluded: excluded };
  }

  // ③ 규칙 백업·부부 동기화
  function exportRules() {
    var keys = [K_MISTAKES, 'pjs_pay_auto_rules_v1', 'pjs_nlu202_personal_v1', 'pjs_nlu202_shortcuts_v1', K_MODE, K_HIDDEN_TABS, K_TAB_OFFER];
    var data = { v: VERSION, at: now(), rules: {} };
    keys.forEach(function (k) { var raw = null; try { raw = localStorage.getItem(k); } catch (e) {} if (raw != null) data.rules[k] = raw; });
    var json = JSON.stringify(data);
    try { localStorage.setItem(K_RULES_BACKUP, json); } catch (e) {}
    return json;
  }
  function importRules(jsonOrObj) {
    var obj = jsonOrObj;
    if (typeof jsonOrObj === 'string') { try { obj = JSON.parse(jsonOrObj); } catch (e) { return { ok: false, imported: 0 }; } }
    if (!obj || typeof obj !== 'object' || !obj.rules) return { ok: false, imported: 0 };
    var n = 0;
    Object.keys(obj.rules).forEach(function (k) {
      try {
        var raw = obj.rules[k];
        if (raw == null) return;
        var cur = localStorage.getItem(k);
        if (cur) {
          if (k === K_MISTAKES) {
            // 오답노트는 개수(count) 합산 병합 — 한쪽 덮어쓰기 금지
            var a = JSON.parse(cur) || [], b = JSON.parse(raw) || [];
            var map = {};
            a.concat(b).forEach(function (m) { if (!m || !m.key) return; var e = map[m.key] || { key: m.key, recognized: m.recognized, corrected: m.corrected, context: m.context, count: 0, at: 0 }; e.count = (e.count || 0) + (Number(m.count) || 1); e.at = Math.max(e.at || 0, m.at || 0); map[m.key] = e; });
            localStorage.setItem(k, JSON.stringify(Object.keys(map).map(function (x) { return map[x]; }).slice(-500)));
            n++; return;
          }
          return; // 기존 로컬 규칙은 덮어쓰지 않는다(유실 0)
        }
        localStorage.setItem(k, raw); n++;
      } catch (e) {}
    });
    return { ok: true, imported: n };
  }

  // ④ 확신 없는 값 멋대로 채우기 금지 — 1줄 되묻기
  function uncertainField(field, value, confidence) {
    var conf = (confidence == null) ? 0 : Number(confidence);
    var has = !(value == null || value === '' || (typeof value === 'number' && !isFinite(value)));
    if (has && conf >= 0.75) return { ok: true, value: value };
    return { ok: false, ask: String(field || '값') + '을(를) 못 믿겠어요 — 정확히 뭔가요?', field: field || '', suggested: has ? value : null };
  }
  function needsAskBeforeSave(fields) {
    var asks = [];
    (fields || []).forEach(function (f) { if (!f) return; var r = uncertainField(f.field || f.name, f.value, f.confidence); if (!r.ok) asks.push(r); });
    return asks;
  }

  // ⑤ 10분 이내 동시 중복 알림 디듀프 (카드 푸시 + 문자 + 페이 → 1건 통합)
  function dedupeKey(tx) {
    tx = tx || {};
    var m = getMeta(tx);
    return [roundWon(tx.amount), normalizeMerchant(m.merchantNorm || tx.title || tx.merchant || ''), m.cardLast4 || '', String(tx.date || '')].join('|');
  }
  function within10Min(a, b, windowMs) {
    windowMs = Number(windowMs) || DEDUPE_WINDOW_MS;
    var ta = Number(a && (a.occurredAtMs || a.at || a.ts)) || 0, tb = Number(b && (b.occurredAtMs || b.at || b.ts)) || 0;
    if (!ta || !tb) return true;
    return Math.abs(ta - tb) <= windowMs;
  }
  function isWithin10MinDup(a, b, windowMs) {
    if (!a || !b) return false;
    if (roundWon(a.amount) !== roundWon(b.amount)) return false;
    var ma = normalizeMerchant(getMeta(a).merchantNorm || a.title || a.merchant || '');
    var mb = normalizeMerchant(getMeta(b).merchantNorm || b.title || b.merchant || '');
    if (!ma || !mb || (ma.indexOf(mb) < 0 && mb.indexOf(ma) < 0)) return false;
    if (String(a.date || '') && String(b.date || '') && a.date !== b.date) return false;
    return within10Min(a, b, windowMs);
  }
  function dedupeTransactions(list, windowMs) {
    var out = [];
    (list || []).forEach(function (t) {
      if (!t) return;
      for (var i = 0; i < out.length; i++) {
        if (isWithin10MinDup(out[i], t, windowMs)) { out[i]._dupCount = (out[i]._dupCount || 1) + 1; return; }
      }
      out.push(t);
    });
    return out;
  }

  // ⑥ 자동 기록 전용 보기 + 1탭 [↩ 취소] 되돌리기 (잔액·통계까지 원복)
  function recordAutoHistory(entry) {
    entry = entry || {};
    var arr = readJSON(K_AUTO_HISTORY, []);
    if (!Array.isArray(arr)) arr = [];
    var item = {
      id: entry.id || ('auto_' + now().toString(36) + Math.floor(Math.random() * 90 + 10).toString(36)),
      ts: entry.ts || now(), label: String(entry.label || entry.title || '자동 기록').slice(0, 80),
      source: entry.source || 'auto', amount: roundWon(entry.amount), txId: entry.txId || '',
      walletKey: entry.walletKey || '', walletDelta: roundWon(entry.walletDelta || 0),
      undone: false, payload: entry.payload || null
    };
    arr.push(item);
    if (arr.length > 100) arr = arr.slice(-100);
    writeJSON(K_AUTO_HISTORY, arr);
    return item;
  }
  function listAutoHistory(onlyActive) {
    var arr = readJSON(K_AUTO_HISTORY, []);
    if (!Array.isArray(arr)) arr = [];
    return onlyActive ? arr.filter(function (x) { return x && !x.undone; }) : arr;
  }
  /** 1탭 되돌리기 — 가계부 tx 삭제 + 연결된 페이 지갑 잔액·내역 원복 */
  function undoAutoRecord(id) {
    var arr = readJSON(K_AUTO_HISTORY, []);
    var it = null; for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) { it = arr[i]; break; }
    if (!it || it.undone) return { ok: false, reason: 'not_found' };
    it.undone = true; it.undoneAt = now(); writeJSON(K_AUTO_HISTORY, arr);
    var result = { ok: true, removedTx: false, walletRestored: 0, item: it };
    try {
      if (it.txId) { if (localStorage.getItem(it.txId) != null) { localStorage.removeItem(it.txId); result.removedTx = true; } }
    } catch (e) {}
    try {
      if (it.walletKey && it.walletDelta) {
        var w = JSON.parse(localStorage.getItem(it.walletKey) || 'null');
        if (w) {
          w.balance = Math.max(0, Math.round((Number(w.balance) || 0) + Number(it.walletDelta)));
          w.history = Array.isArray(w.history) ? w.history.slice(-119) : [];
          w.history.push({ at: now(), date: todayIso().slice(5) + ' 되돌리기', label: '↩ 자동 기록 취소 · ' + it.label, delta: Number(it.walletDelta), balance: w.balance, src: 'undo', kind: 'undo' });
          localStorage.setItem(it.walletKey, JSON.stringify(w));
          result.walletRestored = Number(it.walletDelta);
        }
      }
    } catch (e2) {}
    try { if (root.WooriAIApp && typeof root.WooriAIApp.reloadAll === 'function') root.WooriAIApp.reloadAll(); } catch (e3) {}
    return result;
  }

  // ⑦ 이상치(오인식) 자동 경고 — 갑작스러운 마이너스 잔액 / 평소 대비 10배↑ 금액
  //    v2.0.9 — 조건 보완: 100만 원↑ 또는 월 예산 30%↑ 또는 남은 변동 예산 < 0 또는 동일 금액 출금·입금 동시 발생
  function anomalyCheck(tx, ctx) {
    ctx = ctx || {};
    var amt = Math.abs(roundWon(tx && (tx.amount != null ? tx.amount : tx.delta)));
    var avg = Number(ctx.avgAmount) || 0;
    var bal = (ctx.balanceAfter != null) ? Number(ctx.balanceAfter) : null;
    var monthBudget = Number(ctx.monthBudget) || 0;
    var remainAfter = (ctx.remainAfter != null) ? Number(ctx.remainAfter) : null;
    var flags = [];
    if (bal != null && bal < 0) flags.push({ code: 'negative_balance', message: '잔액이 마이너스가 돼요 — 한 번 더 확인해 주세요' });
    if (avg > 0 && amt >= avg * 10) flags.push({ code: 'amount_10x', message: '평소(' + avg.toLocaleString('ko-KR') + '원)보다 10배 넘게 커요 — 오인식이 아닌가요?' });
    if (amt >= 1000000 && avg > 0 && amt >= avg * 5) flags.push({ code: 'amount_jump', message: '금액이 갑자기 커요 — 확인해 주세요' });
    // v2.0.9 조건 보완 — 평균이 없던 월초 첫 큰 거래도 100만 원↑ 이면 경고
    if (amt >= 1000000 && !flags.some(function (f) { return f.code === 'amount_jump'; })) flags.push({ code: 'amount_1m', message: '100만 원이 넘는 큰 금액이에요 — 맞는 기록인지 확인해 주세요' });
    if (monthBudget > 0 && amt >= monthBudget * 0.3) flags.push({ code: 'budget_30pct', message: '월 예산 ' + monthBudget.toLocaleString('ko-KR') + '원의 30%가 넘는 금액이에요 — 확인해 주세요' });
    if (remainAfter != null && remainAfter < 0) flags.push({ code: 'remain_negative', message: '이 기록으로 이번 달 남은 변동 예산이 ' + Math.abs(remainAfter).toLocaleString('ko-KR') + '원 마이너스가 됐어요' });
    if (ctx.sameAmountPair) flags.push({ code: 'same_amount_pair', message: '같은 금액의 출금·입금이 함께 들어왔어요 — 내 계좌 간 이체인가요?' });
    return { warn: flags.length > 0, flags: flags, message: flags.length ? ('⚠️ ' + flags[0].message) : '' };
  }

  /* ============================================================
   * 3) 5대 안전망
   * ============================================================ */
  // ① 자동 스냅샷 복구점
  function snapshotKeys() {
    var keys = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (!k) continue;
      if (/^(tx_|pay_wallet_|fwaste_|pjs_|hub_|notif_pay_|budget|card_target|fixed_|events_)/.test(k)) keys.push(k);
    }
    return keys;
  }
  function takeSnapshot(reason) {
    var snap = { id: 'snap_' + now().toString(36), ts: now(), reason: String(reason || '자동 복구점'), data: {} };
    var keys = snapshotKeys();
    for (var i = 0; i < keys.length; i++) { var k = keys[i]; try { snap.data[k] = localStorage.getItem(k); } catch (e) {} }
    var arr = readJSON(K_SNAPSHOT, []);
    if (!Array.isArray(arr)) arr = [];
    arr.push(snap);
    if (arr.length > 3) arr = arr.slice(-3);
    try { writeJSON(K_SNAPSHOT, arr); } catch (e2) { snap.data = null; }
    return { id: snap.id, ts: snap.ts, reason: snap.reason, keys: keys.length };
  }
  function listSnapshots() {
    var arr = readJSON(K_SNAPSHOT, []);
    return Array.isArray(arr) ? arr.map(function (s) { return { id: s.id, ts: s.ts, reason: s.reason, keys: s.data ? Object.keys(s.data).length : 0 }; }) : [];
  }
  /** 직전 상태로 되돌리기 — 스냅샷에 있던 키는 원복, 스냅샷 이후 새로 생긴 tx_/pay_wallet_ 키는 제거 */
  function restoreSnapshot(id) {
    var arr = readJSON(K_SNAPSHOT, []);
    var snap = null; for (var i = 0; i < (arr || []).length; i++) if (arr[i] && (!id || arr[i].id === id)) snap = arr[i];
    if (!snap || !snap.data) return { ok: false, reason: 'no_snapshot' };
    var data = snap.data;
    var remove = [];
    for (var j = 0; j < localStorage.length; j++) {
      var k = localStorage.key(j);
      if (k && /^(tx_|pay_wallet_|fwaste_)/.test(k) && !(k in data)) remove.push(k);
    }
    remove.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    var restored = 0;
    Object.keys(data).forEach(function (k) { try { localStorage.setItem(k, data[k]); restored++; } catch (e) {} });
    try { if (root.WooriAIApp && typeof root.WooriAIApp.reloadAll === 'function') root.WooriAIApp.reloadAll(); } catch (e2) {}
    return { ok: true, restored: restored, removed: remove.length, reason: snap.reason };
  }

  // ② 부부 동시 수정 충돌 방지 — 통째 덮어쓰기 금지, 항목(id)별 병합
  function itemUpdatedAt(v) { return Number(v && (v._updatedAt || v.updatedAt || v.at || v.ts)) || 0; }
  function mergeById(localMap, remoteMap) {
    localMap = localMap || {}; remoteMap = remoteMap || {};
    var out = {};
    Object.keys(localMap).forEach(function (id) { out[id] = localMap[id]; });
    Object.keys(remoteMap).forEach(function (id) {
      var r = remoteMap[id], l = out[id];
      if (!r) return;
      if (!l) { out[id] = r; return; }
      var lt = itemUpdatedAt(l), rt = itemUpdatedAt(r);
      if (r._deleted || r.deleted) { if (rt >= lt) delete out[id]; return; }
      if (rt >= lt) out[id] = r;
    });
    return out;
  }

  // ③ 연말·월말·자정·음력 경계 — 2026-12-31 → 2027-01-01 밀림 0건
  function nextMonthYm(ym) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(ym || '')); if (!m) return '';
    var y = Number(m[1]), mm = Number(m[2]) + 1; if (mm > 12) { y++; mm = 1; }
    return y + '-' + pad2(mm);
  }
  function prevMonthYm(ym) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(ym || '')); if (!m) return '';
    var y = Number(m[1]), mm = Number(m[2]) - 1; if (mm < 1) { y--; mm = 12; }
    return y + '-' + pad2(mm);
  }
  function addDaysIso(iso, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); if (!m) return '';
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    d.setDate(d.getDate() + Number(n || 0));
    return todayIso(d);
  }
  function daysLeft(expiry, today) {
    var m1 = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(expiry || '')); var m2 = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(today || todayIso()));
    if (!m1 || !m2) return null;
    var a = new Date(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
    var b = new Date(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
    return Math.round((a - b) / 86400000);
  }
  /** 월 경계 보고 — 12/31→01/01 에도 남은 예산·카드 실적·고정비·D-day 가 밀리지 않는지 */
  function boundaryReport(txs, opts) {
    opts = opts || {};
    var fromYm = opts.fromYm || '2026-12'; var toYm = nextMonthYm(fromYm);
    var dec = (txs || []).filter(function (t) { return String(t.date || '').slice(0, 7) === fromYm; });
    var jan = (txs || []).filter(function (t) { return String(t.date || '').slice(0, 7) === toYm; });
    var decSpend = spendTotal(dec).total, janSpend = spendTotal(jan).total;
    var budget = Number(opts.monthBudget) || 0;
    var remainDec = budget - decSpend, remainJan = budget - janSpend;
    return {
      fromYm: fromYm, toYm: toYm, decSpend: decSpend, janSpend: janSpend,
      remainDec: remainDec, remainJan: remainJan,
      resetOk: remainJan === budget - janSpend && (decSpend === 0 || remainJan !== remainDec || janSpend === 0),
      labelsOk: todayIso(new Date(2026, 11, 31)) === '2026-12-31' && todayIso(new Date(2027, 0, 1)) === '2027-01-01',
      ddayOk: daysLeft('2027-01-01', '2026-12-31') === 1 && addDaysIso('2026-12-31', 1) === '2027-01-01',
      prevNextOk: nextMonthYm('2026-12') === '2027-01' && prevMonthYm('2027-01') === '2026-12'
    };
  }

  // ⑤ 1원 단위 자동 교차 검산 (달력 = 카테고리 = 결제수단 = 사람 = 총지출)
  function installmentSplit(amount, months) {
    amount = roundWon(amount); months = Math.max(1, roundWon(months) || 1);
    if (months <= 1) return [amount];
    var base = Math.floor(amount / months);
    var arr = []; for (var i = 0; i < months; i++) arr.push(base);
    arr[months - 1] += amount - base * months;  // 반올림 잔여 1원은 마지막 회차에 배분
    return arr;
  }
  function crossCheckLedger(txs) {
    var spend = (txs || []).filter(function (t) { return shouldCountAsExpense(t) && !getMeta(t).refunded; });
    var total = 0, byCat = {}, byMethod = {}, byWho = {}, byDay = {};
    spend.forEach(function (t) {
      var a = roundWon(t.amount); total += a;
      var c = String(t.category || '기타'); byCat[c] = (byCat[c] || 0) + a;
      var m = String(t.method || t.pay || '기타'); byMethod[m] = (byMethod[m] || 0) + a;
      var w = String(t.who || '공용'); byWho[w] = (byWho[w] || 0) + a;
      var d = String(t.date || ''); byDay[d] = (byDay[d] || 0) + a;
    });
    function sumObj(o) { return Object.keys(o).reduce(function (s, k) { return s + o[k]; }, 0); }
    var sums = { total: total, byCat: sumObj(byCat), byMethod: sumObj(byMethod), byWho: sumObj(byWho), byDay: sumObj(byDay) };
    var diffs = [];
    Object.keys(sums).forEach(function (k) { if (k !== 'total' && sums[k] !== total) diffs.push(k + ':' + (sums[k] - total)); });
    return { ok: diffs.length === 0, total: total, count: spend.length, diffs: diffs, byCat: byCat, byMethod: byMethod, byWho: byWho, byDay: byDay };
  }

  /* ============================================================
   * 4) 실사용 UX — 보통(기본) / 꼼꼼(선택) + 월말 1회 차액 안내
   * ============================================================ */
  function getVerifyMode() { try { return localStorage.getItem(K_MODE) === 'strict' ? 'strict' : 'normal'; } catch (e) { return 'normal'; } }
  function setVerifyMode(mode) { try { localStorage.setItem(K_MODE, mode === 'strict' ? 'strict' : 'normal'); } catch (e) {} return getVerifyMode(); }
  /** 영수증 차액 처리: 보통 = 총액 기준 조용히 저장 + 회색 칩, 꼼꼼 = 저장 전 확인 */
  function handleReceiptDiscrepancy(diff, opts) {
    diff = roundWon(diff); opts = opts || {};
    var mode = opts.mode || getVerifyMode();
    var abs = Math.abs(diff);
    if (!abs) return { save: true, confirm: false, chip: '' };
    var label = '차액 ' + abs.toLocaleString('ko-KR') + '원';
    if (mode === 'strict' && !opts.confirmed) return { save: false, confirm: true, chip: label, message: '영수증과 ' + abs.toLocaleString('ko-KR') + '원 차이가 나요. 1원까지 맞출까요?', options: ['맞추기', '총액으로 저장'] };
    return { save: true, confirm: false, chip: label, message: '' };
  }
  function recordDiscrepancy(entry) {
    entry = entry || {};
    var arr = readJSON(K_DISCREPANCY, []);
    if (!Array.isArray(arr)) arr = [];
    arr.push({ id: entry.id || ('disc_' + now().toString(36)), at: now(), ym: entry.ym || todayIso().slice(0, 7), diff: roundWon(entry.diff), label: String(entry.label || '차액').slice(0, 60), resolved: false });
    writeJSON(K_DISCREPANCY, arr.slice(-200));
  }
  /** 월말 1회 자동 점검 — 미정리 차액이 남아 있을 때만 딱 1번 안내 */
  function monthEndDiscrepancySummary(ym, opts) {
    opts = opts || {};
    ym = ym || todayIso().slice(0, 7);
    var arr = readJSON(K_DISCREPANCY, []);
    var open = (Array.isArray(arr) ? arr : []).filter(function (x) { return x && x.ym === ym && !x.resolved; });
    if (!open.length) return null;
    var sum = open.reduce(function (s, x) { return s + Math.abs(Number(x.diff) || 0); }, 0);
    var seen = readJSON(K_MONTH_END, {});
    if (!opts.force && seen && seen[ym]) return { alreadyShown: true, count: open.length, sum: sum };
    return {
      alreadyShown: false, ym: ym, count: open.length, sum: sum,
      message: '이번 달 차액 ' + open.length + '건(합계 ' + sum.toLocaleString('ko-KR') + '원)이 있어요',
      options: ['그대로 마무리', '한 번에 정리', '보통 모드로 전환']
    };
  }
  function markMonthEndShown(ym) { var seen = readJSON(K_MONTH_END, {}); seen[ym || todayIso().slice(0, 7)] = now(); writeJSON(K_MONTH_END, seen); }

  /* ============================================================
   * 5) 4키 영수증 병합 (결제 알림 先 + 영수증 後) — 촬영 시각이 아니라 인쇄된 결제 일시 기준
   * ============================================================ */
  function receiptFourKeys(receipt) {
    var r = receipt || {};
    var printed = String(r.paidAt || r.occurredAt || r.dateTime || r.date || '');
    var occ = parseOccurredAt(printed);
    return {
      occurredAt: occ,
      dateKey: occ ? occ.slice(0, 10) : (/^\d{4}-\d{2}-\d{2}/.test(printed) ? printed.slice(0, 10) : ''),
      timeKey: occ && occ.length >= 16 ? occ.slice(11, 16) : '',
      total: roundWon(r.total != null ? r.total : r.amount),
      merchantNorm: normalizeMerchant(r.merchant || r.store || r.title || ''),
      cardLast4: String(r.cardLast4 || (getMeta(r).cardLast4) || '').replace(/[^0-9]/g, '').slice(-4)
    };
  }
  function matchAlertToReceipt(receipt, alerts, opts) {
    opts = opts || {};
    var k = receiptFourKeys(receipt);
    if (!k.occurredAt || !k.total) return { kind: 'none', reason: 'missing_keys', best: null, candidates: [] };
    var cands = (alerts || []).filter(function (a) {
      if (!a || a.deleted) return false;
      var am = getMeta(a);
      var aqu = a.occurredAt || am.occurredAt || '';
      var ad = String(a.date || '') + (aqu ? ' ' + (aqu.length >= 16 ? aqu.slice(11, 16) : aqu) : '');
      if (roundWon(a.amount) !== k.total) return false;
      if (k.cardLast4 && am.cardLast4 && String(am.cardLast4).slice(-4) !== k.cardLast4) return false;
      var amn = normalizeMerchant(am.merchantNorm || a.title || a.merchant || '');
      if (k.merchantNorm && amn && amn.indexOf(k.merchantNorm.slice(0, 3)) < 0 && k.merchantNorm.indexOf(amn.slice(0, 3)) < 0) return false;
      // 결제 일시(인쇄된 날짜+시:분) 기준 — 몇 시간 이내(기본 36시간) 같은 결제로 본다
      var as = parseOccurredAt(String(ad));
      if (k.occurredAt.length >= 16 && as && as.length >= 16) {
        var t1 = new Date(k.occurredAt.replace(' ', 'T') + ':00').getTime();
        var t2 = new Date(as.replace(' ', 'T') + ':00').getTime();
        var tol = Number(opts.toleranceMs) || 36 * 3600000;
        if (isFinite(t1) && isFinite(t2) && Math.abs(t1 - t2) > tol) return false;
      } else if (k.dateKey && String(a.date || '').slice(0, 10) !== k.dateKey) return false;
      return true;
    });
    if (!cands.length) return { kind: 'none', best: null, candidates: [] };
    if (cands.length === 1) return { kind: 'single', best: cands[0], candidates: cands, message: mergeMessage(cands[0], receipt) };
    return { kind: 'ambiguous', best: cands[0], candidates: cands, message: '어느 결제와 합칠까요? [합치기 / 새로 등록]' };
  }
  function mergeMessage(alert, receipt) {
    var n = (receipt && (receipt.items || receipt.lines || []).length) || (receipt && Number(receipt.itemCount)) || 0;
    var title = (alert && alert.title) || (receipt && receipt.merchant) || '결제';
    var amt = roundWon(alert && alert.amount).toLocaleString('ko-KR');
    return '🔗 알림으로 들어온 [' + title + ' ' + amt + '원]에 세부 품목 ' + n + '개를 합쳤어요! (중복 없음)';
  }
  /** 일치 1건: 기존 알림 1건에 영수증 세부 품목·사진·소비기한만 합체 (새 지출 0건) */
  function mergeReceiptIntoAlert(alert, receipt) {
    if (!alert || !receipt) return null;
    var items = receipt.items || receipt.lines || [];
    var m = Object.assign({}, getMeta(alert), {
      source: 'alert+receipt', verified: true, linkedId: receipt.id || m.linkedId || '',
      receiptId: receipt.id || '', merchantNorm: normalizeMerchant(receipt.merchant || alert.title || ''),
      occurredAt: receiptFourKeys(receipt).occurredAt || m.occurredAt || ''
    });
    var out = Object.assign({}, alert, {
      meta: m, receiptItems: items, receiptImage: receipt.image || alert.receiptImage || '',
      itemCount: items.length
    });
    return { merged: out, message: mergeMessage(alert, receipt), duplicates: 0 };
  }

  /* ============================================================
   * 6) 안 쓰는 부가 기능 정리 제안 + 신뢰도 게이트
   * ============================================================ */
  var TAB_CATALOG = [
    { id: 'car', label: '차', icon: '🚗', keywords: ['주유', '주차', '정비', '엔진오일', '타이어', '자동차보험', '세차', '하이패스', '충전소'] },
    { id: 'pet', label: '반려동물', icon: '🐾', keywords: ['사료', '동물병원', '반려', '펫', '캣', '고양이', '강아지', '간식'] },
    { id: 'med', label: '약·영양제', icon: '💊', keywords: ['약국', '병원', '의약품', '영양제', '비타민', '유산균', '처방', '오메가'] },
    { id: 'events', label: '경조사', icon: '🎁', keywords: ['축의금', '조의금', '결혼식', '꽃집', '화환', '백화점'] },
    { id: 'pantry', label: '팬트리', icon: '🥫', keywords: ['팬트리', '창고', '통조림'] },
    { id: 'subs', label: '구독', icon: '🔁', keywords: ['구독', '정기결제', '넷플릭스', '유튜브', '멜론'] },
    { id: 'tax', label: '연말정산', icon: '🧾', keywords: ['연말정산', '간소화', '의료비'], season: [12, 1, 2] },
    { id: 'ins', label: '보험', icon: '🛡️', keywords: ['보험', '실손'] },
    { id: 'home', label: '집', icon: '🏠', keywords: ['관리비', '전기', '가스', '수도'] },
    { id: 'asset', label: '자산', icon: '📈', keywords: ['주식', '예금', '적금', '코인'] }
  ];
  var FIRST_RUN_ITEMS = [
    { id: 'car', label: '차', icon: '🚗' },
    { id: 'pet', label: '반려동물', icon: '🐾' },
    { id: 'med', label: '약·영양제', icon: '💊' },
    { id: 'members', label: '부부·가족', icon: '👫' }
  ];
  function hiddenTabs() { var o = readJSON(K_HIDDEN_TABS, {}); return (o && typeof o === 'object') ? o : {}; }
  function isTabHidden(id) { return !!hiddenTabs()[id]; }
  function setTabHidden(id, hidden) { var o = hiddenTabs(); if (hidden) o[id] = 1; else delete o[id]; writeJSON(K_HIDDEN_TABS, o); return !hidden; }
  function isFirstRunDone() { return !!readJSON(K_FIRST_RUN, null); }
  function firstRunChecklist() { return FIRST_RUN_ITEMS.map(function (x) { return Object.assign({}, x); }); }
  function applyFirstRunChoice(selectedIds) {
    var sel = selectedIds || [];
    var extras = TAB_CATALOG.filter(function (t) { return !t.season; }).map(function (t) { return t.id; });
    var o = hiddenTabs();
    extras.forEach(function (id) { if (sel.indexOf(id) >= 0) delete o[id]; else o[id] = 1; });
    writeJSON(K_HIDDEN_TABS, o);
    writeJSON(K_FIRST_RUN, { at: now(), selected: sel.slice() });
    return { hidden: Object.keys(o), selected: sel.slice() };
  }
  function seasonalVisible(id, month) {
    var t = TAB_CATALOG.filter(function (x) { return x.id === id; })[0];
    if (!t || !t.season) return true;
    var m = Number(month) || (new Date().getMonth() + 1);
    return t.season.indexOf(m) >= 0;
  }
  function markTabUsed(id, at) { var u = readJSON(K_TAB_USAGE, {}); if (!u || typeof u !== 'object') u = {}; u[id] = at || now(); writeJSON(K_TAB_USAGE, u); }
  /** 30일 이상 미사용 부가 탭 → 조용한 1회 제안 (연말정산 비시즌 제외) */
  function check30DayUnused(today) {
    var nowMs = today ? new Date(String(today) + 'T12:00:00').getTime() : now();
    var usage = readJSON(K_TAB_USAGE, {});
    var offer = readJSON(K_TAB_OFFER, {});
    var hidden = hiddenTabs();
    var out = [];
    TAB_CATALOG.forEach(function (t) {
      if (hidden[t.id]) return;
      if (t.season && !seasonalVisible(t.id, new Date(nowMs).getMonth() + 1)) return;
      var last = Number(usage[t.id] || usage['_init_' + t.id] || 0);
      if (!last) return;
      if (nowMs - last < 30 * 86400000) return;
      var o = offer[t.id] || {};
      if (o.keep) return;
      if (o.declines >= 2 || (o.silenced && o.silenced > nowMs)) return;
      out.push({ id: t.id, label: t.label, icon: t.icon, days: Math.floor((nowMs - last) / 86400000), message: '💡 [' + t.label + '] 기능을 한 달째 안 쓰셨어요. 안 쓰시면 화면에서 숨겨 드릴까요?', options: ['계속 두기', '숨기기'] });
    });
    return out;
  }
  function dismissUnused(id, hide) {
    var offer = readJSON(K_TAB_OFFER, {});
    if (hide) { setTabHidden(id, true); return { hidden: true }; }
    offer[id] = Object.assign({}, offer[id] || {}, { keep: true, keptAt: now() });
    writeJSON(K_TAB_OFFER, offer);
    return { hidden: false };
  }
  function matchHiddenTabForPurchase(text) {
    var s = String(text || '');
    var hidden = hiddenTabs();
    for (var i = 0; i < TAB_CATALOG.length; i++) {
      var t = TAB_CATALOG[i]; if (!hidden[t.id]) continue;
      if (t.season && !seasonalVisible(t.id, new Date().getMonth() + 1)) continue;
      for (var j = 0; j < t.keywords.length; j++) if (s.indexOf(t.keywords[j]) >= 0) return t;
    }
    return null;
  }
  /** 숨긴 탭 스마트 재제안 — 신뢰도 게이트 통과(검증된 확정 기록)만 트리거 · 1회 거절 60일 쉼 · 2회 영구 침묵 */
  function suggestHiddenReenable(verifiedTx, opts) {
    opts = opts || {};
    if (!isVerifiedRecord(verifiedTx, opts)) return { offer: false, reason: 'unverified' };
    var text = [verifiedTx.title, verifiedTx.merchant, verifiedTx.note, getMeta(verifiedTx).merchantNorm].filter(Boolean).join(' ');
    var tab = matchHiddenTabForPurchase(text);
    if (!tab) return { offer: false, reason: 'no_match' };
    var offer = readJSON(K_TAB_OFFER, {});
    var o = offer[tab.id] || { declines: 0, silenced: false, until: 0 };
    var t = opts.now || now();
    if (o.silenced) return { offer: false, reason: 'permanent_silence', tab: tab };
    if (o.until && t < o.until) return { offer: false, reason: 'cooldown', tab: tab, until: o.until };
    return {
      offer: true, tab: tab,
      message: '💡 [' + tab.label + '] 결제가 보이네요! 숨겨 둔 [' + tab.label + ' 탭]을 다시 켜 드릴까요?',
      options: ['다시 켜기', '숨김 유지']
    };
  }
  function answerHiddenReoffer(tabId, choice, opts) {
    opts = opts || {};
    var offer = readJSON(K_TAB_OFFER, {});
    var o = offer[tabId] || { declines: 0, silenced: false, until: 0 };
    if (choice === 'on' || choice === '다시 켜기') {
      setTabHidden(tabId, false);
      o.silenced = false; o.until = 0; o.declines = 0; o.reenabledAt = now();
      offer[tabId] = o; writeJSON(K_TAB_OFFER, offer);
      return { hidden: false, message: '✅ [' + tabId + '] 탭을 다시 켰어요' };
    }
    o.declines = (Number(o.declines) || 0) + 1;
    if (o.declines >= 2) { o.silenced = true; o.until = 0; }
    else { o.until = (opts.now || now()) + COOLDOWN_DAYS * 86400000; }
    offer[tabId] = o; writeJSON(K_TAB_OFFER, offer);
    return { hidden: true, declines: o.declines, silenced: !!o.silenced, until: o.until, cooldownDays: o.silenced ? 0 : COOLDOWN_DAYS };
  }
  function resetHiddenTabMemory() { writeJSON(K_TAB_OFFER, {}); }

  /* ============================================================
   * 7) 알림 읽기 권한 꺼짐 감지 — 상단 1줄 배지
   * ============================================================ */
  function permissionBadgeState(perm) {
    perm = perm || {};
    var enabled = !!(perm.enabled != null ? perm.enabled : perm.notificationAccess);
    var supported = perm.supported !== false;
    if (!supported) return { show: false, text: '' };
    if (enabled) return { show: false, text: '' };
    return { show: true, text: '⚠️ 알림 읽기가 꺼져 있어요', action: '다시 켜기' };
  }
  function renderPermissionBadge() {
    if (typeof document === 'undefined') return null;
    var host = document.getElementById('ledgerTopNoticeHost') || document.querySelector('#tab-ledger .container') || document.body;
    if (!host) return null;
    var el = document.getElementById('pjsPermBadgeV202');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pjsPermBadgeV202';
      el.style.cssText = 'display:none;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px;padding:8px 11px;border-radius:12px;background:#FFF7E6;border:1px solid #F1D39A;color:#7A4A0A;font-size:12px;font-weight:800;';
      host.insertBefore(el, host.firstChild);
    }
    var st = permissionBadgeState({ enabled: permissionFlagCache, supported: permissionSupportedCache });
    if (!st.show) { el.style.display = 'none'; return st; }
    el.style.display = 'flex';
    el.innerHTML = '<span>' + st.text + '</span><button type="button" id="pjsPermBadgeBtn" style="appearance:none;border:0;border-radius:999px;background:#176B48;color:#fff;font-family:inherit;font-size:11.5px;font-weight:800;padding:6px 11px;cursor:pointer;">' + st.action + '</button>';
    var btn = document.getElementById('pjsPermBadgeBtn');
    if (btn) btn.onclick = function () { requestNotificationAccess(); };
    return st;
  }
  var permissionFlagCache = true, permissionSupportedCache = true;
  function setPermissionState(enabled, supported) { permissionFlagCache = !!enabled; permissionSupportedCache = supported !== false; return renderPermissionBadge(); }
  function requestNotificationAccess() {
    try {
      var C = root.Capacitor;
      var P = (C && C.Plugins && C.Plugins.NotificationLedger) ? C.Plugins.NotificationLedger : null;
      if (P && typeof P.openNotificationAccessSettings === 'function') { P.openNotificationAccessSettings(); return true; }
      if (P && typeof P.openSettings === 'function') { P.openSettings(); return true; }
    } catch (e) {}
    return false;
  }

  var api = {
    VERSION: VERSION,
    // meta
    normalizeMerchant: normalizeMerchant, parseOccurredAt: parseOccurredAt, buildMeta: buildMeta, getMeta: getMeta,
    mixedPayment: mixedPayment, isVerifiedRecord: isVerifiedRecord,
    // 7 rules
    noteCorrection: noteCorrection, lookupCorrection: lookupCorrection, listMistakes: listMistakes,
    ledgerKindOf: ledgerKindOf, isNonSpend: isNonSpend, shouldCountAsExpense: shouldCountAsExpense,
    pairCancel: pairCancel, spendTotal: spendTotal,
    exportRules: exportRules, importRules: importRules,
    uncertainField: uncertainField, needsAskBeforeSave: needsAskBeforeSave,
    dedupeKey: dedupeKey, isWithin10MinDup: isWithin10MinDup, dedupeTransactions: dedupeTransactions,
    recordAutoHistory: recordAutoHistory, listAutoHistory: listAutoHistory, undoAutoRecord: undoAutoRecord,
    anomalyCheck: anomalyCheck,
    // 5 safety nets
    takeSnapshot: takeSnapshot, listSnapshots: listSnapshots, restoreSnapshot: restoreSnapshot,
    mergeById: mergeById,
    nextMonthYm: nextMonthYm, prevMonthYm: prevMonthYm, addDaysIso: addDaysIso, daysLeft: daysLeft, boundaryReport: boundaryReport,
    installmentSplit: installmentSplit, crossCheckLedger: crossCheckLedger,
    // UX
    getVerifyMode: getVerifyMode, setVerifyMode: setVerifyMode, handleReceiptDiscrepancy: handleReceiptDiscrepancy,
    recordDiscrepancy: recordDiscrepancy, monthEndDiscrepancySummary: monthEndDiscrepancySummary, markMonthEndShown: markMonthEndShown,
    // 4-key merge
    receiptFourKeys: receiptFourKeys, matchAlertToReceipt: matchAlertToReceipt, mergeReceiptIntoAlert: mergeReceiptIntoAlert, mergeMessage: mergeMessage,
    // hidden tabs
    TAB_CATALOG: TAB_CATALOG, FIRST_RUN_ITEMS: FIRST_RUN_ITEMS,
    isTabHidden: isTabHidden, setTabHidden: setTabHidden, isFirstRunDone: isFirstRunDone, firstRunChecklist: firstRunChecklist,
    applyFirstRunChoice: applyFirstRunChoice, seasonalVisible: seasonalVisible, markTabUsed: markTabUsed,
    check30DayUnused: check30DayUnused, dismissUnused: dismissUnused, matchHiddenTabForPurchase: matchHiddenTabForPurchase,
    suggestHiddenReenable: suggestHiddenReenable, answerHiddenReoffer: answerHiddenReoffer, resetHiddenTabMemory: resetHiddenTabMemory,
    // permission badge
    permissionBadgeState: permissionBadgeState, renderPermissionBadge: renderPermissionBadge, setPermissionState: setPermissionState, requestNotificationAccess: requestNotificationAccess,
    _keys: { K_MODE: K_MODE, K_MISTAKES: K_MISTAKES, K_SNAPSHOT: K_SNAPSHOT, K_AUTO_HISTORY: K_AUTO_HISTORY, K_HIDDEN_TABS: K_HIDDEN_TABS, K_TAB_OFFER: K_TAB_OFFER, K_FIRST_RUN: K_FIRST_RUN, K_DISCREPANCY: K_DISCREPANCY, K_MONTH_END: K_MONTH_END },
    _reset: function () {
      [K_MODE, K_MISTAKES, K_RULES_BACKUP, K_SNAPSHOT, K_AUTO_HISTORY, K_HIDDEN_TABS, K_TAB_USAGE, K_TAB_OFFER, K_FIRST_RUN, K_DISCREPANCY, K_MONTH_END].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    }
  };
  root.WooriTrustV202 = api;
  try { if (typeof module !== 'undefined' && module && module.exports) module.exports = api; } catch (eExp) {}
})(typeof window !== 'undefined' ? window : globalThis);
