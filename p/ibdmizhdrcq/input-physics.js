/* ============================================================
 * 포켓집사 — ⌨️ 3갈래 입력 오타 물리학 원천규칙 (input-physics.js) · v1.0.215
 * ------------------------------------------------------------
 * 입력 방식마다 오타가 생기는 "물리적 원인"이 완전히 다르다.
 *   ① 두벌식 키보드(QWERTY)  — 옆키 인접 · 쌍자음/겹받침 분리 · 한영키 미전환 영타→한타
 *   ② 천지인 · 나랏글        — 같은 버튼 묶음 연타/덜 누름(획 가감) · 인접 키
 *   ③ 마이크 STT (순수 음성) — 발음 혼동 · 연음 · ㅎ 약화 · 띄어쓰기 뭉개짐 (영타 없음!)
 *
 * 모든 규칙은 단어 테이블 땜질이 아니라 일반 원칙(자모 분해·재조합 + 채널별 가중 편집거리
 * + 사전 후보 점수)이다. 영어 상품명/브랜드는 "한글 음절 성립률 + 영어 사전 점수"로 보호한다.
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.215';

  /* ---------------- 한글 자모 기본 테이블 ---------------- */
  var CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  var JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  var JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  var SINGLE_CONS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  // 겹받침·쌍받침은 한 글자 자모라서 두 자음으로 풀어 준다
  var JONG_PARTS = { 'ㄳ': ['ㄱ', 'ㅅ'], 'ㄵ': ['ㄴ', 'ㅈ'], 'ㄶ': ['ㄴ', 'ㅎ'], 'ㄺ': ['ㄹ', 'ㄱ'], 'ㄻ': ['ㄹ', 'ㅁ'], 'ㄼ': ['ㄹ', 'ㅂ'], 'ㄽ': ['ㄹ', 'ㅅ'], 'ㄾ': ['ㄹ', 'ㅌ'], 'ㄿ': ['ㄹ', 'ㅍ'], 'ㅀ': ['ㄹ', 'ㅎ'], 'ㅄ': ['ㅂ', 'ㅅ'], 'ㄲ': ['ㄱ', 'ㄱ'], 'ㅆ': ['ㅅ', 'ㅅ'] };
  // IME: 겹받침만 뒤 모음 앞에서 갈라진다 — 쌍자음(ㄲ·ㅆ) 받침은 통째로 다음 초성으로 간다 (아꼈어·가까)
  var JONG_SPLIT = { 'ㄳ': ['ㄱ', 'ㅅ'], 'ㄵ': ['ㄴ', 'ㅈ'], 'ㄶ': ['ㄴ', 'ㅎ'], 'ㄺ': ['ㄹ', 'ㄱ'], 'ㄻ': ['ㄹ', 'ㅁ'], 'ㄼ': ['ㄹ', 'ㅂ'], 'ㄽ': ['ㄹ', 'ㅅ'], 'ㄾ': ['ㄹ', 'ㅌ'], 'ㄿ': ['ㄹ', 'ㅍ'], 'ㅀ': ['ㄹ', 'ㅎ'], 'ㅄ': ['ㅂ', 'ㅅ'] };

  function jamoInfo(ch) {
    var c = ch.charCodeAt(0) - 0xAC00;
    if (c < 0 || c > 11171) return null;
    return { cho: Math.floor(c / 588), jung: Math.floor((c % 588) / 28), jong: c % 28 };
  }
  function composeSyl(cho, jung, jong) { return String.fromCharCode(0xAC00 + cho * 588 + jung * 28 + (jong || 0)); }
  function isSyl(ch) { var c = ch.charCodeAt(0) - 0xAC00; return c >= 0 && c <= 11171; }
  function isJamo(ch) { return ch >= 'ㄱ' && ch <= 'ㅣ'; }
  function isVowelJamo(ch) { return JUNG.indexOf(ch) >= 0; }
  function isConsJamo(ch) { return SINGLE_CONS.indexOf(ch) >= 0; }

  /* ============================================================
   * ① 두벌식(QWERTY) 물리 — 자판 배열 · 인접 가중치 · 영타→한타 IME 조합기
   * ============================================================ */
  // 두벌식 자판 그대로 (원준님 삼성 두벌식 키보드 사진 기준 · 3줄)
  var DUBEOL_ROWS = ['ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ', 'ㅁㄴㅇㄹㅎㅗㅓㅏㅣ', 'ㅋㅌㅊㅍㅠㅜㅡ'];
  // 위·아래 줄 손가락 인접 쌍 (자판 물리 좌표)
  var DUBEOL_VERT = ['ㅂㅁ', 'ㅈㄴ', 'ㄷㅇ', 'ㄱㄹ', 'ㅅㅎ', 'ㅛㅗ', 'ㅕㅓ', 'ㅑㅏ', 'ㅐㅣ', 'ㅁㅋ', 'ㄴㅌ', 'ㅇㅊ', 'ㄹㅍ', 'ㅗㅠ', 'ㅓㅜ', 'ㅏㅡ'];
  // 같은 키 + Shift(쌍자음·이중모음)
  var DUBEOL_SHIFT = ['ㅂㅃ', 'ㅈㅉ', 'ㄷㄸ', 'ㄱㄲ', 'ㅅㅆ', 'ㅐㅒ', 'ㅔㅖ'];

  // 두벌식 영문자 → 한글 자모
  var E2K = {
    q: 'ㅂ', w: 'ㅈ', e: 'ㄷ', r: 'ㄱ', t: 'ㅅ', y: 'ㅛ', u: 'ㅕ', i: 'ㅑ', o: 'ㅐ', p: 'ㅔ',
    a: 'ㅁ', s: 'ㄴ', d: 'ㅇ', f: 'ㄹ', g: 'ㅎ', h: 'ㅗ', j: 'ㅓ', k: 'ㅏ', l: 'ㅣ',
    z: 'ㅋ', x: 'ㅌ', c: 'ㅊ', v: 'ㅍ', b: 'ㅠ', n: 'ㅜ', m: 'ㅡ',
    Q: 'ㅃ', W: 'ㅉ', E: 'ㄸ', R: 'ㄲ', T: 'ㅆ', Y: 'ㅛ', U: 'ㅕ', I: 'ㅑ', O: 'ㅒ', P: 'ㅖ',
    A: 'ㅁ', S: 'ㄴ', D: 'ㅇ', F: 'ㄹ', G: 'ㅎ', H: 'ㅗ', J: 'ㅓ', K: 'ㅏ', L: 'ㅣ',
    Z: 'ㅋ', X: 'ㅌ', C: 'ㅊ', V: 'ㅍ', B: 'ㅠ', N: 'ㅜ', M: 'ㅡ'
  };
  // IME 모음 결합 (ㅏ+ㅣ=ㅐ 등)
  var VCOMB = {
    'ㅏㅣ': 'ㅐ', 'ㅓㅣ': 'ㅔ', 'ㅑㅣ': 'ㅒ', 'ㅕㅣ': 'ㅖ',
    'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ',
    'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ',
    'ㅡㅣ': 'ㅢ'
  };
  // IME 같은 자음 두 번 → 쌍자음(초성)
  var DCHO = { 'ㄱㄱ': 'ㄲ', 'ㄷㄷ': 'ㄸ', 'ㅂㅂ': 'ㅃ', 'ㅅㅅ': 'ㅆ', 'ㅈㅈ': 'ㅉ' };
  // IME 겹받침 결합
  var CJONG = {
    'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ',
    'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ', 'ㅅㅅ': 'ㅆ'
  };

  /**
   * 두벌식 IME 자동 조합기 — 영문 문자열을 실제 한글 자판으로 친 것처럼 조합한다.
   *  · 초성+중성(+종성), 겹받침/모음 결합, 종성의 다음 초성 이동(연음 분리)까지 한국어 IME 규칙 그대로.
   *  · 조합이 안 되는 자모가 남으면 strays 가 증가한다(→ 영어 보호 판단의 "음절 성립률").
   */
  function composeDubeol(latin) {
    var out = '', cur = null, pend = null, strays = 0;
    function emit(c) { out += composeSyl(c.cho, c.jung, c.jong); }
    var s = String(latin || '');
    for (var i = 0; i < s.length; i++) {
      var j = E2K[s[i]];
      if (!j) return { ok: false, text: '', strays: 99, reason: 'non_key' };
      var vi = JUNG.indexOf(j);
      if (vi >= 0) {                                   // ---- 모음 ----
        if (cur) {
          if (cur.jong === 0) {
            var vc = VCOMB[JUNG[cur.jung] + j];
            if (vc) { cur.jung = JUNG.indexOf(vc); continue; }
            emit(cur);
            cur = { cho: CHO.indexOf('ㅇ'), jung: vi, jong: 0 };
            strays++;                                  // 서로 안 붙는 모음 연속 → 영어적 패턴
            continue;
          }
          var jf = JONG[cur.jong], remain = 0, moveCho = jf;
          var jp = JONG_SPLIT[jf];
          if (jp) { remain = JONG.indexOf(jp[0]); moveCho = jp[1]; }
          var ci = CHO.indexOf(moveCho);
          if (ci < 0) {
            emit(cur); cur = { cho: CHO.indexOf('ㅇ'), jung: vi, jong: 0 }; strays++; continue;
          }
          cur.jong = remain; emit(cur);
          cur = { cho: ci, jung: vi, jong: 0 };
          continue;
        }
        if (pend) {
          var pc = CHO.indexOf(pend);
          if (pc < 0) { strays++; pc = CHO.indexOf('ㅇ'); }
          cur = { cho: pc, jung: vi, jong: 0 }; pend = null;
          continue;
        }
        strays++;                                      // 맨 앞 홀로 모음 → IME 밖 패턴
        cur = { cho: CHO.indexOf('ㅇ'), jung: vi, jong: 0 };
        continue;
      }
      // ---- 자음 ----
      if (cur) {
        if (cur.jong === 0) {
          var ji = JONG.indexOf(j);
          if (ji > 0) { cur.jong = ji; continue; }
          emit(cur); cur = null; pend = j; continue;   // ㄸㅃㅉ 는 받침이 될 수 없다
        }
        var cj = CJONG[JONG[cur.jong] + j];
        if (cj) { cur.jong = JONG.indexOf(cj); continue; }
        emit(cur); cur = null; pend = j; continue;
      }
      if (pend) {
        var dc = DCHO[pend + j] || DCHO[pend + j.toLowerCase()];
        if (dc) { pend = dc; continue; }
        strays++; out += pend; pend = j; continue;     // 자음 연속 → 영어 자음군
      }
      pend = j;
    }
    if (cur) { emit(cur); cur = null; }
    if (pend) { out += pend; strays++; }               // 받침 없는 홀자음으로 끝 = 미완성
    return { ok: strays === 0, text: out, strays: strays };
  }

  /* ---------------- 영어 상품명/브랜드 보호 (사전 점수) ---------------- */
  // 자주 쓰는 영어 단어 + 약어 + 브랜드/단위 (사전 "점수"용 — 단어 땜질 규칙이 아님)
  var EN_WORD_STR = 'the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what so up out if about who get which go me when make can like time no just him know take people into year your good some could them see other than then now look only come its over think also back after use two how our work first well way even new want because any these give day most us is was are were been has had did does doing done am were or off down again further once here where why while both each few more those little long great old own same right big high different small large next early young important public bad able man men women life child world school state family student country problem hand part place case week company system program question work government number night point home water room mother area money story fact month lot study book eye job word business issue side kind head house service friend father power hour game line end member law car city community name president team minute idea kid body information back parent face others level office door health person art war history party result change morning reason research girl guy moment air teacher force education foot boy age policy process music market sense nation plan college interest death experience effect class control care field development role effort rate heart drug show leader light voice wife police mind price report decision son view relationship town road arm difference value building action model season society tax director position player record paper space ground form event official matter center couple site project hit base activity star table need court produce eat teach oil half situation easy cost industry figure street image itself phone either data cover quite picture clear practice piece land recent describe product doctor wall patient worker news test movie certain north love personal open support simply third technology catch step baby computer type attention draw film tree source red nearly organization choose cause hair look point century evidence window difficult listen soon culture billion chance brother energy period course summer less realize hundred available plant likely opportunity term short letter condition choice single rule daughter administration south floor campaign material population economy medical hospital church close thousand risk current fire future wrong involve defense anyone increase security bank myself certainly west sport board seek per subject officer private rest behavior deal performance fight throw top quickly past goal second bed order author fill represent focus foreign drop blood upon agency push nature color recently store reduce sound note fine before moment left strong special mind behind develop share similar ground';
  var EN_ABBR_STR = 'apk url uri gps cctv usb pdf sms mms tv pc ai ok app api cvs kfc cgv kt skt lg cu gs kg cm mm km ml cc mg dl gb mb kb tb hi hey bye yes no oh ah wow lol asap faq vip ceo cfo diy edm it qa ui ux id ip pc tv dvd bd cd dpi hdr lcd led oled ram rom ssd hdd cpu gpu wifi bluetooth ios android mac win doc xls ppt txt zip mp3 mp4 avi jpg png gif bmp htm html css js php sql json xml http https www com net org kr co io app store play';
  var EN_BRAND_STR = 'milk shampoo conditioner coca cola coke pepsi sprite fanta zero coffee latte americano espresso tea water juice beer wine pizza chicken burger sandwich salad cereal yogurt cheese butter egg eggs bread rice noodle ramen kimchi tofu apple banana orange grape lemon strawberry tomato potato onion carrot garlic pepper salt sugar oil sauce ketchup mayo honey jam chocolate candy cookie snack chip chips icecream lotion cream serum toner essence ampoule lipbalm lipstick shampoo rinse conditioner soap detergent tissue wetwipe mask perfume sunscreen cushion foundation shampoo coca-cola coca cola milk shake smoothie vitamin omega protein collagen mineral tablet capsule softgel spray foam gel pad patch cotton swab razor toothbrush toothpaste floss towel shampoo';
  var EN_WORDS = (function () {
    var m = {}, all = (EN_WORD_STR + ' ' + EN_ABBR_STR + ' ' + EN_BRAND_STR).toLowerCase().split(/\s+/);
    for (var i = 0; i < all.length; i++) if (all[i]) m[all[i]] = 1;
    return m;
  })();
  // 상품명에 흔한 영문 조각(복합어) — 사전에 없어도 영문 신호가 강한 패턴
  var EN_SUFFIX_RE = /(?:tion|sion|ing|ment|ness|able|ible|ical|ology|graphy|phone|ware|soft|mart|plus|max|pro|mini|zero|light|fresh|care|shop|mall|bank|card|pay|tech|bio|lab|farm|food|drink|milk|cream|soap|wash|clean|soft|baby|kids?)$/i;

  function isLikelyEnglish(tok) {
    if (!/^[A-Za-z]+$/.test(tok)) return true;                  // 숫자·하이픈·기호 섞임(1L·Coca-Cola·GS25)
    var low = tok.toLowerCase();
    if (EN_WORDS[low]) return true;
    // 전체 대문자 약어(URL·APK·GPS…) 또는 한 글자
    if (tok.length <= 1) return true;
    if (tok.length <= 4 && tok === tok.toUpperCase()) return true;
    var comp = composeDubeol(tok);
    if (!comp.ok) return true;                                   // 한글 음절 성립률 < 100% → 영어
    // 영문 어미·복합어 신호 (길이 5+)
    if (tok.length >= 5 && EN_SUFFIX_RE.test(tok)) return true;
    return false;
  }

  /**
   * 영타→한타 — 한영키를 안 누르고 친 영문 토큰만 두벌식 자판으로 조합한다.
   *  · 영어 단어·약어·브랜드·숫자/기호 섞인 토큰은 그대로 둔다(오변환 0).
   *  · 문장부호(?, !, ., ,)는 토큰 앞뒤에 붙여 보존한다.
   */
  function e2k(text, opts) {
    opts = opts || {};
    var s = String(text == null ? '' : text);
    if (!s) return { text: s, converted: [], count: 0 };
    var parts = s.split(/(\s+)/);
    var out = [], conv = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part || /^\s+$/.test(part)) { out.push(part); continue; }
      var m = /^([^\x00-\x7F]*?)([A-Za-z]+)([^\x00-\x7F]*?)$/.exec(part);
      // 앞뒤에 한글/문장부호가 붙은 경우(예: "dksgdk?" "가 dndb") 토큰만 분리
      var pre = '', core = '', post = part;
      var mm = /^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/.exec(part);
      if (mm) { pre = mm[1]; core = mm[2]; post = mm[3]; } else { out.push(part); continue; }
      if (!core) { out.push(part); continue; }
      if (isLikelyEnglish(core)) { out.push(part); continue; }
      var comp = composeDubeol(core);
      if (!comp.ok || !comp.text) { out.push(part); continue; }
      out.push(pre + comp.text + post);
      conv.push({ raw: core, ko: comp.text });
    }
    return { text: out.join(''), converted: conv, count: conv.length };
  }

  /* ============================================================
   * ② 두벌식 · 천지인 · 나랏글 · STT — 채널별 자모 혼동 가중치
   * ============================================================ */
  function addPair(map, a, b, c) {
    if (!map[a]) map[a] = {};
    if (!map[b]) map[b] = {};
    if (map[a][b] == null || c < map[a][b]) map[a][b] = c;
    if (map[b][a] == null || c < map[b][a]) map[b][a] = c;
  }
  function addGroups(map, groups, c) {
    for (var g = 0; g < groups.length; g++) {
      var s = groups[g];
      for (var i = 0; i < s.length; i++) for (var j = 0; j < s.length; j++) if (i !== j) addPair(map, s[i], s[j], c);
    }
  }

  var CH_COST = {};

  // ---- ① 두벌식: 옆키(가로·세로·Shift 같은 키) 인접 0.35 ----
  (function () {
    var m = {};
    DUBEOL_ROWS.forEach(function (row) { for (var i = 0; i + 1 < row.length; i++) addPair(m, row[i], row[i + 1], 0.35); });
    DUBEOL_VERT.forEach(function (p) { addPair(m, p[0], p[1], 0.4); });
    DUBEOL_SHIFT.forEach(function (p) { addPair(m, p[0], p[1], 0.35); });
    CH_COST.dubeolsik = m;
  })();

  // ---- ② 천지인: 같은 버튼 묶음 연타·덜 누름(획 오타) 0.35 ----
  var CHEONJIIN_GROUPS = ['ㄱㅋㄲ', 'ㄴㄹ', 'ㄷㅌㄸ', 'ㅂㅍㅃ', 'ㅅㅎㅆ', 'ㅈㅊㅉ', 'ㅇㅁ', 'ㅏㅑㅓㅕ', 'ㅗㅛㅜㅠ', 'ㅐㅔ'];
  (function () {
    var m = {};
    addGroups(m, CHEONJIIN_GROUPS, 0.35);
    CH_COST.cheonjiin = m;
  })();

  // ---- ② 나랏글(SKY·단모음): 획 추가/제거 + 같은 가족 + 자판 인접 ----
  var STROKES = {
    'ㄱ': 1, 'ㅋ': 2, 'ㄲ': 2, 'ㄴ': 1, 'ㄷ': 2, 'ㅌ': 3, 'ㄸ': 3, 'ㄹ': 3, 'ㅁ': 3,
    'ㅂ': 4, 'ㅍ': 5, 'ㅃ': 5, 'ㅅ': 2, 'ㅆ': 4, 'ㅈ': 3, 'ㅊ': 4, 'ㅉ': 4, 'ㅇ': 1, 'ㅎ': 3,
    'ㅏ': 2, 'ㅑ': 3, 'ㅓ': 2, 'ㅕ': 3, 'ㅗ': 2, 'ㅛ': 3, 'ㅜ': 2, 'ㅠ': 3, 'ㅡ': 1, 'ㅣ': 1,
    'ㅐ': 3, 'ㅔ': 3, 'ㅒ': 4, 'ㅖ': 4, 'ㅘ': 4, 'ㅙ': 5, 'ㅚ': 4, 'ㅝ': 4, 'ㅞ': 5, 'ㅟ': 4, 'ㅢ': 2
  };
  var NARAT_FAMILY = ['ㄱㅋㄲ', 'ㄷㅌㄸ', 'ㅂㅍㅃ', 'ㅈㅊㅉ', 'ㅅㅆㅎ', 'ㅏㅑ', 'ㅓㅕ', 'ㅗㅛ', 'ㅜㅠ', 'ㅐㅒㅔㅖ', 'ㅘㅙㅚ', 'ㅝㅞㅟ'];
  (function () {
    var m = {};
    addGroups(m, NARAT_FAMILY, 0.35);
    var keys = Object.keys(STROKES);
    for (var i = 0; i < keys.length; i++) for (var j = 0; j < keys.length; j++) {
      if (i === j) continue;
      var a = keys[i], b = keys[j];
      var isC1 = SINGLE_CONS.indexOf(a) >= 0, isC2 = SINGLE_CONS.indexOf(b) >= 0;
      var isV1 = JUNG.indexOf(a) >= 0, isV2 = JUNG.indexOf(b) >= 0;
      if (isC1 !== isC2 || isV1 !== isV2) continue;
      if (Math.abs(STROKES[a] - STROKES[b]) === 1) addPair(m, a, b, 0.42);
    }
    // 나랏글도 자판 인접은 어느 정도 가중
    DUBEOL_ROWS.forEach(function (row) { for (var k = 0; k + 1 < row.length; k++) addPair(m, row[k], row[k + 1], 0.5); });
    CH_COST.naratgul = m;
  })();

  // ---- ③ STT: 순수 발음 혼동 (예사/된/거센소리 · 모음 · ㅎ 약화) ----
  (function () {
    var m = {};
    addGroups(m, ['ㅐㅔㅖ', 'ㅒㅖ', 'ㅚㅙㅞ', 'ㅢㅡㅣ', 'ㄱㄲㅋ', 'ㄷㄸㅌ', 'ㅂㅃㅍ', 'ㅅㅆ', 'ㅈㅉㅊ', 'ㅎㅇ', 'ㅎㄱ', 'ㅎㄷ', 'ㅎㅂ', 'ㅎㅈ', 'ㅆㅉ', 'ㅇㅁ'], 0.35);
    CH_COST.stt = m;
  })();

  /* ============================================================
   * 자모 분해 · 분리 복원 · 채널별 가중 편집거리
   * ============================================================ */
  function decompose(str) {
    var out = [];
    var s = String(str == null ? '' : str).replace(/\s+/g, '');
    for (var i = 0; i < s.length; i++) {
      var ch = s[i], j = jamoInfo(ch);
      if (j) {
        out.push(CHO[j.cho], JUNG[j.jung]);
        if (j.jong) { var f = JONG[j.jong], fp = JONG_PARTS[f] || [f]; for (var k = 0; k < fp.length; k++) out.push(fp[k]); }
      } else if (isJamo(ch)) out.push(ch);
      else if (/[a-z0-9]/i.test(ch)) out.push(ch.toLowerCase());
      else out.push(ch);
    }
    return out;
  }

  /**
   * 쌍자음·겹받침 분리 복원 — "잌ㅅ게끔"→"있게끔", "갓ㅅ어"→"갔어", "달ㄱ"→"닭", "갑ㅅ"→"값"
   *  ① 받침 + 홀자음이 겹받침이 되면 합친다 (ㄹ+ㄱ=ㄺ, ㅂ+ㅅ=ㅄ, ㄴ+ㅎ=ㄶ …)
   *  ② 합칠 수 없으면 홀자음을 두 번 친 쌍받침(ㅅㅅ=ㅆ)으로 본다 (잌ㅅ→있: 앞 받침은 옆키/미스)
   *  ③ 그것도 안 되면 홀자음이 진짜 받침 (앞 받침은 미스)
   */
  function rejoinSplit(text) {
    var s = String(text == null ? '' : text);
    if (!/[ㄱ-ㅎ]/.test(s)) return { text: s, n: 0 };
    var out = '', n = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i], nx = s[i + 1];
      var ji = jamoInfo(ch);
      if (ji && ji.jong > 0 && nx && nx >= 'ㄱ' && nx <= 'ㅎ' && isConsJamo(nx)) {
        var jf = JONG[ji.jong];
        var comp = CJONG[jf + nx];
        if (comp) { out += composeSyl(ji.cho, ji.jung, JONG.indexOf(comp)); i++; n++; continue; }
        var dbl = CJONG[nx + nx];
        if (dbl) { out += composeSyl(ji.cho, ji.jung, JONG.indexOf(dbl)); i++; n++; continue; }
        var jn = JONG.indexOf(nx);
        if (jn > 0) { out += composeSyl(ji.cho, ji.jung, jn); i++; n++; continue; }
      }
      // 홀자음 + 모음으로 시작하는 받침 없는 글자? (예: "갓ㅅ" 외 "ㅅ"+"ㅏ" 형태는 분리 대상 아님)
      out += ch;
    }
    return { text: out, n: n };
  }

  /** 표준 연음(받침 → 다음 ㅇ초성 자리로 이동) — STT 음성 비교용 */
  function liaison(str) {
    var s = String(str || '').replace(/\s+/g, '');
    var arr = [], i;
    for (i = 0; i < s.length; i++) arr.push(jamoInfo(s[i]));
    for (i = 0; i < arr.length - 1; i++) {
      var a = arr[i], b = arr[i + 1];
      if (!a || !b) continue;
      if (a.jong > 0 && b.cho === 11) {                 // cho 11 = ㅇ
        var jf = JONG[a.jong], jp2 = JONG_PARTS[jf];
        if (!jp2 && CHO.indexOf(jf) >= 0) {
          a.jong = 0;
          b.cho = CHO.indexOf(jf);
        } else if (jp2) {
          // 겹받침은 뒤 글자만 넘어간다 · ㄶ/ㅀ 뒤 모음이면 앞 자음이 넘어가고 ㅎ은 사라진다 (많아→마나, 싫어→시러)
          if (jp2[1] === 'ㅎ') { a.jong = 0; b.cho = CHO.indexOf(jp2[0]); }
          else { a.jong = JONG.indexOf(jp2[0]); b.cho = CHO.indexOf(jp2[1]); }
        }
      }
    }
    var out = '';
    for (i = 0; i < arr.length; i++) {
      if (arr[i]) out += composeSyl(arr[i].cho, arr[i].jung, arr[i].jong);
      else out += s[i];
    }
    return out;
  }
  /** ㅎ 약화 — 좋아→조아, 많아→마나, 히→이 (받침 ㅎ/ㅀ·ㄶ 뒤 모음, ㅎ+ㅣ) */
  function hWeak(str) {
    var s = String(str || '').replace(/\s+/g, '');
    var arr = [], i;
    for (i = 0; i < s.length; i++) arr.push(jamoInfo(s[i]));
    for (i = 0; i < arr.length; i++) {
      var a = arr[i]; if (!a) continue;
      var nextIsVowel0 = (i + 1 >= arr.length) || (arr[i + 1] && arr[i + 1].cho === 11);
      if (a.jong > 0 && nextIsVowel0) {
        var jf = JONG[a.jong], jp3 = JONG_PARTS[jf];
        if (jf === 'ㅎ') a.jong = 0;
        else if (jp3 && jp3[1] === 'ㅎ') a.jong = JONG.indexOf(jp3[0]);
      }
      if (a.cho === 18 && a.jung === 20) a.cho = 11;      // 히 → 이 (ㅎ+ㅣ 약화)
    }
    var out = '';
    for (i = 0; i < arr.length; i++) out += arr[i] ? composeSyl(arr[i].cho, arr[i].jung, arr[i].jong) : s[i];
    return out;
  }

  function jamoCost(a, b, channel) {
    if (a === b) return 0;
    var tbl = CH_COST[channel] || CH_COST.dubeolsik;
    if (tbl[a] && tbl[a][b] != null) return tbl[a][b];
    return 1;
  }
  function insDelCost(ch, neighbor, channel) {
    // 쌍자음/된소리·중복 자모 분리(ㅆ↔ㅅㅅ) 삽입·삭제 0.3 · STT ㅎ 약화 0.35
    if (channel === 'stt' && ch === 'ㅎ') return 0.35;
    if (neighbor && ch === neighbor) return 0.3;
    if (channel !== 'stt' && (ch === 'ㅆ' || ch === 'ㄲ')) return 0.35;
    return 1;
  }
  function editDist(A, B, channel) {
    var n = A.length, m = B.length;
    if (!n) return m; if (!m) return n;
    var prev = new Array(m + 1), cur = new Array(m + 1), i, j;
    for (j = 0; j <= m; j++) prev[j] = j;
    for (i = 1; i <= n; i++) {
      cur[0] = i;
      for (j = 1; j <= m; j++) {
        var sub = prev[j - 1] + jamoCost(A[i - 1], B[j - 1], channel);
        var del = prev[j] + insDelCost(A[i - 1], i > 1 ? A[i - 2] : '', channel);
        var ins = cur[j - 1] + insDelCost(B[j - 1], j > 1 ? B[j - 2] : '', channel);
        cur[j] = Math.min(sub, del, ins);
      }
      var t = prev; prev = cur; cur = t;
    }
    return prev[m];
  }

  function compact(s) { return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase(); }
  function spaceBoundaries(s) {
    var out = [], seen = 0;
    for (var i = 0; i < s.length; i++) { if (s[i] === ' ' && i > 0 && i < s.length - 1) out.push(seen); if (s[i] !== ' ') seen++; }
    return out;
  }
  function spacingDiff(a, b) {
    var ba = spaceBoundaries(String(a || '').trim()), bb = spaceBoundaries(String(b || '').trim());
    if (!ba.length && !bb.length) return 0;
    var diff = 0, used = {};
    for (var i = 0; i < ba.length; i++) {
      var hit = false; for (var j = 0; j < bb.length; j++) { if (bb[j] === ba[i] && !used[j]) { used[j] = 1; hit = true; break; } }
      if (!hit) diff++;
    }
    for (var k = 0; k < bb.length; k++) if (!used[k]) diff++;
    return diff;
  }

  /** 채널별 가중 자모 유사도 0~1 */
  function similarity(a, b, channel) {
    channel = channel || 'dubeolsik';
    var sa = String(a == null ? '' : a).trim(), sb = String(b == null ? '' : b).trim();
    if (!sa || !sb) return 0;
    if (sa === sb) return 1;
    if (channel === 'dubeolsik' || channel === 'cheonjiin' || channel === 'naratgul') {
      sa = rejoinSplit(sa).text; sb = rejoinSplit(sb).text;
    }
    var ca = compact(sa), cb = compact(sb);
    if (ca === cb) return 1;
    if (ca.length >= 2 && cb.length >= 2 && (ca.indexOf(cb) >= 0 || cb.indexOf(ca) >= 0)) {
      var sL = Math.min(ca.length, cb.length), lL = Math.max(ca.length, cb.length);
      return Math.max(0.8, sL / lL);
    }
    var A = decompose(ca), B = decompose(cb);
    var base = Math.max(0, 1 - editDist(A, B, channel) / Math.max(A.length, B.length, 1));
    if (channel === 'stt') {
      // 연음 · ㅎ 약화 변형까지 최대로 본다
      var variantsB = [cb];
      try { var lb = liaison(cb); if (lb !== cb) variantsB.push(lb); } catch (e1) {}
      try { var hb = hWeak(cb); if (hb !== cb) variantsB.push(hb); } catch (e2) {}
      try { var hb2 = hWeak(liaison(cb)); if (variantsB.indexOf(hb2) < 0) variantsB.push(hb2); } catch (e3) {}
      for (var v = 0; v < variantsB.length; v++) {
        if (variantsB[v] === ca) { base = 1; break; }
        var Bv = decompose(variantsB[v]);
        var sv = Math.max(0, 1 - editDist(A, Bv, 'stt') / Math.max(A.length, Bv.length, 1));
        if (sv > base) base = sv;
      }
      // 띄어쓰기 뭉개짐 전용 가중치 — STT는 띄어쓰기 차이를 아주 가볍게 본다
      var sd = spacingDiff(sa, sb);
      if (sd > 0) base = Math.max(0, base - Math.min(0.12, sd * 0.02));
    }
    return base;
  }

  /* ============================================================
   * 사전 후보 보정 — 채널별 편집거리로 가장 가까운 낱말 하나만 (마진 포함)
   * ============================================================ */
  var STOP_WORDS = (function () {
    var s = '뭐에 무엇에 어디에 어디서 뭐가 뭐를 뭐로 뭐야 뭐지 아니 아냐 아니야 아니고 아니라 아니에요 많이 적게 열어 열어줘 보여 보여줘 켜줘 꺼줘 지워 바꿔 고쳐 찾아 담아 넣어 알려 해줘 줘 줘요 이거 그거 저거 그냥 진짜 빨리 같이 다시 조금 방금 지금 오늘 어제 내일 모두 전부 먹어 샀어 썼어 냈어 줬어 탔어 이랑 하고 부터 까지 에서 으로 에는 있어 없어 얼마 언제 어디 어떻게 왜 그래서 그러면 하지만 그리고 그런데 이번 다음 지난 올해 내년 아침 점심 저녁 새벽 오전 오후 하나 둘 셋 넷 다섯 여섯 일곱 여덟 아홉 열 개 원 년 월 일 시 분 초';
    var m = {}; s.split(/\s+/).forEach(function (w) { if (w) m[w] = 1; }); return m;
  })();

  var DOMAIN_VOCAB_STR =
    '학습만 쓰일 있게 없게 엄마 아빠 할머니 할아버지 아내 신랑 남편 아들 딸 가계부 냉장고 냉동실 팬트리 유통기한 소비기한 영수증 사진 보험 보험료 실손 보장내역 연금저축 연금 자동매수 자동이체 배당 재투자 연말정산 고정비 관리비 가스비 전기세 경조사 모임 회비 축의금 조의금 기부 여행 통장 비상금 목적 모으기 목표 금액 적립금 카드 실적 지역화폐 충전 예수금 잔액 결제 환급 공제 의료비 월세 통신비 구독 생신 생일 환갑 칠순 기념일 오늘 어제 내일 이번 다음 지난달 기록 추가 삭제 수정 변경 바꿔 알려 만들어 계산 정리 켜 꺼 보여 찾아 야채칸 계란칸 선반 문짝 영양제 복용 주식 코인 비트코인 이더리움 삼성전자 증권 거래소 업비트 빗썸 체결 미체결 월급 용돈 식비 외식 장보기 마트 편의점 커피 택시 버스 지하철 주유 문자 알림 잔고 부족 들어왔어 샀어 썼어 먹었어 있어 없어 많아 적어 얼마 언제 어디 어떻게 뭐야 뭐가 해줘 주세요 할까 할게 였어 했어 됐어 이야 거야 거든 잖아 는데 는데요 습니다 ' +
    '우유 사과 감자 고구마 김치 계란 두부 치즈 요거트 생크림 아이스크림 만두 삼겹살 돼지고기 소고기 닭고기 닭가슴살 베이컨 새우 고등어 오징어 참치 참치캔 컵라면 라면 떡볶이 떡만둣국 떡볶이떡 불닭 불닭떡볶이 짜장 짜파게티 비빔면 진라면 신라면 안성탕면 오징어짬뽕 짬뽕 감자탕 감자탕 큰사발면 사발면 콜라 제로콜라 사이다 칠성사이다 생수 삼다수 주스 커피믹스 아메리카노 스타벅스 카페라떼 라떼 차 와인 맥주 소주 막걸리 식빵 빵 크루아상 샐러드 케첩 마요네즈 간장 된장 고추장 참기름 설탕 소금 후추 기름 쌀 밀가루 당면 미역 김 깻잎 대파 양파 마늘 당근 감자 배추 상추 버섯 호박 브로콜리 토마토 오이 고춧가루 고추 호두 아몬드 땅콩 견과류 비타민 비타민D 유산균 오메가3 루테인 엽산 철분 마그네슘 칼슘 아연 오메가 ' +
    '샴푸 린스 컨디셔너 치약 칫솔 비누 세제 주방세제 섬유유연제 물티슈 휴지 화장지 수건 면봉 마스크 로션 세럼 선크림 선스틱 립밤 향수 클렌저 폼클렌징 토너 에센스 크림 바디로션 핸드크림 마스크팩 쿠션 파운데이션 헤어세럼 스프레이 면도기 세안제 치실 필터 정수기필터 ' +
    '서울우유 매일우유 남양우유 덴마크 요플레 액티비아 비요뜨 스타벅스 이마트 홈플러스 롯데마트 코스트코 농협 하나로마트 편의점 GS25 CU 세븐일레븐 미니스톱 올리브영 다이소 쿠팡 쿠팡이츠 배달의민족 배민 요기요 땡겨요 여수페이 삼성페이 네이버페이 카카오페이 토스페이 섬섬여수페이 롯데카드 신한카드 삼성카드 현대카드 국민카드 하나카드 농협카드 우리카드 ' +
    '냉동실 냉장실 냉장 냉동 실온 욕실 베란다 현관 주방 거실 안방 화장대 수납장 서랍 약통 약장 응급약 소화제 진통제 감기약 밴드 연고 알약 가루약 ' +
    '오천 오만 이만 삼만 오만원 만원 오천원 천원 백원 십원 유통기한 소비기한 제조일 권장 기한 만료 임박 버림 먹음 소진 구매 가격 단가 할인 쿠폰 포인트 적립 사용 완료 취소 반품 교환 환불 결제수단 신용카드 체크카드 현금 계좌이체 간편결제 자동결제 ' +
    '아침밥 점심밥 저녁밥 야식 간식 간식거리 장바구니 바구니 확인표 저장 등록 입고 출고 차감 수량 위치 보관 보관함 보관위치 언제까지 언제부터 얼마나 며칠 하루 일주일 한달 이번달 지난달 다음달 첫주 마지막주 월초 월말 ' +
    '안과 치과 피부과 내과 외과 소아과 산부인과 정형외과 이비인후과 신경외과 가정의학과 병원 약국 진료 진료비 처방 처방전 검진 건강검진 예방접종 백신 접종 주사 링거 입원 퇴원 수술 검사 초음파 엑스레이 MRI CT ' +
    '자동차 차량 보험료 유류비 주유비 주차비 통행료 자동차세 자동차보험 운전면허 보험만기 검사일 정비 정비소 타이어 엔진오일 와이퍼 브레이크 배터리 ' +
    '월세 전세 보증금 대출 이자 상환 관리비 공과금 수도세 도시가스 가스요금 전기요금 인터넷 인터넷비 휴대폰 휴대폰요금 알뜰폰 구독료 넷플릭스 유튜브 프리미엄 멜론 지니 스포티파이 쿠팡플레이 티빙 웨이브 디즈니플러스 ' +
    '연말정산 간소화 의료비 공제 교육비 공제 월세액 공제 기부금 공제 보장성 보험료 연금저축소득공제 신용카드 공제 체크카드 공제 현금영수증 공제 소득공제 세액공제 환급금 추가납부 ' +
    '주식투자 비상금 저축 적금 예금 청약 청약통장 목돈 목적통장 여행통장 경조사비 경조사비통장 차량유지비통장 노후자금 자녀교육비 비상금통장 재형저축 연금계좌 퇴직연금 개인연금 국민연금 건강보험 국가유공자 ' +
    '생일파티 생일선물 어버이날 어린이날 스승의날 크리스마스 설날 추석 명절 명절선물 세뱃돈 용돈 드리기 선물하기 축하 감사 위로 조문 문상 축하금 ' +
    '고양이 강아지 반려동물 사료 모래 간식 장난감 예방접종 병원비 동물병원 중성화 미용 목욕 펫보험 ' +
    '일기 메모 수첩 일정 계획 루틴 스케줄 알림 타이머 미니앱 화면 버튼 설정 변경 저장 홈 화면 탭 메뉴 목록 조회 상세 편집 ' +
    '상품 이름 품목 바코드 상품명 가격 원산지 브랜드 제조사 내용량 유통 소비 기한 냉동 냉장 실온 가열 조리 레시피 재료 요리 ' +
    '월요일 화요일 수요일 목요일 금요일 토요일 일요일 주말 평일 공휴일 연휴 휴가 휴일 여행지 숙소 항공기 기차 버스터미널 ' +
    '연습 공부 시험 합격 자격증 소방시설관리사 방사성동위원소 일반면허 공고 채용 지원 근무 회사 출근 퇴근 알바 아르바이트 월급날 급여 보너스 상여금 ' +
    '좋아요 좋아한다 많아요 많다 싫어요 싫다 괜찮아요 괜찮다 감사해요 감사합니다 미안해요 죄송합니다 알겠어요 알겠습니다 맞아요 아니요 그래요 그렇죠 됐어요 됐다 했어요 했다 있어요 없어요 먹었어요 샀어요 썼어요 ' +
    '오늘내일 모레 어제까지 내일까지 이번주 다음주 지난주 이번달 다음달 지난달 올해 내년 작년 아까 방금 이따 이따가 나중에 지금부터 ' +
    '오천원 만오천원 이만원 삼만원 오만원 십만원 백만원 이천원 삼천원 사천원 오천오백원 천오백원 ' +
    '과일 채소 정육 수산 식품 음료 주류 조미료 양념 반찬 밑반찬 즉석식품 냉동식품 간편식 건강식품 유제품 ' +
    '화장품 생활용품 주방용품 세탁용품 청소용품 욕실용품 문구류 완구류 반려동물용품 의약품 의약외품 ' +
    '카드값 카드대금 생활비 고정지출 변동지출 예산 지출 수입 저축 투자 자산 부채 순자산 현금잔액 통장잔액 ' +
    '이체 송금 입금 출금 자동납부 납부 완납 미납 연체 분할 납부액 청구서 고지서 영수증서 ' +
    '이름 별명 연락처 전화번호 주소 생년월일 기념일날 생일날 결혼기념일 첫만남 기념일 ' +
    '자동차보험 건강보험 실비보험 암보험 종신보험 정기보험 변액보험 연금보험 저축보험 ' +
    '월간 주간 일간 연간 분기 반기 매일 매주 매월 매년 ' +
    '내역 목록 요약 상세 조회 검색 기간 날짜 금액 합계 평균 건별 전체 최근 순위 비율 통계 비교 차이 내역서 거래내역 사용내역 결제내역 목록보기 내역보기 ' +
    '과자 스낵 쿠키 크래커 사탕 젤리 초콜릿 아이스크림 빙과 음료 주스 탄산수 과일 채소 두부 계란 우유 물 생수 커피 차 맥주 소주 막걸리 와인 한국어 영어 숫자 문자 사진 동영상 약속 일정 회의 ' +
    '우동 짬뽕 짜장면 파스타 스파게티 쫄면 갔어 왔어 했어 냈어 탔어 줬어 봤어 샀어요 썼어요 갔어요 왔어요 했어요 냈어요 먹었어 먹었어요 넣었어 열었어 풀었어 받았어 받았어요 벌었어 보냈어 마셨어 잤어 샀다 갔다 왔다 했다 먹었다 봤다 줬다 냈다 탔다 썼다 있다 있어 없어 없어요 없었다 있어요 받았다 왔다 갔다 했다 썼다 열었다 ';
  var DOMAIN_VOCAB = DOMAIN_VOCAB_STR.split(/\s+/).filter(function (w) { return w.length >= 2; });

  var _vocabCache = null;
  function defaultVocab() {
    if (_vocabCache && Date.now() - _vocabCache.at < 30000) return _vocabCache.list;
    var seen = {}, list = [];
    function push(w) {
      w = String(w || '').replace(/\s+/g, '');
      if (w.length < 2 || !/^[가-힣]+$/.test(w) || seen[w]) return;
      seen[w] = 1; list.push(w);
    }
    DOMAIN_VOCAB.forEach(push);
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i); if (!k) continue;
        try {
          if (k === 'people_names' || k === 'people_names_v1') { var pn = JSON.parse(localStorage.getItem(k) || '[]'); if (Array.isArray(pn)) pn.forEach(push); }
          else if (k.indexOf('pay_wallet_') === 0) { var w = JSON.parse(localStorage.getItem(k) || 'null'); if (w && w.name) push(w.name); }
          else if (k.indexOf('asset_stk_') === 0 || k.indexOf('asset_pen_stk_') === 0) { var st = JSON.parse(localStorage.getItem(k) || 'null'); if (st && st.name) push(String(st.name).split(/\s+/)[0]); }
          else if (k.indexOf('custom_') === 0 || k.indexOf('pantry_item_') === 0 || k.indexOf('med_item_') === 0) { var it = JSON.parse(localStorage.getItem(k) || 'null'); if (it && it.name && it.name.length <= 12) push(it.name); }
          else if (k.indexOf('fplan_') === 0) { var fp = JSON.parse(localStorage.getItem(k) || 'null'); if (fp && fp.title) String(fp.title).split(/\s+/).forEach(function (w2) { if (w2.length >= 2 && w2.length <= 8) push(w2); }); }
        } catch (e1) {}
      }
    } catch (e2) {}
    _vocabCache = { at: Date.now(), list: list };
    return list;
  }

  var PARTICLE_RE = /(에서|에는|에|을|를|은|는|이|가|도|만|으로|로|와|과|하고|부터|까지|야|아|요)$/;
  var CH_THRESHOLD = { dubeolsik: 0.86, cheonjiin: 0.82, naratgul: 0.82, stt: 0.86 };

  function firstSylCho(w) { var j = w && w.length ? jamoInfo(w[0]) : null; return j ? j.cho : -1; }

  /** 낱말 하나를 사전 후보로 보정 — 반환 null 이면 그대로 둔다 */
  function fixWord(word, vocab, channel, opts) {
    opts = opts || {};
    var clean = String(word || '');
    if (clean.length < 2 || !/^[가-힣]+$/.test(clean)) return null;
    var exact = opts.exact;
    if (!exact) { exact = {}; (vocab || []).forEach(function (v) { exact[v] = 1; }); }
    if (exact[clean] || STOP_WORDS[clean]) return null;
    // 🔢 한글 수사(삼천오백원 · 이만오천 · 칠천오백 등)는 오타 후보 보정 대상에서 뺀다
    if (clean.length >= 2 && /^[영공일이삼사오육칠팔구십백천만억조원]+$/.test(clean)) return null;
    var hit = matchVocab(clean, vocab, channel, opts);
    if (hit) return { from: clean, to: hit.cand, score: hit.score, margin: hit.margin };
    // 조사가 붙은 토막: '냉정고에' → '냉장고' + '에'
    var pm = PARTICLE_RE.exec(clean);
    if (pm && clean.length - pm[1].length >= 2) {
      var stem = clean.slice(0, clean.length - pm[1].length), part = pm[1];
      if (exact[stem]) return null;
      var hs = matchVocab(stem, vocab, channel, opts);
      if (hs) return { from: clean, to: hs.cand + part, score: hs.score, margin: hs.margin };
    }
    return null;
  }
  function matchVocab(target, vocab, channel, opts) {
    var tl = target.length;
    var thr = opts.threshold || CH_THRESHOLD[channel] || 0.78;
    var best = null, second = 0;
    var tCho = firstSylCho(target);
    var chJ = jamoInfo(target[0]);
    var chIdx = chJ ? chJ.cho : -1;
    for (var i = 0; i < (vocab || []).length; i++) {
      var cand = vocab[i];
      if (cand.length !== tl) continue;                 // 같은 음절 수끼리만 (한 음절 삑짐 = 다른 낱말)
      if (cand === target) continue;
      // 2음절 단어는 첫소리(초성)까지 함부로 바꾸지 않는다 (우유↔주유 방지) — 단 같은 버튼/발음 혼동 쌍은 허용
      if (tl <= 2 && firstSylCho(cand) !== tCho) {
        var cc0 = firstSylCho(cand);
        if (cc0 < 0 || chIdx < 0 || jamoCost(CHO[chIdx], CHO[cc0], channel) >= 1) continue;
      }
      var sc = similarity(target, cand, channel);
      if (!best || sc > best.score) { second = best ? best.score : 0; best = { cand: cand, score: sc }; }
      else if (sc > second) second = sc;
    }
    if (!best) return null;
    if (best.score < thr) return null;
    if (best.score - second < (opts.margin != null ? opts.margin : 0.04)) return null;
    if (tl <= 2 && best.score < 0.85) return null;
    // 2음절은 첫소리(초성)가 바뀌면 같은 버튼/발음 혼동 쌍이라도 확실할 때만 (내역→미역·갔어→샀어 같은 오교정 0)
    if (tl <= 2 && firstSylCho(best.cand) !== tCho) {
      var minCho = (channel === 'dubeolsik') ? 0.90 : 0.88;
      if (best.score < minCho) return null;
    }
    return { cand: best.cand, score: Number(best.score.toFixed(3)), margin: Number((best.score - second).toFixed(3)) };
  }

  /** STT 띄어쓰기 복원 — 뭉개진 긴 토막을 사전 낱말들로 최소 비용 분할 (2음절+ 낱말만) */
  var SHORT_WORDS = (function () { var m = {}, s = '물 차 김 밥 빵 약 술 국 떡 과 배 감 귤 파 쌀 옷 책 컵 펜 돈 집 꽃'; s.split(' ').forEach(function (w) { m[w] = 1; }); return m; })();
  function respaceSTT(token, vocab, exact) {
    var s = String(token || '');
    if (s.length < 3 || !/^[가-힣]+$/.test(s) || exact[s]) return token;
    // 동사 어미(…됐어 · …했어 · …먹었어)로 끝나는 말은 한 낱말로 본다
    if (/(?:어|아|요|다|까|지|면|고|서|며|야|네|죠|음|함)$/.test(s)) return token;
    var n = s.length;
    var dp = new Array(n + 1); dp[0] = { cost: 0, parts: [], multi: 0 };
    for (var i = 1; i <= n; i++) dp[i] = null;
    for (var i2 = 0; i2 < n; i2++) {
      if (!dp[i2]) continue;
      for (var j = i2 + 1; j <= Math.min(n, i2 + 6); j++) {
        var piece = s.slice(i2, j);
        var okPiece = (piece.length >= 2) ? !!exact[piece] : !!SHORT_WORDS[piece];
        if (!okPiece) continue;
        var nc = dp[i2].cost + 1;
        if (!dp[j] || nc < dp[j].cost) dp[j] = { cost: nc, parts: dp[i2].parts.concat([piece]), multi: dp[i2].multi + (piece.length >= 2 ? 1 : 0) };
      }
    }
    if (dp[n] && dp[n].parts.length >= 2 && dp[n].multi >= 1) return dp[n].parts.join(' ');
    return token;
  }

  /** 문장 전체 정규화 — 채널에 따라 영타변환 · 분리복원 · 사전 후보 보정 */
  function normalize(text, opts) {
    opts = opts || {};
    var channel = opts.channel || 'dubeolsik';
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    var res = { text: s, channel: channel, changed: false, steps: [], fixes: [], e2k: [] };
    if (!s) return res;
    // 1) 영타→한타 (키보드 입력 채널만 · STT는 절대 변환하지 않는다)
    if (channel !== 'stt' && opts.e2k !== false && /[A-Za-z]/.test(s)) {
      var e = e2k(s);
      if (e.count > 0) { res.e2k = e.converted; res.steps.push('e2k:' + e.count); s = e.text; res.changed = true; }
    }
    // 2) 쌍자음/겹받침 분리 복원 (쌍자음·겹받침이 있는 키보드 채널)
    if (channel !== 'stt' && /[ㄱ-ㅎ]/.test(s)) {
      var rj = rejoinSplit(s);
      if (rj.n > 0) { s = rj.text; res.steps.push('rejoin:' + rj.n); res.changed = true; }
    }
    // 3) 사전 후보 보정
    if (opts.correct !== false) {
      var vocab = opts.vocab || defaultVocab();
      var exact = opts.exact;
      if (!exact) { exact = {}; vocab.forEach(function (v) { exact[v] = 1; }); }
      var tokens = s.split(' ');
      var out = [];
      for (var i = 0; i < tokens.length; i++) {
        var tok = tokens[i];
        var mm = /^([^가-힣]*)([가-힣]+)([^가-힣]*)$/.exec(tok);
        if (!mm) { out.push(tok); continue; }
        var pre = mm[1], core = mm[2], post = mm[3];
        var sp = (channel === 'stt') ? respaceSTT(core, vocab, exact) : core;
        if (sp !== core) { out.push(pre + sp + post); res.steps.push('respace:' + core + '→' + sp); res.changed = true; continue; }
        var fx = fixWord(core, vocab, channel, { exact: exact, threshold: opts.threshold, margin: opts.margin });
        if (fx) { out.push(pre + fx.to + post); res.fixes.push(fx); res.steps.push('fix:' + fx.from + '→' + fx.to); res.changed = true; }
        else out.push(tok);
      }
      s = out.join(' ');
    }
    res.text = s.replace(/\s+/g, ' ').trim();
    return res;
  }

  /* ---------------- 채널 자동 판별 ---------------- */
  function detectChannel(text, opts) {
    opts = opts || {};
    if (opts.channel) return opts.channel;
    var s = String(text == null ? '' : text);
    if (opts.fromVoice) return 'stt';
    var lat = (s.match(/[A-Za-z]+/g) || []);
    for (var i = 0; i < lat.length; i++) if (!isLikelyEnglish(lat[i]) && composeDubeol(lat[i]).ok) return 'dubeolsik';
    // 화면 키보드 기본값은 두벌식 (천지인·나랏글은 사용자 설정 channel 옵션으로 지정)
    return 'dubeolsik';
  }

  window.WooriInputPhysics = {
    version: VERSION,
    CHANNELS: ['dubeolsik', 'cheonjiin', 'naratgul', 'stt'],
    DUBEOL_ROWS: DUBEOL_ROWS,
    CHEONJIIN_GROUPS: CHEONJIIN_GROUPS,
    E2K: E2K,
    decompose: decompose,
    composeDubeol: composeDubeol,
    e2k: e2k,
    isLikelyEnglish: isLikelyEnglish,
    rejoinSplit: rejoinSplit,
    liaison: liaison,
    hWeak: hWeak,
    jamoCost: jamoCost,
    similarity: similarity,
    spacingDiff: spacingDiff,
    fixWord: fixWord,
    respaceSTT: respaceSTT,
    normalize: normalize,
    detectChannel: detectChannel,
    defaultVocab: defaultVocab
  };
})();
