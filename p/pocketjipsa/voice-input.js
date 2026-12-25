/* ============================================================
 * 포켓집사 — 🎤 음성 입력 (원준·은희 전용판 · personal-couple)
 * ------------------------------------------------------------
 * · 모든 기록·수정용 텍스트/메모 입력칸(input[type="text"], textarea) 옆에
 *   🎤 마이크 버튼을 자동으로 붙인다. (동적 모달·빠른 기록 팝업 포함 · MutationObserver)
 * · 제외: 초대코드 6자리 · 날짜/시간 · 검색 필터 · 숫자/금액 칸 · 탭/구성원 이름 설정 모달
 * · 듣기:
 *     1) Android 앱(WebView) → Capacitor 플러그인 PocketVoiceInput
 *        (Android 음성 인식 팝업 RecognizerIntent.ACTION_RECOGNIZE_SPEECH · ko-KR · RECORD_AUDIO)
 *     2) 아이폰 사파리 PWA / 브라우저 → window.SpeechRecognition || webkitSpeechRecognition (ko-KR)
 *     3) 둘 다 없으면 → 키보드 🎙️(마이크) 버튼을 안내하는 토스트
 * · 인식이 끝나면 입력칸에 텍스트를 채우고 input·change 이벤트를 발생시켜
 *   빠른 기록 팝업(quick-record.js)의 미리보기·저장 버튼·기존 onchange 저장 로직이 그대로 이어지게 한다.
 * · 듣는 동안 🎤 버튼은 빨간 ⏹ 로 바뀌고, 화면 아래 배지에 "🔴 듣는 중..." + [⏹ 중지]/[✕ 취소] 를 띄운다.
 * ============================================================ */
