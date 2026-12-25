/* ============================================================
 * 포켓집사 — 🎤 음성 입력 (원준·은희 전용판 · personal-couple)
 * ------------------------------------------------------------
 * · 모든 기록·수정용 텍스트/메모 입력칸(input[type="text"], textarea) 옆에
 *   🎤 마이크 버튼을 자동으로 붙인다. (동적 모달·빠른 기록 팝업 포함 · MutationObserver)
 * · 제외: 초대코드 6자리 · 비밀번호 · 검색 필터 · readonly/disabled · 탭/구성원 이름 설정 모달
 *   → 출생연도 · 생일 · 날짜 · 만기일 · 전화번호 · 종목코드 · 금액 등도 직접 터치/포커스해 활성화한 칸이면 예외 없이 받아 적는다.
 * · 형식 자동 변환: 출생연도("1964년" → 1964) · 생일 MM-DD("1월 15일"·"0115"·"1-15" → 01-15)
 *   · 날짜 YYYY-MM-DD/YYYY-MM("2026년 12월 25일"·"12월 25일" → 2026-12-25) · 시간 HH:MM("8시 30분" → 08:30)
 * · 듣기:
 *     1) Android 앱(WebView) → Capacitor 플러그인 PocketVoiceInput
 *        (Android 음성 인식 팝업 RecognizerIntent.ACTION_RECOGNIZE_SPEECH · ko-KR · RECORD_AUDIO)
 *     2) 아이폰 사파리 PWA / 브라우저 → window.SpeechRecognition || webkitSpeechRecognition (ko-KR)
 *     3) 둘 다 없으면 → 키보드 🎙️(마이크) 버튼을 안내하는 토스트
 * · 인식 결과는 "지금 커서가 들어가 있던 칸"에 넣는다.
 *   (마지막으로 포커스된 input/textarea — 30초 이내 또는 현재 activeElement. 같은 카드·시트·모달 안이면 우선)
 *   → 예: 몸무게 칸(#petWeightKg)에 커서를 둔 채 메모 옆 🎤을 누르면 그 몸무게 칸에 숫자("5.2")가 들어간다.
 * · 숫자 칸(type=number · inputmode=numeric|decimal)에는 말한 내용에서 숫자만 깔끔히 뽑아 넣는다.
 *   ("5.2" · "5점 2" · "오 점 이" → 5.2 / "오만이천원" → 52000)
 *   아라비아 숫자 + 한글 단위 혼합("200억" → 20000000000 · "2만원" → 20000 · "5만 5천원" → 55000 · "1억 2천만" → 120000000 · "2,000만 원" → 20000000 · "1억 5,000만 원" → 150000000)도 계산한다.
 * · 듣는 동안 대상 칸은 초록 테두리(box-shadow 0 0 0 2.5px #1C6B49)로 반짝 강조하고,
 *   아래 배지에 "🎤 [칸 이름]에 받아 적는 중… (다른 칸을 눌러 바꾸고 말할 수도 있어요)" + 사용법 힌트를 띄운다.
 * · 듣는 동안 다른 입력칸을 누르면 그 칸으로 대상을 바로 바꾼다.
 * · 인식이 끝나면 입력칸에 텍스트를 채우고 input·change 이벤트를 발생시켜
 *   빠른 기록 팝업(quick-record.js)의 미리보기·저장 버튼·기존 onchange 저장 로직이 그대로 이어지게 한다.
 * · 듣는 동안 🎤 버튼은 빨간 ⏹ 로 바뀌고, 화면 아래 배지에 "🔴 듣는 중..." + [⏹ 중지]/[✕ 취소] 를 띄운다.
 * ============================================================ */
