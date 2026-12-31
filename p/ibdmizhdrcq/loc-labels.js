/* ============================================================
 * 포켓집사 — 📍 보관 위치 한글 표시 라벨 (v1.0.219)
 * ------------------------------------------------------------
 * · 내부 저장 키(room_temp · fridge_veg · freezer …)는 그대로 두고
 *   화면에 보여 줄 때만 일관된 한글 이름으로 바꾼다.
 * · 미리보기·수정 카드·팬트리 목록·요약 문구 어디서든 같은 이름을 쓴다.
 * · 사용자가 한글 라벨을 그대로 고쳐 저장하면 내부 키로 되돌려 보존한다.
 * ============================================================ */
(function () {
  'use strict';
  var VERSION = '1.0.219';
  var DISPLAY = {
    room_temp: '실온 · 팬트리',
    fridge_veg: '신선·야채칸',
    fridge_shelf_top: '냉장 상단 선반',
    fridge_shelf_mid: '냉장 중단 선반',
    fridge_door_l: '왼쪽 문짝',
    fridge_door_r: '오른쪽 문짝',
    fridge_door: '냉장 문짝',
    fridge_egg: '계란칸',
    freezer: '냉동실',
    freezer_door: '냉동실 문짝',
    custom_zone: '맞춤 선반',
    custom_door: '맞춤 문짝',
    kimchi: '김치냉장고',
    kimchi_top: '김치 상칸',
    kimchi_mid: '김치 중칸',
    kimchi_bot: '김치 하칸',
    kimchi_l: '김치 왼칸',
    kimchi_r: '김치 오른칸',
    pantry: '팬트리',
    storage: '창고',
    med: '약장'
  };
  // 한글 라벨 → 내부 키 (공백·기호 차이를 흡수해 비교)
  function _norm(s) {
    return String(s == null ? '' : s).replace(/[\s·.,\-_/()]+/g, '').replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu, '').toLowerCase();
  }
  var REVERSE = {};
  Object.keys(DISPLAY).forEach(function (k) { REVERSE[_norm(DISPLAY[k])] = k; });
  // 자주 쓰는 짧은 한글 이름도 내부 키로 되돌린다
  var ALIAS = {
    '실온팬트리': 'room_temp', '실온': 'room_temp', '상온': 'room_temp', '팬트리실온': 'room_temp', '상온양념장': 'room_temp', '실온양념장': 'room_temp',
    '신선야채칸': 'fridge_veg', '신선야채실': 'fridge_veg', '야채칸': 'fridge_veg', '신선칸': 'fridge_veg',
    '냉장상단선반': 'fridge_shelf_top', '상단선반': 'fridge_shelf_top',
    '냉장중단선반': 'fridge_shelf_mid', '중단선반': 'fridge_shelf_mid',
    '왼쪽문짝': 'fridge_door_l', '오른쪽문짝': 'fridge_door_r',
    '냉장문짝': 'fridge_door', '계란칸': 'fridge_egg', '멀티수납코너': 'fridge_egg',
    '냉동실': 'freezer', '냉동고': 'freezer', '냉동실문짝': 'freezer_door',
    '맞춤선반': 'custom_zone', '맞춤문짝': 'custom_door',
    '김치냉장고': 'kimchi', '김치상칸': 'kimchi_top', '김치중칸': 'kimchi_mid', '김치하칸': 'kimchi_bot', '김치왼칸': 'kimchi_l', '김치오른칸': 'kimchi_r'
  };
  Object.keys(ALIAS).forEach(function (k) { if (!REVERSE[k]) REVERSE[k] = ALIAS[k]; });

  /** 내부 키인지 (room_temp · fridge_veg · freezer …) */
  function isKey(v) { var s = String(v == null ? '' : v).trim(); return !!s && Object.prototype.hasOwnProperty.call(DISPLAY, s); }
  /** 화면 표시용 한글 이름 — 내부 키면 한글로, 이미 한글/자유 텍스트면 그대로 */
  function display(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (Object.prototype.hasOwnProperty.call(DISPLAY, s)) return DISPLAY[s];
    if (/^fz3_/.test(s)) {
      try {
        var fz = window.WooriFridgeZones;
        if (fz && typeof fz.display === 'function') { var d = fz.display(s); if (d && d !== s && !/^fz3_/.test(String(d))) return d; }
        if (fz && typeof fz.label === 'function') { var l = fz.label(s); if (l && l !== s && !/^fz3_/.test(String(l))) return l; }
      } catch (e) {}
      var m = /^fz3_(main|door|freezer|drawer)_(\d+)$/.exec(s);
      if (m) return '추가 칸 ' + ({ main: '선반 ', door: '문짝 ', freezer: '냉동 ', drawer: '서랍 ' }[m[1]] || '') + m[2];
      return '추가 칸';
    }
    return s;
  }
  /** 한글 라벨(또는 내부 키) → 내부 키. 모르는 자유 텍스트면 '' */
  function keyOfLabel(label) {
    var s = String(label == null ? '' : label).trim();
    if (!s) return '';
    if (Object.prototype.hasOwnProperty.call(DISPLAY, s)) return s;
    var n = _norm(s);
    return REVERSE[n] || '';
  }
  /** 저장 직전 정리 — 화면에 보이던 한글 라벨이면 내부 키로 되돌리고, 자유 텍스트는 그대로 둔다 */
  function normalizeForSave(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    var k = keyOfLabel(s);
    return k || s;
  }
  window.WooriLocLabels = {
    VERSION: VERSION,
    DISPLAY: DISPLAY,
    isKey: isKey,
    display: display,
    keyOfLabel: keyOfLabel,
    normalizeForSave: normalizeForSave
  };
})();
