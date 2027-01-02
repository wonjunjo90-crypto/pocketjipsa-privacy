/* ============================================================
 * 포켓집사 — 📹 실시간 스캔 / 짧은 영상 (0원 로컬 OCR) 2026-12-30
 * ------------------------------------------------------------
 * · AI 사진·캡처 모달에 [📹 실시간 스캔 / 영상] 버튼을 붙인다.
 * · getUserMedia 실시간 연속 프레임(≈1.2초 간격) 또는 .mp4 등 영상 파일(0.5초 간격 프레임 추출)을
 *   0원 로컬 OCR(WooriFreeOCR: 안드로이드 ML Kit / 웹 Tesseract)로 계속 읽는다.
 * · 자동 분기
 *     - 영수증 구조(합계·가맹점·승인·금액) → 가장 선명한 프레임을 자동 포착해 일반 영수증 흐름(단일 거래)으로 전달
 *     - 제품 앞/뒤/바닥(제품명 + EXP/유통기한/12M) → **슬롯 누적** (v1.0.210)
 *       · 소비기한·바코드·상품명 3칸을 기억하며 여러 번 비춰도 이어서 채운다
 *       · 소비기한만 읽혔다고 **절대 조기 종료하지 않는다** — (상품명 또는 바코드) + 소비기한이 모두 차면 자동 완료, 또는 [✅ 완료] 1탭
 *       · 세로(90°) 바코드는 회전 프레임으로 한 번 더 시도해 읽는다 (8801043047678 대응)
 * · 서버·과금 없음. 이미지도 영상도 기기 밖으로 나가지 않는다.
 * ============================================================ */
