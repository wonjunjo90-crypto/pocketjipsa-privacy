/* ============================================================
 * 포켓집사 — ⚡ AI 빠른 기록 팝업 + 📌 상단 알림 1줄 퀵 바
 * ------------------------------------------------------------
 * · 갤럭시 상단 알림창의 고정 1줄 퀵 바([✏ 한줄] · [📷 AI 자동] · [🎤 음성 | ＋ + 지출])에서
 *   알약을 누르면 앱 메인을 열지 않고 이 작은 빠른 기록 팝업이 열린다.
 *   (Android: QuickRecordActivity 가 index.html 을 투명 테마로 띄우고 openFromNative('line'|'ai'|'voice') 호출)
 *   - 한줄    : 한 줄 입력칸에 포커스
 *   - AI 자동 : 사진·영수증 AI 자동 모드 (영수증 촬영 · 사진/캡처 강조)
 *   - 음성    : 팝업이 뜨자마자 🎤 음성 입력 바로 시작
 * · 0원/AI 하이브리드
 *   - "스타벅스 아아 4,500원" 같은 단순 가계부 한 줄 → 기존 0원 로컬 파서(WooriFreeOCR)로 무료 인식(API 0회)
 *   - 사진 · 여러 항목이 섞인 복합 문장(냉장고+약+가계부 등) → Edge Function ai-assistant 호출
 *   - 저장 전 인식 결과를 미리 보여 주고, [기록하기]를 누를 때만 실제로 저장한다.
 * · 전용판이라 광고·크레딧·일일 한도 없이 동작한다. (config.js EDITION:'personal' · AI_PERSONAL_KEY)
 * ============================================================ */
