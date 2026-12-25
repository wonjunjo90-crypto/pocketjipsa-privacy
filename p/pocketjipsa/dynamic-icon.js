/* ============================================================
 * 포켓집사 — 🐱 치즈 태비 7종 동적 아이콘 (APK + PWA 공용 · 스토어판 포함)
 *
 *  · 앱 안 헤더 고양이 + 갤럭시 상단 알림 퀵 바 아이콘 + 안드로이드 바탕화면 아이콘(activity-alias)
 *    을 "오늘 날짜"에 맞춰 7종 치즈 태비 중 하나로 바꾼다.
 *  · 우선순위
 *      1) 생일 당일 (fam_bday_* · parent_* · member_bday_* · people_bday_*, 양력/음력 오늘 매칭) → birthday
 *         + 헤더·상단 알림 퀵 바에 "🎂 오늘은 ○○○님 생일!" (여러 명이면 쉼표 연결)
 *      2) 크리스마스 (12/24~12/25) → christmas
 *      3) 새해 첫날 (1/1) → new_year
 *      4) 설날·추석 명절 (2026~2030 연휴 테이블) → holiday
 *      5) 어린이날 (5/5) → childrens_day
 *      6) 한글날 (10/9) → hangul_day
 *      7) 평소 → default
 *  · ⚙️ 메뉴 편집 토글(기본 ON)을 끄면 항상 default 로 돌아간다.
 *  · #2(지출 초과) · #3(절약 성공) 아이콘은 쓰지 않는다.
 * ============================================================ */