(function () {
  'use strict';

  var STYLE_ID = 'voiceInputStyle';
  var BAR_ID = 'voiceInputBar';
  var SKIP_CONTAINER_SEL = '#hubNameBackdrop, #hubQuickNameBackdrop, #inlineNameBackdrop, #peopleManageBackdrop';

  // 🎤을 막는 칸은 비밀번호 · 초대코드 · 검색창뿐 — 출생연도·생일·날짜·만기일·전화번호·종목코드·금액 등은
  //   사용자가 직접 터치/포커스해 활성화한 칸이면 예외 없이 받아 적는다 (형식은 formatForField 가 변환).
  var EXCLUDE_RE = /비밀번호|password|초대\s*코드|초대코드|join\s*code|검색|search/i;

  var active = null;       // { target, btn, mode:'native'|'web', rec, cancelled, error, baseValue }
  var lastFocused = null;  // { el, at } — 마지막으로 커서가 들어간 입력칸 (다른 칸의 🎤 가 이 칸에 받아 적는다)
  var scanQueued = false;
  var styleInjected = false;
  var FOCUS_FRESH_MS = 30000;
  var VI_NAMES = { petWeightKg: '몸무게(kg)', petWeightNote: '몸무게 메모', qrText: '빠른 기록' };

  /* ---------------- 유틸 ---------------- */
  function toast(msg) {
    try {
      if (window.WooriAppHooks && typeof window.WooriAppHooks.toast === 'function') { window.WooriAppHooks.toast(msg); return; }
    } catch (e) {}
    try { if (typeof window.__pocketToast === 'function') { window.__pocketToast(msg); return; } } catch (e) {}
    try { console.log('[voice-input] ' + msg); } catch (e) {}
  }

  function trimPreview(text, n) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    var max = n || 24;
    return s.length > max ? (s.slice(0, max - 1) + '…') : s;
  }

  /* ---------------- 스타일 ---------------- */
  function injectStyles() {
    if (styleInjected || document.getElementById(STYLE_ID)) return;
    styleInjected = true;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '.vi-wrap{display:flex;align-items:center;gap:6px;min-width:0;width:100%;box-sizing:border-box;}',
      '.vi-wrap.vi-wrap-area{align-items:flex-end;}',
      '.vi-wrap > input,.vi-wrap > textarea{flex:1 1 auto;min-width:0;width:auto;box-sizing:border-box;}',
      '.vi-wrap > input.input,.vi-wrap > textarea.input{flex:1 1 0 !important;min-width:0 !important;width:0 !important;max-width:100% !important;}',
      '.vi-btn{appearance:none;-webkit-appearance:none;border:0;flex:0 0 auto;width:38px;height:38px;min-width:38px;border-radius:999px;background:var(--fill,#F3F4F6);color:var(--text,#111214);font-family:inherit;font-size:17px;line-height:1;padding:0;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:inset 0 0 0 1px var(--line,#E8EAEE);transition:transform 120ms ease-out,background 120ms ease-out;-webkit-tap-highlight-color:transparent;}',
      '.vi-btn:active{transform:scale(.93);}',
      '.vi-btn.vi-listening{background:rgb(217 56 58 / .14);color:var(--red,#D9383A);box-shadow:inset 0 0 0 1.5px rgb(217 56 58 / .55);animation:viPulse 1.05s ease-in-out infinite;}',
      '@keyframes viPulse{0%,100%{box-shadow:inset 0 0 0 1.5px rgb(217 56 58 / .55),0 0 0 0 rgb(217 56 58 / .35);}50%{box-shadow:inset 0 0 0 1.5px rgb(217 56 58 / .55),0 0 0 6px rgb(217 56 58 / 0);}}',
      '.vi-target-hl{box-shadow:0 0 0 2.5px #1C6B49 !important;border-color:#1C6B49 !important;border-radius:12px !important;animation:viTargetPulse 1.1s ease-in-out infinite;}',
      '@keyframes viTargetPulse{0%,100%{box-shadow:0 0 0 2.5px #1C6B49 !important;}50%{box-shadow:0 0 0 4.5px rgb(28 107 73 / .4) !important;}}',
      '#voiceInputBar{position:fixed;left:14px;right:14px;top:max(12px, env(safe-area-inset-top, 12px));bottom:auto;margin:0 auto;width:auto;max-width:440px;box-sizing:border-box;z-index:12000;display:none;align-items:center;gap:8px;padding:10px 12px 10px 16px;border-radius:18px;background:rgb(17 18 20 / .95);color:#fff;font-family:inherit;font-size:13px;font-weight:800;line-height:1.35;box-shadow:0 10px 30px rgb(0 0 0 / .32);}',
      '#voiceInputBar.vi-show{display:flex;}',
      '#voiceInputBar .vi-bar-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto;}',
      '#voiceInputBar .vi-bar-text{min-width:0;line-height:1.35;white-space:normal;word-break:keep-all;overflow-wrap:anywhere;animation:viBlink 1.2s ease-in-out infinite;}',
      '#voiceInputBar .vi-bar-hint{min-width:0;font-size:10.5px;font-weight:600;line-height:1.35;color:rgb(255 255 255 / .74);white-space:normal;word-break:keep-all;overflow-wrap:anywhere;}',
      '@keyframes viBlink{0%,100%{opacity:1;}50%{opacity:.65;}}',
      '#voiceInputBar .vi-bar-btn{appearance:none;-webkit-appearance:none;border:0;border-radius:999px;height:30px;padding:0 11px;font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;background:rgb(255 255 255 / .16);color:#fff;white-space:nowrap;flex:0 0 auto;}',
      '#voiceInputBar .vi-bar-btn.vi-bar-stop{background:#fff;color:#111214;}',
      '#voiceInputBar .vi-bar-btn:active{transform:scale(.95);}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ---------------- 입력칸 이름 · 대상 칸 · 숫자 추출 ---------------- */
  function fieldNameOf(el) {
    try {
      if (!el) return '입력칸';
      if (el.id && VI_NAMES[el.id]) return VI_NAMES[el.id];
      var explicit = el.getAttribute('data-vi-name');
      if (explicit) return explicit;
      var al = el.getAttribute('aria-label');
      if (al) return String(al).replace(/\([^)]*\)/g, '').trim() || al;
      var ph = el.getAttribute('placeholder') || '';
      if (ph) {
        var p = String(ph).replace(/\(.*$/, '').replace(/^예\s*:?\s*/, '').split(',')[0].trim();
        if (p && !/^YYYY/i.test(p) && !/^0+$/.test(p)) return p;
      }
      var fg = el.closest ? el.closest('.field-group') : null;
      if (fg) { var lab = fg.querySelector('.field-label'); if (lab && (lab.textContent || '').trim()) return lab.textContent.trim(); }
      if (el.id) return el.id;
    } catch (e) {}
    return '입력칸';
  }

  function isNumericField(el) {
    try {
      var type = String(el.getAttribute('type') || 'text').toLowerCase();
      var im = String(el.getAttribute('inputmode') || '').toLowerCase();
      return type === 'number' || im === 'numeric' || im === 'decimal' || im === 'tel';
    } catch (e) { return false; }
  }

  /** 다른 칸의 🎤로 받아 적어도 되는 칸인지 — 비밀번호 · readonly/disabled · 초대코드 · 검색창만 제외
   *  (숫자 칸 · 날짜/시간 칸 · 출생연도 · 생일 · 만기일 · 전화번호 · 종목코드 · 금액 등은 모두 허용) */
  function isVoiceableField(el) {
    try {
      if (!el || el.nodeType !== 1) return false;
      var tag = el.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;
      if (tag === 'INPUT') {
        var type = String(el.getAttribute('type') || 'text').toLowerCase();
        if (/^(hidden|file|checkbox|radio|button|submit|reset|image|range|color|password)$/.test(type)) return false;
      }
      if (el.disabled || el.readOnly || el.hidden) return false;
      if (el.closest && el.closest(SKIP_CONTAINER_SEL)) return false;
      if (EXCLUDE_RE.test(contextText(el))) return false;
      return true;
    } catch (e) { return false; }
  }

  function rememberFocus(el) {
    try {
      if (!isVoiceableField(el)) return;
      lastFocused = { el: el, at: Date.now() };
    } catch (e) {}
  }

  /** 🎤을 누른 순간 "어느 칸에 받아 적을까":
   *  마지막으로 커서가 들어간 칸(30초 이내 또는 현재 activeElement)이 있다면 그 칸을 우선한다.
   *  · 같은 카드/시트/모달/폼 안이면 더 확실히 그 칸 → 예: 몸무게 칸에 커서 → 메모 옆 🎤 → 몸무게 칸.
   *  · 다른 카드라도 방금(현재 activeElement) 커서를 둔 칸이면 그 칸을 따른다.
   *  · 그런 칸이 없거나 음성 제외 칸(날짜 등)이면 🎤 버튼의 기본 입력칸(el). */
  function resolveTarget(el) {
    try {
      // 🎯 data-vi-force 칸(빠른 기록 팝업 #qrText 등)은 다른 칸의 마지막 포커스와 상관없이 항상 자기 자신이 대상
      if (el && el.hasAttribute && el.hasAttribute('data-vi-force')) return el;
      var lf = lastFocused;
      if (!lf || !lf.el || lf.el === el) return el;
      var isActive = (document.activeElement === lf.el);
      var fresh = (Date.now() - lf.at) <= FOCUS_FRESH_MS;
      if (!isActive && !fresh) return el;
      if (!isVoiceableField(lf.el)) return el;
      if (lf.el.offsetParent === null && lf.el.getClientRects().length === 0) return el;
      return lf.el;
    } catch (e) { return el; }
  }

  var KO_DIGIT_CH = { '영': 0, '공': 0, '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 };
  var NATIVE_WORDS = [['아흔', 90], ['여든', 80], ['일흔', 70], ['예순', 60], ['쉰', 50], ['마흔', 40], ['서른', 30], ['스물', 20], ['열', 10], ['아홉', 9], ['여덟', 8], ['일곱', 7], ['여섯', 6], ['다섯', 5], ['넷', 4], ['셋', 3], ['둘', 2], ['하나', 1]];

  var NUM_DIGIT_HANGUL = '영공일이삼사오육칠팔구';
  var NUM_UNIT_HANGUL = '십백천만억조';

  function nativeToArabic(str) {
    var out = String(str == null ? '' : str);
    for (var w = 0; w < NATIVE_WORDS.length; w++) {
      if (out.indexOf(NATIVE_WORDS[w][0]) >= 0) out = out.split(NATIVE_WORDS[w][0]).join(String(NATIVE_WORDS[w][1]));
    }
    return out;
  }

  /** 아라비아 숫자 + 한글 단위(십/백/천/만/억/조) 혼합 문자열을 정수로 바꾼다.
   *  "200억" → 20000000000 · "2만" → 20000 · "5만5천" → 55000 · "1억 2천만" → 120000000 · "2,000만" → 20000000 */
  function mixedIntToDigits(str) {
    var jo = 0, eok = 0, man = 0, section = 0, num = 0, has = false;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      if (ch === ',') continue;
      if (ch >= '0' && ch <= '9') { num = num * 10 + Number(ch); has = true; }
      else if (KO_DIGIT_CH[ch] !== undefined) { num = KO_DIGIT_CH[ch]; has = true; }
      else if (ch === '십') { section += (num || 1) * 10; num = 0; has = true; }
      else if (ch === '백') { section += (num || 1) * 100; num = 0; has = true; }
      else if (ch === '천') { section += (num || 1) * 1000; num = 0; has = true; }
      else if (ch === '만') { man += (section + num) || 1; section = 0; num = 0; has = true; }
      else if (ch === '억') { eok += (man + section + num) || 1; man = 0; section = 0; num = 0; has = true; }
      else if (ch === '조') { jo += (eok + man + section + num) || 1; eok = 0; man = 0; section = 0; num = 0; has = true; }
      else return '';
    }
    if (!has) return '';
    var v = jo * 1e12 + eok * 1e8 + man * 1e4 + section + num;
    return String(v);
  }

  /** 아라비아 숫자·한글 수·단위·소수점으로만 이루어진 숫자식인지 */
  function isNumberExpr(str) {
    if (!str) return false;
    var t = String(str);
    if (t.charAt(0) === '-' || t.charAt(0) === '+') t = t.slice(1);
    if (!t) return false;
    var parts = t.split('.');
    if (parts.length > 2) return false;
    var allowed = '0123456789,' + NUM_DIGIT_HANGUL + NUM_UNIT_HANGUL;
    var hasDigit = false;
    for (var i = 0; i < parts[0].length; i++) {
      var c = parts[0].charAt(i);
      if (allowed.indexOf(c) < 0) return false;
      if (c >= '0' && c <= '9') hasDigit = true;
      else if (NUM_DIGIT_HANGUL.indexOf(c) >= 0) hasDigit = true;
    }
    if (parts.length > 1) {
      if (!parts[1]) return false;
      for (var j = 0; j < parts[1].length; j++) {
        var f = parts[1].charAt(j);
        if (f >= '0' && f <= '9') { hasDigit = true; continue; }
        if (KO_DIGIT_CH[f] !== undefined) { hasDigit = true; continue; }
        return false;
      }
    }
    return hasDigit;
  }

  function fracDigitsOf(str) {
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var c = str.charAt(i);
      if (c >= '0' && c <= '9') out += c;
      else if (KO_DIGIT_CH[c] !== undefined) out += String(KO_DIGIT_CH[c]);
    }
    return out;
  }

  /** 말한 문장에서 숫자만 깔끔하게 뽑는다. 숫자 칸(몸무게·금액)에 넣을 값.
   *  "5.2" · "5점 2" · "오 점 이" → "5.2" / "오만이천원" → "52000"
   *  "200억" → "20000000000" · "2만원" → "20000" · "5만 5천원" → "55000" · "1억 2천만" → "120000000"
   *  "2,000만 원" → "20000000" · "1억 5,000만 원" → "150000000" */
  function parseSpokenNumber(raw, allowDecimal) {
    var s = String(raw == null ? '' : raw).replace(/\s+/g, '');
    if (!s) return '';
    s = s.replace(/점|쩜/g, '.');
    // 단위·접미사(원·킬로그램 등)를 떼고, 천 단위 쉼표(,)는 혼합 단위 계산 전에 지운다 ("2,000만" → "2000만")
    var core = s.replace(/(킬로그램|키로그램|킬로그램|킬로|키로|그램|원|정도|쯤|kg|g)/gi, '');
    core = core.replace(/(\d{1,3}(?:,\d{3})+)/g, function (m) { return m.replace(/,/g, ''); });
    core = nativeToArabic(core);

    var neg = false;
    var body = null;
    if (isNumberExpr(core)) {
      body = core;
    } else {
      // 문장 속 숫자식 — "예방접종 후 5.2" · "이마트 2만원" 같은 경우 숫자식 부분만 찾아낸다
      var re = /[-+]?[0-9영공일이삼사오육칠팔구십백천만억조]+(?:\.[0-9영공일이삼사오육칠팔구]+)?/g;
      var m;
      while ((m = re.exec(core)) !== null) {
        if (/[0-9영공일이삼사오육칠팔구]/.test(m[0])) { body = m[0]; break; }
      }
    }
    if (!body) return '';
    if (body.charAt(0) === '-' || body.charAt(0) === '+') {
      neg = body.charAt(0) === '-';
      body = body.slice(1);
    }
    var parts = body.split('.');
    var intStr = mixedIntToDigits(parts[0] || '');
    if (!intStr) return '';
    if (neg && intStr !== '0') intStr = '-' + intStr;
    if (parts.length > 1 && allowDecimal) {
      var frac = fracDigitsOf(parts[1]);
      return frac ? (intStr + '.' + frac.slice(0, 2)) : intStr;
    }
    return intStr;
  }

  /* ---------------- 칸 형식 자동 변환 (출생연도 · 생일 · 날짜 · 시간) ---------------- */
  function pad2(n) { var s = String(n); return s.length < 2 ? ('0' + s) : s; }

  function fieldTypeOf(el) { return String(el.getAttribute('type') || 'text').toLowerCase(); }

  /** 칸 문맥으로 어떤 형식인지 판별: date(YYYY-MM-DD) · yearmonth(YYYY-MM) · monthday(MM-DD) · year(YYYY) · time(HH:MM) · null */
  function fieldFormatKind(el) {
    var ctx = contextText(el);
    var type = fieldTypeOf(el);
    if (type === 'date') return 'date';
    if (type === 'month') return 'yearmonth';
    if (type === 'time') return 'time';
    if (/YYYY\s*[-.\/]?\s*MM\s*[-.\/]?\s*DD/i.test(ctx) || /(19|20)\d{2}[-.\/]\d{1,2}[-.\/]\d{1,2}/.test(ctx)) return 'date';
    if (/YYYY\s*[-.\/]?\s*MM(?!\s*[-.\/]?\s*DD)/i.test(ctx) || /(19|20)\d{2}[-.\/]\d{1,2}(?!\d)/.test(ctx)) return 'yearmonth';
    if (/MM\s*[-.\/]?\s*DD/i.test(ctx) || /생일/.test(ctx)) return 'monthday';
    if (/HH\s*:?\s*MM/i.test(ctx) || /시간/.test(ctx)) return 'time';
    if (/출생\s*연도|년생|연도|YYYY/i.test(ctx) || /(19|20)\d{2}(?!\d)/.test(ctx)) return 'year';
    return null;
  }

  function datePartsFromText(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var m = t.match(/(\d{4})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/);
    if (m) return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) };
    m = t.match(/(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일?/);
    if (m) return { y: m[1] ? Number(m[1]) : new Date().getFullYear(), mo: Number(m[2]), d: Number(m[3]) };
    m = t.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) };
    m = t.match(/^(\d{1,2})\s*[.\-\/]\s*(\d{1,2})$/);
    if (m) return { y: new Date().getFullYear(), mo: Number(m[1]), d: Number(m[2]) };
    return null;
  }

  function monthDayFromText(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var m = t.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일?/);
    if (m) return { mo: Number(m[1]), d: Number(m[2]) };
    m = t.match(/^(\d{1,2})\s*[.\-\/]\s*(\d{1,2})$/);
    if (m) return { mo: Number(m[1]), d: Number(m[2]) };
    m = t.match(/^(\d{2})(\d{2})$/);
    if (m) return { mo: Number(m[1]), d: Number(m[2]) };
    return null;
  }

  function yearFromText(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var m = t.match(/(\d{4})/);
    if (m) return m[1];
    var n = parseSpokenNumber(t.replace(/년/g, ''), false);
    if (n && /^\d{4}$/.test(n)) return n;
    return null;
  }

  function timeFromText(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var m = t.match(/(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분|(반))?/);
    if (m) {
      var h = Number(m[1]);
      var mi = m[2] ? Number(m[2]) : (m[3] ? 30 : 0);
      if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) return pad2(h) + ':' + pad2(mi);
    }
    m = t.match(/(\d{1,2})\s*[:시]\s*(\d{1,2})/);
    if (m) {
      var h2 = Number(m[1]), mi2 = Number(m[2]);
      if (h2 >= 0 && h2 <= 23 && mi2 >= 0 && mi2 <= 59) return pad2(h2) + ':' + pad2(mi2);
    }
    m = t.match(/^(\d{2})(\d{2})$/);
    if (m) return m[1] + ':' + m[2];
    return null;
  }

  /** 말한 내용을 그 칸의 입력 형식으로 바꾼다. 해당 없으면 null. */
  function formatForField(el, text) {
    var kind = fieldFormatKind(el);
    if (!kind) return null;
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (kind === 'date') {
      var p = datePartsFromText(t);
      if (!p || p.mo < 1 || p.mo > 12 || p.d < 1 || p.d > 31) return null;
      return { value: p.y + '-' + pad2(p.mo) + '-' + pad2(p.d), kind: kind };
    }
    if (kind === 'yearmonth') {
      var p2 = datePartsFromText(t);
      if (p2 && p2.mo >= 1 && p2.mo <= 12) return { value: p2.y + '-' + pad2(p2.mo), kind: kind };
      var ym = t.match(/(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월/);
      if (ym && Number(ym[2]) >= 1 && Number(ym[2]) <= 12) return { value: (ym[1] ? Number(ym[1]) : new Date().getFullYear()) + '-' + pad2(Number(ym[2])), kind: kind };
      return null;
    }
    if (kind === 'monthday') {
      var md = monthDayFromText(t);
      if (!md || md.mo < 1 || md.mo > 12 || md.d < 1 || md.d > 31) return null;
      return { value: pad2(md.mo) + '-' + pad2(md.d), kind: kind };
    }
    if (kind === 'year') {
      var y = yearFromText(t);
      if (!y) return null;
      return { value: y, kind: kind };
    }
    if (kind === 'time') {
      var tm = timeFromText(t);
      if (!tm) return null;
      return { value: tm, kind: kind };
    }
    return null;
  }

  function highlightTarget(el, on) {
    try {
      var old = document.querySelectorAll('.vi-target-hl');
      for (var i = 0; i < old.length; i++) old[i].classList.remove('vi-target-hl');
      if (on && el && el.classList) el.classList.add('vi-target-hl');
    } catch (e) {}
  }

  function listeningText(el, shown) {
    var nm = fieldNameOf(el);
    if (shown) return '🔴 듣는 중 · 🎤 ' + nm + '에 받아 적는 중… “' + trimPreview(shown, 18) + '”';
    return '🔴 듣는 중 · 🎤 ' + nm + '에 받아 적는 중… (다른 칸을 눌러 바꾸고 말할 수도 있어요)';
  }

  /* ---------------- 입력칸 판별 ---------------- */
  function contextText(el) {
    var parts = [];
    try {
      if (el.id) parts.push(el.id);
      if (el.name) parts.push(el.name);
      var ph = el.getAttribute('placeholder'); if (ph) parts.push(ph);
      var al = el.getAttribute('aria-label'); if (al) parts.push(al);
      var fg = el.closest('.field-group');
      if (fg) {
        var lab = fg.querySelector('.field-label');
        if (lab) parts.push(lab.textContent || '');
      }
      var labWrap = el.closest('label');
      if (labWrap) {
        var sp = labWrap.querySelector('span');
        if (sp) parts.push(sp.textContent || '');
      }
      // 허브 편집 모달: <div><div>라벨</div><input></div>
      var p = el.parentElement;
      if (p && p.firstElementChild && p.firstElementChild !== el) {
        var fc = p.firstElementChild;
        if (!/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(fc.tagName) && !fc.querySelector('input,textarea')) {
          var t = (fc.textContent || '').trim();
          if (t && t.length <= 90) parts.push(t);
        }
      }
    } catch (e) {}
    return parts.join(' ');
  }

  function isEligible(el) {
    try {
      if (!el || el.nodeType !== 1) return false;
      var tag = el.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;
      if (el.hasAttribute('data-vi-ready') || el.hasAttribute('data-vi-skip')) return false;
      if (el.closest && el.closest('[data-vi-wrap]')) return false;
      if (el.closest && el.closest(SKIP_CONTAINER_SEL)) return false;
      if (el.disabled || el.readOnly || el.hidden) return false;
      if (tag === 'INPUT') {
        var type = String(el.getAttribute('type') || 'text').toLowerCase();
        if (type !== 'text') return false;                      // number · search · date · password · hidden · file 등은 자체 🎤 없음(다른 🎤의 타겟으로는 가능)
        var im = String(el.getAttribute('inputmode') || '').toLowerCase();
        if (im === 'numeric' || im === 'decimal' || im === 'tel') return false;
      }
      if (EXCLUDE_RE.test(contextText(el))) return false;
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- 🎤 버튼 붙이기 ---------------- */
  /** 한 줄(가로 flex/grid) 안에 입력칸·선택칸이 여러 개 나란히 있으면 그 행을 찾는다.
   *  (예: [내용] [금액] [+적립] · [품목명] [금액] [메모]) → 이런 행에는 🎤를 행의 맨 오른쪽 끝에 1개만 둔다. */
  function findRowContainer(el) {
    try {
      var p = el.parentElement, depth = 0;
      while (p && p !== document.body && depth < 4) {
        var cs = window.getComputedStyle(p);
        var disp = cs ? cs.display : '';
        var isRow = (disp === 'flex' || disp === 'inline-flex') && !/column/.test((cs && cs.flexDirection) || 'row');
        if (isRow) {
          // 같은 행의 직접 자식으로 다른 입력칸·선택칸(또는 🎤 래퍼)이 있는지 — 모달 백드롭처럼 깊게 품은 컨테이너는 제외
          var hasOther = false;
          for (var i = 0; i < p.children.length; i++) {
            var ch = p.children[i];
            if (!ch || ch.nodeType !== 1) continue;
            if (ch.classList && ch.classList.contains('vi-btn')) continue;
            var ctl = null;
            if (ch.matches && ch.matches('input:not([type="hidden"]), select, textarea')) ctl = ch;
            else if (ch.hasAttribute && ch.hasAttribute('data-vi-wrap')) ctl = ch.querySelector('input, select, textarea');
            if (ctl && ctl !== el) { hasOther = true; break; }
          }
          if (hasOther) return p;
        }
        p = p.parentElement; depth++;
      }
    } catch (e) {}
    return null;
  }

  /** 이 입력칸의 🎤 버튼(직접 붙은 래퍼 안 또는 같은 행 끝의 🎤) */
  function micFor(el) {
    try {
      if (!el) return null;
      var wrap = el.closest ? el.closest('[data-vi-wrap]') : null;
      var b = wrap ? wrap.querySelector('.vi-btn') : null;
      if (b) return b;
      var row = findRowContainer(el);
      if (row) {
        b = row.querySelector('.vi-btn[data-vi-row="1"]');
        if (b) return b;
      }
    } catch (e) {}
    return null;
  }

  function syncWrapVisibility(el) {
    try {
      var wrap = el.closest ? el.closest('[data-vi-wrap]') : null;
      if (!wrap) return;
      wrap.style.display = (el.style && el.style.display === 'none') ? 'none' : '';
    } catch (e) {}
  }

  function makeMicBtn(el, isRow) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vi-btn';
    btn.setAttribute('data-vi-btn', '1');
    btn.setAttribute('data-vi-target', el.id || '');
    if (isRow) btn.setAttribute('data-vi-row', '1');
    btn.setAttribute('aria-label', '음성 입력');
    btn.title = '음성으로 말해 입력';
    btn.textContent = '🎤';
    // 누를 때 포커스가 버튼으로 옮겨가지 않게 (지금 커서가 있는 입력칸을 그대로 기억해 받아 적으려고)
    btn.addEventListener('pointerdown', function (ev) { try { ev.preventDefault(); } catch (e) {} }, { passive: false });
    btn.addEventListener('mousedown', function (ev) { try { ev.preventDefault(); } catch (e) {} });
    btn.addEventListener('click', function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
      onMicClick(el, btn);
    });
    // 탭 좌우 스와이프 제스처가 🎤 에서 시작돼도 탭이 넘어가지 않게
    ['touchstart', 'touchmove', 'touchend'].forEach(function (t) {
      btn.addEventListener(t, function (ev) { try { ev.stopPropagation(); } catch (e) {} }, { passive: true });
    });
    return btn;
  }

  function attachTo(el) {
    if (!isEligible(el)) return null;
    injectStyles();

    // 📏 한 줄에 입력칸·선택칸이 여러 개 나란한 행 → 🎤 를 그 행의 맨 오른쪽 끝에 1개만
    var row = findRowContainer(el);
    if (row) {
      var rowBtn = row.querySelector('.vi-btn[data-vi-row="1"]');
      if (!rowBtn) {
        rowBtn = makeMicBtn(el, true);
        row.appendChild(rowBtn);
      } else {
        var ts = (rowBtn.getAttribute('data-vi-targets') || rowBtn.getAttribute('data-vi-target') || '').split(',');
        if (el.id && ts.indexOf(el.id) < 0) ts.push(el.id);
        rowBtn.setAttribute('data-vi-targets', ts.filter(Boolean).join(','));
      }
      el.setAttribute('data-vi-ready', '1');
      return rowBtn;
    }

    var wrap = document.createElement('span');
    wrap.className = 'vi-wrap' + (el.tagName === 'TEXTAREA' ? ' vi-wrap-area' : '');
    wrap.setAttribute('data-vi-wrap', '1');
    if (el.id) wrap.setAttribute('data-vi-for', el.id);

    // 입력칸이 갖고 있던 인라인 레이아웃(flex·width·margin)을 래퍼로 옮긴다
    var lead = el.style;
    ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'minWidth', 'maxWidth', 'width',
     'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft'].forEach(function (p) {
      if (lead[p]) { wrap.style[p] = lead[p]; lead[p] = ''; }
    });
    if (lead.display === 'none') wrap.style.display = 'none';

    el.parentNode.insertBefore(wrap, el);
    wrap.appendChild(el);

    var btn = makeMicBtn(el, false);
    wrap.appendChild(btn);
    el.setAttribute('data-vi-ready', '1');
    return btn;
  }

  /* ---------------- 스캔 · 감시 ---------------- */
  function scan() {
    try {
      var nodes = document.querySelectorAll('input, textarea');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (el.hasAttribute('data-vi-ready') || el.hasAttribute('data-vi-skip')) continue;
        if (el.closest && el.closest('[data-vi-wrap]')) { el.setAttribute('data-vi-ready', '1'); continue; }
        if (isEligible(el)) attachTo(el);
        else el.setAttribute('data-vi-skip', '1');
      }
    } catch (e) {}
  }

  function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    var run = function () { scanQueued = false; scan(); };
    if (window.requestAnimationFrame) window.requestAnimationFrame(run);
    else setTimeout(run, 60);
  }

  function initObserver() {
    if (!window.MutationObserver || !document.body) return;
    try {
      var obs = new MutationObserver(function (muts) {
        var needScan = false;
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === 'childList' && m.addedNodes && m.addedNodes.length) { needScan = true; break; }
          if (m.type === 'attributes' && m.target && (m.target.tagName === 'INPUT' || m.target.tagName === 'TEXTAREA')) {
            syncWrapVisibility(m.target);
          }
        }
        if (needScan) queueScan();
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    } catch (e) {}
  }

  /* ---------------- 네이티브 브릿지 (Android · PocketVoiceInput) ---------------- */
  function nativeBridge() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      var platform = '';
      try { platform = (typeof cap.getPlatform === 'function') ? String(cap.getPlatform()) : String(cap.platform || ''); } catch (e) {}
      var isNative = false;
      try { isNative = (typeof cap.isNativePlatform === 'function') ? !!cap.isNativePlatform() : (!!platform && platform !== 'web'); } catch (e) {}
      if (!isNative || platform !== 'android') return null;
      var plug = (cap.Plugins && cap.Plugins.PocketVoiceInput) ? cap.Plugins.PocketVoiceInput : null;
      if (!plug && typeof cap.registerPlugin === 'function') {
        try { plug = cap.registerPlugin('PocketVoiceInput'); } catch (e) { plug = null; }
      }
      if (plug && typeof plug.start === 'function') return plug;
      if (typeof cap.nativePromise === 'function') {
        return { start: function (o) { return cap.nativePromise('PocketVoiceInput', 'start', o || {}); } };
      }
    } catch (e) {}
    return null;
  }

  function getWebSR() {
    try { return window.SpeechRecognition || window.webkitSpeechRecognition || null; } catch (e) { return null; }
  }

  /* ---------------- 듣는 중 배지 ---------------- */
  function ensureBar() {
    var bar = document.getElementById(BAR_ID);
    if (bar) return bar;
    injectStyles();
    bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.setAttribute('role', 'status');
    bar.setAttribute('aria-live', 'polite');
    bar.innerHTML =
      '<span class="vi-bar-main">' +
        '<span class="vi-bar-text" id="viBarText">🔴 듣는 중...</span>' +
        '<span class="vi-bar-hint" id="viBarHint">원하는 칸을 먼저 누르고 🎤을 누르면 그 칸에 바로 입력돼요!</span>' +
      '</span>' +
      '<button type="button" class="vi-bar-btn vi-bar-stop" id="viBarStopBtn">⏹ 중지</button>' +
      '<button type="button" class="vi-bar-btn" id="viBarCancelBtn">✕ 취소</button>';
    document.body.appendChild(bar);
    ['touchstart', 'touchmove', 'touchend'].forEach(function (t) {
      bar.addEventListener(t, function (ev) { try { ev.stopPropagation(); } catch (e) {} }, { passive: true });
    });
    bar.addEventListener('click', function (ev) { try { ev.stopPropagation(); } catch (e) {} });
    var stopBtn = document.getElementById('viBarStopBtn');
    if (stopBtn) stopBtn.addEventListener('click', function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
      if (!active) return;
      if (active.mode === 'web' && active.rec) {
        try { active.rec.stop(); } catch (e) { cancelActive(); }
      } else {
        cancelActive();
      }
    });
    var cancelBtn = document.getElementById('viBarCancelBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
      cancelActive();
    });
    return bar;
  }

  function showBar(mode, target) {
    var bar = ensureBar();
    var stop = document.getElementById('viBarStopBtn');
    if (stop) stop.style.display = (mode === 'web') ? '' : 'none';
    updateBar(listeningText(target, ''));
    setBarHint(target);
    bar.classList.add('vi-show');
    bar.style.display = 'flex';
  }

  function updateBar(txt) {
    var t = document.getElementById('viBarText');
    if (t) t.textContent = txt;
  }

  /** 지금 커서가 놓인 칸 성격에 맞는 말하기 예시 (배지 힌트) */
  function hintForField(el) {
    try {
      var kind = el ? fieldFormatKind(el) : null;
      var ctx = el ? contextText(el) : '';
      if (kind === 'year') return '예: "1964년" → 1964';
      if (kind === 'monthday') return '예: "1월 15일" → 01-15';
      if (kind === 'date') return '예: "2026년 12월 25일" → 2026-12-25';
      if (kind === 'yearmonth') return '예: "2027년 8월" → 2027-08';
      if (kind === 'time') return '예: "8시 30분" → 08:30';
      if (/몸무게|체중|kg/i.test(ctx)) return '예: "5.2kg"';
      if (el && isNumericField(el)) return '예: "이만원" · "오만 오천원" · "2,000만 원"';
      return '예: "스타벅스 아아 4,500원" · "계란 1판 냉장고"';
    } catch (e) { return ''; }
  }

  function setBarHint(el) {
    var h = document.getElementById('viBarHint');
    if (h) h.textContent = hintForField(el);
  }

  /** 구글 음성 인식 창(RecognizerIntent.EXTRA_PROMPT)에 넣을 말하기 예시 — 배지 힌트의 '예: '를 뗀 문구 */
  function promptForField(el) {
    var h = hintForField(el);
    var p = String(h || '').replace(/^예:\s*/, '').trim();
    return p || '포켓집사에 말로 입력';
  }

  function hideBar() {
    var b = document.getElementById(BAR_ID);
    if (!b) return;
    b.classList.remove('vi-show');
    b.style.display = 'none';
  }

  function setBtnListening(btn, on) {
    if (!btn) return;
    btn.classList.toggle('vi-listening', !!on);
    btn.textContent = on ? '⏹' : '🎤';
    btn.setAttribute('aria-label', on ? '🔴 듣는 중... (눌러서 중지)' : '음성 입력');
    btn.title = on ? '🔴 듣는 중... (눌러서 중지)' : '음성으로 말해 입력';
    btn.setAttribute('data-vi-listening', on ? '1' : '0');
  }

  /* ---------------- 상태 ---------------- */
  function beginActive(el, btn, mode) {
    active = { target: el, btn: btn, mode: mode, rec: null, cancelled: false, error: '', baseValue: String(el.value || '') };
    setBtnListening(btn, true);
    highlightTarget(el, true);
    return active;
  }

  function cleanup() {
    if (active && active.btn) setBtnListening(active.btn, false);
    highlightTarget(null, false);
    hideBar();
    active = null;
  }

  function cancelActive() {
    var st = active;
    if (!st) { hideBar(); return; }
    st.cancelled = true;
    if (st.mode === 'web' && st.rec) { try { st.rec.abort(); } catch (e) {} }
    cleanup();
  }

  /* ---------------- 인식 결과 → 입력칸 ---------------- */
  function applyResult(el, raw) {
    var text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!text || !el) return;

    // 📅 날짜 · 생일 · 출생연도 · 시간 칸은 말한 내용을 그 칸의 입력 형식으로 바꿔 넣는다
    var kind = fieldFormatKind(el);
    if (kind) {
      var fmt = formatForField(el, text);
      if (!fmt) {
        var hint = kind === 'date' ? '날짜(예: 2026년 12월 25일)' : kind === 'monthday' ? '생일(예: 1월 15일)' : kind === 'year' ? '연도 4자리(예: 1964년)' : kind === 'yearmonth' ? '연월(예: 2027년 8월)' : '시간(예: 8시 30분)';
        toast('🎙️ “' + trimPreview(text) + '” — ' + hint + ' 형식으로 다시 말씀해 주세요');
        return;
      }
      try { el.value = fmt.value; } catch (e) {}
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
      try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
      toast('🎤 “' + trimPreview(text) + '” → ' + fmt.value + ' 입력했어요');
      return;
    }
    // 🔢 숫자 칸(몸무게 · 금액 등)에는 말한 문장에서 숫자만 깔끔하게 뽑아 넣는다
    if (isNumericField(el)) {
      var step = String(el.getAttribute('step') || '');
      var im = String(el.getAttribute('inputmode') || '').toLowerCase();
      var allowDec = step.indexOf('.') >= 0 || im === 'decimal' || /무게|kg/i.test(contextText(el));
      var num = parseSpokenNumber(text, allowDec);
      if (!num) { toast('🎙️ 숫자를 찾지 못했어요. “' + trimPreview(text) + '” — 숫자로 다시 말씀해 주세요'); return; }
      try { el.value = num; } catch (e) {}
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
      try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
      toast('🎤 “' + trimPreview(text) + '” → ' + num + ' 입력했어요');
      return;
    }
    var cur = String(el.value || '');
    var next = cur.trim() ? (cur.replace(/\s+$/, '') + ' ' + text) : text;
    var max = el.maxLength;
    if (typeof max === 'number' && max > 0 && next.length > max) next = next.slice(0, max);
    try { el.value = next; } catch (e) {}
    // 입력 이벤트 → 빠른 기록 미리보기 · AI 분석 버튼 활성화 · onchange 저장 등 앱 로직이 그대로 이어지게
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    toast('🎤 “' + trimPreview(text) + '” 입력했어요');
  }

  /* ---------------- 웹 음성 인식 (아이폰 사파리 PWA · 브라우저) ---------------- */
  function showWebError(err) {
    if (err === 'not-allowed' || err === 'service-not-allowed') {
      toast('🎤 마이크 권한이 없어요. 브라우저·기기 설정에서 마이크를 허용해 주세요.');
    } else if (err === 'no-speech') {
      toast('🎙️ 말소리가 들리지 않았어요. 다시 눌러 말씀해 주세요.');
    } else if (err === 'audio-capture') {
      toast('🎤 마이크를 찾을 수 없어요.');
    } else if (err === 'network') {
      toast('📶 음성 인식 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
    } else if (err === 'language-not-supported') {
      toast('🎙️ 한국어 음성 인식을 지원하지 않는 환경이에요. 키보드의 🎙️ 마이크 버튼을 눌러 말씀해 주세요.');
    } else if (err && err !== 'aborted') {
      toast('🎙️ 음성 인식에 문제가 생겼어요. 다시 시도해 주세요.');
    }
  }

  function startWeb(el, btn) {
    var SR = getWebSR();
    if (!SR) {
      toast('🎙️ 이 브라우저에서는 음성 인식을 지원하지 않아요. 키보드의 🎙️ 마이크 버튼을 눌러 말씀해 주세요.');
      return;
    }
    var st = beginActive(el, btn, 'web');
    var rec;
    try { rec = new SR(); } catch (e) {
      cleanup();
      toast('🎙️ 음성 인식을 시작하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    st.rec = rec;
    try {
      rec.lang = 'ko-KR';
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 3;
    } catch (e) {}
    var finalText = '';
    var interimText = '';
    rec.onresult = function (ev) {
      if (active !== st) return;
      try {
        var fin = '', inter = '';
        var start = ev.resultIndex || 0;
        for (var i = start; i < ev.results.length; i++) {
          var r = ev.results[i];
          if (!r) continue;
          var tr = r[0] ? String(r[0].transcript || '') : '';
          if (r.isFinal) fin += tr; else inter += tr;
        }
        if (fin) finalText += fin;
        interimText = inter;
        var shown = (finalText + interimText).trim();
        updateBar(listeningText(el, shown));
      } catch (e) {}
    };
    rec.onerror = function (ev) {
      if (active !== st) return;
      st.error = (ev && ev.error) ? String(ev.error) : 'error';
    };
    rec.onend = function () {
      if (active !== st) return;
      var err = st.error || '';
      var text = (finalText || interimText || '').trim();
      cleanup();
      if (err && err !== 'aborted' && !text) { showWebError(err); return; }
      if (text) { applyResult(el, text); return; }
      if (err === 'aborted') return;
      toast('🎙️ 말소리가 들리지 않았어요. 다시 눌러 말씀해 주세요.');
    };
    showBar('web', el);
    try { rec.start(); } catch (e) {
      cleanup();
      toast('🎙️ 음성 인식을 시작하지 못했어요. 다시 시도해 주세요.');
    }
  }

  /* ---------------- Android 네이티브 (RecognizerIntent 팝업) ---------------- */
  function startNative(el, btn, native) {
    var st = beginActive(el, btn, 'native');
    showBar('native', el);
    var promise;
    try { promise = native.start({ lang: 'ko-KR', prompt: promptForField(el) }); }
    catch (e) { promise = Promise.reject(e); }
    Promise.resolve(promise).then(function (res) {
      if (active !== st) return;    // 그 사이 취소됨
      var cancelled = st.cancelled || !!(res && res.cancelled);
      var text = (res && typeof res.text === 'string') ? res.text : '';
      if (!text && res && res.results && res.results.length) text = String(res.results[0] || '');
      cleanup();
      if (cancelled) return;
      if (text && text.trim()) applyResult(el, text);
      else toast('🎙️ 말소리가 들리지 않았어요. 다시 눌러 말씀해 주세요.');
    }).catch(function (err) {
      if (active !== st) return;
      var code = String((err && (err.code || err.message)) || err || '');
      cleanup();
      if (/not.?implemented|unimplemented|unavailable|not.?found|no.?activity/i.test(code)) {
        if (getWebSR()) { startWeb(el, btn); return; }
        toast('🎙️ 이 기기에서는 음성 인식 창을 열 수 없어요. 키보드의 🎙️ 마이크 버튼을 눌러 말씀해 주세요.');
      } else if (/permission|denied|not.?allowed/i.test(code)) {
        toast('🎤 마이크 권한이 없어요. 설정 → 애플리케이션 → 포켓집사 → 권한에서 마이크를 허용해 주세요.');
      } else {
        toast('🎙️ 음성 인식을 시작하지 못했어요. 다시 시도해 주세요.');
      }
    });
  }

  /* ---------------- 🎤 클릭 ---------------- */
  function onMicClick(el, btn, forceTarget) {
    if (active && active.btn === btn && btn) {
      // 같은 🎤 를 다시 누르면 중지 (웹: 들은 내용으로 마무리 · 네이티브: 취소)
      if (active.mode === 'web' && active.rec) { try { active.rec.stop(); } catch (e) { cancelActive(); } }
      else cancelActive();
      return;
    }
    if (active) cancelActive();
    // 지금 커서가 있는(마지막으로 포커스된) 칸이 있으면 그 칸에 받아 적는다 (숫자 칸 포함)
    var target = forceTarget ? el : resolveTarget(el);
    var native = nativeBridge();
    if (native) { startNative(target, btn, native); return; }
    startWeb(target, btn);
  }

  /** 지정한 칸을 무조건 대상으로 고정해 음성 입력을 바로 시작한다
   *  (빠른 기록 팝업 #qrText · 퀵 바 [음성] 모드 — 이전에 포커스가 있던 다른 칸을 따르지 않는다). */
  function startOn(el) {
    try {
      if (!el) return false;
      if (active) cancelActive();
      injectStyles();
      ensureBar();
      lastFocused = { el: el, at: Date.now() };
      try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
      var native = nativeBridge();
      var btn = micFor(el);
      if (native) { startNative(el, btn, native); return true; }
      startWeb(el, btn);
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- 시작 ---------------- */
  function onFocusIn(ev) {
    try {
      var el = ev && ev.target;
      if (!el || el.nodeType !== 1) return;
      rememberFocus(el);
      // 듣는 중에 다른 입력칸을 누르면 그 칸으로 대상을 바로 바꾼다 (배지 문구도 같이)
      if (active && active.target !== el && isVoiceableField(el)) {
        active.target = el;
        highlightTarget(el, true);
        updateBar(listeningText(el, ''));
        setBarHint(el);
      }
    } catch (e) {}
    queueScan();
  }

  function init() {
    injectStyles();
    ensureBar();
    scan();
    initObserver();
    try { document.addEventListener('focusin', onFocusIn, true); } catch (e) {}
    try { document.addEventListener('pointerdown', function (ev) {
      // 입력칸을 누르면(포커스 전) 바로 기억 (Safari 등 포커스가 늦게 잡히는 경우 대비)
      var t = ev && ev.target && ev.target.closest ? ev.target.closest('input, textarea') : null;
      if (t) rememberFocus(t);
    }, true); } catch (e) {}
    try { setInterval(queueScan, 2000); } catch (e) {}
  }

  window.WooriVoiceInput = {
    version: '1.2.0',
    scan: scan,
    attachTo: attachTo,
    isEligible: isEligible,
    startFor: function (el, opts) {
      var btn = micFor(el);
      if (btn) onMicClick(el, btn, !!(opts && opts.force));
    },
    startOn: startOn,
    stop: function () {
      if (active && active.mode === 'web' && active.rec) { try { active.rec.stop(); } catch (e) { cancelActive(); } }
      else cancelActive();
    },
    cancel: cancelActive,
    isListening: function () { return !!active; },
    state: function () {
      return active ? { mode: active.mode, targetId: active.target && active.target.id, targetName: fieldNameOf(active.target), listening: true } : { listening: false };
    },
    resolveTarget: resolveTarget,
    rememberFocus: rememberFocus,
    micFor: micFor,
    findRowContainer: findRowContainer,
    fieldNameOf: fieldNameOf,
    parseSpokenNumber: parseSpokenNumber,
    fieldFormatKind: fieldFormatKind,
    formatForField: formatForField,
    _applyResult: applyResult
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
