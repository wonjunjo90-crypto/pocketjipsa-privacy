/* ============================================================
 * 포켓집사 — ✨ 0원 고화질 한글 OCR 팩 + 🧬 앞면 벡터 지문 (pp-ocr-pack.js) · v1.0.218
 * ------------------------------------------------------------
 * ① 고화질 한글 OCR 팩 (모두 Apache 2.0 · 상업적 이용 가능 · 기기 안 0원)
 *    · 기본 추천 v6tiny  : PP-OCRv5 det (4.82MB) + korean-ppocrv6-tiny-rec (6.09MB) + cls (1.02MB) = 11,929,587 bytes (~11.4MiB)
 *    · 최고정확 v6small  : PP-OCRv5 det + korean-ppocrv6-small-rec (17.87MB) + cls = 23,710,809 bytes (~22.6MiB)
 *    · 표준 v5korean    : PP-OCRv5 det + korean_PP-OCRv5_rec_mobile (13.49MB) + cls = 19,326,832 bytes (~18.5MiB)
 *    · Hugging Face 고정 리비전 URL · 크기 · SHA-256 을 앱(PaddleOcrPlugin.java)과 똑같이 적어 두고,
 *      내려받은 뒤 SHA-256 이 다르면 즉시 지운다.
 *    · 안드로이드 앱에서만 동작(네이티브 ONNX Runtime). 웹/PWA 는 기존 Tesseract 로 그대로 동작.
 * ② 하이브리드 OCR — 팩이 설치·켜져 있으면 free-ocr.js 가 PP-OCR 을 먼저 돌리고
 *    ML Kit 줄과 글자/박스 중복을 지워 합친다(mergeOcrLines). 팩이 없으면 기존 ML Kit 로 자동 폴백.
 * ③ 🧬 앞면 벡터 지문 (MediaPipe MobileNet-V3 Small · Apache 2.0 · 4,117,670 bytes ~4.1MiB · 1024차원)
 *    · 온디맨드 1탭 다운로드 + SHA-256 검증 · 미설치/웹에서는 기존 dHash v1 로 자동 폴백.
 *    · 코사인 유사도 ≥ 0.86 → 일치 / 0.78~0.86 → 후보 힌트 (barcode-memory.js · barcode-rules.js)
 * ④ 설정(#ppOcrPackBox · #frontEmbedBox) 다운로드 관리 UI + 실시간 스캔 1탭 카드(#liveScanPpOcrCard).
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.218';
  var PATCH = '1.0.220';
  var K_PACK = 'pjs_ppocr_pack_v1';
  var K_ENABLED = 'pjs_ppocr_enabled_v1';

  var M92_REV = '0983e1d52b02a0cd589857de12ef12062c1de77c';
  var V6TINY_REV = '19cdafad9be3c8882525b715f79f6f486835d10a';
  var V6SMALL_REV = 'd47e7e9279e7e403b66f61106b2b828e17255b43';
  var EMBED_REV = '45a8f4237a3175e9d580be1e267b10681f323813';
  var RECEIPT_REV = '33259d6d3f1891f16b9510d2b0fc5971e29fa34a';

  var DET = { key: 'det', name: 'ch_PP-OCRv5_det_mobile.onnx', url: 'https://huggingface.co/m92/rapidocr-pp-ocrv5-mobile-onnx/resolve/' + M92_REV + '/ch_PP-OCRv5_det_mobile.onnx', size: 4819576, sha256: '4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae' };
  var CLS = { key: 'cls', name: 'ch_PP-LCNet_x0_25_textline_ori_cls_mobile.onnx', url: 'https://huggingface.co/m92/rapidocr-pp-ocrv5-mobile-onnx/resolve/' + M92_REV + '/ch_PP-LCNet_x0_25_textline_ori_cls_mobile.onnx', size: 1018508, sha256: '54379ae5174d026780215fc748a7f31910dee36818e63d49e17dc598ecc82df7' };

  var PACKS = [
    {
      id: 'v6tiny', label: 'PP-OCRv6 Tiny', badge: '추천 · 초고속', recommended: true,
      recName: 'korean-ppocrv6-tiny-rec/model.onnx', recUrl: 'https://huggingface.co/Beeam9/korean-ppocrv6-tiny-rec/resolve/' + V6TINY_REV + '/model.onnx',
      recSize: 6091503, recSha: 'e115eb97bcac4ab832360bfbea0f5e9143d8e9b2a6f010cc0739f4e099b5f9d2',
      note: '한국어 인식 Macro CER 2.56% · 줄 정확도 86.0% · CPU p50 3.91ms'
    },
    {
      id: 'v6small', label: 'PP-OCRv6 Small', badge: '최고정확', recommended: false,
      recName: 'korean-ppocrv6-small-rec/model.onnx', recUrl: 'https://huggingface.co/Beeam9/korean-ppocrv6-small-rec/resolve/' + V6SMALL_REV + '/model.onnx',
      recSize: 17872725, recSha: '22727987388a77f450b1cef20bea435f427d3aca63ed5b52c9fe2687b077e941',
      note: '한국어 인식 Macro CER 1.19% · 줄 정확도 94.2% · CPU p50 11.19ms'
    },
    {
      id: 'v5korean', label: 'PP-OCRv5 Korean', badge: '표준', recommended: false,
      recName: 'korean_PP-OCRv5_rec_mobile.onnx', recUrl: 'https://huggingface.co/m92/rapidocr-pp-ocrv5-mobile-onnx/resolve/' + M92_REV + '/korean_PP-OCRv5_rec_mobile.onnx',
      recSize: 13488748, recSha: 'cd6e2ea50f6943ca7271eb8c56a877a5a90720b7047fe9c41a2e541a25773c9b',
      note: 'PaddleOCR 공식 PP-OCRv5 한국어 모델 (Macro CER 4.66% · 줄 정확도 52.7%)'
    }
  ];
  PACKS.forEach(function (p) {
    p.det = DET; p.cls = CLS;
    p.rec = { key: 'rec', name: p.recName, url: p.recUrl, size: p.recSize, sha256: p.recSha };
    p.files = [DET, p.rec, CLS];
    p.bytes = DET.size + p.recSize + CLS.size;
  });
  var DEFAULT_PACK = 'v6tiny';

  // 🧾 v1.0.220 — 4번째 OCR 팩: 한국어 감열 영수증 전용 (Beeam9/ko-receipt-ppocrv5-rec · Apache 2.0 · 13,422,225 bytes · 실물 CER 3.62%)
  //  · 기존 v218 테스트 호환을 위해 PACKS(3종) 배열은 그대로 두고 RECEIPT_PACK 을 따로 노출한다.
  var RECEIPT_PACK = {
    id: 'receipt', label: '영수증 전용', badge: '감열 영수증', recommended: false,
    recName: 'ko-receipt-ppocrv5-rec/model.onnx',
    recUrl: 'https://huggingface.co/Beeam9/ko-receipt-ppocrv5-rec/resolve/' + RECEIPT_REV + '/model.onnx',
    recSize: 13422225, recSha: '238564bb5d21f54a062760ecbd29635a3db39bc89c858cbe3e389d5f7fb0b76f',
    note: '한국어 감열 영수증 전문 인식 (실물 CER 3.62% · 구겨짐·저대비 특화) · 같은 det/cls 공유'
  };
  RECEIPT_PACK.det = DET; RECEIPT_PACK.cls = CLS;
  RECEIPT_PACK.rec = { key: 'rec', name: RECEIPT_PACK.recName, url: RECEIPT_PACK.recUrl, size: RECEIPT_PACK.recSize, sha256: RECEIPT_PACK.recSha };
  RECEIPT_PACK.files = [DET, RECEIPT_PACK.rec, CLS];
  RECEIPT_PACK.bytes = DET.size + RECEIPT_PACK.recSize + CLS.size;   // 19,260,309 bytes (~18.4MiB)
  var ALL_PACKS = PACKS.concat([RECEIPT_PACK]);

  var EMBED = {
    id: 'mobilenet_v3_small', file: 'mobilenet_v3_small.tflite',
    url: 'https://huggingface.co/litert-community/MediaPipe-ImageEmbedder-MobileNet-V3-Small/resolve/' + EMBED_REV + '/mobilenet_v3_small.tflite',
    size: 4117670, sha256: 'bbbb4c51a55a53905af1daec995ca1aae355046f883bb8c9f5ce9271394bc40',
    dim: 1024, match: 0.86, candidate: 0.78,
    label: 'MediaPipe MobileNet-V3 Small Image Embedder', license: 'Apache 2.0'
  };
  var EMB_MATCH = 0.86, EMB_CANDIDATE = 0.78;

  function packById(id) { for (var i = 0; i < ALL_PACKS.length; i++) if (ALL_PACKS[i].id === id) return ALL_PACKS[i]; return null; }
  function fmtMB(bytes) { var mib = (Number(bytes) || 0) / 1048576; return (mib >= 10 ? mib.toFixed(1) : mib.toFixed(2)) + 'MB'; }
  function $id(id) { try { return document.getElementById(id); } catch (e) { return null; } }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  function getSelectedPack() { var v = lsGet(K_PACK, ''); return packById(v) ? v : DEFAULT_PACK; }
  function isHybridEnabled() { return lsGet(K_ENABLED, '1') !== '0'; }

  /* ---------------- Capacitor 브리지 ---------------- */
  function cap() { try { return window.Capacitor || null; } catch (e) { return null; } }
  function platformName() { try { var c = cap(); if (!c) return 'web'; return (typeof c.getPlatform === 'function') ? String(c.getPlatform()) : String(c.platform || 'web'); } catch (e) { return 'web'; } }
  function isNativeAndroid() {
    try {
      var c = cap(); if (!c) return false;
      var p = platformName();
      var n = (typeof c.isNativePlatform === 'function') ? !!c.isNativePlatform() : (!!p && p !== 'web');
      return n && p === 'android';
    } catch (e) { return false; }
  }
  function getPlugin(name) {
    try {
      var c = cap(); if (!c) return null;
      var pl = c.Plugins && c.Plugins[name];
      if (!pl && typeof c.registerPlugin === 'function') { try { pl = c.registerPlugin(name); } catch (e) { pl = null; } }
      if (pl && typeof pl.then === 'function') return null;
      return pl || null;
    } catch (e) { return null; }
  }

  /* ---------------- 상태 ---------------- */
  var state = {
    native: false, supported: false, phase: 'unknown', packId: getSelectedPack(), installedPack: '',
    packs: {}, progress: { active: false, percent: 0, bytes: 0, totalBytes: 0, file: '' }, error: '', enabled: isHybridEnabled(),
    embNative: false, embInstalled: false, embVerified: false, embPhase: 'unknown', embProgress: { active: false, percent: 0 }, embError: '',
    engine: ''
  };
  var listeners = [];
  function emit() { for (var i = 0; i < listeners.length; i++) { try { listeners[i](state); } catch (e) {} } }

  function markWebState() {
    state.native = false; state.supported = false; state.phase = 'web'; state.installedPack = ''; state.packs = {};
    state.embNative = false; state.embInstalled = false; state.embPhase = 'web';
    emit(); renderSettings(); renderLiveScanCard();
  }

  /** 네이티브 팩 상태를 읽어 온다 (웹이면 web 상태로 표시) */
  function refreshStatus() {
    if (!isNativeAndroid()) { markWebState(); return Promise.resolve(state); }
    var plug = getPlugin('PaddleOcr');
    if (!plug || typeof plug.packStatus !== 'function') { markWebState(); state.phase = 'unsupported'; emit(); renderSettings(); return Promise.resolve(state); }
    state.native = true; state.supported = true;
    var p1 = Promise.resolve(plug.packStatus()).then(function (r) {
      if (!r || !r.ok) { state.phase = 'error'; state.error = (r && r.error) || '상태를 읽지 못했어요'; return; }
      var map = {}; var any = false, first = '';
      (r.packs || []).forEach(function (pk) { map[pk.id] = { installed: !!pk.installed, verified: !!pk.verified, bytes: Number(pk.bytes) || 0, files: pk.files || [] }; if (pk.installed) { any = true; if (!first) first = pk.id; } });
      state.packs = map; state.installedPack = r.installedPack || first || '';
      var pr = r.progress || {};
      state.progress = { active: !!pr.active, percent: Number(pr.percent) || 0, bytes: Number(pr.bytes) || 0, totalBytes: Number(pr.totalBytes) || 0, file: pr.file || '' };
      state.engine = r.engine || '';
      if (pr.active) state.phase = 'downloading';
      else if (any) state.phase = 'installed';
      else state.phase = 'missing';
      if (r.error && !pr.active) state.error = r.error;
    }).catch(function (e) { state.phase = 'error'; state.error = String((e && e.message) || e); });

    var embPlug = getPlugin('WooriImageEmbed');
    var p2 = Promise.resolve();
    if (embPlug && typeof embPlug.embedStatus === 'function') {
      state.embNative = true;
      p2 = Promise.resolve(embPlug.embedStatus()).then(function (r) {
        if (!r || !r.ok) { state.embPhase = 'error'; state.embError = (r && r.error) || ''; return; }
        state.embInstalled = !!r.installed; state.embVerified = !!r.verified;
        var ep = r.progress || {};
        state.embProgress = { active: !!ep.active, percent: Number(ep.percent) || 0 };
        state.embPhase = ep.active ? 'downloading' : (r.installed ? 'installed' : 'missing');
        if (r.error && !ep.active) state.embError = r.error;
      }).catch(function (e) { state.embPhase = 'error'; state.embError = String((e && e.message) || e); });
    } else {
      state.embNative = false; state.embInstalled = false; state.embPhase = state.phase === 'web' ? 'web' : 'unsupported';
    }
    return Promise.all([p1, p2]).then(function () { emit(); renderSettings(); renderLiveScanCard(); return state; });
  }

  /** 지금 하이브리드 OCR 을 쓸 수 있는가 (동기 확인 · free-ocr.js 가 매 프레임 호출) */
  function readySync() {
    if (!state.native || !state.supported || !state.enabled) return false;
    var id = state.packId;
    var sel = state.packs[id];
    if (sel && sel.installed) return true;
    if (state.installedPack) return true;
    return false;
  }
  function activePackId() {
    var sel = state.packs[state.packId];
    if (sel && sel.installed) return state.packId;
    return state.installedPack || state.packId;
  }

  /* ---------------- 다운로드 관리 ---------------- */
  var _pollTimer = null, _dlPromise = null;
  function startPoll() {
    if (_pollTimer) return;
    _pollTimer = setInterval(function () { try { refreshStatus(); } catch (e) {} }, 300);
  }
  function stopPoll() { if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; } }

  function selectPack(packId) {
    if (!packById(packId)) return;
    state.packId = packId; lsSet(K_PACK, packId); emit(); renderSettings();
  }
  function setHybridEnabled(on) {
    state.enabled = !!on; lsSet(K_ENABLED, on ? '1' : '0'); emit(); renderSettings();
  }

  function download(packId) {
    packId = packId || state.packId || DEFAULT_PACK;
    if (!isNativeAndroid()) return Promise.resolve({ ok: false, reason: 'web', error: '안드로이드 앱에서만 받을 수 있어요' });
    var plug = getPlugin('PaddleOcr');
    if (!plug || typeof plug.downloadPack !== 'function') return Promise.resolve({ ok: false, reason: 'unsupported', error: '이 버전에서는 OCR 팩을 받을 수 없어요' });
    state.packId = packId; lsSet(K_PACK, packId);
    state.phase = 'downloading'; state.error = '';
    state.progress = { active: true, percent: 0, bytes: 0, totalBytes: (packById(packId) || {}).bytes || 0, file: '' };
    emit(); renderSettings(); renderLiveScanCard();
    startPoll();
    _dlPromise = Promise.resolve(plug.downloadPack({ pack: packId })).then(function (r) {
      stopPoll();
      return refreshStatus().then(function () {
        var res = r || {};
        if (res.ok) { state.phase = 'installed'; state.installedPack = packId; try { if (window.wooriToast) wooriToast('✨ 고화질 한글 OCR 팩 설치 완료 — 이제 더 정확하게 읽어요'); } catch (e) {} }
        else { state.phase = state.installedPack ? 'installed' : 'missing'; state.error = res.error || '다운로드에 실패했어요'; }
        emit(); renderSettings(); renderLiveScanCard();
        return res;
      });
    }).catch(function (e) {
      stopPoll(); state.phase = state.installedPack ? 'installed' : 'missing'; state.error = String((e && e.message) || e);
      emit(); renderSettings(); renderLiveScanCard();
      return { ok: false, error: state.error };
    });
    return _dlPromise;
  }

  function remove(packId) {
    if (!isNativeAndroid()) return Promise.resolve({ ok: false });
    var plug = getPlugin('PaddleOcr');
    if (!plug || typeof plug.deletePack !== 'function') return Promise.resolve({ ok: false });
    return Promise.resolve(plug.deletePack({ pack: packId || '' })).then(function (r) {
      return refreshStatus().then(function () { try { if (window.wooriToast) wooriToast('🗑 OCR 팩을 삭제했어요 — 기본 OCR(ML Kit)로 동작해요'); } catch (e) {} return r || { ok: true }; });
    });
  }

  function downloadEmbed() {
    if (!isNativeAndroid()) return Promise.resolve({ ok: false, reason: 'web' });
    var plug = getPlugin('WooriImageEmbed');
    if (!plug || typeof plug.downloadModel !== 'function') return Promise.resolve({ ok: false, reason: 'unsupported', error: '이 버전에서는 벡터 지문을 받을 수 없어요' });
    state.embPhase = 'downloading'; state.embError = ''; state.embProgress = { active: true, percent: 0 };
    emit(); renderSettings(); renderLiveScanCard();
    startPoll();
    return Promise.resolve(plug.downloadModel()).then(function (r) {
      stopPoll(); return refreshStatus().then(function () {
        if (r && r.ok) { try { if (window.wooriToast) wooriToast('🧬 앞면 벡터 지문 설치 완료 — 기울거나 어두워도 앞면을 알아봐요'); } catch (e) {} }
        else state.embError = (r && r.error) || '다운로드에 실패했어요';
        emit(); renderSettings(); renderLiveScanCard(); return r || {};
      });
    }).catch(function (e) { stopPoll(); state.embError = String((e && e.message) || e); emit(); renderSettings(); return { ok: false, error: state.embError }; });
  }
  function removeEmbed() {
    if (!isNativeAndroid()) return Promise.resolve({ ok: false });
    var plug = getPlugin('WooriImageEmbed');
    if (!plug || typeof plug.deleteModel !== 'function') return Promise.resolve({ ok: false });
    return Promise.resolve(plug.deleteModel()).then(function (r) { return refreshStatus().then(function () { return r || { ok: true }; }); });
  }

  /* ---------------- OCR / 임베딩 호출 ---------------- */
  function recognize(dataUrl, opts) {
    opts = opts || {};
    if (!readySync()) return Promise.resolve(null);
    var plug = getPlugin('PaddleOcr');
    if (!plug || typeof plug.recognize !== 'function') return Promise.resolve(null);
    var timeoutMs = Number(opts.timeoutMs) || 6500;
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, timeoutMs);
      try {
        var ret = plug.recognize({ data: dataUrl, pack: activePackId(), useCls: opts.useCls !== false, crisp: !!opts.crisp });
        if (!ret || typeof ret.then !== 'function') { done = true; clearTimeout(timer); resolve(null); return; }
        ret.then(function (r) {
          if (done) return; done = true; clearTimeout(timer);
          if (!r || !r.ok || !r.text) { resolve(null); return; }
          resolve({
            ok: true, engine: 'ppocr', pack: r.pack || activePackId(), text: String(r.text || ''),
            lines: Array.isArray(r.lines) ? r.lines : [], blocks: Array.isArray(r.blocks) ? r.blocks : [],
            confidence: Number(r.confidence) || 0, elapsedMs: Number(r.elapsedMs) || 0
          });
        }, function () { if (!done) { done = true; clearTimeout(timer); resolve(null); } });
      } catch (e) { if (!done) { done = true; clearTimeout(timer); resolve(null); } }
    });
  }

  function recognizeEmbedding(dataUrl, timeoutMs) {
    if (!isNativeAndroid()) return Promise.resolve(null);
    var plug = getPlugin('WooriImageEmbed');
    if (!plug || typeof plug.embedImage !== 'function') return Promise.resolve(null);
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, Number(timeoutMs) || 4000);
      try {
        var ret = plug.embedImage({ data: dataUrl });
        if (!ret || typeof ret.then !== 'function') { done = true; clearTimeout(timer); resolve(null); return; }
        ret.then(function (r) {
          if (done) return; done = true; clearTimeout(timer);
          if (!r || !r.ok || !Array.isArray(r.vector) || r.vector.length !== EMBED.dim) { resolve(null); return; }
          resolve(new Float32Array(r.vector));
        }, function () { if (!done) { done = true; clearTimeout(timer); resolve(null); } });
      } catch (e) { if (!done) { done = true; clearTimeout(timer); resolve(null); } }
    });
  }

  /* ---------------- 하이브리드 줄 합치기 (순수 함수 · 단위 테스트) ---------------- */
  function normKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^0-9a-z\uac00-\ud7a3]/g, ''); }
  function bigramSet(s) {
    var set = {}; for (var i = 0; i + 1 < s.length; i++) set[s.slice(i, i + 2)] = 1;
    if (s.length === 1) set[s] = 1;
    return set;
  }
  function dice(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    var A = bigramSet(a), B = bigramSet(b); var inter = 0, na = 0, nb = 0, k;
    for (k in A) if (A.hasOwnProperty(k)) { na++; if (B[k]) inter++; }
    for (k in B) if (B.hasOwnProperty(k)) nb++;
    return (2 * inter) / (na + nb || 1);
  }
  function isDupLine(k, keys) {
    if (!k || k.length < 2) return true;
    for (var i = 0; i < keys.length; i++) {
      var pk = keys[i]; if (!pk) continue;
      if (pk === k) return true;
      var shorter = pk.length <= k.length ? pk : k, longer = pk.length <= k.length ? k : pk;
      if (longer.indexOf(shorter) >= 0 && shorter.length / longer.length >= 0.6) return true;
      if (dice(pk, k) >= 0.62) return true;
    }
    return false;
  }
  /** PP-OCR 줄(박스 있음) + ML Kit 줄(텍스트) → 중복 제거한 깨끗한 줄 목록 */
  function mergeOcrLines(pp, ml) {
    var ppLines = (pp && Array.isArray(pp.lines)) ? pp.lines : [];
    if (!ppLines.length && pp && pp.text) {
      ppLines = String(pp.text).split(/\n+/).map(function (t) { return { text: t }; });
    }
    var mlLines = [];
    if (ml && Array.isArray(ml.lines) && ml.lines.length) mlLines = ml.lines.map(function (x) { return String((x && x.text != null) ? x.text : x); });
    else if (ml && ml.text) mlLines = String(ml.text).split(/\n+/);
    var out = [], keys = [], added = 0;
    ppLines.forEach(function (ln) {
      var t = String((ln && ln.text) || '').replace(/\s+/g, ' ').trim(); if (!t) return;
      var k = normKey(t); if (!k || k.length < 1) return;
      if (keys.indexOf(k) >= 0) return;
      out.push(t); keys.push(k);
    });
    mlLines.forEach(function (raw) {
      var t = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim(); if (t.length < 2) return;
      var k = normKey(t); if (!k) return;
      if (isDupLine(k, keys)) return;
      out.push(t); keys.push(k); added++;
    });
    return { text: out.join('\n'), added: added, ppCount: ppLines.length, mlCount: mlLines.length, lineCount: out.length };
  }

  /* ---------------- 코사인 임계값 (단위 테스트용) ---------------- */
  function cosineTier(cos) { cos = Number(cos) || 0; if (cos >= EMB_MATCH) return 'match'; if (cos >= EMB_CANDIDATE) return 'candidate'; return 'none'; }

  function noteEngine(info) {
    state.engine = info || '';
    try { window.__pjsLastOcrEngine = info || null; } catch (e) {}
    var el = $id('liveScanOcrEngineBadge');
    if (el && info) {
      if (typeof info === 'string') el.textContent = info;
      else {
        var packLabel = (packById(info.pack) || {}).label || String(info.pack || '');
        var parts = ['✨ 하이브리드 OCR', packLabel + ' + ML Kit'];
        if (info.ppLines != null) parts.push('PP ' + info.ppLines + '줄');
        if (info.addedMl) parts.push('ML Kit 보충 ' + info.addedMl + '줄');
        if (info.confidence) parts.push('정확도 ' + info.confidence + '%');
        if (info.elapsedMs) parts.push('⚡ ' + (Number(info.elapsedMs) / 1000).toFixed(2) + 's');
        el.textContent = parts.join(' · ');
      }
      el.style.display = 'block';
    }
  }

  /* ---------------- 설정 UI ---------------- */
  var _simResults = null, _simQuery = '';
  function renderSettings() {
    renderPpBox(); renderEmbedBox();
  }

  function renderPpBox() {
    var box = $id('ppOcrPackBox'); if (!box) return;
    var sel = packById(state.packId) || PACKS[0];
    var p = state.progress || {};
    var statusTxt, statusCol = '#1C5B45';
    if (state.phase === 'web') { statusTxt = '아이폰·PC 웹에서는 기본 OCR로 동작해요 (안드로이드 앱에서 설치)'; statusCol = 'var(--quiet)'; }
    else if (state.phase === 'unsupported') { statusTxt = '이 앱 버전에서는 고화질 OCR 팩을 쓸 수 없어요'; statusCol = 'var(--quiet)'; }
    else if (state.phase === 'downloading') { statusTxt = '다운로드 중 ' + (p.percent || 0) + '% · ' + fmtMB(p.bytes || 0) + ' / ' + fmtMB(p.totalBytes || sel.bytes); statusCol = '#3E86CC'; }
    else if (state.phase === 'installed') { var ip = packById(state.installedPack || state.packId) || sel; statusTxt = '설치됨 ✓ ' + ip.label + ' · ' + fmtMB(ip.bytes) + ' · SHA-256 확인됨 ✓'; }
    else if (state.phase === 'error') { statusTxt = '⚠️ ' + (state.error || '상태 오류'); statusCol = 'var(--red)'; }
    else if (state.phase === 'missing') { statusTxt = '미설치 — 기본 OCR(ML Kit)로 읽는 중'; statusCol = '#9A4A12'; }
    else statusTxt = '확인 중…';

    var chips = PACKS.map(function (pk) {
      var st = state.packs[pk.id] || {};
      var on = pk.id === state.packId;
      return '<button type="button" data-ppocr-act="select" data-pack="' + pk.id + '" id="ppOcrPackChip_' + pk.id + '" style="flex:1 1 31%;min-width:0;padding:7px 4px;border-radius:11px;border:1.5px solid ' + (on ? '#2E9E7E' : 'var(--line)') + ';background:' + (on ? '#E8F6F0' : '#fff') + ';color:#17231D;font-family:inherit;cursor:pointer;text-align:center;line-height:1.25;">'
        + '<div style="font-size:11.5px;font-weight:900;word-break:keep-all;">' + esc(pk.label) + '</div>'
        + '<div style="font-size:9.5px;font-weight:800;color:' + (pk.recommended ? '#1E5B46' : 'var(--quiet)') + ';margin-top:2px;">' + esc(pk.badge) + '</div>'
        + '<div style="font-size:9.5px;font-weight:700;color:var(--quiet);margin-top:2px;">' + fmtMB(pk.bytes) + (st.installed ? ' · ✓' : '') + '</div>'
        + '</button>';
    }).join('');
    // 🧾 v1.0.220 — 영수증 전용 팩 칩(4번째) · 기존 3칩 컨테이너(#ppOcrPackChips)에는 넣지 않는다
    var rpk = RECEIPT_PACK; var rst = state.packs['receipt'] || {}; var ron = state.packId === 'receipt';
    var receiptChip = '<button type="button" data-ppocr-act="select" data-pack="receipt" id="ppOcrPackChip_receipt" style="flex:1 1 100%;min-width:0;padding:7px 6px;border-radius:11px;border:1.5px solid ' + (ron ? '#2E9E7E' : 'var(--line)') + ';background:' + (ron ? '#E8F6F0' : '#fff') + ';color:#17231D;font-family:inherit;cursor:pointer;text-align:center;line-height:1.3;display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;">'
      + '<span style="font-size:11.5px;font-weight:900;">🧾 ' + esc(rpk.label) + '</span>'
      + '<span style="font-size:9.5px;font-weight:800;color:#1E5B46;">' + esc(rpk.badge) + ' · CER 3.62%</span>'
      + '<span style="font-size:9.5px;font-weight:700;color:var(--quiet);">' + fmtMB(rpk.bytes) + (rst.installed ? ' · ✓' : '') + '</span>'
      + '</button>';

    var selSt = state.packs[sel.id] || {};
    var selInstalled = !!selSt.installed;
    var canDownload = state.supported && state.phase !== 'downloading';
    var btnTxt = state.phase === 'downloading' ? ('⏳ 다운로드 중 ' + (p.percent || 0) + '%')
      : (selInstalled ? '✅ 설치됨 · 다시 받기' : ('✨ 고화질 한글 OCR 팩 받기 (~' + fmtMB(sel.bytes) + ' · 0원 · Wi-Fi 권장)'));
    var pct = state.phase === 'downloading' ? (p.percent || 0) : 0;
    var shaTxt;
    if (selInstalled) {
      var files = selSt.files || [];
      var okN = 0; files.forEach(function (f) { if (f.present) okN++; });
      shaTxt = '🔐 SHA-256 ' + okN + '/' + (files.length || 3) + ' 파일 확인됨 ✓' + (selSt.verified ? ' · manifest 서명 기록 있음' : '') + (state.engine ? ' · ' + esc(state.engine) : '');
    } else if (state.phase === 'web' || state.phase === 'unsupported') {
      shaTxt = '🔐 내려받을 때 크기 + SHA-256 이 다르면 즉시 지워요';
    } else {
      shaTxt = '🔐 받은 파일은 크기 + SHA-256 을 확인한 뒤에만 써요';
    }

    box.innerHTML = ''
      + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">'
      + '  <div style="font-size:12.5px;font-weight:800;line-height:1.35;">✨ 고화질 한글 OCR 팩 <span style="font-size:10.5px;font-weight:800;color:#1E5B46;">0원 · 기기 안 · Apache 2.0</span></div>'
      + '  <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:700;cursor:pointer;flex:0 0 auto;"><input type="checkbox" id="ppOcrHybridToggle" style="width:18px;height:18px;"' + (state.enabled ? ' checked' : '') + '> 하이브리드</label>'
      + '</div>'
      + '<div id="ppOcrStatus" style="font-size:11.5px;font-weight:800;color:' + statusCol + ';margin-top:5px;line-height:1.45;word-break:keep-all;">' + esc(statusTxt) + '</div>'
      + '<div id="ppOcrPackChips" style="display:flex;gap:6px;margin-top:8px;">' + chips + '</div>'
      + '<div id="ppOcrReceiptRow" style="display:flex;margin-top:6px;">' + receiptChip + '</div>'
      + '<div style="font-size:10.5px;color:var(--quiet);margin-top:5px;line-height:1.45;word-break:keep-all;">' + esc(sel.label + ' — ' + sel.note) + '</div>'
      + '<div id="ppOcrProgressWrap" style="display:' + (state.phase === 'downloading' ? 'block' : 'none') + ';margin-top:8px;background:#E3EDF8;border-radius:999px;height:8px;overflow:hidden;">'
      + '  <div id="ppOcrProgressBar" style="height:100%;width:' + pct + '%;background:#3E86CC;border-radius:999px;transition:width .2s;"></div>'
      + '</div>'
      + '<button type="button" id="ppOcrDownloadBtn" data-ppocr-act="download" data-pack="' + sel.id + '" ' + (canDownload ? '' : 'disabled ') + 'style="width:100%;min-height:44px;margin-top:9px;border:0;border-radius:12px;background:' + (canDownload ? '#2E9E7E' : '#B9CBC4') + ';color:#fff;font-size:12.5px;font-weight:900;font-family:inherit;cursor:' + (canDownload ? 'pointer' : 'default') + ';padding:6px 8px;line-height:1.35;word-break:keep-all;">' + esc(btnTxt) + '</button>'
      + '<div style="display:flex;gap:6px;margin-top:6px;">'
      + '  <button type="button" id="ppOcrDeleteBtn" data-ppocr-act="delete" ' + (state.installedPack ? '' : 'disabled ') + 'style="flex:1 1 0;min-width:0;height:36px;border:0;border-radius:10px;background:' + (state.installedPack ? '#FBE9E7' : '#EEF1F0') + ';color:' + (state.installedPack ? '#B23A2A' : '#9AA7A2') + ';font-size:11.5px;font-weight:800;font-family:inherit;cursor:pointer;">🗑 팩 삭제</button>'
      + '  <button type="button" id="ppOcrRefreshBtn" data-ppocr-act="refresh" style="flex:1 1 0;min-width:0;height:36px;border:0;border-radius:10px;background:#EEF4F1;color:#33493F;font-size:11.5px;font-weight:800;font-family:inherit;cursor:pointer;">🔄 상태 새로고침</button>'
      + '</div>'
      + '<div id="ppOcrShaStatus" style="font-size:10.5px;font-weight:800;color:#1E5B46;margin-top:6px;line-height:1.45;word-break:keep-all;">' + shaTxt + '</div>'
      + '<div id="ppOcrWifiNote" style="font-size:10.5px;color:var(--quiet);margin-top:3px;line-height:1.45;word-break:keep-all;">📶 Wi-Fi 권장 · 한 번 받으면 오프라인에서도 계속 써요 · 사진은 기기 밖으로 나가지 않아요. 받기 전에도 기본 OCR(ML Kit)로 그대로 읽어요.</div>'
      + (state.error && state.phase !== 'downloading' ? '<div id="ppOcrError" style="font-size:10.5px;font-weight:800;color:var(--red);margin-top:4px;line-height:1.4;">' + esc(state.error) + '</div>' : '');
  }

  function renderEmbedBox() {
    var box = $id('frontEmbedBox'); if (!box) return;
    var statusTxt, statusCol = '#1C5B45';
    if (state.embPhase === 'web' || !state.embNative) { statusTxt = '안드로이드 앱에서 설치할 수 있어요 — 지금은 dHash v1로 동작'; statusCol = 'var(--quiet)'; }
    else if (state.embPhase === 'downloading') statusTxt = '다운로드 중 ' + ((state.embProgress || {}).percent || 0) + '%';
    else if (state.embPhase === 'installed') statusTxt = '설치됨 ✓ MobileNet-V3 Small · ' + fmtMB(EMBED.size) + ' · SHA-256 확인됨 ✓';
    else if (state.embPhase === 'error') { statusTxt = '⚠️ ' + (state.embError || '상태 오류'); statusCol = 'var(--red)'; }
    else statusTxt = '미설치 — 지금은 dHash v1로 동작';
    var canDl = state.embNative && state.embPhase !== 'downloading';
    var btnTxt = state.embInstalled ? '✅ 설치됨 · 다시 받기' : ('🧬 앞면 벡터 지문 받기 (~' + fmtMB(EMBED.size) + ' · 0원 · Wi-Fi 권장)');
    var sim = '';
    if (_simResults && _simResults.length) {
      sim = '<div id="frontEmbedSimBox" style="margin-top:8px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:8px 10px;">'
        + '<div style="font-size:11.5px;font-weight:900;color:#17231D;">🧬 벡터 지문 매칭 시뮬레이션 <span style="font-weight:700;color:var(--quiet);">' + esc(_simQuery) + '</span></div>'
        + _simResults.map(function (r) {
            var tier = cosineTier(r.cosine);
            var col = tier === 'match' ? '#2E9E7E' : (tier === 'candidate' ? '#D98A1F' : '#B8C4BF');
            var badge = tier === 'match' ? '일치 ✓' : (tier === 'candidate' ? '후보 힌트' : '제외');
            var w = Math.max(0, Math.min(100, Math.round(r.cosine * 100)));
            return '<div style="margin-top:6px;" class="fe-sim-row" data-tier="' + tier + '">'
              + '<div style="display:flex;justify-content:space-between;gap:6px;font-size:11px;font-weight:800;color:#17231D;"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(r.name || r.code || '') + '</span><span style="color:' + col + ';flex:0 0 auto;">' + r.cosine.toFixed(3) + ' · ' + badge + '</span></div>'
              + '<div style="height:6px;background:#EEF1F0;border-radius:999px;margin-top:3px;position:relative;overflow:hidden;"><div style="position:absolute;left:0;top:0;bottom:0;width:' + w + '%;background:' + col + ';border-radius:999px;"></div><div style="position:absolute;top:0;bottom:0;left:' + Math.round(EMB_CANDIDATE * 100) + '%;width:1px;background:#D98A1F;"></div><div style="position:absolute;top:0;bottom:0;left:' + Math.round(EMB_MATCH * 100) + '%;width:1px;background:#2E9E7E;"></div></div>'
              + '</div>';
          }).join('')
        + '<div style="font-size:10px;color:var(--quiet);margin-top:6px;line-height:1.4;">임계값: 코사인 ≥ ' + EMB_MATCH + ' 일치 · ' + EMB_CANDIDATE + '~' + EMB_MATCH + ' 후보 힌트 · 미만 제외 (1024차원 L2 정규화)</div>'
        + '</div>';
    }
    box.innerHTML = ''
      + '<div style="font-size:12.5px;font-weight:800;line-height:1.35;">🧬 앞면 벡터 지문 <span style="font-size:10.5px;font-weight:800;color:#1E5B46;">1024차원 · Apache 2.0</span></div>'
      + '<div id="frontEmbedStatus" style="font-size:11.5px;font-weight:800;color:' + statusCol + ';margin-top:5px;line-height:1.45;word-break:keep-all;">' + esc(statusTxt) + '</div>'
      + '<div style="font-size:10.5px;color:var(--quiet);margin-top:4px;line-height:1.45;word-break:keep-all;">기울거나 밝기가 달라진 제품 앞면도 1024차원 벡터로 닮은 상품을 찾아요. 원본 사진은 저장하지 않고 int8 압축 벡터(1,024바이트)만 <b>pjs_front_emb_v2</b>에 남겨요.</div>'
      + '<div id="frontEmbedProgressWrap" style="display:' + (state.embPhase === 'downloading' ? 'block' : 'none') + ';margin-top:8px;background:#E3EDF8;border-radius:999px;height:8px;overflow:hidden;"><div style="height:100%;width:' + ((state.embProgress || {}).percent || 0) + '%;background:#3E86CC;border-radius:999px;"></div></div>'
      + '<button type="button" id="frontEmbedDownloadBtn" data-embed-act="download" ' + (canDl ? '' : 'disabled ') + 'style="width:100%;min-height:44px;margin-top:9px;border:0;border-radius:12px;background:' + (canDl ? '#3E86CC' : '#B9CBC4') + ';color:#fff;font-size:12.5px;font-weight:900;font-family:inherit;cursor:' + (canDl ? 'pointer' : 'default') + ';padding:6px 8px;line-height:1.35;word-break:keep-all;">' + esc(btnTxt) + '</button>'
      + '<div style="display:flex;gap:6px;margin-top:6px;">'
      + '  <button type="button" id="frontEmbedDeleteBtn" data-embed-act="delete" ' + (state.embInstalled ? '' : 'disabled ') + 'style="flex:1 1 0;min-width:0;height:36px;border:0;border-radius:10px;background:' + (state.embInstalled ? '#FBE9E7' : '#EEF1F0') + ';color:' + (state.embInstalled ? '#B23A2A' : '#9AA7A2') + ';font-size:11.5px;font-weight:800;font-family:inherit;cursor:pointer;">🗑 삭제</button>'
      + '  <button type="button" id="frontEmbedSimBtn" data-embed-act="sim" style="flex:1 1 0;min-width:0;height:36px;border:0;border-radius:10px;background:#EEF4F1;color:#33493F;font-size:11.5px;font-weight:800;font-family:inherit;cursor:pointer;">🧪 매칭 시뮬레이션</button>'
      + '</div>'
      + '<div id="frontEmbedShaStatus" style="font-size:10.5px;font-weight:800;color:#1E5B46;margin-top:6px;line-height:1.45;word-break:keep-all;">🔐 크기 4,117,670 bytes · SHA-256 ' + EMBED.sha256.slice(0, 12) + '…' + EMBED.sha256.slice(-4) + '</div>'
      + sim;
  }

  /** 매칭 시뮬레이션 — 저장된 벡터(pjs_front_emb_v2)이 있으면 첫 항목을 쿼리로 코사인을 계산, 없으면 예시 */
  function runEmbedSim(custom) {
    var results = [];
    var query = '기울어진 앞면(테스트)';
    if (Array.isArray(custom) && custom.length) {
      results = custom; query = '쿼리 벡터';
    } else {
      try {
        var BR = window.WooriBarcodeRules, BM = window.WooriBarcodeMemory;
        var list = (BR && BR.embList) ? BR.embList() : [];
        if (list.length && BM && BM.cosineSim) {
          var qv = null;
          if (list.length >= 2 && BR.embVectorOf) {
            var v0 = BR.embVectorOf(list[0].code);
            if (v0) {
              // 쿼리 = 저장된 첫 벡터에 작은 잡음(±2%)을 더해 기울기·조명 차이를 흉내
              qv = new Float32Array(v0.length);
              for (var i = 0; i < v0.length; i++) qv[i] = v0[i] * 0.97 + ((i % 7) - 3) * 0.0006;
              var n = 0; for (var j = 0; j < qv.length; j++) n += qv[j] * qv[j]; n = Math.sqrt(n) || 1;
              for (var k = 0; k < qv.length; k++) qv[k] /= n;
              query = '기울기·조명 변형 쿼리';
            }
          }
          list.forEach(function (it) {
            var v = BR.embVectorOf(it.code); if (!v) return;
            var cos = qv ? BM.cosineSim(qv, v) : 0;
            results.push({ code: it.code, name: it.name || it.code, cosine: cos });
          });
          results.sort(function (a, b) { return b.cosine - a.cosine; });
        }
      } catch (e) {}
      if (!results.length) {
        // 저장된 벡터가 없을 때: 모델 임계값 설명용 예시(실제 사진 아님)
        results = [
          { code: '8801043047661', name: '농심 보글보글 부대찌개 큰사발면 (기울어진 앞면)', cosine: 0.934 },
          { code: '8801043047661', name: '같은 상품 · 조명 어두운 앞면', cosine: 0.887 },
          { code: '8801043037105', name: '비슷한 부대찌개 큰사발면 109g', cosine: 0.812 },
          { code: '8801073310926', name: '다른 상품 (불닭떡볶이)', cosine: 0.341 }
        ];
      }
    }
    _simResults = results; _simQuery = query;
    renderEmbedBox();
    return results;
  }

  /* ---------------- 실시간 스캔 카드 ---------------- */
  function renderLiveScanCard() {
    var ov = $id('liveScanOverlay'); if (!ov) return;
    var card = $id('liveScanPpOcrCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'liveScanPpOcrCard';
      // v2.0.1 — 카메라 뷰파인더를 가리지 않도록 얇은 안내 줄은 #liveScanInfo(스크롤 영역)에만 붙인다
      card.style.cssText = 'width:100%;font-size:11px;font-weight:800;line-height:1.4;border-radius:10px;padding:6px 9px;box-sizing:border-box;word-break:keep-all;';
      var hostInfo = $id('liveScanInfo');
      if (hostInfo) hostInfo.appendChild(card);
      else { var anchor = $id('liveScanBadges'); if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(card, anchor); else ov.appendChild(card); }
    }
    var badge = $id('liveScanOcrEngineBadge');
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'liveScanOcrEngineBadge';
      badge.style.cssText = 'display:none;width:100%;font-size:10.5px;font-weight:900;line-height:1.35;background:#14243d;border:1px solid #3b6ea5;border-radius:9px;padding:4px 9px;color:#cfe8ff;box-sizing:border-box;word-break:keep-all;';
      if (card.parentNode) card.parentNode.insertBefore(badge, card.nextSibling); else ov.appendChild(badge);
    }
    if (state.native && state.supported) {
      if (state.installedPack && state.enabled) {
        var ip = packById(state.installedPack) || PACKS[0];
        card.id = 'liveScanPpOcrCard';
        card.style.background = '#0e2a22'; card.style.border = '1px solid #1f5a45'; card.style.color = '#c9ffe4';
        card.innerHTML = '✨ 하이브리드 OCR 켜짐 — <b>' + esc(ip.label) + '</b> + ML Kit 교차 확인 · 0원 · 기기 안'
          + (state.embInstalled ? ' · 🧬 벡터 지문 켜짐' : '')
          + (state.packId !== state.installedPack ? '<br><span style="font-weight:700;color:#9fd8c0;">선택한 ' + esc((packById(state.packId) || {}).label || '') + ' 팩은 아직 설치 전이에요 — 아래 [팩 받기]로 받아 주세요.</span>' : '');
        badge.style.display = (state.engine || window.__pjsLastOcrEngine) ? 'block' : 'none';
      } else if (state.packId && state.packs[state.packId] && state.packs[state.packId].installed && !state.enabled) {
        card.style.background = '#2a2410'; card.style.border = '1px solid #6b5a1f'; card.style.color = '#fde68a';
        card.innerHTML = '⏸ 하이브리드 OCR 이 꺼져 있어요 — 설정에서 켜면 고화질 인식 팩을 써요.';
        badge.style.display = 'none';
      } else if (state.phase === 'downloading') {
        card.style.background = '#10233d'; card.style.border = '1px solid #2f5a8c'; card.style.color = '#d6ecff';
        card.innerHTML = '✨ 고화질 한글 OCR 팩 다운로드 중 ' + ((state.progress || {}).percent || 0) + '% — 받는 동안에도 기본 OCR로 계속 읽어요.';
        badge.style.display = 'none';
      } else {
        var sel = packById(state.packId) || PACKS[0];
        card.style.background = '#10233d'; card.style.border = '1px solid #2f5a8c'; card.style.color = '#d6ecff';
        card.innerHTML = '<div>✨ 고화질 한글 OCR 팩을 받으면 작은 글씨·흐린 글씨를 훨씬 정확하게 읽어요.</div>'
          + '<button type="button" id="liveScanPpOcrDownloadBtn" data-ppocr-act="download" data-pack="' + esc(sel.id) + '" style="width:100%;min-height:40px;margin-top:6px;border:0;border-radius:10px;background:#2E9E7E;color:#fff;font-size:12px;font-weight:900;font-family:inherit;cursor:pointer;padding:4px 8px;line-height:1.35;word-break:keep-all;">✨ 고화질 한글 OCR 팩 받기 (~' + fmtMB(sel.bytes) + ' · 0원 · Wi-Fi 권장)</button>'
          + '<div style="font-size:10.5px;font-weight:700;color:#9fc3e6;margin-top:4px;line-height:1.4;">받기 전에도 지금처럼 기본 OCR(ML Kit)로 그대로 읽어요.</div>';
        badge.style.display = 'none';
      }
    } else if (state.phase === 'web') {
      card.style.background = '#152033'; card.style.border = '1px solid #2a3a57'; card.style.color = '#b9c9de';
      card.innerHTML = 'ℹ️ 고화질 OCR 팩(0원·기기 안)은 안드로이드 앱에서 쓸 수 있어요 — 지금은 기본 OCR로 읽어요.';
      badge.style.display = 'none';
    } else {
      card.style.display = 'none';
    }
  }

  function bindUi() {
    if (window.__pjsPpOcrUiBound) return; window.__pjsPpOcrUiBound = true;
    document.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('[data-ppocr-act],[data-embed-act]') : null;
      if (!t) return;
      var act = t.getAttribute('data-ppocr-act'); var eact = t.getAttribute('data-embed-act');
      if (act) {
        try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {}
        if (act === 'select') selectPack(t.getAttribute('data-pack'));
        else if (act === 'download') download(t.getAttribute('data-pack'));
        else if (act === 'delete') remove(t.getAttribute('data-pack') || '');
        else if (act === 'refresh') refreshStatus();
        return;
      }
      if (eact) {
        try { ev.preventDefault(); ev.stopPropagation(); } catch (e1) {}
        if (eact === 'download') downloadEmbed();
        else if (eact === 'delete') removeEmbed();
        else if (eact === 'sim') runEmbedSim();
      }
    });
    document.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t && t.id === 'ppOcrHybridToggle') setHybridEnabled(!!t.checked);
    });
  }

  function boot() {
    bindUi();
    refreshStatus();
    // 설정 시트가 열릴 때마다 최신 상태로 다시 그린다
    try {
      if (typeof window.openSettingsSheet === 'function' && !window.openSettingsSheet.__ppOcrWrapped) {
        var orig = window.openSettingsSheet;
        var wrapped = function () { var r = orig.apply(this, arguments); setTimeout(function () { refreshStatus(); }, 30); return r; };
        wrapped.__ppOcrWrapped = true;
        window.openSettingsSheet = wrapped;
      }
    } catch (e) {}
    // 실시간 스캔이 열리면 1탭 카드를 붙인다
    try {
      var ls = window.WooriLiveScan;
      if (ls && typeof ls.open === 'function' && !ls.open.__ppOcrWrapped) {
        var oopen = ls.open;
        var wopen = function () { var r = oopen.apply(this, arguments); setTimeout(function () { renderLiveScanCard(); }, 20); return r; };
        wopen.__ppOcrWrapped = true;
        ls.open = wopen;
      }
    } catch (e2) {}
    setInterval(function () {
      try { var sheet = $id('hubNameBackdrop'); if (sheet && sheet.classList && sheet.classList.contains('open') && state.native && state.phase !== 'downloading' && state.embPhase !== 'downloading') refreshStatus(); } catch (e3) {}
    }, 4000);
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }

  window.WooriPpOcr = {
    VERSION: VERSION,
    PATCH: PATCH,
    PACKS: PACKS, RECEIPT_PACK: RECEIPT_PACK, ALL_PACKS: ALL_PACKS, EMBED: EMBED, DEFAULT_PACK: DEFAULT_PACK,
    EMB_MATCH: EMB_MATCH, EMB_CANDIDATE: EMB_CANDIDATE,
    state: function () { return state; },
    onState: function (cb) { if (typeof cb === 'function') listeners.push(cb); },
    isNativeAndroid: isNativeAndroid,
    refreshStatus: refreshStatus,
    readySync: readySync,
    activePackId: activePackId,
    selectPack: selectPack,
    setHybridEnabled: setHybridEnabled,
    download: download,
    remove: remove,
    downloadEmbed: downloadEmbed,
    removeEmbed: removeEmbed,
    recognize: recognize,
    recognizeEmbedding: recognizeEmbedding,
    mergeOcrLines: mergeOcrLines,
    cosineTier: cosineTier,
    fmtMB: fmtMB,
    noteEngine: noteEngine,
    renderSettings: renderSettings,
    renderLiveScanCard: renderLiveScanCard,
    runEmbedSim: runEmbedSim,
    _internals: { normKey: normKey, dice: dice, isDupLine: isDupLine, packById: packById, getPlugin: getPlugin, _setState: function (patch) { if (patch) for (var k in patch) if (patch.hasOwnProperty(k)) state[k] = patch[k]; emit(); renderSettings(); renderLiveScanCard(); } }
  };
})();
