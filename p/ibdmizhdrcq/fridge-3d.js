/* ============================================================
 * 포켓집사 — 🧊 3D 입체 맞춤 냉장고 도면 (2026-12-26)
 * ------------------------------------------------------------
 * · 기존 평면 구역 맵(fz-*)을 삼성 비스포크·LG 오브제 느낌의 입체 단면(문짝 깊이감 ·
 *   유리 선반 광택 · 서랍 입체 그림자 · 파스텔 톤온톤)으로 감싸고,
 *   사용자가 +칸/-칸/✏️ 이름으로 언제든 미세 보정할 수 있게 한다.
 * · 기본 도면(4도어 · 양문형 · 2도어 · 1도어) 위에 사용자 맞춤 칸(최대 6칸/그룹)을 추가·삭제.
 *   맞춤 칸은 가짜 슬롯 id(fz3_<group>_<n>)로 WooriFridgeZones.SLOTS 에 등록되어
 *   식재료 넣기 · 확대 · 이름 변경 · 이동이 기존 기능 그대로 동작한다.
 * · AI(✨)가 냉장고 문 연 구조 사진에서 숫자/칸 구조 JSON(fridgeLayout)만 돌려주면
 *   applyAiLayout(json) 이 숫자로 3D 입체 도면을 자동 생성한다. (그림은 AI가 그리지 않는다)
 * ============================================================ */
