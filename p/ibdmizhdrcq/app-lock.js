/* ============================================================
 * 포켓집사 — 🔒 앱 잠금 (4자리 PIN · 생체인증)   WooriAppLock
 * ------------------------------------------------------------
 * · 설정에서 켜면 앱을 열 때마다 잠금 화면(큼직한 숫자 키패드)이 먼저 뜬다.
 * · PIN 은 기기 안에서만 SHA-256(소금 + PIN) 해시로 저장한다 (원문 저장 0 · 서버 전송 0).
 * · Android 앱에서는 생체인증(PocketAppLock · BiometricPrompt)도 켤 수 있다.
 *   (웹/브라우저에서는 PIN 만 사용)
 * ============================================================ */
(function () {
  'use strict';

  var K_ENABLED = 'app_lock_enabled';
  var K_HASH = 'app_lock_pin_hash';
  var K_SALT = 'app_lock_pin_salt';
  var K_BIO = 'app_lock_bio';
  var K_RQ = 'app_lock_recovery_q';
  var K_RA_HASH = 'app_lock_recovery_a_hash';
  var K_RA_SALT = 'app_lock_recovery_a_salt';
  var SCREEN_ID = 'appLockScreen';
  var STYLE_ID = 'appLockStyle';
  var AUTO_LOCK_MS = 30000;

  var pinBuffer = '';
  var wrongCount = 0;
  var hiddenAt = 0;
  var bioBusy = false;

  function $(id) { return document.getElementById(id); }
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function setLs(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function isEnabled() { return ls(K_ENABLED) === '1' && !!ls(K_HASH); }
  function isBioEnabled() { return isEnabled() && ls(K_BIO) === '1'; }
  function hasPin() { return !!ls(K_HASH); }

  function randomSalt() {
    try {
      var a = new Uint8Array(12);
      if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
      else for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
      return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    } catch (e) { return String(Date.now()) + Math.random().toString(36).slice(2); }
  }

  function sha256Hex(str) {
    return new Promise(function (resolve) {
      try {
        if (window.crypto && crypto.subtle && crypto.subtle.digest) {
          var data = new TextEncoder().encode(str);
          crypto.subtle.digest('SHA-256', data).then(function (buf) {
            var arr = Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
            resolve(arr);
          }).catch(function () { resolve(fallbackHash(str)); });
          return;
        }
      } catch (e) {}
      resolve(fallbackHash(str));
    });
  }

  function fallbackHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return 'fnv_' + (h >>> 0).toString(16);
  }

  function hashPin(pin, salt) { return sha256Hex(String(salt) + ':' + String(pin)); }

  function nativeLock() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      var platform = '';
      try { platform = (typeof cap.getPlatform === 'function') ? String(cap.getPlatform()) : String(cap.platform || ''); } catch (e) {}
      var isNative = false;
      try { isNative = (typeof cap.isNativePlatform === 'function') ? !!cap.isNativePlatform() : (!!platform && platform !== 'web'); } catch (e) {}
      if (!isNative || platform !== 'android') return null;
      var plug = (cap.Plugins && cap.Plugins.PocketAppLock) ? cap.Plugins.PocketAppLock : null;
      if (!plug && typeof cap.registerPlugin === 'function') { try { plug = cap.registerPlugin('PocketAppLock'); } catch (e) { plug = null; } }
      if (plug && typeof plug.authenticate === 'function') return plug;
    } catch (e) {}
    return null;
  }

  function biometricAvailable() {
    var n = nativeLock();
    if (!n) return Promise.resolve(false);
    try {
      if (typeof n.isAvailable === 'function') return Promise.resolve(n.isAvailable()).then(function (r) { return !!(r && (r.available === true || r.available === 'true' || r === true)); }).catch(function () { return false; });
      return Promise.resolve(true);
    } catch (e) { return Promise.resolve(false); }
  }

  function biometricPrompt() {
    var n = nativeLock();
    if (!n) return Promise.resolve(false);
    return Promise.resolve(n.authenticate({ title: '포켓집사 잠금', subtitle: '지문으로 잠금을 풀어 주세요' }))
      .then(function (r) { return !!(r && (r.success === true || r.success === 'true')); })
      .catch(function () { return false; });
  }

  /* ---------------- 잠금 화면 ---------------- */
  function injectStyle() {
    if ($(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#appLockScreen{position:fixed;inset:0;z-index:25000;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px 20px calc(24px + env(safe-area-inset-bottom));background:linear-gradient(180deg,#F3F7F5,#E7F0EB);font-family:inherit;color:#14211B;box-sizing:border-box;overflow-y:auto;}',
      '#appLockScreen.open{display:flex;}',
      '#appLockScreen .al-emoji{font-size:40px;line-height:1;}',
      '#appLockScreen .al-title{font-size:19px;font-weight:900;letter-spacing:-.01em;}',
      '#appLockScreen .al-sub{font-size:12.5px;color:#5A6E66;font-weight:700;text-align:center;line-height:1.45;min-height:18px;}',
      '#appLockScreen .al-dots{display:flex;gap:14px;margin:6px 0 2px;}',
      '#appLockScreen .al-dot{width:15px;height:15px;border-radius:999px;border:2px solid #1C6B49;background:transparent;transition:transform .12s ease,background .12s ease;}',
      '#appLockScreen .al-dot.on{background:#1C6B49;transform:scale(1.08);}',
      '#appLockScreen .al-pad{display:grid;grid-template-columns:repeat(3,76px);gap:12px;margin-top:4px;}',
      '#appLockScreen .al-key{appearance:none;border:0;width:76px;height:60px;border-radius:18px;background:#fff;box-shadow:0 1px 0 rgb(15 23 42 / .08),inset 0 0 0 1px #DCE8E2;font-family:inherit;font-size:24px;font-weight:800;color:#14211B;cursor:pointer;-webkit-tap-highlight-color:transparent;}',
      '#appLockScreen .al-key:active{transform:scale(.96);background:#EAF3EF;}',
      '#appLockScreen .al-key.al-fn{font-size:13.5px;font-weight:800;color:#1C6B49;background:#EAF3EF;}',
      '#appLockScreen .al-key.al-bio{font-size:21px;}',
      '#appLockScreen .al-key.al-empty{visibility:hidden;pointer-events:none;}',
      '#appLockScreen.shake .al-dots{animation:alShake .32s ease;}',
      '@keyframes alShake{0%,100%{transform:translateX(0);}25%{transform:translateX(-8px);}75%{transform:translateX(8px);}}',
      '#appLockScreen .al-forgot{appearance:none;border:0;background:transparent;color:#5A6E66;font-family:inherit;font-size:11.5px;font-weight:700;text-decoration:underline;cursor:pointer;padding:8px 6px;min-height:36px;}',
      '#appLockScreen .al-panel{display:none;width:min(340px,100%);box-sizing:border-box;background:#fff;border-radius:18px;padding:16px;box-shadow:0 2px 0 rgb(15 23 42 / .06),inset 0 0 0 1px #DCE8E2;flex-direction:column;gap:8px;}',
      '#appLockScreen .al-panel.open{display:flex;}',
      '#appLockScreen .al-panel h4{margin:0;font-size:15px;font-weight:900;line-height:1.4;color:#14211B;}',
      '#appLockScreen .al-panel p{margin:0;font-size:12px;color:#5A6E66;font-weight:700;line-height:1.5;}',
      '#appLockScreen .al-input{height:46px;border-radius:12px;border:1px solid #DCE8E2;background:#F7FAF9;padding:0 12px;font-family:inherit;font-size:15px;font-weight:800;color:#14211B;box-sizing:border-box;letter-spacing:.2em;}',
      '#appLockScreen .al-input.al-text{letter-spacing:0;font-size:14px;}',
      '#appLockScreen .al-row{display:flex;gap:8px;}',
      '#appLockScreen .al-btn{appearance:none;border:0;height:46px;border-radius:12px;font-family:inherit;font-size:13.5px;font-weight:800;cursor:pointer;flex:1;}',
      '#appLockScreen .al-btn.al-primary{background:#1C6B49;color:#fff;}',
      '#appLockScreen .al-btn.al-soft{background:#EAF3EF;color:#1C5B45;}',
      '#appLockScreen .al-err{font-size:11.5px;font-weight:800;color:#B91C1C;min-height:15px;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureScreen() {
    injectStyle();
    var el = $(SCREEN_ID);
    if (el) return el;
    el = document.createElement('div');
    el.id = SCREEN_ID;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '포켓집사 잠금');
    el.innerHTML =
      '<div class="al-emoji" aria-hidden="true" id="alEmoji"></div>' +
      '<div class="al-title">포켓집사 잠금</div>' +
      '<div class="al-sub" id="alSub">지문으로 풀거나 PIN 4자리를 입력해 주세요</div>' +
      '<div class="al-dots" id="alDots" aria-hidden="true"><span class="al-dot"></span><span class="al-dot"></span><span class="al-dot"></span><span class="al-dot"></span></div>' +
      '<div class="al-pad" id="alPad">' +
        '<button type="button" class="al-key" data-al-key="1">1</button>' +
        '<button type="button" class="al-key" data-al-key="2">2</button>' +
        '<button type="button" class="al-key" data-al-key="3">3</button>' +
        '<button type="button" class="al-key" data-al-key="4">4</button>' +
        '<button type="button" class="al-key" data-al-key="5">5</button>' +
        '<button type="button" class="al-key" data-al-key="6">6</button>' +
        '<button type="button" class="al-key" data-al-key="7">7</button>' +
        '<button type="button" class="al-key" data-al-key="8">8</button>' +
        '<button type="button" class="al-key" data-al-key="9">9</button>' +
        '<button type="button" class="al-key al-fn al-bio" id="alBioBtn" aria-label="지문으로 풀기" title="지문으로 풀기"></button>' +
        '<button type="button" class="al-key" data-al-key="0">0</button>' +
        '<button type="button" class="al-key al-fn" id="alDelBtn" aria-label="한 글자 지우기">⌫</button>' +
      '</div>' +
      '<div class="al-panel" id="alRecoveryPanel">' +
        '<h4>비상 복구 질문</h4>' +
        '<p id="alRecoveryQ"></p>' +
        '<input class="al-input al-text" id="alRecoveryA" type="text" autocomplete="off" placeholder="복구 답변을 입력해 주세요">' +
        '<div class="al-err" id="alRecoveryErr"></div>' +
        '<div class="al-row"><button type="button" class="al-btn al-soft" id="alRecoveryCancel">취소</button><button type="button" class="al-btn al-primary" id="alRecoveryOk">확인</button></div>' +
      '</div>' +
      '<div class="al-panel" id="alResetPanel">' +
        '<h4>새 4자리 PIN 설정</h4>' +
        '<p>답변이 맞았어요! 새 PIN을 두 번 입력해 주세요.</p>' +
        '<input class="al-input" id="alResetPin1" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="새 PIN 4자리">' +
        '<input class="al-input" id="alResetPin2" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="새 PIN 한 번 더">' +
        '<div class="al-err" id="alResetErr"></div>' +
        '<button type="button" class="al-btn al-primary" id="alResetSave">이 PIN으로 다시 설정</button>' +
      '</div>' +
      '<button type="button" class="al-forgot" id="alForgotBtn">비밀번호를 잊으셨나요?</button>';
    document.body.appendChild(el);
    // 🎨 구식 이모지(🐱🔒 · ☝️) 대신 ui-chips 파스텔 벡터 아이콘 (2026-12-27)
    try {
      var UC = window.WooriUiChips;
      var emo = $('alEmoji'), bioB = $('alBioBtn');
      if (emo && UC && typeof UC.icon === 'function') emo.innerHTML = UC.icon('tool_lock', { size: 44 });
      if (bioB && UC && typeof UC.icon === 'function') bioB.innerHTML = UC.icon('tool_fingerprint', { size: 24 });
      if (bioB && !bioB.textContent.trim() && !(UC && typeof UC.icon === 'function')) bioB.textContent = '지문';
    } catch (eIco) {}
    el.addEventListener('click', function (ev) {
      var kb = ev.target.closest ? ev.target.closest('[data-al-key]') : null;
      if (kb) { pressKey(kb.dataset.alKey); return; }
      if (ev.target.closest && ev.target.closest('#alDelBtn')) { pressKey('del'); return; }
      if (ev.target.closest && ev.target.closest('#alBioBtn')) { tryBiometric(false); return; }
      if (ev.target.closest && ev.target.closest('#alForgotBtn')) { openRecoveryPanel(); return; }
      if (ev.target.closest && ev.target.closest('#alRecoveryCancel')) { closePanels(); return; }
      if (ev.target.closest && ev.target.closest('#alRecoveryOk')) { submitRecovery(); return; }
      if (ev.target.closest && ev.target.closest('#alResetSave')) { submitResetPin(); return; }
    });
    return el;
  }

  function closePanels() {
    var rp = $('alRecoveryPanel'), sp = $('alResetPanel');
    if (rp) rp.classList.remove('open');
    if (sp) sp.classList.remove('open');
  }

  function openRecoveryPanel() {
    closePanels();
    var rp = $('alRecoveryPanel');
    if (!rp) return;
    var q = ls(K_RQ) || '';
    var qEl = $('alRecoveryQ'), aEl = $('alRecoveryA'), err = $('alRecoveryErr');
    if (err) err.textContent = '';
    if (!q || !ls(K_RA_HASH)) {
      if (qEl) qEl.textContent = '복구 질문이 등록되어 있지 않아요. ⚙️ 설정에서 PIN을 정할 때 비상 복구 질문·답을 함께 등록해 두면 여기서 재설정할 수 있어요.';
      if (aEl) aEl.style.display = 'none';
      var okB = $('alRecoveryOk'); if (okB) okB.style.display = 'none';
    } else {
      if (qEl) qEl.textContent = 'Q. ' + q;
      if (aEl) { aEl.style.display = ''; aEl.value = ''; }
      var okB2 = $('alRecoveryOk'); if (okB2) okB2.style.display = '';
    }
    rp.classList.add('open');
    if (q && aEl) setTimeout(function () { try { aEl.focus(); } catch (e) {} }, 60);
  }

  function submitRecovery() {
    var aEl = $('alRecoveryA'), err = $('alRecoveryErr');
    var answer = aEl ? aEl.value : '';
    verifyRecovery(answer).then(function (ok) {
      if (!ok) { if (err) err.textContent = '답변이 일치하지 않아요. 다시 확인해 주세요.'; return; }
      var rp = $('alRecoveryPanel'), sp = $('alResetPanel');
      if (rp) rp.classList.remove('open');
      if (sp) sp.classList.add('open');
      var e2 = $('alResetErr'); if (e2) e2.textContent = '';
      var p1 = $('alResetPin1'), p2 = $('alResetPin2');
      if (p1) p1.value = ''; if (p2) p2.value = '';
      if (p1) setTimeout(function () { try { p1.focus(); } catch (e) {} }, 60);
    });
  }

  function submitResetPin() {
    var p1 = ($('alResetPin1') || {}).value || '';
    var p2 = ($('alResetPin2') || {}).value || '';
    var err = $('alResetErr');
    if (!/^\d{4}$/.test(p1)) { if (err) err.textContent = '숫자 4자리 PIN을 입력해 주세요.'; return; }
    if (p1 !== p2) { if (err) err.textContent = '두 번 입력한 PIN이 서로 달라요.'; return; }
    setPin(p1, undefined).then(function (ok) {
      if (!ok) { if (err) err.textContent = 'PIN을 바꾸지 못했어요.'; return; }
      closePanels();
      unlock();
      try { document.dispatchEvent(new CustomEvent('woori:pin-reset')); } catch (e) {}
      try { if (window.WooriAppHooks && window.WooriAppHooks.toast) window.WooriAppHooks.toast('🔑 새 4자리 PIN으로 다시 설정했어요'); } catch (e2) {}
    });
  }

  function refreshDots() {
    var dots = document.querySelectorAll('#alDots .al-dot');
    for (var i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i < pinBuffer.length);
  }

  function setSub(text) { var s = $('alSub'); if (s) s.textContent = text; }

  function pressKey(k) {
    if (!isEnabled()) { hideScreen(); return; }
    if (k === 'del') { pinBuffer = pinBuffer.slice(0, -1); refreshDots(); return; }
    if (!/^[0-9]$/.test(k)) return;
    if (pinBuffer.length >= 4) return;
    pinBuffer += k;
    refreshDots();
    if (pinBuffer.length === 4) {
      var tryPin = pinBuffer;
      pinBuffer = '';
      verifyPin(tryPin).then(function (ok) {
        if (ok) { wrongCount = 0; unlock(); }
        else {
          wrongCount++;
          refreshDots();
          setSub('PIN이 달라요. 다시 입력해 주세요' + (wrongCount >= 3 ? ' (또는 지문으로 풀기)' : ''));
          var el = $(SCREEN_ID);
          if (el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
          try { if (navigator.vibrate) navigator.vibrate(80); } catch (e) {}
        }
      });
    }
  }

  function showScreen() {
    var el = ensureScreen();
    pinBuffer = '';
    refreshDots();
    closePanels();
    setSub('지문으로 풀거나 PIN 4자리를 입력해 주세요');
    el.classList.add('open');
    try { if (window.WooriGamjaFab && WooriGamjaFab.syncVisibility) WooriGamjaFab.syncVisibility(); } catch (eVs) {}
    var bioBtn = $('alBioBtn');
    var bioOn = isBioEnabled();
    if (bioBtn) {
      bioBtn.style.display = bioOn ? '' : 'none';
      bioBtn.classList.toggle('al-empty', !bioOn);
    }
    try { document.body.style.overflow = 'hidden'; } catch (e) {}
    if (bioOn) setTimeout(function () { tryBiometric(true); }, 350);
  }

  function hideScreen() {
    var el = $(SCREEN_ID);
    if (el) el.classList.remove('open');
    try { document.body.style.overflow = ''; } catch (e) {}
    pinBuffer = '';
    try { if (window.WooriGamjaFab && WooriGamjaFab.syncVisibility) WooriGamjaFab.syncVisibility(); } catch (eVs2) {}
  }

  function tryBiometric(auto) {
    if (!isBioEnabled() || bioBusy) return Promise.resolve(false);
    bioBusy = true;
    return biometricPrompt().then(function (ok) {
      bioBusy = false;
      if (ok) { unlock(); return true; }
      if (!auto) setSub('생체인증을 하지 못했어요. PIN을 입력해 주세요');
      return false;
    }).catch(function () { bioBusy = false; return false; });
  }

  function lockNow() { if (isEnabled()) showScreen(); }

  function unlock() {
    hideScreen();
    wrongCount = 0;
    try { document.dispatchEvent(new CustomEvent('woori:unlocked')); } catch (e) {}
  }

  function isLocked() { var el = $(SCREEN_ID); return !!(el && el.classList.contains('open')); }

  /* ---------------- PIN 설정 · 확인 ---------------- */
  function verifyPin(pin) {
    var hash = ls(K_HASH), salt = ls(K_SALT) || '';
    if (!hash) return Promise.resolve(false);
    return hashPin(pin, salt).then(function (h) { return h === hash; });
  }

  function setPin(pin, bio) {
    var p = String(pin || '');
    if (!/^\d{4}$/.test(p)) return Promise.resolve(false);
    var salt = randomSalt();
    return hashPin(p, salt).then(function (h) {
      setLs(K_SALT, salt);
      setLs(K_HASH, h);
      setLs(K_ENABLED, '1');
      setLs(K_BIO, bio === true ? '1' : (bio === false ? '0' : (ls(K_BIO) || '0')));
      return true;
    });
  }

  function disable(pin) {
    return verifyPin(pin).then(function (ok) {
      if (!ok) return false;
      try {
        localStorage.removeItem(K_HASH); localStorage.removeItem(K_SALT); localStorage.removeItem(K_BIO);
        localStorage.removeItem(K_RQ); localStorage.removeItem(K_RA_HASH); localStorage.removeItem(K_RA_SALT);
      } catch (e) {}
      setLs(K_ENABLED, '0');
      hideScreen();
      return true;
    });
  }

  /* ---------------- 🔑 비상 복구 질문·답 ---------------- */
  function normAnswer(a) { return String(a == null ? '' : a).replace(/\s+/g, '').toLowerCase(); }
  function setRecovery(question, answer) {
    var q = String(question == null ? '' : question).trim().slice(0, 80);
    var a = normAnswer(answer);
    if (!q || !a) {
      try { localStorage.removeItem(K_RQ); localStorage.removeItem(K_RA_HASH); localStorage.removeItem(K_RA_SALT); } catch (e) {}
      return Promise.resolve(false);
    }
    var salt = randomSalt();
    return sha256Hex(salt + ':' + a).then(function (h) {
      setLs(K_RQ, q); setLs(K_RA_SALT, salt); setLs(K_RA_HASH, h);
      return true;
    });
  }
  function hasRecovery() { return !!(ls(K_RQ) && ls(K_RA_HASH)); }
  function verifyRecovery(answer) {
    var hash = ls(K_RA_HASH), salt = ls(K_RA_SALT) || '';
    if (!hash) return Promise.resolve(false);
    var a = normAnswer(answer);
    if (!a) return Promise.resolve(false);
    return sha256Hex(salt + ':' + a).then(function (h) { return h === hash; });
  }

  function setBio(on) {
    if (!isEnabled()) return Promise.resolve(false);
    setLs(K_BIO, on ? '1' : '0');
    return Promise.resolve(true);
  }

  /* ---------------- 앱이 백그라운드에 있던 사이 다시 잠금 ---------------- */
  try {
    document.addEventListener('visibilitychange', function () {
      if (!isEnabled()) return;
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (document.visibilityState === 'visible' && hiddenAt && (Date.now() - hiddenAt) >= AUTO_LOCK_MS && !isLocked()) {
        hiddenAt = 0;
        showScreen();
      }
    });
  } catch (e) {}

  function init() {
    if (isEnabled()) showScreen();
  }

  window.WooriAppLock = {
    version: '1.2.0',
    isEnabled: isEnabled,
    isBioEnabled: isBioEnabled,
    hasPin: hasPin,
    verify: verifyPin,
    setPin: setPin,
    disable: disable,
    setBio: setBio,
    setRecovery: setRecovery,
    hasRecovery: hasRecovery,
    verifyRecovery: verifyRecovery,
    biometricAvailable: biometricAvailable,
    /** ☝️ Android OS BiometricPrompt(지문·얼굴·홍채) 호출 — 성공 시 true. 자산·주식 탭 잠금 화면에서도 쓴다. */
    authenticateBiometric: biometricPrompt,
    lockNow: lockNow,
    unlock: unlock,
    isLocked: isLocked,
    showScreen: showScreen,
    hideScreen: hideScreen,
    _hashPin: hashPin
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
