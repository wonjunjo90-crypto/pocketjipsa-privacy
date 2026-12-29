/* ============================================================
 * 포켓집사 — "🏠 우리집 공용 연결" Supabase 동기화 어댑터
 * ------------------------------------------------------------
 * - www/config.js 의 window.APP_CONFIG 를 읽어 동작합니다.
 *   (SUPABASE_URL / SUPABASE_ANON_KEY / QUOTES_FUNCTION_URL)
 *   값이 없으면 아무 것도 바꾸지 않고 "로컬 전용 모드"로 조용히 동작합니다.
 * - localStorage 의 모든 사용자 키(tx_, custom_, item_, asset_, ins_,
 *   fplan_, vplan_, ev_, pet_, car_, hub_tab_, subgrp_, f_, parent_, ...)를
 *   Supabase household_kv 테이블과 REST 로 동기화합니다.
 *   * 앱 안에서 일어난 setItem/removeItem 을 가로채 dirty 로 표시 → 밀어올림(push)
 *   * 4초마다(그리고 화면이 다시 보일 때, 상대방의 broadcast 가 올 때) 당겨옴(pull)
 *   * 양쪽 타임스탬프를 비교해 더 새로운 쪽만 반영, 서버 RPC(kv_put)도
 *     더 새로운 updated_at 일 때만 덮어씁니다.
 *   * 삭제는 v = null 인 행(무덤)으로 전파합니다.
 * - "🏠 우리집 공용 연결" 하단 알약 버튼과 모달을 추가합니다.
 *   가구 만들기(6자리 초대 코드) / 코드로 참여 / 초기 데이터 가져오기.
 * - fetch('api/quotes'), fetch('api/load') 를 QUOTES_FUNCTION_URL 로 연결합니다.
 *   (미설정·오프라인일 때는 503/실패 → 페이지가 기존 로컬 캐시로 조용히 동작)
 * ============================================================ */
