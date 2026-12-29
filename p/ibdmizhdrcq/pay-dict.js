/* ============================================================
 * 포켓집사 — 💳 전국 페이·지역화폐 사전 (WooriPayDict · 0원 로컬)
 * ------------------------------------------------------------
 * · 섬섬여수페이 ↔ 여수페이, 착(chak), 온누리상품권, 동백전, 인천e음,
 *   서울페이, 경기지역화폐(수원·성남·용인 등), 청주페이, 대전사랑카드,
 *   탐나는전, 대구로페이 … 전국 주요 지역화폐 공식명·알림명·별칭·할인 방식을
 *   한 곳에서 관리해 결제 알림에서 '결제수단(지역화폐)'으로 정확히 분류한다.
 *   (장소·가맹점으로 오인하지 않는다)
 * · 할인 방식: '선할인'(충전 시 할인) / '후할인'(캐시백·적립) / '없음'
 * · 외부 호출 0 · 의존성 0 (notification-ledger.js · index.html · app-commands.js 공용)
 * ============================================================ */
(function () {
  'use strict';

  var GENERAL = [
    { official: '네이버페이', type: '간편결제', method: '간편결제(페이)', aliases: ['네이버페이 머니', '네이버페이머니', '네이버 페이', 'N페이'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '카카오페이', type: '간편결제', method: '간편결제(페이)', aliases: ['카카오페이 머니', '카카오페이머니', '카카오 페이', '카카오페이카드'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '토스페이', type: '간편결제', method: '간편결제(페이)', aliases: ['토스페이 머니', '토스페이머니', '토스 페이', '토스머니'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '쿠페이', type: '간편결제', method: '간편결제(페이)', aliases: ['쿠페이 머니', '쿠페이머니', '쿠팡페이', '쿠팡 페이'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '삼성페이', type: '간편결제', method: '간편결제(페이)', aliases: ['삼성 월렛', '삼성월렛', 'Samsung Pay', 'Samsung Wallet'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '애플페이', type: '간편결제', method: '간편결제(페이)', aliases: ['Apple Pay', '애플 페이'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '페이코', type: '간편결제', method: '간편결제(페이)', aliases: ['PAYCO', '페이코 페이'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '스타벅스카드', type: '선불카드', method: '간편결제(페이)', aliases: ['스타벅스 카드', '스타벅스 앱', '스타벅스'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '케이페이', type: '간편결제', method: '간편결제(페이)', aliases: ['K페이', 'K-Pay', '케이 페이'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '제로페이', type: '간편결제', method: '간편결제(페이)', aliases: ['Zero Pay', '제로 페이'], discountType: '없음', discountPct: 0, region: '전국' },
    { official: '온누리상품권', type: '상품권', method: '지역화폐', aliases: ['온누리 상품권', '온누리 모바일상품권', '온누리'], discountType: '선할인', discountPct: 5, region: '전국(전통시장)' },
    { official: '착', type: '간편결제', method: '간편결제(페이)', aliases: ['chak', 'Chak', '착페이'], discountType: '없음', discountPct: 0, region: '전국' }
  ];

  function R(official, region, discountType, discountPct, aliases) {
    return { official: official, type: '지역화폐', method: '지역화폐', aliases: aliases || [], discountType: discountType || '선할인', discountPct: discountPct == null ? 10 : discountPct, region: region };
  }

  var REGIONAL = [
    // 전남·전북
    R('섬섬여수페이', '전남 여수', '선할인', 10, ['여수페이', '여수 페이', '섬섬 여수페이', '섬섬', '여수사랑상품권', '여수 사랑상품권']),
    R('순천사랑상품권', '전남 순천', '선할인', 10, ['순천페이', '순천 사랑상품권']),
    R('광양사랑상품권', '전남 광양', '선할인', 10, ['광양페이', '광양 사랑상품권']),
    R('목포사랑상품권', '전남 목포', '선할인', 10, ['목포페이', '목포 사랑상품권']),
    R('나주사랑상품권', '전남 나주', '선할인', 10, ['나주페이']),
    R('여수사랑상품권', '전남 여수', '선할인', 10, ['여수 상품권']),
    R('전주사랑상품권', '전북 전주', '선할인', 10, ['전주페이', '전주 사랑상품권']),
    R('익산사랑상품권', '전북 익산', '선할인', 10, ['익산페이']),
    R('군산사랑상품권', '전북 군산', '선할인', 10, ['군산페이']),
    // 광주·전국 광역
    R('광주상생카드', '광주', '선할인', 10, ['광주 상생카드', '광주페이']),
    R('서울페이', '서울', '후할인', 5, ['서울사랑상품권', '서울 사랑상품권', '서울페이+']),
    R('동백전', '부산', '후할인', 5, ['부산페이', '부산 동백전', '동백전카드']),
    R('인천e음', '인천', '후할인', 5, ['인천이음', '인천 e음', '인천e음카드', '인천페이']),
    R('대전사랑카드', '대전', '선할인', 10, ['대전 사랑카드', '대전페이']),
    R('대구로페이', '대구', '후할인', 5, ['대구 페이', '대구로 페이', '대구사랑상품권']),
    R('탐나는전', '제주', '후할인', 10, ['탐나는 전', '제주페이', '제주사랑상품권']),
    R('청주페이', '충북 청주', '선할인', 10, ['청주 페이', '청주사랑상품권']),
    R('충주사랑상품권', '충북 충주', '선할인', 10, ['충주페이']),
    R('충남사랑상품권', '충남', '선할인', 10, ['충남페이', '아산페이', '천안사랑카드', '천안페이']),
    R('경남사랑상품권', '경남', '선할인', 10, ['경남페이', '진주페이', '창원페이', '김해페이', '김해사랑상품권']),
    R('울산페이', '울산', '후할인', 5, ['울산사랑상품권', '울산 페이']),
    R('강원사랑상품권', '강원', '선할인', 10, ['강원페이', '춘천사랑상품권', '원주페이', '강릉페이']),
    R('경북사랑상품권', '경북', '선할인', 10, ['경북페이', '포항페이', '구미페이']),
    // 경기 지역화폐(시·군별)
    R('경기지역화폐', '경기', '선할인', 10, ['경기 지역화폐', '경기지역화폐카드'])
  ];

  // 경기 시·군별 지역화폐 (공식명·검색용)
  var GYEONGGI_CITIES = ['수원', '성남', '용인', '고양', '부천', '안산', '안양', '화성', '평택', '남양주', '파주', '시흥', '김포', '광주', '군포', '하남', '오산', '이천', '양주', '구리', '안성', '포천', '의정부', '여주', '동두천', '과천', '가평', '양평', '연천'];
  GYEONGGI_CITIES.forEach(function (city) {
    var suffix = ({ '수원': '페이', '성남': '페이', '용인': '페이', '고양': '페이', '부천': '페이', '안산': '페이', '안양': '페이', '화성': '페이', '평택': '페이', '남양주': '페이', '파주': '페이', '시흥': '페이', '김포': '페이', '광주': '페이', '군포': '페이', '하남': '페이', '오산': '페이', '이천': '페이', '양주': '페이', '구리': '페이', '안성': '페이', '포천': '페이', '의정부': '페이', '여주': '페이', '동두천': '페이', '과천': '페이', '가평': '페이', '양평': '페이', '연천': '페이' })[city] || '사랑상품권';
    var official = city + suffix;
    REGIONAL.push(R(official, '경기 ' + city, '선할인', 10, [city + '사랑상품권', city + ' 지역화폐', city + '화폐']));
  });

  var ALL = GENERAL.concat(REGIONAL);

  function norm(s) {
    return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[^\w가-힣()+]/g, '');
  }

  // 긴 이름부터 매칭하기 위한 인덱스
  var INDEX = [];
  ALL.forEach(function (e) {
    var names = [e.official].concat(e.aliases || []);
    names.forEach(function (n) {
      var k = norm(n);
      if (k && k.length >= 1) INDEX.push({ key: k, entry: e });
    });
  });
  INDEX.sort(function (a, b) { return b.key.length - a.key.length; });

  function byName(name) {
    var k = norm(name);
    if (!k) return null;
    for (var i = 0; i < INDEX.length; i++) if (INDEX[i].key === k) return INDEX[i].entry;
    // 공식명/별칭이 서로 포함하는 경우 (예: '여수페이' ↔ '섬섬여수페이')
    for (var j = 0; j < INDEX.length; j++) {
      var ik = INDEX[j].key;
      if (ik.length >= 3 && (ik.indexOf(k) >= 0 || k.indexOf(ik) >= 0)) return INDEX[j].entry;
    }
    return null;
  }

  /** 문장(알림 원문)에서 페이·지역화폐를 찾는다 — 가장 긴 이름 우선 */
  function matchText(text) {
    var t = norm(text);
    if (!t) return null;
    for (var i = 0; i < INDEX.length; i++) {
      if (t.indexOf(INDEX[i].key) >= 0) return { entry: INDEX[i].entry, alias: INDEX[i].key };
    }
    return null;
  }

  function canonical(name) {
    var e = byName(name);
    return e ? e.official : String(name || '').trim();
  }

  function isRegionalName(name) {
    var e = byName(name);
    return !!(e && e.type === '지역화폐');
  }
  function isPayName(name) {
    var e = byName(name);
    return !!(e && (e.type === '지역화폐' || e.type === '간편결제' || e.type === '상품권' || e.type === '선불카드'));
  }

  function methodOf(name) {
    var e = byName(name);
    if (!e) return '';
    return e.method;
  }

  function discountOf(name) {
    var e = byName(name);
    if (!e) return { type: '없음', pct: 0 };
    return { type: e.discountType || '없음', pct: Number(e.discountPct) || 0 };
  }

  function search(q) {
    var k = norm(q);
    if (!k) return ALL.slice();
    return ALL.filter(function (e) {
      if (norm(e.official).indexOf(k) >= 0) return true;
      if (norm(e.region).indexOf(k) >= 0) return true;
      return (e.aliases || []).some(function (a) { return norm(a).indexOf(k) >= 0; });
    });
  }

  function regionGroups() {
    var out = [];
    ALL.forEach(function (e) { if (out.indexOf(e.region) < 0) out.push(e.region); });
    return out;
  }

  window.WooriPayDict = {
    version: '1.0.0',
    all: function () { return ALL.slice(); },
    general: function () { return GENERAL.slice(); },
    regional: function () { return REGIONAL.slice(); },
    norm: norm,
    byName: byName,
    matchText: matchText,
    canonical: canonical,
    isRegionalName: isRegionalName,
    isPayName: isPayName,
    methodOf: methodOf,
    discountOf: discountOf,
    search: search,
    regionGroups: regionGroups
  };
})();
