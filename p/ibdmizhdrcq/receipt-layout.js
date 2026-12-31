/* ============================================================
 * 포켓집사 — 🧾 좌표 기반 한국 영수증 논리줄 재구성 + 산술 검산 (receipt-layout.js) · v1.0.220
 * ------------------------------------------------------------
 * 0MB · 0원 · 기기 안 전용 (외부 전송 0 · 모델 0)
 *
 * ① OCR bounding box(정규화 0~1 또는 픽셀)들의 Y 중심점을 기준으로 논리 줄(row)을 재구성한다.
 *    · 살짝 기울어진(회전) 영수증은 왼쪽 상품명 ↔ 오른쪽 금액 박스의 Y 기울기(기울기 계수)를 추정해
 *      먼저 보정(deskew)한 뒤 묶으므로 오른쪽 가격이 이웃 줄로 밀리지 않는다.
 *    · 구겨진 영수증처럼 접힘으로 이름 줄과 가격 줄이 위아래로 갈라져도, 가격만 있는 줄을
 *      바로 위 이름만 있는 줄과 짝지어 준다.
 * ② 왼쪽 상품명 ↔ 오른쪽 끝 금액/수량/단가 짝짓기 (단위: 개·입·구·팩·봉·병·캔·포·세트·박스).
 * ③ 결정적 산술 검산:
 *    · 단가 × 수량 = 금액
 *    · 항목 합 = 결제 총액 (할인·부가세·공급가 반영, ±1원 반올림 허용)
 *    · 결과 배지: '합계 검산 ✓' 또는 '⚠️ 합계 차이 N원 확인 필요'
 *
 * · 입력: [{ text, bbox:{x,y,w,h}, rotation }] — PP-OCRv6 / Tesseract / ML Kit(박스 없음 → 기존 정규식 파서 폴백)
 * · 참고 패턴: Receipto(MIT) · ocr-poc(Apache-2.0) · ReceiptLens(MIT) 의 아이디어/설계를 참고해
 *   포켓집사용으로 새로 작성한 순수 JS (외부 코드 복사 없음).
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.220';

  function toNum(tok) {
    var s = String(tok == null ? '' : tok).replace(/원/g, '').replace(/[^\d.,]/g, '');
    if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
    var n = parseInt(s.replace(/[^\d]/g, ''), 10);
    return isNaN(n) ? 0 : n;
  }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(Number(n || 0)); } }
  function compact(s) { return String(s == null ? '' : s).replace(/\s+/g, ''); }
  function median(arr) {
    if (!arr || !arr.length) return 0;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var m = a.length >> 1;
    return (a.length % 2) ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  /* ---------------- 1. 블록 정규화 ---------------- */
  function normalizeBlocks(blocks) {
    var pre = [], needScale = false, maxX = 0, maxY = 0;
    if (!Array.isArray(blocks)) return [];
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i]; if (!b) continue;
      var tx = String(b.text != null ? b.text : (b.t != null ? b.t : '')).replace(/\s+/g, ' ').trim();
      if (!tx) continue;
      var bb = b.bbox || b.box || b.rect || null;
      var x = 0, y = 0, w = 0, h = 0;
      if (bb && typeof bb === 'object') {
        if (bb.x != null && bb.w != null) { x = Number(bb.x); y = Number(bb.y); w = Number(bb.w); h = Number(bb.h); }
        else if (bb.x0 != null && bb.x1 != null) { x = Number(bb.x0); y = Number(bb.y0); w = Number(bb.x1) - x; h = Number(bb.y1) - y; }
      } else if (b.x != null && b.w != null) { x = Number(b.x); y = Number(b.y); w = Number(b.w); h = Number(b.h); }
      if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) continue;
      if (x + w > 1.6 || y + h > 1.6) {
        needScale = true;
        if (x + w > maxX) maxX = x + w;
        if (y + h > maxY) maxY = y + h;
      }
      pre.push({ text: tx, x: x, y: y, w: w, h: h, score: (b.score != null ? Number(b.score) : (b.confidence != null ? Number(b.confidence) : 1)) });
    }
    if (needScale) {
      maxX = maxX || 1; maxY = maxY || 1;
      for (var j = 0; j < pre.length; j++) { pre[j].x /= maxX; pre[j].y /= maxY; pre[j].w /= maxX; pre[j].h /= maxY; }
    }
    var out = [];
    for (var k = 0; k < pre.length; k++) {
      var p = pre[k];
      p.h = Math.max(p.h, 0.004);
      p.x2 = p.x + p.w; p.xc = p.x + p.w / 2;
      p.yc = p.y + p.h / 2; p.ya = p.yc;   // ya = 기울기 보정된 중심
      out.push(p);
    }
    return out;
  }

  /* ---------------- 2. 기울기(회전) 계수 추정 ----------------
   * 후보 기울기 s 마다 y' = yc − s·(xc−0.5) 로 접어(cluster) 보고, 좌우 박스가 한 줄로 잘 묶일수록
   * 점수(Σ n²)가 커진다. 가장 잘 묶이는 s 를 고른다(단일 박스 줄만 있으면 모든 s 점수가 같아 0 유지). */
  function clusterScoreForSlope(items, slope, tol) {
    var arr = [];
    for (var i = 0; i < items.length; i++) arr.push({ y: items[i].yc - slope * (items[i].xc - 0.5), x: items[i].xc });
    arr.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var rows = [], score = 0, spread = 0;
    for (var k = 0; k < arr.length; k++) {
      var y = arr[k].y, row = rows.length ? rows[rows.length - 1] : null;
      if (row && Math.abs(y - row.mean) <= tol) {
        row.ys.push(y);
        row.mean = (row.mean * row.n + y) / (row.n + 1); row.n++;
      } else rows.push({ mean: y, n: 1, ys: [y] });
    }
    for (var r = 0; r < rows.length; r++) {
      score += rows[r].n * rows[r].n;
      var row = rows[r];
      for (var q = 0; q < row.ys.length; q++) { var dy = row.ys[q] - row.mean; spread += dy * dy; }
    }
    return { score: score, spread: spread };
  }
  function estimateSkew(items, medH) {
    if (items.length < 2) return 0;
    var tol = Math.max(medH * 0.55, 0.003);
    var base = clusterScoreForSlope(items, 0, tol);
    function better(cand, s, cur, curS) {
      if (cand.score > cur.score + 1e-9) return true;
      if (cand.score < cur.score - 1e-9) return false;
      if (cand.spread < cur.spread - 1e-12) return true;
      if (cand.spread > cur.spread + 1e-12) return false;
      return Math.abs(s) < Math.abs(curS) - 1e-12;
    }
    var bestS = 0, best = base;
    for (var s = -0.09; s <= 0.0901; s += 0.002) {
      if (Math.abs(s) < 0.001) continue;
      var c = clusterScoreForSlope(items, s, tol);
      if (better(c, s, best, bestS)) { best = c; bestS = s; }
    }
    if (bestS === 0 || best.score < base.score + 2) return 0;   // 최소 1쌍(점수 +2) 이상 묶여야 기울기로 인정
    if (Math.abs(bestS) < 0.002) return 0;
    // 정밀 보정(±0.002 범위, 0.0005 간격)
    var fine = bestS, fineC = best;
    for (var d = -0.002; d <= 0.00201; d += 0.0005) {
      var sd = bestS + d; var cd = clusterScoreForSlope(items, sd, tol);
      if (better(cd, sd, fineC, fine)) { fineC = cd; fine = sd; }
    }
    return fine;
  }

  /* ---------------- 3. 논리 줄 재구성 ---------------- */
  function reconstructRows(blocks, opts) {
    opts = opts || {};
    var items = blocks;
    if (!Array.isArray(items) || !items.length) return { rows: [], text: '', skewSlope: 0, medH: 0.02 };
    // 아직 정규화 전(bbox 원본)이면 정규화부터
    if (items[0].yc == null || items[0].x2 == null) items = normalizeBlocks(items);
    if (!items.length) return { rows: [], text: '', skewSlope: 0, medH: 0.02 };
    items = items.map(function (x) { return Object.assign({}, x); });
    var hs = items.map(function (x) { return x.h; });
    var medH = median(hs) || 0.02;
    var slope = (opts.deskew === false) ? 0 : estimateSkew(items, medH);
    for (var i = 0; i < items.length; i++) items[i].ya = items[i].yc - slope * (items[i].xc - 0.5);

    var tol = Math.max(medH * 0.6, 0.003);
    if (opts.tolerance && opts.tolerance > 0) tol = opts.tolerance;
    var sorted = items.slice().sort(function (a, b) { return a.ya - b.ya || a.x - b.x; });
    var rows = [];
    for (var s = 0; s < sorted.length; s++) {
      var it = sorted[s], best = null, bd = 1e9;
      for (var r = 0; r < rows.length; r++) {
        var d = Math.abs(it.ya - rows[r].ya);
        if (d <= tol && d < bd) { bd = d; best = rows[r]; }
      }
      if (best) {
        best.parts.push(it);
        best.ya = (best.ya * (best.parts.length - 1) + it.ya) / best.parts.length;
      } else {
        rows.push({ ya: it.ya, parts: [it] });
      }
    }
    rows.forEach(function (row) {
      row.parts.sort(function (a, b) { return a.x - b.x; });
      row.text = row.parts.map(function (p) { return p.text; }).join(' ');
      row.y = Math.min.apply(null, row.parts.map(function (p) { return p.y; }));
      row.bottom = Math.max.apply(null, row.parts.map(function (p) { return p.y + p.h; }));
    });
    rows.sort(function (a, b) { return a.ya - b.ya; });
    var text = rows.map(function (x) { return x.text; }).join('\n');
    return { rows: rows, text: text, skewSlope: slope, medH: medH, tolerance: tol };
  }

  /* ---------------- 4. 숫자 토큰 추출 ---------------- */
  var NUM_RE = /(?:[xX×]\s*)?(\d{1,3}(?:,\d{3})+|\d{1,7})(?:\s*(원|개|입|구|팩|봉|병|캔|포|세트|박스|EA|ea))?/g;
  var QTY_SUFFIX_RE = /^(개|입|구|팩|봉|병|캔|포|세트|박스|EA|ea)$/;

  function extractNumbers(line) {
    var s = String(line == null ? '' : line);
    var out = [], m;
    NUM_RE.lastIndex = 0;
    while ((m = NUM_RE.exec(s))) {
      var st = m.index, en = NUM_RE.lastIndex;
      var raw = m[0], suf = m[2] || '';
      var val = toNum(m[1]);
      if (!(val >= 0)) continue;
      var before = st > 0 ? s.charAt(st - 1) : '';
      var after = en < s.length ? s.charAt(en) : '';
      var before2 = st > 1 ? s.charAt(st - 2) : '';
      // 단어·단위 내부 숫자 배제: 92g, 500ml, A1B 같은 토큰
      if (before && /[0-9A-Za-z가-힣]/.test(before) && !/^[xX×]/.test(raw)) continue;
      if (after && /[A-Za-z가-힣%]/.test(after)) continue;
      // 소수(2.5kg)·날짜·전화번호 조각 배제
      if (after === '.' && /\d/.test(s.charAt(en + 1))) continue;
      if (before === '.' && /\d/.test(before2)) continue;
      if (before === '-' || after === '-') {
        if (/\d{4}[-.\/]\d{1,2}[-.\/]\d{1,2}/.test(s) || /\d{2,4}-\d{3,4}-\d{4}/.test(s)) continue;
      }
      if (!m[1].includes(',') && m[1].length >= 8) continue;   // 바코드·주문번호 자리
      if (/^0\d+$/.test(m[1]) && m[1].length >= 3 && !suf) continue;  // 내부 코드
      out.push({ val: val, raw: raw.trim(), start: st, end: en, suffix: suf });
    }
    return out;
  }

  /* ---------------- 5. 줄 분류 (총액/할인/부가세/헤더) ---------------- */
  var META_PREFIX_RE = /^(영수증|품명|상품명|수량|단가|금액|일자|일시|번호|매장|사업자|대표|주소|전화|TEL|Tel|POS|계산원|캐셔|승인번호|가맹점|카드번호|할부|매출전표|신용승인|체크승인|현금영수증|소득공제|위챗|알리페이|감사합니다|교환|반품|영수증번호|주문번호|테이블|바코드|사원|매장명)/;
  var META_ANY_RE = /(사업자등록번호|사업자번호|대표자|전화번호|주소|매장명|영수증번호|주문번호|승인번호|가맹점번호|카드번호|신용승인|체크승인|현금영수증|소득공제|감사합니다|교환및환불|반품|바코드|매출전표)/;

  function classifyTotalLine(c) {
    if (!c) return '';
    if (/^(할인|쿠폰|즉시할인|제휴할인|청구할인|멤버십할인|할인금액|총할인|DC)/.test(c)) return 'discount';
    if (/^(부가세|세액|VAT)/i.test(c)) return 'vat';
    if (/^(공급가액|공급가|과세물품가액|과세물품가|과세가액|과세대상금액)/.test(c)) return 'supply';
    if (/^(면세물품|면세품목|면세물품가액|면세)/.test(c)) return 'taxparts';
    if (/^(과세물품|과세합계|과세)/.test(c)) return 'taxparts';
    if (/^(소계|상품합계|품목합계)/.test(c)) return 'subtotal';
    if (/^(신용카드|체크카드|카드결제|카드승인|현금결제|현금|현금영수증|신용승인|체크승인|위챗|알리페이|간편결제|페이결제)/.test(c)) return 'paid';
    if (/^(거스름|받은금액|받은돈|투입금|현금입금)/.test(c)) return 'change';
    if (/^(포인트|적립|사용포인트|적립포인트|발생포인트|사용가능포인트)/.test(c)) return 'points';
    if (/^(봉사료)/.test(c)) return 'misc';
    if (/^(합계|총계|총액|총합계|총구매액|구매합계|구매금액|합계금액|합계액|결제금액|결제대금|결제금액합계|받을금액|받을돈|납부할금액|납부금액|청구금액|총결제금액|총결제|공급대가|총매출액|매출액|총금액|판매금액|총액합계)/.test(c)) return 'total';
    if (/^(합계금액|총합)/.test(c)) return 'total';
    return '';
  }
  function totalPriority(c) {
    if (/^(결제금액|결제대금|결제금액합계|받을금액|받을돈|납부할금액|납부금액|청구금액|총결제금액|총결제)/.test(c)) return 3;
    if (/^(총액|총합계|총구매액|구매합계|구매금액|합계금액|공급대가|총계|총금액|총액합계)/.test(c)) return 2;
    return 1; // 합계·총합
  }

  function cleanItemNameLay(raw) {
    var s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    s = s.replace(/^\s*\d{2,4}[.)\-]\s+/, '');
    s = s.replace(/^\s*\d{2,4}\s+(?=[가-힣A-Za-z*＊※·\[\(])/, '');
    s = s.replace(/^\s*\d{8,14}\s+/, '');
    s = s.replace(/^[\s*＊+＋«»xX※•·●○■□◆◇★☆\-–—:]+/, '');
    s = s.replace(/[\s*＊+＋«»※•·●○■□◆◇★☆\-–—:=]+$/, '');
    s = s.replace(/\s+[xX×]$/, '');
    s = s.replace(/\s{2,}/g, ' ').trim();
    return s;
  }
  function isGoodItemName(name) {
    if (!name) return false;
    if (name.length < 1 || name.length > 48) return false;
    if (!/[가-힣A-Za-z]/.test(name)) return false;
    if (/^[=\\\|~^<>©®™”’"'`]+/.test(name)) return false;
    if (META_PREFIX_RE.test(compact(name))) return false;
    if (META_ANY_RE.test(compact(name))) return false;
    if (classifyTotalLine(compact(name))) return false;
    return true;
  }

  function buildItemFromNums(name, nums) {
    if (!nums || !nums.length) return null;
    function isQtyTok(t) { return QTY_SUFFIX_RE.test(t.suffix || '') || /^[xX×]/.test(t.raw || ''); }
    // 수량 표기가 붙은 토큰(2개·x2·3입)은 먼저 떼어 둔다 (금액 뒤에 붙는 "1,500원 x2" 도 처리)
    var qtyTok = null, rest = [];
    for (var i = 0; i < nums.length; i++) {
      if (!qtyTok && isQtyTok(nums[i])) { qtyTok = nums[i]; continue; }
      rest.push(nums[i]);
    }
    if (!rest.length) return null;
    // 수량 토큰이 금액 뒤에 오면 "단가 x수량" (예: 우유 2,000 x2 → 2,000×2=4,000)
    var qtyTrailing = !!qtyTok && nums.indexOf(qtyTok) > nums.lastIndexOf(rest[rest.length - 1]);
    if (qtyTrailing) {
      var u0 = rest[rest.length - 1].val; var q0 = Math.max(1, qtyTok.val);
      var a0 = u0 * q0;
      if (!(u0 >= 100 && a0 <= 50000000)) return null;
      return { name: name, qty: q0, unitPrice: Math.round(u0), amount: Math.round(a0) };
    }
    var amt = rest[rest.length - 1].val;
    if (!(amt >= 100 && amt <= 50000000)) return null;
    var qty = 1, unit = amt;
    if (qtyTok) {
      qty = Math.max(1, qtyTok.val);
      if (rest.length >= 2) unit = rest[rest.length - 2].val;
      else unit = (amt % qty === 0) ? amt / qty : Math.round(amt / qty);
      if (unit <= 0) unit = amt;
      return { name: name, qty: qty, unitPrice: Math.round(unit), amount: Math.round(amt) };
    }
    var tail = (rest.length > 3) ? rest.slice(rest.length - 3) : rest;
    if (tail.length >= 3) {
      var a = tail[tail.length - 3], b = tail[tail.length - 2];
      if (a.val * b.val === amt) {
        if (b.val <= 99 && a.val > 99) { unit = a.val; qty = b.val; }
        else if (a.val <= 99 && b.val > 99) { unit = b.val; qty = a.val; }
        else { unit = a.val; qty = Math.max(1, b.val); }
      } else { unit = a.val; qty = Math.max(1, b.val); }
      if (unit <= 0) unit = amt;
      if (qty <= 0) qty = 1;
    } else if (tail.length === 2) {
      var x = tail[0];
      if (x.val >= 1 && x.val <= 99 && x.val < amt && amt % x.val === 0 && (amt / x.val) >= 100) {
        qty = x.val; unit = amt / qty;
      } else {
        unit = x.val;
        if (unit > 0 && amt % unit === 0) { var q = amt / unit; if (q >= 1 && q <= 999) qty = q; }
        if (unit <= 0) unit = amt;
      }
    }
    return { name: name, qty: Math.max(1, Math.round(qty)), unitPrice: Math.round(unit), amount: Math.round(amt) };
  }

  /* ---------------- 6. 줄 → 품목/총액 파싱 ---------------- */
  function parseRows(rows, opts) {
    opts = opts || {};
    var items = [];
    var totals = { total: 0, totalLabel: '', totalPriority: 0, subtotal: 0, discount: 0, vat: 0, supply: 0, paid: 0, change: 0, points: 0 };
    var pendingName = '', pendingRow = -1;
    rows = rows || [];

    function recordTotal(kind, cLine, nums) {
      if (!nums || !nums.length) return;
      var v = 0;
      for (var i = nums.length - 1; i >= 0; i--) { if (nums[i].val >= 100 || nums[i].val === 0) { v = nums[i].val; break; } }
      if (!v) v = nums[nums.length - 1].val;
      if (!(v > 0)) return;
      if (kind === 'discount') { totals.discount += v; return; }
      if (kind === 'vat') { totals.vat = v; return; }
      if (kind === 'supply') { totals.supply = v; return; }
      if (kind === 'subtotal') { totals.subtotal = v; return; }
      if (kind === 'paid') { totals.paid += v; return; }
      if (kind === 'change') { totals.change = v; return; }
      if (kind === 'points') { totals.points += v; return; }
      if (kind === 'total') {
        var pr = totalPriority(cLine);
        if (pr > totals.totalPriority || (pr === totals.totalPriority && pr >= 1)) {
          totals.total = v; totals.totalPriority = pr; totals.totalLabel = cLine.slice(0, 16);
        }
      }
    }

    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var line = row && row.text != null ? String(row.text).replace(/\s+/g, ' ').trim() : '';
      if (!line) continue;
      var cLine = compact(line);
      // 날짜·시간·전화만 있는 줄
      if (/^\d{4}[-.\/]\d{1,2}[-.\/]\d{1,2}/.test(cLine)) { continue; }
      if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(cLine)) continue;
      if (/^\d{2,4}-\d{3,4}-\d{4}$/.test(cLine)) continue;

      // ① 총액·할인·부가세 등 합계 줄
      var tKind = classifyTotalLine(cLine);
      if (tKind) {
        recordTotal(tKind, cLine, extractNumbers(line));
        pendingName = ''; pendingRow = -1;
        continue;
      }
      // ② 헤더·안내·가맹점 정보 줄
      if (META_PREFIX_RE.test(cLine) || META_ANY_RE.test(cLine)) { pendingName = ''; pendingRow = -1; continue; }
      if (/^(영수증|receipt)/i.test(cLine)) { pendingName = ''; pendingRow = -1; continue; }

      // ③ 품목 줄 후보 — 줄 맨 앞 상품코드(2~14자리 + 공백)는 떼고 본다
      var work = line.replace(/^\s*\d{2,14}\s+(?=[가-힣A-Za-z*＊※·\[\(])/, '');
      var nums = extractNumbers(work);
      if (nums.length) {
        var cut = nums[0].start;
        var namePart = cleanItemNameLay(work.slice(0, cut));
        var it = null;
        if (isGoodItemName(namePart)) it = buildItemFromNums(namePart, nums);
        else if (pendingName && (i - pendingRow) <= 2) it = buildItemFromNums(pendingName, nums);
        if (it) { items.push(it); pendingName = ''; pendingRow = -1; continue; }
        // 금액만 있는 줄 → 바로 앞 이름 줄과 짝짓기
        if (pendingName && (i - pendingRow) <= 2) {
          var it2 = buildItemFromNums(pendingName, nums);
          if (it2) { items.push(it2); pendingName = ''; pendingRow = -1; continue; }
        }
        continue;
      }
      // ④ 숫자 없는 줄: 이름 후보(다음 줄 가격과 짝짓기 대비)
      var nmOnly = cleanItemNameLay(work);
      if (isGoodItemName(nmOnly)) { pendingName = nmOnly; pendingRow = i; }
      else { pendingName = ''; pendingRow = -1; }
    }
    // 결제수단(카드·현금)만 있고 합계 줄이 없으면 paid 합을 총액으로 사용
    if (!totals.total && totals.paid > 0) { totals.total = totals.paid; totals.totalLabel = '결제(카드·현금)'; totals.totalPriority = 2; }

    return { items: items, totals: totals };
  }

  /* ---------------- 7. 산술 검산 ---------------- */
  function verify(input, opts) {
    opts = opts || {};
    input = input || {};
    var items = Array.isArray(input.items) ? input.items : [];
    var totals = input.totals || {};
    var total = Number(totals.total) || 0;
    var discount = Number(totals.discount) || 0;
    var vat = Number(totals.vat) || 0;
    var supply = Number(totals.supply) || 0;
    var tol = (opts.tolerance != null) ? Number(opts.tolerance) : 1;

    var itemChecks = [], failed = [], checked = 0, sumItems = 0, priced = 0;
    items.forEach(function (it) {
      if (!it) return;
      var amt = Number(it.amount) || 0;
      if (!it.freeGift) sumItems += amt;
      var q = Number(it.qty) || 1, u = Number(it.unitPrice) || 0, a = amt;
      if (u > 0 && q > 0 && a > 0) {
        checked++; priced++;
        var exp = Math.round(u * q);
        var okU = Math.abs(exp - a) <= tol;
        if (!okU) failed.push({ name: it.name || '', qty: q, unitPrice: u, amount: a, expected: exp, diff: a - exp });
        itemChecks.push({ name: it.name || '', ok: okU });
      } else {
        itemChecks.push({ name: it.name || '', ok: null });
      }
    });

    var out = {
      ok: false, status: 'unknown', badge: '', detail: '',
      itemsCount: items.length, pricedCount: priced, sumItems: sumItems,
      total: total, discount: discount, vat: vat, supply: supply, diff: 0,
      checked: checked, failed: failed, itemChecks: itemChecks,
      discountApplied: false, vatApplied: false
    };

    if (!items.length) {
      if (total > 0) {
        out.status = 'no_items';
        out.badge = '합계 검산 — 품목 없음';
        out.detail = '결제 ' + fmt(total) + '원 · 품목 줄을 읽지 못했어요';
      } else {
        out.status = 'unknown';
        out.badge = '합계 검산 보류 — 자료 없음';
      }
      return out;
    }

    var unitFailBadge = '⚠️ 단가×수량 불일치 ' + failed.length + '건 확인 필요';
    var unitFailDetail = failed.length ? (failed[0].name + ' · ' + fmt(failed[0].unitPrice) + '원 × ' + failed[0].qty + ' = ' + fmt(failed[0].expected) + '원 (금액 ' + fmt(failed[0].amount) + '원)') : '';

    if (!(total > 0)) {
      if (failed.length) {
        out.status = 'unit_mismatch'; out.badge = unitFailBadge;
        out.detail = unitFailDetail + ' · 항목 합 ' + fmt(sumItems) + '원';
      } else {
        out.status = 'unknown'; out.badge = '합계 검산 보류 — 총액 미확인';
        out.detail = '단가×수량 ' + (checked - failed.length) + '/' + checked + ' ✓ · 항목 합 ' + fmt(sumItems) + '원';
      }
      return out;
    }

    // 총액 비교 후보: 항목 합 / 할인 반영 / 공급가+부가세 / 할인+공급가+부가세
    var candidates = [{ label: '항목 합', value: sumItems, discount: false }];
    if (discount > 0) candidates.push({ label: '할인 반영', value: sumItems - discount, discount: true });
    if (supply > 0 && vat > 0) {
      candidates.push({ label: '공급가+부가세', value: supply + vat, discount: false });
      if (discount > 0) candidates.push({ label: '할인+공급가+부가세', value: supply + vat - discount, discount: true });
    }
    var matched = null;
    for (var i = 0; i < candidates.length; i++) {
      if (Math.abs(candidates[i].value - total) <= tol) { matched = candidates[i]; break; }
    }

    if (!matched) {
      var base = discount > 0 ? sumItems - discount : sumItems;
      var diff = total - base;
      out.status = 'mismatch';
      out.diff = diff;
      out.badge = '⚠️ 합계 차이 ' + fmt(Math.abs(diff)) + '원 확인 필요';
      // v2.0.0: 할인이 없을 때 "항목 합 5,480원 = 5,480원"처럼 같은 금액이 두 번 찍히던 중복 문구 제거
      out.detail = '항목 합 ' + fmt(sumItems) + '원' + (discount > 0 ? ' − 할인 ' + fmt(discount) + '원 = ' + fmt(base) + '원' : '') + ' · 결제 ' + fmt(total) + '원 (' + (diff > 0 ? '+' : '−') + fmt(Math.abs(diff)) + '원 차이)';
      return out;
    }

    if (failed.length) {
      out.status = 'unit_mismatch';
      out.badge = unitFailBadge;
      out.detail = unitFailDetail + ' · 항목 합 ' + fmt(sumItems) + '원 = 결제 ' + fmt(total) + '원';
      return out;
    }

    out.ok = true;
    out.status = 'pass';
    out.badge = '합계 검산 ✓';
    out.discountApplied = !!matched.discount;
    out.vatApplied = (matched.label === '공급가+부가세' || matched.label === '할인+공급가+부가세');
    var parts = [];
    if (priced > 0) parts.push('단가×수량 ' + (checked - failed.length) + '/' + checked + ' ✓');
    parts.push('항목 합 ' + fmt(sumItems) + '원' + (matched.discount ? ' − 할인 ' + fmt(discount) + '원' : '') + ' = 결제 ' + fmt(total) + '원');
    out.detail = parts.join(' · ');
    return out;
  }

  /* ---------------- 8. 통합 실행 ---------------- */
  function analyze(blocks, opts) {
    opts = opts || {};
    var norm = normalizeBlocks(blocks);
    var rec = reconstructRows(norm, opts);
    var parsed = parseRows(rec.rows, opts);
    var v = verify({ items: parsed.items, totals: parsed.totals }, opts.verify || opts);
    return {
      version: VERSION,
      rows: rec.rows, lines: rec.rows.map(function (r) { return r.text; }), text: rec.text,
      items: parsed.items, totals: parsed.totals, verify: v,
      skewSlope: rec.skewSlope, medH: rec.medH, rowCount: rec.rows.length
    };
  }

  window.WooriReceiptLayout = {
    VERSION: VERSION,
    normalizeBlocks: normalizeBlocks,
    estimateSkew: estimateSkew,
    reconstructRows: reconstructRows,
    parseRows: parseRows,
    verify: verify,
    analyze: analyze,
    _internals: { toNum: toNum, fmt: fmt, median: median, extractNumbers: extractNumbers, classifyTotalLine: classifyTotalLine, cleanItemNameLay: cleanItemNameLay, isGoodItemName: isGoodItemName, buildItemFromNums: buildItemFromNums }
  };
})();
