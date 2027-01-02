/* ============================================================
 * 포켓집사 — 🔔 상단 알림 자동 기입 · 문자/카톡 [공유] · 붙여넣기 결제 기록
 * ------------------------------------------------------------
 * - (원준·은희 전용판) 안드로이드 알림 접근(NotificationListenerService)을 이용자가 직접 허용하면
 *   상단에 뜰  섬섬여수페이 · 삼성월렛 · 우리WON뱅킹 · 카드/페이 / 문자·카톡 결제 알림을
 *   앱이 열릴 때 읽어 가계부에 자동 기입한다.
 * - [공유] → 포켓집사 텍스트와 붙여넣기는 알림 접근 없이도 동작한다 (10초 확인 팝업 / 붙여넣기 미리보기).
 * - AI 비용 0원 로컬 파서(무료 OCR 규칙 재활용) — 🧠 학습 규칙(WooriAILearningRules)을
 *   기본 키워드보다 먼저 조회해 AI 호출 없이 카테고리·결제수단을 그대로 적용한다.
 * - 같은 날짜·같은 금액·같은 가맹점(주/㈜ 정규화 후 포함 관계)이 10분 안에 여러 경로로
 *   들어오면(예: 삼성월렛 + 우리WON뱅킹 출금이 동시에) 1건만 기록한다.
 * - 결제 취소 알림은 지출로 기입하지 않고 건너뛴다.
 * - 알림·공유·붙여넣기 문구는 외부 서버로 전송하지 않는다. 모든 인식은 기기 안에서만 처리.
 * - READ_SMS(문자함 직접 읽기) 권한도 사용하지 않는다.
 * ============================================================ */
