/* ============================================================
 * 포켓집사 — 📹 실시간 스캔 / 짧은 영상 (0원 로컬 OCR) 2026-12-30
 * ------------------------------------------------------------
 * · AI 사진·캡처 모달에 [📹 실시간 스캔 / 영상] 버튼을 붙인다.
 * · getUserMedia 실시간 연속 프레임(≈1.2초 간격) 또는 .mp4 등 영상 파일(0.5초 간격 프레임 추출)을
 *   0원 로컬 OCR(WooriFreeOCR: 안드로이드 ML Kit / 웹 Tesseract)로 계속 읽는다.
 * · 자동 분기
 *     - 영수증 구조(합계·가맹점·승인·금액) → 가장 선명한 프레임을 자동 포착해 일반 영수증 흐름(단일 거래)으로 전달
 *     - 제품 앞/뒤/바닥(제품명 + EXP/유통기한/12M) → 상단에 ✅ 제품명 · ✅ 유통기한 체크 표시 후 한 장으로 합쳐 전달
 *       → 냉장고/팬트리/화장품 항목으로 저장 카드
 * · 서버·과금 없음. 이미지도 영상도 기기 밖으로 나가지 않는다.
 * ============================================================ */
(function () {
  'use strict';
  var COSMETIC_RE = /(선크림|썬크림|선스틱|자외선\s*차단|수분\s*크림|크림|로션|세럼|토너|에센스|앰플|립밤|립스틱|마스크팩|샴푸|컨디셔너|바디로션|핸드크림|쿠션|파운데이션|향수|미스트|클렌저|폼클렌징|로지|파우더|헤어\s*세럼|PDRN|REEDLE|VT)/i;
  var DATE_RE = /(?:EXP|MFG|제조|사용\s*기한|유통\s*기한|소비\s*기한)?\s*(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/;
  var PAO_RE = /\b(6|12|24)\s*M\b|개봉\s*후\s*(6|12|24)\s*개월/i;

  function detectText(text) {
    var t = String(text || '');
    var lines = t.split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var hasReceipt = /(합계|총액|결제\s*금액|승인|가맹점|영수증|매출\s*전표|받을\s*금액|실결제)/.test(t) && /([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{4,})\s*원?/.test(t);
    var dm = DATE_RE.exec(t.replace(/\s+/g, ' '));
    var date = dm ? (dm[1] + '-' + String(dm[2]).padStart(2, '0') + '-' + String(dm[3]).padStart(2, '0')) : '';
    var pm = PAO_RE.exec(t); var pao = pm ? Number(pm[1] || pm[2]) : 0;
    var name = '';
    var cm = COSMETIC_RE.exec(t); if (cm) name = cm[0];
    if (!name) { for (var i = 0; i < lines.length; i++) { var ln = lines[i].replace(/^[^가-힣A-Za-z0-9]+/, '').trim(); if (ln.length >= 2 && ln.length <= 28 && /[가-힣A-Za-z]/.test(ln) && !/^(합계|총액|영수증|사용기한|유통기한|EXP|MFG)/i.test(ln) && !/[0-9]{3,}/.test(ln)) { name = ln; break; } } }
    var isProduct = !!(name && (date || pao || /(EXP|MFG|유통기한|사용기한|화장품|크림|로션|세럼|샴푸|선크림|립|토너|에센스|앰플|쿠션|파운데이션|향수|미스트|PDRN)/i.test(t)));
    var score = t.replace(/\s+/g, '').length + (date ? 40 : 0) + (pao ? 15 : 0) + (hasReceipt ? 60 : 0) + (isProduct ? 20 : 0);
    return { receipt: hasReceipt, product: isProduct, name: name, date: date, pao: pao, score: score, text: t };
  }

  function ensureOverlay() {
    var ov = document.getElementById('liveScanOverlay');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'liveScanOverlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#0b1220;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding:max(calc(14px + env(safe-area-inset-top, 0px)), 44px) 14px calc(14px + env(safe-area-inset-bottom, 0px));gap:10px;overflow:auto;';
    ov.innerHTML = ''
      + '<div style="width:100%;max-width:460px;display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:env(safe-area-inset-top, 0px);">'
      + '  <div style="font-size:15px;font-weight:800;line-height:1.3;">📹 실시간 스캔 <span style="font-weight:600;font-size:11px;opacity:.75;">0원 로컬 OCR</span></div>'
      + '  <button type="button" id="liveScanClose" style="border:0;background:#243044;color:#fff;border-radius:10px;padding:8px 12px;font-size:13px;font-weight:700;flex:0 0 auto;">✕ 닫기</button>'
      + '</div>'
      + '<div style="width:100%;max-width:460px;border-radius:16px;overflow:hidden;background:#0f172a;position:relative;aspect-ratio:3/4;max-height:52vh;">'
      + '  <video id="liveScanVideo" playsinline muted autoplay style="width:100%;height:100%;object-fit:cover;display:block;opacity:0;background:transparent;"></video>'
      + '  <div id="liveScanPlaceholder" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#cbd5e1;font-size:12.5px;font-weight:700;text-align:center;padding:18px;line-height:1.5;"><span style="font-size:30px;line-height:1;">📷</span><span id="liveScanPlaceholderText">카메라를 준비하고 있어요…</span></div>'
      + '  <canvas id="liveScanCanvas" style="display:none;"></canvas>'
      + '  <div id="liveScanFlash" style="position:absolute;inset:0;border:4px solid transparent;pointer-events:none;border-radius:16px;"></div>'
      + '</div>'
      + '<div id="liveScanBadges" style="width:100%;max-width:460px;display:flex;flex-wrap:wrap;gap:6px;"></div>'
      + '<div id="liveScanHint" style="width:100%;max-width:460px;font-size:12px;line-height:1.5;opacity:.85;background:#172033;border-radius:12px;padding:9px 11px;">영수증은 합계·가맹점이 잡히면 자동으로 찍고, 제품은 앞면 제품명 → 뒷면/바닥 EXP·12M을 합쳐서 한 번에 등록해요.</div>'
      + '<div style="width:100%;max-width:460px;display:flex;gap:8px;flex-wrap:wrap;">'
      + '  <button type="button" id="liveScanShot" style="flex:1 1 45%;height:46px;border:0;border-radius:12px;background:#2E9E7E;color:#fff;font-size:14px;font-weight:800;cursor:pointer;">📸 지금 프레임으로 분석</button>'
      + '  <button type="button" id="liveScanFileBtn" style="flex:1 1 45%;height:46px;border:0;border-radius:12px;background:#3E86CC;color:#fff;font-size:14px;font-weight:800;cursor:pointer;">🎞️ 영상 파일 선택</button>'
      + '  <input type="file" id="liveScanFileInput" accept="video/*" hidden>'
      + '</div>';
    document.body.appendChild(ov);
    return ov;
  }

  function badgesHtml(st) {
    var parts = [];
    parts.push('<span style="padding:6px 10px;border-radius:999px;font-size:12px;font-weight:800;background:' + (st.product && st.name ? '#1f6f52;color:#d7fbe9' : '#243044;color:#cfd8e6') + ';">' + (st.product && st.name ? '✅ 제품명 ' + esc(st.name) : '⬜ 제품명') + '</span>');
    var expOk = !!(st.product && st.date);
    parts.push('<span style="padding:6px 10px;border-radius:999px;font-size:12px;font-weight:800;background:' + (expOk ? '#1f6f52;color:#d7fbe9' : '#243044;color:#cfd8e6') + ';">' + (expOk ? '✅ 유통기한 ' + st.date + (st.pao ? ' · ' + st.pao + 'M' : '') : '⬜ 유통기한 EXP/12M') + '</span>');
    parts.push('<span style="padding:6px 10px;border-radius:999px;font-size:12px;font-weight:800;background:' + (st.receipt ? '#1f6f52;color:#d7fbe9' : '#243044;color:#cfd8e6') + ';">' + (st.receipt ? '✅ 영수증 구조' : '⬜ 영수증') + '</span>');
    return parts.join('');
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  var state = { stream: null, timer: null, busy: false, best: null, bestSt: { receipt: false, product: false, name: '', date: '', pao: 0, score: -1 }, lastFrame: '', closed: false, autoDone: false, merged: [], mergedSet: {} };

  function feedFrameToAi(dataUrl) {
    var blob = dataUrlToBlob(dataUrl);
    var file = new File([blob], 'live-scan-' + Date.now() + '.jpg', { type: 'image/jpeg' });
    var fi = document.getElementById('aiFileInput');
    if (fi) {
      try {
        var dt = new DataTransfer(); dt.items.add(file); fi.files = dt.files;
        fi.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      } catch (e) {}
    }
    // 폴백 — AI 모달 입력칸이 없으면 WooriAssistant.openWithFile 로 바로 연다
    try { if (window.WooriAssistant && typeof window.WooriAssistant.openWithFile === 'function') { window.WooriAssistant.openWithFile(file); return true; } } catch (e2) {}
    return false;
  }
  function dataUrlToBlob(dataUrl) {
    var parts = String(dataUrl).split(','), bstr = atob(parts[1] || ''), mime = /:(.*?);/.exec(parts[0]) ? /:(.*?);/.exec(parts[0])[1] : 'image/jpeg';
    var ab = new ArrayBuffer(bstr.length), u8 = new Uint8Array(ab);
    for (var i = 0; i < bstr.length; i++) u8[i] = bstr.charCodeAt(i);
    return new Blob([ab], { type: mime });
  }
  function grabFrame(video, maxW) {
    var vw = video.videoWidth || 720, vh = video.videoHeight || 960; if (!vw || !vh) return '';
    var sc = Math.min(1, (maxW || 900) / Math.max(vw, vh)); var cw = Math.max(1, Math.round(vw * sc)), ch = Math.max(1, Math.round(vh * sc));
    var c = document.getElementById('liveScanCanvas'); if (!c) return '';
    c.width = cw; c.height = ch; var ctx = c.getContext('2d'); ctx.drawImage(video, 0, 0, cw, ch);
    return c.toDataURL('image/jpeg', 0.86);
  }
  function ocrFrame(dataUrl) {
    if (!window.WooriFreeOCR) return Promise.resolve('');
    var call = (typeof WooriFreeOCR.recognize === 'function') ? WooriFreeOCR.recognize(dataUrl, null, 'gray') : Promise.resolve(null);
    return Promise.resolve(call).then(function (o) { return String((o && o.text) || ''); }).catch(function () { return ''; });
  }
  function mergeText(t) {
    var lines = String(t || '').split(/\n+/).map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(function (x) { return x.length >= 2; });
    lines.forEach(function (ln) { var k = ln.replace(/[^가-힣A-Za-z0-9]/g, ''); if (k.length >= 2 && !state.mergedSet[k]) { state.mergedSet[k] = 1; state.merged.push(ln); } });
  }
  function applyStatus(st, frame, promptHint) {
    var b = document.getElementById('liveScanBadges'); if (b) b.innerHTML = badgesHtml(st);
    var h = document.getElementById('liveScanHint'); if (h && promptHint) h.textContent = promptHint;
    if (st && st.score >= state.bestSt.score) { state.bestSt = st; state.bestFrame = frame; }
    if (st) state.lastSt = st;
  }
  function tick() {
    if (state.closed || state.busy) return;
    var v = document.getElementById('liveScanVideo'); if (!v || !v.videoWidth) return;
    var frame = grabFrame(v); if (!frame) return;
    state.lastFrame = frame; state.busy = true;
    ocrFrame(frame).then(function (text) {
      state.busy = false; if (state.closed) return;
      mergeText(text);
      var st = detectText(state.merged.join('\n'));
      if (st.score > state.bestSt.score) { state.bestSt = st; state.bestFrame = frame; }
      state.lastSt = st;
      var hint = '';
      if (st.receipt) hint = '🧾 영수증 구조를 잡았어요 — 가장 선명한 프레임을 자동으로 분석할게요!';
      else if (st.product && st.name && !st.date) hint = '✅ 제품명 확인! 이제 바닥이나 튜브 끝단의 EXP / 12M을 비춰 주세요.';
      else if (st.product && st.name && st.date) hint = '✅ 제품명 + 유통기한 모두 확인! [📸 지금 프레임으로 분석]을 누르거나 잠시만 기다려 주세요.';
      else if (st.product && st.date && !st.name) hint = '✅ 유통기한 확인! 제품 앞면(이름)을 보여 주세요.';
      var b = document.getElementById('liveScanBadges'); if (b) b.innerHTML = badgesHtml(st);
      var h = document.getElementById('liveScanHint'); if (h && hint) h.textContent = hint;
      // 자동 포착: 영수증 구조 또는 제품명+유통기한이 함께 잡히면 가장 선명한 프레임으로 분석
      if (!state.autoDone && (st.receipt || (st.product && st.name && st.date))) {
        state.autoDone = true;
        var flash = document.getElementById('liveScanFlash'); if (flash) flash.style.borderColor = '#4ade80';
        setTimeout(function () { if (!state.closed) finishWithFrame(state.bestFrame || frame); }, 350);
      }
    });
  }
  function finishWithFrame(frame) {
    if (!frame || state.closed) return;
    stopCamera(); state.closed = true;
    try { window.__pjsLiveScanMergedText = state.merged.join('\n'); } catch (eMg) {}
    var ov = document.getElementById('liveScanOverlay'); if (ov) ov.remove();
    // 제품 다중 프레임(앞면 이름 + 뒷면 EXP) 텍스트를 노트로 합쳐 전달 — AI 사진 모달이 같은 이미지로 이어서 분석
    try { if (state.bestSt && state.bestSt.product && !state.bestSt.receipt) window.__pjsLiveScanHint = { name: state.bestSt.name, date: state.bestSt.date, pao: state.bestSt.pao }; } catch (e0) {}
    feedFrameToAi(frame);
    try { if (window.pocketBackShowToast) pocketBackShowToast('📹 실시간 스캔 프레임을 분석 중이에요'); } catch (e1) {}
  }
  function stopCamera() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    try { if (state.stream) state.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    state.stream = null; state.busy = false;
  }
  /** 전체 화면 닫기 — 안드로이드 뒤로가기(pocket-back)에서도 호출 */
  function close() {
    stopCamera();
    state.closed = true;
    try { var ov = document.getElementById('liveScanOverlay'); if (ov) ov.remove(); } catch (e) {}
  }
  function setPlaceholder(text, show) {
    var ph = document.getElementById('liveScanPlaceholder');
    var tx = document.getElementById('liveScanPlaceholderText');
    if (tx && text) tx.textContent = text;
    if (ph) ph.style.display = show ? 'flex' : 'none';
    var v = document.getElementById('liveScanVideo');
    if (v) v.style.opacity = show ? '0' : '1';
  }
  function open() {
    var ov = ensureOverlay();
    state.closed = false; state.autoDone = false; state.bestSt = { receipt: false, product: false, name: '', date: '', pao: 0, score: -1 }; state.bestFrame = ''; state.lastSt = null; state.merged = []; state.mergedSet = {};
    var b = document.getElementById('liveScanBadges'); if (b) b.innerHTML = badgesHtml(state.bestSt);
    var h = document.getElementById('liveScanHint'); if (h) h.textContent = '카메라를 영수증·제품에 비춰 주세요. 0원 로컬 OCR로 계속 읽어요.';
    try { var vv = document.getElementById('liveScanVideo'); if (vv) { try { vv.pause(); } catch (eP0) {} vv.srcObject = null; } } catch (eP1) {}
    setPlaceholder('카메라를 준비하고 있어요…', true);
    document.getElementById('liveScanClose').onclick = function () { close(); };
    document.getElementById('liveScanShot').onclick = function () {
      var v = document.getElementById('liveScanVideo'); var frame = state.bestFrame || (v && v.videoWidth ? grabFrame(v) : state.lastFrame);
      if (frame) finishWithFrame(frame);
    };
    document.getElementById('liveScanFileBtn').onclick = function () { document.getElementById('liveScanFileInput').click(); };
    document.getElementById('liveScanFileInput').onchange = function (ev) {
      var f = ev.target.files && ev.target.files[0]; ev.target.value = ''; if (!f) return;
      analyzeVideoFile(f);
    };
    // 카메라 시작(실패하면 영상 파일 안내)
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(function (stream) {
        if (state.closed) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
        state.stream = stream;
        var v = document.getElementById('liveScanVideo');
        v.srcObject = stream;
        var show = function () { try { setPlaceholder('', false); } catch (eS) {} };
        v.onloadedmetadata = show;
        var pr = null; try { pr = v.play(); } catch (e) {}
        if (pr && pr.then) pr.then(show).catch(function () { show(); }); else show();
        state.timer = setInterval(tick, 1250);
      }).catch(function (err) {
        var nm = (err && err.name) || '';
        var denied = nm === 'NotAllowedError' || nm === 'SecurityError' || nm === 'PermissionDeniedError';
        setPlaceholder(denied ? '카메라 권한이 필요해요\n앱 설정에서 카메라를 허용해 주세요' : '카메라를 열 수 없어요', true);
        var hh = document.getElementById('liveScanHint'); if (hh) hh.textContent = denied ? '📷 카메라 권한이 꺼져 있어요. [⚠️ 권한 허용] 후 다시 시도하거나 [🎞️ 영상 파일 선택]으로 짧은 영상을 골라 주세요.' : '📷 카메라를 열 수 없어요. [🎞️ 영상 파일 선택]으로 짧은 영상을 골라 주세요 (0.5초 간격 프레임 추출).';
      });
    } else {
      setPlaceholder('이 환경에서는 카메라를 열 수 없어요', true);
      var hh2 = document.getElementById('liveScanHint'); if (hh2) hh2.textContent = '이 환경에서는 카메라를 열 수 없어요. [🎞️ 영상 파일 선택]을 눌러 주세요.';
    }
  }
  /** 짧은 영상(.mp4 등) → 0.5초 간격 프레임 추출 → 0원 OCR → 가장 좋은 프레임 하나를 AI 사진 분석으로 전달 */
  function analyzeVideoFile(file) {
    var url = URL.createObjectURL(file);
    var v = document.createElement('video'); v.src = url; v.muted = true; v.playsInline = true; v.preload = 'auto';
    var c = document.getElementById('liveScanCanvas');
    var h = document.getElementById('liveScanHint'); if (h) h.textContent = '🎞️ 영상에서 0.5초 간격으로 프레임을 뽑아 읽는 중이에요…';
    var best = { score: -1, frame: '', st: null }, t = 0, dur = 0;
    function seek(tt) { return new Promise(function (res) { var done = false; function on() { if (done) return; done = true; v.removeEventListener('seeked', on); res(); } v.addEventListener('seeked', on); v.currentTime = tt; setTimeout(function () { if (!done) { done = true; v.removeEventListener('seeked', on); res(); } }, 1500); }); }
    v.onloadedmetadata = function () {
      dur = Math.min(Number(v.duration) || 0, 15) || 3;
      (function step() {
        if (t > dur || state.closed) return doneVideo();
        seek(Math.min(t, Math.max(0, (Number(v.duration) || 3) - 0.05))).then(function () {
          if (!v.videoWidth) { t += 0.5; return step(); }
          var sc = Math.min(1, 900 / Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * sc); c.height = Math.round(v.videoHeight * sc);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          var frame = c.toDataURL('image/jpeg', 0.86);
          ocrFrame(frame).then(function (text) {
            mergeText(text);
            var st = detectText(state.merged.join('\n'));
            if (st.score > best.score) { best = { score: st.score, frame: frame, st: st }; applyStatus(st, frame, ''); }
            t += 0.5; step();
          });
        });
      })();
    };
    v.onerror = function () { if (h) h.textContent = '⚠️ 이 영상 파일을 읽을 수 없어요. mp4(H.264) 짧은 영상으로 다시 시도해 주세요.'; try { URL.revokeObjectURL(url); } catch (e) {} };
    function doneVideo() {
      try { URL.revokeObjectURL(url); } catch (e) {}
      if (state.closed) return;
      if (best.frame) { state.bestSt = best.st; state.bestFrame = best.frame; finishWithFrame(best.frame); }
      else if (h) h.textContent = '영상에서 글자를 못 찾았어요. 더 밝고 가깝게 찍은 영상으로 다시 시도해 주세요.';
    }
  }

  function injectButton() {
    if (document.getElementById('aiLiveScanBtn')) return;
    var fi = document.getElementById('aiFileInput'); if (!fi) return;
    var wrap = fi.closest('label') || fi.parentNode; if (!wrap || !wrap.parentNode) return;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'aiLiveScanBtn'; btn.className = 'btn-soft';
    btn.textContent = '📹 실시간 스캔 / 영상';
    btn.style.cssText = 'height:36px;padding:0 12px;font-size:12.5px;font-weight:800;border-radius:10px;margin:4px 0 0 6px;';
    btn.onclick = function (e) { e.preventDefault(); open(); };
    wrap.parentNode.insertBefore(btn, wrap.nextSibling);
  }
  function boot() {
    try { new MutationObserver(function () { injectButton(); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] }); } catch (e) {}
    setInterval(injectButton, 900);
    injectButton();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('#aiErrVideoBtn,#aiLowVideoBtn,#aiVideoScanBtn') : null;
    if (t) { e.preventDefault(); open(); }
  });
  window.WooriLiveScan = { open: open, close: close, detectText: detectText, analyzeVideoFile: analyzeVideoFile, _inject: injectButton };
})();
