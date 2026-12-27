/* ============================================================
 * 포켓집사 — 💰 파킹통장 · 예적금 이자 관리 (0원 로컬 · 외부 호출 0)
 * ------------------------------------------------------------
 * · 카카오뱅크 세이프박스·저금통, 토스뱅크 지금 이자 받기·나눠모으기, 케이뱅크 플러스박스,
 *   사이다뱅크·OK저축은행 파킹통장, 일반 예금·적금·배당금·이자소득 문구를 0원 사전(DICT)에 담는다.
 * · 무만기 파킹통장: `매일` 또는 `매월 N일` 지급일 기준으로 예상 이자(현재 잔액 기준)를 계산하고
 *   지급일이 도래하면 수입(이자)으로 자동 기입한다.
 * · 만기형 정기예금(거치식)·적금(월 적립식): 시작일·만기일로 만기 예상 이자를 계산(세후 15.4% 기본),
 *   만기 임박은 오늘 챙길 일 칩, 만기일 도래 시 이자 수입 자동 기입.
 * · 파킹통장 중도 입출금: 이체 변동 기록 시 남은 일수 기준 일할 반영(accrued) + 잔액 갱신.
 * · 실제 이자 입금(입력·알림·붙여넣기)이 들어오면 같은 기간 자동 추정 내역을 중복 등록하지 않고
 *   실제 금액으로 교체한다.
 * · 이자소득세율: 소득세 14% + 지방소득세 1.4% = 15.4% (세전/세후 선택)
 * · 저장: localStorage['interest_accounts_v1'] = [ { id, name, kind, type, principal, rate, ... } ]
 * ============================================================ */
