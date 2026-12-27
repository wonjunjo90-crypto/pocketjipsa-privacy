/* ============================================================
 * 포켓집사 — 🏠 Android 홈 화면 위젯 동기화 (WooriWidget)
 * ------------------------------------------------------------
 * · 앱의 [이번 달 남은 예산]을 기기 안 SharedPreferences(PocketWidget 플러그인)에 넣어
 *   홈 화면 4×1 위젯(PocketWidgetProvider)이 바로 보여 주게 한다.
 * · 웹·아이폰 PWA 에서는 localStorage 에 마지막 값만 남긴다 (위젯 없음 · 서버 전송 0).
 * ============================================================ */
(function () {
  'use strict';
  var KEY = 'pocket_widget_state';

  function nativeWidget() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      var platform = '';
      try { platform = (typeof cap.getPlatform === 'function') ? String(cap.getPlatform()) : String(cap.platform || ''); } catch (e) {}
      var isNative = false;
      try { isNative = (typeof cap.isNativePlatform === 'function') ? !!cap.isNativePlatform() : (!!platform && platform !== 'web'); } catch (e) {}
      if (!isNative || platform !== 'android') return null;
      var plug = (cap.Plugins && cap.Plugins.PocketWidget) ? cap.Plugins.PocketWidget : null;
      if (!plug && typeof cap.registerPlugin === 'function') { try { plug = cap.registerPlugin('PocketWidget'); } catch (e) { plug = null; } }
      return plug || null;
    } catch (e) { return null; }
  }

  function sync(state) {
    try {
      var s = state || {};
      var payload = {
        remain: Math.round(Number(s.remain) || 0),
        budget: Math.round(Number(s.budget) || 0),
        spent: Math.round(Number(s.spent) || 0),
        total: Math.round(Number(s.total) || 0),
        today: Math.round(Number(s.today) || 0),
        monthLabel: String(s.monthLabel || ''),
        hasPlan: !!s.hasPlan
      };
      try { localStorage.setItem(KEY, JSON.stringify(payload)); } catch (e) {}
      var plug = nativeWidget();
      if (plug && typeof plug.updateBudget === 'function') {
        try { Promise.resolve(plug.updateBudget(payload)).catch(function () {}); } catch (e2) {}
      } else if (window.Capacitor && typeof window.Capacitor.nativePromise === 'function') {
        try { Promise.resolve(window.Capacitor.nativePromise('PocketWidget', 'updateBudget', payload)).catch(function () {}); } catch (e3) {}
      }
      return payload;
    } catch (e) { return null; }
  }

  window.WooriWidget = {
    version: '1.0.0',
    KEY: KEY,
    sync: sync,
    lastState: function () { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  };
})();
