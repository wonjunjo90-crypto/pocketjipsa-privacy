/* ============================================================
 * 포켓집사 — 📱 3단계 기기 사양 자동 분기 엔진 (device-tier.js) · v2.0.0
 * ------------------------------------------------------------
 * 안드로이드 첫 실행 0.01초 안에 네이티브(WooriDeviceTier · DeviceTierPlugin.java)가
 * RAM(totalMem) · 저사양 기기 여부 · ABI · SoC/모델 · 여유 저장공간 · 직전 비정상 종료/OOM 플래그를 읽어
 * 기기를 3등급으로 자동 판별한다.
 *
 *   Tier 1 · 보급형 (RAM < 6GB)
 *      가벼운 기본형만 사용 · 무거운 팩(SmolVLM2-500M 등) 버튼 회색 잠금 + 친절 안내
 *   Tier 2 · 중급형 (RAM 6GB~8GB 미만)
 *      DINOv2-Small · PP-OCRv6 Small · BeautyPackOCR-KO 권장
 *      SmolVLM2-500M 은 "살짝 느리거나 뜨거워질 수 있어요" 확인 후 허용
 *   Tier 3 · 최신형 (RAM 8GB+ · 여유 1GB+ · 플래그십 SoC — 갤럭시 S24 울트라 12GB/SM8650 매칭)
 *      SmolVLM2-500M int4 + NPU 가속 팩 + Gemini Nano 풀옵션 · Wi-Fi 안내 배너 [받기]/[나중에]
 *
 *   · OOM/크래시 자동 복귀(Auto-Fallback): 직전 실행 비정상 종료/OOM 플래그 감지 시 Tier 1 로 안전 복귀 + 1줄 알림
 *   · 웹/아이폰 PWA: "웹/아이폰 기본 모드 (0원 바코드 + 브라우저 OCR + AI 정밀 분석)" 배지 (오류·경고 0)
 *   · 선제 교정 안내(evaluateTierMismatch): 과사양 팩/4초↑ 지연(OOM) → [바로 낮추기] | [유지하기]
 *                                        최신형인데 기본형만 사용 → [성능 올리기] | [나중에]
 *   · 말·채팅 인텐트(routeIntent): "사양 낮춰줘" · "성능 올려줘" · "팩 지워줘" · "내 폰 몇 등급"
 *
 * 모델 파일은 하나도 앱에 넣지 않는다(0MB) — 실제 파일은 사용자가 고를 때만 다운로드 + 크기/SHA-256 검증.
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '2.0.0';
  var GB = 1073741824;
  var MIN_FREE_TIER3 = GB;            // Tier 3 는 여유 저장공간 1GB 이상
  var SLOW_INFER_MS = 4000;           // 추론 4초↑ 지연 = 과사양 경고
  var SLOW_VALID_MS = 7 * 24 * 3600 * 1000;

  var K_STATE = 'pjs_device_tier_v2';
  var K_SLOW = 'pjs_tier_slow_v2';
  var K_DISMISS = 'pjs_tier_dismiss_v2';
  var K_WIFI_LATER = 'pjs_tier_wifi_later_v2';

  /* ---------- 안내 문구 (원준님 확정 그대로) ---------- */
  var TIER1_LOCK_MSG = '이 폰에선 메모리 부족으로 앱이 꺼질 수 있어서, 가장 빠르고 안정적인 기본형으로 맞춰 뒀어요 😊';
  var MSG_OVERLOAD = '어? 이 팩은 지금 폰에 좀 무거워서 느려질 수 있어요! 가볍고 빠른 등급으로 바로 바꿔 드릴까요?';
  var MSG_UNDERUSE = '이 폰은 최신형인데 지금 기본형만 쓰고 있어요! Wi-Fi에서 고정밀 팩 받으면 훨씬 똑똑해져요';
  var MSG_TIER2_CONFIRM = '살짝 느리거나 뜨거워질 수 있어요';
  var MSG_FALLBACK = '지난번 앱이 메모리 부족으로 꺼져서 안전한 기본형으로 맞췄어요 😊';
  var MSG_WEB = '웹/아이폰 기본 모드 (0원 바코드 + 브라우저 OCR + AI 정밀 분석)';
  var MSG_UNKNOWN = '이 앱 버전에서는 폰 사양을 확인하지 못해서 기본 설정으로 동작해요';

  var TIER_INFO = {
    1: {
      key: 1, tier: 'Tier 1', name: '보급형', badge: '보급형 (Tier 1)',
      summary: '가장 가볍고 절대 안 튕겨요 · 처음 보는 앞면은 필요할 때 AI 정밀 분석으로 보완해요',
      color: '#1E5B46', bg: '#E8F6F0'
    },
    2: {
      key: 2, tier: 'Tier 2', name: '중급형', badge: '중급형 (Tier 2)',
      summary: '기울어진 포장지·화장품·약 날짜까지 더 잘 읽어요 · 초고성능 팩만 제한해요',
      color: '#8A5A12', bg: '#FFF4DC'
    },
    3: {
      key: 3, tier: 'Tier 3', name: '최신형', badge: '최신형 (Tier 3)',
      summary: '오프라인 인식률 끝판왕 풀옵션(Wi-Fi 팩 선택 시)',
      color: '#1C4B8A', bg: '#E8F1FB'
    }
  };

  /* 팩마다 최소로 필요한 등급 (v2.0 S급 팩 + NPU 가속 팩) */
  var PACK_MIN_TIER = {
    mobileclip_s0: 1,
    dinov2_small: 2,
    beautypackocr_ko: 2,
    smolvlm2_500m: 2,
    ppocr_npu_snapdragon: 3
  };

  var state = {
    platform: 'web', native: false, unknown: false, checked: false, phase: 'web',
    specs: null, specTier: 0, selectedTier: 0, override: null,
    autoFallback: null, notice: '', elapsedMs: 0,
    slowInferenceAt: 0, dismissedSig: '', lastAction: ''
  };

  /* ---------- helpers ---------- */
  function $id(id) { try { return document.getElementById(id); } catch (e) { return null; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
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
      var pl = c.Plugins && c.Plugins.WooriDeviceTier;
      if (!pl && typeof c.registerPlugin === 'function') { try { pl = c.registerPlugin('WooriDeviceTier'); } catch (e) { pl = null; } }
      if (pl && typeof pl.then === 'function') return null;
      return pl || null;
    } catch (e) { return null; }
  }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function lsJson(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }

  /* ---------- 사양 판별 ---------- */
  // Snapdragon 8 Gen 2~5 · Tensor G3~G5 · Exynos 2400/2500 · Dimensity 9200~9400 · 갤럭시 S23~S25/폴드5~7 모델명
  var FLAGSHIP_RE = /(SM8550|SM8650|SM8750|SM8850|8\s*GEN\s*[2345]|8\s*ELITE|TENSOR\s*G[345]|EXYNOS\s*2[45]00|MT69(?:85|89|91)|DIMENSITY\s*(?:9[234]00|9500)|SM-S9[123]|SM-F9[456])/i;

  function flagshipSoc(specs) {
    var s = specs || {};
    if (s.flagshipSoc === true || s.flagshipSoc === false) return s.flagshipSoc;
    var txt = [s.socModel, s.hardware, s.model].filter(Boolean).join(' ').trim();
    if (!txt) return null;
    return FLAGSHIP_RE.test(txt);
  }

  function ramGBOf(specs) {
    var s = specs || {};
    if (Number(s.ramGB) > 0) return Number(s.ramGB);
    if (Number(s.totalMem) > 0) return Math.max(1, Math.round(Number(s.totalMem) / 1e9));
    return 0;
  }

  /** 순수 함수 — 사양만 보고 3등급 판정 (Tier 3: 8GB+ & 여유 1GB+ & 플래그십 SoC) */
  function computeTier(specs) {
    var s = specs || {};
    if (s.isLowRamDevice) return 1;
    var ram = ramGBOf(s);
    if (!(ram > 0)) return 2;                 // RAM 정보 없음 → 안전한 중간값
    if (ram < 6) return 1;                    // 보급형
    if (ram < 8) return 2;                    // 중급형
    var free = Number(s.freeBytes) || 0;
    if (!(free >= MIN_FREE_TIER3)) return 2;  // 여유 공간 1GB 미만 → 중급형
    var fl = flagshipSoc(s);
    if (fl === true) return 3;
    if (fl === null && ram >= 12) return 3;   // SoC 정보가 없는 기기: 12GB+ 이면 최신형
    return 2;
  }

  function extractSpecs(r) {
    r = r || {};
    var totalMem = Number(r.totalMem) || 0;
    return {
      totalMem: totalMem,
      ramGB: Number(r.ramGB) || (totalMem > 0 ? Math.max(1, Math.round(totalMem / 1e9)) : 0),
      isLowRamDevice: !!r.isLowRamDevice,
      abis: Array.isArray(r.abis) ? r.abis.slice(0) : (Array.isArray(r.supportedAbis) ? r.supportedAbis.slice(0) : []),
      socModel: String(r.socModel || ''), hardware: String(r.hardware || ''), model: String(r.model || ''),
      manufacturer: String(r.manufacturer || ''), brand: String(r.brand || ''), sdkInt: Number(r.sdkInt) || 0,
      freeBytes: Number(r.freeBytes) || 0,
      flagshipSoc: (r.flagshipSoc === true || r.flagshipSoc === false) ? r.flagshipSoc : null
    };
  }

  function socLabel(specs) {
    var s = specs || {};
    var t = [s.socModel, s.hardware, s.model].filter(Boolean).join(' ').toUpperCase();
    if (/SM8650/.test(t)) return 'Snapdragon 8 Gen 3';
    if (/SM8550/.test(t)) return 'Snapdragon 8 Gen 2';
    if (/SM8750/.test(t)) return 'Snapdragon 8 Elite';
    if (/SM8850/.test(t)) return 'Snapdragon 8 Gen 5';
    if (/SM-S928|SM-S921|SM-S926/.test(t)) return '갤럭시 S24';
    if (/SM-F95|SM-F94|SM-F96/.test(t)) return '갤럭시 Z 폴드';
    var raw = s.socModel || s.hardware || s.model || '';
    return raw ? String(raw) : '칩 정보 없음';
  }

  function specLine() {
    var s = state.specs || {};
    var parts = [];
    if (s.ramGB > 0) parts.push('RAM ' + s.ramGB + 'GB');
    if (s.freeBytes > 0) parts.push('여유 공간 ' + Math.round(s.freeBytes / GB) + 'GB');
    parts.push(socLabel(s));
    if (s.model && s.model !== socLabel(s)) parts.push(s.model);
    return parts.join(' · ');
  }

  function tierInfo(t) { return TIER_INFO[Number(t)] || null; }
  function tierName(t) { var i = tierInfo(t); return i ? i.name + ' (' + i.tier + ')' : ''; }

  /* ---------- 저장/적용 ---------- */
  function loadSaved() { var o = lsJson(K_STATE, null); return (o && typeof o === 'object') ? o : {}; }
  function saveSaved(o) { lsSet(K_STATE, JSON.stringify(o || {})); }

  function refreshSlow() { state.slowInferenceAt = Number(lsGet(K_SLOW, '0')) || 0; return state.slowInferenceAt; }
  function recentSlow() {
    var at = state.slowInferenceAt || Number(lsGet(K_SLOW, '0')) || 0;
    return at > 0 && (Date.now() - at) <= SLOW_VALID_MS;
  }
  function getDismiss() { return lsJson(K_DISMISS, null) || null; }

  function applyNative(r) {
    r = r || {};
    state.platform = 'android'; state.native = true; state.unknown = false; state.phase = 'native';
    state.specs = extractSpecs(r);
    state.specTier = computeTier(state.specs);
    state.elapsedMs = Number(r.elapsedMs) || 0;

    var saved = loadSaved();
    var prevAuto = saved.autoFallback || null;
    var crash = !!(r.prevCrash || r.prevOom || r.autoFallback);
    var override = (saved.override != null && Number(saved.override) >= 1 && Number(saved.override) <= 3) ? Number(saved.override) : null;
    var selected = override != null ? Math.min(override, state.specTier) : state.specTier;

    if (crash) {
      var why = r.prevCrash ? 'crash' : 'oom';
      state.autoFallback = { at: Date.now(), reason: why, fromTier: override != null ? override : state.specTier };
      state.notice = MSG_FALLBACK;
      selected = 1; override = 1;
    } else {
      state.autoFallback = prevAuto;
      state.notice = '';
    }
    state.override = override;
    state.selectedTier = selected;
    state.checked = true;
    refreshSlow();
    var dis = getDismiss();
    state.dismissedSig = dis && dis.sig ? String(dis.sig) : '';
    saveSaved({ override: override, specTier: state.specTier, autoFallback: state.autoFallback, selectedTier: selected, updatedAt: Date.now() });
    tryResetWifiLaterIfNeeded(selected);
    renderSettings();
    return state;
  }

  function setWeb() {
    state.platform = 'web'; state.native = false; state.unknown = false; state.checked = true; state.phase = 'web';
    state.specs = null; state.specTier = 0; state.selectedTier = 0; state.override = null; state.autoFallback = null; state.notice = '';
    renderSettings();
    return state;
  }

  function setUnknown() {
    state.platform = 'android'; state.native = true; state.unknown = true; state.checked = true; state.phase = 'unsupported';
    state.specs = null; state.specTier = 0; state.selectedTier = 0; state.override = null; state.autoFallback = null; state.notice = '';
    renderSettings();
    return state;
  }

  function refreshStatus() {
    refreshSlow();
    if (!isNativeAndroid()) { var w = setWeb(); return Promise.resolve(w); }
    var plug = getPlugin();
    if (!plug || typeof plug.getTier !== 'function') { var u = setUnknown(); return Promise.resolve(u); }
    state.native = true; state.platform = 'android';
    return Promise.resolve(plug.getTier()).then(function (r) {
      if (!r || r.ok === false) { setUnknown(); return state; }
      return applyNative(r);
    }, function () { setUnknown(); return state; });
  }

  /* ---------- 팩 게이팅 ---------- */
  function installedPackIds() {
    try {
      var AP = window.WooriAdvancedPacks; if (!AP || typeof AP.state !== 'function') return [];
      var packs = AP.state().packs || {};
      var out = [];
      for (var k in packs) if (packs.hasOwnProperty(k) && packs[k] && packs[k].installed) out.push(k);
      return out;
    } catch (e) { return []; }
  }
  function minTierOf(id) { return PACK_MIN_TIER[String(id || '')] || 1; }

  /**
   * 팩을 이 폰에서 받아도 되는지:
   *   { allowed, locked, needConfirm, reason, message }
   * Tier 1 → 기본형(최소 등급 1)만 · 무거운 팩은 회색 잠금 + 친절 안내
   * Tier 2 → SmolVLM2-500M 은 경고 확인 후 허용
   * Tier 3 → 전부 허용
   */
  function canDownloadPack(id) {
    id = String(id || '');
    var min = minTierOf(id);
    if (!state.checked) return { allowed: true, locked: false, needConfirm: false, reason: 'unchecked' };
    if (state.platform === 'web' || state.unknown || !state.selectedTier) {
      return { allowed: true, locked: false, needConfirm: false, reason: state.platform === 'web' ? 'web' : 'unknown' };
    }
    var tier = state.selectedTier;
    if (min > tier) {
      if (state.specTier === 1) {
        return { allowed: false, locked: true, needConfirm: false, reason: 'tier1_memory', message: TIER1_LOCK_MSG };
      }
      if (min > state.specTier) {
        return { allowed: false, locked: true, needConfirm: false, reason: 'spec_too_low', message: '이 팩은 최신형 폰(NPU)에서 가장 잘 맞아요 · 지금 폰에는 기본 OCR 팩을 추천해요' };
      }
      return { allowed: false, locked: true, needConfirm: false, reason: 'tier_lowered', message: '지금은 가볍게 낮춘 기본형이에요 · [↑ 성능 올리기]를 누르면 이 팩을 받을 수 있어요' };
    }
    if (id === 'smolvlm2_500m' && tier === 2) {
      return { allowed: true, locked: false, needConfirm: true, reason: 'tier2_confirm', message: MSG_TIER2_CONFIRM };
    }
    return { allowed: true, locked: false, needConfirm: false, reason: 'ok' };
  }

  function fmtMB(bytes) {
    var mib = (Number(bytes) || 0) / 1048576;
    return (mib >= 10 ? mib.toFixed(1) : mib.toFixed(2)) + 'MB';
  }

  /** Tier 2 경고 확인 창 — [그래도 받기] / [취소] */
  function confirmPackDownload(id) {
    return new Promise(function (resolve) {
      try {
        var old = $id('deviceTierConfirmBackdrop'); if (old && old.parentNode) old.parentNode.removeChild(old);
        var pk = null;
        try { if (window.WooriAdvancedPacks && WooriAdvancedPacks.packById) pk = WooriAdvancedPacks.packById(id); } catch (e0) {}
        if (!pk) { try { var AP = window.WooriAdvancedPacks; if (AP) { var all = (AP.ALL_PACKS || AP.PACKS || []); for (var i = 0; i < all.length; i++) if (all[i].id === id) pk = all[i]; } } catch (e1) {} }
        var sizeTx = pk && pk.totalBytes ? ('약 ' + fmtMB(pk.totalBytes) + '를 Wi-Fi에서 내려받아요') : 'Wi-Fi에서 내려받아요';
        var wrap = document.createElement('div');
        wrap.id = 'deviceTierConfirmBackdrop';
        wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
        wrap.style.cssText = 'position:fixed;inset:0;z-index:270;background:rgba(15,25,20,.45);display:flex;align-items:center;justify-content:center;padding:18px;';
        wrap.innerHTML = ''
          + '<div style="background:#fff;border-radius:16px;padding:16px 16px 14px;width:100%;max-width:320px;box-shadow:0 12px 32px rgba(0,0,0,.18);">'
          + '  <div style="font-size:15px;font-weight:900;color:#17231D;line-height:1.35;">잠깐만요! 🙀</div>'
          + '  <div id="deviceTierConfirmMsg" style="font-size:12.5px;font-weight:800;color:#8A5A12;margin-top:7px;line-height:1.5;word-break:keep-all;">' + esc(MSG_TIER2_CONFIRM) + '</div>'
          + '  <div style="font-size:11px;color:var(--quiet);margin-top:5px;line-height:1.5;word-break:keep-all;">그래도 받으면 ' + esc(sizeTx) + '. 언제든 [↓ 가볍게 낮추기]로 지울 수 있어요.</div>'
          + '  <div style="display:flex;gap:7px;margin-top:12px;">'
          + '    <button type="button" id="deviceTierConfirmCancel" class="btn-soft" style="flex:1 1 0;min-width:0;height:42px;font-size:12.5px;font-weight:800;">취소</button>'
          + '    <button type="button" id="deviceTierConfirmOk" class="seg-btn active" style="flex:1 1 0;min-width:0;height:42px;font-size:12.5px;font-weight:900;">그래도 받기</button>'
          + '  </div>'
          + '</div>';
        document.body.appendChild(wrap);
        function done(ok) { try { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); } catch (e) {} resolve(!!ok); }
        $id('deviceTierConfirmOk').onclick = function () { done(true); };
        $id('deviceTierConfirmCancel').onclick = function () { done(false); };
        wrap.onclick = function (ev) { if (ev.target === wrap) done(false); };
      } catch (e) { resolve(false); }
    });
  }

  /* ---------- 선제 교정 안내 (evaluateTierMismatch) ---------- */
  function heavyInstalledFor(tier) {
    var ids = installedPackIds(); var out = [];
    for (var i = 0; i < ids.length; i++) if (minTierOf(ids[i]) > tier) out.push(ids[i]);
    return out;
  }

  /**
   * 지금 상태가 폰 사양과 안 맞는지 판단한다.
   *  · 과사양(overload): 사양보다 무거운 팩 설치 · 추론 4초↑ 지연 · 직전 OOM/크래시
   *  · 저활용(underuse): 최신형(Tier 3)인데 기본형(Tier 1)만 쓰는 중
   *  · 정상: null (조용히 아무 말도 하지 않는다)
   */
  function evaluateTierMismatch(opts) {
    opts = opts || {};
    if (!state.checked || state.platform === 'web' || state.unknown) return null;
    if (!state.selectedTier) return null;
    var tier = state.selectedTier;
    var heavy = heavyInstalledFor(tier);
    var slow = recentSlow();
    var oom = !!(state.autoFallback && state.autoFallback.at);
    var type = null, reason = '';
    if (heavy.length) { type = 'overload'; reason = 'heavy_pack'; }
    else if (slow) { type = 'overload'; reason = 'slow_inference'; }
    else if (state.specTier === 3 && tier === 1 && !oom) { type = 'underuse'; reason = 'flagship_on_tier1'; }
    if (!type) return null;

    var sig = type + '|' + tier + '|' + heavy.join(',') + '|' + (slow ? '1' : '0') + (oom ? '|oom' : '');
    var dis = getDismiss();
    var dismissed = !opts.ignoreDismiss && !!(dis && dis.sig === sig);
    if (type === 'overload') {
      return {
        type: 'overload', reason: reason, tier: tier, specTier: state.specTier,
        packs: heavy, slow: slow, oom: oom,
        message: MSG_OVERLOAD, sig: sig, dismissed: dismissed,
        actions: [ { id: 'downgrade', label: '바로 낮추기', primary: true }, { id: 'keep', label: '유지하기', primary: false } ]
      };
    }
    return {
      type: 'underuse', reason: reason, tier: tier, specTier: state.specTier,
      packs: [], slow: slow, oom: oom,
      message: MSG_UNDERUSE, sig: sig, dismissed: dismissed,
      actions: [ { id: 'upgrade', label: '성능 올리기', primary: true }, { id: 'later', label: '나중에', primary: false } ]
    };
  }

  function dismissMismatch(sig) {
    if (!sig) { var mm = evaluateTierMismatch({ ignoreDismiss: true }); sig = mm ? mm.sig : ''; }
    if (!sig) return;
    state.dismissedSig = sig;
    lsSet(K_DISMISS, JSON.stringify({ sig: sig, at: Date.now() }));
    renderSettings();
  }

  /* ---------- 등급 전환 ---------- */
  function persistSelection() {
    var saved = loadSaved();
    saved.override = state.override; saved.specTier = state.specTier; saved.selectedTier = state.selectedTier;
    saved.autoFallback = state.autoFallback; saved.updatedAt = Date.now();
    saveSaved(saved);
  }

  function upgrade() {
    refreshStatusSyncOnly();
    if (state.platform === 'web') return { ok: false, reason: 'web', message: MSG_WEB };
    if (state.unknown) return { ok: false, reason: 'unknown', message: MSG_UNKNOWN };
    if (state.specTier === 1) {
      state.lastAction = 'tier1_locked';
      return { ok: false, reason: 'tier1_locked', tier: 1, message: '이 폰은 메모리가 6GB 미만이라 더 무거운 등급은 앱이 꺼질 수 있어서 잠가 뒀어요. 지금 등급이 이 폰에 가장 안전하고 빨라요 😊' };
    }
    if (state.selectedTier >= state.specTier) {
      var t = state.specTier;
      state.lastAction = 'already_max';
      var m = t === 3
        ? '이미 최신형 풀옵션이에요 — Wi-Fi에서 SmolVLM2-500M·NPU 가속 팩을 받으면 오프라인 인식률이 더 올라가요'
        : '이미 이 폰에 맞는 중급형 최고 설정이에요 — Wi-Fi에서 DINOv2-Small·PP-OCRv6 Small·BeautyPackOCR-KO를 골라 받아 보세요';
      renderSettings();
      return { ok: true, tier: t, alreadyMax: true, message: m };
    }
    state.selectedTier = state.specTier;
    state.override = null;
    state.autoFallback = null; state.notice = '';
    persistSelection();
    lsDel(K_DISMISS);
    renderSettings();
    return { ok: true, tier: state.selectedTier, message: '↑ ' + tierName(state.selectedTier) + '으로 올렸어요 — ' + (tierInfo(state.selectedTier) || {}).summary };
  }

  function clearHeavyPacks(maxTier) {
    var AP = window.WooriAdvancedPacks;
    if (!AP || typeof AP.remove !== 'function') return Promise.resolve([]);
    var tier = (maxTier == null) ? state.selectedTier : maxTier;
    var ids = installedPackIds().filter(function (id) { return minTierOf(id) > tier; });
    var tasks = ids.map(function (id) {
      try { return Promise.resolve(AP.remove(id)).catch(function () { return null; }); } catch (e) { return Promise.resolve(null); }
    });
    return Promise.all(tasks).then(function () { return ids; });
  }

  function downgrade() {
    refreshStatusSyncOnly();
    if (state.platform === 'web') return Promise.resolve({ ok: false, reason: 'web', tier: 0, removed: [], message: MSG_WEB });
    if (state.unknown) return Promise.resolve({ ok: false, reason: 'unknown', tier: 0, removed: [], message: MSG_UNKNOWN });
    var heavy = installedPackIds().filter(function (id) { return minTierOf(id) > 1; });
    var wasTier = state.selectedTier;
    state.selectedTier = 1;
    state.override = 1;
    state.autoFallback = null; state.notice = '';
    persistSelection();
    lsDel(K_DISMISS);
    state.lastAction = 'downgrade';
    renderSettings();
    return clearHeavyPacks(1).then(function (removed) {
      state.lastAction = 'downgraded';
      renderSettings();
      var n = removed.length;
      return {
        ok: true, tier: 1, removed: removed,
        message: '↓ 가볍게 낮췄어요 — ' + (n > 0 ? '무거운 팩 ' + n + '개를 지우고 ' : '') + '가장 가볍고 빠른 기본형으로 바꿨어요' + (wasTier === 1 ? ' (이미 기본형이었어요)' : '')
      };
    });
  }

  /** 목표 등급으로 직접 전환 (Tier 1/2/3) — UI·테스트·명령 공용 */
  function requestTier(target) {
    target = Number(target) || 0;
    if (target < 1 || target > 3) return Promise.resolve({ ok: false, reason: 'bad_tier', message: '등급을 찾지 못했어요' });
    if (state.platform === 'web') return Promise.resolve({ ok: false, reason: 'web', message: MSG_WEB });
    if (state.unknown) return Promise.resolve({ ok: false, reason: 'unknown', message: MSG_UNKNOWN });
    if (target > state.specTier) {
      if (state.specTier === 1) return Promise.resolve({ ok: false, reason: 'tier1_locked', tier: 1, message: TIER1_LOCK_MSG });
      return Promise.resolve({ ok: false, reason: 'spec_too_low', tier: state.selectedTier, message: '이 폰은 ' + tierName(state.specTier) + '이 최대 등급이에요 — 이 폰에 맞는 팩을 Wi-Fi에서 받아 보세요' });
    }
    if (target === 1) return downgrade();
    state.selectedTier = target; state.override = (target === state.specTier) ? null : target;
    state.autoFallback = null; state.notice = '';
    persistSelection(); lsDel(K_DISMISS); renderSettings();
    return Promise.resolve({ ok: true, tier: target, removed: [], message: '↑ ' + tierName(target) + '으로 바꿨어요 — ' + (tierInfo(target) || {}).summary });
  }

  function refreshStatusSyncOnly() {
    if (state.platform !== 'android') return;
    if (state.specs && !state.unknown && state.checked) return;   // 이미 확인됨
  }

  /* ---------- 지연 기록 (4초↑) ---------- */
  function noteInference(ms) {
    ms = Number(ms) || 0;
    if (ms >= SLOW_INFER_MS) {
      state.slowInferenceAt = Date.now();
      lsSet(K_SLOW, String(state.slowInferenceAt));
      renderSettings();
      return true;
    }
    return false;
  }
  function clearSlowFlag() { state.slowInferenceAt = 0; lsDel(K_SLOW); renderSettings(); }

  /* ---------- 말·채팅 인텐트 라우팅 ---------- */
  function routeIntent(text) {
    var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!t) return null;
    if (/(내\s*폰|폰|기기|휴대폰|핸드폰|이\s*폰|지금\s*폰|핸폰)[^]{0,8}(등급|사양|성능|몇\s*등급)/.test(t)
      || /^(?:내\s*)?(?:폰\s*)?(?:사양|등급)[^]{0,4}(?:뭐|몇|어때|알려|보여)/.test(t)
      || /몇\s*등급/.test(t)) return 'tier_status';
    if (/(사양|성능|등급)[^]{0,4}(낮|내려|내춰|다운)/.test(t)
      || /(가볍게|기본형|라이트)[^]{0,4}(바꿔|전환|낮춰|해|로)/.test(t)) return 'tier_down';
    if (/(사양|성능|등급)[^]{0,4}(올|높|업)|업그레이드/.test(t)
      || /(고성능|최신형|풀옵션)[^]{0,4}(으로|바꿔|전환|올려)/.test(t)) return 'tier_up';
    if (/(고급\s*팩|받은\s*팩|모델\s*팩|팩)[^]{0,3}(지워|지우|삭제|없애|비워)/.test(t)
      || /(용량|저장\s*공간)[^]{0,4}(비워|확보|지워)/.test(t)) return 'tier_pack_clear';
    return null;
  }

  /* ---------- 상태 1줄 안내 ---------- */
  function statusCard() {
    if (state.platform === 'web') return MSG_WEB;
    if (state.unknown) return MSG_UNKNOWN;
    if (!state.checked) return '내 폰 사양을 확인하고 있어요';
    var info = tierInfo(state.selectedTier) || {};
    return '지금 폰은 ' + info.badge + ' — ' + info.summary + ' · ' + specLine();
  }

  function openTierCard() {
    try {
      if (window.WooriAppHooks && typeof window.WooriAppHooks.openSettingsSheet === 'function') window.WooriAppHooks.openSettingsSheet();
      else if (typeof window.openSettingsSheet === 'function') window.openSettingsSheet();
    } catch (e) {}
    setTimeout(function () {
      try { var box = $id('deviceTierBox'); if (box && box.scrollIntoView) box.scrollIntoView({ block: 'start' }); } catch (e) {}
    }, 80);
  }

  /* ---------- 렌더 ---------- */
  function bubbleHtml(mm, scope) {
    if (!mm) return '';
    var primary = mm.actions[0], secondary = mm.actions[1];
    var actP = primary.id === 'downgrade' ? 'downgrade' : 'upgrade';
    var actS = primary.id === 'downgrade' ? 'keep' : 'later';
    var pid = scope + 'ProactivePrimary';
    var sid = scope + 'ProactiveSecondary';
    return '<div id="' + scope + 'Bubble" data-mismatch="' + esc(mm.type) + '" style="display:flex;gap:8px;align-items:flex-start;background:#FFF8E8;border:1.5px solid #F2D18B;border-radius:12px;padding:9px 10px;margin:8px 0 0;width:100%;box-sizing:border-box;">'
      + '  <div style="font-size:19px;line-height:1.1;flex:0 0 auto;" aria-hidden="true">🐱</div>'
      + '  <div style="flex:1;min-width:0;">'
      + '    <div style="font-size:11.5px;font-weight:800;color:#5A4310;line-height:1.45;word-break:keep-all;">' + esc(mm.message) + '</div>'
      + '    <div style="display:flex;gap:6px;margin-top:7px;">'
      + '      <button type="button" id="' + pid + '" data-tier-act="' + actP + '" data-tier-sig="' + esc(mm.sig) + '" class="seg-btn active" style="flex:1 1 0;min-width:0;height:36px;font-size:11.5px;font-weight:900;border-radius:10px;padding:0 6px;word-break:keep-all;">' + esc(primary.label) + '</button>'
      + '      <button type="button" id="' + sid + '" data-tier-act="' + actS + '" data-tier-sig="' + esc(mm.sig) + '" class="btn-soft" style="flex:0 0 auto;min-width:62px;height:36px;font-size:11.5px;font-weight:800;border-radius:10px;padding:0 10px;">' + esc(secondary.label) + '</button>'
      + '    </div>'
      + '  </div>'
      + '</div>';
  }

  function wifiBannerHtml() {
    if (state.platform !== 'android' || state.unknown || state.specTier !== 3 || state.selectedTier !== 3) return '';
    var AP = window.WooriAdvancedPacks;
    var installed = false, sizeTx = '';
    try { if (AP && AP.state) { var st = (AP.state().packs || {})['smolvlm2_500m']; installed = !!(st && st.installed); } } catch (e) {}
    try { if (AP && AP.packById) { var pk = AP.packById('smolvlm2_500m'); if (pk) sizeTx = ' (' + fmtMB(pk.totalBytes) + ')'; } } catch (e1) {}
    if (installed) return '';
    var later = Number(lsGet(K_WIFI_LATER, '0')) || 0;
    if (later > 0 && (Date.now() - later) < 3 * 24 * 3600 * 1000) return '';
    return '<div id="deviceTierWifiBanner" style="margin-top:8px;background:#EAF3FF;border:1.5px solid #B9D5F5;border-radius:12px;padding:9px 10px;">'
      + '  <div style="font-size:11.5px;font-weight:800;color:#1C4B8A;line-height:1.45;word-break:keep-all;">✨ 최신폰이네요! Wi-Fi에서 무료 끝판왕 팩' + esc(sizeTx) + '을 받으면 오프라인 인식률이 더 올라가요</div>'
      + '  <div style="display:flex;gap:6px;margin-top:7px;">'
      + '    <button type="button" id="deviceTierWifiGetBtn" data-tier-act="wifi_get" class="seg-btn active" style="flex:1 1 0;min-width:0;height:36px;font-size:11.5px;font-weight:900;border-radius:10px;">받기</button>'
      + '    <button type="button" id="deviceTierWifiLaterBtn" data-tier-act="wifi_later" class="btn-soft" style="flex:0 0 auto;min-width:62px;height:36px;font-size:11.5px;font-weight:800;border-radius:10px;">나중에</button>'
      + '  </div>'
      + '</div>';
  }

  function renderProactive() {
    var el = $id('deviceTierProactiveBubble'); if (!el) return;
    var mm = evaluateTierMismatch();
    if (!mm || mm.dismissed) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = 'block';
    el.style.margin = '0 0 12px';
    el.innerHTML = bubbleHtml(mm, 'deviceTierTop');
  }

  function compareRow(t) {
    var info = TIER_INFO[t];
    var cur = state.selectedTier === t;
    return '<div data-tier-compare="' + t + '" style="display:flex;gap:6px;align-items:flex-start;padding:3px 6px;border-radius:8px;background:' + (cur ? '#FFFFFF' : 'transparent') + ';border:1px solid ' + (cur ? '#BFDCCF' : 'transparent') + ';">'
      + '<span style="flex:0 0 auto;font-size:10px;font-weight:900;color:' + info.color + ';background:' + info.bg + ';border-radius:999px;padding:1px 6px;line-height:1.5;white-space:nowrap;">' + info.name + '</span>'
      + '<span style="flex:1;min-width:0;font-size:10.5px;font-weight:700;color:' + (cur ? '#17231D' : 'var(--quiet)') + ';line-height:1.45;word-break:keep-all;">' + esc(info.summary) + '</span>'
      + '</div>';
  }

  function renderSettings() {
    renderProactive();
    var box = $id('deviceTierBox'); if (!box) return;
    var web = state.platform === 'web';
    var unknown = state.unknown;
    var info = tierInfo(state.selectedTier);
    var badgeTx = web ? '웹/아이폰 기본 모드' : (unknown ? '기본 모드' : (info ? info.badge : '확인 중…'));
    var badgeBg = web ? '#EEF1F0' : (unknown ? '#EEF1F0' : (info ? info.bg : '#EEF1F0'));
    var badgeFg = web ? '#5A6E66' : (unknown ? '#5A6E66' : (info ? info.color : '#5A6E66'));

    var html = '';
    html += '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">'
      + '  <div style="font-size:12.5px;font-weight:800;line-height:1.35;min-width:0;">📱 내 폰 사양 등급</div>'
      + '  <span id="deviceTierBadge" style="flex:0 0 auto;font-size:10.5px;font-weight:900;color:' + badgeFg + ';background:' + badgeBg + ';border-radius:999px;padding:3px 8px;line-height:1.3;white-space:nowrap;">' + esc(badgeTx) + '</span>'
      + '</div>';

    if (web) {
      html += '<div id="deviceTierSummary" style="font-size:11.5px;font-weight:800;color:#33493F;margin-top:5px;line-height:1.45;word-break:keep-all;">' + esc(MSG_WEB) + '</div>'
        + '<div style="font-size:10.5px;color:var(--quiet);margin-top:3px;line-height:1.45;word-break:keep-all;">아이폰·PC 웹에서는 기기 등급을 나누지 않고, 바코드·브라우저 OCR·AI 정밀 분석을 그대로 써요.</div>';
    } else if (unknown) {
      html += '<div id="deviceTierSummary" style="font-size:11.5px;font-weight:800;color:#33493F;margin-top:5px;line-height:1.45;word-break:keep-all;">' + esc(MSG_UNKNOWN) + '</div>';
    } else if (!state.checked) {
      html += '<div id="deviceTierSummary" style="font-size:11.5px;font-weight:700;color:var(--quiet);margin-top:5px;line-height:1.45;">폰 사양을 확인하고 있어요…</div>';
    } else {
      html += '<div id="deviceTierSummary" data-tier="' + state.selectedTier + '" style="font-size:11.5px;font-weight:800;color:#33493F;margin-top:5px;line-height:1.45;word-break:keep-all;">' + esc(info ? info.summary : '') + '</div>';
      html += '<div id="deviceTierSpecs" style="font-size:10px;color:var(--quiet);margin-top:2px;line-height:1.4;word-break:keep-all;">' + esc(specLine()) + (state.elapsedMs > 0 ? ' · 판별 ' + (state.elapsedMs < 1 ? state.elapsedMs.toFixed(2) : state.elapsedMs.toFixed(1)) + 'ms' : '') + '</div>';

      // 등급별 기능 차이 초간단 비교
      html += '<div id="deviceTierCompare" style="display:grid;gap:2px;margin-top:7px;background:#F7FAF9;border-radius:10px;padding:5px 3px;">'
        + compareRow(1) + compareRow(2) + compareRow(3)
        + '</div>';

      // 성능 올리기 / 가볍게 낮추기
      var specTier = state.specTier;
      var upLocked = specTier === 1;
      var upColor = upLocked ? '#B9CBC4' : '#2E9E7E';
      html += '<div style="display:flex;gap:6px;margin-top:8px;">'
        + '  <button type="button" id="deviceTierUpBtn" data-tier-act="upgrade" ' + (upLocked ? 'disabled aria-disabled="true" ' : '') + 'style="flex:1 1 0;min-width:0;min-height:38px;border:0;border-radius:10px;background:' + upColor + ';color:#fff;font-size:11.5px;font-weight:900;font-family:inherit;cursor:' + (upLocked ? 'default' : 'pointer') + ';padding:4px 6px;line-height:1.3;word-break:keep-all;">' + (upLocked ? '🔒 ↑ 성능 올리기' : '↑ 성능 올리기') + '</button>'
        + '  <button type="button" id="deviceTierDownBtn" data-tier-act="downgrade" class="btn-soft" style="flex:1 1 0;min-width:0;min-height:38px;border-radius:10px;font-size:11.5px;font-weight:900;padding:4px 6px;line-height:1.3;word-break:keep-all;">↓ 가볍게 낮추기(용량 비우기)</button>'
        + '</div>';
      html += '<div id="deviceTierUsage" style="font-size:10px;color:var(--quiet);margin-top:5px;line-height:1.45;word-break:keep-all;">'
        + (upLocked ? '🔒 ' + esc(TIER1_LOCK_MSG) : '↑ 성능 올리기: 이 폰에 맞는 더 정밀한 팩 안내를 받아요 · ↓ 가볍게 낮추기: 받은 무거운 팩을 지우고 가장 빠른 기본형으로 바꿔요')
        + '</div>';

      var mm = evaluateTierMismatch();
      if (mm && !mm.dismissed) html += bubbleHtml(mm, 'deviceTierCard');
      if (state.notice) html += '<div id="deviceTierNotice" style="margin-top:7px;font-size:10.5px;font-weight:800;color:#8A5A12;background:#FFF4DC;border-radius:9px;padding:6px 8px;line-height:1.45;word-break:keep-all;">🔁 ' + esc(state.notice) + '</div>';
      html += wifiBannerHtml();
    }
    box.innerHTML = html;
    try { if (window.WooriAdvancedPacks && typeof WooriAdvancedPacks.renderV2Catalog === 'function') WooriAdvancedPacks.renderV2Catalog(); } catch (e) {}
    try { if (window.WooriVoiceVad202 && typeof WooriVoiceVad202.injectTierSection === 'function') WooriVoiceVad202.injectTierSection(); } catch (eV) {}
  }

  function tryResetWifiLaterIfNeeded(tier) {
    if (tier !== 3) { try { lsDel(K_WIFI_LATER); } catch (e) {} }
  }

  /* ---------- 이벤트 ---------- */
  function toast(msg) { try { if (typeof window.wooriToast === 'function') window.wooriToast(msg); } catch (e) {} }

  function bindUi() {
    if (window.__pjsDeviceTierUiBound) return; window.__pjsDeviceTierUiBound = true;
    document.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('[data-tier-act]') : null;
      if (!t) return;
      var act = t.getAttribute('data-tier-act'); var sig = t.getAttribute('data-tier-sig') || '';
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {}
      if (act === 'downgrade') {
        downgrade().then(function (r) { renderSettings(); toast(r.message || '↓ 가볍게 낮췄어요'); });
      } else if (act === 'upgrade') {
        var r = upgrade(); renderSettings();
        if (window.WooriAdvancedPacks && WooriAdvancedPacks.renderSettings) { try { WooriAdvancedPacks.renderSettings(); } catch (e1) {} }
        if (!r.ok && r.message) toast(r.message); else if (r.message) toast(r.message);
      } else if (act === 'keep' || act === 'later') {
        dismissMismatch(sig);
      } else if (act === 'wifi_get') {
        if (window.WooriAdvancedPacks && WooriAdvancedPacks.download) {
          WooriAdvancedPacks.download('smolvlm2_500m').then(function (res) {
            renderSettings();
            if (res && res.ok) toast('🧠 끝판왕 팩 저장 완료 — 크기+SHA-256 확인 ✓');
          });
        }
      } else if (act === 'wifi_later') {
        lsSet(K_WIFI_LATER, String(Date.now()));
        renderSettings();
      } else if (act === 'open_settings') {
        openTierCard();
      }
    });
  }

  function boot() {
    bindUi();
    refreshSlow();
    renderSettings();
    refreshStatus();
    try {
      if (typeof window.openSettingsSheet === 'function' && !window.openSettingsSheet.__deviceTierWrapped) {
        var orig = window.openSettingsSheet;
        var wrapped = function () {
          var r = orig.apply(this, arguments);
          setTimeout(function () { try { renderSettings(); if (state.checked && state.platform === 'android' && !state.unknown) refreshStatus(); } catch (e) {} }, 30);
          return r;
        };
        wrapped.__deviceTierWrapped = true;
        window.openSettingsSheet = wrapped;
      }
      if (window.WooriAppHooks && typeof window.WooriAppHooks.openSettingsSheet === 'function' && !window.WooriAppHooks.openSettingsSheet.__deviceTierWrapped) {
        var origH = window.WooriAppHooks.openSettingsSheet;
        var wrappedH = function () {
          var r2 = origH.apply(this, arguments);
          setTimeout(function () { try { renderSettings(); if (state.checked && state.platform === 'android' && !state.unknown) refreshStatus(); } catch (e2) {} }, 30);
          return r2;
        };
        wrappedH.__deviceTierWrapped = true;
        window.WooriAppHooks.openSettingsSheet = wrappedH;
      }
    } catch (e) {}
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }

  // 🧠 v3.0 대비 — Tier 3 선택형 Wi-Fi 두뇌 팩 로드맵 (기본 번들 0MB · 아직 실제 런타임 미연결 · 출시 전 라이선스 재확인)
  var ROADMAP_PACKS = [
    { id: 'kanana_15_21b_litertlm', label: 'Kanana 1.5 2.1B (LiteRT-LM)', size: '~1.97GB', minTier: 3, license: '출시 전 재확인 필요', licenseOk: false, runtime: 'not_wired', note: 'Tier 3 최신형 선택형 Wi-Fi 두뇌 팩 로드맵 · 기본 번들 0MB · 아직 런타임 미연결 · 출시 전 라이선스 재확인', badge: 'Tier 3 Wi-Fi 팩 · ~1.97GB' },
    { id: 'litertlm_v0200_session_lora', label: 'LiteRT-LM v0.20.0 세션 LoRA', size: '런타임', minTier: 3, license: 'Apache 2.0(예정 · 출시 전 재확인)', licenseOk: true, runtime: 'not_wired', note: '세션 LoRA 온디바이스 적응 학습 런타임 로드맵 · 기본 번들 0MB · 미연결 · 출시 전 라이선스 재확인', badge: 'Tier 3 · 런타임 로드맵' },
    { id: 'online_sdft', label: 'Online-SDFT 방식 지연 피드백 학습 (MIT)', size: '순수 JS 로거 0MB', minTier: 2, license: 'MIT', licenseOk: true, runtime: 'logger_only', note: '지연 피드백 에피소드 로거(sdft-logger-v202.js)만 현재 동작 · 학습 런타임은 차기 로드맵 · 출시 전 라이선스 재확인', badge: 'MIT · 로거 동작 · 학습 미연결' },
    { id: 'mobilefinetuner', label: 'MobileFineTuner (온디바이스 미세조정)', size: '차기 로드맵', minTier: 3, license: '출시 전 재확인 필요', licenseOk: false, runtime: 'not_wired', note: 'Tier 3 선택형 온디바이스 미세조정 로드맵 · 기본 번들 0MB · 미연결 · 출시 전 라이선스 재확인', badge: 'Tier 3 · 로드맵' },
    { id: 'engram', label: 'engram (Apache 2.0)', size: '차기 로드맵', minTier: 3, license: 'Apache 2.0', licenseOk: true, runtime: 'not_wired', note: 'Tier 3 선택형 기억·학습 팩 로드맵 · 기본 번들 0MB · 아직 런타임 미연결 · 출시 전 라이선스 재확인', badge: 'Apache 2.0 · Tier 3 로드맵' }
  ];

  window.WooriDeviceTier = {
    ROADMAP_PACKS: ROADMAP_PACKS,
    VERSION: VERSION, RELEASE: VERSION,
    TIERS: TIER_INFO, PACK_MIN_TIER: PACK_MIN_TIER,
    MSG_TIER1_LOCK: TIER1_LOCK_MSG, MSG_OVERLOAD: MSG_OVERLOAD, MSG_UNDERUSE: MSG_UNDERUSE,
    MSG_TIER2_CONFIRM: MSG_TIER2_CONFIRM, MSG_FALLBACK: MSG_FALLBACK, MSG_WEB: MSG_WEB,
    state: function () { return state; },
    refreshStatus: refreshStatus,
    renderSettings: renderSettings,
    onPacksChanged: function () { renderSettings(); },
    computeTier: computeTier,
    flagshipSoc: flagshipSoc,
    evaluateTierMismatch: evaluateTierMismatch,
    dismissMismatch: dismissMismatch,
    canDownloadPack: canDownloadPack,
    confirmPackDownload: confirmPackDownload,
    upgrade: upgrade,
    downgrade: downgrade,
    requestTier: requestTier,
    clearHeavyPacks: clearHeavyPacks,
    noteInference: noteInference,
    clearSlowFlag: clearSlowFlag,
    routeIntent: routeIntent,
    statusCard: statusCard,
    openTierCard: openTierCard,
    fmtMB: fmtMB,
    _internals: {
      applyNative: applyNative, setWeb: setWeb, setUnknown: setUnknown,
      extractSpecs: extractSpecs, ramGBOf: ramGBOf, specLine: specLine, minTierOf: minTierOf,
      flagshipRegex: FLAGSHIP_RE,
      installedPackIds: installedPackIds, heavyInstalledFor: heavyInstalledFor,
      _setState: function (p) { if (p) for (var k in p) if (p.hasOwnProperty(k)) state[k] = p[k]; renderSettings(); },
      reset: function () {
        lsDel(K_STATE); lsDel(K_SLOW); lsDel(K_DISMISS); lsDel(K_WIFI_LATER);
        state.platform = 'web'; state.native = false; state.unknown = false; state.checked = false; state.phase = 'web';
        state.specs = null; state.specTier = 0; state.selectedTier = 0; state.override = null;
        state.autoFallback = null; state.notice = ''; state.elapsedMs = 0; state.slowInferenceAt = 0; state.dismissedSig = '';
        renderSettings();
      }
    }
  };
})();
