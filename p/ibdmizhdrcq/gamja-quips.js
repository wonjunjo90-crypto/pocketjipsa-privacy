/* ============================================================
 * 포켓집사 — 🐹 v2.0.12 (#39) 감자집사 한 줄 비유 · 멘트 엔진 (gamja-quips.js)
 * ------------------------------------------------------------
 * · 0원 · 100% 오프라인 조합 엔진 (외부 호출 0건)
 *   상황(7) × 말투(4) × 도입어 × 생활 비유 사전 × 시간대(아침·낮·밤·주말) × 재치 마무리
 *   → 조합 수만 가지. 최근 노출 ID를 기기에 저장해 중복 없이 로테이션한다.
 * · 생활 비유 사전은 우리 집 가계부의 실제 단골 단가(치킨·커피·두부 …)와 연동되고
 *   금액을 '1년 치'로 환산해 보여 준다. (예: 월 20,000원 해지 → 1년 치 치킨 12마리)
 * · 말투 스위치 4종 (기본 = ✨ 밝은 비서체):
 *     ✨ 밝은 비서체 · 🐱 냥냥체 · 🎩 턱시도 집사체 · 😎 친구·드립체
 * · 안전선: 숫자·오류·이체·법적·약 안내 같은 진지한 경고는 어떤 말투든 항상 또박또박
 *   존댓말 그대로 유지한다. 말투는 말풍선·칭찬·1줄 비유에만 적용된다.
 * · 노출 UI: 감자집사 캐릭터 옆 작은 파스텔 말풍선(3.5초 자동 사라짐 · 탭 닫기)
 *   + 식재료 낭비/성적표 카드 위 1줄 메모 배지.
 * ============================================================ */
