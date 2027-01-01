/* ============================================================
 * 포켓집사 — 📍 오프라인 결제 시 GPS 상점 인식 (v2.0.5 · 전용 실험 · 기본 OFF)
 * ------------------------------------------------------------
 * · 결제 알림이 온 그 순간에만 GPS 1샷(또는 2~5분 내 최근 위치 재사용)을 찍어
 *   실제 오프라인 방문 상점을 확인한다. 상시 추적 0%.
 * · 3겹 온라인/배달 제외 필터: ① 앱 패키지명 ② 문구(PG·배달·온라인…) ③ 카드/삼성페이/지역페이 오프라인 승인 신호
 * · 오차 보정 150m → 250m 범위에서 알림 가맹점명 ↔ 주변 상점명 유사도 매칭.
 * · 4단계 무추측 폴백:
 *     ① 내 기기 단골 좌표(100m) 우선 ② 카카오 로컬 API 키(있으면) / 없으면 OpenStreetMap Overpass(무료)
 *     ③ 상위 1곳 확실 일치 → 자동 확정('오프라인 실방문' 배지) · 2곳↑ 애매 → 후보 칩
 *     ④ 일치 없음 → 추측 금지 · 알림 원문 상호 + '위치 미확인' 회색 칩
 * · 위치 좌표는 기기 내부(localStorage)에만 저장. 외부 서버·AI 전송 0건.
 * ============================================================ */