(function () {
  var LS = window.localStorage;
  var TOGGLE_KEY = 'dyn_icon_enabled';
  var REMOTE_KEY = 'dyn_icon_remote_state';
  var ICON_BASE = 'assets/cheese-tabby/';

  // 사용하는 7종만 (2번 지출초과 · 3번 절약성공 제외)
  var STATES = {
    default: { label: '기본', emoji: '🐱' },
    christmas: { label: '크리스마스', emoji: '🎄' },
    holiday: { label: '명절', emoji: '🧧' },
    childrens_day: { label: '어린이날', emoji: '🎈' },
    new_year: { label: '새해 첫날', emoji: '🌅' },
    birthday: { label: '생일', emoji: '🎂' },
    hangul_day: { label: '한글날', emoji: '📜' }
  };
  var STATE_ORDER = ['birthday', 'christmas', 'new_year', 'holiday', 'childrens_day', 'hangul_day', 'default'];

  // 설날·추석 연휴 (음력 1/1 · 8/15 전날·당일·다음날) — 2026~2030
  var HOLIDAY_DATES = {
    '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
    '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
    '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴',
    '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
    '2028-01-26': '설날 연휴', '2028-01-27': '설날', '2028-01-28': '설날 연휴',
    '2028-10-02': '추석 연휴', '2028-10-03': '추석', '2028-10-04': '추석 연휴',
    '2029-02-12': '설날 연휴', '2029-02-13': '설날', '2029-02-14': '설날 연휴',
    '2029-09-21': '추석 연휴', '2029-09-22': '추석', '2029-09-23': '추석 연휴',
    '2030-02-02': '설날 연휴', '2030-02-03': '설날', '2030-02-04': '설날 연휴',
    '2030-09-11': '추석 연휴', '2030-09-12': '추석', '2030-09-13': '추석 연휴'
  };

  // 음력 생일 → 양력 변환용 한국 음력 월 길이표 (2024~2032)
  //   start: 그 음력 해 1/1 의 양력 날짜 · leap: 윤달이 있는 음력 월(0=없음) · months: 음력 1월부터 순서대로 각 달의 일수(윤달 포함)
  var LUNAR_TABLE = {
    2024: { start: '2024-02-10', leap: 0, months: [29, 30, 29, 29, 30, 29, 30, 30, 29, 30, 30, 29] },
    2025: { start: '2025-01-29', leap: 6, months: [30, 29, 30, 29, 29, 30, 29, 30, 29, 30, 30, 30, 29] },
    2026: { start: '2026-02-17', leap: 0, months: [30, 29, 30, 29, 29, 30, 29, 30, 29, 30, 30, 30] },
    2027: { start: '2027-02-07', leap: 0, months: [29, 30, 29, 30, 29, 29, 30, 29, 29, 30, 30, 30] },
    2028: { start: '2028-01-27', leap: 5, months: [29, 30, 30, 29, 30, 29, 29, 30, 29, 29, 30, 30, 29] },
    2029: { start: '2029-02-13', leap: 0, months: [30, 30, 29, 30, 30, 29, 29, 30, 29, 29, 30, 30] },
    2030: { start: '2030-02-03', leap: 0, months: [29, 30, 29, 30, 30, 29, 30, 29, 30, 29, 30, 29] },
    2031: { start: '2031-01-23', leap: 3, months: [30, 29, 30, 29, 30, 29, 30, 30, 29, 30, 29, 30, 29] },
    2032: { start: '2032-02-11', leap: 0, months: [30, 29, 29, 30, 29, 30, 30, 29, 30, 30, 29, 30] }
  };
  var LUNAR_YEARS = Object.keys(LUNAR_TABLE).map(Number).sort(function (a, b) { return a - b; });

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymdOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseYmd(input) {
    if (input instanceof Date && !isNaN(input.getTime())) return ymdOf(input);
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(input || '').trim());
    if (m) return m[1] + '-' + pad2(Number(m[2])) + '-' + pad2(Number(m[3]));
    var now = new Date();
    return ymdOf(now);
  }
  function utcDays(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return 0;
    return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
  }

  // 양력 날짜 → 음력 { year, month, day, leap } (표 범위 밖이면 null)
  function solarToLunar(ymd) {
    var days = utcDays(ymd);
    for (var i = 0; i < LUNAR_YEARS.length; i++) {
      var y = LUNAR_YEARS[i];
      var row = LUNAR_TABLE[y];
      var start = utcDays(row.start);
      var next = LUNAR_TABLE[y + 1];
      if (days < start) continue;
      if (next && days >= utcDays(next.start)) continue;
      var off = days - start;
      var seq = [];
      for (var m = 1; m <= 12; m++) {
        seq.push({ month: m, leap: false });
        if (row.leap === m) seq.push({ month: m, leap: true });
      }
      if (seq.length !== row.months.length) continue;
      for (var j = 0; j < seq.length; j++) {
        var len = row.months[j];
        if (off < len) return { year: y, month: seq[j].month, day: off + 1, leap: seq[j].leap };
        off -= len;
      }
    }
    return null;
  }

  function isEnabled() {
    try { return LS.getItem(TOGGLE_KEY) !== '0'; } catch (e) { return true; }
  }
  function setEnabled(on) {
    var v = on ? '1' : '0';
    try { LS.setItem(TOGGLE_KEY, v); } catch (e) {}
    updateToggleUi();
    return apply();
  }
  function toggle() { return setEnabled(!isEnabled()); }

  // "MM-DD" 형태로 정규화. "0517", "5-17", "1990-05-17", "5월 17일" 모두 허용
  function normalizeMmdd(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    var m = /(\d{1,2})\s*[-.\/월]\s*(\d{1,2})/.exec(s);
    if (m) {
      var mm = Number(m[1]), dd = Number(m[2]);
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) return pad2(mm) + '-' + pad2(dd);
    }
    m = /^(\d{2})(\d{2})$/.exec(s);
    if (m) {
      var mm2 = Number(m[1]), dd2 = Number(m[2]);
      if (mm2 >= 1 && mm2 <= 12 && dd2 >= 1 && dd2 <= 31) return pad2(mm2) + '-' + pad2(dd2);
    }
    return '';
  }
  function calTypeOf(o) {
    var c = String((o && (o.calType || o.calendar || o.calendarType || o.lunarType || o.type)) || '').toLowerCase();
    if (o && o.lunar === true) return 'lunar';
    if (o && o.lunar === false) return 'solar';
    if (/음력|lunar|^l$/.test(c)) return 'lunar';
    return 'solar';
  }

  function birthdayFromObject(raw, fallbackName, key) {
    if (!raw) return null;
    if (typeof raw === 'string' || typeof raw === 'number') {
      var mmddStr = normalizeMmdd(raw);
      if (!mmddStr) {
        // "원준 05-17" 처럼 이름과 날짜가 섞인 문자열
        var mm0 = /(\d{1,2})\s*[-.\/월]\s*(\d{1,2})/.exec(String(raw));
        if (mm0) { mmddStr = normalizeMmdd(mm0[0]); }
      }
      if (!mmddStr) return null;
      return { name: fallbackName || '가족', mmdd: mmddStr, calType: 'solar', nextSolar: '' };
    }
    if (typeof raw !== 'object') return null;
    var name = String(raw.name || raw.role || raw.who || raw.label || raw.title || raw.member || raw.nickname || fallbackName || '').trim();
    var mmdd = normalizeMmdd(raw.bday || raw.mmdd || raw.birthday || raw.birth || raw.date || raw.solar || '');
    var cal = calTypeOf(raw);
    if (!mmdd && raw.lunar) {
      mmdd = normalizeMmdd(raw.lunar);
      if (mmdd) cal = 'lunar';
    }
    if (!mmdd) return null;
    // 생년월일 YYYY-MM-DD 가 들어 있으면 MM-DD 로
    var ymd = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(raw.bday || raw.birthday || raw.birth || raw.date || ''));
    if (ymd) mmdd = pad2(Number(ymd[2])) + '-' + pad2(Number(ymd[3]));
    return {
      name: name || '가족',
      mmdd: mmdd,
      calType: cal,
      nextSolar: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.nextSolar || '')) ? String(raw.nextSolar) : ''
    };
  }

  function loadBirthdays() {
    var out = [];
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k) continue;
        var raw = LS.getItem(k);
        if (!raw) continue;
        var isFam = k.indexOf('fam_bday_') === 0;
        var isParent = k.indexOf('parent_') === 0;
        var isMember = k.indexOf('member_bday_') === 0 || k.indexOf('people_bday_') === 0;
        if (!isFam && !isParent && !isMember) continue;
        var suffix = k.replace(/^(fam_bday_|parent_|member_bday_|people_bday_)/, '');
        var fallback = '';
        if (isFam || isMember) {
          // 키 뒤쪽이 사람 이름일 수 있다 (fam_bday_원준 등) — URL 인코딩도 풀어 본다
          try { fallback = decodeURIComponent(suffix); } catch (e) { fallback = suffix; }
          if (/^(name|bday|birthday|\d+)$/i.test(fallback)) fallback = '';
        }
        var obj = null;
        try { obj = JSON.parse(raw); } catch (e) { obj = raw; }
        var b = birthdayFromObject(obj, fallback, k);
        if (b) out.push(b);
      }
      // 구성원(people) 목록이 객체(생일 포함)로 저장된 경우도 지원
      try {
        var pn = JSON.parse(LS.getItem('people_names') || 'null');
        if (Array.isArray(pn)) {
          pn.forEach(function (p) {
            if (p && typeof p === 'object') {
              var b2 = birthdayFromObject(p, String(p.name || ''), 'people_names');
              if (b2) out.push(b2);
            }
          });
        }
      } catch (e2) {}
    } catch (e) {}
    // 같은 사람 중복 제거
    var seen = {};
    return out.filter(function (b) {
      var id = b.name + '|' + b.mmdd + '|' + b.calType;
      if (seen[id]) return false;
      seen[id] = true;
      return true;
    });
  }

  function birthdayNamesFor(date) {
    var ymd = parseYmd(date);
    var y = Number(ymd.slice(0, 4)), mm = Number(ymd.slice(5, 7)), dd = Number(ymd.slice(8, 10));
    var lunarToday = solarToLunar(ymd);
    var names = [];
    loadBirthdays().forEach(function (b) {
      if (!b || !b.mmdd) return;
      var bm = /^(\d{2})-(\d{2})$/.exec(b.mmdd);
      if (!bm) return;
      var bmm = Number(bm[1]), bdd = Number(bm[2]);
      var hit = false;
      if (b.calType === 'lunar') {
        if (b.nextSolar && b.nextSolar === ymd) hit = true;
        else if (lunarToday && lunarToday.month === bmm && lunarToday.day === bdd) hit = true;
      } else {
        if (bmm === mm && bdd === dd) hit = true;
        if (b.nextSolar && b.nextSolar === ymd) hit = true;
      }
      if (hit) {
        var nm = String(b.name || '가족').replace(/\s*님$/, '').trim() || '가족';
        if (names.indexOf(nm) < 0) names.push(nm);
      }
    });
    return names;
  }

  function bdayTextFor(names) {
    if (!names || !names.length) return '';
    return '🎂 오늘은 ' + names.map(function (n) { return n + '님'; }).join(', ') + ' 생일!';
  }

  // 우선순위에 따라 오늘의 아이콘 상태 결정
  function resolveForDate(date) {
    var ymd = parseYmd(date);
    var mm = Number(ymd.slice(5, 7)), dd = Number(ymd.slice(8, 10));
    var bdays = birthdayNamesFor(ymd);
    if (bdays.length) return { key: 'birthday', label: STATES.birthday.label, birthdayNames: bdays, bdayText: bdayTextFor(bdays), date: ymd, reason: 'birthday' };
    if (mm === 12 && (dd === 24 || dd === 25)) return { key: 'christmas', label: STATES.christmas.label, birthdayNames: [], bdayText: '', date: ymd, reason: 'christmas' };
    if (mm === 1 && dd === 1) return { key: 'new_year', label: STATES.new_year.label, birthdayNames: [], bdayText: '', date: ymd, reason: 'new_year' };
    if (HOLIDAY_DATES[ymd]) return { key: 'holiday', label: STATES.holiday.label, holidayName: HOLIDAY_DATES[ymd], birthdayNames: [], bdayText: '', date: ymd, reason: 'holiday' };
    if (mm === 5 && dd === 5) return { key: 'childrens_day', label: STATES.childrens_day.label, birthdayNames: [], bdayText: '', date: ymd, reason: 'childrens_day' };
    if (mm === 10 && dd === 9) return { key: 'hangul_day', label: STATES.hangul_day.label, birthdayNames: [], bdayText: '', date: ymd, reason: 'hangul_day' };
    return { key: 'default', label: STATES.default.label, birthdayNames: [], bdayText: '', date: ymd, reason: 'default' };
  }

  function resolve(date) {
    var d = date ? parseYmd(date) : ymdOf(new Date());
    if (!isEnabled()) {
      var base = resolveForDate(d);
      return { key: 'default', label: STATES.default.label, birthdayNames: [], bdayText: '', date: base.date, reason: 'disabled', wouldBe: base.key };
    }
    return resolveForDate(d);
  }

  function iconSrc(key) { return ICON_BASE + (STATES[key] ? key : 'default') + '.png'; }

  function currentDate() { return ymdOf(new Date()); }

  function updateToggleUi() {
    try {
      var cb = document.getElementById('dynIconToggle');
      if (cb) cb.checked = isEnabled();
      var st = document.getElementById('dynIconToggleState');
      if (st) st.textContent = isEnabled() ? '켜짐' : '꺼짐';
      var desc = document.getElementById('dynIconNowDesc');
      if (desc) {
        var s = resolve();
        var extra = s.bdayText || (s.key === 'holiday' && s.holidayName ? '🧧 ' + s.holidayName + ' 연휴' : '');
        desc.textContent = '오늘: ' + STATES[s.key].emoji + ' ' + STATES[s.key].label + (extra ? ' · ' + extra : '');
      }
    } catch (e) {}
  }

  function pushNative(state) {
    // 안드로이드: DynamicIconPlugin(PocketDynamicIcon) → 바탕화면 아이콘(activity-alias) + 상단 알림 퀵 바 갱신
    var cap = window.Capacitor;
    var plugin = cap && cap.Plugins && cap.Plugins.PocketDynamicIcon;
    if (!plugin || typeof plugin.setIcon !== 'function') return;
    var sig = state.key + '|' + (state.bdayText || '');
    try {
      var prev = LS.getItem(REMOTE_KEY) || '';
      if (prev === sig) return;
      LS.setItem(REMOTE_KEY, sig);
      Promise.resolve(plugin.setIcon({
        key: state.key,
        birthdayText: state.bdayText || '',
        birthdayNames: (state.birthdayNames || []).join(', ')
      })).catch(function () { try { LS.setItem(REMOTE_KEY, ''); } catch (e) {} });
    } catch (e) {}
  }

  function apply(date) {
    var state = resolve(date);
    try {
      // 💰 가계부 히어로 오른쪽 집사는 지출 상황 4단계(index.html · WooriLedgerMood)가 따로 그린다.
      //    이 모듈은 바탕화면 아이콘(activity-alias) · 상단 알림 퀵 바 · 생일 배너만 담당한다.
      var dynImg = document.getElementById('dynIconPreviewImg');
      if (dynImg) dynImg.setAttribute('src', iconSrc(state.key));
      var banner = document.getElementById('heroBdayBanner');
      if (banner) {
        if (state.bdayText) {
          banner.textContent = state.bdayText;
          banner.style.display = 'block';
        } else {
          banner.textContent = '';
          banner.style.display = 'none';
        }
      }
      // 빠른 기록 팝업 등 헤더 밖에서도 현재 상태를 읽을 수 있게
      document.documentElement.setAttribute('data-icon-state', state.key);
    } catch (e) {}
    pushNative(state);
    updateToggleUi();
    return state;
  }

  var lastDate = currentDate();
  function applyIfDateChanged() {
    var today = currentDate();
    if (today !== lastDate) { lastDate = today; apply(); }
  }

  function init() {
    try {
      apply();
      setInterval(applyIfDateChanged, 60000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) { lastDate = currentDate(); apply(); } });
      window.addEventListener('focus', function () { lastDate = currentDate(); apply(); });
      var cb = document.getElementById('dynIconToggle');
      if (cb) cb.addEventListener('change', function () { setEnabled(!!cb.checked); });
      var openBtn = document.getElementById('editHubNamesBtn');
      if (openBtn) openBtn.addEventListener('click', function () { setTimeout(updateToggleUi, 0); });
    } catch (e) {}
  }

  window.PocketIconState = {
    STATES: STATES,
    STATE_ORDER: STATE_ORDER,
    HOLIDAY_DATES: HOLIDAY_DATES,
    LUNAR_TABLE: LUNAR_TABLE,
    isEnabled: isEnabled,
    setEnabled: setEnabled,
    toggle: toggle,
    resolve: resolve,
    resolveForDate: resolveForDate,
    birthdayNamesFor: birthdayNamesFor,
    bdayTextFor: bdayTextFor,
    solarToLunar: solarToLunar,
    iconSrc: iconSrc,
    loadBirthdays: loadBirthdays,
    apply: apply,
    updateToggleUi: updateToggleUi
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
