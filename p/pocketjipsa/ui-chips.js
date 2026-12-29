/* ============================================================
 * 포켓집사 — 🎨 앱 전체 파스텔 벡터 칩·아이콘 통일 (2026-12-26)
 * ------------------------------------------------------------
 * · 카테고리 60종 칩(category-chips.js)과 같은 디자인 시스템
 *   - 톤온톤 파스텔 둥근 배지(크림·세이지 민트 톤) + 라인 벡터 SVG
 *   - viewBox 0 0 24 24 · stroke-width 1.8 · round cap/join · fill none
 * · 대상
 *   - 상단 메인 탭 12종(+학습 규칙·AI 자동) — 사용자가 직접 바꾼 탭 이모지는 존중
 *   - 반려동물 종류(고양이 / 강아지 / 기타) 연동 상단 탭 아이콘
 *     (기타: 토끼·햄스터·새·물고기·거북이 중 선택 · 미선택 시 기본 발바닥)
 *   - 냉장고·팬트리·살림 세부 칩 (냉장실·냉동실·신선·야채·주방·위생·세탁·청소·욕실·생활·비상식량·반려용품)
 *   - 상단 도구 버튼·카드 제목 아이콘 (우리 아이 프로필·예방접종·병원 수첩·몸무게 변화·병원·진료 기록·검색·잠금·말로 자동 기록·AI 자동)
 * · 사용법: <span data-uic="tool_search" data-uic-size="16"></span> → hydrate() 가 배지로 채운다
 * ============================================================ */
