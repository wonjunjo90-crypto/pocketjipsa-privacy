/* ============================================================
 * 포켓집사 — ⚡ 무료 온디바이스 OCR + 자체 파싱·학습 규칙 (0원)
 * ------------------------------------------------------------
 * - 폰 안에서 tesseract.js(kor+eng 모델 번들, www/tesseract/)로 글자를 읽는다.
 *   외부 AI API 호출 0회 · 인터넷 0 · 비용 0원.
 * - 추출한 텍스트에서 금액·가맹점·날짜·결제수단(카드/여수페이/네이버페이/쿠페이 등)을
 *   파싱하고, 저장된 ai_rule_* 학습 규칙 + 한국어 가맹점 키워드 규칙으로 카테고리를 정한다.
 * - 신뢰도가 낮거나 금액/가맹점이 안 잡히면(실물 사진 등) low 신호를 돌려주어
 *   ai-assistant.js가 ✨ AI 정밀 분석 경로로 안내한다.
 * ============================================================ */
(function () {
  'use strict';

  var TESS_BASE = 'tesseract/';
  var RULE_PREFIX = 'ai_rule_';

  /* ------------------------------------------------------------
   * 한국어 가맹점 키워드 사전 (무료 규칙 분류용)
   * ------------------------------------------------------------ */
  var CATEGORY_KEYWORDS = [
    ['카페·간식', ['스타벅스', '투썸플레이스', '투썸', '이디야', '메가커피', '컴포즈커피', '컴포즈', '빽다방', '커피빈', '폴바셋', '할리스', '탐앤탐스', '매머드', '파스쿠찌', '엔제리너스', '더벤티', '공차', '커피', '카페', '베이커리', '파리바게뜨', '뚜레쥬르', '던킨', '크리스피', '도넛', '아이스크림', '배스킨', '베라', '와플', '케이크', '디저트', '빙수', '주스', '스무디', '텐퍼센트', '샐러디', '와카페', '요거트', '젤라또', '마카롱', '붕어빵', '호떡', '빵']],
    ['배달·외식', ['배달의민족', '배달', '배민', '요기요', '쿠팡이츠', '외식', '치킨', '치맥', '닭강정', '찜닭', '족발', '보쌈', '떡볶이', '피자', '맥도날드', '롯데리아', '버거킹', '맘스터치', '서브웨이', '토스트']],
    ['주거·월세', ['월세', '전세', '전세대출', '전세대출이자', '집세', '임대료', '주거비', '주택임대', '아파트월세', '오피스텔월세', '원룸월세']],
    ['공과금·관리비', ['아파트관리비', '관리비', '전기요금', '전기', '도시가스', '가스요금', '가스', '수도요금', '수도', '상수도', '하수도', '난방비', '한국전력', '한전', '지역난방', '가전구독', '가전 렌탈', '가전렌탈', 'LG전자', '코웨이', 'SK매직', '청호나이스', '쿠쿠', '정수기', '렌탈', '건조기', '청소기', '공기청정기', '비데', '안마의자', '한국가스공사', '가스공사', '지역난방공사', '한국수자원공사', '상하수도', '수도요금', '전기세', '가스비', '아파트 관리비', '아파트관리비', '관리비용', '입주민', '전기요금 납부']],
    ['구독·OTT', ['넷플릭스', '유튜브 프리미엄', '유튜브프리미엄', '유튜브', '티빙', '디즈니+', '디즈니', '왓챠', '웨이브', '멜론', '지니뮤직', '쿠팡플레이', '쿠팡와우', '와우 멤버십', '배민클럽', '네이버플러스 멤버십', '네이버플러스', '네이버 멤버십', '멤버십', 'OTT', '스트리밍', '스포티파이', '애플뮤직', '애플TV', '애플티비', '프라임비디오', '게임패스', '정기구독', '앱 구독', '구독', '네이버멤버십', '네이버+', '쿠팡와우멤버십', '디즈니플러스', '밀리의서재', '윌라', '애플원', '유튜브뮤직', '왓챠플레이']],
    ['통신비', ['통신비', '통신', '휴대폰 요금', '핸드폰 요금', '휴대폰', '핸드폰', '요금제', '알뜰폰', 'SKT', 'SK텔레콤', 'KT', 'LGU+', 'LG유플러스', 'LG U+', '유플러스', '인터넷', '와이파이', '브로드밴드', '통신요금', '5G', 'SK브로드밴드', 'LG헬로비전', '헬로비전', '인터넷요금', 'TV요금', '셋톱박스', '결합상품', '휴대폰요금', '알뜰폰요금', 'SKT통신', 'KT통신']],
    ['대중교통·택시', ['버스', '시내버스', '고속버스', '지하철', '택시', '카카오T', '카카오택시', '우버', 'KTX', 'SRT', '코레일', '기차', '공항', '터미널', '티머니', '교통카드']],
    ['차량·유지', ['주유소', '주유', 'GS칼텍스', '지에스칼텍스', 'SK에너지', '에쓰오일', 'S-OIL', '현대오일뱅크', '오일뱅크', '알뜰주유', '셀프주유', '주차장', '주차', '하이패스', '통행료', '고속도로', '충전소', '전기차', '세차', '세차장', '정비', '카센터', '타이어', '엔진오일', '오일교환', '톨게이트', '자동차검사', '블루핸즈', '스피드메이트']],
    ['보험', ['삼성생명', '한화손해보험', '한화생명', '신한라이프', '신한생명', 'DB손해보험', 'DB생명', '현대해상', 'KB손해보험', 'KB생명', '메리츠화재', '교보생명', '미래에셋생명', '농협생명', 'NH농협생명', '농협손해보험', '롯데손해보험', '흥국화재', '캐롯손해보험', '보험료', '보험', '실손', '실비', '건강보험', '국민건강보험', '자동차보험', '운전자보험', '암보험', '종신보험', '연금보험', '변액보험', '치아보험', '펫보험', '삼성화재', 'KB손보', 'DB손보', '한화손보', '롯데손보', '신한EZ손해보험', '하나손해보험', '교보라이프플래닛', 'NH손해보험', '메리츠화재해상보험']],
    ['취미·레저', ['캠핑장', '캠핑', '낚시', '낚싯대', '골프장', '골프', '등산', '등산용품', '취미', '공방', '원데이클래스', '레저', '서핑', '스노클링', '카메라', '사진관', '보드게임', '프라모델', '악기', '미술용품', '볼링', '당구', '테니스', '배드민턴', '클라이밍']],
    ['운동·헬스', ['헬스장', '헬스클럽', '헬스', '필라테스', '요가', '수영장', '수영', '퍼스널트레이닝', 'PT', '크로스핏', '스피닝', '스포츠센터', '운동']],
    ['미용·관리', ['미용실', '미용', '헤어샵', '헤어', '이발', '네일샵', '네일', '피부과', '피부관리', '화장품', '속눈썹', '왁싱', '마사지']],
    ['교육·자기계발', ['학원', '온라인 강의', '인강', '강의', '교보문고', '영풍문고', '알라딘', '예스24', '도서', '서점', '책', '시험', '자격증', '응시료', '등록금', '과외', '학습', '문제집', '교육']],
    ['육아·가족', ['기저귀', '분유', '어린이집', '유치원', '장난감', '키즈카페', '아동복', '유아', '육아', '베이비', '아기', '출산', '산후조리', '완구', '키즈']],
    ['여행·숙박', ['여행', '숙박', '호텔', '펜션', '리조트', '모텔', '게스트하우스', '항공권', '항공', '비행기', '대한항공', '아시아나', '제주항공', '진에어']],
    ['세금·금융', ['자동차세', '재산세', '주민세', '종합소득세', '소득세', '부가가치세', '취득세', '등록면허세', '지방세', '국세', '세금', '홈택스', '위택스', '카드연회비', '연회비', '대출이자', '이자', '수수료', '송금수수료', '은행수수료', '인지세', '법무사', '등기비']],
    ['업무·부업', ['사무용품', '업무경비', '업무', '부업', '사업', '사업자', '프린터', '복사용지', '토너', '잉크', '명함', '법인', '세무사', '회계사', '노무사', '창업']],
    ['식비', ['식당', '분식', '김밥', '국밥', '백반', '한식', '중식', '중화', '일식', '라멘', '초밥', '스시', '고기', '갈비', '삼겹', '뷔페', '푸드코트', '순대', '칼국수', '냉면', '국수', '마라탕', '삼계탕', '해장국', '술집', '호프', '포차', '곰탕', '설렁탕', '육회', '수산시장', '정육식당', '아웃백', '빕스', '반점', '만두', '돈까스', '카레', '덮밥', '비빔밥', '레스토랑', '다이닝', '키친', '주점', '이자카야', '선술집']],
    ['생활·마트', ['이마트', '홈플러스', '롯데마트', '코스트코', '하나로마트', '농협하나로', '마트', '다이소', '올리브영', '편의점', 'GS25', '지에스25', 'CU', '씨유', '세븐일레븐', '이마트24', '미니스톱', '생활용품', '세제', '휴지', '화장지', '청소', '정육', '과일', '채소', '야채', '수산', '마켓', '슈퍼마켓', '슈퍼', '청과', '축산', '농산', '식자재', '반찬', '김치', '쌀', '잡곡', '생필품']],
    ['의료·건강', ['약국', '병원', '의원', '치과', '한의원', '한의', '안과', '내과', '소아과', '이비인후과', '정형외과', '건강원', '영양제', '보약', '한약', '물리치료', '재활', '검진', '클리닉', '응급실', '산부인과', '비뇨기과', '정신건강', '치료']],
    ['여가·문화', ['영화', 'CGV', '씨지브이', '메가박스', '롯데시네마', '노래방', 'PC방', '피시방', '게임', '공연', '예술', '박물관', '미술관', '놀이공원', '에버랜드', '롯데월드', '스파', '사우나', '찜질방', '방탈출', '만화카페', '전시']],
    ['쇼핑', ['무신사', '지그재그', '29CM', '쿠팡', '네이버쇼핑', '의류', '신발', '패션', '향수', '이케아', '가구', '가전', '잡화', '액세서리', '가방', '시계', '안경', '문구', '온라인쇼핑', '백화점', '아울렛', '면세점', '홈쇼핑', '패브릭', '침구', '인테리어']],
    ['반려동물', ['동물병원', '애견', '반려', '펫프렌즈', '펫샵', '사료', '캣', '고양이', '강아지', '동물약국', '애견미용', '어질리티']],
    ['경조사·선물', ['꽃집', '플라워', '화환', '선물', '답례품', '조화', '축의금', '조의금', '부의금', '돌잔치', '백일']],
    ['모임·회비', ['모임', '회비', '동호회', '친목', '동창회']],
    ['기부·후원', ['기부', '후원', '구세군', '유니세프', '적십자', '초록우산', '월드비전', '사랑의열매']],
    ['용돈', ['용돈']],
  ];

  var DEFAULT_CATEGORIES = [
    '식비', '카페·간식', '배달·외식', '주거·월세', '공과금·관리비', '보험', '생활·마트', '구독·OTT', '통신비', '육아·가족',
    '차량·유지', '대중교통·택시', '쇼핑', '미용·관리', '여가·문화', '취미·레저', '여행·숙박', '교육·자기계발',
    '의료·건강', '운동·헬스', '반려동물', '경조사·선물', '모임·회비', '기부·후원', '세금·금융', '업무·부업', '용돈', '기타',
    '고정비', '교통·주유'
  ];
  var DEFAULT_METHODS = ['신용카드', '체크카드', '지역화폐', '간편결제(페이)', '계좌이체', '현금', '기타'];

  /* 결제수단(페이) — 라벨이 길수록 먼저 매칭되도록 label 길이로 고른다 */
  var PAY_PATTERNS = [
    { key: '여수페이', method: '지역화폐', labels: ['여수페이', '섬섬여수페이'] },
    { key: '서울페이', method: '지역화폐', labels: ['서울페이', '서울사랑상품권'] },
    { key: '동백전', method: '지역화폐', labels: ['동백전', '부산사랑상품권'] },
    { key: '인천이음', method: '지역화폐', labels: ['인천e음', '인천이음'] },
    { key: '대전사랑카드', method: '지역화폐', labels: ['대전사랑카드'] },
    { key: '부산페이', method: '지역화폐', labels: ['부산페이'] },
    { key: '청주페이', method: '지역화폐', labels: ['청주페이'] },
    { key: '제로페이', method: '지역화폐', labels: ['제로페이'] },
    { key: '온누리상품권', method: '지역화폐', labels: ['온누리상품권', '온누리'] },
    { key: '지역화폐', method: '지역화폐', labels: ['지역화폐', '지역사랑상품권', '사랑상품권', '지역사랑카드'] },
    { key: '네이버페이', method: '간편결제(페이)', labels: ['네이버페이', '네이버머니', '네이버 페이'] },
    { key: '카카오페이', method: '간편결제(페이)', labels: ['카카오페이', '카카오머니', '카카오 페이'] },
    { key: '쿠페이머니', method: '간편결제(페이)', labels: ['쿠페이머니', '쿠페이 머니', '쿠페이', '쿠팡페이'] },
    { key: '스타벅스 카드', method: '간편결제(페이)', labels: ['스타벅스카드', '스타벅스 카드', '스타벅스'] },
    { key: '삼성페이', method: '간편결제(페이)', labels: ['삼성페이'] },
    { key: '애플페이', method: '간편결제(페이)', labels: ['애플페이'] },
    { key: '토스페이', method: '간편결제(페이)', labels: ['토스페이', '토스머니'] },
    { key: '페이코', method: '간편결제(페이)', labels: ['페이코'] },
    { key: '케이페이', method: '간편결제(페이)', labels: ['케이페이', 'K페이'] }
  ];

  var CARD_NAMES = [
    '신한카드', '신한체크', '삼성카드', '현대카드', '국민카드', 'KB국민카드', 'KB카드',
    '롯데카드', '하나카드', '우리카드', 'BC카드', '비씨카드', '농협카드', 'NH농협카드',
    '씨티카드', '카카오뱅크카드', '케이뱅크카드', '토스뱅크카드', '트래블로그', '현대체크'
  ];

  var MERCHANT_SUFFIX_RE = /(점|마트|카페|커피|식당|분식|치킨|피자|약국|병원|의원|베이커리|제과|문구|샵|스토어|플레이스|프라자|타워|센터|클리닉|학원|주유소|편의점|상회|정육|수산|청과|농장|과일|마켓|몰|타운|호프|포차|노래방|도서|서점|안경|미용실|헤어|네일|세탁|부동산|은행|모텔|호텔|리조트|펜션|극장|시네마|교회|성당|사찰|연구소|공방|공인중개사)$/;

  var META_RE = /(승인|결제|알림|금액|잔액|포인트|적립|한도|일시불|할부|영수증|매출|사업자|대표|전화|주소|승인번호|가맹점번호|카드번호|계좌|입금|출금|이체|충전|캐시|쿠폰|할인|합계|총액|소계|부가세|봉사료|수량|단가|품명|날짜|시간|TEL|NO\.|고객|주문|배달|요청|감사합니다|이용해|결제수단|잔여|누적|매장번호|POS|테이블|주문번호|회원|여수페이|네이버페이|카카오페이|쿠페이|제로페이|삼성페이|애플페이|페이코|토스페이|신한카드|삼성카드|현대카드|국민카드|KB카드|롯데카드|하나카드|우리카드|BC카드|비씨카드|농협카드|체크카드|카드결제)/i;

  var NEGATIVE_AMOUNT_RE = /(잔액|포인트|적립|한도|잔여|누적|캐시백|할인금액|상품권|수수료|부가세|공급가액|봉사료|거스름|주문금액|배달비|쿠폰|미사용|가용)/;
  var POSITIVE_AMOUNT_RE = /(승인금액|승인|결제금액|결제\s*금액|사용금액|최종\s*결제|총\s*결제|합계|총액|받을금액|출금|차감|금액|매출)/;
  /* 총결제금액 후보를 고르는 라벨 규칙 — 금액 바로 앞(같은 줄) 라벨을 본다 */
  var TOTAL_LABEL_RE = /(실\s*결제(?:\s*금액)?|최종\s*결제(?:\s*금액)?|총\s*결제\s*금액|총\s*결제|결제\s*금액|총\s*합계|합계\s*금액|총\s*액|받을\s*금액|받으실\s*금액|결제\s*총액|카드\s*결제(?:\s*금액)?|신용\s*카드\s*결제|현금\s*결제|구매\s*합계|영수\s*금액|총\s*수납(?:\s*금액)?|총\s*매출|(^|[^가-힣])합계)/;
  // 🧾 합계줄 최우선 — 실결제·최종결제·총결제·합계·카드결제 등은 부가세·과세표준·할인·거스름돈보다 항상 위
  var STRONG_TOTAL_LABEL_RE = /(실\s*결제|최종\s*결제|총\s*결제|결제\s*금액|합계|총\s*액|받을\s*금액|받으실\s*금액|결제\s*총액|카드\s*결제|신용\s*카드\s*결제|영수\s*금액|총\s*수납)/;
  var PAY_LABEL_RE = /(승인\s*금액|사용\s*금액|결제\s*금액|출금|차감|매출|금액|승인)/; 
  /* 중간 소계·세금·할인 줄은 총결제금액 후보에서 배제한다 */
  var SUBTOTAL_LABEL_RE = /(과세\s*물품\s*가액|과세\s*표준|면세\s*품?\s*가액|면세\s*금액|면세\s*물품|면세\s*품|과세\s*가액|공급\s*가액|공급가|부가\s*세|세액|할인\s*금액|할인|에누리|배송비|배송료|봉사료|수수료|잔액|포인트|적립|한도|잔여|누적|캐시백|상품권|거스름\s*돈?|주문금액|미사용|가용|예치금|선결제|현금\s*잔액)/;

  /* 🚫 승인취소·환불·-금액 — 새 지출로 자동 등록하지 않는다 (문자 붙여넣기·영수증 캡처 OCR) */
  var CANCEL_STRONG_RE = /(승인\s*취소|결제\s*취소|매입\s*취소|취소\s*완료|승인취소|결제취소|부분\s*취소|부분취소|취소\s*되었|결제가?\s*취소|환불\s*완료|환불\s*되었|환불\s*처리|환불됨|환불\s*예정|환불\s*요청|환불\s*신청|반품\s*완료|반품\s*접수)/;
  var CANCEL_NOT_RE = /(취소\s*불가|취소\s*수수료|취소\s*안내|환불\s*불가|환불\s*정책|교환\s*[·\/]?\s*환불\s*(?:안내|가능)|배송\s*중\s*취소)/;
  function isCancelRefundText(text) {
    var t = String(text || '');
    if (!t.trim()) return false;
    if (CANCEL_STRONG_RE.test(t) && !CANCEL_NOT_RE.test(t)) return true;
    // -금액(음수 표시)이 할인·캐시백이 아니라 결제·취소·환불 맥락이면 취소로 본다
    var lines = splitLines(t);
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (!/(?:^|[\s(])[-−–]\s*[0-9][0-9,]*\s*원?/.test(ln)) continue;
      if (/(할인|캐시백|포인트|적립|쿠폰|에누리)/.test(ln)) continue;
      if (/(취소|환불|승인|결제|차감|반품|사용)/.test(ln)) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------
   * 공통 유틸
   * ------------------------------------------------------------ */
  function normText(s) {
    return String(s == null ? '' : s).normalize('NFKC').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  }
  function normKey(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z가-힣]/g, '');
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function splitLines(text) {
    return String(text == null ? '' : text).split(/\n+/).map(function (s) { return s.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  }
  /* tesseract가 자주 틀리는 결제수단·브랜드 표기를 보정한다 (예: 너이버페이 → 네이버페이) */
  function normalizeOcrNoise(text) {
    var s = String(text == null ? '' : text);
    s = s.replace(/[네너니느ㄴ][이\s]*버\s*페이/g, '네이버페이');
    s = s.replace(/\bN\s*pay\b/gi, '네이버페이');
    s = s.replace(/[카가][카가][오\s]*\s*페이/g, '카카오페이');
    s = s.replace(/쿠\s*페이\s*머니|쿠\s*페이/g, '쿠페이');
    s = s.replace(/토\s*스\s*페이/g, '토스페이');
    return s;
  }
  function isAsciiWord(kw) { return /^[A-Za-z0-9+.-]+$/.test(kw); }
  function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function countMatches(haystackOrig, haystackNorm, kw) {
    if (!kw) return 0;
    if (isAsciiWord(kw)) {
      try {
        var re = new RegExp('(^|[^A-Za-z0-9])' + escapeRegExp(kw) + '([^A-Za-z0-9]|$)', 'i');
        return re.test(haystackOrig) ? 1 : 0;
      } catch (e) { return 0; }
    }
    var n = normKey(kw);
    if (!n) return 0;
    return haystackNorm.indexOf(n) >= 0 ? 1 : 0;
  }

  function keywordHits(text) {
    var orig = normText(text);
    var norm = normKey(orig);
    var totalLen = 0, maxLen = 0, hits = [], byCat = {};
    for (var i = 0; i < CATEGORY_KEYWORDS.length; i++) {
      var cat = CATEGORY_KEYWORDS[i][0];
      var words = CATEGORY_KEYWORDS[i][1];
      for (var j = 0; j < words.length; j++) {
        var w = words[j];
        if (countMatches(orig, norm, w)) {
          totalLen += w.length;
          if (w.length > maxLen) maxLen = w.length;
          hits.push(w);
          byCat[cat] = (byCat[cat] || 0) + (w.length >= 3 ? w.length * 2 : w.length);
        }
      }
    }
    return { totalLen: totalLen, maxLen: maxLen, hits: hits, byCat: byCat };
  }

  /* ------------------------------------------------------------
   * 1. 금액·날짜·가맹점·결제수단 파싱
   * ------------------------------------------------------------ */
  function toInt(numStr) { return Number(String(numStr).replace(/[^\d]/g, '')) || 0; }

  function extractAmounts(lines) {
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      // OCR가 쉼표를 점/공백으로 읽은 경우(42.500원 / 42 500원) 보정
      var l = line.replace(/(\d{1,3})[.\s](\d{3})(?=\s*원)/g, '$1,$2');
      var re = /(?:₩|￦)?\s*(\d{1,3}(?:,\d{3})+|\d{3,7})\s*(원)?/g;
      var m;
      while ((m = re.exec(l))) {
        var raw = m[1];
        var val = toInt(raw);
        var hasWon = !!m[2];
        var hasSym = m[0].indexOf('₩') >= 0 || m[0].indexOf('￦') >= 0;
        if (!(val >= 100 && val <= 50000000)) continue;
        var before = l.slice(Math.max(0, m.index - 10), m.index);
        var after = l.slice(m.index + m[0].length, m.index + m[0].length + 8);
        // 금액 바로 앞 같은 줄의 라벨을 본다 (예: "구매합계  83,484원", "과세물품가액  13,130원", "금액  62,374원")
        var pre = l.slice(0, m.index).trim();
        var preShort = pre.length > 24 ? pre.slice(-24) : pre;
        var isSub = SUBTOTAL_LABEL_RE.test(preShort) || (/(부가세|세액|세\s*포함)/.test(after) && /포함/.test(after));
        var isTotal = !isSub && TOTAL_LABEL_RE.test(preShort);
        var strongTotal = !isSub && (STRONG_TOTAL_LABEL_RE.test(preShort) || (i > 0 && lines[i - 1].trim().length <= 14 && STRONG_TOTAL_LABEL_RE.test(lines[i - 1])) || STRONG_TOTAL_LABEL_RE.test(preShort + after));
        var isPayLabel = !isSub && !isTotal && PAY_LABEL_RE.test(preShort);
        var prevTotal = !isSub && !isTotal && !isPayLabel && i > 0 && lines[i - 1].trim().length <= 14 && TOTAL_LABEL_RE.test(lines[i - 1]);
        if (!hasWon && !hasSym) {
          // 날짜·시각·카드번호·전화번호 조각 제외
          if (/[\d.:\-\/년월일]$/.test(before)) continue;
          if (/^[\d.:\-\/년월일%]/.test(after)) continue;
          // 원 표시가 없는 숫자는 금액 라벨 바로 뒤이거나 짧은 줄일 때만 인정한다 (긴 안내문 속 숫자 오인 방지)
          var labelRightBefore = /(금액|승인|결제|합계|총액|사용금액|출금|차감)\s*[:：]?\s*$/.test(before);
          if (!labelRightBefore && !isTotal && !prevTotal && !isPayLabel) continue;
          if (!labelRightBefore && l.length > 24) continue;
        }
        // "3개", "500ml", "10%" 같은 수량·용량·할인율 제외
        if (/^\s*(개|명|매|입|회|번|ml|ML|g|kg|%|포인트|P|p|점)\b/.test(after)) continue;
        if (isSub && /(부가세|세액|포함)/.test(preShort + after)) continue;
        var score = 0;
        if (isSub) score -= 150;
        else if (strongTotal) score += 160;
        else if (isTotal || prevTotal) score += 120;
        else if (isPayLabel) score += 40;
        else if (POSITIVE_AMOUNT_RE.test(l)) score += 30;
        if (NEGATIVE_AMOUNT_RE.test(l) && !isSub) score -= 60;
        if (val >= 1000 && val <= 3000000) score += 5;
        out.push({ value: val, score: score, line: i, raw: m[0].trim(), hasWon: hasWon || hasSym, label: isTotal || prevTotal ? 'total' : (isSub ? 'subtotal' : '') });
      }
    }
    out.sort(function (a, b) { return (b.score - a.score) || (b.value - a.value); });
    return out;
  }

  function validYmd(y, m, d) {
    if (!(y >= 2000 && y <= 2099) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return false;
    var dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }
  function parseYmd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    return { y: +m[1], m: +m[2], d: +m[3] };
  }
  /* 실제 거래일(승인·결제·거래·사용 일시)을 발급·출력·주문일보다 우선한다 */
  var DATE_STRONG_LABEL_RE = /(승인\s*일시|결제\s*일시|거래\s*일시|사용\s*일시|구매\s*일시|이용\s*일시|승인\s*날짜|결제\s*날짜|거래\s*날짜|승인\s*일(?!\s*시)|결제\s*일(?!\s*시)|거래\s*일(?!\s*시)|사용\s*일(?!\s*시))/;
  var DATE_WEAK_LABEL_RE = /(발급\s*일시|발급\s*일|출력\s*일시|출력\s*일|주문\s*일시|주문\s*일|발행\s*일|접수\s*일|등록\s*일|주문\s*번호|발급\s*번호|인쇄\s*일|환불)/;

  function lineDateCandidates(line, td, todayNum) {
    var out = [];
    var s = String(line || '');
    var m;
    var re1 = /(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})\s*일?/g;
    while ((m = re1.exec(s))) {
      var y = +m[1], mo = +m[2], d = +m[3];
      if (validYmd(y, mo, d)) out.push({ ymd: y + '-' + pad2(mo) + '-' + pad2(d), pri: 3 });
    }
    var re2 = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/g;
    while ((m = re2.exec(s))) {
      var mo2 = +m[1], d2 = +m[2];
      var y2 = td.y;
      if (!validYmd(y2, mo2, d2)) continue;
      if (y2 * 10000 + mo2 * 100 + d2 > todayNum + 1) y2 -= 1;
      out.push({ ymd: y2 + '-' + pad2(mo2) + '-' + pad2(d2), pri: 2 });
    }
    var re3 = /(?:^|[^\d])(\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})(?!\d)/g;
    while ((m = re3.exec(s))) {
      var yy = +m[1], mo3 = +m[2], d3 = +m[3];
      if (yy < 70) yy += 2000; else if (yy < 100) yy += 1900; else continue;
      if (validYmd(yy, mo3, d3)) out.push({ ymd: yy + '-' + pad2(mo3) + '-' + pad2(d3), pri: 2 });
    }
    var re4 = /(?:^|[^\d])(20\d{2})(\d{2})(\d{2})(?!\d)/g;
    while ((m = re4.exec(s))) {
      if (validYmd(+m[1], +m[2], +m[3])) out.push({ ymd: m[1] + '-' + m[2] + '-' + m[3], pri: 1 });
    }
    var re5 = /(?:^|[^\d])(\d{1,2})\s*[\/.]\s*(\d{1,2})(?=\s|$|\d{1,2}:\d{2})/g;
    while ((m = re5.exec(s))) {
      var mo5 = +m[1], d5 = +m[2];
      var y5 = td.y;
      if (!validYmd(y5, mo5, d5)) continue;
      if (y5 * 10000 + mo5 * 100 + d5 > todayNum + 1) y5 -= 1;
      out.push({ ymd: y5 + '-' + pad2(mo5) + '-' + pad2(d5), pri: 1 });
    }
    return out;
  }

  function extractDate(text, todayStr) {
    var s = normText(text);
    var td = parseYmd(todayStr) || (function () { var n = new Date(); return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() }; })();
    var todayNum = td.y * 10000 + td.m * 100 + td.d;
    var lines = splitLines(s);
    var cands = [];
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      var lc = lineDateCandidates(line, td, todayNum);
      if (!lc.length) continue;
      var base = 4;
      if (DATE_STRONG_LABEL_RE.test(line)) base = 10;
      else if (DATE_WEAK_LABEL_RE.test(line)) base = 1;
      for (var ci = 0; ci < lc.length; ci++) {
        cands.push({ ymd: lc[ci].ymd, pri: base * 10 + lc[ci].pri });
      }
    }
    if (!cands.length) return { ymd: '', hasDate: false };
    cands.sort(function (a, b) {
      if (b.pri !== a.pri) return b.pri - a.pri;
      var an = Number(a.ymd.replace(/-/g, '')), bn = Number(b.ymd.replace(/-/g, ''));
      var aPast = an <= todayNum ? 1 : 0, bPast = bn <= todayNum ? 1 : 0;
      if (aPast !== bPast) return bPast - aPast;
      return bn - an;
    });
    return { ymd: cands[0].ymd, hasDate: true };
  }

  function isAmountLine(line) {
    return /(\d[\d,]{2,}\s*원|₩\s*\d|￦\s*\d|승인|결제금액|합계|총액)/.test(String(line || ''));
  }
  function isDateLine(line) {
    return /(\d{4}[.\-\/]\d{1,2}[.\-\/]\d{1,2}|\d{1,2}월\s*\d{1,2}일|\d{1,2}:\d{2})/.test(String(line || ''));
  }

  function cleanMerchantCandidate(raw) {
    var l = String(raw || '');
    l = l.replace(/^(가맹점명|가맹점|상호명|상호|매장명|매장|사용처|이용처|판매자|판매처|공급자|업체명|업체)\s*[:：]?\s*/, '');
    l = l.replace(/^[\s\-|·•*]+|[\s\-|·•*,;:~]+$/g, '');
    l = l.replace(/^(\(주\)|\(유\)|\(사\)|주식회사|유한회사|㈜)\s*/, '');
    l = l.replace(/\s{2,}/g, ' ').trim();
    return l;
  }

  /* 가맹점 보정 — "판매자 (주)이마트" + "SSG.COM" → "이마트 (SSG.COM)" 처럼 플랫폼·실판매처를 함께 표기 */
  function refineMerchant(merchant, text) {
    var m = String(merchant || '').trim();
    m = m.replace(/^(\(주\)|\(유\)|\(사\)|주식회사|유한회사|㈜)\s*/g, '').trim();
    var raw = normText(text);
    // SSG.COM은 OCR에서 "$5G.COM", "S5G.COM"처럼 자주 틀린다
    var hasSsg = /(SSG|S\$G|\$SG|\$5G|S5G|5SG|5\$G|SS6|55G)\s*\.?\s*CO?M/i.test(raw) || /SSG\s*닷컴|쓱닷컴|SSG닷컴/i.test(raw);
    if (hasSsg) {
      if (/이마트/.test(m)) return '이마트 (SSG.COM)';
      if (!m || m.length < 2) return 'SSG.COM';
      if (/SSG/i.test(m)) return m;
      return m + ' (SSG.COM)';
    }
    if (/롯데\s*마트|롯데\s*온|롯데ON/i.test(raw)) return '롯데마트';
    // 주문 상세 캡처(앱 화면)처럼 가맹점 문자열이 없을 때
    if (!m || m.length < 2) {
      if (/(주문\s*상세|주문\s*번호)/.test(raw) && /(총\s*결제|결제\s*정보|결제\s*금액|품절된\s*상품|주문\s*상품)/.test(raw)) {
        if (/주간\s*배송|롯데/.test(raw)) return '롯데마트';
        return '온라인 주문';
      }
    }
    return m || merchant;
  }

  var NON_MERCHANT_RE = /(환불|배송|품절|주문\s*(번호|상세|상품)|결제\s*(정보|수단|금액|내역)|영수증|장바구니|카테고리|시장보기|검색하세요|수령\s*위치|출입\s*방법|포장\s*방식|추가\s*정보)/;

  function extractMerchant(lines) {
    var best = null;
    function consider(cand, score, idx) {
      if (score < 25) return;
      if (!best || score > best.score) best = { name: cand, score: score, idx: idx };
    }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var candidates = [line];
      // 한 줄 메모("스타벅스 아메리카노 4,500원 카드로")에서 금액 앞부분도 후보로
      var mAmt = /(?:₩|￦)?\s*\d{1,3}(?:[,\s]\d{3})*\s*원/.exec(line);
      if (mAmt && mAmt.index >= 2) {
        var prefix = line.slice(0, mAmt.index).trim();
        prefix = prefix.replace(/\s*(카드로|카드|현금으로|현금|페이로|페이|결제|승인|로|으로|에서|에|이야|야)\s*$/g, '').trim();
        if (prefix) candidates.push(prefix);
      }
      for (var ci = 0; ci < candidates.length; ci++) {
        var l = cleanMerchantCandidate(candidates[ci]);
        if (l.length < 2 || l.length > 40) continue;
        if (NON_MERCHANT_RE.test(l)) continue;
        if (/^[\d\s.,:\-\/()+]+$/.test(l)) continue;
        if (!/[가-힣A-Za-z]/.test(l)) continue;
        var kw = keywordHits(l);
        var score = 0;
        if (kw.totalLen > 0) score += Math.min(50, kw.totalLen * 3 + (kw.maxLen >= 3 ? 15 : 0));
        if (MERCHANT_SUFFIX_RE.test(l)) score += 30;
        if (/^[가-힣A-Za-z0-9().·&\s]+$/.test(l)) score += 5;
        if (/[가-힣]{2,}/.test(l)) score += 8;
        if (META_RE.test(l)) score -= 45;
        if (/\d{4,}/.test(l)) score -= 20;
        if (i > 0 && (isAmountLine(lines[i - 1]) || isDateLine(lines[i - 1]))) score += 12;
        if (i + 1 < lines.length && (isAmountLine(lines[i + 1]) || isDateLine(lines[i + 1]))) score += 12;
        consider(l, score, i);
      }
    }
    return best ? best.name : '';
  }

  /* ------------------------------------------------------------
   * 1-b. 영수증 구매내역 → 냉장고·팬트리 품목 자동 분류
   * ------------------------------------------------------------ */
  var ITEM_FREEZER_WORDS = ['냉동', '아이스크림', '빙과', '만두', '돈까스', '핫도그', '냉동피자', '냉동새우'];
  var ITEM_PANTRY_STRONG_WORDS = ['통조림', '캔', '고추장', '된장', '간장', '쌈장', '초장', '라면', '국수', '파스타', '당면', '쌀', '잡곡', '세제', '휴지', '화장지', '물티슈', '치약', '샴푸', '사료'];
  var ITEM_FRIDGE_WORDS = [
    '우유', '두유', '요거트', '유산균', '치즈', '버터', '계란', '달걀', '메추리알', '란',
    '한우', '소고기', '돼지고기', '닭고기', '고기', '사태', '등심', '삼겹', '목살', '안심', '육회',
    '양파', '대파', '쪽파', '배추', '알배기', '마늘', '생강', '상추', '깻잎', '오이', '토마토',
    '당근', '브로콜리', '버섯', '새송이', '팽이', '파프리카', '피망', '애호박', '가지', '시금치',
    '양상추', '샐러드', '콩나물', '숙주', '두부', '순두부', '유부', '김치', '반찬', '젓갈', '어묵',
    '햄', '소시지', '베이컨', '프레스햄', '새우', '오징어', '생선', '연어', '고등어', '갈치',
    '조개', '굴', '문어', '낙지', '쥐포', '사과', '포도', '딸기', '블루베리', '귤', '오렌지',
    '레몬', '수박', '참외', '멜론', '키위', '체리', '복숭아', '자두', '망고', '파인애플', '아보카도',
    '바나나', '주스', '맥주', '와인', '소주', '막걸리', '마요네즈', '잼', '떡', '케이크', '장어'
  ];
  var ITEM_PANTRY_CAT_RULES = [
    ['kitchen', ['간장', '된장', '고추장', '쌈장', '초장', '소스', '식용유', '참기름', '들기름', '소금', '설탕', '후추', '식초', '조미료', '밀가루', '부침가루', '전분', '꿀', '물엿', '깨소금', '카레', '스프', '육수', '랩', '호일', '비닐봉지', '지퍼백', '주방세제', '키친타월', '키친타올', '수세미']],
    ['laundry', ['세제', '섬유유연제', '표백', '락스', '세정제', '청소', '걸레', '쓰레기봉투', '빨래', '건조기시트', '얼룩제거']],
    ['bath', ['휴지', '화장지', '물티슈', '치약', '칫솔', '샴푸', '린스', '바디워시', '비누', '세안', '면도', '수건', '기저귀', '생리대', '마스크', '욕실', '데오드란트']],
    ['pet', ['사료', '캣', '고양이', '강아지', '반려', '펫', '모래']],
    ['food', ['쌀', '잡곡', '현미', '찹쌀', '보리', '라면', '컵라면', '국수', '파스타', '스파게티', '당면', '시리얼', '통조림', '캔', '커피', '원두', '티백', '생수', '음료', '주스', '탄산', '과자', '스낵', '초콜릿', '사탕', '껌', '견과', '아몬드', '호두', '땅콩', '빵', '식빵', '오트밀', '김', '미역', '다시마', '멸치', '건어물', '분말', '이온음료']]
  ];
  var ITEM_NOUNS = ['우유', '두유', '요거트', '치즈', '버터', '계란', '달걀', '한우', '소고기', '돼지고기', '닭고기', '사태', '등심', '삼겹', '목살', '안심', '양파', '대파', '배추', '마늘', '감자', '당근', '토마토', '오이', '상추', '깻잎', '버섯', '사과', '포도', '딸기', '바나나', '귤', '오렌지', '수박', '두부', '콩나물', '김치', '햄', '소시지', '베이컨', '새우', '오징어', '생선', '연어', '참치', '쌀', '잡곡', '라면', '국수', '파스타', '당면', '시리얼', '통조림', '식용유', '참기름', '소금', '설탕', '간장', '된장', '고추장', '밀가루', '커피', '원두', '생수', '음료', '주스', '탄산수', '과자', '초콜릿', '사탕', '견과', '세제', '섬유유연제', '휴지', '물티슈', '치약', '샴푸', '비누', '마스크', '사료', '빵', '떡', '어묵', '만두', '고구마', '옥수수', '호박', '피망', '브로콜리', '시금치', '샐러드'];

  function parseAmountToken(tok) {
    var s = String(tok || '').trim();
    if (/^\d{1,3}([.]\d{3})+$/.test(s)) s = s.replace(/\./g, ',');
    return toInt(s);
  }

  function shortenItemName(s) {
    var tokens = s.split(/\s+/).filter(Boolean);
    var kw = '';
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i].replace(/[()\[\]]/g, '');
      for (var j = 0; j < ITEM_NOUNS.length; j++) {
        if (t.indexOf(ITEM_NOUNS[j]) >= 0) { kw = t; break; }
      }
      if (kw) break;
    }
    var size = '';
    for (var k = tokens.length - 1; k >= 0; k--) {
      var tk = tokens[k].replace(/[()]/g, '');
      if (/^\d+(?:\.\d+)?(?:kg|g|L|ml|입|구|개입|개|팩|봉)$/i.test(tk)) { size = tk; break; }
    }
    if (kw) {
      var parts = [];
      var brand = tokens[0] && tokens[0].indexOf(kw) < 0 && !/^\d/.test(tokens[0]) ? tokens[0] : '';
      if (brand) parts.push(brand);
      var second = tokens[1] || '';
      if (second && second !== brand && second.indexOf(kw) < 0 && second.length <= 6 && !/^\d/.test(second) && !/^(소화가|잘|되는|있는|순한|신선한|국산|고소한)$/.test(second)) parts.push(second);
      if (kw !== brand) parts.push(kw);
      if (size && parts.join(' ').indexOf(size) < 0) parts.push(size);
      var out = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (out && out.length <= 30) return out;
    }
    return s.length > 34 ? s.slice(0, 33).trim() + '…' : s;
  }

  function cleanItemName(raw) {
    var s = normText(raw || '').trim();
    s = s.replace(/^[\s*＊+＋«»xX※•·●○■□◆◇★☆\-–—]+/, '').trim();
    // "동원 [동원]덴마크" → "동원 덴마크" (중복 브랜드 대괄호 제거)
    s = s.replace(/(^|\s)([가-힣A-Za-z0-9]+)\s+\[\2\]\s*/g, '$1$2 ');
    s = s.replace(/\[([^\]]{1,24})\]/g, '$1');
    // OCR이 'g'를 '9'로 읽은 것 보정: 6009 → 600g, 10509 → 1050g, 이맛쌀109 → 이맛쌀 10kg
    s = s.replace(/(\d+(?:\.\d+)?)9(?=\s*(?:망|개입|구|입|\)|\(|$))/g, function (m, n) {
      return parseFloat(n) >= 50 ? n + 'g' : n + 'kg';
    });
    // OCR이 'g'를 '6'으로 읽은 규격: (3006/봉) → (300g/봉), (1,0506/30입) → (1,050g/30입)
    s = s.replace(/(\d)6(?=\s*\/)/g, '$1g');
    s = s.replace(/([가-힣])(\d)/g, '$1 $2');
    s = s.replace(/고칼승/g, '고칼슘').replace(/칼승/g, '칼슘');
    s = s.replace(/이맛빨|이맞쌀/g, '이맛쌀').replace(/구문란|구윤란/g, '구운란');
    // 끝의 괄호 규격(예: "(120gx5입)", "(XL, 1800g)", "(1000)")은 덜어낸다
    s = s.replace(/\s*\(([^)]{1,24})\)\s*$/, function (m, inner) {
      if (/^[\d\s.,]+$/.test(inner)) return '';
      return /(?:g|kg|L|ml|입|구|개입|x|×)/i.test(inner) ? '' : m;
    });
    s = s.replace(/\s{2,}/g, ' ').replace(/[,\-]+$/, '').trim();
    if (s.length > 26) s = shortenItemName(s);
    return s.trim();
  }

  function parseReceiptItemLine(line) {
    var l = normText(line || '').trim();
    if (!l) return null;
    if (/(구매\s*합계|면세|과세|공급가|부가세|세액|할인|쿠폰|배송비|배송료|적립|포인트|합계|소계|총액|결제|승인|주문번호|발급|판매자|상품명|영수증|사은품|증정)/.test(l)) return null;
    if (/^(판매|공급자|품명|수량|단가|금액|주문|비고|증빙)\b/.test(l)) return null;
    var m = /^(.*\S)\s+(\d{1,3})\s*(개|입|구|팩|박스|봉|병|캔|포|세트)\s+([\d.,]+)\s*(원)?\s*$/.exec(l);
    var name = '', qty = 1, amt = 0;
    if (m) {
      name = m[1]; qty = Math.max(1, parseInt(m[2], 10)); amt = parseAmountToken(m[4]);
      if (!m[5] && !/[.,]/.test(m[4]) && m[4].length < 4) return null;
    } else {
      // 수량 열이 없는 온라인 주문 행: "상품명 .... 4,958원"
      var m2 = /^(.*\S)\s+([\d.,]+)\s*원\s*$/.exec(l);
      if (!m2) return null;
      name = m2[1]; amt = parseAmountToken(m2[2]);
    }
    if (!(amt >= 100 && amt <= 50000000)) return null;
    name = cleanItemName(name);
    if (!name || name.length < 2 || !/[가-힣A-Za-z]/.test(name)) return null;
    return { name: name, qty: qty, amount: amt };
  }

  /* 앱 '주문 상세' 캡처 형식: "수량 : N, 상품명" 블록 아래 "1개당 x원  y원" 줄.
   * 품절된 상품 섹션은 주문 상품 섹션 밖이므로 자동으로 빠진다. */
  function extractOrderDetailItems(lines) {
    lines = lines || [];
    var orderStart = -1, orderEnd = lines.length, i, j;
    for (i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (/^(주문\s*상품|주문\s*내역|구매\s*상품)(\s|$)/.test(t)) { orderStart = i; break; }
    }
    if (orderStart < 0) return [];
    for (j = orderStart + 1; j < lines.length; j++) {
      var tt = lines[j].trim();
      if (/^(총\s*결제|총\s*합계|합계\s*금액|결제\s*금액|품절\s*된?\s*상품)/.test(tt) || /총\s*결제/.test(tt) || /^총\s*.{0,6}금액/.test(tt)) { orderEnd = j; break; }
    }
    var block = lines.slice(orderStart + 1, orderEnd);
    var items = [], cur = null;
    for (var k = 0; k < block.length; k++) {
      var line = block[k].trim();
      if (!line) continue;
      var mm = /^수량\s*[:：]?\s*(\d{1,3})\s*[,，]\s*(.+)$/.exec(line) || /^수량\s*[:：]?\s*(\d{1,3})\s+(.+)$/.exec(line);
      if (mm) {
        if (cur) items.push(cur);
        cur = { qty: Math.max(1, parseInt(mm[1], 10)), nameParts: [mm[2].trim()], lines: [] };
        continue;
      }
      if (!cur) continue;
      var joined = cur.nameParts.join(' ');
      if (cur.nameParts.length < 3 && joined.indexOf('(') >= 0 && joined.indexOf(')') < 0 && !/원\s*$/.test(line)) {
        cur.nameParts.push(line);
      }
      cur.lines.push(line);
    }
    if (cur) items.push(cur);
    var out = [];
    items.forEach(function (it) {
      var rawName = it.nameParts.join(' ').replace(/\s+/g, ' ').trim();
      var amt = 0;
      for (var li = it.lines.length - 1; li >= 0 && !amt; li--) {
        var ln = it.lines[li];
        var re = /(\d{1,3}(?:,\d{3})+|\d{4,7})\s*(원)?/g, m2, last = null;
        while ((m2 = re.exec(ln))) last = m2;
        if (!last) continue;
        var v = toInt(last[1]);
        if (!(v >= 100 && v <= 50000000)) continue;
        if (!last[2] && !/[.,]/.test(last[1]) && last[1].length < 4) continue;
        amt = v;
      }
      if (!amt) return;
      var name = cleanItemName(rawName);
      if (!name || name.length < 2) return;
      out.push({ name: name, qty: it.qty, amount: amt });
    });
    return out;
  }

  function extractReceiptItems(lines) {
    lines = lines || [];
    var items = [];
    var start = -1, end = lines.length;
    for (var i = 0; i < lines.length; i++) {
      if (/(^|\s)구매\s*내역(\s|$)/.test(lines[i]) || /^(상품|품목|주문)\s*(내역|목록)(\s|$)/.test(lines[i].trim())) { start = i; break; }
    }
    if (start >= 0) {
      for (var j = start + 1; j < lines.length; j++) {
        var tt = lines[j].trim();
        if (/^(구매\s*합계|면세\s*품?\s*가액|과세\s*물품\s*가액|과세\s*가액|공급\s*가액|결제\s*내역|결제\s*정보|합계\s*금액|총\s*합계|총\s*결제)/.test(tt) || /(^|\s)구매\s*합계/.test(tt)) { end = j; break; }
      }
      for (var k = start + 1; k < end; k++) {
        if (/(할인|쿠폰|적립|포인트|배송비|배송료|사은품|증정)/.test(lines[k])) continue;
        var it = parseReceiptItemLine(lines[k]);
        if (it) items.push(it);
      }
    }
    if (!items.length) {
      // 구매내역 헤더가 없는 마트·온라인 주문 영수증: "상품명  수량개  금액원" 행이 2개 이상일 때만 품목으로 본다
      var qtyOnly = [];
      for (var q = 0; q < lines.length; q++) {
        if (!/^.*\S\s+\d{1,3}\s*(개|입|구|팩|박스|봉|병|캔|포|세트)\s+[\d.,]+\s*(원)?\s*$/.test(normText(lines[q]).trim())) continue;
        var it2 = parseReceiptItemLine(lines[q]);
        if (it2) qtyOnly.push(it2);
      }
      if (qtyOnly.length >= 2) items = qtyOnly;
    }
    if (!items.length) {
      // 앱 '주문 상세' 캡처 (수량 : N, 상품명 … 1개당 x원  y원)
      items = extractOrderDetailItems(lines);
    }
    return items;
  }

  function pantryCatOf(name) {
    var s = String(name || '');
    for (var r = 0; r < ITEM_PANTRY_CAT_RULES.length; r++) {
      var words = ITEM_PANTRY_CAT_RULES[r][1];
      for (var j = 0; j < words.length; j++) if (s.indexOf(words[j]) >= 0) return ITEM_PANTRY_CAT_RULES[r][0];
    }
    return 'food';
  }

  /* 🚫 일상 일회성·즉석 소비·단발성 소품 — 가계부 지출(tx)에는 정상 기록하되
   *    팬트리·냉장고 재고 자동 등록에서는 제외한다 (2026-12-26 원준님 확정).
   *    1) 시즌·파티·기념일 소품  2) 포장·문구 잡화  3) 즉석 먹거리·외식·배달  4) 일회성·단발 소품·의류·미용
   *    · 식재료·생수·휴지·세제·물티슈·사료·영양제 같은 반복 소모품은 RECURRING_KEEP_RE 로 항상 정상 등록. */
  var ONE_TIME_ITEM_RE = /(크리스마스|트리(?!밍)|오너먼트|가랜드|풍선|폭죽|파티|생일초|고깔모자|머리띠|할로윈|꽃다발|케이크|포장지|쇼핑백|리본|편지지|봉투|스티커|엽서|볼펜|아메리카노|라떼|삼각김밥|도시락|붕어빵|떡볶이|김밥|치킨|피자|마라탕|국밥|우비|핫팩|종이컵|젓가락|옷걸이|충전기|폰케이스|슬리퍼|양말|립밤|화장품)/;
  var RECURRING_KEEP_RE = /(종량제\s*봉투|쓰레기\s*봉투|봉투\s*\d+|생수|휴지|화장지|물티슈|키친타올|세제|섬유유연제|치약|칫솔|샴푸|린스|비누|사료|모래|영양제|비타민|유산균|우유|두유|계란|쌀|라면|김치|반찬)/;
  function isOneTimeItem(name) {
    var s = String(name || '').replace(/\s+/g, ' ').trim();
    if (!s) return false;
    // 🗣️ "파티용품은 팬트리에 넣지 마" 처럼 말·글로 지정한 재고 제외 규칙
    try {
      var L = window.WooriAILearningRules;
      if (L && typeof L.isNoStock === 'function' && L.isNoStock(s)) return true;
    } catch (e0) {}
    if (RECURRING_KEEP_RE.test(s)) return false;
    return ONE_TIME_ITEM_RE.test(s);
  }

  // 🧠 AI 정밀 분석이 저장한 범용 학습 규칙: 키워드 → target tab / subzone
  //    (예: "비타민D" → med, "삼겹살" → fridge:freezer, "세탁세제" → pantry:laundry, "냉동만두" → fridge:freezer)
  var LEARNED_TAB_RE = /^(fridge|pantry|med|gamja|home|subs|asset|events|car)(?::\s*([a-z_]+))?$/;
  function findLearnedTabRule(text, parsedRules) {
    // 🧠 공통 학습 규칙 모듈(ai-learning-rules.js)이 있으면 그쪽 기준으로 먼저 조회한다 (모든 0원 경로 공통 최우선)
    var _L = window.WooriAILearningRules;
    if (_L && typeof _L.findTabRule === 'function') { try { return _L.findTabRule(text, parsedRules); } catch (e0) {} }
    var tNorm = normKey(text || '');
    if (!tNorm || !parsedRules || !parsedRules.length) return null;
    var best = null;
    for (var i = 0; i < parsedRules.length; i++) {
      var r = parsedRules[i];
      if (!r || r.field !== 'tab') continue;
      var res = String(r.result || '').trim();
      var m = LEARNED_TAB_RE.exec(res);
      if (!m) continue;
      var kw = normKey(r.keyword);
      if (!kw || kw.length < 2) continue;
      var hit = tNorm.indexOf(kw) >= 0 || (kw.indexOf(tNorm) >= 0 && tNorm.length >= 2);
      if (!hit) continue;
      var score = kw.length + (tNorm === kw ? 100 : 0);
      if (!best || score > best.score) best = { tab: m[1], sub: m[2] || '', keyword: String(r.keyword || ''), result: res, score: score, source: r.source || '', cycleMonths: Number(r.cycleMonths) || 0, petKind: String(r.petKind || '') };
    }
    return best;
  }
  // 예방접종 기본 주기 사전 — 학습 규칙이 아직 없어도 인쇄 영수증·문구의 접종명을 🐾 반려동물 수첩으로 제안
  var DEFAULT_PET_VACCINE_RULES = [['종합백신', 12], ['광견병', 12], ['심장사상충', 1], ['켄넬코프', 12], ['코로나', 12]];
  function addMonthsIso(ymd, months) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return '';
    var d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    d.setMonth(d.getMonth() + Math.max(0, Math.round(Number(months) || 0)));
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(Number(m[3]), last));
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function buildLearnedTabAction(name, tab, info, date, note) {
    var amt = Math.max(0, Math.round(Number(info && info.amount) || 0));
    var nm = String(name || '').trim();
    if (!nm) return null;
    if (tab === 'med') return { kind: 'med_item', tab: 'med', title: nm, data: { name: nm, owner: '', times: '', note: note }, _originSource: 'free_ocr' };
    if (tab === 'gamja') {
      var isVac = info && info.petKind === 'vaccine' && Number(info.cycleMonths) > 0;
      if (isVac) {
        var cyc = Math.max(1, Math.round(Number(info.cycleMonths) || 12));
        return { kind: 'pet_log', tab: 'gamja', title: nm + ' 예방접종', data: { logType: 'vaccine', date: date || '', title: nm + ' 예방접종', vaccine: nm, dose: '1차', cycleMonths: cyc, nextDate: addMonthsIso(date, cyc), weightKg: '', note: note }, _originSource: 'free_ocr' };
      }
      return { kind: 'pet_log', tab: 'gamja', title: nm, data: { logType: 'general', date: date || '', title: nm, vaccine: '', dose: '', cycleMonths: 0, nextDate: '', weightKg: '', note: note }, _originSource: 'free_ocr' };
    }
    if (tab === 'home') return { kind: 'home_contract', tab: 'home', title: nm, data: { contractType: '', name: nm, address: '', deposit: 0, monthlyRent: 0, maintenance: 0, startDate: '', endDate: '', depositInsurance: '', landlord: '', note: note }, _originSource: 'free_ocr' };
    if (tab === 'subs') {
      if (!(amt > 0)) return null;
      return { kind: 'sub_item', tab: 'subs', title: nm, data: { name: nm, amount: amt, payDay: '', category: '기타', note: note }, _originSource: 'free_ocr' };
    }
    if (tab === 'asset') {
      if (!(amt > 0)) return null;
      return { kind: 'asset_item', tab: 'asset', title: nm, data: { assetType: 'saving', name: nm, balance: amt, qty: 0, symbol: '', avgPrice: 0, note: note }, _originSource: 'free_ocr' };
    }
    if (tab === 'events') return { kind: 'event_item', tab: 'events', title: nm, data: { eventType: 'calendar', name: nm, date: date || '', amount: 0, note: note }, _originSource: 'free_ocr' };
    if (tab === 'car') return { kind: 'car_info', tab: 'car', title: nm, data: { model: nm, odo: 0, insExp: '', inspExp: '' }, _originSource: 'free_ocr' };
    return null;
  }
  // 글 안에 AI가 학습한 다른 탭 품목 키워드가 있으면 해당 탭 항목도 같이 제안한다 (로컬 파서·무료 OCR 공통)
  function buildLearnedTextTabActions(combined, parsed, date, parsedRules, existingActions) {
    var out = [];
    var tNorm = normKey(combined || '');
    if (!tNorm || !parsedRules || !parsedRules.length) return out;
    var used = {};
    (existingActions || []).forEach(function (a) {
      var nm = normKey((a && a.data && (a.data.name || a.data.title)) || (a && a.title) || '');
      if (nm) used[nm] = true;
      if (a && a.kind === 'tx') used['tx'] = true;
    });
    var seenKw = {};
    for (var i = 0; i < parsedRules.length && out.length < 5; i++) {
      var r = parsedRules[i];
      if (!r || r.field !== 'tab') continue;
      var m = LEARNED_TAB_RE.exec(String(r.result || '').trim());
      if (!m) continue;
      if (m[1] === 'fridge' || m[1] === 'pantry') continue;   // 냉장·팬트리는 구매내역 품목 분류가 처리
      var kw = normKey(r.keyword);
      if (!kw || kw.length < 2 || seenKw[kw]) continue;
      if (tNorm.indexOf(kw) < 0) continue;
      if (used[kw]) continue;
      var act = buildLearnedTabAction(String(r.keyword), m[1], { amount: parsed && parsed.amount, qty: 1, cycleMonths: r.cycleMonths, petKind: r.petKind }, date, '무료 OCR (0원) · 학습 규칙');
      if (act) { out.push(act); seenKw[kw] = true; used[kw] = true; }
    }
    // 예방접종 기본 사전 — 접종 맥락(접종·백신·예방·병원·동물·반려·주사·항체·사상충)이 있는 문구에서만 제안
    if (/접종|백신|예방|병원|동물|반려|주사|항체|사상충/.test(String(combined || ''))) {
      for (var dv = 0; dv < DEFAULT_PET_VACCINE_RULES.length && out.length < 5; dv++) {
        var vk = DEFAULT_PET_VACCINE_RULES[dv][0], vm = DEFAULT_PET_VACCINE_RULES[dv][1];
        var vkn = normKey(vk);
        if (!vkn || seenKw[vkn] || tNorm.indexOf(vkn) < 0) continue;
        var dupVac = out.some(function (a) { return a && a.kind === 'pet_log' && a.data && a.data.vaccine === vk; });
        if (dupVac) continue;
        var vact = buildLearnedTabAction(vk, 'gamja', { amount: parsed && parsed.amount, qty: 1, cycleMonths: vm, petKind: 'vaccine' }, date, '무료 OCR (0원) · 예방접종 사전');
        if (vact) { out.push(vact); seenKw[vkn] = true; }
      }
    }
    return out;
  }

  function classifyReceiptItem(name, parsedRules) {
    var s = String(name || ''), i;
    var rules = parsedRules;
    if (rules == null) {
      try { rules = parseRuleObjects(readRulesFromStorage()); } catch (e0) { rules = []; }
    }
    // 🧠 AI가 분류해 학습한 품목 키워드 규칙(키워드 → 탭/구역) 우선
    var learned = findLearnedTabRule(s, rules);
    if (learned) {
      if (learned.tab === 'fridge') return { target: 'fridge', zone: learned.sub || 'fridge', keyword: learned.keyword, byRule: true };
      if (learned.tab === 'pantry') return { target: 'pantry', cat: learned.sub || 'food', keyword: learned.keyword, byRule: true };
      return { target: learned.tab, tab: learned.tab, keyword: learned.keyword, byRule: true, cycleMonths: learned.cycleMonths || 0, petKind: learned.petKind || '' };
    }
    for (i = 0; i < ITEM_FREEZER_WORDS.length; i++) if (s.indexOf(ITEM_FREEZER_WORDS[i]) >= 0) return { target: 'fridge', zone: 'freezer', keyword: ITEM_FREEZER_WORDS[i] };
    for (i = 0; i < ITEM_PANTRY_STRONG_WORDS.length; i++) if (s.indexOf(ITEM_PANTRY_STRONG_WORDS[i]) >= 0) return { target: 'pantry', cat: pantryCatOf(s), keyword: ITEM_PANTRY_STRONG_WORDS[i] };
    for (i = 0; i < ITEM_FRIDGE_WORDS.length; i++) if (s.indexOf(ITEM_FRIDGE_WORDS[i]) >= 0) return { target: 'fridge', zone: 'fridge', keyword: ITEM_FRIDGE_WORDS[i] };
    return { target: 'pantry', cat: pantryCatOf(s), keyword: '' };
  }

  function buildReceiptItemActions(items, date, parsedRules) {
    var out = [];
    var rules = parsedRules;
    if (rules == null) {
      try { rules = parseRuleObjects(readRulesFromStorage()); } catch (e0) { rules = []; }
    }
    (items || []).forEach(function (it) {
      if (isOneTimeItem(it.name)) return;   // 일회성·즉석·단발 소품은 재고로 자동 등록하지 않음(가계부 tx만)
      var cls = classifyReceiptItem(it.name, rules);
      var note = '영수증 구매' + (date ? ' · ' + date : '');
      if (cls.target === 'fridge') {
        out.push({
          kind: 'fridge_item', tab: 'fridge', title: it.name,
          data: {
            name: it.name, zone: cls.zone || 'fridge', qty: it.qty,
            price: it.qty > 1 ? Math.round(it.amount / it.qty) : it.amount,
            expiry: '', note: note
          },
          _originSource: 'free_ocr', _receiptItem: true
        });
      } else if (cls.target === 'pantry') {
        out.push({
          kind: 'pantry_item', tab: 'pantry', title: it.name,
          data: { name: it.name, cat: cls.cat || 'food', qty: it.qty, minQty: 1, loc: '', note: note },
          _originSource: 'free_ocr', _receiptItem: true
        });
      } else {
        // 🧠 학습 규칙으로 다른 탭(약·영양제 · 반려동물 · 구독 · 자산 · 경조사 · 집 · 차량)에 배정
        var a = buildLearnedTabAction(it.name, cls.target, { amount: it.amount, qty: it.qty, cycleMonths: cls.cycleMonths, petKind: cls.petKind }, date, note);
        if (a) { a._receiptItem = true; out.push(a); }
      }
    });
    return out;
  }

  function matchWallet(textNorm, wallets, payName, people, textOrig) {
    if (!Array.isArray(wallets) || !wallets.length) return null;
    var hits = [];
    for (var i = 0; i < wallets.length; i++) {
      var w = wallets[i];
      if (!w || !w.name) continue;
      var wn = normKey(w.name);
      if (!wn) continue;
      var base = wn.replace(/(머니|카드|페이)$/, '');
      // '여수페이' → '여수'처럼 너무 짧아지는 기본어는 우연 매칭(여수점 등)이 잖아 쓰지 않는다
      if (base.length < 3) base = '';
      var hit = textNorm.indexOf(wn) >= 0;
      if (!hit && base && textNorm.indexOf(base) >= 0) hit = true;
      if (!hit && payName) {
        var pn = normKey(payName);
        if (pn && (wn.indexOf(pn) >= 0 || pn.indexOf(wn) >= 0 || (base && pn.indexOf(base) >= 0))) hit = true;
      }
      if (hit) hits.push({ name: String(w.name), owner: String(w.owner || '공동'), balance: Number(w.balance) || 0, wn: wn });
    }
    if (!hits.length) return null;
    // 본문에 구성원 이름이 있으면 그 이름 소유의 페이를 우선
    for (var j = 0; j < hits.length; j++) {
      var own = normKey(hits[j].owner);
      if (own && own.length >= 2 && textNorm.indexOf(own) >= 0) return hits[j];
    }
    // people 순서에 맞춰 우선 (기본: 첫 번째 사람)
    for (var k = 0; k < (people || []).length; k++) {
      var pn2 = normKey(people[k]);
      for (var h = 0; h < hits.length; h++) if (normKey(hits[h].owner) === pn2) return hits[h];
    }
    return hits[0];
  }

  function detectPayment(text, wallets, people) {
    var orig = normText(normalizeOcrNoise(text));
    var compact = normKey(orig);
    var payHit = null;
    for (var i = 0; i < PAY_PATTERNS.length; i++) {
      var p = PAY_PATTERNS[i];
      for (var j = 0; j < p.labels.length; j++) {
        var lb = p.labels[j];
        var idx = compact.indexOf(normKey(lb));
        if (idx >= 0 && (!payHit || lb.length > payHit.label.length)) {
          payHit = { key: p.key, method: p.method, label: lb, idx: idx };
        }
      }
    }
    // '스타벅스'는 가맹점일 수도 있으므로 카드 라벨('스타벅스 카드')만 인정
    if (payHit && payHit.key === '스타벅스 카드' && compact.indexOf(normKey('스타벅스카드')) < 0) payHit = null;

    var cardHit = '';
    for (var c = 0; c < CARD_NAMES.length; c++) {
      if (compact.indexOf(normKey(CARD_NAMES[c])) >= 0) { cardHit = CARD_NAMES[c]; break; }
    }
    var wallet = matchWallet(compact, wallets, payHit ? payHit.key : '', people, orig);
    var method = '';
    if (payHit) method = payHit.method;
    else if (wallet) method = /(여수페이|제로페이|지역화폐|온누리|사랑상품권)/.test(wallet.name) ? '지역화폐' : '간편결제(페이)';
    else if (/체크/.test(compact)) method = '체크카드';
    else if (/(계좌이체|송금|이체)/.test(compact) && !/자동이체/.test(compact)) method = '계좌이체';
    else if (/현금/.test(compact) && !/(현금영수증|신용|카드)/.test(compact)) method = '현금';
    else if (cardHit || /카드/.test(compact) || /승인/.test(compact)) method = cardHit && /체크/.test(cardHit) ? '체크카드' : '신용카드';
    return {
      method: method || '기타',
      payName: payHit ? payHit.key : (wallet ? wallet.name : ''),
      wallet: wallet,
      cardName: cardHit,
      detected: !!(payHit || wallet || cardHit || method)
    };
  }

  function detectWho(text, people) {
    var compact = normKey(text);
    var ppl = Array.isArray(people) && people.length ? people : [];
    for (var i = 0; i < ppl.length; i++) {
      var pn = normKey(ppl[i]);
      if (pn.length >= 2 && compact.indexOf(pn) >= 0) return String(ppl[i]);
    }
    return ppl[0] ? String(ppl[0]) : '사용자 1';
  }

  /* ------------------------------------------------------------
   * 1-c. 💸 할인·캐시백·포인트 차감 반영 — 실제 결제(차감) 금액 우선
   *   예) "결제금액 65,889원 · 프로모션 할인 6,588원" → 실결제 59,301원 (할인은 메모에 남김)
   *   · "실결제/최종결제/실제 결제/청구 금액" 이 명시되면 그 금액을 최우선
   * ------------------------------------------------------------ */
  var DISCOUNT_AMT_RE = /(프로모션\s*할인|즉시\s*할인|즉시할인|할인\s*금액|할인|캐시백|포인트\s*차감|포인트\s*사용|포인트\s*결제|포인트결제)\s*[:：]?\s*([0-9][0-9,]*)\s*(?:원|P|p|점)/g;
  var PAID_BASE_RE = /(결제\s*금액|승인\s*금액|사용\s*금액|구매\s*금액|총\s*결제\s*금액|총\s*금액|총액|합계|결제금액|승인금액)\s*[:：]?\s*([0-9][0-9,]*)\s*원/g;
  function discountAdjustedAmount(text) {
    var t = String(text || '');
    if (!t) return null;
    function collect(re) {
      var out = [], m; re.lastIndex = 0;
      while ((m = re.exec(t))) {
        var v = Number(String(m[2] || '').replace(/[^0-9]/g, '')) || 0;
        if (v > 0) out.push({ label: String(m[1] || ''), value: v, index: m.index, end: m.index + m[0].length });
      }
      return out;
    }
    // 1) 실결제/최종결제/카드결제/받을금액/청구 금액이 명시된 경우 — 이 금액이 최종 결제금액
    var ex = /(실제?\s*결제\s*(?:금액)?|최종\s*결제\s*(?:금액)?|실\s*결제\s*(?:금액)?|실결제금액|실결제|청구\s*금액|카드\s*결제\s*(?:금액)?|신용\s*카드\s*결제\s*(?:금액)?|받을\s*금액|받으실\s*금액)\s*[:：]?\s*([0-9][0-9,]*)\s*원/.exec(t);
    var discs = collect(DISCOUNT_AMT_RE);
    var bases = collect(PAID_BASE_RE);
    var discSum = discs.reduce(function (s, d) { return s + d.value; }, 0);
    if (ex) {
      var exVal = Number(String(ex[2] != null ? ex[2] : ex[1] || '').replace(/[^0-9]/g, '')) || 0;
      if (exVal > 0) return { amount: exVal, discount: discSum || 0, mode: 'explicit' };
    }
    if (discSum > 0) {
      // 2) 결제금액 등 총액 라벨이 있으면 총액 - 할인
      if (bases.length) {
        var base = basisPick(bases, discs);
        if (base && base > discSum) return { amount: base - discSum, discount: discSum, mode: 'base_minus_discount', base: base };
      }
      // 3) 라벨이 없으면 첫 할인 위치 앞에 있는 원 금액을 총액으로 본다
      var firstDisc = discs[0].index;
      var reAmt = /(?:₩|￦)?\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{4,})\s*원/g, m2, prev = null;
      while ((m2 = reAmt.exec(t))) {
        if (m2.index >= firstDisc) break;
        var v2 = Number(String(m2[1]).replace(/[^0-9]/g, '')) || 0;
        if (v2 >= 100) prev = { value: v2, index: m2.index, end: m2.index + m2[0].length };
      }
      if (prev && prev.value > discSum) return { amount: prev.value - discSum, discount: discSum, mode: 'first_minus_discount', base: prev.value };
    }
    return null;
  }
  function basisPick(bases, discs) {
    // 할인 라벨 바로 앞에 있는 금액을 우선, 없으면 첫 번째 결제금액
    for (var i = 0; i < bases.length; i++) {
      for (var j = 0; j < discs.length; j++) {
        if (bases[i].index < discs[j].index && (discs[j].index - bases[i].end) <= 24) return bases[i].value;
      }
    }
    return bases[0] ? bases[0].value : 0;
  }

  function parsePaymentText(text, opts) {
    opts = opts || {};
    var lines = splitLines(text);
    var today = opts.today || '';
    var amounts = extractAmounts(lines);
    var bestAmt = amounts.length ? amounts[0] : null;
    var amount = bestAmt ? bestAmt.value : 0;
    var amountScore = bestAmt ? bestAmt.score : 0;
    // 💸 프로모션 할인·즉시할인·캐시백·포인트 차감이 있으면 실제 결제(차감) 금액 우선
    var discAdj = discountAdjustedAmount(text);
    if (discAdj && discAdj.amount > 0) { amount = discAdj.amount; amountScore = 200; }
    var amountWeak = amountScore < 10;
    var dateInfo = extractDate(text, today);
    var merchant = refineMerchant(extractMerchant(lines), text);
    var pay = detectPayment(text, opts.wallets || [], opts.people || []);
    var who = detectWho(text, opts.people || []);
    return {
      amount: amount,
      amountRaw: bestAmt ? bestAmt.raw : '',
      amountScore: amountScore,
      amountWeak: amountWeak,
      discountInfo: discAdj || null,
      amountCandidates: amounts.slice(0, 5).map(function (a) { return { value: a.value, score: a.score }; }),
      merchant: merchant,
      date: dateInfo.ymd,
      hasDate: dateInfo.hasDate,
      method: pay.method,
      payName: pay.payName,
      cardName: pay.cardName,
      wallet: pay.wallet,
      paymentDetected: pay.detected,
      who: who,
      lines: lines
    };
  }

  /* ------------------------------------------------------------
   * 2. ai_rule_* 학습 규칙 읽기 · 적용
   * ------------------------------------------------------------ */
  function parseRuleObjects(rawRules) {
    // 🧠 공통 학습 규칙 모듈(ai-learning-rules.js)에 위임 — ai_rule_* + ai_learning_rules 모두 해석
    var _L = window.WooriAILearningRules;
    if (_L && typeof _L.parseRuleObjects === 'function') { try { return _L.parseRuleObjects(rawRules); } catch (e0) {} }
    var out = [];
    (rawRules || []).forEach(function (r, idx) {
      if (!r) return;
      var slug = String(r.slug || '');
      var value = String(r.value || '');
      var title = String(r.title || '');
      var field = String(r.field || '');
      var keyword = String(r.keyword || '');
      var result = String(r.result || '');
      // 1) 구조화된 규칙(무료 OCR이 학습해 저장한 것)
      if (field && keyword && result) {
        var ruleObj = { field: field, keyword: keyword, result: result, slug: slug, source: r.source || '' };
        if (Number(r.cycleMonths) > 0) ruleObj.cycleMonths = Math.max(1, Math.round(Number(r.cycleMonths)));
        if (r.petKind) ruleObj.petKind = String(r.petKind);
        out.push(ruleObj);
      }
      // 2) 예전 형식: slug '분류_<field>_<키워드>' + value의 "항상 ..."
      var m = /^분류_(category|method|who|fixed)_(.+)$/.exec(slug);
      if (m) {
        var kw = m[2].replace(/_/g, ' ').trim();
        var res = result;
        if (!res) {
          var vm = /항상\s*"([^"]+)"/.exec(value);
          if (!vm) vm = /→\s*"?([^"(\n]+)/.exec(title);
          if (vm) res = String(vm[1]).trim();
        }
        if (kw && res) {
          var dup = out.some(function (x) { return x.field === m[1] && normKey(x.keyword) === normKey(kw); });
          if (!dup) out.push({ field: m[1], keyword: kw, result: res, slug: slug, source: r.source || '' });
        }
      }
      // 3) 사용자가 직접 쓴 규칙: "가게 → 카테고리" / "가게는 카테고리" 패턴
      if (!field && value) {
        var mm = /^(.{2,30}?)\s*(?:→|->|은|는|:)\s*(.+)$/.exec(value);
        if (mm) {
          var kw2 = String(mm[1]).replace(/["']/g, '').trim();
          var res2 = String(mm[2]).replace(/["'.]/g, '').trim();
          if (kw2 && res2 && res2.length <= 12) out.push({ field: 'category', keyword: kw2, result: res2, slug: slug, source: r.source || 'manual' });
        }
      }
    });
    return out;
  }

  function findLearned(textNorm, merchantNorm, field, validOptions, parsedRules) {
    // 🧠 공통 학습 규칙 모듈(ai-learning-rules.js)에 위임 — 카테고리·결제수단·결제자 모두 같은 기준
    var _L = window.WooriAILearningRules;
    if (_L && typeof _L.findLearned === 'function') { try { return _L.findLearned(textNorm, merchantNorm, field, validOptions, parsedRules); } catch (e0) {} }
    var best = null;
    for (var i = 0; i < parsedRules.length; i++) {
      var r = parsedRules[i];
      if (r.field !== field) continue;
      var res = String(r.result || '').trim();
      if (!res) continue;
      if (validOptions && validOptions.length && validOptions.indexOf(res) < 0) continue;
      var kw = normKey(r.keyword);
      if (!kw || kw.length < 2) continue;
      var hitMerchant = !!(merchantNorm && (merchantNorm === kw || merchantNorm.indexOf(kw) >= 0 || kw.indexOf(merchantNorm) >= 0));
      var hitText = !!(textNorm && textNorm.indexOf(kw) >= 0);
      if (!hitMerchant && !hitText) continue;
      var score = kw.length + (hitMerchant ? 100 : 0) + (merchantNorm === kw ? 50 : 0);
      if (!best || score > best.score) best = { result: res, keyword: r.keyword, slug: r.slug, score: score, source: r.source };
    }
    return best;
  }

  function readRulesFromStorage() {
    // 🧠 공통 학습 규칙 모듈(ai-learning-rules.js)이 ai_rule_* 와 ai_learning_rules 를 함께 읽는다
    var _L = window.WooriAILearningRules;
    if (_L && typeof _L.readRawRules === 'function') { try { return _L.readRawRules(); } catch (e0) {} }
    var out = [];
    try {
      var LS = window.localStorage;
      if (!LS) return out;
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf(RULE_PREFIX) !== 0) continue;
        var raw = LS.getItem(k);
        if (!raw) continue;
        try {
          var obj = JSON.parse(raw);
          if (obj && typeof obj === 'object') {
            obj.slug = obj.slug || k.slice(RULE_PREFIX.length);
            out.push(obj);
          }
        } catch (e) {}
      }
    } catch (e) {}
    return out;
  }

  /* ------------------------------------------------------------
   * 3. 카테고리 분류 + 결과 만들기
   * ------------------------------------------------------------ */
  function merchantCoreNorm(merchant) {
    try {
      var L = window.WooriAILearningRules;
      if (L && typeof L.merchantCore === 'function') return L.merchantCore(merchant || '');
    } catch (e) {}
    return normKey(merchant || '');
  }

  function classifyCategory(text, merchant, parsedRules, validCategories) {
    var merchantNorm = normKey(merchant || '');
    var textNorm = normKey(text || '');
    var mAlt = merchantCoreNorm(merchant);
    var learned = findLearned(textNorm, merchantNorm, 'category', validCategories, parsedRules, mAlt);
    var hits = keywordHits((merchant || '') + '\n' + (text || ''));
    var bestCat = '', bestScore = 0;
    // 가맹점 이름에서 나온 키워드(예: "롯데마트"의 마트)에 가중치를 더해 매장 분류를 우선한다
    // 🏪 꼬리표(법인·지점명·결제대행 접두사)를 가맹점 핵심 상호로도 2차 매칭한다
    var mh = keywordHits(merchant || '');
    if (mAlt && mAlt !== merchantNorm) {
      var mh2 = keywordHits(mAlt);
      Object.keys(mh2.byCat).forEach(function (c) { mh.byCat[c] = (mh.byCat[c] || 0) + mh2.byCat[c]; });
    }
    var scores = {};
    Object.keys(hits.byCat).forEach(function (c) { scores[c] = hits.byCat[c]; });
    Object.keys(mh.byCat).forEach(function (c) { scores[c] = (scores[c] || 0) + mh.byCat[c] * 3; });
    Object.keys(scores).forEach(function (cat) {
      if (validCategories && validCategories.indexOf(cat) < 0) return;
      if (scores[cat] > bestScore) { bestScore = scores[cat]; bestCat = cat; }
    });
    if (learned) {
      return { category: learned.result, byRule: true, rule: learned, score: 0, keywords: hits.hits };
    }
    // 🤝 익명 공동 사전(선택 동의 · 로컬 캐시) — 내 학습 규칙 다음, 기본 키워드 사전보다 먼저
    try {
      var CD = window.WooriCommunityDict;
      if (CD && typeof CD.lookup === 'function') {
        var cdCat = CD.lookup(merchant || '');
        if (cdCat && (!validCategories || validCategories.indexOf(cdCat) >= 0)) {
          return { category: cdCat, byRule: true, rule: null, community: true, score: 0, keywords: hits.hits };
        }
      }
    } catch (eCd) {}
    return {
      category: bestCat || '기타',
      byRule: false,
      rule: null,
      score: bestScore,
      keywords: hits.hits
    };
  }

  function buildResult(text, note, context, opts) {
    context = context || {};
    opts = opts || {};
    var rawText = String(text == null ? '' : text);
    var noteTxt = String(note == null ? '' : note).trim();
    var combined = (rawText + '\n' + noteTxt).trim();
    var todayStr = context.today || '';
    if (!todayStr) {
      var d = new Date();
      todayStr = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }
    var validCategories = Array.isArray(context.categories) && context.categories.length ? context.categories : DEFAULT_CATEGORIES;
    var validMethods = Array.isArray(context.methods) && context.methods.length ? context.methods : DEFAULT_METHODS;
    var people = Array.isArray(context.people) && context.people.length ? context.people : ['사용자 1', '사용자 2'];
    var wallets = Array.isArray(context.wallets) ? context.wallets : [];
    var rawRules = opts.rules || readRulesFromStorage();
    var parsedRules = parseRuleObjects(rawRules);

    // 🚫 승인취소·결제취소·환불·-금액 문구는 새 지출로 자동 등록하지 않는다 (문자 붙여넣기·영수증 캡처 OCR)
    if (isCancelRefundText(combined)) {
      var parsedC = parsePaymentText(combined, { today: todayStr, people: people, wallets: wallets });
      return {
        ok: true, source: 'free_ocr', provider: 'FREE_OCR', cost: 0, cancel: true, cancelRefund: true,
        summary: '승인취소·환불 문구예요 — 새 지출로 기록하지 않았어요.' + (parsedC.merchant ? ' (' + parsedC.merchant + ')' : ''),
        confidence: 20, confidenceLevel: 'low', lowReason: 'cancel', needsAi: false,
        actions: [], questions: [], rules: [], sources: [],
        ocrText: rawText, note: noteTxt,
        parsed: {
          amount: parsedC.amount, merchant: parsedC.merchant, date: parsedC.date, hasDate: parsedC.hasDate,
          method: parsedC.method, payName: parsedC.payName, cardName: parsedC.cardName, wallet: parsedC.wallet,
          who: parsedC.who, category: '기타', categoryByRule: false, matchedRule: null, matchedMethodRule: null,
          keywords: [], lowReason: 'cancel', receiptItems: [], receiptItemCounts: { total: 0, fridge: 0, pantry: 0, other: 0 },
          cancel: true
        }
      };
    }

    var parsed = parsePaymentText(combined, { today: todayStr, people: people, wallets: wallets });
    var merchantNorm = normKey(parsed.merchant || '');
    var textNorm = normKey(combined);
    // 영수증 구매내역 → 냉장고·팬트리 품목 자동 추출 (OCR 본문만 사용)
    var receiptItems = extractReceiptItems(splitLines(rawText));
    // 🚫 일회성·즉석 소비·단발 소품(크리스마스 소품·포장지·아메리카노·치킨·양말 등)은 재고 자동 등록에서 제외 — 가계부 tx는 그대로 기록
    receiptItems = (receiptItems || []).filter(function (it) { return !isOneTimeItem(it.name); });
    var receiptCounts = { total: receiptItems.length, fridge: 0, pantry: 0, other: 0 };
    receiptItems.forEach(function (it) {
      var cl = classifyReceiptItem(it.name, parsedRules);
      it.target = cl.target; it.zone = cl.zone || ''; it.cat = cl.cat || ''; it.matchedKeyword = cl.keyword || ''; it.byRule = !!cl.byRule; it.cycleMonths = cl.cycleMonths || 0; it.petKind = cl.petKind || '';
      if (cl.target === 'fridge') receiptCounts.fridge++; else if (cl.target === 'pantry') receiptCounts.pantry++; else receiptCounts.other++;
    });

    // 분류: 학습 규칙 > 키워드 사전
    var merchantAltNorm = merchantCoreNorm(parsed.merchant);
    var cls = classifyCategory(combined, parsed.merchant, parsedRules, validCategories);
    var category = cls.category;
    // 결제 방식·결제자도 학습 규칙이 있으면 우선
    var learnedMethod = findLearned(textNorm, merchantNorm, 'method', validMethods, parsedRules, merchantAltNorm);
    var method = learnedMethod ? learnedMethod.result : parsed.method;
    var learnedWho = findLearned(textNorm, merchantNorm, 'who', people, parsedRules, merchantAltNorm);
    var who = learnedWho ? learnedWho.result : parsed.who;
    if (validMethods.indexOf(method) < 0) method = '기타';
    // 🧠 고정비 여부 학습 규칙(사용자가 "고정비로 기억해" 등으로 지정) — 있으면 tx.fixed 에 반영
    var learnedFixed = findLearned(textNorm, merchantNorm, 'fixed', ['0', '1'], parsedRules, merchantAltNorm);
    var fixedFlag = !!(learnedFixed && String(learnedFixed.result) === '1');

    // 신뢰도 (0~99)
    var ocrConf = (typeof opts.ocrConfidence === 'number' && opts.ocrConfidence > 0) ? opts.ocrConfidence : null;
    var conf = 0;
    if (parsed.amount > 0) conf += 30;
    if (parsed.merchant) conf += 25;
    if (parsed.hasDate) conf += 10;
    if (parsed.paymentDetected) conf += 10;
    if (cls.byRule) conf += 20;
    else if (cls.score > 0) conf += 15;
    if (ocrConf != null) conf += Math.round(Math.max(0, Math.min(100, ocrConf)) * 0.2);
    else conf += 5;
    if (parsed.amountWeak) conf -= 15;
    var categoryKnown = cls.byRule || cls.score > 0;
    if (!categoryKnown) conf = Math.min(conf, 58);
    if (!parsed.amount || !parsed.merchant) conf = Math.min(conf, 40);
    conf = Math.max(0, Math.min(99, Math.round(conf)));
    var level = (parsed.amount > 0 && parsed.merchant && categoryKnown && conf >= 65) ? 'high' : 'low';

    var actions = [];
    if (parsed.amount > 0 && parsed.merchant) {
      var noteParts = ['무료 OCR (0원)'];
      if (parsed.payName) noteParts.push(parsed.payName);
      else if (parsed.cardName) noteParts.push(parsed.cardName);
      else noteParts.push(method);
      if (parsed.discountInfo && parsed.discountInfo.discount > 0) noteParts.push('할인 ' + Number(parsed.discountInfo.discount).toLocaleString('ko-KR') + '원' + (parsed.discountInfo.base ? ' (총 ' + Number(parsed.discountInfo.base).toLocaleString('ko-KR') + '원)' : ''));
      var txNote = noteParts.join(' · ');
      actions.push({
        kind: 'tx', tab: 'ledger', title: parsed.merchant,
        data: {
          date: parsed.date || todayStr,
          type: '지출', fixed: fixedFlag,
          category: category,
          method: method,
          title: parsed.merchant,
          amount: parsed.amount,
          who: who,
          note: txNote
        },
        _originSource: 'free_ocr'
      });
      if (parsed.wallet) {
        actions.push({
          kind: 'wallet_use', tab: 'ledger', title: parsed.wallet.name + ' 차감',
          data: {
            walletName: parsed.wallet.name,
            owner: parsed.wallet.owner || who,
            amount: parsed.amount,
            note: parsed.merchant + ' 결제'
          },
          _originSource: 'free_ocr'
        });
      }
    }
    // 영수증 구매내역 품목 → 냉장고·팬트리(또는 학습된 다른 탭) 항목 N건 추가
    var itemActions = buildReceiptItemActions(receiptItems, parsed.date || todayStr, parsedRules);
    for (var ia = 0; ia < itemActions.length; ia++) actions.push(itemActions[ia]);
    // 🧠 로컬 파서: 글 안에 AI가 학습한 다른 탭 품목 키워드가 있으면 그 탭 항목도 함께 제안
    //    (예: "비타민D 12,000원" → 💊 약·영양제) — 저장 전 미리보기에서 사용자가 확인·수정한다
    try {
      var learnedLineActs = buildLearnedTextTabActions(combined, parsed, parsed.date || todayStr, parsedRules, actions);
      for (var la = 0; la < learnedLineActs.length; la++) actions.push(learnedLineActs[la]);
    } catch (eLt) {}

    var summary;
    if (level === 'high') {
      summary = '무료 OCR로 읽었어요: ' + parsed.merchant + ' · ' + parsed.amount.toLocaleString('ko-KR') + '원 · ' + category +
        (parsed.payName ? ' · ' + parsed.payName : (parsed.cardName ? ' · ' + parsed.cardName : ''));
      if (receiptCounts.total) summary += ' · 구매품목 ' + receiptCounts.total + '개 (냉장고 ' + receiptCounts.fridge + ' · 팬트리 ' + receiptCounts.pantry + ')';
    } else {
      var bits = [];
      if (parsed.amount > 0) bits.push('금액 ' + parsed.amount.toLocaleString('ko-KR') + '원');
      if (parsed.merchant) bits.push('가맹점 ' + parsed.merchant);
      if (parsed.date) bits.push('날짜 ' + parsed.date);
      if (bits.length && parsed.amount > 0 && parsed.merchant) summary = '무료 OCR로 읽었지만 분류가 확실하지 않아요: ' + bits.join(' · ');
      else if (bits.length) summary = '무료 OCR이 일부만 읽었어요: ' + bits.join(' · ');
      else if (receiptCounts.total) summary = '무료 OCR로 구매품목 ' + receiptCounts.total + '개를 읽었어요.';
      else summary = '사진에서 결제 정보를 찾지 못했어요.';
      if (receiptCounts.total) summary += ' · 구매품목 ' + receiptCounts.total + '개 (냉장고 ' + receiptCounts.fridge + ' · 팬트리 ' + receiptCounts.pantry + ')';
    }

    // ⚡ 신뢰도 기반 AI 전환 사유 — 글자는 읽었지만 분류·위치가 애매한 경우를 구분한다.
    var meaningfulWords = (String(rawText || '').match(/[가-힣]{2,}|[a-zA-Z]{3,}/g) || []).length;
    var anyItemMatched = false;
    for (var ii = 0; ii < receiptItems.length; ii++) if (receiptItems[ii].matchedKeyword) { anyItemMatched = true; break; }
    var noClassHit = !categoryKnown && !anyItemMatched;
    var lowReason = '';
    if (level !== 'high') {
      // 글자다운 낱말이 하나도 없고 금액·가맹점·품목도 못 잡으면 '글자를 못 읽음(실물 사진)'으로 본다.
      if (meaningfulWords === 0 && !parsed.amount && !parsed.merchant && !receiptItems.length) lowReason = 'no_text';
      else if (noClassHit) lowReason = 'unmatched';
      else lowReason = 'structure';
    }
    var needsAi = !!lowReason && lowReason !== 'no_text';

    return {
      ok: true,
      source: 'free_ocr',
      provider: 'FREE_OCR',
      cost: 0,
      summary: summary,
      confidence: conf,
      confidenceLevel: level,
      lowReason: lowReason,
      needsAi: needsAi,
      actions: actions,
      questions: [],
      rules: [],
      sources: [],
      ocrText: rawText,
      note: noteTxt,
      parsed: {
        amount: parsed.amount,
        merchant: parsed.merchant,
        date: parsed.date,
        hasDate: parsed.hasDate,
        method: method,
        payName: parsed.payName,
        cardName: parsed.cardName,
        wallet: parsed.wallet,
        who: who,
        category: category,
        categoryByRule: cls.byRule,
        matchedRule: cls.rule,
        matchedMethodRule: learnedMethod || null,
        keywords: cls.keywords || [],
        lowReason: lowReason,
        receiptItems: receiptItems,
        receiptItemCounts: receiptCounts
      }
    };
  }

  /* ------------------------------------------------------------
   * 4. 온디바이스 OCR 실행 (tesseract.js, www/tesseract 번들)
   * ------------------------------------------------------------ */
  var activeWorker = null;

  function baseUrl() {
    try { return new URL(TESS_BASE, document.baseURI).href; } catch (e) { return TESS_BASE; }
  }

  function terminate() {
    if (activeWorker) {
      try { activeWorker.terminate(); } catch (e) {}
      activeWorker = null;
    }
  }

  /* OCR 전처리: 긴 영수증·주문 상세처럼 글자가 작은 캡처는 Lanczos3로 확대하고,
   * 그레이스케일 + 자동 대비 보정(1~99% 구간 0~255)을 적용해 tesseract가 놓치지 않게 한다.
   * canvas 기본 스무딩은 흐려져 글자가 끊기므로 Lanczos를 직접 계산한다. */
  function lanczos3(x) {
    if (x < 0) x = -x;
    if (x < 1e-6) return 1;
    if (x >= 3) return 0;
    var px = Math.PI * x;
    return (Math.sin(px) / px) * (Math.sin(px / 3) / (px / 3));
  }
  function buildLanczosTaps(srcLen, dstLen) {
    var ratio = dstLen / srcLen;
    var filterScale = ratio > 1 ? 1 : 1 / ratio;
    var support = 3 * filterScale;
    var taps = [];
    for (var i = 0; i < dstLen; i++) {
      var center = (i + 0.5) / ratio - 0.5;
      var left = Math.max(0, Math.ceil(center - support));
      var right = Math.min(srcLen - 1, Math.floor(center + support));
      var w = [], sum = 0;
      for (var j = left; j <= right; j++) {
        var wt = lanczos3((j - center) / filterScale);
        w.push([j, wt]); sum += wt;
      }
      if (!sum) { w = [[Math.min(srcLen - 1, Math.max(0, Math.round(center))), 1]]; sum = 1; }
      for (var k = 0; k < w.length; k++) w[k][1] /= sum;
      taps.push(w);
    }
    return taps;
  }
  function resampleLanczos(src, w0, h0, W, H) {
    var xt = buildLanczosTaps(w0, W);
    var yt = buildLanczosTaps(h0, H);
    var tmp = new Float32Array(W * h0);
    var x, y, i, k, t, acc, row;
    for (y = 0; y < h0; y++) {
      var srow = y * w0;
      var drow = y * W;
      for (x = 0; x < W; x++) {
        var wt = xt[x]; acc = 0;
        for (k = 0; k < wt.length; k++) acc += src[srow + wt[k][0]] * wt[k][1];
        tmp[drow + x] = acc;
      }
    }
    var out = new Float32Array(W * H);
    for (y = 0; y < H; y++) {
      var yw = yt[y];
      var orow = y * W;
      for (x = 0; x < W; x++) {
        acc = 0;
        for (k = 0; k < yw.length; k++) acc += tmp[yw[k][0] * W + x] * yw[k][1];
        out[orow + x] = acc;
      }
    }
    return out;
  }

  /* 이미지 → OCR용 2가지 변형: gray(자동 대비 보정) 와 bin(Otsu 이진화).
   * 스캔·캡처 영수증은 gray가 잘 읽히고, 깔끔한 앱 스크린샷은 bin이 잘 읽히는 경우가 있어
   * recognizeAndBuild가 첫 결과가 불충분할 때만 bin으로 한 번 더 읽는다. */
  function otsuThreshold(hist, n) {
    var sum = 0, v;
    for (v = 0; v < 256; v++) sum += v * hist[v];
    var sumB = 0, wB = 0, maxVar = 0, thr = 128;
    for (v = 0; v < 256; v++) {
      wB += hist[v];
      if (!wB) continue;
      var wF = n - wB;
      if (!wF) break;
      sumB += v * hist[v];
      var mB = sumB / wB;
      var mF = (sum - sumB) / wF;
      var between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) { maxVar = between; thr = v; }
    }
    return thr;
  }

  var prepCache = { key: null, promise: null };

  function preprocessForOcr(dataUrl) {
    if (prepCache.key === dataUrl && prepCache.promise) return prepCache.promise;
    var pr = new Promise(function (resolve) {
      var fallback = { gray: dataUrl, bin: null };
      try {
        if (typeof document === 'undefined' || typeof Image === 'undefined') { resolve(fallback); return; }
        var img = new Image();
        img.onerror = function () { resolve(fallback); };
        img.onload = function () {
          try {
            var w0 = img.naturalWidth || img.width || 0;
            var h0 = img.naturalHeight || img.height || 0;
            if (!w0 || !h0) { resolve(fallback); return; }
            var ratio = h0 / w0;
            var scale = 1;
            var maxSide = Math.max(w0, h0);
            // 큰 카메라 사진은 너무 무겁지 않게 줄이고, 폭 1000px 미만의 긴 영수증·주문 캡처는 1500px 폭까지 확대
            if (maxSide > 2800) scale = 2800 / maxSide;
            else if (w0 < 1000 && ratio >= 1.9) scale = Math.max(1, Math.min(3.2, 1500 / w0));
            // 픽셀 수 상한(약 10MP) — 메모리 보호
            var px = w0 * h0 * scale * scale;
            if (px > 10000000) scale = Math.sqrt(10000000 / (w0 * h0));
            var W = Math.max(1, Math.round(w0 * scale));
            var H = Math.max(1, Math.round(h0 * scale));
            var sc = document.createElement('canvas');
            sc.width = w0; sc.height = h0;
            var sctx = sc.getContext('2d');
            if (!sctx) { resolve(fallback); return; }
            sctx.fillStyle = '#ffffff'; sctx.fillRect(0, 0, w0, h0);
            sctx.drawImage(img, 0, 0, w0, h0);
            var sd = sctx.getImageData(0, 0, w0, h0).data;
            var n0 = w0 * h0;
            var lum0 = new Float32Array(n0);
            for (var i = 0, p = 0; i < sd.length; i += 4, p++) {
              lum0[p] = (sd[i] * 299 + sd[i + 1] * 587 + sd[i + 2] * 114) / 1000;
            }
            var lum = (W === w0 && H === h0) ? lum0 : resampleLanczos(lum0, w0, h0, W, H);
            var n = W * H;
            var hist = new Uint32Array(256);
            var v, q;
            for (q = 0; q < n; q++) {
              v = lum[q] < 0 ? 0 : (lum[q] > 255 ? 255 : lum[q] | 0);
              hist[v]++;
            }
            var loCut = Math.floor(n * 0.01), hiCut = Math.floor(n * 0.99);
            var acc = 0, lo = 0, hi = 255;
            for (v = 0; v < 256; v++) { acc += hist[v]; if (acc >= loCut) { lo = v; break; } }
            acc = 0;
            for (v = 0; v < 256; v++) { acc += hist[v]; if (acc >= hiCut) { hi = v; break; } }
            if (hi - lo < 24) { lo = 0; hi = 255; }
            var range = Math.max(1, hi - lo);
            var canvas = document.createElement('canvas');
            canvas.width = W; canvas.height = H;
            var ctx = canvas.getContext('2d');
            if (!ctx) { resolve(fallback); return; }
            var id = ctx.createImageData(W, H);
            var d = id.data;
            var hist2 = new Uint32Array(256);
            var vals = new Uint8Array(n);
            for (q = 0, p = 0; q < n; q++, p += 4) {
              var val = (lum[q] - lo) * 255 / range;
              if (val < 0) val = 0; else if (val > 255) val = 255;
              d[p] = val; d[p + 1] = val; d[p + 2] = val; d[p + 3] = 255;
              var iv = val | 0;
              vals[q] = iv; hist2[iv]++;
            }
            ctx.putImageData(id, 0, 0);
            var grayUrl = canvas.toDataURL('image/png');
            if (!grayUrl || grayUrl.indexOf('data:image/') !== 0) grayUrl = dataUrl;
            // Otsu 이진화 변형 (자동 대비 보정본 분포 기준)
            var binUrl = null;
            var thr = otsuThreshold(hist2, n);
            for (q = 0, p = 0; q < n; q++, p += 4) {
              var bv = vals[q] > thr ? 255 : 0;
              d[p] = bv; d[p + 1] = bv; d[p + 2] = bv; d[p + 3] = 255;
            }
            ctx.putImageData(id, 0, 0);
            binUrl = canvas.toDataURL('image/png');
            if (!binUrl || binUrl.indexOf('data:image/') !== 0) binUrl = null;
            resolve({ gray: grayUrl, bin: binUrl, threshold: thr });
          } catch (e1) { resolve(fallback); }
        };
        img.src = dataUrl;
      } catch (e2) { resolve(fallback); }
    });
    prepCache.key = dataUrl;
    prepCache.promise = pr;
    return pr;
  }

  var activeProgress = null;
  function recognizePrepared(preparedUrl, onProgress) {
    if (!window.Tesseract || typeof window.Tesseract.createWorker !== 'function') {
      return Promise.reject(new Error('무료 OCR 엔진(tesseract.js)이 로드되지 않았어요.'));
    }
    var base = baseUrl();
    var progress = typeof onProgress === 'function' ? onProgress : function () {};
    return window.Tesseract.createWorker(['kor', 'eng'], 1, {
      workerPath: base + 'worker.min.js',
      corePath: base + 'tesseract-core-simd-lstm.wasm.js',
      langPath: base + 'lang',
      // 모델은 비압축 .traineddata로 번들한다(안드로이드 AAPT가 .gz 자산을 자동 해제해 .gz 이름을 없애므로).
      gzip: false,
      logger: function (m) {
        if (!m) return;
        if (m.status === 'recognizing text') progress({ status: 'recognizing text', progress: Number(m.progress) || 0 });
        else if (m.status === 'loading language traineddata') progress({ status: 'loading language traineddata', progress: Number(m.progress) || 0 });
        else if (m.status === 'initializing api') progress({ status: 'initializing api', progress: Number(m.progress) || 0 });
      }
    }).then(function (worker) {
      activeWorker = worker;
      return worker.recognize(preparedUrl).then(function (r) {
        var text = r && r.data ? String(r.data.text || '') : '';
        var confidence = r && r.data ? Number(r.data.confidence) || 0 : 0;
        terminate();
        return { text: text, confidence: confidence, lines: splitLines(text) };
      }, function (err) {
        terminate();
        throw err;
      });
    }, function (err) {
      terminate();
      throw err;
    });
  }

  function recognize(dataUrl, onProgress, variant) {
    return preprocessForOcr(dataUrl).then(function (prep) {
      var url = (variant === 'bin' && prep && prep.bin) ? prep.bin : (prep && prep.gray) || dataUrl;
      return recognizePrepared(url, onProgress);
    });
  }

  /* 첫 OCR 결과가 부족하면(품목 이름이 깨졌거나 품목을 못 잡았거나 신뢰도 낮음) 이진화본으로 한 번 더 읽는다 */
  function needsSecondPass(res) {
    if (!res || !res.ok) return true;
    var p = res.parsed || {};
    var items = p.receiptItems || [];
    if (items.length) {
      for (var i = 0; i < items.length; i++) if (!items[i].matchedKeyword) return true;
    } else {
      var t = String(res.ocrText || '');
      if (/(수량\s*[:：]|구매\s*내역|주문\s*상품|1개당)/.test(t)) return true;
    }
    if (res.confidenceLevel !== 'high') return true;
    return false;
  }

  function qualityScore(res) {
    if (!res || !res.ok) return -1;
    var p = res.parsed || {};
    var sc = 0;
    if (p.amount > 0) sc += 10;
    if (p.merchant) sc += 5;
    if (p.hasDate) sc += 5;
    if (p.method && p.method !== '기타') sc += 5;
    var items = p.receiptItems || [];
    for (var i = 0; i < items.length; i++) {
      sc += 2;
      if (items[i].matchedKeyword) sc += 3;
    }
    if (res.confidenceLevel === 'high') sc += 5;
    return sc;
  }

  function recognizeAndBuild(dataUrl, note, context, opts, onProgress) {
    opts = opts || {};
    return recognize(dataUrl, onProgress, 'gray').then(function (ocr1) {
      var res1 = buildResult(ocr1.text, note, context, { ocrConfidence: ocr1.confidence, rules: opts.rules });
      if (!needsSecondPass(res1)) return { result: res1, confidence: ocr1.confidence, pass: 1 };
      return preprocessForOcr(dataUrl).then(function (prep) {
        if (!prep || !prep.bin) return { result: res1, confidence: ocr1.confidence, pass: 1 };
        if (typeof onProgress === 'function') { try { onProgress({ status: 'second pass', progress: 0 }); } catch (e0) {} }
        return recognizePrepared(prep.bin, onProgress).then(function (ocr2) {
          var res2 = buildResult(ocr2.text, note, context, { ocrConfidence: ocr2.confidence, rules: opts.rules });
          if (qualityScore(res2) > qualityScore(res1)) return { result: res2, confidence: ocr2.confidence, pass: 2 };
          return { result: res1, confidence: ocr1.confidence, pass: 1 };
        }, function () {
          return { result: res1, confidence: ocr1.confidence, pass: 1 };
        });
      });
    });
  }

  window.WooriFreeOCR = {
    version: '1.1.0',
    recognize: recognize,
    recognizeAndBuild: recognizeAndBuild,
    terminate: terminate,
    parsePaymentText: parsePaymentText,
    discountAdjustedAmount: discountAdjustedAmount,
    parseRuleObjects: parseRuleObjects,
    findLearned: findLearned,
    findLearnedTabRule: findLearnedTabRule,
    buildLearnedTabAction: buildLearnedTabAction,
    classifyReceiptItem: classifyReceiptItem,
    buildReceiptItemActions: buildReceiptItemActions,
    isOneTimeItem: isOneTimeItem,
    classifyCategory: classifyCategory,
    readRulesFromStorage: readRulesFromStorage,
    buildResult: buildResult,
    addMonthsIso: addMonthsIso,
    DEFAULT_PET_VACCINE_RULES: DEFAULT_PET_VACCINE_RULES,
    keywordHits: keywordHits,
    _internals: {
      extractAmounts: extractAmounts,
      extractDate: extractDate,
      extractMerchant: extractMerchant,
      refineMerchant: refineMerchant,
      detectPayment: detectPayment,
      detectWho: detectWho,
      extractReceiptItems: extractReceiptItems,
      cleanItemName: cleanItemName,
      classifyReceiptItem: classifyReceiptItem,
      isOneTimeItem: isOneTimeItem,
      preprocessForOcr: preprocessForOcr,
      otsuThreshold: otsuThreshold,
      needsSecondPass: needsSecondPass,
      qualityScore: qualityScore,
      splitLines: splitLines,
      normKey: normKey,
      CATEGORY_KEYWORDS: CATEGORY_KEYWORDS,
      PAY_PATTERNS: PAY_PATTERNS,
      DEFAULT_CATEGORIES: DEFAULT_CATEGORIES,
      DEFAULT_METHODS: DEFAULT_METHODS
    }
  };
})();