(function () {
  'use strict';
  var COSMETIC_RE = /(선크림|썬크림|선스틱|자외선\s*차단|수분\s*크림|크림|로션|세럼|토너|에센스|앰플|립밤|립스틱|마스크팩|샴푸|컨디셔너|바디로션|핸드크림|쿠션|파운데이션|향수|미스트|클렌저|폼클렌징|로지|파우더|헤어\s*세럼|PDRN|REEDLE|VT)/i;
  var DATE_RE = /(?:EXP|MFG|제조|사용\s*기한|유통\s*기한|소비\s*기한)?\s*(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/;
  var PAO_RE = /\b(6|12|24)\s*M\b|개봉\s*후\s*(6|12|24)\s*개월/i;

  // 🚫 제품 라벨 잡음 — 조리시간(4분)·브랜드만(오뚜기)·끓는물·조리예 같은 줄은 제품명/영수증 품목으로 쓰지 않는다 (v1.0.209)
  var NOISE_LINE_RE = /^(?:\d{1,2}\s*(?:분|초)(?:\s*(?:조리|뜨거운))?|\d{1,2}\s*분\s*\d{1,2}\s*초?|끓\s*는\s*물.{0,12}|조리\s*예|조리법|조리\s*방법|오뚜기|농심|삼양|삼양식품|팔도|빙그레|롯데|해태|CJ|동원|하림|풀무원|100\s*%|국물\s*없음|표준\s*조리|기준\s*조리|뚜껑\s*열고|뚜껑을\s*열고)$/;
  var COOK_HINT_RE = /(?:\d{1,2}\s*분(?:\s*조리)?|끓는\s*물|조리\s*예|조리법|뜨거운\s*물)/;
  var BRAND_ONLY_RE = /^(?:오뚜기|농심|삼양|삼양식품|팔도|빙그레|롯데|해태|CJ제일제당|동원|하림|풀무원|오뚜기라면)$/;
  function compactText(s) { return String(s || '').replace(/\s+/g, ''); }
  function isNoiseLine(line) {
    var l = String(line || '').replace(/\s+/g, ' ').trim();
    if (!l) return true;
    var c = compactText(l);
    if (NOISE_LINE_RE.test(l) || NOISE_LINE_RE.test(c) || BRAND_ONLY_RE.test(c)) return true;
    if (/^[\d\s.,:%()\-~+*]+$/.test(l)) return true;                    // 숫자·기호만
    if (COOK_HINT_RE.test(l) && c.length <= 16) return true;               // 짧은 조리 안내
    if (/^(?:EXP|MFG|LOT|제조|유통|소비|사용)\s*[:.]?\s*[A-Z0-9.\-]+$/i.test(l)) return true;
    return false;
  }
  function detectText(text) {
    var t = String(text || '');
    var lines = t.split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var flat = compactText(t);
    // 영수증 신호 — 자간이 벌어져도("합 계", "승 인") 잡히도록 공백 제거본으로 판단
    var rcptKey = /(합계|총액|결제금액|결제내역|승인|가맹점|영수증|매출전표|받을금액|실결제|카드번호|부가세|과세물품|사업자등록|포인트적립)/.test(flat);
    var rcptAmt = /(\d{1,3}(?:,\d{3})+|\d{4,})\s*원?/g;
    var amtMax = 0, am; while ((am = rcptAmt.exec(t))) { var n = Number(am[1].replace(/,/g, '')); if (n > amtMax) amtMax = n; }
    var hasReceipt = rcptKey && amtMax >= 100;
    var strongReceipt = hasReceipt && amtMax >= 500 && /(합계|총액|결제금액|받을금액|실결제|승인|카드)/.test(flat) && (/(승인|카드|영수증|가맹점|사업자|포인트|부가세|과세|결제)/.test(flat));
    var dm = DATE_RE.exec(t.replace(/\s+/g, ' '));
    var date = dm ? (dm[1] + '-' + String(dm[2]).padStart(2, '0') + '-' + String(dm[3]).padStart(2, '0')) : '';
    var pm = PAO_RE.exec(t); var pao = pm ? Number(pm[1] || pm[2]) : 0;
    var name = '';
    var cm = COSMETIC_RE.exec(t); if (cm) name = cm[0];
    if (!name) {
      for (var i = 0; i < lines.length; i++) {
        var ln = lines[i].replace(/^[^가-힣A-Za-z0-9]+/, '').trim();
        try { var psL = PS(); if (psL && psL.stripLeadJunk) ln = psL.stripLeadJunk(ln); } catch (eL0) {}
        if (isNoiseLine(ln)) continue;
        if (ln.length < 2 || ln.length > 28) continue;
        if (!/[가-힣A-Za-z]/.test(ln)) continue;
        if (/^(합계|총액|영수증|사용기한|유통기한|EXP|MFG|가맹점|사업자|주소|전화|TEL)/i.test(ln)) continue;
        if (/[0-9]{3,}/.test(ln.replace(/\d+(?:\.\d+)?(?:kg|g|ml|mL|L|입|개|구|포|팩|봉|병|캔)\b/gi, ''))) continue;
        name = ln; break;
      }
    }
    var productEvidence = /(EXP|MFG|유통기한|사용기한|소비기한|화장품|크림|로션|세럼|샴푸|선크림|립|토너|에센스|앰플|쿠션|파운데이션|향수|미스트|PDRN|개봉\s*후|PAO)/i.test(t);
    var isProduct = !!(name && (date || pao || productEvidence));
    // 1줄 미리보기: 마지막으로 쓸모 있는 글자 줄
    var prevLine = '';
    for (var pi = lines.length - 1; pi >= 0; pi--) { if (lines[pi].length >= 2 && !isNoiseLine(lines[pi])) { prevLine = lines[pi].slice(0, 42); break; } }
    if (!prevLine && lines.length) prevLine = lines[lines.length - 1].slice(0, 42);
    var score = flat.length + (date ? 40 : 0) + (pao ? 15 : 0) + (hasReceipt ? 60 : 0) + (strongReceipt ? 40 : 0) + (isProduct ? 20 : 0) - (COOK_HINT_RE.test(t) && !hasReceipt ? 15 : 0);
    return { receipt: hasReceipt, strongReceipt: strongReceipt, product: isProduct, name: name, date: date, pao: pao, score: score, text: t, preview: prevLine };
  }

  function ensureOverlay() {
    var ov = document.getElementById('liveScanOverlay');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'liveScanOverlay';
    // 🎨 v2.0.11 (#33) — 시안 A(크림 #F5F8F4 + 소프트 세이지 민트 #1E6B55/#E1F2EB + 둥근 흰색 카드) + 시안 B(민트 코너 브래킷·가로 스캔 라인·톡! 초점 멘트)
    ov.style.cssText = 'position:fixed;inset:0;height:100dvh;z-index:2147483000;background:#F5F8F4;color:#173328;display:flex;flex-direction:column;align-items:center;padding:max(10px, env(safe-area-inset-top, 0px)) 10px calc(max(10px, env(safe-area-inset-bottom, 0px)) + var(--ls-navpad, 0px));gap:6px;overflow:hidden;overscroll-behavior:none;touch-action:none;box-sizing:border-box;';
    ov.innerHTML = ''
      // ── ① v2.0.11 — 둥근 흰색 가이드 필 + 원형 닫기 × ──
      + '<div id="liveScanTop" style="width:100%;max-width:460px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex:0 0 auto;">'
      + '  <div id="liveScanGuidePill" style="flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:8px;min-height:44px;background:#FFFFFF;border:1px solid #DCEAE2;border-radius:999px;padding:5px 14px;color:#173328;box-shadow:0 2px 10px rgba(30,107,85,.08);box-sizing:border-box;overflow:hidden;">'
      + '    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1E6B55" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:0 0 auto;"><circle cx="12" cy="12" r="9.2"/><path d="M12 10.6v5.6"/><circle cx="12" cy="7.7" r=".9" fill="#1E6B55" stroke="none"/></svg>'
      + '    <span id="liveScanGuide" style="flex:1 1 auto;min-width:0;font-size:13.5px;font-weight:800;line-height:1.3;color:#173328;white-space:normal;word-break:keep-all;overflow-wrap:anywhere;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;text-overflow:clip;box-sizing:border-box;">바코드·영수증·문서 아무거나 비춰 주세요</span>'
      + '  </div>'
      + '  <button type="button" id="liveScanClose" aria-label="닫기" style="flex:0 0 auto;width:42px;height:42px;border:1px solid #DCEAE2;background:#FFFFFF;color:#1E6B55;border-radius:999px;font-family:inherit;font-size:16px;font-weight:900;cursor:pointer;box-shadow:0 2px 10px rgba(30,107,85,.08);padding:0;line-height:1;">✕</button>'
      + '</div>'
      // ── ② 부드러운 세그먼트 모드 바 [자동 · 상품 · 영수증 · 문서] ──
      + '<div id="liveScanModeChips" role="tablist" aria-label="스캔 모드" style="width:100%;max-width:460px;display:flex;gap:2px;flex:0 0 auto;background:#E1F2EB;border:1px solid #CFE6DA;border-radius:999px;padding:4px;box-sizing:border-box;">'
      + '  <button type="button" class="ls-mode-chip active" data-ls-mode="auto" style="flex:1 1 0;height:34px;border-radius:999px;border:0;background:#1E6B55;color:#fff;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;">자동</button>'
      + '  <button type="button" class="ls-mode-chip" data-ls-mode="product" style="flex:1 1 0;height:34px;border-radius:999px;border:0;background:transparent;color:#3F5B4F;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;">상품</button>'
      + '  <button type="button" class="ls-mode-chip" data-ls-mode="receipt" style="flex:1 1 0;height:34px;border-radius:999px;border:0;background:transparent;color:#3F5B4F;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;">영수증</button>'
      + '  <button type="button" class="ls-mode-chip" data-ls-mode="doc" style="flex:1 1 0;height:34px;border-radius:999px;border:0;background:transparent;color:#3F5B4F;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;">문서</button>'
      + '</div>'
      // 🧾 v2.0.10 (#24) — 처음 열었을 때 영수증 여부 3버튼: [🧾 지금 찍기] · [나중에 다시 묻기] · [없어요] (시안 A 크림·민트 톤으로 정돈)
      + '<div id="liveScanReceiptAsk" style="width:100%;max-width:460px;flex:0 0 auto;display:flex;gap:4px;align-items:center;background:#FFFFFF;border:1px solid #DCEAE2;border-radius:999px;padding:4px 5px 4px 12px;box-sizing:border-box;box-shadow:0 2px 10px rgba(30,107,85,.06);">'
      + '  <span style="font-size:11px;font-weight:900;color:#1E6B55;white-space:nowrap;flex:0 0 auto;">🧾 영수증도?</span>'
      + '  <button type="button" id="lsAskNow" style="flex:1 1 0;min-width:0;height:30px;border-radius:999px;border:0;background:#1E6B55;color:#fff;font-family:inherit;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap;padding:0 4px;">🧾 지금 찍기</button>'
      + '  <button type="button" id="lsAskLater" style="flex:1.3 1 0;min-width:0;height:30px;border-radius:999px;border:1px solid #BFDDD0;background:#E1F2EB;color:#1E6B55;font-family:inherit;font-size:10.5px;font-weight:800;cursor:pointer;white-space:nowrap;padding:0 4px;">나중에 다시 묻기</button>'
      + '  <button type="button" id="lsAskNo" style="flex:0.8 1 0;min-width:0;height:30px;border-radius:999px;border:1px solid #CFE3D8;background:#FFFFFF;color:#3F5B4F;font-family:inherit;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap;padding:0 4px;">없어요</button>'
      + '</div>'
      // 🧾 v2.0.5 — 영수증 연속 상품 스캔: 영수증 품목 체크리스트 (연속 스캔 때만 표시)
      + '<div id="liveScanContinueBox" style="display:none;width:100%;max-width:460px;flex:0 0 auto;background:#FFFFFF;border:1px solid #DCEAE2;border-radius:16px;padding:7px 9px;box-sizing:border-box;box-shadow:0 2px 10px rgba(30,107,85,.06);">'
      + '  <div id="liveScanContinueTitle" style="font-size:11.5px;font-weight:900;color:#1E6B55;margin-bottom:4px;">🧾 영수증 품목 — 바코드·앞면을 비춰 주세요</div>'
      + '  <div id="liveScanContinueList" style="display:flex;gap:5px;overflow-x:auto;padding-bottom:2px;"></div>'
      + '</div>'
      // 📷 v2.0.11 — 크림 배경 위 둥근 뷰파인더 (360×800 → 화면 대부분을 시원하게)
      + '<div id="liveScanStage" style="width:100%;max-width:460px;position:relative;flex:1 1 auto;min-height:120px;border-radius:22px;overflow:hidden;background:#E7EFE9;box-shadow:0 6px 22px rgba(23,51,40,.14);box-sizing:border-box;">'
      + '  <video id="liveScanVideo" playsinline muted autoplay style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;opacity:0;background:#E7EFE9;"></video>'
      + '  <div id="liveScanPlaceholder" style="position:absolute;inset:0;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:8px;color:#5C7266;font-size:12.5px;font-weight:800;text-align:center;padding:18px;line-height:1.3;z-index:1;"><span style="font-size:16px;line-height:1;flex:0 0 auto;">📷</span><span id="liveScanPlaceholderText" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">카메라 준비 중…</span></div>'
      + '  <canvas id="liveScanCanvas" style="display:none;"></canvas>'
      + '  <div id="liveScanFlash" style="position:absolute;inset:0;border:4px solid transparent;pointer-events:none;border-radius:22px;z-index:2;"></div>'
      // ── ③ 시안 B — 민트 코너 브래킷 + 가로 스캔 라인 (투명 안내선일 뿐! 실제 인식은 카메라 전체 화면 · 단계에 맞춰 부드럽게 확장) ──
      + '  <div id="liveScanGuideFrame" style="position:absolute;left:14%;right:14%;top:34%;height:28%;border:0;border-radius:18px;box-shadow:none;pointer-events:none;z-index:2;transition:left .38s ease,right .38s ease,top .38s ease,height .38s ease,opacity .25s ease;">'
      + '    <span class="ls-corner ls-corner-tl"></span><span class="ls-corner ls-corner-tr"></span><span class="ls-corner ls-corner-bl"></span><span class="ls-corner ls-corner-br"></span>'
      + '    <div id="liveScanScanLine"></div>'
      + '  </div>'
      // ── 가이드 안쪽 심플 1줄 멘트: "안 읽히면 화면을 톡! 눌러 주세요 🐾" (2.8초 미인식·흐림·어두움 시 표시 · 인식/탭 즉시 숨김) ──
      + '  <div id="liveScanScanTip" data-dark="0" aria-live="polite" style="position:absolute;left:50%;top:49%;transform:translate(-50%,-50%) translateY(4px);max-width:94%;display:none;flex-direction:column;align-items:center;gap:5px;z-index:4;pointer-events:none;opacity:0;transition:opacity .35s ease,transform .35s ease;">'
      + '    <div style="background:rgba(255,255,255,.94);color:#173328;border:1px solid rgba(30,107,85,.16);border-radius:999px;padding:8px 13px;font-size:11.5px;font-weight:800;line-height:1.3;text-align:center;box-shadow:0 4px 14px rgba(23,51,40,.16);white-space:nowrap;">안 읽히면 화면을 톡! 눌러 주세요 🐾</div>'
      + '    <div id="liveScanScanTipNext" style="display:none;background:rgba(225,242,235,.96);color:#1E6B55;border:1px solid #BFDDD0;border-radius:999px;padding:6px 12px;font-size:11.5px;font-weight:800;line-height:1.3;box-shadow:0 3px 10px rgba(23,51,40,.10);white-space:nowrap;">🔍 2배 · 🎙️ 말로 채우기</div>'
      + '  </div>'
      // 🎯 v2.0.10 (#9) — 탭 초점 노란 사각형 피드백 · 🔦 플래시 · 🔍 소비기한 2배 확대 · 바코드 없어요(떠 있는 흰색 칩)
      + '  <div id="liveScanFocusBox" style="position:absolute;width:64px;height:64px;border:2.5px solid #facc15;border-radius:10px;display:none;pointer-events:none;z-index:5;box-shadow:0 0 0 2px rgba(250,204,21,.25);"></div>'
      + '  <div id="liveScanCamTools" style="position:absolute;right:10px;top:56px;display:flex;flex-direction:column;gap:8px;z-index:5;">'
      + '    <button type="button" id="liveScanFlashBtn" aria-label="플래시" aria-pressed="false" title="플래시" style="width:42px;height:42px;border-radius:999px;border:1px solid rgba(30,107,85,.14);background:rgba(255,255,255,.95);color:#1E6B55;font-family:inherit;font-size:16px;font-weight:800;cursor:pointer;padding:0;box-shadow:0 4px 12px rgba(23,51,40,.18);">🔦</button>'
      + '    <button type="button" id="liveScanZoomBtn" aria-label="소비기한 2배 확대" aria-pressed="false" title="소비기한 2배 확대" style="width:42px;min-height:42px;height:auto;border-radius:999px;border:1px solid rgba(30,107,85,.14);background:rgba(255,255,255,.95);color:#1E6B55;font-family:inherit;font-size:10px;font-weight:900;line-height:1.15;cursor:pointer;padding:2px 0;box-shadow:0 4px 12px rgba(23,51,40,.18);">🔍<br>2배</button>'
      + '  </div>'
      + '  <button type="button" id="liveScanNoBarcodeChip" style="position:absolute;left:10px;top:56px;z-index:5;display:inline-flex;align-items:center;justify-content:center;height:34px;padding:0 13px;border-radius:999px;border:1px solid rgba(30,107,85,.14);background:rgba(255,255,255,.95);color:#173328;font-family:inherit;font-size:11.5px;font-weight:800;white-space:nowrap;cursor:pointer;box-shadow:0 4px 12px rgba(23,51,40,.16);">바코드 없어요</button>'
      // 👁️ v2.0.3 — 방금 실제로 읽힌 값 1줄 미리보기 칩 (탭 → 직접 수정·↻ 초기화)
      + '  <button type="button" id="liveScanReadChip" aria-label="방금 읽힌 값 — 탭하면 직접 수정·초기화" style="position:absolute;left:10px;right:10px;top:8px;display:none;align-items:center;gap:6px;z-index:4;border:1px solid #CFE3D8;background:rgba(255,255,255,.95);color:#173328;border-radius:999px;padding:7px 12px;font-family:inherit;font-size:12px;font-weight:800;text-align:left;cursor:pointer;box-sizing:border-box;line-height:1.2;box-shadow:0 3px 10px rgba(23,51,40,.12);">'
      + '    <span style="flex:0 0 auto;">👁️</span><span id="liveScanReadChipText" style="flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">…</span><span style="flex:0 0 auto;font-size:10.5px;color:#1E6B55;font-weight:800;">✏️ 수정</span>'
      + '  </button>'
      + '  <div id="liveScanReadEdit" style="position:absolute;left:10px;right:10px;top:8px;display:none;flex-direction:column;gap:6px;z-index:6;border:1px solid #CFE3D8;background:rgba(255,255,255,.98);color:#173328;border-radius:16px;padding:9px 10px;box-sizing:border-box;touch-action:manipulation;box-shadow:0 6px 18px rgba(23,51,40,.16);">'
      + '    <div style="font-size:11.5px;font-weight:900;color:#1E6B55;">✏️ 읽힌 값 직접 고치기</div>'
      + '    <input id="liveScanEditName" type="text" placeholder="상품명" aria-label="상품명 직접 수정" style="width:100%;height:36px;border-radius:10px;border:1px solid #CFE3D8;background:#F5F8F4;color:#173328;font-family:inherit;font-size:12.5px;font-weight:800;padding:0 10px;box-sizing:border-box;">'
      + '    <div style="display:flex;gap:5px;align-items:center;">'
      + '      <input id="liveScanEditExpiry" type="text" inputmode="numeric" placeholder="소비기한 YYYY-MM-DD" aria-label="소비기한 직접 수정" style="flex:1 1 auto;min-width:0;height:34px;border-radius:10px;border:1px solid #CFE3D8;background:#F5F8F4;color:#173328;font-family:inherit;font-size:12px;font-weight:800;padding:0 9px;box-sizing:border-box;">'
      + '      <button type="button" id="liveScanEditReset" title="읽힌 값 초기화 후 다시 읽기" style="flex:0 0 auto;height:34px;border-radius:10px;border:1px solid #BFDDD0;background:#E1F2EB;color:#1E6B55;font-family:inherit;font-size:12px;font-weight:800;padding:0 9px;cursor:pointer;white-space:nowrap;">↻ 초기화</button>'
      + '      <button type="button" id="liveScanEditSave" style="flex:0 0 auto;height:34px;border-radius:10px;border:0;background:#1E6B55;color:#fff;font-family:inherit;font-size:12px;font-weight:900;padding:0 11px;cursor:pointer;white-space:nowrap;">저장</button>'
      + '      <button type="button" id="liveScanEditClose" aria-label="닫기" style="flex:0 0 auto;height:34px;border-radius:10px;border:1px solid #BFDDD0;background:#E1F2EB;color:#1E6B55;font-family:inherit;font-size:12px;font-weight:800;padding:0 9px;cursor:pointer;">✕</button>'
      + '    </div>'
      + '  </div>'
      // 하단 1줄 상태 칩 (바코드 · 상품명 · 소비기한 · 영수증 서랍)
      + '  <div id="liveScanStatusChips" style="position:absolute;left:10px;right:10px;bottom:8px;display:flex;gap:4px;flex-wrap:nowrap;align-items:center;z-index:3;pointer-events:none;">'
      + '    <span class="ls-chip" data-ls-chip="barcode" id="lsChipBarcode">바코드</span>'
      + '    <span class="ls-chip" data-ls-chip="name" id="lsChipName">상품명</span>'
      + '    <span class="ls-chip" data-ls-chip="expiry" id="lsChipExpiry">소비기한</span>'
      + '    <span class="ls-chip" data-ls-chip="receipt" id="lsChipReceipt">🧾 영수증 서랍 0</span>'
      + '  </div>'
      // 🎙️ v2.0.10 (#9) — 3초↑ 미인식 칸 옆 1탭 [🎙️ 말로 채우기] 칩 (기존 #liveScanMicBtn 과 같은 startVoice)
      + '  <button type="button" id="liveScanMicChip" style="position:absolute;left:10px;bottom:42px;display:none;align-items:center;justify-content:center;height:32px;padding:0 13px;border-radius:999px;border:1px solid #BFDDD0;background:rgba(255,255,255,.96);color:#1E6B55;font-family:inherit;font-size:11.5px;font-weight:800;white-space:nowrap;cursor:pointer;z-index:5;box-shadow:0 3px 10px rgba(23,51,40,.14);">🎙️ 말로 채우기</button>'
      + '  <div id="liveScanSourceBadge" data-source="none" style="display:none;"></div>'
      + '</div>'
      // 🎙️ v2.0.12.1 (#43) — 말로 채우기 음성 입력 줄 + 상태 안내를 숨김 DOM 밖 보이는 스캔 영역으로 꺼낸다
      + '<div id="liveScanVoicePanel" style="display:none;width:100%;max-width:460px;flex:0 0 auto;flex-direction:column;gap:4px;background:#FFFFFF;border:1px solid #BFDDD0;border-radius:14px;padding:6px 7px;box-sizing:border-box;box-shadow:0 3px 10px rgba(23,51,40,.12);">'
      + '  <div id="liveScanVoiceRow" style="display:flex;width:100%;align-items:center;gap:5px;">'
      + '    <input id="liveScanVoiceInput" data-vi-force data-vi-inline="1" data-vi-overwrite="1" data-vi-label="실시간 스캔" data-vi-ready="1" type="text" placeholder="예: 두부 2027-01-10" aria-label="말로 채우기 입력" style="flex:1 1 auto;min-width:0;height:36px;border-radius:10px;border:1px solid #CFE3D8;background:#F5F8F4;color:#173328;font-family:inherit;font-size:12.5px;font-weight:800;padding:0 10px;box-sizing:border-box;">'
      + '    <button type="button" id="liveScanMicBtn" style="flex:0 0 auto;height:36px;border-radius:10px;border:0;background:#1E6B55;color:#fff;font-family:inherit;font-size:12px;font-weight:800;padding:0 10px;cursor:pointer;white-space:nowrap;">🎙️ 말로</button>'
      + '    <button type="button" id="liveScanVoiceClear" aria-label="음성 입력 닫기" style="flex:0 0 auto;width:36px;height:36px;border-radius:10px;border:1px solid #BFDDD0;background:#E1F2EB;color:#1E6B55;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer;padding:0;">✕</button>'
      + '  </div>'
      + '  <div id="liveScanHint" style="display:block;width:100%;font-size:11.5px;font-weight:800;line-height:1.35;color:#1E6B55;padding:0 3px;box-sizing:border-box;word-break:keep-all;"></div>'
      + '</div>'
      // ── ④ 하단 보관칸 스위치(1백 기능 유지) + ⑤ 둥근 액션 도크(📸 찰칵 · + 새 상품 · ✅ 완료 · 🖼️) ──
      + '<div id="liveScanZoneRow" style="width:100%;max-width:460px;flex:0 0 auto;display:flex;gap:6px;align-items:center;">'
      + '  <button type="button" class="ls-zone-chip" data-ls-zone="freezer" aria-pressed="false" style="flex:1 1 0;height:36px;border-radius:999px;border:1px solid #CFE3D8;background:#FFFFFF;color:#3F5B4F;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;box-shadow:0 1px 4px rgba(23,51,40,.05);">❄️ 냉동</button>'
      + '  <button type="button" class="ls-zone-chip" data-ls-zone="fridge" aria-pressed="false" style="flex:1 1 0;height:36px;border-radius:999px;border:1px solid #CFE3D8;background:#FFFFFF;color:#3F5B4F;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;box-shadow:0 1px 4px rgba(23,51,40,.05);">🥬 냉장</button>'
      + '  <button type="button" class="ls-zone-chip" data-ls-zone="room" aria-pressed="false" style="flex:1 1 0;height:36px;border-radius:999px;border:1px solid #CFE3D8;background:#FFFFFF;color:#3F5B4F;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;box-shadow:0 1px 4px rgba(23,51,40,.05);">📦 상온</button>'
      + '</div>'
      + '<div id="liveScanZoneTip" style="display:none;width:100%;max-width:460px;flex:0 0 auto;align-items:center;gap:6px;background:#FFFFFF;border:1px solid #DCEAE2;border-radius:12px;padding:5px 8px;box-sizing:border-box;font-size:11px;font-weight:800;color:#3F5B4F;line-height:1.35;">'
      + '  <span style="flex:1 1 auto;min-width:0;">💡 ❄️ 냉동 → 🥬 신선냉장 → 📦 상온 순서로 찍으면 음식도 안 녹고 칸 선택도 편해요!</span>'
      + '  <button type="button" id="liveScanZoneTipClose" aria-label="팁 닫기" style="flex:0 0 auto;width:24px;height:24px;border-radius:999px;border:1px solid #CFE3D8;background:#E1F2EB;color:#1E6B55;font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;padding:0;">×</button>'
      + '</div>'
      + '<div id="liveScanControls" style="width:100%;max-width:460px;display:flex;gap:5px;align-items:center;flex:0 0 auto;background:rgba(255,255,255,.86);border:1px solid #DCEAE2;border-radius:22px;padding:5px;box-sizing:border-box;box-shadow:0 4px 14px rgba(23,51,40,.10);">'
      + '  <button type="button" id="liveScanShot" style="flex:1 1 0;min-width:0;height:48px;border:1px solid #A9D6C4;border-radius:17px;background:#CDEEE1;color:#174C3A;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;white-space:nowrap;padding:0 2px;">📸 찰칵</button>'
      + '  <button type="button" id="liveScanNext" style="flex:1 1 0;min-width:0;height:48px;border:1px solid #CFE3D8;border-radius:17px;background:#FFFFFF;color:#1E6B55;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;white-space:nowrap;padding:0 2px;">+ 새 상품</button>'
      + '  <button type="button" id="liveScanDone" style="flex:1 1 0;min-width:0;height:48px;border:0;border-radius:17px;background:#1E6B55;color:#fff;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;white-space:nowrap;padding:0 2px;"><span style="position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;">지금까지 모은 내용으로 완료</span>✅ 완료</button>'
      + '  <button type="button" id="liveScanFileBtn" aria-label="갤러리" style="flex:0 0 auto;width:46px;height:48px;border:1px solid #CFE3D8;border-radius:17px;background:#FFFFFF;color:#1E6B55;font-size:17px;font-weight:800;cursor:pointer;">🖼️</button>'
      + '  <input type="file" id="liveScanFileInput" accept="image/*,video/*" hidden>'
      + '</div>'
      // (숨김) 기존 보조 UI — 기능 코드가 그대로 동작하도록 DOM 만 숨겨 둔다. 화면엔 보이지 않는다.
      + '<div id="liveScanLegacyHidden" style="display:none;" aria-hidden="true">'
      + '  <button type="button" id="liveScanNoBarcodeBtn" style="pointer-events:auto;">바코드 없어요</button>'
      + '  <div id="liveScanBadges"></div>'
      + '  <div id="liveScanPreview">🔎 읽는 중…</div>'
      + '  <div id="liveScanInfo">'
      + '    <div id="liveScanVoiceInfo"></div><div id="liveScanReverseBox"></div><div id="liveScanEyeBadge"></div><div id="liveScanFpHint"></div>'
      + '  </div>'
      + '  <details id="liveScanTipDetails"><summary>💡 바코드 팁</summary><div id="liveScanBarcodeTip">' + BARCODE_TIP + '</div></details>'
      + '  <div id="liveScanAiRow"><button type="button" id="liveScanAiBtn">✨ AI로 정확히 분석</button><button type="button" id="liveScanManualBtn">✏️ 직접 입력</button></div>'
      + '  <div id="liveScanVoiceBtn" style="display:none;"></div>'
      + '</div>'
      + '<style id="liveScanV202Style">'
      + '#liveScanStatusChips .ls-chip{display:inline-flex;align-items:center;justify-content:center;height:28px;min-height:0;max-height:28px;padding:0 10px;line-height:1;font-family:inherit;font-size:11px;font-weight:800;white-space:nowrap;border-radius:999px;background:rgba(255,255,255,.88);color:#5C7266;border:1px solid rgba(30,107,85,.16);box-shadow:none;box-sizing:border-box;flex:0 0 auto;}'
      + '#liveScanStatusChips .ls-chip.on{background:#1E6B55;color:#fff;border-color:#1E6B55;}'
      + '#liveScanStatusChips .ls-chip.receipt-on{background:#B45309;color:#fff;border-color:#F59E0B;}'
      + '#liveScanGuideFrame .ls-corner{position:absolute;width:26px;height:26px;border:3.5px solid #4ED9A8;pointer-events:none;filter:drop-shadow(0 1px 4px rgba(30,107,85,.35));box-sizing:border-box;}'
      + '#liveScanGuideFrame .ls-corner-tl{left:0;top:0;border-right:0;border-bottom:0;border-top-left-radius:14px;}'
      + '#liveScanGuideFrame .ls-corner-tr{right:0;top:0;border-left:0;border-bottom:0;border-top-right-radius:14px;}'
      + '#liveScanGuideFrame .ls-corner-bl{left:0;bottom:0;border-right:0;border-top:0;border-bottom-left-radius:14px;}'
      + '#liveScanGuideFrame .ls-corner-br{right:0;bottom:0;border-left:0;border-top:0;border-bottom-right-radius:14px;}'
      + '#liveScanScanLine{position:absolute;left:7%;right:7%;top:50%;height:2px;border-radius:999px;background:linear-gradient(90deg,rgba(78,217,168,0),rgba(78,217,168,.95),rgba(78,217,168,0));box-shadow:0 0 8px rgba(78,217,168,.75);animation:lsScanLine 2.2s ease-in-out infinite;}'
      + '@keyframes lsScanLine{0%,100%{top:14%;opacity:.35;}50%{top:84%;opacity:1;}}'
      + '#liveScanFlashBtn.ls-dark-hint{animation:lsDarkHint 1s ease-in-out infinite;border-color:#F59E0B !important;box-shadow:0 0 0 5px rgba(245,158,11,.35) !important;}'
      + '@keyframes lsDarkHint{0%,100%{box-shadow:0 0 0 2px rgba(245,158,11,.28);}50%{box-shadow:0 0 0 7px rgba(245,158,11,.12);}}'
      + '#liveScanMicChip[data-urgent="1"]{background:#1E6B55 !important;color:#fff !important;border-color:#1E6B55 !important;font-weight:900 !important;animation:lsMicPulse 1.2s ease-in-out infinite;}'
      + '@keyframes lsMicPulse{0%,100%{box-shadow:0 0 0 0 rgba(30,107,85,.5),0 3px 10px rgba(23,51,40,.16);}50%{box-shadow:0 0 0 7px rgba(30,107,85,0),0 3px 10px rgba(23,51,40,.22);}}'
      + '</style>';
    document.body.appendChild(ov);
    // 동적 안내 영역(#liveScanInfo)은 보이는 자식이 있을 때만 flex 로 표시
    try {
      var info = document.getElementById('liveScanInfo');
      if (info) {
        var sync = function () {
          var any = false;
          for (var i = 0; i < info.children.length; i++) {
            var c = info.children[i];
            if (!c || c.style.display === 'none') continue;
            if (c.id === 'liveScanVoiceInfo' && !String(c.innerHTML || '').trim()) continue;
            any = true; break;
          }
          var want = any ? 'flex' : 'none';
          if (info.style.display !== want) info.style.display = want;
        };
        try { new MutationObserver(sync).observe(info, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true }); } catch (eMo) {}
        window.__pjsLiveScanSyncInfo = sync;
      }
    } catch (eInfo) {}
    return ov;
  }

  function fmtExpDots(ymd) { return String(ymd || '').replace(/-/g, '.'); }
  function badgeChip(on, text, key) {
    return '<span' + (key ? ' data-chip="' + key + '" data-on="' + (on ? '1' : '0') + '"' : '') + ' style="padding:3px 8px;border-radius:999px;font-size:10.5px;font-weight:800;line-height:1.35;background:' + (on ? '#1f6f52;color:#d7fbe9' : '#243044;color:#cfd8e6') + ';">' + text + '</span>';
  }
  function badgesHtml(st) {
    st = st || {};
    var slots = state.slots || { expiry: '', name: '', barcode: '' };
    var bi = state.barcodeItem;
    var bName = (bi && bi.ok && bi.item && bi.item.name) ? bi.item.name : '';
    var bSpec = (bi && bi.ok && bi.item) ? String(bi.item.qty || bi.item.spec || '').trim() : '';
    var nameVal = slots.name || bName;
    var nameTxt = nameVal ? (nameVal + (bSpec && nameVal.indexOf(bSpec) < 0 ? ' (' + bSpec + ')' : '')) : '앞면을 비춰 주세요';
    var parts = [];
    parts.push(badgeChip(!!(nameVal), (nameVal ? '✅ ' : '⏳ 상품명 ') + esc(nameTxt), 'name'));
    parts.push(badgeChip(!!st.date || !!slots.expiry, (slots.expiry ? '✅ ' + esc(fmtExpDots(slots.expiry)) : (st.date ? '✅ ' + esc(fmtExpDots(st.date)) : '⏳ 소비기한')) + (!st.pao && !slots.pao ? '' : ' · ' + (st.pao || slots.pao) + 'M'), 'expiry'));
    var bc = state.barcode ? { raw: state.barcode.raw, code: (state.barcode.info && state.barcode.info.code) || state.barcode.raw } : null;
    parts.push(badgeChip(!!bc, bc ? ('✅ ' + esc(String(bc.code || bc.raw))) : '⏳ 바코드', 'barcode'));
    parts.push(badgeChip(!!st.strongReceipt, st.strongReceipt ? '✅ 영수증 구조' : (st.receipt ? '🟡 영수증? 조금 더' : '⬜ 영수증'), 'receipt'));
    return parts.join('');
  }
  /** 1줄 출처 배지 — 확실 ✓ (바코드) / 확실 ✓ (내 기억) / 확인 필요 (앞면 글씨) / 미등록 */
  function sourceBadgeInfo() {
    try {
      var bi = state.barcodeItem;
      if (state.barcode) {
        if (bi && bi.ok && bi.item) {
          var src = String(bi.source || (bi.item && bi.item.src) || '');
          if (src === 'my-barcode' || src === 'my') return { key: 'my', text: '✅ 확실 ✓ (내 기억)', bg: '#1f6f52', color: '#d7fbe9' };
          if (bi.confidence === 'confirmed' || bi.badge === '확실 ✓') return { key: 'barcode', text: '✅ 확실 ✓ (바코드)', bg: '#1f6f52', color: '#d7fbe9' };
          return { key: 'check', text: '🟡 확인 필요 (바코드)', bg: '#3a2c10', color: '#fcd34d' };
        }
        return { key: 'unregistered', text: '⚠️ 미등록 — 앞면을 비춰 주세요', bg: '#3b1d1d', color: '#fca5a5' };
      }
      if (state.fpMatch && state.fpMatch.name) return { key: 'my', text: '✅ 확실 ✓ (내 기억)', bg: '#1f6f52', color: '#d7fbe9' };
      if (state.slots && state.slots.name) return { key: 'front', text: '🟡 확인 필요 (앞면 글씨)', bg: '#3a2c10', color: '#fcd34d' };
      var st = state.lastSt || state.bestSt || {};
      if (st.strongReceipt) return { key: 'receipt', text: '🧾 영수증 구조 — 합계·가맹점 확인', bg: '#1d3a5f', color: '#dbeafe' };
    } catch (e) {}
    return { key: 'none', text: '⏳ 앞면과 바코드를 읽는 중…', bg: '#243044', color: '#cfd8e6' };
  }
  function refreshSourceBadge() {
    var el = document.getElementById('liveScanSourceBadge'); if (!el) return;
    var inf = sourceBadgeInfo();
    el.setAttribute('data-source', inf.key);
    el.style.background = inf.bg; el.style.color = inf.color;
    el.textContent = inf.text;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  var BARCODE_TIP = '💡 바코드 한 번만 비추면 0.1초에 정확히 알고, 앞면까지 기억해 다음엔 말 안 해도 척척 알아봐요!';
  var ROTATIONS_4 = [0, 90, 180, 270];   // v1.0.217 — 0°·90°·180°·270° 다중 회전 스캔
  /* v2.0.3 — 토스트 헬퍼: WooriAppHooks.toast(pocketBackToast) 우선, 없으면 window.pocketBackShowToast */
  function lsToast(msg) { try { if (window.WooriAppHooks && typeof WooriAppHooks.toast === 'function') { WooriAppHooks.toast(msg); return; } if (typeof window.pocketBackShowToast === 'function') window.pocketBackShowToast(msg); } catch (e0) {} }
  var state = { stream: null, timer: null, busy: false, best: null, bestSt: { receipt: false, strongReceipt: false, product: false, name: '', date: '', pao: 0, score: -1 }, lastFrame: '', closed: false, autoDone: false, merged: [], mergedSet: {}, barcode: null, barcodeItem: null, mode: '', slots: { expiry: '', name: '', barcode: '' }, tickCount: 0, bcBusy: false, slotFrame: '', nameFrame: '', expiryFrame: '', barcodeFrame: '',
    // v1.0.212 — 상품 센스(면 판별·이름 점수) + 말하면서 실시간 스캔 합체(음성 1순위)
    side: '', nameScore: 0, blocks: [], qty: 0, voice: null, mergedCard: null, lastMeaningfulAt: 0, guideStage: 'start', allDoneMsg: '',
    // 👁️ v1.0.216 — 0원 오프라인 눈(ML Kit Image Labeling) 보조 힌트 — 확정값을 절대 덮어쓰지 않는다
    eye: null, eyeSummary: null, eyeBusy: false, eyeAt: 0,
    // 🔎 v1.0.217 — 역검색·앞면 지문·보상 카운터 상태
    lastReverseAt: 0, lastFpAt: 0, fpMatch: null, lastFp: null, lastReverse: null,
    // v1.0.219 — 통합 카메라 UX: 오픈 시각·바코드 미발견 타이머·말로 입력 원문
    openedAt: 0, noBarcode: false, voiceText: '', noBarcodeTimer: null, voiceUiOpen: false,
    // ⚡ v1.0.221 — 배터리·발열 보호 가드(프레임 해시 스킵·FPS 상한·확정 즉시 정지·저전력 힌트) + "띠~" 피드백
    lastSig: '', lastOcrAt: 0, locked: false, paused: false, lowBattery: false, battery: null, blurSkips: 0, lastFeedbackAt: 0,
    // 🪜 v2.0.1 — 2단계 안내(① 바코드 먼저 → ② 상품명·소비기한 여유롭게) · 자동 닫힘 없음
    stage: 1, stageReason: '', noBarcodeChosen: false, bcLocked: false, doneMs: 0,
    // 🛡️ v2.0.10 (#11·#29·#9·#24·#26) — 바코드 전 상품명 확정 금지 · [+ 새 상품] 빠진 칸 채우기 · 영수증 3버튼 · 보관칸 스위치
    fillMissing: false, stage2At: 0, frontFrame: '', receiptAsk: '', zoneChoice: '', zoom2x: false, torch: false, lastFocusAt: 0, stage3Shown: false,
    // 🎨 v2.0.11 (#33) — 시안 A+B 가이드: 2.8초 미인식·흐림·어두움 → "안 읽히면 화면을 톡!" 멘트 · 인식/탭 즉시 숨김 · 탭 후 3초↑ → 🔍2배·🎙️말로 채우기
    stageStartAt: 0, lastRecognizedAt: 0, focusTapAt: 0, lastSharp: null, lastLuma: null, lastStatsAt: 0, tipShown: false, tipNextShown: false, lastRecSource: '', _tipTimer: null };
  // 🛡️ v2.0.10 — [소비기한] 단계에서 이만큼 기다려도 소비기한이 안 잡히면 [제품 앞면] 단계로 넘어간다
  var EXPIRY_WAIT_MS = 5000;
  var ZONE_ORDER = { freezer: 0, fridge: 1, pantry: 2, room: 2, med: 3 };
  var ZONE_LABEL = { freezer: '❄️ 냉동', fridge: '🥬 냉장', room: '📦 상온' };
  function SG() { return window.WooriScanGuard || null; }
  function isGarbageName(nm) { try { var g = SG(); return g && g.isGarbageName ? g.isGarbageName(nm) : false; } catch (e) { return false; } }
  /** 🚫 v2.0.12.1 (#43) — 외계어·비상품명(가격/중량 숫자만·영양성분/주의문/보관문구·조사/기호 깨짐 등) 통합 판정 */
  function isBadName(nm) { try { var g = SG(); if (!g) return false; if (g.isNonProductName && g.isNonProductName(nm)) return true; return g.isGarbageName ? g.isGarbageName(nm) : false; } catch (e) { return false; } }
  /** ❄️ v2.0.10 (#11·#29) — 바코드가 찍혔거나 [바코드 없어요]를 누르기 전에는 상품명을 자동 확정하지 않는다 */
  function canAcceptName() { return !!(state.noBarcodeChosen || state.slots.barcode || (state.barcode && state.barcode.raw)); }
  function zoneOfName(nm) {
    try {
      var MB = window.WooriMultiBasket;
      if (MB && typeof MB.inferStorage === 'function') {
        var inf = MB.inferStorage(nm, {});
        if (inf && inf.zone === 'freezer') return 'freezer';
        if (inf && (inf.zone === 'pantry' || inf.zone === 'storage')) return 'room';
        if (inf && inf.zone === 'fridge') return 'fridge';
        if (inf && inf.zone === 'med') return 'med';
      }
    } catch (e) {}
    return 'fridge';
  }
  var BLUR_MIN = 12;   // 이보다 흔들리면(라플라시안 분산) OCR 건너뛰기
  var TIP_DELAY_MS = 2800;   // 🎨 v2.0.11 (#33) — 현재 단계에서 2.5~3초 동안 미인식 시 "안 읽히면 화면을 톡!" 멘트 스르륵
  var DARK_LUMA = 55;        // 이보다 어두우면 즉시 멘트 + 🔦 강조
  var TICK_MS = 450;   // ~2.2fps 상한 (배터리·발열 보호)
  var startVoiceRef = null;   // v2.0.10 — 🎙️ 말로 채우기 칩에서도 기존 startVoice 를 그대로 호출

  /* ---------------- ⚡ v1.0.221 — "띠~" 피드백 (WebAudio + 진동 + 초록 테두리) ---------------- */
  var _audioCtx = null;
  function isSfxEnabled() {
    try { return localStorage.getItem('pjs_scan_sfx_v1') !== '0'; } catch (e) { return true; }
  }
  function setSfxEnabled(on) {
    try { localStorage.setItem('pjs_scan_sfx_v1', on ? '1' : '0'); } catch (e) {}
    return !!on;
  }
  function beep() {
    if (!isSfxEnabled()) return false;
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
      if (!_audioCtx) _audioCtx = new AC();
      if (_audioCtx.state === 'suspended') { try { _audioCtx.resume(); } catch (eR) {} }
      var t0 = _audioCtx.currentTime;
      var osc = _audioCtx.createOscillator(); var g = _audioCtx.createGain();
      osc.type = 'sine'; osc.frequency.setValueAtTime(2637, t0);   // E7 · 짧은 "띠~"
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
      osc.connect(g); g.connect(_audioCtx.destination);
      osc.start(t0); osc.stop(t0 + 0.1);
      return true;
    } catch (e) { return false; }
  }
  function vibrate() {
    try { if (navigator && typeof navigator.vibrate === 'function') { navigator.vibrate(25); return true; } } catch (e) {}
    return false;
  }
  function flashGreen() {
    try {
      var el = document.getElementById('liveScanFlash'); if (!el) return;
      el.style.borderColor = '#4ade80'; el.style.boxShadow = '0 0 0 3px rgba(74,222,128,.55)';
      setTimeout(function () { try { if (el && el.parentNode) { el.style.borderColor = ''; el.style.boxShadow = ''; } } catch (e) {} }, 380);
    } catch (e) {}
  }
  /** 확정 바코드/정답 순간: 짧은 비프음 + 25ms 진동 + 초록 테두리 플래시 (불가 환경은 조용히 무해 폴백) */
  function feedbackHit() {
    var b = beep(); var v = vibrate(); flashGreen();
    state.lastFeedbackAt = Date.now();
    return { beep: b, vibrate: v };
  }

  /* ---------------- ⚡ v1.0.221 — 배터리·발열 보호 가드 ---------------- */
  function frameSignature(f) {
    if (!f) return '';
    var n = f.length; if (n < 64) return String(n);
    var h = 0, step = Math.max(1, Math.floor(n / 48));
    for (var i = 0; i < n; i += step) h = ((h * 31) + f.charCodeAt(i)) >>> 0;
    return n + ':' + h;
  }
  var _sharpCanvas = null;
  /** 🎨 v2.0.11 (#33) — 한 프레임의 선명도(라플라시안 분산)와 평균 밝기(luma 0~255)를 같이 잰다 · 흐림/어두움 즉시 멘트용 */
  function computeFrameStats(canvas) {
    try {
      if (!canvas || !canvas.width || !canvas.height) return null;
      var w = 48, h = Math.max(16, Math.round(48 * canvas.height / canvas.width)); if (h > 96) h = 96;
      var c = _sharpCanvas || (_sharpCanvas = document.createElement('canvas')); c.width = w; c.height = h;
      var cx = c.getContext('2d'); if (!cx) return null;
      cx.drawImage(canvas, 0, 0, w, h);
      var d = cx.getImageData(0, 0, w, h).data; var lum = new Float32Array(w * h);
      for (var i = 0, j = 0; i < d.length; i += 4, j++) lum[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      var sum = 0, sum2 = 0, n = 0, lsum = 0, ln = 0;
      for (var y = 1; y < h - 1; y++) {
        for (var x = 1; x < w - 1; x++) {
          var idx = y * w + x;
          var lap = 4 * lum[idx] - lum[idx - 1] - lum[idx + 1] - lum[idx - w] - lum[idx + w];
          sum += lap; sum2 += lap * lap; n++;
        }
      }
      for (var k = 0; k < lum.length; k++) { lsum += lum[k]; ln++; }
      if (!n) return null;
      var mean = sum / n; var v = sum2 / n - mean * mean;
      return { sharp: v < 0 ? 0 : v, luma: ln ? (lsum / ln) : 0 };
    } catch (e) { return null; }
  }
  function computeSharpness(canvas) {
    var st = computeFrameStats(canvas);
    return st ? st.sharp : null;
  }

  /* ================================================================
   * 🎨 v2.0.11 (#33) — 시안 B 가이드 안쪽 1줄 멘트: "안 읽히면 화면을 톡! 눌러 주세요 🐾"
   *   · 노출: ① 현재 단계에서 2.8초(2.5~3초) 동안 미인식 시 스르륵 (바로 찍히면 미노출)
   *           ② 흐림(선명도 < BLUR_MIN) / 어두움(luma < DARK_LUMA) 감지 시 즉시 (어두우면 🔦 살짝 강조)
   *   · 숨김: 인식 성공 또는 화면 탭 초점 순간 즉시
   *   · 탭 후에도 3초↑ 미인식이면 → "🔍 2배 · 🎙️ 말로 채우기" 로 자연스럽게 바톤 터치
   * ================================================================ */
  function hideScanTip() {
    var tip = document.getElementById('liveScanScanTip');
    state.tipShown = false; state.tipNextShown = false;
    if (tip) {
      tip.style.opacity = '0'; tip.style.transform = 'translate(-50%,-50%) translateY(4px)';
      tip.style.display = 'none'; tip.setAttribute('data-dark', '0');
      var nx0 = document.getElementById('liveScanScanTipNext'); if (nx0) nx0.style.display = 'none';
    }
    var fb0 = document.getElementById('liveScanFlashBtn'); if (fb0) { try { fb0.classList.remove('ls-dark-hint'); } catch (eF0) {} }
    return false;
  }
  /** 인식 성공 순간 — 멘트 즉시 숨김 + 이 단계의 미인식 시계 리셋 */
  function noteRecognition(src) {
    state.lastRecognizedAt = Date.now();
    state.lastRecSource = src || '';
    state.focusTapAt = 0;
    try { hideScanTip(); } catch (eH) {}
    return state.lastRecognizedAt;
  }
  function showScanTip(next) {
    var tip = document.getElementById('liveScanScanTip'); if (!tip) return false;
    var nx = document.getElementById('liveScanScanTipNext'); if (nx) nx.style.display = next ? 'flex' : 'none';
    tip.style.display = 'flex';
    try { var raf = window.requestAnimationFrame || function (fn) { setTimeout(fn, 16); }; raf(function () { try { tip.style.opacity = '1'; tip.style.transform = 'translate(-50%,-50%)'; } catch (e0) {} }); } catch (e1) { tip.style.opacity = '1'; }
    state.tipShown = true; state.tipNextShown = !!next;
    var nowS = Date.now();
    var dark = (state.lastLuma != null && state.lastLuma < DARK_LUMA && (nowS - (state.lastStatsAt || 0) < 6000));
    tip.setAttribute('data-dark', dark ? '1' : '0');
    var fb = document.getElementById('liveScanFlashBtn'); if (fb) { try { fb.classList.toggle('ls-dark-hint', !!dark); } catch (e2) {} }
    return true;
  }
  /** 250ms 감시 + tick 마다 호출 — 지금 멘트를 보여야 하는지 판단 */
  function updateScanTip() {
    if (state.closed) {
      if (state._tipTimer) { try { clearInterval(state._tipTimer); } catch (eC) {} state._tipTimer = null; }
      hideScanTip();
      return null;
    }
    var tip = document.getElementById('liveScanScanTip'); if (!tip) return null;
    var now = Date.now();
    var freshStats = (now - (state.lastStatsAt || 0)) < 6000;
    var luma = state.lastLuma, sharp = state.lastSharp;
    var blurry = freshStats && sharp != null && sharp < BLUR_MIN && !window.__pjsScanNoBlur;
    var dark = freshStats && luma != null && luma < DARK_LUMA;
    var info = { shown: state.tipShown, next: state.tipNextShown, blurry: !!blurry, dark: !!dark, sharp: sharp, luma: luma, reason: '' };
    // ① 인식 성공 직후 → 즉시 숨김 (가장 우선)
    if (state.lastRecognizedAt && now - state.lastRecognizedAt < 600) { hideScanTip(); info.reason = 'recognized'; info.shown = false; info.next = false; return info; }
    // ② 흐림/어두움 감지 → 즉시 표시 (어두우면 🔦 강조)
    if (blurry || dark) {
      var nextByFocus = !!(state.focusTapAt && now - state.focusTapAt >= 3000);
      showScanTip(nextByFocus);
      info.shown = true; info.next = nextByFocus; info.reason = dark ? 'dark' : 'blur';
      return info;
    }
    // ③ 화면 탭 초점 후 — 탭 순간 숨김, 3초↑ 미인식이면 "🔍 2배 · 🎙️ 말로 채우기" 바톤
    if (state.focusTapAt) {
      if (now - state.focusTapAt >= 3000) { showScanTip(true); info.shown = true; info.next = true; info.reason = 'focus_next'; return info; }
      hideScanTip(); info.shown = false; info.next = false; info.reason = 'focus'; return info;
    }
    // ④ 현재 단계에서 2.8초 동안 미인식 → 스르륵 표시 (인식되면 그 시점부터 다시 2.8초)
    var baseSince = Math.max(state.stageStartAt || state.openedAt || 0, state.lastRecognizedAt || 0);
    info.quietMs = now - baseSince;
    if (baseSince && (now - baseSince) >= TIP_DELAY_MS) { showScanTip(false); info.shown = true; info.next = false; info.reason = 'timeout'; return info; }
    hideScanTip(); info.shown = false; info.next = false; info.reason = 'idle';
    return info;
  }
  function checkBattery() {
    try {
      if (!navigator || typeof navigator.getBattery !== 'function') return;
      navigator.getBattery().then(function (b) {
        state.battery = { level: Number(b.level) || 0, charging: !!b.charging };
        if (b.level <= 0.2 && !b.charging) {
          state.lowBattery = true;
          if (!state.closed) {
            var h = document.getElementById('liveScanHint');
            if (h && state.tickCount >= 0) h.textContent = '🔋 배터리 20% 이하 · 절전 모드 — 실시간 스캔 대신 [📸 찰칵] 단발 촬영을 추천해요.';
          }
        }
      }).catch(function () {});
    } catch (e) {}
  }
  function resetSlots() { state.slots = { expiry: '', name: '', barcode: '' }; state.slotFrame = ''; state.nameFrame = ''; state.expiryFrame = ''; state.barcodeFrame = ''; state.tickCount = 0; state.side = ''; state.nameScore = 0; state.nameSource = ''; state.blocks = []; state.qty = 0; state.voice = null; state.mergedCard = null; state.lastMeaningfulAt = 0; state.guideStage = 'start'; state.allDoneMsg = ''; state.eye = null; state.eyeSummary = null; state.eyeBusy = false; state.eyeAt = 0; state.lastReverseAt = 0; state.lastFpAt = 0; state.fpMatch = null; state.lastFp = null; state.lastReverse = null; state.frontFrame = ''; state.fillMissing = false; state.stage3Shown = false; state.stage2At = 0; _reverseKey = ''; _reverseBusy = false; hideReverseBox(); hideFpHint(); }

  /* ---------------- v1.0.212 — 상품 센스 + 음성 합체 도우미 ---------------- */
  function PS() { return window.WooriProductSense || null; }
  function guideStateNow() {
    var f = slotFlags();
    var st = state.lastSt || state.bestSt || {};
    return {
      hasName: f.hasName, hasExp: f.hasExp, hasBc: f.hasBc, side: state.side,
      allDone: !!((f.hasName || f.hasBc) && f.hasExp), start: !f.hasName && !f.hasExp && !f.hasBc && !state.tickCount,
      slow: !f.hasName && !f.hasExp && !f.hasBc && state.tickCount >= 3 && (Date.now() - (state.lastMeaningfulAt || 0) > 4500),
      blurry: !!st.blurry
    };
  }
  function stageText() {
    if (state.scanMode === 'receipt') return '🧾 영수증이에요 — 전체가 다 보이게 비춰 주세요';
    if (state.scanMode === 'doc') return '📄 문서예요 — [📸 찰칵] 1번으로 분류할게요';
    // ⚠️ v2.0.12.1 (#43) — 외계어·비상품명이면 상품명 미완료로 두고 말로 채우기를 안내
    if (slotFlags().badName) return '상품명이 어색해요! 🎙️ 말로 채워 주세요 🐾';
    // 🛡️ v2.0.10 (#11·#29) — ① 바코드(뒷면) → ② 소비기한 → ③ 제품 앞면(제품명)
    if (state.stage === 1) return state.fillMissing ? '🔒 바코드·상품명은 잠금 유지 — 빠진 소비기한만 비춰 주세요' : '① 뒷면 바코드 먼저 보여 주세요 🐾';
    if (state.stage === 2) return state.fillMissing ? '🔒 빠진 소비기한만 비춰 주세요 (바코드·상품명 잠금)' : '② 이제 소비기한을 보여 주세요 📅';
    if (state.stage >= 3) {
      var fS = slotFlags();
      if (fS.hasName && fS.hasExp) return '✅ 다 모았어요 — 더 비출 게 없으면 [✅ 완료]를 눌러 주세요';
      if (fS.hasName && !fS.hasExp) return '✅ 상품명 확인! 소비기한은 [✅ 완료]로 넘어가기';
      return '③ 마지막으로 앞면 보여 주세요 ✨';
    }
    return '① 뒷면 바코드 먼저 보여 주세요 🐾';
  }
  function setScanMode(mode) {
    mode = ({ auto: 1, product: 1, receipt: 1, doc: 1 })[mode] ? mode : 'auto';
    state.scanMode = mode;
    if (mode === 'product' && state.stage !== 2) state.stage = 1;
    if (mode === 'auto' && state.stage === 2 && !state.slots.barcode) state.stage = 1;
    var chips = document.querySelectorAll('#liveScanModeChips [data-ls-mode]');
    chips.forEach(function (b) {
      var on = b.getAttribute('data-ls-mode') === mode;
      b.classList.toggle('active', on);
      b.style.background = on ? '#1E6B55' : 'transparent';
      b.style.color = on ? '#fff' : '#3F5B4F';
      b.style.borderColor = 'transparent';
    });
    updateGuide();
    return mode;
  }
  function renderScanChips() {
    var f = slotFlags();
    var map = { lsChipBarcode: f.hasBc, lsChipName: (f.hasName && !f.badName), lsChipExpiry: f.hasExp };
    Object.keys(map).forEach(function (id) { var el = document.getElementById(id); if (el) el.classList.toggle('on', !!map[id]); });
    // ⚠️ v2.0.12.1 (#43) — 어색한 상품명이면 상품명 칩을 절대 초록 체크(on)로 올리지 않고 경고 표시
    var nc = document.getElementById('lsChipName');
    if (nc) {
      if (f.badName) {
        nc.textContent = '상품명 ⚠️'; nc.setAttribute('data-warn', '1'); nc.classList.remove('on');
        nc.style.background = '#FEF3C7'; nc.style.color = '#B45309'; nc.style.borderColor = '#F59E0B';
      } else {
        nc.textContent = '상품명'; nc.removeAttribute('data-warn');
        nc.style.background = ''; nc.style.color = ''; nc.style.borderColor = '';
      }
    }
    var rc = document.getElementById('lsChipReceipt');
    if (rc) { var n = (state.receiptDrawer || []).length; rc.textContent = '🧾 영수증 서랍 ' + n; rc.classList.toggle('receipt-on', n > 0); }
    // 🛡️ v2.0.10 (#29) — 바코드 단계일 때만 보이는 [바코드 없어요] 버튼 · 3초↑ 미인식 칸이 있으면 [🎙️ 말로 채우기] 칩
    var nbC = document.getElementById('liveScanNoBarcodeChip');
    if (nbC) nbC.style.display = (state.stage === 1 && !f.hasBc && !f.barcode ? 'inline-flex' : 'none');
    try { refreshMicChip(); } catch (eMc) {}
    try { updateReadChip(); } catch (eUrc) {}
  }
  /** 📦 1상품 = 1묶음 잠금 — 지금 슬롯을 하나의 묶음으로 확정하고 새 상품 슬롯을 비운다 (절대 안 섞임) */
  function finalizeCurrentBundle() {
    var f = slotFlags();
    var cur = { barcode: state.slots.barcode || (state.barcode ? state.barcode.raw : '') || '', name: state.slots.name || '', expiry: state.slots.expiry || '', pao: state.slots.pao || 0, locked: true, at: Date.now(), barcodeItem: state.barcodeItem || null, zoneChoice: state.zoneChoice || '', frame: (state.frontFrame || state.nameFrame || state.bestFrame || state.slotFrame || state.lastFrame || '') };
    if (!cur.barcode && !cur.name && !cur.expiry) return null;
    state.bundles = state.bundles || [];
    state.bundles.push(cur);
    resetSlots();
    state.barcode = null; state.barcodeItem = null; state.bestSt = { receipt: false, strongReceipt: false, product: false, name: '', date: '', pao: 0, score: -1 }; state.bestFrame = ''; state.lastSt = null; state.merged = []; state.mergedSet = {}; state.lastFrame = '';
    state.stage = 1; state.allDoneMsg = ''; state.mode = '';
    if (state.scanMode === 'product') state.scanMode = 'auto';
    try { setScanMode(state.scanMode || 'auto'); } catch (eM) {}
    renderScanChips();
    return cur;
  }
  /** ➕ v2.0.10 (#9) — [+ 새 상품]: 지금 상품에 확정된 바코드·상품명이 있고 빠진 칸(소비기한 등)이 있으면
   *  먼저 '빠진 칸만 채우기' 모드로 전환한다(이미 확정된 바코드·상품명은 잠금 유지 · 절대 초기화 안 함).
   *  다 채웠거나 '빠진 칸 채우기'를 이미 한 번 누른 뒤 다시 누르면 그 상품을 묶음으로 확정하고 새 상품 슬롯을 연다. */
  function nextBundle() {
    var f = slotFlags();
    var hasLocked = !!(state.slots.barcode || (state.barcodeItem && state.barcodeItem.ok));
    var missingExp = !f.hasExp, missingName = !f.hasName;
    if (hasLocked && (missingExp || missingName) && !state.fillMissing) {
      state.fillMissing = true;
      if (missingExp) { state.stage = 2; state.stage2At = Date.now(); } else { state.stage = 3; state.stage3Shown = true; }
      var hN = document.getElementById('liveScanHint');
      if (hN) hN.textContent = '🔒 확정된 ' + (f.hasBc ? '바코드' : '') + (f.hasBc && f.hasName ? '·' : '') + (f.hasName ? '상품명' : '') + '은 잠금 유지 — 빠진 ' + (missingExp ? '소비기한' : '상품명') + '만 비춰 주세요. 다 채웠으면 [+ 새 상품]을 다시 누르세요.';
      try { lsToast('🔒 바코드·상품명은 잠겨 있어요 — 빠진 ' + (missingExp ? '소비기한' : '상품명') + '만 채우면 돼요'); } catch (eT) {}
      refreshBadges(); updateGuide();
      return 'fill';
    }
    var b = finalizeCurrentBundle();
    if (!b) return false;
    try { lsToast('📦 상품 ' + state.bundles.length + ' 확정 — 새 상품을 비춰 주세요'); } catch (eT2) {}
    return true;
  }
  /** 🧾 영수증 별도 서랍 — 현재 상품 슬롯에 절대 섞지 않고 따로 보관 */
  function addReceiptToDrawer(frame, text) {
    state.receiptDrawer = state.receiptDrawer || [];
    if (state.receiptDrawer.length >= 5) return null;
    // 같은 영수증 중복 캡처 방지 (8초)
    var last = state.receiptDrawer[state.receiptDrawer.length - 1];
    if (last && Date.now() - last.at < 8000) return last;
    var rec = { id: 'rcpt_' + Date.now().toString(36), at: Date.now(), frame: frame || '', text: String(text || '').slice(-1200) };
    state.receiptDrawer.push(rec);
    renderScanChips();
    try { lsToast('🧾 영수증 1장 별도 확보 — 상품과 섞지 않았어요'); } catch (eT) {}
    return rec;
  }
  /** 🧾 v2.0.5 — 실시간 스캔(자동)에서 영수증 패턴 감지 → 영수증 모드 자동 전환 + 별도 서랍 보관 */
  function handleReceiptAuto(stOrText, frame, mergedText) {
    var st = (stOrText && typeof stOrText === 'object') ? stOrText : null;
    if (typeof stOrText === 'string' && stOrText) mergeText(stOrText);
    if (!st) { try { st = detectText(state.merged.join('\n')); } catch (e0) { st = { strongReceipt: true, receipt: true }; } }
    if (!st || !st.strongReceipt) return false;
    if (state.scanMode === 'auto' || state.scanMode === 'receipt') {
      if (state.scanMode !== 'receipt') { state.scanMode = 'receipt'; try { setScanMode('receipt'); } catch (eRm) {} }
      addReceiptToDrawer(frame || state.lastFrame || '', mergedText || state.merged.join('\n'));
      if (state.allDoneMsg !== 'receipt') { state.allDoneMsg = 'receipt'; state.mode = 'receipt'; try { updateGuide(); } catch (eG) {} }
      return true;
    }
    return false;
  }
  /** 🧾 v2.0.5 — 영수증 연속 상품 스캔: 영수증 품목 체크리스트 렌더 */
  function renderContinueBox() {
    var box = document.getElementById('liveScanContinueBox'); if (!box) return;
    var c = state.continue;
    if (!c || !c.items || !c.items.length) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    var list = document.getElementById('liveScanContinueList'); if (!list) return;
    var remain = c.items.filter(function (it) { return !it.checked; }).length;
    var ti = document.getElementById('liveScanContinueTitle');
    if (ti) ti.textContent = '🧾 영수증 품목 ' + c.items.length + '개 · 남은 ' + remain + '개 — 바코드·앞면을 비춰 주세요';
    list.innerHTML = c.items.map(function (it, i) {
      return '<button type="button" data-lsc-idx="' + i + '" aria-pressed="' + (it.checked ? 'true' : 'false') + '" style="flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 9px;border-radius:999px;border:1px solid ' + (it.checked ? '#1E6B55' : '#CFE3D8') + ';background:' + (it.checked ? '#1E6B55' : '#FFFFFF') + ';color:' + (it.checked ? '#fff' : '#3F5B4F') + ';font-family:inherit;font-size:11px;font-weight:800;white-space:nowrap;cursor:pointer;">' + (it.checked ? '☑' : '☐') + ' ' + esc(((it.zoneLabel || '') + ' ' + (it.matchedName || it.name) + (it.matchedBarcode ? ' · ' + it.matchedBarcode : '') + (it.matchedPrice ? ' · ' + Number(it.matchedPrice).toLocaleString('ko-KR') + '원' : '') + (it.expiry ? ' · ' + it.expiry : '')).trim()) + '</button>';
    }).join('');
    list.querySelectorAll('[data-lsc-idx]').forEach(function (b) {
      b.onclick = function (ev) { try { ev.stopPropagation(); } catch (e0) {} var i = Number(b.getAttribute('data-lsc-idx')); var it = c.items[i]; if (!it) return; it.checked = !it.checked; renderContinueBox(); };
    });
  }
  /** 찍힌 바코드·상품명을 영수증 품목과 유사도로 매칭 → 체크 + 바코드 기록 */
  function matchContinueBarcode(code, pname) {
    var c = state.continue; if (!c || !c.items || !c.items.length) return null;
    var PS = window.WooriProductSense;
    var target = null, best = 0;
    for (var i = 0; i < c.items.length; i++) {
      var it = c.items[i]; if (it.checked && it.matchedBarcode) continue;
      var sim = 0;
      try { if (PS && PS.jamoSim && pname) sim = PS.jamoSim(pname, it.name); } catch (e) {}
      if (pname && (String(it.name).indexOf(pname) >= 0 || String(pname).indexOf(String(it.name)) >= 0)) sim = Math.max(sim, 0.9);
      if (sim > best) { best = sim; target = it; }
    }
    var confident = !!(target && best >= 0.5);
    if (!target || best < 0.35) { target = c.items.filter(function (x) { return !x.checked; })[0] || null; }
    if (!target) return null;
    target.matchedBarcode = code || '';
    if (pname) target.matchedName = pname;
    // 🧾 v2.0.11 (#32) — 영수증 줄과 확실히 짝맞춘 경우에만 그 줄의 실제 금액을 단가로 (애매하면 추측 금지)
    if (confident && Number(target.price) > 0) target.matchedPrice = Number(target.price);
    target.checked = true;
    try { renderContinueBox(); } catch (eRc) {}
    return target;
  }
  /** 읽은 소비기한을 매칭된 영수증 품목에 순서대로 연결 */
  function assignContinueExpiry(exp) {
    var c = state.continue; if (!c || !c.items || !exp) return;
    var t = null;
    for (var i = 0; i < c.items.length; i++) { if (c.items[i].matchedBarcode && !c.items[i].expiry) { t = c.items[i]; break; } }
    if (!t) { var arr = c.items.filter(function (x) { return x.checked && !x.expiry; }); t = arr[arr.length - 1] || null; }
    if (t) { t.expiry = exp; try { renderContinueBox(); } catch (eRc) {} }
  }
  /** 🪜 v2.0.1 — 카메라 위 1줄 안내 칩: ① 바코드 먼저 → ② 상품명·소비기한 여유롭게 (자동 닫힘 없음) */
  function updateGuide(topLabel) {
    var el = document.getElementById('liveScanGuide');
    var line = topLabel || stageText();
    if (!el) return line;
    el.textContent = line;
    state.guideStage = line;
    try { renderScanChips(); } catch (eC) {}
    return line;
  }
  /** v2.0.1 → v2.0.10 — 바코드 확보(띠~) 또는 [바코드 없어요] 탭일 때만 소비기한 단계로. 시간 제한·자동 닫힘 없음 */
  function enterStage2(reason) {
    if (reason !== 'skip' && !canAcceptName()) return false;
    if (reason === 'skip') state.noBarcodeChosen = true;
    if (state.stage === 1) {
      state.stage = 2; state.stageReason = reason || ''; state.stage2At = Date.now(); state.stage3Shown = false;
      state.stageStartAt = Date.now(); state.lastRecognizedAt = 0; state.focusTapAt = 0; try { hideScanTip(); } catch (eT2) {}
      var fr = document.getElementById('liveScanGuideFrame');
      if (fr) { fr.style.left = '8%'; fr.style.right = '8%'; fr.style.top = '29%'; fr.style.height = '42%'; }
      var h = document.getElementById('liveScanHint');
      if (h && reason === 'skip') h.textContent = '바코드 없이 소비기한 → 제품 앞면(상품명)을 비춰 주세요 — 다 찍으면 [✅ 완료]를 눌러 주세요.';
    }
    updateGuide();
    return true;
  }
  /** ② 소비기한 → ③ 제품 앞면(제품명)으로 넘어간다 (소비기한이 잡혔거나 EXPIRY_WAIT_MS 지나면) */
  function enterStage3(reason) {
    if (state.stage === 1) { if (!enterStage2(state.noBarcodeChosen ? 'skip' : 'barcode')) return false; }
    if (state.stage < 3) {
      state.stage = 3; state.stage3Shown = true; state.stageReason = reason || state.stageReason || '';
      state.stageStartAt = Date.now(); state.lastRecognizedAt = 0; state.focusTapAt = 0; try { hideScanTip(); } catch (eT3) {}
      var fr = document.getElementById('liveScanGuideFrame');
      if (fr) { fr.style.left = '7%'; fr.style.right = '7%'; fr.style.top = '26%'; fr.style.height = '48%'; }
      var h = document.getElementById('liveScanHint');
      if (h) h.textContent = reason === 'expiry' ? '✅ 소비기한 확인! 이제 제품 앞면(상품명)을 비춰 주세요.' : '③ 제품 앞면(제품명)을 비춰 주세요 — 소비기한을 못 찾았으면 그대로 [✅ 완료]를 눌러 주세요.';
    }
    updateGuide();
    return true;
  }
  /** [바코드 없어요] 1탭 → 바코드 없이 2단계(소비기한→앞면)로 바로 이동 */
  function skipBarcode() {
    if (state.closed) return false;
    state.noBarcodeChosen = true;
    enterStage2('skip');
    refreshBadges(); refreshSourceBadge();
    try { lsToast('바코드 없이 진행할게요 — ② 소비기한 → ③ 제품 앞면 순서로 비춰 주세요'); } catch (eT) {}
    return true;
  }
  function updateVoiceInfo(card) {
    var box = document.getElementById('liveScanVoiceInfo'); if (!box) return;
    if (!card || (!card.voiceUsed && !card.cameraUsed)) { box.style.display = 'none'; box.innerHTML = ''; return; }
    var src = [];
    if (card.name) src.push('이름 ' + (card.source.name === 'voice' ? '🎙️' : card.source.name === 'voice+fuzzy-screen' ? '🎙️→🖥️(발음 보정)' : '🖥️'));
    if (card.expiry) src.push('기한 ' + (card.source.expiry === 'voice' ? '🎙️' : '🖥️'));
    if (card.qty) src.push('수량 ' + (card.source.qty === 'voice' ? '🎙️' : '🖥️') + ' ' + card.qty + '개');
    var lines = [];
    if (card.voiceUsed) lines.push('🎙️ 음성 1순위' + (card.source.name === 'voice+fuzzy-screen' ? ' · 이름은 화면 후보로 보정(' + (card.voiceHeardName || '') + ' → ' + card.name + ')' : '') + (card.conflicts && card.conflicts.length ? ' · 화면 값 ' + card.conflicts.length + '건 덮어씀' : ''));
    if (card.cameraUsed) lines.push('🖥️ 화면은 빈칸 채우기 2순위');
    lines.push('👉 ' + [card.name || '이름?', card.expiry || '기한?', card.qty ? card.qty + '개' : ''].filter(Boolean).join(' · '));
    var html = lines.map(function (x) { return esc(x); }).join('<br>');
    // 🚨 v1.0.215 — 말 vs 화면이 크게 다르면 [🎙️ 말대로] / [🖥️ 화면대로] 1탭 선택 바
    if (card.majorConflict) {
      var mc = card.majorConflict, chv = mc.choice || '';
      var diffBits = (mc.fields || []).map(function (f) {
        if (f.field === 'name') return '상품명 ' + f.voice + ' ↔ ' + f.camera;
        if (f.field === 'expiry') return '소비기한 ' + f.voice + ' ↔ ' + f.camera + ' (' + f.diffDays + '일 차이)';
        if (f.field === 'qty') return '수량 ' + f.voice + '개 ↔ ' + f.camera + '개';
        return f.label || '';
      }).join(' · ');
      html += '<div class="ls-conflict" id="liveScanConflictBar" data-choice="' + esc(chv) + '" style="margin-top:6px;padding:7px 8px;border-radius:9px;background:#3a2410;border:1px solid #b45309;">' +
        '<div style="font-size:12px;font-weight:900;color:#fde68a;line-height:1.4;">⚠️ 말과 화면이 크게 달라요 — 어느 쪽으로 할까요?</div>' +
        '<div style="font-size:11.5px;font-weight:700;color:#fcd34d;margin-top:2px;word-break:break-all;">' + esc(diffBits) + '</div>' +
        '<div style="display:flex;gap:6px;margin-top:6px;">' +
        '<button type="button" data-ls-conflict="voice" id="liveScanConflictVoice" class="ls-cf-btn' + (chv === 'voice' ? ' on' : '') + '" style="flex:1 1 50%;height:36px;border-radius:9px;border:1px solid ' + (chv === 'voice' ? '#fbbf24' : '#6b4a1f') + ';background:' + (chv === 'voice' ? '#b45309' : '#2a1c0c') + ';color:#fff;font-size:12.5px;font-weight:900;cursor:pointer;">🎙️ 말대로' + (chv === 'voice' ? ' ✓' : '') + '</button>' +
        '<button type="button" data-ls-conflict="camera" id="liveScanConflictCamera" class="ls-cf-btn' + (chv === 'camera' ? ' on' : '') + '" style="flex:1 1 50%;height:36px;border-radius:9px;border:1px solid ' + (chv === 'camera' ? '#fbbf24' : '#6b4a1f') + ';background:' + (chv === 'camera' ? '#b45309' : '#2a1c0c') + ';color:#fff;font-size:12.5px;font-weight:900;cursor:pointer;">🖥️ 화면대로' + (chv === 'camera' ? ' ✓' : '') + '</button>' +
        '</div></div>';
    }
    box.style.display = 'block'; box.innerHTML = html;
  }
  /** 🚨 v1.0.215 — [말대로]/[화면대로] 1탭 선택을 슬롯·카드에 반영 */
  function applyConflictChoice(choice) {
    var ps = PS(); var card = state.mergedCard;
    if (!ps || !card || !card.majorConflict) return null;
    var applied = ps.applyConflictChoice(card, choice);
    if (!applied) return null;
    if (card.name) { state.slots.name = card.name; state.nameScore = 1.0; state.nameSource = choice === 'voice' ? 'voice' : 'manual'; } else state.slots.name = state.slots.name;
    state.slots.expiry = card.expiry || '';
    state.qty = Math.max(1, Number(card.qty) || 1);
    if (card.name && !state.nameFrame) state.nameFrame = state.lastFrame || state.slotFrame || '';
    if (card.expiry && !state.expiryFrame) state.expiryFrame = state.lastFrame || state.slotFrame || '';
    state.lastMeaningfulAt = Date.now();
    updateVoiceInfo(card); updateGuide();
    var hint = document.getElementById('liveScanHint');
    if (hint) hint.textContent = (choice === 'camera' ? '🖥️ 화면 값으로 골랐어요 — ' : '🎙️ 말한 값으로 골랐어요 — ') + card.name + (card.expiry ? ' · ' + card.expiry : '') + (card.qty ? ' · ' + card.qty + '개' : '');
    if (card.allDone && !state.autoDone) {
      state.autoDone = true; state.mode = 'product'; state.allDoneMsg = '✅ 다 모았어요 — [✅ 다 찍었어요]를 누르면 정리해요';
      if (hint) hint.textContent = '✅ 다 모았어요 — 더 비출 게 없으면 [✅ 다 찍었어요]를 눌러 주세요.';
    }
    return applied;
  }
  /** 음성 문장을 슬롯에 합체 — 음성 값이 화면 값을 무조건 덮어쓴다 (#42468). 이름 뭉개짐만 화면 후보로 보정 */
  function applyVoiceText(text) {
    var ps = PS(); if (!ps) return null;
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return null;
    var voice = ps.parseVoiceItem(raw);
    var scan = { name: state.slots.name || '', expiry: state.slots.expiry || '', qty: state.qty || 0, pao: state.slots.pao || 0, barcode: state.slots.barcode || (state.barcode ? ((state.barcode.info && state.barcode.info.code) || state.barcode.raw) : ''), barcodeItem: state.barcodeItem || null };
    var card = ps.mergeVoiceAndScan(scan, voice);
    state.voice = voice; state.mergedCard = card;
    if (card.name) { state.slots.name = card.name; state.nameScore = 1.0; state.nameSource = 'voice'; if (!state.nameFrame) state.nameFrame = state.lastFrame || state.slotFrame || ''; }
    // 🏷️ v1.0.215 #43168 — 미등록 바코드에 말로 이름을 주거나 고치면 그 자리에서 pjs_my_barcodes 에 영구 저장
    // 🧠 v1.0.217 #43990 — 바코드 ↔ 말로 확정한 상품명 ↔ 앞면 초경량 지문(3종 세트) + 신규 기여 카운터
    try {
      if (card.name && state.slots.barcode && (!state.barcodeItem || !state.barcodeItem.ok)) {
        var BRv = window.WooriBarcodeRules;
        var bmReg = window.WooriBarcodeMemory;
        var codeReg = String(state.slots.barcode || '').replace(/[^0-9]/g, '');
        var frReg = state.nameFrame || state.lastFrame || state.slotFrame || '';
        captureVisual(frReg).then(function (vpReg) {
          var fpReg = (vpReg && vpReg.fp) || '';
          try {
            if (bmReg && bmReg.noteNewBarcode) bmReg.noteNewBarcode(codeReg, embedFields(vpReg, { name: card.name, qty: (state.slots.expiry ? '' : '') }));
            else if (BRv && BRv.registerManual) BRv.registerManual(codeReg, { name: card.name });
          } catch (eReg) {}
          if (fpReg) { state.lastFp = { code: codeReg, fp: fpReg, name: card.name }; try { if (BRv && BRv.rememberTriple) BRv.rememberTriple(codeReg, embedFields(vpReg, { name: card.name })); } catch (eRT) {} }
          setTimeout(function () { try { if (!state.closed && state.slots.barcode) handleBarcode2(state.slots.barcode); } catch (eH2) {} }, 30);
        });
      }
    } catch (eBr) {}
    if (card.expiry) { state.slots.expiry = card.expiry; if (!state.expiryFrame) state.expiryFrame = state.lastFrame || state.slotFrame || ''; }
    if (card.qty) state.qty = card.qty;
    if (card.pao && !state.slots.pao) state.slots.pao = card.pao;
    if (!state.slotFrame) state.slotFrame = state.lastFrame || '';
    state.lastMeaningfulAt = Date.now();
    try { noteRecognition('voice'); } catch (eNrV) {}
    refreshBadges(); updateVoiceInfo(card); refreshEyeBadge();
    var g = updateGuide();
    var hint = document.getElementById('liveScanHint');
    // ✅ 다 잡혔어요 배너는 위쪽 1줄 가이드(#liveScanGuide)에만 1개 표시 (아래 안내줄 중복 제거 · v1.0.213)
    if (hint) hint.textContent = card.allDone ? (card.majorConflict && !card.majorConflict.choice ? '⚠️ 말과 화면이 크게 달라요 — [🎙️ 말대로] / [🖥️ 화면대로]를 1탭으로 골라 주세요.' : '🎙️ 말한 내용이 가장 우선이에요 — 다 모았으면 [✅ 다 찍었어요]를 눌러 주세요.') : '🎙️ 말한 내용이 가장 우선이에요 — 수량·날짜는 말한 값으로, 빈칸은 화면으로 채워요.';
    if (card.allDone && !(card.majorConflict && !card.majorConflict.choice)) {
      state.autoDone = true; state.mode = 'product'; state.allDoneMsg = '✅ 다 모았어요 — [✅ 다 찍었어요]를 누르면 정리해요';
      if (hint) hint.textContent = '✅ 말한 대로 다 모았어요 — 더 비출 게 없으면 [✅ 다 찍었어요]를 눌러 주세요.';
    }
    // ⚠️ v2.0.12.1 (#43) — 말로 채운 이름도 외계어·비상품명이면 미완료로 두고 다시 말해 달라고 안내
    if (slotFlags().badName) {
      state.autoDone = false; state.allDoneMsg = '';
      if (hint) hint.textContent = '상품명이 어색해요! 🎙️ 말로 채워 주세요 🐾';
      try { updateGuide(); } catch (eGuV) {}
    }
    return card;
  }
  // 🏷️ 바코드 감지 — 웹 BarcodeDetector(0원) 또는 ML Kit 훅 → barcode-rules.js 로 검증·해석
  //    v1.0.210: state.busy 가 아니라 state.bcBusy 로 중복만 막는다(이전엔 tick 이 busy=true 를 켜 둔 채 호출해 바코드가 늘 건너뛰어졌다)
  //    세로(90°)·180° 로 누운 바코드는 회전한 캔버스/프레임으로도 한 번 더 시도한다
  function barcodeDetectorAvailable() { try { return typeof window.BarcodeDetector === 'function'; } catch (e) { return false; } }
  var _bdet = null;
  /** EAN-13/EAN-8/UPC-A 체크디지트 검증을 통과한 코드만 후보로 (v1.0.217 #43978) */
  function _validBarcodeRaw(raw) {
    var BR = window.WooriBarcodeRules; if (!BR || !raw) return false;
    var info = BR.classify(String(raw).trim());
    if (!info || info.kind === 'ignore' || info.kind === 'none') return false;
    if (info.kind === 'retail' && info.valid === false) return false;
    return true;
  }
  function _mlkitBc() {
    if (typeof window.WooriMlkitBarcode === 'function') return window.WooriMlkitBarcode;
    if (window.WooriFreeOCR && typeof window.WooriFreeOCR.mlkitBarcode === 'function') return window.WooriFreeOCR.mlkitBarcode;
    return null;
  }
  function drawRotatedFrame(video, deg) {
    var W = video.videoWidth || 0, H = video.videoHeight || 0; if (!W || !H) return null;
    var sc = Math.min(1, 800 / Math.max(W, H));
    var rw = (deg === 90 || deg === 270) ? H : W, rh = (deg === 90 || deg === 270) ? W : H;
    var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(rw * sc)); c.height = Math.max(1, Math.round(rh * sc));
    var ctx = c.getContext('2d'); if (!ctx) return null;
    ctx.translate(c.width / 2, c.height / 2); ctx.rotate(deg * Math.PI / 180);
    ctx.drawImage(video, -W * sc / 2, -H * sc / 2, W * sc, H * sc);
    return c;
  }
  function _firstValidCode(codes) {
    if (!codes || !codes.length) return '';
    for (var i = 0; i < codes.length; i++) {
      var v = codes[i] && (codes[i].rawValue != null ? codes[i].rawValue : codes[i].value);
      if (!v) continue; v = String(v).trim();
      if (_validBarcodeRaw(v)) return v;
    }
    return '';
  }
  /** v1.0.217 — 0°·90°·180°·270° 다중 회전 바코드 스캔 (긴 변 800px 상한 · 회전당 1.4초 타임아웃) */
  function detectBarcodeFromVideo(video) {
    var BR = window.WooriBarcodeRules; if (!BR || state.bcBusy || state.closed) return;
    if (state.barcode) return;                         // 이미 바코드를 읽었으면 추가 감지는 생략
    var useDet = barcodeDetectorAvailable();
    var mk = _mlkitBc();
    if (!useDet && !mk) return;
    state.bcBusy = true;
    var finished = false;
    function done() { if (finished) return; finished = true; state.bcBusy = false; }
    function accept(raw) { if (finished) return; done(); if (raw && !state.closed) handleBarcode(raw); }
    var idx = 0;
    function attempt() {
      if (finished || state.barcode || state.closed) { done(); return; }
      if (idx >= ROTATIONS_4.length) { done(); return; }
      var deg = ROTATIONS_4[idx++];
      var timeoutMs = deg === 0 ? 2000 : 1400;
      if (useDet) {
        try {
          if (!_bdet) _bdet = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'data_matrix'] });
          var src = deg === 0 ? video : drawRotatedFrame(video, deg);
          if (!src) { attempt(); return; }
          var guard = new Promise(function (res) { setTimeout(function () { res(null); }, timeoutMs); });
          Promise.race([_bdet.detect(src), guard]).then(function (codes) {
            if (finished) return;
            var raw = _firstValidCode(codes);
            if (raw) { accept(raw); return; }
            attempt();
          }).catch(function () { if (!finished) attempt(); });
        } catch (e) { attempt(); }
      } else {
        var url = '';
        if (deg === 0) url = state.lastFrame || '';
        else { var rc = drawRotatedFrame(video, deg); if (rc) { try { url = rc.toDataURL('image/jpeg', 0.86); } catch (eU) { url = ''; } } }
        if (!url) { attempt(); return; }
        try {
          mk(url, timeoutMs).then(function (list) {
            if (finished) return;
            var raw = _firstValidCode(list);
            if (raw) { accept(raw); return; }
            attempt();
          }, function () { if (!finished) attempt(); });
        } catch (e2) { attempt(); }
      }
    }
    attempt();
  }
  /* ---------------- 🔎 v1.0.217 — 앞면 키워드 역검색(0원 내장팩) + 앞면 지문 기억 ---------------- */
  var _reverseKey = '', _reverseBusy = false;
  function hideReverseBox() { var el = document.getElementById('liveScanReverseBox'); if (el) { el.style.display = 'none'; el.innerHTML = ''; } }
  function hideFpHint() { var el = document.getElementById('liveScanFpHint'); if (el) { el.style.display = 'none'; el.textContent = ''; } }
  function cameraFp(frame) {
    try { var BM = window.WooriBarcodeMemory; if (!BM || !frame || typeof BM.fromDataUrl !== 'function') return Promise.resolve(''); return Promise.resolve(BM.fromDataUrl(frame)); } catch (e) { return Promise.resolve(''); }
  }
  function captureFingerprint(frame) { return cameraFp(frame); }
  /* 🧬 v1.0.218 — 앞면 벡터 지문(1024차원 · MobileNet-V3 Small) + dHash v1 동시 계산 */
  function cameraEmbed(frame) {
    try { var BM = window.WooriBarcodeMemory; if (!BM || !frame || typeof BM.embedFromDataUrl !== 'function') return Promise.resolve(null); return Promise.resolve(BM.embedFromDataUrl(frame)); } catch (e) { return Promise.resolve(null); }
  }
  function captureVisual(frame) {
    var BM = window.WooriBarcodeMemory;
    if (BM && typeof BM.visualPrintFromDataUrl === 'function') {
      try { return Promise.resolve(BM.visualPrintFromDataUrl(frame)).then(function (vp) { return vp || { fp: '', emb: null, embB64: '', embScale: 0 }; }); } catch (e) {}
    }
    return cameraFp(frame).then(function (fp) { return { fp: fp || '', emb: null, embB64: '', embScale: 0 }; });
  }
  function embedFields(vp, info) {
    info = info || {};
    var o = { name: info.name || '', qty: info.qty || '' };
    for (var k in info) if (Object.prototype.hasOwnProperty.call(info, k)) o[k] = info[k];
    o.fp = (vp && vp.fp) || info.fp || '';
    if (vp && vp.embB64) { o.emb = vp.embB64; o.embScale = vp.embScale || 0; }
    return o;
  }
  function applyEmbedHit(hit, force) {
    if (!hit || !hit.name) return;
    state.fpMatch = hit;
    try { offerProductName(hit.name, force ? 1.0 : 0.86, force ? 'manual' : 'fp', state.lastFrame || state.slotFrame || ''); } catch (eOf) {}
    refreshBadges(); try { updateGuide(); } catch (eG) {}
    if (force && hit.code) { try { state.slots.barcode = hit.code; handleBarcode(hit.code); } catch (eB) {} }
    var el = document.getElementById('liveScanFpHint');
    if (el) {
      el.textContent = (force ? '✅ ' : '🧬 ') + '앞면 벡터 지문으로 기억한 상품: ' + hit.name + ' (코사인 ' + (Number(hit.cosine) || 0).toFixed(3) + ') · 바코드 없이도 0원 인식';
      el.style.display = 'block';
    }
  }
  function showEmbCandidate(hit) {
    var el = document.getElementById('liveScanFpHint'); if (!el) return;
    el.innerHTML = '';
    var span = document.createElement('div');
    span.style.cssText = 'line-height:1.4;';
    span.textContent = '🧬 비슷한 앞면 후보: ' + hit.name + ' (코사인 ' + (Number(hit.cosine) || 0).toFixed(3) + ') — 맞으면 1탭으로 채워요';
    el.appendChild(span);
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'liveScanEmbCandidateBtn';
    b.style.cssText = 'margin-top:5px;min-height:34px;border:0;border-radius:9px;background:#2E9E7E;color:#fff;font-size:12px;font-weight:800;padding:4px 10px;cursor:pointer;font-family:inherit;max-width:100%;';
    b.textContent = '✅ ' + hit.name + ' (으)로 채우기';
    b.onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} applyEmbedHit(hit, true); };
    el.appendChild(b);
    el.style.display = 'block';
  }
  function applyReverseCandidate(c) {
    if (!c) return;
    try { if (c.name) offerProductName(c.name, 0.8, 'reverse', state.lastFrame || state.slotFrame || ''); } catch (eOr) {}
    state.fpMatch = c;
    hideReverseBox();
    var el = document.getElementById('liveScanFpHint');
    if (el) {
      el.textContent = '✅ 앞면 글씨로 찾음: ' + c.name + (c.qty || c.spec ? ' · ' + (c.qty || c.spec) : '') + (c.kcal ? ' (' + c.kcal + ' kcal)' : '') + (c.form || c.category ? ' · ' + (c.form || c.category) : '') + (c.storage ? ' · ' + c.storage : '') + (c.code ? ' · 바코드 ' + c.code : '');
      el.style.display = 'block';
    }
    refreshBadges(); updateGuide();
    var h = document.getElementById('liveScanHint'); if (h) h.textContent = '🔎 ' + c.name + ' — 맞으면 그대로 [✅ 완료]를 눌러 주세요.';
    if (c.code) { try { state.slots.barcode = c.code; handleBarcode(c.code); } catch (eB) {} }
  }
  function renderReverseBox(res) {
    var box = document.getElementById('liveScanReverseBox'); if (!box) return;
    var cands = (res && res.candidates) ? res.candidates : [];
    if (!cands.length) { hideReverseBox(); return; }
    var title = res.mode === 'single' ? '🔎 앞면 글씨로 내장팩에서 찾았어요 — 맞으면 1탭' : '🔎 앞면 글씨로 찾은 후보예요 — 1탭으로 골라 주세요';
    box.innerHTML = '';
    var t = document.createElement('div'); t.id = 'liveScanReverseTitle'; t.style.cssText = 'font-size:11.5px;font-weight:900;color:#bfe3ff;margin-bottom:5px;line-height:1.4;word-break:keep-all;'; t.textContent = title; box.appendChild(t);
    cands.slice(0, 4).forEach(function (c, ci) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'ls-rev-chip'; b.id = 'liveScanReverseChip' + ci; b.setAttribute('data-rev-idx', String(ci));
      b.style.cssText = 'display:block;width:100%;text-align:left;margin-top:4px;padding:8px 10px;border-radius:10px;border:1px solid #2f4568;background:#16243a;color:#e2f3ff;font-size:12px;font-weight:800;line-height:1.35;cursor:pointer;font-family:inherit;word-break:keep-all;';
      b.textContent = (c.name || '') + (c.qty || c.spec ? ' · ' + (c.qty || c.spec) : '') + (c.kcal ? ' (' + c.kcal + ' kcal)' : '') + (c.form || c.category ? ' · ' + (c.form || c.category) : '') + (c.storage ? ' · ' + c.storage : '') + (c.code ? ' · ' + String(c.code).slice(-4) : '');
      b.onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} applyReverseCandidate(c); };
      box.appendChild(b);
    });
    if (res.best && res.mode === 'single') {
      var hint = document.createElement('div'); hint.id = 'liveScanReverseBest'; hint.style.cssText = 'font-size:10.5px;color:#86efac;font-weight:800;margin-top:4px;line-height:1.4;';
      hint.textContent = '✅ 확실 후보: ' + res.best.name + (res.best.qty ? ' · ' + res.best.qty : '') + (res.best.kcal ? ' (' + res.best.kcal + ' kcal)' : '');
      box.appendChild(hint);
    }
    box.style.display = 'block';
    state.lastReverse = res;
  }
  /** 앞면 OCR/말 글씨로 0원 내장팩 역검색 — 1등 확실하면 표시, 2개 이상이면 1초 선택 칩 */
  function runReverseSearch(text, opts) {
    var BR = window.WooriBarcodeRules; if (!BR || typeof BR.reverseSearch !== 'function') return Promise.resolve(null);
    var q = String(text || '').replace(/\s+/g, ' ').trim(); if (q.replace(/\s/g, '').length < 2) return Promise.resolve(null);
    opts = opts || {};
    if (!opts.force) {
      if (q === _reverseKey && (state.lastReverse || _reverseBusy)) return Promise.resolve(state.lastReverse);
      if (_reverseBusy) return Promise.resolve(state.lastReverse);
    }
    _reverseKey = q; _reverseBusy = true;
    return Promise.resolve(BR.reverseSearch(q, { limit: 5, maxChunks: Number(opts.maxChunks) || 3 })).then(function (res) {
      _reverseBusy = false;
      if (state.closed && !opts.force) return res;
      state.lastReverse = res;
      try { renderReverseBox(res); } catch (eR) {}
      return res;
    }).catch(function () { _reverseBusy = false; return null; });
  }
  /** 바코드 확정 시 바코드 ↔ 확정 상품명 ↔ 앞면 초경량 지문(3종 세트) 영구 저장 */
  function rememberBarcodeMemory(r, raw) {
    try {
      var BM = window.WooriBarcodeMemory, BR = window.WooriBarcodeRules;
      if (!BM || !BR || !r || !r.ok || !r.item || !r.item.name) return;
      var code = String((r.info && r.info.code) || raw || '').replace(/[^0-9]/g, '');
      if (!code) return;
      if (r.confidence !== 'confirmed' && r.badge !== '확실 ✓') return;   // 확정된 상품명만 기억
      var frame = state.nameFrame || state.lastFrame || state.barcodeFrame || '';
      captureVisual(frame).then(function (vp) {
        var info = embedFields(vp, { name: r.item.name, brand: r.item.brand || '', qty: r.item.qty || r.item.spec || '', kcal: r.item.kcal || 0, category: r.item.category || '', form: r.item.form || r.item.category || '', storage: r.item.storage || '', zone: r.item.zone || '' });
        try { BM.rememberTriple(code, info); } catch (eR) {}
        if (info.fp) { state.lastFp = { code: code, fp: info.fp, name: r.item.name }; }
      });
    } catch (e) {}
  }
  /** 바코드 없이 앞면 프레임이 선명할 때 — 🧬 벡터 지문(1024차원) 우선 + dHash v1 폴백으로 0원 재인식 */
  function maybeFingerprint(frame) {
    var BM = window.WooriBarcodeMemory; if (!BM || !frame || state.barcode) return;
    var now = Date.now(); if (now - (state.lastFpAt || 0) < 2600) return;
    state.lastFpAt = now;
    var dhashFallback = function () {
      cameraFp(frame).then(function (fp) {
        if (!fp || state.closed) return;
        var hit = null; try { hit = BM.lookupFingerprint(fp); } catch (e) {}
        if (!hit || !hit.name) return;
        state.fpMatch = hit;
        var el = document.getElementById('liveScanFpHint');
        if (el) { el.textContent = '🖼️ 앞면 지문(dHash v1)으로 기억한 상품: ' + hit.name + ' · 바코드 없이도 0원 인식'; el.style.display = 'block'; }
        try { offerProductName(hit.name, 0.7, 'fp', frame); } catch (eOd) {}
        refreshBadges();
      });
    };
    cameraEmbed(frame).then(function (vec) {
      if (state.closed) return;
      if (vec && typeof BM.lookupEmbedding === 'function') {
        var hit = null; try { hit = BM.lookupEmbedding(vec); } catch (eE) {}
        if (hit && hit.name) {
          if (hit.tier === 'match') { applyEmbedHit(hit, false); return; }
          if (hit.tier === 'candidate') { state.fpMatch = hit; showEmbCandidate(hit); return; }
        }
      }
      dhashFallback();
    }).catch(function () { dhashFallback(); });
  }
  function handleBarcode(raw) {
    var BR = window.WooriBarcodeRules; if (!BR || !raw) return;
    raw = String(raw).trim();
    var info = BR.classify(raw);
    if (info.kind === 'ignore') return;                               // 쿠팡 내부 S… 무시
    if (info.kind === 'retail' && info.valid === false) { setPreview('🏷️ ' + raw + ' · 체크디지트 불일치 — 다시 비춰 주세요'); return; }
    if (state.barcode && state.barcode.raw === raw) return;
    state.barcode = { raw: raw, info: info };
    state.slots.barcode = info.code || raw;
    state.barcodeFrame = state.lastFrame || state.slotFrame || '';
    hideReverseBox(); hideFpHint();
    // 🪜 v2.0.1 — 바코드 확보(띠~) → 2단계 안내로 전환(자동 닫힘·강제 점프 없음). OCR 은 계속 화면 전체를 읽는다
    state.noBarcode = false;
    try { noteRecognition('barcode'); } catch (eNrB) {}
    enterStage2('barcode');
    if (state.noBarcodeTimer) { try { clearTimeout(state.noBarcodeTimer); } catch (eNbT) {} state.noBarcodeTimer = null; }
    refreshBadges();
    // ⚡ v1.0.221 — 바코드 감지 순간 즉시 "띠~" + 25ms 진동 + 초록 테두리
    try { feedbackHit(); } catch (eFb0) {}
    setPreview('🏷️ ' + raw + ' (' + (info.kind === 'store_var' ? ('점내 코드 · PLU ' + info.plu + (info.priceWon ? ' · ' + info.priceWon.toLocaleString('ko-KR') + '원' : '')) : info.kind) + ') 확인…');
    if (info.kind === 'store_var') { var sv = BR.storeVarGet(info.code, ''); setPreview(sv ? ('🏷️ ' + raw + ' → ' + sv.name) : ('🏷️ ' + raw + ' · 점내 가변 코드(가격 ' + (info.priceWon || info.weightG || '') + (info.priceWon ? '원' : 'g') + ') — 매장에서만 쓰는 코드예요')); return; }
    BR.resolveCode(raw, { store: (state.bestSt && state.bestSt.name) || '', labelText: state.merged.join('\n') }).then(function (r) {
      if (state.closed) return;
      state.barcodeItem = r;
      // 🏷️ v2.0.3 — 바코드 공식 DB 일치가 최우선: 이전 OCR 이름이 있어도 공식 상품명으로 자동 갱신
      if (r && r.ok && r.item && r.item.name) { try { offerProductName(r.item.name, 0.95, 'barcode', state.barcodeFrame || state.lastFrame || ''); } catch (eOb) {} }
      refreshBadges();
      try { renderBarcodeInfo(r, raw); } catch (eBi) {}
      try { if (r.ok) rememberBarcodeMemory(r, raw); } catch (eMem) {}
      if (r.ok) setPreview('🏷️ [' + (r.badge || '확실 ✓') + '] ' + (r.info && r.info.code || raw) + ' → ' + r.item.name + (r.item.brand ? ' · ' + r.item.brand : '') + (r.source ? ' (' + r.source + ')' : ''));
      else setPreview('🏷️ [' + (r.badge || '미등록') + '] ' + raw + ' · ' + (r.summaryLine || '처음 보는 코드예요 — 앞면을 비추거나 직접 등록하면 다음부터 바로 알아봐요'));
      // 🔒 v2.0.1 — 확실한 바코드 히트 → 바코드 감지만 잠금(중복 방지). OCR 루프는 상품명·소비기한을 계속 읽는다 (자동 종료 없음)
      if (r.ok) {
        state.locked = true; state.bcLocked = true;
        if (r.confidence === 'confirmed') { try { feedbackHit(); } catch (eFb1) {} }
        updateGuide();
        // 🧾 v2.0.5 — 영수증 연속 스캔 중이면 찍힌 바코드·상품명을 영수증 품목과 매칭·체크
        try { if (state.continue && r.item && r.item.name) matchContinueBarcode((r.info && r.info.code) || String(raw).replace(/[^0-9A-Za-z]/g, ''), r.item.name); } catch (eCmt) {}
      }
    });
  }
  /** 재조회(등록 직후) — 같은 raw 여도 다시 해석 */
  function handleBarcode2(raw) {
    state.barcode = null; state.bcBusy = false;
    handleBarcode(raw);
  }

  /** 🏷️ 바코드 결과 카드 — 3단 배지(확실 ✓·확인 필요·미등록) · 읽힌 단서 · 교차검증 · 가격 비교 · 1탭 검색 버튼 */
  function renderBarcodeInfo(r, raw) {
    try {
      var prev = document.getElementById('liveScanPreview');
      if (!prev || !prev.parentNode) return;
      var box = document.getElementById('liveScanBcInfo');
      if (!box) {
        box = document.createElement('div'); box.id = 'liveScanBcInfo';
        box.style.cssText = 'width:100%;font-size:12px;line-height:1.5;background:#101a2f;border:1px solid #22314d;border-radius:10px;padding:8px 10px;color:#dbeafe;display:flex;flex-direction:column;gap:6px;box-sizing:border-box;';
        var hostInfo = document.getElementById('liveScanInfo');
        if (hostInfo) hostInfo.appendChild(box);
        else prev.parentNode.insertBefore(box, prev.nextSibling);
      }
      box.innerHTML = '';
      var conf = (r && r.confidence) || 'none';
      var col = conf === 'confirmed' ? '#86efac' : (conf === 'check' ? '#fcd34d' : '#fca5a5');
      var head = document.createElement('div');
      head.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center;';
      var badge = document.createElement('b'); badge.style.color = col; badge.textContent = '🏷️ ' + ((r && r.badge) || '미등록');
      head.appendChild(badge);
      var nm = document.createElement('span');
      nm.textContent = (r && r.ok && r.item && (r.item.name + (r.item.brand ? ' · ' + r.item.brand : '') + (r.item.qty || r.item.spec ? ' · ' + (r.item.qty || r.item.spec) : ''))) || ('아직 모르는 번호예요 · ' + String(raw || ''));
      head.appendChild(nm); box.appendChild(head);
      var clues = (r && r.clues) || {};
      var cl = [clues.qty, clues.kcal ? clues.kcal + 'kcal' : '', clues.maker].filter(Boolean);
      if (cl.length) { var cEl = document.createElement('div'); cEl.textContent = '📝 읽힌 단서: ' + cl.join(' · '); box.appendChild(cEl); }
      if (r && r.crossCheck && r.crossCheck.checked) { var xEl = document.createElement('div'); xEl.textContent = '🔀 교차검증: ' + (r.crossCheck.notes.length ? r.crossCheck.notes.join(' · ') : '옆 글씨와 다른 부분이 있어요 — 확인 필요'); box.appendChild(xEl); }
      // 💰 v1.0.217 #43971/#43978 — 가격 비교는 내 구매 이력 기준 1순위만 깔끔하게 ("저번(MM/DD)엔 ○○원 → 오늘 ○○원")
      if (r && r.priceCompare && r.priceCompare.line) { var pEl = document.createElement('div'); pEl.id = 'liveScanPriceCompare'; pEl.textContent = '💰 ' + r.priceCompare.line; box.appendChild(pEl); }
      try {
        if (r && r.ok && r.item && r.confidence === 'confirmed') {
          var memN = document.createElement('div'); memN.id = 'liveScanMemoryNote';
          memN.textContent = '🧠 기억해 둘게요: 바코드 ↔ ' + r.item.name + ' ↔ 앞면 지문 — 다음엔 앞면만 비춰도 0원 인식';
          box.appendChild(memN);
        }
        if (r && r.priceCompare && Number(r.priceCompare.diffPrev) > 0 && r.ok && r.item && r.item.name) {
          var nmP = r.item.name;
          var cpA = document.createElement('a'); cpA.id = 'liveScanPriceRiseCoupang';
          cpA.href = 'https://www.coupang.com/np/search?q=' + encodeURIComponent(nmP) + '&sorter=salePriceAsc&lptag=AF9461572';
          cpA.target = '_blank'; cpA.rel = 'sponsored noopener noreferrer';
          cpA.textContent = '🛒 저번보다 비쌌어요 — 쿠팡에서 더 싸게 찾기';
          cpA.style.cssText = 'display:flex;align-items:center;justify-content:center;height:36px;border-radius:10px;background:#1e3a5f;color:#dbeafe;text-decoration:none;font-weight:800;';
          box.appendChild(cpA);
        }
      } catch (ePrRef) {}
      if (r && !r.ok) {
        var ask = document.createElement('div');
        ask.textContent = '📷 ' + (r.reason === 'offline_miss' ? '앞면(상품명·용량)을 비춰 주세요.' : '미등록 번호예요 — 앞면을 비추거나 아래에서 번호로 찾아 보세요. 모르면 억지로 추측하지 않아요.');
        box.appendChild(ask);
        // 🧹 v1.0.215 #43168 — 이미 읽은 앞면/영문 단서를 살리고, 이름을 1회 고쳐 등록하면 pjs_my_barcodes 에 영구 저장
        var frontName = '';
        try { frontName = String(state.slots.name || '').trim(); var psB = PS(); if (frontName && psB && psB.stripLeadJunk) frontName = psB.stripLeadJunk(frontName); } catch (eFn) {}
        if (frontName) {
          var fEl = document.createElement('div');
          fEl.id = 'liveScanBcFrontName';
          fEl.style.cssText = 'color:#a7f3d0;font-weight:800;';
          fEl.textContent = '📝 앞면에서 읽은 이름: ' + frontName;
          box.appendChild(fEl);
          var regB = document.createElement('button');
          regB.type = 'button'; regB.id = 'liveScanBcRegister';
          regB.textContent = '💾 이 이름으로 번호 등록 (다음부터 바로 인식)';
          regB.style.cssText = 'display:flex;align-items:center;justify-content:center;min-height:36px;border:0;border-radius:10px;background:#2E9E7E;color:#fff;font-size:12.5px;font-weight:800;cursor:pointer;padding:4px 8px;';
          regB.onclick = function (ev) {
            try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {}
            try {
              var BRr = window.WooriBarcodeRules, BMr = window.WooriBarcodeMemory;
              var frR = state.nameFrame || state.lastFrame || state.slotFrame || '';
              captureVisual(frR).then(function (vpR) {
                try {
                  if (BMr && BMr.noteNewBarcode) BMr.noteNewBarcode(raw, embedFields(vpR, { name: frontName }));
                  else if (BRr && BRr.registerManual) BRr.registerManual(raw, { name: frontName });
                } catch (eR0) {}
                handleBarcode2(raw);
              });
            } catch (e1) {}
          };
          box.appendChild(regB);
        }
        (r.searchLinks || []).forEach(function (lk) {
          var a = document.createElement('a');
          a.href = lk.url; a.target = '_blank'; a.rel = 'noopener';
          a.textContent = lk.label;
          a.style.cssText = 'display:flex;align-items:center;justify-content:center;height:36px;border-radius:10px;background:#1e3a5f;color:#dbeafe;text-decoration:none;font-weight:800;';
          box.appendChild(a);
        });
      }
    } catch (e) {}
  }
  function refreshBadges() { var b = document.getElementById('liveScanBadges'); if (b) b.innerHTML = badgesHtml(state.lastSt || state.bestSt || {}); refreshSourceBadge(); }
  function setPreview(txt) { var el = document.getElementById('liveScanPreview'); if (el) el.textContent = '🔎 ' + String(txt || '').slice(0, 120); }

  /* ---------------- 👁️ v1.0.216 — 0원 오프라인 눈(ML Kit Image Labeling) 보조 힌트 ----------------
   * · OCR 글씨가 약하거나(현재 프레임 글자 < 6자) 아직 상품명 슬롯이 비어 있을 때만 1줄 배지로 띄운다.
   * · 상품명이 확정되면(OCR·바코드·음성) 배지를 숨긴다. 슬롯·바코드·수량·기한은 절대 건드리지 않는다.
   * · 브라우저/웹(PWA)에서는 recognize 가 조용히 skipped를 돌려주고 아무것도 표시하지 않는다(예외 0). */
  function VE() { return window.WooriVisualEye || null; }
  function refreshEyeBadge() {
    var el = document.getElementById('liveScanEyeBadge'); if (!el) return '';
    var ve = VE();
    if (!ve || !state.eyeSummary || !state.eyeSummary.line || slotFlags().hasName) {
      el.style.display = 'none'; el.textContent = ''; return '';
    }
    el.textContent = state.eyeSummary.line; el.style.display = 'block';
    return state.eyeSummary.line;
  }
  /** 눈 라벨 결과를 배지에 반영 (테스트·스크린샷에서도 같은 경로) */
  function applyEye(res) {
    var ve = VE(); if (!ve || !res) return null;
    if (!res.ok || !Array.isArray(res.labels) || !res.labels.length) return null;
    var sum = null; try { sum = ve.summarize(res); } catch (eS) { sum = null; }
    if (!sum || !sum.line) { state.eye = res; state.eyeSummary = null; refreshEyeBadge(); return null; }
    state.eye = res; state.eyeSummary = sum; state.eyeAt = Date.now();
    try { if (res.mode === 'custom' && ve.setCustomActive) ve.setCustomActive(true); } catch (eC) {}
    refreshEyeBadge();
    return sum;
  }
  /** 프레임 1장을 눈으로 — OCR 이 약하거나 이름 슬롯이 빈 동안에만, 2.4초 간격으로 조용히 시도 */
  function maybeEye(frame, text, st) {
    var ve = VE(); if (!ve || typeof ve.recognize !== 'function') return;
    if (state.closed || state.eyeBusy || !frame) return;
    if (st && st.strongReceipt) return;
    if (!canAcceptName()) return;                               // 🛡️ v2.0.10 (#29) — 바코드(또는 [바코드 없어요]) 전에는 AI 눈 힌트도 띄우지 않는다
    var f = slotFlags();
    if (f.hasName) return;                                     // 상품명이 이미 확정(바코드·음성·OCR) → 눈 힌트는 필요 없다
    var now = Date.now();
    if (state.eye && (now - (state.eyeAt || 0)) < 2400) return;
    state.eyeBusy = true; state.eyeAt = now;
    Promise.resolve(ve.recognize(frame, { maxResults: 5 }, 3000)).then(function (res) {
      state.eyeBusy = false; if (state.closed) return;
      if (!res || !res.ok || !Array.isArray(res.labels) || !res.labels.length) return;
      applyEye(res);
    }).catch(function () { state.eyeBusy = false; });
  }

  function feedFrameToAi(dataUrl, mode, pending) {
    // 📹 v1.0.219 — 통합 카메라 → AI 모달: 기존 첨부 비우고 새 프레임으로 교체 + 자동 이어읽기 플래그
    try {
      window.__pjsLiveScanReplaceImages = true;
      if (pending) window.__pjsPendingAutoRun = pending;
      var inpV = document.getElementById('liveScanVoiceInput');
      var vt = String(state.voiceText || (inpV && inpV.value) || '').trim();
      window.__pjsPendingLiveNote = vt;
    } catch (eF0) {}
    var blob = dataUrlToBlob(dataUrl);
    var file = new File([blob], 'live-scan-' + (mode || 'receipt') + '-' + Date.now() + '.jpg', { type: 'image/jpeg' });
    var fi = document.getElementById('aiFileInput');
    if (fi) {
      try {
        var dt = new DataTransfer(); dt.items.add(file); fi.files = dt.files;
        fi.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      } catch (e) {}
    }
    // 폴백 — AI 모달 입력칸이 없으면 WooriAssistant.openWithFile 로 바로 연다
    try { if (window.WooriAssistant && typeof window.WooriAssistant.openWithFile === 'function') { window.WooriAssistant.openWithFile(file); return true; } } catch (e2) {}
    return false;
  }
  /** 지금까지 모은 슬롯을 AI 모달용 힌트로 — 완료·AI 분석 버튼이 같이 쓴다 */
  function currentScanHint(mode, stF) {
    var slotsOut = { expiry: state.slots.expiry || '', name: state.slots.name || '', pao: state.slots.pao || 0, barcode: state.slots.barcode || (state.barcode ? ((state.barcode.info && state.barcode.info.code) || state.barcode.raw) : '') };
    stF = stF || state.lastSt || state.bestSt || {};
    if (mode === 'product' || mode === 'continue') return { name: slotsOut.name || (stF.name || ''), date: slotsOut.expiry, pao: slotsOut.pao, barcode: slotsOut.barcode, barcodeItem: state.barcodeItem || null, slots: slotsOut, productOnly: true, mergedText: state.merged.join('\n'), qty: state.qty || 0, voice: state.voice || null, mergedCard: state.mergedCard || null, voicePriority: !!(state.mergedCard && state.mergedCard.voiceUsed), eyeHint: (state.eyeSummary && state.eyeSummary.line) || '', nameSource: state.nameSource || '', zoneChoice: state.zoneChoice || '', receiptAsk: state.receiptAsk || '' };
    return { receiptOnly: true, mergedText: state.merged.join('\n'), barcode: slotsOut.barcode, barcodeItem: state.barcodeItem || null };
  }
  function dataUrlToBlob(dataUrl) {
    var parts = String(dataUrl).split(','), bstr = atob(parts[1] || ''), mime = /:(.*?);/.exec(parts[0]) ? /:(.*?);/.exec(parts[0])[1] : 'image/jpeg';
    var ab = new ArrayBuffer(bstr.length), u8 = new Uint8Array(ab);
    for (var i = 0; i < bstr.length; i++) u8[i] = bstr.charCodeAt(i);
    return new Blob([ab], { type: mime });
  }
  function grabFrame(video, maxW) {
    var vw = video.videoWidth || 720, vh = video.videoHeight || 960; if (!vw || !vh) return '';
    var sc = Math.min(1, (maxW || 900) / Math.max(vw, vh)); var cw = Math.max(1, Math.round(vw * sc)), ch = Math.max(1, Math.round(vh * sc));
    var c = document.getElementById('liveScanCanvas'); if (!c) return '';
    c.width = cw; c.height = ch; var ctx = c.getContext('2d');
    // 🔍 v2.0.10 (#9) — 소비기한 2배 확대: 화면 가운데 절반을 잘라 같은 크기로 그려 OCR도 2배로 읽는다
    if (state.zoom2x) { var sx = vw * 0.25, sy = vh * 0.25; ctx.drawImage(video, sx, sy, vw * 0.5, vh * 0.5, 0, 0, cw, ch); }
    else ctx.drawImage(video, 0, 0, cw, ch);
    return c.toDataURL('image/jpeg', 0.86);
  }
  function ocrFrame(dataUrl) {
    if (!window.WooriFreeOCR) return Promise.resolve({ text: '', blocks: [] });
    var call = (typeof WooriFreeOCR.recognize === 'function') ? WooriFreeOCR.recognize(dataUrl, null, 'gray') : Promise.resolve(null);
    return Promise.resolve(call).then(function (o) { return { text: String((o && o.text) || ''), blocks: (o && Array.isArray(o.blocks)) ? o.blocks : [] }; }).catch(function () { return { text: '', blocks: [] }; });
  }
  /** v1.0.212 — 상품 센스: 이 프레임의 블록·면 판별로 상품명 슬롯을 갱신 (바닥·뒷면이면 이름 생성 금지) */
  function senseFrame(blocks, text, frame) {
    var ps = PS(); if (!ps) return null;
    var an = null;
    try { an = ps.analyze(blocks || [], text || '', { barcodeItem: state.barcodeItem || null }); } catch (e) { return null; }
    if (!an) return null;
    state.side = an.side || state.side;
    if (blocks && blocks.length) state.blocks = blocks;
    // v2.0.3 — 오인식 원천 차단: '앞면 추정'(면 신뢰도 0.4) 같은 약한 근거만으로는 상품명을 채우지 않는다.
    //   큰 글씨 근거(면 신뢰도 ≥ 0.55 또는 프레임 높이의 4.5% 이상 글자) + 신뢰도 ≥ 0.58 일 때만 후보로 올린다(영구 고정 아님 · 더 높은 신뢰도가 오면 교체).
    if (an.side === 'front' && an.name && an.confidence >= 0.58 && !(state.voice && state.voice.name) && canAcceptName()) {
      var strongSide = (an.sideConfidence || 0) >= 0.55 || maxBlockHeightFrac(blocks) >= 0.045;
      if (strongSide) offerProductName(an.name, an.confidence, 'ocr', frame);
    }
    return an;
  }
  function mergeText(t) {
    var lines = String(t || '').split(/\n+/).map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(function (x) { return x.length >= 2; });
    lines.forEach(function (ln) { var k = ln.replace(/[^가-힣A-Za-z0-9]/g, ''); if (k.length >= 2 && !state.mergedSet[k]) { state.mergedSet[k] = 1; state.merged.push(ln); } });
  }
  function applyStatus(st, frame, promptHint) {
    var b = document.getElementById('liveScanBadges'); if (b) b.innerHTML = badgesHtml(st);
    refreshSourceBadge();
    var h = document.getElementById('liveScanHint'); if (h && promptHint && !state.voiceUiOpen) h.textContent = promptHint;
    if (st && st.score >= state.bestSt.score) { state.bestSt = st; state.bestFrame = frame; }
    if (st) state.lastSt = st;
  }
  function slotFlags() {
    var bName = (state.barcodeItem && state.barcodeItem.ok && state.barcodeItem.item && state.barcodeItem.item.name) ? state.barcodeItem.item.name : '';
    if (bName && isBadName(bName)) bName = '';
    var slotName = state.slots.name || '';
    var slotNameOk = !!(slotName && !isBadName(slotName));
    // ⚠️ v2.0.12.1 (#43) — 외계어·비상품명은 상품명으로 세지 않는다(초록 체크 금지 · 바코드 공식 이름이 있으면 그것만 인정)
    var badName = !!(slotName && !slotNameOk && !bName);
    return { hasBc: !!state.slots.barcode, bName: bName, hasName: !!(slotNameOk || bName), hasExp: !!state.slots.expiry, badName: badName, rawName: slotName };
  }
  function hintForSlots(st) {
    st = st || {};
    var f = slotFlags(), hint = '';
    if (st.strongReceipt) return '🧾 영수증 구조를 잡았어요 — 가장 선명한 프레임을 자동으로 분석할게요!';
    if (st.receipt && !f.hasName && !f.hasExp && !f.hasBc) return '🧾 영수증 같은 글자가 보여요 — 합계·승인 줄까지 비춰 주세요.';
    if (f.badName && state.scanMode !== 'receipt' && state.scanMode !== 'doc') return '상품명이 어색해요! 🎙️ 말로 채워 주세요 🐾';
    // 🛡️ v2.0.10 (#11·#29) — ① 바코드(뒷면) → ② 소비기한 → ③ 제품 앞면(제품명)
    if (state.scanMode !== 'receipt' && state.scanMode !== 'doc' && state.stage === 1) return '① 뒷면 바코드 먼저 보여 주세요 🐾 — 바코드가 없으면 [바코드 없어요].';
    if (state.scanMode !== 'receipt' && state.scanMode !== 'doc' && state.stage === 2) return f.hasExp ? '✅ 소비기한 ' + fmtExpDots(state.slots.expiry) + ' 확인! 이제 제품 앞면을 비춰 주세요.' : '② 이제 소비기한을 보여 주세요 📅 — 날짜가 잘 읽히게 가까이.';
    if (f.hasExp && f.hasName) return '✅ ' + (f.hasName ? '상품명' : '') + (f.hasBc ? ' + 바코드' : '') + ' + 소비기한 모두 확인! 더 비출 게 없으면 [✅ 완료]를 눌러 주세요.';
    if (f.hasExp && !f.hasName) return '✅ 소비기한 ' + fmtExpDots(state.slots.expiry) + ' 확인! ③ 제품 앞면(상품명)을 비춰 주세요.';
    if (f.hasName && !f.hasExp) return '✅ 상품명 ' + (state.slots.name || f.bName) + ' 확인! 소비기한을 못 찾았으면 [✅ 완료]를 눌러 주세요.';
    if (f.hasBc && !f.hasExp) return '✅ 바코드 확인! ② 소비기한을 비춰 주세요.';
    return '① 뒷면 바코드 먼저 보여 주세요 🐾 — 바코드가 없으면 [바코드 없어요].';
  }
  function tick() {
    if (state.closed || state.busy || state.paused) return;   // v2.0.1: 바코드 확보(locked) 후에도 OCR 은 계속 읽는다
    var v = document.getElementById('liveScanVideo'); if (!v || !v.videoWidth) return;
    var nowT = Date.now();
    if (state.lowBattery && nowT - (state.lastOcrAt || 0) < 1200) return;   // 저전력: OCR 간격 더 늘림
    var frame = grabFrame(v); if (!frame) return;
    // ⚡ v1.0.221 — 같은 화면(해시 동일)이면 2.5초간 OCR 생략 (배터리·발열 절약)
    var sig = frameSignature(frame);
    if (sig && sig === state.lastSig && nowT - (state.lastOcrAt || 0) < 2500) return;
    state.lastSig = sig; state.lastOcrAt = nowT;
    state.lastFrame = frame; state.busy = true; state.tickCount++;
    // 🏷️ 매 프레임 바코드 확인 (BarcodeDetector · ML Kit · 0원) — 바코드 확보 후에는 감지만 멈춤
    if (!state.locked) { try { detectBarcodeFromVideo(v); } catch (eBc) {} }
    // ⚡ v1.0.221 — 흔들림(블러) 사전 차단 + 🎨 v2.0.11 (#33) 선명도·밝기 기록(흐림/어두움 즉시 톡! 멘트)
    try {
      var cnv = document.getElementById('liveScanCanvas');
      var sharp = computeSharpness(cnv);
      var fsT = computeFrameStats(cnv);
      if (fsT) { state.lastSharp = fsT.sharp; state.lastLuma = fsT.luma; state.lastStatsAt = Date.now(); } else if (sharp != null) { state.lastSharp = sharp; state.lastStatsAt = Date.now(); }
      if (!window.__pjsScanNoBlur && sharp != null && sharp < BLUR_MIN) { state.busy = false; state.blurSkips++; var hb = document.getElementById('liveScanHint'); if (hb && !state.lowBattery && !state.voiceUiOpen) hb.textContent = '📷 화면이 흔들려요 — 폰을 잠시 고정해 주세요'; try { updateScanTip(); } catch (eTipB) {} return; }
      try { updateScanTip(); } catch (eTipA) {}
    } catch (eSh) {}
    ocrFrame(frame).then(function (ocrOut) {
      state.busy = false; if (state.closed) return;
      var text = typeof ocrOut === 'string' ? ocrOut : (ocrOut && ocrOut.text) || '';
      var blocks = (ocrOut && ocrOut.blocks) || [];
      mergeText(text);
      var st = detectText(state.merged.join('\n'));
      if (st.score > state.bestSt.score) { state.bestSt = st; state.bestFrame = frame; }
      state.lastSt = st;
      // 🎨 v2.0.11 (#33) — 이번 프레임에서 뭔가 읽혔으면 "안 읽히면 화면을 톡!" 멘트 즉시 숨김
      try { var recogT = !!(st.date || st.strongReceipt || st.pao || (st.name && st.name.length >= 2 && !isNoiseLine(st.name) && !isGarbageName(st.name) && canAcceptName())); if (recogT) noteRecognition('ocr'); } catch (eRcT) {}
      // 🧠 v1.0.212 — 상품 센스(면 판별·글자 크기/위치 가중치)로 상품명 슬롯 갱신
      var an = null; if (!st.strongReceipt) { try { an = senseFrame(blocks, text, frame); } catch (eAn) {} }
      // 🧩 v1.0.210 — 슬롯 누적: 소비기한·상품명·바코드를 프레임이 바뀌어도 계속 기억한다
      if (st.date && !state.slots.expiry) { state.slots.expiry = st.date; state.expiryFrame = frame; state.lastMeaningfulAt = Date.now(); try { if (state.continue) assignContinueExpiry(state.slots.expiry); } catch (eAe) {} }
      if (st.pao && !state.slots.pao) state.slots.pao = st.pao;
      // 센스가 없거나(구형 호출) 앞면 이름을 못 만든 경우에만 기존 줄 휴리스틱으로 보완 — 단 뒷면·바닥이면 금지
      // 🛡️ v2.0.10 (#11·#29) — 바코드가 먼저 찍히거나 [바코드 없어요]를 누르기 전에는 OCR로 상품명을 자동 확정하지 않는다
      if (st.name && st.name.length >= 2 && !isNoiseLine(st.name) && !isGarbageName(st.name) && canAcceptName() && !state.slots.name && (!(state.barcodeItem && state.barcodeItem.ok && state.barcodeItem.item && state.barcodeItem.item.name)) && (!an || an.side === 'front' || an.side === 'unknown') && (st.product || st.date || state.slots.expiry || state.slots.barcode)) { state.slots.name = st.name; state.nameScore = 0.6; state.nameSource = 'ocr'; state.nameFrame = frame; state.frontFrame = frame; state.lastMeaningfulAt = Date.now(); }
      if (!state.slotFrame) state.slotFrame = frame;
      // 🔎 1줄 실시간 미리보기 — 방금 읽은 내용
      if (st.preview) setPreview(st.preview);
      var f = slotFlags(), hasBc = f.hasBc, bName = f.bName, hasName = f.hasName, hasExp = f.hasExp;
      // 🪜 v2.0.10 (#11·#29) — 단계 진행: ① 바코드(또는 [바코드 없어요]) → ② 소비기한 → ③ 제품 앞면(제품명)
      //   · 상품명이 보였다고 stage 가 먼저 넘어가지 않는다 — 단계 전환의 문은 바코드(또는 [바코드 없어요]) 하나뿐
      if (state.scanMode !== 'receipt' && state.scanMode !== 'doc' && !st.strongReceipt) {
        if (state.stage === 1 && (hasBc || state.noBarcodeChosen)) enterStage2(state.noBarcodeChosen ? 'skip' : 'barcode');
        if (state.stage === 2 && hasExp) enterStage3('expiry');
        else if (state.stage === 2 && state.stage2At && (Date.now() - state.stage2At > EXPIRY_WAIT_MS)) enterStage3('timeout');
      }
      var hint = hintForSlots(st);
      var b = document.getElementById('liveScanBadges'); if (b) b.innerHTML = badgesHtml(st);
      refreshSourceBadge();
      // 📌 v1.0.212 — 1줄 상황별 촬영 가이드 (화면 안 가리게)
      var gLine = updateGuide();
      if (state.mergedCard) updateVoiceInfo(state.mergedCard);
      refreshEyeBadge();
      maybeEye(frame, text, st);
      // 🔎 v1.0.217 — 바코드 미스캔 시 앞면 글씨로 내장팩 역검색 + 앞면 지문 재인식 (1.6초/2.6초 간격)
      if (!state.barcode && !st.strongReceipt && canAcceptName()) {
        try {
          var nowR = Date.now();
          if (nowR - (state.lastReverseAt || 0) > 1600) {
            var qR = state.slots.name || state.merged.slice(-2).join(' ');
            if (qR && qR.replace(/\s/g, '').length >= 2) { state.lastReverseAt = nowR; runReverseSearch(qR); }
          }
          maybeFingerprint(state.nameFrame || frame);
        } catch (eRv) {}
      }
      var h = document.getElementById('liveScanHint'); if (h && hint && !state.voiceUiOpen) h.textContent = hint;
      // 🪜 v2.0.1 — 자동 타임아웃·강제 점프·자동 닫힘 없음: 다 모여도 사용자가 [✅ 다 찍었어요]를 누를 때만 완료한다.
      //   (바코드 확보 후에도 상품명·소비기한을 여유롭게 비출 시간을 준다)
      if (st.strongReceipt) {
        // 🧾 v2.0.5 — 영수증 패턴 감지 → 영수증 모드 자동 전환 + 별도 서랍 보관 (상품 슬롯과 격리)
        try { handleReceiptAuto(st, frame); } catch (eRm) {}
      } else {
        if (state.scanMode === 'receipt') { state.scanMode = 'auto'; try { setScanMode('auto'); } catch (eRm2) {} }
        // ⛔ v2.0.10 (#29) — 기존 `(hasBc || hasName) → stage=2` 조기 전환 제거 (바코드 전 상품명 '포대' 오인식으로 단계가 넘어가던 버그)
      }
      try { updateScanTip(); } catch (eTipF) {}
    });
  }
  function finishWithFrame(frameOrFlag, modeOverride) {
    // 🖼️ v2.0.10 (#11) — 대표 썸네일 사진 = 마지막 프레임이 아니라 '제품 앞면(상품명이 가장 잘 보이는 프레임)' 우선
    var frame = (typeof frameOrFlag === 'string' && frameOrFlag) ? frameOrFlag : state.frontFrame || (state.slots.name && state.nameFrame) || state.nameFrame || state.bestFrame || state.slotFrame || state.lastFrame || '';
    if (!frame || state.closed) return;
    var stF = state.lastSt || state.bestSt || {};
    var hasReceipt = !!stF.strongReceipt;
    var mode = modeOverride || state.mode || (hasReceipt ? 'receipt' : 'product');
    stopCamera(); state.closed = true;
    // 🧾 v2.0.5 — [✅ 완료]가 마지막 묶음을 finalize 하며 슬롯을 비운 뒤에도 읽어 둔 값(바코드·상품명·소비기한)을 잃지 않는다
    var bundlesOut = (state.bundles || []).slice();
    var lastBundle = (bundlesOut.length && (mode === 'product' || mode === 'continue')) ? bundlesOut[bundlesOut.length - 1] : null;
    var slotsOut = { expiry: state.slots.expiry || '', name: state.slots.name || '', pao: state.slots.pao || 0, barcode: state.slots.barcode || (state.barcode ? ((state.barcode.info && state.barcode.info.code) || state.barcode.raw) : '') };
    if (lastBundle) {
      if (!slotsOut.expiry) slotsOut.expiry = lastBundle.expiry || '';
      if (!slotsOut.name) slotsOut.name = lastBundle.name || '';
      if (!slotsOut.barcode) slotsOut.barcode = lastBundle.barcode || '';
      if (!slotsOut.pao) slotsOut.pao = lastBundle.pao || 0;
    }
    try { window.__pjsLiveScanMergedText = state.merged.join('\n'); window.__pjsLiveScanMode = mode; window.__pjsLiveScanBarcode = state.barcode ? state.barcode.raw : ''; window.__pjsLiveScanBarcodeItem = state.barcodeItem || null; window.__pjsLiveScanAllDoneMsg = state.allDoneMsg || ''; window.__pjsLiveScanVoice = state.voice || null; window.__pjsLiveScanCard = state.mergedCard || null; window.__pjsLiveScanEye = state.eyeSummary ? state.eyeSummary.line : ''; window.__pjsLiveScanBundles = bundlesOut; } catch (eMg) {}
    // 🧺 v1.0.213 — 스캔 결과를 다중 장바구니 세션에 누적(영수증+실물 합치기·통합 확인표용)
    try {
      var MB = window.WooriMultiBasket;
      if (MB) {
        window.__pjsQuickBasket = window.__pjsQuickBasket || MB.newSession();
        var hintForBasket = null;
        if (mode === 'product' || mode === 'continue') hintForBasket = { name: slotsOut.name || (stF.name || ''), expiry: slotsOut.expiry, qty: state.qty || 0, barcode: slotsOut.barcode, barcodeItem: state.barcodeItem || null, slots: slotsOut, productOnly: true, mergedCard: state.mergedCard || null, source: 'scan' };
        else hintForBasket = { receiptOnly: true, receipt: null };
        if (mode === 'product' || mode === 'continue') MB.addFromLiveScan(window.__pjsQuickBasket, hintForBasket);
      }
    } catch (eMb) {}
    // 🚫 제품 프레임은 영수증 파서로 보내지 않는다 — 제품(냉장고·팬트리·화장품) 흐름으로만 전달
    try {
      var hintOut = currentScanHint(mode, stF);
      if (lastBundle) {
        if (!hintOut.name) hintOut.name = slotsOut.name || '';
        if (!hintOut.date && slotsOut.expiry) hintOut.date = slotsOut.expiry;
        if (!hintOut.barcode && slotsOut.barcode) hintOut.barcode = slotsOut.barcode;
        if (!hintOut.barcodeItem && lastBundle.barcodeItem) hintOut.barcodeItem = lastBundle.barcodeItem;
        hintOut.slots = { expiry: slotsOut.expiry, name: slotsOut.name, pao: slotsOut.pao, barcode: slotsOut.barcode };
      }
      hintOut.zoneChoice = state.zoneChoice || '';
      hintOut.receiptAsk = state.receiptAsk || '';
      hintOut.bundles = bundlesOut.map(function (b) { return { name: b.name || '', date: b.expiry || '', barcode: b.barcode || '', pao: b.pao || 0, barcodeItem: b.barcodeItem || null, zoneChoice: b.zoneChoice || '' }; });
      if (mode === 'continue' && state.continue && state.continue.items) {
        hintOut.continueItems = state.continue.items.map(function (it) { return { name: it.matchedName || it.name, receiptName: it.receiptName || it.name, qty: it.qty || 1, price: it.matchedPrice || 0, barcode: it.matchedBarcode || '', expiry: it.expiry || '', checked: !!it.checked, zone: it.zone || '' }; });
      }
      window.__pjsLiveScanHint = hintOut;
    } catch (e0) {}
    if (state.noBarcodeTimer) { try { clearTimeout(state.noBarcodeTimer); } catch (eT) {} state.noBarcodeTimer = null; }
    var ov = document.getElementById('liveScanOverlay'); if (ov) ov.remove();
    // 🔓 v2.0.5 — 완료 경로에서도 스크롤 잠금·감자 메뉴 반드시 해제
    try { unlockBodyScroll(); } catch (eU) {}
    try { if (window.pjsReturnCleanup) window.pjsReturnCleanup(); } catch (eC) {}
    // ✨ v1.0.219 — [✅ 완료]도 같은 3층 파이프라인으로 바로 이어 읽어 미리보기(빈칸은 수정 가능)로 넘어간다
    feedFrameToAi(frame, mode === 'continue' ? 'product' : mode, 'smart');
    try { lsToast(mode === 'product' ? '📹 제품 프레임을 정리하고 있어요' : (mode === 'continue' ? '📹 영수증 품목과 찍힌 상품을 맞추고 있어요' : '📹 실시간 스캔 프레임을 분석 중이에요')); } catch (eT) {}
  }
  /** 📸 찰칵 — 지금 화면을 고화질 스틸 사진(원본 해상도·최대 2400px)으로 찍어 같은 3층 파이프라인으로 보낸다 */
  function captureStill() {
    var v = document.getElementById('liveScanVideo');
    var frame = '';
    try {
      if (v && v.videoWidth && v.videoHeight) {
        var mx = Math.min(1, 2400 / Math.max(v.videoWidth, v.videoHeight));
        var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(v.videoWidth * mx)); c.height = Math.max(1, Math.round(v.videoHeight * mx));
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        frame = c.toDataURL('image/jpeg', 0.95);
      }
    } catch (e0) { frame = ''; }
    if (!frame) frame = (state.slots.name && state.nameFrame) || state.bestFrame || state.slotFrame || state.lastFrame || '';
    if (!frame || state.closed) return false;
    stopCamera(); state.closed = true;
    if (state.noBarcodeTimer) { try { clearTimeout(state.noBarcodeTimer); } catch (eT) {} state.noBarcodeTimer = null; }
    // 찰칵은 라이브 슬롯 없이 고화질 스틸을 3층 파이프라인에 그대로 넣는다 (바코드 → OCR·지문·역검색 → 저신뢰 배너)
    try { window.__pjsLiveScanMode = ''; window.__pjsLiveScanHint = null; window.__pjsLiveScanMergedText = ''; } catch (e1) {}
    var ov = document.getElementById('liveScanOverlay'); if (ov) ov.remove();
    try { unlockBodyScroll(); } catch (eU1) {}
    try { if (window.pjsReturnCleanup) window.pjsReturnCleanup(); } catch (eC1) {}
    feedFrameToAi(frame, 'still', 'smart');
    try { lsToast('📸 찰칵 — 0원으로 바로 읽고 있어요'); } catch (eT) {}
    return true;
  }
  /** 🖼️ 갤러리 — 고른 사진(또는 영상)을 그대로 3층 파이프라인으로 */
  function handleGalleryFile(file) {
    if (!file) return;
    var isVid = /^video\//i.test(String(file.type || ''));
    if (isVid) { analyzeVideoFile(file); return; }
    try {
      var fr = new FileReader();
      fr.onload = function () {
        var dataUrl = String(fr.result || '');
        if (!dataUrl || state.closed) return;
        stopCamera(); state.closed = true;
        if (state.noBarcodeTimer) { try { clearTimeout(state.noBarcodeTimer); } catch (eT) {} state.noBarcodeTimer = null; }
        try { window.__pjsLiveScanMode = ''; window.__pjsLiveScanHint = null; window.__pjsLiveScanMergedText = ''; } catch (e0) {}
        var ov = document.getElementById('liveScanOverlay'); if (ov) ov.remove();
        try { unlockBodyScroll(); } catch (eU2) {}
        try { if (window.pjsReturnCleanup) window.pjsReturnCleanup(); } catch (eC2) {}
        feedFrameToAi(dataUrl, 'gallery', 'smart');
        try { lsToast('🖼️ 갤러리 사진을 0원으로 읽고 있어요'); } catch (eT) {}
      };
      fr.onerror = function () { var h = document.getElementById('liveScanHint'); if (h) h.textContent = '⚠️ 사진을 불러오지 못했어요. 다른 사진을 골라 주세요.'; };
      fr.readAsDataURL(file);
    } catch (e2) {}
  }
  /** ✨ AI로 정확히 분석 — 지금 화면을 스틸로 찍어 검증 근거(바코드 등)와 함께 AI 분석을 바로 부른다 */
  function sendStillToAi() {
    var v = document.getElementById('liveScanVideo');
    var frame = '';
    try {
      if (v && v.videoWidth && v.videoHeight) {
        var mx = Math.min(1, 2000 / Math.max(v.videoWidth, v.videoHeight));
        var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(v.videoWidth * mx)); c.height = Math.max(1, Math.round(v.videoHeight * mx));
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        frame = c.toDataURL('image/jpeg', 0.92);
      }
    } catch (e0) { frame = ''; }
    if (!frame) frame = state.bestFrame || state.slotFrame || state.lastFrame || '';
    if (!frame || state.closed) return false;
    var stS = state.lastSt || state.bestSt || {};
    var mode = (stS.strongReceipt && !state.slots.name && !state.slots.barcode && !state.slots.expiry) ? 'receipt' : 'product';
    stopCamera(); state.closed = true;
    if (state.noBarcodeTimer) { try { clearTimeout(state.noBarcodeTimer); } catch (eT) {} state.noBarcodeTimer = null; }
    try { window.__pjsLiveScanMergedText = state.merged.join('\n'); window.__pjsLiveScanMode = mode; window.__pjsLiveScanHint = currentScanHint(mode, stS); } catch (e1) {}
    var ov = document.getElementById('liveScanOverlay'); if (ov) ov.remove();
    try { unlockBodyScroll(); } catch (eU3) {}
    try { if (window.pjsReturnCleanup) window.pjsReturnCleanup(); } catch (eC3) {}
    feedFrameToAi(frame, mode, 'ai');
    try { lsToast('✨ AI로 정확히 분석하고 있어요'); } catch (eT) {}
    return true;
  }
  /** ✏️ 직접 입력 — 스캔 닫고 읽어 둔 값(바코드·상품명·소비기한·사진)을 보존한 채 알맞은 추가 창을 연다 */
  function openManualFromScan() {
    var snap = { barcode: '', productName: '', expiryDate: '', amount: 0, merchant: '', rawText: state.merged.join('\n'), photoDataUrl: '', targetTab: 'fridge' };
    try {
      var code = state.slots.barcode || (state.barcode ? ((state.barcode.info && state.barcode.info.code) || state.barcode.raw) : '');
      var bName = (state.barcodeItem && state.barcodeItem.ok && state.barcodeItem.item && state.barcodeItem.item.name) || '';
      var nm = state.slots.name || bName || '';
      snap.barcode = String(code || ''); snap.productName = String(nm || ''); snap.expiryDate = state.slots.expiry || '';
      snap.photoDataUrl = (state.nameFrame || state.bestFrame || state.slotFrame || state.lastFrame || '');
      snap.targetTab = (code || nm) ? 'fridge' : 'ledger';
      window.__pjsManualPrep = snap;
    } catch (e) {}
    close();
    try { if (window.WooriAssistant && typeof WooriAssistant.openManualEntry === 'function') { WooriAssistant.openManualEntry(snap); return; } } catch (e0) {}
    try { if (window.WooriAssistant && typeof WooriAssistant.close === 'function') WooriAssistant.close(true); } catch (e1) {}
    try { if (window.WooriManualOpen) window.WooriManualOpen(snap); } catch (e2) {}
  }
  /** 바코드가 2.5초 안에 안 잡히면 막지 않고 Tier 2(앞면 OCR·지문·역검색)로 계속 + [✨ AI로 정확히 분석]·[✏️ 직접 입력]을 띄운다 */
  function showNoBarcodeFallback() {
    if (state.closed) return;
    if (state.barcode) return;
    state.noBarcode = true;
    if (state.stage === 1) enterStage2('auto');    // 2.5초 동안 바코드가 안 잡히면 2단계(앞면·소비기한)로 넘어간다
    var row = document.getElementById('liveScanAiRow');
    if (row) { row.style.display = 'flex'; }
    var h = document.getElementById('liveScanHint');
    if (h) h.textContent = '🔎 바코드가 안 잡혀요 — 앞면 글씨(0원 OCR)로 계속 읽고 있어요.';
    refreshSourceBadge();
  }
  function stopCamera() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    try { if (state.stream) state.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    state.stream = null; state.busy = false;
  }
  /** 전체 화면 닫기 — 안드로이드 뒤로가기(pocket-back)에서도 호출 */
  function close() {
    stopCamera();
    state.closed = true;
    state.continue = null;
    if (state._tipTimer) { try { clearInterval(state._tipTimer); } catch (eTipC) {} state._tipTimer = null; }
    try { hideScanTip(); } catch (eTipH) {}
    if (state.noBarcodeTimer) { try { clearTimeout(state.noBarcodeTimer); } catch (eT) {} state.noBarcodeTimer = null; }
    unlockBodyScroll();
    try { if (state._onResize) { window.removeEventListener('resize', state._onResize); window.removeEventListener('orientationchange', state._onResize); state._onResize = null; } } catch (eR0) {}
    try { var ov = document.getElementById('liveScanOverlay'); if (ov) ov.remove(); } catch (e) {}
    try { if (window.pjsReturnCleanup) window.pjsReturnCleanup(); } catch (eC) {}
  }
  function setPlaceholder(text, show) {
    var ph = document.getElementById('liveScanPlaceholder');
    var tx = document.getElementById('liveScanPlaceholderText');
    if (tx && text) tx.textContent = text;
    if (ph) ph.style.display = show ? 'flex' : 'none';
    var v = document.getElementById('liveScanVideo');
    if (v) v.style.opacity = show ? '0' : '1';
  }
  /* 🧭 v2.0.3 — 시스템 안전 여백(상태바·내비 바) 안에 오버레이를 100% 고정한다 (스크롤 0) */
  function probeEnvInset(side) {
    try {
      var d = document.createElement('div');
      d.style.cssText = 'position:fixed;left:0;visibility:hidden;pointer-events:none;width:1px;' + (side === 'top' ? 'top:0;height:env(safe-area-inset-top,0px);' : 'bottom:0;height:env(safe-area-inset-bottom,0px);');
      document.body.appendChild(d);
      var h = d.getBoundingClientRect().height || 0;
      d.remove();
      return Math.max(0, h);
    } catch (e) { return 0; }
  }
  function isNativeAndroid() {
    try { if (window.Capacitor && typeof window.Capacitor.getPlatform === 'function' && window.Capacitor.getPlatform() === 'android') return true; } catch (e) {}
    try { if (window.__pjsForceNativeAndroid) return true; } catch (e2) {}
    return false;
  }
  /** 하단 내비 바 여유 — Android 네이티브(edge-to-edge WebView)에서 env(safe-area-inset-bottom)이 실제 3버튼 내비 바보다 작게 오는 기기가 있어 최소 54px을 보장 */
  function navPadForEnv() {
    if (!isNativeAndroid()) return 0;
    var envB = probeEnvInset('bottom');
    var forced = Number(window.__pjsNativeNavHeight || 0);
    var need = Math.max(54, forced || 0);
    if (forced > 0) return Math.max(0, Math.ceil(forced));
    return Math.max(0, Math.ceil(need - envB));
  }
  function applyOverlayLayout() {
    var ov = document.getElementById('liveScanOverlay'); if (!ov) return;
    try {
      ov.style.setProperty('--ls-navpad', navPadForEnv() + 'px');
      ov.style.height = '100dvh';
    } catch (e) {}
  }
  function lockBodyScroll() {
    try {
      if (state._prevBodyOverflow === undefined) state._prevBodyOverflow = document.body.style.overflow || '';
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      document.documentElement.style.overscrollBehavior = 'none';
    } catch (e) {}
  }
  function unlockBodyScroll() {
    try {
      if (typeof window.resetScrollLock === 'function') { window.resetScrollLock(); }
      else {
        document.body.style.overflow = state._prevBodyOverflow || '';
        document.documentElement.style.overflow = '';
        document.documentElement.style.overscrollBehavior = '';
      }
      state._prevBodyOverflow = undefined;
    } catch (e) {}
  }
  /* 👁️ v2.0.3 — 방금 실제로 읽힌 값 1줄 미리보기 + 탭 시 수동 수정/초기화(↻) */
  var NAME_SRC_LABEL = { barcode: '바코드 공식', eye: 'AI Hub 눈', fp: '앞면 지문', reverse: '앞면 글씨', ocr: 'OCR', voice: '음성', manual: '직접 수정' };
  /** 👁️ v2.0.12.1 (#43) — 상단 미리보기 칩: 바코드가 있어도 OCR·AI Hub 눈·앞면 지문·음성으로 찾은 상품명을 항상 표시 */
  function updateReadChip() {
    var chip = document.getElementById('liveScanReadChip'), tx = document.getElementById('liveScanReadChipText');
    if (!chip || !tx) return;
    var f = slotFlags();
    if (!f.hasName && !f.hasBc && !f.hasExp) { chip.style.display = 'none'; return; }
    var parts = [];
    var slotOkName = (state.slots.name && !isBadName(state.slots.name)) ? state.slots.name : '';
    var bn = (state.barcodeItem && state.barcodeItem.ok && state.barcodeItem.item && state.barcodeItem.item.name) || slotOkName || '';
    if (state.slots.barcode) {
      parts.push('바코드 ' + state.slots.barcode + (bn ? ' → ' + bn : ''));
    } else if (slotOkName) {
      var lab = NAME_SRC_LABEL[state.nameSource] || '';
      parts.push('상품명 ' + slotOkName + (lab && state.nameSource !== 'ocr' ? ' (' + lab + ')' : ''));
    }
    if (state.slots.expiry) parts.push('소비기한 ' + state.slots.expiry);
    if (!parts.length) { chip.style.display = 'none'; return; }
    tx.textContent = parts.join(' · ');
    chip.style.display = 'flex';
    try { chip.title = '방금 읽은 값이에요 — 탭하면 직접 수정하거나 ↻ 초기화할 수 있어요'; } catch (eT) {}
  }
  function openReadEdit() {
    var edit = document.getElementById('liveScanReadEdit'); if (!edit) return;
    var ni = document.getElementById('liveScanEditName'), ei = document.getElementById('liveScanEditExpiry');
    if (ni) ni.value = state.slots.name || '';
    if (ei) ei.value = state.slots.expiry || '';
    edit.style.display = 'flex';
    var chip = document.getElementById('liveScanReadChip'); if (chip) chip.style.display = 'none';
  }
  function closeReadEdit(refreshChip) {
    var edit = document.getElementById('liveScanReadEdit'); if (edit) edit.style.display = 'none';
    if (refreshChip !== false) updateReadChip();
  }
  function saveReadEdit() {
    var ni = document.getElementById('liveScanEditName'), ei = document.getElementById('liveScanEditExpiry');
    var nm = ni ? String(ni.value || '').trim() : '';
    var ex = ei ? String(ei.value || '').trim() : '';
    if (nm) { state.slots.name = nm; state.nameScore = 1.0; state.nameSource = 'manual'; state.nameFrame = state.nameFrame || state.lastFrame || ''; state.lastMeaningfulAt = Date.now(); if (state.voice) state.voice.name = nm; }
    else if (!state.slots.barcode) { state.slots.name = ''; state.nameScore = 0; state.nameSource = ''; }
    if (ex) { var m = /(20\d{2})[.\-\/]?(\d{1,2})[.\-\/]?(\d{1,2})/.exec(ex); if (m) { state.slots.expiry = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2); state.expiryFrame = state.expiryFrame || state.lastFrame || ''; state.lastMeaningfulAt = Date.now(); try { if (state.continue) assignContinueExpiry(state.slots.expiry); } catch (eAe2) {} } }
    closeReadEdit(false); renderScanChips(); refreshBadges(); updateGuide(); updateReadChip();
  }
  function resetReadValues() {
    state.slots.name = ''; state.nameScore = 0; state.nameSource = ''; state.nameFrame = '';
    state.slots.expiry = ''; state.slots.pao = 0; state.expiryFrame = ''; state.bestSt = { receipt: false, strongReceipt: false, product: false, name: '', date: '', pao: 0, score: -1 }; state.lastSt = null;
    if (state.voice) { state.voice.name = ''; state.voice.expiry = ''; }
    state.mergedCard = null;
    closeReadEdit(false); renderScanChips(); refreshBadges(); updateGuide(); updateReadChip();
  }
  /** 🏷️ v2.0.3 — 상품명 신뢰도 갱신: 절대 영구 고정하지 않고 '바코드 공식 DB > AI Hub 눈 고신뢰 > 더 길고 선명한 OCR' 이면 자동 갱신 */
  function offerProductName(name, score, source, frame) {
    name = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
    if (name.length < 2) return false;
    // 🛡️ v2.0.10 (#11·#29) — 바코드 공식 DB·사용자 직접수정·음성 외에는 바코드 전 자동 확정 금지 + 외계어/일반어 필터
    if (source !== 'barcode' && source !== 'manual' && source !== 'voice') {
      if (!canAcceptName()) return false;
      if (isGarbageName(name)) return false;
    }
    var sc = Number(score) || 0, cur = state.slots.name || '', curScore = Number(state.nameScore) || 0, curSrc = state.nameSource || (cur ? 'ocr' : '');
    if (curSrc === 'manual' && source !== 'barcode' && source !== 'manual') return false;   // 사용자가 직접 고친 이름은 사용자만 바꾼다
    var better = !cur;
    if (!better) {
      if (source === 'barcode') better = curSrc !== 'barcode' || cur !== name;
      else if (curSrc === 'barcode') better = false;
      else if (source === 'eye') better = (curSrc !== 'eye' && sc >= 0.62) || (curSrc === 'eye' && sc > curScore + 0.02);
      else if (curSrc === 'eye') better = sc > curScore + 0.22;
      else if (source === 'voice' || source === 'manual') better = true;
      else better = sc > curScore + 0.03 || (sc >= curScore && name.length > cur.length + 2);
    }
    if (!better) return false;
    state.slots.name = name; state.nameScore = sc; state.nameSource = source; state.nameFrame = frame || state.nameFrame || state.lastFrame || '';
    // 🖼️ v2.0.10 (#11) — 대표 썸네일은 '마지막 프레임'이 아니라 상품명이 가장 잘 보인 '제품 앞면' 프레임
    if (source === 'ocr' || source === 'eye' || source === 'reverse' || source === 'fp') state.frontFrame = frame || state.nameFrame || state.lastFrame || '';
    state.lastMeaningfulAt = Date.now();
    try { noteRecognition(source || 'name'); } catch (eNrN) {}
    try { updateReadChip(); renderScanChips(); updateGuide(); } catch (e) {}
    return true;
  }
  function maxBlockHeightFrac(blocks) {
    try {
      var mx = 0;
      (blocks || []).forEach(function (b) {
        var bb = b && (b.bbox || b.box) || b; if (!bb) return;
        var h = 0;
        if (Array.isArray(bb)) { var a2 = Number(bb[2]) || 0, a3 = Number(bb[3]) || 0; h = (bb.length === 4 && a2 > 1) ? Math.max(0, a3 - (Number(bb[1]) || 0)) : Math.max(0, a3); }
        else h = Number(bb.h != null ? bb.h : (bb.height != null ? bb.height : ((bb.y1 != null ? bb.y1 : 0) - (bb.y != null ? bb.y : (bb.y0 != null ? bb.y0 : 0))))) || 0;
        if (h > 1.05) h = h / 1000;   // 픽셀 좌표로 온 경우 대략 보정
        if (h > mx) mx = h;
      });
      return mx;
    } catch (e) { return 0; }
  }
  /* ================================================================
   * 🧾 v2.0.10 — 영수증 3버튼 · 보관칸 스위치/정렬/팁 · 플래시 · 2배 확대 · 탭 초점 · 말로 채우기 칩
   * ================================================================ */
  /** 영수증 여부 3버튼 [🧾 지금 찍기] · [나중에 다시 묻기] · [없어요] */
  function applyReceiptAsk(choice) {
    choice = (choice === 'now' || choice === 'later' || choice === 'none') ? choice : '';
    if (!choice) return '';
    state.receiptAsk = choice;
    try { var g = SG(); if (g && g.askSet) g.askSet(choice); } catch (e0) {}
    var row = document.getElementById('liveScanReceiptAsk'); if (row) row.style.display = 'none';
    if (choice === 'now') {
      try { setScanMode('receipt'); } catch (e1) {}
      try { lsToast('🧾 영수증 모드 — 영수증 전체가 다 보이게 비춰 주세요'); } catch (e2) {}
    } else if (choice === 'later') {
      try { lsToast('🧾 영수증은 나중에 — 상품을 먼저 찍고 저장한 뒤에 다시 여쭐게요'); } catch (e3) {}
    } else {
      try { lsToast('🧾 영수증 없이 상품만 스캔할게요'); } catch (e4) {}
    }
    return choice;
  }
  /** 보관칸 스위치(직전 선택값 자동 유지) — ❄️ 냉동 → 🥬 냉장 → 📦 상온 */
  function setZoneChoice(zone) {
    zone = (zone === 'freezer' || zone === 'fridge' || zone === 'room') ? zone : '';
    state.zoneChoice = zone;
    try { if (zone) localStorage.setItem('pjs_scan_zone_v1', zone); else localStorage.removeItem('pjs_scan_zone_v1'); } catch (e) {}
    var chips = document.querySelectorAll('#liveScanZoneRow [data-ls-zone]');
    chips.forEach(function (b) {
      var on = b.getAttribute('data-ls-zone') === zone;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.style.background = on ? '#1E6B55' : '#FFFFFF';
      b.style.borderColor = on ? '#1E6B55' : '#CFE3D8';
      b.style.color = on ? '#fff' : '#3F5B4F';
    });
    if (zone) { try { lsToast((ZONE_LABEL[zone] || '') + ' 순서로 연속 스캔할게요'); } catch (e2) {} }
    return zone;
  }
  var ZONE_TIP_KEY = 'pjs_zone_tip_shown_v1';
  function zoneTipShow() {
    var tip = document.getElementById('liveScanZoneTip'); if (!tip) return 0;
    var n = 0; try { n = Number(localStorage.getItem(ZONE_TIP_KEY) || 0) || 0; } catch (e) { n = 0; }
    if (n >= 2) { tip.style.display = 'none'; return n; }
    tip.style.display = 'flex';
    try { localStorage.setItem(ZONE_TIP_KEY, String(n + 1)); } catch (e2) {}
    return n + 1;
  }
  function zoneTipClose() { var tip = document.getElementById('liveScanZoneTip'); if (tip) tip.style.display = 'none'; }
  /** 🔦 플래시 토글 — WebView/트랙 torch 지원 시에만 켜진다. 미지원 기기는 안전하게 안내만 */
  function toggleTorch() {
    var want = !state.torch;
    var v = document.getElementById('liveScanVideo');
    var track = null; try { track = (v && v.srcObject && v.srcObject.getVideoTracks) ? v.srcObject.getVideoTracks()[0] : null; } catch (e0) {}
    var btn = document.getElementById('liveScanFlashBtn');
    function sync() {
      if (btn) { btn.setAttribute('aria-pressed', state.torch ? 'true' : 'false'); btn.style.background = state.torch ? '#FDE68A' : 'rgba(255,255,255,.95)'; btn.style.borderColor = state.torch ? '#F59E0B' : 'rgba(30,107,85,.14)'; btn.style.color = state.torch ? '#92400E' : '#1E6B55'; }
    }
    try { var cap = (track && typeof track.getCapabilities === 'function') ? track.getCapabilities() : null; if (!track || !cap || cap.torch === undefined) { try { lsToast('이 기기에서는 플래시를 켤 수 없어요 — 화면을 밝게 하거나 밝은 곳에서 비춰 주세요'); } catch (eT) {} return { ok: false, reason: 'unsupported' }; }
      return Promise.resolve(track.applyConstraints({ advanced: [{ torch: want }] })).then(function () { state.torch = want; sync(); return { ok: true, torch: state.torch }; }).catch(function () { try { lsToast('플래시를 켜지 못했어요 — 이 기기에서는 지원하지 않을 수 있어요'); } catch (eT2) {} return { ok: false, reason: 'rejected' }; });
    } catch (e) { return { ok: false, reason: 'error' }; }
  }
  /** 🔍 소비기한 2배 확대 토글 — 화면 가운데 절반을 2배로 보여 주고 OCR도 그 만큼 크게 읽는다 */
  function toggleZoom2x(force) {
    state.zoom2x = (force === undefined) ? !state.zoom2x : !!force;
    var v = document.getElementById('liveScanVideo'); if (v) { v.style.transform = state.zoom2x ? 'scale(2)' : ''; v.style.transformOrigin = 'center center'; }
    var btn = document.getElementById('liveScanZoomBtn');
    if (btn) { btn.setAttribute('aria-pressed', state.zoom2x ? 'true' : 'false'); btn.style.background = state.zoom2x ? '#1E6B55' : 'rgba(255,255,255,.95)'; btn.style.borderColor = state.zoom2x ? '#1E6B55' : 'rgba(30,107,85,.14)'; btn.style.color = state.zoom2x ? '#fff' : '#1E6B55'; }
    state.lastSig = ''; state.lastOcrAt = 0;
    try { lsToast(state.zoom2x ? '🔍 2배 확대 — 소비기한 날짜가 잘 읽히게 보여요' : '🔍 2배 확대 끔'); } catch (e) {}
    return state.zoom2x;
  }
  /** 🎯 화면 탭 시 초점·노출 재조정 + 노란 사각형 피드백 (지원 환경만 실제 동작 — 나머지는 피드백만) */
  function requestFocusAt(clientX, clientY) {
    var stage = document.getElementById('liveScanStage'); if (!stage) return false;
    var r = stage.getBoundingClientRect();
    var px = Math.max(0, Math.min(r.width, clientX - r.left)), py = Math.max(0, Math.min(r.height, clientY - r.top));
    var box = document.getElementById('liveScanFocusBox');
    if (box) {
      box.style.left = Math.max(0, Math.min(r.width - 64, px - 32)) + 'px';
      box.style.top = Math.max(0, Math.min(r.height - 64, py - 32)) + 'px';
      box.style.display = 'block'; box.style.opacity = '1';
      try { clearTimeout(state._focusBoxTimer); state._focusBoxTimer = setTimeout(function () { try { if (box) { box.style.opacity = '0'; setTimeout(function () { if (box && box.style.opacity === '0') box.style.display = 'none'; }, 260); } } catch (e0) {} }, 900); } catch (e1) {}
    }
    state.lastFocusAt = Date.now();
    state.focusTapAt = Date.now();
    try { hideScanTip(); } catch (eFt) {}
    var done = false;
    try {
      var v = document.getElementById('liveScanVideo');
      var track = (v && v.srcObject && v.srcObject.getVideoTracks) ? v.srcObject.getVideoTracks()[0] : null;
      var cap = (track && typeof track.getCapabilities === 'function') ? track.getCapabilities() : null;
      if (track && cap && typeof track.applyConstraints === 'function') {
        var adv = {}; var any = false;
        if (Array.isArray(cap.focusMode) && cap.focusMode.indexOf('continuous') >= 0) { adv.focusMode = 'continuous'; any = true; }
        if (Array.isArray(cap.exposureMode) && cap.exposureMode.indexOf('continuous') >= 0) { adv.exposureMode = 'continuous'; any = true; }
        if (Array.isArray(cap.pointsOfInterest) && cap.pointsOfInterest.length) { adv.pointsOfInterest = [{ x: px / Math.max(1, r.width), y: py / Math.max(1, r.height) }]; any = true; }
        if (any) { try { track.applyConstraints({ advanced: [adv] }); done = true; } catch (e2) {} }
      }
    } catch (e3) {}
    try {
      var P = window.Capacitor && window.Capacitor.Plugins;
      var fp = P && (P.WooriCameraFocus || P.PocketCameraFocus);
      if (fp && typeof fp.focusAt === 'function') { fp.focusAt({ x: px / Math.max(1, r.width), y: py / Math.max(1, r.height) }); done = true; }
    } catch (e4) {}
    var g = document.getElementById('liveScanGuide');
    if (g && !state.closed) { try { g.setAttribute('data-focus', done ? 'native' : 'feedback'); } catch (e5) {} }
    return done;
  }
  /** 🎙️ 3초↑ 미인식 칸이 있으면 [말로 채우기] 칩 표시 — 어색한 상품명이면 3초 대기 없이 즉시 강조 */
  function refreshMicChip() {
    var chip = document.getElementById('liveScanMicChip'); if (!chip) return false;
    var f = slotFlags();
    var bad = !!f.badName;
    var waiting = bad || ((Date.now() - (state.openedAt || 0) >= 3000) && (!f.hasName || !f.hasExp || !f.hasBc) && !state.closed);
    chip.style.display = waiting ? 'inline-flex' : 'none';
    if (bad) chip.setAttribute('data-urgent', '1'); else chip.removeAttribute('data-urgent');
    return waiting;
  }
  function open() {
    var ov = ensureOverlay();
    state.closed = false; state.autoDone = false; state.mode = ''; state.barcode = null; state.barcodeItem = null; state.bestSt = { receipt: false, strongReceipt: false, product: false, name: '', date: '', pao: 0, score: -1 }; state.bestFrame = ''; state.lastSt = null; state.merged = []; state.mergedSet = {}; state.lastFrame = ''; state.bcBusy = false; resetSlots();
    state.voiceText = ''; state.noBarcode = false; state.openedAt = Date.now();
    state.stage = 1; state.stageReason = ''; state.noBarcodeChosen = false; state.bcLocked = false; state.doneMs = 0;
    state.bundles = []; state.receiptDrawer = []; state.scanMode = 'auto'; state.qualityHintAt = 0; state.nameSource = ''; state.nameScore = 0;
    state.fillMissing = false; state.frontFrame = ''; state.receiptAsk = ''; state.zoom2x = false; state.torch = false; state.stage2At = 0; state.stage3Shown = false;
    try { state.zoneChoice = localStorage.getItem('pjs_scan_zone_v1') || ''; } catch (eZc) { state.zoneChoice = ''; }
    // 🧾 v2.0.5 — 영수증 저장 직후 [네, 연속 스캔]으로 넘어온 품목 체크리스트
    try {
      var csIn = window.__pjsContinueScan; window.__pjsContinueScan = null;
      if (csIn && Array.isArray(csIn.items) && csIn.items.length) {
        var cItems = csIn.items.map(function (x, i) { var nm = String(x.name || ''); var zn = zoneOfName(nm); return { id: x.id || ('ci' + i), name: nm, receiptName: String(x.receiptName || x.name || ''), qty: Math.max(1, Math.floor(Number(x.qty) || 1)), price: Math.max(0, Math.round(Number(x.price) || 0)), matchedPrice: 0, checked: false, matchedBarcode: '', matchedName: '', expiry: '', zone: zn, zoneLabel: (ZONE_LABEL[zn] || '') }; });
        // ❄️ v2.0.10 (#26) — 영수증 선등록 체크리스트를 ❄️ 냉동 → 🥬 냉장 → 📦 상온 순으로 자동 정렬
        cItems = cItems.map(function (it, i) { return { it: it, i: i }; }).sort(function (a, b) { var oa = ZONE_ORDER[a.it.zone] == null ? 9 : ZONE_ORDER[a.it.zone], ob = ZONE_ORDER[b.it.zone] == null ? 9 : ZONE_ORDER[b.it.zone]; return (oa - ob) || (a.i - b.i); }).map(function (x) { return x.it; });
        state.continue = { items: cItems };
      } else state.continue = null;
    } catch (eCs) { state.continue = null; }
    try { renderContinueBox(); } catch (eRcb) {}
    lockBodyScroll();
    applyOverlayLayout();
    try { state._onResize = function () { applyOverlayLayout(); }; window.addEventListener('resize', state._onResize); window.addEventListener('orientationchange', state._onResize); } catch (eRs) {}
    var gfr0 = document.getElementById('liveScanGuideFrame'); if (gfr0) { gfr0.style.left = '14%'; gfr0.style.right = '14%'; gfr0.style.top = '34%'; gfr0.style.height = '28%'; gfr0.style.opacity = '1'; }
    // 🎨 v2.0.11 (#33) — "안 읽히면 화면을 톡!" 멘트 상태 초기화 + 250ms 감시(카메라 프레임이 없어도 2.8초 뒤 스르륵)
    state.stageStartAt = Date.now(); state.lastRecognizedAt = 0; state.focusTapAt = 0; state.lastSharp = null; state.lastLuma = null; state.lastStatsAt = 0;
    try { hideScanTip(); } catch (eT0h) {}
    if (state._tipTimer) { try { clearInterval(state._tipTimer); } catch (eTt0) {} state._tipTimer = null; }
    state._tipTimer = setInterval(function () { try { updateScanTip(); } catch (eUt) {} }, 250);
    // ⚡ v1.0.221 — 새 스캔 세션: 프레임 해시·정지 플래그 초기화 + 배터리 확인
    state.lastSig = ''; state.lastOcrAt = 0; state.locked = false; state.paused = false; state.blurSkips = 0;
    try { checkBattery(); } catch (eBt0) {}
    if (state.noBarcodeTimer) { try { clearTimeout(state.noBarcodeTimer); } catch (eT0) {} state.noBarcodeTimer = null; }
    var b = document.getElementById('liveScanBadges'); if (b) b.innerHTML = badgesHtml(state.bestSt);
    refreshSourceBadge();
    refreshEyeBadge();
    var aiRow0 = document.getElementById('liveScanAiRow'); if (aiRow0) aiRow0.style.display = 'none';
    state.voiceUiOpen = false;
    var vp0 = document.getElementById('liveScanVoicePanel'); if (vp0) vp0.style.display = 'none';
    var vRow0 = document.getElementById('liveScanVoiceRow'); if (vRow0) vRow0.style.display = 'none';
    // ⏳ 바코드가 2.5초 안에 안 잡히면 막지 않고 Tier 2 로 계속 + AI·직접입력 선택지를 띄운다
    state.noBarcodeTimer = setTimeout(showNoBarcodeFallback, 2500);
    var h = document.getElementById('liveScanHint'); if (h) h.textContent = '바코드를 비추면 0.1초에 알아봐요. 바코드가 없으면 [바코드 없어요] → 상품명·소비기한을 비춰 주세요.';
    try {
      updateGuide();
      var vi = document.getElementById('liveScanVoiceInput'); if (vi) vi.value = '';
      updateVoiceInfo(null);
      var viIn = document.getElementById('liveScanVoiceInput');
      if (viIn) { viIn.oninput = function () { state.voiceText = String(viIn.value || '').trim(); if (state.voiceText) applyVoiceText(viIn.value); }; viIn.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); state.voiceText = String(viIn.value || '').trim(); applyVoiceText(viIn.value); viIn.blur(); } }; }
      var vClr = document.getElementById('liveScanVoiceClear');
      if (vClr) vClr.onclick = function () {
        var inp = document.getElementById('liveScanVoiceInput'); if (inp) inp.value = '';
        state.voiceText = ''; state.voice = null; state.mergedCard = null; state.voiceUiOpen = false;
        try { if (window.WooriVoiceInput && typeof WooriVoiceInput.cancel === 'function') WooriVoiceInput.cancel(); } catch (eVc) {}
        var vpC = document.getElementById('liveScanVoicePanel'); if (vpC) vpC.style.display = 'none';
        var hC = document.getElementById('liveScanHint'); if (hC) hC.textContent = '';
        updateVoiceInfo(null); updateGuide();
      };
      // 🎤 말로 채우기 — 버튼을 누르면 기존 음성입력(웹 SpeechRecognition / 안드로이드 네이티브 브리지)을 그대로 쓴다
      var startVoice = startVoiceRef = function () {
        try {
          state.voiceUiOpen = true;
          var vp = document.getElementById('liveScanVoicePanel'); if (vp) vp.style.display = 'flex';
          var vRow = document.getElementById('liveScanVoiceRow'); if (vRow) vRow.style.display = 'flex';
          var hV0 = document.getElementById('liveScanHint'); if (hV0) { hV0.style.display = 'block'; hV0.textContent = '🎙️ 듣는 중… 말씀해 주세요'; }
          try { refreshMicChip(); } catch (eMcV) {}
          if (window.WooriVoiceInput && WooriVoiceInput.startOn) {
            var vIn = document.getElementById('liveScanVoiceInput');
            WooriVoiceInput.startOn(vIn, { inline: true, onLive: function (txt) {
              var rawV = String(txt || '').trim();
              var quoted = /“([^”]*)”/.exec(rawV);
              try { state.voiceText = quoted ? String(quoted[1] || '').trim() : ((rawV && !/^🔴\s*듣는\s*중/.test(rawV)) ? rawV : ''); } catch (eVL) {}
              var h = document.getElementById('liveScanHint');
              if (!h) return;
              // v2.0.12.1 (#43) — 상태 줄은 간결하게 "🎙️ 듣는 중… 말씀해 주세요", 실제 발화가 들리면 자막을 바로 보여 준다
              if (quoted && quoted[1]) h.textContent = '🎙️ 듣는 중… “' + String(quoted[1]).slice(0, 24) + '”';
              else if (!rawV || /^🔴\s*듣는\s*중/.test(rawV)) h.textContent = '🎙️ 듣는 중… 말씀해 주세요';
              else h.textContent = rawV;
            } });
          }
        } catch (eMic) {}
      };
      var micBtn = document.getElementById('liveScanMicBtn');
      if (micBtn) micBtn.onclick = startVoice;
      // 🎙️ 하단 바의 [🎙️ 말로] — 별도 검은 전송 바 없이 인라인 음성 줄을 펼치고 바로 듣는다
      var voiceBtn = document.getElementById('liveScanVoiceBtn');
      if (voiceBtn) voiceBtn.onclick = startVoice;
      // 🚨 v1.0.215 — 충돌 1탭 버튼은 innerHTML 로 다시 그려지므로 컨테이너에 위임
      var vinfo = document.getElementById('liveScanVoiceInfo');
      if (vinfo) vinfo.onclick = function (ev) {
        var t = ev.target && ev.target.closest ? ev.target.closest('[data-ls-conflict]') : null;
        if (!t) return;
        try { ev.preventDefault(); ev.stopPropagation(); } catch (eSt) {}
        applyConflictChoice(t.getAttribute('data-ls-conflict'));
      };
    } catch (eV) {}
    try { var vv = document.getElementById('liveScanVideo'); if (vv) { try { vv.pause(); } catch (eP0) {} vv.srcObject = null; } } catch (eP1) {}
    setPlaceholder('카메라 준비 중…', true);
    document.getElementById('liveScanClose').onclick = function () { close(); };
    // 👁️ 미리보기 칩 탭 → 직접 수정/초기화 패널
    try {
      var rcBtn = document.getElementById('liveScanReadChip'); if (rcBtn) rcBtn.onclick = function (ev) { try { ev.stopPropagation(); } catch (e0) {} openReadEdit(); };
      var edS = document.getElementById('liveScanEditSave'); if (edS) edS.onclick = function (ev) { try { ev.stopPropagation(); } catch (e0) {} saveReadEdit(); };
      var edR = document.getElementById('liveScanEditReset'); if (edR) edR.onclick = function (ev) { try { ev.stopPropagation(); } catch (e0) {} resetReadValues(); };
      var edC = document.getElementById('liveScanEditClose'); if (edC) edC.onclick = function (ev) { try { ev.stopPropagation(); } catch (e0) {} closeReadEdit(); };
    } catch (eRe) {}
    try {
      document.querySelectorAll('#liveScanModeChips [data-ls-mode]').forEach(function (b) { b.onclick = function () { setScanMode(b.getAttribute('data-ls-mode')); }; });
      var nextB = document.getElementById('liveScanNext');
      if (nextB) nextB.onclick = function () {
        if (state.scanMode === 'receipt' || state.scanMode === 'doc') { try { captureStill(); } catch (eN) {} return; }
        nextBundle();
      };
      try { setScanMode('auto'); } catch (eSm) {}
      // v2.0.10 — 영수증 3버튼 · 보관칸 스위치 · 1줄 팁 · 플래시 · 2배 확대 · 탭 초점 · 말로 채우기
      try {
        var startMode0 = ''; try { startMode0 = String(window.__pjsLiveScanStartMode || ''); window.__pjsLiveScanStartMode = ''; } catch (eSm0) {}
        var askRow0 = document.getElementById('liveScanReceiptAsk');
        var hasCont0 = !!(state.continue && state.continue.items && state.continue.items.length);
        if (askRow0) askRow0.style.display = (startMode0 === 'receipt' || hasCont0) ? 'none' : 'flex';
        if (startMode0 === 'receipt') { state.receiptAsk = 'now'; try { setScanMode('receipt'); } catch (eSm1) {} }
        var askNowB = document.getElementById('lsAskNow'); if (askNowB) askNowB.onclick = function () { applyReceiptAsk('now'); };
        var askLaterB = document.getElementById('lsAskLater'); if (askLaterB) askLaterB.onclick = function () { applyReceiptAsk('later'); };
        var askNoB = document.getElementById('lsAskNo'); if (askNoB) askNoB.onclick = function () { applyReceiptAsk('none'); };
        document.querySelectorAll('#liveScanZoneRow [data-ls-zone]').forEach(function (b) { b.onclick = function () { setZoneChoice(b.getAttribute('data-ls-zone')); }; });
        try { setZoneChoice(state.zoneChoice || ''); } catch (eZ0) {}
        try { zoneTipShow(); } catch (eZt) {}
        var ztC = document.getElementById('liveScanZoneTipClose'); if (ztC) ztC.onclick = function (ev) { try { ev.stopPropagation(); } catch (e0) {} zoneTipClose(); };
        var flB = document.getElementById('liveScanFlashBtn'); if (flB) { flB.setAttribute('aria-pressed', 'false'); flB.style.background = 'rgba(255,255,255,.95)'; flB.style.color = '#1E6B55'; flB.classList.remove('ls-dark-hint'); flB.onclick = function (ev) { try { ev.stopPropagation(); } catch (e1) {} toggleTorch(); }; }
        var zmB = document.getElementById('liveScanZoomBtn'); if (zmB) { zmB.setAttribute('aria-pressed', 'false'); zmB.style.background = 'rgba(255,255,255,.95)'; zmB.style.color = '#1E6B55'; zmB.onclick = function (ev) { try { ev.stopPropagation(); } catch (e2) {} toggleZoom2x(); }; }
        var vEl0 = document.getElementById('liveScanVideo'); if (vEl0) { vEl0.style.transform = ''; }
        var nbcChip = document.getElementById('liveScanNoBarcodeChip'); if (nbcChip) nbcChip.onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e3) {} skipBarcode(); };
        var micChip = document.getElementById('liveScanMicChip'); if (micChip) micChip.onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e4) {} if (typeof startVoiceRef === 'function') startVoiceRef(); };
        var stg0 = document.getElementById('liveScanStage');
        if (stg0) stg0.onclick = function (ev) { var tg = ev.target; if (tg && tg.closest && tg.closest('button')) return; requestFocusAt(ev.clientX, ev.clientY); };
      } catch (eV210) {}
      renderScanChips();
    } catch (eBnd) {}
    var noBcBtn = document.getElementById('liveScanNoBarcodeBtn'); if (noBcBtn) noBcBtn.onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} skipBarcode(); };
    updateGuide();
    var doneBtn = document.getElementById('liveScanDone');
    if (doneBtn) doneBtn.onclick = function () {
      var v = document.getElementById('liveScanVideo');
      // 📦 1상품=1묶음 — 남은 현재 슬롯도 마지막 묶음으로 확정(잠금)
      var fD = slotFlags();
      if (fD.hasBc || fD.hasName || fD.hasExp) { try { finalizeCurrentBundle(); } catch (eFb) {} }
      var frame = (state.bundles && state.bundles.length && state.bundles[state.bundles.length - 1].frame) || state.frontFrame || state.nameFrame || state.bestFrame || state.slotFrame || (v && v.videoWidth ? grabFrame(v) : state.lastFrame);
      var stS = state.lastSt || state.bestSt || {};
      // 영수증 서랍이 따로 있으면 영수증 완료로 — 상품 묶음은 __pjsLiveScanBundles 로 함께 전달
      var continueOn = !!(state.continue && state.continue.items && state.continue.items.length);
      var modeD = continueOn ? 'continue' : ((state.receiptDrawer && state.receiptDrawer.length) ? 'receipt' : ((state.scanMode === 'doc') ? 'doc' : ((stS.strongReceipt && !(state.bundles && state.bundles.length)) ? 'receipt' : 'product')));
      if (!frame) { var hh = document.getElementById('liveScanHint'); if (hh) hh.textContent = '아직 찍은 화면이 없어요 — 카메라를 잠시 비춘 뒤 [✅ 완료]를 눌러 주세요.'; return; }
      try { window.__pjsLiveScanBundles = (state.bundles || []).slice(); window.__pjsLiveScanReceipts = (state.receiptDrawer || []).slice(); } catch (eBd) {}
      finishWithFrame(frame, modeD);
    };
    document.getElementById('liveScanShot').onclick = function () { captureStill(); };
    var aiBtn0 = document.getElementById('liveScanAiBtn'); if (aiBtn0) aiBtn0.onclick = function () { sendStillToAi(); };
    var manBtn0 = document.getElementById('liveScanManualBtn'); if (manBtn0) manBtn0.onclick = function () { openManualFromScan(); };
    document.getElementById('liveScanFileBtn').onclick = function () { document.getElementById('liveScanFileInput').click(); };
    document.getElementById('liveScanFileInput').onchange = function (ev) {
      var f = ev.target.files && ev.target.files[0]; ev.target.value = ''; if (!f) return;
      handleGalleryFile(f);
    };
    // 카메라 시작(실패하면 영상 파일 안내) — ⚡ v1.0.221: 백그라운드 복귀 시에도 같은 함수를 재사용
    startCameraStream();
  }

  /** 카메라 스트림 시작 + 스캔 루프(⚡ 450ms ≈ 2.2fps 상한) */
  function startCameraStream() {
    if (state.closed) return;
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      // ⚡ v2.0.2 — CameraX 1280×720 KEEP_ONLY_LATEST 와 같은 목표: 1280×720 프레임만, 최신 프레임 1장만 분석
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15, max: 30 } }, audio: false }).then(function (stream) {
        if (state.closed) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
        state.stream = stream;
        var v = document.getElementById('liveScanVideo');
        if (!v) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
        v.srcObject = stream;
        var show = function () { try { setPlaceholder('', false); } catch (eS) {} };
        v.onloadedmetadata = show;
        var pr = null; try { pr = v.play(); } catch (e) {}
        if (pr && pr.then) pr.then(show).catch(function () { show(); }); else show();
        if (state.timer) { try { clearInterval(state.timer); } catch (eT1) {} state.timer = null; }
        if (!state.locked) state.timer = setInterval(tick, TICK_MS);
      }).catch(function (err) {
        var nm = (err && err.name) || '';
        var denied = nm === 'NotAllowedError' || nm === 'SecurityError' || nm === 'PermissionDeniedError';
        setPlaceholder(denied ? '카메라 권한이 필요해요 · 설정에서 허용해 주세요' : '카메라를 열 수 없어요', true);
        var hh = document.getElementById('liveScanHint'); if (hh) hh.textContent = denied ? '📷 카메라 권한이 꺼져 있어요. [🖼️ 갤러리]로 사진을 고르거나 [✏️ 직접 입력]을 눌러 주세요.' : '📷 카메라를 열 수 없어요. [🖼️ 갤러리]로 사진을 고르거나 [📸 찰칵] 대신 사진을 골라 주세요.';
      });
    } else {
      setPlaceholder('이 환경에서는 카메라를 열 수 없어요', true);
      var hh2 = document.getElementById('liveScanHint'); if (hh2) hh2.textContent = '이 환경에서는 카메라를 열 수 없어요. [🖼️ 갤러리]로 사진을 골라 주세요.';
    }
  }

  /** ⚡ v1.0.221 — 배터리·발열 보호: 백그라운드 진입 시 카메라·타이머 즉시 정지, 복귀 시 재개 */
  function onVisibilityChange() {
    try {
      if (document.hidden) {
        if (!state.closed) { state.paused = true; stopCamera(); }
      } else if (!state.closed && state.paused && document.getElementById('liveScanOverlay')) {
        state.paused = false; state.lastSig = ''; state.lastOcrAt = 0;
        startCameraStream();
      }
    } catch (e) {}
  }
  /** 짧은 영상(.mp4 등) → 0.5초 간격 프레임 추출 → 0원 OCR → 가장 좋은 프레임 하나를 AI 사진 분석으로 전달 */
  function analyzeVideoFile(file) {
    var url = URL.createObjectURL(file);
    var v = document.createElement('video'); v.src = url; v.muted = true; v.playsInline = true; v.preload = 'auto';
    var c = document.getElementById('liveScanCanvas');
    var h = document.getElementById('liveScanHint'); if (h) h.textContent = '🎞️ 영상에서 0.5초 간격으로 프레임을 뽑아 읽는 중이에요…';
    var best = { score: -1, frame: '', st: null }, t = 0, dur = 0;
    function seek(tt) { return new Promise(function (res) { var done = false; function on() { if (done) return; done = true; v.removeEventListener('seeked', on); res(); } v.addEventListener('seeked', on); v.currentTime = tt; setTimeout(function () { if (!done) { done = true; v.removeEventListener('seeked', on); res(); } }, 1500); }); }
    v.onloadedmetadata = function () {
      dur = Math.min(Number(v.duration) || 0, 15) || 3;
      (function step() {
        if (t > dur || state.closed) return doneVideo();
        seek(Math.min(t, Math.max(0, (Number(v.duration) || 3) - 0.05))).then(function () {
          if (!v.videoWidth) { t += 0.5; return step(); }
          var sc = Math.min(1, 900 / Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * sc); c.height = Math.round(v.videoHeight * sc);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          var frame = c.toDataURL('image/jpeg', 0.86);
          ocrFrame(frame).then(function (ocrOut) {
            var text = typeof ocrOut === 'string' ? ocrOut : (ocrOut && ocrOut.text) || '';
            var blocks = (ocrOut && ocrOut.blocks) || [];
            mergeText(text);
            var st = detectText(state.merged.join('\n'));
            var anV = null; if (!st.strongReceipt) { try { anV = senseFrame(blocks, text, frame); } catch (eAnV) {} }
            if (st.date && !state.slots.expiry) { state.slots.expiry = st.date; state.expiryFrame = frame; }
            if (st.pao && !state.slots.pao) state.slots.pao = st.pao;
            if (st.name && st.name.length >= 2 && !isNoiseLine(st.name) && !isGarbageName(st.name) && !state.slots.name && (!(state.barcodeItem && state.barcodeItem.ok && state.barcodeItem.item && state.barcodeItem.item.name)) && (!anV || anV.side === 'front' || anV.side === 'unknown') && (st.product || st.date || state.slots.expiry || state.slots.barcode)) { state.slots.name = st.name; state.nameFrame = frame; }
            if (!state.slotFrame) state.slotFrame = frame;
            if (st.score > best.score) { best = { score: st.score, frame: frame, st: st }; applyStatus(st, frame, ''); }
            try { updateGuide(); } catch (eGv) {}
            try { refreshEyeBadge(); maybeEye(frame, text, st); } catch (eEyeV) {}
            t += 0.5; step();
          });
        });
      })();
    };
    v.onerror = function () { if (h) h.textContent = '⚠️ 이 영상 파일을 읽을 수 없어요. mp4(H.264) 짧은 영상으로 다시 시도해 주세요.'; try { URL.revokeObjectURL(url); } catch (e) {} };
    function doneVideo() {
      try { URL.revokeObjectURL(url); } catch (e) {}
      if (state.closed) return;
      if (best.frame || state.slotFrame) { state.bestSt = best.st || state.bestSt; state.bestFrame = best.frame || state.slotFrame; state.lastSt = state.bestSt; finishWithFrame((state.slots.name && state.nameFrame) || state.bestFrame, (best.st && best.st.strongReceipt && !state.slots.name && !state.slots.barcode) ? 'receipt' : 'product'); }
      else if (h) h.textContent = '영상에서 글자를 못 찾았어요. 더 밝고 가깝게 찍은 영상으로 다시 시도해 주세요.';
    }
  }

  function injectButton() {
    // ✨ v1.0.219 — 첨부 후에는 AI 모달의 2버튼 줄(#aiLiveScanBtn2 [📹 바로 스캔])이 이미 있다 → 중복 주입 금지
    if (document.getElementById('aiLiveScanBtn2')) { var old = document.getElementById('aiLiveScanBtn'); if (old && old.parentNode) old.parentNode.removeChild(old); return; }
    if (document.getElementById('aiLiveScanBtn')) return;
    var fi = document.getElementById('aiFileInput'); if (!fi) return;
    var wrap = fi.closest('label') || fi.parentNode; if (!wrap || !wrap.parentNode) return;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'aiLiveScanBtn'; btn.className = 'btn-soft';
    btn.textContent = '📹 바로 스캔';
    btn.style.cssText = 'width:100%;height:40px;padding:0 10px;font-size:12.5px;font-weight:800;border-radius:11px;margin-top:8px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;';
    btn.onclick = function (e) { e.preventDefault(); open(); };
    wrap.parentNode.insertBefore(btn, wrap.nextSibling);
  }
  function boot() {
    try { new MutationObserver(function () { injectButton(); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] }); } catch (e) {}
    setInterval(injectButton, 900);
    injectButton();
    try { document.addEventListener('visibilitychange', onVisibilityChange); } catch (eVc) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('#aiErrVideoBtn,#aiLowVideoBtn,#aiVideoScanBtn') : null;
    if (t) { e.preventDefault(); open(); }
  });
  window.WooriLiveScan = {
    open: open, close: close, detectText: detectText, analyzeVideoFile: analyzeVideoFile, handleBarcode: handleBarcode, _inject: injectButton,
    // v1.0.219 — 통합 카메라 UX 테스트·스크린샷용
    _captureStill: captureStill, _handleGalleryFile: handleGalleryFile, _sendStillToAi: sendStillToAi, _refreshSourceBadge: refreshSourceBadge, _sourceBadgeInfo: sourceBadgeInfo, _showNoBarcodeFallback: showNoBarcodeFallback, _openManualFromScan: openManualFromScan,
    _state: function () { return state; },
    // 🪜 v2.0.1 — 2단계 안내(① 바코드 → ② 상품명·소비기한) 테스트·스크린샷용
    _enterStage2: enterStage2, _skipBarcode: skipBarcode, _stageText: stageText,
    // 🛡️ v2.0.10 — ① 바코드 → ② 소비기한 → ③ 앞면 · [+ 새 상품] · 영수증 3버튼 · 보관칸 스위치 · 플래시 · 2배 · 초점
    _enterStage3: enterStage3, _canAcceptName: canAcceptName, _applyReceiptAsk: applyReceiptAsk, _setZoneChoice: setZoneChoice,
    _zoneOrder: ZONE_ORDER, _zoneLabel: ZONE_LABEL, _zoneOfName: zoneOfName, _zoneTipShow: zoneTipShow, _zoneTipClose: zoneTipClose,
    _toggleTorch: toggleTorch, _toggleZoom2x: toggleZoom2x, _requestFocusAt: requestFocusAt, _refreshMicChip: refreshMicChip,
    // 🎨 v2.0.11 (#33) — A+B 하이브리드 가이드(민트 브래킷·스캔 라인·톡! 초점 멘트) 테스트·스크린샷용
    _updateScanTip: updateScanTip, _hideScanTip: hideScanTip, _showScanTip: showScanTip, _noteRecognition: noteRecognition,
    _setFrameStats: function (sharp, luma) { state.lastSharp = (sharp == null ? null : Number(sharp)); state.lastLuma = (luma == null ? null : Number(luma)); state.lastStatsAt = Date.now(); },
    _scanTipInfo: function () { var t = document.getElementById('liveScanScanTip'); return { shown: state.tipShown, next: state.tipNextShown, display: t ? t.style.display : '', opacity: t ? t.style.opacity : '', dark: t ? t.getAttribute('data-dark') : '', text: t ? t.innerText : '', focusTapAt: state.focusTapAt || 0, lastRecognizedAt: state.lastRecognizedAt || 0, stageStartAt: state.stageStartAt || 0 }; },
    TIP_DELAY_MS: TIP_DELAY_MS, DARK_LUMA: DARK_LUMA,
    _computeFrameStats: computeFrameStats,
    _grabFrame: grabFrame, EXPIRY_WAIT_MS: EXPIRY_WAIT_MS,
    // 🆕 v2.0.2 — 풀스크린 다이어트 · 1상품=1묶음 · 영수증 별도 서랍 · 모드
    _setScanMode: setScanMode, _nextBundle: nextBundle, _finalizeBundle: finalizeCurrentBundle,
    _addReceipt: addReceiptToDrawer, _bundles: function () { return (state.bundles || []).slice(); },
    _receipts: function () { return (state.receiptDrawer || []).slice(); }, _state: function () { return state; },
    // ⚡ v1.0.221 — "띠~" 피드백 · 배터리/발열 보호 가드 (테스트·스크린샷용)
    isSfxEnabled: isSfxEnabled, setSfxEnabled: setSfxEnabled,
    _beep: beep, _vibrate: vibrate, _feedbackHit: feedbackHit,
    _frameSignature: frameSignature, _computeSharpness: computeSharpness, _checkBattery: checkBattery,
    _onVisibilityChange: onVisibilityChange, TICK_MS: TICK_MS, BLUR_MIN: BLUR_MIN,
    hintForSlots: hintForSlots,
    /** v1.0.212 — 말하면서 실시간 스캔 합체 (음성 1순위). 테스트·스크린샷에서도 같은 경로를 쓴다 */
    _applyVoice: applyVoiceText,
    _applyConflictChoice: applyConflictChoice,
    _getState: function () { return state; },
    _applyFrameBlocks: senseFrame,
    // 🧩 v2.0.3 — 상품명 신뢰도 갱신·1줄 미리보기·수동 수정 테스트용
    _offerName: offerProductName, _readChip: updateReadChip, _openReadEdit: openReadEdit, _saveReadEdit: saveReadEdit, _resetReadValues: resetReadValues,
    // 🧾 v2.0.5 — 영수증 자동 인지 · 연속 상품 스캔 테스트용
    _handleReceiptAuto: handleReceiptAuto, _matchContinueBarcode: matchContinueBarcode, _assignContinueExpiry: assignContinueExpiry, _continue: function () { return state.continue; }, _renderContinue: renderContinueBox,
    _applyOverlayLayout: applyOverlayLayout, _navPadForEnv: navPadForEnv,
    _updateGuide: updateGuide,
    /** v1.0.216 — 오프라인 눈 힌트(보조 전용) 반영 · 테스트·스크린샷용 */
    _applyEye: applyEye,
    _refreshEyeBadge: refreshEyeBadge,
    /** v1.0.217 — 역검색·다중회전·체크디짓·지문 기억 (테스트·스크린샷용) */
    BARCODE_TIP: BARCODE_TIP,
    _rotations: ROTATIONS_4,
    _validBarcodeRaw: _validBarcodeRaw,
    _firstValidCode: _firstValidCode,
    _reverseSearch: runReverseSearch,
    _renderReverseBox: renderReverseBox,
    _renderBarcodeInfo: renderBarcodeInfo,
    _detectBarcodeFromVideo: detectBarcodeFromVideo,
    _applyReverseCandidate: applyReverseCandidate,
    _rememberBarcodeMemory: rememberBarcodeMemory,
    _maybeFingerprint: maybeFingerprint,
    _captureVisual: captureVisual,
    _cameraEmbed: cameraEmbed,
    _applyEmbedHit: applyEmbedHit,
    _showEmbCandidate: showEmbCandidate,
    /** 테스트·스크린샷용 — 슬롯·배지를 실제 tick 과 같은 모양으로 반영 */
    _applyDemo: function (st, slots, barcode, barcodeItem) {
      if (slots) state.slots = Object.assign({ expiry: '', name: '', barcode: '' }, slots);
      if (barcode) state.barcode = barcode;
      if (barcodeItem) state.barcodeItem = barcodeItem;
      st = st || state.lastSt || state.bestSt || {};
      state.lastSt = st; state.bestSt = st;
      refreshBadges(); refreshEyeBadge();
      var h = document.getElementById('liveScanHint'); var hint = hintForSlots(st); if (h && hint) h.textContent = hint;
      return { badges: document.getElementById('liveScanBadges').innerHTML, hint: hint };
    }
  };
})();
