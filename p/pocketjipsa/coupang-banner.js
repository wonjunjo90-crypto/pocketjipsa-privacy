/* ============================================================
 * 포켓집사 — 🛒 쿠팡 파트너스 다이나믹 배너 (스토어판 전용)
 * ------------------------------------------------------------
 * · 스토어판(EDITION === 'store' 또는 ADS_ENABLED === true)에서만 렌더링한다.
 *   전용판(personal · 광고 OFF)에서는 아무것도 하지 않는다.
 * · 배치: 생활·소모품·차량·영양제·반려동물 탭(📦 팬트리·창고 · 🚗 차량 · 💊 약·영양제 · 🐱 애완동물)
 *   상단 요약 카드(.hub-hero) 바로 아래의 작은 추천 카드 1개 — 탭을 누르자마자
 *   스크롤 없이 첫 화면에 바로 보이고, 아래로 스크롤하면 배너가 위로 올라가며 목록이 이어진다.
 *   탭을 옮겨 다녀도 PartnersCoupang.G 인스턴스는 페이지당 1개만 만들고, 카드 DOM 을
 *   원자적 이동(Element.moveBefore — iframe 재로드 없음, 미지원 WebView 는 insertBefore 폴백)으로
 *   활성 탭의 요약 카드 바로 아래로 옮기며 활성 탭일 때만 보여준다.
 * · 공정위 필수 안내 문구를 배너 바로 아래에 작고 흐린 글씨로 항상 함께 표시한다.
 * · 340×100 배너가 360~390px 모바일 화면에서도 가로 넘침 없이 중앙 정렬되도록
 *   max-width:100%; overflow:hidden 으로 감싼다.
 * · 오프라인·스크립트 로드 실패·광고 미노출 시에도 앱에 에러를 내지 않고
 *   조용히 카드를 숨긴다(30초 뒤 다시 시도).
 * ============================================================ */
