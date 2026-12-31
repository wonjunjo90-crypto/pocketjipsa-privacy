/* ============================================================
 * 포켓집사 — 🧪 v3.0 대비 Online-SDFT 방식 지연 피드백 에피소드 로거 (sdft-logger-v202.js)
 * ------------------------------------------------------------
 *  · 순수 JS · 0MB · 기기 안 전용(외부 전송 0건)
 *  · 앱이 내린 자동 제안/기록(context·action·source)과 그 직후~나중의 사용자 반응
 *    (kept / edited / deleted / undone)을 JSONL 로컬 큐(pjs_sdft_episodes_v1)에 조용히 기록
 *  · confirmed_only 플래그 포함 — 사용자가 확인·수정한 반응만 학습 연료(confirmed_only:true)로 표시
 *  · 나중에 LoRA / Online-SDFT 온디바이스 학습의 연료로 바로 쓸 수 있게 스키마 고정
 *  · 기존 trust-v202 자동 기록/오답노트/되돌리기에 자동 연결(monkey-hook)
 * ============================================================ */
(function (root) {
  'use strict';
  var VERSION = '3.0.0-pre';
  var K_QUEUE = 'pjs_sdft_episodes_v1';
  var MAX = 500;

  function now() { return Date.now(); }
  function read() { try { var a = JSON.parse(localStorage.getItem(K_QUEUE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function write(a) { try { localStorage.setItem(K_QUEUE, JSON.stringify((a || []).slice(-MAX))); } catch (e) {} }
  function newId() { return 'ep_' + now().toString(36) + Math.floor(Math.random() * 90 + 10).toString(36); }

  /** 자동 제안/기록 1건 기록 — confirmed_only 는 사용자 반응이 확인된 경우에만 true 로 올라간다 */
  function logEpisode(ep) {
    ep = ep || {};
    var arr = read();
    var item = {
      id: ep.id || newId(), at: ep.at || now(), ts: ep.at || now(),
      context: String(ep.context || '').slice(0, 300),
      action: String(ep.action || '').slice(0, 200),
      source: String(ep.source || 'auto'),
      auto: ep.auto !== false,
      confidence: (typeof ep.confidence === 'number') ? ep.confidence : null,
      feedback: null, feedbackAt: null, detail: ep.detail || null,
      confirmed_only: false,
      version: VERSION
    };
    arr.push(item); write(arr);
    return item;
  }
  /** 사용자 반응 기록: type = kept | edited | deleted | undone */
  function recordFeedback(id, type, detail) {
    var arr = read(); var hit = null;
    if (id) { for (var i = arr.length - 1; i >= 0; i--) if (arr[i] && arr[i].id === id) { hit = arr[i]; break; } }
    if (!hit && (type === 'deleted' || type === 'undone')) {
      // id 를 못 찾아도 반응 자체는 남긴다 (지연 피드백) — 새 에피소드를 만들고 그 id 로 다시 찾는다
      var created = logEpisode({ context: 'late-feedback', action: id || '', source: 'feedback' });
      arr = read();
      for (var j = arr.length - 1; j >= 0; j--) if (arr[j] && arr[j].id === created.id) { hit = arr[j]; break; }
    }
    if (!hit) return null;
    hit.feedback = String(type || '');
    hit.feedbackAt = now();
    if (detail != null) hit.detail = detail;
    // 확인된 사용자 반응(kept/edited/deleted/undone)만 confirmed_only = true
    hit.confirmed_only = true;
    write(arr);
    return hit;
  }
  function listEpisodes() { return read(); }
  /** JSONL(한 줄에 1 JSON) — Online-SDFT/LoRA 학습 파일로 그대로 투입 가능 */
  function exportJsonl(opts) {
    opts = opts || {};
    var arr = read().filter(function (e) { return e && (!opts.confirmedOnly || e.confirmed_only === true); });
    return arr.map(function (e) { return JSON.stringify(e); }).join('\n');
  }
  function stats() {
    var arr = read(); var out = { total: arr.length, confirmed: 0, pending: 0, byFeedback: { kept: 0, edited: 0, deleted: 0, undone: 0 } };
    arr.forEach(function (e) {
      if (!e) return;
      if (e.confirmed_only) out.confirmed++; else out.pending++;
      if (e.feedback && out.byFeedback[e.feedback] != null) out.byFeedback[e.feedback]++;
    });
    return out;
  }
  function clear() { try { localStorage.removeItem(K_QUEUE); } catch (e) {} }

  /* 기존 흐름 자동 연결 — trust-v202 자동 기록/오답노트/되돌리기가 생기면 조용히 에피소드로 남긴다 */
  function hookTrust() {
    try {
      var T = root.WooriTrustV202; if (!T || T.__sdftHooked) return;
      T.__sdftHooked = true;
      var origRec = T.recordAutoHistory, origUndo = T.undoAutoRecord, origNote = T.noteCorrection;
      if (typeof origRec === 'function') {
        T.recordAutoHistory = function (entry) {
          var item = origRec.apply(this, arguments);
          try { var ep = logEpisode({ context: (entry && entry.label) || '', action: (entry && entry.txId) || '', source: (entry && entry.source) || 'auto', auto: true }); if (item && ep) item._episodeId = ep.id; } catch (e) {}
          return item;
        };
      }
      if (typeof origUndo === 'function') {
        T.undoAutoRecord = function (id) {
          var arr = (typeof T.listAutoHistory === 'function') ? T.listAutoHistory() : [];
          var it = arr.filter(function (x) { return x && x.id === id; })[0];
          var res = origUndo.apply(this, arguments);
          try { if (it && it._episodeId) recordFeedback(it._episodeId, 'undone', { txId: it.txId }); else recordFeedback('undo:' + id, 'undone', { autoRecordId: id }); } catch (e) {}
          return res;
        };
      }
      if (typeof origNote === 'function') {
        T.noteCorrection = function (recognized, corrected, context) {
          var hit = origNote.apply(this, arguments);
          try { var ep = logEpisode({ context: String(context || ''), action: String(recognized || ''), source: 'ocr', auto: true }); if (ep) recordFeedback(ep.id, 'edited', { corrected: String(corrected || '') }); } catch (e) {}
          return hit;
        };
      }
    } catch (e) {}
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(hookTrust, 0); });
    else setTimeout(hookTrust, 0);
  }
  hookTrust();

  var api = {
    VERSION: VERSION, K_QUEUE: K_QUEUE,
    logEpisode: logEpisode, recordFeedback: recordFeedback, listEpisodes: listEpisodes,
    exportJsonl: exportJsonl, stats: stats, clear: clear,
    FEEDBACK_TYPES: ['kept', 'edited', 'deleted', 'undone'],
    /** Online-SDFT/LoRA 학습 연료 규격(문서·카탈로그용 메타) */
    SCHEMA: { fields: ['id', 'at', 'context', 'action', 'source', 'auto', 'confidence', 'feedback', 'feedbackAt', 'detail', 'confirmed_only', 'version'], format: 'JSONL', confirmedOnly: true, onDeviceOnly: true, externalTransmission: 0 }
  };
  root.WooriSdftLogger = api;
})(typeof window !== 'undefined' ? window : globalThis);
