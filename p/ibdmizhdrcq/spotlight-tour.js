/* ============================================================
 * 포켓집사 — 🔦 스포트라이트 가이드 투어 (가계부 4단계 + 모든 상단 탭 첫 방문 1회)
 * ------------------------------------------------------------
 * - 첫 실행 예산 온보딩에서 [이 예산으로 포켓집사 시작하기]를 누른 직후
 *   메인 가계부 화면이 열리면 4단계 투어가 딱 1번만 자동 시작한다.
 *   (`pocketjipsa_spotlight_tour_done_v1`)
 * - 온보딩으로 새로 시작한 사용자(`pocketjipsa_tab_tour_eligible` = 1)는
 *   다른 상단 탭을 처음 열었을 때도 그 탭의 1~2단계 스포트라이트 투어를
 *   탭마다 딱 1번 본다. (`pocketjipsa_tab_tour_done_v1` — 탭별 기록)
 *   이미 데이터가 있는 기존 사용자는 자동 팝업으로 방해하지 않는다.
 * - 각 탭의 [❓ 사용법] 버튼(가계부는 히어로 상단, 나머지 탭은 히어로 제목 옆)을
 *   누르면 지금 활성화된 탭의 투어를 1단계부터 다시 본다.
 * - 어두운 백드롭 위에서 실제 DOM 요소 위치만 둥근 라운드로 밝게 비추고
 *   (패딩 6px · 흰색 글로우), 툴팁 카드는 대상이 화면 상단 절반이면 아래,
 *   하단 절반이면 위에 자동 배치하며 좌우 16px 여백을 지킨다.
 * - 안드로이드 뒤로가기(window.__pocketButlerBack) → 투어만 닫고 완료 처리.
 * ============================================================ */