(function () {
  'use strict';

  var KEY = 'interest_accounts_v1';
  var TAX_RATE = 0.154;
  var TAX_LABEL = '소득세 14% + 지방소득세 1.4% = 15.4%';

  /* 0원 OCR · 수입/알림 파서 기본 사전 */
  var DICT = {
    products: ['세이프박스', '저금통', '지금 이자 받기', '이자 받기', '나눠모으기', '플러스박스', '파킹통장', '파킹',
      '보통예금', '보통예금이자', '보통예금 이자', '결산이자', '결산 이자', '정기예금', '정기예금이자', '정기예금 이자',
      '적금', '적금이자', '적금 이자', '예금이자', '예금 이자', '거치식', '적립식', '만기', '만기일', '배당금', '이자소득', '이자 입금', '이자입금', '이자소득세'],
    banks: ['카카오뱅크', '카뱅', '토스뱅크', '토스', '케이뱅크', '케뱅', '사이다뱅크', '사이다', 'OK저축은행', 'OK뱅크', '웰컴저축은행', '웰컴뱅크', '신한', '국민', '농협', '하나', '우리', '기업', 'IBK', '부산은행', '대구은행', '광주은행', '전북은행', '제주은행', '수협'],
    tax: ['세전', '세후', '15.4%', '15.4', '이자소득세', '지방소득세']
  };
  var KEYWORDS = DICT.products.concat(DICT.banks).concat(DICT.tax);

  var TYPES = {
    parking: '파킹통장 (무만기)',
    deposit: '정기예금 (거치식)',
    installment: '적금 (월 적립식)'
  };
  var KINDS = ['세이프박스', '저금통', '플러스박스', '파킹통장', '정기예금', '적금', '기타'];

  /* ---------------- 날짜 유틸 ---------------- */
  function pad2(n) { return String(n).length < 2 ? '0' + n : String(n); }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function isYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function toDate(ymd) { var p = String(ymd || '').split('-').map(Number); return new Date(p[0], (p[1] || 1) - 1, p[2] || 1); }
  function ymdOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function addDays(ymd, n) { var d = toDate(ymd); d.setDate(d.getDate() + n); return ymdOf(d); }
  function daysBetween(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000); }
  function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }
  function addMonths(ymd, n) { var d = toDate(ymd); var day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, daysInMonth(d.getFullYear(), d.getMonth() + 1))); return ymdOf(d); }
  function monthsBetween(a, b) {
    var da = toDate(a), db = toDate(b);
    var m = (db.getFullYear() - da.getFullYear()) * 12 + (db.getMonth() - da.getMonth());
    if (db.getDate() < da.getDate()) m -= 1;
    return Math.max(0, m);
  }
  function num(v) { var n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('ko-KR'); }
  function fmtWonShort(n) {
    n = Math.round(Number(n) || 0);
    if (Math.abs(n) >= 100000000) return (Math.round(n / 10000000) / 10) + '억 원';
    if (Math.abs(n) >= 10000) return (Math.round(n / 1000) / 10).toLocaleString('ko-KR') + '만 원';
    return n.toLocaleString('ko-KR') + '원';
  }

  /* ---------------- 저장소 ---------------- */
  function defaultAcc() {
    var t = todayIso();
    return {
      id: '', name: '', kind: '파킹통장', type: 'parking',
      principal: 0, rate: 0, cycle: 'monthly', day: toDate(t).getDate(),
      startDate: t, maturityDate: '', taxMode: 'after', auto: true, owner: '',
      balanceDate: t, accrued: 0, lastPaidYm: '', lastPaidDate: '', maturedPaid: false, createdAt: 0
    };
  }
  function normalizeAcc(raw) {
    var base = defaultAcc();
    if (!raw || typeof raw !== 'object') return base;
    var o = {};
    Object.keys(base).forEach(function (k) { o[k] = (raw[k] !== undefined && raw[k] !== null) ? raw[k] : base[k]; });
    o.id = String(o.id || ('int_' + Math.random().toString(36).slice(2, 9)));
    o.name = String(o.name || '').trim();
    o.kind = String(o.kind || '파킹통장');
    o.type = (o.type === 'deposit' || o.type === 'installment') ? o.type : 'parking';
    o.principal = Math.max(0, Math.round(num(o.principal)));
    o.rate = Math.max(0, Number(num(o.rate)) || 0);
    o.cycle = o.cycle === 'daily' ? 'daily' : 'monthly';
    o.day = Math.max(1, Math.min(31, Math.round(num(o.day)) || toDate(todayIso()).getDate()));
    o.startDate = isYmd(o.startDate) ? o.startDate : todayIso();
    o.maturityDate = isYmd(o.maturityDate) ? o.maturityDate : '';
    o.taxMode = o.taxMode === 'before' ? 'before' : 'after';
    o.auto = o.auto !== false;
    o.owner = String(o.owner || '');
    o.balanceDate = isYmd(o.balanceDate) ? o.balanceDate : o.startDate;
    o.accrued = Math.max(0, Math.round(num(o.accrued)));
    o.lastPaidYm = String(o.lastPaidYm || '');
    o.lastPaidDate = isYmd(o.lastPaidDate) ? o.lastPaidDate : '';
    o.maturedPaid = !!o.maturedPaid;
    o.createdAt = Number(o.createdAt) || Date.now();
    return o;
  }
  function readRaw() { try { var r = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(r) ? r : []; } catch (e) { return []; } }
  function list() { return readRaw().map(normalizeAcc).filter(function (a) { return a.name && a.principal >= 0; }); }
  function saveAll(arr) { try { localStorage.setItem(KEY, JSON.stringify((arr || []).map(function (a) { var c = Object.assign({}, a); delete c._dirty; return c; }))); } catch (e) {} }
  function findById(id) { var all = list(); for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i]; return null; }
  function upsert(acc) {
    if (!acc) return null;
    var all = list();
    var name = String(acc.name || '').trim();
    if (!name) return null;
    var idx = -1;
    if (acc.id) idx = all.findIndex(function (x) { return x.id === acc.id; });
    if (idx < 0) idx = all.findIndex(function (x) { return x.name.toLowerCase() === name.toLowerCase(); });
    var prev = idx >= 0 ? all[idx] : null;
    var next = normalizeAcc(Object.assign({}, prev || {}, acc, { name: name }));
    if (prev && !next.id) next.id = prev.id;
    if (!next.id) next.id = 'int_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    if (prev) {
      // 잔액이 바뀌면 그 시점(오늘)까지 일할 반영 + 남은 일수 기준으로 다시 계산
      if (next.type === 'parking' && prev.principal !== next.principal) {
        var dNow = todayIso();
        var anchor = prev.balanceDate || prev.startDate || dNow;
        var days = Math.max(0, daysBetween(anchor, dNow));
        var dailyG = (Number(prev.principal) || 0) * (Number(prev.rate) || 0) / 100 / 365;
        next.accrued = Math.round((Number(prev.accrued) || 0) + dailyG * days);
        next.balanceDate = dNow;
      }
      all[idx] = next;
    } else {
      if (next.type === 'parking') { next.balanceDate = todayIso(); next.lastPaidDate = todayIso(); next.lastPaidYm = ''; }
      all.push(next);
    }
    saveAll(all);
    return next;
  }
  function remove(id) { var all = list().filter(function (x) { return x.id !== id; }); saveAll(all); return true; }

  /* ---------------- 이자 계산 ---------------- */
  function parkingPayday(acc, y, m) {
    var dim = daysInMonth(y, m);
    var d = Math.max(1, Math.min(dim, Math.round(num(acc.day)) || 1));
    return y + '-' + pad2(m) + '-' + pad2(d);
  }
  function calc(acc, todayStr) {
    var today = isYmd(todayStr) ? todayStr : todayIso();
    var a = normalizeAcc(acc);
    var p = a.principal, r = a.rate;
    var taxMult = a.taxMode === 'before' ? 1 : (1 - TAX_RATE);
    var out = {
      type: a.type, taxMode: a.taxMode, taxRate: a.taxMode === 'before' ? 0 : TAX_RATE, taxMult: taxMult,
      principal: p, rate: r, dailyGross: 0, dailyNet: 0, daily: 0,
      monthlyGross: 0, monthlyNet: 0, monthly: 0, monthlyExpectedGross: 0, monthlyExpectedNet: 0, monthlyExpected: 0,
      yearlyGross: 0, yearlyNet: 0, yearly: 0,
      maturityGross: 0, maturityNet: 0, maturity: 0, totalPrincipal: p, months: 0, termDays: 0,
      nextPayDate: '', daysUntil: null, daysLeft: null, dueNow: false, isMatured: false, nearMaturity: false,
      payDateThisMonth: '', periodKey: ''
    };
    var dailyG = p * r / 100 / 365;
    out.dailyGross = Math.round(dailyG); out.dailyNet = Math.round(dailyG * (1 - TAX_RATE)); out.daily = Math.round(dailyG * taxMult);
    out.monthlyGross = Math.round(p * r / 100 / 12); out.monthlyNet = Math.round((p * r / 100 / 12) * (1 - TAX_RATE)); out.monthly = Math.round((p * r / 100 / 12) * taxMult);
    out.yearlyGross = Math.round(p * r / 100); out.yearlyNet = Math.round((p * r / 100) * (1 - TAX_RATE)); out.yearly = Math.round((p * r / 100) * taxMult);

    if (a.type === 'parking') {
      var ty = Number(today.slice(0, 4)), tm = Number(today.slice(5, 7));
      var thisPay = parkingPayday(a, ty, tm);
      var ym = today.slice(0, 7);
      var paidThis = (a.lastPaidYm === ym);
      var payThis = thisPay;
      var nextPay;
      if (a.cycle === 'daily') {
        out.nextPayDate = today;
        out.daysUntil = 0;
        out.dueNow = !a.lastPaidDate || a.lastPaidDate < today;
        out.payDateThisMonth = today;
      } else {
        if (!paidThis && today >= thisPay) {
          out.dueNow = true;
          nextPay = thisPay;
        } else {
          var ny = ty, nm = tm + 1; if (nm > 12) { nm = 1; ny += 1; }
          nextPay = parkingPayday(a, ny, nm);
        }
        out.payDateThisMonth = thisPay;
        out.nextPayDate = nextPay;
        out.daysUntil = daysBetween(today, nextPay);
      }
      // 남은 일수 기준 일할 예상 (현재 잔액 + 그 전 이월 accrued)
      var anchor = a.balanceDate || a.startDate || today;
      var target = a.cycle === 'daily' ? today : nextPay;
      var spanDays = Math.max(0, daysBetween(anchor, target));
      var expectedG = (Number(a.accrued) || 0) + dailyG * spanDays;
      out.monthlyExpectedGross = Math.round(expectedG);
      out.monthlyExpectedNet = Math.round(expectedG * (1 - TAX_RATE));
      out.monthlyExpected = Math.round(expectedG * taxMult);
      out.periodKey = a.cycle === 'daily' ? today : ym;
    } else {
      var mat = isYmd(a.maturityDate) ? a.maturityDate : '';
      out.nextPayDate = mat;
      if (mat) {
        var dl = daysBetween(today, mat);
        out.daysLeft = dl;
        out.isMatured = today >= mat;
        out.nearMaturity = dl >= 0 && dl <= 30 && !a.maturedPaid;
        out.dueNow = out.isMatured && !a.maturedPaid;
        out.daysUntil = dl;
      }
      if (a.type === 'deposit') {
        var td = mat ? Math.max(1, daysBetween(a.startDate, mat)) : 0;
        out.termDays = td;
        out.maturityGross = Math.round(p * r / 100 * td / 365);
        out.totalPrincipal = p;
      } else {
        var mons = mat ? Math.max(1, monthsBetween(a.startDate, mat)) : 1;
        out.months = mons;
        out.maturityGross = Math.round(p * r / 100 / 12 * (mons * (mons + 1) / 2));
        out.totalPrincipal = p * mons;
      }
      out.maturityNet = Math.round(out.maturityGross * (1 - TAX_RATE));
      out.maturity = Math.round(out.maturityGross * taxMult);
      out.periodKey = mat ? mat.slice(0, 7) : '';
    }
    return out;
  }

  /* ---------------- 0원 텍스트 파서 ---------------- */
  function normText(s) { return String(s == null ? '' : s).replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, ' ').trim(); }
  function extractWon(text) {
    var s = String(text || '');
    var re = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(만|천|백|억)?\s*원?|([영공일이삼사오육칠팔구십백천만억조]{1,12})\s*원/g;
    var m, best = 0;
    while ((m = re.exec(s)) !== null) {
      var tail = s.slice(m.index + m[0].length);
      if (/^\s*%/.test(tail) || /%/.test(m[0])) continue;     // 이율(%) 토큰은 금액이 아니다
      var v = 0;
      if (m[1]) {
        v = Number(String(m[1]).replace(/,/g, '')) || 0;
        if (m[2] === '만') v *= 10000; else if (m[2] === '천') v *= 1000; else if (m[2] === '백') v *= 100; else if (m[2] === '억') v *= 100000000;
      } else if (m[3]) {
        try { if (window.WooriVoiceInput && typeof window.WooriVoiceInput.parseSpokenNumber === 'function') { var sp = window.WooriVoiceInput.parseSpokenNumber(m[3], false); if (sp !== '' && isFinite(Number(sp))) v = Number(sp); } } catch (e) {}
        if (!v) {
          var digits = { '영': 0, '공': 0, '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 };
          var units = { '십': 10, '백': 100, '천': 1000, '만': 10000, '억': 100000000, '조': 1000000000000 };
          var sum = 0, cur = 0;
          for (var i = 0; i < m[3].length; i++) {
            var ch = m[3][i];
            if (digits[ch] !== undefined) cur = digits[ch];
            else if (units[ch]) { sum += (cur || 1) * units[ch]; cur = 0; }
          }
          v = sum + cur;
        }
      }
      if (v > best) best = v;
    }
    return Math.round(best);
  }
  function parseRate(text) {
    var m = /([0-9]+(?:\.[0-9]+)?)\s*%/.exec(String(text || ''));
    return m ? Number(m[1]) : 0;
  }
  function parseTaxHint(text) {
    var s = String(text || '');
    if (/세전/.test(s)) return 'before';
    if (/세후|실수령|15\.4/.test(s)) return 'after';
    return '';
  }
  function bankOf(text) {
    var s = String(text || '');
    var map = [[/카카오\s*뱅크|카뱅/, '카카오뱅크'], [/토스\s*뱅크|토스/, '토스뱅크'], [/케이\s*뱅크|케뱅/, '케이뱅크'], [/사이다\s*뱅크|사이다/, '사이다뱅크'], [/OK\s*저축은행|OK\s*뱅크/i, 'OK저축은행'], [/웰컴\s*저축은행|웰컴\s*뱅크/, '웰컴저축은행'], [/신한/, '신한은행'], [/국민/, '국민은행'], [/농협/, '농협은행'], [/하나/, '하나은행'], [/우리/, '우리은행'], [/기업|IBK/i, 'IBK기업은행']];
    for (var i = 0; i < map.length; i++) if (map[i][0].test(s)) return map[i][1];
    return '';
  }

  /** "세이프박스 500만 원 2%" · "토스 파킹통장 300만 2.2%" · "정기예금 500만원 3.5% 만기 2027-06-30" → 이자 통장 등록 */
  function parseSetupText(text) {
    var s = normText(text);
    if (!s) return { ok: false };
    if (!/(세이프박스|저금통|플러스박스|파킹통장|파킹|정기예금|적금|보통예금|예금|나눠모으기|저축)/.test(s)) return { ok: false };
    if (/(결제|승인|출금\s*완료|입금\s*완료|이체\s*완료)/.test(s) && !/%/.test(s)) return { ok: false };
    var rate = parseRate(s);
    if (!(rate > 0)) return { ok: false };
    var principal = extractWon(s);
    if (!(principal > 0)) return { ok: false };
    var type = 'parking';
    if (/적금/.test(s)) type = 'installment';
    else if (/정기예금|거치식/.test(s)) type = 'deposit';
    else if (/보통예금|파킹|세이프박스|저금통|플러스박스|나눠모으기/.test(s)) type = 'parking';
    else if (/예금/.test(s)) type = 'deposit';
    var kind = '파킹통장';
    if (/세이프박스/.test(s)) kind = '세이프박스';
    else if (/저금통/.test(s)) kind = '저금통';
    else if (/플러스박스/.test(s)) kind = '플러스박스';
    else if (/적금/.test(s)) kind = '적금';
    else if (/정기예금|거치식/.test(s)) kind = '정기예금';
    else if (/보통예금/.test(s)) kind = '기타';
    else if (/파킹/.test(s)) kind = '파킹통장';
    var bank = bankOf(s);
    var name = '';
    if (kind === '세이프박스') name = '카카오뱅크 세이프박스';
    else if (kind === '저금통') name = '카카오뱅크 저금통';
    else if (kind === '플러스박스') name = '케이뱅크 플러스박스';
    else if (kind === '파킹통장') name = (bank ? bank + ' ' : '') + '파킹통장';
    else if (kind === '정기예금') name = (bank ? bank + ' ' : '') + '정기예금';
    else if (kind === '적금') name = (bank ? bank + ' ' : '') + '적금';
    else name = (bank ? bank + ' ' : '') + '보통예금';
    var today = todayIso();
    var acc = { name: name, kind: kind, type: type, principal: principal, rate: rate, cycle: 'monthly', day: toDate(today).getDate(), startDate: today, maturityDate: '', taxMode: parseTaxHint(s) || 'after', auto: true };
    if (/매일|매일매일|하루마다|일복리/.test(s)) acc.cycle = 'daily';
    var dm = /매(?:달|월)\s*(\d{1,2})\s*일/.exec(s) || /(\d{1,2})\s*일마다/.exec(s);
    if (dm) acc.day = Math.max(1, Math.min(31, Number(dm[1]) || acc.day));
    if (type === 'deposit' || type === 'installment') {
      var mat = /(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})\s*일?/.exec(s);
      if (mat && Number(mat[1]) >= 2000) acc.maturityDate = mat[1] + '-' + pad2(Number(mat[2])) + '-' + pad2(Number(mat[3]));
      else {
        var tm = /(\d{1,3})\s*(?:개월|달)|(\d)\s*년/.exec(s);
        if (tm) { var mm = tm[1] ? Number(tm[1]) : (Number(tm[2]) * 12); if (mm > 0 && mm <= 120) acc.maturityDate = addMonths(today, mm); }
      }
      if (!isYmd(acc.maturityDate)) { var m1 = /만기/.test(s) ? '만기일을 2027-06-30처럼 넣어 주세요.' : '만기일을 알려 주세요 (예: 12개월, 또는 만기 2027-06-30)'; return { ok: false, needMaturity: true, reason: m1 }; }
    }
    return { ok: true, account: acc };
  }

  /** 실제 이자 입금 문구: "카카오뱅크 세이프박스 이자 12,345원" · "토스뱅크 지금 이자 받기 1,234원" · "예금이자 8,200원 결산이자" · "배당금 5만원"
   *  (상품명만 있는 설정 문장 "세이프박스 500만 원 2%" 는 이자 입금이 아니다) */
  function isInterestText(text) {
    var s = normText(text);
    if (!s) return false;
    // 🏦 모임통장 입출금 알림은 실제 '이자'라는 글자가 있어도 이자 수입이 아니다 (모든 모임통장(계좌번호) 대상 · 번호 하드코딩 없음)
    if (/모임\s*통장/.test(s)) return false;
    if (/(대출|연체|리볼빙|할부|카드)\s*이자|이자\s*(?:비용|납부|상환|결제|청구)|이자율|이율|무이자/.test(s)) return false;
    return /(지금\s*이자\s*받기|이자\s*받기|이자\s*입금|이자입금|이자\s*소득|이자소득|결산\s*이자|결산이자|예금\s*이자|예금이자|보통예금\s*이자|보통예금이자|정기예금\s*이자|정기예금이자|적금\s*이자|적금이자|파킹통장\s*이자|세이프박스\s*이자|저금통\s*이자|플러스박스\s*이자|배당금|이자\s+[0-9][0-9,]*\s*원|이자\s*[0-9][0-9,]*원|[0-9][0-9,]*\s*원\s*이자)/.test(s);
  }
  function parseInterestDeposit(text, todayStr) {
    var s = normText(text);
    // 🏦 모임통장(계좌번호)·세이프박스 모임통장 알림은 이자 수입으로 잡지 않는다 (모든 계좌번호 공통)
    if (/모임\s*통장/.test(s)) return { ok: false, blocked: 'group_account' };
    // 💤 '이자'·'결산이자'·'배당' 문구가 없는 단순 세이프박스 이동/입출금도 이자 수입이 아니다
    //    (실제 '세이프박스 이자 입금'·'지금 이자 받기'·'결산이자'·'배당금'은 그대로 유지)
    if (/세이프박스/.test(s) && !/(이자|결산\s*이자|배당)/.test(s)) return { ok: false, blocked: 'safe_move' };
    if (!isInterestText(s)) return { ok: false };
    var amount = extractWon(s);
    if (!(amount > 0)) return { ok: false };
    var bank = bankOf(s);
    var kind = '기타', title = '';
    if (/세이프박스/.test(s)) { kind = '세이프박스'; title = '카카오뱅크 세이프박스 이자'; }
    else if (/저금통/.test(s)) { kind = '저금통'; title = '카카오뱅크 저금통 이자'; }
    else if (/플러스박스/.test(s)) { kind = '플러스박스'; title = '케이뱅크 플러스박스 이자'; }
    else if (/지금\s*이자\s*받기|이자\s*받기/.test(s)) { kind = '파킹통장'; title = (bank ? bank : '토스뱅크') + ' 이자'; }
    else if (/결산\s*이자|결산이자/.test(s)) { kind = '정기예금'; title = '예금 결산이자'; }
    else if (/보통예금/.test(s)) { kind = '기타'; title = '보통예금 이자'; }
    else if (/정기예금/.test(s)) { kind = '정기예금'; title = (bank ? bank + ' ' : '') + '정기예금 이자'; }
    else if (/적금/.test(s)) { kind = '적금'; title = (bank ? bank + ' ' : '') + '적금 이자'; }
    else if (/예금\s*이자|예금이자/.test(s)) { kind = '정기예금'; title = (bank ? bank + ' ' : '') + '예금 이자'; }
    else if (/배당금/.test(s)) { kind = '기타'; title = '배당금'; }
    else if (/이자\s*소득|이자소득/.test(s)) { kind = '기타'; title = '이자소득'; }
    else { kind = '파킹통장'; title = (bank ? bank + ' ' : '') + '이자'; }
    if (bank && title.indexOf(bank) < 0 && /파킹|예금|적금|이자/.test(title) && !/^카카오뱅크|^케이뱅크/.test(title)) title = bank + ' ' + title;
    return { ok: true, amount: amount, title: title, bank: bank, kind: kind, category: '부수입·기타수입', taxHint: parseTaxHint(s), phrase: s.slice(0, 60) };
  }

  /* ---------------- 자동 기입 · 실제 입금 교체 ---------------- */
  function defaultOwner() { try { var pn = JSON.parse(localStorage.getItem('people_names') || 'null'); if (Array.isArray(pn) && pn[0]) return String(pn[0]); } catch (e) {} return '사용자 1'; }
  function txId(prefix, date) { return 'tx_' + String(date).replace(/-/g, '') + '_' + prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function writeTx(tx) {
    try { localStorage.setItem(tx.id, JSON.stringify(tx)); } catch (e) {}
    try { if (window.WooriTxUtil && typeof window.WooriTxUtil.markLastSaved === 'function') window.WooriTxUtil.markLastSaved(tx); } catch (e2) {}
    return tx;
  }
  function recordIncome(acc, opts) {
    opts = opts || {};
    var date = isYmd(opts.date) ? opts.date : todayIso();
    var period = opts.period || (acc.type === 'parking' ? (acc.cycle === 'daily' ? date : date.slice(0, 7)) : (acc.maturityDate || date));
    var label = opts.label || (acc.type === 'parking' ? (acc.cycle === 'daily' ? '일 이자' : '월 이자') : '만기 이자');
    var taxTxt = acc.taxMode === 'before' ? '세전' : '세후 15.4%';
    var tx = {
      id: txId('intauto', date), type: '수입', fixed: false, date: date,
      category: '부수입·기타수입', method: '계좌이체',
      title: acc.name + (acc.type === 'parking' ? ' 이자' : ' 만기 이자'),
      amount: Math.max(0, Math.round(Number(opts.amount) || 0)),
      who: acc.owner || defaultOwner(),
      note: '💰 ' + label + ' 자동 기입 · 연 ' + acc.rate + '% · ' + taxTxt + ' · 예상 이자(현재 잔액 기준)',
      tags: ['이자'],
      _interestAuto: true, _interestAccountId: acc.id, _interestPeriod: period, _interestLabel: label
    };
    if (!(tx.amount > 0)) return null;
    return writeTx(tx);
  }
  function notifyChanged(added) {
    try { if (window.WooriAIApp && typeof window.WooriAIApp.reloadAll === 'function') window.WooriAIApp.reloadAll(); else if (window.WooriAppHooks && typeof window.WooriAppHooks.reloadAll === 'function') window.WooriAppHooks.reloadAll(); } catch (e) {}
    try { if (window.HouseSync && typeof window.HouseSync.push === 'function') window.HouseSync.push(); } catch (e2) {}
    if (added && added.length) {
      var t = added[0];
      var msg = added.length > 1
        ? ('💰 이자 ' + added.length + '건을 수입으로 자동 기입했어요 (' + t.title + ' ' + fmt(t.amount) + '원 외)')
        : ('💰 ' + t.title + ' ' + fmt(t.amount) + '원을 수입(이자)으로 자동 기입했어요');
      try { if (window.WooriAppHooks && typeof window.WooriAppHooks.toast === 'function') window.WooriAppHooks.toast(msg); } catch (e3) {}
    }
  }

  var _running = false;
  /** 앱을 열 때 · 지급일/만기일 도래분을 수입(이자)으로 자동 기입 (중복 방지 · 같은 기간 실제 입금이 있으면 건너뜀) */
  function runAutoPayouts(opts) {
    if (_running) return [];
    _running = true;
    try {
      var today = todayIso();
      var all = list();
      var added = [];
      var changed = false;
      all.forEach(function (acc) {
        if (acc.auto === false) return;
        var c = calc(acc, today);
        if (acc.type === 'parking') {
          if (acc.cycle === 'daily') {
            if (!acc.lastPaidDate) { acc.lastPaidDate = today; changed = true; return; }
            if (acc.lastPaidDate < today) {
              var d = acc.lastPaidDate, n = 0;
              while (d < today && n < 31) {
                d = addDays(d, 1);
                var t = recordIncome(acc, { date: d, amount: c.daily, period: d, label: '일 이자' });
                if (t) added.push(t);
                n++;
              }
              acc.lastPaidDate = today; acc.balanceDate = today; acc.accrued = 0; changed = true;
            }
          } else if (c.dueNow) {
            var ym = today.slice(0, 7);
            // 같은 달 실제 입금 기록이 이미 있으면 추정 자동 기입은 하지 않는다
            if (!hasActualInterest(acc, ym)) {
              var t2 = recordIncome(acc, { date: c.payDateThisMonth || today, amount: c.monthlyExpected, period: ym, label: '월 이자' });
              if (t2) added.push(t2);
            }
            acc.lastPaidYm = ym; acc.balanceDate = c.payDateThisMonth || today; acc.accrued = 0; changed = true;
          }
        } else if (c.dueNow) {
          var t3 = recordIncome(acc, { date: acc.maturityDate, amount: c.maturity, period: acc.maturityDate.slice(0, 7), label: '만기 이자' });
          if (t3) added.push(t3);
          acc.maturedPaid = true; changed = true;
        }
      });
      if (changed) saveAll(all);
      if (added.length) notifyChanged(added);
      return added;
    } finally { _running = false; }
  }

  function hasActualInterest(acc, periodKey) {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('tx_') !== 0) continue;
        var o = null; try { o = JSON.parse(localStorage.getItem(k)); } catch (e) { continue; }
        if (!o || o.deleted || o.type !== '수입') continue;
        if (o._interestActual && (o._interestAccountId === acc.id || accountMatchesText(acc, (o.title || '') + ' ' + (o.note || '')))) {
          var p = String(o._interestPeriod || String(o.date || '').slice(0, 7));
          if (p === periodKey || String(o.date || '').slice(0, 7) === String(periodKey).slice(0, 7)) return true;
        }
      }
    } catch (e2) {}
    return false;
  }

  function accountMatchesText(acc, text) {
    var s = String(text || '').replace(/\s+/g, '');
    if (!s) return false;
    var cands = [acc.name, acc.kind];
    if (acc.kind === '세이프박스') cands.push('세이프박스');
    if (acc.kind === '저금통') cands.push('저금통');
    if (acc.kind === '플러스박스') cands.push('플러스박스');
    if (acc.kind === '파킹통장') cands.push('파킹통장');
    if (acc.kind === '정기예금') cands.push('정기예금', '예금');
    if (acc.kind === '적금') cands.push('적금');
    if (acc.kind === '기타') cands.push('보통예금', '예금');
    for (var i = 0; i < cands.length; i++) {
      var c = String(cands[i] || '').replace(/\s+/g, '');
      if (c.length >= 2 && s.indexOf(c) >= 0) return true;
    }
    return false;
  }
  function findAccountForText(text) {
    var all = list();
    // 이름·종류가 길게 일치하는 계좌 우선
    var best = null, bestLen = 0;
    all.forEach(function (a) {
      var nm = a.name.replace(/\s+/g, '');
      if (nm.length >= 2 && String(text || '').replace(/\s+/g, '').indexOf(nm) >= 0 && nm.length > bestLen) { best = a; bestLen = nm.length; }
    });
    if (best) return best;
    for (var i = 0; i < all.length; i++) if (accountMatchesText(all[i], text)) return all[i];
    return null;
  }

  /** 파킹통장 잔액 변동(이체·입출금) → 남은 일수 기준 일할 반영 + 잔액 갱신 */
  function applyBalanceChange(acc, newBalance, dateIso) {
    var d = isYmd(dateIso) ? dateIso : todayIso();
    if (acc.type === 'parking') {
      var anchor = acc.balanceDate || acc.startDate || d;
      var days = Math.max(0, daysBetween(anchor, d));
      var dailyG = (Number(acc.principal) || 0) * (Number(acc.rate) || 0) / 100 / 365;
      acc.accrued = Math.round((Number(acc.accrued) || 0) + dailyG * days);
      acc.balanceDate = d;
    }
    acc.principal = Math.max(0, Math.round(Number(newBalance) || 0));
    return acc;
  }

  /** 🔄 이체 tx 가 파킹통장과 관련되면 잔액을 갱신하고 남은 일수 기준으로 일할 반영한다 */
  function applyTransferTx(tx) {
    if (!tx || tx.type !== '이체') return null;
    var tm = tx.transferMeta || {};
    var hay = [tx.title, tx.note, tm.fromLabel, tm.toLabel, tm.direction].join(' ');
    var all = list();
    var target = null;
    for (var i = 0; i < all.length; i++) { if (all[i].type === 'parking' && accountMatchesText(all[i], hay)) { target = all[i]; break; } }
    if (!target) return null;
    var sign = 0;
    if (tm.toLabel && accountMatchesText(target, tm.toLabel)) sign = 1;
    if (tm.fromLabel && accountMatchesText(target, tm.fromLabel)) sign = -1;
    if (!sign) {
      var s = String(tx.title || '') + ' ' + String(tx.note || '') + ' ' + String(tm.direction || '');
      if (/출금|보냄|인출/.test(s)) sign = -1; else if (/입금|충전|받|이동/.test(s)) sign = 1;
    }
    if (!sign) return null;
    var amt = Number(tx.amount) || 0;
    var before = target.principal;
    applyBalanceChange(target, target.principal + sign * amt, tx.date || todayIso());
    saveAll(all);
    return { account: target, before: before, after: target.principal, delta: sign * amt };
  }

  /** 실제 이자 입금(tx) → 같은 기간 자동 추정 내역이 있으면 실제 금액으로 교체(중복 없음), 없으면 실제 표시만 남긴다 */
  function reconcileActual(tx) {
    if (!tx || tx.type !== '수입') return null;
    if (tx._interestAuto) return null;
    var hay = String(tx.title || '') + ' ' + String(tx.note || '');
    var isInt = isInterestText(hay) || /이자|배당금/.test(String(tx.title || ''));
    if (!isInt) return null;
    var all = list();
    var acc = findAccountForText(hay);
    var date = isYmd(tx.date) ? tx.date : todayIso();
    var ym = date.slice(0, 7);
    var merged = false, autoId = '';
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('tx_') !== 0 || k === tx.id) continue;
        var o = null; try { o = JSON.parse(localStorage.getItem(k)); } catch (e) { continue; }
        if (!o || o.deleted || !o._interestAuto) continue;
        if (acc && o._interestAccountId && o._interestAccountId !== acc.id) continue;
        var per = String(o._interestPeriod || '');
        var same = (per === ym) || (String(o.date || '').slice(0, 7) === ym);
        if (!same) continue;
        // 실제 입금으로 교체/우선 반영
        o.amount = Math.max(0, Math.round(Number(tx.amount) || 0));
        o.date = date;
        if (tx.title) o.title = tx.title;
        o.note = String(o.note || '') + ' · 실제 입금 반영';
        o._interestActual = true;
        delete o._interestAuto;
        try { localStorage.setItem(k, JSON.stringify(o)); } catch (e2) {}
        try { localStorage.removeItem(tx.id); } catch (e3) {}
        merged = true; autoId = k;
        break;
      }
    } catch (e4) {}
    if (acc) {
      if (acc.type === 'parking') {
        if (acc.cycle === 'daily') acc.lastPaidDate = date; else acc.lastPaidYm = ym;
      } else if (isYmd(acc.maturityDate) && date >= acc.maturityDate) {
        acc.maturedPaid = true;
      }
      if (merged) {
        // 교체된 tx 에 실제 표시
        try { var ao = JSON.parse(localStorage.getItem(autoId) || 'null'); if (ao) { ao._interestAccountId = acc.id; ao._interestPeriod = ym; localStorage.setItem(autoId, JSON.stringify(ao)); } } catch (e5) {}
      }
      saveAll(all);
    }
    if (merged) {
      try { if (window.WooriAIApp && typeof window.WooriAIApp.reloadAll === 'function') window.WooriAIApp.reloadAll(); } catch (e6) {}
      return { merged: true, autoId: autoId, accountId: acc ? acc.id : '' };
    }
    return { merged: false, accountId: acc ? acc.id : '' };
  }

  /** [지금 받기 기록] 수동 버튼 — 현재 예상 이자를 수입으로 기록하고 지급 완료 처리 */
  function recordNow(id) {
    var all = list();
    var acc = null; for (var i = 0; i < all.length; i++) if (all[i].id === id) { acc = all[i]; break; }
    if (!acc) return { ok: false, message: '이자 통장을 찾지 못했어요.' };
    var c = calc(acc, todayIso());
    var amt = acc.type === 'parking' ? (acc.cycle === 'daily' ? c.daily : c.monthlyExpected) : c.maturity;
    if (!(amt > 0)) amt = acc.type === 'parking' ? c.monthly : c.maturity;
    var today = todayIso();
    var tx = recordIncome(acc, { date: today, amount: amt, period: acc.type === 'parking' ? (acc.cycle === 'daily' ? today : today.slice(0, 7)) : today.slice(0, 7), label: acc.type === 'parking' ? (acc.cycle === 'daily' ? '일 이자' : '월 이자') : '만기 이자' });
    if (tx) {
      tx.note = String(tx.note || '').replace('자동 기입', '기록') + ' · [지금 받기]';
      tx._interestActual = true; delete tx._interestAuto;
      try { localStorage.setItem(tx.id, JSON.stringify(tx)); } catch (e) {}
      if (acc.type === 'parking') { if (acc.cycle === 'daily') acc.lastPaidDate = today; else acc.lastPaidYm = today.slice(0, 7); acc.balanceDate = today; acc.accrued = 0; }
      else acc.maturedPaid = true;
      saveAll(all);
      notifyChanged([tx]);
      return { ok: true, tx: tx, message: '💰 ' + tx.title + ' ' + fmt(tx.amount) + '원을 수입으로 기록했어요' };
    }
    return { ok: false, message: '기록할 이자가 없어요.' };
  }

  /** 만기 임박 · 지급일 도래 알림 칩 (오늘 챙길 일) */
  function alertChips(todayStr) {
    var today = isYmd(todayStr) ? todayStr : todayIso();
    var out = [];
    list().forEach(function (acc) {
      var c = calc(acc, today);
      if (acc.type === 'parking') {
        if (c.dueNow) {
          var est = acc.cycle === 'daily' ? c.daily : c.monthlyExpected;
          out.push({ id: 'int_' + acc.id, accountId: acc.id, kind: 'due', level: 'mid', title: acc.name + ' 이자 지급일', text: acc.name + ' 이자 ' + fmtWonShort(est) + ' 지급일' });
        }
      } else if (!acc.maturedPaid && isYmd(acc.maturityDate)) {
        var dl = c.daysLeft;
        if (dl !== null && dl >= 0 && dl <= 30) {
          out.push({ id: 'int_' + acc.id, accountId: acc.id, kind: 'maturity', level: dl <= 7 ? 'high' : 'mid', title: acc.name + ' 만기 ' + (dl === 0 ? '오늘' : 'D-' + dl), text: acc.name + ' 만기 ' + (dl === 0 ? '오늘' : 'D-' + dl) });
        } else if (dl !== null && dl < 0) {
          out.push({ id: 'int_' + acc.id, accountId: acc.id, kind: 'maturity', level: 'high', title: acc.name + ' 만기 지남', text: acc.name + ' 만기 지남' });
        }
      }
    });
    out.sort(function (a, b) { return (b.level === 'high' ? 1 : 0) - (a.level === 'high' ? 1 : 0); });
    return out.slice(0, 3);
  }

  function kindOf(name) {
    var s = String(name || '');
    if (/세이프박스/.test(s)) return '세이프박스';
    if (/저금통/.test(s)) return '저금통';
    if (/플러스박스/.test(s)) return '플러스박스';
    if (/파킹/.test(s)) return '파킹통장';
    if (/적금/.test(s)) return '적금';
    if (/정기예금|예금/.test(s)) return '정기예금';
    return '파킹통장';
  }
  function typeOfKind(kind) {
    if (kind === '적금' || kind === '정기예금') return kind === '적금' ? 'installment' : 'deposit';
    return 'parking';
  }

  window.WooriInterest = {
    version: '1.0.0',
    KEY: KEY,
    TAX_RATE: TAX_RATE,
    TAX_LABEL: TAX_LABEL,
    DICT: DICT,
    KEYWORDS: KEYWORDS,
    TYPES: TYPES,
    KINDS: KINDS,
    todayIso: todayIso,
    addDays: addDays,
    addMonths: addMonths,
    daysBetween: daysBetween,
    list: list,
    findById: findById,
    upsert: upsert,
    remove: remove,
    calc: calc,
    kindOf: kindOf,
    typeOfKind: typeOfKind,
    parseRate: parseRate,
    parseTaxHint: parseTaxHint,
    extractWon: extractWon,
    parseSetupText: parseSetupText,
    parseInterestDeposit: parseInterestDeposit,
    isInterestText: isInterestText,
    runAutoPayouts: runAutoPayouts,
    recordNow: recordNow,
    applyBalanceChange: applyBalanceChange,
    applyTransferTx: applyTransferTx,
    reconcileActual: reconcileActual,
    accountMatchesText: accountMatchesText,
    findAccountForText: findAccountForText,
    alertChips: alertChips,
    _fmt: fmt
  };

  /* 앱을 열 때(로드·다시 보기) 지급일/만기일 도래분 자동 기입 — 중복은 lastPaid 로 막는다 */
  function bootRun() { setTimeout(function () { try { runAutoPayouts(); } catch (e) {} }, 900); }
  try {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootRun); else bootRun();
    document.addEventListener('visibilitychange', function () { try { if (document.visibilityState === 'visible') setTimeout(function () { try { runAutoPayouts(); } catch (e) {} }, 300); } catch (e0) {} });
  } catch (eBoot) {}
})();
