/* ============================================================
 * 포켓집사 — 🛡️ v2.0.10 스캔 가드 · 미저장 임시저장 · 영수증 역제안 도우미 (0원 로컬)
 * ------------------------------------------------------------
 *  ① 한글 음절 자연도 / 영숫자 혼합 쓰레기 필터 — '헛색시뜨기표호 le말', '한산소제들은 법대는시점마하' 같은
 *     저품질 OCR 이 정상 상품명·바코드를 덮어쓰지 않게 한다 (#9 · #24 · #29)
 *  ② OCR 실질 인식률 — 외계어 원문에 가짜 '글자 인식 70%' 를 보여 주지 않는다 (#10)
 *  ③ 미저장 스캔 자동 임시저장(localStorage · 24시간 만료) + 재실행 복구 (#25)
 *  ④ 나중에 온 영수증 ↔ 오늘 저장한 냉장·팬트리 상품 매칭 (재고 중복 등록 0 · 지출 1건) (#24)
 *  ⑤ 영수증 여부 3버튼([지금 찍기] · [나중에 다시 묻기] · [없어요]) 상태 보관 (#24)
 * ============================================================ */
(function () {
  'use strict';

  /* ---------- ① 한글 음절 자연도 ---------- */
  // 앱 내부 음식·상품 사전(food-storage-dict.js · korail 바코드팩 · barcode-rules.js)에서 뽑은 상위 420음절
  var COMMON_SYL = '스리이산수가원기트피드커점화과농물세라미제카축아류전정용로품도코타신크문지일인잡마주오사치비조나구상대레면우낵푸단페동서봉시티반바즈고소유에장료자포변블입식다의패어모생프부초플니행파종경빵보영한삼디데량베음청차성안그너키양터하토투천철케본개강국버림매브루르배울중남훼호쿠굿츠김진롯악명더밀재떼통메러간밥네젤엔컵온선해무두획년위공랑석립북노앤캔새랙거냉백빼요방광완킨운야캐담켓릭와린떡태퍼머몬월송등할업충각테워금폰샌글감클빙씨임락맛핀익링콜만추즉쥬넛래말복판슈은당얼딸채렌꽃연특역약건팩렛여들평액핑참달박준콘롤션향편쉬멜실을불맥순회릉심애란민핫처는형병홍육분후솔칠맞내던택뉴저증현누외허킹틱죽망엠교볼골탄설알뚜직발살콤칩층환또콩닐몽앙햄볶묵핸팬싹왕목계속쇼먹황올컬찬곡필색꼬쌀샤능든갈즙밤관껌늘빅꿀풍체찌록게예징닭펀집롱숭릿널즌길벽슬효팅창엄름열덕룡헤덴런뽀까렉랜뜨따탑갤끼흑큐엘짜센츄틴녹항날합즐검걸히옥협탕팝함희팥돌쿨념땅샐착손컨닝벨귤흥';
  var COMMON_SET = {};
  (function () { for (var i = 0; i < COMMON_SYL.length; i++) COMMON_SET[COMMON_SYL.charAt(i)] = 1; })();

  // 2~3글자 일반명사 — 상품명이 아니라 라벨 안내 문구 조각 (예: '포대')
  var GENERIC_SHORT = {};
  ('포대 봉지 박스 세트 용기 묶음 낱개 상품 제품 내용 총량 중량 원산지 유통 소비 기한 제조 까지 영양 성분 정보 주의 보관 방법 섭취 주문 번호 금액 합계 가격 수량 단위 개당 행사 할인 쿠폰 증정 표기 내역 품목 품명 규격 소재 재질 제조원 판매원 반품 교환 문의 안내 참고 기타 선택 가공 식품 품질 신선 냉장 냉동 실온 상온 해동 보관법').split(/\s+/).forEach(function (w) { if (w) GENERIC_SHORT[w] = 1; });

  // 문장 어미·조사로 끝나는 토막 (상품명이 아니라 문장을 잘못 읽은 것)
  var END_PARTICLE_RE = /(?:들은|들을|다는|라는|하며|하면|되고|되어|이다|한다|된다|있다|없다|까지|부터|에서|으로|에게|보다|처럼|만큼|에는|에도|에서도|으론|로는|은|는|을|를|의)$/;
  var UNIT_LATIN_RE = /^(?:ml|l|kg|g|mg|mcg|kcal|cm|mm|m|ea|pk|w|v|mah|gb|tb|hz|x|%|cc)$/i;

  function hangulOf(s) { var o = ''; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); if (c >= 0xAC00 && c <= 0xD7A3) o += s.charAt(i); } return o; }
  function hasCompatJamo(s) { return /[\u3131-\u318E]/.test(String(s || '')); }
  /** 한글 음절이 얼마나 흔한 음절인지 (0~1) */
  function naturalness(name) {
    var h = hangulOf(String(name || ''));
    if (!h) return 1;
    var hit = 0;
    for (var i = 0; i < h.length; i++) if (COMMON_SET[h.charAt(i)]) hit++;
    return hit / h.length;
  }
  /** 라틴 조각이 한글·숫자에 섞여 깨진 경우 ('le말' · '강h' · '70mwO' · 'F4') */
  function mixedLatinGarbage(name) {
    var toks = String(name || '').split(/[\s,;:!?()[\]{}<>"'`~·|/\\+=*&%^$#@]+/).filter(Boolean);
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i];
      if (!/[A-Za-z]/.test(t)) continue;
      var hasH = /[\uAC00-\uD7A3]/.test(t);
      if (hasH) {
        // 한글 + 라틴: 라틴 조각이 전부 단위(ml·kg) 이거나 전부 대문자 약어(CJ·GS)면 정상
        var runs = t.match(/[A-Za-z]+/g) || [];
        for (var r = 0; r < runs.length; r++) {
          var run = runs[r];
          if (UNIT_LATIN_RE.test(run)) continue;
          if (run.length <= 3 && run === run.toUpperCase()) continue;
          return true;
        }
        continue;
      }
      // 라틴·숫자만 있는 토큰: 대문자 약어+숫자(GS25·3M)는 정상, 대소문자 뒤섞임+숫자(70mwO·F4)는 쓰레기
      if (/\d/.test(t) && /[A-Za-z]/.test(t)) {
        var letters = t.replace(/[^A-Za-z]/g, '');
        if (UNIT_LATIN_RE.test(letters)) continue;          // 500ml · 2L · 3kg · 100g
        if (letters === letters.toUpperCase()) continue;    // GS25 · 3M · CJ · A4
        var hasLower = /[a-z]/.test(letters), hasUpper = /[A-Z]/.test(letters);
        if (letters.length <= 2) return true;
        if (hasLower && hasUpper) return true;               // 70mwO
        return true;                                         // 소문자 섞인 숫자 토막(단위 아님)
      }
      // 라틴 소문자만 있는 짧은 조각은 정상 단어로 본다(예: Coca) — 다만 한글과 붙은 조각은 위에서 걸러진다
    }
    return false;
  }
  /* ---------- ①-b 비상품명(가격·중량 숫자만 · 영양성분/주의문/보관문구 · 조사/기호 깨짐) — v2.0.12.1 (#43) ---------- */
  var NUM_UNIT_RE = /\d[\d,]*(?:\.\d+)?\s*(?:kg|g|mg|mcg|ml|mL|ML|l|L|리터|kcal|cal|kj|%|원|개|입|매|포|팩|봉지|봉|병|캔|통|알|정|캡슐|스푼|cm|mm|m|ea|pk|w|v|mah|gb|tb|hz|인분|인|회|구|조각|쪽|줌|컵|티스푼)/i;
  var LABEL_ONLY_RE = /^(?:영양\s*정보|영양\s*성분|1일\s*영양\s*성분(?:\s*기준치)?|영양\s*성분\s*기준치|기준치|나트륨|탄수화물|당류|지방|트랜스\s*지방|포화\s*지방|콜레스테롤|단백질|칼로리|열량|비타민|무기질|식이섬유|주의\s*사항|주의\s*문구|주의|보관\s*방법|보관\s*조건|보관\s*문구|보관법|실온\s*보관|냉장\s*보관|냉동\s*보관|개봉\s*후\s*보관|개봉\s*후|유통\s*기한|소비\s*기한|사용\s*기한|제조\s*일(?:자)?|제조\s*연월일|원재료\s*명?|내용량|제조원|판매원|유통\s*전문\s*판매원|품목\s*보고\s*번호|식품\s*유형|포장\s*재질|반품\s*(?:및\s*)?교환|교환\s*장소|소비자\s*상담\s*실?|고객\s*상담\s*센터?|부정\s*[·.\/]?\s*불량\s*식품|가격|금액|중량|총량|원산지|제조국|수입원|내용물|포장|뚜껑|라벨|제품\s*명|상품\s*명|품명|품목|제품|상품|식품)(?:\s*[:：]?\s*[\d,.%()\-\/~a-zA-Z]+)?$/;
  var PARTICLE_ONLY_RE = /^(?:의|는|은|이|가|을|를|에|에서|으로|로|와|과|도|만|까지|부터|에게|에는|에도|으로는|에서는|이라는|라고|하며|하면|되고|되어|이다|한다|된다|있다|없다|그리고|또는|및)$/;
  /** 가격·중량 숫자만 · 영양성분/주의문/보관문구 · 단일 조사/특수기호 깨짐처럼 '상품명'이 아닌 글자인가 */
  function isNonProductName(name) {
    var raw = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
    if (!raw) return true;
    var compact = raw.replace(/\s+/g, '');
    if (compact.length < 2) return true;                                    // 짧은 1글자 무의미 문자
    if (!/[가-힣A-Za-z]/.test(raw)) return true;                            // 숫자·기호만
    if (/^[^가-힣A-Za-z0-9]+$/.test(raw)) return true;                      // 특수기호 깨짐
    var leftover = raw.replace(NUM_UNIT_RE, ' ').replace(/[\d\s.,:;()\[\]{}\-~+*\/\\|_'"`^#$@!?%&]+/g, '');
    if (!/[가-힣A-Za-z]/.test(leftover)) return true;                       // '1,500원' · '100g' · '3.5%' · '500 kcal' — 가격·중량 숫자만
    if (/^(?:개|입|매|포|팩|봉지?|병|캔|통|알|정|캡슐|스푼|인분|회|구|조각|쪽|줌|컵|리터|그램|키로|킬로|그람)$/.test(leftover)) return true;   // '2개입' 같은 수량 단위 조각
    if (LABEL_ONLY_RE.test(raw)) return true; // 영양성분·주의사항·보관방법 등 라벨 문구
    if (PARTICLE_ONLY_RE.test(compact)) return true;                        // 단일 조사·어미 조각
    return false;
  }
  /** OCR 잡음·외계어 이름인가 (진짜 상품명이면 false) */
  function isGarbageName(name) {
    var raw = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
    if (!raw) return true;
    if (isNonProductName(raw)) return true;                               // v2.0.12.1 (#43) 비상품명 사전 필터
    if (hasCompatJamo(raw)) return true;                                   // 자모 깨짐(ㄱㄴㄷ 조각)
    if (/[^\s]{1,}/.test(raw) && /(.)\1{3,}/.test(raw)) return true;        // 같은 글자 4번↑
    var compact = raw.replace(/\s+/g, '');
    if (compact.length < 2) return true;
    if (compact.length <= 3 && GENERIC_SHORT[compact]) return true;        // '포대' 같은 2~3글자 일반어
    if (mixedLatinGarbage(raw)) return true;                               // 'le말' · '강h' · '70mwO' · 'F4'
    var toks = raw.split(/\s+/).filter(Boolean);
    // 문장 조각(어미·조사)으로 끝나는 토막이 있으면 문장 오인식 ('한산소제들은' · '법대는' · 'YB 특를')
    for (var i = 0; i < toks.length; i++) {
      var tk = toks[i].replace(/[^가-힣A-Za-z0-9]/g, '');
      if (!tk) continue;
      var hk = hangulOf(tk);
      if (hk.length >= 2 && hk.length >= tk.length * 0.6 && END_PARTICLE_RE.test(hk)) return true;
    }
    var h = hangulOf(raw);
    var nat = naturalness(raw);
    if (h.length >= 4 && nat < 0.6) return true;                           // 흔치 않은 음절이 절반 가까이
    if (h.length === 3 && nat < 0.67 && toks.length === 1) return true;
    return false;
  }
  /** 상품명으로 쓸 수 있게 정리 — 쓰레기면 '' (바코드·음성·직접수정은 호출자가 보호) */
  function cleanName(name) {
    var s = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    return isGarbageName(s) ? '' : s;
  }

  /* ---------- ② OCR 실질 인식률 (가짜 70% 금지) ---------- */
  function tokenQuality(tok) {
    var t = String(tok || '').replace(/^[^\uAC00-\uD7A3A-Za-z0-9]+|[^\uAC00-\uD7A3A-Za-z0-9]+$/g, '');
    if (!t) return null;
    if (!/[가-힣A-Za-z]/.test(t)) return null;                             // 숫자·기호만 → 평가 대상 아님
    if (hasCompatJamo(t)) return 0;
    if (/[\uAC00-\uD7A3]/.test(t)) {
      var n = naturalness(t);
      var q = n * n;
      if (mixedLatinGarbage(t)) q = Math.min(q, 0.12);
      var hk = hangulOf(t);
      if (hk.length >= 2 && END_PARTICLE_RE.test(hk) && t.length <= 12) q = Math.min(q, 0.4);   // 조사로 끝나는 토막
      if (t.length === 1) q = Math.min(q, 0.3);
      return q;
    }
    // 라틴만: 정상 단어·약어는 인정, 대소문자 뒤섞임+숫자는 쓰레기
    if (mixedLatinGarbage(t)) return 0.15;
    if (t.length <= 2) return 0.2;
    return 0.6;
  }
  /** 글자 인식 품질 0~1 (음절 자연도 기반) */
  function textQuality(text) {
    var toks = String(text || '').split(/[\s|]+/).filter(Boolean);
    var sum = 0, n = 0;
    for (var i = 0; i < toks.length; i++) { var q = tokenQuality(toks[i]); if (q == null) continue; sum += q; n++; }
    if (!n) return 0;
    return sum / n;
  }
  /** 표시용 실질 인식률 — OCR 원신뢰도 × 글자 품질. 품질이 나쁘면 크게 깎아 정직하게 보여 준다 */
  function effectiveOcrConfidence(conf, text) {
    var c = Math.max(0, Math.min(100, Math.round(Number(conf) || 0)));
    var q = textQuality(text);
    if (!c) return { rate: 0, quality: q, garbled: false, raw: c };
    if (q >= 0.7) return { rate: c, quality: q, garbled: false, raw: c };
    var eff = Math.max(5, Math.round(c * (0.3 + 0.7 * q)));
    return { rate: Math.min(eff, c), quality: q, garbled: q < 0.55, raw: c };
  }

  /* ---------- ④ 나중에 온 영수증 ↔ 오늘 저장한 상품 매칭 ---------- */
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function normLoose(s) {
    return String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\d+(?:\.\d+)?\s*(?:kg|g|ml|l|리터|개입|개|팩|봉지|봉|병|통|캔|입|매|알)/gi, ' ').replace(/[^0-9a-z가-힣]/g, '');
  }
  function similarProductName(a, b) {
    var na = normLoose(a), nb = normLoose(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    var long = na.length >= nb.length ? na : nb, short = na.length >= nb.length ? nb : na;
    if (long.indexOf(short) >= 0 && (short.length >= 3 || short.length / long.length >= 0.55)) return true;
    try {
      var PS = window.WooriProductSense;
      if (PS && typeof PS.jamoSim === 'function') { var j = PS.jamoSim(na, nb); if (j >= 0.72) return true; }
    } catch (e) {}
    return false;
  }
  /** 오늘 저장된 냉장·팬트리·약 재고 목록 (addedAt/lastAt 이 오늘인 것 우선) */
  function todayStockRecords() {
    var out = [];
    var today = todayIso();
    var t0 = new Date(today + 'T00:00:00').getTime();
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k) continue;
        if (k.indexOf('custom_') !== 0 && k.indexOf('item_') !== 0 && k.indexOf('pantry_item_') !== 0 && k.indexOf('med_item_') !== 0) continue;
        var o = null; try { o = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e0) { continue; }
        if (!o || !o.name || o.deleted || o.status === 'consumed' || o.status === 'discarded' || o.status === 'cleared') continue;
        var at = Number(o.addedAt || o.lastAt || 0);
        var isToday = at ? (at >= t0) : (/실시간\s*스캔|바코드\s*🏷️|📹/.test(String(o.note || '')) || String(o.expiry || '') === '');
        out.push({ key: k, name: String(o.name), barcode: String(o.barcode || ''), at: at, isToday: isToday, today: today });
      }
    } catch (e) {}
    return out;
  }
  /** 영수증 품목(이름·바코드)이 오늘 이미 저장한 재고와 같은 상품인지 */
  function matchTodayStock(name, barcode) {
    var recs = todayStockRecords();
    var code = String(barcode || '').replace(/\D/g, '');
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (!r.isToday) continue;
      if (code && r.barcode && String(r.barcode).replace(/\D/g, '') === code) return r;
      if (name && similarProductName(name, r.name)) return r;
    }
    return null;
  }

  /* ---------- ⑤ 영수증 여부 3버튼 상태 + ③ 미저장 임시저장 ---------- */
  var DRAFT_KEY = 'pjs_scan_draft_v1';
  var ASK_KEY = 'pjs_receipt_ask_v210';
  var DRAFT_TTL = 24 * 3600 * 1000;

  function askGet() { try { return String(localStorage.getItem(ASK_KEY) || ''); } catch (e) { return ''; } }
  function askSet(v) { try { if (v) localStorage.setItem(ASK_KEY, String(v)); else localStorage.removeItem(ASK_KEY); } catch (e) {} return v || ''; }

  function draftReadRaw() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { return null; } }
  /** 24시간 지난 임시저장은 자동 만료·삭제 */
  function draftLoad() {
    var d = draftReadRaw();
    if (!d || !Array.isArray(d.items) || !d.items.length) return null;
    if (Date.now() - (Number(d.savedAt) || 0) > DRAFT_TTL) { try { localStorage.removeItem(DRAFT_KEY); } catch (e) {} return null; }
    return d;
  }
  /** 상태(actions)에서 임시저장용 미저장 상품 스냅샷을 만든다 (썸네일은 작게 1장만) */
  function snapshotActions(actions, extra) {
    var items = [];
    var thumb = (extra && extra.thumb) ? String(extra.thumb).slice(0, 20000) : '';
    (actions || []).forEach(function (a) {
      if (!a || !a.data) return;
      if (['fridge_item', 'pantry_item', 'med_item', 'tx'].indexOf(a.kind) < 0) return;
      var d = a.data;
      if (a.kind !== 'tx' && d.photo && /^data:image\//.test(String(d.photo)) && !thumb) thumb = String(d.photo).slice(0, 20000);
      var copy = {};
      ['name', 'title', 'barcode', 'expiry', 'qty', 'zone', 'loc', 'note', 'amount', 'date', 'category', 'method', 'who', 'owner', 'price', 'cat', 'times', 'days'].forEach(function (k) { if (d[k] !== undefined) copy[k] = d[k]; });
      items.push({ kind: a.kind, tab: a.tab || '', title: a.title || d.name || d.title || '', data: copy, checked: a._include !== false });
    });
    var payload = { savedAt: Date.now(), items: items, thumb: thumb, ask: (extra && extra.ask) || askGet() || '', receiptItems: (extra && extra.receiptItems) || [] };
    if (extra && extra.title) payload.title = String(extra.title).slice(0, 80);
    return payload;
  }
  /** 임시저장 쓰기 (용량 초과 시 썸네일 빼고 재시도) */
  function draftWrite(payload) {
    if (!payload || !Array.isArray(payload.items) || !payload.items.length) return false;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(payload)); return true; }
    catch (e) {
      try { payload.thumb = ''; localStorage.setItem(DRAFT_KEY, JSON.stringify(payload)); return true; } catch (e2) { return false; }
    }
  }
  /** 현재 화면(actions)을 임시저장 (자동 저장 경로) */
  function draftSaveActions(actions, extra) {
    var p = snapshotActions(actions, extra);
    if (!p.items.length) return false;
    return draftWrite(p);
  }
  function draftClear() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) {} }
  function draftCount() { var d = draftLoad(); return d ? d.items.length : 0; }

  /* ============================================================
   * 🧾 v2.0.11 (#32) — 영수증 선등록 금액 매칭 + 단골 칩 이름 정제
   *   · 오늘 등록한 영수증(결제 합계·품목 줄·금액)만 저장한다 — 가격은 절대 바코드에 고정하지 않는다
   *   · 상품 사진/이름을 영수증 품목 줄과 브랜드·키워드·자모 유사도로 매칭: 확실(≥0.8)만 자동, 애매하면 추측 금지 → 1탭 후보 고르기
   * ============================================================ */
  var TODAY_RECEIPT_KEY = 'pjs_today_receipt_v1';
  function todayReceiptSet(rec) {
    try {
      if (!rec || !Array.isArray(rec.items)) return null;
      var out = {
        date: String(rec.date || todayIso()), at: Date.now(), merchant: String(rec.merchant || ''),
        total: Math.max(0, Math.round(Number(rec.total) || 0)),
        items: rec.items.map(function (it) {
          return { name: String((it && it.name) || '').replace(/\s+/g, ' ').trim(), qty: Math.max(1, Math.floor(Number(it && it.qty) || 1)), amount: Math.max(0, Math.round(Number(it && (it.amount != null ? it.amount : it.price)) || 0)) };
        }).filter(function (it) { return it.name; })
      };
      try { localStorage.setItem(TODAY_RECEIPT_KEY, JSON.stringify(out)); } catch (e0) {}
      return out;
    } catch (e) { return null; }
  }
  function todayReceiptGet() {
    try {
      var r = JSON.parse(localStorage.getItem(TODAY_RECEIPT_KEY) || 'null');
      if (!r || !r.items || !r.items.length) return null;
      if (String(r.date || '') !== todayIso()) return null;
      return r;
    } catch (e) { return null; }
  }
  function todayReceiptClear() { try { localStorage.removeItem(TODAY_RECEIPT_KEY); } catch (e) {} }
  function receiptNorm(s) { return String(s || '').toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, ''); }
  function receiptLineScore(name, itName) {
    var a = receiptNorm(name), b = receiptNorm(itName);
    if (!a || !b || b.length < 2) return 0;
    if (a === b) return 1;
    var ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    var best = 0;
    // 1) 영수증 품목 토막(브랜드·키워드)이 말한 이름에 통째로 들어 있음 — 예: "콕콕 치즈볶이" ⊃ "치즈볶이"
    var bt = String(itName || '').split(/[^0-9A-Za-z가-힣]+/).map(receiptNorm).filter(function (t) { return t.length >= 2; });
    for (var i = 0; i < bt.length; i++) {
      if (bt[i] === a) best = Math.max(best, 0.92);
      else if (a.indexOf(bt[i]) >= 0) best = Math.max(best, ratio >= 0.5 ? 0.86 : 0.66);
    }
    // 2) 포함 관계 — 짧은 말("치즈")이 긴 품목명("콕!콕!콕! 치즈볶이")에 들어 있으면 애매(0.68)로만
    if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) best = Math.max(best, ratio >= 0.6 ? 0.9 : 0.68);
    // 3) 자모 유사도 — 길이 차가 너무 크면(짧은 말 vs 긴 품목명) 확실(≥0.8)로 치지 않는다
    try {
      if (window.WooriProductSense && typeof WooriProductSense.jamoSim === 'function') {
        var j = Number(WooriProductSense.jamoSim(name, itName)) || 0;
        if (ratio >= 0.5) best = Math.max(best, j);
        else if (j >= 0.6) best = Math.max(best, Math.min(0.7, j));
      }
    } catch (e) {}
    return best;
  }
  /** 오늘 영수증 품목 줄과 상품명 매칭 — 확실(≥0.8) 1줄 / 애매(0.45~0.8) 후보(추측 금지·1탭 선택) / 없음 */
  function matchReceiptLine(name, rec) {
    rec = rec || todayReceiptGet();
    if (!rec || !rec.items || !rec.items.length) return { status: 'none', rec: null, line: null, candidates: [] };
    var scored = rec.items.map(function (it) { return { line: it, score: receiptLineScore(name, it.name) }; }).filter(function (x) { return x.score >= 0.3; }).sort(function (a, b) { return b.score - a.score; });
    if (scored.length && scored[0].score >= 0.8) return { status: 'match', rec: rec, line: scored[0].line, candidates: scored.slice(0, 4).map(function (x) { return x.line; }) };
    if (scored.length && scored[0].score >= 0.45) return { status: 'ambiguous', rec: rec, line: null, candidates: scored.slice(0, 4).map(function (x) { return x.line; }) };
    return { status: 'none', rec: rec, line: null, candidates: [] };
  }
  /** 단골 3칩 이름 정제 — 알림 원문 찌꺼기("LG구독(6*2* 누적금액", "원준(신한라이프생명보험(주))") 제거 */
  function cleanMerchantTitle(raw) {
    var t = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    t = t.replace(/\s*(누적\s*금액|사용\s*금액|승인\s*금액|결제\s*금액|카드\s*승인|승인\s*완료|결제\s*완료)\s*/g, ' ');
    t = t.replace(/\d+\s*\*\s*\d+\s*\*?/g, ' ');
    t = t.replace(/\(\s*주\s*\)|㈜/g, '').replace(/주식회사/g, '');
    // 짝 없는 여는 괄호 이후(예: "(6*2* 누적금액")는 버린다
    var op = t.indexOf('(');
    if (op >= 0 && t.indexOf(')', op) < 0) t = t.slice(0, op);
    // person(company) 형태 → 보험·카드·은행 회사명만
    var pm = /^([가-힣]{2,5})\s*\(([^()]{2,30})\)$/.exec(t.trim());
    if (pm && /(생명|화재|보험|카드|은행|증권|캐피탈|저축)/.test(pm[2])) t = pm[2];
    t = t.replace(/\(\s*\)/g, '').replace(/\)/g, function (m, idx, str) { return str.indexOf('(') >= 0 ? m : ''; }).replace(/\s*\(\s*$/g, '');
    if (t.indexOf('(') >= 0 && t.indexOf(')') < 0) t = t.slice(0, t.indexOf('('));
    t = t.replace(/\s{2,}/g, ' ').trim();
    if (t.length > 24) t = t.slice(0, 24).trim();
    return t || String(raw == null ? '' : raw).trim().slice(0, 24);
  }

  window.WooriScanGuard = {
    version: '2.0.11',
    COMMON_SYL: COMMON_SYL,
    naturalness: naturalness,
    mixedLatinGarbage: mixedLatinGarbage,
    isGarbageName: isGarbageName,
    isNonProductName: isNonProductName,
    cleanName: cleanName,
    textQuality: textQuality,
    effectiveOcrConfidence: effectiveOcrConfidence,
    similarProductName: similarProductName,
    todayStockRecords: todayStockRecords,
    matchTodayStock: matchTodayStock,
    todayIso: todayIso,
    askGet: askGet, askSet: askSet,
    draftLoad: draftLoad, draftSaveActions: draftSaveActions, draftWrite: draftWrite, draftClear: draftClear, draftCount: draftCount,
    snapshotActions: snapshotActions,
    todayReceiptSet: todayReceiptSet, todayReceiptGet: todayReceiptGet, todayReceiptClear: todayReceiptClear,
    matchReceiptLine: matchReceiptLine, receiptLineScore: receiptLineScore, cleanMerchantTitle: cleanMerchantTitle,
    TODAY_RECEIPT_KEY: TODAY_RECEIPT_KEY,
    DRAFT_KEY: DRAFT_KEY, DRAFT_TTL: DRAFT_TTL, ASK_KEY: ASK_KEY
  };
})();
