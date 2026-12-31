/* ============================================================
 * 포켓집사 — 🐱 v2.0.2 단일 만능 「감자집사」 바 (gamja-bar-v202.js)
 * ------------------------------------------------------------
 *  · 모든 탭에서 항상 떠 있는 단일 입력 바: [📷 카메라] [🎙 마이크] [⌨️ 말·글 입력]
 *  · 탭 상단의 중복 사진·마이크·AI 입력 버튼을 없애고 이 1곳으로 모은다.
 *  · 키보드가 올라오거나 결제/확인 모달·시트가 열리면 겹치지 않게 자동 회피(pjs-gubar-away)
 *  · 핵심 문구: "감자집사만 누르면 말·글·사진 뭐든지 한 번에!"
 *  · 별도 커밋으로 분리 — pre-unified-bar 태그로 이 변경만 정확히 되돌릴 수 있다.
 * ============================================================ */
(function (root) {
  'use strict';
  var VERSION = '2.0.2';
  var BAR_ID = 'gamjaUnifiedBar';
  var STYLE_ID = 'gamjaBarV202Style';

  function $(id) { try { return document.getElementById(id); } catch (e) { return null; } }
  function injectCss() {
    if ($(STYLE_ID) || !document.head) return;
    var st = document.createElement('style'); st.id = STYLE_ID;
    st.textContent =
      // 탭 상단 중복 입력 버튼 제거 + 기존 플로팅 원형 버튼은 숨기고(말풍선은 유지) 이 바가 그 자리를 대신한다
      '#pjsFabBtn{display:none !important;}' +
      '#pjsFabWrap{pointer-events:none;}' +
      '#pjsFabWrap #gamjaBubble{pointer-events:auto;}' +
      '#gamjaUnifiedBar{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(12px + env(safe-area-inset-bottom, 0px));width:min(calc(100% - 20px),460px);z-index:1250;display:flex;align-items:center;gap:6px;padding:8px 10px;border-radius:22px;box-sizing:border-box;' +
        'background:linear-gradient(180deg,#FFFFFF 0%,#E9F4EF 100%);border:1px solid #C9DFD5;box-shadow:0 10px 24px -10px rgba(23,48,41,.5),0 2px 0 #BFD9CE;transition:opacity .18s ease, transform .18s ease;}' +
      '#gamjaUnifiedBar.gubar-away{opacity:0;pointer-events:none;transform:translateX(-50%) translateY(18px);}' +
      '#gamjaUnifiedBar .gubar-label{display:flex;align-items:center;gap:5px;flex:0 0 auto;padding:0 2px;}' +
      '#gamjaUnifiedBar .gubar-label img{width:28px;height:28px;border-radius:50%;object-fit:cover;display:block;border:2px solid #176B48;background:#fff;}' +
      '#gamjaUnifiedBar .gubar-name{font-size:12px;font-weight:900;color:#12352A;letter-spacing:-.02em;white-space:nowrap;}' +
      '#gamjaUnifiedBar .gubar-btn{appearance:none;flex:1 1 0;min-width:0;height:42px;border-radius:14px;border:1.5px solid #C9DFD5;background:#FFFFFF;color:#14261F;font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;white-space:nowrap;padding:0 4px;box-shadow:0 2px 0 #CFE0D8;}' +
      '#gamjaUnifiedBar .gubar-btn:active{transform:translateY(1px);box-shadow:0 1px 0 #CFE0D8;}' +
      '#gamjaUnifiedBar .gubar-btn.primary{background:#176B48;border-color:#176B48;color:#fff;box-shadow:0 2px 0 #0E4E34;}' +
      '#gamjaUnifiedBar .gubar-btn .gubar-ico{font-size:15px;line-height:1;}' +
      'body{padding-bottom:calc(86px + env(safe-area-inset-bottom, 0px));}' +
      '@media (max-width:340px){#gamjaUnifiedBar .gubar-name{display:none;}}';
    document.head.appendChild(st);
  }

  var BAR_HTML =
    '<span class="gubar-label"><img src="cat-mascot.jpg" alt="감자집사" draggable="false"><span class="gubar-name">감자집사</span></span>' +
    '<button type="button" class="gubar-btn" id="gubarCamera" aria-label="카메라로 찍기" title="감자집사 카메라 — 사진·영수증·문서 한 번에"><span class="gubar-ico" aria-hidden="true">📷</span>카메라</button>' +
    '<button type="button" class="gubar-btn primary" id="gubarMic" aria-label="마이크로 말하기" title="감자집사 마이크 — 말로 시키기"><span class="gubar-ico" aria-hidden="true">🎙</span>마이크</button>' +
    '<button type="button" class="gubar-btn" id="gubarText" aria-label="말·글 입력" title="감자집사 말·글 입력 — 한 줄로 기록"><span class="gubar-ico" aria-hidden="true">⌨️</span>말·글</button>';

  function ensureBar() {
    if (typeof document === 'undefined' || !document.body) return null;
    injectCss();
    var bar = $(BAR_ID);
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '감자집사 — 말·글·사진 뭐든지 한 번에');
    bar.innerHTML = BAR_HTML;
    document.body.appendChild(bar);
    var cam = $('gubarCamera'), mic = $('gubarMic'), txt = $('gubarText');
    if (cam) cam.onclick = function (ev) {
      try { ev.stopPropagation(); } catch (e0) {}
      try {
        var G = root.WooriGamjaFab;
        if (G && typeof G.openPhotoModal === 'function') { G.openPhotoModal(); return; }
        if (G && typeof G.openWithPhoto === 'function') { G.openWithPhoto(); return; }
        var inp = document.getElementById('gamjaCameraInput'); if (inp) { inp.value = ''; inp.click(); }
      } catch (e1) {}
    };
    if (mic) mic.onclick = function (ev) {
      try { ev.stopPropagation(); } catch (e0) {}
      try {
        var G = root.WooriGamjaFab;
        if (G && typeof G.openVoiceFromNative === 'function') { G.openVoiceFromNative(); return; }
        if (G && typeof G.open === 'function') { G.open(); return; }
      } catch (e1) {}
    };
    if (txt) txt.onclick = function (ev) {
      try { ev.stopPropagation(); } catch (e0) {}
      try {
        var G = root.WooriGamjaFab;
        if (G && typeof G.openLine === 'function') { G.openLine(); return; }
        if (root.WooriQuickRecord && typeof root.WooriQuickRecord.openFromNative === 'function') { root.WooriQuickRecord.openFromNative('line'); return; }
        if (G && typeof G.open === 'function') G.open();
      } catch (e1) {}
    };
    return bar;
  }

  var AWAY_SELECTOR = '#pjsFabWrap.open, .sheet-backdrop.open, #aiBackdrop.open, #quickRecordOverlay.open, #hubEditBackdrop.open, #payAutoBackdrop.open, #wasteGaugeBackdrop.open, #liveScanOverlay, #hubAllMenuBackdrop.open, #spotlightTourOverlay, #deviceTierConfirmBackdrop, #fridgeAddBackdrop.open, #payShortBackdrop';
  function shouldAway() {
    try {
      // ① 키보드가 올라오면(visualViewport가 줄어들면) 바를 내려 입력칸을 가리지 않는다
      var vv = window.visualViewport;
      if (vv && (window.innerHeight - vv.height) > 140) return true;
      var ae = document.activeElement;
      if (ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.type !== 'file' && ae.type !== 'checkbox' && ae.type !== 'radio' && ae.type !== 'range') {
        var r = ae.getBoundingClientRect(); if (r.height > 0 && (ae.offsetParent !== null)) return true;
      }
      // ② 결제·확인·시트·스캔 모달이 열려 있으면 겹치지 않게 잠시 숨긴다
      if (document.querySelector(AWAY_SELECTOR)) return true;
    } catch (e) {}
    return false;
  }
  function sync() {
    var bar = ensureBar(); if (!bar) return;
    var away = shouldAway();
    bar.classList.toggle('gubar-away', away);
    // 어느 탭에서든 항상 표시(숨김 없음) — 현재 탭만 기록
    var hub = document.body ? (document.body.getAttribute('data-active-hub') || '') : '';
    bar.setAttribute('data-tab', hub);
  }
  function boot() {
    if (typeof document === 'undefined') return;
    var start = function () {
      ensureBar(); sync();
      try { if (window.visualViewport) { window.visualViewport.addEventListener('resize', sync); window.visualViewport.addEventListener('scroll', sync); } } catch (e) {}
      try { document.addEventListener('focusin', function () { setTimeout(sync, 60); }); document.addEventListener('focusout', function () { setTimeout(sync, 120); }); } catch (e) {}
      try { document.addEventListener('click', function () { setTimeout(sync, 200); }, true); } catch (e) {}
      try { new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-hub'] }); } catch (e) {}
      try { setInterval(sync, 350); } catch (e) {}
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else setTimeout(start, 0);
  }

  root.WooriGamjaBarV202 = { VERSION: VERSION, ensureBar: ensureBar, sync: sync, shouldAway: shouldAway, BAR_ID: BAR_ID, buttons: ['gubarCamera', 'gubarMic', 'gubarText'], headline: '감자집사만 누르면 말·글·사진 뭐든지 한 번에!' };
  boot();
})(typeof window !== 'undefined' ? window : globalThis);
