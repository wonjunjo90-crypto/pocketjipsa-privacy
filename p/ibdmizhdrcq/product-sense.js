/* ============================================================
 * 포켓집사 — 🧠 감자집사 "센스" 상품 판독 원천규칙 (product-sense.js) · v1.0.212
 * ------------------------------------------------------------
 * OCR 텍스트 블록(text + bbox{x,y,w,h} + rotation) + 화면 후보(바코드·최근 영수증·단골 사전)를
 * 함께 보고 "이 사진이 제품의 어느 면인지"와 "진짜 상품명이 무엇인지"를 0원·오프라인으로 판정한다.
 *
 * 1) 글자 높이 비율 × 상단·중앙 위치 가중치 — 작은 영양성분·주의사항 잔글씨는 자동 감점
 * 2) 면 자동 판별 — 영양정보·나트륨·원재료명·알레르기 2개↑ → 뒷면 / 날짜만 → 바닥 / 유효 바코드 → 바코드면 / 큰 글씨 밀집 → 앞면
 * 3) 제조사+명사 결합 · 미끼 단어 제거(전자레인지 4분·끓는 물·더 진해진·HACCP·원재료명·100%·신제품 …)
 *    · g/ml/kcal 동반 가산점 · 최근 7일 영수증/단골 사전 부분 일치 가산점
 * 4) 음성(뭉개진 발음) ↔ 화면 후보 자모 퍼지 매칭 (유사도 ≥ 0.72 → 화면 후보로 자동 보정 + 개인 발음 사전 학습)
 *    · 단, 수량·날짜·가격처럼 사용자가 명확히 다르게 말한 값은 무조건 음성이 최종 정답 (v1.0.212 #42468)
 * 5) 말하면서 실시간 스캔 합체 — 화면 슬롯 + 음성(제품명·수량·유통기한)을 한 카드로 병합 (음성 1순위)
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.217';
  var LS_PRON = 'pjs_pron_dict_v1';

  /* ---------------- 한글 자모 퍼지 매칭 ---------------- */
  var CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  var JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  var JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  // 모음·종성 유사도 (STT에서 자주 뭉개지는 쌍)
  var VOWEL_LIKE = { 'ㅐ': 'ㅔ', 'ㅔ': 'ㅐ', 'ㅒ': 'ㅖ', 'ㅖ': 'ㅒ', 'ㅓ': 'ㅕ', 'ㅕ': 'ㅓ', 'ㅗ': 'ㅛ', 'ㅛ': 'ㅗ', 'ㅜ': 'ㅠ', 'ㅠ': 'ㅜ', 'ㅡ': 'ㅓ', 'ㅓ': 'ㅡ', 'ㅘ': 'ㅙ', 'ㅙ': 'ㅘ', 'ㅟ': 'ㅢ', 'ㅢ': 'ㅟ' };
  var JONG_LIKE = { 'ㄱ': 'ㅋㄲ', 'ㅋ': 'ㄱ', 'ㄲ': 'ㄱ', 'ㄷ': 'ㅌㅅ', 'ㅌ': 'ㄷ', 'ㅅ': 'ㅆㄷ', 'ㅆ': 'ㅅ', 'ㅂ': 'ㅍ', 'ㅍ': 'ㅂ', 'ㅈ': 'ㅊ', 'ㅊ': 'ㅈ', 'ㄴ': 'ㄹ', 'ㄹ': 'ㄴ', 'ㅁ': 'ㅇㅂ', 'ㅇ': 'ㅁ' };

  /* ============================================================
   * v1.0.213 — 가중 자모 편집거리 2종 (하드코딩 단어 땜질 금지 · 일반 규칙)
   *  1) 두벌식 키보드 인접 가중치(0.35): 옆키 치환·분리 오타 (ㅇ↔ㄴ, ㅐ↔ㅔ, ㅏ↔ㅑ, ㅁ↔ㅅ …)
   *  2) 한국어 발음 혼동 가중치(0.35): ㅢ↔ㅡ/ㅣ, ㅐ↔ㅔ, ㅚ↔ㅙ↔ㅞ, 예사/된/거센소리, ㅎ 약화
   *  · 된소리/중복 자모 분리(ㅆ→ㅅㅅ 등)는 삽입·삭제 비용 0.3으로 낮춘다.
   * ============================================================ */
  var KEYBOARD_ADJ = {};
  (function () {
    var rows = ['ㅂㅈㄷㄱㅅ', 'ㅁㄴㅇㄹㅎ', 'ㅋㅌㅊㅍ', 'ㅛㅕㅑㅐㅔ', 'ㅗㅓㅏㅣ', 'ㅠㅜㅡ'];
    rows.forEach(function (r) {
      for (var i = 0; i < r.length; i++) {
        if (i + 1 < r.length) {
          var a = r[i], b = r[i + 1];
          KEYBOARD_ADJ[a] = (KEYBOARD_ADJ[a] || '') + b; KEYBOARD_ADJ[b] = (KEYBOARD_ADJ[b] || '') + a;
        }
      }
    });
    // 세로 인접(위·아래 줄) — 두벌식 손가락 이동이 가까운 쌍
    var vert = ['ㅂㅁ', 'ㅈㄴ', 'ㄷㅇ', 'ㄱㄹ', 'ㅅㅎ', 'ㅁㅋ', 'ㄴㅌ', 'ㅇㅊ', 'ㄹㅍ', 'ㅛㅗ', 'ㅕㅓ', 'ㅑㅏ', 'ㅐㅣ', 'ㅗㅠ', 'ㅓㅜ', 'ㅏㅡ', 'ㅅㄴ', 'ㄱㅇ'];
    vert.forEach(function (p) { var a = p[0], b = p[1]; KEYBOARD_ADJ[a] = (KEYBOARD_ADJ[a] || '') + b; KEYBOARD_ADJ[b] = (KEYBOARD_ADJ[b] || '') + a; });
  })();
  var PRON_CONFUSE = {};
  (function () {
    var groups = ['ㅐㅔ', 'ㅒㅖ', 'ㅚㅙㅞ', 'ㅢㅡㅣ', 'ㄱㄲㅋ', 'ㄷㄸㅌ', 'ㅂㅃㅍ', 'ㅅㅆ', 'ㅈㅉㅊ', 'ㅆㅉ', 'ㅎㅇ', 'ㅎㄱ', 'ㅎㄷ', 'ㅎㅂ', 'ㅎㅈ'];
    groups.forEach(function (g) {
      for (var i = 0; i < g.length; i++) for (var j = 0; j < g.length; j++) {
        if (i === j) continue;
        PRON_CONFUSE[g[i]] = PRON_CONFUSE[g[i]] || {}; PRON_CONFUSE[g[i]][g[j]] = 1;
      }
    });
  })();
  function jamoOf(ch) {
    var c = ch.charCodeAt(0) - 0xAC00;
    if (c < 0 || c > 11171) return null;
    return { cho: Math.floor(c / 588), jung: Math.floor((c % 588) / 28), jong: c % 28 };
  }
  /** 가중 자모 치환 비용: 동일 0 · 발음 혼동 0.35 · 키보드 인접 0.35 · 모음·종성 유사 0.45/0.5 · 그 외 1 */
  function jamoCost(a, b) {
    if (a === b) return 0;
    if (PRON_CONFUSE[a] && PRON_CONFUSE[a][b]) return 0.35;
    if ((KEYBOARD_ADJ[a] || '').indexOf(b) >= 0) return 0.35;
    if (VOWEL_LIKE[a] === b) return 0.45;
    if ((JONG_LIKE[a] || '').indexOf(b) >= 0) return 0.5;
    return 1;
  }
  function decompose(str) {
    var out = [];
    var s = String(str || '').replace(/\s+/g, '');
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      var j = jamoOf(ch);
      if (j) {
        out.push(CHO[j.cho], JUNG[j.jung]);
        if (j.jong) { var f = JONG[j.jong]; for (var k = 0; k < f.length; k++) out.push(f[k]); }
      } else if (/[a-z0-9]/i.test(ch)) out.push(ch.toLowerCase());
      else if (/[ㄱ-ㅣ]/.test(ch)) out.push(ch);
    }
    return out;
  }
  function jamoDistance(A, B) {
    var n = A.length, m = B.length;
    if (!n) return m; if (!m) return n;
    var prev = new Array(m + 1), cur = new Array(m + 1), j, i;
    for (j = 0; j <= m; j++) prev[j] = j;
    for (i = 1; i <= n; i++) {
      cur[0] = i;
      for (j = 1; j <= m; j++) {
        var sub = prev[j - 1] + jamoCost(A[i - 1], B[j - 1]);
        // 분리·중복 자모(ㅆ→ㅅㅅ 같은 것) 삽입·삭제는 0.3으로 낮게
        var del = prev[j] + ((j > 1 && B[j - 1] === B[j - 2]) || (i > 1 && A[i - 1] === A[i - 2]) ? 0.3 : 1);
        var ins = cur[j - 1] + ((i > 1 && A[i - 1] === A[i - 2]) || (j > 1 && B[j - 1] === B[j - 2]) ? 0.3 : 1);
        cur[j] = Math.min(sub, del, ins);
      }
      var t = prev; prev = cur; cur = t;
    }
    return prev[m];
  }
  /** 두 문자열의 자모 유사도 0~1 (1 = 완전 동일) — "불딱떡볶이" ↔ "불닭떡볶이" ≈ 0.94 */
  function jamoSim(a, b) {
    var na = String(a || '').replace(/\s+/g, '').toLowerCase();
    var nb = String(b || '').replace(/\s+/g, '').toLowerCase();
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    // 한쪽이 다른 쪽을 포함하면 부분 일치로 높게
    if (na.length >= 2 && nb.length >= 2 && (na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0)) {
      var shortL = Math.min(na.length, nb.length), longL = Math.max(na.length, nb.length);
      return Math.max(0.8, shortL / longL);
    }
    var A = decompose(na), B = decompose(nb);
    var d = jamoDistance(A, B);
    return Math.max(0, 1 - d / Math.max(A.length, B.length, 1));
  }
  /* ============================================================
   * v1.0.217 — 단위·식품군 자동 태깅 + 3중 불일치 차단 (#43833/#43870)
   *   ① 제조사 다름(농심 ↔ 오뚜기 ↔ 삼양 ↔ 장사의신 …)
   *   ② 용량 30% 이상 차이(92g ↔ 295g, 200ml ↔ 1L)
   *   ③ 식품군 다름(용기면 ↔ 봉지면 ↔ 파우치/밀키트 ↔ 과자 …)
   *   중 1개라도 걸리면 fuzzyMatch 후보 풀에서 즉시 제외한다(원천규칙 · 예시 땜질 금지).
   * ============================================================ */
  var MAKER_ALIAS = [
    ['롯데웰푸드', '롯데'], ['롯데제과', '롯데'], ['롯데칠성', '롯데'], ['롯데', '롯데'],
    ['cj제일제당', 'cj'], ['제일제당', 'cj'], ['cj', 'cj'],
    ['오뚜기라면', '오뚜기'], ['오뚜기', '오뚜기'], ['농심', '농심'], ['삼양식품', '삼양'], ['삼양', '삼양'],
    ['해태제과', '해태'], ['해태', '해태'], ['빙그레', '빙그레'], ['팔도', '팔도'], ['오리온', '오리온'], ['크라운', '크라운'],
    ['서울우유', '서울우유'], ['남양유업', '남양'], ['남양', '남양'], ['매일유업', '매일'], ['매일', '매일'],
    ['동원', '동원'], ['하림', '하림'], ['풀무원', '풀무원'], ['비비고', '비비고'], ['청정원', '청정원'], ['샘표', '샘표'],
    ['대상', '대상'], ['종가집', '종가집'], ['양반', '양반'], ['삼립', '삼립'], ['파리바게뜨', 'spc'], ['spc', 'spc'], ['동서', '동서'],
    ['장사의신', '장사의신'], ['곰곰', '곰곰'], ['피코크', '피코크'], ['노브랜드', '노브랜드'], ['코스트코', '코스트코'], ['커클랜드', '커클랜드'],
    ['페리에', '페리에'], ['코카콜라', '코카콜라'], ['펩시', '펩시'], ['동아오츠카', '동아오츠카'], ['광동', '광동'], ['웅진', '웅진'],
    ['일동후디스', '일동후디스'], ['아이배넷', '아이배넷'], ['자연드림', '자연드림'], ['이롬', '이롬'], ['덴마크', '덴마크'], ['비락', '비락'],
    ['아모레퍼시픽', '아모레'], ['아모레', '아모레'], ['lg생활건강', 'lg생활건강'], ['유한킴벌리', '유한킴벌리'], ['깨끗한나라', '깨끗한나라'],
    ['모나리자', '모나리자'], ['크리넥스', '크리넥스'], ['애경', '애경'], ['피죤', '피죤'], ['질레트', '질레트'], ['도브', '도브'], ['니베아', '니베아']
  ];
  // 식품군(먼저 맞는 것이 이김) — 용기면/봉지면을 일반 '면'보다 먼저 본다
  var GROUP_RULES = [
    ['용기면', /(큰사발|사발면|컵라면|컵면|용기면|컵밥|컵떡볶이|컵누들|컵우동|큰컵|사발|컵\s*라면|컵\s*떡볶이)/],
    ['봉지면', /(봉지면|봉지라면|봉지우동|멀티팩라면|라면\s*멀티)/],
    ['파우치', /(파우치|밀키트|레토르트|meal\s*kit|키트|포장\s*찌개)/i],
    ['반찬', /(반찬|나물|무침|조림|볶음|장아찌|깍두기)/],
    ['잼', /(잼|마멀레이드|스프레드)/],
    ['아이스크림', /(아이스크림|빙과|아이스\s*바|젤라또|빙수|아이스크림)/],
    ['과자', /(과자|스낵|칩|쿠키|초콜릿|초코|사탕|캔디|젤리|크래커|웨하스|빼빼로|파이)/],
    ['음료', /(음료|주스|콜라|사이다|탄산수|탄산음료|생수|커피|라떼|에이드|스무디|두유|우유|요구르트|드링크|이온음료|스프라이트|환타|밀키스|포카리|게토레이|비타민워터|파워에이드|암바사|웰치스|tea|티)/i],
    ['화장품', /(선크림|썬크림|선스틱|자외선|크림|로션|세럼|토너|에센스|앰플|립밤|립스틱|마스크팩|샴푸|컨디셔너|바디로션|핸드크림|쿠션|파운데이션|향수|미스트|클렌저|폼클렌징|파우더|화장품|pdrn|reedle)/i],
    ['약', /(영양제|비타민|캡슐|정제|연고|시럽|알약|의약|진통제|감기약|소화제|유산균|오메가|홍삼|[가-힣A-Za-z]{2,}정(?:\s|$)|[가-힣A-Za-z]{2,}산(?:\s|$))/],
    ['세제', /(세제|세탁|섬유유연제|표백|락스|클리너|주방세제|섬유탈취|다우니|피죤)/],
    ['밥', /(즉석밥|햇반|도시락|김밥|삼각김밥|오므라이스|볶음밥)/],
    ['면', /(라면|우동|당면|파스타|스파게티|쫄면|국수|메밀|냉면|칼국수|쌀국수)/],
    ['빵', /(빵|호떡|베이글|크루아상|도넛|케이크|와플)/],
    ['육류', /(돼지고기|소고기|닭고기|삼겹살|목살|불고기감|닭가슴살|소시지|햄|베이컨)/],
    ['수산물', /(새우|오징어|고등어|연어|참치|조개|멸치)/],
    ['채소', /(당근|양파|대파|배추|상추|오이|토마토|파프리카|브로콜리|버섯|마늘)/],
    ['과일', /(사과|포도|딸기|바나나|복숭아|수박|참외|귤|오렌지|키위|망고)/]
  ];
  // 포장 형태(단위 태그로도 쓰임)
  var CONTAINER_RULES = [
    ['캔', /(캔(?!디)|캔음료|캔커피|\bcan\b)/i],
    ['병', /(병(?!아|원)|페트병|페트|\bpet\b|유리병|보틀)/i],
    ['봉지', /(파우치|봉지|포장|밀키트|레토르트)/],
    ['팩', /(팩(?!토리)|\bpack\b)/i],
    ['박스', /(박스|상자|세트|묶음|기프트)/]
  ];
  function normCompact(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^가-힣a-z0-9]/g, ''); }
  /** 상품명 하나에서 제조사·용량·단위·식품군·포장형태·태그를 규칙으로 뽑는다 */
  function parseProductMeta(name) {
    var raw = String(name == null ? '' : name);
    var low = raw.toLowerCase();
    var comp = normCompact(raw);
    var out = { raw: raw, maker: '', vol: 0, volUnit: '', volText: '', kcal: 0, countText: '', group: '', container: '', tags: [] };
    // 제조사 — 가장 긴 별칭부터
    for (var mi = 0; mi < MAKER_ALIAS.length; mi++) {
      var key = MAKER_ALIAS[mi][0], canon = MAKER_ALIAS[mi][1];
      if (/^[a-z]+$/.test(key)) {
        var reA = new RegExp('(^|[^a-z])' + key + '([^a-z]|$)');
        if (reA.test(low)) { out.maker = canon; break; }
      } else if (comp.indexOf(key) >= 0) { out.maker = canon; break; }
    }
    // 괄호/닫는괄호 앞 브랜드 표기 (예: "농심)보글보글…" · "(주)농심 …")
    if (!out.maker) {
      var pm = /^\s*(?:\(주\)\s*)?([가-힣A-Za-z]{2,10})\s*\)/.exec(raw);
      if (pm) { var pk = normCompact(pm[1]); for (var mj = 0; mj < MAKER_ALIAS.length; mj++) { if (normCompact(MAKER_ALIAS[mj][0]) === pk) { out.maker = MAKER_ALIAS[mj][1]; break; } } }
    }
    // 용량 — g/ml/kg/L/mg(밀리그램·밀리리터 포함) — g/ml 기준으로 환산
    var vm = /(\d+(?:\.\d+)?)\s*(kg|mg|g|ml|mL|ML|L|l|밀리그램|밀리리터|그램|킬로그램|리터)(?![A-Za-z])/.exec(raw);
    if (vm) {
      var val = Number(vm[1]) || 0; var u0 = String(vm[2]); var u = u0.toLowerCase();
      if (u === 'kg' || u === '킬로그램') { out.vol = val * 1000; out.volUnit = 'g'; out.volText = val + 'kg'; }
      else if (u === 'mg' || u === '밀리그램') { out.vol = val / 1000; out.volUnit = 'g'; out.volText = val + 'mg'; }
      else if (u === 'g' || u === '그램') { out.vol = val; out.volUnit = 'g'; out.volText = val + 'g'; }
      else if (u === 'l' || u === '리터') { out.vol = val * 1000; out.volUnit = 'ml'; out.volText = val + 'L'; }
      else { out.vol = val; out.volUnit = 'ml'; out.volText = val + 'ml'; }
      out.tags.push(out.volText);
    }
    var km = /(\d{2,4})\s*(?:kcal|칼로리)/i.exec(raw);
    if (km) { out.kcal = Number(km[1]) || 0; out.tags.push(out.kcal + 'kcal'); }
    var cm = /(\d+)\s*(입|개|봉|포|팩|병|캔|박스|모|줄|통)(?![A-Za-z가-힣])/.exec(raw);
    if (cm) { out.countText = cm[1] + cm[2]; out.tags.push(out.countText); }
    // 식품군
    for (var gi = 0; gi < GROUP_RULES.length; gi++) { if (GROUP_RULES[gi][1].test(raw)) { out.group = GROUP_RULES[gi][0]; break; } }
    if (out.group) out.tags.push(out.group);
    // 형태 키워드 태그(큰사발·소컵·용기면·봉지면·파우치·밀키트 …)
    ['큰사발', '소컵', '사발면', '컵라면', '용기면', '봉지면', '파우치', '밀키트', '잼', '캔', '병', '팩', '과자', '아이스크림', '화장품', '약', '세제'].forEach(function (tg) {
      if (out.tags.indexOf(tg) >= 0) return;
      if (tg === '캔' && /캔디/.test(raw)) return;
      if (raw.indexOf(tg) >= 0) out.tags.push(tg);
    });
    // 포장 형태
    for (var ci = 0; ci < CONTAINER_RULES.length; ci++) { if (CONTAINER_RULES[ci][1].test(raw)) { out.container = CONTAINER_RULES[ci][0]; break; } }
    return out;
  }
  /** 3중 불일치 검문 — 걸리는 이유 배열을 돌려준다 (빈 배열 = 같은 제품 후보로 봐도 됨) */
  function mismatchReasons(a, b) {
    var A = parseProductMeta(a), B = parseProductMeta(b);
    var why = [];
    if (A.maker && B.maker && A.maker !== B.maker) why.push('maker:' + A.maker + '≠' + B.maker);
    if (A.vol > 0 && B.vol > 0) {
      var mx = Math.max(A.vol, B.vol), mn = Math.min(A.vol, B.vol);
      if (mx > 0 && (mx - mn) / mx >= 0.30) why.push('volume:' + A.volText + '≠' + B.volText);
    }
    if (A.group && B.group && A.group !== B.group) why.push('group:' + A.group + '≠' + B.group);
    if (A.container && B.container && A.container !== B.container) why.push('container:' + A.container + '≠' + B.container);
    return why;
  }
  function isDifferentProduct(a, b) { return mismatchReasons(a, b).length > 0; }

  /** 후보 목록에서 가장 비슷한 것 찾기 — score ≥ threshold(기본 0.72)
   *  · 후보 전체뿐 아니라 후보의 낱말 토막·같은 길이 앞부분과도 비교한다
   *    (예: "불딱떡볶이" ↔ "불닭떡볶이 오리지널" → 토막 "불닭떡볶이"와 0.9 일치)
   *  · v1.0.217 #43833 — 3중 불일치(제조사·용량 30%·식품군) 후보는 비교 전에 즉시 제외! */
  function fuzzyMatch(text, candidates, opts) {
    opts = opts || {};
    var th = Number(opts.threshold) || 0.72;
    var list = (candidates || []).map(function (c) { return String(c == null ? '' : c).trim(); }).filter(function (c) { return c.length >= 2; });
    var q = String(text || '').replace(/\s+/g, ' ').trim();
    if (!q) return null;
    var lt = q.replace(/\s+/g, '').length;
    var best = null;
    var rejected = [];
    for (var i = 0; i < list.length; i++) {
      var cand = list[i];
      if (opts.skipMismatch !== false) {
        var why = mismatchReasons(q, cand);
        if (why.length) { rejected.push({ match: cand, reasons: why, index: i }); continue; }
      }
      var variants = [cand.replace(/\s+/g, '')];
      cand.split(/\s+/).forEach(function (tk) { if (tk.length >= 2) variants.push(tk); });
      var cc = cand.replace(/\s+/g, '');
      if (cc.length > lt && lt >= 2) variants.push(cc.slice(0, lt));
      for (var v = 0; v < variants.length; v++) {
        var sc = jamoSim(q, variants[v]);
        if (!best || sc > best.score) best = { match: cand, score: sc, index: i };
      }
    }
    if (best && best.score >= th) { best.rejected = rejected; return best; }
    return null;
  }

  /* ---------------- 상품명 판독 규칙 ---------------- */
  var BAIT_TOKENS = /(전자\s*레인지|전자렌지|끓는\s*물|뜨거운\s*물|조리\s*예|조리법|조리\s*방법|표준\s*조리|기준\s*조리|뚜껑\s*(?:열고|닫고)|HACCP|해썹|원재료\s*명?|원재료명\s*및\s*함량|영양\s*정보|나트륨|탄수화물|포화지방|트랜스지방|알레르기|알레르기\s*유발물질|100\s*%|신제품|리뉴얼|업그레이드|더\s*진해진|진해진|국물\s*없음|증정|이벤트|공식\s*파트너|수상|대상|소비기한|유통기한|제조일|제조원|품목보고번호|개봉\s*후|냉장\s*보관|실온\s*보관|주의사항|섭취\s*방법|1일\s*영양성분\s*기준치|%영양|용기\s*재질|분리배출|반품\s*및\s*교환|고객\s*상담실|소비자\s*상담|조리\s*시|먹는\s*법|불리지\s*않고|물\s*붓고|시간\s*후|분\s*(?:조리|뜨거운|후|정도)|^\d{1,2}\s*분)/i;
  var BRAND_ONLY = /^(?:오뚜기|농심|삼양|삼양식품|팔도|빙그레|롯데|해태|CJ|CJ제일제당|동원|하림|풀무원|남양|매일|서울우유|오리온|크라운|해태제과|롯데제과|오뚜기라면|코카콜라|페리에|네슬레|종가집|비비고|청정원|샘표|대상|주부식|양반|삼립|파리바게뜨|SPC|동서|TEAZEN|테젠|글램디|VT|아모레|LG생활건강|유한킴벌리|깨끗한나라|모나리자|웰빙|크리넥스)$/i;
  var BRAND_TOKEN = /^(?:오뚜기|농심|삼양|삼양식품|팔도|빙그레|롯데|해태|CJ|CJ제일제당|동원|하림|풀무원|남양|매일|서울우유|오리온|크라운|코카콜라|네슬레|종가집|비비고|청정원|샘표|대상|양반|삼립|동서|글램디|VT|크리넥스|유한킴벌리|깨끗한나라|모나리자)$/i;
  var UNIT_COMPANION_RE = /(\d+(?:\.\d+)?)\s*(kg|g|ml|mL|ML|L|l|kcal|입|개|봉|봉지|포|팩|병|캔|박스|모|줄|통)(?![A-Za-z])/;
  var DATE_ONLY_RE = /(?:EXP|MFG|제조|사용\s*기한|유통\s*기한|소비\s*기한)?\s*(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/;
  var BACK_TERMS = [['영양정보', /영양\s*정보/], ['나트륨', /나트륨/], ['원재료명', /원재료\s*명?/], ['알레르기', /알레르기/], ['탄수화물', /탄수화물/], ['지방', /포화지방|트랜스지방|지방\s*\d/], ['단백질', /단백질/], ['HACCP', /HACCP|해썹/i], ['주의사항', /주의\s*사항/], ['품목보고번호', /품목보고번호/], ['제조원', /제조원|유통전문판매원|판매원/], ['전성분', /전\s*성분/], ['사용법', /사용\s*법|용법|용량/]];
  var COSMETIC_RE = /(선크림|썬크림|선스틱|자외선\s*차단|수분\s*크림|크림|로션|세럼|토너|에센스|앰플|립밤|립스틱|마스크팩|샴푸|컨디셔너|바디로션|핸드크림|쿠션|파운데이션|향수|미스트|클렌저|폼클렌징|파우더|헤어\s*세럼|PDRN|REEDLE|VT)/i;

  function compact(s) { return String(s == null ? '' : s).replace(/\s+/g, ''); }
  /** 🧹 v1.0.215 #43168 — 품목명 앞머리 고립 잡글자 제거 (일반 규칙)
   *  "O Samyang 화끈한매운맛" → "Samyang 화끈한매운맛" · "TM 제품명" → "제품명" · "•제품명" → "제품명"
   *  (로고 동그라미가 O/D/R 같은 한 글자 로마자로 읽힌 것, TM/® 같은 상표 기호, 앞머리 기호류) */
  function stripLeadJunk(s) {
    var x = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    for (var pass = 0; pass < 4; pass++) {
      var before = x;
      x = x.replace(/^(?:TM|T\.M\.|®|™|©|ⓒ|Ⓡ)\s*/i, '');
      x = x.replace(/^[^0-9A-Za-z가-힣]+/, '').trim();
      x = x.replace(/^[A-Za-z]\s+(?=[0-9A-Za-z가-힣])/, '');
      if (x === before) break;
    }
    return x.trim();
  }
  function cleanLine(s) {
    return String(s == null ? '' : s).replace(/^[^가-힣A-Za-z0-9]+/, '').replace(/[●■◆▶★☆※·\s]+$/g, '').replace(/\s+/g, ' ').trim();
  }
  function isBaitLine(line) {
    var l = cleanLine(line);
    if (!l) return true;
    var c = compact(l);
    if (BAIT_TOKENS.test(l) || BAIT_TOKENS.test(c)) return true;
    if (/^[\d\s.,:%()\-\~+*\/]+$/.test(l)) return true;                              // 숫자·기호만
    if (/^(?:EXP|MFG|LOT|제조|유통|소비|사용)\s*[:.]?\s*[A-Z0-9.\-]+$/i.test(l)) return true;
    if (UNIT_COMPANION_RE.test(l) && c.replace(UNIT_COMPANION_RE, '').length <= 1) return true;  // "92g" 단독
    if (/^\d{4}[-.\/]\d{1,2}[-.\/]\d{1,2}/.test(l)) return true;
    if (/^\d{8,14}$/.test(c)) return true;
    return false;
  }
  function hasBarcode(text) {
    var t = String(text || '');
    var m = t.match(/(?:^|\D)(\d{13}|\d{8})(?:\D|$)/g);
    if (!m) return '';
    for (var i = 0; i < m.length; i++) {
      var d = m[i].replace(/\D/g, '');
      if (d.length === 13 && /^(880|881|882|883|884|885|886|887|888|889)/.test(d)) return d;
      if (d.length === 8) return d;
    }
    return '';
  }

  /** bbox 정규화 — {x,y,w,h} 또는 [x0,y0,x1,y1] 을 0~1 비율로 */
  function normalizeBlocks(blocks) {
    var arr = Array.isArray(blocks) ? blocks : [];
    var items = [], maxX = 0, maxY = 0;
    for (var i = 0; i < arr.length; i++) {
      var b = arr[i] || {};
      var text = cleanLine(b.text != null ? b.text : (b.t != null ? b.t : ''));
      if (!text) continue;
      var bb = b.bbox || b.box || b;
      var x = 0, y = 0, w = 0, h = 0;
      if (Array.isArray(bb)) {
        var a0 = Number(bb[0]) || 0, a1 = Number(bb[1]) || 0, a2 = Number(bb[2]) || 0, a3 = Number(bb[3]) || 0;
        if (a2 > a0 && bb.length === 4 && (a2 > 1 || a3 > 1)) { x = a0; y = a1; w = a2 - a0; h = a3 - a1; }  // [x0,y0,x1,y1]
        else { x = a0; y = a1; w = a2; h = a3; }
      } else {
        x = Number(bb.x != null ? bb.x : (bb.x0 != null ? bb.x0 : 0)) || 0;
        y = Number(bb.y != null ? bb.y : (bb.y0 != null ? bb.y0 : 0)) || 0;
        w = Number(bb.w != null ? bb.w : (bb.width != null ? bb.width : ((bb.x1 != null ? bb.x1 : 0) - x))) || 0;
        h = Number(bb.h != null ? bb.h : (bb.height != null ? bb.height : ((bb.y1 != null ? bb.y1 : 0) - y))) || 0;
      }
      if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
      maxX = Math.max(maxX, x + w); maxY = Math.max(maxY, y + h);
      items.push({ text: text, x: x, y: y, w: w, h: h, rot: Number(b.rotation || b.rot || 0) || 0, raw: b });
    }
    // 픽셀 좌표면 0~1 로 환산 (한쪽이라도 1을 넘으면 픽셀로 본다)
    var scaleX = maxX > 1.05 ? maxX : 1, scaleY = maxY > 1.05 ? maxY : 1;
    if (scaleX !== 1 || scaleY !== 1) {
      items.forEach(function (it) { it.x /= scaleX; it.y /= scaleY; it.w /= scaleX; it.h /= scaleY; });
    }
    // bbox 가 없는 블록(ML Kit 텍스트만 온 경우 등)은 줄 순서대로 위→아래 균등 배치로 보정한다
    var boxed = items.filter(function (it) { return it.w > 0 && it.h > 0; }).length;
    if (boxed < items.length) {
      var n = items.length;
      items.forEach(function (it, idx) {
        if (it.w > 0 && it.h > 0) return;
        it.x = 0.1; it.w = 0.8; it.h = 0.045; it.y = (n > 1 ? idx / n : 0.3) * 0.8 + 0.05;
      });
    }
    return items;
  }

  /** 1) 글자 높이 비율 × 상단·중앙 위치 가중치 — 블록별 점수 */
  function scoreBlocks(blocks) {
    var items = normalizeBlocks(blocks);
    if (!items.length) return [];
    var hs = items.map(function (it) { return it.h; }).filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; });
    var medH = hs.length ? hs[Math.floor(hs.length / 2)] : 0.02;
    items.forEach(function (it) {
      var relH = medH > 0 ? it.h / medH : 1;
      var cx = it.x + it.w / 2, cy = it.y + it.h / 2;
      var topness = Math.max(0, 1 - cy);                     // 위쪽일수록 큼
      var centerness = Math.max(0, 1 - Math.abs(cx - 0.5) * 2);
      var sizeScore = Math.min(4.2, relH * 1.5);
      var posScore = topness * 1.3 + centerness * 0.9;
      var penalty = 0;
      if (relH < 0.55) penalty += 2.2;                        // 잔글씨(영양성분·주의사항)
      if (cy > 0.8) penalty += 1.2;                           // 맨 아래 잔글씨
      var rot = ((it.rot % 360) + 360) % 360;
      if (rot > 15 && rot < 345) penalty += (rot === 90 || rot === 270) ? 0.9 : 0.4;
      it.relH = relH; it.cx = cx; it.cy = cy; it.sizeScore = sizeScore; it.posScore = posScore;
      it.bait = isBaitLine(it.text);
      it.score = it.bait ? -9 : (sizeScore + posScore - penalty);
    });
    return items;
  }

  /** 2) 면 자동 판별 */
  function classifySide(text, blocks, opts) {
    opts = opts || {};
    var t = String(text || '') + '\n' + (Array.isArray(blocks) ? blocks.map(function (b) { return (b && (b.text || b.t)) || ''; }).join('\n') : '');
    var flat = compact(t);
    var bc = opts.barcode || hasBarcode(t);
    var backHits = 0, hitNames = [];
    BACK_TERMS.forEach(function (pair) { if (pair[1].test(t) || pair[1].test(flat)) { backHits++; hitNames.push(pair[0]); } });
    var dateHit = DATE_ONLY_RE.test(t.replace(/\s+/g, ' '));
    // 의미 있는 글자 줄 수
    var lines = String(t).split(/\n+/).map(cleanLine).filter(function (l) { return l && l.length >= 2 && !isBaitLine(l); });
    var meaningful = lines.join(' ').replace(DATE_ONLY_RE, '').replace(/[^\uAC00-\uD7A3A-Za-z]/g, '');
    if (bc && (bc.length === 13 || bc.length === 8)) return { side: 'barcode', confidence: 0.95, backHits: backHits, reason: '유효 바코드 ' + bc };
    if (backHits >= 2) return { side: 'back', confidence: Math.min(0.95, 0.6 + backHits * 0.1), backHits: backHits, hits: hitNames, reason: '뒷면 단서 ' + hitNames.join('·') };
    var scored = scoreBlocks(blocks);
    // 큰 글씨(상품명 후보)가 있는지 먼저 본다 — 날짜가 같이 읽혀도 앞면 큰 글씨가 있으면 앞면
    var big = scored.filter(function (b) { return !b.bait && b.relH >= 1.1 && /[가-힣]{2,}|[A-Za-z]{3,}/.test(b.text); });
    if (dateHit && meaningful.length <= 2 && !big.length) return { side: 'bottom', confidence: 0.9, backHits: backHits, reason: '날짜만 있는 바닥면' };
    if (dateHit && meaningful.length <= 4 && lines.length <= 2 && !big.length) return { side: 'bottom', confidence: 0.75, backHits: backHits, reason: '날짜 위주 면' };
    if (big.length) return { side: 'front', confidence: Math.min(0.9, 0.55 + big.length * 0.08), backHits: backHits, reason: '큰 글씨 ' + big.length + '개' };
    if (dateHit && meaningful.length <= 6 && lines.length <= 3) return { side: 'bottom', confidence: 0.62, backHits: backHits, reason: '날짜 위주 면' };
    if (!String(text || '').trim() && !scored.length) return { side: 'unknown', confidence: 0, backHits: backHits, reason: '글자 없음' };
    return { side: 'front', confidence: 0.4, backHits: backHits, reason: '앞면 추정' };
  }

  /* ---------------- 최근 7일 영수증 · 단골 사전 ---------------- */
  function collectRecentWords(days) {
    var out = [], seen = {};
    try {
      var LS = window.localStorage, cut = Date.now() - (Number(days) || 7) * 86400000;
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i); if (!k || k.indexOf('tx_') !== 0) continue;
        var o = null; try { o = JSON.parse(LS.getItem(k) || 'null'); } catch (e) { continue; }
        if (!o || o.deleted || !o.title) continue;
        var d = Date.parse(String(o.date || '').slice(0, 10) + 'T12:00:00+09:00');
        if (d && d < cut) continue;
        var nm = String(o.title).replace(/\s+/g, ' ').trim();
        if (nm.length < 2 || nm.length > 26 || seen[nm]) continue; seen[nm] = 1; out.push(nm);
      }
    } catch (e) {}
    return out;
  }
  function collectStapleWords() {
    var out = [], seen = {};
    function add(w) { var n = String(w || '').replace(/\s+/g, ' ').trim(); if (n.length < 2 || n.length > 26 || seen[n]) return; seen[n] = 1; out.push(n); }
    try {
      var LS = window.localStorage;
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i); if (!k) continue;
        if (k.indexOf('custom_') === 0 || k.indexOf('pantry_item_') === 0 || k.indexOf('med_item_') === 0) {
          try { var o = JSON.parse(LS.getItem(k) || 'null'); if (o && o.name && !o.deleted) add(o.name); } catch (e) {}
        }
      }
      try { var bc = JSON.parse(LS.getItem('bc_cache_v1') || '{}'); Object.keys(bc).forEach(function (c) { if (bc[c] && bc[c].name) add(bc[c].name); }); } catch (e2) {}
    } catch (e3) {}
    return out;
  }
  function collectPronDict() {
    try { var d = JSON.parse((window.localStorage.getItem(LS_PRON) || '{}')); return (d && typeof d === 'object') ? d : {}; } catch (e) { return {}; }
  }
  /** 개인 발음 사전에 (들린 말 → 고친 말) 저장 + 학습 규칙(voice_replace)에도 남긴다 */
  function learnPronunciation(heard, fixed, opts) {
    opts = opts || {};
    var from = String(heard || '').replace(/\s+/g, ' ').trim(), to = String(fixed || '').replace(/\s+/g, ' ').trim();
    if (!from || !to || from === to || from.length < 2 || to.length < 2) return null;
    try {
      var d = collectPronDict(); d[from] = { to: to, at: Date.now(), count: ((d[from] && d[from].count) || 0) + 1, src: opts.src || 'screen-candidate' };
      window.localStorage.setItem(LS_PRON, JSON.stringify(d));
    } catch (e) {}
    try {
      var R = window.WooriAILearningRules;
      if (R && typeof R.saveVoiceReplaceRule === 'function') R.saveVoiceReplaceRule(from, to, { source: opts.src || 'screen-candidate' });
    } catch (e2) {}
    return { from: from, to: to };
  }
  function applyPronDict(text) {
    var t = String(text || '');
    var d = collectPronDict();
    Object.keys(d).forEach(function (from) {
      var to = d[from] && d[from].to; if (!to || from.length < 2 || t.indexOf(from) < 0) return;
      // 낱말 통째로 있을 때만 바꾼다 ("우유" 학습이 "서울우유" 안을 망가뜨리지 않도록)
      var esc = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      try { t = t.replace(new RegExp('(^|[\\s,])' + esc + '(?=$|[\\s,.!?])', 'g'), '$1' + to); } catch (e) { t = t.split(from).join(to); }
    });
    return t;
  }

  /** 3) 제품명 고르기 — blocks(또는 text) + opts{ recent, staples, barcodeItem, dict } */
  function pickName(blocksOrText, opts) {
    opts = opts || {};
    var blocks = Array.isArray(blocksOrText) ? blocksOrText : [];
    var text = typeof blocksOrText === 'string' ? blocksOrText : blocks.map(function (b) { return (b && (b.text || b.t)) || ''; }).join('\n');
    var sideInfo = classifySide(text, blocks, opts);
    var out = { name: '', brand: '', side: sideInfo.side, sideConfidence: sideInfo.confidence, confidence: 0, candidates: [], from: 'none', reason: sideInfo.reason };
    // 바닥(날짜만)·뒷면(영양정보)에서는 가짜 상품명을 만들지 않는다
    if (sideInfo.side === 'bottom' || sideInfo.side === 'back') { out.reason = sideInfo.reason + ' — 상품명 생성 안 함'; return out; }
    if (sideInfo.side === 'barcode') {
      var bi = opts.barcodeItem;
      if (bi && bi.name) { out.name = stripLeadJunk(String(bi.name).trim()); out.brand = String(bi.brand || '').trim(); out.confidence = 0.95; out.from = 'barcode'; out.candidates.push({ name: out.name, score: 9 }); }
      else if (bi && bi.item && bi.item.name) { out.name = stripLeadJunk(String(bi.item.name).trim()); out.brand = String(bi.item.brand || '').trim(); out.confidence = 0.95; out.from = 'barcode'; out.candidates.push({ name: out.name, score: 9 }); }
      out.reason = sideInfo.reason + (out.name ? ' → 바코드 상품명' : ' — 바코드면은 글자로 이름을 만들지 않음');
      return out;
    }
    // 앞면 — 블록 점수 + 결합 후보 + 사전 가산점
    var scored = scoreBlocks(blocks.length ? blocks : [{ text: text, bbox: { x: 0.1, y: 0.2, w: 0.8, h: 0.1 } }]);
    if (!scored.length) return out;
    var recent = opts.recent || (opts.collectRecent === false ? [] : collectRecentWords(7));
    var staples = opts.staples || (opts.collectRecent === false ? [] : collectStapleWords());
    var refs = recent.concat(staples);
    var bname = (opts.barcodeItem && ((opts.barcodeItem.item && opts.barcodeItem.item.name) || opts.barcodeItem.name)) || '';
    if (bname) refs = [bname].concat(refs);
    var unitPresent = UNIT_COMPANION_RE.test(text) || scored.some(function (b) { return UNIT_COMPANION_RE.test(b.text); });
    var cands = [];
    function addCand(name, score, from) {
      var n = stripLeadJunk(cleanLine(name)).replace(/\s{2,}/g, ' ');
      if (n.length < 2 || n.length > 30 || isBaitLine(n)) return;
      if (!/[가-힣A-Za-z]/.test(n)) return;
      for (var i = 0; i < cands.length; i++) { if (compact(cands[i].name) === compact(n)) { cands[i].score = Math.max(cands[i].score, score); return; } }
      cands.push({ name: n, score: score, from: from || 'single' });
    }
    scored.forEach(function (b) {
      if (b.bait) return;
      // 한 줄 후보 (미끼 단어 토막이 섞이면 제거) — 제조사 이름만 있는 줄은 단독 후보로 쓰지 않는다(결합에서만)
      if (BRAND_ONLY.test(compact(b.text))) return;
      var cleaned = b.text.replace(BAIT_TOKENS, ' ').replace(/\s+/g, ' ').trim();
      if (cleaned.length >= 2 && !isBaitLine(cleaned)) addCand(cleaned, b.score, 'single');
    });
    // 제조사 + 명사 결합 — 바로 아래/오른쪽으로 가까운 큰 글씨 블록과 묶는다
    var usable = scored.filter(function (b) { return !b.bait && b.relH >= 0.8; });
    for (var i = 0; i < usable.length; i++) {
      var a = usable[i];
      var aBrand = BRAND_TOKEN.test(compact(a.text)) || BRAND_ONLY.test(compact(a.text));
      for (var j = 0; j < usable.length; j++) {
        if (i === j) continue;
        var c = usable[j];
        var dy = c.cy - a.cy, dx = Math.abs(c.cx - a.cx);
        if (dy <= 0 || dy > 0.20 || dx > 0.45) continue;        // 바로 아래 줄 (줄 간격이 조금 넓어도 1줄로 본다)
        if (isBaitLine(c.text)) continue;
        if (aBrand || c.relH >= 0.9) {
          var comb = (a.text + ' ' + c.text).replace(BAIT_TOKENS, ' ').replace(/\s+/g, ' ').trim();
          addCand(comb, Math.max(a.score, c.score) + (aBrand ? 0.7 : 0.4), aBrand ? 'brand+noun' : 'two-line');
        }
        // 3줄 결합 (브랜드 + 제품명 + 큰사발면 등) — 여러 줄을 합친 이름일수록 더 구체적이라 가산
        for (var k = 0; k < usable.length && aBrand; k++) {
          if (k === i || k === j) continue;
          var d = usable[k];
          var dy2 = d.cy - c.cy, dx2 = Math.abs(d.cx - c.cx);
          if (dy2 <= 0 || dy2 > 0.18 || dx2 > 0.42) continue;
          if (isBaitLine(d.text)) continue;
          addCand((a.text + ' ' + c.text + ' ' + d.text).replace(BAIT_TOKENS, ' ').replace(/\s+/g, ' ').trim(), Math.max(a.score, c.score, d.score) + 1.1, 'brand+noun+noun');
        }
      }
    }
    // 가산점: g/ml/kcal 짝꿍 · 최근 7일 영수증/단골 사전/바코드 부분 일치 · 자모 퍼지 ≥ 0.72
    cands.forEach(function (cd) {
      var cn = compact(cd.name);
      if (unitPresent) cd.score += (cd.from === 'single' ? 0.25 : 0.7);
      var bestRef = 0, bestRefWord = '';
      for (var r = 0; r < refs.length; r++) {
        var rw = compact(refs[r]); if (rw.length < 2) continue;
        // v1.0.217 — 제조사·용량(≥30%)·식품군이 다른 사전 후보는 참고하지도 않는다(오매칭 원천 차단)
        if (isDifferentProduct(cd.name, refs[r])) continue;
        if (rw === cn) { bestRef = Math.max(bestRef, 3.0); bestRefWord = refs[r]; continue; }
        if (rw.indexOf(cn) >= 0 || cn.indexOf(rw) >= 0) { bestRef = Math.max(bestRef, 2.2); bestRefWord = refs[r]; continue; }
        var sim = jamoSim(cn, rw);
        if (sim >= 0.72) {
          bestRef = Math.max(bestRef, 1.0 + sim); bestRefWord = refs[r];
          // OCR 오타 수준(같은 길이·거의 같은 소리)이면 사전의 정식 표기로 바로잡는다
          var rwc = compact(refs[r]);
          if (isDifferentProduct(cd.name, refs[r])) continue;
          if (cd.from === 'single' && sim >= 0.8 && rwc.length >= cn.length - 1 && rwc.indexOf(cn) < 0 && cn.indexOf(rwc) < 0) { cd.name = refs[r]; cd.corrected = true; }
        }
      }
      if (bestRef > 0) { cd.score += bestRef; cd.ref = bestRefWord; }
      if (cd.name.length > 16) cd.score -= 0.35;
      // 감탄부호·장식 기호가 많은 이름(예: "콕!콕!콕! …")은 상품명 후보로 약하게 감점
      if (/[!~★☆♥♡]/.test(cd.name)) cd.score -= 0.45;
    });
    // 최종 표기 다듬기 — 후보 이름의 낱말이 최근 영수증/단골 사전/바코드 이름의 낱말과 소리만 거의 같으면(OCR 오타) 사전 표기로 고친다
    var refTokens = [];
    refs.forEach(function (rw) { String(rw).split(/\s+/).forEach(function (tk) { var c2 = compact(tk); if (c2.length >= 2) refTokens.push({ raw: tk, c: c2 }); }); });
    if (refTokens.length) {
      cands.forEach(function (cd) {
        var parts = cd.name.split(/\s+/);
        var changed = false;
        for (var pi = 0; pi < parts.length; pi++) {
          var pcc = compact(parts[pi]); if (pcc.length < 3) continue;
          for (var ri = 0; ri < refTokens.length; ri++) {
            var rt = refTokens[ri];
            if (rt.c === pcc || Math.abs(rt.c.length - pcc.length) > 1) continue;
            if (rt.c.indexOf(pcc) >= 0 || pcc.indexOf(rt.c) >= 0) continue;
            if (jamoSim(pcc, rt.c) >= 0.84) { parts[pi] = rt.raw; changed = true; break; }
          }
        }
        if (changed) cd.name = parts.join(' ');
      });
    }
    cands.sort(function (x, y) { return y.score - x.score; });
    out.candidates = cands.slice(0, 6).map(function (c) { return { name: c.name, score: Math.round(c.score * 100) / 100, from: c.from, ref: c.ref || '' }; });
    if (!cands.length) { out.reason = '상품명 후보 없음'; return out; }
    var top = cands[0];
    out.name = top.name; out.from = top.from;
    var bm = /^(?:[가-힣A-Za-z]{2,12})\s+/.exec(top.name + ' ');
    if (bm && BRAND_TOKEN.test(compact(bm[0]))) out.brand = bm[0].trim();
    out.confidence = Math.max(0.2, Math.min(0.97, 0.4 + top.score * 0.08 + (top.from === 'brand+noun' ? 0.12 : 0) + (top.ref ? 0.08 : 0)));
    out.reason = sideInfo.reason + ' · 점수 ' + (Math.round(top.score * 100) / 100) + ' (' + top.from + (top.ref ? ', 사전 일치 ' + top.ref : '') + ')';
    return out;
  }

  /** analyze — 텍스트 + 블록 한 번에 */
  function analyze(blocks, text, opts) {
    opts = opts || {};
    var t = text != null ? text : (Array.isArray(blocks) ? blocks.map(function (b) { return b.text || ''; }).join('\n') : String(blocks || ''));
    var side = classifySide(t, blocks, opts);
    var pick = pickName(blocks && blocks.length ? blocks : t, Object.assign({}, opts, { _side: side.side }));
    if (side.side === 'back' || side.side === 'bottom' || side.side === 'barcode') {
      pick.side = side.side; pick.sideConfidence = side.confidence;
      if (side.side !== 'barcode' || !pick.name) { pick.name = side.side === 'barcode' && pick.name ? pick.name : ''; }
    }
    return { side: side.side, sideConfidence: side.confidence, sideReason: side.reason, name: pick.name, brand: pick.brand, confidence: pick.confidence, from: pick.from, reason: pick.reason, candidates: pick.candidates };
  }

  /* ============================================================
   * 4) 음성 상품 문장 파서 — "이거 불닭떡볶이 오리지널이야, 2개, 내년 1월 28일까지"
   * ============================================================ */
  var KO_QTY = { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4, '넷': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
  function p2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function isoOf(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function inferYear(month, day, hintYear, now) {
    now = now || new Date();
    if (hintYear) return hintYear;
    var y = now.getFullYear();
    var cand = new Date(y, month - 1, day, 12);
    var diff = (cand - now) / 86400000;
    if (diff < -60) y += 1;               // 이미 2달 넘게 지난 월/일이면 내년으로
    return y;
  }
  function parseVoiceDate(text, now) {
    now = now || new Date();
    var t = String(text || '');
    var m;
    // 내년/올해/년도 명시 + 월/일
    if ((m = /(내년|올해|금년|명년)?\s*(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*(?:일|까지|일까지|날)?/.exec(t))) {
      var hy = m[2] ? Number(m[2]) : (m[1] === '내년' || m[1] === '명년' ? now.getFullYear() + 1 : (m[1] === '올해' || m[1] === '금년' ? now.getFullYear() : 0));
      var mo = Number(m[3]), da = Number(m[4]);
      if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
        var yy = inferYear(mo, da, hy, now);
        return { iso: yy + '-' + p2(mo) + '-' + p2(da), raw: m[0].trim(), hasYear: !!hy };
      }
    }
    if ((m = /(20\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/.exec(t))) return { iso: m[1] + '-' + p2(m[2]) + '-' + p2(m[3]), raw: m[0], hasYear: true };
    if ((m = /(20\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(t))) return { iso: m[1] + '-' + p2(m[2]) + '-' + p2(m[3]), raw: m[0], hasYear: true };
    if ((m = /(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일\s*(?:까지|까지야)/.exec(t)) && /까지/.test(t)) {
      var mm = m[1] ? Number(m[1]) : now.getMonth() + 1, dd = Number(m[2]);
      if (dd >= 1 && dd <= 31) {
        var y2 = inferYear(mm, dd, 0, now);
        // 월 없이 '며칠까지'만 말했는데 그 날짜가 이미 15일 넘게 지났으면 다음 달로 (12/31에 "9일까지" → 1/9)
        if (!m[1]) {
          var candD = new Date(y2, mm - 1, dd, 12);
          if ((now - candD) / 86400000 > 15) { mm += 1; if (mm > 12) { mm = 1; y2 += 1; } }
          else if ((candD - now) / 86400000 < -60) y2 += 1;
        }
        return { iso: y2 + '-' + p2(mm) + '-' + p2(dd), raw: m[0], hasYear: false };
      }
    }
    if ((m = /(\d{1,2})\s*[\/.]\s*(\d{1,2})\s*(?:까지|까지야)?/.exec(t)) && /까지/.test(t)) {
      var mo2 = Number(m[1]), da2 = Number(m[2]);
      if (mo2 >= 1 && mo2 <= 12 && da2 >= 1 && da2 <= 31) { var y3 = inferYear(mo2, da2, 0, now); return { iso: y3 + '-' + p2(mo2) + '-' + p2(da2), raw: m[0], hasYear: false }; }
    }
    if (/모레\s*까지/.test(t)) { var d1 = new Date(now); d1.setDate(d1.getDate() + 2); return { iso: isoOf(d1), raw: '모레', hasYear: false }; }
    if (/내일\s*까지/.test(t)) { var d2 = new Date(now); d2.setDate(d2.getDate() + 1); return { iso: isoOf(d2), raw: '내일', hasYear: false }; }
    if (/오늘\s*까지/.test(t)) return { iso: isoOf(now), raw: '오늘', hasYear: false };
    return null;
  }
  function parseVoiceQty(text) {
    var t = String(text || '');
    var m = /(\d+)\s*(개|팩|봉지|봉|병|캔|입|박스|모|포|줄|통|개입)\s*(?:이야|야|이요|요|정도|만)?/.exec(t);
    if (m) { var n = Number(m[1]); if (n >= 1 && n <= 999) return { qty: n, unit: m[2] }; }
    m = /(한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)\s*(개|팩|봉지|봉|병|캔|입|박스|모|포|줄|통)/.exec(t);
    if (m) return { qty: KO_QTY[m[1]] || 1, unit: m[2] };
    return null;
  }
  /** 음성 문장 → { name, qty, unit, expiry, pao, cleaned } — 화면 없이도 동작 */
  function parseVoiceItem(raw, opts) {
    opts = opts || {};
    var text = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!text) return { name: '', qty: 0, expiry: '', raw: '' };
    try { if (window.WooriVoiceInput && typeof WooriVoiceInput.postProcessSpeech === 'function') text = WooriVoiceInput.postProcessSpeech(text) || text; } catch (e) {}
    try { text = applyPronDict(text); } catch (e2) {}
    // 정정 신호(아니/말고/대신) — 뒤쪽 내용이 최종값
    var segs = text.split(/(?:^|[\s,])(?:아니(?:야|라|고|면)?|말고|대신에?|고쳐|바꿀게|뭐지\s*아니)\s*/g);
    if (segs.length > 1) text = segs[segs.length - 1].trim() || text;
    text = text.replace(/[?.,!~]+$/g, '').trim();
    var dateInfo = parseVoiceDate(text, opts.now);
    var qtyInfo = parseVoiceQty(text);
    var name = text;
    // 날짜·수량·지시어·서술어 제거
    if (dateInfo) name = name.replace(dateInfo.raw, ' ');
    name = name.replace(/(?:유통\s*기한|소비\s*기한|유통기한|소비기한|기한|까지|까지야)\s*[:]?/g, ' ');
    name = name.replace(/(?:이거|그거|저거|요거|이건|그건|저건|여기\s*이거)\s*/g, ' ');
    if (qtyInfo) name = name.replace(/\d+\s*(?:개|팩|봉지|봉|병|캔|입|박스|모|포|줄|통|개입)\s*(?:이야|야|이요|요)?/g, ' ').replace(/(?:한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)\s*(?:개|팩|봉지|봉|병|캔|입|박스|모|포|줄|통)/g, ' ');
    name = name.replace(/(?:이야|이에요|예요|이요|야|입니다|입\s*니다|이\s*거야|거야|라고|이라고)\s*$/g, ' ');
    name = name.replace(/\b(?:내년|올해|금년|명년)\b/g, ' ');
    name = name.replace(/(?:^|\s)(?:아니|말고|그리고|그럼|일단|그냥|하나만|하나\s*더)(?=\s|$)/g, ' ');
    // 남은 날짜 토막 제거 ("1월 28일", "2027년")
    name = name.replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, ' ').replace(/\d{4}\s*년/g, ' ');
    name = name.replace(/[,\u00B7]/g, ' ').replace(/\s+/g, ' ').replace(/^[-:·\s]+|[-:·\s]+$/g, '').trim();
    // 쉼표·토막 제거 뒤 끝에 남은 서술어(이야·예요·야 …) 한 번 더 정리
    name = name.replace(/(?:이야|이에요|예요|이요|입니다|이라고|라고|이거야|거야|야)\s*$/g, '').trim();
    // 이름 안에 조사 붙음 정리
    name = name.replace(/\s+(?:사줘|샀어|있어|이야|에\s*있어)$/g, '').trim();
    return {
      name: name, qty: qtyInfo ? qtyInfo.qty : 0, unit: qtyInfo ? qtyInfo.unit : '',
      expiry: dateInfo ? dateInfo.iso : '', expiryRaw: dateInfo ? dateInfo.raw : '',
      pao: (/(\d{1,2})\s*M\b|개봉\s*후\s*(\d{1,2})\s*개월/.exec(text) || [])[0] || '',
      cleaned: text, raw: String(raw || '')
    };
  }

  /** 날짜 두 개의 일수 차이 (YYYY-MM-DD) */
  function isoDayDiff(a, b) {
    var da = new Date(String(a) + 'T12:00:00'), db = new Date(String(b) + 'T12:00:00');
    if (isNaN(da.getTime()) || isNaN(db.getTime())) return 0;
    return Math.round((db.getTime() - da.getTime()) / 86400000);
  }

  /* ============================================================
   * v1.0.215 — 말 vs 화면 "크게 충돌" 감지 → [🎙️ 말대로] / [🖥️ 화면대로] 1탭 선택
   *   · 유통기한 차이 ≥ 14일
   *   · 수량 차이 ≥ 3개
   *   · 바코드 확정 상품명과 음성 상품명의 자모 유사도 < 0.55 (완전히 다른 물건)
   *   평소에는 기존대로 음성 1순위. 크게 다를 때만 자동 덮어쓰기 대신 사람이 1탭으로 고른다.
   * ============================================================ */
  function detectMajorConflict(scan, voice, out, barcodeName) {
    var fields = [];
    var vName = String(voice.name || '').trim();
    var bName = String(barcodeName || '').trim();
    var vExp = String(voice.expiry || '').trim(), cExp = String(scan.expiry || '').trim();
    var vQty = Number(voice.qty) || 0, cQty = Number(scan.qty) || 0;
    if (vName && bName && compact(vName) !== compact(bName) && jamoSim(vName, bName) < 0.55) {
      fields.push({ field: 'name', label: '상품명', voice: vName, camera: bName, why: '바코드 확정 상품명과 말이 완전히 다른 물건' });
    }
    if (vExp && cExp && vExp !== cExp) {
      var dd = Math.abs(isoDayDiff(vExp, cExp));
      if (dd >= 14) fields.push({ field: 'expiry', label: '소비기한', voice: vExp, camera: cExp, diffDays: dd, why: '유통기한 차이 ' + dd + '일' });
    }
    if (vQty > 0 && cQty > 0 && Math.abs(vQty - cQty) >= 3) {
      fields.push({ field: 'qty', label: '수량', voice: vQty, camera: cQty, diff: Math.abs(vQty - cQty), why: '수량 차이 ' + Math.abs(vQty - cQty) + '개' });
    }
    if (!fields.length) return null;
    return {
      fields: fields,
      choice: '',                 // '' = 아직 안 고름(기본은 음성 1순위 유지) | 'voice' | 'camera'
      voice: { name: vName || out.name, qty: vQty || out.qty, expiry: vExp || out.expiry },
      camera: { name: bName || out.name, qty: cQty || out.qty, expiry: cExp || out.expiry }
    };
  }
  /** 1탭 선택 적용 — '[🎙️ 말대로]' 는 음성 값, '[🖥️ 화면대로]' 는 화면 값을 충돌 필드에 반영 */
  function applyConflictChoice(card, choice) {
    if (!card || !card.majorConflict) return null;
    var mc = card.majorConflict;
    choice = (choice === 'camera') ? 'camera' : 'voice';
    mc.choice = choice; card.conflictChoice = choice;
    var src = mc[choice];
    mc.fields.forEach(function (f) {
      if (f.field === 'name') { card.name = src.name; card.source.name = (choice === 'voice') ? 'voice' : 'camera'; }
      else if (f.field === 'qty') { card.qty = Number(src.qty) || 1; card.source.qty = (choice === 'voice') ? 'voice' : 'camera'; }
      else if (f.field === 'expiry') { card.expiry = src.expiry; card.source.expiry = (choice === 'voice') ? 'voice' : 'camera'; }
    });
    card.conflicts.push({ field: 'major', choice: choice, decided: src, why: choice === 'voice' ? '🎙️ 말대로 1탭 선택' : '🖥️ 화면대로 1탭 선택' });
    card.allDone = !!(card.name && card.expiry);
    card.voiceUsed = choice === 'voice' || !!(card.voiceUsed && choice !== 'voice');
    return { choice: choice, name: card.name, qty: card.qty, expiry: card.expiry, source: card.source };
  }

  /* ============================================================
   * 5) 화면(실시간 스캔) + 음성 합체 — 음성 1순위 절대 규칙 (#42468)
   *    · 이름: 음성이 뭉개졌으면 화면/바코드/사전 후보와 자모 퍼지(≥0.72)로 보정
   *    · 수량·날짜·가격: 사용자가 말한 값이 있으면 무조건 음성 값
   *    · 화면은 음성이 비운 빈칸만 채운다
   * ============================================================ */
  function mergeVoiceAndScan(scan, voice, opts) {
    opts = opts || {};
    scan = scan || {}; voice = voice || {};
    var conflicts = [];
    var out = { name: '', qty: 0, expiry: '', pao: 0, barcode: scan.barcode || '', source: {}, conflicts: conflicts, learned: null, allDone: false };

    // --- 이름 (음성 1순위, 뭉개짐만 화면 후보로 보정) ---
    var vName = String(voice.name || '').trim();
    var barcodeName = String((scan.barcodeItem && scan.barcodeItem.ok && scan.barcodeItem.item && scan.barcodeItem.item.name) || '').trim();
    var camName = String((scan.barcodeItem && ((scan.barcodeItem.item && scan.barcodeItem.item.name) || scan.barcodeItem.name)) || scan.name || '').trim();
    var extra = (opts.candidates || []).concat(collectRecentWords(7)).concat(collectStapleWords());
    var pool = [camName].concat(extra).filter(function (x) { return x && String(x).trim().length >= 2; });
    if (vName) {
      out.name = vName; out.source.name = 'voice';
      var vc = compact(vName);
      var fm = fuzzyMatch(vName, pool, { threshold: 0.72 });
      var fcmp = fm ? compact(fm.match) : '';
      if (fm && fcmp !== vc) {
        if (fcmp.indexOf(vc) >= 0) {
          // 🎙️ 음성이 더 짧은 토막("불딱떡볶이")인데 화면 후보가 그 말을 포함("불닭떡볶이 오리지널") → 화면 후보가 실제 이름
          out.voiceHeardName = vName;
          out.name = fm.match; out.source.name = 'voice+fuzzy-screen'; out.nameFuzzy = fm;
          out.learned = learnPronunciation(vName, fm.match, { src: 'fuzzy-screen' });
          if (camName && compact(camName) !== fcmp) conflicts.push({ field: 'name', voice: vName, camera: camName, decided: fm.match, why: '발음 뭉개짐 → 화면 후보 보정' });
        } else if (vc.indexOf(fcmp) >= 0) {
          // 음성이 화면 후보보다 더 자세해요("불닭떡볶이 오리지널" ⊃ "불닭떡볶이") → 음성 이름 그대로 (음성 1순위)
          if (camName && compact(camName) !== vc) conflicts.push({ field: 'name', voice: vName, camera: camName, decided: vName, why: '음성 1순위(더 자세함)' });
        } else if (fm.score >= 0.8) {
          // 자모가 거의 같은데 표기만 뭉개짐 → 화면의 정식 표기 채택 + 개인 발음 사전 학습
          out.voiceHeardName = vName;
          out.name = fm.match; out.source.name = 'voice+fuzzy-screen'; out.nameFuzzy = fm;
          out.learned = learnPronunciation(vName, fm.match, { src: 'fuzzy-screen' });
          if (camName && compact(camName) !== fcmp) conflicts.push({ field: 'name', voice: vName, camera: camName, decided: fm.match, why: '발음 뭉개짐 → 화면 후보 보정' });
        } else if (camName && compact(camName) !== vc) {
          conflicts.push({ field: 'name', voice: vName, camera: camName, decided: vName, why: '음성 1순위(정정)' });
        }
      } else if (camName && compact(camName) !== vc) {
        // 명확히 다른 이름을 말함 → 음성이 정정한 것 (음성 우선)
        conflicts.push({ field: 'name', voice: vName, camera: camName, decided: vName, why: '음성 1순위(정정)' });
      }
    } else if (camName) {
      out.name = camName; out.source.name = camName === String((scan.barcodeItem && scan.barcodeItem.item && scan.barcodeItem.item.name) || scan.barcodeItem && scan.barcodeItem.name) ? 'barcode' : 'camera';
    }

    // --- 수량 (음성 값 절대 우선) ---
    var vQty = Number(voice.qty) || 0;
    if (vQty > 0) {
      out.qty = vQty; out.source.qty = 'voice';
      if (Number(scan.qty) > 0 && Number(scan.qty) !== vQty) conflicts.push({ field: 'qty', voice: vQty, camera: scan.qty, decided: vQty, why: '음성 1순위' });
    } else if (Number(scan.qty) > 0) { out.qty = Number(scan.qty); out.source.qty = 'camera'; }
    else out.qty = 1;

    // --- 유통기한/소비기한 (음성 날짜 절대 우선) ---
    if (voice.expiry) {
      out.expiry = voice.expiry; out.source.expiry = 'voice';
      if (scan.expiry && scan.expiry !== voice.expiry) conflicts.push({ field: 'expiry', voice: voice.expiry, camera: scan.expiry, decided: voice.expiry, why: '음성 1순위' });
    } else if (scan.expiry) { out.expiry = scan.expiry; out.source.expiry = 'camera'; }
    out.pao = Number(voice.pao) || Number(scan.pao) || 0;

    out.allDone = !!(out.name && out.expiry);
    out.voiceUsed = !!(vName || vQty || voice.expiry);
    out.cameraUsed = !!(camName || scan.expiry || scan.barcode || scan.qty);
    // 🚨 v1.0.215 — 말 vs 화면 크게 충돌 시 1탭 선택 정보
    out.majorConflict = detectMajorConflict(scan, voice, out, barcodeName);
    out.conflictChoice = '';
    return out;
  }

  /** 8) 1줄 상황별 촬영 가이드 — 초간단 쉬운 한국어, 화면 안 가리게 */
  var GUIDES = {
    start: '① 바코드 → ② 앞면 → ③ 소비기한 순서로 천천히 비춰 주세요',
    slow: '빛이 반사되면 살짝 비스듬히 · 영수증은 반듯하게 펴 주세요',
    dateOnly: '날짜 확인! 이제 앞면이나 바코드만 비춰 주세요',
    blurry: '글자가 흐리면 [지금 프레임으로 분석]을 한 번 눌러 주세요',
    nameOnly: '이름 확인! 이제 소비기한이나 바코드를 비춰 주세요',
    barcodeOnly: '바코드 확인! 앞면이나 소비기한을 비춰 주세요',
    allDone: '✅ 다 잡혔어요! 확인하고 저장할까요?',
    voiceTip: '말해도 돼요 — “이거 불닭떡볶이 2개, 1월 28일까지”',
    backSide: '뒷면이에요 — 앞면(큰 글씨)을 비춰 주세요'
  };
  function guideLine(state) {
    state = state || {};
    if (state.allDone) return GUIDES.allDone;
    if (state.topLabel) return state.topLabel;
    if (state.side === 'back') return GUIDES.backSide;
    if (state.side === 'bottom' || (state.hasExp && !state.hasName && !state.hasBc)) return GUIDES.dateOnly;
    if (state.blurry) return GUIDES.blurry;
    if (state.slow) return GUIDES.slow;
    if (state.hasName && !state.hasExp) return GUIDES.nameOnly;
    if (state.hasBc && !state.hasName) return GUIDES.barcodeOnly;
    if (state.start) return GUIDES.start;
    return GUIDES.voiceTip;
  }

  window.WooriProductSense = {
    version: VERSION,
    GUIDES: GUIDES,
    jamoSim: jamoSim,
    jamoCost: jamoCost,
    KEYBOARD_ADJ: KEYBOARD_ADJ,
    PRON_CONFUSE: PRON_CONFUSE,
    fuzzyMatch: fuzzyMatch,
    parseProductMeta: parseProductMeta,
    mismatchReasons: mismatchReasons,
    isDifferentProduct: isDifferentProduct,
    decompose: decompose,
    normalizeBlocks: normalizeBlocks,
    scoreBlocks: scoreBlocks,
    classifySide: classifySide,
    isBaitLine: isBaitLine,
    pickName: pickName,
    analyze: analyze,
    parseVoiceDate: parseVoiceDate,
    parseVoiceQty: parseVoiceQty,
    parseVoiceItem: parseVoiceItem,
    mergeVoiceAndScan: mergeVoiceAndScan,
    applyConflictChoice: applyConflictChoice,
    detectMajorConflict: detectMajorConflict,
    stripLeadJunk: stripLeadJunk,
    guideLine: guideLine,
    collectRecentWords: collectRecentWords,
    collectStapleWords: collectStapleWords,
    collectPronDict: collectPronDict,
    applyPronDict: applyPronDict,
    learnPronunciation: learnPronunciation
  };
})();
