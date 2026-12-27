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
  var NATIVE_SILENCE_MS = 3500;   // 🔇 침묵 여유 대기 — 말이 끝난 뒤에도 잠시(3.5초) 더 기다려 준다
  var WEB_SILENCE_MS = 3500;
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
      /* 🎙️ 자체 음성 입력 창 — 앱 안 오버레이(하단 고정). 예시 문구는 맨 위에 고정으로 계속 보이고, 말한 글자는 크게(20px) + 파형이 움직인다. */
      '#voiceInputBar{position:fixed;left:0;right:0;bottom:0;top:auto;margin:0 auto;width:100%;max-width:480px;box-sizing:border-box;z-index:2147483000;display:none;flex-direction:column;gap:10px;padding:12px 16px calc(16px + env(safe-area-inset-bottom, 0px));border-radius:22px 22px 0 0;background:rgb(17 18 20 / .97);color:#fff;font-family:inherit;font-size:13px;font-weight:800;line-height:1.35;box-shadow:0 -12px 40px rgb(0 0 0 / .38);}',
      '#voiceInputBar.vi-show{display:flex;animation:viSheetUp .18s ease-out;}',
      '@keyframes viSheetUp{from{transform:translateY(18px);opacity:.4;}to{transform:translateY(0);opacity:1;}}',
      '#voiceInputBar .vi-example{display:flex;align-items:center;gap:6px;min-height:30px;padding:6px 10px;border-radius:10px;background:rgb(255 255 255 / .1);font-size:11.5px;font-weight:700;color:rgb(255 255 255 / .88);line-height:1.4;word-break:keep-all;}',
      '#voiceInputBar .vi-example b{color:#A7F3D0;font-weight:800;}',
      '#voiceInputBar .vi-mic-row{display:flex;align-items:center;gap:10px;min-width:0;}',
      '#voiceInputBar .vi-bar-main{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1 1 auto;}',
      '#voiceInputBar .vi-bar-text{min-width:0;line-height:1.35;white-space:normal;word-break:keep-all;overflow-wrap:anywhere;display:flex;flex-direction:column;gap:2px;}',
      '#voiceInputBar .vi-bar-status{font-size:11px;font-weight:700;color:rgb(255 255 255 / .72);}',
      '#voiceInputBar .vi-live{font-size:20px;font-weight:900;line-height:1.3;color:#fff;min-height:26px;word-break:keep-all;overflow-wrap:anywhere;}',
      '#voiceInputBar .vi-live.vi-live-empty{font-size:15px;font-weight:700;color:rgb(255 255 255 / .55);}',
      '#voiceInputBar .vi-wave{display:flex;align-items:center;justify-content:center;gap:4px;height:36px;min-width:52px;flex:0 0 auto;}',
      '#voiceInputBar .vi-wave i{display:block;width:5px;height:10px;border-radius:99px;background:linear-gradient(180deg,#A7F3D0,#2E9E7A);animation:viWave .9s ease-in-out infinite;}',
      '#voiceInputBar .vi-wave i:nth-child(1){animation-delay:-.75s;}',
      '#voiceInputBar .vi-wave i:nth-child(2){animation-delay:-.55s;}',
      '#voiceInputBar .vi-wave i:nth-child(3){animation-delay:-.35s;}',
      '#voiceInputBar .vi-wave i:nth-child(4){animation-delay:-.15s;}',
      '#voiceInputBar .vi-wave i:nth-child(5){animation-delay:-.45s;}',
      '#voiceInputBar .vi-wave i:nth-child(6){animation-delay:-.65s;}',
      '#voiceInputBar .vi-wave.vi-paused i{animation-play-state:paused;opacity:.45;}',
      '@keyframes viWave{0%,100%{height:8px;opacity:.75;}50%{height:32px;opacity:1;}}',
      '#voiceInputBar .vi-bar-hint{min-width:0;font-size:10.5px;font-weight:600;line-height:1.35;color:rgb(255 255 255 / .7);white-space:normal;word-break:keep-all;overflow-wrap:anywhere;}',
      '#voiceInputBar .vi-btn-row{display:flex;gap:8px;align-items:stretch;}',
      '#voiceInputBar .vi-bar-btn{appearance:none;-webkit-appearance:none;border:0;border-radius:14px;min-height:48px;padding:0 14px;font-family:inherit;font-size:14px;font-weight:800;cursor:pointer;background:rgb(255 255 255 / .14);color:#fff;white-space:nowrap;flex:1 1 0;display:inline-flex;align-items:center;justify-content:center;gap:5px;}',
      '#voiceInputBar .vi-bar-btn.vi-bar-stop{background:#fff;color:#111214;flex:1 1 0;}',
      '#voiceInputBar .vi-bar-btn:active{transform:scale(.97);}',
      '#voiceInputBar .vi-bar-btn.vi-bar-hidden{display:none;}'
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

  /* ---------------- 듣는 중 오버레이 (앱 안 자체 음성 입력 창) ---------------- */
  function ensureBar() {
    var bar = document.getElementById(BAR_ID);
    if (bar) return bar;
    injectStyles();
    bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', '포켓집사 음성 입력');
    bar.setAttribute('aria-live', 'polite');
    bar.innerHTML =
      '<div class="vi-example" id="viBarExample"><span aria-hidden="true">📝</span><span id="viBarHint">예: “스타벅스 4,500원 롯데카드”</span></div>' +
      '<div class="vi-mic-row">' +
        '<span class="vi-bar-main">' +
          '<span class="vi-bar-text" id="viBarText">' +
            '<span class="vi-bar-status" id="viBarStatus">🔴 듣는 중...</span>' +
            '<span class="vi-live vi-live-empty" id="viLiveCaption">말해 주세요…</span>' +
          '</span>' +
          '<span class="vi-bar-hint" id="viBarSubHint">말이 끝나면 잠시 기다려 주세요 — 자동으로 받아 적어요</span>' +
        '</span>' +
        '<span class="vi-wave" id="viWave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>' +
      '</div>' +
      '<div class="vi-btn-row">' +
        '<button type="button" class="vi-bar-btn vi-bar-stop" id="viBarStopBtn">⏹ 말 끝 · 완료</button>' +
        '<button type="button" class="vi-bar-btn" id="viBarRetryBtn">🔄 다시 말하기</button>' +
        '<button type="button" class="vi-bar-btn" id="viBarCancelBtn">✕ 취소</button>' +
      '</div>';
    document.body.appendChild(bar);
    ['touchstart', 'touchmove', 'touchend'].forEach(function (t) {
      bar.addEventListener(t, function (ev) { try { ev.stopPropagation(); } catch (e) {} }, { passive: true });
    });
    bar.addEventListener('click', function (ev) { try { ev.stopPropagation(); } catch (e) {} });
    var stopBtn = document.getElementById('viBarStopBtn');
    if (stopBtn) stopBtn.addEventListener('click', function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
      if (!active) return;
      if (active.mode === 'web' && active.rec) { try { active.rec.stop(); } catch (e) { cancelActive(); } }
      else if (active.mode === 'native' && active.native && typeof active.native.stop === 'function') {
        try { active.native.stop({}); } catch (e) { cancelActive(); }
      } else {
        cancelActive();
      }
    });
    var retryBtn = document.getElementById('viBarRetryBtn');
    if (retryBtn) retryBtn.addEventListener('click', function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
      restartActive();
    });
    var cancelBtn = document.getElementById('viBarCancelBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
      cancelActive();
    });
    return bar;
  }

  function setWaveOn(on) {
    var w = document.getElementById('viWave');
    if (w) w.classList.toggle('vi-paused', !on);
  }

  function showBar(mode, target) {
    var bar = ensureBar();
    setBarHint(target);
    updateBar(listeningText(target, ''));
    setWaveOn(true);
    bar.classList.add('vi-show');
    bar.style.display = 'flex';
    // 🎙️ 오버레이에 가리지 않도록 대상 입력칸을 화면 가운데 위로 올려 둔다
    try {
      if (target && target.scrollIntoView) {
        setTimeout(function () {
          try {
            var r = target.getBoundingClientRect();
            var vh = window.innerHeight || 800;
            var safeBottom = vh - (bar.offsetHeight || 220) - 16;
            if (r.bottom > safeBottom || r.top < 8) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
          } catch (e) {}
        }, 40);
      }
    } catch (e) {}
  }

  function updateBarFull(status, live) {
    var st = document.getElementById('viBarStatus');
    if (st) st.textContent = status;
    var lv = document.getElementById('viLiveCaption');
    if (lv) {
      var t = String(live || '').trim();
      lv.textContent = t || '말해 주세요…';
      lv.classList.toggle('vi-live-empty', !t);
    }
  }

  /** listeningText(...) 전체 문구를 상태 줄 + 실시간 큰 자막으로 나눠 보여 준다 (textContent 에 둘 다 들어간다) */
  function updateBar(txt) {
    var s = String(txt == null ? '' : txt);
    var m = /^(.*?…)\s*(?:“([\s\S]*)”)?\s*$/.exec(s);
    if (m) { updateBarFull(m[1], m[2] || ''); return; }
    updateBarFull(s, '');
  }

  /** 지금 커서가 놓인 칸·열려 있는 탭에 맞는 쉬운 말하기 예시 (음성 창 맨 위에 말하는 동안에도 계속 고정 표시) */
  function hintForField(el) {
    try {
      var kind = el ? fieldFormatKind(el) : null;
      var ctx = el ? contextText(el) : '';
      if (kind === 'year') return '예: “1964년” → 1964';
      if (kind === 'monthday') return '예: “1월 15일” → 01-15';
      if (kind === 'date') return '예: “2026년 12월 25일” → 2026-12-25';
      if (kind === 'yearmonth') return '예: “2027년 8월” → 2027-08';
      if (kind === 'time') return '예: “8시 30분” → 08:30';
      if (/몸무게|체중|kg/i.test(ctx)) return '예: “감자 몸무게 4.2kg”';
      if (el && isNumericField(el)) return '예: “이만원” · “삼성전자 60만 원 3개월 할부”';
      var id = el && el.id ? String(el.id) : '';
      // 🎙️✨ 말로 자동 기록(#qrText) · AI 입력창(#aiNoteInput) — 기록·할부·말로 기능 실행까지 한 줄 예시
      if (id === 'qrText' || id === 'aiNoteInput' || (el && el.hasAttribute && el.hasAttribute('data-vi-force'))) {
        return '예: “스타벅스 4,500원 롯데카드” · “이마트 장보기 32,000원 체크카드” · “위 바 꺼 줘”';
      }
      // 열려 있는 탭에 맞는 생활 말하기 예시
      var hub = '';
      try {
        var av = document.querySelector('.hub-view.active');
        hub = (av && av.id) ? av.id : '';
      } catch (eHub) {}
      if (hub === 'hubFridge' || /냉장|냉동|식재료|유통기한|소비기한|품목/.test(ctx)) return '예: “우유 1개 냉장실 위칸 12월 30일까지” · “계란 1판 냉장고”';
      if (hub === 'hubPantry' || /팬트리|창고|세제|용품/.test(ctx)) return '예: “물티슈 3개 팬트리”';
      if (hub === 'hubGamja' || /반려동물|접종|사료|몸무게|체중/.test(ctx)) return '예: “감자 몸무게 4.2kg” · “광견병 접종”';
      if (hub === 'hubMed' || /약|영양제|비타민|복용/.test(ctx)) return '예: “비타민D 1알”';
      if (hub === 'hubCar' || /주유|주행거리|정비|보험/.test(ctx)) return '예: “주유 5만 원”';
      if (hub === 'hubSubs' || /구독|고정비/.test(ctx)) return '예: “넷플릭스 17,000원”';
      if (hub === 'hubAsset' || /주식|종목|배당|연금/.test(ctx)) return '예: “삼성전자 10주 700,000원”';
      if (hub === 'hubIns' || /보험/.test(ctx)) return '예: “삼성생명 보험료 85,000원”';
      if (hub === 'hubEvents' || /경조사|축의금|모임/.test(ctx)) return '예: “축의금 100,000원”';
      if (hub === 'hubHome' || /관리비|전기세|가스비/.test(ctx)) return '예: “전기세 42,000원”';
      return '예: “스타벅스 4,500원 롯데카드” · “이마트 장보기 32,000원 체크카드” · “위 바 꺼 줘”';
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
    setWaveOn(false);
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
    active = { target: el, btn: btn, mode: mode, rec: null, native: null, cancelled: false, error: '', baseValue: String(el.value || ''), shown: '', listeners: [], silenceTimer: null };
    setBtnListening(btn, true);
    highlightTarget(el, true);
    return active;
  }

  function cleanup() {
    var st = active;
    if (st) {
      if (st.silenceTimer) { try { clearTimeout(st.silenceTimer); } catch (e) {} st.silenceTimer = null; }
      (st.listeners || []).forEach(function (h) { try { if (h && typeof h.remove === 'function') h.remove(); } catch (e) {} });
      try { if (st.btn) setBtnListening(st.btn, false); } catch (e2) {}
    }
    highlightTarget(null, false);
    hideBar();
    active = null;
  }

  function cancelActive() {
    var st = active;
    if (!st) { hideBar(); return; }
    st.cancelled = true;
    if (st.mode === 'web' && st.rec) { try { st.rec.abort(); } catch (e) {} }
    else if (st.mode === 'native' && st.native && typeof st.native.cancel === 'function') { try { st.native.cancel({}); } catch (e2) {} }
    cleanup();
  }

  /** 🔄 다시 말하기 — 지금 듣던 세션을 멈추고 같은 칸으로 바로 다시 시작한다 */
  function restartActive() {
    var st = active;
    if (!st) return;
    var el = st.target, btn = st.btn, native = st.native;
    if (st.mode === 'web') {
      try { if (st.rec) st.rec.abort(); } catch (e) {}
      cleanup();
      startWeb(el, btn);
    } else {
      try { if (native && typeof native.cancel === 'function') native.cancel({}); } catch (e2) {}
      cleanup();
      if (native) startNative(el, btn, native); else startWeb(el, btn);
    }
    toast('🔄 다시 말해 주세요');
  }

  /* ---------------- 한국어 발음 · 금액 · 가맹점 오인식 교정 ---------------- */
  /* ============================================================
   * 🎤 한국어 수량·단위 변환 + 말·글자 교정 학습 (2026-12-27)
   * ------------------------------------------------------------
   * · "두부 한 모" → "두부 1모" · "두부 한 모 반" → "두부 1.5모"
   *   "계란 한 판" → "계란 1판" · "콜라 세 캔" → "콜라 3캔"
   *   "삼겹살 두 근" → "삼겹살 2근" · "비타민 디 두 알" → "비타민D 2알"
   * · 오변환(False Positive) 방지 — 숫자 낱말은 반드시 왼쪽 단어 경계(^/공백/구두점)에서 시작하고,
   *   '한 모'처럼 단위와 **공백으로** 떨어져 있을 때만 바꾼다.
   *   → 두부·한우·한식·세제·네모·열무·열쇠·일요일·이마트·삼겹살·사과·오이·육개장·칠리·팔도·구이·알약·반찬 은 그대로.
   * · 🧠 말·글자 자동 바꿈(voice_replace) 학습 규칙을 postProcessSpeech 가 가장 먼저 적용한다.
   * · 음성 입력으로 채워진 글자 칸에서 사용자가 단어를 고치면(예: 한 모 → 1모) blur·저장 시
   *   바뀐 구간만 뽑아 ai_rule_voice_replace_* 로 저장하고 "🧠 학습했어요: “…” → “…”" 토스트.
   * ============================================================ */
  var VOICE_WORD_FIXES = [
    [/비타민\s*디(?!가-힣)/g, '비타민D'],
    [/비타민\s*씨(?!가-힣)/g, '비타민C'],
    [/비타민\s*비(?!가-힣)/g, '비타민B'],
    [/비타민\s*이(?!가-힣)/g, '비타민E'],
    [/비타민\s*에이(?!가-힣)/g, '비타민A'],
    [/오메가\s*쓰리/g, '오메가3'],
    [/오메가\s*삼/g, '오메가3'],
    [/코카\s*콜라/g, '코카콜라'],
    [/펩시\s*콜라/g, '펩시콜라'],
    [/칠성\s*사이다/g, '칠성사이다'],
    [/삼다\s*수/g, '삼다수'],
    [/신\s*라면/g, '신라면'],
    [/진\s*라면/g, '진라면'],
    [/삼양\s*라면/g, '삼양라면'],
    [/햇\s*반/g, '햇반'],
    [/서울\s*우유/g, '서울우유'],
    [/매일\s*우유/g, '매일우유'],
    [/남양\s*우유/g, '남양우유'],
    [/삼성\s*생명/g, '삼성생명'],
    [/한화\s*생명/g, '한화생명'],
    [/교보\s*생명/g, '교보생명'],
    [/삼성\s*화재/g, '삼성화재'],
    [/현대\s*해상/g, '현대해상'],
    [/메리츠\s*화재/g, '메리츠화재'],
    [/KB\s*손해보험/gi, 'KB손해보험'],
    [/DB\s*손해보험/gi, 'DB손해보험'],
    [/삼성\s*전자/g, '삼성전자'],
    [/SK\s*하이닉스/gi, 'SK하이닉스'],
    [/LG\s*에너지\s*솔루션/gi, 'LG에너지솔루션'],
    [/네이버\s*페이/g, '네이버페이'],
    [/카카오\s*페이/g, '카카오페이'],
    [/토스\s*페이/g, '토스페이'],
    [/삼성\s*페이/g, '삼성페이'],
    [/애플\s*페이/g, '애플페이'],
    [/이마트\s*24/g, '이마트24']
  ];

  var QTY_UNITS = [
    '킬로그램', '키로그램', '밀리리터', '숟가락', '개월', '봉지', '다발', '켤레', '자루', '조각', '묶음',
    '인분', '상자', '박스', '세트', '포기', '캡슐', '개입', '그램', '리터', '송이', '뿌리', '마리', '그릇',
    '스푼', '킬로', '키로', '시간', '공기', '접시', 'kg', 'ml',
    '모', '개', '봉', '팩', '병', '캔', '통', '판', '알', '줄', '장', '단', '망', '컵', '잔', '근', '정', '포',
    '주', '권', '벌', '회', '번', '일', '달', '년', '명', '분', '살', '쪽', 'g', 'L'
  ].sort(function (a, b) { return b.length - a.length; });

  // 고유어 관형사/수사 — 한 · 두 · 세 · 네 · 다섯 … 아흔아홉 (단위 앞에만 쓰는 형태)
  var QTY_NATIVE = (function () {
    var ones = { 1: '한', 2: '두', 3: '세', 4: '네', 5: '다섯', 6: '여섯', 7: '일곱', 8: '여덟', 9: '아홉' };
    var tens = { 1: '열', 2: '스물', 3: '서른', 4: '마흔', 5: '쉰', 6: '예순', 7: '일흔', 8: '여든', 9: '아흔' };
    var map = {};
    for (var n = 1; n <= 99; n++) {
      var t = Math.floor(n / 10), o = n % 10, w;
      if (t === 0) w = ones[o];
      else if (o === 0) w = (t === 2) ? '스무' : tens[t];
      else w = tens[t] + ones[o];
      if (w) map[w] = n;
    }
    return map;
  })();
  var QTY_NATIVE_RE = Object.keys(QTY_NATIVE).sort(function (a, b) { return b.length - a.length; }).join('|');
  var QTY_UNIT_RE = '(?:' + QTY_UNITS.join('|') + ')';
  var QTY_LEFT = '(^|[^가-힣A-Za-z0-9])';
  var QTY_RIGHT = '(?=$|[^가-힣]|은|는|이|가|을|를|도|만|씩|쯤|의|과|와|랑|이랑|하고|부터|까지|더|이나|나|에|에는|에서|으로|로|처럼|보다|마다)';
  var QTY_SINO_TOKEN = '[일이삼사오육칠팔구십백천]{1,5}';

  /** 한자어 수사(일·이·삼 … 십·백·천) 토큰 → 숫자. 단독 '이'(이 주·이 달·이 병 같은 지시어)와 '천'은 뺀다. */
  function parseSinoCountToken(tok) {
    if (!tok || tok === '이' || tok === '천' || tok.length > 5) return null;
    var d = { '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 };
    var v = 0, cur = 0, ok = false;
    for (var i = 0; i < tok.length; i++) {
      var ch = tok.charAt(i);
      if (d[ch]) { if (cur) return null; cur = d[ch]; ok = true; }
      else if (ch === '십') { v += (cur || 1) * 10; cur = 0; ok = true; }
      else if (ch === '백') { v += (cur || 1) * 100; cur = 0; ok = true; }
      else if (ch === '천') { v += (cur || 1) * 1000; cur = 0; ok = true; }
      else return null;
    }
    v += cur;
    if (!ok || v < 1 || v > 9999) return null;
    return v;
  }

  function fmtQtyNumber(n) {
    if (!isFinite(n)) return '';
    var r = Math.round(n * 10) / 10;
    return (Math.floor(r) === r) ? String(r) : r.toFixed(1);
  }

  /** "두부 한 모" → "두부 1모" · "두부 한 모 반" → "두부 1.5모" · "두부 반 모" → "두부 0.5모"
   *  오변환 방지: 숫자 낱말과 단위 사이에 반드시 공백이 있어야 한다(네모·세제·육개장·한우·열무 등은 손대지 않는다). */
  function convertKoreanQuantities(text) {
    var t = String(text == null ? '' : text);
    if (!t) return '';
    try {
      // 1) N + 단위 + 반 → N.5단위 (한 모 반 → 1.5모 · 두 개 반 → 2.5개)
      t = t.replace(new RegExp(QTY_LEFT + '(\\d+(?:\\.\\d+)?)\\s+(' + QTY_UNIT_RE + ')\\s+반' + QTY_RIGHT, 'g'), function (m, pre, num, unit) {
        return pre + fmtQtyNumber(Number(num) + 0.5) + unit;
      });
      t = t.replace(new RegExp(QTY_LEFT + '(' + QTY_NATIVE_RE + ')\\s+(' + QTY_UNIT_RE + ')\\s+반' + QTY_RIGHT, 'g'), function (m, pre, w, unit) {
        var n = QTY_NATIVE[w];
        if (unit === '일' || !n) return m;
        return pre + fmtQtyNumber(n + 0.5) + unit;
      });
      t = t.replace(new RegExp(QTY_LEFT + '(' + QTY_SINO_TOKEN + ')\\s+(' + QTY_UNIT_RE + ')\\s+반' + QTY_RIGHT, 'g'), function (m, pre, tok, unit) {
        var n = parseSinoCountToken(tok);
        if (!n || (unit === '일' && n < 3)) return m;
        return pre + fmtQtyNumber(n + 0.5) + unit;
      });
      // 2) 반 + 단위 → 0.5단위 (반 모 → 0.5모 · 반 개 → 0.5개)
      t = t.replace(new RegExp(QTY_LEFT + '반\\s+(' + QTY_UNIT_RE + ')' + QTY_RIGHT, 'g'), function (m, pre, unit) {
        return pre + '0.5' + unit;
      });
      // 3) 숫자 + 공백 + 단위 → 붙여 쓰기 (1 모 → 1모 · 1.5 개 → 1.5개)
      t = t.replace(new RegExp(QTY_LEFT + '(\\d+(?:\\.\\d+)?)\\s+(' + QTY_UNIT_RE + ')' + QTY_RIGHT, 'g'), function (m, pre, num, unit) {
        return pre + num + unit;
      });
      // 4) 고유어 수사 + 단위 (한 모 → 1모 · 세 캔 → 3캔 · 스물한 개 → 21개)
      t = t.replace(new RegExp(QTY_LEFT + '(' + QTY_NATIVE_RE + ')\\s+(' + QTY_UNIT_RE + ')' + QTY_RIGHT, 'g'), function (m, pre, w, unit) {
        var n = QTY_NATIVE[w];
        if (!n || unit === '일') return m;   // '한 일' 같은 표현은 건드리지 않는다
        return pre + n + unit;
      });
      // 5) 한자어 수사 + 단위 (삼 캔 → 3캔 · 이십 개 → 20개 ... 단 '이'(2)는 지시어와 겹쳐 제외)
      t = t.replace(new RegExp(QTY_LEFT + '(' + QTY_SINO_TOKEN + ')\\s+(' + QTY_UNIT_RE + ')' + QTY_RIGHT, 'g'), function (m, pre, tok, unit) {
        var n = parseSinoCountToken(tok);
        if (!n) return m;
        if (unit === '일' && n < 3) return m;
        return pre + n + unit;
      });
    } catch (e) {}
    return t;
  }

  /** 🧠 우리집 말·글자 바꿈 규칙(voice_replace) 적용 */
  function applyVoiceReplaceRules(text) {
    try {
      var R = window.WooriAILearningRules;
      if (R && typeof R.applyVoiceReplace === 'function') return R.applyVoiceReplace(text);
    } catch (e) {}
    return text;
  }

  function applyVoiceWordFixes(text) {
    var t = String(text == null ? '' : text);
    for (var i = 0; i < VOICE_WORD_FIXES.length; i++) {
      try { t = t.replace(VOICE_WORD_FIXES[i][0], VOICE_WORD_FIXES[i][1]); } catch (e) {}
    }
    return t;
  }

  /* ---------------- 🎯 음성 인식 후보 5개 중 우리집 단어 우선 선택 (2026-12-27) ---------------- */
  var SPEECH_CAND_MAX = 5;
  var CAND_QTY_RE = /\d[\d,]*(?:\.\d+)?\s?(?:원|개|모|봉지|봉|팩|병|캔|통|판|알|줄|장|포기|단|다발|망|상자|박스|세트|묶음|조각|컵|잔|그릇|인분|마리|근|킬로그램|키로그램|킬로|키로|kg|그램|g|리터|L|밀리리터|ml|송이|뿌리|쪽|개입|스푼|숟가락|정|포|캡슐|주|권|벌|켤레|자루|회|번|개월|일|주|달|년|명|분|살|시간|공기|접시)/;
  var CAND_LEFTOVER_QTY_RE = /(?:^|\s)(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|스무|스물한|스물두|스물세|서른|마흔|쉰)\s+(?:모|개|봉지|봉|팩|병|캔|통|판|알|줄|장|포기|단|다발|망|상자|박스|세트|묶음|조각|컵|잔|그릇|인분|마리|근|킬로|키로|그램|리터|송이|뿌리|쪽|개입|스푼|숟가락|정|포|캡슐|주|권|벌|켤레|자루|회|번|개월|달|년|명|분|살|시간|공기|접시)(?=$|\s|[^가-힣])/;
  function candNorm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, ''); }
  /** 우리집 냉장고·팬트리·약·가계부 기록에 쌓인 이름 (후보 선택 가산점용) */
  function collectHouseVocab() {
    var seen = {}, out = [];
    try {
      var LS = window.localStorage;
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k) continue;
        if (!/^(item_|custom_|pantry_item_|med_item_|tx_)/.test(k)) continue;
        if (k.indexOf('tx_meta') === 0 || k.indexOf('tx_inst') === 0) continue;
        var o = null;
        try { o = JSON.parse(LS.getItem(k) || 'null'); } catch (e) { continue; }
        if (!o || typeof o !== 'object') continue;
        if (o.deleted) continue;
        var nm = o.name || o.title || o.item || '';
        nm = String(nm).replace(/\s*\(\d+\/\d+\)\s*$/, '').replace(/\s+/g, ' ').trim();
        if (nm.length < 2 || nm.length > 24) continue;
        // 음성 후처리와 같은 기준으로 다듬은 모양으로 비교한다 (예: “서울 우유” → “서울우유”)
        try { nm = postProcessSpeech(nm); } catch (eN) {}
        var nk = String(nm).toLowerCase().replace(/\s+/g, ' ').trim();
        if (nk.length < 2 || seen[nk]) continue;
        seen[nk] = 1; out.push(nk);
      }
    } catch (e) {}
    return out;
  }
  /** 우리집 학습 규칙(voice_replace · ai_rule_*)의 키워드·결과 (후보 선택 가산점용) */
  function collectLearnedWords() {
    var seen = {}, out = [];
    function add(w) {
      var n = candNorm(w);
      if (n.length < 2 || seen[n]) return;
      seen[n] = 1; out.push(n);
    }
    try {
      var R = window.WooriAILearningRules;
      if (R) {
        if (typeof R.listVoiceReplaceRules === 'function') R.listVoiceReplaceRules().forEach(function (r) { add(r.keyword); add(r.result); });
        if (typeof R.all === 'function') R.all().forEach(function (r) { add(r.keyword); if (r.field === 'voice_replace') add(r.result); });
      }
    } catch (e) {}
    return out;
  }
  /** 🎯 STT 후보 여러 개 중 “우리집에 맞는 말”을 고른다.
   *  · 학습 규칙 키워드 포함 +30 · 냉장고·팬트리·약·가계부 이름 일치 +40 / 부분 +30
   *  · 숫자+단위 정규화(1모·2개·3개월·4,500원) +25(바뀜)·+12(이미 정리됨) · 아직 “한 모”처럼 남은 수량 표현 −10
   *  · 점수가 같으면 기기 STT가 먼저 준 후보(1순위)을 그대로 둔다. */
  function pickBestSpeechCandidate(candidates, targetEl, opts) {
    var rawList = Array.isArray(candidates) ? candidates : [candidates];
    var list = [];
    for (var i0 = 0; i0 < rawList.length; i0++) {
      var c0 = String(rawList[i0] == null ? '' : rawList[i0]).replace(/\s+/g, ' ').trim();
      if (c0 && list.indexOf(c0) < 0) list.push(c0);
    }
    if (list.length > SPEECH_CAND_MAX) list = list.slice(0, SPEECH_CAND_MAX);
    if (!list.length) return '';
    if (list.length === 1) return postProcessSpeech(list[0]);
    var vocab = collectHouseVocab();
    var learned = collectLearnedWords();
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var raw = list[i];
      var proc = postProcessSpeech(raw);
      if (!proc) continue;
      // 띄어쓰기를 그대로 둔 글에서 비교한다 — “코스트 코”처럼 어긋난 오인식은 “코스트코”와 다른 말로 본다
      var rawL = raw.toLowerCase(), procL = proc.toLowerCase();
      var score = 0, j;
      for (j = 0; j < learned.length; j++) {
        if (learned[j].length >= 2 && (rawL.indexOf(learned[j]) >= 0 || procL.indexOf(learned[j]) >= 0)) { score += 30; break; }
      }
      var vocabScore = 0;
      for (j = 0; j < vocab.length; j++) {
        var w = vocab[j];
        if (!w || w.length < 2) continue;
        if (procL === w) vocabScore = Math.max(vocabScore, 40);
        else if (procL.indexOf(w) >= 0) vocabScore = Math.max(vocabScore, 30);
        else if (procL.length >= 2 && w.indexOf(procL) >= 0) vocabScore = Math.max(vocabScore, 20);
      }
      score += vocabScore;
      if (CAND_QTY_RE.test(proc)) score += (raw !== proc ? 25 : 12);
      if (CAND_LEFTOVER_QTY_RE.test(proc)) score -= 10;
      if (!best || score > best.score) best = { text: proc, raw: raw, score: score, index: i };
    }
    return best ? best.text : postProcessSpeech(list[0]);
  }

  /* ---------------- 🧠 음성 입력칸 수정 → 자동 학습 (voice_replace) ---------------- */
  var VOICE_LEARN_MAX_AGE_MS = 30 * 60 * 1000;
  function readVoiceSnap(el) { try { return el && el.__pivVoiceSnap ? el.__pivVoiceSnap : null; } catch (e) { return null; } }
  function writeVoiceSnap(el, snap) { try { el.__pivVoiceSnap = snap; } catch (e) {} }
  function clearVoiceSnap(el) { try { if (el) delete el.__pivVoiceSnap; } catch (e) {} }

  function recordVoiceResult(el, prevValue, nextValue, addedText) {
    try {
      if (!el || !addedText) return;
      writeVoiceSnap(el, { after: String(nextValue), prev: String(prevValue || ''), added: String(addedText), at: Date.now() });
    } catch (e) {}
  }

  /** 음성 결과(before) → 사용자가 고친 값(after) 사이에서 바뀐 토막만 뽑는다.
   *  · 공통 앞·뒤 토큰을 뺀 가운데 구간만 학습한다. (두부 한 모 → 두부 1모 이면 "한 모" → "1모")
   *  · 전체를 지우고 새로 쓴 경우(공통 토큰 0) · 끼워넣기/지우기만 한 경우 · 한 글자 교체는 학습하지 않는다. */
  function computeVoiceEditDiff(beforeStr, afterStr, addedStr) {
    var before = String(beforeStr == null ? '' : beforeStr).replace(/\s+/g, ' ').trim();
    var after = String(afterStr == null ? '' : afterStr).replace(/\s+/g, ' ').trim();
    var added = String(addedStr == null ? '' : addedStr).replace(/\s+/g, ' ').trim();
    if (!before || !after || before === after) return null;
    var bt = before.split(' '), at = after.split(' ');
    var addT = added ? added.split(' ') : [];
    var p = 0;
    while (p < bt.length && p < at.length && bt[p] === at[p]) p++;
    var s = 0;
    while (s < bt.length - p && s < at.length - p && bt[bt.length - 1 - s] === at[at.length - 1 - s]) s++;
    var from, to;
    if (p === 0 && s === 0) {
      // 공통 토큰이 하나도 없음 → 전체 삭제 후 새로 입력한 것으로 본다. 단 한 단어 칸에서 글자 앞뒤가 겹치는 교정만 허용
      if (bt.length === 1 && at.length === 1) {
        var od = bt[0], nw = at[0], cp = 0, cs = 0;
        while (cp < od.length && cp < nw.length && od.charAt(cp) === nw.charAt(cp)) cp++;
        while (cs < od.length - cp && cs < nw.length - cp && od.charAt(od.length - 1 - cs) === nw.charAt(nw.length - 1 - cs)) cs++;
        if (cp + cs < 1) return null;
        from = od; to = nw;
      } else return null;
    } else {
      from = bt.slice(p, bt.length - s).join(' ').trim();
      to = at.slice(p, at.length - s).join(' ').trim();
      if (!from || !to) return null;   // 순수 추가·삭제만 한 경우
    }
    if (!from || !to || from === to) return null;
    if (from.replace(/\s+/g, '').length < 2) return null;   // 한 글자 규칙은 다른 단어까지 바꿀 수 있어 제외
    if (from.length > 40 || to.length > 40) return null;
    // 음성으로 새로 들어온 부분 안에서 고친 것만 학습한다 (원래 있던 글자를 고친 건 제외)
    if (addT.length) {
      var fromTokens = from.split(' '), found = false;
      for (var i = 0; i + fromTokens.length <= addT.length && !found; i++) {
        var ok = true;
        for (var j = 0; j < fromTokens.length; j++) { if (addT[i + j] !== fromTokens[j]) { ok = false; break; } }
        if (ok) found = true;
      }
      if (!found) {
        for (var k = 0; k < addT.length; k++) {
          var a = addT[k];
          if (a && (a === from || a.indexOf(from) >= 0 || from.indexOf(a) >= 0)) { found = true; break; }
        }
      }
      if (!found) return null;
    }
    return { from: from, to: to };
  }

  /** 칸에서 포커스가 빠지거나 저장될 때: 음성 결과와 달라진 부분이 있으면 말·글자 바꿈 규칙으로 학습 */
  function checkVoiceLearning(el) {
    var snap = readVoiceSnap(el);
    if (!snap) return null;
    try {
      if (Date.now() - snap.at > VOICE_LEARN_MAX_AGE_MS) { clearVoiceSnap(el); return null; }
      var after = String(el.value == null ? '' : el.value);
      if (!after.trim()) { clearVoiceSnap(el); return null; }
      var diff = computeVoiceEditDiff(snap.after, after, snap.added);
      if (!diff) { clearVoiceSnap(el); return null; }
      var R = window.WooriAILearningRules;
      if (!R || typeof R.saveVoiceReplaceRule !== 'function') { clearVoiceSnap(el); return null; }
      var saved = R.saveVoiceReplaceRule(diff.from, diff.to, { source: 'voice_edit' });
      clearVoiceSnap(el);
      if (saved && saved.key) {
        toast('🧠 학습했어요: “' + diff.from + '” → “' + diff.to + '”');
        return diff;
      }
    } catch (e) { try { clearVoiceSnap(el); } catch (e2) {} }
    return null;
  }

  var MERCHANT_FIXES = [
    [/스타\s*벅[스쓰수슷섯]|스타벅(?!스)|스타박스|스타벅쓰/g, '스타벅스'],
    [/투\s*썸\s*플레이스|투썸\s*플레이스/g, '투썸플레이스'],
    [/메가\s*커피|매가커피/g, '메가커피'],
    [/파리\s*바게[뜨트]|파리바게트/g, '파리바게뜨'],
    [/뚜레\s*쥬르|뚜레이쥬르/g, '뚜레쥬르'],
    [/배달의?\s*민족|배달에\s*민족/g, '배달의민족'],
    [/올리브\s*영/g, '올리브영'],
    [/다이\s*소/g, '다이소'],
    [/홈\s*플러스/g, '홈플러스'],
    [/쿠\s*팡\s*이츠/g, '쿠팡이츠'],
    [/쿠\s*팡(?!이츠)/g, '쿠팡'],
    [/지에스\s*이?십오|GS\s*25|지에스25/gi, 'GS25'],
    [/맥\s*도날드/g, '맥도날드'],
    [/카카오\s*택시/g, '카카오택시'],
    [/유튜?브\s*프리미엄/g, '유튜브 프리미엄'],
    [/넷\s*플릭스/g, '넷플릭스'],
    [/이\s*마트(?!\s*24)/g, '이마트']
  ];

  /** 말한 문장에서 금액·할부 개월·#태그·가맹점 표기를 다듬는다. (글자 칸에 넣기 전)
   *  "스타벅스 아아 사천오백원" → "스타벅스 아아 4,500원"
   *  "이만 오천원 할부 삼 개월 해시태그 제주여행" → "25,000원 할부 3개월 #제주여행" */
  function postProcessSpeech(raw) {
    var t = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    // 🗣️ 전국 사투리·생활 구어체·동의어 정규화 (0원 OCR·말 통제와 같은 사전)
    try {
      if (window.WooriAppCommands && typeof window.WooriAppCommands.normalizeDialect === 'function') t = window.WooriAppCommands.normalizeDialect(t);
      else if (window.WooriFreeOCR && typeof window.WooriFreeOCR.normalizeDialect === 'function') t = window.WooriFreeOCR.normalizeDialect(t);
    } catch (eDial) {}
    if (!t) return '';
    try {
      // 🧠 우리집 말·글자 바꿈 학습 규칙 → 🎤 생활 단어 표기 보정 → 수량·단위 변환 (한 모 → 1모)
      t = applyVoiceReplaceRules(t);
      t = applyVoiceWordFixes(t);
      t = convertKoreanQuantities(t);
      for (var i = 0; i < MERCHANT_FIXES.length; i++) { try { t = t.replace(MERCHANT_FIXES[i][0], MERCHANT_FIXES[i][1]); } catch (e0) {} }
      // 한글 숫자 + 원 → 깔끔한 금액 (이미 숫자로 적힌 “4,500원”은 그대로)
      t = t.replace(/([0-9영공일이삼사오육칠팔구십백천만억조][0-9영공일이삼사오육칠팔구십백천만억조,\s]{0,18}?)\s*원/g, function (m, body) {
        var b = String(body).trim();
        if (/^[0-9,]+$/.test(b)) return m;
        var n = parseSpokenNumber(b, false);
        if (!n) return m;
        var v = Number(n);
        return isFinite(v) ? (v.toLocaleString('ko-KR') + '원') : m;
      });
      // 한글 숫자 + 개월/회 → 숫자 ("삼 개월 할부" → "3개월 할부")
      t = t.replace(/([영일이삼사오육칠팔구십]{1,5})\s*(개월|회)/g, function (m, w, u) {
        var n = parseSpokenNumber(w, false);
        return n ? (n + u) : m;
      });
      // "해시태그 제주여행" → "#제주여행"
      t = t.replace(/(?:해시\s*태그|해시태그)\s*([0-9A-Za-z가-힣_]{1,20})/g, function (m, tg) { return ' #' + tg; });
      t = t.replace(/\s+/g, ' ').trim();
    } catch (e) {}
    return t;
  }

  /* ---------------- 인식 결과 → 입력칸 ---------------- */
  function applyResult(el, raw) {
    var text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!text || !el) return;

    // 📅 날짜 · 생일 · 출생연도 · 시간 칸은 말한 내용을 그 칸의 입력 형식으로 바꿔 넣는다
    var kind = fieldFormatKind(el);
    // 🗣️ 글자 칸은 금액·개월·가맹점 오인식을 먼저 다듬는다 (숫자·날짜 칸은 각자 형식 변환기가 처리)
    if (!kind && !isNumericField(el)) text = postProcessSpeech(text);
    if (!text) return;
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
    clearVoiceSnap(el);
    try { el.value = next; } catch (e) {}
    // 입력 이벤트 → 빠른 기록 미리보기 · AI 분석 버튼 활성화 · onchange 저장 등 앱 로직이 그대로 이어지게
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    // 🧠 음성으로 채운 칸에서 사용자가 단어를 고치면 학습할 수 있게 스냅샷을 남긴다
    recordVoiceResult(el, cur, next, text);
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
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = SPEECH_CAND_MAX;   // 🎯 후보 5개 — 우리집 단어와 맞는 말을 골라 쓴다
    } catch (e) {}
    var finalAltsByIndex = {};   // resultIndex → [대안1, 대안2, …]
    var interimAlts = [];
    var interimText = '';
    function buildAltsOf(r) {
      var a = [];
      if (!r) return a;
      for (var k = 0; k < r.length && k < SPEECH_CAND_MAX; k++) {
        try { var tr = r[k] && r[k].transcript ? String(r[k].transcript) : ''; if (tr && a.indexOf(tr) < 0) a.push(tr); } catch (e) {}
      }
      return a;
    }
    /** 확정된 조각들의 n번째 대안을 이어 붙여 후보 문자열 목록을 만든다 (1순위가 맨 앞) */
    function buildFinalCandidates() {
      var keys = Object.keys(finalAltsByIndex).sort(function (a, b) { return Number(a) - Number(b); });
      if (!keys.length) return [];
      var maxN = 0;
      keys.forEach(function (k) { if (finalAltsByIndex[k].length > maxN) maxN = finalAltsByIndex[k].length; });
      var out = [];
      for (var j = 0; j < maxN; j++) {
        var parts = [];
        keys.forEach(function (k) { var a = finalAltsByIndex[k]; parts.push(String(a[Math.min(j, a.length - 1)] || a[0] || '').trim()); });
        var s = parts.join(' ').replace(/\s+/g, ' ').trim();
        if (s && out.indexOf(s) < 0) out.push(s);
      }
      return out;
    }
    function armSilence() {
      if (st.silenceTimer) clearTimeout(st.silenceTimer);
      st.silenceTimer = setTimeout(function () {
        if (active !== st) return;
        try { rec.stop(); } catch (e) { try { rec.abort(); } catch (e2) {} }
      }, WEB_SILENCE_MS);
    }
    rec.onresult = function (ev) {
      if (active !== st) return;
      try {
        var inter = '';
        interimAlts = [];
        var start = ev.resultIndex || 0;
        for (var i = start; i < ev.results.length; i++) {
          var r = ev.results[i];
          if (!r) continue;
          var alts = buildAltsOf(r);
          if (r.isFinal) {
            if (alts.length) finalAltsByIndex[i] = alts;
          } else {
            if (alts.length) interimAlts = alts;
            inter += (r[0] ? String(r[0].transcript || '') : '');
          }
        }
        interimText = inter;
        var fcNow = buildFinalCandidates();
        var shown = (fcNow[0] || interimText || '').trim();
        st.shown = shown;
        updateBar(listeningText(el, shown));
        armSilence();
      } catch (e) {}
    };
    rec.onerror = function (ev) {
      if (active !== st) return;
      st.error = (ev && ev.error) ? String(ev.error) : 'error';
    };
    rec.onend = function () {
      if (active !== st) return;
      var err = st.error || '';
      var fc = buildFinalCandidates();
      var cands = fc.length ? fc : interimAlts.slice();
      if (!cands.length && interimText) cands = [interimText.trim()];
      var hadSpeech = cands.some(function (x) { return x && String(x).trim(); });
      cleanup();
      if (err && err !== 'aborted' && !hadSpeech) { showWebError(err); return; }
      if (hadSpeech) { applyResult(el, pickBestSpeechCandidate(cands, el)); return; }
      if (err === 'aborted') return;
      toast('🎙️ 말소리가 들리지 않았어요. 다시 눌러 말씀해 주세요.');
    };
    showBar('web', el);
    try { rec.start(); armSilence(); } catch (e) {
      cleanup();
      toast('🎙️ 음성 인식을 시작하지 못했어요. 다시 시도해 주세요.');
    }
  }

  /* ---------------- Android 네이티브 (SpeechRecognizer · 실시간 자막 이벤트) ---------------- */
  function startNative(el, btn, native) {
    var st = beginActive(el, btn, 'native');
    st.native = native;
    showBar('native', el);
    // 📡 실시간 자막(partial results) — 플러그인이 notifyListeners('partial', {text}) 로 보낸다
    try {
      if (typeof native.addListener === 'function') {
        var h = native.addListener('partial', function (ev) {
          if (active !== st) return;
          var t = ev && (ev.text != null ? ev.text : ev.transcript);
          t = t == null ? '' : String(t);
          if (t) { st.shown = t; updateBar(listeningText(el, t)); }
        });
        if (h && typeof h.then === 'function') h.then(function (hh) { st.listeners.push(hh); }).catch(function () {});
        else if (h) st.listeners.push(h);
      }
    } catch (eL) {}
    var promise;
    try { promise = native.start({ lang: 'ko-KR', prompt: promptForField(el), silenceMs: NATIVE_SILENCE_MS }); }
    catch (e) { promise = Promise.reject(e); }
    Promise.resolve(promise).then(function (res) {
      if (active !== st) return;    // 그 사이 취소·다시 말하기로 새 세션이 시작됨
      var cancelled = st.cancelled || !!(res && res.cancelled);
      // 🎯 후보 5개 — candidates / matches / results 중 있는 배열을 모두 모아 우리집 단어와 맞는 후보를 고른다
      var cands = [];
      if (res) {
        if (typeof res.text === 'string' && res.text.trim()) cands.push(res.text);
        ['candidates', 'matches', 'results'].forEach(function (key) {
          var arr = res[key];
          if (Array.isArray(arr)) arr.forEach(function (x) { if (typeof x === 'string' && x.trim() && cands.indexOf(x) < 0) cands.push(x); });
        });
      }
      var text = cands.length ? pickBestSpeechCandidate(cands, el) : '';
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
  /** ⌨️ 말할 때는 화면 소프트 키보드를 내려 #voiceInputBar(예시 문구·파형·인식 텍스트)가 가리지 않게 한다.
   *  · 입력칸을 focus() 하지 않고, 지금 포커스된 요소(입력칸·버튼)를 blur() 한다. */
  function blurActiveForVoice() {
    try {
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    } catch (e) {}
  }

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
    // 🎤 대상 칸을 먼저 정한 뒤 키보드를 내린다 — 어떤 탭·어떤 모달에서 눌러도 음성 바가 가리지 않는다
    blurActiveForVoice();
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
      // ⌨️ 음성 입력을 시작할 때는 입력칸을 focus() 하지 않는다 — 안드로이드 소프트 키보드가 올라와
      //    #voiceInputBar(예시 문구·파형·인식 텍스트)를 가리는 문제 방지. 이미 열린 키보드는 내린다.
      blurActiveForVoice();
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
    // 🧠 음성 입력칸을 고치고 포커스를 옮기거나 저장(change)하면 바뀐 부분을 말·글자 바꿈 규칙으로 학습
    try { document.addEventListener('focusout', function (ev) {
      var el = ev && ev.target;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) checkVoiceLearning(el);
    }, true); } catch (e) {}
    try { document.addEventListener('change', function (ev) {
      var el = ev && ev.target;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) checkVoiceLearning(el);
    }, true); } catch (e) {}
    try { document.addEventListener('pointerdown', function (ev) {
      // 입력칸을 누르면(포커스 전) 바로 기억 (Safari 등 포커스가 늦게 잡히는 경우 대비)
      var t = ev && ev.target && ev.target.closest ? ev.target.closest('input, textarea') : null;
      if (t) rememberFocus(t);
    }, true); } catch (e) {}
    try { setInterval(queueScan, 2000); } catch (e) {}
  }

  window.WooriVoiceInput = {
    version: '2.2.0',
    scan: scan,
    attachTo: attachTo,
    isEligible: isEligible,
    startFor: function (el, opts) {
      var btn = micFor(el);
      if (btn) onMicClick(el, btn, !!(opts && opts.force));
    },
    startOn: startOn,
    stop: function () {
      if (!active) return;
      if (active.mode === 'web' && active.rec) { try { active.rec.stop(); } catch (e) { cancelActive(); } }
      else if (active.mode === 'native' && active.native && typeof active.native.stop === 'function') { try { active.native.stop({}); } catch (e2) { cancelActive(); } }
      else cancelActive();
    },
    restart: restartActive,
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
    postProcessSpeech: postProcessSpeech,
    pickBestSpeechCandidate: pickBestSpeechCandidate,
    collectHouseVocab: collectHouseVocab,
    convertKoreanQuantities: convertKoreanQuantities,
    computeVoiceEditDiff: computeVoiceEditDiff,
    checkVoiceLearning: checkVoiceLearning,
    hintForField: hintForField,
    fieldFormatKind: fieldFormatKind,
    formatForField: formatForField,
    _applyResult: applyResult
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
