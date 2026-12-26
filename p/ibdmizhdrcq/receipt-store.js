/* ============================================================
 * 포켓집사 — 🧾 영수증·캡처 사진 보관함 (WooriReceipts)
 * ------------------------------------------------------------
 * · 지출 기록(tx) 하나에 영수증·캡처 사진 1장을 연결해 둔다.
 * · 사진은 IndexedDB(`pocketjipsa_receipts` / store `receipts`)에 기기 안에서만 저장한다.
 *   (IndexedDB 를 못 쓰는 환경이면 localStorage `rcpt_<키>` 로 안전하게 대체)
 * · 내역 상세의 [🧾 영수증 보기] → 화면 가득 확대 모달로 본다.
 * · 할부로 나뉜 지출은 그룹 ID(instGroup) 하나로 사진을 같이 쓴다.
 * · 외부 전송 0 · 서버 0.
 * ============================================================ */
(function () {
  'use strict';

  var DB_NAME = 'pocketjipsa_receipts';
  var STORE = 'receipts';
  var LS_PREFIX = 'rcpt_';
  var VIEWER_ID = 'receiptViewerBackdrop';
  var STYLE_ID = 'receiptViewerStyle';
  var dbPromise = null;
  var dbFailed = false;
  var keysSet = {};
  var memCache = {};
  var loaded = false;
  var readyPromise = null;

  function $id(id) { return document.getElementById(id); }

  function receiptKeyOf(tx) {
    if (!tx) return '';
    return tx.instGroup ? ('g_' + tx.instGroup) : tx.id;
  }

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      try {
        if (typeof indexedDB === 'undefined' || !indexedDB) { reject(new Error('no_idb')); return; }
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () {
          try { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); } catch (e) {}
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error || new Error('idb_error')); };
        req.onblocked = function () { reject(new Error('idb_blocked')); };
      } catch (e) { reject(e); }
    });
    dbPromise.catch(function () { dbFailed = true; });
    return dbPromise;
  }

  function lsKey(k) { return LS_PREFIX + k; }
  function lsHas(k) { try { return localStorage.getItem(lsKey(k)) != null; } catch (e) { return false; } }
  function lsGet(k) { try { return localStorage.getItem(lsKey(k)) || ''; } catch (e) { return ''; } }

  function withStore(mode, fn) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          var tn = db.transaction(STORE, mode);
          var store = tn.objectStore(STORE);
          var req = fn(store);
          tn.oncomplete = function () { resolve(req && req.result !== undefined ? req.result : null); };
          tn.onerror = function () { reject(tn.error || new Error('tx_error')); };
          tn.onabort = function () { reject(tn.error || new Error('tx_abort')); };
        } catch (e) { reject(e); }
      });
    });
  }

  /** 사진을 화면·저장용으로 줄인다 (기본 긴 변 1200px · JPEG 0.72) */
  function compressDataUrl(dataUrl, maxSide, quality) {
    return new Promise(function (resolve) {
      try {
        if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/') !== 0) { resolve(dataUrl || ''); return; }
        if (dataUrl.length < 120 * 1024) { resolve(dataUrl); return; }
        var img = new Image();
        img.onerror = function () { resolve(dataUrl); };
        img.onload = function () {
          try {
            var ms = Number(maxSide) || 1200;
            var w0 = img.naturalWidth || img.width || 1;
            var h0 = img.naturalHeight || img.height || 1;
            var sc = Math.min(1, ms / Math.max(w0, h0));
            var w = Math.max(1, Math.round(w0 * sc));
            var h = Math.max(1, Math.round(h0 * sc));
            var cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            var ctx = cv.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            var out = cv.toDataURL('image/jpeg', Number(quality) || 0.72);
            resolve(out && out.indexOf('data:image/') === 0 ? out : dataUrl);
          } catch (e) { resolve(dataUrl); }
        };
        img.src = dataUrl;
      } catch (e) { resolve(dataUrl || ''); }
    });
  }

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      try {
        var fr = new FileReader();
        fr.onerror = function () { reject(new Error('read_failed')); };
        fr.onload = function () { resolve(String(fr.result || '')); };
        fr.readAsDataURL(file);
      } catch (e) { reject(e); }
    });
  }

  function fileToReceipt(file) {
    return fileToDataUrl(file).then(function (d) { return compressDataUrl(d, 1200, 0.72); });
  }

  function init() {
    if (readyPromise) return readyPromise;
    readyPromise = openDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tn = db.transaction(STORE, 'readonly');
          var store = tn.objectStore(STORE);
          var req = store.getAllKeys ? store.getAllKeys() : null;
          if (!req) { resolve(); return; }
          req.onsuccess = function () {
            (req.result || []).forEach(function (k) { keysSet[String(k)] = 1; });
            resolve();
          };
          req.onerror = function () { resolve(); };
        } catch (e) { resolve(); }
      });
    }).catch(function () { dbFailed = true; }).then(function () {
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && k.indexOf(LS_PREFIX) === 0) keysSet[k.slice(LS_PREFIX.length)] = 1;
        }
      } catch (e) {}
      loaded = true;
      try { if (window.WooriAIApp && typeof window.WooriAIApp.render === 'function') window.WooriAIApp.render(); } catch (e) {}
      return true;
    });
    return readyPromise;
  }

  function has(key) {
    var k = String(key || '');
    if (!k) return false;
    return !!(keysSet[k] || lsHas(k));
  }

  function get(key) {
    var k = String(key || '');
    if (!k) return Promise.resolve('');
    if (memCache[k]) return Promise.resolve(memCache[k]);
    if (dbFailed) return Promise.resolve(lsGet(k));
    return withStore('readonly', function (store) { return store.get(k); }).then(function (val) {
      if (val) { memCache[k] = val; return val; }
      return lsGet(k);
    }).catch(function () { return lsGet(k); });
  }

  /** 사진을 tx(또는 할부 그룹) 키에 저장 */
  function attach(key, dataUrl) {
    var k = String(key || '');
    if (!k || !dataUrl) return Promise.resolve(false);
    memCache[k] = dataUrl;
    keysSet[k] = 1;
    return compressDataUrl(dataUrl, 1200, 0.72).then(function (small) {
      memCache[k] = small;
      if (dbFailed) {
        try { localStorage.setItem(lsKey(k), small); } catch (e) {}
        return true;
      }
      return withStore('readwrite', function (store) { return store.put(small, k); }).then(function () { return true; })
        .catch(function () {
          dbFailed = true;
          try { localStorage.setItem(lsKey(k), small); } catch (e) {}
          return true;
        });
    });
  }

  function remove(key) {
    var k = String(key || '');
    if (!k) return Promise.resolve(false);
    delete keysSet[k];
    delete memCache[k];
    try { localStorage.removeItem(lsKey(k)); } catch (e) {}
    if (dbFailed) return Promise.resolve(true);
    return withStore('readwrite', function (store) { return store.delete(k); }).then(function () { return true; }).catch(function () { return true; });
  }

  function keys() { return Object.keys(keysSet); }

  function injectStyle() {
    if ($id(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#receiptViewerBackdrop{z-index:480;}',
      '#receiptViewerBackdrop .rv-card{position:relative;margin:auto;width:min(560px,calc(100vw - 24px));max-height:calc(100vh - 48px);display:flex;flex-direction:column;gap:10px;background:#0f1115;border-radius:20px;padding:14px;box-shadow:0 24px 60px rgb(0 0 0 / .45);}',
      '#receiptViewerBackdrop .rv-head{display:flex;align-items:center;justify-content:space-between;gap:10px;color:#fff;font-size:13.5px;font-weight:800;}',
      '#receiptViewerBackdrop .rv-close{appearance:none;border:0;min-width:44px;min-height:44px;border-radius:999px;background:rgb(255 255 255 / .16);color:#fff;font-size:16px;font-weight:800;cursor:pointer;}',
      '#receiptViewerBackdrop .rv-imgwrap{flex:1 1 auto;min-height:0;overflow:auto;border-radius:14px;background:#1b1f27;display:flex;align-items:center;justify-content:center;}',
      '#receiptViewerBackdrop .rv-img{display:block;max-width:100%;height:auto;border-radius:12px;}',
      '#receiptViewerBackdrop .rv-empty{color:#cbd5e1;font-size:13px;padding:36px 12px;text-align:center;line-height:1.5;}',
      '#receiptViewerBackdrop .rv-cap{color:#cbd5e1;font-size:12px;font-weight:700;line-height:1.45;text-align:center;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureViewer() {
    injectStyle();
    var el = $id(VIEWER_ID);
    if (el) return el;
    el = document.createElement('div');
    el.id = VIEWER_ID;
    el.className = 'sheet-backdrop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '영수증 사진 보기');
    el.innerHTML =
      '<div class="rv-card">' +
        '<div class="rv-head"><span id="rvTitle">🧾 영수증 사진</span><button type="button" class="rv-close" id="rvCloseBtn" aria-label="닫기">✕</button></div>' +
        '<div class="rv-imgwrap" id="rvImgWrap"><div class="rv-empty">사진을 불러오는 중…</div></div>' +
        '<div class="rv-cap" id="rvCap"></div>' +
      '</div>';
    document.body.appendChild(el);
    el.addEventListener('click', function (ev) { if (ev.target === el) closeViewer(); });
    var cb = $id('rvCloseBtn');
    if (cb) cb.onclick = closeViewer;
    return el;
  }

  var viewerKey = '';

  function openViewer(key, caption) {
    var k = String(key || '');
    var el = ensureViewer();
    viewerKey = k;
    el.classList.add('open');
    var wrap = $id('rvImgWrap');
    var cap = $id('rvCap');
    var title = $id('rvTitle');
    if (title) title.textContent = '🧾 영수증 사진';
    if (cap) cap.textContent = caption || '';
    if (wrap) wrap.innerHTML = '<div class="rv-empty">사진을 불러오는 중…</div>';
    return get(k).then(function (dataUrl) {
      if (!wrap || viewerKey !== k) return false;
      if (!dataUrl) { wrap.innerHTML = '<div class="rv-empty">저장된 영수증 사진이 없어요.</div>'; return false; }
      wrap.innerHTML = '<img class="rv-img" id="rvImg" alt="영수증 사진" src="' + dataUrl + '">';
      return true;
    });
  }

  function closeViewer() {
    viewerKey = '';
    var el = $id(VIEWER_ID);
    if (el) el.classList.remove('open');
  }

  window.WooriReceipts = {
    version: '1.0.0',
    init: init,
    keyOf: receiptKeyOf,
    has: has,
    get: get,
    attach: attach,
    remove: remove,
    keys: keys,
    compress: compressDataUrl,
    fileToReceipt: fileToReceipt,
    openViewer: openViewer,
    closeViewer: closeViewer,
    isReady: function () { return loaded; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