(function (root) {
  'use strict';

  var VERSION = '2.0.12';
  var TONE_KEY = 'pjs_gamja_tone_v1';
  var RECENT_KEY = 'pjs_gamja_quips_recent_v1';
  var DAY_KEY = 'pjs_gamja_quips_day_v1';
  var BUBBLE_MS = 3500;

  /* ---------------- 말투 4종 ---------------- */
  var TONES = [
    { id: 'bright', label: '✨ 밝은 비서체', short: '밝은 비서체' },
    { id: 'nya', label: '🐱 냥냥체', short: '냥냥체' },
    { id: 'butler', label: '🎩 턱시도 집사체', short: '턱시도 집사체' },
    { id: 'friend', label: '😎 친구·드립체', short: '친구·드립체' }
  ];
  var TONE_IDS = TONES.map(function (t) { return t.id; });
  function isValidTone(id) { return TONE_IDS.indexOf(String(id)) >= 0; }
  function getTone() {
    try { var v = localStorage.getItem(TONE_KEY); if (isValidTone(v)) return v; } catch (e) {}
    return 'bright';
  }
  function setTone(id) {
    if (!isValidTone(id)) return false;
    try { localStorage.setItem(TONE_KEY, String(id)); } catch (e) {}
    try { renderSettings(); } catch (e2) {}
    return true;
  }
  function toneLabel(id) { var t = toneOf(id || getTone()); return t ? t.label : TONES[0].label; }
  function toneOf(id) { for (var i = 0; i < TONES.length; i++) if (TONES[i].id === id) return TONES[i]; return null; }

  /* ---------------- 시간대 (아침·낮·밤·주말) ---------------- */
  var SLOTS = ['morning', 'day', 'night', 'weekend'];
  function slotOfNow(d) {
    d = d || new Date();
    var wd = d.getDay();
    if (wd === 0 || wd === 6) return 'weekend';
    var h = d.getHours();
    if (h >= 5 && h < 11) return 'morning';
    if (h >= 18 || h < 5) return 'night';
    return 'day';
  }
  function slotOf(ts) { return slotOfNow(ts ? new Date(ts) : new Date()); }

  /* ---------------- 상황 7종 ---------------- */
  var SITUATIONS = ['waste', 'rescue', 'zeroSpend', 'subCancel', 'goalHit', 'monthly', 'medDone'];
  function isSituation(s) { return SITUATIONS.indexOf(String(s)) >= 0; }

  /* ---------------- 진지한 경고 (말투 금지 · 항상 존댓말) ---------------- */
  var SERIOUS_KINDS = ['error', 'warning', 'transfer', 'legal', 'medGuide', 'security', 'billing'];

  /* ---------------- 생활 비유 사전 (우리 집 단골 단가 연동) ---------------- */
  var UNIT_DEFAULTS = [
    { key: 'tofu', name: '두부', unit: '모', emoji: '🧊', price: 2000, kw: /두부/ },
    { key: 'ramen', name: '라면', unit: '봉지', emoji: '🍜', price: 1000, kw: /라면|컵라면|신라면|진라면/ },
    { key: 'snack', name: '과자', unit: '봉', emoji: '🍪', price: 1500, kw: /과자|칩|쿠키|초코/ },
    { key: 'coffee', name: '커피', unit: '잔', emoji: '☕', price: 4500, kw: /커피|아메리카노|라떼|스타벅스|카페/ },
    { key: 'icecream', name: '아이스크림', unit: '개', emoji: '🍦', price: 2000, kw: /아이스크림|빙수/ },
    { key: 'milk', name: '우유', unit: '팩', emoji: '🥛', price: 3000, kw: /우유/ },
    { key: 'egg', name: '계란', unit: '판', emoji: '🥚', price: 5000, kw: /계란|달걀/ },
    { key: 'bus', name: '버스', unit: '번', emoji: '🚌', price: 1500, kw: /버스|택시|지하철/ },
    { key: 'soup', name: '국밥', unit: '그릇', emoji: '🍲', price: 10000, kw: /국밥|김치찌개|백반|한식/ },
    { key: 'pizza', name: '피자', unit: '판', emoji: '🍕', price: 15000, kw: /피자/ },
    { key: 'movie', name: '영화', unit: '편', emoji: '🎬', price: 12000, kw: /영화|CGV|메가박스/ },
    { key: 'chicken', name: '치킨', unit: '마리', emoji: '🍗', price: 20000, kw: /치킨|bbq|교촌|bhc/ },
    { key: 'beef', name: '소고기', unit: '근', emoji: '🥩', price: 30000, kw: /소고기|등심|한우|삼겹살/ },
    { key: 'phone', name: '휴대폰 요금', unit: '달', emoji: '📱', price: 55000, kw: /통신|휴대폰|SKT|KT|LG U/ }
  ];
  /** 우리 집 가계부(tx_*)에서 항목별 실제 단골 결제 금액(중앙값)을 읽어 비유 단가에 반영한다 (0원 · 기기 안) */
  function loadHouseUnitPrices() {
    var out = UNIT_DEFAULTS.map(function (u) { return { key: u.key, name: u.name, unit: u.unit, emoji: u.emoji, price: u.price, kw: u.kw, learned: 0, samples: 0 }; });
    try {
      var buckets = {};
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('tx_') !== 0) continue;
        var t = null; try { t = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e0) { continue; }
        if (!t || !(Number(t.amount) > 0)) continue;
        var title = String(t.title || '');
        for (var j = 0; j < out.length; j++) {
          if (out[j].kw && out[j].kw.test(title)) { (buckets[out[j].key] || (buckets[out[j].key] = [])).push(Number(t.amount)); break; }
        }
      }
      Object.keys(buckets).forEach(function (key) {
        var arr = buckets[key].slice().sort(function (a, b) { return a - b; });
        if (!arr.length) return;
        var med = arr[Math.floor(arr.length / 2)];
        var u = unitByKey(out, key);
        if (!u) return;
        // 비정상(번들·대량 구매) 값은 단가로 쓰지 않는다 — 기본 단가의 0.4~4배 범위만 반영
        if (med >= u.price * 0.4 && med <= u.price * 4) { u.price = Math.round(med); u.learned = 1; u.samples = arr.length; }
      });
    } catch (e) {}
    return out;
  }
  function unitByKey(units, key) { for (var i = 0; i < units.length; i++) if (units[i].key === key) return units[i]; return null; }

  var learnedUnitsCache = null;
  function units() { if (!learnedUnitsCache) learnedUnitsCache = loadHouseUnitPrices(); return learnedUnitsCache; }
  function refreshUnits() { learnedUnitsCache = null; return units(); }

  /* ---------------- 숫자 도우미 ---------------- */
  function won(n) { return Math.round(Number(n) || 0).toLocaleString('ko-KR'); }
  function num1(n) { var r = Math.round(Number(n) * 10) / 10; return (r % 1 === 0) ? String(r) : r.toFixed(1); }
  function hasBatchim(w) {
    w = String(w == null ? '' : w).trim();
    if (!w) return false;
    var c = w.charAt(w.length - 1);
    var code = c.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) return ((code - 0xAC00) % 28) > 0;
    if (/[0-9]/.test(c)) return true;
    return false;
  }
  function josa(w, pair) {
    // pair: ['이','가'] / ['은','는'] / ['을','를'] / ['으로','로']
    var has = hasBatchim(w);
    return String(w == null ? '' : w) + (has ? pair[0] : pair[1]);
  }
  function countPhrase(amount, unit) {
    var a = Math.max(0, Math.round(Number(amount) || 0));
    if (!unit || !(unit.price > 0)) return { n: 0, phrase: '작은 절약', yearly: '작은 절약' };
    var n = a / unit.price;
    if (n > 0 && n < 0.5) return { n: n, phrase: unit.name + ' ' + num1(Math.max(0.1, n)) + unit.unit, yearly: unit.name + ' ' + num1(Math.max(0.1, n)) + unit.unit };
    var nR = n >= 10 ? Math.round(n) : Math.round(n * 2) / 2;
    if (nR === Math.floor(nR)) return { n: n, phrase: unit.name + ' ' + nR + unit.unit, yearly: unit.name + ' ' + nR + unit.unit };
    if (nR >= 1.5 && nR % 1 === 0.5) return { n: n, phrase: unit.name + ' ' + Math.floor(nR) + '하고 반 ' + unit.unit, yearly: unit.name + ' ' + num1(nR) + unit.unit };
    return { n: n, phrase: unit.name + ' ' + num1(nR) + unit.unit, yearly: unit.name + ' ' + num1(nR) + unit.unit };
  }
  function pickUnit(amount, seed) {
    var us = units();
    var a = Math.abs(Number(amount) || 0);
    var pool = us.filter(function (u) { return u.price <= Math.max(a, 1000) * 1.5; });
    if (!pool.length) pool = us.filter(function (u) { return u.price <= 5000; });
    if (!pool.length) pool = us;
    return pool[Math.abs(seed) % pool.length];
  }

  /* ---------------- 도입어 · 마무리 (말투별 · 시간대별) ---------------- */
  var INTROS = {
    bright: {
      morning: ['좋은 아침이에요!', '아침부터 반가운 소식이에요.', '출근길에 잠깐 들여다보세요.'],
      day: ['안녕하세요, 주인님!', '잠깐 소식이에요!', '하나만 알려 드릴게요.'],
      night: ['오늘 하루도 수고 많으셨어요.', '저녁에 살짝 들렀어요.', '오늘 정리 소식이에요.'],
      weekend: ['주말 잘 보내고 계세요?', '여유로운 주말이에요!', '주말 살림 소식이에요.']
    },
    nya: {
      morning: ['주인아! 좋은 아침이다냥!', '주인아~ 아침부터 기특하다냥?', '주인아, 아침밥 챙겼냥?'],
      day: ['주인아!! 이거 봤냥?!', '주인아~ 잠깐 이리 와 보라냥!', '주인아, 소식 들려주러 왔다냥!'],
      night: ['주인아~ 오늘도 수고했다냥!', '주인아! 밤에 살짝 들렀다냥~', '주인아, 오늘 하루 어땠냥?'],
      weekend: ['주인아!! 주말이라 신난다냥!', '주인아~ 주말인데 이것도 챙겼다냥?', '주인아, 주말엔 집밥이다냥!']
    },
    butler: {
      morning: ['주인님, 아침 안부 드립니다.', '주인님, 이른 아침부터 보고드립니다.', '주인님, 좋은 아침이옵니다.'],
      day: ['주인님, 잠시 보고드립니다.', '주인님, 알려드릴 일이 있사옵니다.', '주인님, 확인 부탁드립니다.'],
      night: ['주인님, 저녁 보고 올립니다.', '주인님, 하루 마무리 보고드립니다.', '주인님, 늦은 밤 실례하옵니다.'],
      weekend: ['주인님, 주말 편안히 쉬고 계시옵니까.', '주인님, 주말 보고드립니다.', '주인님, 여유로운 주말이옵니다.']
    },
    friend: {
      morning: ['아침부터 왔어.', '좋은 아침!', '출근 전에 하나만.'],
      day: ['잠깐, 이것 좀 봐.', '소식 하나 던지고 감.', '짧게 알려줄게.'],
      night: ['오늘 하루 끝!', '저녁에 잠깐.', '퇴근 후 소식.'],
      weekend: ['주말인데 이것도 봐.', '주말 소식 하나.', '쉬는 날에도 부지런하네.']
    }
  };
  var ENDINGS = {
    bright: ['오늘도 알뜰하게 잘 지켜냈어요!', '이 흐름 그대로면 충분해요.', '기록해 두었어요 — 언제든 확인해 보세요.', '작은 절약도 이렇게 쌓이고 있어요.', '오늘도 집사가 든든합니다.'],
    nya: ['나 천재라냥! 🐾', '이 페이스면 연말 소고기 각이다냥! 🥩✨', '칭찬해 달라냥! 😼', '주인아 최고라냥~ 🐾', '쓰담쓰담 해 달라냥! 🐾'],
    butler: ['제가 잘 챙겨 두었사옵니다.', '주인님, 이대로만 가시면 되옵니다.', '주인님, 오늘도 수고 많으셨사옵니다.', '부족함이 없도록 살피겠사옵니다.', '주인님께서 최고이시옵니다.'],
    friend: ['오늘도 무사 통과.', '이 정도면 상타 치지.', '칭찬은 됐고 다음에 밥이나 사 줘.', '이 기세면 연말까지 간다.', '꽤 괜찮은데?']
  };

  /* ---------------- 상황별 본문 (말투 × 변형 4) ----------------
   * c = { item, amt, units(단위 비유), yearPhrase, count, name, remain, saved, spent } */
  function cores(tone, sit, c) {
    var u = c.units || {};
    var up = c.unitPhrase || '작은 절약';
    var yp = c.yearPhrase || up;
    var itemRaw = c.item || '식재료';
    var amtTxt = c.amt > 0 ? won(c.amt) + '원' : '소소한 금액';
    var e = u.emoji || '🍽️';
    var uname = u.name || '절약';
    var uunit = u.unit || '';
    if (sit === 'waste') {
      return {
        bright: [
          josa(itemRaw, ['을','를']) + ' ' + amtTxt + '만큼 버리셨네요. ' + up + ' 값이에요.',
          '이번엔 ' + itemRaw + ' 조용히 떠났어요 — ' + amtTxt + ', ' + up + '이에요.',
          josa(itemRaw, ['이','가']) + ' ' + amtTxt + ' 낭비로 기록됐어요. 다음엔 ' + up + '만큼은 지켜 봐요.',
          '아쉽지만 ' + itemRaw + ' ' + amtTxt + ' 손실이에요. 1년이면 ' + yp + '이에요.'
        ],
        nya: [
          '주인아~ 에구구… ' + josa(itemRaw, ['이','가']) + ' 조용히 떠나 버렸다냥… ' + amtTxt + '은 ' + up + ' 값이었다냥 ' + e,
          '주인아, ' + itemRaw + ' ' + amtTxt + '이 낭비로 찍혔다냥… 다음엔 ' + up + '은 지켜 내자냥!',
          '냐앙… ' + itemRaw + ' ' + amtTxt + '이 날아갔다냥. 1년이면 ' + yp + '라냥!',
          '주인아~ ' + itemRaw + ' ' + amtTxt + ' 아깝다냥… ' + up + ' 하나가 사라졌다냥 ' + e + ' 다음엔 꼭 먹자냥!'
        ],
        butler: [
          '주인님, ' + itemRaw + ' ' + amtTxt + '만큼 버리셨사옵니다. ' + up + '에 해당하옵니다.',
          '주인님, 이번에는 ' + josa(itemRaw, ['이','가']) + ' ' + amtTxt + ' 낭비로 기록되었사옵니다. ' + up + ' 값이옵니다.',
          '아쉽게도 ' + itemRaw + ' ' + amtTxt + '이 떠났사옵니다. 1년이면 ' + yp + '이 되옵니다.',
          '주인님, ' + itemRaw + ' ' + amtTxt + '을 아끼셨다면 ' + up + '을 지키실 수 있었사옵니다.'
        ],
        friend: [
          itemRaw + ' ' + amtTxt + ' 버렸다… ' + up + ' 날아감.',
          '아까움 주의: ' + itemRaw + ' ' + amtTxt + ' 증발. 1년이면 ' + yp + '.',
          itemRaw + '이 떠났다. ' + amtTxt + ' = ' + up + '. 다음엔 굴기자.',
          itemRaw + ' ' + amtTxt + ' 손실. 냉장고가 조용히 등을 돌렸다.'
        ]
      };
    }
    if (sit === 'rescue') {
      return {
        bright: [
          itemRaw + ' 구출 성공이에요! ' + amtTxt + '만큼 아꼈어요 — ' + up + ' 값이에요.',
          josa(itemRaw, ['을','를']) + ' 제때 다 먹었어요. ' + amtTxt + ' 낭비를 막았어요.',
          '오늘 ' + itemRaw + ' 구출 완료! ' + up + '을 지켜냈어요.',
          itemRaw + ' 다 먹음 기록 완료. 이번 달 식비 방어에 한 걸음 더 가까워졌어요.'
        ],
        nya: [
          '주인아!! 이거 봤냥?! ' + itemRaw + ' 구출했다냥! 나 천재라냥~ ' + e,
          '주인아~ ' + itemRaw + ' 제때 먹었다냥! ' + amtTxt + '은 ' + up + ' 값만큼 번 셈이라냥 ' + e,
          '냥냥! ' + itemRaw + ' 구출 성공이다냥! ' + up + '이 살았다냥!',
          '주인아, 오늘 ' + itemRaw + ' 하나 제대로 챙겼다냥! 칭찬해 달라냥! 😼'
        ],
        butler: [
          '주인님, ' + itemRaw + ' 구출을 마쳤사옵니다. ' + amtTxt + '만큼 아끼셨사옵니다.',
          '주인님, ' + josa(itemRaw, ['을','를']) + ' 제때 드셔서 ' + up + '을 지켜냈사옵니다.',
          '보고드립니다, 주인님. ' + itemRaw + ' 다 먹음으로 ' + up + '이 온전하옵니다.',
          '주인님, 오늘 ' + itemRaw + '은 버려지지 않고 제 역할을 다했사옵니다.'
        ],
        friend: [
          itemRaw + ' 살렸다. 오늘 식비 방어 성공.',
          itemRaw + ' 구출 완료. ' + amtTxt + ' 아낀 셈.',
          itemRaw + ' 제때 먹었네. ' + up + ' 굴리기 성공.',
          '냉장고 구조대 출동 완료 — ' + itemRaw + ' 무사 귀환.'
        ]
      };
    }
    if (sit === 'zeroSpend') {
      return {
        bright: [
          '오늘 지출 0원이에요! 이 페이스면 ' + up + ' 값을 더 모을 수 있어요.',
          '오늘은 무지출 성공이에요. 하루 ' + amtTxt + '을 아끼면 1년이면 ' + yp + '이에요.',
          '지갑이 조용했던 하루였어요. 0원 지출, 그 자체로 멋진 절약이에요.',
          '오늘 쓴 돈 0원! 내일의 여유를 오늘 아낀 셈이에요.'
        ],
        nya: [
          '주인아! 오늘 지출 0원! 이 페이스면 연말 소고기 각이다냥! 🥩✨',
          '주인아~ 오늘 무지출 성공했다냥! ' + up + ' 값만큼 번 셈이라냥! 🐾',
          '주인아, 지갑이 오늘 꼼짝도 안 했다냥! 대단하다냥!',
          '냥냥~ 오늘도 안 썼다냥! 이 기세면 ' + yp + ' 값 모은다냥! 😼'
        ],
        butler: [
          '주인님, 오늘 지출은 0원이옵니다. 이 흐름이면 ' + up + ' 값을 더 모으실 수 있사옵니다.',
          '주인님, 오늘은 무지출로 하루를 마쳤사옵니다. ' + up + ' 값의 절약이옵니다.',
          '보고드립니다, 주인님. 지갑이 조용했던 하루였사옵니다.',
          '주인님, 오늘 아끼신 ' + amtTxt + '이 1년이면 ' + yp + '이 되옵니다.'
        ],
        friend: [
          '오늘 지출 0원. 지갑 좀 쉬었다.',
          '무지출 성공. 이 페이스면 연말에 뭐 좀 사 먹겠는데?',
          '오늘 안 썼다. ' + up + ' 아낀 셈 치고 굴리자.',
          '0원 지출 인증. 내일도 이 기세로 가자.'
        ]
      };
    }
    if (sit === 'subCancel') {
      return {
        bright: [
          (c.name || '구독') + ' 해지 완료! 한 달 ' + amtTxt + ', 1년이면 ' + yp + ' 값이에요.',
          josa(c.name || '구독', ['을','를']) + ' 정리했어요. 1년 치로 치면 ' + yp + '이에요.',
          '고정비 하나를 덜어냈어요 — ' + amtTxt + ' × 12개월 = ' + yp + ' 절약이에요.',
          (c.name || '고정비') + ' 해지! 매달 ' + amtTxt + '이 통장에 남아요.'
        ],
        nya: [
          '주인아, 구독 하나 싹둑! 1년 치 ' + yp + ' 값 벌어 왔다냥! 칭찬해 달라냥! 😼',
          '주인아~ ' + (c.name || '구독') + ' 잘라냈다냥! 1년이면 ' + yp + ' 값이라냥! ' + e,
          '냥냥! 고정비 하나 정리 완료다냥! 매달 ' + amtTxt + '이 주인아 주머니로 돌아온다냥!',
          '주인아!! ' + (c.name || '구독') + ' 해지 성공이다냥! 1년 치 ' + yp + ' 값 벌었다냥! 🐾'
        ],
        butler: [
          '주인님, ' + josa(c.name || '구독', ['을','를']) + ' 해지하여 정리해 두었사옵니다. 1년이면 ' + yp + ' 값이옵니다.',
          '주인님, 고정비 하나를 덜어냈사옵니다 — 매달 ' + amtTxt + '이 남사옵니다.',
          '보고드립니다, 주인님. ' + (c.name || '구독') + ' 해지로 1년 치 ' + yp + ' 값을 아끼셨사옵니다.',
          '주인님, 이제 그 ' + amtTxt + '은 다른 곳에 쓰실 수 있사옵니다.'
        ],
        friend: [
          (c.name || '구독') + ' 싹둑. 1년 치 ' + yp + ' 값 벌었다.',
          '고정비 하나 컷. 매달 ' + amtTxt + ' 세이브.',
          (c.name || '구독') + ' 해지 완료. 1년이면 ' + yp + ' 값 — 생각보다 크다?',
          '잘 잘랐다. 이제 그 돈으로 ' + up + ' 사 먹자.'
        ]
      };
    }
    if (sit === 'goalHit') {
      return {
        bright: [
          (c.name || '카드 실적') + ' 목표 달성! ' + amtTxt + ' 실적을 채워냈어요.',
          '축하해요! ' + (c.name || '목표') + '를 달성했어요 — 이번 달 ' + up + ' 값의 성과예요.',
          (c.name || '목표') + ' 달성 완료! 수고하셨어요.',
          '이번 달 ' + (c.name || '목표') + ' 달성! ' + up + '보다 뿌듯한 결과예요.'
        ],
        nya: [
          '주인아!! ' + (c.name || '목표') + ' 달성했다냥! ' + amtTxt + '이나 채웠다냥! 나 천재라냥~ 🐾',
          '주인아~ 목표 달성이다냥! 이번 달 ' + up + ' 값의 성과라냥! 🎉',
          '냥냥! ' + (c.name || '카드 실적') + ' 해냈다냥! 칭찬해 달라냥! 😼',
          '주인아, 목표 달성 완료다냥! ' + up + '보다 뿌듯하다냥! ✨'
        ],
        butler: [
          '주인님, ' + (c.name || '목표') + ' 달성을 보고드립니다. ' + amtTxt + ' 실적을 채우셨사옵니다.',
          '축하드립니다, 주인님. 이번 달 목표를 훌륭히 달성하셨사옵니다.',
          '주인님, ' + (c.name || '목표') + ' 달성 완료이옵니다. ' + up + ' 값의 성과이옵니다.',
          '보고드립니다, 주인님. 노고에 감사드리며 목표 달성을 축하드립니다.'
        ],
        friend: [
          (c.name || '목표') + ' 달성. 이번 달 치고는 잘했다?',
          '해냈다! ' + (c.name || '목표') + ' 클리어.',
          (c.name || '목표') + ' 달성 완료. ' + up + ' 값은 해냈네.',
          '축하. ' + amtTxt + ' 채웠으면 다음 달은 좀 쉬자.'
        ]
      };
    }
    if (sit === 'monthly') {
      return {
        bright: [
          '이번 달 살림 성적표예요. ' + (c.summaryLine || '지출과 절약을 차곡차곡 모았어요.'),
          '이번 달 정산이에요. 남은 변동 예산 ' + (c.remainTxt || '—') + '. ' + up + ' 같은 한 달이었어요.',
          '한 달 치 살림을 돌아봤어요. ' + (c.summaryLine || '기록해 둔 모든 내역을 정리했어요.'),
          '이번 달도 수고하셨어요. 이 흐름이면 1년이면 ' + yp + ' 값이에요.'
        ],
        nya: [
          '주인아! 이번 달 성적표 나왔다냥! ' + (c.summaryLine || '한 달 치를 꼼꼼히 모았다냥!') + ' 🐾',
          '주인아~ 이번 달 살림 성적표다냥! ' + (c.summaryLine || '한 달 치 정리 끝났다냥!') + ' 1년이면 ' + yp + ' 값이라냥! 😼',
          '냥냥! 이번 달도 무사히 마쳤다냥! 남은 변동 예산 ' + (c.remainTxt || '—') + '이라냥! 😼',
          '주인아, 한 달 치 정리 끝냈다냥! ' + (c.summaryLine || '') + ' 나 좀 일했냥? 칭찬해 달라냥! ✨'
        ],
        butler: [
          '주인님, 이번 달 살림 성적표를 올려드립니다. ' + (c.summaryLine || '한 달 내역을 정리하였사옵니다.'),
          '주인님, 이번 달 정산 보고드립니다. 남은 변동 예산은 ' + (c.remainTxt || '—') + '이옵니다.',
          '주인님, 한 달 치 살림을 돌아보았사옵니다. 1년이면 ' + yp + ' 값이옵니다.',
          '주인님, 이번 달도 무사히 마무리되었사옵니다. 성적표를 확인해 주시옵소서.'
        ],
        friend: [
          '이번 달 성적표 나왔다. ' + (c.summaryLine || '한 달 치 정리 완료.'),
          '한 달 정산 끝. 남은 변동 예산 ' + (c.remainTxt || '—') + '.',
          '이번 달도 지나갔다. 1년이면 ' + yp + ' 값 정도 차이.',
          '성적표 꺼내 봤다. 나름 괜찮은 한 달.'
        ]
      };
    }
    if (sit === 'medDone') {
      return {
        bright: [
          '오늘 약·영양제 ' + (c.count || 0) + '종 모두 체크했어요! 잊지 않고 챙기셨네요.',
          '오늘 복용 완료! ' + (c.count || 0) + '종을 빠짐없이 챙겼어요.',
          '복용 체크 끝! 건강은 이런 작은 습관에서 돼요.',
          '오늘 약·영양제 챙기기 성공이에요. 내일도 이렇게만 해요.'
        ],
        nya: [
          '주인아! 오늘 약·영양제 ' + (c.count || 0) + '종 다 챙겼다냥! 기특하다냥! 🐾',
          '주인아~ 복용 완료다냥! ' + (c.count || 0) + '종이나 빠짐없이 챙겼다냥! 나 천재라냥~',
          '냥냥! 오늘 약 먹기 성공이다냥! 건강 지킨 주인아 최고라냥! 😼',
          '주인아, 오늘 영양제까지 끝냈다냥! 쓰담쓰담 해 달라냥! 🐾'
        ],
        butler: [
          '주인님, 오늘 약·영양제 ' + (c.count || 0) + '종을 모두 챙기셨사옵니다.',
          '주인님, 복용 체크가 끝났사옵니다. ' + (c.count || 0) + '종 모두 완료이옵니다.',
          '보고드립니다, 주인님. 오늘 복용을 빠짐없이 마치셨사옵니다.',
          '주인님, 건강 챙기신 모습이 참 훌륭하사옵니다.'
        ],
        friend: [
          '오늘 약 ' + (c.count || 0) + '종 다 먹었다. 칭찬.',
          '복용 체크 완료. 오늘도 건강 챙김.',
          (c.count || 0) + '종 전부 클리어. 내일도 이렇게만.',
          '오늘 영양제까지 완료. 꽤 부지런한데?'
        ]
      };
    }
    return { bright: [''], nya: [''], butler: [''], friend: [''] };
  }

  /* ---------------- 금액이 없을 때(0원) 문구 — 숫자를 지어내지 않는다 ---------------- */
  var NOAMT = {
    bright: {
      waste: ['아쉽게도 식재료가 버려졌어요. 다음엔 다 먹을 수 있게 챙겨 봐요.', '식재료 낭비가 기록됐어요. 다음 장보기 때 조금만 덜 사도 좋아요.'],
      rescue: ['식재료 구출 성공이에요! 오늘 낭비를 막았어요.', '제때 다 먹었어요 — 오늘 식비 방어 성공이에요.'],
      subCancel: ['구독·고정비를 정리했어요. 이제 그 돈이 통장에 남아요.', '고정비 하나를 덜어냈어요. 가볍고 든든해요.'],
      goalHit: ['목표 달성! 이번 달 실적을 채워냈어요.', '축하해요! 이번 달 목표를 달성했어요.'],
      monthly: ['이번 달 살림 성적표예요. 지출과 절약을 차곡차곡 모았어요.', '이번 달 정리를 마쳤어요. 성적표를 확인해 보세요.'],
      zeroSpend: ['오늘 지출 0원이에요! 이 흐름 그대로 가요.', '오늘은 무지출 성공이에요. 지갑이 조용했던 하루예요.']
    },
    nya: {
      waste: ['주인아~ 에구구… 식재료가 조용히 떠나 버렸다냥… 다음엔 꼭 먹자냥 🍽️', '주인아, 식재료가 버려졌다냥… 다음엔 내가 옆에서 지켜 줄게냥!'],
      rescue: ['주인아!! 식재료 구출했다냥! 나 천재라냥~ 🐾', '주인아~ 제때 다 먹었다냥! 오늘 식비 방어 성공이다냥!'],
      subCancel: ['주인아, 구독 하나 싹둑! 가볍고 든든하다냥! 칭찬해 달라냥! 😼', '주인아~ 고정비 하나 잘라냈다냥! 주머니가 두둑해진다냥!'],
      goalHit: ['주인아!! 목표 달성했다냥! 나 천재라냥~ 🐾', '주인아~ 목표 달성이다냥! 칭찬해 달라냥! 😼'],
      monthly: ['주인아! 이번 달 성적표 나왔다냥! 꼼꼼히 모았다냥! 🐾', '주인아~ 이번 달도 무사히 마쳤다냥! 칭찬해 달라냥! ✨'],
      zeroSpend: ['주인아! 오늘 지출 0원! 이 페이스면 연말 소고기 각이다냥! 🥩✨', '주인아~ 오늘 무지출 성공했다냥! 대단하다냥!']
    },
    butler: {
      waste: ['아쉽게도 식재료가 버려졌사옵니다. 다음에는 다 드실 수 있도록 살피겠사옵니다.', '주인님, 식재료 낭비가 기록되었사옵니다. 다음 장보기 때 참고하시옵소서.'],
      rescue: ['주인님, 식재료 구출을 마쳤사옵니다. 오늘 낭비를 막으셨사옵니다.', '주인님, 제때 드셔서 낭비를 막으셨사옵니다.'],
      subCancel: ['주인님, 구독·고정비를 정리하여 두었사옵니다.', '주인님, 고정비 하나를 덜어내셨사옵니다. 제가 살펴 두겠사옵니다.'],
      goalHit: ['주인님, 목표 달성을 보고드립니다. 축하드립니다.', '주인님, 이번 달 목표를 훌륭히 달성하셨사옵니다.'],
      monthly: ['주인님, 이번 달 살림 성적표를 올려드립니다.', '주인님, 이번 달 정산 보고드립니다.'],
      zeroSpend: ['주인님, 오늘 지출은 0원이옵니다. 훌륭하시옵니다.', '주인님, 오늘은 무지출로 하루를 마쳤사옵니다.']
    },
    friend: {
      waste: ['식재료 버렸다… 다음엔 굴기자.', '생각보다 아깝다. 다음 장보기 때 조금만 덜 사자.'],
      rescue: ['식재료 살렸다. 오늘 식비 방어 성공.', '제때 먹었다. 잘했네.'],
      subCancel: ['구독 해지 완료. 주머니가 가볍고 좋다.', '고정비 하나 컷. 잘 잘랐다.'],
      goalHit: ['목표 달성. 해냈다!', '이번 달 목표 클리어. 축하.'],
      monthly: ['이번 달 성적표 나왔다. 정리 완료.', '한 달 정산 끝. 나름 괜찮은 한 달.'],
      zeroSpend: ['오늘 지출 0원. 지갑 좀 쉬었다.', '무지출 성공. 이 기세로 가자.']
    }
  };

  /* ---------------- 조합 공간 · 최근 노출 로테이션 ---------------- */
  var VARIANTS = 4;   // 상황·말투별 본문 변형 수
  function comboSpaceCount() {
    // 상황 7 × 말투 4 × 시간대 4 × 도입어 3 × 본문변형 4 × 비유(단가 14) × 마무리 5
    var introsTotal = 0, endsTotal = 0;
    TONE_IDS.forEach(function (t) {
      SLOTS.forEach(function (s) { introsTotal += (INTROS[t][s] || []).length; });
      endsTotal += (ENDINGS[t] || []).length;
    });
    var perTone = SLOTS.length * 3 * VARIANTS * UNIT_DEFAULTS.length * 5;   // 말투 1종당
    // 정확히는 도입어·마무리 배열 길이를 반영한 합
    var total = 0;
    SITUATIONS.forEach(function () {
      TONE_IDS.forEach(function (t) {
        var nIntro = 0; SLOTS.forEach(function (s) { nIntro += (INTROS[t][s] || []).length; });
        total += nIntro * VARIANTS * UNIT_DEFAULTS.length * (ENDINGS[t] || []).length;
      });
    });
    return total;
  }
  function readRecent() { try { var a = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function writeRecent(a) { try { localStorage.setItem(RECENT_KEY, JSON.stringify((a || []).slice(-30))); } catch (e) {} }
  function readDay() { try { var o = JSON.parse(localStorage.getItem(DAY_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  function writeDay(o) { try { localStorage.setItem(DAY_KEY, JSON.stringify(o)); } catch (e) {} }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  /* ---------------- 핵심 빌더 ---------------- */
  /**
   * build(opts) → { id, situation, tone, slot, text, unit, unitPhrase, yearPhrase, amt }
   * opts: { situation, tone?, seed?, slot?, item?, amt?, name?, count?, monthly?(bool), summaryLine?, remainTxt?, avoidRecent?(bool) }
   */
  function build(opts) {
    opts = opts || {};
    var sit = isSituation(opts.situation) ? opts.situation : 'rescue';
    var tone = isValidTone(opts.tone) ? opts.tone : getTone();
    var now = opts.now || Date.now();
    var slot = opts.slot && SLOTS.indexOf(opts.slot) >= 0 ? opts.slot : slotOf(now);
    var seedBase = (typeof opts.seed === 'number' && isFinite(opts.seed)) ? Math.abs(Math.floor(opts.seed)) : (Math.abs(Number(now)) % 1000003 + Math.floor(Math.random() * 997));
    var recent = opts.avoidRecent === false ? [] : readRecent();
    var maxTry = 60, chosen = null;
    for (var t = 0; t < maxTry; t++) {
      var sd = seedBase + t * 7919;
      var intros = INTROS[tone][slot] || INTROS[tone].day;
      var introIdx = sd % intros.length;
      var unit = pickUnit(opts.amt, sd + 13);
      var uidx = 0; for (var i = 0; i < units().length; i++) if (units()[i].key === unit.key) { uidx = i; break; }
      var vIdx = Math.floor(sd / 7) % VARIANTS;
      var endings = ENDINGS[tone] || ENDINGS.bright;
      var endIdx = Math.floor(sd / 31) % endings.length;
      var id = sit + '|' + tone + '|' + slot + '|' + introIdx + '|' + vIdx + '|' + uidx + '|' + endIdx + '|' + (Math.floor(sd / 101) % 3);
      if (recent.indexOf(id) >= 0) continue;
      chosen = { sit: sit, tone: tone, slot: slot, introIdx: introIdx, unit: unit, vIdx: vIdx, endIdx: endIdx, id: id, intro: intros[introIdx], ending: endings[endIdx] };
      break;
    }
    if (!chosen) {
      var sd2 = seedBase + 99991;
      var intros2 = INTROS[tone][slot] || INTROS[tone].day;
      var unit2 = pickUnit(opts.amt, sd2);
      var uidx2 = 0; for (var i2 = 0; i2 < units().length; i2++) if (units()[i2].key === unit2.key) { uidx2 = i2; break; }
      chosen = { sit: sit, tone: tone, slot: slot, intro: intros2[sd2 % intros2.length], ending: ENDINGS[tone][sd2 % ENDINGS[tone].length], unit: unit2, vIdx: sd2 % VARIANTS, id: sit + '|' + tone + '|' + slot + '|' + Math.floor(sd2) + '|' + uidx2 };
    }
    var amt = Math.max(0, Math.round(Number(opts.amt) || 0));
    var monthly = opts.monthly !== false;        // 월 반복 금액이면 1년 = ×12
    var yearAmt = monthly ? amt * 12 : amt;
    var unit = chosen.unit;
    var cpNow = countPhrase(amt, unit);
    var cpYear = countPhrase(yearAmt, unit);
    var ctx = {
      item: opts.item || '식재료',
      amt: amt,
      name: opts.name || '',
      count: Number(opts.count) || 0,
      summaryLine: opts.summaryLine || '',
      remainTxt: opts.remainTxt || '',
      units: unit,
      unitPhrase: cpNow.phrase,
      yearPhrase: cpYear.phrase
    };
    var table = cores(tone, sit, ctx);
    var arr = table[tone] || table.bright;
    var core = arr[chosen.vIdx % arr.length];
    // 금액이 0/미상이면 숫자를 지어내지 않고 전용 문구를 쓴다
    if (!(amt > 0) && NOAMT[tone] && NOAMT[tone][sit]) {
      var na = NOAMT[tone][sit]; core = na[chosen.vIdx % na.length];
    }
    // 1줄 메모 배지(compact) · 월간 성적표는 숫자 요약을 맨 앞에 짧게
    if (opts.compact && sit === 'monthly' && ctx.summaryLine) {
      var sumShort = String(ctx.summaryLine).replace(/\s*정리했어요\.?\s*$/, '');
      var toneLead = ({ bright: '', nya: '주인아! ', butler: '주인님, ', friend: '' })[tone] || '';
      var toneTail = ({ bright: ' 정리했어요.', nya: ' 냥냥~ 🐾', butler: ' 정리했사옵니다.', friend: ' 정리 끝.' })[tone] || '';
      core = toneLead + sumShort + toneTail;
    }
    // 🐾 v2.0.12.1 (#43) — 같은 호칭이 도입어·본문에 연달아 두 번 나오지 않게 ("주인아~ … 주인아!!" 중복 호칭 제거)
    var introTxt = chosen.intro || '';
    var coreTxt = core || '';
    ['주인아', '주인님'].forEach(function (voc) {
      if (coreTxt.indexOf(voc) === 0 && introTxt.indexOf(voc) === 0) {
        introTxt = introTxt.replace(new RegExp('^' + voc + '[!~,\\s.]*'), '').trim();
      }
    });
    var text = opts.compact ? core : [introTxt, coreTxt, chosen.ending].filter(Boolean).join(' ');
    // 최근 노출 ID 저장 (중복 방지 로테이션)
    if (opts.avoidRecent !== false) {
      var rec = readRecent(); rec.push(chosen.id); if (rec.length > 30) rec = rec.slice(-30); writeRecent(rec);
    }
    return { id: chosen.id, situation: sit, tone: tone, slot: slot, text: text, unit: unit, unitPhrase: cpNow.phrase, yearPhrase: cpYear.phrase, amt: amt, version: VERSION };
  }

  /* ---------------- 진지한 안내 — 어떤 말투든 항상 존댓말 그대로 ---------------- */
  /**
   * serious(kind, message) → { text, serious:true }
   * 숫자·오류·이체·법적·약 안내 같은 경고는 말투 설정과 무관하게 원문(존댓말)을 그대로 유지한다.
   */
  function serious(message) {
    return { text: String(message == null ? '' : message), serious: true };
  }
  function formatByTone(text, opts) {
    opts = opts || {};
    if (opts.serious || (opts.kind && SERIOUS_KINDS.indexOf(opts.kind) >= 0)) return serious(text);
    return { text: String(text == null ? '' : text), serious: false };
  }

  /* ---------------- 1줄 메모 배지 (식재료 낭비 · 성적표) ---------------- */
  function badgeLine(situation, opts) {
    // 1줄 메모 배지는 핵심 비유만 짧게(도입어·마무리 생략) — 카드 폭에서도 품목·금액이 먼저 보인다
    var b = build(Object.assign({}, opts || {}, { situation: situation, avoidRecent: true, compact: true }));
    return b.text;
  }

  /* ---------------- 스타일 주입 ---------------- */
  function injectCss() {
    if (typeof document === 'undefined' || document.getElementById('gamjaQuipsStyle')) return;
    var st = document.createElement('style'); st.id = 'gamjaQuipsStyle';
    st.textContent = [
      '#gamjaQuipBubble{position:fixed;z-index:1420;max-width:min(244px,calc(100vw - 24px));padding:9px 12px 10px;border-radius:16px;background:linear-gradient(180deg,#FFFDF7 0%,#F3FAF5 100%);border:1px solid #CFE6D9;box-shadow:0 8px 22px rgba(23,51,40,.16);color:#173328;font-family:inherit;font-size:12.5px;font-weight:800;line-height:1.45;letter-spacing:-.01em;word-break:keep-all;cursor:pointer;opacity:0;transform:translateY(6px) scale(.97);transition:opacity .22s ease,transform .22s ease;pointer-events:none;}',
      '#gamjaQuipBubble.on{opacity:1;transform:translateY(0) scale(1);pointer-events:auto;}',
      '#gamjaQuipBubble::after{content:"";position:absolute;right:18px;bottom:-7px;width:12px;height:12px;background:#F3FAF5;border-right:1px solid #CFE6D9;border-bottom:1px solid #CFE6D9;transform:rotate(45deg);border-bottom-right-radius:3px;}',
      '#gamjaQuipBubble .gq-who{display:block;font-size:10px;font-weight:800;color:#4F7B6C;margin-bottom:2px;letter-spacing:0;}',
      '.gamja-quip-badge{display:flex;align-items:center;gap:5px;margin-top:7px;padding:6px 10px;width:100%;max-width:100%;min-width:0;flex:0 0 auto;box-sizing:border-box;border-radius:11px;background:linear-gradient(180deg,#FFFDF7,#F1F8F3);border:1px solid #D5E8DC;color:#1E4D3B;font-size:11.5px;font-weight:800;line-height:1.4;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.gamja-quip-badge::before{content:"🐹";flex:0 0 auto;font-size:12px;}',
      '#gamjaToneSettingBox .gq-tone-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:7px;}',
      '#gamjaToneSettingBox .gq-tone-btn{appearance:none;min-height:40px;padding:6px 8px;border-radius:11px;border:1px solid #D5E2DC;background:#fff;color:#173328;font-family:inherit;font-size:12px;font-weight:800;line-height:1.3;cursor:pointer;letter-spacing:-.01em;box-shadow:0 2px 0 rgba(15,23,42,.06);}',
      '#gamjaToneSettingBox .gq-tone-btn.active{background:#1E6B55;border-color:#1E6B55;color:#fff;box-shadow:0 2px 0 rgba(0,0,0,.22);}'
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  /* ---------------- 말풍선 (감자집사 캐릭터 옆 작은 파스텔 말풍선) ---------------- */
  var bubbleTimer = null;
  function bubbleEl() {
    if (typeof document === 'undefined') return null;
    injectCss();
    var el = document.getElementById('gamjaQuipBubble');
    if (!el) {
      el = document.createElement('div');
      el.id = 'gamjaQuipBubble'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      el.innerHTML = '<span class="gq-who">🐹 감자집사</span><span class="gq-text"></span>';
      document.body.appendChild(el);
      el.addEventListener('click', function () { hideBubble(); });
    }
    return el;
  }
  function placeBubble(el) {
    try {
      var fab = document.getElementById('pjsFabBtn');
      var vw = window.innerWidth || 360, vh = window.innerHeight || 800;
      var bw = el.offsetWidth || 220, bh = el.offsetHeight || 60;
      var left, top;
      if (fab) {
        var r = fab.getBoundingClientRect();
        left = r.left + r.width / 2 - bw / 2;
        top = r.top - bh - 14;
        if (top < 70) top = r.bottom + 14;
      } else { left = vw - bw - 12; top = vh - bh - 120; }
      left = Math.max(8, Math.min(vw - bw - 8, left));
      top = Math.max(60, Math.min(vh - bh - 16, top));
      el.style.left = Math.round(left) + 'px'; el.style.top = Math.round(top) + 'px'; el.style.right = 'auto'; el.style.bottom = 'auto';
    } catch (e) {}
  }
  function showBubble(text, opts) {
    if (typeof document === 'undefined') return '';
    opts = opts || {};
    var el = bubbleEl(); if (!el) return '';
    el.querySelector('.gq-text').textContent = String(text || '');
    el.classList.add('on');
    placeBubble(el);
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(function () { hideBubble(); }, Math.max(1200, Number(opts.ms) || BUBBLE_MS));
    return String(text || '');
  }
  function hideBubble() { clearTimeout(bubbleTimer); var el = document.getElementById('gamjaQuipBubble'); if (el) el.classList.remove('on'); }

  /**
   * show(situation, opts) — 현재 말투로 한 줄 멘트를 만들어 감자집사 옆 말풍선에 3.5초 띄운다.
   * opts.force=false 면 같은 상황은 하루 1회만(도배 방지). opts.opts 는 build 로 전달.
   */
  function show(situation, opts) {
    opts = opts || {};
    if (!isSituation(situation)) return '';
    if (opts.serious || (opts.kind && SERIOUS_KINDS.indexOf(opts.kind) >= 0)) {
      return showBubble(serious(opts.message || opts.text || '').text, opts);
    }
    var day = readDay(); var key = 'seen_' + situation;
    if (!opts.force && day.date === todayIso() && day[key]) return '';
    var b = build(Object.assign({}, opts, { situation: situation }));
    if (day.date !== todayIso()) day = { date: todayIso() };
    day[key] = Date.now(); writeDay(day);
    showBubble(b.text, opts);
    return b.text;
  }

  /* ---------------- 카드 위 1줄 메모 배지 ---------------- */
  /** 식재료 낭비 카드 — 실제 버린 기록이 있을 때만(0건이면 표시 안 함) · 같은 날 같은 문구 반복 없음 */
  function onWasteRender() {
    try {
      var badge = document.getElementById('fridgeWasteQuipBadge');
      if (!badge) return '';
      var logs = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('fwaste_') === 0) { try { var w = JSON.parse(localStorage.getItem(k) || 'null'); if (w) logs.push(w); } catch (e) {} }
      }
      if (!logs.length) { badge.style.display = 'none'; badge.textContent = ''; return ''; }
      var day = readDay();
      badge.style.display = '';
      if (day.date === todayIso() && day.wasteBadge) { badge.textContent = day.wasteBadge; return day.wasteBadge; }
      var last = logs[logs.length - 1] || {};
      var line = badgeLine('waste', { item: last.name || '식재료', amt: Math.max(0, Number(last.price) || 0) });
      if (day.date !== todayIso()) day = { date: todayIso() };
      day.wasteBadge = line; writeDay(day);
      badge.textContent = line;
      return line;
    } catch (e) { return ''; }
  }
  /** 성적표 카드/미리보기 위 1줄 메모 배지 */
  function paintReportBadge(snap) {
    try {
      var badge = document.getElementById('houseReportQuipBadge');
      if (!badge) return '';
      var s = snap || {};
      var remain = Number(s.remain || 0);
      var summary = [];
      if (Number(s.total) > 0) summary.push('총 ' + won(s.total) + '원');
      if (Number(s.wasteMonth) > 0) summary.push('낭비 ' + won(s.wasteMonth) + '원');
      var summaryStr = summary.join(' · ');
      var bopts = {
        situation: 'monthly', tone: getTone(), item: '이번 달 살림', amt: Math.max(0, remain > 0 ? remain : (Number(s.total) || 0)),
        summaryLine: summaryStr ? summaryStr + ' 정리했어요.' : '지출과 절약을 차곡차곡 모았어요.',
        remainTxt: (remain >= 0 ? won(remain) + '원' : '초과 ' + won(Math.abs(remain)) + '원'), avoidRecent: true, compact: true
      };
      var line = '';
      for (var sdd = 0; sdd < 48; sdd++) {
        var bb = build(Object.assign({}, bopts, { seed: sdd }));
        if (!line) line = bb.text;
        if (summaryStr && bb.text.indexOf(summaryStr) >= 0) { line = bb.text; break; }
      }
      badge.style.display = ''; badge.textContent = line;
      var day = readDay(); if (day.date !== todayIso()) day = { date: todayIso() };
      day.reportBadge = line; writeDay(day);
      return line;
    } catch (e) { return ''; }
  }

  /* ---------------- 상황별 자동 트리거 ---------------- */
  /** 가계부 render 직후 — 오늘 지출 0원이면 하루 1회 무지출 칭찬 (월요일 아침·밤·주말 중 자연스러운 때) */
  function onLedgerRender(info) {
    try {
      info = info || {};
      if (!(Number(info.monthCount) >= 3)) return '';         // 기록이 거의 없는 처음 화면은 조용히
      if (Number(info.todayCount) !== 0) return '';           // 오늘 지출이 있으면 무지출 아님
      var now = new Date(); var h = now.getHours();
      if (slotOfNow(now) !== 'weekend' && h < 17) return '';  // 평일 낮에는 참고만
      var day = readDay();
      if (day.date === todayIso() && day.zeroSpend) return '';
      var cap = Number(info.dailyCap) || Math.round(Number(info.monthSpent) / Math.max(1, now.getDate())) || 10000;
      return show('zeroSpend', { force: true, amt: cap, monthly: false });
    } catch (e) { return ''; }
  }

  /* ---------------- 설정 화면 말투 스위치 4종 ---------------- */
  function renderSettings() {
    try {
      var box = document.getElementById('gamjaToneGrid'); if (!box) return false;
      var cur = getTone();
      box.innerHTML = TONES.map(function (t) {
        return '<button type="button" class="gq-tone-btn' + (t.id === cur ? ' active' : '') + '" data-gamja-tone="' + t.id + '" aria-pressed="' + (t.id === cur ? 'true' : 'false') + '">' + t.label + '</button>';
      }).join('');
      box.querySelectorAll('[data-gamja-tone]').forEach(function (b) {
        b.onclick = function () {
          var id = b.getAttribute('data-gamja-tone');
          setTone(id);
          try { if (root.WooriAppHooks && WooriAppHooks.toast) WooriAppHooks.toast('🎙 말투를 ' + toneLabel(id) + '(으)로 바꿨어요'); } catch (e0) {}
          try { showBubble(build({ situation: 'rescue', item: '말투 설정', amt: 0, avoidRecent: true }).text); } catch (e1) {}
        };
      });
      var note = document.getElementById('gamjaToneCurrent');
      if (note) note.textContent = toneLabel(cur);
      return true;
    } catch (e) { return false; }
  }
  function mountSettings() { injectCss(); return renderSettings(); }

  /* ---------------- 통계 · 테스트 지원 ---------------- */
  function stats() {
    return {
      version: VERSION, tones: TONES.map(function (t) { return { id: t.id, label: t.label }; }),
      situations: SITUATIONS.slice(), slots: SLOTS.slice(), units: units().map(function (u) { return { key: u.key, name: u.name, unit: u.unit, price: u.price, learned: !!u.learned }; }),
      comboSpace: comboSpaceCount(), recent: readRecent().length, tone: getTone()
    };
  }
  function __reset() { try { localStorage.removeItem(RECENT_KEY); localStorage.removeItem(DAY_KEY); } catch (e) {} learnedUnitsCache = null; hideBubble(); }

  var api = {
    VERSION: VERSION, TONES: TONES, SITUATIONS: SITUATIONS, SLOTS: SLOTS, SERIOUS_KINDS: SERIOUS_KINDS,
    getTone: getTone, setTone: setTone, toneLabel: toneLabel, comboSpaceCount: comboSpaceCount,
    build: build, badgeLine: badgeLine, serious: serious, formatByTone: formatByTone,
    show: show, showBubble: showBubble, hideBubble: hideBubble, bubbleMs: BUBBLE_MS,
    onWasteRender: onWasteRender, paintReportBadge: paintReportBadge, onLedgerRender: onLedgerRender,
    mountSettings: mountSettings, refreshUnits: refreshUnits, units: units, stats: stats, __reset: __reset,
    _slotOfNow: slotOfNow
  };
  root.WooriGamjaQuips = api;
  if (typeof document !== 'undefined') {
    injectCss();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { try { renderSettings(); } catch (e) {} });
    else { try { renderSettings(); } catch (e) {} }
  }
})(typeof window !== 'undefined' ? window : this);