(function () {
  'use strict';

  var DONE_KEY = 'pocketjipsa_spotlight_tour_done_v1';
  var TAB_DONE_KEY = 'pocketjipsa_tab_tour_done_v1';
  var ELIGIBLE_KEY = 'pocketjipsa_tab_tour_eligible';
  var BACKDROP_ID = 'spotlightTourBackdrop';
  var STYLE_ID = 'spotlightTourStyle';
  var PAD = 6;      // 강조 대상 둘레 패딩(px)
  var EDGE = 16;    // 툴팁 좌우/상하 최소 여백(px)

  /* ---------------- 가계부 4단계 투어 ---------------- */
  var MAIN_STEPS = [
    {
      key: 'ai',
      targets: ['#openAiHeroBtn'],
      // 가계부 히어로의 [📸 AI 자동입력] 버튼(상단 탭에서는 AI 자동입력 버튼을 뺐다 · 2026-12-26)
      fallback: ['#hubLedger .hero .add-btn', '#hubNav .hub-tab.active', '#hubNav'],
      title: '📸 사진·캡처로 한 번에 입력',
      body: '👆 히어로의 <b>📸 AI 자동입력</b>·<b>📷 영수증</b> 버튼을 터치해 보세요. 결제 캡처는 AI 비용 0원 무제한! 실물 사진과 영수증은 냉장고·팬트리까지 알아서 채워 줘요. 📷 영수증(무료 OCR)은 금액·날짜·가게명만 빠르게 가계부에, 📸 AI 자동입력은 장보기·결제 캡처 1장으로 가계부 + 🧊 냉장·식재료(보관 위치 지정) + 📦 팬트리까지 동시 연동해요. 직접 치기 번거울 때는 <b>🎤 말 한 마디</b>로도 1초 기록돼요!'
    },
    {
      key: 'notif',
      targets: ['#openNotificationLedgerBtn'],
      fallback: ['.hero'],
      title: '💬 카톡·문자 공유·붙여넣기로 1초 기입!',
      body: '카드 문자·카톡·페이 결제 알림을 [공유] → 포켓집사로 보내거나 붙여넣기만 하면 가계부에 자동으로 기록돼요. 결제는 지출, 가족 이체는 예산 제외 \'이체\'로 자동 구분!'
    },
    {
      key: 'search_tags',
      targets: ['#ledgerSearchBox'],
      fallback: ['#ledgerSearchInput', '#txGroups', '#hubLedger .hero'],
      scrollTarget: '#ledgerSearchBox',
      title: '🔎 검색 · #태그로 한 번에 찾기',
      body: '👆 가계부 목록 위 <b>돋보기 검색창</b>에 가게명·금액·#태그를 치면 전체 기간에서 바로 찾아요. <b>[필터]</b>로 기간·카테고리·금액 범위를 좁히고, <b>🏷️ 태그 칩</b>을 누르면 그 태그의 전체 합계와 내역만 모아 볼 수 있어요. 지출을 저장할 때 #제주여행 처럼 태그를 붙이면 🧠 학습 규칙으로 다음 0원 OCR·한 줄 입력에도 자동으로 붙어요!'
    },
    {
      key: 'donut',
      targets: ['#catList .dn-chart'],
      fallback: ['#catList', '#hubLedger .hero'],
      scrollTarget: '#catList',
      title: '🍩 60종 지출 카테고리 — 도넛 조각을 누르면 세부 막대!',
      body: '👆 도넛에는 지출을 큰 <b>대분류 12개</b>로 묶어서 보여 줘요. <b>대분류 도넛 조각을 터치</b>하면 그 바로 아래에 중분류 <b>가로 막대</b>와 가게별·날짜별 내역이 펼쳐지고, <b>중분류 막대를 터치</b>하면 그 내역만 필터돼요. 지출 카테고리는 <b>60종</b>(식비·외식 / 주거·생활 / 통신·구독 / 차량·교통 / 쇼핑·뷰티 / 의료·건강 / 보험·금융 / 여가·여행 / 교육·자기계발 / 반려동물 / 경조사·모임 / 업무·기타)이에요.'
    },
    {
      key: 'trend_compare',
      targets: ['#momCompareBadge', '#spendTrendCard'],
      fallback: ['#spendTrendCard', '#hubLedger .hero'],
      scrollTarget: '#spendTrendCard',
      title: '📈 지난달 비교 · 📊 6개월 추이와 요일 패턴',
      body: '요약 카드의 <b>📈 비교 배지</b>로 <b>“지난달 이맘때(1일~오늘)보다 OO원 덜/더 썼어요”</b>를 한눈에 보고, 아래 <b>📊 소비 추이</b> 카드에서 최근 6개월 막대그래프와 <b>“금·토요일에 지출의 OO%가 집중됐어요”</b> 요일 패턴을 확인해요. 막대를 누르면 그 달 가계부로 이동해요!'
    },
    {
      key: 'nav',
      // ① 상단 탭 바(#hubNav) + ② 그 아래 첫 번째 가계부 카드(월간 달력)를 2곳 동시에 하이라이트
      targets: ['#hubNav', '#hubLedger .cal-card'],
      fallback: ['#hubNav .hub-tab.active', '#hubLedger .cal-card'],
      scrollTarget: '#hubNav',
      title: '👆 탭·카드 터치 · 길게 눌러 순서 바꾸기 · ⚙️ 메뉴 편집',
      body: '👆 <b>각 카드·내역을 터치하거나 ✏️를 누르면 어느 항목이든 추가·수정·삭제</b>할 수 있어요. 달력 날짜나 접기/펼치기를 터치하면 그 날짜의 기록만 깔끔하게 펼쳐져요. 상단 탭을 <b>길게 누르거나 ⚙️ 메뉴 편집</b>으로 순서·이름·숨김을 바꾸고, 탭을 빠르게 두 번 탭하면 이름을 바로 바꿔요.'
    },
    {
      key: 'share',
      // ① 상단 헤더의 [🏠 공유] 배지 + ② 예산 사용률에 따라 표정이 바뀌는 고양이 집사 배지
      targets: ['#houseSyncPill', '#heroCatBadge'],
      scrollTarget: '#heroCatBadge',
      fallback: ['#heroCatBadge', '#hubLedger .hero'],
      title: '🏠 가족·부부와 함께 쓰기',
      body: '상단 🏠 공유 버튼의 코드 하나로 가족·부부가 실시간으로 함께 쓰고, 예산 사용률에 따라 집사 표정도 변해요!'
    },
    {
      key: 'voice',
      // 🎤 마이크 버튼(.vi-btn)이 보이는 화면이면 그 버튼을, 가계부 첫 화면에는 입력칸이 없어 상단 바로 폴백
      targets: ['.vi-btn'],
      fallback: ['#hubLedger .hero-top', '#heroCatBadge', '#hubNav .hub-tab.active'],
      title: '🎙️ 자체 음성 입력 — 큰 자막 + 파형으로 받아 적어요!',
      body: '👆 입력칸 옆 <b>🎤</b>을 누르면 구글 팝업 대신 <b>포켓집사만의 음성 창</b>이 떠요. 말하는 동안 <b>큰 실시간 자막 + 파형</b>이 보이고, 칸별 예시 문구는 가려지지 않고 그대로 보여요. 말이 끝나면 잠시 기다려 주면 받아 적고, <b>[🔄 다시 말하기]</b>로 바로 다시 말할 수 있어요. <b>🎙️✨ 말로 자동 기록</b>에서는 “위에 뜨는 알림 바 꺼 줘”, “비밀번호 걸어 줘”, “냉장고 보여 줘”처럼 <b>말로 앱 기능·화면 이동도 실행</b>돼요!' 
    },
    {
      key: 'settings_backup',
      targets: ['#editHubNamesBtn'],
      fallback: ['#hubNav'],
      scrollTarget: '#hubNav',
      title: '⚙️ 메뉴 편집(설정) — 백업·CSV·앱 잠금',
      body: '👆 <b>⚙️ 메뉴 편집(설정)</b>을 열면 <b>💾 JSON 백업·📥 복원 · 📄 가계부 CSV(엑셀) · 🔒 앱 잠금(4자리 PIN·지문 + 🔑 비상 복구 질문)</b>이 한 곳에 있어요. 🔁 할부·🏷️ #태그·🧾 영수증 사진은 <b>+ 지출 추가</b>와 내역 상세에서 바로 다뤄요.'
    }
  ];
  // 📱 스토어판(일반 부부·가족) 사용법 — 아이폰 공용 PWA 연결 안내 (전용판 personal 에서는 숨김)
  try {
    var __cfg = window.APP_CONFIG || {};
    var __storeEdition = !(__cfg.EDITION === 'personal' || __cfg.AI_UNLIMITED === true);
    if (__storeEdition) {
      MAIN_STEPS.push({
        key: 'iphone_pwa',
        targets: ['#houseSyncPill'],
        fallback: ['#heroCatBadge', '#hubLedger .hero'],
        title: '📱 아이폰·다른 폰에서도 함께 쓰기',
        body: '아이폰 <b>사파리</b>에서 <b>wonjunjo90-crypto.github.io/pocketjipsa-privacy/p/pocketjipsa/</b> 를 열고 <b>공유 → 홈 화면에 추가</b>를 누르면 앱처럼 써요. 같은 <b>초대 코드 6자리</b>를 입력하면 이 앱과 실시간으로 함께 써요!'
      });
    }
  } catch (e) {}

  /* ---------------- 상단 탭별 첫 방문 1회 투어 ---------------- */
  var TAB_TOURS = {
    ledger: { name: '📒 가계부', view: 'hubLedger', steps: MAIN_STEPS },
    fridge: {
      name: '🧊 냉장·식재료', view: 'hubFridge',
      steps: [
        { targets: ['#hubFridge .hub-hero'], title: '🧊 냉장·식재료',
          body: '유통기한이 가까운 재료부터 알려 주고, 임박 재료로 만들 수 있는 레시피도 추천해 줘요! 실수로 <b>먹음</b>·<b>버림</b>을 눌러도 아래 <b>버려진 재료</b>에서 언제든 <b>복구</b>할 수 있어요.' },
        { targets: ['#fridgeTypeChips'], fallback: ['#fridgeZoneMapCard'], title: '🗺️ 우리집 냉장·식재료 구역 맵',
          body: '4도어 / 양문형 / 2도어 (위아래) / 1도어 미니(원룸) 중 우리 집 냉장고 형태를 고르고, + 김치냉장고 칸도 켤 수 있어요. 2도어는 🔄 상·하 전환으로 위·아래를 바꿔요. 칸을 한 번 탭하면 확대 카드가 열려 수량 − + · 먹음 · 다른 칸으로 이동을 바로 하고, 칸을 빠르게 두 번 탭하면 칸 이름을 자유롭게 바꿀 수 있어요.' },
        { targets: ['#fridge3dToolbar'], fallback: ['#fridgeZoneMapCard'], title: '🧊 3D 입체 맞춤 냉장고 도면',
          body: '우리 집 냉장고 문을 찍어 올리면 실제 칸 그대로 3D 입체 도면으로 만들어 드려요! 냉장고 도면의 <b>📷 사진</b> 버튼 하나로 냉장고 구조 사진(→3D 도면) · 식재료 사진(→자동 등록) · 마트 영수증/장보기 캡처(→냉장고+가계부)를 사진에 맞게 알아서 구분해요. <b>+칸 / -칸 / ✏️ 이름</b>으로 칸 구조와 이름도 언제든 직접 고칠 수 있어요.' },
        { targets: ['#fridgeWasteCard', '#fridgeConsumedCard'], fallback: ['#fridgeList'], title: '↩️ 먹음·버림 실수 복구',
          body: '재료를 <b>먹음</b>하거나 <b>버림</b> 처리하면 아래 <b>먹은 재료</b>·<b>버려진 재료</b> 목록에 남아요. 거기서 [복구]를 누르면 언제든 원래대로 되돌릴 수 있고, 버려진 재료의 금액은 ✏️로 나중에 고칠 수 있어요.' }
      ]
    },
    pantry: {
      name: '📦 팬트리·창고', view: 'hubPantry',
      steps: [
        { targets: ['#hubPantry .hub-hero'], title: '📦 팬트리·창고',
          body: '주방·세탁·욕실·비상식량 재고를 한곳에 정리하고, 부족한 품목은 재주문 목록으로 챙겨요!' },
        { targets: ['#hubPantry .hub-stat-grid'], title: '📊 보관·부족 현황',
          body: '<b>전체</b> 품목과 <b>부족</b>한 품목 수를 한눈에 보고, <b>[＋ 용품 추가]</b>로 새 용품을 등록해요.' }
      ]
    },
    gamja: {
      name: '🐱 애완동물', view: 'hubGamja',
      steps: [
        { targets: ['#hubGamja .hub-hero'], title: '🐱 반려동물 케어·병원비 통장',
          body: '매달 일정 금액을 병원비 통장에 적립하고, 이번 달 지출과 월 목표 대비를 함께 봐요!' },
        { targets: ['#openGamjaLogBtn'], title: '📝 케어 기록 추가',
          body: '[＋ 기록]으로 접종·병원·미용 내역을 남기면 날짜별로 모아 볼 수 있어요. 사료·모래 주기는 오늘 구매/교체를 누른 뒤 6초간 ↩️ 실행 취소로 바로 되돌릴 수 있고, 6초가 지나도 옆 ✏️ 버튼으로 언제든 날짜를 수정할 수 있어요.' }
      ]
    },
    subs: {
      name: '🔁 구독·고정비', view: 'hubSubs',
      steps: [
        { targets: ['#hubSubs .hub-hero'], title: '🔁 구독·고정지출',
          body: '이번 달 빠져나갈 고정지출과 납부 체크 현황을 한눈에 보여 줘요.' },
        { targets: ['#addTopFplanBtn'], title: '➕ 고정지출 추가',
          body: '[＋ 추가]로 주거·보험·구독 항목을 등록하면 매달 자동으로 납부 체크할 수 있어요.' }
      ]
    },
    events: {
      name: '🎁 경조사·모임', view: 'hubEvents',
      steps: [
        { targets: ['#evCardFamilyBday'], fallback: ['#hubEvents .hub-hero'], title: '🎂 가족 생신 · 환갑 · 칠순 D-day',
          body: '가족 생일과 출생연도를 먼저 적으면 환갑·칠순 날짜가 자동 계산되고, 통장 목표와도 바로 연결돼요!' },
        { targets: ['#evCardMfund #addMgoalBtn'], fallback: ['#evCardMfund'], title: '✈️ 환갑·칠순 여행 전용 통장 · 🎯 목표 추가',
          body: '[+ 목표 추가]를 누르면 등록된 가족 칩을 터치해 날짜 암산 없이 목표 금액만 적을 수 있어요!' }
      ]
    },
    car: {
      name: '🚗 차량 관리', view: 'hubCar',
      steps: [
        { targets: ['#hubCar .hub-hero'], title: '🚗 차량 관리',
          body: '주행거리·보험·자동차검사 만기를 한눈에 챙겨 줘요.' },
        { targets: ['#carInfoCard'], title: '🚙 내 차 기본 정보',
          body: '차량 정보와 주행거리를 넣으면 소모품 교체 시기와 남은 km를 자동으로 계산해요.' }
      ]
    },
    home: {
      name: '🏠 우리집·계약', view: 'hubHome',
      steps: [
        { targets: ['#hubHome .hub-hero'], title: '🏠 우리집·계약',
          body: '보증금·월세·계약 만기를 메모해 두고 D-day를 챙겨 줘요.' },
        { targets: ['#homeFeeCard'], title: '⚡ 관리비·전기세·가스비',
          body: '월별 관리비·전기·가스 사용량을 기록해 비교하고 절약 포인트를 찾아요. 🚿 우리집 필터 교체 주기도 교체일을 기록한 뒤 6초간 ↩️ 실행 취소로 바로 되돌릴 수 있고, 6초가 지나도 옆 ✏️ 버튼으로 언제든 날짜를 수정할 수 있어요.' }
      ]
    },
    asset: {
      name: '💼 자산·주식', view: 'hubAsset',
      steps: [
        { targets: ['#hubAsset .hub-hero'], title: '💼 자산·주식',
          body: '우리집 순자산과 보유 주식·배당·연금을 실시간 시세로 한 화면에서 확인해요!' },
        { targets: ['#addStockBtn'], title: '📈 종목 추가 · 🔒 지문/PIN 잠금',
          body: '[＋ 종목 추가]로 주식·ETF·코인을 등록하면 평가금액과 예상 배당이 자동 계산돼요. 내 자산·주식·대출 정보는 카드 위 🔒 버튼이나 ⚙️ 설정의 앱 잠금(지문·PIN)으로 안전하게 잠글 수 있어요.' }
      ]
    },
    tax: {
      name: '🧾 연말정산', view: 'hubTax',
      steps: [
        { targets: ['#hubTax .hub-hero'], title: '🧾 연말정산 절세 작전표 (참고용 모의 계산)',
          body: '원천징수영수증·급여명세서를 올리면 세전 총급여와 기납부세액을 0원으로 읽고, 카드 문턱 25%·연금저축 900만·월세·의료비·보험료 공제를 게이지로 보여 줘요. ⚠️ 국세청 공식 신고·대행이 아닌 참고용 모의 계산이에요.' },
        { targets: ['#taxDocCard'], title: '📄 원천징수영수증 · 급여명세서 올리기',
          body: 'PDF·HTML·HWPX·엑셀·사진 모두 0원으로 읽어요. 0원으로 못 찾으면 AI 확인창을 거쳐 AI로 다시 읽을 수 있어요. 가계부 수입에는 세후 실수령액만 쓰고, 세전 총급여는 여기서만 계산해요.' }
      ]
    },
    ins: {
      name: '🛡️ 보험', view: 'hubIns',
      steps: [
        { targets: ['#hubIns .hub-hero'], title: '🛡️ 보험',
          body: '우리집 월 납입 보험료와 구성원별 합계를 한눈에 보여 줘요. 피보험자 이름 칩을 빠르게 두 번 탭하면 이름을 바꿀 수 있어요.' },
        { targets: ['#addInsBtn'], title: '➕ 보험 추가',
          body: '[＋ 추가]로 보험증권 내용·보험료·만기를 정리해 두면 만기와 납입일을 챙겨 줘요.' }
      ]
    },
    med: {
      name: '💊 약·영양제', view: 'hubMed',
      steps: [
        { targets: ['#hubMed .hub-hero'], title: '💊 약·영양제',
          body: '복용 중인 약과 영양제, 복용 시간과 재고를 한눈에 관리해요. 복용자 이름 칩을 빠르게 두 번 탭하면 이름을 바꿀 수 있어요.' },
        { targets: ['#openMedAddBtn'], title: '➕ 약·영양제 추가',
          body: '[＋ 약·영양제 추가]나 사진 촬영으로 약통을 등록하면 복용 시간을 챙겨 줄 수 있어요.' }
      ]
    },
    // 모달을 여는 탭 — 탭을 눌러 모달을 처음 열었을 때 모달 안 핵심 요소에 불을 켠다
    ai_capture: {
      name: '📸 AI 사진·캡처 자동 입력', modal: true, modalId: 'aiBackdrop',
      steps: [
        { targets: ['#aiBackdrop .ai-upload'], fallback: ['#aiCreditStatus'], title: '📸 AI 사진·캡처 자동 입력',
          body: '영수증·결제 캡처는 무료 OCR(0원)로 읽고, 실물 사진은 AI 정밀 분석으로 정리해요. 사진을 고르거나 한 줄 메모를 남겨 보세요.' }
      ]
    },
    ai_rules: {
      name: '🧠 학습 규칙', modal: true, modalId: 'aiRulesBackdrop',
      steps: [
        { targets: ['#aiRulesTitle'], fallback: ['#aiRulesBackdrop .sheet'], title: '🧠 우리집 학습 규칙',
          body: 'AI 자동입력에서 고친 내용을 규칙으로 기억해 다음부터 더 똑똑하게 분류해요. 규칙 <b>추가·수정·삭제</b>도 여기서 할 수 있어요.' }
      ]
    }
  };

  var VIEW_TAB_MAP = {
    hubLedger: 'ledger', hubFridge: 'fridge', hubPantry: 'pantry', hubGamja: 'gamja',
    hubSubs: 'subs', hubEvents: 'events', hubCar: 'car', hubHome: 'home',
    hubAsset: 'asset', hubIns: 'ins', hubTax: 'tax', hubMed: 'med'
  };

  var isOpen = false;
  var activeTab = 'ledger';
  var steps = MAIN_STEPS;
  var stepIdx = 0;
  var rafPending = 0;
  var tabTourTimer = null;

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(v, hi)); }
  function cssEscapeNum(v) { return Math.round(v * 10) / 10; }

  /* ---------------- 안전한 굵은 글씨 렌더 ----------------
   * 투어 본문에는 <b>...</b> 강조만 쓰고 있다. textContent 로 넣으면 태그가 그대로 보이므로
   * 모든 글자를 먼저 이스케이프한 뒤 허용한 <b>/<strong>/<br>만 되살린다.
   * 나머지 HTML·속성·스크립트는 글자 그대로만 표시돼 XSS 가 될 수 없다. */
  function escapeTourHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function richTourHtml(text) {
    return escapeTourHtml(text)
      .replace(/&lt;(\/?)\s*(?:b|strong)\s*&gt;/gi, '<$1strong>')
      .replace(/&lt;\s*br\s*\/?\s*&gt;/gi, '<br>');
  }
  function setRichTourText(el, text) {
    if (!el) return;
    el.innerHTML = richTourHtml(text);
  }

  /* ---------------- 탭별 기록 · 자격 플래그 ---------------- */
  function readTabDone() {
    try {
      var o = JSON.parse(localStorage.getItem(TAB_DONE_KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function isTabTourDone(tab) {
    try { return !!readTabDone()[tab]; } catch (e) { return false; }
  }
  function markTabTourDone(tab) {
    try {
      var o = readTabDone();
      o[tab] = 1;
      localStorage.setItem(TAB_DONE_KEY, JSON.stringify(o));
    } catch (e) {}
  }
  function isEligible() {
    try { return localStorage.getItem(ELIGIBLE_KEY) === '1'; } catch (e) { return false; }
  }
  function activeTabKey() {
    try {
      var v = document.querySelector('.hub-view.active');
      if (v && v.id && VIEW_TAB_MAP[v.id]) return VIEW_TAB_MAP[v.id];
      var t = document.querySelector('#hubNav .hub-tab.active');
      if (t && t.dataset && t.dataset.hub) return t.dataset.hub;
    } catch (e) {}
    return 'ledger';
  }

  /* ---------------- 스타일 주입 ---------------- */
  function ensureStyle() {
    if ($(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#spotlightTourBackdrop{position:fixed;inset:0;display:none;padding:0;background:transparent;align-items:stretch;justify-content:flex-start;z-index:900;overflow:hidden;-webkit-tap-highlight-color:transparent;}',
      '#spotlightTourBackdrop.open{display:block;}',
      '#spotlightTourSvg{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;}',
      '#spotlightTourHoles{position:absolute;inset:0;pointer-events:none;}',
      '.spotlight-hole{position:absolute;pointer-events:none;box-sizing:border-box;box-shadow:0 0 0 2px rgb(255 255 255 / .92),0 0 0 5px rgb(255 255 255 / .18),0 0 28px 8px rgb(255 255 255 / .32);transition:left .16s ease-out,top .16s ease-out,width .16s ease-out,height .16s ease-out,border-radius .16s ease-out;}',
      '.spotlight-tip{position:fixed;left:16px;top:16px;width:360px;max-width:calc(100vw - 32px);box-sizing:border-box;background:var(--card,#ffffff);color:var(--text,#14181F);border:1px solid rgb(15 23 42 / .08);border-radius:18px;padding:14px 16px;box-shadow:0 18px 48px rgb(0 0 0 / .34);z-index:902;font-family:inherit;transition:top .18s ease-out,left .18s ease-out;}',
      '.spotlight-tip-top{display:flex;align-items:center;gap:8px;}',
      '.spotlight-step-badge{flex:0 0 auto;font-size:11px;font-weight:800;letter-spacing:.02em;padding:2px 8px;border-radius:999px;background:var(--fill,#f1f3f5);color:var(--p1,#2563EB);font-variant-numeric:tabular-nums;line-height:1.5;}',
      '.spotlight-dots{display:flex;align-items:center;gap:4px;flex:1;min-width:0;}',
      '.spotlight-dot{width:6px;height:6px;border-radius:999px;background:rgb(15 23 42 / .16);transition:width .16s ease-out,background .16s ease-out;}',
      '.spotlight-dot.active{width:20px;background:var(--p1,#2563EB);}',
      '.spotlight-skip-btn{flex:0 0 auto;appearance:none;border:0;background:transparent;color:var(--quiet,#6B7280);font-family:inherit;font-size:12px;font-weight:700;padding:6px 4px;min-height:32px;cursor:pointer;}',
      '.spotlight-title{font-size:15.5px;font-weight:800;line-height:1.35;margin:9px 0 0;word-break:keep-all;}',
      '.spotlight-body{font-size:13px;line-height:1.55;color:var(--text,#14181F);opacity:.82;margin:5px 0 0;word-break:keep-all;}',
      '.spotlight-body strong,.spotlight-body b{font-weight:800;color:var(--text,#14181F);}',
      '.spotlight-actions{display:flex;gap:8px;margin-top:13px;}',
      '.spotlight-prev{flex:0 0 auto;height:42px;padding:0 16px;font-size:13px;font-weight:700;border-radius:11px;}',
      '.spotlight-next{flex:1;height:42px;font-size:13.5px;font-weight:800;border-radius:11px;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ---------------- DOM 생성 ---------------- */
  function ensureDom() {
    if ($(BACKDROP_ID)) return;
    var wrap = document.createElement('div');
    wrap.className = 'sheet-backdrop spotlight-tour';
    wrap.id = BACKDROP_ID;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'spotlightTourTitle');
    wrap.innerHTML =
      '<svg id="spotlightTourSvg" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path id="spotlightTourMask" fill="rgba(15, 23, 42, 0.74)" fill-rule="evenodd" clip-rule="evenodd" d=""></path></svg>' +
      '<div id="spotlightTourHoles" aria-hidden="true"></div>' +
      '<div class="spotlight-tip" id="spotlightTourTip" role="document">' +
        '<div class="spotlight-tip-top">' +
          '<span class="spotlight-step-badge" id="spotlightTourStepBadge">1 / 4</span>' +
          '<div class="spotlight-dots" id="spotlightTourDots" aria-hidden="true"></div>' +
          '<button type="button" class="spotlight-skip-btn" id="spotlightTourSkipBtn">건너뛰기</button>' +
        '</div>' +
        '<div class="spotlight-title" id="spotlightTourTitle"></div>' +
        '<div class="spotlight-body" id="spotlightTourBody"></div>' +
        '<div class="spotlight-actions">' +
          '<button type="button" class="btn-soft spotlight-prev" id="spotlightTourPrevBtn">이전</button>' +
          '<button type="button" class="btn-primary spotlight-next" id="spotlightTourNextBtn">다음</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);

    $('spotlightTourSkipBtn').addEventListener('click', function () { closeTour(); });
    $('spotlightTourNextBtn').addEventListener('click', function () { nextStep(); });
    $('spotlightTourPrevBtn').addEventListener('click', function () { prevStep(); });
  }

  /* ---------------- 대상 찾기 · 가시성 ---------------- */
  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    var cs;
    try { cs = window.getComputedStyle(el); } catch (e) { return false; }
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    if (el.offsetParent === null && cs.position !== 'fixed') return false;
    return true;
  }

  function queryVisible(selectors, collectAll) {
    var out = [];
    for (var i = 0; i < selectors.length; i++) {
      var list;
      try { list = document.querySelectorAll(selectors[i]); } catch (e) { list = []; }
      for (var j = 0; j < list.length; j++) {
        var el = list[j];
        if (isVisible(el) && out.indexOf(el) < 0) out.push(el);
      }
      if (!collectAll && out.length) break; // 폴백은 보이는 첫 셀렉터만 사용
    }
    return out;
  }

  function resolveTargets(step) {
    var els = queryVisible(step.targets || [], true);
    if (!els.length && step.fallback && step.fallback.length) els = queryVisible(step.fallback, false);
    return els;
  }

  function partiallyInViewport(el) {
    var r = el.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight;
    if (r.width < 2 || r.height < 2) return false;
    return r.bottom > 4 && r.top < vh - 4 && r.right > 4 && r.left < vw - 4;
  }

  function clippedByScroller(el) {
    var r = el.getBoundingClientRect();
    var p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      var cs;
      try { cs = window.getComputedStyle(p); } catch (e) { break; }
      if (cs && /(auto|scroll|hidden)/.test(cs.overflowX + ' ' + cs.overflowY)) {
        var pr = p.getBoundingClientRect();
        if (r.left < pr.left - 1 || r.right > pr.right + 1 || r.top < pr.top - 1 || r.bottom > pr.bottom + 1) return true;
        break;
      }
      p = p.parentElement;
    }
    return false;
  }

  function inViewport(el) {
    var r = el.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight;
    if (r.width < 2 || r.height < 2) return false;
    if (r.top < 4 || r.left < 4 || r.bottom > vh - 4 || r.right > vw - 4) return false;
    return !clippedByScroller(el);
  }

  function bringIntoView(el) {
    try {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    } catch (e) {
      try { el.scrollIntoView(); } catch (e2) {}
    }
  }

  /* ---------------- 좌표 · 마스크 · 툴팁 ---------------- */
  function measure(el) {
    var r = el.getBoundingClientRect();
    var radius = 14;
    try {
      var cs = window.getComputedStyle(el);
      var br = cs.borderTopLeftRadius || cs.borderRadius || '';
      var m = /([0-9.]+)px/.exec(br);
      if (m) radius = parseFloat(m[1]);
      if (br.indexOf('%') >= 0) radius = Math.min(r.width, r.height) / 2;
    } catch (e) {}
    var w = r.width + PAD * 2, h = r.height + PAD * 2;
    var x = r.left - PAD, y = r.top - PAD;
    var rad = clamp(radius + PAD, 0, Math.min(w, h) / 2);
    return {
      left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
      x: x, y: y, w: w, h: h, r: rad
    };
  }

  function roundedRectPath(x, y, w, h, r) {
    r = clamp(r, 0, Math.min(w, h) / 2);
    var x1 = cssEscapeNum(x), y1 = cssEscapeNum(y), x2 = cssEscapeNum(x + w), y2 = cssEscapeNum(y + h), rr = cssEscapeNum(r);
    return 'M' + cssEscapeNum(x + r) + ',' + y1 +
      ' H' + cssEscapeNum(x + w - r) + ' A' + rr + ',' + rr + ' 0 0 1 ' + x2 + ',' + cssEscapeNum(y + r) +
      ' V' + cssEscapeNum(y + h - r) + ' A' + rr + ',' + rr + ' 0 0 1 ' + cssEscapeNum(x + w - r) + ',' + y2 +
      ' H' + cssEscapeNum(x + r) + ' A' + rr + ',' + rr + ' 0 0 1 ' + x1 + ',' + cssEscapeNum(y + h - r) +
      ' V' + cssEscapeNum(y + r) + ' A' + rr + ',' + rr + ' 0 0 1 ' + cssEscapeNum(x + r) + ',' + y1 + ' Z';
  }

  function renderMask(rects) {
    var vw = window.innerWidth, vh = window.innerHeight;
    var svg = $('spotlightTourSvg');
    var mask = $('spotlightTourMask');
    if (svg && mask) {
      svg.setAttribute('viewBox', '0 0 ' + vw + ' ' + vh);
      svg.setAttribute('width', String(vw));
      svg.setAttribute('height', String(vh));
      var d = 'M0,0 H' + vw + ' V' + vh + ' H0 Z ';
      for (var i = 0; i < rects.length; i++) {
        var rc = rects[i];
        d += roundedRectPath(rc.x, rc.y, rc.w, rc.h, rc.r) + ' ';
      }
      mask.setAttribute('d', d);
    }
    var holes = $('spotlightTourHoles');
    if (holes) {
      holes.innerHTML = '';
      for (var j = 0; j < rects.length; j++) {
        var rc2 = rects[j];
        var h = document.createElement('div');
        h.className = 'spotlight-hole';
        h.style.left = cssEscapeNum(rc2.x) + 'px';
        h.style.top = cssEscapeNum(rc2.y) + 'px';
        h.style.width = cssEscapeNum(rc2.w) + 'px';
        h.style.height = cssEscapeNum(rc2.h) + 'px';
        h.style.borderRadius = cssEscapeNum(rc2.r) + 'px';
        holes.appendChild(h);
      }
    }
  }

  function placeTip(rects) {
    var tip = $('spotlightTourTip');
    if (!tip || !rects || !rects.length) return null;
    var vw = window.innerWidth, vh = window.innerHeight;
    var tw = tip.offsetWidth || Math.min(360, vw - EDGE * 2);
    var th = tip.offsetHeight || 150;
    // 대상들을 위→아래로 정렬하고, 대상과 겹치지 않는 세로 빈 틈(위/사이/아래) 중 가장 큰 곳에 툴팁을 놓는다.
    // · 단일 대상이 상단이면 아래 틈, 하단이면 위 틈 → 기존 동작과 같다.
    // · 탭 바 + 아래 카드처럼 2곳을 동시에 강조하면 그 사이 틈에 놓아 어느 대상도 가리지 않는다.
    var sorted = rects.slice().sort(function (a, b) { return a.top - b.top; });
    var gaps = [];
    gaps.push({ top: EDGE, bottom: sorted[0].top - PAD - 8, index: 0 });
    for (var gi = 0; gi < sorted.length - 1; gi++) {
      gaps.push({ top: sorted[gi].bottom + PAD + 8, bottom: sorted[gi + 1].top - PAD - 8, index: gi + 1 });
    }
    gaps.push({ top: sorted[sorted.length - 1].bottom + PAD + 8, bottom: vh - EDGE, index: sorted.length });
    var best = null;
    for (var g = 0; g < gaps.length; g++) {
      var space = gaps[g].bottom - gaps[g].top;
      if (space <= 0) continue;
      if (!best || space > best.space) best = { gap: gaps[g], space: space };
    }
    var top;
    if (best && best.space >= th) {
      if (best.gap.index === 0) top = best.gap.bottom - th;            // 첫 대상 바로 위
      else top = best.gap.top;                                         // 대상 바로 아래 / 사이 틈 위쪽
      top = clamp(top, EDGE, Math.max(EDGE, vh - EDGE - th));
      if (top + th > best.gap.bottom) top = Math.max(EDGE, best.gap.bottom - th);
    } else {
      var anyLower = false, maxBottom = -Infinity, minTop = Infinity;
      for (var k = 0; k < rects.length; k++) {
        var r = rects[k];
        if ((r.top + r.bottom) / 2 >= vh / 2) anyLower = true;
        if (r.bottom > maxBottom) maxBottom = r.bottom;
        if (r.top < minTop) minTop = r.top;
      }
      top = !anyLower ? (maxBottom + PAD + 12) : (minTop - PAD - 12 - th);
      top = clamp(top, EDGE, Math.max(EDGE, vh - EDGE - th));
    }
    var anchor = rects[0];                          // 가로 기준은 첫 번째 대상(주 대상) 중심
    var left = anchor.left + anchor.width / 2 - tw / 2;
    left = clamp(left, EDGE, Math.max(EDGE, vw - EDGE - tw));
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
    return { left: left, top: top, width: tw, height: th };
  }

  function positionStep(scrollFirst) {
    if (!isOpen) return;
    var step = steps[stepIdx];
    var els = resolveTargets(step);
    if (!els.length) {
      var nav = $('hubNav');
      els = nav ? [nav] : [];
    }
    if (!els.length) return;

    if (scrollFirst) {
      var allIn = true;
      for (var ai = 0; ai < els.length; ai++) { if (!inViewport(els[ai])) { allIn = false; break; } }
      if (!allIn) {
        // 🔦 2026-12-26: 대상이 멀리 떨어져(예: 히어로의 비교 배지와 맨 아래 추이 카드 · 상단 탭 바와 월간 달력)
        // 한 화면에 다 못 들어오면 scrollTarget(없으면 첫 대상) 하나만 화면 가운데로 옮긴다.
        // 예전처럼 여러 대상을 차례로 scrollIntoView 하면 마지막 대상만 보이고 나머지 구멍은 화면 밖에 그려졌다.
        var stEl = step.scrollTarget ? document.querySelector(step.scrollTarget) : null;
        if (!stEl || !isVisible(stEl)) stEl = els[0];
        if (stEl && !inViewport(stEl)) bringIntoView(stEl);
        // 단일 대상이 가로 스크롤 띠(예: 상단 탭 바 맨 끝의 ⚙️ 메뉴 편집) 안에 가려져 있으면 그 띠를 함께 스크롤해 보이게 한다
        if (els.length === 1 && !inViewport(els[0]) && isVisible(els[0])) bringIntoView(els[0]);
      }
    }

    // 화면 밖(또는 스크롤 컨테이너에 가려진) 대상은 구멍을 그리지 않는다 — 보이는 대상만 강조.
    var rects = [];
    for (var k = 0; k < els.length; k++) {
      if (partiallyInViewport(els[k]) && !clippedByScroller(els[k])) rects.push(measure(els[k]));
    }
    if (!rects.length) rects.push(measure(els[0]));
    renderMask(rects);
    placeTip(rects);
  }

  function onViewportChange() {
    if (!isOpen) return;
    if (rafPending) return;
    rafPending = requestAnimationFrame(function () {
      rafPending = 0;
      positionStep(false);
    });
  }

  /* ---------------- 단계 렌더 ---------------- */
  function renderStep() {
    var step = steps[stepIdx];
    var badge = $('spotlightTourStepBadge');
    var dots = $('spotlightTourDots');
    var title = $('spotlightTourTitle');
    var body = $('spotlightTourBody');
    var prev = $('spotlightTourPrevBtn');
    var next = $('spotlightTourNextBtn');
    if (badge) badge.textContent = (stepIdx + 1) + ' / ' + steps.length;
    if (dots) {
      var dotHtml = '';
      for (var i = 0; i < steps.length; i++) {
        dotHtml += '<span class="spotlight-dot' + (i === stepIdx ? ' active' : '') + '"></span>';
      }
      dots.innerHTML = dotHtml;
      dots.style.display = steps.length > 1 ? '' : 'none';
    }
    if (title) title.textContent = step.title;
    if (body) setRichTourText(body, step.body);
    if (prev) {
      prev.style.display = stepIdx > 0 ? '' : 'none';
      prev.setAttribute('aria-label', '이전 단계');
    }
    if (next) {
      var last = stepIdx === steps.length - 1;
      next.textContent = last ? '시작하기!' : '다음';
      next.setAttribute('aria-label', last ? '투어 마치기' : '다음 단계');
    }
  }

  function nextStep() {
    if (!isOpen) return;
    if (stepIdx >= steps.length - 1) { closeTour(); return; }
    stepIdx++;
    renderStep();
    positionStep(true);
  }

  function prevStep() {
    if (!isOpen) return;
    if (stepIdx <= 0) return;
    stepIdx--;
    renderStep();
    positionStep(true);
  }

  /* ---------------- 열기 · 닫기 ---------------- */
  function openTourFor(tabKey) {
    var def = TAB_TOURS[tabKey];
    if (!def || !def.steps || !def.steps.length) return false;
    ensureStyle();
    ensureDom();
    if (isOpen) positionStep(false);
    // 💼 자산·주식 탭 투어가 열리면 바로 뜨는 잠금 제안 타이머는 취소한다 (투어가 끝난 뒤에 뜨도록)
    if (tabKey === 'asset') { try { window.__assetSuggestArm = false; } catch (e0) {} }
    // 1단계 대상이 하나도 안 보이면(잠긴 탭 등) 열지 않는다 — 완료 처리도 하지 않음
    if (!resolveTargets(def.steps[0]).length) return false;
    activeTab = tabKey;
    steps = def.steps;
    stepIdx = 0;
    isOpen = true;
    var bd = $(BACKDROP_ID);
    if (bd) bd.classList.add('open');
    document.body.classList.add('spotlight-tour-open');
    renderStep();
    positionStep(true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    requestAnimationFrame(function () {
      if (!isOpen) return;
      positionStep(true);
      requestAnimationFrame(function () { if (isOpen) positionStep(false); });
    });
    return true;
  }

  function closeTour() {
    var wasOpen = isOpen;
    var tab = activeTab;
    isOpen = false;
    try {
      if (tab === 'ledger') localStorage.setItem(DONE_KEY, '1');
      else markTabTourDone(tab);
    } catch (e) {}
    var bd = $(BACKDROP_ID);
    if (bd) bd.classList.remove('open');
    document.body.classList.remove('spotlight-tour-open');
    window.removeEventListener('resize', onViewportChange);
    window.removeEventListener('scroll', onViewportChange, true);
    if (rafPending) { cancelAnimationFrame(rafPending); rafPending = 0; }
    try {
      if (wasOpen && document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    } catch (e) {}
    // 💼 자산·주식 탭 투어가 끝나면 바로 이어서 잠금 제안 팝업을 띄울 수 있게 알린다
    try { if (wasOpen && window.WooriAppHooks && typeof window.WooriAppHooks.onTabTourClosed === 'function') window.WooriAppHooks.onTabTourClosed(tab); } catch (e2) {}
  }

  /** 첫 실행 온보딩 완료 직후 가계부 4단계 투어를 1회만 자동 시작 */
  function maybeAutoStart() {
    try {
      if (isOpen) return true;
      if (localStorage.getItem(DONE_KEY) === '1') return false;
      if (localStorage.getItem('budget_onboarding_done') !== '1') return false;
      // 온보딩을 막 마친 새 사용자 → 이후 다른 탭 첫 방문 투어 자격을 준다
      localStorage.setItem(ELIGIBLE_KEY, '1');
    } catch (e) {}
    return openTourFor('ledger');
  }

  /** 상단 탭 전환 직후 호출 — 자격이 있고 그 탭을 처음 열었을 때만 1회 자동 투어 */
  function onTabShown(name) {
    try {
      if (!name || !TAB_TOURS[name]) return false;
      if (name === 'ledger') return false;                       // 가계부는 온보딩 직후 maybeAutoStart 가 담당
      if (TAB_TOURS[name].modal) return false;                   // 모달 탭은 모달이 열릴 때 처리
      if (!isEligible()) return false;                           // 기존 사용자·시드 테스트는 자동 실행 안 함
      if (isOpen || isTabTourDone(name)) return false;
    } catch (e) { return false; }
    clearTimeout(tabTourTimer);
    tabTourTimer = setTimeout(function () {
      try {
        if (isOpen || isTabTourDone(name)) return;
        if (activeTabKey() !== name) return;
        openTourFor(name);
      } catch (e) {}
    }, 240);
    return true;
  }

  /** AI 모달 탭(📸 사진·캡처 / 🧠 학습 규칙)을 처음 열었을 때 모달 안 핵심 요소에 스포트라이트 */
  function scheduleModalTour(tabKey, modalEl) {
    try {
      if (!isEligible() || isTabTourDone(tabKey) || isOpen) return;
    } catch (e) { return; }
    setTimeout(function () {
      try {
        if (isOpen || isTabTourDone(tabKey)) return;
        if (!modalEl || !modalEl.classList.contains('open')) return;
        openTourFor(tabKey);
      } catch (e) {}
    }, 280);
  }

  function observeModalTours() {
    if (!window.MutationObserver) return;
    var obs = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var t = muts[i].target;
        if (!t || !t.classList || !t.classList.contains('open')) continue;
        if (t.id === 'aiBackdrop') scheduleModalTour('ai_capture', t);
        else if (t.id === 'aiRulesBackdrop') scheduleModalTour('ai_rules', t);
      }
    });
    function attach() {
      ['aiBackdrop', 'aiRulesBackdrop'].forEach(function (id) {
        var el = document.getElementById(id);
        if (!el || el.__spotlightObserved) return;
        el.__spotlightObserved = true;
        obs.observe(el, { attributes: true, attributeFilter: ['class'] });
        if (el.classList.contains('open')) {
          if (id === 'aiBackdrop') scheduleModalTour('ai_capture', el);
          else scheduleModalTour('ai_rules', el);
        }
      });
    }
    attach();
    try {
      var bodyObs = new MutationObserver(function () { attach(); });
      bodyObs.observe(document.body, { childList: true });
    } catch (e) {}
  }

  /** ❓ 사용법 버튼 — 지금 활성화된 탭의 투어를 1단계부터 다시 실행 */
  function runCurrentTabTour(explicitTab) {
    var key = explicitTab || activeTabKey();
    if (!TAB_TOURS[key]) key = 'ledger';
    return openTourFor(key);
  }

  function bindHelpButtons() {
    var btns = document.querySelectorAll('#spotlightTourHelpBtn, .tab-help-btn');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      if (btn.__spotlightTourBound) continue;
      btn.__spotlightTourBound = true;
      (function (b) {
        b.addEventListener('click', function () {
          var explicit = b.getAttribute('data-tab-help') || '';
          if (b.id === 'spotlightTourHelpBtn') explicit = '';
          runCurrentTabTour(explicit || undefined);
        });
      })(btn);
    }
  }

  window.WooriSpotlightTour = {
    DONE_KEY: DONE_KEY,
    TAB_DONE_KEY: TAB_DONE_KEY,
    ELIGIBLE_KEY: ELIGIBLE_KEY,
    STEP_COUNT: MAIN_STEPS.length,
    tabs: function () { return Object.keys(TAB_TOURS); },
    steps: function () {
      return MAIN_STEPS.map(function (s) { return { key: s.key, title: s.title, body: s.body, targets: (s.targets || []).slice() }; });
    },
    tabSteps: function (key) {
      var def = TAB_TOURS[key];
      if (!def) return [];
      return def.steps.map(function (s) { return { title: s.title, body: s.body, targets: (s.targets || []).slice() }; });
    },
    start: function () { return openTourFor('ledger'); },          // 가계부 4단계 (하위 호환)
    startTab: function (key) { return openTourFor(key || activeTabKey()); },
    startCurrentTab: runCurrentTabTour,
    close: closeTour,
    next: nextStep,
    prev: prevStep,
    maybeAutoStart: maybeAutoStart,
    onTabShown: onTabShown,
    isOpen: function () { return isOpen; },
    currentStep: function () { return stepIdx; },
    activeTab: function () { return activeTab; },
    isTabTourDone: isTabTourDone,
    activeTabKey: activeTabKey,
    _reposition: function () { positionStep(false); }
  };

  function init() {
    bindHelpButtons();
    observeModalTours();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