(function () {
  'use strict';

  var STYLE_ID = 'voiceInputStyle';
  var BAR_ID = 'voiceInputBar';
  var SKIP_CONTAINER_SEL = '#hubNameBackdrop, #hubQuickNameBackdrop, #inlineNameBackdrop, #peopleManageBackdrop';

  // 말로 넣기 어색한 칸 — 초대코드 · 검색 · 날짜/시간 · 숫자코드류
  var EXCLUDE_RE = /초대\s*코드|초대코드|join\s*code|검색|search|YYYY|MM-DD|생일|출생연도|날짜|시간|부과월|청구월|보험\s*기간|보험\s*만기|만기일|자동차검사|증권번호|종목코드|티커|사용량|계좌번호|전화번호|주민번호|비밀번호/i;

  var active = null;       // { target, btn, mode:'native'|'web', rec, cancelled, error, baseValue }
  var scanQueued = false;
  var styleInjected = false;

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
      '#voiceInputBar{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:12000;display:none;align-items:center;gap:8px;max-width:calc(100vw - 20px);padding:9px 10px 9px 15px;border-radius:999px;background:rgb(17 18 20 / .95);color:#fff;font-family:inherit;font-size:13px;font-weight:800;line-height:1.3;box-shadow:0 10px 30px rgb(0 0 0 / .32);}',
      '#voiceInputBar.vi-show{display:flex;}',
      '#voiceInputBar .vi-bar-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;animation:viBlink 1.2s ease-in-out infinite;}',
      '@keyframes viBlink{0%,100%{opacity:1;}50%{opacity:.65;}}',
      '#voiceInputBar .vi-bar-btn{appearance:none;-webkit-appearance:none;border:0;border-radius:999px;height:30px;padding:0 11px;font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;background:rgb(255 255 255 / .16);color:#fff;white-space:nowrap;flex:0 0 auto;}',
      '#voiceInputBar .vi-bar-btn.vi-bar-stop{background:#fff;color:#111214;}',
      '#voiceInputBar .vi-bar-btn:active{transform:scale(.95);}'
    ].join('\n');
    document.head.appendChild(st);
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
        if (type !== 'text') return false;                      // number · search · date · hidden · file 등 제외
        var im = String(el.getAttribute('inputmode') || '').toLowerCase();
        if (im === 'numeric' || im === 'decimal' || im === 'tel') return false;
      }
      if (EXCLUDE_RE.test(contextText(el))) return false;
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- 🎤 버튼 붙이기 ---------------- */
  function syncWrapVisibility(el) {
    try {
      var wrap = el.closest ? el.closest('[data-vi-wrap]') : null;
      if (!wrap) return;
      wrap.style.display = (el.style && el.style.display === 'none') ? 'none' : '';
    } catch (e) {}
  }

  function attachTo(el) {
    if (!isEligible(el)) return null;
    injectStyles();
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

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vi-btn';
    btn.setAttribute('data-vi-btn', '1');
    btn.setAttribute('data-vi-target', el.id || '');
    btn.setAttribute('aria-label', '음성 입력');
    btn.title = '음성으로 말해 입력';
    btn.textContent = '🎤';
    btn.addEventListener('click', function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
      onMicClick(el, btn);
    });
    // 탭 좌우 스와이프 제스처가 🎤 에서 시작돼도 탭이 넘어가지 않게
    ['touchstart', 'touchmove', 'touchend'].forEach(function (t) {
      btn.addEventListener(t, function (ev) { try { ev.stopPropagation(); } catch (e) {} }, { passive: true });
    });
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
      '<span class="vi-bar-text" id="viBarText">🔴 듣는 중...</span>' +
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

  function showBar(mode) {
    var bar = ensureBar();
    var stop = document.getElementById('viBarStopBtn');
    if (stop) stop.style.display = (mode === 'web') ? '' : 'none';
    updateBar('🔴 듣는 중...' + (mode === 'native' ? ' 말씀해 주세요' : ''));
    bar.classList.add('vi-show');
    bar.style.display = 'flex';
  }

  function updateBar(txt) {
    var t = document.getElementById('viBarText');
    if (t) t.textContent = txt;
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
    return active;
  }

  function cleanup() {
    if (active && active.btn) setBtnListening(active.btn, false);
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
        updateBar('🔴 듣는 중...' + (shown ? ' “' + trimPreview(shown, 18) + '”' : ''));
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
    showBar('web');
    try { rec.start(); } catch (e) {
      cleanup();
      toast('🎙️ 음성 인식을 시작하지 못했어요. 다시 시도해 주세요.');
    }
  }

  /* ---------------- Android 네이티브 (RecognizerIntent 팝업) ---------------- */
  function startNative(el, btn, native) {
    var st = beginActive(el, btn, 'native');
    showBar('native');
    var promise;
    try { promise = native.start({ lang: 'ko-KR', prompt: '포켓집사에 말로 입력' }); }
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
  function onMicClick(el, btn) {
    if (active && active.target === el) {
      // 같은 입력칸의 마이크를 다시 누르면 중지 (웹: 들은 내용으로 마무리 · 네이티브: 취소)
      if (active.mode === 'web' && active.rec) { try { active.rec.stop(); } catch (e) { cancelActive(); } }
      else cancelActive();
      return;
    }
    if (active) cancelActive();
    var native = nativeBridge();
    if (native) { startNative(el, btn, native); return; }
    startWeb(el, btn);
  }

  /* ---------------- 시작 ---------------- */
  function init() {
    injectStyles();
    ensureBar();
    scan();
    initObserver();
    try { document.addEventListener('focusin', queueScan, true); } catch (e) {}
    try { setInterval(queueScan, 2000); } catch (e) {}
  }

  window.WooriVoiceInput = {
    version: '1.0.0',
    scan: scan,
    attachTo: attachTo,
    isEligible: isEligible,
    startFor: function (el) {
      var wrap = el && el.closest ? el.closest('[data-vi-wrap]') : null;
      var btn = wrap ? wrap.querySelector('.vi-btn') : null;
      if (btn) onMicClick(el, btn);
    },
    stop: function () {
      if (active && active.mode === 'web' && active.rec) { try { active.rec.stop(); } catch (e) { cancelActive(); } }
      else cancelActive();
    },
    cancel: cancelActive,
    isListening: function () { return !!active; },
    state: function () {
      return active ? { mode: active.mode, targetId: active.target && active.target.id, listening: true } : { listening: false };
    },
    _applyResult: applyResult
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
