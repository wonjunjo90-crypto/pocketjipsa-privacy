/* ============================================================
 * 포켓집사 — 🔔 선제 알림 + 1탭 쿠팡 연결 (proactive-alerts.js) · v1.0.212
 * ------------------------------------------------------------
 *  · "저번보다 비싸짐"   — 같은 바코드의 최근 가격이 이전보다 오르면 → 🛒 쿠팡에서 더 싸게 찾기
 *  · "카드 실적 D-7"     — 카드 실적 마감이 7일 이내인데 목표 미달 → 🛒 쿠팡에서 실적 채우기
 *  · "구독 해지 D-3"     — 구독·해지 메모의 날짜가 3일 이내 → 🛒 쿠팡에서 대안 찾아보기
 *  · "리콜 경보"         — 최근 스캔·등록한 바코드가 회수·판매중지 품목 → 🔎 회수 정보 확인 + 🛒 대체품 찾기
 *  쿠팡 파트너스 태그 AF9461572 · 광고 표기는 카드 하단 1줄 · 0원 로컬 계산(서버 호출 없음)
 * ============================================================ */
(function () {
  'use strict';
  var COUPANG_TAG = 'AF9461572';
  var CARD_ID = 'pjsProactiveAlerts';
  var DISCLOSE = '쿠팡 파트너스 활동의 일환으로 일정액의 수수료를 제공받을 수 있습니다.';

  function ls(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lj(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function p2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function diffDays(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return null; var d = new Date(+m[1], +m[2] - 1, +m[3], 12); var t = new Date(); t.setHours(12, 0, 0, 0); return Math.round((d - t) / 86400000); }
  function won(n) { try { return Math.round(Number(n) || 0).toLocaleString('ko-KR') + '원'; } catch (e) { return String(n) + '원'; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function coupangUrl(q) { return 'https://www.coupang.com/np/search?q=' + encodeURIComponent(String(q || '생필품').trim() || '생필품') + '&sorter=salePriceAsc&lptag=' + COUPANG_TAG; }
  function recallCheckUrl(name) { return 'https://search.naver.com/search.naver?query=' + encodeURIComponent('회수 판매중지 ' + name); }

  function loadTx() {
    var out = [];
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf('tx_') === 0) { var o = lj(k, null); if (o && o.id && !o.deleted) out.push(o); } } } catch (e) {}
    return out;
  }

  /* 1) 저번보다 비싸짐 — bc_price_hist_v1: [..., prev, last] */
  function priceRiseAlerts() {
    var out = [];
    try {
      var hist = lj('bc_price_hist_v1', {}) || {};
      var cache = lj('bc_cache_v1', {}) || {};
      Object.keys(hist).forEach(function (code) {
        var arr = hist[code]; if (!Array.isArray(arr) || arr.length < 2) return;
        var last = arr[arr.length - 1], prev = arr[arr.length - 2];
        if (!last || !prev || !(last.price > 0) || !(prev.price > 0) || last.price <= prev.price) return;
        if (last.at && (Date.now() - Number(last.at)) > 14 * 86400000) return;
        var nm = (cache[code] && cache[code].name) || ('바코드 ' + String(code).slice(-6));
        out.push({
          key: 'price-rise:' + code, icon: '📈',
          text: '저번보다 비싸짐 — ' + nm + ' ' + won(prev.price) + ' → ' + won(last.price) + ' (+' + won(last.price - prev.price) + ')',
          links: [{ label: '🛒 쿠팡에서 더 싸게 찾기', url: coupangUrl(nm), sponsored: true }]
        });
      });
    } catch (e) {}
    return out.slice(0, 2);
  }

  /* 2) 카드 실적 D-7 */
  function cardD7Alerts() {
    var out = [];
    try {
      var T = window.WooriCardTargets; if (!T || typeof T.summary !== 'function') return out;
      var ym = todayIso().slice(0, 7);
      (T.summary(loadTx(), ym) || []).forEach(function (s) {
        if (s.achieved || !s.deadlineNear || !(s.remain > 0)) return;
        out.push({
          key: 'card-d7:' + s.id, icon: '💳',
          text: '카드 실적 D-' + s.daysToEnd + ' — ' + s.name + ' ' + won(s.remain) + ' 남음',
          links: [{ label: '🛒 쿠팡에서 실적 채우기', url: coupangUrl('생필품'), sponsored: true }]
        });
      });
    } catch (e) {}
    return out.slice(0, 2);
  }

  /* 3) 구독 해지 D-3 — subnote_* {title, desc} 안의 날짜 */
  function subCancelAlerts() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i); if (!k || k.indexOf('subnote_') !== 0) continue;
        var n = lj(k, null); if (!n) continue;
        var txt = String(n.title || '') + ' ' + String(n.desc || '');
        if (!/(해지|갱신|만료|종료|취소)/.test(txt)) continue;
        var iso = '';
        var m = /(20\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/.exec(txt);
        if (m) iso = m[1] + '-' + p2(m[2]) + '-' + p2(m[3]);
        if (!iso) { var m2 = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(txt); if (m2) { var y = new Date().getFullYear(); iso = y + '-' + p2(m2[1]) + '-' + p2(m2[2]); var dd0 = diffDays(iso); if (dd0 != null && dd0 < -60) iso = (y + 1) + '-' + p2(m2[1]) + '-' + p2(m2[2]); } }
        if (!iso) continue;
        var dd = diffDays(iso); if (dd == null || dd < 0 || dd > 3) continue;
        out.push({
          key: 'sub-d3:' + k, icon: '🔁',
          text: '구독 해지 ' + (dd === 0 ? '오늘' : 'D-' + dd) + ' — ' + String(n.title || '구독') + ' (' + iso.slice(5) + ')',
          links: [{ label: '🛒 쿠팡에서 대안 찾기', url: coupangUrl(String(n.title || '구독')), sponsored: true }]
        });
      }
    } catch (e) {}
    return out.slice(0, 2);
  }

  /* 4) 리콜 경보 — 최근 스캔·등록 바코드 중 회수·판매중지(현재 회수중) */
  function recallAlerts() {
    var out = [];
    try {
      var BR = window.WooriBarcodeRules; if (!BR || typeof BR.checkRecall !== 'function') return out;
      var cache = lj('bc_cache_v1', {}) || {};
      var codes = Object.keys(cache).slice(0, 60);
      var pending = [];
      codes.forEach(function (c) {
        pending.push(Promise.resolve(BR.checkRecall(c)).then(function (rc) {
          if (!rc || !rc.found) return;
          var top = (rc.items || [])[0] || {};
          var nm = (cache[c] && cache[c].name) || ('바코드 ' + String(c).slice(-6));
          out.push({
            key: 'recall:' + c, icon: rc.active ? '🚨' : 'ℹ️',
            text: (rc.active ? '리콜 경보 — ' : '리콜 이력 — ') + nm + (top.reason ? ' (' + String(top.reason).slice(0, 30) + ')' : ''),
            links: [{ label: '🔎 회수 정보 확인', url: recallCheckUrl(nm), sponsored: false }, { label: '🛒 대체품 찾기', url: coupangUrl(nm), sponsored: true }]
          });
        }).catch(function () {}));
      });
      // 비동기 결과는 다음 refresh 에 반영되도록 전역 캐시에 담는다
      window.__pjsRecallAlertsCache = window.__pjsRecallAlertsCache || { at: 0, items: [] };
      if (Date.now() - window.__pjsRecallAlertsCache.at > 60000) {
        window.__pjsRecallAlertsCache.at = Date.now();
        Promise.all(pending).then(function () {
          out.sort(function (a, b) { return (b.icon === '🚨' ? 1 : 0) - (a.icon === '🚨' ? 1 : 0); });
          window.__pjsRecallAlertsCache.items = out.slice(0, 2);
        }).catch(function () {});
      }
      return window.__pjsRecallAlertsCache.items || [];
    } catch (e) { return out; }
  }

  function listAlerts() {
    return [].concat(priceRiseAlerts(), cardD7Alerts(), subCancelAlerts(), recallAlerts());
  }

  function render() {
    try {
      var hub = document.getElementById('hubLedger'); if (!hub) return;
      var alerts = listAlerts();
      var card = document.getElementById(CARD_ID);
      if (!alerts.length) { if (card && card.parentNode) card.parentNode.removeChild(card); return; }
      if (!card) {
        card = document.createElement('div');
        card.id = CARD_ID;
        card.style.cssText = 'margin:0 0 10px;padding:11px 12px 10px;border-radius:16px;background:#FFFDF6;border:1px solid #EADFB6;box-shadow:0 2px 0 #EFE6C9;font-family:inherit;';
        var anchor = document.getElementById('gamjaTodayStrip');
        if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(card, anchor.nextSibling); else hub.insertBefore(card, hub.firstChild);
      }
      var rows = alerts.map(function (a) {
        var links = (a.links || []).map(function (l) {
          return '<a href="' + l.url + '" target="_blank" rel="' + (l.sponsored ? 'sponsored ' : '') + 'noopener noreferrer" style="flex:0 0 auto;display:inline-flex;align-items:center;height:30px;padding:0 9px;border-radius:9px;background:#EAF3FF;color:#1D4ED8;text-decoration:none;font-size:11.5px;font-weight:800;white-space:nowrap;">' + esc(l.label) + '</a>';
        }).join('');
        return '<div style="display:flex;align-items:center;gap:7px;padding:6px 0;border-top:1px dashed #EFE6C9;font-size:12px;font-weight:800;color:#3A2E0E;line-height:1.4;">' +
          '<span style="flex:1;min-width:0;word-break:keep-all;">' + esc(a.icon + ' ' + a.text) + '</span>' + links + '</div>';
      }).join('');
      card.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12.5px;font-weight:900;color:#6B4E12;">🔔 선제 알림<span style="font-size:10px;font-weight:700;color:#8A7A4A;">미리 알려 드려요</span></div>' + rows +
        '<div style="margin-top:4px;font-size:9.5px;font-weight:600;color:#8A7A4A;line-height:1.35;">' + DISCLOSE + '</div>';
    } catch (e) {}
  }

  function boot() {
    render();
    try { setInterval(render, 5000); } catch (e) {}
    try { document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); }); } catch (e2) {}
    try { window.addEventListener('focus', function () { render(); }); } catch (e3) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.WooriProactiveAlerts = { version: '1.0.212', listAlerts: listAlerts, render: render, coupangUrl: coupangUrl, _priceRise: priceRiseAlerts, _cardD7: cardD7Alerts, _subCancel: subCancelAlerts, _recall: recallAlerts };
})();
