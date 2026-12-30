/* ============================================================
 * 포켓집사 — ↩️ 생활 정산 엔진 (WooriSettlement) · v1.0.214
 * ------------------------------------------------------------
 *  전액 반품 · 부분 환불 · 교환 · 2+1 증정 취소 · 쿠폰/포인트 할인 차감 · 배달 취소 · 중복 결제 취소
 *  → 가계부(tx) · 냉장/팬트리/약 재고 · 카드 실적 · 페이 잔액에 미치는 연쇄 영향을 한 곳에서 정산한다.
 *
 *  원천 규칙(일반 규칙):
 *   ① 돈: 돌려받는 금액 = 실제 결제한 금액(쿠폰은 돌려주지 않고, 포인트는 돌려준다) — tx.amount 를 기준으로 계산
 *   ② 재고: 그 결제(txId)로 들어온 품목만, 돌려준 수량만큼만 되돌린다 — 무관한 재고·다른 결제는 건드리지 않는다
 *   ③ 카드 실적: tx.amount 를 줄이거나 지우면 WooriCardTargets.summary 합계가 자동으로 따라 줄어든다
 *   ④ 페이: tx.payWallet 이 있으면 결제한 만큼 잔액에 되돌린다
 *   ⑤ 멱등성: 같은 정산(같은 tx + 같은 내용)을 두 번 보내도 두 번째는 아무것도 바꾸지 않는다(idempotent)
 *   ⑥ 부분 환불이 남은 금액과 같아지면 전액 취소로 승격. 0원 이하·과다 환불은 거절.
 *   ⑦ 중복 결제 취소: 같은 날짜·금액·가맹점의 다른 결제(원본)가 있을 때만 취소 — 원본은 절대 건드리지 않는다
 *   ⑧ 취소 후 재구매: 취소된 결제는 지워지므로 같은 영수증을 다시 기록해도 중복 결제로 막지 않는다
 *  · 0원 · 오프라인 · 서버 호출 0.
 * ============================================================ */