(function () {
  'use strict';

  var AUTO_KEY = 'notif_auto_enabled';
  var SEEN_KEY = 'notif_ledger_seen_v1';
  var DEDUPE_WINDOW_MS = 10 * 60 * 1000; // 10분 안의 같은 문구/같은 금액+가맹점 중복 방지
  var POLL_MS = 2500;
  // 🔔 알림 자동 기입 방식 · 대기함 · 최근 자동 기입 (기기별 상태 — 가구 동기화 제외)
  var MODE_KEY = 'notif_auto_mode_v1';          // 'auto'(기본 · 바로 자동 기입) | 'confirm'(확인 후 기입 · 대기함)
  var PENDING_KEY = 'notif_pending_review_v1';  // 확인 후 기입 대기함
  var RECENT_KEY = 'notif_recent_auto_v1';      // 바로 자동 기입된 최근 알림 (1탭 차단용)
  var BILLING_KEY = 'card_billing_upcoming_v1'; // 🧾 카드 결제예정·청구 안내로 본 '다음 달 카드값 예정' (가계부 지출과 분리)
  // 🏠 전용판(personal)에서만 상단 알림 자동 읽기(NotificationListenerService) UI·큐를 쓴다. 스토어판(main)은 [공유]·붙여넣기만.
  function isPersonalEdition() {
    try { var c = window.APP_CONFIG || {}; return c.EDITION === 'personal' || c.AI_UNLIMITED === true; } catch (e) { return false; }
  }

  /* ------------------------------------------------------------
   * 0-b. 🚫 피클(Pickle) 앱 알림 · 일반 채팅·설명 문장 오인식 차단 (2026-12-26)
   *   · 피클 앱(패키지/앱 이름에 pickle·피클)이 띄운 알림은 채팅·안내 알림이므로 결제로 보지 않는다.
   *   · "넣으시면", "하시면", "알려", "기억해", "해 줘" 같은 대화/설명 말투거나
   *     결제 문구 없이 간 길 설명문이면 아무리 금액이 보여도 결제 알림으로 자동 기입하지 않는다.
   *   (PaymentNotificationListenerService.java 의 같은 필터와 한 쌍)
   * ------------------------------------------------------------ */
  var CHAT_MARK_RE = /(넣으시면|하시면|알려|기억해|해\s*줘|해줘|말해|어때|할까|거야|이야|해\s*봐|했어|있어|없어|되면|라면|주세요|보세요|드세요|좋아|싫어|같아|겠어|잖아|는데|은데|인데|니까|으니까|습니까|세요|어요|아요|해요|이에요|예요|해야|하면|그리고|근데)/;
  var STRONG_PAY_RE = /(?:결제|승인|출금|입금|충전|이체|사용)(?:가|이)?\s*(?:완료|되었|취소|알림|내역)|\[\s*(?:출금|입금|승인|결제|취소)\s*\]|(?:승인|결제|출금|입금|사용)\s*(?:금액|내역)|잔액\s*[:：]?\s*[0-9,]+\s*원|(?:결제|승인|출금|입금|충전|이체|사용)[^0-9\n]{0,14}(?:[0-9][0-9,]*\s*원|(?:₩|￦)\s*[0-9][0-9,.]+)|(?:[0-9][0-9,]*\s*원|(?:₩|￦)\s*[0-9][0-9,.]+)[^0-9\n]{0,10}(?:결제|승인|출금|입금|충전|이체)/;
  function isPickleNotification(item) {
    try {
      var pkg = String((item && (item.package || item.pkg)) || '').toLowerCase();
      var app = String((item && item.app) || '').toLowerCase();
      if (pkg.indexOf('pickle') >= 0) return true;
      if (app.indexOf('pickle') >= 0) return true;
      if (String((item && item.app) || '').indexOf('피클') >= 0) return true;
    } catch (e) {}
    return false;
  }
  function isChatLikeNotification(text) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!s) return false;
    if (CHAT_MARK_RE.test(s)) return true;
    if (s.length > 140 && !STRONG_PAY_RE.test(s)) return true;
    return false;
  }

  /* ------------------------------------------------------------
   * 0-c. 🏦 모임통장·세이프박스 자체 입출금 알림 기본 차단 (2026-12-27)
   *   · 특정 계좌번호를 하드코딩하지 않고, 알림의 '앞머리'가
   *     모임통장(1234) · 모임통장 (5678) · 세이프박스 모임통장 · 세이프박스(9999) 처럼
   *     시작하는 모든 모임통장·세이프박스 자체 입출금 알림을 동적으로 차단한다.
   *   · 단, 본인 일반 계좌에서 모임통장·회비·월회비로 출금·이체하는 알림은 정상 허용.
   *   · 실제 세이프박스 이자 입금·지금 이자 받기·결산이자·배당금은 이자 수입으로 유지.
   * ------------------------------------------------------------ */
  function stripNotifHead(s) {
    var h = normText(String(s || '')).trim();
    for (var i = 0; i < 8; i++) {
      var b = h;
      h = h.replace(/^[\s\[\](){}<>·•|:：\-]+/, '');
      h = h.replace(/^(?:web\s*발신|국제발신|국외발신|광고|알림톡|알림|자동)\s*[\]:：\-]?\s*/i, '');
      h = h.replace(/^(?:카카오뱅크|카뱅|카카오\s*뱅크|토스뱅크|토스\s*뱅크|케이뱅크|케이\s*뱅크|우리\s*WON\s*뱅킹|우리WON뱅킹|우리\s*원\s*뱅킹|우리은행|신한은행|국민은행|KB국민은행|하나은행|농협은행|기업은행|IBK기업은행)\s*[\]:：\-·]?\s*/i, '');
      h = h.replace(/^(?:입출금\s*알림|입출금|거래\s*알림|계좌\s*알림|통장\s*알림)\s*[·:：\-]?\s*/, '');
      if (h === b) break;
    }
    return h.trim();
  }
  function isGroupOrSafeSelfNotification(text) {
    var t = normText(String(text || ''));
    if (!t) return false;
    // 💰 실제 이자 입금(세이프박스 이자·지금 이자 받기·결산이자·배당금)은 차단하지 않는다 (모임통장 제외)
    try {
      var ITN = window.WooriInterest;
      if (ITN && typeof ITN.isInterestText === 'function' && ITN.isInterestText(t) && !/모임\s*통장/.test(t)) return false;
    } catch (e) {}
    var lines = t.split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var heads = [];
    var h0 = stripNotifHead(lines[0] || '');
    if (h0) heads.push(h0);
    else if (lines[1]) heads.push(stripNotifHead(lines[1]));
    heads.push(stripNotifHead(t));
    var selfHead = false;
    for (var i = 0; i < heads.length; i++) {
      var h = heads[i];
      if (!h) continue;
      if (/^(?:세이프박스\s*)?모임\s*통장/.test(h) || /^세이프박스/.test(h)) { selfHead = true; break; }
    }
    if (!selfHead) return false;
    // 예외 1) 본인 일반 계좌 은행 알림의 [출금] 내역이 받는 쪽으로 모임통장·회비·월회비를 가리키면 본인 출금 → 허용
    if (!/세이프박스/.test(t) && /\[\s*출금\s*\]/.test(t) && /(출금|이체|송금|보냄|보냈)/.test(t) && /(모임\s*통장|회비|월회비)/.test(t)) return false;
    // 예외 2) "모임통장(1234)으로 50,000원 이체/송금" 처럼 받는 쪽을 가리키는 문장 → 허용
    if (!/세이프박스/.test(t) && /모임\s*통장[^\n]{0,16}(?:으로|로)\s*[^\n]{0,16}(?:이체|송금|출금|보냄|보냈)/.test(t)) return false;
    return true;
  }

  var DEFAULT_CATEGORIES = ['식비', '카페·간식', '배달·외식', '편의점', '술·유흥', '베이커리·디저트', '식재료·반찬', '주거·월세', '공과금·관리비', '통신비', '구독·OTT', '생필품·마트', '세탁·수선', '가구·인테리어', '가전·디지털', '식물·원예', '집수리·청소', '택배·우편', '육아·가족', '사진·인쇄', '주유·충전', '세차·정비', '주차', '통행료', '대중교통·택시', '항공·철도', '쇼핑', '의류·잡화', '화장품·뷰티', '미용·관리', '보험', '병원·진료', '약국', '치과', '영양제·건강식품', '안경·렌즈', '운동·헬스', '여가·문화', '영화·공연', '취미·레저', '캠핑·아웃도어', '게임·앱결제', '여행·숙박', '도서·문구', '교육·자기계발', '시험·자격증', '반려동물', '펫병원·미용', '경조사·선물', '축의·조의금', '모임·회비', '기부·후원', '세금·금융', '대출이자·수수료', '관공서·과태료', '법률·세무', '위약금·취소수수료', '업무·부업', '용돈', '기타'];
  var DEFAULT_METHODS = ['신용카드', '체크카드', '지역화폐', '간편결제(페이)', '계좌이체', '현금', '기타'];
  var INCOME_CATEGORIES = ['급여', '부수입·기타수입'];

  var NOISE_WORDS = /^(승인|승인취소|결제|결제취소|취소|출금|입금|이체|충전|사용|잔액|누적|포인트|적립|일시불|할부|체크|카드|페이|금액|승인금액|결제금액|사용금액|출금금액|입금금액|취소금액|잔여|한도|완료|정상|성공|알림|내역|거래|송금|예약|자동이체|매출|승인번호|가맹점|가맹점명|전표|Web발신|국제발신|국외발신|광고|알림톡|은행|계좌|통장|잔고|입출금|이용|이용금액|받은|보낸|정기|CMS|카드승인|카드결제|결제완료|승인완료|입금완료|출금완료|사용완료|취소완료|부분취소|환불|포인트결제|머니|선불|후불|신용|체크카드|신용카드|입금자|보낸사람|받는사람|메시지|문자|가맹점명|승인일시|거래일시|일시|가맹|이용내역|거래내역|입출금내역|결제내역|카드내역|결제일|결제단위|청구금액|이용대금|명세서|출금예정|납부예정|결제예정|결제예정금액|안내|예정일|청구)$/;
  var BRAND_RE = /^(신한카드|신한체크|삼성카드|현대카드|KB국민카드|국민카드|KB카드|롯데카드|하나카드|우리카드|BC카드|비씨카드|NH농협카드|농협카드|씨티카드|카카오뱅크카드|케이뱅크카드|토스뱅크카드|현대체크|트래블로그|신한|삼성|현대|국민|KB|롯데|하나|우리|농협|NH|BC|카카오뱅크|토스뱅크|케이뱅크|신한은행|국민은행|하나은행|우리은행|농협은행|기업은행|IBK기업은행|IBK|카카오페이|네이버페이|토스페이|여수페이|섬섬여수페이|서울페이|동백전|부산페이|대전사랑카드|인천e음|인천이음|청주페이|제로페이|온누리상품권|온누리|지역화폐|지역사랑상품권|사랑상품권|지역사랑카드|삼성페이|애플페이|페이코|케이페이|K페이|쿠페이|쿠페이머니|쿠팡페이|스타벅스카드|스타벅스\s*카드|페이)$/i;
  var BALANCE_MARK_RE = /^(잔액|잔여|한도|누적|포인트|적립|캐시백|잔고)$/;
  // 🧾 카드 결제예정·청구 안내 문자 (실제 결제 아님) — #41973. 승인·출금 완료 같은 실제 결제 신호가 있을 때만 예외
  var BILLING_NOTICE_RE = /(결제\s*예정|결제예정금액|결제\s*예정\s*금액|결제일|결제\s*단위|청구\s*금액|청구금액|이용\s*대금|이용대금|명세서|출금\s*예정|납부\s*예정|청구\s*예정|결제\s*안내|이용\s*내역\s*안내|카드\s*대금\s*안내)/;
  var ACTUAL_PAY_RE = /(승인\s*완료|승인되었|결제\s*완료|결제되었|출금\s*되었|출금\s*완료|사용\s*완료|충전\s*완료|입금\s*되었|입금\s*완료)/;
  var CANCEL_RE = /(승인\s*취소|결제\s*취소|매입\s*취소|취소\s*완료|취소\s*됨|승인취소|결제취소|부분\s*취소|부분취소|취소\s*금액|취소|환불\s*(?:완료|처리|되었|예정|요청|신청|됨)|반품\s*(?:완료|접수))/;
  var CANCEL_NOT_RE = /(취소\s*불가|취소\s*수수료|취소\s*안내)/;
  var DEPOSIT_RE = /(입금|입금\s*완료|받은\s*돈|송금\s*받|충전\s*완료)/;
  var SPEND_RE = /(승인|결제|출금|사용|차감|구매|이체\s*완료|자동이체)/;
  // 🔄 이체 자동 구분: 은행 이체 완료 알림·카톡 이체 메모("아내에게 50만원 보냄", "OO에게 30만원 이체")
  var TRANSFER_RECIPIENT_RE = /([가-힣A-Za-z0-9]{1,12})(?:에게|께|한테)/;
  var TRANSFER_WORD_RE = /(이체|송금|보냄|보냈|보내|전달)/;
  var TRANSFER_DONE_RE = /(이체\s*완료|이체가\s*완료|이체되었|이체\s*됐|송금\s*완료|송금했|송금되었|보냈습니다|보냈어요|이체했습니다)/;
  var BANK_CTX_RE = /(은행|뱅크|계좌|통장|잔액|잔고|토스뱅크|카카오뱅크|케이뱅크|카뱅|토스|국민|신한|하나|우리|농협|IBK|기업은행)/;
  var CARDISH_RE = /(카드\s*승인|승인\s*완료|일시불|할부|가맹점|매출|체크카드|신용카드|결제\s*완료|페이\s*결제|자동이체\s*결제)/;

  function $(id) { return document.getElementById(id); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function addDaysIso(iso, n) {
    try {
      var d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + (n || 0));
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    } catch (e) { return iso; }
  }
  function base36() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function normKey(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, '');
  }
  function normText(s) {
    return String(s == null ? '' : s).normalize('NFKC').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  }
  function peopleList() {
    try {
      var h = window.WooriAppHooks;
      if (h && Array.isArray(h.people) && h.people.length) return h.people.slice();
      var ai = window.WooriAIApp;
      if (ai && Array.isArray(ai.people) && ai.people.length) return ai.people.slice();
      var raw = localStorage.getItem('people_names') || localStorage.getItem('people_names_v1');
      if (raw) { var arr = JSON.parse(raw); if (Array.isArray(arr) && arr.length) return arr; }
    } catch (e) {}
    return ['사용자 1', '사용자 2'];
  }
  function categoryList() {
    try {
      var h = window.WooriAppHooks;
      if (h && Array.isArray(h.categories) && h.categories.length) return h.categories.slice();
      var ai = window.WooriAIApp;
      if (ai && Array.isArray(ai.categories) && ai.categories.length) {
        return ai.categories.map(function (c) { return typeof c === 'string' ? c : c.name; }).filter(Boolean);
      }
    } catch (e) {}
    return DEFAULT_CATEGORIES.slice();
  }
  function methodList() {
    try {
      var h = window.WooriAppHooks;
      if (h && Array.isArray(h.methods) && h.methods.length) return h.methods.slice();
      var ai = window.WooriAIApp;
      if (ai && Array.isArray(ai.methods) && ai.methods.length) {
        return ai.methods.map(function (m) { return typeof m === 'string' ? m : m.name; }).filter(Boolean);
      }
    } catch (e) {}
    return DEFAULT_METHODS.slice();
  }
  function walletList() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('pay_wallet_') !== 0) continue;
        try {
          var w = JSON.parse(localStorage.getItem(k));
          if (w && w.name) out.push({ key: k, name: String(w.name), owner: String(w.owner || '공동'), balance: Number(w.balance) || 0 });
        } catch (e2) {}
      }
    } catch (e) {}
    return out;
  }

  /* ------------------------------------------------------------
   * 1. 로컬 파서 (무료 OCR 규칙 재활용 + 문자/알림 전용 보강)
   * ------------------------------------------------------------ */
  function extractDateFallback(raw, today) {
    var s = String(raw || '');
    var t = /^(\d{4})-(\d{2})-(\d{2})$/.test(today || '') ? today : todayStr();
    var tm = t.split('-').map(Number);
    var y = tm[0], m = 0, d = 0;
    var mm;
    if ((mm = /(20\d{2})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/.exec(s))) {
      y = +mm[1]; m = +mm[2]; d = +mm[3];
    } else if ((mm = /(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/.exec(s))) {
      y = +mm[1]; m = +mm[2]; d = +mm[3];
    } else if ((mm = /(\d{1,2})월\s*(\d{1,2})일/.exec(s))) {
      m = +mm[1]; d = +mm[2];
    } else if ((mm = /(?:^|[^\d])(\d{1,2})[\/\-](\d{1,2})(?=[^\d]|$)/.exec(s))) {
      // 12/23 처럼 월/일만 있는 문자 (금액·전화번호의 '-' 는 제외)
      if (mm[0].indexOf('/') >= 0 || (mm[1].length <= 2 && mm[2].length <= 2 && (+mm[1] >= 1 && +mm[1] <= 12 && +mm[2] >= 1 && +mm[2] <= 31))) {
        m = +mm[1]; d = +mm[2];
      }
    } else if ((mm = /(?:^|[^\d])(\d{2})[.](\d{1,2})[.](\d{1,2})(?=[^\d]|$)/.exec(s))) {
      y = 2000 + (+mm[1]); m = +mm[2]; d = +mm[3];
    }
    if (!m || !d || m < 1 || m > 12 || d < 1 || d > 31) return '';
    var dt = new Date(y, m - 1, d);
    if (dt.getMonth() !== m - 1 || dt.getDate() !== d) return '';
    // 월/일만 있어 올해로 잡았는데 먼 미래면 → 오늘과 가장 가까운 연도(작년 또는 내년)로 맞춘다
    if (!/(20\d{2})[.\-\/]/.test(s) && !/\d{4}년/.test(s) && !/^(\d{2})[.]/.test(s)) {
      var now = new Date(); now.setHours(0, 0, 0, 0);
      var best = null;
      for (var off = -1; off <= 1; off++) {
        var c = new Date(now.getFullYear() + off, m - 1, d);
        if (c.getMonth() !== m - 1 || c.getDate() !== d) continue;
        var df = Math.abs(c.getTime() - now.getTime());
        if (!best || df < best.df) best = { df: df, dt: c };
      }
      if (best) dt = best.dt;
    }
    return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
  }

  function extractAmountFallback(raw) {
    // "14:32 500,000원" 처럼 시각 뒤에 붙은 금액이 "32 500,000" 으로 잘못 묶이지 않게 시각(HH:MM)을 먼저 지운다.
    var s = normText(raw).replace(/(?:^|[^0-9])\d{1,2}:\d{2}(?::\d{2})?/g, ' ');
    var re = /(?:₩\s*)?([0-9]{1,3}(?:[,\s][0-9]{3})+|[0-9]{4,})\s*원/g;
    var best = null, m;
    function consider(val, idx, len, extra) {
      if (!val) return;
      var before = s.slice(Math.max(0, idx - 14), idx);
      var after = s.slice(idx + len, idx + len + 8);
      var score = 0;
      if (/(잔액|잔여|한도|누적|포인트|적립|캐시백|할인|부가세|공급가액|수수료|세액)\s*$/.test(before)) score -= 25;
      if (/(승인|결제|출금|입금|사용|충전|취소|이체|송금|차감|금액)\s*$/.test(before)) score += 20;
      if (/(승인|결제|출금|입금|사용|충전|취소|이체|송금|차감)/.test(before)) score += 8;
      if (/^\s*(승인|결제|출금|입금|사용|취소|송금|이체)/.test(after)) score += 5;
      if (/^\s*(잔액|잔여|한도)/.test(after)) score -= 15;
      score += (extra || 0);
      if (!best || score > best.score) best = { value: val, score: score, index: idx };
    }
    while ((m = re.exec(s))) {
      consider(Number(String(m[1]).replace(/[^\d]/g, '')) || 0, m.index, m[0].length, 0);
    }
    // "50만원", "30만 원", "1.5만원" 도 금액으로 읽는다 (카톡 이체 메모 예: "아내에게 50만원 보냄")
    var reMan = /([0-9]+(?:\.[0-9]+)?)\s*만\s*원?/g;
    while ((m = reMan.exec(s))) {
      consider(Math.round((Number(m[1]) || 0) * 10000), m.index, m[0].length, 4);
    }
    return best || { value: 0, score: 0, index: -1 };
  }

  function isNoiseToken(tok, people) {
    if (!tok) return true;
    var t = String(tok).replace(/^[\[\(\{<"'·•\-]+|[\]\)\}>"'·•,;:!?]+$/g, '').trim();
    if (!t) return true;
    if (/^[\d,.\-\/:*₩]+$/.test(t)) return true;
    if (/\*{2,}/.test(t) || /^\d{4}-\d{2,}/.test(t)) return true;
    if (/원$/.test(t) && /\d/.test(t)) return true;
    if (/(\d{1,2}월\s*\d{1,2}일)/.test(t)) return true;
    // #41973 — 조사 단독·문장 끝 인사말·청구 안내 단어는 가맹점명이 아니다 (예: "에서", "입니다.")
    if (/^(에서|으로|에게|에서는|으로는|에게는|에|에선|로|을|를|이|가|은|는|과|와|의|도|만|까지|부터|하고|에서도|에게서|한테|께|으로서)$/.test(t)) return true;
    if (/(입니다|합니다|습니다|됩니다|였습니다|되었습니다|하세요|해요|이에요|예요|돼요|있습니다|없습니다)[.!]?$/.test(t)) return true;
    if (NOISE_WORDS.test(t)) return true;
    if (BRAND_RE.test(t)) return true;
    for (var i = 0; i < (people || []).length; i++) {
      if (t === String(people[i])) return true;
    }
    if (!/[가-힣]{2,}|[A-Za-z]{2,}/.test(t)) return true;
    return false;
  }

  function extractMerchantFallback(raw, people) {
    var s = normText(raw);
    s = s.replace(/\[(Web\s*발신|Web발신|국제발신|국외발신|광고|알림|자동)\]/gi, ' ')
         .replace(/\((광고|AD|ad)\)/g, ' ');
    var tokens = s.split(/\s+/).filter(Boolean);
    if (!tokens.length) return '';
    // 금액 토큰 위치 찾기 (첫 번째 주요 금액)
    var amountIdx = -1;
    for (var i = 0; i < tokens.length; i++) {
      var tk = tokens[i].replace(/^[\[\(\{<"'·•\-]+|[\]\)\}>"'·•,;:!?]+$/g, '');
      if (/(?:₩)?[0-9][0-9,\.]*원$/.test(tk) || /^[0-9]{1,3}(,[0-9]{3})+$/.test(tk) && /원/.test(tokens[i + 1] || '')) {
        // 잔액/포인트/할인 같은 금액은 건너뜀
        var prev = tokens[i - 1] || '';
        if (/(잔액|잔여|한도|누적|포인트|적립|캐시백|할인)\s*$/.test(prev)) continue;
        amountIdx = i; break;
      }
    }
    function cleanTok(t) {
      return String(t || '').replace(/^[\[\(\{<"'·•\-]+|[\]\)\}>"'·•,;:!?]+$/g, '').trim();
    }
    function collect(start, step) {
      var out = [];
      for (var j = start; j >= 0 && j < tokens.length && out.length < 3; j += step) {
        var t = cleanTok(tokens[j]);
        if (!t) continue;
        if (BALANCE_MARK_RE.test(t) && out.length) break;
        if (isNoiseToken(t, people)) continue;
        if (amountIdx >= 0 && j !== amountIdx && /(?:₩)?[0-9][0-9,\.]*원$/.test(t)) {
          if (out.length) break;
          continue;
        }
        if (/^\d{1,2}[\/\-]\d{1,2}$/.test(t) || /^\d{1,2}:\d{2}/.test(t)) continue;
        out.push(t);
      }
      return out;
    }
    var after = amountIdx >= 0 ? collect(amountIdx + 1, 1) : [];
    if (after.length) return after.join(' ');
    // 금액 뒤에 없으면 금액 앞쪽에서 가맹점 후보 찾기 (뒤에서부터)
    var before = amountIdx >= 0 ? collect(amountIdx - 1, -1).reverse() : collect(tokens.length - 1, -1).reverse();
    if (before.length) return before.slice(-3).join(' ');
    return '';
  }

  function detectCancel(s) {
    return CANCEL_RE.test(s) && !CANCEL_NOT_RE.test(s);
  }
  function detectDeposit(s) {
    return DEPOSIT_RE.test(s) && !SPEND_RE.test(s);
  }
  function detectTransfer(s) {
    var t = normText(s);
    if (CARDISH_RE.test(t)) return false;
    var hasRecipient = TRANSFER_RECIPIENT_RE.test(t);
    var hasWord = TRANSFER_WORD_RE.test(t);
    // 1) 사람에게 보낸 이체 메모: "아내에게 50만원 보냄", "OO에게 30만원 이체", "엄마한테 10만원 송금"
    if (hasRecipient && hasWord) return true;
    if (hasRecipient && /[0-9]/.test(t) && /(입금|받|보내|전달)/.test(t) && !/(승인|결제|가맹점)/.test(t)) return true;
    // 2) 은행 이체 완료 알림: "토스뱅크 이체 완료", "카카오뱅크 500,000원 출금이체", "신한은행 30만원 송금 완료"
    if (/이체/.test(t) && BANK_CTX_RE.test(t) && !/(승인|결제|자동이체\s*결제)/.test(t)) return true;
    if (TRANSFER_DONE_RE.test(t) && !/(카드|승인|결제|가맹점)/.test(t)) return true;
    return false;
  }
  function extractTransferRecipient(s) {
    var m = TRANSFER_RECIPIENT_RE.exec(normText(s));
    if (!m) return '';
    var r = String(m[1] || '').trim();
    if (!r || /(잔액|계좌|통장|카드|이체|송금|당일|매월|자동|은행|뱅크)/.test(r)) return '';
    return r;
  }

  /* ------------------------------------------------------------
   * 1-b. 실제 결제 알림 전용 포맷 (섬섬여수페이 · 삼성월렛 · 우리WON뱅킹 · 결제 취소)
   * ------------------------------------------------------------ */
  /** 가맹점 이름 정리 — 앞뒤 [ ]/공백 제거, 뒤에 붙은 지점 괄호(예: (시전동))만 떼고 "(주)" 법인 표기는 유지 */
  function cleanNotifMerchant(s) {
    var v = String(s == null ? '' : s).replace(/^[\s\[]+/, '').replace(/[\s\]]+$/, '').trim();
    v = v.replace(/\s*\(([^)]*)\)\s*$/, function (m) { return /^\s*\(주\)\s*$/.test(m) ? '(주)' : ''; }).trim();
    return v;
  }
  /** 동시 다발 중복 비교용 가맹점 핵심어 — (주)·㈜·주식회사·공백·기호를 빼고 비교 */
  function normMerchantCore(s) {
    return String(s == null ? '' : s).normalize('NFKC').toLowerCase()
      .replace(/\(주\)|㈜|주식회사|\(유\)|\(합\)|유한회사/g, '')
      .replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, '');
  }
  function sameMerchantCore(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.length < 2 || b.length < 2) return false;
    return a.indexOf(b) >= 0 || b.indexOf(a) >= 0;
  }

  /**
   * 실제 상단 알림 4종 전용 파서 (원준님 폰 캡처 기준)
   *   1) 섬섬여수페이:  "섬섬여수페이 65,889원 결제..." / "결제가 완료되었습니다. 보람주유소] 65,889원 | 잔액 128,406원"
   *   2) 삼성월렛:      "₩13,000 결제 완료" / "(주)아성다이소"
   *   3) 우리WON뱅킹:   "우리WON뱅킹 입출금알림" / "[출금] (주)아성다이소 13,000원 1002-653-774***계좌 잔액 430,901원 12/25 1..."
   *   4) 결제 취소:     "바로주유 취소" / "바로주유 결제가 취소되었습니다. 사용처 : 보람주유소(시전동), 휘발유 ..." → 지출 기입 제외
   * 맞는 형식이 아니면 null을 돌려주고, 일반 파서 결과를 그대로 쓴다.
   */
  /* ------------------------------------------------------------
   * 1-b0. 💳 전 페이·지역화폐 사전 + 🏦 전 은행 계좌이체 공용 도우미 (2026-12-30)
   * ------------------------------------------------------------ */
  function payDict() { return window.WooriPayDict || null; }
  function payAmountNum(s) { return parseInt(String(s == null ? '' : s).replace(/[^0-9]/g, ''), 10) || 0; }
  function extractNotifBalance(flat) {
    // 🏦 v2.0.6 — '계좌 잔액·통장 잔액'은 페이 잔액이 아니다 (칼분리 · 절대 충전·결제금액/페이잔액으로 쓰지 않는다)
    var clean = String(flat || '').replace(/(?:계좌|통장|예금|출금\s*계좌)\s*잔액\s*[:：]?\s*[0-9][0-9,]*\s*원?/g, ' ');
    var m = /(?:잔액|잔고|잔여\s*금액|사용\s*가능\s*금액)\s*[:：]?\s*([0-9][0-9,]*)\s*원?/.exec(clean);
    if (m) return payAmountNum(m[1]);
    var m2 = /([0-9][0-9,]*)\s*원\s*잔액\s*[:：]?\s*원?/.exec(clean);
    return null;
  }
  /** 🏦 v2.0.6 — 계좌 잔액·마스킹 계좌번호를 별도 필드로만 분리 추출 (자산 탭은 건드리지 않음) */
  function extractBankBalance(flat) {
    var m = /(?:계좌|통장|예금)\s*잔액\s*[:：]?\s*([0-9][0-9,]*)\s*원?/.exec(String(flat || ''));
    return m ? payAmountNum(m[1]) : null;
  }
  function extractMaskedAccount(flat) {
    var s = String(flat || '');
    var m = /([0-9]{2,6}-[0-9]{1,6}-[0-9]{1,6}\*{2,}[0-9*]*)/.exec(s) || /([0-9]{2,6}-[0-9]{1,6}-[0-9]{2,6})\s*계좌/.exec(s);
    return m ? m[1] : '';
  }
  /** 🏦 v2.0.6 — 우리WON뱅킹 등 은행 출금 알림의 페이 충전: '네이버페이충전 80,000원' → 지출 0원 · 페이 +80,000원 이동 */
  function parseBankPayTopup(flat) {
    var s = String(flat || '');
    if (!/(?:\[?\s*출금\s*\]?|출금\s*(?:완료|되었))/.test(s)) return null;
    if (!/(?:페이|머니)\s*충전/.test(s)) return null;
    var m = /(?:^|\s)([가-힣A-Za-z]{2,12}(?:페이|머니))\s*충전\s*[:：]?\s*([0-9][0-9,]*)\s*원/.exec(s);
    if (!m) m = /(?:페이|머니)\s*충전\s*[:：]?\s*([0-9][0-9,]*)\s*원/.exec(s);
    if (!m) return null;
    var payRaw = m.length >= 3 ? m[1] : '';
    var amtRaw = m.length >= 3 ? m[2] : m[1];
    var amt = payAmountNum(amtRaw);
    if (!(amt > 0)) return null;
    var pd = payDict();
    var hit = (pd && pd.matchText) ? pd.matchText(s) : null;
    var payName = hit && hit.entry ? hit.entry.official : (payRaw ? (canonicalPayName(payRaw) || payRaw) : '페이');
    if (payName && !/페이|머니/.test(payName)) payName += ' 머니';
    var bm = BANK_NAMES_RE.exec(s);
    // 🛡️ v2.0.12 (#36) — 은행 앱의 'OO페이충전' 출금 알림에 적힌 계좌 잔액은 **은행 통장 잔액에만** 반영한다.
    //   라벨이 '계좌 잔액'이든 그냥 '잔액 1,023,160원'이든 은행 출금 알림의 숫자는 계좌 잔액이다 — 페이 잔액(balance)으로 절대 쓰지 않는다(항상 null).
    var bBal = extractBankBalance(s);
    if (bBal == null) bBal = extractNotifBalance(s);   // '잔액 N원'만 적힌 은행 출금 알림 → 계좌 잔액으로만 분리
    return {
      kind: 'pay_topup', fromBank: true, amount: amt, merchant: payName + ' 충전', payName: payName,
      method: '간편결제(페이)', direction: '이체', noteBrand: payName + ' 충전', balance: null,
      bankName: bankNameNorm(bm && bm[1]) || '', bankBalance: bBal, accountMasked: extractMaskedAccount(s),
      topupDiscount: 0
    };
  }
  function detectCashbackInfo(flat) {
    // 후할인(캐시백) 적립 문구 — "캐시백 1,000원 적립" · "적립금 500원 지급" · "캐시백 5% 적립"
    var out = null;
    var m = /(캐시백|적립금|포인트\s*캐시백|지역화폐\s*캐시백)\s*[:：]?\s*([0-9][0-9,]*)\s*(원|P|p|점)?\s*(적립|지급|입금|예정)?/.exec(flat);
    if (m && /(적립|지급|입금|예정)/.test(flat)) out = { amount: payAmountNum(m[2]), label: m[1] };
    if (!out) {
      var m2 = /([0-9][0-9,]*)\s*원\s*(캐시백|적립금)\s*(적립|지급|입금)/.exec(flat);
      if (m2) out = { amount: payAmountNum(m2[1]), label: m2[2] };
    }
    if (!out) {
      var m3 = /(캐시백|적립)\s*([0-9]+(?:\.[0-9]+)?)\s*%/.exec(flat);
      if (m3) out = { pct: Number(m3[2]), amount: 0, label: '캐시백' };
    }
    return out;
  }
  function isCashbackDepositText(flat) {
    // "인천e음 캐시백 1,200원 입금", "동백전 캐시백 적립금 3,000원 지급", "캐시백 5,000원이 입금되었습니다"
    var hasCbWord = /(캐시백|적립금|포인트\s*적립)/.test(flat);
    var hasDepositVerb = /(입금|지급|적립\s*완료|지급\s*완료|입금\s*완료|들어왔|들어왔어요)/.test(flat);
    if (!hasCbWord || !hasDepositVerb) return false;
    // 결제·사용 알림에 '적립 예정'만 붙은 경우는 입금이 아니다
    if (/(적립\s*예정|결제|승인|사용\s*금액|결제\s*금액)\s*[:：]?\s*/ .test(flat) && !/(입금|지급|입금\s*완료|지급\s*완료)/.test(flat.replace(/적립\s*예정/g, ''))) return false;
    if (/(적립\s*예정)/.test(flat) && !/(입금|지급)/.test(flat)) return false;
    return true;
  }
  function isTopupText(flat) {
    return /(충전|재충전|자동\s*충전)/.test(flat) && !/(취소|환불)/.test(flat) &&
      !!payDict() && !!payDict().matchText(flat);
  }
  var BANK_NAMES_RE = /(우리WON뱅킹|우리은행|카카오뱅크|카뱅|토스뱅크|KB국민은행|국민은행|KB국민|신한은행|하나은행|NH농협은행|농협은행|IBK기업은행|기업은행|케이뱅크|K뱅크|부산은행|대구은행|iM뱅크|광주은행|전북은행|경남은행|새마을금고|신협|우체국|수협)/;
  function bankNameNorm(b) {
    var s = String(b || '');
    if (/우리/.test(s)) return '우리은행';
    if (/카카오뱅크|카뱅/.test(s)) return '카카오뱅크';
    if (/토스뱅크/.test(s)) return '토스뱅크';
    if (/KB|국민/.test(s)) return 'KB국민은행';
    if (/신한/.test(s)) return '신한은행';
    if (/하나/.test(s)) return '하나은행';
    if (/농협|NH/.test(s)) return 'NH농협은행';
    if (/IBK|기업/.test(s)) return 'IBK기업은행';
    if (/케이뱅크|K뱅크/.test(s)) return '케이뱅크';
    return s;
  }
  /** 🏦 전 은행 입출금·이체 알림 통합 파서 — 통장명·예금주·금액·잔액을 분리 추출 */
  function parseBankNotification(flat, lines) {
    var s = String(flat || '');
    var bm = BANK_NAMES_RE.exec(s);
    var hasAcct = /(통장|계좌|입출금|자동이체|이체|송금|잔액|잔고)/.test(s);
    if (!bm && !hasAcct) return null;
    // 카드 승인(가맹점·일시불·할부)은 계좌 파서가 아니라 카드 파서로 보낸다
    if (/(카드\s*승인|승인\s*완료|일시불|할부|가맹점|매출\s*승인)/.test(s) && !/(통장\s*잔액|계좌\s*잔액|입출금통장|출금\s*통장)/.test(s)) return null;
    if (/(우리\s*WON\s*뱅킹|우리WON뱅킹)/.test(s)) return null;   // 기존 우리WON 전용 파서가 먼저 처리
    var balance = extractNotifBalance(s);
    var noBal = s.replace(/(?:잔액|잔고|잔여\s*금액)\s*[:：]?\s*[0-9][0-9,]*\s*원?/g, ' ');
    // 방향 — "입금·출금 알림" 같은 알림 머리말은 방향 판정에서 제외 (#41973)
    var sDir = s.replace(/입금\s*[·\/,\-]\s*출금\s*(?:알림|내역|통지)?/g, ' ').replace(/(?:입출금|거래)\s*(?:알림|내역)/g, ' ');
    var dirIn = /\[?\s*입금\s*\]?|입금\s*(?:완료|되었|됐)|입금되었|받은\s*돈|송금\s*받|들어왔|입금\s*[0-9]/.test(sDir);
    var dirOut = /\[?\s*출금\s*\]?|출금\s*(?:완료|되었|됐)|출금되었|빠져나|나갔|보냈|송금\s*(?:완료|했)|이체\s*완료|이체되었/.test(sDir);
    var direction = (dirOut && !dirIn) ? '지출' : (dirIn ? '수입' : '지출');
    // 통장명 — "입출금통장(0424)", "OO적금", "생활비통장"
    var acctM = /((?:[가-힣A-Za-z]{0,6})?(?:통장|계좌)(?:\s*[\(\（][0-9*]{2,}[\)\）])?)/.exec(s);
    var accountName = acctM ? acctM[1].replace(/\s+/g, '') : '';
    // 예금주(입금자·받는분·예금주) — 통장명 뒤에 붙은 이름("*" 포함) 우선
    var holder = '';
    var afterAcct = acctM ? s.slice(acctM.index + acctM[0].length) : '';
    var hm = /^\s*([가-힣A-Za-z][가-힣A-Za-z0-9*]{1,15})\*?(?=\s|$|[0-9])/.exec(afterAcct);
    if (hm && !/^(님|에서|으로|에서|출금|입금|잔액|잔고|금액|원)$/.test(hm[1])) holder = hm[1];
    if (!holder) {
      var hm2 = /(?:입금자|보낸\s*분|보낸사람|받는\s*분|받는사람|예금주|성명|거래처)\s*[:：]?\s*([가-힣A-Za-z][가-힣A-Za-z0-9*]{1,15})/.exec(s);
      if (hm2) holder = hm2[1];
    }
    if (!holder) {
      var hm3 = /(?:\[(?:출금|입금)\]|출금|입금)\s*([^\s0-9\[\]]{2,15})\s+[0-9][0-9,]*\s*원/.exec(noBal);
      if (hm3) holder = hm3[1];
    }
    if (!holder) {
      var hm4 = /[0-9][0-9,]*\s*원\s*(?:이|가|을|를)?\s*([가-힣A-Za-z][가-힣A-Za-z0-9*]{1,15})(?=\s|$|[0-9])/.exec(noBal);
      var bad4 = /^(잔액|잔고|출금|입금|이체|송금|완료|되었습니다|님|에게|한테|으로|에서)$/;
      if (hm4 && !bad4.test(hm4[1])) holder = hm4[1];
    }
    // v2.0.9 — 카카오뱅크 등 "입금 4,300,000원 · 조원준 → 입출금통장(0424)" 형식: 화살표(→) 앞 송금인을 holder 로
    if (!holder) {
      var hmArr = /(?:^|\s|·)([가-힣]{2,5})\s*(?:→|->)/.exec(s);
      if (hmArr && !/^(입금|출금|이체|송금|잔액|잔고|계좌|통장)$/.test(hmArr[1])) holder = hmArr[1];
    }
    // 금액 — 잔액을 뺀 문장에서 첫 100원 이상 금액 (계좌번호·전화번호 제외)
    var amt = 0;
    var noTime = noBal.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ').replace(/\d{2,4}-\d{2,4}-\d{2,6}/g, ' ');
    var am = /(?:₩|￦)?\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{3,})\s*원/.exec(noTime);
    if (am) amt = payAmountNum(am[1]);
    if (!amt) {
      // "100,000 출금" 처럼 원 단위가 빠진 경우
      var am2 = /([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{4,})\s*(?:원\s*)?(?:출금|입금|이체)/.exec(noTime);
      if (am2) amt = payAmountNum(am2[1]);
    }
    if (!(amt > 0)) return null;
    // 거래 상대·가맹점 — 금액 앞의 마지막 이름 조각
    var merchant = holder;
    if (!merchant) {
      var pre = noTime.slice(0, am.index >= 0 ? am.index : noTime.length);
      pre = pre.replace(BANK_NAMES_RE, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/\d{1,2}[\/.]\d{1,2}/g, ' ')
        .replace(/(입출금|통장|계좌|잔액|잔고|출금|입금|이체|송금|완료|되었습니다|알림|Web발신|국외발신|국제발신|광고|신한은행|국민은행|하나은행|우리은행|농협은행|기업은행|카카오뱅크|토스뱅크|케이뱅크)/g, ' ')
        .replace(/\([0-9*]+\)/g, ' ').replace(/[0-9]{2,}[\-\*]+[0-9*]+/g, ' ');
      var toks = pre.split(/\s+/).filter(function (x) { return x && x.replace(/[^가-힣A-Za-z]/g, '').length >= 2; });
      if (toks.length) {
        var lastTok = toks[toks.length - 1].replace(/^[^\w가-힣]+|[^\w가-힣*]+$/g, '');
        // #41973 — 조사 꼬리(에서/으로/에게…) · 통장·계좌 같은 일반 단어는 거래처명이 아니다
        lastTok = lastTok.replace(/(에서는|에서도|에서|으로는|으로|에게는|에게|한테|께서|께|에|로|을|를|이|가|은|는|의|와|과)$/g, '').trim();
        if (lastTok && !/^(계좌|통장|잔액|잔고|입금|출금|이체|송금|알림|완료|금액)$/.test(lastTok)) merchant = lastTok;
        else merchant = '';
      }
    }
    if (!merchant) {
      var acctClean = String(accountName || '').replace(/[\(\（][0-9*]{2,}[\)\）]/g, '').trim();
      merchant = (acctClean && !/^(계좌|통장)$/.test(acctClean) ? acctClean : '') || (bankNameNorm(bm && bm[1]) + ' 계좌');
    }
    var bankName = bankNameNorm(bm && bm[1]);
    var isTransfer = /(이체|송금)/.test(s) && !/(카드대금|자동이체\s*결제)/.test(s) || /(에게|께|한테)\s*[0-9]/.test(s);
    return {
      kind: 'bank', bankName: bankName, accountName: accountName, holder: holder, balance: balance,
      amount: amt, merchant: cleanNotifMerchant(merchant), payName: '', method: '계좌이체',
      direction: direction, isTransferBank: !!isTransfer, noteBrand: bankName + (direction === '수입' ? ' 계좌입금' : ' 계좌출금')
    };
  }

  function parseStructuredNotification(text) {
    var t = normText(String(text || ''));
    if (!t) return null;
    var lines = t.split(/\n+/).map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
    var flat = lines.join(' ');

    // 4) 결제 취소 알림 — 지출로 기입하지 않는다
    if (/(결제가?\s*취소|결제\s*취소|취소되었|취소\s*완료|승인\s*취소|매입\s*취소|부분\s*취소)/.test(flat) && !CANCEL_NOT_RE.test(flat)) {
      var cm = /사용처\s*[:：]\s*([^\n,，]+)/.exec(flat);
      var cmerchant = cm ? cleanNotifMerchant(cm[1]) : '';
      if (!cmerchant) {
        var tm = /^\s*([가-힣A-Za-z0-9]+)\s*취소\s*$/.exec(lines[0] || '');
        if (tm) cmerchant = tm[1];
      }
      return { kind: 'cancel', cancel: true, merchant: cmerchant, amount: 0, noteBrand: '결제 취소' };
    }

    // 3) 💳 전국 페이·지역화폐·선불카드 (섬섬여수페이·네이버페이·카카오페이·토스페이·쿠페이·스타벅스·온누리 …)
    //    알림 잔액·후할인(캐시백)·충전·캐시백 입금을 함께 추출한다 (WooriPayDict 사전 기반)
    // 🏦 v2.0.6 — 은행 출금 알림의 '네이버페이충전 80,000원'(페이충전·머니충전)을 먼저 페이 충전 이동으로 분리
    var bankTopup = parseBankPayTopup(flat);
    if (bankTopup) return bankTopup;
    var pd0 = payDict();
    var payHit0 = pd0 ? pd0.matchText(flat) : null;
    var flatCancel = /(결제가?\s*취소|취소\s*완료|승인\s*취소)/.test(flat);
    if (payHit0 && !flatCancel) {
      var pEntry = payHit0.entry;
      var pOff = pEntry.official;
      var pMethod = pEntry.method || (pEntry.type === '지역화폐' ? '지역화폐' : '간편결제(페이)');
      var pBal = extractNotifBalance(flat);
      var pCb = detectCashbackInfo(flat);
      // 3-a) 캐시백(후할인) 입금 알림 — "OO페이 캐시백 5,000원 입금"
      if (isCashbackDepositText(flat)) {
        var cbAmt = (pCb && pCb.amount > 0) ? pCb.amount : 0;
        if (!cbAmt) cbAmt = payAmountNum((/([0-9][0-9,]*)\s*원/.exec(flat.replace(/잔액\s*[:：]?\s*[0-9][0-9,]*\s*원?/g, ' ')) || [])[1] || 0);
        if (cbAmt > 0) return { kind: 'pay_cashback', amount: cbAmt, merchant: pOff + ' 캐시백', payName: pOff, method: pMethod, direction: '수입', noteBrand: pOff + ' 캐시백 입금', balance: pBal, cashback: pCb || { amount: cbAmt, label: '캐시백' } };
      }
      // 3-b) 충전 알림 — "OO페이 50,000원 충전", "OO페이 충전 50,000원 완료"
      if (isTopupText(flat)) {
        var upAmt = 0;
        var upM = /(?:충전|재충전)\s*[:：]?\s*(?:금액\s*)?([0-9][0-9,]*)\s*원/.exec(flat) || /([0-9][0-9,]*)\s*원\s*(?:충전|재충전|자동\s*충전)/.exec(flat);
        if (upM) upAmt = payAmountNum(upM[1]);
        if (upAmt > 0) {
          var discM = /(?:할인|보너스|혜택)\s*[:：]?\s*([0-9][0-9,]*)\s*원/.exec(flat);
          // 🛡️ v2.0.12 (#36) — 은행 출금·계좌 알림이면 그 안의 '잔액'은 계좌 잔액이다 → 페이 잔액(balance) 아님
          var fromBankUp = /\[\s*출금\s*\]|출금\s*(?:완료|되었)|(?:계좌|통장|예금)\s*잔액|[0-9]{2,6}-[0-9]{1,6}-[0-9]{1,6}\*{2,}/.test(flat) || BANK_NAMES_RE.test(flat);
          var upPayBal = fromBankUp ? null : pBal;
          var upBankBal = fromBankUp ? (extractBankBalance(flat) != null ? extractBankBalance(flat) : extractNotifBalance(flat)) : null;
          return { kind: 'pay_topup', fromBank: fromBankUp, amount: upAmt, merchant: pOff + ' 충전', payName: pOff, method: fromBankUp ? '간편결제(페이)' : pMethod, direction: fromBankUp ? '이체' : '지출', noteBrand: pOff + ' 충전', balance: upPayBal, bankBalance: upBankBal, accountMasked: fromBankUp ? extractMaskedAccount(flat) : '', topupDiscount: discM ? payAmountNum(discM[1]) : 0 };
        }
      }
      // 3-c) 일반 사용 알림 — "가게] 65,889원 | 잔액 128,406원", "가게에서 12,000원 결제", "결제금액 65,889원"
      var pUse = /([가-힣A-Za-z0-9()\s]{2,30})\]\s*(?:결제\s*금액|사용\s*금액|승인\s*금액|결제금액|승인금액|금액)?\s*[:：]?\s*([0-9][0-9,]*)\s*원/.exec(flat);
      if (!pUse) pUse = /([가-힣A-Za-z0-9()\s]{2,30})\s*(?:에서|에서\s*결제)\s*(?:결제\s*금액|사용\s*금액)?\s*[:：]?\s*([0-9][0-9,]*)\s*원/.exec(flat);
      if (!pUse) pUse = /(?:결제\s*금액|사용\s*금액|승인\s*금액|결제금액|승인금액)\s*[:：]?\s*([0-9][0-9,]*)\s*원/.exec(flat);
      if (pUse) {
        var useAmt = pUse.length >= 3 && pUse[2] ? payAmountNum(pUse[2]) : payAmountNum(pUse[1]);
        var useMerch = pUse.length >= 3 && pUse[2] ? cleanNotifMerchant(pUse[1]) : '';
        if (useMerch) {
          var escRe = new RegExp('^(?:' + pOff.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')\\s+');
          useMerch = useMerch.replace(escRe, '').trim();
          if (useMerch === pOff || !useMerch) useMerch = '';
        }
        if (useAmt > 0 && (useMerch || pBal != null || /(결제|사용|승인)/.test(flat))) {
          return { kind: 'pay', amount: useAmt, merchant: useMerch, payName: pOff, method: pMethod, direction: '지출', noteBrand: pOff + (pEntry.discountType === '후할인' ? ' · 후할인' : ''), balance: pBal, cashback: pCb };
        }
      }
    }

    // 2) 삼성월렛 (Samsung Wallet/Pay): "₩13,000 결제 완료" / "(주)아성다이소"
    var samsungAmt = /(?:₩|￦)\s*([0-9][0-9,]*)\s*(?:원)?\s*(?:결제|승인)\s*(?:완료|승인)?/.exec(flat);
    var samsungWord = /(삼성\s*월렛|삼성\s*페이|Samsung\s*(?:Wallet|Pay))/i.test(flat);
    var samsungTitleLike = false;
    for (var si = 0; si < lines.length; si++) {
      if (/^(?:₩|￦)\s*[0-9][0-9,]*\s*(?:원)?\s*(?:결제|승인)\s*(?:완료|승인)?[.…\s]*$/.test(lines[si])) { samsungTitleLike = true; break; }
    }
    if (samsungAmt && (samsungWord || samsungTitleLike)) {
      var sMerch = '';
      for (var i = 0; i < lines.length; i++) {
        var ln = lines[i];
        if (/(?:₩|￦)|결제\s*완료|결제\s*승인|승인\s*완료|삼성\s*(?:월렛|페이)|Samsung\s*(?:Wallet|Pay)|^[0-9,.\s원]+$/i.test(ln)) continue;
        if (!/[가-힣A-Za-z]{2,}/.test(ln)) continue;
        sMerch = cleanNotifMerchant(ln);
        break;
      }
      return {
        kind: 'samsung', amount: parseInt(String(samsungAmt[1]).replace(/[^0-9]/g, ''), 10) || 0,
        merchant: sMerch, payName: '삼성월렛', method: '간편결제(페이)', direction: '지출', noteBrand: '삼성월렛'
      };
    }

    // 1) 우리WON뱅킹 입출금알림: "[출금] (주)아성다이소 13,000원 1002-653-774***계좌 잔액 430,901원 12/25 1..."
    var wooriM = /\[(출금|입금)\]\s*(.+?)\s+([0-9][0-9,]*)\s*원/.exec(flat);
    var wooriWord = /(우리\s*WON\s*뱅킹|우리WON뱅킹|우리\s*원\s*뱅킹|우리은행\s*(?:입출금|출금|입금))/.test(flat);
    if (wooriM && wooriWord) {
      var wDir = wooriM[1] === '입금' ? '수입' : '지출';
      return {
        kind: 'woori', amount: parseInt(String(wooriM[3]).replace(/[^0-9]/g, ''), 10) || 0,
        merchant: cleanNotifMerchant(wooriM[2]), payName: '', method: '계좌이체', bankName: '우리은행',
        direction: wDir, noteBrand: '우리은행 ' + (wDir === '수입' ? '계좌입금' : '계좌출금'),
        // v2.0.9 — 우리WON뱅킹 알림도 마스킹 계좌·계좌 잔액을 별도 필드로 분리(같은 은행 다중 계좌 구별·잔액 연속성 검산용)
        accountMasked: extractMaskedAccount(flat), bankBalance: extractBankBalance(flat)
      };
    }
    // 5) 🏦 전 은행 입출금·이체 알림 (카카오뱅크·토스뱅크·국민·신한·하나·농협·기업·케이뱅크 등)
    var bankN = parseBankNotification(flat, lines);
    if (bankN) return bankN;
    return null;
  }

  /* ------------------------------------------------------------
   * 1-c. 🧠 학습 규칙(WooriAILearningRules) 공통 조회 — 키워드 사전보다 먼저
   * ------------------------------------------------------------ */
  function readNotifRules() {
    var L = window.WooriAILearningRules;
    if (L && typeof L.all === 'function') {
      try { return L.all(); } catch (e) {}
    }
    var O = window.WooriFreeOCR;
    if (O && typeof O.parseRuleObjects === 'function' && typeof O.readRulesFromStorage === 'function') {
      try { return O.parseRuleObjects(O.readRulesFromStorage()); } catch (e2) {}
    }
    return [];
  }
  function findNotifLearned(text, merchant, field, validOptions, rules) {
    var tn = normKey(text || ''), mn = normKey(merchant || '');
    var rl = Array.isArray(rules) ? rules : readNotifRules();
    var L = window.WooriAILearningRules;
    var alt = (L && typeof L.merchantCore === 'function') ? L.merchantCore(merchant || '') : mn;
    if (L && typeof L.findLearned === 'function') {
      try { return L.findLearned(tn, mn, field, validOptions, rl, alt); } catch (e) {}
    }
    var O = window.WooriFreeOCR;
    if (O && typeof O.findLearned === 'function') {
      try { return O.findLearned(tn, mn, field, validOptions, rl); } catch (e2) {}
    }
    return null;
  }

  /* ============================================================
   * 🔁 계좌 간 이체 목적 자동 분류 · 증권/거래소/연금 계좌 학습 (2026-12-30)
   * ============================================================ */
  var BROKER_RE = /(나무증권|NH투자증권|NH나무|NH\s*나무|토스증권|키움증권|미래에셋증권|삼성증권|KB증권|한국투자증권|한투증권|신한투자증권|신한증권|대신증권|메리츠증권|하나증권|유안타증권|교보증권|이베스트투자증권|이베스트|LS증권|카카오페이증권|다올투자증권|현대차증권|SK증권|우리투자증권|흥국증권|DB금융투자|유진투자증권|IBK투자증권|하이투자증권|부국증권|한양증권|케이프투자증권|상상인증권|트레이더스증권|나무)/i;
  var COIN_EX_RE = /(업비트|빗썸|코인원|코빗|바이낸스|OKX|게이트아이오|업홀드|비트파이넥스)/i;
  var ISA_RE = /(ISA|개인종합자산관리)/i;
  var PENSION_RE = /(연금저축|IRP|개인형\s*퇴직연금|개인퇴직연금|퇴직연금|연금\s*계좌|연금\s*납입)/i;
  function transferAliasMap() { try { var o = JSON.parse(localStorage.getItem('transfer_alias_v1') || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  function extractAcctTail(text) {
    var t = String(text || '');
    var m = /\*\*\*?(\d{2,4})|\*\*(\d{2,4})|\((\d{2,4})\)|끝\s*자리\s*(\d{2,4})|(\d{4})\s*(?:으로|로)\s*(?:이체|입금|송금)|계좌\s*(\d{2,4})/.exec(t);
    if (m) return (m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || '');
    return '';
  }
  // 원칙 기반 일반 패턴 — 목록에 없는 새 증권사/거래소/은행도 접미어·구조로 분류한다
  var BROKER_GENERIC_RE = /([가-힣A-Za-z]{1,7}(?:증권|투자증권|금융투자|투자은행|자산운용))/;
  var EXCHANGE_GENERIC_RE = /([가-힣A-Za-z]{1,7}(?:거래소|코인원|코인|가상자산))/;
  function classifyTransferPurpose(text, holder) {
    var t = String(text || ''); var tg = '';
    var purpose = '';
    if (PENSION_RE.test(t)) { purpose = /IRP/i.test(t) ? 'irp' : 'pension'; tg = /IRP/i.test(t) ? 'IRP' : '연금저축'; }
    else if (COIN_EX_RE.test(t) || EXCHANGE_GENERIC_RE.test(t) || /(원화|현금)\s*(?:입금|충전).{0,6}(?:코인|거래소)|가상자산/.test(t)) { purpose = 'coin'; tg = (COIN_EX_RE.exec(t) || EXCHANGE_GENERIC_RE.exec(t) || [''])[0]; }
    else if (BROKER_GENERIC_RE.test(t) || BROKER_RE.test(t)) { purpose = ISA_RE.test(t) ? 'isa' : 'stock'; tg = (BROKER_GENERIC_RE.exec(t) || BROKER_RE.exec(t) || [''])[0]; }
    else if (ISA_RE.test(t)) { purpose = 'isa'; tg = 'ISA'; }
    var byAlias = false;
    if (!purpose) {
      var tail = extractAcctTail(t); var map = transferAliasMap();
      var hit = (tail && map[tail]) || (holder && (map['holder:' + holder] || map[holder])) || null;
      if (!hit) { var ks = Object.keys(map); for (var i = 0; i < ks.length; i++) { var a = map[ks[i]]; if (a && a.name && a.name.length >= 2 && t.indexOf(a.name) >= 0) { hit = a; break; } } }
      if (hit && hit.purpose) { purpose = hit.purpose; tg = hit.name || hit.target || ''; byAlias = true; }
    }
    if (!purpose) return null;
    var labels = { coin: '코인 거래소 이체', stock: '증권 계좌이체', isa: 'ISA 이체', pension: '연금저축 납입', irp: 'IRP 납입' };
    return { purpose: purpose, label: labels[purpose] || '', target: tg || '', byAlias: byAlias, tail: extractAcctTail(t) };
  }
  /** 1회 학습 — 계좌 끝자리/예금주 별칭 → 다음 이체부터 자동 분류 */
  function learnTransferAlias(text, holder, purpose, target) {
    if (!purpose) return '';
    try {
      var map = transferAliasMap(); var tail = extractAcctTail(String(text || '')); var key = '';
      if (tail) { map[tail] = { purpose: purpose, name: target || '', ts: Date.now() }; key = tail; }
      if (holder && holder.replace(/[^가-힣A-Za-z0-9*]/g, '').length >= 2) { map['holder:' + holder] = { purpose: purpose, name: target || '', ts: Date.now() }; if (!key) key = 'holder:' + holder; }
      if (key) { localStorage.setItem('transfer_alias_v1', JSON.stringify(map)); return key; }
    } catch (e) {}
    return '';
  }
  /** 실제 앱 반영: 코인 거래소 → 원화 예수금 / 증권·ISA → 증권 예수금 / 연금저축·IRP → 💼 자산 연금 계좌 */
  function applyTransferDestination(tx) {
    if (!tx || tx.type !== '이체' || !tx.transferPurpose) return null;
    var p = tx.transferPurpose, amt = Math.round(Number(tx.amount) || 0); if (!(amt > 0)) return null;
    var tgt = String(tx.transferTarget || ''); var today = tx.date || todayStr();
    try {
      if (p === 'coin' || p === 'stock' || p === 'isa') {
        var acc = null; var keyName = { coin: '원화 예수금', stock: '예수금', isa: 'ISA 예수금' }[p];
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i); if (!k || k.indexOf('asset_acct_') !== 0) continue;
          try { var o = JSON.parse(localStorage.getItem(k) || 'null'); if (!o) continue; var nm = String(o.name || '');
            if (tgt && nm.indexOf(tgt) >= 0 && (o.kind === 'cash' || /예수금|원화|ISA/.test(nm))) { acc = o; break; }
            if (!tgt && (o.kind === 'cash' && (p === 'isa' ? /ISA/i.test(nm) : /예수금|증권/.test(nm)))) { acc = o; break; }
          } catch (e1) {}
        }
        if (!acc) { acc = { id: 'asset_acct_' + Date.now().toString(36) + Math.floor(Math.random() * 90 + 10), name: (tgt || (p === 'isa' ? 'ISA' : p === 'coin' ? '코인' : '증권')) + ' ' + keyName, kind: 'cash', balance: 0, note: '' }; }
        acc.balance = Math.round((Number(acc.balance) || 0) + amt);
        acc.note = ((acc.note || '') + (acc.note ? ' · ' : '') + '🔗 ' + today + ' ' + (tx.title || '이체') + ' +' + amt.toLocaleString('ko-KR') + '원').slice(-220);
        localStorage.setItem(acc.id, JSON.stringify(acc));
        return { kind: acc.kind === 'cash' ? 'cash' : 'cash', purpose: p, name: acc.name, balance: acc.balance };
      }
      if (p === 'pension' || p === 'irp') {
        var pen = null;
        for (var j = 0; j < localStorage.length; j++) {
          var kk = localStorage.key(j); if (!kk || kk.indexOf('asset_pen_') !== 0 || kk.indexOf('asset_pen_stk_') === 0 || kk.indexOf('asset_pendiv_') === 0) continue;
          try { var po = JSON.parse(localStorage.getItem(kk) || 'null'); if (!po) continue; var pn = String(po.name || '');
            if ((p === 'irp' && /IRP/i.test(pn)) || (p === 'pension' && /연금저축|연금/i.test(pn)) || (tgt && pn.indexOf(tgt) >= 0)) { pen = po; break; }
          } catch (e2) {}
        }
        if (!pen) pen = { id: 'asset_pen_' + Date.now().toString(36) + Math.floor(Math.random() * 90 + 10), name: (p === 'irp' ? 'IRP' : (tgt || '연금저축')), kind: p === 'irp' ? 'irp' : 'saving', company: '', balance: 0, yearPaid: 0, note: '' };
        pen.balance = Math.round((Number(pen.balance) || 0) + amt);
        pen.yearPaid = Math.round((Number(pen.yearPaid) || 0) + amt);
        pen.note = ((pen.note || '') + (pen.note ? ' · ' : '') + '🔗 ' + today + ' ' + (tx.title || '연금 납입') + ' +' + amt.toLocaleString('ko-KR') + '원').slice(-220);
        localStorage.setItem(pen.id, JSON.stringify(pen));
        return { kind: 'pension', purpose: p, name: pen.name, balance: pen.balance };
      }
    } catch (e) {}
    return null;
  }

  /* ⚠️ 증권·은행·코인 거래소 '잔액 부족 / 주문 실패 / 미체결' 알림 — 절대 지출·매수 체결로 기록 금지 (2026-12-30) */
  var ORDER_FAIL_RE = /(잔액\s*부족|잔액부족|예수금\s*부족|예수금부족|주문\s*실패|주문실패|주문\s*거부|주문거부|미체결|매수\s*실패|매수실패|출금가능금액\s*부족|원화\s*부족|원화부족|잔고\s*부족|잔고부족|모으기\s*실패|모으기실패|체결\s*실패|체결실패|거래\s*실패|거래실패|자동\s*매수\s*실패|자동매수\s*실패|자동\s*매수\s*미체결)/;
  var COIN_FAIL_RE = /(업비트|빗썸|코인원|바이낸스|코인|비트코인|이더리움|솔라나|리플|도지|BTC|ETH|SOL|XRP|DOGE|USDT)/i;
  function isOrderFailNotification(text) { return ORDER_FAIL_RE.test(String(text || '')); }
  function handleOrderFailNotification(text, raw) {
    var today = todayStr();
    var t = String(text || ''), rawS = String(raw || t).slice(0, 200);
    var hit = { date: today, raw: rawS, ruleId: '', symbol: '', coin: COIN_FAIL_RE.test(t) };
    try {
      // ⏰ 적립식 자동매수 규칙에 '⚠️ 잔액 부족 미체결' 표시 (체결 확인 전까지 반영 안 함)
      var rules = []; try { rules = JSON.parse(localStorage.getItem('asset_autobuy_v1') || '[]') || []; } catch (e0) {}
      var up = t.toUpperCase();
      var r = rules.find(function (x) { return x && x.active !== false && x.symbol && (up.indexOf(String(x.symbol).toUpperCase().replace(/\.(KS|KQ)$/, '')) >= 0); });
      if (r) { r.failStatus = 'insufficient'; r.failDate = today; r.failText = rawS; r.lastStatus = 'unfilled'; localStorage.setItem('asset_autobuy_v1', JSON.stringify(rules)); hit.ruleId = r.id; hit.symbol = r.symbol; }
    } catch (e1) {}
    try {
      // 🪙 코인 모으기 실패 기록
      if (COIN_FAIL_RE.test(t) || /모으기|자동\s*매수/.test(t)) {
        var arr = []; try { arr = JSON.parse(localStorage.getItem('coin_autobuy_fail_v1') || '[]') || []; } catch (e2) {}
        arr.unshift({ date: today, raw: rawS, ts: Date.now() }); arr = arr.slice(0, 12);
        localStorage.setItem('coin_autobuy_fail_v1', JSON.stringify(arr));
        // 코인 고정비(fplan)에도 표시
        try {
          for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (!k || k.indexOf('fplan_') !== 0) continue;
            try { var fp = JSON.parse(localStorage.getItem(k) || 'null'); if (fp && /코인|비트|이더|업비트|빗썸|코인원|BTC|ETH|SOL|XRP|DOGE/i.test(String(fp.title || '') + ' ' + String(fp.note || ''))) { fp.failStatus = 'insufficient'; fp.failDate = today; fp.failText = rawS; localStorage.setItem(k, JSON.stringify(fp)); hit.coinPlan = fp.title; break; } } catch (e3) {}
          }
        } catch (e4) {}
      }
    } catch (e5) {}
    try { window.__pjsLastOrderFail = hit; } catch (e6) {}
    return hit;
  }

  function parsePaymentMessage(rawInput, opts) {
    opts = opts || {};
    var raw = String(rawInput == null ? '' : rawInput).trim();
    var text = normText(raw);
    var today = /^\d{4}-\d{2}-\d{2}$/.test(opts.today || '') ? opts.today : todayStr();
    var people = Array.isArray(opts.people) && opts.people.length ? opts.people : peopleList();
    var wallets = Array.isArray(opts.wallets) ? opts.wallets : walletList();
    var categories = Array.isArray(opts.categories) && opts.categories.length ? opts.categories : categoryList();
    var methods = Array.isArray(opts.methods) && opts.methods.length ? opts.methods : methodList();
    var O = window.WooriFreeOCR;

    var result = {
      ok: false, raw: raw, source: opts.source || '문자·알림', amount: 0, merchant: '', title: '',
      date: today, hasDate: false, type: '지출', direction: '지출', cancel: false, isCancel: false,
      method: '기타', payName: '', cardName: '', wallet: null, category: '기타', who: people[0] || '사용자 1',
      noteDraft: '', dedupeKey: '', rawKey: normKey(raw), canAutoAdd: false, amountScore: 0,
      isTransfer: false, transferMeta: null, bankName: '', notifKind: '',
      learnedMethod: null, learnedCategory: null,
      installmentMonths: 1, instFree: false, tags: []
    };
    if (!text) return result;
    // 🚫 일반 채팅·설명 문장은 금액이 보여도 결제로 오인식하지 않는다
    if (isChatLikeNotification(text)) { result.looksLikeChat = true; result.canAutoAdd = false; return result; }
    // 🧾 카드 결제예정·청구 안내(실제 결제 아님) → 자동 기입 차단 + '다음 달 카드값 예정' 전용 기록 (#41973)
    if (BILLING_NOTICE_RE.test(text) && !ACTUAL_PAY_RE.test(text)) {
      var bAmt0 = 0;
      var bmAmt = /(?:결제\s*예정\s*금액|청구\s*금액|이용\s*대금|결제\s*금액|사용\s*금액)[^0-9]{0,8}([0-9][0-9,]*)\s*원/.exec(text);
      if (bmAmt) bAmt0 = parseInt(String(bmAmt[1]).replace(/[^0-9]/g, ''), 10) || 0;
      if (!bAmt0) { var afB = extractAmountFallback(text); bAmt0 = afB && afB.value ? afB.value : 0; }
      var bCard = '';
      var bcm = /(신한카드|삼성카드|현대카드|KB국민카드|국민카드|KB카드|롯데카드|하나카드|우리카드|BC카드|비씨카드|NH농협카드|농협카드|씨티카드|카카오뱅크\s*카드|케이뱅크\s*카드|토스뱅크\s*카드|토스카드|신한|삼성|현대|국민|KB|롯데|하나|우리|농협|NH|BC)/.exec(text);
      if (bcm) bCard = normText(bcm[1]).replace(/\s+/g, '');
      var bDate = '';
      var bdm = /(?:결제일|결제\s*예정일|출금\s*예정일|납부\s*예정일|출금일)[^0-9]{0,8}((?:20\d{2}[.\-\/])?\d{1,2}[.\-\/]\d{1,2})/.exec(text);
      if (bdm) bDate = extractDateFallback('결제일 ' + bdm[1], today);
      if (!bDate) bDate = extractDateFallback(text, today);
      result.billingNotice = true;
      result.ok = false;
      result.canAutoAdd = false;
      result.blockedReason = 'billing_notice';
      result.blockedLabel = '카드 청구·결제예정 안내 (실제 결제 아님)';
      result.amount = bAmt0;
      result.cardName = bCard;
      result.title = (bCard ? bCard + ' ' : '') + '결제예정';
      result.merchant = result.title;
      result.date = bDate || today;
      result.hasDate = !!bDate;
      result.type = '지출'; result.direction = '지출';
      result.billingInfo = { card: bCard, amount: bAmt0, payDate: bDate || '', raw: raw.length > 240 ? raw.slice(0, 240) : raw };
      return result;
    }
    // ⚠️ 잔액 부족 / 주문 실패 / 미체결 알림 → 지출·매수 체결로 기록하지 않고 '미체결' 상태만 표시
    if (isOrderFailNotification(text)) {
      result.ok = false; result.canAutoAdd = false; result.orderFail = true; result.blockedReason = 'order_fail';
      result.blockedLabel = '⚠️ 잔액 부족 미체결 (자동 기록 차단)';
      try { result.orderFailInfo = handleOrderFailNotification(text, raw); } catch (eOf) {}
      return result;
    }

    // 🏦 모임통장·세이프박스 자체 입출금 알림은 기본 차단 (본인 계좌에서 월회비 출금·이체는 예외)
    var groupSelfBlocked = isGroupOrSafeSelfNotification(text);

    // 💰 이자 입금(세이프박스·지금 이자 받기·예금이자·결산이자·배당금) → 수입(부수입·기타수입) 자동 기입
    try {
      var ITN = window.WooriInterest;
      if (ITN && typeof ITN.parseInterestDeposit === 'function') {
        var intrN = ITN.parseInterestDeposit(text, today);
        if (intrN && intrN.ok && intrN.amount > 0) {
          result.ok = true;
          result.type = '수입'; result.direction = '수입';
          result.category = intrN.category || '부수입·기타수입';
          result.method = '계좌이체';
          result.amount = intrN.amount; result.amountScore = 95;
          result.merchant = intrN.title; result.title = intrN.title;
          result.noteDraft = (opts.source || '문자·알림') + ' · 💰 이자 입금';
          result.tags = ['이자']; result.notifKind = 'interest';
          var igInt = findIgnoreRuleForNotif(text, result.title || '');
          if (groupSelfBlocked || igInt) {
            result.canAutoAdd = false;
            result.ignored = !!igInt; result.ignoreRule = igInt ? igInt.keyword : '';
            result.blockedReason = groupSelfBlocked ? 'group_account' : 'ignore_notif';
            result.blockedLabel = groupSelfBlocked ? '모임통장·세이프박스 자체 입출금' : '자동등록 안 함 규칙';
          } else result.canAutoAdd = true;
          result.who = people[0] || '사용자 1';
          result.date = today; result.hasDate = false;
          return result;
        }
      }
    } catch (eIntN) {}

    // 실제 알림 4종 전용 포맷(섬섬여수페이 · 삼성월렛 · 우리WON뱅킹 · 결제 취소) 먼저 확인
    var structured = parseStructuredNotification(text);
    var isCancel = detectCancel(text) || !!(structured && structured.cancel);
    var isTransfer = !isCancel && !(structured && structured.direction === '수입') && detectTransfer(text);
    var isDeposit = !isCancel && !isTransfer && ((structured && structured.direction === '수입') || detectDeposit(text));
    var direction = isCancel ? '취소' : (isTransfer ? '이체' : (isDeposit ? '수입' : '지출'));
    var type = isTransfer ? '이체' : (isDeposit ? '수입' : '지출');
    var transferRecipient = isTransfer ? extractTransferRecipient(text) : '';

    var ocr = null;
    if (O && typeof O.parsePaymentText === 'function') {
      try { ocr = O.parsePaymentText(text, { today: today, people: people, wallets: wallets }); } catch (e) { ocr = null; }
    }
    var amtFallback = extractAmountFallback(text);
    var amount = 0, amountScore = 0;
    if (ocr && ocr.amount > 0) {
      amount = Number(ocr.amount) || 0;
      amountScore = Number(ocr.amountScore) || 0;
    }
    if (amtFallback.value > 0 && (!amount || (amountScore < 0 && amtFallback.score > amountScore) || (amtFallback.value !== amount && amtFallback.score >= 15 && amountScore < 15))) {
      amount = amtFallback.value;
      amountScore = amtFallback.score;
    }
    if (!amount && ocr && ocr.amount > 0) amount = ocr.amount;

    var merchant = extractMerchantFallback(text, people);
    if (!merchant && ocr && ocr.merchant) merchant = String(ocr.merchant).trim();
    // #41973 — 가맹점 앞 카드사·브랜드 토큰 / 뒤 조사·문장끝 토큰 제거 (예: "신한카드(1234 스타벅스" → "스타벅스", "에서" → "")
    if (merchant) {
      var mparts = String(merchant).split(/\s+/).filter(Boolean);
      while (mparts.length > 1 && BRAND_RE.test(mparts[0].replace(/\(.*$/, ''))) mparts.shift();
      while (mparts.length && isNoiseToken(mparts[mparts.length - 1], people)) mparts.pop();
      merchant = mparts.join(' ').trim();
    }
    // 'OO페이/카드 결제' 외에 남는 게 없으면 상호명을 비워 둔다 (임의 생성 금지)
    if (merchant && BRAND_RE.test(merchant)) merchant = '';

    var date = (ocr && ocr.date && /^\d{4}-\d{2}-\d{2}$/.test(ocr.date)) ? ocr.date : '';
    // #41973 — 월/일만 있는 알림 날짜가 오래 전(30일 넘게 지남)으로 잡혔으면 오늘과 가까운 연도로 다시 계산(미래 결제일은 아래에서 차단)
    if (date && !/20\d{2}/.test(text) && date < addDaysIso(today, -30)) {
      var fixD = extractDateFallback(text, today);
      if (fixD) date = fixD;
    }
    var hasDate = !!date;
    if (!date) date = extractDateFallback(text, today);
    if (date && date !== today) hasDate = true;

    var method = (ocr && ocr.method) ? ocr.method : '기타';
    var payName = (ocr && ocr.payName) ? String(ocr.payName) : '';
    var cardName = (ocr && ocr.cardName) ? String(ocr.cardName) : '';
    var wallet = (ocr && ocr.wallet) ? ocr.wallet : null;

    // 지역화폐·간편결제·카드 보정
    var compact = normKey(text);
    // 💳 전국 페이·지역화폐 사전(WooriPayDict) — 알림에 적힌 이름(섬섬여수페이·여수페이·동백전·네이버페이…)을 결제수단으로 인식
    var pdM = payDict();
    var payHitM = (structured && structured.kind === 'bank') ? null : (pdM ? pdM.matchText(text) : null);
    if (!payName && payHitM) { payName = payHitM.entry.official; method = payHitM.entry.method || '지역화폐'; }
    if (!payName) {
      var regional = /(여수페이|섬섬여수페이|서울페이|동백전|부산페이|대전사랑카드|인천e음|인천이음|청주페이|제로페이|온누리상품권|지역화폐|지역사랑상품권|지역사랑카드)/;
      var rm = regional.exec(text);
      if (rm) { payName = rm[1]; method = '지역화폐'; }
    }
    if (payName) {
      var pde = pdM && pdM.byName ? pdM.byName(payName) : null;
      if (pde) { payName = pde.official; method = pde.method || method; }
      else if (/(여수페이|서울페이|동백전|부산페이|대전사랑카드|인천e음|인천이음|청주페이|제로페이|온누리|지역화폐|지역사랑|사랑상품권)/.test(payName)) method = '지역화폐';
      else if (/(카카오페이|네이버페이|토스페이|쿠페이|페이코|삼성페이|애플페이|케이페이|K페이|스타벅스)/.test(payName)) method = '간편결제(페이)';
    }
    if (cardName && /체크/.test(cardName)) method = '체크카드';
    if (isTransfer) method = '계좌이체';
    else if (isDeposit) method = '계좌이체';
    else if ((!ocr || method === '기타' || !method) && /(출금|이체|자동이체)/.test(text) && !/(카드|승인|결제)/.test(text)) method = '계좌이체';
    if ((!method || method === '기타') && /(체크)/.test(text)) method = '체크카드';
    if ((!method || method === '기타') && /(신용|카드|승인)/.test(text)) method = '신용카드';
    if (methods.indexOf(method) < 0) method = '기타';

    // 🔎 실제 알림 전용 포맷 결과 적용 (금액·가맹점·결제수단을 정확한 값으로 고정)
    if (structured) {
      result.notifKind = structured.kind || '';
      if (structured.cancel) {
        if (structured.merchant) merchant = structured.merchant;
      } else {
        if (structured.amount > 0) { amount = structured.amount; amountScore = 100; }
        if (structured.merchant) merchant = structured.merchant;
        if (structured.kind === 'bank' && !merchant) merchant = structured.noteBrand || (structured.bankName ? structured.bankName + ' 계좌' : '계좌 거래');
        if (structured.method) method = structured.method;
        if (structured.payName) payName = structured.payName;
        if (structured.cardName) cardName = structured.cardName;
        if (structured.bankName) result.bankName = structured.bankName;
        if (structured.direction === '수입') {
          isTransfer = false; isDeposit = true; type = '수입'; direction = '수입'; method = '계좌이체';
        } else if (structured.direction === '지출') {
          isTransfer = false; isDeposit = false; type = '지출'; direction = '지출';
        }
        // 💳 알림 속 잔액·캐시백·충전 정보
        if (structured.balance != null) result.notifBalance = Number(structured.balance) || 0;
        if (structured.cashback) result.cashback = structured.cashback;
        if (structured.kind === 'pay_topup') { result.payTopup = true; result.fromBank = !!structured.fromBank; result.topupDiscount = Number(structured.topupDiscount) || 0; }
        if (structured.accountMasked) { result.bankAccount = structured.accountMasked; result.accountMasked = structured.accountMasked; }
        if (structured.bankBalance != null) { result.bankBalance = Number(structured.bankBalance) || 0; }
        if (structured.bankName) result.bankName = structured.bankName;
        if (structured.kind === 'pay_cashback') { result.payCashbackDeposit = true; isDeposit = true; type = '수입'; direction = '수입'; category = '부수입·기타수입'; }
        if (structured.accountName) result.bankAccount = structured.accountName;
        if (structured.holder) result.bankHolder = structured.holder;
        if (structured.kind === 'bank') {
          result.bankName = structured.bankName || result.bankName || '';
          result.bankAccount = structured.accountName || result.bankAccount || '';
          result.bankHolder = structured.holder || result.bankHolder || '';
          if (structured.balance != null) result.bankBalance = Number(structured.balance) || 0;
          // 🏦 은행 알림은 결제 가맹점에 '스타벅스' 같은 상호가 있어도 페이 결제가 아니다
          payName = ''; cardName = '';
          method = '계좌이체';
          // 🔁 은행 알림도 '출금이체·송금 완료·계좌로 이체' 문구가 있으면 소비 지출이 아닌 이체(이체/연금 납입/계좌이동·투자)로 분류한다
          var bankTrRe = /(출금이체|입금이체|이체\s*(?:완료|되었|됐|했습니다|했어요)|송금\s*(?:완료|했|되었)|계좌이체\s*(?:완료|했)|(?:으로|로)\s*이체\s*(?:완료|했|됐))/;
          if (bankTrRe.test(text) && !/(카드\s*대금|자동이체\s*결제|결제\s*완료|승인\s*완료)/.test(text) && structured.direction !== '수입') {
            isTransfer = true; isDeposit = false; type = '이체'; direction = '이체'; method = '계좌이체';
          }
        }
        if (structured.bankHolder) result.bankHolder = structured.bankHolder;
        if (structured.bankBalance != null) result.bankBalance = Number(structured.bankBalance) || 0;
      }
    }
    // 🔁 계좌 간 이체 목적 자동 분류 (코인/증권·ISA/연금저축·IRP) — 키워드 + 학습 별칭
    // 🧠 v2.0.9 — 오답노트 재조회 (WooriTrustV202.lookupCorrection 실연결): 사용자가 고친 가맹점 이름을 다시 만나면 그 교정값으로
    try {
      var T9lc = window.WooriTrustV202;
      if (T9lc && typeof T9lc.lookupCorrection === 'function' && merchant) {
        var lc9 = T9lc.lookupCorrection(merchant, 'tx.title');
        if (lc9 && lc9.corrected) merchant = lc9.corrected;
      }
    } catch (eLc9) {}
    if (isTransfer && !isCancel) {
      try {
        var tcp = classifyTransferPurpose(text + ' ' + (result.bankAccount || '') + ' ' + (result.bankHolder || '') + ' ' + (transferRecipient || ''), result.bankHolder || transferRecipient || '');
        if (tcp) { result.transferPurpose = tcp.purpose; result.transferTarget = tcp.target; result.transferPurposeLabel = tcp.label; result.transferByAlias = !!tcp.byAlias; }
      } catch (eTp) {}
    }
    // 🛡️ v2.0.12 (#36) — 페이 충전(pay_topup)에는 알림 원문에서 페이 잔액을 아무리 찾아도 채우지 않는다 (은행 계좌 잔액 오인식 원천 차단)
    if (result.notifBalance == null && payName && !isTransfer && !isDeposit && !result.payTopup) {
      var nbM = extractNotifBalance(text);
      if (nbM != null) result.notifBalance = nbM;
      var cbM = detectCashbackInfo(text);
      if (cbM) result.cashback = cbM;
    }

    // 💸 프로모션 할인·즉시할인·캐시백·포인트 차감이 있으면 실제 결제(차감) 금액을 우선한다
    var discountInfo = null;
    try {
      if (O && typeof O.discountAdjustedAmount === 'function') discountInfo = O.discountAdjustedAmount(text);
    } catch (eDisc) { discountInfo = null; }
    if (discountInfo && discountInfo.amount > 0) { amount = discountInfo.amount; amountScore = 200; }

    // 🔁 할부 개월수 인식 + 🧠 학습 규칙(이 가게는 늘 N개월 할부) — 일시불은 1회
    var instInfo = null;
    try {
      if (O && typeof O.detectInstallment === 'function') instInfo = O.detectInstallment(text);
    } catch (eInst) { instInfo = null; }
    var instMonths = (instInfo && instInfo.months >= 1) ? instInfo.months : 1;
    var instFree = !!(instInfo && instInfo.interestFree);
    if (!isTransfer && !isDeposit && !isCancel && instMonths < 2) {
      var instOpts = (O && Array.isArray(O.INSTALLMENT_OPTIONS)) ? O.INSTALLMENT_OPTIONS : ['1','2','3','4','5','6','7','8','9','10','11','12','13','14','15','16','17','18','19','20','21','22','23','24'];
      var learnedInst = findNotifLearned(text, merchant || '', 'installment', instOpts, readNotifRules());
      if (learnedInst && Number(learnedInst.result) >= 2) instMonths = Math.min(120, Number(learnedInst.result));
    }
    if (instMonths < 2) instMonths = 1;
    // 🏷️ #태그 — 본문의 #태그 + 🧠 학습 규칙(이 가게는 #태그 자동 부착)
    var txTags = [];
    try {
      var learnedTagR = findNotifLearned(text, merchant || '', 'tag', null, readNotifRules());
      txTags = (window.WooriTxUtil && typeof window.WooriTxUtil.mergeTags === 'function')
        ? window.WooriTxUtil.mergeTags(window.WooriTxUtil.extractTags(raw), learnedTagR ? [learnedTagR.result] : [])
        : [];
    } catch (eTag) { txTags = []; }

    // 🧠 학습 규칙(🧠 ai_rule_* / ai_learning_rules)을 기본 키워드보다 먼저 조회 — AI 호출 없이 0원 분류
    var notifRules = readNotifRules();
    if (!isTransfer && !isDeposit && !isCancel) {
      var learnedMethod = findNotifLearned(text, merchant || '', 'method', methods, notifRules);
      if (learnedMethod && learnedMethod.result && methods.indexOf(learnedMethod.result) >= 0) {
        method = learnedMethod.result;
        result.learnedMethod = learnedMethod;
      }
    }

    // 카테고리: 🧠 학습 규칙 최우선 → 없으면 무료 OCR 키워드 분류  — 이체는 예산 제외 '이체'로 고정
    var category = isTransfer ? (result.transferPurpose ? ((result.transferPurpose === 'pension' || result.transferPurpose === 'irp') ? '연금 납입' : '계좌이동/투자') : '이체') : (isDeposit ? '부수입·기타수입' : '기타');
    if (result.payTopup) { category = '이체'; type = '이체'; direction = '이체'; }
    if (!isDeposit && !isTransfer && !isCancel && !result.payTopup) {
      var learnedCat = findNotifLearned(text, merchant || '', 'category', categories, notifRules);
      if (learnedCat && learnedCat.result && categories.indexOf(learnedCat.result) >= 0) {
        category = learnedCat.result;
        result.learnedCategory = learnedCat;
      } else if (O && typeof O.classifyCategory === 'function') {
        try {
          var cls = O.classifyCategory((merchant || '') + '\n' + text, merchant || '', notifRules, categories);
          if (cls && cls.category && categories.indexOf(cls.category) >= 0) category = cls.category;
          if (cls && cls.byRule && cls.rule) result.learnedCategory = cls.rule;
          if (cls && cls.community) result.communityCategory = true;
        } catch (e) {}
      }
    }
    if (isCancel) {
      // 결제 취소 알림은 지출로 기입하지 않는다 (미리보기에서만 보여 준다)
      result.canAutoAdd = false;
    }

    var who = (ocr && ocr.who) ? ocr.who : (people[0] || '사용자 1');
    var brand = isTransfer ? '계좌이체' : ((structured && structured.noteBrand) || payName || cardName || method);
    var noteDraft = isTransfer
      ? ((opts.source || '문자·알림') + ' · 계좌이체' + (transferRecipient ? ' → ' + transferRecipient : '') + (result.transferPurpose ? (' · 🎯 ' + result.transferPurposeLabel + (result.transferTarget ? ' (' + result.transferTarget + ')' : '') + (result.transferByAlias ? ' · 학습된 별칭' : '')) : ''))
      : ((opts.source || '문자·알림') + ' · ' + brand);
    if (discountInfo && discountInfo.discount > 0) {
      noteDraft += ' · 할인 ' + Number(discountInfo.discount).toLocaleString('ko-KR') + '원' + (discountInfo.base ? ' (총 ' + Number(discountInfo.base).toLocaleString('ko-KR') + '원)' : '');
    }
    if (result.notifBalance != null && payName && result.notifKind !== 'pay_topup') {
      noteDraft += ' · 잔액 ' + Number(result.notifBalance).toLocaleString('ko-KR') + '원';
    }
    if (result.cashback && (result.cashback.amount > 0 || result.cashback.pct > 0) && structured && structured.kind === 'pay') {
      noteDraft += ' · 💰 캐시백 ' + (result.cashback.amount > 0 ? Number(result.cashback.amount).toLocaleString('ko-KR') + '원 ' : (result.cashback.pct + '% ')) + '적립 예정';
    }
    if (result.payTopup) noteDraft = (opts.source || '문자·알림') + ' · ' + (payName || '페이') + ' 충전' + (result.topupDiscount > 0 ? ' (보너스 ' + Number(result.topupDiscount).toLocaleString('ko-KR') + '원)' : '');
    if (!isTransfer && !isDeposit && !isCancel && instMonths >= 2) {
      noteDraft += ' · 🔁 ' + instMonths + '개월 할부' + (instFree ? ' (무이자)' : '');
    }
    for (var tgI = 0; tgI < txTags.length; tgI++) noteDraft += ' · #' + txTags[tgI];

    var amountOut = Math.max(0, Math.round(Number(amount) || 0));
    // 이체는 받는 사람 이름을 제목으로 삼는다 (예: "아내에게 50만원 보냄" → "아내에게 이체")
    var transferTitle = transferRecipient ? (transferRecipient + '에게 이체') : (result.transferPurpose ? (((result.transferTarget || '') + ' ' + (result.transferPurposeLabel || '계좌이체')).trim()) : (merchant || '계좌이체'));
    result.amount = amountOut;
    result.amountScore = amountScore;
    // 🛡️ v2.0.9 — 확신 없는 값은 추측하지 않고 1줄 되묻기 (WooriTrustV202.uncertainField 실연결)
    try {
      var T9uf = window.WooriTrustV202;
      if (T9uf && typeof T9uf.uncertainField === 'function') {
        // amountScore 척도는 0~200 — 10 이상이면 금액을 제대로 찾은 것으로 보고 확신 1, 그 미만만 불확실로 본다
        result.fieldTrust = T9uf.uncertainField('금액', amountOut, (Number(amountScore) || 0) >= 10 ? 1 : (Number(amountScore) || 0) / 20);
        if (result.fieldTrust && result.fieldTrust.ok === false) result.uncertainAsk = result.fieldTrust.ask;
      }
    } catch (eUf9) {}
    result.merchant = merchant;
    result.title = isTransfer ? transferTitle : (merchant || (isDeposit ? '입금' : ''));
    result.date = date || today;
    result.hasDate = hasDate;
    result.type = type;
    result.direction = direction;
    result.cancel = isCancel;
    result.isCancel = isCancel;
    result.isTransfer = isTransfer;
    result.method = method;
    result.payName = payName;
    result.cardName = cardName;
    result.bankName = result.bankName || '';
    result.notifKind = result.notifKind || '';
    result.wallet = wallet;
    result.category = category;
    result.who = who;
    result.noteDraft = noteDraft;
    result.installmentMonths = instMonths;
    result.instFree = instFree;
    result.tags = txTags;
    if (discountInfo) result.discountInfo = discountInfo;
    if (isTransfer) {
      result.transferMeta = {
        direction: transferRecipient ? (transferRecipient + '에게 보냄') : '계좌이체',
        fromRef: '', toRef: '',
        fromLabel: '', toLabel: transferRecipient || '',
        amount: amountOut, balanceApplied: false, applied: [], appliedAt: ''
      };
    }
    result.ok = result.amount > 0;
    // 📅 미래 날짜(오늘+2일 이상) 자동 기입 차단 → 확인 대기 (#41973)
    var futureBlocked = false;
    if (result.date && result.date > addDaysIso(today, 2)) {
      futureBlocked = true;
      result.blockedReason = 'future_date';
      result.blockedLabel = '미래 날짜 — 결제일·예정일 확인 필요';
    }
    // 🔕 학습 규칙 ignore_notif ('모임통장 알림 자동등록 막아줘' · 1탭 차단) — 원문·가맹점에 걸리면 자동 기입 차단
    var ignoreHit = findIgnoreRuleForNotif(text, merchant || result.title || '');
    if (groupSelfBlocked) { result.blockedReason = 'group_account'; result.blockedLabel = '모임통장·세이프박스 자체 입출금'; }
    if (ignoreHit) { result.ignored = true; result.ignoreRule = ignoreHit.keyword; result.blockedReason = 'ignore_notif'; result.blockedLabel = '자동등록 안 함 규칙'; }
    if (result.payTopup) { result.title = result.title || ((payName || '페이') + ' 충전'); result.noteDraft = noteDraft; result.walletApplied = true; result.type = '이체'; result.direction = '이체'; result.category = '이체'; }
    result.futureBlocked = futureBlocked;
    result.canAutoAdd = result.ok && !isCancel && !futureBlocked && (!!result.title || !!result.payTopup) && !groupSelfBlocked && !ignoreHit;
    if (result.payTopup) {
      // 🏦 v2.0.6 — 은행 [출금] 페이충전은 '지출 0원 · 페이 충전 이동' — 가계부 지출 중복키(방향=지출)로 쓰지 않는다
      result.direction = '이체';
      result.dedupeKey = result.amount + '|' + normKey(result.merchant) + '|' + normKey(brand) + '|충전이동';
    } else {
      result.dedupeKey = result.amount + '|' + normKey(result.merchant) + '|' + normKey(brand) + '|' + direction;
    }
    return result;
  }

  /* ------------------------------------------------------------
   * 2. 중복 방지 · 설정 · 토스트
   * ------------------------------------------------------------ */
  function readSeen() {
    try {
      var arr = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function pruneSeen(arr, now) {
    return (arr || []).filter(function (x) { return x && x.ts && (now - x.ts) < 24 * 3600 * 1000; });
  }
  function isDuplicate(p, nowMs) {
    if (!p) return false;
    var now = nowMs || Date.now();
    var arr = pruneSeen(readSeen(), now);
    var pAmt = Math.round(Number(p.amount) || 0);
    var pCore = normMerchantCore(p.merchant || p.title || '');
    var pDir = p.direction || p.type || '';
    for (var i = 0; i < arr.length; i++) {
      var x = arr[i];
      if (!x || (now - x.ts) > DEDUPE_WINDOW_MS) continue;
      if (x.k && p.dedupeKey && x.k === p.dedupeKey) return true;
      if (x.t && p.rawKey && x.t === p.rawKey) return true;
      // 🔁 동시 다발 중복(예: 삼성월렛 13,000원 + 우리WON뱅킹 출금 13,000원) —
      //    같은 날짜·같은 금액·유사 가맹점(주/㈜·공백 정규화 후 포함 관계)·같은 방향이면 1건만 기록
      if (x.a && pAmt && Number(x.a) === pAmt && x.d && p.date && x.d === p.date) {
        var dirOk = !x.dir || !pDir || x.dir === pDir;
        if (dirOk && sameMerchantCore(x.m, pCore)) return true;
      }
    }
    // 🛡️ v2.0.9 — 10분 이내 동일 금액·가맹점 기존 기록 차단 (WooriTrustV202.isWithin10MinDup 실연결)
    try {
      var T9d = window.WooriTrustV202;
      if (T9d && typeof T9d.isWithin10MinDup === 'function' && pAmt > 0) {
        var pOcc9 = Number(p.__occurredAtMs) || 0;
        var pObj9 = { amount: pAmt, title: p.merchant || p.title || '', date: p.date || '', occurredAtMs: pOcc9, meta: { merchantNorm: p.merchant || p.title || '' } };
        for (var di9 = 0; di9 < localStorage.length; di9++) {
          var dk9 = localStorage.key(di9);
          if (!dk9 || dk9.indexOf('tx_') !== 0) continue;
          var dt9 = null; try { dt9 = JSON.parse(localStorage.getItem(dk9)); } catch (eDt9) { continue; }
          if (!dt9 || dt9.deleted) continue;
          var dm9 = (dt9.meta && typeof dt9.meta === 'object') ? dt9.meta : {};
          if (dm9.internalTransfer || !dm9.occurredAtMs) continue;
          if (String(dt9.type || '') !== String(p.type || '지출')) continue;
          if (!pOcc9) { if (String(dt9.date || '') === String(p.date || '') && T9d.isWithin10MinDup(Object.assign({}, dt9, { occurredAtMs: dm9.occurredAtMs }), Object.assign({}, pObj9, { occurredAtMs: dm9.occurredAtMs }))) return true; continue; }
          if (T9d.isWithin10MinDup(Object.assign({}, dt9, { occurredAtMs: dm9.occurredAtMs }), pObj9)) return true;
        }
      }
    } catch (eDup9) {}
    return false;
  }
  function markSeen(p, nowMs) {
    if (!p) return;
    var now = nowMs || Date.now();
    var arr = pruneSeen(readSeen(), now);
    arr.push({
      k: p.dedupeKey || '', t: p.rawKey || '', ts: now,
      a: Math.round(Number(p.amount) || 0),
      m: normMerchantCore(p.merchant || p.title || ''),
      d: p.date || '',
      dir: p.direction || p.type || ''
    });
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(arr.slice(-80))); } catch (e) {}
  }
  function isAutoEnabled() {
    try {
      var v = localStorage.getItem(AUTO_KEY);
      return v === null ? true : v === '1';
    } catch (e) { return true; }
  }
  function setAutoEnabled(on, opts) {
    var enabled = !!on;
    try { localStorage.setItem(AUTO_KEY, enabled ? '1' : '0'); } catch (e) {}
    try {
      var t = $('notifAutoToggle');
      if (t) t.checked = enabled;
    } catch (e2) {}
    callNative('setAutoEnabled', { enabled: enabled });
    if (!opts || !opts.silent) showToast(enabled ? '🔔 결제 알림 자동 기입을 켰어요' : '🔕 결제 알림 자동 기입을 껐어요');
  }

  /* ------------------------------------------------------------
   * 2-b. 🔕 알림 자동등록 차단(ignore_notif) · 바로/확인 후 기입 · 대기함 (2026-12-27)
   * ------------------------------------------------------------ */
  function findIgnoreRuleForNotif(text, merchant) {
    var rules = readNotifRules();
    var L = window.WooriAILearningRules;
    if (L && typeof L.findIgnoreRule === 'function') {
      try { var hit = L.findIgnoreRule(text || '', merchant || '', rules); if (hit) return hit; } catch (e) {}
    }
    var tn = normKey(text || ''), mn = normKey(merchant || '');
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (!r || !/^(?:ignore_notif|no_notif|notif_ignore)$/i.test(String(r.field || ''))) continue;
      var kw = normKey(r.keyword || '');
      if (kw.length < 2) continue;
      if (tn.indexOf(kw) >= 0 || (mn && mn.indexOf(kw) >= 0)) return { keyword: String(r.keyword || ''), slug: r.slug || '', field: 'ignore_notif' };
    }
    return null;
  }

  /** 알림 원문에서 1탭 차단에 쓸 통장·계좌 키워드를 동적으로 뽑는다 (계좌번호 하드코딩 없음) */
  function extractAccountKeywords(rawText, parsed) {
    var s = normText(String(rawText || ''));
    var out = [];
    function add(kw) { kw = String(kw || '').replace(/\s+/g, ' ').trim(); if (kw.length >= 2 && out.indexOf(kw) < 0) out.push(kw); }
    var m;
    var reAcct = /(세이프박스\s*모임\s*통장|세이프박스|모임\s*통장|[가-힣A-Za-z]{2,10}\s*(?:통장|계좌|카드|페이|뱅크|박스))\s*[\(\（]?\s*([0-9]{2,6})?/g;
    while ((m = reAcct.exec(s))) {
      var nm = String(m[1] || '').replace(/\s+/g, ' ').trim();
      var num = String(m[2] || '');
      if (num) add(nm + '(' + num + ')'); else add(nm);
    }
    out = out.filter(function (k) {
      return !/^(?:카카오뱅크|카뱅|토스뱅크|케이뱅크|우리WON뱅킹|우리\s*WON\s*뱅킹|우리은행|신한은행|국민은행|KB국민은행|하나은행|농협은행|기업은행|IBK기업은행|입출금)/i.test(k);
    });
    if (parsed) {
      var merch = String(parsed.merchant || parsed.title || '').replace(/\s+/g, ' ').trim();
      if (merch && merch.length >= 2 && !BRAND_RE.test(merch)) add(merch);
    }
    return out.slice(0, 4);
  }
  function isAccountKeyword(kw) {
    return /(?:통장|계좌|카드|박스|뱅크)\s*[\(\（]?\d|(?:통장|계좌|카드|박스)\s*$/i.test(String(kw || ''));
  }

  function getAutoMode() {
    try { var v = localStorage.getItem(MODE_KEY); return v === 'confirm' ? 'confirm' : 'auto'; } catch (e) { return 'auto'; }
  }
  function refreshModeUI() {
    var m = getAutoMode();
    var a = $('notifModeAuto'), c = $('notifModeConfirm');
    if (a) { a.classList.toggle('active', m === 'auto'); a.setAttribute('aria-pressed', m === 'auto' ? 'true' : 'false'); }
    if (c) { c.classList.toggle('active', m === 'confirm'); c.setAttribute('aria-pressed', m === 'confirm' ? 'true' : 'false'); }
    var hint = $('notifModeHint');
    if (hint) hint.textContent = m === 'confirm' ? '새 결제 알림은 바로 넣지 않고 아래 확인 후 기입 대기함에 담아 둬요.' : '결제 알림이 오면 확인 없이 가계부에 바로 기입해요.';
  }
  function setAutoMode(mode, opts) {
    var m = mode === 'confirm' ? 'confirm' : 'auto';
    try { localStorage.setItem(MODE_KEY, m); } catch (e) {}
    refreshModeUI();
    if (!opts || !opts.silent) showToast(m === 'confirm' ? '확인 후 기입 모드로 바꿨어요' : '바로 자동 기입 모드로 바꿨어요');
  }

  function readPendingReview() {
    try { var arr = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); return Array.isArray(arr) ? arr : []; } catch (e) { return []; }
  }
  function writePendingReview(arr) {
    try { localStorage.setItem(PENDING_KEY, JSON.stringify((arr || []).slice(0, 30))); } catch (e) {}
    renderPendingReview();
    updateQueueNote();
  }
  function queueForReview(parsed, rawText) {
    var arr = readPendingReview();
    var rk = (parsed && parsed.rawKey) || '';
    if (rk && arr.some(function (x) { return x && x.parsed && x.parsed.rawKey === rk; })) return false;
    arr.push({ id: 'pr_' + base36(), ts: Date.now(), parsed: parsed, text: String(rawText || ''), keywords: extractAccountKeywords(rawText, parsed) });
    writePendingReview(arr);
    return true;
  }
  var RECENT_MAX = 10, RECENT_DAYS = 7, RECENT_SHOW = 3;
  var recentExpanded = false;
  function pruneRecentAuto(arr) {
    // 🧹 최근 7일 이내 & 최대 10건까지만 자동 유지 — 오래된 기록은 자동 삭제
    var cutoff = Date.now() - RECENT_DAYS * 86400000;
    var list = (arr || []).filter(function (x) { return x && (Number(x.ts) || 0) >= cutoff; });
    list.sort(function (a, b) { return (Number(b.ts) || 0) - (Number(a.ts) || 0); });
    return list.slice(0, RECENT_MAX);
  }
  function readRecentAuto() {
    var arr = [];
    try { arr = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    var pruned = pruneRecentAuto(arr);
    if (pruned.length !== arr.length) { try { localStorage.setItem(RECENT_KEY, JSON.stringify(pruned)); } catch (e2) {} }
    return pruned;
  }
  function writeRecentAuto(arr) {
    var pruned = pruneRecentAuto(arr);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(pruned)); } catch (e) {}
    renderRecentAuto();
  }
  function pushRecentAuto(parsed, rawText, tx) {
    var kws = extractAccountKeywords(rawText, parsed);
    var ent = {
      id: 'ra_' + base36(), ts: Date.now(), label: shareConfirmLabel(parsed),
      title: parsed.title || parsed.merchant || '', amount: Math.round(Number(parsed.amount) || 0),
      type: parsed.type || '지출', date: parsed.date || '', keywords: kws, txId: (tx && tx.id) || '',
      blockKw: kws[0] || '', isAccount: !!(kws[0] && isAccountKeyword(kws[0]))
    };
    var arr = readRecentAuto();
    arr.unshift(ent);
    writeRecentAuto(arr);
  }
  /* 🧾 다음 달 카드값 예정 — 청구·결제예정 안내에서 뽑은 카드별 예정 금액·결제일 (가계부 지출과 분리 저장) */
  function readBillingUpcoming() {
    try { var a = JSON.parse(localStorage.getItem(BILLING_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function writeBillingUpcoming(arr) {
    try { localStorage.setItem(BILLING_KEY, JSON.stringify((arr || []).slice(0, 30))); } catch (e) {}
    try { if (typeof window.__pjsRenderBillingUpcoming === 'function') window.__pjsRenderBillingUpcoming(); } catch (e2) {}
  }
  function recordCardBillingUpcoming(parsed) {
    try {
      var bi = parsed && parsed.billingInfo; if (!bi) return false;
      var card = String(bi.card || '').trim(), amount = Math.round(Number(bi.amount) || 0), payDate = String(bi.payDate || '').trim();
      if (!(amount > 0) && !card) return false;
      var arr = readBillingUpcoming();
      var key = card + '|' + amount + '|' + payDate;
      for (var i = 0; i < arr.length; i++) { if (arr[i] && arr[i].key === key) { arr[i].at = Date.now(); arr[i].raw = bi.raw || ''; writeBillingUpcoming(arr); return true; } }
      arr.unshift({ id: 'cb_' + base36(), key: key, card: card, amount: amount, payDate: payDate, raw: bi.raw || '', at: Date.now() });
      writeBillingUpcoming(arr);
      return true;
    } catch (e) { return false; }
  }
  function removeBillingUpcoming(id) {
    var arr = readBillingUpcoming().filter(function (x) { return x && x.id !== id; });
    writeBillingUpcoming(arr);
  }
  function addNotifIgnoreRule(keyword, opts) {
    var kw = String(keyword || '').trim();
    if (kw.length < 2) return false;
    var L = window.WooriAILearningRules;
    if (L && typeof L.addIgnoreRule === 'function') { try { L.addIgnoreRule(kw); } catch (e) {} }
    else {
      try {
        var slug = '명령_ignore_notif_' + kw.replace(/[^\p{L}\p{N}_-]+/gu, '_');
        localStorage.setItem('ai_rule_' + slug, JSON.stringify({ slug: slug, title: kw + ' → 알림 자동등록 안 함', value: kw + ' 알림은 앞으로 자동등록하지 않는다.', source: 'manual', field: 'ignore_notif', keyword: kw, result: '차단', updatedAt: new Date().toISOString() }));
      } catch (e2) {}
    }
    refreshIgnoreUI();
    if (!opts || !opts.silent) showToast('"' + kw + '" 알림은 앞으로 자동등록하지 않아요');
    return true;
  }
  function removeNotifIgnoreRule(keyword, opts) {
    var kw = String(keyword || '').trim();
    if (!kw) return 0;
    var n = 0;
    var L = window.WooriAILearningRules;
    if (L && typeof L.removeIgnoreRule === 'function') { try { n = L.removeIgnoreRule(kw); } catch (e) {} }
    refreshIgnoreUI();
    if (!opts || !opts.silent) showToast(n > 0 ? ('"' + kw + '" 알림 자동등록 차단을 풀었어요') : '차단 규칙을 찾지 못했어요');
    return n;
  }
  function refreshIgnoreUI() {
    var box = $('notifIgnoreChips');
    if (!box) return;
    var L = window.WooriAILearningRules;
    var list = (L && typeof L.listIgnoreRules === 'function') ? L.listIgnoreRules() : [];
    if (!list.length) {
      box.innerHTML = '<span class="notif-ignore-empty">아직 차단한 알림이 없어요</span>';
      return;
    }
    box.innerHTML = list.map(function (r) {
      return '<button type="button" class="pill-chip" data-ign-del="' + esc(r.keyword) + '"><span class="uic-label">' + esc(r.keyword) + '</span><span class="notif-chip-x" aria-hidden="true">✕</span></button>';
    }).join('');
    box.querySelectorAll('[data-ign-del]').forEach(function (b) {
      b.onclick = function () { removeNotifIgnoreRule(b.getAttribute('data-ign-del')); };
    });
  }
  function renderPendingReview() {
    var box = $('notifPendingBox'), list = $('notifPendingList'), cnt = $('notifPendingCount');
    if (!box || !list) return;
    var arr = readPendingReview();
    if (!arr.length) { box.style.display = 'none'; list.innerHTML = ''; if (cnt) cnt.textContent = ''; return; }
    box.style.display = '';
    if (cnt) cnt.textContent = arr.length + '건';
    list.innerHTML = arr.map(function (it) {
      var p = it.parsed || {};
      var kws = Array.isArray(it.keywords) && it.keywords.length ? it.keywords : extractAccountKeywords(it.text || '', p);
      var blockKw = kws[0] || '';
      var lbl = (blockKw && isAccountKeyword(blockKw)) ? '이 통장 자동등록 안 함' : '이 알림 자동등록 안 함';
      var meta = [p.date || '', p.category || '기타', p.method || '기타'].filter(Boolean).join(' · ');
      return '<div class="notif-pending-item" data-notif-pending="' + esc(it.id) + '">' +
        '<div><div class="notif-pending-title">' + esc(shareConfirmLabel(p)) + '</div>' +
        '<div class="notif-pending-meta">' + esc(meta) + '</div></div>' +
        '<div class="notif-pending-actions">' +
          '<button type="button" class="btn-primary" data-pending-act="add" data-pending-id="' + esc(it.id) + '">등록</button>' +
          '<button type="button" class="btn-soft danger" data-pending-act="block" data-pending-id="' + esc(it.id) + '" data-block-kw="' + esc(blockKw) + '">' + lbl + '</button>' +
          '<button type="button" class="btn-soft" data-pending-act="skip" data-pending-id="' + esc(it.id) + '">건너뛰기</button>' +
        '</div>' +
      '</div>';
    }).join('');
    list.querySelectorAll('[data-pending-act]').forEach(function (b) {
      b.onclick = function () { onPendingAction(b.getAttribute('data-pending-act'), b.getAttribute('data-pending-id'), b.getAttribute('data-block-kw')); };
    });
  }
  function renderRecentAuto() {
    var box = $('notifRecentBox'), list = $('notifRecentList');
    if (!box || !list) return;
    var arr = readRecentAuto();
    if (!arr.length) { box.style.display = 'none'; list.innerHTML = ''; return; }
    box.style.display = '';
    // 🧹 v2.0.9 — 10분 이내 동일 금액·가맹점 중복 알림은 표시에서 1건으로 합쳐 보여 준다 (WooriTrustV202.dedupeTransactions 실연결)
    var arrView = arr;
    try {
      var T9r = window.WooriTrustV202;
      if (T9r && typeof T9r.dedupeTransactions === 'function' && arr.length > 1) {
        var wrapped = arr.map(function (r) { return { __r: r, amount: Number(r.amount) || 0, title: r.title || '', date: r.date || '', ts: Number(r.ts) || 0 }; });
        var dd = T9r.dedupeTransactions(wrapped);
        arrView = dd.map(function (w) { var r = w.__r; if (w._dupCount > 1) r._dupCount = w._dupCount; return r; });
      }
    } catch (eDd9) { arrView = arr; }
    // 📱 기본은 최근 3건만 · [▼ 더보기]를 누르면 최대 10건 안에서 펼침 (모달이 한눈에 들어오게)
    var shown = recentExpanded ? arrView : arrView.slice(0, RECENT_SHOW);
    list.innerHTML = shown.map(function (r) {
      var lbl = r.isAccount ? '이 통장 자동등록 안 함' : '이 알림 자동등록 안 함';
      var dupTxt = (r._dupCount > 1) ? ' <span style="font-size:10.5px;font-weight:800;color:var(--quiet,#5B6170);">×' + r._dupCount + ' 합침</span>' : '';
      return '<div class="notif-recent-item" data-notif-recent="' + esc(r.id) + '">' +
        '<div class="notif-pending-title">' + esc(r.label || r.title || '') + dupTxt + '</div>' +
        '<button type="button" class="btn-soft danger" data-recent-block="' + esc(r.id) + '" data-block-kw="' + esc(r.blockKw || '') + '" title="결제가 아닌 알림이면 앞으로 자동 기입하지 않고 이 내역도 지워요">🚫 결제 아님</button>' +
      '</div>';
    }).join('');
    if (arrView.length > RECENT_SHOW) {
      var more = document.createElement('button');
      more.type = 'button'; more.id = 'notifRecentMoreBtn';
      more.className = 'btn-soft';
      more.style.cssText = 'align-self:center;height:34px;padding:0 14px;font-size:12px;font-weight:800;border-radius:999px;margin-top:2px;';
      more.textContent = recentExpanded ? '▲ 접기' : '▼ 더보기 (' + (arrView.length - RECENT_SHOW) + '건)';
      more.onclick = function () { recentExpanded = !recentExpanded; renderRecentAuto(); };
      list.appendChild(more);
    }
    // 🛟 v2.0.9 — 자동 기입 직전 복구점으로 되돌리기 (WooriTrustV202.listSnapshots/restoreSnapshot 실연결)
    try {
      var T9s = window.WooriTrustV202;
      if (T9s && typeof T9s.listSnapshots === 'function' && typeof T9s.restoreSnapshot === 'function') {
        var snaps = T9s.listSnapshots();
        if (snaps && snaps.length) {
          var lastS = snaps[snaps.length - 1];
          var rb = document.createElement('button');
          rb.type = 'button'; rb.id = 'notifRestoreSnapshotBtn'; rb.className = 'btn-soft';
          rb.style.cssText = 'align-self:stretch;height:34px;padding:0 12px;font-size:12px;font-weight:800;border-radius:10px;margin-top:4px;';
          rb.textContent = '🛟 직전 복구점으로 되돌리기 (' + (snaps.length) + '개 · ' + (lastS.reason || '자동 복구점') + ')';
          var armed = false;
          rb.onclick = function () {
            if (!armed) { armed = true; rb.textContent = '한 번 더 누르면 되돌려요 — ' + (lastS.reason || '자동 복구점'); return; }
            try {
              if (window.WooriTrust209 && typeof window.WooriTrust209.restoreLatestSnapshot === 'function') window.WooriTrust209.restoreLatestSnapshot();
              else T9s.restoreSnapshot(lastS.id);
            } catch (eRs) {}
            renderRecentAuto();
            try { showToast('🛟 직전 복구점으로 되돌렸어요'); } catch (eT) {}
          };
          list.appendChild(rb);
        }
      }
    } catch (eSn9) {}
    list.querySelectorAll('[data-recent-block]').forEach(function (b) {
      b.onclick = function () { onRecentBlock(b.getAttribute('data-recent-block'), b.getAttribute('data-block-kw')); };
    });
  }
  function onPendingAction(act, id, blockKw) {
    var arr = readPendingReview();
    var idx = -1;
    for (var i = 0; i < arr.length; i++) { if (arr[i] && arr[i].id === id) { idx = i; break; } }
    if (idx < 0) return;
    var it = arr[idx];
    var p = it.parsed || {};
    if (act === 'add') {
      if (isDuplicate(p)) { showToast('이미 10분 안에 등록한 같은 결제예요'); }
      else {
        var pendN0 = readPayPending().length;
        try { if (window.WooriTrust209 && typeof window.WooriTrust209.beforeAutoEntry === 'function') window.WooriTrust209.beforeAutoEntry(p); } catch (eSn0) {}
        var tx = addTxFromParsed(p, { note: p.noteDraft });
        if (tx) {
          pushRecentAuto(p, it.text || '', tx); showToast('✅ 가계부에 등록했어요: ' + shareConfirmLabel(p));
          try { if (window.WooriTrust209 && typeof window.WooriTrust209.afterAutoEntry === 'function') window.WooriTrust209.afterAutoEntry(tx, p, it.text || '', null); } catch (eAn0) {}
        }
        else if (readPayPending().length > pendN0) { showToast('❓ 누구 페이인지 1탭으로 골라 주세요: ' + shareConfirmLabel(p)); }
        else { showToast('가계부에 등록하지 못했어요'); return; }
      }
      arr.splice(idx, 1);
      writePendingReview(arr);
    } else if (act === 'block') {
      var kw = String(blockKw || '').trim() || (extractAccountKeywords(it.text || '', p)[0] || '');
      if (kw.length >= 2) addNotifIgnoreRule(kw, { silent: true });
      arr.splice(idx, 1);
      writePendingReview(arr);
      showToast(kw ? ('"' + kw + '" 알림은 앞으로 자동등록하지 않아요') : '알림을 건너뛰었어요');
    } else if (act === 'skip') {
      arr.splice(idx, 1);
      writePendingReview(arr);
      showToast('이 알림은 건너뛰었어요');
    }
  }
  function onRecentBlock(id, blockKw) {
    var arr = readRecentAuto();
    var hit = null;
    for (var i = 0; i < arr.length; i++) { if (arr[i] && arr[i].id === id) { hit = arr[i]; break; } }
    var kw = String(blockKw || '').trim() || (hit && hit.blockKw) || '';
    if (kw.length < 2) kw = String((hit && (hit.title || '')) || '').trim();
    if (kw.length < 2) { showToast('차단할 키워드를 찾지 못했어요'); return; }
    addNotifIgnoreRule(kw, { silent: true });
    // 🚫 결제 아님 — 이 알림으로 잘못 기입된 가계부 내역도 함께 삭제
    try { if (hit && hit.txId) localStorage.removeItem(hit.txId); } catch (eDt) {}
    arr = arr.filter(function (x) { return x && x.id !== id; });
    writeRecentAuto(arr);
    try { if (typeof window.__pjsAfterNotifTxRemoved === 'function') window.__pjsAfterNotifTxRemoved(); } catch (eR) {}
    showToast('🚫 결제 아님으로 처리했어요 — "' + kw + '" 알림은 다시 기입하지 않아요');
  }
  function onIgnoreAddClick() {
    var inp = $('notifIgnoreInput');
    var kw = inp ? String(inp.value || '').trim() : '';
    if (kw.length < 2) { showToast('차단할 통장·알림 이름을 2글자 이상 입력해 주세요'); if (inp) { try { inp.focus(); } catch (e) {} } return; }
    addNotifIgnoreRule(kw);
    if (inp) inp.value = '';
  }

  function showToast(text) {
    try {
      if (window.WooriAppHooks && typeof window.WooriAppHooks.toast === 'function') { window.WooriAppHooks.toast(text); return; }
      if (typeof window.__pocketToast === 'function') { window.__pocketToast(text); return; }
    } catch (e) {}
    var el = document.getElementById('notifFallbackToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'notifFallbackToast';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;bottom:calc(90px + var(--pjs-sysnav, 0px));transform:translateX(-50%);max-width:calc(100vw - 28px);box-sizing:border-box;background:rgb(17 24 39 / .94);color:#fff;font-size:13px;font-weight:700;line-height:1.4;padding:10px 16px;border-radius:16px;z-index:9999;text-align:center;white-space:normal;word-break:keep-all;overflow-wrap:anywhere;';
      document.body.appendChild(el);
    }
    el.textContent = text || '';
    el.style.display = 'block';
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.style.display = 'none'; }, 2600);
  }

  /* ------------------------------------------------------------
   * 3. Capacitor 네이티브 브리지
   * ------------------------------------------------------------ */
  function nativePlugin() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      if (cap.Plugins && cap.Plugins.NotificationLedger) return cap.Plugins.NotificationLedger;
      if (typeof cap.registerPlugin === 'function') {
        try {
          var p = cap.registerPlugin('NotificationLedger');
          if (p) return p;
        } catch (e) {}
      }
    } catch (e) {}
    return null;
  }
  function callNative(method, payload) {
    try {
      var plug = nativePlugin();
      if (plug && typeof plug[method] === 'function') {
        return Promise.resolve(plug[method](payload || {}));
      }
      var cap = window.Capacitor;
      if (cap && typeof cap.nativePromise === 'function') {
        return Promise.resolve(cap.nativePromise('NotificationLedger', method, payload || {}));
      }
    } catch (e) {}
    return Promise.resolve(null);
  }
  function extractItems(res) {
    if (!res) return [];
    var arr = res;
    if (res.items !== undefined) arr = res.items;
    if (typeof arr === 'string') {
      try { arr = JSON.parse(arr); } catch (e) { return []; }
    }
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (x) { return x && typeof x === 'object'; });
  }

  /* ------------------------------------------------------------
   * 4. 가계부 기록
   * ------------------------------------------------------------ */
  /* ------------------------------------------------------------
   * 💳 충전 페이 지갑 연동 도우미 (2026-12-30)
   *  · 이름 정규화(섬섬여수페이 ↔ 여수페이 등 WooriPayDict.canonical)
   *  · 알림 잔액 최신 시각 우선 동기화 · ⚡자동/✋수동 배지 · 최근 변동 1줄
   *  · 잔액 부족(마이너스 직전) 시 충전 시점 1탭 선택 팝업
   * ------------------------------------------------------------ */
  function ledgerPayWalletList() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('pay_wallet_') !== 0) continue;
        try { var o = JSON.parse(localStorage.getItem(k)); if (o && o.name) { o._key = k; out.push(o); } } catch (e) {}
      }
    } catch (e2) {}
    return out;
  }
  function canonicalPayName(nm) {
    var pd = payDict();
    var t = String(nm || '').trim();
    if (pd && pd.canonical) { try { var c = pd.canonical(t); if (c) return c; } catch (e) {} }
    return t;
  }
  /* ------------------------------------------------------------
   * 💳 페이 지갑 3단계 매칭 · 사용 내역(history) · 지역화폐 제휴카드 페어링 (v1.0.209)
   *  ① 폰 주인(notif_owner_v1 / ledger_me) · 이 페이에서 기억한 주인 → ② 잔액 역산 → ③ 애매하면 보류(1탭 선택)
   *  · 지역화폐 알림(섬섬여수페이·chak 등) ↔ 삼성월렛/카드/영수증 알림을 같은 금액·가맹점·15분 이내로 1건 합체
   *  · (카드사+끝4자리 ↔ 지역화폐 지갑) 학습: 2회 이상 또는 1탭 확인 후 자동 확정
   * ------------------------------------------------------------ */
  var K_NOTIF_OWNER = 'notif_owner_v1';
  var K_PAY_OWNER_MAP = 'notif_pay_owner_v1';
  var K_PAY_PENDING = 'notif_pay_pending_v1';
  var K_CHAK_MAP = 'chak_card_map_v1';
  var K_CHAK_PEND = 'chak_pair_pending_v1';
  function deviceOwner() { try { return String(localStorage.getItem(K_NOTIF_OWNER) || localStorage.getItem('ledger_me') || '').trim(); } catch (e) { return ''; } }
  function setDeviceOwner(name) { try { localStorage.setItem(K_NOTIF_OWNER, String(name || '').trim()); } catch (e) {} }
  function payOwnerMap() { try { var o = JSON.parse(localStorage.getItem(K_PAY_OWNER_MAP) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  function payOwnerFor(payName) { var m = payOwnerMap(); return m[normKey(canonicalPayName(payName))] || ''; }
  function rememberPayOwner(payName, owner) { try { var m = payOwnerMap(); m[normKey(canonicalPayName(payName))] = String(owner || ''); localStorage.setItem(K_PAY_OWNER_MAP, JSON.stringify(m)); } catch (e) {} }
  function payWalletCandidates(payName) {
    var canon = canonicalPayName(payName); var nk = normKey(canon || payName);
    var list = ledgerPayWalletList(); var exact = [], partial = [];
    for (var i = 0; i < list.length; i++) {
      var wc = canonicalPayName(list[i].name);
      if (normKey(wc) === nk || normKey(list[i].name) === normKey(payName)) exact.push(list[i]);
      else { var a = normKey(wc), b = normKey(payName); if (a && b && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0)) partial.push(list[i]); }
    }
    return exact.length ? exact : partial;
  }
  function findPayWallet(payName, opts) { var r = resolvePayWallet(payName, opts || {}); return r.wallet; }
  function resolvePayWallet(payName, opts) {
    opts = opts || {};
    var cands = payWalletCandidates(payName);
    if (!cands.length) return { wallet: null, pending: false, candidates: [], via: 'none' };
    if (cands.length === 1) return { wallet: cands[0], pending: false, via: 'single', candidates: cands };
    var amount = Math.abs(Number(opts.amount) || 0);
    var nb = (opts.notifBalance != null && opts.notifBalance !== '' && Number(opts.notifBalance) >= 0) ? Number(opts.notifBalance) : null;
    var dirIn = opts.direction === 'in' || opts.direction === 'topup';
    var owners = [];
    // v2.0.1 — opts.owner/ownerExplicit 로 명시된 '공동'은 허용, 기기주인·기억값의 '공동'은 자동 확정하지 않는다
    [opts.owner, opts.ownerExplicit, deviceOwner(), payOwnerFor(payName)].forEach(function (o, oi) {
      o = String(o || '').trim(); if (!o) return;
      if (o === '공동' && oi >= 2) return;
      if (owners.indexOf(o) < 0) owners.push(o);
    });
    for (var i = 0; i < owners.length; i++) {
      var hit = cands.filter(function (w) { return String(w.owner || '').trim() === owners[i]; });
      if (hit.length === 1) return { wallet: hit[0], pending: false, via: 'owner', candidates: cands };
    }
    if (nb != null && amount > 0) {
      var scored = cands.map(function (w) { var expected = (Number(w.balance) || 0) + (dirIn ? amount : -amount); return { w: w, delta: Math.abs(expected - nb) }; });
      scored.sort(function (a, b) { return a.delta - b.delta; });
      var dOwn = deviceOwner();
      var ownerOk = !dOwn || String(scored[0].w.owner || '').trim() === dOwn;
      var clear = scored[0].delta <= 300 || (scored[0].delta <= 50000 && (scored.length < 2 || scored[0].delta * 2 <= scored[1].delta));
      if (clear && ownerOk) return { wallet: scored[0].w, pending: false, via: 'balance', candidates: cands };
    }
    return { wallet: null, pending: true, candidates: cands, via: 'ambiguous' };
  }
  /* ============================================================
   * ❓ v2.0.1 — 자동 알림 페이 주인 선(先) 확인
   *   · 2명 이상/공동일 수 있는 페이(여수페이·온누리상품권·네이버페이 머니·쿠페이머니 …)에서
   *     자동 알림이 왔는데 문구에 소유자가 100% 명시(원준/은희/공동)돼 있지 않으면
   *     잔액·가계부에 바로 반영하지 않고 1탭 확인 대기([원준][은희][공동][무시])에 담는다.
   *   · 사용자가 1탭 확정한 순간에만 잔액·가계부에 반영한다.
   * ============================================================ */
  /* ============================================================
   * ⚡ v2.0.2 — 충전 페이 자동/수동 실동작 설정 · 3층 주인 판별 · 중복 지갑 원천 차단
   *  · notif_pay_auto_rules_v1 : { <정규화 페이명>: { mode:'auto'|'manual', owner, keywords[], accounts[], tails[], sample, at } }
   *  · autoSync === false 또는 mode:'manual' 이면 알림 파서가 그 페이를 0건 완전 무시
   *  · 같은 정규화 페이명 + 같은 주인 지갑은 절대 2개 만들지 않고 [하나로 정리] 로 합친다
   * ============================================================ */
  var K_PAY_AUTO_RULES = 'notif_pay_auto_rules_v1';
  function payAutoRules() { try { var o = JSON.parse(localStorage.getItem(K_PAY_AUTO_RULES) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  function writePayAutoRules(o) { try { localStorage.setItem(K_PAY_AUTO_RULES, JSON.stringify(o || {})); } catch (e) {} }
  function payRuleKey(payName) { return normKey(canonicalPayName(payName || '')); }
  function payAutoRule(payName) { var r = payAutoRules(); return r[payRuleKey(payName)] || null; }
  function isPayAutoIgnored(payName) {
    if (!payName) return false;
    var rule = payAutoRule(payName);
    if (rule && rule.mode === 'manual') return true;
    var cs = []; try { cs = payWalletCandidates(payName); } catch (e) {}
    for (var i = 0; i < cs.length; i++) if (cs[i] && (cs[i].autoSync === false || cs[i].autoMode === 'manual')) return true;
    return false;
  }
  /** 실제 사용자 알림 1줄 예시에서 매칭 규칙(앱명·키워드·끝4자리·금액/잔액 위치)을 뽑는다 */
  function extractPaySampleRule(sample) {
    var s = String(sample || '').replace(/\s+/g, ' ').trim();
    var out = { sample: s.slice(0, 120), keywords: [], tails: [], hasBalance: false, hasAmount: false, payName: '' };
    if (!s) return out;
    var pd = payDict();
    if (pd && typeof pd.canonical === 'function') { try { var c = pd.canonical(s); if (c && s.indexOf(c) >= 0) out.payName = c; } catch (e) {} }
    if (!out.payName) {
      var nm = /([가-힣A-Za-z]{2,14}(?:페이|머니|상품권|캐시|월렛|카드))/.exec(s);
      if (nm) out.payName = nm[1];
    }
    out.hasBalance = /잔액|잔\s*고/.test(s);
    out.hasAmount = /[0-9][0-9,]*\s*원/.test(s);
    var l4 = extractCardLast4(s); if (l4) out.tails.push(l4);
    var acct = extractAcctTail(s); if (acct) out.tails.push(acct);
    // 금액 뒤 잔액 위치 단어
    if (/충전|입금/.test(s)) out.keywords.push('충전');
    if (/사용|결제|승인/.test(s)) out.keywords.push('결제');
    if (/잔액/.test(s)) out.keywords.push('잔액');
    var brand = /(섬섬|여수|네이버|카카오|쿠페이|삼성월렛|온누리|지역사랑)/.exec(s);
    if (brand) out.keywords.unshift(brand[1]);
    out.keywords = out.keywords.filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    return out;
  }
  /** ⚡ 자동 / ✋ 수동 설정 저장 — 지갑 후보 전부에 반영하고 규칙(계좌·키워드·끝4자리·예시) 저장 */
  function setPayAutoMode(payName, mode, opts) {
    opts = opts || {};
    var canon = canonicalPayName(payName || (opts.wallet && opts.wallet.name) || '');
    if (!canon) return { ok: false, reason: 'no_pay' };
    var on = (mode === 'auto' || mode === true);
    var rules = payAutoRules(); var k = payRuleKey(canon);
    var prev = rules[k] || {};
    var ex = opts.sample ? extractPaySampleRule(opts.sample) : null;
    var rule = Object.assign({}, prev, {
      mode: on ? 'auto' : 'manual', at: Date.now(),
      payName: canon,
      owner: opts.owner != null ? String(opts.owner) : (prev.owner || ''),
      keywords: opts.keywords != null ? (Array.isArray(opts.keywords) ? opts.keywords : String(opts.keywords).split(/[,\n]/).map(function (x) { return x.trim(); }).filter(Boolean)) : (ex ? ex.keywords : (prev.keywords || [])),
      accounts: opts.accounts != null ? (Array.isArray(opts.accounts) ? opts.accounts : String(opts.accounts).split(/[,\n]/).map(function (x) { return x.trim(); }).filter(Boolean)) : (prev.accounts || []),
      tails: opts.tails != null ? (Array.isArray(opts.tails) ? opts.tails : String(opts.tails).split(/[,\n]/).map(function (x) { return x.trim(); }).filter(Boolean)) : (ex && ex.tails.length ? ex.tails : (prev.tails || [])),
      sample: opts.sample || prev.sample || ''
    });
    rules[k] = rule; writePayAutoRules(rules);
    var cs = payWalletCandidates(canon);
    cs.forEach(function (w) { try { savePayWallet(w, { autoSync: on, autoMode: on ? 'auto' : 'manual' }); } catch (e) {} });
    return { ok: true, mode: rule.mode, rule: rule, updated: cs.length };
  }
  /** 같은 정규화 페이명 + 같은 주인 지갑이 2개 이상인 그룹 (자동 삭제 금지 — [하나로 정리] 배지) */
  function duplicatePayGroups() {
    var list = ledgerPayWalletList(); var map = {};
    list.forEach(function (w) {
      var k = normKey(canonicalPayName(w.name || '')) + '|' + String(w.owner || '공동');
      if (!map[k]) map[k] = { key: k, name: canonicalPayName(w.name || '') || w.name, owner: String(w.owner || '공동'), items: [] };
      map[k].items.push(w);
    });
    return Object.keys(map).map(function (k) { return map[k]; }).filter(function (g) { return g.items.length >= 2; });
  }
  /** 중복 지갑 [하나로 정리] — 잔액 합산 + 내역 시간순 병합 후 첫 지갑 하나만 남긴다 */
  function mergeDuplicatePayWallets(keys) {
    keys = keys || [];
    var list = ledgerPayWalletList().filter(function (w) { return keys.indexOf(w._key) >= 0; });
    if (list.length < 2) return { ok: false, reason: 'need_two' };
    var keep = list[0];
    var merged = Object.assign({}, keep); delete merged._key;
    var totalBal = 0, hist = [];
    list.forEach(function (w) {
      totalBal += Math.round(Number(w.balance) || 0);
      (Array.isArray(w.history) ? w.history : []).forEach(function (h) { if (h) hist.push(h); });
    });
    hist.sort(function (a, b) { return (Number(a.at) || 0) - (Number(b.at) || 0); });
    merged.balance = totalBal; merged.history = hist.slice(-119);
    merged.autoSync = list.every(function (w) { return w.autoSync !== false; }) ? (keep.autoSync !== false) : false;
    merged.mergedAt = Date.now(); merged.mergedFrom = list.map(function (w) { return w._key; });
    try { localStorage.setItem(keep._key, JSON.stringify(merged)); } catch (e) { return { ok: false, reason: 'save_failed' }; }
    list.slice(1).forEach(function (w) { try { localStorage.removeItem(w._key); } catch (e) {} });
    return { ok: true, kept: keep._key, removed: list.slice(1).map(function (w) { return w._key; }), balance: totalBal };
  }
  /** 3층 주인 판별 — ① 이 폰 결제 앱 푸시 = 이 폰 주인 기본값 ② 페이별 자동 규칙 ③ 1회 선택 평생 기억 */
  /** 알림 문구에서 지갑(페이) 이름을 찾는다 — '섬섬여수페이' 처럼 별칭이 붙어도 정규화해서 매칭 */
  function detectPayNameFromText(text) {
    var t = String(text || '').replace(/\s+/g, ' ');
    if (!t) return '';
    var list = ledgerPayWalletList();
    var best = '', bestLen = 0;
    list.forEach(function (w) {
      var canon = canonicalPayName(w.name || '') || w.name || '';
      var keys = [w.name, canon, canon.replace(/페이$|머니$/, ''), String(w.name || '').replace(/페이$|머니$/, '')];
      keys.forEach(function (k) {
        k = String(k || '').trim();
        if (k.length >= 2 && t.indexOf(k) >= 0 && k.length > bestLen) { best = canon; bestLen = k.length; }
      });
    });
    if (best) return best;
    // 알려진 페이 사전 이름
    var names = ['섬섬여수페이', '여수페이', '온누리상품권', '네이버페이 머니', '네이버페이', '쿠페이머니', '쿠페이', '카카오페이', '삼성월렛', '삼성페이', '토스페이', '지역사랑상품권'];
    for (var i = 0; i < names.length; i++) {
      if (t.indexOf(names[i]) >= 0) {
        var c2 = canonicalPayName(names[i]) || names[i];
        if (names[i] === '섬섬여수페이' || names[i] === '여수페이') return '여수페이';
        return c2;
      }
    }
    return '';
  }
  function ownerByThreeLayers(item, parsed) {
    parsed = parsed || {};
    var payName = parsed.payName || parsed.title || '';
    var rule = payAutoRule(payName);
    if (rule && rule.owner) return { owner: rule.owner, layer: 2 };
    var pkg = String((item && (item.package || item.pkg)) || '').toLowerCase();
    var app = String((item && item.app) || '');
    // 결제 앱 푸시(삼성월렛·카카오페이·토스·카드/은행 앱)만 1층 기본값 — 카톡·문자는 섞일 수 있어 모호로 둔다
    var isPayAppPush = /(spay|samsungcard|samsung\.android\.spay|kakaopay|kakaopay\.app|pay\.app|\.pay|wallet|card|bank|toss|shinhan|kbcard|wooricard|hanacard|lottecard|hyundaicard|nhcard)/i.test(pkg) || /(페이|월렛|뱅킹|은행|카드)/.test(app);
    var dev = deviceOwner();
    if (isPayAppPush && dev) return { owner: dev, layer: 1 };
    var rem = payOwnerFor(payName);
    if (rem) return { owner: rem, layer: 3 };
    return { owner: '', layer: 0 };
  }
  /** 처음 보는 페이 알림 → 딱 처음 1번만 심플 선확인 카드 (지갑 생성·잔액 변경·⚡ 자동 전환 금지) */
  function payNeedsFirstConfirm(parsed, opts) {
    opts = opts || {};
    if (!parsed || !parsed.payName) return false;
    if (opts.firstConfirmed || opts.forceWalletKey || opts.noFirstConfirm) return false;
    var canon = canonicalPayName(parsed.payName);
    if (!/(페이|머니|상품권|캐시|월렛)/.test(canon)) return false;
    var cs = []; try { cs = payWalletCandidates(canon); } catch (e) {}
    if (cs.length) return false;                           // 이미 지갑이 있으면 기존 경로(주인 확인/자동)
    var pd = payDict(); var known = false;
    try { if (pd && typeof pd.byName === 'function' && pd.byName(canon)) known = true; } catch (e2) {}
    if (!known && !/(여수페이|온누리|네이버페이|쿠페이|지역화폐|상품권)/.test(canon)) return false;
    var rule = payAutoRule(canon);
    if (rule && rule.confirmed) return false;              // 이미 [네, 자동 연결] 로 평생 기억됨
    return true;
  }
  function queuePayFirstConfirm(parsed, opts, info) {
    info = info || {}; opts = opts || {};
    var arr = readPayPending();
    var rk = parsed.rawKey || (String(parsed.amount) + '|' + normKey(parsed.merchant || ''));
    if (arr.some(function (x) { return x && x.kind === 'pay-first-confirm' && x.rawKey === rk; })) return null;
    var item = {
      id: 'pf_' + base36(), kind: 'pay-first-confirm', ts: Date.now(), rawKey: rk,
      payName: parsed.payName || '', amount: Math.abs(Number(info.amount != null ? info.amount : parsed.amount) || 0),
      title: info.title || parsed.title || parsed.merchant || '', date: info.date || parsed.date || todayStr(),
      type: info.type || parsed.type || '지출', topup: !!info.topup, dir: info.dir || (info.topup ? 'in' : 'out'),
      rawSnippet: rawSnippetOf(parsed), parsed: parsed, opts: { postedAt: opts.postedAt, note: opts.note }
    };
    arr.push(item); writePayPending(arr);
    try { renderPayPending(); } catch (e) {}
    try { if (window.WooriPayUI && typeof WooriPayUI.renderPayWallets === 'function' && document.visibilityState === 'visible') WooriPayUI.renderPayWallets(); } catch (e2) {}
    return item;
  }
  /** 선확인 카드 결정: decision = 'auto'(네, 자동 연결) | 'once'(이번만 기록) | 'ignore'(무시), owner = 원준/은희/공동 */
  function applyPayFirstConfirm(id, owner, decision) {
    var arr = readPayPending();
    var idx = -1; for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) { idx = i; break; }
    if (idx < 0) return false;
    var it = arr[idx]; if (!it || it.kind !== 'pay-first-confirm') return false;
    arr.splice(idx, 1); writePayPending(arr);
    if (decision === 'ignore' || decision === '무시') {
      try { renderPayPending(); } catch (e0) {}
      showToast('🗑️ 무시했어요 — ' + (it.payName || '페이') + ' 알림을 반영하지 않았어요');
      return true;
    }
    owner = String(owner || '').trim() || deviceOwner() || (peopleList()[0] || '원준');
    var canon = canonicalPayName(it.payName);
    var ex = extractPaySampleRule(it.rawSnippet || '');
    // 이 주인 지갑이 없을 때만 1개 생성 (중복 생성 0건)
    var cs = payWalletCandidates(canon);
    var w = cs.filter(function (x) { return String(x.owner || '공동') === owner; })[0] || null;
    if (!w) {
      var id2 = 'pay_wallet_' + Date.now().toString(36) + Math.floor(Math.random() * 90 + 10).toString(36);
      var base = cs[0] || {};
      w = { id: id2, name: (base.name || canon), owner: owner, balance: 0, defaultTopup: Number(base.defaultTopup) || 0, discountPct: Number(base.discountPct) || 0, discountType: base.discountType || 'none', auto: decision === 'auto', autoSync: decision === 'auto', autoMode: decision === 'auto' ? 'auto' : 'manual', note: '' };
      try { localStorage.setItem(id2, JSON.stringify(w)); } catch (eW) { return false; }
      w._key = id2;
    } else {
      savePayWallet(w, { autoSync: decision === 'auto', autoMode: decision === 'auto' ? 'auto' : 'manual' });
    }
    var rules = payAutoRules();
    rules[payRuleKey(canon)] = Object.assign({}, rules[payRuleKey(canon)] || {}, {
      mode: decision === 'auto' ? 'auto' : 'manual', owner: owner, confirmed: decision === 'auto',
      sample: ex.sample || it.rawSnippet || '', keywords: ex.keywords.length ? ex.keywords : (rules[payRuleKey(canon)] && rules[payRuleKey(canon)].keywords) || [],
      tails: ex.tails.length ? ex.tails : (rules[payRuleKey(canon)] && rules[payRuleKey(canon)].tails) || [], at: Date.now(), payName: canon
    });
    writePayAutoRules(rules);
    var p = it.parsed || {}; var o = it.opts || {};
    var done = true;
    if (decision === 'auto') {
      if (it.topup || p.payTopup) {
        p.payTopup = true; p.ownerExplicit = owner;
        done = !!applyTopupToWallet(p, { postedAt: o.postedAt, date: it.date, ownerConfirmed: true, forceWalletKey: w._key, owner: owner, forceBalance: true });
      } else {
        p.ownerExplicit = owner;
        done = !!addTxFromParsed(p, { postedAt: o.postedAt, note: o.note, forceWalletKey: w._key, who: owner, noPayPair: true, ownerConfirmed: true, date: it.date, firstConfirmed: true });
      }
    } else {
      // 이번만 — 자동 연결 없이 이번 1건만 기록 (충전은 이 지갑에 1회 +금액 반영, 앞으로는 수동)
      if (it.topup || p.payTopup) {
        p.payTopup = true; p.ownerExplicit = owner;
        done = !!applyTopupToWallet(p, { postedAt: o.postedAt, date: it.date, ownerConfirmed: true, forceWalletKey: w._key, owner: owner, forceBalance: true });
      } else {
        p.ownerExplicit = owner; p.payName = '';
        done = !!addTxFromParsed(p, { postedAt: o.postedAt, note: o.note, who: owner, noWallet: true, date: it.date, firstConfirmed: true });
      }
    }
    try { renderPayPending(); } catch (eRp) {}
    try { if (window.WooriPayUI && WooriPayUI.renderPayWallets) WooriPayUI.renderPayWallets(); } catch (eRw) {}
    try { reloadApp(); } catch (eRl) {}
    showToast(decision === 'auto' ? ('✅ ' + owner + ' ' + canon + ' — 앞으로 이 알림은 자동으로 기록할게요') : (decision === 'once' ? ('✅ 이번만 기록했어요 · ' + owner + ' · ' + canon + ' (수동 유지)') : '반영하지 못했어요'));
    return done;
  }

  function ownerChoiceLabels() {
    var out = [];
    var ppl = peopleList();
    for (var i = 0; i < ppl.length; i++) { var n = String(ppl[i] || '').trim(); if (n && n !== '공동' && out.indexOf(n) < 0) out.push(n); }
    if (!out.length) out = ['원준', '은희'];
    if (out.indexOf('공동') < 0) out.push('공동');
    return out;
  }
  function explicitOwnerFromText(text) {
    var t = String(text || '');
    if (!t) return '';
    var hits = [];
    var ppl = peopleList();
    for (var i = 0; i < ppl.length; i++) {
      var n = String(ppl[i] || '').trim();
      if (n && n !== '공동' && t.indexOf(n) >= 0 && hits.indexOf(n) < 0) hits.push(n);
    }
    if (hits.length === 1) return hits[0];            // 한 사람만 명시 → 그 주인
    if (!hits.length && /(공동|공용|부부\s*공동|함께\s*쓰|둘이\s*쓰)/.test(t)) return '공동';
    return '';
  }
  function isSharedPayName(payName) {
    var nm = String(payName || '');
    if (!nm) return false;
    try { if (payWalletCandidates(nm).length >= 2) return true; } catch (e) {}
    var canon = canonicalPayName(nm);
    if (/(페이|머니|상품권|선불|캐시|지역화폐|착|chak)/i.test(canon + ' ' + nm)) return true;
    try { var pd = window.WooriPayDict; if (pd && typeof pd.byName === 'function') { var e = pd.byName(canon) || pd.byName(nm); if (e) return true; } } catch (e2) {}
    return false;
  }
  /** 자동 알림이 페이 잔액·가계부에 '바로' 반영되려면 주인이 100% 명시돼야 하는지 */
  function payNeedsOwnerConfirm(parsed, opts) {
    opts = opts || {};
    if (!parsed) return false;
    if (opts.ownerConfirmed || opts.forceWalletKey) return false;   // 사용자가 이미 1탭 확정
    var payName = parsed.payName || parsed.title || '';
    if (!payName) return false;
    // ⚡ v2.0.2 — [네, 자동 연결] 평생 기억된 페이는 무문답 자동
    var autoRule = payAutoRule(payName);
    if (autoRule && autoRule.mode === 'auto' && autoRule.confirmed && autoRule.owner) { parsed.ownerExplicit = autoRule.owner; return false; }
    var cands = [];
    try { cands = payWalletCandidates(payName); } catch (e) {}
    if (!cands.length) return false;                                 // 지갑이 없으면 반영할 곳도 없다
    var txt = String(parsed.raw || parsed.rawText || '');
    var ex = explicitOwnerFromText(txt) || explicitOwnerFromText(parsed.rawKey || '');
    if (ex) { parsed.ownerExplicit = ex; return false; }
    if (!isSharedPayName(payName)) return false;
    return true;
  }
  function queuePayOwnerConfirm(parsed, opts, info) {
    info = info || {}; opts = opts || {};
    var arr = readPayPending();
    var rk = parsed.rawKey || (String(parsed.amount) + '|' + normKey(parsed.merchant || ''));
    var ex = arr.filter(function (x) { return x && x.kind === 'pay-owner-confirm' && x.rawKey === rk; })[0];
    if (ex) { try { renderPayPending(); } catch (ePd) {} return ex; }
    var item = {
      id: 'po_' + base36(), kind: 'pay-owner-confirm', ts: Date.now(), rawKey: rk,
      payName: parsed.payName || parsed.title || '', amount: Math.abs(Number(info.amount != null ? info.amount : parsed.amount) || 0),
      title: info.title || parsed.title || parsed.merchant || '', date: info.date || parsed.date || todayStr(),
      type: info.type || parsed.type || '지출', topup: !!info.topup, dir: info.dir || (info.topup ? 'in' : 'out'),
      notifBalance: (parsed.notifBalance != null ? parsed.notifBalance : null),
      rawSnippet: rawSnippetOf(parsed),
      parsed: parsed,
      opts: { postedAt: opts.postedAt, note: opts.note }
    };
    arr.push(item); writePayPending(arr);
    try { renderPayPending(); } catch (e) {}
    try { if (window.WooriPayUI && typeof WooriPayUI.renderPayWallets === 'function' && document.visibilityState === 'visible') WooriPayUI.renderPayWallets(); } catch (e2) {}
    return item;
  }
  function findOrCreatePayWalletForOwner(payName, owner) {
    var canon = canonicalPayName(payName) || payName;
    var cs = payWalletCandidates(canon);
    var hit = null;
    for (var i = 0; i < cs.length; i++) if (String(cs[i].owner || '공동') === String(owner)) { hit = cs[i]; break; }
    if (hit) return hit;                                  // ⚡ v2.0.2 — 같은 페이 + 같은 주인 중복 지갑 생성 0건
    if (!cs.length) return null;                          // 후보 페이가 없으면 자동 생성하지 않는다
    var base = cs[0];
    var id = 'pay_wallet_' + Date.now().toString(36) + Math.floor(Math.random() * 90 + 10).toString(36);
    var nw = { id: id, name: (base.name || canon), owner: owner, balance: 0, defaultTopup: Number(base.defaultTopup) || 0, discountPct: Number(base.discountPct) || 0, discountType: base.discountType || 'none', auto: false, autoSync: base.autoSync !== false, note: '' };
    try { localStorage.setItem(id, JSON.stringify(nw)); } catch (e) { return null; }
    nw._key = id;
    return nw;
  }
  /** 1탭 확정: choice = '원준' | '은희' | '공동' | 'ignore'(무시) */
  function applyPayOwnerConfirm(id, choice) {
    var arr = readPayPending();
    var idx = -1; for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) { idx = i; break; }
    if (idx < 0) return false;
    var it = arr[idx]; if (!it || it.kind !== 'pay-owner-confirm') return false;
    if (choice === 'ignore' || choice === '무시') {
      arr.splice(idx, 1); writePayPending(arr);
      try { renderPayPending(); } catch (e0) {}
      try { if (window.WooriPayUI && WooriPayUI.renderPayWallets) WooriPayUI.renderPayWallets(); } catch (e1) {}
      showToast('🗑️ 무시했어요 — ' + (it.payName || '페이') + ' 잔액·가계부에 반영하지 않았어요');
      return true;
    }
    var owner = String(choice || '').trim();
    if (!owner) return false;
    var w = findOrCreatePayWalletForOwner(it.payName, owner);
    if (!w) return false;
    arr.splice(idx, 1); writePayPending(arr);
    if (owner !== '공동') rememberPayOwner(it.payName, owner);
    var p = it.parsed || {}; var o = it.opts || {};
    var done = false;
    if (it.topup || p.payTopup) {
      p.payTopup = true; p.ownerExplicit = owner;
      var up = applyTopupToWallet(p, { postedAt: o.postedAt, date: it.date, ownerConfirmed: true, forceWalletKey: w._key, owner: owner, forceBalance: true });
      done = !!up;
    } else {
      p.ownerExplicit = owner;
      var tx = addTxFromParsed(p, { postedAt: o.postedAt, note: o.note, forceWalletKey: w._key, who: owner, noPayPair: true, ownerConfirmed: true, date: it.date });
      if (tx) { try { pushRecentAuto(p, p.raw || '', tx); } catch (ePa) {} done = true; }
    }
    try { renderPayPending(); } catch (eRp) {}
    try { if (window.WooriPayUI && WooriPayUI.renderPayWallets) WooriPayUI.renderPayWallets(); } catch (eRw) {}
    try { reloadApp(); } catch (eRl) {}
    showToast(done ? ('✅ ' + owner + ' ' + (it.payName || '페이') + '로 반영했어요') : ('반영하지 못했어요 — ' + (it.payName || '페이') + ' 지갑을 확인해 주세요'));
    return done;
  }
  function savePayWallet(w, patch) {
    if (!w || !w._key) return null;
    var key = w._key; delete w._key;
    for (var k in patch) w[k] = patch[k];
    try { localStorage.setItem(key, JSON.stringify(w)); } catch (e) {}
    w._key = key;
    return w;
  }
  function walletHistEntry(w, e) {
    var h = Array.isArray(w.history) ? w.history.slice(-119) : [];
    if (e) h.push(e);
    return h;
  }
  /* ============================================================
   * 🚨 v1.0.210 — 페이 잔액 이상치 점프 차단 + 변경 전/후 내역 (#41537 · #41546)
   *   · 알림 잔액이 기존 잔액±금액 대비 100만원 이상 또는 2배 이상(+30만원) 튀면 자동 덮어쓰기 금지 → 1탭 확인 카드(notif_pay_pending_v1)
   *   · 모든 내역에 beforeBalance · afterBalance · rawSnippet(알림 원문 1줄) · at 저장 → 🕘 사용 내역에서 [↩️ 이전으로 복구]
   * ============================================================ */
  function balanceJumpAnomaly(oldBal, newBal, amount, dirIn) {
    oldBal = Math.max(0, Number(oldBal) || 0); newBal = Number(newBal); amount = Math.abs(Number(amount) || 0);
    if (!isFinite(newBal) || newBal < 0) return true;
    var expected = dirIn ? (oldBal + amount) : Math.max(0, oldBal - amount);
    var diff = Math.abs(newBal - expected);
    if (diff >= 1000000) return true;                                                  // 100만 원 이상 튀면 무조건 차단
    if (oldBal >= 100 && newBal >= oldBal * 2 && diff >= 300000) return true;           // 기존 잔액 2배 이상 + 30만 원 이상 차이
    if (oldBal === 0 && newBal >= 1000000) return true;
    return false;
  }
  function rawSnippetOf(opts, parsed) {
    var raw = String((opts && opts.rawSnippet) || (parsed && parsed.raw) || (parsed && parsed.rawText) || (opts && opts.raw) || '').replace(/\s+/g, ' ').trim();
    return raw.slice(0, 90);
  }
  function walletDateLabel(ts, opts) {
    opts = opts || {};
    if (typeof opts.dateLabel === 'string' && opts.dateLabel) return opts.dateLabel;
    var d = new Date(ts);
    return ((typeof opts.date === 'string' && opts.date ? opts.date.slice(5) : '') + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())).trim();
  }
  function queueBalanceJumpConfirm(w, opts, oldBal, newBal, kind) {
    if (!w) return null;
    var arr = readPayPending();
    var item = {
      id: 'pj_' + base36(), kind: 'pay-balance-jump', ts: Date.now(),
      walletKey: w._key || '', walletName: w.name || '', owner: w.owner || '',
      oldBalance: Math.round(oldBal), newBalance: Math.round(newBal),
      amount: Math.abs(Number(opts.amount) || 0), dir: opts.direction === 'in' || opts.direction === 'topup' ? 'in' : 'out',
      rawSnippet: rawSnippetOf(opts), label: String(opts.histLabel || opts.lastChange || '알림 반영').slice(0, 60),
      postedAt: Number(opts.postedAt) || Date.now(), date: opts.date || '', seq: opts.histKind || kind || 'adjust'
    };
    var dup = arr.some(function (x) { return x && x.kind === 'pay-balance-jump' && x.walletKey === item.walletKey && Number(x.newBalance) === Number(item.newBalance); });
    if (!dup) { arr.push(item); writePayPending(arr); }
    try { renderPayPending(); } catch (e) {}
    try { if (window.WooriPayUI && WooriPayUI.renderPayWallets && document.visibilityState === 'visible') WooriPayUI.renderPayWallets(); } catch (e2) {}
    return item;
  }
  /** 1탭 확인 결과 반영: accept 새 잔액으로 / reject 기존 잔액 유지 */
  function applyBalanceJumpChoice(id, choice) {
    var arr = readPayPending();
    var idx = -1; for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) { idx = i; break; }
    if (idx < 0) return false;
    var it = arr[idx]; if (!it || it.kind !== 'pay-balance-jump') return false;
    arr.splice(idx, 1); writePayPending(arr);
    var w = ledgerPayWalletList().filter(function (x) { return x._key === it.walletKey; })[0] || null;
    if (w) {
      var curBal = Math.round(Number(w.balance) || 0);
      var ts = Number(it.postedAt) || Date.now();
      var dlbl = walletDateLabel(ts, { date: it.date });
      if (choice === 'accept') {
        var nb = Math.round(Number(it.newBalance) || 0);
        var hist = walletHistEntry(w, { at: ts, date: dlbl, label: String(it.label || '알림 반영').slice(0, 60), delta: nb - curBal, balance: nb, src: 'notif', kind: it.seq || 'adjust', beforeBalance: curBal, afterBalance: nb, rawSnippet: it.rawSnippet || '' });
        savePayWallet(w, { balance: nb, auto: true, lastNotifTs: ts, lastChange: dlbl + ' ' + String(it.label || '알림 반영').slice(0, 40), history: hist });
        showToast('✅ ' + (w.name || '페이') + ' 잔액을 ' + nb.toLocaleString('ko-KR') + '원으로 반영했어요');
      } else {
        showToast('기존 잔액 ' + curBal.toLocaleString('ko-KR') + '원을 유지했어요');
      }
    }
    renderPayPending();
    try { if (window.WooriPayUI && WooriPayUI.renderPayWallets) WooriPayUI.renderPayWallets(); } catch (e1) {}
    try { reloadApp(); } catch (e0) {}
    return true;
  }
  /** 알림 잔액이 이 지갑의 마지막 알림보다 최신일 때만 반영 (옛 알림 역전 덮어쓰기 금지) + 사용 내역 기록 + 이상치 점프 차단 (v1.0.210) */
  function syncWalletFromNotif(payName, opts, walletObj) {
    opts = opts || {};
    var w = (walletObj && walletObj._key) ? walletObj : findPayWallet(payName, { amount: opts.amount, notifBalance: opts.balance, owner: opts.owner, direction: opts.direction });
    if (!w) return null;
    var ts = Number(opts.postedAt) || Date.now();
    var prevTs = Number(w.lastNotifTs) || 0;
    if (ts < prevTs - 1000) return w;         // 더 오래된 알림 — 무시
    var oldBal = Math.round(Number(w.balance) || 0);
    var dirIn = opts.direction === 'in' || opts.direction === 'topup' || opts.histKind === 'topup' || opts.histKind === 'cashback';
    var amtAbs = Math.abs(Number(opts.amount != null ? opts.amount : (opts.histDelta != null ? opts.histDelta : (opts.delta || 0)))) || 0;
    var patch = { auto: true, lastNotifTs: ts };
    if (opts.balance != null && opts.balance >= 0) patch.balance = Math.round(opts.balance);
    if (opts.lastChange) patch.lastChange = opts.lastChange;
    if (opts.delta) patch.balance = Math.max(0, Math.round((Number(patch.balance != null ? patch.balance : oldBal) || 0) + opts.delta));
    if (patch.balance == null) delete patch.balance;
    var newBal = (patch.balance != null) ? Math.round(Number(patch.balance)) : null;
    // 🚨 이상치 점프 — 자동 덮어쓰기 대신 1탭 확인 카드로 보류하고 과거 내역에 기록만 남긴다
    if (newBal != null && !opts.forceBalance && balanceJumpAnomaly(oldBal, newBal, amtAbs, dirIn)) {
      var q = queueBalanceJumpConfirm(w, Object.assign({}, opts, { amount: amtAbs, direction: dirIn ? 'in' : 'out' }), oldBal, newBal, opts.histKind || '');
      try {
        var histHold = walletHistEntry(w, { at: ts, date: walletDateLabel(ts, opts), label: '⏸ 잔액 확인 대기 · ' + String(opts.histLabel || opts.lastChange || '알림').slice(0, 36), delta: Math.round(Number(opts.delta) || 0), balance: oldBal, src: 'notif', kind: 'hold', beforeBalance: oldBal, afterBalance: newBal, rawSnippet: rawSnippetOf(opts), pendingId: q && q.id });
        savePayWallet(w, { history: histHold });
      } catch (eH0) {}
      return w;
    }
    try {
      var dateLbl = walletDateLabel(ts, opts);
      var delta = (opts.delta != null && opts.delta !== 0) ? Math.round(opts.delta) : ((opts.histDelta != null) ? Math.round(opts.histDelta) : 0);
      var afterB = (newBal != null) ? newBal : oldBal;
      var hist = walletHistEntry(w, { at: ts, date: dateLbl, label: String(opts.histLabel || opts.lastChange || '알림 반영').slice(0, 60), delta: delta, balance: afterB, src: 'notif', kind: (opts.histKind || (delta > 0 ? 'topup' : (delta < 0 ? 'use' : 'adjust'))), beforeBalance: oldBal, afterBalance: afterB, rawSnippet: rawSnippetOf(opts) });
      patch.history = hist;
    } catch (eH) {}
    return savePayWallet(w, patch);
  }
  function applyTopupToWallet(parsed, opts) {
    opts = opts || {};
    var amount = Math.abs(Number(parsed.amount) || 0);
    // ✋ v2.0.2 — 수동(manual) 지갑은 알림 파서가 0건 완전 무시 (사용자가 직접 입력만)
    if (!opts.forceWalletKey && !opts.ownerConfirmed && isPayAutoIgnored(parsed.payName || parsed.title || '')) return null;
    if (!opts.forceWalletKey && !opts.ownerConfirmed && payNeedsFirstConfirm(parsed, opts)) {
      queuePayFirstConfirm(parsed, opts, { amount: amount, title: (parsed.payName || '페이') + ' 충전', date: opts.date || parsed.date || todayStr(), type: '수입', topup: true, dir: 'in' });
      return null;
    }
    // ❓ v2.0.1 — 자동 알림인데 소유자가 100% 명시돼 있지 않으면 잔액에 바로 반영하지 않고 1탭 확인 대기
    if (payNeedsOwnerConfirm(parsed, opts)) {
      queuePayOwnerConfirm(parsed, opts, { amount: amount, title: (parsed.payName || '페이') + ' 충전', date: opts.date || parsed.date || todayStr(), type: '수입', topup: true, dir: 'in' });
      return null;
    }
    var forcedW = null;
    if (opts.forceWalletKey) forcedW = ledgerPayWalletList().filter(function (x) { return x._key === opts.forceWalletKey; })[0] || null;
    var rw = forcedW ? { wallet: forcedW, pending: false } : resolvePayWallet(parsed.payName || parsed.title || '', { amount: amount, notifBalance: parsed.notifBalance, direction: 'in', owner: opts.owner || parsed.ownerExplicit || '', ownerExplicit: parsed.ownerExplicit || '' });
    if (rw.pending) { queuePayPendingOwner(parsed, opts, { amount: amount, title: (parsed.payName || '페이') + ' 충전', date: opts.date || parsed.date || todayStr(), type: '수입', topup: true }); return null; }
    var w = rw.wallet;
    if (!w) return null;
    var ts = Number(opts && opts.postedAt) || Date.now();
    var need = Number(parsed.amount) || 0;
    var oldB = Math.round(Number(w.balance) || 0);
    // 🛡️ v2.0.12 (#36) — 은행 앱 충전 출금 알림(네이버페이충전·카카오페이충전·토스페이충전·쿠페이충전 …)의 '계좌 잔액'은 절대 페이 잔액을 덮어쓰지 않는다.
    //   충전 페이 잔액은 '기존 잔액 + 충전 금액'으로만 가산한다. (회귀: 1,950 + 10,000 → 11,950원 · 1,023,160원 아님)
    var fromBankTopup = !!(parsed.fromBank || parsed.payTopupFromBank || (parsed.notifKind === 'pay_topup' && parsed.bankBalance != null));
    var newBal = fromBankTopup ? (oldB + need) : ((parsed.notifBalance != null && parsed.notifBalance >= 0) ? parsed.notifBalance : (oldB + need));
    // 🏦 은행 통장 잔액 관찰 노트(pjs_bank_accounts_v1)에만 계좌 잔액을 반영한다
    if (fromBankTopup && parsed.bankBalance != null) {
      try {
        if (window.WooriTrust209 && typeof window.WooriTrust209.observeBank === 'function') {
          window.WooriTrust209.observeBank({ bankName: parsed.bankName || '', bankAccount: parsed.bankAccount || parsed.accountMasked || '', accountMasked: parsed.accountMasked || '', bankBalance: parsed.bankBalance, amount: need }, '지출');
        }
      } catch (eOb9) {}
    }
    var dstr = (opts && opts.date ? String(opts.date).slice(5) : new Date().toISOString().slice(5, 10));
    // 🚨 v1.0.210 — 충전인데 잔액이 이상하게 튀면(예: 10,000원 충전 후 5,421,460원) 자동 덮어쓰기 차단 → 1탭 확인 카드 (#41537)
    if (!(opts && opts.forceBalance) && balanceJumpAnomaly(oldB, Math.round(newBal), need, true)) {
      var qj = queueBalanceJumpConfirm(w, { amount: need, direction: 'in', histLabel: (w.name || '페이') + ' 충전', rawSnippet: rawSnippetOf({ rawSnippet: parsed.raw || parsed.rawText || '' }), postedAt: ts, date: opts && opts.date }, oldB, Math.round(newBal), 'topup');
      try {
        var holdH = walletHistEntry(w, { at: ts, date: dstr + ' ' + pad2(new Date(ts).getHours()) + ':' + pad2(new Date(ts).getMinutes()), label: '⏸ 충전 잔액 확인 대기 +' + need.toLocaleString('ko-KR'), delta: need, balance: oldB, src: 'notif', kind: 'hold', beforeBalance: oldB, afterBalance: Math.round(newBal), rawSnippet: rawSnippetOf({ rawSnippet: parsed.raw || parsed.rawText || '' }), pendingId: qj && qj.id });
        savePayWallet(w, { history: holdH });
      } catch (eHold) {}
      try { reloadApp(); } catch (eRld0) {}
      return null;
    }
    var txt = dstr + ' 충전 +' + need.toLocaleString('ko-KR') + (parsed.topupDiscount > 0 ? ' (보너스 ' + Number(parsed.topupDiscount).toLocaleString('ko-KR') + ')' : '');
    var hist = walletHistEntry(w, { at: ts, date: dstr + ' ' + pad2(new Date(ts).getHours()) + ':' + pad2(new Date(ts).getMinutes()), label: (w.name || '페이') + ' 충전', delta: need, balance: Math.round(newBal), src: 'notif', kind: 'topup', beforeBalance: oldB, afterBalance: Math.round(newBal), rawSnippet: rawSnippetOf({ rawSnippet: parsed.raw || parsed.rawText || '' }) });
    var updated = savePayWallet(w, { balance: Math.round(newBal), auto: true, lastNotifTs: ts, lastChange: txt, history: hist });
    try { if (window.WooriPayUI && WooriPayUI.renderPayWallets && document.visibilityState === 'visible') WooriPayUI.renderPayWallets(); } catch (e) {}
    return updated;
  }
  /* ----- 🧾 알림 1탭 대기(주인 선택 · 제휴카드 확인) ----- */
  function readPayPending() { try { var a = JSON.parse(localStorage.getItem(K_PAY_PENDING) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function writePayPending(a) { try { localStorage.setItem(K_PAY_PENDING, JSON.stringify((a || []).slice(-30))); } catch (e) {} }
  function queuePayPendingOwner(parsed, opts, info) {
    var arr = readPayPending();
    var rk = parsed.rawKey || (String(parsed.amount) + '|' + normKey(parsed.merchant || ''));
    if (arr.some(function (x) { return x && x.kind === 'pay-owner' && x.rawKey === rk; })) return;
    arr.push({ id: 'pp_' + base36(), kind: 'pay-owner', ts: Date.now(), rawKey: rk, payName: parsed.payName || parsed.title || '', amount: info.amount || parsed.amount || 0, title: info.title || parsed.title || parsed.merchant || '', date: info.date || parsed.date || todayStr(), type: info.type || parsed.type || '지출', topup: !!info.topup, notifBalance: (parsed.notifBalance != null ? parsed.notifBalance : null), parsed: parsed, opts: { postedAt: opts && opts.postedAt, note: (opts && opts.note) } });
    writePayPending(arr);
    try { renderPayPending(); } catch (e) {}
  }
  function queueChakConfirm(cardKey, cardLabel, walletName, payName) {
    if (!cardKey) return;
    var arr = readPayPending();
    if (arr.some(function (x) { return x && x.kind === 'chak-confirm' && x.cardKey === cardKey; })) return;
    arr.push({ id: 'pc_' + base36(), kind: 'chak-confirm', ts: Date.now(), cardKey: cardKey, cardLabel: cardLabel || cardKey, walletName: walletName || '지역화폐', payName: payName || walletName || '' });
    writePayPending(arr);
    try { renderPayPending(); } catch (e) {}
  }
  function applyPendingPayChoice(id, choice) {
    var arr = readPayPending();
    var idx = -1; for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) { idx = i; break; }
    if (idx < 0) return false;
    var it = arr[idx];
    if (it.kind === 'chak-confirm') {
      learnCardWallet(it.cardKey, it.cardLabel, it.walletName, { confirmed: choice !== 'no' });
      arr.splice(idx, 1); writePayPending(arr);
      try { if (choice === 'no') rememberCardReject(it.cardKey); } catch (e) {}
      renderPayPending();
      showToast(choice === 'no' ? '다른 카드로 기억할게요' : '✅ ' + it.cardLabel + ' → ' + it.walletName + '로 기억했어요');
      return true;
    }
    if (it.kind === 'pay-balance-jump') {
      return '<div class="notif-pending-item" data-pp="' + esc(it.id) + '" style="display:flex;flex-direction:column;gap:6px;">' +
        '<div class="notif-pending-title">⚠️ ' + esc(it.walletName || '페이') + ' 잔액이 ' + Number(it.oldBalance || 0).toLocaleString('ko-KR') + '원 → ' + Number(it.newBalance || 0).toLocaleString('ko-KR') + '원 으로 크게 튀어요. 자동으로 바꾸지 않았어요.</div>' +
        (it.rawSnippet ? '<div style="font-size:11px;color:var(--quiet);font-weight:700;line-height:1.4;">알림: ' + esc(it.rawSnippet) + '</div>' : '') +
        '<div style="display:flex;gap:6px;"><button type="button" class="btn-soft accent" style="flex:1 1 0;min-height:38px;font-size:12px;" data-pp-jump="accept" data-pp-id="' + esc(it.id) + '">이 금액으로 반영</button>' +
        '<button type="button" class="btn-soft" style="flex:1 1 0;min-height:38px;font-size:12px;" data-pp-jump="reject" data-pp-id="' + esc(it.id) + '">기존 잔액 유지</button></div></div>';
    }
    if (it.kind === 'pay-owner') {
      var w = null;
      var cs = payWalletCandidates(it.payName);
      if (choice && choice !== 'skip') {
        if (String(choice).indexOf('key:') === 0) w = cs.filter(function (x) { return x._key === String(choice).slice(4); })[0] || null;
        else w = cs.filter(function (x) { return String(x.owner || '') === String(choice); })[0] || null;
      }
      if (!w && choice && choice !== 'skip') { return false; }   // 매칭 실패 시 대기를 지우지 않는다
      arr.splice(idx, 1); writePayPending(arr);
      if (!w) { renderPayPending(); return false; }
      var wOwner = String(w.owner || '').trim();
      if (wOwner && wOwner !== '공동') rememberPayOwner(it.payName, wOwner);
      var p = it.parsed || {};
      var tx = addTxFromParsed(p, Object.assign({}, it.opts || {}, { forceWalletKey: w._key, who: (wOwner && wOwner !== '공동') ? wOwner : '', noPayPair: true }));
      if (tx) { if (wOwner && wOwner !== '공동' && tx.who !== wOwner && !tx.payWallet) {} try { localStorage.setItem(tx.id, JSON.stringify(tx)); } catch (eTx) {} pushRecentAuto(p, p.raw || '', tx); showToast('✅ ' + (wOwner || '공동') + ' ' + w.name + '로 반영했어요: ' + shareConfirmLabel(p)); }
      else showToast('반영하지 못했어요');
      renderPayPending();
      return true;
    }
    return false;
  }
  function renderPayPending() {
    // 🔁 v2.0.9 — 내 계좌 간 이체 후보 카드도 같은 타이밍에 그린다
    try { if (window.WooriTrust209 && typeof window.WooriTrust209.renderPendingBox === 'function') window.WooriTrust209.renderPendingBox(); } catch (eXp9) {}
    // 이 폰 주인 1탭 선택 (지갑 주인 매칭 1순위)
    try {
      var ob = $('notifOwnerChips');
      if (ob) {
        var cur = deviceOwner();
        var ppl = peopleList();
        ob.innerHTML = ppl.map(function (n) { return '<button type="button" data-notif-owner="' + esc(n) + '" class="' + (cur === n ? 'active' : '') + '" aria-pressed="' + (cur === n ? 'true' : 'false') + '">' + esc(n) + '</button>'; }).join('');
        ob.querySelectorAll('[data-notif-owner]').forEach(function (b) { b.onclick = function () { setDeviceOwner(b.getAttribute('data-notif-owner')); showToast('📱 이 폰 주인: ' + b.getAttribute('data-notif-owner') + ' — 같은 페이를 쓸 때 이 주인 지갑을 먼저 골라요'); renderPayPending(); }; });
      }
    } catch (eOwn) {}
    var box = $('notifPayPendingBox'), list = $('notifPayPendingList');
    if (!box || !list) return;
    var arr = readPayPending();
    if (!arr.length) { box.style.display = 'none'; list.innerHTML = ''; return; }
    box.style.display = '';
    list.innerHTML = arr.map(function (it) {
      if (it.kind === 'chak-confirm') {
        return '<div class="notif-pending-item" data-pp="' + esc(it.id) + '" style="display:flex;flex-direction:column;gap:6px;">' +
          '<div class="notif-pending-title">' + esc(it.cardLabel) + ' → ' + esc(it.walletName) + ' 로 볼까요?</div>' +
          '<div style="display:flex;gap:6px;"><button type="button" class="btn-soft accent" style="flex:1 1 0;min-height:38px;font-size:12px;" data-pp-yes="' + esc(it.id) + '">네, ' + esc(it.walletName) + '</button>' +
          '<button type="button" class="btn-soft" style="flex:1 1 0;min-height:38px;font-size:12px;" data-pp-no="' + esc(it.id) + '">아니요, 별도 카드</button></div></div>';
      }
      if (it.kind === 'pay-first-confirm') {
        // 🆕 v2.0.2 — 처음 1번만 심플 선확인 카드: 실제 알림 원문 1줄 + 주인 + [네, 자동 연결]/[이번만 기록]/[무시]
        var foBtns = ownerChoiceLabels().map(function (n) {
          return '<button type="button" class="btn-soft" style="flex:1 1 0;min-width:46px;min-height:36px;font-size:12px;" data-pp-first-owner="' + esc(n) + '" data-pp-id="' + esc(it.id) + '">' + esc(n) + '</button>';
        }).join('');
        if (it.topup) {
          // 🏦 v2.0.6 — 처음 보는 페이 충전 알림: "네이버페이 충전(+80,000원)이 왔어요. 지갑에 연결해 등록해 드릴까요?"
          return '<div class="notif-pending-item" data-pp="' + esc(it.id) + '" data-pp-first="' + esc(it.id) + '" style="display:flex;flex-direction:column;gap:6px;">' +
            '<div class="notif-pending-title">' + esc(it.payName || '페이') + ' 충전(+' + Number(it.amount || 0).toLocaleString('ko-KR') + '원)이 왔어요. 지갑에 연결해 등록해 드릴까요?</div>' +
            (it.rawSnippet ? '<div style="font-size:11.5px;color:var(--quiet);font-weight:700;line-height:1.4;word-break:break-all;background:var(--fill);border-radius:8px;padding:6px 8px;">' + esc(it.rawSnippet) + '</div>' : '') +
            '<div style="font-size:11.5px;color:var(--quiet);font-weight:700;">기본 주인: ' + esc(deviceOwner() || ownerChoiceLabels()[0] || '원준') + ' (이 폰 주인) · 지출 0원 · 페이 충전 이동</div>' +
            '<div style="display:flex;gap:5px;flex-wrap:wrap;">' +
              '<button type="button" class="btn-soft accent" style="flex:1 1 0;min-height:38px;font-size:12px;" data-pp-first="auto" data-pp-id="' + esc(it.id) + '">네, 연결</button>' +
              '<button type="button" class="btn-soft" style="flex:1 1 0;min-height:38px;font-size:12px;" data-pp-first="once" data-pp-id="' + esc(it.id) + '">이번만</button>' +
              '<button type="button" class="btn-soft" style="flex:0 0 auto;min-height:38px;font-size:12px;color:var(--red);" data-pp-first="ignore" data-pp-id="' + esc(it.id) + '">무시</button>' +
            '</div></div>';
        }
        return '<div class="notif-pending-item" data-pp="' + esc(it.id) + '" data-pp-first="' + esc(it.id) + '" style="display:flex;flex-direction:column;gap:6px;">' +
          '<div class="notif-pending-title">🔔 이런 알림이 왔어요 · ' + esc(it.payName || '페이') + ' ' + Number(it.amount || 0).toLocaleString('ko-KR') + '원</div>' +
          (it.rawSnippet ? '<div style="font-size:11.5px;color:var(--quiet);font-weight:700;line-height:1.4;word-break:break-all;background:var(--fill);border-radius:8px;padding:6px 8px;">' + esc(it.rawSnippet) + '</div>' : '') +
          '<div style="font-size:12px;font-weight:800;color:var(--text);">앞으로 이 지갑에 자동 기록할까요? 주인을 골라 주세요.</div>' +
          '<div style="display:flex;gap:5px;flex-wrap:wrap;">' + foBtns + '</div>' +
          '<div style="display:flex;gap:5px;flex-wrap:wrap;">' +
            '<button type="button" class="btn-soft accent" style="flex:1 1 0;min-height:38px;font-size:12px;" data-pp-first="auto" data-pp-id="' + esc(it.id) + '">네, 자동 연결</button>' +
            '<button type="button" class="btn-soft" style="flex:1 1 0;min-height:38px;font-size:12px;" data-pp-first="once" data-pp-id="' + esc(it.id) + '">이번만 기록</button>' +
            '<button type="button" class="btn-soft" style="flex:0 0 auto;min-height:38px;font-size:12px;color:var(--red);" data-pp-first="ignore" data-pp-id="' + esc(it.id) + '">무시</button>' +
          '</div></div>';
      }
      if (it.kind === 'pay-owner-confirm') {
        var poBtns = ownerChoiceLabels().map(function (n) {
          return '<button type="button" class="btn-soft accent" style="flex:1 1 0;min-width:46px;min-height:38px;font-size:12px;" data-pp-owner="' + esc(n) + '" data-pp-id="' + esc(it.id) + '">' + esc(n) + '</button>';
        }).join('');
        return '<div class="notif-pending-item" data-pp="' + esc(it.id) + '" style="display:flex;flex-direction:column;gap:6px;">' +
          '<div class="notif-pending-title">❓ 누구 건가요? · ' + esc(it.payName || '페이') + ' ' + Number(it.amount || 0).toLocaleString('ko-KR') + '원 · ' + esc(it.title || '') + '</div>' +
          (it.rawSnippet ? '<div style="font-size:11px;color:var(--quiet);font-weight:700;line-height:1.4;">알림: ' + esc(it.rawSnippet) + '</div>' : '') +
          '<div style="display:flex;gap:5px;flex-wrap:wrap;">' + poBtns + '<button type="button" class="btn-soft" style="flex:1 1 0;min-width:44px;min-height:38px;font-size:12px;color:var(--red);" data-pp-owner="ignore" data-pp-id="' + esc(it.id) + '">무시</button></div></div>';
      }
      var cs = payWalletCandidates(it.payName);
      var ownerCount = {}; cs.forEach(function (w) { ownerCount[String(w.owner || '공동')] = (ownerCount[String(w.owner || '공동')] || 0) + 1; });
      var btns = cs.map(function (w) {
        var ow = String(w.owner || '공동');
        var val = (ownerCount[ow] === 1 && ow !== '공동') ? ow : ('key:' + w._key);
        var extra = (ownerCount[ow] > 1) ? (' (' + (Number(w.balance) || 0).toLocaleString('ko-KR') + '원)') : '';
        return '<button type="button" class="btn-soft accent" style="flex:1 1 0;min-height:38px;font-size:12px;" data-pp-who="' + esc(val) + '" data-pp-id="' + esc(it.id) + '">' + esc(ow) + ' ' + esc(w.name) + esc(extra) + '</button>';
      }).join('');
      return '<div class="notif-pending-item" data-pp="' + esc(it.id) + '" style="display:flex;flex-direction:column;gap:6px;">' +
        '<div class="notif-pending-title">' + esc(it.payName) + ' ' + Number(it.amount || 0).toLocaleString('ko-KR') + '원 · ' + esc(it.title || '') + ' — 어느 지갑인가요?</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;">' + btns + '<button type="button" class="btn-soft" style="flex:0 0 auto;min-height:38px;font-size:12px;color:var(--red);" data-pp-who="skip" data-pp-id="' + esc(it.id) + '">건너뛰기</button></div></div>';
    }).join('');
    list.querySelectorAll('[data-pp-yes]').forEach(function (b) { b.onclick = function () { applyPendingPayChoice(b.getAttribute('data-pp-yes'), 'yes'); }; });
    list.querySelectorAll('[data-pp-no]').forEach(function (b) { b.onclick = function () { applyPendingPayChoice(b.getAttribute('data-pp-no'), 'no'); }; });
    list.querySelectorAll('[data-pp-who]').forEach(function (b) { b.onclick = function () { applyPendingPayChoice(b.getAttribute('data-pp-id'), b.getAttribute('data-pp-who')); }; });
    list.querySelectorAll('[data-pp-jump]').forEach(function (b) { b.onclick = function () { applyBalanceJumpChoice(b.getAttribute('data-pp-id'), b.getAttribute('data-pp-jump')); }; });
    list.querySelectorAll('[data-pp-owner]').forEach(function (b) { b.onclick = function () { applyPayOwnerConfirm(b.getAttribute('data-pp-id'), b.getAttribute('data-pp-owner')); }; });
    // 🆕 v2.0.2 — 선확인 카드: 주인 선택(기억) + [네, 자동 연결]/[이번만 기록]/[무시]
    var firstOwnerPick = {};
    list.querySelectorAll('[data-pp-first-owner]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-pp-id'); firstOwnerPick[id] = b.getAttribute('data-pp-first-owner');
        var box = list.querySelector('[data-pp-first="' + id + '"]');
        if (box) box.querySelectorAll('[data-pp-first-owner]').forEach(function (x) { x.classList.toggle('accent', x === b); });
      };
    });
    list.querySelectorAll('[data-pp-first]').forEach(function (b) {
      if (b.hasAttribute('data-pp-first-owner')) return;
      b.onclick = function () {
        var id = b.getAttribute('data-pp-id'); var dec = b.getAttribute('data-pp-first');
        var ow = firstOwnerPick[id] || deviceOwner() || (ownerChoiceLabels()[0] || '원준');
        applyPayFirstConfirm(id, ow, dec);
      };
    });
  }
  /* ----- 🔗 지역화폐(착·섬섬여수페이) ↔ 삼성월렛/카드 페어링 ----- */
  function readChakMap() { try { var o = JSON.parse(localStorage.getItem(K_CHAK_MAP) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  function writeChakMap(m) { try { localStorage.setItem(K_CHAK_MAP, JSON.stringify(m)); } catch (e) {} }
  function readChakPend() { try { var a = JSON.parse(localStorage.getItem(K_CHAK_PEND) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function writeChakPend(a) { try { localStorage.setItem(K_CHAK_PEND, JSON.stringify((a || []).filter(function (x) { return x && (Date.now() - (x.ts || 0)) < 15 * 60 * 1000; }).slice(-20))); } catch (e) {} }
  function extractCardLast4(text) {
    var t = String(text || '');
    var m = /(?:끝\s*(?:4\s*자리|네\s*자리|자리)|끝자리|끝\s*4)[^0-9]{0,6}([0-9]{2,4})/.exec(t);
    if (m) { var v = m[1]; return v.length >= 4 ? v.slice(-4) : v; }
    m = /([0-9]{4})\s*\*{2,}/.exec(t); if (m) return m[1];
    m = /카드\s*번호[^0-9]{0,8}([0-9]{4})/.exec(t); if (m) return m[1];
    m = /\(([0-9]{4})\s*\*+\)/.exec(t); if (m) return m[1];
    m = /\(([0-9]{4})\)/.exec(t); if (m) return m[1];
    m = /(?:카드|승인)[^0-9]{0,6}([0-9]{4})[^0-9]/.exec(t); if (m) return m[1];
    return '';
  }
  function extractCardIssuer(text) {
    var t = String(text || '');
    var brands = [['NH체크', /NH\s*체크|농협\s*체크/], ['NH', /NH\s*농협|농협카드|NH카드/], ['신한체크', /신한\s*체크/], ['신한', /신한카드|신한\s*카드/], ['KB', /KB\s*국민|국민카드|KB카드|KB\s*카드/i], ['삼성', /삼성카드/], ['현대', /현대카드/], ['롯데', /롯데카드/], ['하나', /하나카드/], ['우리', /우리카드/], ['BC', /BC카드|비씨카드/i], ['카카오뱅크', /카카오뱅크\s*카드|카카오뱅크\s*체크/], ['토스뱅크', /토스뱅크\s*카드|토스뱅크\s*체크/]];
    for (var i = 0; i < brands.length; i++) if (brands[i][1].test(t)) return brands[i][0];
    return '';
  }
  function cardKeyFor(text) { var l4 = extractCardLast4(text); if (!l4) return ''; var iss = extractCardIssuer(text) || '카드'; return iss + '|' + l4; }
  function learnCardWallet(cardKey, cardLabel, walletName, opts) {
    if (!cardKey) return null;
    var m = readChakMap(); var e = m[cardKey] || { count: 0, confirmed: false };
    e.wallet = canonicalPayName(walletName || e.wallet || ''); e.label = cardLabel || e.label || cardKey;
    e.count = (Number(e.count) || 0) + 1; e.at = Date.now();
    if (opts && opts.confirmed) e.confirmed = true;
    m[cardKey] = e; writeChakMap(m); return e;
  }
  function rememberCardReject(cardKey) { var m = readChakMap(); if (m[cardKey]) { m[cardKey].rejected = true; writeChakMap(m); } }
  function isRegionalParsed(p) {
    if (!p) return false;
    try { if (window.WooriPayDict && typeof WooriPayDict.isRegionalName === 'function' && p.payName && WooriPayDict.isRegionalName(p.payName)) return true; } catch (e) {}
    return p.method === '지역화폐' || /(여수페이|섬섬여수페이|지역화폐|지역상품권|사랑상품권|chak|착)/i.test(String(p.payName || p.noteDraft || ''));
  }
  function isSamsungWalletParsed(p) { return !!(p && (p.payName === '삼성월렛' || p.payName === '삼성페이' || /(삼성\s*월렛|삼성\s*페이|Samsung\s*(Wallet|Pay))/i.test(String(p.raw || '')))); }
  /** 학습된 (카드사+끝4자리 ↔ 지역화폐 지갑) 적용 — 카드/삼성월렛 알림이 먼저 떠도 지역화폐로 분류 */
  function applyChakLearningToParsed(parsed) {
    if (!parsed || isRegionalParsed(parsed)) return parsed;
    if (!(isSamsungWalletParsed(parsed) || /(신용카드|체크카드|카드\s*승인|일시불|할부)/.test(String(parsed.raw || '')) || parsed.cardName)) return parsed;
    var key = cardKeyFor(String(parsed.raw || '') + ' ' + String(parsed.cardName || '') + ' ' + String(parsed.noteDraft || ''));
    if (!key) return parsed;
    var m = readChakMap(); var e = m[key];
    if (e && !e.rejected && (e.confirmed || Number(e.count) >= 2) && e.wallet) {
      parsed.method = '지역화폐';
      parsed.payName = e.wallet;
      parsed.chakLearned = { key: key, wallet: e.wallet };
    }
    return parsed;
  }
  function sameMerchantLoose(a, b) {
    if (sameMerchantCore(a, b)) return true;
    var na = normKey(a), nb = normKey(b);
    if (!na || !nb) return true;
    return na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0;
  }
  /** 지역화폐 알림이 도착했을 때 — 15분 안 같은 금액·가맹점의 삼성월렛/카드 기록과 합체 + 카드↔지갑 학습 */
  function tryMergeChakCardPayment(parsed, opts) {
    if (!isRegionalParsed(parsed)) return null;
    // ❓ v2.0.1 — 지역화폐 알림도 소유자가 명시돼 있지 않으면 합체·잔액 반영 전에 1탭 확인 대기
    if (payNeedsOwnerConfirm(parsed, opts || {})) {
      queuePayOwnerConfirm(parsed, opts || {}, { amount: Math.round(Number(parsed.amount) || 0), title: parsed.title || parsed.merchant || '', date: parsed.date, type: parsed.type || '지출', topup: false, dir: 'out' });
      return null;
    }
    var amount = Math.round(Number(opts.amount) || Number(parsed.amount) || 0);
    var now = Date.now();
    var pend = readChakPend();
    var hitIdx = -1;
    for (var i = pend.length - 1; i >= 0; i--) {
      var e = pend[i]; if (!e || e.merged) continue;
      if (Math.round(Number(e.amount) || 0) !== amount) continue;
      if (now - Number(e.ts || 0) > 15 * 60 * 1000) continue;
      if (!sameMerchantLoose(e.merchant || '', parsed.merchant || parsed.title || '')) continue;
      hitIdx = i; break;
    }
    if (hitIdx < 0) return null;
    var pe = pend[hitIdx];
    var txRaw = pe.txId ? localStorage.getItem(pe.txId) : null;
    var txObj = null; try { txObj = txRaw ? JSON.parse(txRaw) : null; } catch (e0) {}
    var wname = canonicalPayName(parsed.payName || '');
    var wallet = null;
    try { var rw = resolvePayWallet(parsed.payName, { amount: amount, notifBalance: parsed.notifBalance, direction: 'out' }); wallet = rw.wallet; } catch (eRw) {}
    if (txObj) {
      txObj.note = (String(txObj.note || '').replace(/\s*·\s*지역화폐[^·]*$/, '')) + ' · ' + (wname || '지역화폐') + (parsed.notifBalance != null ? (' 잔액 ' + Number(parsed.notifBalance).toLocaleString('ko-KR') + '원') : '') + (pe.rawCard ? ' · ' + pe.rawCard : '');
      txObj.method = '지역화폐'; txObj.payName = wname || parsed.payName || txObj.payName; txObj.payWallet = wallet ? wallet._key : txObj.payWallet; txObj.chakMerged = true;
      if (txObj.who === '공동' || !txObj.who) { if (wallet && wallet.owner && wallet.owner !== '공동') txObj.who = wallet.owner; }
      try { localStorage.setItem(txObj.id || pe.txId, JSON.stringify(txObj)); } catch (e1) {}
      if (wallet && parsed.notifBalance != null) {
        syncWalletFromNotif(parsed.payName, { notifBalance: parsed.notifBalance, balance: parsed.notifBalance, amount: amount, postedAt: opts.postedAt, histLabel: (txObj.title || '결제'), histDelta: -amount, histKind: 'use', rawSnippet: rawSnippetOf({ rawSnippet: parsed.raw || (txObj.title || '결제') }), lastChange: String(opts.date || txObj.date || todayStr()).slice(5) + ' ' + (txObj.title || '결제') + ' -' + amount.toLocaleString('ko-KR') }, wallet);
      }
      var e2 = Object.assign({}, pe, { merged: true, mergedTxId: pe.txId, mergedAt: now });
      pend[hitIdx] = e2; writeChakPend(pend);
      if (pe.cardKey && wname) {
        var lab = pe.cardLabel || pe.cardKey;
        var mapNow = readChakMap()[pe.cardKey];
        if (mapNow && (mapNow.confirmed || Number(mapNow.count) >= 1)) queueChakConfirm(pe.cardKey, lab, wname, parsed.payName);
        learnCardWallet(pe.cardKey, lab, wname, {});
      }
      try { reloadApp(); } catch (e2r) {}
      return txObj;
    }
    return null;
  }
  /** 카드·삼성월렛 알림이 기록된 직후 — 지역화폐 알림이 늦게 오면 합체할 수 있도록 15분 대기 목록에 남긴다 */
  function rememberCardPaymentForPair(parsed, tx) {
    try {
      if (!tx || !parsed || isRegionalParsed(parsed)) return;
      var rawAll = String(parsed.raw || '') + ' ' + String(parsed.cardName || '') + ' ' + String(parsed.noteDraft || '');
      var isCard = isSamsungWalletParsed(parsed) || /(신용카드|체크카드|카드\s*승인|일시불|할부)/.test(rawAll) || !!parsed.cardName;
      if (!isCard) return;
      var key = cardKeyFor(rawAll); var iss = extractCardIssuer(rawAll); var l4 = extractCardLast4(rawAll);
      var pend = readChakPend();
      pend.push({ ts: Date.now(), amount: Math.round(Number(tx.amount) || 0), merchant: tx.title || parsed.merchant || '', txId: tx.id, cardKey: key, cardLabel: key ? ((iss || '카드') + ' ' + l4 + '*') : '', rawCard: [iss, l4 ? l4 + '*' : '', parsed.payName === '삼성월렛' ? '삼성월렛' : ''].filter(Boolean).join(' ') });
      writeChakPend(pend);
    } catch (e) {}
  }
  function learnBankHolderAlias(holder, title) {
    var h = normKey(String(holder || '').replace(/[*]/g, ''));
    var t = String(title || '').trim();
    if (h.length < 2 || !t) return;
    try {
      var m = JSON.parse(localStorage.getItem('notif_holder_alias_v1') || '{}') || {};
      m[h] = t; localStorage.setItem('notif_holder_alias_v1', JSON.stringify(m));
    } catch (e) {}
  }
  function bankHolderAlias(holder) {
    var h = normKey(String(holder || '').replace(/[*]/g, ''));
    if (h.length < 2) return '';
    try { var m = JSON.parse(localStorage.getItem('notif_holder_alias_v1') || '{}') || {}; return String(m[h] || ''); } catch (e) { return ''; }
  }
  /** 🏦 계좌이체 알림 ↔ 이미 기록된 고정비 1탭 납부(또는 같은 금액 고정비 지출) 중복 합체 */
  function tryMergeFixedPlanNotification(parsed, date, amount, rawNote) {
    try {
      var holder = parsed.bankHolder || parsed.merchant || '';
      var alias = bankHolderAlias(holder);
      var dNum = new Date(date + 'T12:00:00').getTime();
      var cands = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('tx_') !== 0) continue;
        var t = null; try { t = JSON.parse(localStorage.getItem(k)); } catch (e) { continue; }
        if (!t || t.deleted || t.type !== '지출' || Math.round(Number(t.amount) || 0) !== Math.round(amount)) continue;
        var td = new Date(String(t.date || '') + 'T12:00:00').getTime();
        if (isNaN(td) || Math.abs(td - dNum) > 2 * 86400000) continue;
        var isPaidFixed = /고정지출\s*1탭\s*납부/.test(String(t.note || '')) || (t.fixed && /고정비|납부/.test(String(t.note || '')));
        if (!isPaidFixed) continue;
        var titleHit = alias ? normKey(t.title) === normKey(alias) : true;
        if (alias && !titleHit) continue;
        // 같은 금액의 고정비 납부가 1건이면 합체. 여러 건이면 제목이 비슷한 것만.
        cands.push(t);
      }
      if (!cands.length) return null;
      var pick = cands[0];
      if (cands.length > 1) {
        var hk = normKey(holder);
        var best = cands.filter(function (t) { return hk && normKey(t.title).indexOf(hk.slice(0, 2)) >= 0; });
        if (!best.length) return null;    // 우연한 동일 금액 오병합 방지 — 애매하면 새로 기록
        pick = best[0];
      }
      pick.note = (String(pick.note || '').replace(/\s*·\s*알림 합체\([^)]*\)\s*$/, '')) + ' · 알림 합체(' + (parsed.bankName || '계좌') + ' ' + holder + ')';
      pick.bankNotifMerged = true;
      pick.balanceAfter = parsed.bankBalance != null ? parsed.bankBalance : pick.balanceAfter;
      try { localStorage.setItem(pick.id, JSON.stringify(pick)); } catch (e2) {}
      if (holder) learnBankHolderAlias(holder, pick.title);
      return pick;
    } catch (e3) { return null; }
  }

  function deductWallet(wallet, amount, opts) {
    if (!wallet || !(amount > 0)) return false;
    opts = opts || {};
    var wallets = walletList();
    var target = null;
    for (var i = 0; i < wallets.length; i++) {
      if (normKey(wallets[i].name) === normKey(wallet.name)) {
        if (!target || String(wallets[i].owner || '') === String(wallet.owner || '')) target = wallets[i];
      }
    }
    if (!target) return false;
    try {
      var raw = JSON.parse(localStorage.getItem(target.key));
      if (!raw) return false;
      var cur = Number(raw.balance) || 0;
      var amt = Math.round(Number(amount) || 0);
      if (amt > cur) {
        // 🚨 잔액 부족(마이너스 직전) — 0원으로 뭉개지 않고 충전 시점을 1탭으로 묻는다
        raw.balance = Math.max(0, cur);
        raw.shortDebt = { need: amt, before: cur, at: Date.now() };
        localStorage.setItem(target.key, JSON.stringify(raw));
        setTimeout(function () {
          try {
            if (window.WooriPayUI && WooriPayUI.openPayShortfallModal && document.visibilityState === 'visible') {
              raw._key = target.key;
              WooriPayUI.openPayShortfallModal(raw, amt, function () { reloadApp(); });
            }
          } catch (eP) {}
        }, 400);
        return false;
      }
      raw.balance = cur - amt;
      raw.lastChange = new Date().toISOString().slice(5, 10) + ' 사용 -' + amt.toLocaleString('ko-KR');
      raw.auto = true;
      try {
        var dnow = new Date();
        var hl = Array.isArray(raw.history) ? raw.history.slice(-119) : [];
        hl.push({ at: dnow.getTime(), date: dnow.toISOString().slice(5, 10) + ' ' + pad2(dnow.getHours()) + ':' + pad2(dnow.getMinutes()), label: String(opts.label || '사용').slice(0, 60), delta: -amt, balance: raw.balance, src: opts.src || 'notif', kind: 'use' });
        raw.history = hl;
      } catch (eHd) {}
      localStorage.setItem(target.key, JSON.stringify(raw));
      return true;
    } catch (e) { return false; }
  }

  function reloadApp() {
    try {
      if (window.WooriAIApp && typeof window.WooriAIApp.reloadAll === 'function') { window.WooriAIApp.reloadAll(); return; }
      if (window.WooriAIApp && typeof window.WooriAIApp.render === 'function') { window.WooriAIApp.render(); return; }
      if (window.WooriAppHooks && typeof window.WooriAppHooks.reloadAll === 'function') window.WooriAppHooks.reloadAll();
    } catch (e) {}
  }

  function addTxFromParsed(parsed, opts) {
    if (parsed && (parsed.orderFail || parsed.blockedReason === 'order_fail')) return null;   // ⚠️ 잔액 부족·주문 실패는 절대 기록 금지
    opts = opts || {};
    var date = /^\d{4}-\d{2}-\d{2}$/.test(String(opts.date || parsed.date || '')) ? String(opts.date || parsed.date) : todayStr();
    var title = String(opts.title != null ? opts.title : (parsed.title || parsed.merchant || '')).trim();
    var amount = Math.round(Number(opts.amount != null ? opts.amount : parsed.amount) || 0);
    if (!title || !(amount > 0)) return null;
    // 🔗 지역화폐(착·섬섬여수페이 등) 알림 ↔ 15분 안 같은 금액·가맹점의 삼성월렛/카드 기록 → 1건으로 합체 + 카드↔지갑 학습
    if (!opts.noPayPair && !opts.forceWalletKey) {
      try { var mergedChak = tryMergeChakCardPayment(parsed, { amount: amount, date: opts.date || parsed.date || todayStr(), postedAt: opts.postedAt }); if (mergedChak) { markSeen(parsed); return mergedChak; } } catch (eCk) {}
    }
    // 💳 페이 충전 알림 — 새 지출로 중복 등록하지 않고 지갑 잔액만 최신으로 올린다
    if (parsed.payTopup) {
      var upW = applyTopupToWallet(parsed, { postedAt: opts.postedAt, date: date });
      markSeen(parsed); reloadApp();
      if (upW) return { id: '', type: '기타', title: title, amount: amount, walletTopup: true, payName: parsed.payName, date: date };
      return null;
    }
    // 🏦 계좌이체 알림 ↔ 고정비 1탭 납부 중복 합체(별칭 학습)
    if (parsed.notifKind === 'bank' && parsed.bankHolder && !opts.noMerge) {
      var mergedP = tryMergeFixedPlanNotification(parsed, date, amount, parsed.noteDraft || '');
      if (mergedP) { markSeen(parsed); reloadApp(); return mergedP; }
    }
    var type = opts.type || parsed.type || '지출';
    var category = opts.category || parsed.category || (type === '수입' ? '부수입·기타수입' : '기타');
    var method = opts.method || parsed.method || '기타';
    var who = opts.who || parsed.who || (peopleList()[0] || '사용자 1');
    var note = opts.note != null ? String(opts.note).trim() : String(parsed.noteDraft || '').trim();
    var id = opts.id || ('tx_' + date.replace(/-/g, '') + '_' + base36());
    var tx = {
      id: id, type: type, fixed: false, date: date, category: category, method: method,
      title: title, amount: amount, who: who, note: note
    };
    // 🛡️ v2.0.9 — 숨은 meta(occurredAtMs·은행 통장·알림 종류) 보존 — 내 계좌 간 이체 짝맞춤·이상치 경고·1원 교차 검산의 근거
    try {
      var T9m = window.WooriTrustV202;
      var occMs9 = Number(parsed && parsed.__occurredAtMs) || Number(opts.postedAt) || Date.now();
      if (T9m && typeof T9m.buildMeta === 'function') {
        tx = T9m.buildMeta(tx, { source: 'alert', occurredAt: (parsed && parsed.__occurredAtIso) || '', merchantNorm: (parsed && (parsed.merchant || parsed.title)) || title });
      }
      var m9 = (tx.meta && typeof tx.meta === 'object') ? tx.meta : {};
      m9.occurredAtMs = occMs9;
      if (parsed) {
        if (parsed.notifKind) m9.notifKind = parsed.notifKind;
        if (parsed.bankName) m9.bankName = parsed.bankName;
        if (parsed.bankAccount || parsed.accountMasked) m9.bankAccount = parsed.bankAccount || parsed.accountMasked;
        if (parsed.bankBalance != null) m9.bankBalance = Number(parsed.bankBalance) || 0;
        if (parsed.bankHolder) m9.bankHolder = parsed.bankHolder;
      }
      tx.meta = m9;
    } catch (eM9) {}
    var instMonths = (type === '지출') ? Math.max(1, Math.min(120, Math.round(Number(opts.installmentMonths != null ? opts.installmentMonths : parsed.installmentMonths) || 1))) : 1;
    var txTags = (window.WooriTxUtil && typeof window.WooriTxUtil.mergeTags === 'function')
      ? window.WooriTxUtil.mergeTags(opts.tags || (parsed && parsed.tags) || [], window.WooriTxUtil.extractTags(note), window.WooriTxUtil.extractTags(title))
      : [];
    if (txTags.length) tx.tags = txTags;
    if (instMonths >= 2) { tx.installmentMonths = instMonths; tx.instFree = !!(opts.instFree != null ? opts.instFree : parsed.instFree); }
    if (type === '이체') {
      tx.category = '이체';
      if (parsed && parsed.transferPurpose) {
        tx.transferPurpose = parsed.transferPurpose; tx.transferTarget = parsed.transferTarget || '';
        tx.category = (parsed.transferPurpose === 'pension' || parsed.transferPurpose === 'irp') ? '연금 납입' : '계좌이동/투자';
        if (parsed.transferPurposeLabel && note.indexOf('🎯') < 0) tx.note = (note ? note + ' · ' : '') + '🎯 ' + parsed.transferPurposeLabel;
      }
      if (!tx.method || tx.method === '기타') tx.method = '계좌이체';
      var tMeta = opts.transferMeta || (parsed && parsed.transferMeta) || null;
      if (tMeta && typeof tMeta === 'object') {
        try { tx.transferMeta = JSON.parse(JSON.stringify(tMeta)); } catch (e) { tx.transferMeta = tMeta; }
        if (!tx.transferMeta.amount) tx.transferMeta.amount = amount;
        if (!tx.transferMeta.direction) tx.transferMeta.direction = '계좌이체';
      } else {
        tx.transferMeta = { direction: '계좌이체', fromRef: '', toRef: '', fromLabel: '', toLabel: '', amount: amount, balanceApplied: false, applied: [], appliedAt: '' };
      }
    }
    // 💳 페이 지갑 3단계 매칭 — 애매하면 기록을 만들지 않고 1탭 선택 대기(주인 고르기)에 담는다 (v1.0.209)
    var payPlan = null;
    if (parsed.payName && (type === '지출' || type === '수입') && !parsed.payTopup) {
      // ✋ v2.0.2 — 수동(manual) 지갑은 알림 자동 파서 0건 무시
      if (!opts.forceWalletKey && !opts.noWallet && !opts.ownerConfirmed && isPayAutoIgnored(parsed.payName)) return null;
      // 🆕 v2.0.2 — 처음 보는 페이 알림은 딱 1번 심플 선확인 카드 ([네, 자동 연결]/[이번만 기록]/[무시])
      if (!opts.forceWalletKey && !opts.noWallet && payNeedsFirstConfirm(parsed, opts)) {
        queuePayFirstConfirm(parsed, opts, { amount: amount, title: title, date: date, type: type, topup: false, dir: (type === '수입' || parsed.notifKind === 'pay_cashback') ? 'in' : 'out' });
        return null;
      }
      // ❓ v2.0.1 — 자동 알림의 페이 주인이 애매하면 가계부 기록·잔액 반영 전에 1탭 확인을 먼저 받는다
      if (!opts.forceWalletKey && !opts.noWallet && payNeedsOwnerConfirm(parsed, opts)) {
        queuePayOwnerConfirm(parsed, opts, { amount: amount, title: title, date: date, type: type, topup: false, dir: (type === '수입' || parsed.notifKind === 'pay_cashback') ? 'in' : 'out' });
        return null;
      }
      if (opts.forceWalletKey) {
        var fw = ledgerPayWalletList().filter(function (w) { return w._key === opts.forceWalletKey; })[0] || null;
        payPlan = { wallet: fw, pending: false, via: 'forced' };
      } else if (opts.noWallet) {
        payPlan = { wallet: findPayWallet(parsed.payName, { amount: amount, notifBalance: parsed.notifBalance, direction: (type === '수입' || parsed.notifKind === 'pay_cashback') ? 'in' : 'out', owner: opts.who || parsed.ownerExplicit || '', ownerExplicit: parsed.ownerExplicit || '' }), pending: false, via: 'noforce' };
      } else {
        payPlan = resolvePayWallet(parsed.payName, { amount: amount, notifBalance: parsed.notifBalance, direction: (type === '수입' || parsed.notifKind === 'pay_cashback') ? 'in' : 'out', owner: opts.who || parsed.ownerExplicit || '', ownerExplicit: parsed.ownerExplicit || '' });
      }
      if (payPlan.pending) {
        queuePayPendingOwner(parsed, opts, { amount: amount, title: title, date: date, type: type });
        return null;
      }
      if (payPlan.wallet) {
        tx.payWallet = payPlan.wallet._key;
        if (opts.forceWalletKey && payPlan.wallet.owner && payPlan.wallet.owner !== '공동') { tx.who = payPlan.wallet.owner; who = tx.who; }
      }
    }
    localStorage.setItem(id, JSON.stringify(tx));
    try { if (window.WooriTxUtil && typeof window.WooriTxUtil.markLastSaved === 'function') window.WooriTxUtil.markLastSaved(tx); } catch (eLast) {}
    // 🔁 이체 목적 연동 (코인 원화 예수금 / 증권 예수금 / 연금 계좌) + 별칭 1회 학습
    if (tx.type === '이체' && tx.transferPurpose) {
      try {
        var appliedDest = applyTransferDestination(tx);
        if (appliedDest) { tx.transferApplied = { kind: appliedDest.kind, name: appliedDest.name, balance: appliedDest.balance }; localStorage.setItem(id, JSON.stringify(tx)); }
        if (parsed && !opts.noLearn && !(parsed.transferByAlias)) { var lk = learnTransferAlias(String(parsed.raw || '') + ' ' + String(parsed.rawKey || ''), parsed.bankHolder || '', tx.transferPurpose, tx.transferTarget || ''); if (lk) tx.transferAliasKey = lk; }
        reloadApp();
      } catch (eTd) {}
    }
    if (instMonths >= 2) {
      try {
        if (window.WooriTxUtil && typeof window.WooriTxUtil.buildInstallmentEntries === 'function') {
          var entries = window.WooriTxUtil.buildInstallmentEntries(tx, instMonths);
          window.WooriTxUtil.saveEntries(entries);
        }
      } catch (eSplit) {}
    }
    // 💳 페이 지갑 연동 — 3단계 매칭으로 고른 지갑에만 반영(주인·잔액 역산 → 애매하면 보류). 사용 내역(history)도 기록
    if (parsed.payName && !parsed.payTopup && (type === '지출' || type === '수입' || parsed.notifKind === 'pay_cashback')) {
      var syncW = (payPlan && payPlan.wallet) ? payPlan.wallet : findPayWallet(parsed.payName, { amount: amount, notifBalance: parsed.notifBalance, direction: (type === '수입' || parsed.notifKind === 'pay_cashback') ? 'in' : 'out' });
      if (syncW) {
        if (type === '수입' && parsed.notifKind === 'pay_cashback') {
          syncWalletFromNotif(parsed.payName, { balance: parsed.notifBalance, amount: amount, postedAt: opts.postedAt, delta: (parsed.notifBalance == null) ? amount : 0, histDelta: amount, histKind: 'cashback', histLabel: title || '캐시백', rawSnippet: rawSnippetOf({ rawSnippet: parsed.raw || ((title || '') + ' ' + (note || '')) }), lastChange: date.slice(5) + ' 캐시백 +' + amount.toLocaleString('ko-KR') }, syncW);
        } else if (parsed.notifBalance != null) {
          syncWalletFromNotif(parsed.payName, { balance: parsed.notifBalance, amount: amount, postedAt: opts.postedAt, histDelta: -amount, histKind: 'use', histLabel: title || '결제', rawSnippet: rawSnippetOf({ rawSnippet: parsed.raw || ((title || '') + ' ' + (note || '')) }), lastChange: date.slice(5) + ' ' + (title || '결제') + ' -' + amount.toLocaleString('ko-KR') }, syncW);
        } else if (type === '지출') {
          deductWallet(syncW, amount, { label: title || '결제' });
        }
      } else if (type === '지출' && parsed.wallet && !opts.skipWallet) {
        deductWallet(parsed.wallet, amount, { label: title || '결제' });
      }
    }

    // 💰 이자 입금 → 같은 기간 자동 추정 내역 교체(중복 방지) · 이체 → 파킹통장 잔액·일할 반영
    try {
      if (window.WooriInterest) {
        if (type === '이체' && typeof window.WooriInterest.applyTransferTx === 'function') window.WooriInterest.applyTransferTx(tx);
        if (type === '수입' && typeof window.WooriInterest.reconcileActual === 'function') window.WooriInterest.reconcileActual(tx);
      }
    } catch (eInt) {}
    if (!opts.skipMarkSeen) markSeen(parsed);
    reloadApp();
    return tx;
  }

  /* ------------------------------------------------------------
   * 5. [공유] → 포켓집사 텍스트 처리 (알림 접근 권한 없음)
   * ------------------------------------------------------------
   * · notif_auto_enabled 가 켜져 있어도 공유 결제는 묻지 않고 바로 저장하지 않는다.
   *   → "○○○ 12,500원, 가계부에 등록할까요?" 확인 팝업(취소 / 등록)을 먼저 띄운 뒤 [등록]을 누른 것만 저장한다.
   */
  var _refreshing = false;
  var _shareConfirmQueue = [];

  /* ------------------------------------------------------------
   * 5-b. 🔔 상단 알림 자동 읽기 — NotificationListenerService 가 모은 결제 알림 큐 처리
   * ------------------------------------------------------------
   * · 상단 알림 접근 권한을 이용자가 직접 허용한 경우에만 네이티브가 결제 알림을 모아 둔다.
   * · 결제 알림은 확인 팝업 없이 가계부에 자동 기입한다. (취소 알림은 제외)
   * · 🧠 학습 규칙 → 카테고리·결제수단 우선 적용 · 10분 안 같은 날짜·금액·가맹점 중복은 1건만
   */
  var _refreshingQueue = false;
  var _queueLastCount = 0;

  function processQueueItem(item) {
    // 🚫 피클(Pickle) 앱 알림은 결제 알림이 아니라 채팅·안내 알림 — 건너뛴다
    if (isPickleNotification(item)) return { added: false, skipped: true, parsed: { canAutoAdd: false, looksLikePickle: true } };
    var title = String((item && item.title) || '');
    var text = String((item && item.text) || '');
    var combined = (title ? title + '\n' : '') + text;
    var parsed = parsePaymentMessage(combined, { source: '알림 자동 기입' });
    if (parsed.billingNotice) { try { recordCardBillingUpcoming(parsed); } catch (eBb) {} }
    // 🔁 v2.0.9 — trust-v209 실연결: 결제 취소 짝맞춤 · 내 계좌 간 이체 자동 짝맞춤(±5분·동일 금액) · 본인 이름 이체 후보 카드
    try {
      if (window.WooriTrust209 && typeof window.WooriTrust209.beforeQueueItem === 'function') {
        var t209 = window.WooriTrust209.beforeQueueItem(parsed, {
          title: title, text: text, combined: combined, item: item,
          hooks: { addTxFromParsed: addTxFromParsed, isDuplicate: isDuplicate, markSeen: markSeen, showToast: showToast, getAutoMode: getAutoMode, queueForReview: queueForReview, pushRecentAuto: pushRecentAuto, rememberCardPaymentForPair: rememberCardPaymentForPair, reloadApp: reloadApp }
        });
        if (t209 && t209.__handled) return t209.result;
      }
    } catch (e209) {}
    if (!parsed.canAutoAdd) return { added: false, skipped: true, parsed: parsed };
    // ✋ v2.0.2 — 문구에 페이 이름이 있으면 파서가 비워도 지갑 이름으로 찾아 수동 지갑 0건 무시 판정
    if (!parsed.payName) { try { var dpn = detectPayNameFromText(combined); if (dpn) parsed.payName = dpn; } catch (eDpn) {} }
    if (parsed.payName && isPayAutoIgnored(parsed.payName)) return { added: false, skipped: true, manualIgnored: true, parsed: parsed };
    try { applyChakLearningToParsed(parsed); } catch (eCl) {}
    // 🔗 지역화폐(착·섬섬여수페이 등) 알림이 먼저 온 삼성월렛/카드 기록과 15분 안 같은 금액·가맹점이면 → 중복 검사보다 먼저 1건으로 합체
    try {
      if (isRegionalParsed(parsed)) {
        var amtM = Math.round(Number(parsed.amount) || 0);
        var mrgP = tryMergeChakCardPayment(parsed, { amount: amtM, date: parsed.date, postedAt: item && item.postedAt });
        if (mrgP) { markSeen(parsed); return { added: false, merged: true, parsed: parsed, tx: mrgP }; }
      }
    } catch (eMgP) {}
    if (isDuplicate(parsed)) return { added: false, dup: true, parsed: parsed };
    // 🛟 v2.0.9 — 자동 기입 직전 복구점 스냅샷 (WooriTrustV202.takeSnapshot 실연결)
    try { if (window.WooriTrust209 && typeof window.WooriTrust209.beforeAutoEntry === 'function') window.WooriTrust209.beforeAutoEntry(parsed); } catch (eSnap9) {}
    // 🖐 확인 후 기입 모드 — 바로 가계부에 넣지 않고 대기함에 담아 둔다
    if (getAutoMode() === 'confirm') {
      var queued = queueForReview(parsed, combined);
      return { added: false, queued: queued, parsed: parsed };
    }
    // 🛡️ v2.0.9 — 확신 없는 금액(저신뢰)은 추측해서 바로 저장하지 않고 확인 대기함으로 (uncertainField)
    if (parsed.fieldTrust && parsed.fieldTrust.ok === false && !parsed.payTopup && !parsed.notifKind) {
      var queuedU = queueForReview(parsed, combined);
      return { added: false, queued: queuedU, uncertain: true, parsed: parsed };
    }
    var tx = addTxFromParsed(parsed, { note: parsed.noteDraft, postedAt: item && item.postedAt });
    if (tx) {
      pushRecentAuto(parsed, combined, tx); try { rememberCardPaymentForPair(parsed, tx); } catch (eRp) {}
      // ⚠️ v2.0.9 — 알림 기입 직후 이상치 경고(anomalyCheck) → 감자집사 말풍선 [이체로 바꾸기]/[맞아요, 지출]
      try { if (window.WooriTrust209 && typeof window.WooriTrust209.afterAutoEntry === 'function') window.WooriTrust209.afterAutoEntry(tx, parsed, combined, item); } catch (eAn9) {}
      // 📍 v2.0.5 — 실험(기본 OFF): 오프라인 결제 알림일 때만 GPS 1샷 상점 매칭 (좌표는 기기 안에만 저장 · 외부 전송 0)
      try {
        if (window.WooriGpsMerchant && typeof window.WooriGpsMerchant.handleNotification === 'function') {
          window.WooriGpsMerchant.handleNotification({ pkg: String((item && (item.package || item.pkg)) || ''), app: String((item && (item.app || item.applicationLabel)) || ''), title: title, text: text, merchant: tx.title || parsed.merchant || title, txId: tx.id });
        }
      } catch (eGps) {}
    }
    return { added: !!tx, parsed: parsed, tx: tx };
  }

  function refreshQueue(opts) {
    if (!isPersonalEdition()) return Promise.resolve(0);   // 스토어판: 상단 알림 리스너 없음
    if (!isAutoEnabled() && !(opts && opts.force)) return Promise.resolve(0);
    if (_refreshingQueue) return Promise.resolve(0);
    _refreshingQueue = true;
    return callNative('getPendingNotifications', {}).then(function (res) {
      var items = extractItems(res);
      _queueLastCount = items.length;
      if (!items.length) { _refreshingQueue = false; updateQueueNote(); return 0; }
      items.sort(function (a, b) { return (Number(a.postedAt) || 0) - (Number(b.postedAt) || 0); });
      var added = 0, dup = 0, skipped = 0, queued = 0;
      for (var i = 0; i < items.length; i++) {
        var r = processQueueItem(items[i]);
        if (r.added) added++;
        else if (r.queued) queued++;
        else if (r.dup) dup++;
        else skipped++;
      }
      return callNative('clearPendingNotifications', {}).then(function () {
        _queueLastCount = 0;
        _refreshingQueue = false;
        updateQueueNote();
        if (queued > 0) showToast('확인 후 기입 대기함에 ' + queued + '건이 담겼어요');
        else if (added > 0) showToast('🔔 결제 알림 ' + added + '건 자동 기록됐어요');
        else if (dup > 0) showToast('이미 10분 안에 기록한 같은 결제 알림이에요');
        return added;
      });
    }).catch(function () { _refreshingQueue = false; return 0; });
  }
  function refreshNotifications(opts) { return refreshQueue(opts); }

  function updateQueueNote(count) {
    var el = $('notifQueueNote');
    if (!el) return;
    var n = typeof count === 'number' ? count : _queueLastCount;
    var pn = readPendingReview().length;
    var bits = [];
    if (n > 0) bits.push('대기 중인 결제 알림 ' + n + '건이 있어요. 자동 기입을 켜 두면 앱을 열 때 ' + (getAutoMode() === 'confirm' ? '확인 후 기입 대기함에 담겨요.' : '바로 가계부에 반영돼요.'));
    if (pn > 0) bits.push('확인 후 기입 대기함에 ' + pn + '건이 있어요.');
    el.textContent = bits.join(' ');
  }

  function shareConfirmLabel(p) {
    var merch = String((p && (p.merchant || p.title)) || '결제').trim() || '결제';
    var amt = Math.round(Number(p && p.amount) || 0);
    var type = p && p.type === '이체' ? '이체' : (p && p.type === '수입' ? '수입' : '지출');
    return (type === '지출' ? '' : '[' + type + '] ') + merch + ' ' + amt.toLocaleString('ko-KR') + '원';
  }

  function shareConfirmHtml() {
    return '' +
      '<div class="sheet-backdrop" id="notifShareConfirmBackdrop" role="dialog" aria-modal="true" aria-labelledby="notifShareConfirmTitle" style="z-index:670;">' +
        '<div class="sheet" style="max-width:440px;">' +
          '<div class="sheet-handle"></div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '<h3 class="sheet-title" id="notifShareConfirmTitle" style="margin:0;">💬 공유 결제 · 가계부 등록 확인</h3>' +
            '<span id="notifShareConfirmCount" style="font-size:11px;color:var(--quiet);font-weight:700;"></span>' +
          '</div>' +
          '<div id="notifShareConfirmMsg" style="font-size:15px;font-weight:800;line-height:1.5;color:var(--text);margin:12px 0 6px;word-break:keep-all;"></div>' +
          '<div id="notifShareConfirmDetail" style="font-size:12px;line-height:1.55;color:var(--quiet);"></div>' +
          '<div class="sheet-actions" style="margin-top:14px;">' +
            '<button type="button" class="btn-soft" id="notifShareConfirmCancel" style="flex:1 1 0;min-width:0;height:46px;">취소</button>' +
            '<button type="button" class="btn-primary" id="notifShareConfirmOk" style="flex:1 1 0;min-width:0;height:46px;">등록</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function mountShareConfirm() {
    if ($('notifShareConfirmBackdrop')) return;
    var holder = document.createElement('div');
    holder.innerHTML = shareConfirmHtml();
    document.body.appendChild(holder.firstChild);
    var bd = $('notifShareConfirmBackdrop');
    if (bd) bd.onclick = function (e) { if (e.target === bd) shareConfirmCancel(); };
    if ($('notifShareConfirmCancel')) $('notifShareConfirmCancel').onclick = shareConfirmCancel;
    if ($('notifShareConfirmOk')) $('notifShareConfirmOk').onclick = shareConfirmOk;
  }

  function renderShareConfirm() {
    mountShareConfirm();
    var bd = $('notifShareConfirmBackdrop');
    if (!bd) return;
    if (!_shareConfirmQueue.length) { bd.classList.remove('open'); return; }
    var cur = _shareConfirmQueue[0];
    var p = cur.parsed || {};
    var msg = $('notifShareConfirmMsg');
    if (msg) msg.innerHTML = '&ldquo;' + esc(shareConfirmLabel(p)) + '&rdquo;, 가계부에 등록할까요?';
    var det = $('notifShareConfirmDetail');
    if (det) {
      var bits = [];
      if (p.date) bits.push('날짜 ' + esc(p.date));
      if (p.category) bits.push(esc(p.category));
      if (p.method) bits.push(esc(p.method));
      if (p.type === '이체') bits.push('이체(예산 제외)');
      det.innerHTML = (bits.length ? bits.join(' · ') + '<br>' : '') + '공유한 문구: ' + esc(String(cur.text || '').replace(/\s+/g, ' ').slice(0, 120));
    }
    var cnt = $('notifShareConfirmCount');
    if (cnt) cnt.textContent = _shareConfirmQueue.length > 1 ? ('1 / ' + _shareConfirmQueue.length) : '';
    bd.classList.add('open');
  }

  function shareConfirmCloseIfEmpty() {
    if (_shareConfirmQueue.length) { renderShareConfirm(); return; }
    var bd = $('notifShareConfirmBackdrop');
    if (bd) bd.classList.remove('open');
  }

  function shareConfirmCancel() {
    var cur = _shareConfirmQueue.shift();
    if (cur) showToast('취소했어요 · 가계부에 등록하지 않았어요');
    shareConfirmCloseIfEmpty();
  }

  function shareConfirmOk() {
    var cur = _shareConfirmQueue.shift();
    if (cur && cur.parsed) {
      var p = cur.parsed;
      if (!isDuplicate(p)) {
        var pendS0 = readPayPending().length;
        try { if (window.WooriTrust209 && typeof window.WooriTrust209.beforeAutoEntry === 'function') window.WooriTrust209.beforeAutoEntry(p); } catch (eSn1) {}
        var txSh = null;
        try { txSh = addTxFromParsed(p, { note: p.noteDraft }); } catch (e) {}
        if (txSh) { try { if (window.WooriTrust209 && typeof window.WooriTrust209.afterAutoEntry === 'function') window.WooriTrust209.afterAutoEntry(txSh, p, cur.text || '', null); } catch (eAn1) {} }
        // ❓ v2.0.1 — 공유 문구도 페이 소유자가 애매하면 1탭 확인 대기로 넘어간다(잘못된 '등록' 토스트 금지)
        if (readPayPending().length > pendS0) showToast('❓ 누구 페이인지 1탭으로 골라 주세요: ' + shareConfirmLabel(p));
        else showToast('✅ 가계부에 등록했어요: ' + shareConfirmLabel(p));
      } else {
        showToast('이미 10분 안에 등록한 같은 결제예요');
      }
    }
    shareConfirmCloseIfEmpty();
  }

  function refreshShared(opts) {
    if (_refreshing) return Promise.resolve(0);
    _refreshing = true;
    return callNative('getPendingSharedText', {}).then(function (res) {
      var items = extractItems(res);
      if (!items.length) { _refreshing = false; return 0; }
      return callNative('clearPendingSharedText', {}).then(function () {
        _refreshing = false;
        // 공유는 사용자가 직접 보낸 것이지만, 자동 기입이 켜져 있어도 확인 없이 바로 저장하지 않는다.
        // → 파싱된 결제는 "○○○ 12,500원, 가계부에 등록할까요?" 확인 팝업을 띄워 [등록]을 누른 것만 저장한다.
        if (!isAutoEnabled() && !(opts && opts.force)) {
          openModal(String(items[items.length - 1].text || ''));
          return 0;
        }
        var pendingText = '';
        for (var i = 0; i < items.length; i++) {
          var txt = String(items[i].text || '');
          var parsed = parsePaymentMessage(txt, { source: '공유' });
          if (parsed.canAutoAdd) {
            if (!isDuplicate(parsed)) _shareConfirmQueue.push({ parsed: parsed, text: txt });
          } else if (!parsed.canAutoAdd) {
            pendingText = txt;
          }
        }
        if (_shareConfirmQueue.length) renderShareConfirm();
        if (pendingText) openModal(pendingText);
        return 0;
      });
    }).catch(function () { _refreshing = false; return 0; });
  }

  /* ------------------------------------------------------------
   * 6. UI: 🔔 알림 자동 기입 · 문자/카톡 붙여넣기 모달
   * ------------------------------------------------------------ */
  var _lastParsed = null;

  function modalHtml() {
    return '' +
      '<div class="sheet-backdrop" id="notifLedgerBackdrop" role="dialog" aria-modal="true" aria-labelledby="notifLedgerTitle" style="z-index:640;">' +
      '  <div class="sheet" id="notifLedgerSheet" style="max-height:88vh;overflow:hidden;display:flex;flex-direction:column;">' +
      '    <div class="sheet-head" style="flex:0 0 auto;">' +
      '      <h3 class="sheet-title" id="notifLedgerTitle">🔔 알림 자동 기입 · 문자/카톡 붙여넣기</h3>' +
      '      <button type="button" class="icon-btn" id="notifLedgerCloseBtn" aria-label="닫기">✕</button>' +
      '    </div>' +
      '    <div id="notifLedgerScroll" style="flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;display:flex;flex-direction:column;gap:12px;padding:1px 2px 2px 0;margin-right:-2px;">' +
      '    <div id="notifPrivacyNote" style="font-size:12px;line-height:1.5;background:var(--fill,#f3f4f6);border-radius:10px;padding:9px 11px;margin-bottom:10px;color:var(--quiet,#5B6170);">' + (isPersonalEdition() ? '🔒 상단 알림·공유·붙여넣은 문구는 외부 서버로 전송되지 않고 폰 안에서만 읽어요.' : '🔒 공유하거나 붙여넣은 문구는 외부 서버로 전송되지 않고 폰 안에서만 읽어요.') + '</div>' +
      (isPersonalEdition() ? (
      '    <div id="notifAutoAccessBox" style="display:none;border:1px solid rgb(31 122 92 / .22);background:rgb(31 122 92 / .07);border-radius:12px;padding:10px 12px;margin-bottom:10px;flex-direction:column;gap:6px;">' +
      '      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
      '        <span id="notifAccessStatus" style="font-size:12.5px;font-weight:800;">상단 알림 자동 읽기 권한 확인 중…</span>' +
      '        <button type="button" class="ghost-btn" id="notifAccessBtn" style="font-size:12px;font-weight:800;padding:6px 10px;border-radius:9px;">상단 알림 자동 읽기 권한 켜기</button>' +
      '      </div>' +
      '      <div style="font-size:11.5px;line-height:1.5;color:var(--quiet,#5B6170);">켜 두면 <b>섬섬여수페이 · 삼성월렛 · 우리WON뱅킹</b> 같은 결제 알림이 뜨자마자 가계부에 자동 기록돼요. 같은 결제가 두 번 떠도 <b>1건만</b> 기록하고 결제 취소 알림은 제외해요.</div>' +
      '      <div id="notifQueueNote" style="font-size:11.5px;line-height:1.5;color:var(--quiet,#5B6170);"></div>' +
      '    </div>') : '') +
      '    <div id="notifShareGuide" style="border:1px solid rgb(37 99 235 / .18);background:rgb(37 99 235 / .07);border-radius:12px;padding:10px 12px;margin-bottom:10px;display:flex;flex-direction:column;gap:4px;">' +
      '      <div style="font-size:12.5px;font-weight:800;">💬 [공유] → 포켓집사 1초 기록 &amp; 문자/카톡 붙여넣기</div>' +
      '      <div style="font-size:11.5px;line-height:1.5;color:var(--quiet,#5B6170);">카드 문자·카톡·페이 알림을 길게 눌러 <b>[공유] → 포켓집사</b>를 고르면 인식한 뒤 <b>“○○○ 12,500원, 가계부에 등록할까요?”</b> 확인 팝업이 떠요. <b>[등록]</b>을 누를 때만 저장돼요. 복사한 문구는 아래에 붙여넣어도 돼요. ' + (isPersonalEdition() ? '(상단 알림 자동 읽기를 안 켜도 [공유]·붙여넣기로 바로 기록돼요)' : '(알림 접근 권한은 필요 없어요)') + '</div>' +
      '      <div id="notifTransferHint" style="font-size:11.5px;line-height:1.5;color:var(--quiet,#5B6170);">💸 <b>토스뱅크·카카오뱅크 등 은행 이체 완료 알림</b>이나 <b>"아내에게 50만원 보냄" 같은 카톡 이체 메모</b>는 지출이 아닌 <b>이체(예산 제외)</b>로 자동 구분해요.</div>' +
      '    </div>' +
      '    <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;margin-bottom:6px;cursor:pointer;">' +
      '      <input type="checkbox" id="notifAutoToggle" checked style="width:18px;height:18px;"> ' + (isPersonalEdition() ? '상단 알림·문자·카톡 자동 인식 (공유는 등록 전 확인 팝업) · 붙여넣기 자동 인식' : '문자·카톡 공유 문구 자동 인식 (공유 시 등록 전 확인 팝업) · 붙여넣기 자동 인식') +
      '    </label>' +
      '    <div id="notifAutoConsentNote" style="font-size:11px;line-height:1.5;color:#9A4A12;font-weight:800;margin-bottom:12px;">🔒 <b>동의하지 않으면</b> 결제 문자·카톡 자동 기록과 카드 실적 자동 합산이 동작하지 않아요 — 직접·음성 기록은 그대로 쓸 수 있어요. (켜기 = 동의 · 알림 접근 권한은 직접 허용)</div>' +
      '    <div class="field-group" style="margin-bottom:10px;">' +
      '      <div class="field-label">알림 자동 기입 방식</div>' +
      '      <div class="who-seg" id="notifModeSeg" role="group" aria-label="알림 자동 기입 방식">' +
      '        <button type="button" class="seg-btn active" id="notifModeAuto" data-notif-mode="auto" aria-pressed="true"><span data-uic="tool_ai_bolt" data-uic-size="16"></span><span class="uic-label">바로 자동 기입</span></button>' +
      '        <button type="button" class="seg-btn" id="notifModeConfirm" data-notif-mode="confirm" aria-pressed="false"><span data-uic="tool_check" data-uic-size="16"></span><span class="uic-label">확인 후 기입</span></button>' +
      '      </div>' +
      '      <div id="notifModeHint" style="font-size:11.5px;line-height:1.5;color:var(--quiet,#5B6170);margin-top:5px;"></div>' +
      '    </div>' +
      '    <div id="notifOwnerBox" style="border:1px solid rgb(148 163 184 / .28);background:var(--fill,#f3f4f6);border-radius:12px;padding:10px 12px;margin-bottom:10px;">' +
      '      <div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">📱 이 폰 주인 (같은 페이 지갑을 먼저 구분해요)</div>' +
      '      <div id="notifOwnerChips" style="display:flex;gap:6px;flex-wrap:wrap;"></div>' +
      '    </div>' +
      '    <div id="notifPayPendingBox" style="display:none;border:1px solid rgb(37 99 235 / .25);background:rgb(37 99 235 / .07);border-radius:12px;padding:10px 12px;margin-bottom:10px;">' +
      '      <div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">💳 지갑 주인 · 제휴카드 확인 (1탭 선택)</div>' +
      '      <div id="notifPayPendingList" style="display:flex;flex-direction:column;gap:8px;"></div>' +
      '    </div>' +
      '    <div id="notifTransferPendingBox" style="display:none;border:1px solid rgb(23 107 72 / .25);background:rgb(23 107 72 / .07);border-radius:12px;padding:10px 12px;margin-bottom:10px;">' +
      '      <div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">🔁 내 계좌 간 이체 확인 (1탭 선택)</div>' +
      '      <div id="notifTransferPendingList" style="display:flex;flex-direction:column;gap:8px;"></div>' +
      '    </div>' +
      '    <div id="notifPendingBox" style="display:none;border:1px solid rgb(217 119 6 / .25);background:rgb(217 119 6 / .07);border-radius:12px;padding:10px 12px;margin-bottom:10px;">' +
      '      <div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">확인 후 기입 대기함 <span id="notifPendingCount" style="font-weight:700;color:var(--quiet,#5B6170);"></span></div>' +
      '      <div id="notifPendingList" style="display:flex;flex-direction:column;gap:8px;"></div>' +
      '    </div>' +
      '    <div id="notifRecentBox" style="display:none;border:1px solid rgb(37 99 235 / .18);background:rgb(37 99 235 / .06);border-radius:12px;padding:10px 12px;margin-bottom:10px;">' +
      '      <div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">최근 자동 기입 알림</div>' +
      '      <div id="notifRecentList" style="display:flex;flex-direction:column;gap:6px;"></div>' +
      '    </div>' +
      '    <div id="notifIgnoreBox" style="border:1px solid rgb(148 163 184 / .28);background:var(--fill,#f3f4f6);border-radius:12px;padding:10px 12px;margin-bottom:10px;">' +
      '      <div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">자동등록 안 함 목록</div>' +
      '      <div id="notifIgnoreChips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;"></div>' +
      '      <div style="display:flex;gap:6px;align-items:center;">' +
      '        <input class="input" id="notifIgnoreInput" type="text" placeholder="예: 모임통장, 세이프박스, 배달의민족" style="flex:1 1 auto;min-width:0;height:40px;">' +
      '        <button type="button" class="btn-soft" id="notifIgnoreAddBtn" style="flex:0 0 auto;height:40px;padding:0 12px;font-size:12.5px;">추가</button>' +
      '      </div>' +
      '    </div>' +
      // 📍 v2.0.5 — 전용판 실험(기본 OFF): 오프라인 결제 시 GPS 상점 인식 설정 카드
      ((isPersonalEdition() && window.WooriGpsMerchant) ? window.WooriGpsMerchant.settingsCardHtml() : '') +
      '    <label class="field-label" for="notifPasteInput">문자 · 카톡 · 카드/페이 앱 알림 내용 붙여넣기</label>' +
      '    <div style="font-size:11.5px;line-height:1.45;color:var(--quiet,#5B6170);margin:-2px 0 6px;word-break:keep-all;">🍎 아이폰 등 자동 감지가 안 될 땐 알림 복사·붙여넣기</div>' +
      '    <textarea class="input" id="notifPasteInput" rows="4" placeholder="[Web발신] 신한카드(1234) 12/23 14:32 15,000원 일시불 스타벅스 승인" style="width:100%;min-height:86px;resize:vertical;line-height:1.45;margin-bottom:8px;"></textarea>' +
      '    <div id="notifPreview" style="font-size:12.5px;font-weight:700;line-height:1.45;margin-bottom:8px;"></div>' +
      '    <div id="notifPreviewFields" style="display:none;">' +
      '      <div class="field-group"><label class="field-label" for="notifFieldTitle">내용 / 사용처</label><input class="input" id="notifFieldTitle" type="text" placeholder="예: 스타벅스"></div>' +
      '      <div class="row-2">' +
      '        <div class="field-group"><label class="field-label" for="notifFieldAmount">금액 (원)</label><input class="input" id="notifFieldAmount" type="number" inputmode="numeric" placeholder="0"></div>' +
      '        <div class="field-group"><label class="field-label" for="notifFieldDate">날짜</label><input class="input" id="notifFieldDate" type="text" placeholder="YYYY-MM-DD" maxlength="10"></div>' +
      '      </div>' +
      '      <div class="row-2">' +
      '        <div class="field-group"><label class="field-label" for="notifFieldCat">카테고리</label><select class="select" id="notifFieldCat"></select></div>' +
      '        <div class="field-group"><label class="field-label" for="notifFieldMethod">결제 방식</label><select class="select" id="notifFieldMethod"></select></div>' +
      '      </div>' +
      '      <div class="row-2">' +
      '        <div class="field-group"><label class="field-label" for="notifFieldType">구분</label><select class="select" id="notifFieldType"><option value="지출">지출</option><option value="수입">수입</option><option value="이체">이체</option></select></div>' +
      '        <div class="field-group"><label class="field-label" for="notifFieldWho">사용자</label><select class="select" id="notifFieldWho"></select></div>' +
      '      </div>' +
      '      <div class="field-group"><label class="field-label" for="notifFieldNote">메모 (선택)</label><input class="input" id="notifFieldNote" type="text" placeholder="예: 점심, 장보기 — 비워 두셔도 돼요"></div>' +
      '    </div>' +
      '    </div>' +
      '    <div class="sheet-actions" id="notifLedgerFooter" style="flex:0 0 auto;margin-top:2px;">' +
      '      <button type="button" class="btn-primary" id="notifRegisterBtn">가계부에 바로 등록</button>' +
      '    </div>' +
      '  </div>' +
      '</div>';
  }

  function fillSelect(el, values, current) {
    if (!el) return;
    var html = '';
    var has = false;
    for (var i = 0; i < values.length; i++) {
      if (values[i] === current) has = true;
      html += '<option value="' + esc(values[i]) + '"' + (values[i] === current ? ' selected' : '') + '>' + esc(values[i]) + '</option>';
    }
    if (current && !has) html = '<option value="' + esc(current) + '" selected>' + esc(current) + '</option>' + html;
    el.innerHTML = html;
  }

  function mountModal() {
    if ($('notifLedgerBackdrop')) return;
    var holder = document.createElement('div');
    holder.innerHTML = modalHtml();
    document.body.appendChild(holder.firstChild);

    var bd = $('notifLedgerBackdrop');
    if (bd) {
      bd.onclick = function (e) { if (e.target === bd) closeModal(); };
    }
    if ($('notifLedgerCloseBtn')) $('notifLedgerCloseBtn').onclick = closeModal;
    if ($('notifAutoToggle')) $('notifAutoToggle').onchange = function (e) {
      setAutoEnabled(!!(e.target && e.target.checked));
    };
    if ($('notifPasteInput')) $('notifPasteInput').oninput = function () { onPasteInput(); };
    if ($('notifRegisterBtn')) $('notifRegisterBtn').onclick = onRegisterClick;
    if ($('notifAccessBtn')) $('notifAccessBtn').onclick = onAccessClick;
    var mseg = $('notifModeSeg');
    if (mseg) mseg.onclick = function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-notif-mode]') : null;
      if (!b) return;
      setAutoMode(b.getAttribute('data-notif-mode'));
    };
    if ($('notifIgnoreAddBtn')) $('notifIgnoreAddBtn').onclick = onIgnoreAddClick;
    if ($('notifIgnoreInput')) $('notifIgnoreInput').onkeydown = function (e) { if (e && e.key === 'Enter') { e.preventDefault(); onIgnoreAddClick(); } };
    // 📍 v2.0.5 — GPS 상점 인식 설정(토글·카카오 키·단골 목록) 바인딩
    try { if (window.WooriGpsMerchant && typeof window.WooriGpsMerchant.bindSettings === 'function') window.WooriGpsMerchant.bindSettings(bd); } catch (eGpsBind) {}
    try { if (window.WooriUiChips && typeof window.WooriUiChips.hydrate === 'function') window.WooriUiChips.hydrate(); } catch (eH) {}
    try {
      if (!document.getElementById('notifV209Style')) {
        var st = document.createElement('style'); st.id = 'notifV209Style';
        st.textContent = '#notifOwnerChips button{appearance:none;height:34px;padding:0 14px;border-radius:999px;border:1px solid #CBDCD5;background:#FFFFFF;color:#1E3A32;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;box-shadow:0 2px 0 #D5E4DD;} #notifOwnerChips button.active{background:#1C6B49;border-color:#1C6B49;color:#FFFFFF;box-shadow:0 2px 0 #16553A;}';
        document.head.appendChild(st);
      }
    } catch (eSt) {}
  }

  /* ------------------------------------------------------------
   * 6-b. 상단 알림 자동 읽기(NotificationListenerService) 권한 상태·설정 이동
   *   · Android 앱에서만 표시한다 (아이폰 PWA·웹은 숨김)
   * ------------------------------------------------------------ */
  function notifNativeAvailable() {
    var plug = nativePlugin();
    return !!(plug || (window.Capacitor && typeof window.Capacitor.nativePromise === 'function'));
  }

  function refreshAccessStatus() {
    var box = $('notifAutoAccessBox');
    var el = $('notifAccessStatus');
    var btn = $('notifAccessBtn');
    if (!isPersonalEdition()) {
      if (box) box.style.display = 'none';
      return;
    }
    if (!box && !el) return;
    if (!notifNativeAvailable()) {
      if (box) box.style.display = 'none';
      return;
    }
    if (box) box.style.display = 'flex';
    if (el) { el.textContent = '상단 알림 자동 읽기 권한 확인 중…'; el.style.color = 'var(--quiet,#5B6170)'; }
    callNative('hasNotificationListenerPermission', {}).then(function (res) {
      var granted = !!((res && (res.enabled === true || res.granted === true)));
      if (el) {
        el.textContent = granted ? '✅ 상단 알림 자동 읽기 켜짐 · 결제 알림을 자동으로 기록해요' : '🔕 상단 알림 자동 읽기 꺼짐 · 권한을 켜면 자동 기록돼요';
        el.style.color = granted ? 'var(--green,#157A5B)' : 'var(--accent,#C9552F)';
      }
      if (btn) btn.textContent = granted ? '설정에서 권한 확인' : '상단 알림 자동 읽기 권한 켜기';
    }).catch(function () {});
  }

  function onAccessClick() {
    if (!notifNativeAvailable()) {
      showToast('상단 알림 자동 읽기는 Android 앱에서만 켤 수 있어요');
      return;
    }
    callNative('openNotificationListenerSettings', {}).then(function () {
      showToast('설정에서 포켓집사의 상단 알림 자동 읽기를 켜 주세요');
    }).catch(function () {
      showToast('알림 접근 설정을 열지 못했어요');
    });
  }

  function notifCategoryList() {
    var cats = categoryList().concat(INCOME_CATEGORIES.filter(function (c) { return categoryList().indexOf(c) < 0; }));
    if (cats.indexOf('이체') < 0) cats.push('이체');
    return cats;
  }
  function refreshSelectOptions() {
    var ppl = peopleList();
    var cats = notifCategoryList();
    var meths = methodList();
    fillSelect($('notifFieldWho'), ppl, ($('notifFieldWho') && $('notifFieldWho').value) || ppl[0]);
    if ($('notifFieldCat') && !$('notifFieldCat').options.length) fillSelect($('notifFieldCat'), cats, '기타');
    if ($('notifFieldMethod') && !$('notifFieldMethod').options.length) fillSelect($('notifFieldMethod'), meths, '신용카드');
  }

  function onPasteInput(keepFields) {
    var ta = $('notifPasteInput');
    var txt = ta ? ta.value : '';
    var box = $('notifPreview');
    var fields = $('notifPreviewFields');
    refreshSelectOptions();
    if (!String(txt || '').trim()) {
      _lastParsed = null;
      if (box) box.innerHTML = '';
      if (fields) fields.style.display = 'none';
      return;
    }
    var parsed = parsePaymentMessage(txt, { source: '문자 붙여넣기' });
    _lastParsed = parsed;
    if (parsed.billingNotice) { try { recordCardBillingUpcoming(parsed); } catch (eBb0) {} }
    if (fields) fields.style.display = 'block';
    if (!keepFields) {
      if ($('notifFieldTitle')) $('notifFieldTitle').value = parsed.title || '';
      if ($('notifFieldAmount')) $('notifFieldAmount').value = parsed.amount > 0 ? String(parsed.amount) : '';
      if ($('notifFieldDate')) $('notifFieldDate').value = parsed.date || todayStr();
      fillSelect($('notifFieldCat'), notifCategoryList(), parsed.category || (parsed.type === '이체' ? '이체' : (parsed.type === '수입' ? '부수입·기타수입' : '기타')));
      fillSelect($('notifFieldMethod'), methodList(), parsed.method || (parsed.type === '이체' ? '계좌이체' : '기타'));
      if ($('notifFieldType')) $('notifFieldType').value = parsed.type || '지출';
      fillSelect($('notifFieldWho'), peopleList(), parsed.who || (peopleList()[0] || '사용자 1'));
      if ($('notifFieldNote')) $('notifFieldNote').value = '';
    }
    if (box) {
      if (parsed.billingNotice) {
        var bi = parsed.billingInfo || {};
        box.innerHTML = '🧾 <b>카드 청구·결제예정 안내</b>로 보여요' + (bi.card ? ' · ' + esc(bi.card) : '') + (bi.amount ? ' · ' + Number(bi.amount).toLocaleString('ko-KR') + '원' : '') + (bi.payDate ? ' · 결제일 ' + esc(bi.payDate) : '') +
          '<div style="font-weight:500;color:var(--quiet);margin-top:2px;">실제 결제가 아니라 가계부 지출로 자동 기입하지 않아요. ‘다음 달 카드값 예정’에만 기록했어요.</div>';
      } else if (parsed.cancel) {
        box.innerHTML = '⚠️ <b>취소 알림</b>으로 보여요 · ' + esc(parsed.merchant || '가맹점 미확인') +
          (parsed.amount ? ' · ' + parsed.amount.toLocaleString('ko-KR') + '원' : '') +
          '<div style="font-weight:500;color:var(--quiet);margin-top:2px;">자동 기입은 건너뛰어요. 필요하면 아래에서 고쳐 등록할 수 있어요.</div>';
      } else if (parsed.ok) {
        box.innerHTML = '🔎 <b>' + esc(parsed.merchant || '가맹점 미확인') + '</b> · ' + parsed.amount.toLocaleString('ko-KR') + '원 · ' +
          esc(parsed.date) + ' · ' + esc(parsed.category) + ' · ' + esc(parsed.method) +
          (parsed.payName ? ' (' + esc(parsed.payName) + ')' : '') +
          '<div style="font-weight:500;color:var(--quiet);margin-top:2px;">' + (parsed.type === '이체' ? '<b>이체(예산 제외)</b>' : (parsed.type === '수입' ? '입금(수입)' : '지출')) + '으로 자동 인식했어요. 아래에서 고쳐도 돼요.</div>';
      } else {
        box.innerHTML = '금액을 찾지 못했어요. 아래 <b>내용·금액</b>을 직접 입력해 주세요.';
      }
    }
  }

  function openModal(prefillText) {
    mountModal();
    if (!isAutoEnabled() && $('notifAutoToggle')) $('notifAutoToggle').checked = false;
    else if ($('notifAutoToggle')) $('notifAutoToggle').checked = isAutoEnabled();
    refreshSelectOptions();
    refreshAccessStatus();
    refreshModeUI();
    refreshIgnoreUI();
    renderPendingReview();
    renderPayPending();
    renderRecentAuto();
    updateQueueNote();
    try { if (window.WooriGpsMerchant && typeof window.WooriGpsMerchant.renderSettings === 'function') window.WooriGpsMerchant.renderSettings($('notifLedgerBackdrop')); } catch (eGpsRender) {}
    if (isPersonalEdition()) {
      try {
        callNative('getPendingNotifications', {}).then(function (res) {
          var items = extractItems(res);
          _queueLastCount = items.length;
          updateQueueNote(items.length);
        }).catch(function () {});
      } catch (e) {}
    }
    if (typeof prefillText === 'string') {
      if ($('notifPasteInput')) $('notifPasteInput').value = prefillText;
    }
    onPasteInput();
    var bd = $('notifLedgerBackdrop');
    if (bd) bd.classList.add('open');
    if (prefillText) setTimeout(function () { try { $('notifPasteInput').focus(); } catch (e) {} }, 30);
  }

  function closeModal() {
    var bd = $('notifLedgerBackdrop');
    if (bd) bd.classList.remove('open');
    try {
      if (window.WooriAppHooks && typeof window.WooriAppHooks.clearRequiredFieldHighlight === 'function') window.WooriAppHooks.clearRequiredFieldHighlight();
      else if (typeof window.__pocketClearRequired === 'function') window.__pocketClearRequired();
    } catch (e) {}
  }

  function onRegisterClick() {
    mountModal();
    refreshSelectOptions();
    // 아무것도 붙여넣지 않고 등록을 누른 경우에도 필수값(내용·금액) 입력칸을 보여 주고 커서를 옮긴다.
    if ($('notifPreviewFields') && $('notifPreviewFields').style.display === 'none') {
      $('notifPreviewFields').style.display = 'block';
      if ($('notifFieldDate') && !$('notifFieldDate').value) $('notifFieldDate').value = todayStr();
      if ($('notifFieldType')) $('notifFieldType').value = '지출';
      fillSelect($('notifFieldCat'), notifCategoryList(), '기타');
      fillSelect($('notifFieldMethod'), methodList(), '신용카드');
      fillSelect($('notifFieldWho'), peopleList(), peopleList()[0] || '사용자 1');
    }
    var titleEl = $('notifFieldTitle');
    var amountEl = $('notifFieldAmount');
    var dateEl = $('notifFieldDate');
    var hooks = window.WooriAppHooks || {};
    var focusReq = (typeof hooks.focusRequiredField === 'function') ? hooks.focusRequiredField : null;

    var title = titleEl ? String(titleEl.value || '').trim() : '';
    var amount = amountEl ? Math.round(Number(amountEl.value || 0)) : 0;
    var date = dateEl ? String(dateEl.value || '').trim() : '';
    var required = hooks && typeof hooks.focusRequiredField === 'function';

    // + 내역 추가 저장과 동일한 필수값 검사 → 누락 시 자동 커서 포커스 + 빨간 강조
    if (!title) {
      if (focusReq) return focusReq(titleEl, '내용 / 사용처를 입력해 주세요');
      if (titleEl) { try { titleEl.focus(); } catch (e) {} }
      showToast('내용 / 사용처를 입력해 주세요');
      return;
    }
    if (!amount || amount <= 0) {
      if (focusReq) return focusReq(amountEl, '금액을 1원 이상 입력해 주세요');
      if (amountEl) { try { amountEl.focus(); } catch (e) {} }
      showToast('금액을 1원 이상 입력해 주세요');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      if (focusReq) return focusReq(dateEl, '날짜를 입력해 주세요 (YYYY-MM-DD)');
      if (dateEl) { try { dateEl.focus(); } catch (e) {} }
      showToast('날짜를 입력해 주세요 (YYYY-MM-DD)');
      return;
    }

    var category = $('notifFieldCat') ? $('notifFieldCat').value : '기타';
    var method = $('notifFieldMethod') ? $('notifFieldMethod').value : '기타';
    var type = $('notifFieldType') ? $('notifFieldType').value : '지출';
    var who = $('notifFieldWho') ? $('notifFieldWho').value : (peopleList()[0] || '사용자 1');
    var memoEl = $('notifFieldNote');
    var memo = memoEl ? String(memoEl.value || '').trim() : '';
    var parsed = _lastParsed || parsePaymentMessage($('notifPasteInput') ? $('notifPasteInput').value : '', { source: '문자 붙여넣기' });

    var doSave = function () {
      var sourceNote = parsed && parsed.noteDraft ? parsed.noteDraft : ('문자·알림 · ' + method);
      var note = memo ? (memo + ' · ' + sourceNote) : sourceNote;
      if (type === '수입' && category === '기타') category = '부수입·기타수입';
      if (type === '이체') {
        category = '이체';
        if (!method || method === '기타') method = '계좌이체';
      }
      // 🕒 붙여넣기·수동 입력도 알림·공유와 같은 10분 중복 방지 기준을 적용한다
      var dupProbe = {
        amount: amount, date: date, merchant: title, title: title,
        direction: (type === '수입' ? '수입' : (type === '이체' ? '이체' : '지출')),
        dedupeKey: (parsed && Math.round(Number(parsed.amount) || 0) === amount && String(parsed.title || '') === title) ? (parsed.dedupeKey || '') : '',
        rawKey: ''
      };
      if (isDuplicate(dupProbe)) { showToast('이미 10분 안에 등록한 같은 결제예요'); return; }
      var tx = addTxFromParsed(parsed, {
        title: title, amount: amount, date: date, category: category, method: method,
        type: type, who: who, note: note
      });
      if (!tx) { showToast('가계부에 등록하지 못했어요'); return; }
      showToast('✅ 가계부에 등록했어요: ' + title + ' · ' + amount.toLocaleString('ko-KR') + '원');
      if ($('notifPasteInput')) $('notifPasteInput').value = '';
      _lastParsed = null;
      closeModal();
    };

    // 권장(선택) 항목 안내: 사용자·메모 등이 비어 있으면 기존 confirmOptionalTipModal 과 동일하게 한 번 안내
    var whoMissing = !who || String(who).trim() === '';
    var memoMissing = !memo;
    if ((memoMissing || whoMissing) && typeof hooks.confirmOptionalTipModal === 'function') {
      hooks.confirmOptionalTipModal({
        tipKey: 'notif_ledger_memo',
        desc: '메모를 적어 두시면 나중에 어떤 결제였는지 가계부에서 더 쉽게 찾을 수 있어요! (사용자 칸도 꼭 확인해 주세요)',
        example: '예: 점심, 장보기, 온라인 결제 — 비워 두셔도 저장돼요.',
        targetEl: memoEl,
        goMessage: '메모를 적어 보세요 (비워 두셔도 돼요)',
        onProceed: doSave,
        onGoEdit: function () {
          if (focusReq && memoEl) focusReq(memoEl, '메모를 적어 보세요 (비워 두셔도 돼요)');
        }
      });
      return;
    }
    doSave();
  }

  function bindEntry() {
    var btn = $('openNotificationLedgerBtn');
    if (btn) btn.onclick = function () { openModal(); };
  }

  /* ------------------------------------------------------------
   * 7. 초기화 · 폴링 (앱이 다시 보일 때 상단 알림 큐·[공유] 텍스트 확인)
   * ------------------------------------------------------------ */
  function poll() {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    refreshQueue();
    refreshShared();
  }

  function init() {
    mountModal();
    bindEntry();
    refreshSelectOptions();
    try {
      var t = $('notifAutoToggle');
      if (t) t.checked = isAutoEnabled();
    } catch (e) {}
    // 네이티브 설정값과 localStorage 를 맞춘다 (앱 첫 실행 기본 ON)
    try {
      callNative('getAutoEnabled', {}).then(function (res) {
        if (res && typeof res.enabled === 'boolean' && localStorage.getItem(AUTO_KEY) === null) {
          try { localStorage.setItem(AUTO_KEY, res.enabled ? '1' : '0'); } catch (e) {}
          var t2 = $('notifAutoToggle');
          if (t2) t2.checked = res.enabled;
        }
      }).catch(function () {});
    } catch (e) {}
    refreshAccessStatus();
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('focus', poll);
    setTimeout(poll, 250);
    setInterval(poll, POLL_MS);
  }

  window.WooriNotificationLedger = {
    version: '1.4.0',
    DEDUPE_WINDOW_MS: DEDUPE_WINDOW_MS,
    parsePaymentMessage: parsePaymentMessage,
    readBillingUpcoming: readBillingUpcoming,
    removeBillingUpcoming: removeBillingUpcoming,
    recordCardBillingUpcoming: recordCardBillingUpcoming,
    isOrderFailNotification: isOrderFailNotification,
    handleOrderFailNotification: handleOrderFailNotification,
    classifyTransferPurpose: classifyTransferPurpose,
    applyTransferDestination: applyTransferDestination,
    learnTransferAlias: learnTransferAlias,
    extractAcctTail: extractAcctTail,
    parseStructuredNotification: parseStructuredNotification,
    addTxFromParsed: addTxFromParsed,
    isDuplicate: isDuplicate,
    markSeen: markSeen,
    isAutoEnabled: isAutoEnabled,
    setAutoEnabled: setAutoEnabled,
    getAutoMode: getAutoMode,
    setAutoMode: setAutoMode,
    extractAccountKeywords: extractAccountKeywords,
    addNotifIgnoreRule: addNotifIgnoreRule,
    removeNotifIgnoreRule: removeNotifIgnoreRule,
    pendingReview: function () { return readPendingReview().slice(); },
    recentAuto: function () { return readRecentAuto().slice(); },
    isGroupOrSafeSelfNotification: isGroupOrSafeSelfNotification,
    ignoreRuleFor: findIgnoreRuleForNotif,
    onPendingAction: onPendingAction,
    onRecentBlock: onRecentBlock,
    refreshShared: refreshShared,
    refreshQueue: refreshQueue,
    refreshNotifications: refreshNotifications,
    processQueueItem: processQueueItem,
    resolvePayWallet: resolvePayWallet,
    payWalletCandidates: payWalletCandidates,
    deviceOwner: deviceOwner,
    setDeviceOwner: setDeviceOwner,
    rememberPayOwner: rememberPayOwner,
    payOwnerFor: payOwnerFor,
    readPayPending: readPayPending,
    applyPayOwnerConfirm: applyPayOwnerConfirm,
    payNeedsOwnerConfirm: payNeedsOwnerConfirm,
    detectPayNameFromText: detectPayNameFromText,
    payAutoRule: payAutoRule,
    payAutoRules: payAutoRules,
    isPayAutoIgnored: isPayAutoIgnored,
    setPayAutoMode: setPayAutoMode,
    extractPaySampleRule: extractPaySampleRule,
    duplicatePayGroups: duplicatePayGroups,
    mergeDuplicatePayWallets: mergeDuplicatePayWallets,
    ownerByThreeLayers: ownerByThreeLayers,
    payNeedsFirstConfirm: payNeedsFirstConfirm,
    queuePayFirstConfirm: queuePayFirstConfirm,
    applyPayFirstConfirm: applyPayFirstConfirm,
    explicitOwnerFromText: explicitOwnerFromText,
    isSharedPayName: isSharedPayName,
    ownerChoiceLabels: ownerChoiceLabels,
    queuePayOwnerConfirm: queuePayOwnerConfirm,
    applyPendingPayChoice: applyPendingPayChoice,
    applyBalanceJumpChoice: applyBalanceJumpChoice,
    balanceJumpAnomaly: balanceJumpAnomaly,
    renderPayPending: renderPayPending,
    applyChakLearningToParsed: applyChakLearningToParsed,
    extractCardLast4: extractCardLast4,
    extractCardIssuer: extractCardIssuer,
    cardKeyFor: cardKeyFor,
    learnCardWallet: learnCardWallet,
    readChakMap: readChakMap,
    readChakPend: readChakPend,
    tryMergeChakCardPayment: tryMergeChakCardPayment,
    _v209: { syncWalletFromNotif: syncWalletFromNotif, deductWallet: deductWallet, queuePayPendingOwner: queuePayPendingOwner, queueChakConfirm: queueChakConfirm, rememberCardPaymentForPair: rememberCardPaymentForPair },
    _pay: { ledgerPayWalletList: ledgerPayWalletList, findPayWallet: findPayWallet, syncWalletFromNotif: syncWalletFromNotif, applyTopupToWallet: applyTopupToWallet, tryMergeFixedPlanNotification: tryMergeFixedPlanNotification, bankHolderAlias: bankHolderAlias, learnBankHolderAlias: learnBankHolderAlias, isTopupText: isTopupText, isCashbackDepositText: isCashbackDepositText, extractNotifBalance: extractNotifBalance, detectCashbackInfo: detectCashbackInfo, parseBankNotification: parseBankNotification, extractBankBalance: extractBankBalance, extractMaskedAccount: extractMaskedAccount, parseBankPayTopup: parseBankPayTopup },
    refreshAccessStatus: refreshAccessStatus,
    refreshIgnoreUI: refreshIgnoreUI,
    shareConfirmOk: shareConfirmOk,
    shareConfirmCancel: shareConfirmCancel,
    shareConfirmQueue: function () { return _shareConfirmQueue.slice(); },
    open: openModal,
    close: closeModal,
    poll: poll,
    _internals: {
      extractDateFallback: extractDateFallback,
      extractAmountFallback: extractAmountFallback,
      extractMerchantFallback: extractMerchantFallback,
      extractItems: extractItems,
      walletList: walletList,
      deductWallet: deductWallet,
      normMerchantCore: normMerchantCore,
      sameMerchantCore: sameMerchantCore,
      stripNotifHead: stripNotifHead,
      extractAccountKeywords: extractAccountKeywords,
      isAccountKeyword: isAccountKeyword
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
