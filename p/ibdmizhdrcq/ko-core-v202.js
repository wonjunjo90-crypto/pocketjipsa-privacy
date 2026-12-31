/* ============================================================
 * 포켓집사 — 🇰🇷 v2.0.2 한국어 핵심 무료 오픈소스 4종 (ko-core-v202.js · 순수 JS · 0MB · MIT/Apache 2.0)
 * ------------------------------------------------------------
 *  ① ko-chrono / eonje (MIT) 원칙 — 한국어 날짜·시간·반복·음력·공휴일·"3시" 모호함 감지
 *     · "내가 낼게"(결제자) · "24시 편의점"(영업시간) 오탐 방지
 *  ② ohgyun/korean-numbers (MIT) 방식 — "백이십삼만원"·"오만오천원" 한글 숫자 → 정수
 *  ③ krupalsai/docscan (MIT) 방식 — 흔들림(blur)·빛반사(glare)·어두움/과노출 3대 체크 → 1줄 안내
 *  ④ aijacob/uncrinkle (Apache 2.0 · 모델 0MB) 방식 — 구겨진/그림자 진 영수증·문서 평탄화·그림자 제거
 *  ※ PixelBlurDetector 모델(비상업용)은 사용하지 않는다.
 *  ※ 음력 변환은 공식 발표 앵커(2024~2028 설날·추석·부처님오신날)만 검증해 두고,
 *     그 밖의 해는 추정하지 않고 lunarVerified:false 로 표시한다(정확성 우선).
 * ============================================================ */
