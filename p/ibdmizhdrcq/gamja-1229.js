/* ============================================================
 * 포켓집사 — 🐱 감자 플러스 (2026-12-29 일괄 업데이트 · 0원 로컬)
 * ------------------------------------------------------------
 * · 말투·발음 오타 보정 / 금액·날짜 생략 보정 / 끝말 미완료 가드
 * · 3중 복합 명령 + 중간 번복 / 직전 대화 기억(금액·카드·재고·약)
 * · 냉장고: 묶음 수량, 개봉·남음 먼저 확인, 임시 유통기한(expiryEstimated),
 *          소비기한 문구 분리, 버린 식재료 리포트
 * · 돈 흐름: 페이 부족 감지·페이 관리 ON/OFF, 카드 끝4자리 구분,
 *          취소·환불 원복, 거래 성격(tx_nature) 4분류, 카드대금 정산 분리,
 *          할부 실적 분리, 대출 원금/이자 분리, 기프티콘 실결제·액면가 분리
 * · 자산: 말로 매수·매도(평단 자동), 계좌별 배당(세후/비과세), 자동 적립식·
 *        예수금 부족 경보, 배당 재투자, 총액 모드, ±40% 이상치 브레이크
 * · 🎟️ 기프티콘 지갑, 7일 안심 휴지통, '왜?' 납득 설명, 오늘 딱 1줄 인사
 * · 큰 글씨 모드, 밤 조용함, 사용자 유형별 세무, 통합 검색, CSV, 마무리
 * ============================================================ */
(function () {
  'use strict';
  var LS = window.localStorage;
  var K_TRASH = 'pjs_trash_v1';
  var K_GIFT = 'gifticon_v1';
  var K_EXPLAIN = 'pjs_explain_v1';
  var K_DEFER = 'pjs_deferred_v1';
  var K_BIGFONT = 'pjs_bigfont_v1';
  var K_TRASH_OFFER = 'pjs_trash_offer_v1';

  function g(k, d) { try { var v = LS.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function gj(k, d) { try { var v = JSON.parse(LS.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function sj(k, v) { try { LS.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function ss(k, v) { try { LS.setItem(k, String(v)); } catch (e) {} }
  function p2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function isoOf(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function todayIso() { return isoOf(new Date()); }
  function addIso(iso, days) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); var d = m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : new Date(); d.setDate(d.getDate() + days); return isoOf(d); }
  function diffDays(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return null; var d = new Date(+m[1], +m[2] - 1, +m[3], 12); var t = new Date(); t.setHours(12, 0, 0, 0); return Math.round((d - t) / 86400000); }
  function fmt(n) { try { return Math.round(Number(n) || 0).toLocaleString('ko-KR'); } catch (e) { return String(Math.round(Number(n) || 0)); } }
  function won(n) { return fmt(n) + '원'; }
  function normKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, ''); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function people() { var a = gj('people_names', []); if (!Array.isArray(a)) a = []; return a.length ? a : ['나']; }
  function readPrefix(prefix) { var out = []; for (var i = 0; i < LS.length; i++) { var k = LS.key(i); if (k && k.indexOf(prefix) === 0) { var o = gj(k, null); if (o != null) out.push({ key: k, obj: o }); } } return out; }
  function loadTx() { return readPrefix('tx_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && !o.deleted; }); }
  function loadFridge() { return readPrefix('custom_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.id && o.name && !o.deleted; }); }
  function loadPantry() { return readPrefix('pantry_item_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name && !o.deleted; }); }
  function loadMed() { return readPrefix('med_item_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name; }); }
  function loadWallets() { return readPrefix('pay_wallet_').map(function (e) { return e; }).filter(function (x) { return x.obj && x.obj.name && !x.obj.deleted; }); }
  function loadCards() { try { return (window.WooriCardTargets && WooriCardTargets.list) ? WooriCardTargets.list() : []; } catch (e) { return []; } }
  function loadGifts() { var a = gj(K_GIFT, []); return Array.isArray(a) ? a : []; }
  function saveGifts(a) { sj(K_GIFT, a); }
  function loadTrash() { var a = gj(K_TRASH, []); return Array.isArray(a) ? a : []; }
  function saveTrash(a) { sj(K_TRASH, a); }
  function lastExplain() { return gj(K_EXPLAIN, null); }
  function saveExplain(o) { try { sj(K_EXPLAIN, { title: o.title || '', lines: (o.lines || []).slice(0, 8), at: Date.now() }); } catch (e) {} }
  function getLastCtx() { return gj('gamja_last_ctx_v1', null); }
  function setLastCtx(o) { if (!o) return; o.at = Date.now(); sj('gamja_last_ctx_v1', o); }
  function findTxById(id) { if (!id) return null; return gj(id, null); }
  function saveTxObj(t) { if (!t || !t.id) return; sj(t.id, t); }
  function nowTime() { var d = new Date(); return p2(d.getHours()) + ':' + p2(d.getMinutes()); }

  /* ============================================================
   * 1) 말투·발음 오타 · 금액 생략 · 상대 날짜 전처리
   * ============================================================ */
  var TYPO_RULES = [
    [/((?:내|제|우리)\s*)목(?=\s*\d|\s*(?:만|원|돈|빼|만\s*내))/, '$1몫'],
    [/몫시|목시|묵시/g, '몫'],
    [/두루마이|두루말이/g, '두루마리'],
    [/구운\s*난|군란/g, '구운란'],
    [/더\s*폴릭|더폴리|더\s*폴리/g, '더폴릭'],
    [/페이\s*(?:뭐니|머니|머리|모니)/g, '페이머니'],
    [/터치페이/g, '더치페이'],
    [/엠빵|엔\s*빵|엔빵/g, 'N빵'],
    [/너\s*똥(?=\s*(?:카드|통장|계좌|거|걸|결제))/, '원래 넣던'],
    [/(매달|매주|매월|자동)\s*밥(?=\s*(?:으로|결제|반복|등록))/, '$1 반복'],
    [/정상(?=\s*(?:해|하면|처리|했|하자|할게|해서|으로|이\s*돼|해야|완료|내역|영수증|서|하러))/, '정산'],
    [/실정(?=\s*(?:이|은|을|에|만|채우|채웠|알려|얼마|어때|확인|보여|채워|달성|목표|남았|몇|어디|나왔|을\s*채))/g, '실적'],
    [/담\s*주(?=\s*[월화수목금토일])/, '다음 주'],
    [/낼모레/g, '모레'],
    [/그끄저께|그끄제|그끄저게/g, '3일 전'],
    [/이따\s*저녁/g, '오늘 저녁'],
    [/지난\s*달\s*말|지난달\s*말/g, '지난달 마지막날'],
    [/스벅(?=\s*\d|\s*\S*\s*\d|\s*아메|\s*라떼|\s*돌체|\s*카페|\s*에서|\s*$)/g, '스타벅스'],
    // 📱 앱 사용법 줄임말·오타 — 뜻을 다른 기능으로 바꾸지 않고 표기만 정리한다 (자비스 감자 Q&A·가계부·냉장고 전체 공통)
    [/성적서|성적\s*공유/g, '성적표 공유'],
    [/위젯트|윅젯|위잿/g, '위젯'],
    [/알림자동|알림\s*자동기입|자동기입/g, '알림 자동 기입'],
    [/페이관리/g, '페이 관리'],
    [/큰글씨|큰글자|글씨\s*크게|글자\s*크게/g, '큰 글씨 크게'],
    [/초대코드/g, '초대 코드'],
    [/공용방|공유방/g, '공용방 공유'],
    [/펜트리/g, '팬트리'],
    [/연말\s*정산/g, '연말정산'],
    [/앱잠금/g, '앱 잠금'],
    [/퀵바/g, '퀵 바'],
    [/통합검색/g, '통합 검색'],
    [/캘린더/g, '달력'],
    [/영수증찍/g, '영수증 찍'],
    [/상단바\s*감자/g, '상단바 감자']
  ];

  function parseKoNum(s) {
    var dg = { '영': 0, '공': 0, '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 };
    var un = { '십': 10, '백': 100, '천': 1000, '만': 10000, '억': 100000000 };
    var total = 0, sec = 0, num = 0, has = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (dg[ch] != null) { num = num * 10 + dg[ch]; has = true; }
      else if (un[ch]) {
        has = true;
        if (un[ch] >= 10000) { sec = (sec + num) * un[ch]; total += sec; sec = 0; num = 0; }
        else { if (num === 0) num = 1; sec += num * un[ch]; num = 0; }
      }
    }
    return has ? (total + sec + num) : 0;
  }
  function expandShorthandAmounts(t) {
    // 월세 60 → 월세 60만원 · 커피 45 → 커피 4,500원
    t = t.replace(/(월세|관리비|통신비|보험료|구독료|학원비|자동이체|적금|청약|월급|용돈)\s*(\d{1,3})(?![\d,.]|\s*(?:만|천|원|개|일|%|년|월|번|회))/g, function (m, w, n) {
      var v = Number(n); if (v < 10) return m; return w + ' ' + (v * 10000) + '원';
    });
    t = t.replace(/(커피|아아|아메리카노|라떼|스벅|스타벅스|편의점|김밥|국밥|빵)\s*(\d{1,2})(?![\d,.]|\s*(?:만|천|원|개|일|%|잔|명|인|번|회))/g, function (m, w, n) {
      var v = Number(n); if (v < 1) return m; return w + ' ' + (v < 10 ? v * 1000 : v * 100) + '원';
    });
    t = t.replace(/(버스|지하철|택시)\s*(\d{1,3})(?![\d,.]|\s*(?:만|천|원|개|일|%|잔|명|인|번|회))/g, function (m, w, n) { var v = Number(n); if (v < 1) return m; return w + ' ' + (v < 10 ? v * 1000 : v * 100) + '원'; });
    t = t.replace(/(\d[\d,]*)\s*(만|천|백)(?!\s*(?:원|만|개|명|인|번|회|가지|개월|년|일|시간|분|초|미터|km|그램|g|리터|ml|%|원권))/g, function (m, num, unit) {
      return num + unit + '원';
    });
    // 한글 금액(이만오천)에 단위가 없어도 금액 문맥이면 원을 붙인다
    t = t.replace(/(?<![0-9])([영공일이삼사오육칠팔구십백천만억]{2,})(?=\s*원|\s|$)/g, function (m) {
      if (!/[만천백십]/.test(m)) return m;
      var v = parseKoNum(m);
      if (!(v > 0)) return m;
      return v + '원';
    });
    return t;
  }
  /* ------------------------------------------------------------
   * 🩹 2026-12-30 — 모바일 자판 겹받침·자모 분리·인접키·한영 실수 복원
   *   · 잌ㅅ게끔→있게끔, 햌ㅅ잖아→했잖아, 연슺→연습, 방젖→방법, 보헌→보험,
   *     랔ㅅ→맸, 읔→은, 끠→끼, 문지→먼지, 해여해→해야 해, 걍→그냥, 어색헐까→어색할까
   *   · 두벌식 한영키 실수(dusrn→연구) — 영문 토큰이 한글 음절로 100% 조합되면 복원
   * ------------------------------------------------------------ */
  function jamoRecompose(ch, newJong) {
    var c = ch.charCodeAt(0) - 0xAC00;
    if (c < 0 || c > 11171) return ch;
    var cho = Math.floor(c / 588), jung = Math.floor((c % 588) / 28);
    return String.fromCharCode(0xAC00 + cho * 588 + jung * 28 + newJong);
  }
  function jamoInfo(ch) {
    var c = ch.charCodeAt(0) - 0xAC00;
    if (c < 0 || c > 11171) return null;
    return { cho: Math.floor(c / 588), jung: Math.floor((c % 588) / 28), jong: c % 28 };
  }
  function fixJamoSplit(t) {
    var out = '';
    for (var i = 0; i < t.length; i++) {
      var ch = t[i];
      var nxt = t[i + 1];
      // 받침 ㅋ(24) 뒤에 따로 떨어진 'ㅅ' → 받침 ㅆ(20)으로 합친다: 잌ㅅ→있, 햌ㅅ→했, 랔ㅅ→맸
      if (nxt === 'ㅅ') {
        var ji = jamoInfo(ch);
        if (ji && ji.jong === 24) { out += jamoRecompose(ch, 20); i++; continue; }
      }
      // 받침 ㅈ(22)으로 끝나는 잘못된 겹받침 → ㅂ(17): 슺→습
      var jj = jamoInfo(ch);
      if (jj && jj.jong === 22 && jj.jung === 18 && jj.cho === 9) { out += jamoRecompose(ch, 17); continue; }
      out += ch;
    }
    return out;
  }
  // 두벌식 영문자판 → 한글 자모 (초성 0=ㄱ 1=ㄲ 2=ㄴ 3=ㄷ 4=ㄸ 5=ㄹ 6=ㅁ 7=ㅂ 8=ㅃ 9=ㅅ 10=ㅆ 11=ㅇ 12=ㅈ 13=ㅉ 14=ㅊ 15=ㅋ 16=ㅌ 17=ㅍ 18=ㅎ
  // 중성 0=ㅏ 1=ㅐ 2=ㅑ 3=ㅒ 4=ㅓ 5=ㅔ 6=ㅕ 7=ㅖ 8=ㅗ 9=ㅘ 10=ㅙ 11=ㅚ 12=ㅛ 13=ㅜ 14=ㅝ 15=ㅞ 16=ㅟ 17=ㅠ 18=ㅡ 19=ㅢ 20=ㅣ)
  var Q2K = {
    q: ['c', 7], w: ['c', 12], e: ['c', 3], r: ['c', 0], t: ['c', 9], y: ['v', 12], u: ['v', 6], i: ['v', 2], o: ['v', 1], p: ['v', 5],
    a: ['c', 6], s: ['c', 2], d: ['c', 11], f: ['c', 5], g: ['c', 18], h: ['v', 8], j: ['v', 4], k: ['v', 0], l: ['v', 20],
    z: ['c', 15], x: ['c', 16], c: ['c', 14], v: ['c', 17], b: ['v', 17], n: ['v', 13], m: ['v', 18]
  };
  var Q_FIN = { q: 17, w: 22, e: 7, r: 1, t: 19, a: 16, s: 4, d: 21, f: 8, g: 27, z: 24, x: 25, c: 23, v: 26 };
  function koFromQwertyWord(w) {
    // greedy: 초성+중성(+종성) 음절 조합. 조합 불가 문자가 남으면 null (영어 단어 오변환 방지)
    var wl = String(w || '').toLowerCase();
    if (!/^[a-z]{3,14}$/.test(wl)) return null;
    var out = '', i = 0;
    while (i < wl.length) {
      var a = Q2K[wl[i]];
      if (!a || a[0] !== 'c') return null;
      var b = wl[i + 1] ? Q2K[wl[i + 1]] : null;
      if (!b || b[0] !== 'v') return null;
      var cho = a[1], jung = b[1], jong = 0;
      i += 2;
      // 다음 글자가 자음이고 그 자리에서 음절을 시작할 수 없으면(한글 종성) 종성으로
      if (i < wl.length) {
        var c1 = Q2K[wl[i]];
        var after = wl[i + 1] ? Q2K[wl[i + 1]] : null;
        if (c1 && c1[0] === 'c' && !(after && after[0] === 'v') && Q_FIN[wl[i]] != null) { jong = Q_FIN[wl[i]]; i++; }
      }
      out += String.fromCharCode(0xAC00 + cho * 588 + jung * 28 + jong);
    }
    return out || null;
  }
  var HANGUL_KEYWORD_LIKE = /(연구|연습|가계부|냉장고|보험|통장|결제|카드|병원|약국|영수증|커피|점심|저녁|아침|월세|관리비|가스|전기|휴대폰|구독|여행|생일|생신|선물|치킨|마트|편의점|택시|버스|지하철|주유|세탁|세제|휴지|우유|계란|두부|사과|바나나|김치|짜장|탕수육|치과|안과|수술|입원|사고|보장|실손|연말정산|세금|환급|월급|알바|배당|적금|예금|자산|주식|코인|비상금|취미|쇼핑|목표|달력|순서|사용법|오늘|어제|내일|이번|지난|다음|삼만|오천|만원)/;
  function fixHangulKeyMistake(t) {
    return t.replace(/[a-zA-Z]{3,14}/g, function (w) {
      var ko = koFromQwertyWord(w);
      if (ko && HANGUL_KEYWORD_LIKE.test(ko)) return ko;
      return w;
    });
  }
  var EXTRA_TYPO_RULES = [
    [/방젖/g, '방법'],
    [/보헌(?!\s*사)/g, '보험'],
    [/어색헐까|어색헐게|어색헐|헐까/g, function (m) { return m.replace('헐', '할'); }],
    [/헐꺼|헐거|헐\s*거/g, '할 거'],
    [/끠/g, '끼'],
    [/문지/g, '먼지'],
    [/해여해|해여\s*해/g, '해야 해'],
    [/해여(?=\s|$|\.|,)/g, '해야'],
    [/걍(?=[가-힣])/g, '그냥 '],
    [/걍/g, '그냥'],
    [/(^|\s)낼(?=\s|$|,|\.)/g, '$1내일'],
    [/담주(?=\s|$|[가-힣])/g, '다음 주'], [/낼모레/g, '모레'],
    [/(^|\s)울\s*(엄마|아빠|가족|집)/g, '$1우리 $2'],
    [/읔/g, '은'],
    [/핮습맠/g, '학습만'], [/핮습/g, '학습'],
    [/ㅋ스일/g, '쓰일'], [/쓰일수(?=\s*(?:있|없|있게|있어|없게))/g, '쓰일 수 '],
    [/잌ㅅ/g, '있'], [/햌ㅅ/g, '했'], [/랔ㅅ/g, '맸'],
    [/연슺/g, '연습'], [/슺(?=\s|$|[가-힣])/g, '습'],
    // ㅐ/ㅔ 모음 오타 (자주 틀리는 것만 안전하게)
    [/매세지|메시지/g, '메시지'], [/케쉬백|캐쉬백/g, '캐시백'], [/행운\s*번호|행운\s*번호/g, '행운번호'],
    [/(^|\s)매(?=\s*일|일\s*(?:아침|저녁|밤|복용|알림))/g, '$1매'],
    [/계좌\s*잔엑/g, '계좌 잔액'], [/잔엑/g, '잔액'], [/잘엑/g, '잔액'],
    // ㅓ/ㅕ 모음 오타
    [/벌써|벌서/g, '벌써'], [/적립\s*금액|적립\s*금엑/g, '적립 금액'],
    [/퍼센트|프로(?=\s|$)/g, '프로'], [/어떻해|어떡해|어쩌카/g, '어떡해']
  ];
  /* ============================================================
   * 🧠 일반 원칙 오타 복원 엔진 (2026-12-30) — 단어 테이블이 아니라
   *    한글 자모 분해/재조합 + 두벌식 자판 인접 거리 + 모음 유사도 + 앱 도메인 어휘 매칭
   *    → 처음 보는 오타도 구조적으로 복원한다.
   * ============================================================ */
  var _CHO_S = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  var _JUNG_S = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  var _JONG_S = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  var _KEYPOS = (function () {
    var rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'], pos = {};
    rows.forEach(function (row, r) { for (var i = 0; i < row.length; i++) pos[row[i]] = [r, i + (r === 1 ? 0.3 : (r === 2 ? 0.6 : 0))]; });
    return pos;
  })();
  var _JAMO_KEY = (function () {
    var m = {};
    Object.keys(Q2K).forEach(function (k) { var a = Q2K[k]; m[a[0] === 'c' ? _CHO_S[a[1]] : _JUNG_S[a[1]]] = k; });
    for (var k in Q_FIN) { var j = _JONG_S[Q_FIN[k]]; if (j && !m[j]) m[j] = k; }
    return m;
  })();
  var _VOWEL_SIM = { 'ㅐ': 'ㅔ', 'ㅔ': 'ㅐ', 'ㅒ': 'ㅖ', 'ㅖ': 'ㅒ', 'ㅓ': 'ㅕ', 'ㅕ': 'ㅓ', 'ㅏ': 'ㅑ', 'ㅑ': 'ㅏ', 'ㅗ': 'ㅛ', 'ㅛ': 'ㅗ', 'ㅜ': 'ㅠ', 'ㅠ': 'ㅜ', 'ㅡ': 'ㅓ', 'ㅓ': 'ㅡ' };
  function jamoDistCost(a, b) {
    if (a === b) return 0;
    var ka = _JAMO_KEY[a], kb = _JAMO_KEY[b];
    if (ka && kb && _KEYPOS[ka] && _KEYPOS[kb]) { var pa = _KEYPOS[ka], pb = _KEYPOS[kb]; var dy = Math.abs(pa[0] - pb[0]), dx = Math.abs(pa[1] - pb[1]); if (dy <= 1 && dx <= 1.5) return 0.45; }
    if (_VOWEL_SIM[a] === b) return 0.5;
    return 1;
  }
  function decomposeJamo(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch === ' ') continue;
      var ji = jamoInfo(ch);
      if (ji) {
        out.push(_CHO_S[ji.cho], _JUNG_S[ji.jung]);
        if (ji.jong) { var fs = _JONG_S[ji.jong]; for (var j = 0; j < fs.length; j++) out.push(fs[j]); }
      } else if (_CHO_S.indexOf(ch) >= 0 || _JUNG_S.indexOf(ch) >= 0 || /[ㄱ-ㅣ]/.test(ch)) out.push(ch);
      else if (/[a-zA-Z0-9]/.test(ch)) out.push(ch.toLowerCase());
    }
    return out;
  }
  function jamoEditDist(A, B) {
    var n = A.length, m = B.length; if (!n) return m; if (!m) return n;
    var prev = new Array(m + 1), cur = new Array(m + 1);
    for (var j = 0; j <= m; j++) prev[j] = j * 0.85;
    for (var i = 1; i <= n; i++) {
      cur[0] = i * 0.85;
      for (var j2 = 1; j2 <= m; j2++) {
        var sub = prev[j2 - 1] + jamoDistCost(A[i - 1], B[j2 - 1]);
        var del = prev[j2] + 0.85, ins = cur[j2 - 1] + 0.85;
        cur[j2] = Math.min(sub, del, ins);
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[m];
  }
  var _TYPO_VOCAB_CACHE = null;
  function typoVocabTokens() {
    if (_TYPO_VOCAB_CACHE && Date.now() - _TYPO_VOCAB_CACHE.at < 30000) return _TYPO_VOCAB_CACHE;
    var base = ['학습만', '쓰일', '있게', '없게', '엄마', '아빠', '할머니', '할아버지', '아내', '신랑', '남편', '아들', '딸', '가계부', '냉장고', '냉동실', '팬트리', '유통기한', '소비기한', '영수증', '사진', '보험', '보험료', '실손', '보장내역', '연금저축', '연금', '자동매수', '자동이체', '배당', '재투자', '연말정산', '고정비', '관리비', '가스비', '전기세', '경조사', '모임', '회비', '축의금', '조의금', '기부', '여행', '통장', '비상금', '목적', '모으기', '목표', '금액', '적립금', '카드', '실적', '지역화폐', '충전', '예수금', '잔액', '결제', '환급', '공제', '의료비', '월세', '통신비', '구독', '생신', '생일', '환갑', '칠순', '기념일', '오늘', '어제', '내일', '이번', '다음', '지난달', '기록', '추가', '삭제', '수정', '변경', '바꿔', '알려', '만들어', '계산', '정리', '켜', '꺼', '보여', '찾아', '야채칸', '계란칸', '선반', '문짝', '영양제', '복용', '주식', '코인', '비트코인', '이더리움', '삼성전자', '증권', '거래소', '업비트', '빗썸', '체결', '미체결', '연금저축', '월급', '용돈', '식비', '외식', '장보기', '마트', '편의점', '커피', '택시', '버스', '지하철', '주유', '문자', '알림', '잔고', '부족', '부족해', '들어왔어', '샀어', '썼어', '먹었어', '있어', '없어', '많아', '적어', '얼마', '언제', '어디', '어떻게', '왜', '뭐야', '뭐가', '해줘', '줘', '주세요', '할까', '할게', '였어', '했어', '됐어', '이야', '거야', '거든', '잖아', '는데', '는데요', '습니다', 'ㅋㅋ', 'ㅎㅎ'];
    var dyn = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k) continue;
        try {
          if (k === 'people_names' || k === 'people_names_v1') { var pn = JSON.parse(localStorage.getItem(k) || '[]'); if (Array.isArray(pn)) pn.forEach(function (x) { if (x) dyn.push(String(x)); }); }
          else if (k.indexOf('pay_wallet_') === 0) { var w = JSON.parse(localStorage.getItem(k) || 'null'); if (w && w.name) dyn.push(String(w.name).replace(/\s+/g, '')); }
          else if (k.indexOf('asset_stk_') === 0 || k.indexOf('asset_pen_stk_') === 0) { var st = JSON.parse(localStorage.getItem(k) || 'null'); if (st && st.name) dyn.push(String(st.name).split(/\s+/)[0]); }
          else if (k.indexOf('custom_') === 0 || k.indexOf('item_') === 0) { var it = JSON.parse(localStorage.getItem(k) || 'null'); if (it && it.name && it.name.length <= 10) dyn.push(String(it.name)); }
          else if (k.indexOf('fplan_') === 0) { var fp = JSON.parse(localStorage.getItem(k) || 'null'); if (fp && fp.title) String(fp.title).split(/\s+/).forEach(function (w2) { if (w2.length >= 2 && w2.length <= 8 && /[가-힣]/.test(w2)) dyn.push(w2); }); }
        } catch (e1) {}
      }
    } catch (e2) {}
    var seen = {}, list = [];
    base.concat(dyn).forEach(function (w3) {
      w3 = String(w3 || '').replace(/\s+/g, ''); if (w3.length < 2 || !/[가-힣]/.test(w3) || seen[w3]) return; seen[w3] = 1;
      list.push({ word: w3, jamo: decomposeJamo(w3) });
    });
    _TYPO_VOCAB_CACHE = { at: Date.now(), list: list };
    return _TYPO_VOCAB_CACHE;
  }
  function sylOf(ch) { var ji = jamoInfo(ch); return ji ? { cho: ji.cho, jung: ji.jung, jong: ji.jong } : null; }
  function sylDist(a, b) {
    if (!a || !b) return a === b ? 0 : 1.2;
    if (a.cho === b.cho && a.jung === b.jung && a.jong === b.jong) return 0;
    var d = 0;
    if (a.cho !== b.cho) d += jamoDistCost(_CHO_S[a.cho], _CHO_S[b.cho]) === 0.45 ? 0.45 : 1.2;
    if (a.jung !== b.jung) { var jc = jamoDistCost(_JUNG_S[a.jung], _JUNG_S[b.jung]); d += (jc === 0.5 ? 0.5 : 0.25) === 0.5 ? 0.5 : 0.55; }
    if (a.jong !== b.jong) {
      var fa = a.jong ? _JONG_S[a.jong] : '', fb = b.jong ? _JONG_S[b.jong] : '';
      var jd = jamoEditDist(fa.split(''), fb.split('')) * 0.6;
      d += Math.min(1.0, jd);
    }
    return d;
  }
  var _PARTICLE_RE = /(에서|에는|에|을|를|은|는|이|가|도|만|으로|로|와|과|하고|부터|까지|야|아|요)$/;
  function sylMatchScore(token, word) {
    // 한글 음절 단위 비교 — 음절 수가 같아야 하고, 바뀐 음절마다 '자판 인접/모음 유사' 정도만 허용
    if (token.length !== word.length) return null;
    var n = token.length, total = 0, changed = 0, choChangedIn2 = false;
    for (var i = 0; i < n; i++) {
      var a = sylOf(token[i]), b = sylOf(word[i]); if (!a || !b) return null;
      var d = sylDist(a, b);
      if (d === 0) continue;
      if (d > 1.0) return null;
      if (n <= 2 && a.cho !== b.cho) return null;     // 2음절 단어는 첫소리(초성)까지 바꾸지 않는다 (우유→주유 방지)
      total += d; changed++;
    }
    if (!changed) return null;
    if (n <= 3 && changed > 1 && total > 0.6) return null;
    return total / n;
  }
  function generalTypoFix(text) {
    var t = String(text || ''); if (!t) return t;
    var V = typoVocabTokens().list;
    var exact = {}; V.forEach(function (v) { exact[v.word] = 1; });
    // 🛡️ v1.0.212 — 뜻이 달라지면 안 되는 흔한 말(아니·많이·열어 …)은 오타 교정 대상에서 뺀다
    var TYPO_STOP = { '뭐에': 1, '무엇에': 1, '어디에': 1, '어디서': 1, '뭐가': 1, '뭐를': 1, '뭐로': 1, '뭐야': 1, '뭐지': 1, '아니': 1, '아냐': 1, '아니야': 1, '아니고': 1, '아니라': 1, '아니에요': 1, '많이': 1, '적게': 1, '열어': 1, '열어줘': 1, '보여': 1, '보여줘': 1, '켜줘': 1, '꺼줘': 1, '지워': 1, '바꿔': 1, '고쳐': 1, '찾아': 1, '담아': 1, '넣어': 1, '알려': 1, '해줘': 1, '줘': 1, '줘요': 1, '이거': 1, '그거': 1, '저거': 1, '그냥': 1, '진짜': 1, '빨리': 1, '같이': 1, '다시': 1, '조금': 1, '방금': 1, '지금': 1, '오늘': 1, '어제': 1, '내일': 1, '모두': 1, '전부': 1, '먹어': 1, '샀어': 1, '썼어': 1, '냈어': 1, '줬어': 1, '탔어': 1, '이랑': 1, '하고': 1, '부터': 1, '까지': 1, '에서': 1, '으로': 1, '에는': 1 };
    var parts = t.split(' ');
    var out = [];
    for (var pi = 0; pi < parts.length; pi++) {
      var tok = parts[pi];
      var clean = tok.replace(/[^가-힣]/g, '');
      if (clean.length < 2 || /[a-zA-Z0-9]/.test(tok)) { out.push(tok); continue; }
      if (exact[clean] || TYPO_STOP[clean]) { out.push(tok); continue; }
      // 조사 분리: '냉정고에' → '냉정고' + '에'
      var stem = clean, part = '';
      var pm = _PARTICLE_RE.exec(clean);
      if (pm && clean.length - pm[1].length >= 2) { stem = clean.slice(0, clean.length - pm[1].length); part = pm[1]; if (exact[stem]) { out.push(tok); continue; } }
      var target = stem.length >= 2 ? stem : clean;
      var best = null, second = 9;
      for (var vi = 0; vi < V.length; vi++) {
        var v = V[vi]; if (v.word.length !== target.length) continue;
        // 초성 즉시 필터: 앞 2음절의 초성이 모두 완전히 다르면 후보 제외
        var okCho = 0; for (var q = 0; q < Math.min(2, target.length); q++) { var sa = sylOf(target[q]), sb = sylOf(v.word[q]); if (sa && sb && (sa.cho === sb.cho || sylDist(sa, sb) <= 1.0)) okCho++; }
        if (okCho === 0) continue;
        var sc = sylMatchScore(target, v.word); if (sc == null) continue;
        if (!best || sc < best.d) { second = best ? best.d : second; best = { w: v.word, d: sc }; }
        else if (sc < second) second = sc;
      }
      if (best && best.d <= 0.4 && (second - best.d) >= 0.1) out.push(tok.replace(stem, best.w));
      else out.push(tok);
    }
    var res = out.join(' ');
    // 다단어·자모 붙임 표현(예: "ㅋ스일수잌ㅅ게" → "쓰일 수 있게")은 공백을 뺀 문장 전체를 어휘 문형과 비교
    try {
      var compact = res.replace(/\s+/g, '');
      if (!/ /.test(compact) && compact.length >= 4) {
        var jc = decomposeJamo(compact); var bestP = null, secondP = 9;
        var phrases = [['쓰일수있게', '쓰일 수 있게'], ['쓰일수있어', '쓰일 수 있어'], ['쓸수있게', '쓸 수 있게'], ['할수있게', '할 수 있게'], ['학습만', '학습만'], ['할수있어', '할 수 있어'], ['안써도돼', '안 써도 돼'], ['넣지말고', '넣지 말고'], ['해줄수있어', '해줄 수 있어']];
        for (var pidx = 0; pidx < phrases.length; pidx++) {
          var pj = decomposeJamo(phrases[pidx][0]); var dp = jamoEditDist(jc, pj) / Math.max(jc.length, pj.length);
          if (!bestP || dp < bestP.d) { secondP = bestP ? bestP.d : secondP; bestP = { t: phrases[pidx][1], d: dp }; } else if (dp < secondP) secondP = dp;
        }
        if (bestP && bestP.d <= 0.3 && (secondP - bestP.d) >= 0.1) res = bestP.t;
      }
    } catch (eP) {}
    return res;
  }

  function preNormalize(raw) {
    var t = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    try { t = fixJamoSplit(t); } catch (eJ) {}
    // ⌨️ v1.0.215 — 3갈래 입력 물리학(두벌식): 영타→한타 조합 · 쌍자음/겹받침 분리 복원 · 옆키 인접 자모 사전 보정
    try {
      var IPx = window.WooriInputPhysics;
      if (IPx && typeof IPx.normalize === 'function') {
        var ipVocab = null;
        try {
          ipVocab = IPx.defaultVocab().slice();
          var tvx = typoVocabTokens();
          if (tvx && tvx.list) tvx.list.forEach(function (v) { if (v && v.word) ipVocab.push(v.word); });
        } catch (eVx) { ipVocab = null; }
        var ipx = IPx.normalize(t, { channel: 'dubeolsik', vocab: ipVocab || undefined });
        if (ipx && typeof ipx.text === 'string' && ipx.text) t = ipx.text;
      }
    } catch (eIPx) {}
    // 🗣️ v1.0.212 — 말 더듬기·자기 수정: "어 삼천, 아니 삼천오백 원 커피" → 앞 금액(삼천) 삭제하고 뒤 금액만 남김
    try {
      t = t.replace(/(?:^|\s)(?:[0-9][\d,]*|[영공일이삼사오육칠팔구십백천만]+)\s*(?:원)?\s*,?\s*(?:아니(?:라|고|야|에요|예요)?|아니야|아니고|말고|뭐지\s*아니)\s+(?=(?:[0-9][\d,]*|[영공일이삼사오육칠팔구십백천만]+)\s*(?:원|만|천|백)?\s*\S)/g, ' ');
    } catch (eSC) {}
    for (var i = 0; i < TYPO_RULES.length; i++) { try { t = t.replace(TYPO_RULES[i][0], TYPO_RULES[i][1]); } catch (e) {} }
    try { for (var ix = 0; ix < EXTRA_TYPO_RULES.length; ix++) t = t.replace(EXTRA_TYPO_RULES[ix][0], EXTRA_TYPO_RULES[ix][1]); } catch (eX) {}
    try { t = fixHangulKeyMistake(t); } catch (eK) {}
    try { t = fixJamoSplit(t); } catch (eJ2) {}
    try { t = generalTypoFix(t); } catch (eG) {}
    if (/^(?:아아|뜨아|아메리카노|라떼)\s+\d/.test(t)) t = '카페 ' + t;
    t = expandShorthandAmounts(t);
    // 중간 번복: "어머님 생신 10만 원 보낸 거 아냐 5만 원만 적고" → 앞 금액 문구 삭제
    t = t.replace(/([가-힣A-Za-z][가-힣A-Za-z0-9 ]*?)\s*(?<![\d,])(\d[\d,]*)\s*(?:만|천|백|억)?\s*원\s*(?:보낸|쓴|낸|샀|결제한|쓴\s*거|보낸\s*거)?\s*(?:거|것)?\s*(?:아니(?:라|고|야|에요|예요)|아냐|아님)[,\s]*/g, function (m, lead) {
      var keep = String(lead || '').replace(/(?:아니야|아니|말고|그게)\s*$/, '').trim();
      return keep ? (keep + ' ') : '';
    });
    return t.replace(/\s+/g, ' ').trim();
  }
  function parseRelDate(t) {
    var s = String(t || '');
    if (/그끄저께|그끄제|그끄저게/.test(s)) return addIso(todayIso(), -3);
    if (/사흘\s*전/.test(s)) return addIso(todayIso(), -3);
    if (/나흘\s*전/.test(s)) return addIso(todayIso(), -4);
    var m = /(\d{1,2})\s*일\s*전/.exec(s); if (m) return addIso(todayIso(), -Number(m[1]));
    if (/이따가|이따|오늘\s*저녁|오늘\s*밤/.test(s)) return todayIso();
    if (/지난달\s*(?:마지막날|말일|말)/.test(s)) { var n = new Date(); return isoOf(new Date(n.getFullYear(), n.getMonth(), 0)); }
    return '';
  }

  /* ============================================================
   * 2) 거래 성격(tx_nature) · 핵심 자동 메모 · 임시 유통기한
   * ============================================================ */
  function classifyNature(tx) {
    if (!tx) return '개인소비';
    var t = String(tx.title || '') + ' ' + String(tx.note || '');
    if (tx.nature) return tx.nature;
    if (tx.type === '이체') {
      if (/카드\s*대금|결제\s*출금|카드값/.test(t)) return '카드대금정산';
      return '저축·이체';
    }
    if (tx.type === '저축·투자') return '저축·이체';
    if (/(사업\s*경비|사업경비|경비|매입|재료비)/.test(String(tx.natureHint || ''))) return '사업경비';
    if (tx.category === '사업·매출' || tx.business) return '사업경비';
    return '개인소비';
  }
  function stampNature(tx) { if (tx && !tx.nature) tx.nature = classifyNature(tx); return tx; }
  function findCardByLast4(text) {
    var cards = loadCards(); if (!cards || !cards.length) return null;
    var m = /(?:끝\s*(?:번호)?\s*)?(\d{4})(?!\d)/.exec(String(text || ''));
    if (!m) return null;
    var hit = cards.filter(function (c) { var s = String(c.name || '') + ' ' + String(c.alias || '') + ' ' + String(c.last4 || '') + ' ' + String(c.note || ''); return s.indexOf(m[1]) >= 0; });
    return hit.length === 1 ? hit[0] : null;
  }
  function findCardByName(text) {
    var cards = loadCards(); if (!cards || !cards.length) return [];
    var nk = normKey(text);
    return cards.filter(function (c) {
      var nm = normKey(c.name || ''), al = normKey(c.alias || '');
      return (nm && nk.indexOf(nm) >= 0) || (nm && nm.indexOf(nk) >= 0) || (al && al.length >= 2 && nk.indexOf(al) >= 0);
    });
  }
  function bundleQty(name, qty, text) {
    return qty;
    var t = String(text || '');
    if (/(한\s*판|1\s*판)/.test(t)) { if (/계란|달걀/.test(name)) return 30; if (/두부/.test(name)) return 1; }
    if (/(한\s*묶음|1\s*묶음)/.test(t)) { if (/대파|파/.test(name)) return 1; if (/두루마리|휴지|화장지/.test(name)) return 6; }
    if (/(한\s*박스|1\s*박스)/.test(t)) { if (/우유/.test(name)) return 24; if (/물|생수/.test(name)) return 20; }
    if (/(한\s*봉|1\s*봉)/.test(t)) { if (/라면/.test(name)) return 5; }
    return qty;
  }
  function isSplitItem(name) {
    var n = String(name || '');
    return /(화장지|휴지|양념|소스|간장|된장|고추장|잼|버터|치즈|우유|두부|김치|밥|떡|고기|닭|돼지|소고기|식빵|빵|라면|면|파스타|쌀|밀가루|설탕|소금|기름|참기름|마요|케첩|양파|대파|마늘|당근|배추|상추|깻잎|버섯|호박|브로콜리|토마토|오이|감자|고구마|사과|바나나|딸기|포도|수박|멜론|레몬|라임|요거트|생크림|아이스크림|반찬|나물|조미김|김|유부|계란|달걀|엽산|오메가|비타민D|약|영양제)/.test(n);
  }
  function estimateExpiry(name) {
    try {
      var F = window.WooriFoodStorage;
      if (F && typeof F.daysOf === 'function') {
        var d = Number(F.daysOf(name));
        if (d > 0) return { days: d, iso: addIso(todayIso(), d) };
      }
    } catch (e) {}
    var n = String(name || '');
    if (/약|영양제|엽산|오메가|비타민|유산균/.test(n)) return { days: 365, iso: addIso(todayIso(), 365) };
    if (/라면|통조림|참치|스팸|쌀|쌀|설탕|소금|소스|간장|양념|기름|커피|차|김/.test(n)) return { days: 180, iso: addIso(todayIso(), 180) };
    if (/냉동/.test(n)) return { days: 90, iso: addIso(todayIso(), 90) };
    return { days: 7, iso: addIso(todayIso(), 7) };
  }
  function expiryNotice(item) {
    if (!item || !item.expiry) return '';
    var dd = diffDays(item.expiry);
    if (dd == null || dd > 0) return '';
    if (item.expiryEstimated) {
      return '🔎 ' + item.name + ' 구매일 기준 보통 권장 기한이 지났어요 (자동 추정 기한). 실제 날짜가 남았으면 사진 찍거나 미뤄 주세요!';
    }
    return '⚠️ ' + item.name + ' 적어 두신 소비기한이 ' + Math.abs(dd) + '일 지났어요. 상태를 확인해 주세요.';
  }
  function enrichFridgeData(d, text, estimate) {
    if (!d || !d.name) return d;
    if (d.qty != null) d.qty = bundleQty(d.name, Number(d.qty) || 1, text);
    if (Number(d.qty) <= 1) { var tok = firstWordNorm(d.name); var qm2 = tok ? new RegExp(tok + '[^0-9]{0,3}(\\d{1,3})\\s*(?:입|구|개|모|봉지|병|캔|통|판|알|장)').exec(String(text || '')) : null; if (qm2) d.qty = Number(qm2[1]) || d.qty; }
    if (!d.expiry && estimate !== true) { return d; }
    if (!d.expiry) {
      var est = estimateExpiry(d.name);
      if (est && est.days) {
        d.expiry = est.iso;
        d.expiryEstimated = true;
        if (String(d.note || '').indexOf('자동 추정') < 0) d.note = ((d.note ? d.note + ' · ' : '') + '소비기한 자동 추정(보통 ' + est.days + '일) · 실제 기한은 사진으로 확인');
      }
    } else {
      d.expiryEstimated = false;
    }
    return d;
  }
  var DELIVERY_RE = /(배달의민족|배민|쿠팡이츠|요기요|땡겨요|배달팁|배달료|한집배달|알뜰배달|문\s*앞|수저|포크|배달\s*주문)/;
  var MART_DELIVERY_RE = /(B마트|비마트|요마트|이츠마트|배민마트|장보기\s*배달)/;
  function enrichTxAction(a, text) {
    if (!a || a.kind !== 'tx' || !a.data) return a;
    var d = a.data, t = String(text || '');
    // 쌍둥이 가맹점 우선 분류 (농협 하나로마트 vs 농협은행, 롯데마트 vs 롯데시네마 등)
    var tw = twinCategoryOf(t);
    if (tw) { if (tw === '이체') { d.type = '이체'; d.category = '이체'; d.nature = '저축·이체'; d.method = '계좌이체'; } else if (tw === '카드대금정산') { d.type = '이체'; d.category = '카드대금정산'; d.nature = '카드대금정산'; } else { d.category = tw; } }
    // 거래 성격
    d.nature = classifyNature(d);
    // 카드 끝 4자리 일치 시 그 카드만 반영 + 메모
    var c4 = findCardByLast4(t);
    if (c4) { d.note = ((d.note ? d.note + ' · ' : '') + c4.name + ' 결제'); if (!d.who) d.who = c4.owner || d.who; d.cardMatched = c4.name; }
    // 카드 대금 출금 → 지출이 아닌 카드값 정산
    if (/(카드\s*대금|결제\s*출금|카드값)/.test(t) && /(\d[\d,]*\s*원)/.test(t)) {
      d.type = '이체'; d.category = '카드대금정산'; d.nature = '카드대금정산'; d.fixed = false;
      if (!d.method || d.method === '신용카드') d.method = '계좌이체';
      if (String(d.title || '').indexOf('카드') < 0) d.title = (d.title || '카드') + ' 대금 출금';
      d.note = ((d.note ? d.note + ' · ' : '') + '지출 아님 · 카드값 정산(통장 잔액만 차감)');
    }
    // 할부 실적 분리
    if (Number(d.installmentMonths) >= 2) {
      if (d.instFree) { d.cardPerfExcluded = true; d.note = ((d.note ? d.note + ' · ' : '') + '무이자 할부 · 전월실적 제외(첫 달 1회 제외)'); }
      else { d.cardPerfFull = true; d.note = ((d.note ? d.note + ' · ' : '') + '유이자 할부 · 결제월 총액 1회 실적'); }
    }
    // 배달앱 캡처/말 → 배달·외식, 마트 배달은 식재료·장보기
    if (MART_DELIVERY_RE.test(t)) { d.category = '식재료·장보기'; d.note = ((d.note ? d.note + ' · ' : '') + '장보기 배달'); }
    else if (DELIVERY_RE.test(t)) {
      d.category = '배달·외식';
      var tipM = /(배달팁|배달료)\s*(\d[\d,]*)\s*원/.exec(t);
      if (tipM) d.note = ((d.note ? d.note + ' · ' : '') + '배달팁 ' + won(Number(String(tipM[2]).replace(/,/g, ''))));
    }
    // 사업 경비
    if (/(사업\s*경비|사업경비|업무\s*용|영업\s*용|법인\s*카드)/.test(t)) d.nature = '사업경비';
    // 기프티콘+카드 복합 결제
    var gm = /(기프티콘|상품권|금액권)[^0-9]{0,10}([\d,]+)\s*원?/.exec(t);
    if (gm && /카드/.test(t) && d.amount > 0) {
      var gAmt = Number(String(gm[2]).replace(/,/g, '')) || 0;
      if (gAmt > 0 && gAmt < d.amount) {
        d.giftApplied = gAmt; d.cardPaid = d.amount - gAmt;
        d.note = ((d.note ? d.note + ' · ' : '') + '기프티콘 ' + won(gAmt) + '+카드 ' + won(d.cardPaid) + ' 복합결제');
      }
    }
    // 제목이 동사·날짜 표현만 남으면 정리
    d.title = String(d.title || '').replace(/(?:^|\s)(?:3일\s*전|4일\s*전|\d+일\s*전|오늘\s*저녁|지난달\s*마지막날)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!d.title || /^(?:썼어|샀어|냈어|결제|결제했어|지출|기록|기록해|줘|해|사고|쓰고|내고|쓴|샀다|냈다|만|원)$/.test(d.title)) d.title = (d.category && d.category !== '기타') ? d.category : '지출';
    // 핵심 자동 메모 한 줄
    if (!d.note) d.note = '감자 자동 메모';
    stampNature(d);
    return a;
  }
  function enrichMedAction(a, text) {
    if (!a || (a.kind !== 'med_item' && a.kind !== 'med_item')) return a;
    var d = a.data || (a.data = {}); var t = String(text || '');
    if (/(식후|식전|아침|점심|저녁|취침|공복)/.test(t) && String(d.note || '').indexOf('식후') < 0) d.note = ((d.note ? d.note + ' · ' : '') + (/식후/.test(t) ? '식후 복용' : (/식전/.test(t) ? '식전 복용' : t.match(/(아침|점심|저녁|취침|공복)/)[0] + ' 복용')));
    return a;
  }
  function enrichActions(actions, text, opts) {
    var t = String(text || ''); var estimate = !!(opts && opts.estimate);
    try { actions = splitNameActions(actions); } catch (eSp) {}
    (actions || []).forEach(function (a) {
      if (!a) return;
      if (a.kind === 'tx') enrichTxAction(a, t);
      else if (a.kind === 'fridge_item') enrichFridgeData(a.data || {}, t, estimate);
      else if (a.kind === 'pantry_item') { var d = a.data || {}; if (d.qty != null) d.qty = bundleQty(d.name, Number(d.qty) || 1, t); }
      else if (a.kind === 'med_item') enrichMedAction(a, t);
    });
    return actions;
  }

  /* ============================================================
   * 3) 끝말(미완료·취소) 가드 · 시간 밀당 · '왜?' 납득 설명
   * ============================================================ */
  var GUARD_RE = /(사려다\s*말았|사려고\s*(?:했다|했는데)?(?:가)?\s*말았|사려다\s*관뒀|사다\s*말았|거의\s*다\s*(?:썼|먹었|비웠)|다\s*먹기\s*직전|내일\s*(?:낼|사|쓸|먹을)\s*거(?:야|예|임)|나중에\s*(?:낼|사|쓸)\s*거|아직\s*안\s*(?:샀|샀어|썼|낼|결제)|안\s*샀어|안\s*썼어|쓸\s*거야|사야지|사야겠다|결제\s*취소\s*됐|승인\s*취소|결제\s*실패|한\s*것\s*같은데\s*아닌|한\s*건지\s*모르겠)/;
  function guardPhrase(t) {
    if (!GUARD_RE.test(t)) return null;
    if (/(취소\s*됐|환불\s*됐|환불\s*받|승인\s*취소)/.test(t)) return null; // 취소·환불 원복은 별도 처리
    var lines = [];
    if (/사려다\s*말았|사려다\s*관뒀|사다\s*말았/.test(t)) lines.push('사려다 말았으면 아직 안 쓴 거예요. 지출로 기록하지 않았어요.');
    else if (/거의\s*다\s*(썼|먹었|비웠)/.test(t)) lines.push('거의 다 썼다는 말은 “다 썼음”으로 단정하지 않았어요. 냉장고에 남은 양을 다시 맞춰 둘까요?');
    else if (/내일|나중에|쓸\s*거야|사야지|사야겠다/.test(t)) lines.push('앞으로 쓸·낼 예정은 아직 지출이 아니에요. 지금은 기록하지 않았어요.');
    else lines.push('아직 확정되지 않은 말로 들려서 기록하지 않았어요.');
    var choices = null;
    if (/거의\s*다\s*(썼|먹었)/.test(t)) choices = [{ key: 'record-open', label: '📝 그래도 기록하기' }];
    return { kind: 'plus', op: 'guard', title: '🙅 아직 기록하지 않았어요', lines: lines, choices: choices, text: t };
  }
  function reminderIntent(t) {
    var m = /(?:(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?\s*(?:에|쯤|에쯤)|이따(?:가)?\s*(\d{1,2})\s*시|(\d+)\s*분\s*(?:뒤|후)(?:에|쯤)?)\s*(?:다시\s*)?[^\n]{0,24}?(?:알려|깨워|말해|불러|전해)/.exec(t);
    if (!m) return null;
    var at = 0, label = '';
    if (m[4]) { at = Date.now() + Number(m[4]) * 60000; label = m[4] + '분 후'; }
    else {
      var hh = Number(m[1] || m[3]), mm = Number(m[2] || 0);
      if (!(hh >= 0 && hh <= 23)) return null;
      var d = new Date(); d.setHours(hh, mm, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
      at = d.getTime(); label = p2(hh) + ':' + p2(mm);
    }
    return { kind: 'plus', op: 'remind', at: at, label: label, text: t, title: '⏰ ' + label + '에 다시 알려 드릴게요', lines: ['“' + t.replace(/\s+/g, ' ').slice(0, 40) + '” — 그때 다시 챙겨서 말 걸어요.'] };
  }
  /* ============================================================
   * 4-0) 🧠 0원 로컬 추론 엔진 (v1.0.212) — 서버 AI 호출 0원으로 살림 질문에 답한다
   *    · "왜 이번 달 오버됐지?" / "어디서 많이 썼어?"
   *        → 전월 대비 상승 TOP 3 카테고리 + 가장 큰 지출 3건 + 남은 일수 하루 허용치
   *    · "이거 사도 돼?" / "○○ 사도 될까?"
   *        → 이번 달 남은 예산 + 카드 실적 잔여액 + 냉장/팬트리 중복 재고 종합 판정
   * ============================================================ */
  function reasonBudgetNow() {
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth();
    var curFrom = isoOf(new Date(y, m, 1)), curTo = isoOf(new Date(y, m + 1, 0));
    var prevFrom = isoOf(new Date(y, m - 1, 1)), prevTo = isoOf(new Date(y, m, 0));
    var daysInMonth = new Date(y, m + 1, 0).getDate();
    var daysLeft = Math.max(1, daysInMonth - now.getDate() + 1);
    var txAll = loadTx();
    var plans = [];
    try { plans = loadFixedPlans() || []; } catch (eFp0) { plans = []; }
    var planTitles = plans.map(function (p2x) { return String(p2x.title || '').replace(/\s+/g, ''); }).filter(function (x2) { return x2.length >= 2; });
    function isSettlement(x) {
      var n = classifyNature(x); if (n === '카드대금정산' || n === '저축·이체') return true;
      var hay = String(x.category || '') + ' ' + String(x.title || '');
      return /카드\s*대금|대금\s*정산|카드값|결제\s*대금|저축|적금|예금|청약/.test(hay);
    }
    function isFixedTx(x) {
      if (x.fixed === true || x.fixed === 'true' || x.fixed === 1) return true;
      if (String(x.category || '') === '고정비') return true;
      var tk = String(x.title || '').replace(/\s+/g, '');
      for (var pi = 0; pi < planTitles.length; pi++) { if (tk.indexOf(planTitles[pi]) >= 0 || planTitles[pi].indexOf(tk) >= 0) return true; }
      return false;
    }
    var real = txAll.filter(function (x) { return x.type === '지출' && !isSettlement(x); });
    var cur = real.filter(function (x) { return String(x.date || '') >= curFrom && String(x.date || '') <= curTo; });
    var prev = real.filter(function (x) { return String(x.date || '') >= prevFrom && String(x.date || '') <= prevTo; });
    var sum = function (a) { return a.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0); };
    var total = Number(localStorage.getItem('plan_total') || '0');
    var fixedCur = cur.filter(isFixedTx);
    var varCur = cur.filter(function (x) { return !isFixedTx(x); });
    var planned = 0;
    try { planned = plans.reduce(function (s2, p2x) { return s2 + (Number(p2x.amount) || 0); }, 0); } catch (eFp) {}
    var fixedBase = Math.max(planned, sum(fixedCur));
    var varBudget = total > 0 ? Math.max(0, total - fixedBase) : 0;
    var varSpent = sum(varCur);
    var remain = total > 0 ? (varBudget - varSpent) : null;
    var daily = (remain != null && remain > 0) ? Math.floor(remain / daysLeft) : 0;
    return { now: now, y: y, m: m, curFrom: curFrom, curTo: curTo, prevFrom: prevFrom, prevTo: prevTo, daysInMonth: daysInMonth, daysLeft: daysLeft, cur: cur, prev: prev, curSum: sum(cur), prevSum: sum(prev), fixedCur: fixedCur, varCur: varCur, varSpent: varSpent, varBudget: varBudget, total: total, remain: remain, daily: daily, planned: planned, fixedBase: fixedBase };
  }
  function reasonOverspendIntent(t) {
    var s = String(t || '');
    var askOver = /(왜|왜요|이유|원인|어째서).*(오버|초과|많이|많았|많아|늘었|늘어|샜|새는|과소비|터졌|깨졌|펑펑|넘었)/.test(s) ||
      /(오버|초과|과소비|펑펑).*(됐|했|이유|왜|많|터|깨|넘)/.test(s) ||
      /(?:어디(?:에|서)|뭐에|무엇에|어느\s*것에)\s*(?:많이|제일|가장|주로)|(?:제일|가장)\s*많이\s*(?:쓴|나간|썼)|많이\s*쓴\s*(?:거|카테고리|항목)|어디\s*썼|돈\s*새|새는\s*돈|낭비(?:야|인|했|가|되는|를)|지출\s*많이\s*한|과소비\s*(?:했|야|인|가)/.test(s);
    if (!askOver) return null;
    if (/사도|사야|살까|질러|구매|내역\s*보여|내역\s*알려|목록/.test(s)) return null;
    var B = reasonBudgetNow();
    if (!B.cur.length && !B.prev.length) return { kind: 'plus', op: 'answer', icon: '🧠', title: '🧠 지출 분석', lines: ['아직 이번 달 지출 기록이 없어요. 가계부에 기록이 쌓이면 어디서 많이 썼는지 짚어 드릴게요.'] };
    var byCat = function (list) { var m2 = {}; list.forEach(function (x) { var k = String(x.category || '기타'); m2[k] = (m2[k] || 0) + (Number(x.amount) || 0); }); return m2; };
    var curC = byCat(B.cur), prevC = byCat(B.prev);
    var keys = {}; Object.keys(curC).forEach(function (k) { keys[k] = 1; }); Object.keys(prevC).forEach(function (k) { keys[k] = 1; });
    var ups = Object.keys(keys).map(function (k) { return { k: k, cur: curC[k] || 0, prev: prevC[k] || 0, d: (curC[k] || 0) - (prevC[k] || 0) }; })
      .filter(function (x) { return x.cur > 0; }).sort(function (a, b) { return b.d - a.d; });
    var top3 = ups.filter(function (x) { return x.d > 0; }).slice(0, 3);
    var diff = B.curSum - B.prevSum;
    var lines = [];
    lines.push('이번 달 ' + (B.m + 1) + '월 ' + won(B.curSum) + ' · 지난달 ' + won(B.prevSum) + (diff > 0 ? (' · ' + won(diff) + ' 더 썼어요') : (diff < 0 ? (' · ' + won(-diff) + ' 덜 썼어요') : ' · 같아요')));
    if (top3.length) {
      lines.push('📈 전월 대비 상승 TOP ' + top3.length + ': ' + top3.map(function (x, i) { return (i + 1) + ') ' + x.k + ' +' + won(x.d) + ' (' + won(x.prev) + '→' + won(x.cur) + ')'; }).join(' · '));
    } else lines.push('📈 지난달보다 늘어난 카테고리는 없어요');
    var big = B.cur.slice().sort(function (a, b) { return (Number(b.amount) || 0) - (Number(a.amount) || 0); }).slice(0, 3);
    if (big.length) lines.push('💸 가장 큰 지출 3건: ' + big.map(function (x, i) { return (i + 1) + ') ' + String(x.title || '지출').slice(0, 14) + ' ' + won(x.amount) + ' (' + String(x.date || '').slice(5) + ')'; }).join(' · '));
    if (B.total > 0) {
      if (B.remain >= 0) lines.push('💰 남은 변동 예산 ' + won(B.remain) + ' · 남은 ' + B.daysLeft + '일 하루 ' + won(B.daily) + '까지 쓸 수 있어요 (변동 소비 ' + won(B.varSpent) + ' / 변동 예산 ' + won(B.varBudget) + ')');
      else lines.push('⚠️ 변동 예산 ' + won(B.varBudget) + '을 ' + won(Math.abs(B.remain)) + ' 초과했어요 · 남은 ' + B.daysLeft + '일은 쓸 수 있는 변동 예산이 없어요 — 하루 기준은 ' + won(Math.floor(B.varBudget / B.daysInMonth)) + ' (' + B.daysInMonth + '일 기준)');} else lines.push('💰 월 예산(plan_total)이 아직 없어서 하루 허용치는 예산을 정하면 계산해 드려요');
    var title = diff > 0 ? ('🧠 왜 이번 달 ' + won(diff) + ' 더 썼을까요?') : ('🧠 어디서 많이 썼는지 정리했어요');
    return { kind: 'plus', op: 'answer', icon: '🧠', title: title, lines: lines, focus: { tab: 'ledger' } };
  }
  function reasonCanIBuyIntent(t) {
    var m = /^(.*?)\s*(?:이거|그거|이것|저것|요거)?\s*(?:사도|사야|질러도|살까|구매해도|구매할까|사면|지르면)\s*(?:돼|되|될까|될까요|되나|돼요|괜찮|괜찮아|괜찮을까|어때|어떨까|좋을까|무리|무리일까|괜찮겠)\??\s*$/i.exec(String(t || '').trim());
    if (!m) {
      if (!/(사도\s*(?:돼|되|될까|괜찮)|사야\s*(?:돼|되|할까)|살까\s*(?:말까|요)?\s*\?*$|지러도\s*(?:돼|되)|구매해도\s*(?:돼|되)|사도\s*무리)/.test(String(t || ''))) return null;
      m = [String(t || ''), String(t || '')];
    }
    var rawItem = String(m[1] || '').replace(/^(?:이거|그거|이것|저것|요거|지금|오늘|내가|좀)\s*/g, ' ').trim();
    var amount = parseWonLoose(rawItem) || 0;
    if (!amount) { var am2 = /(\d[\d,]*)\s*(만|천)?\s*원/.exec(String(t || '')); if (am2) amount = parseWonLoose(am2[0]) || 0; }
    var itemName = rawItem.replace(/\d[\d,]*\s*(?:만|천)?\s*원(?:짜리)?/g, ' ').replace(/[?.,!~]+/g, ' ').replace(/\s+/g, ' ').trim();
    itemName = itemName.replace(/^(?:이거|그거|이것|저것|요거)\s*/g, '').replace(/\s*(?:사도|사야|살까|질러도|구매해도).*$/g, '').trim();
    var B = reasonBudgetNow();
    var lines = [];
    var verdict = ''; var verdictIcon = '✅';
    // 1) 이번 달 남은 예산
    if (B.total > 0) {
      if (B.remain >= 0) {
        lines.push('💰 이번 달 남은 변동 예산 ' + won(B.remain) + ' · 하루 ' + won(B.daily) + ' (' + B.daysLeft + '일 남음)');
        if (amount > 0) {
          if (amount <= B.remain) { verdict = '사도 돼요 — 남은 예산 안이에요'; lines.push('🧾 이 금액 ' + won(amount) + '을 쓰면 ' + won(B.remain - amount) + ' 남아요'); }
          else { verdict = '참는 게 좋아요 — 남은 예산을 ' + won(amount - B.remain) + ' 넘어요'; verdictIcon = '⛔'; }
        }
      } else {
        lines.push('💰 이번 달 변동 예산을 ' + won(Math.abs(B.remain)) + ' 초과했어요 (변동 소비 ' + won(B.varSpent) + ' / 변동 예산 ' + won(B.varBudget) + ')');
        verdict = '이번 달 예산은 다 썼어요 — 다음 달로 미뤄요'; verdictIcon = '⚠️';
      }
    } else lines.push('💰 월 예산(plan_total)이 아직 없어서 남은 예산은 계산하지 못했어요');
    // 2) 카드 실적 잔여액
    try {
      var cards = (window.WooriCardTargets && WooriCardTargets.summary) ? WooriCardTargets.summary(loadTx(), todayIso().slice(0, 7)) : [];
      var todo = cards.filter(function (c) { return !c.achieved && c.remain > 0; });
      if (todo.length) {
        lines.push('💳 카드 실적: ' + todo.map(function (c) { return c.name + ' ' + won(c.remain) + ' 남음' + (c.daysToEnd <= 7 ? ' (D-' + c.daysToEnd + ')' : '') + (c.deadlineNear ? ' ⏰' : ''); }).join(' · '));
        if (!verdict && todo.some(function (c) { return c.deadlineNear; })) { verdict = '실적 마감이 ' + Math.min.apply(null, todo.map(function (c) { return c.daysToEnd; })) + '일 남았어요 — 필요하면 이번 달에 쓰는 게 이득'; verdictIcon = '🟡'; }
      } else if (cards.length) lines.push('💳 카드 실적: 이번 달 목표를 모두 채웠어요 🎉');
    } catch (eCard) {}
    // 3) 냉장/팬트리 중복 재고
    try {
      var nk = normKey(itemName || '');
      var dups = [];
      if (nk.length >= 2) {
        loadFridge().filter(function (x) { return !/waste|consumed|discarded/.test(String(x.kind || '') + String(x.status || '')); }).forEach(function (x) { var xk = normKey(x.name || ''); if (xk.length >= 2 && (xk.indexOf(nk) >= 0 || nk.indexOf(xk) >= 0)) dups.push('냉장고 ' + x.name + (Number(x.qty) > 1 ? ' ' + x.qty + '개' : '')); });
        loadPantry().forEach(function (x) { var xk = normKey(x.name || ''); if (xk.length >= 2 && (xk.indexOf(nk) >= 0 || nk.indexOf(xk) >= 0)) dups.push('팬트리 ' + x.name + (Number(x.qty) > 0 ? ' ' + x.qty + '개' : '')); });
      }
      if (dups.length) {
        lines.push('🧊 이미 있는 재고: ' + dups.slice(0, 3).join(' · '));
        if (!verdict || verdictIcon === '✅') { verdict = '이미 재고가 있어요 — 다 먹고 나서 사도 돼요'; verdictIcon = '🟡'; }
      } else if (nk.length >= 2) lines.push('🧊 냉장고·팬트리에 중복 재고는 없어요');
    } catch (eFr) {}
    if (!verdict) { verdict = '예산 안이면 사도 돼요'; verdictIcon = '✅'; }
    lines.push((verdictIcon === '✅' ? '✅ ' : (verdictIcon === '🟡' ? '🟡 ' : '⛔ ')) + '판정: ' + verdict);
    var title = '🛒 ' + (itemName ? ('‘' + itemName + '’ ') : '이거 ') + '사도 될까요? — ' + verdict;
    return { kind: 'plus', op: 'answer', icon: '🛒', title: title, lines: lines, focus: { tab: 'ledger' } };
  }

  function whyIntent(t) {
    if (!/^(?:왜(?:\s*그래|\s*이래)?\??|왜\s*이렇게|어떻게\s*계산|무슨\s*근거|근거\s*(?:가|를)?\s*(?:뭐|알려|보여))/.test(t)) return null;
    var ex = lastExplain();
    if (!ex || !ex.title) return { kind: 'plus', op: 'answer', title: '🧐 아직 설명할 계산이 없어요', lines: ['금액·잔액·실적을 한 번 조회한 뒤 “왜?”라고 물으면 그때 쓴 숫자와 제외 내역을 그대로 보여 드릴게요.'] };
    var lines = (ex.lines || []).filter(Boolean).slice(0, 5);
    return { kind: 'plus', op: 'answer', title: '🧐 이렇게 계산했어요 — ' + String(ex.title).slice(0, 40), lines: ['결과: ' + ex.title].concat(lines).concat(['기준: 이 폰에 저장된 기록 · 실시간 조회 · AI 추측 아님']) };
  }

  /* ============================================================
   * 4) 직전 대화 기억 · 직전 기록 빨리 고치기
   * ============================================================ */
  function lastTxTarget() {
    var c = getLastCtx();
    if (c && c.kind === 'tx' && c.id) { var t = findTxById(c.id); if (t && !t.deleted) return t; }
    var all = loadTx().filter(function (x) { return x.type === '지출' || x.type === '수입'; });
    all.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    return all[0] || null;
  }
  function ctxCorrectionIntent(t) {
    // "4,500원이 아니라 4,800원" · "방금 거 은희 카드로" · "방금 메모 지워 줘"
    var m;
    if ((m = /(?:방금|아까|직전|조금\s*전)?\s*(?:거|것|그거|기록|내역)?\s*(?:은|는)?\s*(\d[\d,]*)\s*원\s*(?:이|가)?\s*아니(?:라|고|야)\s*(?:(\d[\d,]*)\s*(?:만|천)?\s*원)?/.exec(t)) || (m = /^(\d[\d,]*)\s*원\s*(?:을|를)?\s*(\d[\d,]*)\s*(?:만|천)?\s*원(?:으로|로)\s*(?:바꿔|고쳐|수정)/.exec(t))) {
      if (!/카드로|계좌로|현금으로/.test(t)) {
        var rawNew = m[2];
        if (m[0].indexOf('아니') >= 0) rawNew = m[2] || m[1];
        var newAmt = parseWonLoose(rawNew);
        if (!newAmt && m[1] && m[0].indexOf('아니') < 0) newAmt = parseWonLoose(m[1]);
        var tx = lastTxTarget();
        if (newAmt > 0) {
          if (!tx) return { kind: 'plus', op: 'answer', title: '✏️ 고칠 직전 기록이 없어요', lines: ['먼저 기록을 저장한 뒤 “4,500원 아니라 4,800원”처럼 말해 주세요.'] };
          return { kind: 'plus', op: 'fix-amount', txId: tx.id, amount: newAmt, text: t };
        }
      }
    }
    var cardM = /^(?:방금|아까|직전)\s*(?:거|것|그거|기록)\s*(?:을|를)?\s*(?:([가-힣A-Za-z]{1,8})\s*)?(신용카드|체크카드|현금|계좌이체|[가-힣A-Za-z]{1,8}\s*카드|[가-힣]{1,8}\s*페이|페이머니)(?:으로|로)?\s*(?:바꿔|고쳐|수정|해\s*줘|했어)?\s*(?:줘)?/.exec(t);
    if (cardM) {
      var tx2 = lastTxTarget();
      if (tx2) return { kind: 'plus', op: 'fix-method', txId: tx2.id, methodText: (cardM[1] ? cardM[1] + ' ' : '') + cardM[2], text: t };
    }
    // 메모 단독 수정: "방금 메모 지워 줘" / "메모를 '아내 심부름'으로 바꿔" / "메모에 '냉동 보관' 추가"
    if (/^(?:(?:방금|아까|직전)\s*(?:거|것|그거|기록)?\s*)?메모/.test(t) && /(지워|삭제|없애|비워)/.test(t)) {
      var tx3 = lastTxTarget(); if (tx3) return { kind: 'plus', op: 'memo-set', txId: tx3.id, mode: 'clear', text: t };
    }
    var mm = /^(?:(?:방금|아까|직전)\s*(?:거|것|그거|기록)?\s*)?메모(?:를|에|란)?\s*['“"]([^'”"]+)['”"]\s*(?:으로|로)?\s*(바꿔|고쳐|수정|추가|넣어)/.exec(t);
    if (mm) {
      var tx4 = lastTxTarget(); if (tx4) return { kind: 'plus', op: 'memo-set', txId: tx4.id, value: mm[1], mode: /추가|넣어/.test(mm[2]) ? 'append' : 'set', text: t };
    }
    return null;
  }
  function shareIntent(t) {
    var m = /^(?:그거|방금|이거)?\s*(?:내|제)\s*몫\s*(?:만\s*)?(\d[\d,]*)\s*(?:만|천)?\s*원\s*(?:만\s*)?(?:빼|빼고|기록|계산|써\s*줘|기록해|이야|임)?\s*$/.exec(String(t || ''));
    if (!m) return null;
    var am = /(\d[\d,]*)\s*(만|천)?\s*원/.exec(t); var amount = parseWonLoose(am[1] + (am[2] || ''));
    if (!(amount > 0)) return null;
    return { kind: 'plus', op: 'record', amount: amount, title: '내 몫 (N빵)', text: t };
  }
  function relDateQuery(t) {
    var iso = parseRelDate(t); if (!iso) return null;
    if (/(먹|메뉴|저녁|점심|아침|재료|레시피|추천|냉장고|약)/.test(t)) return null;
    if (!/(얼마|내역|목록|합계|총액|총\s*지출|지출\s*알려|지출\s*보여|지출\s*요약)/.test(t)) return null;
    var list = loadTx().filter(function (x) { return x.type === '지출' && String(x.date || '') === iso; });
    var tot = list.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
    var nm = iso.slice(5, 7).replace(/^0/, '') + '월 ' + iso.slice(8, 10).replace(/^0/, '') + '일';
    var lines = list.length ? list.slice(0, 6).map(function (x) { return '· ' + (x.title || '') + ' ' + won(x.amount) + (x.category ? ' · ' + x.category : ''); }) : [nm + '에는 지출 기록이 없어요.'];
    return { kind: 'plus', op: 'answer', icon: '📒', title: '📒 ' + nm + ' 지출 ' + won(tot) + ' · ' + list.length + '건', lines: lines, focus: { tab: 'ledger' } };
  }
  function parseWonLoose(s) {
    if (s == null) return 0;
    var str = String(s).replace(/,/g, '');
    var m = /(\d+(?:\.\d+)?)\s*(억|천만|백만|만|천|백)?/.exec(str);
    if (!m) return 0;
    var n = Number(m[1]) || 0;
    var u = m[2] || '';
    if (u === '억') n *= 100000000; else if (u === '천만') n *= 10000000; else if (u === '백만') n *= 1000000; else if (u === '만') n *= 10000; else if (u === '천') n *= 1000; else if (u === '백') n *= 100;
    return Math.round(n);
  }
  function ctxStockFillIntent(t) {
    // 냉장고 탭에서 "2개 남았어" / 약 탭에서 "먹었어" — 직전 품목·약에 이어서 처리
    var c = getLastCtx(); if (!c) return null;
    var m;
    if ((m = /^(?:(\d{1,3})\s*(?:개|모|병|봉지|봉|팩|판|캔|통|알|잎|대)?\s*)?(?:남았어|남았다|남음|뿐이야|뿐이다)\s*\??$/.exec(t))) {
      if (c.kind === 'fridge' || c.kind === 'pantry') {
        var n = m[1] != null ? Number(m[1]) : null;
        if (n == null) return null;
        return { kind: 'plus', op: 'fridge-qty', target: c.kind, id: c.id, name: c.name || c.title || '', qty: n, text: t };
      }
    }
    if (/^(?:다\s*)?(?:먹었어|먹었다|먹음|복용했어|복용했음|챙겼어|챙겼음)\s*\??$/.test(t)) {
      if (c.kind === 'med') return { kind: 'plus', op: 'med-take', id: c.id, name: c.name || c.title || '', text: t };
    }
    if (/^(?:다\s*)?(?:썼어|썼다|쓴\s*것\s*같아|쓴것같아|개봉했어|나눠\s*썼어)\s*$/.test(t)) {
      if (c.kind === 'fridge' || c.kind === 'pantry') return { kind: 'plus', op: 'leftover-ask', target: c.kind, id: c.id, name: c.name || c.title || '', text: t };
    }
    return null;
  }

  /* ============================================================
   * 5) 냉장고 개봉·남음 확인 + 임시 유통기한 + 버림 리포트
   * ============================================================ */
  function leftoverAsk(t) {
    if (/(최저가|최저|가격|할인|구매|찾아|사줘|쇼핑|어디서\s*사)/.test(t)) return null;
    if (!/(썼어|썼다|비웠어|나눠\s*썼|개봉했어|쓴\s*것\s*같아|써\s*버렸|써버렸)/.test(t)) return null;
    if (/(\d[\d,]*\s*(?:만|천|백)?\s*원)/.test(t)) return null;
    if (/^(?:다\s*)?(?:먹었어|먹었다|먹음|복용했어|쓴\s*것\s*같아)\s*\??$/.test(t)) return null; // 직전 문맥은 ctxStockFillIntent 가 처리
    var tt = t; try { if (window.WooriVoiceInput && WooriVoiceInput.convertKoreanQuantities) tt = WooriVoiceInput.convertKoreanQuantities(t) || t; } catch (e) {}
    var nt = normKey(tt);
    var hit = null;
    function itemTok(nm) { var t0 = String(nm || '').split(/\s+/)[0]; return normKey(t0); }
    function scoreItem(it) { var nk = normKey(it.name), tk = itemTok(it.name); if (nk && nt.indexOf(nk) >= 0) return nk.length + 10; if (tk && tk.length >= 1 && nt.indexOf(tk) >= 0) return tk.length + 2; return 0; }
    loadFridge().forEach(function (it) { if (/waste|consumed/.test(String(it.kind || '') + String(it.status || ''))) return; var sc = scoreItem(it); if (sc && (!hit || sc > hit.__sc)) { hit = it; hit.__sc = sc; } });
    if (!hit) loadPantry().forEach(function (it) { var sc = scoreItem(it); if (sc && (!hit || sc > hit.__sc)) { hit = it; hit.__sc = sc; } });
    if (!hit) return null;
    if (!isSplitItem(hit.name) && !(Number(hit.qty) <= 1)) return null;  // 개수 단위 1개 남았으면 그래도 확인
    return {
      kind: 'clarify', icon: '🥬', why: 'leftover',
      title: '🥬 ‘' + hit.name + '’ 다 쓴 걸까요? 남은 게 있나요?',
      lines: ['나눠 쓰는 품목은 바로 “다 먹음”으로 바꾸지 않았어요. 개봉해서 반만 남았으면 [개봉·남음]을 골라 주세요 — 소비기한을 짧게 다시 맞춰 드려요.'],
      options: [{ key: 'leftover', label: '📦 개봉·남음 (남은 양 유지)', value: 'open|' + hit.name }, { key: 'leftover', label: '✅ 다 썼어요', value: 'done|' + hit.name }],
      after: 'plus-leftover', then: t
    };
  }
  function pickLeftover(optValue, intent) {
    var parts = String(optValue || '').split('|'); var mode = parts[0], name = parts.slice(1).join('|');
    var ent = loadFridge().filter(function (x) { return x.name === name; })[0];
    var kind = 'fridge';
    if (!ent) { ent = loadPantry().filter(function (x) { return x.name === name; })[0]; kind = 'pantry'; }
    if (!ent) return { ok: false, icon: '🥬', title: '‘' + name + '’을(를) 찾지 못했어요', lines: [] };
    var key = kind === 'fridge' ? ('custom_' + ent.id) : ('pantry_item_' + (ent.id || '')); 
    if (kind === 'pantry') { var f = readPrefix('pantry_item_').filter(function (e) { return e.obj && e.obj.name === name; })[0]; if (f) key = f.key; }
    var it = gj(key, ent); if (!it) it = ent;
    if (mode === 'done') {
      if (kind === 'fridge') { it.kind = 'consumed'; it.status = 'consumed'; it.consumedAt = todayIso(); if (!it.consumedQty) it.consumedQty = Number(it.qty) || 1; }
      else { it.qty = 0; it.minQty = it.minQty == null ? 1 : it.minQty; }
      it.updatedAt = todayIso(); sj(key, it);
      return { ok: true, icon: '✅', title: '✅ ‘' + name + '’ 다 썼어요', lines: ['냉장고에서 다 쓴 재료로 옮겼어요.'], message: '✅ ‘' + name + '’ 다 썼어요' };
    }
    // 개봉·남음: 수량은 그대로 두고 소비기한을 짧게 재조정 추천
    var est = estimateExpiry(name); var shortDays = Math.max(2, Math.min(7, Math.round((est.days || 7) / 2) || 3));
    var oldExp = it.expiry || '';
    var newExp = addIso(todayIso(), shortDays);
    if (!oldExp || String(oldExp) > newExp) { it.expiry = newExp; it.expiryEstimated = true; }
    it.openedAt = todayIso(); it.note = ((it.note ? it.note + ' · ' : '') + '개봉 후 남음 (' + todayIso() + ') · 소비기한 ' + it.expiry + ' 권장');
    it.updatedAt = todayIso(); sj(key, it);
    return { ok: true, icon: '📦', title: '📦 ‘' + name + '’ 개봉·남음으로 두었어요', lines: ['소비기한을 ' + (it.expiry || newExp) + '(으)로 짧게 추천했어요. (개봉 후 ' + shortDays + '일 권장 · 자동 추정)'], message: '📦 ‘' + name + '’ 개봉·남음 · 소비기한 ' + (it.expiry || newExp) };
  }
  function wasteReport(t) {
    if (!/(버린|버림|낭비|폐기)/.test(t) || !/(얼마|리포트|알려|총|이번\s*달|이번달|보여)/.test(t)) return null;
    var now = new Date(); var ym = todayIso().slice(0, 7);
    var items = loadFridge().filter(function (x) { return String(x.kind || '') === 'waste' || /waste|버림/.test(String(x.status || x.kind || '')); });
    var all = items.map(function (x) { return { name: x.name, amount: Number(x.price || x.wastePrice || x.amount || 0), date: String(x.wasteDate || x.updatedAt || x.consumedAt || '') }; });
    var thisM = all.filter(function (x) { return x.date.indexOf(ym) === 0; });
    var tot = thisM.reduce(function (s, x) { return s + x.amount; }, 0);
    var totAll = all.reduce(function (s, x) { return s + x.amount; }, 0);
    var lines = thisM.slice(0, 6).map(function (x) { return '· ' + x.name + ' ' + won(x.amount) + (x.date ? ' (' + x.date + ')' : ''); });
    return { kind: 'answer', icon: '🗑️', title: '🗑️ 이번 달 버린 식재료 ' + won(tot) + ' · ' + thisM.length + '건', lines: lines.length ? lines : ['이번 달 버린 식재료 기록이 없어요. 전체 누적 ' + won(totAll) + ' (' + all.length + '건)'], focus: { tab: 'fridge' } };
  }
  function expiryAlertQuery(t) {
    if (!/(유통기한|소비기한|임박|상한|상하|만료)/.test(t)) return null;
    if (!/(지났|지난|임박|알림|뭐|있어|보여|확인)/.test(t)) return null;
    var rows = loadFridge().filter(function (x) { return x.expiry && !/waste|consumed|discarded|cleared/.test(String(x.kind || '') + String(x.status || '')); }).map(function (x) { return { x: x, dd: diffDays(x.expiry) }; }).filter(function (o) { return o.dd != null && o.dd <= 3; }).sort(function (a, b) { return a.dd - b.dd; });
    if (!rows.length) return { kind: 'answer', icon: '🧊', title: '🧊 유통기한 임박·지난 재료가 없어요', lines: ['냉장고 재료 소비기한이 모두 남아 있어요.'], focus: { tab: 'fridge' } };
    var lines = [];
    rows.slice(0, 6).forEach(function (o) { lines.push(expiryNotice(o.x) || ('· ' + o.x.name + ' ' + o.x.expiry + ' (' + (o.dd === 0 ? '오늘' : 'D-' + o.dd) + ')')); });
    return { kind: 'answer', icon: '🧊', title: '🧊 유통기한 확인 — ' + rows.length + '건', lines: lines, focus: { tab: 'fridge' }, expiryRows: rows.map(function (o) { return o.x.name; }) };
  }

  /* ============================================================
   * 6) 돈 흐름: 페이 부족/토글, 카드 실적, 취소·환불, 기프티콘
   * ============================================================ */
  function payShortIntent(t) {
    if (!/(페이|머니|충전|선불)/.test(t)) return null;
    if (!/(\d[\d,]*\s*(?:만|천|백)?\s*원)/.test(t)) return null;
    if (/(충전|환불|추가|차감|연결|포인트)/.test(t) && !/(결제|썼|샀|냈|사고|쓰고)/.test(t)) return null;
    if (!/(결제|썼|샀|냈|사고|쓰고|사용)/.test(t)) return null;
    var wals = loadWallets(); if (!wals.length) return null;
    var nk = normKey(t);
    var w = wals.filter(function (x) { var wn = normKey(x.obj.name); return wn && wn.length >= 2 && nk.indexOf(wn) >= 0; })[0];
    if (!w) return null;
    var amt = parseWonLoose((/(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(t) || [])[1] + (/(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(t) || [])[2] ? '' : '');
    var am = /(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(t); var amount = am ? parseWonLoose(am[1] + (am[2] || '')) : 0;
    var bal = Number(w.obj.balance) || 0;
    if (!(amount > 0) || bal >= amount) return null;
    var short = amount - bal;
    return {
      kind: 'plus', op: 'answer', icon: '💳', title: '💳 ‘' + w.obj.name + '’ 잔액이 ' + won(short) + ' 부족해요',
      lines: ['잔액 ' + won(bal) + ' · 결제 ' + won(amount) + ' → 부족 ' + won(short) + '. 0원으로 뭉개지 않고 원인을 먼저 여쭤요.'],
      choices: [
        { key: 'toast-msg:💳 ' + w.obj.name + ' ' + fmt(short) + '원 충전은 가계부의 충전 페이 카드에서 1탭으로 추가할 수 있어요', label: '충전/환불 추가' },
        { key: 'toast-msg:💳 포인트로 ' + fmt(short) + '원 차감해 둘게요', label: '포인트 차감' },
        { key: 'toast-msg:💳 부족분 ' + fmt(short) + '원은 연결 카드로 결제로 남겨 둘게요', label: '연결 카드 결제' },
        { key: 'toast-msg:💳 앞으로 페이 부족은 묻지 않을게요', label: '앞으로 안 묻기' }
      ]
    };
  }
  function payToggleIntent(t) {
    if (!/(페이|페이머니|충전\s*페이).*(관리|기능|알림|창|카드)?\s*(꺼|꺼\s*줘|끄|끄\s*줘|숨겨|숨겨\s*줘|해제|오프)/.test(t)) return null;
    return { kind: 'plus', op: 'pay-toggle', on: false, text: t };
  }
  function payToggleOnIntent(t) {
    if (!/(페이|페이머니|충전\s*페이).*(관리|기능|알림|창|카드)?\s*(켜|켜\s*줘|보이|복구|온)/.test(t)) return null;
    if (/(꺼|숨겨)/.test(t)) return null;
    return { kind: 'plus', op: 'pay-toggle', on: true, text: t };
  }
  /** ↩️ 부분 환불 — "이마트 30000원 중 12000원 환불됐어" · "스타벅스 4500원 중 2000원만 취소" · "이마트 18600원 중 6000원 환불됐어 감자탕 한개 반품" */
  function partialRefundIntent(t) {
    if (!/(환불|취소)/.test(t)) return null;
    if (!/(부분\s*환불|일부\s*환불|중\s*[\d,]+\s*(?:만|천)?\s*원|\d[\d,]*\s*(?:만|천)?\s*원\s*(?:만|만큼|어치)|일부만|부분만|일부 취소|부분 취소)/.test(t)) return null;
    if (/(썼고|했고|하고|넣고|먹고)/.test(t)) return null;
    var work = String(t);
    // 돌려준 품목을 말했으면 먼저 떼어 둔다 ("감자탕 한개 반품" → items, 나머지에서 키워드 추출)
    var items = [];
    var im = /([가-힣A-Za-z0-9]+)\s*(한|하나|두|둘|세|셋|네|\d+)\s*(?:개|입|팩|봉|병|캔|판|모|줄|통)?\s*(?:반품|환불|빼고|빼|돌려)/.exec(work);
    if (im) { var qm2 = { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4 }[im[2]] || Number(im[2]) || 1; if (im[1] && im[1].length >= 1 && !/^(?:부분|일부|전액|결제|구매|그|이|저|방금)$/.test(im[1])) { items.push({ name: im[1], qty: qm2 }); work = work.replace(im[0], ' '); } }
    var pm2 = /([가-힣A-Za-z0-9]+)\s*(?:반품|환불)했어/.exec(work.replace(/\d[\d,]*\s*(?:만|천)?\s*원/g, ' '));
    if (!items.length && pm2 && pm2[1] && !/^(?:부분|일부|결제|구매|전액|다|모두|그|이|저)$/.test(pm2[1])) { items.push({ name: pm2[1], qty: 1 }); work = work.replace(pm2[0], ' '); }
    var amounts = []; var re = /(\d[\d,]*)\s*(만|천)?\s*원/g, m;
    while ((m = re.exec(work))) { var v = parseWonLoose(m[1] + (m[2] || '')); if (v > 0) amounts.push(v); }
    if (!amounts.length) return null;
    var refund = amounts.length >= 2 ? amounts[1] : amounts[0];
    var paid = amounts.length >= 2 ? amounts[0] : 0;
    var kw = work.replace(/\d[\d,]*\s*(?:만|천)?\s*원/g, ' ')
      .replace(/(?:부분|일부|전액)\s*(?:환불|취소)(?:됐어|됐다|되었|되었어|받았어|받았|해줘|해\s*줘|돼|왔어)?/g, ' ')
      .replace(/(?:환불|취소)(?:됐어|됐다|되었|되었어|받았어|받았|해줘|해\s*줘|돼|왔어)?/g, ' ')
      .replace(/(?:^|\s)(?:방금|아까|그거|그|이|저|내|제|중|에서|에게|결제|승인|구매|지출|거|것|만|만큼|어치|한|하나|두|둘|세|셋|네|개|입|팩|봉|병|캔|판|반품|빼고|빼|돌려)(?=\s|$)/g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (normKey(kw).length < 2 && !(paid && items.length)) return null;
    return { kind: 'plus', op: 'cancel-refund', partial: true, keyword: kw, amount: paid || 0, refundAmount: refund, items: items, text: t };
  }
  function cancelRefundIntent(t) {
    var m = /(.+?)\s*(?:결제|승인|구매|지출|거)?\s*(?:가|이)?\s*(취소\s*됐|취소\s*되었|취소\s*했|취소\s*해|환불\s*됐|환불\s*되었|환불\s*받았|환불\s*해|승인\s*취소)/.exec(t);
    if (!m) return null;
    var raw = String(m[1] || '');
    if (/(썼고|했고|하고|넣고|먹고)/.test(raw)) return null;
    var am = /(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(t);
    var amount = am ? parseWonLoose(am[1] + (am[2] || '')) : 0;
    var keyword = raw.replace(/\d[\d,]*\s*(?:만|천|백)?\s*원/g, ' ').replace(/(?:^|\s)(?:방금|아까|어제|그|이|저|그거|아니야|아니|내|제)(?=\s|$)/g, ' ').trim();
    if (normKey(keyword).length < 2 && !amount) return null;
    if (/^(?:방금|아까|직전)\s*(?:거|것|그거)?\s*$/.test(keyword)) return null;
    return { kind: 'plus', op: 'cancel-refund', keyword: keyword, amount: amount, text: t };
  }

  /* ============================================================
   * 7) 주식·자산 말로 자동화
   * ============================================================ */
  function loadStocks() { return readPrefix('asset_stk_').map(function (e) { return { key: e.key, obj: e.obj }; }).filter(function (x) { return x.obj && x.obj.id && !x.obj.deleted; }); }
  function loadBrokers() { var a = gj('pjs_broker_v1', []); return Array.isArray(a) ? a : []; }
  function saveBrokers(a) { sj('pjs_broker_v1', a); }
  function brokerFor(stock, typeHint) {
    var bs = loadBrokers();
    var acct = String((stock && (stock.account || stock.broker || stock.group)) || typeHint || '');
    var b = bs.filter(function (x) { return acct && (String(x.name).indexOf(acct) >= 0 || String(x.type) === acct); })[0];
    if (!b) b = bs[0];
    if (!b) { b = { id: 'broker_default', name: '기본 증권 예수금', type: /연금|IRP|ISA/i.test(acct) ? acct : '위탁', deposit: 0 }; bs.push(b); saveBrokers(bs); }
    return b;
  }
  function findStock(text) {
    var stks = loadStocks(); if (!stks.length) return [];
    var nt = normKey(text);
    return stks.filter(function (x) {
      var nk = normKey(x.obj.name || ''), sym = String(x.obj.symbol || '').toUpperCase();
      if (sym && nt.indexOf(sym.toLowerCase()) >= 0) return true;
      if (!nk) return false;
      if (nt.indexOf(nk) >= 0 || nk.indexOf(nt) >= 0) return true;
      var core = nk.replace(/(주식|보통주|전자|우선주)/g, '');
      return core.length >= 2 && nt.indexOf(core) >= 0;
    });
  }
  function stockBuyIntent(t) {
    if (/(기프티콘|상품권|금액권|커피|아메리카노)/.test(t)) return null;
    var m = /(.+?)\s*(\d+(?:\.\d+)?)\s*주\s*(?:를|을|의)?\s*(?:(\d[\d,]*)\s*(?:원|달러|\$)\s*(?:에|로)?\s*)?(샀어|샀다|샀음|샀|매수했어|매수|추가\s*매수|물타기|담았어|매입)/.exec(t);
    if (!m) return null;
    var price = m[3] ? Number(String(m[3]).replace(/,/g, '')) : 0;
    return { kind: 'plus', op: 'stock-buy', name: String(m[1]).replace(/(?:방금|아까|제|내)?\s*$/,'').trim(), qty: Number(m[2]), price: price, text: t };
  }
  function stockSellIntent(t) {
    if (/(기프티콘|상품권)/.test(t)) return null;
    var m = /(.+?)\s*(\d+(?:\.\d+)?)\s*주\s*(?:를|을|의)?\s*(?:(\d[\d,]*)\s*(?:원|달러|\$)\s*(?:에|로)?\s*)?(팔았어|팔았다|팔았|매도했어|매도|매도해|팔아줘|매각)/.exec(t);
    if (!m) return null;
    var price = m[3] ? Number(String(m[3]).replace(/,/g, '')) : 0;
    return { kind: 'plus', op: 'stock-sell', name: String(m[1]).trim(), qty: Number(m[2]), price: price, text: t };
  }
  function stockDivIntent(t) {
    if (!/(배당|배당금|분배금)/.test(t)) return null;
    if (!/(들어왔|받았|입금|주는|들어|지급|재투자|예수금)/.test(t) && !/(\d[\d,]*\s*(?:만|천)?\s*원)/.test(t)) return null;
    var am = /(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(t);
    var nm = /(.+?)\s*(?:배당|배당금|분배금)/.exec(t);
    return { kind: 'plus', op: 'stock-div', name: nm ? String(nm[1]).replace(/^.*?(?:방금|오늘|어제)/, '').trim() : '', amount: am ? parseWonLoose(am[1] + (am[2] || '')) : 0, reinvest: /재투자|예수금|사줘/.test(t), text: t };
  }
  function stockRuleIntent(t) {
    var m = /(매일|매주|매월|매달)\s*(?:(\d+)\s*주\s*)?(.+?)\s*(\d+)\s*주\s*(?:를|을)?\s*(?:자동|적립|모아|모으|사줘|매수|사게)/.exec(t);
    if (!m) return null;
    var name = String(m[3] || '').replace(/(?:요일|월요일|화요일|수요일|목요일|금요일|토요일|일요일)?\s*(?:에|마다)?\s*/g, ' ').trim();
    var day = /(월|화|수|목|금|토|일)요일/.exec(t);
    return { kind: 'plus', op: 'stock-rule', cycle: m[1], day: day ? day[0] : '', name: name, qty: Number(m[4]), text: t };
  }
  function stockRunIntent(t) {
    if (!/(자동\s*(?:매수|적립|모으기)|적립식)\s*(?:실행|해\s*줘|해|돌려|시작)|오늘\s*(?:자동\s*)?(?:매수|적립)|적립\s*실행/.test(t)) return null;
    return { kind: 'plus', op: 'stock-run', text: t };
  }
  function stockDepositIntent(t) {
    if (!/(예수금|증권\s*현금|계좌\s*현금)/.test(t)) return null;
    if (!/(얼마|알려|있어|남았|부족|정리|보여|현황)/.test(t)) return null;
    return { kind: 'plus', op: 'stock-deposit', text: t };
  }
  function stockTotalIntent(t) {
    var m = /(?:주식|투자|자산)\s*(?:총액|전체\s*금액)?\s*(?:모드)?\s*(?:을|를|은|은요)?\s*(\d[\d,]*)\s*(억|천만|백만|만|천|백)?\s*원?/.exec(t);
    if (!m) return null;
    if (!/(총액|총액\s*모드|한\s*번에|귀찮|간단|전체\s*금액)/.test(t) && !/주식\s*(?:총액|전체)\s*\d/.test(t)) return null;
    var tm = /(\d[\d,]*)\s*(억|천만|백만|만|천|백)?\s*원/.exec(t);
    return { kind: 'plus', op: 'stock-total', amount: tm ? parseWonLoose(tm[1] + (tm[2] || '')) : parseWonLoose(m[1] + (m[2] || '')), text: t };
  }

  /* ============================================================
   * 8) 기프티콘 · 휴지통 · 검색 · 내보내기 · 기타 말 명령
   * ============================================================ */
  function giftoIntent(t) {
    if (/(복합결제|\+\s*(?:카드|현금|페이))/.test(t)) return null;
    var hasG = /(기프티콘|깊콘|금액권|상품권|모바일\s*쿠폰)/.test(t);
    if (!hasG) {
      var gifts0 = loadGifts(); var act0 = gifts0.filter(function (g) { return g.status === 'active' && normKey(g.name) && normKey(t).indexOf(normKey(g.name).split(' ')[0]) >= 0 && /(썼어|사용했어|사용|쓸게|완료)/.test(t); })[0];
      if (act0) return { kind: 'plus', op: 'gifticon-use', name: act0.name, text: t };
      if (/쿠폰/.test(t) && /(남았|있어|몇|목록|알려)/.test(t) && !/(카드|할인|적립|포인트)/.test(t)) return { kind: 'plus', op: 'gifticon-list', text: t };
      return null;
    }
    var am = /(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(t);
    if (/(있어|남았|몇|뭐|목록|언제까지|알려|확인|보여|얼마나)/.test(t) && !/(샀|받았|등록|추가|넣어)/.test(t)) {
      return { kind: 'plus', op: 'gifticon-list', text: t };
    }
    if (/(샀|구매|샀어)/.test(t)) {
      var faceM = /(\d[\d,]*)\s*(만|천|백)?\s*원\s*권/.exec(t);
      var face = faceM ? parseWonLoose(faceM[1] + (faceM[2] || '')) : (am ? parseWonLoose(am[1] + (am[2] || '')) : 0);
      var paid = am ? parseWonLoose(am[1] + (am[2] || '')) : face;
      if (faceM && am && faceM.index !== am.index) { paid = am ? parseWonLoose(am[1] + (am[2] || '')) : face; }
      else if (faceM) { paid = face; }
      var nm0 = t.replace(/\d[\d,]*(?:만|천|백)?\s*원/g, ' ').replace(/(?:기프티콘|깊콘|금액권|상품권|샀어|샀|구매|구매했어|에|으로|로|를|을|권)/g, ' ').replace(/\s+/g, ' ').trim() || '기프티콘';
      return { kind: 'plus', op: 'gifticon-add', name: nm0, face: face || paid, paid: paid, expiry: parseDateTextLoose(t), text: t };
    }
    if (/(썼어|쓸게|쓰자|사용했어|사용|선물했어|준다|줬어|완료)/.test(t)) {
      if (/(선물|줬)/.test(t)) {
        var nmG = t.replace(/(?:기프티콘|깊콘)[^가-힣A-Za-z0-9]*/g, ' ').replace(/(?:을|를|이|가)?\s*(?:선물했어|선물|줬어|준다|하기)/g, ' ').replace(/\s+/g, ' ').trim();
        return { kind: 'plus', op: 'gifticon-add', name: nmG || '선물 기프티콘', face: 0, paid: 0, gift: true, expiry: parseDateTextLoose(t), text: t };
      }
      var nmU = t.replace(/(?:기프티콘|깊콘)[^가-힣A-Za-z0-9]*/g, ' ').replace(/(?:을|를|이|가)?\s*(?:썼어|쓸게|쓰자|사용했어|사용|완료|해)/g, ' ').replace(/\s+/g, ' ').trim();
      return { kind: 'plus', op: 'gifticon-use', name: nmU, text: t };
    }
    // 등록: "스타벅스 아메리카노 기프티콘 1월 5일까지 4,500원"
    var nmA = t.replace(/(?:기프티콘|깊콘)/g, ' ').replace(/\d[\d,]*(?:만|천|백)?\s*원/g, ' ').replace(/\d{1,2}\s*월\s*\d{1,2}\s*일(?:까지)?/g, ' ').replace(/(?:등록|추가|넣어|받았어|받았|기록|줘)/g, ' ').replace(/\s+/g, ' ').trim();
    if (nmA) return { kind: 'plus', op: 'gifticon-add', name: nmA, face: am ? parseWonLoose(am[1] + (am[2] || '')) : 0, paid: 0, expiry: parseDateTextLoose(t), text: t };
    return null;
  }
  function parseDateTextLoose(t) {
    var m = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(String(t || ''));
    if (m) { var now = new Date(); var y = now.getFullYear(); var d = new Date(y, Number(m[1]) - 1, Number(m[2]), 12); if (d.getTime() < now.getTime() - 86400000 * 30) d = new Date(y + 1, Number(m[1]) - 1, Number(m[2]), 12); return isoOf(d); }
    var m2 = /(\d{4})-(\d{2})-(\d{2})/.exec(String(t || '')); if (m2) return m2[0];
    var m3 = /(\d{1,2})\/(\d{1,2})/.exec(String(t || '')); if (m3) { var now2 = new Date(); return isoOf(new Date(now2.getFullYear(), Number(m3[1]) - 1, Number(m3[2]), 12)); }
    if (/내일까지/.test(t)) return addIso(todayIso(), 1);
    if (/오늘까지/.test(t)) return todayIso();
    return '';
  }
  function giftoDday(g) { if (!g || !g.expiry) return null; return diffDays(g.expiry); }
  function activeGifts() { return loadGifts().filter(function (g) { return g && g.status !== 'used' && g.status !== 'gift'; }); }

  function trashListIntent(t) {
    if (/휴지통/.test(t)) return { kind: 'plus', op: 'trash-list', text: t };
    if (/(?:지운|삭제한|없앤)\s*(?:거|것|항목)?\s*(?:살려|복구|되돌려|돌려)/.test(t) || /^아까\s*지운/.test(t)) return { kind: 'plus', op: 'trash-restore', text: t };
    return null;
  }
  function bigFontIntent(t) {
    if (/(글씨|글자|폰트).*(키워|크게|키우|확대)|잘\s*안\s*보여|큰\s*글씨/.test(t)) return { kind: 'plus', op: 'bigfont', on: true, text: t };
    if (/(글씨|글자|폰트).*(원래|작게|돌려|기본)/.test(t)) return { kind: 'plus', op: 'bigfont', on: false, text: t };
    return null;
  }
  function loanIntent(t) {
    if (!/(대출|원리금|모기지|신용대출|주택대출)/.test(t)) return null;
    if (!/(원금|이자)/.test(t)) return null;
    if (!/(상환|갚|나갔|빠졌|출금|결제|이체|냈)/.test(t)) return null;
    var am = /(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(t);
    if (!am) return null;
    return { kind: 'plus', op: 'loan', principal: /원금/.test(t), interest: /이자/.test(t), amount: parseWonLoose(am[1] + (am[2] || '')), text: t };
  }
  function csvIntent(t) {
    if (!/(엑셀|CSV|csv|내보내|추출)/.test(t)) return null;
    if (!/(내보내|추출|저장|만들어|파일)/.test(t)) return null;
    return { kind: 'plus', op: 'csv', business: /(사업|세무|부가세|종소세|경비)/.test(t), text: t };
  }
  function searchIntent(t) {
    var m = /^(?:전체|통합|통째로|한번에)\s*검색(?:\s*[:：]?\s*(.+))?$/.exec(t) || /^(.+?)\s*(?:전체|통합)\s*검색(?:\s*해)?$/.exec(t);
    if (!m) return null;
    var q = String(m[1] || '').replace(/(?:해|줘|해\s*줘|찾아)$/g, '').trim();
    if (!q) return { kind: 'plus', op: 'answer', title: '🔎 통합 검색', lines: ['☰ 전체 메뉴 맨 위 검색창에 찾을 단어를 넣어 보세요. 또는 “전체 검색 우유”처럼 말해 주세요.'] };
    return { kind: 'plus', op: 'search', q: q, text: t };
  }
  function taxTypeIntent(t) {
    if (!/(직장인|자영업|프리랜서|본업\s*\+?\s*부업|은퇴|연금\s*생활|가계부만|세무\s*유형|사용자\s*유형)/.test(t)) return null;
    if (!/(으로|로|설정|골라|선택|해\s*줘|이야|모드)/.test(t)) return null;
    var type = /자영업|프리랜서|사업/.test(t) ? 'business' : (/본업|부업/.test(t) ? 'both' : (/(은퇴|연금)/.test(t) ? 'retired' : (/가계부만/.test(t) ? 'basic' : 'employee')));
    return { kind: 'plus', op: 'tax-type', type: type, text: t };
  }

  /* ============================================================
   * 9) 복합 명령(3중) — record + record + query + 중간 번복
   * ============================================================ */
  function richMultiIntent(t) {
    if (!/(하고|했고|하고서|했는데|또|그리고|먹었고|꺼내고|보냈고|샀고|썼고|넣고)\s/.test(t)) return null;
    // 질문·명령 절이 하나 이상 있어야
    var parts = t.split(/\s*(?:,\s+|그리고\s+|또\s+|하고서\s+|하고\s+|했고\s+|했는데\s+|먹었고\s+|꺼내고\s+|보냈고\s+|샀고\s+|썼고\s+|넣고\s+|적고\s+)/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (parts.length < 2) return null;
    var qCount = parts.filter(function (p) { return /(얼마|얼매|뭐|뭔|몇|어떻게|알려|있어|없어|언제|누구|남았|어때|\?|？|지지|야\?|까\?)/.test(p) && !/\d[\d,]*\s*(?:만|천|백)?\s*원/.test(p); }).length;
    if (parts.length === 2 && qCount > 0 && /기록하고/.test(t)) return null;
    if (parts.length < 3 && !qCount && !/\d/.test(parts[0])) return null;
    if (!qCount && parts.length === 2 && !/\d/.test(parts[1])) return null;
    if (/\d/.test(parts[0]) === false && parts.filter(function (p) { return /\d/.test(p); }).length < 2) return null;
    return { kind: 'plus', op: 'multi', parts: parts, text: t };
  }

  /* ============================================================
   * 10) preInterpret — 기존 두뇌보다 먼저 잡아야 하는 새 패턴
   * ============================================================ */

  /* ============================================================
   * 10-b) 통합 보조 해석 — 기록 문장 보강 · 재고/지갑/다른 탭 즉답
   * ============================================================ */
  function cleanTitleOf(t) {
    var x = String(t || '');
    x = x.replace(/\d[\d,]*\s*(?:만|천|백|억)?\s*원/g, ' ');
    x = x.replace(/(?:어제|오늘|그저께|그끄저께|\d+일\s*전|\d{1,2}\s*월\s*\d{1,2}\s*일|방금|아까|이따가?|오늘\s*저녁)/g, ' ');
    x = x.replace(/(?:신용카드|체크카드|현금|계좌이체|간편결제|지역화폐|[가-힣A-Za-z]{1,8}\s*카드|[가-힣]{1,8}\s*페이|페이머니|여수페이|법인\s*카드)/g, ' ');
    x = x.replace(/(?:사업\s*경비|사업경비|업무용|영업용)/g, ' ');
    x = x.replace(/(?:으로|로|에서|한테|에게)\s*$/g, ' ');
    x = x.replace(/(?:^|\s)(?:으로|로|에서|에|한테|에게|이|가|을|를|은|는|도|만|좀)(?=\s|$)/g, ' ');
    x = x.replace(/(?:이체했어|송금했어|보냈어|결제했어|복합결제했어|상환했어|기록해\s*줘|추가해\s*줘|썼어|썼다|샀어|샀다|냈어|냈다|결제|나갔어|빠졌어|출금|이체|송금|상환|기록|마셨다|먹었어|질렀어|시켰어|시켰어요|주문했어|주문했어요|나왔어|나왔어요|넣었어|넣었어요|들어왔어|들어왔어요|샀어요|썼어요|냈어요|먹었어요|마셨어요|했어)/g, ' ');
    x = x.replace(/(?:^|\s)원(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    return x || '지출';
  }
  function guessCategory(t) {
    var x = String(t || '');
    if (/(스타벅스|커피|카페|아아|라떼|아메리카노|빵집|베이커리)/.test(x)) return '카페·간식';
    if (/(이마트|농협\s*하나로|하나로마트|하나로클럽|마트|장보기|편의점|GS25|CU|세븐일레븐|식료품|청과|정육)/.test(x)) return '식재료·장보기';
    if (/(배달의민족|배민|쿠팡이츠|요기요|땡겨요|배달팁|배달)/.test(x)) return '배달·외식';
    if (/(GS칼텍스|SK에너지|주유|충전소)/.test(x)) return '주유·충전';
    if (/(쿠팡|네이버쇼핑|생활용품|쇼핑)/.test(x)) return '쇼핑';
    if (/(병원|의원|내과|치과|약국)/.test(x)) return '병원·진료';
    if (/(교보문고|영풍문고|도서|책|문구)/.test(x)) return '도서·문구';
    if (/(CGV|메가박스|롯데시네마|영화|공연)/.test(x)) return '영화·공연';
    if (/(택시|버스|지하철|카카오T|대중교통)/.test(x)) return '대중교통·택시';
    if (/(보험료|보험)/.test(x)) return '보험';
    if (/(통신비|KT|SKT|LG유플러스|휴대폰|인터넷)/.test(x)) return '통신비';
    if (/(월세|관리비|전기|가스|수도)/.test(x)) return '주거·월세';
    if (/(반려동물|사료|동물병원|펫)/.test(x)) return '반려동물';
    if (/(외식|식당|국밥|고기|치킨|한식|중식|일식|분식)/.test(x)) return '외식';
    if (/(기프티콘|상품권|금액권)/.test(x)) return '기프티콘·상품권';
    return '기타';
  }
  function guessMethod(t) {
    var x = String(t || '');
    var c4 = findCardByLast4(x); if (c4) return '신용카드';
    if (/체크카드|체크로|체크\s*카드|체크$/.test(x)) return '체크카드';
    if (/법인\s*카드/.test(x)) return '신용카드';
    if (/신용카드/.test(x)) return '신용카드';
    if (/현금/.test(x)) return '현금';
    if (/계좌\s*이체|이체/.test(x)) return '계좌이체';
    if (/지역화폐|여수페이/.test(x)) return '지역화폐';
    if (/간편결제|페이머니|페이|카카오페이|네이버페이/.test(x)) return '간편결제(페이)';
    if (/[가-힣A-Za-z]{1,8}\s*카드/.test(x)) return '신용카드';
    return '신용카드';
  }
  function recordTextIntent(t) {
    if (!t || /[?？]/.test(t)) return null;
    // 🔁 "고정비 관리비 15만원 추가해줘" 는 기록이 아니라 고정비 등록(tryFixedAdd)으로 보낸다
    if (/^(?:고정비|구독|정기|매달\s*나가는)/.test(String(t)) && /(추가|등록|넣어|시작)/.test(String(t)) && /(\d[\d,]*\s*(?:만|천|백)?\s*원)/.test(String(t))) return null;
    // 🗣️ v1.0.212 — "오천원짜리 김밥"·"만오천원 치킨"처럼 동사 없이 금액+품목만 말해도 지출로 기록
    t = String(t).replace(/(\d[\d,]*\s*(?:만|천|백)?\s*원)\s*짜리/g, '$1');
    if (/(얼마|몇\s*|뭐\s|뭔|어디|언제|누구|알려|보여|찾아|검색|추천|왜|리포트|합계|총액|평균)/.test(t)) return null;
    if (/(냉장고|냉동|팬트리|약\s*추가|영양제\s*추가|유통기한|소비기한)/.test(t)) return null;
    if (/(할인|깎|에누리|N빵|엔빵|나눠|내\s*몫|몫만|더치페이|터치페이)/.test(t)) return null;
    var hasAmt = /(\d[\d,]*\s*(?:만|천|백)?\s*원)/.test(t);
    if (!hasAmt) return null;
    var amountTail = /\d[\d,]*\s*(?:만|천|백)?\s*원\s*(?:짜리)?(?:\s+[가-힣A-Za-z0-9]{1,12})*\s*$/.test(t) && t.replace(/\s+/g, '').length > 4;
    var tailVerb = /(썼어|썼다|썼어요|샀어|샀다|샀어요|냈어|냈다|냈어요|결제했어|결제했어요|결제|출금|이체|이체했어|송금했어|보냈어|나갔어|나왔어|나왔어요|빠졌어|상환|먹었어|먹었다|먹었어요|마셨어|마셨다|마셨어요|상환했어|납부했어|납부|기록해\s*줘|기록|질렀어|먹었어|먹었어요|마셨어|마셨어요|복합결제했어|시켰어|시켰어요|주문했어|주문했어요|넣었어|넣었어요|썼음|샀음|결제함|냄|시킴|먹음)\s*$/.test(t) || /(할부|무이자)\s*\d{0,2}\s*(?:개월|개월\s*할부)?\s*$/.test(t) || /(카드\s*대금|결제\s*출금|카드값)\s*$/.test(t);
    var tailNoun = /(회비|월세|관리비|통신비|보험료|적금|청약|세금|공과금|학원비|주유비|교통비|주차비|병원비|약값|식비|경조사비|수리비|요금|사용료)\s*(?:은|는|이|가|을|를|도)?\s*\d[\d,]*\s*(?:만|천|백)?\s*원\s*$/.test(t);
    var tailMethod = /(현금|체크카드|신용카드|계좌이체|페이머니|여수페이|간편결제|[가-힣A-Za-z]{1,8}\s*카드|\d{4}\s*카드)\s*$/.test(t);
    var biz = /(사업\s*경비|사업경비|업무용|영업용|법인\s*카드)/.test(t);
    var deliv = /(배달의민족|배민|쿠팡이츠|요기요|땡겨요|B마트|이츠마트|요마트|배민마트)/.test(t);
    var foodHint = /(?:^|\s)(김밥|국밥|커피|라떼|아메리카노|빵|버스|지하철|택시|편의점|스타벅스)(?:\s|$)/.test(t);
    if (foodHint && !/\d\s*원\s*$/.test(t)) foodHint = false;
    if (!tailVerb && !tailMethod && !biz && !deliv && !foodHint && !tailNoun && !amountTail) return null;
    // 기프티콘 복합결제
    var fields = null;
    var comp = /기프티콘\s*(\d[\d,]*)\s*원?\s*\+\s*(?:카드|현금|페이)\s*(\d[\d,]*)\s*원?/.exec(t);
    var am = /(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(t);
    var amount = am ? parseWonLoose(am[1] + (am[2] || '')) : 0;
    if (comp) {
      var g1 = parseWonLoose(comp[1]), c1 = parseWonLoose(comp[2]);
      amount = g1 + c1;
      fields = { amount: amount, giftApplied: g1, cardPaid: c1 };
    }
    if (!(amount > 0)) return null;
    var _dateHint = /(어제|오늘|그저께|그제|그끄저께|그끄제|\d+\s*일\s*전|\d{1,2}\s*월\s*\d{1,2}\s*일|방금|아까)/.test(t);
    var _title0 = cleanTitleOf(t);
    var _generic = /^(?:지출|원|편의점|마트|카페|택시|버스|지하철|약국|병원|커피|외식|주유|배달|쇼핑|통신비|보험|월세|관리비|카드값|카드)$/.test(_title0) || /(카드값|카드\s*대금|할부|무이자|통장|계좌|마트|하나로|시네마|백화점|아울렛|편의점|약국|주유|카페|베이커리|문고|병원|카카오|네이버|롯데|현대|삼성|우체국|GS|SK|문구점|서점|세탁소|미용실|학원|수영장|영화관|꽃집|빵집|제과점|정육점|청과|수산|철물점|세차장|독서실|헬스|미용|의원|한의원)/.test(t) || !!twinCategoryOf(t);
    if (tailVerb && !_dateHint && !tailMethod && !biz && !deliv && !/[가-힣]\s*카드|현금|페이|이체|체크|통장|계좌/.test(t) && !_generic && _title0.length >= 2 && !foodHint && !tailNoun && !/(나왔어|나왔어요|넣었어|넣었어요|시켰어|시켰어요|먹었어|먹었어요|먹었다|마셨어|마셨어요|마셨다)/.test(t)) return null;
    // 날짜
    var date = todayIso();
    if (/어제/.test(t)) date = addIso(todayIso(), -1);
    else if (/그저께|그제/.test(t)) date = addIso(todayIso(), -2);
    else if (/그끄저께|그끄제/.test(t)) date = addIso(todayIso(), -3);
    else { var dnm = /(\d{1,2})\s*일\s*전/.exec(t); if (dnm) date = addIso(todayIso(), -Number(dnm[1])); else { var dm = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(t); if (dm) { var n = new Date(); date = isoOf(new Date(n.getFullYear(), Number(dm[1]) - 1, Number(dm[2]), 12)); } } }
    var title = cleanTitleOf(t);
    var cat = twinCategoryOf(t) || guessCategory(t);
    if (cat === '카드대금정산') cat = '세금·금융';
    var meth = guessMethod(t);
    var who = people()[0];
    for (var i = 0; i < people().length; i++) { if (t.indexOf(people()[i]) >= 0) { who = people()[i]; break; } }
    var isBiz = /\uc0ac\uc5c5\s*경비|사업경비|업무용|영업용|법인\s*카드/.test(t);
    if (/(카드\s*대금|결제\s*출금|카드값)/.test(t)) {
      var ct0 = String(title || '').replace(/대금/g, ' ').replace(/\s+/g, ' ').trim();
      var cname0 = (loadCards().filter(function (c) { var cn = normKey(c.name).replace(/카드$/, ''); return cn && normKey(t).indexOf(cn) >= 0; })[0] || {}).name || '';
      if (cname0) ct0 = cname0;
      if (!ct0 || ct0 === '지출') ct0 = /롯데/.test(t) ? '롯데카드' : (/신한/.test(t) ? '신한카드' : '카드');
      return { kind: 'plus', op: 'record-text', fields: { date: date, type: '이체', fixed: false, category: '카드대금정산', method: '계좌이체', title: ct0 + ' 대금', amount: amount, who: who, note: '지출 아님 · 카드값 정산(통장 잔액만 차감)', nature: '카드대금정산' }, text: t };
    }
    // 은행 입출금(농협 vs 농협 하나로마트 분리) → 이체로 분류
    if (/(농협은행|NH\s*농협|농협(?!\s*하나로)|카카오\s*뱅크|카카오뱅크|카뱅|우체국\s*예금|우리은행|국민은행|KB국민|신한은행|하나은행|토스뱅크|케이뱅크)/.test(t) && !/(하나로\s*마트|하나로마트|하나로클럽|NH\s*하나로|마트|편의점|카페|스타벅스|주유|주차|보험|카드값|카드\s*대금|결제\s*출금|카드\s*결제)/.test(t)) {
      return { kind: 'plus', op: 'record-text', fields: { date: date, type: '이체', fixed: false, category: '이체', method: '계좌이체', title: (title === '지출' ? '은행 이체' : title), amount: amount, who: who, note: '은행 입출금(이체) 자동 분류 · 지출 아님', nature: '저축·이체' }, text: t };
    }
    // 카드 대금 정산 분리
    if (/(카드\s*대금|결제\s*출금|카드값)/.test(t)) {
      var ct2 = String(title || '').replace(/대금/g, ' ').replace(/\s+/g, ' ').trim();
      if (!ct2 || ct2 === '지출') ct2 = /롯데/.test(t) ? '롯데카드' : (/신한/.test(t) ? '신한카드' : '카드');
      return { kind: 'plus', op: 'record-text', fields: { date: date, type: '이체', fixed: false, category: '카드대금정산', method: '계좌이체', title: ct2 + ' 대금', amount: amount, who: who, note: '지출 아님 · 카드값 정산(통장 잔액만 차감)', nature: '카드대금정산' }, text: t };
    }
    // 할부
    var instM = /(무이자\s*)?할부\s*(\d{1,2})\s*개?\s*월?|(무이자\s*)?(\d{1,2})\s*(?:개월|개월\s*할부)/.exec(t);
    var note = '';
    if (instM) {
      var free = /무이자/.test(t);
      note = (free ? '무이자 할부 · 전월실적 제외(첫 달 1회 제외)' : '유이자 할부 · 결제월 총액 1회 실적');
      title = title.replace(/무이자|할부|\d{1,2}\s*(?:개월|개월\s*할부)/g, ' ').replace(/\s+/g, ' ').trim() || '지출';
    }
    if (fields) note += (note ? ' · ' : '') + '기프티콘 ' + won(fields.giftApplied) + '+카드 ' + won(fields.cardPaid) + ' 복합결제';
    if (isBiz) note += (note ? ' · ' : '') + '사업 경비';
    if (/(기프티콘|상품권|금액권)/.test(t)) { title = title.replace(/기프티콘|상품권|금액권/g, ' ').trim() || '기프티콘'; }
    return { kind: 'plus', op: 'record-text', fields: { date: date, type: '지출', fixed: false, category: cat, method: meth, title: title, amount: amount, who: who, note: note || '감자 자동 메모', nature: isBiz ? '사업경비' : '개인소비', giftApplied: fields ? fields.giftApplied : undefined, cardPaid: fields ? fields.cardPaid : undefined }, text: t };
  }
  function firstWordNorm(nm) { return normKey(String(nm || '').split(/\s+/)[0]); }
  function edit1(a, b) { a = String(a || ''); b = String(b || ''); if (Math.abs(a.length - b.length) > 1) return 3; if (a === b) return 0; var dp = []; for (var i = 0; i <= a.length; i++) dp[i] = [i]; for (var j = 0; j <= b.length; j++) dp[0][j] = j; for (var i2 = 1; i2 <= a.length; i2++) for (var j2 = 1; j2 <= b.length; j2++) dp[i2][j2] = Math.min(dp[i2-1][j2] + 1, dp[i2][j2-1] + 1, dp[i2-1][j2-1] + (a[i2-1] === b[j2-1] ? 0 : 1)); return dp[a.length][b.length]; }
  function inventoryQuickQuery(t) {
    if (/(남았어|남았잖아|먹었어|썼어|써버렸어)\s*\??$/.test(t)) return null;
    if (/(휴지통|버리|정리|계약|계산|약속|확약|임박|상하|상한|유통|소비기한|곧|떨어|부족|모자|기준|몇\s*시|시간|복용|먹어|먹었|최저가|할인)/.test(t)) return null;
    if (!/(뭐|있어|있나|몇|개수|남은|남았|보여|알려)/.test(t)) return null;
    var nq = normKey(t);
    var targets = [];
    loadFridge().forEach(function (f) { if (/waste|consumed/.test(String(f.kind || '') + String(f.status || ''))) return; targets.push({ kind: 'fridge', name: f.name, qty: f.qty, extra: f.expiry ? (f.expiry + (f.expiryEstimated ? ' (자동 추정)' : '')) : '', tab: 'fridge' }); });
    loadPantry().forEach(function (f) { targets.push({ kind: 'pantry', name: f.name, qty: f.qty, extra: f.loc || '', tab: 'pantry' }); });
    loadMed().forEach(function (f) { targets.push({ kind: 'med', name: f.name, qty: '', extra: f.times || '', tab: 'med' }); });
    var hit = targets.filter(function (x) { var w = firstWordNorm(x.name); return w && w.length >= 1 && nq.indexOf(w) >= 0; });
    if (!hit.length && /(폴릭|엽산|오메가|비타민)/.test(t)) hit = targets.filter(function (x) { var w = firstWordNorm(x.name); return w && (edit1(t.replace(/[^가-힣]/g, '').slice(0, 3), w.slice(0, 3)) <= 1 || nq.indexOf(w.slice(0, 2)) >= 0); });
    if (!hit.length && /(휴지|화장지|두루마리)/.test(t)) hit = targets.filter(function (x) { return /(휴지|화장지)/.test(x.name); });
    if (hit.length) {
      if (hit.length > 1 && /(뭐|전체|목록|재고)/.test(t) && /(팬트리|냉장고|약)/.test(t)) {
        var tab = /팬트리/.test(t) ? 'pantry' : (/약|영양제/.test(t) ? 'med' : 'fridge');
        var bob = targets.filter(function (x) { return x.tab === tab; });
        var lbl = tab === 'pantry' ? '📦 팬트리' : (tab === 'med' ? '💊 약·영양제' : '🧊 냉장고');
        return { kind: 'plus', op: 'answer', icon: tab === 'pantry' ? '📦' : (tab === 'med' ? '💊' : '🧊'), title: lbl + ' 재고 ' + bob.length + '개', lines: bob.slice(0, 10).map(function (x) { return '· ' + x.name + (x.qty !== '' && x.qty != null ? ' ' + x.qty + '개' : '') + (x.extra ? ' · ' + x.extra : ''); }), focus: { tab: tab } };
      }
      return { kind: 'plus', op: 'answer', icon: hit[0].kind === 'med' ? '💊' : (hit[0].kind === 'pantry' ? '📦' : '🧊'), title: (hit[0].kind === 'med' ? '💊 ' : (hit[0].kind === 'pantry' ? '📦 ' : '🧊 ')) + hit[0].name + (hit[0].qty !== '' && hit[0].qty != null ? ' — ' + hit[0].qty + '개 남았어요' : (hit[0].extra ? ' — ' + hit[0].extra : ' 있어요')), lines: hit.map(function (x) { return '· ' + x.name + (x.qty !== '' && x.qty != null ? ' ' + x.qty + '개' : '') + (x.extra ? ' · ' + x.extra : ''); }), focus: { tab: hit[0].tab } };
    }
    if (/(팬트리|냉장고|약|영양제).*(재고|목록|뭐|보여)/.test(t)) {
      var tab2 = /팬트리/.test(t) ? 'pantry' : (/약|영양제/.test(t) ? 'med' : 'fridge');
      var bob2 = targets.filter(function (x) { return x.tab === tab2; });
      if (bob2.length) return { kind: 'plus', op: 'answer', icon: tab2 === 'pantry' ? '📦' : (tab2 === 'med' ? '💊' : '🧊'), title: (tab2 === 'pantry' ? '📦 팬트리' : (tab2 === 'med' ? '💊 약·영양제' : '🧊 냉장고')) + ' 재고 ' + bob2.length + '개', lines: bob2.slice(0, 10).map(function (x) { return '· ' + x.name + (x.qty !== '' && x.qty != null ? ' ' + x.qty + '개' : '') + (x.extra ? ' · ' + x.extra : ''); }), focus: { tab: tab2 } };
    }
    return null;
  }
  function walletQuickQuery(t) {
    if (!/(페이머니|여수페이|페이\s*잔액|페이\s*남|페이|충전\s*페이)/.test(t)) return null;
    if (!/(남은\s*돈|잔액|얼마|남았|있어|현황)/.test(t)) return null;
    var ws = loadWallets(); if (!ws.length) return null;
    var nq = normKey(t);
    var hit = ws.filter(function (x) { var wn = normKey(x.obj.name); return wn && nq.indexOf(wn) >= 0; });
    if (/페이\s*뭐니/.test(t)) hit = ws.filter(function (x) { return /페이머니/.test(x.obj.name); });
    if (hit.length >= 1) return { kind: 'plus', op: 'answer', icon: '💳', title: '💳 ‘' + hit[0].obj.name + '’ 잔액 ' + won(hit[0].obj.balance), lines: hit.map(function (x) { return '· ' + x.obj.name + ' ' + won(x.obj.balance) + (x.obj.owner ? ' · ' + x.obj.owner : ''); }), focus: { tab: 'ledger' } };
    var tot = ws.reduce(function (a, x) { return a + (Number(x.obj.balance) || 0); }, 0);
    return { kind: 'plus', op: 'answer', icon: '💳', title: '💳 충전 페이 잔액 합계 ' + won(tot), lines: ws.map(function (x) { return '· ' + x.obj.name + ' ' + won(x.obj.balance) + (x.obj.owner ? ' · ' + x.obj.owner : ''); }), focus: { tab: 'ledger' } };
  }
  function addItemIntent(t) {
    var m = /^(.+?)\s*(?:냉장고에\s*)?(?:추가해\s*줘|추가|넣어\s*줘|넣어|담아\s*줘|담아|등록해\s*줘|등록해?)\s*$/.exec(String(t || ''));
    var bought = false;
    if (!m) {
      // 🛒 v1.0.212 — "불닭떡볶이 2개 샀어"·"우유 1개 샀어" (금액 없이 산 품목) → 냉장/팬트리 입고
      var bm = /^(.+?)\s*(?:을|를)?\s*(\d{1,2}|한|두|세|네|다섯)\s*(?:개|팩|봉지|봉|병|캔|입|모|포|줄|통)\s*(?:샀어|샀다|샀어요|샀음|구매했어|구매했어요|사왔어|사왔어요)\s*$/.exec(String(t || ''));
      if (bm) { m = [t, bm[1] + ' ' + bm[2] + (bm[3] || '')]; bought = true; }
    }
    if (!m) return null;
    var name = String(m[1] || '').trim();
    if (!name || /(고정비|구독|정기|카드|통장|계좌|기프티콘|태그|할부|예산|목표|약속|일정|메모)/.test(name)) return null;
    if (/(\d[\d,]*\s*(?:만|천|백)?\s*원)/.test(name)) return null;
    var km = /^(구운란|계란|달걀|우유|두부|대파|김치|사과|요거트|치즈|버터|라면|쌀|참치캔|화장지|휴지|구운난)$/.test(name.replace(/\s+/g, ''));
    if (!km && bought) km = /(떡볶이|라면|우유|계란|두부|김치|사과|배|요거트|치즈|버터|쌀|참치|화장지|휴지|빵|과자|음료|콜라|사이다|생수|커피|우유|닭|돼지|소고기|고기|과일|채소|시리얼|소스|장)/.test(name);
    if (!km) {
      var inFridge = loadFridge().some(function (x) { return firstWordNorm(x.name) === firstWordNorm(name); });
      var inPantry = loadPantry().some(function (x) { return firstWordNorm(x.name) === firstWordNorm(name); });
      if (!inFridge && !inPantry) return null;
    }
    var nm = name.replace(/^구운란$/, '구운란');
    return { kind: 'plus', op: 'add-item', name: nm, text: t };
  }
  function otherQuickQuery(t) {
    if (/\d[\d,]*\s*(?:만|천|백)?\s*원/.test(t)) return null;
    if (!/(\?|？|목록|보여|알려|있어|있나|얼마|언제|누구|며칠|뭐|정보|상태|확인|만기|검사|정비)/.test(t)) return null;
    if (/(경조사|축의금|조의금|모임)/.test(t) && /(목록|내역|보여|알려|있어|확인)/.test(t)) {
      var gs = readPrefix('evgift_').map(function (e) { return e.obj; }).filter(function (g) { return g && g.name; });
      if (!gs.length) return { kind: 'plus', op: 'answer', icon: '🎁', title: '🎁 경조사 기록이 없어요', lines: ['🎁 경조사·모임 탭에서 추가해 주세요.'], focus: { tab: 'events' } };
      return { kind: 'plus', op: 'answer', icon: '🎁', title: '🎁 경조사 기록 ' + gs.length + '건 · ' + won(gs.reduce(function (a, g) { return a + (Number(g.amount) || 0); }, 0)), lines: gs.slice(0, 8).map(function (g) { return '· ' + (g.date || '') + ' ' + g.name + ' ' + won(g.amount || 0) + (g.dir === 'recv' ? ' (받음)' : ' (보냄)'); }), focus: { tab: 'events' } };
    }
    if (/(생신|생일)/.test(t) && /(목록|보여|있어|있나|며칠)/.test(t) && !/(다음|누구|언제)/.test(t)) {
      var ps = readPrefix('parent_').map(function (e) { return e.obj; }).filter(function (p) { return p && p.name && !p.deleted && (p.mmdd || p.bday); });
      if (!ps.length) return { kind: 'plus', op: 'answer', icon: '🎂', title: '🎂 등록된 생신이 없어요', lines: ['🎁 경조사·모임 탭에서 추가해 주세요.'], focus: { tab: 'events' } };
      return { kind: 'plus', op: 'answer', icon: '🎂', title: '🎂 등록된 생신 ' + ps.length + '개', lines: ps.map(function (p) { return '· ' + p.name + ' ' + (p.mmdd || p.bday) + ' (' + (p.calType || '양력') + ')'; }), focus: { tab: 'events' } };
    }
    if (/(차량|자동차|내\s*차|아반떼)/.test(t) && /(정보|상태|관리|보여|알려|확인|만기|검사|정비)/.test(t)) {
      var car = gj('car_info', null); if (!car) return null;
      var lines = [];
      if (car.model) lines.push('차량: ' + car.model);
      if (car.insExp) lines.push('자동차보험 만기 ' + car.insExp + ' (' + (diffDays(car.insExp) == null ? '' : (diffDays(car.insExp) >= 0 ? 'D-' + diffDays(car.insExp) : Math.abs(diffDays(car.insExp)) + '일 지남')) + ')');
      if (car.inspExp) lines.push('정기검사 ' + car.inspExp + ' (' + (diffDays(car.inspExp) >= 0 ? 'D-' + diffDays(car.inspExp) : '지남') + ')');
      if (car.nextService) lines.push('다음 정비 ' + car.nextService);
      return { kind: 'plus', op: 'answer', icon: '🚗', title: '🚗 ' + (car.model || '내 차') + ' 관리 정보', lines: lines, focus: { tab: 'car' } };
    }
    if (/(우리집|집|임대차|전세|계약)/.test(t) && /(정보|상태|보여|알려|확인)/.test(t)) {
      var lease = gj('home_lease', null); if (!lease) return null;
      var dep = lease.depositAmount != null ? Number(lease.depositAmount) : (Number(String(lease.deposit || '').replace(/[^0-9]/g, '')) || 0);
      var ll = [(lease.contractType || '') + ' · ' + (lease.name || lease.address || ''), '보증금 ' + won(dep) + (Number(lease.monthlyRent) > 0 ? ' · 월세 ' + won(lease.monthlyRent) : '')];
      if (lease.endDate) ll.push('계약 기간 ' + (lease.startDate || '?') + ' ~ ' + lease.endDate + ' (' + (diffDays(lease.endDate) >= 0 ? 'D-' + diffDays(lease.endDate) : '만료') + ')');
      return { kind: 'plus', op: 'answer', icon: '🏠', title: '🏠 ' + (lease.name || lease.address || '우리집') + ' 계약 정보', lines: ll, focus: { tab: 'home' } };
    }
    if (/(보험)/.test(t) && /(목록|보여|알려|가입|뭐)/.test(t)) {
      var ins = readPrefix('ins_').map(function (e) { return e.obj; }).filter(function (o) { return o && o.name && !o.deleted; });
      if (!ins.length) return null;
      return { kind: 'plus', op: 'answer', icon: '🛡️', title: '🛡️ 가입 보험 ' + ins.length + '건', lines: ins.map(function (o) { return '· ' + o.name + ' · ' + (o.company || '') + ' · ' + (o.owner || '') + ' · ' + won(o.premium || 0) + (o.endDate ? ' · 만기 ' + o.endDate : ''); }), focus: { tab: 'ins' } };
    }
    return null;
  }
  function stockSummaryQuery(t) {
    if (!/(주식|투자|자산|포트폴리오)/.test(t)) return null;
    if (!/(평가액|수익|총액|얼마나|show|보여|알려|현황)/.test(t)) return null;
    if (/(총액\s*모드|으로\s*입력|설정해|넣어)/.test(t)) return null;
    var stks = loadStocks(); if (!stks.length) return null;
    var val = 0, cost = 0;
    var mkt = gj('asset_market_cache', {}) || {}; var quotes = mkt.quotes || {};
    var lines = stks.map(function (x) { var o = x.obj; var q = quotes[String(o.symbol || '').toUpperCase()] || null; var p = q && q.price != null ? Number(q.price) : Number(o.avgKrw || o.avgPrice || 0); var v = Math.round(p * (Number(o.qty) || 0)); var c = Math.round(Number(o.avgKrw || o.avgPrice || 0) * (Number(o.qty) || 0)); val += v; cost += c; return '· ' + o.name + ' ' + o.qty + '주 · 평가 ' + won(v) + (c ? ' · ' + (v - c >= 0 ? '+' : '') + won(v - c) : ''); });
    return { kind: 'plus', op: 'answer', icon: '💼', title: '💼 주식 평가액 ' + won(val) + (cost ? ' · 평가손익 ' + (val - cost >= 0 ? '+' : '') + won(val - cost) : ''), lines: lines, focus: { tab: 'asset' } };
  }
  function stockNoQtyIntent(t) {
    if (!/(샀어|샀다|매수|팔았|매도|물타기)/.test(t)) return null;
    if (/(\d+(?:\.\d+)?)\s*주/.test(t)) return null;
    var stks = findStock(t); if (!stks.length) return null;
    return { kind: 'plus', op: 'answer', icon: '📈', title: '📈 ‘' + stks[0].obj.name + '’ 몇 주 하셨어요?', lines: ['예: “' + stks[0].obj.name + ' 5주 58,000원에 샀어”처럼 수량·가격을 함께 말해 주세요.'] };
  }


  /* ============================================================
   * 10-c) 쌍둥이 가맹점 · 수입 세분화 · 계좌/카드 연결 · 급여명세서 (2026-12-29 추가 지시)
   * ============================================================ */
  var TWIN_RULES = [
    [/(하나로\s*마트|하나로마트|하나로클럽|NH\s*하나로)/i, '식재료·반찬'],
    [/(농협\s*하나로)/, '식재료·반찬'],
    [/(롯데\s*마트|롯데\s*슈퍼|롯데마트|롯데슈퍼)/, '식재료·반찬'],
    [/(롯데\s*시네마|롯데시네마)/, '영화·공연'],
    [/(롯데리아)/, '배달·외식'],
    [/(롯데\s*백화점|롯데\s*아울렛|롯데백화점|롯데아울렛)/, '쇼핑'],
    [/(롯데카드)/, '카드대금정산'],
    [/(카카오\s*T|카카오T|카카오\s*택시|카카오택시)/i, '대중교통·택시'],
    [/(카카오\s*뱅크|카카오뱅크|카뱅)/, '이체'],
    [/(카카오\s*톡\s*선물|카카오톡\s*선물하기|카카오\s*선물하기)/, '경조사·선물'],
    [/(네이버\s*멤버십|네이버\s*웹툰|네이버\s*시리즈|네이버플러스|네이버\s*멤버십)/, '구독·OTT'],
    [/(GS\s*25|GS25)/i, '편의점'],
    [/(GS\s*칼텍스|GS칼텍스)/i, '주유·충전'],
    [/(GS\s*더프레시|GS더프레시|GS\s*프레시|지에스더프레시)/i, '식재료·반찬'],
    [/(SK\s*텔레콤|SKT|에스케이텔레콤)/i, '통신비'],
    [/(SK\s*주유소|SK\s*에너지|엔크린|SK주유소)/i, '주유·충전'],
    [/(현대\s*오일뱅크|현대오일뱅크|오일뱅크)/, '주유·충전'],
    [/(현대\s*해상|현대해상)/, '보험'],
    [/(현대\s*백화점|현대백화점|현대\s*아울렛)/, '쇼핑'],
    [/(삼성\s*화재|삼성화재|삼성\s*생명|삼성생명)/, '보험'],
    [/(삼성\s*서비스|삼성전자서비스|삼성\s*AS)/i, '가전·디지털'],
    [/(우체국\s*택배|우체국택배)/, '택배·우편'],
    [/(우체국\s*예금|우체국예금)/, '이체'],
    [/(우체국\s*보험|우체국보험)/, '보험']
  ];
  function twinCategoryOf(text) {
    var t = String(text || '');
    for (var i = 0; i < TWIN_RULES.length; i++) { if (TWIN_RULES[i][0].test(t)) return TWIN_RULES[i][1]; }
    return '';
  }
  var TWIN_AMBIG = {
    'GS': [{ label: 'GS25 편의점', cat: '편의점' }, { label: 'GS칼텍스 주유', cat: '주유·충전' }, { label: 'GS더프레시 마트', cat: '식재료·반찬' }],
    '롯데': [{ label: '롯데마트·슈퍼 (식재료)', cat: '식재료·반찬' }, { label: '롯데리아 (외식)', cat: '배달·외식' }, { label: '롯데시네마 (영화)', cat: '영화·공연' }, { label: '롯데백화점·아울렛 (쇼핑)', cat: '쇼핑' }],
    '현대': [{ label: '현대오일뱅크 (주유)', cat: '주유·충전' }, { label: '현대해상 (보험)', cat: '보험' }, { label: '현대백화점 (쇼핑)', cat: '쇼핑' }],
    '삼성': [{ label: '삼성화재·생명 (보험)', cat: '보험' }, { label: '삼성서비스 (가전·수리)', cat: '가전·디지털' }, { label: '삼성전자·스토어 (가전)', cat: '가전·디지털' }],
    '네이버': [{ label: '네이버 멤버십·웹툰 (구독)', cat: '구독·OTT' }, { label: '네이버 쇼핑·스토어 (쇼핑)', cat: '쇼핑' }],
    '카카오': [{ label: '카카오T·택시 (교통)', cat: '대중교통·택시' }, { label: '카카오뱅크 (이체)', cat: '이체' }, { label: '카카오톡 선물하기 (선물)', cat: '경조사·선물' }],
    'SK': [{ label: 'SK텔레콤 (통신비)', cat: '통신비' }, { label: 'SK주유소·엔크린 (주유)', cat: '주유·충전' }],
    '농협': [{ label: '농협 하나로마트 (식재료)', cat: '식재료·반찬' }, { label: '농협은행 (이체·입출금)', cat: '이체' }],
    '우체국': [{ label: '우체국 택배 (택배)', cat: '택배·우편' }, { label: '우체국 예금 (이체)', cat: '이체' }, { label: '우체국 보험 (보험)', cat: '보험' }]
  };
  function twinAmbiguousIntent(t) {
    var m = /^(GS|롯데|현대|삼성|네이버|카카오|SK|농협|우체국)\s*(?:에서|에|로|은|는|이|가)?\s*(\d[\d,]*\s*(?:만|천)?\s*원)(?:\s*(?:썼어|결제|샀어|냈어|나갔어|이체))?\s*\??$/.exec(String(t || '').trim());
    if (!m) return null;
    var key = m[1].toUpperCase() === 'SK' ? 'SK' : m[1];
    var opts = TWIN_AMBIG[key]; if (!opts) return null;
    return { kind: 'clarify', icon: '🏪', why: 'twin', title: '🏪 ‘' + m[1] + '’ ' + m[2] + ' — 어디서 쓰셨어요?', lines: ['앞 글자가 같은 가게가 많아서 한 번만 골라 주세요. 고르면 이 기기에 기억해요.'],
      options: opts.map(function (o) { return { key: 'twin', label: o.label, value: o.cat + '|' + key }; }), after: 'plus-twin', then: t };
  }
  function pickTwin(optValue, intent) {
    var parts = String(optValue || '').split('|'); var cat = parts[0], key = parts.slice(1).join('|');
    var am = /(\d[\d,]*)\s*(만|천)?\s*원/.exec(String(intent.then || intent.text || '')); var amount = am ? parseWonLoose(am[1] + (am[2] || '')) : 0;
    if (!(amount > 0)) return ans('🏪 금액을 못 읽었어요', []);
    var title = key + ' ' + (cat === '식재료·반찬' ? '장보기' : (cat === '이체' ? '입출금' : '결제'));
    var d = { date: todayIso(), type: cat === '이체' ? '이체' : '지출', fixed: false, category: cat === '이체' ? '이체' : cat, method: '신용카드', title: title, amount: amount, who: people()[0], note: '쌍둥이 가맹점 1탭 선택 · ' + key, nature: cat === '이체' ? '저축·이체' : '개인소비' };
    if (cat === '카드대금정산') { d.type = '이체'; d.category = '카드대금정산'; d.nature = '카드대금정산'; }
    var before = snapNow();
    try { applyOneAction({ kind: 'tx', title: d.title, data: d }); } catch (e) { return ans('⚠️ 기록하지 못했어요', [String(e && e.message || e)]); }
    finishUndo(before, '기록', { byGamja: true, kind: 'save' }); reloadApp();
    try { saveAlias(key, cat); } catch (e2) {}
    return ans('✅ ' + title + ' ' + won(amount) + ' 기록했어요', ['분류: ' + d.category + ' · 이 기기에 ‘' + key + ' → ' + cat + '’ 기억해 둘게요.'], { undo: true });
  }

  var INCOME_RULES = [
    [/(월급|급여|연봉|월\s*급여)/, '월급'],
    [/(알바비|알바|아르바이트|투잡|쓰리잡|부업)/, '알바비'],
    [/(배당금|배당|분배금)/, '배당금'],
    [/(이자|예금\s*이자|적금\s*이자)/, '이자·배당'],
    [/(환급|캐시백|캐시백|포인트\s*환급)/, '부수입'],
    [/(부수입|중고|당근|매출|정산|용돈|상여|수당|보너스)/, '부수입']
  ];
  function incomeIntent(t) {
    if (!/(들어왔|입금|받았|벌었|들어옴|들어와|지급|들어간|나왔어|수입)/.test(t)) return null;
    if (/(썼어|샀어|냈어|결제했어|출금|빠졌어|상환)/.test(t) && !/(들어왔|입금|받았)/.test(t)) return null;
    if (/(택시비|버스비|교통비|커피|식비|점심|저녁|치킨|주유|주유비|관리비|공과금|수리비|병원비|약값|학원비|보험료|회비|요금|사용료|배달비|수수료|세금|월세|통신비|옷값|옷|간식|카페)/.test(t) && /(나왔|나갔|나감|나와)/.test(t) && !/(들어왔|입금|받았|벌었)/.test(t)) return null;
    if (/[?？]/.test(t) || /(얼마|몇|알려|보여|뭐)/.test(t)) return null;
    if (/(배당|분배금)/.test(t) && ((typeof findStock === 'function' && findStock(t).length > 0) || /(연금저축|IRP|ISA|증권|예수금|주식)/.test(t))) return null;
    var am = /(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(t); if (!am) return null;
    var amount = parseWonLoose(am[1] + (am[2] || '')); if (!(amount > 0)) return null;
    var cat = '부수입'; for (var i = 0; i < INCOME_RULES.length; i++) { if (INCOME_RULES[i][0].test(t)) { cat = INCOME_RULES[i][1]; break; } }
    var title = (cat === '월급' ? '월급' : (cat === '알바비' ? '알바비' : (cat === '배당금' ? '배당금' : (cat === '이자·배당' ? '이자' : '부수입'))));
    if (/투잡|쓰리잡/.test(t) && cat === '알바비') title = '알바비(투잡)';
    return { kind: 'plus', op: 'record-text', fields: { date: todayIso(), type: '수입', fixed: false, category: cat, method: '계좌이체', title: title, amount: amount, who: people()[0], note: '수입 자동 분류 · ' + cat, nature: '저축·이체' }, text: t };
  }

  /* ----- 계좌 여러 개 일괄 등록 & 카드 출금계좌 연결 ----- */
  function normBankName(n) {
    var x = String(n || '').trim();
    x = x.replace(/^우리\s+/, '우리은행 ').replace(/^우리$/, '우리은행').replace(/카뱅/g, '카카오뱅크').replace(/^국민\s*/, 'KB국민은행 ').replace(/^농협/, 'NH농협').replace(/^하나\s*/, '하나은행 ').replace(/^신한\s*/, '신한은행 ');
    return x.replace(/\s+/g, ' ').trim();
  }
  function loadAccts() { return readPrefix('asset_acct_').map(function (e) { return { key: e.key, obj: e.obj }; }).filter(function (x) { return x.obj && x.obj.id && !x.obj.deleted; }); }
  function findAcctByName(text) {
    var nk = normKey(String(text || '').replace(/카뱅/g, '카카오뱅크').replace(/^우리\s*통장/, '우리은행').replace(/카카오뱅크$/, '카카오뱅크'));
    var accts = loadAccts();
    var exact = accts.filter(function (x) { return nk && (normKey(x.obj.name) === nk || nk.indexOf(normKey(x.obj.name)) >= 0 || normKey(x.obj.name).indexOf(nk) >= 0); });
    if (exact.length) return exact[0];
    if (/(카뱅|카카오뱅크)/.test(text)) return accts.filter(function (x) { return /카카오뱅크|카뱅/.test(x.obj.name); })[0] || null;
    if (/우리/.test(text)) return accts.filter(function (x) { return /우리/.test(x.obj.name); })[0] || null;
    if (/국민/.test(text)) return accts.filter(function (x) { return /국민|KB/.test(x.obj.name); })[0] || null;
    if (/농협/.test(text)) return accts.filter(function (x) { return /농협/.test(x.obj.name); })[0] || null;
    return null;
  }
  function accountBulkIntent(t) {
    if (!/(통장|계좌|뱅크|카뱅|은행|증권\s*예수금)/.test(t)) return null;
    if (!/(넣어|등록|추가|기억해|만들어|추가해)/.test(t)) return null;
    if (/(연결|나가|출금|이체|연동|에서\s*나가)/.test(t)) return null;
    if (/(충전|페이)/.test(t)) return null;
    var stripped = t.replace(/(?:넣어\s*줘|넣어|등록해\s*줘|등록해?|추가해\s*줘|추가해?|만들어\s*줘|기억해\s*줘|기억해)\s*$/g, '').trim();
    var parts = stripped.split(/\s*(?:,\s*|하고\s*|랑\s*|및\s*|;\s*)/).map(function (x) { return x.trim(); }).filter(Boolean);
    var accounts = [];
    parts.forEach(function (part) {
      var m = /^(.+?)\s*(\d[\d,]*)\s*(만|천)?\s*원?\s*(?:잔액|있어|들어|정도)?$/.exec(part);
      if (!m) return;
      var nm = normBankName(m[1].replace(/(?:잔액|에|에는|은|는|이|가)\s*$/g, '').trim());
      var bal = parseWonLoose(m[2] + (m[3] || ''));
      if (nm && bal > 0) accounts.push({ name: nm, balance: bal });
    });
    if (!accounts.length) return null;
    return { kind: 'plus', op: 'accounts-add', accounts: accounts, text: t };
  }
  function execAccountsAdd(intent) {
    var before = snapNow(); var lines = []; var existing = loadAccts();
    (intent.accounts || []).forEach(function (a, i) {
      var ex = existing.filter(function (x) { return normKey(x.obj.name) === normKey(a.name); })[0];
      if (!ex) { var pref = existing.filter(function (x) { return normKey(x.obj.name).indexOf(normKey(a.name)) >= 0 || normKey(a.name).indexOf(normKey(x.obj.name)) >= 0; }); if (pref.length === 1) ex = pref[0]; }
      if (ex) { ex.obj.balance = a.balance; sj(ex.key, ex.obj); lines.push('· ' + a.name + ' 잔액 ' + won(a.balance) + ' (기존 계좌 갱신)'); return; }
      var id = 'asset_acct_' + Date.now().toString(36) + i;
      sj(id, { id: id, name: a.name, kind: 'cash', balance: a.balance, note: '말로 일괄 등록' });
      lines.push('· ' + a.name + ' ' + won(a.balance) + ' 등록');
    });
    finishUndo(before, '계좌 일괄 등록', { byGamja: true, kind: 'save' }); reloadApp();
    return ans('🏦 계좌 ' + (intent.accounts || []).length + '개를 등록했어요', lines.concat(['💼 자산·주식 탭 계좌 목록에 바로 보여요.']), { undo: true, focus: { tab: 'asset' } });
  }
  function loadCardLinks() { var m = gj('pjs_card_link_v1', {}); return (m && typeof m === 'object') ? m : {}; }
  function saveCardLinks(m) { sj('pjs_card_link_v1', m); }
  function linkedAccountOfCard(cardName) {
    var nk = normKey(cardName || ''); if (!nk) return null;
    var links = loadCardLinks();
    var key = Object.keys(links).filter(function (k) { var kn = normKey(k); return kn === nk || nk.indexOf(kn) >= 0 || kn.indexOf(nk) >= 0 || (kn.slice(0, 2) === nk.slice(0, 2) && kn.slice(0, 2).length >= 2); })[0];
    if (key) { var a = loadAccts().filter(function (x) { return x.obj.id === links[key]; })[0]; if (a) return a; }
    var cards = loadCards(); var c = cards.filter(function (x) { var cn = normKey(x.name); return cn && (cn === nk || cn.indexOf(nk) >= 0 || nk.indexOf(cn) >= 0); })[0];
    if (c && c.linkedAccountId) { var a2 = loadAccts().filter(function (x) { return x.obj.id === c.linkedAccountId; })[0]; if (a2) return a2; }
    return null;
  }
  function cardLinkIntent(t) {
    if (!/(카드|체크)/.test(t)) return null;
    if (/(결제\s*출금|카드\s*대금|카드값|카드\s*결제)/.test(t)) return null;
    if (!/(나가|출금|연결|에서\s*결제|에서\s*빠져|쓴다|사용)/.test(t)) return null;
    if (!/(통장|계좌|뱅크|카뱅|은행)/.test(t)) return null;
    var pairs = [];
    var parts = t.split(/\s*(?:,\s*|하고\s*|랑\s*)/).map(function (x) { return x.trim(); }).filter(Boolean);
    parts.forEach(function (part) {
      var m = /(.+?(?:카드|체크))\s*(?:는|은|이|가)?\s*(.+?)\s*(?:에서|으로|에서\s*나가|에서\s*빠져|에서\s*결제|로\s*나가|에서\s*출금)?\s*(?:나가|출금|연결|빠져|결제|쓴다|사용)?\s*$/.exec(part);
      if (!m) return;
      var cardName = String(m[1]).replace(/^(?:고|그리고|앞으로)/, '').replace(/\s+/g, '').trim(); if (cardName && !/(카드|체크)$/.test(cardName)) cardName += '카드';
      if (cardName && /체크$/.test(cardName)) cardName += '카드';
      var acctText = String(m[2]).replace(/(?:에서|으로|로|은|는|이|가)\s*$/g, '').trim();
      if (cardName && acctText) pairs.push({ card: cardName, acctText: acctText });
    });
    if (!pairs.length) return null;
    return { kind: 'plus', op: 'card-link', pairs: pairs, text: t };
  }
  function execCardLink(intent) {
    var links = loadCardLinks(); var cards = loadCards(); var lines = []; var before = snapNow();
    (intent.pairs || []).forEach(function (pr) {
      var acct = findAcctByName(pr.acctText);
      if (!acct) {
        acct = { key: 'asset_acct_' + Date.now().toString(36) + 'l', obj: { id: '', name: normBankName(pr.acctText) || pr.acctText, kind: 'cash', balance: 0, note: '카드 출금계좌로 등록' } };
        acct.obj.id = acct.key; sj(acct.key, acct.obj);
      }
      var card = cards.filter(function (c) { var cn = normKey(c.name); return cn && (cn === normKey(pr.card) || cn.indexOf(normKey(pr.card).replace(/카드$/, '')) >= 0); })[0];
      if (card) {
        // card_targets_v1 원본 배열에 linkedAccountId 저장 (list()는 이 필드를 벗겨내므로 원본을 직접 갱신)
        var rawCards = gj('card_targets_v1', []); if (Array.isArray(rawCards)) { rawCards.forEach(function (c) { if (c && (c.id === card.id || normKey(c.name) === normKey(card.name))) c.linkedAccountId = acct.obj.id; }); sj('card_targets_v1', rawCards); }
      }
      links[pr.card] = acct.obj.id;
      if (card && card.name) links[card.name] = acct.obj.id;
      lines.push('· ' + pr.card + ' → ' + acct.obj.name + ' (' + (card ? '카드 등록에 연결 저장' : '이름으로 기억') + ')');
    });
    saveCardLinks(links);
    finishUndo(before, '카드 출금계좌 연결', { byGamja: true, kind: 'edit' }); reloadApp();
    return ans('🔗 카드 출금계좌를 연결했어요', lines.concat(['체크카드·계좌이체는 기록 즉시 연결 통장에서 차감하고, 신용카드는 카드대금 출금 때 지출 중복 없이 통장만 차감해요.']), { undo: true });
  }
  function afterApply(a, r) {
    try {
      if (!a || a.kind !== 'tx' || !a.data) return;
      var d = a.data; var method = String(d.method || ''); var t = String(d.title || '') + ' ' + String(d.note || '');
      if (d.nature === '카드대금정산' || d.category === '카드대금정산' || /카드\s*대금|카드값|결제\s*출금/.test(t)) {
        var cards = loadCards();
        var card = cards.filter(function (c) { var cn = normKey(c.name).replace(/카드$/, ''); return cn && normKey(t).indexOf(cn) >= 0; })[0];
        if (!card) card = cards.filter(function (c) { return linkedAccountOfCard(c.name); })[0];
        if (card) { var acc = linkedAccountOfCard(card.name); if (acc) { acc.obj.balance = Math.max(0, (Number(acc.obj.balance) || 0) - (Number(d.amount) || 0)); sj(acc.key, acc.obj); } }
        return;
      }
      if (method === '체크카드' || method === '계좌이체') {
        var cards2 = loadCards();
        var c2 = cards2.filter(function (c) { var cn = normKey(c.name).replace(/카드$/, ''); return cn && normKey(t + ' ' + method).indexOf(cn) >= 0; })[0];
        if (!c2) { var hits = cards2.filter(function (c) { var cn = normKey(c.name).replace(/카드$/, ''); var cn2 = (c.alias ? normKey(c.alias) : ''); return (cn && cn.length >= 2 && normKey(t).indexOf(cn) >= 0) || (cn2 && normKey(t).indexOf(cn2) >= 0); }); if (hits.length) c2 = hits[0]; }
        if (!c2) c2 = cards2.filter(function (c) { return /체크/.test(c.name) && linkedAccountOfCard(c.name); })[0];
        if (c2) { var a2 = linkedAccountOfCard(c2.name); if (a2) { a2.obj.balance = Math.max(0, (Number(a2.obj.balance) || 0) - (Number(d.amount) || 0)); sj(a2.key, a2.obj); } }
      }
    } catch (e) {}
  }

  /* ----- 아이폰 PWA 포함 저축·적금 만기/납입 회차 자동 기록 ----- */
  function runAutoSavings() {
    try {
      var I = window.WooriInterest; if (!I || typeof I.list !== 'function') return 0;
      var accs = I.list() || []; if (!accs.length) return 0;
      var paid = gj('pjs_saving_rounds_v1', {}); if (!paid || typeof paid !== 'object') paid = {};
      var today = todayIso(); var made = 0;
      accs.forEach(function (a) {
        if (!a || a.auto === false) return;
        if (!/saving|적금/i.test(String(a.type || a.kind || '') + ' ' + String(a.name || ''))) return;
        if (!a.maturityDate || !a.principal) return;
        var day = Number(a.day || 0); if (!(day >= 1 && day <= 28)) return;
        var start = a.startDate || (a.maturityDate ? '' : today); if (!start) return;
        var paidMonths = paid[a.id] || (paid[a.id] = []);
        var cur = new Date(String(start).slice(0, 4), Number(String(start).slice(5, 7)) - 1, day, 12);
        if (isoOf(cur) < start) cur = new Date(cur.getFullYear(), cur.getMonth() + 1, day, 12);
        var end = String(a.maturityDate);
        var guard = 0;
        while (guard++ < 240) {
          var iso = isoOf(cur); if (iso > end || iso > today) break;
          if (paidMonths.indexOf(iso) < 0) {
            // 이미 같은 적금 이름으로 해당 월 납입 기록이 있으면 중복 방지
            var exists = loadTx().some(function (t) { return t.type === '저축·투자' && String(t.date || '').slice(0, 7) === iso.slice(0, 7) && String(t.title || '').indexOf(a.name) >= 0; });
            if (!exists) {
              var id = 'tx_' + iso.replace(/-/g, '') + '_s' + Math.random().toString(36).slice(2, 6);
              sj(id, { id: id, type: '저축·투자', fixed: true, date: iso, category: '적금·청약', method: '계좌이체', title: a.name + ' 자동 납입', amount: Math.round(Number(a.principal) || 0), who: people()[0], note: '적금 납입일 자동 기록 · ' + (a.cycle || 'monthly'), nature: '저축·이체', autoSaving: true });
              made++;
            }
            paidMonths.push(iso);
          }
          cur = new Date(cur.getFullYear(), cur.getMonth() + 1, day, 12);
        }
      });
      sj('pjs_saving_rounds_v1', paid);
      if (made) reloadApp();
      return made;
    } catch (e) { return 0; }
  }

  /* ----- HTML 급여명세서 100% 기기 내 파싱 · 민감정보 비저장 ----- */
  function parsePayslipHtml(htmlText) {
    var raw = String(htmlText || '');
    if (!raw) return { ok: false, reason: '빈 문서' };
    var text = '';
    try {
      if (typeof DOMParser === 'function') {
        var doc = new DOMParser().parseFromString(raw, 'text/html');
        try { doc.querySelectorAll('script,style,noscript').forEach(function (el) { el.remove(); }); } catch (e1) {}
        text = (doc.body && doc.body.textContent) || '';
      } else { text = raw.replace(/<[^>]+>/g, ' '); }
    } catch (e) { text = raw.replace(/<[^>]+>/g, ' '); }
    text = text.replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
    var flat = text.replace(/\n/g, ' | ');
    function numAfter(labels, exclude) {
      for (var i = 0; i < labels.length; i++) {
        var re = new RegExp('(?:' + labels[i] + ')[^0-9]{0,30}(\\d[\\d,]{1,12})', 'g');
        var m = re.exec(flat);
        if (m && (!exclude || !new RegExp(exclude).test(flat.slice(Math.max(0, m.index - 12), m.index + 5)))) {
          var v = Number(String(m[1]).replace(/,/g, '')); if (v > 0) return v;
        }
      }
      return 0;
    }
    var gross = numAfter(['지급\\s*총액', '지급\\s*합계', '총\\s*지급\\s*액', '세전\\s*급여', '급여\\s*총액', '과세\\s*급여\\s*합계', '지급액\\s*합계', '\\s*지급액']);
    var net = numAfter(['실\\s*수령액', '차인\\s*지급액', '실\\s*지급액', '받으시는\\s*금액', '실수령']);
    var base = numAfter(['기본급', '기본\\s*급여']);
    var incomeTax = numAfter(['(?:^|[^방])소\\s*득\\s*세']);
    var localTax = numAfter(['지방\\s*소\\s*득\\s*세']);
    var ins = {
      pension: numAfter(['국민\\s*연금', '연금\\s*보험']),
      health: numAfter(['건강\\s*보험']),
      employment: numAfter(['고용\\s*보험']),
      accident: numAfter(['산재\\s*보험']),
      longCare: numAfter(['장기요양'])
    };
    var monthM = null; var _mre = /(20\d{2})\s*[년.\-\/]\s*(\d{1,2})/g; var _mm2; while ((_mm2 = _mre.exec(flat))) { var _mo = Number(_mm2[2]); if (_mo >= 1 && _mo <= 12) { monthM = _mm2; break; } }
    var ym = monthM ? (monthM[1] + '-' + p2(monthM[2])) : '';
    if (!gross && net) gross = net + incomeTax + localTax + ins.pension + ins.health + ins.employment + ins.accident + ins.longCare;
    if (!gross && !net) return { ok: false, reason: '지급총액·실수령액을 찾지 못했어요' };
    var insTotal = ins.pension + ins.health + ins.employment + ins.accident + ins.longCare;
    return { ok: true, fields: { gross: gross, net: net || Math.max(0, gross - incomeTax - localTax - insTotal), base: base, incomeTax: incomeTax, localTax: localTax, insurance: ins, insuranceTotal: insTotal, ym: ym } };
  }
  /* ----- v2.0.10 (#22) 급여명세서 월별 실제 누적 (×12 추정 뻥튀기 금지 · 같은 달 재업로드 덮어쓰기) ----- */
  var PAYSLIP_MONTHS_KEY = 'pjs_payslip_months_v1';
  function payslipMonthsAll() { try { var o = JSON.parse(localStorage.getItem(PAYSLIP_MONTHS_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  function payslipMonthKey(ym, whoKey) { return String(ym || '') + '|' + String(whoKey || 'A'); }
  function payslipMonthOf(fields, opts) {
    var f = fields || {}; opts = opts || {};
    var who = opts.who && String(opts.who).length > 1 ? opts.who : (opts.who === 'B' ? (people()[1] || people()[0]) : (opts.who && opts.who !== 'A' ? opts.who : people()[0]));
    var names = people(); var whoKey = (opts.who === 'B' || (who === names[1] && names[1] !== names[0])) ? 'B' : 'A';
    var ym = String(f.ym || todayIso().slice(0, 7));
    return { ym: ym, whoKey: whoKey, who: who };
  }
  function payslipMonthExists(ym, whoKey) { return !!payslipMonthsAll()[payslipMonthKey(ym, whoKey || 'A')]; }
  function payslipMonthsOfYear(year, whoKey) {
    var all = payslipMonthsAll(), out = [];
    Object.keys(all).forEach(function (k) { var r = all[k]; if (r && String(r.whoKey || 'A') === String(whoKey || 'A') && String(r.ym || '').slice(0, 4) === String(year)) out.push(r); });
    out.sort(function (a, b) { return String(a.ym).localeCompare(String(b.ym)); });
    return out;
  }
  function findPayslipTx(ym, who) {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i); if (!k || k.indexOf('tx_') !== 0) continue;
        var o = null; try { o = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e0) { continue; }
        if (!o || o.deleted) continue;
        if (String(o.type || '') !== '수입') continue;
        if (String(o.date || '').slice(0, 7) !== String(ym)) continue;
        if (String(o.note || '').indexOf('급여명세서 실수령액') < 0) continue;
        if (who && o.who && String(o.who) !== String(who) && String(o.who) !== '공동') continue;
        return { key: k, obj: o };
      }
    } catch (e) {}
    return null;
  }
  function applyPayslip(fields, opts) {
    opts = opts || {};
    var f = fields || {}; if (!(f.gross > 0 || f.net > 0)) return { ok: false };
    var mo = payslipMonthOf(f, opts);
    var who = mo.who, whoKey = mo.whoKey, ym = mo.ym;
    var allM = payslipMonthsAll();
    var prevM = allM[payslipMonthKey(ym, whoKey)] || null;
    // ① 월별 실제 기록 — 같은 달 재업로드면 덮어쓰기, 다른 달은 누적 합산 (없는 달을 ×12 등으로 추정하지 않는다)
    allM[payslipMonthKey(ym, whoKey)] = { ym: ym, who: who, whoKey: whoKey, gross: Math.round(f.gross || 0), net: Math.round(f.net || 0), incomeTax: Math.round(f.incomeTax || 0), localTax: Math.round(f.localTax || 0), at: Date.now() };
    try { localStorage.setItem(PAYSLIP_MONTHS_KEY, JSON.stringify(allM)); } catch (e0) {}
    var yr = Number(String(ym).slice(0, 4)) || new Date().getFullYear();
    var sumG = 0, sumI = 0, sumL = 0, sumNet = 0, mN = 0;
    Object.keys(allM).forEach(function (k) { var r = allM[k]; if (!r || String(r.whoKey || 'A') !== whoKey || String(r.ym || '').slice(0, 4) !== String(yr)) return; sumG += Number(r.gross) || 0; sumI += Number(r.incomeTax) || 0; sumL += Number(r.localTax) || 0; sumNet += Number(r.net) || 0; mN++; });
    // ② 가계부 월급 수입(세후 실수령액) — 같은 달 급여명세서 기록이 있으면 중복 추가 대신 금액·날짜 갱신
    var date = String(ym) + '-25';
    var before = snapNow();
    if (f.net > 0) {
      try {
        var ex = findPayslipTx(ym, who);
        if (ex) { ex.obj.amount = Math.round(f.net); ex.obj.date = date; ex.obj.note = '급여명세서 실수령액 · 로컬 파싱 · 같은 달 재업로드 덮어쓰기'; localStorage.setItem(ex.key, JSON.stringify(ex.obj)); }
        else applyOneAction({ kind: 'tx', title: '월급', data: { date: date, type: '수입', fixed: false, category: '월급', method: '계좌이체', title: '월급', amount: Math.round(f.net), who: who, note: '급여명세서 실수령액 · 로컬 파싱', nature: '저축·이체' } });
      } catch (e) {}
    }
    // ③ 연말정산 세전 총급여·기납부세액 = 월별 실제 누적 합계 (숫자만 저장 · 이름·회사·사번·계좌 등 민감정보 0)
    try {
      var Y = window.WooriYearend;
      if (Y && Y.getYearData && Y.saveYearData) {
        var next = Y.getYearData(yr) || {};
        next.gross = next.gross || { A: 0, B: 0 }; next.prepaid = next.prepaid || { A: { income: 0, local: 0 }, B: { income: 0, local: 0 } };
        next.gross[whoKey] = Math.round(sumG);
        next.prepaid[whoKey].income = Math.round(sumI);
        next.prepaid[whoKey].local = Math.round(sumL);
        next.monthlyActual = next.monthlyActual || {};
        next.monthlyActual[whoKey] = { months: mN, net: Math.round(sumNet), gross: Math.round(sumG), incomeTax: Math.round(sumI), localTax: Math.round(sumL), ymList: Object.keys(allM).filter(function (k) { var r = allM[k]; return r && String(r.whoKey || 'A') === whoKey && String(r.ym || '').slice(0, 4) === String(yr); }).map(function (k) { return allM[k].ym; }).sort(), note: '월별 실제 누적 (×12 추정 안 함)' };
        next.docs = next.docs || {}; next.docs[whoKey] = { fileName: '급여명세서(로컬 파싱)', at: Date.now(), sourceKind: 'payslip', monthly: true, confidence: 'high', name: '', notes: ['HTML 급여명세서 100% 기기 내 파싱 · 월별 실제 누적 · 원본·민감정보 미저장'] };
        Y.saveYearData(yr, next);
        try {
          var rw = JSON.parse(localStorage.getItem('tax_year_' + yr) || 'null') || {};
          rw.gross = rw.gross || { A: 0, B: 0 }; rw.prepaid = rw.prepaid || { A: { income: 0, local: 0 }, B: { income: 0, local: 0 } };
          rw.gross[whoKey] = Math.round(sumG);
          rw.prepaid[whoKey].income = Math.round(sumI);
          rw.prepaid[whoKey].local = Math.round(sumL);
          rw.monthlyActual = next.monthlyActual;
          rw.docs = rw.docs || {}; rw.docs[whoKey] = next.docs[whoKey];
          rw.updatedAt = Date.now(); localStorage.setItem('tax_year_' + yr, JSON.stringify(rw));
        } catch (eRw) {}
      }
    } catch (e2) {}
    finishUndo(before, '급여명세서 반영', { byGamja: true, kind: 'save' }); reloadApp();
    return { ok: true, date: date, ym: ym, whoKey: whoKey, overwritten: !!prevM, months: mN, grossY: Math.round(sumG), netY: Math.round(sumNet), incomeTaxY: Math.round(sumI), localTaxY: Math.round(sumL) };
  }
  function payslipMonthlySummary(ym, whoKey) {
    var all = payslipMonthsAll(); return all[payslipMonthKey(ym || '', whoKey || 'A')] || null;
  }
  function payslipPreviewLines(f) {
    if (!f) return [];
    return [
      '지급총액 ' + won(f.gross) + (f.base ? ' · 기본급 ' + won(f.base) : ''),
      '실수령액 ' + won(f.net),
      '소득세 ' + won(f.incomeTax) + ' · 지방소득세 ' + won(f.localTax),
      '4대보험 합계 ' + won(f.insuranceTotal || 0) + ' (국민연금 ' + fmt(f.insurance && f.insurance.pension) + ' · 건강 ' + fmt(f.insurance && f.insurance.health) + ' · 고용 ' + fmt(f.insurance && f.insurance.employment) + ' · 산재 ' + fmt(f.insurance && f.insurance.accident) + ')',
      f.ym ? ('귀속 ' + f.ym) : ''
    ].filter(Boolean);
  }


  /* ============================================================
   * 13) 기록 + 탭 열기 + 위치/순서 변경 복합 명령
   * ============================================================ */
  var TAB_WORD_MAP = [['가계부','ledger'],['냉장고','fridge'],['냉동','fridge'],['팬트리','pantry'],['약','med'],['영양제','med'],['자산','asset'],['주식','asset'],['연말정산','tax'],['세무','tax'],['보험','ins'],['차량','car'],['경조사','event'],['고정비','subs'],['구독','subs'],['반려동물','gamja'],['애완동물','gamja'],['기프티콘','ledger'],['계약','home'],['우리집','home']];
  function tabKeyOf(word) { for (var i = 0; i < TAB_WORD_MAP.length; i++) { if (word.indexOf(TAB_WORD_MAP[i][0]) >= 0) return TAB_WORD_MAP[i][1]; } return ''; }
  function pinTopList() { var a = gj('pjs_pin_top_v1', []); return Array.isArray(a) ? a : []; }
  function applyPinnedOrder() {
    try {
      var pins = pinTopList(); if (!pins.length) return;
      ['fridgeList', 'pantryList'].forEach(function (lid) {
        var list = document.getElementById(lid); if (!list) return;
        var cards = Array.prototype.slice.call(list.children).filter(function (c) { return c.classList && (c.classList.contains('f-card') || c.classList.contains('acc-item')); });
        if (!cards.length) return;
        pins.slice().reverse().forEach(function (nm) {
          var nk = normKey(nm); if (!nk) return;
          var hit = cards.filter(function (c) { var t = c.querySelector('.f-name, .acc-name'); return t && normKey(t.textContent || '').indexOf(nk) >= 0; })[0];
          if (hit && list.firstChild !== hit) list.insertBefore(hit, list.firstChild);
        });
      });
    } catch (e) {}
  }
  function mixedUiIntent(t) {
    if (!/(탭|열어|옮기|맨\s*위|맨\s*앞|올려|으로\s*가|로\s*가)/.test(t)) return null;
    if (/(어떻게|방법|바꾸는\s*법|옮기기|싶어|알려\s*줘\??$)/.test(t) && !/(탭\s*(?:을|를|은|는)?\s*(?:열어|보여)|으로\s*가|로\s*가|탭\s*열어)/.test(t)) return null;
    var recTxt = '', rest = t, rec = null;
    // 1) 기록 구간 분리: "스타벅스 4,500원 적고 ..." / "... 썼고 냉장고 탭 열어"
    var mSplit = /^(.+?\d[\d,]*\s*(?:만|천|백)?\s*원[^,]*?)\s*(?:,\s*|적고|쓰고|기록하고|썼고|하고|넣고)\s+(.+)$/.exec(t);
    if (mSplit) {
      recTxt = mSplit[1].trim(); rest = mSplit[2].trim();
      rec = recordTextIntent(recTxt + (/썼|샀|냈|결제|기록|완료|들어왔|받았/.test(recTxt) ? '' : ' 썼어')) || incomeIntent(recTxt);
      if (!rec) {
        var _am = /(\d[\d,]*)\s*(만|천|백)?\s*원/.exec(recTxt); var _amt = _am ? parseWonLoose(_am[1] + (_am[2] || '')) : 0;
        if (_amt > 0) rec = { kind: 'plus', op: 'record-text', fields: { date: todayIso(), type: '지출', fixed: false, category: twinCategoryOf(recTxt) || guessCategory(recTxt), method: guessMethod(recTxt), title: cleanTitleOf(recTxt), amount: _amt, who: people()[0], note: '복합 명령 자동 메모', nature: /사업\s*경비|업무용|영업용/.test(recTxt) ? '사업경비' : '개인소비' } };
      }
    }
    var tabKey = '';
    var mTab = /(가계부|냉장고|냉동실|팬트리|약|영양제|자산|주식|연말정산|세무|보험|차량|경조사|고정비|구독|기프티콘|반려동물|애완동물)\s*(?:탭)?\s*(?:(?:을|를|은|는|이|가)|(?:으로|로))?\s*(?:열어|보여|가\s*줘|가|이동|열면)/.exec(t);
    if (mTab) tabKey = tabKeyOf(mTab[1]);
    var zoneMap = { '냉동실': ['freezer', 'freezer'], '냉동고': ['freezer', 'freezer'], '냉장실': ['fridge', 'fridge_shelf'], '냉장고': ['fridge', 'fridge_shelf'], '야채칸': ['fridge', 'fridge_veg'], '신선칸': ['fridge', 'fridge_veg'], '팬트리': ['pantry', ''], '상온': ['room', 'room_temp'] };
    var move = null;
    var mMv = /(?:^|\s|,)([가-힣A-Za-z0-9]{1,12})\s*(?:를|을|이|가|은|는)?\s*(?:냉동실|냉동고|냉장실|냉장고|야채칸|신선칸|팬트리|상온)\s*(?:로|으로)\s*(?:옮겨|옮기|이동|넣어|보내)/.exec(t);
    if (mMv) { var zw = /(냉동실|냉동고|냉장실|냉장고|야채칸|신선칸|팬트리|상온)/.exec(mMv[0]); move = { name: mMv[1], zone: zoneMap[zw[1]][0], loc: zoneMap[zw[1]][1], label: zw[1] }; }
    var pin = '';
    var mPin = /([가-힣A-Za-z0-9]{1,12})\s*(?:를|을|이|가|은|는)?\s*맨\s*(?:위|앞)\s*(?:로|으로)?\s*(?:올려|옮겨|보내|배치)?/.exec(t);
    if (mPin && /(올려|옮겨|보내|배치)/.test(t) && !/(어떻게|방법|법\s*\??$|싶어|옮기기)/.test(t)) pin = mPin[1];
    if (!rec && !tabKey && !move && !pin) return null;
    return { kind: 'plus', op: 'mixed-ui', rec: rec, recTxt: recTxt, tabKey: tabKey, move: move, pin: pin, text: t };
  }
  function execMixedUi(intent) {
    var lines = []; var did = 0; var B = window.WooriGamjaBrain;
    if (intent.rec && intent.rec.kind === 'plus' && intent.rec.op === 'record-text') {
      var fld = intent.rec.fields; var b0 = snapNow();
      try { applyOneAction({ kind: 'tx', title: fld.title, data: fld }); finishUndo(b0, '기록', { byGamja: true, kind: 'save' }); lines.push('✅ ' + fld.title + ' ' + won(fld.amount) + ' 기록 (' + fld.category + ' · ' + fld.method + ')'); did++; } catch (e1) { lines.push('⚠️ 기록 실패: ' + String(e1 && e1.message || e1)); }
    } else if (intent.rec && intent.rec.kind === 'actions' && intent.rec.actions && intent.rec.actions.length) {
      var b1 = snapNow(); try { intent.rec.actions.forEach(function (a, i) { applyOneAction(a, 'mu' + i); }); finishUndo(b1, '기록', { byGamja: true, kind: 'save' }); lines.push('✅ ' + (intent.rec.actions[0].title || intent.rec.actions[0].data && intent.rec.actions[0].data.title || '기록') + ' 기록'); did++; } catch (e2) { lines.push('⚠️ 기록 실패: ' + e2); }
    }
    if (intent.move) {
      var nk = normKey(intent.move.name); var hit = null;
      loadFridge().forEach(function (it) { var w = String(it.name || '').split(/\s+/)[0]; if (w && normKey(w).indexOf(nk) >= 0 && !hit) hit = { key: it._key || it._storageKey || ('custom_' + it.id), obj: it }; });
      if (!hit) { var arrKeys = Object.keys(localStorage).filter(function (k) { return /^(custom_|pantry_item_|med_item_)/.test(k); }); arrKeys.forEach(function (k) { try { var o = JSON.parse(localStorage.getItem(k)); var w2 = String(o.name || '').split(/\s+/)[0]; if (!hit && w2 && normKey(w2).indexOf(nk) >= 0) hit = { key: k, obj: o }; } catch (e) {} }); }
      if (hit) { var b2 = snapNow(); var ob = hit.obj; if (intent.move.zone === 'pantry') { ob.zone = 'pantry'; ob.loc = 'pantry'; } else { ob.zone = intent.move.zone; ob.loc = intent.move.loc; } sj(hit.key, ob); finishUndo(b2, '냉장고 위치 이동', { byGamja: true, kind: 'edit' }); lines.push('🧊 ‘' + ob.name + '’ → ' + intent.move.label + '으로 옮겼어요'); did++; }
      else lines.push('⚠️ ‘' + intent.move.name + '’을 냉장고에서 못 찾았어요');
    }
    if (intent.pin) { var pins = pinTopList().filter(function (x) { return normKey(x) !== normKey(intent.pin); }); pins.unshift(intent.pin); sj('pjs_pin_top_v1', pins); lines.push('📌 ‘' + intent.pin + '’ 맨 위로 올렸어요'); did++; }
    if (intent.tabKey) { try { if (window.WooriAppHooks && WooriAppHooks.switchHub) WooriAppHooks.switchHub(intent.tabKey); else if (window.WooriAIApp) WooriAIApp.switchHub(intent.tabKey); } catch (e3) {} var tname = { ledger: '가계부', fridge: '냉·식재료', pantry: '팬트리', med: '약·영양제', asset: '자산·주식', tax: '연말정산', ins: '보험', car: '차량', event: '경조사' }[intent.tabKey] || intent.tabKey; lines.push('📂 ' + tname + ' 탭을 열었어요'); did++; }
    reloadApp(); applyPinnedOrder();
    return ans('🧩 한 번에 ' + did + '가지 처리했어요', lines, { undo: true });
  }


  /* ============================================================
   * 14) 무조사·무수량 띄어쓰기 나열 자동 분리 (식재료·팬트리·약 사전 기준)
   * ============================================================ */
  var PANTRY_WORDS = /^(휴지|두루마리휴지|치약|칫솔|비누|세제|세탁세제|섬유유연제|샴푸|린스|바디워시|수건|면도기|기저귀|물티슈|랩|호일|비닐봉지|봉지|쌀|라면|참치캔|통조림|김|미역|멸치|건어물|고추장|된장|간장|소금|설탕|밀가루|식용유|참기름|들기름|꿀|잼|커피|차|녹차|보리차|캔디|초콜릿|견과류|아몬드|호두|땅콩|건포도|대추|버섯가루|다시마|가쓰오부시|마요네즈|케첩|머스타드|소스|양념|카레|짜장|부침가루|튀김가루|전분|빵가루|오트밀|시리얼|우유팩|종이컵|면봉|마스크|건전지|테이프|접착제|메모지|볼펜|형광펜)$/;
  var MED_WORDS = /^(엽산|활성엽산|오메가3|오메가|비타민|비타민D|비타민C|비타민B|유산균|프로바이오틱스|마그네슘|철분|아연|칼슘|루테인|종합비타민|멀티비타민|코엔자임|코큐텐|밀크씨슬|글루코사민|콜라겐|프로폴리스|홍삼|아스피린|타이레놀|소화제|제산제|알레르기약|감기약|더폴릭|포시가|글루코파지|메트포르민)$/;
  function foodLookup(name) { try { if (window.WooriFoodStorage && typeof window.WooriFoodStorage.lookup === 'function') return window.WooriFoodStorage.lookup(name); } catch (e) {} return null; }
  function foodLocOf(name, hintZone) {
    var hz = hintZone || '';
    if (hz === 'freezer') return { zone: 'freezer', loc: 'freezer' };
    if (hz === 'fridge_veg') return { zone: 'fridge', loc: 'fridge_veg' };
    if (hz === 'room') return { zone: 'room', loc: 'room_temp' };
    if (hz === 'fridge') return { zone: 'fridge', loc: 'fridge_shelf' };
    if (hz === 'pantry') return { zone: 'pantry', loc: '' };
    var it = foodLookup(name) || {};
    var st = String(it.zoneHint || it.storage || '').toLowerCase();
    if (/freez|냉동/.test(st)) return { zone: 'freezer', loc: 'freezer' };
    if (/veg|채소|야채/.test(st)) return { zone: 'fridge', loc: 'fridge_veg' };
    if (/room|상온|실온/.test(st)) return { zone: 'room', loc: 'room_temp' };
    if (/pantry|팬트리/.test(st)) return { zone: 'pantry', loc: '' };
    if (/door/.test(st)) return { zone: 'fridge', loc: 'fridge_door' };
    return { zone: 'fridge', loc: 'fridge_shelf' };
  }
  function wholeKnownName(full) {
    var norm = normKey(full);
    var r0 = foodLookup(full); if (r0 && r0.matched === 'exact' && normKey(r0.name || '') === norm) return true;
    var all = loadFridge().concat(loadPantry(), loadMed());
    if (all.some(function (x) { return normKey(x.name) === norm || normKey(String(x.name || '').split(/\s+/)[0]) === norm; })) return true;
    var f = full.replace(/\s+/g, '');
    return PANTRY_WORDS.test(f) || MED_WORDS.test(f);
  }
  function splitTokensOf(itemStr) {
    var toks = String(itemStr || '').trim().split(/\s+/).filter(Boolean);
    if (toks.length < 2) return null;
    var out = []; var i = 0;
    while (i < toks.length) {
      var tk = toks[i]; var qty = 1;
      // "우유 2개" 같은 수량이 붙은 토큰 묶기
      if (i + 1 < toks.length && /^\d+(?:개|모|병|봉|장|캔|통|팩|입|구|알)$/.test(toks[i + 1])) { qty = Number(String(toks[i + 1]).replace(/[^0-9]/g, '')) || 1; i += 2; }
      else i += 1;
      var name = tk.replace(/(?:은|는|이|가|을|를|도)$/g, '').trim(); if (!name) return null;
      var kind = '';
      if (MED_WORDS.test(name) || loadMed().some(function (m) { return normKey(m.name).indexOf(normKey(name)) >= 0; })) kind = 'med';
      else if (PANTRY_WORDS.test(name) || loadPantry().some(function (p) { return normKey(String(p.name || '').split(/\s+/)[0]) === normKey(name); })) kind = 'pantry';
      else if (foodLookup(name) || loadFridge().some(function (f) { return normKey(String(f.name || '').split(/\s+/)[0]) === normKey(name); })) kind = 'fridge';
      if (!kind) return null;
      out.push({ name: name, kind: kind, qty: qty });
    }
    return out.length >= 2 ? out : null;
  }
  function listSplitIntent(t) {
    if (!/(넣어|추가|담아|채워|등록)/.test(t)) return null;
    if (!/(줘|주세요|줘요|놔|해)\s*$/.test(t)) return null;
    if (/(,\s*\S|\s(?:랑|하고|와|과)\s)/.test(t)) return null;
    if (/\d[\d,]*\s*(?:만|천|백)?\s*원/.test(t)) return null;
    var itemStr = String(t).replace(/(?:냉장고|냉장실|냉동고|냉동실|팬트리|창고|야채칸|신선칸|상온|실온|서랍|선반|칸)\s*(?:에|에는|에다|으로|로)?\s*/g, ' ').replace(/(?:에다|에|으로|로)?\s*(?:추가해|추가|넣어|담아|채워|등록해|등록)\s*(?:줘|주세요|줘요|놔|해)?\s*$/g, '').replace(/\s+/g, ' ').trim();
    if (!itemStr || itemStr.split(/\s+/).length < 2) return null;
    if (wholeKnownName(itemStr)) return null; // 김밥용 단무지·닭 윗날개 같은 복합 품목명 유지
    var toks = splitTokensOf(itemStr); if (!toks) return null;
    var hint = '';
    if (/냉동실|냉동고/.test(t)) hint = 'freezer'; else if (/야채칸|신선칸/.test(t)) hint = 'fridge_veg'; else if (/냉장고|냉장실/.test(t)) hint = 'fridge'; else if (/팬트리|창고/.test(t)) hint = 'pantry'; else if (/상온|실온/.test(t)) hint = 'room';
    return { kind: 'plus', op: 'list-split', items: toks, hint: hint, text: t };
  }
  function execListSplit(intent) {
    var before = snapNow(); var lines = []; var n = 0;
    (intent.items || []).forEach(function (it, i) {
      try {
        if (it.kind === 'fridge') {
          var loc = (intent.hint === 'pantry') ? null : foodLocOf(it.name, intent.hint);
          if (!loc) { applyOneAction({ kind: 'pantry_item', title: it.name, data: { name: it.name, qty: it.qty, zone: 'pantry', note: '나열 자동 분리' } }, 'ls' + i); }
          else applyOneAction({ kind: 'fridge_item', title: it.name, data: { name: it.name, qty: it.qty, zone: loc.zone, loc: loc.loc, expiry: '', note: '나열 자동 분리' } }, 'ls' + i);
          n++;
        } else if (it.kind === 'pantry') { applyOneAction({ kind: 'pantry_item', title: it.name, data: { name: it.name, qty: it.qty, zone: 'pantry', note: '나열 자동 분리' } }, 'ls' + i); n++; }
        else { applyOneAction({ kind: 'med_item', title: it.name, data: { name: it.name, times: '', days: '매일', note: '나열 자동 분리' } }, 'ls' + i); n++; }
        var tag = it.kind === 'med' ? '💊' : (it.kind === 'pantry' ? '📦' : '🧊');
        lines.push(tag + ' ' + it.name + ' ' + it.qty + '개');
      } catch (e) { lines.push('⚠️ ' + it.name + ' 추가 실패'); }
    });
    finishUndo(before, '나열 품목 추가', { byGamja: true, kind: 'save' }); reloadApp();
    return ans('✅ ' + n + '개 품목을 각각 나눠서 추가했어요', lines, { undo: true });
  }
  function splitNameActions(actions) {
    if (!actions || !actions.length) return actions;
    var out = [];
    actions.forEach(function (a) {
      try {
        if (a && (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item') && a.data && a.data.name && /\s/.test(String(a.data.name).trim())) {
          var nm = String(a.data.name).trim();
          if (!wholeKnownName(nm)) {
            var toks = splitTokensOf(nm);
            if (toks && toks.length >= 2) {
              var hint = a.data.loc || a.data.zone || '';
              toks.forEach(function (it, i) {
                if (a.kind === 'fridge_item' && it.kind === 'fridge') {
                  var loc = foodLocOf(it.name, hint); out.push({ kind: 'fridge_item', tab: 'fridge', title: it.name, data: Object.assign({}, a.data, { name: it.name, qty: it.qty, zone: loc.zone, loc: loc.loc }) });
                } else if (it.kind === 'med') out.push({ kind: 'med_item', tab: 'med', title: it.name, data: { name: it.name, qty: it.qty, times: '', days: '매일', note: a.data.note || '' } });
                else out.push({ kind: 'pantry_item', tab: 'pantry', title: it.name, data: { name: it.name, qty: it.qty, zone: 'pantry', note: a.data.note || '' } });
              });
              return;
            }
          }
        }
      } catch (e) {}
      out.push(a);
    });
    return out;
  }


  /* ============================================================
   * 15) 해외 코인(USDT/달러 평단) · 주식 5종 계좌 · 부동산 순자산 + 연말정산 도미노
   * ============================================================ */
  function fxRate() { try { var m = gj('asset_market_cache', {}) || {}; var f = Number(m.fx); if (f > 500 && f < 3000) return f; } catch (e) {} return 1460; }
  function coinNameOf(raw) {
    var t = String(raw || ''); var m = [['비트코인|비트|BTC', '비트코인', 'BTC'], ['이더리움|이더|ETH', '이더리움', 'ETH'], ['솔라나|SOL', '솔라나', 'SOL'], ['리플|XRP', '리플', 'XRP'], ['도지|DOGE', '도지코인', 'DOGE'], ['테더|USDT', '테더(USDT)', 'USDT'], ['에이다|ADA', '에이다', 'ADA'], ['BNB|비엔비', 'BNB', 'BNB']];
    for (var i = 0; i < m.length; i++) if (new RegExp(m[i][0], 'i').test(t)) return { name: m[i][1], symbol: m[i][2] };
    return null;
  }
  function loadCoins() { return readPrefix('asset_coin_').map(function (e) { return { key: e.key, obj: e.obj }; }).filter(function (x) { return x.obj && x.obj.id && !x.obj.deleted; }); }
  function coinTradeApply(t, o) {
    // o: {coin:{name,symbol}, qty, usd, exchange, side}
    if (!o.coin || !(o.qty > 0)) return null;
    var fx = fxRate(); var krw = Math.round(o.usd * fx);
    var before = snapNow(); var keys = Object.keys(localStorage);
    var ex = loadCoins().filter(function (x) { return (x.obj.symbol || '').toUpperCase() === o.coin.symbol || normKey(x.obj.name).indexOf(normKey(o.coin.name)) >= 0; })[0];
    var side = o.side || 'buy';
    var msg = '';
    if (side === 'sell') {
      if (!ex || !(Number(ex.obj.qty) > 0)) return ans('📉 팔 코인이 없어요', ['보유 중인 ' + o.coin.name + '이(가) 없어요.']);
      var nq = Math.max(0, Number(ex.obj.qty) - o.qty); ex.obj.qty = nq; sj(ex.key, ex.obj); msg = '📉 ' + o.coin.name + ' ' + o.qty + '개 매도 · 남은 ' + nq + '개';
    } else {
      var id = ex ? ex.key : ('asset_coin_' + Date.now().toString(36) + 'c');
      var c = ex ? ex.obj : { id: id, symbol: o.coin.symbol, name: o.coin.name, exchange: o.exchange || '', qty: 0, avgKrw: 0 };
      var oq = Number(c.qty) || 0, oa = Number(c.avgKrw) || 0;
      c.qty = oq + o.qty; c.avgKrw = Math.round(((oq * oa) + (o.qty * krw)) / Math.max(1, c.qty));
      c.avgUsd = Number((((oq * (Number(c.avgUsd) || (oa / fx))) + (o.qty * o.usd)) / Math.max(1, c.qty)).toFixed(6));
      c.currency = 'USD'; if (o.exchange) c.exchange = o.exchange;
      sj(id, c); msg = '🪙 ' + o.coin.name + ' ' + o.qty + '개 매수 · 평단 $' + o.usd + ' (원화 약 ' + won(krw) + ' · 환율 ' + fx.toLocaleString('ko-KR') + '원)';
    }
    finishUndo(before, '코인 거래', { byGamja: true, kind: 'save' }); reloadApp();
    return ans('🪙 해외 코인 기록 완료', [msg, '평단은 달러·원화 함께 저장해요' + (o.exchange ? ' · 거래소 ' + o.exchange : '')], { undo: true, focus: { tab: 'asset' } });
  }
  function coinUsdIntent(t) {
    var hasEx = /(Binance|Bybit|OKX|Upbit|Bithumb|바이낸스|바이비트|오케이엑스|업비트|빗썸)/i.test(t);
    if (!/(비트코인|비트|BTC|이더|ETH|솔라나|SOL|XRP|리플|도지|DOGE|테더|USDT|ADA|BNB)/i.test(t)) return null;
    if (!/(달러|USD|USDT|\$|평단|샀어|매수|팔았|매도|Filled|filled|BUY|SELL|Buy|Sell)/.test(t)) return null;
    var tCoin = t.replace(/바이비트|비트겟|업비트|빗썸|바이낸스|Bybit|Upbit|Bithumb|Binance|OKX/gi, ' ');
    var coin = coinNameOf(tCoin); if (!coin) return null;
    var ex = (/(Binance|바이낸스)/i.test(t) ? 'Binance' : /(Bybit|바이비트)/i.test(t) ? 'Bybit' : /(OKX|오케이엑스)/i.test(t) ? 'OKX' : /(Upbit|업비트)/i.test(t) ? 'Upbit' : /(Bithumb|빗썸)/i.test(t) ? 'Bithumb' : '');
    var side = /(팔았|매도|SELL|Sell)/.test(t) ? 'sell' : 'buy';
    var q = (/(?:qty|quantity|Qty|filled|Filled|수량)?\s*([\d.]+)\s*(?:개|코인|주)?\s*(?:[A-Z]{2,10}USDT)/i.exec(t) || /([\d.]+)\s*(?:개|코인|주)/.exec(t) || /(?:qty|Qty|filled|Filled|BUY|SELL|Buy|Sell)[^\d]{0,8}([\d.]+)/.exec(t) || /([\d.]+)\s*@/.exec(t));
    var p = /([\d,]+(?:\.\d+)?)\s*(?:달러|USD)/i.exec(t) || /@\s*([\d,]+(?:\.\d+)?)/.exec(t) || /(?:USD|USDT|달러|\$)\s*([\d,]+(?:\.\d+)?)/i.exec(t);
    var qty = q ? Number(q[1]) : 0; var usd = p ? Number(String(p[1]).replace(/,/g, '')) : 0;
    if (/USDT/i.test(coin.symbol + t) && !usd && !/테더/.test(t)) { usd = 1; }
    if (!(qty > 0) || !(usd > 0)) return null;
    return { kind: 'plus', op: 'coin-usd', coin: coin, qty: qty, usd: usd, exchange: ex, side: side, text: t };
  }
  function stockAccountInfoIntent(t) {
    if (/\d[\d,]*\s*(?:만|천|백)?\s*원/.test(t) || /(배당|분배금|입금|적립|들어왔|재투자 기록)/.test(t)) return null;
    if (!/(ISA|연금저축|IRP|RIA|일반\s*계좌|퇴직연금|주식\s*계좌|\d+종\s*계좌|계좌\s*(?:비교|차이))/i.test(t)) return null;
    if (!/(특징|설명|세금|과세|출금|의무보유|재투자|배당|어떻게|뭐야|알려|차이|비교|유리|조건)/.test(t)) return null;
    var lines = [];
    if (/ISA/i.test(t)) lines.push('· ISA: 비과세 + 초과분 9.9% 분리과세 · 계좌 안에서 재투자 · 의무보유 3년');
    if (/연금저축|IRP|퇴직연금/i.test(t)) lines.push('· 연금저축·IRP: 과세이연(세전 100% 계좌 내 재투자) · 55세 전 중도 출금 시 기타소득세 등 불이익 경고');
    if (/RIA/i.test(t)) lines.push('· RIA(국내시장복귀계좌): 1년 의무보유 · 타계좌 해외주식 순매수 주의 · 입고된 해외주식 배당은 일반계좌 귀속');
    if (/일반\s*계좌/i.test(t)) lines.push('· 일반계좌: 배당·매도차익 세후 15.4% 출금 가능');
    if (!lines.length) lines = ['· 일반(세후 15.4% 출금) / ISA(비과세·9.9% 재투자) / 연금저축·IRP(과세이연·55세 전 출금 경고) / RIA(1년 의무보유·해외주식 배당 일반계좌 귀속)'];
    return { kind: 'plus', op: 'answer', icon: '📊', title: '📊 주식 5종 계좌 특징', lines: lines.concat(['계좌 유형별로 배당·출금 세금이 달라요. 종목 추가 시 계좌 유형을 함께 적어 두면 배당 기록에 자동 반영돼요.']) };
  }
  function realEstateSave(t) {
    var type = /(분양권)/.test(t) ? '분양권' : /(자가|내\s*집|우리집|보유\s*집)/.test(t) ? '자가' : /(전세)/.test(t) ? '전세' : /(월세)/.test(t) ? '월세' : /(임대)/.test(t) ? '임대' : '';
    if (!type) return null;
    if (!/(시세|가격|매매가|\d[\d,]*\s*(?:억|만)\s*원?|보증금|주담대|대출)/.test(t)) return null;
    var pick = function (re) { var m = re.exec(t); return m ? parseWonLoose(m[1] + (m[2] || '')) : 0; };
    var price = pick(/(?:시세|가격|매매가|집값|분양가)\s*([\d,]+(?:\.\d+)?)\s*(억|천만|백만|만|천)?/) || pick(/(?:자가|집)\s*([\d,]+(?:\.\d+)?)\s*(억|천만|만|천)?/);
    if (!price && /(전세|월세)/.test(type)) price = pick(/(?:보증금|전세|월세)\s*([\d,]+(?:\.\d+)?)\s*(억|천만|백만|만|천)?/);
    var mortgage = pick(/주담대(?:\s*잔액|\s*대출)?\s*([\d,]+(?:\.\d+)?)\s*(억|천만|백만|만|천)?/) || pick(/대출\s*([\d,]+(?:\.\d+)?)\s*(억|천만|백만|만|천)?/);
    var deposit = pick(/세입자\s*보증금\s*([\d,]+(?:\.\d+)?)\s*(억|천만|백만|만|천)?/) || pick(/보증금\s*([\d,]+(?:\.\d+)?)\s*(억|천만|백만|만|천)?/);
    var rent = pick(/월세\s*([\d,]+(?:\.\d+)?)\s*(만|천)?\s*원?/);
    if (!price && !mortgage && !deposit && !rent) return null;
    if (!/저장|등록|기록|입력|추가|넣어|해/.test(t) && !(/시세|주담대|보증금/.test(t) && /\d/.test(t))) return null;
    var before = snapNow();
    sj('pjs_realestate_v1', { type: type, price: price, mortgage: mortgage, tenantDeposit: deposit, monthlyRent: rent, updatedAt: Date.now() });
    finishUndo(before, '부동산 기록', { byGamja: true, kind: 'save' });
    var equity = price - mortgage - deposit;
    return Object.assign(ans('🏠 ' + type + ' 기록 저장 완료', ['시세 ' + won(price) + ' − 주담대 ' + won(mortgage) + ' − 세입자 보증금 ' + won(deposit) + ' = 순수 내 집 지분 ' + won(equity) + (rent ? ' · 월세 ' + won(rent) : ''), '연말정산 월세·전세대출·주담대·청약 공제 판별에도 연결돼요.'], { icon: '🏠' }), { kind: 'plus', op: 'answer' });
  }
  function realEstateQuery(t) {
    if (!/(집\s*순자산|주택\s*순자산|내\s*집\s*지분|부동산\s*순자산|집\s*얼마나\s*내\s*거|집\s*자산)/.test(t)) return null;
    var re = gj('pjs_realestate_v1', null); if (!re) return { kind: 'plus', op: 'answer', icon: '🏠', title: '🏠 부동산 기록이 없어요', lines: ['“자가 시세 6억 주담대 2억”처럼 말하면 순수 내 집 지분을 계산해요.'] };
    var eq = (Number(re.price) || 0) - (Number(re.mortgage) || 0) - (Number(re.tenantDeposit) || 0);
    return { kind: 'plus', op: 'answer', icon: '🏠', title: '🏠 순수 내 집 지분 ' + won(eq), lines: ['유형 ' + (re.type || '자가') + ' · 시세 ' + won(re.price || 0) + ' − 주담대 ' + won(re.mortgage || 0) + ' − 세입자 보증금 ' + won(re.tenantDeposit || 0), '순자산 = 현재 시세 − (주담대 + 세입자 보증금)'] };
  }
  function houseFlagIntent(t) {
    if (!/(세대주|무주택|유주택)/.test(t)) return null;
    if (!/(이야|야|맞아|등록|저장|기억|해\s*줘|입니다|이에요|아니야|있어)$/.test(t.trim())) return null;
    var f = gj('pjs_house_flags_v1', {}) || {};
    if (/(세대주)/.test(t)) f.head = !/(세대주\s*아니|세대원)/.test(t); else if (/(세대원)/.test(t)) f.head = false;
    if (/(무주택)/.test(t)) f.noHouse = !/(무주택\s*아니|유주택)/.test(t); if (/(유주택)/.test(t)) f.noHouse = false;
    sj('pjs_house_flags_v1', f);
    return { kind: 'plus', op: 'answer', icon: '🏠', title: '🏠 주택 요건을 기억해 둘게요', lines: ['세대주: ' + (f.head ? '예' : '아니오/미상') + ' · 무주택: ' + (f.noHouse ? '예' : '아니오/미상')] };
  }
  function housingTaxIntent(t) {
    if (!/(월세\s*세액공제|전세대출|주담대|청약저축|청약\s*공제|주택\s*공제)/.test(t)) return null;
    if (!/(되나|될까|가능|공제|얼마|알려|어때|판별|체크|줄어|같아|돼|되요|가능해)/.test(t)) return null;
    var Y = window.WooriYearend; var yd = Y && Y.getYearData ? Y.getYearData(new Date().getFullYear()) : null;
    var gross = (yd && yd.gross && yd.gross.A) || 0;
    var f = gj('pjs_house_flags_v1', {}) || {}; var re = gj('pjs_realestate_v1', null) || {};
    var lease = gj('home_lease', null) || {};
    var head = f.head === true; var noHouse = f.noHouse === true;
    var lines = ['총급여 ' + (gross ? won(gross) : '미입력') + ' · 세대주 ' + (head ? '예' : '미확인') + ' · 무주택 ' + (noHouse ? '예' : '미확인')];
    var ok = true; var sums = [];
    if (/월세\s*세액공제/.test(t)) {
      var rentYr = (Number(lease.monthlyRent) || 0) * 12 || (Number(re.monthlyRent) || 0) * 12;
      ok = head && noHouse && gross > 0 && gross <= 70000000;
      sums.push('월세 세액공제: ' + (ok ? '가능' : '요건 확인 필요') + ' (무주택 세대주 + 총급여 7,000만 이하, 5,500만 이하 17%·초과 15%)' + (rentYr ? ' · 연 월세 ' + won(rentYr) + ' → 최대 약 ' + won(Math.round(rentYr * (gross <= 55000000 ? 0.17 : 0.15))) : ''));
    }
    if (/전세대출/.test(t)) { ok = head && noHouse && gross > 0 && gross <= 50000000; sums.push('전세대출 원리금: ' + (ok ? '가능' : '요건 확인 필요') + ' (무주택 세대주 + 총급여 5,000만 이하, 원리금 상환액 40%·한도 400만)'); }
    if (/주담대/.test(t)) { ok = head && noHouse && gross > 0 && gross <= 80000000; sums.push('주담대 이자: ' + (ok ? '가능' : '요건 확인 필요') + ' (무주택 세대주 + 총급여 8,000만 이하 등)'); }
    if (/청약/.test(t)) { ok = gross > 0 && gross <= 70000000; sums.push('청약저축: ' + (ok ? '가능' : '요건 확인 필요') + ' (총급여 7,000만 이하, 연 300만 소득공제)'); }
    return { kind: 'plus', op: 'answer', icon: '🏠', title: '🏠 연말정산 주택 공제 판별', lines: lines.concat(sums, ['세대주·무주택 여부는 “세대주야 무주택이야”라고 말하면 기억해요. 실제 공제는 홈택스 자료로 최종 확인해 주세요.']) };
  }

  /* ============================================================
   * 3-b) 🧑‍🏫 자비스 감자 — 포켓집사 앱 사용법 Q&A (0원 · 공통 preNormalize 위에서 동작)
   *   · 앱의 모든 기능을 반말·존댓말·오타·줄임말·"왜 안 돼?"·"어디 있어?" 질문 그대로 이해한다
   *   · 답마다 1탭 이동 버튼(choices)을 함께 준다
   * ============================================================ */
  var USAGE_HELP_TOPICS = [
    { key: 'ios_notif', re: /알림\s*자동\s*기입|(아이폰|안드로이드|결제\s*알림|문자|카톡).*(알림|기입|감지|안\s*돼|안돼|왜|어떻게|어디|켜|꺼|복사|붙여넣|돼)/, title: '🍎 알림 자동 기입 사용법', lines: [
      '아이폰은 보안상 결제 알림 자동 감지가 안 돼요. 결제 문자·카톡을 복사해 [🔔 알림 자동 기입]에 붙여넣으면 0원으로 바로 자동 입력돼요! (안드로이드는 누락된 문자만 붙여넣으면 돼요)',
      '경로: 가계부 상단 🔔 알림 자동 기입 → 문자·카톡 붙여넣기 → 확인 후 저장',
      '아이폰 알림 자동 기입이 필요하면 iOS 단축어(자동화)로 결제 문자를 복사해 두는 방법도 안내해 드릴게요.'
    ], choices: [{ label: '🔔 알림 자동 기입 열기', key: 'notif-open', primary: true }, { label: '📒 가계부로', key: 'tab:ledger' }] },
    { key: 'pay_hide', re: /페이\s*관리|페이\s*머니|충전\s*페이.*(숨|끄|꺼|켜|복구|없애)|페이.*(숨기|숨김|없애|복구|해제)/, title: '💳 페이 관리 숨기기·복구', lines: [
      '☰ 전체 메뉴 맨 위의 [💳 페이 관리 끄기]를 누르면 가계부의 충전 페이·선불카드 창이 통째로 숨겨져요.',
      '다시 보이려면 ☰ 전체 메뉴 → [💳 페이 관리 켜기], 또는 저에게 “페이 관리 켜 줘”라고 말해 주세요.'
    ], choices: [{ label: '💳 페이 관리 끄기', key: 'pay-off', primary: true }, { label: '☰ 전체 메뉴 열기', key: 'allmenu' }] },
    { key: 'card_order', re: /(카드|섹션|항목|페이).*(순서|정렬|이동)|^순서\s*(바꾸|변경|이동)|순서.*(바꾸|변경|이동|정리)|맨\s*위로|맨\s*아래로|한\s*칸\s*위/, title: '↕️ 카드 순서 바꾸기', lines: [
      '카드·섹션·상단 탭을 0.45초 길게 누르면 [⬆️ 맨 위로 · 🔼 한 칸 위로 · 🔽 한 칸 아래로 · ⬇️ 맨 아래로] 팝업이 떠요. 원하는 위치를 1탭 하면 돼요!',
      '또는 가계부 상단 [↕️ 순서] 버튼으로 위·아래로 옮길 수도 있어요. 저장한 순서는 그대로 유지돼요.',
      '기본 순서는 [목표 요약 카드 → 월간 달력 → 나머지]이고, [기본순서] 버튼으로 언제든 되돌릴 수 있어요.'
    ], choices: [{ label: '↕️ 순서 편집 켜기', key: 'order-mode', primary: true }, { label: '📒 가계부로', key: 'tab:ledger' }] },
    { key: 'widget', re: /위젯.*(지우|삭제|없애|빼|어떻|어디|추가|설치|크기|바꾸)|홈\s*화면.*위젯/, title: '🏠 홈 화면 위젯 사용법', lines: [
      '홈 화면 빈 곳을 길게 누르기 → 위젯 → 포켓집사 → 1×1 감자 · 2×1 · 4×1 위젯을 고르면 돼요.',
      '지우기: 홈 화면에서 위젯을 길게 누른 뒤 [제거]를 누르면 돼요.',
      '위젯을 누르면 오늘 가능 금액·임박 재료가 바로 보여요.'
    ], choices: [{ label: '🐱 감자 탭으로', key: 'tab:gamja' }] },
    { key: 'report_share', re: /성적표/, title: '📸 살림 성적표 공유', lines: [
      '☰ 전체 메뉴 또는 가계부 상단의 [📸 성적표 공유]를 누르면 이번 달 살림 성적표 이미지(1080×1350)를 만들어요.',
      '이미지를 저장하거나 카카오톡·문자로 바로 공유할 수 있어요. 감자 집사가 이번 달 한 줄 평가도 넣어 줘요.'
    ], choices: [{ label: '📸 성적표 만들기', key: 'report-open', primary: true }] },
    { key: 'ai_credit', re: /AI\s*크레딧|정밀\s*분석.*(크레딧|한도|무료|유료|몇|얼마|제한)|AI\s*몇\s*(장|번)|무료\s*체험|전용판|스토어판|정밀\s*분석\s*(제한|무료|얼마나|몇)/, title: '✨ AI 정밀 분석 · 크레딧 안내', lines: [
      '스토어판은 매일 무료 체험이 있고, 광고를 보면 AI 크레딧을 충전할 수 있어요.',
      '전용판(원준·은희 방)은 AI 정밀 분석이 무제한이고 광고가 없어요. 0원 무료 OCR은 어느 판에서나 무제한이에요.'
    ], choices: [{ label: '📷 사진·영수증 열기', key: 'ai-open', primary: true }] },
    { key: 'receipt', re: /영수증|사진.*(올리|찍|업로드|인식)|무료\s*OCR|AI\s*정밀|정밀\s*분석|OCR/, title: '🧾 영수증 사진으로 자동 입력', lines: [
      '가계부 상단 [영수증] 버튼을 누르거나 감자에게 “영수증 사진 올릴게요”라고 말해요. 사진·캡처를 고르고 [✨ 바로 읽기]를 누르면 돼요.',
      '0원 무료 OCR이 먼저 읽고, 실물 종이 영수증처럼 잘 안 읽히면 [✨ AI 정밀 분석]으로 이어서 읽어요.',
      '과일·야채·반찬 같은 포괄 품목은 미리보기 카드에서 1탭(사과·귤·딸기…)으로 구체화할 수 있어요.'
    ], choices: [{ label: '📷 사진·영수증 열기', key: 'ai-open', primary: true }, { label: '📒 가계부로', key: 'tab:ledger' }] },
    { key: 'share', re: /공용방\s*공유|공용방|공유방|가족\s*공유|같이\s*쓰|공유\s*설정|초대|초대\s*코드/, title: '👨‍👩‍👧 공용방 · 가족 공유', lines: [
      '☰ 전체 메뉴 → [공용방·가족 공유]에서 공유 코드를 만들거나, 상대의 초대 코드를 넣으면 같은 가계부·냉장고를 함께 써요.',
      '은희님(@eunhi7)처럼 가족이 이미 연결돼 있으면 한 번만 연결하면 계속 같은 방으로 동기화돼요.',
      '가족에게 앱 빈 틀을 보내고 싶으면 “미니앱 누구한테 전달해 줘”라고 말해 주세요.'
    ], choices: [{ label: '🔗 공유 설정 열기', key: 'share-open', primary: true }] },
    { key: 'backup', re: /백업|내보내기|엑셀|CSV|csv|파일로\s*저장|데이터\s*옮기|폰\s*바꿨|복구.*(백업|폰|파일|데이터)|백업.*복구/, title: '💾 백업 · 복구 · 내보내기', lines: [
      '☰ 전체 메뉴 → [백업·내보내기]에서 기기 백업 파일(JSON)을 저장하거나 엑셀(CSV)로 내보낼 수 있어요.',
      '새 폰으로 옮길 때: 이전 폰에서 백업 파일 저장 → 새 폰에서 [백업 복구]로 불러오기 하면 돼요.',
      '실수로 지운 기록은 ☰ 전체 메뉴 → 🧺 안심 휴지통(7일 보관)에서 복구할 수 있어요.'
    ], choices: [{ label: '☰ 전체 메뉴 열기', key: 'allmenu', primary: true }] },
    { key: 'bigfont', re: /큰\s*글씨|글씨.*(크|키워|작게)|글자.*(크|키워)|돋보기/, title: '👓 큰 글씨 모드', lines: [
      '☰ 전체 메뉴 맨 위 [👓 큰 글씨로 보기]를 누르면 글씨가 커져요. 다시 누르면 원래대로 돌아와요.',
      '저에게 “큰 글씨 켜 줘” / “큰 글씨 꺼 줘”라고 말해도 돼요.'
    ], choices: [{ label: '👓 큰 글씨 켜기', key: 'bigfont-on', primary: true }] },
    { key: 'fridge', re: /냉장고|유통기한|소비기한|임박|재료.*(넣|등록|추가|관리)|먹은\s*거|버린\s*거|낭비/, title: '🧊 냉장고 · 유통기한 관리', lines: [
      '🧊 냉장·식재료 탭에서 재료를 추가하거나, 사진(장보기 캡처·영수증)으로 한 번에 넣을 수 있어요.',
      '유통기한이 임박한 재료는 첫 화면 [🐱 오늘 딱 1줄]과 냉장고 탭에서 알려 줘요. 먹거나 버리면 수량이 차감돼요.',
      '저에게 “우유 냉장고에 넣어, 1월 3일까지”처럼 말해도 바로 등록돼요.'
    ], choices: [{ label: '🧊 냉장고로 이동', key: 'tab:fridge', primary: true }] },
    { key: 'pantry', re: /팬트리|창고|상온\s*보관|라면.*재고|생활용품.*관리/, title: '📦 팬트리(창고) 관리', lines: [
      '🧊 냉장·식재료 탭 안의 📦 팬트리에서 라면·쌀·휴지 같은 상온 재고를 관리해요.',
      '영수증을 찍으면 팬트리 품목도 자동으로 들어가요. 떨어지면 알려 드려요.'
    ], choices: [{ label: '📦 팬트리로 이동', key: 'tab:fridge', primary: true }] },
    { key: 'med', re: /약\s*영양제|영양제|약\s*챙기|약\s*먹|복용|처방|비타민|유산균|엽산/, title: '💊 약 · 영양제 챙기기', lines: [
      '💊 약·영양제 탭에서 약 사진·이름으로 등록하고, 복용 시간(아침·점심·저녁·식후 등)을 정하면 알려 줘요.',
      '첫 화면 [🐱 오늘 딱 1줄]의 [💊 다 먹었어요] 버튼이나 저에게 “비타민 먹었어”라고 말하면 체크돼요.'
    ], choices: [{ label: '💊 약 영양제로', key: 'tab:med', primary: true }] },
    { key: 'fixed', re: /고정비|필수\s*고정비|고정\s*지출.*(설정|넣|관리|수정)|월세.*고정|관리비.*고정/, title: '📌 필수 고정비 설정', lines: [
      '가계부 상단 [필수 고정비 · 설정 ▸]을 누르면 월세·통신비·보험료 같은 고정비를 넣을 수 있어요.',
      '고정비는 월 목표에서 자동으로 먼저 빠지고, 남은 금액이 변동 예산이 돼요.',
      '고정비 항목은 해마다 반복되고, 결제일이 다가오면 알려 드려요.'
    ], choices: [{ label: '📒 가계부로', key: 'tab:ledger', primary: true }] },
    { key: 'budget', re: /소비\s*목표|월\s*목표|목표\s*설정|예산\s*설정|월\s*예산|목표\s*금액|예산.*(정하|바꾸|수정|설정)/, title: '🎯 월 소비 목표 설정', lines: [
      '가계부 상단 [🎯 목표] 금액을 눌러 이번 달 월 소비 목표를 정하면 돼요.',
      '목표에서 필수 고정비를 빼고 변동 예산을 자동 계산해 [12월 남은 변동 금액]을 첫 화면 맨 위에 보여 줘요.',
      '저에게 “우리집 월 소비 목표 250만원으로 해 줘”라고 말해도 돼요.'
    ], choices: [{ label: '📒 가계부로', key: 'tab:ledger', primary: true }] },
    { key: 'ledger_list', re: /(지출|거래|날짜별)\s*내역\s*(보는\s*법|보는법|어떻게\s*봐|어디서\s*봐|방법|사용법|숨|안\s*보|왜)|내역\s*(검색|찾기|숨|안\s*보|왜)/, title: '📒 지출 내역 보는 법', lines: [
      '가계부의 날짜별 지출 내역은 기본엔 접혀 있어요. 검색창에 가게명·금액·#태그를 넣거나 필터를 고르면 바로 아래에 결과가 보여요.',
      '날짜별로 보려면 📅 월간 달력에서 날짜를 누르면 그날 내역이 펼쳐져요.',
      '검색 결과는 5건씩 접히지 않고 전체가 한 번에 보여요.'
    ], choices: [{ label: '📒 가계부로', key: 'tab:ledger', primary: true }] },
    { key: 'search', re: /검색|찾기|통합\s*검색|가게명/, title: '🔎 통합 검색', lines: [
      '☰ 전체 메뉴 맨 위 통합 검색창에 “우유”, “보험”, “치킨”처럼 넣으면 모든 탭에서 찾아 줘요.',
      '가계부 검색창에서는 가게명·금액·#태그로 지출을 찾을 수 있어요.'
    ], choices: [{ label: '☰ 전체 메뉴 열기', key: 'allmenu', primary: true }] },
    { key: 'calendar', re: /달력|캘린더|날짜.*(내역|지출|확인|누르|보고)/, title: '📅 월간 달력 사용법', lines: [
      '가계부의 📅 월간 달력에서 날짜를 누르면 그날 쓴 금액과 내역이 펼쳐져요.',
      '날짜 칸 색은 지출이 많을수록 진해져요. 예정된 고정비·카드 결제일도 표시돼요.'
    ], choices: [{ label: '📒 가계부로', key: 'tab:ledger', primary: true }] },
    { key: 'card_target', re: /카드\s*실적|실적.*(관리|설정|보기|어디|어떻게|달성)|전월\s*실적/, title: '💳 카드 월 실적 관리', lines: [
      '가계부 상단 [💳 카드 월 실적] 카드에서 카드를 추가하고 이번 달 목표 실적을 정하면 돼요.',
      '그 카드로 쓴 지출과 결제 알림이 자동으로 합산돼요. “롯데카드 실적 40만원”처럼 말해도 등록돼요.'
    ], choices: [{ label: '📒 가계부로', key: 'tab:ledger', primary: true }] },
    { key: 'home', re: /관리비|전기세|전기요금|수도세|가스비|집\s*탭|부동산\s*순자산|내\s*집\s*지분|주담대.*시세/, title: '🏠 집 · 관리비 · 부동산 순자산', lines: [
      '🏠 집 탭에서 관리비·전기세 월별 비교와 부동산 순자산(시세 − 주담대 − 세입자 보증금)을 볼 수 있어요.',
      '[✏️ 수정]을 눌러 시세·주담대·보증금을 넣으면 순수 내 집 지분이 자동 계산돼요.',
      '“우리집 자가 시세 6억, 주담대 2억”처럼 말해도 저장돼요.'
    ], choices: [{ label: '🏠 집으로 이동', key: 'tab:home', primary: true }] },
    { key: 'asset', re: /순자산|자산\s*(관리|탭|현황|어디|어떻)|주식|코인|ISA|연금|투자\s*현황/, title: '📈 자산 · 주식 · 코인 관리', lines: [
      '📈 자산 탭에서 통장·예금·ISA·주식·코인·연금을 한눈에 정리해요.',
      '코인은 USDT/$ 평단을 넣으면 환율로 원화 평단이 자동 계산돼요. “비트코인 0.01개 샀어”처럼 말해도 등록돼요.',
      '해외주식 배당을 말하면 RIA 입고분은 일반계좌 예수금으로 자동 분리 적립해요.'
    ], choices: [{ label: '📈 자산으로 이동', key: 'tab:asset', primary: true }] },
    { key: 'tax', re: /연말정산|간소화|세액공제|13월의\s*월급|환급/, title: '🧾 연말정산 준비', lines: [
      '🧾 연말정산 탭에서 1월 15일 간소화 자료 오픈 알림과 절세 항목을 챙겨요.',
      '월세·전세대출·주담대·청약·연금저축 같은 공제 가능 항목을 판별해요. “월세 세액공제 되나?”처럼 물어보세요.'
    ], choices: [{ label: '🧾 연말정산으로', key: 'tab:tax', primary: true }] },
    { key: 'ins', re: /보험\s*(탭|관리|등록|추가|만기|납부|정리|어디|어떻)|보험.*(관리|등록|추가|만기|납부|정리)|보험료\s*납부일/, title: '🛡️ 보험 관리', lines: [
      '🛡️ 보험 탭에서 가족·반려동물 보험을 등록하고 납부일·만기일을 챙겨요.',
      '영수증·증권 사진을 올리거나 “삼성 보험료 12만원 매달 25일”처럼 말해도 등록돼요.'
    ], choices: [{ label: '🛡️ 보험으로', key: 'tab:ins', primary: true }] },
    { key: 'car', re: /차량|자동차|주유|주차|정비|엔진오일|차\s*관리/, title: '🚗 차량 관리', lines: [
      '🚗 차량 탭에서 주유·정비·보험·검사·주차 기록을 관리해요.',
      '“엔진오일 12월 20일 교체 5만원, 다음 3월”처럼 말하면 주기 알림까지 자동으로 잡아 줘요.'
    ], choices: [{ label: '🚗 차량으로', key: 'tab:car', primary: true }] },
    { key: 'events', re: /경조사|모임\s*회비|회비|축의금|조의금|경조사비/, title: '🎁 경조사 · 모임회비 관리', lines: [
      '🎁 경조사·모임 탭에서 보낸/받은 경조사와 모임 회비 통장을 관리해요.',
      '새 통장을 만들고 “축의금 10만원 보냈어”처럼 말하면 자동으로 기록돼요.'
    ], choices: [{ label: '🎁 경조사로', key: 'tab:events', primary: true }] },
    { key: 'subs', re: /구독|멤버십|정기\s*결제|넷플릭스|유튜브\s*프리미엄|해지\s*메모/, title: '🔁 구독 · 멤버십 관리', lines: [
      '🔁 구독·멤버십·통신비·대출이자 카드에서 고정 구독과 해지·갱신일을 관리해요.',
      '해지 메모를 적어 두면 갱신일 전에 알려 드려요.'
    ], choices: [{ label: '🔁 구독 화면으로', key: 'tab:ledger', primary: true }] },
    { key: 'lock', re: /앱\s*잠금|앱잠금|잠금\s*화면|비밀번호\s*잠금|핀\s*잠금|PIN|잠그|잠겨/, title: '🔐 앱 잠금 설정', lines: [
      '☰ 전체 메뉴 → [🔐 앱 잠금]에서 PIN을 정하면 앱을 열 때마다 잠금 화면이 떠요.',
      '잠금을 켜 두면 다른 사람이 폰을 봐도 가계부·냉장고·자산을 바로 볼 수 없어요.'
    ], choices: [{ label: '☰ 전체 메뉴 열기', key: 'allmenu', primary: true }] },
    { key: 'trash', re: /휴지통|삭제\s*한\s*거|삭제\s*복구|되돌리|실행\s*취소|방금\s*거\s*취소|지운\s*거\s*복구/, title: '🧺 안심 휴지통 · 되돌리기', lines: [
      '☰ 전체 메뉴 아래 [🧺 안심 휴지통]에 최근 7일간 삭제한 기록이 보관돼요. [가장 최근 거 복구]로 되살릴 수 있어요.',
      '방금 실행한 일은 말풍선의 [↩️ 취소] 버튼, 또는 “방금 거 취소해 줘”로 되돌릴 수 있어요.'
    ], choices: [{ label: '↩️ 방금 거 되돌리기', key: 'undo-now', primary: true }, { label: '☰ 전체 메뉴 열기', key: 'allmenu' }] },
    { key: 'quickbar', re: /퀵\s*바|퀵바|상단바\s*감자|알림창.*감자|알림창만\s*내려/, title: '⚡ 상단바 1탭 감자(퀵 바)', lines: [
      '🐱 감자 탭의 [상단바에 감자 꽂기 · 1탭 켜기]를 누르면 알림창만 내려도 감자에게 바로 말할 수 있어요.',
      '끄고 싶으면 같은 버튼을 다시 누르거나 “퀵 바 꺼 줘”라고 말해 주세요.'
    ], choices: [{ label: '🐱 감자 탭으로', key: 'tab:gamja', primary: true }] },
    { key: 'voice', re: /말로\s*기록|음성\s*입력|마이크|말하기\s*버튼|말해서\s*기록|음성으로/, title: '🎤 말로 기록하기', lines: [
      '🐱 감자 탭의 [말하기] 버튼을 누르고 “스타벅스 4,500원 롯데카드, 우유 냉장고 넣어 줘”처럼 말하면 한 번에 기록돼요.',
      '마이크 권한은 버튼을 직접 누를 때만 켜져요. 권한이 없으면 직접 쓰기·사진으로 쓸 수 있어요.'
    ], choices: [{ label: '🐱 감자 탭으로', key: 'tab:gamja', primary: true }] },
    { key: 'reminder', re: /리마인더|리마인드|알림\s*설정|매일\s*알려|주기\s*알림|알림\s*맞추/, title: '⏰ 알림 · 리마인더 설정', lines: [
      '저에게 “매일 아침 8시에 카드값 알려줘”, “3일 뒤 병원 예약 알려줘”처럼 말하면 자동 알림으로 등록해요.',
      '알림 목록은 ☰ 전체 메뉴에서 보고 끄거나 지울 수 있어요.'
    ], choices: [{ label: '☰ 전체 메뉴 열기', key: 'allmenu', primary: true }] },
    { key: 'tabs', re: /탭\s*숨기|탭\s*보이|숨긴\s*탭|탭.*보이게|안\s*쓰는\s*탭|탭\s*정리|메뉴\s*숨기|탭\s*추가|탭.*어디|전체\s*메뉴/, title: '☰ 탭 정리 · 전체 메뉴', lines: [
      '☰ 전체 메뉴에서 숨긴 탭을 다시 켜거나 안 쓰는 탭을 숨길 수 있어요. 탭을 길게 눌러 좌우 순서도 바꿔요.',
      '전체 메뉴 맨 위 [🔎 통합 검색]으로 모든 탭을 한 번에 찾을 수 있어요.'
    ], choices: [{ label: '☰ 전체 메뉴 열기', key: 'allmenu', primary: true }] },
  ];
  function fixedListQuick(t) {
    var s = String(t || '');
    if (!/(목록|리스트|뭐\s*있|뭐야|뭐지|보여|알려|모여)/.test(s)) return null;
    if (!/(고정비|구독|정기\s*결제|매달\s*나가는)/.test(s)) return null;
    if (/(지출|내역|썼|소비|통계|비교|추가|등록|해지|지워|삭제|얼마야|얼마|납부|냈)/.test(s)) return null;
    var plans = []; try { plans = loadFixedPlans() || []; } catch (e) { plans = []; }
    if (!plans.length) return { kind: 'plus', op: 'answer', icon: '🔁', title: '🔁 고정비·구독 목록', lines: ['아직 등록된 고정비·구독이 없어요. 구독·고정비 탭에서 추가해 주세요.'], focus: { tab: 'subs' } };
    var tot = plans.reduce(function (a, p2x) { return a + (Number(p2x.amount) || 0); }, 0);
    return { kind: 'plus', op: 'answer', icon: '🔁', title: '🔁 고정비·구독 ' + plans.length + '개 · ' + won(tot), lines: plans.slice(0, 8).map(function (p2x) { return '· ' + (p2x.title || '고정비') + ' ' + won(p2x.amount) + (p2x.day ? ' (' + p2x.day + '일)' : ''); }), focus: { tab: 'subs' } };
  }
  /* ============================================================
   * 📒 v2.0.4 — "저번 달 지출 내역 어떻게 돼" 같은 조회 질문을 사용법 안내 대신 실제 수치로 답한다
   *   · 지난달 총지출·건수·상위 카테고리 요약 + 해당 월/탭 바로가기 버튼
   * ============================================================ */
  function periodSummaryIntent(t) {
    var s = String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
    if (!s) return null;
    // 사용법을 묻는 말(~법·방법·사용법·어디서 봐·어떻게 봐)은 가이드로 넘긴다
    if (/(?:하는\s*법|하는법|쓰는\s*법|쓰는법|보는\s*법|보는법|방법|사용법|가이드|설명서|어디서\s*(?:봐|보|확인)|어떻게\s*(?:봐|보|써|쓰|해|하|하는|설정|등록|추가|관리|숨|꺼|켜|지워|바꿔|고쳐))/.test(s)) return null;
    var queryCue = /(어떻게\s*(?:돼|되|됐|되고|되었)|어떻(?:게|긴)?\s*(?:해|한|했)|어때|어떤\s*(?:지|가|데)|얼마(?:야|나|였|썼|나갔|씀|인가|지)?|얼매|내역|현황|요약|통계|몇\s*(?:건|번)|보여\s*줘|보여줘|알려\s*줘|알려줘|말해\s*줘|뭐\s*썼|뭘\s*썼|뭐\s*샀|궁금)/;
    if (!queryCue.test(s)) return null;
    // 기록 명령(금액+원 등)은 조회가 아니다
    if (/\d[\d,]*\s*원/.test(s)) return null;
    // 주제: 지출·수입·소비·내역
    if (!/(지출|수입|소비|내역|가계부|생활비|카드값|쓴\s*돈|쓴돈)/.test(s)) return null;
    var isIncome = /(수입|벌었|들어온\s*돈|버는\s*돈)/.test(s);
    // 기간 해석
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth() + 1;
    var pm = /(20\d{2})\s*년\s*(\d{1,2})\s*월/.exec(s);
    if (pm) { y = Number(pm[1]); m = Number(pm[2]); }
    else if (/(지난\s*달|지난달|저번\s*달|저번달|전\s*달|전달|지난\s*월|전월)/.test(s)) { m -= 1; if (m < 1) { m = 12; y -= 1; } }
    else if (/(이번\s*달|이번달|이달|금월|당월|현재)/.test(s)) { /* 이번 달 */ }
    else if (/올해|금년/.test(s)) { m = 0; }
    else {
      var yOnly = /(20\d{2})\s*년/.exec(s);
      if (yOnly) { y = Number(yOnly[1]); m = 0; }
      else {
        var mm = /(?:^|\s)(\d{1,2})\s*월(?:\s|$|도|은|는|이|에|달|치)/.exec(s);
        if (mm && Number(mm[1]) >= 1 && Number(mm[1]) <= 12) { m = Number(mm[1]); if (m > (now.getMonth() + 1)) y -= 1; }
      }
    }
    var txs = []; try { txs = loadTx().filter(function (x) { return x && !x.deleted; }); } catch (eTx) { txs = []; }
    var inRange = txs.filter(function (x) {
      var ty = String(x.type || (/수입/.test(String(x.category || '')) ? '수입' : '지출'));
      if (isIncome ? ty !== '수입' : ty !== '지출') return false;
      var d = String(x.date || '');
      if (!/^\d{4}-\d{2}/.test(d)) return false;
      if (m === 0) return d.slice(0, 4) === String(y);
      return d.slice(0, 7) === y + '-' + (m < 10 ? '0' + m : m);
    });
    var who = '';
    try { var pl = people(); if (pl && pl.length > 1) { if (s.indexOf('은희') >= 0 || s.indexOf('은히') >= 0) who = pl[1]; else if (s.indexOf(String(pl[0])) >= 0) who = pl[0]; } } catch (eWh) {}
    if (who) inRange = inRange.filter(function (x) { return String(x.who || '') === who; });
    var sum = inRange.reduce(function (a, x) { return a + (Number(x.amount) || 0); }, 0);
    var cnt = inRange.length;
    var byCat = {};
    inRange.forEach(function (x) { var c = String(x.category || '기타'); byCat[c] = (byCat[c] || 0) + (Number(x.amount) || 0); });
    var ranked = Object.keys(byCat).map(function (c) { return { c: c, v: byCat[c] }; }).sort(function (a, b) { return b.v - a.v; });
    var periodName = m === 0 ? (y + '년') : (y + '년 ' + m + '월');
    var ym = m === 0 ? y + '-01' : (y + '-' + (m < 10 ? '0' + m : m));
    var typeWord = isIncome ? '수입' : '지출';
    var title = (isIncome ? '💵 ' : '📒 ') + periodName + (who ? ' · ' + who : '') + ' ' + typeWord + ' 요약';
    var lines = [];
    if (!cnt) {
      lines.push(periodName + '에는 기록된 ' + typeWord + '이 없어요.');
    } else {
      lines.push((isIncome ? '총수입 ' : '총지출 ') + won(sum) + ' · ' + cnt + '건' + (cnt > 1 ? ' (평균 ' + won(Math.round(sum / cnt)) + ')' : ''));
      ranked.slice(0, 3).forEach(function (r, i) { lines.push((i + 1) + '. ' + r.c + ' ' + won(r.v) + ' (' + Math.round(r.v / Math.max(1, sum) * 100) + '%)'); });
      var top = inRange.slice().sort(function (a, b) { return (Number(b.amount) || 0) - (Number(a.amount) || 0); })[0];
      if (top && cnt > 1) lines.push('가장 큰 ' + typeWord + ': ' + (top.title || typeWord) + ' ' + won(top.amount) + ' (' + String(top.date || '').slice(5) + ')');
    }
    var choices = [];
    if (m !== 0) choices.push({ label: '📒 ' + y + '년 ' + m + '월 가계부 보기', key: 'month:' + ym, primary: true });
    choices.push({ label: '📒 가계부로', key: 'tab:ledger' });
    if (m !== 0) choices.push({ label: '📅 ' + m + '월 달력으로', key: 'month-cal:' + ym });
    return { kind: 'plus', op: 'answer', icon: isIncome ? '💵' : '📒', title: title, lines: lines, choices: choices };
  }
  function usageHelpIntent(t) {
    if (!t) return null;
    var s = String(t);
    // 🧭 v2.0.4 — "어떻게 돼 / 얼마야 / 어때 / 내역 / 보여줘 / 알려줘" 같은 데이터 조회 질문은 사용법 안내로 보내지 않는다
    //   · 사용법 가이드: "~법 / 방법 / 사용법 / 어디서 봐 / 어떻게 봐"
    //   · 실제 조회: "어떻게 돼 / 얼마야 / 어때 / 얼마 썼어 / 내역 / 보여줘 / 알려줘"
    var guideCue = /(?:하는\s*법|하는법|쓰는\s*법|쓰는법|보는\s*법|보는법|방법|사용법|가이드|설명서|튜토리얼|어디서\s*(?:봐|보|확인|찾)|어디(?:에|서)?\s*(?:있|봐|보|확인|찾|열|누르)|어떻게\s*(?:봐|보|써|쓰|해|하|하는|설정|등록|추가|관리|숨|꺼|켜|지워|바꿔|고쳐|찍|올려|넣|쓰는)|어떡해|어떻게\s*보면)/;
    var dataQueryCue = /(?:어떻게\s*(?:돼|되|됐|되고|되었)|어때|어떤\s*(?:지|가|데)|얼마(?:야|나|였|썼|나갔|씀|인가|지)?|얼매|내역|현황|요약|통계|몇\s*(?:건|번|개)|보여\s*줘|보여줘|알려\s*줘|알려줘|말해\s*줘|뭐\s*썼|뭘\s*썼|뭐\s*샀)/;
    var featureGuide = /(?:AI\s*크레딧|정밀\s*분석.*(?:크레딧|한도|제한|무료)|무료\s*체험|전용판|스토어판)/;
    if (dataQueryCue.test(s) && !guideCue.test(s) && !featureGuide.test(s)) return null;
    // ✏️ v1.0.212 — "유통기한 1월 5일까지로 바꿔"·"수량 3개로 고쳐" 같은 수정 명령은 안내가 아니라 수정으로 보낸다
    if (/(유통\s*기한|소비\s*기한|수량|개수|복용\s*시간|시간|주행거리|금액|메모)\s*(?:을|를|은|는)?\s*.{0,16}?(?:바꿔|고쳐|수정|변경|옮겨|옮기)/.test(s) && !/(어떻게|어떤|방법|사용법|어디)/.test(s)) return null;
    // 📂 v1.0.212 — "냉장고 탭 열어"·"연말정산 탭 열어" 같은 탭 이동 명령은 안내가 아니라 이동으로 보낸다
    if (/탭\s*(?:을|를|은|는)?\s*(?:열어|보여|가|이동)|(?:으로|로)\s*가\s*줘?|탭\s*열어/.test(s) && !/(어떻게|방법|사용법)/.test(s)) return null;
    // 세액공제·주택공제 계산 질문은 사용법 안내가 아니라 기존 세법 계산 엔진이 답한다
    if (/(세액\s*공제|공제\s*(?:되|가능|돼|얼마)|원리금|청약\s*저축|주택\s*공제|월세\s*세액)/.test(s) && !/(어디|어떻게|사용법|방법)/.test(s)) return null;
    // 실제 조회·계산 질문(냉장고에 뭐 상하는지, ISA·연금저축 특징/세금)은 사용법 안내가 아니라 기존 엔진이 답한다
    if (/(곧\s*상하|상하는\s*거|임박한\s*거|뭐야\s*\?|남았|며칠\s*남)/.test(s) && !/(어떻게|설정|등록|관리|방법|사용법)/.test(s)) return null;
    if (/(특징|세금|과세|수익률|이자율|혜택|한도)/.test(s) && !/(어디|등록|추가|관리|사용법|방법|화면|어떻게\s*(등록|추가|관리|써))/.test(s)) return null;
    var low = s.replace(/\s+/g, ' ');
    // 📖 v1.0.212 — "앱 사용법 알려줘"·"사용법"처럼 주제 없는 사용법 질문 → 전체 안내
    if (/^(?:앱\s*)?(?:사용법|쓰는\s*법|사용\s*방법)\s*(?:알려\s*줘|알려줘|알려|보여\s*줘|보여줘)?\??$/.test(low.replace(/\s+/g, ' ').trim())) {
      return { kind: 'plus', op: 'answer', icon: '❓', title: '❓ 포켓집사 이렇게 써요', lines: ['· 가계부: “스타벅스 4,500원 썼어” · “이번 달 식비 얼마 썼어”', '· 냉장고·팬트리: “우유 1개 샀어” · “임박한 거 뭐 있어?” · 사진·실시간 스캔', '· 구독·고정비: “넷플릭스 얼마야” · “고정비 관리비 15만원 추가해줘”', '· 살림 질문: “왜 이번 달 오버됐지?” · “이거 사도 돼?” — 0원으로 바로 답해요'], focus: { tab: 'ledger' } };
    }
    var strongCue = /(어떻게|어떡|어케|어디|뭐|뭔|무슨|왜|가능|되나|되요|돼\s*\?|돼요|할까|려면|[가-힣]+는\s*법|하는법|사용법|방법|설명|알려|볼\s*수|있어|있나|어느|위해|해제|찾기|검색|보기|보고\s*싶|확인|언제|몇\s*번|차이|제한(?:돼|되어|이|적|은|을|\\s|\\?|$)|받아|화면|버튼|궁금|뭐야|뭔가요|있나요|되나요|할\s*수\s*있|어떤\s*거|봐\s*\?|봐$|없애|지워|지우|바꾸|바꿔|공유|초대|켜\s*\?|꺼\s*\?|켜요|꺼요|찍기|찍어|올리기|만들기|넣기|내보내기|돼\s*\?|할\s*까|안\s*보여|안\s*보이|숨었)/;
    var weakCue = /(설정|관리|등록|충전|기록|알림|비교|복구|정리|숨기기|숨기는|보이게|켜는|끄는|뽑는|옮기기|수정|탭|켜기|끄기|맞추는|쓰는\s*법|저장|메모|권한|통장|순서|정렬|이동|추가)/;
    if (!strongCue.test(s) && !weakCue.test(s)) return null;
    var qWord = /(어떻게|어디|뭐|뭔|무슨|왜|방법|사용법|하는\s*법|하는법|알려|있어|있나|할까|궁금|언제|몇|어느|차이|제한(?:돼|되어|이|적|은|을|\\s|\\?|$))/;
    if (/(줘|주세요)\s*$/.test(s) && (!qWord.test(s) || /(되돌려|돌려|취소해|복구해|지워|바꿔|켜|꺼)\s*(줘|주세요)\s*$/.test(s) && !/(어떻게|어디|방법|사용법)/.test(s))) return null;
    if (/(해|해요)\s*$/.test(s) && !qWord.test(s)) return null;
    if (/(오프|온|끄기|켜기|저장)\s*$/.test(s) && !qWord.test(s)) return null;
    // 실제 조회 질문은 사용법 안내 대신 기존 엔진이 답한다
    if (/(잔액|뭐니|머니|얼마|남았)/.test(s) && /(페이|충전\s*페이)/.test(s) && !/(숨|꺼|끄|켜|복구|해제|없애|어떻게|어디|방법|사용법|왜|안\s*보)/.test(s)) return null;
    if (/(알려|확인해|어디서\s*봐|얼마|몇)/.test(s) && /(실적)/.test(s) && !/(설정|관리|방법|사용법|어떻게|등록|어떤)/.test(s)) return null;
    if (/(지난\s*거|임박한\s*재료|낭비|버린|먹은|뭐\s*있|알려줘|확인해\s*줘)/.test(s) && /(냉장고|유통기한|소비기한|재료|낭비|버린)/.test(s) && !/(어떻게|설정|등록|관리|방법|사용법|쓰는)/.test(s)) return null;
    if (/(언제|다음\s*정비|만기)/.test(s) && /(보험|정비|차량|자동차)/.test(s) && !/(어디|어떻|방법|관리|등록|사용법)/.test(s)) return null;
    if (/(얼마|얼마나|뭐\s*있)/.test(s) && /(주식|코인|자산)/.test(s) && !/(등록|추가|관리|어떻|어디|사용법|방법|설정)/.test(s)) return null;
    if (/\d[\d,]*\s*원/.test(s) && !/(어떻|어디|뭐|무슨|왜|사용법|방법|하는\s*법)/.test(s)) return null;
    for (var i = 0; i < USAGE_HELP_TOPICS.length; i++) {
      var tp = USAGE_HELP_TOPICS[i];
      if (tp.re.test(low)) return { kind: 'plus', op: 'app-help', topic: tp.key, text: s };
    }
    return null;
  }

  /* ------------------------------------------------------------------
   * 🗣️ 2026-12-29 긴 추상 구어체 후속 지시 — “방금 올린 거 빠진 것도 메모에 챙겨 줘”,
   *   “이거 알아서 적재적소에 정리해 줘”, “있다면 따로 기록해 줘”
   *   → 직전에 올린 사진/스캔 결과(pjs_last_capture_v1)와 직전 저장 항목(pjs_last_saved_v1)을
   *     맥락으로 삼아 0원으로 메모·정리를 이어서 해 준다.
   * ------------------------------------------------------------------ */
  function followupIntent(t) {
    var s = String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
    if (!s || s.length > 120) return null;
    var followCue = /(방금|아까|조금\s*전|위에|올린|찍은|스캔한|넣은|입력한|저장한|첨부한|보낸|이거|이것|이\s*사진|이\s*내용|이번\s*거)/.test(s);
    var missingCue = /(빠진|빠뜨린|빠졌|누락|빼먹|모자란|덜\s*적힌)/.test(s);
    var memoCue = /(메모|한\s*줄|적어|기록|챙겨|넣어|추가|담아|정리)/.test(s);
    var reorgCue = /(알아서|적당히|적재적소|알맞게|제대로|깔끔하게|한꺼번에|다\s*정리|정리해|분배|배분|나눠\s*넣|알맞은\s*곳|제\s*자리|눌러\s*담|각자|맞는\s*곳)/.test(s);
    var extraCue = /(있다면|있으면|혹시|만약|추가로|따로|별도로|개별로)/.test(s) && /(기록|적어|메모|챙겨|남겨|담아)/.test(s);
    var questionCue = /(얼마|언제|뭐야|뭐지|몇\s*(개|시|일|원)|알려\s*줘\?|있어\?|했어\?)/.test(s);
    if (questionCue && !missingCue) return null;
    // 1) “있다면 따로 기록해 줘” — 참고 정보만 조건부로
    if (extraCue && (followCue || /(방금|올린|찍은)/.test(s) || s.length <= 28)) {
      return { kind: 'plus', op: 'followup-extra', mode: 'extra', text: s, title: '🗂 참고 정보가 있으면 따로 기록할게요', lines: [] };
    }
    // 2) “방금 올린 거 빠진 것도 메모에 챙겨 줘”
    if (missingCue && memoCue) {
      return { kind: 'plus', op: 'followup-memo', mode: 'memo', text: s, title: '📝 빠진 내용을 메모에 챙길게요', lines: [] };
    }
    // 3) “이거 알아서 적재적소에 정리해 줘”
    if (reorgCue && followCue) {
      return { kind: 'plus', op: 'followup-reorg', mode: 'reorg', text: s, title: '🌿 방금 올린 내용을 적재적소에 정리할게요', lines: [] };
    }
    // 4) “방금 거 메모도 챙겨” 같은 짧은 후속
    if (followCue && /(메모|챙겨)/.test(s) && /(빠진|빠져|빠뜨|놓친|누락|더|도)/.test(s)) {
      return { kind: 'plus', op: 'followup-memo', mode: 'memo', text: s, title: '📝 빠진 내용을 메모에 챙길게요', lines: [] };
    }
    return null;
  }
  function findSavedRecordForFollowup(kind, name) {
    var nk = normKey(name || '');
    if (!nk) return null;
    var prefixes = kind === 'tx' ? ['tx_'] : kind === 'fridge_item' ? ['custom_', 'item_'] : kind === 'pantry_item' ? ['pantry_item_'] : kind === 'med_item' ? ['med_item_'] : kind === 'insurance' ? ['ins_'] : kind === 'home_contract' ? ['home_lease'] : kind === 'sub_item' ? ['fplan_', 'sub_'] : kind === 'asset_item' ? ['asset_acct_', 'asset_stock_', 'asset_pen_', 'asset_coin_'] : ['custom_', 'item_', 'pantry_item_', 'med_item_', 'ins_', 'home_lease'];
    var keys = [];
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i); if (!k) continue;
      for (var j = 0; j < prefixes.length; j++) { if (k.indexOf(prefixes[j]) === 0) { keys.push(k); break; } }
    }
    var recs = [];
    keys.forEach(function (k) {
      var o = gj(k, null); if (!o || o.deleted) return;
      var nm = String(o.name || o.title || '');
      var nn = normKey(nm);
      if (!nn) return;
      if (nn === nk || nn.indexOf(nk) >= 0 || nk.indexOf(nn) >= 0) {
        var at = Number(o.ts || o.createdAt || o.addedTs || 0) || 0;
        recs.push({ key: k, obj: o, at: at });
      }
    });
    if (!recs.length) return null;
    recs.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return recs[0];
  }
  function followupBitsFromCapture(cap, item, ci, mode) {
    var bits = [];
    var add = function (v) { v = String(v == null ? '' : v).trim(); if (!v) return; if (bits.indexOf(v) < 0) bits.push(v); };
    ci = ci || {};
    if (mode !== 'extra') {
      if (ci.mfg) add('제조일 ' + ci.mfg);
      if (ci.volume && normKey(String(item.name || '')).indexOf(normKey(ci.volume)) < 0) add('용량 ' + ci.volume);
      if (ci.foodType) add('식품유형 ' + ci.foodType);
      if (ci.barcode) add('바코드 ' + ci.barcode);
      if (ci.originalAmount && ci.currency) add('외화 ' + ci.currency + ' ' + ci.originalAmount);
      if (ci.merchant) add('현지 상호 ' + ci.merchant);
      (cap.extra || []).forEach(function (e) { add(e); });
    }
    var hintRegex = /(주의|알레르기|원재료|성분|보관\s*방법|보관방법|원산지|품목보고번호|제조원|냉장\s*보관|실온\s*보관|개봉\s*후|품질유지기한|cautions|allergen|ingredients|storage|origin)/i;
    (cap.hints || []).forEach(function (h) { if (hintRegex.test(h)) add(h); });
    return bits;
  }
  function execFollowup(intent) {
    var mode = intent.mode || 'memo';
    var cap = gj('pjs_last_capture_v1', null);
    var saved = gj('pjs_last_saved_v1', null);
    if (mode === 'reorg') {
      try {
        var A = window.WooriAssistant;
        var nr = (A && A._internals && typeof A._internals.reorgPendingPreview === 'function') ? A._internals.reorgPendingPreview() : 0;
        if (nr > 0) return ans('🌿 미리보기를 적재적소에 다시 정리했어요', ['보관 위치·메모·기한을 규칙에 맞게 다시 맞췄어요. (' + nr + '개 항목)', '미리보기에서 확인한 뒤 저장해 주세요.'], { icon: '🌿' });
      } catch (eRg) {}
    }
    if (!cap) return ans('📝 방금 올린 내용이 없어요', ['사진·캡처를 먼저 올려 주시면 그 내용에서 빠진 정보를 메모에 챙겨 드릴게요.'], { icon: '📝' });
    var capItems = Array.isArray(cap.items) ? cap.items : [];
    if (mode === 'reorg' && capItems.length) {
      try {
        var I = window.WooriAssistant && WooriAssistant._internals;
        var rActions = capItems.map(function (ci) {
          var bits = followupBitsFromCapture(cap, ci, ci, 'memo');
          var note = String(ci.note || '');
          bits.forEach(function (b) { if (note.indexOf(b) < 0) note = (note ? note + ' · ' : '') + b; });
          if (ci.kind === 'tx') { var pd = cap.parsed || {}; return { kind: 'tx', tab: 'ledger', title: ci.name, data: { date: pd.date || todayIso(), type: '지출', title: ci.name, amount: Number(pd.amount || ci.amount) || 0, category: pd.category || '기타', method: pd.method || '신용카드', who: people()[0], note: note || '감자 정리' } }; }
          if (ci.kind === 'fridge_item') return { kind: 'fridge_item', tab: 'fridge', title: ci.name, data: { name: ci.name, zone: ci.zone || 'fridge', loc: ci.loc || '', qty: 1, expiry: ci.expiry || '', note: note, tip: '' } };
          if (ci.kind === 'pantry_item') return { kind: 'pantry_item', tab: 'pantry', title: ci.name, data: { name: ci.name, cat: 'food', qty: 1, minQty: 1, note: note } };
          if (ci.kind === 'med_item') return { kind: 'med_item', tab: 'med', title: ci.name, data: { name: ci.name, owner: people()[0], times: '', note: note } };
          if (ci.kind === 'insurance') return { kind: 'insurance', tab: 'ins', title: ci.name, data: { owner: people()[0], company: ci.brand || '', name: ci.name, policyNo: '', premium: 0, cycle: '월납', payInfo: '', startDate: '', endDate: ci.expiry || '', renewDate: '', summary: '', coverages: [], note: note } };
          return null;
        }).filter(Boolean);
        if (I && rActions.length) {
          try { rActions = I.normalizeRecognizedActions(rActions); } catch (eN) {}
          try { rActions = I.sanityCheckActions(rActions, cap.labelInfo ? { labelInfo: cap.labelInfo } : null); } catch (eS) {}
        }
        var rLines = rActions.map(function (a) {
          var d = a.data || {};
          if (a.kind === 'fridge_item') { var lo = ''; try { var oo = window.WooriFridgeZones && WooriFridgeZones.options ? WooriFridgeZones.options(d.loc) : []; for (var oi = 0; oi < oo.length; oi++) if (oo[oi][0] === d.loc) lo = oo[oi][1]; } catch (eO) {} return '• ' + (d.name || a.title) + ' → ' + (lo || d.loc || '냉장') + (d.expiry ? ' · 소비기한 ' + d.expiry : '') + (d.note ? ' · 메모: ' + String(d.note).slice(0, 60) : ''); }
          if (a.kind === 'tx') return '• ' + (d.title || a.title) + ' ' + Number(d.amount || 0).toLocaleString('ko-KR') + '원 · ' + (d.category || '기타');
          return '• ' + (d.name || a.title);
        });
        if (rActions.length && window.WooriQuickRecord && typeof WooriQuickRecord.presentActions === 'function') {
          try { WooriQuickRecord.presentActions(rActions, { text: intent.text, source: 'free', summary: '🌿 방금 올린 내용을 종류·보관 위치·메모에 맞게 적재적소로 정리했어요 — 확인 후 저장해 주세요' }); } catch (ePr2) {}
          return ans('🌿 적재적소에 정리한 미리보기를 열었어요', rLines.slice(0, 5), { icon: '🌿' });
        }
      } catch (eRg2) {}
    }
    var savedItems = (saved && Array.isArray(saved.items) && saved.items.length) ? saved.items : [];
    var before = snapNow();
    var lines = [], changed = 0;
    if (!savedItems.length) {
      var actions = capItems.map(function (ci) {
        var bits = followupBitsFromCapture(cap, ci, ci, mode);
        var note = String(ci.note || '');
        bits.forEach(function (b) { if (note.indexOf(b) < 0) note = (note ? note + ' · ' : '') + b; });
        if (ci.kind === 'tx') { var pd = cap.parsed || {}; return { kind: 'tx', tab: 'ledger', title: ci.name, data: { date: pd.date || todayIso(), type: '지출', title: ci.name, amount: Number(pd.amount || ci.amount) || 0, category: pd.category || '기타', method: pd.method || '신용카드', who: people()[0], note: note || '감자 정리' } }; }
        if (ci.kind === 'fridge_item') return { kind: 'fridge_item', tab: 'fridge', title: ci.name, data: { name: ci.name, zone: ci.zone || 'fridge', loc: ci.loc || 'fridge_shelf_top', qty: 1, expiry: ci.expiry || '', note: note, tip: '' } };
        if (ci.kind === 'pantry_item') return { kind: 'pantry_item', tab: 'pantry', title: ci.name, data: { name: ci.name, cat: 'food', qty: 1, minQty: 1, note: note } };
        if (ci.kind === 'med_item') return { kind: 'med_item', tab: 'med', title: ci.name, data: { name: ci.name, owner: people()[0], times: '', note: note } };
        if (ci.kind === 'insurance') return { kind: 'insurance', tab: 'ins', title: ci.name, data: { owner: people()[0], company: ci.brand || '', name: ci.name, policyNo: '', premium: 0, cycle: '월납', payInfo: '', startDate: '', endDate: ci.expiry || '', renewDate: '', summary: '', coverages: [], note: note } };
        return null;
      }).filter(Boolean);
      if (actions.length && window.WooriQuickRecord && typeof WooriQuickRecord.presentActions === 'function') {
        try { WooriQuickRecord.presentActions(actions, { text: intent.text, source: 'free', summary: (mode === 'extra' ? '🗂 참고 정보를 메모에 따로 담았어요' : '📝 방금 올린 내용을 메모까지 채워 정리했어요') + ' — 확인 후 저장해 주세요' }); } catch (ePr) {}
        return ans(mode === 'extra' ? '🗂 참고 정보를 메모에 따로 담았어요' : '📝 방금 올린 내용을 메모까지 채워 미리보기로 열었어요', ['확인하고 저장해 주세요.'], { icon: '📝' });
      }
      return ans('📝 방금 올린 내용이에요', [String(cap.summary || '').slice(0, 120) || '내용을 읽었어요.'], { icon: '📝' });
    }
    savedItems.forEach(function (si, idx) {
      var sn = normKey(si.name || '');
      var ci = capItems.filter(function (x) { var xn = normKey(x.name || ''); return xn.length >= 2 && sn.length >= 2 && (xn.indexOf(sn) >= 0 || sn.indexOf(xn) >= 0); })[0] || capItems[idx] || {};
      var bits = followupBitsFromCapture(cap, si, ci, mode);
      var rec = findSavedRecordForFollowup(si.kind || ci.kind, si.name || ci.name);
      var curNote = rec ? String((rec.obj.data && rec.obj.data.note) || rec.obj.note || '') : String(si.note || ci.note || '');
      var added = [];
      bits.forEach(function (b) { if (curNote.indexOf(b) < 0) { curNote = (curNote ? curNote.trim() + ' · ' : '') + b; added.push(b); } });
      if (added.length) {
        curNote = curNote.slice(0, 300);
        if (rec) {
          if (rec.obj.data && typeof rec.obj.data === 'object') rec.obj.data.note = curNote; else rec.obj.note = curNote;
          rec.obj.memoFilledAt = todayIso();
          sj(rec.key, rec.obj);
        }
        if (saved.items[idx]) saved.items[idx].note = curNote;
        lines.push('• ' + (si.name || ci.name || '항목') + ' — 메모에 추가: ' + added.join(' · '));
        changed++;
      } else {
        lines.push('• ' + (si.name || ci.name || '항목') + ' — 더 챙길 내용이 없어요');
      }
    });
    if (saved) sj('pjs_last_saved_v1', saved);
    if (changed) { finishUndo(before, '빠진 메모 챙기기', { byGamja: true, kind: 'edit' }); reloadApp(); }
    if (!lines.length) lines.push('방금 올린 내용에서 챙길 정보를 찾지 못했어요.');
    return ans(mode === 'extra' ? '🗂 참고 정보를 따로 기록했어요' : (changed ? '📝 빠진 내용을 메모에 챙겼어요' : '📝 메모는 이미 다 채워져 있어요'), lines, { icon: '📝', undo: changed > 0 });
  }

  function preInterpret(t, opts) {
    if (!t || (opts && opts._plusPre)) return null;
    var x;
    // 🧠 v1.0.212 — 0원 로컬 추론 엔진 (오버 원인·사도 돼?) — 다른 조회보다 먼저
    if ((x = reasonOverspendIntent(t))) return x;
    if ((x = reasonCanIBuyIntent(t))) return x;
    // 🧠 v1.0.214 — 가계부·냉장고 교차 추론(또 샀어? · 뭐 떨어져? · 임박 재료 레시피 · 비싸졌어?) 0원 로컬
    if (window.WooriCrossSense && typeof window.WooriCrossSense.answerText === 'function') { try { var xcs = window.WooriCrossSense.answerText(t, { today: todayIso() }); if (xcs) return xcs; } catch (eCs) {} }
    if ((x = followupIntent(t))) return x;
    if ((x = reminderIntent(t))) return x;
    if ((x = mixedUiIntent(t))) return x;
    // 🧊 v1.0.212 — “냉장고에 김치 있어?” 같은 재고 확인은 사용법 안내보다 먼저
    if ((x = inventoryQuickQuery(t))) return x;
    // 🔁 v1.0.212 — “고정비·구독 목록 보여줘/뭐 있어?” 는 사용법 안내보다 먼저 목록으로 답한다
    if ((x = fixedListQuick(t))) return x;
    // 📒 v2.0.4 — "저번 달 지출 내역 어떻게 돼" 같은 조회 질문은 사용법 안내보다 먼저 실제 수치로 답한다
    if ((x = periodSummaryIntent(t))) return x;
    if ((x = usageHelpIntent(t))) return x;
    if ((x = coinUsdIntent(t))) return x;
    if ((x = houseFlagIntent(t))) return x;
    if ((x = realEstateQuery(t))) return x;
    if ((x = housingTaxIntent(t))) return x;
    if ((x = stockAccountInfoIntent(t))) return x;
    if ((x = twinAmbiguousIntent(t))) return x;
    if ((x = cardLinkIntent(t))) return x;
    if ((x = accountBulkIntent(t))) return x;
    if ((x = whyIntent(t))) return x;
    if ((x = guardPhrase(t))) return x;
    if ((x = partialRefundIntent(t))) return x;
    if ((x = cancelRefundIntent(t))) return x;
    if ((x = ctxCorrectionIntent(t))) return x;
    if ((x = shareIntent(t))) return x;
    if ((x = relDateQuery(t))) return x;
    if ((x = ctxStockFillIntent(t))) return x;
    if ((x = leftoverAsk(t))) return x;
    if ((x = listSplitIntent(t))) return x;
    if ((x = walletQuickQuery(t))) return x;
    if ((x = otherQuickQuery(t))) return x;
    if ((x = inventoryQuickQuery(t))) return x;
    if ((x = payToggleIntent(t))) return x;
    if ((x = payToggleOnIntent(t))) return x;
    if ((x = payShortIntent(t))) return x;
    if ((x = bigFontIntent(t))) return x;
    if ((x = trashListIntent(t))) return x;
    if ((x = taxTypeIntent(t))) return x;
    if ((x = giftoIntent(t))) return x;
    if ((x = incomeIntent(t))) return x;
    if ((x = stockBuyIntent(t))) return x;
    if ((x = stockSellIntent(t))) return x;
    if ((x = stockNoQtyIntent(t))) return x;
    if ((x = stockDivIntent(t))) return x;
    if ((x = stockRuleIntent(t))) return x;
    if ((x = stockRunIntent(t))) return x;
    if ((x = stockDepositIntent(t))) return x;
    if ((x = stockTotalIntent(t))) return x;
    if ((x = stockSummaryQuery(t))) return x;
    if ((x = wasteReport(t))) return x;
    if ((x = expiryAlertQuery(t))) return x;
    if ((x = loanIntent(t))) return x;
    if ((x = csvIntent(t))) return x;
    if ((x = searchIntent(t))) return x;
    if ((x = mixedUiIntent(t))) return x;
    if ((x = realEstateSave(t))) return x;
    if ((x = richMultiIntent(t))) return x;
    if ((x = incomeIntent(t))) return x;
    if ((x = recordTextIntent(t))) return x;
    return null;
  }

  /* ============================================================
   * 11) 실행기 — plus 작업
   * ============================================================ */
  function buildSimpleTx(intent) {
    var d = { date: todayIso(), type: '지출', fixed: false, category: '기타', method: '신용카드', title: intent.title || '지출', amount: Math.round(Number(intent.amount) || 0), who: people()[0], note: '감자 말로 기록 (0원)', nature: '개인소비' };
    return enrichTxAction({ kind: 'tx', title: d.title, data: d }, intent.text || '');
  }
  function ans(title, lines, extra) {
    var o = { ok: true, icon: '🐱', title: title || '', message: '', lines: lines || [], undo: false, focus: null };
    if (extra) { for (var k in extra) o[k] = extra[k]; }
    return o;
  }
  function applyOneAction(a) {
    var I = (window.WooriAssistant && window.WooriAssistant._internals) || {};
    if (typeof I.applyOne === 'function') return I.applyOne(a, 'p' + Math.random().toString(36).slice(2, 7));
    if (a && a.kind === 'tx' && a.data) {
      var d = a.data; var id = 'tx_' + todayIso().replace(/-/g, '') + '_' + Date.now().toString(36);
      var o = { id: id, type: d.type || '지출', fixed: !!d.fixed, date: d.date || todayIso(), category: d.category || '기타', method: d.method || '신용카드', title: d.title || a.title || '지출', amount: Math.round(Number(d.amount) || 0), who: d.who || people()[0], note: d.note || '', nature: d.nature || '개인소비' };
      sj(id, o); return o;
    }
    if (a && a.kind === 'fridge_item' && a.data) {
      var fd = a.data; var fid = fd.id || ('f' + Date.now().toString(36)); fd.id = fid;
      fd.kind = fd.kind || 'check'; fd.status = fd.status || 'active'; sj('custom_' + fid, fd); return 'insert';
    }
    if (a && a.kind === 'pantry_item' && a.data) {
      var pd = a.data; var pid = pd.id || ('p' + Date.now().toString(36)); pd.id = pid; sj('pantry_item_' + pid, pd); return 'insert';
    }
    if (a && a.kind === 'med_item' && a.data) {
      var md = a.data; var mid = md.id || ('m' + Date.now().toString(36)); md.id = mid; sj('med_item_' + mid, md); return 'insert';
    }
    throw new Error('적용 모듈을 불러오지 못했어요.');
  }
  function descAction(a) {
    if (!a) return '';
    var d = a.data || {};
    if (a.kind === 'tx') return (d.title || a.title || '지출') + ' ' + won(d.amount);
    if (a.kind === 'fridge_item') return '냉장고 ' + (d.name || a.title) + (d.expiry ? ' (' + d.expiry + (d.expiryEstimated ? ' 자동 추정' : '') + ')' : '');
    if (a.kind === 'pantry_item') return '팬트리 ' + (d.name || a.title);
    if (a.kind === 'med_item') return '약 ' + (d.name || a.title);
    return (d.name || a.title || a.kind || '항목');
  }
  function snapNow() { try { return window.WooriGamjaBrain && WooriGamjaBrain.snapshotKeys ? WooriGamjaBrain.snapshotKeys() : null; } catch (e) { return null; } }
  function finishUndo(before, label, opts) { try { if (before && window.WooriGamjaBrain && WooriGamjaBrain.finishUndo) WooriGamjaBrain.finishUndo(before, label, opts || { byGamja: true, kind: 'save' }); } catch (e) {} }
  function reloadApp() { try { if (window.WooriAppHooks && WooriAppHooks.reloadAll) WooriAppHooks.reloadAll(); } catch (e) {} }

  function restoreSnap(before) {
    if (!before) return;
    try {
      var now = snapNow() || {};
      for (var k in now) { if (!(k in before)) { try { LS.removeItem(k); } catch (e) {} } }
      for (var k2 in before) { if (now[k2] !== before[k2]) { try { LS.setItem(k2, before[k2]); } catch (e2) {} } }
    } catch (e3) {}
  }
  function execMulti(intent) {
    var B = window.WooriGamjaBrain; var before = snapNow(); var lines = []; var recorded = 0, answered = 0;
    var undoneInMulti = false;
    (intent.parts || []).forEach(function (part) {
      if (undoneInMulti) return;
      if (recorded > 0 && /(방금|아직|직전|이거)\s*(?:거|것|그거)?\s*(?:을|를)?\s*(?:취소|지워|되돌려|없애)/.test(part)) { restoreSnap(before); lines.push('↩️ 방금 기록 ' + recorded + '건을 되돌렸어요 (기록 0건)'); recorded = 0; undoneInMulti = true; return; }
      var it = null; try { it = B.interpret(part, { skipMulti: true, _plusPre: true }); } catch (e) { it = null; }
      if (!it || !it.kind || it.kind === 'none') {
        if (/\d[\d,]*\s*(?:만|천|백)?\s*원/.test(part)) { try { it = B.interpret(part + ' 썼어', { skipMulti: true, _plusPre: true }); } catch (eM2) {} }
      }
      if (!it || !it.kind || it.kind === 'none') { lines.push('· 못 알아들었어요: ' + part); return; }
      if (it.kind === 'actions') {
        var acts = enrichActions(it.actions || [], part);
        var doneTxt = [];
        acts.forEach(function (a) { try { applyOneAction(a); doneTxt.push(descAction(a)); recorded++; } catch (eA) { doneTxt.push('실패 ' + descAction(a)); } });
        lines.push('✅ ' + doneTxt.join(' · '));
        if (acts[0] && acts[0].kind === 'tx' && acts[0].data) setLastCtx({ kind: 'tx', id: '', title: acts[0].data.title || '' });
        return;
      }
      var r = null; try { r = B.execute(it); } catch (eX) { r = null; }
      if (r && (r.title || (r.lines && r.lines.length))) {
        lines.push((r.ok === false ? '· ' : '✅ ') + (r.title || '') + (r.lines && r.lines[0] ? (' — ' + r.lines[0]) : ''));
        answered++;
      }
    });
    if (before && !undoneInMulti) finishUndo(before, '복합 명령', { byGamja: true, kind: 'save' });
    reloadApp();
    if (undoneInMulti) { var oU = ans('↩️ 방금 기록을 되돌렸어요', lines, { undo: false }); oU.message = oU.title; return oU; }
    var out = ans('🧩 한 번에 ' + (recorded ? '기록 ' + recorded + '건 · ' : '') + '답변 ' + answered + '건 처리했어요', lines, { undo: recorded > 0 });
    out.message = out.title;
    return out;
  }
  function execFixAmount(intent) {
    var B = window.WooriGamjaBrain; var tx = findTxById(intent.txId); if (!tx) return ans('✏️ 고칠 기록을 찾지 못했어요', []);
    var before = snapNow(); var old = Number(tx.amount) || 0;
    tx.amount = Math.round(Number(intent.amount) || 0);
    tx.note = ((tx.note ? tx.note + ' · ' : '') + '금액 정정 ' + won(old) + ' → ' + won(tx.amount));
    saveTxObj(tx); finishUndo(before, '금액 정정', { byGamja: true, kind: 'edit' }); reloadApp();
    var out = ans('✏️ ‘' + (tx.title || '지출') + '’ 금액을 ' + won(tx.amount) + '(으)로 고쳤어요', ['이전 ' + won(old) + ' → ' + won(tx.amount) + ' · 날짜·분류는 그대로'], { undo: true });
    out.message = '✏️ ‘' + tx.title + '’ ' + won(old) + ' → ' + won(tx.amount); return out;
  }
  function execFixMethod(intent) {
    var tx = findTxById(intent.txId); if (!tx) return ans('✏️ 고칠 기록을 찾지 못했어요', []);
    var before = snapNow(); var mt = String(intent.methodText || '');
    var cardNames = loadCards();
    var card = cardNames.filter(function (c) { return mt.indexOf(String(c.name || '').replace(/카드$/, '')) >= 0; })[0];
    var newMethod = /체크/.test(mt) ? '체크카드' : (/현금/.test(mt) ? '현금' : (/계좌/.test(mt) ? '계좌이체' : (/페이/.test(mt) ? '간편결제(페이)' : '신용카드')));
    tx.method = newMethod;
    if (card) { tx.note = ((tx.note ? tx.note + ' · ' : '') + card.name + ' 결제'); if (card.owner && people().indexOf(card.owner) >= 0) tx.who = card.owner; }
    else if (/([가-힣A-Za-z]{1,8})\s*카드/.test(mt)) tx.note = ((tx.note ? tx.note + ' · ' : '') + mt + ' 결제');
    else if (/([가-힣A-Za-z]{1,8})\s*페이/.test(mt)) tx.note = ((tx.note ? tx.note + ' · ' : '') + mt);
    var pn = people().filter(function (n) { return mt.indexOf(n) >= 0; })[0];
    if (pn) tx.who = pn;
    saveTxObj(tx); finishUndo(before, '결제수단 변경', { byGamja: true, kind: 'edit' }); reloadApp();
    var out = ans('✏️ ‘' + (tx.title || '지출') + '’ 결제수단을 바꿨어요', ['결제: ' + newMethod + (tx.who ? ' · ' + tx.who : '') + (tx.note ? ' · ' + tx.note : '')], { undo: true });
    out.message = '✏️ ‘' + tx.title + '’ → ' + newMethod; return out;
  }
  function execMemoSet(intent) {
    var tx = findTxById(intent.txId); if (!tx) return ans('✏️ 고칠 기록을 찾지 못했어요', []);
    var before = snapNow(); var old = String(tx.note || '');
    if (intent.mode === 'clear') tx.note = '';
    else if (intent.mode === 'append') tx.note = (old ? old + ' · ' : '') + intent.value;
    else tx.note = String(intent.value || '');
    saveTxObj(tx); finishUndo(before, '메모 수정', { byGamja: true, kind: 'edit' }); reloadApp();
    return ans('📝 메모를 바꿨어요', ['“' + (old || '(없음)') + '” → “' + (tx.note || '(없음)') + '” · 품목·금액은 그대로'], { undo: true });
  }
  function execCancelRefund(intent) {
    var kw = normKey(intent.keyword || ''), amt = Number(intent.amount) || 0;
    var today = todayIso(); var cutoff = addIso(today, -60);
    var cand = loadTx().filter(function (t) {
      if (t.type !== '지출' && t.type !== '수입') return false;
      if (String(t.date || '') < cutoff) return false;
      if (amt > 0 && Number(t.amount) !== amt) return false;
      if (kw && kw.length >= 2) { var tk = normKey(t.title + ' ' + t.note); if (tk.indexOf(kw) < 0 && kw.indexOf(tk) < 0) return false; }
      return true;
    }).sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)); });
    if (!cand.length) return ans('↩️ 취소·환불할 결제 내역을 못 찾았어요', [kw ? '‘' + intent.keyword + '’' + (amt ? ' ' + won(amt) : '') + ' 내역이 최근 60일 안에 없어요.' : '금액·가게 이름을 함께 말해 주세요.', '예: “스타벅스 4,500원 취소됐어”']);
    var t = cand[0]; var before = snapNow();
    // ↩️ v1.0.214 — 생활 정산 엔진(WooriSettlement): 부분 환불·전액 취소 모두 한 곳에서 멱등하게 (재고·카드·페이 연쇄)
    if (window.WooriSettlement && typeof window.WooriSettlement.apply === 'function') {
      if (intent.partial) {
        var rp = window.WooriSettlement.apply({ type: 'partial', txId: t.id, amount: Number(intent.refundAmount) || 0, items: intent.items || [] });
        if (!rp.ok) return ans('↩️ 부분 환불하지 못했어요', rp.lines || []);
        finishUndo(before, '부분 환불', { byGamja: true, kind: 'edit' }); reloadApp();
        var opP = ans('↩️ 부분 환불 — ‘' + t.title + '’ -' + won(rp.refundAmount) + (rp.remaining != null ? ' · 남은 ' + won(rp.remaining) : ''), rp.lines, { undo: true });
        opP.message = opP.title; return opP;
      }
      var rf = window.WooriSettlement.apply({ type: 'full', txId: t.id });
      if (rf.ok && !rf.idempotent) {
        finishUndo(before, '취소·환불', { byGamja: true, kind: 'delete' }); reloadApp();
        var linesF = rf.lines.slice();
        if (t.giftApplied) linesF.push('기프티콘 ' + won(t.giftApplied) + ' 사용분은 지갑에 다시 돌려놨어요.');
        var outF = ans('↩️ 취소·환불 원복 — ‘' + t.title + '’ ' + won(rf.refundAmount), linesF, { undo: true });
        outF.message = '↩️ ‘' + t.title + '’ ' + won(rf.refundAmount) + ' 취소 원복'; return outF;
      }
    }
    // 휴지통 보관
    var tr = loadTrash(); tr.push({ key: t.id, value: LS.getItem(t.id), at: Date.now(), label: t.title || '지출', reason: 'cancel' }); saveTrash(tr.slice(-100));
    if (t.instGroup) { readPrefix('tx_').forEach(function (e) { if (e.obj && e.obj.instGroup === t.instGroup) { LS.removeItem(e.key); } }); }
    else LS.removeItem(t.id);
    finishUndo(before, '취소·환불', { byGamja: true, kind: 'delete' });
    var lines = ['‘' + t.title + '’ ' + won(t.amount) + ' (' + t.date + ' · ' + (t.method || '') + ') 기록과 카드 실적에서 함께 뺐어요.'];
    // 🧺 v1.0.213 — 반품·취소 연쇄 원복: 이 결제로 등록된 냉장·팬트리·약 재고도 함께 되돌린다
    try {
      if (window.WooriMultiBasket && typeof WooriMultiBasket.rollbackStockForTx === 'function') {
        var rh = WooriMultiBasket.rollbackStockForTx(t, {});
        if (rh && rh.length) lines.push('🧊 재고 연쇄 원복: ' + rh.map(function (x) { return x.name; }).join(', '));
      }
    } catch (eRh) {}
    reloadApp();
    if (t.giftApplied) lines.push('기프티콘 ' + won(t.giftApplied) + ' 사용분은 지갑에 다시 돌려놨어요.');
    if (t.payWallet) { var w = gj(t.payWallet, null); if (w) { w.balance = (Number(w.balance) || 0) + (Number(t.amount) || 0); sj(t.payWallet, w); lines.push('‘' + w.name + '’ 잔액에 ' + won(t.amount) + '을(를) 되돌렸어요.'); } }
    var out = ans('↩️ 취소·환불 원복 — ‘' + t.title + '’ ' + won(t.amount), lines, { undo: true });
    out.message = '↩️ ‘' + t.title + '’ ' + won(t.amount) + ' 취소 원복'; return out;
  }
  function execStockSet(intent) {
    var stks = findStock(intent.text || intent.name || '');
    if (!stks.length) {
      var names = loadStocks().map(function (x) { return x.obj.name; }).slice(0, 8);
      return ans('📈 종목을 찾지 못했어요', names.length ? ['등록된 종목: ' + names.join(', '), '💼 자산·주식 탭에서 종목을 먼저 추가하거나 이름을 정확히 말해 주세요.'] : ['등록된 주식이 없어요. 💼 자산·주식 탭에서 먼저 추가해 주세요.'], { focus: { tab: 'asset' } });
    }
    var ent = stks[0]; var s = ent.obj; var qty = Number(intent.qty) || 0; var price = Number(intent.price) || 0;
    var curQty = Number(s.qty) || 0, curAvg = Number(s.avgKrw || s.avgPrice || 0);
    if (!(price > 0)) price = curAvg || 0;
    if (!(qty > 0)) return ans('📈 수량을 못 읽었어요', ['예: “삼성전자 5주 58,000원에 샀어”']);
    // ±40% 이상치 브레이크 — 현재가(캐시)가 평단 대비 40% 이상 다르면 분할·증자 여부 확인
    var mkt = gj('asset_market_cache', {}) || {}; var q = (mkt.quotes || {})[String(s.symbol || '').toUpperCase()] || null;
    var curP = q && q.price != null ? Number(q.price) : 0;
    if (curP > 0 && curAvg > 0 && Math.abs(curP / curAvg - 1) >= 0.4) {
      return { ok: true, icon: '📈', title: '📈 ‘' + s.name + '’ 주가가 평단 대비 ' + Math.round(Math.abs(curP / curAvg - 1) * 100) + '% 달라요 — 액면분할·무상증자일 수 있어요', lines: ['평단 ' + won(curAvg) + ' · 현재가 ' + won(curP), '이상치라서 수익률을 임의로 계산하지 않았어요. 액면분할·증자 반영 후 계속할까요?'], choices: [{ key: 'toast-msg:📈 액면분할·증자 여부는 자산·주식 탭에서 수량·평단을 직접 확인해 주세요', label: '나중에 확인' }] };
    }
    var before = snapNow(); var isBuy = intent.op === 'stock-buy'; var lines = [];
    var b = brokerFor(s, s.account || s.broker);
    if (isBuy) {
      var cost = Math.round(price * qty);
      var newQty = curQty + qty;
      var newAvg = newQty > 0 ? Math.round((curQty * curAvg + price * qty) / newQty) : price;
      s.qty = newQty; s.avgPrice = newAvg; s.avgKrw = newAvg;
      if (String(s.currency || '').toUpperCase() !== 'USD') { s.avgPrice = newAvg; }
      var dep = Number(b.deposit) || 0;
      if (dep > 0) { b.deposit = Math.max(0, dep - cost); var bs = loadBrokers(); bs = bs.map(function (x) { return x.id === b.id ? b : x; }); saveBrokers(bs); if (dep < cost) lines.push('⚠️ 예수금이 부족해서 0원 처리했어요 (부족 ' + won(cost - dep) + ') — 예수금을 채워 주세요.'); else lines.push('예수금 ' + won(dep) + ' → ' + won(b.deposit) + ' (' + w2(b.name) + ')'); }
      sj(ent.key, s); finishUndo(before, '주식 매수', { byGamja: true, kind: 'save' }); reloadApp();
      lines.unshift((s.name || intent.name) + ' ' + qty + '주 @' + won(price) + ' 매수 · 보유 ' + newQty + '주 · 평단 ' + won(newAvg));
      var out = ans('📈 ‘' + s.name + '’ ' + qty + '주 담았어요 — 평단 ' + won(newAvg), lines, { undo: true, focus: { tab: 'asset' } });
      out.message = '📈 ' + s.name + ' ' + qty + '주 매수 · 평단 ' + won(newAvg); return out;
    }
    if (qty > curQty) return ans('📈 가진 수량보다 많이 팔 수 없어요', ['보유 ' + curQty + '주 · 요청 ' + qty + '주']);
    var sellP = price || curAvg; var proceeds = Math.round(sellP * qty); var pnl = Math.round((sellP - curAvg) * qty);
    s.qty = curQty - qty; sj(ent.key, s);
    b.deposit = (Number(b.deposit) || 0) + proceeds; saveBrokers(loadBrokers().map(function (x) { return x.id === b.id ? b : x; }));
    finishUndo(before, '주식 매도', { byGamja: true, kind: 'save' }); reloadApp();
    lines.push('매도 ' + qty + '주 @' + won(sellP) + ' · 차익 ' + (pnl >= 0 ? '+' : '') + won(pnl) + ' · 남은 ' + s.qty + '주');
    lines.push('예수금 ' + won(b.deposit) + ' (' + b.name + ')');
    var o2 = ans('📈 ‘' + s.name + '’ ' + qty + '주 팔았어요', lines, { undo: true, focus: { tab: 'asset' } });
    o2.message = '📈 ' + s.name + ' ' + qty + '주 매도'; return o2;
  }
  function w2(x) { return x; }
  function execStockDiv(intent) {
    var amount = Number(intent.amount) || 0; if (!(amount > 0)) return ans('📈 배당금을 못 읽었어요', ['예: “삼성전자 배당금 32,000원 들어왔어”']);
    var stks = intent.name ? findStock(intent.name) : [];
    var s = stks.length ? stks[0].obj : null;
    var bs0 = loadBrokers(); var tdiv = String(intent.text || '');
    // 🏦 RIA(국내시장복귀계좌)에 입고된 해외주식 배당은 일반계좌(위탁·종합)에 자동 분리 적립 (2026-12-29)
    var _riaBroker = bs0.filter(function (x) { return /RIA/i.test(String(x.name || '') + ' ' + String(x.type || '')); })[0] || null;
    var _isRia = /RIA/i.test(tdiv) || !!_riaBroker && (_riaBroker === bs0.filter(function (x) { var tn = normKey(x.name); return tn.length >= 2 && normKey(tdiv).indexOf(tn) >= 0; })[0]);
    var _isForeignStock = !!(s && (String(s.currency || '').toUpperCase() === 'USD' || /[A-Za-z]/.test(String(s.symbol || '')) || /해외|미국|US|USD|나스닥|S&P|애플|테슬라|엔비디아/i.test(String(s.name || '') + ' ' + String(s.market || '') + ' ' + String(s.exchange || ''))));
    if (_isRia && _isForeignStock) {
      var before0 = snapNow();
      var gen = bs0.filter(function (x) { return !/RIA|ISA|연금|IRP|퇴직/i.test(String(x.name || '') + ' ' + String(x.type || '')); })[0];
      var genCreated = false;
      if (!gen) {
        gen = { id: 'b' + Date.now().toString(36) + 'ria', name: '일반계좌 예수금', type: '위탁', deposit: 0 };
        bs0.push(gen); genCreated = true;
      }
      var riaTax = Math.round(amount * 0.154); var riaNet = amount - riaTax;
      var gBefore = Number(gen.deposit) || 0; gen.deposit = gBefore + riaNet;
      saveBrokers(bs0.map(function (x) { return x.id === gen.id ? gen : x; }));
      var divLog0 = gj('pjs_div_log_v1', []); divLog0.push({ at: todayIso(), name: s ? s.name : (intent.name || '배당'), gross: amount, net: riaNet, tax: riaTax, broker: gen.name, taxFree: false, riaSplit: true }); sj('pjs_div_log_v1', divLog0.slice(-200));
      finishUndo(before0, 'RIA 배당 일반계좌 분리 적립', { byGamja: true, kind: 'save' }); reloadApp();
      var rLines = [
        'RIA(1년 의무보유) 입고 해외주식 배당 → 세후 15.4% ' + won(riaTax) + ' 차감 후 실수령 ' + won(riaNet) + '을 일반계좌 예수금으로 자동 적립했어요.',
        '‘' + gen.name + '’ 예수금 ' + won(gBefore) + ' → ' + won(gen.deposit) + (genCreated ? ' (일반계좌가 없어 자동 생성)' : ''),
        'RIA 계좌 예수금에는 넣지 않았어요 — 입고 해외주식 배당은 일반계좌 귀속 규칙을 적용했어요.'
      ];
      return ans('📈 RIA 해외주식 배당 ' + won(amount) + ' → 일반계좌 분리 적립 (세후 ' + won(riaNet) + ')', rLines, { undo: true, focus: { tab: 'asset' } });
    }
    var bmatch = bs0.filter(function (x) { var tn = normKey(x.name), tt = normKey(x.type); return (tn.length >= 2 && normKey(tdiv).indexOf(tn) >= 0) || ['연금저축','irp','isa'].some(function (k) { return normKey(tdiv).indexOf(k) >= 0 && (tn.indexOf(k) >= 0 || tt.indexOf(k) >= 0); }); })[0];
    if (!bmatch) bmatch = brokerFor(s);
    var b = bmatch; var bs = bs0;
    var _tdiv0 = String(intent.text || ''); var _acctNote = /RIA/i.test(_tdiv0) ? 'RIA(1년 의무보유) · 입고 해외주식 배당은 일반계좌 귀속 주의' : (/ISA/i.test(_tdiv0) ? 'ISA 계좌 내 재투자(비과세/9.9% 분리과세)' : (/(연금저축|IRP|퇴직연금)/i.test(_tdiv0) || /연금저축|IRP/.test(String(b && b.type || '') + String(b && b.name || '')) ? '과세이연 세전 100% 재투자 · 55세 전 출금 주의' : '일반계좌: 세후 15.4% 출금 가능'));
    var isTaxFree = /연금|IRP|ISA/i.test(String(b.type) + ' ' + String(b.name) + ' ' + String(s && (s.account || s.broker || s.group) || ''));
    var net = isTaxFree ? amount : Math.round(amount * 0.846);
    var tax = amount - net;
    var balBefore = Number(b.deposit) || 0;
    b.deposit = balBefore + net; saveBrokers(bs.map(function (x) { return x.id === b.id ? b : x; }));
    var log = gj('pjs_div_log_v1', []); log.push({ at: todayIso(), name: s ? s.name : (intent.name || '배당'), gross: amount, net: net, tax: tax, broker: b.name, taxFree: isTaxFree }); sj('pjs_div_log_v1', log.slice(-200));
    var lines = [isTaxFree ? ('연금·ISA 계좌 → 세전 전액 ' + won(amount) + ' 예수금 적립 (비과세·과세이연)') : ('일반 계좌 → 배당소득세 15.4% ' + won(tax) + ' 차감 · 실수령 ' + won(net) + ' 예수금 적립'), '‘' + b.name + '’ 예수금 ' + won(balBefore) + ' → ' + won(b.deposit)];
    if (s) {
      var curP = Number(s.avgKrw || s.avgPrice || 0);
      if (curP > 0) { var canBuy = Math.floor(b.deposit / curP); lines.push('예수금 + 배당으로 ‘' + s.name + '’ ' + canBuy + '주 더 살 수 있어요' + (canBuy > 0 ? ' (1주 ' + won(curP) + ' 기준)' : '')); }
    }
    lines.push('계좌 규칙: ' + _acctNote);
    return ans('📈 배당 ' + won(amount) + ' 적립 — ' + (isTaxFree ? '비과세' : '세후 ' + won(net)), lines, { focus: { tab: 'asset' } });
  }
  function stockPriceOf(s) {
    var mkt = gj('asset_market_cache', {}) || {}; var q = (mkt.quotes || {})[String(s.symbol || '').toUpperCase()] || null;
    if (q && q.price != null) return Number(q.price); return Number(s.avgKrw || s.avgPrice || 0);
  }
  function execStockRule(intent) {
    var stks = findStock(intent.name || intent.text || '');
    if (!stks.length) return ans('📈 자동 적립식 종목을 찾지 못했어요', ['등록된 종목 이름으로 말해 주세요. 예: “매주 월요일 삼성전자 1주 자동으로 사줘”']);
    var s = stks[0]; var qty = Number(intent.qty) || 1; var price = stockPriceOf(s.obj) || 0; var cost = Math.round(price * qty);
    var b = brokerFor(s.obj); var dep = Number(b.deposit) || 0;
    var rules = gj('pjs_auto_buy_v1', []); if (!Array.isArray(rules)) rules = [];
    rules.push({ id: 'ab' + Date.now().toString(36), cycle: intent.cycle, day: intent.day || '', stockId: s.obj.id, name: s.obj.name, qty: qty, lastRun: '', createdAt: todayIso() }); sj('pjs_auto_buy_v1', rules);
    var lines = ['‘' + s.obj.name + '’ ' + intent.cycle + (intent.day ? ' ' + intent.day : '') + ' ' + qty + '주 자동 적립식 등록 · 1회 약 ' + won(cost) + ' · 예수금 ' + won(dep)];
    if (cost > 0 && dep < cost * 2) lines.push('⚠️ 지금 예수금으로는 ' + (cost ? Math.floor(dep / cost) : 0) + '회분만 살 수 있어요. 2~3회분 이하로 떨어지기 전에 충전해 주세요!');
    else if (cost > 0) lines.push('예수금으로 약 ' + Math.floor(dep / cost) + '회분 살 수 있어요.');
    return ans('🔁 ‘' + s.obj.name + '’ ' + intent.cycle + ' 자동 적립식 등록', lines, { focus: { tab: 'asset' } });
  }
  function execStockRun() {
    var rules = gj('pjs_auto_buy_v1', []); if (!rules.length) return ans('🔁 자동 적립식 규칙이 없어요', ['예: “매주 월요일 삼성전자 1주 자동으로 사줘”']);
    var lines = []; var ran = 0;
    rules.forEach(function (r) {
      var ent = loadStocks().filter(function (x) { return x.obj.id === r.stockId || normKey(x.obj.name) === normKey(r.name); })[0];
      if (!ent) { lines.push('· ' + r.name + ' 종목이 없어 건너뜀'); return; }
      var s = ent.obj; var price = stockPriceOf(s) || 1; var cost = Math.round(price * r.qty);
      var b = brokerFor(s); var dep = Number(b.deposit) || 0;
      if (dep < cost) { lines.push('⚠️ ' + s.name + ' ' + r.qty + '주 매수 실패 — 예수금 ' + won(dep) + ' / 필요 ' + won(cost) + ' (부족 ' + won(cost - dep) + ')'); return; }
      var curQty = Number(s.qty) || 0, curAvg = Number(s.avgKrw || s.avgPrice || 0);
      var nq = curQty + r.qty; var na = Math.round((curQty * curAvg + cost) / nq);
      s.qty = nq; s.avgKrw = na; if (String(s.currency || '').toUpperCase() !== 'USD') s.avgPrice = na; sj(ent.key, s);
      b.deposit = dep - cost; var bs = loadBrokers().map(function (x) { return x.id === b.id ? b : x; }); saveBrokers(bs);
      r.lastRun = todayIso(); ran++;
      lines.push('✅ ' + s.name + ' ' + r.qty + '주 자동 매수 @' + won(price) + ' · 보유 ' + nq + '주 · 평단 ' + won(na) + ' · 예수금 ' + won(b.deposit));
      var leftRuns = cost > 0 ? Math.floor(b.deposit / cost) : 0;
      if (leftRuns <= 2) lines.push('⚠️ 예수금이 ' + leftRuns + '회분 남았어요 — 다음 적립 전에 충전해 주세요.');
    });
    sj('pjs_auto_buy_v1', rules); reloadApp();
    return ans('🔁 자동 적립식 ' + ran + '건 실행', lines, { focus: { tab: 'asset' } });
  }
  function execStockDeposit() {
    var bs = loadBrokers();
    if (!bs.length) return ans('💼 증권 예수금', ['아직 예수금이 기록된 증권 계좌가 없어요. “삼성전자 배당 30,000원 들어왔어”처럼 말하면 계좌를 자동으로 만들어 드려요.']);
    var lines = bs.map(function (b) { return '· ' + b.name + ' (' + b.type + ') ' + won(b.deposit); });
    var tot = bs.reduce(function (s, b) { return s + (Number(b.deposit) || 0); }, 0);
    var rules = gj('pjs_auto_buy_v1', []);
    if (rules.length) {
      var need = 0; rules.forEach(function (r) { var e = loadStocks().filter(function (x) { return x.obj.id === r.stockId; })[0]; if (e) need += (stockPriceOf(e.obj) || 0) * r.qty * 2; });
      if (need > 0 && tot < need) lines.push('⚠️ 자동 적립식 2회분 기준 ' + won(need) + ' 필요 · 현재 ' + won(tot) + ' — 부족 ' + won(need - tot));
    }
    return ans('💼 증권 예수금 합계 ' + won(tot), lines, { focus: { tab: 'asset' } });
  }
  function execStockTotal(intent) {
    var amt = Number(intent.amount) || 0; if (!(amt > 0)) return ans('📈 총액을 못 읽었어요', ['예: “주식 총액 5,000만 원으로 입력해”']);
    ss('pjs_stock_total_v1', String(amt));
    return ans('📈 주식 총액 모드 — ' + won(amt), ['종목·수량 칸 없이 숫자 하나로 자산 합계·목표율에 반영해요. 세부 입력을 다시 쓰려면 “주식 총액 모드 끄기”라고 말해 주세요.'], { focus: { tab: 'asset' } });
  }
  function execPayToggle(intent) {
    var on = !!intent.on; ss('pay_manage_off_v1', on ? '0' : '1');
    try { applyPayVisibility(); } catch (e) {}
    return ans(on ? '💳 페이 관리를 켰어요' : '💳 페이 관리를 껐어요 — 페이 머니 창을 화면에서 숨겼어요', on ? ['충전 페이 잔액 카드가 다시 보여요.'] : ['알림뿐 아니라 페이 머니 창 자체를 숨겼어요. ☰ 전체 메뉴 → 페이 관리 켜기, 또는 “페이 관리 켜 줘”로 복구할 수 있어요.']);
  }
  function execBigFont(intent) {
    var on = !!intent.on; ss(K_BIGFONT, on ? '1' : '0');
    try { applyBigFont(); } catch (e) {}
    return ans(on ? '👓 큰 글씨 모드로 바꿨어요' : '👓 원래 글씨 크기로 돌렸어요', on ? ['핵심 금액·항목·버튼만 키우고 흐린 글씨를 진하게 바꿨어요. 다시 “원래대로”라고 말해도돼요.'] : ['기본 글씨 크기로 돌아왔어요.']);
  }
  function execTrashRestore() {
    var tr = loadTrash(); if (!tr.length) return ans('🧺 휴지통이 비어 있어요', ['삭제한 항목은 7일 동안 휴지통에 보관돼요.']);
    var last = tr.pop(); var restored = 0; var names = [];
    // 최근 삭제 묶음(같은 초·같은 reason) 함께 복구
    var cutoff = Date.now() - 3 * 60000;
    function restoreOne(it) { if (!it || !it.key) return; if (LS.getItem(it.key) == null) { try { LS.setItem(it.key, it.value); restored++; names.push(it.label || it.key); } catch (e) {} } }
    restoreOne(last);
    while (tr.length && tr[tr.length - 1].at >= cutoff && tr[tr.length - 1].reason === last.reason) { restoreOne(tr.pop()); }
    saveTrash(tr); reloadApp();
    if (!restored) return ans('🧺 이미 복구됐거나 없는 항목이에요', []);
    return ans('🧺 지운 항목 ' + restored + '건을 살렸어요', ['복구: ' + names.join(', ')]);
  }
  function execTrashList() {
    var tr = loadTrash().filter(function (x) { return Date.now() - (x.at || 0) <= 7 * 86400000; });
    if (!tr.length) return ans('🧺 안심 휴지통 (7일 보관)', ['지금은 지운 항목이 없어요.']);
    var lines = tr.slice(-8).reverse().map(function (x) { var d = new Date(x.at || Date.now()); return '· ' + x.label + ' (' + p2(d.getMonth() + 1) + '/' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ')'; });
    lines.push('“아까 지운 거 살려 줘”라고 말하면 가장 최근 항목을 복구해요.');
    return ans('🧺 안심 휴지통 — ' + tr.length + '건 (7일 보관)', lines);
  }
  function execGiftAdd(intent) {
    var name = intent.name || '기프티콘'; var face = Number(intent.face) || 0; var paid = Number(intent.paid) || 0;
    var gifts = loadGifts();
    var g = { id: 'gf' + Date.now().toString(36), name: name, face: face, paid: paid, expiry: intent.expiry || '', status: intent.gift ? 'gift' : 'active', createdAt: todayIso() };
    gifts.push(g); saveGifts(gifts);
    var lines = [];
    if (paid > 0 && (!face || paid <= face)) {
      // 구매 시 실결제액만 지출 · 액면가는 지갑에 기록 (할인 절약액 표시)
      var txA = { kind: 'tx', title: name + ' 기프티콘', data: { date: todayIso(), type: '지출', fixed: false, category: '기프티콘·상품권', method: '신용카드', title: name + ' 기프티콘', amount: paid, who: people()[0], note: '실결제 ' + won(paid) + (face > paid ? ' · 액면가 ' + won(face) + ' · 할인 절약 ' + won(face - paid) : '') + ' · 지갑 액면가 ' + won(face || paid), nature: '개인소비' } };
      try { enrichTxAction(txA, intent.text || ''); applyOneAction(txA); } catch (e) {}
      lines.push('실제 결제 ' + won(paid) + '만 지출로 기록' + (face > paid ? ' · 액면가 ' + won(face) + ' / 절약 ' + won(face - paid) : ''));
    } else if (intent.gift) lines.push('선물 받은 기프티콘은 지출 0원으로 지갑에만 넣어요.');
    else if (paid > 0) { lines.push('액면가 ' + won(face || paid) + ' 지갑에 등록'); }
    lines.push('사용기한: ' + (g.expiry || '미입력 (사진으로 찍으면 자동 인식)') + (g.expiry ? ' (' + (diffDays(g.expiry) === 0 ? '오늘 마감' : 'D' + diffDays(g.expiry) + '') + ')' : ''));
    lines.push('D-7 / D-3 / D-1과 임박하면 인사에서 먼저 알려 드려요.');
    return ans('🎟️ ‘' + name + '’ 기프티콘 지갑에 넣었어요', lines, { focus: { tab: 'ledger' } });
  }
  function execGiftUse(intent) {
    var gifts = loadGifts(); var nt = normKey(intent.text || '');
    var hit = gifts.filter(function (g) { return g.status === 'active' && normKey(g.name) && (nt.indexOf(normKey(g.name)) >= 0 || normKey(g.name).indexOf(normKey(intent.name || '')) >= 0); })[0];
    if (!hit && intent.name) { var nn = normKey(intent.name); hit = gifts.filter(function (g) { return g.status === 'active' && normKey(g.name).indexOf(nn) >= 0; })[0]; }
    if (!hit) { var act = activeGifts(); return ans('🎟️ 사용할 기프티콘을 못 찾았어요', act.length ? ['보유: ' + act.map(function (g) { return g.name; }).join(', ')] : ['등록된 기프티콘이 없어요.']); }
    hit.status = 'used'; hit.usedAt = todayIso(); saveGifts(gifts);
    return ans('🎟️ ‘' + hit.name + '’ 사용 완료로 바꿨어요', ['지갑 잔액만 차감 · 이중 지출 0원 (액면가 ' + won(hit.face || hit.paid) + ')'], { focus: { tab: 'ledger' } });
  }
  function execGiftList() {
    var gifts = loadGifts(); var act = activeGifts();
    var lines = [];
    if (!act.length) lines.push('등록된 기프티콘이 없어요. “스타벅스 아메리카노 기프티콘 1월 5일까지 4,500원”처럼 말하거나 사진을 올려 주세요.');
    act.sort(function (a, b) { var da = giftoDday(a), db = giftoDday(b); return (da == null ? 9999 : da) - (db == null ? 9999 : db); }).forEach(function (g) {
      var dd = giftoDday(g);
      lines.push('· ' + g.name + ' ' + won(g.face || g.paid || 0) + (g.expiry ? (' · ' + g.expiry + ' (' + (dd < 0 ? Math.abs(dd) + '일 지남' : dd === 0 ? '오늘 마감' : 'D-' + dd) + ')') : ' · 기한 미입력'));
    });
    if (gifts.some(function (g) { return g.status === 'used'; })) lines.push('사용 완료 ' + gifts.filter(function (g) { return g.status === 'used'; }).length + '개');
    return ans('🎟️ 기프티콘 ' + act.length + '개 남았어요', lines, { focus: { tab: 'ledger' } });
  }
  function searchAll(q) {
    var nq = normKey(q); if (!nq) return { lines: [], count: 0 };
    var out = [];
    loadTx().forEach(function (t) { if (normKey(t.title + ' ' + t.note + ' ' + t.category).indexOf(nq) >= 0) out.push({ tab: 'ledger', text: '📒 ' + t.date + ' ' + t.title + ' ' + won(t.amount) }); });
    loadFridge().forEach(function (f) { if (normKey(f.name + ' ' + f.note + ' ' + f.loc).indexOf(nq) >= 0) out.push({ tab: 'fridge', text: '🧊 냉장고 ' + f.name + ' ' + (f.qty != null ? f.qty + '개' : '') + (f.expiry ? ' · ' + f.expiry : '') }); });
    loadPantry().forEach(function (p) { if (normKey(p.name + ' ' + p.note).indexOf(nq) >= 0) out.push({ tab: 'pantry', text: '📦 팬트리 ' + p.name + ' ' + (p.qty != null ? p.qty + '개' : '') }); });
    loadMed().forEach(function (m) { if (normKey(m.name + ' ' + m.note + ' ' + m.owner).indexOf(nq) >= 0) out.push({ tab: 'med', text: '💊 약·영양제 ' + m.name + (m.times ? ' · ' + m.times : '') }); });
    loadGifts().forEach(function (g) { if (normKey(g.name + ' ' + g.note).indexOf(nq) >= 0) out.push({ tab: 'ledger', text: '🎟️ 기프티콘 ' + g.name + (g.expiry ? ' · ' + g.expiry : '') }); });
    readPrefix('evgift_').forEach(function (e) { var o = e.obj; if (o && normKey(o.name + ' ' + o.note).indexOf(nq) >= 0) out.push({ tab: 'events', text: '🎁 경조사 ' + (o.date || '') + ' ' + o.name + ' ' + won(o.amount) }); });
    readPrefix('parent_').forEach(function (e) { var o = e.obj; if (o && o.name && normKey(o.name + ' ' + (o.role || '')).indexOf(nq) >= 0) out.push({ tab: 'events', text: '🎂 생신 ' + o.name + ' ' + (o.mmdd || '') }); });
    readPrefix('ins_').forEach(function (e) { var o = e.obj; if (o && !o.deleted && normKey(o.name + ' ' + o.company + ' ' + (o.owner || '')).indexOf(nq) >= 0) out.push({ tab: 'ins', text: '🛡️ 보험 ' + o.name + ' · ' + (o.company || '') + ' · ' + won(o.premium || 0) }); });
    readPrefix('home_filter_').forEach(function (e) { var o = e.obj; if (o && o.name && normKey(o.name).indexOf(nq) >= 0) out.push({ tab: 'home', text: '🚿 필터 ' + o.name });
    });
    var lease = gj('home_lease', null); if (lease && normKey((lease.name || '') + ' ' + (lease.address || '') + ' ' + (lease.contractType || '')).indexOf(nq) >= 0) out.push({ tab: 'home', text: '🏠 집 계약 ' + (lease.name || lease.address || '') });
    var car = gj('car_info', null); if (car && normKey((car.model || '') + ' ' + (car.nick || '')).indexOf(nq) >= 0) out.push({ tab: 'car', text: '🚗 차량 ' + (car.model || '') });
    readPrefix('asset_stk_').forEach(function (e) { var o = e.obj; if (o && !o.deleted && normKey((o.name || '') + ' ' + (o.symbol || '')).indexOf(nq) >= 0) out.push({ tab: 'asset', text: '💼 주식 ' + o.name + ' ' + (o.qty || 0) + '주' }); });
    readPrefix('asset_acct_').forEach(function (e) { var o = e.obj; if (o && !o.deleted && normKey(o.name || '').indexOf(nq) >= 0) out.push({ tab: 'asset', text: '🏦 계좌 ' + o.name + ' ' + won(o.balance || 0) }); });
    return { lines: out.slice(0, 12).map(function (x) { return x.text; }), count: out.length, tabs: out.map(function (x) { return x.tab; }) };
  }
  function execSearch(intent) {
    var r = searchAll(intent.q);
    if (!r.count) return ans('🔎 ‘' + intent.q + '’ 검색 결과가 없어요', ['가계부·냉장고·팬트리·약·기프티콘·경조사·생신·보험·필터·집·차량을 전부 찾아봤어요.']);
    return ans('🔎 ‘' + intent.q + '’ 통합 검색 ' + r.count + '건', r.lines.concat(r.count > 12 ? ['… 외 ' + (r.count - 12) + '건'] : []));
  }
  function execCsv(intent) {
    var today = todayIso(); var ym = today.slice(0, 7); var rows = [['날짜', '구분', '성격', '분류', '결제수단', '사용처', '금액', '사용자', '메모']];
    var tx = loadTx().filter(function (t) { return String(t.date || '').indexOf(ym) === 0 && (intent.business ? classifyNature(t) === '사업경비' || t.category === '사업·매출' : true); });
    tx.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    tx.forEach(function (t) { rows.push([t.date, t.type || '지출', classifyNature(t), t.category || '', t.method || '', t.title || '', String(Math.round(Number(t.amount) || 0)), t.who || '', t.note || '']); });
    var csv = '\uFEFF' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n') + '\r\n';
    var fname = '포켓집사-' + (intent.business ? '사업경비-' : '가계부-') + ym + '.csv';
    try {
      var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' }); var url = URL.createObjectURL(blob); var a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click(); setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) {} }, 500);
    } catch (e) {}
    return ans('📄 ' + fname + ' 준비 완료 — ' + tx.length + '건', ['이번 달 ' + (intent.business ? '사업 경비·매출만 ' : '전체 내역 ') + tx.length + '건을 엑셀에서 바로 열 수 있는 CSV로 내보냈어요.']);
  }
  function execStockSetAndTotalGuard(intent) {
    if (intent.amount === 0 && /끄|해제/.test(intent.text || '')) { try { LS.removeItem('pjs_stock_total_v1'); } catch (e) {} return ans('📈 주식 총액 모드 꺼짐', ['다시 종목별 수량·평단으로 계산해요.']); }
    return execStockTotal(intent);
  }
  function execLoan(intent) {
    var accts = readPrefix('asset_acct_').map(function (e) { return { key: e.key, obj: e.obj }; }).filter(function (x) { return x.obj && !x.obj.deleted; });
    var debt = accts.filter(function (x) { return x.obj.kind === 'debt'; });
    var hit = debt.filter(function (x) { return normKey(intent.text).indexOf(normKey(x.obj.name)) >= 0; })[0] || debt[0];
    var lines = []; var before = snapNow();
    if (intent.principal) {
      if (!hit) return ans('💸 대출 계좌를 찾지 못했어요', ['💼 자산·주식 탭에서 대출 계좌를 먼저 추가해 주세요.']);
      var old = Number(hit.obj.balance) || 0; hit.obj.balance = Math.max(0, old - intent.amount); sj(hit.key, hit.obj);
      lines.push('‘' + hit.obj.name + '’ 잔액 ' + won(old) + ' → ' + won(hit.obj.balance));
      lines.push('원금 상환은 지출이 아니라 부채 감소 · 순자산 유지 (지출 0원)');
      finishUndo(before, '대출 원금 상환', { byGamja: true, kind: 'edit' }); reloadApp();
      return ans('💸 대출 원금 ' + won(intent.amount) + ' 상환 — 부채 감소', lines, { undo: true, focus: { tab: 'asset' } });
    }
    if (intent.interest) {
      var a = buildSimpleTx({ amount: intent.amount, title: '대출 이자', text: intent.text + ' 대출이자' });
      a.data.category = '대출이자·수수료'; a.data.nature = '개인소비'; a.data.note = '대출 이자 · 금융비용(지출)';
      try { applyOneAction(a); } catch (e) {}
      finishUndo(before, '대출 이자 기록', { byGamja: true, kind: 'save' }); reloadApp();
      return ans('💸 대출 이자 ' + won(intent.amount) + ' 기록했어요', ['금융비용(지출)로 분류 · 원금은 대출 탭에서 따로 줄여요'], { undo: true });
    }
    return ans('💸 대출 정보를 처리하지 못했어요', ['예: “대출 원금 50만 원 상환” / “대출 이자 12만 원 나갔어”']);
  }
  function plusExecute(intent) {
    var op = intent.op;
    if (op === 'app-help') {
      var tp = null;
      for (var hi = 0; hi < USAGE_HELP_TOPICS.length; hi++) if (USAGE_HELP_TOPICS[hi].key === intent.topic) { tp = USAGE_HELP_TOPICS[hi]; break; }
      if (!tp) return ans('🐱 포켓집사 사용법', ['무엇이 궁금하세요? “영수증 어떻게 찍어?”, “페이 관리 어떻게 숨겨?”, “성적표 공유 어디 있어?”처럼 물어보세요.']);
      return ans(tp.title, tp.lines, { choices: tp.choices || [], icon: '🧑‍🏫' });
    }
    if (op === 'followup-memo' || op === 'followup-reorg' || op === 'followup-extra') return execFollowup(intent);
    if (op === 'loan') return execLoan(intent);
    if (op === 'guard') { return ans(intent.title, intent.lines, { choices: intent.choices }); }
    if (op === 'answer') { return ans(intent.title, intent.lines, { choices: intent.choices, icon: intent.icon || '🐱' }); }
    if (op === 'remind') {
      var def = gj(K_DEFER, []); if (!Array.isArray(def)) def = [];
      def.push({ at: intent.at, label: intent.label, text: intent.text, createdAt: Date.now() }); sj(K_DEFER, def.slice(-20));
      try { scheduleReminder(intent); } catch (e) {}
      return ans(intent.title, intent.lines);
    }
    if (op === 'mixed-ui') return execMixedUi(intent);
    if (op === 'coin-usd') return coinTradeApply(intent.text, intent) || ans('🪙 코인 기록을 못 했어요', []);
    if (op === 'list-split') return execListSplit(intent);
    if (op === 'accounts-add') return execAccountsAdd(intent);
    if (op === 'card-link') return execCardLink(intent);
    if (op === 'payslip-apply') { var pr = applyPayslip(intent.fields, { who: intent.who }); return ans(pr.ok ? '📄 급여명세서를 반영했어요' : '📄 반영할 숫자가 없어요', pr.ok ? ['가계부 월급 수입 ' + won(intent.fields.net) + ' · 연말정산 세전 총급여 ' + won(intent.fields.gross) + ' · 기납부세액 반영', '원본 HTML·회사명·사번·계좌·주민번호는 저장하지 않았어요.'] : []); }
    if (op === 'record-text') {
      var fld = intent.fields || {};
      var aT = { kind: 'tx', title: fld.title || '지출', data: fld };
      var bRT = snapNow(); var _bkT = Object.keys(localStorage);
      try { applyOneAction(aT); } catch (eRT) { return ans('⚠️ 기록하지 못했어요', [String(eRT && eRT.message || eRT)]); }
      if (fld.category === '카드대금정산' || fld.nature === '카드대금정산') {
        try { var _nkT = Object.keys(localStorage).filter(function (k) { return k.indexOf('tx_') === 0 && _bkT.indexOf(k) < 0; })[0]; if (_nkT) { var _to = JSON.parse(localStorage.getItem(_nkT)); _to.category = '카드대금정산'; _to.title = fld.title; _to.note = fld.note; localStorage.setItem(_nkT, JSON.stringify(_to)); } } catch (eFix) {}
      }
      finishUndo(bRT, '기록', { byGamja: true, kind: 'save' }); reloadApp(); setLastCtx({ kind: 'tx', id: '', title: fld.title });
      var extraLines = [];
      if (fld.nature === '카드대금정산') { var cardsN = loadCards(); var cardN = cardsN.filter(function (c) { var cn = normKey(c.name).replace(/카드$/, ''); return cn && normKey(fld.title).indexOf(cn) >= 0; })[0]; if (cardN && !linkedAccountOfCard(cardN.name)) extraLines.push('🔗 ‘' + cardN.name + '’ 출금 계좌가 아직 연결 안 됐어요 — “' + cardN.name.replace(/카드$/, '') + '는 우리통장에서 나가”라고 말하면 1번에 연결해요.'); }
      var oT = ans('✅ ' + fld.title + ' ' + won(fld.amount) + ' 기록했어요', ['분류: ' + fld.category + ' · 결제: ' + fld.method + ' · 날짜: ' + fld.date + ' · 성격: ' + fld.nature + (fld.note ? ' · ' + fld.note : '')].concat(extraLines), { undo: true });
      oT.message = oT.title; return oT;
    }
    if (op === 'tax-type') {
      ss('pjs_user_type_v1', intent.type);
      try {
        var ttm = JSON.parse(localStorage.getItem('tax_type_v1') || '{}') || {};
        var who2 = (typeof P_B !== 'undefined' && P_B && P_B !== P_A && intent.text && intent.text.indexOf(P_B) >= 0) ? 'B' : 'A';
        ttm[who2] = intent.type;
        ss('tax_type_v1', JSON.stringify(ttm));
      } catch (eTtm) {}
      var tl = ({ employee: '💼 직장인 — 1월 연말정산 간소화·월세 세액공제 중심으로 챙겨요.', business: '🏪 자영업·프리랜서 — 1/25·7/25 부가세, 5/31 종합소득세를 챙겨요.', both: '🔀 본업+부업 — 연말정산과 부가세·종소세 둘 다 챙겨요.', retired: '🌿 은퇴·연금 생활 — 연금 수입과 물가상승 인상 감지를 챙겨요.', basic: '🏠 가계부만 가볍게 — 세무 메뉴는 숨기고 가계부만 보여요.' })[intent.type] || '';
      return ans('🧾 세무 유형을 바꿨어요', [tl, '안 쓰는 세무 메뉴는 화면에서 숨겨요. 설정에서 언제든 다시 바꿀 수 있어요.']);
    }
    if (op === 'add-item') {
      var bA = snapNow(); var fd2 = { name: intent.name, zone: 'fridge', loc: '', qty: 1, expiry: '', note: '감자 말로 기록 (0원)' };
      enrichFridgeData(fd2, intent.text || '');
      try { applyOneAction({ kind: 'fridge_item', title: intent.name, data: fd2 }); } catch (eAI) { return ans('⚠️ 추가하지 못했어요', [String(eAI && eAI.message || eAI)]); }
      finishUndo(bA, '냉장고 추가', { byGamja: true, kind: 'save' }); reloadApp();
      return ans('🧊 ‘' + intent.name + '’ 냉장고에 추가했어요', ['수량 1 · 소비기한을 사진이나 말로 채워 주세요.'], { undo: true });
    }
    if (op === 'record') {
      var beforeR = snapNow(); var aR = buildSimpleTx(intent); try { applyOneAction(aR); } catch (eR) { return ans('⚠️ 기록하지 못했어요', [String(eR && eR.message || eR)]); }
      finishUndo(beforeR, '기록', { byGamja: true, kind: 'save' }); reloadApp();
      var oR = ans('✅ ' + aR.data.title + ' ' + won(aR.data.amount) + ' 기록했어요', ['분류: ' + aR.data.category + ' · 성격: ' + aR.data.nature], { undo: true }); oR.message = oR.title; return oR;
    }
    if (op === 'multi') return execMulti(intent);
    if (op === 'fix-amount') return execFixAmount(intent);
    if (op === 'fix-method') return execFixMethod(intent);
    if (op === 'memo-set') return execMemoSet(intent);
    if (op === 'cancel-refund') return execCancelRefund(intent);
    if (op === 'stock-buy' || op === 'stock-sell') return execStockSet(intent);
    if (op === 'fridge-qty') return execFridgeQty(intent);
    if (op === 'med-take') return execMedTake(intent);
    if (op === 'stock-div') return execStockDiv(intent);
    if (op === 'stock-rule') return execStockRule(intent);
    if (op === 'stock-run') return execStockRun(intent);
    if (op === 'stock-deposit') return execStockDeposit(intent);
    if (op === 'stock-total') return execStockSetAndTotalGuard(intent);
    if (op === 'pay-toggle') return execPayToggle(intent);
    if (op === 'bigfont') return execBigFont(intent);
    if (op === 'trash-restore') return execTrashRestore(intent);
    if (op === 'trash-list') return execTrashList(intent);
    if (op === 'gifticon-add') return execGiftAdd(intent);
    if (op === 'gifticon-use') return execGiftUse(intent);
    if (op === 'gifticon-list') return execGiftList(intent);
    if (op === 'search') return execSearch(intent);
    if (op === 'csv') return execCsv(intent);
    if (op === 'stock-set-dummy') return ans('', []);
    if (op === 'stock-set-dummy2') return ans('', []);
    if (op === 'stock-set-dummy3') return ans('', []);
    if (op === 'stock-set-dummy4') return ans('', []);
    if (op === 'stock-set-dummy5') return ans('', []);
    return ans('', []);
  }

  /* ============================================================
   * 12) 직전 문맥 냉장고 수량 맞춤 · 약 복용 체크
   * ============================================================ */
  function execFridgeQty(intent) {
    var before = snapNow(); var done = null;
    if (intent.target === 'pantry') {
      var pe = readPrefix('pantry_item_').filter(function (e) { return e.obj && (e.obj.name === intent.name || e.obj.id === intent.id); })[0];
      if (pe) { pe.obj.qty = Math.max(0, Number(intent.qty) || 0); pe.obj.updatedAt = todayIso(); sj(pe.key, pe.obj); done = pe.obj.name; }
    } else {
      var fe = readPrefix('custom_').filter(function (e) { return e.obj && (e.obj.name === intent.name || e.obj.id === intent.id); })[0];
      if (fe) { fe.obj.qty = Math.max(0, Number(intent.qty) || 0); if (fe.obj.qty > 0) { fe.obj.status = 'active'; if (fe.obj.kind === 'consumed') fe.obj.kind = 'ok'; } fe.obj.updatedAt = todayIso(); sj(fe.key, fe.obj); done = fe.obj.name; }
    }
    if (!done) return ans('🥬 ‘' + (intent.name || '품목') + '’을(를) 찾지 못했어요', []);
    finishUndo(before, '재고 수량 맞춤', { byGamja: true, kind: 'edit' }); reloadApp();
    return ans('🧊 ‘' + done + '’ ' + intent.qty + '개 남은 걸로 맞췄어요', ['이름·구역·소비기한은 그대로 두었어요.'], { undo: true });
  }
  function execMedTake(intent) {
    var meds = loadMed(); var m = meds.filter(function (x) { return x.id === intent.id || x.name === intent.name; })[0];
    if (!m) return ans('💊 약을 찾지 못했어요', []);
    var key = 'med_log_' + todayIso(); var log = gj(key, {}) || {};
    log[m.id || m.name] = log[m.id || m.name] || { at: nowTime(), name: m.name, taken: true };
    sj(key, log); reloadApp();
    var lines = ['‘' + m.name + '’ 오늘 복용 체크 완료 (' + nowTime() + ')'];
    if (String(m.note || '').indexOf('식후') >= 0) lines.push('식후 복용 · 물과 함께 챙기세요.');
    return ans('💊 ‘' + m.name + '’ 복용 체크했어요', lines);
  }

  /* ============================================================
   * 13) OCR·AI 결과 보강 (임시 유통기한·배달앱·미연결 마트 결제·사진+말 힌트)
   * ============================================================ */
  function findUnlinkedMartTx(days, newItemName) {
    var from = addIso(todayIso(), -(Number(days) || 3));
    var list = loadTx().filter(function (t) {
      if (t.type !== '지출') return false;
      if (String(t.date || '') < from) return false;
      if (!/(농협|하나로|마트|편의점|식료품|이마트|홈플러스|롯데마트|코스트코|GS25|CU|세븐일레븐|슈퍼|청과|정육|수산)/.test(String(t.title || '') + ' ' + String(t.category || ''))) return false;
      if (/(냉장고|식재료.*연결|품목 연결|합침)/.test(String(t.note || '') + ' ' + String(t.linkedItems || ''))) return false;
      if (Array.isArray(t.linkedItems) && t.linkedItems.length) return false;
      return true;
    }).sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    if (!list.length) return null;
    var best = list[0];
    return { tx: best, date: best.date, title: best.title, amount: best.amount, options: list.slice(0, 5).map(function (t) { return { date: t.date, title: t.title, amount: t.amount }; }) };
  }
  function enrichOcrResult(res, note) {
    if (!res || res.cancel) return res;
    var text = String(res.ocrText || '') + ' ' + String(note || '');
    var nt = preNormalize(String(note || ''));
    var hints = parsePhotoHints(nt);
    var acts = Array.isArray(res.actions) ? res.actions : [];
    var hasFridge = false;
    acts.forEach(function (a) {
      if (!a || !a.kind) return;
      if (a.kind === 'fridge_item' || a.kind === 'pantry_item') hasFridge = true;
    });
    // 사진+말 결합: 말/설명에서 확실한 날짜·상점·보관위치·단서를 먼저 0원으로 파싱해 합친다
    acts.forEach(function (a) {
      if (!a || !a.data) return;
      if (a.kind === 'tx') {
        if (!a.data.date || hints.dateSure) a.data.date = hints.date || a.data.date || todayIso();
        if (hints.store && (!a.data.title || String(a.data.title).length < 2)) a.data.title = hints.store;
      }
      if ((a.kind === 'fridge_item' || a.kind === 'pantry_item') && hints.loc) {
        if (a.kind === 'fridge_item') { if (/냉동/.test(hints.loc)) a.data.zone = 'freezer'; else if (/야채|신선/.test(hints.loc)) a.data.loc = 'fridge_veg'; }
      }
    });
    enrichActions(acts, text + ' ' + nt, { estimate: true });
    // 배달앱 0원 전용 파서 — 배달 키워드가 보이면 냉장고 오등록 차단
    if (DELIVERY_RE.test(text)) {
      acts = acts.filter(function (a) { if (a && a.kind === 'tx') return true; if (a && (a.kind === 'fridge_item') && !MART_DELIVERY_RE.test(text)) return false; return true; });
      if (!acts.some(function (a) { return a && a.kind === 'tx'; }) && /(\d[\d,]*\s*원)/.test(text)) {
        var am = /(\d[\d,]*)\s*원/.exec(text); var amount = parseWonLoose(am[1]);
        if (amount > 0) acts.push({ kind: 'tx', tab: 'ledger', title: hints.store || '배달 주문', _originSource: 'free_ocr', data: { date: hints.date || todayIso(), type: '지출', fixed: false, category: '배달·외식', method: '신용카드', title: hints.store || '배달 주문', amount: amount, who: people()[0], note: '배달·외식 자동 분류' } });
      }
      enrichActions(acts, text + ' 배달팁', { estimate: true });
      res.actions = acts;
    }
    if (MART_DELIVERY_RE.test(text)) {
      if (!acts.some(function (a) { return a && a.kind === 'tx'; }) && /(\d[\d,]*\s*원)/.test(text)) {
        var mm2 = /(\d[\d,]*)\s*원/.exec(text); var mamt = parseWonLoose(mm2[1]);
        if (mamt > 0) acts.push({ kind: 'tx', tab: 'ledger', title: hints.store || '장보기 배달', _originSource: 'free_ocr', data: { date: hints.date || todayIso(), type: '지출', fixed: false, category: '식재료·장보기', method: '신용카드', title: hints.store || '장보기 배달', amount: mamt, who: people()[0], note: '장보기 배달 자동 분류' } });
      }
      enrichActions(acts, text + ' B마트 장보기', { estimate: true }); res.actions = acts;
    }
    // 말 없이 실물 사진만 올렸을 때 — 미연결 마트 결제 자동 매칭 후보
    if (hasFridge || acts.some(function (a) { return a && (a.kind === 'fridge_item' || a.kind === 'pantry_item'); })) {
      var mm = findUnlinkedMartTx(3);
      if (mm) res.martMatch = mm;
    }
    if (hints.date && hints.dateSure) res.dateHint = hints.date;
    res.plusEnriched = true;
    return res;
  }
  function parsePhotoHints(note) {
    var t = String(note || ''); var out = { raw: t };
    var clean = t.replace(/(?:^|\s)(?:어+|음+|그+|이제|아|저기|뭐|약간|그니까)(?:\s|$|\.\.\.)/g, ' ').replace(/\.{2,}|…/g, ' ').trim();
    out.clean = clean;
    var sure = /(방금|아까|어제|그저께|그제|오늘|(\d{1,2})\s*월\s*(\d{1,2})\s*일|이틀\s*전|(\d{1,2})\s*일\s*전)/.exec(clean);
    var unsure = /(언제지|기억이\s*안|며칠\s*전|얼마\s*전|옛날|한\s*달|저번에|좀\s*전|예전)/.test(clean) || /(어~|어\.\.\.|음\.\.\.|음~)/.test(t);
    if (sure && !unsure) {
      var d = '';
      if (/방금|아까|오늘/.test(sure[0])) d = todayIso();
      else if (/어제/.test(sure[0])) d = addIso(todayIso(), -1);
      else if (/그저께|그제/.test(sure[0])) d = addIso(todayIso(), -2);
      else if (/이틀\s*전/.test(sure[0])) d = addIso(todayIso(), -2);
      else { var mm = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(sure[0]); if (mm) { var n = new Date(); d = isoOf(new Date(n.getFullYear(), Number(mm[1]) - 1, Number(mm[2]), 12)); } }
      if (d) { out.date = d; out.dateSure = true; }
    } else if (unsure) { out.dateUncertain = true; }
    var st = /(농협|하나로마트|하나로|이마트|홈플러스|롯데마트|코스트코|GS25|CU|세븐일레븐|편의점|스타벅스|배달의민족|배민|쿠팡이츠|요기요)/.exec(clean);
    if (st) out.store = st[0];
    var loc = /(냉동실|냉동|냉장고|냉장|야채칸|신선칸|팬트리|창고|상온|실온|약통)/.exec(clean);
    if (loc) out.loc = loc[0];
    return out;
  }
  function mergePhotoHints(actions, note, aiRes) {
    var list = Array.isArray(actions) ? actions : [];
    var res = { actions: list, ocrText: '', confidenceLevel: 'high' };
    try { enrichOcrResult(res, note); } catch (e) {}
    if (res.martMatch && aiRes) { aiRes.martMatch = res.martMatch; }
    var hints = parsePhotoHints(preNormalize(String(note || '')));
    list.forEach(function (a) { if (a && a.kind === 'tx' && a.data && hints.store && (!a.data.title || a.data.title === '지출')) a.data.title = hints.store; });
    return res.actions || list;
  }

  /* ============================================================
   * 14) 휴지통 기록 · 설명 기록 · 래퍼 설치
   * ============================================================ */
  function recordTrashDiff(before, after) {
    if (!before || !after) return;
    var tr = loadTrash(); var added = 0;
    for (var k in before) {
      if (!(k in after)) {
        tr.push({ key: k, value: before[k], at: Date.now(), label: trashLabel(before[k], k), reason: 'delete' }); added++;
      }
    }
    if (added) { saveTrash(tr.slice(-200)); }
  }
  function trashLabel(raw, key) {
    try { var o = JSON.parse(raw); if (o && (o.title || o.name)) return o.title || o.name; } catch (e) {}
    return key;
  }
  function installWrappers() {
    var B = window.WooriGamjaBrain; if (!B || B.__plusInstalled) return;
    var oInterpret = B.interpret, oExecute = B.execute, oClassify = B.classifyUtterance, oClarifyPick = B.clarifyPick;
    B.__plusOrigInterpret = oInterpret;
    B.interpret = function (rawText, opts) {
      opts = opts || {};
      var text = String(rawText == null ? '' : rawText).replace(/\s+/g, ' ').trim();
      if (!text) return oInterpret(rawText, opts);
      var relIso = ''; try { relIso = parseRelDate(text); } catch (eRl) {}
      var nt = text;
      try { nt = preNormalize(text); } catch (eP) {}
      if (!opts._plusPre) {
        var pre = null;
        try { pre = preInterpret(nt, opts); } catch (eQ) { pre = null; }
        if (pre) return pre;
      }
      var o2 = {}; for (var kk in opts) o2[kk] = opts[kk]; o2._plusPre = true;
      var out = oInterpret(nt, o2);
      if ((!out || !out.kind || out.kind === 'none') && !opts.skipMulti) {
        try { var ai = addItemIntent(nt); if (ai) { out = ai; } } catch (eAi) {}
      }
      try {
        if (out && out.kind === 'actions' && out.actions) out.actions = enrichActions(out.actions, nt);
        if (out && out.kind === 'multi' && out.actions) out.actions = enrichActions(out.actions, nt);
        if (relIso && out && out.actions) (out.actions || []).forEach(function (a) { if (a && a.kind === 'tx' && a.data) { a.data.date = relIso; a.data.note = ((a.data.note ? a.data.note + ' · ' : '') + '날짜 자동 환산'); } });
      } catch (eE) {}
      if (out && out.kind && out.kind !== 'none') {
        try { if (out.kind === 'answer' || out.kind === 'guide') saveExplain({ title: out.title, lines: (out.lines || []).concat([text.length > 50 ? '' : '들어온 말: “' + text + '”']) }); } catch (eEx) {}
      }
      return out;
    };
    B.execute = function (intent, opts) {
      intent = intent || {};
      if (intent.kind === 'plus') {
        var pr = null; try { pr = plusExecute(intent); } catch (ePl) { pr = ans('⚠️ 처리하지 못했어요', [String(ePl && ePl.message || ePl)]); }
        if (pr && pr.title) { try { saveExplain({ title: pr.title, lines: pr.lines || [] }); } catch (e) {} }
        return pr;
      }
      var before = null;
      if (intent.kind === 'delete' || intent.kind === 'edit') { try { before = B.snapshotKeys(); } catch (eS) {} }
      var out = oExecute(intent, opts);
      if (before) { try { recordTrashDiff(before, B.snapshotKeys()); } catch (eT) {} }
      if (out && (out.title || (out.lines && out.lines.length)) && out.ok !== false) { try { saveExplain({ title: out.title, lines: out.lines || [] }); } catch (eEx2) {} }
      return out;
    };
    B.classifyUtterance = function (raw) {
      var nt = raw; try { nt = preNormalize(raw); } catch (e) {}
      var c = oClassify(nt);
      try { if (GUARD_RE.test(String(nt || ''))) { c.plusGuard = true; } } catch (eG) {}
      return c;
    };
    B.clarifyPick = function (idx) {
      var p = null; try { p = window.__gamjaClarifyPending; } catch (e) {}
      if (p && p.after === 'plus-twin' && p.options && p.options[idx]) {
        var optT = p.options[idx]; try { window.__gamjaClarifyPending = null; } catch (eT2) {}
        return pickTwin(optT.value, p);
      }
      if (p && p.after === 'plus-leftover' && p.options && p.options[idx]) {
        var opt = p.options[idx];
        try { window.__gamjaClarifyPending = null; } catch (e2) {}
        return pickLeftover(opt.value, p);
      }
      return oClarifyPick(idx);
    };
    B.__plusInstalled = true;
    try {
      var I = window.WooriAssistant && window.WooriAssistant._internals;
      if (I && typeof I.applyOne === 'function' && !I.__plusWrapped) {
        var oApply = I.applyOne;
        I.applyOne = function (a, suffix) {
          // 🧊 칸 확대 모달의 [🎙️ 말로]·[📸 사진]으로 추가한 식재료는 그 칸(loc)으로 바로 넣는다
          try {
            var tsl = window.__pjsFridgeTargetSlot;
            if (tsl && a && a.data && (a.kind === 'fridge_item' || a.kind === 'pantry_item')) {
              a.data.loc = tsl;
              a.data.zone = /^(freezer|fz3_freezer)/.test(tsl) ? 'freezer' : (tsl === 'room_temp' ? 'pantry' : 'fridge');
              delete window.__pjsFridgeTargetSlot;
            }
          } catch (eSl) {}
          var rr = oApply(a, suffix); try { afterApply(a, rr); } catch (eAP) {}
          try { if (a && a.kind === 'tx' && a.data && window.WooriAppHooks && typeof WooriAppHooks.fanOutAfterTxSave === 'function') WooriAppHooks.fanOutAfterTxSave(a.data, null); } catch (eFan) {}
          return rr;
        };
        I.__plusWrapped = true;
      }
    } catch (eIW) {}
    try {
      var F = window.WooriFreeOCR;
      if (F && F.buildResult && !F.__plusWrapped) {
        var oBuild = F.buildResult;
        F.buildResult = function (ocrText, note, ctx, opts) { var r = oBuild(ocrText, note, ctx, opts); try { r = enrichOcrResult(r, note); } catch (eB) {} return r; };
        F.__plusWrapped = true;
      }
    } catch (eF) {}
  }

  function scheduleReminder(intent) {
    var ms = Math.max(1000, Number(intent.at) - Date.now());
    if (ms > 2147483000) return;
    setTimeout(function () {
      try {
        if (window.WooriAppHooks && WooriAppHooks.toast) WooriAppHooks.toast('⏰ ' + intent.label + ' — “' + String(intent.text || '').slice(0, 30) + '” 다시 알려 드릴 때예요!');
      } catch (e) {}
    }, ms);
  }

  /* ============================================================
   * 16) 오늘 딱 1줄 인사 · 눈치 쿨다운
   * ============================================================ */
  function isQuietNow() { var h = new Date().getHours(); return h >= 22 || h < 7; }
  function nudgeState() { var s = gj('pjs_nudge_state_v1', null); if (!s || typeof s !== 'object') s = { miss: {}, until: {} }; return s; }
  function canNudge(key) { var s = nudgeState(); var u = Number(s.until && s.until[key]) || 0; return !(u && Date.now() < u); }
  function missNudge(key) { var s = nudgeState(); s.miss = s.miss || {}; s.miss[key] = (Number(s.miss[key]) || 0) + 1; if (s.miss[key] >= 3) { s.until = s.until || {}; s.until[key] = Date.now() + 7 * 86400000; s.miss[key] = 0; } sj('pjs_nudge_state_v1', s); }
  function wakeNudge(key) { var s = nudgeState(); if (s.until) delete s.until[key]; if (s.miss) delete s.miss[key]; sj('pjs_nudge_state_v1', s); }
  function greetingItems() {
    var items = [];
    var today = todayIso();
    try {
      var meds = loadMed(); var log = gj('med_log_' + today, {}) || {};
      var due = meds.filter(function (m) { return !log[m.id || m.name]; });
      if (due.length && canNudge('med')) items.push({ key: 'med', text: '💊 오늘 챙길 약 ' + due.length + '개 — ' + due[0].name + (due.length > 1 ? ' 외' : ''), action: 'med' });
    } catch (e1) {}
    try {
      var soon = loadFridge().filter(function (x) { return !/waste|consumed/.test(String(x.kind || '') + String(x.status || '')); }).map(function (x) { return { x: x, dd: diffDays(x.expiry) }; }).filter(function (o) { return o.x.expiry && o.dd != null && o.dd <= 1; }).sort(function (a, b) { return a.dd - b.dd; });
      if (soon.length && canNudge('fridge')) {
        var o = soon[0];
        items.push({ key: 'fridge', text: (o.x.expiryEstimated ? '🔎 ' : '⚠️ ') + o.x.name + (o.dd < 0 ? ' ' + Math.abs(o.dd) + '일 지남' : (o.dd === 0 ? ' 오늘까지' : ' 내일까지')) + (o.x.expiryEstimated ? ' (자동 추정 기한 — 실제 날짜 확인)' : ' (소비기한)'), action: 'fridge' });
      }
    } catch (e2) {}
    try {
      var gs = activeGifts().map(function (g) { return { g: g, dd: giftoDday(g) }; }).filter(function (o) { return o.dd != null && o.dd <= 3; }).sort(function (a, b) { return a.dd - b.dd; });
      if (gs.length && canNudge('gift')) { var g0 = gs[0]; items.push({ key: 'gift', text: '🎟️ ' + g0.g.name + ' ' + (g0.dd < 0 ? '기한 지남' : (g0.dd === 0 ? '오늘 마감' : 'D-' + g0.dd)) + ' — 잊지 말고 쓰세요!', action: 'gift' }); }
    } catch (e3) {}
    try {
      var y = addIso(today, -1);
      var ytx = loadTx().filter(function (t) { return t.type === '지출' && !t.fixed && String(t.date || '') === y && Number(t.amount) > 0 && t.nature !== '카드대금정산' && t.nature !== '저축·이체'; });
      if (ytx.length === 0 && loadTx().length > 0) items.push({ key: 'nospend', text: '🥗 어제는 무지출 데이! 고정비 말고 쓴 돈 0원이에요.', action: 'none' });
    } catch (e4) {}
    try { var un = window.WooriGamjaBrain && WooriGamjaBrain.unpaidFixed ? WooriGamjaBrain.unpaidFixed() : []; if (un && un.length && canNudge('fixed')) items.push({ key: 'fixed', text: '🔁 이번 달 아직 안 낸 고정비 ' + un.length + '개 — ' + (un[0].title || un[0].name || ''), action: 'subs' }); } catch (e5) {}
    try {
      if (Number(g('ledger_cycle_start', '1')) === 1 && !g('pjs_payday_offer_done', '')) {
        var sal = loadTx().filter(function (t) { return /(월급|급여)/.test(String(t.title || '') + String(t.category || '')) && t.type === '수입'; })[0];
        if (sal) { var sd = Number(String(sal.date || '').slice(8, 10)) || 0; if (sd >= 2) items.push({ key: 'payday', text: '📅 월급날(' + sd + '일) 기준으로 “내 1달”을 다음 달부터 맞출까요?', action: 'payday', day: sd }); }
      }
    } catch (e6) {}
    try {
      var todayTx = loadTx().filter(function (t) { return String(t.date || '') === today && t.type === '지출'; });
      var gAct = activeGifts();
      for (var gi = 0; gi < gAct.length; gi++) {
        var brand = normKey(String(gAct[gi].name || '').split(' ')[0]);
        if (brand.length >= 2 && todayTx.some(function (t) { return normKey(t.title).indexOf(brand) >= 0; })) {
          items.push({ key: 'giftUse', text: '🎟️ 방금 ‘' + gAct[gi].name + '’ 쓰셨나요? 지갑에서 사용 완료로 바꿀까요?', action: 'giftUse', giftId: gAct[gi].id });
          break;
        }
      }
    } catch (e7) {}
    return items;
  }
  function greeting() {
    var items = greetingItems();
    if (isQuietNow()) items = items.filter(function (i) { return i.key === 'med' || i.key === 'fridge'; }).slice(0, 1);
    return { items: items.slice(0, 2), text: items.slice(0, 2).map(function (i) { return i.text; }).join(' · ') || '' };
  }

  /* ============================================================
   * 17) UI — 큰 글씨, 페이 숨김, 1줄 인사, 검색, 기프티콘 카드, 휴지통
   * ============================================================ */
  var UI_CSS = ''
    + '.pjs-bigfont{ -webkit-text-size-adjust:118%; text-size-adjust:118%; }'
    + 'body.pjs-bigfont .hero-amount{font-size:46px !important;}'
    + 'body.pjs-bigfont .hub-stat .num{font-size:27px !important;}'
    + 'body.pjs-bigfont .hub-hero-title{font-size:24px !important;}'
    + 'body.pjs-bigfont .section-title{font-size:20px !important;}'
    + 'body.pjs-bigfont .btn-soft,body.pjs-bigfont .seg-btn,body.pjs-bigfont .add-btn,body.pjs-bigfont .hub-tab,body.pjs-bigfont .pill-chip{font-size:14.5px !important;}'
    + 'body.pjs-bigfont .section-meta,body.pjs-bigfont .hub-hero-note,body.pjs-bigfont .quiet,body.pjs-bigfont .hint{color:#243832 !important;}'
    + 'body.pjs-bigfont .hub-row,body.pjs-bigfont .fridge-card,body.pjs-bigfont .hub-list{color:#14231E !important;}'
    + '#pjsGreetStrip{margin:0 0 10px;padding:10px 12px;border-radius:14px;background:linear-gradient(180deg,#FFFFFF,#F0F7F3);border:1px solid #CFE4DA;box-shadow:0 2px 0 #DDEBE4;font-size:12.5px;font-weight:800;color:#173029;line-height:1.5;}'
    + '#pjsGreetStrip .pjs-greet-row{display:flex;align-items:center;gap:8px;justify-content:space-between;}'
    + '#pjsGreetStrip .pjs-greet-btn{appearance:none;border:1px solid #BFD9CE;background:linear-gradient(180deg,#FFFFFF,#E7F4EF);border-radius:11px;padding:8px 10px;font-family:inherit;font-size:12px;font-weight:800;color:#173029;box-shadow:0 2px 0 #CFE0D8;cursor:pointer;white-space:nowrap;}'
    + '#pjsGreetStrip .pjs-greet-btn:active{transform:translateY(1px);box-shadow:0 0 0 transparent;}'
    + '.pjs-gfc-card{margin-top:12px;padding:12px 14px;border-radius:16px;background:#fff;border:1px solid #E4EDE8;box-shadow:0 4px 14px rgb(0 0 0 / .04);}'
    + '.pjs-gfc-card .pjs-gfc-head{display:flex;justify-content:space-between;align-items:center;font-size:14px;font-weight:900;color:#173029;}'
    + '.pjs-gfc-item{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:8px 0;border-top:1px dashed #E4EDE8;font-size:12.5px;font-weight:700;color:#243832;}'
    + '.pjs-gfc-item .pjs-gfc-dday{padding:3px 8px;border-radius:999px;font-size:11px;font-weight:800;background:#FFF1D6;color:#7A4B00;white-space:nowrap;}'
    + '.pjs-gfc-item.pjs-urgent .pjs-gfc-dday{background:#FFE1E1;color:#8A1F1F;}'
    + '.pjs-est-badge{display:inline-block;margin-left:4px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:800;background:#E7F1FF;color:#1F4E8A;vertical-align:middle;}'
    + '.pjs-search-box{width:100%;box-sizing:border-box;height:44px;border-radius:12px;border:1px solid #CFE4DA;padding:0 12px;font-family:inherit;font-size:14px;font-weight:700;margin:6px 0 8px;}'
    + '.pjs-search-res{display:flex;flex-direction:column;gap:4px;max-height:180px;overflow:auto;margin-bottom:10px;}'
    + '.pjs-search-item{text-align:left;appearance:none;border:1px solid #E4EDE8;background:#F8FBF9;border-radius:10px;padding:8px 10px;font-family:inherit;font-size:12px;font-weight:700;color:#173029;cursor:pointer;}'
    + '.pjs-all-top-btn{width:100%;height:42px;border-radius:12px;border:1px solid var(--btn-edge,#CFE0D8);background:linear-gradient(180deg,#FFFFFF,#EEF6F2);font-family:inherit;font-size:13px;font-weight:800;color:#173029;box-shadow:0 2px 0 #CFE0D8;cursor:pointer;margin:0 0 8px;}'
    + '.pjs-trash-item{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-top:1px dashed #E4EDE8;font-size:12px;font-weight:700;}';

  function injectStyle() { if (document.getElementById('pjsPlusStyle')) return; var s = document.createElement('style'); s.id = 'pjsPlusStyle'; s.textContent = UI_CSS; document.head.appendChild(s); }
  function applyBigFont() {
    var on = g(K_BIGFONT, '0') === '1';
    document.body.classList.toggle('pjs-bigfont', on);
    var btn = document.getElementById('pjsBigFontBtn'); if (btn) { btn.textContent = on ? '👓 큰 글씨 끄기 (원래대로)' : '👓 큰 글씨로 보기'; btn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  }
  function applyPayVisibility() {
    var off = g('pay_manage_off_v1', '0') === '1';
    var list = document.getElementById('payWalletList'); var card = (list ? list.closest('.card') : null) || document.getElementById('payWalletCard');
    if (card) card.style.display = off ? 'none' : '';
    // 페이 머니 관련 요약·추가 버튼도 함께 숨김 (창 자체 숨김)
    var el = document.getElementById('addPayWalletBtn'); if (el) el.style.display = off ? 'none' : '';
    var btn = document.getElementById('pjsPayToggleBtn'); if (btn) btn.textContent = off ? '💳 페이 관리 켜기' : '💳 페이 관리 끄기';
  }
  function renderGreeting() {
    var host = document.getElementById('hubLedger'); if (!host) return;
    var old = document.getElementById('pjsGreetStrip'); if (old) old.parentNode.removeChild(old);
    if (g('pjs_greet_off_v1', '0') === '1') return;
    var gr = greeting(); if (!gr.items.length) return;
    var div = document.createElement('div'); div.id = 'pjsGreetStrip'; div.setAttribute('role', 'status');
    var main = gr.items.map(function (it) { return esc(it.text); }).join('<br>');
    var btns = '';
    gr.items.forEach(function (it) {
      if (it.action === 'med') btns += '<button type="button" class="pjs-greet-btn" data-pjs-greet="med">💊 다 먹었어요</button>';
      else if (it.action === 'fridge') btns += '<button type="button" class="pjs-greet-btn" data-pjs-greet="fridge">🧊 확인</button>';
      else if (it.action === 'gift') btns += '<button type="button" class="pjs-greet-btn" data-pjs-greet="gift">🎟️ 쓰기</button>';
      else if (it.action === 'giftUse') btns += '<button type="button" class="pjs-greet-btn" data-pjs-greet="giftUse" data-gift-id="' + esc(it.giftId) + '">✅ 사용 완료</button>';
      else if (it.action === 'payday') btns += '<button type="button" class="pjs-greet-btn" data-pjs-greet="payday" data-day="' + esc(it.day) + '">📅 월급날 기준으로</button><button type="button" class="pjs-greet-btn" data-pjs-greet="paydayNo">1일 유지</button>';
      else if (it.action === 'subs') btns += '<button type="button" class="pjs-greet-btn" data-pjs-greet="subs">🔁 보기</button>';
    });
    btns += '<button type="button" class="pjs-greet-btn" data-pjs-greet="dismiss" aria-label="오늘 하루 안 보기">✕</button>';
    div.innerHTML = '<div class="pjs-greet-row"><div style="flex:1;min-width:0;">🐱 오늘 딱 1줄<br>' + main + '</div><div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;max-width:52%;">' + btns + '</div></div>';
    var anchor = host.querySelector('.gamja-today-strip') || host.firstElementChild;
    host.insertBefore(div, anchor ? anchor.nextSibling : host.firstChild);
    div.querySelectorAll('[data-pjs-greet]').forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-pjs-greet');
        try {
          if (k === 'dismiss') { ss('pjs_greet_off_v1', '1'); div.parentNode && div.parentNode.removeChild(div); return; }
          if (k === 'med') { var m = loadMed().filter(function (x) { return !(gj('med_log_' + todayIso(), {}) || {})[x.id || x.name]; })[0]; if (m) { var r = plusExecute({ op: 'med-take', id: m.id, name: m.name }); try { WooriAppHooks.toast(r.title); } catch (e) {} } }
          if (k === 'fridge') { try { WooriAppHooks.switchHub('fridge'); } catch (e) {} }
          if (k === 'gift') { try { WooriAppHooks.switchHub('ledger'); var c = document.querySelector('.pjs-gfc-card'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); } catch (e) {} }
          if (k === 'giftUse') { var gid = b.getAttribute('data-gift-id'); var gs = loadGifts(); var gg = gs.filter(function (x) { return x.id === gid; })[0]; if (gg) { gg.status = 'used'; gg.usedAt = todayIso(); saveGifts(gs); try { WooriAppHooks.toast('🎟️ ‘' + gg.name + '’ 사용 완료'); } catch (e) {} } }
          if (k === 'payday') { var day = Number(b.getAttribute('data-day')) || 25; ss('ledger_cycle_start', String(day)); ss('pjs_payday_offer_done', '1'); try { WooriAppHooks.reloadAll(); WooriAppHooks.toast('📅 다음 달부터 ' + day + '일 시작 기준으로 계산해요'); } catch (e) {} }
          if (k === 'paydayNo') { ss('pjs_payday_offer_done', '1'); }
          if (k === 'subs') { try { WooriAppHooks.switchHub('subs'); } catch (e) {} }
          if (k !== 'fridge' && k !== 'gift' && k !== 'subs') { try { WooriAppHooks.reloadAll(); } catch (e) {} }
          if (k !== 'fridge' && k !== 'gift' && k !== 'subs') renderGreeting();
        } catch (eG) {}
      };
    });
  }
  function renderGifticonCard() {
    var host = document.getElementById('hubLedger'); if (!host) return;
    var old = document.getElementById('pjsGfcCard'); if (old) old.parentNode.removeChild(old);
    var gifts = activeGifts(); if (!gifts.length) return;
    gifts.sort(function (a, b) { var da = giftoDday(a), db = giftoDday(b); return (da == null ? 9999 : da) - (db == null ? 9999 : db); });
    var div = document.createElement('div'); div.id = 'pjsGfcCard'; div.className = 'pjs-gfc-card';
    var rows = gifts.slice(0, 6).map(function (gft) {
      var dd = giftoDday(gft); var cls = (dd != null && dd <= 3) ? ' pjs-urgent' : '';
      return '<div class="pjs-gfc-item' + cls + '"><span>🎟️ ' + esc(gft.name) + ' · ' + won(gft.face || gft.paid || 0) + (gft.expiry ? ' · ' + esc(gft.expiry) : '') + '</span><span class="pjs-gfc-dday">' + (dd == null ? '기한 미입력' : (dd < 0 ? Math.abs(dd) + '일 지남' : (dd === 0 ? '오늘 마감' : 'D-' + dd))) + '</span></div>';
    }).join('');
    div.innerHTML = '<div class="pjs-gfc-head"><span>🎟️ 기프티콘·쿠폰 ' + gifts.length + '개</span><button type="button" class="pjs-greet-btn" id="pjsGfcAddBtn">+ 추가</button></div>' + rows;
    host.appendChild(div);
    var ab = div.querySelector('#pjsGfcAddBtn');
    if (ab) ab.onclick = function () {
      try {
        var nm = window.prompt('어떤 기프티콘인가요? (예: 스타벅스 아메리카노)'); if (!nm) return;
        var ex = window.prompt('사용기한 (예: 1월 5일) — 모르면 비워두세요', ''); if (ex === null) ex = '';
        var am = window.prompt('금액 (예: 4,500) — 모르면 0', '0'); if (am === null) am = '0';
        var r = plusExecute({ op: 'gifticon-add', name: nm, face: Number(String(am).replace(/[^0-9]/g, '')) || 0, paid: 0, expiry: parseDateTextLoose(ex), text: nm + ' ' + ex + ' ' + am + '원' });
        try { WooriAppHooks.toast(r.title); } catch (e) {}
        reloadApp(); renderGifticonCard(); renderGreeting();
      } catch (e) {}
    };
  }
  function enhanceFridgeBadges() {
    try {
      var list = document.getElementById('fridgeList'); if (!list) return;
      list.querySelectorAll('[data-fridge-id], .fridge-card, [onclick]').forEach(function (el) {
        if (el.id === 'pjsGfcCard') return;
        var id = el.getAttribute('data-fridge-id') || el.getAttribute('data-id') || '';
        if (!id) { var on = el.getAttribute('onclick') || ''; var m = /custom_([A-Za-z0-9_-]+)/.exec(on); if (m) id = m[1]; }
        if (!id) { var oc = el.getAttribute('onclick') || ''; var m2 = /(?:toggleFridgeItem|openEditFridge|fridgeCard)[^'"]*['"]([A-Za-z0-9_-]+)['"]/.exec(oc); if (m2) id = m2[1]; }
        var it = id ? gj('custom_' + id, null) : null; if (!it || !it.expiryEstimated) return;
        if (el.querySelector('.pjs-est-badge')) return;
        var host = el.querySelector('.fridge-name, .name, strong') || el;
        var b = document.createElement('span'); b.className = 'pjs-est-badge'; b.textContent = '자동 추정'; host.appendChild(b);
      });
    } catch (e) {}
  }
  function injectAllMenuExtras() {
    var modal = document.getElementById('hubAllMenuBackdrop'); if (!modal) return;
    var sheet = modal.querySelector('.sheet') || modal.firstElementChild; if (!sheet) return;
    if (!document.getElementById('pjsGlobalSearch')) {
      var box = document.createElement('div'); box.id = 'pjsSearchWrap'; box.style.cssText = 'margin:2px 0 6px;';
      box.innerHTML = '<input id="pjsGlobalSearch" class="pjs-search-box" type="search" placeholder="🔎 전 탭 통합 검색 — 우유, 치킨, 보험, 기프티콘…" autocomplete="off"><div id="pjsGlobalSearchRes" class="pjs-search-res" style="display:none;"></div>';
      var title = sheet.querySelector('h3') || sheet.firstElementChild;
      if (title && title.nextSibling) sheet.insertBefore(box, title.nextSibling); else sheet.insertBefore(box, sheet.firstChild);
      var inp = box.querySelector('#pjsGlobalSearch'); var res = box.querySelector('#pjsGlobalSearchRes');
      inp.addEventListener('input', function () {
        var q = String(inp.value || '').trim(); if (!q) { res.style.display = 'none'; res.innerHTML = ''; return; }
        var r = searchAll(q); res.style.display = 'flex';
        res.innerHTML = r.lines.length ? r.lines.map(function (t, i) { return '<button type="button" class="pjs-search-item" data-pjs-tab="' + esc((r.tabs || [])[i] || 'ledger') + '">' + esc(t) + '</button>'; }).join('') : '<div style="font-size:12px;color:#5A6E66;font-weight:700;">검색 결과가 없어요</div>';
        res.querySelectorAll('.pjs-search-item').forEach(function (b) { b.onclick = function () { var tb = b.getAttribute('data-pjs-tab'); try { modal.classList.remove('open'); WooriAppHooks.switchHub(tb || 'ledger'); } catch (e) {} }; });
      });
    }
    if (!document.getElementById('pjsBigFontBtn')) {
      var top = document.createElement('div'); top.style.cssText = 'display:flex;gap:6px;margin:0 0 8px;';
      top.innerHTML = '<button type="button" class="pjs-all-top-btn" id="pjsBigFontBtn" aria-pressed="false">👓 큰 글씨로 보기</button><button type="button" class="pjs-all-top-btn" id="pjsPayToggleBtn" style="flex:0 0 42%;">💳 페이 관리 끄기</button>';
      var first = sheet.querySelector('#pjsSearchWrap') || sheet.querySelector('h3');
      sheet.insertBefore(top, first);
      top.querySelector('#pjsBigFontBtn').onclick = function () { plusExecute({ op: 'bigfont', on: g(K_BIGFONT, '0') !== '1' }); try { WooriAppHooks.toast(g(K_BIGFONT, '0') === '1' ? '👓 큰 글씨 모드' : '👓 기본 글씨'); } catch (e) {} };
      top.querySelector('#pjsPayToggleBtn').onclick = function () { plusExecute({ op: 'pay-toggle', on: g('pay_manage_off_v1', '0') === '1' }); };
      applyBigFont(); applyPayVisibility();
    }
    if (!document.getElementById('pjsTrashBox')) {
      var tb = document.createElement('div'); tb.id = 'pjsTrashBox'; tb.style.cssText = 'margin-top:10px;padding:10px 12px;border-radius:12px;background:var(--fill,#F5F8F6);font-size:12px;font-weight:800;color:#173029;';
      var tr = loadTrash().filter(function (x) { return Date.now() - (x.at || 0) <= 7 * 86400000; });
      tb.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;"><span>🧺 안심 휴지통 (7일 보관 · ' + tr.length + '건)</span><button type="button" class="pjs-greet-btn" id="pjsTrashRestoreBtn"' + (tr.length ? '' : ' disabled style="opacity:.5;"') + '>가장 최근 거 복구</button></div>' + (tr.length ? '<div style="margin-top:6px;font-size:11.5px;font-weight:700;color:#3A4E47;">' + tr.slice(-3).reverse().map(function (x) { return '· ' + esc(x.label || ''); }).join('<br>') + '</div>' : '');
      var backup = document.getElementById('backupSettingBox');
      if (backup && backup.parentNode) backup.parentNode.insertBefore(tb, backup.nextSibling); else sheet.appendChild(tb);
      var rb = tb.querySelector('#pjsTrashRestoreBtn'); if (rb) rb.onclick = function () { var r = plusExecute({ op: 'trash-restore' }); try { WooriAppHooks.toast(r.title); } catch (e) {} reloadApp(); injectAllMenuExtras(); };
    }
  }

  /* ============================================================
   * 12) 가계부 상단 남은 변동 금액 요약 · 내역 접힘 · 달력 상세 · 시즌 배지
   * ============================================================ */
  function _num(txt) { var m = String(txt || '').replace(/[^0-9.\-]/g, ''); var v = Number(m); return isFinite(v) ? v : 0; }
  function renderGoalLine() {
    var host = document.getElementById('hubLedger'); if (!host) return;
    var row = document.getElementById('heroMainRow'); if (!row || !row.parentNode) return;
    var gl = document.getElementById('pjsGoalLine');
    if (!gl) { gl = document.createElement('div'); gl.id = 'pjsGoalLine'; row.parentNode.insertBefore(gl, row); }
    var totalGoal = _num(localStorage.getItem('plan_total') || '0');
    var budgetTxt = (document.getElementById('budgetStatusText') || {}).textContent || '';
    var bm = /변동\s*예산\s*([\d,]+)\s*원/.exec(budgetTxt);
    var varBudget = bm ? _num(bm[1]) : 0;
    var remTxt = (document.getElementById('totalAmount') || {}).textContent || '0';
    var remain = _num(remTxt);
    var labelTxt = (document.getElementById('heroLabel') || {}).textContent || '';
    if (/초과/.test(labelTxt) && remain > 0) remain = -remain;
    if (!totalGoal) totalGoal = varBudget;
    var spent = varBudget > 0 ? Math.max(0, varBudget - remain) : 0;
    if (varBudget <= 0 && spent === 0) {
      var fixedTxt = (document.getElementById('heroFixedNote') || {}).textContent || '';
      var fm = /변동\s*소비\s*([\d,]+)\s*원/.exec(fixedTxt); if (fm) spent = _num(fm[1]);
    }
    var pct = varBudget > 0 ? Math.min(100, Math.max(0, Math.round(spent / varBudget * 100))) : 0;
    gl.className = remain < 0 ? 'over' : '';
    // 🧹 중복 요약 제거: 목표 요약(pjsGoalLine)이 보이면 기존 큰 금액 영역·옛 게이지는 숨긴다 (단일 요약)
    try {
      var hmr = document.getElementById('heroMainRow'); var hbb = document.getElementById('heroBudgetBox');
      var showDuo = !(totalGoal > 0);
      if (hmr) hmr.style.display = showDuo ? '' : 'none';
      if (hbb && varBudget > 0) hbb.style.display = showDuo ? '' : 'none';
    } catch (eGoalDup) {}
    var monthM = /(\d{1,2})\s*월/.exec((document.getElementById('monthLabel') || {}).textContent || '');
    var monthTxt = monthM ? monthM[1] + '월' : '이번 달';
    var fixedPart = Math.max(0, totalGoal - varBudget);
    var over = remain < 0;
    gl.className = over ? 'over' : '';
    gl.innerHTML =
      '<div class="pjs-sum-top"><span class="pjs-sum-lbl">' + monthTxt + ' 남은 변동 금액</span>'
      + '<strong class="pjs-sum-val">' + (over ? '-' : '') + fmt(Math.abs(remain)) + '원</strong></div>'
      + '<div class="pjs-gl-gauge"><i style="width:' + pct + '%;background:' + (over ? '#DC2626' : (pct >= 80 ? '#D97706' : '#2E9E7A')) + ';"></i></div>'
      + '<div class="pjs-sum-sub">목표 <b>' + fmt(totalGoal) + '원</b> (고정 ' + fmt(fixedPart) + ' · 변동 ' + fmt(spent) + '/' + fmt(varBudget) + ' · ' + pct + '%)</div>';
  }
  function enhanceTxList() {
    var g = document.getElementById('txGroups'); if (!g) return;
    var oldBtn = document.getElementById('pjsTxToggleBtn');
    // 🧹 기본 상태(목록 숨김)·검색 결과에서는 접기·펼치기 버튼을 두지 않는다
    if (g.hidden || g.style.display === 'none') { if (oldBtn) oldBtn.style.display = 'none'; return; }
    var items = Array.prototype.slice.call(g.querySelectorAll('.tx-item'));
    var searching = !!(document.getElementById('ledgerSearchSummary') && !document.getElementById('ledgerSearchSummary').hidden);
    if (searching) {
      if (oldBtn) oldBtn.style.display = 'none';
      Array.prototype.forEach.call(g.querySelectorAll('.tx-item'), function (it) { it.style.display = ''; });
      Array.prototype.forEach.call(g.querySelectorAll('.tx-date-card'), function (card) { card.style.display = ''; });
      return;
    }
    if (items.length <= 5) { if (oldBtn) oldBtn.style.display = 'none'; return; }
    var expanded = sessionStorage.getItem('pjsTxExpanded') === '1';
    var shown = 0;
    Array.prototype.forEach.call(g.querySelectorAll('.tx-date-card'), function (card) {
      var vis = 0;
      Array.prototype.forEach.call(card.querySelectorAll('.tx-item'), function (it) {
        if (expanded || shown < 5) { it.style.display = ''; shown++; vis++; } else { it.style.display = 'none'; }
      });
      card.style.display = (expanded || vis > 0) ? '' : 'none';
    });
    if (!oldBtn) { oldBtn = document.createElement('button'); oldBtn.type = 'button'; oldBtn.id = 'pjsTxToggleBtn'; g.parentNode.appendChild(oldBtn); }
    oldBtn.style.display = '';
    oldBtn.textContent = expanded ? '▲ 최근 5건만 보기 (접기)' : '▼ 전체 내역 펼치기 (' + items.length + '건)';
    oldBtn.onclick = function () { sessionStorage.setItem('pjsTxExpanded', expanded ? '0' : '1'); enhanceTxList(); };
  }
  /* 🗑️ 달력 일자 내역 인라인 2단계 삭제 — 1탭: 버튼이 빨간 [한 번 더 누르면 삭제](3.5초 뒤 원복), 2탭: 수정창 없이 즉시 삭제 + 실행 취소 토스트 + 전 탭 동기화 */
  function _findTxRecordById(id) {
    if (!id) return null;
    var keys = ['tx_' + id, id];
    for (var i = 0; i < keys.length; i++) {
      var raw = LS.getItem(keys[i]);
      if (raw) { try { var o = JSON.parse(raw); if (o && (o.id === id || keys[i] === 'tx_' + id)) return { key: keys[i], obj: o }; } catch (e) {} }
    }
    return null;
  }
  function inlineDeleteCalendarTx(item, db) {
    var id = item.getAttribute('data-tx-id') || '';
    var hit = _findTxRecordById(id);
    if (!hit) { try { WooriAppHooks.toast('삭제할 기록을 찾지 못했어요'); } catch (e0) {} return; }
    if (!db.classList.contains('confirming')) {
      db.classList.add('confirming'); db.textContent = '한 번 더 누르면 삭제';
      if (db._confirmTimer) clearTimeout(db._confirmTimer);
      db._confirmTimer = setTimeout(function () { try { db.classList.remove('confirming'); db.textContent = '🗑️ 삭제'; } catch (e1) {} }, 3500);
      return;
    }
    if (db._confirmTimer) clearTimeout(db._confirmTimer);
    var tx = hit.obj, key = hit.key;
    var before = snapNow();
    var raw = LS.getItem(key);
    try { var tr = loadTrash(); tr.push({ key: key, value: raw, at: Date.now(), label: tx.title || '지출', reason: 'delete' }); saveTrash(tr.slice(-100)); } catch (e2) {}
    try {
      if (tx.instGroup) { readPrefix('tx_').forEach(function (e) { if (e.obj && e.obj.instGroup === tx.instGroup) LS.removeItem(e.key); }); }
      else LS.removeItem(key);
    } catch (e3) {}
    try { if (window.WooriReceipts && typeof WooriReceipts.keyOf === 'function') { var rk = WooriReceipts.keyOf(tx); if (rk && rk.indexOf('g_') !== 0) WooriReceipts.remove(rk); } } catch (e4) {}
    try { if (window.WooriTxUtil && typeof WooriTxUtil.clearLastSaved === 'function') WooriTxUtil.clearLastSaved(); } catch (e5) {}
    finishUndo(before, '‘' + (tx.title || '지출') + '’ 삭제', { byGamja: true, kind: 'delete' });
    reloadApp();
    var msg = '🗑️ ‘' + (tx.title || '지출') + '’ ' + won(tx.amount || 0) + ' 기록을 삭제했어요';
    var undoFn = function () {
      try { if (window.WooriGamjaBrain && WooriGamjaBrain.undoLast) WooriGamjaBrain.undoLast(); } catch (eU) {}
      try { var tr2 = loadTrash(); if (tr2.length && tr2[tr2.length - 1].key === key) { tr2.pop(); saveTrash(tr2); } } catch (eT) {}
      reloadApp();
      try { WooriAppHooks.toast('↩️ ‘' + (tx.title || '지출') + '’ 기록을 되돌렸어요'); } catch (eT2) {}
    };
    try {
      if (window.WooriAppHooks && typeof WooriAppHooks.undoToast === 'function') WooriAppHooks.undoToast(msg, undoFn, 7000, '↩️ 돌리기');
      else if (window.WooriAppHooks && WooriAppHooks.toast) WooriAppHooks.toast(msg);
    } catch (e6) {}
  }
  function enhanceCalDetail() {
    var box = document.getElementById('calSelectedBox'); if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('.cat-detail-item'), function (item) {
      if (item.querySelector('.cal-day-actions')) return;
      var act = document.createElement('div'); act.className = 'cal-day-actions';
      var eb = document.createElement('button'); eb.type = 'button'; eb.className = 'cal-day-btn'; eb.textContent = '✏️ 수정';
      var db = document.createElement('button'); db.type = 'button'; db.className = 'cal-day-btn del'; db.textContent = '🗑️ 삭제';
      eb.onclick = function (e) { e.stopPropagation(); item.click(); };
      db.onclick = function (e) { e.stopPropagation(); inlineDeleteCalendarTx(item, db); };
      act.append(eb, db); item.appendChild(act);
    });
  }
  function applySeasonBadge() {
    try {
      var wrap = document.getElementById('pjsFabWrap');
      // 🎃 v2.0.8 — 앱 안 플로팅 감자집사 1시 방향 공휴일·시즌 미니 배지 제거(평소 깔끔한 감자집사만 표시).
      //   ※ 안드로이드 바탕화면 앱 아이콘 공휴일 자동 변경(DynamicIconPlugin·PocketIconState)은 그대로 유지된다!
      var badge = document.getElementById('pjsFabSeasonBadge');
      if (badge) { badge.style.display = 'none'; badge.textContent = ''; }
      if (wrap) wrap.classList.remove('pjs-season');
    } catch (e) {}
  }
  var _uiRaf = null;
  function refreshPlusUI() {
    if (_uiRaf) return;
    _uiRaf = requestAnimationFrame(function () {
      _uiRaf = null;
      try { renderGoalLine(); } catch (e1) {}
      try { applyPayVisibility(); } catch (ePayV) {}
      try { enhanceTxList(); } catch (e2) {}
      try { enhanceCalDetail(); } catch (e3) {}
      try { applySeasonBadge(); } catch (e4) {}
      try { applyPinnedOrder(); } catch (e5p) {}
    });
  }
  function initPlusObserver() {
    try {
      var host = document.getElementById('hubLedger'); if (!host) return;
      var mo = new MutationObserver(function () { refreshPlusUI(); });
      mo.observe(host, { childList: true, subtree: true });
      refreshPlusUI();
    } catch (e) {}
  }

  /* 🔋 localStorage 변경번호(__pjs_rev) — 2.5초마다 전체 JSON을 다시 읽지 않고 '바뀌었을 때만' UI 갱신 */
  function installStorageRev() {
    if (window.__pjsRevInstalled) return; window.__pjsRevInstalled = true;
    try {
      var origSet = Storage.prototype.setItem, origRem = Storage.prototype.removeItem, origClr = Storage.prototype.clear;
      var rev = Number(g('__pjs_rev', '0')) || 0;
      var bump = function () { rev++; try { origSet.call(window.localStorage, '__pjs_rev', String(rev)); } catch (e) {} };
      Storage.prototype.setItem = function (k, v) {
        var r = origSet.apply(this, arguments);
        try { if (this === window.localStorage && k !== '__pjs_rev' && String(k).indexOf('__sync_') !== 0) bump(); } catch (e) {}
        return r;
      };
      Storage.prototype.removeItem = function (k) { var r = origRem.apply(this, arguments); try { if (this === window.localStorage) bump(); } catch (e) {} return r; };
      Storage.prototype.clear = function () { var r = origClr.apply(this, arguments); try { if (this === window.localStorage) bump(); } catch (e) {} return r; };
    } catch (e0) {}
  }

  function initUI() {
    try { injectStyle(); applyBigFont(); applyPayVisibility(); } catch (e1) {}
    var host = document.getElementById('hubLedger');
    if (host) {
      try { renderGreeting(); renderGifticonCard(); } catch (e2) {}
      try {
        var mo = new MutationObserver(function () { try { enhanceFridgeBadges(); } catch (eM) {} });
        var fl = document.getElementById('fridgeList'); if (fl) mo.observe(fl, { childList: true, subtree: true });
      } catch (e3) {}
      try {
        var modal = document.getElementById('hubAllMenuBackdrop');
        if (modal) { var mo2 = new MutationObserver(function () { if (modal.classList.contains('open')) { try { injectAllMenuExtras(); } catch (eI) {} } }); mo2.observe(modal, { attributes: true, attributeFilter: ['class', 'style'] }); }
        injectAllMenuExtras();
      } catch (e4) {}
      // 🔋 2026-12-30 배터리 절약 — 2.5초 통째 JSON 파싱 제거: localStorage 쓰기마다 바뀌는 가벼운 변경번호(__pjs_rev)+항목 수만 비교
      try { installStorageRev(); } catch (eRv) {}
      var lastSig = '';
      var plusTick = function () {
        try {
          if (document.visibilityState === 'hidden') return;      // 백그라운드에서는 아예 멈춘다
          var sig = LS.length + '|' + g('__pjs_rev', '0');
          if (sig !== lastSig) { lastSig = sig; renderGreeting(); renderGifticonCard(); applyBigFont(); applyPayVisibility(); refreshPlusUI(); }
        } catch (e5) {}
      };
      setInterval(plusTick, 3000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) plusTick(); });
    }
    try { lightStartInit(); } catch (e6) {}
    try { initPlusObserver(); } catch (e7) {}
    try { applySeasonBadge(); } catch (e8) {}
    try { setTimeout(function () { var n = runAutoSavings(); if (n > 0) { try { if (window.WooriAppHooks && WooriAppHooks.toast) WooriAppHooks.toast('💾 적금 납입 ' + n + '회차를 자동 기록했어요'); } catch (eT) {} } }, 1200); } catch (e9) {}
    try { window.addEventListener('focus', function () { try { runAutoSavings(); refreshPlusUI(); } catch (eF) {} }); document.addEventListener('visibilitychange', function () { if (!document.hidden) { try { runAutoSavings(); refreshPlusUI(); } catch (eV) {} } }); } catch (e10) {}
  }
  function lightStartInit() {
    if (g('pjs_started_v1', '')) return;
    var hasData = loadTx().length > 0 || g('budget_onboarding_done', '') !== '' || g('hub_tab_hidden', '') !== '';
    if (hasData) { ss('pjs_started_v1', '1'); return; }
    var all = ['pantry', 'gamja', 'subs', 'events', 'car', 'home', 'asset', 'ins', 'tax'];
    ss('hub_tab_hidden', JSON.stringify(all));
    ss('pjs_started_v1', '1');
    try { if (window.WooriAppHooks && WooriAppHooks.reloadAll) WooriAppHooks.reloadAll(); } catch (e) {}
  }

  /* ============================================================
   * 18) 내보내기 + 자동 설치
   * ============================================================ */
  window.WooriGamjaPlus = {
    version: '1.0.0',
    preNormalize: preNormalize,
    fixJamoSplit: fixJamoSplit,
    fixHangulKeyMistake: fixHangulKeyMistake,
    koFromQwertyWord: koFromQwertyWord,
    generalTypoFix: generalTypoFix,
    jamoEditDist: jamoEditDist,
    decomposeJamo: decomposeJamo,
    parseRelDate: parseRelDate,
    enrichActions: enrichActions,
    enrichOcrResult: enrichOcrResult,
    parsePhotoHints: parsePhotoHints,
    mergePhotoHints: mergePhotoHints,
    expiryNotice: expiryNotice,
    findUnlinkedMartTx: findUnlinkedMartTx,
    classifyNature: classifyNature,
    greeting: greeting,
    greetingItems: greetingItems,
    reasonBudgetNow: reasonBudgetNow,
    reasonOverspendIntent: reasonOverspendIntent,
    reasonCanIBuyIntent: reasonCanIBuyIntent,
    isQuietNow: isQuietNow,
    canNudge: canNudge,
    missNudge: missNudge,
    wakeNudge: wakeNudge,
    searchAll: searchAll,
    activeGifts: activeGifts,
    loadTrash: loadTrash,
    preInterpret: preInterpret,
    followupIntent: followupIntent,
    execFollowup: execFollowup,
    plusExecute: plusExecute,
    usageHelpIntent: usageHelpIntent,
    periodSummaryIntent: periodSummaryIntent,
    USAGE_HELP_TOPICS: USAGE_HELP_TOPICS,
    parseWonLoose: parseWonLoose,
    parseKoNum: parseKoNum,
    applyBigFont: applyBigFont,
    applyPayVisibility: applyPayVisibility,
    renderGreeting: renderGreeting,
    renderGifticonCard: renderGifticonCard,
    injectAllMenuExtras: injectAllMenuExtras,
    lightStartInit: lightStartInit,
    parsePayslipHtml: parsePayslipHtml,
    parsePayslip: parsePayslipHtml,
    applyPayslip: applyPayslip,
    payslipPreviewLines: payslipPreviewLines,
    payslipMonthExists: payslipMonthExists,
    payslipMonthlySummary: payslipMonthlySummary,
    payslipMonthsOfYear: payslipMonthsOfYear,
    payslipMonthOf: payslipMonthOf,
    PAYSLIP_MONTHS_KEY: PAYSLIP_MONTHS_KEY,
    runAutoSavings: runAutoSavings,
    installStorageRev: installStorageRev,
    accountBulkIntent: accountBulkIntent,
    cardLinkIntent: cardLinkIntent,
    twinCategoryOf: twinCategoryOf,
    applyPayslipFields: applyPayslip,
    afterApply: afterApply,
    renderGoalLine: renderGoalLine,
    enhanceTxList: enhanceTxList,
    enhanceCalDetail: enhanceCalDetail,
    applySeasonBadge: applySeasonBadge,
    mixedUiIntent: mixedUiIntent,
    execMixedUi: execMixedUi,
    listSplitIntent: listSplitIntent,
    splitTokensOf: splitTokensOf,
    wholeKnownName: wholeKnownName,
    applyPinnedOrder: applyPinnedOrder,
    refreshPlusUI: refreshPlusUI,
    findAcctByName: findAcctByName,
    linkedAccountOfCard: linkedAccountOfCard,
    _setBigFontForTest: function (on) { plusExecute({ op: 'bigfont', on: !!on }); }
  };
  installWrappers();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initUI);
  else initUI();
})();
