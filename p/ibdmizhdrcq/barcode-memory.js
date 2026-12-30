/* ============================================================
 * 포켓집사 — 🧠 바코드 기억 도우미 (barcode-memory.js) · v1.0.217
 * ------------------------------------------------------------
 * ① 앞면 초경량 그림 지문 — 선명한 앞면 1장을 9×8 흑백 차분해시(dHash 64비트=16진수 16자)로
 *    기기 안에서만 계산한다. 원본 사진은 저장하지 않고 이 소형 해시만 남기므로 복원 불가.
 * ② 3종 세트 기억 — 바코드 ↔ 확정 상품명 ↔ 앞면 지문을 pjs_my_barcodes(+ pjs_front_fp_v1)에 동시 영구 저장.
 *    다음엔 바코드 없이 앞면 지문만 일치해도 0원으로 같은 상품을 알아본다.
 * ③ 저장 직후 1초 선택 카드 — 바코드 없이 저장한 직후에만 "다음엔 말 안 해도 바로 알게
 *    바코드만 한 번 슥 비춰 주실래요?" 카드(3초 자동 닫힘 · 건너뛰기 가능).
 * ④ 적자 0% 보상 공식 카운터 — 신규 미등록 바코드 3건 기여 → AI 정밀 분석 +1회 (일 최대 +1회 · 중복 제외).
 * ⑤ 통합 익명 학습 동의(learning-share.js)가 켜져 있을 때만 확정 정답을 익명 공유 대기열로 넘긴다.
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.217';
  var K_FP = 'pjs_front_fp_v1';
  var BARCODE_TIP = '💡 바코드 한 번만 비추면 0.1초에 정확히 알고, 앞면까지 기억해 다음엔 말 안 해도 척척 알아봐요!';
  var POST_SAVE_TEXT = '다음엔 말 안 해도 바로 알게 바코드만 한 번 슥 비춰 주실래요?';
  var POST_SAVE_SUB = '바코드를 한 번 비추면 0.1초에 정확히 알고, 앞면까지 기억해요.';
  var _guideTimer = null;

  function BR() { return window.WooriBarcodeRules || null; }
  function $id(id) { try { return document.getElementById(id); } catch (e) { return null; } }

  /* ---------------- ① 앞면 초경량 그림 지문 (dHash 64bit · 복원 불가) ---------------- */
  function hex64(bits) {
    var out = '';
    for (var n = 0; n < 64; n += 4) {
      var v = 0;
      for (var b = 0; b < 4; b++) { v = (v << 1) | (bits[n + b] ? 1 : 0); }
      out += v.toString(16);
    }
    return out;
  }
  /** 캔버스/이미지/비디오에서 9×8 흑백 차분해시 16진수 16자 */
  function fromDrawable(drawable) {
    try {
      if (!drawable || typeof document === 'undefined') return '';
      var w = drawable.videoWidth || drawable.naturalWidth || drawable.width || 0;
      var h = drawable.videoHeight || drawable.naturalHeight || drawable.height || 0;
      if (!w || !h) return '';
      var c = document.createElement('canvas'); c.width = 9; c.height = 8;
      var cx = c.getContext('2d', { willReadFrequently: true });
      if (!cx) return '';
      cx.imageSmoothingEnabled = true;
      cx.drawImage(drawable, 0, 0, 9, 8);
      var data = cx.getImageData(0, 0, 9, 8).data;
      var gray = new Array(72);
      for (var i = 0; i < 72; i++) {
        var p = i * 4;
        gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      }
      var bits = new Array(64);
      var k = 0;
      for (var y = 0; y < 8; y++) {
        for (var x = 0; x < 8; x++) {
          bits[k++] = gray[y * 9 + x] > gray[y * 9 + x + 1];
        }
      }
      return hex64(bits);
    } catch (e) { return ''; }
  }
  /** dataURL(JPEG/PNG) → 지문(16진수 16자) Promise. 실패·빈 값이면 '' (가짜 지문 만들지 않음) */
  function fromDataUrl(dataUrl) {
    return new Promise(function (resolve) {
      try {
        var s = String(dataUrl || '');
        if (!s || s.indexOf('data:image') !== 0 || typeof Image === 'undefined') { resolve(''); return; }
        var img = new Image();
        img.onload = function () { try { resolve(fromDrawable(img)); } catch (e) { resolve(''); } };
        img.onerror = function () { resolve(''); };
        img.src = s;
      } catch (e2) { resolve(''); }
    });
  }
  /** 글자 기반 보조 지문(사진을 못 구했을 때만) — 상품명 정규화 텍스트의 FNV-1a 64bit */
  function fromText(text) {
    var s = String(text || '').toLowerCase().replace(/[^가-힣a-z0-9]/g, '');
    if (s.length < 2) return '';
    var hi = 0x811c9dc5, lo = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      hi = (hi ^ c) >>> 0; hi = (hi * 16777619) >>> 0;
      lo = (lo ^ (c + 7)) >>> 0; lo = (lo * 16777619) >>> 0;
    }
    function hx(n) { return ('00000000' + n.toString(16)).slice(-8); }
    return hx(hi) + hx(lo);
  }
  function hamming(a, b) {
    try { var R = BR(); if (R && R.hammingHex) return R.hammingHex(a, b); } catch (e) {}
    a = String(a || ''); b = String(b || ''); if (a.length !== b.length) return 999;
    var d = 0;
    for (var i = 0; i < a.length; i++) { var x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { d += x & 1; x >>= 1; } }
    return d;
  }
  /** 지문 하나로 내 기억(바코드 ↔ 이름 ↔ 지문)에서 같은 상품 찾기 (0원 · 기기 안) */
  function lookupFingerprint(fp) {
    try { var R = BR(); if (R && R.findByFingerprint) return R.findByFingerprint(fp); } catch (e) {}
    return null;
  }

  /* ---------------- ② 3종 세트 기억 ---------------- */
  /** 바코드 ↔ 확정 상품명 ↔ 앞면 지문을 동시 영구 저장. info: {name, brand, qty, kcal, form, storage, zone, category, fp} */
  function rememberTriple(code, info) {
    info = info || {};
    var R = BR(); if (!R || !R.rememberTriple) return null;
    var saved = R.rememberTriple(code, info);
    // 통합 익명 학습 동의가 켜져 있을 때만(기본 꺼짐 → 전송 0건) 확정 정답을 넘긴다
    try {
      var LS = window.WooriLearningShare;
      if (LS && LS.contributeBarcode) LS.contributeBarcode({ code: String(code || '').replace(/[^0-9]/g, ''), name: saved && saved.name || info.name || '', qty: saved && saved.qty || info.qty || '', storage: saved && saved.storage || info.storage || '', fp: info.fp || '' });
    } catch (eLS) {}
    return saved;
  }
  /** 신규(미등록) 바코드에 이름을 처음 붙였을 때 — 오늘 기여 1건 + 보상 카운터 */
  function noteNewBarcode(code, info) {
    var R = BR(); if (!R) return null;
    var c = String(code || '').replace(/[^0-9]/g, '');
    if (!c) return null;
    var saved = rememberTriple(c, info || {});
    var st = null;
    try { if (R.noteContribution) st = R.noteContribution(c); } catch (e) {}
    updateRewardUi();
    return { saved: saved, reward: st };
  }
  function rewardStatus() {
    try { var R = BR(); if (R && R.rewardStatus) return R.rewardStatus(); } catch (e) {}
    return { count: 0, need: 3, granted: false, remaining: 3, total: 0, rule: '신규 미등록 바코드 3건 기여 → AI 정밀 분석 +1회 (일 최대 +1회, 중복 바코드 제외)' };
  }
  function rewardLine() {
    var st = rewardStatus();
    return '🎁 ' + (st.rule || '') + ' · 오늘 ' + Math.min(st.count || 0, 3) + '/3' + (st.granted ? ' · +1회 준비 완료!' : '');
  }
  function updateRewardUi() {
    try {
      var el = $id('barcodeRewardStatus'); if (el) el.textContent = rewardLine();
      var el2 = $id('barcodeGuideReward'); if (el2) el2.textContent = rewardLine();
    } catch (e) {}
  }

  /* ---------------- ③ 저장 직후 1초 선택 카드 (3초 자동 닫힘 · 건너뛰기) ---------------- */
  function hidePostSaveGuide() {
    if (_guideTimer) { try { clearTimeout(_guideTimer); } catch (e) {} _guideTimer = null; }
    try { var el = $id('barcodeGuideCard'); if (el && el.parentNode) el.parentNode.removeChild(el); } catch (e2) {}
    try { window.__pjsBarcodeGuideVisible = false; } catch (e3) {}
  }
  /** 저장 직후 바코드 없이 저장한 품목이 있으면 1초 선택 카드 표시. items: [{name, barcode}] 또는 actions 배열 */
  function showPostSaveGuide(items) {
    hidePostSaveGuide();
    var list = Array.isArray(items) ? items : [];
    var need = [];
    list.forEach(function (a) {
      if (!a) return;
      var kind = a.kind || '', d = a.data || a;
      if (kind && kind !== 'fridge_item' && kind !== 'pantry_item' && kind !== 'med_item') return;
      var name = String(d.name || a.title || '').trim();
      if (!name) return;
      if (!String(d.barcode || '').trim()) need.push(name);
    });
    if (!need.length) return null;
    if (typeof document === 'undefined' || !document.body) return null;
    var card = document.createElement('div');
    card.id = 'barcodeGuideCard';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', '바코드 한 번 비춰 주시겠어요?');
    card.style.cssText = 'position:fixed;left:12px;right:12px;bottom:88px;z-index:2147482000;max-width:420px;margin:0 auto;background:#FFFFFF;border:1.5px solid #86C8AD;border-radius:16px;padding:12px 12px 10px;box-shadow:0 10px 28px rgba(15,32,26,.22);font-family:inherit;color:#16241E;box-sizing:border-box;';
    card.innerHTML = ''
      + '<div id="barcodeGuideText" style="font-size:13.5px;font-weight:900;line-height:1.4;word-break:keep-all;">📷 ' + POST_SAVE_TEXT + '</div>'
      + '<div style="font-size:11.5px;font-weight:700;color:#5A6E66;margin-top:4px;line-height:1.45;word-break:keep-all;">' + POST_SAVE_SUB + '</div>'
      + '<div id="barcodeGuideReward" style="font-size:10.5px;font-weight:700;color:#1E5B46;margin-top:4px;line-height:1.4;word-break:keep-all;">' + escapeHtml(rewardLine()) + '</div>'
      + '<div style="display:flex;gap:6px;margin-top:9px;">'
      + '  <button type="button" id="barcodeGuideScanBtn" style="flex:1 1 62%;min-height:40px;height:40px;border:0;border-radius:11px;background:#2E9E7E;color:#fff;font-size:12.5px;font-weight:900;cursor:pointer;font-family:inherit;">📷 바코드 한 번 비추기</button>'
      + '  <button type="button" id="barcodeGuideSkipBtn" style="flex:1 1 38%;min-height:40px;height:40px;border:0;border-radius:11px;background:#EEF4F1;color:#33493F;font-size:12.5px;font-weight:800;cursor:pointer;font-family:inherit;">건너뛰기</button>'
      + '</div>';
    document.body.appendChild(card);
    try { window.__pjsBarcodeGuideVisible = true; } catch (e4) {}
    var scanBtn = $id('barcodeGuideScanBtn');
    if (scanBtn) scanBtn.onclick = function (ev) {
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {}
      hidePostSaveGuide();
      try { if (window.WooriLiveScan && typeof window.WooriLiveScan.open === 'function') window.WooriLiveScan.open(); } catch (e5) {}
    };
    var skipBtn = $id('barcodeGuideSkipBtn');
    if (skipBtn) skipBtn.onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} hidePostSaveGuide(); };
    // 3초 자동 닫힘
    _guideTimer = setTimeout(function () { hidePostSaveGuide(); }, 3000);
    return card;
  }
  /** 저장된 actions 중 바코드 없는 품목이 있는지 — 호출부가 판단하기 편하게 */
  function savedItemsNeedBarcode(actions) {
    var need = false;
    (actions || []).forEach(function (a) {
      if (!a) return;
      if (a.kind !== 'fridge_item' && a.kind !== 'pantry_item' && a.kind !== 'med_item') return;
      var d = a.data || {};
      if (String(d.name || a.title || '').trim() && !String(d.barcode || '').trim()) need = true;
    });
    return need;
  }
  function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  if (typeof document !== 'undefined') {
    var bootReward = function () { try { updateRewardUi(); } catch (e) {} };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootReward); else bootReward();
    setInterval(bootReward, 2500);
  }

  window.WooriBarcodeMemory = {
    VERSION: VERSION,
    BARCODE_TIP: BARCODE_TIP,
    POST_SAVE_TEXT: POST_SAVE_TEXT,
    KEY_FP: K_FP,
    fromDrawable: fromDrawable,
    fromDataUrl: fromDataUrl,
    fromText: fromText,
    hamming: hamming,
    lookupFingerprint: lookupFingerprint,
    rememberTriple: rememberTriple,
    noteNewBarcode: noteNewBarcode,
    rewardStatus: rewardStatus,
    rewardLine: rewardLine,
    updateRewardUi: updateRewardUi,
    showPostSaveGuide: showPostSaveGuide,
    hidePostSaveGuide: hidePostSaveGuide,
    savedItemsNeedBarcode: savedItemsNeedBarcode
  };
})();
