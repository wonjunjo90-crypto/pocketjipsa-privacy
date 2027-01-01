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
      /* #41863 — 360px에서 4버튼이 한 줄에 수납되도록 gap·padding 축소 + flex-basis 0 (scrollWidth <= 360) */
      '#voiceInputBar .vi-btn-row{display:flex;gap:6px;align-items:stretch;min-width:0;width:100%;}',
      '#voiceInputBar .vi-bar-btn{appearance:none;-webkit-appearance:none;border:0;border-radius:14px;min-height:46px;padding:0 6px;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer;background:rgb(255 255 255 / .14);color:#fff;white-space:nowrap;flex:1 1 0;min-width:0;display:inline-flex;align-items:center;justify-content:center;gap:4px;}',
      '#voiceInputBar .vi-bar-btn.vi-bar-stop{background:#fff;color:#111214;flex:1.15 1 0;}',
      '#voiceInputBar .vi-bar-btn:active{transform:scale(.97);}',
      '#voiceInputBar .vi-bar-btn.vi-bar-hidden{display:none;}',
      /* 🎤 다중 칸 모달 상단 통합 마이크 · 인라인 선택 바 (2026-12-27) */
      '.vi-modal-multi .vi-btn:not(.vi-modal-mic-btn){display:none !important;}',
      '.vi-modal-mic-bar{display:flex;flex-direction:column;gap:5px;margin:0 0 12px;}',
      '.vi-modal-mic-btn{appearance:none;-webkit-appearance:none;width:100%;min-width:0;height:46px;border-radius:14px;border:1px solid #B9D5C7;background:linear-gradient(180deg,#F4FBF7 0%,#E3F3EB 100%);color:#14513A;font-family:inherit;font-size:14.5px;font-weight:900;letter-spacing:-.01em;display:inline-flex;align-items:center;justify-content:center;gap:7px;cursor:pointer;padding:0 12px;box-shadow:0 3px 0 #B9D5C7,0 4px 10px rgb(28 107 73 / .08);transition:transform 120ms ease-out,box-shadow 120ms ease-out,filter 120ms ease-out;-webkit-tap-highlight-color:transparent;}',
      '.vi-modal-mic-btn:active,.vi-modal-mic-btn.is-pressed{transform:translateY(2px) scale(.985);box-shadow:0 1px 0 #B9D5C7;filter:brightness(.97);}',
      '.vi-modal-mic-btn.vi-listening{background:linear-gradient(180deg,#FFF1F1,#FFE1E1);border-color:#E8A4A4;color:#B42325;box-shadow:0 3px 0 #E8A4A4;animation:viPulse 1.05s ease-in-out infinite;}',
      '.vi-modal-mic-ico{font-size:17px;line-height:1;}',
      '.vi-modal-mic-hint{font-size:11px;font-weight:700;color:var(--quiet,#6B7280);line-height:1.4;padding:0 3px;word-break:keep-all;}',
      '.vi-modal-ask{margin:0 0 12px;padding:10px 12px;border-radius:14px;background:linear-gradient(180deg,#FFFDF4,#FFF6DC);border:1px solid #E8D48A;box-shadow:0 2px 0 #E8D48A,0 4px 10px rgb(120 90 0 / .06);}',
      '.vi-modal-ask-q{font-size:12.5px;font-weight:800;color:#5A4500;line-height:1.45;margin-bottom:8px;word-break:keep-all;}',
      '.vi-modal-ask-btns{display:grid;grid-template-columns:repeat(auto-fit,minmax(92px,1fr));gap:6px;}',
      '.vi-modal-ask-btn{appearance:none;-webkit-appearance:none;min-height:40px;min-width:0;width:100%;padding:6px 8px;border-radius:11px;border:1px solid #E2CF86;background:linear-gradient(180deg,#FFFFFF,#FFF8E4);color:#3D2F00;font-family:inherit;font-size:12.5px;font-weight:800;line-height:1.25;cursor:pointer;box-shadow:0 2px 0 #E2CF86;transition:transform 110ms ease-out,box-shadow 110ms ease-out,filter 110ms ease-out;word-break:keep-all;-webkit-tap-highlight-color:transparent;}',
      '.vi-modal-ask-btn:active,.vi-modal-ask-btn.is-pressed{transform:translateY(2px) scale(.985);box-shadow:0 0 0 #E2CF86;filter:brightness(.97);}',
      '.vi-modal-filled{box-shadow:0 0 0 2.5px #1C6B49 !important;border-color:#1C6B49 !important;border-radius:12px !important;transition:box-shadow .2s;}',
      /* 🎤 v2.0.11 (#32) — 전 모달 하단 sticky [🎤 말로 고치기] · 정중한 안내 · 후보/이상치/되돌리기 칩 */
      '.vi-fix-bar{position:sticky;bottom:-1px;z-index:7;display:flex;flex-direction:column;gap:6px;margin:2px -4px -6px;padding:8px 8px 7px;border-radius:16px;background:rgba(255,255,255,.97);border:1px solid #CDE5D9;box-shadow:0 -6px 16px rgb(18 56 44 / .10);box-sizing:border-box;}',
      '.vi-fix-note{display:none;font-size:11.5px;font-weight:800;color:#5A4500;background:#FFF8E4;border:1px solid #E8D48A;border-radius:10px;padding:6px 9px;line-height:1.45;word-break:keep-all;}',
      '.vi-fix-note.on{display:block;}',
      '.vi-fix-row{display:flex;align-items:center;gap:6px;min-width:0;}',
      '.vi-fix-mic{appearance:none;-webkit-appearance:none;flex:1 1 auto;min-width:0;height:44px;border-radius:13px;border:0;background:linear-gradient(180deg,#2C8A6C 0%,#1E6B55 100%);color:#fff;font-family:inherit;font-size:14px;font-weight:900;letter-spacing:-.01em;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;padding:0 10px;box-shadow:0 3px 0 #14513A,0 4px 10px rgb(28 107 73 / .12);transition:transform 120ms ease-out,box-shadow 120ms ease-out,filter 120ms ease-out;-webkit-tap-highlight-color:transparent;}',
      '.vi-fix-mic:active,.vi-fix-mic.is-pressed{transform:translateY(2px) scale(.99);box-shadow:0 1px 0 #14513A;filter:brightness(.97);}',
      '.vi-fix-mic.vi-listening{background:linear-gradient(180deg,#FFF1F1,#FFE1E1);color:#B42325;box-shadow:0 3px 0 #E8A4A4;animation:viPulse 1.05s ease-in-out infinite;}',
      '.vi-fix-chips{display:none;flex-wrap:wrap;gap:5px;align-items:center;}',
      '.vi-fix-chips.on{display:flex;}',
      '.vi-fix-chip{appearance:none;-webkit-appearance:none;height:32px;padding:0 11px;border-radius:999px;border:1px solid #BFDDD0;background:#F2FAF6;color:#14513A;font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;}',
      '.vi-fix-chip:active{transform:scale(.97);}',
      '.vi-fix-chip.cand{border-color:#8FD0B5;background:#E1F2EB;color:#14513A;}',
      '.vi-fix-chip.warn{border-color:#F59E0B;background:#FFF8E4;color:#7C4A03;cursor:default;}',
      '.vi-fix-chip.primary{border-color:#1E6B55;background:#1E6B55;color:#fff;}',
      '.vi-voice-fixed{box-shadow:0 0 0 2.5px #F59E0B !important;border-color:#F59E0B !important;border-radius:12px !important;transition:box-shadow .2s;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ---------------- 입력칸 이름 · 대상 칸 · 숫자 추출 ---------------- */
  function fieldNameOf(el) {
    try {
      if (!el) return '입력칸';
      if (el.id && VI_NAMES[el.id]) return VI_NAMES[el.id];
      var lab0 = el.getAttribute('data-vi-label');
      if (lab0 && String(lab0).trim()) return String(lab0).trim();
      var explicit = el.getAttribute('data-vi-name');
      if (explicit) return explicit;
      var al = el.getAttribute('aria-label');
      if (al) return String(al).replace(/\([^)]*\)/g, '').trim() || al;
      var ph = el.getAttribute('placeholder') || '';
      if (ph) {
        var p = String(ph).replace(/\(.*$/, '').replace(/^예\s*:?\s*/, '').split(',')[0].trim();
        // 🏷️ v1.0.215 #43199 — 긴 placeholder(예시 문장·따옴표·콜론 섞인 안내문)를 라벨로 쓰지 않는다 → 짧은 기본 라벨
        if (p && p.length <= 12 && !/[“”"':·]/.test(p) && !/^예/.test(String(ph)) && !/^YYYY/i.test(p) && !/^0+$/.test(p)) return p;
      }
      var fg = el.closest ? el.closest('.field-group') : null;
      if (fg) { var lab = fg.querySelector('.field-label'); if (lab && (lab.textContent || '').trim()) return lab.textContent.trim(); }
      if (el.id && String(el.id).length <= 14) return el.id;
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
      // 🎯 data-vi-force 칸(빠른 기록 팝업 #qrText 등)이나 모달 상단 통합 마이크는 다른 칸의 마지막 포커스와 상관없이 항상 자기 자신이 대상
      if (el && el.hasAttribute && (el.hasAttribute('data-vi-force') || el.hasAttribute('data-vi-modal-mic'))) return el;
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
      if (on && el && el.classList) {
        if (el.getAttribute && el.getAttribute('data-vi-modal-mic') === '1') {
          var barEl = el.closest ? el.closest('.vi-modal-mic-bar') : null;
          if (barEl) barEl.classList.add('vi-target-hl'); else el.classList.add('vi-target-hl');
        } else el.classList.add('vi-target-hl');
      }
    } catch (e) {}
  }

  function listeningText(el, shown) {
    if (el && el.getAttribute && el.getAttribute('data-vi-modal-mic') === '1') {
      var mnm = modalDisplayName(modalOfMic(el));
      if (shown) return '🔴 듣는 중 · 🎤 ' + mnm + ' 한 번에 채우는 중… “' + trimPreview(shown, 18) + '”';
      return '🔴 듣는 중 · 🎤 ' + mnm + ' 한 번에 채우는 중… (하고 싶은 말을 한 번에 말해 주세요)';
    }
    var nm = fieldNameOf(el);
    var isGeneric = (!nm || nm === '입력칸');
    var base = isGeneric ? '받아 적는 중…' : ('🎤 ' + nm + '에 받아 적는 중…');
    if (shown) return '🔴 듣는 중 · ' + base + ' “' + trimPreview(shown, 18) + '”';
    if (isGeneric) return '🔴 듣는 중 · 받아 적는 중…';
    return '🔴 듣는 중 · ' + base + ' (다른 칸을 눌러 바꾸고 말할 수도 있어요)';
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
      if (el.hasAttribute('data-vi-ready') || el.hasAttribute('data-vi-skip') || el.hasAttribute('data-gamja-voice')) return false;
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

  /** 인라인 🎤 버튼의 대상 칸 고정 (#41863/#41939) — data-vi-target(s)가 있으면 그 칸만 대상으로 삼는다.
   *  · 대상이 하나면 무조건 그 칸(최근 포커스가 다른 칸에 있어도 바꾸지 않는다).
   *  · 행·카드 통합 마이크(대상 여러 개)면 그 중 최근에 커서를 둔 칸, 없으면 첫 번째 칸.
   *  lastFocused는 대상이 없는 통합 마이크에만 쓴다. */
  function resolveTargetForBtn(el, btn) {
    try {
      var ids = '';
      if (btn && btn.getAttribute) ids = btn.getAttribute('data-vi-targets') || btn.getAttribute('data-vi-target') || '';
      var list = [];
      String(ids).split(',').forEach(function (id) {
        id = String(id || '').trim();
        if (!id) return;
        var f = document.getElementById(id);
        if (f && isVoiceableField(f) && list.indexOf(f) < 0) list.push(f);
      });
      if (list.length === 1) return list[0];
      if (list.length > 1) {
        var lf = lastFocused;
        if (lf && lf.el && list.indexOf(lf.el) >= 0 && (Date.now() - lf.at) <= FOCUS_FRESH_MS && isVoiceableField(lf.el)) return lf.el;
        if (el && list.indexOf(el) >= 0) return el;
        return list[0];
      }
    } catch (e) {}
    return resolveTarget(el);
  }

  /** 이 입력칸의 🎤 버튼(직접 붙은 래퍼 안 또는 같은 행 끝의 🎤) */
  function micFor(el) {
    try {
      if (!el) return null;
      // 🎤 화면이 이미 자기 마이크 버튼을 가진 경우(#aiNoteInput → #aiNoteMicBtn)는 중복 마이크를 붙이지 않고 그 버튼을 쓴다
      var ownSel = el.getAttribute && el.getAttribute('data-vi-own-mic');
      if (ownSel) { try { var ownBtn = document.querySelector(ownSel); if (ownBtn) return ownBtn; } catch (eOwn) {} }
      var wrap = el.closest ? el.closest('[data-vi-wrap]') : null;
      var b = wrap ? wrap.querySelector('.vi-btn') : null;
      if (b) return b;
      var grp = el.closest ? el.closest('[data-vi-mic-group]') : null;
      if (grp) { var gb = grp.querySelector('.vi-btn[data-vi-group="1"]'); if (gb) return gb; }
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

    // 🗂️ 카드 단위 통합 마이크 (#41871 차량 기본 정보 카드) — [data-vi-mic-group] 카드 안의 여러 입력칸에 🎤를 각각 붙이지 않고
    //    카드에 1개만 붙여 data-vi-targets 로 모든 칸을 묶는다(최근 커서 칸 우선, 없으면 첫 칸).
    var grp = el.closest ? el.closest('[data-vi-mic-group]') : null;
    if (grp) {
      var gBtn = grp.querySelector('.vi-btn[data-vi-group="1"]');
      if (!gBtn) {
        gBtn = makeMicBtn(el, false);
        gBtn.setAttribute('data-vi-group', '1');
        var slot = grp.querySelector('[data-vi-mic-slot]');
        if (slot) slot.appendChild(gBtn); else grp.appendChild(gBtn);
      }
      var gts = (gBtn.getAttribute('data-vi-targets') || gBtn.getAttribute('data-vi-target') || '').split(',');
      if (el.id && gts.indexOf(el.id) < 0) gts.push(el.id);
      gBtn.setAttribute('data-vi-targets', gts.filter(Boolean).join(','));
      el.setAttribute('data-vi-ready', '1');
      return gBtn;
    }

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
    try { syncManagedModals(); } catch (e2) {}
  }

  function queueScan() {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;   // 🔋 백그라운드 폴링 정지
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
          if (m.type === 'attributes' && m.target) {
            if (m.target.tagName === 'INPUT' || m.target.tagName === 'TEXTAREA') syncWrapVisibility(m.target);
            if (m.attributeName === 'class' && m.target.classList && m.target.classList.contains('sheet-backdrop')) { needScan = true; break; }
          }
        }
        if (needScan) queueScan();
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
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
          '<span class="vi-bar-hint" id="viBarSubHint">말이 끝나면 [전송]을 눌러 주세요 — 잠깐 쉬어도 계속 들어요</span>' +
        '</span>' +
        '<span class="vi-wave" id="viWave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>' +
      '</div>' +
      '<div class="vi-btn-row">' +
        '<button type="button" class="vi-bar-btn vi-bar-stop" id="viBarStopBtn" aria-label="전송" title="지금까지 들은 말 전송">📤 전송</button>' +
        '<button type="button" class="vi-bar-btn" id="viBarUndoBtn" aria-label="방금 말 지우기" title="방금 말 지우기">↩️ 지우기</button>' +
        '<button type="button" class="vi-bar-btn" id="viBarRetryBtn" aria-label="다시 말하기" title="다시 말하기">🔄 다시</button>' +
        '<button type="button" class="vi-bar-btn" id="viBarCancelBtn" aria-label="취소" title="취소">✕</button>' +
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
      // 📤 전송 — 지금까지 이어 들은 말을 모두 합쳐서 완료한다 (수동 완료 모드)
      if (active.manual) { manualSend(); return; }
      if (active.mode === 'web' && active.rec) { try { active.rec.stop(); } catch (e) { cancelActive(); } }
      else if (active.mode === 'native' && active.native && typeof active.native.stop === 'function') {
        try { active.native.stop({}); } catch (e) { cancelActive(); }
      } else {
        cancelActive();
      }
    });
    var undoBtn = document.getElementById('viBarUndoBtn');
    if (undoBtn) undoBtn.addEventListener('click', function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
      if (!active) return;
      try { if (active._clearLast) active._clearLast(); } catch (e) {}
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
    // 🎙️ v1.0.215 #43220 — 인라인 모드(실시간 스캔 🎙️ 말로): 별도 하단 바 없이 대상 칸·안내줄로만 상태를 보여 준다
    if (active && active.inline) { updateBar(listeningText(target, '')); return; }
    // 🐱 감자 음성 우선 창(#gamjaVoiceSink)으로 듣는 중이면 기본 음성 바 대신 감자 말풍선이 상태·자막을 보여 준다
    if (target && target.getAttribute && target.getAttribute('data-gamja-voice') === '1') {
      try { if (window.WooriGamjaVoice && typeof window.WooriGamjaVoice.onLive === 'function') window.WooriGamjaVoice.onLive('', 'listening'); } catch (eG0) {}
      return;
    }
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
    if (active && active.inline) {
      try { if (active.onLive) active.onLive(String(txt == null ? '' : txt)); } catch (eIn) {}
      return;
    }
    try { if (active && active.target && active.target.getAttribute && active.target.getAttribute('data-gamja-voice') === '1' && window.WooriGamjaVoice && typeof window.WooriGamjaVoice.onLive === 'function') window.WooriGamjaVoice.onLive(String(txt == null ? '' : txt), 'listening'); } catch (eGl) {}
    var s = String(txt == null ? '' : txt);
    var m = /^(.*?…)\s*(?:“([\s\S]*)”)?\s*$/.exec(s);
    if (m) { updateBarFull(m[1], m[2] || ''); return; }
    updateBarFull(s, '');
  }

  /** 지금 커서가 놓인 칸·열려 있는 탭에 맞는 쉬운 말하기 예시 (음성 창 맨 위에 말하는 동안에도 계속 고정 표시) */
  function hintForField(el) {
    try {
      if (el && el.getAttribute && el.getAttribute('data-vi-modal-mic') === '1') return modalMicHint(modalOfMic(el));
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
      if (el && el.getAttribute && el.getAttribute('data-gamja-voice') === '1') {
        return '예: “이번 달 식비 얼마 썼어?” · “영수증 찍을래” · “방금 적은 스타벅스 지워 줘”';
      }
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
    if (btn.getAttribute && btn.getAttribute('data-vi-modal-mic') === '1') {
      btn.classList.toggle('vi-listening', !!on);
      var tx = btn.querySelector('.vi-modal-mic-txt');
      if (tx) tx.textContent = on ? '⏹ 듣는 중… (눌러서 끝내기)' : '말로 한 번에 채우기';
      btn.setAttribute('aria-label', on ? '🔴 듣는 중... (눌러서 중지)' : '말로 한 번에 채우기');
      btn.title = on ? '🔴 듣는 중... (눌러서 중지)' : '말로 한 번에 채우기';
      btn.setAttribute('data-vi-listening', on ? '1' : '0');
      return;
    }
    btn.classList.toggle('vi-listening', !!on);
    btn.textContent = on ? '⏹' : '🎤';
    btn.setAttribute('aria-label', on ? '🔴 듣는 중... (눌러서 중지)' : '음성 입력');
    btn.title = on ? '🔴 듣는 중... (눌러서 중지)' : '음성으로 말해 입력';
    btn.setAttribute('data-vi-listening', on ? '1' : '0');
  }

  /* ---------------- 상태 ---------------- */
  function beginActive(el, btn, mode, opts) {
    opts = opts || {};
    active = { target: el, btn: btn, mode: mode, rec: null, native: null, cancelled: false, error: '', baseValue: String(el.value || ''), shown: '', listeners: [], silenceTimer: null,
      manual: !opts.inline, inline: !!opts.inline, onLive: opts.onLive || null, carry: [], userStopped: false, restarts: 0, idxOffset: 0 };   // 🎙️ 2026-12-29: 무음에는 끊지 않고 이어 듣다가 [📤 전송]을 누를 때만 완료
    setBtnListening(btn, true);
    highlightTarget(el, true);
    return active;
  }

  function cleanup() {
    var st = active;
    if (st) {
      if (st.silenceTimer) { try { clearTimeout(st.silenceTimer); } catch (e) {} st.silenceTimer = null; }
      if (st.stopWatch) { try { clearTimeout(st.stopWatch); } catch (eW) {} st.stopWatch = null; }
      if (st.restartTimer) { try { clearTimeout(st.restartTimer); } catch (eR) {} st.restartTimer = null; }
      (st.listeners || []).forEach(function (h) { try { if (h && typeof h.remove === 'function') h.remove(); } catch (e) {} });
      try { if (st.btn) setBtnListening(st.btn, false); } catch (e2) {}
    }
    highlightTarget(null, false);
    hideBar();
    active = null;
  }

  /** 📤 전송 — 수동 완료 모드에서 지금까지 들은 조각을 모두 합쳐 완료한다
   *  v1.0.216 #43599/#43631 — 네이티브(안드로이드)에서 두 번째 [전송]이 씹히던 원천 수정:
   *   · 인식기가 재시작 사이에 있으면(pending 없음) 기다리지 않고 그동안 들은 partial 텍스트로 바로 확정
   *   · stop() 을 보낸 뒤 1.3초 안에 응답이 없으면 watchdog 이 partial 로 확정 (버튼이 영영 죽지 않 는다) */
  function manualSend() {
    var st = active; if (!st) return false;
    if (st.cancelled) return false;
    st.userStopped = true;
    if (st.restartTimer) { try { clearTimeout(st.restartTimer); } catch (eRt) {} st.restartTimer = null; }
    if (st.mode === 'web') {
      if (st.rec) { try { st.rec.stop(); } catch (e) { if (st._finalizeWeb) st._finalizeWeb(); } }
      else { cleanup(); }
      return true;
    }
    if (st.mode === 'native') {
      if (!st.nativePending || !st.native || typeof st.native.stop !== 'function') {
        if (typeof st._finalizeNative === 'function') { st._finalizeNative(); return true; }
        cancelActive(); return false;
      }
      try { st.native.stop({}); } catch (e2) {
        if (typeof st._finalizeNative === 'function') { st._finalizeNative(); return true; }
        cancelActive(); return false;
      }
      if (st.stopWatch) { try { clearTimeout(st.stopWatch); } catch (eW) {} }
      st.stopWatch = setTimeout(function () {
        st.stopWatch = null;
        if (active !== st || !st.userStopped) return;
        try { if (st.native && typeof st.native.cancel === 'function') st.native.cancel({}); } catch (e3) {}
        if (typeof st._finalizeNative === 'function') st._finalizeNative();
      }, 1300);
      return true;
    }
    cancelActive();
    return false;
  }
  /** ↩️ 방금 말 지우기 — 마지막으로 들은 조각을 지운다 */
  function clearLastChunk() {
    var st = active; if (!st) return false;
    try { if (st._clearLast) { st._clearLast(); return true; } } catch (e) {}
    return false;
  }
  /** ⏸️ 일시정지 — 결과 전달 없이 인식만 멈추고 지금까지 들은 부분 텍스트를 돌려준다 (감자 말풍선 상태바 토글) */
  function pauseActive() {
    var st = active;
    if (!st) return { ok: false, text: '' };
    var part = String(st.shown || '').trim();
    try { if (typeof st._collectNow === 'function') { var c = st._collectNow(); if (c && c.length && c[0]) part = String(c[0]).trim() || part; } } catch (eC) {}
    st.cancelled = true;
    st.userStopped = false;
    if (st.mode === 'web' && st.rec) { try { st.rec.abort(); } catch (e) {} }
    else if (st.mode === 'native' && st.native && typeof st.native.cancel === 'function') { try { st.native.cancel({}); } catch (e2) {} }
    cleanup();
    return { ok: true, text: part };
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

  /* ============================================================
   * 🗣️ 문맥 기반 동음이의어 자동 판별 (2026-12-27)
   * ------------------------------------------------------------
   * 발음이 같거나 비슷한 말을 앞뒤 문맥으로 바로잡는다.
   *   · 모래 ↔ 모레 (고양이·화장실·사료·만원 → 모래 / 까지·유통기한·예약 → 모레)
   *   · 내일 ↔ 네일 (아트·젤·손톱·샵 → 네일 / 까지·만기·일정 → 내일)
   *   · 식구/시쿠 → 식후 (30분·복용·약·알·아침·점심·저녁 문맥)
   *   · 결재 → 결제 · 주요 → 주유 · 배탈 → 배달 · 사울/나을 → 사흘/나흘
   *   · 한 날/두 할/세 할 → 한 알/두 알/세 알 (약 문맥) · 일 시불→일시불 · 할 부→할부 · 이 체→이체
   *   · 붙어야 하는 낱말 정규화 (대 파→대파 · 두 부→두부 · 엔진 오일→엔진오일 …)
   *   · 감자(반려동물 ↔ 식재료)를 가리는 문맥은 gamjaContext()로 알려 준다.
   * ============================================================ */
  var HP_DATE_CTX = /(까지|유통\s*기한|소비\s*기한|만기|예약|병원|일정|오전|오후|아침|점심|저녁|내일|모레|약속|출발|도착|전까지|안에|날짜|일자)/;
  var HP_CARE_CTX = /(고양이|냥이|집사|화장실|화장터|벤토|참숯|두부\s*모래|사료|포대|kg|키로|봉지|봉|사다|구매|샀|만원|원|결제|카드)/;
  var HP_NAIL_CTX = /(아트|샵|젤|손톱|미용|네일)/;
  var HP_USAGE_CTX = /(30\s*분|즉시|복용|약|알|정|캡슐|아침|점심|저녁|식전|공복|취침)/;
  var HP_PAY_CTX = /(카드|페이|현금|이체|할부|승인|결제|금액|만원|원)/;
  var HP_FUEL_CTX = /(리터|L|휘발유|경유|주유소|만땅|기름|차|차량|만원|원)/;
  var HP_DELIV_CTX = /(음식|치킨|피자|앱|요기요|배민|쿠팡이츠|배달|배달비|배달료|만원|원)/;
  var HP_MED_CTX = /(약|영양제|알약|캡슐|복용|식후|식전|공복|비타민|유산균|엽산|오메가)/;
  function hpCtx(t, idx, len) { return t.slice(Math.max(0, idx - 14), idx) + ' ' + t.slice(idx + len, idx + len + 14); }
  function resolveContextualHomophones(raw) {
    var t = String(raw == null ? '' : raw);
    if (!t) return '';
    try {
      // 1) 모래 ↔ 모레
      t = t.replace(/모래/g, function (m, idx) { var c = hpCtx(t, idx, m.length); if (HP_DATE_CTX.test(c) && !/(고양이|냥이|화장실|사료|벤토)/.test(c)) return '모레'; return m; });
      t = t.replace(/모레/g, function (m, idx) { var c = hpCtx(t, idx, m.length); if (HP_CARE_CTX.test(c) && !/(까지|기한|만기|예약|일정)/.test(c)) return '모래'; return m; });
      // 2) 내일 ↔ 네일
      t = t.replace(/네일/g, function (m, idx) { var c = hpCtx(t, idx, m.length); if (HP_DATE_CTX.test(c) && !HP_NAIL_CTX.test(c)) return '내일'; return m; });
      t = t.replace(/내일/g, function (m, idx) { var c = hpCtx(t, idx, m.length); if (HP_NAIL_CTX.test(c) && !/(까지|기한|만기|예약|일정)/.test(c)) return '네일'; return m; });
      // 3) 식구/시쿠 → 식후 (약 문맥)
      t = t.replace(/(?:식구|시쿠)/g, function (m, idx) { var c = hpCtx(t, idx, m.length); if (HP_USAGE_CTX.test(c) || HP_MED_CTX.test(c)) return '식후'; return m; });
      // 4) 결재 → 결제 (결제 문맥)
      t = t.replace(/결재/g, function (m, idx) { var c = hpCtx(t, idx, m.length); return HP_PAY_CTX.test(c + ' ' + t) && /(카드|페이|현금|이체|할부|승인|만원|원|금액)/.test(t) ? '결제' : m; });
      // 5) 주요 → 주유 (주유 문맥)
      t = t.replace(/주요/g, function (m, idx) { var c = hpCtx(t, idx, m.length); if (HP_FUEL_CTX.test(c) && /(리터|L|휘발유|경유|주유소|만땅|기름|차|차량)/.test(t)) return '주유'; return m; });
      // 6) 배탈 → 배달 (음식·배달 문맥)
      t = t.replace(/배탈/g, function (m, idx) { var c = hpCtx(t, idx, m.length); if (HP_DELIV_CTX.test(c) && /(음식|치킨|피자|앱|요기요|배민|쿠팡이츠|배달|비|료)/.test(t)) return '배달'; return m; });
      // 7) 사울 → 사흘 · 나을 → 나흘
      t = t.replace(/사울/g, function (m, idx) { var c = hpCtx(t, idx, m.length); return /(뒤|후|까지|만|유통기한|정도|쯤|안에|날)/.test(c) ? '사흘' : m; });
      t = t.replace(/나을/g, function (m, idx) { var c = hpCtx(t, idx, m.length); return /(뒤|후|까지|만|유통기한|정도|쯤|안에|날)/.test(c) ? '나흘' : m; });
      // 8) 한 날/두 할/세 할 → 한 알/두 알/세 알 (약 문맥)
      if (HP_MED_CTX.test(t) || HP_USAGE_CTX.test(t)) {
        t = t.replace(/(한|두|세|네|다섯)\s*(날|할)(?=$|\s|[^가-힣])/g, '$1 알');
      }
      // 9) 떨어진 낱말 붙이기
      t = t.replace(/일\s*시\s*불/g, '일시불').replace(/(?<![가-힣])할\s+부(?![가-힣])/g, '할부').replace(/(?<![가-힣])이\s+체(?![가-힣])/g, '이체');
      // 10) 자주 붙는 띄어쓰기 오인식 정규화
      t = t.replace(/(?<![가-힣])대\s+파(?![가-힣])/g, '대파').replace(/(?<![가-힣])양\s+파(?![가-힣])/g, '양파')
        .replace(/(?<![가-힣])두\s+부(?=$|\s|[^가-힣])/g, function (m, idx) { var c = hpCtx(t, idx, m.length); return /(냉장|냉동|상온|박스|모|개|유통|찌개|조림|요리)/.test(c) || !/부분|부|번/.test(t.slice(idx + m.length, idx + m.length + 2)) ? '두부' : m; })
        .replace(/(?<![가-힣])계\s+란(?![가-힣])/g, '계란').replace(/(?<![가-힣])감기\s+약(?![가-힣])/g, '감기약')
        .replace(/(?<![가-힣])엔진\s+오일(?![가-힣])/g, '엔진오일').replace(/(?<![가-힣])와\s+이퍼(?![가-힣])/g, '와이퍼')
        .replace(/(?<![가-힣])관\s+리비(?![가-힣])/g, '관리비').replace(/(?<![가-힣])보\s+증금(?![가-힣])/g, '보증금');
      t = t.replace(/\s+/g, ' ').trim();
    } catch (e) {}
    return t;
  }
  /** 🐾 앱에 현재 등록된 반려동물 이름 목록 (pet_profile) */
  function petNamesRegistered() {
    var out = [];
    try {
      var o = JSON.parse(localStorage.getItem('pet_profile') || 'null');
      if (o && o.name && String(o.name).trim() && String(o.name).trim() !== '우리 아이') out.push(String(o.name).trim());
      var extra = JSON.parse(localStorage.getItem('pet_names_extra') || 'null');
      if (Array.isArray(extra)) extra.forEach(function (n) { if (n && out.indexOf(String(n)) < 0) out.push(String(n)); });
    } catch (e) {}
    return out;
  }
  /** 🧠 「반려동물 ↔ 식재료」 선택 학습 규칙 (ai_rule_ · field: context_route) */
  function learnedContextRoute(text) {
    try {
      var t = String(text || '');
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('ai_rule_') !== 0) continue;
        var o = null; try { o = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { o = null; }
        if (!o || o.field !== 'context_route' || !o.keyword || !o.result) continue;
        if (t.indexOf(String(o.keyword)) >= 0) return String(o.result);
      }
    } catch (e2) {}
    return '';
  }
  var HP_PET_CTX = /(접종|백신|심장사상충|구충제|사료|모래|간식|병원|미용|목욕|발톱|케어|배변|산책|동물병원|펫|예방)/;
  var HP_FOOD_CTX = /(냉장|냉동|상온|유통\s*기한|소비\s*기한|박스|봉지|봉|팩|요리|볶음|국|장보기|채소|찌개|조림|반찬|식재료|\d+\s*모|\d+\s*kg|한\s*모)/;
  /** 🐱🐾 반려동물 이름과 식재료 이름이 겹칠 때 문맥으로 가린다
   *    · pet / fridge / ambiguous(1탭 선택 필요)
   *    · 등록된 반려동물 이름(pet_profile.name) 실시간 사용 + 사용자가 고른 규칙(context_route) 우선 */
  function gamjaContext(text) {
    var t = String(text || '');
    if (!t) return '';
    var names = petNamesRegistered();
    // 🐾 반려동물 탭에 등록된 펫 이름이 없으면(0마리) 묻지 않고 바로 식재료로 처리한다
    if (!names.length) return '';
    var hasPetName = false;
    for (var i = 0; i < names.length; i++) { if (names[i] && t.indexOf(names[i]) >= 0) { hasPetName = true; break; } }
    if (!hasPetName) return '';
    var learned = learnedContextRoute(t);
    if (learned === 'pet' || learned === 'fridge') return learned;
    var pet = HP_PET_CTX.test(t), food = HP_FOOD_CTX.test(t);
    if (pet && !food) return 'pet';
    if (food && !pet) return 'fridge';
    if (pet && food) return 'ambiguous';
    // 뚜렷한 문맥도 없고 배우지도 않았으면 1탭 선택으로 물어본다
    return 'ambiguous';
  }
  /** 🐾🆚🥬 1탭 선택에서 고른 결과를 내 기기 학습 규칙(context_route)으로 저장 — 공동 사전에는 올리지 않는다 */
  function saveContextRoute(name, route) {
    var nm = String(name || '').trim(); var r = (route === 'pet') ? 'pet' : 'fridge';
    if (!nm) return false;
    try {
      if (window.WooriAILearningRules && typeof window.WooriAILearningRules.applyCommands === 'function') {
        var res = window.WooriAILearningRules.applyCommands([{ action: 'upsert', field: 'context_route', keyword: nm, result: r }]);
        return !!(res && res.length);
      }
    } catch (e) {}
    return false;
  }
  /** 후보 점수 보정 — 문맥과 어긋나는 동음이의어에 감점 */
  function homophoneContextScore(raw) {
    var t = String(raw || ''); var s = 0;
    if (/모레/.test(t) && HP_CARE_CTX.test(t) && !/(까지|기한|만기|예약|일정)/.test(t)) s -= 18;
    if (/모래/.test(t) && HP_DATE_CTX.test(t) && !/(고양이|냥이|화장실|사료|벤토)/.test(t)) s -= 18;
    if (/내일/.test(t) && HP_NAIL_CTX.test(t)) s -= 18;
    if (/네일/.test(t) && HP_DATE_CTX.test(t) && !HP_NAIL_CTX.test(t)) s -= 18;
    if (/식구|시쿠/.test(t) && (HP_USAGE_CTX.test(t) || HP_MED_CTX.test(t))) s -= 12;
    if (/결재/.test(t) && HP_PAY_CTX.test(t)) s -= 12;
    if (/주요/.test(t) && HP_FUEL_CTX.test(t) && /(리터|L|휘발유|경유|주유소|만땅|기름|차|차량)/.test(t)) s -= 12;
    if (/배탈/.test(t) && HP_DELIV_CTX.test(t)) s -= 12;
    return s;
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
    [/이마트\s*24/g, '이마트24'],
    // 🎙️ v1.0.212 — STT 발음 뭉개짐 기본 사전 (개인 발음 사전·화면 후보 퍼지 매칭이 우선 보완)
    [/불\s*(?:딱|닥)\s*(?:떡\s*(?:보끼|볶기|복이|복기|볶이)?)/g, '불닭떡볶이'],
    [/불닭\s*(?:떡보끼|떡볶기|떡복이|떡복기)/g, '불닭떡볶이'],
    [/떡\s*(?:보끼|볶기|복이|복기|볶이)/g, '떡볶이'],
    [/짜장\s*치즈\s*(?:보끼|볶기|복이|복기|보기)/g, '짜장치즈볶이'],
    [/짜장치즈보끼|짬뽕치즈볶이/g, '짜장치즈볶이'],
    [/비\s*빔\s*면|비빔면/g, '비빔면'],
    [/진\s*비빔면|진비빔/g, '진비빔면'],
    [/감자탕\s*큰\s*사발(?:면)?|감자탕큰사발/g, '감자탕 큰사발면'],
    [/여수\s*패이|여수\s*페이|여수폐이|여수페이/g, '여수페이'],
    [/삼선\s*페이|삼성\s*패이|삼성페이|삼성폐이/g, '삼성페이'],
    [/네이버\s*패이|네이버폐이/g, '네이버페이'],
    [/카카오\s*패이|카카오폐이/g, '카카오페이'],
    [/토스\s*패이|토스폐이/g, '토스페이'],
    [/섬섬\s*여수\s*페이|섬섬여수패이/g, '섬섬여수페이'],
    [/홈\s*플러스|홈플러스/g, '홈플러스'],
    [/우유\s*투\s*개|우유투개/g, '우유 2개'],
    [/(^|[^가-힣])(두|세|네|한)(개|팩|병|봉지|봉|캔|모)(?=$|[^가-힣])/g, function (m, pre, w, u) { var n = { '한': 1, '두': 2, '세': 3, '네': 4 }[w]; return pre + (n || '') + u; }]
  ];
  /** 화면 후보(실시간 스캔·바코드·최근 영수증·단골 사전)와 자모 퍼지 매칭 — 뭉개진 발음만 실제 이름으로 보정 */
  function fuzzyScreenFix(text, candidates, opts) {
    opts = opts || {};
    var t = String(text == null ? '' : text);
    var PS = window.WooriProductSense;
    if (!t || !PS || typeof PS.fuzzyMatch !== 'function') return { text: t, fixes: [] };
    var list = (candidates || []).map(function (c) { return String(c == null ? '' : c).trim(); }).filter(function (c) { return c.length >= 2; });
    if (!list.length) return { text: t, fixes: [] };
    var fixes = [];
    var toks = t.split(' ');
    for (var i = 0; i < toks.length; i++) {
      var raw = toks[i], clean = raw.replace(/[^가-힣]/g, ''), part = raw.replace(clean, '');
      if (clean.length < 2 || /[0-9A-Za-z]/.test(raw)) continue;
      var exact = list.some(function (c) { return c.replace(/\s+/g, '') === clean; });
      if (exact) continue;
      var fm = PS.fuzzyMatch(clean, list, { threshold: opts.threshold || 0.72 });
      if (fm && fm.match && fm.match.replace(/\s+/g, '') !== clean) {
        // 2음절 단어는 초성까지 바뀌는 보정을 피한다 (우유↔주유 방지)
        if (clean.length <= 2 && fm.score < 0.85) continue;
        toks[i] = raw.replace(clean, fm.match);
        fixes.push({ from: clean, to: fm.match, score: fm.score });
      }
    }
    if (fixes.length && opts.learn !== false) {
      try { PS.learnPronunciation(fixes[0].from, fixes[0].to, { src: 'fuzzy-screen' }); } catch (eL) {}
    }
    return { text: toks.join(' '), fixes: fixes };
  }
  var STT_FUZZY_VOCAB = ['불닭떡볶이', '짜장치즈볶이', '감자탕 큰사발면', '진비빔면', '짜파게티', '안성탕면', '신라면', '진라면', '삼양라면', '오징어짬뽕', '컵라면', '비빔면', '제로콜라', '코카콜라', '칠성사이다', '우유', '두유', '요거트', '계란', '두부', '김치', '참치캔', '화장지', '샴푸', '치약', '주방세제', '섬유유연제', '물티슈', '생수', '삼다수', '아메리카노', '스타벅스', '이마트', '여수마트', '여수페이', '삼성페이', '네이버페이', '카카오페이', '토스페이', '쿠팡'];
  /** 사전에 없는 뭉개진 발음(3음절 이상)을 도메인 어휘로 자모 퍼지 보정 */
  function fuzzyVocabFix(text) {
    var PS = window.WooriProductSense; if (!PS || typeof PS.jamoSim !== 'function') return text;
    var toks = String(text == null ? '' : text).split(' ');
    for (var i = 0; i < toks.length; i++) {
      var raw = toks[i], clean = raw.replace(/[^가-힣]/g, '');
      if (clean.length < 3 || /[0-9A-Za-z]/.test(raw)) continue;
      if (STT_FUZZY_VOCAB.indexOf(clean) >= 0) continue;
      var best = null, second = 0;
      for (var v = 0; v < STT_FUZZY_VOCAB.length; v++) {
        var w = STT_FUZZY_VOCAB[v]; if (Math.abs(w.length - clean.length) > 2) continue;
        var wNorm0 = w.replace(/\s+/g, '');
        // 🛠️ v2.0.11 (#32) — 말한 이름이 어휘 안에 그대로 들어 있으면(예: "치즈볶이" ⊂ "짜장치즈볶이") 더 긴 이름으로 늘리지 않는다
        if (wNorm0 !== clean && wNorm0.indexOf(clean) >= 0) continue;
        var sc = PS.jamoSim(clean, wNorm0);
        if (!best || sc > best.score) { second = best ? best.score : 0; best = { w: w, score: sc }; }
        else if (sc > second) second = sc;
      }
      if (best && best.score >= 0.8 && (best.score - second) >= 0.05) toks[i] = raw.replace(clean, best.w);
    }
    return toks.join(' ');
  }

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
      score += homophoneContextScore(raw);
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
  /** 🗣️ 2026-12-29 음성 받아쓰기 노이즈 제거 — 앞머리 추임새(“어… 저기…”, “음 그 뭐지”, “으아아아 어 저기 뭐냐”) 정리 */
  function stripVoiceFillers(t) {
    var x = String(t || '').trim();
    if (!x) return '';
    var TOKEN = /^(?:[어아으음]+|에[휴이]+|어머|뭐지|뭐냐|있잖아|그니까|저기요?)$/;
    var toks = x.split(/ +/);
    var i = 0, removed = false;
    while (i < toks.length) {
      var tk = toks[i].replace(/^[.…,~-]+|[.…,~-]+$/g, '');
      if (!tk) { i++; continue; }
      if (TOKEN.test(tk)) { i++; removed = true; continue; }
      if (i + 1 < toks.length && /^(?:그|어|음|아)$/.test(tk) && TOKEN.test(toks[i + 1].replace(/[.…,~-]/g, ''))) { i += 2; removed = true; continue; }
      break;
    }
    if (removed && i > 0) x = toks.slice(i).join(' ').trim();
    // 문장 중간의 “어... 저기...” 같은 머뭇거림 제거
    x = x.replace(/(?:^| )([어아으음]{2,}|저기|뭐지|뭐냐|있잖아)[.…,~]* (?=(?:저기|그|뭐지|뭐냐|있잖아|어|음|아)[.…,~ ])/g, ' ');
    x = x.replace(/(?:^| )(?:그|어|음|아|저기)[.…,~]+(?= )/g, ' ');
    // 🗣️ v1.0.212 — 문장 가운데 끼어든 한 글자 머뭇거림(“불닭 음 두 개”) 제거
    x = x.replace(/ (?=음 |어 |아 |으 )(음|어|아|으)(?= )/g, ' ');
    return x.replace(/\s+/g, ' ').trim();
  }
  function postProcessSpeech(raw) {
    var t = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    try { t = stripVoiceFillers(t); if (!t) return ''; } catch (eFill) {}
    // 🗣️ 전국 사투리·생활 구어체·동의어 정규화 (0원 OCR·말 통제와 같은 사전)
    try {
      if (window.WooriAppCommands && typeof window.WooriAppCommands.normalizeDialect === 'function') t = window.WooriAppCommands.normalizeDialect(t);
      else if (window.WooriFreeOCR && typeof window.WooriFreeOCR.normalizeDialect === 'function') t = window.WooriFreeOCR.normalizeDialect(t);
    } catch (eDial) {}
    if (!t) return '';
    // 🗣️ 문맥 기반 동음이의어 자동 판별 (모래↔모레 · 식구→식후 · 결재→결제 · 주요→주유 …)
    try { t = resolveContextualHomophones(t); } catch (eHp) {}
    try {
      // 🧠 우리집 말·글자 바꿈 학습 규칙 → 🎤 생활 단어 표기 보정 → 수량·단위 변환 (한 모 → 1모)
      t = applyVoiceReplaceRules(t);
      try { t = (window.WooriProductSense && WooriProductSense.applyPronDict) ? WooriProductSense.applyPronDict(t) : t; } catch (ePdr) {}
      t = applyVoiceWordFixes(t);
      try { t = fuzzyVocabFix(t); } catch (eFv) {}
      // 🎙️ v1.0.215 — STT 채널 물리학: 영타 변환 없음 · 순수 발음 혼동(예사/된/거센소리 · ㅐ↔ㅔ · ㅢ↔ㅣ · 연음 · ㅎ 약화) + 띄어쓰기 뭉개짐 복원
      try {
        var IPv = window.WooriInputPhysics;
        if (IPv && typeof IPv.normalize === 'function') {
          var ipv = IPv.normalize(t, { channel: 'stt' });
          if (ipv && typeof ipv.text === 'string' && ipv.text) t = ipv.text;
        }
      } catch (eIPv) {}
      t = convertKoreanQuantities(t);
      for (var i = 0; i < MERCHANT_FIXES.length; i++) { try { t = t.replace(MERCHANT_FIXES[i][0], MERCHANT_FIXES[i][1]); } catch (e0) {} }
      // 🕐 한글 시각 → 숫자 (“여덟시 반” → “8시 30분”)
      try {
        var KO_H = { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열한': 11, '열두': 12, '열': 10 };
        t = t.replace(/(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열한|열두|열)\s*시(?:\s*(반))?/g, function (m, h, half) { return (KO_H[h] || '') + '시' + (half ? ' 30분' : ''); });
      } catch (eHr) {}
      // 한글 숫자 + 원 → 깔끔한 금액 (이미 숫자로 적힌 “4,500원”은 그대로)
      t = t.replace(/([0-9영공일이삼사오육칠팔구십백천만억조][0-9영공일이삼사오육칠팔구십백천만억조,\s]{0,18}?)\s*원/g, function (m, body) {
        var b = String(body).trim();
        if (/^[0-9,]+$/.test(b)) return m;
        // 🚫 "여수페이로 5000원"·"삼성페이 8천원"처럼 앞 단어 끝 글자('이')가 끌려 들어온 경우: 한글로 시작하고 뒤에 숫자가 섞인 몸통은 건드리지 않는다
        if (/^[가-힣]/.test(b) && /[0-9]/.test(b)) return m;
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
    // 🎤 v2.0.8 — data-vi-overwrite="1" 칸(예: AI 확인 카드 품목명)은 말하면 기존 틀린 글자를 자동으로 덮어쓴다 (이어쓰기 X)
    var overwrite = false;
    try { overwrite = !!(el.hasAttribute && el.hasAttribute('data-vi-overwrite')); } catch (eOv0) {}
    var next = overwrite ? text : (cur.trim() ? (cur.replace(/\s+$/, '') + ' ' + text) : text);
    var max = el.maxLength;
    if (typeof max === 'number' && max > 0 && next.length > max) next = next.slice(0, max);
    clearVoiceSnap(el);
    try { el.value = next; } catch (e) {}
    // 입력 이벤트 → 빠른 기록 미리보기 · AI 분석 버튼 활성화 · onchange 저장 등 앱 로직이 그대로 이어지게
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    // 🧠 음성으로 채운 칸에서 사용자가 단어를 고치면 학습할 수 있게 스냅샷을 남긴다
    recordVoiceResult(el, overwrite ? '' : cur, next, text);
    toast('🎤 “' + trimPreview(text) + '” ' + (overwrite && cur.trim() ? '로 바꿔 썼어요' : '입력했어요'));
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

  function startWeb(el, btn, opts) {
    var SR = getWebSR();
    if (!SR) {
      toast('🎙️ 이 브라우저에서는 음성 인식을 지원하지 않아요. 키보드의 🎙️ 마이크 버튼을 눌러 말씀해 주세요.');
      return;
    }
    var st = beginActive(el, btn, 'web', opts);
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
      if (st.manual) {
        // 🎙️ 무음(VAD) 대기 — 말 중간에 잠깐 쉬어도 끊지 않고 조용히 기다린다. 완료는 [📤 전송] 버튼으로만!
        return;
      }
      st.silenceTimer = setTimeout(function () {
        if (active !== st) return;
        try { rec.stop(); } catch (e) { try { rec.abort(); } catch (e2) {} }
      }, WEB_SILENCE_MS);
    }
    function collectWebText() {
      var fc = buildFinalCandidates();
      var cands = fc.length ? fc : interimAlts.slice();
      if (!cands.length && interimText) cands = [interimText.trim()];
      return cands.filter(function (x) { return x && String(x).trim(); });
    }
    function finishManualWeb() {
      if (active !== st) return;
      var cands = collectWebText();
      var hadSpeech = cands.length > 0;
      var err = st.error || '';
      try { rec.abort(); } catch (e) {}
      cleanup();
      if (err && err !== 'aborted' && err !== 'no-speech' && !hadSpeech) { showWebError(err); return; }
      if (hadSpeech) { deliverSpeechResult(el, pickBestSpeechCandidate(cands, el)); return; }
      toast('🎙️ 말소리가 들리지 않았어요. 다시 눌러 말씀해 주세요.');
    }
    st._collectNow = function () { return collectWebText(); };
    st._finalizeWeb = finishManualWeb;
    st._clearLast = function () {
      // ↩️ 방금 말 지우기 — 마지막으로 확정된 조각(또는 진행 중인 자막)을 지운다
      interimAlts = []; interimText = '';
      var keys = Object.keys(finalAltsByIndex).sort(function (a, b) { return Number(a) - Number(b); });
      if (keys.length) delete finalAltsByIndex[keys[keys.length - 1]];
      var now = collectWebText();
      st.shown = now[0] || '';
      updateBar(listeningText(el, st.shown));
      try { if (window.WooriGamjaVoice && WooriGamjaVoice.onLive) WooriGamjaVoice.onLive(st.shown ? ('“' + st.shown + '”') : ''); } catch (eG) {}
    };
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
            if (alts.length) finalAltsByIndex[i + (st.idxOffset || 0)] = alts;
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
      // 🎙️ 수동 완료 모드: 자동 종료되지 않고 조용히 다시 이어 듣는다 (VAD 대기) — 완료는 [📤 전송]으로만
      if (st.manual && !st.userStopped) {
        if (err && err !== 'aborted' && err !== 'no-speech' && err !== 'network') { cleanup(); showWebError(err); return; }
        var mx = -1; Object.keys(finalAltsByIndex).forEach(function (k) { mx = Math.max(mx, Number(k)); });
        st.idxOffset = mx + 1;
        st.restarts = (st.restarts || 0) + 1;
        if (st.restarts > 150) { finishManualWeb(); return; }
        st.error = '';
        setTimeout(function () {
          if (active !== st) return;
          try { rec.start(); } catch (eR) { setTimeout(function () { if (active === st) finishManualWeb(); }, 450); }
        }, 260);
        return;
      }
      if (st.manual && st.userStopped) { finishManualWeb(); return; }
      var fc = buildFinalCandidates();
      var cands = fc.length ? fc : interimAlts.slice();
      if (!cands.length && interimText) cands = [interimText.trim()];
      var hadSpeech = cands.some(function (x) { return x && String(x).trim(); });
      cleanup();
      if (err && err !== 'aborted' && !hadSpeech) { showWebError(err); return; }
      if (hadSpeech) { deliverSpeechResult(el, pickBestSpeechCandidate(cands, el)); return; }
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
  function startNative(el, btn, native, opts) {
    var st = beginActive(el, btn, 'native', opts);
    st.native = native;
    showBar('native', el);
    // 📡 실시간 자막(partial results) — 플러그인이 notifyListeners('partial', {text}) 로 보낸다
    try {
      if (typeof native.addListener === 'function') {
        var h = native.addListener('partial', function (ev) {
          if (active !== st) return;
          var t = ev && (ev.text != null ? ev.text : ev.transcript);
          t = t == null ? '' : String(t);
          if (t) { st.shown = t; st.partialText = t; updateBar(listeningText(el, t)); }
        });
        if (h && typeof h.then === 'function') h.then(function (hh) { st.listeners.push(hh); }).catch(function () {});
        else if (h) st.listeners.push(h);
      }
    } catch (eL) {}
    st.carry = [];
    st.partialText = '';
    st.nativePending = false;
    st.nativeRetry = 0;
    st.restartTimer = null;
    st.stopWatch = null;
    /** 이번 세션에서 들은 조각(carry) + 아직 확정 안 된 partial 자막을 중복 없이 합침 */
    function mergeNativeText() {
      var parts = (st.carry || []).slice();
      var p = String(st.partialText || '').trim();
      if (p) {
        var lastC = parts.length ? String(parts[parts.length - 1] || '').trim() : '';
        if (!lastC) parts.push(p);
        else if (p === lastC || lastC.indexOf(p) === 0) { /* 이미 carry에 들어 있음 */ }
        else if (p.indexOf(lastC) === 0) parts[parts.length - 1] = p;   // partial 이 carry를 포함해 더 길어졌으면 대체
        else parts.push(p);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    }
    /** 네이티브 수동 세션을 지금 들은 내용으로 즉시 확정 (탐지·재시작 대기·watchdog 모두 이 경로로 합류) */
    function finalizeNative() {
      if (active !== st) return;
      if (st.stopWatch) { try { clearTimeout(st.stopWatch); } catch (eW) {} st.stopWatch = null; }
      if (st.restartTimer) { try { clearTimeout(st.restartTimer); } catch (eR) {} st.restartTimer = null; }
      st.nativePending = false;
      var all = mergeNativeText();
      var target = st.target;
      cleanup();
      if (all) deliverSpeechResult(target, all);
      else toast('🎙️ 말소리가 들리지 않았어요. 다시 눌러 말씀해 주세요.');
    }
    st._finalizeNative = finalizeNative;
    st._collectNow = function () { var a = mergeNativeText(); return a ? [a] : st.carry.slice(); };
    st._clearLast = function () {
      // ↩️ 방금 말 지우기 — 아직 확정 안 된 partial 부터 지우고, 없으면 마지막 확정 조각을 뺀다
      if (String(st.partialText || '').trim()) st.partialText = '';
      else st.carry.pop();
      var shown = mergeNativeText();
      st.shown = shown;
      updateBar(listeningText(el, shown));
      try { if (window.WooriGamjaVoice && WooriGamjaVoice.onLive) WooriGamjaVoice.onLive(shown ? ('“' + shown + '”') : ''); } catch (eG) {}
    };
    function runNative() {
      if (active !== st || st.userStopped) return;
      st.restartTimer = null;
      st.nativePending = true;
      var promise;
      try { promise = native.start({ lang: 'ko-KR', prompt: promptForField(el), silenceMs: NATIVE_SILENCE_MS }); }
      catch (e) { promise = Promise.reject(e); }
      Promise.resolve(promise).then(function (res) {
        st.nativePending = false;    // ⚠️ active !== st 보다 먼저: cleanup 후에도 남은 pending 표시를 끈다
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
        if (cancelled && !st.userStopped) { cleanup(); return; }
        if (st.manual) {
          st.nativeRetry = 0;
          if (text && text.trim()) {
            var lastC = st.carry.length ? st.carry[st.carry.length - 1] : '';
            if (text.trim() !== lastC) st.carry.push(text.trim());
            st.partialText = '';
            st.shown = st.carry.join(' ');
            updateBar(listeningText(el, st.shown));
          }
          if (st.userStopped) {
            finalizeNative();
            return;
          }
          // 🎙️ 무음 대기: 끊지 않고 조용히 다시 이어 듣는다
          st.restarts = (st.restarts || 0) + 1;
          if (st.restarts > 150) { finalizeNative(); return; }
          st.error = '';
          st.restartTimer = setTimeout(function () { st.restartTimer = null; if (active === st && !st.userStopped) runNative(); }, 200);
          return;
        }
        cleanup();
        if (cancelled) return;
        if (text && text.trim()) deliverSpeechResult(el, text);
        else toast('🎙️ 말소리가 들리지 않았어요. 다시 눌러 말씀해 주세요.');
      }).catch(function (err) {
        st.nativePending = false;
        if (active !== st) return;
        var code = String((err && (err.code || err.message)) || err || '');
        if (st.manual) {
          // 📤 [전송]을 누른 뒤라면 어떤 오류가 나도 그동안 들은 조각으로 확정
          if (st.userStopped) { finalizeNative(); return; }
          // 🔁 v1.0.216 #43631 — 이전 세션 정리 중(busy) 등 일시 오류는 잠시 뒤 자동 재시도
          if (/busy|failed/i.test(code) && (st.nativeRetry || 0) < 2) {
            st.nativeRetry = (st.nativeRetry || 0) + 1;
            st.restartTimer = setTimeout(function () { st.restartTimer = null; if (active === st && !st.userStopped) runNative(); }, 320);
            return;
          }
        }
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
    runNative();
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
    // #41863/#41939 — 🎤 버튼에 data-vi-target(s)가 있으면 그 칸을 우선 대상으로 고정한다
    var target = forceTarget ? el : resolveTargetForBtn(el, btn);
    // 🎤 대상 칸을 먼저 정한 뒤 키보드를 내린다 — 어떤 탭·어떤 모달에서 눌러도 음성 바가 가리지 않는다
    blurActiveForVoice();
    var native = nativeBridge();
    if (native) { startNative(target, btn, native); return; }
    startWeb(target, btn);
  }

  /** 지정한 칸을 무조건 대상으로 고정해 음성 입력을 바로 시작한다
   *  (빠른 기록 팝업 #qrText · 퀵 바 [음성] 모드 — 이전에 포커스가 있던 다른 칸을 따르지 않는다). */
  function startOn(el, opts) {
    try {
      if (!el) return false;
      if (active) cancelActive();
      var ipOpts = opts || {};
      if (el.getAttribute && el.getAttribute('data-vi-inline') === '1' && !ipOpts.inline) ipOpts = Object.assign({}, ipOpts, { inline: true });
      injectStyles();
      if (!ipOpts.inline) ensureBar();
      lastFocused = { el: el, at: Date.now() };
      // ⌨️ 음성 입력을 시작할 때는 입력칸을 focus() 하지 않는다 — 안드로이드 소프트 키보드가 올라와
      //    #voiceInputBar(예시 문구·파형·인식 텍스트)를 가리는 문제 방지. 이미 열린 키보드는 내린다.
      blurActiveForVoice();
      var native = nativeBridge();
      var btn = micFor(el);
      if (native) { startNative(el, btn, native, ipOpts); return true; }
      startWeb(el, btn, ipOpts);
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- 시작 ---------------- */
  function onFocusIn(ev) {
    try {
      var el = ev && ev.target;
      if (!el || el.nodeType !== 1) return;
      rememberFocus(el);
      // 듣는 중에 다른 입력칸을 누르면 그 칸으로 대상을 바로 바꾼다 (모달 통합 마이크 세션은 모달 그대로 유지)
      if (active && active.target !== el && isVoiceableField(el) && !(active.target && active.target.getAttribute && active.target.getAttribute('data-vi-modal-mic') === '1')) {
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
    // 🎯 모달 저장 버튼 클릭 → 닫힐 때 “통합 마이크로 채운 값을 다른 칸으로 옮겨 저장”했는지 보고 칸 분배 학습
    try { document.addEventListener('click', onManagedClickCapture, true); } catch (e) {}
    try { setInterval(queueScan, 2000); } catch (e) {}
  }

  /* ============================================================
   * 🎤 모달 통합 마이크 · 적재적소 자동 분배 · 칸 분배 학습 (2026-12-27)
   * ------------------------------------------------------------
   * · 입력 칸이 2개 이상인 모달(#hubEditBackdrop · #sheetBackdrop 가계부 추가 ·
   *   #fridgeAddBackdrop 냉장고 추가 …)은 칸마다 붙던 🎤 를 숨기고, 모달 맨 위에
   *   통합 마이크 1개(🎤 말로 한 번에 채우기)만 둔다.
   * · 말한 문장을 0원 내장 사전 + 🧠 칸 분배 학습(field_route)으로 나눠 담는다.
   *     - 약·영양제: 복용자(등록된 복용자 + 아빠/엄마/신랑/와이프/아내/우리/공통 …) ·
   *       복용 시간(평일·토일·매일 + 아침/점심/저녁/밤/오전/오후 + N시 M분) ·
   *       용법(식후/식전/공복/취침 전/자기 전/기상 후/출근 전 + N알/정/포/캡슐/스푼/반알 + 1일 N회)
   *       → 남은 것만 약 이름(name) — 약 이름에 사람 이름·시간·용법이 절대 섞이지 않는다.
   *     - 냉장·식재료: 보관 위치(냉장/냉동/실온/김치/야채칸/위칸/가운데칸/아래칸/문쪽/도어/홈바/서랍/계란칸 …) ·
   *       유통기한(YYYY-MM-DD · M월 D일 · 오늘/내일/모레/글피) · 수량(N개/N모/N팩 …) · 메모 → 순수 품목명만 name.
   *     - 팬트리: 보관 위치(세탁실/다용도실/베란다/싱크대/찬장/현관/욕실/화장실/안방/거실/창고/팬트리/선반 …) ·
   *       분류 · 수량 → 순수 품목명만 name.
   *     - 가계부 추가 시트: 금액(N원) · 결제수단(카드/페이/계좌/현금) · 할부(N개월·월 N만원·일시불·무이자) ·
   *       #태그 · 고정비/변동 · 날짜 → 남은 것만 내용/사용처(fTitle).
   *     - 차량·반려동물·집·경조사·생신·고정비·자산·보험(openHubEditModal 공용):
   *       날짜 · 금액/수량/주기(원·개월·km·kg·개·일·%·년) · select 옵션(양력/음력, 전세/월세 …) ·
   *       경조사(축의금/부의금/조의금 → 보낸 금액)를 먼저 채우고 남은 제목/내용을 name·title 로.
   * · 이미 채워진 칸은 덮어쓰지 않는다. 단서가 없고 애매할 때 —
   *     비어 있는 글자 칸이 1개면 그 칸에 바로 + “🎤 빈 칸(…)에 입력했어요”
   *     2개 이상이면 인라인 선택 바(“…을 어느 칸에 넣을까요?” + 빈 칸 이름 버튼) → 1탭 입력 + 칸 분배 학습.
   * · 선택 바에서 고르거나(ask_choice) 통합 마이크가 채운 값을 지워 다른 빈 칸으로 옮겨 저장하면(voice_move)
   *   “표현 → 칸”을 ai_rule_field_route_* 로 기억하고 “🧠 학습했어요: “…” → 칸 이름” 토스트.
   *   다음부터는 field_route 규칙을 가장 먼저 확인해 그 표현을 그 칸으로 보낸다.
   * ============================================================ */
  var MANAGED_MODAL_SEL = '#hubEditBackdrop, #sheetBackdrop, #txSheetBackdrop, #fridgeAddBackdrop, .sheet-backdrop[data-vi-modal="1"]';

  function viEscRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function viNorm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function viNormKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, ''); }
  function viEscHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function viPad2(n) { var s = String(n); return s.length < 2 ? ('0' + s) : s; }
  function viIsoOf(d) { return d.getFullYear() + '-' + viPad2(d.getMonth() + 1) + '-' + viPad2(d.getDate()); }
  function viToday0() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function viComma(n) { try { return Number(n).toLocaleString('ko-KR'); } catch (e) { return String(n); } }
  function viCleanLabel(s) {
    var raw = viNorm(s);
    var t = viNorm(String(s == null ? '' : s).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}]/gu, ' '));
    t = t.replace(/\s*\([^()]*\)\s*/g, ' ').trim();
    return t || raw;
  }

  function isModalMic(el) { return !!(el && el.getAttribute && el.getAttribute('data-vi-modal-mic') === '1'); }
  function modalOfMic(btn) {
    try { return btn && btn.closest ? btn.closest(MANAGED_MODAL_SEL) : null; } catch (e) { return null; }
  }
  function modalDisplayName(modal) {
    try {
      if (!modal) return '이 모달';
      var t = null;
      if (modal.id === 'hubEditBackdrop') t = document.getElementById('hubEditTitle');
      if (!t) t = modal.querySelector('.sheet-title');
      var s = t ? viNorm(t.textContent).replace(/^[^0-9A-Za-z가-힣]+/, '') : '';
      return s || '이 모달';
    } catch (e) { return '이 모달'; }
  }

  function getModalKind(modal) {
    try {
      if (!modal) return 'generic';
      var dk = modal.getAttribute && modal.getAttribute('data-vi-modal-kind');
      if (dk) return dk;
      if (modal.id === 'fridgeAddBackdrop') return 'fridgeAdd';
      if (modal.id === 'sheetBackdrop' || modal.id === 'txSheetBackdrop') return 'tx';
      if (modal.id === 'hubEditBackdrop') {
        var hasTimes = !!modal.querySelector('#hubEditFields [data-hef="times"]');
        var hasCat = !!modal.querySelector('#hubEditFields [data-hef="cat"]');
        var hasLoc = !!modal.querySelector('#hubEditFields [data-hef="loc"]');
        var hasExpiry = !!modal.querySelector('#hubEditFields [data-hef="expiry"]');
        var title = viNorm((document.getElementById('hubEditTitle') || {}).textContent || '');
        if (hasTimes || /약\s*[·\/]?\s*영양제/.test(title)) return 'med';
        if (hasLoc && hasExpiry) return 'fridgeEdit';
        if (hasCat) return 'pantry';
        return 'generic';
      }
    } catch (e) {}
    return 'generic';
  }

  /* ---------------- 칸 수집 (통일된 설명자) ---------------- */
  function hubFieldLabel(el) {
    try {
      var p = el.parentElement;
      for (var i = 0; i < 4 && p && p.id !== 'hubEditFields' && p !== document.body; i++, p = p.parentElement) {
        var fc = p.firstElementChild;
        if (fc && fc !== el && fc.tagName !== 'INPUT' && fc.tagName !== 'SELECT' && fc.tagName !== 'TEXTAREA' && !fc.querySelector('input,select,textarea')) {
          var t = viNorm(fc.textContent);
          if (t && t.length <= 90) return t;
        }
      }
    } catch (e) {}
    return fieldNameOf(el);
  }
  function selectOptionsOf(sel) {
    var out = [];
    try {
      if (!sel) return out;
      for (var j = 0; j < sel.options.length; j++) {
        var o = sel.options[j];
        if (o.hidden) continue;
        out.push({ value: o.value, label: viCleanLabel(o.textContent) || o.value });
      }
    } catch (e) {}
    return out;
  }
  /** 라벨이 '금액(원)' 칸인지 — '병원명'처럼 낱말 안에 '원'이 들어간 글자 칸을 금액으로 잘못보지 않게 */
  function viLooksMoneyLabel(l) {
    return /(?:\(|\s)원(?:\s*[·).]|$)|금액|가격|보험료|월세|보증금|관리비|비용|연봉|수입|잔액|배당|충전|출금|수령|매수가|납입|적립|이자/.test(String(l || ''));
  }
  /** 라벨 기반 날짜 형식 (vi-wrap 때문에 contextText 가 허브 라벨을 못 본 경우까지) */
  function viDateFormatKind(field) {
    var raw = (field.rawLabel || '') + ' ' + (field.label || '');
    var fk = null;
    try { fk = fieldFormatKind(field.el); } catch (e) {}
    if (!fk) {
      if (/MM\s*[-.\/]?\s*DD/i.test(raw) || /생일/.test(raw)) fk = 'monthday';
      else if (/YYYY\s*[-.\/]?\s*MM\s*[-.\/]?\s*DD/i.test(raw) || /(?:날짜|만기일|접종일|다음\s*접종|시작일|종료일|예정일)/.test(raw)) fk = 'date';
      else if (/YYYY\s*[-.\/]?\s*MM/i.test(raw)) fk = 'yearmonth';
    }
    return fk;
  }
  function viFormatDateForField(field, dHit) {
    var fk = viDateFormatKind(field);
    if (fk === 'monthday') {
      var md = monthDayFromText(dHit.raw);
      if (md) return viPad2(md.mo) + '-' + viPad2(md.d);
    }
    if (fk === 'date' || fk === 'yearmonth') {
      var p = datePartsFromText(dHit.raw);
      if (p) return fk === 'yearmonth' ? (p.y + '-' + viPad2(p.mo)) : (p.y + '-' + viPad2(p.mo) + '-' + viPad2(p.d));
    }
    if (fk === 'year') return String(dHit.y);
    return dHit.iso;
  }
  function collectModalFields(modal) {
    if (!modal) return [];
    var kind = getModalKind(modal);
    var out = [];
    var i, j;
    if (modal.id === 'hubEditBackdrop') {
      var seen = {};
      var nodes = modal.querySelectorAll('#hubEditFields [data-hef]');
      for (i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        var key = el.getAttribute('data-hef');
        if (!key || seen[key]) continue;
        seen[key] = 1;
        var rawLabel = hubFieldLabel(el);
        var label = viCleanLabel(rawLabel) || key;
        var type = 'text';
        var options = null;
        var chipsWrap = null;
        if (el.tagName === 'SELECT') {
          type = 'select';
          options = selectOptionsOf(el);
        } else if (el.type === 'hidden') {
          chipsWrap = modal.querySelector('#hubEditFields [data-hef-chips="' + key + '"]');
          if (!chipsWrap) continue;      // 🖼️ 사진(hidden) 등은 칸 분배 대상이 아니다
          if (chipsWrap.offsetParent === null) continue;   // showIf 로 숨긴 칸
          type = 'chips';
          options = [];
          var cbs = chipsWrap.querySelectorAll('[data-hef-chip]');
          for (j = 0; j < cbs.length; j++) options.push({ value: cbs[j].getAttribute('data-hef-chip'), label: viCleanLabel(cbs[j].textContent) });
        } else {
          if (el.offsetParent === null) continue;   // 숨긴 칸
          var fk = fieldFormatKind(el);
          if (!fk) {
            if (/MM\s*[-.\/]?\s*DD/i.test(rawLabel) || /생일/.test(rawLabel)) fk = 'monthday';
            else if (/YYYY\s*[-.\/]?\s*MM\s*[-.\/]?\s*DD/i.test(rawLabel) || /(?:날짜|만기일|접종일|다음\s*접종|시작일|종료일|예정일)/.test(rawLabel)) fk = 'date';
            else if (/YYYY\s*[-.\/]?\s*MM/i.test(rawLabel)) fk = 'yearmonth';
            else if (/시간/.test(rawLabel) && !/복용/.test(rawLabel)) fk = 'time';
          }
          if (kind === 'med' && key === 'times') type = 'time';
          else if (el.type === 'number') type = 'number';
          else if (el.hasAttribute('data-comma') || viLooksMoneyLabel(viCleanLabel(rawLabel))) type = 'money';
          else if (el.type === 'date' || el.type === 'month' || el.type === 'time' || fk === 'date' || fk === 'yearmonth' || fk === 'monthday' || fk === 'year') type = 'date';
          else if (fk === 'time') type = 'time';
        }
        out.push({ key: key, label: label, rawLabel: rawLabel, el: el, type: type, options: options, chipsWrap: chipsWrap, modal: modal, scope: 'hub' });
      }
      return out;
    }
    if (modal.id === 'fridgeAddBackdrop') {
      function addF(key, label, rawLabel, type, el, opts, chipsWrap) {
        if (!el) return;
        if (type !== 'chips' && el.offsetParent === null) return;
        out.push({ key: key, label: label, rawLabel: rawLabel, el: el, type: type, options: opts || null, chipsWrap: chipsWrap || null, modal: modal, scope: 'fridgeAdd' });
      }
      var locWrap = document.getElementById('fNewLocChips');
      var locOpts = [];
      if (locWrap) locWrap.querySelectorAll('[data-fz-loc-chip]').forEach(function (b) { locOpts.push({ value: b.getAttribute('data-fz-loc-chip'), label: viCleanLabel(b.textContent) }); });
      addF('fNewName', '품목명', '품목명', 'text', document.getElementById('fNewName'));
      addF('fNewLoc', '보관 위치', '보관 위치', 'chips', document.getElementById('fNewLoc'), locOpts, locWrap);
      addF('fNewQty', '수량', '수량 (개)', 'number', document.getElementById('fNewQty'));
      addF('fNewExpiry', '유통/소비기한', '유통/소비기한', 'date', document.getElementById('fNewExpiry'));
      addF('fNewNote', '메모', '메모', 'text', document.getElementById('fNewNote'));
      return out;
    }
    // 가계부 추가/수정 시트 (#sheetBackdrop · #txSheetBackdrop)
    function addT(key, label, type, el, opts) {
      if (!el) return;
      if (el.offsetParent === null) return;    // 이체 시트에서 숨은 칸 등
      out.push({ key: key, label: label, rawLabel: label, el: el, type: type, options: opts || (type === 'select' ? selectOptionsOf(el) : null), modal: modal, scope: 'tx' });
    }
    addT('fDate', '날짜', 'date', document.getElementById('fDate'));
    addT('fCat', '카테고리', 'select', document.getElementById('fCat'));
    addT('fTitle', '내용 / 사용처', 'text', document.getElementById('fTitle'));
    addT('fMethod', '결제 방식', 'select', document.getElementById('fMethod'));
    addT('fAmount', '금액', 'money', document.getElementById('fAmount'));
    addT('fNote', '메모', 'text', document.getElementById('fNote'));
    addT('fTags', '태그', 'tags', document.getElementById('fTags'));
    return out;
  }
  function fieldByKey(fields, key) {
    for (var i = 0; i < fields.length; i++) if (fields[i].key === key) return fields[i];
    return null;
  }
  function keyMap(fields) { var m = {}; fields.forEach(function (f) { m[f.key] = f; }); return m; }
  function viGetFieldValue(f) {
    try { return f && f.el ? String(f.el.value == null ? '' : f.el.value) : ''; } catch (e) { return ''; }
  }
  function viIsFieldEmpty(f) {
    var v = viGetFieldValue(f);
    if (f.type === 'number' || f.type === 'money') {
      var t = v.replace(/[^0-9.\-]/g, '');
      return t === '' || Number(t) === 0;
    }
    if (f.type === 'select') return !v;
    return !v.trim();
  }
  function viSetFieldValue(f, val) {
    try {
      if (!f || !f.el) return false;
      if (f.type === 'chips') {
        var btn = null;
        if (f.scope === 'fridgeAdd' && f.chipsWrap) btn = f.chipsWrap.querySelector('[data-fz-loc-chip="' + val + '"]');
        else if (f.modal) btn = f.modal.querySelector('#hubEditFields [data-hef-chip][data-hef-target="' + f.key + '"][data-hef-chip="' + val + '"]');
        if (btn) {
          btn.click();
          if (f.el && String(f.el.value) !== String(val)) f.el.value = val;
        } else {
          f.el.value = val;
          if (f.modal && f.scope === 'hub') {
            var bs = f.modal.querySelectorAll('#hubEditFields [data-hef-chip][data-hef-target="' + f.key + '"]');
            for (var i = 0; i < bs.length; i++) { var on = bs[i].getAttribute('data-hef-chip') === val; bs[i].classList.toggle('active', on); bs[i].setAttribute('aria-pressed', on ? 'true' : 'false'); }
          }
        }
        try { f.el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e1) {}
        try { f.el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e2) {}
        return true;
      }
      var prev = String(f.el.value == null ? '' : f.el.value);
      clearVoiceSnap(f.el);
      f.el.value = val;
      var evt = f.el.tagName === 'SELECT' ? 'change' : 'input';
      try { f.el.dispatchEvent(new Event(evt, { bubbles: true })); } catch (e3) {}
      try { f.el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e4) {}
      if (f.type === 'text' && String(val) && prev !== String(val)) recordVoiceResult(f.el, prev, String(val), String(val));
      return true;
    } catch (e) { return false; }
  }
  function viFlashField(f) {
    try {
      var target = null;
      if (f.type === 'chips') target = (f.scope === 'fridgeAdd' ? f.chipsWrap : (f.modal ? f.modal.querySelector('#hubEditFields [data-hef-chips="' + f.key + '"]') : null));
      else target = f.el;
      if (!target || !target.classList) return;
      target.classList.add('vi-modal-filled');
      setTimeout(function () { try { target.classList.remove('vi-modal-filled'); } catch (e) {} }, 1300);
    } catch (e) {}
  }

  /* ---------------- 통합 마이크 · 선택 바 ---------------- */
  /* 🧠 0원 내장 도메인 사전 — 차량·반려동물·집·경조사 낱말이 어느 모달/칸인지 안다 (AI 호출 0) */
  var ROUTE_DOMAIN_HINTS = {
    car: ['엔진오일', '타이어', '와이퍼', '에어컨필터', '에어필터', '브레이크', '배터리', '세차', '주유', '정비', '검사', '소모품'],
    pet: ['동물병원', '종합백신', '광견병', '심장사상충', '구충제', '목욕', '미용', '발톱', '예방접종'],
    home: ['관리비', '전기세', '가스비', '수도세', '필터', '샤워기', '싱크대', '세면대', '전세', '월세', '보증금'],
    events: ['결혼식', '축의금', '부의금', '조의금', '돌잔치', '생신', '생일', '환갑', '칠순', '명절', '양력', '음력', '어머니', '아버지', '장인', '장모', '친구', '동료']
  };
  function viDomainOf(text) {
    var t = String(text || '');
    for (var k in ROUTE_DOMAIN_HINTS) {
      for (var i = 0; i < ROUTE_DOMAIN_HINTS[k].length; i++) if (t.indexOf(ROUTE_DOMAIN_HINTS[k][i]) >= 0) return k;
    }
    return '';
  }
  function modalMicHint(modal) {
    var kind = getModalKind(modal);
    if (kind === 'med') return '예: “비타민D 은희 평일 8시 30분 식후 30분” · “혈압약 원준 매일 아침 식전 30분”';
    if (kind === 'fridgeAdd' || kind === 'fridgeEdit') return '예: “두부 1모 냉장 12월 30일까지” · “우유 2개 냉동실”';
    if (kind === 'pantry') return '예: “물티슈 3개 세탁실” · “세제 1통 팬트리 2단”';
    if (kind === 'tx') return '예: “스타벅스 4,500원 체크카드 #외식” · “아반떼 30,000,000원 60개월 할부”';
    try {
      var fs = collectModalFields(modal);
      var raw = fs.map(function (f) { return (f.rawLabel || '') + ' ' + f.key; }).join(' ');
      var names = fs.map(function (f) { return f.key; }).join(' ');
      var ttl = '';
      try { ttl = String((document.getElementById('hubEditTitle') || {}).textContent || ''); } catch (e0) {}
      // 🎯 2026-12-30 수정창 제목별 실제 말하기 예시 (가짜 날짜 예시 제거)
      if (/충전 페이|페이\s*수정|페이.*사용|페이.*충전/.test(ttl)) return '예: “원준 잔액 5만원” · “10만원 충전했어” · “주유 65,000원 썼어”';
      if (/보험/.test(ttl)) return '예: “원준 삼성 무배당 종합보험 월 5만원 갱신 3월 15일 보장 입원 수술”';
      if (/고정비|구독|멤버십|통신/.test(ttl)) return '예: “넷플릭스 17,000원 매달 15일” · “월세 348,000원 25일”';
      if (/경조사|모임|생신|환갑|칠순|적립|사용 기록/.test(ttl)) return '예: “김철수 결혼 축의금 5만원” · “모임 회비 30,000원”';
      if (/임대차|계약|월세|전세|보증금/.test(ttl)) return '예: “보증금 2천만원 월세 35만원 2027년 3월까지”';
      if (/목적|모으기/.test(ttl)) return '예: “여행 통장 목표 100만원” · “취미 통장 20만원”';
      if (/차량|주유|정비|소모품|엔진오일|타이어/.test(ttl + ' ' + raw)) return '예: “엔진오일 50,000원 12,000km 오늘” · “주유 5만원”';
      if (/약|영양제|복용/.test(ttl)) return '예: “비타민D 은희 평일 8시 30분 식후”';
      if (/냉장|식재료|품목/.test(ttl)) return '예: “두부 1모 냉장 12월 30일까지” · “우유 2개 냉동실”';
      if (/팬트리|창고|용품/.test(ttl)) return '예: “물티슈 3개 세탁실”';
      if (/필터/.test(ttl)) return '예: “샤워기 필터 오늘 교체”';
      if (/일정|기념일|회비/.test(ttl)) return '예: “매달 11일 모임 회비”';
      if (/카드\s*실적|카드 실적/.test(ttl)) return '예: “롯데카드 실적 40만원”';
      if (/자산|부채|예금|적금|청약|대출|연금|주식|코인|부동산/.test(ttl)) return '예: “국민은행 예금 300만원” · “신한은행 5만원 썼어”';
      if (/반려|동물|접종|병원/.test(ttl)) return '예: “광견병 1차 12월 27일 12개월 동물병원”';
      if (/설정|메뉴|이름/.test(ttl)) return '예: 하고 싶은 내용을 한 번에 말해 주세요';
      if (/병원/.test(raw) || /gvac|vaccine|dose/.test(names)) return '예: “광견병 1차 12월 27일 12개월 동물병원”';
      if (/양력|음력|출생\s*연도|호칭/.test(raw)) return '예: “어머니 1964년 음력 5월 17일”';
      if (/축의|조의|보낸\s*금액|받은\s*금액/.test(raw)) return '예: “친구 결혼식 축의금 50,000원”';
      if (/km|주행거리|키로/.test(raw)) return '예: “엔진오일 50,000원 12,000km 오늘” · “주유 5만원”';
      var dom = viDomainOf(raw + ' ' + modalDisplayName(modal));
      if (dom === 'home') return '예: “관리비 120,000원” · “가스비 35,000원”';
      if (dom === 'pet') return '예: “광견병 1차 12월 27일 12개월 동물병원”';
      if (dom === 'car') return '예: “엔진오일 50,000원 12,000km”';
      if (dom === 'events') return '예: “어머니 1964년 음력 5월 17일”';
      // 마지막: 이 수정창의 실제 칸 이름으로 예시를 만든다 (가짜 날짜 금지)
      var labels = fs.map(function (f) { return String(f.rawLabel || f.label || '').replace(/\s*\(.*$/, '').trim(); }).filter(function (x) { return x && x.length <= 12 && !/사용자|구분/.test(x); }).slice(0, 3);
      if (labels.length) return '예: ' + labels.map(function (x) { return '“' + x + ' …”'; }).join(' ') + ' 처럼 이 칸에 넣을 내용을 한 번에 말해 주세요';
    } catch (e) {}
    return '예: 하고 싶은 내용을 한 번에 말해 주세요';
  }

  function ensureModalMic(modal) {
    var sheet = modal.querySelector('.sheet') || modal.firstElementChild;
    if (!sheet) return;
    var bar = sheet.querySelector('[data-vi-modal-bar="1"]');
    if (!bar) {
      injectStyles();
      bar = document.createElement('div');
      bar.className = 'vi-modal-mic-bar';
      bar.setAttribute('data-vi-modal-bar', '1');
      bar.innerHTML = '<button type="button" class="vi-btn vi-modal-mic-btn" data-vi-modal-mic="1" aria-label="말로 한 번에 채우기" title="말로 한 번에 채우기"><span class="vi-modal-mic-ico" aria-hidden="true">🎤</span><span class="vi-modal-mic-txt">말로 한 번에 채우기</span></button><div class="vi-modal-mic-hint" data-vi-modal-hint="1"></div>';
      var btn = bar.querySelector('[data-vi-modal-mic]');
      btn.addEventListener('pointerdown', function (ev) {
        try { ev.preventDefault(); } catch (e) {}
        btn.classList.add('is-pressed');
        setTimeout(function () { try { btn.classList.remove('is-pressed'); } catch (e2) {} }, 135);
      }, { passive: false });
      btn.addEventListener('mousedown', function (ev) { try { ev.preventDefault(); } catch (e) {} });
      btn.addEventListener('click', function (ev) {
        try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
        onMicClick(btn, btn, true);
      });
      ['touchstart', 'touchmove', 'touchend'].forEach(function (t) { btn.addEventListener(t, function (ev) { try { ev.stopPropagation(); } catch (e) {} }, { passive: true }); });
      var anchor = null;
      var head = sheet.querySelector('.sheet-head');
      if (head && head.parentElement === sheet) anchor = head.nextSibling;
      else {
        var hTitle = document.getElementById('hubEditTitle');
        var hWrap = hTitle ? hTitle.closest('div') : null;
        if (hWrap && hWrap.parentElement === sheet) anchor = hWrap.nextSibling;
        else { var handle = sheet.querySelector('.sheet-handle'); anchor = handle ? handle.nextSibling : sheet.firstChild; }
      }
      sheet.insertBefore(bar, anchor);
    }
    var hintEl = bar.querySelector('[data-vi-modal-hint]');
    if (hintEl) hintEl.textContent = modalMicHint(modal);
    try { ensureFixBar(modal); } catch (eFb0) {}
  }
  function removeModalMic(modal) {
    var bar = modal.querySelector('[data-vi-modal-bar="1"]');
    if (!bar) return;
    try { var b = bar.querySelector('[data-vi-modal-mic]'); if (active && active.btn === b) cancelActive(); } catch (e) {}
    if (bar.parentNode) bar.parentNode.removeChild(bar);
  }

  function hideAskBar(modal) {
    try {
      if (!modal) return;
      var els = modal.querySelectorAll('.vi-modal-ask');
      for (var i = 0; i < els.length; i++) if (els[i].parentNode) els[i].parentNode.removeChild(els[i]);
    } catch (e) {}
  }
  function showAskBar(modal, text, cands, kind) {
    hideAskBar(modal);
    var sheet = modal.querySelector('.sheet') || modal.firstElementChild;
    if (!sheet) return null;
    var bar = document.createElement('div');
    bar.className = 'vi-modal-ask';
    bar.setAttribute('data-vi-modal-ask', '1');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', '어느 칸에 넣을까요');
    bar.innerHTML = '<div class="vi-modal-ask-q">“‘' + viEscHtml(text) + '’을 어느 칸에 넣을까요?</div>' +
      '<div class="vi-modal-ask-btns">' + cands.map(function (f) {
        return '<button type="button" class="vi-modal-ask-btn" data-vi-ask-key="' + viEscHtml(f.key) + '">' + viEscHtml(f.label) + '</button>';
      }).join('') + '</div>';
    bar.addEventListener('pointerdown', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-vi-ask-key]') : null;
      if (!b) return;
      b.classList.add('is-pressed');
      setTimeout(function () { try { b.classList.remove('is-pressed'); } catch (e2) {} }, 135);
    });
    bar.addEventListener('click', function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-vi-ask-key]') : null;
      if (!b) return;
      viOnAskPick(modal, b.getAttribute('data-vi-ask-key'), text);
    });
    ['touchstart', 'touchmove', 'touchend'].forEach(function (t) { bar.addEventListener(t, function (ev) { try { ev.stopPropagation(); } catch (e) {} }, { passive: true }); });
    var micBar = sheet.querySelector('[data-vi-modal-bar="1"]');
    if (micBar && micBar.parentElement === sheet) sheet.insertBefore(bar, micBar.nextSibling);
    else {
      var head = sheet.querySelector('.sheet-head');
      if (head && head.parentElement === sheet) sheet.insertBefore(bar, head.nextSibling);
      else sheet.insertBefore(bar, sheet.firstChild);
    }
    return bar;
  }

  /* ============================================================
   * 🎤 v2.0.11 (#32) — 전 모달 하단 sticky [🎤 말로 고치기] · 오인식 즉시 덮어쓰기 · 1탭 되돌리기
   *   · 정중한 안내: "제품명이 다르게 읽힌 것 같아요. 마이크 버튼을 눌러 말씀해 주시면 바로 고쳐 드릴게요."
   *   · [🎤 말로 고치기] 를 누르고 말하면 "이미 채워진 칸은 덮어쓰지 않는다" 제한을 풀고 즉시 새 값으로 덮어쓴다
   *     (외계어/저신뢰 값이거나 명시적으로 [🎤 말로 고치기] 를 누른 경우) + ↩️ 되돌리기 1탭 + 바뀐 칸 테두리 강조
   *   · 음성 인식 오류 보완 4종: ① 비슷한 발음 후보 1탭 칩 ② [✕ 비우기]·[↩️ 이전 값]
   *     ③ 개인 음성 오인식 사전 자동 학습(learnPronunciation) ④ 자릿수·날짜 이상치 1탭 확인
   *   · 말로 고친 제품명은 즉시 WooriBarcodeMemory(개인 바코드 기억)에 학습
   * ============================================================ */
  var FIX_NOTE_TEXT = '제품명이 다르게 읽힌 것 같아요. 마이크 버튼을 눌러 말씀해 주시면 바로 고쳐 드릴게요.';
  var FIX_CAND_BUILTIN = ['불닭떡볶이', '치즈볶이', '컵라면', '서울우유', '두부', '계란', '김치', '우유', '요거트', '라면', '만두', '스팸', '참치캔', '식빵', '바나나', '사과', '양파', '대파', '간장', '된장', '고추장', '쌀', '물티슈', '세제', '휴지', '생수', '콜라', '사이다', '커피', '초콜릿', '과자', '빵', '삼각김밥', '도시락', '아이스크림', '샴푸', '치약'];

  function ensureFixBar(modal) {
    var sheet = modal && (modal.querySelector('.sheet') || modal.firstElementChild);
    if (!sheet) return null;
    var bar = sheet.querySelector('[data-vi-fix-bar="1"]');
    if (!bar) {
      injectStyles();
      bar = document.createElement('div');
      bar.className = 'vi-fix-bar';
      bar.setAttribute('data-vi-fix-bar', '1');
      bar.innerHTML = '<div class="vi-fix-note" data-vi-fix-note="1"></div>'
        + '<div class="vi-fix-row">'
        + '  <button type="button" class="vi-fix-mic" data-vi-modal-mic="1" data-vi-fix-mic="1" aria-label="말로 고치기" title="말로 고치기 — 틀린 칸을 말로 바로 고쳐요"><span aria-hidden="true">🎤</span><span>말로 고치기</span></button>'
        + '</div>'
        + '<div class="vi-fix-chips" data-vi-fix-chips="1"></div>';
      var fixBtn = bar.querySelector('[data-vi-fix-mic]');
      fixBtn.addEventListener('pointerdown', function (ev) { try { ev.preventDefault(); } catch (e) {} fixBtn.classList.add('is-pressed'); setTimeout(function () { try { fixBtn.classList.remove('is-pressed'); } catch (e2) {} }, 135); }, { passive: false });
      fixBtn.addEventListener('mousedown', function (ev) { try { ev.preventDefault(); } catch (e) {} });
      fixBtn.addEventListener('click', function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {} onMicClick(fixBtn, fixBtn, true); });
      ['touchstart', 'touchmove', 'touchend'].forEach(function (t) { fixBtn.addEventListener(t, function (ev) { try { ev.stopPropagation(); } catch (e) {} }, { passive: true }); });
      var chipsEl = bar.querySelector('[data-vi-fix-chips]');
      chipsEl.addEventListener('click', function (ev) { onFixChipClick(modal, ev); });
      // [저장하기] 바로 위 sticky — .sheet-actions / hubEdit 저장 줄 앞
      var actions = sheet.querySelector('.sheet-actions');
      if (actions && actions.parentElement === sheet) sheet.insertBefore(bar, actions);
      else {
        var saveHub = sheet.querySelector('#saveHubEditBtn');
        var row = saveHub ? saveHub.parentElement : null;
        if (row && row.parentElement === sheet) sheet.insertBefore(bar, row);
        else sheet.appendChild(bar);
      }
    }
    return bar;
  }
  function looksMisreadValue(v) {
    var t = String(v == null ? '' : v).trim();
    if (t.length < 2) return false;
    try { var G = window.WooriScanGuard; if (G && typeof G.isGarbageName === 'function' && G.isGarbageName(t)) return true; } catch (e) {}
    if (/[\u3131-\u318E]{2,}/.test(t)) return true;                 // 자모 깨짐
    if (/(.)\1{3,}/.test(t)) return true;                           // 같은 글자 4번+
    if (/[가-힣]/.test(t) && /[a-zA-Z]{3,}/.test(t) && /[가-힣][a-zA-Z]{3,}|[a-zA-Z]{3,}[가-힣]/.test(t)) return true;
    return false;
  }
  /** 정중한 안내 멘트 — 외계어/저신뢰 값이거나 스캔에서 자동으로 넘어온 모달이면 표시 */
  function refreshFixNote(modal) {
    var bar = modal && modal.querySelector ? modal.querySelector('[data-vi-fix-bar="1"]') : null;
    if (!bar) return false;
    var note = bar.querySelector('[data-vi-fix-note]');
    if (!note) return false;
    var show = false;
    try {
      if (bar.getAttribute('data-vi-misread') === '1') show = true;
      var fields = collectModalFields(modal);
      var fixedKeys = modal.__viFixedKeys || {};
      if (!show) {
        for (var i = 0; i < fields.length; i++) {
          var f = fields[i];
          if (f.type !== 'text' && f.type !== 'chips') continue;
          if (fixedKeys[f.key]) continue;               // 방금 말로 고친 칸은 낡은 안내를 다시 띄우지 않는다
          if (looksMisreadValue(viGetFieldValue(f))) { show = true; break; }
        }
      }
      if (!show && !modal.__viFixDone) {
        var kind = getModalKind(modal);
        var snap = null; try { snap = window.__pjsManualSnapshot || null; } catch (eS0) {}
        var fromScan = !!(snap && (Date.now() - (Number(snap.scannedAt) || 0)) < 15 * 60 * 1000);
        if (fromScan && (kind === 'fridgeAdd' || kind === 'fridgeEdit' || kind === 'tx')) {
          if (fields.some(function (x) { return x.type === 'text' && String(viGetFieldValue(x) || '').trim().length >= 2; })) show = true;
        }
      }
    } catch (e) {}
    if (note.textContent !== FIX_NOTE_TEXT) note.textContent = FIX_NOTE_TEXT;
    note.classList.toggle('on', !!show);
    bar.setAttribute('data-note', show ? '1' : '0');
    return show;
  }
  function markVoiceFixed(f) {
    try {
      var target = (f && f.type === 'chips') ? (f.scope === 'fridgeAdd' ? f.chipsWrap : (f.modal ? f.modal.querySelector('#hubEditFields [data-hef-chips="' + f.key + '"]') : null)) : (f && f.el);
      if (!target || !target.classList) return;
      target.classList.add('vi-voice-fixed');
      try { clearTimeout(target.__viFixedTimer); target.__viFixedTimer = setTimeout(function () { try { target.classList.remove('vi-voice-fixed'); } catch (e) {} }, 4200); } catch (eT) {}
    } catch (e) {}
  }
  /** 값 직접 쓰기 (학습 스냅샷 없이) — 되돌리기·후보·비우기·이상치 공용 */
  function applyVoiceFixValue(f, val, opts) {
    opts = opts || {};
    if (!f || !f.el) return false;
    try {
      if (f.type === 'chips') { viSetFieldValue(f, val); }
      else {
        clearVoiceSnap(f.el);
        f.el.value = (val == null ? '' : String(val));
        try { f.el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e1) {}
        try { f.el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e2) {}
      }
    } catch (e) { return false; }
    if (opts.highlight !== false) markVoiceFixed(f);
    if (opts.learn && opts.heard && val && String(opts.heard) !== String(val)) {
      try { if (window.WooriProductSense && typeof WooriProductSense.learnPronunciation === 'function') WooriProductSense.learnPronunciation(opts.heard, val, { src: 'voice_fix' }); } catch (e3) {}
    }
    return true;
  }
  function viShowUndo(entries, msg) {
    if (!entries || !entries.length) return false;
    var undo = function () {
      var modal = lastFixModal; if (!modal) return;
      var fields = collectModalFields(modal);
      entries.forEach(function (en) { var f = fieldByKey(fields, en.key); if (!f) return; applyVoiceFixValue(f, en.prev == null ? '' : en.prev, { learn: false, highlight: false }); });
      try { renderFixChips(modal, null); } catch (e) {}
      try { refreshFixNote(modal); } catch (e1) {}
      toast('↩️ 되돌렸어요');
    };
    try {
      if (window.WooriAppHooks && typeof WooriAppHooks.undoToast === 'function') { WooriAppHooks.undoToast(msg, undo, 7000, '↩️ 되돌리기'); return true; }
    } catch (e) {}
    toast(msg + ' · ↩️ 되돌리기');
    return false;
  }
  var lastFixModal = null;
  function voiceCandidatePool() {
    var out = [], seen = {};
    function add(w) { var t = String(w == null ? '' : w).replace(/\s+/g, ' ').trim(); var k = t.replace(/\s/g, '').toLowerCase(); if (t.length < 2 || t.length > 26 || !k || seen[k]) return; seen[k] = 1; out.push(t); }
    try { var P = window.WooriProductSense; if (P) { if (P.collectRecentWords) (P.collectRecentWords(90) || []).forEach(add); if (P.collectStapleWords) (P.collectStapleWords() || []).forEach(add); } } catch (e) {}
    try {
      var my = JSON.parse(localStorage.getItem('pjs_my_barcodes') || '{}'); Object.keys(my).forEach(function (k) { if (my[k] && my[k].name) add(my[k].name); });
      var bc = JSON.parse(localStorage.getItem('bc_cache_v1') || '{}'); Object.keys(bc).forEach(function (k) { if (bc[k] && bc[k].name) add(bc[k].name); });
    } catch (e2) {}
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i); if (!k || k.indexOf('tx_') !== 0) continue;
        var o = JSON.parse(localStorage.getItem(k) || 'null'); if (o && o.title && !o.deleted) add(o.title);
      }
    } catch (e3) {}
    FIX_CAND_BUILTIN.forEach(add);
    return out;
  }
  /** ① 비슷한 발음 후보 1탭 칩 2~3개 — 바코드 DB·내장 사전·최근 구매 내역 기반 (예: "불당떡볶이" → [불닭떡볶이]) */
  function voiceNameCandidates(text) {
    var q = String(text || '').replace(/\s+/g, ' ').trim(); if (q.length < 2) return [];
    var P = window.WooriProductSense; var qk = candNorm(q); if (!qk) return [];
    var pool = voiceCandidatePool(); var scored = [];
    pool.forEach(function (c) {
      var ck = candNorm(c); if (!ck || ck === qk) return;
      // 포함 관계(컵라면↔라면)는 발음 오인식이 아니라 잘라 말한 것 → 후보로 올리지 않는다
      if (qk.indexOf(ck) >= 0 || ck.indexOf(qk) >= 0) return;
      var sim = 0;
      try { sim = (P && P.jamoSim) ? Number(P.jamoSim(q, c)) : 0; } catch (e) {}
      if (!sim) { var same = 0; var n = Math.min(ck.length, qk.length); for (var i = 0; i < n; i++) if (ck.charAt(i) === qk.charAt(i)) same++; sim = (2 * same) / (ck.length + qk.length); }
      // 한 글자만 다른 이름(같은 길이)만 후보로 — 날짜·일반어가 엉뚱하게 걸리지 않게 엄격히
      if (sim >= 0.72 || (ck.length === qk.length && sim >= 0.62)) scored.push({ name: c, score: sim });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    var out = []; for (var j = 0; j < scored.length && out.length < 3; j++) if (out.indexOf(scored[j].name) < 0) out.push(scored[j].name);
    return out;
  }
  function lastKnownPriceOf(nameVal) {
    var P = 0;
    try { var code = ''; if (window.__pjsManualSnapshot) code = String(window.__pjsManualSnapshot.barcode || '').replace(/\D/g, ''); if (code && window.WooriBarcodeRules && WooriBarcodeRules.priceHistOf) { var h = WooriBarcodeRules.priceHistOf(code); if (h && h.length) P = Number(h[h.length - 1].price) || 0; } } catch (e1) {}
    if (P || !nameVal) return P;
    try {
      var bestD = '', nm = String(nameVal).trim();
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i); if (!k || k.indexOf('tx_') !== 0) continue;
        var o = JSON.parse(localStorage.getItem(k) || 'null'); if (!o || o.deleted || !o.title || !(Number(o.amount) > 0)) continue;
        if (o.type === '수입' || o.type === '이체') continue;
        var sim = 0; try { sim = window.WooriProductSense ? WooriProductSense.jamoSim(nm, o.title) : 0; } catch (e2) {}
        var match = (String(o.title).trim() === nm) || sim >= 0.82 || (nm.length >= 2 && String(nm).indexOf(String(o.title).trim()) >= 0) || (String(o.title).length >= 2 && String(o.title).indexOf(nm) >= 0);
        if (!match) continue;
        var dk = String(o.date || '') + '|' + k; if (dk > bestD) { bestD = dk; P = Number(o.amount) || 0; }
      }
    } catch (e3) {}
    return P;
  }
  /** ④ 자릿수·날짜 이상치 1탭 확인 — 예: 컵라면 15,000원 → "15,000원 맞나요? (1,500원?)" */
  function detectVoiceOutlier(modal, state) {
    var kind = state.kind || getModalKind(modal);
    var fields = state.fields || [];
    var moneyF = null, dateF = null;
    fields.forEach(function (f) { if (f.type === 'money' && !moneyF) moneyF = f; if (f.type === 'date' && !dateF) dateF = f; });
    var nameF = fields.filter(function (f) { return f.type === 'text' && /^(fTitle|fNewName|name|title)$/.test(f.key); })[0] || fields.filter(function (f) { return f.type === 'text'; })[0];
    var nameVal = nameF ? viGetFieldValue(nameF) : '';
    if (moneyF && state.filled.some(function (x) { return x.key === moneyF.key; })) {
      var valueStr = String(viGetFieldValue(moneyF) || '');
      var A = Number(valueStr.replace(/[^0-9.]/g, ''));
      if (A >= 1000) {
        var P = lastKnownPriceOf(nameVal);
        if (P >= 100) {
          var sug = 0;
          if (A === P * 10) sug = P; else if (A === P * 100) sug = P * 10; else if (A % 1000 === 0 && Math.round(A / 10) === P) sug = P;
          if (sug > 0 && sug !== A) return { kind: 'money', key: moneyF.key, value: A, valueStr: valueStr, suggestion: sug, suggestionLabel: viComma(sug) + '원으로', label: viComma(A) + '원 맞나요? (' + viComma(sug) + '원?)' };
        }
      }
    }
    if (dateF && /fridge/i.test(String(kind)) && state.filled.some(function (x) { return x.key === dateF.key; })) {
      var dv = String(viGetFieldValue(dateF) || '');
      var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dv);
      if (dm) {
        var y = Number(dm[1]); var nowY = new Date().getFullYear();
        if (y > nowY + 3 || y < nowY - 2) return { kind: 'date', key: dateF.key, value: dv, valueStr: dv, suggestion: null, suggestionLabel: '', label: dv + ' 맞나요? (날짜를 다시 확인해 주세요)' };
      }
    }
    return null;
  }
  /** 말로 고친 제품명을 즉시 WooriBarcodeMemory(개인 바코드 기억) + 개인 발음 사전에 학습 */
  function learnVoiceProductName(modal, name, prev) {
    var out = { name: String(name || ''), prev: String(prev || ''), barcode: '', learned: false, at: Date.now() };
    if (!out.name || out.name.length < 2) return out;
    var code = '';
    try { if (window.__pjsManualSnapshot && String(window.__pjsManualSnapshot.barcode || '')) code = String(window.__pjsManualSnapshot.barcode).replace(/[^0-9]/g, ''); } catch (e0) {}
    if (!code) { try { var nf = document.getElementById('fNewNote') || document.getElementById('fNote'); var mm = nf ? /바코드\s*([0-9]{6,})/.exec(nf.value || '') : null; if (mm) code = mm[1]; } catch (e1) {} }
    if (code) {
      out.barcode = code;
      try {
        var BR = window.WooriBarcodeRules;
        if (BR) {
          if (BR.rememberTriple) BR.rememberTriple(code, { name: out.name });
          else if (BR.myBarcodePut) BR.myBarcodePut(code, { name: out.name });
          if (BR.cachePut) BR.cachePut(code, { name: out.name, src: 'voice-fix' });
        }
      } catch (e2) {}
      out.learned = true;
    }
    if (out.prev && out.prev !== out.name) {
      try { if (window.WooriProductSense && typeof WooriProductSense.learnPronunciation === 'function') WooriProductSense.learnPronunciation(out.prev, out.name, { src: 'voice_fix' }); } catch (e3) {}
      out.learned = true;
    }
    try { window.__pjsLastVoiceFix = out; } catch (e4) {}
    window.__pjsLastVoiceFix = out;
    return out;
  }
  function renderFixChips(modal, info) {
    var bar = modal && modal.querySelector ? modal.querySelector('[data-vi-fix-bar="1"]') : null;
    if (!bar) return false;
    var chips = bar.querySelector('[data-vi-fix-chips]'); if (!chips) return false;
    var parts = [];
    if (info && info.outlier) {
      parts.push('<span class="vi-fix-chip warn" data-vi-outlier-label="1">⚠️ ' + viEscHtml(info.outlier.label) + '</span>');
      if (info.outlier.suggestion) parts.push('<button type="button" class="vi-fix-chip primary" data-vi-outlier-fix="1">' + viEscHtml(info.outlier.suggestionLabel) + '</button>');
      parts.push('<button type="button" class="vi-fix-chip" data-vi-outlier-ok="1">맞아요</button>');
    }
    if (info && info.cands && info.cands.length) {
      info.cands.forEach(function (c) { parts.push('<button type="button" class="vi-fix-chip cand" data-vi-cand="' + viEscHtml(c) + '">' + viEscHtml(c) + '</button>'); });
    }
    if (info && info.lastKey) {
      if (info.lastPrev) parts.push('<button type="button" class="vi-fix-chip" data-vi-fix-prev="1">↩️ 이전 값</button>');
      parts.push('<button type="button" class="vi-fix-chip" data-vi-fix-clear="1">✕ 비우기</button>');
    }
    if (!parts.length) { chips.classList.remove('on'); chips.innerHTML = ''; modal.__viFixState = null; return false; }
    chips.innerHTML = parts.join('');
    chips.classList.add('on');
    modal.__viFixState = info;
    return true;
  }
  function onFixChipClick(modal, ev) {
    try {
      var t = ev.target && ev.target.closest ? ev.target.closest('[data-vi-cand],[data-vi-fix-prev],[data-vi-fix-clear],[data-vi-outlier-fix],[data-vi-outlier-ok]') : null;
      if (!t) return;
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {}
      lastFixModal = modal;
      var st = modal.__viFixState || {}; var fields = collectModalFields(modal);
      var f = fieldByKey(fields, st.lastKey);
      if (t.hasAttribute('data-vi-cand')) {
        var cand = t.getAttribute('data-vi-cand');
        if (!f) return;
        var heard = viGetFieldValue(f); var prev = (st.entries && st.entries[st.lastKey]) ? st.entries[st.lastKey].prev : '';
        applyVoiceFixValue(f, cand, { learn: true, heard: heard });
        try { if (window.WooriProductSense && WooriProductSense.learnPronunciation && heard && heard !== cand) WooriProductSense.learnPronunciation(heard, cand, { src: 'voice_fix' }); } catch (eL) {}
        try { learnVoiceProductName(modal, cand, prev); } catch (eLp) {}
        viShowUndo([{ key: st.lastKey, prev: heard }], '🎤 “' + trimPreview(cand, 20) + '”로 고쳤어요');
        refreshFixNote(modal); renderFixChips(modal, null);
        return;
      }
      if (t.hasAttribute('data-vi-fix-prev')) {
        var en = (st.entries && st.entries[st.lastKey]) || {};
        if (f && en.prev != null) { applyVoiceFixValue(f, en.prev, { learn: false, highlight: false }); toast('↩️ 이전 값으로 되돌렸어요'); renderFixChips(modal, null); }
        return;
      }
      if (t.hasAttribute('data-vi-fix-clear')) {
        if (f) { applyVoiceFixValue(f, '', { learn: false, highlight: false }); toast('✕ 비웠어요 — 🎤 말로 다시 채워 보세요'); }
        return;
      }
      if (t.hasAttribute('data-vi-outlier-fix')) {
        var o = st.outlier; var of = o ? fieldByKey(fields, o.key) : null;
        if (of && o && o.suggestion) {
          var nv = (of.type === 'money') ? viComma(o.suggestion) : String(o.suggestion);
          applyVoiceFixValue(of, nv, { learn: false });
          viShowUndo([{ key: o.key, prev: o.valueStr }], '✅ ' + o.suggestionLabel + ' 바꿨어요');
          renderFixChips(modal, null);
        }
        return;
      }
      if (t.hasAttribute('data-vi-outlier-ok')) { toast('✅ 그대로 둘게요'); renderFixChips(modal, null); }
    } catch (e) {}
  }
  /** 말로 채운 결과 → 바뀐 칸 강조 + ↩️ 되돌리기 + 후보/이상치/이전 값 칩 + 제품명 학습 */
  function applyVoiceFixFeedback(modal, state, beforeVals) {
    var bar = modal.querySelector('[data-vi-fix-bar="1"]'); if (!bar) return null;
    lastFixModal = modal;
    var changed = [];
    (state.filled || []).forEach(function (x) {
      var f = x.field || fieldByKey(state.fields, x.key); if (!f) return;
      var prev = beforeVals ? beforeVals[x.key] : null; var cur = viGetFieldValue(f);
      if (prev != null && String(prev).trim() !== '' && String(prev).trim() !== String(cur).trim()) changed.push({ key: x.key, field: f, prev: String(prev), next: String(cur) });
      else if (cur && state.overwrite) markVoiceFixed(f);
    });
    changed.forEach(function (ch) { markVoiceFixed(ch.field); });
    var lastText = null;
    for (var i = (state.filled || []).length - 1; i >= 0; i--) { var x = state.filled[i]; var f = x.field || fieldByKey(state.fields, x.key); if (f && (f.type === 'text' || f.type === 'chips')) { lastText = { key: x.key, field: f, prev: beforeVals ? (beforeVals[x.key] || '') : '', next: viGetFieldValue(f) }; break; } }
    var cands = [];
    try {
      if (lastText && lastText.field.type === 'text' && lastText.next) cands = voiceNameCandidates(lastText.next);
      // 들린 원문 토막(예: "불당떡볶이")에서도 후보를 찾는다 — 자동 보정됐거나 뭉개진 발음이면 [불닭떡볶이] 1탭 칩
      if (state.voiceRaw) {
        String(state.voiceRaw).split(/\s+/).forEach(function (tk) {
          var cl = tk.replace(/[^가-힣A-Za-z0-9]/g, '');
          if (cl.length < 2 || !/[가-힣]/.test(cl) || /[0-9]/.test(cl)) return;
          if (/^(오늘|내일|모레|글피|어제|아침|점심|저녁|밤|오전|오후|매일|내년|올해|까지|원|개|냉장|냉동|상온|카드|현금)$/.test(cl)) return;
          try { voiceNameCandidates(cl).forEach(function (c) { if (cands.indexOf(c) < 0) cands.push(c); }); } catch (eCt) {}
        });
      }
      cands = cands.slice(0, 3);
    } catch (eC) { cands = []; }
    var outlier = null; try { outlier = detectVoiceOutlier(modal, state); } catch (eO) {}
    var entries = {}; (state.filled || []).forEach(function (x) { entries[x.key] = { prev: beforeVals ? (beforeVals[x.key] || '') : '', next: String(viGetFieldValue(x.field || fieldByKey(state.fields, x.key))) }; });
    var undoEntries = Object.keys(entries).map(function (k) { return { key: k, prev: entries[k].prev }; });
    var lastKey = lastText ? lastText.key : (changed[0] ? changed[0].key : (undoEntries[0] ? undoEntries[0].key : null));
    var info = { at: Date.now(), entries: entries, lastKey: lastKey, lastPrev: lastKey && entries[lastKey] ? entries[lastKey].prev : '', outlier: outlier, cands: cands, viaFix: !!state.viaFix, overwrite: !!state.overwrite };
    if (state.overwrite || state.viaFix || changed.length) { try { modal.__viFixDone = Date.now(); modal.__viFixedKeys = Object.assign({}, modal.__viFixedKeys || {}, Object.keys(entries).reduce(function (acc, k) { acc[k] = 1; return acc; }, {})); bar.setAttribute('data-vi-misread', '0'); } catch (eFd) {} }
    renderFixChips(modal, info);
    if (changed.length || undoEntries.length) {
      var msg = '🎤 ' + (changed.length || undoEntries.length) + '칸을 말한 값으로 고쳤어요';
      viShowUndo(undoEntries, msg);
    }
    try {
      if (lastText && lastText.next && lastText.field.type === 'text') {
        var kindV = state.kind || getModalKind(modal);
        var isNameField = /^(fNewName|fTitle|name|title)$/.test(lastText.key) || /품목|이름|제목|내용|사용처/.test(lastText.field.label || '');
        if (isNameField && (kindV === 'fridgeAdd' || kindV === 'fridgeEdit' || kindV === 'tx')) learnVoiceProductName(modal, lastText.next, lastText.prev);
      }
    } catch (eL) {}
    try { refreshFixNote(modal); } catch (eN) {}
    return info;
  }

  /* ---------------- 모달 열림/닫힘 감시 ---------------- */
  function syncManagedModals() {
    var modals = document.querySelectorAll(MANAGED_MODAL_SEL);
    for (var i = 0; i < modals.length; i++) {
      var m = modals[i];
      var open = m.classList.contains('open');
      if (open) {
        var justOpened = m.dataset.viWasOpen !== '1';
        m.dataset.viWasOpen = '1';
        var fields = [];
        try { fields = collectModalFields(m); } catch (e0) { fields = []; }
        var multi = fields.length >= 2;
        m.classList.toggle('vi-modal-multi', multi);
        if (multi) ensureModalMic(m); else removeModalMic(m);
        // 🎤 v2.0.11 (#32) — 직접 입력/직접 기록 포함 전 모달에 하단 sticky [🎤 말로 고치기] 바 + 정중한 안내 멘트
        if (fields.length >= 1) {
          try {
            ensureFixBar(m);
            if (justOpened) { m.__viFixState = null; delete m.__viFixDone; delete m.__viFixedKeys; renderFixChips(m, null); var b0 = m.querySelector('[data-vi-fix-bar="1"]'); if (b0) b0.setAttribute('data-vi-misread', '0'); }
            refreshFixNote(m);
          } catch (eFb1) {}
        }
        var sig = fields.map(function (f) { return f.key; }).join(',');
        if (m.__viFieldsSig && m.__viFieldsSig !== sig) { m.__viFillSnap = null; hideAskBar(m); }
        m.__viFieldsSig = sig;
      } else {
        if (m.dataset.viWasOpen === '1') {
          m.dataset.viWasOpen = '0';
          try { onManagedModalClosed(m); } catch (e1) {}
        }
        hideAskBar(m);
        if (m.__viFixDone || m.__viFixState) { try { delete m.__viFixDone; delete m.__viFixedKeys; renderFixChips(m, null); } catch (eFr) {} }
      }
    }
  }

  /* ---------------- 텍스트 매칭 도우미 ---------------- */
  function viMatchWord(text, kw, allowJosa) {
    var t = String(text || '');
    var k = viNorm(kw);
    if (!t || !k) return null;
    var parts = k.split(' ').map(viEscRe);
    var re = new RegExp(parts.join('\\s*'), 'gi');
    var m;
    while ((m = re.exec(t)) !== null) {
      var s = m.index, e = s + m[0].length;
      var before = s > 0 ? t.charAt(s - 1) : '';
      var after = t.slice(e);
      if (before && /[가-힣A-Za-z0-9]/.test(before)) continue;
      if (after && /^[가-힣A-Za-z0-9]/.test(after)) {
        if (!(allowJosa !== false && /^(?:이|가|은|는|을|를|의|에|께|꺼|거|요|님|씨|도|만|과|와|랑|이랑|하고|부터|까지|으로|로|에다|에는|에서)(?=$|[^가-힣])/.test(after))) continue;
      }
      return { start: s, end: e, text: m[0] };
    }
    return null;
  }
  function viMatchPatterns(text, patterns) {
    var t = String(text || '');
    for (var i = 0; i < patterns.length; i++) {
      var re = new RegExp('(?<![가-힣A-Za-z0-9])(?:' + patterns[i] + ')(?=$|[^가-힣A-Za-z0-9]|이|가|은|는|을|를|의|에|에는|에서|으로|로|도|만|과|와|랑|이랑|하고|부터|까지)', 'g');
      var m = re.exec(t);
      if (m) return { start: m.index, end: m.index + m[0].length, text: m[0] };
    }
    return null;
  }
  function viCut(state, start, end) {
    var t = state.remaining;
    state.remaining = (t.slice(0, start) + ' ' + t.slice(end)).replace(/\s+/g, ' ').trim();
  }
  function viCutSpans(state, spans) {
    spans = (spans || []).slice().sort(function (a, b) { return b[0] - a[0]; });
    for (var i = 0; i < spans.length; i++) viCut(state, spans[i][0], spans[i][1]);
  }
  function viCleanLeftover(s) {
    var t = viNorm(s);
    if (!t) return '';
    var FILL = /^(?:으로|로|에|에서|은|는|이|가|을|를|의|과|와|랑|이랑|하고|부터|까지|도|만|요|꺼|거|에다|에는|했어|했어요|했고|샀어|샀어요|썼어|썼어요|먹어|먹었어|결제|결제했어|결제했어요|사용|구매|이야|야|입니다|이에요|예요|해)$/;
    var toks = t.split(/\s+/).filter(function (tok) { return tok && !FILL.test(tok); });
    t = toks.join(' ').replace(/^[,.;:·/\-]+|[,.;:·/\-]+$/g, '').trim();
    return t;
  }

  /* ---------------- 날짜 · 금액 · 수량 추출 ---------------- */
  function viExtractDate(text, opts) {
    opts = opts || {};
    var t = String(text || '');
    var re = /(\d{4})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})|(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일|(오늘|어제|그제|그저께|내일|모레|글피)/g;
    var m;
    while ((m = re.exec(t)) !== null) {
      var y, mo, d, start = m.index, end = start + m[0].length;
      if (m[1]) { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
      else if (m[5]) { y = m[4] ? Number(m[4]) : new Date().getFullYear(); mo = Number(m[5]); d = Number(m[6]); }
      else {
        var off = { '오늘': 0, '어제': -1, '그제': -2, '그저께': -2, '내일': 1, '모레': 2, '글피': 3 }[m[7]];
        var dd = viToday0(); dd.setDate(dd.getDate() + off);
        y = dd.getFullYear(); mo = dd.getMonth() + 1; d = dd.getDate();
      }
      if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) continue;
      var dt = new Date(y, mo - 1, d);
      if (dt.getMonth() !== mo - 1 || dt.getDate() !== d) continue;
      if (opts.rollover && dt.getTime() < viToday0().getTime()) {
        y += 1; dt = new Date(y, mo - 1, d);
        if (dt.getMonth() !== mo - 1 || dt.getDate() !== d) continue;
      }
      var tail = t.slice(end);
      var tm = /^\s*(?:까지|까지는|전까지|안에)/.exec(tail);
      if (tm) end += tm[0].length;
      var raw = t.slice(start, end);
      return { iso: y + '-' + viPad2(mo) + '-' + viPad2(d), y: y, mo: mo, d: d, raw: raw, start: start, end: end, explicitYear: !!(m[1] || m[4]) };
    }
    return null;
  }
  function viExtractMoney(text, opts) {
    opts = opts || {};
    var t = String(text || '');
    var re = /(?<![\d,])(\d[\d,]*(?:\.\d+)?)\s*(만|천)?\s*원/g;
    var m = re.exec(t);
    while (m) {
      var n = Number(m[1].replace(/,/g, ''));
      if (isFinite(n)) {
        if (m[2] === '만') n *= 10000; else if (m[2] === '천') n *= 1000;
        return { value: Math.round(n), start: m.index, end: m.index + m[0].length, raw: m[0] };
      }
      m = re.exec(t);
    }
    if (opts.allowUnit !== false) {
      var re2 = /(?<![\d,])(\d[\d,]*(?:\.\d+)?)\s*(억|만|천)(?=$|\s|[^가-힣])/g;
      var m2 = re2.exec(t);
      if (m2) {
        var n2 = Number(m2[1].replace(/,/g, ''));
        if (isFinite(n2)) {
          if (m2[2] === '억') n2 *= 100000000; else if (m2[2] === '만') n2 *= 10000; else n2 *= 1000;
          return { value: Math.round(n2), start: m2.index, end: m2.index + m2[0].length, raw: m2[0] };
        }
      }
    }
    return null;
  }
  function viExtractMoneyAll(text) {
    var t = String(text || ''), out = [];
    var re = /(?<![\d,])(\d[\d,]*(?:\.\d+)?)\s*(만|천)?\s*원/g;
    var m;
    while ((m = re.exec(t)) !== null) {
      var n = Number(m[1].replace(/,/g, ''));
      if (!isFinite(n)) continue;
      if (m[2] === '만') n *= 10000; else if (m[2] === '천') n *= 1000;
      out.push({ value: Math.round(n), start: m.index, end: m.index + m[0].length, raw: m[0] });
    }
    return out;
  }
  var VI_QTY_UNITS = ['봉지', '묶음', '숟가락', '캡슐', '스푼', '박스', '세트', '켤레', '다발', '조각', '개입', '상자', '포기', '그릇', '마리', '인분', '송이', '뿌리', '킬로', '키로', '컵', '잔', '줄', '장', '단', '망', '판', '알', '봉', '팩', '병', '캔', '통', '모', '개', '롤', '근', '정', '포', '쪽'];
  var VI_QTY_UNIT_RE = '(?:' + VI_QTY_UNITS.slice().sort(function (a, b) { return b.length - a.length; }).join('|') + ')';
  function viExtractQuantity(text) {
    var t = String(text || '');
    var re = new RegExp('(?<![\\d,])(\\d+(?:\\.\\d+)?)\\s*(' + VI_QTY_UNIT_RE + ')(?=$|[^가-힣A-Za-z0-9]|은|는|이|가|을|를|도|만|씩|쯤|로|으로|랑|이랑|하고)', 'g');
    var m = re.exec(t);
    if (!m) return null;
    return { num: Number(m[1]), unit: m[2], start: m.index, end: m.index + m[0].length, raw: m[0] };
  }
  function viMatchNumber(text, pattern) {
    var re = new RegExp('(?<![\\d,])(?:' + pattern + ')', 'g');
    var m = re.exec(String(text || ''));
    if (!m) return null;
    var numStr = (m[0].match(/-?\d+(?:\.\d+)?/) || [''])[0];
    if (numStr === '') return null;
    return { value: numStr, start: m.index, end: m.index + m[0].length, raw: m[0] };
  }
  function viExtractKm(text) {
    var re = /(?<![\d,])(\d[\d,]*(?:\.\d+)?)\s*(만\s*)?(?:km|킬로미터|킬로|키로)(?=$|\s|[^가-힣A-Za-z])/gi;
    var m = re.exec(String(text || ''));
    if (!m) return null;
    var n = Number(m[1].replace(/,/g, ''));
    if (!isFinite(n)) return null;
    if (m[2]) n *= 10000;
    return { value: String(Math.round(n)), start: m.index, end: m.index + m[0].length, raw: m[0] };
  }
  function viExtractKg(text) {
    var re = /(?<![\d,])(\d+(?:\.\d+)?)\s*(?:kg|킬로그램|키로그램|킬로|키로)(?=$|\s|[^가-힣A-Za-z])/gi;
    var m = re.exec(String(text || ''));
    if (!m) return null;
    return { value: m[1], start: m.index, end: m.index + m[0].length, raw: m[0] };
  }

  /* ---------------- select 옵션 매칭 ---------------- */
  function viMatchSelect(field, text, aliasMap) {
    if (!field || field.type !== 'select' || !field.options) return null;
    var best = null;
    for (var i = 0; i < field.options.length; i++) {
      var o = field.options[i];
      var forms = [];
      if (o.label) {
        forms.push(o.label);
        o.label.split(/[·\/,|&\s]+/).forEach(function (tok) { if (tok.length >= 2) forms.push(tok); });
      }
      if (o.value && /[가-힣]/.test(o.value)) forms.push(o.value);
      var al = null;
      if (aliasMap) al = aliasMap[o.value] || aliasMap[o.label];
      if (al) al.forEach(function (w) { forms.push(w); });
      for (var j = 0; j < forms.length; j++) {
        var f = forms[j];
        if (!f) continue;
        var hit = viMatchWord(text, f, true);
        if (hit && (!best || String(f).length > best.form.length)) best = { value: o.value, label: o.label, form: String(f), start: hit.start, end: hit.end };
      }
    }
    return best;
  }

  /* ---------------- 약·영양제 ---------------- */
  var MED_HOUR_WORDS = { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10, '열한': 11, '열두': 12, '스물한': 21, '스물두': 22, '스물세': 23 };
  var MED_USAGE_WORDS = ['식사 후 30분', '식사 30분 후', '식사 후 1시간', '식사 직후', '식사직후', '식사 후 즉시', '식사 후 바로', '식후 30분 후', '식후 30분', '식후 1시간', '식후 즉시', '식후 즉각', '식후 바로', '식후 곧바로', '식전 30분', '식전 1시간', '식전 즉시', '식사 후', '식사 전', '매 식후', '매식후', '식후', '식전', '공복', '취침 전', '취침전', '자기 전', '자기전', '잠자기 전', '기상 직후', '기상직후', '기상 후', '출근 전', '출근전', '아침저녁', '아침·저녁', '아침 저녁', '아침 점심 저녁'];
  var MED_TOD_MAP = { '아침': '08:00', '점심': '12:00', '저녁': '19:00', '밤': '22:00', '오전': '09:00', '오후': '15:00', '새벽': '06:00' };

  function medOwnerAliases(ownerF) {
    var vals = (ownerF && ownerF.options ? ownerF.options : []).map(function (o) { return o.value; });
    function has(name) { return vals.indexOf(name) >= 0; }
    var a = {};
    var maleTarget = has('원준') ? '원준' : vals[0];
    var femaleTarget = has('은희') ? '은희' : (vals[1] || vals[0]);
    var commonTarget = has('공통') ? '공통' : (has('공동') ? '공동' : vals[vals.length - 1]);
    if (maleTarget) a[maleTarget] = ['아빠', '신랑', '남편'];
    if (femaleTarget) a[femaleTarget] = ['엄마', '와이프', '아내', '부인', '마누라'];
    if (commonTarget) a[commonTarget] = ['우리', '공통', '같이', '함께', '둘 다', '둘다', '공동'];
    return a;
  }
  function viParseHourToken(tok) {
    if (/^\d+$/.test(tok)) return Number(tok);
    return MED_HOUR_WORDS[tok] != null ? MED_HOUR_WORDS[tok] : null;
  }
  function viExtractMedTimes(text) {
    var t = String(text || '');
    var spans = [], times = [], day = '';
    var dayRe = /(?<![가-힣A-Za-z0-9])(평일|주중|토일|토요일\s*일요일|주말|매일매일|매일|날마다)(?=$|[^가-힣]|마다)/g;
    var m;
    while ((m = dayRe.exec(t)) !== null) {
      var raw = m[1].replace(/\s+/g, '');
      if (!day) day = (raw === '주중' || raw === '평일' ? '평일' : (/주말|토요일|토일/.test(raw) ? '토일' : '매일'));
      spans.push([m.index, m.index + m[0].length]);
    }
    var clockRe = /(?<![가-힣])(?:(오전|오후|아침|점심|저녁|밤|새벽)\s*)?(스물한|스물두|스물세|열한|열두|열|한|두|세|네|다섯|여섯|일곱|여덟|아홉|\d{1,2})\s*시(?:\s*(\d{1,2})\s*분?|\s*(반))?(?:\s*에)?/g;
    function overlaps(s, e) { for (var i = 0; i < spans.length; i++) if (s < spans[i][1] && e > spans[i][0]) return true; return false; }
    while ((m = clockRe.exec(t)) !== null) {
      var mer = m[1] || '';
      var h = viParseHourToken(m[2]);
      if (h == null) continue;
      var mi = m[3] ? Number(m[3]) : (m[4] ? 30 : 0);
      if (mer === '오후' || mer === '저녁') { if (h < 12) h += 12; }
      else if (mer === '밤') { if (h < 12) h += 12; else if (h === 12) h = 0; }
      else if (mer === '점심') { if (h <= 5) h += 12; }
      else if (mer === '아침' || mer === '오전' || mer === '새벽') { if (h === 12) h = 0; }
      if (h < 0 || h > 23 || mi < 0 || mi > 59) continue;
      if (overlaps(m.index, m.index + m[0].length)) continue;
      var hhmm = viPad2(h) + ':' + viPad2(mi);
      if (times.indexOf(hhmm) < 0) times.push(hhmm);
      spans.push([m.index, m.index + m[0].length]);
    }
    var todRe = /(?<![가-힣])(아침|점심|저녁|밤|오전|오후|새벽)(?![가-힣])/g;
    while ((m = todRe.exec(t)) !== null) {
      if (overlaps(m.index, m.index + m[0].length)) continue;
      var tv = MED_TOD_MAP[m[1]];
      if (tv && times.indexOf(tv) < 0) times.push(tv);
      spans.push([m.index, m.index + m[0].length]);
    }
    if (!day && !times.length) return null;
    var value = [day, times.join(' · ')].filter(Boolean).join(' ');
    return { value: value, day: day, times: times, spans: spans };
  }
  function viExtractMedUsage(text) {
    var t = String(text || '');
    var usageAlt = MED_USAGE_WORDS.slice().sort(function (a, b) { return b.length - a.length; }).map(function (w) { return viEscRe(w).replace(/ /g, '\\s*'); }).join('|');
    var re = new RegExp('(' + usageAlt + '|(?:1일|하루|매일)\\s*\\d{1,2}\\s*회|\\d{1,2}\\s*회|반\\s*(?:알|정|포|캡슐|스푼)|\\d+(?:\\.\\d+)?\\s*(?:알|정|포|캡슐|스푼|숟가락|방울|mL|ml|mg|g|그램))(?=$|[^가-힣A-Za-z]|에|는|은|도|만|씩|쯤|요|으로|로)', 'g');
    var toks = [], spans = [], m;
    while ((m = re.exec(t)) !== null) {
      var s = m.index, e = s + m[0].length;
      if (s > 0 && /[가-힣A-Za-z]/.test(t.charAt(s - 1))) continue;
      var tok = viNorm(m[0]);
      if (toks.indexOf(tok) < 0) toks.push(tok);
      spans.push([s, e]);
    }
    if (!toks.length) return null;
    return { value: toks.join(' '), spans: spans };
  }
  function viSyncMedTimeChips(modal, field, res) {
    try {
      var tokens = [];
      if (res.day) tokens.push(res.day);
      (res.times || []).forEach(function (x) { tokens.push(x); });
      var btns = modal.querySelectorAll('#hubEditFields [data-hef-tchip][data-hef-target="' + field.key + '"]');
      for (var i = 0; i < btns.length; i++) {
        var v = btns[i].getAttribute('data-hef-tchip');
        var on = tokens.indexOf(v) >= 0;
        btns[i].classList.toggle('active', on);
        btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    } catch (e) {}
  }
  function routeMed(state) {
    var byKey = keyMap(state.fields);
    var ownerF = byKey.owner, timesF = byKey.times, noteF = byKey.note, nameF = byKey.name;
    if (ownerF && ownerF.type === 'select') {
      var hit = viMatchSelect(ownerF, state.remaining, medOwnerAliases(ownerF));
      if (hit) { viCut(state, hit.start, hit.end); viRouteSet(state, ownerF, hit.value, { from: 'owner' }); }
    }
    if (timesF) {
      // 🛡️ 용법 낱말('식후 30분'·'식사 직후'·'공복'·'취침 전' …) 구간을 먼저 비워 두고 시간을 뽑는다
      //    → '식후 30분'의 '30분'이 복용 시간에 절대 섞이지 않는다 (예: “평일 8시 30분 식후 30분” → 08:30 / 식후 30분)
      var timesSrc = state.remaining;
      if (noteF) {
        var uPre = viExtractMedUsage(state.remaining);
        if (uPre && uPre.spans && uPre.spans.length) {
          var chArr = timesSrc.split('');
          uPre.spans.forEach(function (sp) { for (var ci = sp[0]; ci < sp[1] && ci < chArr.length; ci++) chArr[ci] = ' '; });
          timesSrc = chArr.join('');
        }
      }
      var tRes = viExtractMedTimes(timesSrc);
      if (tRes && tRes.value) {
        viCutSpans(state, tRes.spans);
        viRouteSet(state, timesF, tRes.value, { from: 'times' });
        viSyncMedTimeChips(state.modal, timesF, tRes);
      }
    }
    if (noteF) {
      // "식후1알" 처럼 붙어 말해도 나눌 수 있게 사용법 단어 뒤 숫자 앞에 공백 보정
      state.remaining = state.remaining.replace(/(식후|식전|공복|취침\s*전|기상\s*후|식사\s*후|식사\s*전)(?=\d)/g, '$1 ');
      var uRes = viExtractMedUsage(state.remaining);
      if (uRes && uRes.value) {
        viCutSpans(state, uRes.spans);
        viRouteSet(state, noteF, uRes.value, { from: 'usage' });
      }
    }
    state.primaryField = nameF || null;
  }

  /* ---------------- 냉장·식재료 · 팬트리 위치 사전 ---------------- */
  var FRIDGE_LOC_WORDS = [
    ['냉동\\s*문짝', 'freezer_door'], ['냉동\\s*문', 'freezer_door'],
    ['왼쪽\\s*문짝', 'fridge_door_l'], ['왼쪽\\s*문', 'fridge_door_l'], ['왼쪽\\s*도어', 'fridge_door_l'],
    ['오른쪽\\s*문짝', 'fridge_door_r'], ['오른쪽\\s*문', 'fridge_door_r'], ['오른쪽\\s*도어', 'fridge_door_r'],
    ['계란\\s*칸', 'fridge_egg'], ['계란\\s*[·]?\\s*멀티\\s*수납', 'fridge_egg'], ['멀티\\s*수납', 'fridge_egg'],
    ['김치\\s*상칸', 'kimchi_top'], ['김치\\s*중칸', 'kimchi_mid'], ['김치\\s*하칸', 'kimchi_bot'], ['김치\\s*왼칸', 'kimchi_l'], ['김치\\s*오른칸', 'kimchi_r'],
    ['김치\\s*냉장고', 'kimchi_top'], ['김치\\s*칸', 'kimchi_top'], ['김치', 'kimchi_top'],
    ['상단\\s*선반', 'fridge_shelf_top'], ['위\\s*칸', 'fridge_shelf_top'], ['위칸', 'fridge_shelf_top'], ['상단', 'fridge_shelf_top'], ['선반', 'fridge_shelf_top'],
    ['중단\\s*선반', 'fridge_shelf_mid'], ['가운데\\s*칸', 'fridge_shelf_mid'], ['가운데칸', 'fridge_shelf_mid'], ['중단', 'fridge_shelf_mid'], ['중간', 'fridge_shelf_mid'],
    ['야채\\s*칸', 'fridge_veg'], ['야채', 'fridge_veg'], ['신선\\s*실', 'fridge_veg'], ['신선\\s*칸', 'fridge_veg'], ['신선', 'fridge_veg'],
    ['아래\\s*칸', 'fridge_veg'], ['아래칸', 'fridge_veg'], ['하단', 'fridge_veg'],
    ['맞춤\\s*선반', 'custom_zone'], ['맞춤\\s*서랍', 'custom_zone'], ['맞춤', 'custom_zone'],
    ['홈바', 'fridge_door_r'],
    ['문\\s*쪽', 'fridge_door_r'], ['문쪽', 'fridge_door_r'], ['도어', 'fridge_door_r'], ['문짝', 'fridge_door_r'],
    ['서랍', 'custom_zone'],
    ['냉동실', 'freezer'], ['냉동고', 'freezer'], ['냉동칸', 'freezer'], ['냉동', 'freezer'],
    ['냉장실', 'fridge_veg'], ['냉장고', 'fridge_veg'], ['냉장칸', 'fridge_veg'], ['냉장', 'fridge_veg'],
    ['상온', 'room_temp'], ['실온', 'room_temp']
  ];
  var GENERAL_LOC_WORDS = ['다용도실', '세탁실', '베란다', '싱크대', '찬장', '현관', '욕실장', '욕실', '화장실', '안방', '거실', '창고', '팬트리\\s*\\d\\s*단', '팬트리\\s*[상중하]\\s*단', '팬트리', '선반', '서랍', '문쪽', '도어', '홈바', '위칸', '가운데칸', '아래칸', '주방', '신선실', '야채칸', '냉장실', '냉동실', '김치냉장고', '상온', '실온'];
  function viExtractFridgeLoc(text, locField) {
    var t = String(text || '');
    var hits = [];
    for (var i = 0; i < FRIDGE_LOC_WORDS.length; i++) {
      var pat = '(?<![가-힣A-Za-z0-9])(?:' + FRIDGE_LOC_WORDS[i][0] + ')(?=$|[^가-힣A-Za-z0-9]|에|에는|으로|로|쪽|칸)';
      var re = new RegExp(pat, 'g');
      var m = re.exec(t);
      if (m) hits.push({ slot: FRIDGE_LOC_WORDS[i][1], start: m.index, end: m.index + m[0].length, len: m[0].length, word: m[0] });
    }
    if (!hits.length) return null;
    // 가장 구체적인 칸(야채칸·위칸·문짝 등)을 먼저, '냉장고'·'냉동' 같은 뭉뚱그린 말은 뒤로
    var genericWords = { '냉장실': 1, '냉장고': 1, '냉장칸': 1, '냉장': 1, '냉동실': 1, '냉동고': 1, '냉동칸': 1, '냉동': 1, '상온': 1, '실온': 1 };
    hits.forEach(function (x) { x.generic = genericWords[x.word] ? 1 : 0; });
    hits.sort(function (a, b) { return (a.generic - b.generic) || (b.len - a.len) || (a.start - b.start); });
    var chosen = resolveFridgeSlot(locField, hits[0].slot);
    var spans = hits.map(function (h) { return [h.start, h.end]; });
    // 겹치는 구간은 정리
    spans.sort(function (a, b) { return b[0] - a[0]; });
    var clean = [];
    var lastStart = Infinity;
    for (var k = 0; k < spans.length; k++) { if (spans[k][1] <= lastStart) { clean.push(spans[k]); lastStart = spans[k][0]; } }
    return { value: chosen, spans: clean };
  }
  function resolveFridgeSlot(locField, slot) {
    if (!locField || !locField.options) return slot;
    var opts = locField.options;
    for (var i = 0; i < opts.length; i++) if (opts[i].value === slot) return slot;
    // 같은 뜻의 다른 칸 이름으로 대체 (예: 김치 칸 없음 → '맞춤'/'문' 등)
    var alias = { kimchi_top: /김치|맞춤/, kimchi_mid: /김치|맞춤/, kimchi_bot: /김치|맞춤/, kimchi_l: /김치|맞춤/, kimchi_r: /김치|맞춤/, fridge_door_r: /문/, fridge_door_l: /문/, custom_zone: /맞춤|선반|서랍/, fridge_egg: /계란|야채|하단/, fridge_shelf_mid: /선반|중단/, fridge_shelf_top: /선반|상단|위/, fridge_veg: /야채|하단|신선/, freezer_door: /문|냉동/, freezer: /냉동/, room_temp: /상온|실온/ }[slot];
    if (alias) { for (var j = 0; j < opts.length; j++) if (alias.test(opts[j].label || '') || alias.test(opts[j].value || '')) return opts[j].value; }
    return slot;
  }
  function viExtractGeneralLoc(text) {
    var t = String(text || '');
    var best = null;
    for (var i = 0; i < GENERAL_LOC_WORDS.length; i++) {
      var re = new RegExp('(?<![가-힣A-Za-z0-9])(?:' + GENERAL_LOC_WORDS[i] + ')(?=$|[^가-힣A-Za-z0-9]|에|에는|으로|로|쪽|칸)', 'g');
      var m = re.exec(t);
      if (m && (!best || m[0].length > best.len)) best = { text: viNorm(m[0]), start: m.index, end: m.index + m[0].length, len: m[0].length };
    }
    return best;
  }
  function viExtractExplicitMemo(text) {
    var t = String(text || '');
    var m = /(?:^|\s)메모\s*[:：]?\s*([\s\S]+)$/.exec(t);
    if (m && viNorm(m[1])) {
      var idx = t.indexOf('메모');
      return { value: viNorm(m[1]), start: idx, end: t.length };
    }
    var pm = /\(([^()]{1,30})\)/.exec(t);
    if (pm && viNorm(pm[1])) return { value: viNorm(pm[1]), start: pm.index, end: pm.index + pm[0].length };
    return null;
  }
  function routeFridge(state) {
    var byKey = keyMap(state.fields);
    var isAdd = state.kind === 'fridgeAdd';
    var locF = isAdd ? byKey.fNewLoc : byKey.loc;
    var expiryF = isAdd ? byKey.fNewExpiry : byKey.expiry;
    var qtyF = isAdd ? byKey.fNewQty : byKey.qty;
    var priceF = isAdd ? null : byKey.price;
    var noteF = isAdd ? byKey.fNewNote : byKey.note;
    var nameF = isAdd ? byKey.fNewName : byKey.name;
    if (locF) {
      var locHit = viExtractFridgeLoc(state.remaining, locF);
      if (locHit) { viCutSpans(state, locHit.spans); viRouteSet(state, locF, locHit.value, { from: 'loc' }); }
    }
    if (expiryF) {
      var dHit = viExtractDate(state.remaining, { rollover: true });
      if (dHit) {
        viCut(state, dHit.start, dHit.end);
        viRouteSet(state, expiryF, dHit.iso, { from: 'expiry' });
      }
      // “유통기한 12월 30일까지” 의 꼬리말은 품목명에 남기지 않는다
      state.remaining = state.remaining.replace(/(?:유통|소비)\s*기한(?:은|는|이|가)?/g, ' ').replace(/\s+/g, ' ').trim();
    }
    if (priceF) {
      var mHit = viExtractMoney(state.remaining);
      if (mHit) { viCut(state, mHit.start, mHit.end); viRouteSet(state, priceF, String(mHit.value), { from: 'price' }); }
    } else {
      // 🎤 v2.0.11 (#32) — 냉장고 추가에는 가격 칸이 없어도 "치즈볶이 1,500원"의 금액이 품목명에 섞이지 않게 떼어 메모로
      var mHitAdd = viExtractMoney(state.remaining);
      if (mHitAdd) { viCut(state, mHitAdd.start, mHitAdd.end); state.voicePrice = mHitAdd.value; }
    }
    if (qtyF) {
      var qHit = viExtractQuantity(state.remaining);
      if (qHit) { viCut(state, qHit.start, qHit.end); viRouteSet(state, qtyF, String(Math.max(1, Math.round(qHit.num))), { from: 'qty' }); }
    }
    if (noteF) {
      var memo = viExtractExplicitMemo(state.remaining);
      if (memo) { viCut(state, memo.start, memo.end); viRouteSet(state, noteF, memo.value, { from: 'memo' }); }
    }
    // 냉장 칸이 아닌 생활 위치 낱말(세탁실·싱크대 …)은 이름에 섞이지 않게 메모로
    if (isAdd && noteF && !(state.filled.some(function (x) { return x.key === noteF.key; }))) {
      var gLoc = viExtractGeneralLoc(state.remaining);
      if (gLoc) { viCut(state, gLoc.start, gLoc.end); viRouteSet(state, noteF, gLoc.text, { from: 'loc_word' }); }
    }
    // 🎤 v2.0.11 (#32) — 방금 뗀 금액은 메모에 "1,500원"으로 남긴다 (품목명은 깨끗하게)
    if (isAdd && noteF && state.voicePrice && !(state.filled.some(function (x) { return x.key === noteF.key; }))) {
      viRouteSet(state, noteF, viComma(state.voicePrice) + '원', { from: 'price_memo' });
    }
    state.primaryField = nameF || null;
  }
  function routePantry(state) {
    var byKey = keyMap(state.fields);
    var locF = byKey.loc, catF = byKey.cat, qtyF = byKey.qty, minF = byKey.minQty, noteF = byKey.note, nameF = byKey.name;
    if (locF && locF.type === 'text') {
      var gLoc = viExtractGeneralLoc(state.remaining);
      if (gLoc) {
        viCut(state, gLoc.start, gLoc.end);
        var val = gLoc.text;
        var cur = viNorm(locF.el.value || '');
        if (cur && viNormKey(cur).indexOf(viNormKey(val)) < 0) val = cur + ' ' + val;
        viRouteSet(state, locF, val, { from: 'loc' });
      }
    }
    if (catF && catF.type === 'select') {
      var cHit = viMatchSelect(catF, state.remaining, { kitchen: ['주방', '위생', '키친'], laundry: ['세탁', '청소', '세제'], bath: ['욕실', '생활', '화장지', '휴지'], food: ['비상식량', '식량', '음료', '라면', '통조림'], pet: ['반려', '고양이', '강아지', '펫'], etc: ['공구', '기타'] });
      if (cHit) { viCut(state, cHit.start, cHit.end); viRouteSet(state, catF, cHit.value, { from: 'cat' }); }
    }
    if (minF) {
      var mHit = viMatchNumber(state.remaining, '(?:부족|최소|기준)\\s*(?:수량\\s*)?(\\d{1,3})\\s*(?:개|통|묶음)');
      if (mHit) { viCut(state, mHit.start, mHit.end); viRouteSet(state, minF, mHit.value, { from: 'minQty' }); }
    }
    if (qtyF) {
      var qHit = viExtractQuantity(state.remaining);
      if (qHit) { viCut(state, qHit.start, qHit.end); viRouteSet(state, qtyF, String(Math.max(0, Math.round(qHit.num))), { from: 'qty' }); }
    }
    if (noteF) {
      var memo = viExtractExplicitMemo(state.remaining);
      if (memo) { viCut(state, memo.start, memo.end); viRouteSet(state, noteF, memo.value, { from: 'memo' }); }
    }
    state.primaryField = nameF || null;
  }

  /* ---------------- 가계부 추가 시트 ---------------- */
  var TX_METHOD_ALIASES = [
    [/신용/, ['신용\\s*카드', '카드']],
    [/체크/, ['체크\\s*카드', '체크']],
    [/지역/, ['지역\\s*화폐', '지역화폐', '여수\\s*페이', '사랑\\s*상품권', '온누리']],
    [/간편|페이/, ['간편\\s*결제', '간편결제', '카카오\\s*페이', '네이버\\s*페이', '토스\\s*페이', '삼성\\s*페이', '애플\\s*페이', '제로\\s*페이', '페이']],
    [/계좌/, ['계좌\\s*이체', '계좌이체', '계좌', '이체', '송금']],
    [/현금/, ['현금']]
  ];
  function txMethodAliasMap(field) {
    var map = {};
    (field.options || []).forEach(function (o) {
      for (var i = 0; i < TX_METHOD_ALIASES.length; i++) {
        if (TX_METHOD_ALIASES[i][0].test(o.value) || TX_METHOD_ALIASES[i][0].test(o.label)) { map[o.value] = TX_METHOD_ALIASES[i][1].slice(); break; }
      }
    });
    return map;
  }
  function routeTx(state) {
    var byKey = keyMap(state.fields);
    var titleF = byKey.fTitle, amountF = byKey.fAmount, methodF = byKey.fMethod, dateF = byKey.fDate, noteF = byKey.fNote, tagsF = byKey.fTags;

    // 고정비 / 변동 소비
    var fixedHit = viMatchPatterns(state.remaining, ['필수\\s*고정비', '고정\\s*지출', '고정\\s*비', '고정비', '변동\\s*소비', '변동\\s*지출', '변동\\s*비', '변동비', '변동']);
    if (fixedHit && document.getElementById('fixedToggleGroup') && document.getElementById('fixedToggleGroup').style.display !== 'none') {
      var isFixed = /고정/.test(fixedHit.text.replace(/\s+/g, ''));
      var fb = document.querySelector('#fixedToggleGroup .seg-btn[data-fixed="' + (isFixed ? 'true' : 'false') + '"]');
      if (fb) { fb.click(); viCut(state, fixedHit.start, fixedHit.end); }
    }
    // #태그
    var tags = [], tSpans = [], mm;
    var tagRe = /(?:^|\s)#([0-9A-Za-z가-힣_]{1,20})/g;
    while ((mm = tagRe.exec(state.remaining)) !== null) {
      var tg = mm[1];
      var st = mm.index + mm[0].indexOf('#');
      if (tags.indexOf(tg) < 0) tags.push(tg);
      tSpans.push([st, st + 1 + tg.length]);
    }
    if (tags.length && tagsF) {
      viCutSpans(state, tSpans);
      var curTags = String(tagsF.el.value || '').split(/\s+/).filter(Boolean);
      tags.forEach(function (x) { var tkn = '#' + x; if (curTags.indexOf(tkn) < 0) curTags.push(tkn); });
      viRouteSet(state, tagsF, curTags.join(' '), { from: 'tags' });
    }
    // 할부 개월 · 월 납부액 · 일시불 · 무이자
    var instSel = document.getElementById('fInst');
    var instMonths = 0, monthly = 0, noInterest = false;
    var im = viMatchPatterns(state.remaining, ['(\\d{1,3})\\s*개월(?:\\s*(?:무이자\\s*)?할부)?', '할부\\s*(\\d{1,3})\\s*(?:개월|회)']);
    if (im) {
      var numStr = (im.text.match(/\d{1,3}/) || [''])[0];
      var nInst = Number(numStr);
      if (nInst >= 1 && nInst <= 120) { instMonths = nInst; viCut(state, im.start, im.end); }
    }
    var mon = viMatchPatterns(state.remaining, ['(?:매\\s*달|월)\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*원']);
    if (mon) {
      var mn = Number((mon.text.match(/[\d,]+/) || ['0'])[0].replace(/,/g, ''));
      if (isFinite(mn) && mn > 0) { monthly = Math.round(mn); viCut(state, mon.start, mon.end); }
    }
    var il = viMatchPatterns(state.remaining, ['일시불']);
    if (il) { if (!instMonths) instMonths = 1; viCut(state, il.start, il.end); }
    var noInt = viMatchPatterns(state.remaining, ['무이자']);
    if (noInt) { noInterest = true; viCut(state, noInt.start, noInt.end); }
    var hal = viMatchPatterns(state.remaining, ['할부']);
    if (hal) viCut(state, hal.start, hal.end);

    // 금액 (원)
    var money = viExtractMoney(state.remaining);
    var amountVal = 0;
    if (money) { amountVal = money.value; viCut(state, money.start, money.end); }
    if (!amountVal && monthly > 0 && instMonths >= 1) amountVal = monthly * Math.max(1, instMonths);

    // 결제 방식
    if (methodF && methodF.type === 'select') {
      var mHit = viMatchSelect(methodF, state.remaining, txMethodAliasMap(methodF));
      if (mHit) { viCut(state, mHit.start, mHit.end); viRouteSet(state, methodF, mHit.value, { from: 'method' }); }
    }
    // 날짜
    if (dateF) {
      var dHit = viExtractDate(state.remaining, {});
      if (dHit) { viCut(state, dHit.start, dHit.end); viRouteSet(state, dateF, dHit.iso, { from: 'date' }); }
    }
    // 금액 반영
    if (amountVal > 0 && amountF) viRouteSet(state, amountF, String(amountVal), { from: 'amount' });
    // 🎤 v2.0.11 (#32) — 수량("치즈볶이 2개")은 가계부 시트에 칸이 없어 메모에 남긴다 (내용/사용처에 섞이지 않게)
    if (noteF) {
      var qHit = viMatchPatterns(state.remaining, ['(\\d{1,3}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\\s*(개|입|봉|팩|병|캔|박스|모)(?![가-힣])']);
      if (qHit) {
        var qNumTxt = (qHit.text.match(/\d{1,3}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열/) || [''])[0];
        var qn = parseSpokenNumber(qNumTxt, false); var qu = (qHit.text.match(/(개|입|봉|팩|병|캔|박스|모)/) || [''])[0];
        if (qn > 0 && qu) {
          viCut(state, qHit.start, qHit.end);
          var qtyTxt = '수량 ' + qn + qu;
          var curN0 = String(noteF.el.value || '').trim();
          if (curN0.indexOf(qtyTxt) < 0) viRouteSet(state, noteF, curN0 ? (curN0 + ' · ' + qtyTxt) : qtyTxt, { from: 'qty' });
        }
      }
    }
    // 할부 반영 (#fInst + 할부 버튼 동기화)
    if (instSel && instMonths >= 2) {
      instSel.value = String(Math.min(120, instMonths));
      instSel.disabled = false;
      try { instSel.dispatchEvent(new Event('change', { bubbles: true })); } catch (e1) {}
      state.filled.push({ key: 'fInst', label: '할부', value: instMonths + '개월', field: { key: 'fInst', label: '할부', type: 'months', el: instSel }, from: 'installment' });
      viFlashField({ type: 'months', el: document.getElementById('fInstBtn') || instSel });
      if (window.WooriTxUtil && typeof window.WooriTxUtil.installmentPlan === 'function') {
        try {
          var totNow = parseCommaNum(amountF ? amountF.el.value : '');
          if (totNow > 0) { var plan = window.WooriTxUtil.installmentPlan(totNow, instMonths, 0); if (plan && plan.monthly) { var btnTxt = document.getElementById('fInstBtnText'); if (btnTxt) btnTxt.textContent = '🔁 ' + instMonths + '개월 할부 · 월 ' + viComma(plan.monthly) + '원'; } }
        } catch (e2) {}
      }
    }
    if (noInterest && document.getElementById('fInstFree')) {
      var fc = document.getElementById('fInstFree');
      fc.checked = true;
      try { fc.dispatchEvent(new Event('change', { bubbles: true })); } catch (e3) {}
    }
    state.primaryField = titleF || null;
  }

  /* ---------------- 기타 openHubEditModal 공용 ---------------- */
  function viNumHint(f) {
    var l = (f.rawLabel || '') + ' ' + (f.label || '');
    if (f.type === 'money') return 'money';
    if (/km|키로|주행거리/i.test(l)) return 'km';
    if (/kg|몸무게|체중|무게/i.test(l)) return 'kg';
    if (/[\(（]일(?:\s|[·.)]|$)|주기\s*\(일/.test(l)) return 'days';
    if (/개월/.test(l)) return 'months';
    if (/%/.test(l)) return 'pct';
    if (/출생\s*연도|연도|년생/.test(l)) return 'year';
    if (/수량|개수|\(개/.test(l)) return 'count';
    if (/회|번|차수/.test(l)) return 'times';
    return 'number';
  }
  function viSelectAliases(f) {
    return null;
  }
  function routeGeneric(state) {
    var fields = state.fields;
    var byKey = keyMap(fields);

    // 경조사 — 축의금/부의금/조의금 → 보낸 금액 (받은 … 이면 받은 금액)
    var giftHit = viMatchPatterns(state.remaining, ['축의\\s*금', '부의\\s*금', '조의\\s*금', '축의', '조의', '부조']);
    if (giftHit) {
      var dirF = null;
      for (var di0 = 0; di0 < fields.length; di0++) {
        var ff = fields[di0];
        if (ff.type === 'select' && ff.options && ff.options.some(function (o) { return o.value === 'sent' || o.value === 'recv'; })) { dirF = ff; break; }
      }
      if (dirF) {
        var near = state.remaining.slice(Math.max(0, giftHit.start - 10), giftHit.start) + ' ' + state.remaining.slice(giftHit.end, giftHit.end + 6);
        var isRecv = /받/.test(near);
        if (!state.filled.some(function (x) { return x.key === dirF.key; })) viRouteSet(state, dirF, isRecv ? 'recv' : 'sent', { from: 'gift_dir' });
      }
      viCut(state, giftHit.start, giftHit.end);
    }
    // 생신 호칭 — 어머니/아버지/장인/장모/친구/동료 …
    var roleF = null;
    for (var ri = 0; ri < fields.length; ri++) {
      if (fields[ri].type === 'text' && /호칭|관계/.test(fields[ri].label)) { roleF = fields[ri]; break; }
    }
    if (roleF) {
      var rel = viMatchPatterns(state.remaining, ['어머니', '아버지', '어머님', '아버님', '장인\\s*어른', '장인', '장모\\s*님', '장모', '친구', '동료', '형', '누나', '언니', '오빠', '동생', '시어머니', '시아버지', '할머니', '할아버지']);
      if (rel) { viCut(state, rel.start, rel.end); viRouteSet(state, roleF, rel.text, { from: 'role' }); }
    }

    // 메모 … · 내용 낱말(병원·보증보험·임대인 등)은 제 이름 칸으로 먼저
    var noteF = null, hospitalF = null, insF = null, landlordF = null;
    for (var tf0 = 0; tf0 < fields.length; tf0++) {
      var tf = fields[tf0];
      if (tf.type !== 'text') continue;
      if (!noteF && (tf.key === 'note' || /메모/.test(tf.label))) noteF = tf;
      if (!hospitalF && /병원/.test(tf.label)) hospitalF = tf;
      if (!insF && /보증\s*보험/.test(tf.label)) insF = tf;
      if (!landlordF && /임대인|집주인/.test(tf.label)) landlordF = tf;
    }
    function hasFilled(k) { return state.filled.some(function (x) { return x.key === k; }); }
    if (noteF && !hasFilled(noteF.key)) {
      var memoHit = viExtractExplicitMemo(state.remaining);
      if (memoHit) { viCut(state, memoHit.start, memoHit.end); viRouteSet(state, noteF, memoHit.value, { from: 'memo' }); }
    }
    if (hospitalF && !hasFilled(hospitalF.key)) {
      var hospHit = viMatchPatterns(state.remaining, ['동물\s*병원', '병원']);
      if (hospHit) { viCut(state, hospHit.start, hospHit.end); viRouteSet(state, hospitalF, hospHit.text, { from: 'content' }); }
    }
    if (insF && !hasFilled(insF.key)) {
      var insHit = viMatchPatterns(state.remaining, ['보증\s*보험']);
      if (insHit) { viCut(state, insHit.start, insHit.end); viRouteSet(state, insF, insHit.text, { from: 'content' }); }
    }
    if (landlordF && !hasFilled(landlordF.key)) {
      var landHit = viMatchPatterns(state.remaining, ['임대인', '집주인']);
      if (landHit) { viCut(state, landHit.start, landHit.end); viRouteSet(state, landlordF, landHit.text, { from: 'content' }); }
    }

    // select 옵션 매칭 (최대 3회)
    for (var pass = 0; pass < 3; pass++) {
      var changed = false;
      for (var i = 0; i < fields.length; i++) {
        var f = fields[i];
        if (f.type !== 'select') continue;
        if (state.filled.some(function (x) { return x.key === f.key; })) continue;
        var m = viMatchSelect(f, state.remaining, viSelectAliases(f));
        if (m) { viCut(state, m.start, m.end); viRouteSet(state, f, m.value, { from: 'select' }); changed = true; break; }
      }
      if (!changed) break;
    }

    // 날짜 칸 (앞에서부터 차례대로)
    for (var d = 0; d < fields.length; d++) {
      var df = fields[d];
      if (df.type !== 'date') continue;
      if (state.filled.some(function (x) { return x.key === df.key; })) continue;
      var dHit = viExtractDate(state.remaining, {});
      if (!dHit) break;
      var dVal = viFormatDateForField(df, dHit);
      viCut(state, dHit.start, dHit.end);
      viRouteSet(state, df, dVal, { from: 'date' });
      // “1962년 음력 8월 15일” → 생일(MM-DD) 은 08-15, 출생연도 칸에는 1962
      if (viDateFormatKind(df) === 'monthday' && dHit.explicitYear) {
        for (var yi = 0; yi < fields.length; yi++) {
          var yf = fields[yi];
          if ((yf.type === 'number' || yf.type === 'money') && viNumHint(yf) === 'year' && !state.filled.some(function (x) { return x.key === yf.key; })) {
            viRouteSet(state, yf, String(dHit.y), { from: 'year' });
            break;
          }
        }
      }
    }

    // 금액 칸 — 라벨 키워드가 금액 앞에 있으면 그 칸으로 먼저
    var moneyFields = fields.filter(function (f) { return f.type === 'money'; });
    if (moneyFields.length) {
      var tokens = viExtractMoneyAll(state.remaining);
      var usedTokens = [];
      moneyFields.forEach(function (mf) {
        if (state.filled.some(function (x) { return x.key === mf.key; })) return;
        var core = viNorm((mf.rawLabel || '').replace(/\(.*$/, ''));
        var kws = core.split(/\s+/).filter(function (w) { return w.length >= 2 && !/금액|예정|현재|올해|월별|기본|자주|실제|수동|선택|평균/.test(w); });
        for (var ti = 0; ti < tokens.length; ti++) {
          if (usedTokens.indexOf(ti) >= 0) continue;
          var before = state.remaining.slice(Math.max(0, tokens[ti].start - 12), tokens[ti].start);
          var hitKw = false;
          for (var ki = 0; ki < kws.length; ki++) { if (before.indexOf(kws[ki]) >= 0 || core === kws[ki]) { hitKw = true; break; } }
          if (hitKw) { usedTokens.push(ti); viCut(state, tokens[ti].start, tokens[ti].end); viRouteSet(state, mf, String(tokens[ti].value), { from: 'money_kw' }); break; }
        }
      });
      // 남은 금액 토큰 → 남은 금액 칸에 순서대로
      moneyFields.forEach(function (mf) {
        if (state.filled.some(function (x) { return x.key === mf.key; })) return;
        var tk = viExtractMoney(state.remaining);
        if (!tk) return;
        viCut(state, tk.start, tk.end);
        viRouteSet(state, mf, String(tk.value), { from: 'money' });
      });
    }

    // 숫자 칸 — 라벨 단서(km·kg·개월·일·%·년·수량·회)
    for (var ni = 0; ni < fields.length; ni++) {
      var nf = fields[ni];
      if (nf.type !== 'number' && nf.type !== 'money') continue;
      if (nf.type === 'money') continue;   // 금액은 위에서 처리
      if (state.filled.some(function (x) { return x.key === nf.key; })) continue;
      var hint = viNumHint(nf);
      var hit = null;
      if (hint === 'km') hit = viExtractKm(state.remaining);
      else if (hint === 'kg') hit = viExtractKg(state.remaining);
      else if (hint === 'months') hit = viMatchNumber(state.remaining, '(\\d{1,3})\\s*개월');
      else if (hint === 'days') hit = viMatchNumber(state.remaining, '(\\d{1,3})\\s*일(?![가-힣])');
      else if (hint === 'pct') hit = viMatchNumber(state.remaining, '(\\d+(?:\\.\\d+)?)\\s*%');
      else if (hint === 'year') hit = viMatchNumber(state.remaining, '((?:19|20)\\d{2})\\s*년?(?!\\d)');
      else if (hint === 'count') { var q = viExtractQuantity(state.remaining); if (q) hit = { value: String(q.num), start: q.start, end: q.end }; }
      else if (hint === 'times') hit = viMatchNumber(state.remaining, '(\\d{1,3})\\s*(?:회|번|차)');
      else hit = viMatchNumber(state.remaining, '(\\d+(?:\\.\\d+)?)');
      if (hit) { viCut(state, hit.start, hit.end); viRouteSet(state, nf, String(hit.value), { from: 'number' }); }
    }

    state.primaryField = viPickPrimary(fields);
  }
  function viPickPrimary(fields) {
    var prefKeys = ['name', 'title', 'item', 'content', 'subject', 'role'];
    for (var i = 0; i < prefKeys.length; i++) {
      for (var j = 0; j < fields.length; j++) if (fields[j].key === prefKeys[i] && fields[j].type === 'text') return fields[j];
    }
    var re = /이름|내용|제목|품목|항목|대상|호칭|내역/;
    for (var k = 0; k < fields.length; k++) if (fields[k].type === 'text' && re.test(fields[k].label)) return fields[k];
    for (var m = 0; m < fields.length; m++) if (fields[m].type === 'text') return fields[m];
    return null;
  }

  /* ---------------- 값 반영 도우미 ---------------- */
  function viRouteSet(state, field, value, meta) {
    if (!field || value == null) return false;
    var v = viNorm(value);
    if (!v) return false;
    if (field.type === 'money') {
      var num = Number(String(v).replace(/[^0-9.]/g, ''));
      if (!isFinite(num) || num <= 0) return false;
      v = viComma(Math.round(num));
    } else if (field.type === 'number') {
      var n2 = String(v).replace(/[^0-9.\-]/g, '');
      if (n2 === '') return false;
      v = n2;
    }
    if (field.type === 'select') {
      var okOpt = false;
      (field.options || []).forEach(function (o) { if (String(o.value) === String(v)) okOpt = true; });
      if (!okOpt) return false;
    }
    viSetFieldValue(field, v);
    viFlashField(field);
    var disp = v;
    if (field.type === 'money') disp = viComma(Math.round(Number(String(v).replace(/[^0-9.]/g, '')))) + '원';
    state.filled.push({ key: field.key, label: field.label, value: disp, field: field, type: field.type, from: (meta && meta.from) || '' });
    return true;
  }
  function viFillByTypeFromText(state, f, text) {
    try {
      if (!f) return false;
      if (f.type === 'text') return viRouteSet(state, f, text, { from: 'typed' });
      if (f.type === 'date') {
        var d = viExtractDate(text, {});
        if (d) return viRouteSet(state, f, viFormatDateForField(f, d), { from: 'typed' });
        var fmt = formatForField(f.el, text);
        if (fmt && fmt.value) return viRouteSet(state, f, fmt.value, { from: 'typed' });
        return false;
      }
      if (f.type === 'time') {
        var tm = timeFromText(text);
        if (!tm) { var mt = viExtractMedTimes(text); if (mt && mt.times && mt.times.length) tm = mt.times[0]; }
        if (!tm) return false;
        return viRouteSet(state, f, tm, { from: 'typed' });
      }
      if (f.type === 'number' || f.type === 'money') {
        var num = parseSpokenNumber(text, /무게|kg/i.test(f.rawLabel || ''));
        if (!num) { var mm2 = viExtractMoney(text); if (mm2) num = String(mm2.value); }
        if (!num) return false;
        return viRouteSet(state, f, num, { from: 'typed' });
      }
      if (f.type === 'select') {
        var m = viMatchSelect(f, text);
        if (!m) return false;
        return viRouteSet(state, f, m.value, { from: 'typed' });
      }
      if (f.type === 'chips') {
        var opts = f.options || [], best = null;
        for (var i = 0; i < opts.length; i++) {
          if (viNormKey(opts[i].label) === viNormKey(text) || viNormKey(opts[i].value) === viNormKey(text) || (opts[i].label && viMatchWord(text, opts[i].label))) { best = opts[i].value; break; }
        }
        if (best == null) return false;
        return viRouteSet(state, f, best, { from: 'typed' });
      }
      return viRouteSet(state, f, text, { from: 'typed' });
    } catch (e) { return false; }
  }

  /* ---------------- 칸 분배 학습 (field_route) ---------------- */
  function applyLearnedFieldRoutes(state) {
    var R = window.WooriAILearningRules;
    if (!R || typeof R.findFieldRoutes !== 'function') return;
    var hits = [];
    try { hits = R.findFieldRoutes(state.remaining) || []; } catch (e) { hits = []; }
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      var f = fieldByKey(state.fields, h.targetKey);
      if (!f) continue;
      var val = null;
      if (f.type === 'select') {
        var m = viMatchSelect(f, state.remaining);
        if (m) val = m.value;
        if (val == null) {
          for (var k = 0; k < (f.options || []).length; k++) {
            if (viNormKey(f.options[k].value || f.options[k].label) === viNormKey(h.keyword)) { val = f.options[k].value; break; }
          }
        }
      } else if (f.type === 'chips') {
        for (var c = 0; c < (f.options || []).length; c++) {
          if (viNormKey(f.options[c].value || f.options[c].label) === viNormKey(h.keyword) || viNormKey(f.options[c].label).indexOf(viNormKey(h.keyword)) >= 0) { val = f.options[c].value; break; }
        }
        if (val == null) val = h.keyword;
      } else if (f.type === 'number' || f.type === 'money') {
        var n = parseSpokenNumber(h.keyword, false); val = n || null;
      } else if (f.type === 'date') {
        var dHit = viExtractDate(state.remaining, {}); val = dHit ? dHit.iso : null;
      } else {
        val = h.keyword;
      }
      if (val == null || String(val) === '') continue;
      if (!viRouteSet(state, f, String(val), { from: 'learned', keyword: h.keyword })) continue;
      var sp = viMatchWord(state.remaining, h.text || h.keyword, true);
      if (sp) viCut(state, sp.start, sp.end);
    }
  }
  function viOnAskPick(modal, key, text) {
    var fields = collectModalFields(modal);
    var f = fieldByKey(fields, key);
    if (!f) return false;
    hideAskBar(modal);
    var st = { modal: modal, kind: getModalKind(modal), fields: fields, filled: [], remaining: text, orig: text };
    var ok = viFillByTypeFromText(st, f, text);
    if (!ok) { toast('🎤 ‘' + trimPreview(text, 16) + '’을 ' + f.label + ' 칸에 넣지 못했어요'); return false; }
    var R = window.WooriAILearningRules;
    var saved = (R && typeof R.saveFieldRouteRule === 'function') ? R.saveFieldRouteRule(text, f.key, { targetLabel: f.label, source: 'ask_choice' }) : null;
    if (saved) toast('🧠 학습했어요: “' + trimPreview(text, 16) + '” → ' + f.label);
    else toast('🎤 빈 칸(' + f.label + ')에 입력했어요');
    try {
      if (!modal.__viFillSnap) modal.__viFillSnap = { at: Date.now(), kind: st.kind, entries: [], emptyBefore: [], fillKeys: [] };
      modal.__viFillSnap.entries.push({ key: f.key, label: f.label, value: String(viGetFieldValue(f)), isText: f.type === 'text' });
      if (modal.__viFillSnap.fillKeys.indexOf(f.key) < 0) modal.__viFillSnap.fillKeys.push(f.key);
    } catch (e) {}
    return true;
  }
  function viDetectMovedFills(modal) {
    var snap = modal.__viFillSnap;
    if (!snap || !snap.entries || !snap.entries.length) return null;
    if (Date.now() - snap.at > 30 * 60 * 1000) return null;
    var fields = collectModalFields(modal);
    var moves = [];
    snap.entries.forEach(function (en) {
      if (en.isText === false) return;
      var ek = viNormKey(en.value);
      if (!ek || ek.length < 2) return;
      var src = fieldByKey(fields, en.key);
      var srcVal = src ? viGetFieldValue(src) : '';
      if (viNormKey(srcVal) === ek) return;         // 아직 제자리에 그대로
      for (var i = 0; i < fields.length; i++) {
        var f = fields[i];
        if (f.key === en.key || f.type !== 'text') continue;
        var vk = viNormKey(viGetFieldValue(f));
        if (!vk || vk.length < 2) continue;
        if (vk.indexOf(ek) < 0 && ek.indexOf(vk) < 0) continue;
        var wasEmpty = (snap.emptyBefore || []).indexOf(f.key) >= 0;
        var wasFilledByVoice = (snap.fillKeys || []).indexOf(f.key) >= 0;
        if (!wasEmpty && wasFilledByVoice) continue;
        if (srcVal && viNormKey(srcVal).indexOf(ek) >= 0) continue;
        moves.push({ keyword: en.value, targetKey: f.key, targetLabel: f.label });
        break;
      }
    });
    return moves.length ? moves : null;
  }
  function onManagedClickCapture(ev) {
    try {
      var t = ev.target;
      if (!t || !t.closest) return;
      var btn = t.closest('button');
      if (!btn) {
        var bd = t.closest(MANAGED_MODAL_SEL);
        if (bd && t === bd) { bd.__viSaveClicked = 0; bd.__viMovedLearn = null; }
        return;
      }
      var modal = btn.closest(MANAGED_MODAL_SEL);
      if (!modal) return;
      var id = String(btn.id || '');
      var txt = viNorm(btn.textContent || '');
      var isSave = /^save/i.test(id) || (/저장|추가하기|등록하기|적용/.test(txt) && !/취소|닫기|삭제|빼기/.test(txt));
      if (isSave) {
        modal.__viSaveClicked = Date.now();
        try { modal.__viMovedLearn = viDetectMovedFills(modal); } catch (e) {}
      } else {
        modal.__viSaveClicked = 0;
        modal.__viMovedLearn = null;
      }
    } catch (e2) {}
  }
  function onManagedModalClosed(m) {
    hideAskBar(m);
    var pending = m.__viMovedLearn;
    var saveAt = Number(m.__viSaveClicked || 0);
    m.__viSaveClicked = 0;
    m.__viMovedLearn = null;
    m.__viFillSnap = null;
    if (!pending || !pending.length || !saveAt || (Date.now() - saveAt > 10 * 60 * 1000)) return;
    var R = window.WooriAILearningRules;
    if (!R || typeof R.saveFieldRouteRule !== 'function') return;
    var lines = [];
    pending.forEach(function (mv) {
      var saved = R.saveFieldRouteRule(mv.keyword, mv.targetKey, { targetLabel: mv.targetLabel, source: 'voice_move' });
      if (saved) lines.push('🧠 학습했어요: “' + trimPreview(mv.keyword, 16) + '” → ' + mv.targetLabel);
    });
    if (lines.length) setTimeout(function () { toast(lines.join(' · ')); }, 420);
  }

  /* ---------------- 통합 마이크 결과 → 자동 분배 ---------------- */
  function smartFillModalFields(modal, rawText, opts) {
    if (!modal) return null;
    opts = opts || {};
    var text = viNorm(rawText);
    if (!text) return null;
    hideAskBar(modal);
    var kind = getModalKind(modal);
    var fields = collectModalFields(modal);
    if (!fields.length) { toast('🎙️ 채울 입력 칸이 없어요'); return null; }
    // 🎤 v2.0.11 (#32) — 덮어쓰기 세션([🎤 말로 고치기] 또는 외계어/저신뢰 값) 판정 + 바뀐 칸 추적용 이전 값 스냅샷
    var overwrite = !!opts.overwrite;
    var beforeVals = {};
    fields.forEach(function (f) { beforeVals[f.key] = viGetFieldValue(f); });
    if (!overwrite) {
      try {
        for (var oi = 0; oi < fields.length; oi++) {
          var of0 = fields[oi];
          if (of0.type === 'text' && looksMisreadValue(beforeVals[of0.key])) { overwrite = true; break; }
        }
      } catch (eOv) {}
    }
    // 문장 전체 손질 — 금액·수량·말 표기 (이미 pickBestSpeechCandidate 에서 postProcessSpeech 를 거쳤지만 직접 호출에도 대비)
    var proc = text;
    try { proc = postProcessSpeech(text) || text; } catch (e0) { proc = text; }
    var state = {
      modal: modal, kind: kind, fields: fields, filled: [], remaining: proc, orig: proc, voiceRaw: text, voiceProc: proc,
      emptyBeforeKeys: fields.filter(viIsFieldEmpty).map(function (f) { return f.key; }),
      primaryField: null, blankAuto: null, asked: false,
      overwrite: overwrite, viaFix: !!opts.viaFix, beforeVals: beforeVals
    };
    try { applyLearnedFieldRoutes(state); } catch (e1) {}
    try {
      if (kind === 'med') routeMed(state);
      else if (kind === 'fridgeAdd' || kind === 'fridgeEdit') routeFridge(state);
      else if (kind === 'pantry') routePantry(state);
      else if (kind === 'tx') routeTx(state);
      else routeGeneric(state);
    } catch (e2) {}
    viFinalizeModalFill(state);
    // 🎤 v2.0.11 (#32) — 바뀐 칸 테두리 강조 · ↩️ 되돌리기 · 발음 후보/이상치/이전 값 칩 · 말로 고친 제품명 즉시 학습
    var fixInfo = null;
    try { fixInfo = applyVoiceFixFeedback(modal, state, beforeVals); } catch (eFixFb) {}
    // 칸 이동 학습용 스냅샷 (통합 마이크가 채운 내용)
    try {
      if (state.filled.length) {
        modal.__viFillSnap = {
          at: Date.now(), kind: kind,
          entries: state.filled.map(function (x) { return { key: x.key, label: x.label, value: x.value, isText: x.type === 'text' }; }),
          emptyBefore: state.emptyBeforeKeys, fillKeys: state.filled.map(function (x) { return x.key; })
        };
      }
    } catch (e3) {}
    return { kind: kind, filled: state.filled.map(function (x) { return { key: x.key, label: x.label, value: x.value }; }), remaining: state.remaining, asked: state.asked, blankAuto: state.blankAuto ? state.blankAuto.key : null, overwrite: overwrite, viaFix: !!opts.viaFix, fix: fixInfo };
  }
  function viFinalizeModalFill(state) {
    var modal = state.modal;
    var text = viCleanLeftover(state.remaining);
    state.remaining = text;
    var primary = state.primaryField;
    // 🎤 v2.0.11 (#32) — [🎤 말로 고치기](overwrite) 세션이면 이미 채워진 대표 글자 칸(외계어·오인식 포함)도 즉시 새 값으로 덮어쓴다
    var primaryOverwritable = !!(state.overwrite && primary && primary.type === 'text' && !state.filled.some(function (x) { return x.key === primary.key; }));
    if (text && primary && primary.type === 'text' && (viIsFieldEmpty(primary) || primaryOverwritable) && !state.filled.some(function (x) { return x.key === primary.key; })) {
      viRouteSet(state, primary, text, { from: primaryOverwritable ? 'overwrite' : 'primary' });
      text = '';
      state.remaining = '';
    }
    if (!text) { viShowFillToast(state); return state; }
    // 남은 말이 있는데 대표 글자 칸이 이미 이번에 채워졌다면, overwrite 세션에서만 다른 글자 칸을 덮어쓴다
    if (text && state.overwrite) {
      var owF = null;
      for (var oi = 0; oi < state.fields.length; oi++) {
        var of0 = state.fields[oi];
        if (of0.type === 'text' && !state.filled.some(function (x) { return x.key === of0.key; })) { owF = of0; break; }
      }
      if (owF && viRouteSet(state, owF, text, { from: 'overwrite' })) { text = ''; state.remaining = ''; viShowFillToast(state); return state; }
    }
    // 남은 말 → 비어 있는 글자 칸
    var emptyText = state.fields.filter(function (f) {
      return f.type === 'text' && viIsFieldEmpty(f) && !state.filled.some(function (x) { return x.key === f.key; });
    });
    if (emptyText.length === 1) {
      if (viRouteSet(state, emptyText[0], text, { from: 'blank_auto' })) state.blankAuto = emptyText[0];
      viShowFillToast(state);
      return state;
    }
    if (emptyText.length >= 2) {
      showAskBar(modal, text, emptyText, state.kind);
      state.asked = true;
      toast((state.filled.length ? '🎤 ' + state.filled.length + '칸에 나눠 담았어요 · ' : '') + '🤔 “‘' + trimPreview(text, 16) + '’을 어느 칸에 넣을까요? 아래에서 골라 주세요');
      return state;
    }
    // 글자 칸은 없는데 다른 종류의 빈 칸이 딱 1개 → 형식에 맞춰 자동 기입
    var emptyOther = state.fields.filter(function (f) {
      return viIsFieldEmpty(f) && !state.filled.some(function (x) { return x.key === f.key; }) && (f.type === 'date' || f.type === 'time' || f.type === 'number' || f.type === 'money');
    });
    if (emptyOther.length === 1) {
      if (viFillByTypeFromText(state, emptyOther[0], text)) { state.blankAuto = emptyOther[0]; viShowFillToast(state); return state; }
    }
    if (emptyOther.length >= 2) {
      showAskBar(modal, text, emptyOther, state.kind);
      state.asked = true;
      toast((state.filled.length ? '🎤 ' + state.filled.length + '칸에 나눠 담았어요 · ' : '') + '🤔 “‘' + trimPreview(text, 16) + '’을 어느 칸에 넣을까요? 아래에서 골라 주세요');
      return state;
    }
    toast('🎤 “‘' + trimPreview(text, 18) + '’ — 채울 빈 칸이 없어요' + (state.filled.length ? ' (' + state.filled.length + '칸은 채웠어요)' : ''));
    return state;
  }
  function viShowFillToast(state) {
    if (state.asked) return;
    if (state.blankAuto) { toast('🎤 빈 칸(' + state.blankAuto.label + ')에 입력했어요'); return; }
    var n = state.filled.length;
    if (!n) { toast('🎙️ “' + trimPreview(state.orig, 18) + '” — 어디에 넣을지 못 찾았어요'); return; }
    if (n === 1) { toast('🎤 ' + state.filled[0].label + '에 “' + trimPreview(state.filled[0].value, 20) + '” 입력했어요'); return; }
    var previews = state.filled.map(function (x) { return x.value; }).join(' · ');
    toast('🎤 ' + n + '칸에 나눠 담았어요: ' + trimPreview(previews, 42));
  }
  function deliverSpeechResult(el, rawText) {
    var text = String(rawText == null ? '' : rawText);
    // 🐱 감자 음성 우선 창 — 받아쓴 말을 감자 두뇌로 넘긴다 (입력칸에 쓰지 않음)
    if (el && el.getAttribute && el.getAttribute('data-gamja-voice') === '1') {
      try {
        if (window.WooriGamjaVoice && typeof window.WooriGamjaVoice.onResult === 'function') return window.WooriGamjaVoice.onResult(text);
      } catch (eGv) {}
      return null;
    }
    if (isModalMic(el)) {
      var modal = modalOfMic(el);
      var viaFix = !!(el && el.getAttribute && el.getAttribute('data-vi-fix-mic') === '1');
      if (modal) { try { return smartFillModalFields(modal, text, viaFix ? { overwrite: true, viaFix: true } : null); } catch (e) { toast('🎙️ 나누는 중 문제가 생겼어요. 다시 말해 주세요'); return null; } }
    }
    return applyResult(el, text);
  }

  window.WooriVoiceInput = {
    version: '2.3.0',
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
    pause: pauseActive,
    manualSend: manualSend,
    clearLastChunk: clearLastChunk,
    isManualActive: function () { return !!(active && active.manual && !active.userStopped && !active.cancelled); },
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
    fuzzyScreenFix: fuzzyScreenFix,
    fuzzyVocabFix: fuzzyVocabFix,
    stripVoiceFillers: stripVoiceFillers,
    pickBestSpeechCandidate: pickBestSpeechCandidate,
    collectHouseVocab: collectHouseVocab,
    convertKoreanQuantities: convertKoreanQuantities,
    computeVoiceEditDiff: computeVoiceEditDiff,
    checkVoiceLearning: checkVoiceLearning,
    hintForField: hintForField,
    fieldFormatKind: fieldFormatKind,
    formatForField: formatForField,
    _applyResult: applyResult,
    // 🎤 모달 통합 마이크 · 적재적소 자동 분배 · 칸 분배 학습
    smartFillModalFields: smartFillModalFields,
    collectModalFields: collectModalFields,
    detectModalKind: getModalKind,
    modalMicHint: modalMicHint,
    modalOfMic: modalOfMic,
    syncManagedModals: syncManagedModals,
    onAskPick: viOnAskPick,
    detectMovedFills: viDetectMovedFills,
    // 🎤 v2.0.11 (#32) — 하단 [🎤 말로 고치기] · 후보/이상치/되돌리기 · 말로 고친 제품명 학습 테스트용
    ensureFixBar: ensureFixBar, refreshFixNote: refreshFixNote, voiceNameCandidates: voiceNameCandidates,
    detectVoiceOutlier: detectVoiceOutlier, learnVoiceProductName: learnVoiceProductName,
    applyVoiceFixValue: applyVoiceFixValue, looksMisreadValue: looksMisreadValue,
    FIX_NOTE_TEXT: FIX_NOTE_TEXT,
    _deliverSpeechResult: deliverSpeechResult,
    _lastFixState: function (modal) { return modal && modal.__viFixState ? modal.__viFixState : null; },
    _lastVoiceFix: function () { return window.__pjsLastVoiceFix || null; },
    extractMedTimes: viExtractMedTimes,
    extractMedUsage: viExtractMedUsage,
    resolveContextualHomophones: resolveContextualHomophones,
    gamjaContext: gamjaContext,
    petNamesRegistered: petNamesRegistered,
    saveContextRoute: saveContextRoute,
    homophoneContextScore: homophoneContextScore
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
