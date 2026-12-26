/* ============================================================
 * 포켓집사 — 🔔 폰 자체 로컬 푸시 알림 + 익일 재알림(스누즈) 엔진
 * ------------------------------------------------------------
 * · @capacitor/local-notifications (Android) 로 폰이 직접 알림을 띄운다.
 *   - 서버 푸시(FCM) 없이 동작하며, 표준 권한 POST_NOTIFICATIONS + RECEIVE_BOOT_COMPLETED 만 쓴다.
 *   - 권한이 없거나 웹 브라우저(preview·테스트)에서는 아무 것도 예약하지 않고 조용히 동작한다.
 * · 앱 안의 모든 알림 항목(window.HouseAppBridge.getAlerts() = computeAllSmartAlerts())을 대상으로 한다.
 *   각 항목은 고유 notifKey 를 가지며, 알림 시간은 항목의 hour/minute(기본 08:00, 약·영양제는 복용 시간)이다.
 * · 규칙
 *   ① 아직 확인하지 않은 항목  → 오늘 알림 시간에 예약 (이미 지난 시각이면 곧바로)
 *   ② 사용자가 알림을 탭하거나 앱 내 알림에서 [오늘 확인] 을 누르면
 *        pocketjipsa_notif_ack_v1[notifKey] = todayStr 로 저장
 *        → 오늘 예약된 푸시는 취소하고, 화면에서는 오늘 하루 숨긴다
 *        → 그러나 실제로 처리 완료(먹음/버림·복용 체크·납부 기록·재고 보충·필터/케어 최근일 갱신)되지 않았으면
 *          다음 날(익일) 같은 시간에 다시 울리도록 schedule 에 예약해 둔다.
 *   ③ 실제 처리를 완료하면 그 항목은 알림 목록에서 사라지고, 오늘·익일 예약까지 즉시 취소된다.
 *   ④ 상태 변경(localStorage.setItem/removeItem)과 렌더마다 디바운스로 다시 동기화한다.
 *   ⑤ [다시 안 삼 · 알림 끄기] 는 항목의 restockMute 로 처리되어 알림 목록에서 빠지고 예약도 취소된다.
 *
 * · 저장소 키(기기별 — supabase-sync EXCLUDE_KEYS)
 *    pocketjipsa_notif_ack_v1     : { notifKey: 'YYYY-MM-DD' } 오늘 확인 기록
 *    pocketjipsa_notif_sched_v1   : { notifKey: { id, at, date, hour, minute, title, body, tab, acked } } 예약 사본
 *    pocket_push_enabled          : '0' 이면 앱 안에서 폰 푸시 알림을 끈 상태(기본 '1')
 *                                   → 꺼져 있으면 syncNow 가 새 스케줄을 걸지 않고 예약을 전부 취소한다.
 *    notif_cooldown_{notifKey}    : { lastDeliveredAt, dismissedAt } ms — 알림이 1회 울린 시각 / 사용자가 닫거나 누른 시각.
 *                                   → 그 뒤 6시간(COOLDOWN_MS) 동안은 앱을 다시 열거나 syncNow 가 돌아도
 *                                     같은 내용으로 같은 알림을 재예약하지 않는다. (오늘 확인(ack) 과는 별개)
 * ============================================================ */
