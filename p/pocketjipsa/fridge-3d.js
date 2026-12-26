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
  var MAX_EXTRA = 6;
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
            icon: g === 'freezer' ? '❄️' : (g === 'door' ? '🚪' : (g === 'drawer' ? '📦' : '🥫')),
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
  /** ✏️ 이름 수정 대상: 그 그룹의 마지막 맞춤 칸(없으면 기본 대표 칸) */
  function renameTarget(g) {
    g = GROUPS.indexOf(g) >= 0 ? g : 'main';
    var l = read();
    if (l[g] > 0) return slotId(g, l[g]);
    return ({ main: 'fridge_shelf_top', door: 'fridge_door_r', freezer: 'freezer', drawer: 'fridge_veg' })[g] || 'fridge_shelf_top';
  }

  function injectStyle() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = '' +
      /* 3D 단면 냉장고 셸 — 문짝 깊이감 · 스틸 광택 */
      '#fridgeZoneMap.fz-3d .fz-fridge-unit{perspective:1200px;}' +
      '#fridgeZoneMap.fz-3d .fz-shell{position:relative;border-radius:24px;padding:12px;background:linear-gradient(150deg,#F7F9F8 0%,#E7EFEC 48%,#D6E3DE 100%);border:1px solid #C9D8D2;box-shadow:0 26px 44px -20px rgba(27,59,49,.45),0 10px 18px -12px rgba(27,59,49,.28),inset 0 2px 0 rgba(255,255,255,.95),inset 0 -3px 6px rgba(27,59,49,.10);transform:rotateX(2deg);}' +
      '#fridgeZoneMap.fz-3d .fz-shell::before{content:"";position:absolute;inset:6px;border-radius:19px;background:linear-gradient(115deg,rgba(255,255,255,.55) 0%,rgba(255,255,255,0) 32%,rgba(255,255,255,0) 68%,rgba(255,255,255,.32) 100%);pointer-events:none;}' +
      /* 칸 블록 — 작은 3D 서랍/선반 타일 */
      '#fridgeZoneMap.fz-3d .fz-block{position:relative;background:linear-gradient(165deg,#FFFFFF 0%,#F8FBFA 42%,#E9F1EE 100%);border:1px solid #D5E1DC;border-radius:14px;box-shadow:0 7px 0 -2px #C6D5CF,0 14px 20px -12px rgba(27,59,49,.42),inset 0 1px 0 #FFFFFF,inset 0 -2px 4px rgba(27,59,49,.08);transition:transform .14s ease,box-shadow .14s ease;}' +
      '#fridgeZoneMap.fz-3d .fz-block:active{transform:translateY(3px) scale(.985);box-shadow:0 3px 0 -2px #C6D5CF,0 6px 10px -8px rgba(27,59,49,.35),inset 0 1px 0 #FFFFFF;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-kind-freezer{background:linear-gradient(165deg,#F4F8FF 0%,#EAF1FB 48%,#DCE7F6 100%);border-color:#CBD9EE;box-shadow:0 7px 0 -2px #BECFE6,0 14px 20px -12px rgba(30,60,110,.32),inset 0 1px 0 #FFFFFF;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-drawer-block{background:linear-gradient(180deg,#FFFFFF 0%,#F2F8F5 55%,#DFEBE6 100%);box-shadow:0 9px 0 -2px #BCCFC8,0 16px 22px -12px rgba(27,59,49,.45),inset 0 1px 0 #FFFFFF;}' +
      '#fridgeZoneMap.fz-3d .fz-block.fz-3d-custom{border-style:dashed;background:linear-gradient(165deg,#FFFDF7 0%,#FBF6E9 55%,#F3EAD4 100%);border-color:#E2D3B0;box-shadow:0 7px 0 -2px #DCCBA8,0 14px 20px -12px rgba(120,90,30,.28),inset 0 1px 0 #FFFFFF;}' +
      /* 유리 선반 광택 + 내부 깊이 그림자 */
      '#fridgeZoneMap.fz-3d .fz-shelves{position:relative;border-radius:16px;padding:10px 8px;background:linear-gradient(180deg,rgba(255,255,255,.62) 0%,rgba(232,242,238,.42) 45%,rgba(214,228,222,.30) 100%);box-shadow:inset 0 12px 18px -14px rgba(27,59,49,.42),inset 0 -8px 14px -10px rgba(255,255,255,.95),0 1px 0 rgba(255,255,255,.7);border:1px solid rgba(190,208,200,.55);}' +
      '#fridgeZoneMap.fz-3d .fz-shelves::before{content:"";position:absolute;left:12px;right:12px;top:4px;height:7px;border-radius:6px;background:linear-gradient(90deg,rgba(255,255,255,.9),rgba(255,255,255,.25) 55%,rgba(255,255,255,.8));pointer-events:none;}' +
      /* 문짝(도어) 입체감 */
      '#fridgeZoneMap.fz-3d .fz-door{filter:drop-shadow(5px 7px 8px rgba(27,59,49,.24));}' +
      '#fridgeZoneMap.fz-3d .fz-door-block{border-radius:16px;background:linear-gradient(180deg,#FFFFFF 0%,#EEF5F2 50%,#DCE8E3 100%);}' +
      '#fridgeZoneMap.fz-3d .fz-comp{border-radius:18px;background:linear-gradient(180deg,rgba(255,255,255,.55),rgba(240,247,244,.35));box-shadow:inset 0 2px 5px rgba(27,59,49,.08),0 1px 0 rgba(255,255,255,.7);padding:8px;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-head{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:999px;background:#F4F8F6;border:1px solid #DDE8E3;box-shadow:0 2px 0 #D3E0DA;font-weight:800;color:#0F172A !important;text-shadow:none;opacity:1 !important;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-freezer .fz-comp-head{background:#EAF2FE;border-color:#C9DCF4;color:#123A6B !important;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-custom .fz-comp-head{background:#F2ECFB;border-color:#DCCFF2;color:#3B2A66 !important;}' +
      '#fridgeZoneMap.fz-3d .fz-comp-title{color:#0F172A !important;opacity:1 !important;}' +
      '#fridgeZoneMap.fz-3d .fz-2d-grid,#fridgeZoneMap.fz-3d .fz-side-grid{filter:drop-shadow(0 10px 16px rgba(27,59,49,.16));}' +
      '#fridgeZoneMap.fz-3d .fz-drawers{perspective:700px;}' +
      '#fridgeZoneMap.fz-3d .fz-drawers .fz-block{transform:perspective(600px) rotateX(4deg);}' +
      '#fridgeZoneMap.fz-3d .fz-drawers .fz-block:active{transform:perspective(600px) rotateX(4deg) translateY(3px) scale(.985);}' +
      '#fridgeZoneMap.fz-3d .fz-block-ic{filter:drop-shadow(0 2px 1px rgba(27,59,49,.18));}' +
      '#fridgeZoneMap.fz-3d .fz-block-count{box-shadow:0 2px 0 rgba(27,59,49,.18),inset 0 1px 0 rgba(255,255,255,.7);}' +
      /* 3D 칸 편집 툴바 */
      '.fz3-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:2px 0 10px;padding:8px 10px;border-radius:14px;background:linear-gradient(180deg,#F7FAF9,#EBF2EF);border:1px solid #D8E4DF;box-shadow:0 3px 0 #D2DFDA,inset 0 1px 0 #fff;font-size:11.5px;font-weight:800;color:#1E3A32;}' +
      '.fz3-toolbar .fz3-tb-label{display:inline-flex;align-items:center;gap:4px;color:#2E6E5C;}' +
      '.fz3-toolbar .fz3-select{height:32px;border-radius:10px;border:1px solid #CBDAD4;background:#fff;font-family:inherit;font-size:11.5px;font-weight:800;padding:0 6px;color:#173029;}' +
      '.fz3-toolbar .fz3-btn{height:32px;padding:0 11px;border-radius:10px;border:1px solid #C9DDD5;background:linear-gradient(180deg,#FFFFFF,#E9F3EE);color:#173029;font-family:inherit;font-size:11.5px;font-weight:800;cursor:pointer;box-shadow:0 3px 0 #C9DBD4,inset 0 1px 0 #fff;}' +
      '.fz3-toolbar .fz3-btn:active{transform:translateY(2px);box-shadow:0 1px 0 #C9DBD4;}' +
      '.fz3-toolbar .fz3-count{margin-left:auto;font-size:11px;color:#4F7B6C;font-weight:800;}' +
      '.fz-3d-badge{display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:999px;background:#E6F4EE;border:1px solid #C7E2D6;color:#1E6B51;font-size:10.5px;font-weight:800;}';
    document.head.appendChild(st);
  }

  /** 기존 평면 맵 DOM 을 3D 입체 셸로 감싼다 */
  function decorate(mapEl) {
    if (!mapEl) return;
    injectStyle();
    mapEl.classList.add('fz-3d');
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
    // 문짝 칸: 기존 문짝 블록 뒤에
    var doorBase = mapEl.querySelector('[data-fz-slot="fridge_door_r"]') || mapEl.querySelector('[data-fz-slot="fridge_door"]');
    if (doorBase && doorBase.parentNode) {
      var dp = doorBase.parentNode, anchor = doorBase;
      for (var j = 1; j <= l.door; j++) {
        var n2 = makeNode('door', j); if (!n2) continue;
        dp.insertBefore(n2, anchor.nextSibling); anchor = n2;
      }
    }
    // 냉동실 칸
    var frz = mapEl.querySelector('[data-fz-slot="freezer"]');
    if (frz && frz.parentNode) {
      var fp = frz.parentNode;
      for (var k = 1; k <= l.freezer; k++) { var n3 = makeNode('freezer', k); if (n3) fp.appendChild(n3); }
    }
    // 서랍
    var drawerHost = shelves || (frz && frz.parentNode) || null;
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
    var base = { '4door': { main: 2, door: 1, freezer: 1, drawer: 2 }, 'sidemount': { main: 2, door: 1, freezer: 1, drawer: 0 }, 'twodoor': { main: 1, door: 1, freezer: 1, drawer: 0 }, 'minidoor': { main: 1, door: 1, freezer: 1, drawer: 0 } }[t];
    var l = {
      main: clampN((Number(json.mainShelves) || 0) - base.main),
      door: clampN((Number(json.doorShelves) || 0) - base.door),
      freezer: clampN((Number(json.freezer) || 0) - base.freezer),
      drawer: clampN((Number(json.drawers) || 0) - base.drawer)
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

  function layoutSummary() {
    var l = read();
    var bits = GROUPS.filter(function (g) { return l[g] > 0; }).map(function (g) { return GROUP_LABEL[g] + ' +' + l[g]; });
    var fromAi = '';
    try { fromAi = localStorage.getItem(RAW_KEY) ? 'AI 맞춤 3D 도면' : ''; } catch (e) {}
    return [fromAi].concat(bits).filter(Boolean).join(' · ') || '기본 3D 도면';
  }

  window.WooriFridge3D = {
    version: '1.0.0',
    KEY: KEY,
    RAW_KEY: RAW_KEY,
    GROUPS: GROUPS,
    GROUP_LABEL: GROUP_LABEL,
    read: read,
    write: write,
    slotId: slotId,
    ensureSlots: ensureSlots,
    addSlot: addSlot,
    delSlot: delSlot,
    renameTarget: renameTarget,
    decorate: decorate,
    applyCustom: applyCustom,
    applyAiLayout: applyAiLayout,
    layoutSummary: layoutSummary,
    injectStyle: injectStyle
  };
  if (typeof document !== 'undefined') {
    if (document.readyState !== 'loading') injectStyle();
    else document.addEventListener('DOMContentLoaded', function () { try { injectStyle(); } catch (e) {} });
  }
})();
