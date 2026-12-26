/* ============================================================
 * 포켓집사 — 🎨 지출 카테고리 60종 파스텔 둥근 배지 + 라인 벡터(SVG) 아이콘
 * ------------------------------------------------------------
 * · 배경: 크림 아이보리(#F8F7F3) · 순백(#FFFFFF) · 세이지 민트(#1B3B31 / #4F7B6C)
 *   와 이질감 없이 차분하게 어우러지는 톤온톤 파스텔 (bg + fg)
 * · 아이콘: 통일된 라인 벡터 (viewBox 24 · stroke-width 1.8 · round cap/join)
 * · renderCatChipIcon(name, opts) → 둥근 배지 + SVG 아이콘 HTML
 * · badgeSvg(name, cx, cy, r) → 도넛 바깥쪽 원형 배지용 인라인 SVG 그룹
 * · 자주 쓰는 카테고리(최근·빈도) 기억: bumpUsage / recentCategories
 * ============================================================ */
(function () {
  'use strict';

  /* 톤온톤 파스텔 팔레트 — bg(둥근 배지 바탕) + fg(라인 아이콘·강조) */
  var PAL = {
    red:     { bg: '#FBE5E2', fg: '#D9534F' },
    rose:    { bg: '#FBE1E7', fg: '#C9576E' },
    coral:   { bg: '#FCE6DA', fg: '#D97736' },
    orange:  { bg: '#FDEAD8', fg: '#DD7C35' },
    amber:   { bg: '#FCF1D6', fg: '#C0912A' },
    yellow:  { bg: '#FBF0CC', fg: '#BE961E' },
    lime:    { bg: '#EAF3D9', fg: '#6C9A3B' },
    green:   { bg: '#DDF2E4', fg: '#3F9E6B' },
    forest:  { bg: '#DCF1DE', fg: '#3D9560' },
    mint:    { bg: '#D8F3E8', fg: '#2E9E7E' },
    teal:    { bg: '#D5F0F0', fg: '#2A939E' },
    cyan:    { bg: '#D9F0F7', fg: '#2A8FB8' },
    sky:     { bg: '#DDEBF8', fg: '#3E86CC' },
    blue:    { bg: '#DFE6FA', fg: '#4F6FD6' },
    indigo:  { bg: '#E4E2F8', fg: '#6558C9' },
    purple:  { bg: '#ECE1F8', fg: '#8B5CC9' },
    violet:  { bg: '#F0E2F5', fg: '#9C5CB5' },
    pink:    { bg: '#FADFEC', fg: '#D2579B' },
    magenta: { bg: '#F8E0EE', fg: '#C55496' },
    brown:   { bg: '#F3E9DC', fg: '#9B7A55' },
    kraft:   { bg: '#F5EADB', fg: '#A97C3F' },
    slate:   { bg: '#E4E9EF', fg: '#5E7590' },
    gray:    { bg: '#E9EDEC', fg: '#6B7F78' }
  };

  /* 60종 + 이전 카테고리 5종 + 대분류 8종 + 기본/수입/저축 아이콘
   * 값: [팔레트키, viewBox 24×24 안의 SVG 내부 요소 — 선(stroke)만, fill 없음] */
  var DEFS = {
    /* ── 1~7 · 식비·외식 ── */
    '식비': ['red', '<path d="M4 12h16"/><path d="M5 12a7 7 0 0 0 14 0"/><path d="M9 4c0 2 1.2 2 1.2 4"/><path d="M13.8 4c0 2 1.2 2 1.2 4"/>'],
    '카페·간식': ['amber', '<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10h2a2.5 2.5 0 0 1 0 5h-2"/><path d="M8 3v3M12 3v3"/>'],
    '배달·외식': ['coral', '<path d="M4 17h16"/><path d="M5 17a7 7 0 0 1 14 0"/><path d="M12 7.5V6"/><circle cx="12" cy="4.5" r="1"/>'],
    '편의점': ['lime', '<path d="M4 9l1.5-4h13L20 9"/><path d="M4 9h16v2.5H4z"/><path d="M6 11.5V20h12v-8.5"/><path d="M10 20v-5h4v5"/>'],
    '술·유흥': ['violet', '<path d="M5 4h14l-7 8z"/><path d="M12 12v7"/><path d="M8 19h8"/>'],
    '베이커리·디저트': ['yellow', '<path d="M5 11h14l-2 8H7z"/><path d="M5 11a3 3 0 0 1 3-4 4 4 0 0 1 8 0 3 3 0 0 1 3 4"/>'],
    '식재료·반찬': ['green', '<path d="M12 20c-4 0-7-3-7-7 4 0 7 2 7 7z"/><path d="M12 20c4 0 7-3 7-7-4 0-7 2-7 7z"/><path d="M12 20V9"/><path d="M12 9c0-3 2-5 4.5-5 0 3-2 5-4.5 5z"/>'],

    /* ── 8~20 · 생활·주거 ── */
    '주거·월세': ['blue', '<path d="M4 11l8-7 8 7"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/>'],
    '공과금·관리비': ['cyan', '<path d="M13 3L5 13h6l-1 8 8-11h-6z"/>'],
    '통신비': ['indigo', '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>'],
    '구독·OTT': ['purple', '<rect x="3" y="5" width="18" height="13" rx="2.5"/><path d="M10 9l5 2.5-5 2.5z"/><path d="M8 21h8"/>'],
    '생필품·마트': ['mint', '<circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/><path d="M3 4h2l2.4 10.5h10.2L20 7H6.4"/>'],
    '세탁·수선': ['sky', '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="13" r="4"/><path d="M8 7h.01M11 7h.01"/>'],
    '가구·인테리어': ['brown', '<path d="M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3"/><path d="M3 13a2 2 0 0 1 4 0v1h10v-1a2 2 0 0 1 4 0v3H3z"/><path d="M6 16v3M18 16v3"/>'],
    '가전·디지털': ['slate', '<rect x="4" y="5" width="16" height="10" rx="2"/><path d="M2 19h20"/>'],
    '식물·원예': ['forest', '<path d="M8 13h8l-1 7H9z"/><path d="M12 13V9"/><path d="M12 9c0-3 2-5 5-5 0 3-2 5-5 5z"/><path d="M12 11c0-2-1.5-4-4-4 0 2.5 1.5 4 4 4z"/>'],
    '집수리·청소': ['teal', '<path d="M4 20l9-9"/><path d="M11 6l3-3 5 5-3 3z"/><path d="M13 8l3 3"/>'],
    '택배·우편': ['kraft', '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5"/><path d="M12 12v9"/>'],
    '육아·가족': ['pink', '<circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/><path d="M5 18V9h8l4 6H7"/><path d="M14 5a3 3 0 0 1 4 4"/>'],
    '사진·인쇄': ['sky', '<path d="M3 8h4l1.5-2h7L17 8h4v11H3z"/><circle cx="12" cy="13.5" r="3.5"/>'],

    /* ── 21~26 · 차량·교통 ── */
    '주유·충전': ['orange', '<rect x="4" y="4" width="10" height="17" rx="1.5"/><path d="M8 21v-6h2v6"/><path d="M14 9h1.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V9l-3-3"/>'],
    '세차·정비': ['blue', '<path d="M12 3l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/><path d="M4 17l1.6-4.4A2 2 0 0 1 7.5 11.4h9a2 2 0 0 1 1.9 1.2L20 17"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/><path d="M4 17v2.5h2M20 17v2.5h-2"/>'],
    '주차': ['indigo', '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M10 16V8h3a2.5 2.5 0 0 1 0 5h-3"/>'],
    '통행료': ['cyan', '<path d="M8 21L10 3h4l2 18"/><path d="M12 7v2M12 12v2M12 17v2"/>'],
    '대중교통·택시': ['blue', '<rect x="5" y="4" width="14" height="14" rx="2.5"/><path d="M5 10h14"/><path d="M8 18v2M16 18v2"/><path d="M8.5 14h.01M15.5 14h.01"/>'],
    '항공·철도': ['sky', '<path d="M12 3a1.5 1.5 0 0 1 1.5 1.5V9l7 4v2l-7-2v4l2 1.5V20L12 19l-3.5 1v-1.5L10.5 17v-4l-7 2v-2l7-4V4.5A1.5 1.5 0 0 1 12 3z"/>'],

    /* ── 27~30 · 쇼핑·뷰티 ── */
    '쇼핑': ['pink', '<path d="M6 8h12l1 12H5z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'],
    '의류·잡화': ['rose', '<path d="M8 4l4 2 4-2 4 4-3 2v9H7v-9L4 8z"/>'],
    '화장품·뷰티': ['magenta', '<rect x="8" y="9" width="8" height="11" rx="2"/><path d="M10 9V6h4v3"/><path d="M11 5V3h2v2"/><path d="M9 13h6"/>'],
    '미용·관리': ['violet', '<circle cx="6" cy="7" r="2.5"/><circle cx="6" cy="17" r="2.5"/><path d="M8 8.5L20 17M8 15.5L20 7"/>'],

    /* ── 31~37 · 보험·의료 ── */
    '보험': ['mint', '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>'],
    '병원·진료': ['teal', '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M12 8v6M9 11h6"/><path d="M4 20h16"/>'],
    '약국': ['green', '<rect x="4" y="9" width="16" height="6" rx="3" transform="rotate(-45 12 12)"/><path d="M9.5 9.5l5 5"/>'],
    '치과': ['sky', '<path d="M7 4c2 0 3 1 5 1s3-1 5-1 3 2 3 5-1 4-1.5 7-1 4-2.5 4-1.5-3-2-5-1-2-2-2-1.5 0-2 2 .5 5-2 5-2-1-2.5-4S4 7 7 4z"/>'],
    '영양제·건강식품': ['lime', '<rect x="6" y="8" width="12" height="12" rx="2"/><path d="M8 8V5h8v3"/><path d="M12 12v4M10 14h4"/>'],
    '안경·렌즈': ['slate', '<circle cx="7" cy="13" r="3.5"/><circle cx="17" cy="13" r="3.5"/><path d="M10.5 13h3"/><path d="M3.5 10l1.5-3M20.5 10l-1.5-3"/>'],
    '운동·헬스': ['orange', '<path d="M6.5 8v8M17.5 8v8M4 10v4M20 10v4M6.5 12h11"/>'],

    /* ── 38~46 · 여가·교육 ── */
    '여가·문화': ['red', '<path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 7v10"/>'],
    '영화·공연': ['purple', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/><path d="M7 5l-2 5M12 5l-2 5M17 5l-2 5"/>'],
    '취미·레저': ['amber', '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2 0-1.5 1-2 2.5-2H18a3 3 0 0 0 3-3c0-5-4-11-9-11z"/><circle cx="8" cy="12" r="1"/><circle cx="10.5" cy="8" r="1"/><circle cx="15" cy="9" r="1"/>'],
    '캠핑·아웃도어': ['forest', '<path d="M3 20L12 5l9 15z"/><path d="M12 20v-7l-3 7M12 13l3 7"/>'],
    '게임·앱결제': ['indigo', '<path d="M7 8h10a4 4 0 0 1 4 4.5l-.6 3.5a2.3 2.3 0 0 1-4 1.2L14.5 15h-5l-1.9 2.2a2.3 2.3 0 0 1-4-1.2L3 12.5A4 4 0 0 1 7 8z"/><path d="M8 11v3M6.5 12.5h3"/><path d="M16 11.5h.01M17.5 13h.01"/>'],
    '여행·숙박': ['cyan', '<rect x="5" y="8" width="14" height="12" rx="2"/><path d="M9 8V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V8"/><path d="M9 12v4M15 12v4"/>'],
    '도서·문구': ['brown', '<path d="M4 5a2 2 0 0 1 2-2h5v18H6a2 2 0 0 1-2-2z"/><path d="M20 5a2 2 0 0 0-2-2h-5v18h5a2 2 0 0 0 2-2z"/>'],
    '교육·자기계발': ['blue', '<path d="M2 9l10-4 10 4-10 4z"/><path d="M6 11v4c0 1.5 2.7 3 6 3s6-1.5 6-3v-4"/><path d="M22 9v5"/>'],
    '시험·자격증': ['violet', '<circle cx="12" cy="9" r="5"/><path d="M9 13l-1.5 7L12 18l4.5 2L15 13"/>'],

    /* ── 47~52 · 반려·경조사 ── */
    '반려동물': ['yellow', '<circle cx="7" cy="9" r="1.7"/><circle cx="11.5" cy="6.5" r="1.7"/><circle cx="16" cy="8.5" r="1.7"/><path d="M12 12c3 0 6 2.6 6 5.2 0 1.7-1.3 2.8-2.8 2.8-1.2 0-2-.6-3.2-.6s-2 .6-3.2.6C7.3 20 6 18.9 6 17.2 6 14.6 9 12 12 12z"/>'],
    '펫병원·미용': ['amber', '<circle cx="8" cy="9" r="1.5"/><circle cx="12" cy="6.5" r="1.5"/><circle cx="16" cy="9" r="1.5"/><path d="M12 12c2.6 0 5 2.2 5 4.4 0 1.5-1.1 2.4-2.4 2.4-1 0-1.8-.5-2.6-.5s-1.6.5-2.6.5C8.1 18.8 7 17.9 7 16.4 7 14.2 9.4 12 12 12z"/><path d="M20 3v4M18 5h4"/>'],
    '경조사·선물': ['purple', '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M12 9v11M4 13h16"/><path d="M12 9c-2-4-6-4-6-1.5S10 9 12 9zM12 9c2-4 6-4 6-1.5S14 9 12 9z"/>'],
    '축의·조의금': ['rose', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 8l9 6 9-6"/>'],
    '모임·회비': ['sky', '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 5.5a3 3 0 0 1 0 5.5"/><path d="M18 14.5a6 6 0 0 1 3 5.5"/>'],
    '기부·후원': ['rose', '<path d="M12 20s-7-4.4-7-9.5A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7 3.5C19 15.6 12 20 12 20z"/>'],

    /* ── 53~60 · 금융·업무·기타 ── */
    '세금·금융': ['slate', '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'],
    '대출이자·수수료': ['brown', '<path d="M19 5L5 19"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>'],
    '관공서·과태료': ['teal', '<path d="M3 9l9-6 9 6z"/><path d="M5 9v8M9.5 9v8M14.5 9v8M19 9v8"/><path d="M3 20h18"/>'],
    '법률·세무': ['indigo', '<path d="M12 4v16"/><path d="M6 20h12"/><path d="M5 8h14"/><path d="M5 8l-2.5 5a2.5 2.5 0 0 0 5 0z"/><path d="M19 8l-2.5 5a2.5 2.5 0 0 0 5 0z"/>'],
    '위약금·취소수수료': ['red', '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'],
    '업무·부업': ['blue', '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/><path d="M3 12h18"/>'],
    '용돈': ['yellow', '<circle cx="12" cy="12" r="9"/><path d="M8 8l2 8 2-6 2 6 2-8"/><path d="M8 12h8"/>'],
    '기타': ['gray', '<circle cx="12" cy="12" r="9"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>'],

    /* ── 이전 카테고리 호환 ── */
    '고정비': ['slate', '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="M9 15l2 2 4-4"/>'],
    '교통·주유': ['orange', '<rect x="4" y="4" width="10" height="17" rx="1.5"/><path d="M8 21v-6h2v6"/><path d="M14 9h1.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V9l-3-3"/>'],
    '생활·마트': ['mint', '<circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/><path d="M3 4h2l2.4 10.5h10.2L20 7H6.4"/>'],
    '차량·유지': ['blue', '<path d="M5 11l1.6-4.2A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.3L19 11l2 1v4h-2.5v-2h-13v2H3v-4z"/><circle cx="7.5" cy="14" r="1.4"/><circle cx="16.5" cy="14" r="1.4"/>'],
    '의료·건강': ['teal', '<path d="M12 20s-7-4.4-7-9.5A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7 3.5C19 15.6 12 20 12 20z"/><path d="M8 12h2l1-2 2 4 1-2h2"/>'],

    /* ── 대분류 12종 (도넛 조각·헤더용 · 키는 '@대분류') ── */
    '@식비·외식': ['red', '<path d="M4 12h16"/><path d="M5 12a7 7 0 0 0 14 0"/><path d="M9 4c0 2 1.2 2 1.2 4"/><path d="M13.8 4c0 2 1.2 2 1.2 4"/>'],
    '@주거·생활': ['blue', '<path d="M4 11l8-7 8 7"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/>'],
    '@통신·구독': ['indigo', '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10.5 6h3M11 18h2"/>'],
    '@차량·교통': ['sky', '<path d="M5 11l1.6-4.2A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.3L19 11l2 1v4h-2.5v-2h-13v2H3v-4z"/><circle cx="7.5" cy="14" r="1.4"/><circle cx="16.5" cy="14" r="1.4"/>'],
    '@쇼핑·뷰티': ['pink', '<path d="M6 8h12l1 12H5z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'],
    '@의료·건강': ['teal', '<path d="M12 20s-7-4.4-7-9.5A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7 3.5C19 15.6 12 20 12 20z"/><path d="M8 12h2l1-2 2 4 1-2h2"/>'],
    '@보험·금융': ['mint', '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>'],
    '@여가·여행': ['purple', '<path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 7v10"/>'],
    '@교육·자기계발': ['brown', '<path d="M4 5.5A2 2 0 0 1 6 3.5h5.5v15H6a2 2 0 0 0-2 2z"/><path d="M20 5.5a2 2 0 0 0-2-2h-5.5v15H18a2 2 0 0 1 2 2z"/>'],
    '@반려동물': ['amber', '<circle cx="7" cy="9" r="1.7"/><circle cx="11.5" cy="6.5" r="1.7"/><circle cx="16" cy="8.5" r="1.7"/><path d="M12 12c3 0 6 2.6 6 5.2 0 1.7-1.3 2.8-2.8 2.8-1.2 0-2-.6-3.2-.6s-2 .6-3.2.6C7.3 20 6 18.9 6 17.2 6 14.6 9 12 12 12z"/>'],
    '@경조사·모임': ['rose', '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M4 13h16M12 9v11"/><path d="M12 9c-1.5-3-5-4-5-1.5S10 9 12 9c1.5-3 5-4 5-1.5S14 9 12 9z"/>'],
    '@업무·기타': ['slate', '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'],

    /* ── 수입·저축 등 비지출 기본 ── */
    '@기본': ['gray', '<path d="M4 12h16M12 4v16"/><circle cx="12" cy="12" r="9"/>'],
    '@수입': ['green', '<path d="M12 20V6M6 12l6-6 6 6"/><path d="M5 20h14"/>'],
    '@저축': ['blue', '<path d="M4 12a8 8 0 0 1 16 0v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M8 12h8M12 9v6"/>']
  };

  // 지출 60종 (이전 카테고리 5종은 배지 호환용으로만 둔다 — 자주 쓰는 목록에는 60종만)
  var CAT60 = ['식비', '카페·간식', '배달·외식', '편의점', '술·유흥', '베이커리·디저트', '식재료·반찬',
    '주거·월세', '공과금·관리비', '통신비', '구독·OTT', '생필품·마트', '세탁·수선', '가구·인테리어', '가전·디지털', '식물·원예', '집수리·청소', '택배·우편', '육아·가족', '사진·인쇄',
    '주유·충전', '세차·정비', '주차', '통행료', '대중교통·택시', '항공·철도',
    '쇼핑', '의류·잡화', '화장품·뷰티', '미용·관리',
    '보험', '병원·진료', '약국', '치과', '영양제·건강식품', '안경·렌즈', '운동·헬스',
    '여가·문화', '영화·공연', '취미·레저', '캠핑·아웃도어', '게임·앱결제', '여행·숙박', '도서·문구', '교육·자기계발', '시험·자격증',
    '반려동물', '펫병원·미용', '경조사·선물', '축의·조의금', '모임·회비', '기부·후원',
    '세금·금융', '대출이자·수수료', '관공서·과태료', '법률·세무', '위약금·취소수수료', '업무·부업', '용돈', '기타'];
  var ALIAS = {
    '급여': '@수입', '부수입·기타수입': '@수입', '이체': '@기본',
    '적금·청약': '@저축', '청년미래적금': '@저축', '청약': '@저축', '투자·ISA': '@저축'
  };

  function defOf(name) {
    var n = String(name == null ? '' : name).trim();
    if (DEFS[n]) return { pal: PAL[DEFS[n][0]] || PAL.gray, svg: DEFS[n][1], key: n };
    if (ALIAS[n] && DEFS[ALIAS[n]]) return { pal: PAL[DEFS[ALIAS[n]][0]] || PAL.gray, svg: DEFS[ALIAS[n]][1], key: ALIAS[n] };
    var macroKey = '@' + n;
    if (DEFS[macroKey]) return { pal: PAL[DEFS[macroKey][0]] || PAL.gray, svg: DEFS[macroKey][1], key: macroKey };
    if (n === '수입') return { pal: PAL[DEFS['@수입'][0]], svg: DEFS['@수입'][1], key: '@수입' };
    return { pal: PAL[DEFS['@기본'][0]], svg: DEFS['@기본'][1], key: '@기본' };
  }

  function escAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /** 카테고리 메타(팔레트·아이콘 SVG) */
  function meta(name) {
    var d = defOf(name);
    return { name: String(name == null ? '' : name), bg: d.pal.bg, fg: d.pal.fg, svg: d.svg, key: d.key };
  }

  /**
   * 🎨 둥근 파스텔 배지 + 라인 SVG 아이콘 HTML
   *   opts.size  배지 한 변(px, 기본 24) · opts.cls 추가 클래스 · opts.title 툴팁
   */
  function renderCatChipIcon(name, opts) {
    opts = opts || {};
    var m = meta(name);
    var size = Math.max(14, Math.round(Number(opts.size) || 24));
    var svgPx = Math.round(size * 0.62);
    var cls = 'ccc-badge' + (opts.cls ? ' ' + opts.cls : '');
    return '<span class="' + escAttr(cls) + '" aria-hidden="true" data-cat-icon="' + escAttr(m.name) + '"' +
      (opts.title ? ' title="' + escAttr(opts.title) + '"' : '') +
      ' style="--ccc-bg:' + m.bg + ';--ccc-fg:' + m.fg + ';width:' + size + 'px;height:' + size + 'px;">' +
      '<svg viewBox="0 0 24 24" width="' + svgPx + '" height="' + svgPx + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">' +
      m.svg + '</svg></span>';
  }

  /** 도넛 바깥쪽 원형 배지용 인라인 SVG 그룹 (cx, cy, r=배지 반지름) */
  function badgeSvg(name, cx, cy, r, opts) {
    opts = opts || {};
    var m = meta(name);
    var rr = Math.max(8, Number(r) || 16);
    var d = rr * 1.08;                       // 아이콘 한 변(지름의 약 54%)
    var sc = d / 24;
    var x = Number(cx) - d / 2, y = Number(cy) - d / 2;
    var ring = opts.selected ? (' stroke="' + m.fg + '" stroke-opacity=".85" stroke-width="1.5"') : (' stroke="' + m.fg + '" stroke-opacity=".22" stroke-width="1"');
    return '<circle cx="' + Number(cx).toFixed(1) + '" cy="' + Number(cy).toFixed(1) + '" r="' + rr + '" fill="' + m.bg + '"' + ring + '/>' +
      '<g transform="translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') scale(' + sc.toFixed(4) + ')" fill="none" stroke="' + m.fg + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + m.svg + '</g>';
  }

  /* ============================================================
   * ⭐ 자주 쓰는 카테고리 — 최근·빈도 자동 정렬 (최대 8개)
   * ============================================================ */
  var USAGE_KEY = 'cat_usage_v1';

  function readUsage() {
    try {
      var raw = localStorage.getItem(USAGE_KEY);
      var o = raw ? JSON.parse(raw) : null;
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function writeUsage(o) {
    try { localStorage.setItem(USAGE_KEY, JSON.stringify(o)); } catch (e) {}
  }
  /** 지출 저장·수정 때마다 사용 횟수·최근 시각을 기록한다 */
  function bumpUsage(name, ts) {
    var n = String(name == null ? '' : name).trim();
    if (!n || !DEFS[n]) return;
    var o = readUsage();
    var cur = o[n] && typeof o[n] === 'object' ? o[n] : { n: 0, t: 0 };
    cur.n = (Number(cur.n) || 0) + 1;
    cur.t = Number(ts) || Date.now();
    o[n] = cur;
    writeUsage(o);
  }
  /** 기존 기록이 있으면 사용 횟수를 한 번만 채워 넣는다(기록이 없는 새 설치에서는 아무것도 안 함) */
  function seedUsageFromTxs(txs) {
    try {
      var o = readUsage();
      if (Object.keys(o).length) return;
      var now = Date.now();
      (txs || []).forEach(function (t, i) {
        if (!t || t.type !== '지출' && (t.type || '지출') !== '지출') return;
        var c = String(t.category || '').trim();
        if (!c || !DEFS[c]) return;
        var cur = o[c] || { n: 0, t: 0 };
        cur.n += 1;
        var ts = Date.parse(String(t.date || '').slice(0, 10));
        cur.t = Math.max(cur.t, ts ? ts + i : now - 1000 * 60 * (i + 1));
        o[c] = cur;
      });
      writeUsage(o);
    } catch (e) {}
  }
  /** 최근·자주 쓴 카테고리 — 사용 기록이 있는 카테고리만, 최대 max(기본 8)개 */
  function recentCategories(max) {
    var lim = Math.max(1, Number(max) || 8);
    var o = readUsage();
    var now = Date.now();
    var list = Object.keys(o).filter(function (k) { return CAT60.indexOf(k) >= 0 && Number(o[k] && o[k].n) > 0; }).map(function (k) {
      var n = Number(o[k].n) || 0;
      var t = Number(o[k].t) || 0;
      var days = t ? Math.max(0, (now - t) / 86400000) : 9999;
      var recency = days <= 1 ? 6 : (days <= 3 ? 4 : (days <= 14 ? 2 : (days <= 45 ? 1 : 0)));
      return { name: k, n: n, t: t, score: n * 2 + recency };
    });
    list.sort(function (a, b) { return (b.score - a.score) || (b.t - a.t) || (b.n - a.n); });
    return list.slice(0, lim).map(function (x) { return x.name; });
  }

  window.WooriCatChips = {
    version: '1.0.0',
    PAL: PAL,
    CAT60: CAT60,
    DEFS: DEFS,
    meta: meta,
    has: function (name) { return !!DEFS[String(name == null ? '' : name).trim()]; },
    renderCatChipIcon: renderCatChipIcon,
    badgeSvg: badgeSvg,
    bumpUsage: bumpUsage,
    seedUsageFromTxs: seedUsageFromTxs,
    recentCategories: recentCategories,
    USAGE_KEY: USAGE_KEY
  };
})();
