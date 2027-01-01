/* ============================================================
 * 포켓집사 — 📸 AI 사진·캡처 자동 입력 + 🧠 반복 학습 규칙
 * ------------------------------------------------------------
 * - config.js 의 AI_FUNCTION_URL 로 Supabase Edge Function(ai-assistant) 호출
 * - 사진/메모 분석 → 불확실한 것은 질문 → 미리보기 수정 → 확인 저장
 * - 저장 시 답변·수정 내용을 ai_rule_* 키로 localStorage(=household_kv 동기화)에 학습
 * - 상단 🧠 학습 규칙 버튼에서 학습 내역 확인·수정·삭제
 * ============================================================ */
(function () {
  'use strict';

  var LS = window.localStorage;
  var RULE_PREFIX = 'ai_rule_';
  // ── AI 사진 분석 크레딧 · 리워드 광고 · 사용량 상한 ─────────────────────
  //  · 첫 설치일 때 무료 체험 크레딧 10장 (1장 = 사진 1장 AI 분석) — 같은 기기(ANDROID_ID) 재설치 시 중복 지급 제한
  //  · 부족하면 리워드 광고 1편 시청 시 +3장 충전 (광고 1편 = AI 최대 3장)
  //  · 한 번에 최대 3장 · 기기당 하루 최대 30장 (localStorage 날짜별 카운터)
  //  · ⚡ 무료 OCR(0원)은 크레딧·광고·일일 한도를 쓰지 않는다
  var AI_CREDIT_KEY = 'ai_credit_balance';
  var AI_CREDIT_TRIAL_KEY = 'ai_credit_trial_granted';
  var AI_TRIAL_BAL_KEY = 'ai_credit_trial_balance';
  var AI_TRIAL_DEVICE_KEY = 'ai_credit_trial_device';
  var AI_TRIAL_SYNC_KEY = 'ai_credit_trial_sync';
  var AI_DEVICE_ID_KEY = 'ai_device_id';
  var AI_DEVICE_SRC_KEY = 'ai_device_id_source';
  var AI_DAILY_KEY = 'ai_daily_usage';
  // 🛡️ 무료 체험 크레딧 = 첫 설치 1회 10장 · ANDROID_ID 기준 서버(ai_device_trials)에서 평생 10장만 인정
  var FREE_TRIAL_CREDITS = 10;
  var AI_LEGACY_TRIAL_CREDITS = 3;
  var AI_TRIAL_CREDITS = FREE_TRIAL_CREDITS;
  var AI_AD_REWARD_CREDITS = 3;
  var AI_MAX_PHOTOS = 3;
  var AI_DAILY_LIMIT = 30;
  var AI_AD_PLACEMENT = 'ai_photo_analysis';
  var TAB_DEFS = [
    ['ledger', '📒 가계부'],
    ['fridge', '🧊 냉장·식재료'],
    ['pantry', '📦 팬트리'],
    ['gamja', '🐱 반려동물'],
    ['subs', '🔁 구독·고정비'],
    ['events', '🎁 경조사·모임'],
    ['car', '🚗 차량'],
    ['home', '🏠 우리집·계약'],
    ['asset', '💼 자산·주식'],
    ['ins', '🛡️ 보험'],
    ['tax', '🧾 연말정산'],
    ['med', '💊 약·영양제']
  ];
  var TAB_LABELS = {};
  TAB_DEFS.forEach(function (t) { TAB_LABELS[t[0]] = t[1]; });
  var CORE_TABS = [
    ['ledger', '📒 가계부'], ['fridge', '🧊 냉장·식재료'], ['pantry', '📦 팬트리'],
    ['med', '💊 약·영양제'], ['ins', '🛡️ 보험'], ['car', '🚗 차량']
  ];
  var KIND_LABELS = {
    tx: '가계부 내역', fridge_item: '냉장·식재료 품목', pantry_item: '팬트리 품목',
    med_item: '약·영양제', wallet_use: '페이 차감', wallet_add: '페이 추가',
    wallet_topup: '페이 충전', insurance: '보험', car_info: '차량 정보',
    pet_log: '체중·병원·접종 기록', home_contract: '집 계약서',
    sub_item: '구독·고정비', asset_item: '자산 스냅샷', event_item: '경조사·일정',
    parent_birthday: '가족 생신 D-day', card_target: '💳 카드 월 실적', interest_account: '💰 파킹통장·예적금 이자',
    account_item: '🏦 계좌 목록 일괄 등록'
  };
  // 📄 PDF 서류 첨부: 무료 OCR은 이미지 전용이라 PDF가 담기면 자동으로 AI 정밀 분석으로 보낸다.
  //   · 스토어판: 비용 방어 — 사진 1장 = 1장, PDF 1쪽 = 1장 (총 3장 초과 시 선택 차단 · 1쪽당 크레딧 1장 차감 · PDF 3MB 이하)
  //   · 전용판(personal): 3쪽 제한·크레딧 문구 없음. PDF 최대 20쪽 · 20MB까지 받고,
  //     서버 1회 상한(3단위 · PDF 3MB)에 맞춰 클라이언트에서 3쪽씩(용량 크면 2·1쪽씩) 자동 분할해 순차 호출한 뒤 결과를 합친다.
  var AI_PDF_MAX_BYTES = 6 * 1024 * 1024;
  var AI_MAX_PDF_PAGES = AI_MAX_PHOTOS;
  var AI_PAGE_LIMIT_MSG = 'PDF는 1회 최대 3쪽까지만 분석할 수 있어요 (핵심 페이지만 캡처하거나 나눠 올려 주세요)';
  var AI_PDF_MAX_BYTES_PERSONAL = 20 * 1024 * 1024;   // 전용판: PDF 1개 최대 20MB
  var AI_MAX_PDF_PAGES_PERSONAL = 20;                  // 전용판: PDF 1회 최대 20쪽
  var AI_MAX_PHOTOS_PERSONAL = 9;                      // 전용판: 사진 최대 9장 (3장씩 나눠 호출)
  var AI_CHUNK_UNITS = 3;                              // 서버 1회 요청 상한 (이미지 1 · PDF 1쪽 = 1단위)
  var AI_CHUNK_PDF_BYTES = 3 * 1024 * 1024;            // 서버 1회 PDF 상한 3MB
  function maxPhotos() { return isPersonal() ? AI_MAX_PHOTOS_PERSONAL : AI_MAX_PHOTOS; }
  function maxPdfBytes() { return isPersonal() ? AI_PDF_MAX_BYTES_PERSONAL : AI_PDF_MAX_BYTES; }
  function maxPdfPages() { return isPersonal() ? AI_MAX_PDF_PAGES_PERSONAL : AI_MAX_PDF_PAGES; }
  var LEARNABLE_FIELDS = {
    category: '카테고리', method: '결제 방식', who: '결제자', fixed: '고정비 여부',
    zone: '보관 위치', cat: '팬트리 분류', owner: '사용자', walletName: '충전페이',
    recordTx: '가계부 함께 기록'
  };
  var CATEGORY_OPTIONS = [
    '식비', '카페·간식', '배달·외식', '편의점', '술·유흥', '베이커리·디저트', '식재료·반찬', '주거·월세', '공과금·관리비', '통신비', '구독·OTT', '생필품·마트',
    '세탁·수선', '가구·인테리어', '가전·디지털', '식물·원예', '집수리·청소', '택배·우편', '육아·가족', '사진·인쇄', '주유·충전', '세차·정비', '주차', '통행료',
    '대중교통·택시', '항공·철도', '쇼핑', '의류·잡화', '화장품·뷰티', '미용·관리', '보험', '병원·진료', '약국', '치과', '영양제·건강식품', '안경·렌즈', '운동·헬스',
    '여가·문화', '영화·공연', '취미·레저', '캠핑·아웃도어', '게임·앱결제', '여행·숙박', '도서·문구', '교육·자기계발', '시험·자격증', '반려동물', '펫병원·미용',
    '경조사·선물', '축의·조의금', '모임·회비', '기부·후원', '세금·금융', '대출이자·수수료', '관공서·과태료', '법률·세무', '위약금·취소수수료', '업무·부업', '용돈', '기타',
    '급여', '부수입·기타수입', '적금·청약', '청년미래적금', '청약', '투자·ISA', '이체'
  ];

  var METHOD_OPTIONS = ['신용카드', '체크카드', '지역화폐', '간편결제(페이)', '계좌이체', '현금', '기타'];
  // 제거된 연말정산 탭 관련 항목 — AI 응답에 남아 있어도 저장·표시하지 않는다.
  var RETIRED_TAX_KINDS = ['tax_manual', 'tax_profile'];
  function isRetiredTaxAction(a) {
    return !!(a && (RETIRED_TAX_KINDS.indexOf(a.kind) >= 0 || a.tab === 'tax'));
  }
  // 🚫 일상 일회성·즉석 소비·단발성 소품은 가계부 지출(tx)에만 기록하고 냉장고·팬트리 재고에는 자동 추가하지 않는다 (2026-12-26)
  function isOneTimeStockAction(a) {
    try {
      if (!a || (a.kind !== 'fridge_item' && a.kind !== 'pantry_item')) return false;
      // 🏷️ v2.0.4 — 바코드·라벨 스캔으로 확인한 포장 제품(예: 삼양 불닭떡볶이 880107331086…)은 배달 음식(떡볶이·김밥·치킨…) 일회성 품목으로 버리지 않는다
      if (a._labelScan || (a.data && a.data.barcode)) return false;
      var F = window.WooriFreeOCR;
      if (F && typeof F.isOneTimeItem === 'function') return !!F.isOneTimeItem((a.data && a.data.name) || a.title || '');
    } catch (e) {}
    return false;
  }

  var S = null;
  var els = {};

  // 🏠 전용판(개인 APK + 아이폰 PWA): 광고 0 · AI 무제한 (config.js EDITION:'personal')
  function isPersonal() {
    var c = window.APP_CONFIG || {};
    return c.EDITION === 'personal' || c.AI_UNLIMITED === true;
  }
  function personalKey() {
    var c = window.APP_CONFIG || {};
    return String(c.AI_PERSONAL_KEY || '');
  }
  function aiHeaders() {
    var cfg = window.APP_CONFIG || {};
    var key = String(cfg.SUPABASE_ANON_KEY || '').trim();
    var headers = { 'Content-Type': 'application/json', 'x-device-id': aiDeviceId() };
    if (key) { headers.apikey = key; headers.Authorization = 'Bearer ' + key; }
    if (isPersonal()) { headers['x-personal-key'] = personalKey(); headers['x-personal-edition'] = '1'; }
    return headers;
  }

  /* 🛡️ v2.0.4 — 사진이 1장이라도 담긴 상태에서는 절대 보이면 안 되는 빈 입력 안내문 (상태 동기화 원천 규칙) */
  var EMPTY_INPUT_ERR = '사진·문서를 고르거나 메모를 입력해 주세요.';
  function initialState() {
    return {
      view: 'input', image: null, images: [], docs: [], note: '', error: '', notice: '',
      result: null, questions: [], answerMap: {}, answerLog: [],
      actions: [], viewHistory: [], applied: null, busy: false,
      ocrText: '', ocrConfidence: 0, ocrProgress: 0,
      signal: '', ocrTokens: [], prefillCleared: false, ocrPickOpen: false, ocrAnonSnap: null,
      needCredits: 0, lastAdReward: null, serverUsage: null, progress: null,
      ruleCommands: null, aiRuleCommands: null, ruleResults: null,
      // ✨ v1.0.219 — 3층 0원 파이프라인 검증 근거(바코드·앞면 지문·역검색·OCR 글자) — AI 호출 때 프롬프트 앞에 주입
      clues: [], tier: 0,
      // 🐱 감자 0원 로컬 조회 응답 결과
      answerResult: null,
      // 🧊 'fridge_layout' = 냉장고 문 연 구조 사진 전용 모드 (식재료 actions 무시 · fridgeLayout만 적용)
      forceMode: '',
      // 🧾 v2.0.10 — [나중에 다시 묻기] 저장 후 1회 재질문 · 오늘 저장 상품과 겹친 영수증 재고
      receiptLaterOffer: null, receiptStockMatched: []
    };
  }

  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function todayIsoLocal() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function base36() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function isPdfFile(file) {
    if (!file) return false;
    var t = String(file.type || '').toLowerCase();
    var n = String(file.name || '').toLowerCase();
    return t === 'application/pdf' || /\.pdf$/.test(n);
  }
  function isPdfItem(im) {
    return !!(im && (im.isPdf || im.mimeType === 'application/pdf' || /^data:application\/pdf/i.test(String(im.dataUrl || ''))));
  }
  function hasPdf() { return imagesOf().some(isPdfItem); }
  // 📄 6종 문서(PDF·엑셀·CSV·HTML·TXT·HWPX·DOCX) 0원 자동 읽기 — ✨ AI(사진 10장·PDF 3쪽)와 별도 흐름
  function docsOf() { return (S && Array.isArray(S.docs)) ? S.docs : []; }
  function hasDocs() { return docsOf().length > 0; }
  function hasPdfDocs() { return docsOf().some(function (d) { return d && d.kind === 'pdf'; }); }
  function docsSummary() {
    return docsOf().map(function (d) { return d.name || '문서'; }).join(' · ');
  }
  var FREE_DOC_PDF_MAX_PAGES = 20;   // ⚡ 0원 자동 읽기 PDF 상한(온디바이스·서버비 0원)
  function docIconOf(kind) {
    return ({ pdf: '📄', xlsx: '📊', xls: '📊', csv: '📊', html: '🌐', txt: '📝', hwpx: '📝', docx: '📝' })[kind] || '📄';
  }
  // PDF 쪽수: 페이지 객체를 세지 못하면 크기(1MB당 1쪽) 보수 추정
  function pdfUnitPages(im) {
    var p = Number(im && im.pages) || 0;
    if (p > 0) return p;
    var bytes = Number(im && im.size) || 0;
    return Math.max(1, Math.ceil(bytes / (1024 * 1024)));
  }
  function itemUnits(im) { return isPdfItem(im) ? pdfUnitPages(im) : 1; }
  function totalUnits(list) {
    var arr = list || imagesOf();
    return arr.reduce(function (s, im) { return s + itemUnits(im); }, 0);
  }
  function attachmentSummary(list) {
    var arr = list || imagesOf();
    var imgN = arr.filter(function (x) { return !isPdfItem(x); }).length;
    var pdfs = arr.filter(isPdfItem);
    var pages = pdfs.reduce(function (s, x) { return s + pdfUnitPages(x); }, 0);
    var parts = [];
    if (imgN) parts.push('사진 ' + imgN + '장');
    if (pdfs.length) parts.push('PDF ' + pdfs.length + '개(' + pages + '쪽)');
    return parts.join(' · ');
  }
  function formatFileSize(bytes) {
    var b = Number(bytes) || 0;
    if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(1).replace(/\.0$/, '') + 'MB';
    return Math.max(1, Math.round(b / 1024)) + 'KB';
  }
  function estimatePdfPages(dataUrl) {
    try {
      var b64 = String(dataUrl || '').split(',')[1] || '';
      var bin = atob(b64);
      var m = bin.match(/\/Type\s*\/Page\b(?!s)/g);
      return m ? m.length : 0;
    } catch (e) { return 0; }
  }
  function readPdfFile(file) {
    return new Promise(function (resolve, reject) {
      if (!isPdfFile(file)) { reject(new Error('not_pdf')); return; }
      if (file.size > maxPdfBytes()) { reject(new Error('pdf_too_large')); return; }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('read_failed')); };
      reader.onload = function () {
        var url = String(reader.result || '');
        if (/^data:application\/pdf;base64,/i.test(url)) {
          // 그대로 사용
        } else if (/^data:[^,]*;base64,/i.test(url)) {
          url = url.replace(/^data:[^,]*,/, 'data:application/pdf;base64,');
        } else { reject(new Error('read_failed')); return; }
        var pdfItem = {
          isPdf: true, dataUrl: url, mimeType: 'application/pdf',
          name: String(file.name || '문서.pdf'), size: Number(file.size) || 0,
          pages: estimatePdfPages(url)
        };
        // 전용판: 페이지 수를 정확히 알기 위해 pdf-lib 로 한 번 더 센다 (압축 객체 스트림 PDF 대비)
        if (isPersonal() && window.PDFLib && typeof window.PDFLib.PDFDocument === 'function') {
          try {
            window.PDFLib.PDFDocument.load(dataUrlToBytes(url), { ignoreEncryption: true }).then(function (doc) {
              var n = doc.getPageCount();
              if (n > 0) pdfItem.pages = n;
              resolve(pdfItem);
            }).catch(function () { resolve(pdfItem); });
            return;
          } catch (e) {}
        }
        resolve(pdfItem);
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------- 📄 전용판 PDF 자동 분할 (pdf-lib · 최대 3쪽 / 3MB 묶음) ---------- */
  function dataUrlToBytes(dataUrl) {
    var b64 = String(dataUrl || '');
    var idx = b64.indexOf(',');
    if (idx >= 0) b64 = b64.slice(idx + 1);
    var bin = atob(b64);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }
  function bytesToBase64(bytes) {
    var bin = '';
    var CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CH, bytes.length)));
    }
    return btoa(bin);
  }
  function bytesToPdfDataUrl(bytes) {
    return 'data:application/pdf;base64,' + bytesToBase64(bytes);
  }
  // PDF 한 개를 서버 상한(3쪽 · 3MB)에 맞는 조각들로 나눈다. 3쪽이 3MB를 넘으면 2쪽 → 1쪽으로 줄여 시도.
  function splitPdfToServerParts(im) {
    var totalPages = pdfUnitPages(im);
    var tooBig = function (p) { return (p.pages || 0) > AI_CHUNK_UNITS || (p.size || 0) > AI_CHUNK_PDF_BYTES; };
    if (!tooBig(im)) {
      return Promise.resolve([{ item: im, pages: Math.max(1, totalPages), pageFrom: 1, pageTo: totalPages }]);
    }
    if (!window.PDFLib || typeof window.PDFLib.PDFDocument !== 'function') {
      return Promise.reject(new Error('pdf_split_unavailable'));
    }
    var srcBytes;
    try { srcBytes = dataUrlToBytes(im.dataUrl); } catch (e) { return Promise.reject(new Error('pdf_split_failed')); }
    return window.PDFLib.PDFDocument.load(srcBytes, { ignoreEncryption: true }).then(function (srcDoc) {
      var total = srcDoc.getPageCount();
      if (!total) throw new Error('pdf_split_failed');
      var parts = [];
      var start = 0;
      function next() {
        if (start >= total) return Promise.resolve(parts);
        var tryN = Math.min(AI_CHUNK_UNITS, total - start);
        function attempt(n) {
          var idxs = [];
          for (var k = 0; k < n; k++) idxs.push(start + k);
          return window.PDFLib.PDFDocument.create().then(function (outDoc) {
            return outDoc.copyPages(srcDoc, idxs).then(function (copied) {
              copied.forEach(function (p) { outDoc.addPage(p); });
              return outDoc.save();
            });
          }).then(function (bytes) {
            if (bytes.length > AI_CHUNK_PDF_BYTES && n > 1) return attempt(n - 1);
            if (bytes.length > AI_CHUNK_PDF_BYTES) throw new Error('pdf_page_too_large');
            parts.push({
              item: {
                isPdf: true, isPdfPart: true, dataUrl: bytesToPdfDataUrl(bytes), mimeType: 'application/pdf',
                name: im.name, size: bytes.length, pages: n
              },
              pages: n, pageFrom: start + 1, pageTo: start + n
            });
            start += n;
            return next();
          });
        }
        return attempt(tryN);
      }
      return next();
    }).catch(function (err) {
      if (err && (err.message === 'pdf_page_too_large' || err.message === 'pdf_split_failed')) throw err;
      // 암호화·손상 PDF 등은 원본이 서버 상한 안이면 그대로 보낸다
      if (!tooBig(im)) return [{ item: im, pages: Math.max(1, totalPages), pageFrom: 1, pageTo: totalPages }];
      throw new Error('pdf_split_failed');
    });
  }
  // 개인판: 첨부 전체를 서버 1회 상한(3단위 · PDF 3MB)에 맞는 요청 묶음으로 나눈다.
  function buildPersonalRequestChunks(imgs) {
    return Promise.all(imgs.map(function (im) {
      if (!isPdfItem(im)) return Promise.resolve([{ item: im, units: 1 }]);
      return splitPdfToServerParts(im).then(function (parts) {
        return parts.map(function (p, i) {
          var u = { item: p.item, units: Math.max(1, p.pages || 1) };
          if (p.item.isPdfPart) { u.pdfPartNo = i + 1; u.pageFrom = p.pageFrom; u.pageTo = p.pageTo; }
          return u;
        });
      });
    })).then(function (groups) {
      var flat = [].concat.apply([], groups);
      var chunks = [], cur = [], curUnits = 0;
      flat.forEach(function (u) {
        if (cur.length && curUnits + u.units > AI_CHUNK_UNITS) { chunks.push(cur); cur = []; curUnits = 0; }
        cur.push(u); curUnits += u.units;
      });
      if (cur.length) chunks.push(cur);
      return chunks;
    });
  }
  function chunkToImagesPayload(chunk) {
    return chunk.map(function (u) {
      return { imageBase64: u.item.dataUrl, mimeType: u.item.mimeType || 'image/jpeg' };
    });
  }
  function chunkNoteSuffix(chunk, index, total) {
    if (total <= 1) return '';
    var ranges = [];
    chunk.forEach(function (u) {
      if (u.item && isPdfItem(u.item)) {
        var from = u.pageFrom || 1, to = u.pageTo || (u.pageFrom ? u.pageFrom + (u.pages || 1) - 1 : (u.item.pages || 1));
        ranges.push('PDF ' + (u.item.name || '문서') + ' ' + from + (to > from ? '~' + to : '') + '쪽');
      } else {
        ranges.push('사진 1장');
      }
    });
    return '\n[첨부 분할 ' + (index + 1) + '/' + total + ' — ' + ranges.join(', ') + '] 이 묶음의 자료만 정리해서 JSON 으로 답해 주세요. (전체 자료의 다른 부분은 다른 요청에서 처리됩니다)';
  }
  function normalizeName(v) { return String(v || '').trim().toLowerCase().replace(/\s+/g, ' '); }
  function people() {
    try {
      var a = JSON.parse(LS.getItem('people_names') || 'null');
      if (Array.isArray(a)) {
        var clean = [];
        a.forEach(function (x) { var v = String(x == null ? '' : x).trim(); if (v && clean.indexOf(v) < 0) clean.push(v); });
        if (clean.length >= 1) return clean;
      }
    } catch (e) {}
    if (window.WooriAIApp && Array.isArray(window.WooriAIApp.people) && window.WooriAIApp.people.length) {
      return window.WooriAIApp.people.slice();
    }
    return ['사용자 1', '사용자 2'];
  }
  function medOwners() {
    try {
      var a = JSON.parse(LS.getItem('med_owners') || 'null');
      if (Array.isArray(a)) {
        var clean = [];
        a.forEach(function (x) { var v = String(x == null ? '' : x).trim(); if (v && clean.indexOf(v) < 0) clean.push(v); });
        if (clean.length) return clean;
      }
    } catch (e) {}
    return ['사용자 1', '사용자 2', '공동'];
  }
  /* 🏠 v2.0.6 — 이 폰 주인(앱 소유자) 기본값 · 인식 신뢰도 3단 신호등 */
  function deviceOwnerName() {
    try { var d = String(LS.getItem('notif_owner_v1') || LS.getItem('ledger_me') || '').trim(); if (d) return d; } catch (e) {}
    return people()[0] || '사용자 1';
  }
  function ocrSignalOf(res) {
    var c = Number(res && res.confidence);
    if (!isFinite(c)) c = 0;
    if (c >= 80) return 'green';
    if (c >= 40) return 'yellow';
    return 'red';
  }
  /* 🔴 완전 오인식(<40%) — 억지 추정값을 지우고 빈 칸으로 시작한다 */
  function clearPrefillValues(actions) {
    (actions || []).forEach(function (a) {
      if (!a || !a.data) return;
      if (a.kind === 'tx') { a.data.title = ''; a.data.amount = 0; a.data.note = ''; a.title = ''; }
      else if (a.kind === 'fridge_item' || a.kind === 'pantry_item') { a.data.name = ''; a.data.expiry = ''; a.data.price = null; a.data.note = ''; a.data.qty = 1; a.title = ''; }
      else if (a.kind === 'med_item') { a.data.name = ''; a.data.note = ''; a.title = ''; }
    });
    S.prefillCleared = true;
  }
  /** 📄 읽힌 글자에서 탭으로 고르기 — OCR 글자 조각(상호·품목 후보) 목록 (카드·승인·전화번호 제외) */
  function ocrPickTokens(text) {
    var t = String(text || '');
    var lines = t.split(/\n+/).map(function (s) { return s.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
    var out = [];
    function push(s) {
      s = String(s || '').replace(/^[^0-9A-Za-z가-힣]+|[^0-9A-Za-z가-힣]+$/g, '').replace(/\s+/g, ' ').trim();
      if (!s || s.length < 2 || s.length > 26) return;
      if (/\d{4,}|\*{2,}|TEL|전화|승인\s*번호|카드\s*번호/i.test(s)) return;
      if (/^(?:영수증|영수증번호|품명|수량|할인|금액|합계|소계|순매출|매출합계|부가세|봉사료|계산일자|인쇄일자|결제일자|거래일자|시간|승인번호|카드번호|카드사명|할부개월|결제금액|상호|가맹점|매장명)$/.test(s)) return;
      if (!/[가-힣]{2,}/.test(s)) return;
      if (out.indexOf(s) < 0 && out.length < 10) out.push(s);
    }
    lines.forEach(function (l) {
      var m = /^[^:：]{1,14}[:：]\s*(.+)$/.exec(l);
      if (m) push(m[1]);
      if (/(영수증|품명|수량|할인|금액|합계|소계|매출|부가세|봉사료|계산일자|인쇄일자|시간|카드|승인|전화|TEL|사업자)/.test(l)) return;
      var nmOnly = l.replace(/\s+\d[\d,.\s]*원?.*$/, '').trim();
      if (nmOnly && nmOnly !== l) { push(nmOnly); return; }
      push(l);
      var firstTok = l.split(/\s+/).find(function (w) { return /[가-힣]{2,}/.test(w); });
      if (firstTok && firstTok !== l) push(firstTok);
    });
    return out;
  }
  // 🛡️ 보험 피보험자 목록 — 가계부와 따로 관리하는 독립 목록(ins_owners)
  function insOwners() {
    try {
      var raw = JSON.parse(LS.getItem('ins_owners') || 'null');
      if (Array.isArray(raw)) {
        var clean = [];
        raw.forEach(function (x) { var v = String(x == null ? '' : x).trim(); if (v && v !== '공통' && clean.indexOf(v) < 0) clean.push(v); });
        if (clean.length) return clean;
      }
    } catch (e) {}
    var arr = people().slice();
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf('ins_') !== 0 || k === 'ins_owners') continue;
        var o = JSON.parse(LS.getItem(k) || 'null');
        var ow = o && o.owner ? String(o.owner).trim() : '';
        if (ow && ow !== '공통' && arr.indexOf(ow) < 0) arr.push(ow);
      }
    } catch (e2) {}
    return arr.length ? arr : ['사용자 1', '사용자 2'];
  }
  function sanitizeSlug(v, fallback) {
    var raw = String(v == null ? '' : v).normalize('NFKC')
      .replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 60);
    if (raw) return raw;
    return String(fallback || ('rule_' + base36())).replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60);
  }

  /* ------------------------------------------------------------------
   * 0-a. AI 크레딧 · 일일 사용량 · 디바이스 ID
   * ------------------------------------------------------------------ */
  function creditRaw() {
    var raw = null;
    try { raw = LS.getItem(AI_CREDIT_KEY); } catch (e) {}
    if (raw == null || raw === '') return null;
    var n = Number(raw);
    if (!isFinite(n)) return null;
    return Math.max(0, Math.floor(n));
  }
  function creditBalance() {
    var n = creditRaw();
    if (n === null) {
      // 첫 설치/가입: 무료 체험 크레딧 10장을 한 번만 지급 (서버 ANDROID_ID 기록으로 재설치 중복 차단)
      if (LS.getItem(AI_CREDIT_TRIAL_KEY) !== '1') {
        try { LS.setItem(AI_CREDIT_TRIAL_KEY, '1'); } catch (e) {}
        n = FREE_TRIAL_CREDITS;
      } else {
        n = 0;
      }
      try { LS.setItem(AI_TRIAL_BAL_KEY, String(n)); } catch (e) {}
      try { LS.setItem(AI_CREDIT_KEY, String(n)); } catch (e) {}
      try { LS.setItem(AI_TRIAL_DEVICE_KEY, aiDeviceId()); } catch (e) {}
      scheduleTrialSync();
    }
    return n;
  }
  function setCreditBalance(n) {
    var v = Math.max(0, Math.floor(Number(n) || 0));
    try { LS.setItem(AI_CREDIT_KEY, String(v)); } catch (e) {}
    var tb = Number(LS.getItem(AI_TRIAL_BAL_KEY) || 0);
    if (!isFinite(tb) || tb > v) { try { LS.setItem(AI_TRIAL_BAL_KEY, String(v)); } catch (e) {} }
    return v;
  }
  function setTrialBalance(n) {
    var total = creditRaw();
    if (total === null) total = creditBalance();
    var v = Math.max(0, Math.min(Math.floor(Number(n) || 0), total));
    try { LS.setItem(AI_TRIAL_BAL_KEY, String(v)); } catch (e) {}
    return v;
  }
  // 무료 체험 잔여량(서버 평생 10장 중 남은 몫). 총 잔액과 별도로 추적해 광고 충전분과 구분한다.
  function trialBalance() {
    var total = creditBalance();
    var raw = null;
    try { raw = LS.getItem(AI_TRIAL_BAL_KEY); } catch (e) {}
    if (raw == null || raw === '') {
      // 기존(3장 체험) 설치 마이그레이션: 남은 체험 몫을 최대 3장으로 보수적으로 추정
      var legacy = Math.min(total, AI_LEGACY_TRIAL_CREDITS);
      try { LS.setItem(AI_TRIAL_BAL_KEY, String(legacy)); } catch (e) {}
      return legacy;
    }
    var n = Math.floor(Number(raw));
    if (!isFinite(n) || n < 0) n = 0;
    if (n > total) { n = total; try { LS.setItem(AI_TRIAL_BAL_KEY, String(n)); } catch (e) {} }
    return n;
  }
  function addCredits(n) {
    var before = creditBalance();
    var tb = trialBalance();
    var next = setCreditBalance(before + (Math.floor(Number(n) || 0)));
    // 광고 보상은 체험 잔여량이 아니라 총 잔액에만 더한다.
    if (tb > next) setTrialBalance(next);
    return next;
  }
  function dailyUsage() {
    var day = todayIsoLocal();
    try {
      var o = JSON.parse(LS.getItem(AI_DAILY_KEY) || 'null');
      if (o && o.date === day && isFinite(Number(o.count))) {
        return { date: day, count: Math.max(0, Math.floor(Number(o.count))) };
      }
    } catch (e) {}
    return { date: day, count: 0 };
  }
  function setDailyUsage(count, date) {
    var c = Math.max(0, Math.floor(Number(count) || 0));
    try { LS.setItem(AI_DAILY_KEY, JSON.stringify({ date: date || todayIsoLocal(), count: c })); } catch (e) {}
    return c;
  }
  function addDailyUsage(n) {
    var u = dailyUsage();
    u.count = setDailyUsage(u.count + (Number(n) || 0), u.date);
    return u;
  }
  function aiDeviceId() {
    // 1순위: 네이티브 Android ID(Settings.Secure.ANDROID_ID) — 앱 삭제·재설치해도 같은 기기면 동일한 값
    var native = null;
    try { native = LS.getItem(AI_DEVICE_ID_KEY); } catch (e) {}
    if (native) return String(native).slice(0, 80);
    // 2순위(웹 폴백): 가구 동기화 기기 ID
    var d = null;
    try { d = LS.getItem('__sync_device'); } catch (e) {}
    if (!d) {
      d = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { LS.setItem('__sync_device', d); } catch (e) {}
    }
    return String(d).slice(0, 80);
  }
  function nativeDeviceId() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      var plug = (cap.Plugins && cap.Plugins.PocketDeviceId) || null;
      if (!plug && typeof cap.registerPlugin === 'function') {
        try { plug = cap.registerPlugin('PocketDeviceId'); } catch (e) {}
      }
      if (plug && typeof plug.getAndroidId === 'function') {
        return Promise.resolve(plug.getAndroidId());
      }
      if (cap.Plugins && cap.Plugins.PocketDeviceId && typeof cap.Plugins.PocketDeviceId.getAndroidId === 'function') {
        return Promise.resolve(cap.Plugins.PocketDeviceId.getAndroidId());
      }
    } catch (e) {}
    return null;
  }
  var deviceIdentityPromise = null;
  function refreshDeviceIdentity() {
    if (deviceIdentityPromise) return deviceIdentityPromise;
    var p = nativeDeviceId();
    if (!p) {
      try { if (!LS.getItem(AI_DEVICE_SRC_KEY)) LS.setItem(AI_DEVICE_SRC_KEY, 'fallback'); } catch (e) {}
      deviceIdentityPromise = Promise.resolve(aiDeviceId());
      return deviceIdentityPromise;
    }
    deviceIdentityPromise = Promise.resolve(p).then(function (res) {
      var id = '';
      if (typeof res === 'string') id = res;
      else if (res && typeof res.androidId === 'string') id = res.androidId;
      else if (res && typeof res.value === 'string') id = res.value;
      else if (res && typeof res.id === 'string') id = res.id;
      id = String(id || '').replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 64);
      if (!id) return aiDeviceId();
      var prev = null;
      try { prev = LS.getItem(AI_DEVICE_ID_KEY); } catch (e) {}
      try { LS.setItem(AI_DEVICE_ID_KEY, id); LS.setItem(AI_DEVICE_SRC_KEY, 'android_id'); } catch (e) {}
      if (prev !== id) {
        try { LS.removeItem(AI_TRIAL_SYNC_KEY); } catch (e) {}
        try { syncTrialFromServer(true); } catch (e) {}
      }
      return id;
    }).catch(function () { return aiDeviceId(); });
    return deviceIdentityPromise;
  }
  var trialSyncBusy = false;
  var trialSyncAt = 0;
  var trialSyncTimer = null;
  function scheduleTrialSync() {
    if (trialSyncTimer) return;
    trialSyncTimer = setTimeout(function () {
      trialSyncTimer = null;
      try { syncTrialFromServer(true); } catch (e) {}
    }, 0);
  }
  function trialStatusRequest() {
    var url = aiEndpoint();
    if (!/^https?:\/\//i.test(url) || typeof fetch !== 'function') return Promise.resolve(null);
    var cfg = window.APP_CONFIG || {};
    var key = String(cfg.SUPABASE_ANON_KEY || '').trim();
    var headers = { 'Content-Type': 'application/json', 'x-device-id': aiDeviceId() };
    if (key) { headers.apikey = key; headers.Authorization = 'Bearer ' + key; }
    var ctrl = null, timer = null;
    try {
      if (typeof AbortController === 'function') {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 6000);
      }
    } catch (e) {}
    return fetch(url, {
      method: 'POST', headers: headers,
      body: JSON.stringify({ mode: 'trial', deviceId: aiDeviceId() }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.text().then(function (txt) {
        var d = null;
        try { d = JSON.parse(txt); } catch (e) {}
        if (!res.ok || !d || d.ok !== true || !d.trial) return null;
        return d.trial;
      });
    }).catch(function () { if (timer) clearTimeout(timer); return null; });
  }
  function adoptTrialFromServer(trial) {
    if (!trial || typeof trial.remaining !== 'number') return;
    var total = creditBalance();
    var curTrial = trialBalance();
    var adPart = Math.max(0, total - curTrial);
    var granted = (trial.granted == null) ? FREE_TRIAL_CREDITS : Math.max(0, Math.floor(Number(trial.granted) || 0));
    var serverRem = Math.max(0, Math.min(Math.floor(Number(trial.remaining) || 0), granted));
    var nextTrial = Math.min(curTrial, serverRem);
    if (nextTrial !== curTrial) {
      try { LS.setItem(AI_TRIAL_BAL_KEY, String(nextTrial)); } catch (e) {}
      setCreditBalance(adPart + nextTrial);
      try { if (S && (S.view === 'input' || S.view === 'credit')) renderModal(); } catch (e) {}
    }
    try {
      LS.setItem(AI_TRIAL_SYNC_KEY, JSON.stringify({
        deviceId: aiDeviceId(), remaining: nextTrial, granted: granted, used: trial.used, at: Date.now()
      }));
    } catch (e) {}
  }
  function syncTrialFromServer(force) {
    if (trialSyncBusy) return Promise.resolve(null);
    if (!force && trialSyncAt && (Date.now() - trialSyncAt < 30000)) return Promise.resolve(null);
    trialSyncBusy = true;
    return refreshDeviceIdentity().then(trialStatusRequest).then(function (trial) {
      trialSyncBusy = false;
      trialSyncAt = Date.now();
      if (trial) adoptTrialFromServer(trial);
      return trial;
    }).catch(function () { trialSyncBusy = false; return null; });
  }
  function imagesOf() {
    if (S && Array.isArray(S.images)) return S.images;
    return (S && S.image) ? [S.image] : [];
  }
  function syncPrimaryImage() {
    if (!S) return;
    S.image = (Array.isArray(S.images) && S.images.length) ? S.images[0] : null;
  }

  /* ------------------------------------------------------------------
   * 0. UI 주입
   * ------------------------------------------------------------------ */
  function injectStyles() {
    if ($('aiAssistantStyle')) return;
    var st = document.createElement('style');
    st.id = 'aiAssistantStyle';
    st.textContent = [
      '.ai-nav-btn{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;}',
      '.ai-backdrop{z-index:120!important;}',
      '.fridge-recipe-backdrop{z-index:125!important;}',
      '.ai-rules-backdrop{z-index:130!important;}',
      '.ai-sheet{max-width:560px!important;max-height:92vh!important;}',
      // 🛡️ v2.0.8 — 확인 카드 맨 아래(보관 위치 등)가 안드로이드 내비 바에 가리지 않게 안전 여백 확보
      '#aiBackdrop .ai-sheet{padding-bottom:calc(22px + max(env(safe-area-inset-bottom, 0px), var(--pjs-sysnav, 0px)))!important;}',
      '#aiModalBody{padding-bottom:6px;}',
      '.ai-body{display:flex;flex-direction:column;gap:12px;}',
      '.ai-lead{font-size:12.5px;line-height:1.5;color:var(--quiet);}',
      '.ai-error{font-size:12.5px;line-height:1.5;padding:10px 12px;border-radius:12px;background:rgb(217 56 58 / .1);color:var(--red);white-space:pre-line;}',
      '.ai-ok{font-size:12.5px;line-height:1.5;padding:10px 12px;border-radius:12px;background:rgb(24 134 75 / .12);color:var(--green);font-weight:700;}',
      '.ai-card{border:1px solid var(--line);border-radius:16px;padding:12px;background:var(--card);display:flex;flex-direction:column;gap:10px;}',
      '.ai-card-title{display:flex;align-items:center;justify-content:space-between;gap:8px;}',
      '.ai-card-title strong{font-size:13.5px;line-height:1.35;}',
      '.ai-badge{font-size:10.5px;font-weight:800;padding:3px 7px;border-radius:999px;background:var(--fill);color:var(--quiet);white-space:nowrap;}',
      '.ai-badge.search{background:rgb(37 99 235 / .12);color:var(--p1);}',
      '.ai-upload{border:1.5px dashed var(--muted);border-radius:16px;background:var(--fill);padding:16px 12px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;}',
      '.ai-upload strong{font-size:13.5px;}',
      '.ai-upload span{font-size:11.5px;color:var(--quiet);line-height:1.45;}',
      '.ai-preview-img{max-width:100%;max-height:190px;border-radius:12px;border:1px solid var(--line);object-fit:contain;background:#fff;}',
      '.ai-pdf-badge{width:118px;min-height:96px;border-radius:12px;border:1px solid var(--line);background:linear-gradient(135deg,rgb(239 68 68 / .10),rgb(99 102 241 / .10));display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:8px 6px;text-align:center;}',
      '.ai-pdf-badge .ai-pdf-ico{font-size:24px;line-height:1;}',
      '.ai-pdf-badge strong{font-size:11.5px;font-weight:800;line-height:1.25;max-width:100%;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-all;}',
      '.ai-pdf-badge span.ai-pdf-meta{font-size:10.5px;font-weight:700;color:var(--quiet);}',
      '.ai-note{width:100%;min-height:72px;border-radius:12px;border:0;background:var(--fill);color:var(--text);padding:11px 12px;font:inherit;font-size:14px;resize:vertical;outline:none;}',
      '.ai-note:focus{box-shadow:0 0 0 2px var(--key);}',
      '.ai-field{display:flex;flex-direction:column;gap:4px;min-width:0;}',
      '.ai-field > span{font-size:11px;color:var(--quiet);font-weight:700;}',
      '.ai-input{height:38px!important;font-size:13px!important;border-radius:10px!important;padding:0 10px!important;}',
      '.ai-textarea{width:100%;min-height:56px;border-radius:10px;border:0;background:var(--fill);color:var(--text);padding:9px 10px;font:inherit;font-size:12.5px;resize:vertical;outline:none;}',
      '.ai-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:8px;}',
      '.ai-grid-3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;}',
      '.ai-check{display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;padding-top:4px;}',
      '.ai-btn-row{display:flex;gap:8px;align-items:center;}',
      '.ai-btn-row > button{flex:1 1 0;min-width:0;display:inline-flex;align-items:center;justify-content:center;text-align:center;}',
      '.ai-btn-row > button.ai-grow{flex:1 1 0;}',
      '.ai-question-options{display:flex;flex-wrap:wrap;gap:6px;}',
      '.ai-opt{padding:8px 11px;border-radius:999px;border:1.5px solid var(--line);background:var(--card);color:var(--text);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;}',
      '.ai-opt.active{background:var(--key);color:var(--on-key);border-color:var(--key);}',
      '.ai-custom{height:36px!important;font-size:12.5px!important;}',
      '.ai-spinner{width:30px;height:30px;border-radius:50%;border:3px solid var(--fill);border-top-color:var(--key);animation:aiSpin .8s linear infinite;margin:10px auto;}',
      '@keyframes aiSpin{to{transform:rotate(360deg);}}',
      '.ai-center{text-align:center;padding:10px 4px 4px;}',
      '.ai-summary{font-size:13px;line-height:1.55;padding:11px 12px;border-radius:14px;background:var(--fill);color:var(--text);}',
      '.ai-rule-list{display:flex;flex-direction:column;gap:5px;font-size:11.5px;line-height:1.45;color:var(--quiet);}',
      '.ai-rule-list div{padding-left:10px;position:relative;}',
      '.ai-rule-list div::before{content:"•";position:absolute;left:0;color:var(--p1);}',
      '.ai-rule-item{border:1px solid var(--line);border-radius:14px;padding:11px;display:flex;flex-direction:column;gap:7px;}',
      '.ai-rule-item code{font-size:10.5px;color:var(--faint);word-break:break-all;}',
      '.ai-sources{display:flex;flex-direction:column;gap:4px;font-size:11.5px;}',
      '.ai-sources a{color:var(--p1);text-decoration:underline;overflow-wrap:anywhere;}',
      '.ai-success-list{display:flex;flex-direction:column;gap:6px;}',
      '.ai-success-list div{font-size:12.5px;padding:8px 10px;border-radius:10px;background:var(--fill);}',
      '.ai-wallet-hint{font-size:11px;color:var(--amber);}',
      '.ai-step{font-size:11px;font-weight:800;color:var(--p1);letter-spacing:.02em;}',
      '.ai-hybrid-badge{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:800;padding:4px 9px;border-radius:999px;background:linear-gradient(90deg,#F59E0B,#EF4444);color:#fff;letter-spacing:.01em;white-space:nowrap;box-shadow:0 2px 8px rgb(239 68 68 / .28);width:fit-content;}',
      '.ai-hybrid-info{font-size:12px;line-height:1.5;padding:9px 11px;border-radius:12px;background:linear-gradient(90deg,rgb(245 158 11 / .14),rgb(99 102 241 / .12));color:var(--text);border:1px solid rgb(245 158 11 / .28);}',
      '.ai-badge.ocr{background:rgb(16 185 129 / .16);color:#047857;}',
      '.ai-badge.ai{background:rgb(99 102 241 / .14);color:#4338CA;}',
      '.ai-badge.warn{background:rgb(245 158 11 / .18);color:#B45309;}',
      '.ai-ocr-box{font-size:11.5px;line-height:1.5;white-space:pre-wrap;word-break:break-all;background:var(--fill);border-radius:10px;padding:9px 10px;max-height:120px;overflow:auto;color:var(--text);}',
      '.ai-ocr-details{font-size:12px;}',
      '.ai-ocr-details summary{cursor:pointer;font-weight:700;color:var(--quiet);}',
      '.ai-progress{height:8px;border-radius:999px;background:var(--fill);overflow:hidden;margin:6px 0;}',
      '.ai-progress > i{display:block;height:100%;width:0%;background:linear-gradient(90deg,#F59E0B,#10B981);transition:width .2s;}',
      '.ai-credit-box{border:1px solid rgb(99 102 241 / .22);border-radius:14px;padding:9px 10px;background:linear-gradient(90deg,rgb(99 102 241 / .08),rgb(16 185 129 / .08));display:flex;flex-direction:column;gap:7px;}',
      '.ai-credit-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}',
      '.ai-credit-row strong{font-size:13px;}',
      '.ai-credit-ad{display:flex;flex-direction:column;align-items:stretch;gap:5px;width:100%;min-width:0;}',
      '.ai-credit-ad .btn-soft{flex:0 0 auto;width:100%;max-width:100%;box-sizing:border-box;white-space:nowrap;justify-content:center;text-align:center;}',
      '.ai-credit-sub{font-size:11px;color:var(--quiet);line-height:1.4;}',
      '.ai-thumb-grid{display:flex;gap:8px;overflow-x:auto;padding-bottom:2px;}',
      '.ai-thumb{display:flex;flex-direction:column;gap:5px;align-items:center;min-width:118px;max-width:150px;}',
      '.ai-thumb .ai-preview-img{width:118px;height:96px;object-fit:cover;}',
      '.fridge-recipe-steps{margin:0;padding-left:18px;font-size:12.5px;line-height:1.6;color:var(--text);display:flex;flex-direction:column;gap:2px;}',
      // 🍎 포괄 품목 1탭 구체화 칩 — 파스텔 칩 + 눌림 키감
      '.ai-refine{border:1px dashed var(--line);border-radius:12px;padding:9px 10px;background:var(--fill);display:flex;flex-direction:column;gap:7px;}',
      '.ai-refine-q{font-size:12px;font-weight:800;color:var(--text);}',
      '.ai-refine-chips{display:flex;flex-wrap:wrap;gap:6px;}',
      '.ai-chip{appearance:none;border:1px solid var(--line);background:#fff;color:var(--text);font:inherit;font-size:12px;font-weight:800;padding:7px 11px;border-radius:999px;cursor:pointer;box-shadow:0 1px 0 var(--line);transition:transform .08s ease, background .15s ease;}',
      '.ai-chip:active{transform:scale(.94);background:var(--key);color:var(--on-key);}',
      '.ai-chip small{font-weight:700;opacity:.65;font-size:10.5px;margin-left:3px;}',
      // 📖 입력 화면 도움말 접힘
      '.ai-help{border:1px solid var(--line);border-radius:12px;padding:8px 11px;background:var(--fill);}',
      '.ai-help summary{cursor:pointer;font-size:12px;font-weight:800;color:var(--p1);list-style:none;}',
      '.ai-help summary::-webkit-details-marker{display:none;}',
      '.ai-help[open] summary{margin-bottom:7px;}',
      '.ai-help .ai-lead{font-size:11.5px;margin-top:5px;}',
      '.ai-note-row{display:flex;gap:8px;align-items:stretch;}',
      '.ai-note-row .ai-note{flex:1 1 auto;min-width:0;}',
      '.ai-mic-btn{flex:0 0 48px;width:48px;min-width:48px;height:auto;min-height:48px;border-radius:14px;border:1px solid var(--line);background:#fff;display:flex;align-items:center;justify-content:center;font-size:20px;cursor:pointer;box-shadow:0 1px 0 var(--line);}',
      '.ai-mic-btn:active{transform:scale(.94);background:var(--key);}',
      '.ai-mic-btn.vi-listening{background:rgb(217 56 58 / .14);color:var(--red);border-color:rgb(217 56 58 / .55);box-shadow:0 0 0 3px rgb(217 56 58 / .14);}',
      '.ai-sub-chips{display:flex;gap:6px;justify-content:center;flex-wrap:wrap;}',
      '.ai-sub-chip{appearance:none;border:1px solid var(--line);background:#fff;color:var(--quiet);font:inherit;font-size:11.5px;font-weight:800;padding:7px 11px;border-radius:999px;cursor:pointer;}',
      '.ai-sub-chip:active{transform:scale(.95);background:var(--fill);}',
      '.ai-btn-row .ai-primary{flex:1.6 1 0!important;}',
      // ✨ v2.0.4 — [✨ 바로 읽기]를 시트 하단 고정 푸터 바로 올려 스크롤 0번에 1탭
      '.ai-sticky-footer{position:sticky;bottom:0;z-index:6;background:var(--card);padding:10px 0 calc(6px + max(env(safe-area-inset-bottom, 0px), var(--pjs-sysnav, 0px)));margin-top:2px;margin-bottom:0;box-shadow:0 -10px 12px -10px rgba(15,23,42,.16);}',
      // 🧾 v2.0.10 (#22) — AI 사진·캡처 자동 입력 모달의 [닫기][✨ 바로 읽기] 고정 하단 바가 '2. 감자에게 시키기' 칸·버튼을 가리지 않게 하단 패딩·스크롤 여유 확보
      '#aiBackdrop .ai-sheet{scroll-padding-bottom:calc(84px + max(env(safe-area-inset-bottom, 0px), var(--pjs-sysnav, 0px)));}',
      '#aiModalBody:has(#aiInputActionBar){padding-bottom:14px;}',
      '#aiInputActionBar{overflow:visible;}',
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureModals() {
    if ($('aiBackdrop')) return;
    var holder = document.createElement('div');
    holder.innerHTML =
      '<div class="sheet-backdrop ai-backdrop" id="aiBackdrop">' +
        '<div class="sheet ai-sheet" role="dialog" aria-modal="true" aria-labelledby="aiModalTitle">' +
          '<div class="sheet-head" style="align-items:flex-start;gap:8px;">' +
            '<div style="display:flex;flex-direction:column;gap:5px;min-width:0;">' +
              '<h3 class="sheet-title" id="aiModalTitle">📸 AI 사진·캡처 자동 입력</h3>' +
              '<span class="ai-hybrid-badge" id="aiHybridBadge">⚡ 반반 버전 · 무료 OCR + AI</span>' +
            '</div>' +
            '<button type="button" class="icon-btn" id="aiCloseXBtn" aria-label="닫기" style="color:var(--text)">✕</button>' +
          '</div>' +
          '<div id="aiModalBody" class="ai-body"></div>' +
        '</div>' +
      '</div>' +
      '<div class="sheet-backdrop ai-backdrop ai-rules-backdrop" id="aiRulesBackdrop">' +
        '<div class="sheet ai-sheet" role="dialog" aria-modal="true" aria-labelledby="aiRulesTitle">' +
          '<div class="sheet-head">' +
            '<h3 class="sheet-title" id="aiRulesTitle">🧠 학습된 우리집 규칙</h3>' +
            '<button type="button" class="icon-btn" id="aiRulesCloseXBtn" aria-label="닫기" style="color:var(--text)">✕</button>' +
          '</div>' +
          '<div id="aiRulesBody" class="ai-body"></div>' +
        '</div>' +
      '</div>' +
      '<div class="sheet-backdrop ai-backdrop fridge-recipe-backdrop" id="fridgeRecipeBackdrop">' +
        '<div class="sheet ai-sheet" role="dialog" aria-modal="true" aria-labelledby="fridgeRecipeTitle">' +
          '<div class="sheet-head">' +
            '<h3 class="sheet-title" id="fridgeRecipeTitle">🍳 남은 재료 제미나이 레시피 추천</h3>' +
            '<button type="button" class="icon-btn" id="fridgeRecipeCloseXBtn" aria-label="닫기" style="color:var(--text)">✕</button>' +
          '</div>' +
          '<div id="fridgeRecipeBody" class="ai-body"></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(holder);
    els.aiBackdrop = $('aiBackdrop');
    els.aiBody = $('aiModalBody');
    els.rulesBackdrop = $('aiRulesBackdrop');
    els.rulesBody = $('aiRulesBody');
    els.recipeBackdrop = $('fridgeRecipeBackdrop');
    els.recipeBody = $('fridgeRecipeBody');

    $('aiCloseXBtn').addEventListener('click', function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} closeAssistant(); });
    els.aiBackdrop.addEventListener('click', function (ev) { if (ev.target === els.aiBackdrop) closeAssistant(); });
    // 🚫 v1.0.215 #43199 — 당겨서 닫기(sheet-pull)는 작성 중 내용이 있으면 닫히지 않게: pull 이 backdrop/닫기버튼을 클릭해도 closeAssistant 가 확인창으로 막는다
    $('aiRulesCloseXBtn').addEventListener('click', closeRules);
    els.rulesBackdrop.addEventListener('click', function (ev) { if (ev.target === els.rulesBackdrop) closeRules(); });
    $('fridgeRecipeCloseXBtn').addEventListener('click', closeFridgeRecipe);
    els.recipeBackdrop.addEventListener('click', function (ev) { if (ev.target === els.recipeBackdrop) closeFridgeRecipe(); });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (els.recipeBackdrop && els.recipeBackdrop.classList.contains('open')) closeFridgeRecipe();
      else if (els.rulesBackdrop && els.rulesBackdrop.classList.contains('open')) closeRules();
      else if (els.aiBackdrop && els.aiBackdrop.classList.contains('open')) closeAssistant();
    });
  }

  function ensureButtons() {
    // 상단 탭의 🧠 학습 규칙 · 📸 AI 사진·캡처 자동 입력은 index.html 의 정식 상단 탭
    // (data-hub="ai_rules" / "ai_capture")으로 편입되어 ✏️ 상부 메뉴 수정에서 순서·이름·숨김을 바꿀 수 있다.
    // 여기서는 중복 버튼을 새로 만들지 않고, 혹시 index.html 핸들러가 없을 때만 클릭을 연결해 둔다.
    var rulesTab = document.querySelector('#hubNav .hub-tab[data-hub="ai_rules"]');
    if (rulesTab && !rulesTab.dataset.aiBound) {
      rulesTab.dataset.aiBound = '1';
      if (typeof rulesTab.onclick !== 'function') rulesTab.addEventListener('click', openRules);
    }
    var aiTab = document.querySelector('#hubNav .hub-tab[data-hub="ai_capture"]');
    if (aiTab && !aiTab.dataset.aiBound) {
      aiTab.dataset.aiBound = '1';
      if (typeof aiTab.onclick !== 'function') aiTab.addEventListener('click', openAssistant);
    }
    // 🐱 v2.0.2 — 탭 상단 중복 AI 입력 버튼 제거: 사진·영수증·문서는 단일 만능 「감자집사」 바의 [📷 카메라] 1곳으로 통일
    var heroRight = document.querySelector('#hubLedger .hero-top > div:last-child');
    var oldHeroAi = $('openAiHeroBtn'); if (oldHeroAi && oldHeroAi.parentNode) oldHeroAi.parentNode.removeChild(oldHeroAi);
  }

  /* ------------------------------------------------------------------
   * 1. 모달 열기 / 그리기
   * ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------
   * 📝 v1.0.215 #43199 — 작성 중 실수 닫힘 방지 + 임시저장(draft)
   *   · 사진·문서·메모 중 하나라도 있으면 배경 터치/당겨 닫기로 바로 닫지 않는다
   *   · ✕·뒤로가기·Escape → "작성 중인 내용을 버릴까요?" 확인(임시저장하고 닫기 / 버리고 닫기 / 계속 작성)
   *   · 작성 중 내용은 localStorage(pjs_ai_draft_v1)에 자동 임시저장 → 다시 열면 이어 쓰기 · 저장 성공 후 자동 삭제
   * ------------------------------------------------------------------ */
  var AI_DRAFT_KEY = 'pjs_ai_draft_v1';
  var _aiDraftTimer = null;
  function aiHasDraftContent() {
    try { return !!((S && S.note && String(S.note).trim()) || (S && Array.isArray(S.images) && S.images.length) || (S && Array.isArray(S.docs) && S.docs.length)); } catch (e) { return false; }
  }
  function aiSaveDraftNow() {
    // 💾 v2.0.10 (#25) — 미저장 스캔·AI 등록이 있으면 기기 로컬에 자동 임시 저장 (상품 1건마다 · 수정·영수증 업로드 포함)
    try { scanDraftAutosaveNow(); } catch (eSd0) {}
    try {
      if (!aiHasDraftContent()) { try { localStorage.removeItem(AI_DRAFT_KEY); } catch (e0) {} return; }
      if (S && (S.view === 'success' || S.view === 'ocr_loading' || S.view === 'loading')) return;
      var imgs = (S.images || []).slice(0, 9).map(function (im) { return { dataUrl: im.dataUrl, thumb: im.thumb || '', name: im.name || '', mimeType: im.mimeType || '', isPdf: !!im.isPdf, w: im.w, h: im.h, kind: im.kind }; });
      var payload = { note: String(S.note || ''), images: imgs, at: Date.now() };
      try { localStorage.setItem(AI_DRAFT_KEY, JSON.stringify(payload)); }
      catch (eQuota) { try { localStorage.setItem(AI_DRAFT_KEY, JSON.stringify({ note: payload.note, images: [], at: Date.now() })); } catch (e2) {} }
    } catch (e) {}
  }
  function aiScheduleDraft() { try { clearTimeout(_aiDraftTimer); _aiDraftTimer = setTimeout(aiSaveDraftNow, 250); } catch (e) {} }
  function aiClearDraft() { try { localStorage.removeItem(AI_DRAFT_KEY); } catch (e) {} try { clearTimeout(_aiDraftTimer); } catch (e2) {} }
  function aiReadDraft() { try { var d = JSON.parse(localStorage.getItem(AI_DRAFT_KEY) || 'null'); return (d && (String(d.note || '').trim() || (d.images && d.images.length))) ? d : null; } catch (e) { return null; } }
  function closeAiDiscardDialog() { var el = $('aiDiscardConfirm'); if (el && el.parentNode) el.parentNode.removeChild(el); }
  function aiAskDiscard() {
    closeAiDiscardDialog();
    aiSaveDraftNow();
    var wrap = document.createElement('div');
    wrap.id = 'aiDiscardConfirm';
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:rgb(15 23 42 / .5);display:flex;align-items:center;justify-content:center;padding:18px;';
    wrap.innerHTML = '<div style="width:100%;max-width:330px;background:#fff;border-radius:18px;padding:16px 14px 12px;box-shadow:0 18px 50px rgb(0 0 0 / .25);color:#16241e;font-family:inherit;">' +
      '<div id="aiDiscardTitle" style="font-size:15px;font-weight:900;line-height:1.4;">📝 작성 중인 내용을 버릴까요?</div>' +
      '<div style="margin-top:6px;font-size:12.5px;line-height:1.5;color:#4E625A;">임시저장하면 다음에 열었을 때 이어서 쓸 수 있어요.</div>' +
      '<div style="display:flex;flex-direction:column;gap:7px;margin-top:12px;">' +
      '<button type="button" class="btn-primary" id="aiDiscardKeep" style="height:42px;font-size:13.5px;border-radius:12px;">📝 임시저장하고 닫기</button>' +
      '<button type="button" class="btn-soft" id="aiDiscardDrop" style="height:40px;font-size:13px;border-radius:12px;">🗑️ 버리고 닫기</button>' +
      '<button type="button" class="btn-soft accent" id="aiDiscardStay" style="height:40px;font-size:13px;border-radius:12px;">← 계속 작성</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    $('aiDiscardKeep').onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} aiSaveDraftNow(); closeAiDiscardDialog(); aiDoClose(); };
    $('aiDiscardDrop').onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} aiClearDraft(); closeAiDiscardDialog(); try { S.note = ''; S.images = []; S.docs = []; } catch (e1) {} aiDoClose(); };
    $('aiDiscardStay').onclick = function (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {} closeAiDiscardDialog(); };
    wrap.addEventListener('click', function (ev) { if (ev.target === wrap) closeAiDiscardDialog(); });
  }

  /** 🧾 v2.0.10 (#22) — 고정 하단 바([닫기][✨ 바로 읽기])가 ‘2. 감자에게 시키기’ 입력칸을 가리지 않게 스크롤을 보정한다 */
  function ensureAiInputNoteVisible() {
    try {
      if (!els.aiBackdrop || !els.aiBackdrop.classList.contains('open')) return;
      var sheet = els.aiBackdrop.querySelector('.sheet'); var bar = $('aiInputActionBar'); var note = $('aiNoteInput');
      if (!sheet || !bar || !note) return;
      var field = note.closest ? (note.closest('.ai-field') || note) : note;
      var br = bar.getBoundingClientRect(), fr = field.getBoundingClientRect();
      if (fr.bottom > br.top - 8) { sheet.scrollTop += Math.ceil(fr.bottom - br.top + 12); }
    } catch (e) {}
  }
  function openAssistant() {
    var fresh = initialState();
    Object.keys(fresh).forEach(function (k) { S[k] = fresh[k]; });
    S.mcEditing = null; S.alertMerge = null; S.alertMergeChoice = ''; S.receiptContinueOffer = null;
    // 📝 v1.0.215 #43199 — 임시저장해 둔 작성 내용이 있으면 이어서 불러오기
    var dr = aiReadDraft();
    if (dr && S.view === 'input') {
      try {
        S.note = String(dr.note || '');
        if (Array.isArray(dr.images) && dr.images.length) { S.images = dr.images; syncPrimaryImage(); }
        S.notice = S.notice || '📝 작성 중이던 내용을 불러왔어요.';
      } catch (eDr) {}
    }
    renderModal();
    els.aiBackdrop.classList.add('open');
    // 🧾 v2.0.10 (#22) — 열자마자 입력칸이 하단 바에 가리지 않게 스크롤 보정
    try { setTimeout(ensureAiInputNoteVisible, 40); setTimeout(ensureAiInputNoteVisible, 220); } catch (eNoteVis) {}
  }
  function aiDoClose() {
    closeAiDiscardDialog();
    if (els.aiBackdrop) els.aiBackdrop.classList.remove('open');
    try { if (S.view === 'ocr_loading' && window.WooriFreeOCR) window.WooriFreeOCR.terminate(); } catch (e) {}
    // 🔓 v2.0.5 — AI 모달을 닫을 때 스크롤 잠금·감자 메뉴를 반드시 정리
    try { if (typeof window.resetScrollLock === 'function') window.resetScrollLock(); } catch (eSl) {}
    try { if (typeof window.closeFabMenu === 'function') window.closeFabMenu(); } catch (eFm) {}
  }
  /** force=true 면 확인 없이 닫기(저장 성공 후 등) · 기본은 작성 내용이 있으면 확인창 */
  function closeAssistant(force) {
    force = (force === true);
    try { if (!force && S && S.view !== 'success' && aiHasDraftContent()) { aiAskDiscard(); return; } } catch (eG) {}
    if (force) aiClearDraft();
    aiDoClose();
  }
  // 사진 등록 버튼(📷 영수증·📷 사진 등록·📷 캡쳐 등)에서 고른 사진을 바로 모달에 채워 연다.
  function openAssistantWithFile(file) {
    openAssistant();
    if (!file) return;
    if (window.WooriDocReader && typeof window.WooriDocReader.isDocFile === 'function' && window.WooriDocReader.isDocFile(file)) { addFiles([file]); return; }
    if (!/^image\//i.test(file.type || 'image/')) return;
    S.error = '';
    S._loadingFiles = true;
    S.view = 'loading';
    renderModal();
    compressImageFile(file).then(function (img) {
      S._loadingFiles = false;
      S.images = [img];
      syncPrimaryImage();
      S.error = '';
      S.view = 'input';
      renderModal();
    }).catch(function () {
      S._loadingFiles = false;
      S.error = '사진을 읽지 못했어요. 다른 사진(JPG·PNG)으로 다시 시도해 주세요.';
      S.view = 'input';
      renderModal();
    });
  }
  function openAssistantWithNoteAndFile(file, note, opts) {
    openAssistantWithFile(file);
    S.note = String(note || '');
    try { S.forceMode = (opts && opts.forceMode) ? String(opts.forceMode) : ''; } catch (e0) {}
    try { if (S && S.view === 'input') renderModal(); } catch (e) {}
  }
  /** 🐱 감자 말풍선 «직접 묻기»·질문 라우팅 — 메모를 채워 열고 바로 0원 로컬(→ 필요 시 AI)로 답한다 */
  function openAssistantWithText(text) {
    openAssistant();
    S.note = String(text || '');
    try { if ($('aiNoteInput')) $('aiNoteInput').value = S.note; } catch (e0) {}
    if (S.note.trim()) setTimeout(function () { try { analyzeInput(false); } catch (e) {} }, 40);
  }
  function resetToInput() {
    var keepNote = S.note;
    S.view = 'input'; S.image = null; S.images = []; S.docs = []; S.note = keepNote; S.error = ''; S.notice = '';
    S.result = null; S.questions = []; S.answerMap = {}; S.answerLog = [];
    S.actions = []; S.applied = null;
    S.ruleCommands = null; S.aiRuleCommands = null; S.ruleResults = null;
    S.ocrText = ''; S.ocrConfidence = 0; S.ocrProgress = 0;
    S.mcEditing = null; S.alertMerge = null; S.alertMergeChoice = ''; S.receiptContinueOffer = null; S.recoveredFromSummary = false;
    renderModal();
  }

  function renderModal() {
    if (!els.aiBody) return;
    // 🛡️ v2.0.4 — 사진·문서가 1장이라도 담겨 있으면 '사진·문서를 고르거나 메모를 입력해 주세요.' 빨간 안내문은 절대 표시하지 않는다(상태 동기화)
    try { if (S.error === EMPTY_INPUT_ERR && canAnalyze()) S.error = ''; } catch (e0) {}
    if (S.view === 'input') { els.aiBody.innerHTML = htmlInput(); bindInput(); }
    else if (S.view === 'loading') { els.aiBody.innerHTML = htmlLoading(); }
    else if (S.view === 'credit') { els.aiBody.innerHTML = htmlCreditGate(); bindCreditGate(); }
    else if (S.view === 'ocr_loading') { els.aiBody.innerHTML = htmlOcrLoading(); }
    else if (S.view === 'ocr_low') { els.aiBody.innerHTML = htmlOcrLow(); bindOcrLow(); }
    else if (S.view === 'confirm_one') { els.aiBody.innerHTML = htmlConfirmOne(); bindConfirmOne(); }
    else if (S.view === 'multi_check') { els.aiBody.innerHTML = htmlMultiCheck(); bindMultiCheck(); }
    else if (S.view === 'questions') { els.aiBody.innerHTML = htmlQuestions(); bindQuestions(); }
    else if (S.view === 'preview') { try { decoratePreviewActions(); } catch (eDec) {} els.aiBody.innerHTML = htmlPreview(); bindPreview(); }
    else if (S.view === 'rule_done') { els.aiBody.innerHTML = htmlRuleDone(); bindRuleDone(); }
    else if (S.view === 'success') { els.aiBody.innerHTML = htmlSuccess(); bindSuccess(); }
    else if (S.view === 'command_done') { els.aiBody.innerHTML = htmlCommandDone(); bindCommandDone(); }
    else if (S.view === 'answer') { els.aiBody.innerHTML = htmlAnswer(); bindAnswer(); }
    else { els.aiBody.innerHTML = htmlInput(); bindInput(); }
    // 📝 v1.0.215 #43199 — 작성 중 내용 자동 임시저장 (성공 화면이면 저장 안 함)
    try { if (S.view !== 'success') aiScheduleDraft(); } catch (eDs) {}
    // 📹 v1.0.219 — 실시간 스캔 [📸 찰칵]·[✅ 완료]에서 넘어온 프레임은 같은 3층 파이프라인으로 바로 이어 읽는다
    if (S.view === 'input') { try { consumePendingAutoRun(); } catch (ePar) {} }
    // ✕ v2.0.8 — AI 확인 카드 품목명 칸 안 ✕ 비우기 버튼 (voice-input 의 🎤 래퍼가 생길 때까지 몇 번 재시도)
    if (S.view === 'preview') {
      try {
        attachNameClearButtons();
        if (window.requestAnimationFrame) requestAnimationFrame(function () { attachNameClearButtons(); });
        setTimeout(function () { attachNameClearButtons(); }, 120);
        setTimeout(function () { attachNameClearButtons(); }, 360);
        setTimeout(function () { attachNameClearButtons(true); }, 700);
      } catch (eNc) {}
    }
  }
  /** ✕ v2.0.8 — 품목명 입력칸 안에 ✕ 한 번에 비우기 버튼을 붙인다 (voice-input 의 🎤 랩생이 생긴 뒤 그 안에 넣는다) */
  function attachNameClearButtons(force) {
    try {
      if (!els.aiBody) return;
      els.aiBody.querySelectorAll('input[data-act-name-input="1"]').forEach(function (inp) {
        var wrap = inp.closest('.vi-wrap');
        if (!wrap) { if (!force) return; wrap = inp.parentElement; }
        if (!wrap) return;
        if (wrap.querySelector(':scope > .ai-name-clear')) return;
        Array.prototype.forEach.call(els.aiBody.querySelectorAll('.ai-name-clear'), function (b) { if (b.parentElement !== wrap) { try { b.remove(); } catch (eRm) {} } });
        wrap.classList.add('ai-name-host');
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'ai-name-clear'; b.setAttribute('data-act-name-clear', '1');
        b.setAttribute('aria-label', '품목명 한 번에 비우기'); b.title = '품목명 한 번에 비우기'; b.textContent = '✕';
        wrap.appendChild(b);
      });
    } catch (e) {}
  }
  function consumePendingAutoRun() {
    var mode = '';
    try { mode = String(window.__pjsPendingAutoRun || ''); } catch (e0) { mode = ''; }
    if (!mode) return;
    // 🛡️ v2.0.4 — 파일 압축·첨부가 끝나기 전에 자동 실행하면 '사진·문서를 고르거나…' 오류가 남는다 → 로딩 중이면 기다렸다가 실행
    if (S && S._loadingFiles) return;
    try { window.__pjsPendingAutoRun = ''; } catch (e1) {}
    var ln = ''; try { ln = String(window.__pjsPendingLiveNote || ''); window.__pjsPendingLiveNote = ''; } catch (e2) {}
    if (ln && !String(S.note || '').trim()) { S.note = ln; try { var ta = $('aiNoteInput'); if (ta) ta.value = ln; } catch (e3) {} }
    setTimeout(function () {
      try {
        if (mode === 'ai') { analyzeInput(false); return; }
        if (tryDirectLiveScanResult()) return;
        runSmartRead();
      } catch (e4) {}
    }, 30);
  }
  /* ------------------------------------------------------------------
   * 📹 v2.0.5 — 실시간 스캔 [✅ 완료] 결과 직행 (재OCR 0회)
   *   · 단일 상품(바코드·상품명·소비기한) → 즉시 냉장·식재료 미리보기
   *   · 다중 상품 묶음(2건↑) / 영수증 연속 스캔 품목 → 체크박스 목록(multi_check)
   *   · 영수증 자동 인지 → 가계부 지출 미리보기
   * ------------------------------------------------------------------ */
  function tryDirectLiveScanResult() {
    var F = window.WooriFreeOCR; if (!F || typeof F.buildLiveScanProductResult !== 'function') return false;
    var hint = null; try { hint = window.__pjsLiveScanHint || null; } catch (e0) {}
    var ms = ''; try { ms = String(window.__pjsLiveScanMode || ''); } catch (em) {}
    var ctx = null;
    // 1) 영수증 연속 상품 스캔 — 영수증 품목 체크리스트 기반
    if (hint && Array.isArray(hint.continueItems) && hint.continueItems.length) {
      window.__pjsLiveScanHint = null;
      ctx = buildContext();
      var cActs = [];
      hint.continueItems.forEach(function (it, i) {
        var rPrice = Math.max(0, Math.round(Number(it.price) || 0));
        var h2 = { name: it.name || it.receiptName || ('상품 ' + (i + 1)), date: it.expiry || '', barcode: it.barcode || '', price: rPrice, noteTag: (it.barcode ? '🏷️ 바코드 ' + it.barcode : '🧾 영수증 연속 스캔') + (it.receiptName && it.receiptName !== it.name ? ' · 영수증 품목: ' + it.receiptName : ''), summaryPrefix: '' };
        var r2 = null; try { r2 = F.buildLiveScanProductResult(h2, '', ctx, todayIsoLocal()); } catch (e1) {}
        if (r2 && r2.actions && r2.actions[0]) {
          var a = r2.actions[0]; a._include = (it.checked !== false); a._fromReceiptContinue = true; a._receiptItemName = it.receiptName || it.name;
          if (it.barcode && a.data) a.data.barcode = it.barcode;
          if (it.expiry && a.data) a.data.expiry = it.expiry;
          // 🧾 v2.0.11 (#32) — 오늘 영수증 줄과 짝맞춘 실제 단가만 반영 (바코드에 가격 고정 금지)
          if (rPrice > 0 && a.data) { a.data.price = rPrice; a._priceSource = 'receipt'; if (String(a.data.note || '').indexOf('🧾 영수증 금액') < 0) a.data.note = (a.data.note ? a.data.note + ' · ' : '') + '🧾 영수증 금액 ' + rPrice.toLocaleString('ko-KR') + '원'; }
          cActs.push(a);
        }
      });
      if (cActs.length) {
        var resC = { ok: true, source: 'free_ocr', provider: 'FREE_OCR', cost: 0, summary: '🧾 영수증 연속 상품 스캔 — 영수증 품목 ' + cActs.length + '개를 확인하고 체크한 것만 저장하세요.', confidence: 88, confidenceLevel: 'high', lowReason: '', needsAi: false, actions: cActs, questions: [], rules: [], sources: [], ocrText: String(hint.mergedText || ''), note: '', parsed: { amount: 0, merchant: '', date: todayIsoLocal(), category: '기타', method: '기타', who: people()[0] || '사용자 1', receiptItems: [], receiptItemCounts: { total: 0, fridge: 0, pantry: 0, other: 0 } }, liveScanContinue: true, liveScanMulti: cActs.length >= 2 };
        finishOcrResult(resC, 0);
        return true;
      }
      return false;
    }
    // 2) 다중 상품 묶음(2건↑) → 체크박스 목록
    if (hint && Array.isArray(hint.bundles) && hint.bundles.length >= 2) {
      window.__pjsLiveScanHint = null;
      ctx = buildContext();
      var bActs = [];
      hint.bundles.forEach(function (b, i) {
        var hb = { name: b.name || '', date: b.date || '', barcode: b.barcode || '', barcodeItem: b.barcodeItem || null, noteTag: b.barcode ? ('🏷️ 바코드 ' + b.barcode) : '📹 실시간 스캔', summaryPrefix: '' };
        var rb = null; try { rb = F.buildLiveScanProductResult(hb, '', ctx, todayIsoLocal()); } catch (e2) {}
        if (rb && rb.actions && rb.actions[0]) {
          var ab = rb.actions[0];
          if (b.barcode && ab.data) ab.data.barcode = b.barcode;
          bActs.push(ab);
        }
      });
      if (bActs.length) {
        var resB = { ok: true, source: 'free_ocr', provider: 'FREE_OCR', cost: 0, summary: '📹 실시간 스캔 상품 ' + bActs.length + '개 — 맞는 것만 체크해서 한 번에 저장하세요.', confidence: 85, confidenceLevel: 'high', lowReason: '', needsAi: false, actions: bActs, questions: [], rules: [], sources: [], ocrText: String(hint.mergedText || ''), note: '', parsed: { amount: 0, merchant: '', date: todayIsoLocal(), category: '기타', method: '기타', who: people()[0] || '사용자 1', receiptItems: [], receiptItemCounts: { total: 0, fridge: 0, pantry: 0, other: 0 } }, liveScanMulti: true };
        finishOcrResult(resB, 0);
        return true;
      }
      return false;
    }
    // 3) 단일 상품 — 바코드(+상품명/소비기한) 확정 시 재OCR 없이 즉시 냉장·식재료 미리보기
    if (hint && hint.productOnly && (hint.barcode || hint.name || hint.date || hint.expiry || (hint.slots && (hint.slots.name || hint.slots.expiry || hint.slots.barcode)))) {
      window.__pjsLiveScanHint = null;
      ctx = buildContext();
      var hd = hint;
      if (!hd.name && hd.slots && hd.slots.name) hd.name = hd.slots.name;
      if (!hd.date && hd.slots && hd.slots.expiry) hd.date = hd.slots.expiry;
      if (!hd.barcode && hd.slots && hd.slots.barcode) hd.barcode = hd.slots.barcode;
      var resD = null; try { resD = F.buildLiveScanProductResult(hd, S.note || '', ctx, todayIsoLocal()); } catch (e3) {}
      if (resD && resD.actions && resD.actions.length) {
        resD.liveScanDirect = true;
        var firstD = resD.actions[0].data || {};
        var triple = !!(hd.barcode && (hd.name || firstD.name) && (hd.date || hd.expiry));
        resD.tripleConfirmed = triple;
        if (triple) { resD.confidence = 88; resD.confidenceLevel = 'high'; resD.needsAi = false; resD.lowReason = ''; resD.badge = '확실 ✓'; resD.confirmedBy = 'live_scan_triple'; resD.summary = '🏷️ ' + (firstD.name || hd.name || '') + ' · 소비기한 ' + (hd.date || hd.expiry || '') + (hd.barcode ? ' · 바코드 ' + hd.barcode : '') + ' · 0원 실시간 스캔 확정'; }
        else if (resD.actions.length === 1) resD.singleUncertain = true;
        finishOcrResult(resD, 0);
        return true;
      }
      return false;
    }
    // 4) 영수증 자동 인지 → 가계부 지출 미리보기 직행 (재OCR 0)
    if (hint && hint.receiptOnly && hint.mergedText && typeof F.looksLikeReceiptText === 'function' && F.looksLikeReceiptText(hint.mergedText)) {
      ctx = buildContext();
      var resR = null; try { resR = F.buildResult(hint.mergedText, S.note || '', ctx, { ocrConfidence: 85 }); } catch (e4) {}
      var hasTx = !!(resR && (resR.actions || []).some(function (a) { return a && a.kind === 'tx'; }));
      var hasPay = !!(resR && resR.parsed && Number(resR.parsed.amount) > 0 && resR.parsed.merchant);
      if (hasTx || hasPay) {
        window.__pjsLiveScanHint = null;
        resR.liveScanReceipt = true;
        if (resR.confidenceLevel === 'low' && !resR.lowReason) { resR.confidenceLevel = 'medium'; resR.needsAi = false; resR.lowReason = ''; }
        finishOcrResult(resR, 85);
        return true;
      }
      return false;
    }
    return false;
  }

  /* ------------------------------------------------------------------
   * 🗣️ 0원 로컬 파서 → 미이해/복합이면 자동 AI 전환 (전용판 텍스트 입력)
   *    · "앞으로 보람주유소는 차량·유지 변동비로 기억해 줘" 같은 학습 규칙 명령은
   *      WooriAILearningRules 에 직접 추가·수정·삭제하고 피드백 화면을 보여 준다.
   *    · 기록+명령이 섞이면 명령은 저장 버튼을 누를 때 함께 반영한다.
   * ------------------------------------------------------------------ */
  function aiRuleCtx() { return { categories: allCategoryOptions(), methods: METHOD_OPTIONS.slice() }; }
  function normalizeAiRuleCommands(list) {
    if (!Array.isArray(list)) return null;
    var out = [];
    list.forEach(function (rc) {
      if (!rc || typeof rc !== 'object') return;
      var keyword = String(rc.keyword || '').trim();
      if (!keyword) return;
      var action = /delete|삭제|지워|없애|remove/i.test(String(rc.action || '')) ? 'delete' : 'upsert';
      if (action === 'delete') { out.push({ action: 'delete', field: '', keyword: keyword, result: '' }); return; }
      var field = String(rc.field || '').trim();
      var result = String(rc.result == null ? '' : rc.result).trim();
      if (!field || !result) return;
      out.push({ action: 'upsert', field: field, keyword: keyword, result: result });
    });
    return out.length ? out : null;
  }
  function ruleCmdLabel(c) {
    if (!c) return '';
    if (c.action === 'ignore_remove') return '🔕 알림 무시 해제: ' + c.keyword + ' (다시 자동 기록)';
    if (c.field === 'ignore_notif' || c.field === 'no_notif' || c.field === 'notif_ignore') return '🔕 알림 기록 무시: ' + c.keyword + (c.note ? ' (' + c.note + ')' : '');
    if (c.action === 'delete') return '🧠 학습 규칙 지움: ' + c.keyword;
    var res = c.field === 'fixed' ? (c.result === '1' ? '고정비' : '변동비') : (c.field === 'no_stock' ? '재고에 넣지 않음' : String(c.result || ''));
    if (c.field === 'tab') res = ({ 'fridge:freezer': '🧊 냉동', 'fridge:fridge': '🧊 냉장', 'pantry': '📦 팬트리', 'med': '💊 약·영양제', 'subs': '🔁 구독·고정비', 'gamja': '🐾 반려동물', 'car': '🚗 차량' })[c.result] || c.result;
    return '🧠 ' + c.keyword + ' → ' + res;
  }

  function isLocalConfident(res) {
    if (!res || res.cancel) return false;
    var p = res.parsed || {};
    if (!(p.amount > 0) || !p.merchant) return false;
    if (!Array.isArray(res.actions) || !res.actions.length) return false;
    return res.confidenceLevel === 'high' || p.categoryByRule === true || (Array.isArray(p.keywords) && p.keywords.length > 0);
  }

  function preAnalyzePersonalText(txt) {
    var L = window.WooriAILearningRules;
    var cmd = (L && typeof L.interpretCommand === 'function') ? L.interpretCommand(txt, aiRuleCtx()) : null;
    var recordText = String(txt || '').trim();
    if (cmd && cmd.hasCommand) {
      var residual = String(cmd.residualText || '').trim();
      if (!residual) {
        var applied = L.applyCommands(cmd.commands, aiRuleCtx());
        S.ruleResults = L.describeResults(applied);
        S.ruleCommands = null; S.aiRuleCommands = null;
        S.view = 'rule_done';
        renderModal();
        try { if (window.WooriAIApp && window.WooriAIApp.reloadAll) window.WooriAIApp.reloadAll(); } catch (e) {}
        try { if (window.HouseSync && typeof window.HouseSync.push === 'function') window.HouseSync.push(); } catch (e2) {}
        return { done: true };
      }
      S.ruleCommands = cmd.commands;
      recordText = residual;
      S.note = recordText;
      try { var ta = $('aiNoteInput'); if (ta) ta.value = recordText; } catch (e3) {}
    } else {
      S.ruleCommands = null;
    }
    // 0차-b: 🐱 감자 두뇌 (0원 로컬) — 조회·수정·삭제·이동·복합·사진·유통기한
    if (handleGamjaNote(recordText)) return { done: true };
    // 0차-a: 🗣️ 말로 앱 기능·설정 제어 (0원 로컬) — 규칙 명령 다음, 기록 파서보다 먼저 확인
    if (handleNoteAppCommands(txt)) return { done: true };
    // 복합 문장(여러 항목·다른 탭 품목·이체 등)은 바로 AI로 — 0원 로컬은 단순 한 줄만
    try {
      if (window.WooriQuickRecord && typeof window.WooriQuickRecord.isComplexText === 'function' && window.WooriQuickRecord.isComplexText(recordText)) return { done: false };
    } catch (eCx) {}
    // 1차: 0원 로컬 파서 (무료 OCR 규칙 엔진)
    var F = window.WooriFreeOCR;
    if (!F || typeof F.buildResult !== 'function') return { done: false };
    var res = null;
    try { res = F.buildResult('', recordText, buildContext(), { ocrConfidence: null }); } catch (e4) { res = null; }
    if (!res) return { done: false };
    if (res.cancel) {
      S.result = res; S.ocrText = ''; S.ocrConfidence = 0; S.actions = []; S.questions = [];
      S.view = 'ocr_low';
      renderModal();
      return { done: true };
    }
    if (isLocalConfident(res)) {
      finishOcrResult(res, 0);
      if (S.actions.length) { S.view = 'preview'; renderModal(); }   // ⚡ 0원 로컬 결과 미리보기로 즉시
      return { done: true };
    }
    // 2차: 확신이 낮거나 복합 문장 → 이대로 AI로 자동 전환 (아래 analyzeInput 이 AI 호출)
    return { done: false };
  }

  /* ------------------------------------------------------------------
   * 🐱 감자 두뇌 (0원 로컬) — 조회·길잡이·수정·삭제·복합·사진·유통기한
   *    어느 탭·어느 입구에서든 같은 두뇌를 거친다. 못 잡은 문장은 AI 문맥 해석으로 이어진다.
   * ------------------------------------------------------------------ */
  function openGamjaPhotoChoice(intent) {
    var old = document.getElementById('aiCommandConfirm'); if (old) old.remove();
    var wrap = document.createElement('div');
    wrap.id = 'aiCommandConfirm';
    wrap.className = 'ai-confirm-backdrop';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(15,32,26,.42);display:flex;align-items:center;justify-content:center;padding:18px;';
    wrap.innerHTML = '<div class="ai-confirm-card" style="width:100%;max-width:360px;background:#FFFFFF;border-radius:20px;padding:18px 16px 14px;box-shadow:0 18px 50px rgba(15,32,26,.25);font-family:inherit;color:#16241E;">' +
      '<div id="aiPhotoChoiceTitle" style="font-size:15.5px;font-weight:900;line-height:1.35;">📷 사진 촬영이나 캡처 이미지가 필요해 보여요!</div>' +
      '<div style="font-size:12px;line-height:1.5;color:#4E625A;margin-top:6px;">어떻게 올릴까요? 사진 권한은 직접 고를 때만 쓰여요.</div>' +
      '<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">' +
        '<button type="button" class="btn-primary" id="aiPhotoCamBtn" style="height:48px;font-size:13.5px;font-weight:800;border-radius:12px;">📸 카메라로 바로 찍기</button>' +
        '<button type="button" class="btn-soft accent" id="aiPhotoGalBtn" style="height:48px;font-size:13.5px;font-weight:800;border-radius:12px;">🖼️ 캡처·앨범에서 고르기</button>' +
        '<button type="button" class="btn-soft" id="aiPhotoCancelBtn" style="height:40px;font-size:13px;border-radius:12px;">취소</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    var cam = document.getElementById('aiPhotoCamBtn'), gal = document.getElementById('aiPhotoGalBtn'), can = document.getElementById('aiPhotoCancelBtn');
    var close = function () { try { wrap.remove(); } catch (e) {} };
    if (cam) cam.onclick = function () { var inp = document.getElementById('gamjaCameraInput'); if (inp) inp.click(); close(); };
    if (gal) gal.onclick = function () { var inp = document.getElementById('gamjaGalleryInput'); if (inp) inp.click(); close(); };
    if (can) can.onclick = close;
    wrap.onclick = function (e) { if (e.target === wrap) close(); };
  }
  /** 🐾 반려동물 이름 ↔ 식재료 이름 — 1탭 선택 팝업 (고른 결과는 내 기기 ai-learning-rules에만 저장) */
  function openGamjaContextChoice(intent) {
    var old = document.getElementById('aiCommandConfirm'); if (old) old.remove();
    var wrap = document.createElement('div');
    wrap.id = 'aiCommandConfirm';
    wrap.className = 'ai-confirm-backdrop';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(15,32,26,.42);display:flex;align-items:center;justify-content:center;padding:18px;';
    wrap.innerHTML = '<div class="ai-confirm-card" style="width:100%;max-width:360px;background:#FFFFFF;border-radius:20px;padding:18px 16px 14px;box-shadow:0 18px 50px rgba(15,32,26,.25);font-family:inherit;color:#16241E;">' +
      '<div id="aiContextChoiceTitle" style="font-size:15px;font-weight:900;line-height:1.35;">🐾 ‘' + esc(String(intent.name || '')) + '’ — 반려동물일까요, 식재료일까요?</div>' +
      '<div style="font-size:12px;line-height:1.5;color:#4E625A;margin-top:6px;">고른 대로 기억해 두고 다음부터는 문맥으로 알아들어요. 이 선택은 내 기기에만 저장되고 공동 사전에는 보내지 않아요.</div>' +
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px;">' +
        '<button type="button" class="btn-primary" id="aiCtxPetBtn" style="height:48px;font-size:13.5px;font-weight:800;border-radius:12px;">🐾 반려동물</button>' +
        '<button type="button" class="btn-soft accent" id="aiCtxFoodBtn" style="height:48px;font-size:13.5px;font-weight:800;border-radius:12px;">🥬 식재료</button>' +
      '</div>' +
      '<button type="button" class="btn-soft" id="aiCtxCancelBtn" style="height:40px;font-size:13px;border-radius:12px;width:100%;margin-top:8px;">취소</button></div>';
    document.body.appendChild(wrap);
    function pick(route) {
      try { if (window.WooriGamjaBrain && WooriGamjaBrain.savePetRoute) WooriGamjaBrain.savePetRoute(intent.name, route); } catch (e) {}
      try { wrap.remove(); } catch (e2) {}
      S.note = intent.text || S.note;
      try { if ($('aiNoteInput')) $('aiNoteInput').value = S.note; } catch (e3) {}
      setTimeout(function () { try { analyzeInput(false); } catch (e4) {} }, 30);
    }
    var bp = document.getElementById('aiCtxPetBtn'), bf = document.getElementById('aiCtxFoodBtn'), bc = document.getElementById('aiCtxCancelBtn');
    if (bp) bp.onclick = function () { pick('pet'); };
    if (bf) bf.onclick = function () { pick('fridge'); };
    if (bc) bc.onclick = function () { try { wrap.remove(); } catch (e5) {} };
    wrap.onclick = function (e) { if (e.target === wrap) { try { wrap.remove(); } catch (e6) {} } };
  }
  function handleGamjaNote(txt) {
    if (!window.WooriGamjaBrain) return false;
    var intent = null;
    try { intent = window.WooriGamjaBrain.interpret(String(txt || '')); } catch (e0) { intent = null; }
    if (!intent || !intent.kind || intent.kind === 'none') return false;
    if (intent.kind === 'actions') {
      S.result = { source: 'free_ocr', summary: '🐱 감자가 0원으로 나눠 적었어요', actions: intent.actions, questions: [] };
      S.actions = intent.actions || []; S.questions = []; S.error = '';
      S.view = 'preview'; renderModal(); return true;
    }
    var res = null;
    try { res = window.WooriGamjaBrain.execute(intent); } catch (e1) { res = null; }
    if (!res) return false;
    try { if (window.WooriGamjaBrain && WooriGamjaBrain.pushChat) WooriGamjaBrain.pushChat('user', String(txt || '')); } catch (eC) {}
    if (res.needsPhotoChoice || intent.kind === 'photo') { openGamjaPhotoChoice(intent); return true; }
    if (res.needsContextChoice || intent.kind === 'context-ask') { openGamjaContextChoice({ name: res.stateName || intent.name, text: intent.text || String(txt || '') }); return true; }
    if (intent.kind === 'answer' || intent.kind === 'guide') {
      S.answerResult = { icon: res.icon || '🐱', title: res.title || '', lines: res.lines || [] };
      S.view = 'answer'; S.error = ''; renderModal();
      if (res.tab && window.WooriAppHooks && WooriAppHooks.switchHub) { try { WooriAppHooks.switchHub(res.tab); } catch (eS) {} }
      if (res.focusSel) setTimeout(function () { try { var el = document.querySelector(res.focusSel); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); } catch (eF) {} }, 140);
      return true;
    }
    S.view = 'command_done';
    S.commandResult = { icon: res.icon || '✨', label: res.title || '', message: res.message || ((res.lines || []).join(' · ')), learned: false, source: 'local' };
    renderModal();
    return true;
  }
  function htmlAnswer() {
    var a = S.answerResult || {};
    return '<div class="ai-step">🐱 감자 · 0원 로컬 조회</div>' +
      '<div class="ai-card" id="aiAnswerCard"><div class="ai-card-title"><strong>' + esc((a.icon || '🐱') + ' ' + (a.title || '')) + '</strong></div>' +
      '<div class="ai-rule-list">' + (a.lines || []).map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '</div></div>' +
      '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiAnswerNewBtn" style="height:42px;font-size:13.5px;">다른 내용 입력</button><button type="button" class="btn-primary ai-grow" id="aiAnswerCloseBtn" style="height:42px;font-size:13.5px;">닫기</button></div>';
  }
  function bindAnswer() {
    var back = $('aiAnswerNewBtn'); if (back) back.addEventListener('click', resetToInput);
    var close = $('aiAnswerCloseBtn'); if (close) close.addEventListener('click', closeAssistant);
  }

  function htmlRuleDone() {
    return '<div class="ai-step">🧠 학습 규칙 반영</div>' +
      '<div class="ai-card"><div class="ai-card-title"><strong>🗣️ 말·글로 지시한 규칙을 기억했어요</strong></div>' +
      '<div class="ai-rule-list">' + (S.ruleResults || []).map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</div></div>' +
      '<div class="ai-lead">앞으로 이 가게·품목은 기억한 대로 AI 없이 0원으로 분류·기록해요.</div>' +
      '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiRuleDoneBackBtn" style="height:42px;font-size:13.5px;">다른 내용 입력</button><button type="button" class="btn-primary ai-grow" id="aiRuleDoneCloseBtn" style="height:42px;font-size:13.5px;">닫기</button></div>';
  }
  function bindRuleDone() {
    var back = $('aiRuleDoneBackBtn'); if (back) back.addEventListener('click', resetToInput);
    var close = $('aiRuleDoneCloseBtn'); if (close) close.addEventListener('click', closeAssistant);
  }

  function htmlError() {
    if (!S.error) return '';
    // 🛡️ v2.0.4 — 사진·문서가 담겨 있는데 '고르거나 메모를 입력해 주세요.'가 뜨는 모순은 절대 금지
    if (canAnalyze() && S.error === EMPTY_INPUT_ERR) return '';
    var extras = (S.view === 'input')
      ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">' +
          '<button type="button" class="btn-soft accent" id="aiErrVoiceBtn" style="height:34px;font-size:12px;padding:0 10px;border-radius:10px;">🎙️ 말로 알려주기</button>' +
          '<button type="button" class="btn-soft" id="aiErrManualBtn" style="height:34px;font-size:12px;padding:0 10px;border-radius:10px;">✏️ 직접 입력하기</button>' +
        '</div>'
      : '';
    return '<div class="ai-error"><div>' + esc(S.error) + '</div>' + extras + '</div>';
  }
  function htmlNotice() {
    return S.notice ? '<div class="ai-ok" id="aiNotice">' + esc(S.notice) + '</div>' : '';
  }

  function canAnalyze() { return !!(imagesOf().length || docsOf().length || String(S.note || '').trim()); }

  function creditStatusHtml() {
    var bal = creditBalance();
    var u = dailyUsage();
    if (isPersonal()) {
      return '<div class="ai-credit-box" id="aiCreditStatus">' +
        '<div class="ai-credit-row">' +
          '<span class="ai-badge ai">🏠 전용판 · 무제한</span>' +
          '<strong id="aiCreditBalance">♾️ AI 무제한</strong>' +
          '<span class="ai-credit-sub" id="aiCreditDaily">광고 0개 · 무료 체험 10장 제한 없음 · 하루 사용 제한 없음</span>' +
        '</div>' +
        '<span class="ai-credit-sub" id="aiCreditTrialNote" style="text-align:center;">⚡ 무료 OCR은 0원 무제한 · ✨ AI 정밀 분석도 전용판은 무제한으로 열려 있어요.</span>' +
      '</div>';
    }
    return '<div class="ai-credit-box" id="aiCreditStatus">' +
      '<div class="ai-credit-row">' +
        '<span class="ai-badge ai">✨ AI 크레딧</span>' +
        '<strong id="aiCreditBalance">남은 AI 분석 ' + bal + '장</strong>' +
        '<span class="ai-credit-sub" id="aiCreditDaily">오늘 ' + u.count + '/' + AI_DAILY_LIMIT + '장 사용</span>' +
      '</div>' +
      '<div class="ai-credit-row ai-credit-ad" id="aiCreditAdRow">' +
        '<button type="button" class="btn-soft accent" id="aiWatchAdBtn" style="height:38px;font-size:12.5px;padding:0 12px;width:100%;white-space:nowrap;justify-content:center;">📺 광고 보고 +' + AI_AD_REWARD_CREDITS + '장 충전</button>' +
        '<span class="ai-credit-sub" id="aiCreditAdNote" style="text-align:center;">광고 1편 = AI 최대 ' + AI_AD_REWARD_CREDITS + '장 · ⚡ 무료 OCR은 0원 무제한</span>' +
        '<span class="ai-credit-sub" id="aiCreditTrialNote" style="text-align:center;">🎁 첫 설치 1회 무료 체험 ' + FREE_TRIAL_CREDITS + '장 제공 (동일 기기 재설치 시 중복 지급 제한) · 무료 체험 남은 ' + trialBalance() + '장</span>' +
      '</div>' +
    '</div>';
  }

  function docTrayHtml() {
    var docs = docsOf();
    if (!docs.length) return '';
    return '<div class="ai-thumb-grid" id="aiDocGrid">' + docs.map(function (d, i) {
      return '<div class="ai-thumb" data-ai-doc-idx="' + i + '">' +
        '<div class="ai-pdf-badge" data-ai-pdf="doc-' + i + '"><span class="ai-pdf-ico">' + docIconOf(d.kind) + '</span><strong>' + esc(d.name || '문서') + '</strong><span class="ai-pdf-meta">' + esc(String(d.kind || '').toUpperCase()) + ' · ' + formatFileSize(d.size) + ' · ⚡ 0원</span></div>' +
        '<button type="button" class="btn-soft" data-ai-doc-remove="' + i + '" style="height:30px;font-size:11.5px;color:var(--red);padding:0 8px;">문서 빼기</button>' +
      '</div>';
    }).join('') + '</div>';
  }

  function photoTrayHtml() {
    var imgs = imagesOf();
    var docs = docsOf();
    var accept = (window.WooriDocReader && window.WooriDocReader.DOC_ACCEPT) || 'image/*,.pdf,application/pdf,.xlsx,.xls,.csv,.html,.htm,.txt,.hwpx,.docx';
    if (!imgs.length && !docs.length) {
      return '<label class="ai-upload" for="aiFileInput"><span style="font-size:26px;">📷</span><strong>카메라 촬영 · 갤러리 사진 · 결제 캡처 · PDF·엑셀·CSV·HTML·TXT·HWPX 문서 선택</strong><span>' + (isPersonal()
        ? '영수증, 결제 화면, 제품 라벨, 약통, 보험증권, 전월세 계약서 PDF·한글·엑셀 명세서<br>⚡ 0원 자동 읽기: PDF 최대 20쪽 · 엑셀/CSV/HTML/TXT/HWPX 수백 건 일괄 · ✨ AI 정밀 분석도 무제한'
        : '영수증, 결제 화면, 제품 라벨, 약통, 보험증권, 계약서 PDF·카드/은행 명세서 엑셀·CSV·HTML·TXT·HWPX<br>⚡ 0원 자동 읽기: PDF 최대 20쪽 · 엑셀/CSV/HTML/TXT/HWPX 수백 건 일괄 · ✨ AI 정밀 분석은 사진 10장·PDF 3쪽까지') + '</span></label><input type="file" id="aiFileInput" accept="' + esc(accept) + '" multiple style="display:none;">' +
        '<div id="aiBarcodeTip" style="font-size:11.5px;font-weight:800;line-height:1.45;background:#EEF7F2;border:1px solid #BCE0CE;border-radius:10px;padding:7px 10px;margin-top:7px;color:#14513A;word-break:keep-all;box-sizing:border-box;">💡 바코드 한 번만 비추면 0.1초에 정확히 알고, 앞면까지 기억해 다음엔 말 안 해도 척척 알아봐요!</div>';
    }
    var imgHtml = imgs.length ? ('<div class="ai-thumb-grid">' + imgs.map(function (im, i) {
      var isPdf = isPdfItem(im);
      var body;
      if (isPdf) {
        var meta = [];
        if (im.pages > 0) meta.push(im.pages + '쪽');
        meta.push(formatFileSize(im.size));
        body = '<div class="ai-pdf-badge" data-ai-pdf="' + i + '"><span class="ai-pdf-ico">📄</span><strong>' + esc(im.name || '문서.pdf') + '</strong><span class="ai-pdf-meta">' + esc(meta.join(' · ')) + '</span></div>';
      } else {
        body = '<img class="ai-preview-img" src="' + esc(im.dataUrl) + '" alt="선택한 사진 ' + (i + 1) + '">';
      }
      return '<div class="ai-thumb" data-ai-idx="' + i + '">' + body +
        '<button type="button" class="btn-soft" ' + (i === 0 ? 'id="aiRemoveImgBtn" ' : '') + 'data-ai-remove="' + i + '" style="height:30px;font-size:11.5px;color:var(--red);padding:0 8px;">' + (isPdf ? 'PDF 빼기' : '사진 빼기') + '</button>' +
      '</div>';
    }).join('') + '</div>') : '';
    return imgHtml + docTrayHtml() +
      '<div class="ai-btn-row" id="aiPickRow" style="justify-content:stretch;gap:8px;flex-wrap:nowrap;margin-top:8px;">' +
        '<label class="btn-soft" id="aiPickMoreLbl" style="flex:1 1 0;min-width:0;height:40px;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0 6px;border-radius:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-sizing:border-box;">다른 사진·문서 고르기<input type="file" id="aiFileInput2" accept="' + esc(accept) + '" multiple hidden></label>' +
        '<button type="button" class="btn-soft" id="aiLiveScanBtn2" style="flex:1 1 0;min-width:0;height:40px;font-size:12px;font-weight:800;padding:0 6px;border-radius:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-sizing:border-box;">📹 바로 스캔</button>' +
      '</div>' +
      '<div style="display:flex;justify-content:center;margin-top:6px;"><span class="ai-credit-sub" id="aiPhotoCount">' + imgs.length + (isPersonal() ? '장 담김' : '/' + AI_MAX_PHOTOS + '장 담김') + (docs.length ? ' · 문서 ' + docs.length + '개' : '') + '</span></div>';
  }

  function htmlInput() {
    var imgs = imagesOf();
    var docs = docsOf();
    var pdf = hasPdf();
    var dis = canAnalyze() ? '' : 'disabled style="opacity:.45;"';
    var cost = Math.max(1, totalUnits(imgs));
    var sumTxt = attachmentSummary(imgs);
    var personal = isPersonal();
    var hasDocFiles = docs.length > 0;
    var docBits = [];
    if (sumTxt) docBits.push(sumTxt);
    if (hasDocFiles) docBits.push('문서 ' + docs.length + '개(' + docsSummary() + ')');
    var attachTxt = docBits.join(' · ');
    var voiceIco = (window.WooriUiChips && typeof window.WooriUiChips.icon === 'function') ? window.WooriUiChips.icon('tool_voice', { size: 18 }) + ' ' : '';
    var ocrLabel = hasDocFiles
      ? ('⚡ 0원 자동 읽기 (PDF 20쪽·엑셀/CSV 일괄) · ' + docs.length + '개')
      : (pdf ? '📄 PDF → ✨ AI 정밀 분석' : '⚡ 무료 OCR (0원)');
    return '' +
      '<div class="ai-step">사진·문서 올리기 · 말/글로 시키기 · 바로 읽기</div>' +
      creditStatusHtml() +
      htmlNotice() +
      '<div class="ai-help" id="aiInputHelp"><div style="font-size:12px;font-weight:800;color:var(--p1);margin-bottom:6px;">1. 사진·문서 올리기</div>' +
      photoTrayHtml() +
      (attachTxt ? '<div class="ai-lead" id="aiAttachSummary" style="margin-top:6px;">첨부: ' + esc(attachTxt) + ' · ' + (isPersonal() ? '<b>🏠 전용판 AI 무제한</b>' : (hasDocFiles ? '<b>⚡ 0원 자동 읽기</b>는 크레딧 0장 · ✨ AI는 필요 크레딧 <b>' + cost + '장</b>' : '필요 크레딧 <b>' + cost + '장</b>')) + '</div>' : '') +
      '</div>' +
      '<div class="ai-field"><span>2. 감자에게 시키기 (말 🎤 / 글)</span>' +
        '<div class="ai-note-row">' +
          '<textarea class="ai-note" id="aiNoteInput" data-vi-skip="1" data-vi-own-mic="#aiNoteMicBtn" placeholder="예: 어제 농협에서 내 카드로 샀어, 냉동실에 넣어 줘" maxlength="2000">' + esc(S.note) + '</textarea>' +
          '<button type="button" class="ai-mic-btn" id="aiNoteMicBtn" aria-label="말로 입력" title="말로 입력">🎤</button>' +
        '</div>' +
      '</div>' +
      htmlError() +
      (hasDocFiles ? '<div class="ai-hybrid-info" id="aiDocNotice"><b>⚡ 0원 자동 읽기</b> — PDF 최대 <b>20쪽</b> · 엑셀/CSV/HTML/TXT/HWPX <b>수백 건 일괄</b> 처리(폰 안에서만 · API 0 · 크레딧 0).</div>' : (pdf ? '<div class="ai-hybrid-info" id="aiPdfNotice">' + (personal
        ? '📄 <b>PDF 서류</b>는 여러 쪽을 자동으로 나눠 분석해 한 번에 정리해요 (최대 20쪽 · 20MB)'
        : '📄 <b>PDF 서류</b>는 ⚡ 0원 자동 읽기(최대 20쪽) 또는 ✨ AI 정밀 분석(최대 3쪽 · 3MB 이하) 중 선택할 수 있어요.') + '</div>' : '')) +
      '<details class="ai-help" id="aiInputHelpDetails"><summary>▶ 도움말 보기</summary>' +
        '<div class="ai-lead">✨ <b>바로 읽기</b>는 사진·문서를 0원 OCR로 먼저 읽고, 결제금액·핵심 정보를 못 찾거나 실물 사진이면 알아서 ✨ AI 정밀 분석으로 이어 읽어요.</div>' +
        '<div class="ai-lead" id="aiTransferHint">💸 은행 이체 알림·메모(<b>“아내에게 50만원 보냄”</b>, <b>“OO에게 30만원 이체”</b>)는 지출이 아닌 <b>이체(예산 제외)</b>로 자동 구분해요.</div>' +
        '<div class="ai-lead">⚡ 무료 OCR·0원 자동 읽기는 파일을 폰 안에서만 읽어요(인터넷·API 비용 0원 · 크레딧 차감 없음). ✨ AI 정밀 분석은 사진·PDF를 AI로 보내요. 저장 전에 탭·항목·금액을 직접 고칠 수 있고, <b>[확인 및 저장]</b>을 눌러야만 실제로 저장돼요.</div>' +
      '</details>' +
      // 🧾 v2.0.10 (#22) — 고정 하단 바([닫기][✨ 바로 읽기])를 도움말 아래 맨 마지막에 둬서 '2. 감자에게 시키기' 칸·버튼을 절대 가리지 않는다
      '<div class="ai-btn-row ai-sticky-footer" id="aiInputActionBar">' +
        '<button type="button" class="btn-soft" id="aiCloseBtn" style="height:44px;font-size:14px;flex:0 0 88px!important;">닫기</button>' +
        '<button type="button" class="btn-primary ai-grow ai-primary" id="aiOcrBtn" style="height:44px;font-size:14px;" ' + dis + '>✨ 바로 읽기</button>' +
      '</div>';
  }

  function addFiles(files) {
    files = Array.prototype.slice.call(files || []);
    if (!files.length) return;
    // 📹 v1.0.219 — 실시간 스캔에서 넘어온 프레임은 기존 첨부를 비우고 새로 담는다
    if (window.__pjsLiveScanReplaceImages) { try { window.__pjsLiveScanReplaceImages = false; S.images = []; S.docs = []; } catch (eR0) {} }
    S.error = '';
    S.notice = '';
    // 📄 6종 문서(PDF·엑셀·CSV·HTML·TXT·HWPX·DOCX) → ⚡ 0원 자동 읽기 목록으로 분리 (AI 사진 3장·PDF 3쪽 제한과 무관)
    var DR = window.WooriDocReader;
    var docFiles = [], imgFiles = [];
    files.forEach(function (f) {
      if (DR && typeof DR.isDocFile === 'function' && DR.isDocFile(f)) docFiles.push(f);
      else imgFiles.push(f);
    });
    var docAdded = 0, docOverflow = false;
    if (docFiles.length && DR) {
      var curDocs = docsOf().slice();
      var DOC_MAX_FILES = 20;
      docFiles.forEach(function (f) {
        var kind = DR.kindOf(f);
        if (!kind) return;
        if (curDocs.length >= DOC_MAX_FILES) { docOverflow = true; return; }
        curDocs.push({ id: 'doc_' + base36(), name: f.name || ('문서.' + kind), size: Number(f.size) || 0, kind: kind, file: f });
        docAdded++;
      });
      S.docs = curDocs;
    }
    if (docAdded) {
      S.notice = '📄 문서 ' + docAdded + '개를 담았어요 — ⚡ 0원 자동 읽기로 폰 안에서 바로 정리해요 (PDF 최대 ' + FREE_DOC_PDF_MAX_PAGES + '쪽 · 엑셀/CSV/HTML/TXT/HWPX 수백 건 일괄).';
    }
    if (docOverflow) S.error = '문서는 한 번에 최대 20개까지 담을 수 있어요.';
    if (!imgFiles.length) {
      if (docAdded || docOverflow) { S.view = 'input'; renderModal(); return; }
      S.error = '지원하지 않는 파일 형식이에요 (.pdf · .xlsx · .xls · .csv · .html · .txt · .hwpx · .docx · 사진)'; S.view = 'input'; renderModal(); return;
    }
    files = imgFiles;
    var cur = imagesOf();
    var cap = maxPhotos();
    var room = cap - cur.length;
    if (files.length > room) {
      if (room <= 0) {
        S.error = isPersonal()
          ? '한 번에 최대 ' + cap + '개까지 담을 수 있어요. (지금 ' + cur.length + '개 담김)'
          : '사진은 최대 ' + AI_MAX_PHOTOS + '장까지 담을 수 있어요. (지금 ' + cur.length + '장 담김)';
        renderModal();
        return;
      }
      S.error = (cur.length === 0)
        ? (isPersonal() ? '한 번에 AI 분석은 최대 ' + cap + '개까지예요. 선택한 ' + files.length + '개 중 처음 ' + room + '개만 담았어요.' : '한 번에 AI 분석은 최대 ' + AI_MAX_PHOTOS + '장까지예요. 선택한 ' + files.length + '장 중 처음 ' + room + '장만 담았어요.')
        : (isPersonal() ? '최대 ' + cap + '개까지 담을 수 있어요. ' + files.length + '개 중 ' + room + '개만 더 담았어요.' : '사진은 최대 ' + AI_MAX_PHOTOS + '장까지 담을 수 있어요. ' + files.length + '장 중 ' + room + '장만 더 담았어요.');
      files = files.slice(0, room);
    }
    var keepError = S.error;
    if (docAdded) S.notice = '📄 문서 ' + docAdded + '개를 담았어요 — ⚡ 0원 자동 읽기로 폰 안에서 바로 정리해요 (PDF 최대 ' + FREE_DOC_PDF_MAX_PAGES + '쪽 · 엑셀/CSV/HTML/TXT/HWPX 수백 건 일괄).';
    S._loadingFiles = true;
    S.view = 'loading';
    els.aiBody.innerHTML = '<div class="ai-center"><div class="ai-spinner"></div><div class="ai-lead">파일 ' + files.length + '개를 준비하는 중…</div></div>';
    Promise.all(files.map(function (f) { return isPdfFile(f) ? readPdfFile(f) : compressImageFile(f); })).then(function (imgs) {
      return Promise.all(imgs.map(function (im) {
        if (isPdfItem(im)) return Promise.resolve(im);
        return makePhotoThumb(im.dataUrl, 128).then(function (t) { if (t) im.thumb = t; return im; });
      }));
    }).then(function (imgs) {
      var curImgs = imagesOf();
      if (isPersonal()) {
        // 🏠 전용판: PDF 3쪽 제한 없음 — 대신 PDF 1회 20쪽 · 20MB, 사진 9장까지 (서버 상한에 맞춰 자동 분할 호출)
        var all = curImgs.concat(imgs);
        var photoN = all.filter(function (x) { return !isPdfItem(x); }).length;
        var pdfPages = all.reduce(function (s, x) { return s + (isPdfItem(x) ? pdfUnitPages(x) : 0); }, 0);
        if (photoN > AI_MAX_PHOTOS_PERSONAL) {
          S._loadingFiles = false;
          S.error = '전용판 사진은 한 번에 최대 ' + AI_MAX_PHOTOS_PERSONAL + '장까지 담을 수 있어요. (지금 ' + photoN + '장)';
          S.view = 'input'; renderModal(); return;
        }
        if (pdfPages > AI_MAX_PDF_PAGES_PERSONAL) {
          S._loadingFiles = false;
          S.error = '전용판은 PDF를 한 번에 최대 ' + AI_MAX_PDF_PAGES_PERSONAL + '쪽까지 분석할 수 있어요. (지금 ' + pdfPages + '쪽 담김)';
          S.view = 'input'; renderModal(); return;
        }
        S._loadingFiles = false;
        S.images = all;
        syncPrimaryImage();
        S.error = (keepError === EMPTY_INPUT_ERR && canAnalyze()) ? '' : keepError;
        S.view = 'input';
        renderModal();
        return;
      }
      // 📄 비용 방어(스토어판): 사진 1장 + PDF 1쪽 = 1장 — 총 3장(쪽)을 넘으면 첨부를 받지 않는다.
      if (totalUnits(curImgs) + totalUnits(imgs) > AI_MAX_PHOTOS) {
        S._loadingFiles = false;
        S.error = AI_PAGE_LIMIT_MSG;
        S.view = 'input';
        renderModal();
        return;
      }
      S._loadingFiles = false;
      S.images = curImgs.concat(imgs).slice(0, AI_MAX_PHOTOS);
      syncPrimaryImage();
      S.error = (keepError === EMPTY_INPUT_ERR && canAnalyze()) ? '' : keepError;
      S.view = 'input';
      renderModal();
    }).catch(function (err) {
      S._loadingFiles = false;
      var code = String(err && err.message || '');
      if (code === 'pdf_too_large') {
        S.error = isPersonal()
          ? 'PDF는 최대 20MB까지 올릴 수 있어요 (파일을 나누거나 압축해서 다시 시도해 주세요).'
          : 'PDF는 1회 최대 3쪽(3MB)까지만 분석할 수 있어요 (핵심 페이지만 캡처하거나 나눠 올려 주세요).';
      } else {
        S.error = isPersonal()
          ? '파일을 읽지 못했어요. 다른 사진(JPG·PNG)이나 PDF(20MB 이하)로 다시 시도해 주세요.'
          : '파일을 읽지 못했어요. 다른 사진(JPG·PNG)이나 PDF(3MB 이하)로 다시 시도해 주세요.';
      }
      S.view = 'input';
      renderModal();
    });
  }

  var adRequestBusy = false;
  function watchRewardedAdForCredit() {
    if (adRequestBusy) return Promise.resolve({ rewarded: false, busy: true });
    adRequestBusy = true;
    if (S) S.error = '';
    var p;
    try {
      if (typeof window.requestRewardedAd === 'function') p = window.requestRewardedAd(AI_AD_PLACEMENT);
      else p = Promise.resolve({ rewarded: true, placement: AI_AD_PLACEMENT, source: 'stub' });
    } catch (e) { p = Promise.resolve(false); }
    return Promise.resolve(p).then(function (res) {
      adRequestBusy = false;
      if (res === false || (res && res.rewarded === false)) {
        if (S) { S.error = '광고를 끝까지 보지 않으면 크레딧이 충전되지 않아요.'; renderModal(); }
        return { rewarded: false };
      }
      var bal = addCredits(AI_AD_REWARD_CREDITS);
      if (S) {
        S.error = '';
        S.notice = '📺 광고 보상으로 AI 크레딧 +' + AI_AD_REWARD_CREDITS + '장을 충전했어요. (남은 AI 분석 ' + bal + '장)';
        S.lastAdReward = { credits: AI_AD_REWARD_CREDITS, balance: bal, placement: AI_AD_PLACEMENT, source: (res && res.source) || 'stub' };
        S.view = 'input';
        renderModal();
      }
      return { rewarded: true, credits: AI_AD_REWARD_CREDITS, balance: bal, source: (res && res.source) || 'stub' };
    }).catch(function () {
      adRequestBusy = false;
      if (S) { S.error = '광고를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'; renderModal(); }
      return { rewarded: false };
    });
  }

  function htmlCreditGate() {
    var imgs = imagesOf();
    var need = Math.max(1, totalUnits(imgs));
    var bal = creditBalance();
    var u = dailyUsage();
    return '' +
      '<div class="ai-step">✨ AI 정밀 분석 · 크레딧 충전</div>' +
      htmlNotice() + htmlError() +
      '<div class="ai-summary" id="aiCreditGate">' +
        '<div style="font-weight:800;font-size:14px;margin-bottom:6px;">AI 크레딧이 부족해요</div>' +
        '<div>이번 분석: ' + esc(attachmentSummary(imgs) || '첨부 없음') + ' · 필요 크레딧 <b>' + need + '장</b></div>' +
        '<div>남은 AI 분석: <b id="aiGateBalance">' + bal + '장</b> <span class="ai-credit-sub">· 오늘 ' + u.count + '/' + AI_DAILY_LIMIT + '장 사용</span></div>' +
        '<div class="ai-lead" style="margin-top:6px;">리워드 광고 1편을 끝까지 보면 AI 크레딧 <b>+' + AI_AD_REWARD_CREDITS + '장</b>이 충전돼요. (광고 1편 = AI 최대 ' + AI_AD_REWARD_CREDITS + '장 · 사진 1장·PDF 1쪽 = 1장)</div>' +
        '<div class="ai-lead" id="aiGateTrialNote">🎁 첫 설치 1회 무료 체험 ' + FREE_TRIAL_CREDITS + '장 제공 (동일 기기 재설치 시 중복 지급 제한) · 무료 체험 남은 ' + trialBalance() + '장</div>' +
      '</div>' +
      '<button type="button" class="btn-primary" id="aiGateAdBtn" style="height:44px;font-size:14px;">📺 광고 보고 +' + AI_AD_REWARD_CREDITS + '장 충전</button>' +
      '<div class="ai-btn-row">' + (hasPdf()
        ? '<button type="button" class="btn-soft" id="aiGateBackBtn" style="height:40px;font-size:13px;">← 돌아가기</button>'
        : '<button type="button" class="btn-soft" id="aiGateOcrBtn" style="height:40px;font-size:13px;">⚡ 무료 OCR (0원)로 처리</button><button type="button" class="btn-soft" id="aiGateBackBtn" style="height:40px;font-size:13px;">← 돌아가기</button>') + '</div>' +
      '<div class="ai-lead">' + (hasPdf()
        ? '📄 PDF 서류는 이미지 전용 무료 OCR을 쓸 수 없어 ✨ AI 정밀 분석으로만 판독돼요.'
        : '⚡ 결제 캡처·영수증은 무료 OCR(0원)로 크레딧·광고 없이 바로 처리돼요.') + '</div>';
  }
  function bindCreditGate() {
    var ad = $('aiGateAdBtn'); if (ad) ad.addEventListener('click', function () { watchRewardedAdForCredit(); });
    var ocr = $('aiGateOcrBtn'); if (ocr) ocr.addEventListener('click', function () { S.error = ''; S.notice = ''; runFreeOcr(); });
    var back = $('aiGateBackBtn'); if (back) back.addEventListener('click', function () { S.error = ''; S.notice = ''; S.view = 'input'; renderModal(); });
  }

  function bindInput() {
    var evBtn = $('aiErrVoiceBtn'); if (evBtn) evBtn.addEventListener('click', function () {
      var ni = $('aiNoteInput');
      if (ni) {
        try { ni.focus(); } catch (e0) {}
        try {
          if (window.WooriVoiceInput && typeof window.WooriVoiceInput.startOn === 'function') window.WooriVoiceInput.startOn(ni);
          else if (window.WooriVoiceInput && typeof window.WooriVoiceInput.startFor === 'function') window.WooriVoiceInput.startFor(ni, { force: true });
        } catch (e1) {}
      }
    });
    var emBtn = $('aiErrManualBtn'); if (emBtn) emBtn.addEventListener('click', openManualEntry);
    var note = $('aiNoteInput');
    if (note) note.addEventListener('input', function () {
      S.note = note.value;
      try { aiScheduleDraft(); } catch (eSd0) {}
      var ok = canAnalyze();
      var b = $('aiAnalyzeBtn'); if (b) b.disabled = !ok;
      var o = $('aiOcrBtn'); if (o) o.disabled = !ok;
    });
    function onFiles(ev) {
      var files = ev.target.files ? Array.prototype.slice.call(ev.target.files) : [];
      try { ev.target.value = ''; } catch (e) {}
      addFiles(files);
    }
    var fi = $('aiFileInput'); if (fi) fi.addEventListener('change', onFiles);
    var fi2 = $('aiFileInput2'); if (fi2) fi2.addEventListener('change', onFiles);
    els.aiBody.querySelectorAll('[data-ai-remove]').forEach(function (b) {
      b.addEventListener('click', function () {
        var idx = Number(b.dataset.aiRemove);
        if (!isFinite(idx)) return;
        S.images = imagesOf().slice();
        S.images.splice(idx, 1);
        syncPrimaryImage();
        S.error = '';
        renderModal();
      });
    });
    els.aiBody.querySelectorAll('[data-ai-doc-remove]').forEach(function (b) {
      b.addEventListener('click', function () {
        var idx = Number(b.dataset.aiDocRemove);
        if (!isFinite(idx)) return;
        var docs = docsOf().slice();
        docs.splice(idx, 1);
        S.docs = docs;
        S.error = ''; S.notice = '';
        renderModal();
      });
    });
    var close = $('aiCloseBtn'); if (close) close.addEventListener('click', closeAssistant);
    // 📹 v1.0.219 — [✨ 바로 읽기] 옆 같은 줄의 [📹 바로 스캔] (통합 카메라 열기)
    var lsBtn2 = $('aiLiveScanBtn2');
    if (lsBtn2) lsBtn2.addEventListener('click', function () { try { if (window.WooriLiveScan && typeof window.WooriLiveScan.open === 'function') window.WooriLiveScan.open(); } catch (eLs2) {} });
    // ✨ 바로 읽기(유일한 실행 버튼): 0원 먼저 → 못 읽으면 AI 정밀 분석까지 감자가 알아서 한 번에
    var ocr = $('aiOcrBtn'); if (ocr) ocr.addEventListener('click', function () { runSmartRead(); });
    var adBtn = $('aiWatchAdBtn'); if (adBtn) adBtn.addEventListener('click', function () { watchRewardedAdForCredit(); });
    // 🎤 입력칸 옆 마이크 1개 — 말하거나 글을 쓰면 바로 아래 [✨ 바로 읽기]로 이어져요
    var mic = $('aiNoteMicBtn');
    if (mic) mic.addEventListener('click', function () {
      try {
        var el = $('aiNoteInput');
        if (el) el.focus();
        if (window.WooriVoiceInput && typeof window.WooriVoiceInput.startOn === 'function') window.WooriVoiceInput.startOn(el);
        else if (window.WooriVoiceInput && typeof window.WooriVoiceInput.startFor === 'function') window.WooriVoiceInput.startFor(el, { force: true });
      } catch (e) {}
    });
  }

  /** ✨ 바로 읽기 — 첨부·메모에 따라 0원 경로를 먼저 타고, 0원으로 부족할 때만 AI 안내/호출로 이어 준다 */
  function runSmartRead() {
    if (!canAnalyze()) { S.error = EMPTY_INPUT_ERR; renderModal(); return; }
    if (hasDocs()) { runFreeOcr(); return; }
    if (hasPdf()) { analyzeInput(false); return; }
    runFreeOcr();
  }

  /* ------------------------------------------------------------------
   * 1-b. ⚡ 무료 온디바이스 OCR (0원) → 파싱·규칙 분류 → 미리보기 / 낮으면 AI 안내
   * ------------------------------------------------------------------ */
  // 🐾 반려동물 기록(pet_log) 정규화 — AI·무료 OCR이 만든 기록에 접종/체중 구분·주기·다음 접종일을 채운다.
  //    · 접종 기록이면 🧠 학습 규칙(접종명 + 주기 → 🐾 반려동물)으로도 저장된다.
  var PET_VACCINE_CYCLE_DEFAULTS = [['종합백신', 12], ['광견병', 12], ['심장사상충', 1], ['켄넬코프', 12], ['코로나', 12], ['항체가', 12]];
  function petCycleDefaultAI(name) {
    var s0 = String(name || '');
    for (var i = 0; i < PET_VACCINE_CYCLE_DEFAULTS.length; i++) if (s0.indexOf(PET_VACCINE_CYCLE_DEFAULTS[i][0]) >= 0) return PET_VACCINE_CYCLE_DEFAULTS[i][1];
    return 12;
  }
  function addMonthsIsoLocal(ymd, months) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return '';
    var d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    d.setMonth(d.getMonth() + Math.max(0, Math.round(Number(months) || 0)));
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(Number(m[3]), last));
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function normalizePetLogFields(c) {
    if (!c || c.kind !== 'pet_log') return c;
    var d = c.data || (c.data = {});
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ''))) d.date = todayIsoLocal();
    var title = String(d.title || c.title || '').trim();
    if (title && !d.title) d.title = title;
    var note = String(d.note || '');
    var text = title + ' ' + note;
    if (!d.logType) {
      if (/체중/.test(title) || Number(d.weightKg) > 0) d.logType = 'weight';
      else if (/접종|백신|광견병|종합백신|심장사상충|켄넬코프|코로나/.test(text)) d.logType = 'vaccine';
      else d.logType = 'general';
    }
    if (d.logType === 'weight' && !(Number(d.weightKg) > 0)) {
      var wm = /(\d+(?:\.\d+)?)\s*(?:kg|킬로)/i.exec(text);
      if (wm) d.weightKg = Number(wm[1]);
    }
    if (d.logType === 'vaccine') {
      if (!d.vaccine) {
        var names = ['종합백신', '광견병', '심장사상충', '켄넬코프', '코로나', '항체가'];
        for (var i = 0; i < names.length; i++) if (text.indexOf(names[i]) >= 0) { d.vaccine = names[i]; break; }
        if (!d.vaccine) d.vaccine = title.replace(/\s*(예방)?접종(일|완료|하셨)?/g, '').trim() || title;
      }
      if (!d.dose) {
        var dm = /(\d차|연간\s*부스터|부스터)/.exec(text);
        d.dose = dm ? dm[0].replace(/\s+/g, ' ') : '1차';
      }
      if (!(Number(d.cycleMonths) > 0)) d.cycleMonths = petCycleDefaultAI(d.vaccine);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.nextDate || ''))) {
        var nm = /다음\s*(?:접종)?\s*(?:예정일|예정|일)?\s*[:：]?\s*(\d{4})[-.\/](\d{1,2})[-.\/](\d{1,2})/.exec(text);
        if (nm) d.nextDate = nm[1] + '-' + ('0' + nm[2]).slice(-2) + '-' + ('0' + nm[3]).slice(-2);
        else d.nextDate = addMonthsIsoLocal(d.date, d.cycleMonths);
      }
    }
    return c;
  }

  function attachActionMeta(acts) {
    return (acts || []).filter(function (a) { return !isRetiredTaxAction(a); }).map(function (a, i) {
      var c = normalizePetLogFields(clone(a));
      c._id = 'act_' + i + '_' + base36();
      c._originKind = c.kind;
      c._originTab = c.tab;
      c._originData = clone(c.data || {});
      c._originSource = c._originSource || 'free_ocr';
      return c;
    });
  }

  function updateOcrProgress(p, idx, total) {
    var pct = Math.round(((p && Number(p.progress)) || 0) * 100);
    var i = Number(idx) || 0, n = Math.max(1, Number(total) || 1);
    var overall = n > 1 ? Math.round(((i + (pct / 100)) / n) * 100) : pct;
    S.ocrProgress = overall;
    try { (window.__pjsOcrProgressLog = window.__pjsOcrProgressLog || []).push({ pct: overall, label: (p && p.label) || '' }); } catch (eLog) {}
    var bar = $('aiOcrProgressBar'); if (bar) bar.style.width = Math.max(6, overall) + '%';
    var tx = $('aiOcrProgressText');
    if (tx) {
      var label = '사진에서 글자를 읽는 중…';
      // ⚡ v2.0.4 — 단계별 진행률(바코드 스캔 15% → 글자 인식 50% → 분류 90%) 실시간 표시
      if (p && p.label) label = String(p.label);
      else if (p && p.status === 'loading language traineddata') label = '한국어 글자 모델 준비 중…';
      else if (p && p.status === 'initializing api') label = '무료 OCR 엔진 준비 중…';
      else if (p && p.status === 'second pass') label = '더 선명하게 다시 읽는 중…';
      tx.textContent = (n > 1 ? '(' + (i + 1) + '/' + n + '장) ' : '') + label + ' ' + pct + '%';
    }
  }

  function mergeOcrResults(results, confs) {
    var base = clone(results[0] || {});
    var acts = [];
    var texts = [];
    results.forEach(function (r, i) {
      if (!r) return;
      (r.actions || []).forEach(function (a) { acts.push(a); });
      var t = String(r.ocrText || '').trim();
      if (t) texts.push(results.length > 1 ? ('[' + (i + 1) + '장]\n' + t) : t);
    });
    var allHigh = results.length > 0 && results.every(function (r) { return r && r.confidenceLevel === 'high'; });
    var minConf = confs.length ? Math.min.apply(null, confs) : 0;
    base.source = 'free_ocr';
    base.actions = acts;
    base.ocrText = texts.join('\n\n');
    base.confidence = Math.round(Number(minConf) || 0);
    base.confidenceLevel = allHigh ? 'high' : 'low';
    var lowR = '';
    for (var li = 0; li < results.length; li++) {
      if (results[li] && results[li].lowReason && results[li].lowReason !== 'no_text') { lowR = results[li].lowReason; break; }
    }
    if (!lowR && !allHigh) {
      for (var lj = 0; lj < results.length; lj++) if (results[lj] && results[lj].lowReason) { lowR = results[lj].lowReason; break; }
    }
    base.lowReason = allHigh ? '' : lowR;
    base.needsAi = !!base.lowReason && base.lowReason !== 'no_text';
    base.summary = '무료 OCR(0원)로 사진 ' + results.length + '장을 읽었어요 · 항목 ' + acts.length + '개 (크레딧 차감 0장)';
    return base;
  }

  /* ------------------------------------------------------------------
   * 📄 6종 문서 0원 자동 읽기 — PDF(최대 20쪽 · Android PdfRenderer+기존 0원 OCR / 웹 JS 폴백)
   *    · 엑셀(.xlsx/.xls) · CSV · HTML · TXT · HWPX · DOCX → 폰 안에서만 추출·파싱 (API 0 · 크레딧 0)
   *    · 온디바이스 무료라 ✨ 유료 AI 제한(사진 10장 · PDF 3쪽)과 별도로 수백 건 일괄을 허용한다
   * ------------------------------------------------------------------ */
  function runFreeDocRead() {
    var DR = window.WooriDocReader;
    var F = window.WooriFreeOCR;
    if (!DR || !F || typeof F.parseDocumentText !== 'function') {
      S.error = '문서 읽기 모듈을 불러오지 못했어요. (www/doc-reader.js · free-ocr.js 확인)';
      S.view = 'input'; renderModal(); return;
    }
    S.error = ''; S.notice = '';
    S.view = 'ocr_loading'; S.ocrProgress = 0; S.ocrText = ''; S.ocrConfidence = 0;
    renderModal();
    var docs = docsOf().slice();
    var ctx = buildContext();
    var today = todayIsoLocal();
    var allActions = [], allItems = [], noteBits = [], pageTexts = [], processed = 0;
    var chain = Promise.resolve();
    docs.forEach(function (doc, di) {
      chain = chain.then(function () {
        var label = '문서를 읽는 중… (' + (di + 1) + '/' + docs.length + ') ' + doc.name;
        var txEl = $('aiOcrProgressText'); if (txEl) txEl.textContent = label;
        return DR.readFile(doc.file, { maxPages: FREE_DOC_PDF_MAX_PAGES, onProgress: function (p) {
          if (p && p.phase === 'ocr' && p.pages) { if (txEl) txEl.textContent = label + ' · OCR ' + p.page + '/' + p.pages; }
        } }).then(function (res) {
          processed++;
          var text = String(res && res.text || '').trim();
          var label2 = '⚡ 0원 자동 읽기 (' + String(doc.kind || '').toUpperCase() + ')' + (res && res.truncated ? ' · ' + res.totalPages + '쪽 중 앞 ' + res.pages + '쪽' : '');
          if (!text) { noteBits.push(doc.name + ': 글자를 찾지 못했어요'); return; }
          pageTexts.push('=== ' + doc.name + ' ===\n' + text);
          var opts = { sourceLabel: label2, fileName: doc.name };
          var docRes = F.parseDocumentText(text, ctx, today, opts) || { actions: [], items: [] };
          var acts = (docRes.actions || []).slice();
          if (res.rows && res.rows.length && typeof F.buildStatementActions === 'function') {
            var stmtActs = F.buildStatementActions(res.rows, ctx, today, opts) || [];
            acts = stmtActs.concat(acts.filter(function (a) { return a.kind !== 'tx'; }));
          }
          (acts || []).forEach(function (a) { allActions.push(a); });
          (docRes.items || []).forEach(function (it) { allItems.push(it); });
          if (res.truncated) noteBits.push(doc.name + ': ' + res.totalPages + '쪽 중 앞 ' + FREE_DOC_PDF_MAX_PAGES + '쪽만 읽었어요');
        }).catch(function (err) {
          noteBits.push(doc.name + ': ' + String((err && err.message) || err || '읽기 실패'));
        });
      });
    });
    chain.then(function () {
      // 중복 거르기(같은 날짜·금액·이름·종류)
      var seen = {}, uniq = [];
      allActions.forEach(function (a) {
        if (!a || !a.kind) return;
        var d = a.data || {};
        var key = a.kind + '|' + (d.date || '') + '|' + (d.amount || d.premium || d.deposit || 0) + '|' + (d.name || d.title || '');
        if (seen[key]) return; seen[key] = 1; uniq.push(a);
      });
      var txCount = uniq.filter(function (a) { return a.kind === 'tx'; }).length;
      var lifeN = uniq.length - txCount;
      var bits = [];
      if (txCount) bits.push('가계부 내역 ' + txCount + '건');
      if (lifeN) bits.push((window.WooriFreeOCR.lifeSummaryItems(allItems) || ('생활 항목 ' + lifeN + '건')).slice(0, 140));
      var totalChars = pageTexts.join('\n').length;
      var summary = '⚡ 0원 자동 읽기 (' + docs.length + '개 파일' + (totalChars ? ' · ' + totalChars.toLocaleString('ko-KR') + '글자' : '') + '): ' + (bits.join(' · ') || '인식한 항목이 없어요');
      if (noteBits.length) summary += ' · ' + noteBits.join(' · ');
      var res = {
        ok: true, source: 'free_ocr', provider: 'FREE_DOC', cost: 0, summary: summary,
        confidence: uniq.length ? 90 : 20, confidenceLevel: uniq.length ? 'high' : 'low',
        lowReason: uniq.length ? '' : 'no_text', needsAi: false,
        actions: uniq, questions: [], rules: [], sources: [],
        ocrText: pageTexts.join('\n\n'), note: S.note || '',
        parsed: { life: allItems, lifeFiles: processed }
      };
      finishOcrResult(res, 0);
    }).catch(function (err) {
      S.view = 'input';
      S.error = '문서를 읽지 못했어요: ' + String((err && err.message) || err);
      renderModal();
    });
  }

  function runFreeOcr() {
    if (hasDocs()) {
      // 📄 6종 문서(0원 자동 읽기) — PDF·엑셀·CSV·HTML·TXT·HWPX·DOCX
      runFreeDocRead();
      return;
    }
    if (hasPdf()) {
      // 📄 PDF는 무료 OCR(이미지 전용) 대상이 아니므로 자동으로 ✨ AI 정밀 분석 경로로 보낸다.
      S.error = ''; S.notice = '';
      analyzeInput(false);
      return;
    }
    if (!window.WooriFreeOCR) {
      S.error = '무료 OCR 모듈을 불러오지 못했어요. www/free-ocr.js 를 확인해 주세요.';
      renderModal();
      return;
    }
    if (!canAnalyze()) {
      S.error = '사진을 고르거나 메모를 입력해 주세요.';
      renderModal();
      return;
    }
    S.error = ''; S.notice = '';
    S.autoAiTried = false;
    // ⚡ 무료 OCR(0원): 크레딧·리워드 광고·일일 AI 한도를 전혀 쓰지 않는다.
    var imgs = imagesOf();
    if (!imgs.length) {
      // 🗣️ 말로 앱 기능·설정 제어 (0원 로컬) — 확실하면 바로 실행, 모호하면 후보 확인 팝업
      if (handleNoteAppCommands(S.note)) return;
      // 메모만 있을 때도 무료 규칙 엔진으로 바로 처리 (API 0회) — v1.0.215: 두벌식 타이핑 오타·영타→한타 물리 규칙 먼저 적용
      var noteForParse = S.note;
      try {
        if (window.WooriInputPhysics && typeof window.WooriInputPhysics.normalize === 'function' && S.note) {
          var ipN = window.WooriInputPhysics.normalize(String(S.note), { channel: 'dubeolsik', vocab: window.WooriInputPhysics.defaultVocab() });
          if (ipN && ipN.text) noteForParse = ipN.text;
        }
      } catch (eIpN) {}
      var res0 = window.WooriFreeOCR.buildResult('', noteForParse, buildContext(), { ocrConfidence: null });
      finishOcrResult(res0, 0);
      return;
    }
    S.view = 'ocr_loading'; S.ocrProgress = 0; S.ocrText = ''; S.ocrConfidence = 0; S.clues = []; S.liveClues = []; S.tier = 0;
    renderModal();
    var ctx = buildContext();
    var results = [], confs = [], clueList = [];
    // 📹 v1.0.210 — 실시간 스캔 제품 모드 슬롯(상품명·바코드·소비기한)을 0원 OCR에 넘긴다 (한 번만 쓰고 비움)
    var lsHint = null;
    try {
      if (window.__pjsLiveScanMode === 'product' && window.__pjsLiveScanHint && window.__pjsLiveScanHint.productOnly) lsHint = window.__pjsLiveScanHint;
      window.__pjsLiveScanHint = null;
    } catch (eLs) {}
    try {
      if (lsHint) {
        var cs0 = [];
        if (lsHint.barcodeItem && lsHint.barcodeItem.ok && lsHint.barcodeItem.item) cs0.push({ barcode: String(lsHint.barcode || '').replace(/[^0-9]/g, ''), barcodeName: lsHint.barcodeItem.item.name || '', barcodeQty: lsHint.barcodeItem.item.qty || lsHint.barcodeItem.item.spec || '', barcodeKcal: Number(lsHint.barcodeItem.item.kcal) || 0, barcodeStorage: lsHint.barcodeItem.item.storage || '', barcodeSource: lsHint.barcodeItem.source || '', barcodeSourceLabel: '', ocrText: lsHint.mergedText || '' });
        else if (lsHint.barcode) cs0.push({ barcode: String(lsHint.barcode).replace(/[^0-9]/g, ''), ocrText: lsHint.mergedText || '' });
        S.liveClues = cs0;
      }
    } catch (eLsc0) {}
    function runOne(i) {
      var im = imgs[i];
      var ocrSrc = im.ocrDataUrl || im.dataUrl;
      var noteFor = (i === 0) ? S.note : '';
      var optFor = (i === 0 && lsHint) ? { liveScanHint: lsHint } : {};
      var F = window.WooriFreeOCR;
      // ✨ v1.0.219 — [✨ 바로 읽기] = 3층 0원 파이프라인 (바코드 → OCR·지문·역검색 → 저신뢰 배너)
      if (typeof F.smartReadPhoto === 'function') {
        return F.smartReadPhoto(ocrSrc, noteFor, ctx, optFor, function (p) { updateOcrProgress(p, i, imgs.length); });
      }
      return (typeof F.recognizeAndBuild === 'function')
        ? F.recognizeAndBuild(ocrSrc, noteFor, ctx, optFor, function (p) { updateOcrProgress(p, i, imgs.length); })
        : F.recognize(ocrSrc, function (p) { updateOcrProgress(p, i, imgs.length); }).then(function (ocr) {
            return { result: F.buildResult(ocr.text, noteFor, ctx, { ocrConfidence: ocr.confidence }), confidence: ocr.confidence };
          });
    }
    var chain = Promise.resolve();
    imgs.forEach(function (_, i) {
      chain = chain.then(function () { return runOne(i); }).then(function (out) {
        results.push(out.result); confs.push(Number(out.confidence) || 0);
        if (out.clues) clueList.push(out.clues);
        if (out.tier != null && out.result) { try { out.result.tier = out.tier; } catch (eTt) {} }
      });
    });
    chain.then(function () {
      S.clues = clueList.slice();
      // 📹 영상·실시간 스캔에서 여러 프레임을 합쳐 넘긴 텍스트가 있으면 함께 읽어 긴 영수증·다중 문서도 합체 인식
      try {
        if (window.__pjsLiveScanMergedText && results.length === 1) {
          var mergedTxt = String(window.__pjsLiveScanMergedText || ''); window.__pjsLiveScanMergedText = '';
          if (mergedTxt.trim()) {
            var resLive = window.WooriFreeOCR.buildResult(mergedTxt, '', ctx, lsHint ? { ocrConfidence: confs[0], liveScanHint: lsHint } : { ocrConfidence: confs[0] });
            var curA = (results[0] && results[0].parsed && results[0].parsed.amount) || 0, liveA = (resLive && resLive.parsed && resLive.parsed.amount) || 0;
            var curN = (results[0] && results[0].actions || []).length, liveN = (resLive && resLive.actions || []).length;
            if (lsHint) { if (liveN || !curN) results[0] = resLive; else results[0].ocrText = mergedTxt; }
            else if (liveA > curA || liveN > curN || (resLive && resLive.confidence > (results[0] && results[0].confidence || 0))) { resLive.ocrText = mergedTxt; results[0] = resLive; }
            else { results[0].ocrText = mergedTxt; }
          }
        }
      } catch (eLive) {}
      if (results.length === 1) { finishOcrResult(results[0], confs[0]); return; }
      var merged = mergeOcrResults(results, confs);
      finishOcrResult(merged, merged.confidence);
    }).catch(function (err) {
        S.view = 'input';
        S.error = '무료 OCR을 실행하지 못했어요: ' + String((err && err.message) || err || '알 수 없는 오류') +
          '\n사진을 다시 고르거나 ✨ AI 정밀 분석을 눌러 주세요.';
        renderModal();
      });
  }

  function finishOcrResult(res, ocrConfidence) {
    try { if (window.WooriGamjaPlus && res && !res.plusEnriched) res = WooriGamjaPlus.enrichOcrResult(res, S.note || ''); } catch (ePlus) {}
    S.result = res;
    S.questions = []; S.answerMap = {}; S.answerLog = [];
    S.ocrText = String((res && res.ocrText) || '');
    S.ocrConfidence = Number(ocrConfidence) || 0;
    S.signal = (res && res.source === 'free_ocr') ? ocrSignalOf(res) : '';
    S.ocrTokens = [];
    S.prefillCleared = false; S.ocrPickOpen = false; S.ocrAnonSnap = null; S.recoveredFromSummary = false;
    S.tier = Number(res && res.tier) || 0;
    S.actions = sanityCheckActions(normalizeRecognizedActions(attachActionMeta(((res && res.actions) || []).filter(function (a) { return !isOneTimeStockAction(a); }))), S.result);
    // 🧾 v2.0.10 (#24) — 바코드 DB 이름 우선 · 외계어/과거 소비기한 기본 체크 해제 · 나중에 온 영수증 재고 중복 0
    try { sanitizeScanActions(S.actions); } catch (eSan) {}
    try { dedupeReceiptStock(S.actions, res); } catch (eDed) {}
    try { recordLastCapture(res); } catch (eRec) {}
    // 🧩 0원 OCR 결과에서 읽힌 항목이 있으면 먼저 미리보기로 보여 주고 사용자가 직접 판단·수정하거나 필요 시 [AI 정밀 분석]을 누르게 한다
    var coreMissing = false; try { coreMissing = !!(window.WooriFreeOCR && WooriFreeOCR.coreFieldsMissing && WooriFreeOCR.coreFieldsMissing(res)); } catch (eCm) {}
    S.view = (S.actions.length && !coreMissing) ? 'preview' : 'ocr_low';
    // ✏️ v2.0.5 — 1건 · 확신 부족이면 실패 화면 대신 "이 내용이 맞나요?" 확인 카드
    if (S.actions.length === 1 && !S.actions.some(isBadNameAction) && !(res && res.cancel) && (!res || res.lowReason !== 'date_only') && !(res && res.tripleConfirmed)) {
      if ((res && res.singleUncertain) || (S.view === 'ocr_low' && res && res.confidenceLevel === 'low')) S.view = 'confirm_one';
    }
    // 🚦 v2.0.6 — 인식 신뢰도 3단 신호등 프리필
    //   🟢 80%↑ = 그대로 프리필 · 🟡 40~79% = 추정값 프리필 + 노란 안내 + [한 번에 비우기]
    //   🔴 <40% = 억지 오답 금지 → 사과 문구 + 깨끗한 빈 칸 + [📄 읽힌 글자에서 탭으로 고르기]
    var isFreeOcrRes = !!(res && res.source === 'free_ocr');
    var specialRes = !!(res && (res.cancel || res.lowReason === 'date_only' || res.tripleConfirmed || res.liveScanMulti || res.liveScanContinue));
    if (isFreeOcrRes && S.signal === 'red' && S.actions.length && !specialRes && !S.actions.some(isBadNameAction)) {
      var snapA = S.actions[0] || {}; var sd = snapA.data || {};
      S.ocrAnonSnap = { title: String(sd.title || sd.name || ''), amount: Number(sd.amount) || 0 };
      S.ocrTokens = ocrPickTokens(S.ocrText);
      clearPrefillValues(S.actions);
      S.view = 'preview';
    } else if (isFreeOcrRes && S.signal === 'red' && !S.actions.length && S.ocrText && String(res.lowReason || '') !== 'date_only') {
      S.ocrTokens = ocrPickTokens(S.ocrText);
    } else if (S.signal === 'yellow' && S.actions.length) {
      var ya = S.actions[0] || {}; var yd = ya.data || {};
      S.ocrAnonSnap = { title: String(yd.title || yd.name || ''), amount: Number(yd.amount) || 0 };
    } else if (S.signal === 'green' && S.actions.length) {
      var ga = S.actions[0] || {}; var gd = ga.data || {};
      S.ocrAnonSnap = { title: String(gd.title || gd.name || ''), amount: Number(gd.amount) || 0 };
    }
    // 🧺 v2.0.5 — 다중(2건↑) 스캔 결과는 체크박스 목록으로
    if (res && res.liveScanMulti && S.actions.length >= 2) {
      S.actions.forEach(function (a) { if (a && a._include === undefined) a._include = true; });
      S.view = 'multi_check';
    }
    S.mcEditing = null;
    // 🔗 v2.0.5 — 영수증 지출이면 기존 알림 결제 4키 병합 후보 확인
    try { S.alertMerge = findAlertPayMerge(res, S.actions); S.alertMergeChoice = (S.alertMerge && (S.alertMerge.kind === 'single' || S.alertMerge.kind === 'ambiguous')) ? 'merge' : 'new'; } catch (eAm) { S.alertMerge = null; }
    renderModal();
    // ✨ v1.0.219 Tier 3 — 0원으로 확신이 안 서면 자동으로 AI를 부르지 않고, [직접 고칠게요] | [✨ AI로 정확히 분석] 1탭 배너만 보여 준다
    if (S.view === 'ocr_low') {
      if (res && res.lowReason === 'date_only') S.autoAiTried = true;
    }
  }

  /* ------------------------------------------------------------------
   * 🤖 OCR→AI 확인창 — 0원 OCR이 미인식/저신뢰일 때 "AI로 분석해 볼까요?"
   *    · 스토어판: AI 정밀 분석은 크레딧을 쓰므로 반드시 사용자 확인 후 호출
   *    · 전용판: AI 무제한·광고 0 → 확인 없이 바로 안내 화면(호출은 버튼으로)
   * ------------------------------------------------------------------ */
  function closeAiConfirm() {
    var old = document.getElementById('aiConfirmDialog');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }
  function aiCreditSnapshot() {
    var u = dailyUsage();
    return { personal: isPersonal(), balance: creditBalance(), dailyUsed: u.count, dailyLimit: AI_DAILY_LIMIT };
  }
  function openAiConfirm(opts) {
    opts = opts || {};
    closeAiConfirm();
    var info = aiCreditSnapshot();
    var cost = Math.max(1, Number(opts.cost) || 1);
    var wrap = document.createElement('div');
    wrap.id = 'aiConfirmDialog';
    wrap.className = 'ai-confirm-backdrop';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'aiConfirmTitle');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(15,32,26,.42);display:flex;align-items:center;justify-content:center;padding:18px;';
    var creditLine = info.personal
      ? '🏠 전용판 · ♾️ AI 무제한 (광고 0 · 한도 없음)'
      : ('남은 AI 크레딧 <b>' + info.balance + '장</b> · 오늘 ' + info.dailyUsed + '/' + info.dailyLimit + '장 사용 · 이번 분석 <b>' + cost + '장</b> 차감');
    wrap.innerHTML = '<div class="ai-confirm-card" style="width:100%;max-width:360px;background:#FFFFFF;border-radius:20px;padding:18px 16px 14px;box-shadow:0 18px 50px rgba(15,32,26,.25);font-family:inherit;color:#16241E;">' +
      '<div id="aiConfirmTitle" style="font-size:16px;font-weight:900;line-height:1.35;">' + esc(opts.title || '🤖 AI로 분석해 볼까요?') + '</div>' +
      '<div class="ai-lead" id="aiConfirmLead" style="margin-top:8px;font-size:12.5px;line-height:1.55;color:#4E625A;">' + esc(opts.lead || '0원 OCR이 이 내용을 확실히 분류하지 못했어요. AI 정밀 분석은 크레딧 ' + cost + '장을 사용해요.') + '</div>' +
      '<div id="aiConfirmCredit" style="margin-top:8px;font-size:11.5px;color:#4F7B6C;font-weight:700;line-height:1.5;">' + creditLine + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">' +
        '<button type="button" class="btn-primary" id="aiConfirmYes" style="height:44px;font-size:14px;border-radius:12px;">🤖 AI로 분석하기' + (info.personal ? '' : ' (크레딧 ' + cost + '장)') + '</button>' +
        (opts.showLocal ? '<button type="button" class="btn-soft accent" id="aiConfirmLocal" style="height:40px;font-size:13px;border-radius:12px;">⚡ 0원 OCR 결과 그대로 수정해서 저장</button>' : '') +
        '<button type="button" class="btn-soft" id="aiConfirmCancel" style="height:40px;font-size:13px;border-radius:12px;">' + esc(opts.cancelLabel || '취소 (AI 사용 안 함)') + '</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    $('aiConfirmYes').onclick = function () { closeAiConfirm(); if (typeof opts.onYes === 'function') opts.onYes(); };
    var lc = $('aiConfirmLocal'); if (lc) lc.onclick = function () { closeAiConfirm(); if (typeof opts.onLocal === 'function') opts.onLocal(); };
    $('aiConfirmCancel').onclick = function () { closeAiConfirm(); if (typeof opts.onCancel === 'function') opts.onCancel(); };
    wrap.onclick = function (e) { if (e.target === wrap) { closeAiConfirm(); if (typeof opts.onCancel === 'function') opts.onCancel(); } };
    return wrap;
  }
  /** 0원 OCR 결과가 미인식/저신뢰(또는 취소·환불 제외)이면 확인창을 띄운다 */
  function offerAiAfterFreeOcr(res) {
    if (!res || res.cancel) return;
    var hasLocal = !!(S.actions && S.actions.length);
    openAiConfirm({
      title: '🤖 AI로 분석해 볼까요?',
      lead: hasLocal
        ? '0원 OCR이 이 내용을 확실히 분류하지 못했어요. AI가 탭·항목·카테고리까지 한 번에 정리해 드려요.'
        : '0원 OCR이 금액·가맹점을 충분히 읽지 못했어요. ✨ AI 정밀 분석으로 다시 확인해 볼까요?',
      showLocal: hasLocal,
      onYes: function () { analyzeInput(false); },
      onLocal: function () { S.error = ''; S.view = 'preview'; renderModal(); },
      onCancel: function () {}
    });
  }

  function htmlOcrLoading() {
    return '' +
      '<div class="ai-step">⚡ 무료 OCR (0원) · 온디바이스 글자 인식</div>' +
      '<div class="ai-center">' +
        '<div class="ai-spinner"></div>' +
        '<div style="font-size:14px;font-weight:800;">사진에서 결제 정보를 읽고 있어요…</div>' +
        '<div class="ai-progress"><i id="aiOcrProgressBar"></i></div>' +
        '<div class="ai-lead" id="aiOcrProgressText">사진에서 글자를 읽는 중… 0%</div>' +
        '<div class="ai-lead" style="margin-top:8px;">⚡ 폰 안에서만 읽어요 · <b>인터넷 0 · API 호출 0 · 비용 0원</b></div>' +
      '</div>';
  }

  function htmlOcrLow() {
    var res = S.result || {};
    // 🧭 v2.0.10 (#10) — 현재 사진 문맥(영수증 / 상품 / 일반)에 맞는 버튼명·팁 · 음절 자연도 기반 실질 인식률
    var ctxK = ocrContextOf(res);
    var scanBtnLabel = ctxK === 'receipt' ? '📹 영수증 다시 스캔' : (ctxK === 'product' ? '📹 상품 다시 스캔' : '📹 다시 스캔');
    var scanTip = ctxK === 'receipt'
      ? '💡 영수증이 길거나 글씨가 흐리면 <b>[📹 영수증 다시 스캔]</b>으로 천천히 훑어 보세요! 프레임을 합쳐 읽어요.'
      : (ctxK === 'product' ? '💡 상품명·소비기한이 잘 보이게 <b>[📹 상품 다시 스캔]</b>으로 바코드(뒷면) → 소비기한 → 앞면 순서로 비춰 보세요!' : '💡 글씨가 흐리면 <b>[📹 다시 스캔]</b>으로 천천히 훑어 보세요! 프레임을 합쳐 읽어요.');
    var effC = { rate: Math.round(Number(S.ocrConfidence) || 0), garbled: false };
    try { if (window.WooriScanGuard && typeof WooriScanGuard.effectiveOcrConfidence === 'function') effC = WooriScanGuard.effectiveOcrConfidence(S.ocrConfidence, S.ocrText); } catch (eEff) {}
    if (res.lowReason === 'date_only') {
      var dIso = String((res.parsed && res.parsed.scanDate) || '');
      return '' +
        '<div class="ai-step">📅 날짜만 읽었어요 · 0원 로컬</div>' +
        htmlError() +
        '<div class="ai-summary">' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;"><span class="ai-badge ocr">⚡ 무료 OCR (0원)</span><span class="ai-badge warn">저장 안 함 · AI 호출 0회</span></div>' +
          esc(res.summary || '날짜만 읽었어요 — 상품명이나 바코드가 같이 보이게 다시 비춰 주세요.') +
        '</div>' +
        '<div class="ai-card">' +
          '<div class="ai-card-title"><strong>📹 상품명이나 바코드를 함께 비춰 주세요</strong></div>' +
          '<div class="ai-lead">날짜' + (dIso ? '(<b>' + esc(dIso) + '</b>)' : '') + '만으로는 어떤 상품인지 알 수 없어서 저장하지 않았어요. 제품 앞면 이름이나 바코드가 같이 잡히면 그때 한 번에 등록돼요. (AI를 부르지 않고 0원으로 처리했어요)</div>' +
          '<button type="button" class="btn-primary" id="aiLowVideoBtn" style="height:42px;font-size:13.5px;margin-top:8px;">📹 상품 다시 스캔</button>' +
        '</div>' +
        (S.ocrText ? '<details class="ai-ocr-details"><summary>📄 읽어낸 글자 보기</summary><div class="ai-ocr-box">' + esc(S.ocrText) + '</div></details>' : '') +
        '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiOcrBackBtn" style="height:42px;font-size:13.5px;">← 입력으로 돌아가기</button><button type="button" class="btn-soft" id="aiLowManualBtn" style="height:42px;font-size:13.5px;">✏️ 직접 입력</button></div>';
    }
    if (res.cancel) {
      return '' +
        '<div class="ai-step">↩️ 취소·환불 안내</div>' +
        '<div class="ai-summary">' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;"><span class="ai-badge ocr">⚡ 무료 OCR (0원)</span><span class="ai-badge warn">기록 안 함</span></div>' +
          esc(res.summary || '승인취소·환불 문구라 새 지출로 기록하지 않았어요.') +
        '</div>' +
        '<div class="ai-lead">취소·환불된 결제는 새 지출로 자동 등록하지 않아요.</div>' +
        '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiOcrBackBtn" style="height:42px;font-size:13.5px;">← 입력으로 돌아가기</button></div>';
    }
    var p = res.parsed || {};
    var bits = [];
    if (p.amount > 0) bits.push('금액 ' + Number(p.amount).toLocaleString('ko-KR') + '원');
    if (p.merchant) bits.push('가맹점 ' + p.merchant);
    if (p.date) bits.push('날짜 ' + p.date);
    if (p.payName) bits.push('결제수단 ' + p.payName);
    var reason;
    if (!p.amount && !p.merchant) reason = ctxK === 'receipt'
      ? '사진에서 결제금액·가맹점 글자를 충분히 찾지 못했어요. 실물 종이 영수증은 ✨ AI 정밀 분석으로 바로 읽어요.'
      : (ctxK === 'product' ? '사진에서 상품명·소비기한 글자를 충분히 찾지 못했어요. ✨ AI 정밀 분석으로 바로 읽어요.' : '사진에서 글자를 충분히 찾지 못했어요. ✨ AI 정밀 분석으로 바로 읽어요.');
    else if (!p.merchant) reason = '가맹점 이름을 확실히 찾지 못했어요.';
    else if (!p.amount) reason = '결제금액을 찾지 못했어요.';
    else reason = '가맹점 분류가 확실하지 않아요. 실물 사진이거나 처음 보는 가게일 수 있어요.';
    // ⚡ 신뢰도 기반 AI 자동 전환 — 글자는 읽었지만 사전·학습 규칙 매칭이 0건이거나 항목·금액/날짜 구조가 애매할 때
    var lowReason = res.lowReason || ((p.amount || p.merchant) ? 'structure' : 'no_text');
    var isTextAmbiguous = (lowReason === 'unmatched' || lowReason === 'structure') && String(S.ocrText || '').trim().length > 0;
    var aiLead = isTextAmbiguous
      ? '사전·🧠 학습 규칙과 맞는 항목이 없어 분류·위치가 애매해요. ✨ AI가 탭·항목·금액·날짜까지 한 번에 정리해 드려요.'
      : (lowReason === 'no_text'
        ? '실물 종이 영수증·흐린 사진은 0원 OCR이 글자를 놓치기 쉬워요. ✨ AI 정밀 분석으로 바로 읽어 보세요.'
        : '식재료·약통·제품 라벨처럼 글자가 적은 실물 사진은 AI가 물건을 알아보고 분류해요.');
    var redHtml = '';
    if (S.signal === 'red') {
      var rtoks = S.ocrTokens || [];
      redHtml = '<div id="aiLowRedBanner" style="background:#FEF2F2;border:1.5px solid #F87171;border-radius:12px;padding:10px 12px;margin-bottom:10px;line-height:1.45;">' +
        '<div style="font-size:13px;font-weight:900;color:#991B1B;word-break:keep-all;">🔴 죄송해요, 이건 인식이 어려웠어요</div>' +
        '<div style="font-size:11.5px;font-weight:700;color:#7F1D1D;margin-top:3px;word-break:keep-all;">억지로 채우지 않았어요. 읽힌 글자에서 고르거나 빈 칸에 직접 적어 주세요.</div>' +
        '<button type="button" class="ai-chip" id="aiLowPickBtn" aria-expanded="' + (S.ocrPickOpen ? 'true' : 'false') + '" style="margin-top:7px;font-weight:900;">📄 읽힌 글자에서 탭으로 고르기</button>' +
        '<div id="aiLowPickChips" class="ai-refine-chips" style="' + (S.ocrPickOpen ? '' : 'display:none;') + 'margin-top:7px;">' +
          (rtoks.length ? rtoks.map(function (t, i) { return '<button type="button" class="ai-chip" data-ocr-low-pick="' + i + '">' + esc(t) + '</button>'; }).join('') : '<span style="font-size:11.5px;color:#7F1D1D;font-weight:700;">읽힌 글자가 없어요 — 아래 [✏️ 직접 입력]으로 적어 주세요.</span>') +
        '</div></div>';
    }
    return '' +
      '<div class="ai-step">⚡ 무료 OCR (0원) · 인식 결과</div>' +
      htmlError() +
      redHtml +
      '<div class="ai-summary">' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">' +
          '<span class="ai-badge ocr">⚡ 무료 OCR (0원)</span>' +
          (S.ocrConfidence > 0 ? '<span class="ai-badge' + (effC.garbled ? ' warn' : '') + '" id="aiOcrConfBadge">' + (effC.garbled ? ('글자 인식 ' + effC.rate + '% (원문 깨짐)') : ('글자 인식 ' + effC.rate + '%')) + '</span>' : '') +
          '<span class="ai-badge warn">분류 신뢰도 낮음' + (res.confidence != null ? ' ' + res.confidence + '%' : '') + '</span>' +
        '</div>' +
        esc(reason) +
        (bits.length ? '<div class="ai-rule-list" style="margin-top:6px;">' + bits.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</div>' : '') +
      '</div>' +
      (isTextAmbiguous ? '<div class="ai-hybrid-info" id="aiOcrLowAiPrompt" style="text-align:center;font-weight:800;">글자는 읽었지만 분류·위치가 애매해요 → AI로 정확히 정리할까요?</div>' : '') +
      (S.ocrText ? '<details class="ai-ocr-details"' + (isTextAmbiguous ? ' open' : '') + '><summary>📄 읽어낸 글자 보기</summary><div class="ai-ocr-box">' + esc(S.ocrText) + '</div></details>' : '') +
      '<div class="ai-refine" id="aiCheckBanner" style="border:1.5px solid #f59e0b;background:#fffbeb;border-radius:14px;padding:11px 12px;margin-bottom:10px;">' +
        '<div id="aiCheckTitle" style="font-size:13px;font-weight:900;line-height:1.45;color:#92400e;">' + (isTextAmbiguous ? '🤔 글자는 읽었는데 분류가 애매해요. ✨ AI로 정확히 읽어 볼까요?' : '🤔 무료 인식으로는 확신이 안 서요. ✨ AI로 정확히 읽어 볼까요?') + '</div>' +
        '<div class="ai-lead" style="margin-top:4px;color:#7c5211;">' + esc(aiLead) + '</div>' +
        '<div style="display:flex;gap:6px;margin-top:8px;">' +
          '<button type="button" class="btn-soft" id="aiCheckEditBtn" style="flex:1 1 50%;height:40px;font-size:12.5px;font-weight:900;border-radius:11px;">직접 고칠게요</button>' +
          '<button type="button" class="btn-primary" id="aiCheckAiBtn" style="flex:1 1 50%;height:40px;font-size:12.5px;font-weight:900;border-radius:11px;">✨ AI로 정확히 분석</button>' +
        '</div>' +
        (S.actions && S.actions.length ? '<button type="button" class="btn-soft accent" id="aiLowOcrPreviewBtn" style="height:38px;font-size:13px;margin-top:6px;width:100%;">⚡ 무료 OCR 결과 그대로 수정해서 저장 (0원)</button>' : '') +
      '</div>' +
      '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiOcrBackBtn" style="height:42px;font-size:13.5px;">← 입력으로 돌아가기</button><button type="button" class="btn-soft accent" id="aiLowVideoBtn" data-ocr-ctx="' + ctxK + '" style="height:42px;font-size:13.5px;">' + scanBtnLabel + '</button></div>' +
        '<div style="font-size:11.5px;line-height:1.5;margin:6px 4px 0;color:var(--quiet);" id="aiLowScanTip">' + scanTip + '</div>';
  }

  function bindOcrLow() {
    var lb = $('aiLowPickBtn');
    if (lb) lb.addEventListener('click', function () {
      S.ocrPickOpen = !S.ocrPickOpen;
      var box = $('aiLowPickChips'); if (box) box.style.display = S.ocrPickOpen ? '' : 'none';
      lb.setAttribute('aria-expanded', S.ocrPickOpen ? 'true' : 'false');
    });
    els.aiBody.querySelectorAll('[data-ocr-low-pick]').forEach(function (b) {
      b.addEventListener('click', function () {
        var tok = String((S.ocrTokens || [])[Number(b.getAttribute('data-ocr-low-pick'))] || '').trim();
        if (!tok) return;
        openManualEntry({ productName: tok, merchant: tok, rawText: S.ocrText });
      });
    });
    var ai = $('aiLowAiBtn'); if (ai) ai.addEventListener('click', function () { analyzeInput(false); });
    var chkAi = $('aiCheckAiBtn'); if (chkAi) chkAi.addEventListener('click', function () { analyzeInput(false); });
    var chkEdit = $('aiCheckEditBtn'); if (chkEdit) chkEdit.addEventListener('click', function () {
      if (S.actions && S.actions.length) { S.error = ''; S.view = 'preview'; renderModal(); }
      else openManualEntry();
    });
    var pv = $('aiLowOcrPreviewBtn'); if (pv) pv.addEventListener('click', function () { S.error = ''; S.view = 'preview'; renderModal(); });
    var back = $('aiOcrBackBtn'); if (back) back.addEventListener('click', function () { S.error = ''; S.view = 'input'; renderModal(); });
    var man = $('aiLowManualBtn'); if (man) man.addEventListener('click', openManualEntry);
    // 📹 v2.0.10 (#10) — [영수증 다시 스캔]은 영수증 모드로 바로 열린다 (live-scan 위임 클릭보다 먼저 실행)
    var lowV = $('aiLowVideoBtn');
    if (lowV) lowV.addEventListener('click', function () { try { window.__pjsLiveScanStartMode = (lowV.getAttribute('data-ocr-ctx') === 'receipt') ? 'receipt' : ''; } catch (eLv) {} });
  }

  /** 🔗 v2.0.5 — 영수증·지출 결과와 기존 알림 결제(tx)의 4키(날짜·금액·가맹점·카드끝4) 병합 후보 */
  function findAlertPayMerge(res, acts) {
    try {
      var T = window.WooriTrustV202; if (!T || typeof T.matchAlertToReceipt !== 'function') return null;
      var txA = null;
      (acts || []).forEach(function (a) { if (!txA && a && a.kind === 'tx' && a.data) txA = a; });
      if (!txA || !(Number(txA.data.amount) > 0)) return null;
      var p = (res && res.parsed) || {};
      var dt = String(txA.data.date || p.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return null;
      var alerts = [];
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i); if (!k || k.indexOf('tx_') !== 0) continue;
        var o = readJsonKey(k); if (!o || o.deleted || o.type !== '지출') continue;
        var nt = String(o.note || '');
        if (!/알림\s*자동\s*기입|문자\s*붙여넣기|공유|알림/.test(nt)) continue;
        alerts.push({ id: o.id || k, key: k, title: o.title || '', amount: Number(o.amount) || 0, date: String(o.date || ''), note: nt, occurredAt: String(o.date || '') + ' 12:00', meta: { source: 'alert', occurredAt: String(o.date || '') + ' 12:00', merchantNorm: o.title || '' } });
      }
      if (!alerts.length) return null;
      var ritems = (p.receiptItems || []);
      var rec = { paidAt: dt + ' 12:00', date: dt, total: Math.round(Number(txA.data.amount) || 0), merchant: String(txA.data.title || p.merchant || ''), cardLast4: '', items: ritems };
      var m = null; try { m = T.matchAlertToReceipt(rec, alerts, {}); } catch (e) { m = null; }
      if (!m || !m.kind || m.kind === 'none') return null;
      return m;
    } catch (eOut) { return null; }
  }
  /** 기존 알림 결제 tx에 영수증 세부 품목·사진을 합체 (새 지출 0건) */
  function mergeIntoAlertTx(alertId) {
    try {
      var T = window.WooriTrustV202;
      var key = '';
      if (T && typeof T.matchAlertToReceipt === 'function' && S.alertMerge && S.alertMerge.best && S.alertMerge.best.key) key = S.alertMerge.best.key;
      if (!key) { for (var i = 0; i < LS.length; i++) { var k = LS.key(i); if (!k || k.indexOf('tx_') !== 0) continue; var oo = readJsonKey(k); if (oo && String(oo.id || k) === String(alertId)) { key = k; break; } } }
      if (!key) return null;
      var o = readJsonKey(key); if (!o || o.deleted) return null;
      var items = [(S.result && S.result.parsed && S.result.parsed.receiptItems) || []];
      var flat = (S.actions || []).filter(function (a) { return a && (a.kind === 'fridge_item' || a.kind === 'pantry_item'); }).map(function (a) { return { name: a.data.name || '', expiry: a.data.expiry || '', qty: a.data.qty || 1, ts: Date.now() }; });
      var lis = items[0].map(function (it) { return { name: it.name || '', qty: it.qty || 1, amount: it.amount || 0, ts: Date.now() }; });
      if (!lis.length) lis = flat;
      // 🛡️ v2.0.9 — WooriTrustV202.mergeReceiptIntoAlert 실연결: 4키가 맞은 알림 결제 1건에 영수증 품목·사진·meta 를 합체(새 지출 0건)
      try {
        if (T && typeof T.mergeReceiptIntoAlert === 'function') {
          var rec9 = { id: (S.result && S.result.parsed && S.result.parsed.receiptId) || ('rcpt_' + Date.now().toString(36)), merchant: o.title || '', paidAt: (o.date || '') + ' 12:00', total: Number(o.amount) || 0, items: lis, image: (S.result && S.result.image) || '' };
          var alert9 = Object.assign({}, o, { id: o.id || key, amount: Number(o.amount) || 0, title: o.title || '', meta: Object.assign({}, o.meta || {}, { source: 'alert', occurredAt: (o.date || '') + ' 12:00', merchantNorm: o.title || '' }) });
          var mg9 = T.mergeReceiptIntoAlert(alert9, rec9);
          if (mg9 && mg9.merged) {
            o.meta = Object.assign({}, o.meta || {}, mg9.merged.meta || {});
            if (Array.isArray(mg9.merged.receiptItems)) o.receiptItems = mg9.merged.receiptItems;
            if (mg9.merged.receiptImage) o.receiptImage = mg9.merged.receiptImage;
            if (mg9.merged.itemCount != null) o.itemCount = mg9.merged.itemCount;
          }
        }
      } catch (eMg9) {}
      o.ledgerItems = Array.isArray(o.ledgerItems) ? o.ledgerItems : [];
      lis.forEach(function (x) { if (x && x.name) o.ledgerItems.push(x); });
      o.receiptMerged = true;
      if (String(o.note || '').indexOf('영수증 합체') < 0) o.note = (String(o.note || '').trim() ? String(o.note).trim() + ' · ' : '') + '🔗 영수증 합체' + (lis.length ? ' (품목 ' + lis.length + '개)' : '');
      LS.setItem(key, JSON.stringify(o));
      return o;
    } catch (e) { return null; }
  }

  /* ------------------------------------------------------------------
   * ✏️ v2.0.5 — 1건 · 확신 부족: "이 내용이 맞나요?" 확인 카드
   * ------------------------------------------------------------------ */
  function confirmOneBits(action) {
    var d = (action && action.data) || {};
    var bits = [];
    if (action && action.kind === 'tx') {
      if (d.title) bits.push(String(d.title));
      if (Number(d.amount) > 0) bits.push(Number(d.amount).toLocaleString('ko-KR') + '원');
      if (d.date) bits.push(String(d.date));
      if (d.category) bits.push(String(d.category));
    } else {
      if (d.name) bits.push(String(d.name));
      if (d.expiry) bits.push('소비기한 ' + d.expiry); else bits.push('소비기한 미확인');
      if (d.barcode) bits.push('바코드 ' + d.barcode);
      if (Number(d.qty) > 1) bits.push('수량 ' + d.qty + '개');
    }
    return bits;
  }
  function htmlConfirmOne() {
    var a = (S.actions || [])[0] || { data: {} };
    var res = S.result || {};
    var bits = confirmOneBits(a);
    var tabLabel = TAB_LABELS[a.tab] || '';
    var yBanner = (S.signal === 'yellow') ? '<div id="aiConfirmEstimateBanner" style="display:flex;align-items:center;gap:8px;background:#FEF9C3;border:1.5px solid #EAB308;border-radius:12px;padding:8px 10px;margin-bottom:10px;line-height:1.35;"><div style="flex:1;min-width:0;font-size:12.5px;font-weight:900;color:#854D0E;word-break:keep-all;">🟡 추정값이에요 · 틀린 곳만 고쳐 주세요</div><button type="button" class="btn-soft" id="aiConfirmClearBtn" style="flex:0 0 auto;height:32px;padding:0 10px;font-size:12px;font-weight:800;border-radius:9px;white-space:nowrap;">한 번에 비우기</button></div>' : '';
    return '' +
      '<div class="ai-step">확인 카드 · 1건</div>' +
      htmlError() +
      yBanner +
      '<div class="ai-card" id="aiConfirmOneCard" style="border-color:var(--key);">' +
        '<div class="ai-card-title"><strong id="aiConfirmOneTitle" style="font-size:15px;">이 내용이 맞나요?</strong>' + (tabLabel ? '<span class="ai-badge ocr">' + esc(tabLabel) + '</span>' : '') + '</div>' +
        (res.summary ? '<div class="ai-lead">' + esc(res.summary) + '</div>' : '') +
        '<div class="ai-rule-list" id="aiConfirmOneBits" style="margin-top:6px;">' + bits.map(function (x) { return '<div>• ' + esc(x) + '</div>'; }).join('') + '</div>' +
        '<div class="ai-lead" style="margin-top:6px;">확신이 낮아도 실패 화면으로 버리지 않았어요. 내용이 맞으면 바로 저장, 틀리면 고쳐서 저장하세요.</div>' +
      '</div>' +
      (S.ocrText ? '<details class="ai-ocr-details" id="aiConfirmOcrDetails"><summary>📄 읽어낸 글자 보기</summary><div class="ai-ocr-box">' + esc(S.ocrText) + '</div></details>' : '') +
      '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiConfirmFixBtn" style="height:44px;font-size:14px;">✏️ 고치기</button>' +
      '<button type="button" class="btn-primary ai-grow" id="aiConfirmYesBtn" style="height:44px;font-size:14px;">✅ 맞아요, 저장</button></div>';
  }
  function bindConfirmOne() {
    var yes = $('aiConfirmYesBtn'); if (yes) yes.addEventListener('click', function () { saveAll(); });
    var clr = $('aiConfirmClearBtn'); if (clr) clr.addEventListener('click', function () {
      clearPrefillValues(S.actions); S.error = ''; S.view = 'preview'; renderModal();
    });
    var fix = $('aiConfirmFixBtn'); if (fix) fix.addEventListener('click', function () {
      S.view = 'preview'; renderModal();
      try {
        var f = els.aiBody.querySelector('[data-act-field="name"]') || els.aiBody.querySelector('[data-act-field="title"]') || els.aiBody.querySelector('[data-act-field]');
        if (f) { try { f.scrollIntoView({ block: 'center' }); } catch (e0) {} try { f.focus(); } catch (e1) {} }
      } catch (e2) {}
    });
  }

  /* ------------------------------------------------------------------
   * 🧺 v2.0.5 — 다중(2건↑) 체크박스 목록 · [✏️ 고치기] 후 남은 항목 자동 복귀
   * ------------------------------------------------------------------ */
  function multiItemBits(a) {
    var d = (a && a.data) || {};
    var bits = [];
    if (a && a.kind === 'tx') {
      if (Number(d.amount) > 0) bits.push(Number(d.amount).toLocaleString('ko-KR') + '원');
      if (d.date) bits.push(String(d.date));
      if (d.category) bits.push(String(d.category));
    } else {
      if (d.expiry) bits.push('소비기한 ' + d.expiry); else bits.push('소비기한 미확인');
      if (d.barcode) bits.push('바코드 ' + d.barcode);
      if (Number(d.qty) > 1) bits.push('×' + d.qty);
    }
    return bits;
  }
  function htmlMultiCheck() {
    var acts = S.actions || [];
    var editIdx = (S.mcEditing != null && S.mcEditing >= 0 && S.mcEditing < acts.length) ? S.mcEditing : -1;
    if (editIdx >= 0) {
      var ea = acts[editIdx];
      return '' +
        '<div class="ai-step">✏️ 고치기 · ' + (editIdx + 1) + ' / ' + acts.length + '</div>' +
        htmlError() +
        '<div class="ai-lead" style="margin-bottom:8px;">내용을 고친 뒤 <b>[저장하고 남은 항목으로]</b>를 누르면 창이 닫히지 않고 아직 등록 안 한 남은 항목 목록으로 돌아가요.</div>' +
        htmlActionCard(ea, editIdx) +
        '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiMultiEditCancelBtn" style="height:44px;font-size:14px;">← 목록으로</button>' +
        '<button type="button" class="btn-primary ai-grow" id="aiMultiEditSaveBtn" style="height:44px;font-size:14px;">✅ 저장하고 남은 항목으로</button></div>';
    }
    var rows = acts.map(function (a, i) {
      var inc = a._include !== false;
      var emoji = (TAB_LABELS[a.tab] || '').split(' ')[0] || '📌';
      var bits = multiItemBits(a);
      var warnBits = '';
      if (a._pastExpiry) warnBits += '<div data-mc-warn="past-expiry" style="font-size:11.5px;font-weight:800;color:#92400e;background:#FFFBEB;border:1px solid #F59E0B;border-radius:9px;padding:5px 8px;margin-top:5px;line-height:1.4;">⚠️ 소비기한이 이미 지났어요 — 기본 체크를 풀어 뒀어요. 그래도 넣으려면 체크해 주세요.</div>';
      if (a._garbageName) warnBits += '<div data-mc-warn="garbage-name" style="font-size:11.5px;font-weight:800;color:#92400e;background:#FFFBEB;border:1px solid #F59E0B;border-radius:9px;padding:5px 8px;margin-top:5px;line-height:1.4;">⚠️ 이름이 외계어로 읽혔어요 — [✏️ 고치기]로 이름을 고쳐 주세요.</div>';
      if (a._barcodeNameFixed) warnBits += '<div data-mc-warn="barcode-name" style="font-size:11.5px;font-weight:800;color:#065f46;background:#ECFDF5;border:1px solid #34D399;border-radius:9px;padding:5px 8px;margin-top:5px;line-height:1.4;">🏷️ 바코드 DB의 공식 이름으로 맞췄어요.</div>';
      return '<div class="ai-card" data-mc-row="' + i + '" style="padding:11px 12px;' + (inc ? '' : 'opacity:.5;') + '">' +
        '<div style="display:flex;align-items:center;gap:8px;">' +
          '<input type="checkbox" data-mc-check="' + i + '"' + (inc ? ' checked' : '') + ' aria-label="' + esc(a.title || '') + ' 저장에 포함" style="width:20px;height:20px;flex:0 0 auto;">' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:13.5px;font-weight:900;line-height:1.3;">' + esc(emoji + ' ' + (a.title || (a.data && (a.data.name || a.data.title)) || '')) + '</div>' +
            '<div style="font-size:11.5px;color:var(--quiet);font-weight:700;margin-top:2px;line-height:1.4;">' + esc(bits.join(' · ')) + '</div>' +
            warnBits +
          '</div>' +
          '<button type="button" class="btn-soft" data-mc-edit="' + i + '" style="flex:0 0 auto;height:32px;padding:0 10px;font-size:12px;font-weight:800;border-radius:10px;">✏️ 고치기</button>' +
        '</div>' +
      '</div>';
    }).join('');
    var checkedN = acts.filter(function (a) { return a._include !== false; }).length;
    return '' +
      '<div class="ai-step">🧺 여러 항목 · 체크해서 한 번에 저장</div>' +
      htmlError() +
      '<div class="ai-summary"><div style="font-size:13px;font-weight:800;line-height:1.5;">' + esc((S.result && S.result.summary) || ('읽은 항목 ' + acts.length + '개')) + '</div><div class="ai-lead" style="margin-top:4px;">맞는 것만 체크하고 <b>[체크한 항목 저장]</b>. 틀린 항목은 <b>[✏️ 고치기]</b>로 고친 뒤 남은 항목으로 자동 복귀해요.</div></div>' +
      '<div id="aiMultiList" style="display:grid;gap:8px;">' + rows + '</div>' +
      '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiMultiCancelBtn" style="height:44px;font-size:14px;">← 닫기</button>' +
      '<button type="button" class="btn-primary ai-grow" id="aiMultiSaveBtn" style="height:44px;font-size:14px;">✅ 체크한 항목 저장 (' + checkedN + '개)</button></div>';
  }
  function bindMultiCheck() {
    var acts = S.actions || [];
    var editIdx = (S.mcEditing != null && S.mcEditing >= 0 && S.mcEditing < acts.length) ? S.mcEditing : -1;
    if (editIdx >= 0) {
      var syncEditField = function (el) {
        var action = S.actions[editIdx]; if (!action || !action.data) return;
        var field = el.dataset.actField, cast = el.dataset.cast, v;
        if (cast === 'bool') v = !!el.checked; else if (cast === 'number') v = el.value === '' ? 0 : Number(el.value);
        else if (cast === 'lines') v = String(el.value || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
        else v = el.value;
        if (cast === 'loclabel') { try { if (window.WooriLocLabels) v = WooriLocLabels.normalizeForSave(v); } catch (eLl) {} }
        action.data[field] = v;
        if (field === 'name' && String(v || '').trim() && !isPlaceholderItemName(v)) { action._placeholderName = false; action.title = String(v).trim(); }
      };
      els.aiBody.querySelectorAll('[data-act-field]').forEach(function (el) {
        var ev = (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'date') ? 'change' : 'input';
        el.addEventListener(ev, function () { syncEditField(el); });
      });
      els.aiBody.querySelectorAll('[data-act-tab]').forEach(function (sel) {
        sel.addEventListener('change', function () { var a = S.actions[editIdx]; if (a) { convertActionTab(a, sel.value); renderModal(); } });
      });
      var saveE = $('aiMultiEditSaveBtn'); if (saveE) saveE.addEventListener('click', function () {
        var a = S.actions[editIdx]; if (!a) return;
        els.aiBody.querySelectorAll('[data-act-field]').forEach(syncEditField);
        var invalid = validateActions([a]);
        if (invalid) { S.error = invalid; renderModal(); return; }
        try { prepareActionForSave(a); } catch (eP) {}
        var res1 = null, err1 = null;
        try { res1 = applyOne(a, 'mc' + editIdx); } catch (eA) { err1 = String((eA && eA.message) || eA); }
        if (err1) { S.error = '저장에 실패했어요: ' + err1; renderModal(); return; }
        var doneItem = { kind: a.kind, tab: a.tab, title: a.title || (a.data && (a.data.title || a.data.name)) || KIND_LABELS[a.kind], result: res1 };
        try { if (window.WooriAIApp && WooriAIApp.reloadAll) WooriAIApp.reloadAll(); } catch (eR) {}
        try { if (window.HouseSync && typeof HouseSync.push === 'function') HouseSync.push(); } catch (eR2) {}
        S.applied = S.applied || { items: [], rules: [], ruleCommands: [], firstTab: a.tab || 'ledger' };
        S.applied.items.push(doneItem);
        S.actions.splice(editIdx, 1);
        S.mcEditing = null; S.error = '';
        if (S.actions.length) { S.view = 'multi_check'; renderModal(); }   // 창을 닫지 않고 남은 미등록 항목 목록으로 자동 복귀
        else { S.view = 'success'; renderModal(); }
      });
      var cancelE = $('aiMultiEditCancelBtn'); if (cancelE) cancelE.addEventListener('click', function () { S.mcEditing = null; S.error = ''; S.view = 'multi_check'; renderModal(); });
      return;
    }
    els.aiBody.querySelectorAll('[data-mc-check]').forEach(function (el) {
      el.addEventListener('change', function () {
        var i = Number(el.getAttribute('data-mc-check')); var a = S.actions[i]; if (!a) return;
        a._include = !!el.checked; S.error = ''; renderModal();
      });
    });
    els.aiBody.querySelectorAll('[data-mc-edit]').forEach(function (b) {
      b.addEventListener('click', function () { S.mcEditing = Number(b.getAttribute('data-mc-edit')); S.error = ''; renderModal(); });
    });
    var saveM = $('aiMultiSaveBtn'); if (saveM) saveM.addEventListener('click', function () {
      var keep = (S.actions || []).filter(function (a) { return a._include !== false; });
      if (!keep.length) { S.error = '저장할 항목을 하나 이상 체크해 주세요.'; renderModal(); return; }
      S.actions = keep; S.error = '';
      saveAll();
    });
    var cancelM = $('aiMultiCancelBtn'); if (cancelM) cancelM.addEventListener('click', function () { closeAssistant(); });
  }

  /** ✏️ 직접 쓰기 — 읽어 둔 데이터(바코드·상품명·소비기한·금액·첨부 사진)를 버리지 않고 올바른 탭의 추가 창을 미리 채워 연다 */
  function collectManualSnapshot(override) {
    override = override || {};
    var res = S.result || {};
    var p = res.parsed || {};
    var a0 = (S.actions || [])[0] || null;
    var d = (a0 && a0.data) || {};
    var hint = null; try { hint = window.__pjsLiveScanHint || null; } catch (eh) {}
    var prep = null; try { prep = window.__pjsManualPrep || null; } catch (ep) {}
    var barcode = String(override.barcode || res.barcode || d.barcode || (hint && hint.barcode) || (prep && prep.barcode) || '').replace(/\s/g, '');
    var productName = String(override.productName || d.name || (hint && hint.name) || (prep && prep.productName) || '').trim();
    var expiryDate = String(override.expiryDate || d.expiry || (hint && (hint.date || hint.expiry)) || (prep && prep.expiryDate) || '').trim();
    var amount = Number(override.amount || d.amount || p.amount || 0) || 0;
    var merchant = String(override.merchant || (a0 && a0.kind === 'tx' ? d.title : '') || p.merchant || '').trim();
    var rawText = String(override.rawText || S.ocrText || (hint && hint.mergedText) || (prep && prep.rawText) || '');
    var photoDataUrl = String(override.photoDataUrl || '');
    if (!photoDataUrl) {
      for (var i = 0; i < (S.images || []).length; i++) { var im = S.images[i]; if (im && !isPdfItem(im) && (im.dataUrl || im.thumb)) { photoDataUrl = im.dataUrl || im.thumb; break; } }
    }
    if (!photoDataUrl && prep && prep.photoDataUrl) photoDataUrl = prep.photoDataUrl;
    var isFood = false;
    if (barcode || (a0 && (a0.kind === 'fridge_item' || a0.kind === 'pantry_item' || a0.kind === 'med_item' || a0.tab === 'fridge' || a0.tab === 'pantry' || a0.tab === 'med')) || res.labelInfo || (hint && hint.productOnly)) isFood = true;
    if (res.cancel) isFood = false;
    var isExpense = (a0 && a0.kind === 'tx') || amount > 0 || !!p.merchant;
    // 🍜 v2.0.11 (#32) — 식료품(컵라면·치즈볶이 같은 포장 식품) 스캔이 가계부 '내역 추가'가 아니라 냉장고로 가야 한다
    //   ① 라이브 스캔이 상품(productOnly)으로 읽었고 영수증이 아니면 AI가 tx로 잘못 분류했어도 냉장고로 ② 소비기한이 함께 읽힌 상품 이름이면 식료품
    if (!res.cancel) {
      var hintReceipt = !!(hint && hint.receiptOnly);
      if (hint && hint.productOnly && !hintReceipt) isFood = true;
      if (!isFood && !hintReceipt && productName && expiryDate && !(amount > 0 && p.merchant)) isFood = true;
      if (isFood && !(hint && (hint.productOnly || hint.barcode))) {
        // 영수증 지출(a0.kind tx + 금액·가맹점)은 식료품으로 덮지 않는다
        if (a0 && a0.kind === 'tx' && (amount > 0 || p.merchant)) isFood = false;
      }
    }
    var targetTab = String(override.targetTab || '');
    if (!targetTab) targetTab = isFood ? ((a0 && a0.kind === 'pantry_item') ? 'pantry' : 'fridge') : (isExpense ? 'ledger' : (prep && prep.targetTab) || 'ledger');
    if (targetTab === 'med') targetTab = 'fridge';
    return {
      barcode: barcode, productName: productName, title: productName || merchant, expiryDate: expiryDate, amount: amount, merchant: merchant,
      note: (String(override.note || d.note || '') || '').trim(), rawText: rawText, photoDataUrl: photoDataUrl, targetTab: targetTab,
      qty: Number(d.qty) || 0, date: /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || p.date || '')) ? String(d.date || p.date) : '',
      scannedAt: Date.now()
    };
  }
  function openManualEntry(override) {
    var snap = collectManualSnapshot(override || {});
    try { window.__pjsManualSnapshot = snap; } catch (eSn) {}
    try { window.__pjsManualPrep = null; } catch (eSp) {}
    closeAssistant(true);
    var opened = null;
    try { if (typeof window.WooriManualOpen === 'function') opened = window.WooriManualOpen(snap); } catch (eO) {}
    if (!opened) {
      try { if (window.WooriAIApp && typeof window.WooriAIApp.switchHub === 'function') window.WooriAIApp.switchHub(snap.targetTab === 'ledger' ? 'ledger' : 'fridge'); } catch (e) {}
      setTimeout(function () { try { var b = $('openAddBtn'); if (b) b.click(); } catch (e2) {} }, 80);
    }
    return snap;
  }

  function htmlLoading() {
    var prog = (S && S.progress && S.progress.total > 1) ? S.progress : null;
    var title = prog
      ? '✨ AI 정밀 분석이 PDF를 나눠 정리하고 있어요… (' + prog.done + '/' + prog.total + ')'
      : '✨ AI 정밀 분석이 사진·PDF와 메모를 정리하고 있어요…';
    var sub = prog
      ? 'PDF를 3쪽씩 자동으로 나눠 순차 분석한 뒤 결과를 합쳐 한 번에 보여 드려요.<br>묶음마다 10~25초 걸려요.'
      : '제품이 생소하면 웹 검색으로 확인한 뒤 탭과 카테고리를 정해요.<br>보통 10~25초 걸려요.';
    return '<div class="ai-center"><div class="ai-spinner"></div><div style="font-size:14px;font-weight:800;" id="aiLoadingTitle">' + title + '</div><div class="ai-lead" style="margin-top:6px;"><span class="ai-badge ai">✨ AI 정밀 분석</span> ' + sub + '</div></div>';
  }

  function htmlQuestions() {
    var qs = S.questions || [];
    var draftN = (S.actions || []).length;
    return '' +
      '<div class="ai-step">2 / 3 · 정확히 넣기 위한 확인 <span class="ai-badge ai">✨ AI 정밀 분석</span></div>' +
      htmlError() +
      (S.result && S.result.summary ? '<div class="ai-summary">' + esc(S.result.summary) + '</div>' : '') +
      '<div class="ai-lead" id="aiQLocalNote">답을 고르면 <b>AI를 다시 부르지 않고 0원으로 바로</b> 초안 ' + draftN + '개 항목에 반영해 <b>3 / 3 미리보기</b>로 넘어가요.</div>' +
      qs.map(function (q, i) {
        var ch = S.answerMap[q.id] || '';
        var isCustom = ch && q.options.indexOf(ch) < 0;
        return '<div class="ai-card" data-q-card="' + esc(q.id) + '">' +
          '<div class="ai-card-title"><strong>' + (i + 1) + '. ' + esc(q.question) + '</strong>' + (q.item ? '<span class="ai-badge">' + esc(q.item) + '</span>' : '') + '</div>' +
          (q.why ? '<div class="ai-lead">' + esc(q.why) + '</div>' : '') +
          '<div class="ai-question-options">' + q.options.map(function (opt) {
            return '<button type="button" class="ai-opt' + (ch === opt ? ' active' : '') + '" data-qid="' + esc(q.id) + '" data-answer="' + esc(opt) + '">' + esc(opt) + '</button>';
          }).join('') + '</div>' +
          '<input class="input ai-input ai-custom" data-qcustom="' + esc(q.id) + '" placeholder="목록에 없으면 직접 입력" value="' + esc(isCustom ? ch : '') + '">' +
        '</div>';
      }).join('') +
      '<div class="ai-lead">고른 답은 저장할 때 🧠 우리집 규칙으로도 함께 배워요. 답을 모르거나 건너뛰려면 아래 <b>[건너뛰고 바로 미리보기 →]</b>를 누르세요.</div>' +
      '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiQBackBtn" style="height:44px;font-size:13.5px;">처음부터</button><button type="button" class="btn-soft" id="aiQSkipBtn" style="height:44px;font-size:13.5px;">건너뛰고 바로 미리보기 →</button></div>' +
      '<button type="button" class="btn-primary" id="aiQContinueBtn" style="height:44px;font-size:14px;width:100%;">답변 반영하고 미리보기 →</button>';
  }

  /** 🧠 2/3단계 답변을 1단계 초안 actions에 0원 로컬로 즉시 결합한다 (AI 재호출 없음) */
  function normalizeAnswerMethod(ans) {
    var t = String(ans || '');
    if (/체크/.test(t)) return '체크카드';
    if (/현금/.test(t)) return '현금';
    if (/계좌|이체/.test(t)) return '계좌이체';
    if (/지역화폐/.test(t)) return '지역화폐';
    if (/페이|간편/.test(t)) return '간편결제(페이)';
    if (/신용|카드/.test(t)) return '신용카드';
    return '';
  }
  function appendAnswerNote(note, txt) {
    var n = String(note || '').trim();
    if (!txt) return n;
    if (n && n.indexOf(txt) >= 0) return n;
    return n ? (n + ' · ' + txt) : txt;
  }
  function fridgeSlotOfZone(zone) {
    try {
      var fz = window.WooriFridgeZones;
      if (fz && typeof fz.defaultLocForZone === 'function') {
        var lc = fz.defaultLocForZone(zone);
        if (lc) return lc;
      }
    } catch (e) {}
    return zone === 'freezer' ? 'freezer' : (zone === 'pantry' ? 'room_temp' : 'fridge_veg');
  }
  function applyAnswerToDraftActions(a) {
    var field = String(a.field || '').toLowerCase();
    var item = String(a.item || '').trim();
    var ans = String(a.answer || '').trim();
    if (!ans) return 0;
    var acts = S.actions || [];
    var targetIdx = [];
    if (item) {
      acts.forEach(function (act, i) {
        var d = act.data || {};
        var nm = String(d.name || d.title || act.title || '');
        if (nm && (nm.indexOf(item) >= 0 || item.indexOf(nm) >= 0)) targetIdx.push(i);
      });
    }
    if (!targetIdx.length) {
      if (field === 'who' || field === 'payer' || field === 'method' || field === 'category' || field === 'type' || field === 'fixed' || field === 'date' || field === 'installmentmonths') {
        acts.forEach(function (act, i) { if (act.kind === 'tx' || act.kind === 'transaction') targetIdx.push(i); });
      } else if (field === 'zone' || field === 'loc' || field === 'storage') {
        acts.forEach(function (act, i) { if (act.kind === 'fridge_item') targetIdx.push(i); });
      }
      if (!targetIdx.length) acts.forEach(function (act, i) { targetIdx.push(i); });
    }
    var changed = 0;
    targetIdx.forEach(function (i) {
      var act = acts[i], d = act.data || (act.data = {});
      if (field === 'who' || field === 'payer') { d.who = ans; changed++; }
      else if (field === 'method') {
        var m = normalizeAnswerMethod(ans);
        if (m) { d.method = m; changed++; }
        if (/카드|페이|현금|계좌/.test(ans)) d.note = appendAnswerNote(d.note, ans + ' 결제');
      }
      else if (field === 'category') { d.category = ans; changed++; }
      else if (field === 'type') {
        var ty = /수입/.test(ans) ? '수입' : (/이체/.test(ans) ? '이체' : (/저축|투자/.test(ans) ? '저축·투자' : (/지출/.test(ans) ? '지출' : '')));
        if (ty) { d.type = ty; changed++; }
      }
      else if (field === 'fixed') { d.fixed = /^(예|네|고정|응|맞|true|1|y)/i.test(ans); changed++; }
      else if (field === 'date') {
        var dm = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(ans);
        if (dm) { d.date = dm[1] + '-' + ('0' + dm[2]).slice(-2) + '-' + ('0' + dm[3]).slice(-2); changed++; }
      }
      else if (field === 'installmentmonths') {
        var n = Number(String(ans).replace(/[^0-9]/g, ''));
        if (n >= 1) { d.installmentMonths = Math.min(120, n); changed++; }
      }
      else if (field === 'zone' || field === 'loc' || field === 'storage') {
        if (act.kind === 'fridge_item') {
          if (/냉동/.test(ans)) { d.zone = 'freezer'; d.loc = fridgeSlotOfZone('freezer'); }
          else if (/실온|상온|팬트리|창고/.test(ans)) { d.zone = 'pantry'; d.loc = ''; }
          else { d.zone = 'fridge'; d.loc = /야채|신선/.test(ans) ? 'fridge_veg' : (/문|도어/.test(ans) ? 'fridge_door' : fridgeSlotOfZone('fridge')); }
          changed++;
        } else if (act.kind === 'pantry_item') {
          d.cat = /욕실|화장실/.test(ans) ? 'bath' : (/세탁|청소/.test(ans) ? 'laundry' : (/주방/.test(ans) ? 'kitchen' : (/반려|사료/.test(ans) ? 'pet' : 'food')));
          changed++;
        }
      }
      else if (field === 'name' || field === 'item' || field === 'owner' || field === '복용자') {
        if (act.kind === 'med_item' && (field === 'owner' || field === '복용자')) { d.owner = ans; changed++; }
        else if (d.name != null) { d.name = ans; changed++; }
      }
      else {
        d.note = appendAnswerNote(d.note, '답변: ' + ans);
        changed++;
      }
    });
    return changed;
  }

  function bindQuestions() {
    els.aiBody.querySelectorAll('[data-answer]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var qid = btn.dataset.qid;
        S.answerMap[qid] = btn.dataset.answer;
        var card = btn.closest('[data-q-card]');
        if (card) {
          card.querySelectorAll('[data-answer]').forEach(function (b) { b.classList.toggle('active', b === btn); });
          var ci = card.querySelector('[data-qcustom]'); if (ci) ci.value = '';
        }
      });
    });
    els.aiBody.querySelectorAll('[data-qcustom]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var qid = inp.dataset.qcustom;
        var v = inp.value.trim();
        if (v) {
          S.answerMap[qid] = v;
          var card = inp.closest('[data-q-card]');
          if (card) card.querySelectorAll('[data-answer]').forEach(function (b) { b.classList.remove('active'); });
        } else if (S.answerMap[qid] && (S.questions.find(function (q) { return q.id === qid; }) || {}).options.indexOf(S.answerMap[qid]) < 0) {
          delete S.answerMap[qid];
        }
      });
    });
    var back = $('aiQBackBtn'); if (back) back.addEventListener('click', function () { S.error = ''; S.view = 'input'; renderModal(); });
    // ⚡ 2/3단계 → 3/3단계: AI 재호출 없이 고른 답을 초안에 0원 즉시 결합한다 (에러·타임아웃으로 갇히지 않음)
    function combineAnswersAndGoPreview(skip) {
      var qs = S.questions || [];
      var answered = 0;
      qs.forEach(function (q) {
        var ans = String(S.answerMap[q.id] || '').trim();
        if (!ans) return;
        S.answerLog = S.answerLog.filter(function (a) { return a.questionId !== q.id; });
        S.answerLog.push({ questionId: q.id, question: q.question, answer: ans, field: q.field || '', item: q.item || '' });
        try { answered += applyAnswerToDraftActions({ questionId: q.id, question: q.question, answer: ans, field: q.field || '', item: q.item || '' }); } catch (eAns) {}
      });
      if (!Array.isArray(S.actions)) S.actions = [];
      S.error = '';
      S.notice = skip
        ? '⏭️ 질문을 건너뛰고 바로 미리보기로 왔어요. 남은 내용은 미리보기 카드에서 직접 고칠 수 있어요.'
        : (answered ? ('⚡ 답변 ' + answered + '곳을 0원으로 바로 반영했어요 (AI 재호출 없음). 미리보기에서 확인·수정 후 저장하세요.') : '미리보기에서 직접 확인·수정 후 저장하세요.');
      S.view = 'preview';
      renderModal();
    }
    var go = $('aiQContinueBtn');
    if (go) go.addEventListener('click', function () { combineAnswersAndGoPreview(false); });
    var skipBtn = $('aiQSkipBtn');
    if (skipBtn) skipBtn.addEventListener('click', function () { combineAnswersAndGoPreview(true); });
  }

  /* ------------------------------------------------------------------
   * 2. 이미지 준비 · AI 호출
   * ------------------------------------------------------------------ */
  // 🖼️ 냉장·식재료 사진 썸네일(정사각 128px JPEG) — 올린 사진 가운데를 잘라 작게 만든다. 항목의 photo 필드에 저장된다.
  function makePhotoThumb(dataUrl, size) {
    return new Promise(function (resolve) {
      try {
        var img = new Image();
        img.onerror = function () { resolve(''); };
        img.onload = function () {
          try {
            var s = Number(size) || 128;
            var w0 = img.naturalWidth || img.width || 1;
            var h0 = img.naturalHeight || img.height || 1;
            var side = Math.min(w0, h0);
            var canvas = document.createElement('canvas');
            canvas.width = s; canvas.height = s;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, s, s);
            ctx.drawImage(img, (w0 - side) / 2, (h0 - side) / 2, side, side, 0, 0, s, s);
            var out = canvas.toDataURL('image/jpeg', 0.72);
            resolve(/^data:image\//.test(out || '') ? out : '');
          } catch (e) { resolve(''); }
        };
        img.src = String(dataUrl || '');
      } catch (e) { resolve(''); }
    });
  }

  function compressImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//i.test(file.type || 'image/')) { reject(new Error('not_image')); return; }
      if (file.size > 25 * 1024 * 1024) { reject(new Error('too_large')); return; }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('read_failed')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('decode_failed')); };
        img.onload = function () {
          try {
            var maxSide = 1600;
            var w0 = img.naturalWidth || img.width || 1;
            var h0 = img.naturalHeight || img.height || 1;
            var scale = Math.min(1, maxSide / Math.max(w0, h0));
            var w = Math.max(1, Math.round(w0 * scale));
            var h = Math.max(1, Math.round(h0 * scale));
            var canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            var dataUrl = canvas.toDataURL('image/jpeg', 0.82);
            if (!dataUrl || dataUrl.indexOf('data:image/') !== 0) { reject(new Error('encode_failed')); return; }
            // ⚡ 무료 OCR은 압축 재인코딩으로 글자가 뭉개지지 않도록 원본 이미지를 쓴다(미리보기·AI 전송은 압축본).
            var srcUrl = String(reader.result || '');
            var ocrDataUrl = (srcUrl.indexOf('data:image/') === 0 && file.size <= 12 * 1024 * 1024) ? srcUrl : dataUrl;
            resolve({ dataUrl: dataUrl, mimeType: 'image/jpeg', ocrDataUrl: ocrDataUrl });
          } catch (e) { reject(e); }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function readRulesForPrompt() {
    var out = [];
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf(RULE_PREFIX) !== 0) continue;
        var raw = LS.getItem(k);
        if (!raw) continue;
        var obj = null;
        try { obj = JSON.parse(raw); } catch (e) { obj = null; }
        if (obj && typeof obj === 'object') {
          var val = String(obj.value || obj.text || '').trim();
          if (val) out.push({ slug: k.slice(RULE_PREFIX.length), title: String(obj.title || ''), value: val });
        } else if (String(raw).trim()) {
          out.push({ slug: k.slice(RULE_PREFIX.length), title: '', value: String(raw).trim().slice(0, 300) });
        }
      }
    } catch (e) {}
    return out.sort(function (a, b) { return a.slug.localeCompare(b.slug); });
  }

  function readWallets() {
    var arr = [];
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf('pay_wallet_') !== 0) continue;
        try {
          var w = JSON.parse(LS.getItem(k));
          if (w && w.name) arr.push({ name: String(w.name), owner: String(w.owner || '공동'), balance: Number(w.balance) || 0, discountPct: Number(w.discountPct) || 0, note: String(w.note || '') });
        } catch (e2) {}
      }
    } catch (e) {}
    return arr;
  }

  function inventoryNames(prefix, mapFn, limit) {
    var out = [];
    try {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf(prefix) !== 0) continue;
        try {
          var o = JSON.parse(LS.getItem(k));
          var n = mapFn(o);
          if (n) out.push(n);
        } catch (e) {}
      }
    } catch (e) {}
    return Array.from(new Set(out)).slice(0, limit || 40);
  }

  function inventoryDetailForAI() {
    var out = [];
    ['fridge_item', 'pantry_item', 'med_item', 'insurance'].forEach(function (kind) {
      try {
        existingRecordsForKind(kind).forEach(function (r) {
          if (out.length >= 48) return;
          out.push({ tab: r.tab, name: r.name, expiry: r.expiry || '', note: r.note || '' });
        });
      } catch (e) {}
    });
    return out;
  }
  function recordLastCapture(res) {
    try {
      if (!res) return;
      var items = (res.actions || []).map(function (a) {
        var d = a.data || {};
        var nm = String(d.name || d.title || a.title || '');
        var mfgM = /제조일?\s*[:：]?\s*(\d{4}[-.\/]\d{1,2}[-.\/]\d{1,2})/.exec(String(d.note || ''));
        var volM = /\((\d+(?:\.\d+)?\s*(?:g|kg|ml|mL|L|ℓ))\)/.exec(nm);
        return {
          kind: a.kind, name: nm, expiry: String(d.expiry || ''), note: String(d.note || ''),
          amount: Number(d.amount || d.price || 0) || 0, currency: String(d.currency || ''),
          merchant: a.kind === 'tx' ? String(d.title || a.title || '') : '',
          mfg: mfgM ? mfgM[1].replace(/[.\/]/g, '-') : '', volume: volM ? volM[1] : '',
          brand: nm.split(' ')[0] || '', foodType: String(d.foodType || ''), loc: String(d.loc || ''), zone: String(d.zone || ''),
          barcode: String(d.barcode || ''), tags: Array.isArray(d.tags) ? d.tags : [],
          medicalBill: d.medicalBill || null, originalAmount: Number(d.originalAmount || 0) || 0,
          dept: d.medicalBill && d.medicalBill.dept ? d.medicalBill.dept : ''
        };
      });
      var extra = [];
      var li = res.labelInfo || {};
      if (li.mfgDate) extra.push('제조일 ' + li.mfgDate);
      if (li.volume) extra.push('용량 ' + li.volume);
      if (li.foodType) extra.push('식품유형 ' + li.foodType);
      if (li.brand) extra.push('브랜드 ' + li.brand);
      if (li.barcode) extra.push('바코드 ' + li.barcode);
      var rawText = String(res.ocrText || '');
      var rawLines = rawText.split(/\n+/).map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(function (x) { return x && x.length <= 100; });
      var hints = [];
      rawLines.forEach(function (t) {
        if (t.length < 3 || t.length > 90) return;
        if (/(주의|알레르기|원재료|성분|보관\s*방법|보관방법|원산지|품목보고번호|제조원|냉장\s*보관|실온\s*보관|개봉\s*후|품질유지기한|cautions|allergen|ingredients|storage|origin)/i.test(t)) {
          if (hints.indexOf(t) < 0) hints.push(t);
        }
      });
      var rec = {
        version: 1, at: Date.now(), source: res.source || res.provider || '', summary: String(res.summary || '').slice(0, 200),
        confidenceLevel: res.confidenceLevel || '', labelInfo: res.labelInfo || null,
        parsed: res.parsed ? { amount: res.parsed.amount || 0, originalAmount: res.parsed.originalAmount || 0, merchant: res.parsed.merchant || '', date: res.parsed.date || '', currency: res.parsed.currency || '', category: res.parsed.category || '', method: res.parsed.method || '', receiptItems: (res.parsed.receiptItems || []).slice(0, 20) } : null,
        items: items, extra: extra, hints: hints.slice(0, 12), rawLines: rawLines.slice(0, 30)
      };
      LS.setItem('pjs_last_capture_v1', JSON.stringify(rec));
    } catch (e) {}
  }
  function recordLastSaved(applied, actions) {
    try {
      var items = [];
      (applied || []).forEach(function (ap, idx) {
        var a = (actions || [])[idx] || {};
        var d = a.data || {};
        items.push({ kind: a.kind, tab: a.tab, name: String(d.name || d.title || a.title || ''), expiry: String(d.expiry || ''), note: String(d.note || ''), amount: Number(d.amount || d.price || 0) || 0 });
      });
      LS.setItem('pjs_last_saved_v1', JSON.stringify({ at: Date.now(), items: items }));
    } catch (e) {}
  }
  function reorgPendingPreview() {
    try {
      if (S.view !== 'preview' || !Array.isArray(S.actions) || !S.actions.length) return 0;
      var fixed = sanityCheckActions(normalizeRecognizedActions(decoratePreviewActions(S.actions.slice())), S.result);
      S.actions = fixed;
      S.error = '';
      renderModal();
      return fixed.length;
    } catch (e) { return 0; }
  }
  function buildContext() {
    var cats = CATEGORY_OPTIONS.slice();
    var methods = METHOD_OPTIONS.slice();
    try {
      if (window.WooriAIApp && Array.isArray(window.WooriAIApp.categories)) {
        window.WooriAIApp.categories.forEach(function (c) { if (c && c.name && cats.indexOf(c.name) < 0) cats.push(c.name); });
      }
      if (window.WooriAIApp && Array.isArray(window.WooriAIApp.methods)) {
        window.WooriAIApp.methods.forEach(function (m) { if (m && m.name && methods.indexOf(m.name) < 0) methods.push(m.name); });
      }
    } catch (e) {}
    var fridgeNames = inventoryNames('custom_', function (o) { return o && o.status !== 'consumed' ? String(o.name || '') : ''; }, 35)
      .concat(inventoryNames('item_', function (o) { return o && o.status !== 'consumed' ? String(o.name || '') : ''; }, 15));
    var ctx = {
      today: todayIsoLocal(),
      people: people(),
      med_owners: medOwners(),
      tabs: TAB_DEFS.map(function (t) { return { key: t[0], label: t[1] }; }),
      categories: Array.from(new Set(cats)),
      methods: Array.from(new Set(methods)),
      wallets: readWallets(),
      inventory: {
        fridge: Array.from(new Set(fridgeNames)).slice(0, 40),
        pantry: inventoryNames('pantry_item_', function (o) { return o && !o.deleted ? String(o.name || '') : ''; }, 35),
        med: inventoryNames('med_item_', function (o) { return String(o && o.name || ''); }, 30),
        // 📦 2026-12-29 기존 등록 항목 목록(기한·메모 포함)을 분석·매칭에 함께 넘긴다 — 중복 신규 추가 대신 빈 칸만 채우도록
        items: inventoryDetailForAI()
      },
      // 🗣️ 2026-12-29 직전 대화 맥락(2~3마디) · 지금 열린 탭 · 방금 올린 사진/직전 저장 항목
      recent: (function () {
        var outR = { conversation: [], currentTab: '', lastCapture: null, lastSaved: null };
        try {
          var ca = JSON.parse(LS.getItem('gamja_chat_ctx_v1') || '[]');
          if (Array.isArray(ca)) outR.conversation = ca.slice(-6).map(function (c) { return { role: String(c.role || ''), text: String(c.text || '').slice(0, 160) }; });
        } catch (eCv1) {}
        try {
          var hv = document.querySelector('.hub-view.active');
          if (hv && hv.id && hv.id.indexOf('hub') === 0) outR.currentTab = hv.id.slice(3).toLowerCase();
        } catch (eTb1) {}
        try { var lc = readJsonKey('pjs_last_capture_v1'); if (lc) outR.lastCapture = { at: lc.at || 0, summary: String(lc.summary || '').slice(0, 160), items: (lc.items || []).slice(0, 8).map(function (x) { return { kind: x.kind, name: x.name, expiry: x.expiry || '', note: x.note || '', amount: x.amount || 0 }; }) }; } catch (eLc1) {}
        try { var ls = readJsonKey('pjs_last_saved_v1'); if (ls) outR.lastSaved = { at: ls.at || 0, items: (ls.items || []).slice(0, 8).map(function (x) { return { kind: x.kind, name: x.name, amount: x.amount || 0 }; }) }; } catch (eLs1) {}
        return outR;
      })()
    };
    // 🐱 개인정보 제외 사용자 생활 데이터 자동 반영 (가계부 패턴·냉장고·팬트리·약·접종·학습 규칙)
    try { if (window.WooriGamjaBrain && typeof window.WooriGamjaBrain.aiContext === 'function') ctx.life = window.WooriGamjaBrain.aiContext(); } catch (eLife) {}
    return ctx;
  }

  function aiEndpoint() {
    var c = window.APP_CONFIG || {};
    var url = String(c.AI_FUNCTION_URL || '').trim();
    if (!url && c.SUPABASE_URL) url = String(c.SUPABASE_URL).replace(/\/+$/, '') + '/functions/v1/ai-assistant';
    return url;
  }

  /** 🎯 v1.0.220 — 유료 AI(Gemini) 호출 때마다 맨 앞에 붙는 '포켓집사 최종 목표·행동 규칙' 지시문.
   *  · 비용 최소화: 한 번의 호출에서 다시 0원 로컬로 맞힐 수 있는 핵심 필드까지 받아 영구 기억한다.
   *  · 서버가 action.data 의 note 만 보존(200자)하므로, 재사용 필드는 각 품목 note 맨 앞에 [학습] 한 줄로 받는다.
   *    → 사용자가 [확인 및 저장]을 누른 뒤에만 rememberTriple / ai-learning-rules 로 저장(추측값 저장 금지). */
  function goalDirectiveBlock() {
    return '[포켓집사 최종 목표·행동 규칙 — 모든 응답에 최우선 적용]\n' +
      '목적: 사용자가 기록을 남기지 않아도 보여 주는 것만으로 정확·신뢰·비용 최소화를 이루는 한국 살림·가계부·자산 비서.\n' +
      '1. 바코드·1/2층 검증값은 절대 변경·추측 금지. 안 보이는 상품명·용량·유통기한·금액은 지어내지 말고 비워 두거나 "확인 필요"로 표시.\n' +
      '2. 보관 위치는 반드시 한글 표기(실온 · 팬트리, 신선·야채칸, 냉동실 등) — 내부 영어 키 노출 금지.\n' +
      '3. 영수증은 단가×수량=금액, 항목 합=총액 검산 후 불일치 시 차이를 명시.\n' +
      '4. 다음부터 0원 로컬로 맞히도록 확정 가능한 핵심 필드만 정제해 반환. 품목 note 맨 앞에 한 줄 `[학습] 정식상품명=..|브랜드=..|용량/규격=..|kcal=..|식품군=..|보관=..|소비기한=..|제조일=..|바코드=..`, 가계부는 `[학습] 가게명=..|업종=..|결제수단=..|총액=..|할인=..|부가세=..|품목=상품명x수량@단가=금액` (보이는 값만, 없으면 생략 — 사용자 확인·저장 후에만 0원 기억으로 저장됨).\n' +
      '5. 개인 신상(이름·주민번호·계좌·카드 전체 번호·주소)은 추론·기록 대상에서 제외.\n\n';
  }

  /** ✨ v1.0.219 — Tier 1/2에서 검증한 바코드·상품명·용량·열량·보관위치·OCR 글자를
   *  AI(Gemini) 프롬프트 맨 앞에 "최우선 사실"로 주입한다 — 바코드가 8801043047661(부대찌개 92g)인데
   *  농심 육개장 사발면 86g 으로 지어내는 환각을 원천 차단. */
  function verifiedClueBlock() {
    var clues = [];
    try { if (S && Array.isArray(S.clues)) clues = clues.concat(S.clues.filter(Boolean)); } catch (eC0) {}
    try { if (S && Array.isArray(S.liveClues)) clues = clues.concat(S.liveClues.filter(Boolean)); } catch (eC1) {}
    try {
      var ls = window.__pjsLiveScanHint;
      if (ls && ls.barcodeItem && ls.barcodeItem.ok && ls.barcodeItem.item) {
        clues.push({ barcode: String(ls.barcode || '').replace(/[^0-9]/g, ''), barcodeName: ls.barcodeItem.item.name || '', barcodeQty: ls.barcodeItem.item.qty || ls.barcodeItem.item.spec || '', barcodeKcal: Number(ls.barcodeItem.item.kcal) || 0, barcodeStorage: ls.barcodeItem.item.storage || '', barcodeSourceLabel: '바코드', ocrText: ls.mergedText || '' });
      }
    } catch (eC2) {}
    var goal = goalDirectiveBlock();
    if (!clues.length) return goal;
    var lines = [], seen = {};
    clues.forEach(function (c) {
      if (!c) return;
      if (c.barcode && c.barcodeName) {
        var key = 'b:' + c.barcode + '|' + c.barcodeName; if (seen[key]) return; seen[key] = 1;
        var bits = [c.barcodeQty, c.barcodeKcal ? c.barcodeKcal + ' kcal' : '', c.barcodeStorage || c.barcodeDisplayLoc].filter(Boolean);
        lines.push('· 바코드 ' + c.barcode + ' = ' + c.barcodeName + (bits.length ? ' · ' + bits.join(' · ') : '') + ' — ' + (c.barcodeSourceLabel ? c.barcodeSourceLabel + ' ' : '') + '확실 ✓');
      } else if (c.barcode) {
        var kb = 'b:' + c.barcode; if (!seen[kb]) { seen[kb] = 1; lines.push('· 바코드 ' + c.barcode + ' — 사전에 없는 번호예요. 상품명을 지어내지 말고 사진 글씨와 단서만 쓰세요.'); }
      }
      if (c.visualMatch && c.visualMatch.name) lines.push('· 앞면 벡터 지문 일치(내 기억): ' + c.visualMatch.name + (c.visualMatch.code ? ' · 바코드 ' + c.visualMatch.code : ''));
      if (c.reverseMatch) lines.push('· 앞면 글씨 37.8만 역검색 일치: ' + c.reverseMatch);
      if (c.candidate && c.candidate.name) lines.push('· 앞면 글씨 후보(아직 미확정): ' + c.candidate.name + (c.candidate.qty ? ' · ' + c.candidate.qty : ''));
      if (c.ocrText) { var ot = String(c.ocrText).replace(/\s+/g, ' ').trim().slice(0, 300); if (ot) lines.push('· 사진에서 0원 OCR로 읽은 글자: ' + ot); }
    });
    if (!lines.length) return goal;
    return '[검증된 근거 — 최우선 사실 · 아래 근거와 다른 상품명으로 절대 추측하지 말 것]\n' + lines.join('\n') + '\n' + goal +
      '→ 바코드와 검증된 상품명이 있으면 그 상품명·용량·열량·보관 위치를 그대로 사용하고 다른 라면·다른 용량(예: 육개장 사발면 86g 등)으로 바꾸지 마세요. 검증 근거와 다른 이름을 지어내면 틀린 답입니다.\n\n';
  }

  /* ---------- 🧠 [학습] 태그 → 0원 기억 필드 (저장은 사용자 확인 후에만) ---------- */
  var LEARN_KEY_MAP = {
    '정식상품명': 'name', '상품명': 'name', '브랜드': 'brand', '용량': 'spec', '용량/규격': 'spec', '규격': 'spec',
    '칼로리': 'kcal', 'kcal': 'kcal', '식품군': 'form', '식품유형': 'form', '식품군/유형': 'form', '유형': 'form',
    '보관': 'storage', '보관위치': 'storage', '한글보관위치': 'storage', '바코드': 'barcode',
    '소비기한': 'expiry', '유통기한': 'expiry', '제조일': 'mfgDate',
    '가게명': 'store', '업종': 'category', '카테고리': 'category', '결제수단': 'method', '결제': 'method',
    '총액': 'total', '할인': 'discount', '부가세': 'vat', '품목': 'items'
  };
  /** note 맨 앞(또는 중간) `[학습] 키=값|키=값` 한 줄을 읽어 필드와 깨끗한 note 로 분리 */
  function parseLearnTagNote(note) {
    var s = String(note == null ? '' : note);
    var idx = s.indexOf('[학습]');
    if (idx < 0) return null;
    var after = s.slice(idx + 4);
    var nl = after.indexOf('\n');
    var seg = (nl >= 0) ? after.slice(0, nl) : after;
    var restAfter = (nl >= 0) ? after.slice(nl + 1).trim() : '';
    // '·' 로 이어 쓴 경우에도 필드로 인정 (값에 '='가 있을 때만)
    if (seg.indexOf('=') < 0 && seg.indexOf(':') < 0) return null;
    var parts = (seg.indexOf('|') >= 0) ? seg.split('|') : seg.split('·');
    var fields = {};
    parts.forEach(function (part) {
      var m = /^\s*([^=:：]{1,16}?)\s*[=:：]\s*(.*?)\s*$/.exec(String(part || ''));
      if (!m) return;
      var k = m[1].replace(/\s+/g, '').toLowerCase();
      var v = m[2].trim();
      if (!k || !v) return;
      fields[k] = v;
    });
    var cleanNote = [s.slice(0, idx).trim(), restAfter].filter(Boolean).join(' ').trim();
    return { fields: fields, cleanNote: cleanNote, raw: seg.trim() };
  }
  /** AI가 돌려준 [학습] 필드를 action.data 에 반영(아직 저장 안 함 · note 에서는 태그 제거) */
  function absorbLearnTag(a) {
    if (!a || !a.data) return;
    var d = a.data;
    var parsed = parseLearnTagNote(d.note);
    if (!parsed) return;
    d.note = parsed.cleanNote || '';
    var got = {};
    Object.keys(parsed.fields).forEach(function (k) {
      var key = LEARN_KEY_MAP[k]; if (!key) return;
      var v = String(parsed.fields[k] || '').trim();
      if (!v || /^확인\s*필요$/.test(v) || /^[-–—]+$/.test(v)) return;
      got[key] = v;
    });
    if (!Object.keys(got).length) return;
    d._learn = got;
    if (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item') {
      if (got.name && /확인\s*필요|모름|미상/.test(String(d.name || '')) && !/확인\s*필요|모름|미상/.test(got.name)) d.name = got.name.slice(0, 60);
      if (got.brand && !d.brand) d.brand = got.brand.slice(0, 40);
      if (got.spec && !d.spec) d.spec = got.spec.slice(0, 24);
      if (got.kcal && !(Number(d.kcal) > 0)) { var kk = Number(String(got.kcal).replace(/[^\d.]/g, '')); if (kk > 0) d.kcal = Math.round(kk); }
      if (got.form && !d.form) d.form = got.form.slice(0, 30);
      if (got.storage && !d.storage) d.storage = got.storage.slice(0, 30);
      if (got.barcode) { var bc = (String(got.barcode).match(/\d{8,14}/) || [''])[0]; if (bc && !d.barcode) d.barcode = bc; }
      if (got.expiry && /^\d{4}-\d{2}-\d{2}$/.test(got.expiry) && !d.expiry) d.expiry = got.expiry;
    } else if (a.kind === 'tx') {
      if (got.store && !d.title) d.title = got.store.slice(0, 40);
      if (got.category && (!d.category || d.category === '기타')) d.category = got.category.slice(0, 20);
      if (got.method && (!d.method || d.method === '기타')) d.method = got.method.slice(0, 12);
      if (got.total && !(Number(d.amount) > 0)) { var ta = Number(String(got.total).replace(/[^\d]/g, '')); if (ta > 0) d.amount = ta; }
    }
  }

  function analyzeInput(isFollowup) {
    // 🗣️ 전용판 텍스트 입력: 1차 0원 로컬 파서(학습 규칙 명령 포함) → 미이해/복합이면 아래 AI 호출로 자동 전환
    if (!isFollowup && isPersonal() && !imagesOf().length) {
      var pTxt = String(S.note || '').trim();
      if (pTxt) {
        var pre = preAnalyzePersonalText(pTxt);
        if (pre && pre.done) return;
      }
    }
    var url = aiEndpoint();
    if (!/^https?:\/\//i.test(url)) {
      S.error = 'AI 기능 주소(AI_FUNCTION_URL)가 설정되지 않았어요. www/config.js 를 확인해 주세요.';
      S.view = isFollowup ? 'questions' : 'input';
      renderModal();
      return;
    }
    var imgs = imagesOf();
    // 📄 문서가 담겼을 때: 엑셀·CSV·HTML·TXT·HWPX·DOCX 는 ⚡ 0원 자동 읽기 전용, PDF 만 ✨ AI 정밀 분석(기존 제한 유지)
    if (hasDocs()) {
      var docsNow = docsOf();
      var nonPdf = docsNow.filter(function (d) { return d && d.kind !== 'pdf'; });
      if (nonPdf.length) {
        S.error = '엑셀·CSV·HTML·TXT·HWPX·DOCX 문서는 ⚡ 0원 자동 읽기로 처리해요. (PDF는 ✨ AI 정밀 분석도 가능해요)';
        S.view = isFollowup ? 'questions' : 'input'; renderModal(); return;
      }
      var pdfDocs = docsNow.slice();
      S.view = 'loading';
      els.aiBody.innerHTML = '<div class="ai-center"><div class="ai-spinner"></div><div class="ai-lead">PDF ' + pdfDocs.length + '개를 AI 분석용으로 준비하는 중…</div></div>';
      Promise.all(pdfDocs.map(function (d) { return readPdfFile(d.file); })).then(function (pdfItems) {
        var curImgs = imagesOf();
        var all = curImgs.concat(pdfItems);
        var pages = all.reduce(function (s, x) { return s + (isPdfItem(x) ? pdfUnitPages(x) : 0); }, 0);
        var photoN = all.filter(function (x) { return !isPdfItem(x); }).length;
        if (isPersonal()) {
          if (photoN > AI_MAX_PHOTOS_PERSONAL || pages > AI_MAX_PDF_PAGES_PERSONAL) {
            S.error = '전용판은 사진 ' + AI_MAX_PHOTOS_PERSONAL + '장 · PDF ' + AI_MAX_PDF_PAGES_PERSONAL + '쪽까지 분석할 수 있어요. (지금 PDF ' + pages + '쪽)';
            S.view = 'input'; renderModal(); return;
          }
        } else if (photoN + pages > AI_MAX_PHOTOS) {
          S.error = AI_PAGE_LIMIT_MSG + ' · ⚡ 0원 자동 읽기는 PDF 최대 ' + FREE_DOC_PDF_MAX_PAGES + '쪽까지 무료로 읽어요.';
          S.view = 'input'; renderModal(); return;
        }
        S.images = all;
        S.docs = [];
        syncPrimaryImage();
        S.view = 'input'; renderModal();
        analyzeInput(isFollowup);
      }).catch(function (err) {
        var code = String(err && err.message || '');
        S.error = code === 'pdf_too_large'
          ? (isPersonal() ? 'PDF는 최대 20MB까지 올릴 수 있어요.' : 'PDF는 1회 최대 3쪽(3MB)까지만 AI로 분석할 수 있어요 (⚡ 0원 자동 읽기는 ' + FREE_DOC_PDF_MAX_PAGES + '쪽까지 무료예요)')
          : 'PDF를 읽지 못했어요. ⚡ 0원 자동 읽기로 다시 시도해 주세요.';
        S.view = 'input'; renderModal();
      });
      return;
    }
    // 🐱 감자 두뇌 (0원 로컬) — 사진 없이 메모만 있을 때 두 판 모두 먼저 확인 (조회·수정·삭제·복합·사진·유통기한)
    if (!isFollowup && !imgs.length && S.note && !isPersonal() && handleGamjaNote(S.note)) return;
    // 🗣️ 말로 앱 기능·설정 제어 (0원 로컬) — 사진 없이 메모만 있을 때 먼저 확인
    if (!isFollowup && !imgs.length && S.note && handleNoteAppCommands(S.note)) return;
    var personal = isPersonal();
    // 사진 1장 = 1장, PDF 1쪽 = 1장. 첨부가 없고 메모만 있으면 1장.
    var cost = imgs.length ? totalUnits(imgs) : 1;
    // 첫 분석은 총 장수만큼 크레딧을 쓴다. 같은 분석의 후속 답변(follow-up)은 크레딧을 또 쓰지 않는다.
    var chargeCredits = (isFollowup || personal) ? 0 : cost;
    if (!personal && (imgs.length > AI_MAX_PHOTOS || totalUnits(imgs) > AI_MAX_PHOTOS)) {
      S.error = imgs.length > AI_MAX_PHOTOS
        ? '한 번에 AI 분석은 최대 ' + AI_MAX_PHOTOS + '장까지 올릴 수 있어요. (' + imgs.length + '장 선택됨)'
        : AI_PAGE_LIMIT_MSG;
      S.view = isFollowup ? 'questions' : 'input';
      renderModal();
      return;
    }
    if (personal && totalUnits(imgs) > AI_MAX_PDF_PAGES_PERSONAL) {
      S.error = '전용판은 PDF를 한 번에 최대 ' + AI_MAX_PDF_PAGES_PERSONAL + '쪽까지 분석할 수 있어요. (지금 ' + totalUnits(imgs) + '쪽 담김)';
      S.view = isFollowup ? 'questions' : 'input';
      renderModal();
      return;
    }
    var usageBefore = dailyUsage();
    if (!personal && usageBefore.count + cost > AI_DAILY_LIMIT) {
      S.error = '오늘 AI 분석 한도(' + AI_DAILY_LIMIT + '장)를 모두 사용했어요. 내일 다시 이용하거나 ⚡ 무료 OCR(0원)을 바로 이용해 주세요.';
      S.view = isFollowup ? 'questions' : 'input';
      renderModal();
      return;
    }
    if (chargeCredits > 0 && creditBalance() < chargeCredits) {
      S.needCredits = chargeCredits;
      S.notice = '';
      S.error = '';
      S.view = 'credit';
      renderModal();
      return;
    }
    var cfg = window.APP_CONFIG || {};
    var key = String(cfg.SUPABASE_ANON_KEY || '').trim();
    var previous = null;
    if (isFollowup && S.result) {
      previous = { summary: S.result.summary || '', questions: S.questions || [], actions: S.result.actions || [] };
    }
    var answers = S.answerLog.map(function (a) {
      return { questionId: a.questionId, question: a.question, answer: a.answer, field: a.field, item: a.item };
    });
    // 무료 체험 몫(trialUse): 이번 분석에 쓸 크레딧 중 무료 체험 잔여량에서 먼저 쓴다 (서버가 ANDROID_ID 평생 10장으로 검증·차감)
    var trialUse = (chargeCredits > 0 && !personal) ? Math.min(chargeCredits, trialBalance()) : 0;
    var totalBefore = creditBalance();
    var trialBefore = trialBalance();
    var staticNote = String(S.note || '').trim();

    function buildPayload(imagesList, noteSuffix) {
      var forceMode = String(S.forceMode || '');
      var fmNote = '';
      if (forceMode === 'fridge_layout') {
        fmNote = '\n\n[forceMode: fridge_layout] 이 사진은 냉장고 문을 활짝 연 전체 구조 사진이에요. 안에 식재료가 가득 보여도 fridge_item·tx 같은 actions 는 절대 만들지 말고 actions 는 빈 배열로 둔 채, 오직 냉장고 칸 구조(fridgeLayout: type·doors·doorShelves·mainShelves·drawers·freezer·zones)만 반환해 주세요. 구조를 전혀 알아볼 수 없을 때만 questions 로 다시 찍어 달라고 물어 주세요.';
      }
      return {
        images: imagesList,
        imageBase64: imagesList[0] ? imagesList[0].imageBase64 : '',
        mimeType: imagesList[0] ? imagesList[0].mimeType : '',
        deviceId: aiDeviceId(),
        trialUse: trialUse,
        personal: personal || undefined,
        personalKey: personal ? personalKey() : undefined,
        forceMode: forceMode || undefined,
        note: (verifiedClueBlock() + staticNote + (noteSuffix || '') + fmNote).trim(),
        rules: readRulesForPrompt(),
        context: buildContext(),
        answers: answers,
        previous: previous
      };
    }

    // 서버(ai-assistant) 1회 호출 — 응답 JSON 을 돌려주고, 실패는 코드·메시지가 매핑된 Error 로 reject
    function postAiJson(payload) {
      var ctrl = null, timer = null;
      try {
        if (typeof AbortController === 'function') {
          ctrl = new AbortController();
          timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 75000);
        }
      } catch (e) {}
      var headers = aiHeaders();
      if (key) { headers.apikey = key; headers.Authorization = 'Bearer ' + key; }
      return fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(payload), signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) {
          return res.text().then(function (txt) {
            var data = null;
            try { data = JSON.parse(txt); } catch (e) {}
            return { res: res, data: data, txt: txt };
          });
        })
        .then(function (r) {
          if (timer) clearTimeout(timer);
          if (!r.res.ok || !r.data || r.data.ok !== true) {
            var code = r.data && r.data.code ? String(r.data.code) : '';
            var msg = r.data && r.data.message ? String(r.data.message) : ('HTTP ' + r.res.status);
            var e0;
            if (code === 'MISSING_API_KEY') {
              e0 = new Error('실물 사진은 AI 키 연결 후 자동 인식되며, 지금은 수동 입력 또는 결제 캡처 무료 OCR을 바로 쓰실 수 있어요.\n(AI 서버에 GEMINI_API_KEY 또는 OPENAI_API_KEY가 아직 등록되지 않았어요.)');
            } else if (code === 'MODEL_OUTPUT_ERROR') {
              e0 = new Error('사진이 구겨지거나 찢겨서 정확히 읽지 못했어요. 구입한 곳·금액·품목을 아래 마이크(🎙️)로 알려주시거나 직접 입력해 주세요!');
            } else if (code === 'IMAGE_TOO_LARGE') {
              e0 = new Error('사진이 너무 커요. 조금 더 작은 사진으로 다시 시도해 주세요.');
            } else if (code === 'PDF_TOO_LARGE') {
              e0 = new Error('PDF가 너무 커요. 6MB 이하 PDF로 다시 시도해 주세요.');
            } else if (code === 'TOO_MANY_PAGES') {
              e0 = new Error(personal ? 'PDF 나눠 분석 묶음이 서버 한도를 넘었어요. 다시 시도해 주세요.' : AI_PAGE_LIMIT_MSG);
            } else if (code === 'TOO_MANY_IMAGES') {
              e0 = new Error('한 번에 AI 분석은 최대 ' + (personal ? AI_CHUNK_UNITS : AI_MAX_PHOTOS) + '장까지예요. 사진 수를 줄여 다시 시도해 주세요.');
            } else if (code === 'DAILY_LIMIT_EXCEEDED') {
              e0 = new Error('이 기기에서 오늘 AI 분석 ' + AI_DAILY_LIMIT + '장 한도를 모두 사용했어요. 내일 다시 이용하거나 ⚡ 무료 OCR(0원)을 이용해 주세요.');
            } else if (code === 'TRIAL_EXHAUSTED') {
              e0 = new Error('이 기기의 무료 체험 AI 크레딧 ' + FREE_TRIAL_CREDITS + '장을 모두 사용했어요. (재설치해도 같은 기기에서는 다시 지급되지 않아요)\n📺 리워드 광고를 보고 충전하거나 ⚡ 무료 OCR(0원)을 이용해 주세요.');
            } else if (code === 'GLOBAL_DAILY_LIMIT') {
              e0 = new Error('오늘 AI 분석 사용량이 한도에 도달했어요. 잠시 후 다시 시도하거나 ⚡ 무료 OCR(0원)을 이용해 주세요.');
            } else if (r.res.status === 404) {
              e0 = new Error('실물 사진은 AI 키 연결 후 자동 인식되며, 지금은 수동 입력 또는 결제 캡처 무료 OCR을 바로 쓰실 수 있어요.\n(AI 서버 ai-assistant 함수가 아직 배포되지 않았어요.)');
            } else {
              e0 = new Error('사진을 선명하게 읽지 못했어요. 아래 마이크(🎙️)로 구매처·금액·품목을 말씀해 주시거나 직접 입력해 주세요!');
            }
            e0.code = code;
            try { e0.trial = r.data && r.data.trial ? r.data.trial : null; } catch (_) {}
            throw e0;
          }
          return r.data;
        }, function (err) {
          if (timer) clearTimeout(timer);
          throw err;
        });
    }

    // 전용판: 여러 묶음(PDF 3쪽씩 자동 분할)의 응답을 하나의 미리보기 결과로 합친다.
    function mergeChunkResults(results) {
      var actions = [], questions = [], rules = [], summaries = [], providers = [];
      results.forEach(function (d, ci) {
        if (!d) return;
        if (d.provider) providers.push(d.provider);
        if (d.summary) summaries.push(String(d.summary));
        (Array.isArray(d.rules) ? d.rules : []).forEach(function (r) { rules.push(r); });
        (Array.isArray(d.questions) ? d.questions : []).forEach(function (q) {
          var q2 = clone(q);
          q2.id = 'c' + (ci + 1) + '_' + String(q && q.id != null ? q.id : ('q' + questions.length));
          questions.push(q2);
        });
        (Array.isArray(d.actions) ? d.actions : []).forEach(function (a) { actions.push(a); });
      });
      var fridgeLayout = null;
      results.forEach(function (d) { if (!fridgeLayout && d && d.fridgeLayout && typeof d.fridgeLayout === 'object') fridgeLayout = d.fridgeLayout; });
      return {
        ok: true, source: 'ai', provider: providers[0] || '',
        chunked: results.length > 1, chunks: results.length,
        summary: summaries.join('\n').trim(),
        questions: questions, actions: actions, rules: rules,
        ...(fridgeLayout ? { fridgeLayout: fridgeLayout } : {}),
        usage: { images: results.length, requests: results.length }
      };
    }

    var chargedThisRequest = true;
    function applyAnalysisSuccess(d) {
      chargedThisRequest = false;
      if (S.forceMode !== 'fridge_layout' && handleAiAppCommand(d)) return;
      // 서버가 알려 준 평생 체험 잔여량으로 맞춘다 (같은 기기 재설치 시 서버 0장 → 화면도 0장)
      if (d && d.trial && typeof d.trial.remaining === 'number') {
        try { adoptTrialFromServer(d.trial); } catch (_) {}
      }
      d.source = 'ai';
      // 🧊 냉장고 문 연 구조 사진 → AI가 숫자/칸 구조 JSON(fridgeLayout)만 돌려주면 3D 입체 도면을 즉시 생성
      if (d && d.fridgeLayout && window.WooriFridge3D && typeof window.WooriFridge3D.applyAiLayout === 'function') {
        try {
          var made = window.WooriFridge3D.applyAiLayout(d.fridgeLayout);
          d.fridgeLayoutApplied = made || true;
          d.summary = '🧊 우리 집 냉장고 3D 입체 도면을 만들었어요! ' + (d.summary || '');
        } catch (eFL) {}
      }
      // 🧊 forceMode 'fridge_layout': 식재료·거래 actions 는 버리고 3D 도면(fridgeLayout)만 반영한다.
      if (S.forceMode === 'fridge_layout') {
        d.actions = []; d.rules = [];
        if (!d.fridgeLayoutApplied) {
          S.result = d; S.busy = false; S.progress = null; S.questions = [];
          S.error = '🧊 냉장고 칸 구조를 읽지 못했어요. 냉장고 문을 활짝 연 정면 사진으로 다시 찍어 주세요.';
          S.view = 'input';
          renderModal();
          return;
        }
      }
      S.result = d;
      S.serverUsage = d.usage || null;
      // 🗣️ AI가 인식한 학습 규칙 명령(rule_commands) → 저장 시 WooriAILearningRules 에 직접 반영
      S.aiRuleCommands = normalizeAiRuleCommands(d.rule_commands);
      S.questions = Array.isArray(d.questions) ? d.questions : [];
      // ⚡ 1단계 초안 actions는 질문이 있어도 함께 보관한다 — 2/3단계 답변을 0원 로컬로 즉시 결합해 3/3 미리보기로 직행
      var acts = (Array.isArray(d.actions) ? d.actions : []).filter(function (a) { return !isRetiredTaxAction(a) && !isOneTimeStockAction(a); });
      S.actions = sanityCheckActions(normalizeRecognizedActions(acts.map(function (a, i) {
        var c = normalizePetLogFields(clone(a));
        c._id = 'act_' + i + '_' + base36();
        c._originKind = c.kind;
        c._originTab = c.tab;
        c._originData = clone(c.data || {});
        return c;
      })), S.result);
      try { recordLastCapture(d); } catch (eRec2) {}
      // 🧾 v2.0.8 — AI가 "등록할게요" 라고 답했는데 actions 가 비어 있는 모순 보정 (요약문에서 품목 카드 1장 복구)
      S.recoveredFromSummary = false;
      if (!S.actions.length && !(d && d.fridgeLayoutApplied)) {
        var recAct = recoverActionFromSummary(d);
        if (recAct) {
          recAct._id = 'act_rec_' + base36();
          S.actions = [recAct];
          S.recoveredFromSummary = true;
        }
      }
      S.draftActions = S.actions;
      // ⚡ 2026-12-29: 2/3단계 대기 화면을 없앤다 — AI가 확인하고 싶은 점(questions)은 결과 카드 안의 1탭 칩(안 골라도 바로 저장 OK)으로만 띄운다
      if (S.answerMap) { var keepQ = {}; S.questions.forEach(function (q) { if (S.answerMap[q.id] && (q.options || []).indexOf(S.answerMap[q.id]) >= 0) keepQ[q.id] = S.answerMap[q.id]; }); S.answerMap = keepQ; }
      if (!S.actions.length && d.fridgeLayoutApplied) {
        // 구조 사진만 있어 3D 도면만 만든 경우 → 바로 완료 화면
        S.applied = { items: [{ tab: 'fridge', title: '우리 집 냉장고 3D 도면' }], rules: [], firstTab: 'fridge' };
        S.view = 'success';
      } else {
        S.view = 'preview';
      }
      S.progress = null;
      S.busy = false;
      renderModal();
    }

    function handleAnalyzeError(err) {
      S.progress = null;
      S.busy = false;
      var errCode = err && err.code ? String(err.code) : '';
      if (chargedThisRequest) {
        chargedThisRequest = false;
        if (chargeCredits > 0) {
          setCreditBalance(totalBefore);
          setTrialBalance(trialBefore);
        }
        if (errCode === 'DAILY_LIMIT_EXCEEDED') {
          var uu = dailyUsage();
          setDailyUsage(AI_DAILY_LIMIT, uu.date);
        } else {
          addDailyUsage(-cost);
        }
      }
      if (errCode === 'TRIAL_EXHAUSTED' && err && err.trial && typeof err.trial.remaining === 'number') {
        try {
          var trRem = Math.max(0, Math.min(Math.floor(Number(err.trial.remaining) || 0), FREE_TRIAL_CREDITS));
          var trAd = Math.max(0, creditBalance() - trialBalance());
          setTrialBalance(0);
          setCreditBalance(trAd + trRem);
          setTrialBalance(trRem);
        } catch (_) {}
        S.needCredits = chargeCredits;
        S.notice = '';
        S.error = String(err && err.message || '').replace(/\\n/g, '\n');
        S.view = 'credit';
        renderModal();
        return;
      }
      var m = String(err && err.message || err || '알 수 없는 오류');
      if (err && err.name === 'AbortError') m = '✨ AI 정밀 분석 응답이 너무 늦어요. 인터넷 연결을 확인하고 다시 시도해 주세요.\n결제 캡처는 ⚡ 무료 OCR(0원)을 바로 쓰실 수 있어요.';
      if (/Failed to fetch|NetworkError|load failed/i.test(m)) m = '실물 사진은 AI 키 연결 후 자동 인식되며, 지금은 수동 입력 또는 결제 캡처 무료 OCR을 바로 쓰실 수 있어요.\n(AI 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.)';
      if (m === 'pdf_page_too_large') m = 'PDF의 한 쪽 용량이 3MB를 넘어 자동으로 나눌 수 없어요. 스캔 화질을 낮추거나 페이지를 나눠서 다시 시도해 주세요.';
      else if (m === 'pdf_split_failed' || m === 'pdf_split_unavailable') m = 'PDF를 나눠 읽지 못했어요. 암호가 걸렸거나 손상된 PDF가 아닌지 확인한 뒤 다시 시도해 주세요.';
      S.error = m;
      S.view = isFollowup ? 'questions' : 'input';
      renderModal();
    }

    // 사용량 차감(요청 전) — 실패하면 handleAnalyzeError 에서 되돌린다.
    if (chargeCredits > 0) {
      setCreditBalance(totalBefore - chargeCredits);
      setTrialBalance(Math.max(0, trialBefore - trialUse));
    }
    addDailyUsage(cost);
    S.view = 'loading'; S.error = ''; S.notice = ''; S.progress = null;
    renderModal();

    var imagesList0 = imgs.map(function (im) { return { imageBase64: im.dataUrl, mimeType: im.mimeType || 'image/jpeg' }; });
    var run;
    if (personal) {
      run = buildPersonalRequestChunks(imgs).then(function (chunks) {
        if (!chunks.length) return postAiJson(buildPayload(imagesList0, ''));
        if (chunks.length === 1) return postAiJson(buildPayload(chunkToImagesPayload(chunks[0]), chunkNoteSuffix(chunks[0], 0, 1)));
        S.progress = { done: 0, total: chunks.length };
        try { if (S.view === 'loading') renderModal(); } catch (e) {}
        var results = [];
        return chunks.reduce(function (chain, chunk, ci) {
          return chain.then(function () {
            S.progress = { done: ci, total: chunks.length };
            try { if (S.view === 'loading') renderModal(); } catch (e) {}
            return postAiJson(buildPayload(chunkToImagesPayload(chunk), chunkNoteSuffix(chunk, ci, chunks.length)))
              .then(function (d) { results.push(d); S.progress = { done: ci + 1, total: chunks.length }; })
              .catch(function (err) {
                var em = String(err && err.message || err || '');
                var e2 = new Error('PDF 나눠 분석 중 ' + (ci + 1) + '/' + chunks.length + '번째 묶음에서 문제가 생겼어요: ' + em);
                e2.code = err && err.code; e2.trial = err && err.trial;
                throw e2;
              });
          });
        }, Promise.resolve()).then(function () { return mergeChunkResults(results); });
      });
    } else {
      run = postAiJson(buildPayload(imagesList0, ''));
    }
    run.then(function (d) { applyAnalysisSuccess(d); }).catch(function (err) { handleAnalyzeError(err); });
  }

  /* ------------------------------------------------------------------
   * 3. 미리보기 · 수정 UI
   * ------------------------------------------------------------------ */
  function optionsFrom(values, current) {
    var arr = values.slice();
    if (current && arr.indexOf(current) < 0) arr.unshift(current);
    return arr;
  }
  function selectHtml(label, field, value, opts, extraStyle) {
    return '<label class="ai-field"' + (extraStyle ? ' style="' + extraStyle + '"' : '') + '><span>' + esc(label) + '</span><select class="input ai-input" data-act-field="' + esc(field) + '" data-cast="text">' +
      opts.map(function (o) {
        var val = Array.isArray(o) ? o[0] : o;
        var lab = Array.isArray(o) ? o[1] : o;
        return '<option value="' + esc(val) + '"' + (String(val) === String(value) ? ' selected' : '') + '>' + esc(lab) + '</option>';
      }).join('') + '</select></label>';
  }
  function inputHtml(label, field, value, type, cast, extraStyle) {
    return '<label class="ai-field"' + (extraStyle ? ' style="' + extraStyle + '"' : '') + '><span>' + esc(label) + '</span><input class="input ai-input" type="' + (type || 'text') + '" data-act-field="' + esc(field) + '" data-cast="' + (cast || 'text') + '" value="' + esc(value == null ? '' : value) + '"></label>';
  }
  /** 🏷️ v2.0.8 — 품목명 전용 입력칸: 고유 id 를 줘서 옆 🎤 가 포커스와 무관하게 그 품목명 칸에만 바인딩되게 하고,
   *   말하면 기존 틀린 글자를 자동 덮어쓰기(data-vi-overwrite), ✕ 한 번에 비우기 버튼을 붙인다. */
  function nameInputHtml(action, idx, extraStyle) {
    var d = (action && action.data) || {};
    var fieldId = 'aiActName_' + idx;
    return '<label class="ai-field"' + (extraStyle ? ' style="' + extraStyle + '"' : '') + '><span>품목명</span>' +
      '<input id="' + fieldId + '" class="input ai-input" type="text" data-act-field="name" data-cast="text" data-act-name-input="1" data-vi-overwrite="1" value="' + esc(d.name == null ? '' : d.name) + '"></label>';
  }
  function checkHtml(label, field, checked) {
    return '<label class="ai-check"><input type="checkbox" data-act-field="' + esc(field) + '" data-cast="bool"' + (checked ? ' checked' : '') + '> ' + esc(label) + '</label>';
  }
  function tabSelectHtml(action) {
    var opts = CORE_TABS.slice();
    var tabs = opts.map(function (t) { return t[0]; });
    if (action.tab && tabs.indexOf(action.tab) < 0) opts.unshift([action.tab, TAB_LABELS[action.tab] || action.tab]);
    return '<label class="ai-field" style="max-width:210px;"><span>반영 탭</span><select class="input ai-input" data-act-tab="1">' +
      opts.map(function (t) { return '<option value="' + esc(t[0]) + '"' + (t[0] === action.tab ? ' selected' : '') + '>' + esc(t[1]) + '</option>'; }).join('') +
      '</select></label>';
  }

  function refineBlockHtml(action) {
    if (!action || (action.kind !== 'fridge_item' && action.kind !== 'pantry_item')) return '';
    var d = action.data || {};
    var info = null;
    try { if (window.WooriFreeOCR && typeof window.WooriFreeOCR.refineInfoFor === 'function') info = window.WooriFreeOCR.refineInfoFor(d.name || action.title || ''); } catch (e0) {}
    if (!info) return '';
    return '<div class="ai-refine" data-refine-group="' + esc(info.key) + '">' +
      '<div class="ai-refine-q">' + esc(info.question) + ' <span style="font-weight:600;color:var(--quiet);font-size:11px;">1탭 구체화 · 안 골라도 저장 OK</span></div>' +
      '<div class="ai-refine-chips">' + info.options.map(function (o) {
        return '<button type="button" class="ai-chip" data-refine-pick="' + esc(o.name) + '" data-refine-days="' + esc(o.days) + '" data-refine-zone="' + esc(o.zone) + '" data-refine-loc="' + esc(o.loc) + '" data-refine-cat="' + esc(o.cat) + '">' + esc(o.name) + '<small>+' + esc(o.days) + '일</small></button>';
      }).join('') + '</div>' +
      '<div class="ai-lead" style="font-size:11px;">또는 위 품목명을 직접 고쳐 써도 돼요.</div>' +
    '</div>';
  }

  function htmlActionFields(action, idx) {
    var d = action.data || {};
    var ppl = people();
    var own = optionsFrom(ppl, d.who || d.owner || '');
    var kind = action.kind;
    if (kind === 'card_target') {
      return '<div class="ai-grid-2">' +
        inputHtml('카드 · 결제수단 이름', 'name', d.name || '', 'text', 'text') +
        inputHtml('월 실적 목표 (원)', 'target', d.target || '', 'number', 'number') +
        selectHtml('종류', 'kind', d.kind || '신용카드', ['신용카드', '체크카드', '지역화폐', '간편결제(페이)', '현금', '계좌이체', '기타']) +
        '</div>' +
        '<div class="ai-lead">💳 등록하면 가계부 해당 카드 지출을 자동 합산하고 <b>남은 실적</b>을 신호등 게이지로 보여 줘요. 실적을 채운 뒤 체크카드로 바꾸면 연말정산 30% 공제에 유리해요.</div>';
    }
    if (kind === 'interest_account') {
      return '<div class="ai-grid-2">' +
        inputHtml('통장 이름 (예: 카카오뱅크 세이프박스)', 'name', d.name || '', 'text', 'text') +
        selectHtml('종류', 'type', d.type || 'parking', [['parking', '파킹통장 (무만기)'], ['deposit', '정기예금 (거치식)'], ['installment', '적금 (월 적립식)']]) +
        selectHtml('상품', 'kind', d.kind || '파킹통장', ['세이프박스', '저금통', '플러스박스', '파킹통장', '정기예금', '적금', '기타']) +
        inputHtml('예치금 (적금은 월 적립액, 원)', 'principal', d.principal || '', 'number', 'number') +
        inputHtml('연이율 (%)', 'rate', d.rate || '', 'number', 'number') +
        selectHtml('지급 주기 (파킹통장)', 'cycle', d.cycle || 'monthly', [['monthly', '매달 N일'], ['daily', '매일']]) +
        inputHtml('매달 지급일 (1~31)', 'day', d.day || '', 'number', 'number') +
        inputHtml('만기일 (YYYY-MM-DD · 정기예금·적금)', 'maturityDate', d.maturityDate || '', 'text', 'text') +
        selectHtml('세전/세후', 'taxMode', d.taxMode || 'after', [['after', '세후 (15.4% 공제)'], ['before', '세전']]) +
        '</div>' +
        '<div class="ai-lead">💰 예상 이자(현재 잔액 기준)를 일·월·만기로 계산해요. 지급일·만기일이 도래하면 수입(이자)으로 자동 기입해요.</div>';
    }
    if (kind === 'account_item') {
      return '<div class="ai-grid-2">' +
        inputHtml('계좌 · 은행 이름', 'name', d.name || '', 'text', 'text') +
        selectHtml('구분', 'kind', d.kind || 'cash', [['cash', '🏦 예금·현금'], ['saving', '💰 적금·청약'], ['isa', '📈 ISA·연금'], ['debt', '💳 대출·부채'], ['etc', '🧰 기타 자산']]) +
        inputHtml('잔액 (원)', 'balance', d.balance || 0, 'number', 'number') +
        '</div>' + inputHtml('메모', 'note', d.note || '', 'text', 'text') +
        '<div class="ai-lead">✅ 체크한 계좌만 한 번에 일괄 등록돼요. 이미 같은 이름의 계좌가 있으면 잔액을 갱신해요.</div>';
    }
    if (kind === 'tx') {
      return '<div class="ai-grid-2">' +
        inputHtml('사용처 / 내용', 'title', d.title || '', 'text', 'text') +
        inputHtml('금액 (원)', 'amount', d.amount || '', 'number', 'number') +
        inputHtml('날짜', 'date', d.date || todayIsoLocal(), 'date', 'text') +
        selectHtml('카테고리', 'category', d.category || '기타', allCategoryOptions()) +
        selectHtml('결제 방식', 'method', d.method || '신용카드', METHOD_OPTIONS) +
        selectHtml('누가 썼나요', 'who', d.who || ppl[0], own) +
        selectHtml('구분', 'type', d.type || '지출', ['지출', '수입', '저축·투자', '이체']) +
        '</div>' + checkHtml('필수 고정비 (예산에서 미리 차감)', 'fixed', !!d.fixed) +
        '<div data-transfer-fields' + (String(d.type || '') === '이체' ? '' : ' style="display:none"') + '>' +
        '<div class="ai-grid-2">' +
        inputHtml('이체 방향 (예: 사용자1 → 사용자2 / 내 통장 이동)', 'transferDirection', d.transferDirection || '', 'text', 'text') +
        inputHtml('출금 계좌·페이', 'fromAccount', d.fromAccount || '', 'text', 'text') +
        '</div>' +
        inputHtml('입금 계좌·페이', 'toAccount', d.toAccount || '', 'text', 'text') +
        '</div>' +
        '<div class="ai-lead">🔄 구분을 <b>이체</b>로 고르면 지출·수입 합계와 남은 소비 예산에서 빠져요. (이체 방향·계좌는 선택 입력)</div>' +
        '<div class="ai-grid-2">' +
        selectHtml('🔁 할부 (지출일 때 · 선택)', 'installmentMonths', String(Math.max(1, Math.min(120, Number(d.installmentMonths) || 1))), (function () { var o = [['1', '일시불']]; for (var n = 2; n <= 120; n++) o.push([String(n), '🔁 ' + n + '개월 할부']); return o; })()) +
        inputHtml('🏷️ #태그 (띄어쓰기로 구분)', 'tags', Array.isArray(d.tags) ? d.tags.join(' ') : (d.tags || ''), 'text', 'text') +
        '</div>' +
        inputHtml('메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'fridge_item') {
      var fz = window.WooriFridgeZones;
      var curLoc = String(d.loc || '');
      if (!curLoc || (fz && typeof fz.isSlot === 'function' && !fz.isSlot(curLoc))) {
        curLoc = (fz && typeof fz.defaultLocForZone === 'function') ? fz.defaultLocForZone(d.zone || 'fridge') : '';
      }
      var locOpts = (fz && typeof fz.options === 'function') ? fz.options(curLoc) : [['fridge', '❄️ 냉장'], ['freezer', '🧊 냉동'], ['pantry', '🥫 실온 · 소스/양념'], ['storage', '📦 창고']];
      var curZone = (curLoc && fz && typeof fz.kindOf === 'function' && fz.isSlot(curLoc)) ? fz.kindOf(curLoc) : ((d.zone && ['fridge', 'freezer', 'pantry', 'storage'].indexOf(d.zone) >= 0) ? d.zone : 'fridge');
      // 🥬 식재료 보관 사전에서 한 줄 보관 팁 (0원 로컬)
      var ftip = String(d.tip || '');
      if (!ftip) { try { if (window.WooriFoodStorage && typeof window.WooriFoodStorage.tipLine === 'function') ftip = window.WooriFoodStorage.tipLine(d.name || '') || ''; } catch (_ft) {} }
      return '<div class="ai-grid-2">' +
        nameInputHtml(action, idx, 'grid-column:1/-1;') +
        selectHtml('📍 보관 위치', 'loc', curLoc || (locOpts[0] && locOpts[0][0]) || '', locOpts, 'grid-column:1/-1;') +
        '<input type="hidden" data-act-field="zone" data-cast="text" value="' + esc(curZone) + '">' +
        inputHtml('수량', 'qty', d.qty || 1, 'number', 'number') +
        inputHtml('개당 가격 (원, 선택)', 'price', d.price == null ? '' : d.price, 'number', 'number') +
        inputHtml('소비기한', 'expiry', d.expiry || '', 'date', 'text', 'grid-column:1/-1;') +
        '</div>' + inputHtml('메모', 'note', d.note || '', 'text', 'text') +
        (ftip ? '<div class="ai-food-tip" id="aiFoodTip">보관 팁 · ' + esc(ftip) + '</div>' : '');
    }
    if (kind === 'pantry_item') {
      var pLocRaw = String(d.loc || '');
      var pLocShow = pLocRaw;
      try { if (window.WooriLocLabels && WooriLocLabels.display) pLocShow = WooriLocLabels.display(pLocRaw); } catch (ePlc) {}
      return '<div class="ai-grid-2">' +
        nameInputHtml(action, idx, 'grid-column:1/-1;') +
        selectHtml('분류', 'cat', d.cat || 'etc', [['kitchen', '🍳 주방·위생'], ['laundry', '🧺 세탁·청소'], ['bath', '🧻 욕실·생활'], ['food', '🍜 비상식량·음료'], ['pet', '🐱 반려동물'], ['etc', '🧰 공구·기타']]) +
        inputHtml('수량', 'qty', d.qty || 1, 'number', 'number') +
        inputHtml('부족 알림 기준 수량', 'minQty', d.minQty == null ? 1 : d.minQty, 'number', 'number') +
        '<label class="ai-field" style="grid-column:1/-1;"><span>📍 보관 위치</span><input class="input ai-input" type="text" data-act-field="loc" data-cast="loclabel" value="' + esc(pLocShow) + '"></label>' +
        '</div>' + inputHtml('메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'med_item') {
      var mo = optionsFrom(medOwners(), d.owner || '');
      return '<div class="ai-grid-2">' +
        nameInputHtml(action, idx, 'grid-column:1/-1;') +
        selectHtml('복용자', 'owner', d.owner || mo[0], mo) +
        inputHtml('복용 시간', 'times', d.times || '', 'text', 'text') +
        '</div>' + inputHtml('용법 · 메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'wallet_use') {
      var wallets = readWallets();
      var names = wallets.map(function (w) { return w.name; });
      if (d.walletName && names.indexOf(d.walletName) < 0) names.unshift(d.walletName);
      var ownerOpts = ['공동'].concat(ppl);
      wallets.forEach(function (w) { if (w.owner && w.owner !== '공동' && ownerOpts.indexOf(w.owner) < 0) ownerOpts.push(w.owner); });
      if (d.owner && ownerOpts.indexOf(d.owner) < 0) ownerOpts.unshift(d.owner);
      return '<div class="ai-grid-2">' +
        selectHtml('차감할 충전페이', 'walletName', d.walletName || (names[0] || ''), names.length ? names : ['']) +
        selectHtml('사용자', 'owner', d.owner || deviceOwnerName(), ownerOpts) +
        inputHtml('차감 금액 (원)', 'amount', d.amount || '', 'number', 'number') +
        '</div>' + inputHtml('메모', 'note', d.note || '', 'text', 'text') +
        '<div class="ai-wallet-hint">선택한 페이 잔액에서 차감돼요. 잔액이 모자라면 0원으로 처리돼요.</div>';
    }
    if (kind === 'wallet_add') {
      return '<div class="ai-grid-2">' +
        inputHtml('페이 · 선불카드명', 'name', d.name || '', 'text', 'text') +
        selectHtml('사용자', 'owner', d.owner || deviceOwnerName(), optionsFrom(['공동'].concat(ppl), d.owner || deviceOwnerName())) +
        inputHtml('현재 잔액 (원)', 'balance', d.balance || 0, 'number', 'number') +
        inputHtml('기본 충전 단위 (원 · 선택)', 'defaultTopup', d.defaultTopup ? d.defaultTopup : '', 'number', 'number') +
        inputHtml('선할인율 (%)', 'discountPct', d.discountPct || 0, 'number', 'number') +
        '</div>' + inputHtml('메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'wallet_topup') {
      var wl = readWallets();
      var wnames = wl.map(function (w) { return w.name; });
      return '<div class="ai-grid-2">' +
        inputHtml('충전할 페이명 (없으면 새로 만듦)', 'walletName', d.walletName || '', 'text', 'text') +
        selectHtml('사용자', 'owner', d.owner || deviceOwnerName(), optionsFrom(['공동'].concat(ppl), d.owner || deviceOwnerName())) +
        inputHtml('페이에 더해질 금액 (원)', 'amount', d.amount || '', 'number', 'number') +
        inputHtml('실제 출금액 (원)', 'cashAmt', d.cashAmt == null ? '' : d.cashAmt, 'number', 'number') +
        inputHtml('선할인율 (%)', 'discountPct', d.discountPct || 0, 'number', 'number') +
        inputHtml('충전일', 'date', d.date || todayIsoLocal(), 'date', 'text') +
        '</div>' + checkHtml('가계부에 실제 출금액도 지출로 기록', 'recordTx', d.recordTx !== false) +
        (wnames.length ? '<div class="ai-lead">등록된 페이: ' + esc(wnames.join(', ')) + '</div>' : '') +
        inputHtml('메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'insurance') {
      return '<div class="ai-grid-2">' +
        selectHtml('피보험자', 'owner', d.owner || '공동', optionsFrom(['공동'].concat(insOwners()), d.owner || '')) +
        inputHtml('보험사', 'company', d.company || '', 'text', 'text') +
        inputHtml('상품명', 'name', d.name || '', 'text', 'text') +
        inputHtml('계약번호', 'policyNo', d.policyNo || '', 'text', 'text') +
        inputHtml('보험료 (원)', 'premium', d.premium || 0, 'number', 'number') +
        selectHtml('납입주기', 'cycle', d.cycle || '월납', ['월납', '연납']) +
        inputHtml('계약일', 'startDate', d.startDate || '', 'date', 'text') +
        inputHtml('갱신·만기 알림일', 'renewDate', d.renewDate || '', 'date', 'text') +
        inputHtml('최종 만기일', 'endDate', d.endDate || '', 'text', 'text') +
        '</div>' +
        inputHtml('핵심 보장 요약', 'summary', d.summary || '', 'text', 'text') +
        '<label class="ai-field"><span>세부 보장 (한 줄에 하나)</span><textarea class="ai-textarea" data-act-field="coverages" data-cast="lines">' + esc(Array.isArray(d.coverages) ? d.coverages.join('\n') : '') + '</textarea></label>' +
        inputHtml('메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'car_info') {
      return '<div class="ai-grid-2">' +
        inputHtml('차종', 'model', d.model || '', 'text', 'text') +
        inputHtml('주행거리 (km)', 'odo', d.odo || 0, 'number', 'number') +
        inputHtml('자동차보험 만기 (YYYY-MM-DD)', 'insExp', d.insExp || '', 'text', 'text') +
        inputHtml('정기검사 만기 (YYYY-MM-DD)', 'inspExp', d.inspExp || '', 'text', 'text') +
        '</div>';
    }
    if (kind === 'pet_log') {
      var plType = d.logType || 'general';
      var plTypeOpts = [['general', '📝 일반 기록'], ['vaccine', '💉 예방접종'], ['weight', '⚖️ 몸무게']];
      var plDoseOpts = [['1차', '1차'], ['2차', '2차'], ['3차', '3차'], ['4차', '4차'], ['연간 부스터', '연간 부스터'], ['기타', '기타']];
      return '<div class="ai-grid-2">' +
        selectHtml('기록 종류', 'logType', plType, plTypeOpts) +
        inputHtml('날짜', 'date', d.date || todayIsoLocal(), 'date', 'text') +
        inputHtml('기록 제목 (예: 광견병 예방접종, 체중 4.8kg)', 'title', d.title || '', 'text', 'text') +
        inputHtml('접종명 (종합백신 · 광견병 · 심장사상충 등)', 'vaccine', d.vaccine || '', 'text', 'text') +
        selectHtml('차수', 'dose', d.dose || '1차', plDoseOpts) +
        inputHtml('주기 (개월 · 다음 접종일 자동 계산)', 'cycleMonths', d.cycleMonths == null ? 12 : d.cycleMonths, 'number', 'number') +
        inputHtml('다음 접종 예정일 (YYYY-MM-DD)', 'nextDate', d.nextDate || '', 'text', 'text') +
        inputHtml('몸무게 (kg · 몸무게 기록일 때)', 'weightKg', d.weightKg == null ? '' : d.weightKg, 'number', 'number') +
        '</div>' +
        inputHtml('메모 (병원명 · 진료 내용)', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'home_contract') {
      var ct = optionsFrom(['전세', '월세', '반전세', '매매', '자가'], d.contractType || '');
      return '<div class="ai-grid-2">' +
        selectHtml('계약 유형', 'contractType', d.contractType || '전세', ct) +
        inputHtml('단지 · 건물명', 'name', d.name || '', 'text', 'text') +
        inputHtml('보증금 (원)', 'deposit', d.deposit || 0, 'number', 'number') +
        inputHtml('월세 (원 · 전세면 0)', 'monthlyRent', d.monthlyRent || 0, 'number', 'number') +
        inputHtml('관리비 (원 · 선택)', 'maintenance', d.maintenance == null ? '' : d.maintenance, 'number', 'number') +
        inputHtml('계약 시작일', 'startDate', d.startDate || '', 'date', 'text') +
        inputHtml('만기일', 'endDate', d.endDate || '', 'date', 'text') +
        inputHtml('보증보험 (보험사 · 보험료)', 'depositInsurance', d.depositInsurance || '', 'text', 'text') +
        '</div>' +
        inputHtml('주소', 'address', d.address || '', 'text', 'text') +
        inputHtml('임대인 · 입금 계좌 (선택)', 'landlord', d.landlord || '', 'text', 'text') +
        inputHtml('메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'sub_item') {
      var subOpts = optionsFrom(['구독·멤버십', '통신', '렌탈', '보험', '주거', '적립', '기타'], d.category || '');
      return '<div class="ai-grid-2">' +
        inputHtml('구독 · 고정비 이름', 'name', d.name || '', 'text', 'text') +
        inputHtml('금액 (원)', 'amount', d.amount || 0, 'number', 'number') +
        inputHtml('결제일 (예: 매월 15일 · 2027-01-10)', 'payDay', d.payDay || '', 'text', 'text') +
        selectHtml('분류', 'category', d.category || '구독·멤버십', subOpts) +
        '</div>' + inputHtml('메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'asset_item') {
      var aSel = [['cash', '🏦 예금·현금'], ['saving', '💰 적금·청약'], ['isa', '📈 ISA·연금저축'], ['debt', '💳 대출·부채'], ['pension', '🛡️ 연금 계좌 (IRP·DC)'], ['stock', '📊 주식 종목'], ['coin', '🪙 코인']];
      if (d.assetType && !aSel.some(function (x) { return x[0] === d.assetType; })) aSel.unshift([d.assetType, String(d.assetType)]);
      return '<div class="ai-grid-2">' +
        selectHtml('자산 구분', 'assetType', d.assetType || 'saving', aSel) +
        inputHtml('이름 (계좌 · 상품 · 종목명)', 'name', d.name || '', 'text', 'text') +
        inputHtml('평가금액 · 잔액 (원)', 'balance', d.balance || 0, 'number', 'number') +
        inputHtml('보유 수량 (주식 · 코인)', 'qty', d.qty || 0, 'number', 'number') +
        inputHtml('종목코드 · 티커 (주식 · 코인)', 'symbol', d.symbol || '', 'text', 'text') +
        inputHtml('평균 매수가 (선택)', 'avgPrice', d.avgPrice == null ? '' : d.avgPrice, 'number', 'number') +
        '</div>' + inputHtml('메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'event_item') {
      var evOpts = [['gift_sent', '💌 경조사 보냄 (축의·조의)'], ['gift_recv', '🎁 경조사 받음'], ['calendar', '📅 일정 (모임·청첩식)']];
      var evCur = d.eventType || 'gift_sent';
      var evList = evOpts.slice();
      if (evCur && !evList.some(function (x) { return x[0] === evCur; })) evList.unshift([evCur, String(evCur)]);
      return '<div class="ai-grid-2">' +
        selectHtml('구분', 'eventType', evCur, evList) +
        inputHtml('이름 · 행사', 'name', d.name || '', 'text', 'text') +
        inputHtml('날짜 (송금·기록일)', 'date', d.date || todayIsoLocal(), 'date', 'text') +
        inputHtml('모임·예식 날짜 (다르면 · 선택)', 'eventDate', d.eventDate || '', 'text', 'text') +
        inputHtml('금액 (원 · 경조사만)', 'amount', d.amount || 0, 'number', 'number') +
        '</div>' + inputHtml('메모', 'note', d.note || '', 'text', 'text');
    }
    if (kind === 'parent_birthday') {
      var calOpts = [['solar', '☀️ 양력'], ['lunar', '🌙 음력']];
      var calCur = (String(d.calType || 'solar').toLowerCase() === 'lunar' || d.calType === '음력') ? 'lunar' : 'solar';
      return '<div class="ai-grid-2">' +
        inputHtml('호칭 · 이름 (예: 장인어른, 어머니)', 'name', d.name || '', 'text', 'text') +
        inputHtml('출생연도 (예: 1965)', 'birthYear', d.birthYear || '', 'number', 'number') +
        inputHtml('생일 (MM-DD 예: 07-23)', 'mmdd', d.mmdd || '', 'text', 'text') +
        selectHtml('양력/음력', 'calType', calCur, calOpts) +
        '</div>' + inputHtml('메모 (선택)', 'note', d.note || '', 'text', 'text');
    }
    return '<div class="ai-lead">이 항목은 미리보기 수정을 지원하지 않아요.</div>';
  }

  function defaultActionForKind(kind) {
    var p0 = people()[0] || '사용자 1';
    var today = todayIsoLocal();
    var tabMap = {
      tx: 'ledger', fridge_item: 'fridge', pantry_item: 'pantry', med_item: 'med',
      wallet_use: 'ledger', wallet_add: 'ledger', wallet_topup: 'ledger', insurance: 'ins',
      car_info: 'car', pet_log: 'gamja', home_contract: 'home', sub_item: 'subs',
      asset_item: 'asset', event_item: 'events', parent_birthday: 'events', card_target: 'ledger', interest_account: 'asset'
    };
    var tab = tabMap[kind] || 'ledger';
    var d = {};
    if (kind === 'tx') d = { date: today, type: '지출', fixed: false, category: '기타', method: '신용카드', title: '', amount: 0, who: p0, note: '' };
    else if (kind === 'fridge_item') d = { name: '', zone: 'fridge', loc: (window.WooriFridgeZones && typeof window.WooriFridgeZones.defaultLoc === 'function') ? window.WooriFridgeZones.defaultLoc() : 'fridge_veg', qty: 1, price: null, expiry: '', note: '' };
    else if (kind === 'pantry_item') d = { name: '', cat: 'etc', qty: 1, minQty: 1, loc: '', note: '' };
    else if (kind === 'med_item') d = { name: '', owner: medOwners()[0] || p0, times: '', note: '' };
    else if (kind === 'wallet_use') d = { walletName: '', owner: deviceOwnerName(), amount: 0, note: '' };
    else if (kind === 'wallet_add') d = { name: '', owner: deviceOwnerName(), balance: 0, defaultTopup: 0, discountPct: 0, note: '' };
    else if (kind === 'wallet_topup') d = { walletName: '', owner: deviceOwnerName(), amount: 0, cashAmt: '', discountPct: 0, date: today, recordTx: true, note: '' };
    else if (kind === 'insurance') d = { owner: '공동', company: '', name: '', policyNo: '', premium: 0, cycle: '월납', startDate: '', renewDate: '', endDate: '', summary: '', coverages: [], note: '' };
    else if (kind === 'car_info') d = { model: '', odo: 0, insExp: '', inspExp: '' };
    else if (kind === 'pet_log') d = { logType: 'general', date: today, title: '', vaccine: '', dose: '1차', cycleMonths: 12, nextDate: '', weightKg: '', note: '' };
    else if (kind === 'home_contract') d = { contractType: '전세', name: '', deposit: 0, monthlyRent: 0, maintenance: null, startDate: '', endDate: '', depositInsurance: '', address: '', landlord: '', note: '' };
    else if (kind === 'sub_item') d = { name: '', amount: 0, payDay: '', category: '구독·멤버십', note: '' };
    else if (kind === 'asset_item') d = { assetType: 'saving', name: '', balance: 0, qty: 0, symbol: '', avgPrice: null, note: '' };
    else if (kind === 'event_item') d = { eventType: 'gift_sent', name: '', date: today, amount: 0, note: '' };
    else if (kind === 'parent_birthday') d = { name: '', birthYear: '', mmdd: '', calType: 'solar', note: '' };
    else if (kind === 'card_target') d = { name: '', target: 0, kind: '신용카드', keyword: '' };
    else if (kind === 'interest_account') d = { name: '', kind: '파킹통장', type: 'parking', principal: 0, rate: 0, cycle: 'monthly', day: new Date().getDate(), startDate: today, maturityDate: '', taxMode: 'after', auto: true };
    return {
      _id: 'act_manual_' + base36(), kind: kind, tab: tab, title: '',
      _originKind: kind, _originTab: tab, _originData: clone(d), data: d
    };
  }

  function htmlAddActionCard() {
    var kinds = [
      ['tx', '📒 가계부 내역'], ['fridge_item', '🧊 냉장·식재료 품목'], ['pantry_item', '📦 팬트리·창고 품목'],
      ['med_item', '💊 약·영양제'], ['wallet_use', '💳 충전 페이 사용'], ['wallet_add', '💳 충전 페이 추가'],
      ['wallet_topup', '💳 충전 페이 충전'], ['insurance', '🛡️ 보험'], ['car_info', '🚗 차량 정보'],
      ['pet_log', '🐱 반려동물 기록'], ['home_contract', '🏠 우리집·계약'], ['sub_item', '🔁 구독·고정비'],
      ['asset_item', '💼 자산·주식'], ['event_item', '🎁 경조사·모임'], ['parent_birthday', '🎂 가족 생신'],
      ['card_target', '💳 카드 월 실적 목표'],
      ['interest_account', '💰 파킹통장·예적금 이자 통장']
    ];
    return '<div class="ai-card" id="aiAddActionCard">' +
      '<div class="ai-card-title"><strong>＋ 항목 직접 추가</strong><span class="ai-badge">수동</span></div>' +
      '<div class="ai-lead">AI가 찾지 못한 항목도 여기서 종류를 골라 직접 추가하고, 금액·날짜·이름을 고친 뒤 저장할 수 있어요. (빼려면 각 카드의 [제외])</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">' +
        '<select class="input ai-input" id="aiAddActionKind" style="flex:1;min-width:150px;height:38px;font-size:12.5px;">' +
          kinds.map(function (k) { return '<option value="' + esc(k[0]) + '">' + esc(k[1]) + '</option>'; }).join('') +
        '</select>' +
        '<button type="button" class="btn-soft accent" id="aiAddActionBtn" style="height:38px;padding:0 12px;font-size:12.5px;">＋ 항목 추가</button>' +
      '</div>' +
    '</div>';
  }

  /* ------------------------------------------------------------------
   * 4-c. 🏷️ 2026-12-29 실물 라벨·AI 인식 결과 정리 + 전 탭 기존 기록 매칭
   *  - 품목명 정리 · 보관 위치/팁 오매칭 교정 · 한 줄 메모 자동 기입
   *  - 기존 기록과 같거나 유사한 품목: 빈 칸(기한·메모·사진)만 추가 vs 새로 1개 더 추가 vs 개봉 처리
   *  - 실물 라벨 사진만 있으면 최근 1~3일 마트 결제(품목 비어 있는 건) 합치기 1탭 제안
   * ------------------------------------------------------------------ */
  function cleanActionItemName(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim()
      .replace(/^["'「」『』<>\s]+|["'「」『』<>\s]+$/g, '').replace(/\s*\($/, '').trim();
  }
  function autoMemoForRecognized(d, catWord) {
    var bits = [];
    if (d.expiry && /^\d{4}-\d{2}-\d{2}$/.test(String(d.expiry))) bits.push('소비기한 ' + d.expiry);
    else bits.push('제조일·소비기한 확인');
    if (catWord) bits.push(catWord);
    return bits.join(' · ');
  }
  function catWordOfItem(name, foodType) {
    try { if (window.WooriFreeOCR && typeof WooriFreeOCR.labelCatWord === 'function') return WooriFreeOCR.labelCatWord(name, foodType || ''); } catch (e) {}
    return '';
  }
  function normalizeRecognizedAction(a) {
    if (!a || !a.data) return a;
    var d = a.data;
    try { absorbLearnTag(a); } catch (eLt) {}
    if (a.kind === 'fridge_item') {
      d.name = cleanActionItemName(d.name);
      if (!a.title || /\($/.test(String(a.title))) a.title = d.name;
      else a.title = cleanActionItemName(a.title);
      var fz = window.WooriFridgeZones, FS = window.WooriFoodStorage;
      var zone = ['fridge', 'freezer', 'pantry', 'storage'].indexOf(d.zone) >= 0 ? d.zone : 'fridge';
      var curLoc = (d.loc && fz && typeof fz.isSlot === 'function' && fz.isSlot(d.loc)) ? String(d.loc) : '';
      var mt = null;
      try { if (fz && typeof fz.matchSlot === 'function') mt = fz.matchSlot(d.name, zone); } catch (eMt) {}
      if (mt && mt.slot && fz && typeof fz.isSlot === 'function' && fz.isSlot(mt.slot)) {
        var by = String(mt.by || '');
        if (!curLoc || curLoc === 'fridge_veg' || by === 'food-dict' || by === 'food-zone-rule' || by === 'custom-label') {
          d.loc = mt.slot; if (mt.zone) zone = mt.zone;
        }
      }
      if (!d.loc || (fz && typeof fz.isSlot === 'function' && !fz.isSlot(d.loc))) {
        d.loc = (fz && typeof fz.defaultLocForZone === 'function') ? fz.defaultLocForZone(zone) : (zone === 'freezer' ? 'freezer' : (zone === 'pantry' ? 'room_temp' : 'fridge_shelf_top'));
      }
      try { if (fz && typeof fz.kindOf === 'function') zone = fz.kindOf(d.loc) || zone; } catch (eK) {}
      d.zone = zone;
      // 🧂 양념·조미료·액젓·소스가 신선야채실/고기류 보관 팁으로 가지 않게 보정
      var nmFt = String(d.name || '') + ' ' + String(d.foodType || '');
      if (/(참치액|멸치액|액젓|간장|소스|양념|조미료|고추장|된장|쌈장|드레싱|마요|케찹|굴소스|어간장)/.test(nmFt)) {
        if (!/(식초|설탕|소금|후추|양념장)/.test(nmFt) && (d.loc === 'fridge_veg' || d.zone === 'freezer' || /한\s*덩이씩|랩에\s*싸서\s*냉동/.test(String(d.tip || '')))) {
          d.loc = 'fridge_door_r'; d.zone = 'fridge';
        }
      }
      var dict = null; try { if (FS && typeof FS.lookup === 'function') dict = FS.lookup(d.name); } catch (eD) {}
      if (dict) {
        var zh = String(dict.zoneHint || '');
        var dloc = zh === 'freezer' ? 'freezer' : (zh === 'room' ? 'room_temp' : (zh === 'door_r' ? 'fridge_door_r' : (zh === 'door_l' ? 'fridge_door_l' : (zh === 'door' ? 'fridge_door' : (zh === 'veg' ? 'fridge_veg' : (zh === 'top' ? 'fridge_shelf_top' : (zh === 'mid' ? 'fridge_shelf_mid' : (zh === 'egg' ? 'fridge_egg' : ''))))))));
        if (dloc && fz && typeof fz.isSlot === 'function' && fz.isSlot(dloc)) {
          d.loc = dloc;
          d.zone = (typeof fz.kindOf === 'function') ? fz.kindOf(dloc) : (dict.storage === '냉동' ? 'freezer' : (dict.storage === '상온' ? 'pantry' : 'fridge'));
        }
        try { if (typeof FS.tipLine === 'function') d.tip = FS.tipLine(d.name) || d.tip || ''; } catch (eT) {}
      }
      if (!d.tip) { try { if (FS && typeof FS.tipLine === 'function') d.tip = FS.tipLine(d.name) || ''; } catch (eT2) {} }
      var noteS = String(d.note || '').trim();
      if (!noteS) {
        d.note = autoMemoForRecognized(d, catWordOfItem(d.name, d.foodType || ''));
      } else if (d.expiry && /^\d{4}-\d{2}-\d{2}$/.test(String(d.expiry)) && noteS.indexOf(d.expiry) < 0 && !/제조일|소비기한|유통기한/.test(noteS)) {
        d.note = ('소비기한 ' + d.expiry + ' · ' + noteS).slice(0, 200);
      }
    } else if (a.kind === 'pantry_item' || a.kind === 'med_item') {
      d.name = cleanActionItemName(d.name);
      if (d.name && (!a.title || /\($/.test(String(a.title)))) a.title = d.name;
      if (!String(d.note || '').trim()) d.note = autoMemoForRecognized(d, catWordOfItem(d.name, d.foodType || ''));
    } else if (a.kind === 'insurance' || a.kind === 'sub_item' || a.kind === 'asset_item') {
      if (d.name) d.name = cleanActionItemName(d.name);
      if (d.title) d.title = cleanActionItemName(d.title);
    }
    // 🚫 v1.0.210 — ‘소비기한 업데이트’ 같은 placeholder 제목은 비우고 입력 유도 (#41609)
    if (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item') {
      if (isPlaceholderItemName(d.name)) { a._placeholderName = true; d.name = ''; a.title = '상품명 입력 필요'; }
      else if (a._placeholderName && String(d.name || '').trim() && !isPlaceholderItemName(d.name)) { a._placeholderName = false; if (a.title === '상품명 입력 필요') a.title = d.name; }
    }
    // 💳 v2.0.6 — 페이 추가·충전: 본인 폰 캡처·알림에서 '공동' 오선택·지어낸 100,000원 기본값을 바로잡는다
    if (a.kind === 'wallet_add' || a.kind === 'wallet_topup' || a.kind === 'wallet_use') {
      var _ot = String(S.ocrText || '') + ' ' + String(S.note || '');
      if (!d.owner || d.owner === '공동') {
        if (!/공동|공용|부부\s*공동|함께\s*쓰/.test(_ot)) d.owner = deviceOwnerName();
      }
      if (a.kind === 'wallet_add' && Number(d.defaultTopup) === 100000 && !/(100[,\.]?000|10\s*만)\s*원?\s*(?:충전|충전금|자동\s*충전)|충전\s*(?:금액\s*)?(?:100[,\.]?000|10\s*만)/.test(_ot)) d.defaultTopup = 0;
    }
    return a;
  }
  function normalizeRecognizedActions(acts) {
    (acts || []).forEach(function (a) { try { normalizeRecognizedAction(a); } catch (eNa) {} });
    return acts;
  }

  /* ------------------------------------------------------------------
   * 4-d. 🧠 결과 띄우기 전 자동 상식 검산 1회 + 여러 장 통합 병합 (2026-12-29)
   *  - 여러 사진(앞면·뒷면·영수증)의 같은 품목/거래를 한 세트로 병합
   *  - 액젓/간장/참치액/소스/양념 → 신선야채실·냉동 금지, 제조일(~부터)이 소비기한으로 들어간 것 방지,
   *    수량·금액 이상치 보정, 영수증 아닌 라벨 사진의 0원 가계부 오등록 차단
   * ------------------------------------------------------------------ */
  function mergeSimilarActions(actions) {
    var out = [];
    (actions || []).forEach(function (a) {
      if (!a || !a.data) { out.push(a); return; }
      var mergeable = ['fridge_item', 'pantry_item', 'med_item', 'insurance', 'sub_item', 'asset_item', 'home_contract'].indexOf(a.kind) >= 0;
      if (!mergeable) { out.push(a); return; }
      var nm = String(a.data.name || a.data.title || a.title || '');
      var hit = null;
      for (var i = 0; i < out.length; i++) {
        var b = out[i];
        if (!b || b.kind !== a.kind || !b.data) continue;
        var bn = String(b.data.name || b.data.title || b.title || '');
        if (itemNameSimilar(nm, bn)) { hit = b; break; }
      }
      if (!hit) { out.push(a); return; }
      var hd = hit.data, ad = a.data;
      var hName = String(hd.name || hit.title || ''), aName = String(ad.name || a.title || '');
      if (aName && (aName.length > hName.length || (/\(/.test(aName) && !/\(/.test(hName)))) { hd.name = aName; hit.title = aName; }
      ['expiry', 'loc', 'tip', 'foodType', 'barcode', 'owner', 'times', 'company', 'policyNo', 'endDate', 'renewDate', 'startDate', 'payInfo', 'summary', 'day', 'address', 'landlord', 'depositInsurance', 'category', 'payDay'].forEach(function (f) {
        if (ad[f] == null || ad[f] === '') return;
        if (!hd[f]) hd[f] = ad[f];
      });
      if (ad.note && ad.note !== hd.note) {
        if (!hd.note) hd.note = ad.note;
        else if (String(hd.note).indexOf(String(ad.note)) < 0) hd.note = (String(hd.note).trim() + ' · ' + String(ad.note)).slice(0, 200);
      }
      if (ad.photo && !hd.photo) { hd.photo = ad.photo; hd.photoShow = ad.photoShow || 'photo'; }
      if (Number(ad.price) > 0 && !(Number(hd.price) > 0)) hd.price = ad.price;
      if (Array.isArray(ad.coverages) && ad.coverages.length && !(Array.isArray(hd.coverages) && hd.coverages.length)) hd.coverages = ad.coverages;
      if (Array.isArray(ad.tags) && ad.tags.length) { hd.tags = Array.isArray(hd.tags) ? hd.tags : []; ad.tags.forEach(function (t) { if (hd.tags.indexOf(t) < 0) hd.tags.push(t); }); }
      if (a._labelScan) hit._labelScan = true;
    });
    // 같은 날짜·금액·사용처의 가계부 지출 중복 병합
    var txOut = [];
    out.forEach(function (a) {
      if (!a || a.kind !== 'tx' || !a.data) { txOut.push(a); return; }
      var same = txOut.filter(function (b) {
        return b && b.kind === 'tx' && b.data && String(b.data.date) === String(a.data.date) &&
          Math.round(Number(b.data.amount) || 0) === Math.round(Number(a.data.amount) || 0) &&
          itemNameSimilar(b.data.title || '', a.data.title || '');
      })[0];
      if (same) {
        if (a.data.note && String(same.data.note || '').indexOf(String(a.data.note)) < 0) same.data.note = (String(same.data.note || '').trim() + ' · ' + String(a.data.note)).trim().slice(0, 300);
        if (Array.isArray(a.data.tags)) { same.data.tags = Array.isArray(same.data.tags) ? same.data.tags : []; a.data.tags.forEach(function (t) { if (same.data.tags.indexOf(t) < 0) same.data.tags.push(t); }); }
        if (Array.isArray(a.data.foreignCurrency) && !same.data.foreignCurrency) same.data.foreignCurrency = a.data.foreignCurrency;
        return;
      }
      txOut.push(a);
    });
    return txOut;
  }
  var SANITY_SAUCE_RE = /(참치액|멸치액|액젓|젓갈|새우젓|명란젓|오징어젓|간장|소스|양념|조미료|고추장|된장|쌈장|드레싱|마요|케찹|케챂|굴소스|어간장|mustard|sauce|soy|miso|seasoning|dressing|mayo|ketchup|しょうゆ|しょう油|ソース|醤油|味噌|調味料|调味料|酱油|醋|酢|ナンプラー|魚醤|鱼露|ほんだし|だし|コンソメ|味の素|蚝油|番茄酱)/i;
  var SANITY_ROOM_RE = /(식초|설탕|소금|후추|양념장|vinegar|salt|sugar|pepper|酢|塩|砂糖|醋|盐|糖)/i;
  function sanityCheckActions(actions, res) {
    var fixes = [];
    var acts = mergeSimilarActions(actions || []);
    var todayY = Number(todayIsoLocal().slice(0, 4));
    var fz = window.WooriFridgeZones, FS = window.WooriFoodStorage;
    var receiptHasAmount = !!(res && res.parsed && Number(res.parsed.amount) > 0);
    var isLabelOnly = !!(res && res.labelInfo);
    acts = acts.filter(function (a) {
      if (!a) return false;
      if (a.kind === 'tx' && a.data) {
        var amt = Math.round(Number(a.data.amount) || 0);
        if (amt <= 0 && (isLabelOnly || !receiptHasAmount)) { fixes.push('0원 가계부 오등록 제거'); return false; }
        if (amt < 0) { a.data.amount = Math.abs(amt); fixes.push('음수 금액 보정'); }
      }
      return true;
    });
    acts.forEach(function (a) {
      if (!a || !a.data) return;
      var d = a.data;
      if (a.kind === 'fridge_item') {
        var nmFt = String(d.name || '') + ' ' + String(d.foodType || '');
        // 🧂 조미료·액젓·소스·양념류는 신선야채실·냉동(고기류 팁) 금지
        if (SANITY_SAUCE_RE.test(nmFt)) {
          var wantLoc = SANITY_ROOM_RE.test(nmFt) ? 'room_temp' : 'fridge_door_r';
          if (d.loc !== wantLoc || d.zone === 'freezer' || /한\s*덩이씩|랩에\s*싸서\s*냉동/.test(String(d.tip || ''))) {
            d.loc = wantLoc;
            d.zone = (wantLoc === 'room_temp') ? 'pantry' : 'fridge';
            if (fz && typeof fz.kindOf === 'function') d.zone = fz.kindOf(wantLoc) || d.zone;
            fixes.push('조미료/액젓 보관 위치 교정→' + wantLoc);
          }
          if (/한\s*덩이씩|랩에\s*싸서\s*냉동/.test(String(d.tip || ''))) {
            var tipFix = ''; try { if (FS && typeof FS.tipLine === 'function') tipFix = FS.tipLine(d.name) || ''; } catch (eTf) {}
            d.tip = tipFix || (wantLoc === 'room_temp' ? '실온 · 양념장에 밀폐 보관' : '냉장 보관 · 개봉 후 뚜껑 닫아 문쪽 선반(조미료·양념)');
            fixes.push('조미료 보관 팁 교정');
          }
        }
        // 📅 제조일(~부터)이 소비기한으로 들어간 것 방지
        var noteStr = String(d.note || '');
        if (d.expiry && /^\d{4}-\d{2}-\d{2}$/.test(String(d.expiry))) {
          var mfgM = /제조일?\s*[:：]?\s*(20\d{2}[-.\/]\d{1,2}[-.\/]\d{1,2})/.exec(noteStr);
          var expY = Number(String(d.expiry).slice(0, 4));
          if (mfgM) {
            var mfgIso = mfgM[1].replace(/[.\/]/g, '-').replace(/-(\d)(?=-|$)/g, '-0$1');
            if (String(d.expiry) <= mfgIso) { d.note = (noteStr.replace(/소비기한\s*\d{4}-\d{2}-\d{2}/, '').replace(/\s*·\s*·\s*/g, ' · ').trim() + ' · 소비기한 확인').slice(0, 200); d.expiry = ''; fixes.push('제조일을 소비기한으로 오인 → 소비기한 비움'); }
          }
          if (expY < todayY - 2 || expY > todayY + 20) { d.expiry = ''; fixes.push('말이 안 되는 소비기한 제거'); }
        }
        if (!(Number(d.qty) >= 1) || Number(d.qty) > 999) { d.qty = Math.max(1, Math.min(999, Math.floor(Number(d.qty) || 1))); fixes.push('수량 보정'); }
        if (Number(d.price) < 0) { d.price = 0; fixes.push('가격 음수 보정'); }
        if (Number(d.price) > 100000000) { d.price = 100000000; fixes.push('가격 상한 보정'); }
        if (!d.loc || (fz && typeof fz.isSlot === 'function' && !fz.isSlot(d.loc))) {
          d.loc = (fz && typeof fz.defaultLocForZone === 'function') ? fz.defaultLocForZone(d.zone || 'fridge') : 'fridge_shelf_top';
          fixes.push('보관 위치 기본값');
        }
        if (fz && typeof fz.kindOf === 'function') { var kz = fz.kindOf(d.loc); if (kz) d.zone = kz; }
      } else if (a.kind === 'pantry_item') {
        if (!(Number(d.qty) >= 1) || Number(d.qty) > 999) { d.qty = Math.max(1, Math.min(999, Math.floor(Number(d.qty) || 1))); fixes.push('팬트리 수량 보정'); }
      } else if (a.kind === 'tx') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ''))) { d.date = todayIsoLocal(); fixes.push('가계부 날짜 보정'); }
        if (Number(d.amount) > 1000000000) { d.amount = 1000000000; fixes.push('금액 상한 보정'); }
        if (!d.category) d.category = '기타';
        if (!d.type) d.type = '지출';
      } else if (a.kind === 'insurance' || a.kind === 'home_contract') {
        if (d.startDate && d.endDate && /^\d{4}-\d{2}-\d{2}$/.test(d.startDate) && /^\d{4}-\d{2}-\d{2}$/.test(d.endDate) && d.endDate < d.startDate) {
          var tmpS = d.startDate; d.startDate = d.endDate; d.endDate = tmpS; fixes.push('시작/만기일 뒤바뀜 교정');
        }
      } else if (a.kind === 'car_info') {
        if (Number(d.odo) < 0) { d.odo = Math.abs(Number(d.odo)); fixes.push('주행거리 음수 보정'); }
      }
    });
    S.sanityFixes = fixes;
    return acts;
  }

  function itemNormLoose(s) {
    return normalizeName(s).replace(/\([^)]*\)/g, ' ').replace(/\d+(?:\.\d+)?\s*(?:kg|g|ml|l|리터|개입|개|팩|봉지|봉|병|통|캔|입|매|알)/gi, ' ').replace(/[^0-9a-z가-힣]/g, '');
  }
  function itemNameSimilar(a, b) {
    var na = itemNormLoose(a), nb = itemNormLoose(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    var long = na.length >= nb.length ? na : nb, short = na.length >= nb.length ? nb : na;
    if (long.indexOf(short) >= 0) {
      if (short.length >= 3) return true;
      if (short.length >= 2 && short.length / long.length >= 0.55) return true;
    }
    return false;
  }
  function existingRecordsForKind(kind) {
    var out = [], i, k, o;
    if (kind === 'fridge_item') {
      for (i = 0; i < LS.length; i++) {
        k = LS.key(i);
        if (!k || (k.indexOf('custom_') !== 0 && k.indexOf('item_') !== 0)) continue;
        o = readJsonKey(k);
        if (!o || !o.name || o.status === 'consumed' || o.status === 'discarded' || o.status === 'cleared') continue;
        out.push({ tab: 'fridge', key: k, id: o.id || k.replace(/^custom_/, ''), name: String(o.name), expiry: String(o.expiry || ''), note: String(o.note || ''), loc: String(o.loc || ''), zone: String(o.zone || ''), barcode: String(o.barcode || '') });
      }
    } else if (kind === 'pantry_item') {
      for (i = 0; i < LS.length; i++) {
        k = LS.key(i);
        if (!k || k.indexOf('pantry_item_') !== 0) continue;
        o = readJsonKey(k);
        if (!o || o.deleted || !o.name) continue;
        out.push({ tab: 'pantry', key: k, id: o.id, name: String(o.name), expiry: '', note: String(o.note || ''), loc: String(o.loc || '') });
      }
    } else if (kind === 'med_item') {
      for (i = 0; i < LS.length; i++) {
        k = LS.key(i);
        if (!k || k.indexOf('med_item_') !== 0) continue;
        o = readJsonKey(k);
        if (!o || !o.name) continue;
        out.push({ tab: 'med', key: k, id: o.id, name: String(o.name), owner: String(o.owner || ''), times: String(o.times || ''), note: String(o.note || ''), expiry: '' });
      }
    } else if (kind === 'insurance') {
      for (i = 0; i < LS.length; i++) {
        k = LS.key(i);
        if (!k || k.indexOf('ins_') !== 0 || k === 'ins_owners') continue;
        o = readJsonKey(k);
        if (!o || o.deleted || !o.name) continue;
        out.push({ tab: 'ins', key: k, id: o.id, name: String(o.name), owner: String(o.owner || ''), company: String(o.company || ''), policyNo: String(o.policyNo || ''), endDate: String(o.endDate || ''), renewDate: String(o.renewDate || ''), note: String(o.note || ''), expiry: String(o.endDate || o.renewDate || '') });
      }
    } else if (kind === 'sub_item') {
      for (i = 0; i < LS.length; i++) {
        k = LS.key(i);
        if (!k || k.indexOf('fplan_') !== 0) continue;
        o = readJsonKey(k);
        if (!o || o.deleted || !o.title) continue;
        out.push({ tab: 'subs', key: k, id: o.id, name: String(o.title), expiry: '', note: String(o.note || ''), day: String(o.day || ''), amount: Number(o.amount || 0) });
      }
    } else if (kind === 'asset_item') {
      for (i = 0; i < LS.length; i++) {
        k = LS.key(i);
        if (!k || k.indexOf('asset_acct_') !== 0) continue;
        o = readJsonKey(k);
        if (!o || o.deleted || !o.name) continue;
        out.push({ tab: 'asset', key: k, id: o.id, name: String(o.name), expiry: '', note: String(o.note || ''), balance: Number(o.balance || 0) });
      }
    }
    return out;
  }
  /* 🥘 v1.0.215 #43231 — 공통 요리명(부대찌개·김치찌개…)만 겹쳐도 제조사·용량(≥30%)·식품군이 다르면 다른 제품으로 본다 (일반 규칙) */
  var ITEM_MAKERS = (function () {
    var m = {}, s = '농심 삼양 삼양식품 오뚜기 팔도 빙그레 롯데 롯데제과 해태 해태제과 크라운 오리온 cj cj제일제당 동원 하림 풀무원 남양 매일 서울우유 비비고 청정원 샘표 대상 양반 삼립 파리바게뜨 spc 동서 종가집 장사의신 곰곰 피코크 노브랜드 코스트코 이마트 cu gs25 세븐일레븐 펩시 코카콜라 페리에 덴마크 매일유업 롯데웰푸드 롯데칠성 동아오츠카 웅진 광동 남양유업 일동후디스 아이배넷 자연드림 풀리오 이롬'; 
    s.split(/\s+/).forEach(function (w) { if (w) m[w] = 1; }); return m;
  })();
  function parseFoodMeta(name) {
    // 🧠 v1.0.217 — 상품 센스(product-sense.js)의 원천규칙 하나만 쓴다 (제조사·용량·식품군·단위 태그)
    try {
      var PSf = window.WooriProductSense;
      if (PSf && typeof PSf.parseProductMeta === 'function') {
        var pm = PSf.parseProductMeta(name);
        return { vol: pm.vol || 0, maker: pm.maker || '', group: pm.group || '', container: pm.container || '', kcal: pm.kcal || 0, tags: pm.tags || [], volUnit: pm.volUnit || '' };
      }
    } catch (ePM) {}
    var s = String(name || '');
    var vol = 0;
    var mm = /(\d+(?:\.\d+)?)\s*(kg|g|ml|L|l)(?![A-Za-z])/.exec(s);
    if (mm) { var v = Number(mm[1]); var u = mm[2].toLowerCase(); vol = (u === 'kg' || u === 'l') ? v * 1000 : v; }
    var maker = '';
    var toks = s.split(/\s+/);
    for (var i = 0; i < toks.length; i++) { var tk = normalizeName(toks[i]); if (ITEM_MAKERS[tk]) { maker = tk; break; } }
    var group = '';
    if (/(큰사발|사발면|컵라면|컵면|컵밥|컵떡볶이|용기면|ramen|ramyun|noodle|cup\s*(?:noodle|ramen))/i.test(s)) group = 'cup';
    else if (/(파우치|밀키트|meal\s*kit|레토르트|키트|포장\s*찌개)/i.test(s)) group = 'pouch';
    else if (/(반찬|나물|무침|조림|볶음|장아찌)/.test(s)) group = 'banchan';
    else if (/(라면|우동|당면|파스타|스파게티|쫄면)/.test(s)) group = 'noodle';
    else if (/(과자|스낵|칩|쿠키|초콜릿|사탕)/.test(s)) group = 'snack';
    else if (/(커피|음료|주스|콜라|사이다|탄산수|생수)/.test(s)) group = 'drink';
    return { vol: vol, maker: maker, group: group, container: '', kcal: 0, tags: [], volUnit: '' };
  }
  function isDifferentFoodProduct(a, b) {
    // 🧠 v1.0.217 — 3중 불일치(제조사 · 용량 ≥30% · 식품군/포장형태) 원천규칙
    try {
      var PSd = window.WooriProductSense;
      if (PSd && typeof PSd.isDifferentProduct === 'function') return PSd.isDifferentProduct(a, b);
    } catch (ePD) {}
    var ma = parseFoodMeta(a), mb = parseFoodMeta(b);
    if (ma.maker && mb.maker && ma.maker !== mb.maker) return true;
    if (ma.vol && mb.vol) { var mx = Math.max(ma.vol, mb.vol), mn = Math.min(ma.vol, mb.vol); if (mx > 0 && (mx - mn) / mx >= 0.3) return true; }
    if (ma.group !== mb.group && (ma.group || mb.group)) return true;
    return false;
  }
  function findExistingMatchForAction(action) {
    if (!action || !action.data) return null;
    var kind = action.kind;
    if (['fridge_item', 'pantry_item', 'med_item', 'insurance', 'sub_item', 'asset_item'].indexOf(kind) < 0) return null;
    var name = String(action.data.name || action.data.title || action.title || '').trim();
    if (!name || name.length < 2) return null;
    var recs = existingRecordsForKind(kind);
    var hit = null, best = 0;
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (kind === 'med_item' && action.data.owner && r.owner && normalizeName(r.owner) !== normalizeName(action.data.owner)) continue;
      // 📷 바코드가 같으면 이름이 달라도 같은 제품으로 매칭
      if (action.data.barcode && r.barcode && String(action.data.barcode) === String(r.barcode)) { hit = r; break; }
      if (itemNameSimilar(name, r.name)) {
        if ((kind === 'fridge_item' || kind === 'pantry_item') && isDifferentFoodProduct(name, r.name)) continue;
        var sc = itemNormLoose(name) === itemNormLoose(r.name) ? 3 : 2;
        if (sc > best) { best = sc; hit = r; }
      }
    }
    return hit;
  }
  function findRecentMartTxSuggestions() {
    var acts = S.actions || [];
    if (!acts.length) return [];
    if (acts.some(function (a) { return a && a.kind === 'tx'; })) return [];
    if (!acts.some(function (a) { return a && (a.kind === 'fridge_item' || a.kind === 'pantry_item'); })) return [];
    var now = new Date(); now.setHours(0, 0, 0, 0);
    var out = [];
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || k.indexOf('tx_') !== 0) continue;
      var o = readJsonKey(k);
      if (!o || o.deleted || o.type !== '지출') continue;
      if (!o.date || !/^\d{4}-\d{2}-\d{2}$/.test(String(o.date))) continue;
      var dt = new Date(o.date + 'T00:00:00');
      var diff = Math.round((now - dt) / 86400000);
      if (diff < 0 || diff > 3) continue;
      if (!/(마트|생필품|식재료|편의점|장보기|슈퍼|청과|정육)/.test(String(o.category || '') + ' ' + String(o.title || ''))) continue;
      if (Array.isArray(o.ledgerItems) && o.ledgerItems.length) continue;
      if (!(Number(o.amount) > 0)) continue;
      out.push({ key: k, id: o.id, date: o.date, title: o.title || '마트', amount: Number(o.amount), diff: diff });
    }
    out.sort(function (a, b) { return (a.diff - b.diff) || (b.amount - a.amount); });
    return out.slice(0, 2);
  }
  function decoratePreviewActions() {
    if (!Array.isArray(S.actions)) return;
    S.actions.forEach(function (a) {
      try {
        if (!a || !a.data) return;
        if (['fridge_item', 'pantry_item', 'med_item', 'insurance', 'sub_item', 'asset_item'].indexOf(a.kind) >= 0) {
          var m = findExistingMatchForAction(a);
          a._existingMatch = m;
          if (m) { if (a._existingMode !== 'new' && a._existingMode !== 'open') a._existingMode = a._existingMode || 'update'; }
          else a._existingMode = '';
        }
      } catch (eEm) {}
    });
    try { S.martSuggestions = findRecentMartTxSuggestions(); } catch (eM) { S.martSuggestions = []; }
  }
  function existingMatchBlockHtml(action, idx) {
    var m = action && action._existingMatch;
    if (!m) return '';
    var mode = action._existingMode || 'update';
    var bits = [];
    if (m.expiry) bits.push('기한 ' + m.expiry); else bits.push('기한 비어 있음');
    if (m.times !== undefined) { if (m.times) bits.push('복용시간 ' + m.times); else bits.push('복용시간 비어 있음'); }
    if (m.endDate !== undefined && !m.endDate && m.renewDate !== undefined) bits.push('만기 비어 있음');
    if (!m.note) bits.push('메모 비어 있음');
    var canOpen = (action.kind === 'fridge_item' || action.kind === 'pantry_item' || action.kind === 'med_item');
    return '<div class="ai-refine ai-existing-match" data-existing-box="' + idx + '">' +
      '<div class="ai-refine-q">📦 기존 기록과 비슷해요: <b>' + esc(m.name) + '</b> <span style="font-weight:600;color:var(--quiet);font-size:11px;">(' + esc(bits.join(' · ')) + ')</span></div>' +
      '<div class="ai-refine-chips">' +
        '<button type="button" class="ai-chip' + (mode === 'update' ? ' active' : '') + '" data-existing-mode="update" data-existing-idx="' + idx + '"' + (mode === 'update' ? ' aria-pressed="true"' : '') + '>기존 항목에 기한·정보만 추가</button>' +
        '<button type="button" class="ai-chip' + (mode === 'new' ? ' active' : '') + '" data-existing-mode="new" data-existing-idx="' + idx + '"' + (mode === 'new' ? ' aria-pressed="true"' : '') + '>새로 1개 더 추가</button>' +
        (canOpen ? '<button type="button" class="ai-chip' + (mode === 'open' ? ' active' : '') + '" data-existing-mode="open" data-existing-idx="' + idx + '"' + (mode === 'open' ? ' aria-pressed="true"' : '') + '>개봉 처리</button>' : '') +
      '</div>' +
      '<div class="ai-lead" style="font-size:11px;">' + (mode === 'update' ? '기존 기록은 그대로 두고 비어 있는 기한·메모·사진만 채워요.' : (mode === 'new' ? '같은 품목을 새 재고 1개로 더 추가해요.' : '기존 기록을 살리면서 오늘 개봉한 것으로 표시해요.')) + '</div>' +
    '</div>';
  }
  function htmlMartSuggestCard() {
    var sug = Array.isArray(S.martSuggestions) ? S.martSuggestions : [];
    if (!sug.length) return '';
    var picked = '';
    (S.actions || []).forEach(function (a) { if (a && a._martTxId) picked = a._martTxId; });
    return '<div class="ai-refine" id="aiMartSuggestCard">' +
      '<div class="ai-refine-q"><b>🧾 최근 마트 결제와 합치기</b> <span style="font-weight:600;color:var(--quiet);font-size:11px;">최근 3일 · 품목이 비어 있는 결제 · 안 눌러도 저장 OK</span></div>' +
      '<div class="ai-refine-chips">' + sug.map(function (t) {
        var lab = t.date.slice(5).replace('-', '/') + ' ' + t.title + ' · ' + t.amount.toLocaleString('ko-KR') + '원';
        return '<button type="button" class="ai-chip' + (picked === t.id ? ' active' : '') + '" data-mart-pick="' + esc(t.id) + '"' + (picked === t.id ? ' aria-pressed="true"' : '') + '>' + esc(lab) + '</button>';
      }).join('') + '</div>' +
      '<div class="ai-lead" style="font-size:11px;">누르면 저장할 때 이 품목이 그 결제 내역에 함께 연결돼요 (새 지출은 만들지 않아요).</div>' +
    '</div>';
  }
  function prepareActionForSave(a) {
    if (!a || !a.data) return;
    var m = a._existingMatch;
    delete a.data._existingKey; delete a.data._existingId; delete a.data._existingMode; delete a.data._forceNew; delete a.data._openDate;
    if (a._martTxId) a.data.txId = a._martTxId;
    if (!m) return;
    var still = m.key ? readJsonKey(m.key) : null;
    if (!still || still.deleted || still.status === 'consumed') { a._existingMatch = null; a._existingMode = ''; return; }
    var mode = a._existingMode || 'update';
    a.data._existingId = m.id;
    if (mode === 'new') { a.data._forceNew = true; return; }
    a.data._existingKey = m.key;
    a.data._existingMode = mode;
    if (mode === 'open') a.data._openDate = todayIsoLocal();
  }

  function htmlActionCard(action, idx) {
    var emoji = (TAB_LABELS[action.tab] || '').split(' ')[0] || '📌';
    var isAcct = action.kind === 'account_item';
    var inc = isAcct ? (action._include !== false) : true;
    // 🏷️ v2.0.8 — 품목 카드 제목은 품목명(action.data.name)을 우선 표시 (바코드/DB 이름과 OCR 제목이 어긋나던 문제)
    var headTitle = (action.kind === 'fridge_item' || action.kind === 'pantry_item' || action.kind === 'med_item')
      ? (String((action.data && action.data.name) || '').trim() || action.title || '')
      : (action.title || action.data.name || action.data.title || action.data.address || '');
    return '<div class="ai-card" data-act-index="' + idx + '"' + (inc ? '' : ' style="opacity:.5;"') + '>' +
      '<div class="ai-card-title"><div><span class="ai-step">' + esc(emoji + ' ' + (KIND_LABELS[action.kind] || action.kind)) + '</span><div><strong>' + esc(headTitle) + '</strong></div></div>' +
      '<button type="button" class="btn-soft" data-act-remove="1" style="height:28px;font-size:11px;padding:0 9px;color:var(--red);flex:0 0 auto;">제외</button></div>' +
      (isAcct ? '<label class="ai-check" style="padding-top:0;"><input type="checkbox" data-act-include="1"' + (inc ? ' checked' : '') + '> 이 계좌 일괄 등록에 포함</label>' : '') +
      '<div>' + tabSelectHtml(action) + '</div>' +
      htmlActionFields(action, idx) +
      placeholderWarnHtml(action) +
      refineBlockHtml(action) +
      existingMatchBlockHtml(action, idx) +
      '</div>';
  }

  function placeholderWarnHtml(action) {
    if (!actionHasPlaceholderName(action) && !action._placeholderName) return '';
    var d = action.data || {};
    var guess = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(d.expiry || ''))) guess = '소비기한 ' + d.expiry + '은 읽었어요.';
    return '<div class="ai-placeholder-warn" style="background:#FFF7ED;border:1px solid #FDBA74;padding:9px 11px;margin-top:6px;border-radius:12px;' + (isBadNameAction(action) ? '' : 'display:none;') + '">' +
      '<div style="font-size:12px;font-weight:800;color:#9A3412;">⚠️ 상품명이 임시 제목(‘소비기한 업데이트’)이라 저장할 수 없어요</div>' +
      '<div class="ai-lead" style="margin-top:4px;">' + esc(guess) + ' 위 <b>품목명</b> 칸에 실제 상품명을 입력하거나, 같은 품목이 이미 있으면 아래 <b>기존 항목에 기한만 추가</b>를 골라 주세요.</div></div>';
  }
  function recallCardHtml(rc) {
    var top = (rc.items && rc.items[0]) || {};
    if (rc.active) return '<div class="ai-card" style="background:#FEF2F2;border:1px solid #FCA5A5;padding:10px 12px;margin-bottom:8px;"><div style="font-size:13px;font-weight:900;color:#991B1B;">⚠️ 회수·판매중지 확인 상품이에요</div><div class="ai-lead" style="margin-top:4px;color:#7F1D1D;">사유: <b>' + esc(top.reason || '확인 필요') + '</b>' + (top.expiry ? ' · 유통기한 ' + esc(top.expiry) : '') + (top.date ? ' · 변경일 ' + esc(top.date) : '') + '<br>식품안전정보원 회수·판매중지 변경내역 기준 — 먹기 전에 판매처·제조사에 꼭 확인해 주세요.</div></div>';
    return '<div class="ai-card" style="background:#F8FAFC;border:1px solid #CBD5E1;padding:9px 12px;margin-bottom:8px;"><div style="font-size:12px;font-weight:800;color:#334155;">ℹ️ 과거 회수·판매중지 이력이 있는 바코드</div><div class="ai-lead" style="margin-top:3px;">' + esc(top.reason || '') + (top.expiry ? ' · 유통기한 ' + esc(top.expiry) : '') + ' · 지금은 회수중 상태가 아니에요 (참고용)</div></div>';
  }
  function applyRecallNotices() {
    var box = $('aiRecallNotice'); if (!box) return;
    var BR = window.WooriBarcodeRules; if (!BR || typeof BR.checkRecall !== 'function') return;
    var res = S.result || {};
    if (res.recall && res.recall.found) { box.innerHTML = recallCardHtml(res.recall); return; }
    var codes = [];
    (S.actions || []).forEach(function (a) { if (a && a.data && a.data.barcode) codes.push(String(a.data.barcode)); });
    if (!codes.length) return;
    Promise.resolve(BR.checkRecall(codes[0])).then(function (rc) {
      if (rc && rc.found && $('aiRecallNotice')) $('aiRecallNotice').innerHTML = recallCardHtml(rc);
    });
  }
  function htmlSources() {
    var src = (S.result && Array.isArray(S.result.sources)) ? S.result.sources : [];
    if (!src.length) return '';
    return '<div class="ai-card"><div class="ai-card-title"><strong>🌐 웹에서 확인한 자료</strong></div><div class="ai-sources">' +
      src.map(function (s) { return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title || s.url) + '</a>'; }).join('') +
      '</div></div>';
  }

  function findDuplicateTx(action) {
    var d = (action && action.data) || {};
    var date = String(d.date || '');
    var amount = Math.round(Number(d.amount) || 0);
    if (!date || !amount) return [];
    var out = [];
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || k.indexOf('tx_') !== 0) continue;
      var o = readJsonKey(k);
      if (!o || o.deleted) continue;
      if (String(o.date || '') === date && Math.round(Number(o.amount) || 0) === amount) out.push(o);
    }
    return out;
  }

  /** 🤔 v1.0.215 #43252 — 무료 OCR 결과가 미덥지 않을 때(미등록 바코드·짧은 일반명 조각·로고 노이즈·저신뢰) 1탭 AI 확인 배너 */
  function isLowConfidenceOcr(res) {
    if (!res || res.source !== 'free_ocr') return false;
    try {
      if (res.lowReason) return true;
      if (res.barcodeUnregistered) return true;
      if (Number(res.confidence) < 70) return true;
      var acts = res.actions || [];
      var itemActs = acts.filter(function (a) { return a && (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item'); });
      for (var i = 0; i < itemActs.length; i++) {
        var a = itemActs[i];
        if (a._placeholderName || isPlaceholderItemName(a.data && a.data.name)) return true;
        var nm = String((a.data && a.data.name) || '').replace(/\s+/g, '');
        if (nm.length <= 2) return true;                                      // 한두 글자 일반명 조각 (예: "농심", "O")
        if (/^[A-Za-z]{1,3}$/.test(nm) || /^[0-9]+$/.test(nm)) return true;     // 로고·숫자 노이즈
      }
    } catch (e) {}
    return false;
  }
  /** 🧾 v1.0.220 — 미리보기 안 영수증 산술 검산 배지 (합계 검산 ✓ / ⚠️ 합계 차이 N원 확인 필요) */
  function receiptVerifyHtml(res) {
    var rv = (res && (res.receiptVerify || (res.parsed && res.parsed.receiptVerify))) || null;
    if (!rv || !rv.status) return '';
    if (rv.status !== 'pass' && rv.status !== 'mismatch' && rv.status !== 'unit_mismatch') return '';
    var pass = rv.status === 'pass';
    var bg = pass ? '#E8F6F0' : '#FEF3C7', bd = pass ? '#2E9E7E' : '#F59E0B', col = pass ? '#14513A' : '#92400E';
    var title = pass ? '합계 검산 ✓' : String(rv.badge || '').replace(/^⚠️\s*/, '');
    return '<div id="aiReceiptVerifyBadge" data-status="' + esc(rv.status) + '" style="display:flex;align-items:flex-start;gap:7px;background:' + bg + ';border:1.5px solid ' + bd + ';border-radius:12px;padding:9px 11px;margin:0 0 10px;line-height:1.4;word-break:keep-all;">' +
      '<div style="font-size:15px;line-height:1.2;flex:0 0 auto;">' + (pass ? '✅' : '⚠️') + '</div>' +
      '<div style="min-width:0;">' +
        '<div id="aiReceiptVerifyTitle" style="font-size:12.5px;font-weight:900;color:' + col + ';">' + esc(title) + '</div>' +
        (rv.detail ? '<div id="aiReceiptVerifyDetail" style="font-size:11px;font-weight:700;color:' + col + ';opacity:.92;margin-top:2px;">' + esc(rv.detail) + '</div>' : '') +
      '</div></div>';
  }

  function htmlPreview() {
    var acts = S.actions || [];
    var res = S.result || {};
    var isOcr = res.source === 'free_ocr';
    var aiCheckBanner = '';
    if (isOcr && isLowConfidenceOcr(res)) {
      aiCheckBanner = '<div class="ai-refine" id="aiCheckBanner" style="border:1.5px solid #f59e0b;background:#fffbeb;border-radius:14px;padding:11px 12px;margin-bottom:10px;">' +
        '<div id="aiCheckTitle" style="font-size:13px;font-weight:900;line-height:1.45;color:#92400e;">🤔 무료 인식으로는 확신이 안 서요. AI 정밀 분석으로 정확히 읽어 볼까요?</div>' +
        '<div style="display:flex;gap:6px;margin-top:8px;">' +
          '<button type="button" class="btn-soft" id="aiCheckEditBtn" style="flex:1 1 50%;height:40px;font-size:12.5px;font-weight:900;border-radius:11px;">직접 고칠게요</button>' +
          '<button type="button" class="btn-primary" id="aiCheckAiBtn" style="flex:1 1 50%;height:40px;font-size:12.5px;font-weight:900;border-radius:11px;">✨ AI로 정확히 분석</button>' +
        '</div></div>';
    }
    // 🚦 v2.0.6 — 신뢰도 3단 신호등: 🟡 추정값 안내 + [한 번에 비우기] · 🔴 사과 + 빈 칸 + [📄 읽힌 글자에서 탭으로 고르기]
    var signalHtml = '';
    if (isOcr && acts.length && S.signal === 'yellow' && !S.prefillCleared) {
      signalHtml = '<div id="aiEstimateBanner" style="display:flex;align-items:center;gap:8px;background:#FEF9C3;border:1.5px solid #EAB308;border-radius:12px;padding:8px 10px;margin-bottom:10px;line-height:1.35;">' +
        '<div style="flex:1;min-width:0;font-size:12.5px;font-weight:900;color:#854D0E;word-break:keep-all;">🟡 추정값이에요 · 틀린 곳만 고쳐 주세요</div>' +
        '<button type="button" class="btn-soft" id="aiClearAllBtn" style="flex:0 0 auto;height:32px;padding:0 10px;font-size:12px;font-weight:800;border-radius:9px;white-space:nowrap;">한 번에 비우기</button></div>';
    } else if (isOcr && acts.length && S.signal === 'red') {
      var toks = S.ocrTokens || [];
      signalHtml = '<div id="aiRedApologyBanner" style="background:#FEF2F2;border:1.5px solid #F87171;border-radius:12px;padding:10px 12px;margin-bottom:10px;line-height:1.45;">' +
        '<div id="aiRedApologyTitle" style="font-size:13px;font-weight:900;color:#991B1B;word-break:keep-all;">🔴 죄송해요, 이건 인식이 어려웠어요</div>' +
        '<div style="font-size:11.5px;font-weight:700;color:#7F1D1D;margin-top:3px;word-break:keep-all;">억지로 채우지 않았어요. 아래 빈 칸에 직접 적거나 읽힌 글자에서 골라 주세요.</div>' +
        '<button type="button" class="ai-chip" id="aiPickFromTextBtn" aria-expanded="' + (S.ocrPickOpen ? 'true' : 'false') + '" style="margin-top:7px;font-weight:900;">📄 읽힌 글자에서 탭으로 고르기</button>' +
        '<div id="aiTextPickChips" class="ai-refine-chips" style="' + (S.ocrPickOpen ? '' : 'display:none;') + 'margin-top:7px;">' +
          (toks.length ? toks.map(function (t, i) { return '<button type="button" class="ai-chip" data-ocr-pick="' + i + '">' + esc(t) + '</button>'; }).join('') : '<span style="font-size:11.5px;color:#7F1D1D;font-weight:700;">읽힌 글자가 없어요 — 아래 빈 칸에 직접 입력해 주세요.</span>') +
        '</div>' +
      '</div>';
    }
    var learn = buildRulesToLearn();
    var badgeHtml = '';
    if (isOcr) {
      var pr = res.parsed || {};
      var vBadge = '';
      if (res.badge) {
        var vSrc = res.verifiedBarcode ? (res.verifiedBarcode.sourceLabel || '바코드') : (res.visualMatch ? '내 기억' : (res.reverseMatch ? '앞면 글씨' : (res.confirmedBy === 'label_ocr' ? '앞면 라벨' : '')));
        if (vSrc) vBadge = '<span class="ai-badge ocr" id="aiVerifiedBadge" style="font-weight:900;">' + (res.verifiedBarcode ? '🏷️ ' : (res.visualMatch ? '🧬 ' : (res.reverseMatch ? '🔎 ' : '🏷️ '))) + esc(res.badge) + ' (' + esc(vSrc) + ')</span>';
      }
      badgeHtml = vBadge + '<span class="ai-badge ocr">⚡ 무료 OCR (0원)</span>' +
        '<span class="ai-badge">신뢰도 ' + esc(res.confidence != null ? res.confidence : 0) + '%</span>' +
        (pr.categoryByRule && pr.matchedRule ? '<span class="ai-badge ocr">🧠 학습 규칙 적용 · ' + esc(pr.matchedRule.keyword) + '</span>' : '') +
        (pr.wallet ? '<span class="ai-badge">💳 ' + esc(pr.wallet.name) + ' 잔액 차감 포함</span>' : '') +
        (pr.receiptItemCounts && pr.receiptItemCounts.total ? '<span class="ai-badge ocr">🧾 구매품목 ' + pr.receiptItemCounts.total + '개 자동 정리 (🧊 ' + pr.receiptItemCounts.fridge + ' · 📦 ' + pr.receiptItemCounts.pantry + ')</span>' : '');
    } else {
      badgeHtml = '<span class="ai-badge ai">✨ AI 정밀 분석</span>' +
        (res.provider ? '<span class="ai-badge">' + esc(String(res.provider).toUpperCase()) + '</span>' : '') +
        (res.web_search_used ? '<span class="ai-badge search">🌐 웹 검색으로 제품 확인</span>' : '');
    }
    // ⚡ 무료 OCR: 같은 날짜·금액의 가계부 내역이 이미 있으면 참고용 중복 안내만 보여 준다(저장은 그대로 가능)
    var dupHtml = '';
    if (isOcr) {
      var dupRows = [];
      acts.forEach(function (a) {
        if (a && a.kind === 'tx') {
          var hits = findDuplicateTx(a);
          if (hits.length) dupRows.push({ a: a, n: hits.length });
        }
      });
      if (dupRows.length) {
        dupHtml = '<div class="ai-card" style="border-color:var(--key);"><div class="ai-card-title"><strong>ℹ️ 중복 확인 참고</strong></div>' +
          dupRows.map(function (x) {
            var dd = x.a.data || {};
            return '<div class="ai-lead">같은 날짜(<b>' + esc(dd.date) + '</b>) · 같은 금액(<b>' + Number(dd.amount || 0).toLocaleString('ko-KR') + '원</b>)의 가계부 내역이 이미 ' + x.n + '건 있어요. 중복일 수 있지만 그대로 저장해도 됩니다.</div>';
          }).join('') + '</div>';
      }
    }
    // 🙋 AI가 확인하고 싶은 점은 결과 카드 안의 1탭 선택 칩으로만 표시 (안 골라도 바로 저장 가능)
    var alertMergeHtml = '';
    if (isOcr && S.alertMerge && S.alertMerge.kind && S.alertMerge.best) {
      var ab = S.alertMerge.best;
      var choice = S.alertMergeChoice || 'merge';
      alertMergeHtml = '<div class="ai-refine" id="aiAlertMergeCard" style="border:1.5px solid #2E9E7E;background:#F0FAF5;border-radius:14px;padding:11px 12px;margin-bottom:10px;">' +
        '<div style="font-size:13px;font-weight:900;line-height:1.45;color:#14513A;">🔗 기존 알림 결제와 같은 결제예요 (' + esc(String(ab.title || '')) + ' · ' + Number(ab.amount || 0).toLocaleString('ko-KR') + '원 · ' + esc(String(ab.date || '')) + ')</div>' +
        '<div class="ai-lead" style="margin-top:4px;color:#2E6B58;">4키(날짜·금액·가맹점·카드)가 일치해요. 합치면 새 지출 없이 기존 알림 결제에 영수증 세부 품목만 붙여요.</div>' +
        '<div class="ai-refine-chips" style="margin-top:7px;">' +
          '<button type="button" class="ai-chip' + (choice === 'merge' ? ' active' : '') + '" data-alert-merge-choice="merge"' + (choice === 'merge' ? ' aria-pressed="true"' : '') + '>🔗 기존 알림 결제에 합치기</button>' +
          '<button type="button" class="ai-chip' + (choice === 'new' ? ' active' : '') + '" data-alert-merge-choice="new"' + (choice === 'new' ? ' aria-pressed="true"' : '') + '>새로 등록</button>' +
        '</div></div>';
    }
    var optQHtml = '';
    if (Array.isArray(S.questions) && S.questions.length) {
      optQHtml = '<div class="ai-refine" id="aiOptQBox" style="margin-bottom:10px;"><div class="ai-refine-q"><b>🙋 더 정확히 넣어 드릴게요</b> <span style="font-weight:700;color:#5A6E66;font-size:11px;">· 안 골라도 바로 저장 OK</span></div>' +
        S.questions.map(function (q) {
          var picked = S.answerMap && S.answerMap[q.id];
          return '<div style="margin-top:7px;"><div style="font-size:12px;font-weight:800;color:#17231D;margin-bottom:4px;">' + esc(q.question || '') + '</div><div class="ai-refine-chips">' +
            (q.options || []).map(function (o) { return '<button type="button" class="ai-chip' + (picked === o ? ' active' : '') + '" data-q-opt="' + esc(q.id) + '" data-q-val="' + esc(o) + '"' + (picked === o ? ' aria-pressed="true"' : '') + '>' + esc(o) + '</button>'; }).join('') +
            '</div></div>';
        }).join('') +
        '<div class="ai-lead" style="margin-top:6px;">고른 답은 아래 카드에 0원으로 즉시 반영돼요 · 고르지 않아도 그대로 저장할 수 있어요.</div></div>';
    }
    // 🧾 v2.0.8 — AI가 등록한다고 답했는데 actions 가 비었을 때의 모순 안내 + 확인 및 저장 버튼 상태·색상 통일
    var recoveredNotice = S.recoveredFromSummary ? '<div class="ai-ok" id="aiRecoveredNotice" style="font-size:12px;">🤖 AI가 말한 품목을 저장 카드로 되살렸어요 — 내용을 확인하고 저장해 주세요.</div>' : '';
    var aiClaimedSave = (res.source === 'ai') && /(등록|저장|기록|추가|넣을게|담을게|담아|정리해\s*드릴|등록할게)/.test(String(res.summary || ''));
    var emptyActsHtml = '<div class="ai-card"><div class="ai-lead">' + (aiClaimedSave ? '🤖 AI가 등록한다고 답했지만 저장할 항목을 만들지 못했어요. 아래 <b>[+ 항목 직접 추가]</b>에서 종류를 골라 직접 넣거나, 사진·메모를 조금 더 구체적으로 적어 다시 분석해 주세요.' : '저장할 항목이 없어요. 사진이나 메모를 더 구체적으로 적어 다시 분석해 주세요. 아래에서 직접 추가할 수도 있어요.') + '</div></div>';
    var badNameNow = acts.some(isBadNameAction);
    var saveBtnHtml;
    if (!acts.length && hasRuleCommands()) {
      saveBtnHtml = '<button type="button" class="btn-primary ai-grow" id="aiSaveRulesOnlyBtn" style="height:44px;font-size:14px;background:#1f3b2e;color:#ffffff;border-color:#1f3b2e;">🔕 규칙 저장하기</button>';
    } else if (!acts.length) {
      saveBtnHtml = '<button type="button" class="btn-primary ai-grow ai-save-disabled" id="aiSaveAllBtn" disabled style="height:44px;font-size:14px;background:#F1F3F2;color:#98A39E;border:1.5px solid #DDE3E0;box-shadow:none;">저장할 항목 없음</button>';
    } else if (badNameNow) {
      saveBtnHtml = '<button type="button" class="btn-primary ai-grow ai-save-disabled" id="aiSaveAllBtn" disabled style="height:44px;font-size:14px;background:#F1F3F2;color:#98A39E;border:1.5px solid #DDE3E0;box-shadow:none;">확인 및 저장</button>';
    } else {
      saveBtnHtml = '<button type="button" class="btn-primary ai-grow" id="aiSaveAllBtn" style="height:44px;font-size:14px;background:#1f3b2e;color:#ffffff;border-color:#1f3b2e;">확인 및 저장</button>';
    }
    return '' +
      '<div class="ai-step">바로 저장 가능 · 미리보기</div>' +
      htmlError() +
      recoveredNotice +
      signalHtml +
      aiCheckBanner +
      '<div class="ai-summary">' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">' + badgeHtml + '</div>' +
        esc((isOcr && S.signal === 'red' && acts.length) ? '이 사진은 글자가 흐리거나 낯설어서 내용을 확정하지 않았어요. 빈 칸에 직접 적어 주세요.' : (res.summary || '아래 내용을 확인해 주세요.')) +
      '</div>' +
      receiptVerifyHtml(res) +
      '<div id="aiRecallNotice"></div>' +
      optQHtml +
      htmlMartSuggestCard() +
      (res.source === 'ai' ? '<div class="ai-lead" id="aiCreditAfter">' + (isPersonal() ? '🏠 전용판 · ♾️ AI 무제한 (광고 0 · 한도 없음)' : '✨ AI 크레딧: 남은 AI 분석 ' + creditBalance() + '장 · 오늘 ' + dailyUsage().count + '/' + AI_DAILY_LIMIT + '장 사용') + '</div>' : '') +
      dupHtml +
      alertMergeHtml +
      (isOcr ? '<details class="ai-ocr-details" id="aiOcrDetails"><summary>📄 읽어낸 글자 보기</summary><div class="ai-ocr-box">' + esc(res.ocrText || '(메모만 입력됨)') + '</div></details>' : '') +
      (isOcr ? '<button type="button" class="btn-soft" id="aiPreviewAiBtn" style="height:34px;font-size:12px;">✨ 이 사진·메모를 AI 정밀 분석으로 더 확인하기</button>' : '') +
      (S.ruleCommands && S.ruleCommands.length ? '<div class="ai-card"><div class="ai-card-title"><strong>🧠 함께 기억할 학습 규칙</strong><span class="ai-badge">' + S.ruleCommands.length + '개</span></div><div class="ai-rule-list">' +
        S.ruleCommands.map(function (c) { return '<div>' + esc(ruleCmdLabel(c)) + '</div>'; }).join('') +
        '</div><div class="ai-lead">[확인 및 저장]을 누르면 위 규칙도 함께 저장되어 다음부터는 AI 없이 0원으로 적용돼요.</div></div>' : '') +
      (acts.length ? '<div class="ai-lead"><b>' + acts.length + '개 항목</b>이 아래 탭에 반영돼요. 탭·분류·금액을 직접 고친 뒤 저장하세요.</div>' +
        acts.map(htmlActionCard).join('') :
        emptyActsHtml) +
      htmlAddActionCard() +
      htmlSources() +
      (learn.length ? '<div class="ai-card"><div class="ai-card-title"><strong>🧠 이번에 새로 배울 규칙</strong><span class="ai-badge">' + learn.length + '개</span></div><div class="ai-rule-list">' +
        learn.map(function (r) { return '<div><b>' + esc(r.title || r.slug) + '</b> — ' + esc(r.value) + '</div>'; }).join('') +
        '</div><div class="ai-lead">[확인 및 저장]을 누르면 위 규칙도 자동 저장되어 다음부터는 묻지 않고 처리해요.</div></div>' : '') +
      '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiPreviewBackBtn" style="height:44px;font-size:14px;">← 다시 입력</button>' + saveBtnHtml + '</div>' +
      '<div id="aiPlaceholderHint" style="' + (acts.some(isBadNameAction) ? '' : 'display:none;') + 'font-size:11.5px;font-weight:800;color:#9A3412;line-height:1.5;margin-top:6px;text-align:center;">⚠️ 품목명이 비어 있는 항목이 있어요 — 실제 상품명을 입력하면 저장 버튼이 켜져요.</div>';
  }

  function bindPreview() {
    var clrAll = $('aiClearAllBtn');
    if (clrAll) clrAll.addEventListener('click', function () { clearPrefillValues(S.actions); S.error = ''; renderModal(); });
    // ✕ v2.0.8 — 품목명 칸 안 ✕ 한 번에 비우기 (동적 생성 버튼도 잡히도록 els.aiBody 에 1회 위임)
    try {
      if (els.aiBody && !els.aiBody.__pjsNameClearBound) {
        els.aiBody.__pjsNameClearBound = true;
        els.aiBody.addEventListener('click', function (ev) {
          var cb = ev.target && ev.target.closest ? ev.target.closest('[data-act-name-clear]') : null;
          if (!cb) return;
          try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {}
          var card = cb.closest('[data-act-index]');
          var idx = Number(card && card.dataset.actIndex);
          var a = Number.isFinite(idx) ? (S.actions || [])[idx] : null;
          var inp = card ? card.querySelector('[data-act-name-input="1"]') : null;
          if (inp) { try { inp.value = ''; } catch (e1) {} }
          if (a && a.data) {
            a.data.name = ''; a._placeholderName = true; a.title = '상품명 입력 필요';
            try { var tEl = card.querySelector('.ai-card-title strong'); if (tEl) tEl.textContent = '상품명 입력 필요'; } catch (e2) {}
            try { var wEl = card.querySelector('.ai-placeholder-warn'); if (wEl) wEl.style.display = ''; } catch (e3) {}
            try { updateSaveBtnState(); } catch (e4) {}
          }
          try { if (inp) inp.focus(); } catch (e5) {}
        }, true);
      }
    } catch (eBound) {}
    var pickBtn = $('aiPickFromTextBtn');
    if (pickBtn) pickBtn.addEventListener('click', function () {
      S.ocrPickOpen = !S.ocrPickOpen;
      var box = $('aiTextPickChips');
      if (box) box.style.display = S.ocrPickOpen ? '' : 'none';
      pickBtn.setAttribute('aria-expanded', S.ocrPickOpen ? 'true' : 'false');
    });
    els.aiBody.querySelectorAll('[data-ocr-pick]').forEach(function (b) {
      b.addEventListener('click', function () {
        var tok = String((S.ocrTokens || [])[Number(b.getAttribute('data-ocr-pick'))] || '').trim();
        if (!tok) return;
        var a = (S.actions || []).find(function (x) { return x && (x.kind === 'tx' || x.kind === 'fridge_item' || x.kind === 'pantry_item' || x.kind === 'med_item'); });
        if (!a || !a.data) return;
        if (a.kind === 'tx') { a.data.title = tok; a.title = tok; } else { a.data.name = tok; a.title = tok; a._placeholderName = false; }
        S.ocrPickOpen = true; S.error = '';
        renderModal();
        try { var f = els.aiBody.querySelector(a.kind === 'tx' ? '[data-act-field="title"]' : '[data-act-field="name"]'); if (f) f.focus(); } catch (eF) {}
      });
    });
    els.aiBody.querySelectorAll('[data-alert-merge-choice]').forEach(function (b) {
      b.addEventListener('click', function () { S.alertMergeChoice = b.getAttribute('data-alert-merge-choice') || 'new'; renderModal(); });
    });
    els.aiBody.querySelectorAll('[data-q-opt]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var qid = btn.getAttribute('data-q-opt'), val = btn.getAttribute('data-q-val');
        var q = (S.questions || []).filter(function (x) { return x.id === qid; })[0] || {};
        S.answerMap = S.answerMap || {};
        S.answerMap[qid] = (S.answerMap[qid] === val) ? '' : val;
        if (S.answerMap[qid]) {
          try { applyAnswerToDraftActions({ questionId: qid, question: q.question || '', answer: S.answerMap[qid], field: q.field || '', item: q.item || '' }); } catch (eQa) {}
        }
        renderModal();
      });
    });
    els.aiBody.querySelectorAll('[data-act-tab]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var card = sel.closest('[data-act-index]');
        var idx = Number(card && card.dataset.actIndex);
        if (!Number.isFinite(idx) || !S.actions[idx]) return;
        convertActionTab(S.actions[idx], sel.value);
        renderModal();
      });
    });
    els.aiBody.querySelectorAll('[data-act-field]').forEach(function (el) {
      var ev = (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'date') ? 'change' : 'input';
      el.addEventListener(ev, function () {
        var card = el.closest('[data-act-index]');
        var idx = Number(card && card.dataset.actIndex);
        var action = Number.isFinite(idx) ? S.actions[idx] : null;
        if (!action) return;
        var field = el.dataset.actField;
        var cast = el.dataset.cast;
        var v;
        if (cast === 'bool') v = !!el.checked;
        else if (cast === 'number') v = el.value === '' ? 0 : Number(el.value);
        else if (cast === 'lines') v = String(el.value || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
        else v = el.value;
        if (cast === 'loclabel') { try { if (window.WooriLocLabels) v = WooriLocLabels.normalizeForSave(v); } catch (eLl) {} }
        action.data[field] = v;
        // 🚫 v1.0.210 — 품목명을 실제 이름으로 고치면 placeholder 플래그 해제 + 저장 버튼 상태 갱신
        if (field === 'name' && (action.kind === 'fridge_item' || action.kind === 'pantry_item' || action.kind === 'med_item')) {
          // 🏷️ v2.0.8 — 품목명을 고치면 상단 카드 제목·저장 버튼 상태도 즉시 동기화 (화면 깜빡임 없이 그 자리에서)
          var nmNow = String(v || '').trim();
          if (nmNow && !isPlaceholderItemName(nmNow)) { action._placeholderName = false; action.title = nmNow; }
          else { action._placeholderName = true; if (!nmNow) action.title = nmNow ? nmNow : '상품명 입력 필요'; }
          try { var cardTitleEl = card.querySelector('.ai-card-title strong'); if (cardTitleEl) cardTitleEl.textContent = nmNow || '상품명 입력 필요'; } catch (eCt0) {}
          updateSaveBtnState();
          var warnEl = card.querySelector('.ai-placeholder-warn'); if (warnEl) warnEl.style.display = action._placeholderName ? '' : 'none';
        }
        // 💸 구분이 '이체'일 때만 이체 방향·출금/입금 계좌 칸을 보여 준다 (지출·수입 카드에서 숨김)
        if (field === 'type') {
          var tfBox = card.querySelector('[data-transfer-fields]');
          if (tfBox) tfBox.style.display = (String(v) === '이체') ? '' : 'none';
        }
        if (field === 'loc') {
          var fz = window.WooriFridgeZones;
          var zoneEl = card.querySelector('[data-act-field="zone"]');
          if (zoneEl && fz && typeof fz.kindOf === 'function') {
            var nz = fz.kindOf(v);
            zoneEl.value = nz;
            action.data.zone = nz;
          }
        }
        // 💾 v2.0.10 (#25) — 확인 카드에서 이름·기한·수량을 고칠 때마다 미저장 임시저장 갱신
        try { aiScheduleDraft(); } catch (eSdP) {}
      });
    });
    // 📦 기존 기록 매칭 1탭 선택 칩 — 기존 항목에 기한·정보만 추가 vs 새로 1개 더 추가 vs 개봉 처리
    els.aiBody.querySelectorAll('[data-existing-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        var card = b.closest('[data-act-index]');
        var idx = Number(card && card.dataset.actIndex);
        var action = Number.isFinite(idx) ? S.actions[idx] : null;
        if (!action) return;
        action._existingMode = b.getAttribute('data-existing-mode') || 'update';
        renderModal();
      });
    });
    // 🧾 최근 마트 결제 합치기 1탭 칩
    els.aiBody.querySelectorAll('[data-mart-pick]').forEach(function (b) {
      b.addEventListener('click', function () {
        var tid = b.getAttribute('data-mart-pick') || '';
        var sug = (S.martSuggestions || []).filter(function (t) { return t.id === tid; })[0];
        if (!sug) return;
        (S.actions || []).forEach(function (a) {
          if (!a || !a.data) return;
          if (a.kind !== 'fridge_item' && a.kind !== 'pantry_item') return;
          if (a._martTxId === tid) { a._martTxId = ''; return; }
          a._martTxId = tid;
          var tag = '🧾 ' + sug.date.slice(5).replace('-', '/') + ' ' + sug.title + ' 결제';
          if (String(a.data.note || '').indexOf(tag) < 0) a.data.note = (String(a.data.note || '').trim() ? String(a.data.note).trim() + ' · ' : '') + tag;
        });
        renderModal();
      });
    });
    // 🍎 포괄 품목 1탭 구체화 — 고르면 품목명·보관 위치·권장 유통기한(+Nd)을 즉시 맞춤 변경
    els.aiBody.querySelectorAll('[data-refine-pick]').forEach(function (b) {
      b.addEventListener('click', function () {
        var card = b.closest('[data-act-index]');
        var idx = Number(card && card.dataset.actIndex);
        var action = Number.isFinite(idx) ? S.actions[idx] : null;
        if (!action || !action.data) return;
        var d = action.data;
        var nm = b.dataset.refinePick || '';
        var days = Number(b.dataset.refineDays) || 0;
        var zone = b.dataset.refineZone || '';
        var loc = b.dataset.refineLoc || '';
        var cat = b.dataset.refineCat || '';
        if (!nm) return;
        d.name = nm; action.title = nm;
        if (action.kind === 'fridge_item') {
          if (zone) d.zone = zone;
          if (loc) d.loc = loc;
          if (days > 0) {
            var dt = new Date(); dt.setHours(12, 0, 0, 0); dt.setDate(dt.getDate() + days);
            d.expiry = dt.getFullYear() + '-' + ('0' + (dt.getMonth() + 1)).slice(-2) + '-' + ('0' + dt.getDate()).slice(-2);
            d.expiryEstimated = true;
            d.note = appendAnswerNote(d.note, '1탭 구체화 · 권장 소비기한 +' + days + '일');
          }
        } else if (action.kind === 'pantry_item') {
          d.cat = cat || 'food';
          if (zone === 'fridge') d.note = appendAnswerNote(d.note, '1탭 구체화 · 냉장 보관 권장');
        }
        S.notice = '🍎 “' + nm + '”' + (days > 0 ? ' · 권장 유통기한 +' + days + '일로 맞췄어요.' : '으로 바꿨어요.');
        renderModal();
      });
    });
    // 🏦 계좌 목록 캡처: 체크한 계좌만 일괄 등록
    els.aiBody.querySelectorAll('[data-act-include]').forEach(function (el) {
      el.addEventListener('change', function () {
        var card = el.closest('[data-act-index]');
        var idx = Number(card && card.dataset.actIndex);
        var action = Number.isFinite(idx) ? S.actions[idx] : null;
        if (!action) return;
        action._include = !!el.checked;
        try { card.style.opacity = el.checked ? '' : '.5'; } catch (e) {}
      });
    });
    els.aiBody.querySelectorAll('[data-act-remove]').forEach(function (b) {
      b.addEventListener('click', function () {
        var card = b.closest('[data-act-index]');
        var idx = Number(card && card.dataset.actIndex);
        if (Number.isFinite(idx)) {
          S.actions.splice(idx, 1);
          renderModal();
        }
      });
    });
    var addAct = $('aiAddActionBtn');
    if (addAct) addAct.addEventListener('click', function () {
      var sel = $('aiAddActionKind');
      var kind = sel ? String(sel.value || 'tx') : 'tx';
      if (!S.actions) S.actions = [];
      S.actions.push(defaultActionForKind(kind));
      S.error = '';
      renderModal();
      try { if (typeof window.WooriAppHooks !== 'undefined') {} } catch (e) {}
    });
    var back = $('aiPreviewBackBtn'); if (back) back.addEventListener('click', function () { S.error = ''; S.view = 'input'; renderModal(); });
    var save = $('aiSaveAllBtn'); if (save) save.addEventListener('click', saveAll);
    updateSaveBtnState();
    try { applyRecallNotices(); } catch (eRn) {}
    var saveRules = $('aiSaveRulesOnlyBtn'); if (saveRules) saveRules.addEventListener('click', saveRulesOnly);
    var aiBtn = $('aiPreviewAiBtn'); if (aiBtn) aiBtn.addEventListener('click', function () { analyzeInput(false); });
    // 🤔 v1.0.215 #43252 — 저신뢰 배너 1탭 선택: 직접 고칠게요 / AI로 정확히 분석
    var chkAi = $('aiCheckAiBtn'); if (chkAi) chkAi.addEventListener('click', function () { analyzeInput(false); });
    var chkEdit = $('aiCheckEditBtn'); if (chkEdit) chkEdit.addEventListener('click', function () {
      try {
        var f = els.aiBody.querySelector('[data-act-field="name"]') || els.aiBody.querySelector('[data-act-field]');
        if (f) { try { f.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (eSc) {} try { f.focus(); } catch (eFo) {} }
        else { var card = els.aiBody.querySelector('[data-act-index]'); if (card) card.scrollIntoView({ block: 'center' }); }
      } catch (eEd) {}
    });
  }

  function convertActionTab(action, tab) {
    if (!TAB_LABELS[tab]) return;
    if (tab === action.tab && tab !== 'ledger') return;
    if (tab === 'ledger' && action.tab === 'ledger' && ['tx', 'wallet_use', 'wallet_add', 'wallet_topup'].indexOf(action.kind) >= 0) return;
    var d = action.data || {};
    var name = String(d.name || d.title || action.title || d.address || '').trim();
    var amt = Number(d.amount || d.deposit || d.balance || d.premium || (Number(d.price) || 0) * (Number(d.qty) || 1) || 0);
    var p0 = people()[0] || '사용자 1';
    var next = { kind: 'tx', tab: tab, title: name || action.title, data: {} };
    if (tab === 'ledger') {
      next.kind = 'tx'; next.data = { date: todayIsoLocal(), type: '지출', fixed: false, category: '기타', method: '신용카드', title: name || '내역', amount: amt, who: p0, note: '' };
    } else if (tab === 'fridge') {
      next.kind = 'fridge_item'; next.data = { name: name || '품목', zone: 'fridge', loc: (window.WooriFridgeZones && typeof window.WooriFridgeZones.defaultLoc === 'function') ? window.WooriFridgeZones.defaultLoc() : 'fridge_veg', qty: 1, price: amt || null, expiry: '', note: '' };
    } else if (tab === 'pantry') {
      next.kind = 'pantry_item'; next.data = { name: name || '품목', cat: 'etc', qty: 1, minQty: 1, loc: '', note: '' };
    } else if (tab === 'med') {
      next.kind = 'med_item'; next.data = { name: name || '약·영양제', owner: p0, times: '', note: '' };
    } else if (tab === 'ins') {
      next.kind = 'insurance'; next.data = { owner: p0, company: '', name: name || '보험', policyNo: '', premium: amt, cycle: '월납', payInfo: '', startDate: '', endDate: '', renewDate: '', summary: '', coverages: [], note: '' };
    } else if (tab === 'car') {
      next.kind = 'car_info'; next.data = { model: name || '', odo: 0, insExp: '', inspExp: '' };
    } else if (tab === 'gamja') {
      next.kind = 'pet_log'; next.data = { date: todayIsoLocal(), title: name || '병원·접종 기록', note: '' };
    } else if (tab === 'asset') {
      next.kind = 'asset_item'; next.data = { assetType: 'cash', name: name || '자산', balance: amt, qty: 0, symbol: '', avgPrice: null, note: '' };
    } else {
      return;
    }
    action.kind = next.kind; action.tab = next.tab; action.data = next.data; action.title = next.title;
  }

  /* ------------------------------------------------------------------
   * 4. 학습 규칙 만들기 · 저장
   * ------------------------------------------------------------------ */
  function displayVal(field, v) {
    if (typeof v === 'boolean') return v ? '예' : '아니요';
    if (field === 'zone') return ({ fridge: '냉장', freezer: '냉동', pantry: '실온', storage: '창고' })[v] || String(v || '');
    if (field === 'cat') return ({ kitchen: '주방·위생', laundry: '세탁·청소', bath: '욕실·생활', food: '비상식량·음료', pet: '반려동물', etc: '공구·기타' })[v] || String(v || '');
    return String(v == null ? '' : v);
  }

  // 🔎 사용자가 이미 직접 지정해 둔 우선 규칙이 있으면 AI 자동 학습으로 덮어쓰지 않는다.
  //    (manual · edit · ocr · answer 출처 또는 예전 형식 규칙은 보존, 같은 AI 자동 규칙만 갱신)
  function hasUserRuleFor(field, keyword) {
    try {
      var kwNorm = String(keyword || '').trim().toLowerCase();
      if (!kwNorm) return false;
      var slug = '분류_' + field + '_' + sanitizeSlug(keyword);
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf(RULE_PREFIX) !== 0) continue;
        var o = null;
        try { o = JSON.parse(LS.getItem(k) || 'null'); } catch (e) { o = null; }
        if (!o || typeof o !== 'object') continue;
        var sameSlug = (k === RULE_PREFIX + slug);
        var sameFieldKw = (String(o.field || '') === field) && (String(o.keyword || '').trim().toLowerCase() === kwNorm);
        if (!sameSlug && !sameFieldKw) continue;
        var src = String(o.source || '').trim().toLowerCase();
        if (src === 'ai') continue;   // AI 자동 학습 규칙은 새 결과로 갱신 가능
        return true;                   // 사용자 지정(manual/edit/ocr/answer) 우선 규칙은 보존
      }
    } catch (e) {}
    return false;
  }
  function allCategoryOptions() {
    var list = CATEGORY_OPTIONS.slice();
    try {
      if (window.WooriAIApp && Array.isArray(window.WooriAIApp.categories)) {
        window.WooriAIApp.categories.forEach(function (c) { if (c && c.name && list.indexOf(c.name) < 0) list.push(c.name); });
      }
    } catch (e) {}
    return list;
  }
  function isValidLearnCategory(v) {
    var s = String(v || '').trim();
    if (!s) return false;
    var list = CATEGORY_OPTIONS.slice();
    try {
      if (window.WooriAIApp && Array.isArray(window.WooriAIApp.categories)) {
        window.WooriAIApp.categories.forEach(function (c) { if (c && c.name) list.push(c.name); });
      }
    } catch (e) {}
    return list.indexOf(s) >= 0;
  }
  function isValidLearnMethod(v) {
    var s = String(v || '').trim();
    if (!s || s === '기타') return false;
    var list = METHOD_OPTIONS.slice();
    try {
      if (window.WooriAIApp && Array.isArray(window.WooriAIApp.methods)) {
        window.WooriAIApp.methods.forEach(function (m) { if (m && m.name) list.push(m.name); });
      }
    } catch (e) {}
    return list.indexOf(s) >= 0;
  }
  // 🛒 종합 쇼핑몰·결제대행·대형마트는 품목마다 카테고리가 달라져 상호명만으로 카테고리를 고정 학습하지 않는다.
  //    (단일 업종 가게 예: 교촌치킨·보람주유소·스타벅스 는 카테고리 학습 허용)
  function isMultiPurposeMerchant(name) {
    var s = String(name || '').trim();
    if (!s) return false;
    return /(쿠팡(?!이츠)|네이버|카카오페이|토스|이마트|롯데마트|홈플러스|G마켓|지마켓|옥션|11번가|십일번가|SSG|에스에스지|다이소|올리브영|위메프|티몬|알리익스프레스|테무|코스트코|하나로마트|농협하나로)/i.test(s);
  }
  // 💳 원문·메모에서 카드·페이·뱅크 키워드 찾기 (예: 삼성카드 · 카카오페이 · 토스뱅크)
  function extractPaymentKeywords(text) {
    var out = [];
    var s = String(text || '');
    var re = /([가-힣A-Za-z]{2,8})(카드|체크|페이|뱅크|은행|상품권)/g;
    var m;
    while ((m = re.exec(s)) !== null) {
      var kw = (m[1] + m[2]).trim();
      if (/^(신용|체크|법인|기업|개인|우리|저희|이|그|제|해당|모바일|삼성페이|결제)(카드|체크|페이)$/.test(kw)) continue;
      if (/^(신용카드|체크카드|모바일카드|법인카드)$/.test(kw)) continue;
      if (kw.length < 3 || out.indexOf(kw) >= 0) continue;
      out.push(kw);
    }
    return out;
  }

  function buildRulesToLearn(actionsOverride, resultOverride, answerLogOverride, sourceTextOverride) {
    var map = {};
    var actList = Array.isArray(actionsOverride) ? actionsOverride : (S.actions || []);
    var resultObj = resultOverride !== undefined ? resultOverride : (S.result || null);
    var answerList = Array.isArray(answerLogOverride) ? answerLogOverride : (S.answerLog || []);
    var sourceText = sourceTextOverride !== undefined ? String(sourceTextOverride || '') : String(S.note || '');
    function add(r) {
      if (!r || !String(r.value || '').trim()) return;
      var slug = sanitizeSlug(r.slug || r.title || r.value, 'rule_' + Object.keys(map).length);
      if (!slug) return;
      var obj = { slug: slug, title: String(r.title || slug).slice(0, 80), value: String(r.value).trim().slice(0, 300), source: r.source || 'ai' };
      if (r.field) obj.field = String(r.field);
      if (r.keyword) obj.keyword = String(r.keyword).slice(0, 60);
      if (r.result) obj.result = String(r.result).slice(0, 60);
      if (r.cycleMonths) obj.cycleMonths = Math.max(1, Math.round(Number(r.cycleMonths) || 0));
      if (r.petKind) obj.petKind = String(r.petKind);
      map[slug] = obj;
    }
    if (resultObj && Array.isArray(resultObj.rules)) {
      resultObj.rules.forEach(function (r) { add({ slug: r.slug, title: r.title, value: r.value, source: 'ai' }); });
    }
    answerList.forEach(function (a) {
      // 🚫 질문 답변이라도 결제자(who/payer)·상호명 기준 결제수단(method)은 영구 학습 규칙(ai_rule_*)으로 저장하지 않는다.
      //    (같은 가게·사람이 매번 같은 결제자가 되지 않으므로 ‘누가 결제했나’는 그때그때 확인)
      //    보험료 납부일·고정비 카테고리·보관칸 같은 명시적 규칙은 그대로 저장한다.
      var _qid = String(a.questionId || '').toLowerCase();
      var _qfield = String(a.field || '').toLowerCase();
      var _qtext = String(a.question || '');
      if (_qfield === 'who' || _qfield === 'method' || _qfield === 'payer') return;
      if (/(payer|^who$|^method$|_who|_method|who_|method_)/.test(_qid)) return;
      if (/(\uacb0\uc81c\uc790|\ub204\uad6c \uc774\ub984|\ub204\uac00 (?:\uc0b4|\uacb0\uc81c|\uc4f4)|\uacb0\uc81c\ubc29\uc2dd|\uacb0\uc81c\ubc29\uc2dd|\uacb0\uc81c \ubc29\uc2dd|\uc5b4\ub5a4 (?:\uce74\ub4dc|\ud398\uc774)|\uacb0\uc81c\uc218\ub2e8)/.test(_qtext)) return;
      var slug = '답변_' + sanitizeSlug(a.questionId) + (a.item ? '_' + sanitizeSlug(a.item, 'item') : '');
      add({
        slug: slug,
        title: (a.item ? a.item + ' · ' : '') + '답변: ' + String(a.answer).slice(0, 40),
        value: '질문 "' + a.question + '"' + (a.item ? ' (대상: ' + a.item + ')' : '') + ' → 사용자 답: "' + a.answer + '". 같은 대상·상황에서는 이 답을 우선 적용한다.',
        source: 'answer'
      });
    });
    // ⚡ 무료 OCR로 분류한 가계부 내역: 저장하면 가맹점→카테고리·결제방식을 학습한다.
    actList.forEach(function (action) {
      if (!action || action._originSource !== 'free_ocr' || action.kind !== 'tx') return;
      var d = action.data || {};
      var entity = String(d.title || '').trim();
      if (!entity || entity.length < 2) return;
      if (isMultiPurposeMerchant(entity)) return;   // 종합몰·결제대행은 상호명 카테고리 고정 학습 안 함
      // 가게→카테고리만 자동 학습한다. 결제수단·결제자는 구매마다 달라질 수 있어 사용자가 고칠 때 기존 수정 학습 루프에서 배운다.
      ['category'].forEach(function (field) {
        if (!(field in d)) return;
        var nv = d[field];
        var ns = typeof nv === 'boolean' ? (nv ? '1' : '0') : String(nv == null ? '' : nv).trim();
        if (!ns) return;
        var shown = displayVal(field, nv);
        add({
          slug: '분류_' + field + '_' + sanitizeSlug(entity),
          title: '"' + entity.slice(0, 24) + '" ' + LEARNABLE_FIELDS[field] + ' → ' + shown,
          value: '"' + entity + '"의 ' + LEARNABLE_FIELDS[field] + '은(는) 항상 "' + shown + '"로 정리한다. (무료 OCR 결과를 사용자가 확인·저장함)',
          source: 'ocr', field: field, keyword: entity, result: shown
        });
      });
    });
    // ✨ AI 정밀 분석(사진·PDF·메모·빠른 기록 AI)으로 등록하는 가계부 내역도
    //    가맹점/제목 키워드 → 카테고리 · 결제수단 규칙을 자동 저장한다.
    //    → 다음에 같은 가맹점·카드 문구가 0원 무료 OCR(free-ocr.js)이나 문자/카톡 공유(notification-ledger.js)로
    //      들어오면 AI 호출 없이 이 학습 규칙으로 바로 분류된다.
    actList.forEach(function (action) {
      if (!action) return;
      var k0 = (action.kind === 'transaction') ? 'tx' : action.kind;
      if (k0 !== 'tx') return;
      if (action._originSource === 'free_ocr') return;     // 무료 OCR 은 위 블록에서 이미 학습
      var d0 = action.data || {};
      if (d0.type === '이체' || d0.category === '이체') return;   // 이체는 예외
      var entity = String(d0.title || action.title || '').trim();
      if (!entity || entity.length < 2 || entity.length > 40) return;
      var learnedFields = [];
      // 🏪 가게 상호(entity)로는 카테고리만 학습한다. 결제자(who)·결제수단(method)·고정비(fixed)는 상호로 고정하지 않는다.
      //    (결제수단 학습은 아래 extractPaymentKeywords 의 카드·페이 키워드 규칙으로만 누적)
      //    단, 종합 쇼핑몰·결제대행은 품목마다 달라 카테고리도 상호명으로 고정하지 않는다.
      if (!isMultiPurposeMerchant(entity) && d0.category && isValidLearnCategory(d0.category)) learnedFields.push(['category', String(d0.category).trim()]);
      learnedFields.forEach(function (fv) {
        var field = fv[0], res = fv[1];
        if (hasUserRuleFor(field, entity)) return;   // 사용자가 직접 지정한 우선 규칙은 덮어쓰지 않음
        add({
          slug: '분류_' + field + '_' + sanitizeSlug(entity),
          title: '"' + entity.slice(0, 24) + '" ' + LEARNABLE_FIELDS[field] + ' → ' + displayVal(field, res) + ' (AI 자동 학습)',
          value: '"' + entity + '"의 ' + LEARNABLE_FIELDS[field] + '은(는) 항상 "' + displayVal(field, res) + '"로 정리한다. (AI 정밀 분석 결과를 사용자가 확인·저장함)',
          source: 'ai', field: field, keyword: entity, result: res
        });
      });
      // 카드·페이 키워드(예: 삼성카드 · 카카오페이) → 결제수단 규칙도 함께 누적
      //    (어느 결제의 키워드인지 헷갈리지 않게: 그 항목의 제목·메모에서 먼저 찾고,
      //     가계부 항목이 하나뿐일 때만 사용자가 쓴 원문(메모·빠른기록 문장)도 본다)
      if (d0.method && isValidLearnMethod(d0.method)) {
        var txN = 0;
        actList.forEach(function (a) { if (a && (a.kind === 'tx' || a.kind === 'transaction')) txN++; });
        var paySrc = String(d0.note || '') + '\n' + String(action.title || '') + (txN === 1 ? ('\n' + sourceText) : '');
        extractPaymentKeywords(paySrc).forEach(function (kw) {
          if (kw.toLowerCase() === entity.toLowerCase()) return;
          if (hasUserRuleFor('method', kw)) return;
          add({
            slug: '분류_method_' + sanitizeSlug(kw),
            title: '"' + kw + '" ' + LEARNABLE_FIELDS.method + ' → ' + displayVal('method', d0.method) + ' (AI 자동 학습)',
            value: '"' + kw + '" 문구의 ' + LEARNABLE_FIELDS.method + '은(는) 항상 "' + displayVal('method', d0.method) + '"로 정리한다. (AI 정밀 분석 결과를 사용자가 확인·저장함)',
            source: 'ai', field: 'method', keyword: kw, result: String(d0.method)
          });
        });
      }
    });
    // 🗂️ AI가 분류한 다른 탭 품목/키워드도 범용 학습 규칙(키워드 → target tab / subzone)으로 저장한다.
    //    · 냉장·냉동·팬트리 품목 → 0원 무료 OCR 영수증 구매내역 분류에 적용
    //    · 약·영양제 · 반려동물 · 집·계약 · 구독·고정비 · 자산 · 경조사·모임 · 차량 → 로컬 파서가 같은 탭으로 배정
    //    · 학습값은 미리보기의 스마트 기본값일 뿐, 최종 저장은 항상 사용자가 확인한 뒤에만 실행된다.
    var NON_TX_TAB_RESULT = {
      fridge_item: function (d) { return 'fridge:' + (String(d.zone || d.loc || 'fridge').split(':')[0] || 'fridge'); },
      pantry_item: function (d) { return 'pantry:' + (String(d.cat || 'food') || 'food'); },
      med_item: function () { return 'med'; },
      pet_log: function () { return 'gamja'; },
      home_contract: function () { return 'home'; },
      sub_item: function () { return 'subs'; },
      asset_item: function () { return 'asset'; },
      event_item: function () { return 'events'; },
      parent_birthday: function () { return 'events'; },
      car_info: function () { return 'car'; }
    };
    var TAB_RESULT_LABELS = {
      'fridge:fridge': '🧊 냉장', 'fridge:freezer': '🧊 냉동', 'fridge:pantry': '🥫 실온(냉장 탭)', 'fridge:storage': '📦 창고',
      'pantry:kitchen': '📦 팬트리 주방·위생', 'pantry:laundry': '📦 팬트리 세탁·청소', 'pantry:bath': '📦 팬트리 욕실·생활',
      'pantry:food': '📦 팬트리 비상식량·음료', 'pantry:pet': '📦 팬트리 반려동물', 'pantry:etc': '📦 팬트리 공구·기타',
      med: '💊 약·영양제', gamja: '🐱 반려동물', home: '🏠 우리집·계약', subs: '🔁 구독·고정비',
      asset: '💼 자산·주식', events: '🎁 경조사·모임', car: '🚗 차량'
    };
    function tabResultLabel(res) { return TAB_RESULT_LABELS[res] || res; }
    actList.forEach(function (action) {
      if (!action) return;
      var kind = action.kind;
      if (!NON_TX_TAB_RESULT[kind]) return;
      var d1 = action.data || {};
      var isPetVac = (kind === 'pet_log' && (d1.logType === 'vaccine' || (!d1.logType && /접종|백신|광견병|종합백신|심장사상충/.test(String(d1.title || '')))));
      var kw = '';
      if (kind === 'pet_log') kw = String((isPetVac && d1.vaccine) ? d1.vaccine : (d1.vaccine || d1.title || '')).trim();
      else kw = String(d1.name || d1.model || d1.title || action.title || '').trim();
      if (!kw || kw.length < 2 || kw.length > 40) return;
      var res = '';
      try { res = String(NON_TX_TAB_RESULT[kind](d1) || '').trim(); } catch (e) { res = ''; }
      if (!res) return;
      if (res.indexOf('fridge:') === 0) {
        var zz = res.slice(7);
        if (['fridge', 'freezer', 'pantry', 'storage'].indexOf(zz) < 0) res = 'fridge:fridge';
      }
      if (res.indexOf('pantry:') === 0) {
        var pc = res.slice(7);
        if (['kitchen', 'laundry', 'bath', 'food', 'pet', 'etc'].indexOf(pc) < 0) res = 'pantry:food';
      }
      if (hasUserRuleFor('tab', kw) && !isPetVac) return;   // 사용자가 직접 지정한 우선 규칙은 보존
      var extra = {};
      if (isPetVac) {
        extra.cycleMonths = Math.max(1, Math.round(Number(d1.cycleMonths) || 0) || petCycleDefaultAI(kw));
        extra.petKind = 'vaccine';
      }
      var cycleTxt = isPetVac ? (' · ' + extra.cycleMonths + '개월마다 접종') : '';
      add({
        slug: '분류_tab_' + sanitizeSlug(kw),
        title: '"' + kw.slice(0, 24) + '" → ' + tabResultLabel(res) + cycleTxt + ' (AI 자동 학습)',
        value: '"' + kw + '"은(는) ' + tabResultLabel(res) + '로 정리한다.' + (isPetVac ? (' ' + extra.cycleMonths + '개월마다 다시 접종하는 항목이라 접종일·다음 접종일을 함께 기록한다.') : '') + ' (AI 정밀 분석 결과를 사용자가 확인·저장함)',
        source: 'ai', field: 'tab', keyword: kw, result: res,
        cycleMonths: extra.cycleMonths || 0, petKind: extra.petKind || ''
      });
    });
    actList.forEach(function (action) {
      var d = action.data || {};
      var od = action._originData || {};
      var entity = String(od.name || d.name || od.title || d.title || od.walletName || d.walletName || action.title || '').trim();
      if (!entity || entity.length < 2) return;
      if (action._originTab !== action.tab || action._originKind !== action.kind) {
        add({
          slug: '이동_' + sanitizeSlug(entity),
          title: '"' + entity.slice(0, 24) + '" → ' + (TAB_LABELS[action.tab] || action.tab),
          value: '"' + entity + '"은(는) ' + (TAB_LABELS[action.tab] || action.tab) + ' 탭의 ' + (KIND_LABELS[action.kind] || action.kind) + ' 항목으로 정리한다.',
          source: 'edit'
        });
      }
      Object.keys(LEARNABLE_FIELDS).forEach(function (field) {
        // 🏪 가게 상호(entity)를 키로 결제자(who)·결제수단(method)·고정비(fixed)를 고정 학습하지 않는다 (상호는 카테고리·탭 등만)
        if (field === 'who' || field === 'method' || field === 'fixed') return;
        // 🛒 종합 쇼핑몰·결제대행은 카테고리도 상호명으로 고정 학습하지 않는다
        if (field === 'category' && isMultiPurposeMerchant(entity)) return;
        if (!(field in od) && !(field in d)) return;
        var ov = od[field], nv = d[field];
        var os = typeof ov === 'boolean' ? (ov ? '1' : '0') : String(ov == null ? '' : ov);
        var ns = typeof nv === 'boolean' ? (nv ? '1' : '0') : String(nv == null ? '' : nv);
        if (os === ns || !ns) return;
        if (field === 'who' && !nv) return;
        add({
          slug: '분류_' + field + '_' + sanitizeSlug(entity),
          title: '"' + entity.slice(0, 24) + '" ' + LEARNABLE_FIELDS[field] + ' → ' + displayVal(field, nv),
          value: '"' + entity + '"의 ' + LEARNABLE_FIELDS[field] + '은(는) 항상 "' + displayVal(field, nv) + '"로 정리한다. (이전 AI 추천 "' + displayVal(field, ov) + '"를 사용자가 수정함)',
          source: 'edit', field: field, keyword: entity, result: displayVal(field, nv)
        });
      });
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }

  function persistRules(rules) {
    var saved = [];
    (rules || []).forEach(function (r) {
      var slug = sanitizeSlug(r.slug || r.title || r.value);
      var value = String(r.value || '').trim().slice(0, 300);
      if (!slug || !value) return;
      var obj = {
        slug: slug,
        title: String(r.title || slug).trim().slice(0, 80) || slug,
        value: value,
        source: r.source || 'ai',
        updatedAt: new Date().toISOString()
      };
      if (r.field) obj.field = String(r.field);
      if (r.keyword) obj.keyword = String(r.keyword).slice(0, 60);
      if (r.result) obj.result = String(r.result).slice(0, 60);
      if (r.cycleMonths) obj.cycleMonths = Math.max(1, Math.round(Number(r.cycleMonths) || 0));
      if (r.petKind) obj.petKind = String(r.petKind);
      LS.setItem(RULE_PREFIX + slug, JSON.stringify(obj));
      saved.push(obj);
      // 🤝 선택 동의 시에만: 단일 업종 가게명 → 카테고리 짝을 익명 공유 (함수 내부에서 동의·필터 검사)
      try {
        if (obj.field === 'category' && obj.keyword && obj.result && window.WooriCommunityDict && typeof window.WooriCommunityDict.contribute === 'function') {
          // 🔒 반려동물·가족 고유명사가 섞인 말은 내 기기 규칙에만 저장하고 공동 사전에는 절대 올리지 않는다
          if (window.WooriCommunityDict.isPrivateKeyword && window.WooriCommunityDict.isPrivateKeyword(obj.keyword)) return;
          // 👎 사용자가 공동 사전 추천과 다른 카테고리로 고쳤으면 그 추천을 내린다 (오염 방어)
          try {
            var cdPrev = window.WooriCommunityDict.lookup(obj.keyword);
            if (cdPrev && cdPrev !== obj.result && typeof window.WooriCommunityDict.downvote === 'function') window.WooriCommunityDict.downvote(obj.keyword, cdPrev);
          } catch (eDn) {}
          window.WooriCommunityDict.contribute(obj.keyword, obj.result);
        }
      } catch (eCd) {}
    });
    return saved;
  }

  /* ------------------------------------------------------------------
   * 5. 실제 저장 (12개 탭 데이터 형식에 맞춰)
   * ------------------------------------------------------------------ */
  function readJsonKey(k) { try { return JSON.parse(LS.getItem(k) || 'null'); } catch (e) { return null; } }

  function findFridgeItem(name, zone) {
    var norm = normalizeName(name);
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || (k.indexOf('custom_') !== 0 && k.indexOf('item_') !== 0)) continue;
      var o = readJsonKey(k);
      if (!o || o.status === 'consumed') continue;
      if (normalizeName(o.name) !== norm) continue;
      if (zone && o.zone && o.zone !== zone) continue;
      return { key: k, obj: o };
    }
    return null;
  }
  function upsertFridge(d, suffix) {
    var name = String(d.name || '').trim();
    if (!name) throw new Error('냉장고 품목 이름이 비어 있어요.');
    var fz = window.WooriFridgeZones;
    var loc = (d.loc && fz && typeof fz.isSlot === 'function' && fz.isSlot(d.loc)) ? String(d.loc) : '';
    var zone;
    if (loc && fz && typeof fz.kindOf === 'function') zone = fz.kindOf(loc);
    else zone = ['fridge', 'freezer', 'pantry', 'storage'].indexOf(d.zone) >= 0 ? d.zone : 'fridge';
    // 🗺️ 사용자 맞춤 3D 냉장고 맵(칸 이름·김치/냉장/냉동 모드) 자동 구역 매칭
    if (!loc && fz && typeof fz.matchSlot === 'function') {
      try {
        var matched = fz.matchSlot(name, zone);
        if (matched && matched.slot && fz.isSlot(matched.slot)) { loc = matched.slot; if (matched.zone) zone = matched.zone; }
      } catch (eMs) {}
    }
    if (!loc && fz && typeof fz.defaultLocForZone === 'function') loc = fz.defaultLocForZone(zone);
    var noExpKind = (loc === 'room_temp' || zone === 'storage') ? 'no_exp' : 'check';
    var qtyMode = String(d.qtyMode || 'add');
    var qty = Math.max(1, Math.floor(Number(d.qty) || 1));
    var expiry = /^\d{4}-\d{2}-\d{2}$/.test(String(d.expiry || '')) ? String(d.expiry) : '';
    // 모드 칸(김치/냉장/냉동) 기본 유통기한 기준 연동 — 소비기한이 비어 있으면 모드 기준으로 자동 설정
    if (!expiry && fz && typeof fz.defaultExpiryForSlot === 'function' && fz.isModeSlot && fz.isModeSlot(loc)) {
      try { var autoExp = fz.defaultExpiryForSlot(loc, ''); if (autoExp) expiry = autoExp; } catch (eEx) {}
    }
    var price = d.price == null || d.price === '' ? 0 : Math.max(0, Math.round(Number(d.price) || 0));
    var note = String(d.note || '').trim().slice(0, 200);
    var existingKey = String(d._existingKey || '');
    var existingMode = String(d._existingMode || 'update');
    var found = null;
    if (existingKey) {
      var exObjF = readJsonKey(existingKey);
      if (exObjF && exObjF.status !== 'consumed' && exObjF.status !== 'discarded') found = { key: existingKey, obj: exObjF };
    }
    if (!found && !d._forceNew) found = findFridgeItem(name, zone);
    if (found) {
      var o = found.obj;
      var isTarget = !!existingKey;   // 📦 기존 기록 매칭 1탭('기존 항목에 기한·정보만 추가' · '개봉 처리') — 빈 칸만 채운다
      if (!isTarget || !o.name) o.name = name;
      if (!isTarget || !o.zone) o.zone = zone;
      if (loc && (!isTarget || !o.loc)) o.loc = loc;
      // 📦 먹었어(차감) vs 남았어(개수 맞춤) — qtyMode: 'consume' | 'set' | 'add'(기본)
      if (!isTarget || (existingMode !== 'update' && existingMode !== 'open')) {
        if (qtyMode === 'set') {
          var setQ = Math.max(0, Math.floor(Number(d.qty) || 0));
          o.qty = setQ;
          if (setQ <= 0) { o.status = 'consumed'; o.consumedYm = todayIsoLocal().slice(0, 7); o.consumedAt = Date.now(); }
          else { o.status = 'active'; delete o.consumedYm; delete o.consumedAt; }
        } else if (qtyMode === 'consume') {
          var curQ = Math.max(0, Number(o.qty) || 0);
          var nxQ = curQ - qty;
          if (nxQ <= 0) { o.qty = 0; o.status = 'consumed'; o.consumedYm = todayIsoLocal().slice(0, 7); o.consumedAt = Date.now(); }
          else o.qty = nxQ;
        } else {
          o.qty = (Number(o.qty) || 1) + qty;
        }
      }
      if (expiry) {
        var oldEst = !!(o.expiryEstimated || /권장\s*소비기한|자동\s*추정/.test(String(o.note || '')));
        if (!o.expiry || oldEst || (isTarget && !d.expiryEstimated && o.expiry !== expiry)) {
          o.expiry = expiry;
          if (d.expiryEstimated) o.expiryEstimated = true;
          else delete o.expiryEstimated;
          if (!d.expiryEstimated && o.note) {
            o.note = String(o.note)
              .replace(/\s*·?\s*권장\s*소비기한\s*(?:\([^)]*\))?/g, '')
              .replace(/\s*·?\s*자동\s*추정\s*기한[^\s·]*/g, '')
              .replace(/^\s*·\s*|\s*·\s*$/g, '')
              .replace(/\s*·\s*·\s*/g, ' · ')
              .trim();
          }
        } else if (!isTarget) {
          o.expiry = o.expiry < expiry ? o.expiry : expiry;
        }
      }
      o.kind = o.expiry ? 'exact' : (o.kind || noExpKind);
      if (price > 0 && !Number(o.price || 0)) o.price = price;
      if (note) { if (!o.note) o.note = note; else if (isTarget && String(o.note).indexOf(note) < 0) o.note = (String(o.note).trim() + ' · ' + note).slice(0, 200); }
      if (isTarget && existingMode === 'open') {
        var od = /^\d{4}-\d{2}-\d{2}$/.test(String(d._openDate || '')) ? String(d._openDate) : todayIsoLocal();
        o.openedAt = od;
        var otag = '개봉 ' + od;
        if (String(o.note || '').indexOf(otag) < 0) o.note = (String(o.note || '').trim() ? String(o.note).trim() + ' · ' : '') + otag;
      }
      if (d.txId && !o.txId) o.txId = String(d.txId);
      if (d.barcode && !o.barcode) o.barcode = String(d.barcode);
      if (!o.photo && d.photo && /^data:image\//.test(String(d.photo))) { o.photo = String(d.photo); o.photoShow = 'photo'; }
      if (o.status !== 'consumed') o.status = 'active';
      // 🕒 v2.0.10 (#24) — 오늘 저장한 재고인지 알 수 있게 마지막 반영 시각을 남긴다 (나중에 온 영수증 중복 재고 차단)
      o.lastAt = Date.now();
      LS.setItem(found.key, JSON.stringify(o));
      return 'update';
    }
    if (qtyMode === 'consume') return 'skip';
    var id = 'f' + base36() + '_' + suffix;
    var item = {
      id: id, name: name, qty: (qtyMode === 'set' ? Math.max(0, Math.floor(Number(d.qty) || 0)) : qty), zone: zone, expiry: expiry,
      kind: expiry ? 'exact' : noExpKind,
      note: note, status: 'active', addedAt: Date.now()
    };
    if (loc) item.loc = loc;
    if (price > 0) item.price = price;
    if (d.txId) item.txId = String(d.txId);
    if (d.barcode) item.barcode = String(d.barcode);
    if (d.photo && /^data:image\//.test(String(d.photo))) { item.photo = String(d.photo); item.photoShow = d.photoShow === 'icon' ? 'icon' : 'photo'; }
    LS.setItem('custom_' + id, JSON.stringify(item));
    return 'insert';
  }

  function findPantryItem(name) {
    var norm = normalizeName(name);
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || k.indexOf('pantry_item_') !== 0) continue;
      var o = readJsonKey(k);
      if (!o || o.deleted || o.deleted === true) continue;
      if (normalizeName(o.name) === norm) return { key: k, obj: o };
    }
    return null;
  }
  function upsertPantry(d, suffix) {
    var name = String(d.name || '').trim();
    if (!name) throw new Error('팬트리 품목 이름이 비어 있어요.');
    var cat = ['kitchen', 'laundry', 'bath', 'food', 'pet', 'etc'].indexOf(d.cat) >= 0 ? d.cat : 'etc';
    var qtyModeP = String(d.qtyMode || 'add');
    var qty = Math.max(1, Math.floor(Number(d.qty) || 1));
    var minQty = Math.max(0, Math.floor(Number(d.minQty == null ? 1 : d.minQty) || 0));
    var loc = String(d.loc || '').trim().slice(0, 100);
    var note = String(d.note || '').trim().slice(0, 200);
    var existingKeyP = String(d._existingKey || '');
    var existingModeP = String(d._existingMode || 'update');
    var found = null;
    if (existingKeyP) { var exObjP = readJsonKey(existingKeyP); if (exObjP && !exObjP.deleted) found = { key: existingKeyP, obj: exObjP }; }
    if (!found && !d._forceNew) found = findPantryItem(name);
    if (found) {
      var o = found.obj;
      var isTargetP = !!existingKeyP;
      if (!isTargetP || !o.name) o.name = name;
      if (!isTargetP || !o.cat) o.cat = cat;
      if (!isTargetP || (existingModeP !== 'update' && existingModeP !== 'open')) {
        if (qtyModeP === 'set') o.qty = Math.max(0, Math.floor(Number(d.qty) || 0));
        else if (qtyModeP === 'consume') o.qty = Math.max(0, (Number(o.qty) || 0) - qty);
        else o.qty = Math.max(0, Number(o.qty) || 0) + qty;
      }
      if (!Number(o.minQty || 0) && minQty) o.minQty = minQty;
      if (loc && !o.loc) o.loc = loc;
      if (note) { if (!o.note) o.note = note; else if (isTargetP && String(o.note).indexOf(note) < 0) o.note = (String(o.note).trim() + ' · ' + note).slice(0, 200); }
      if (isTargetP && existingModeP === 'open') {
        var odP = /^\d{4}-\d{2}-\d{2}$/.test(String(d._openDate || '')) ? String(d._openDate) : todayIsoLocal();
        o.openedAt = odP;
        if (String(o.note || '').indexOf('개봉 ' + odP) < 0) o.note = (String(o.note || '').trim() ? String(o.note).trim() + ' · ' : '') + '개봉 ' + odP;
      }
      if (d.txId && !o.txId) o.txId = String(d.txId);
      o.updatedAt = todayIsoLocal();
      o.lastAt = Date.now();
      LS.setItem(found.key, JSON.stringify(o));
      return 'update';
    }
    if (qtyModeP === 'consume') return 'skip';
    var id = 'p' + base36() + '_' + suffix;
    var pItem = { id: id, name: name, cat: cat, qty: (qtyModeP === 'set' ? Math.max(0, Math.floor(Number(d.qty) || 0)) : qty), minQty: minQty, loc: loc, note: note, updatedAt: todayIsoLocal(), addedAt: Date.now() };
    if (d.txId) pItem.txId = String(d.txId);
    LS.setItem('pantry_item_' + id, JSON.stringify(pItem));
    return 'insert';
  }

  function findMedItem(name, owner) {
    var norm = normalizeName(name);
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || k.indexOf('med_item_') !== 0) continue;
      var o = readJsonKey(k);
      if (!o || !o.name) continue;
      if (normalizeName(o.name) === norm && normalizeName(o.owner) === normalizeName(owner)) return { key: k, obj: o };
    }
    return null;
  }
  function upsertMed(d, suffix) {
    var name = String(d.name || '').trim();
    if (!name) throw new Error('약·영양제 이름이 비어 있어요.');
    var owner = String(d.owner || '').trim() || medOwners()[0] || people()[0];
    var times = String(d.times || '').trim().slice(0, 100);
    var note = String(d.note || '').trim().slice(0, 200);
    var existingKeyM = String(d._existingKey || '');
    var existingModeM = String(d._existingMode || 'update');
    var found = null;
    if (existingKeyM) { var exObjM = readJsonKey(existingKeyM); if (exObjM && exObjM.name) found = { key: existingKeyM, obj: exObjM }; }
    if (!found && !d._forceNew) found = findMedItem(name, owner);
    if (found) {
      var o = found.obj;
      var isTargetM = !!existingKeyM;
      if (!isTargetM) { if (times) o.times = times; if (note && !o.note) o.note = note; }
      else {
        if (times && !o.times) o.times = times;
        if (note) { if (!o.note) o.note = note; else if (String(o.note).indexOf(note) < 0) o.note = (String(o.note).trim() + ' · ' + note).slice(0, 200); }
        if (existingModeM === 'open') {
          var odM = /^\d{4}-\d{2}-\d{2}$/.test(String(d._openDate || '')) ? String(d._openDate) : todayIsoLocal();
          o.openedAt = odM;
          if (String(o.note || '').indexOf('개봉 ' + odM) < 0) o.note = (String(o.note || '').trim() ? String(o.note).trim() + ' · ' : '') + '개봉 ' + odM;
        }
      }
      LS.setItem(found.key, JSON.stringify(o));
      return 'update';
    }
    var id = 'med_item_' + base36() + '_' + suffix;
    LS.setItem(id, JSON.stringify({ id: id, name: name, owner: owner, times: times, note: note, photo: '', ts: Date.now(), addedAt: Date.now() }));
    return 'insert';
  }

  function allWallets() {
    var arr = [];
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || k.indexOf('pay_wallet_') !== 0) continue;
      var w = readJsonKey(k);
      if (w && w.name) arr.push({ key: k, obj: w });
    }
    return arr;
  }
  function findWallet(name, owner) {
    var norm = normalizeName(name);
    var matches = allWallets().filter(function (w) { return normalizeName(w.obj.name) === norm; });
    if (!matches.length) return null;
    var own = String(owner || '').trim();
    if (own) {
      var exact = matches.find(function (w) { return String(w.obj.owner || '공동') === own; });
      if (exact) return exact;
      if (own === '공동') {
        var shared = matches.find(function (w) { return !w.obj.owner || w.obj.owner === '공동'; });
        if (shared) return shared;
      }
    }
    return matches.length === 1 ? matches[0] : (matches.find(function (w) { return w.obj.owner === own; }) || matches[0]);
  }
  function upsertWalletTopup(d, suffix) {
    var name = String(d.walletName || '').trim();
    var amount = Math.max(0, Math.round(Number(d.amount) || 0));
    if (!name) throw new Error('충전할 페이명이 비어 있어요.');
    if (amount <= 0) throw new Error('페이 충전 금액이 0원이에요.');
    var owner = String(d.owner || '공동').trim() || '공동';
    var discountPct = Math.max(0, Math.min(100, Number(d.discountPct) || 0));
    var cash = d.cashAmt == null || d.cashAmt === '' ? Math.round(amount * (1 - discountPct / 100)) : Math.max(0, Math.round(Number(d.cashAmt) || 0));
    var found = findWallet(name, owner);
    var wallet;
    if (found) {
      wallet = found.obj;
      wallet.balance = (Number(wallet.balance) || 0) + amount;
      if (!wallet.owner && owner) wallet.owner = owner;
      LS.setItem(found.key, JSON.stringify(wallet));
    } else {
      var id = 'pay_wallet_' + base36() + '_' + suffix;
      wallet = {
        id: id, name: name, owner: owner, balance: amount,
        defaultTopup: amount, discountPct: discountPct, note: 'AI 자동 생성'
      };
      LS.setItem(id, JSON.stringify(wallet));
    }
    if (d.recordTx !== false && cash > 0) {
      var txDate = /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || '')) ? String(d.date) : todayIsoLocal();
      var txId = 'tx_pw_' + base36() + '_' + suffix;
      var tx = {
        id: txId, type: '지출', fixed: false, date: txDate, category: '생활·마트', method: '계좌이체',
        title: wallet.name + ' 충전', amount: cash, who: owner, note: '페이 +' + amount.toLocaleString('ko-KR') + '원' + (discountPct > 0 ? ' (' + discountPct + '% 선할인)' : '')
      };
      LS.setItem(txId, JSON.stringify(tx));
    }
    return found ? 'update' : 'insert';
  }
  function useWallet(d) {
    var name = String(d.walletName || '').trim();
    var amount = Math.max(0, Math.round(Number(d.amount) || 0));
    if (!name) throw new Error('차감할 페이 이름이 없어요.');
    if (amount <= 0) throw new Error('페이 차감 금액이 0원이에요.');
    var found = findWallet(name, d.owner);
    if (!found) {
      var names = readWallets().map(function (w) { return w.name; });
      throw new Error('충전페이 "' + name + '"을(를) 찾지 못했어요.' + (names.length ? ' 등록된 페이: ' + names.join(', ') : ' 먼저 가계부의 충전 페이를 등록해 주세요.'));
    }
    var wallet = found.obj;
    wallet.balance = Math.max(0, (Number(wallet.balance) || 0) - amount);
    LS.setItem(found.key, JSON.stringify(wallet));
    return 'update';
  }

  function saveTxAction(d, suffix) {
    var date = /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || '')) ? String(d.date) : '';
    var title = String(d.title || '').trim();
    var amount = Math.round(Number(d.amount) || 0);
    if (!date) throw new Error('가계부 날짜를 YYYY-MM-DD 형식으로 넣어 주세요.');
    if (!title) throw new Error('가계부 사용처/내용이 비어 있어요.');
    if (!(amount > 0)) throw new Error('가계부 금액을 1원 이상으로 넣어 주세요.');
    var id = 'tx_' + date.replace(/-/g, '') + '_' + base36() + '_' + suffix;
    var isTransfer = d.type === '이체';
    var txWho = String(d.who || '').trim() || people()[0];
    var obj = {
      id: id,
      type: isTransfer ? '이체' : (['지출', '수입', '저축·투자'].indexOf(d.type) >= 0 ? d.type : '지출'),
      fixed: isTransfer ? false : !!d.fixed,
      date: date,
      category: isTransfer ? '이체' : (String(d.category || '기타').trim() || '기타'),
      method: isTransfer ? (String(d.method || '').trim() || '계좌이체') : (String(d.method || '기타').trim() || '기타'),
      title: title,
      amount: amount,
      who: txWho,
      note: String(d.note || '').trim().slice(0, 300)
    };
    // 🏷️ #태그 — AI가 준 tags + 메모·제목 글 안의 #태그를 모두 모아 저장
    try {
      if (window.WooriTxUtil && typeof window.WooriTxUtil.mergeTags === 'function') {
        var txTags = window.WooriTxUtil.mergeTags(d.tags || [], window.WooriTxUtil.extractTags(obj.note), window.WooriTxUtil.extractTags(title));
        if (txTags.length) obj.tags = txTags;
      }
    } catch (eTag) {}
    if (isTransfer) {
      var dir = String(d.transferDirection || '').trim() || '내 통장 이동';
      var dm = /^(.+?)\s*(?:→|->)\s*(.+)$/.exec(dir);
      if (dm && dm[1].trim()) obj.who = dm[1].trim();
      obj.transferMeta = {
        direction: dir,
        fromRef: '', toRef: '',
        fromLabel: String(d.fromAccount || '').trim(),
        toLabel: String(d.toAccount || '').trim(),
        amount: amount,
        balanceApplied: false, applied: [], appliedAt: ''
      };
    }
    // 🔁 할부 — 이번 달부터 N개월(1~120) 동안 매달 분할 금액으로 자동 분할 등록 (일시불·1개월은 그대로 1건)
    var instMonths = (!isTransfer && obj.type === '지출') ? Math.max(1, Math.min(120, Math.round(Number(d.installmentMonths) || 1))) : 1;
    if (instMonths >= 2 && window.WooriTxUtil && typeof window.WooriTxUtil.buildInstallmentEntries === 'function') {
      obj.installmentMonths = instMonths;
      obj.instFree = !!d.instFree;
      if (Number(d.instRate) > 0) obj.instRate = Number(d.instRate);
      try {
        var entries = window.WooriTxUtil.buildInstallmentEntries(obj, instMonths);
        window.WooriTxUtil.saveEntries(entries);
        try { if (typeof window.WooriTxUtil.markLastSaved === 'function') window.WooriTxUtil.markLastSaved(entries[0]); } catch (eMk0) {}
        return entries[0];
      } catch (eInst) {}
    }
    // 🔁 이체 목적 자동 분류 (AI가 만든 이체도 코인/증권·ISA/연금저축·IRP 키워드·별칭으로 분류해 자산·연말정산에 연동)
    if (obj.type === '이체' && window.WooriNotificationLedger && typeof window.WooriNotificationLedger.classifyTransferPurpose === 'function') {
      try {
        var aiTxt = title + ' ' + obj.note + ' ' + (obj.transferMeta ? (obj.transferMeta.fromLabel + ' ' + obj.transferMeta.toLabel + ' ' + obj.transferMeta.direction) : '');
        var aiTcp = window.WooriNotificationLedger.classifyTransferPurpose(aiTxt, '');
        if (aiTcp) {
          obj.transferPurpose = aiTcp.purpose; obj.transferTarget = aiTcp.target || '';
          obj.category = (aiTcp.purpose === 'pension' || aiTcp.purpose === 'irp') ? '연금 납입' : '계좌이동/투자';
        }
      } catch (eAiTp) {}
    }
    LS.setItem(id, JSON.stringify(obj));
    try { if (window.WooriTxUtil && typeof window.WooriTxUtil.markLastSaved === 'function') window.WooriTxUtil.markLastSaved(obj); } catch (eMk) {}
    try { if (window.WooriInterest) { if (obj.type === '이체' && typeof window.WooriInterest.applyTransferTx === 'function') window.WooriInterest.applyTransferTx(obj); if (obj.type === '수입' && typeof window.WooriInterest.reconcileActual === 'function') window.WooriInterest.reconcileActual(obj); } } catch (eInt) {}
    if (obj.type === '이체' && obj.transferPurpose && window.WooriNotificationLedger && typeof window.WooriNotificationLedger.applyTransferDestination === 'function') {
      try { var aiDest = window.WooriNotificationLedger.applyTransferDestination(obj); if (aiDest) { obj.transferApplied = { kind: aiDest.kind, name: aiDest.name, balance: aiDest.balance }; LS.setItem(id, JSON.stringify(obj)); } } catch (eAiD) {}
    }
    return obj;
  }

  function saveInsurance(d, suffix) {
    if (!String(d.name || '').trim()) throw new Error('보험 상품명이 비어 있어요.');
    var existing = null;
    // 📦 기존 기록 매칭 1탭('기존 항목에 기한·정보만 추가') — 기존 보험은 살리고 빈 칸(만기·갱신일·메모·담보)만 채운다
    if (d._existingKey) {
      var exIns = readJsonKey(d._existingKey);
      if (exIns && !exIns.deleted) {
        ['owner', 'company', 'policyNo', 'payInfo', 'startDate', 'endDate', 'renewDate', 'summary'].forEach(function (f) {
          var v = String(d[f] == null ? '' : d[f]).trim();
          if (v && !String(exIns[f] || '').trim()) exIns[f] = v;
        });
        if (Number(d.premium) > 0 && !Number(exIns.premium || 0)) exIns.premium = Math.max(0, Math.round(Number(d.premium) || 0));
        if (d.cycle === '연납' && !exIns.cycle) exIns.cycle = '연납';
        if (Array.isArray(d.coverages) && d.coverages.length && !(Array.isArray(exIns.coverages) && exIns.coverages.length)) exIns.coverages = d.coverages.map(function (x) { return String(x).trim(); }).filter(Boolean);
        if (String(d.note || '').trim() && !String(exIns.note || '').trim()) exIns.note = String(d.note).trim();
        if (!exIns.status) exIns.status = '유지중';
        LS.setItem(d._existingKey, JSON.stringify(exIns));
        return exIns;
      }
    }
    if (!d._forceNew) {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf('ins_') !== 0) continue;
        var o = readJsonKey(k);
        if (!o || o.deleted) continue;
        if (d.policyNo && String(o.policyNo || '') === String(d.policyNo)) { existing = { key: k, obj: o }; break; }
        if (!d.policyNo && normalizeName(o.name) === normalizeName(d.name) && normalizeName(o.owner) === normalizeName(d.owner)) { existing = { key: k, obj: o }; break; }
      }
    }
    var id = existing ? (existing.obj.id || existing.key) : ('ins_' + base36() + '_' + suffix);
    var next = {
      id: id,
      owner: String(d.owner || '공동').trim() || '공동',
      company: String(d.company || '').trim(),
      name: String(d.name || '').trim(),
      policyNo: String(d.policyNo || '').trim(),
      premium: Math.max(0, Math.round(Number(d.premium) || 0)),
      cycle: d.cycle === '연납' ? '연납' : '월납',
      payInfo: String(d.payInfo || '').trim(),
      startDate: String(d.startDate || '').trim(),
      endDate: String(d.endDate || '').trim(),
      renewDate: String(d.renewDate || '').trim(),
      status: '유지중',
      summary: String(d.summary || '').trim(),
      coverages: Array.isArray(d.coverages) ? d.coverages.map(function (x) { return String(x).trim(); }).filter(Boolean) : [],
      note: String(d.note || '').trim()
    };
    LS.setItem(existing ? existing.key : id, JSON.stringify(next));
    return next;
  }

  function saveCarInfo(d) {
    var k = 'car_info';
    var cur = readJsonKey(k);
    if (!cur || typeof cur !== 'object') cur = { model: '', odo: 0, insExp: '', inspExp: '' };
    if (d.model) cur.model = String(d.model).trim();
    if ('odo' in d && Number(d.odo) > 0) cur.odo = Math.max(0, Math.round(Number(d.odo) || 0));
    if ('insExp' in d) cur.insExp = String(d.insExp || '').trim();
    if ('inspExp' in d) cur.inspExp = String(d.inspExp || '').trim();
    // 🗣️ 정비·주유일 vs 다음 교체/점검 예정일 (구어체·정비 명세서 0원 파싱)
    if (d.serviceItem) cur.serviceItem = String(d.serviceItem).trim().slice(0, 40);
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(d.lastService || ''))) cur.lastService = String(d.lastService);
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(d.nextService || ''))) cur.nextService = String(d.nextService);
    LS.setItem(k, JSON.stringify(cur));
  }

  // 🐱 애완동물 탭의 🩺 체중·병원·접종 기록(glog_*)에 저장한다.
  //    · 예방접종이면 💉 예방접종 수첩(gvac_*)에도 다음 접종일과 함께 저장
  //    · 몸무게면 ⚖️ 몸무게 변화(gweight_*)에도 저장
  function savePetLog(d, suffix) {
    var date = /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || '')) ? String(d.date) : '';
    var title = String(d.title || '').trim();
    if (!date) throw new Error('반려동물 기록 날짜를 YYYY-MM-DD 형식으로 넣어 주세요.');
    if (!title) throw new Error('반려동물 기록 제목이 비어 있어요.');
    var sfx = (suffix == null ? '0' : suffix);
    var id = 'glog_' + base36() + '_' + sfx;
    var obj = { id: id, date: date, title: title, note: String(d.note || '').trim().slice(0, 300) };
    LS.setItem(id, JSON.stringify(obj));
    var logType = String(d.logType || '');
    var vaccine = String(d.vaccine || '').trim();
    if (logType === 'vaccine' || (!logType && /접종|백신|광견병|종합백신|심장사상충|켄넬코프/.test(title))) {
      var cyc = Math.max(1, Math.round(Number(d.cycleMonths) || 0) || petCycleDefaultAI(vaccine || title));
      var nxt = /^\d{4}-\d{2}-\d{2}$/.test(String(d.nextDate || '')) ? String(d.nextDate) : addMonthsIsoLocal(date, cyc);
      var vid = 'gvac_' + base36() + '_' + sfx;
      LS.setItem(vid, JSON.stringify({
        id: vid, name: vaccine || title.replace(/\s*(예방)?접종(일|완료)?/g, '').trim() || title,
        dose: String(d.dose || '1차').trim() || '1차', date: date, cycleMonths: cyc, nextDate: nxt,
        hospital: '', note: obj.note
      }));
    }
    var wkg = Number(d.weightKg);
    if (!(wkg > 0)) {
      var wm = /(\d+(?:\.\d+)?)\s*(?:kg|킬로)/i.exec(title + ' ' + obj.note);
      if (wm && (logType === 'weight' || /체중/.test(title))) wkg = Number(wm[1]);
    }
    if (wkg > 0) {
      var wid = 'gweight_' + base36() + '_' + sfx;
      LS.setItem(wid, JSON.stringify({ id: wid, date: date, kg: Math.round(wkg * 100) / 100, note: obj.note }));
    }
    return obj;
  }

  // 🏠 집 계약서 → home_lease (우리집·계약 탭 히어로·임대차계약 핵심 정보 카드)
  function formatKrw(n) { return Math.round(Number(n) || 0).toLocaleString('ko-KR'); }
  function saveHomeContract(d) {
    var name = String(d.name || '').trim();
    var address = String(d.address || '').trim();
    var contractType = String(d.contractType || '').trim() || '전세';
    var deposit = Math.max(0, Math.round(Number(d.deposit) || 0));
    var monthlyRent = Math.max(0, Math.round(Number(d.monthlyRent) || 0));
    var maintenance = d.maintenance == null || d.maintenance === '' ? 0 : Math.max(0, Math.round(Number(d.maintenance) || 0));
    var startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(d.startDate || '')) ? String(d.startDate) : '';
    var endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(d.endDate || '')) ? String(d.endDate) : '';
    if (!address && !name && !(deposit > 0)) throw new Error('집 계약서에서 주소·단지나 보증금을 확인하지 못했어요.');
    var ins = String(d.depositInsurance || '').trim();
    var landlord = String(d.landlord || '').trim();
    var note = String(d.note || '').trim().slice(0, 300);
    var rows = [];
    rows.push({ t: '계약 유형', d: contractType });
    if (address) rows.push({ t: '주소', d: address });
    if (name) rows.push({ t: '단지 · 건물', d: name });
    if (startDate || endDate) rows.push({ t: '계약 기간', d: [startDate || '?', endDate || '?'].join(' ~ ') });
    rows.push({ t: '보증금', d: formatKrw(deposit) + '원' });
    rows.push({ t: '월 임대료', d: monthlyRent > 0 ? (formatKrw(monthlyRent) + '원') : '없음' });
    if (maintenance > 0) rows.push({ t: '관리비', d: formatKrw(maintenance) + '원' });
    if (ins) rows.push({ t: '보증보험', d: ins });
    if (landlord) rows.push({ t: '임대인 · 입금 계좌', d: landlord });
    if (note) rows.push({ t: '메모', d: note });
    var lease = {
      title: '🏠 ' + (name || address || '우리집 계약'),
      sub: [contractType, address || name].filter(Boolean).join(' · '),
      depositLabel: '보증금',
      deposit: formatKrw(deposit),
      depositUnit: '원',
      pills: [
        { k: '월 임대료', v: monthlyRent > 0 ? (formatKrw(monthlyRent) + '원') : (contractType === '전세' ? '전세 (월세 없음)' : '—') },
        { k: '계약 만기', v: endDate || '—' }
      ],
      meta: [contractType, (startDate && endDate) ? (startDate + ' ~ ' + endDate) : ''].filter(Boolean).join(' · '),
      rows: rows,
      endDate: endDate,
      contractType: contractType, name: name, address: address,
      depositAmount: deposit, monthlyRent: monthlyRent, maintenance: maintenance,
      startDate: startDate, depositInsurance: ins, landlord: landlord, note: note,
      updatedAt: todayIsoLocal()
    };
    LS.setItem('home_lease', JSON.stringify(lease));
    return 'update';
  }

  // 🔁 구독 · 고정비 → fplan_* (구독·고정비 탭 자동 납부 예정 항목)
  function saveSubItem(d, suffix) {
    var name = String(d.name || d.title || '').trim();
    var amount = Math.round(Number(d.amount) || 0);
    if (!name) throw new Error('구독·고정비 이름이 비어 있어요.');
    if (!(amount > 0)) throw new Error('구독·고정비 금액을 1원 이상 넣어 주세요.');
    var category = String(d.category || '구독·멤버십').trim() || '구독·멤버십';
    var payDay = String(d.payDay || d.day || '').trim().slice(0, 40);
    var note = String(d.note || '').trim().slice(0, 200);
    var title = name;
    if (category === '구독·멤버십' && !/구독|멤버십|렌탈|정수기|카드알림/.test(title)) title = title + ' 구독';
    var existing = null;
    if (d._existingKey) {
      var exSub = readJsonKey(d._existingKey);
      if (exSub && !exSub.deleted) {
        if (!String(exSub.day || '').trim() && payDay) exSub.day = payDay;
        if (!Number(exSub.amount || 0) && amount > 0) exSub.amount = amount;
        if (String(note || '').trim() && !String(exSub.note || '').trim()) exSub.note = note;
        exSub.updatedAt = todayIsoLocal();
        LS.setItem(d._existingKey, JSON.stringify(exSub));
        return 'update';
      }
    }
    if (!d._forceNew) {
      for (var i = 0; i < LS.length; i++) {
        var k = LS.key(i);
        if (!k || k.indexOf('fplan_') !== 0) continue;
        var o = readJsonKey(k);
        if (!o || o.deleted) continue;
        if (normalizeName(o.title) === normalizeName(title) || normalizeName(o.title) === normalizeName(name)) { existing = { key: k, obj: o }; break; }
      }
    }
    var id = existing ? (existing.obj.id || existing.key) : ('fplan_' + base36() + '_' + (suffix == null ? '0' : suffix));
    var next = existing ? existing.obj : { id: id };
    next.title = title;
    next.amount = amount;
    next.day = payDay;
    next.category = category;
    if (note) next.note = note;
    next.updatedAt = todayIsoLocal();
    LS.setItem(existing ? existing.key : id, JSON.stringify(next));
    return existing ? 'update' : 'insert';
  }

  // 💼 자산 스냅샷 → asset_acct_* / asset_pen_* / asset_stk_* / asset_coin_*
  function findAssetKey(prefix, pred) {
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || k.indexOf(prefix) !== 0) continue;
      var o = readJsonKey(k);
      if (o && !o.deleted && pred(o)) return { key: k, obj: o };
    }
    return null;
  }
  function saveAssetItem(d, suffix) {
    var type = String(d.assetType || 'saving');
    var name = String(d.name || d.title || '').trim();
    var balance = Math.max(0, Math.round(Number(d.balance) || 0));
    var qty = Math.max(0, Number(d.qty) || 0);
    var symbol = String(d.symbol || '').trim().toUpperCase();
    var avgPrice = d.avgPrice == null || d.avgPrice === '' ? 0 : Math.max(0, Number(d.avgPrice) || 0);
    var note = String(d.note || '').trim().slice(0, 200);
    var sfx = (suffix == null ? '0' : suffix);
    if (type === 'stock' || type === 'coin') {
      if (!name && !symbol) throw new Error((type === 'stock' ? '주식' : '코인') + ' 종목명 또는 종목코드를 넣어 주세요.');
      if (!symbol) symbol = name.toUpperCase();
      var exS = type === 'stock'
        ? findAssetKey('asset_stk_', function (o) { return String(o.symbol || '').toUpperCase() === symbol; })
        : findAssetKey('asset_coin_', function (o) { return String(o.symbol || '').toUpperCase() === symbol; });
      if (type === 'stock') {
        var idS = exS ? exS.key : ('asset_stk_' + base36() + '_' + sfx);
        var stk = exS ? exS.obj : { id: idS, group: '기본 계좌', symbol: symbol, name: name || symbol, currency: '', avgPrice: 0, manualAnnualDiv: '', addedDate: todayIsoLocal() };
        if (name) stk.name = name;
        if (qty > 0) stk.qty = qty;
        if (avgPrice > 0) stk.avgPrice = avgPrice;
        if (note) stk.note = note;
        else if (balance > 0) stk.note = '평가금액 스냅샷 ' + formatKrw(balance) + '원';
        LS.setItem(idS, JSON.stringify(stk));
        return exS ? 'update' : 'insert';
      }
      var idC = exS ? exS.key : ('asset_coin_' + base36() + '_' + sfx);
      var coin = exS ? exS.obj : { id: idC, symbol: symbol, name: name || symbol, exchange: '', qty: 0, avgKrw: 0 };
      if (name) coin.name = name;
      if (qty > 0) coin.qty = qty;
      if (avgPrice > 0) coin.avgKrw = avgPrice;
      if (note) coin.note = note;
      LS.setItem(idC, JSON.stringify(coin));
      return exS ? 'update' : 'insert';
    }
    if (!name) throw new Error('자산 이름을 넣어 주세요.');
    if (type === 'pension') {
      var exP = findAssetKey('asset_pen_', function (o) { return normalizeName(o.name) === normalizeName(name); });
      var idP = exP ? exP.key : ('asset_pen_' + base36() + '_' + sfx);
      var pen = exP ? exP.obj : { id: idP, name: name, kind: 'irp', company: '', balance: 0, yearPaid: 0, note: '' };
      if (balance > 0) pen.balance = balance;
      if (note) pen.note = note;
      LS.setItem(idP, JSON.stringify(pen));
      return exP ? 'update' : 'insert';
    }
    var acctKind = ['cash', 'saving', 'isa', 'debt'].indexOf(type) >= 0 ? type : 'saving';
    if (d._existingKey && !d._forceNew) {
      var exAcObj = readJsonKey(d._existingKey);
      if (exAcObj && !exAcObj.deleted) {
        if (!Number(exAcObj.balance || 0) && balance > 0) exAcObj.balance = balance;
        if (note && !String(exAcObj.note || '').trim()) exAcObj.note = note;
        LS.setItem(d._existingKey, JSON.stringify(exAcObj));
        return 'update';
      }
    }
    var exA = d._forceNew ? null : findAssetKey('asset_acct_', function (o) { return normalizeName(o.name) === normalizeName(name) && String(o.kind || 'saving') === acctKind; });
    var idA = exA ? exA.key : ('asset_acct_' + base36() + '_' + sfx);
    var acct = exA ? exA.obj : { id: idA, name: name, kind: acctKind, balance: 0, note: '' };
    if (balance > 0) acct.balance = balance;
    if (note) acct.note = note;
    LS.setItem(idA, JSON.stringify(acct));
    return exA ? 'update' : 'insert';
  }

  // 🎂 가족 생신 · 환갑 · 칠순 D-day → parent_*
  //   · 명세: name(호칭·이름), birthYear(숫자), mmdd('MM-DD'), calType('solar'|'lunar')
  //   · index.html 의 가족 생신 목록·알림·환갑·칠순 통장 목표 칩은 role/bday/양력·음력 도 함께 읽으므로 두 표기를 함께 저장한다.
  function normalizeParentMmdd(v) {
    var s = String(v == null ? '' : v).trim();
    var m = /^(\d{1,2})\s*[-./]\s*(\d{1,2})$/.exec(s) || /^(\d{1,2})\s*월\s*(\d{1,2})\s*일?$/.exec(s);
    if (m) return m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0');
    var dg = s.replace(/[^\d]/g, '');
    if (dg.length === 4) return dg.slice(0, 2) + '-' + dg.slice(2, 4);
    if (dg.length === 8) return dg.slice(4, 6) + '-' + dg.slice(6, 8);
    return '';
  }
  function saveParentBirthday(d, suffix) {
    var name = String(d.name || d.role || '').trim().slice(0, 40);
    var birthYear = Math.round(Number(d.birthYear) || 0);
    var mmdd = normalizeParentMmdd(d.mmdd != null ? d.mmdd : d.bday);
    var calRaw = String(d.calType || 'solar').toLowerCase();
    var calType = (/음력|lunar/.test(calRaw) ? 'lunar' : 'solar');
    var note = String(d.note || '').trim().slice(0, 200);
    if (!name) throw new Error('가족 생신 호칭·이름이 비어 있어요.');
    if (!(birthYear >= 1900 && birthYear <= 2020)) throw new Error(name + ': 출생연도를 4자리로 입력해 주세요.');
    if (!/^\d{2}-\d{2}$/.test(mmdd)) throw new Error(name + ': 생일을 MM-DD 형식으로 입력해 주세요.');
    var existKey = null, existObj = null;
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || k.indexOf('parent_') !== 0) continue;
      var o = null;
      try { o = JSON.parse(LS.getItem(k) || 'null'); } catch (e) { o = null; }
      if (!o) continue;
      var oName = String(o.role || o.name || '').trim();
      var oBday = String(o.bday || o.mmdd || '').trim();
      if (oName === name && oBday === mmdd) { existKey = k; existObj = o; break; }
    }
    var id = existKey || ('parent_' + base36() + (suffix == null ? '' : '_' + suffix));
    var saved = {
      id: (existObj && existObj.id) ? existObj.id : id,
      role: name, name: name,
      birthYear: birthYear,
      bday: mmdd, mmdd: mmdd,
      calType: calType,
      note: note,
      ts: Date.now()
    };
    LS.setItem(id, JSON.stringify(saved));
    return existKey ? 'update' : 'insert';
  }

  // 🎁 경조사 · 일정 → evgift_* (+ 연동 tx) / evcal_*
  function saveEventItem(d, suffix) {
    var eventType = String(d.eventType || 'gift_sent');
    var name = String(d.name || d.title || '').trim();
    var date = /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || '')) ? String(d.date) : todayIsoLocal();
    var amount = Math.round(Number(d.amount) || 0);
    var note = String(d.note || '').trim().slice(0, 200);
    var sfx = (suffix == null ? '0' : suffix);
    if (!name) throw new Error('경조사·일정 이름이 비어 있어요.');
    var eventDate = /^\d{4}-\d{2}-\d{2}$/.test(String(d.eventDate || '')) ? String(d.eventDate) : '';
    if (eventType === 'calendar') {
      var calId = 'evcal_' + base36() + '_' + sfx;
      LS.setItem(calId, JSON.stringify({ id: calId, title: name, date: eventDate || date }));
      return 'insert';
    }
    if (!(amount > 0)) throw new Error('경조사 금액을 1원 이상 넣어 주세요.');
    var dir = eventType === 'gift_recv' ? 'recv' : 'sent';
    var gid = 'evgift_' + base36() + '_' + sfx;
    var linkedTxId = 'tx_ev_' + base36() + '_' + sfx;
    LS.setItem(linkedTxId, JSON.stringify({
      id: linkedTxId, type: dir === 'recv' ? '수입' : '지출', date: date, category: '경조사·선물', pay: '계좌이체',
      title: (dir === 'recv' ? '[받은경조사] ' : '[보낸경조사] ') + name,
      amount: amount, who: '공동', fixed: false, note: note || '경조사 장부 자동 연동'
    }));
    LS.setItem(gid, JSON.stringify({ id: gid, dir: dir, name: name, amount: amount, date: date, eventDate: eventDate || '', ts: Date.now(), linkedTxId: linkedTxId, note: note }));
    return 'insert';
  }

  var PLACEHOLDER_ITEM_RE = /^(?:소\s*비\s*기\s*한|유\s*통\s*기\s*한|사\s*용\s*기\s*한|날\s*짜|기\s*한|만\s*료\s*일|업\s*데\s*이\s*트)(?:\s*(?:업데이트|변경|수정|입력|등록|추가|저장|갱신))?$/;
  /** v1.0.210 — ‘소비기한 업데이트’·‘날짜 업데이트’ 처럼 날짜만 읽었을 때 생기는 임시 제목은 저장 금지 (#41609) */
  function isPlaceholderItemName(name) {
    var s = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
    if (!s) return false;
    if (PLACEHOLDER_ITEM_RE.test(s)) return true;
    if (/(소\s*비\s*기\s*한|유\s*통\s*기\s*한|사\s*용\s*기\s*한|날\s*짜|기\s*한)\s*(업데이트|변경|수정|입력|등록|갱신)/.test(s) && s.length <= 24) return true;
    return false;
  }
  function actionHasPlaceholderName(a) {
    return !!(a && a.data && (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item') && isPlaceholderItemName(a.data.name));
  }
  function isBadNameAction(a) {
    if (!a || !a.data || (a.kind !== 'fridge_item' && a.kind !== 'pantry_item' && a.kind !== 'med_item')) return false;
    return actionHasPlaceholderName(a) || (a._placeholderName === true && !String(a.data.name || '').trim()) || (a._placeholderName === true);
  }
  function updateSaveBtnState() {
    var btn = $('aiSaveAllBtn'); if (!btn) return;
    var acts = S.actions || [];
    var bad = acts.filter(isBadNameAction);
    var noActs = !acts.length;
    btn.disabled = noActs || bad.length > 0;
    try {
      // 🎨 v2.0.8 — 활성: 진한 다크 그린(#1f3b2e) 흰 글씨 / 비활성: 연한 회색(라벨 '저장할 항목 없음' 또는 '확인 및 저장')
      if (noActs) {
        btn.textContent = '저장할 항목 없음';
        btn.style.cssText = 'height:44px;font-size:14px;background:#F1F3F2;color:#98A39E;border:1.5px solid #DDE3E0;box-shadow:none;';
      } else if (bad.length) {
        btn.textContent = '확인 및 저장';
        btn.style.cssText = 'height:44px;font-size:14px;background:#F1F3F2;color:#98A39E;border:1.5px solid #DDE3E0;box-shadow:none;';
      } else {
        btn.textContent = '확인 및 저장';
        btn.style.cssText = 'height:44px;font-size:14px;background:#1f3b2e;color:#ffffff;border-color:#1f3b2e;';
      }
    } catch (e) {}
    var hint = $('aiPlaceholderHint');
    if (hint) hint.style.display = bad.length ? '' : 'none';
  }
  /** 🧾 v2.0.8 — AI가 "등록할게요" 라고 답했는데 actions 가 빈 모순을 보정: 요약문에서 품목명·수량·보관처를 읽어 저장 카드 1장을 되살린다 */
  function recoverActionFromSummary(d) {
    try {
      var sum = String((d && d.summary) || '').replace(/\s+/g, ' ').trim();
      if (!sum) return null;
      if (!/(등록|저장|기록|추가|넣을|담을|담아|정리해\s*드릴|등록할게|저장할게)/.test(sum)) return null;
      var name = '', spec = '', qty = 1;
      var m = /(?:사진\s*속|이미지\s*속|사진에는|사진에|화면\s*속)\s*(.+?)(?:\s*\(([^)]{1,20})\))?\s*(?:(\d+)\s*(?:개|봉|팩|병|캔|박스|모|입))?\s*(?:를|을|이|가)?\s*(?:팬트리|냉장|냉동|실온|창고|비상식량|약|영양제|보관|등록|저장|추가|기록)/.exec(sum);
      if (m) { name = String(m[1] || '').trim(); spec = String(m[2] || '').trim(); qty = Math.max(1, Number(m[3]) || 1); }
      if (!name) {
        var m2 = /[‘'"“]([^’'"”]{2,40})[’'"”]\s*(?:를|을)?\s*(?:팬트리|냉장|냉동|실온|창고|등록|저장|추가|기록)/.exec(sum);
        if (m2) name = String(m2[1] || '').trim();
      }
      if (!name || name.length < 2 || isPlaceholderItemName(name)) return null;
      var isPantry = /팬트리|비상식량|창고|실온|주방|세탁|욕실/.test(sum);
      var isMed = !isPantry && /약|영양제|복용/.test(sum) && !/냉장|냉동|유통기한|소비기한|재료|식재료/.test(sum);
      var isFreezer = /냉동/.test(sum);
      var note = spec ? ('용량 ' + spec) : '';
      if (isPantry) return { kind: 'pantry_item', tab: 'pantry', title: name, data: { name: name, qty: qty, cat: /비상식량|음료|식량|식품/.test(sum) ? 'food' : 'etc', minQty: 1, loc: 'room_temp', expiry: '', price: 0, note: note }, _recoveredFromSummary: true };
      if (isMed) return { kind: 'med_item', tab: 'med', title: name, data: { name: name, owner: people()[0] || '사용자 1', times: '', days: '매일', qty: qty, expiry: '', price: 0, note: note }, _recoveredFromSummary: true };
      return { kind: 'fridge_item', tab: 'fridge', title: name, data: { name: name, qty: qty, zone: isFreezer ? 'freezer' : 'fridge', loc: isFreezer ? 'freezer' : 'fridge_veg', expiry: '', price: 0, note: note }, _recoveredFromSummary: true };
    } catch (e0) { return null; }
  }
  function validateActions(actions) {
    if (!actions || !actions.length) return '저장할 항목이 없어요.';
    for (var i = 0; i < actions.length; i++) {
      var a = actions[i], d = a.data || {};
      var label = '#' + (i + 1) + ' ' + (a.title || a.kind);
      if (a.kind === 'tx') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ''))) return label + ': 날짜를 확인해 주세요.';
        if (!String(d.title || '').trim()) return label + ': 사용처/내용이 비어 있어요.';
        if (!(Number(d.amount) > 0)) return label + ': 금액을 1원 이상 입력해 주세요.';
      } else if (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item') {
        if (!String(d.name || '').trim()) return label + ': 품목 이름이 비어 있어요.';
        if (isPlaceholderItemName(d.name)) return label + ': ‘' + String(d.name).trim() + '’은(는) 상품명이 아니라 임시 제목이에요. 실제 상품명을 입력하거나 기존 품목을 골라 주세요.';
        if (a.kind !== 'med_item' && !(Number(d.qty) >= 1)) return label + ': 수량은 1 이상이어야 해요.';
      } else if (a.kind === 'wallet_use') {
        if (!(Number(d.amount) > 0)) return label + ': 차감 금액을 입력해 주세요.';
        if (!findWallet(d.walletName, d.owner)) return label + ': 충전페이 "' + (d.walletName || '') + '"을(를) 찾지 못했어요. 이름을 고치거나 페이를 먼저 등록해 주세요.';
      } else if (a.kind === 'wallet_topup') {
        if (!String(d.walletName || '').trim()) return label + ': 충전할 페이명을 입력해 주세요.';
        if (!(Number(d.amount) > 0)) return label + ': 충전 금액을 입력해 주세요.';
      } else if (a.kind === 'wallet_add') {
        if (!String(d.name || '').trim()) return label + ': 페이 이름을 입력해 주세요.';
      } else if (a.kind === 'insurance') {
        if (!String(d.name || '').trim()) return label + ': 보험 상품명을 입력해 주세요.';
      } else if (a.kind === 'pet_log') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ''))) return label + ': 날짜를 YYYY-MM-DD 형식으로 넣어 주세요.';
        if (!String(d.title || '').trim()) return label + ': 기록 제목을 입력해 주세요.';
      } else if (a.kind === 'home_contract') {
        if (!String(d.address || '').trim() && !String(d.name || '').trim() && !(Number(d.deposit) > 0)) return label + ': 주소·단지나 보증금을 입력해 주세요.';
        if (d.endDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.endDate))) return label + ': 만기일을 YYYY-MM-DD 형식으로 넣어 주세요.';
      } else if (a.kind === 'sub_item') {
        if (!String(d.name || '').trim()) return label + ': 구독·고정비 이름을 입력해 주세요.';
        if (!(Number(d.amount) > 0)) return label + ': 금액을 1원 이상 입력해 주세요.';
      } else if (a.kind === 'asset_item') {
        if (d.assetType === 'stock' || d.assetType === 'coin') {
          if (!String(d.name || '').trim() && !String(d.symbol || '').trim()) return label + ': 종목명이나 종목코드를 입력해 주세요.';
          if (!(Number(d.qty) > 0)) return label + ': 보유 수량을 1 이상 입력해 주세요.';
        } else {
          if (!String(d.name || '').trim()) return label + ': 자산 이름을 입력해 주세요.';
          if (!(Number(d.balance) > 0)) return label + ': 평가금액(잔액)을 1원 이상 입력해 주세요.';
        }
      } else if (a.kind === 'event_item') {
        if (!String(d.name || '').trim()) return label + ': 이름·행사를 입력해 주세요.';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ''))) return label + ': 날짜를 YYYY-MM-DD 형식으로 넣어 주세요.';
        if (d.eventType !== 'calendar' && !(Number(d.amount) > 0)) return label + ': 경조사 금액을 1원 이상 입력해 주세요.';
      } else if (a.kind === 'card_target') {
        if (!String(d.name || '').trim()) return label + ': 카드·결제수단 이름을 입력해 주세요.';
        if (!(Number(d.target) > 0)) return label + ': 월 실적 목표를 1원 이상 입력해 주세요.';
      } else if (a.kind === 'interest_account') {
        if (!String(d.name || '').trim()) return label + ': 이자 통장 이름을 입력해 주세요.';
        if (!(Number(d.principal) > 0)) return label + ': 예치금(적금은 월 적립액)을 1원 이상 입력해 주세요.';
        if (!(Number(d.rate) > 0)) return label + ': 연이율을 입력해 주세요.';
        if (d.type !== 'parking' && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.maturityDate || ''))) return label + ': 만기일을 YYYY-MM-DD 형식으로 넣어 주세요.';
      } else if (a.kind === 'account_item') {
        if (!String(d.name || '').trim()) return label + ': 계좌·은행 이름을 입력해 주세요.';
        if (!(Number(d.balance) > 0)) return label + ': 잔액을 1원 이상 입력해 주세요.';
      } else if (a.kind === 'parent_birthday') {
        if (!String(d.name || '').trim()) return label + ': 호칭·이름을 입력해 주세요.';
        var pby = Math.round(Number(d.birthYear) || 0);
        if (!(pby >= 1900 && pby <= 2020)) return label + ': 출생연도를 4자리로 입력해 주세요.';
        if (!/^\d{2}-\d{2}$/.test(String(d.mmdd || '').trim())) return label + ': 생일을 MM-DD 형식으로 넣어 주세요.';
      }
    }
    return '';
  }

  function applyOne(action, suffix) {
    var d = action.data || {};
    if (action.kind === 'tx') return saveTxAction(d, suffix);
    if (action.kind === 'fridge_item') return upsertFridge(d, suffix);
    if (action.kind === 'pantry_item') return upsertPantry(d, suffix);
    if (action.kind === 'med_item') return upsertMed(d, suffix);
    if (action.kind === 'wallet_use') return useWallet(d);
    if (action.kind === 'wallet_add') {
      var name = String(d.name || '').trim();
      var owner = String(d.owner || '').trim() || deviceOwnerName();
      var ex = allWallets().find(function (w) { return normalizeName(w.obj.name) === normalizeName(name) && String(w.obj.owner || '공동') === owner; });
      if (ex) {
        ex.obj.balance = (Number(ex.obj.balance) || 0) + Math.max(0, Math.round(Number(d.balance) || 0));
        if (!Number(ex.obj.discountPct || 0) && Number(d.discountPct || 0)) ex.obj.discountPct = Number(d.discountPct) || 0;
        LS.setItem(ex.key, JSON.stringify(ex.obj));
        return 'update';
      }
      var wid = 'pay_wallet_' + base36() + '_' + suffix;
      LS.setItem(wid, JSON.stringify({
        id: wid, name: name, owner: owner,
        balance: Math.max(0, Math.round(Number(d.balance) || 0)),
        defaultTopup: Math.max(0, Math.round(Number(d.defaultTopup) || 0)),
        discountPct: Math.max(0, Math.min(100, Number(d.discountPct) || 0)),
        note: String(d.note || '').trim()
      }));
      return 'insert';
    }
    if (action.kind === 'wallet_topup') return upsertWalletTopup(d, suffix);
    if (action.kind === 'insurance') return saveInsurance(d, suffix);
    if (action.kind === 'car_info') { saveCarInfo(d); return 'update'; }
    if (action.kind === 'pet_log') return savePetLog(d, suffix);
    if (action.kind === 'home_contract') return saveHomeContract(d);
    if (action.kind === 'sub_item') return saveSubItem(d, suffix);
    if (action.kind === 'asset_item') return saveAssetItem(d, suffix);
    if (action.kind === 'event_item') return saveEventItem(d, suffix);
    if (action.kind === 'parent_birthday') return saveParentBirthday(d, suffix);
    if (action.kind === 'account_item') {
      var acName = String(d.name || '').trim();
      var acKind = d.kind || 'cash';
      var acBal = Math.max(0, Math.round(Number(d.balance) || 0));
      var acNote = String(d.note || '').trim();
      var exAc = null;
      for (var ai0 = 0; ai0 < LS.length; ai0++) {
        var ak = LS.key(ai0);
        if (!ak || ak.indexOf('asset_acct_') !== 0) continue;
        var ao = readJsonKey(ak);
        if (ao && !ao.deleted && normalizeName(ao.name) === normalizeName(acName)) { exAc = { key: ak, obj: ao }; break; }
      }
      if (exAc) {
        exAc.obj.balance = acBal; if (acKind) exAc.obj.kind = acKind; if (acNote) exAc.obj.note = acNote;
        LS.setItem(exAc.key, JSON.stringify(exAc.obj));
        return 'update';
      }
      var aid = 'asset_acct_' + base36() + '_' + suffix;
      LS.setItem(aid, JSON.stringify({ id: aid, name: acName, kind: acKind, balance: acBal, note: acNote }));
      try { if (window.WooriAIApp && typeof window.WooriAIApp.reloadAll === 'function') window.WooriAIApp.reloadAll(); } catch (eAcRel) {}
      return 'insert';
    }
    if (action.kind === 'card_target') {
      if (!window.WooriCardTargets || typeof window.WooriCardTargets.upsert !== 'function') throw new Error('카드 실적 모듈을 불러오지 못했어요.');
      var ctBefore = window.WooriCardTargets.list().some(function (c) { return normalizeName(c.name) === normalizeName(d.name || ''); });
      var ctRec = window.WooriCardTargets.upsert({ name: String(d.name || '').trim(), target: Math.round(Number(d.target) || 0), kind: d.kind || undefined, keyword: d.keyword || undefined });
      if (!ctRec) throw new Error('카드 실적 목표를 저장하지 못했어요.');
      try { if (window.WooriAppHooks && typeof window.WooriAppHooks.reloadAll === 'function') window.WooriAppHooks.reloadAll(); } catch (eCtRel) {}
      return ctBefore ? 'update' : 'insert';
    }
    if (action.kind === 'interest_account') {
      if (!window.WooriInterest || typeof window.WooriInterest.upsert !== 'function') throw new Error('이자 모듈을 불러오지 못했어요.');
      var iaBefore = window.WooriInterest.list().some(function (x) { return normalizeName(x.name) === normalizeName(d.name || ''); });
      var iaRec = window.WooriInterest.upsert({ name: String(d.name || '').trim(), kind: d.kind || undefined, type: d.type || undefined, principal: Math.round(Number(d.principal) || 0), rate: Number(d.rate) || 0, cycle: d.cycle || 'monthly', day: d.day, startDate: d.startDate, maturityDate: d.type === 'parking' ? '' : (d.maturityDate || ''), taxMode: d.taxMode || 'after', auto: d.auto !== false });
      if (!iaRec) throw new Error('이자 통장을 저장하지 못했어요.');
      try { if (window.WooriAppHooks && typeof window.WooriAppHooks.reloadAll === 'function') window.WooriAppHooks.reloadAll(); } catch (eIaRel) {}
      return iaBefore ? 'update' : 'insert';
    }
    throw new Error('지원하지 않는 항목: ' + action.kind);
  }

  function hasRuleCommands() { return !!((S.ruleCommands && S.ruleCommands.length) || (S.aiRuleCommands && S.aiRuleCommands.length)); }
  /** 🔕 저장할 항목(items)이 없고 학습 규칙 명령만 있을 때도 규칙을 바로 저장한다 */
  function saveRulesOnly() {
    var out = [];
    try {
      var allCmds = (S.ruleCommands || []).concat(S.aiRuleCommands || []);
      if (allCmds.length && window.WooriAILearningRules && typeof WooriAILearningRules.applyCommands === 'function') {
        var ap = WooriAILearningRules.applyCommands(allCmds, aiRuleCtx());
        out = WooriAILearningRules.describeResults(ap) || [];
      }
    } catch (eR) {}
    try { if (window.WooriAIApp && WooriAIApp.reloadAll) WooriAIApp.reloadAll(); } catch (e1) {}
    try { if (window.HouseSync && typeof HouseSync.push === 'function') HouseSync.push(); } catch (e2) {}
    S.applied = { items: [], rules: [], ruleCommands: out, firstTab: 'ledger' };
    S.ruleCommands = null; S.aiRuleCommands = null; S.error = ''; S.view = 'success';
    try { aiClearDraft(); } catch (eCd2) {}
    renderModal();
  }
  /** 🧾 v2.0.5 — 영수증 지출이 저장되면 후속 연속 상품 스캔 제안 데이터를 만든다 */
  function buildReceiptContinueOffer(applied) {
    try {
      var savedTx = (applied || []).some(function (x) { return x && x.kind === 'tx'; });
      if (!savedTx) return null;
      var resR = S.result || {};
      var p = resR.parsed || {};
      var rItems = p.receiptItems || [];
      var isReceipt = !!(resR.liveScanReceipt || rItems.length > 0 || (p.receiptItemCounts && p.receiptItemCounts.total > 0) || (resR.actions || []).some(function (x) { return x && (x.kind === 'fridge_item' || x.kind === 'pantry_item'); }));
      if (!isReceipt) return null;
      // 🧾 v2.0.11 (#32) — 영수증 품목 줄의 실제 금액(amount)을 함께 넘긴다 (상품 짝맞춤 단가 자동 · 추측 아님)
      var rTotal = Number(p.amount) || 0;
      var items = rItems.map(function (it) { return { name: String(it.name || ''), qty: Math.max(1, Math.floor(Number(it.qty) || 1)), price: Math.max(0, Math.round(Number(it.amount) || 0)), receiptName: String(it.name || '') }; }).filter(function (x) { return x.name; });
      if (items.length && !rTotal) { try { rTotal = items.reduce(function (s0, x0) { return s0 + (Number(x0.price) || 0) * (Number(x0.qty) || 1); }, 0); } catch (e0) {} }
      if (!items.length) {
        (resR.actions || []).forEach(function (x2) { if (x2 && (x2.kind === 'fridge_item' || x2.kind === 'pantry_item') && x2.data && x2.data.name) items.push({ name: String(x2.data.name), qty: Number(x2.data.qty) || 1 }); });
      }
      if (!items.length) (applied || []).forEach(function (it3) { if (it3 && it3.kind !== 'tx' && it3.title) items.push({ name: String(it3.title), qty: 1 }); });
      if (!items.length) return null;
      return { items: items, merchant: String(p.merchant || ''), total: rTotal };
    } catch (e) { return null; }
  }
  /** 🧾 v2.0.6 — 수정·저장 시 POS 라벨 패턴 + 상호/품목 정규화만 로컬 익명 학습 큐에 저장 (개인신상 100% 제외) */
  function recordPosAnonLearning() {
    try {
      if (!S.result || S.result.source !== 'free_ocr') return;
      var raw = String(S.ocrText || ''); if (!raw.trim()) return;
      var F = window.WooriFreeOCR; if (!F || typeof F.recordAnonLearning !== 'function') return;
      var resP = S.result.parsed || {};
      var firstTx = (S.actions || []).filter(function (a) { return a && a.kind === 'tx' && a.data; })[0] || null;
      var merchant = String((firstTx && firstTx.data && firstTx.data.title) || resP.merchant || '').trim();
      var items = (resP.receiptItems && resP.receiptItems.length) ? resP.receiptItems : (S.actions || []).filter(function (a) { return a && (a.kind === 'fridge_item' || a.kind === 'pantry_item') && a.data && a.data.name; }).map(function (a) { return { name: a.data.name }; });
      var snap = S.ocrAnonSnap || {};
      var corrected = !!(snap.title && merchant && snap.title !== merchant) || !!(snap.amount && firstTx && Math.round(Number(firstTx.data.amount) || 0) !== Math.round(Number(snap.amount) || 0));
      F.recordAnonLearning({ rawText: raw, merchant: merchant, items: items, corrected: corrected, signal: S.signal || '' });
    } catch (eAn) {}
  }

  function saveAll() {
    // 🏦 계좌 목록 캡처: 체크 해제한 계좌는 저장 대상에서 뺀다
    if (Array.isArray(S.actions)) S.actions = S.actions.filter(function (a) { return !(a && a.kind === 'account_item' && a._include === false); });
    var invalid = validateActions(S.actions);
    if (invalid) { S.error = invalid; renderModal(); return; }
    S.receiptContinueOffer = null;
    var btn = $('aiSaveAllBtn');
    if (btn) { btn.disabled = true; btn.textContent = '저장하는 중…'; }
    // DOM의 마지막 입력값이 이벤트로 반영되지 않은 경우를 대비해 다시 한번 동기화한다.
    els.aiBody.querySelectorAll('[data-act-index]').forEach(function (card) {
      var idx = Number(card.dataset.actIndex);
      var a = S.actions[idx];
      if (!a) return;
      card.querySelectorAll('[data-act-field]').forEach(function (el) {
        var cast = el.dataset.cast;
        if (cast === 'bool') a.data[el.dataset.actField] = !!el.checked;
        else if (cast === 'number') a.data[el.dataset.actField] = el.value === '' ? 0 : Number(el.value);
        else if (cast === 'lines') a.data[el.dataset.actField] = String(el.value || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
        else if (cast === 'loclabel') { var lv = el.value; try { if (window.WooriLocLabels) lv = WooriLocLabels.normalizeForSave(lv); } catch (eLl2) {} a.data[el.dataset.actField] = lv; }
        else a.data[el.dataset.actField] = el.value;
      });
    });
    var rules = buildRulesToLearn();
    // 🖼️ AI 사진으로 등록한 냉장·식재료에는 올린 사진의 썸네일을 붙인다 (사진 ↔ 아이콘 전환용)
    try {
      var photoThumb = '';
      for (var ti = 0; ti < (S.images || []).length; ti++) {
        if (!isPdfItem(S.images[ti]) && S.images[ti].thumb) { photoThumb = S.images[ti].thumb; break; }
      }
      if (photoThumb) {
        S.actions.forEach(function (a) {
          if (a && a.kind === 'fridge_item' && a.data && !a.data.photo) { a.data.photo = photoThumb; a.data.photoShow = 'photo'; }
        });
      }
    } catch (e) {}
    var applied = [];
    var done = 0;
    try {
      var fridgeAsk = [];
      var savedRecallCodes = [];
      var alertMergedDone = false;
      var undoSnapA = (window.WooriGamjaBrain && typeof window.WooriGamjaBrain.snapshotKeys === 'function') ? window.WooriGamjaBrain.snapshotKeys() : null;
      for (var i = 0; i < S.actions.length; i++) {
        var a = S.actions[i];
        // 🔗 v2.0.5 — 기존 알림 결제에 합치기를 고른 경우: 새 지출을 만들지 않고 기존 내역에 세부 품목만 합체
        if (a && a.kind === 'tx' && S.alertMerge && S.alertMergeChoice === 'merge' && S.alertMerge.best && !alertMergedDone) {
          var mergedAlert = mergeIntoAlertTx(S.alertMerge.best.id || S.alertMerge.best.key);
          if (mergedAlert) {
            alertMergedDone = true;
            applied.push({ kind: 'tx', tab: 'ledger', title: a.title || (a.data && a.data.title) || '지출', result: 'update' });
            done++;
            continue;
          }
        }
        try { prepareActionForSave(a); } catch (ePrep) {}
        var result = applyOne(a, String(i));
        if (a && a.data && a.data.barcode && (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item')) savedRecallCodes.push(String(a.data.barcode));
        // 🧾 최근 마트 결제 합치기 — 저장된 품목을 결제 내역에 연결 (새 지출은 만들지 않음)
        try {
          if (a && a._martTxId && a.data && (a.kind === 'fridge_item' || a.kind === 'pantry_item')) {
            for (var mti = 0; mti < LS.length; mti++) {
              var mtk = LS.key(mti);
              if (!mtk || mtk.indexOf('tx_') !== 0) continue;
              var mto = readJsonKey(mtk);
              if (!mto || String(mto.id || '') !== String(a._martTxId)) continue;
              mto.ledgerItems = Array.isArray(mto.ledgerItems) ? mto.ledgerItems : [];
              mto.ledgerItems.push({ name: a.data.name || '', expiry: a.data.expiry || '', qty: a.data.qty || 1, ts: Date.now() });
              LS.setItem(mtk, JSON.stringify(mto));
              break;
            }
          }
        } catch (eMartLink) {}
        if (a && a.kind === 'fridge_item' && a.data && a.data.name && !a.data.expiry && !(a.data.zone === 'storage' || a.data.loc === 'room_temp')) fridgeAsk.push(a.data);
        applied.push({ kind: a.kind, tab: a.tab, title: a.title || a.data.title || a.data.name || KIND_LABELS[a.kind], result: result });
        done++;
      }
      try { if (undoSnapA && window.WooriGamjaBrain && WooriGamjaBrain.finishUndo) WooriGamjaBrain.finishUndo(undoSnapA, (S.actions[0] && (S.actions[0].title || (S.actions[0].data && S.actions[0].data.name))) || '기록', { byGamja: S.actions.length > 1, kind: 'save' }); } catch (eUnA) {}
      // ⚠️ v1.0.210 — 저장한 냉장·팬트리·약 품목의 바코드가 회수·판매중지 목록에 있으면 알려 준다
      try {
        if (savedRecallCodes.length && window.WooriBarcodeRules && typeof WooriBarcodeRules.checkRecall === 'function') {
          WooriBarcodeRules.checkRecall(savedRecallCodes[0]).then(function (rc) {
            if (rc && rc.found && rc.active) {
              var topRc = (rc.items && rc.items[0]) || {};
              try { if (window.WooriAppHooks && WooriAppHooks.toast) WooriAppHooks.toast('⚠️ 회수·판매중지 이력이 있는 상품이에요: ' + (topRc.reason || '확인 필요')); } catch (eT) {}
            }
          }).catch(function () {});
        }
      } catch (eRcSave) {}
      try { recordPosAnonLearning(); } catch (eAnL) {}
      var savedRules = persistRules(rules);
      // 🗣️ 말·글로 지시한 학습 규칙 명령 반영 (로컬 명령 + AI가 인식한 rule_commands)
      var ruleCmdOut = [];
      try {
        var allCmds = (S.ruleCommands || []).concat(S.aiRuleCommands || []);
        if (allCmds.length && window.WooriAILearningRules && typeof window.WooriAILearningRules.applyCommands === 'function') {
          var apCmd = window.WooriAILearningRules.applyCommands(allCmds, aiRuleCtx());
          ruleCmdOut = window.WooriAILearningRules.describeResults(apCmd) || [];
        }
      } catch (eCmd) {}
      // 🧾 사진으로 등록한 지출에는 올린 영수증·캡처 사진을 지출 ID와 연결해 둔다 (내역 상세 → 🧾 영수증 보기)
      try {
        var rcpImg = '';
        for (var rci = 0; rci < (S.images || []).length; rci++) {
          var imR = S.images[rci];
          if (imR && !isPdfItem(imR) && (imR.dataUrl || imR.thumb)) { rcpImg = imR.dataUrl || imR.thumb; break; }
        }
        if (rcpImg && window.WooriReceipts && typeof window.WooriReceipts.attach === 'function') {
          for (var rca = 0; rca < S.actions.length; rca++) {
            var actR = S.actions[rca];
            var resR = applied[rca] && applied[rca].result;
            if (actR && actR.kind === 'tx' && resR && typeof resR === 'object') {
              var rKey = window.WooriReceipts.keyOf(resR);
              if (rKey) window.WooriReceipts.attach(rKey, rcpImg);
            }
          }
        }
      } catch (eRcpt) {}
      var firstTx = S.actions.find(function (x) { return x.kind === 'tx' && x.data && x.data.date; });
      try {
        if (window.WooriAIApp && window.WooriAIApp.reloadAll) window.WooriAIApp.reloadAll();
        if (firstTx && window.WooriAIApp && window.WooriAIApp.focusDate) window.WooriAIApp.focusDate(firstTx.data.date);
      } catch (e1) {}
      try { if (window.HouseSync && typeof window.HouseSync.push === 'function') window.HouseSync.push(); } catch (e2) {}
      S.applied = { items: applied, rules: savedRules, ruleCommands: ruleCmdOut, firstTab: applied.length ? applied[0].tab : 'ledger' };
      // 🧾 v2.0.11 (#32) — 오늘 영수증 선등록 저장소: 결제 합계 + 품목 줄 실제 금액 (가격은 바코드에 고정하지 않고 '오늘 찍은 이 영수증'만 반영)
      try {
        var Grcpt = window.WooriScanGuard;
        var pRc = (S.result && S.result.parsed) || {};
        var txRc = (S.actions || []).filter(function (a) { return a && a.kind === 'tx' && a.data; })[0] || null;
        if (Grcpt && typeof Grcpt.todayReceiptSet === 'function' && txRc && Number(txRc.data.amount) > 0 && pRc.receiptItems && pRc.receiptItems.length) {
          Grcpt.todayReceiptSet({
            date: txRc.data.date || Grcpt.todayIso(), merchant: txRc.data.title || pRc.merchant || '', total: Number(txRc.data.amount) || 0,
            items: pRc.receiptItems.map(function (it) { return { name: it && it.name, qty: Number(it && it.qty) || 1, amount: Number(it && it.amount) || 0 }; })
          });
        }
      } catch (eRcptStore) {}
      // 🧾 v2.0.5 — 영수증 저장 직후 "방금 산 상품들, 바코드·앞면 찍어 냉장고에도 이어서 넣을까요?" 1탭 제안
      try { S.receiptContinueOffer = buildReceiptContinueOffer(applied); } catch (eOff) { S.receiptContinueOffer = null; }
      // 🧾 v2.0.10 (#24) — [나중에 다시 묻기]를 골랐으면 상품 저장 직후 "영수증도 등록하실 건가요?" 1회 재질문
      try { S.receiptLaterOffer = buildReceiptLaterOffer(applied); } catch (eOff2) { S.receiptLaterOffer = null; }
      // 💾 v2.0.10 (#25) — 정상 저장 완료 → 미저장 임시저장 즉시 삭제 (중복 복구 팝업 0건)
      try { if (window.WooriScanGuard) WooriScanGuard.draftClear(); } catch (eDc) {}
      try { recordLastSaved(applied, S.actions); } catch (eRecSv) {}
      S.ruleCommands = null; S.aiRuleCommands = null;
      S.view = 'success'; S.error = '';
      try { aiClearDraft(); } catch (eCd) {}
      renderModal();
      // ✅ v2.0.8 — 저장 완료 피드백: 명확한 토스트(+[보러 가기]) + 시트 자동 닫힘
      try {
        if (applied.length) {
          var firstTabFB = applied[0].tab || 'ledger';
          var placeNameFB = ({ ledger: '가계부', fridge: '냉장고', pantry: '팬트리', med: '약·영양제', ins: '보험', car: '차량', subs: '고정비', events: '경조사', asset: '자산', tax: '연말정산', home: '우리집', gamja: '애완동물' })[firstTabFB] || '포켓집사';
          var doneMsgFB = '✅ ' + placeNameFB + '에 ' + applied.length + '건 저장 완료!';
          var goTabFB = function () { try { if (window.WooriAIApp && typeof window.WooriAIApp.switchHub === 'function') window.WooriAIApp.switchHub(firstTabFB); } catch (eGo) {} };
          if (window.WooriAppHooks && typeof WooriAppHooks.undoToast === 'function') WooriAppHooks.undoToast(doneMsgFB, goTabFB, 6000, '보러 가기');
          else if (window.WooriAppHooks && typeof WooriAppHooks.toast === 'function') WooriAppHooks.toast(doneMsgFB);
          // 영수증 연속 스캔 제안·영수증 재질문이 없는 일반 저장은 시트를 자동으로 닫아 준다
          if (!S.receiptContinueOffer && !S.receiptLaterOffer) setTimeout(function () { try { closeAssistant(true); } catch (eCl0) {} }, 650);
        }
      } catch (eDoneFb) {}
      // 🧠 v1.0.217 #43990 — 저장 직후 1초 선택 바코드 유도 카드(바코드 없이 저장했을 때만 · 3초 자동 닫힘 · 건너뛰기)
      //    + 내 구매 이력 가격 기록 + 사진 속 바코드·앞면 지문 3종 세트 기억
      try {
        var actsSnap = (S.actions || []).slice();
        actsSnap.forEach(function (sa) { try { if (sa && sa.data && sa.data.barcode && Number(sa.data.price) > 0 && window.WooriBarcodeRules && WooriBarcodeRules.recordPrice) WooriBarcodeRules.recordPrice(sa.data.barcode, sa.data.price, { store: sa.data.store || '', qty: sa.data.qty || '' }); } catch (eRP) {} });
        if (window.WooriBarcodeMemory && WooriBarcodeMemory.savedItemsNeedBarcode(actsSnap)) setTimeout(function () { try { WooriBarcodeMemory.showPostSaveGuide(actsSnap); } catch (eG) {} }, 350);
        if (window.WooriBarcodeMemory && window.WooriBarcodeRules && S.images && S.images[0] && !isPdfItem(S.images[0]) && (S.images[0].dataUrl || S.images[0].thumb)) {
          WooriBarcodeMemory.fromDataUrl(S.images[0].dataUrl || S.images[0].thumb).then(function (fp) {
            if (!fp) return;
            var vbSave = (S.result && S.result.verifiedBarcode) || {};
            actsSnap.forEach(function (sa) { try { if (sa && sa.data && sa.data.barcode && (sa.kind === 'fridge_item' || sa.kind === 'pantry_item' || sa.kind === 'med_item') && sa.data.name) WooriBarcodeMemory.rememberTriple(sa.data.barcode, { name: sa.data.name, brand: (vbSave.brand || sa.data.brand || ''), qty: (sa.data.spec || vbSave.qty || ''), kcal: (Number(sa.data.kcal) || Number(vbSave.kcal) || 0), form: (vbSave.form || sa.data.form || ''), storage: (vbSave.storage || sa.data.storage || ''), zone: (vbSave.zone || (sa.kind === 'pantry_item' ? 'pantry' : (sa.data.zone || ''))), fp: fp }); } catch (eT) {} });
          });
        }
      } catch (eBG) {}
      // 🧾 냉장고 품목이 방금 일괄 등록되고 유통기한이 비어 있으면 감자가 먼저 말을 건다
      try {
        if (fridgeAsk.length && window.WooriGamjaFab && typeof window.WooriGamjaFab.onFridgeSaved === 'function') {
          setTimeout(function () { try { window.WooriGamjaFab.onFridgeSaved(fridgeAsk); } catch (eFs) {} }, 450);
        }
      } catch (eFa) {}
      // 🙈 숨겨 둔 탭에 기록했으면 「다시 보이게 할까요?」 바로 묻기
      try { if (window.WooriGamjaUnhideOffer && WooriGamjaUnhideOffer.offerForKinds) setTimeout(function () { WooriGamjaUnhideOffer.offerForKinds(applied.map(function (a) { return a.kind; })); }, 500); } catch (eUo) {}
    } catch (err) {
      S.error = '저장에 실패했어요: ' + String(err && err.message || err) + (done > 0 ? '\n앞의 ' + done + '개 항목은 이미 저장됐어요. 미리보기에서 남은 항목을 확인해 주세요.' : '');
      if (btn) { btn.disabled = false; btn.textContent = '확인 및 저장'; try { updateSaveBtnState(); } catch (eUb) {} }
      renderModal();
    }
  }

  /* ------------------------------------------------------------------
   * 5-b. 🗣️ 말로 앱 기능·설정 제어 (0원 로컬 · AI 호출 0)
   * ------------------------------------------------------------------ */
  /** 🗣️ ② OCR 미인식 → AI가 app_command 로 돌려준 명령 실행 + ③ 성공 표현을 app_cmd 학습 규칙에 자동 저장 */
  function handleAiAppCommand(d) {
    if (!d || !window.WooriAppCommands) return false;
    // ❓ 질문(“달걀 몇 개 있어” 등)은 AI가 app_command 를 줘도 탭 열기 명령으로 실행·학습하지 않는다 (2026-12-28)
    try {
      var phraseQ = String(S.note || '').trim();
      if (phraseQ && typeof WooriAppCommands.isQuestionPhrase === 'function' && WooriAppCommands.isQuestionPhrase(phraseQ)) return false;
    } catch (eQ) {}
    var raw = d.app_command || null;
    var ids = [];
    if (typeof raw === 'string') ids = [raw];
    else if (raw && raw.id) ids = [String(raw.id)];
    else if (Array.isArray(d.app_command_candidates)) ids = d.app_command_candidates.map(function (x) { return typeof x === 'string' ? x : (x && x.id); }).filter(Boolean);
    if (!ids.length) return false;
    var phrase = String(S.note || '').trim();
    if (ids.length > 1) {
      var cands = ids.map(function (id) { return WooriAppCommands.cmdOf(id); });
      try { openAppCommandConfirm({ candidates: cands, residualText: '' }, phrase); } catch (e0) {}
      return true;
    }
    var id = ids[0];
    var meta = WooriAppCommands.cmdOf(id);
    var msg = '';
    try { msg = window.WooriAppHooks && window.WooriAppHooks.runCommand ? window.WooriAppHooks.runCommand(id) : ''; } catch (e1) {}
    if (!msg) return false;
    var learned = null;
    try { if (phrase) learned = WooriAppCommands.learn(phrase, id, { source: 'ai_auto' }); } catch (e2) {}
    S.view = 'command_done';
    S.commandResult = { icon: meta.icon || '✨', label: meta.label || id, message: msg, learned: !!learned, source: 'ai' };
    renderModal();
    try { if (window.WooriAIApp && window.WooriAIApp.reloadAll) window.WooriAIApp.reloadAll(); } catch (e3) {}
    try { if (window.WooriAppHooks && window.WooriAppHooks.toast) window.WooriAppHooks.toast(msg); } catch (e4) {}
    return true;
  }
  function htmlCommandDone() {
    var cr = S.commandResult || {};
    return '<div class="ai-ok" id="aiCommandDone" style="text-align:left;">🗣️ <b>말로 실행했어요</b> <span class="ai-badge ' + (cr.source === 'ai' ? 'ai">✨ AI가 알아듣고 실행' : 'ocr">0원 로컬') + '</span></div>' +
      '<div class="ai-card"><div style="font-size:15px;font-weight:900;line-height:1.45;">' + esc((cr.icon || '✨') + ' ' + (cr.label || '')) + '</div>' +
      (cr.message ? '<div class="ai-lead" style="margin-top:6px;font-size:12.5px;font-weight:700;">' + esc(cr.message) + '</div>' : '') +
      (cr.learned ? '<div class="ai-lead" style="margin-top:4px;font-size:11.5px;">이 표현을 기억해 둘게요 — 다음부터는 확인 없이 바로 실행돼요.</div>' : '') +
      '</div>' +
      '<div class="ai-btn-row"><button type="button" class="btn-primary ai-grow" id="aiCommandBackBtn" style="height:44px;font-size:13.5px;">확인</button></div>';
  }
  function bindCommandDone() {
    var b = $('aiCommandBackBtn');
    if (b) b.addEventListener('click', function () { S.view = 'input'; S.note = ''; try { if ($('aiNoteInput')) $('aiNoteInput').value = ''; } catch (e) {} S.commandResult = null; renderModal(); });
  }

  /** 모호한 앱 명령 — 후보 기능 버튼(최대 2~3개) + 취소 확인 팝업. 고르면 app_cmd 규칙으로 기억한다. */
  function openAppCommandConfirm(res, noteText) {
    var old = document.getElementById('aiCommandConfirm');
    if (old) old.remove();
    var wrap = document.createElement('div');
    wrap.id = 'aiCommandConfirm';
    wrap.className = 'ai-confirm-backdrop';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'aiCmdConfirmTitle');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(15,32,26,.42);display:flex;align-items:center;justify-content:center;padding:18px;';
    var cands = res.candidates || [];
    wrap.innerHTML = '<div class="ai-confirm-card" style="width:100%;max-width:360px;background:#FFFFFF;border-radius:20px;padding:18px 16px 14px;box-shadow:0 18px 50px rgba(15,32,26,.25);font-family:inherit;color:#16241E;">' +
      '<div id="aiCmdConfirmTitle" style="font-size:16px;font-weight:900;line-height:1.35;">혹시 이 기능을 실행할까요?</div>' +
      '<div class="ai-lead" style="margin-top:8px;font-size:12.5px;line-height:1.55;color:#4E625A;">말씀하신 “' + esc(String(noteText || '').slice(0, 40)) + '”에 맞는 기능을 골라 주세요. 고른 표현은 기억해서 다음부터는 바로 실행해요.</div>' +
      '<div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">' +
        cands.map(function (c, i) {
          return '<button type="button" class="btn-soft accent" data-ai-cmd="' + i + '" style="min-height:52px;height:auto;font-size:13.5px;font-weight:800;border-radius:12px;text-align:left;line-height:1.35;padding:8px 12px;">' + esc((c.icon || '✨') + ' ' + c.label) + (c.detail ? '<br><span style="font-size:11px;font-weight:600;opacity:.75;">' + esc(c.detail) + '</span>' : '') + '</button>';
        }).join('') +
        '<button type="button" class="btn-soft" id="aiCmdConfirmCancel" style="height:40px;font-size:13px;border-radius:12px;">취소</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    function close() { try { wrap.remove(); } catch (e) {} }
    wrap.querySelectorAll('[data-ai-cmd]').forEach(function (b) {
      b.onclick = function () {
        var c = cands[Number(b.dataset.aiCmd)];
        close();
        if (!c) return;
        var msg = '';
        try { msg = window.WooriAppHooks && window.WooriAppHooks.runCommand ? window.WooriAppHooks.runCommand(c.id) : ''; } catch (e) {}
        var learned = null;
        try { if (window.WooriAppCommands && noteText) learned = window.WooriAppCommands.learn(String(noteText).trim(), c.id); } catch (e2) {}
        try { if (window.WooriAppHooks && window.WooriAppHooks.toast) window.WooriAppHooks.toast((msg || c.label) + (learned ? ' · 다음부터는 바로 실행돼요' : '')); } catch (e3) {}
        var residual = String(res.residualText || '').trim();
        if (residual && /\d/.test(residual)) {
          S.note = residual; try { if ($('aiNoteInput')) $('aiNoteInput').value = residual; } catch (e4) {}
          runFreeOcr();
          return;
        }
        S.view = 'command_done';
        S.commandResult = { icon: c.icon || '✨', label: c.label, message: msg || c.label, learned: !!learned };
        renderModal();
      };
    });
    $('aiCmdConfirmCancel').onclick = close;
    wrap.onclick = function (e) { if (e.target === wrap) close(); };
  }

  /** 메모 글에서 앱 명령을 찾아 실행/확인창을 띄운다. true 면 AI·무료 OCR 로 넘기지 않고 여기서 끝낸다. */
  function handleNoteAppCommands(noteText) {
    if (!window.WooriAppCommands) return false;
    var txt = String(noteText || '').trim();
    if (!txt) return false;
    var res = null;
    try { res = window.WooriAppCommands.interpret(txt); } catch (e) { res = null; }
    if (!res || !res.hasCommand) return false;
    if (res.ambiguous && res.candidates && res.candidates.length) {
      openAppCommandConfirm(res, txt);
      return true;
    }
    if (res.command && res.command.id) {
      var msg = '';
      try { msg = window.WooriAppHooks && window.WooriAppHooks.runCommand ? window.WooriAppHooks.runCommand(res.command.id) : ''; } catch (e2) {}
      try { if (window.WooriAppHooks && window.WooriAppHooks.toast) window.WooriAppHooks.toast(msg || res.command.label); } catch (e3) {}
      var residual = String(res.residualText || '').trim();
      if (residual && /\d/.test(residual)) {
        S.note = residual; try { if ($('aiNoteInput')) $('aiNoteInput').value = residual; } catch (e4) {}
        return false;
      }
      S.view = 'command_done';
      S.commandResult = { icon: res.command.icon || '✨', label: res.command.label, message: msg || res.command.label, learned: !!res.learned };
      renderModal();
      return true;
    }
    return false;
  }

  function htmlSuccess() {
    var ap = S.applied || { items: [], rules: [] };
    var srcNote = (S.result && S.result.source === 'free_ocr')
      ? '<div class="ai-lead" style="text-align:center;"><span class="ai-badge ocr">⚡ 무료 OCR (0원)</span> 로 처리했어요 · AI 호출 0원</div>'
      : '';
    var offer = S.receiptContinueOffer;
    var offerHtml = '';
    // 🧾 v2.0.10 (#24) — ‘나중에 다시 묻기’를 골랐을 때만 저장 직후 1회 재질문
    var laterHtml = '';
    if (S.receiptLaterOffer) {
      laterHtml = '<div class="ai-card" id="aiReceiptLaterOffer" style="border-color:var(--key);">' +
        '<div class="ai-card-title"><strong>🧾 영수증도 등록하실 건가요?</strong></div>' +
        '<div class="ai-lead">아까 [나중에 다시 묻기]를 골라서 한 번만 여쭤봐요. 영수증을 찍으면 가계부 지출로 정리하고, 방금 등록한 재고는 중복으로 넣지 않아요.</div>' +
        '<div class="ai-btn-row" style="margin-top:8px;"><button type="button" class="btn-soft" id="aiReceiptLaterNoBtn" style="height:42px;font-size:13.5px;">없어요</button>' +
        '<button type="button" class="btn-primary ai-grow" id="aiReceiptLaterYesBtn" style="height:42px;font-size:13.5px;">🧾 네, 영수증 찍기</button></div></div>';
    }
    if (offer && offer.items && offer.items.length) {
      offerHtml = '<div class="ai-card" id="aiReceiptContinueOffer" style="border-color:var(--key);">' +
        '<div class="ai-card-title"><strong>🧾 방금 산 상품들, 바코드·앞면 찍어 냉장고에도 이어서 넣을까요?</strong></div>' +
        '<div class="ai-lead">영수증 품목 ' + offer.items.length + '개: ' + esc(offer.items.slice(0, 6).map(function (x) { return String(x.name || '') + (Number(x.qty) > 1 ? ' ×' + x.qty : ''); }).join(', ')) + (offer.items.length > 6 ? ' 외 ' + (offer.items.length - 6) + '개' : '') + '</div>' +
        '<div class="ai-btn-row" style="margin-top:8px;"><button type="button" class="btn-soft" id="aiContSkipBtn" style="height:42px;font-size:13.5px;">괜찮아요</button>' +
        '<button type="button" class="btn-primary ai-grow" id="aiContScanBtn" style="height:42px;font-size:13.5px;">네, 연속 스캔</button></div></div>';
    }
    return '' +
      '<div class="ai-ok">✅ ' + ap.items.length + '개 항목을 포켓집사에 저장했어요.</div>' + srcNote + offerHtml + laterHtml +
      '<div class="ai-success-list">' + ap.items.map(function (it) {
        return '<div>' + esc(TAB_LABELS[it.tab] || it.tab) + ' · <b>' + esc(it.title) + '</b>' + (it.result === 'update' ? ' <span style="color:var(--quiet);">(기존 항목에 합칩)</span>' : '') + '</div>';
      }).join('') + '</div>' +
      (ap.ruleCommands && ap.ruleCommands.length ? '<div class="ai-card"><div class="ai-card-title"><strong>🗣️ 말·글로 지시한 학습 규칙</strong></div><div class="ai-rule-list">' +
        ap.ruleCommands.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') +
        '</div></div>' : '') +
      (ap.rules && ap.rules.length ? '<div class="ai-card"><div class="ai-card-title"><strong>🧠 새로 배운 우리집 규칙 ' + ap.rules.length + '개</strong></div><div class="ai-rule-list">' +
        ap.rules.map(function (r) { return '<div><b>' + esc(r.title || r.slug) + '</b> — ' + esc(r.value) + '</div>'; }).join('') +
        '</div></div>' : '') +
      '<div class="ai-btn-row"><button type="button" class="btn-soft" id="aiSuccessNewBtn" style="height:44px;font-size:13.5px;">다른 사진 입력</button><button type="button" class="btn-primary ai-grow" id="aiSuccessOpenBtn" style="height:44px;font-size:13.5px;">반영된 탭 보기</button></div>' +
      '<button type="button" class="btn-soft" id="aiSuccessCloseBtn" style="height:42px;font-size:13.5px;">닫기</button>';
  }

  function bindSuccess() {
    var ap = S.applied || {};
    var contBtn = $('aiContScanBtn');
    if (contBtn) contBtn.addEventListener('click', function () {
      var offer = S.receiptContinueOffer;
      if (!offer || !offer.items || !offer.items.length) return;
      try { window.__pjsContinueScan = { items: offer.items.slice() }; } catch (e0) {}
      S.receiptContinueOffer = null;
      closeAssistant(true);
      setTimeout(function () { try { if (window.WooriLiveScan && typeof WooriLiveScan.open === 'function') WooriLiveScan.open(); } catch (e1) {} }, 90);
    });
    var skipBtn = $('aiContSkipBtn');
    if (skipBtn) skipBtn.addEventListener('click', function () { S.receiptContinueOffer = null; renderModal(); });
    // 🧾 v2.0.10 (#24) — [🧾 네, 영수증 찍기] → 영수증 모드 스캔 열기 · [없어요] → 다시 안 묻는다
    var rlYes = $('aiReceiptLaterYesBtn');
    if (rlYes) rlYes.addEventListener('click', function () {
      try { if (window.WooriScanGuard) WooriScanGuard.askSet(''); } catch (e0) {}
      S.receiptLaterOffer = null;
      closeAssistant(true);
      setTimeout(function () { try { window.__pjsLiveScanStartMode = 'receipt'; if (window.WooriLiveScan && typeof WooriLiveScan.open === 'function') WooriLiveScan.open(); } catch (e1) {} }, 90);
    });
    var rlNo = $('aiReceiptLaterNoBtn');
    if (rlNo) rlNo.addEventListener('click', function () {
      try { if (window.WooriScanGuard) WooriScanGuard.askSet('none'); } catch (e0) {}
      S.receiptLaterOffer = null; renderModal();
    });
    var open = $('aiSuccessOpenBtn');
    if (open) open.addEventListener('click', function () {
      if (window.WooriAIApp && typeof window.WooriAIApp.switchHub === 'function') {
        window.WooriAIApp.switchHub(ap.firstTab || 'ledger');
      }
      closeAssistant();
    });
    var again = $('aiSuccessNewBtn'); if (again) again.addEventListener('click', resetToInput);
    var close = $('aiSuccessCloseBtn'); if (close) close.addEventListener('click', closeAssistant);
  }

  /* ------------------------------------------------------------------
   * 6. 🧠 학습된 우리집 규칙 관리 창
   * ------------------------------------------------------------------ */
  function loadSavedRules() {
    var out = [];
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || k.indexOf(RULE_PREFIX) !== 0) continue;
      var raw = LS.getItem(k);
      if (!raw) continue;
      var o = null;
      try { o = JSON.parse(raw); } catch (e) { o = null; }
      if (o && typeof o === 'object') {
        out.push({
          key: k, slug: k.slice(RULE_PREFIX.length),
          title: String(o.title || k.slice(RULE_PREFIX.length)),
          value: String(o.value || o.text || ''),
          source: String(o.source || ''),
          field: String(o.field || ''),
          keyword: String(o.keyword || ''),
          result: String(o.result == null ? '' : o.result),
          updatedAt: String(o.updatedAt || '')
        });
      } else {
        out.push({ key: k, slug: k.slice(RULE_PREFIX.length), title: k.slice(RULE_PREFIX.length), value: String(raw), source: '', field: '', keyword: '', result: '', updatedAt: '' });
      }
    }
    return out.sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
  }

  function openRules() {
    renderRulesModal('');
    els.rulesBackdrop.classList.add('open');
  }
  function closeRules() {
    if (els.rulesBackdrop) els.rulesBackdrop.classList.remove('open');
  }

  function renderRulesModal(message) {
    if (!els.rulesBody) return;
    var allRules = loadSavedRules();
    var voiceRules = allRules.filter(function (r) { return r.field === 'voice_replace'; });
    var routeRules = allRules.filter(function (r) { return r.field === 'field_route'; });
    var rules = allRules.filter(function (r) { return r.field !== 'voice_replace' && r.field !== 'field_route'; });
    var routeCards = routeRules.length ? routeRules.map(function (r) {
      var whenR = r.updatedAt ? r.updatedAt.slice(0, 10) : '';
      var tgt = String(r.result || '');
      var tgtLabel = (function () { try { var o = JSON.parse(LS.getItem(r.key) || '{}'); return String((o && o.targetLabel) || ''); } catch (e) { return ''; } })();
      return '<div class="ai-rule-item" data-route-card="' + esc(r.key) + '">' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;font-weight:800;">' +
          '<span style="padding:3px 9px;border-radius:9px;background:var(--fill);border:1px solid var(--line);">“' + esc(r.keyword || '') + '”</span>' +
          '<span aria-hidden="true" style="color:var(--quiet);">→</span>' +
          '<span style="padding:3px 9px;border-radius:9px;background:#E6F4EC;border:1px solid #BFE0CD;color:#1C6B49;">' + esc(tgtLabel || tgt) + (tgtLabel && tgt ? ' <code style="font-size:10.5px;">' + esc(tgt) + '</code>' : '') + '</span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
          '<code>' + esc(r.key) + (whenR ? ' · ' + esc(whenR) : '') + '</code>' +
          '<button type="button" class="btn-soft" data-route-del="' + esc(r.key) + '" style="height:30px;font-size:11.5px;padding:0 10px;color:var(--red);">🗑️ 삭제</button>' +
        '</div>' +
      '</div>';
    }).join('') : '<div class="ai-lead" style="text-align:center;">아직 칸 분배 규칙이 없어요.<br>통합 마이크 뒤 “어느 칸에 넣을까요?”에서 고르거나 값을 다른 칸으로 옮겨 저장하면 자동으로 생겨요.</div>';
    var voiceCards = voiceRules.length ? voiceRules.map(function (r) {
      var whenV = r.updatedAt ? r.updatedAt.slice(0, 10) : '';
      return '<div class="ai-rule-item" data-voice-card="' + esc(r.key) + '">' +
        '<div style="display:flex;gap:6px;align-items:center;">' +
          '<input class="input ai-input" data-voice-from="' + esc(r.key) + '" value="' + esc(r.keyword) + '" placeholder="말한 표현" aria-label="말한 표현">' +
          '<span aria-hidden="true" style="font-weight:800;color:var(--quiet);flex:0 0 auto;">→</span>' +
          '<input class="input ai-input" data-voice-to="' + esc(r.key) + '" value="' + esc(r.result) + '" placeholder="바꿀 표현" aria-label="바꿀 표현">' +
        '</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
          '<code>' + esc(r.key) + (whenV ? ' · ' + esc(whenV) : '') + '</code>' +
          '<div style="display:flex;gap:6px;">' +
            '<button type="button" class="btn-soft" data-voice-save="' + esc(r.key) + '" style="height:30px;font-size:11.5px;padding:0 10px;">✏️ 저장</button>' +
            '<button type="button" class="btn-soft" data-voice-del="' + esc(r.key) + '" style="height:30px;font-size:11.5px;padding:0 10px;color:var(--red);">🗑️ 삭제</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('') : '<div class="ai-lead" style="text-align:center;">아직 말·글자 바꿈 규칙이 없어요.<br>음성으로 “두부 한 모”를 “두부 1모”처럼 고치면 자동으로 생겨요.</div>';
    els.rulesBody.innerHTML = '' +
      '<div class="ai-lead">질문에 답하거나 미리보기 분류를 고쳐 저장하면 여기에 자동으로 쌓여요. ⚡ 무료 OCR로 읽은 가게 이름·분류·결제수단도 저장할 때 쌓여 다음부터는 무료 OCR만으로 정확히 분류해요. 같은 규칙은 ✨ AI 정밀 분석에서도 함께 읽혀요. 직접 추가하거나 고치고 지울 수도 있어요.</div>' +
      (message ? '<div class="ai-ok">' + esc(message) + '</div>' : '') +
      '<div class="ai-card">' +
        '<div class="ai-card-title"><strong>+ 규칙 직접 추가</strong></div>' +
        '<input class="input ai-input" id="aiNewRuleTitle" placeholder="규칙 이름 (예: 이마트는 생활·마트)">' +
        '<textarea class="ai-textarea" id="aiNewRuleValue" placeholder="다음부터 이렇게 처리해: 예) 이마트 영수증은 카테고리 생활·마트로 분류"></textarea>' +
        '<button type="button" class="btn-soft accent" id="aiAddRuleBtn" style="height:36px;font-size:12.5px;">+ 규칙 추가</button>' +
      '</div>' +
      '<div class="ai-card" id="aiVoiceRulesCard">' +
        '<div class="ai-card-title"><strong>🎤 말·글자 자동 바꿈</strong><span class="ai-badge">' + voiceRules.length + '개</span></div>' +
        '<div class="ai-lead">말하거나 적은 <b>이 표현</b>을 <b>이렇게</b> 바꿔요. 음성 입력 칸에서 단어를 고치면 자동으로 쌓이고, 가족과도 함께 써요.</div>' +
        voiceCards +
        '<div class="ai-rule-item" id="aiVoiceAddCard" style="background:var(--fill);">' +
          '<div style="font-size:11.5px;font-weight:800;">+ 바꿈 규칙 직접 추가</div>' +
          '<div style="display:flex;gap:6px;align-items:center;">' +
            '<input class="input ai-input" id="aiNewVoiceFrom" placeholder="말한 표현 (예: 한 모)" aria-label="말한 표현">' +
            '<span aria-hidden="true" style="font-weight:800;color:var(--quiet);flex:0 0 auto;">→</span>' +
            '<input class="input ai-input" id="aiNewVoiceTo" placeholder="바꿀 표현 (예: 1모)" aria-label="바꿀 표현">' +
          '</div>' +
          '<button type="button" class="btn-soft accent" id="aiAddVoiceRuleBtn" style="height:36px;font-size:12.5px;">+ 바꿈 규칙 추가</button>' +
        '</div>' +
      '</div>' +
      '<div class="ai-card" id="aiFieldRouteCard">' +
        '<div class="ai-card-title"><strong>🎯 말한 내용 → 칸 분배</strong><span class="ai-badge">' + routeRules.length + '개</span></div>' +
        '<div class="ai-lead">통합 마이크로 말했을 때 <b>어느 칸에 넣을지</b> 직접 고르거나 다른 칸으로 옮겨 저장하면 여기 기억돼요. 다음부터는 같은 표현을 그 칸에 바로 담아요.</div>' +
        routeCards +
      '</div>' +
      (rules.length ? rules.map(function (r) {
        var when = r.updatedAt ? r.updatedAt.slice(0, 10) : '';
        return '<div class="ai-rule-item" data-rule-card="' + esc(r.key) + '">' +
          '<input class="input ai-input" data-rule-title="' + esc(r.key) + '" value="' + esc(r.title) + '" placeholder="규칙 이름">' +
          '<textarea class="ai-textarea" data-rule-value="' + esc(r.key) + '" placeholder="규칙 내용">' + esc(r.value) + '</textarea>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
            '<code>' + esc(r.key) + (when ? ' · ' + esc(when) : '') + '</code>' +
            '<div style="display:flex;gap:6px;">' +
              '<button type="button" class="btn-soft" data-rule-save="' + esc(r.key) + '" style="height:30px;font-size:11.5px;padding:0 10px;">저장</button>' +
              '<button type="button" class="btn-soft" data-rule-del="' + esc(r.key) + '" style="height:30px;font-size:11.5px;padding:0 10px;color:var(--red);">삭제</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }).join('') : '<div class="ai-card" style="text-align:center;"><div class="ai-lead">아직 학습된 규칙이 없어요.<br>AI 사진 입력을 쓰며 답하거나 고치면 여기에 바로 생겨요.</div></div>') +
      '<button type="button" class="btn-soft" id="aiRulesCloseBtn" style="height:42px;font-size:13.5px;">닫기</button>';

    var close = $('aiRulesCloseBtn'); if (close) close.addEventListener('click', closeRules);
    var add = $('aiAddRuleBtn');
    if (add) add.addEventListener('click', function () {
      var title = String(($('aiNewRuleTitle') && $('aiNewRuleTitle').value) || '').trim();
      var value = String(($('aiNewRuleValue') && $('aiNewRuleValue').value) || '').trim();
      if (!value) { renderRulesModal('규칙 내용을 입력해 주세요.'); return; }
      var obj = { slug: '직접_' + base36(), title: title || value.slice(0, 40), value: value, source: 'manual', updatedAt: new Date().toISOString() };
      LS.setItem(RULE_PREFIX + obj.slug, JSON.stringify(obj));
      renderRulesModal('규칙을 추가했어요.');
    });
    // 🎤 말·글자 자동 바꿈 규칙 — 추가(+) · 수정(✏️) · 삭제(🗑️)
    var at = $('aiAddVoiceRuleBtn');
    if (at) at.addEventListener('click', function () {
      var from = String(($('aiNewVoiceFrom') && $('aiNewVoiceFrom').value) || '').trim();
      var to = String(($('aiNewVoiceTo') && $('aiNewVoiceTo').value) || '').trim();
      if (!from || !to) { renderRulesModal('말한 표현과 바꿀 표현을 모두 입력해 주세요.'); return; }
      if (from === to) { renderRulesModal('바꿀 표현이 말한 표현과 같아요.'); return; }
      var Rv = window.WooriAILearningRules;
      var sv = (Rv && typeof Rv.saveVoiceReplaceRule === 'function') ? Rv.saveVoiceReplaceRule(from, to, { source: 'manual' }) : null;
      if (!sv) { renderRulesModal('바꿈 규칙을 저장하지 못했어요.'); return; }
      renderRulesModal('🎤 말·글자 바꿈 규칙을 ' + (sv.action === 'update' ? '수정' : '추가') + '했어요: “' + sv.keyword + '” → “' + sv.result + '”');
    });
    els.rulesBody.querySelectorAll('[data-voice-save]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.dataset.voiceSave;
        var fromEl = els.rulesBody.querySelector('[data-voice-from="' + cssEsc(key) + '"]');
        var toEl = els.rulesBody.querySelector('[data-voice-to="' + cssEsc(key) + '"]');
        var from = String(fromEl && fromEl.value || '').trim();
        var to = String(toEl && toEl.value || '').trim();
        if (!from || !to) { renderRulesModal('말한 표현과 바꿀 표현을 모두 입력해 주세요.'); return; }
        if (from === to) { renderRulesModal('바꿀 표현이 말한 표현과 같아요.'); return; }
        var Rv2 = window.WooriAILearningRules;
        var sv2 = (Rv2 && typeof Rv2.saveVoiceReplaceRule === 'function') ? Rv2.saveVoiceReplaceRule(from, to, { key: key, source: 'manual' }) : null;
        if (!sv2) { renderRulesModal('바꿈 규칙을 저장하지 못했어요.'); return; }
        renderRulesModal('🎤 말·글자 바꿈 규칙을 수정했어요: “' + sv2.keyword + '” → “' + sv2.result + '”');
      });
    });
    els.rulesBody.querySelectorAll('[data-voice-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.armed !== '1') {
          btn.dataset.armed = '1';
          btn.textContent = '한 번 더 누르면 삭제';
          return;
        }
        LS.removeItem(btn.dataset.voiceDel);
        renderRulesModal('🎤 말·글자 바꿈 규칙을 삭제했어요.');
      });
    });
    els.rulesBody.querySelectorAll('[data-route-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.armed !== '1') {
          btn.dataset.armed = '1';
          btn.textContent = '한 번 더 누르면 삭제';
          return;
        }
        var Rr = window.WooriAILearningRules;
        var okR = (Rr && typeof Rr.deleteFieldRouteRule === 'function') ? Rr.deleteFieldRouteRule(btn.dataset.routeDel) : false;
        if (!okR) LS.removeItem(btn.dataset.routeDel);
        renderRulesModal('🎯 칸 분배 규칙을 삭제했어요.');
      });
    });
    els.rulesBody.querySelectorAll('[data-rule-save]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.dataset.ruleSave;
        var titleEl = els.rulesBody.querySelector('[data-rule-title="' + cssEsc(key) + '"]');
        var valEl = els.rulesBody.querySelector('[data-rule-value="' + cssEsc(key) + '"]');
        var title = String(titleEl && titleEl.value || '').trim();
        var value = String(valEl && valEl.value || '').trim();
        if (!value) { renderRulesModal('규칙 내용은 비울 수 없어요. 지우려면 삭제를 눌러 주세요.'); return; }
        var old = readJsonKey(key) || {};
        var slug = key.slice(RULE_PREFIX.length);
        // 구조화 규칙(field·keyword·result·cycleMonths…)은 그대로 보존하고 이름·내용만 바꾼다
        var obj = Object.assign({}, old, { slug: slug, title: title || slug, value: value.slice(0, 300), source: old.source || 'manual', updatedAt: new Date().toISOString() });
        LS.setItem(key, JSON.stringify(obj));
        renderRulesModal('규칙을 수정했어요.');
      });
    });
    els.rulesBody.querySelectorAll('[data-rule-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.armed !== '1') {
          btn.dataset.armed = '1';
          btn.textContent = '한 번 더 누르면 삭제';
          return;
        }
        LS.removeItem(btn.dataset.ruleDel);
        renderRulesModal('규칙을 삭제했어요.');
      });
    });
  }

  function cssEsc(v) {
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(String(v));
    return String(v).replace(/["\\]/g, '\\$&');
  }

  /* ------------------------------------------------------------------
   * 6-b. 🍳 냉장고 남은 재료 → 제미나이 레시피 3가지 (리워드 광고 게이트)
   *   · 냉장고 재고(custom_, item_ 접두 키)를 읽어 유통기한 임박 재료 우선으로 정렬
   *   · 재료가 없으면 먼저 재료를 넣도록 안내
   *   · requestRewardedAd('fridge_recipe') 시청 완료 후에만 ai-assistant 로
   *     텍스트 전용 { mode: 'recipe', ingredients } 요청 → 결과 모달
   * ------------------------------------------------------------------ */
  var RECIPE_AD_PLACEMENT = 'fridge_recipe';
  var recipeBusy = false;
  var RS = null;

  function recipeJsonKey(k) { try { return JSON.parse(LS.getItem(k) || 'null'); } catch (e) { return null; } }
  function recipeDday(o) {
    if (!o || !o.expiry) return (o && (o.kind === 'no_exp' || o.zone === 'storage')) ? 99999 : null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(o.expiry));
    if (!m) return null;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var exp = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var diff = Math.round((exp - today) / 86400000);
    return isFinite(diff) ? diff : null;
  }
  function collectFridgeRecipeIngredients() {
    var out = [], seen = {};
    function push(o) {
      if (!o || o.deleted) return;
      if (o.status === 'consumed' || o.status === 'discarded' || o.status === 'cleared') return;
      var name = String(o.name || '').trim();
      if (!name) return;
      var key = normalizeName(name);
      if (seen[key]) return;
      seen[key] = 1;
      var dday = recipeDday(o);
      out.push({
        name: name,
        qty: Math.max(1, Math.floor(Number(o.qty) || 1)),
        zone: String(o.zone || 'fridge'),
        expiry: /^\d{4}-\d{2}-\d{2}$/.test(String(o.expiry || '')) ? String(o.expiry) : '',
        dday: dday,
        urgent: dday != null && dday <= 3
      });
    }
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (!k || (k.indexOf('custom_') !== 0 && k.indexOf('item_') !== 0)) continue;
      push(recipeJsonKey(k));
    }
    out.sort(function (a, b) {
      var ad = a.dday == null ? 50000 : a.dday, bd = b.dday == null ? 50000 : b.dday;
      if (ad !== bd) return ad - bd;
      return a.name.localeCompare(b.name, 'ko');
    });
    return out;
  }
  function recipeIngredientLabel(it) {
    if (it.dday == null || it.dday >= 99999) return it.name;
    if (it.dday < 0) return it.name + ' (만료 ' + Math.abs(it.dday) + '일)';
    if (it.dday === 0) return it.name + ' (D-DAY)';
    return it.name + ' (D-' + it.dday + ')';
  }

  function closeFridgeRecipe() {
    if (els.recipeBackdrop) els.recipeBackdrop.classList.remove('open');
    RS = null;
    recipeBusy = false;
    try { if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur(); } catch (e) {}
  }

  function openFridgeRecipe() {
    if (!els.recipeBackdrop) return;
    var ing = collectFridgeRecipeIngredients();
    RS = { view: 'loading', stage: 'ad', ingredients: ing, summary: '', recipes: [], error: '', usage: null, adReward: null };
    els.recipeBackdrop.classList.add('open');
    if (!ing.length) { RS.view = 'empty'; renderRecipeModal(); return; }
    renderRecipeModal();
    startRecipeRequest();
  }

  function startRecipeRequest() {
    if (!RS || recipeBusy) return;
    recipeBusy = true;
    RS.view = 'loading'; RS.stage = 'ad'; RS.error = ''; RS.recipes = []; RS.summary = '';
    renderRecipeModal();
    var p;
    try {
      if (typeof window.requestRewardedAd === 'function') p = window.requestRewardedAd(RECIPE_AD_PLACEMENT);
      else p = Promise.resolve({ rewarded: true, placement: RECIPE_AD_PLACEMENT, source: 'stub' });
    } catch (e) { p = Promise.resolve(false); }
    Promise.resolve(p).catch(function () { return { rewarded: false }; }).then(function (adRes) {
      if (!RS) { recipeBusy = false; return; }
      if (adRes === false || (adRes && adRes.rewarded === false)) {
        recipeBusy = false; RS.view = 'ad_denied'; RS.stage = ''; renderRecipeModal(); return;
      }
      RS.adReward = { placement: RECIPE_AD_PLACEMENT, source: (adRes && adRes.source) || 'stub' };
      RS.stage = 'ai';
      renderRecipeModal();
      var url = aiEndpoint();
      if (!/^https?:\/\//i.test(url)) {
        recipeBusy = false; RS.view = 'error';
        RS.error = 'AI 기능 주소(AI_FUNCTION_URL)가 설정되지 않았어요. www/config.js 를 확인해 주세요.';
        renderRecipeModal(); return;
      }
      var cfg = window.APP_CONFIG || {};
      var key = String(cfg.SUPABASE_ANON_KEY || '').trim();
      var headers = aiHeaders();
      if (key) { headers.apikey = key; headers.Authorization = 'Bearer ' + key; }
      var ctrl = null, timer = null;
      try {
        if (typeof AbortController === 'function') {
          ctrl = new AbortController();
          timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 75000);
        }
      } catch (e) {}
      var payload = {
        mode: 'recipe',
        ingredients: RS.ingredients.map(function (x) {
          return { name: x.name, qty: x.qty, zone: x.zone, expiry: x.expiry, dday: x.dday, urgent: !!x.urgent };
        }),
        deviceId: aiDeviceId(),
        personal: isPersonal() || undefined,
        personalKey: isPersonal() ? personalKey() : undefined
      };
      fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(payload), signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) {
          return res.text().then(function (txt) {
            var data = null;
            try { data = JSON.parse(txt); } catch (e) {}
            return { res: res, data: data };
          });
        })
        .then(function (r) {
          if (timer) clearTimeout(timer);
          recipeBusy = false;
          if (!RS) return;
          if (!r.res.ok || !r.data || r.data.ok !== true) {
            var code = r.data && r.data.code ? String(r.data.code) : '';
            var msg = r.data && r.data.message ? String(r.data.message) : ('HTTP ' + r.res.status);
            if (code === 'DAILY_LIMIT_EXCEEDED' || code === 'GLOBAL_DAILY_LIMIT') RS.error = msg || '오늘 AI 사용 한도를 모두 사용했어요. 내일 다시 시도해 주세요.';
            else if (code === 'NO_INGREDIENTS') RS.error = '냉장고에 등록된 재료가 없어요. 먼저 재료를 넣어 주세요.';
            else if (r.res.status === 404) RS.error = '레시피 AI 서버(ai-assistant)가 아직 배포되지 않았어요.';
            else RS.error = '레시피 추천에 실패했어요: ' + msg;
            RS.view = 'error'; renderRecipeModal(); return;
          }
          var recipes = Array.isArray(r.data.recipes) ? r.data.recipes : [];
          if (!recipes.length) { RS.view = 'error'; RS.error = '레시피를 만들지 못했어요. 다시 시도해 주세요.'; renderRecipeModal(); return; }
          RS.summary = String(r.data.summary || '');
          RS.recipes = recipes;
          RS.usage = r.data.usage || null;
          RS.view = 'result';
          renderRecipeModal();
        })
        .catch(function (err) {
          if (timer) clearTimeout(timer);
          recipeBusy = false;
          if (!RS) return;
          var m = String(err && err.message || err || '알 수 없는 오류');
          if (err && err.name === 'AbortError') m = '레시피 응답이 너무 늦어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
          else if (/Failed to fetch|NetworkError|load failed/i.test(m)) m = 'AI 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.';
          RS.view = 'error'; RS.error = m; renderRecipeModal();
        });
    });
  }

  function htmlRecipeModal() {
    var rs = RS || {};
    var ing = Array.isArray(rs.ingredients) ? rs.ingredients : [];
    var closeBtn = '<button type="button" class="btn-soft" id="fridgeRecipeCloseBtn" style="height:44px;font-size:14px;">닫기</button>';
    if (rs.view === 'empty') {
      return '' +
        '<div class="ai-step">🍳 제미나이 레시피 추천</div>' +
        '<div class="ai-card" id="fridgeRecipeEmpty">' +
          '<div class="ai-card-title"><strong>냉장고에 등록된 재료가 없어요</strong></div>' +
          '<div class="ai-lead">먼저 <b>+ 품목 추가</b>로 남은 재료(유통기한 포함)를 넣어 주시면, 제미나이가 지금 있는 재료로 만들 수 있는 레시피 3가지를 추천해 드려요.</div>' +
        '</div>' +
        '<div class="ai-btn-row">' + closeBtn + '<button type="button" class="btn-primary ai-grow" id="fridgeRecipeAddBtn" style="height:44px;font-size:14px;">+ 재료 넣으러 가기</button></div>';
    }
    if (rs.view === 'loading') {
      var stageText = (rs.stage === 'ai' || isPersonal())
        ? '제미나이가 냉장고 재료로 레시피 3가지를 만들고 있어요…'
        : '📺 광고 시청을 확인하고 있어요…';
      var stageSub = (rs.stage === 'ai' || isPersonal())
        ? '보유 재료 ' + ing.length + '가지 기준 · 유통기한 임박 재료 우선 · 보통 10~20초 걸려요'
        : '광고를 끝까지 보시면 레시피 추천이 시작돼요';
      return '' +
        '<div class="ai-step">🍳 제미나이 레시피 추천 <span class="ai-badge ai">Gemini</span></div>' +
        '<div class="ai-center" id="fridgeRecipeLoading">' +
          '<div class="ai-spinner"></div>' +
          '<div style="font-size:14px;font-weight:800;">' + esc(stageText) + '</div>' +
          '<div class="ai-lead" style="margin-top:6px;">' + esc(stageSub) + '</div>' +
        '</div>';
    }
    if (rs.view === 'ad_denied') {
      return '' +
        '<div class="ai-step">🍳 제미나이 레시피 추천</div>' +
        '<div class="ai-summary" id="fridgeRecipeAdDenied">광고를 끝까지 보지 않으면 레시피 추천을 받을 수 없어요. 📺 광고 1편을 끝까지 본 뒤 다시 눌러 주세요.</div>' +
        '<div class="ai-btn-row">' + closeBtn + '<button type="button" class="btn-primary ai-grow" id="fridgeRecipeRetryBtn" style="height:44px;font-size:14px;">📺 광고 1편 보고 추천받기</button></div>';
    }
    if (rs.view === 'error') {
      return '' +
        '<div class="ai-step">🍳 제미나이 레시피 추천</div>' +
        '<div class="ai-error" id="fridgeRecipeError">' + esc(rs.error || '레시피 추천에 실패했어요.') + '</div>' +
        '<div class="ai-btn-row">' + closeBtn + '<button type="button" class="btn-primary ai-grow" id="fridgeRecipeRetryBtn" style="height:44px;font-size:13.5px;">🔄 다시 시도 (📺 광고 1편)</button></div>';
    }
    // result
    var urgentCount = ing.filter(function (x) { return x.urgent; }).length;
    var ingPreview = ing.slice(0, 12).map(recipeIngredientLabel).join(', ') + (ing.length > 12 ? ' 외 ' + (ing.length - 12) + '가지' : '');
    var recipes = Array.isArray(rs.recipes) ? rs.recipes : [];
    return '' +
      '<div class="ai-step">🍳 제미나이 레시피 추천</div>' +
      '<div class="ai-summary" id="fridgeRecipeSummary">' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">' +
          '<span class="ai-badge ai">✨ Gemini 레시피 ' + recipes.length + '가지</span>' +
          '<span class="ai-badge">보유 재료 ' + ing.length + '가지</span>' +
          (urgentCount ? '<span class="ai-badge warn">🔥 임박 재료 ' + urgentCount + '가지 우선</span>' : '') +
        '</div>' +
        esc(rs.summary || '냉장고 재료로 만들 수 있는 레시피예요.') +
      '</div>' +
      '<div class="ai-lead" id="fridgeRecipeUsedIngredients"><b>읽어온 재료:</b> ' + esc(ingPreview) + '</div>' +
      recipes.map(function (r, i) {
        var ings = Array.isArray(r.ingredients) ? r.ingredients : [];
        var steps = Array.isArray(r.steps) ? r.steps : [];
        return '<div class="ai-card fridge-recipe-card" data-recipe-index="' + i + '">' +
          '<div class="ai-card-title" style="align-items:flex-start;"><div><span class="ai-step">레시피 ' + (i + 1) + '</span><div><strong>' + esc(r.name || ('레시피 ' + (i + 1))) + '</strong></div></div>' +
            (r.time ? '<span class="ai-badge">⏱ ' + esc(r.time) + '</span>' : '') + '</div>' +
          (ings.length ? '<div class="ai-rule-list" data-recipe-ingredients="1">' + ings.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</div>' : '') +
          (steps.length ? '<ol class="fridge-recipe-steps">' + steps.map(function (s) { return '<li>' + esc(String(s).replace(/^\s*\d+[.)]\s*/, '')) + '</li>'; }).join('') + '</ol>' : '') +
          (r.tip ? '<div class="ai-lead">💡 ' + esc(r.tip) + '</div>' : '') +
        '</div>';
      }).join('') +
      '<div class="ai-lead">✨ 제미나이가 생성한 결과예요. 실제 조리 전에 재료 상태(유통기한·변질 여부)를 꼭 확인해 주세요.</div>' +
      '<div class="ai-btn-row">' + closeBtn + '<button type="button" class="btn-primary ai-grow" id="fridgeRecipeRetryBtn" style="height:44px;font-size:13px;">🔄 다른 레시피 (📺 광고 1편)</button></div>';
  }

  function renderRecipeModal() {
    if (!els.recipeBody || !RS) return;
    els.recipeBody.innerHTML = htmlRecipeModal();
    bindRecipeModal();
  }

  function bindRecipeModal() {
    var close = $('fridgeRecipeCloseBtn'); if (close) close.addEventListener('click', closeFridgeRecipe);
    var retry = $('fridgeRecipeRetryBtn'); if (retry) retry.addEventListener('click', function () { startRecipeRequest(); });
    var add = $('fridgeRecipeAddBtn');
    if (add) add.addEventListener('click', function () {
      closeFridgeRecipe();
      try { if (window.WooriAIApp && typeof window.WooriAIApp.switchHub === 'function') window.WooriAIApp.switchHub('fridge'); } catch (e) {}
      setTimeout(function () { var b = $('openFridgeAddBtn'); if (b) b.click(); }, 80);
    });
  }

  /* ------------------------------------------------------------------
   * 7. 시작
   * ------------------------------------------------------------------ */
  /* ================================================================
   * 🧾 v2.0.10 — 스캔 가드 연동 (#24·#25 · #10 · #22)
   *    · 바코드 DB 이름 우선 · 외계어/과거 소비기한 기본 체크 해제 · 나중에 온 영수증 재고 중복 0
   *    · 미저장 스캔 자동 임시저장 + 재실행 복구 1줄 카드 · 영수증 [나중에 다시 묻기] 1회 재질문
   * ================================================================ */
  /** 바코드/기억 DB 에서 동기로 상품명 찾기 (내 기억 → 학습 캐시 → 정답 사전 → 다이소) */
  function syncBarcodeNameOf(code) {
    try {
      var BR = window.WooriBarcodeRules; if (!BR || !code) return '';
      var c = String(code).replace(/\D/g, ''); if (!c) return '';
      var hit = null;
      try { if (BR.myBarcodeGet) hit = BR.myBarcodeGet(c); } catch (e0) {}
      if (hit && hit.name) return String(hit.name);
      try { if (BR.cacheGet) hit = BR.cacheGet(c); } catch (e1) {}
      if (hit && hit.name) return String(hit.name);
      try { if (BR.pinnedAnswerGet) hit = BR.pinnedAnswerGet(c); } catch (e2) {}
      if (hit && hit.name) return String(hit.name);
      if (hit && hit.item && hit.item.name) return String(hit.item.name);
      try { if (BR.daisoGet) hit = BR.daisoGet(c); } catch (e3) {}
      if (hit && hit.name) return String(hit.name);
    } catch (e) {}
    return '';
  }
  /** 다중 체크 목록: ① 바코드 DB 이름 우선 ② 외계어·자모 깨짐 필터 ③ 오늘 이전 과거 소비기한 기본 체크 해제 */
  function sanitizeScanActions(actions) {
    var G = window.WooriScanGuard; if (!G || !Array.isArray(actions)) return;
    var today = G.todayIso();
    var multi = !!(S.result && (S.result.liveScanMulti || S.result.liveScanContinue));
    actions.forEach(function (a) {
      if (!a || !a.data) return;
      if (a.kind !== 'fridge_item' && a.kind !== 'pantry_item' && a.kind !== 'med_item') return;
      var d = a.data;
      if (d.barcode) {
        var nmSrc0 = String(a._nameSource || d.nameSource || '');
        var badName0 = !d.name || (nmSrc0 !== 'manual' && nmSrc0 !== 'voice' && G.isGarbageName(d.name));
        if (badName0) { var bn = syncBarcodeNameOf(d.barcode); if (bn && bn !== d.name) { d.name = bn; a.title = bn; a._barcodeNameFixed = true; } }
      }
      if (!multi) return;
      var src = String(a._nameSource || d.nameSource || '');
      if (src !== 'manual' && src !== 'voice' && d.name && G.isGarbageName(d.name)) { a._garbageName = true; a._include = false; }
      var ex = String(d.expiry || '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(ex) && ex < today) { a._pastExpiry = true; a._include = false; }
    });
  }
  /** 나중에 등록한 영수증 ↔ 오늘 이미 저장한 냉장·팬트리 상품이 같으면 재고는 새로 넣지 않는다 (중복 등록 0) */
  function dedupeReceiptStock(actions, res) {
    var G = window.WooriScanGuard; if (!G || !Array.isArray(actions)) return [];
    var hasTx = actions.some(function (a) { return a && a.kind === 'tx'; });
    if (!hasTx) return [];
    var removed = [];
    for (var i = actions.length - 1; i >= 0; i--) {
      var a = actions[i];
      if (!a || !a.data || ['fridge_item', 'pantry_item', 'med_item'].indexOf(a.kind) < 0) continue;
      var hit = null; try { hit = G.matchTodayStock(a.data.name, a.data.barcode); } catch (e) {}
      if (hit) { removed.unshift({ name: a.data.name || '', matched: hit.name }); actions.splice(i, 1); }
    }
    if (removed.length) {
      S.receiptStockMatched = removed;
      var txt = removed.map(function (x) { return '‘' + x.matched + '’'; }).join(', ');
      res.summary = (String(res.summary || '').trim() ? String(res.summary).trim() + ' · ' : '') + '🧾 오늘 이미 등록한 ' + txt + ' 상품이에요 — 재고 중복 등록 0건 · 가계부 지출만 추가했어요';
    }
    return removed;
  }
  /** 미저장 스캔·AI 등록을 기기 로컬에 자동 임시저장 (#25) — 정상 저장 시 saveAll 에서 즉시 삭제 */
  function scanDraftAutosaveNow() {
    try {
      var G = window.WooriScanGuard; if (!G) return false;
      if (!S || ['preview', 'confirm_one', 'multi_check', 'questions', 'ocr_low'].indexOf(S.view) < 0) return false;
      if (!Array.isArray(S.actions) || !S.actions.length) return false;
      var hasPending = S.actions.some(function (a) { return a && a.data && ['fridge_item', 'pantry_item', 'med_item', 'tx'].indexOf(a.kind) >= 0; });
      if (!hasPending) return false;
      var th = ''; for (var i = 0; i < (S.images || []).length; i++) { var im = S.images[i]; if (im && im.thumb) { th = im.thumb; break; } }
      return G.draftSaveActions(S.actions, { ask: G.askGet(), thumb: th, title: (S.result && S.result.summary) || '', receiptItems: (S.result && S.result.parsed && S.result.parsed.receiptItems) || [] });
    } catch (e) { return false; }
  }
  /** 🧾 [나중에 다시 묻기]를 골랐을 때만: 상품 저장 직후 "영수증도 등록하실 건가요?" 1회 재질문 */
  function buildReceiptLaterOffer(applied) {
    try {
      var G = window.WooriScanGuard; var ask = G ? G.askGet() : '';
      if (ask !== 'later') return null;
      var kinds = (applied || []).map(function (x) { return x && x.kind; });
      if (kinds.indexOf('tx') >= 0) return null;
      var hasProd = kinds.some(function (k) { return k === 'fridge_item' || k === 'pantry_item' || k === 'med_item'; });
      if (!hasProd) return null;
      return { items: (applied || []).filter(function (x) { return x && ['fridge_item', 'pantry_item', 'med_item'].indexOf(x.kind) >= 0; }).length };
    } catch (e) { return null; }
  }
  /** 🛟 재실행·복귀 시 미저장 임시저장(24시간 이내) 1줄 복구 카드 */
  function showScanDraftCard(o) {
    o = o || {};
    var G = window.WooriScanGuard;
    var el = document.getElementById('pjsScanDraftCard');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pjsScanDraftCard';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:8px;right:8px;top:calc(8px + env(safe-area-inset-top, 0px));z-index:2147482000;display:flex;align-items:center;gap:6px;background:#0f2e24;color:#e8fff5;border:1px solid #2E9E7E;border-radius:14px;padding:8px 10px;box-shadow:0 8px 22px rgba(0,0,0,.28);font-family:inherit;font-size:12px;font-weight:800;line-height:1.35;box-sizing:border-box;';
      document.body.appendChild(el);
    }
    el.innerHTML = '';
    var msg = document.createElement('span'); msg.id = 'pjsScanDraftCardMsg'; msg.style.cssText = 'flex:1 1 auto;min-width:0;word-break:keep-all;';
    el.appendChild(msg);
    if (o.expired) {
      msg.textContent = '⏰ 아까 찍어 둔 스캔 상품이 24시간을 넘어 자동 만료됐어요.';
      var okb = document.createElement('button'); okb.type = 'button'; okb.id = 'pjsScanDraftExpiredOk'; okb.textContent = '확인';
      okb.style.cssText = 'flex:0 0 auto;height:32px;border-radius:10px;border:0;background:#2E9E7E;color:#fff;font-family:inherit;font-size:12px;font-weight:800;padding:0 10px;cursor:pointer;';
      okb.onclick = function () { try { G.draftClear(); } catch (e) {} try { el.remove(); } catch (e2) {} };
      el.appendChild(okb);
      return;
    }
    var d = o.draft;
    msg.textContent = '아까 찍어 둔 상품 ' + d.items.length + '개가 저장 안 됐어요. 이어서 저장할까요?';
    var keep = document.createElement('button'); keep.type = 'button'; keep.id = 'pjsScanDraftResume'; keep.textContent = '이어서 저장';
    keep.style.cssText = 'flex:0 0 auto;height:32px;border-radius:10px;border:0;background:#2E9E7E;color:#fff;font-family:inherit;font-size:12px;font-weight:800;padding:0 10px;cursor:pointer;white-space:nowrap;';
    keep.onclick = function () { try { restoreScanDraft(); } catch (e) {} };
    var drop = document.createElement('button'); drop.type = 'button'; drop.id = 'pjsScanDraftDrop'; drop.textContent = '버리기';
    drop.style.cssText = 'flex:0 0 auto;height:32px;border-radius:10px;border:1px solid rgba(148,163,184,.5);background:#243044;color:#fff;font-family:inherit;font-size:12px;font-weight:800;padding:0 10px;cursor:pointer;white-space:nowrap;';
    drop.onclick = function () { try { G.draftClear(); } catch (e) {} try { el.remove(); } catch (e2) {} };
    el.appendChild(keep); el.appendChild(drop);
  }
  function scanDraftCardCheck() {
    try {
      var G = window.WooriScanGuard; if (!G) return null;
      var old = document.getElementById('pjsScanDraftCard');
      var modalOpen = !!(els.aiBackdrop && els.aiBackdrop.classList.contains('open'));
      if (modalOpen) { if (old) old.remove(); return null; }
      var raw = null; try { raw = localStorage.getItem(G.DRAFT_KEY); } catch (e0) {}
      var d = G.draftLoad();
      if (!d || !d.items || !d.items.length) {
        if (old) old.remove();
        if (raw) showScanDraftCard({ expired: true });
        return null;
      }
      showScanDraftCard({ draft: d });
      return d;
    } catch (e) { return null; }
  }
  function restoreScanDraft() {
    var G = window.WooriScanGuard; var d = G && G.draftLoad(); if (!d || !d.items.length) return false;
    var acts = d.items.map(function (it) {
      return { kind: it.kind, tab: it.tab || '', title: it.title || (it.data && (it.data.name || it.data.title)) || '', data: it.data || {}, _include: it.checked !== false, _restored: true };
    });
    openAssistant();
    S.actions = acts;
    S.result = { summary: '📥 아까 찍어 둔 상품 ' + acts.length + '개를 불러왔어요 — 내용을 확인하고 [확인 및 저장]을 눌러 주세요.', actions: acts, source: 'restore', parsed: {} };
    S.view = 'preview'; S.mcEditing = null; S.error = ''; S.receiptLaterOffer = null;
    renderModal();
    try { var el = document.getElementById('pjsScanDraftCard'); if (el) el.remove(); } catch (e) {}
    return true;
  }
  /** #10 — 지금 실패 화면이 어떤 사진 문맥인지 (영수증 / 상품 / 일반) */
  function ocrContextOf(res) {
    try {
      var txt = String((res && res.ocrText) || S.ocrText || '');
      var p = (res && res.parsed) || {};
      if ((res && (res.liveScanReceipt || res.receiptOnly)) || (p.receiptItems && p.receiptItems.length) || (p.receiptItemCounts && p.receiptItemCounts.total > 0)) return 'receipt';
      if (/\d[\d,]{2,}\s*원|[\d,]{4,}\s*원\s*$/m.test(txt) && /(합계|총액|결제금액|승인|가맹점|카드|영수증|매출전표)/.test(txt)) return 'receipt';
      if ((res && (res.labelInfo || res.cosmetic || res.barcodeUnregistered || res.confirmedBy === 'live_scan_triple')) || p.labelInfo || (p && p.cosmetic)) return 'product';
      if (/(소비\s*기한|유통\s*기한|사용\s*기한|EXP|MFG|제품명|내용량|원재료|유통전문|개봉\s*후|영양정보)/i.test(txt)) return 'product';
      if (S.result && (S.result.actions || []).some(function (a) { return a && (a.kind === 'fridge_item' || a.kind === 'pantry_item' || a.kind === 'med_item'); })) return 'product';
    } catch (e) {}
    return 'general';
  }

  function init() {
    injectStyles();
    ensureModals();
    ensureButtons();
    S = initialState();
    // 기기 ID(Android ID) 확보 → 서버에서 이 기기의 평생 무료 체험 잔여량을 확인 (전용판은 무제한이라 건너뜀)
    try {
      if (!isPersonal()) refreshDeviceIdentity().then(function () { return syncTrialFromServer(true); });
    } catch (e) {}
    // 🛟 v2.0.10 (#25) — 재실행·복귀 시 미저장 스캔 임시저장 복구 카드 확인
    try {
      window.__pjsScanDraftCheck = scanDraftCardCheck;
      document.addEventListener('visibilitychange', function () { if (document.visibilityState !== 'hidden') setTimeout(scanDraftCardCheck, 150); });
      window.addEventListener('pageshow', function () { setTimeout(scanDraftCardCheck, 150); });
      setTimeout(scanDraftCardCheck, 700);
    } catch (eSdI) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // 테스트·확장용
  window.WooriRecipe = {
    open: openFridgeRecipe,
    close: closeFridgeRecipe,
    retry: function () { if (RS) startRecipeRequest(); },
    isOpen: function () { return !!(els.recipeBackdrop && els.recipeBackdrop.classList.contains('open')); },
    state: function () { return RS; },
    collectIngredients: collectFridgeRecipeIngredients,
    placement: RECIPE_AD_PLACEMENT
  };

  /* ------------------------------------------------------------------
   * 🤖 [AI에게 묻기] — 감자 말풍선 안에서 바로 우리집 실시간 데이터를 읽어 질문에 답한다 (2026-12-28)
   *   · quick-record(사진·캡처 자동 입력) 시트를 타지 않고 mode:"ask" 로 ai-assistant 에만 물어본다
   *   · 서버에는 질문·실시간 요약 데이터(context)·학습 규칙만 보내고, 답·동의어·질문 의도를 돌려받는다
   *   · 반환값의 synonyms/intent 는 단어·질문 의도 학습에만 쓰며, 개수·금액·개인정보는 서버에서도 걸러진다
   * ------------------------------------------------------------------ */
  function askAssistant(question, ctx) {
    var q = String(question == null ? '' : question).trim();
    if (!q) return Promise.reject(new Error('질문이 비어 있어요.'));
    var url = aiEndpoint();
    if (!/^https?:\/\//i.test(url)) return Promise.reject(new Error('AI 기능 주소(AI_FUNCTION_URL)가 설정되지 않았어요.'));
    var payload = {
      mode: 'ask',
      question: q.slice(0, 300),
      context: ctx || buildContext(),
      rules: readRulesForPrompt(),
      deviceId: aiDeviceId(),
      personal: isPersonal() || undefined,
      personalKey: isPersonal() ? personalKey() : undefined
    };
    var ctrl = null, timer = null;
    try {
      if (typeof AbortController === 'function') {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 60000);
      }
    } catch (e) {}
    return fetch(url, { method: 'POST', headers: aiHeaders(), body: JSON.stringify(payload), signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) { return res.text().then(function (txt) { var d = null; try { d = JSON.parse(txt); } catch (e) {} return { res: res, data: d, txt: txt }; }); })
      .then(function (r) {
        if (timer) clearTimeout(timer);
        if (!r.res.ok || !r.data || r.data.ok !== true) {
          var code = r.data && r.data.code ? String(r.data.code) : '';
          var msg = r.data && r.data.message ? String(r.data.message) : ('HTTP ' + r.res.status);
          var e0;
          if (code === 'DAILY_LIMIT_EXCEEDED') e0 = new Error('이 기기에서 오늘 AI 질문 한도를 다 사용했어요. 내일 다시 이용해 주세요.');
          else if (code === 'GLOBAL_DAILY_LIMIT') e0 = new Error('오늘 AI 사용량이 한도에 도달했어요. 잠시 후 다시 시도해 주세요.');
          else if (code === 'MODEL_OUTPUT_ERROR') e0 = new Error('AI가 답을 정리하지 못했어요. 같은 질문으로 한 번 더 물어봐 주세요.');
          else if (code === 'MISSING_API_KEY') e0 = new Error('AI 서버에 키가 아직 연결되지 않았어요. 지금은 0원 두뇌로 답할 수 있는 질문만 답할 수 있어요.');
          else e0 = new Error(msg || 'AI가 답하지 못했어요.');
          e0.code = code;
          throw e0;
        }
        var d = r.data;
        return {
          ok: true, provider: d.provider || '', answer: String(d.answer || ''), kind: String(d.kind || ''),
          intent: String(d.intent || ''), intentKeyword: String(d.intentKeyword || ''),
          term: String(d.term || ''), matched: String(d.matched || ''),
          synonyms: (Array.isArray(d.synonyms) ? d.synonyms : []).filter(function (x) { return x && x.from && x.to; }).slice(0, 5),
          model: d.model || ''
        };
      }, function (err) { if (timer) clearTimeout(timer); throw err; });
  }

  window.WooriAssistant = {
    open: openAssistant,
    ask: askAssistant,
    openWithFile: openAssistantWithFile,
    openWithNoteAndFile: openAssistantWithNoteAndFile,
    openWithText: openAssistantWithText,
    close: closeAssistant,
    rules: openRules,
    closeRules: closeRules,
    runOcr: runFreeOcr,
    openManualEntry: openManualEntry,
    confirmAi: openAiConfirm,
    closeAiConfirm: closeAiConfirm,
    creditsSnapshot: aiCreditSnapshot,
    state: function () { return S; },
    credits: function () {
      var u = dailyUsage();
      return {
        balance: creditBalance(), dailyUsed: u.count, dailyLimit: AI_DAILY_LIMIT,
        maxPhotos: AI_MAX_PHOTOS, adReward: AI_AD_REWARD_CREDITS, trialCredits: AI_TRIAL_CREDITS,
        freeTrialCredits: FREE_TRIAL_CREDITS, trialRemaining: trialBalance(),
        deviceId: aiDeviceId(), deviceSource: (function () { try { return LS.getItem(AI_DEVICE_SRC_KEY) || 'fallback'; } catch (e) { return 'fallback'; } })(),
        placement: AI_AD_PLACEMENT
      };
    },
    syncTrial: function () { return syncTrialFromServer(true); },
    deviceId: aiDeviceId,
    watchAd: function () { return watchRewardedAdForCredit(); },
    buildRulesToLearn: function () { return buildRulesToLearn(); },
    validate: function (actions) { return validateActions(actions); },
    // 테스트·확장용 (UI를 거치지 않고 같은 저장 로직을 재사용할 때)
    _internals: {
      validateActions: validateActions,
      isLowConfidenceOcr: isLowConfidenceOcr,
      isDifferentFoodProduct: isDifferentFoodProduct,
      findExistingMatchForAction: findExistingMatchForAction,
      applyOne: applyOne,
      persistRules: persistRules,
      buildRulesToLearn: buildRulesToLearn,
      buildContext: buildContext,
      convertActionTab: convertActionTab,
      readRulesForPrompt: readRulesForPrompt,
      isOneTimeStockAction: isOneTimeStockAction,
      sanityCheckActions: sanityCheckActions,
      recordLastCapture: recordLastCapture,
      recordLastSaved: recordLastSaved,
      reorgPendingPreview: reorgPendingPreview,
      mergeSimilarActions: mergeSimilarActions,
      normalizeRecognizedActions: normalizeRecognizedActions,
      renderModal: renderModal,
      finishOcrResult: finishOcrResult,
      isPlaceholderItemName: isPlaceholderItemName,
      verifiedClueBlock: verifiedClueBlock,
      goalDirectiveBlock: goalDirectiveBlock,
      parseLearnTagNote: parseLearnTagNote,
      absorbLearnTag: absorbLearnTag,
      receiptVerifyHtml: receiptVerifyHtml,
      recoverActionFromSummary: recoverActionFromSummary,
      attachNameClearButtons: attachNameClearButtons
    }
  };
})();
