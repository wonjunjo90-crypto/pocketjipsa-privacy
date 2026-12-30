/* ============================================================
 * 포켓집사 — 🧠 익명 학습 함께하기 (learning-share.js) · v1.0.217 (#43677/#43698/#43890/#43895)
 * ------------------------------------------------------------
 * 설정·온보딩의 "(선택 · 기본 꺼짐)" 1칸으로 '확정된 정답만' 익명 공유에 동의한다.
 *  ① 가게명 → 카테고리
 *  ② 바코드 → 상품명·용량·보관위치
 *  ③ 상품 포장 앞면 사진·초경량 지문(복원 불가 소형 해시)
 *  ④ 익명 오답 패턴 태그
 * 절대 보내지 않는다: 영수증 · 얼굴 · 주소 · 전화 · 계좌 · 금액 · 사용자/기기 ID.
 * 동의 OFF(기본값) 이면 전송 0건 — 대기열에 넣지도, 어떤 요청도 보내지 않는다.
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.217';
  var K_CONSENT = 'pjs_learning_consent_v1';     // '1' = 동의(선택) · 기본 없음/0 = 꺼짐
  var K_QUEUE = 'pjs_learning_share_queue_v1';
  var MAX_QUEUE = 200;

  var EXPLANATION = '확정된 정답만 익명으로 함께 쌓아요 — ① 가게명→카테고리 ② 바코드→상품명·용량·보관위치 ③ 상품 포장 앞면 사진·초경량 지문(복원 불가) ④ 익명 오답 패턴 태그. 영수증·얼굴·주소·전화·계좌는 절대 제외해요.';
  var CONSENT_NOTE_ON = '🔓 동의함 — 확정된 정답만 익명으로 공유해요 (영수증·얼굴·주소·전화·계좌 절대 제외 · 언제든 끌 수 있음)';
  var CONSENT_NOTE_OFF = '🔒 동의하지 않으면(기본 꺼짐) 내 기록은 내 폰에만 남고, 아무것도 전송하지 않아요(전송 0건).';

  // 허용하는 '확정된 정답' 종류와 필드만 통과시킨다
  var ALLOWED_FIELDS = {
    merchant_category: ['merchant', 'category'],
    barcode_answer: ['code', 'name', 'qty', 'storage'],
    front_fingerprint: ['hash', 'code'],
    error_pattern: ['tag']
  };
  var FORBIDDEN_RE = /(?:주소|전화|계좌|카드번호|승인번호|영수증|얼굴|사진|금액|amount|price|phone|address|account|receipt|face|email|주민)/i;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function $id(id) { try { return document.getElementById(id); } catch (e) { return null; } }

  /** 동의 여부 — 기본은 항상 꺼짐(false) */
  function getConsent() { return lsGet(K_CONSENT) === '1'; }
  function canShare() { return getConsent(); }
  function readQueue() { try { var q = JSON.parse(lsGet(K_QUEUE) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } }
  function queueCount() { return readQueue().length; }

  function syncUI() {
    try {
      var on = getConsent();
      ['learningShareToggle', 'obLearningShare'].forEach(function (id) {
        var el = $id(id); if (el) el.checked = on;
      });
      var st = $id('learningShareState');
      if (st) { st.textContent = on ? '켜짐 · 동의함' : '(선택 · 기본 꺼짐)'; st.style.color = on ? '#1E5B46' : 'var(--quiet)'; }
      var note = $id('learningShareConsentNote');
      if (note) note.textContent = on ? CONSENT_NOTE_ON : CONSENT_NOTE_OFF;
      var qc = $id('learningShareQueueCount');
      if (qc) qc.textContent = '대기 중 ' + queueCount() + '건';
    } catch (e) {}
  }

  function setConsent(on) {
    var v = on ? '1' : '0';
    lsSet(K_CONSENT, v);
    if (!on) {
      // 동의 철회 → 아직 안 보낸 대기열 폐기 (전송 0건)
      try { localStorage.removeItem(K_QUEUE); } catch (e) {}
    }
    syncUI();
    return getConsent();
  }

  /** 확정 정답 payload 정리 — 허용된 종류·필드만 남기고 개인정보성 필드가 있으면 거부 */
  function sanitize(payload) {
    if (!payload || typeof payload !== 'object') return { ok: false, reason: 'empty' };
    var kind = String(payload.kind || '');
    var allowed = ALLOWED_FIELDS[kind];
    if (!allowed) return { ok: false, reason: 'kind_not_allowed' };
    var out = { kind: kind };
    var keys = Object.keys(payload);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i]; if (k === 'kind') continue;
      if (FORBIDDEN_RE.test(k)) return { ok: false, reason: 'forbidden_field:' + k };
      var v = payload[k];
      if (v != null && typeof v === 'object') return { ok: false, reason: 'nested_not_allowed' };
      if (allowed.indexOf(k) < 0) continue;
      if (v == null) continue;
      var s = String(v).trim().slice(0, 80);
      if (!s) continue;
      // 값 안에 전화번호·계좌처럼 긴 숫자열/URL/이메일이 있으면 거부
      if (/@|https?:\/\/|www\./i.test(s)) return { ok: false, reason: 'forbidden_value' };
      if (k === 'merchant' && /\d/.test(s)) return { ok: false, reason: 'forbidden_value' };
      if ((k === 'name' || k === 'tag' || k === 'category' || k === 'storage' || k === 'qty') && /\d{6,}/.test(s)) return { ok: false, reason: 'forbidden_value' };
      out[k] = s;
    }
    if (kind === 'merchant_category' && (!out.merchant || !out.category)) return { ok: false, reason: 'missing_fields' };
    if (kind === 'barcode_answer' && (!out.code || !out.name)) return { ok: false, reason: 'missing_fields' };
    if (kind === 'front_fingerprint' && (!out.hash || !out.code)) return { ok: false, reason: 'missing_fields' };
    if (kind === 'error_pattern' && !out.tag) return { ok: false, reason: 'missing_fields' };
    return { ok: true, data: out };
  }

  /**
   * 전송 시도 — 동의 OFF 이면 절대 아무것도 하지 않는다(전송 0건 · 대기열 0).
   * 동의 ON 이면 정리된 확정 정답만 로컬 대기열에 쌓고, 선택적 전송 훅이 있으면 넘긴다.
   *   → { ok, sent, queued, blocked, data? }
   */
  function submit(payload) {
    if (!getConsent()) return { ok: false, sent: 0, queued: 0, blocked: 'consent_off' };
    var san = sanitize(payload);
    if (!san.ok) return { ok: false, sent: 0, queued: 0, blocked: san.reason };
    var rec = Object.assign({ at: Date.now() }, san.data);
    var q = readQueue(); q.push(rec); if (q.length > MAX_QUEUE) q = q.slice(-MAX_QUEUE);
    lsSet(K_QUEUE, JSON.stringify(q));
    var sent = 0;
    try {
      if (typeof window.WooriLearningShareTransport === 'function') {
        var ok = window.WooriLearningShareTransport(rec);
        if (ok === true) { sent = 1; q.pop(); lsSet(K_QUEUE, JSON.stringify(q)); }
      }
    } catch (e) {}
    syncUI();
    return { ok: true, sent: sent, queued: Math.max(0, queueCount()), blocked: '' };
  }

  function contributeMerchant(merchant, category, opts) {
    opts = opts || {};
    if (opts.confirmed !== true && opts.confirmed !== undefined) return { ok: false, sent: 0, queued: 0, blocked: 'not_confirmed' };
    return submit({ kind: 'merchant_category', merchant: merchant, category: category });
  }
  function contributeBarcode(info) {
    info = info || {};
    return submit({ kind: 'barcode_answer', code: info.code, name: info.name, qty: info.qty, storage: info.storage });
  }
  function contributeFingerprint(info) {
    info = info || {};
    return submit({ kind: 'front_fingerprint', hash: info.hash || info.fp, code: info.code });
  }
  function contributeErrorPattern(tag) {
    return submit({ kind: 'error_pattern', tag: tag });
  }

  function bindUI() {
    try {
      ['learningShareToggle', 'obLearningShare'].forEach(function (id) {
        var el = $id(id); if (!el || el.dataset.lsBound) return;
        el.dataset.lsBound = '1';
        el.addEventListener('change', function () {
          var on = setConsent(!!el.checked);
          try { if (window.pocketBackShowToast) window.pocketBackShowToast(on ? '🧠 익명 학습 함께하기를 켰어요 (확정된 정답만 익명 공유)' : '🧠 익명 학습 함께하기를 껐어요 (전송 0건)'); } catch (e2) {}
        });
      });
      syncUI();
      var box = $id('learningShareSettingBox');
      if (box && !box.dataset.lsBoxBound) {
        box.dataset.lsBoxBound = '1';
        // 설정 화면은 탭 이동 때마다 다시 그려질 수 있어 열릴 때마다 동기화
        var syncSoon = function () { setTimeout(syncUI, 60); };
        document.addEventListener('click', syncSoon, true);
      }
    } catch (e) {}
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUI); else bindUI();
    setInterval(bindUI, 1500);
  }

  window.WooriLearningShare = {
    VERSION: VERSION,
    KEY_CONSENT: K_CONSENT,
    KEY_QUEUE: K_QUEUE,
    EXPLANATION: EXPLANATION,
    CONSENT_NOTE_ON: CONSENT_NOTE_ON,
    CONSENT_NOTE_OFF: CONSENT_NOTE_OFF,
    getConsent: getConsent,
    setConsent: setConsent,
    canShare: canShare,
    sanitize: sanitize,
    submit: submit,
    queue: readQueue,
    queueCount: queueCount,
    contributeMerchant: contributeMerchant,
    contributeBarcode: contributeBarcode,
    contributeFingerprint: contributeFingerprint,
    contributeErrorPattern: contributeErrorPattern,
    syncUI: syncUI,
    bindUI: bindUI
  };
})();