(function () {
  'use strict';

  /* ------------------------------------------------------------------
   * 0. 저장소 원본 함수 보관 + 설정 자리
   * ------------------------------------------------------------------ */
  var LS = window.localStorage;
  var rawSet = Storage.prototype.setItem;
  var rawGet = Storage.prototype.getItem;
  var rawRemove = Storage.prototype.removeItem;
  var rawClear = Storage.prototype.clear;
  var nativeFetch = (typeof window.fetch === 'function') ? window.fetch.bind(window) : null;

  var POLL_DEFAULT = 4000;
  var META_KEY = '__sync_meta';       // { k: epoch ms } 마지막으로 알고 있는 타임스탬프
  var DIRTY_KEY = '__sync_dirty';     // { k: epoch ms } 아직 서버에 못 올린 로컬 변경
  var LAST_PULL_KEY = '__sync_last_pull';
  var DEVICE_KEY = '__sync_device';
  var HCODE_KEY = 'household_code';
  var HID_KEY = 'household_id';
  var HNAME_KEY = 'household_name';

  var EXCLUDE_KEYS = {
    household_code: 1,
    household_id: 1,
    household_name: 1,
    asset_market_cache: 1,
    asset_unlocked: 1,
    // AI 크레딧·일일 사용량은 기기(디바이스)별 한도이므로 가구 동기화에서 제외한다.
    ai_credit_balance: 1,
    ai_credit_trial_granted: 1,
    ai_credit_trial_balance: 1,
    ai_credit_trial_device: 1,
    ai_credit_trial_sync: 1,
    ai_device_id: 1,
    ai_device_id_source: 1,
    ai_daily_usage: 1,
    // 알림 자동 기입 설정과 기기별 중복 방지 기록은 이 기기에서만 쓰므로 동기화하지 않는다.
    notif_auto_enabled: 1,
    notif_ledger_seen_v1: 1,
    // 🔔 알림 자동 기입 방식(바로/확인 후)·확인 대기함·최근 자동 기입은 이 기기의 알림함 상태라 동기화하지 않는다.
    //    (차단 규칙 ignore_notif 는 ai_rule_* 학습 규칙으로 가구에 동기화된다.)
    notif_auto_mode_v1: 1,
    notif_pending_review_v1: 1,
    notif_recent_auto_v1: 1,
    // 🔔 폰 로컬 푸시 알림의 오늘 확인(ack)·예약 상태·재고 알림 끄기 사본은 기기별 상태라 동기화하지 않는다.
    // (실제 항목 데이터의 restockMute 는 항목 JSON 에 함께 저장되어 동기화된다.)
    pocketjipsa_notif_ack_v1: 1,
    pocketjipsa_notif_sched_v1: 1,
    pocketjipsa_restock_mute_v1: 1,
    // 🔦 스포트라이트 투어 완료 여부·자격 플래그는 기기별 1회 안내 상태라 동기화하지 않는다.
    pocketjipsa_spotlight_tour_done_v1: 1,
    pocketjipsa_tab_tour_done_v1: 1,
    pocketjipsa_tab_tour_eligible: 1,
    // 🤝 익명 가게 카테고리 사전의 동의(Opt-in) 여부·캐시·대기열·갱신 시각은 '이 기기'의 선택·기기별 상태다.
    //    가구 동기화로 다른 구성원 기기에 동의가 번지거나(동의하지 않은 기기에서 전송) 가구 내역이 섞이면 안 된다.
    community_dict_optin: 1,
    community_dict_cache: 1,
    community_dict_queue: 1,
    community_dict_last_pull: 1
  };

  function lsGet(k) { try { return rawGet.call(LS, k); } catch (e) { return null; } }
  function lsSet(k, v) { try { rawSet.call(LS, k, String(v)); } catch (e) {} }
  function lsRemove(k) { try { rawRemove.call(LS, k); } catch (e) {} }

  function readJson(key, def) {
    try {
      var raw = lsGet(key);
      if (!raw) return def;
      var o = JSON.parse(raw);
      return (o && typeof o === 'object') ? o : def;
    } catch (e) { return def; }
  }
  function writeJson(key, obj) { lsSet(key, JSON.stringify(obj || {})); }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function isSyncable(k) {
    if (!k || typeof k !== 'string') return false;
    if (EXCLUDE_KEYS[k]) return false;
    if (k.indexOf('__sync_') === 0) return false;
    if (k.indexOf('pocketjipsa_notif_') === 0) return false;
    if (k.indexOf('pocketjipsa_restock_mute_') === 0) return false;
    // 🕒 중복 재알림 방지 쿨타임 기록(notif_cooldown_{notifKey})은 이 기기에서만 쓰므로 동기화하지 않는다.
    if (k.indexOf('notif_cooldown_') === 0) return false;
    return true;
  }

  function listLocalKeys() {
    var out = [];
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (isSyncable(k)) out.push(k);
      }
    } catch (e) {}
    return out;
  }

  /* ------------------------------------------------------------------
   * 1. 설정 · 상태
   * ------------------------------------------------------------------ */
  var CFG = { url: '', key: '', quotes: '', poll: POLL_DEFAULT, configured: false };
  var hcode = '', hid = '', hname = '';
  var meta = {};
  var dirty = {};
  var suppress = false;
  var pushing = false, pulling = false;
  var pushTimer = null, pullTimer = null, pollTimer = null, reloadTimer = null;
  var status = 'local';       // local | ok | syncing | error
  var lastError = '';
  var lastSyncAt = 0;
  var justCreatedCode = '';

  function readConfig() {
    var c = window.APP_CONFIG || {};
    CFG = {
      url: String(c.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
      key: String(c.SUPABASE_ANON_KEY || '').trim(),
      quotes: String(c.QUOTES_FUNCTION_URL || '').trim(),
      poll: Math.max(1500, Number(c.SYNC_POLL_MS) || POLL_DEFAULT),
      configured: false
    };
    CFG.configured = /^https?:\/\/[^\s]+$/i.test(CFG.url) && CFG.key.length > 20;
  }

  function isReady() { return !!(CFG.configured && hid); }

  function loadMeta() {
    meta = readJson(META_KEY, {});
    dirty = readJson(DIRTY_KEY, {});
  }
  function saveMeta() { writeJson(META_KEY, meta); }
  function saveDirty() { writeJson(DIRTY_KEY, dirty); }

  function tsToMs(t) {
    if (typeof t === 'number') return t;
    if (!t) return 0;
    var n = Date.parse(String(t));
    return isNaN(n) ? 0 : n;
  }
  function msToIso(ms) { return new Date(ms || Date.now()).toISOString(); }

  function fmtClock(ms) {
    if (!ms) return '—';
    try {
      var d = new Date(ms);
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    } catch (e) { return '—'; }
  }

  function setStatus(s) {
    status = s;
    if (s === 'ok') lastSyncAt = Date.now();
    updatePill();
  }

  /* ------------------------------------------------------------------
   * 2. localStorage 가로채기 — 앱이 저장할 때마다 dirty 로 기록
   * ------------------------------------------------------------------ */
  function onLocalChange(k, ms) {
    meta[k] = ms;
    dirty[k] = ms;
    saveMeta();
    saveDirty();
    schedulePush();
  }

  Storage.prototype.setItem = function (k, v) {
    var val = String(v);
    var prev = null;
    try { prev = rawGet.call(this, k); } catch (e) {}
    rawSet.call(this, k, val);
    if (this === LS && !suppress && isSyncable(k) && prev !== val) onLocalChange(k, Date.now());
  };

  Storage.prototype.removeItem = function (k) {
    var had = false;
    try { had = rawGet.call(this, k) !== null; } catch (e) {}
    rawRemove.call(this, k);
    if (this === LS && !suppress && isSyncable(k) && had) onLocalChange(k, Date.now());
  };

  Storage.prototype.clear = function () {
    if (this === LS && !suppress) {
      var keys = [];
      try { for (var i = 0; i < LS.length; i++) keys.push(LS.key(i)); } catch (e) {}
      rawClear.call(this);
      var now = Date.now();
      for (var j = 0; j < keys.length; j++) {
        if (isSyncable(keys[j])) onLocalChange(keys[j], now);
      }
      return;
    }
    rawClear.call(this);
  };

  /* ------------------------------------------------------------------
   * 3. Supabase REST 통신
   * ------------------------------------------------------------------ */
  function sbFetch(path, opts) {
    opts = opts || {};
    var headers = {};
    var src = opts.headers || {};
    for (var k in src) {
      if (Object.prototype.hasOwnProperty.call(src, k)) headers[k] = src[k];
    }
    headers.apikey = CFG.key;
    headers.Authorization = 'Bearer ' + CFG.key;
    if (opts.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    var o = { method: opts.method || 'GET', headers: headers };
    if (opts.body !== undefined) o.body = opts.body;
    return nativeFetch(CFG.url + path, o);
  }

  /* 3-1. 밀어올리기 — RPC kv_put 이 "더 새로운 updated_at 일 때만" 덮어쓴다 */
  function schedulePush(delay) {
    if (!isReady() || pushTimer) return;
    pushTimer = setTimeout(function () { pushTimer = null; pushDirty(); }, delay == null ? 700 : delay);
  }

  function pushDirty() {
    if (!isReady() || pushing || !nativeFetch) return Promise.resolve(false);
    var keys = Object.keys(dirty);
    if (!keys.length) return Promise.resolve(true);
    var batch = keys.slice(0, 200);
    var rows = [];
    var sent = {};
    for (var i = 0; i < batch.length; i++) {
      var k = batch[i];
      sent[k] = dirty[k];
      rows.push({ k: k, v: lsGet(k), updated_at: msToIso(dirty[k]) });
    }
    pushing = true;
    setStatus('syncing');
    return sbFetch('/rest/v1/rpc/kv_put', {
      method: 'POST',
      headers: { 'x-household-id': hid },
      body: JSON.stringify({ p_rows: rows })
    }).then(function (res) {
      if (!res.ok) throw new Error('kv_put ' + res.status);
      for (var j = 0; j < batch.length; j++) {
        var kk = batch[j];
        if (dirty[kk] === sent[kk]) {
          delete dirty[kk];
          if (!(meta[kk] > sent[kk])) meta[kk] = sent[kk];
        }
      }
      saveMeta();
      saveDirty();
      setStatus('ok');
      broadcastChange();
      return true;
    }).catch(function (err) {
      lastError = String((err && err.message) || err || 'push failed');
      setStatus('error');
      if (Object.keys(dirty).length) schedulePush(5000);
      return false;
    }).then(function (ok) {
      pushing = false;
      if (ok && Object.keys(dirty).length) schedulePush(500);
      return ok;
    });
  }

  /* 3-2. 당겨오기 — 타임스탬프가 더 새로운 행만 로컬에 반영 */
  function schedulePull(delay) {
    if (pullTimer) return;
    pullTimer = setTimeout(function () { pullTimer = null; pull(); }, delay == null ? 300 : delay);
  }

  function pull(opts) {
    if (!isReady() || pulling || !nativeFetch) return Promise.resolve(false);
    const manual = !!(opts && opts.manual);
    pulling = true;
    // 🔄 배경 4초 pull 은 이미 연결(ok) 상태면 '동기화 중…'으로 깜빡이지 않고 🟢 연결됨을 유지한다.
    //    실제로 올릴 변경이 있을 때(pushDirty) · 수동 동기화(manual) · 초기 연결(ok 전)에만 syncing 표시.
    if (manual || status !== 'ok') setStatus('syncing');
    return sbFetch('/rest/v1/household_kv?select=k,v,updated_at', {
      headers: { 'x-household-id': hid }
    }).then(function (res) {
      if (!res.ok) throw new Error('pull ' + res.status);
      return res.json();
    }).then(function (rows) {
      if (!rows || !rows.length) {
        lsSet(LAST_PULL_KEY, msToIso(Date.now()));
        if (!pushing) setStatus('ok');
        return true;
      }
      var changed = false;
      var remoteFills = [];   // 🧊 가족이 새로 채운 냉장고·팬트리 재료만 알림 후보 (가계부는 절대 알리지 않는다)
      suppress = true;
      try {
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (!r || !isSyncable(r.k)) continue;
          var rt = tsToMs(r.updated_at);
          if (!rt) continue;
          var localTs = Math.max(meta[r.k] || 0, dirty[r.k] || 0);
          if (rt <= localTs) continue;
          var cur = lsGet(r.k);
          var next = (r.v === null || r.v === undefined) ? null : String(r.v);
          if (next === null) {
            if (cur !== null) { lsRemove(r.k); changed = true; }
          } else if (cur !== next) {
            lsSet(r.k, next);
            changed = true;
            try {
              if (cur === null && /^(custom_|item_|pantry_item_)/.test(r.k)) {
                var fo = JSON.parse(next);
                if (fo && !fo.deleted && fo.name) remoteFills.push({ name: String(fo.name).replace(/\s*\(\d+\/\d+\)\s*$/, '').trim(), where: r.k.indexOf('pantry_item_') === 0 ? 'pantry' : 'fridge' });
              }
            } catch (eFl) {}
          }
          meta[r.k] = rt;
          if (dirty[r.k] && dirty[r.k] <= rt) delete dirty[r.k];
        }
      } finally {
        suppress = false;
      }
      saveMeta();
      saveDirty();
      lsSet(LAST_PULL_KEY, msToIso(Date.now()));
      if (!pushing) setStatus('ok');
      if (remoteFills.length) {
        try { if (window.WooriGamjaFab && typeof WooriGamjaFab.familyFillNotice === 'function') WooriGamjaFab.familyFillNotice(remoteFills); } catch (eFn) {}
      }
      if (changed) scheduleReload(false);
      return true;
    }).catch(function (err) {
      lastError = String((err && err.message) || err || 'pull failed');
      if (!pushing) setStatus('error');
      return false;
    }).then(function (ok) {
      pulling = false;
      return ok;
    });
  }

  function tick() {
    if (!isReady()) return;
    if (Object.keys(dirty).length) pushDirty();
    pull();
  }

  function scheduleReload(force) {
    if (reloadTimer) return;
    reloadTimer = setTimeout(function () {
      reloadTimer = null;
      if (!force) {
        var last = 0;
        try { last = Number(sessionStorage.getItem('__sync_reload_at') || 0); } catch (e) {}
        if (Date.now() - last < 6000) return;   // 안전장치: 연속 새로고침 방지
      }
      try { sessionStorage.setItem('__sync_reload_at', String(Date.now())); } catch (e) {}
      try { window.location.reload(); } catch (e) {}
    }, 600);
  }

  /* ------------------------------------------------------------------
   * 4. Supabase Realtime (Broadcast) — "바뀌었다"는 신호만 주고받고
   *    실제 데이터는 REST 로 당겨옵니다. 실패해도 폴링이 계속 동작합니다.
   * ------------------------------------------------------------------ */
  var ws = null, wsTopic = '', wsRef = 0, wsHeart = null, wsRetry = 0, wsRetryTimer = null;

  function deviceId() {
    var d = lsGet(DEVICE_KEY);
    if (!d) {
      d = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      lsSet(DEVICE_KEY, d);
    }
    return d;
  }

  function wsSend(obj) {
    try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); } catch (e) {}
  }

  function closeRealtime() {
    if (wsRetryTimer) { clearTimeout(wsRetryTimer); wsRetryTimer = null; }
    if (wsHeart) { clearInterval(wsHeart); wsHeart = null; }
    if (ws) {
      try { ws.onclose = null; ws.close(); } catch (e) {}
      ws = null;
    }
  }

  function connectRealtime() {
    if (!isReady() || typeof WebSocket === 'undefined') return;
    closeRealtime();
    var base = CFG.url.replace(/^http/i, 'ws');
    var url = base + '/realtime/v1/websocket?apikey=' + encodeURIComponent(CFG.key) + '&vsn=1.0.0';
    try { ws = new WebSocket(url); } catch (e) { ws = null; return; }
    wsTopic = 'realtime:household-' + hid;
    ws.onopen = function () {
      wsSend({
        topic: wsTopic,
        event: 'phx_join',
        payload: {
          config: { broadcast: { self: false, ack: false }, presence: { key: '' }, private: false },
          access_token: CFG.key
        },
        ref: String(++wsRef)
      });
      wsHeart = setInterval(function () {
        if (document.visibilityState === 'hidden') return;      // 🔋 백그라운드에서는 하트비트 정지
        wsSend({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++wsRef) });
      }, 25000);
    };
    ws.onmessage = function (ev) {
      var msg = null;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg) return;
      if (msg.event === 'phx_reply' && msg.payload && msg.payload.status === 'ok') wsRetry = 0;
      if (msg.event === 'broadcast' && msg.topic === wsTopic) {
        var p = msg.payload || {};
        if (p.event === 'kv_changed' && p.payload && p.payload.from !== deviceId()) schedulePull(250);
      }
    };
    ws.onerror = function () {};
    ws.onclose = function () {
      if (wsHeart) { clearInterval(wsHeart); wsHeart = null; }
      ws = null;
      if (!isReady()) return;
      wsRetry++;
      if (wsRetry <= 6) wsRetryTimer = setTimeout(connectRealtime, Math.min(60000, 5000 * wsRetry));
    };
  }

  function broadcastChange() {
    if (!ws || ws.readyState !== 1) return;
    wsSend({
      topic: wsTopic,
      event: 'broadcast',
      payload: { type: 'broadcast', event: 'kv_changed', payload: { from: deviceId(), t: Date.now() } },
      ref: String(++wsRef)
    });
  }

  /* ------------------------------------------------------------------
   * 5. 가구 만들기 / 코드로 참여 / 연결 해제
   * ------------------------------------------------------------------ */
  var CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  // 0·O·1·I·L 제외

  function randInt(max) {
    try {
      if (window.crypto && window.crypto.getRandomValues) {
        var a = new Uint32Array(1);
        window.crypto.getRandomValues(a);
        return a[0] % max;
      }
    } catch (e) {}
    return Math.floor(Math.random() * max);
  }

  function genCode() {
    var out = '';
    for (var i = 0; i < 6; i++) out += CODE_CHARS.charAt(randInt(CODE_CHARS.length));
    return out;
  }

  function normalizeCode(s) {
    return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }

  function setHousehold(code, id, name) {
    lsSet(HCODE_KEY, code);
    lsSet(HID_KEY, id);
    lsSet(HNAME_KEY, name || '우리집');
    hcode = code; hid = id; hname = name || '우리집';
  }

  function clearHousehold() {
    lsRemove(HCODE_KEY);
    lsRemove(HID_KEY);
    lsRemove(HNAME_KEY);
    hcode = ''; hid = ''; hname = '';
    stopTimers();
    closeRealtime();
    setStatus('local');
  }

  function readRpcText(res, label) {
    return res.text().then(function (t) {
      throw new Error(label + ' ' + res.status + (t ? ' ' + t.slice(0, 120) : ''));
    });
  }

  function createHousehold() {
    if (!CFG.configured) return Promise.reject(new Error('supabase_unconfigured'));
    var code = genCode();

    function attempt(retry) {
      return sbFetch('/rest/v1/rpc/create_household', {
        method: 'POST',
        body: JSON.stringify({ p_code: code, p_name: '우리집' })
      }).then(function (res) {
        if (!res.ok) return readRpcText(res, 'create_household');
        return res.json();
      }).catch(function (err) {
        // 초대 코드가 우연히 겹치면(409/23505) 새 코드로 다시
        var msg = String((err && err.message) || '');
        if (retry > 0 && /409|23505|duplicate/i.test(msg)) {
          code = genCode();
          return attempt(retry - 1);
        }
        throw err;
      });
    }

    return attempt(3).then(function (id) {
      if (!id || typeof id !== 'string') throw new Error('create_household: no id');
      setHousehold(code, id, '우리집');
      // 이 폰의 데이터가 가구의 첫 데이터가 된다
      var now = Date.now();
      var keys = listLocalKeys();
      for (var i = 0; i < keys.length; i++) {
        meta[keys[i]] = now;
        dirty[keys[i]] = now;
      }
      saveMeta();
      saveDirty();
      startTimers();
      justCreatedCode = code;
      return pushDirty().then(function () { return pull(); }).then(function () {
        connectRealtime();
        updatePill();
        return { code: code, id: id };
      });
    });
  }

  function joinHousehold(rawCode) {
    if (!CFG.configured) return Promise.reject(new Error('supabase_unconfigured'));
    var code = normalizeCode(rawCode);
    if (code.length !== 6) return Promise.reject(new Error('invalid_code'));
    return sbFetch('/rest/v1/rpc/join_household', {
      method: 'POST',
      body: JSON.stringify({ p_code: code })
    }).then(function (res) {
      if (!res.ok) return readRpcText(res, 'join_household');
      return res.json();
    }).then(function (rows) {
      var row = Array.isArray(rows) ? rows[0] : (rows && rows.id ? rows : null);
      if (!row || !row.id) throw new Error('not_found');
      setHousehold(code, row.id, row.name || '우리집');
      meta = {}; dirty = {};
      saveMeta(); saveDirty();
      startTimers();
      // 1) 가구의 기존 데이터를 먼저 받는다  2) 가구에 없는 이 폰의 항목만 올린다
      return pull().then(function () {
        var now = Date.now();
        var keys = listLocalKeys();
        for (var i = 0; i < keys.length; i++) {
          if (meta[keys[i]]) continue;
          meta[keys[i]] = now;
          dirty[keys[i]] = now;
        }
        saveMeta();
        saveDirty();
        return pushDirty();
      }).then(function () {
        connectRealtime();
        updatePill();
        return { code: code, id: row.id, name: row.name || '우리집' };
      });
    });
  }

  function resolveHousehold() {
    // household_code 만 있고 household_id 가 없을 때(수동 설정 등) 코드로 다시 찾는다
    if (!CFG.configured || !hcode) return Promise.resolve(null);
    return sbFetch('/rest/v1/rpc/join_household', {
      method: 'POST',
      body: JSON.stringify({ p_code: hcode })
    }).then(function (res) {
      if (!res.ok) throw new Error('join_household ' + res.status);
      return res.json();
    }).then(function (rows) {
      var row = Array.isArray(rows) ? rows[0] : (rows && rows.id ? rows : null);
      if (row && row.id) {
        lsSet(HID_KEY, row.id);
        hid = row.id;
        if (row.name) { lsSet(HNAME_KEY, row.name); hname = row.name; }
      }
      return row || null;
    }).catch(function () { return null; });
  }

  /* ------------------------------------------------------------------
   * 6. 초기 데이터 가져오기 (private-seed-data.json / seed-data.json)
   *    형식: { values: { k: "문자열" } } 또는 mini-app state get 전체 응답
   * ------------------------------------------------------------------ */
  function extractValues(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (obj.values && typeof obj.values === 'object') return obj.values;
    if (obj.data && obj.data.values && typeof obj.data.values === 'object') return obj.data.values;
    return null;
  }

  function applySeedValues(values, opts) {
    if (!values || typeof values !== 'object') return 0;
    var now = Date.now(), n = 0;
    var queue = !opts || opts.queue !== false;
    suppress = true;
    try {
      for (var k in values) {
        if (!Object.prototype.hasOwnProperty.call(values, k)) continue;
        if (!isSyncable(k)) continue;
        var v = values[k];
        if (typeof v !== 'string') {
          try { v = JSON.stringify(v); } catch (e) { continue; }
        }
        if (v == null) continue;
        if (lsGet(k) !== v) { lsSet(k, v); n++; }
        meta[k] = now;
        if (isReady() && queue) dirty[k] = now;
      }
    } finally {
      suppress = false;
    }
    saveMeta();
    saveDirty();
    return n;
  }

  function importJsonText(text) {
    var j = JSON.parse(text);
    var vals = extractValues(j);
    if (!vals) throw new Error('invalid_seed_format');
    var n = applySeedValues(vals, { queue: true });
    detectPeopleNames(vals);
    if (isReady()) schedulePush(300);
    return n;
  }

  /* 백업 파일에 두 사람 이름(people_names)이 없으면 기록에서 찾아 넣는다.
     (기본 이름 '나'/'배우자'로 쓰던 기록이 백업의 이름을 따라가게) */
  function detectPeopleNames(values) {
    if (!values || typeof values !== 'object') return;
    if (values.people_names) return;
    var counts = {};
    function add(v) {
      if (!v || typeof v !== 'string' || v === '공통') return;
      counts[v] = (counts[v] || 0) + 1;
    }
    for (var k in values) {
      if (!Object.prototype.hasOwnProperty.call(values, k)) continue;
      var isTx = k.indexOf('tx_') === 0;
      var isIns = k.indexOf('ins_') === 0;
      if (!isTx && !isIns) continue;
      try {
        var o = JSON.parse(values[k]);
        if (o && !o.deleted) add(isIns ? o.owner : o.who);
      } catch (e) {}
    }
    var names = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    if (names.length >= 1) lsSet('people_names', JSON.stringify(names.slice(0, 12)));
  }

  /* 현재 이 폰의 모든 기록을 JSON 스냅샷 하나로 만든다 */
  function buildBackup() {
    var values = {};
    var keys = listLocalKeys();
    for (var i = 0; i < keys.length; i++) values[keys[i]] = lsGet(keys[i]);
    return {
      format: 'woori-home-seed-v1',
      app: 'woori-home-app',
      exported_at: new Date().toISOString(),
      note: '포켓집사 백업 파일. 개인 정보가 들어 있으니 공유하지 마세요. 앱의 🏠 우리집 공용 연결 → 📂 백업 파일 가져오기로 불러옵니다.',
      values: values
    };
  }

  function backupFileName() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return 'woori-home-backup-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
  }

  function anchorDownload(text, fname) {
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fname;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try { document.body.removeChild(a); } catch (e) {}
        try { URL.revokeObjectURL(url); } catch (e) {}
      }, 1500);
      return true;
    } catch (e) { return false; }
  }

  /* 백업 내보내기: Capacitor Filesystem(있으면 Documents 폴더) → 없으면 브라우저 다운로드 */
  function exportBackup() {
    var text = JSON.stringify(buildBackup(), null, 2);
    var fname = backupFileName();
    var FS = null;
    try { FS = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem; } catch (e) {}
    if (FS && typeof FS.writeFile === 'function') {
      return FS.writeFile({ path: fname, data: text, directory: 'DOCUMENTS', encoding: 'utf8' }).then(function (res) {
        var where = '문서(Documents) 폴더';
        return { ok: true, method: 'filesystem', name: fname, uri: (res && res.uri) || '', message: '💾 백업 파일을 ' + where + '에 저장했어요: ' + fname };
      }).catch(function () {
        if (anchorDownload(text, fname)) {
          return { ok: true, method: 'download', name: fname, message: '💾 백업 파일을 내려받았어요: ' + fname };
        }
        return { ok: false, message: '백업 파일을 저장하지 못했어요.' };
      });
    }
    if (anchorDownload(text, fname)) {
      return Promise.resolve({ ok: true, method: 'download', name: fname, message: '💾 백업 파일을 내려받았어요: ' + fname });
    }
    return Promise.resolve({ ok: false, message: '이 환경에서는 파일 저장을 지원하지 않아요.' });
  }

  function tryAutoSeed() {
    if (isReady() || listLocalKeys().length || !nativeFetch) return Promise.resolve(false);
    return nativeFetch('seed-data.json', { cache: 'no-store' }).then(function (res) {
      if (!res.ok) return false;
      return res.json().then(function (j) {
        var vals = extractValues(j);
        var n = applySeedValues(vals, { queue: false });
        if (n > 0) { scheduleReload(false); return true; }
        return false;
      });
    }).catch(function () { return false; });
  }

  /* ------------------------------------------------------------------
   * 7. fetch 라우팅 — api/quotes, api/load → QUOTES_FUNCTION_URL
   * ------------------------------------------------------------------ */
  function quotePath(url) {
    var u = String(url || '');
    if (/(^|\/)api\/quotes(\?|$)/.test(u)) return 'quotes';
    if (/(^|\/)api\/load(\?|$)/.test(u)) return 'load';
    return '';
  }

  function installFetch() {
    if (!nativeFetch) return;
    window.fetch = function (input, init) {
      var url = (typeof input === 'string') ? input : ((input && input.url) || '');
      var qp = quotePath(url);
      if (!qp) return nativeFetch(input, init);
      if (!CFG.quotes) {
        return Promise.resolve(new Response(JSON.stringify({ error: 'quotes_unconfigured' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        }));
      }
      var opts = {};
      var key;
      if (init) for (key in init) if (Object.prototype.hasOwnProperty.call(init, key)) opts[key] = init[key];
      var hdr = {};
      var src = opts.headers;
      if (src) {
        if (typeof src.forEach === 'function' && typeof src.get === 'function') {
          src.forEach(function (v, k) { hdr[k] = v; });
        } else {
          for (var hk in src) if (Object.prototype.hasOwnProperty.call(src, hk)) hdr[hk] = src[hk];
        }
      }
      hdr.apikey = CFG.key;
      hdr.Authorization = 'Bearer ' + CFG.key;
      if (!hdr['Content-Type']) hdr['Content-Type'] = 'application/json';
      opts.headers = hdr;
      if (qp === 'load' && (!opts.method || String(opts.method).toUpperCase() === 'GET')) {
        opts.method = 'GET';
        delete opts.body;
      }
      return nativeFetch(CFG.quotes, opts);
    };
  }

  /* ------------------------------------------------------------------
   * 8. UI — 가계부 상단 헤더의 작은 공유 배지 + 모달
   * ------------------------------------------------------------------ */
  var STYLE_ID = 'houseSyncStyle';

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      '.house-sync-pill{appearance:none;display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 10px;border:1px solid rgb(255 255 255 / .26);border-radius:999px;background:rgb(255 255 255 / .10);color:rgb(255 255 255 / .88);font-family:inherit;font-size:11.5px;font-weight:700;line-height:1;cursor:pointer;white-space:nowrap;flex:0 0 auto;max-width:calc(100vw - 24px);-webkit-tap-highlight-color:transparent;}',
      '.house-sync-pill:active{transform:scale(.96);}',
      '.house-sync-dot{width:7px;height:7px;border-radius:999px;background:rgb(255 255 255 / .45);flex:0 0 auto;}',
      '.house-sync-dot.ok{background:#22C55E;box-shadow:0 0 0 2px rgb(34 197 94 / .22);}',
      '.house-sync-dot.syncing{background:#F59E0B;}',
      '.house-sync-dot.error{background:#EF4444;}',
      '@media (max-width:420px){.house-sync-pill{height:30px;padding:0 9px;font-size:11px;gap:4px;}.house-sync-dot{width:6px;height:6px;}}',
      '.house-sync-box{display:flex;flex-direction:column;gap:6px;}',
      '.house-sync-lead{font-size:15px;font-weight:700;line-height:1.4;}',
      '.house-sync-sub{font-size:12.5px;color:var(--quiet);line-height:1.55;}',
      '.house-sync-steps{margin:2px 0 0;padding-left:18px;font-size:12.5px;color:var(--quiet);line-height:1.6;}',
      '.house-sync-steps code,.house-sync-sub code{font-size:12px;background:var(--fill);padding:1px 5px;border-radius:6px;color:var(--text);}',
      '.house-sync-or{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--faint);}',
      '.house-sync-or:before,.house-sync-or:after{content:"";flex:1;height:1px;background:var(--fill);}',
      '.house-sync-code{font-size:34px;font-weight:800;letter-spacing:.22em;padding:14px 0 6px;color:var(--text);font-variant-numeric:tabular-nums;}',
      '.house-sync-row{display:flex;justify-content:space-between;align-items:center;font-size:13.5px;color:var(--quiet);padding:5px 0;}',
      '.house-sync-row b{color:var(--text);font-weight:700;}',
      '.house-sync-sep{height:1px;background:var(--fill);margin:2px 0;}',
      '.house-sync-msg{font-size:13px;line-height:1.5;padding:10px 12px;border-radius:12px;background:var(--fill);color:var(--text);}',
      '.house-sync-msg.error{color:var(--red);}',
      '.house-sync-msg.ok{color:var(--green);}'
    ].join('\n');
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = css;
    document.head.appendChild(st);
  }

  var pillEl = null, backdropEl = null, fileEl = null, leaveArmed = false;

  function buildUI() {
    injectStyle();
    pillEl = document.createElement('button');
    pillEl.type = 'button';
    pillEl.id = 'houseSyncPill';
    pillEl.className = 'house-sync-pill';
    pillEl.setAttribute('aria-label', '우리집 공용 연결');
    pillEl.innerHTML = '<span class="house-sync-dot" id="houseSyncPillDot"></span><span id="houseSyncPillText"></span>';
    pillEl.addEventListener('click', function () { openModal(); });
    // 🏠 상단 헤더 배치: 가계부 히어로 상단의 [2026년 12월]·[❓ 사용법] 옆의 작은 공유 배지로 이동
    var headerRow = document.querySelector('#hubLedger .hero-top');
    var helpBtn = document.getElementById('spotlightTourHelpBtn');
    if (headerRow && helpBtn && helpBtn.parentNode === headerRow) {
      headerRow.insertBefore(pillEl, helpBtn);
    } else if (headerRow) {
      headerRow.appendChild(pillEl);
    } else {
      document.body.appendChild(pillEl);
    }

    backdropEl = document.createElement('div');
    backdropEl.className = 'sheet-backdrop';
    backdropEl.id = 'houseSyncBackdrop';
    backdropEl.innerHTML = '<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="houseSyncTitle"><div id="houseSyncBody" style="display:flex;flex-direction:column;gap:12px;"></div></div>';
    backdropEl.addEventListener('click', function (ev) {
      if (ev.target === backdropEl) closeModal();
    });
    document.body.appendChild(backdropEl);

    fileEl = document.createElement('input');
    fileEl.type = 'file';
    fileEl.id = 'houseSyncFile';
    fileEl.accept = '.json,application/json';
    fileEl.style.display = 'none';
    fileEl.addEventListener('change', onFileChosen);
    document.body.appendChild(fileEl);
  }

  function updatePill() {
    if (!pillEl) return;
    var dot = document.getElementById('houseSyncPillDot');
    var txt = document.getElementById('houseSyncPillText');
    var label = '🏠 공유', cls = 'house-sync-dot';
    if (!CFG.configured) {
      label = '🏠 공유'; cls = 'house-sync-dot';
    } else if (!hid) {
      label = '🏠 공유'; cls = 'house-sync-dot';
    } else if (status === 'syncing') {
      label = '🏠 동기화 중…'; cls = 'house-sync-dot syncing';
    } else if (status === 'error') {
      label = '🏠 오류 · 재시도'; cls = 'house-sync-dot error';
    } else {
      label = '🏠 연결됨'; cls = 'house-sync-dot ok';
    }
    if (dot) dot.className = cls;
    if (txt) txt.textContent = label;
  }

  function stateLabel() {
    if (status === 'syncing') return '동기화 중…';
    if (status === 'error') return '오류 (' + (lastError || '연결 확인 필요') + ')';
    return '연결됨';
  }

  function copyText(text, cb) {
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) {}
        document.body.removeChild(ta);
        cb(ok);
      } catch (e) { cb(false); }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { cb(true); }, fallback);
        return;
      }
    } catch (e) {}
    fallback();
  }

  /* ------------------------------------------------------------------
   * 📤 초대 링크 (?join=방코드) — 아이폰 사파리에서 열면 원탭 자동 연결
   * ------------------------------------------------------------------ */
  var INVITE_BASE = {
    personal: 'https://wonjunjo90-crypto.github.io/pocketjipsa-privacy/p/ibdmizhdrcq/',
    store: 'https://wonjunjo90-crypto.github.io/pocketjipsa-privacy/p/pocketjipsa/'
  };
  function editionOf() { try { var c = window.APP_CONFIG || {}; return (c.EDITION === 'personal' || c.AI_UNLIMITED === true) ? 'personal' : 'store'; } catch (e) { return 'store'; } }
  function inviteUrl(code) {
    var c = normalizeCode(code || hcode || '');
    if (!c) return '';
    return INVITE_BASE[editionOf()] + '?join=' + c;
  }
  function inviteText(code) {
    var c = normalizeCode(code || hcode || '');
    return '🏠 포켓집사 공용 가계부 초대\n초대 코드: ' + c + '\n아래 링크를 열면 공용 방(' + c + ')에 바로 연결돼요.\n' + inviteUrl(c);
  }
  function shareInvite(code) {
    var c = normalizeCode(code || hcode || '');
    if (!c) return;
    var url = inviteUrl(c), txt = inviteText(c);
    try {
      if (navigator.share) {
        navigator.share({ title: '포켓집사 공용 가계부 초대', text: txt, url: url }).then(function () { showMsg('초대 링크를 보냈어요: ' + url, 'ok'); }).catch(function () { copyText(url, function (ok) { showMsg(ok ? ('초대 링크를 복사했어요: ' + url) : ('초대 링크: ' + url), ok ? 'ok' : ''); }); });
        return;
      }
    } catch (e) {}
    copyText(url, function (ok) { showMsg(ok ? ('초대 링크를 복사했어요: ' + url) : ('초대 링크: ' + url), ok ? 'ok' : ''); });
  }
  function showJoinBanner(code) {
    try {
      var old = document.getElementById('houseJoinDoneBanner');
      if (old) old.remove();
      var b = document.createElement('div');
      b.id = 'houseJoinDoneBanner';
      b.setAttribute('role', 'status');
      b.innerHTML = '<span style="flex:1;min-width:0;">🏠 공용 방(' + escHtml(code) + ') 연결 완료! 아래 [공유 ⬆️ → 홈 화면에 추가]를 누르면 앱처럼 바로 써요</span>' +
        '<button type="button" id="houseJoinDoneClose" aria-label="닫기" style="flex:0 0 auto;border:0;background:transparent;font:inherit;font-size:15px;font-weight:800;cursor:pointer;color:#14513A;">✕</button>';
      b.style.cssText = 'position:fixed;left:10px;right:10px;top:calc(10px + env(safe-area-inset-top,0px));z-index:2147483000;display:flex;align-items:center;gap:8px;padding:11px 12px;border-radius:14px;border:1.5px solid #B9D8C8;background:#F1FAF5;color:#14513A;font-size:12.5px;font-weight:800;line-height:1.45;box-shadow:0 10px 26px -12px rgba(20,60,45,.55);';
      document.body.appendChild(b);
      var cl = document.getElementById('houseJoinDoneClose'); if (cl) cl.onclick = function () { try { b.remove(); } catch (e2) {} };
      try { if (window.WooriAppHooks && typeof WooriAppHooks.toast === 'function') WooriAppHooks.toast('🏠 공용 방(' + code + ') 연결 완료!'); } catch (e3) {}
      try { if (typeof window.__pocketToast === 'function') window.__pocketToast('🏠 공용 방(' + code + ') 연결 완료!'); } catch (e4) {}
    } catch (e) {}
  }
  function cleanJoinQuery() {
    try {
      if (!/join=/.test(location.search || '')) return;
      var u = location.pathname + (location.hash || '');
      if (window.history && history.replaceState) history.replaceState(null, '', u);
    } catch (e) {}
  }
  function handleJoinQuery() {
    var code = '';
    try { code = normalizeCode(new URLSearchParams(location.search || '').get('join') || ''); } catch (e) {}
    if (!code) return;
    cleanJoinQuery();
    if (code.length !== 6) return;
    if (!CFG.configured) return;
    try { loadHousehold(); } catch (e1) {}
    if (hid && hcode === code) { showJoinBanner(code); return; }
    if (hid && hcode && hcode !== code) {
      var okGo = false;
      try { okGo = window.confirm('지금 연결된 공용 방(' + hcode + ') 대신 새 방(' + code + ')으로 연결할까요?'); } catch (e2) { okGo = false; }
      if (!okGo) return;
    }
    window.__houseJoinPending = true;
    setStatus('syncing');
    joinHousehold(code).then(function () {
      window.__houseJoinPending = false;
      showJoinBanner(code);
      try { if (window.WooriAppHooks && typeof WooriAppHooks.reloadAll === 'function') WooriAppHooks.reloadAll(); } catch (e3) {}
    }).catch(function (err) {
      window.__houseJoinPending = false;
      var m = String((err && err.message) || err);
      var t = m.indexOf('not_found') >= 0 ? '그런 초대 코드를 찾지 못했어요. 코드를 다시 확인해 주세요.' : (m.indexOf('invalid_code') >= 0 ? '초대 코드는 6자리예요.' : ('공용 방에 연결하지 못했어요: ' + m));
      try { if (window.WooriAppHooks && typeof WooriAppHooks.toast === 'function') WooriAppHooks.toast('🏠 ' + t); } catch (e4) {}
    });
  }

  function showMsg(text, type) {
    var el = document.getElementById('houseSyncMsg');
    if (!el) return;
    el.style.display = 'block';
    el.className = 'house-sync-msg' + (type ? ' ' + type : '');
    el.textContent = text;
  }

  function modalFooterHtml() {
    return '' +
      '<div class="house-sync-sep"></div>' +
      '<button type="button" class="btn-soft" id="houseSyncExportBtn" style="flex:none;width:100%;height:44px;font-size:13.5px;">💾 현재 데이터 백업 내보내기</button>' +
      '<div class="house-sync-sub">지금 이 폰에 있는 가계부·냉장고·자산 등 모든 기록을 JSON 파일 하나로 저장해요.</div>' +
      '<button type="button" class="btn-soft" id="houseSyncImportBtn" style="flex:none;width:100%;height:44px;font-size:13.5px;">📂 백업 파일 가져오기</button>' +
      '<div class="house-sync-sub">private-seed-data.json 같은 백업 파일(.json)을 고르면 이 폰에 불러오고, 가구에 연결돼 있으면 가구에도 올려요.</div>' +
      '<div id="houseSyncMsg" class="house-sync-msg" style="display:none;"></div>' +
      '<div class="sheet-actions"><button type="button" class="btn-soft" id="houseSyncCloseBtn" style="height:44px;font-size:14px;">닫기</button></div>';
  }

  // 📱 스토어판(일반 부부·가족) — 아이폰 등 다른 폰에서 공용 PWA로 함께 쓰는 안내 (전용판 personal 에서는 숨김)
  var STORE_PWA_URL = 'https://wonjunjo90-crypto.github.io/pocketjipsa-privacy/p/pocketjipsa/';
  function isStoreEdition() {
    try { var c = window.APP_CONFIG || {}; return !(c.EDITION === 'personal' || c.AI_UNLIMITED === true); } catch (e) { return true; }
  }
  function pwaGuideHtml() {
    if (!isStoreEdition()) return '';
    return '<div class="house-sync-pwa" id="houseSyncPwaGuide" style="border:1px solid #CFE5D9;background:#F2FAF6;border-radius:12px;padding:10px 12px;font-size:12px;line-height:1.55;color:#1F4B3A;">' +
      '<div style="font-weight:800;">📱 아이폰·다른 폰에서도 함께 쓰기 (공용 PWA)</div>' +
      '<div style="margin-top:3px;">아이폰 <b>사파리</b>에서 아래 주소를 열고 <b>공유 → 홈 화면에 추가</b>를 누르면 앱처럼 써요. 이 앱과 같은 <b>초대 코드 6자리</b>를 입력하면 실시간으로 함께 써요.</div>' +
      '<a href="' + STORE_PWA_URL + '" target="_blank" rel="noopener" style="display:block;margin-top:6px;font-weight:800;color:#1E5B46;word-break:break-all;text-decoration:underline;">' + STORE_PWA_URL.replace(/^https:\/\//, '') + '</a>' +
      '</div>';
  }

  function modalBodyHtml() {
    var h = '';
    if (justCreatedCode) {
      h += '<div class="house-sync-box" style="text-align:center;gap:2px;">' +
        '<div class="house-sync-lead">🎉 가구가 만들어졌어요!</div>' +
        '<div class="house-sync-code">' + escHtml(justCreatedCode) + '</div>' +
        '<div class="house-sync-sub">가족 폰에서 <b>🏠 우리집 공용 연결 → 초대 코드로 참여</b>에 이 코드를 입력하거나, 아래 초대 링크를 보내면 아이폰 사파리에서 <b>원탭으로 바로 연결</b>돼요. 이 코드는 가구를 열 수 있는 열쇠이니 아무에게나 알려주지 마세요.</div>' +
        '<div class="house-sync-sub" id="houseSyncInviteUrl" style="word-break:break-all;">📤 초대 링크: ' + escHtml(inviteUrl(justCreatedCode)) + '</div>' +
        '</div>' +
        '<button type="button" class="btn-primary" id="houseSyncInviteBtn" style="flex:none;width:100%;">📤 초대 링크 보내기 (아이폰 원탭 연결)</button>' +
        '<button type="button" class="btn-primary" id="houseSyncCopyBtn" style="flex:none;width:100%;">📋 초대 코드 복사</button>';
      return h;
    }
    if (!CFG.configured) {
      h += '<div class="house-sync-box">' +
        '<div class="house-sync-lead">지금은 <b>로컬 전용 모드</b>예요</div>' +
        '<div class="house-sync-sub">데이터가 이 휴대폰에만 저장되어 배우자 폰과 따로 놀아요. 실시간으로 함께 쓰려면 Supabase 연결 설정만 하면 돼요.</div>' +
        '<ol class="house-sync-steps">' +
        '<li>Supabase에서 프로젝트를 만들고 <code>supabase/schema.sql</code>을 SQL Editor에서 실행</li>' +
        '<li><code>supabase/functions/quotes</code> Edge Function 배포 (주가·환율)</li>' +
        '<li><code>www/config.js</code>에 Project URL·anon 키·Function 주소 입력 → APK 다시 빌드</li>' +
        '</ol>' +
        '<div class="house-sync-sub">자세한 순서는 프로젝트의 <b>README.md</b>에 있어요.</div>' +
        '</div>';
    } else if (!hid) {
      h += '<div class="house-sync-box">' +
        '<div class="house-sync-lead">배우자와 같은 가계부를 실시간으로 함께 쓰기</div>' +
        '<div class="house-sync-sub">둘 중 한 명이 <b>새 가구 만들기</b>를 누르면 6자리 초대 코드가 생겨요. 다른 한 명은 그 코드를 입력해 참여하면 됩니다.</div>' +
        '</div>' +
        '<button type="button" class="btn-primary" id="houseSyncCreateBtn" style="flex:none;width:100%;">🏠 새 가구 만들기 (초대 코드 생성)</button>' +
        '<div class="house-sync-or">또는</div>' +
        '<div class="field-group">' +
        '<label class="field-label" for="houseSyncCodeInput">초대 코드로 참여 (6자리)</label>' +
        '<div style="display:flex;gap:8px;">' +
        '<input class="input" id="houseSyncCodeInput" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="예: K7M2QX" style="flex:1;letter-spacing:.14em;font-weight:700;text-transform:uppercase;">' +
        '<button type="button" class="btn-soft" id="houseSyncJoinBtn" style="flex:0 0 auto;width:auto;height:44px;padding:0 18px;font-size:14px;">참여</button>' +
        '</div></div>';
    } else {
      h += '<div class="house-sync-box">' +
        '<div class="house-sync-row"><span>상태</span><b id="houseSyncStateText">' + escHtml(stateLabel()) + '</b></div>' +
        '<div class="house-sync-row"><span>가구 이름</span><b>' + escHtml(hname || '우리집') + '</b></div>' +
        '<div class="house-sync-row"><span>초대 코드</span><b style="letter-spacing:.12em;">' + escHtml(hcode) + '</b></div>' +
        '<div class="house-sync-row"><span>마지막 동기화</span><b id="houseSyncLastText">' + escHtml(fmtClock(lastSyncAt)) + '</b></div>' +
        '<div class="house-sync-row"><span>초대 링크</span><b id="houseSyncInviteUrl" style="word-break:break-all;font-size:11px;">' + escHtml(inviteUrl(hcode)) + '</b></div>' +
        '</div>' +
        '<button type="button" class="btn-primary" id="houseSyncInviteBtn" style="flex:none;width:100%;">📤 초대 링크 보내기 (아이폰 원탭 연결)</button>' +
        '<button type="button" class="btn-primary" id="houseSyncNowBtn" style="flex:none;width:100%;">🔄 지금 동기화</button>' +
        '<div style="display:flex;gap:8px;">' +
        '<button type="button" class="btn-soft" id="houseSyncCopyBtn" style="flex:1 1 0;min-width:0;height:40px;font-size:13px;">📋 코드 복사</button>' +
        '<button type="button" class="btn-soft danger" id="houseSyncLeaveBtn" style="flex:1 1 0;min-width:0;height:40px;font-size:13px;">🔌 연결 해제</button>' +
        '</div>' +
        '<div class="house-sync-sub">연결 해제는 이 폰의 연결만 끊어요. 폰 안의 데이터와 가구의 데이터는 그대로 남아요.</div>';
    }
    return h;
  }

  function refreshJoinedTexts() {
    var st = document.getElementById('houseSyncStateText');
    var lt = document.getElementById('houseSyncLastText');
    if (st) st.textContent = stateLabel();
    if (lt) lt.textContent = fmtClock(lastSyncAt);
  }

  function bind(id, ev, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener(ev, fn);
  }

  function renderModal() {
    var body = document.getElementById('houseSyncBody');
    if (!body) return;
    body.innerHTML =
      '<div class="sheet-head">' +
      '<h3 class="sheet-title" id="houseSyncTitle">🏠 우리집 공용 연결</h3>' +
      '<button type="button" class="icon-btn" id="houseSyncXBtn" aria-label="닫기" style="color:var(--text)">✕</button>' +
      '</div>' +
      modalBodyHtml() +
      pwaGuideHtml() +
      modalFooterHtml();

    bind('houseSyncXBtn', 'click', closeModal);
    bind('houseSyncCloseBtn', 'click', closeModal);
    bind('houseSyncImportBtn', 'click', function () { if (fileEl) fileEl.click(); });
    bind('houseSyncExportBtn', 'click', function () {
      var btn = document.getElementById('houseSyncExportBtn');
      if (btn) { btn.disabled = true; btn.textContent = '저장하는 중…'; }
      exportBackup().then(function (r) {
        if (btn) { btn.disabled = false; btn.textContent = '💾 현재 데이터 백업 내보내기'; }
        showMsg(r.message, r.ok ? 'ok' : 'error');
      });
    });

    bind('houseSyncCopyBtn', 'click', function () {
      var code = justCreatedCode || hcode;
      if (!code) return;
      copyText(code, function (ok) {
        showMsg(ok ? ('초대 코드 ' + code + ' 를 복사했어요.') : ('코드: ' + code), ok ? 'ok' : '');
      });
    });

    bind('houseSyncInviteBtn', 'click', function () { shareInvite(justCreatedCode || hcode); });

    bind('houseSyncCreateBtn', 'click', function () {
      var btn = document.getElementById('houseSyncCreateBtn');
      if (btn) { btn.disabled = true; btn.textContent = '가구 만드는 중…'; }
      createHousehold().then(function () {
        updatePill();
        renderModal();
        var m = document.getElementById('houseSyncMsg');
        if (m) { m.style.display = 'none'; }
      }).catch(function (err) {
        if (btn) { btn.disabled = false; btn.textContent = '🏠 새 가구 만들기 (초대 코드 생성)'; }
        showMsg('가구를 만들지 못했어요: ' + String((err && err.message) || err), 'error');
      });
    });

    var codeInput = document.getElementById('houseSyncCodeInput');
    if (codeInput) {
      codeInput.addEventListener('input', function () {
        var pos = codeInput.selectionStart;
        codeInput.value = normalizeCode(codeInput.value);
        try { codeInput.setSelectionRange(pos, pos); } catch (e) {}
      });
      codeInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          var jb = document.getElementById('houseSyncJoinBtn');
          if (jb) jb.click();
        }
      });
    }

    bind('houseSyncJoinBtn', 'click', function () {
      var ci = document.getElementById('houseSyncCodeInput');
      var code = normalizeCode(ci ? ci.value : '');
      if (code.length !== 6) { showMsg('초대 코드 6자리를 입력해 주세요.', 'error'); return; }
      var jb = document.getElementById('houseSyncJoinBtn');
      if (jb) { jb.disabled = true; jb.textContent = '찾는 중…'; }
      joinHousehold(code).then(function () {
        updatePill();
        renderModal();
        showMsg('우리집 가구에 연결됐어요.', 'ok');
      }).catch(function (err) {
        if (jb) { jb.disabled = false; jb.textContent = '참여'; }
        var msg = String((err && err.message) || err);
        if (msg.indexOf('not_found') >= 0) showMsg('그런 초대 코드를 찾지 못했어요. 코드를 다시 확인해 주세요.', 'error');
        else if (msg.indexOf('invalid_code') >= 0) showMsg('초대 코드는 6자리예요.', 'error');
        else showMsg('참여하지 못했어요: ' + msg, 'error');
      });
    });

    bind('houseSyncNowBtn', 'click', function () {
      var btn = document.getElementById('houseSyncNowBtn');
      if (btn) { btn.disabled = true; btn.textContent = '동기화 중…'; }
      (Object.keys(dirty).length ? pushDirty() : Promise.resolve(true)).then(function () {
        return pull({ manual: true });
      }).then(function (ok) {
        if (btn) { btn.disabled = false; btn.textContent = '🔄 지금 동기화'; }
        refreshJoinedTexts();
        showMsg(ok ? '동기화했어요.' : ('동기화하지 못했어요: ' + (lastError || '연결 확인 필요')), ok ? 'ok' : 'error');
      });
    });

    bind('houseSyncLeaveBtn', 'click', function () {
      var btn = document.getElementById('houseSyncLeaveBtn');
      if (!leaveArmed) {
        leaveArmed = true;
        if (btn) { btn.textContent = '한 번 더 누르면 연결 해제'; btn.classList.add('confirming'); }
        return;
      }
      leaveArmed = false;
      clearHousehold();
      updatePill();
      renderModal();
      showMsg('연결을 해제했어요. 이 폰의 데이터는 그대로 남아 있어요.', 'ok');
    });
  }

  function openModal() {
    leaveArmed = false;
    renderModal();
    if (backdropEl) backdropEl.classList.add('open');
  }
  function closeModal() {
    justCreatedCode = '';
    leaveArmed = false;
    if (backdropEl) backdropEl.classList.remove('open');
  }

  function onFileChosen(ev) {
    var f = ev.target.files && ev.target.files[0];
    try { ev.target.value = ''; } catch (e) {}
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var n = importJsonText(String(reader.result || ''));
        var msg = n + '개 항목을 가져왔어요.' + (isReady() ? ' 가구에도 올리는 중이에요.' : '') + ' 화면을 새로고침합니다…';
        showMsg(msg, 'ok');
        if (isReady()) schedulePush(200);
        scheduleReload(true);
      } catch (e) {
        showMsg('파일을 읽지 못했어요. private-seed-data.json 파일인지 확인해 주세요.', 'error');
      }
    };
    reader.onerror = function () { showMsg('파일을 읽지 못했어요.', 'error'); };
    reader.readAsText(f);
  }

  /* ------------------------------------------------------------------
   * 9. 타이머 · 이벤트 · 시작
   * ------------------------------------------------------------------ */
  function startTimers() {
    stopTimers();
    pollTimer = setInterval(function () {
      try { if (document.visibilityState === 'hidden') return; } catch (e) {}
      tick();
    }, CFG.poll);
  }
  function stopTimers() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function loadHousehold() {
    hcode = lsGet(HCODE_KEY) || '';
    hid = lsGet(HID_KEY) || '';
    hname = lsGet(HNAME_KEY) || '우리집';
  }

  function boot() {
    readConfig();
    loadHousehold();
    loadMeta();
    installFetch();
    buildUI();
    try { handleJoinQuery(); } catch (eJq0) {}
    document.addEventListener('visibilitychange', function () {
      try { if (document.visibilityState === 'visible') tick(); } catch (e) {}
    });
    window.addEventListener('online', tick);
    window.addEventListener('focus', tick);

    if (CFG.configured && hcode && !hid) {
      resolveHousehold().then(function () {
        updatePill();
        if (isReady()) { startTimers(); connectRealtime(); tick(); }
      });
    } else if (isReady()) {
      startTimers();
      connectRealtime();
      tick();
    } else if (!window.__houseJoinPending) {
      tryAutoSeed();
    }
    updatePill();
  }

  /* 디버그/확장용 공개 핸들 */
  window.HouseSync = {
    tick: tick,
    pull: pull,
    push: pushDirty,
    open: openModal,
    close: closeModal,
    join: function (code) { return joinHousehold(code); },
    create: function () { return createHousehold(); },
    inviteUrl: inviteUrl,
    shareInvite: shareInvite,
    shareCode: function (code) { return inviteUrl(code); },
    inviteBase: function () { return INVITE_BASE[editionOf()]; },
    exportBackup: exportBackup,
    state: function () {
      return {
        configured: CFG.configured, joined: !!hid, code: hcode, id: hid,
        status: status, lastError: lastError, lastSyncAt: lastSyncAt,
        dirtyKeys: Object.keys(dirty).length, localKeys: listLocalKeys().length
      };
    }
  };

  /* config.local.js (선택, gitignored) 가 있으면 먼저 읽고 boot */
  (function bootstrap() {
    var started = false;
    function go() {
      if (started) return;
      started = true;
      try { boot(); } catch (e) {
        try { console.error('[house-sync] boot error', e); } catch (e2) {}
      }
    }
    var s = document.createElement('script');
    s.src = 'config.local.js';
    s.onload = go;
    s.onerror = go;
    try { document.head.appendChild(s); } catch (e) { go(); }
    setTimeout(go, 700);
  })();

  /* 스크립트 로드 직후 바로 메타를 읽어 둔다 (이후 setItem 훅이 참조) */
  loadMeta();
})();
