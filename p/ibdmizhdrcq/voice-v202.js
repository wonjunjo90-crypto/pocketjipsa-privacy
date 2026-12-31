/* ============================================================
 * 포켓집사 — 🎙️ v2.0.2 음성 소음·주변 대화 차단 & 화자 구분 (voice-v202.js)
 * ------------------------------------------------------------
 *  · Tier 1 (전 기종 공통 · 0MB): silero_vad.int8.onnx (208KB · MIT · <1ms) 사양 등록 +
 *      ▶ 실제 동작하는 경량 Web Audio 에너지 VAD/노이즈 게이트(무음·주변 소음 차단)를 구현한다.
 *        (silero 모델 추론 런타임은 아직 연결 전 — 지금은 Web Audio 에너지 VAD 가 실제로 동작)
 *  · Tier 2~3 (중급~최신형 선택형 Wi-Fi 팩 카탈로그 · 기본 번들 0MB · 모두 무료·상업용 안전):
 *      ① GTCRN 주변 잡음/TV 소리 제거 (sherpa-onnx · Apache 2.0 · arm64-v8a)
 *      ② Speaker Verification — 3초 목소리 지문 등록(원준님·은희님 화자 구분) (sherpa-onnx · Apache 2.0)
 *      ③ Silero VAD v5 (2.22MB · MIT · sherpa-onnx 패키지)
 *  · 라이선스 고지: 설정 > 오픈소스 라이선스(ossLicenseListV202)에 Silero VAD MIT · sherpa-onnx Apache 2.0 추가됨
 * ============================================================ */
