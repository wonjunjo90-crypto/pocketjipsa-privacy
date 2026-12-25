/* ============================================================
 * 포켓집사 — 📺 리워드(보상형) 광고 브릿지
 * ------------------------------------------------------------
 * · Android 앱: @capacitor-community/admob 네이티브 플러그인(AdMob)
 *   - 설정: www/config.js 의 ADMOB_APP_ID / ADMOB_REWARDED_AD_IDS
 *   - 앱 ID(AndroidManifest APPLICATION_ID)는 scripts/patch-android-template.js 가 주입
 * · 웹 브라우저·E2E 테스트·AdMob 승인 전·로드 실패: 안전한 폴백(보상 통과)
 *   → window.requestRewardedAd(placement) 는 항상
 *     Promise<{ rewarded: boolean, placement, source, adId?, reason? }> 로 끝난다.
 * · placement 예:
 *     'ai_photo_analysis'     → AI 사진 분석 크레딧 +3장
 *     'monthly_budget_advice' → 매월 1일 소비 분석·맞춤 예산 제안
 *     'fridge_recipe'         → 냉장고 남은 재료 제미나이 레시피 3가지 추천
 * ============================================================ */
(function () {
  'use strict';

  var initialized = null;
  var busy = false;

  function cfg() { return window.APP_CONFIG || {}; }

  // 🏠 전용판: 광고 0개 — AdMob 플러그인을 부르지 않고 즉시 통과(보상)로 답한다.
  function adsDisabled() {
    var c = cfg();
    return c.ADS_ENABLED === false || c.EDITION === 'personal' || c.AI_UNLIMITED === true;
  }

  function adIdFor(placement) {
    var c = cfg();
    var ids = c.ADMOB_REWARDED_AD_IDS || {};
    var id = ids[placement] || '';
    if (!id) {
      if (placement === 'monthly_budget_advice') id = c.ADMOB_REWARDED_MONTHLY_AD_ID || c.ADMOB_REWARDED_AI_ID || '';
      else id = c.ADMOB_REWARDED_AI_ID || '';
    }
    return String(id || '').trim();
  }

  // 네이티브 AdMob 플러그인을 찾는다 (Capacitor 6: JS 프록시 또는 native-bridge 직접 호출)
  function nativeAdMob() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      var isNative = false;
      if (typeof cap.isNativePlatform === 'function') isNative = !!cap.isNativePlatform();
      else if (typeof cap.getPlatform === 'function') isNative = cap.getPlatform() !== 'web';
      if (!isNative) return null;

      var plug = cap.Plugins && cap.Plugins.AdMob;
      if (plug && typeof plug.prepareRewardVideoAd === 'function') {
        return {
          kind: 'plugin',
          initialize: function (o) { return plug.initialize(o || {}); },
          requestConsentInfo: (typeof plug.requestConsentInfo === 'function') ? function () { return plug.requestConsentInfo(); } : null,
          showConsentForm: (typeof plug.showConsentForm === 'function') ? function () { return plug.showConsentForm(); } : null,
          prepare: function (o) { return plug.prepareRewardVideoAd(o); },
          show: function () { return plug.showRewardVideoAd(); },
          on: function (ev, cb) {
            var h = plug.addListener(ev, cb);
            return function () {
              try {
                if (h && typeof h.then === 'function') h.then(function (x) { try { x && x.remove && x.remove(); } catch (e) {} });
                else if (h && typeof h.remove === 'function') h.remove();
              } catch (e) {}
            };
          }
        };
      }
      if (typeof cap.nativePromise === 'function' && typeof cap.addListener === 'function') {
        return {
          kind: 'bridge',
          initialize: function (o) { return cap.nativePromise('AdMob', 'initialize', o || {}); },
          requestConsentInfo: function () { return cap.nativePromise('AdMob', 'requestConsentInfo', {}); },
          showConsentForm: function () { return cap.nativePromise('AdMob', 'showConsentForm', {}); },
          prepare: function (o) { return cap.nativePromise('AdMob', 'prepareRewardVideoAd', o); },
          show: function () { return cap.nativePromise('AdMob', 'showRewardVideoAd', {}); },
          on: function (ev, cb) {
            var h = cap.addListener('AdMob', ev, cb);
            return function () { try { if (h && typeof h.remove === 'function') h.remove(); } catch (e) {} };
          }
        };
      }
    } catch (e) {}
    return null;
  }

  function ensureInitialized(admob) {
    if (!initialized) {
      initialized = Promise.resolve().then(function () {
        // 동의(UMP)가 필요한 지역이면 폼을 한 번 띄워 본다 — 실패해도 광고 요청은 계속한다.
        var consent = null;
        if (admob.requestConsentInfo) {
          consent = Promise.resolve().then(function () { return admob.requestConsentInfo(); }).then(function (ci) {
            if (ci && ci.isConsentFormAvailable && ci.status === 'REQUIRED' && admob.showConsentForm) {
              return admob.showConsentForm();
            }
            return ci;
          }).catch(function () { return null; });
        }
        return Promise.resolve(consent).then(function () {
          return admob.initialize({ initializeForTesting: !!cfg().ADMOB_TEST_MODE });
        });
      }).catch(function (e) { initialized = null; throw e; });
    }
    return initialized;
  }

  function fallbackResult(placement, reason, adId, source) {
    return {
      rewarded: true,
      placement: placement,
      source: source || 'fallback',
      reason: reason || 'unavailable',
      adId: adId || ''
    };
  }

  function requestNative(admob, placement, adId) {
    return new Promise(function (resolve) {
      var settled = false;
      var rewarded = false;
      var offs = [];
      var timer = null;
      var afterRewardTimer = null;

      function finish(result) {
        if (settled) return;
        settled = true;
        if (timer) { try { clearTimeout(timer); } catch (e) {} }
        if (afterRewardTimer) { try { clearTimeout(afterRewardTimer); } catch (e) {} }
        offs.forEach(function (off) { try { off(); } catch (e) {} });
        busy = false;
        resolve(result);
      }
      function off(ev, fn) {
        try { offs.push(admob.on(ev, fn)); } catch (e) {}
      }

      // 로드+시청 전체 안전 타임아웃(60초). 끝나면 폴백 보상으로 사용자를 막지 않는다.
      timer = setTimeout(function () {
        finish(fallbackResult(placement, 'timeout', adId));
      }, 60000);

      off('onRewardedVideoAdReward', function () {
        rewarded = true;
        // 보상 이벤트 뒤 닫힘(Dismissed) 이벤트를 기다린다. 혹시 안 오면 8초 뒤 확정.
        if (!afterRewardTimer) {
          afterRewardTimer = setTimeout(function () {
            finish({ rewarded: true, placement: placement, source: 'admob', adId: adId });
          }, 8000);
        }
      });
      off('onRewardedVideoAdDismissed', function () {
        if (rewarded) finish({ rewarded: true, placement: placement, source: 'admob', adId: adId });
        else finish({ rewarded: false, placement: placement, source: 'admob', reason: 'dismissed', adId: adId });
      });
      off('onRewardedVideoAdFailedToLoad', function (err) {
        finish(fallbackResult(placement, 'load_failed', adId, 'fallback'));
        try { console.warn('[PocketAds] rewarded ad load failed → fallback', err && err.message ? err.message : err); } catch (e) {}
      });
      off('onRewardedVideoAdFailedToShow', function (err) {
        finish(fallbackResult(placement, 'show_failed', adId, 'fallback'));
        try { console.warn('[PocketAds] rewarded ad show failed → fallback', err && err.message ? err.message : err); } catch (e) {}
      });

      ensureInitialized(admob).then(function () {
        return admob.prepare({ adId: adId, isTesting: !!cfg().ADMOB_TEST_MODE, npa: false });
      }).then(function () {
        return admob.show();
      }).then(function () {
        // showRewardVideoAd() 는 보상을 받은 순간 resolve 된다.
        rewarded = true;
      }).catch(function (err) {
        busy = false;
        finish(fallbackResult(placement, 'error', adId, 'fallback'));
        try { console.warn('[PocketAds] rewarded ad error → fallback', err && err.message ? err.message : err); } catch (e) {}
      });
    });
  }

  function request(placement) {
    placement = placement || 'ai_photo_analysis';
    window.__lastRewardedAdPlacement = placement;
    var adId = adIdFor(placement);
    if (adsDisabled()) {
      // 전용판: 광고를 띄우지 않고 바로 이용(광고 0건).
      return Promise.resolve({ rewarded: true, placement: placement, source: 'personal', adId: '' });
    }
    var admob = nativeAdMob();
    if (!admob) {
      // 웹/테스트 환경: 즉시 보상 통과(스텁)
      return Promise.resolve({ rewarded: true, placement: placement, source: 'stub', adId: adId });
    }
    if (!adId) return Promise.resolve(fallbackResult(placement, 'no_ad_unit_id', adId));
    if (busy) return Promise.resolve(fallbackResult(placement, 'busy', adId));
    busy = true;
    return requestNative(admob, placement, adId).catch(function () {
      busy = false;
      return fallbackResult(placement, 'error', adId);
    });
  }

  window.PocketRewardedAds = {
    PLACEMENTS: {
      AI_PHOTO_ANALYSIS: 'ai_photo_analysis',
      MONTHLY_BUDGET_ADVICE: 'monthly_budget_advice',
      FRIDGE_RECIPE: 'fridge_recipe'
    },
    request: request,
    adIdFor: adIdFor,
    isNativeAvailable: function () { return adsDisabled() ? false : !!nativeAdMob(); },
    adsDisabled: adsDisabled,
    config: function () {
      var c = cfg();
      return { appId: c.ADMOB_APP_ID || '', aiRewardedId: c.ADMOB_REWARDED_AI_ID || '', testMode: !!c.ADMOB_TEST_MODE, adsEnabled: !adsDisabled() };
    },
    _reset: function () { initialized = null; busy = false; }
  };

  if (typeof window.requestRewardedAd !== 'function') {
    window.requestRewardedAd = function (placement) { return request(placement); };
  }
})();
