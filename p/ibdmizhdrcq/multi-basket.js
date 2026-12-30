/* ============================================================
 * 포켓집사 — 🧺 다중 장바구니 세션 (Multi-Item Session) · v1.0.213
 * ------------------------------------------------------------
 * · 실시간 스캔·사진·바코드·말이 뒤섞여 들어와도 `receipt` 슬롯 1개 + `items[]` 바구니 1개에
 *   순서와 무관하게 중복 없이 누적한다. (영수증+실물 묶음 합치기 → 이중 기록 0)
 * · 긴 연속 발화("불닭 2개랑 콜라 1개 냉장고에 넣고 불닭은 내일까지야")를 접속사·조사 단위로
 *   자동 분할하고, 자모 퍼지 매칭(product-sense.js 가중 자모 편집거리)으로 각 품목에 배정한다.
 * · 보관 위치 자동 추론: 만두→냉동, 우유→냉장, 컵라면→팬트리(실온), 샴푸·치약→욕실(생활)
 *   — 하드코딩 단어 땜질이 아니라 일반 규칙(음운/키워드/사전/명시 위치 우선)으로 판단.
 * · 저장 전 1장 통합 확인표(actions) → [✅ 싹 다 저장]. 못 매칭된 건 `_needCheck`(빨간 점).
 * · 소비기한 D+2 지남 → 선제 질문(버림/먹음), 영수증 중복 결제 차단, 반품·취소 연쇄 원복.
 * · 0원 · 오프라인 · 서버 호출 0.
 * ============================================================ */