(function () {
  'use strict';

  var LS = window.localStorage;
  var OVERLAY_ID = 'quickRecordOverlay';
  var STYLE_ID = 'quickRecordStyle';
  var QR = null;             // 현재 상태
  var mode = 'text';         // text | photo
  var seq = 0;               // 늦게 온 응답 무시용
  var debounceTimer = null;
  var pollTimer = null;
  var nativeOpening = false;
  var sessionStart = 'line';   // 이번 팝업을 연 퀵 바 알약: 'line'(한줄) | 'ai'(AI 자동) | 'voice'(음성)
  var nativeSession = false;   // 이번 세션이 상단바 퀵 바·위젯(투명 액티비티)에서 시작됐는지

  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function cfg() { return window.APP_CONFIG || {}; }
  function isPersonal() { var c = cfg(); return c.EDITION === 'personal' || c.AI_UNLIMITED === true; }
  function personalKey() { return String(cfg().AI_PERSONAL_KEY || ''); }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function toast(text) {
    try {
      if (window.WooriAppHooks && typeof window.WooriAppHooks.toast === 'function') { window.WooriAppHooks.toast(text); return; }
      if (typeof window.__pocketToast === 'function') { window.__pocketToast(text); return; }
    } catch (e) {}
  }
  function realDeviceId() {
    try {
      if (window.WooriAssistant && typeof window.WooriAssistant.deviceId === 'function') return window.WooriAssistant.deviceId();
    } catch (e) {}
    try { return LS.getItem('ai_device_id') || LS.getItem('__sync_device') || 'quickrecord_web'; } catch (e) { return 'quickrecord_web'; }
  }
  function reloadApp() {
    try { if (window.WooriAIApp && typeof window.WooriAIApp.reloadAll === 'function') window.WooriAIApp.reloadAll(); } catch (e) {}
    try { if (window.HouseSync && typeof window.HouseSync.push === 'function') window.HouseSync.push(); } catch (e) {}
  }

  /* ---------------- Capacitor 네이티브 브릿지 (PocketQuickBar) ---------------- */
  function nativePlugin() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      if (cap.Plugins && cap.Plugins.PocketQuickBar) return cap.Plugins.PocketQuickBar;
      if (typeof cap.registerPlugin === 'function') {
        try { var p = cap.registerPlugin('PocketQuickBar'); if (p) return p; } catch (e) {}
      }
    } catch (e) {}
    return null;
  }
  function callNative(method, payload) {
    try {
      var plug = nativePlugin();
      if (plug && typeof plug[method] === 'function') return Promise.resolve(plug[method](payload || {}));
      var cap = window.Capacitor;
      if (cap && typeof cap.nativePromise === 'function') return Promise.resolve(cap.nativePromise('PocketQuickBar', method, payload || {}));
    } catch (e) {}
    return Promise.resolve(null);
  }

  /* ---------------- 스타일 ---------------- */
  function injectStyles() {
    if ($(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#quickRecordOverlay{position:fixed;inset:0;z-index:980;display:none;align-items:flex-end;justify-content:center;background:rgb(15 23 42 / .46);-webkit-tap-highlight-color:transparent;}',
      '#quickRecordOverlay.open{display:flex;}',
      // 📐 v2.0.2 — 키보드가 올라와도 시트가 찌그러지지 않게 88dvh 고정(구형 WebView용 90vh 폴백) + 내부 스크롤
      '.qr-sheet{width:100%;min-width:0;max-width:560px;min-height:0;max-height:90vh;max-height:88dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;box-sizing:border-box;background:var(--card,#fff);color:var(--text,#14181F);border-radius:24px 24px 0 0;padding:10px 16px calc(16px + env(safe-area-inset-bottom));box-shadow:0 -12px 40px rgb(0 0 0 / .28);display:flex;flex-direction:column;gap:11px;animation:qrUp .2s ease-out;}',
      '@keyframes qrUp{from{transform:translateY(26px);opacity:.6;}to{transform:translateY(0);opacity:1;}}',
      '.qr-handle{width:42px;height:4px;border-radius:999px;background:var(--line,#d7dce3);margin:0 auto 2px;flex:0 0 auto;}',
      '.qr-head{display:flex;align-items:center;justify-content:space-between;gap:8px;}',
      '.qr-title{font-size:16.5px;font-weight:800;letter-spacing:-.01em;line-height:1.3;}',
      '.qr-x{appearance:none;border:0;width:34px;height:34px;border-radius:999px;background:var(--fill,#f1f3f5);color:var(--text,#14181F);font-size:17px;font-weight:800;line-height:1;cursor:pointer;}',
      '.qr-chips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;}',
      '.qr-chip{appearance:none;border:1.5px solid var(--line,#d7dce3);background:var(--card,#fff);color:var(--text,#14181F);border-radius:999px;height:38px;padding:0 8px;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:0;}',
      '.qr-chip:active{transform:scale(.97);}',
      '.qr-method-chip{flex:0 0 auto;appearance:none;border:1px solid #d5dde6;background:#f4f6f9;color:#16241E;border-radius:999px;height:30px;padding:0 9px;font-family:inherit;font-size:11.5px;font-weight:800;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:3px;box-shadow:0 2px 0 rgba(15,23,42,.08);transition:transform 80ms ease-out,box-shadow 80ms ease-out,filter 80ms ease-out;}',
      '.qr-method-chip:active,.qr-method-chip.is-pressed{transform:translateY(1.5px) scale(.965);box-shadow:0 0 0 transparent;filter:brightness(.94);}',
      '.qr-chip.on{border-color:var(--key,#2563eb);background:rgb(37 99 235 / .1);color:var(--key,#2563eb);}',
      '.qr-input{width:100%;box-sizing:border-box;min-height:82px;border:1px solid var(--line,#d7dce3);border-radius:14px;background:var(--fill,#f1f3f5);color:var(--text,#14181F);padding:12px 14px;font:inherit;font-size:14px;line-height:1.5;resize:none;outline:none;}',
      '.qr-input:focus{box-shadow:0 0 0 2px var(--key,#2563eb);}',
      /* 2번 AI 자동 모드(B) — 사진·영상 첨부 모드에서도 #qrText 는 접지 않는다 (v1.0.213 통합 복합입력) */
      '.qr-ai-photo{display:none;flex-direction:column;gap:10px;}',
      '.qr-ai-photo.show{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;}',
      '.qr-ai-photo.show .qr-ai-big{flex-direction:column;align-items:center;text-align:center;gap:4px;padding:8px 4px;border-radius:14px;}',
      '.qr-ai-photo.show .qr-ai-ico{width:34px;height:34px;font-size:19px;border-radius:10px;}',
      '.qr-ai-photo.show .qr-ai-txt{align-items:center;}',
      '.qr-ai-photo.show .qr-ai-txt strong{font-size:11.5px;}',
      '.qr-ai-photo.show .qr-ai-txt small{display:none;}',
      /* 🧺 v1.0.213 — 다중 사진 썸네일 + 실시간 스캔 결과 칩 + 통합 입력줄 */
      '.qr-thumbs{display:flex;gap:8px;overflow-x:auto;padding:2px 0;align-items:center;}',
      '.qr-thumb{position:relative;flex:0 0 auto;width:62px;height:62px;border-radius:14px;overflow:hidden;border:1px solid var(--line,#d7dce3);background:var(--fill,#f1f3f5);}',
      '.qr-thumb img{width:100%;height:100%;object-fit:cover;display:block;}',
      '.qr-thumb-x{position:absolute;top:2px;right:2px;width:22px;height:22px;border:0;border-radius:999px;background:rgb(15 23 42 / .72);color:#fff;font-size:12px;font-weight:800;line-height:1;cursor:pointer;padding:0;}',
      '.qr-thumb-add{flex:0 0 auto;width:62px;height:62px;border-radius:14px;border:1.5px dashed var(--line,#d7dce3);background:var(--fill,#f1f3f5);color:var(--quiet,#5B6170);font-size:22px;line-height:1;cursor:pointer;}',
      '.qr-chips-strip{display:flex;gap:6px;flex-wrap:wrap;}',
      '.qr-scan-chip{display:inline-flex;align-items:center;gap:4px;max-width:100%;border-radius:999px;background:rgb(16 185 129 / .14);color:#065f46;border:1px solid rgb(16 185 129 / .3);padding:5px 6px 5px 10px;font-size:11.5px;font-weight:800;}',
      '.qr-scan-chip.warn{background:rgb(217 56 58 / .12);color:#b91c1c;border-color:rgb(217 56 58 / .35);}',
      '.qr-chip-txt{appearance:none;border:0;background:transparent;font:inherit;color:inherit;cursor:pointer;padding:0;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;}',
      '.qr-chip-x{appearance:none;border:0;width:20px;height:20px;border-radius:999px;background:rgb(15 23 42 / .14);color:inherit;font-size:11px;font-weight:800;line-height:1;cursor:pointer;padding:0;}',
      '.qr-chip-edit{font:inherit;font-size:11.5px;font-weight:800;border:1px solid var(--key,#2563eb);border-radius:8px;padding:3px 6px;height:26px;width:120px;background:#fff;color:#14181F;}',
      '.qr-input-row{display:flex;align-items:flex-end;gap:8px;}',
      '.qr-input-row .qr-input{flex:1 1 auto;min-width:0;}',
      '.qr-mic-btn{flex:0 0 auto;width:52px;height:52px;border-radius:14px;border:1.5px solid var(--line,#d7dce3);background:var(--fill,#f1f5f9);font-size:22px;line-height:1;cursor:pointer;}',
      '.qr-mic-btn.listening{background:#fee2e2;border-color:#ef4444;}',
      /* 통합 입력줄의 전용 🎤(#qrMicBtn) 하나만 — 앱 공통 인라인 음성 버튼(.vi-btn)이 같은 줄에 겹쳐 2개로 보이지 않게 */
      '#quickRecordOverlay .vi-btn{display:none!important;}',
      'html.qr-open #pjsFabWrap{display:none!important;}',
      '.qr-needcheck-dot{display:inline-block;width:9px;height:9px;border-radius:999px;background:#dc2626;margin-right:5px;flex:0 0 auto;}',
      '.qr-fix-btn{flex:0 0 auto;appearance:none;border:1px solid rgb(217 56 58 / .4);background:rgb(217 56 58 / .08);color:#b91c1c;border-radius:8px;height:26px;padding:0 8px;font:inherit;font-size:11px;font-weight:800;cursor:pointer;}',
      '.qr-overdue-card{border:1px solid rgb(217 119 6 / .35);background:rgb(245 158 11 / .1);border-radius:14px;padding:10px 11px;display:flex;flex-direction:column;gap:7px;}',
      '.qr-overdue-q{font-size:12.5px;font-weight:800;line-height:1.45;color:#92400e;}',
      '.qr-overdue-opts{display:flex;gap:6px;}',
      '.qr-overdue-opt{flex:1 1 0;appearance:none;border:1.5px solid rgb(245 158 11 / .5);background:#fff;color:#92400e;border-radius:999px;height:34px;font:inherit;font-size:12px;font-weight:800;cursor:pointer;}',
      '.qr-overdue-opt.on{background:#f59e0b;color:#fff;}',
      '.qr-conflict-card{border:1px solid rgb(180 83 9 / .45);background:rgb(245 158 11 / .12);border-radius:14px;padding:10px 11px;display:flex;flex-direction:column;gap:7px;}',
      '.qr-conflict-title{font-size:12.5px;font-weight:900;line-height:1.45;color:#92400e;}',
      '.qr-conflict-diff{font-size:11.5px;font-weight:700;line-height:1.5;color:#b45309;word-break:break-all;}',
      '.qr-conflict-btns{display:flex;gap:6px;}',
      '.qr-conflict-btn{flex:1 1 0;appearance:none;border:1.5px solid rgb(180 83 9 / .55);background:#fff;color:#92400e;border-radius:999px;height:36px;font:inherit;font-size:12.5px;font-weight:900;cursor:pointer;}',
      '.qr-conflict-btn.on{background:#b45309;color:#fff;}',
      '.qr-ai-big{appearance:none;display:flex;align-items:center;gap:13px;width:100%;box-sizing:border-box;text-align:left;padding:16px 15px;border-radius:18px;border:1.5px solid var(--line,#d7dce3);background:var(--fill,#f1f3f5);color:var(--text,#14181F);font:inherit;cursor:pointer;}',
      '.qr-ai-big:active{transform:scale(.985);}',
      '.qr-ai-big.qr-ai-receipt{border-color:rgb(37 99 235 / .35);background:rgb(37 99 235 / .08);}',
      '.qr-ai-ico{flex:0 0 auto;width:48px;height:48px;border-radius:14px;background:var(--card,#fff);display:inline-flex;align-items:center;justify-content:center;font-size:26px;line-height:1;box-shadow:0 1px 3px rgb(0 0 0 / .08);}',
      '.qr-ai-txt{display:flex;flex-direction:column;gap:3px;min-width:0;}',
      '.qr-ai-txt strong{font-size:15.5px;font-weight:800;letter-spacing:-.01em;}',
      '.qr-ai-txt small{font-size:11.5px;font-weight:600;line-height:1.4;color:var(--quiet,#5B6170);white-space:normal;word-break:keep-all;}',
      '.qr-photo-row{display:flex;align-items:center;gap:10px;}',
      '.qr-photo-prev{width:58px;height:58px;border-radius:14px;border:1px solid var(--line,#d7dce3);background:var(--fill,#f1f3f5);display:inline-flex;align-items:center;justify-content:center;font-size:26px;overflow:hidden;flex:0 0 auto;}',
      '.qr-photo-prev img{width:100%;height:100%;object-fit:cover;display:block;}',
      '.qr-result{border:1px solid rgb(37 99 235 / .18);background:rgb(37 99 235 / .07);border-radius:16px;padding:11px 12px;display:flex;flex-direction:column;gap:8px;}',
      '.qr-result-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;font-weight:800;color:var(--quiet,#5B6170);}',
      '.qr-badge{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:800;padding:3px 8px;border-radius:999px;background:var(--card,#fff);color:var(--key,#2563eb);border:1px solid rgb(37 99 235 / .16);white-space:nowrap;}',
      '.qr-badge.free{background:rgb(16 185 129 / .16);color:#047857;border-color:transparent;}',
      '.qr-lines{display:flex;flex-direction:column;gap:6px;}',
      '.qr-line{display:flex;align-items:center;gap:8px;background:var(--card,#fff);border-radius:12px;padding:10px 11px;font-size:13.5px;font-weight:800;line-height:1.35;color:var(--text,#14181F);word-break:keep-all;overflow-wrap:anywhere;}',
      '.qr-line .qr-ico{flex:0 0 auto;font-size:18px;line-height:1;}',
      /* ☑️ 저장 항목 체크박스 줄 — 탭하면 체크 토글(빠지면 저장에서 제외) */
      '.qr-select-line{cursor:pointer;-webkit-tap-highlight-color:transparent;border:1.5px solid transparent;transition:opacity .12s ease,border-color .12s ease,background .12s ease;}',
      '.qr-select-line .qr-check{flex:0 0 auto;width:20px;height:20px;margin:0;accent-color:#1C6B49;pointer-events:none;}',
      '.qr-select-line .qr-line-text{flex:1 1 auto;min-width:0;}',
      '.qr-select-line:active{transform:scale(.995);}',
      '.qr-select-line.qr-off{opacity:.5;background:var(--fill,#f1f5f9);border-color:var(--line,#d7dce3);}',
      '.qr-select-line.qr-off .qr-line-text{text-decoration:line-through;}',
      '.qr-hint{font-size:12px;line-height:1.5;color:var(--quiet,#5B6170);}',
      '.qr-error{font-size:12.5px;line-height:1.5;padding:10px 12px;border-radius:12px;background:rgb(217 56 58 / .1);color:var(--red,#d9383a);white-space:pre-line;}',
      '.qr-ok{font-size:13px;line-height:1.5;padding:11px 12px;border-radius:12px;background:rgb(24 134 75 / .12);color:var(--green,#18864b);font-weight:800;}',
      '.qr-q{display:flex;flex-direction:column;gap:6px;}',
      '.qr-q-text{font-size:12.5px;font-weight:800;line-height:1.45;}',
      '.qr-q-opts{display:flex;flex-wrap:wrap;gap:6px;}',
      '.qr-q-opt{appearance:none;border:1.5px solid var(--line,#d7dce3);background:var(--card,#fff);color:var(--text,#14181F);border-radius:999px;padding:8px 11px;font:inherit;font-size:12px;font-weight:800;cursor:pointer;}',
      '.qr-actions{display:flex;gap:8px;align-items:stretch;}',
      '.qr-actions .btn-soft{flex:1 1 0;min-width:0;height:48px;font-size:14px;}',
      '.qr-actions .btn-primary{flex:1 1 0;min-width:0;height:48px;font-size:14.5px;}',
      '.qr-actions button[disabled]{opacity:.45;}',
      '.qr-spin{width:18px;height:18px;border-radius:50%;border:2.5px solid var(--line,#d7dce3);border-top-color:var(--key,#2563eb);animation:qrSpin .8s linear infinite;display:inline-block;vertical-align:-3px;}',
      '@keyframes qrSpin{to{transform:rotate(360deg);}}',
      /* 🏠 네이티브 빠른 기록 Activity — 투명 대신 앱의 밝은 허브 배경을 먼저 보여 준다 (콜드 스타트 어두운 빈 화면 방지 · 2026-12-27) */
      'html.qr-native{background:#F4F7F4!important;background-image:none!important;}',
      'html.qr-native body{background:#F4F7F4!important;background-image:none!important;visibility:visible!important;}',
      'html.qr-native .wrap{visibility:visible!important;}',
      'html.qr-native #quickRecordOverlay{background:rgb(15 23 42 / .42);}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ---------------- 팝업 DOM ---------------- */
  function ensureDom() {
    injectStyles();
    if ($(OVERLAY_ID)) return;
    var wrap = document.createElement('div');
    wrap.id = OVERLAY_ID;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'quickRecordTitle');
    wrap.innerHTML =
      '<div class="qr-sheet">' +
        '<div class="qr-handle"></div>' +
        '<div class="qr-head">' +
          '<div class="qr-title" id="quickRecordTitle">🐱 포켓집사 빠른 기록</div>' +
          '<button type="button" class="qr-x" id="quickRecordClose" aria-label="닫기">✕</button>' +
        '</div>' +
        '<div class="qr-chips">' +
          '<button type="button" class="qr-chip" id="qrChipReceipt">📷 영수증 촬영</button>' +
          '<button type="button" class="qr-chip" id="qrChipPhoto">🖼️ 사진/캡처</button>' +
          '<button type="button" class="qr-chip on" id="qrChipText">💬 한 줄 입력</button>' +
          '<button type="button" class="qr-chip qr-chip-voice" id="qrChipVoiceAuto" title="말로 자동 기록 — 0원 로컬 파서 → 미이해 시 AI 자동">🎙️✨ 말로 자동 기록</button>' +
        '</div>' +
        '<input type="file" id="qrReceiptFile" accept="image/*" capture="environment" multiple hidden>' +
        '<input type="file" id="qrPhotoFile" accept="image/*,.pdf,application/pdf,.xlsx,.xls,.csv,.html,.htm,.txt,.hwpx,.docx" multiple hidden>' +
        '<div id="qrThumbStrip" class="qr-thumbs" style="display:none;" aria-label="첨부한 사진"></div>' +
        '<div id="qrChipStrip" class="qr-chips-strip" style="display:none;" aria-label="스캔 결과 칩"></div>' +
        '<div id="qrPhotoRow" class="qr-photo-row" style="display:none;">' +
          '<span class="qr-photo-prev" id="qrPhotoPrev">🖼️</span>' +
          '<div style="font-size:12px;font-weight:700;line-height:1.45;color:var(--quiet);" id="qrPhotoNote">사진을 고르면 AI가 영수증·제품·약통을 읽어요.</div>' +
        '</div>' +
        '<div class="qr-input-row">' +
          '<textarea class="qr-input" id="qrText" rows="3" maxlength="1000" placeholder="사진·스캔과 함께 말/글로 한 번에 — 예: 불닭 2개랑 콜라 1개 냉장고에 넣고 불닭은 내일까지야"></textarea>' +
          '<button type="button" class="qr-mic-btn" id="qrMicBtn" aria-label="말로 입력" title="말로 입력">🎤</button>' +
        '</div>' +
        '<div id="qrAiPhotoBox" class="qr-ai-photo" aria-label="AI 자동 사진 입력">' +
          '<button type="button" class="qr-ai-big qr-ai-receipt" id="qrAiReceiptBtn"><span class="qr-ai-ico">📷</span><span class="qr-ai-txt"><strong>영수증 촬영</strong><small>카메라로 영수증을 찍으면 AI가 항목을 자동으로 읽어요</small></span></button>' +
          '<button type="button" class="qr-ai-big" id="qrAiPhotoBtn"><span class="qr-ai-ico">🖼️</span><span class="qr-ai-txt"><strong>사진/캡처 불러오기</strong><small>앨범의 영수증·제품·약통 사진을 고르면 AI가 읽어요</small></span></button>' +
          '<button type="button" class="qr-ai-big" id="qrAiLiveBtn"><span class="qr-ai-ico">📹</span><span class="qr-ai-txt"><strong>실시간 스캔 / 짧은 영상</strong><small>카메라나 짧은 영상으로 영수증·제품 라벨을 0원 로컬 OCR로 읽어요</small></span></button>' +
        '</div>' +
        '<div id="qrHint" class="qr-hint"></div>' +
        '<div id="qrBody"></div>' +
        '<div class="qr-actions">' +
          '<button type="button" class="btn-soft" id="qrCancelBtn">취소</button>' +
          '<button type="button" class="btn-primary" id="qrSaveBtn" disabled>기록하기</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    wrap.onclick = function (e) { if (e.target === wrap) close(); };
    $('quickRecordClose').onclick = close;
    $('qrCancelBtn').onclick = close;
    $('qrChipText').onclick = function () { setMode('text'); try { $('qrText').focus(); } catch (e) {} };
    // 🎙️✨ 말로 자동 기록 — 받아쓰기 🎤 와 구별: 말한 내용을 0원 로컬 파서 → 미이해 시 AI 자동으로 처리
    if ($('qrChipVoiceAuto')) $('qrChipVoiceAuto').onclick = function () {
      setMode('text');
      try {
        // ⌨️ 말로 기록할 때는 키보드를 올리지 않는다 (focus() 금지 — startOn 이 열린 키보드를 내리고 음성 바를 띄운다)
        if (window.WooriVoiceInput && typeof window.WooriVoiceInput.startOn === 'function') window.WooriVoiceInput.startOn($('qrText'));
        else if (window.WooriVoiceInput && typeof window.WooriVoiceInput.startFor === 'function') window.WooriVoiceInput.startFor($('qrText'), { force: true });
      } catch (e2) {}
    };
    $('qrChipReceipt').onclick = function () { try { $('qrReceiptFile').value = ''; $('qrReceiptFile').click(); } catch (e) {} };
    $('qrChipPhoto').onclick = function () { try { $('qrPhotoFile').value = ''; $('qrPhotoFile').click(); } catch (e) {} };
    if ($('qrAiReceiptBtn')) $('qrAiReceiptBtn').onclick = function () { try { $('qrReceiptFile').value = ''; $('qrReceiptFile').click(); } catch (e) {} };
    if ($('qrAiPhotoBtn')) $('qrAiPhotoBtn').onclick = function () { try { $('qrPhotoFile').value = ''; $('qrPhotoFile').click(); } catch (e) {} };
    if ($('qrAiLiveBtn')) $('qrAiLiveBtn').onclick = function () {
      try { close(true); } catch (e) {}
      setTimeout(function () { try { if (window.WooriLiveScan && typeof WooriLiveScan.open === 'function') WooriLiveScan.open(); } catch (e2) {} }, 90);
    };
    $('qrReceiptFile').onchange = function () { onPickFiles(this.files); };
    $('qrPhotoFile').onchange = function () { onPickFiles(this.files); };
    $('qrText').setAttribute('data-vi-force', '1');   // 🎤은 항상 이 칸(#qrText)으로 — 다른 칸의 이전 포커스를 따르지 않는다
    $('qrText').addEventListener('input', function () { onTextInput(); });
    $('qrText').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (QR && QR.state === 'preview') save(); else analyzeNow(); }
    });
    // 🎤 통합 입력줄 옆 마이크 — #qrText 에 말로 받아쓰기 (사진·스캔과 함께 열려 있음 · v1.0.213)
    if ($('qrMicBtn')) $('qrMicBtn').onclick = function () {
      var mb = $('qrMicBtn');
      try {
        var VI = window.WooriVoiceInput;
        if (VI && typeof VI.isListening === 'function' && VI.isListening()) { if (typeof VI.cancel === 'function') VI.cancel(); mb.classList.remove('listening'); return; }
        if (VI && typeof VI.startOn === 'function') { VI.startOn($('qrText')); mb.classList.add('listening'); }
        else if (VI && typeof VI.startFor === 'function') { VI.startFor($('qrText'), { force: true }); mb.classList.add('listening'); }
      } catch (eM) {}
    };
    $('qrSaveBtn').onclick = function () {
      if (QR && QR.state === 'preview') { save(); return; }
      if (QR && QR.state === 'command_done') { try { close(); } catch (e) { try { var ov2 = document.getElementById(OVERLAY_ID); if (ov2) ov2.classList.remove('open'); } catch (e2) {} } return; }
      analyzeNow();
    };
  }

  function setMode(m) {
    mode = m;
    $('qrChipText').classList.toggle('on', m === 'text');
    $('qrChipPhoto').classList.toggle('on', m === 'photo');
    var rc = $('qrChipReceipt'); if (rc) rc.classList.toggle('on', m === 'photo');
    applyModeView();
  }

  /** v1.0.213 통합 입력: 사진 모드에서도 #qrText·마이크를 접지 않는다. 사진 버튼 3종만 작은 칩으로 펼친다. */
  function applyModeView() {
    try {
      var ta = $('qrText');
      var box = $('qrAiPhotoBox');
      var isPhoto = (mode === 'photo');
      if (ta) ta.style.display = '';        // ⛔ 절대 접지 않음
      var mic = $('qrMicBtn'); if (mic) mic.style.display = '';
      if (box) box.classList.toggle('show', isPhoto);
    } catch (e) {}
  }

  function resetState() {
    QR = { state: 'idle', text: '', image: null, thumb: '', photos: [], basket: null, scanBase: null, basketText: '', overdue: null, overdueChoice: '', actions: [], unchecked: {}, _previewActsRef: null, source: '', summary: '', questions: [], answers: [], previous: null, error: '', saved: null, ruleCommands: null, recordText: '', ruleResults: null, pendingActions: null, pendingSummary: '', aiConfirmLead: '', commandCandidates: null, commandResult: null, commandPhrase: '', commandResidual: '', answer: null };
    mode = 'text';
    var t = $('qrText'); if (t) t.value = '';
    var pr = $('qrPhotoRow'); if (pr) pr.style.display = 'none';
    var pv = $('qrPhotoPrev'); if (pv) pv.innerHTML = '🖼️';
    var pn = $('qrPhotoNote'); if (pn) pn.textContent = '사진을 고르면 AI가 영수증·제품·약통을 읽어요.';
    ['qrChipText', 'qrChipPhoto', 'qrChipReceipt'].forEach(function (id) { var el = $(id); if (el) el.classList.toggle('on', id === 'qrChipText'); });
    applyModeView();
    renderThumbs(); renderChips(); render();
  }

  /* ---------------- 📝 v1.0.215 #43199 — 작성 중 실수 닫힘 방지 + 임시저장(draft) ---------------- */
  var QR_DRAFT_KEY = 'pjs_qr_draft_v1';
  var _qrDraftTimer = null;
  function qrHasDraftContent() {
    try {
      if (!QR || QR.state === 'saved') return false;
      if (QR.text && String(QR.text).trim()) return true;
      if (QR.photos && QR.photos.length) return true;
      if (QR.basket && ((QR.basket.items && QR.basket.items.length) || QR.basket.receipt)) return true;
      return false;
    } catch (e) { return false; }
  }
  function qrSaveDraftNow() {
    try {
      if (!qrHasDraftContent()) { try { localStorage.removeItem(QR_DRAFT_KEY); } catch (e0) {} return; }
      var ph = (QR.photos || []).slice(0, 6).map(function (p) { return { dataUrl: p.dataUrl, thumb: p.thumb || '', mimeType: p.mimeType || 'image/jpeg', name: p.name || '' }; });
      var payload = { text: String(QR.text || ''), photos: ph, basket: QR.basket || null, at: Date.now() };
      try { localStorage.setItem(QR_DRAFT_KEY, JSON.stringify(payload)); }
      catch (eQ) { try { localStorage.setItem(QR_DRAFT_KEY, JSON.stringify({ text: payload.text, photos: [], basket: payload.basket || null, at: Date.now() })); } catch (e2) {} }
    } catch (e) {}
  }
  function qrScheduleDraft() { try { clearTimeout(_qrDraftTimer); _qrDraftTimer = setTimeout(qrSaveDraftNow, 250); } catch (e) {} }
  function qrClearDraft() { try { localStorage.removeItem(QR_DRAFT_KEY); } catch (e) {} try { clearTimeout(_qrDraftTimer); } catch (e2) {} }
  function qrReadDraft() { try { var d = JSON.parse(localStorage.getItem(QR_DRAFT_KEY) || 'null'); return (d && ((String(d.text || '').trim()) || (d.photos && d.photos.length) || (d.basket && ((d.basket.items && d.basket.items.length) || d.basket.receipt)))) ? d : null; } catch (e) { return null; } }
  function closeQrDiscardDialog() { var el = $('qrDiscardConfirm'); if (el && el.parentNode) el.parentNode.removeChild(el); }
  function qrAskDiscard() {
    closeQrDiscardDialog();
    qrSaveDraftNow();
    var wrap = document.createElement('div');
    wrap.id = 'qrDiscardConfirm'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:rgb(15 23 42 / .5);display:flex;align-items:center;justify-content:center;padding:18px;';
    wrap.innerHTML = '<div style="width:100%;max-width:330px;background:#fff;border-radius:18px;padding:16px 14px 12px;box-shadow:0 18px 50px rgb(0 0 0 / .25);color:#16241e;font-family:inherit;">' +
      '<div id="qrDiscardTitle" style="font-size:15px;font-weight:900;line-height:1.4;">📝 작성 중인 내용을 버릴까요?</div>' +
      '<div style="margin-top:6px;font-size:12.5px;line-height:1.5;color:#4E625A;">임시저장하면 다음에 열었을 때 이어서 쓸 수 있어요.</div>' +
      '<div style="display:flex;flex-direction:column;gap:7px;margin-top:12px;">' +
      '<button type="button" class="btn-primary" id="qrDiscardKeep" style="height:42px;font-size:13.5px;border-radius:12px;">📝 임시저장하고 닫기</button>' +
      '<button type="button" class="btn-soft" id="qrDiscardDrop" style="height:40px;font-size:13px;border-radius:12px;">🗑️ 버리고 닫기</button>' +
      '<button type="button" class="btn-soft accent" id="qrDiscardStay" style="height:40px;font-size:13px;border-radius:12px;">← 계속 작성</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    $('qrDiscardKeep').onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} qrSaveDraftNow(); closeQrDiscardDialog(); close(true); };
    $('qrDiscardDrop').onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} try { clearTimeout(_qrDraftTimer); _qrDraftTimer = null; } catch (eT0) {} qrClearDraft(); try { window.__pjsQuickBasket = null; } catch (e1) {} try { if (QR) { QR.text = ''; QR.photos = []; QR.thumb = ''; QR.image = null; QR.basket = null; } if ($('qrText')) $('qrText').value = ''; } catch (e2) {} closeQrDiscardDialog(); close(true); try { qrClearDraft(); } catch (e3) {} };
    $('qrDiscardStay').onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} closeQrDiscardDialog(); };
    wrap.addEventListener('click', function (ev) { if (ev.target === wrap) closeQrDiscardDialog(); });
  }

  /* ---------------- 열기 · 닫기 ---------------- */
  function open(opts) {
    opts = opts || {};
    ensureDom();
    if (!QR || QR.state === 'saved') resetState();
    syncBasketFromGlobal();
    // 📝 v1.0.215 #43199 — 임시저장해 둔 작성 내용이 있고 지금 비어 있으면 이어서 불러오기
    if (!opts.noDraft && !qrHasDraftContent()) {
      var dr = qrReadDraft();
      if (dr) {
        try {
          QR.text = String(dr.text || ''); if ($('qrText')) $('qrText').value = QR.text;
          QR.photos = Array.isArray(dr.photos) ? dr.photos : [];
          QR.thumb = (QR.photos[0] && QR.photos[0].thumb) || ''; QR.image = (QR.photos[0] && QR.photos[0].dataUrl) || null;
          if (dr.basket && dr.basket.items && dr.basket.items.length) { QR.basket = dr.basket; QR.scanBase = cloneSession(dr.basket); QR._adoptedGlobalId = null; }
          if (QR.photos.length) mode = 'photo';
          setTimeout(function () { try { toast('📝 작성 중이던 내용을 불러왔어요'); } catch (eT) {} }, 150);
        } catch (eDr) {}
      }
    }
    var ov = $(OVERLAY_ID);
    ov.classList.add('open');
    document.documentElement.classList.add('qr-open');
    try { if ($('qrMicBtn')) $('qrMicBtn').classList.remove('listening'); } catch (eMc) {}
    if (opts.native) nativeSession = true;
    var nat = nativeSession;
    document.documentElement.classList.toggle('qr-native', nat);
    nativeOpening = nat;
    sessionStart = (opts.start === 'ai' || opts.start === 'voice') ? opts.start : 'line';
    setMode(sessionStart === 'ai' ? 'photo' : 'text');
    renderThumbs(); renderChips();
    render();
    if (sessionStart === 'line') {
      setTimeout(function () { try { if ($('qrText') && mode === 'text') $('qrText').focus(); } catch (e) {} }, 60);
    } else if (sessionStart === 'voice') {
      // 퀵 바 [음성] — 팝업이 뜨자마자 음성 입력 시작 (대상은 항상 #qrText · 키보드는 올리지 않는다)
      setTimeout(function () { startVoiceFromNative(0); }, 140);
    }
  }

  /* ---------------- 🧺 v1.0.213 다중 장바구니 연동 ---------------- */
  function MB() { return window.WooriMultiBasket || null; }
  function cloneSession(s) {
    try { return JSON.parse(JSON.stringify(s)); } catch (e) { return s; }
  }
  /** 실시간 스캔에서 쌓인 전역 바구니(window.__pjsQuickBasket)를 이 팝업으로 가져온다 */
  function syncBasketFromGlobal() {
    try {
      var MBk = MB(); if (!MBk) return;
      if (!QR) return;
      if (!QR.basket) QR.basket = MBk.newSession();
      var g = window.__pjsQuickBasket;
      if (g && ((g.items && g.items.length) || g.receipt)) {
        // 이미 같은 전역 바구니를 가져갔으면 다시 합치지 않는다
        if (QR._adoptedGlobalId !== g.id) {
          QR.basket = g; QR._adoptedGlobalId = g.id;
          QR.scanBase = cloneSession(g);
        }
      }
    } catch (e) {}
  }
  function basketHasContent() {
    try { return !!(QR && QR.basket && ((QR.basket.items && QR.basket.items.length) || QR.basket.receipt)); } catch (e) { return false; }
  }
  function chipTextOf(it) {
    var icon = it.kind === 'fridge_item' ? (it.zone === 'freezer' ? '🧊' : '❄️') : (it.kind === 'pantry_item' ? (it.cat === 'bath' ? '🧻' : '📦') : '💊');
    var t = icon + ' ' + it.name + (Number(it.qty) > 1 ? ' ×' + it.qty : '') + (it.expiry ? ' · ~' + it.expiry : '');
    if (it.promo) t += ' · ' + it.promo;
    return t;
  }
  function renderThumbs() {
    var strip = $('qrThumbStrip'); if (!strip) return;
    var ph = (QR && QR.photos) || [];
    if (!ph.length) { strip.style.display = 'none'; strip.innerHTML = ''; return; }
    strip.style.display = 'flex';
    strip.innerHTML = ph.map(function (p, i) {
      return '<div class="qr-thumb" data-thumb-i="' + i + '"><img src="' + esc(p.thumb || p.dataUrl) + '" alt="첨부 사진 ' + (i + 1) + '"><button type="button" class="qr-thumb-x" data-thumb-del="' + i + '" aria-label="사진 빼기">✕</button></div>';
    }).join('') + '<button type="button" class="qr-thumb-add" data-thumb-add="1" aria-label="사진 더 추가">＋</button>';
    Array.prototype.forEach.call(strip.querySelectorAll('[data-thumb-del]'), function (b) {
      b.onclick = function (ev) {
        try { ev.stopPropagation(); } catch (e) {}
        var i = Number(b.dataset.thumbDel); if (!QR || !QR.photos) return;
        QR.photos.splice(i, 1);
        QR.thumb = (QR.photos[0] && QR.photos[0].thumb) || '';
        QR.image = (QR.photos[0] && QR.photos[0].dataUrl) || null;
        if (!QR.photos.length && mode === 'photo') setMode('text');
        renderThumbs(); renderChips(); render();
        try { if (window.WooriAppHooks && WooriAppHooks.toast) WooriAppHooks.toast('사진 ' + QR.photos.length + '장 남았어요'); } catch (e2) {}
      };
    });
    var add = strip.querySelector('[data-thumb-add]');
    if (add) add.onclick = function () { try { $('qrPhotoFile').value = ''; $('qrPhotoFile').click(); } catch (e) {} };
  }
  function renderChips() {
    var strip = $('qrChipStrip'); if (!strip) return;
    var b = QR && QR.basket;
    var items = (b && b.items) || [];
    var un = (b && b.unmatched) || [];
    var r = b && b.receipt;
    if (!items.length && !un.length && !r) { strip.style.display = 'none'; strip.innerHTML = ''; return; }
    strip.style.display = 'flex';
    var html = '';
    if (r) html += '<span class="qr-scan-chip" data-chip-receipt="1">🧾 ' + esc((r.merchant || '영수증') + ' · ' + Number(r.total || 0).toLocaleString('ko-KR') + '원') + '<button type="button" class="qr-chip-x" data-chip-receipt-del="1" aria-label="영수증 빼기">✕</button></span>';
    html += items.map(function (it, i) {
      if (it._discard) return '';
      var warn = it.needCheck || it.overdue;
      return '<span class="qr-scan-chip' + (warn ? ' warn' : '') + '" data-chip-i="' + i + '">' +
        (it.needCheck ? '<span class="qr-needcheck-dot" aria-hidden="true"></span>' : '') +
        '<button type="button" class="qr-chip-txt" data-chip-edit="' + i + '" title="탭해서 이름 고치기">' + esc(chipTextOf(it)) + '</button>' +
        '<button type="button" class="qr-chip-x" data-chip-del="' + i + '" aria-label="칩 빼기">✕</button></span>';
    }).join('');
    html += un.map(function (u, i) {
      return '<span class="qr-scan-chip warn" data-chip-un="' + i + '"><span class="qr-needcheck-dot" aria-hidden="true"></span>확인 필요: ' + esc(u.text || '') + '<button type="button" class="qr-chip-x" data-chip-un-del="' + i + '" aria-label="지우기">✕</button></span>';
    }).join('');
    strip.innerHTML = html;
    // 칩 ✕ 빼기
    Array.prototype.forEach.call(strip.querySelectorAll('[data-chip-del]'), function (btn) {
      btn.onclick = function () {
        var i = Number(btn.dataset.chipDel); if (!b || !b.items[i]) return;
        b.items.splice(i, 1); QR.basketText = ''; renderChips(); render();
        try { if (b.items.length === 0 && !b.receipt) { window.__pjsQuickBasket = null; } } catch (e) {}
      };
    });
    Array.prototype.forEach.call(strip.querySelectorAll('[data-chip-un-del]'), function (btn) {
      btn.onclick = function () { var i = Number(btn.dataset.chipUnDel); if (b && b.unmatched) b.unmatched.splice(i, 1); renderChips(); };
    });
    var rdel = strip.querySelector('[data-chip-receipt-del]');
    if (rdel) rdel.onclick = function () { if (b) b.receipt = null; renderChips(); render(); };
    // 칩 탭 → 이름 인라인 수정 (1탭 수정)
    Array.prototype.forEach.call(strip.querySelectorAll('[data-chip-edit]'), function (btn) {
      btn.onclick = function () { beginChipEdit(Number(btn.dataset.chipEdit)); };
    });
  }
  function beginChipEdit(i) {
    var b = QR && QR.basket; if (!b || !b.items[i]) return;
    var strip = $('qrChipStrip'); if (!strip) return;
    var chip = strip.querySelector('[data-chip-i="' + i + '"]'); if (!chip) return;
    var it = b.items[i];
    chip.innerHTML = '<input type="text" class="qr-chip-edit" value="' + esc(it.name) + '" aria-label="품목 이름 수정">';
    var inp = chip.querySelector('input'); if (!inp) return;
    try { inp.focus(); inp.select(); } catch (e) {}
    var done = false; var bornAt = Date.now();
    function commit() {
      if (done) return;
      var v = String(inp.value || '').trim();
      if (v && v !== it.name) {
        done = true;
        it.name = v; it.needCheck = false; it.why = '';
        // 이름이 바뀌면 보관 위치 다시 추론 (명시 위치가 없을 때만)
        if (!it.explicitLoc) {
          var MBk = MB(); var st = MBk ? MBk.inferStorage(v, {}) : null;
          if (st) { it.kind = st.kind; it.zone = st.zone; it.loc = st.loc; it.cat = st.cat || ''; it.via = st.via; }
        }
        QR.basketText = ''; QR._basketDoneText = '';
        if (QR.scanBase) QR.scanBase = cloneSession(QR.basket);
        if (QR.state === 'preview') { var acts = MB() ? MB().buildActions(QR.basket, { today: todayIso(), owner: qrOwner() }) : null; if (acts) { QR.actions = acts; QR._previewActsRef = null; } }
        try { if (window.WooriAppHooks && WooriAppHooks.toast) WooriAppHooks.toast('✏️ ' + v + ' 로 고쳤어요'); } catch (e2) {}
        renderChips(); render();
      } else { done = true; renderChips(); }
    }
    inp.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); commit(); } else if (ev.key === 'Escape') { done = true; renderChips(); } };
    // 막 만든 직후의 blur(헤드리스·포커스 튐)는 무시하고 다시 포커스 — 진짜로 다른 곳을 누른 뒤 0.3초 지나면 저장
    inp.onblur = function () {
      setTimeout(function () {
        if (done || !document.body.contains(inp)) return;
        if (Date.now() - bornAt < 300) { try { inp.focus(); } catch (e) {} return; }
        commit();
      }, 60);
    };
    inp.onclick = function (ev) { try { ev.stopPropagation(); } catch (e) {} };
  }
  function qrOwner() {
    try { var p = JSON.parse(LS.getItem('people_names') || '[]'); if (Array.isArray(p) && p[0]) return String(p[0]); } catch (e) {}
    return '원준';
  }

  /** 상단 알림 1줄 퀵 바 알약 → openFromNative('line' | 'ai' | 'voice') · 위젯 「🎙️ 말로 시키기」도 여기로(voice) */
  function openFromNative(start) {
    var s = (typeof start === 'string' && start) ? start : ((start && start.start) || 'line');
    if (s === 'gamja') { try { if (window.WooriGamjaFab && WooriGamjaFab.open) { WooriGamjaFab.open(); return true; } } catch (eG) {} s = 'voice'; }
    if (s === 'voice') {
      // 🎙️ 음성 우선(상단바 퀵 바·홈 위젯 「말로 시키기」) — 받아 적기 시트(#quickRecordOverlay)를 먼저 띄우지 않는다.
      //     먼저 감자 말풍선에서 말을 듣고 “질문·명령 vs 기록”을 판별한 뒤, 기록일 때만 시트를 연다.
      ensureDom();
      nativeSession = true; nativeOpening = true;
      document.documentElement.classList.add('qr-native');
      sessionStart = 'voice';
      try {
        if (window.WooriGamjaFab && typeof WooriGamjaFab.openVoiceFromNative === 'function') { WooriGamjaFab.openVoiceFromNative(); return true; }
      } catch (eGv2) {}
      open({ native: true, start: 'voice' });
      return true;
    }
    if (s !== 'ai' && s !== 'voice') s = 'line';
    open({ native: true, start: s });
    return true;
  }

  /** 🐱 감자 두뇌가 만든 항목(복합 문장 포함)을 미리보기로 바로 열기 — 확인 후 [기록하기]로 저장 */
  function presentActions(actions, opts) {
    opts = opts || {};
    ensureDom();
    if (!QR) resetState();
    var ov = $(OVERLAY_ID);
    ov.classList.add('open');
    document.documentElement.classList.add('qr-open');
    if (!nativeSession) { document.documentElement.classList.remove('qr-native'); nativeOpening = false; }
    sessionStart = 'line';
    setMode('text');
    seq++;
    QR.state = 'preview';
    QR.source = opts.source || 'free';
    QR.summary = opts.summary || '';
    QR.text = String(opts.text || '');
    QR.recordText = QR.text;
    QR.actions = Array.isArray(actions) ? actions : [];
    QR.unchecked = {}; QR._previewActsRef = null;
    QR.error = ''; QR.questions = []; QR.answers = []; QR.pendingActions = null;
    QR.commandResult = null; QR.answer = null;
    try { if ($('qrText')) $('qrText').value = QR.text; } catch (e) {}
    render();
    return true;
  }

  /** 🐱 감자 말풍선·상단바·위젯에서 받아쓴 문장을 그대로 빠른 기록 파이프라인으로 넘긴다 (0원 → AI 폴백) */
  function runText(text) {
    ensureDom();
    if (!QR || QR.state === 'saved') resetState();
    var ov = $(OVERLAY_ID);
    ov.classList.add('open');
    document.documentElement.classList.add('qr-open');
    if (!nativeSession) { document.documentElement.classList.remove('qr-native'); nativeOpening = false; }
    sessionStart = 'line';
    setMode('text');
    try { if ($('qrText')) $('qrText').value = String(text == null ? '' : text); } catch (e) {}
    if (QR) QR.text = String(text == null ? '' : text);
    analyzeNow();
    return true;
  }

  /** 빠른 기록 팝업의 #qrText 를 대상으로 음성 입력을 바로 시작한다.
   *  · data-vi-wrap / data-vi-row 여부와 상관없이 startOn(#qrText) 로 확실히 #qrText에 받아 적는다.
   *  · 붙을 때까지 잠깐 재시도 */
  function startVoiceFromNative(tries) {
    tries = tries || 0;
    try {
      var el = $('qrText');
      if (el && window.WooriVoiceInput) {
        // ⌨️ focus() 하지 않는다 — startOn 이 타깃(#qrText)을 고정하고 열린 키보드를 blur() 로 내린다
        if (typeof window.WooriVoiceInput.startOn === 'function') {
          window.WooriVoiceInput.startOn(el);
          return;
        }
        if (typeof window.WooriVoiceInput.startFor === 'function') {
          window.WooriVoiceInput.startFor(el, { force: true });
          return;
        }
      }
    } catch (e) {}
    if (tries < 12) setTimeout(function () { startVoiceFromNative(tries + 1); }, 150);
  }

  function close(force) {
    // 📝 v1.0.215 #43199 — 사진·스캔칩·입력글이 있으면 당겨 닫기·배경 터치·✕·뒤로가기로 바로 닫지 않고 확인
    force = (force === true);   // onclick 이벤트 객체가 첫 인자로 들어와도 강제 닫기로 오해하지 않는다
    try { if (!force && qrHasDraftContent()) { qrSaveDraftNow(); qrAskDiscard(); return; } } catch (eG) {}
    try { if (force) { clearTimeout(_qrDraftTimer); _qrDraftTimer = null; } } catch (eT1) {}
    closeQrDiscardDialog();
    var ov = $(OVERLAY_ID);
    if (ov) ov.classList.remove('open');
    document.documentElement.classList.remove('qr-open');
    debounceTimer && clearTimeout(debounceTimer);
    if (nativeSession || nativeOpening) {
      callNative('closeQuickRecord', {});
    }
    document.documentElement.classList.remove('qr-open');
    document.documentElement.classList.remove('qr-native');
    try { if ($('qrMicBtn')) $('qrMicBtn').classList.remove('listening'); } catch (eMc2) {}
    nativeSession = false; nativeOpening = false;
    sessionStart = 'line';
    // 닫을 때 저장 안 한 바구니·스캔 기준를 비운다 (다음에 열면 새 세션 · 전역 스캔 바구니는 남아 있으면 다시 불러옴)
    try { if (QR) { QR.state = 'idle'; QR.basket = null; QR.scanBase = null; QR._adoptedGlobalId = null; QR.basketText = ''; QR._basketDoneText = ''; QR.overdue = null; QR.overdueChoice = ''; QR.photos = []; QR.thumb = ''; QR.image = null; } } catch (e) {}
    try { renderChips(); renderThumbs(); } catch (e2) {}
  }
  /** 🐱 상단바·위젯 음성(투명 액티비티)에서 감자 말풍선만 닫혔을 때 — 시트가 안 떠 있으면 액티비티도 닫는다 */
  function finishNativeIfIdle() {
    try { if (nativeSession && !isOpen()) close(true); } catch (e) {}
  }

  function isOpen() {
    var ov = $(OVERLAY_ID);
    return !!(ov && ov.classList.contains('open'));
  }

  /* ---------------- 입력 → 하이브리드 인식 ---------------- */
  function onTextInput() {
    if (!QR) resetState();
    QR.text = String($('qrText').value || '');
    QR.questions = []; QR.answers = []; QR.previous = null;
    QR.ruleCommands = null; QR.recordText = ''; QR.ruleResults = null;
    QR.pendingActions = null; QR.pendingSummary = ''; QR.aiConfirmLead = '';
    QR.basketText = '';
    if (debounceTimer) clearTimeout(debounceTimer);
    var txt = QR.text.trim();
    if (!txt) { seq++; QR.state = 'idle'; QR.actions = []; QR.source = ''; QR.error = ''; render(); return; }
    // 짧게 타이핑하는 동안에는 안내만, 550ms 멈추면 인식 시작
    QR.state = 'typing';
    render();
    debounceTimer = setTimeout(function () { analyzeNow(); }, 550);
  }

  /** 🗣️ 학습 규칙 명령 해석 — WooriAILearningRules.interpretCommand 에 위임 */
  function parseRuleCommand(txt) {
    try {
      var L = window.WooriAILearningRules;
      if (L && typeof L.interpretCommand === 'function') return L.interpretCommand(txt, ruleCtx());
    } catch (e) {}
    return null;
  }
  function ruleCtx() {
    try {
      if (window.WooriAIApp) return { categories: window.WooriAIApp.categories || [], methods: window.WooriAIApp.methods || [] };
    } catch (e) {}
    return {};
  }
  function applyRuleCommandsNow(commands) {
    var L = window.WooriAILearningRules;
    if (!L || typeof L.applyCommands !== 'function') return [];
    var applied = L.applyCommands(commands, ruleCtx());
    return (L.describeResults ? L.describeResults(applied) : []) || [];
  }
  function ruleCommandPreviewLines(commands) {
    var out = [];
    (commands || []).forEach(function (c) {
      if (!c) return;
      if (c.action === 'delete') { out.push('🧠 학습 규칙 지움: ' + c.keyword); return; }
      var res = c.field === 'fixed' ? (c.result === '1' ? '고정비' : '변동비') : (c.field === 'no_stock' ? '재고에 넣지 않음' : String(c.result || ''));
      if (c.field === 'tab') { res = ({ 'fridge:freezer': '🧊 냉동', 'fridge:fridge': '🧊 냉장', 'pantry': '📦 팬트리', 'med': '💊 약·영양제', 'subs': '🔁 구독·고정비', 'gamja': '🐾 반려동물', 'car': '🚗 차량' })[c.result] || c.result; }
      out.push('🧠 ' + c.keyword + ' → ' + res);
    });
    return out;
  }

  function analyzeNow(skipCommand) {
    if (!QR) return;
    if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
    if (QR.state === 'saved') return;
    QR.text = String(($('qrText') && $('qrText').value) || QR.text || '');
    var txt = QR.text.trim();
    var hasPhotos = !!(QR.photos && QR.photos.length);
    if (!hasPhotos && !basketHasContent() && !txt) { QR.state = 'idle'; render(); return; }
    if (QR.image) { analyzeByAi(false); return; }
    // 🗣️ 0차: 말·글로 학습 규칙 명령(기억해/지워/넣지 마) — 기록 문장과 섞여 있으면 명령만 떼어낸다
    if (!skipCommand) {
      var rcmd = parseRuleCommand(txt);
      if (rcmd && rcmd.hasCommand) {
        var rresidual = String(rcmd.residualText || '').trim();
        if (!rresidual) {
          // 순수 명령 — 바로 WooriAILearningRules 에 추가·수정·삭제하고 피드백 카드
          seq++;
          var rlines = applyRuleCommandsNow(rcmd.commands);
          QR.state = 'rule_saved';
          QR.source = 'rule';
          QR.ruleResults = rlines;
          QR.actions = []; QR.error = ''; QR.questions = [];
          QR.ruleCommands = null; QR.recordText = '';
          render();
          reloadApp();
          if (rlines.length) toast(rlines[0]);
          return;
        }
        // 기록 + 명령 혼합 — 명령은 저장 버튼을 누를 때 함께 반영, 남은 문장은 기록 파서로
        QR.ruleCommands = rcmd.commands;
        QR.recordText = rresidual;
        analyzeText(rresidual, false);
        return;
      }
    }
    QR.ruleCommands = null; QR.recordText = txt;
    analyzeText(txt, skipCommand);
  }

  /** 🐱 감자 두뇌 (0원 로컬) — 조회·길잡이·수정·삭제·복합·되돌리기·사진·유통기한 */
  function gamjaTry(txt) {
    if (!txt || !window.WooriGamjaBrain) return false;
    var gInt = null;
    try { gInt = window.WooriGamjaBrain.interpret(txt); } catch (eG) { gInt = null; }
    if (!gInt || !gInt.kind || gInt.kind === 'none') return false;
    if (gInt.kind === 'actions') {
      seq++;
      QR.state = 'preview'; QR.source = 'free';
      QR.summary = '🐱 감자가 0원으로 나눠 적었어요 — 확인 후 저장해 주세요';
      QR.actions = gInt.actions || []; QR.unchecked = {}; QR._previewActsRef = null;
      QR.error = ''; QR.questions = []; QR.commandResult = null; QR.answer = null;
      render();
      return true;
    }
    var res = null;
    try { res = window.WooriGamjaBrain.execute(gInt); } catch (eX) { res = null; }
    if (!res) return false;
    if (res.needsPhotoChoice || gInt.kind === 'photo') {
      seq++;
      QR.state = 'photo_choice'; QR.source = 'free';
      QR.error = ''; QR.actions = []; QR.questions = [];
      QR.summary = '📷 사진 촬영이나 캡처 이미지가 필요해 보여요! 어떻게 올릴까요?';
      render();
      return true;
    }
    if (res.needsContextChoice || gInt.kind === 'context-ask') {
      seq++;
      QR.state = 'context_ask'; QR.source = 'free';
      QR.contextAsk = { name: (res.stateName || gInt.name || ''), text: gInt.text || txt };
      QR.error = ''; QR.actions = []; QR.questions = [];
      QR.summary = '🐾 ‘' + QR.contextAsk.name + '’ — 반려동물일까요, 식재료일까요?';
      render();
      return true;
    }
    seq++;
    QR.error = ''; QR.actions = []; QR.questions = []; QR.unchecked = {};
    if (gInt.kind === 'answer' || gInt.kind === 'guide') {
      QR.state = 'answer'; QR.source = 'free';
      QR.answer = { icon: res.icon || '🐱', title: res.title || '', lines: res.lines || [] };
      render();
      if (res.tab && window.WooriAppHooks && WooriAppHooks.switchHub) { try { WooriAppHooks.switchHub(res.tab); } catch (eSw) {} }
      if (res.focusSel) setTimeout(function () { try { var el = document.querySelector(res.focusSel); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); } catch (eF) {} }, 120);
      return true;
    }
    QR.state = 'command_done'; QR.source = 'free';
    QR.commandResult = { id: gInt.kind, icon: res.icon || '✨', label: res.title || '', message: res.message || ((res.lines || []).join(' · ')), lines: (res.lines || []).slice(0, 8), learned: false, undoable: !!(res.undo || res.undoable), tab: res.tab || (gInt.kind === 'expiry' ? 'fridge' : 'ledger') };
    QR.summary = (gInt.kind === 'undo' || gInt.kind === 'edit' || gInt.kind === 'delete' || gInt.kind === 'expiry') ? '' : (QR.summary || '');
    render();
    try { if (window.WooriGamjaFab && WooriGamjaFab.refresh) WooriGamjaFab.refresh(); } catch (eR) {}
    return true;
  }

  /** 🧺 v1.0.213 — 다중 장바구니 세션 → 1장 통합 확인표 미리보기. 처리했으면 true */
  function basketTry(txt) {
    var MBk = MB(); if (!MBk) return false;
    if (!QR.basket) QR.basket = MBk.newSession();
    if (QR._basketDoneText && QR._basketDoneText === txt && QR.state === 'preview' && QR.basketText === txt) return true;
    var scanBase = QR.scanBase || MBk.newSession();
    var b = cloneSession(scanBase);
    var baseCount = (b.items || []).length + (b.receipt ? 1 : 0);
    var today = todayIso();
    if (txt) {
      var looksMoney = /\d[\d,]*\s*(?:원|만\s*원|천\s*원)/.test(txt);
      if (looksMoney && baseCount === 0) return false;      // 가계부 금액 한 줄은 기존 파서로
      var tmp = MBk.newSession(); MBk.addUtterance(tmp, txt, { today: today });
      var basketish = (tmp.items && tmp.items.length >= 2) || /(?:넣어|넣고|넣어줘|담아|담고|놓아|두고|샀어|샀다|샀음|샀어요|샀고|샀는데|까지|까지야|증정|\d\s*\+\s*\d)/.test(txt);
      if (!basketish && baseCount === 0) return false;
      MBk.addUtterance(b, txt, { today: today });
    }
    if (!((b.items && b.items.length) || b.receipt)) return false;
    QR.basket = b; QR.basketText = txt; QR._basketDoneText = txt; QR._scanAdopted = b.id;
    pushBasketPreview(b);
    return true;
  }
  function pushBasketPreview(b) {
    var MBk = MB(); if (!MBk) return;
    var acts = MBk.buildActions(b, { today: todayIso(), owner: qrOwner() });
    if (!acts.length) return;
    acts.forEach(function (a, i) { a._id = 'qract_b' + i + '_' + Date.now().toString(36); a._originSource = 'free'; a._originKind = a.kind; });
    seq++;
    QR.state = 'preview'; QR.source = 'free';
    QR.summary = MBk.summaryLine(b, { today: todayIso() }).line;
    QR.actions = acts; QR.unchecked = {}; QR._previewActsRef = null;
    QR.error = ''; QR.questions = []; QR.commandResult = null; QR.answer = null;
    QR.overdue = MBk.overdueQuestion(b, todayIso());
    QR.overdueChoice = '';
    try { renderChips(); } catch (eRc0) {}
    render();
  }

  /** 🗣️ 말로 앱 기능 명령 + 0원 로컬 파서 → (전용판) 이해 못 하거나 복합 문장이면 자동 AI 전환 */
  function analyzeText(txt, skipCommand) {
    // 🧺 v1.0.213 다중 장바구니 세션 — 스캔 칩·다품목·보관 발화를 1장 통합 확인표로 먼저
    if (!skipCommand) { try { if (basketTry(txt)) return; } catch (eBt) {} }
    // 🐱 감자 두뇌 (0원 로컬) — 어느 탭에서 불러도 조회·수정·삭제·이동·복합·되돌리기·사진·유통기한을 먼저 처리
    if (!skipCommand && txt) { try { if (gamjaTry(txt)) return; } catch (eGamja) {} }
    // 🗣️ 말로 앱 기능·설정 제어 (0원 로컬) — 확실하면 바로 실행, 모호하면 후보 버튼 확인 팝업
    if (!skipCommand && txt && window.WooriAppCommands) {
      var cmdRes = null;
      try { cmdRes = window.WooriAppCommands.interpret(txt); } catch (eCmd) { cmdRes = null; }
      if (cmdRes && cmdRes.hasCommand) {
        if (cmdRes.ambiguous && cmdRes.candidates && cmdRes.candidates.length) {
          seq++;
          QR.state = 'command_confirm';
          QR.source = 'command';
          QR.commandCandidates = cmdRes.candidates;
          QR.commandPhrase = txt;
          QR.commandResidual = cmdRes.residualText || '';
          QR.error = ''; QR.actions = []; QR.questions = [];
          render();
          return;
        }
        if (cmdRes.command && cmdRes.command.id) {
          var cmdMsg = runQrAppCommand(cmdRes.command.id);
          var residual = String(cmdRes.residualText || '').trim();
          if (residual && /\d/.test(residual)) {
            // 기록 문장과 섞여 있으면 명령만 실행하고 남은 문장은 계속 기록으로 인식
            toast(cmdMsg || ('✅ ' + cmdRes.command.label));
            QR.text = residual;
            QR.recordText = residual;
            try { if ($('qrText')) $('qrText').value = residual; } catch (eR) {}
            setTimeout(function () { try { analyzeNow(true); } catch (eA) {} }, 0);
            return;
          }
          seq++;
          QR.state = 'command_done';
          QR.source = 'command';
          QR.commandResult = { id: cmdRes.command.id, icon: cmdRes.command.icon || '✨', label: cmdRes.command.label, message: cmdMsg || cmdRes.command.label, learned: !!cmdRes.learned };
          QR.summary = cmdRes.learned ? '기억해 둔 표현이라 확인 없이 바로 실행했어요' : '';
          QR.error = ''; QR.actions = []; QR.questions = [];
          render();
          if (cmdMsg) toast(cmdMsg);
          return;
        }
      }
    }
    // 🗣️ 생활 구어체·두 날짜(냉장고·차량·약·보험·집·경조사·반려동물)는 복합 문장이어도 0원 로컬로 먼저 처리한다
    var localPre = localParse(txt);
    if (localPre && localPre.cancel) {
      seq++;
      QR.state = 'cancel';
      QR.source = 'free';
      QR.summary = localPre.summary || '승인취소·환불 문구라 새 지출로 기록하지 않았어요.';
      QR.actions = []; QR.error = ''; QR.questions = [];
      render();
      return;
    }
    if (localPre && localPre.confident && localPre.actions && localPre.actions.length && (localPre.hasLife || localPre.installmentSimple || !isComplexText(txt))) {
      seq++;
      QR.state = 'preview';
      QR.source = 'free';
      QR.summary = localPre.summary || '';
      QR.actions = localPre.actions;
      QR.error = '';
      QR.questions = [];
      render();
      return;
    }
    if (!isComplexText(txt)) {
      var local = localPre;
      // 🚫 승인취소·환불·-금액 문구 → 새 지출로 기록하지 않고 취소 안내
      if (local && local.cancel) {
        seq++;
        QR.state = 'cancel';
        QR.source = 'free';
        QR.summary = local.summary || '승인취소·환불 문구라 새 지출로 기록하지 않았어요.';
        QR.actions = []; QR.error = ''; QR.questions = [];
        render();
        return;
      }
      if (local && local.actions && local.actions.length && local.confident) {
        seq++;
        QR.state = 'preview';
        QR.source = 'free';
        QR.summary = local.summary || '';
        QR.actions = local.actions;
        QR.error = '';
        QR.questions = [];
        render();
        return;
      }
      // 🎙️✨ 전용판: 로컬 파서가 이해하지 못하거나 확신이 낮으면 자동으로 AI(Gemini)로 넘어간다 (한도 없음)
      if (isPersonal()) { analyzeByAi(false); return; }
      // 🤖 OCR→AI 확인창: 0원 로컬 파서가 확신하지 못한 한 줄 → 크레딧 차감 전에 먼저 물어본다
      QR.pendingActions = (local && local.actions && local.actions.length) ? local.actions : null;
      QR.pendingSummary = local ? (local.summary || '') : '';
      QR.aiConfirmLead = QR.pendingActions
        ? '0원 로컬 파서가 이 내용을 확실히 분류하지 못했어요. AI 정밀 분석으로 정리해 볼까요?'
        : '0원 로컬 파서가 금액·가게 이름을 못 찾았어요. 다른 탭(냉장고·약 등) 내용이거나 복합 문장이면 AI 정밀 분석이 정리해요.';
      seq++;
      QR.state = 'ai_confirm';
      QR.source = ''; QR.actions = []; QR.error = ''; QR.questions = [];
      render();
      return;
    }
    // 복합 문장(여러 항목·다른 탭 품목)은 0원 로컬로 못 읽음 → (전용판) 자동 AI / (스토어) 확인창 후 AI
    if (isPersonal()) { analyzeByAi(false); return; }
    seq++;
    QR.aiConfirmLead = '여러 항목·영수증 품목처럼 복합 문장이에요. 0원 로컬 파서로는 부족해 AI 정밀 분석이 필요해요.';
    QR.state = 'ai_confirm';
    QR.source = ''; QR.actions = []; QR.error = ''; QR.questions = [];
    render();
  }

  // 단순 가계부 한 줄(0원 로컬 파서)인지 복합 문장(AI)인지 구분
  function isComplexText(t) {
    var s = String(t || '').trim();
    if (!s) return false;    // 금액의 천 단위 쉼표(4,500)는 구분자가 아니므로 먼저 뺀다
    var sNoNumComma = s.replace(/(\d)[,，](\d{3})(?=\D|$)/g, '$1$2');
    if (/[,，、;\n]|그리고|및\s|랑\s|하고\s/.test(sNoNumComma)) return true;
    if (/(냉장|냉동|팬트리|창고|식재료|유통기한|소비기한|구매품목|영수증\s*품목|약|영양제|비타민|유산균|엽산|보험|차량|자동차|주유|검사|자산|주식|예금|적금|연금|코인|경조사|축의금|조의금|청첩장|생신|생일|환갑|칠순|구독|고정비|월세|관리비|전기세|가스비|반려동물|접종|사료|모래|이체\s*했|송금했|보냈)/.test(s)) return true;
    if (/(월|일)\s*\d+\s*개?|담아|넣어|먹었|먹음|버림|샀어|샀다|샀음/.test(s)) return true;
    return false;
  }

  function runQrAppCommand(id) {
    try {
      if (window.WooriAppHooks && typeof window.WooriAppHooks.runCommand === 'function') return window.WooriAppHooks.runCommand(id);
    } catch (e) {}
    return '';
  }

  /** 모호한 명령 확인 팝업에서 사용자가 고른 후보를 실행 + 그 표현을 기억(app_cmd 학습) */
  function chooseCommandCandidate(cand) {
    if (!QR || !cand) return;
    var msg = runQrAppCommand(cand.id);
    var phrase = String(QR.commandPhrase || QR.text || '').trim();
    var learned = null;
    try { if (window.WooriAppCommands && phrase && typeof window.WooriAppCommands.learn === 'function') learned = window.WooriAppCommands.learn(phrase, cand.id); } catch (eL) {}
    var residual = String(QR.commandResidual || '').trim();
    if (residual && /\d/.test(residual)) {
      QR.text = residual;
      QR.recordText = residual;
      try { if ($('qrText')) $('qrText').value = residual; } catch (eR) {}
      if (msg) toast(msg + (learned ? ' · 다음부터는 바로 실행돼요' : ''));
      setTimeout(function () { try { analyzeNow(true); } catch (eA) {} }, 0);
      return;
    }
    seq++;
    QR.state = 'command_done';
    QR.source = 'command';
    QR.commandResult = { id: cand.id, icon: cand.icon || '✨', label: cand.label, message: msg || cand.label, learned: !!learned };
    QR.summary = learned ? '이 표현을 기억해 둘게요 — 다음부터는 확인 없이 바로 실행돼요' : '';
    QR.error = ''; QR.actions = []; QR.questions = [];
    render();
    if (msg) toast(msg + (learned ? ' · 다음부터는 바로 실행돼요' : ''));
  }

  function localParse(txt) {
    try {
      if (!window.WooriFreeOCR || typeof window.WooriFreeOCR.buildResult !== 'function') return null;
      var ctx = (window.WooriAssistant && window.WooriAssistant._internals && window.WooriAssistant._internals.buildContext)
        ? window.WooriAssistant._internals.buildContext() : { today: todayIso() };
      // ⌨️ v1.0.215 — 두벌식 옆키·분리 오타 + 한영 미전환 영타→한타 등 3갈래 입력 물리 규칙을 타이핑 입력에도 적용
      try {
        var IPq = window.WooriInputPhysics;
        if (IPq && typeof IPq.normalize === 'function' && txt) {
          var ntx = IPq.normalize(String(txt), { channel: 'dubeolsik', vocab: IPq.defaultVocab() });
          if (ntx && ntx.text) txt = ntx.text;
        }
      } catch (eIp) {}
      var res = window.WooriFreeOCR.buildResult('', txt, ctx, { ocrConfidence: null });
      // 🚫 승인취소·환불·-금액 문구 → 새 지출로 기록하지 않고 취소 안내
      if (res && res.cancel) return { actions: [], cancel: true, summary: res.summary || '' };
      var all = (res && Array.isArray(res.actions)) ? res.actions.filter(function (a) { return a && a.kind; }) : [];
      var hasLife = all.some(function (a) { return a.kind !== 'tx' && a.kind !== 'wallet_use'; }) || !!(res && res.parsed && res.parsed.life && res.parsed.life.length);
      var acts = hasLife ? all : all.filter(function (a) { return a.kind === 'tx' || a.kind === 'wallet_use'; });
      if (!acts.length) return null;
      var p = res.parsed || {};
      if (!hasLife && !(p.amount > 0)) return null;
      // 확신도: 금액·가맹점이 있고 카테고리가 규칙/사전에 매칭됐거나 신뢰도가 높으면 0원 확정
      var confident = res.confidenceLevel === 'high' || p.categoryByRule === true || (Array.isArray(p.keywords) && p.keywords.length > 0);
      if (hasLife && res.confidenceLevel === 'high') confident = true;
      // 🔁 "차량 할부 60개월 월 50만원" · "아반떼 3000만원 60개월 할부" — 생활 항목이 아닌 할부 지출 한 건은 복합 문장으로 보지 않는다
      var installmentSimple = !hasLife && acts.length === 1 && acts[0].kind === 'tx' && Number(acts[0].data && acts[0].data.installmentMonths) >= 2;
      return { actions: acts, confident: confident, hasLife: hasLife, installmentSimple: installmentSimple, confidenceLevel: res.confidenceLevel || '', summary: res.summary || ('⚡ 0원 로컬 인식: ' + (p.merchant || '') + ' · ' + Number(p.amount).toLocaleString('ko-KR') + '원' + (p.category ? ' · ' + p.category : '')) };
    } catch (e) { return null; }
  }

  /** v1.0.213 — 사진 여러 장을 썸네일로 붙이고, #qrText·마이크·전송과 함께 한 번에 보낸다 */
  function onPickFiles(files) {
    var arr = Array.prototype.slice.call(files || []).filter(Boolean);
    if (!QR || !arr.length) return;
    // 📄 6종 문서(PDF·엑셀·CSV·HTML·TXT·HWPX·DOCX)는 0원 자동 읽기 모달로 넘긴다
    if (window.WooriDocReader && window.WooriDocReader.isDocFile(arr[0])) {
      var docFile = arr[0];
      close(true);
      try { if (window.WooriAssistant && typeof window.WooriAssistant.openWithFile === 'function') window.WooriAssistant.openWithFile(docFile); } catch (eDoc) {}
      return;
    }
    var imgs = arr.filter(function (f) { return /^image\//i.test(f.type || ''); });
    if (!imgs.length) { QR.error = '사진(JPG·PNG)으로 다시 골라 주세요.'; QR.state = 'error'; render(); return; }
    setMode('photo');
    QR.error = '';
    var room = Math.max(0, 6 - ((QR.photos && QR.photos.length) || 0));
    if (imgs.length > room) { try { toast('사진은 한 번에 6장까지 붙일 수 있어요'); } catch (eT) {} }
    imgs = imgs.slice(0, room);
    if (!imgs.length) return;
    QR.state = 'loading'; QR.loadingText = '사진을 준비하는 중…'; render();
    var chain = Promise.resolve();
    imgs.forEach(function (file) {
      chain = chain.then(function () {
        return compressPhoto(file).then(function (im) {
          return makeThumb(im.dataUrl, 128).then(function (th) {
            if (!QR.photos) QR.photos = [];
            QR.photos.push({ dataUrl: im.dataUrl, thumb: th || im.dataUrl, mimeType: im.mimeType || 'image/jpeg', name: file.name || '' });
          });
        });
      });
    });
    chain.then(function () {
      QR.thumb = (QR.photos[0] && QR.photos[0].thumb) || '';
      QR.image = (QR.photos[0] && QR.photos[0].dataUrl) || null;
      QR.state = 'idle';
      QR.text = String(($('qrText') && $('qrText').value) || QR.text || '');
      renderThumbs(); renderChips(); render();
    }).catch(function () {
      QR.state = 'error';
      QR.error = '사진을 읽지 못했어요. 다른 사진으로 다시 시도해 주세요.';
      render();
    });
  }
  function onPickFile(file) { onPickFiles([file]); }

  function compressPhoto(file) {
    return new Promise(function (resolve, reject) {
      try {
        if (file.size > 25 * 1024 * 1024) { reject(new Error('too_large')); return; }
        var reader = new FileReader();
        reader.onerror = function () { reject(new Error('read_failed')); };
        reader.onload = function () {
          var img = new Image();
          img.onerror = function () { reject(new Error('decode_failed')); };
          img.onload = function () {
            try {
              var maxSide = 1400;
              var w0 = img.naturalWidth || img.width || 1;
              var h0 = img.naturalHeight || img.height || 1;
              var sc = Math.min(1, maxSide / Math.max(w0, h0));
              var w = Math.max(1, Math.round(w0 * sc));
              var h = Math.max(1, Math.round(h0 * sc));
              var cv = document.createElement('canvas');
              cv.width = w; cv.height = h;
              var ctx = cv.getContext('2d');
              ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
              ctx.drawImage(img, 0, 0, w, h);
              resolve({ dataUrl: cv.toDataURL('image/jpeg', 0.82), mimeType: 'image/jpeg' });
            } catch (e) { reject(e); }
          };
          img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      } catch (e) { reject(e); }
    });
  }

  function makeThumb(dataUrl, size) {
    return new Promise(function (resolve) {
      try {
        var img = new Image();
        img.onerror = function () { resolve(''); };
        img.onload = function () {
          try {
            var s = Number(size) || 128;
            var w0 = img.naturalWidth || img.width || 1;
            var h0 = img.naturalHeight || img.height || 1;
            var side = Math.min(w0, h0);
            var cv = document.createElement('canvas');
            cv.width = s; cv.height = s;
            var ctx = cv.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, s, s);
            ctx.drawImage(img, (w0 - side) / 2, (h0 - side) / 2, side, side, 0, 0, s, s);
            var out = cv.toDataURL('image/jpeg', 0.72);
            resolve(/^data:image\//.test(out || '') ? out : '');
          } catch (e) { resolve(''); }
        };
        img.src = String(dataUrl || '');
      } catch (e) { resolve(''); }
    });
  }

  /* ---------------- AI 호출 (사진 · 복합 문장) ---------------- */
  function aiEndpoint() {
    var c = cfg();
    var url = String(c.AI_FUNCTION_URL || '').trim();
    if (!url && c.SUPABASE_URL) url = String(c.SUPABASE_URL).replace(/\/+$/, '') + '/functions/v1/ai-assistant';
    return url;
  }

  function analyzeByAi(isFollowup) {
    if (!QR) return;
    var url = aiEndpoint();
    if (!/^https?:\/\//i.test(url)) { QR.state = 'error'; QR.error = 'AI 서버 주소가 설정되지 않았어요.'; render(); return; }
    var mySeq = ++seq;
    QR.state = 'loading';
    QR.error = '';
    QR.loadingText = (QR.image || (QR.photos && QR.photos.length)) ? 'AI가 사진을 읽고 있어요…' : 'AI가 문장을 정리하고 있어요…';
    render();
    var c = cfg();
    var key = String(c.SUPABASE_ANON_KEY || '').trim();
    var headers = { 'Content-Type': 'application/json', 'x-device-id': realDeviceId() };
    if (key) { headers.apikey = key; headers.Authorization = 'Bearer ' + key; }
    if (isPersonal()) { headers['x-personal-key'] = personalKey(); headers['x-personal-edition'] = '1'; }
    var internals = (window.WooriAssistant && window.WooriAssistant._internals) || {};
    var noteForAi = (QR.recordText != null && QR.recordText !== '') ? QR.recordText : String(($('qrText') && $('qrText').value) || QR.text || '').trim();
    var payload = {
      note: String(noteForAi || '').trim(),
      deviceId: realDeviceId(),
      rules: typeof internals.readRulesForPrompt === 'function' ? internals.readRulesForPrompt() : [],
      context: typeof internals.buildContext === 'function' ? internals.buildContext() : {},
      answers: QR.answers || [],
      previous: isFollowup ? QR.previous : null,
      personal: isPersonal() || undefined,
      personalKey: isPersonal() ? personalKey() : undefined
    };
    if (QR.photos && QR.photos.length) payload.images = QR.photos.map(function (p) { return { imageBase64: p.dataUrl, mimeType: p.mimeType || 'image/jpeg' }; });
    else if (QR.image) payload.images = [{ imageBase64: QR.image, mimeType: QR.mimeType || 'image/jpeg' }];
    var ctrl = null, timer = null;
    try {
      if (typeof AbortController === 'function') {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 75000);
      }
    } catch (e) {}
    fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(payload), signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) { return res.text().then(function (txt) { var d = null; try { d = JSON.parse(txt); } catch (e) {} return { res: res, data: d }; }); })
      .then(function (r) {
        if (timer) clearTimeout(timer);
        if (mySeq !== seq) return;
        if (!r.res.ok || !r.data || r.data.ok !== true) {
          var code = r.data && r.data.code ? String(r.data.code) : '';
          var msg = r.data && r.data.message ? String(r.data.message) : ('HTTP ' + r.res.status);
          if (code === 'TRIAL_EXHAUSTED' || code === 'DAILY_LIMIT_EXCEEDED' || code === 'GLOBAL_DAILY_LIMIT') msg = '오늘 AI 사용 한도에 도달했어요. 잠시 후 다시 시도해 주세요.';
          if (code === 'IMAGE_TOO_LARGE') msg = '사진이 너무 커요. 더 작은 사진으로 다시 시도해 주세요.';
          QR.state = 'error'; QR.error = msg || 'AI 인식에 실패했어요.'; render(); return;
        }
        var d = r.data;
        // 🗣️ ② OCR 미인식 → AI가 받아서 명령 처리 → ③ 성공한 말·표현은 app_cmd 학습 규칙에 자동 저장 (다음부터 0원 OCR 바로 실행)
        try {
          var acRaw = d.app_command || (d.app_commands && d.app_commands[0]) || null;
          var acIds = [];
          if (typeof acRaw === 'string') acIds = [acRaw];
          else if (acRaw && acRaw.id) acIds = [String(acRaw.id)];
          else if (d.app_command_candidates && d.app_command_candidates.length) acIds = d.app_command_candidates.map(function (x) { return typeof x === 'string' ? x : (x && x.id); }).filter(Boolean);
          if (acIds.length && window.WooriAppCommands) {
            // ❓ 질문은 “탭 열기” 같은 앱 명령으로 실행하거나 학습하지 않는다 (2026-12-28)
            var acPhraseChk = String(noteForAi || QR.text || '').trim();
            var acIsQuestion = false;
            try { acIsQuestion = WooriAppCommands.isQuestionPhrase ? WooriAppCommands.isQuestionPhrase(acPhraseChk) : false; } catch (eAq) {}
            if (acIsQuestion) acIds = [];
          }
          if (acIds.length && window.WooriAppCommands) {
            var acPhrase = String(noteForAi || QR.text || '').trim();
            if (acIds.length > 1) {
              seq++;
              QR.state = 'command_confirm';
              QR.source = 'ai';
              QR.commandCandidates = acIds.map(function (id2) { return WooriAppCommands.cmdOf(id2); });
              QR.commandPhrase = acPhrase;
              QR.commandResidual = '';
              QR.error = ''; QR.actions = []; QR.questions = [];
              render();
              return;
            }
            // 🚫 v2.0.2 — AI 빠른 기록 선(先)저장·선실행 금지: AI 가 알아들었어도 바로 실행하지 않고
            //   확인 카드(수정 가능한 미리보기 + 활성 [기록하기] / [네, 실행하기])를 먼저 보여 준다.
            var acId = acIds[0];
            var acMeta = WooriAppCommands.cmdOf(acId);
            seq++;
            QR.state = 'command_confirm';
            QR.source = 'ai';
            QR.commandCandidates = [acMeta];
            QR.commandPhrase = acPhrase;
            QR.commandConfirmTitle = '✨ AI가 이렇게 알아들었어요 — 실행할까요?';
            QR.commandResidual = '';
            QR.error = ''; QR.actions = []; QR.questions = [];
            render();
            return;
          }
        } catch (eAcAll) {}
        var qs = Array.isArray(d.questions) ? d.questions : [];
        QR.summary = d.summary || '';
        QR.previous = { summary: d.summary || '', questions: qs, actions: Array.isArray(d.actions) ? d.actions : [] };
        if (qs.length) {
          QR.questions = qs;
          QR.state = 'questions';
          render();
          return;
        }
        if (window.WooriGamjaPlus && typeof WooriGamjaPlus.mergePhotoHints === 'function') { try { d.actions = WooriGamjaPlus.mergePhotoHints(Array.isArray(d.actions) ? d.actions : [], noteForAi, d); } catch (ePh) {} }
        var acts = (Array.isArray(d.actions) ? d.actions : []).filter(function (a) {
          if (!a || !a.data || a.kind === 'tax_manual' || a.kind === 'tax_profile' || a.tab === 'tax') return false;
          // 🚫 일회성·즉석·단발 소품은 재고(fridge/pantry)로 자동 등록하지 않음 — 가계부 tx만
          if (a.kind === 'fridge_item' || a.kind === 'pantry_item') {
            try { var F1 = window.WooriFreeOCR; if (F1 && typeof F1.isOneTimeItem === 'function' && F1.isOneTimeItem((a.data && a.data.name) || a.title || '')) return false; } catch (e1) {}
          }
          return true;
        });
        QR.actions = acts.map(function (a, i) {
          var c2 = JSON.parse(JSON.stringify(a));
          c2._id = 'qract_' + i + '_' + Date.now().toString(36);
          c2._originSource = 'ai';
          c2._originKind = c2.kind;
          c2._originTab = c2.tab;
          c2._originData = JSON.parse(JSON.stringify(c2.data || {}));
          return c2;
        });
        QR.result = d;
        QR.questions = [];
        QR.source = 'ai';
        QR.state = QR.actions.length ? 'preview' : 'empty';
        render();
      })
      .catch(function (err) {
        if (timer) clearTimeout(timer);
        if (mySeq !== seq) return;
        var m = String((err && err.message) || err || '알 수 없는 오류');
        if (err && err.name === 'AbortError') m = 'AI 응답이 너무 늦어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
        else if (/Failed to fetch|NetworkError|load failed/i.test(m)) m = 'AI 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.';
        QR.state = 'error'; QR.error = m; render();
      });
  }

  function answerQuestion(q, opt) {
    if (!QR) return;
    QR.answers = (QR.answers || []).concat([{ questionId: q.id, question: q.question, answer: opt, field: q.field || '', item: q.item || '' }]);
    analyzeByAi(true);
  }

  /* ---------------- 미리보기 · 저장 ---------------- */
  var KIND_INFO = {
    tx: { icon: '💸', label: '가계부' },
    fridge_item: { icon: '🧊', label: '냉장·식재료' },
    pantry_item: { icon: '📦', label: '팬트리' },
    med_item: { icon: '💊', label: '약·영양제' },
    wallet_use: { icon: '💳', label: '페이 차감' },
    wallet_add: { icon: '💳', label: '페이 추가' },
    wallet_topup: { icon: '💳', label: '페이 충전' },
    insurance: { icon: '🛡️', label: '보험' },
    car_info: { icon: '🚗', label: '차량' },
    pet_log: { icon: '🐾', label: '반려동물' },
    home_contract: { icon: '🏠', label: '집 계약' },
    sub_item: { icon: '🔁', label: '구독·고정비' },
    asset_item: { icon: '💼', label: '자산' },
    event_item: { icon: '🎁', label: '경조사·일정' },
    parent_birthday: { icon: '🎂', label: '가족 생신' },
    card_target: { icon: '💳', label: '카드 월 실적' },
    interest_account: { icon: '💰', label: '파킹통장·예적금 이자' }
  };

  function qrMethodList() {
    var list = [];
    try {
      var src = null;
      if (window.WooriAppHooks && Array.isArray(window.WooriAppHooks.methods) && window.WooriAppHooks.methods.length) src = window.WooriAppHooks.methods;
      else if (window.WooriAIApp && Array.isArray(window.WooriAIApp.methods) && window.WooriAIApp.methods.length) src = window.WooriAIApp.methods;
      if (src) list = src.map(function (m) { return typeof m === 'string' ? m : (m && m.name ? m.name : ''); }).filter(Boolean);
    } catch (e) {}
    if (!list.length) list = ['신용카드', '체크카드', '지역화폐', '간편결제(페이)', '계좌이체', '현금', '기타'];
    return list;
  }
  /** 💳 미리보기 줄의 결제수단 칩 탭 → 다음 결제수단으로 순환 (즉시 변경) */
  function cycleQrMethod(idx) {
    var a = QR && QR.actions && QR.actions[idx];
    if (!a || a.kind !== 'tx' || !a.data) return;
    var list = qrMethodList();
    var cur = String(a.data.method || '신용카드');
    var pos = list.indexOf(cur);
    var next = list[(pos + 1 + list.length) % list.length];
    a.data.method = next;
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {}
    render();
    try { if (window.WooriAppHooks && typeof window.WooriAppHooks.toast === 'function') window.WooriAppHooks.toast('💳 결제수단 → ' + next); } catch (e2) {}
  }

  function actionLine(a) {
    var d = a.data || {};
    var k = a.kind || '';
    var info = KIND_INFO[k] || { icon: '📝', label: '항목' };
    var amt = function (n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; };
    var text = info.label;
    if (k === 'tx') {
      var type = d.type && d.type !== '지출' ? d.type + ' · ' : '지출 · ';
      text = type + (d.title || '내역') + ' · ' + amt(d.amount) + (d.category ? ' (' + d.category + ')' : '');
      if (Number(d.installmentMonths) >= 2) text += ' · 🔁 ' + Number(d.installmentMonths) + '개월 할부' + (d.instFree ? ' 무이자' : '');
      try {
        var tgs = (window.WooriTxUtil && window.WooriTxUtil.mergeTags) ? window.WooriTxUtil.mergeTags(d.tags || [], window.WooriTxUtil.extractTags(d.note || '')) : (d.tags || []);
        if (tgs && tgs.length) text += ' · ' + tgs.map(function (x) { return '#' + x; }).join(' ');
      } catch (eTg) {}
    } else if (k === 'fridge_item') {
      var loc = '';
      try { if (window.WooriFridgeZones && typeof window.WooriFridgeZones.label === 'function' && d.loc) loc = window.WooriFridgeZones.label(d.loc); } catch (e) {}
      if (d.qtyMode === 'consume') text = '냉장·식재료 · ' + (d.name || '품목') + ' ' + Math.max(1, Number(d.qty) || 1) + '개 먹음(재고에서 차감)';
      else if (d.qtyMode === 'set') text = '냉장·식재료 · ' + (d.name || '품목') + ' 남은 수량 → ' + Math.max(0, Number(d.qty) || 0) + '개로 맞춤';
      else text = '냉장·식재료 · ' + (d.name || '품목') + (Number(d.qty) > 1 ? ' × ' + d.qty : '') + (loc ? ' (' + loc + ')' : '') + (d.expiry ? ' · ~' + d.expiry : '') + (function () { var mm = /D(-|\+)(\d+)/.exec(String(d.note || '')); return mm ? (' (D' + mm[1] + mm[2] + ')') : ''; })();
    } else if (k === 'pantry_item') {
      if (d.qtyMode === 'consume') text = '팬트리 · ' + (d.name || '품목') + ' ' + Math.max(1, Number(d.qty) || 1) + '개 사용(재고에서 차감)';
      else if (d.qtyMode === 'set') text = '팬트리 · ' + (d.name || '품목') + ' 남은 수량 → ' + Math.max(0, Number(d.qty) || 0) + '개로 맞춤';
      else text = '팬트리 · ' + (d.name || '품목') + (Number(d.qty) > 1 ? ' × ' + d.qty : '') + (d.expiry ? ' · ~' + d.expiry : '');
    } else if (k === 'med_item') {
      text = '약·영양제 · ' + (d.name || '품목') + (d.owner ? ' (' + d.owner + ')' : '');
    } else if (k === 'wallet_use') {
      text = (d.walletName || '페이') + ' 잔액 ' + amt(d.amount) + ' 차감';
    } else if (k === 'wallet_topup') {
      text = (d.walletName || '페이') + ' ' + amt(d.amount) + ' 충전';
    } else if (k === 'card_target') {
      text = (d.name || '카드') + ' 월 실적 목표 ' + amt(d.target) + (d.kind ? ' (' + d.kind + ')' : '') + ' — 가계부 해당 카드 지출 자동 합산';
    } else if (k === 'interest_account') {
      var _typeLbl = d.type === 'deposit' ? '정기예금·거치식' : (d.type === 'installment' ? '적금·월 적립식' : '파킹통장');
      text = (d.name || '이자 통장') + ' · ' + _typeLbl + ' · ' + (d.type === 'installment' ? '월 적립액 ' : '예치금 ') + amt(d.principal) + ' · 연 ' + d.rate + '%' + (d.type === 'parking' ? (' · ' + (d.cycle === 'daily' ? '매일' : ('매달 ' + (d.day || 1) + '일')) + ' 지급') : (' · 만기 ' + (d.maturityDate || '미입력'))) + (d.taxMode === 'before' ? ' · 세전' : ' · 세후 15.4%');
    } else if (k === 'event_item' || k === 'parent_birthday' || k === 'asset_item' || k === 'sub_item' || k === 'insurance' || k === 'pet_log' || k === 'car_info' || k === 'home_contract') {
      text = info.label + ' · ' + (d.name || d.title || d.address || d.petName || '') + (d.amount ? ' · ' + amt(d.amount) : '');
    }
    return { icon: info.icon, text: text };
  }

  function qrCheckedActions() {
    var acts = (QR && QR.actions) || [];
    var bad = (QR && QR.unchecked) || {};
    return acts.filter(function (a, i) { return !bad[i]; });
  }

  /** ☑️ 미리보기 줄 탭 → 저장 포함/제외 토글 (해제한 항목은 저장 시 제외) */
  function toggleQrLine(i) {
    if (!QR || QR.state !== 'preview') return;
    if (!QR.unchecked) QR.unchecked = {};
    if (QR.unchecked[i]) delete QR.unchecked[i]; else QR.unchecked[i] = true;
    syncQrSelectionUi();
  }

  function syncQrSelectionUi() {
    var rows = document.querySelectorAll('#qrLines .qr-select-line');
    Array.prototype.forEach.call(rows, function (row) {
      var i = Number(row.dataset.qrIdx);
      var off = !!(QR && QR.unchecked && QR.unchecked[i]);
      row.classList.toggle('qr-off', off);
      row.setAttribute('aria-checked', off ? 'false' : 'true');
      var cb = row.querySelector('.qr-check');
      if (cb) cb.checked = !off;
    });
    var save = $('qrSaveBtn');
    if (save && QR && QR.state === 'preview') {
      var n = qrCheckedActions().length;
      save.disabled = (n === 0);
      save.textContent = saveLabel();
    }
  }

  function saveLabel() {
    var n = qrCheckedActions().length;
    if (QR && QR.actions && QR.actions.some(function (a) { return a && a._basket; }) && n > 1) return '✅ 싹 다 저장 (' + n + '건)';
    if (n === 1 && QR && QR.actions && QR.actions.some(function (a) { return a && a._basket; })) return '✅ 기록하기';
    return '✅ ' + n + (n > 1 ? '건 한꺼번에 기록하기' : '건 기록하기');
  }

  /** 🔴 확인 필요 항목 1탭 인라인 수정 — 이름을 고치면 보관 위치도 다시 추론 */
  function beginActionEdit(idx) {
    var a = QR && QR.actions && QR.actions[idx];
    if (!a) return;
    var row = document.querySelector('#qrLines .qr-select-line[data-qr-idx="' + idx + '"]');
    if (!row) return;
    var txtEl = row.querySelector('.qr-line-text');
    if (!txtEl) return;
    var cur = (a.data && a.data.name) || a.title || '';
    txtEl.innerHTML = '<input type="text" class="qr-chip-edit" style="width:150px;height:30px;font-size:12.5px;" value="' + esc(cur) + '" aria-label="품목 이름 고치기">';
    var inp = txtEl.querySelector('input'); if (!inp) return;
    try { inp.focus(); inp.select(); } catch (e) {}
    function commit() {
      var v = String(inp.value || '').trim();
      if (v && v !== cur) {
        a.title = v; if (a.data) a.data.name = v;
        // 🏷️ v1.0.215 #43168 — 바코드가 있으면 이름 1회 수정 = 내 바코드 영구 등록(pjs_my_barcodes)
        try {
          if (a.data && a.data.barcode) {
            if (window.WooriBarcodeMemory && WooriBarcodeMemory.noteNewBarcode) WooriBarcodeMemory.noteNewBarcode(a.data.barcode, { name: v });
            else if (window.WooriBarcodeRules && WooriBarcodeRules.registerManual) WooriBarcodeRules.registerManual(a.data.barcode, { name: v });
          }
        } catch (eBr0) {}
        a._needCheck = false; a._why = '';
        var MBk = MB();
        if (MBk && a.data && (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item')) {
          var st = MBk.inferStorage(v, {});
          if (st.kind === a.kind || a._basket) {
            if (st.kind === 'fridge_item') { a.kind = 'fridge_item'; a.tab = 'fridge'; a.data.zone = st.zone; a.data.loc = st.loc; }
            else if (st.kind === 'pantry_item') { a.kind = 'pantry_item'; a.tab = 'pantry'; a.data.cat = st.cat || 'food'; a.data.loc = st.loc || ''; if (a.data.zone) delete a.data.zone; }
            else if (st.kind === 'med_item') { a.kind = 'med_item'; a.tab = 'med'; }
          }
        }
        if (a._itemId && QR.basket) { var bi = (QR.basket.items || []).filter(function (x) { return x.id === a._itemId; })[0]; if (bi) { bi.name = v; bi.needCheck = false; if (a.data && a.data.zone) bi.zone = a.data.zone; if (a.data && a.data.loc) bi.loc = a.data.loc; } }
        QR.basketText = '';
        try { if (window.WooriAppHooks && WooriAppHooks.toast) WooriAppHooks.toast('✏️ ' + v + ' 로 고쳤어요'); } catch (e2) {}
      }
      render(); renderChips();
    }
    inp.onclick = function (ev) { try { ev.stopPropagation(); } catch (e) {} };
    inp.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); commit(); } else if (ev.key === 'Escape') { render(); } };
    var bornA = Date.now();
    inp.onblur = function () { setTimeout(function () { if (!document.body.contains(inp)) return; if (Date.now() - bornA < 300) { try { inp.focus(); } catch (e) {} return; } commit(); }, 60); };
  }

  function render() {
    if (!QR) return;
    var body = $('qrBody'), hint = $('qrHint'), save = $('qrSaveBtn');
    if (!body || !hint || !save) return;
    var html = '';
    hint.textContent = '';
    if (QR.state === 'typing') {
      hint.textContent = '🐱 감자에게 말하듯 적어 주세요 — “스타벅스 4,500원 롯데카드” · “이번 달 식비 얼마 썼어?” · “영수증 찍을래”';
    } else if (QR.state === 'loading') {
      html = '<div class="qr-hint" style="font-size:13px;font-weight:700;"><span class="qr-spin"></span> ' + esc(QR.loadingText || '인식하는 중…') + '</div>';
    } else if (QR.state === 'preview') {
      if (QR._previewActsRef !== QR.actions) { QR._previewActsRef = QR.actions; QR.unchecked = {}; }
      var un = QR.unchecked || {};
      var badge = QR.source === 'free'
        ? '<span class="qr-badge free" id="qrSourceBadge">⚡ 0원 로컬 인식 · AI 호출 0회</span>'
        : '<span class="qr-badge" id="qrSourceBadge">✨ AI 인식</span>';
      var rulePendingHtml = '';
      if (QR.ruleCommands && QR.ruleCommands.length) {
        rulePendingHtml = ruleCommandPreviewLines(QR.ruleCommands).map(function (t) {
          return '<div class="qr-line qr-rule-line"><span class="qr-ico" aria-hidden="true">🧠</span><span>' + esc(t) + '</span></div>';
        }).join('');
      }
      var isBasket = !!(QR.actions && QR.actions.some(function (x) { return x && x._basket; }));
      // 🧠 v1.0.214 — 가계부·냉장고 교차 추론: 중복 구매 선제 경고 · 임박 재료 0원 레시피 · 가격 상승(쿠팡 제휴)
      var crossHintsHtml = '';
      try {
        if (window.WooriCrossSense && typeof window.WooriCrossSense.previewHints === 'function') {
          var crossHints = window.WooriCrossSense.previewHints(QR.actions || [], { today: todayIso() }) || [];
          crossHintsHtml = crossHints.map(function (h) {
            return '<div class="qr-line qr-cross-line" data-cross-kind="' + esc(h.kind || '') + '"><span class="qr-ico" aria-hidden="true">' + esc(h.icon || '🧠') + '</span><span class="qr-line-text">' + esc(h.text) + '</span></div>';
          }).join('');
        }
      } catch (eCross) {}
      var overdueHtml = '';
      // 🚨 v1.0.215 — 말 vs 화면 크게 충돌: [🎙️ 말대로] / [🖥️ 화면대로] 1탭 선택 카드
      var conflictHtml = '';
      var cfAct = (QR.actions || []).filter(function (a) { return a && a._conflict && !a._conflict.choice; })[0] || null;
      if (cfAct) {
        var cf = cfAct._conflict;
        var cfBits = (cf.fields || []).map(function (f) {
          if (f.field === 'name') return '상품명 ' + f.voice + ' ↔ ' + f.camera;
          if (f.field === 'expiry') return '소비기한 ' + f.voice + ' ↔ ' + f.camera + ' (' + f.diffDays + '일 차이)';
          if (f.field === 'qty') return '수량 ' + f.voice + '개 ↔ ' + f.camera + '개';
          return f.label || '';
        }).join(' · ');
        conflictHtml = '<div class="qr-conflict-card" id="qrConflictCard" data-item="' + esc(cfAct._itemId || '') + '">' +
          '<div class="qr-conflict-title" id="qrConflictTitle">⚠️ 말과 화면이 크게 달라요 — 어느 쪽으로 할까요?</div>' +
          '<div class="qr-conflict-diff" id="qrConflictDiff">' + esc(cfBits) + '</div>' +
          '<div class="qr-conflict-btns">' +
            '<button type="button" class="qr-conflict-btn" id="qrConflictVoice" data-qr-conflict="voice">🎙️ 말대로</button>' +
            '<button type="button" class="qr-conflict-btn" id="qrConflictCamera" data-qr-conflict="camera">🖥️ 화면대로</button>' +
          '</div></div>';
      }
      if (QR.overdue && !QR.overdueChoice) {
        overdueHtml = '<div class="qr-overdue-card" id="qrOverdueCard">' +
          '<div class="qr-overdue-q" id="qrOverdueQ">' + esc(QR.overdue.question || '') + '</div>' +
          '<div class="qr-overdue-opts">' + (QR.overdue.options || []).map(function (o, oi) {
            return '<button type="button" class="qr-overdue-opt" data-qr-overdue="' + oi + '">' + esc(o) + '</button>';
          }).join('') + '</div></div>';
      } else if (QR.overdue && QR.overdueChoice) {
        overdueHtml = '<div class="qr-hint" id="qrOverdueDone">' + esc(QR.overdueChoice === 'discard' ? '🗑️ 버렸어요 — 재고에 안 남기고 저장해요.' : '🍽️ 먹었어요 — 재고에 그대로 기록해요.') + '</div>';
      }
      html = conflictHtml + overdueHtml + '<div class="qr-result" id="qrResult">' +
        '<div class="qr-result-head"><span>' + (isBasket ? '🧺 통합 확인표 — 다 되면 한 번에 저장 (빼려면 탭)' : '함께 저장될 항목 (빼려면 탭)') + '</span>' + badge + '</div>' +
        '<div class="qr-lines" id="qrLines">' + QR.actions.map(function (a, idx) {
          var ln = actionLine(a);
          var qrFoodTip = '';
          if (a && a.kind === 'fridge_item' && a.data) { try { qrFoodTip = a.data.tip || (window.WooriFoodStorage && window.WooriFoodStorage.tipOf ? window.WooriFoodStorage.tipOf(a.data.name) : '') || ''; } catch (_t) {} }
          var tipHtml = qrFoodTip ? ('<span class="qr-tip">' + esc(qrFoodTip) + '</span>') : '';
          var off = !!un[idx];
          return '<div class="qr-line qr-select-line' + (off ? ' qr-off' : '') + '" data-qr-idx="' + idx + '" role="checkbox" aria-checked="' + (off ? 'false' : 'true') + '" tabindex="0">' +
            '<input type="checkbox" class="qr-check" data-qr-check="' + idx + '"' + (off ? '' : ' checked') + ' aria-label="이 항목 저장">' +
            (a && a._needCheck ? '<span class="qr-needcheck-dot" aria-hidden="true" title="확인 필요"></span>' : '') +
            '<span class="qr-ico" aria-hidden="true">' + ln.icon + '</span><span class="qr-line-text">' + esc(ln.text) + (a && a._needCheck ? ' · <b style="color:#b91c1c;">확인 필요</b>' : '') + tipHtml + '</span>' +
            (a && a._needCheck ? ('<button type="button" class="qr-fix-btn" data-qr-fix="' + idx + '">✏️ 고치기</button>') : '') +
            (a && a.kind === 'tx' && a.data ? ('<button type="button" class="qr-method-chip" data-qr-method="' + idx + '" title="탭해서 결제수단 바꾸기" aria-label="결제수단 ' + esc(String(a.data.method || '신용카드')) + ' · 탭해서 바꾸기">💳 ' + esc(String(a.data.method || '신용카드')) + ' ⇄</button>') : '') +
            '</div>';
        }).join('') + rulePendingHtml + crossHintsHtml + '</div>' +
        '<div class="qr-hint">' + (isBasket ? '🧺 다중 장바구니 통합 확인표예요 — 빼려면 탭, 이름을 고치려면 ✏️, 다 되면 아래 [✅ 싹 다 저장]을 누르세요.' : (QR.source === 'free' ? '단순 가계부 한 줄이라 0원 로컬 파서로 읽었어요.' : '사진·복합 문장은 AI가 읽었어요. 내용이 맞으면 아래 [기록하기]를 눌러 주세요.')) + '</div>' +
      '</div>';
    } else if (QR.state === 'rule_saved') {
      html = '<div class="qr-result" id="qrRuleSaved">' +
        '<div class="qr-result-head"><span>🧠 학습 규칙 반영</span><span class="qr-badge free">말·글로 명령</span></div>' +
        '<div class="qr-lines">' + (QR.ruleResults || []).map(function (s) {
          return '<div class="qr-line"><span class="qr-ico" aria-hidden="true">🧠</span><span>' + esc(s) + '</span></div>';
        }).join('') + '</div>' +
        '<div class="qr-hint">앞으로 이 가게·품목은 기억한 대로 AI 없이 0원으로 분류·기록해요.</div>' +
      '</div>';
    } else if (QR.state === 'cancel') {
      html = '<div class="qr-result" id="qrCancelCard">' +
        '<div class="qr-result-head"><span>↩️ 취소·환불 안내</span><span class="qr-badge free">기록 안 함</span></div>' +
        '<div class="qr-hint" id="qrCancelHint">' + esc(QR.summary || '승인취소·환불 문구라 새 지출로 기록하지 않았어요.') + '</div>' +
      '</div>';
    } else if (QR.state === 'questions' && QR.questions.length) {
      var q = QR.questions[0];
      html = '<div class="qr-result" id="qrQuestionCard">' +
        '<div class="qr-result-head"><span>🤔 확인이 한 가지 필요해요</span><span class="qr-badge">' + esc(String(QR.answers.length + 1)) + ' / ' + esc(String(QR.answers.length + QR.questions.length)) + '</span></div>' +
        '<div class="qr-q">' +
          '<div class="qr-q-text" id="qrQuestionText">' + esc(q.question || '') + '</div>' +
          '<div class="qr-q-opts" id="qrQuestionOpts">' + (q.options || []).map(function (o, i) {
            return '<button type="button" class="qr-q-opt" data-qr-qopt="' + i + '">' + esc(o) + '</button>';
          }).join('') + '</div>' +
        '</div>' +
        (QR.summary ? '<div class="qr-hint">' + esc(QR.summary) + '</div>' : '') +
      '</div>';
    } else if (QR.state === 'ai_confirm') {
      var hasLocal = !!(QR.pendingActions && QR.pendingActions.length);
      var cInfo = null; try { if (window.WooriAssistant && typeof window.WooriAssistant.creditsSnapshot === 'function') cInfo = window.WooriAssistant.creditsSnapshot(); } catch (_) {}
      var cLine = (cInfo && !cInfo.personal) ? ('남은 AI 크레딧 ' + cInfo.balance + '장 · 오늘 ' + cInfo.dailyUsed + '/' + cInfo.dailyLimit + '장 사용 · 이번 분석 1장 차감') : '🏠 전용판 · ♾️ AI 무제한';
      html = '<div class="qr-result" id="qrAiConfirm">' +
        '<div class="qr-result-head"><span id="qrAiConfirmTitle">🤖 AI로 분석해 볼까요?</span><span class="qr-badge">AI 확인</span></div>' +
        '<div class="qr-hint" id="qrAiConfirmLead">' + esc(QR.aiConfirmLead || '0원 로컬 파서가 이 내용을 확실히 이해하지 못했어요. AI 정밀 분석으로 정리해 볼까요?') + '</div>' +
        '<div class="qr-hint" id="qrAiConfirmCredit" style="font-weight:700;color:var(--p1);">' + esc(cLine) + '</div>' +
        '<button type="button" class="btn-primary" id="qrAiConfirmYes" style="height:40px;font-size:13px;">🤖 AI로 분석하기' + ((cInfo && !cInfo.personal) ? ' (크레딧 1장)' : '') + '</button>' +
        (hasLocal ? '<button type="button" class="btn-soft accent" id="qrAiConfirmLocal" style="height:36px;font-size:12.5px;">⚡ 0원 결과 그대로 수정해서 저장 (0원)</button>' : '') +
        '<button type="button" class="btn-soft" id="qrAiConfirmNo" style="height:36px;font-size:12.5px;">취소 (AI 사용 안 함)</button>' +
      '</div>';
    } else if (QR.state === 'local_fail') {
      html = '<div class="qr-result">' +
        '<div class="qr-hint" id="qrLocalFailHint">금액·가게 이름을 못 찾았어요. 다른 탭(냉장고·약 등) 내용이거나 복합 문장이면 AI 정밀 분석이 정리해요.</div>' +
        '<button type="button" class="btn-soft accent" id="qrAiTryBtn" style="height:38px;font-size:12.5px;">🤖 AI로 분석해 볼까요?</button>' +
      '</div>';
    } else if (QR.state === 'empty') {
      html = '<div class="qr-result"><div class="qr-hint" id="qrEmptyHint">' + esc(QR.summary || '기록할 항목을 찾지 못했어요. 내용을 조금 더 구체적으로 적어 주세요.') + '</div></div>';
    } else if (QR.state === 'error') {
      html = '<div class="qr-error" id="qrError">' + esc(QR.error || '인식에 실패했어요.') + '</div>';
    } else if (QR.state === 'saved') {
      var UCi = window.WooriUiChips || {};
      var icS = function (key) { return (typeof UCi.icon === 'function' && (!UCi.has || UCi.has(key))) ? UCi.icon(key, { size: 18 }) : ''; };
      html = '<div class="qr-ok" id="qrSaved">✅ ' + esc(String((QR.saved && QR.saved.length) || 0)) + '개 항목을 포켓집사에 기록했어요.</div>' +
        '<div class="qr-lines">' + (QR.saved || []).map(function (s) { return '<div class="qr-line"><span class="qr-ico">✅</span><span>' + esc(s) + '</span></div>'; }).join('') + '</div>' +
        '<div class="qr-act-row" id="qrSavedActRow">' +
          '<button type="button" class="qr-act-btn" id="qrUndoBtn">' + icS('tool_undo') + '<span>취소</span></button>' +
          '<button type="button" class="qr-act-btn" id="qrEditBtn">' + icS('tool_edit') + '<span>수정</span></button>' +
        '</div>';
    } else if (QR.state === 'command_confirm') {
      html = '<div class="qr-result" id="qrCommandConfirm">' +
        '<div class="qr-result-head"><span id="qrCommandConfirmTitle">' + esc(QR.commandConfirmTitle || '혹시 이 기능을 실행할까요?') + '</span><span class="qr-badge">확인</span></div>' +
        '<div class="qr-hint" id="qrCommandConfirmLead">말씀하신 “' + esc(String(QR.commandPhrase || '').slice(0, 40)) + '”에 맞는 기능을 골라 주세요. 고른 표현은 기억해서 다음부터는 바로 실행해요.</div>' +
        (QR.commandCandidates || []).map(function (c, i) {
          return '<button type="button" class="qr-q-opt" data-qr-cmd="' + i + '" style="min-height:50px;font-size:13.5px;font-weight:800;text-align:left;line-height:1.35;">' + esc((c.icon || '✨') + ' ' + c.label) + (c.detail ? '<br><span style="font-size:11px;font-weight:600;opacity:.75;">' + esc(c.detail) + '</span>' : '') + '</button>';
        }).join('') +
        '<button type="button" class="btn-soft" id="qrCommandCancel" style="height:40px;font-size:13px;">취소</button>' +
      '</div>';
    } else if (QR.state === 'answer') {
      var an = QR.answer || {};
      html = '<div class="qr-result" id="qrAnswerCard">' +
        '<div class="qr-result-head"><span id="qrAnswerTitle">' + esc((an.icon || '🐱') + ' ' + (an.title || '')) + '</span><span class="qr-badge free">0원 로컬</span></div>' +
        '<div class="qr-lines" id="qrAnswerLines">' + (an.lines || []).map(function (l) {
          return '<div class="qr-line"><span class="qr-line-text">' + esc(l) + '</span></div>';
        }).join('') + '</div>' +
      '</div>';
    } else if (QR.state === 'photo_choice') {
      html = '<div class="qr-result" id="qrPhotoChoice">' +
        '<div class="qr-result-head"><span id="qrPhotoChoiceTitle">📷 사진 촬영이나 캡처 이미지가 필요해 보여요!</span><span class="qr-badge free">감자 확인</span></div>' +
        '<div class="qr-hint" id="qrPhotoChoiceLead">어떻게 올릴까요?</div>' +
        '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;">' +
          '<button type="button" class="btn-primary" id="qrPhotoCamBtn" style="height:48px;font-size:12.5px;font-weight:800;padding:0 4px;">📸 카메라로 바로 찍기</button>' +
          '<button type="button" class="btn-soft accent" id="qrPhotoGalBtn" style="height:48px;font-size:12.5px;font-weight:800;padding:0 4px;">🖼️ 캡처·앨범에서 고르기</button>' +
        '</div>' +
      '</div>';
    } else if (QR.state === 'context_ask') {
      var ca = QR.contextAsk || {};
      html = '<div class="qr-result" id="qrContextAsk">' +
        '<div class="qr-result-head"><span id="qrContextAskTitle">🐾 ‘' + esc(ca.name || '') + '’ — 어느 쪽인가요?</span><span class="qr-badge free">감자 확인</span></div>' +
        '<div class="qr-hint">고른 대로 기억해 두고 다음부터는 문맥으로 알아들어요. (내 기기에만 저장)</div>' +
        '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;">' +
          '<button type="button" class="btn-primary" id="qrCtxPetBtn" style="height:48px;font-size:12.5px;font-weight:800;padding:0 4px;">🐾 반려동물</button>' +
          '<button type="button" class="btn-soft accent" id="qrCtxFoodBtn" style="height:48px;font-size:12.5px;font-weight:800;padding:0 4px;">🥬 식재료</button>' +
        '</div>' +
      '</div>';
    } else if (QR.state === 'command_done') {
      var cr = QR.commandResult || {};
      html = '<div class="qr-result" id="qrCommandCard">' +
        '<div class="qr-result-head"><span>🗣️ 말로 실행했어요</span>' + ((cr.source === 'ai' || QR.source === 'ai') ? '<span class="qr-badge">✨ AI가 알아듣고 실행</span>' : '<span class="qr-badge free">0원 로컬</span>') + '</div>' +
        '<div class="qr-lines"><div class="qr-line"><span class="qr-ico" aria-hidden="true">' + esc(cr.icon || '✨') + '</span><span id="qrCommandLabel">' + esc(cr.label || '') + '</span></div>' + ((cr.lines || []).map(function (l) { return '<div class="qr-line qr-cmd-detail"><span class="qr-line-text">' + esc(l) + '</span></div>'; }).join('')) + '</div>' +
        (cr.message ? '<div class="qr-hint" id="qrCommandMsg">' + esc(cr.message) + '</div>' : '') +
        (QR.summary ? '<div class="qr-hint" id="qrCommandNote">' + esc(QR.summary) + '</div>' : '') +
        (cr.undoable ? '<div class="qr-act-row" id="qrCmdActRow"><button type="button" class="qr-act-btn" id="qrUndoBtn">' + (function () { try { var U = window.WooriUiChips; return (U && U.icon && U.has('tool_undo')) ? U.icon('tool_undo', { size: 18 }) : ''; } catch (e) { return ''; } })() + '<span>취소</span></button><button type="button" class="qr-act-btn" id="qrEditBtn">' + (function () { try { var U = window.WooriUiChips; return (U && U.icon && U.has('tool_edit')) ? U.icon('tool_edit', { size: 18 }) : ''; } catch (e) { return ''; } })() + '<span>수정</span></button></div>' : '') +
      '</div>';
    } else if (QR.state === 'idle') {
      hint.textContent = (sessionStart === 'ai')
        ? '📷 영수증·제품 사진을 붙이고 말이나 글로 덧붙여 [📤 전송] 한 번에 보내요.'
        : '🐱 감자에게 말하듯 적어 주세요 — 사진·스캔 칩과 말/글을 함께 보내도 돼요.';
    }
    body.innerHTML = html;
    // 📝 v1.0.215 #43199 — 작성 중 내용 자동 임시저장 (렌더될 때마다 살짝 늦게 모아서)
    try { if (QR && QR.state !== 'saved') qrScheduleDraft(); } catch (eQd) {}
    // 버튼 상태
    if (QR.state === 'preview') {
      var checkedN = qrCheckedActions().length;
      save.disabled = (checkedN === 0);
      save.textContent = saveLabel();
    } else if (QR.state === 'saved') {
      save.disabled = true;
      save.textContent = '기록 완료';
    } else if (QR.state === 'command_done') {
      // ✅ v2.0.2 — 이미 실행이 끝난 건은 죽은 회색 [기록하기] 대신 활성 [✅ 저장 완료 · 닫기]
      save.disabled = false;
      save.textContent = '✅ 저장 완료 · 닫기';
    } else if (QR.state === 'idle' || QR.state === 'typing') {
      var hasInput = !!((QR.text && QR.text.trim()) || (QR.photos && QR.photos.length) || basketHasContent());
      save.disabled = !hasInput;
      save.textContent = '📤 전송';
    } else {
      save.disabled = true;
      save.textContent = (QR.state === 'loading') ? '인식 중…' : '기록하기';
    }
    // 이벤트
    // ☑️ 저장 항목 줄 탭 → 체크 토글 (체크박스는 pointer-events:none 이라 줄 클릭으로 들어온다)
    Array.prototype.forEach.call(body.querySelectorAll('#qrLines .qr-select-line'), function (row) {
      row.onclick = function () { toggleQrLine(Number(row.dataset.qrIdx)); };
      row.onkeydown = function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleQrLine(Number(row.dataset.qrIdx)); } };
    });
    Array.prototype.forEach.call(body.querySelectorAll('[data-qr-method]'), function (ch) {
      ch.onclick = function (ev) {
        try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
        cycleQrMethod(Number(ch.dataset.qrMethod));
      };
      ch.onkeydown = function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
          cycleQrMethod(Number(ch.dataset.qrMethod));
        }
      };
    });
    // 🔴 확인 필요 ✕ 고치기 — 1탭 인라인 수정 (v1.0.213)
    Array.prototype.forEach.call(body.querySelectorAll('[data-qr-fix]'), function (b) {
      b.onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {} beginActionEdit(Number(b.dataset.qrFix)); };
    });
    // 🚨 v1.0.215 — 말 vs 화면 충돌 1탭 선택 (말대로 / 화면대로)
    Array.prototype.forEach.call(body.querySelectorAll('[data-qr-conflict]'), function (b) {
      b.onclick = function (ev) {
        try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
        var card = b.closest ? b.closest('#qrConflictCard') : null;
        var itemId = card ? card.getAttribute('data-item') : '';
        applyQrConflict(itemId, b.getAttribute('data-qr-conflict'));
      };
    });
    // ⚠️ 소비기한 D+2 지남 선제 질문 — 버렸어요 / 먹었어요
    Array.prototype.forEach.call(body.querySelectorAll('[data-qr-overdue]'), function (b) {
      b.onclick = function (ev) {
        try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {}
        var oi = Number(b.dataset.qrOverdue);
        if (!QR || !QR.basket) return;
        if (oi === 0) {
          (QR.overdue && QR.overdue.items || []).forEach(function (it) { it._discard = true; it.discardReason = '버림'; });
          QR.overdueChoice = 'discard';
          var acts = MB() ? MB().buildActions(QR.basket, { today: todayIso(), owner: qrOwner() }) : [];
          acts.forEach(function (a, i) { a._id = 'qract_b' + i + '_' + Date.now().toString(36); a._originSource = 'free'; });
          QR.actions = acts; QR._previewActsRef = null; QR.unchecked = {};
        } else { QR.overdueChoice = 'eat'; }
        render();
      };
    });
    var aiTry = $('qrAiTryBtn'); if (aiTry) aiTry.onclick = function () {
      try { if (window.WooriAssistant && typeof window.WooriAssistant.confirmAi === 'function') { window.WooriAssistant.confirmAi({ showLocal: false, onYes: function () { analyzeByAi(false); } }); return; } } catch (_) {}
      analyzeByAi(false);
    };
    var aiYes = $('qrAiConfirmYes'); if (aiYes) aiYes.onclick = function () { analyzeByAi(false); };
    var aiLoc = $('qrAiConfirmLocal'); if (aiLoc) aiLoc.onclick = function () {
      QR.state = 'preview'; QR.source = 'free'; QR.actions = QR.pendingActions || []; QR.summary = QR.pendingSummary || ''; QR.error = ''; render();
    };
    var aiNo = $('qrAiConfirmNo'); if (aiNo) aiNo.onclick = function () {
      QR.state = 'idle'; QR.error = ''; QR.actions = []; QR.pendingActions = null; render();
      try { $('qrText').focus(); } catch (e) {}
    };
    body.querySelectorAll('[data-qr-qopt]').forEach(function (b) {
      b.onclick = function () {
        var q = QR.questions[0];
        var opt = (q.options || [])[Number(b.dataset.qrQopt)];
        if (opt != null) answerQuestion(q, opt);
      };
    });
    body.querySelectorAll('[data-qr-cmd]').forEach(function (b) {
      b.onclick = function () { chooseCommandCandidate((QR.commandCandidates || [])[Number(b.dataset.qrCmd)]); };
    });
    var cmdCancel = $('qrCommandCancel');
    if (cmdCancel) cmdCancel.onclick = function () { QR.state = 'idle'; QR.actions = []; QR.commandCandidates = null; QR.commandResult = null; render(); };
    var qUndo = $('qrUndoBtn'); if (qUndo) qUndo.onclick = function () {
      try {
        var ur = (window.WooriGamjaBrain && WooriGamjaBrain.undoLast) ? WooriGamjaBrain.undoLast() : { ok: false, message: '되돌릴 작업이 없어요' };
        if (typeof toast === 'function') toast((ur && ur.message) || '↩️ 되돌렸어요');
        if (QR) { QR.state = 'command_done'; QR.commandResult = { icon: '↩️', label: '되돌렸어요', message: (ur && ur.message) || '', undoable: false }; QR.actions = []; render(); }
        reloadApp();
        try { if (window.WooriGamjaFab && WooriGamjaFab.refresh) WooriGamjaFab.refresh(); } catch (eU1) {}
      } catch (eU0) {}
    };
    var qEdit = $('qrEditBtn'); if (qEdit) qEdit.onclick = function () {
      try {
        var tb = (QR && QR.tab) || 'ledger';
        close(true);
        if (window.WooriAppHooks && WooriAppHooks.switchHub) WooriAppHooks.switchHub(tb);
        if (typeof toast === 'function') toast('✏️ 수정할 항목을 눌러 고쳐 주세요');
      } catch (eE0) {}
    };
    var pCam = $('qrPhotoCamBtn'); if (pCam) pCam.onclick = function () { try { var i = $('gamjaCameraInput'); if (i) i.click(); } catch (e) {} };
    var pGal = $('qrPhotoGalBtn'); if (pGal) pGal.onclick = function () { try { var i = $('gamjaGalleryInput'); if (i) i.click(); } catch (e) {} };
    var cPet = $('qrCtxPetBtn'), cFood = $('qrCtxFoodBtn');
    function pickCtx(route) {
      var ca = (QR && QR.contextAsk) || {};
      try { if (window.WooriGamjaBrain && WooriGamjaBrain.savePetRoute) WooriGamjaBrain.savePetRoute(ca.name, route); } catch (e) {}
      QR.contextAsk = null; QR.state = 'typing';
      try { if ($('qrText')) $('qrText').value = ca.text || ''; } catch (e2) {}
      QR.text = ca.text || '';
      analyzeNow();
    }
    if (cPet) cPet.onclick = function () { pickCtx('pet'); };
    if (cFood) cFood.onclick = function () { pickCtx('fridge'); };
  }

  /** 🚨 v1.0.215 — 말 vs 화면 크게 충돌 시 고른 쪽을 바구니 품목에 적용하고 확인표를 다시 그린다 */
  function applyQrConflict(itemId, choice) {
    if (!QR || !QR.basket) return null;
    var it = (QR.basket.items || []).filter(function (x) { return x && String(x.id) === String(itemId); })[0];
    if (!it || !it.conflict) return null;
    var c = it.conflict; choice = choice === 'camera' ? 'camera' : 'voice';
    c.choice = choice;
    var src = c[choice];
    (c.fields || []).forEach(function (f) {
      if (f.field === 'name' && src.name) {
        it.name = src.name;
        try {
          var MBk = MB();
          if (MBk && MBk.inferStorage && !it.explicitLoc) {
            var st = MBk.inferStorage(it.name, {});
            it.kind = st.kind; it.zone = st.zone; it.loc = st.loc; it.cat = st.cat || '';
          }
        } catch (eSt) {}
      } else if (f.field === 'qty' && src.qty) {
        it.qty = Math.max(1, Number(src.qty) || 1);
      } else if (f.field === 'expiry' && src.expiry) {
        it.expiry = src.expiry;
      }
    });
    it.note = ((it.note || '') + (it.note ? ' · ' : '') + (choice === 'camera' ? '🖥️ 화면대로' : '🎙️ 말대로')).trim();
    try { pushBasketPreview(QR.basket); } catch (ePb) { render(); }
    return c;
  }

  function save() {
    if (!QR || QR.state !== 'preview' || !QR.actions || !QR.actions.length) return;
    if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
    seq++;
    var bad = QR.unchecked || {};
    var picked = [];
    for (var pi = 0; pi < QR.actions.length; pi++) { if (!bad[pi]) picked.push({ a: QR.actions[pi], i: pi }); }
    if (!picked.length) { try { toast('저장할 항목을 하나 이상 체크해 주세요'); } catch (ePk) {} return; }
    var acts = picked.map(function (x) { return x.a; });
    var internals = (window.WooriAssistant && window.WooriAssistant._internals) || {};
    var invalid = (typeof internals.validateActions === 'function') ? internals.validateActions(acts) : '';
    if (invalid) { QR.state = 'error'; QR.error = invalid; render(); return; }
    // 사진·AI로 만든 냉장·식재료에는 올린 사진의 썸네일을 붙인다
    var firstThumb = QR.thumb || (QR.photos && QR.photos[0] && QR.photos[0].thumb) || '';
    if (firstThumb) {
      acts.forEach(function (a) { if (a && a.kind === 'fridge_item' && a.data && !a.data.photo) { a.data.photo = firstThumb; a.data.photoShow = 'photo'; } });
    }
    // 🧾 v1.0.213 — tx 가 있으면 먼저 저장해 txId 를 같은 장바구니 품목에 연결(반품·취소 연쇄 원복용)
    var txFirst = [];
    picked.forEach(function (x) { if (x.a && x.a.kind === 'tx') txFirst.push(x); });
    picked.forEach(function (x) { if (!x.a || x.a.kind !== 'tx') txFirst.push(x); });
    picked = txFirst;
    acts = picked.map(function (x) { return x.a; });
    var saved = [];
    var undoSnap = (window.WooriGamjaBrain && typeof window.WooriGamjaBrain.snapshotKeys === 'function') ? window.WooriGamjaBrain.snapshotKeys() : null;
    var approval = [];
    var batchTxId = '';
    try {
      for (var i = 0; i < picked.length; i++) {
        var a = picked[i].a;
        if (typeof internals.applyOne !== 'function') throw new Error('적용 모듈을 불러오지 못했어요.');
        if (batchTxId && a && a.data && (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item') && !a.data.txId) a.data.txId = batchTxId;
        var r = internals.applyOne(a, 'qr' + picked[i].i);
        if (a && a.kind === 'tx' && r && typeof r === 'object' && r.id) batchTxId = r.id;
        if (a && a.kind === 'fridge_item' && a.data) approval.push(a.data);
        if (a && a.kind === 'tx' && r && typeof r === 'object') approval.push('__tx__');
        // 🧾 사진으로 읽은 지출에는 올린 영수증·캡처 사진을 지출 ID와 연결
        if (a && a.kind === 'tx' && r && typeof r === 'object' && window.WooriReceipts && (QR.image || (QR.photos && QR.photos[0]))) {
          try { var rcKey = window.WooriReceipts.keyOf(r); if (rcKey) window.WooriReceipts.attach(rcKey, QR.image || QR.photos[0].dataUrl); } catch (eRc) {}
        }
        var ln = actionLine(a);
        saved.push(ln.text + (r === 'update' ? ' (기존 항목에 합침)' : ''));
      }
      // 🧠 v1.0.214 — 저장한 장바구니를 구매 이력(pjs_purchase_log_v1)에 남겨 다음엔 중복·소진·가격 상승을 0원으로 추론
      try {
        if (window.WooriCrossSense && typeof window.WooriCrossSense.recordPurchases === 'function') {
          var txA = null; for (var ci = 0; ci < acts.length; ci++) { if (acts[ci] && acts[ci].kind === 'tx' && acts[ci].data) { txA = acts[ci].data; break; } }
          var pItems = acts.filter(function (a) { return a && a.data && (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item'); }).map(function (a) { return { name: a.data.name, qty: a.data.qty, price: a.data.price || 0 }; });
          if (pItems.length) window.WooriCrossSense.recordPurchases(pItems, { date: (txA && txA.date) || todayIso(), store: (txA && txA.title) || '' });
        }
      } catch (eRec) {}
      // 🧺 저장 끝 — 전역 장바구니를 비워 다음 세션으로
      try { window.__pjsQuickBasket = null; QR.scanBase = null; QR._adoptedGlobalId = null; QR.basketText = ''; QR._basketDoneText = ''; QR.basket = null; QR.overdue = null; QR.photos = []; QR.thumb = ''; QR.image = null; renderThumbs(); renderChips(); } catch (eSb) {}
      // 🧠 AI가 분류한 가맹점·카드·품목 키워드 → 카테고리·결제수단·탭/구역 학습 규칙 자동 저장
      //    (다음번 0원 무료 OCR·문자/카톡 공유·로컬 파서에서 AI 호출 없이 같은 분류로 배정)
      try {
        if (typeof internals.buildRulesToLearn === 'function') {
          var learnedRules = internals.buildRulesToLearn(acts, QR.result || null, QR.answers || [], String(QR.text || ''));
          if (learnedRules && learnedRules.length && typeof internals.persistRules === 'function') internals.persistRules(learnedRules);
        }
      } catch (eRule) {}
      // 🗣️ 실제 저장까지 끝낸 말투는 “질문이 아니라 기록”으로 자동 학습 (2026-12-28)
      try { if (QR.text && window.WooriGamjaBrain && typeof WooriGamjaBrain.learnRecordPhrase === 'function') WooriGamjaBrain.learnRecordPhrase(String(QR.text)); } catch (eLrp) {}
      // 🗣️ 기록 문장과 섞인 학습 규칙 명령도 저장과 함께 반영한다
      var ruleAppliedLines = [];
      if (QR.ruleCommands && QR.ruleCommands.length) {
        try { ruleAppliedLines = applyRuleCommandsNow(QR.ruleCommands) || []; } catch (eRc) { ruleAppliedLines = []; }
        ruleAppliedLines.forEach(function (x) { saved.push(x); });
        QR.ruleCommands = null;
      }
      QR.saved = saved;
      QR.state = 'saved';
      // 🧠 v1.0.217 #43990 — 바코드 없이 저장한 직후 1초 선택 바코드 유도 카드(3초 자동 닫힘 · 건너뛰기) + 가격 이력 기록
      try {
        acts.forEach(function (sa) { try { if (sa && sa.data && sa.data.barcode && Number(sa.data.price) > 0 && window.WooriBarcodeRules && WooriBarcodeRules.recordPrice) WooriBarcodeRules.recordPrice(sa.data.barcode, sa.data.price, { store: '', qty: sa.data.qty || '' }); } catch (eRP) {} });
        if (window.WooriBarcodeMemory && WooriBarcodeMemory.savedItemsNeedBarcode(acts)) setTimeout(function () { try { WooriBarcodeMemory.showPostSaveGuide(acts); } catch (eG) {} }, 350);
      } catch (eBG) {}
      try { qrClearDraft(); } catch (eQcd) {}
      QR.tab = (function () { try { var m = (window.WooriGamjaUnhideOffer && WooriGamjaUnhideOffer.kindToTab) || {}; for (var qi = 0; qi < acts.length; qi++) { var tb = m[acts[qi].kind]; if (tb && tb !== 'ledger') return tb; } } catch (eQt) {} return 'ledger'; })();
      QR.actions = [];
      render();
      reloadApp();
      // ↩️ 감자가 실행한 직후 토스트에 [↩️ 되돌리기] — 저장 전후 스냅샷 차이를 원복한다
      try {
        if (undoSnap && window.WooriGamjaBrain && typeof window.WooriGamjaBrain.finishUndo === 'function') {
          window.WooriGamjaBrain.finishUndo(undoSnap, (acts[0] && acts[0].title) || '기록', { byGamja: acts.length > 1, kind: 'save' });
        }
      } catch (eUn) {}
      // 🧾 냉장고 품목이 방금 일괄 등록되고 유통기한이 비어 있으면 감자가 먼저 말을 건다
      try {
        var fridgeNew = approval.filter(function (x) { return x && typeof x === 'object' && x.name && !x.expiry && !(x.zone === 'storage' || x.loc === 'room_temp'); });
        if (fridgeNew.length && window.WooriGamjaFab && typeof window.WooriGamjaFab.onFridgeSaved === 'function') {
          setTimeout(function () { try { window.WooriGamjaFab.onFridgeSaved(fridgeNew); } catch (eFs) {} }, 400);
        }
      } catch (eFridgeAsk) {}
      // 🙈 숨겨 둔 탭에 기록했으면 「다시 보이게 할까요?」 바로 묻기
      try { if (window.WooriGamjaUnhideOffer && WooriGamjaUnhideOffer.offerForKinds) setTimeout(function () { WooriGamjaUnhideOffer.offerForKinds(acts.map(function (x) { return x.kind; })); }, 500); } catch (eUo) {}
      var hasUndoRec = !!(window.WooriGamjaBrain && WooriGamjaBrain.getUndo && WooriGamjaBrain.getUndo());
      if (hasUndoRec && window.WooriAppHooks && typeof WooriAppHooks.undoToast === 'function') {
        window.WooriAppHooks.undoToast(ruleAppliedLines.length ? ruleAppliedLines[0] : ('✅ ' + saved.length + '개 항목을 기록했어요'), function () {
          try { var ur = WooriGamjaBrain.undoLast(); toast((ur && ur.message) || '↩️ 되돌렸어요'); try { if (window.WooriGamjaFab && WooriGamjaFab.refresh) WooriGamjaFab.refresh(); } catch (e3) {} } catch (e2) {}
        }, 9000, '↩️ 되돌리기');
      } else if (ruleAppliedLines.length) toast(ruleAppliedLines[0]);
      else toast('✅ ' + saved.length + '개 항목을 기록했어요');
    } catch (err) {
      QR.state = 'error';
      QR.error = '저장에 실패했어요: ' + String((err && err.message) || err);
      render();
    }
  }

  /* ---------------- 📌 상단 알림 퀵 바 설정 + 액션 수신 ---------------- */
  function initQuickBarUi() {
    var box = $('quickBarSettingBox');
    if (!box) return;
    var cb = $('quickBarToggle');
    function refreshBox() {
      if (!nativePlugin()) { box.style.display = 'none'; return; }
      box.style.display = '';
      callNative('getEnabled', {}).then(function (res) {
        if (res && typeof res.enabled === 'boolean' && cb) cb.checked = res.enabled;
      });
    }
    refreshBox();                        // 웹·PWA에는 상단 알림 퀵 바가 없어 숨김
    if (cb) cb.onchange = function () {
      var on = !!cb.checked;
      callNative('setEnabled', { enabled: on }).then(function (res) {
        if (res && typeof res.enabled === 'boolean') cb.checked = res.enabled;
        toast(on ? '📌 상단 알림 퀵 바를 켰어요' : '📌 상단 알림 퀵 바를 껐어요');
      });
    };
    // 🔄 메뉴 편집을 열 때마다 현재 상태·플러그인 유무를 다시 확인한다
    var openBtn = $('editHubNamesBtn');
    if (openBtn) openBtn.addEventListener('click', function () { setTimeout(refreshBox, 0); });
  }

  function closeAllOverlays() {
    var guard = 0;
    while (document.querySelector('.sheet-backdrop.open') && guard++ < 8) {
      try { if (window.__pocketButlerBack() !== 'closed') break; } catch (e) { break; }
    }
  }

  function handlePendingAction() {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;   // 🔋 백그라운드 폴링 정지
    if (!nativePlugin()) return;
    callNative('getPendingAction', {}).then(function (res) {
      if (!res || !res.action) return;
      var act = String(res.action);
      callNative('clearPendingAction', {});
      if (act === 'home') {
        closeAllOverlays();
        try { if (window.WooriAIApp && typeof window.WooriAIApp.switchHub === 'function') window.WooriAIApp.switchHub('ledger'); } catch (e) {}
        try { window.scrollTo(0, 0); } catch (e) {}
      } else if (act === 'expense') {
        closeAllOverlays();
        try { if (window.WooriAIApp && typeof window.WooriAIApp.switchHub === 'function') window.WooriAIApp.switchHub('ledger'); } catch (e) {}
        setTimeout(function () {
          try { var b = $('openAddBtn'); if (b) b.click(); } catch (e) {}
        }, 120);
      } else if (act === 'ai') {
        open({ native: false });
      }
    });
  }

  function init() {
    ensureDom();
    initQuickBarUi();
    handlePendingAction();
    // 앱이 다시 보일 때 메인 액티비티로 전달된 퀵 바 액션 확인
    document.addEventListener('visibilitychange', function () { if (!document.hidden) handlePendingAction(); });
    window.addEventListener('focus', handlePendingAction);
    pollTimer = setInterval(handlePendingAction, 1500);
  }

  /** 🗣️ 말로 제어 — 상단 알림 퀵 바 켜기/끄기 (네이티브 · 웹 설정 공용) */
  function setQuickBarEnabled(on) {
    var cb = $('quickBarToggle');
    if (cb) cb.checked = !!on;
    if (nativePlugin()) return callNative('setEnabled', { enabled: !!on });
    try { localStorage.setItem('pocket_quickbar_setting', on ? '1' : '0'); } catch (e) {}
    return Promise.resolve(null);
  }

  /* ---------------- 📌🐱 상단 알림바 퀵 바 1탭 켜기 (감자 가이드 «1탭 켜기» 버튼·말로 제어 공용) ---------------- */
  window.WooriQuickBar = {
    isNative: function () { return !!nativePlugin(); },
    /** 안드로이드 앱: 상단 알림 퀵 바를 1탭으로 켜고 상태를 돌려준다. 웹·PWA: 설정만 열어 주고 null */
    start: function () {
      if (!nativePlugin()) return Promise.resolve(null);
      return callNative('setEnabled', { enabled: true }).then(function (res) {
        try { if (res && typeof res.enabled === 'boolean') setQuickBarEnabled(res.enabled); } catch (e) {}
        var out = (res && typeof res.enabled === 'boolean') ? res : { enabled: true };
        try { localStorage.setItem('pocket_quickbar_setting', out.enabled ? '1' : '0'); } catch (e2) {}
        return out;
      }).catch(function () { return null; });
    },
    getEnabled: function () {
      if (!nativePlugin()) return Promise.resolve({ enabled: false });
      return callNative('getEnabled', {}).catch(function () { return { enabled: false }; });
    }
  };

  window.WooriQuickRecord = {
    open: open,
    openFromNative: openFromNative,
    presentActions: presentActions,
    runText: runText,
    close: close,
    finishNativeIfIdle: finishNativeIfIdle,
    isNativeSession: function () { return nativeSession; },
    isOpen: isOpen,
    state: function () { return QR; },
    analyzeNow: analyzeNow,
    save: save,
    isComplexText: isComplexText,
    setQuickBarEnabled: setQuickBarEnabled,
    _localParse: localParse,
    _actionLine: actionLine,
    _basketTry: basketTry,
    _pushBasketPreview: pushBasketPreview,
    _syncBasket: syncBasketFromGlobal,
    _renderChips: renderChips,
    _renderThumbs: renderThumbs,
    _beginChipEdit: beginChipEdit,
    _applyConflict: applyQrConflict,
    handlePendingAction: handlePendingAction
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