(function () {
  'use strict';

  var KEY = 'fridge_3d_layout_v1';
  var RAW_KEY = 'fridge_3d_ai_raw_v1';
  var STYLE_ID = 'fridge3dStyle';
  var GROUPS = ['main', 'door', 'freezer', 'drawer'];
  var MAX_EXTRA = 6;        // 사용자가 +칸으로 직접 늘릴 수 있는 그룹당 최대 칸
  var AI_MAX_EXTRA = 4;     // 🤖 AI(Gemini) 자동 배치 상한선(Sanity Cap) — 엉뚱한 큰 숫자가 와도 도면이 깨지지 않게 +4칸/그룹 제한
  var GROUP_LABEL = { main: '본실 선반', door: '문짝 칸', freezer: '냉동실 칸', drawer: '서랍' };

  function clampN(v) { v = Math.round(Number(v) || 0); return Math.max(0, Math.min(MAX_EXTRA, v)); }
  function read() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
      return { main: clampN(o.main), door: clampN(o.door), freezer: clampN(o.freezer), drawer: clampN(o.drawer) };
    } catch (e) { return { main: 0, door: 0, freezer: 0, drawer: 0 }; }
  }
  function write(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch (e) {} }
  function slotId(g, i) { return 'fz3_' + g + '_' + i; }

  function ensureSlots() {
    var FZ = window.WooriFridgeZones;
    if (!FZ || !FZ.SLOTS) return;
    var l = read();
    GROUPS.forEach(function (g) {
      for (var i = 1; i <= l[g]; i++) {
        var id = slotId(g, i);
        if (!FZ.SLOTS[id]) {
          FZ.SLOTS[id] = {
            icon: (g === 'freezer' ? '🧊' : '❄️'),
            label: ({ main: '맞춤 선반 ', door: '문짝 칸 ', freezer: '냉동칸 ', drawer: '서랍 ' })[g] + i,
            hint: '직접 추가한 칸', kind: g === 'freezer' ? 'freezer' : 'fridge', custom3d: g
          };
        }
      }
    });
  }

  function addSlot(g) {
    g = GROUPS.indexOf(g) >= 0 ? g : 'main';
    var l = read();
    if (l[g] >= MAX_EXTRA) return { ok: false, msg: GROUP_LABEL[g] + '은(는) 최대 ' + MAX_EXTRA + '칸까지 늘릴 수 있어요' };
    l[g] += 1;
    write(l);
    ensureSlots();
    return { ok: true, group: g, count: l[g], slot: slotId(g, l[g]) };
  }
  function delSlot(g) {
    g = GROUPS.indexOf(g) >= 0 ? g : 'main';
    var l = read();
    if (l[g] <= 0) return { ok: false, msg: GROUP_LABEL[g] + '의 기본 칸은 줄일 수 없어요 (이름은 ✏️ 이름으로 바꿀 수 있어요)' };
    var removed = slotId(g, l[g]);
    l[g] -= 1;
    write(l);
    try {
      var FZ = window.WooriFridgeZones;
      if (FZ && FZ.SLOTS) delete FZ.SLOTS[removed];
      var lab = JSON.parse(localStorage.getItem('fridge_zone_labels_v1') || '{}') || {};
      delete lab[removed];
      localStorage.setItem('fridge_zone_labels_v1', JSON.stringify(lab));
    } catch (e) {}
    return { ok: true, group: g, count: l[g], removed: removed };
  }
  /** ✏️ 이름 수정 대상: 그 그룹의 첫 맞춤 칸(없으면 기본 대표 칸) */
  function renameTarget(g) {
    g = GROUPS.indexOf(g) >= 0 ? g : 'main';
    var l = read();
    if (l[g] > 0) return slotId(g, 1);
    return ({ main: 'fridge_shelf_top', door: 'fridge_door_r', freezer: 'freezer', drawer: 'fridge_veg' })[g] || 'fridge_shelf_top';
  }
  function slotsOfGroup(g) {
    var l = read(); var out = [];
    for (var i = 1; i <= l[g]; i++) out.push(slotId(g, i));
    return out;
  }

  function injectStyle() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = '' +
      /* 🧊 3D 프리미엄 냉장고 셸 — 다크 메탈/티타늄 베젤 · 깊이감 있는 그림자 (2026-12-26 세련된 3D 개편) */
      '#fridgeZoneMap.fz-3d .fz-fridge-unit{perspective:1200px;}' +
      '#fridgeZoneMap.fz-3d .fz-shell{position:relative;border-radius:26px;padding:13px;' +
        'background:linear-gradient(158deg,#475569 0%,#1E293B 22%,#0F172A 52%,#1E293B 76%,#334155 100%);' +
        'border:1px solid #0B1220;' +
        'box-shadow:0 32px 52px -22px rgba(15,23,42,.62),0 16px 24px -14px rgba(15,23,42,.48),' +
        'inset 0 2px 0 rgba(226,232,240,.5),inset 0 -3px 0 rgba(2,6,23,.85),' +
        'inset 3px 0 0 rgba(148,163,184,.22),inset -3px 0 0 rgba(2,6,23,.55);' +
        'transform:perspective(1200px) rotateX(2.4deg);}' +
      '#fridgeZoneMap.fz-3d .fz-shell::before{content:"";position:absolute;inset:5px;border-radius:21px;pointer-events:none;' +
        'border:1px solid rgba(203,213,225,.28);' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.4),inset 0 -2px 5px rgba(0,0,0,.6);' +
        'background:linear-gradient(115deg,rgba(255,255,255,.16) 0%,rgba(255,255,255,0) 20%,rgba(255,255,255,0) 78%,rgba(255,255,255,.12) 100%);}' +
      '#fridgeZoneMap.fz-3d .fz-shell::after{content:"";position:absolute;left:14px;right:14px;bottom:-9px;height:11px;border-radius:0 0 18px 18px;' +
        'background:linear-gradient(180deg,rgba(15,23,42,.55),rgba(15,23,42,0));pointer-events:none;}' +
      /* 📐 본실 내벽 깊이감 — 좌·우·상단 깊은 inset 그림자 + 천장 LED 바 */
      '#fridgeZoneMap.fz-3d .fz-comp{position:relative;border-radius:18px;padding:21px 8px 9px;' +
        'background:radial-gradient(130% 55% at 50% 0%,rgba(125,211,252,.20) 0%,rgba(125,211,252,0) 62%),' +
        'linear-gradient(180deg,#31435C 0%,#1D2B40 46%,#111B2B 100%);' +
        'border:1px solid #0A1220;' +
        'box-shadow:inset 0 14px 22px -8px rgba(0,0,0,.72),inset 12px 0 18px -8px rgba(0,0,0,.6),' +
        'inset -12px 0 18px -8px rgba(0,0,0,.6),inset 0 -12px 16px -8px rgba(0,0,0,.5),' +
        '0 1px 0 rgba(255,255,255,.3);}' +
      '#fridgeZoneMap.fz-3d .fz-comp.fz-comp-freezer{background:radial-gradient(130% 55% at 50% 0%,rgba(125,211,252,.24) 0%,rgba(125,211,252,0) 62%),linear-gradient(180deg,#2C4A72 0%,#182F4C 48%,#0D1E33 100%);border-color:#081525;}' +
      '#fridgeZoneMap.fz-3d .fz-comp.fz-comp-custom{background:radial-gradient(130% 55% at 50% 0%,rgba(196,181,253,.22) 0%,rgba(196,181,253,0) 62%),linear-gradient(180deg,#3D3163 0%,#261E43 48%,#17102C 100%);border-color:#130D24;}' +
      '#fridgeZoneMap.fz-3d .fz-comp::before{content:"";position:absolute;top:6px;left:17%;right:17%;height:5px;border-radius:999px;z-index:2;' +
        'background:linear-gradient(180deg,#FFFFFF 0%,#BAE6FD 52%,#38BDF8 100%);' +
        'box-shadow:0 0 9px 2px rgba(125,211,252,.95),0 0 24px 4px rgba(56,189,248,.5);pointer-events:none;}' +
      '#fridgeZoneMap.fz-3d .fz-comp::after{content:"";position:absolute;top:10px;left:10%;right:10%;height:46px;border-radius:0 0 58% 58%;z-index:1;' +
        'background:linear-gradient(180deg,rgba(186,230,253,.34) 0%,rgba(125,211,252,.13) 42%,rgba(125,211,252,0) 100%);' +
        'filter:blur(1.5px);pointer-events:none;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-head{display:inline-flex;align-items:center;gap:4px;align-self:flex-start;position:relative;z-index:3;' +
        'padding:3px 10px;border-radius:999px;background:linear-gradient(180deg,#FFFFFF 0%,#E9F2F8 100%);' +
        'border:1px solid rgba(255,255,255,.85);' +
        'box-shadow:0 2px 0 rgba(2,6,23,.55),0 6px 12px -6px rgba(0,0,0,.55);' +
        'font-weight:900;color:#0F172A !important;text-shadow:none;opacity:1 !important;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-freezer .fz-comp-head{background:linear-gradient(180deg,#FFFFFF 0%,#DCEBFB 100%);border-color:#C9DCF4;color:#123A6B !important;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-custom .fz-comp-head{background:linear-gradient(180deg,#FFFFFF 0%,#ECE4FA 100%);border-color:#DCCFF2;color:#3B2A66 !important;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-title{color:#0F172A !important;opacity:1 !important;}' +
      /* 🪟 유리 선반 타일 — 반투명 글래스 + 하늘빛 유리 엣지(#7DD3FC) + 3~4px 유리 두께 단면 + 입체 그림자 */
      '#fridgeZoneMap.fz-3d .fz-block{position:relative;z-index:2;border-radius:14px;' +
        'background:linear-gradient(180deg,rgba(255,255,255,.95) 0%,rgba(240,248,252,.86) 52%,rgba(214,233,244,.84) 100%);' +
        'border:1px solid rgba(125,211,252,.62);border-bottom:4px solid rgba(125,211,252,.8);color:#0F172A;' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.98),inset 0 -2px 4px rgba(56,189,248,.28),' +
        '0 9px 0 -4px rgba(148,197,222,.6),0 18px 22px -14px rgba(2,6,23,.62);' +
        'transform:translateZ(8px);' +
        'transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease,filter .16s ease;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-mode-kimchi{background:linear-gradient(180deg,rgba(247,253,249,.96) 0%,rgba(222,247,232,.88) 52%,rgba(193,235,213,.86) 100%);border-color:rgba(74,222,128,.65);border-bottom-color:rgba(34,197,94,.78);box-shadow:inset 0 1px 0 #FFFFFF,inset 0 -2px 4px rgba(34,197,94,.24),0 9px 0 -4px rgba(134,199,160,.62),0 18px 22px -14px rgba(20,83,45,.55);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-mode-fridge{background:linear-gradient(180deg,rgba(249,253,255,.96) 0%,rgba(228,244,253,.88) 52%,rgba(200,228,247,.86) 100%);border-color:rgba(125,211,252,.68);border-bottom-color:rgba(56,189,248,.8);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-mode-freezer{background:linear-gradient(180deg,rgba(244,248,255,.96) 0%,rgba(218,232,249,.88) 52%,rgba(186,208,240,.86) 100%);border-color:rgba(147,180,236,.72);border-bottom-color:rgba(96,140,220,.82);box-shadow:inset 0 1px 0 #FFFFFF,inset 0 -2px 4px rgba(59,104,190,.24),0 9px 0 -4px rgba(124,153,206,.66),0 18px 22px -14px rgba(2,6,23,.6);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-3d-custom{border-style:dashed;background:linear-gradient(180deg,rgba(255,253,247,.96) 0%,rgba(250,243,226,.9) 52%,rgba(240,229,200,.88) 100%);border-color:#E2C58F;border-bottom-color:#D9B36E;}' +
      /* 🗄️ 서랍 — 살짝 앞쪽으로 돌출된 입체 카드 + 상단 메탈 손잡이 바 */
      '#fridgeZoneMap.fz-3d .fz-block.fz-drawer-block{padding-top:12px;transform:perspective(600px) translateZ(14px) rotateX(3deg);' +
        'border-radius:12px 12px 16px 16px;' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.98),inset 0 -2px 4px rgba(56,189,248,.26),' +
        '0 11px 0 -4px rgba(148,197,222,.66),0 20px 24px -14px rgba(2,6,23,.66);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-drawer-block::after{content:"";position:absolute;left:30%;right:30%;top:4px;height:3px;border-radius:999px;' +
        'background:linear-gradient(180deg,#F8FAFC,#94A3B8 55%,#475569);box-shadow:0 1px 2px rgba(2,6,23,.55);pointer-events:none;}' +
      /* 🚪 입체 열린 문짝 — 안전한 16도 원근 + 바깥쪽 두께 엣지 */
      '#fridgeZoneMap.fz-3d .fz-door{filter:drop-shadow(6px 9px 10px rgba(2,6,23,.42));}' +
      '#fridgeZoneMap.fz-3d .fz-door-l{transform:perspective(600px) rotateY(16deg);transform-origin:right center;}' +
      '#fridgeZoneMap.fz-3d .fz-door-r{transform:perspective(600px) rotateY(-16deg);transform-origin:left center;}' +
      '#fridgeZoneMap.fz-3d .fz-door::before{content:"";position:absolute;top:7px;bottom:7px;width:5px;border-radius:4px;pointer-events:none;' +
        'background:linear-gradient(180deg,#CBD5E1,#64748B 48%,#1E293B);box-shadow:2px 2px 6px rgba(2,6,23,.55);}' +
      '#fridgeZoneMap.fz-3d .fz-door-l::before{left:-4px;}' +
      '#fridgeZoneMap.fz-3d .fz-door-r::before{right:-4px;}' +
      '#fridgeZoneMap.fz-3d .fz-door::after{background:linear-gradient(180deg,#F8FAFC,#CBD5E1 45%,#64748B 55%,#F1F5F9);box-shadow:0 1px 3px rgba(2,6,23,.6);}' +
      /* 🚪 4도어 문짝 세로 컬럼 — 맞춤 문짝 칸이 옆으로 삐져나오지 않고 세로로 차곡차곡 쌓인다 */
      '#fridgeZoneMap.fz-3d .fz-door-col{display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-width:0;min-height:0;overflow:hidden;}' +
      '#fridgeZoneMap.fz-3d .fz-door-col > .fz-block{flex:1 1 0;width:100%;min-width:0;height:auto;}' +
      /* 📐 냉장고 외곽 밖으로 절대 삐져나오지 않도록 모든 3D 컬럼에 min-width:0 + overflow:hidden */
      '#fridgeZoneMap.fz-3d .fz-4d-top,#fridgeZoneMap.fz-3d .fz-4d-bottom,#fridgeZoneMap.fz-3d .fz-side-grid,#fridgeZoneMap.fz-3d .fz-2d-grid{min-width:0;overflow:hidden;}' +
      '#fridgeZoneMap.fz-3d .fz-comp,#fridgeZoneMap.fz-3d .fz-shelves,#fridgeZoneMap.fz-3d .fz-drawers,#fridgeZoneMap.fz-3d .fz-side-body,#fridgeZoneMap.fz-3d .fz-mini-fridge,#fridgeZoneMap.fz-3d .fz-mini-freezer{min-width:0;overflow:hidden;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-door-block{border-radius:16px;color:#0C2A46;' +
        'background:linear-gradient(150deg,rgba(224,242,254,.94) 0%,rgba(186,230,253,.74) 48%,rgba(224,242,254,.92) 100%);' +
        'border-color:rgba(125,211,252,.85);border-bottom-color:rgba(56,189,248,.6);' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.8),inset 0 0 0 2px rgba(255,255,255,.22),0 10px 18px -8px rgba(2,6,23,.6);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-door-block::before{background:linear-gradient(160deg,rgba(255,255,255,.62),rgba(255,255,255,0));}' +
      /* 🧊 내벽 유리 선반 영역 — 상단 깊이 그림자 */
      '#fridgeZoneMap.fz-3d .fz-shelves{position:relative;border-radius:14px;box-shadow:inset 0 8px 12px -10px rgba(0,0,0,.55);}' +
      '#fridgeZoneMap.fz-3d .fz-drawers{perspective:700px;}' +
      /* 🥚 계란·멀티수납 트레이 — 신선야채실 아래 얇고 가로로 넓은 계란 트레이 (선반 타일과 다른 생김새) */
      '#fridgeZoneMap.fz-3d .fz-block.fz-egg-tray{padding:5px 10px;min-height:32px;border-radius:12px;transform:translateZ(4px);' +
        'background:linear-gradient(180deg,rgba(255,253,244,.97) 0%,rgba(255,243,209,.94) 55%,rgba(247,229,178,.92) 100%);' +
        'border:1px solid rgba(226,192,118,.85);border-bottom:3px solid rgba(203,166,88,.85);' +
        'box-shadow:inset 0 1px 0 #fff,inset 0 -2px 4px rgba(181,145,66,.22),0 5px 0 -3px rgba(190,158,86,.55),0 10px 16px -10px rgba(80,60,10,.45);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-egg-tray::after{content:"";position:absolute;left:8px;right:8px;bottom:3px;height:2px;border-radius:2px;' +
        'background:repeating-linear-gradient(90deg,rgba(190,158,86,.55) 0 6px,transparent 6px 12px);pointer-events:none;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-egg-tray:active,#fridgeZoneMap.fz-3d .fz-block.fz-egg-tray.fz-tap-on{transform:translateY(-2px) translateZ(8px);}' +
      '#fridgeZoneMap.fz-3d .fz-2d-grid,#fridgeZoneMap.fz-3d .fz-side-grid{filter:drop-shadow(0 12px 16px rgba(2,6,23,.32));}' +
      /* 👆 터치 입체 반응 — 살짝 떠오르며 발광 */
      '#fridgeZoneMap.fz-3d .fz-block:active,#fridgeZoneMap.fz-3d .fz-block.fz-tap-on{' +
        'transform:translateY(-2px) scale(1.01) translateZ(10px);border-color:#7DD3FC;z-index:4;' +
        'box-shadow:0 12px 0 -4px rgba(125,211,252,.55),0 22px 28px -12px rgba(56,189,248,.65),' +
        '0 0 0 2px rgba(125,211,252,.85),0 0 22px rgba(125,211,252,.75),inset 0 1px 0 #FFFFFF;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-drawer-block:active,#fridgeZoneMap.fz-3d .fz-block.fz-drawer-block.fz-tap-on{' +
        'transform:perspective(600px) rotateX(3deg) translateY(-2px) scale(1.01) translateZ(16px);}' +
      /* 미니(1도어) 냉동칸 · 상온 앰버 글래스 · 김치냉장고 패널 */
      '#fridgeZoneMap.fz-3d .fz-mini-freezer{position:relative;border-radius:16px;padding:20px 7px 8px;border:1px solid #0A1220;' +
        'background:radial-gradient(130% 55% at 50% 0%,rgba(125,211,252,.24) 0%,rgba(125,211,252,0) 62%),linear-gradient(180deg,#2C4A72 0%,#182F4C 48%,#0D1E33 100%);' +
        'box-shadow:inset 0 12px 18px -8px rgba(0,0,0,.7),inset 10px 0 14px -8px rgba(0,0,0,.55),inset -10px 0 14px -8px rgba(0,0,0,.55);}' +
      '#fridgeZoneMap.fz-3d .fz-room-temp .fz-block{background:linear-gradient(135deg,#FFF7E6 0%,#FFE6B8 52%,#F8D08C 100%);border-color:#E0A045;border-bottom-color:#C9832A;color:#5B3410;box-shadow:inset 0 1px 0 rgba(255,255,255,.8),0 9px 0 -4px rgba(201,131,42,.5),0 16px 20px -12px rgba(120,70,10,.5);}' +
      '#fridgeZoneMap.fz-3d .fz-kimchi-panel{position:relative;border-radius:22px;padding:12px;border:1px solid #7FD3A6;' +
        'background:linear-gradient(160deg,#F2FDF6 0%,#D3F4E1 48%,#B7E9CC 100%);' +
        'box-shadow:0 24px 36px -20px rgba(15,61,36,.55),inset 0 2px 0 rgba(255,255,255,.9),inset 0 -3px 0 rgba(20,83,45,.22);}' +
      '#fridgeZoneMap.fz-3d .fz-block-ic{filter:drop-shadow(0 2px 1px rgba(2,6,23,.28));}' +
      '#fridgeZoneMap.fz-3d .fz-block-count{box-shadow:0 2px 0 rgba(2,6,23,.32),inset 0 1px 0 rgba(255,255,255,.7);}' +
      /* 3D 칸 편집 툴바 */
      '.fz3-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:2px 0 10px;padding:8px 10px;border-radius:14px;background:linear-gradient(180deg,#F7FAF9,#EBF2EF);border:1px solid #D8E4DF;box-shadow:0 3px 0 #D2DFDA,inset 0 1px 0 #fff;font-size:11.5px;font-weight:800;color:#1E3A32;}' +
      '.fz3-toolbar .fz3-tb-label{display:inline-flex;align-items:center;gap:4px;color:#2E6E5C;}' +
      '.fz3-toolbar .fz3-select{height:32px;border-radius:10px;border:1px solid #CBDAD4;background:#fff;font-family:inherit;font-size:11.5px;font-weight:800;padding:0 6px;color:#173029;}' +
      '.fz3-toolbar .fz3-btn{height:32px;padding:0 11px;border-radius:10px;border:1px solid #C9DDD5;background:linear-gradient(180deg,#FFFFFF,#E9F3EE);color:#173029;font-family:inherit;font-size:11.5px;font-weight:800;cursor:pointer;box-shadow:0 3px 0 #C9DBD4,inset 0 1px 0 #fff;white-space:nowrap;}' +
      '.fz3-toolbar .fz3-btn:active{transform:translateY(2px);box-shadow:0 1px 0 #C9DBD4;}' +
      '.fz3-toolbar .fz3-btn.fz3-reset{background:linear-gradient(180deg,#FFF9F0,#FFEDD5);border-color:#F2C58C;color:#9A4A0B;box-shadow:0 3px 0 #E8BC86,inset 0 1px 0 #fff;}' +
      '.fz3-toolbar .fz3-btn:disabled{opacity:.42;cursor:default;box-shadow:0 3px 0 #D9D6CF;}' +
      '.fz3-toolbar .fz3-btn:disabled:active{transform:none;box-shadow:0 3px 0 #D9D6CF;}' +
      '.fz3-toolbar .fz3-count{margin-left:auto;font-size:11px;color:#4F7B6C;font-weight:800;}' +
      '.fz-3d-badge{display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:999px;background:#E6F4EE;border:1px solid #C7E2D6;color:#1E6B51;font-size:10.5px;font-weight:800;}'+
      /* ===== ✨ 2026-12-27 — 시안(dark navy-slate 3D · 네온 블루 선택 칸 · 하단 문짝) 마감 ===== */
      '#fridgeZoneMap.fz-3d{background:radial-gradient(120% 70% at 50% 0%,#1B2940 0%,#0D1522 55%,#182334 100%);border-radius:24px;padding:14px 12px 12px;border:1px solid #223247;box-shadow:0 18px 40px -18px rgba(2,6,23,.78),inset 0 1px 0 rgba(148,163,184,.2);}' +
      '#fridgeZoneMap.fz-3d .fz-fridge-unit{gap:10px;}' +
      '#fridgeZoneMap.fz-3d .fz-shell{border-radius:28px;padding:12px;border:1px solid #0B1220;' +
        'background:repeating-linear-gradient(90deg,rgba(255,255,255,.035) 0 1px,rgba(255,255,255,0) 1px 5px),linear-gradient(158deg,#3E4C60 0%,#1E293B 24%,#0F172A 54%,#1E293B 78%,#334155 100%);' +
        'box-shadow:0 26px 46px -20px rgba(2,6,23,.85),0 10px 18px -10px rgba(2,6,23,.65),inset 0 2px 0 rgba(226,232,240,.42),inset 0 -3px 0 rgba(2,6,23,.9),inset 3px 0 0 rgba(148,163,184,.16),inset -3px 0 0 rgba(2,6,23,.6);' +
        'transform:perspective(1200px) rotateX(1.6deg);}' +
      '#fridgeZoneMap.fz-3d .fz-comp{border-radius:18px;padding:22px 7px 9px;border:1px solid #0A1220;' +
        'background:radial-gradient(130% 55% at 50% 0%,rgba(167,243,208,.18) 0%,rgba(167,243,208,0) 62%),linear-gradient(180deg,#2A3B50 0%,#182535 48%,#101A28 100%);' +
        'box-shadow:inset 0 14px 22px -8px rgba(0,0,0,.72),inset 12px 0 18px -8px rgba(0,0,0,.6),inset -12px 0 18px -8px rgba(0,0,0,.6),inset 0 -12px 16px -8px rgba(0,0,0,.5),0 1px 0 rgba(255,255,255,.22);}' +
      '#fridgeZoneMap.fz-3d .fz-comp.fz-comp-freezer{background:radial-gradient(130% 55% at 50% 0%,rgba(125,211,252,.22) 0%,rgba(125,211,252,0) 62%),linear-gradient(180deg,#223D5E 0%,#142944 48%,#0C1B30 100%);border-color:#081525;}' +
      '#fridgeZoneMap.fz-3d .fz-comp.fz-comp-custom{background:radial-gradient(130% 55% at 50% 0%,rgba(196,181,253,.2) 0%,rgba(196,181,253,0) 62%),linear-gradient(180deg,#342A55 0%,#221A3D 48%,#15102A 100%);border-color:#130D24;}' +
      '#fridgeZoneMap.fz-3d .fz-comp::before{top:6px;left:20%;right:20%;height:4px;background:linear-gradient(90deg,rgba(255,255,255,0),#FFFFFF 22%,#BAE6FD 55%,#38BDF8 78%,rgba(56,189,248,0));box-shadow:0 0 10px 2px rgba(125,211,252,.9),0 0 24px 4px rgba(56,189,248,.42);}' +
      '#fridgeZoneMap.fz-3d .fz-comp.fz-comp-freezer::before{background:linear-gradient(90deg,rgba(255,255,255,0),#E0F2FE 22%,#7DD3FC 55%,#0EA5E9 78%,rgba(14,165,233,0));box-shadow:0 0 10px 2px rgba(125,211,252,.9),0 0 24px 4px rgba(14,165,233,.42);}' +
      '#fridgeZoneMap.fz-3d .fz-comp.fz-comp-custom::before{background:linear-gradient(90deg,rgba(255,255,255,0),#F3E8FF 22%,#D8B4FE 55%,#A855F7 78%,rgba(168,85,247,0));box-shadow:0 0 10px 2px rgba(216,180,254,.85),0 0 24px 4px rgba(168,85,247,.36);}' +
      '#fridgeZoneMap.fz-3d .fz-comp-head{padding:3px 10px;font-size:10.5px;border-radius:999px;background:linear-gradient(180deg,#FFFFFF 0%,#E9F2F8 100%);border:1px solid rgba(255,255,255,.85);box-shadow:0 2px 0 rgba(2,6,23,.55),0 6px 12px -6px rgba(0,0,0,.55);font-weight:900;color:#0F172A !important;opacity:1 !important;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-freezer .fz-comp-head{background:linear-gradient(180deg,#FFFFFF 0%,#DCEBFB 100%);border-color:#C9DCF4;color:#123A6B !important;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-custom .fz-comp-head{background:linear-gradient(180deg,#FFFFFF 0%,#ECE4FA 100%);border-color:#DCCFF2;color:#3B2A66 !important;}' +
      /* 어두운 반투명 유리 선반 — 하늘빛 유리 엣지 + 아래쪽 하이라이트 */
      '#fridgeZoneMap.fz-3d .fz-block{border-radius:14px;color:#E8F1FF;' +
        'background:linear-gradient(180deg,rgba(71,85,105,.94) 0%,rgba(30,41,59,.92) 55%,rgba(15,23,42,.95) 100%);' +
        'border:1px solid rgba(125,211,252,.38);border-bottom:4px solid rgba(125,211,252,.56);' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.28),inset 0 -2px 4px rgba(56,189,248,.2),0 7px 0 -3px rgba(15,23,42,.72),0 14px 18px -12px rgba(2,6,23,.85);}' +
      '#fridgeZoneMap.fz-3d .fz-block-name{color:inherit;text-shadow:0 1px 1px rgba(2,6,23,.45);}' +
      '#fridgeZoneMap.fz-3d .fz-block-count{background:linear-gradient(180deg,#60A5FA,#2563EB);box-shadow:0 2px 0 rgba(2,6,23,.45),inset 0 1px 0 rgba(255,255,255,.45);}' +
      '#fridgeZoneMap.fz-3d .fz-block-count[data-empty=\"1\"]{background:rgba(148,163,184,.24);color:#CBD5E1;box-shadow:none;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-kind-freezer .fz-block-count{background:linear-gradient(180deg,#7DD3FC,#0284C7);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-kind-pantry .fz-block-count{background:linear-gradient(180deg,#FCD34D,#D97706);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-mode-kimchi{background:linear-gradient(180deg,rgba(104,58,44,.94) 0%,rgba(66,32,26,.95) 55%,rgba(42,20,18,.96) 100%);border-color:rgba(251,146,60,.52);border-bottom-color:rgba(234,88,12,.76);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 -2px 4px rgba(251,146,60,.22),0 7px 0 -3px rgba(60,20,10,.72),0 14px 18px -12px rgba(2,6,23,.85);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-mode-fridge{background:linear-gradient(180deg,rgba(52,94,80,.94) 0%,rgba(24,58,48,.95) 55%,rgba(14,40,32,.96) 100%);border-color:rgba(110,231,183,.5);border-bottom-color:rgba(52,211,153,.74);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 -2px 4px rgba(52,211,153,.2),0 7px 0 -3px rgba(10,40,30,.72),0 14px 18px -12px rgba(2,6,23,.85);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-mode-freezer{background:linear-gradient(180deg,rgba(40,72,110,.94) 0%,rgba(18,38,66,.95) 55%,rgba(10,24,44,.96) 100%);border-color:rgba(96,165,250,.52);border-bottom-color:rgba(56,189,248,.76);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 -2px 4px rgba(56,189,248,.22),0 7px 0 -3px rgba(8,20,40,.74),0 14px 18px -12px rgba(2,6,23,.85);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-3d-custom{background:linear-gradient(180deg,rgba(74,58,120,.94) 0%,rgba(40,30,74,.95) 55%,rgba(24,18,48,.96) 100%);border-style:dashed;border-color:rgba(196,181,253,.55);border-bottom-color:rgba(167,139,250,.78);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-door-block{border-radius:16px;color:#DCEBFF;' +
        'background:linear-gradient(150deg,rgba(74,104,142,.92) 0%,rgba(36,64,104,.9) 48%,rgba(60,92,130,.88) 100%);' +
        'border-color:rgba(125,211,252,.55);border-bottom-color:rgba(56,189,248,.6);' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.32),inset 0 0 0 2px rgba(255,255,255,.08),0 9px 16px -8px rgba(2,6,23,.75);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-door-block::before{background:linear-gradient(160deg,rgba(255,255,255,.34),rgba(255,255,255,0));}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-door-block .fz-block-count[data-empty=\"1\"]{background:rgba(148,163,184,.28);color:#DCEBFF;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-egg-tray{background:linear-gradient(180deg,rgba(122,84,24,.94) 0%,rgba(84,54,12,.95) 55%,rgba(58,36,8,.96) 100%);border-color:rgba(251,191,36,.55);border-bottom:3px solid rgba(245,158,11,.78);color:#FFF4D6;box-shadow:inset 0 1px 0 rgba(255,255,255,.26),inset 0 -2px 4px rgba(245,158,11,.2),0 5px 0 -3px rgba(40,26,6,.72),0 10px 16px -10px rgba(2,6,23,.8);}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-egg-tray .fz-block-count{background:linear-gradient(180deg,#FCD34D,#D97706);color:#fff;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-drawer-block::after{background:linear-gradient(180deg,#F8FAFC,#CBD5E1 45%,#64748B 55%,#E2E8F0);box-shadow:0 1px 3px rgba(2,6,23,.7);}' +
      '#fridgeZoneMap.fz-3d .fz-door::after{top:12%;bottom:12%;width:5px;border-radius:999px;background:linear-gradient(180deg,#F8FAFC,#CBD5E1 42%,#64748B 56%,#E2E8F0);box-shadow:0 1px 3px rgba(2,6,23,.7);}' +
      /* 하단 좌/우 장식 문짝 (4도어) */
      '#fridgeZoneMap.fz-3d .fz-4d-bottom{grid-template-columns:minmax(0,.56fr) minmax(0,1fr) minmax(0,1fr) minmax(0,.56fr);gap:6px;}' +
      '#fridgeZoneMap.fz-3d .fz-bdoor{position:relative;min-width:0;display:flex;align-items:center;justify-content:center;border-radius:14px;' +
        'background:linear-gradient(150deg,rgba(74,104,142,.85) 0%,rgba(30,52,84,.9) 55%,rgba(52,80,116,.85) 100%);' +
        'border:1px solid rgba(125,211,252,.42);border-bottom:4px solid rgba(56,189,248,.48);' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.26),0 8px 14px -8px rgba(2,6,23,.8);' +
        'color:#BFD7F2;font-size:9.5px;font-weight:800;line-height:1.2;text-align:center;letter-spacing:-.03em;' +
        'padding:6px 4px;white-space:normal;word-break:keep-all;pointer-events:none;user-select:none;}' +
      '#fridgeZoneMap.fz-3d .fz-bdoor-l{transform:perspective(600px) rotateY(14deg);transform-origin:right center;}' +
      '#fridgeZoneMap.fz-3d .fz-bdoor-r{transform:perspective(600px) rotateY(-14deg);transform-origin:left center;}' +
      '#fridgeZoneMap.fz-3d .fz-bdoor::before{content:\"\";position:absolute;top:14%;bottom:14%;width:4px;border-radius:999px;' +
        'background:linear-gradient(180deg,#F8FAFC,#94A3B8 48%,#334155);box-shadow:0 1px 3px rgba(2,6,23,.6);}' +
      '#fridgeZoneMap.fz-3d .fz-bdoor-l::before{right:4px;}' +
      '#fridgeZoneMap.fz-3d .fz-bdoor-r::before{left:4px;}' +
      '#fridgeZoneMap.fz-3d .fz-4d-bottom .fz-drawers{gap:6px;}' +
      '#fridgeZoneMap.fz-3d .fz-4d-bottom .fz-block.fz-row-block{flex-direction:column;justify-content:center;gap:2px;padding:8px 3px 5px;text-align:center;}' +
      '#fridgeZoneMap.fz-3d .fz-4d-bottom .fz-block.fz-row-block .fz-block-ic{font-size:17px;}' +
      '#fridgeZoneMap.fz-3d .fz-4d-bottom .fz-block.fz-row-block .fz-block-name{font-size:10px;line-height:1.18;white-space:normal;overflow:visible;text-overflow:clip;flex:0 0 auto;}' +
      '#fridgeZoneMap.fz-3d .fz-4d-bottom .fz-block.fz-row-block .fz-block-count{margin-left:0;min-width:19px;padding:0 5px;font-size:10px;line-height:1.5;}' +
      /* 선택/활성 칸 — 시안처럼 선명한 블루 네온 글로우 테두리 */
      '#fridgeZoneMap.fz-3d .fz-block.fz-slot-on{border:1.5px solid #3B82F6 !important;box-shadow:0 0 14px rgba(59,130,246,.45),0 0 0 2px rgba(59,130,246,.35),inset 0 1px 0 rgba(255,255,255,.2) !important;}' +
      /* 하단 상온·양념장 바 — 앰버/우드 톤 */
      '#fridgeZoneMap.fz-3d .fz-room-temp .fz-block{background:linear-gradient(135deg,rgba(120,78,28,.95) 0%,rgba(84,52,18,.96) 100%);border-color:rgba(251,191,36,.55);border-bottom-color:rgba(245,158,11,.72);color:#FFE9C2;box-shadow:inset 0 1px 0 rgba(255,255,255,.26),0 7px 0 -3px rgba(40,26,6,.72),0 14px 18px -12px rgba(2,6,23,.8);}' +
      '#fridgeZoneMap.fz-3d .fz-room-temp .fz-block .fz-block-count{background:linear-gradient(180deg,#FCD34D,#D97706);color:#fff;}' +
      '#fridgeZoneMap.fz-3d .fz-room-temp .fz-block .fz-block-count[data-empty=\"1\"]{background:rgba(120,72,15,.35);color:#FDE68A;}' +
      /* 김치냉장고 패널 — 어두운 김치 톤 */
      '#fridgeZoneMap.fz-3d .fz-kimchi-panel{border-radius:22px;padding:12px;border:1px solid rgba(251,146,60,.42);' +
        'background:linear-gradient(160deg,rgba(74,42,32,.92) 0%,rgba(44,26,22,.94) 55%,rgba(30,18,16,.95) 100%);' +
        'box-shadow:0 22px 34px -20px rgba(2,6,23,.8),inset 0 2px 0 rgba(255,255,255,.14),inset 0 -3px 0 rgba(0,0,0,.4);}' +
      '#fridgeZoneMap.fz-3d .fz-kimchi-panel .fz-comp-title{color:#FED7AA !important;}' +
      '#fridgeZoneMap.fz-3d .fz-map-caption{color:#A9BDD6;}' +
      '#fridgeZoneMap.fz-3d .fz-mode-row .fz-mode-btn{background:rgba(15,23,42,.55);border-color:rgba(148,163,184,.35);color:#CBD5E1;}' +
      '#fridgeZoneMap.fz-3d .fz-mode-row .fz-mode-btn.active{background:#3B82F6;border-color:#3B82F6;color:#fff;}' +
      /* 🧊 v2.0.3 — 1도어 미니(원룸) 3D 도면 컴팩트: 다른 형태와 같은 전체 높이(지도 318px) 안에 모든 칸이 또렷하게 들어간다 */
      '#fridgeZoneMap.fz-3d > .fz-fridge-unit.fz-unit-mini{height:290px !important;gap:6px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-shell.fz-shell-mini{padding:5px !important;gap:3px !important;border-radius:16px !important;transform:none !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-mini-freezer{padding:2px 5px 3px !important;gap:1px !important;border-radius:10px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-mini-fridge{padding:3px 5px 4px !important;gap:2px !important;border-radius:12px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-comp-head{padding:1px 7px !important;font-size:10px !important;line-height:1.2 !important;box-shadow:0 1px 0 rgba(2,6,23,.4) !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-comp::before{top:3px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-comp::after{height:18px !important;top:6px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-mini-freezer .fz-block{height:26px !important;min-height:26px !important;padding:2px 6px !important;flex:0 0 auto !important;gap:4px !important;border-bottom-width:3px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-mini-fridge .fz-shelves{flex:1 1 auto !important;min-height:0 !important;gap:3px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-mini-fridge .fz-shelves > .fz-block{flex:1 1 0 !important;min-height:0 !important;padding:2px 6px !important;gap:4px !important;border-bottom-width:3px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-mini-fridge .fz-block.fz-door-block{height:26px !important;min-height:26px !important;padding:2px 6px !important;flex:0 0 auto !important;gap:4px !important;border-bottom-width:3px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-block .fz-block-name{font-size:10.5px !important;line-height:1.1 !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-block .fz-block-ic{font-size:13px !important;line-height:1 !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini .fz-block .fz-block-count{min-width:18px !important;height:18px !important;padding:0 4px !important;font-size:10px !important;line-height:18px !important;}' +
      '#fridgeZoneMap.fz-3d .fz-unit-mini > .fz-room-temp .fz-block, #fridgeZoneMap.fz-3d > .fz-room-temp .fz-block{height:48px !important;box-sizing:border-box !important;flex:0 0 auto !important;}';
    document.head.appendChild(st);
  }

  /** 기존 평면 맵 DOM 을 3D 입체 셸로 감싼다 */
  function decorate(mapEl) {
    if (!mapEl) return;
    injectStyle();
    mapEl.classList.add('fz-3d');
    // 👆 터치 입체 반응 — 누른 칸이 살짝 떠오르며 하늘빛으로 발광 (180ms)
    if (!mapEl.dataset.fz3TapBound) {
      mapEl.dataset.fz3TapBound = '1';
      mapEl.addEventListener('pointerdown', function (e) {
        var b = (e.target && e.target.closest) ? e.target.closest('.fz-block') : null;
        if (!b) return;
        b.classList.add('fz-tap-on');
        setTimeout(function () { try { b.classList.remove('fz-tap-on'); } catch (err) {} }, 220);
      });
    }
  }

  /** 4도어 문짝 래퍼(.fz-door) 안에 세로 컬럼(.fz-door-col)을 만들어 문짝 블록을 세로로 쌓을 준비 */
  function ensureDoorCol(baseBlock) {
    var wrap = baseBlock && baseBlock.parentNode;
    if (!wrap) return null;
    var col = null;
    for (var c = wrap.firstElementChild; c; c = c.nextElementSibling) {
      if (c.classList && c.classList.contains('fz-door-col')) { col = c; break; }
    }
    if (!col) {
      col = document.createElement('div');
      col.className = 'fz-door-col';
      while (wrap.firstChild) col.appendChild(wrap.firstChild);
      wrap.appendChild(col);
    }
    return col;
  }

  /** 사용자 맞춤 칸(+/−)을 각 구역 컨테이너에 삽입 */
  function applyCustom(mapEl, blockHtmlFn) {
    if (!mapEl || typeof blockHtmlFn !== 'function') return;
    ensureSlots();
    var l = read();
    function makeNode(group, i) {
      var tmp = document.createElement('div');
      tmp.innerHTML = String(blockHtmlFn(slotId(group, i)) || '').trim();
      var node = tmp.firstElementChild;
      if (node) node.classList.add('fz-3d-custom', 'fz-custom-' + group);
      return node;
    }
    // 본실 선반: .fz-shelves 안 맨 끝(서랍) 앞에
    var shelves = mapEl.querySelector('.fz-shelves');
    var veg = mapEl.querySelector('[data-fz-slot="fridge_veg"]');
    if (shelves) {
      for (var i = 1; i <= l.main; i++) {
        var n1 = makeNode('main', i); if (!n1) continue;
        if (veg && veg.parentNode === shelves) shelves.insertBefore(n1, veg); else shelves.appendChild(n1);
      }
    }
    // 문짝 칸
    var doorL = mapEl.querySelector('[data-fz-slot="fridge_door_l"]');
    var doorR = mapEl.querySelector('[data-fz-slot="fridge_door_r"]');
    var doorS = mapEl.querySelector('[data-fz-slot="fridge_door"]');
    if (l.door > 0) {
      if (doorL && doorR && doorL.parentNode !== doorR.parentNode) {
        // 4도어: 왼쪽·오른쪽 문짝을 각각 세로 컬럼(.fz-door-col)으로 감싸고 맞춤 칸을 균등 분배(홀수 → 왼쪽, 짝수 → 오른쪽)
        var colL = ensureDoorCol(doorL), colR = ensureDoorCol(doorR);
        if (colL && colR) {
          for (var j = 1; j <= l.door; j++) {
            var n2 = makeNode('door', j); if (!n2) continue;
            (j % 2 === 1 ? colL : colR).appendChild(n2);
          }
        }
      } else {
        // 양문형·2도어·1도어: 기존 문짝 블록이 이미 세로로 쌓이는 컨테이너 안에 있으므로 바로 뒤에 추가
        var doorBase = doorR || doorS || doorL;
        if (doorBase && doorBase.parentNode) {
          var dp = doorBase.parentNode, anchor = doorBase;
          for (var j2 = 1; j2 <= l.door; j2++) {
            var n2b = makeNode('door', j2); if (!n2b) continue;
            dp.insertBefore(n2b, anchor.nextSibling); anchor = n2b;
          }
        }
      }
    }
    // 냉동실 칸
    var frz = mapEl.querySelector('[data-fz-slot="freezer"]');
    if (frz && frz.parentNode) {
      var fp = frz.parentNode;
      for (var k = 1; k <= l.freezer; k++) { var n3 = makeNode('freezer', k); if (n3) fp.appendChild(n3); }
    }
    // 서랍 — 4도어는 하단 맞춤보관실(.fz-comp-custom .fz-drawers)에, 나머지는 냉장실 선반 아래에
    var drawerHost = mapEl.querySelector('.fz-comp-custom .fz-drawers') || shelves || (frz && frz.parentNode) || null;
    if (drawerHost) {
      for (var m = 1; m <= l.drawer; m++) { var n4 = makeNode('drawer', m); if (n4) drawerHost.appendChild(n4); }
    }
  }

  /** AI(Gemini)가 돌려준 숫자/칸 구조 JSON → 3D 도면 자동 생성 (그림은 AI가 그리지 않음) */
  function applyAiLayout(json) {
    if (!json || typeof json !== 'object') return null;
    try { localStorage.setItem(RAW_KEY, JSON.stringify(json)); } catch (e) {}
    var tRaw = String(json.type || '').replace(/\s+/g, '');
    var typeMap = { '4도어': '4door', '양문형': 'sidemount', '2도어': 'twodoor', '1도어': 'minidoor', '4door': '4door', 'sidemount': 'sidemount', 'twodoor': 'twodoor', 'minidoor': 'minidoor' };
    var t = typeMap[tRaw] || (Number(json.doors) >= 2 ? '4door' : 'twodoor');
    try { localStorage.setItem('fridge_type_v1', t); } catch (e) {}
    // 4도어 기본 칸 수: 본실 3(상단·중단·신선야채실) · 문짝 좌/우 총 2 · 냉동 2 · 맞춤 2
    var base = { '4door': { main: 3, door: 2, freezer: 2, drawer: 2 }, 'sidemount': { main: 2, door: 1, freezer: 1, drawer: 0 }, 'twodoor': { main: 1, door: 1, freezer: 1, drawer: 0 }, 'minidoor': { main: 1, door: 1, freezer: 1, drawer: 0 } }[t];
    // 🤖 Sanity Cap: AI 가 뽑은 총 칸 수 − 기본 칸 수 = 추가 칸, 그룹당 0~+4칸으로 제한하고 음수·NaN·Infinity 는 0
    //   · 4도어 하단은 Gemini 가 좌·우(냉동실+맞춤보관실)를 합쳐 6처럼 크게 주므로 Math.ceil(val/2) 로 한쪽당 칸 수를 계산
    function aiExtra(want, have, halfFor4door) {
      var v = Number(want);
      if (!isFinite(v) || v < 0) v = 0;
      if (halfFor4door) v = Math.ceil(v / 2);
      var d = (Math.round(v) || 0) - (Number(have) || 0);
      if (!isFinite(d) || d < 0) d = 0;
      return Math.min(AI_MAX_EXTRA, d);
    }
    var is4d = (t === '4door');
    var l = {
      main: aiExtra(json.mainShelves, base.main),
      door: aiExtra(json.doorShelves, base.door),
      freezer: aiExtra(json.freezer, base.freezer, is4d),
      drawer: aiExtra(json.drawers, base.drawer, is4d)
    };
    write(l);
    if (Array.isArray(json.zones)) {
      var labs = {};
      try { labs = JSON.parse(localStorage.getItem('fridge_zone_labels_v1') || '{}') || {}; } catch (e) {}
      json.zones.forEach(function (z) {
        if (z && z.id && /^[a-z0-9_]+$/.test(String(z.id))) {
          var nm = String(z.name || z.label || '').trim().slice(0, 24);
          if (nm) labs[z.id] = /^\d+$/.test(nm) ? nm : nm;   // 빈 이름만 무시
        }
      });
      try { localStorage.setItem('fridge_zone_labels_v1', JSON.stringify(labs)); } catch (e) {}
    }
    ensureSlots();
    try { if (window.WooriAIApp && typeof window.WooriAIApp.reloadAll === 'function') window.WooriAIApp.reloadAll(); } catch (e) {}
    try { if (typeof window.renderFridgeHub === 'function') window.renderFridgeHub(); } catch (e) {}
    return { type: t, layout: l, raw: json };
  }

  /** ↺ 기본 도면 — AI 맞춤(RAW_KEY)과 맞춤 칸 추가분만 0으로 초기화 (식재료 데이터는 그대로 보존) */
  function resetLayout() {
    var before = read();
    var hadCustom = (before.main + before.door + before.freezer + before.drawer) > 0;
    var hadRaw = false;
    try { hadRaw = !!localStorage.getItem(RAW_KEY); localStorage.removeItem(RAW_KEY); } catch (e) {}
    write({ main: 0, door: 0, freezer: 0, drawer: 0 });
    try {
      var FZ = window.WooriFridgeZones;
      var lab = JSON.parse(localStorage.getItem('fridge_zone_labels_v1') || '{}') || {};
      var modes = JSON.parse(localStorage.getItem('fridge_slot_modes_v1') || '{}') || {};
      Object.keys(lab).forEach(function (k) { if (/^fz3_/.test(k)) delete lab[k]; });
      Object.keys(modes).forEach(function (k) { if (/^fz3_/.test(k)) delete modes[k]; });
      localStorage.setItem('fridge_zone_labels_v1', JSON.stringify(lab));
      localStorage.setItem('fridge_slot_modes_v1', JSON.stringify(modes));
      if (FZ && FZ.SLOTS) Object.keys(FZ.SLOTS).forEach(function (k) { if (/^fz3_/.test(k)) delete FZ.SLOTS[k]; });
    } catch (e) {}
    return { ok: true, changed: hadCustom || hadRaw };
  }

  function layoutSummary() {
    var l = read();
    var bits = GROUPS.filter(function (g) { return l[g] > 0; }).map(function (g) { return GROUP_LABEL[g] + ' +' + l[g]; });
    var fromAi = '';
    try { fromAi = localStorage.getItem(RAW_KEY) ? 'AI 맞춤 3D 도면' : ''; } catch (e) {}
    return [fromAi].concat(bits).filter(Boolean).join(' · ') || '기본 3D 도면';
  }

  window.WooriFridge3D = {
    version: '1.2.0',
    KEY: KEY,
    RAW_KEY: RAW_KEY,
    GROUPS: GROUPS,
    GROUP_LABEL: GROUP_LABEL,
    MAX_EXTRA: MAX_EXTRA,
    AI_MAX_EXTRA: AI_MAX_EXTRA,
    read: read,
    write: write,
    slotId: slotId,
    ensureSlots: ensureSlots,
    addSlot: addSlot,
    delSlot: delSlot,
    renameTarget: renameTarget,
    slotsOfGroup: slotsOfGroup,
    GROUP_LABEL: GROUP_LABEL,
    decorate: decorate,
    applyCustom: applyCustom,
    applyAiLayout: applyAiLayout,
    resetLayout: resetLayout,
    layoutSummary: layoutSummary,
    injectStyle: injectStyle
  };
  if (typeof document !== 'undefined') {
    if (document.readyState !== 'loading') injectStyle();
    else document.addEventListener('DOMContentLoaded', function () { try { injectStyle(); } catch (e) {} });
  }
})();
