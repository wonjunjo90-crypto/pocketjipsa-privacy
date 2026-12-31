/* ============================================================
 * 포켓집사 — 🧠 온디바이스 AI (Gemini Nano / AICore) 상태 카드 · 선택 보조 훅 (local-nano.js) · v1.0.220
 * ------------------------------------------------------------
 * · 0MB · 0원 · 모델 번들 0 — Android 앱(WooriLocalNano 네이티브 플러그인)에서만 가용성을 확인한다.
 * · 지원 기기(Android 14+ · AICore 설치) & 런타임이 연결된 경우에만 구조화 JSON 보조 훅을 제공하고,
 *   그 외(웹 · 미지원 폰 · 미연결)에서는 예외 없이 null 을 돌려줘 기존 0원 규칙·OCR 파이프라인이 그대로 동작한다.
 * · 설정 화면 #localNanoBox 에 1줄 상태 카드만 표시한다(깔끔 · 통일).
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.220';
  var state = {
    platform: 'web', native: false, supported: false, status: 'unavailable', checked: false,
    sdkInt: 0, aicore: false, runtimeWired: false, reason: '', label: 'Gemini Nano (AICore)', note: ''
  };

  function cap() { try { return window.Capacitor || null; } catch (e) { return null; } }
  function isNativeAndroid() {
    try {
      var c = cap(); if (!c) return false;
      var p = (typeof c.getPlatform === 'function') ? String(c.getPlatform()) : String(c.platform || 'web');
      var n = (typeof c.isNativePlatform === 'function') ? !!c.isNativePlatform() : (!!p && p !== 'web');
      return n && p === 'android';
    } catch (e) { return false; }
  }
  function getPlugin() {
    try {
      var c = cap(); if (!c) return null;
      var pl = c.Plugins && c.Plugins.WooriLocalNano;
      if (!pl && typeof c.registerPlugin === 'function') { try { pl = c.registerPlugin('WooriLocalNano'); } catch (e) { pl = null; } }
      if (pl && typeof pl.then === 'function') return null;
      return pl || null;
    } catch (e) { return null; }
  }

  function statusText() {
    if (!isNativeAndroid() && state.platform === 'web') return '아이폰·PC 웹에서는 기존 0원 규칙·OCR로 동작해요';
    if (state.status === 'available') return '사용 가능 ✓ ' + state.label + ' — 0원 보조 훅 켜짐';
    if (state.status === 'downloadable') return '기기 지원 · 모델 준비 필요 (AICore 설치됨) — 생성 런타임은 아직 미연결, 기존 0원 파이프라인으로 동작';
    if (state.reason === 'android_below_14') return 'Android 14 미만 — Gemini Nano 미지원, 기존 0원 규칙·OCR로 동작';
    if (state.reason === 'unsupported') return '이 앱 버전에서는 상태를 확인할 수 없어요 — 기존 0원 규칙·OCR로 동작';
    return '이 기기에서는 Gemini Nano를 쓸 수 없어요 — 기존 0원 규칙·OCR로 동작';
  }
  function badgeText() { return state.status === 'available' ? '사용 가능' : (state.status === 'downloadable' ? '기기 지원' : '미지원'); }
  function badgeColors() {
    if (state.status === 'available') return { bg: '#E8F6F0', fg: '#14513A' };
    if (state.status === 'downloadable') return { bg: '#FFF4DC', fg: '#8A5A12' };
    return { bg: '#EEF1F0', fg: '#5A6E66' };
  }

  function renderSettings() {
    var box = null; try { box = document.getElementById('localNanoBox'); } catch (e) { box = null; }
    if (!box) return;
    var bc = badgeColors();
    box.innerHTML = ''
      + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">'
      + '  <div style="font-size:12.5px;font-weight:800;line-height:1.35;">🧠 온디바이스 AI (Gemini Nano) <span style="font-size:10.5px;font-weight:800;color:#1E5B46;">0원 · 기기 안</span></div>'
      + '  <span id="localNanoBadge" style="flex:0 0 auto;font-size:10.5px;font-weight:900;color:' + bc.fg + ';background:' + bc.bg + ';border-radius:999px;padding:3px 8px;line-height:1.3;">' + esc(badgeText()) + '</span>'
      + '</div>'
      + '<div id="localNanoStatus" data-status="' + esc(state.status) + '" style="font-size:11.5px;font-weight:800;color:#33493F;margin-top:5px;line-height:1.45;word-break:keep-all;">' + esc(state.checked ? statusText() : '확인 중…') + '</div>'
      + '<div style="font-size:10.5px;color:var(--quiet);margin-top:3px;line-height:1.45;word-break:keep-all;">지원 폰(AICore)에서만 보조로 쓰고, 미지원·웹에서는 기존 0원 규칙·OCR(PP-OCR·ML Kit)로 그대로 동작해요. 모델은 앱에 넣지 않아요(0MB).</div>';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  function applyResult(r) {
    r = r || {};
    if (r.ok === false && !r.status) { state.status = 'unavailable'; state.reason = r.reason || 'error'; return; }
    state.sdkInt = Number(r.sdkInt) || 0;
    state.aicore = !!r.aicoreInstalled;
    state.runtimeWired = !!r.runtimeWired;
    state.label = String(r.label || state.label);
    state.note = String(r.note || '');
    state.reason = String(r.reason || '');
    var st = String(r.status || 'unavailable');
    state.status = (st === 'available' || st === 'downloadable') ? st : 'unavailable';
    state.supported = state.status !== 'unavailable';
  }

  function refreshStatus() {
    state.platform = isNativeAndroid() ? 'android' : 'web';
    if (!isNativeAndroid()) {
      state.native = false; state.supported = false; state.status = 'unavailable';
      state.reason = 'web'; state.checked = true;
      renderSettings();
      return Promise.resolve(state);
    }
    state.native = true;
    var plug = getPlugin();
    if (!plug || typeof plug.status !== 'function') {
      state.status = 'unavailable'; state.reason = 'unsupported'; state.checked = true;
      renderSettings();
      return Promise.resolve(state);
    }
    return Promise.resolve(plug.status()).then(function (r) {
      applyResult(r); state.checked = true; renderSettings(); return state;
    }, function (e) {
      state.status = 'unavailable'; state.reason = 'error'; state.checked = true; renderSettings(); return state;
    });
  }

  function isAvailableSync() { return state.status === 'available'; }

  /** 선택 보조 훅: 온디바이스 생성이 가능할 때만 JSON 을 돌려준다. 불가·실패·타임아웃 → null (기존 파이프라인 유지) */
  function generateJson(prompt, opts) {
    opts = opts || {};
    if (!isAvailableSync()) return Promise.resolve(null);
    var plug = getPlugin();
    if (!plug || typeof plug.generate !== 'function') return Promise.resolve(null);
    var timeoutMs = Number(opts.timeoutMs) || 8000;
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, timeoutMs);
      try {
        var ret = plug.generate({ prompt: String(prompt || '') });
        if (!ret || typeof ret.then !== 'function') { done = true; clearTimeout(timer); resolve(null); return; }
        ret.then(function (r) {
          if (done) return; done = true; clearTimeout(timer);
          if (!r || !r.ok || !r.text) { resolve(null); return; }
          try { resolve(JSON.parse(String(r.text))); } catch (e) { resolve(null); }
        }, function () { if (!done) { done = true; clearTimeout(timer); resolve(null); } });
      } catch (e) { if (!done) { done = true; clearTimeout(timer); resolve(null); } }
    });
  }

  /** 영수증 OCR 글자 → 구조화 힌트(있을 때만). 없으면 null → WooriReceiptLayout·기존 파서가 처리 */
  function assistReceipt(ocrText) {
    if (!isAvailableSync()) return Promise.resolve(null);
    var prompt = '한국 영수증 OCR 글자에서 상품명·수량·단가·금액·총액·가게명만 JSON으로 뽑아줘. 없는 값은 지어내지 말고 비워. 글자: ' + String(ocrText || '').slice(0, 1200);
    return generateJson(prompt, { timeoutMs: 6000 });
  }

  function bindUi() {
    if (window.__pjsLocalNanoBound) return; window.__pjsLocalNanoBound = true;
    try {
      if (typeof window.openSettingsSheet === 'function' && !window.openSettingsSheet.__localNanoWrapped) {
        var orig = window.openSettingsSheet;
        var wrapped = function () { var r = orig.apply(this, arguments); setTimeout(function () { try { refreshStatus(); } catch (e) {} }, 30); return r; };
        wrapped.__localNanoWrapped = true;
        window.openSettingsSheet = wrapped;
      }
    } catch (e) {}
  }
  function boot() { bindUi(); renderSettings(); refreshStatus(); }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }

  window.WooriLocalNano = {
    VERSION: VERSION,
    state: function () { return state; },
    refreshStatus: refreshStatus,
    renderSettings: renderSettings,
    statusText: statusText,
    isAvailableSync: isAvailableSync,
    generateJson: generateJson,
    assistReceipt: assistReceipt,
    _internals: { applyResult: applyResult, getPlugin: getPlugin, isNativeAndroid: isNativeAndroid, _setState: function (p) { if (p) for (var k in p) if (p.hasOwnProperty(k)) state[k] = p[k]; renderSettings(); } }
  };
})();