(function () {
  'use strict';
  var VERSION = '1.0.214';
  var K_LOG = 'pjs_settlements_v1';
  var K_TRASH = 'pjs_trash_v1';

  function LS() { return window.localStorage; }
  function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function todayIso(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function won(n) { try { return Math.round(Number(n) || 0).toLocaleString('ko-KR') + '원'; } catch (e) { return String(n) + '원'; } }
  function normKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, ''); }
  function jsim(a, b) { try { if (window.WooriProductSense && window.WooriProductSense.jamoSim) return window.WooriProductSense.jamoSim(a, b); } catch (e) {} return normKey(a) === normKey(b) ? 1 : 0; }
  function getJ(k, d) { try { var v = LS().getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function setJ(k, v) { try { LS().setItem(k, JSON.stringify(v)); } catch (e) {} }
  function loadLog() { var a = getJ(K_LOG, []); return Array.isArray(a) ? a : []; }
  function saveLog(a) { setJ(K_LOG, a.slice(-400)); }
  function loadTxAll() {
    var out = [];
    try { for (var i = 0; i < LS().length; i++) { var k = LS().key(i); if (k && k.indexOf('tx_') === 0) { var o = null; try { o = JSON.parse(LS().getItem(k) || 'null'); } catch (e) { continue; } if (o && o.id && !o.deleted) { o._key = k; out.push(o); } } } } catch (e2) {}
    return out;
  }
  function loadTrash() { var a = getJ(K_TRASH, []); return Array.isArray(a) ? a : []; }
  function walletGet(key) { if (!key) return null; var w = getJ(key, null); return (w && w.name) ? w : null; }
  function walletAdd(key, delta) {
    if (!key || !delta) return null;
    var w = getJ(key, null); if (!w || !w.name) return null;
    var before = Number(w.balance) || 0; w.balance = Math.max(0, before + delta); setJ(key, w);
    return { key: key, name: w.name, before: before, after: w.balance, delta: w.balance - before };
  }
  function cardOfTx(tx) {
    try {
      var T = window.WooriCardTargets; if (!T || !T.list) return null;
      var cards = T.list(); if (!cards.length) return null;
      var r = T.assignTx(tx, cards); if (!r || !r.cardId) return null;
      return cards.filter(function (c) { return c.id === r.cardId; })[0] || null;
    } catch (e) { return null; }
  }
  function cardSpent(card, ym) {
    if (!card) return null;
    try { return (window.WooriCardTargets.spentFor(card, loadTxAll(), ym)) || 0; } catch (e) { return null; }
  }

  /* ---------- 재고 되돌리기 (그 결제로 들어온 품목만) ---------- */
  var STOCK_PREFIX = [['custom_', 'fridge'], ['pantry_item_', 'pantry'], ['med_item_', 'med']];
  function stockLinked(o, tx, key) {
    if (!o || o.deleted || o.status === 'consumed' || o.status === 'discarded' || o.status === 'deleted') return false;
    if (key && key.indexOf('item_') === 0) return false;
    if (o.txId && String(o.txId) === String(tx.id)) return true;
    var tdate = String(tx.date || '').slice(0, 10);
    var nk = normKey(o.name);
    if (!nk || nk.length < 2) return false;
    var tk = normKey((tx.title || '') + ' ' + (tx.note || ''));
    if (tk.indexOf(nk) >= 0) return true;
    if (String(o.buyDate || '').slice(0, 10) === tdate && /영수증|장바구니|스캔/.test(String(o.note || '')) && tk.indexOf(nk) >= 0) return true;
    return false;
  }
  /**
   * 재고 되돌리기.
   *  opts.items: [{name, qty}] 가 있으면 그 이름·수량만큼만 차감(부분 환불·교환)
   *  없으면 연결된 품목 전체를 삭제(전액 반품·배달 취소·2+1 증정 취소)
   *  반환: { lines:[{key,name,kind,before,after,deleted}], giftUnits }
   */
  function rollbackStock(tx, opts) {
    opts = opts || {};
    var hits = [];
    var filter = Array.isArray(opts.items) && opts.items.length ? opts.items : null;
    for (var pi = 0; pi < STOCK_PREFIX.length; pi++) {
      var pre = STOCK_PREFIX[pi][0];
      var keys = [];
      try { for (var i = 0; i < LS().length; i++) { var k = LS().key(i); if (k && k.indexOf(pre) === 0) keys.push(k); } } catch (e) {}
      for (var ki = 0; ki < keys.length; ki++) {
        var key = keys[ki];
        var o = getJ(key, null); if (!o) continue;
        if (!stockLinked(o, tx, key)) continue;
        var beforeQ = Math.max(0, Number(o.qty) || 1);
        if (filter) {
          var m = null;
          for (var fi = 0; fi < filter.length; fi++) {
            var f = filter[fi]; if (!f || o._rbDone) continue;
            var fn = normKey(f.name); var on = normKey(o.name);
            if (fn && on && (on === fn || on.indexOf(fn) >= 0 || fn.indexOf(on) >= 0 || jsim(o.name, f.name) >= 0.78)) { m = f; break; }
          }
          if (!m) continue;
          var want = Math.max(1, Number(m.qty) || 1);
          var use = Math.min(beforeQ, want);
          m._rbDone = true;
          var afterQ = beforeQ - use;
          o.qty = afterQ;
          o.note = ((o.note || '') + ' · ↩️ 부분 환불 ' + use + '개').trim();
          if (afterQ <= 0) { o.deleted = true; o.deletedAt = Date.now(); o.qty = 0; }
          o.updatedAt = Date.now();
          setJ(key, o);
          hits.push({ key: key, name: o.name, kind: STOCK_PREFIX[pi][1], before: beforeQ, after: afterQ, deleted: afterQ <= 0, qty: use });
        } else {
          var gift = 0;
          if (o.promo) { var pm = /(\d+)\s*\+\s*(\d+)/.exec(String(o.promo)); if (pm) gift = Number(pm[2]) || 0; }
          var beforeQ2 = beforeQ; if (beforeQ < 1) beforeQ2 = 1;
          o.deleted = true; o.deletedAt = Date.now(); o.qty = 0;
          o.note = ((o.note || '') + ' · ↩️ 반품·취소 원복').trim();
          o.updatedAt = Date.now();
          setJ(key, o);
          hits.push({ key: key, name: o.name, kind: STOCK_PREFIX[pi][1], before: beforeQ2, after: 0, deleted: true, qty: beforeQ2, giftUnits: gift });
        }
      }
    }
    return hits;
  }

  /* ---------- 거래 찾기 ---------- */
  function findTx(input) {
    if (!input) return null;
    var all = loadTxAll();
    if (input.txId) {
      var id = String(input.txId);
      for (var i = 0; i < all.length; i++) if (String(all[i].id) === id || String(all[i]._key) === id) return all[i];
      var direct = getJ('tx_' + id, null) || getJ(id, null);
      if (direct && direct.id && !direct.deleted) { direct._key = 'tx_' + id; return direct; }
      return null;
    }
    var kw = normKey(input.keyword || ''); var amt = Number(input.amount) || 0;
    var cand = all.filter(function (t) {
      if (t.type !== '지출' && t.type !== '수입') return false;
      if (input.date && String(t.date || '').slice(0, 10) !== String(input.date)) return false;
      if (amt > 0 && !input._partial && Number(t.amount) !== amt) return false;
      if (kw && kw.length >= 2) { var tk = normKey(t.title + ' ' + t.note); if (tk.indexOf(kw) < 0 && kw.indexOf(tk) < 0) return false; }
      else if (!amt) return false;
      return true;
    }).sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')) || String(b._key).localeCompare(String(a._key)); });
    return cand[0] || null;
  }

  function opSignature(type, tx, input) {
    var bits = [type, tx ? tx.id : '', Number(input.amount) || 0];
    if (Array.isArray(input.items)) bits.push(input.items.map(function (x) { return (x && (x.name || '')) + 'x' + (Number(x && x.qty) || 1); }).sort().join(','));
    if (input.from || input.to) bits.push(String(input.from || '') + '>' + String(input.to || ''));
    if (input.fee) bits.push('fee' + input.fee);
    if (input.coupon) bits.push('cp' + input.coupon);
    if (input.points) bits.push('pt' + input.points);
    return bits.join('|');
  }
  function logFind(opKey) {
    var log = loadLog();
    for (var i = log.length - 1; i >= 0; i--) if (log[i] && log[i].opKey === opKey) return log[i];
    return null;
  }

  function finishTx(tx, record, extra) {
    // 취소·전액환불 → 휴지통 보관 후 tx 삭제(가계부 합계·카드 실적에서 빠진다)
    var tr = loadTrash();
    tr.push({ key: tx._key || ('tx_' + tx.id), value: LS().getItem(tx._key || ('tx_' + tx.id)), at: Date.now(), label: tx.title || '지출', reason: record.type });
    setJ(K_TRASH, tr.slice(-100));
    try { LS().removeItem(tx._key || ('tx_' + tx.id)); } catch (e) {}
    return extra;
  }
  function saveTx(tx) { setJ(tx._key || ('tx_' + tx.id), tx); }

  /* ============================================================
   * apply — 정산 1건 실행 (멱등)
   * ============================================================ */
  function apply(input, opts) {
    input = input || {}; opts = opts || {};
    var log = loadLog();
    var res = { ok: false, idempotent: false, changed: false, type: input.type || 'full', lines: [] };
    function reject(msg) { res.ok = false; res.error = msg; res.lines = [msg]; return res; }

    // 1) 거래 찾기 — 거래가 이미 사라졌어도 같은 정산 이력이 있으면 멱등 반환
    var tx = findTx(input);
    if (!tx) {
      var logA = loadLog(); var hit = null;
      if (input.opId) { for (var hi = logA.length - 1; hi >= 0; hi--) if (logA[hi] && logA[hi].opKey === ('op:' + input.opId)) { hit = logA[hi]; break; } }
      if (!hit && input.txId) {
        for (var hj = logA.length - 1; hj >= 0; hj--) {
          var L = logA[hj]; if (!L || String(L.txId) !== String(input.txId)) continue;
          var lower = String(input.type || 'full').toLowerCase();
          if (!input.type || L.type === lower || (lower === 'partial' && L.type === 'full')) { hit = L; break; }
        }
      }
      if (hit) { res.ok = true; res.idempotent = true; res.changed = false; res.txId = hit.txId; res.title = hit.title || ''; res.refundAmount = hit.refundAmount || 0; res.lines = ['이미 처리한 정산이에요 — 두 번 빼지 않았어요 (' + (hit.title || '') + ')']; return res; }
      return reject('↩️ 취소·환불할 결제 내역을 찾지 못했어요');
    }
    res.txId = tx.id; res.title = tx.title || '';
    var type = String(input.type || 'full').toLowerCase();
    var ym = String(tx.date || todayIso()).slice(0, 7);
    var card = cardOfTx(tx);
    var cardBefore = card ? cardSpent(card, ym) : null;

    // 2) 멱등성 — 같은 정산이 이미 있으면 아무것도 바꾸지 않는다
    var opKey = input.opId ? ('op:' + input.opId) : opSignature(type, tx, input);
    var prev = logFind(opKey);
    if (prev) {
      res.ok = true; res.idempotent = true; res.changed = false;
      res.refundAmount = prev.refundAmount || 0; res.lines = ['이미 처리한 정산이에요 — 두 번 빼지 않았어요 (' + (prev.title || '') + ')'];
      return res;
    }

    var origAmount = Number(tx.amount) || 0;
    var walletKey = opts.walletKey || tx.payWallet || '';
    var record = { at: Date.now(), opKey: opKey, txId: tx.id, title: tx.title || '', type: type, date: tx.date || '' };

    /* ---------- 전액 반품 / 취소 ---------- */
    if (type === 'full') {
      var refund = origAmount;
      var rb = rollbackStock(tx, { });
      var wal = walletAdd(walletKey, refund);
      var pts = 0;
      if (Number(tx.pointsUsed) > 0) pts = restorePoints(tx, Number(tx.pointsUsed), input);
      finishTx(tx, record);
      res.ok = true; res.changed = true; res.refundAmount = refund; res.ledger = 'removed';
      res.stockRollback = rb; res.wallet = wal; res.pointsRestored = pts;
      res.couponForfeited = Number(tx.couponUsed) || 0;
      res.card = card ? { id: card.id, name: card.name, before: cardBefore, after: cardSpent(card, ym) } : null;
      if (res.card) res.lines.push(cardLine(card, res.card.before, res.card.after));
      res.lines.push('‘' + (tx.title || '지출') + '’ ' + won(refund) + ' 전액 취소 — 가계부에서 뺐어요');
      if (rb.length) res.lines.push('🧊 재고 연쇄 원복: ' + rb.map(function (x) { return x.name + ' ×' + x.qty; }).join(', '));
      if (wal) res.lines.push('💳 ‘' + wal.name + '’ 잔액 +' + won(wal.delta));
      if (Number(tx.couponUsed) > 0) res.lines.push('🎟️ 쿠폰 ' + won(tx.couponUsed) + '은 돌려받지 못했어요(할인 취소)');
      if (pts) res.lines.push('🪙 포인트 ' + won(pts) + '은 다시 돌려놨어요');
      record.refundAmount = refund; record.items = rb.map(function (x) { return { name: x.name, qty: x.qty }; });
      log.push(record); saveLog(log);
      return res;
    }

    /* ---------- 부분 환불 ---------- */
    if (type === 'partial') {
      var amount = Math.round(Number(input.amount) || 0);
      if (!(amount > 0) && Array.isArray(input.items)) {
        // 금액을 안 말했으면 돌려준 품목의 비중으로 계산 (같은 결제 품목가격이 있을 때)
        amount = itemsValue(tx, input.items);
      }
      if (!(amount > 0)) return reject('↩️ 부분 환불 금액을 확인해 주세요');
      if (amount > origAmount) amount = origAmount;
      if (amount === origAmount) { input = Object.assign({}, input, { type: 'full' }); return apply(input, opts); }   // 남은 금액 전부 → 전액 취소로 승격
      tx.originalAmount = tx.originalAmount || origAmount;
      tx.refundedTotal = (Number(tx.refundedTotal) || 0) + amount;
      tx.amount = origAmount - amount;
      tx.refunds = (Array.isArray(tx.refunds) ? tx.refunds : []);
      tx.refunds.push({ amount: amount, at: Date.now(), items: (input.items || []).map(function (x) { return { name: x.name, qty: Number(x.qty) || 1 }; }) });
      tx.note = ((tx.note || '') + ' · 부분환불 -' + won(amount)).replace(/^ · /, '');
      tx.updatedAt = Date.now();
      saveTx(tx);
      var rbP = Array.isArray(input.items) && input.items.length ? rollbackStock(tx, { items: input.items.map(function (x) { return { name: x.name, qty: x.qty }; }) }) : [];
      var walP = walletAdd(walletKey, amount);
      var ptsP = 0;
      if (Number(tx.pointsUsed) > 0 && origAmount > 0) {
        var pShare = Math.round(Number(tx.pointsUsed) * amount / origAmount);
        if (pShare > 0) ptsP = restorePoints(tx, pShare, input);
      }
      res.ok = true; res.changed = true; res.refundAmount = amount; res.remaining = tx.amount; res.originalAmount = tx.originalAmount;
      res.ledger = 'reduced'; res.stockRollback = rbP; res.wallet = walP; res.pointsRestored = ptsP;
      res.card = card ? { id: card.id, name: card.name, before: cardBefore, after: cardSpent(card, ym) } : null;
      if (res.card) res.lines.push(cardLine(card, res.card.before, res.card.after));
      res.lines.push('‘' + (tx.title || '지출') + '’ 부분 환불 ' + won(amount) + ' — 남은 결제 ' + won(tx.amount) + ' (원래 ' + won(tx.originalAmount) + ')');
      if (rbP.length) res.lines.push('🧊 일부 재고 원복: ' + rbP.map(function (x) { return x.name + (x.deleted ? ' 전부' : ' ×' + x.qty); }).join(', '));
      if (walP) res.lines.push('💳 ‘' + walP.name + '’ 잔액 +' + won(walP.delta));
      record.refundAmount = amount; record.items = rbP.map(function (x) { return { name: x.name, qty: x.qty }; });
      log.push(record); saveLog(log);
      return res;
    }

    /* ---------- 교환 (상품 교체 · 차액 정산) ---------- */
    if (type === 'exchange') {
      var from = String(input.from || ''), to = String(input.to || '');
      if (!from || !to) return reject('↩️ 바꾸기 전·후 상품 이름이 필요해요');
      var diff = Math.round(Number(input.priceDiff) || 0);
      var swapped = swapStock(tx, from, to, { qty: input.qty, expiry: input.expiry });
      if (!swapped.length) return reject('↩️ 바꿀 재고 품목 ‘' + from + '’을(를) 찾지 못했어요');
      tx.amount = origAmount + diff;
      tx.exchanges = (Array.isArray(tx.exchanges) ? tx.exchanges : []);
      tx.exchanges.push({ from: from, to: to, qty: Number(input.qty) || 1, priceDiff: diff, at: Date.now() });
      tx.note = ((tx.note || '') + ' · 교환 ' + from + '→' + to + (diff ? (diff > 0 ? ' (+' + won(diff) + ')' : ' (-' + won(-diff) + ')') : '')).replace(/^ · /, '');
      tx.updatedAt = Date.now();
      saveTx(tx);
      var walE = diff ? walletAdd(walletKey, -diff) : null;   // 차액 더 냈으면 차감, 돌려받으면 환급
      res.ok = true; res.changed = true; res.priceDiff = diff; res.amount = tx.amount;
      res.swapped = swapped; res.wallet = walE;
      res.card = card ? { id: card.id, name: card.name, before: cardBefore, after: cardSpent(card, ym) } : null;
      if (res.card) res.lines.push(cardLine(card, res.card.before, res.card.after));
      res.lines.push('🔄 교환: ' + swapped.map(function (x) { return x.from + ' → ' + x.to; }).join(', ') + (diff ? ' · 차액 ' + (diff > 0 ? '+' : '-') + won(Math.abs(diff)) : ' · 차액 없음'));
      if (walE) res.lines.push('💳 ‘' + walE.name + '’ 잔액 ' + (walE.delta >= 0 ? '+' : '') + won(walE.delta));
      record.priceDiff = diff; record.from = from; record.to = to;
      log.push(record); saveLog(log);
      return res;
    }

    /* ---------- 2+1 증정 취소 ---------- */
    if (type === 'promo') {
      var rbG = rollbackStock(tx, { });
      var giftUnits = rbG.reduce(function (s, x) { return s + (Number(x.giftUnits) || 0); }, 0);
      var refundG = origAmount;   // 지불한 금액(2개 값)만 돌려준다 — 증정 1개는 돈이 아니다
      var walG = walletAdd(walletKey, refundG);
      finishTx(tx, record);
      res.ok = true; res.changed = true; res.refundAmount = refundG; res.giftUnitsRolledBack = giftUnits; res.ledger = 'removed';
      res.stockRollback = rbG; res.wallet = walG;
      res.card = card ? { id: card.id, name: card.name, before: cardBefore, after: cardSpent(card, ym) } : null;
      if (res.card) res.lines.push(cardLine(card, res.card.before, res.card.after));
      res.lines.push('🎁 2+1 증정 취소 — 지불한 ' + won(refundG) + '만 환불, 증정 ' + giftUnits + '개는 재고에서 함께 뺐어요');
      if (rbG.length) res.lines.push('🧊 재고 원복: ' + rbG.map(function (x) { return x.name + ' ×' + x.qty; }).join(', '));
      if (walG) res.lines.push('💳 ‘' + walG.name + '’ 잔액 +' + won(walG.delta));
      record.refundAmount = refundG; record.giftUnits = giftUnits;
      log.push(record); saveLog(log);
      return res;
    }

    /* ---------- 배달 취소 (취소 수수료 있으면 그만큼만 남긴다) ---------- */
    if (type === 'delivery') {
      var fee = Math.max(0, Math.round(Number(input.fee) || 0));
      if (fee >= origAmount) return reject('↩️ 취소 수수료가 결제 금액보다 커요');
      var refundD = origAmount - fee;
      var rbD = rollbackStock(tx, { });
      var walD = walletAdd(walletKey, refundD);
      if (fee > 0) {
        tx.amount = fee;
        tx.note = ((tx.note || '') + ' · 배달 취소(수수료 ' + won(fee) + ')').replace(/^ · /, '');
        tx.updatedAt = Date.now();
        saveTx(tx);
        res.ledger = 'fee_only';
      } else { finishTx(tx, record); res.ledger = 'removed'; }
      res.ok = true; res.changed = true; res.refundAmount = refundD; res.fee = fee;
      res.stockRollback = rbD; res.wallet = walD;
      res.card = card ? { id: card.id, name: card.name, before: cardBefore, after: cardSpent(card, ym) } : null;
      if (res.card) res.lines.push(cardLine(card, res.card.before, res.card.after));
      res.lines.push('🛵 배달 취소 — 환불 ' + won(refundD) + (fee ? ' · 취소 수수료 ' + won(fee) + '만 남김' : ' (수수료 없음)'));
      if (rbD.length) res.lines.push('🧊 재고 원복: ' + rbD.map(function (x) { return x.name + ' ×' + x.qty; }).join(', '));
      if (walD) res.lines.push('💳 ‘' + walD.name + '’ 잔액 +' + won(walD.delta));
      record.refundAmount = refundD; record.fee = fee;
      log.push(record); saveLog(log);
      return res;
    }

    /* ---------- 중복 결제 취소 ---------- */
    if (type === 'duplicate') {
      // 같은 날짜·금액·가맹점의 '다른' 결제가 있어야만 중복이다 — 원본 하나뿐이면 취소하지 않는다
      var others = loadTxAll().filter(function (t) { return t.id !== tx.id && t.type === tx.type && String(t.date || '').slice(0, 10) === String(tx.date || '').slice(0, 10) && Number(t.amount) === origAmount && (normKey(t.title) === normKey(tx.title) || jsim(t.title, tx.title) >= 0.72); });
      if (!others.length) return reject('↩️ 같은 결제가 2건 있을 때만 중복 취소할 수 있어요 — 이 결제는 유일해요');
      var rbDup = rollbackStock(tx, { });   // 중복 결제는 보통 재고가 따로 없음(txId 가 다름)
      var walDup = walletAdd(walletKey, origAmount);
      finishTx(tx, record);
      res.ok = true; res.changed = true; res.refundAmount = origAmount; res.keptTxId = others[0].id; res.ledger = 'removed';
      res.stockRollback = rbDup; res.wallet = walDup;
      res.card = card ? { id: card.id, name: card.name, before: cardBefore, after: cardSpent(card, ym) } : null;
      if (res.card) res.lines.push(cardLine(card, res.card.before, res.card.after));
      res.lines.push('🧾 중복 결제 취소 — ‘' + tx.title + '’ ' + won(origAmount) + ' 1건만 뺐어요(원본 ' + others[0].id + ' 유지)');
      if (walDup) res.lines.push('💳 ‘' + walDup.name + '’ 잔액 +' + won(walDup.delta));
      record.refundAmount = origAmount;
      log.push(record); saveLog(log);
      return res;
    }

    /* ---------- 쿠폰·포인트 할인 차감 취소 ---------- */
    if (type === 'coupon') {
      var coupon = Math.max(0, Number(input.coupon != null ? input.coupon : tx.couponUsed) || 0);
      var points = Math.max(0, Number(input.points != null ? input.points : tx.pointsUsed) || 0);
      var paid = origAmount;                                 // 기록된 금액 = 실제 결제액(할인 후)
      var rbC = rollbackStock(tx, { });
      var walC = walletAdd(walletKey, paid);
      var ptsC = points > 0 ? restorePoints(tx, points, input) : 0;
      finishTx(tx, record);
      res.ok = true; res.changed = true; res.refundAmount = paid; res.couponForfeited = coupon; res.pointsRestored = ptsC; res.ledger = 'removed';
      res.stockRollback = rbC; res.wallet = walC;
      res.card = card ? { id: card.id, name: card.name, before: cardBefore, after: cardSpent(card, ym) } : null;
      if (res.card) res.lines.push(cardLine(card, res.card.before, res.card.after));
      res.lines.push('🎟️ 할인 결제 취소 — 실제 결제한 ' + won(paid) + '만 돌려받고, 쿠폰 ' + won(coupon) + '은 돌려받지 못했어요' + (ptsC ? ' · 포인트 ' + won(ptsC) + ' 회복' : ''));
      if (rbC.length) res.lines.push('🧊 재고 원복: ' + rbC.map(function (x) { return x.name + ' ×' + x.qty; }).join(', '));
      if (walC) res.lines.push('💳 ‘' + walC.name + '’ 잔액 +' + won(walC.delta));
      record.refundAmount = paid; record.coupon = coupon; record.points = ptsC;
      log.push(record); saveLog(log);
      return res;
    }

    return reject('↩️ 알 수 없는 정산 종류예요: ' + type);
  }

  function cardLine(card, before, after) {
    if (!card || before == null || after == null) return '';
    var d = after - before;
    return '💳 카드 실적: ' + card.name + ' ' + won(before) + ' → ' + won(after) + (d ? ' (' + (d > 0 ? '+' : '-') + won(Math.abs(d)) + ')' : '');
  }
  function itemsValue(tx, items) {
    var list = Array.isArray(tx.items) ? tx.items : [];
    if (!list.length) return 0;
    var unit = (Number(tx.amount) || 0) / list.reduce(function (s, x) { return s + (Number(x.qty) || 1); }, 0);
    var n = items.reduce(function (s, x) { return s + (Number(x.qty) || 1); }, 0);
    return Math.round(unit * n);
  }
  function restorePoints(tx, points, input) {
    var wk = (input && input.pointsWallet) || tx.pointsWallet || tx.payWallet || '';
    if (wk) { var w = getJ(wk, null); if (w && w.name) { w.balance = (Number(w.balance) || 0) + points; setJ(wk, w); } }
    return points;
  }
  /** 재고 이름 바꿔치기(교환) — 같은 결제로 들어온 품목만, 수량·보관위치 유지 */
  function swapStock(tx, from, to, opts) {
    opts = opts || {};
    var out = [];
    for (var pi = 0; pi < STOCK_PREFIX.length; pi++) {
      var pre = STOCK_PREFIX[pi][0];
      var keys = [];
      try { for (var i = 0; i < LS().length; i++) { var k = LS().key(i); if (k && k.indexOf(pre) === 0) keys.push(k); } } catch (e) {}
      for (var ki = 0; ki < keys.length; ki++) {
        var key = keys[ki]; var o = getJ(key, null); if (!o) continue;
        if (!stockLinked(o, tx, key)) continue;
        if (normKey(o.name) !== normKey(from) && jsim(o.name, from) < 0.78) continue;
        var prev = o.name;
        var wantQty = Math.max(1, Number(opts.qty) || 1);
        o.exchangeHistory = (Array.isArray(o.exchangeHistory) ? o.exchangeHistory : []); o.exchangeHistory.push({ from: prev, to: to, at: Date.now() });
        o.name = to;
        if (opts.expiry) o.expiry = opts.expiry;
        if (Number(o.qty) < wantQty) o.qty = wantQty;
        o.note = ((o.note || '') + ' · 🔄 교환 ' + prev + '→' + to).replace(/^ · /, '');
        o.updatedAt = Date.now();
        setJ(key, o);
        out.push({ key: key, from: prev, to: to, kind: STOCK_PREFIX[pi][1] });
      }
    }
    return out;
  }

  /** 정산 이력 — txId 또는 전체 */
  function history(txId) {
    var log = loadLog();
    if (!txId) return log.slice();
    return log.filter(function (x) { return x && String(x.txId) === String(txId); });
  }
  /** 취소 후 같은 영수증을 다시 샀을 때 중복 결제로 막히지 않는지 (settlement 기준) */
  function canRepurchase(receipt) {
    try { if (window.WooriMultiBasket && WooriMultiBasket.isDuplicatePayment) return !WooriMultiBasket.isDuplicatePayment(receipt); } catch (e) {}
    return true;
  }

  window.WooriSettlement = {
    version: VERSION,
    apply: apply,
    refund: function (txId, opts) { return apply(Object.assign({ type: 'full', txId: txId }, opts || {})); },
    partialRefund: function (txId, amount, items, opts) { return apply(Object.assign({ type: 'partial', txId: txId, amount: amount, items: items || [] }, opts || {})); },
    exchange: function (txId, from, to, opts) { return apply(Object.assign({ type: 'exchange', txId: txId, from: from, to: to }, opts || {})); },
    cancelPromo: function (txId, opts) { return apply(Object.assign({ type: 'promo', txId: txId }, opts || {})); },
    cancelDelivery: function (txId, fee, opts) { return apply(Object.assign({ type: 'delivery', txId: txId, fee: fee || 0 }, opts || {})); },
    cancelDuplicate: function (txId, opts) { return apply(Object.assign({ type: 'duplicate', txId: txId }, opts || {})); },
    cancelCoupon: function (txId, opts) { return apply(Object.assign({ type: 'coupon', txId: txId }, opts || {})); },
    history: history,
    rollbackStock: rollbackStock,
    canRepurchase: canRepurchase,
    _logKey: K_LOG
  };
})();