(function (root) {
  'use strict';
  var VERSION = '2.0.2';

  /* ---------------- ② 한글 숫자 → 정수 ---------------- */
  var DIGIT = { '영': 0, '공': 0, '일': 1, '하나': 1, '한': 1, '둘': 2, '두': 2, '이': 2, '셋': 3, '세': 3, '삼': 3, '넷': 4, '네': 4, '사': 4, '다섯': 5, '오': 5, '여섯': 6, '육': 6, '일곱': 7, '칠': 7, '여덟': 8, '팔': 8, '아홉': 9, '구': 9 };
  var UNIT_SMALL = { '십': 10, '백': 100, '천': 1000 };
  var UNIT_BIG = { '만': 10000, '억': 100000000, '조': 1000000000000 };
  function parseKoreanInteger(text) {
    var s = String(text || '').replace(/\s+/g, '').replace(/[원₩,]/g, '');
    if (!s) return null;
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    var total = 0, section = 0, num = null, any = false, i = 0;
    var keys = Object.keys(DIGIT).concat(Object.keys(UNIT_SMALL), Object.keys(UNIT_BIG)).sort(function (a, b) { return b.length - a.length; });
    while (i < s.length) {
      var hit = null;
      for (var k = 0; k < keys.length; k++) { if (s.substr(i, keys[k].length) === keys[k]) { hit = keys[k]; break; } }
      if (!hit) return null;
      any = true;
      i += hit.length;
      if (DIGIT[hit] != null) { num = (num == null ? 0 : num) + DIGIT[hit]; }
      else if (UNIT_SMALL[hit]) { section += (num == null ? 1 : num) * UNIT_SMALL[hit]; num = null; }
      else if (UNIT_BIG[hit]) { section += (num == null ? 0 : num); total += (section === 0 ? 1 : section) * UNIT_BIG[hit]; section = 0; num = null; }
    }
    var out = total + section + (num || 0);
    return any ? out : null;
  }
  /** "백이십삼만원" → 1230000 · "오만오천원" → 55000 · "3만 5천원" → 35000 · "만오천원" → 15000 */
  function parseKoreanMoney(text) {
    var raw = String(text || '').replace(/\s+/g, '');
    if (!raw) return null;
    var won = 0, matched = false;
    var re = /(\d+(?:\.\d+)?|[가-힣]+)?\s*(만|억|천|백|십)?/g, m;
    var s = raw.replace(/원$/, '').replace(/₩/g, '');
    // "3만 5천" 처럼 숫자+한글단위 혼용을 먼저 처리
    var mixed = /^(\d+(?:\.\d+)?(?:만|억|천|백|십)?[가-힣\d]*)$/.test(s);
    if (mixed && /\d/.test(s)) {
      var total = 0, cur = 0, rest = s, mm;
      var segRe = /(\d+(?:\.\d+)?)(만|억|천|백|십)?/g;
      while ((mm = segRe.exec(rest))) {
        matched = true;
        var n = Number(mm[1]); var u = mm[2];
        if (u === '억') total += n * 100000000;
        else if (u === '만') total += n * 10000;
        else if (u === '천') cur += n * 1000;
        else if (u === '백') cur += n * 100;
        else if (u === '십') cur += n * 10;
        else cur += n;
      }
      var leftover = rest.replace(segRe, '');
      if (leftover) { var lv = parseKoreanInteger(leftover); if (lv != null) cur += lv; }
      return total + cur;
    }
    // 순수 한글 숫자 ("백이십삼만", "오만오천", "만오천")
    var kor = s.replace(/[가-힣]+/g, function (w) { return w; });
    var parsed = parseKoreanInteger(kor);
    if (parsed != null) return parsed;
    return null;
  }
  /** "돈·금액으로 읽어야 하는가" — 날짜·시각(3시 30분)은 금액이 아니다 */
  function looksLikeMoneyText(text) {
    var t = String(text || '');
    if (/원(?![내래])/.test(t) || /₩|￦/.test(t)) return true;
    if (/\d\s*(만|억|천)\s*원|(만|억|천)\s*원/.test(t)) return true;
    return false;
  }

  /* ---------------- ① 한국어 날짜·시간 파서 (ko-chrono / eonje 원칙) ---------------- */
  var WEEKDAY = { '일': 0, '일요일': 0, '월': 1, '월요일': 1, '화': 2, '화요일': 2, '수': 3, '수요일': 3, '목': 4, '목요일': 4, '금': 5, '금요일': 5, '토': 6, '토요일': 6 };
  var FIXED_HOLIDAYS = { '01-01': '신정', '03-01': '삼일절', '05-05': '어린이날', '06-06': '현충일', '08-15': '광복절', '10-03': '개천절', '10-09': '한글날', '12-25': '크리스마스' };
  // 공식 발표 앵커(설날 · 추석 · 부처님오신날) — 검증된 2024~2028 만 음력 변환에 사용
  var LUNAR_ANCHORS = {
    2024: { '1-1': '2024-02-10', '8-15': '2024-09-17', '4-8': '2024-05-15' },
    2025: { '1-1': '2025-01-29', '8-15': '2025-10-06', '4-8': '2025-05-05' },
    2026: { '1-1': '2026-02-17', '8-15': '2026-09-25', '4-8': '2026-05-24' },
    2027: { '1-1': '2027-02-06', '8-15': '2027-09-15', '4-8': '2027-05-13' },
    2028: { '1-1': '2028-01-26', '8-15': '2028-10-03', '4-8': '2028-05-02' }
  };
  function pad2(n) { return String(n).padStart(2, '0'); }
  function isoOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function addDaysIso(iso, n) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso); if (!m) return iso; var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])); d.setDate(d.getDate() + Number(n)); return isoOf(d); }
  function baseDate(opts) { if (opts && opts.today) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(opts.today)); if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])); } var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
  function nearestWeekday(base, targetDow, which) {
    var diff = targetDow - base.getDay();
    if (which === 'next') { if (diff <= 0) diff += 7; }
    else if (which === 'last') { if (diff >= 0) diff -= 7; }
    else { if (diff < 0) diff += 7; }
    var d = new Date(base.getTime()); d.setDate(d.getDate() + diff); return d;
  }
  function lunarHolidayOf(year) {
    var a = LUNAR_ANCHORS[year]; if (!a) return [];
    var out = [];
    Object.keys(a).forEach(function (k) { out.push({ lunar: k, solar: a[k], name: k === '1-1' ? '설날' : (k === '8-15' ? '추석' : '부처님오신날') }); });
    return out;
  }
  function parseKoreanDateTime(text, opts) {
    opts = opts || {};
    var raw = String(text || '').replace(/\s+/g, ' ').trim();
    var base = baseDate(opts);
    var res = { raw: raw, date: '', time: '', ambiguous: false, needsQuestion: false, reasons: [], repeat: null, lunar: false, lunarVerified: true, holiday: '', isPayer: false, isBusinessHours: false, relative: '' };
    if (!raw) return res;

    // 오탐 방지 1 — "내가 낼게", "원준이가 냈어" 는 결제자(사람)이지 날짜가 아니다
    if (/(내가|제가|원준이|은희가|아빠가|엄마가|내일|누가)?\s*(낼게|낼께|낼거야|냈어|냈어요|결제할게|쏠게|쏜다)/.test(raw) && /(내가|제가|원준이|은희가|누가|내일)\s*(낼게|낼께|낼거야|냈어|냈어요|결제할게|쏠게|쏜다)/.test(raw)) {
      res.isPayer = true; res.reasons.push('payer_not_date');
    }
    // 오탐 방지 2 — "24시 편의점", "24시간 영업" 은 시각이 아니라 영업시간 표현
    if (/24\s*시(간)?\s*(편의점|마트|약국|식당|카페|영업|운영|개장|주차)/.test(raw) || /24\s*시간\s*(영업|운영)/.test(raw)) {
      res.isBusinessHours = true; res.reasons.push('business_hours_not_time');
    }

    // 반복
    if (/격주/.test(raw)) res.repeat = { freq: 'biweekly' };
    else if (/매일|매\s*일|날마다/.test(raw)) res.repeat = { freq: 'daily' };
    else if (/매주|매\s*주/.test(raw)) res.repeat = { freq: 'weekly' };
    else if (/매월|매달|매\s*달/.test(raw)) res.repeat = { freq: 'monthly' };
    else if (/매년|해마다/.test(raw)) res.repeat = { freq: 'yearly' };
    else if (/평일/.test(raw)) res.repeat = { freq: 'weekdays' };
    else if (/주말/.test(raw)) res.repeat = { freq: 'weekend' };

    // 상대 날짜
    var d = null; var rel = '';
    if (/(그끄제|그끄저께|그끄저|그끄제)/.test(raw)) { d = new Date(base.getTime()); d.setDate(d.getDate() - 3); rel = '그끄저께'; }
    else if (/(그제|그저께|그저께요|엊그제)/.test(raw)) { d = new Date(base.getTime()); d.setDate(d.getDate() - 2); rel = '그제'; }
    else if (/(어제|어제요|어저께|어제\s*밤|어제\s*저녁)/.test(raw)) { d = new Date(base.getTime()); d.setDate(d.getDate() - 1); rel = '어제'; }
    else if (/(오늘|금일|지금|방금)/.test(raw)) { d = new Date(base.getTime()); rel = '오늘'; }
    else if (/(내일모레|내일\s*모레|모레)/.test(raw)) { d = new Date(base.getTime()); d.setDate(d.getDate() + 2); rel = '모레'; }
    else if (/(내일(?!\s*(?:낼|거|게))|명일|(?:^|\s)낼(?:\s|$|에))/.test(raw)) { d = new Date(base.getTime()); d.setDate(d.getDate() + 1); rel = '내일'; }
    if (res.repeat == null) {
      var nDays = /(?:(\d+)\s*일\s*(?:뒤|후|전))/.exec(raw);
      if (nDays && !d) { d = new Date(base.getTime()); d.setDate(d.getDate() + (/(전)/.test(raw) ? -Number(nDays[1]) : Number(nDays[1]))); rel = nDays[1] + '일 ' + (/전/.test(raw) ? '전' : '후'); }
      var nWeeks = /(?:(\d+)\s*주\s*(?:뒤|후|전))/.exec(raw);
      if (nWeeks && !d) { d = new Date(base.getTime()); d.setDate(d.getDate() + (/(전)/.test(raw) ? -7 : 7) * Number(nWeeks[1])); rel = nWeeks[1] + '주 ' + (/전/.test(raw) ? '전' : '후'); }
    }
    // 주 + 요일
    var wkM = /(지난\s*주|이번\s*주|담\s*주|다음\s*주|저번\s*주)?\s*(일요일|월요일|화요일|수요일|목요일|금요일|토요일|[월화수목금토]요일)/.exec(raw);
    if (wkM && !d) {
      var which = /지난|저번/.test(wkM[1] || '') ? 'last' : (/담|다음/.test(wkM[1] || '') ? 'next' : 'this');
      d = nearestWeekday(base, WEEKDAY[wkM[2]], which); rel = (wkM[1] ? wkM[1].trim() + ' ' : '') + wkM[2];
    }
    // 절대 날짜 YYYY-MM-DD / YYYY.M.D / YYYY년 M월 D일
    var abs = /(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})\s*일?/.exec(raw);
    if (abs && !d) { d = new Date(Number(abs[1]), Number(abs[2]) - 1, Number(abs[3])); }
    // 월·일 (연도 생략)
    if (!d) {
      var md = /(?:^|\s)(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(raw) || /(?:^|\s)(\d{1,2})\s*\/\s*(\d{1,2})(?:\s|$)/.exec(raw);
      if (md) {
        var mo = Number(md[1]), dd = Number(md[2]);
        if (mo >= 1 && mo <= 12 && dd >= 1 && dd <= 31) { d = new Date(base.getFullYear(), mo - 1, dd); if (d.getTime() < base.getTime() - 180 * 86400000) d.setFullYear(d.getFullYear() + 1); }
      }
    }
    // 지난달 말 / 이번 달 초
    if (!d && /(지난달|저번\s*달)\s*(말|초)?/.test(raw)) { var mut = new Date(base.getFullYear(), base.getMonth(), 0); d = /초/.test(raw) ? new Date(base.getFullYear(), base.getMonth() - 1, 1) : mut; }
    // 음력 — 검증된 앵커 연도만 변환, 그 외는 추정 금지
    var lm = /음력\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?/.exec(raw);
    if (lm) {
      res.lunar = true;
      var lkey = Number(lm[1]) + '-' + Number(lm[2]);
      var anchors = LUNAR_ANCHORS[base.getFullYear()] || null;
      var solar = anchors ? anchors[lkey] : null;
      if (solar) { d = new Date(solar.slice(0, 4), Number(solar.slice(5, 7)) - 1, Number(solar.slice(8, 10))); }
      else { res.lunarVerified = false; res.needsQuestion = true; res.reasons.push('lunar_unverified_year'); }
    }
    if (d) { res.date = isoOf(d); res.relative = rel; }

    // 시간 — 오전/오후/저녁/밤/새벽 + N시 (M분)
    var tM = /(오전|오후|아침|점심|저녁|밤|새벽|낮)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?(?:\s*(\d{1,2})\s*:\s*(\d{2}))?/.exec(raw);
    if (tM && !res.isBusinessHours && !(res.isPayer && !tM[1])) {
      var hh = Number(tM[2]); var mi = Number(tM[3] || tM[5] || 0); var ap = tM[1] || '';
      if (hh >= 0 && hh <= 24 && mi >= 0 && mi <= 59) {
        if (hh === 24) { hh = 0; res.reasons.push('midnight_24'); }
        if (!ap && hh >= 1 && hh <= 12) { res.ambiguous = true; res.reasons.push('hour_ambiguous_am_pm'); }
        if (/오후|저녁|밤/.test(ap) && hh < 12) hh += 12;
        if (/낮/.test(ap) && hh < 12 && hh >= 6) hh += 12;
        if (/새벽/.test(ap) && hh === 12) hh = 0;
        res.time = pad2(hh) + ':' + pad2(mi);
      }
    }
    // 공휴일
    if (res.date) {
      var mmdd = res.date.slice(5);
      if (FIXED_HOLIDAYS[mmdd]) res.holiday = FIXED_HOLIDAYS[mmdd];
      else {
        var yr = Number(res.date.slice(0, 4));
        var lh = lunarHolidayOf(yr).filter(function (x) { return x.solar === res.date; })[0];
        if (lh) res.holiday = lh.name;
      }
    }
    if (res.ambiguous && !res.time) res.needsQuestion = true;
    if (res.ambiguous) { res.needsQuestion = true; res.question = '오전 ' + res.raw.match(/(\d{1,2})\s*시/)[1] + '시인가요, 오후인가요?'; }
    return res;
  }

  /* ---------------- ③ docscan 방식 — 흔들림·빛반사·어두움 3대 체크 ---------------- */
  function checkDocumentQuality(img, opts) {
    opts = opts || {};
    if (!img || !img.data || !img.width || !img.height) return { ok: false, issues: [], message: '', checks: null };
    var w = img.width, h = img.height, data = img.data;
    var step = Math.max(1, Math.floor(Math.min(w, h) / 160));
    var sum = 0, n = 0, dark = 0, bright = 0;
    var gray = new Float32Array(Math.ceil(w / step) * Math.ceil(h / step));
    var gw = Math.ceil(w / step);
    for (var y = 0; y < h; y += step) {
      for (var x = 0; x < w; x += step) {
        var idx = (y * w + x) * 4;
        var lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        sum += lum; n++;
        if (lum < 45) dark++;
        if (lum > 245) bright++;
        gray[Math.floor(y / step) * gw + Math.floor(x / step)] = lum;
      }
    }
    var mean = sum / n;
    var darkRatio = dark / n, brightRatio = bright / n;
    // 라플라시안 분산(흔들림) — 표본 그레이 이미지
    var gh = Math.ceil(h / step), lapSum = 0, lapSq = 0, lapN = 0;
    for (var yy = 1; yy < gh - 1; yy++) {
      for (var xx = 1; xx < gw - 1; xx++) {
        var i2 = yy * gw + xx;
        var lap = 4 * gray[i2] - gray[i2 - 1] - gray[i2 + 1] - gray[i2 - gw] - gray[i2 + gw];
        lapSum += lap; lapSq += lap * lap; lapN++;
      }
    }
    var lapMean = lapN ? lapSum / lapN : 0;
    var blurVar = lapN ? (lapSq / lapN - lapMean * lapMean) : 0;
    var checks = {
      meanLuminance: Math.round(mean), darkRatio: Math.round(darkRatio * 100) / 100, glareRatio: Math.round(brightRatio * 100) / 100,
      sharpness: Math.round(blurVar)
    };
    var issues = [];
    if (blurVar < (opts.blurMin != null ? opts.blurMin : 60)) issues.push({ code: 'blur', message: '잠깐 멈춰 주세요 — 살짝 흔들렸어요' });
    if (brightRatio > (opts.glareMax != null ? opts.glareMax : 0.06)) issues.push({ code: 'glare', message: '살짝 기울여 주세요 — 빛이 반사됐어요' });
    if (mean < (opts.darkMin != null ? opts.darkMin : 55) || darkRatio > 0.45) issues.push({ code: 'dark', message: '조명을 밝게 해 주세요 — 너무 어두워요' });
    if (mean > (opts.brightMax != null ? opts.brightMax : 225)) issues.push({ code: 'overexposed', message: '그림자가 지지 않게 살짝 가려 주세요' });
    return { ok: issues.length === 0, issues: issues, message: issues.length ? issues[0].message : '', checks: checks };
  }

  /* ---------------- ④ uncrinkle 방식 — 그림자 제거·평탄화 (모델 0MB) ---------------- */
  /** 국소 배경(조명)을 블록 95백분위로 추정해 나눗셈 보정 → 구겨짐 그림자·조명 불균일 완화 */
  function flattenDocument(img, opts) {
    opts = opts || {};
    if (!img || !img.data || !img.width || !img.height) return null;
    var w = img.width, h = img.height, data = img.data;
    var GX = Number(opts.grid) || 8, GY = Number(opts.grid) || 8;
    var bg = new Float32Array((GX + 1) * (GY + 1));
    for (var gy = 0; gy <= GY; gy++) {
      for (var gx = 0; gx <= GX; gx++) {
        var cx = Math.floor(gx * (w - 1) / GX), cy = Math.floor(gy * (h - 1) / GY);
        var hist = new Array(26).fill(0), cnt = 0;
        var r = Math.max(4, Math.floor(Math.min(w, h) / (GX * 2)));
        for (var yy = Math.max(0, cy - r); yy < Math.min(h, cy + r); yy += 2) {
          for (var xx = Math.max(0, cx - r); xx < Math.min(w, cx + r); xx += 2) {
            var i0 = (yy * w + xx) * 4;
            var lum = 0.299 * data[i0] + 0.587 * data[i0 + 1] + 0.114 * data[i0 + 2];
            hist[Math.min(25, Math.floor(lum / 10))]++; cnt++;
          }
        }
        var target = cnt * 0.95, acc = 0, bin = 25;
        for (var b = 0; b < 26; b++) { acc += hist[b]; if (acc >= target) { bin = b; break; } }
        bg[gy * (GX + 1) + gx] = Math.max(40, (bin + 0.5) * 10);
      }
    }
    var out = { width: w, height: h, data: new Uint8ClampedArray(data.length) };
    var od = out.data;
    for (var y = 0; y < h; y++) {
      var fy = (y / Math.max(1, h - 1)) * GY, y0 = Math.min(GY - 1, Math.floor(fy)), ty = fy - y0;
      for (var x = 0; x < w; x++) {
        var fx = (x / Math.max(1, w - 1)) * GX, x0 = Math.min(GX - 1, Math.floor(fx)), tx = fx - x0;
        var b00 = bg[y0 * (GX + 1) + x0], b10 = bg[y0 * (GX + 1) + x0 + 1], b01 = bg[(y0 + 1) * (GX + 1) + x0], b11 = bg[(y0 + 1) * (GX + 1) + x0 + 1];
        var bb = (b00 * (1 - tx) + b10 * tx) * (1 - ty) + (b01 * (1 - tx) + b11 * tx) * ty;
        var idx = (y * w + x) * 4, k = 235 / Math.max(40, bb);
        od[idx] = Math.max(0, Math.min(255, data[idx] * k));
        od[idx + 1] = Math.max(0, Math.min(255, data[idx + 1] * k));
        od[idx + 2] = Math.max(0, Math.min(255, data[idx + 2] * k));
        od[idx + 3] = data[idx + 3];
      }
    }
    return out;
  }
  function flattenCanvas(canvas, opts) {
    try {
      if (!canvas || !canvas.getContext) return canvas;
      var ctx = canvas.getContext('2d');
      var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var flat = flattenDocument(img, opts);
      if (!flat) return canvas;
      ctx.putImageData(new ImageData(flat.data, flat.width, flat.height), 0, 0);
      return canvas;
    } catch (e) { return canvas; }
  }

  var api = {
    VERSION: VERSION,
    parseKoreanInteger: parseKoreanInteger, parseKoreanMoney: parseKoreanMoney, looksLikeMoneyText: looksLikeMoneyText,
    parseKoreanDateTime: parseKoreanDateTime, lunarHolidayOf: lunarHolidayOf, LUNAR_ANCHORS: LUNAR_ANCHORS, FIXED_HOLIDAYS: FIXED_HOLIDAYS,
    checkDocumentQuality: checkDocumentQuality, flattenDocument: flattenDocument, flattenCanvas: flattenCanvas,
    _sources: [
      { name: 'ko-chrono / eonje (원칙 참고)', license: 'MIT', bundled: false, mode: 'principles' },
      { name: 'korean-numbers (방식)', license: 'MIT', bundled: false, mode: 'reimplemented' },
      { name: 'docscan (방식)', license: 'MIT', bundled: false, mode: 'reimplemented' },
      { name: 'uncrinkle (방식)', license: 'Apache 2.0', bundled: false, mode: 'reimplemented' }
    ]
  };
  root.WooriKoCore202 = api;
  try { if (typeof module !== 'undefined' && module && module.exports) module.exports = api; } catch (eExp) {}
})(typeof window !== 'undefined' ? window : globalThis);