(function () {
  'use strict';

  var SCRIPT_SRC = 'https://ads-partners.coupang.com/g.js';
  // 원준님이 발급받은 쿠팡 파트너스 다이나믹 배너 설정 그대로 (container 만 우리 슬롯에 연결)
  var BANNER_OPTIONS = {
    id: 1072462,
    template: 'carousel',
    trackingCode: 'AF9461572',
    width: '340',
    height: '100',
    tsource: ''
  };
  var DISCLOSURE = '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.';
  var TARGET_HUBS = ['pantry', 'car', 'med', 'gamja'];
  var HUB_VIEW_IDS = { pantry: 'hubPantry', car: 'hubCar', med: 'hubMed', gamja: 'hubGamja' };
  var CARD_ID = 'coupangPartnerCard';
  var SLOT_ID = 'coupangPartnerSlot';
  var STYLE_ID = 'coupangPartnerStyle';
  var LOADING_HTML = '<div class="cp-partner-loading">추천 상품을 불러오는 중…</div>';
  var SCRIPT_TIMEOUT_MS = 10000;
  var AD_WAIT_MS = 8000;
  var RETRY_COOLDOWN_MS = 30000;

  var styleInjected = false;
  var state = 'idle';        // idle | loading | ready | failed
  var lastFailAt = 0;
  var gInstance = null;
  var adPollTimer = null;
  var scriptWaitTimer = null;
  var retryTimer = null;
  var cardShown = false;

  function cfg() {
    try { return window.APP_CONFIG || window.WooriConfig || {}; } catch (e) { return {}; }
  }
  function isStoreEdition() {
    var c = cfg();
    return c.EDITION === 'store' || c.ADS_ENABLED === true;
  }
  function activeHub() {
    try {
      var h = document.documentElement && document.documentElement.dataset && document.documentElement.dataset.activeHub;
      if (!h && document.body && document.body.dataset) h = document.body.dataset.activeHub;
      return h || '';
    } catch (e) { return ''; }
  }
  function isTargetHub(name) { return TARGET_HUBS.indexOf(name) >= 0; }

  /* ---------------- 스타일 ---------------- */
  function injectStyles() {
    if (styleInjected || document.getElementById(STYLE_ID)) return;
    styleInjected = true;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      // 카드: 탭 하단의 작은 추천 영역 (v2 유리 카드 톤)
      '#coupangPartnerCard{display:none;margin:0 -8px;padding:13px 5px 10px;border-radius:20px;border:1px solid rgb(255 255 255 / .92);background:rgb(255 255 255 / .84);box-shadow:0 10px 26px rgb(30 70 55 / .09);-webkit-backdrop-filter:blur(14px) saturate(1.1);backdrop-filter:blur(14px) saturate(1.1);text-align:center;}',
      '#coupangPartnerCard.cp-partner-show{display:block;}',
      '#coupangPartnerCard .cp-partner-head{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin:0 2px 8px;font-size:11.5px;font-weight:800;color:#3C554B;line-height:1.3;letter-spacing:-.1px;}',
      '#coupangPartnerCard .cp-partner-badge{font-size:9.5px;font-weight:800;color:#1F7A5C;background:#E7F4EE;border-radius:999px;padding:2px 7px;letter-spacing:.02em;}',
      // 배너 슬롯: 340px 배너가 모바일 360~390px 화면에서도 가로 넘침 없이 가운데 정렬
      '#coupangPartnerCard .cp-partner-slot{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;max-width:100%;min-height:100px;overflow:hidden;}',
      '#coupangPartnerCard.cp-partner-loaded .cp-partner-slot{min-height:0;}',
      '#coupangPartnerCard .cp-partner-slot ins{max-width:100%;}',
      '#coupangPartnerCard .cp-partner-loading{font-size:11.5px;font-weight:600;color:var(--quiet,#586B63);padding:36px 0;line-height:1.4;}',
      '#coupangPartnerCard.cp-partner-loaded .cp-partner-loading{display:none;}',
      // 공정위 필수 안내 문구 (작고 흐린 글씨)
      '#coupangPartnerCard .cp-partner-disclosure{margin:6px 2px 0;font-size:10px;line-height:1.45;font-weight:500;color:var(--faint,#84968E);text-align:center;word-break:keep-all;overflow-wrap:anywhere;letter-spacing:-.05px;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ---------------- 카드 DOM ---------------- */
  function buildCard() {
    var card = document.createElement('section');
    card.id = CARD_ID;
    card.className = 'cp-partner-card';
    card.setAttribute('aria-label', '쿠팡 파트너스 추천 상품');

    var head = document.createElement('div');
    head.className = 'cp-partner-head';
    var title = document.createElement('span');
    title.className = 'cp-partner-title';
    title.textContent = '🛒 살림에 도움되는 추천';
    var badge = document.createElement('span');
    badge.className = 'cp-partner-badge';
    badge.textContent = '쿠팡 파트너스';
    head.appendChild(title);
    head.appendChild(badge);

    var slot = document.createElement('div');
    slot.className = 'cp-partner-slot';
    slot.id = SLOT_ID;
    slot.innerHTML = LOADING_HTML;

    var disclosure = document.createElement('p');
    disclosure.className = 'cp-partner-disclosure';
    disclosure.textContent = DISCLOSURE;

    card.appendChild(head);
    card.appendChild(slot);
    card.appendChild(disclosure);
    return card;
  }

  /** 카드 1개를 만들거나 기존 카드를 돌려준다 (DOM 부착은 placeCard 가 한다). */
  function ensureCard() {
    var existing = document.getElementById(CARD_ID);
    if (existing) return existing;
    return buildCard();
  }

  /** 카드를 활성 대상 탭의 상단 요약 카드(.hub-hero) 바로 아래로 옮긴다.
   *  · Element.moveBefore(지원: Chrome 133+ WebView)는 iframe 을 재로드하지 않고 원자적으로 옮긴다.
   *  · 미지원 WebView 에서는 insertBefore 폴백(시각 배치는 동일). */
  function placeCard(hub) {
    var view = document.getElementById(HUB_VIEW_IDS[hub] || '');
    if (!view) return null;
    var card = ensureCard();
    if (!card) return null;
    var hero = view.querySelector('.hub-hero');
    if (card.parentNode === view && (!hero || card.previousElementSibling === hero)) return card;
    var before = hero ? hero.nextSibling : view.firstChild;
    try {
      if (typeof view.moveBefore === 'function') view.moveBefore(card, before || null);
      else view.insertBefore(card, before || null);
    } catch (e) {
      try { view.insertBefore(card, before || null); } catch (e2) { return null; }
    }
    return card;
  }

  function setShown(show) {
    var card = document.getElementById(CARD_ID);
    cardShown = !!show;
    if (!card) return;
    try { card.classList.toggle('cp-partner-show', !!show); } catch (e) {}
  }

  /* ---------------- 스크립트 로드 ---------------- */
  function loadScript(done) {
    if (window.PartnersCoupang && typeof window.PartnersCoupang.G === 'function') { done(true); return; }

    var settled = false;
    function finish(ok) {
      if (settled) return;
      settled = true;
      if (scriptWaitTimer) { clearTimeout(scriptWaitTimer); scriptWaitTimer = null; }
      done(!!ok);
    }

    var existing = document.querySelector('script[data-coupang-partners="1"]');
    if (existing && existing.dataset.loaded !== '1' && existing.dataset.failed !== '1') {
      // 이전 시도가 아직 로딩 중이면 그 결과를 기다린다.
      scriptWaitTimer = setTimeout(function () { finish(false); }, SCRIPT_TIMEOUT_MS);
      existing.addEventListener('load', function () {
        existing.dataset.loaded = '1';
        finish(!!(window.PartnersCoupang && typeof window.PartnersCoupang.G === 'function'));
      });
      existing.addEventListener('error', function () { existing.dataset.failed = '1'; finish(false); });
      return;
    }
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    var s = document.createElement('script');
    s.src = SCRIPT_SRC;
    s.async = true;
    s.setAttribute('data-coupang-partners', '1');
    scriptWaitTimer = setTimeout(function () { s.dataset.failed = '1'; finish(false); }, SCRIPT_TIMEOUT_MS);
    s.onload = function () {
      s.dataset.loaded = '1';
      finish(!!(window.PartnersCoupang && typeof window.PartnersCoupang.G === 'function'));
    };
    s.onerror = function () {
      s.dataset.failed = '1';
      finish(false);
    };
    (document.head || document.documentElement).appendChild(s);
  }

  /* ---------------- 배너 마운트 ---------------- */
  function bannerVisible() {
    var slot = document.getElementById(SLOT_ID);
    if (!slot) return false;
    var ins = slot.querySelector('ins');
    var iframe = slot.querySelector('iframe');
    if (!ins || !iframe) return false;
    var w = Number(iframe.getAttribute('width') || iframe.width || 0);
    var h = Number(iframe.getAttribute('height') || iframe.height || 0);
    if (!(w > 0 && h > 0)) return false;
    try { return window.getComputedStyle(ins).display !== 'none'; } catch (e) { return true; }
  }

  function clearAdPoll() {
    if (adPollTimer) { clearTimeout(adPollTimer); adPollTimer = null; }
  }

  function fail() {
    clearAdPoll();
    state = 'failed';
    lastFailAt = Date.now();
    gInstance = null;
    try {
      var slot = document.getElementById(SLOT_ID);
      if (slot) slot.innerHTML = LOADING_HTML;
      var card = document.getElementById(CARD_ID);
      if (card) card.classList.remove('cp-partner-loaded');
    } catch (e) {}
    setShown(false);
    // 30초 뒤에도 대상 탭에 있으면 한 번 더 조용히 재시도
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    retryTimer = setTimeout(function () {
      retryTimer = null;
      if (isStoreEdition() && isTargetHub(activeHub()) && state === 'failed') sync();
    }, RETRY_COOLDOWN_MS + 200);
  }

  function waitForAd(card) {
    clearAdPoll();
    var startedAt = Date.now();
    function tick() {
      if (state !== 'ready') return;
      if (bannerVisible()) {
        adPollTimer = null;
        try { card.classList.add('cp-partner-loaded'); } catch (e) {}
        return;
      }
      if (Date.now() - startedAt >= AD_WAIT_MS) { fail(); return; }
      adPollTimer = setTimeout(tick, 350);
    }
    adPollTimer = setTimeout(tick, 350);
  }

  function start() {
    if (state === 'loading' || state === 'ready') { setShown(true); return; }
    var card = placeCard(activeHub());
    if (!card) return;
    state = 'loading';
    gInstance = null;
    var slot = document.getElementById(SLOT_ID);
    if (slot) slot.innerHTML = LOADING_HTML;
    card.classList.remove('cp-partner-loaded');
    setShown(true);

    loadScript(function (ok) {
      if (!ok) { fail(); return; }
      var slotEl = document.getElementById(SLOT_ID);
      if (!slotEl) { fail(); return; }
      try {
        var opts = {
          id: BANNER_OPTIONS.id,
          template: BANNER_OPTIONS.template,
          trackingCode: BANNER_OPTIONS.trackingCode,
          width: BANNER_OPTIONS.width,
          height: BANNER_OPTIONS.height,
          tsource: BANNER_OPTIONS.tsource,
          container: slotEl
        };
        gInstance = new window.PartnersCoupang.G(opts);
      } catch (e) {
        try { console.warn('[coupang-banner] banner init failed:', e); } catch (e2) {}
        fail();
        return;
      }
      state = 'ready';
      waitForAd(card);
    });
  }

  function sync() {
    if (!isStoreEdition()) { setShown(false); return; }
    var hub = activeHub();
    if (!isTargetHub(hub)) { setShown(false); return; }
    var card = placeCard(hub);
    if (!card) return;
    if (state === 'ready' || state === 'loading') {
      setShown(true);
      if (state === 'ready' && card.classList.contains('cp-partner-loaded') && !bannerVisible()) {
        // 숨겨 뒀다가 다시 보일 때 광고가 아직 살아있는지 조용히 확인
      }
      return;
    }
    if (state === 'failed' && (Date.now() - lastFailAt) < RETRY_COOLDOWN_MS) { setShown(false); return; }
    start();
  }

  /* ---------------- 초기화 ---------------- */
  function init() {
    try { injectStyles(); } catch (e) {}
    if (!isStoreEdition()) return;
    try {
      if (window.MutationObserver) {
        var mo = new MutationObserver(function () { try { sync(); } catch (e) {} });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-active-hub'] });
        if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['data-active-hub'] });
      }
    } catch (e) {}
    // 안전망: 탭 전환 이벤트를 놓쳐도 1.5초 안에 따라잡는다 (저비용)
    try {
      setInterval(function () {
        try {
          if (isTargetHub(activeHub())) { if (state !== 'ready' || !cardShown) sync(); }
          else if (cardShown) setShown(false);
        } catch (e) {}
      }, 1500);
    } catch (e) {}
    sync();
  }

  window.WooriCoupangBanner = {
    scriptSrc: SCRIPT_SRC,
    config: BANNER_OPTIONS,
    disclosure: DISCLOSURE,
    targets: TARGET_HUBS.slice(),
    cardId: CARD_ID,
    slotId: SLOT_ID,
    hubViewIds: HUB_VIEW_IDS,
    isStoreEdition: isStoreEdition,
    activeHub: activeHub,
    state: function () { return state; },
    sync: sync
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