(function (root) {
  'use strict';
  var VERSION = '1.0.0';
  var SETTINGS_KEY = 'pjs_gps_merchant_v1';
  var REGULARS_KEY = 'pjs_gps_regulars_v1';
  var LAST_LOC_KEY = 'pjs_gps_last_loc_v1';
  var REGULAR_RADIUS_M = 100;
  var RADIUS_M = 150;
  var RADIUS_MAX_M = 250;
  var LOCATION_CACHE_MS = 3 * 60 * 1000;   // 최근 2~5분 내 위치 재사용
  var BADGE_VISITED = '오프라인 실방문';
  var CHIP_UNKNOWN = '위치 미확인';

  function LS() { try { return root.localStorage; } catch (e) { return null; } }
  function readJson(k, fb) { try { var v = LS() && LS().getItem(k); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } }
  function writeJson(k, v) { try { if (LS()) LS().setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }

  /* ---------------- 1) 설정 (기본 OFF · 기기 내 저장) ---------------- */
  function getSettings() {
    var s = readJson(SETTINGS_KEY, null);
    return {
      enabled: !!(s && s.enabled === true),
      kakaoKey: String((s && s.kakaoKey) || '').trim(),
      updatedAt: (s && s.updatedAt) || ''
    };
  }
  function setSettings(patch) {
    var cur = getSettings();
    if (patch && patch.enabled !== undefined) cur.enabled = !!patch.enabled;
    if (patch && patch.kakaoKey !== undefined) cur.kakaoKey = String(patch.kakaoKey || '').trim();
    cur.updatedAt = new Date().toISOString();
    writeJson(SETTINGS_KEY, cur);
    return cur;
  }
  function isEnabled() { return getSettings().enabled === true; }

  /* ---------------- 2) 3겹 온라인/배달 제외 필터 ---------------- */
  var ONLINE_PACKAGES = [
    'com.sampleapp', 'com.woowahan.baemin', 'com.baemin', 'com.baemin.order',
    'com.coupang.mobile', 'com.coupang', 'com.coupangeats', 'kr.co.yogiyo', 'com.yogiyo',
    'com.nhn.android.search', 'com.naver.search', 'com.nhn.android.shopping', 'com.naver.mobile',
    'com.ssg', 'com.ssg.ssg', 'com.ssg.service', 'kr.co.gmarket', 'com.ebay.kr.gmarket',
    'com.elevenst', 'com.elevenst.service', 'com.tmon', 'com.wemakeprice', 'com.coupang.seller',
    'com.kakao.talk.shopping', 'com.kakaoshopping', 'com.skt.shopping', 'com.lotte.smartorder',
    'com.lotte.smartstore', 'com.lottemembers.android', 'com.hmallapp', 'com.zigzag.android',
    'com.ably', 'com.bunjang', 'com.danawa', 'com.skt.tworld', 'com.oliveyoung', 'com.cj.oliveyoung',
    'com.coupang.pay', 'com.coupangeats.partner'
  ];
  // 앱 이름/패키지에 들어가면 온라인·배달로 보는 조각
  var ONLINE_APP_RE = /(baemin|배달의민족|배민|coupang|쿠팡|yogiyo|요기요|naver|네이버|ssg|쓱|gmarket|지마켓|11번가|elevenst|위메프|wemakeprice|티몬|tmon|스마트스토어|smartstore|zigzag|지그재그|올리브영|oliveyoung|무신사|musinsa|쿠팡이츠|마켓컬리|컬리|kurly|토스쇼핑|toss\s*shopping)/i;
  // 결제 문구에서 온라인·배달·PG를 나타내는 조각
  var ONLINE_TEXT_RE = /(PG|KG\s*이니시스|이니시스|나이스페이|나이스정보통신|NICE\s*pay|KCP|NHN\s*KCP|토스페이먼츠|토스페이|스마트스토어|배달|배달의민족|배민|요기요|쿠팡이츠|쿠팡페이|쿠팡|네이버페이|네이버쇼핑|카카오페이|카카오\s*쇼핑|온라인|인터넷|웹결제|앱결제|정기결제|구독|SSG|쓱페이|11번가|G마켓|지마켓|옥션|위메프|티몬|마켓컬리|컬리페이|무신사페이|토스쇼핑)/i;
  // 오프라인 실물 결제 신호 (카드·삼성페이·지역화폐 승인) — 앱 이름(예: 신한카드)의 '카드' 단어만으로는 신호로 보지 않는다
  var OFFLINE_PAY_RE = /(승인|결제|사용|출금|충전|이체)(?:이|가)?\s*(완료|되었|내역)?|\[(?:출금|입금|승인|결제)\]|일시불|할부\s*\d|삼성\s*페이|삼성월렛|지역화폐|지역사랑상품권|여수페이|섬섬여수페이|온누리|동백전|인천e음/i;

  function isOnlinePackage(pkg) {
    var p = String(pkg || '').trim().toLowerCase();
    if (!p) return false;
    for (var i = 0; i < ONLINE_PACKAGES.length; i++) if (p === ONLINE_PACKAGES[i] || p.indexOf(ONLINE_PACKAGES[i] + '.') === 0) return true;
    return ONLINE_APP_RE.test(p);
  }
  function isOnlineText(text) {
    var s = String(text || '');
    if (!s.trim()) return false;
    return ONLINE_TEXT_RE.test(s);
  }
  function isOfflinePaymentSignal(text) {
    var s = String(text || '');
    if (!s.trim()) return false;
    if (isOnlineText(s)) return false;
    return OFFLINE_PAY_RE.test(s);
  }
  /** 3겹 필터 한 번에 — { eligible, tag:'online'|'not_signal'|'offline', reason } */
  function classifyNotification(n) {
    n = n || {};
    var pkg = String(n.pkg || n.package || '');
    var app = String(n.app || '');
    var text = String(n.text || '') + '\n' + String(n.title || '') + '\n' + String(n.merchant || '');
    if (isOnlinePackage(pkg) || (app && ONLINE_APP_RE.test(app))) return { eligible: false, tag: 'online', reason: 'online_package' };
    if (isOnlineText(text)) return { eligible: false, tag: 'online', reason: 'online_text' };
    // 결제 신호는 알림 본문 + 가맹점 상호에서만 판정(앱 이름의 '카드' 단어 오탐 차단)
    var body = String(n.text || '') + '\n' + String(n.merchant || '');
    if (!isOfflinePaymentSignal(body)) return { eligible: false, tag: 'not_signal', reason: 'not_offline_signal' };
    return { eligible: true, tag: 'offline', reason: 'offline_card_or_pay' };
  }

  /* ---------------- 3) 위치 계산·유사도 ---------------- */
  function haversineMeters(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    var toRad = function (d) { return d * Math.PI / 180; };
    var dLat = toRad(Number(lat2) - Number(lat1));
    var dLng = toRad(Number(lng2) - Number(lng1));
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(Number(lat1))) * Math.cos(toRad(Number(lat2))) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
  }
  function normalizeMerchantName(s) {
    return String(s || '')
      .replace(/\((?:주|유|사|재|합|협)\)|주식회사|유한회사|㈜|㈔/g, '')
      .replace(/(?:제?\s*\d+\s*)?(?:호점|지점|점)$/g, '')
      .replace(/\b(?:점|지점)\b/g, '')
      .replace(/\s+/g, '')
      .replace(/[!@#$%^&*_=+|\/?:;"'<>.,~`\-\[\]{}()·]/g, '')
      .toLowerCase();
  }
  function bigrams(s) {
    var out = {};
    for (var i = 0; i < s.length - 1; i++) { var g = s.slice(i, i + 2); out[g] = (out[g] || 0) + 1; }
    return out;
  }
  /** 0~1 유사도: 정규화 동일(1.0) · 포함관계(0.75~0.9) · 2글자 bigram Dice */
  function nameSimilarity(a, b) {
    var x = normalizeMerchantName(a), y = normalizeMerchantName(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    if (x.length >= 2 && y.length >= 2 && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0)) {
      var ratio = Math.min(x.length, y.length) / Math.max(x.length, y.length);
      return Math.max(0.75, Math.min(0.95, 0.7 + ratio * 0.3));
    }
    if (x.length < 2 || y.length < 2) return x.charAt(0) === y.charAt(0) ? 0.4 : 0;
    var bx = bigrams(x), by = bigrams(y), inter = 0, total = 0, k;
    for (k in bx) if (bx.hasOwnProperty(k)) { total += bx[k]; inter += Math.min(bx[k], by[k] || 0); }
    for (k in by) if (by.hasOwnProperty(k)) total += by[k];
    return total ? Math.round((2 * inter / total) * 100) / 100 : 0;
  }

  /* ---------------- 4) 단골 가게 좌표 (기기 내 영구 기억 · 100m) ---------------- */
  function getRegulars() {
    var arr = readJson(REGULARS_KEY, []);
    return Array.isArray(arr) ? arr : [];
  }
  function saveRegular(item) {
    item = item || {};
    var name = String(item.name || '').trim();
    var lat = Number(item.lat), lng = Number(item.lng);
    if (!name || !isFinite(lat) || !isFinite(lng)) return null;
    var arr = getRegulars();
    var norm = normalizeMerchantName(name);
    var existing = null;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && (arr[i].id === item.id || normalizeMerchantName(arr[i].name) === norm)) { existing = arr[i]; break; }
    }
    if (existing) {
      existing.name = name; existing.lat = lat; existing.lng = lng; existing.alias = item.alias || existing.alias || ''; existing.updatedAt = new Date().toISOString();
      writeJson(REGULARS_KEY, arr);
      return existing;
    }
    var rec = { id: 'rg_' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), name: name, alias: String(item.alias || ''), lat: lat, lng: lng, radius: REGULAR_RADIUS_M, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    arr.push(rec);
    writeJson(REGULARS_KEY, arr);
    return rec;
  }
  function updateRegular(id, patch) {
    var arr = getRegulars();
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].id === id) {
        if (patch && patch.name !== undefined && String(patch.name || '').trim()) arr[i].name = String(patch.name).trim();
        if (patch && patch.alias !== undefined) arr[i].alias = String(patch.alias || '').trim();
        if (patch && isFinite(Number(patch.lat))) arr[i].lat = Number(patch.lat);
        if (patch && isFinite(Number(patch.lng))) arr[i].lng = Number(patch.lng);
        arr[i].updatedAt = new Date().toISOString();
        writeJson(REGULARS_KEY, arr);
        return arr[i];
      }
    }
    return null;
  }
  function removeRegular(id) {
    var arr = getRegulars();
    var out = arr.filter(function (x) { return x && x.id !== id; });
    if (out.length === arr.length) return false;
    writeJson(REGULARS_KEY, out);
    return true;
  }
  /** ① 단골 좌표 100m 안에서 알림 상호와 유사한 단골 찾기 */
  function findRegularNear(merchant, lat, lng) {
    if (!isFinite(Number(lat)) || !isFinite(Number(lng))) return null;
    var arr = getRegulars(), best = null;
    for (var i = 0; i < arr.length; i++) {
      var r = arr[i]; if (!r) continue;
      var d = haversineMeters(lat, lng, r.lat, r.lng);
      if (d > (Number(r.radius) || REGULAR_RADIUS_M)) continue;
      var sim = Math.max(nameSimilarity(merchant, r.name), nameSimilarity(merchant, r.alias || ''));
      if (sim < 0.45 && String(merchant || '').trim()) continue;
      if (!best || d < best.distance) best = { regular: r, distance: d, similarity: sim };
    }
    return best;
  }

  /* ---------------- 5) 위치 1샷 (2~5분 캐시 재사용 · 외부 전송 0) ---------------- */
  function getLastLocation() {
    var o = readJson(LAST_LOC_KEY, null);
    if (!o || !isFinite(Number(o.lat)) || !isFinite(Number(o.lng))) return null;
    return { lat: Number(o.lat), lng: Number(o.lng), at: Number(o.at) || 0 };
  }
  function setLastLocation(lat, lng, at) { writeJson(LAST_LOC_KEY, { lat: Number(lat), lng: Number(lng), at: at || Date.now() }); }
  /**
   * captureLocation({ cacheMs, timeoutMs, getPos })
   *  · 최근 2~5분 내 저장된 lastLocation 이 있으면 재사용(배터리 절약 · GPS 1샷 유지)
   *  · 아니면 getCurrentPosition 1회만 호출 (상시 추적 없음)
   */
  function captureLocation(opts) {
    opts = opts || {};
    var cacheMs = opts.cacheMs != null ? Number(opts.cacheMs) : LOCATION_CACHE_MS;
    var now = opts.now != null ? Number(opts.now) : Date.now();
    if (!opts.force) {
      var last = getLastLocation();
      if (last && now - last.at >= 0 && now - last.at <= cacheMs) return Promise.resolve({ lat: last.lat, lng: last.lng, source: 'cache', ageMs: now - last.at });
    }
    var getPos = opts.getPos;
    if (typeof getPos !== 'function') {
      try {
        if (root.navigator && root.navigator.geolocation && typeof root.navigator.geolocation.getCurrentPosition === 'function') {
          getPos = function (ok, err) { root.navigator.geolocation.getCurrentPosition(ok, err, { enableHighAccuracy: false, timeout: Number(opts.timeoutMs) || 4000, maximumAge: 0 }); };
        }
      } catch (e) { getPos = null; }
    }
    if (typeof getPos !== 'function') return Promise.resolve(null);
    var timeoutMs = Number(opts.timeoutMs) || 4000;
    return new Promise(function (resolve) {
      var settled = false;
      var tm = setTimeout(function () { if (!settled) { settled = true; resolve(null); } }, timeoutMs + 150);
      try {
        getPos(function (pos) {
          if (settled) return; settled = true; clearTimeout(tm);
          try {
            var lat = Number(pos && pos.coords && pos.coords.latitude), lng = Number(pos && pos.coords && pos.coords.longitude);
            if (!isFinite(lat) || !isFinite(lng)) { resolve(null); return; }
            setLastLocation(lat, lng, opts.now != null ? Number(opts.now) : Date.now());
            resolve({ lat: lat, lng: lng, source: 'gps', accuracy: Number(pos && pos.coords && pos.coords.accuracy) || 0 });
          } catch (e2) { resolve(null); }
        }, function () { if (!settled) { settled = true; clearTimeout(tm); resolve(null); } });
      } catch (e1) { if (!settled) { settled = true; clearTimeout(tm); resolve(null); } }
    });
  }

  /* ---------------- 6) 주변 상점 조회 (카카오 로컬 API → 없으면 OSM Overpass) ---------------- */
  function getFetch(opts) { return (opts && typeof opts.fetch === 'function') ? opts.fetch : (typeof root.fetch === 'function' ? root.fetch.bind(root) : null); }
  function kakaoNearby(lat, lng, radius, key, opts) {
    var f = getFetch(opts); if (!f || !key) return Promise.resolve(null);
    // 카카오 로컬: 카테고리 검색(FD6 음식점 · CE7 카페 · CS2 편의점)을 반경 내 거리순으로
    var cats = ['FD6', 'CE7', 'CS2'];
    var out = [], seen = {};
    var chain = Promise.resolve();
    cats.forEach(function (cat) {
      chain = chain.then(function () {
        var url = 'https://dapi.kakao.com/v2/local/search/category.json?category_group_code=' + cat + '&x=' + encodeURIComponent(lng) + '&y=' + encodeURIComponent(lat) + '&radius=' + Math.min(2000, Math.max(1, Number(radius) || 150)) + '&sort=distance&size=15';
        return Promise.resolve(f(url, { headers: { Authorization: 'KakaoAK ' + key } })).then(function (res) {
          if (!res) return null;
          return (typeof res.json === 'function') ? res.json() : res;
        }).then(function (data) {
          var docs = (data && data.documents) || [];
          docs.forEach(function (d) {
            var nm = String(d.place_name || '').trim(); if (!nm) return;
            var id = String(d.id || nm);
            if (seen[id]) return; seen[id] = 1;
            var px = Number(d.y), py = Number(d.x);
            var dist = Number(d.distance);
            if (!isFinite(dist)) dist = haversineMeters(lat, lng, px, py);
            if (dist <= Number(radius) + 1) out.push({ name: nm, lat: px, lng: py, distance: Math.round(dist), category: String(d.category_name || ''), source: 'kakao' });
          });
        }).catch(function () {});
      });
    });
    return chain.then(function () { out.sort(function (a, b) { return a.distance - b.distance; }); return out; });
  }
  function osmNearby(lat, lng, radius, opts) {
    var f = getFetch(opts); if (!f) return Promise.resolve(null);
    var q = '[out:json][timeout:8];(node["name"](around:' + radius + ',' + lat + ',' + lng + ');way["name"](around:' + radius + ',' + lat + ',' + lng + '););out center 40;';
    var url = 'https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q);
    return Promise.resolve(f(url)).then(function (res) { return res && typeof res.json === 'function' ? res.json() : res; }).then(function (data) {
      var els = (data && data.elements) || [];
      var out = [];
      els.forEach(function (e) {
        var nm = String((e && e.tags && e.tags.name) || '').trim(); if (!nm) return;
        var isShop = e.tags && (e.tags.shop || e.tags.amenity || e.tags.craft || e.tags.office || e.tags.leisure || e.tags.tourism);
        if (!isShop) return;
        var px = Number(e.lat != null ? e.lat : (e.center && e.center.lat)), py = Number(e.lon != null ? e.lon : (e.center && e.center.lon));
        if (!isFinite(px) || !isFinite(py)) return;
        var dist = haversineMeters(lat, lng, px, py);
        if (dist <= radius + 1) out.push({ name: nm, lat: px, lng: py, distance: Math.round(dist), category: String((e.tags && (e.tags.shop || e.tags.amenity)) || ''), source: 'osm' });
      });
      out.sort(function (a, b) { return a.distance - b.distance; });
      return out;
    }).catch(function () { return null; });
  }
  /** 주변 상점: ① 카카오 키 있으면 카카오(무료) → 실패·0건이면 OSM Overpass(무료 폴백) */
  function lookupNearby(lat, lng, radius, opts) {
    opts = opts || {};
    if (opts.places && Array.isArray(opts.places)) return Promise.resolve(opts.places);   // 테스트 주입
    var key = opts.kakaoKey != null ? String(opts.kakaoKey) : getSettings().kakaoKey;
    var kakaoP = key ? kakaoNearby(lat, lng, radius, key, opts) : Promise.resolve(null);
    return kakaoP.then(function (list) {
      if (list && list.length) return { places: list, source: 'kakao' };
      return osmNearby(lat, lng, radius, opts).then(function (lst2) { return { places: lst2 || [], source: 'osm' }; });
    });
  }

  /* ---------------- 7) 오차 보정 매칭 & 4단계 무추측 폴백 ---------------- */
  /**
   * matchMerchant({ merchant, lat, lng, opts }) → Promise<result>
   * result.status: 'confirmed'(자동 확정) | 'candidates'(후보 2~3개 칩) | 'unverified'(위치 미확인 폴백)
   */
  function matchMerchant(input) {
    input = input || {};
    var merchant = String(input.merchant || '').trim();
    var lat = Number(input.lat), lng = Number(input.lng);
    var opts = input.opts || {};
    if (!isFinite(lat) || !isFinite(lng)) return Promise.resolve(unverifiedResult(merchant, false, null));
    // ① 내 기기 단골 좌표(100m) 우선 — 지도 DB 없이도 자동 확정
    var reg = findRegularNear(merchant, lat, lng);
    if (reg) {
      return Promise.resolve({ status: 'confirmed', source: 'regular', badge: BADGE_VISITED, store: { name: reg.regular.name, lat: reg.regular.lat, lng: reg.regular.lng }, distance: reg.distance, similarity: reg.similarity, candidates: [], location: { lat: lat, lng: lng } });
    }
    // ② 주변 상점 조회 (150m → 필요 시 250m 확장)
    var radius1 = Number(opts.radius) || RADIUS_M;
    var radius2 = Math.max(radius1, Number(opts.radiusMax) || RADIUS_MAX_M);
    function tryRadius(radius, useMax) {
      return lookupNearby(lat, lng, radius, opts).then(function (res) {
        var places = (res && res.places) || [];
        var scored = places.map(function (p) {
          var d = isFinite(Number(p.distance)) ? Number(p.distance) : Math.round(haversineMeters(lat, lng, p.lat, p.lng));
          return { name: p.name, lat: p.lat, lng: p.lng, category: p.category || '', source: p.source || (res && res.source) || 'osm', distance: d, similarity: nameSimilarity(merchant, p.name) };
        }).filter(function (p) { return p.similarity > 0; }).sort(function (a, b) { return (b.similarity - a.similarity) || (a.distance - b.distance); });
        return { scored: scored, source: (res && res.source) || 'osm' };
      });
    }
    return tryRadius(radius1, false).then(function (r1) {
      var top = r1.scored[0];
      // 150m 안에 확실한 후보(0.55+)가 없으면 실내·지하 오차를 감안해 250m 한 번 더
      if ((!top || top.similarity < 0.55) && radius2 > radius1) {
        return tryRadius(radius2, true).then(function (r2) {
          var merged = r1.scored.concat(r2.scored);
          var seen = {}, uniq = [];
          merged.sort(function (a, b) { return (b.similarity - a.similarity) || (a.distance - b.distance); });
          uniq = merged.filter(function (p) { var k = normalizeMerchantName(p.name) + '|' + Math.round(p.lat * 1e4) + '|' + Math.round(p.lng * 1e4); if (seen[k]) return false; seen[k] = 1; return true; });
          return decide(uniq, r2.source, radius2);
        });
      }
      return decide(r1.scored, r1.source, radius1);
    });
    function decide(scored, src, usedRadius) {
      var top = scored[0], second = scored[1];
      if (top && top.similarity >= 0.55 && (!second || second.similarity < 0.42 || (top.similarity - second.similarity) >= 0.12)) {
        return { status: 'confirmed', source: src, badge: BADGE_VISITED, store: { name: top.name, lat: top.lat, lng: top.lng, category: top.category }, distance: top.distance, similarity: top.similarity, candidates: [], location: { lat: lat, lng: lng }, radiusUsed: usedRadius };
      }
      var cands = scored.filter(function (p) { return p.similarity >= 0.34; }).slice(0, 3);
      if (cands.length >= 2 || (cands.length === 1 && top.similarity >= 0.42)) {
        // 2곳↑ 또는 애매 → 추측하지 않고 후보 칩 제시
        if (cands.length === 1) { var cp = [cands[0]]; var topC = scored[0]; if (topC && topC !== cands[0]) cp.push(topC); cands = cp.slice(0, 3); }
        return { status: 'candidates', source: src, badge: '', store: null, candidates: cands.map(function (c) { return { name: c.name, lat: c.lat, lng: c.lng, distance: c.distance, similarity: c.similarity, category: c.category }; }), location: { lat: lat, lng: lng }, radiusUsed: usedRadius };
      }
      // ④ 일치 없음/신뢰도 미달 → 엉뚱한 옆집 추측 금지
      return unverifiedResult(merchant, true, { lat: lat, lng: lng });
    }
  }
  function unverifiedResult(merchant, locationKnown, location) {
    return { status: 'unverified', source: '', badge: '', chip: CHIP_UNKNOWN, merchantFinal: String(merchant || '').trim(), store: null, candidates: [], locationKnown: !!locationKnown, location: location || null };
  }

  /* ---------------- 8) 결제 알림 1건 전체 파이프라인 ---------------- */
  function saveTxGps(txId, gps) {
    if (!txId) return null;
    try {
      var L = LS(); if (!L) return null;
      var key = null;
      if (L.getItem(txId)) key = txId;
      else {
        for (var i = 0; i < L.length; i++) { var k = L.key(i); if (!k || k.indexOf('tx_') !== 0) continue; var o = readJson(k, null); if (o && String(o.id || k) === String(txId)) { key = k; break; } }
      }
      if (!key) return null;
      var tx = readJson(key, null); if (!tx) return null;
      tx.gpsMerchant = gps;
      if (gps && gps.status === 'confirmed') { tx.offlineVisit = true; tx.gpsBadge = BADGE_VISITED; }
      else if (gps && gps.status === 'unverified') { tx.offlineVisit = false; tx.gpsChip = CHIP_UNKNOWN; }
      else if (gps && gps.status === 'candidates') { tx.gpsChip = '후보 선택 대기'; }
      writeJson(key, tx);
      return tx;
    } catch (e) { return null; }
  }

  /**
   * handleNotification({ pkg, app, title, text, merchant, txId, opts }) → Promise<result>
   *  · 설정 OFF(기본)면 아무것도 하지 않는다(skipped:'disabled').
   *  · 온라인/배달/비결제 신호면 GPS 를 아예 켜지 않는다(skipped:'online' 등).
   */
  function handleNotification(n) {
    n = n || {};
    if (!isEnabled()) return Promise.resolve({ skipped: true, reason: 'disabled' });
    var cls = classifyNotification(n);
    if (!cls.eligible) return Promise.resolve({ skipped: true, reason: cls.reason, tag: cls.tag });
    var opts = n.opts || {};
    var merchant = String(n.merchant || n.title || '').trim();
    var useLoc = opts.location;
    var locP = useLoc ? Promise.resolve(useLoc) : captureLocation(opts);
    return locP.then(function (loc) {
      if (!loc) return { status: 'unverified', source: '', badge: '', chip: CHIP_UNKNOWN, merchantFinal: merchant, store: null, candidates: [], locationKnown: false, location: null, saved: false };
      return matchMerchant({ merchant: merchant, lat: loc.lat, lng: loc.lng, opts: opts }).then(function (mr) {
        mr.location = { lat: loc.lat, lng: loc.lng };
        mr.locationSource = loc.source;
        mr.locationKnown = true;
        if (mr.status === 'confirmed' && mr.store) {
          // 1회 확정 → 좌표 100m + 알림 상호를 단골로 영구 기억 (다음부터 100% 자동)
          try { saveRegular({ name: mr.store.name || merchant, alias: merchant, lat: mr.store.lat != null ? mr.store.lat : loc.lat, lng: mr.store.lng != null ? mr.store.lng : loc.lng }); } catch (eRg) {}
          mr.merchantFinal = mr.store.name || merchant;
        } else if (mr.status === 'unverified') {
          mr.merchantFinal = merchant;   // 원문 상호 그대로 · 추측 0
        }
        if (n.txId) saveTxGps(n.txId, mr);
        mr.saved = !!n.txId;
        return mr;
      });
    });
  }
  /** 후보 칩 1탭 선택 → 확정 + 단골 영구 기억 + tx 반영 */
  function chooseCandidate(txId, index) {
    try {
      var L = LS(), key = null, tx = null;
      for (var i = 0; i < L.length; i++) { var k = L.key(i); if (!k || k.indexOf('tx_') !== 0) continue; var o = readJson(k, null); if (o && String(o.id || k) === String(txId)) { key = k; tx = o; break; } }
      if (!tx && L.getItem(txId)) { key = txId; tx = readJson(key, null); }
      if (!tx || !tx.gpsMerchant) return null;
      var cand = (tx.gpsMerchant.candidates || [])[Number(index) || 0]; if (!cand) return null;
      var gps = { status: 'confirmed', source: tx.gpsMerchant.source || 'candidate', badge: BADGE_VISITED, store: { name: cand.name, lat: cand.lat, lng: cand.lng }, distance: cand.distance, similarity: cand.similarity, candidates: [], location: tx.gpsMerchant.location || null, confirmedBy: 'candidate' };
      tx.gpsMerchant = gps; tx.offlineVisit = true; tx.gpsBadge = BADGE_VISITED; delete tx.gpsChip;
      writeJson(key, tx);
      var loc = gps.location || { lat: cand.lat, lng: cand.lng };
      saveRegular({ name: cand.name, alias: tx.title || '', lat: loc.lat, lng: loc.lng });
      return tx;
    } catch (e) { return null; }
  }
  /** "가게 이름 적어 두기" 1회 입력 → 좌표 100m + 알림 상호 영구 단골 기억 */
  function nameRegularForTx(txId, storeName) {
    try {
      var nm = String(storeName || '').trim(); if (!nm) return null;
      var L = LS(), key = null, tx = null;
      for (var i = 0; i < L.length; i++) { var k = L.key(i); if (!k || k.indexOf('tx_') !== 0) continue; var o = readJson(k, null); if (o && String(o.id || k) === String(txId)) { key = k; tx = o; break; } }
      if (!tx && L.getItem(txId)) { key = txId; tx = readJson(key, null); }
      var loc = tx && tx.gpsMerchant && tx.gpsMerchant.location;
      var reg = loc ? saveRegular({ name: nm, alias: (tx && tx.title) || '', lat: loc.lat, lng: loc.lng }) : null;
      if (tx) {
        tx.gpsMerchant = Object.assign({}, tx.gpsMerchant || {}, { status: tx.gpsMerchant && tx.gpsMerchant.location ? 'confirmed' : 'unverified', store: reg ? { name: nm, lat: reg.lat, lng: reg.lng } : null, badge: loc ? BADGE_VISITED : '', chip: loc ? '' : CHIP_UNKNOWN, confirmedBy: 'manual_name' });
        if (loc) { tx.offlineVisit = true; tx.gpsBadge = BADGE_VISITED; delete tx.gpsChip; }
        writeJson(key, tx);
      }
      return reg || tx || null;
    } catch (e) { return null; }
  }
  function clearLocationCache() { try { if (LS()) LS().removeItem(LAST_LOC_KEY); } catch (e) {} }

  /* ---------------- 9) 설정 카드 UI (알림 자동 기입 시트 안 · HTML 문자열) ---------------- */
  function settingsCardHtml() {
    var s = getSettings();
    return '' +
      '<div id="notifGpsBox" style="border:1px solid rgb(148 163 184 / .32);background:var(--fill,#f3f4f6);border-radius:12px;padding:10px 12px;margin-bottom:10px;">' +
        '<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:800;cursor:pointer;">' +
          '<input type="checkbox" id="notifGpsToggle" style="width:18px;height:18px;"' + (s.enabled ? ' checked' : '') + '>' +
          '<span>📍 오프라인 결제 시 GPS 상점 인식 <span style="font-weight:700;color:var(--quiet,#5B6170);font-size:11px;">(전용 실험 · 기본 OFF)</span></span>' +
        '</label>' +
        '<div style="font-size:11px;line-height:1.5;color:var(--quiet,#5B6170);margin-top:4px;">켜면 카드·삼성페이·지역페이 <b>오프라인 승인 알림이 온 순간에만</b> GPS를 1번 찍어 실제 방문 상점을 확인해요. 배달·온라인 결제는 3겹 필터로 제외되고, <b>위치 좌표는 기기 안에만 저장</b>(외부 서버·AI 전송 0건)돼요.</div>' +
        '<div style="display:flex;gap:6px;align-items:center;margin-top:8px;">' +
          '<input class="input" id="notifGpsKakaoKey" type="text" inputmode="text" autocomplete="off" placeholder="카카오 로컬 REST API 키 (선택 · 없으면 OSM 무료 조회)" value="' + String(s.kakaoKey || '').replace(/"/g, '&quot;') + '" style="flex:1 1 auto;min-width:0;height:38px;font-size:12px;">' +
          '<button type="button" class="btn-soft" id="notifGpsKakaoSaveBtn" style="flex:0 0 auto;height:38px;padding:0 10px;font-size:12px;font-weight:800;">저장</button>' +
        '</div>' +
        '<div id="notifGpsKakaoNote" style="font-size:11px;color:var(--quiet,#5B6170);margin-top:4px;line-height:1.45;"></div>' +
        '<div style="font-size:12px;font-weight:800;margin-top:10px;margin-bottom:4px;">🏪 내 단골 가게 좌표 목록 <span id="notifGpsRegularCount" style="font-weight:700;color:var(--quiet,#5B6170);font-size:11px;"></span></div>' +
        '<div id="notifGpsRegularList" style="display:flex;flex-direction:column;gap:6px;"></div>' +
        '<div id="notifGpsStatusLine" style="font-size:11px;color:var(--quiet,#5B6170);margin-top:6px;line-height:1.45;"></div>' +
      '</div>';
  }
  function escHtml(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function resolveContainer(rootEl) {
    if (rootEl && typeof rootEl.querySelector === 'function') return rootEl;
    return root.document;
  }
  function renderSettings(rootEl) {
    var c = resolveContainer(rootEl);
    var box = c && c.querySelector ? c.querySelector('#notifGpsBox') : null; if (!box) return;
    var s = getSettings();
    var tg = box.querySelector('#notifGpsToggle'); if (tg) tg.checked = s.enabled;
    var kk = box.querySelector('#notifGpsKakaoKey'); if (kk && root.document.activeElement !== kk) kk.value = s.kakaoKey || '';
    var note = box.querySelector('#notifGpsKakaoNote'); if (note) note.textContent = s.kakaoKey ? '🔑 카카오 로컬 키 저장됨 — 주변 상점 조회를 카카오로 먼저 해요 (무료).' : '키 없이도 OpenStreetMap(무료)으로 조회해요. 동네 상점은 카카오 키가 있으면 더 정확해요.';
    var list = box.querySelector('#notifGpsRegularList'), arr = getRegulars();
    var cnt = box.querySelector('#notifGpsRegularCount'); if (cnt) cnt.textContent = arr.length ? ('(' + arr.length + '곳)') : '(없음)';
    if (list) {
      list.innerHTML = arr.length ? arr.map(function (r) {
        return '<div data-gps-regular="' + escHtml(r.id) + '" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;background:#fff;border:1px solid rgb(148 163 184 / .3);border-radius:10px;padding:6px 8px;">' +
          '<span style="flex:1 1 120px;min-width:0;font-size:12px;font-weight:800;">' + escHtml(r.name) + (r.alias && r.alias !== r.name ? ' <span style="font-weight:600;color:var(--quiet,#5B6170);font-size:11px;">(' + escHtml(r.alias) + ')</span>' : '') + '</span>' +
          '<span style="font-size:10.5px;color:var(--quiet,#5B6170);">' + Number(r.lat).toFixed(4) + ',' + Number(r.lng).toFixed(4) + ' · ' + REGULAR_RADIUS_M + 'm</span>' +
          '<button type="button" class="btn-soft" data-gps-regular-edit="' + escHtml(r.id) + '" style="height:28px;padding:0 8px;font-size:11px;font-weight:800;">✏️ 수정</button>' +
          '<button type="button" class="btn-soft" data-gps-regular-del="' + escHtml(r.id) + '" style="height:28px;padding:0 8px;font-size:11px;font-weight:800;color:var(--red,#d9383a);">🗑️ 삭제</button>' +
        '</div>';
      }).join('') : '<div style="font-size:11.5px;color:var(--quiet,#5B6170);">아직 저장된 단골 가게가 없어요. 오프라인 결제가 확인되면 자동으로 여기에 쌓여요.</div>';
    }
    var st = box.querySelector('#notifGpsStatusLine');
    if (st) {
      var last = getLastLocation();
      st.textContent = '상태: ' + (s.enabled ? '켜짐(실험)' : '꺼짐(기본)') + ' · 최근 위치 1샷: ' + (last ? (new Date(last.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })) : '없음') + ' · 좌표는 이 기기에만 저장';
    }
  }
  function bindSettings(rootEl) {
    var c = resolveContainer(rootEl);
    var box = c && c.querySelector ? c.querySelector('#notifGpsBox') : null; if (!box) return;
    var doc = root.document;
    var tg = box.querySelector('#notifGpsToggle');
    if (tg) tg.onchange = function () { setSettings({ enabled: !!tg.checked }); renderSettings(doc); };
    var saveK = box.querySelector('#notifGpsKakaoSaveBtn');
    if (saveK) saveK.onclick = function () { var inp = box.querySelector('#notifGpsKakaoKey'); setSettings({ kakaoKey: inp ? inp.value : '' }); renderSettings(doc); try { if (root.WooriAppHooks && root.WooriAppHooks.toast) root.WooriAppHooks.toast('🔑 카카오 로컬 키를 이 기기에만 저장했어요'); } catch (e) {} };
    var list = box.querySelector('#notifGpsRegularList');
    if (list) list.onclick = function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('button') : null; if (!t) return;
      var delId = t.getAttribute('data-gps-regular-del');
      if (delId) { removeRegular(delId); renderSettings(doc); return; }
      var editId = t.getAttribute('data-gps-regular-edit');
      if (editId) {
        var arr = getRegulars(), cur = null;
        for (var i = 0; i < arr.length; i++) if (arr[i].id === editId) cur = arr[i];
        if (!cur) return;
        var row = t.closest('[data-gps-regular]');
        if (row && !row.querySelector('input')) {
          row.innerHTML = '<input class="input" data-gps-regular-name="' + escHtml(editId) + '" type="text" value="' + escHtml(cur.name) + '" style="flex:1 1 140px;min-width:0;height:34px;font-size:12px;">' +
            '<button type="button" class="btn-soft" data-gps-regular-save="' + escHtml(editId) + '" style="height:30px;padding:0 9px;font-size:11.5px;font-weight:800;">저장</button>' +
            '<button type="button" class="btn-soft" data-gps-regular-cancel="1" style="height:30px;padding:0 9px;font-size:11.5px;font-weight:800;">취소</button>';
        }
        return;
      }
      var saveId = t.getAttribute('data-gps-regular-save');
      if (saveId) {
        var inp = box.querySelector('[data-gps-regular-name="' + saveId + '"]');
        if (inp) updateRegular(saveId, { name: inp.value });
        renderSettings(doc); return;
      }
      if (t.getAttribute('data-gps-regular-cancel')) { renderSettings(doc); return; }
    };
    renderSettings(doc);
  }

  var api = {
    VERSION: VERSION, SETTINGS_KEY: SETTINGS_KEY, REGULARS_KEY: REGULARS_KEY, LAST_LOC_KEY: LAST_LOC_KEY,
    REGULAR_RADIUS_M: REGULAR_RADIUS_M, RADIUS_M: RADIUS_M, RADIUS_MAX_M: RADIUS_MAX_M, BADGE_VISITED: BADGE_VISITED, CHIP_UNKNOWN: CHIP_UNKNOWN,
    ONLINE_PACKAGES: ONLINE_PACKAGES,
    getSettings: getSettings, setSettings: setSettings, isEnabled: isEnabled,
    setEnabled: function (on) { return setSettings({ enabled: !!on }); },
    setKakaoKey: function (k) { return setSettings({ kakaoKey: k }); },
    isOnlinePackage: isOnlinePackage, isOnlineText: isOnlineText, isOfflinePaymentSignal: isOfflinePaymentSignal, classifyNotification: classifyNotification,
    haversineMeters: haversineMeters, normalizeMerchantName: normalizeMerchantName, nameSimilarity: nameSimilarity,
    getRegulars: getRegulars, saveRegular: saveRegular, updateRegular: updateRegular, removeRegular: removeRegular, findRegularNear: findRegularNear,
    getLastLocation: getLastLocation, setLastLocation: setLastLocation, captureLocation: captureLocation, clearLocationCache: clearLocationCache,
    kakaoNearby: kakaoNearby, osmNearby: osmNearby, lookupNearby: lookupNearby, matchMerchant: matchMerchant,
    handleNotification: handleNotification, chooseCandidate: chooseCandidate, nameRegularForTx: nameRegularForTx, saveTxGps: saveTxGps,
    settingsCardHtml: settingsCardHtml, renderSettings: renderSettings, bindSettings: bindSettings
  };
  root.WooriGpsMerchant = api;
})(typeof window !== 'undefined' ? window : this);