(function () {
  'use strict';
  var VERSION = '1.0.214';

  /* ---------------- 날짜·문자 도우미 ---------------- */
  function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function todayIso(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseIso(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
    return isNaN(d.getTime()) ? null : d;
  }
  /** 소비기한까지 남은 일수 (오늘 - 기한 = 지난 일수 → 음수면 지남) */
  function daysUntil(iso, today) {
    var a = parseIso(iso), b = parseIso(today || todayIso());
    if (!a || !b) return null;
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  }
  function normKey(s) {
    return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, '');
  }
  function PS() { return window.WooriProductSense || null; }
  function jsim(a, b) {
    try { var ps = PS(); if (ps && ps.jamoSim) return ps.jamoSim(a, b); } catch (e) {}
    return normKey(a) === normKey(b) ? 1 : 0;
  }
  function compact(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function uid() { return 'b' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }

  /* ============================================================
   * 1) 보관 위치 자동 추론 (일반 규칙)
   *    우선순위: ① 말한 위치 명시 ② 식재료 보관 사전 ③ 생활용품→욕실 ④ 실온식품→팬트리
   *              ⑤ 약·영양제→약 ⑥ 기본 냉장
   * ============================================================ */
  var LOC_MAP = {
    freezer: { kind: 'fridge_item', zone: 'freezer', loc: 'freezer' },
    fridge: { kind: 'fridge_item', zone: 'fridge', loc: 'fridge_shelf_top' },
    veg: { kind: 'fridge_item', zone: 'fridge', loc: 'fridge_veg' },
    door: { kind: 'fridge_item', zone: 'fridge', loc: 'fridge_door_r' },
    egg: { kind: 'fridge_item', zone: 'fridge', loc: 'fridge_egg' },
    room: { kind: 'pantry_item', zone: 'pantry', cat: 'food', loc: 'room_temp' },
    pantry: { kind: 'pantry_item', zone: 'pantry', cat: 'food', loc: '' },
    bath: { kind: 'pantry_item', zone: 'pantry', cat: 'bath', loc: '욕실장' },
    laundry: { kind: 'pantry_item', zone: 'pantry', cat: 'bath', loc: '세탁실' },
    med: { kind: 'med_item', zone: 'med', loc: '' }
  };
  var ZONEHINT_SLOT = { freezer: 'freezer', veg: 'fridge_veg', top: 'fridge_shelf_top', mid: 'fridge_shelf_mid', door_r: 'fridge_door_r', door_l: 'fridge_door_l', door: 'fridge_door_r', egg: 'fridge_egg', room: 'room_temp' };
  // 🧻 욕실·생활 용품(사람이 씻고 닦고 빨래하는 것) — 식품 크림·아이스크림은 제외
  var BATH_RE = /(샴푸|린스|컨디셔너|바디워시|바디로션|핸드크림|핸드워시|폼클렌저|클렌저|클렌징|세안|치약|칫솔|구강|가글|비누|면도|쉐이빙|제모|화장지|두루마리|휴지|키친타월|물티슈|세탁세제|섬유유연제|표백제|세제|빨래|수건|타월|면봉|마스크|생리대|기저귀|로션|세럼|토너|에센스|앰플|선크림|썬크림|립밤|립스틱|향수|미스트|파우더|쿠션|파운데이션|헤어|탈취제|방향제|소독제|화장품|스킨|soap|shampoo|rinse|toothpaste|toothbrush|detergent|tissue|lotion|serum|toner|cosmetic)/i;
  var BATH_NEG_RE = /(생크림|휘핑크림|크림스프|아이스\s*크림|아이스크림|크림빵|크림떡|커피크림|크림치즈|사워크림|스킨\s*밀|에센스\s*오일)/i;
  // 🥫 실온 보관 식품(컵라면·통조림·과자·커피·생수 등) — 사전에 없어도 팬트리로
  var PANTRY_FOOD_RE = /(컵라면|봉지라면|^라면$|컵밥|즉석밥|햇반|도시락|통조림|참치캔|스팸|런천미트|과자|스낵|포카칩|새우깡|초콜릿|초코|사탕|젤리|커피믹스|원두|티백|녹차|보리차|생수|탄산수|음료수|탄산음료|사이다|소주|맥주|캔맥주|막걸리|와인|주스팩|두유팩|우동|당면|파스타면|밀가루|부침가루|튀김가루|카레|건어물|다시마|미숫가루|견과|아몬드|호두|땅콩|시리얼|씨리얼|오트밀|비스킷|쿠키|크래커|떡국떡|빵가루|큰사발|사발면|화끈한\s*매운맛|매운맛|컵\s*떡볶이|컵\s*식품|(?:찌개|국|탕|김치|짬뽕|볶음|비빔)면|ramen|ramyun|noodle|snack|biscuit|cookie|cereal|topokki|tteokbokki|cup\s*(?:noodle|ramen)|can)/i;
  var MED_RE = /(비타민|유산균|프로바이오틱스|오메가|엽산|영양제|루테인|마그네슘|글루코사민|콜라겐|홍삼|아연|철분|칼슘|밀크씨슬|코큐텐|코엔자임|감기약|진통제|소화제|제산제|알레르기약|타이레놀|아스피린|처방약|약통|vitamin|supplement|medicine)/i;
  var MED_NEG_RE = /(음료|워터|사탕|껌|젤리|캔디|요거트|우유)/i;

  function inferStorage(name, opts) {
    opts = opts || {};
    if (opts.loc && LOC_MAP[opts.loc]) { var m = LOC_MAP[opts.loc]; return { kind: m.kind, zone: m.zone, loc: m.loc, cat: m.cat || '', via: 'explicit' }; }
    if (opts.kind === 'med_item' || opts.kind === 'med') return { kind: 'med_item', zone: 'med', loc: '', cat: '', via: 'explicit' };
    var nm = String(name || '').trim();
    if (!nm) return { kind: 'fridge_item', zone: 'fridge', loc: 'fridge_shelf_top', cat: '', via: 'default' };
    // ② 식재료 보관 사전 (WooriFoodStorage)
    try {
      var FS = window.WooriFoodStorage;
      var d = (FS && typeof FS.lookup === 'function') ? FS.lookup(nm) : null;
      if (d) {
        // ☕ 사전의 '커피'는 원두 기준 냉동 — 일반 커피(믹스·커피잔)는 실온 보관
        if (d.name === '커피' && !/(원두|커피콩)/.test(nm)) return { kind: 'pantry_item', zone: 'pantry', loc: 'room_temp', cat: 'food', via: 'dict-coffee' };
        if (d.storage === '냉동') return { kind: 'fridge_item', zone: 'freezer', loc: 'freezer', cat: '', via: 'dict' };
        if (d.storage === '상온') return { kind: 'pantry_item', zone: 'pantry', loc: 'room_temp', cat: 'food', via: 'dict' };
        return { kind: 'fridge_item', zone: 'fridge', loc: ZONEHINT_SLOT[d.zoneHint] || 'fridge_shelf_top', cat: '', via: 'dict' };
      }
    } catch (e) {}
    // ③ 욕실·생활
    if (BATH_RE.test(nm) && !BATH_NEG_RE.test(nm)) return { kind: 'pantry_item', zone: 'pantry', loc: '욕실장', cat: 'bath', via: 'keyword-bath' };
    // ④ 약·영양제
    if (MED_RE.test(nm) && !MED_NEG_RE.test(nm)) return { kind: 'med_item', zone: 'med', loc: '', cat: '', via: 'keyword-med' };
    // ⑤ 실온 식품(컵라면·통조림·과자·커피 등)
    if (PANTRY_FOOD_RE.test(nm)) return { kind: 'pantry_item', zone: 'pantry', loc: 'room_temp', cat: 'food', via: 'keyword-pantry' };
    // ⑥ 기본: 냉장
    return { kind: 'fridge_item', zone: 'fridge', loc: 'fridge_shelf_top', cat: '', via: 'default' };
  }

  /* ============================================================
   * 2) 긴 연속 발화 → 접속사·조사 단위 분할
   * ============================================================ */
  function normalizeUtterance(text) {
    var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    try { if (window.WooriVoiceInput && typeof WooriVoiceInput.postProcessSpeech === 'function') t = WooriVoiceInput.postProcessSpeech(t) || t; } catch (e) {}
    try { var ps = PS(); if (ps && ps.applyPronDict) t = ps.applyPronDict(t) || t; } catch (e2) {}
    // 말 더듬기: 같은 낱말 연속 반복("불 불닭")·머뭇거림(어/음/저기/뭐) 제거 — 일반 규칙
    var prevT = '';
    while (prevT !== t) { prevT = t; t = t.replace(/(^|\s)(\S+)\s+\2(?=\s|$)/g, '$1$2'); }
    t = t.replace(/(^|\s)(\S)\s+(?=\2)/g, '$1');   // 앞 토막이 낱자인 반복("불 불닭" → "불닭")
    t = t.replace(/(^|\s)(?:어+|음+|아+|저기|그|뭐|글쎄|일단|그냥)(?=\s|$)/g, ' ');
    return t.replace(/\s+/g, ' ').trim();
  }
  function splitClauses(raw) {
    var s = String(raw || '').trim();
    if (!s) return [];
    s = s.replace(/[。.!?;]+/g, ' | ');
    s = s.replace(/\s*(?:,|、|\/|그리고|그다음|또는|또|및|한편)\s*/g, ' | ');
    // 붙은 접속사(조사) 뒤 공백: "2개랑 콜라", "고구마와 우유", "우유하고 빵"
    // (앞 토막이 2글자 이상이어야 — '사과'(사+과) 같은 낱말 끝 글자를 접속사로 잘못 보지 않는다)
    s = s.replace(/(\S{2,})(이랑|랑|와|과)(?=\s)/g, '$1$2 | ');
    s = s.replace(/(\S+)(하고)(?=\s)/g, '$1$2 | ');
    // 수량·증정 묶음 뒤에 새 품목이 바로 오면("콜라 2+1 사과 3개", "불닭 2개 우유 하나") 그 자리에서 나눈다
    // (단, 뒤에 바로 오는 말이 보관 위치면 나누지 않는다: "콜라 1개 냉장고에")
    var NOT_LOC = '(?!냉장|냉동|팬트리|욕실|화장실|상온|실온|창고|세탁|약장|야채칸|신선칸)'; 
    s = s.replace(/([가-힣A-Za-z]+\s+\d+\s*(?:개|팩|봉지|봉|병|캔|입|박스|모|포|줄|통|개입|판|단|망|묶음|세트|알|구|근|롤|장|켤레|벌|L|l|ml|mL|kg|g))\s+(?=\S)/g, function (m, g1, off, str) { var rest = str.slice(off + m.length); if (/^(?:\d|냉장|냉동|팬트리|욕실|화장실|상온|실온|창고|세탁|약장|야채칸|신선칸|까지|내일|모레|오늘|다음)/.test(rest)) return m; return g1 + ' | '; });
    s = s.replace(/(\d+\s*\+\s*\d+)\s+(?=\S)/g, function (m, g1, off, str) { var rest = str.slice(off + m.length); if (/^(?:\d|까지|내일|모레|오늘|다음)/.test(rest)) return m; return g1 + ' | '; });
    var KONUM = '(?:한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)';
    var UNITW = '(?:개|팩|봉지|봉|병|캔|입|박스|모|포|줄|통|판|단|망|묶음|세트|근|롤|장)';
    s = s.replace(new RegExp(KONUM + '\\s*' + UNITW + '\\s+(?=\\S)', 'g'), function (m, off, str) { var rest = str.slice(off + m.length); if (/^(?:\d|까지|내일|모레|오늘|다음)/.test(rest)) return m; return m.trim() + ' | '; });
    // 수량 단위 없이 숫자만 말한 경우("감 하나 귤 다섯개") — 뒤에 품목이 바로 오면 나눈다
    s = s.replace(new RegExp('(^|\\s)(' + KONUM + ')\\s+(?=\\S)', 'g'), function (m, pre, num, off, str) { var rest = str.slice(off + m.length); if (new RegExp('^' + UNITW).test(rest)) return m; if (/^(?:\d|까지|내일|모레|오늘|다음|월|일|시|년)/.test(rest)) return m; return pre + num + ' | '; });
    // 절을 잇는 동사 뒤 공백: "냉장고에 넣고 불닭은…", "사고 우유"
    s = s.replace(/(넣고|담고|놓고|두고|샀고|사고|먹고|채우고|정리하고|추가하고)(?=\s)/g, '$1 | ');
    return s.split('|').map(function (x) { return x.trim(); }).filter(function (x) { return x.length > 0; });
  }

  /* ============================================================
   * 3) 절 하나 해석 — 품목명·수량·기한·위치·2+1 증정
   * ============================================================ */
  var LOC_WORDS = [
    [/냉동고|냉동실|냉동칸|냉동(?:에|으로|에다)?(?=\s|$|넣|담|두|놓)|냉동[ㄱㅇ]에?/, 'freezer'],
    [/냉장고|냉장실|냉장칸|냉장(?:에|으로)?(?=\s|$|넣|담|두|놓)|냉장[ㄱㅇ]에?/, 'fridge'],
    [/야채칸|신선칸|채소칸/, 'veg'],
    [/계란칸|달걀칸/, 'egg'],
    [/팬트리|펜트리|창고|식료품실|팬\s*트리/, 'pantry'],
    [/욕실|화장실|욕실장|세면대/, 'bath'],
    [/세탁실|세탁기\s*위|빨래방/, 'laundry'],
    [/실온|상온|서늘한\s*곳|찬장/, 'room'],
    [/약\s*서랍|약통|약장|영양제\s*(?:칸|함)/, 'med']
  ];
  var VERB_RE = /(?:추가해|추가|등록해|등록|넣어|넣고|담아|담고|놓아|놓고|두고|두어|채워|사줘|샀어요|샀어|샀다|샀음|샀고|샀는데|사고|샀|먹어|먹었어|있어|이야|이에요|예요|입니다|해줘|해\s*줘|해요|줘|주세요|줘요|놔|야|까지야|까지|정도|쯤|유통\s*기한|소비\s*기한|유통기한|소비기한|샀[가-힣]{0,4}(?:는데|어|다|음)|했[가-힣]{0,3}는데)(?:\s|$|[.,!?])/g;
  var P_TRAIL_RE = /(?:이랑|랑|하고|와|과|은|는|이|가|을|를|도|에는|에다|에|로|으로)$/;

  function parseClause(clause, ctx) {
    ctx = ctx || {};
    var raw = String(clause || '').trim();
    if (!raw) return null;
    var work = ' ' + raw + ' ';
    var out = { raw: raw, name: '', qty: 0, unit: '', expiry: '', loc: '', promo: '', hasTopic: false, text: '' };
    // 2+1·1+1 증정 — 일반 규칙 (n+m 이면 총 n+m개, 지불은 n개)
    var pm = /(\d+)\s*\+\s*(\d+)/.exec(work);
    if (pm) {
      var a = Number(pm[1]), b = Number(pm[2]);
      if (a >= 1 && b >= 1 && a + b <= 99) { out.qty = a + b; out.promo = a + '+' + b + ' 증정'; out.paidQty = a; }
      work = work.replace(pm[0], ' ');
    }
    // 수량 (숫자/한글) — product-sense 일반 파서 재사용 + 판·단·망 등 묶음 단위
    var ps = PS();
    if (!out.qty) {
      var qm = /(\d+)\s*(개|팩|봉지|봉|병|캔|입|박스|모|포|줄|통|개입|판|단|망|묶음|세트|알|구|근|롤|장|켤레|벌)\s*(?:이야|야|이요|요|정도|만)?/.exec(work);
      if (qm) { var qn = Number(qm[1]); if (qn >= 1 && qn <= 999) { out.qty = qn; out.unit = qm[2]; } }
      var qm2 = /(^|\s)(한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)(?=\s|$)/.exec(work);
      if (!qm && qm2) { var koQ = { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4, '넷': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 }; out.qty = koQ[qm2[2]] || 1; work = work.replace(qm2[0], ' '); }
      if (!out.qty) { var q = null; try { q = ps && ps.parseVoiceQty ? ps.parseVoiceQty(work) : null; } catch (e) {} if (q && q.qty) { out.qty = q.qty; out.unit = q.unit || ''; } }
    }
    work = work.replace(/\d+\s*(?:개|팩|봉지|봉|병|캔|입|박스|모|포|줄|통|개입|판|단|망|묶음|세트|알|구|근|롤|장|켤레|벌)\s*(?:이야|야|이요|요|정도|만)?/g, ' ')
               .replace(/(?:한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)\s*(?:개|팩|봉지|봉|병|캔|입|박스|모|포|줄|통|개입|판|단|망|묶음|세트|알|구|근|롤|장|켤레|벌)/g, ' ');
    // 유통·소비기한 (내일까지·1월 5일까지·2027-01-02·모레까지 …)
    var dinfo = null;
    try { dinfo = ps && ps.parseVoiceDate ? ps.parseVoiceDate(work, ctx.now) : null; } catch (e2) {}
    if (dinfo && dinfo.iso) { out.expiry = dinfo.iso; if (dinfo.raw) work = work.replace(dinfo.raw, ' '); }
    // 날짜 토막 정리 (날짜 뒤에 붙은 '까지'\u00b7조사 찌꺼기 포함)
    work = work.replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, ' ').replace(/\d{4}\s*년/g, ' ').replace(/(^|\s)(?:까지|까지야)(?=\s|$)/g, ' ').replace(/(^|\s)(?:까지|까지야)(?:랑|이랑|와|과|하고)?(?=\s|$)/g, ' ');
    // 보관 위치 키워드
    for (var i = 0; i < LOC_WORDS.length; i++) {
      if (LOC_WORDS[i][0].test(work)) { out.loc = LOC_WORDS[i][1]; break; }
    }
    // 위치 어절 제거 ("냉장고에", "냉동실에 넣고", "팬트리에", "냉장ㄱ에" 오타 포함)
    work = work.replace(/(?:냉동고|냉동실|냉동칸|냉장고|냉장실|냉장칸|냉장[ㄱㅇ]|야채칸|신선칸|채소칸|계란칸|달걀칸|팬트리|펜트리|창고|식료품실|욕실장|욕실|화장실|세면대|세탁실|빨래방|약\s*서랍|약통|약장|영양제\s*(?:칸|함))\s*(?:에|에는|에다|으로|로|쪽)?\s*/g, ' ');
    work = work.replace(/\s*(?:냉동|냉장|실온|상온)(?:에|에는|으로|로)\s*/g, ' ');
    work = work.replace(/(^|\s)(?:냉동|냉장|실온|상온)(?=\s|$)/g, ' ');
    // 혼자 남은 접속사 토막(\"...이랑\" 뒤 공백으로 분할된 경우) 제거
    work = work.replace(/(^|\s)(?:이랑|랑|하고|와|과)(?=\s|$)/g, ' ');
    // 서술어·연결어 제거
    work = work.replace(VERB_RE, ' ');
    work = work.replace(/(?:^|\s)(?:아니|아니야|아니고|말고|대신|정정|아니라)(?=\s|$)/g, ' ');
    work = work.replace(/\b(?:내년|올해|금년|명년)\b/g, ' ');
    work = work.replace(/\s+/g, ' ').trim();
    // 주제어 중복("불닭은 불닭 2개") → 뒤쪽만 남기고, 주제어+내용("불닭은 2개")이면 주제어를 품목명으로
    var tpm = /^([가-힣A-Za-z0-9]+)(?:은|는)\s+(.+)$/.exec(work);
    if (tpm) {
      var subjT = tpm[1], restT = tpm[2].trim();
      if (restT.indexOf(subjT) >= 0) work = restT;
      else if (/^(?:\d|[한두세네]|하나|둘|셋|넷)/.test(restT)) { out.hasTopic = true; work = subjT + ' ' + restT; }
    }
    // 주제 조사(은/는)가 붙은 참조 문장인지 ("불닭은 내일까지야")
    var tm = /^(.+?)(?:은|는)(?:\s|$)/.exec(work);
    if (tm && tm[1].trim().length >= 1) { out.hasTopic = true; }
    // 끝 조사·군더더기 제거 (앞 말이 2글자 이상일 때만 조사로 본다: '사과'·'오이'·'떡볶이' 보호)
    var prev = '';
    while (prev !== work) {
      prev = work;
      work = work.replace(/^(.{2,})\s*(?:이랑|랑|하고|와|과)$/, '$1').trim();
      work = work.replace(/^(.{2,})(?:은|는|을|를|도|에는|에다|에|로|으로)$/, '$1').trim();
      work = work.replace(/(^|\s)(?:까지|까지야)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    }
    // 이/가: 남는 말이 아는 품목이거나 '~이가'처럼 조사가 겹칠 때만 뗀다 ('떡볶이'·'고양이' 보호)
    if (/이가$/.test(work) && work.length >= 4) work = work.slice(0, -1).trim();
    else if (/[이가]$/.test(work)) { var _base = work.slice(0, -1); if (_base.length >= 2 && isKnownItemName(_base)) work = _base.trim(); }
    work = work.replace(/^[-:·\s]+|[-:·\s]+$/g, '').trim();
    if (/^(?:까지|까지야|이랑|랑|와|과|하고|정도|쯤)$/.test(work)) work = '';
    // 지시어만 남았으면 참조(이전 품목) / 서술어 파편만 남았으면 빈 이름
    if (/^(?:이거|그거|저거|요거|이건|그건|저건|이것|그것|저것|얘|걔)$/.test(work)) { out.name = ''; out.ref = 'last'; }
    else if (/^(?:정리|추가|등록|채우|넣|담|놓|두|확인|처리|기록|저장|해|하고)$/.test(work)) { out.name = ''; }
    else out.name = work;
    out.text = raw;
    return out;
  }

  /** 공백으로 나열한 여러 품목("삼겹살 사과 사탕")을 토막마다 아는 품목이면 낱개로 쪼갠다 (일반 규칙) */
  function isKnownItemName(tok) {
    var t = String(tok || '').trim();
    if (!t) return false;
    try { var FS = window.WooriFoodStorage; if (FS && typeof FS.lookup === 'function') { var d = FS.lookup(t); if (d && (t.length >= 2 || d.name === t)) return true; } } catch (e) {}
    if (t.length >= 2 && BATH_RE.test(t) && !BATH_NEG_RE.test(t)) return true;
    if (t.length >= 2 && MED_RE.test(t) && !MED_NEG_RE.test(t)) return true;
    if (t.length >= 2 && PANTRY_FOOD_RE.test(t)) return true;
    return false;
  }
  function splitKnownTokens(name) {
    var toks = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (toks.length < 2) return null;
    var out = [], good = 0;
    for (var i = 0; i < toks.length; i++) {
      var rawTok = toks[i];
      // 🥣 v1.0.215 — 두 토막 이름에서 뒤 토막이 용기·사발 수식어(큰사발면·사발면·컵라면…)면 앞 요리명에 붙는 이름이다 ("감자탕 큰사발면")
      if (toks.length === 2 && i === 1 && /^(?:큰\s*사발(?:면)?|사발면|컵\s*라면|컵밥|용기면|컵\s*떡볶이)$/.test(rawTok)) return null;
      var tk = rawTok.length >= 3 ? (rawTok.replace(P_TRAIL_RE, '').trim() || rawTok) : rawTok;
      if (isKnownItemName(tk)) { out.push(tk); good++; }
      else out.push(null);
    }
    return good >= 2 && good === toks.length ? out : null;
  }

  /* ============================================================
   * 4) 세션 · 품목 누적 · 중복 합치기
   * ============================================================ */
  function newSession() { return { id: uid(), receipt: null, items: [], unmatched: [], dupes: 0, cascadeHits: 0, createdAt: Date.now() }; }

  function findItem(session, name, opts) {
    opts = opts || {};
    var items = (session && session.items) || [];
    var nk = normKey(name);
    if (!nk) return null;
    var best = null, bestScore = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it._discard) continue;
      var ik = normKey(it.name);
      var sc = 0;
      if (opts.barcode && it.barcode && String(it.barcode) === String(opts.barcode)) sc = 1.0;
      else if (ik === nk) sc = 0.99;
      else if (nk.length >= 2 && ik.length >= 2) {
        if (ik.indexOf(nk) >= 0 || nk.indexOf(ik) >= 0) sc = Math.max(0.84, Math.min(ik.length, nk.length) / Math.max(ik.length, nk.length));
        else {
          var sim = jsim(ik, nk);
          if (sim >= 0.72 && (Math.abs(ik.length - nk.length) <= 2 || Math.min(ik.length, nk.length) <= 1)) sc = sim;
        }
      } else if ((ik.length === 1 && nk.indexOf(ik) === 0) || (nk.length === 1 && ik.indexOf(nk) === 0)) sc = 0.85;
      if (sc > bestScore) { bestScore = sc; best = it; }
    }
    if (best && bestScore >= (opts.threshold || 0.72)) return best;
    return null;
  }

  function addItem(session, raw, opts) {
    opts = opts || {};
    if (typeof raw === 'string') raw = { name: raw };
    raw = raw || {};
    var name = compact(raw.name);
    if (!name || name.length < 1) return null;
    var it = null;
    // 중복 판정 — 같은 품목이 이미 바구니에 있으면 새 줄을 만들지 않고 합친다(이중 기록 0)
    var dup = findItem(session, name, { barcode: raw.barcode });
    if (dup && !opts.forceNew) {
      session.dupes = (session.dupes || 0) + 1;
      if (raw.expiry && dup.expiry && raw.expiry !== dup.expiry) {
        // 기한이 다르면: 같은 품목(이름이 같거나 한쪽이 다른 쪽을 포함·같은 바코드)이면 최신(음성) 기한으로 합치고,
        // 서로 다른 낱개 품목이면 별도 묶음으로 둔다.
        var sameItem = (normKey(dup.name) === normKey(name)) || (raw.barcode && dup.barcode && String(raw.barcode) === String(dup.barcode)) || (Math.min(normKey(dup.name).length, normKey(name).length) >= 2 && (normKey(dup.name).indexOf(normKey(name)) >= 0 || normKey(name).indexOf(normKey(dup.name)) >= 0));
        if (sameItem) { dup.expiry = raw.expiry; dup.note = ((dup.note || '') + ' · 기한 정정 ' + raw.expiry).replace(/^\s*·\s*/, '').trim(); dup.daysLeft = daysUntil(raw.expiry, opts.today || todayIso()); dup.overdue = dup.daysLeft != null && dup.daysLeft <= -2; }
        else dup = null;
      }
      if (dup) {
        if (raw.expiry && !dup.expiry) { dup.expiry = raw.expiry; dup.daysLeft = daysUntil(raw.expiry, opts.today || todayIso()); dup.overdue = dup.daysLeft != null && dup.daysLeft <= -2; }
        if (raw.barcode && !dup.barcode) dup.barcode = raw.barcode;
        if (raw.price && !dup.price) dup.price = raw.price;
        if (raw.qty > 0) dup.qty = Math.max(Number(dup.qty) || 1, Number(raw.qty) || 1);
        if (raw.loc && !dup.explicitLoc) { dup.loc = raw.loc; dup.explicitLoc = true; if (raw.zone) dup.zone = raw.zone; }
        if (raw.source && dup.sources.indexOf(raw.source) < 0) dup.sources.push(raw.source);
        if (dup.sources.length > 1 && dup.mergedFrom.indexOf('merge') < 0) dup.mergedFrom.push('merge');
        if (raw.note) dup.note = (dup.note ? dup.note + ' · ' : '') + raw.note;
        return dup;
      }
    }
    var loc = raw.loc || opts.loc || '';
    var st = loc ? (LOC_MAP[loc] || inferStorage(name, { kind: raw.kind || opts.kind })) : inferStorage(name, { kind: raw.kind || opts.kind });
    var expiry = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.expiry || '')) ? String(raw.expiry) : '';
    it = {
      id: uid(), name: name, rawName: raw.rawName || name,
      qty: Math.max(1, Math.floor(Number(raw.qty) || 1)), unit: raw.unit || '',
      expiry: expiry, barcode: String(raw.barcode || ''), price: Math.max(0, Number(raw.price) || 0),
      kind: st.kind, zone: st.zone, loc: st.loc, cat: st.cat || '',
      source: raw.source || opts.source || 'voice', sources: [raw.source || opts.source || 'voice'],
      via: st.via, explicitLoc: !!loc, promo: raw.promo || '',
      note: raw.note || '', needCheck: !!raw.needCheck, why: raw.why || '',
      mergedFrom: [], addedAt: Date.now()
    };
    // 🚨 v1.0.215 — 실시간 스캔의 말 vs 화면 크게 충돌(1탭 선택 대기)을 바구니 품목에 보존
    if (raw.conflict && raw.conflict.fields && raw.conflict.fields.length) {
      it.conflict = raw.conflict;
      it.voiceCardRef = raw.voiceCard || null;
    }
    if (loc) applyExplicitLoc(it, loc);
    if (expiry) {
      var dd = daysUntil(expiry, opts.today || todayIso());
      it.daysLeft = dd;
      if (dd != null && dd <= -2) it.overdue = true;
    }
    session.items.push(it);
    return it;
  }

  /** 말 한 덩어리 → 절 분할 → 각 절을 바구니에 배정 (연속 발화·역순·다수 품목·더듬기·2+1) */
  /** 사용자가 말한 위치를 품목에 적용 — '냉장고'처럼 큰 위치는 사전으로 칸을 다시 다듬는다 */
  function applyExplicitLoc(it, loc) {
    if (!it) return;
    var base = LOC_MAP[loc] || LOC_MAP.fridge;
    if (loc === 'fridge') {
      var st = inferStorage(it.name, {});
      it.kind = 'fridge_item'; it.zone = 'fridge'; it.loc = (st.kind === 'fridge_item' && st.zone === 'fridge') ? st.loc : 'fridge_shelf_top'; it.cat = '';
    } else if (loc === 'freezer') { it.kind = 'fridge_item'; it.zone = 'freezer'; it.loc = 'freezer'; it.cat = ''; }
    else if (loc === 'med') { it.kind = 'med_item'; it.zone = 'med'; it.loc = ''; it.cat = ''; }
    else { it.kind = base.kind; it.zone = base.zone; it.loc = base.loc; it.cat = base.cat || ''; }
    it.explicitLoc = true;
  }
  function addUtterance(session, text, opts) {
    opts = opts || {};
    if (!session) session = newSession();
    var norm = normalizeUtterance(text);
    if (!norm) return { items: [], clauses: [], unmatched: [] };
    var clauses = splitClauses(norm);
    var today = opts.today || todayIso();
    var pendingLocIdx = [];   // 이번 발화에서 위치 미지정으로 새로 담긴 품목들 — 다음 명시 위치가 오면 함께 적용
    var lastItem = null;
    var unmatched = [];
    var actionsLog = [];
    function flushPendingLoc(loc) {
      for (var j = 0; j < pendingLocIdx.length; j++) {
        var ai = session.items[pendingLocIdx[j]];
        if (ai && !ai.explicitLoc && !ai._discard) applyExplicitLoc(ai, loc);
      }
      pendingLocIdx = [];
    }
    for (var i = 0; i < clauses.length; i++) {
      var c = parseClause(clauses[i], { now: opts.now || new Date() });
      if (!c) continue;
      if (!c.name && !c.expiry && !c.loc) continue;
      // 참조(find existing) — 주제 조사/지시어/짧은 이름이 기존 품목과 자모 퍼지 매칭
      var target = null;
      if (c.name) target = findItem(session, c.name);
      if (!c.name && (c.ref === 'last' || c.hasTopic)) target = lastItem || (session.items.length ? session.items[session.items.length - 1] : null);
      if (target && (c.hasTopic || c.ref === 'last' || (!c.qty && (c.expiry || c.loc)))) {
        // 기존 품목에 기한·위치 배정 (새 줄 만들지 않음)
        if (c.expiry) { target.expiry = c.expiry; target.daysLeft = daysUntil(c.expiry, today); target.overdue = target.daysLeft != null && target.daysLeft <= -2; }
        if (c.loc) { applyExplicitLoc(target, c.loc); flushPendingLoc(c.loc); }
        lastItem = target; actionsLog.push({ type: 'update', name: target.name, expiry: c.expiry, loc: c.loc, clause: c.raw });
        continue;
      }
      if (!c.name) {
        // 위치만 있는 꼬리 절("냉장고에 넣고") → 앞 품목들에 위치 적용
        if (c.loc) { flushPendingLoc(c.loc); if (lastItem && !lastItem.explicitLoc) applyExplicitLoc(lastItem, c.loc); actionsLog.push({ type: 'loc', loc: c.loc, clause: c.raw }); continue; }
        // 이름 없는 꼬리 절(기한만: "…1월 5일까지") → 마지막 품목에 기한
        if (c.expiry && lastItem) { lastItem.expiry = c.expiry; lastItem.daysLeft = daysUntil(c.expiry, today); lastItem.overdue = lastItem.daysLeft <= -2; actionsLog.push({ type: 'update', name: lastItem.name, expiry: c.expiry, clause: c.raw }); continue; }
        unmatched.push({ text: c.raw, why: '품목 이름을 못 찾았어요' });
        continue;
      }
      // 공백 나열 다품목("삼겹살 사과 사탕") — 아는 품목 토막만 낱개로 분할
      var tkList = splitKnownTokens(c.name);
      if (tkList && tkList.length >= 2) {
        tkList.forEach(function (tk) {
          var itk = addItem(session, { name: tk, qty: 1, expiry: c.expiry, loc: c.loc, source: opts.source || 'voice' }, { today: today });
          if (itk) { if (!itk.explicitLoc) pendingLocIdx.push(session.items.indexOf(itk)); lastItem = itk; actionsLog.push({ type: 'add', name: itk.name, qty: 1, clause: c.raw }); }
        });
        if (c.loc) flushPendingLoc(c.loc);
        continue;
      }
      // 품목명이 서술어·조사 파편만 남은 경우(예: "넣고") → 무시하지 않고 확인 필요로 표시
      var badName = !/[가-힣A-Za-z]/.test(c.name) || c.name.length < 1 || /^(?:그거|이거|저거|거|것|수|때|걸|게)$/.test(c.name);
      var it = addItem(session, { name: c.name, qty: c.qty || (c.promo ? c.qty : 0) || 1, expiry: c.expiry, loc: c.loc, promo: c.promo, source: opts.source || 'voice', rawName: c.name, needCheck: badName, why: badName ? '품목 이름을 다시 확인해 주세요' : '' }, { today: today });
      if (it) {
        var iIdx = session.items.indexOf(it);
        if (iIdx >= 0 && !it.explicitLoc && pendingLocIdx.indexOf(iIdx) < 0) pendingLocIdx.push(iIdx);
        if (c.loc) flushPendingLoc(c.loc);
        if (badName) it.needCheck = true;
        if (it.daysLeft == null && it.expiry) { it.daysLeft = daysUntil(it.expiry, today); it.overdue = it.daysLeft <= -2; }
        lastItem = it; actionsLog.push({ type: 'add', name: it.name, qty: it.qty, expiry: it.expiry, loc: it.loc, clause: c.raw });
      }
    }
    if (unmatched.length) session.unmatched = (session.unmatched || []).concat(unmatched);
    return { items: session.items, clauses: clauses, unmatched: unmatched, log: actionsLog };
  }

  /* ============================================================
   * 5) 영수증 · 바코드 · 실시간 스캔 → 같은 바구니
   * ============================================================ */
  function normalizeReceipt(r) {
    if (!r) return null;
    if (typeof r === 'string') r = { text: r };
    var merchant = compact(r.merchant || r.store || r.title || '');
    var total = Math.max(0, Math.round(Number(r.total != null ? r.total : r.amount) || 0));
    var date = /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || '')) ? String(r.date) : todayIso();
    var items = (Array.isArray(r.items) ? r.items : []).map(function (x) {
      if (typeof x === 'string') return { name: compact(x), qty: 1, price: 0 };
      return { name: compact(x && (x.name || x.title) || ''), qty: Math.max(1, Number(x && x.qty) || 1), price: Math.max(0, Number(x && (x.price != null ? x.price : x.amount)) || 0) };
    }).filter(function (x) { return x.name && x.name.length >= 1; });
    return { merchant: merchant, total: total, date: date, items: items, raw: r };
  }
  function isDuplicatePayment(receipt, opts) {
    opts = opts || {};
    try {
      var LS = window.localStorage; if (!LS || !receipt) return null;
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i); if (!k || k.indexOf('tx_') !== 0) continue;
        var o = null; try { o = JSON.parse(LS.getItem(k) || 'null'); } catch (e) { continue; }
        if (!o || o.deleted || o.type === '수입') continue;
        if (String(o.date || '').slice(0, 10) !== String(receipt.date || '')) continue;
        if (Math.abs(Number(o.amount || 0) - Number(receipt.total || 0)) > 0) continue;
        var tk = normKey(o.title), mk = normKey(receipt.merchant);
        if (!mk || !tk || tk.indexOf(mk) >= 0 || mk.indexOf(tk) >= 0 || jsim(tk, mk) >= 0.72) return o;
      }
    } catch (e2) {}
    return null;
  }
  function addReceipt(session, raw, opts) {
    opts = opts || {};
    if (!session) session = newSession();
    var r = normalizeReceipt(raw);
    if (!r) return null;
    // ① 같은 세션에 같은 영수증이 또 들어오면 무시 (중복 누적 0)
    if (session.receipt) {
      var o = session.receipt;
      if (o.date === r.date && o.total === r.total && (normKey(o.merchant) === normKey(r.merchant) || jsim(o.merchant, r.merchant) >= 0.8)) { session.dupes = (session.dupes || 0) + 1; return session.receipt; }
    }
    // ② 이미 가계부에 같은 결제가 있으면 중복 결제 차단 플래그
    var dup = opts.skipDupCheck ? null : isDuplicatePayment(r);
    if (dup) { r.duplicatePayment = true; r.duplicateOf = dup.id; session.dupes = (session.dupes || 0) + 1; }
    session.receipt = r;
    var today = opts.today || todayIso();
    // ③ 영수증 품목 → 물건 바구니에 누적 (실물 스캔·바코드와 자동 합치기)
    r.items.forEach(function (ri) {
      var it = addItem(session, { name: ri.name, qty: ri.qty, price: ri.price, source: 'receipt' }, { today: today });
      if (it && it.sources.indexOf('receipt') < 0) it.sources.push('receipt');
    });
    return session.receipt;
  }
  /** 바코드·실시간 스캔 결과 한 건 → 물건 바구니 */
  function addScanItem(session, hint, opts) {
    opts = opts || {};
    if (!session) session = newSession();
    hint = hint || {};
    var bi = hint.barcodeItem && hint.barcodeItem.ok && hint.barcodeItem.item ? hint.barcodeItem.item : null;
    var name = compact(hint.name || (bi && bi.name) || '');
    if (!name) return null;
    return addItem(session, {
      name: name, qty: Math.max(1, Number(hint.qty) || 1), expiry: hint.expiry || hint.date || '',
      barcode: hint.barcode || (bi && bi.code) || '', price: (bi && bi.price) || hint.price || 0,
      source: hint.source || 'scan', loc: hint.loc || '', kind: hint.kind || '',
      note: (hint.voiceCard && hint.voiceCard.voiceUsed) ? '🎙️ 음성 1순위' : '',
      conflict: (hint.voiceCard && hint.voiceCard.majorConflict) ? hint.voiceCard.majorConflict : (hint.conflict || null),
      voiceCard: hint.voiceCard || null
    }, { today: opts.today || todayIso() });
  }
  /** 실시간 스캔 결과(제품 카드·영수증)를 통째로 바구니에 — 단일 상품은 이것만으로 1탭 기록 가능 */
  function addFromLiveScan(session, hint, opts) {
    opts = opts || {};
    if (!session) session = newSession();
    hint = hint || {};
    if (hint.receiptOnly) {
      // 영수증 OCR 결과가 있으면 영수증 슬롯으로
      if (hint.receipt) return addReceipt(session, hint.receipt, opts);
      return session;
    }
    if (hint.slots || hint.name || hint.barcodeItem) {
      addScanItem(session, {
        name: (hint.slots && hint.slots.name) || hint.name || '', expiry: (hint.slots && hint.slots.expiry) || hint.date || '',
        qty: hint.qty || (hint.mergedCard && hint.mergedCard.qty) || 1, barcode: (hint.slots && hint.slots.barcode) || hint.barcode || '',
        barcodeItem: hint.barcodeItem || null, source: 'scan', voiceCard: hint.mergedCard || null
      }, opts);
    }
    return session;
  }

  /* ============================================================
   * 6) 통합 확인표 → 1탭 저장용 actions
   * ============================================================ */
  function sourceLabel(it) {
    var s = it.sources || [it.source];
    var bits = [];
    if (s.indexOf('voice') >= 0) bits.push('🎙️ 말로');
    if (s.indexOf('scan') >= 0) bits.push('📹 스캔');
    if (s.indexOf('barcode') >= 0) bits.push('🏷️ 바코드');
    if (s.indexOf('photo') >= 0) bits.push('🖼️ 사진');
    if (s.indexOf('receipt') >= 0) bits.push('🧾 영수증');
    if (s.length > 1) bits.push('합침');
    return bits.join('·') || '직접';
  }
  function itemActionLabel(a) {
    var d = a.data || {};
    var k = a.kind;
    if (k === 'fridge_item') {
      var zn = d.zone === 'freezer' ? '🧊 냉동' : '❄️ 냉장';
      return zn + ' · ' + d.name + (Number(d.qty) > 1 ? ' × ' + d.qty : '') + (d.expiry ? ' · ~' + d.expiry : '') + (d.loc ? ' (' + (window.__mbLocLabel ? window.__mbLocLabel(d.loc) : d.loc) + ')' : '');
    }
    if (k === 'pantry_item') return (d.cat === 'bath' ? '🧻 욕실·생활' : '📦 팬트리') + ' · ' + d.name + (Number(d.qty) > 1 ? ' × ' + d.qty : '') + (d.expiry ? ' · ~' + d.expiry : '');
    if (k === 'med_item') return '💊 약·영양제 · ' + d.name;
    if (k === 'tx') return '💸 지출 · ' + d.title + ' · ' + Number(d.amount || 0).toLocaleString('ko-KR') + '원';
    return d.name || a.title || k;
  }
  function buildActions(session, opts) {
    opts = opts || {};
    var today = opts.today || todayIso();
    if (session && session._scan) _flushScan(session, opts);
    var acts = [];
    var r = session && session.receipt;
    if (r && r.total > 0 && !r.duplicatePayment) {
      acts.push({
        kind: 'tx', tab: 'ledger', title: r.merchant || '영수증',
        data: {
          type: '지출', date: r.date || today, fixed: false, title: r.merchant || '영수증', amount: r.total,
          category: opts.category || '기타', method: opts.method || '신용카드', who: opts.owner || '원준',
          note: '🧾 영수증' + (r.items.length ? ' · 품목 ' + r.items.length + '개' : ''), tags: ['영수증'], _basket: true
        },
        _basket: true, _needCheck: false
      });
    }
    (session && session.items || []).forEach(function (it) {
      if (it._discard) return;
      var dd = it.expiry ? daysUntil(it.expiry, today) : null;
      var nbits = [];
      nbits.push(sourceLabel(it));
      if (it.promo) nbits.push('🎁 ' + it.promo);
      if (it.why) nbits.push('⚠️ ' + it.why);
      if (dd != null && dd <= -2) nbits.push('⚠️ 소비기한 ' + Math.abs(dd) + '일 지남');
      else if (dd != null && dd === 0) nbits.push('⏰ 오늘까지');
      else if (dd != null && dd > 0 && dd <= 3) nbits.push('⏳ D-' + dd);
      var note = nbits.join(' · ');
      var a = { title: it.name, _basket: true, _needCheck: !!it.needCheck, _why: it.why || '', _itemId: it.id, _sourceLabels: sourceLabel(it) };
      if (it.kind === 'fridge_item') {
        a.kind = 'fridge_item'; a.tab = 'fridge';
        a.data = { name: it.name, qty: it.qty, zone: it.zone, loc: it.loc, expiry: it.expiry, price: it.price || 0, note: note, tip: '' };
        if (it.barcode) a.data.barcode = it.barcode;
      } else if (it.kind === 'pantry_item') {
        a.kind = 'pantry_item'; a.tab = 'pantry';
        a.data = { name: it.name, qty: it.qty, cat: it.cat || 'food', minQty: 1, loc: it.loc || '', expiry: it.expiry, note: note };
      } else {
        a.kind = 'med_item'; a.tab = 'med';
        a.data = { name: it.name, owner: opts.owner || '원준', times: '', days: '매일', qty: it.qty, expiry: it.expiry, note: note };
      }
      if (it.barcode) a.data.barcode = it.barcode;
      if (it.photo) a.data.photo = it.photo;
      // 🚨 v1.0.215 — 말대로/화면대로 1탭 선택이 아직 안 됐으면 확인표 카드가 선택 바를 그린다
      if (it.conflict && it.conflict.fields && it.conflict.fields.length) {
        a._conflict = { fields: it.conflict.fields, choice: it.conflict.choice || '', voice: it.conflict.voice, camera: it.conflict.camera };
      }
      acts.push(a);
    });
    return acts;
  }

  /* ============================================================
   * 7) 소비기한 D+2 지남 선제 질문 · 반품/취소 연쇄 원복
   * ============================================================ */
  function overdueQuestion(session, today) {
    today = today || todayIso();
    var items = ((session && session.items) || []).filter(function (it) {
      if (!it.expiry || it._discard) return false;
      var d = daysUntil(it.expiry, today);
      return d != null && d <= -2;
    });
    if (!items.length) return null;
    var names = items.map(function (x) { return x.name; });
    return { items: items, names: names, question: '⚠️ ' + names.join(', ') + ' — 소비기한이 2일 넘게 지났어요. 버렸어요, 먹었어요?', options: ['🗑️ 버렸어요', '🍽️ 먹었어요'] };
  }
  /** D+2 지남 질문 답 → 소진(차감) actions. 버림은 note '버림', 먹음은 '먹음' */
  function overdueActions(session, choice, today) {
    var q = overdueQuestion(session, today);
    if (!q) return [];
    var disc = /버렸|버림|버려/.test(String(choice || ''));
    var acts = [];
    q.items.forEach(function (it) {
      var a = { kind: it.kind, tab: it.kind === 'fridge_item' ? 'fridge' : (it.kind === 'pantry_item' ? 'pantry' : 'med'), title: it.name, _basket: true, _overdueAnswer: true, _itemId: it.id };
      if (it.kind === 'fridge_item') a.data = { name: it.name, qty: it.qty, zone: it.zone, loc: it.loc, expiry: it.expiry, qtyMode: 'consume', note: (disc ? '🗑️ 버림' : '🍽️ 먹음') + ' (소비기한 지남 확인)' };
      else if (it.kind === 'pantry_item') a.data = { name: it.name, qty: it.qty, cat: it.cat || 'food', loc: it.loc || '', qtyMode: 'consume', note: disc ? '🗑️ 버림' : '🍽️ 먹음' };
      else a.data = { name: it.name, qty: it.qty, qtyMode: 'consume', note: disc ? '🗑️ 버림' : '🍽️ 먹음' };
      acts.push(a);
    });
    return acts;
  }
  /** 반품·취소 연쇄 원복 — 결제 1건이 취소되면 그 결제로 등록된 냉장·팬트리·약 재고도 함께 되돌린다.
   *  매칭: ① txId 로 연결된 품목 ② 품목 이름·결제 제목/메모 키워드 ③ 같은 날짜 + '영수증' 메모 */
  function rollbackStockForTx(tx, opts) {
    opts = opts || {};
    var LS = window.localStorage; if (!LS || !tx) return [];
    var hit = [];
    var tk = normKey((tx.title || '') + ' ' + (tx.note || ''));
    var tdate = String(tx.date || '').slice(0, 10);
    var prefixes = [['custom_', 'fridge'], ['pantry_item_', 'pantry'], ['med_item_', 'med']];
    for (var pi = 0; pi < prefixes.length; pi++) {
      var keys = [];
      for (var i = 0; i < LS.length; i++) { var k = LS.key(i); if (k && k.indexOf(prefixes[pi][0]) === 0) keys.push(k); }
      for (var ki = 0; ki < keys.length; ki++) {
        var key = keys[ki];
        var o = null; try { o = JSON.parse(LS.getItem(key) || 'null'); } catch (e) { continue; }
        if (!o || o.deleted || o.status === 'consumed' || o.status === 'discarded') continue;
        if (key.indexOf('item_') === 0) continue;   // 기본 시드 품목은 건드리지 않음
        var linked = (o.txId && String(o.txId) === String(tx.id)) ||
          (o.name && tk.indexOf(normKey(o.name)) >= 0 && normKey(o.name).length >= 2) ||
          (String(o.buyDate || '').slice(0, 10) === tdate && /영수증/.test(String(o.note || '')) && tk.indexOf(normKey(o.name)) >= 0);
        if (!linked) continue;
        var q = Math.max(1, Number(o.qty) || 1);
        if (q <= 1) { o.deleted = true; o.deletedAt = Date.now(); o.note = ((o.note || '') + ' · ↩️ 반품·취소 원복').trim(); }
        else { o.qty = q - 1; o.note = ((o.note || '') + ' · ↩️ 반품·취소 원복 1개').trim(); }
        LS.setItem(key, JSON.stringify(o));
        hit.push({ key: key, name: o.name, kind: prefixes[pi][1] });
      }
    }
    return hit;
  }

  /* ============================================================
   * 7-b) v1.0.214 — 실시간 프레임 스트림 리듀서 (addFrame / flushScan)
   *   영수증·바코드·앞면·바닥(날짜)·말 프레임이 어떤 순서로 뒤섞여 들어와도
   *   "지금 비추고 있는 제품 1개"의 슬롯(name·barcode·expiry)을 프레임 사이에 유지·누적하고,
   *   슬롯이 다 차면(이름 + 기한 [+ 바코드]) 그 자리에서 바구니에 1줄로 확정한다.
   *   → 중복 누적 0 · 엉뚱한 품목에 기한 배정 0 · 영수증+실물 이중 기록 0 (일반 규칙)
   * ============================================================ */
  function _scanSlot(session) { if (!session._scan) session._scan = { name: '', score: 0, nameFrom: '', barcode: '', expiry: '', qty: 0, barcodeItem: null, frames: 0 }; return session._scan; }
  function _slotEmpty(s) { return !s.name && !s.barcode && !s.expiry; }
  function _flushScan(session, opts) {
    opts = opts || {};
    var s = session && session._scan; if (!s) return null;
    session._scan = null;
    if (!s.name && !s.barcode) { return null; }
    var nm = s.name || (s.barcodeItem && s.barcodeItem.name) || '';
    if (!nm) return null;
    var it = addScanItem(session, { name: nm, qty: s.qty || 1, expiry: s.expiry || '', barcode: s.barcode || '', barcodeItem: s.barcodeItem ? { ok: true, item: s.barcodeItem } : null, source: 'scan' }, opts);
    if (it) { it.scanFrames = (it.scanFrames || 0) + (s.frames || 1); }
    session._lastScan = { name: nm, barcode: s.barcode || '', expiry: s.expiry || '', itemId: it && it.id };
    session._echo = true;
    return it;
  }
  function flushScan(session, opts) { return _flushScan(session, opts); }
  /** 슬롯이 다 찼는가 — 이름 + 기한 + 바코드가 모두 모이면 그 제품은 끝난 것 (바코드 없는 단일 상품은 세션 끝/다음 제품에서 확정) */
  function _scanComplete(s) { return !!(s && s.name && s.expiry && s.barcode); }
  /** 방금 확정한 제품의 반복 프레임(같은 바코드·같은 앞면·같은 날짜)인가 — 중복 누적 0 */
  function _isEcho(session, kind, val) {
    var L = session && session._lastScan; if (!L || !session._echo) return false;
    if (kind === 'barcode') return !!L.barcode && L.barcode === val;
    if (kind === 'name') return !!L.name && jsim(L.name, val) >= 0.62;
    if (kind === 'date') return !!L.expiry && L.expiry === val;
    return false;
  }
  function addFrame(session, frame, opts) {
    opts = opts || {};
    if (!session) session = newSession();
    frame = frame || {};
    var today = opts.today || todayIso();
    var type = frame.type || frame.kind || '';
    if (type === 'receipt') {
      if (frame.receipt) addReceipt(session, frame.receipt, opts);
      return session;
    }
    if (type === 'voice') {
      // 말은 열린 스캔 슬롯을 닫지 않는다 — 프레임 사이에 끼어들어도 같은 제품 슬롯이 이어진다
      if (frame.text) {
        addUtterance(session, frame.text, { today: today, now: opts.now || new Date(), source: 'voice' });
        // 지금 비추는 제품을 말로 보완(수량·기한) — 음성이 1순위
        var sV = session._scan;
        if (sV && sV.name) {
          var lastV = session.items.length ? session.items[session.items.length - 1] : null;
          if (lastV && jsim(sV.name, lastV.name) >= 0.72) {
            if (lastV.expiry) sV.expiry = lastV.expiry;
            if (Number(lastV.qty) > 1) sV.qty = Number(lastV.qty);
            if (_scanComplete(sV)) _flushScan(session, opts);
          }
        }
      }
      return session;
    }
    if (type === 'barcode') {
      var code = String(frame.code || (frame.item && frame.item.code) || '').replace(/[^0-9A-Za-z]/g, '');
      if (!code) return session;
      var sB = session._scan;
      if ((!sB || _slotEmpty(sB)) && _isEcho(session, 'barcode', code)) { session.dupes = (session.dupes || 0) + 1; return session; }
      if (sB && sB.barcode && sB.barcode !== code) { _flushScan(session, opts); sB = null; }        // 다른 바코드 → 새 제품
      var itm = frame.item || null;
      // 앞면 글씨로 이름이 잡혀 있는데 바코드가 전혀 다른 제품을 가리키면 → 앞 제품은 끝난 것
      if (sB && sB.name && sB.nameFrom === 'front' && !sB.barcode && itm && itm.name && jsim(sB.name, itm.name) < 0.62) { _flushScan(session, opts); sB = null; }
      sB = _scanSlot(session); sB.frames++; session._echo = false;
      sB.barcode = code;
      if (itm && itm.name) {
        sB.barcodeItem = itm;
        if (!sB.name) { sB.name = compact(itm.name); sB.score = 0.5; sB.nameFrom = 'barcode'; }
      }
      if (_scanComplete(sB)) _flushScan(session, opts);
      return session;
    }
    if (type === 'label' || type === 'frame' || type === 'photo') {
      var blocks = frame.blocks || [];
      var text = frame.text != null ? frame.text : (Array.isArray(blocks) ? blocks.map(function (b) { return b.text || ''; }).join('\n') : String(blocks || ''));
      var an = {};
      var sL0 = session._scan;
      try { var ps = PS(); if (ps && ps.analyze) an = ps.analyze(blocks, text, { barcodeItem: (sL0 && sL0.barcodeItem) ? { ok: true, item: sL0.barcodeItem } : null }) || {}; } catch (eL) {}
      var isFront = an.side === 'front' && an.name && (an.confidence || 0) >= 0.45;
      // 날짜(소비기한·유통기한) — live-scan 과 같은 0원 감지기
      var date = '';
      try { if (window.WooriLiveScan && typeof window.WooriLiveScan.detectText === 'function') { var det = window.WooriLiveScan.detectText(text); date = (det && det.date) || ''; } } catch (eD) {}
      // 뒷면·영양정보 같은 잡음 프레임은 슬롯도 반복상태도 건드리지 않는다
      if (!isFront && !date) return session;
      if ((!sL0 || _slotEmpty(sL0)) && isFront && _isEcho(session, 'name', an.name)) { session.dupes = (session.dupes || 0) + 1; return session; }
      if ((!sL0 || _slotEmpty(sL0)) && date && !isFront && _isEcho(session, 'date', date)) { session.dupes = (session.dupes || 0) + 1; return session; }
      // 다른 제품의 앞면이 새로 들어옴 → 지금 슬롯 확정 후 새 제품 시작
      if (isFront && sL0 && sL0.name && sL0.nameFrom === 'front' && jsim(sL0.name, an.name) < 0.62) { _flushScan(session, opts); sL0 = null; }
      var sL = _scanSlot(session); sL.frames++; session._echo = false;
      if (isFront) {
        if (!sL.name || sL.nameFrom !== 'front' || (an.confidence || 0) >= sL.score - 0.03) {
          sL.name = compact(an.name); sL.score = Number(an.confidence) || 0.5; sL.nameFrom = 'front';
        }
      }
      if (date && !sL.expiry) sL.expiry = date;
      if (_scanComplete(sL)) _flushScan(session, opts);
      return session;
    }
    if (type === 'date' || type === 'expiry') {
      var dd = frame.date || '';
      if (!dd && frame.text) { try { var d2 = window.WooriLiveScan && window.WooriLiveScan.detectText ? window.WooriLiveScan.detectText(frame.text) : null; dd = (d2 && d2.date) || ''; } catch (eD2) {} }
      if (!dd) return session;
      var sD0 = session._scan;
      if ((!sD0 || _slotEmpty(sD0)) && _isEcho(session, 'date', dd)) { session.dupes = (session.dupes || 0) + 1; return session; }
      // 열린 제품이 없고(이미 확정) 같은 세션의 마지막 스캔 품목이 기한을 아직 못 받았으면 그 품목에 배정
      if (!sD0 || _slotEmpty(sD0)) {
        var pend = null;
        for (var ii = session.items.length - 1; ii >= 0; ii--) { var cand = session.items[ii]; if (cand && !cand._discard && (cand.sources || []).indexOf('scan') >= 0 && !cand.expiry) { pend = cand; break; } }
        if (pend) { pend.expiry = dd; pend.daysLeft = daysUntil(dd, today); pend.overdue = pend.daysLeft != null && pend.daysLeft <= -2; session._echo = false; return session; }
      }
      var sD = _scanSlot(session); sD.frames++; session._echo = false;
      if (!sD.expiry) sD.expiry = dd;
      if (_scanComplete(sD)) _flushScan(session, opts);
      return session;
    }
    return session;
  }

  /* ============================================================
   * 8) 부부 동시 수정 — 같은 품목을 둘 다 고쳤을 때 최신(updatedAt) 우선 + 충돌 기록
   * ============================================================ */
  function mergeConcurrent(local, remote) {
    if (!local) return remote || null;
    if (!remote) return local || null;
    var lAt = Number(local.updatedAt || 0), rAt = Number(remote.updatedAt || 0);
    var win = lAt >= rAt ? local : remote, lose = lAt >= rAt ? remote : local;
    var out = Object.assign({}, lose, win);
    out.conflicts = (Array.isArray(lose.conflicts) ? lose.conflicts : []).slice(0, 5);
    if (JSON.stringify(win) !== JSON.stringify(lose)) out.conflicts.push({ field: 'edited', kept: win.updatedBy || 'latest', dropped: lose.updatedBy || 'older', at: Math.max(lAt, rAt) });
    out.mergedAt = Date.now();
    return out;
  }

  /** 통합 확인표 한 줄 설명 (테스트·UI 공용) */
  function summaryLine(session, opts) {
    opts = opts || {};
    var acts = buildActions(session, opts);
    var n = session.items.filter(function (x) { return !x._discard; }).length;
    var bits = [];
    if (session.receipt) bits.push('🧾 영수증 1장' + (session.receipt.duplicatePayment ? ' (이미 기록됨 — 차단)' : ''));
    bits.push('📦 품목 ' + n + '개');
    if (session.dupes) bits.push('중복 합침 ' + session.dupes + '건');
    if (session.unmatched && session.unmatched.length) bits.push('확인 필요 ' + session.unmatched.length + '건');
    return { line: '🧺 장바구니 — ' + bits.join(' · '), count: acts.length, acts: acts };
  }

  window.WooriMultiBasket = {
    version: VERSION,
    newSession: newSession,
    addItem: addItem,
    addUtterance: addUtterance,
    addReceipt: addReceipt,
    addScanItem: addScanItem,
    addFromLiveScan: addFromLiveScan,
    addFrame: addFrame,
    flushScan: flushScan,
    buildActions: buildActions,
    inferStorage: inferStorage,
    splitClauses: splitClauses,
    parseClause: parseClause,
    normalizeUtterance: normalizeUtterance,
    findItem: findItem,
    splitKnownTokens: splitKnownTokens,
    isKnownItemName: isKnownItemName,
    daysUntil: daysUntil,
    todayIso: todayIso,
    overdueQuestion: overdueQuestion,
    overdueActions: overdueActions,
    isDuplicatePayment: isDuplicatePayment,
    rollbackStockForTx: rollbackStockForTx,
    mergeConcurrent: mergeConcurrent,
    summaryLine: summaryLine,
    itemActionLabel: itemActionLabel,
    normKey: normKey
  };
})();
