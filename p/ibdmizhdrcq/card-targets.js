/* ============================================================
 * 포켓집사 — 💳 카드별 월 실적 관리 (전용판)
 * ------------------------------------------------------------
 * · 카드/결제수단별 월 목표 실적(예: 롯데카드 40만 원)을 등록·수정·삭제한다.
 * · 가계부 해당 카드 지출을 자동 합산 → 남은 실적·신호등 게이지·마감 임박 계산.
 * · 연말정산 절세 작전과 연동: 실적 달성 후 체크카드(30%)로 전환 추천.
 * · 저장: localStorage['card_targets_v1'] = [{ id, name, target, kind, keyword, createdAt }]
 * · 외부 호출 0 · 의존성 0 (index.html · free-ocr.js · quick-record.js · yearend.js 공용)
 * ============================================================ */
(function () {
  'use strict';

  var KEY = 'card_targets_v1';
  var METHOD_NAMES = ['신용카드', '체크카드', '지역화폐', '간편결제(페이)', '계좌이체', '현금', '기타'];
  var BRAND_WORDS = ['신한', '삼성', '현대', 'KB국민', '국민', '롯데', '하나', '우리', 'BC', '비씨', 'NH농협', '농협', '씨티',
    '카카오뱅크', '케이뱅크', '토스뱅크', '트래블로그', '카카오페이', '네이버페이', '토스페이', '쿠페이', '삼성페이',
    '여수페이', '섬섬여수페이', '지역화폐', '온누리'];

  function pad2(n) { var s = String(n); return s.length < 2 ? ('0' + s) : s; }
  function todayYm() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase(); }

  function kindOf(name) {
    var n = String(name || '');
    if (/체크/.test(n)) return '체크카드';
    if (/여수페이|섬섬|지역화폐|지역사랑|온누리/.test(n)) return '지역화폐';
    if (/페이|월렛/.test(n)) return '간편결제(페이)';
    if (/현금/.test(n)) return '현금';
    if (/계좌이체|이체/.test(n)) return '계좌이체';
    if (/카드/.test(n)) return '신용카드';
    return '기타';
  }

  /** 카드 이름에서 검색 키워드(핵심 브랜드)를 뽑는다 — '롯데카드' → ['롯데카드','롯데'] */
  function keywordsOf(name) {
    var n = norm(name);
    if (!n) return [];
    var out = [n];
    var core = n.replace(/카드$/, '').replace(/체크$/, '').replace(/신용$/, '');
    if (core && core.length >= 2 && out.indexOf(core) < 0) out.push(core);
    return out;
  }

  /** 카드 끝 4자리·구분 키워드 정리 (예: '1234' · '6*2*' · 'taptap') */
  function normLast4(v) {
    var s = String(v == null ? '' : v).replace(/\s+/g, '').toLowerCase();
    if (!s) return '';
    if (s.length < 2 || s.length > 8) return '';
    if (!/^[0-9*]+$/.test(s)) return '';
    return s;
  }
  function normKw(v) { return String(v == null ? '' : v).replace(/\s+/g, '').toLowerCase(); }
  function issuerCore(card) {
    return norm(card && card.name).replace(/카드$/, '').replace(/체크$/, '').replace(/신용$/, '');
  }
  function isMethodCard(card) {
    var n = String(card && card.name || '');
    if (METHOD_NAMES.indexOf(n) >= 0) return true;
    var k = (card && card.kind) || kindOf(n);
    if (k === '지역화폐') return true;
    return false;
  }
  /** 이 카드만 알아보는 구분 표식 — 끝 4자리와 사용자 키워드(발급사 이름과 다른 경우만) */
  function selfKeysOf(card) {
    var out = [];
    if (card.last4) out.push(card.last4);
    var kw = normKw(card.keyword);
    var core = issuerCore(card);
    if (kw && kw.length >= 2 && kw !== core && kw !== norm(card.name)) out.push(kw);
    return out;
  }
  /** 🧠 사용자가 「어느 카드?」에서 고른 학습 규칙 (ai_rule_* · field: card_target) */
  function learnedCardFor(tx) {
    try {
      var hay = txHaystack(tx);
      var title = norm(String(tx && tx.title || ''));
      var best = null;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('ai_rule_') !== 0) continue;
        var o = null; try { o = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { o = null; }
        if (!o || o.field !== 'card_target' || !o.result) continue;
        var kw = normKey(o.keyword || '');
        if (!kw || kw.length < 2) continue;
        if ((title && (title.indexOf(kw) >= 0 || kw.indexOf(title) >= 0)) || hay.indexOf(kw) >= 0) {
          if (!best || kw.length > best.len) best = { id: String(o.result), len: kw.length };
        }
      }
      return best ? best.id : '';
    } catch (e) { return ''; }
  }
  function normKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^0-9a-z가-힣]/g, ''); }

  function list() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (c) { return c && c.name && Number(c.target) > 0; }).map(function (c) {
        return {
          id: c.id || ('ct_' + Math.random().toString(36).slice(2, 9)),
          name: String(c.name),
          target: Math.round(Number(c.target) || 0),
          kind: c.kind || kindOf(c.name),
          keyword: c.keyword || String(c.name).replace(/\s*카드\s*$/, '').trim(),
          last4: normLast4(c.last4 || ''),
          createdAt: c.createdAt || Date.now()
        };
      });
    } catch (e) { return []; }
  }

  function save(arr) {
    try { localStorage.setItem(KEY, JSON.stringify(arr || [])); } catch (e) {}
  }

  function upsert(card) {
    if (!card || !card.name || !(Number(card.target) > 0)) return null;
    var arr = list();
    var nameN = norm(card.name);
    var found = null;
    if (card.id) {
      for (var i = 0; i < arr.length; i++) if (arr[i].id === card.id) { found = arr[i]; break; }
    }
    if (!found) {
      for (var j = 0; j < arr.length; j++) if (norm(arr[j].name) === nameN) { found = arr[j]; break; }
    }
    var rec = {
      id: found ? found.id : (card.id || ('ct_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5))),
      name: String(card.name).trim(),
      target: Math.round(Number(card.target) || 0),
      kind: card.kind || kindOf(card.name),
      keyword: String(card.keyword || String(card.name).replace(/\s*카드\s*$/, '').trim()).trim(),
      last4: normLast4(card.last4 || (found ? found.last4 : '') || ''),
      createdAt: found ? found.createdAt : Date.now()
    };
    if (found) {
      for (var k = 0; k < arr.length; k++) if (arr[k].id === found.id) { arr[k] = rec; break; }
    } else {
      arr.push(rec);
    }
    save(arr);
    return rec;
  }

  function remove(id) {
    var arr = list().filter(function (c) { return c.id !== id; });
    save(arr);
    return arr;
  }

  function clear() { save([]); }

  /** 거래 1건에 카드명이 찍혀 있는지 — 메모·결제수단·카드명 필드, 제목의 'OO카드' 토큰만 본다(롯데마트 오인식 방지) */
  function txHaystack(tx) {
    var parts = [tx && tx.note, tx && tx.method, tx && tx.pay, tx && tx.card, tx && tx.cardName].map(function (x) { return String(x || ''); });
    var title = String((tx && tx.title) || '');
    var cardTokens = title.match(/[가-힣A-Za-z0-9]+카드/g) || [];
    if (cardTokens.length) parts = parts.concat(cardTokens);
    return norm(parts.join(' '));
  }

  function isExpenseTx(tx) {
    if (!tx) return false;
    if (tx.deleted) return false;
    var t = tx.type;
    if (t === '저축·이체') t = '저축·투자';
    t = t || '지출';
    return t === '지출';
  }

  function methodNameOf(tx) {
    if (tx && tx.method) return String(tx.method);
    if (tx && tx.pay) return String(tx.pay);
    var note = String((tx && tx.note) || '');
    if (note.indexOf('지역화폐') >= 0 || note.indexOf('여수페이') >= 0) return '지역화폐';
    if (note.indexOf('체크') >= 0) return '체크카드';
    if (note.indexOf('신용') >= 0) return '신용카드';
    if (note.indexOf('현금') >= 0) return '현금';
    if (note.indexOf('이체') >= 0) return '계좌이체';
    if (note.indexOf('페이') >= 0) return '간편결제(페이)';
    return '기타';
  }

  function matches(tx, card) {
    if (!isExpenseTx(tx) || !card || !card.name) return false;
    var cards = list();
    var res = assignTx(tx, cards);
    return !res.ambiguous && res.cardId === card.id;
  }

  /** 거래 1건 → 어느 카드 실적인지 판정
   *  ① 학습 규칙 ② 끝4자리·구분 키워드 ③ 발급사(카드명) ④ 일반 결제수단 카드
   *  같은 발급사 카드가 2장 이상인데 구분 표식이 없으면 ambiguous(임의 합산 안 함) */
  function assignTx(tx, cards) {
    if (!isExpenseTx(tx) || !cards || !cards.length) return { cardId: '' };
    var hay = txHaystack(tx);
    // ① 학습 규칙
    var learned = learnedCardFor(tx);
    if (learned) {
      for (var li = 0; li < cards.length; li++) { if (cards[li].id === learned || norm(cards[li].name) === norm(learned)) return { cardId: cards[li].id, by: 'learned' }; }
    }
    var own = [], issuer = [], method = [];
    var methodName = methodNameOf(tx);
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (isMethodCard(c)) {
        if ((METHOD_NAMES.indexOf(c.name) >= 0 && methodName === c.name) || (c.kind === '체크카드' && methodName === '체크카드') || (c.kind === '지역화폐' && methodName === '지역화폐')) method.push(c);
        continue;
      }
      var sk = selfKeysOf(c), hitOwn = false;
      for (var j = 0; j < sk.length; j++) { var tok = norm(sk[j]); if (tok.length >= 2 && hay.indexOf(tok) >= 0) { hitOwn = true; break; } }
      if (hitOwn) { own.push(c); continue; }
      var core = issuerCore(c);
      if (hay.indexOf(norm(c.name)) >= 0 || (core.length >= 2 && hay.indexOf(core) >= 0)) issuer.push(c);
      else if (c.kind === '체크카드' && methodName === '체크카드') method.push(c);
      else if (c.kind === '지역화폐' && methodName === '지역화폐') method.push(c);
    }
    var tier = own.length ? own : (issuer.length ? issuer : method);
    if (!tier.length) return { cardId: '' };
    if (tier.length === 1) return { cardId: tier[0].id, by: own.length ? 'own' : (issuer.length ? 'issuer' : 'method') };
    // 같은 등급 2장 이상 — 카드 구분 표식(끝4자리·키워드)이 있는 카드가 딱 1장이면 그 카드
    return { ambiguous: true, candidates: tier.map(function (c) { return c.id; }) };
  }

  function spentFor(card, txs, ym) {
    ym = ym || todayYm();
    var cards = list();
    var sum = 0;
    (txs || []).forEach(function (tx) {
      if (!tx || String(tx.date || '').indexOf(ym) !== 0) return;
      var r = assignTx(tx, cards);
      if (!r.ambiguous && r.cardId === card.id) sum += Number(tx.amount || 0);
    });
    return sum;
  }

  var lastUnassigned = [];
  /** 같은 발급사 카드가 여러 장인데 어느 카드인지 알 수 없는 지출 목록 (확인 대기·선택 바용) */
  function unassigned(txs, ym) {
    ym = ym || todayYm();
    var cards = list();
    var out = [];
    (txs || []).forEach(function (tx) {
      if (!tx || String(tx.date || '').indexOf(ym) !== 0) return;
      if (!isExpenseTx(tx) || !(Number(tx.amount) > 0)) return;
      var r = assignTx(tx, cards);
      if (r.ambiguous) out.push({ txId: tx.id || tx._key || '', title: String(tx.title || ''), amount: Number(tx.amount) || 0, date: tx.date, candidates: r.candidates.map(function (id) { return cards.filter(function (c) { return c.id === id; })[0]; }).filter(Boolean) });
    });
    lastUnassigned = out;
    return out;
  }

  /** 사용자가 「어느 카드 실적인가요?」에서 고른 카드 → 그 지출에 표시 + 가맹점 학습(다음부터 자동) */
  function assign(txId, cardId) {
    var cards = list(); var card = null;
    for (var i = 0; i < cards.length; i++) if (cards[i].id === cardId) card = cards[i];
    if (!card || !txId) return false;
    var realKey = localStorage.getItem('tx_' + txId) ? ('tx_' + txId) : txId;
    var tx = null; try { tx = JSON.parse(localStorage.getItem(realKey) || 'null'); } catch (e) { tx = null; }
    if (!tx) return false;
    tx.cardTargetId = card.id;
    if (card.last4) tx.cardLast4 = card.last4;
    tx.note = (tx.note ? tx.note + ' · ' : '') + card.name + (card.last4 ? ' ' + card.last4 : '') + ' 실적으로 지정';
    try { localStorage.setItem(realKey, JSON.stringify(tx)); } catch (e2) { return false; }
    try {
      if (window.WooriAILearningRules && typeof window.WooriAILearningRules.applyCommands === 'function' && tx.title) {
        window.WooriAILearningRules.applyCommands([{ action: 'upsert', field: 'card_target', keyword: String(tx.title), result: card.id }]);
      }
    } catch (e3) {}
    return tx;
  }

  /** 이번 달 카드 실적 요약 + 마감·신호등 계산 */
  function summary(txs, ym) {
    ym = ym || todayYm();
    var parts = String(ym).split('-');
    var y = Number(parts[0]) || new Date().getFullYear();
    var m = Number(parts[1]) || (new Date().getMonth() + 1);
    var daysInMonth = new Date(y, m, 0).getDate();
    var now = new Date();
    var isCur = (ym === todayYm());
    var dayNow = isCur ? now.getDate() : (new Date(y, m - 1, 1) > now ? 1 : daysInMonth);
    var daysLeft = Math.max(1, daysInMonth - dayNow + 1);
    var lastDay = ym + '-' + pad2(daysInMonth);
    var nowIso = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
    var daysToEnd = Math.max(0, Math.round((new Date(y, m - 1, daysInMonth) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000));
    var cardsAll = list();
    var spentMap = {};
    cardsAll.forEach(function (c) { spentMap[c.id] = 0; });
    var amb = [];
    (txs || []).forEach(function (tx) {
      if (!tx || String(tx.date || '').indexOf(ym) !== 0) return;
      if (!isExpenseTx(tx)) return;
      var r = assignTx(tx, cardsAll);
      if (r.ambiguous) amb.push(tx);
      else if (r.cardId) spentMap[r.cardId] = (spentMap[r.cardId] || 0) + (Number(tx.amount) || 0);
    });
    lastUnassigned = amb.map(function (tx) {
      var r = assignTx(tx, cardsAll);
      return { txId: tx.id || tx._key || '', title: String(tx.title || ''), amount: Number(tx.amount) || 0, date: tx.date, candidates: (r.candidates || []).map(function (id) { return cardsAll.filter(function (c) { return c.id === id; })[0]; }).filter(Boolean) };
    });
    return cardsAll.map(function (card) {
      var spent = spentMap[card.id] || 0;
      var target = card.target;
      var remain = Math.max(0, target - spent);
      var ratio = target > 0 ? spent / target : 0;
      var pct = Math.min(999, Math.round(ratio * 100));
      var achieved = spent >= target;
      var nearing = !achieved && pct >= 70;
      var deadlineNear = !achieved && isCur && daysToEnd <= 7;
      var level = achieved ? 'green' : (nearing ? 'amber' : (deadlineNear ? 'red' : 'green'));
      var urgent = nearing || deadlineNear || (isCur && achieved);
      var chipText = achieved
        ? (card.name + ' 실적 달성 🎉')
        : (nearing ? (card.name + ' ' + pct + '% · ' + Math.round(remain / 10000) + '만 남음')
          : (card.name + ' ' + pct + '% · ' + daysLeft + '일 남음'));
      return {
        card: card, id: card.id, name: card.name, kind: card.kind, target: target,
        spent: spent, remain: remain, ratio: ratio, pct: pct,
        achieved: achieved, nearing: nearing, deadlineNear: deadlineNear,
        daysLeft: daysLeft, daysToEnd: daysToEnd, lastDay: lastDay,
        level: level, urgent: urgent, chipText: chipText,
        guidance: achieved
          ? '실적 달성! 이제 체크카드·여수페이(30% 공제)로 전환하면 연말정산에 유리해요.'
          : (nearing
            ? '실적이 거의 찼어요 — ' + Math.round(remain / 10000).toLocaleString('ko-KR') + '만 원만 더 채우고 체크카드로 전환하세요.'
            : (deadlineNear ? '마감이 ' + daysToEnd + '일 남았어요 — 실적이 부족하면 다음 달로 넘어가요.' : '이번 달 목표 ' + Math.round(target / 10000).toLocaleString('ko-KR') + '만 원 중 ' + Math.round(spent / 10000).toLocaleString('ko-KR') + '만 원 사용'))
      };
    });
  }

  /** 오늘 챙길 일(#todayActionBar) 칩 후보 — 70% 이상 미달·마감 임박·달성 카드 */
  function chipItems(txs, ym) {
    return summary(txs, ym).filter(function (s) { return s.urgent; }).map(function (s) {
      return {
        id: s.id, name: s.name, text: s.chipText, level: s.level === 'red' ? 'high' : 'mid',
        title: s.guidance, scroll: 'cardTargetCard', pct: s.pct, daysToEnd: s.daysToEnd
      };
    });
  }

  /** 연말정산 작전 연동용 — 카드 실적 상태 목록 */
  function planItems(txs, ym) {
    return summary(txs, ym).map(function (s) {
      return { id: s.id, name: s.name, target: s.target, spent: s.spent, pct: s.pct, achieved: s.achieved, remain: s.remain, deadlineNear: s.deadlineNear, level: s.level };
    });
  }

  /** 구어체 한 줄("롯데카드 실적 40만원")에서 카드 실적 목표를 뽑는다 (0원 · 모호하면 null) */
  function parseText(raw) {
    var s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!s) return null;
    var hasTargetWord = /(실적|목표|최소|이상\s*채|채워|맞춰|달성)/.test(s);
    if (!hasTargetWord) return null;
    // 카드/결제수단 이름
    var nameMatch = /((?:[가-힣A-Za-z]{1,8})?\s*카드|여수페이|섬섬여수페이|지역화폐|간편결제|신용카드|체크카드|현금영수증)/.exec(s);
    // 🆔 카드 끝 4자리·구분 키워드 (예: “삼성카드 1234 실적 30만원” · “삼성카드 taptap 40만원” · “삼성카드 6*2* 50만”)
    var last4 = '', distKeyword = '';
    if (nameMatch) {
      var afterName = s.slice(nameMatch.index + nameMatch[0].length, nameMatch.index + nameMatch[0].length + 24);
      var idm = /^\s*(?:끝\s*자리\s*)?([0-9]{2,4}[*][0-9*]{0,4}|[0-9]{4})(?=$|\s|[가-힣])/.exec(afterName);
      if (idm) last4 = idm[1];
      else {
        var kwm = /^\s*(?:키워드\s*)?([A-Za-z]{2,16})(?=$|\s)/.exec(afterName);
        if (kwm && !/^(?:check|card|taptap)$/i.test(kwm[1] || '')) distKeyword = kwm[1].toLowerCase(); else if (kwm) distKeyword = kwm[1].toLowerCase();
      }
    }
    var name = '';
    if (nameMatch) {
      name = String(nameMatch[1] || '').replace(/\s+/g, '');
      if (/^(?:이번|이달|월|내|카드)$/.test(name)) name = '';
      if (/^카드$/.test(name)) name = '';
      if (name && /^(?:이|그|저|이번|이달|내가|우리)/.test(name)) {
        // 앞에 붙은 지시어 제거
        name = name.replace(/^(?:이번|이달|내가|우리|이|그|저)+/, '');
      }
    }
    if (!name) return null;
    if (!/카드|페이|지역화폐|현금/.test(name)) return null;
    // 금액 — "40만원", "40만", "이번 달 최소 30만", "삼십만 원", "400000원"
    var amount = 0;
    var am = /([0-9][0-9,\.]*(?:\s*(?:만|천|백|억)\s*원?)?)/g;
    // 실적·최소·달성 같은 단어를 뺀 나머지에서 금액다운 것만 고른다
    var rest = s.replace(name, ' ').replace(/이번\s*달|이번달|이달|월간|월\s*실적|실적|목표|최소|이상|까지|다\s*채워|채워|맞춰|달성|로\s*해|로|은|는|이|가|을|를/g, ' ');
    var cands = rest.match(/[0-9이일삼사오육칠팔구영공십백천만억조][0-9이일삼사오육칠팔구영공십백천만억조,\.\s]{0,14}(?:원|만|천|백|억)?/g) || [];
    for (var i = 0; i < cands.length; i++) {
      var tok = String(cands[i] || '').trim();
      if (!tok) continue;
      var num = parseAmountToken(tok);
      if (num > 0) { amount = num; break; }
    }
    if (!(amount > 0)) return null;
    if (amount < 10000) amount = amount * 10000;   // "40만" 처럼 원이 빠진 만 단위 보정
    var kind = kindOf(name);
    var kwOut = distKeyword || name.replace(/\s*카드$/, '');
    return {
      ok: true, kind: 'card_target',
      card: { name: name, target: Math.round(amount), kind: kind, keyword: kwOut, last4: last4 },
      confident: /(실적|목표|최소|달성|채워|맞춰)/.test(s) && (amount >= 10000 && amount <= 100000000)
    };
  }

  function parseAmountToken(tok) {
    try {
      if (window.WooriVoiceInput && typeof window.WooriVoiceInput.parseSpokenNumber === 'function') {
        var v = window.WooriVoiceInput.parseSpokenNumber(tok, false);
        if (v !== '' && isFinite(Number(v)) && Number(v) > 0) return Number(v);
      }
    } catch (e) {}
    var t = String(tok || '').replace(/,/g, '').replace(/\s+/g, '');
    var m = /([0-9]+(?:\.[0-9]+)?)(만|천|백|억)?(?:원)?/.exec(t);
    if (!m) return 0;
    var n = Number(m[1]) || 0;
    var u = m[2] || '';
    if (u === '만') n *= 10000;
    else if (u === '천') n *= 1000;
    else if (u === '백') n *= 100;
    else if (u === '억') n *= 100000000;
    return Math.round(n);
  }

  window.WooriCardTargets = {
    version: '1.0.0',
    KEY: KEY,
    LIST_KEY: KEY,
    kindOf: kindOf,
    keywordsOf: keywordsOf,
    parseText: parseText,
    list: list,
    save: save,
    upsert: upsert,
    remove: remove,
    clear: clear,
    matches: matches,
    assignTx: assignTx,
    assign: assign,
    unassigned: unassigned,
    learnedCardFor: learnedCardFor,
    selfKeysOf: selfKeysOf,
    issuerCore: issuerCore,
    spentFor: spentFor,
    summary: summary,
    chipItems: chipItems,
    planItems: planItems
  };
})();