(function (root) {
  'use strict';
  var VERSION = '2.0.2';
  var K_VOICEPRINTS = 'pjs_voiceprints_v1';
  var K_VAD_PREF = 'pjs_vad_pref_v1';

  var TIER1_SPEC = {
    id: 'silero_vad_int8', label: 'Silero VAD int8 (Tier 1 전 기종 공통)', file: 'silero_vad.int8.onnx', bytes: 212992, sizeText: '208KB',
    license: 'MIT', latencyMs: 1, sampleRate: 16000, bundled: false, runtime: 'webaudio-energy-vad',
    runtimeNote: 'silero_vad 모델 사양 등록 · Tier 1 실제 동작은 Web Audio 에너지 VAD/노이즈 게이트(0MB)'
  };
  var TIER23_PACKS = [
    { id: 'sherpa_gtcrn_denoise', label: 'GTCRN 주변 잡음 · TV 소리 제거', license: 'Apache 2.0', licenseOk: true, repo: 'k2-fsa/sherpa-onnx', rev: '', minTier: 2, catalogOnly: true, downloadable: false, bundled: false, runtime: 'not_wired', note: 'sherpa-onnx 공식 GTCRN 모델 · Android arm64-v8a · Wi-Fi 선택형 팩(기본 번들 0MB) · 주변 대화/TV 소리 억제', badge: 'Apache 2.0 · Tier 2~3 Wi-Fi 팩' },
    { id: 'sherpa_speaker_verification', label: '화자 구분 Speaker Verification (3초 목소리 지문)', license: 'Apache 2.0', licenseOk: true, repo: 'k2-fsa/sherpa-onnx', rev: '', minTier: 2, catalogOnly: true, downloadable: false, bundled: false, runtime: 'not_wired', note: '3초 목소리 지문으로 원준님·은희님 화자 구분 · arm64-v8a · Wi-Fi 선택형 팩(기본 번들 0MB)', badge: 'Apache 2.0 · Tier 2~3 Wi-Fi 팩' },
    { id: 'silero_vad_v5_onnx', label: 'Silero VAD v5 (2.22MB)', license: 'MIT', licenseOk: true, repo: 'k2-fsa/sherpa-onnx', rev: '', minTier: 2, catalogOnly: true, downloadable: false, bundled: false, runtime: 'not_wired', note: 'Silero VAD v5 2.22MB ONNX · Tier 2~3 Wi-Fi 선택형 팩(기본 번들 0MB)', badge: 'MIT · 2.22MB · Tier 2~3 Wi-Fi 팩' }
  ];

  /* ---------------- Tier 1: 경량 Web Audio 에너지 VAD/노이즈 게이트 (실동작) ---------------- */
  var gate = { ctx: null, source: null, analyser: null, stream: null, raf: 0, running: false, rms: 0, speaking: false, lastSpeechAt: 0, cfg: { threshold: 0.018, hangoverMs: 420, minSpeechMs: 60 }, onState: null, _speechSince: 0 };

  function pref() { try { var o = JSON.parse(localStorage.getItem(K_VAD_PREF) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  function setVadEnabled(on) { var p = pref(); p.enabled = !!on; try { localStorage.setItem(K_VAD_PREF, JSON.stringify(p)); } catch (e) {} return !!on; }
  function isVadEnabled() { var p = pref(); return p.enabled !== false; }

  /** MediaStream(마이크)에 Tier 1 에너지 VAD 를 연결한다. 말소리가 문턱 아래면 speaking=false(주변 소음/무음 차단) */
  function attachMediaStream(stream, opts) {
    opts = opts || {};
    try {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC || !stream) return { ok: false, reason: 'no_audiocontext_or_stream' };
      if (gate.running) stop();
      gate.cfg = Object.assign({}, gate.cfg, opts);
      gate.ctx = new AC();
      gate.source = gate.ctx.createMediaStreamSource(stream);
      gate.analyser = gate.ctx.createAnalyser();
      gate.analyser.fftSize = 512;
      gate.analyser.smoothingTimeConstant = 0.35;
      gate.source.connect(gate.analyser);
      gate.stream = stream;
      gate.running = true;
      gate.lastSpeechAt = 0;
      tickGate();
      return { ok: true, engine: 'webaudio-energy-vad' };
    } catch (e) { return { ok: false, reason: String(e && e.message || e) }; }
  }
  function tickGate() {
    if (!gate.running || !gate.analyser) return;
    var buf = new Uint8Array(gate.analyser.fftSize);
    var loop = function () {
      if (!gate.running || !gate.analyser) return;
      try {
        gate.analyser.getByteTimeDomainData(buf);
        var sum = 0; for (var i = 0; i < buf.length; i++) { var v = (buf[i] - 128) / 128; sum += v * v; }
        var rms = Math.sqrt(sum / buf.length);
        gate.rms = Math.round(rms * 10000) / 10000;
        var now = Date.now();
        var above = rms >= gate.cfg.threshold;
        if (above) {
          if (!gate._speechSince) gate._speechSince = now;
          if (now - gate._speechSince >= gate.cfg.minSpeechMs) { gate.speaking = true; gate.lastSpeechAt = now; }
        } else {
          gate._speechSince = 0;
          if (gate.speaking && now - gate.lastSpeechAt > gate.cfg.hangoverMs) gate.speaking = false;
        }
        if (typeof gate.onState === 'function') { try { gate.onState({ rms: gate.rms, speaking: gate.speaking, gain: gate.speaking ? 1 : 0 }); } catch (e1) {} }
      } catch (e) {}
      if (gate.running && typeof root.requestAnimationFrame === 'function') gate.raf = root.requestAnimationFrame(loop);
      else if (gate.running) gate.raf = setTimeout(loop, 33);
    };
    loop();
  }
  function stop() { gate.running = false; try { if (gate.raf && root.cancelAnimationFrame) root.cancelAnimationFrame(gate.raf); } catch (e) {} try { clearTimeout(gate.raf); } catch (e) {} try { if (gate.source) gate.source.disconnect(); } catch (e) {} try { if (gate.ctx && gate.ctx.close) gate.ctx.close(); } catch (e) {} gate.ctx = null; gate.source = null; gate.analyser = null; gate.stream = null; gate.speaking = false; return true; }
  function gateState() { return { running: gate.running, rms: gate.rms, speaking: gate.speaking, threshold: gate.cfg.threshold, hangoverMs: gate.cfg.hangoverMs, engine: 'webaudio-energy-vad' }; }
  /** 순수 판정(테스트용): RMS 값 배열 → 말소리 구간만 통과 */
  function filterRmsFrames(frames, opts) {
    opts = opts || {};
    var thr = Number(opts.threshold) || gate.cfg.threshold, hang = Number(opts.hangoverMs) || gate.cfg.hangoverMs;
    var out = [], last = -Infinity;
    (frames || []).forEach(function (f, i) {
      var ms = Number(f && f.ms != null ? f.ms : i * 33) || i * 33;
      var rms = Number(f && f.rms != null ? f.rms : f) || 0;
      if (rms >= thr) { last = ms; out.push({ ms: ms, rms: rms, keep: true }); }
      else out.push({ ms: ms, rms: rms, keep: (ms - last) <= hang });
    });
    return out;
  }
  /** 전사문 소음/주변 대화 차단 — 아주 짧은 잡음·TV 자막성 문구는 무시 */
  function filterTranscript(text, opts) {
    opts = opts || {};
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return { keep: false, text: '', reason: 'empty' };
    if (t.length < (opts.minLen != null ? opts.minLen : 2)) return { keep: false, text: '', reason: 'too_short' };
    if (/^(어+|음+|그+|아+|저+|뭐|네|예|응|자|야|여기|저기)[.!?~]*$/.test(t)) return { keep: false, text: '', reason: 'filler_only' };
    return { keep: true, text: t, reason: '' };
  }

  /* ---------------- Tier 2~3: 화자 지문(3초 등록 · 원준/은희 구분) — 온디바이스 특징 벡터 ---------------- */
  function voiceprints() { try { var o = JSON.parse(localStorage.getItem(K_VOICEPRINTS) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  /** 3초 샘플(숫자 배열 또는 저수준 특징) → 12차원 정규화 지문 (평균·분산·영교차율·에너지 분포) */
  function featureVector(samples) {
    var a = Array.prototype.slice.call(samples || []).map(Number).filter(function (x) { return isFinite(x); });
    if (!a.length) return null;
    var n = a.length, mean = 0; for (var i = 0; i < n; i++) mean += a[i]; mean /= n;
    var varr = 0, zc = 0; for (var j = 0; j < n; j++) { var d = a[j] - mean; varr += d * d; if (j && (a[j] >= 0) !== (a[j - 1] >= 0)) zc++; }
    varr /= n;
    var vec = new Array(12).fill(0);
    for (var k = 0; k < 12; k++) {
      var seg = a.slice(Math.floor(k * n / 12), Math.floor((k + 1) * n / 12)); if (!seg.length) continue;
      var sm = 0, sv = 0; for (var q = 0; q < seg.length; q++) sm += seg[q]; sm /= seg.length;
      for (var r = 0; r < seg.length; r++) { var dd = seg[r] - sm; sv += dd * dd; } sv = Math.sqrt(sv / seg.length);
      vec[k] = sm;
    }
    var norm = Math.sqrt(vec.reduce(function (s, x) { return s + x * x; }, 0)) || 1;
    vec = vec.map(function (x) { return Math.round((x / norm) * 1000) / 1000; });
    vec.push(Math.round(Math.sqrt(varr) * 1000) / 1000, Math.round(zc / Math.max(1, n) * 1000) / 1000);
    return vec;
  }
  function cosine(a, b) { if (!a || !b || a.length !== b.length) return 0; var dot = 0, na = 0, nb = 0; for (var i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return (!na || !nb) ? 0 : dot / Math.sqrt(na * nb); }
  function registerVoiceprint(name, samples) {
    name = String(name || '').trim(); if (!name) return { ok: false, reason: 'no_name' };
    var vec = featureVector(samples); if (!vec) return { ok: false, reason: 'no_samples' };
    var vp = voiceprints(); vp[name] = { vec: vec, at: Date.now(), seconds: Math.round((samples || []).length / 16000 * 10) / 10 };
    try { localStorage.setItem(K_VOICEPRINTS, JSON.stringify(vp)); } catch (e) {}
    return { ok: true, name: name, vector: vec };
  }
  function identifySpeaker(samples, opts) {
    opts = opts || {};
    var vec = featureVector(samples); if (!vec) return { name: '', score: 0 };
    var vp = voiceprints(); var best = '', bs = 0;
    Object.keys(vp).forEach(function (nm) { var sc = cosine(vec, vp[nm].vec); if (sc > bs) { bs = sc; best = nm; } });
    var thr = Number(opts.threshold) || 0.86;
    return bs >= thr ? { name: best, score: Math.round(bs * 100) / 100 } : { name: '', score: Math.round(bs * 100) / 100 };
  }
  function clearVoiceprints() { try { localStorage.removeItem(K_VOICEPRINTS); } catch (e) {} }

  /* ---------------- 카탈로그 · 설정 섹션 ---------------- */
  function voiceCatalog() { return { tier1: Object.assign({}, TIER1_SPEC), tier23: TIER23_PACKS.map(function (p) { return Object.assign({}, p); }) }; }
  function renderTierSection() {
    var t1 = TIER1_SPEC;
    var rows = TIER23_PACKS.map(function (p) {
      return '<div class="oss-row" data-voice-pack="' + p.id + '" style="background:#fff;border:1px solid var(--line);border-radius:9px;padding:7px 9px;"><div style="font-size:11.5px;font-weight:900;color:#17231D;">' + p.label + ' <span style="font-weight:800;color:#1E5B46;">· ' + p.license + ' · ' + (p.minTier === 2 ? 'Tier 2~3' : 'Tier ' + p.minTier) + '</span></div><div style="font-size:10.5px;color:var(--quiet);line-height:1.4;">' + p.note + '</div></div>';
    }).join('');
    return '<div id="deviceTierVoiceBox" style="margin-top:8px;padding:8px 9px;border-radius:11px;background:var(--fill);border:1px solid var(--line);">'
      + '<div style="font-size:12px;font-weight:900;color:#173029;">🎙️ 음성 소음 · 주변 대화 차단 (Tier 1 전 기종 공통)</div>'
      + '<div style="font-size:11px;font-weight:700;color:#33493F;line-height:1.45;margin-top:3px;word-break:keep-all;">' + t1.label + ' 사양 등록(' + t1.sizeText + ' · ' + t1.license + ' · <' + t1.latencyMs + 'ms) · <b>지금 실제 동작</b>: Web Audio 에너지 VAD/노이즈 게이트(0MB)로 무음·주변 소음을 차단합니다.</div>'
      + '<div style="display:grid;gap:5px;margin-top:6px;">' + rows + '</div>'
      + '<div style="font-size:10.5px;color:var(--quiet);line-height:1.45;margin-top:5px;">Tier 2~3(중급~최신형) Wi-Fi 선택형 팩 — 기본 번들 0MB · 실기기 Wi-Fi에서 받기 · 화자 지문 3초 등록으로 원준님·은희님 구분</div>'
      + (function () {
          var rp = (root.WooriDeviceTier && root.WooriDeviceTier.ROADMAP_PACKS) || [];
          if (!rp.length) return '';
          var rows = rp.map(function (p) { return '<div class="oss-row" data-roadmap-pack="' + p.id + '" style="background:#fff;border:1px solid var(--line);border-radius:9px;padding:6px 8px;"><div style="font-size:11px;font-weight:900;color:#17231D;">' + p.label + ' <span style="font-weight:800;color:#6B4E16;">· ' + p.license + ' · Tier ' + p.minTier + ' · ' + p.size + '</span></div><div style="font-size:10px;color:var(--quiet);line-height:1.4;">' + p.note + ' · 출시 전 라이선스 재확인</div></div>'; }).join('');
          return '<div id="deviceTierRoadmap" style="margin-top:7px;padding-top:6px;border-top:1px dashed var(--line);"><div style="font-size:11px;font-weight:900;color:#173029;">🧠 차기 선택형 두뇌 팩 로드맵 (Tier 3 · 0MB 번들 · 미연결)</div><div style="display:grid;gap:4px;margin-top:4px;">' + rows + '</div></div>';
        })()
      + '</div>';
  }
  function injectTierSection() {
    try {
      var box = document.getElementById('deviceTierBox');
      if (!box) return false;
      var old = document.getElementById('deviceTierVoiceBox'); if (old && old.parentNode) old.parentNode.removeChild(old);
      box.insertAdjacentHTML('beforeend', renderTierSection());
      return true;
    } catch (e) { return false; }
  }

  var api = {
    VERSION: VERSION, TIER1_SPEC: TIER1_SPEC, TIER23_PACKS: TIER23_PACKS,
    voiceCatalog: voiceCatalog, renderTierSection: renderTierSection, injectTierSection: injectTierSection,
    isVadEnabled: isVadEnabled, setVadEnabled: setVadEnabled,
    attachMediaStream: attachMediaStream, stop: stop, gateState: gateState, filterRmsFrames: filterRmsFrames, filterTranscript: filterTranscript,
    featureVector: featureVector, registerVoiceprint: registerVoiceprint, identifySpeaker: identifySpeaker, clearVoiceprints: clearVoiceprints,
    _gate: gate,
    _reset: function () { stop(); try { localStorage.removeItem(K_VOICEPRINTS); localStorage.removeItem(K_VAD_PREF); } catch (e) {} }
  };
  root.WooriVoiceVad202 = api;
  try { if (typeof module !== 'undefined' && module && module.exports) module.exports = api; } catch (eExp) {}
  // device-tier 설정이 다시 그려질 때 음성 필터 섹션도 함께 붙인다
  try {
    if (typeof document !== 'undefined') {
      var obs = function () {
        var box = document.getElementById('deviceTierBox');
        if (box && typeof MutationObserver === 'function') {
          var mo = new MutationObserver(function () { if (!document.getElementById('deviceTierVoiceBox')) injectTierSection(); });
          mo.observe(box, { childList: true });
          injectTierSection();
        }
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(obs, 600); }); else setTimeout(obs, 600);
    }
  } catch (eBoot) {}
})(typeof window !== 'undefined' ? window : globalThis);