(function () {
  'use strict';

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

  /* 아이콘 정의: [팔레트키, viewBox 24×24 SVG 내부(선 전용, fill 없음)] */
  var DEFS = {
    /* ── 상단 메인 탭 12종 ── */
    tab_ledger:    ['teal',   '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18"/><path d="M12 8h4M12 12h4M12 16h2"/>'],
    tab_subs:      ['teal',   '<path d="M4 12a8 8 0 0 1 13.6-5.7"/><path d="M18 3v4h-4"/><path d="M20 12a8 8 0 0 1-13.6 5.7"/><path d="M6 21v-4h4"/>'],
    tab_plan:      ['green',  '<path d="M4 20h16"/><rect x="6" y="12" width="3" height="6" rx="1"/><rect x="11" y="8" width="3" height="10" rx="1"/><rect x="16" y="4" width="3" height="14" rx="1"/>'],
    tab_asset:     ['indigo', '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M3 12.5h18"/><path d="M12 11.5v2"/>'],
    tab_ins:       ['forest', '<path d="M12 3l7 3v5.2c0 4.3-2.9 7.7-7 9.8-4.1-2.1-7-5.5-7-9.8V6z"/><path d="M9 12.2l2 2 4-4.2"/>'],
    tab_fridge:    ['sky',    '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M6 10h12"/><path d="M9 6.5v1.8M9 13v2.5"/>'],
    tab_pantry:    ['amber',  '<rect x="4" y="4" width="16" height="5" rx="1.5"/><rect x="5.5" y="9" width="13" height="11" rx="1.5"/><path d="M10 13h4"/>'],
    tab_med:       ['pink',   '<rect x="3.5" y="9" width="17" height="6" rx="3" transform="rotate(-35 12 12)"/><path d="M9.4 9.4l5.2 5.2"/>'],
    tab_tax:       ['slate',  '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/><path d="M15.5 15.5l2 2M17.5 15.5l-2 2"/>'],
    tab_car:       ['blue',   '<path d="M4 15l1.6-4.4A2.2 2.2 0 0 1 7.7 9h8.6a2.2 2.2 0 0 1 2.1 1.6L20 15"/><path d="M3 15h18v3h-2.5v-1.5h-13V18H3z"/><circle cx="7.5" cy="15" r="1.2"/><circle cx="16.5" cy="15" r="1.2"/>'],
    tab_home:      ['purple', '<path d="M3.5 11L12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5.5h4V20"/>'],
    tab_gamja:     ['yellow', '<path d="M5 9l1-4 4 2.2h4L18 5l1 4v5.5c0 3.3-3 6-7 6s-7-2.7-7-6z"/><path d="M9 12h.01M15 12h.01"/><path d="M10.5 15.2c1 .7 2 .7 3 0"/><path d="M3.5 12.5h2M18.5 12.5h2"/>'],
    tab_events:    ['rose',   '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M12 9v11M4 13h16"/><path d="M12 9c-2-4-6-4-6-1.5S10 9 12 9zM12 9c2-4 6-4 6-1.5S14 9 12 9z"/>'],
    tab_ai_rules:  ['violet', '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-1 5.8V15a3 3 0 0 0 3 3h1.5V4z"/><path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 1 5.8V15a3 3 0 0 1-3 3h-1.5V4z"/><path d="M12 4v18"/><path d="M8.5 9h1.5M14 9h1.5M8.5 14h1.5M14 14h1.5"/>'],
    tab_ai_capture:['orange', '<path d="M3 8.5h3.2l1.4-2h8.8l1.4 2H20a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="14" r="3.4"/><path d="M18 3l.5 1.5L20 5l-1.5.5L18 7l-.5-1.5L16 5l1.5-.5z"/>'],
    tab_alerts:    ['amber',  '<path d="M6 17V11a6 6 0 0 1 12 0v6"/><path d="M4.5 17h15"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/><path d="M12 4V3"/>'],

    /* ── 반려동물 종류 ── */
    pet_cat:    ['yellow', '<path d="M5 9l1-4 4 2.2h4L18 5l1 4v5.5c0 3.3-3 6-7 6s-7-2.7-7-6z"/><path d="M9 12h.01M15 12h.01"/><path d="M10.5 15.2c1 .7 2 .7 3 0"/><path d="M3.5 12.5h2M18.5 12.5h2"/>'],
    pet_dog:    ['coral',  '<path d="M7 8c-2.5-.5-3.5 1.5-3.5 4S5 17 7 17"/><path d="M17 8c2.5-.5 3.5 1.5 3.5 4S19 17 17 17"/><path d="M7 8.5C7 5.5 9.5 4 12 4s5 1.5 5 4.5v5c0 3.3-2.2 5.5-5 5.5s-5-2.2-5-5.5z"/><circle cx="10" cy="11.5" r=".8"/><circle cx="14" cy="11.5" r=".8"/><path d="M11 15h2l-1 1.4z"/>'],
    pet_paw:    ['yellow', '<circle cx="7" cy="9" r="1.7"/><circle cx="11.5" cy="6.5" r="1.7"/><circle cx="16" cy="8.5" r="1.7"/><path d="M12 12c3 0 6 2.6 6 5.2 0 1.7-1.3 2.8-2.8 2.8-1.2 0-2-.6-3.2-.6s-2 .6-3.2.6C7.3 20 6 18.9 6 17.2 6 14.6 9 12 12 12z"/>'],
    pet_rabbit: ['pink',   '<path d="M9 9V4.5C9 3 10 2.5 10.7 3.5 11.5 4.6 11.5 7 11.5 9"/><path d="M14 9c0-2 0-4.4.8-5.5.7-1 1.7-.5 1.7 1V9"/><path d="M6 13c0-3 2.5-5 6-5s6 2 6 5c0 3.5-2.5 6-6 6s-6-2.5-6-6z"/><path d="M9.5 13h.01M14.5 13h.01"/><path d="M11 15.5h2"/>'],
    pet_hamster:['orange', '<circle cx="12" cy="13" r="7"/><circle cx="6.5" cy="7.5" r="2.2"/><circle cx="17.5" cy="7.5" r="2.2"/><path d="M9 12.5h.01M15 12.5h.01"/><path d="M10 16c1.2.8 2.8.8 4 0"/><path d="M7 15.5l1.5.5M17 15.5l-1.5.5"/>'],
    pet_bird:   ['sky',    '<path d="M5 13c0-4 3-7 7-7 4 0 7 3 7 7 0 3.5-2.2 6-5 7l-2-2-2 2c-1.5-.5-3-1.5-4-3"/><path d="M18 11l2.5 1.5L18 14"/><circle cx="15" cy="10.5" r=".8"/><path d="M8 19l-2 2M12 20v2"/>'],
    pet_fish:   ['cyan',   '<path d="M4 12c2.5-3.5 5.5-5 9-5 3.5 0 6 2 7 5-1 3-3.5 5-7 5-3.5 0-6.5-1.5-9-5z"/><path d="M4 12l-2-3v6z"/><circle cx="15.5" cy="11" r=".8"/><path d="M10 9.5c1 1.5 1 3.5 0 5"/>'],
    pet_turtle: ['green',  '<path d="M4 14c0-4 3.5-7 8-7s8 3 8 7"/><path d="M4 14h16"/><path d="M18 14c1.5 0 2.5.8 2.5 2H17"/><circle cx="19.5" cy="15.2" r=".6"/><path d="M7 14v3M12 14v3M17 14v3"/><path d="M9 10l3 2 3-2M12 12v2"/>'],

    /* ── 냉장고·팬트리·살림 세부 칩 ── */
    zone_fridge:  ['sky',    '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M6 10h12"/><path d="M9 6.5v1.8M9 13v2.5"/>'],
    zone_freezer: ['indigo', '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/><path d="M10 5l2 1.5L14 5M10 19l2-1.5 2 1.5M5 9.5l.4 2.5-2 1.2M19 14.5l-.4-2.5 2-1.2M5 14.5l.4-2.5-2-1.2M19 9.5l-.4 2.5 2 1.2"/>'],
    zone_fresh:   ['green',  '<path d="M13.5 5.5c3 0 5 2 5 5-2.5 3-8 7.5-11.5 9l-1.5-1.5c1.5-3.5 5.5-9 8-12.5z"/><path d="M16 4l1-2M18 6l2-1M15 6l1.5-1.5"/><path d="M8.5 15.5l2.5 2.5M11 12l2 2M13.5 9l2 2"/>'],
    zone_kitchen: ['slate',  '<path d="M4 12.5h10a4 4 0 0 1-8 0"/><path d="M14 12.5l6-3"/><path d="M17 5l.5 1.5L19 7l-1.5.5L17 9l-.5-1.5L15 7l1.5-.5z"/><path d="M6 19h12"/>'],
    zone_laundry: ['cyan',   '<rect x="4" y="3" width="16" height="18" rx="2.5"/><circle cx="12" cy="13" r="4.2"/><path d="M8 13c1-1 2-1 4 0s3 1 4 0"/><path d="M7.5 6.8h.01M10.5 6.8h.01"/>'],
    zone_bath:    ['sky',    '<path d="M5 10V7a2.5 2.5 0 0 1 5 0v1"/><path d="M5 10h10l-2.5 4h-4z"/><path d="M8 17v2M11 16.5l-1 2.5M6 18.5l1 1.5"/>'],
    zone_food:    ['orange', '<rect x="3.5" y="8" width="17" height="11" rx="1.5"/><path d="M3.5 11.5h17"/><path d="M8 8V5.5h8V8"/><path d="M10 14.5h4"/>'],
    zone_pet:     ['yellow', '<circle cx="7" cy="9" r="1.7"/><circle cx="11.5" cy="6.5" r="1.7"/><circle cx="16" cy="8.5" r="1.7"/><path d="M12 12c3 0 6 2.6 6 5.2 0 1.7-1.3 2.8-2.8 2.8-1.2 0-2-.6-3.2-.6s-2 .6-3.2.6C7.3 20 6 18.9 6 17.2 6 14.6 9 12 12 12z"/>'],
    zone_etc:     ['slate',  '<path d="M14.5 6.5l3-3a4 4 0 0 0-5 5L4 17l3 3 8.5-8.5a4 4 0 0 0 5-5l-3 3z"/><path d="M5.5 18.5l1 1"/>'],
    zone_urgent:  ['red',    '<path d="M12 3c1 3 4 4.5 5.5 7.5A6 6 0 0 1 12 20a6 6 0 0 1-5.5-9.5C7 9 8.5 8 9 6c1 1.5 1.5 2.5 2 3.5.5-2 .5-4 1-6.5z"/>'],
    zone_low:     ['amber',  '<path d="M12 4l8.5 15h-17z"/><path d="M12 10v4M12 16.6h.01"/>'],
    zone_all:     ['gray',   '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>'],
    zone_pantry:  ['kraft',  '<path d="M7 8h10l-1 12H8z"/><path d="M6 8h12"/><path d="M9 8V5.5h6V8"/><path d="M10 12.5h4M10 16h4"/>'],
    zone_kimchi:  ['forest', '<path d="M12 20c-4 0-7-3-7-7 4 0 7 2 7 7z"/><path d="M12 20c4 0 7-3 7-7-4 0-7 2-7 7z"/><path d="M12 20V9"/><path d="M12 9c0-3 2-5 4.5-5 0 3-2 5-4.5 5z"/>'],

    /* ── 구성원(가족·프로필) 파스텔 인물 아이콘 8종 — 👨/👩/👤 대체 (2026-12-28) ── */
    prof_sky:      ['sky',    '<circle cx="12" cy="8.5" r="3.3"/><path d="M5 20c.5-3.5 3.2-5.6 7-5.6s6.5 2.1 7 5.6"/>'],
    prof_rose:     ['rose',   '<circle cx="12" cy="8.5" r="3.3"/><path d="M5 20c.5-3.5 3.2-5.6 7-5.6s6.5 2.1 7 5.6"/>'],
    prof_mint:     ['mint',   '<circle cx="12" cy="8.5" r="3.3"/><path d="M5 20c.5-3.5 3.2-5.6 7-5.6s6.5 2.1 7 5.6"/>'],
    prof_amber:    ['amber',  '<circle cx="12" cy="8.5" r="3.3"/><path d="M5 20c.5-3.5 3.2-5.6 7-5.6s6.5 2.1 7 5.6"/>'],
    prof_purple:   ['purple', '<circle cx="12" cy="8.5" r="3.3"/><path d="M5 20c.5-3.5 3.2-5.6 7-5.6s6.5 2.1 7 5.6"/>'],
    prof_green:    ['green',  '<circle cx="12" cy="8.5" r="3.3"/><path d="M5 20c.5-3.5 3.2-5.6 7-5.6s6.5 2.1 7 5.6"/>'],
    prof_coral:    ['coral',  '<circle cx="12" cy="8.5" r="3.3"/><path d="M5 20c.5-3.5 3.2-5.6 7-5.6s6.5 2.1 7 5.6"/>'],
    prof_teal:     ['teal',   '<circle cx="12" cy="8.5" r="3.3"/><path d="M5 20c.5-3.5 3.2-5.6 7-5.6s6.5 2.1 7 5.6"/>'],

    /* ── 상단 도구 버튼·카드 제목 아이콘 ── */
    tool_profile: ['yellow', '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="1.8"/><path d="M6 16c.8-1.3 2-2 3-2s2.2.7 3 2"/><path d="M14.5 10h3.5M14.5 13h3.5"/>'],
    tool_vaccine: ['blue',   '<path d="M5 4a1.5 1.5 0 0 1 1.5-1.5H17A1.5 1.5 0 0 1 18.5 4v16a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 20z"/><path d="M8 4v17"/><path d="M11 9h4M11 12h4"/><path d="M19.5 8.5l1 1M20 9l-3.5 3.5-1.5-1.5L18.5 7.5z"/>'],
    tool_weight:  ['teal',   '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 5l1.5-2h5L16 5"/><path d="M12 10v3l2 1.5"/><path d="M8 17h8"/>'],
    tool_hospital:['mint',   '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M12 9v5M9.5 11.5h5"/><path d="M8.5 17.5h3"/>'],
    tool_fund:    ['green',  '<path d="M3.5 10l8.5-5 8.5 5"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8"/><path d="M3 20h18"/><path d="M12 12v3M10.5 13.5h3"/>'],
    tool_supply:  ['orange', '<path d="M4 12h16a8 8 0 0 1-16 0z"/><path d="M8 20h8"/><path d="M9 8c1-1.5 2-2 3-2s2 .5 3 2"/>'],
    tool_map:     ['green',  '<path d="M3.5 6.5L9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/>'],
    tool_cart:    ['mint',   '<circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/><path d="M3 4h2l2.4 10.5h10.2L20 7H6.4"/>'],
    tool_search:  ['sky',    '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'],
    tool_lock:    ['purple', '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.5v2.5"/>'],
    tool_voice:   ['green',  '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21M8.5 21h7"/>'],
    tool_ai:      ['amber',  '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>'],
    tool_receipt: ['teal',   '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5L10 21l-2-1.5L6 21z"/><path d="M9 8h6M9 12h6M9 16h3"/>'],
    tool_recipe:  ['orange', '<path d="M4 12.5h10a4 4 0 0 1-8 0"/><path d="M14 12.5l6-3"/><path d="M17 5l.5 1.5L19 7l-1.5.5L17 9l-.5-1.5L15 7l1.5-.5z"/><path d="M6 19h12"/>'],
    tool_camera:  ['orange', '<path d="M3 8.5h3.2l1.4-2h8.8l1.4 2H20a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="14" r="3.4"/>'],
    tool_snow:    ['indigo', '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/>'],
    tool_trash:   ['gray',   '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>'],
    tool_check:   ['green',  '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.6 2.6L16 9.5"/>'],
    tool_broom:   ['teal',   '<path d="M14 4l6 6"/><path d="M12 6l6 6-4 2-4-4z"/><path d="M10 10l-2 3M7 12l-2 6M11 14l-2 5M15 16l-2 4"/>'],
    tool_bell:    ['amber',  '<path d="M6 17V11a6 6 0 0 1 12 0v6"/><path d="M4.5 17h15"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>'],
    tool_shop:    ['green',  '<circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/><path d="M3 4h2l2.4 10.5h10.2L20 7H6.4"/>'],
    tool_add:     ['mint',   '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>'],
    tool_fixed:   ['slate',  '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="M9 15l2 2 4-4"/>'],
    tool_save:    ['green',  '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h8V3"/><path d="M8 21v-7h8v7"/>'],
    tool_ai_bolt: ['amber',  '<path d="M13 3L5 13h6l-1 8 8-11h-6z"/>']
    ,tool_undo:    ['teal',   '<path d="M9 6L4 11l5 5"/><path d="M4 11h9.5a5.5 5.5 0 0 1 0 11H10"/>'],
    tool_edit:    ['sky',    '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/><path d="M4 20l.8-4"/>'],
    tool_today:   ['green',  '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="M9 14.5h2v2H9z"/>'],
    tool_clock:   ['slate',  '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'],
    tool_menu:    ['mint',   '<path d="M5 7h14M5 12h14M5 17h14"/>'],
    tool_fingerprint: ['green', '<path d="M5.5 11.5a6.5 6.5 0 0 1 13 0"/><path d="M8.3 12.2a3.7 3.7 0 0 1 7.4 0v1.6"/><path d="M11 12.2v2.8a6.5 6.5 0 0 0 .9 3.4"/><path d="M8.2 14.8a7 7 0 0 0 1.1 4.1"/><path d="M14.8 14.8v.6c0 1.5-.3 2.9-.9 4.1"/>'],
  };

  function escAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function defOf(key) {
    var k = String(key == null ? '' : key).trim();
    if (DEFS[k]) return DEFS[k];
    return DEFS.zone_all;
  }

  /** 파스텔 둥근 배지 + 라인 벡터 SVG HTML */
  function icon(key, opts) {
    opts = opts || {};
    var d = defOf(key);
    var pal = PAL[d[0]] || PAL.gray;
    var size = Math.max(12, Math.round(Number(opts.size) || 20));
    var px = Math.round(size * 0.66);
    var cls = 'uic-badge' + (opts.cls ? ' ' + opts.cls : '');
    return '<span class="' + escAttr(cls) + '" aria-hidden="true" data-uic-key="' + escAttr(key) + '"' +
      ' style="--uic-bg:' + pal.bg + ';--uic-fg:' + pal.fg + ';width:' + size + 'px;height:' + size + 'px;">' +
      '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">' +
      d[1] + '</svg></span>';
  }

  /* ============================================================
   * 상단 탭 라벨 — 기본은 톤온톤 SVG · 사용자가 직접 바꾼 이모지는 존중
   * ============================================================ */
  var DEFAULT_TAB_NAMES = {
    ai_rules: '🧠 학습 규칙',
    ai_capture: '📸 AI 사진·캡처 자동 입력',
    ledger: '📒 가계부',
    fridge: '🧊 냉장·식재료',
    pantry: '📦 팬트리·창고',
    gamja: '🐱 애완동물',
    subs: '🔁 구독·고정비',
    events: '🎁 경조사·모임',
    car: '🚗 차량 관리',
    home: '🏠 우리집·계약',
    asset: '💼 자산·주식',
    ins: '🛡️ 보험',
    tax: '🧾 연말정산',
    med: '💊 약·영양제'
  };
  var TAB_ICON = {
    ai_rules: 'tab_ai_rules', ai_capture: 'tab_ai_capture', ledger: 'tab_ledger', fridge: 'tab_fridge',
    pantry: 'tab_pantry', gamja: 'tab_gamja', subs: 'tab_subs', events: 'tab_events', car: 'tab_car',
    home: 'tab_home', asset: 'tab_asset', ins: 'tab_ins', tax: 'tab_tax', med: 'tab_med', alerts: 'tab_alerts'
  };
  var PET_ICON_CHOICES = [
    { value: '토끼', key: 'pet_rabbit' },
    { value: '햄스터', key: 'pet_hamster' },
    { value: '새', key: 'pet_bird' },
    { value: '물고기', key: 'pet_fish' },
    { value: '거북이', key: 'pet_turtle' }
  ];
  var PET_ICON_KEY = {};
  PET_ICON_CHOICES.forEach(function (c) { PET_ICON_KEY[c.value] = c.key; });

  function splitEmojiTitle(str, fallback) {
    var s = String(str || fallback || '').trim();
    var m = s.match(/^([\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D]+)\s*(.*)$/u);
    if (m) return { emoji: m[1], title: m[2] || '' };
    return { emoji: '', title: s };
  }
  function readStoredTabName(key) {
    try {
      var raw = localStorage.getItem('hub_tab_names') || localStorage.getItem('hub_names');
      if (!raw) return '';
      var o = JSON.parse(raw);
      return (o && typeof o === 'object' && typeof o[key] === 'string') ? o[key] : '';
    } catch (e) { return ''; }
  }
  /* 🎨 탭별 파스텔 아이콘 선택 (localStorage hub_tab_icons) — 기본은 TAB_ICON · 사용자가 고른 아이콘 */
  var TAB_ICON_STORE_KEY = 'hub_tab_icons';
  function readTabIcons() {
    try { var o = JSON.parse(localStorage.getItem(TAB_ICON_STORE_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
  }
  function defaultTabIconKey(key) {
    if (key === 'gamja') { try { var p = JSON.parse(localStorage.getItem('pet_profile') || 'null') || {}; if (p.species === '강아지') return 'pet_dog'; if (p.species === '기타') return PET_ICON_KEY[p.petIcon] || 'pet_paw'; return 'pet_cat'; } catch (e) { return 'pet_cat'; } }
    return TAB_ICON[key] || 'zone_all';
  }
  function getTabIcon(key) {
    var m = readTabIcons();
    return (m[key] && DEFS[m[key]]) ? m[key] : defaultTabIconKey(key);
  }
  function setTabIcon(key, iconKey) {
    if (!key) return;
    var m = readTabIcons();
    if (iconKey && DEFS[iconKey] && iconKey !== defaultTabIconKey(key)) m[key] = iconKey; else delete m[key];
    try { localStorage.setItem(TAB_ICON_STORE_KEY, JSON.stringify(m)); } catch (e) {}
  }
  function clearTabIcon(key) {
    var m = readTabIcons(); delete m[key];
    try { localStorage.setItem(TAB_ICON_STORE_KEY, JSON.stringify(m)); } catch (e) {}
  }
  /** ✏️ 탭 이름 바꾸기 시트의 파스텔 아이콘 빠른 선택 목록 */
  function tabIconChoices() {
    return ['tab_ledger', 'tab_fridge', 'tab_pantry', 'tab_gamja', 'tab_subs', 'tab_events', 'tab_car', 'tab_home', 'tab_asset', 'tab_ins', 'tab_tax', 'tab_med', 'tab_plan', 'zone_fresh', 'tool_shop', 'tool_voice', 'tool_ai', 'tool_receipt', 'tool_recipe', 'tool_fund', 'pet_cat', 'pet_dog'];
  }
  function isCustomEmoji(key) {
    if (readTabIcons()[key]) return false;
    var stored = readStoredTabName(key);
    if (!stored) return false;
    var cur = splitEmojiTitle(stored, DEFAULT_TAB_NAMES[key]);
    var def = splitEmojiTitle(DEFAULT_TAB_NAMES[key], DEFAULT_TAB_NAMES[key]);
    if (!cur.emoji) return false;
    return cur.emoji !== def.emoji;
  }

  /** 반려동물 프로필 종류·선택 아이콘에 맞는 상단 탭 아이콘 키 */
  function petIconKey() {
    try {
      var p = JSON.parse(localStorage.getItem('pet_profile') || 'null') || {};
      if (p.species === '강아지') return 'pet_dog';
      if (p.species === '기타') return PET_ICON_KEY[p.petIcon] || 'pet_paw';
      return 'pet_cat';
    } catch (e) { return 'pet_cat'; }
  }

  function tabIconKey(key) {
    var ov = readTabIcons()[key];
    if (ov && DEFS[ov]) return ov;
    if (key === 'gamja') return isCustomEmoji('gamja') ? 'tab_gamja' : petIconKey();
    return TAB_ICON[key] || 'zone_all';
  }

  /** 상단 탭 버튼 안 HTML */
  function tabHtml(key, nameStr, opts) {
    opts = opts || {};
    var raw = String(nameStr || '').trim() || DEFAULT_TAB_NAMES[key] || key;
    var part = splitEmojiTitle(raw, DEFAULT_TAB_NAMES[key]);
    var size = Number(opts.size) || 20;
    if (isCustomEmoji(key)) {
      return '<span class="uic-custom-emoji">' + escAttr(part.emoji) + '</span><span class="uic-tab-label">' + escAttr(part.title) + '</span>';
    }
    return icon(tabIconKey(key), { size: size }) + '<span class="uic-tab-label">' + escAttr(part.title) + '</span>';
  }

  /** 히어로 제목용 HTML (아이콘 + 이모지 없는 제목) */
  function headingHtml(key, nameStr, opts) {
    opts = opts || {};
    var raw = String(nameStr || '').trim() || DEFAULT_TAB_NAMES[key] || key;
    var part = splitEmojiTitle(raw, DEFAULT_TAB_NAMES[key]);
    var size = Number(opts.size) || 22;
    if (isCustomEmoji(key)) return escAttr(part.emoji) + ' ' + escAttr(part.title);
    return icon(tabIconKey(key), { size: size, cls: 'uic-heading-icon' }) + ' ' + escAttr(part.title);
  }

  /** [data-uic] 자리를 배지로 채운다 */
  function hydrate(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var nodes = scope.querySelectorAll('[data-uic]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!el || el.getAttribute('data-uic-done') === '1') continue;
      var key = el.getAttribute('data-uic');
      var size = Number(el.getAttribute('data-uic-size')) || 18;
      el.outerHTML = icon(key, { size: size });
    }
    try { injectStyle(); } catch (e) {}
  }

  var STYLE_ID = 'uicStyle';
  function injectStyle() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = '' +
      '.uic-badge{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;border-radius:30%;vertical-align:middle;background:var(--uic-bg);color:var(--uic-fg);line-height:0;box-sizing:border-box;}' +
      '.uic-badge svg{display:block;}' +
      '.hub-tab .uic-badge{width:20px!important;height:20px!important;border-radius:7px;margin-right:1px;}' +
      '.hub-all-menu-btn .uic-badge{width:20px!important;height:20px!important;border-radius:7px;margin-right:1px;}' +
      '.hub-tab{display:inline-flex;align-items:center;gap:5px;}' +
      '.uic-tab-label{display:inline-block;line-height:1.2;}' +
      '.uic-custom-emoji{display:inline-block;line-height:1;}' +
      '.hub-hero-title .uic-badge.uic-heading-icon,.section-title .uic-badge,.ai-step .uic-badge,.hub-hero-title .uic-badge{vertical-align:-4px;margin-right:5px;}' +
      '.section-title{display:flex;align-items:center;gap:0;}' +
      '.pill-chip .uic-badge,.ghost-btn .uic-badge,.btn-soft .uic-badge,.seg-btn .uic-badge,.add-btn .uic-badge,.cal-add-mini .uic-badge,.hero-help-btn .uic-badge,.fz-type-chip .uic-badge,.hub-stat .uic-badge{width:16px!important;height:16px!important;border-radius:5px;margin-right:4px;}' +
      '.pill-chip{display:inline-flex;align-items:center;}' +
      '.cal-add-mini{display:inline-flex;align-items:center;justify-content:center;text-align:center;}' +
      '.ghost-btn,.add-btn,.btn-soft,.hero-help-btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;}' +
      '.uic-label{display:inline-block;vertical-align:middle;}' +
      '.uic-search-wrap{position:relative;display:flex;align-items:center;flex:1;min-width:0;}' +
      '.uic-search-wrap .uic-badge{position:absolute;left:10px;top:50%;transform:translateY(-50%);pointer-events:none;z-index:1;}' +
      '.uic-search-wrap > input{padding-left:36px!important;flex:1;min-width:0;}';
    document.head.appendChild(st);
  }

  /* ============================================================
   * 👤 구성원 프로필 파스텔 아이콘 (2026-12-28)
   *   · 구성원별로 고른 아이콘을 localStorage 'people_icons_v1' { 이름: 아이콘키 } 에 저장
   *   · 지정이 없으면 people_names 순서대로 기본 파스텔 색을 돌려 쓴다
   * ============================================================ */
  var PERSON_ICON_STORE_KEY = 'people_icons_v1';
  var PERSON_ICON_ORDER = ['prof_sky', 'prof_rose', 'prof_mint', 'prof_amber', 'prof_purple', 'prof_green', 'prof_coral', 'prof_teal'];
  function readPersonIcons() {
    try { var o = JSON.parse(localStorage.getItem(PERSON_ICON_STORE_KEY) || '{}'); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; } catch (e) { return {}; }
  }
  function writePersonIcons(o) { try { localStorage.setItem(PERSON_ICON_STORE_KEY, JSON.stringify(o || {})); } catch (e) {} }
  function peopleListSafe() {
    try { var a = JSON.parse(localStorage.getItem('people_names') || 'null'); if (Array.isArray(a) && a.length) return a.map(function (x) { return String(x == null ? '' : x).trim(); }).filter(Boolean); } catch (e) {}
    return [];
  }
  function defaultPersonIconKey(idx) {
    var i = Number(idx); if (!isFinite(i) || i < 0) i = 0;
    return PERSON_ICON_ORDER[((i % PERSON_ICON_ORDER.length) + PERSON_ICON_ORDER.length) % PERSON_ICON_ORDER.length];
  }
  function personIconKey(name, idx) {
    var nm = String(name == null ? '' : name).trim();
    var m = readPersonIcons();
    if (nm && m[nm] && DEFS[m[nm]]) return m[nm];
    if ((idx == null || idx < 0) && nm) { var arr = peopleListSafe(); idx = arr.indexOf(nm); if (idx < 0) idx = 0; }
    return defaultPersonIconKey(idx || 0);
  }
  /** 구성원 이름·순번에 맞는 파스텔 인물 아이콘 HTML */
  function personIcon(name, idx, size) { return icon(personIconKey(name, idx), { size: size || 16 }); }
  function setPersonIcon(name, key) {
    var nm = String(name == null ? '' : name).trim(); if (!nm) return;
    var m = readPersonIcons();
    if (key && DEFS[key]) m[nm] = key; else delete m[nm];
    writePersonIcons(m);
  }
  function personIconChoices() { return PERSON_ICON_ORDER.slice(); }

  window.WooriUiChips = {
    version: '1.1.0',
    PAL: PAL,
    DEFS: DEFS,
    DEFAULT_TAB_NAMES: DEFAULT_TAB_NAMES,
    TAB_ICON: TAB_ICON,
    PET_ICON_CHOICES: PET_ICON_CHOICES,
    icon: icon,
    tabHtml: tabHtml,
    headingHtml: headingHtml,
    hydrate: hydrate,
    injectStyle: injectStyle,
    petIconKey: petIconKey,
    tabIconKey: tabIconKey,
    isCustomEmoji: isCustomEmoji,
    ic: function (key, opts) { return icon(key, opts); },
    getTabIcon: getTabIcon,
    setTabIcon: setTabIcon,
    clearTabIcon: clearTabIcon,
    defaultTabIconKey: defaultTabIconKey,
    tabIconChoices: tabIconChoices,
    splitEmojiTitle: splitEmojiTitle,
    personIcon: personIcon,
    personIconKey: personIconKey,
    setPersonIcon: setPersonIcon,
    personIconChoices: personIconChoices,
    defaultPersonIconKey: defaultPersonIconKey,
    readPersonIcons: readPersonIcons,
    writePersonIcons: writePersonIcons,
    PERSON_ICON_ORDER: PERSON_ICON_ORDER,
    PERSON_ICON_STORE_KEY: PERSON_ICON_STORE_KEY,
    has: function (key) { return !!DEFS[key]; }
  };
  /* 별칭 — 프로젝트 표준 이름(WooriChips.ic)으로도 같은 파스텔 벡터 아이콘을 쓴다 */
  window.WooriChips = window.WooriUiChips;
  if (typeof document !== 'undefined' && document.readyState !== 'loading') {
    injectStyle();
  } else if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () { try { injectStyle(); hydrate(); } catch (e) {} });
  }
})();