(function () {
  'use strict';

  var ACK_KEY = 'pocketjipsa_notif_ack_v1';
  var SCHED_KEY = 'pocketjipsa_notif_sched_v1';
  var PUSH_ENABLED_KEY = 'pocket_push_enabled';
  var OWN_PREFIX = 'pocketjipsa_notif_';
  // 🕒 중복 재알림 방지 쿨타임 — 한 번 울린(또는 닫은/누른) 알림은 6시간 동안 같은 내용으로 다시 울리지 않는다
  var COOLDOWN_PREFIX = 'notif_cooldown_';
  var COOLDOWN_MS = 6 * 3600 * 1000;
  var DEFAULT_HOUR = 8;
  var DEFAULT_MINUTE = 0;
  var NOW_DELAY_MS = 3000;     // 오늘 알림 시각이 이미 지났을 때 곧바로 울리도록
  var DEBOUNCE_MS = 300;

  var permState = 'unknown';   // granted | denied | prompt | unavailable | unknown
  var syncTimer = null;
  var syncing = false;
  var rerunRequested = false;
  var activePromise = null;
  var internalWrite = false;
  var tapBound = false;
  var inited = false;

  /* ---------------- 날짜·시간 도우미 ---------------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayStr() { return ymd(new Date()); }
  function parseYmd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  }
  function atDate(dateStr, hour, minute) {
    var d = parseYmd(dateStr);
    if (!d) return null;
    d.setHours(hour, minute, 0, 0);
    return d;
  }
  function dayMatches(spec, d) {
    var s = String(spec || '');
    if (!s || s === '매일') return true;
    var dow = d.getDay();
    var weekend = (dow === 0 || dow === 6);
    if (s === '평일' || s.indexOf('평일') >= 0) return !weekend;
    if (s === '주말' || s === '토일' || s.indexOf('주말') >= 0 || s.indexOf('토일') >= 0) return weekend;
    return true;
  }

  /* ---------------- 저장소(가로채기 우회) ---------------- */
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSetRaw(k, v) {
    internalWrite = true;
    try { window.localStorage.setItem(k, v); } catch (e) {}
    internalWrite = false;
  }
  function lsRemoveRaw(k) {
    internalWrite = true;
    try { window.localStorage.removeItem(k); } catch (e) {}
    internalWrite = false;
  }
  function readJsonObj(k) {
    try {
      var o = JSON.parse(lsGet(k) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function writeJsonObj(k, o) { lsSetRaw(k, JSON.stringify(o || {})); }
  function readAck() { return readJsonObj(ACK_KEY); }
  function writeAck(o) { writeJsonObj(ACK_KEY, o); }
  function readSched() { return readJsonObj(SCHED_KEY); }
  function writeSched(o) { writeJsonObj(SCHED_KEY, o); }

  /* ---------------- 🕒 중복 재알림 방지 쿨타임 (notif_cooldown_{notifKey}) ---------------- */
  function readCooldown(key) {
    try {
      var raw = lsGet(COOLDOWN_PREFIX + key);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (typeof o === 'number') return { lastDeliveredAt: o, dismissedAt: 0 };
      if (o && typeof o === 'object') return { lastDeliveredAt: Number(o.lastDeliveredAt) || 0, dismissedAt: Number(o.dismissedAt) || 0 };
      return null;
    } catch (e) { return null; }
  }
  function writeCooldown(key, o) { lsSetRaw(COOLDOWN_PREFIX + key, JSON.stringify(o || {})); }
  function clearCooldown(key) { lsRemoveRaw(COOLDOWN_PREFIX + key); }
  /** 이 시각까지는 같은 알림을 다시 울리지 않는다 (ms) */
  function cooldownUntil(key) {
    var c = readCooldown(key);
    if (!c) return 0;
    var t = Math.max(c.lastDeliveredAt || 0, c.dismissedAt || 0);
    return t ? (t + COOLDOWN_MS) : 0;
  }
  function isInCooldown(key, nowMs) { return cooldownUntil(key) > nowMs; }
  function markDelivered(key, atMs) {
    if (!key) return;
    var t = Number(atMs) || Date.now();
    var c = readCooldown(key) || { lastDeliveredAt: 0, dismissedAt: 0 };
    if (t > (c.lastDeliveredAt || 0)) c.lastDeliveredAt = t;
    writeCooldown(key, c);
  }
  function markDismissed(key, atMs) {
    if (!key) return;
    var t = Number(atMs) || Date.now();
    var c = readCooldown(key) || { lastDeliveredAt: 0, dismissedAt: 0 };
    if (t > (c.dismissedAt || 0)) c.dismissedAt = t;
    if (t > (c.lastDeliveredAt || 0)) c.lastDeliveredAt = t;
    writeCooldown(key, c);
  }

  /* ---------------- 앱 내 폰 푸시 알림 켜기/끄기 (pocket_push_enabled) ---------------- */
  function isPushEnabled() {
    var v = lsGet(PUSH_ENABLED_KEY);
    return v !== '0';
  }
  function isPushActive() {
    return permState === 'granted' && isPushEnabled();
  }

  /* ---------------- 알림 id (notifKey → 32-bit 양의 정수) ---------------- */
  function idForKey(key) {
    var h = 2166136261;
    var s = String(key || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h = h >>> 0;
    return 100000 + (h % 2000000000);
  }

  /* ---------------- Capacitor LocalNotifications 플러그인 찾기 ---------------- */
  function nativePlugin() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      var p = null;
      if (cap.Plugins && cap.Plugins.LocalNotifications) p = cap.Plugins.LocalNotifications;
      if (!p && typeof cap.registerPlugin === 'function') {
        try { p = cap.registerPlugin('LocalNotifications'); } catch (e) { p = null; }
      }
      if (!p || typeof p.schedule !== 'function') return null;
      return p;
    } catch (e) { return null; }
  }

  function normalizeDisplay(r) {
    var d = (r && (r.display || r)) || '';
    d = String(d);
    if (d === 'granted') return 'granted';
    if (d === 'denied') return 'denied';
    return 'prompt';
  }

  function notifyPermission() {
    try {
      if (window.PocketNotifHooks && typeof window.PocketNotifHooks.onPermissionChange === 'function') {
        window.PocketNotifHooks.onPermissionChange(permState);
      }
    } catch (e) {}
  }

  function refreshPermission() {
    var p = nativePlugin();
    if (!p) {
      permState = 'unavailable';
      notifyPermission();
      return Promise.resolve(permState);
    }
    var chk;
    try { chk = (typeof p.checkPermissions === 'function') ? p.checkPermissions() : Promise.resolve({ display: 'prompt' }); }
    catch (e) { chk = Promise.resolve({ display: 'denied' }); }
    return Promise.resolve(chk).then(function (r) {
      permState = normalizeDisplay(r);
      notifyPermission();
      return permState;
    }).catch(function () {
      permState = 'denied';
      notifyPermission();
      return permState;
    });
  }

  function requestPermission() {
    var p = nativePlugin();
    if (!p) {
      permState = 'unavailable';
      notifyPermission();
      return Promise.resolve(permState);
    }
    var req;
    try { req = (typeof p.requestPermissions === 'function') ? p.requestPermissions() : Promise.resolve({ display: 'denied' }); }
    catch (e) { req = Promise.resolve({ display: 'denied' }); }
    return Promise.resolve(req).then(function (r) {
      permState = normalizeDisplay(r);
      notifyPermission();
      if (permState === 'granted') {
        return syncNow().then(function () { return permState; });
      }
      return permState;
    }).catch(function () {
      permState = 'denied';
      notifyPermission();
      return permState;
    });
  }

  /* ---------------- 다음 재알림 날짜 ---------------- */
  function nextAlertDate(alert, todayYmd) {
    if (alert && Array.isArray(alert.futureDates) && alert.futureDates.length) {
      var list = alert.futureDates
        .filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d) && d > todayYmd; })
        .sort();
      return list.length ? list[0] : null;
    }
    var base = parseYmd(todayYmd) || new Date();
    var days = alert && alert.days ? String(alert.days) : '';
    for (var step = 1; step <= 14; step++) {
      var nd = new Date(base.getFullYear(), base.getMonth(), base.getDate() + step);
      if (dayMatches(days, nd)) return ymd(nd);
    }
    return ymd(new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1));
  }

  /* ---------------- 알림 목록 → 원하는 예약 목록 ---------------- */
  function collectDesired(alerts, ackToday, now) {
    var today = ymd(now);
    var desired = {};
    var seen = {};
    (alerts || []).forEach(function (a) {
      if (!a || typeof a !== 'object') return;
      var key = String(a.notifKey || a.id || '').trim();
      if (!key || seen[key]) return;
      seen[key] = true;
      var hour = (typeof a.hour === 'number' && a.hour >= 0 && a.hour <= 23) ? Math.floor(a.hour) : DEFAULT_HOUR;
      var minute = (typeof a.minute === 'number' && a.minute >= 0 && a.minute <= 59) ? Math.floor(a.minute) : DEFAULT_MINUTE;
      var acked = ackToday[key] === today;
      var until = cooldownUntil(key);
      var at = null, dateStr = today;
      if (acked) {
        var nd = nextAlertDate(a, today);
        if (!nd) return;                 // 다음 알림 날짜가 없으면 재예약하지 않는다
        at = atDate(nd, hour, minute);
        dateStr = nd;
        if (at && at.getTime() <= until) return;   // 🕒 쿨타임(6시간) 안이면 같은 알림을 다시 예약하지 않는다
      } else {
        if (until > now.getTime()) return;         // 🕒 한 번 울린(또는 닫은) 알림은 6시간 동안 재예약하지 않는다
        at = atDate(today, hour, minute);
        if (!at || at.getTime() <= now.getTime()) at = new Date(now.getTime() + NOW_DELAY_MS);
        dateStr = today;
      }
      if (!at) return;
      var title = (a.icon ? a.icon + ' ' : '') + String(a.title || '포켓집사 알림');
      var body = String(a.body || '');
      desired[key] = {
        key: key,
        id: idForKey(key),
        at: at.getTime(),
        date: dateStr,
        hour: hour,
        minute: minute,
        title: title,
        body: body,
        tab: a.tab || '',
        acked: acked
      };
    });
    // 🔔 묶음 알림 — 같은 날짜·같은 시각에 오늘 울릴 알림이 3건 이상이면 하나로 묶은 요약 알림을 함께 예약한다.
    var bundles = {};
    Object.keys(desired).forEach(function (k) {
      var d = desired[k];
      if (d.acked) return;
      var slot = d.date + '|' + d.hour + ':' + d.minute;
      (bundles[slot] ||= []).push(d);
    });
    Object.keys(bundles).forEach(function (slot) {
      var list = bundles[slot];
      if (list.length < 3) return;
      var first = list[0];
      var key = 'bundle_' + first.date + '_' + pad2(first.hour) + pad2(first.minute);
      if (ackToday[key] === today) return;
      if (cooldownUntil(key) > now.getTime()) return;
      var names = list.map(function (x) { return String(x.title || '').replace(/^[^ ]+ /, '').trim() || String(x.title || ''); });
      var body = names.slice(0, 3).join(' · ') + (names.length > 3 ? ' 외 ' + (names.length - 3) + '건' : '');
      desired[key] = {
        key: key, id: idForKey(key), at: first.at, date: first.date, hour: first.hour, minute: first.minute,
        title: '🔔 오늘 챙길 일 ' + list.length + '건', body: body, tab: '', acked: false, isBundle: true
      };
    });
    return desired;
  }

  /* ---------------- 예약 전부 취소 (폰 푸시 알림 끄기) ---------------- */
  function cancelAllInternal() {
    var p = nativePlugin();
    var reg = readSched();
    var ids = [];
    Object.keys(reg).forEach(function (k) {
      var old = reg[k];
      if (old && typeof old.id === 'number' && ids.indexOf(old.id) < 0) ids.push(old.id);
    });
    if (!ids.length) {
      if (Object.keys(reg).length) writeSched({});
      return Promise.resolve(0);
    }
    if (!p || typeof p.cancel !== 'function') {
      writeSched({});
      return Promise.resolve(0);
    }
    return Promise.resolve(p.cancel({ notifications: ids.map(function (id) { return { id: id }; }) }))
      .then(function () { writeSched({}); return ids.length; })
      .catch(function () { return 0; });
  }

  function cancelAll() {
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
    var tries = 0;
    function step() {
      // 진행 중인 syncNow 가 끝난 뒤에 취소해, 취소 직후 다시 예약이 걸리는 경합을 막는다
      if (activePromise && tries < 5) {
        tries++;
        return activePromise.catch(function () {}).then(step);
      }
      return cancelAllInternal().then(function (n) {
        return { ok: true, canceled: n, pending: 0 };
      });
    }
    return step();
  }

  /* ---------------- 동기화 (예약 생성·취소) ---------------- */
  function syncNow(alertsOpt) {
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
    if (syncing) {
      rerunRequested = true;
      return activePromise || Promise.resolve({ ok: true, busy: true, scheduled: 0, canceled: 0 });
    }
    var p = nativePlugin();
    if (!p) {
      permState = 'unavailable';
      notifyPermission();
      return Promise.resolve({ ok: true, available: false, permission: 'unavailable', scheduled: 0, canceled: 0 });
    }
    syncing = true;
    var promise = Promise.resolve()
      .then(function () {
        if (permState === 'unknown') return refreshPermission();
        return permState;
      })
      .then(function () {
        if (permState !== 'granted' || !isPushEnabled()) {
          if (!isPushEnabled()) {
            return cancelAllInternal().then(function (c) {
              return { ok: true, available: true, enabled: false, permission: permState, scheduled: 0, canceled: c, pending: 0 };
            });
          }
          return { ok: true, available: true, enabled: true, permission: permState, scheduled: 0, canceled: 0, pending: 0 };
        }
        var now = new Date();
        var alerts = alertsOpt || (window.HouseAppBridge && typeof window.HouseAppBridge.getAlerts === 'function'
          ? window.HouseAppBridge.getAlerts() : []);
        if (!Array.isArray(alerts)) alerts = [];
        var today = ymd(now);
        var ackAll = readAck();
        var ackToday = {};
        Object.keys(ackAll).forEach(function (k) { if (ackAll[k] === today) ackToday[k] = today; });
        var reg = readSched();
        var nowMs = now.getTime();
        // 🕒 예약 시각이 지난 항목 = 이미 한 번 울린 알림 → lastDeliveredAt 기록 (이후 6시간 중복 재알림 금지)
        Object.keys(reg).forEach(function (k) {
          var old = reg[k];
          if (!old || typeof old.at !== 'number') return;
          if (old.at <= nowMs && !old.delivered) {
            markDelivered(k, old.at);
            old.delivered = true;
          }
        });
        var desired = collectDesired(alerts, ackToday, now);
        var alertKeysNow = {};
        (alerts || []).forEach(function (a) {
          var ak = a && String(a.notifKey || a.id || '').trim();
          if (ak) alertKeysNow[ak] = true;
        });

        var cancelIds = [];
        var nextReg = {};
        Object.keys(reg).forEach(function (k) {
          var old = reg[k];
          if (!old || typeof old.id !== 'number') return;
          var d = desired[k];
          if (old.delivered && !d) {
            // 이미 울린 알림: 아직 처리할 알림이면 상단 알림창의 알림은 그대로 두고(취소 안 함) 기록만 유지
            if (alertKeysNow[k]) { nextReg[k] = old; return; }
            // 처리 완료·[다시 안 삼 · 알림 끄기] 로 알림이 사라졌으면 알림창에서도 치우고 쿨타임을 해제
            cancelIds.push(old.id);
            clearCooldown(k);
            return;
          }
          // 곧 울릴 예정(과거 시각 → now+3초) 항목은 sync 가 곧바로 다시 돌 때 at 이 몇 초 밀릴 수 있으므로
          // 15초 이내 차이면 같은 예약으로 본다 (불필요한 취소·재예약 방지)
          var sameAt = !!d && (d.at === old.at || (!old.delivered && Math.abs(d.at - old.at) <= 15000 && old.at >= nowMs - 1000));
          if (!d || !sameAt || d.title !== old.title || d.body !== old.body) {
            cancelIds.push(old.id);
            // 알림이 사라졌으면(처리 완료·[다시 안 삼]) 이 알림의 쿨타임도 해제한다
            if (!d && !alertKeysNow[k]) clearCooldown(k);
          } else {
            nextReg[k] = old;
          }
        });
        var toSchedule = [];
        Object.keys(desired).forEach(function (k) {
          if (nextReg[k]) return;
          toSchedule.push(desired[k]);
        });

        var steps = Promise.resolve();
        if (cancelIds.length && typeof p.cancel === 'function') {
          steps = steps.then(function () {
            return p.cancel({ notifications: cancelIds.map(function (id) { return { id: id }; }) });
          });
        }
        return steps.then(function () {
          if (!isPushEnabled()) return { aborted: true };
          if (!toSchedule.length) return null;
          return p.schedule({
            notifications: toSchedule.map(function (d) {
              return {
                id: d.id,
                title: d.title,
                body: d.body,
                schedule: { at: new Date(d.at), allowWhileIdle: true },
                extra: { notifKey: d.key, tab: d.tab, date: d.date, acked: d.acked }
              };
            })
          }).then(function () {
            // 예약을 거는 사이에 사용자가 껐으면 방금 건 예약도 골라 취소한다
            if (!isPushEnabled()) return { aborted: true };
            return null;
          });
        }).then(function (mark) {
          if (mark && mark.aborted) {
            return cancelAllInternal().then(function (c) {
              return { ok: true, available: true, enabled: false, permission: permState, scheduled: 0, canceled: c, pending: 0 };
            });
          }
          Object.keys(desired).forEach(function (k) {
            if (nextReg[k]) return;
            var d = desired[k];
            nextReg[k] = {
              id: d.id, at: d.at, date: d.date, hour: d.hour, minute: d.minute,
              title: d.title, body: d.body, tab: d.tab, acked: d.acked
            };
          });
          writeSched(nextReg);
          return {
            ok: true, available: true, permission: permState,
            scheduled: toSchedule.length, canceled: cancelIds.length,
            pending: Object.keys(desired).length,
            acked: Object.keys(desired).filter(function (k) { return desired[k].acked; }).length,
            keys: Object.keys(desired)
          };
        }).catch(function (err) {
          return {
            ok: false, available: true, permission: permState,
            error: String((err && err.message) || err),
            scheduled: 0, canceled: 0
          };
        });
      })
      .then(function (res) {
        syncing = false;
        activePromise = null;
        if (rerunRequested) { rerunRequested = false; return syncNow(); }
        return res;
      }, function (err) {
        syncing = false;
        activePromise = null;
        return { ok: false, error: String((err && err.message) || err), scheduled: 0, canceled: 0 };
      });
    activePromise = promise;
    return promise;
  }

  function scheduleSync(delay) {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      syncTimer = null;
      syncNow();
    }, (typeof delay === 'number') ? delay : DEBOUNCE_MS);
  }

  /* ---------------- 오늘 확인(ack) ---------------- */
  function ack(notifKey) {
    if (!notifKey) return Promise.resolve({ ok: false, error: 'no key' });
    var today = todayStr();
    var map = readAck();
    var clean = {};
    Object.keys(map).forEach(function (k) { if (map[k] === today) clean[k] = map[k]; });
    clean[String(notifKey)] = today;
    writeAck(clean);
    return syncNow();
  }

  function isAckedToday(notifKey) {
    if (!notifKey) return false;
    return readAck()[notifKey] === todayStr();
  }

  /* ---------------- 알림 탭 → 해당 탭 이동 + 확인 처리 ---------------- */
  function findKeyById(id) {
    var reg = readSched();
    var found = '';
    Object.keys(reg).forEach(function (k) {
      if (!found && reg[k] && reg[k].id === id) found = k;
    });
    return found;
  }

  function handleActionPerformed(ev) {
    try {
      var n = (ev && (ev.notification || (ev.notification === 0 ? null : null))) || {};
      var extra = n.extra || {};
      if (typeof extra === 'string') { try { extra = JSON.parse(extra); } catch (e) { extra = {}; } }
      var key = extra.notifKey || '';
      if (!key && n.id != null) key = findKeyById(n.id);
      if (!key) return;
      var tab = extra.tab || '';
      // 🕒 사용자가 알림을 눌러(닫아) 처리한 시각 기록 → 6시간 동안 같은 알림 재알림 금지
      try { markDismissed(key, Date.now()); } catch (e) {}
      ack(key).then(function () {
        try {
          if (window.PocketNotifHooks && typeof window.PocketNotifHooks.onTap === 'function') {
            window.PocketNotifHooks.onTap({ notifKey: key, tab: tab, title: n.title || '' });
          }
        } catch (e) {}
      });
    } catch (e) {}
  }

  /** 앱이 켜져 있는 동안 알림이 울린 순간 — lastDeliveredAt 기록 후 동기화 (중복 재예약 방지) */
  function handleReceived(ev) {
    try {
      var n = (ev && ev.notification) || {};
      var extra = n.extra || {};
      if (typeof extra === 'string') { try { extra = JSON.parse(extra); } catch (e) { extra = {}; } }
      var key = extra.notifKey || '';
      if (!key && n.id != null) key = findKeyById(n.id);
      if (!key) return;
      markDelivered(key, Date.now());
      scheduleSync(50);
    } catch (e) {}
  }

  function bindTapListener() {
    if (tapBound) return;
    var p = nativePlugin();
    if (!p || typeof p.addListener !== 'function') return;
    tapBound = true;
    try {
      p.addListener('localNotificationActionPerformed', handleActionPerformed);
    } catch (e) {}
    try {
      p.addListener('localNotificationReceived', handleReceived);
    } catch (e) {}
  }

  /* ---------------- 상태 변경(localStorage) → 디바운스 재동기화 ---------------- */
  function relevantKey(k) {
    return typeof k === 'string' && k.indexOf(OWN_PREFIX) !== 0 && k.indexOf('__sync_') !== 0
      && k.indexOf(COOLDOWN_PREFIX) !== 0;
  }

  function bindStorageHook() {
    try {
      var prevSet = Storage.prototype.setItem;
      var prevRemove = Storage.prototype.removeItem;
      if (prevSet && !prevSet.__pocketNotifHooked) {
        var wrappedSet = function (k, v) {
          var r = prevSet.apply(this, arguments);
          try {
            if (this === window.localStorage && !internalWrite && relevantKey(k)) scheduleSync(DEBOUNCE_MS + 100);
          } catch (e) {}
          return r;
        };
        wrappedSet.__pocketNotifHooked = true;
        Storage.prototype.setItem = wrappedSet;
      }
      if (prevRemove && !prevRemove.__pocketNotifHooked) {
        var wrappedRemove = function (k) {
          var r = prevRemove.apply(this, arguments);
          try {
            if (this === window.localStorage && !internalWrite && relevantKey(k)) scheduleSync(DEBOUNCE_MS + 100);
          } catch (e) {}
          return r;
        };
        wrappedRemove.__pocketNotifHooked = true;
        Storage.prototype.removeItem = wrappedRemove;
      }
    } catch (e) {}
  }

  /* ---------------- 🔔 스와이프로 지운 알림 → 6시간 중복 재알림 방지 ---------------- */
  // @capacitor/local-notifications 의 NotificationDismissReceiver 가 스와이프 삭제한 id 를
  // SharedPreferences 큐(pocketjipsa_notif_dismissed)에 남기면, NotificationLedger 플러그인으로 읽어
  // notifKey 를 찾아 markDismissed(6시간 쿨타임)한다.
  function pollDismissedFromNative() {
    try {
      var cap = window.Capacitor;
      if (!cap) return Promise.resolve(0);
      var lp = (cap.Plugins && cap.Plugins.NotificationLedger) || null;
      if (!lp && typeof cap.registerPlugin === 'function') { try { lp = cap.registerPlugin('NotificationLedger'); } catch (e) { lp = null; } }
      if (!lp || typeof lp.getDismissedLocalNotifs !== 'function') return Promise.resolve(0);
      return Promise.resolve(lp.getDismissedLocalNotifs()).then(function (res) {
        var items = (res && res.items) || [];
        if (!items.length) return 0;
        var n = 0;
        items.forEach(function (it) {
          var id = Number(it && it.id);
          if (!id) return;
          var key = findKeyById(id);
          if (!key) return;
          markDismissed(key, Number(it.ts) || Date.now());
          if (key.indexOf('bundle_') === 0) { try { markDismissed(key, Number(it.ts) || Date.now()); } catch (e2) {} }
          n++;
        });
        try { if (typeof lp.clearDismissedLocalNotifs === 'function') lp.clearDismissedLocalNotifs(); } catch (e3) {}
        if (n) scheduleSync(50);
        return n;
      }).catch(function () { return 0; });
    } catch (e) { return Promise.resolve(0); }
  }

  /* ---------------- 초기화 ---------------- */
  function init() {
    if (inited) return;
    inited = true;
    bindStorageHook();
    refreshPermission().then(function () {
      bindTapListener();
      try {
        if (window.PocketNotifHooks && typeof window.PocketNotifHooks.onReady === 'function') window.PocketNotifHooks.onReady();
      } catch (e) {}
      return pollDismissedFromNative().then(function () { return syncNow(); });
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        pollDismissedFromNative();
        refreshPermission().then(function () { return syncNow(); });
      }
    });
    window.addEventListener('online', function () { pollDismissedFromNative(); scheduleSync(0); });
    setInterval(function () {
      if (document.visibilityState === 'visible') { pollDismissedFromNative(); scheduleSync(0); }
    }, 60000);
  }

  window.PocketLocalNotif = {
    ACK_KEY: ACK_KEY,
    SCHED_KEY: SCHED_KEY,
    PUSH_ENABLED_KEY: PUSH_ENABLED_KEY,
    getPermission: function () { return permState; },
    getPermissionLabel: function () { return isPushActive() ? '켜짐' : '꺼짐'; },
    isPushEnabled: isPushEnabled,
    isEnabled: isPushActive,
    refreshPermission: refreshPermission,
    requestPermission: requestPermission,
    syncNow: syncNow,
    scheduleSync: scheduleSync,
    cancelAll: cancelAll,
    ack: ack,
    isAckedToday: isAckedToday,
    getAckMap: readAck,
    getScheduled: readSched,
    idForKey: idForKey,
    todayStr: todayStr,
    COOLDOWN_PREFIX: COOLDOWN_PREFIX,
    COOLDOWN_MS: COOLDOWN_MS,
    getCooldown: readCooldown,
    cooldownUntil: cooldownUntil,
    isInCooldown: isInCooldown,
    markDelivered: markDelivered,
    markDismissed: markDismissed,
    clearCooldown: clearCooldown,
    pollDismissedFromNative: pollDismissedFromNative,
    __debug: { handleActionPerformed: handleActionPerformed, handleReceived: handleReceived }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
