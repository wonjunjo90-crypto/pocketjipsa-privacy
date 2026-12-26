/* ============================================================
 * 포켓집사 — 📄 6종 문서 0원 자동 읽기 (2026-12-26)
 * ------------------------------------------------------------
 *  · PDF            : Android PocketPdfOcr(PdfRenderer) 로 각 페이지(최대 20쪽) 비트맵 → 기존 0원 OCR
 *                     (웹 테스트·PC: JS 폴백으로 PDF 안의 텍스트 스트림 추출 / plugin mock 지원)
 *  · 엑셀 .xlsx/.xls : ZIP+XML 직접 해석(DecompressionStream · 추가 라이브러리 0MB) → 행 일괄
 *  · CSV            : 따옴표 지원 CSV 파서 → 행 일괄
 *  · HTML .html/.htm : 카드사·은행 이메일 명세서 표 → 텍스트 일괄
 *  · TXT            : 카카오톡 내보내기·메모 지출 목록
 *  · HWPX / DOCX    : ZIP 내부 XML(Contents/section*.xml · word/document.xml) 안전 추출
 *  · 모든 처리는 폰 안에서만(0원 · API 호출 0 · 파일은 서버로 보내지 않음)
 * ============================================================ */
(function () {
  'use strict';

  var MAX_PDF_PAGES = 20;

  function extOf(name) {
    var m = /\.([A-Za-z0-9]+)$/.exec(String(name || '').trim());
    return m ? m[1].toLowerCase() : '';
  }
  function kindOf(fileOrName) {
    var name = typeof fileOrName === 'string' ? fileOrName : (fileOrName && fileOrName.name) || '';
    var type = typeof fileOrName === 'string' ? '' : String((fileOrName && fileOrName.type) || '');
    var e = extOf(name);
    if (e === 'pdf' || type === 'application/pdf') return 'pdf';
    if (e === 'xlsx') return 'xlsx';
    if (e === 'xls') return 'xls';
    if (e === 'csv') return 'csv';
    if (e === 'html' || e === 'htm' || type === 'text/html') return 'html';
    if (e === 'txt' || type === 'text/plain') return 'txt';
    if (e === 'hwpx') return 'hwpx';
    if (e === 'docx') return 'docx';
    return '';
  }
  function isDocFile(fileOrName) { return !!kindOf(fileOrName); }
  function isImageFile(file) {
    if (!file) return false;
    var e = extOf(file.name || '');
    return /^image\//i.test(file.type || '') || /^(jpg|jpeg|png|webp|gif|bmp|heic|heif)$/.test(e);
  }
  var DOC_ACCEPT = 'image/*,.pdf,application/pdf,.xlsx,.xls,.csv,.html,.htm,.txt,.hwpx,.docx';

  function readBuffer(file) {
    if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('파일을 읽지 못했어요')); };
      r.readAsArrayBuffer(file);
    });
  }
  function readDataUrl(file) {
    if (file && typeof file.arrayBuffer === 'function') {
      return file.arrayBuffer().then(function (ab) {
        var bytes = new Uint8Array(ab), chunks = [], step = 0x8000;
        for (var i = 0; i < bytes.length; i += step) chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + step)));
        return 'data:' + (file.type || 'application/octet-stream') + ';base64,' + btoa(chunks.join(''));
      });
    }
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = function () { reject(new Error('파일을 읽지 못했어요')); };
      r.readAsDataURL(file);
    });
  }
  function decodeText(buf) {
    var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    // BOM
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return new TextDecoder('utf-8').decode(bytes.subarray(3));
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    try {
      var u = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      // 깨진 글자()가 많으면 EUC-KR 로 재시도 (한국 카드사 CSV·HTML)
      var bad = (u.match(/\uFFFD/g) || []).length;
      if (bad > Math.max(2, u.length * 0.01)) {
        try { var k = new TextDecoder('euc-kr').decode(bytes); if ((k.match(/\uFFFD/g) || []).length < bad) return k; } catch (e0) {}
      }
      return u;
    } catch (e) { return ''; }
  }
  function decodeEntities(s) {
    return String(s || '')
      .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
      .replace(/&#x([0-9a-f]+);/gi, function (_, h) { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return ''; } })
      .replace(/&#(\d+);/g, function (_, d) { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return ''; } });
  }

  /* ---------- ZIP (xlsx·xls(일부)·hwpx·docx 공용) ---------- */
  function inflateRaw(u8) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('no_decompress'));
    try {
      var ds = new DecompressionStream('deflate-raw');
      var stream = new Blob([u8]).stream().pipeThrough(ds);
      return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
    } catch (e) { return Promise.reject(e); }
  }
  function inflateZlib(u8) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('no_decompress'));
    try {
      var ds = new DecompressionStream('deflate');
      var stream = new Blob([u8]).stream().pipeThrough(ds);
      return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
    } catch (e) { return Promise.reject(e); }
  }
  function unzip(ab) {
    var bytes = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // EOCD 찾기 (뒤쪽부터)
    var eocd = -1;
    var start = Math.max(0, bytes.length - 65557);
    for (var i = bytes.length - 22; i >= start; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error('zip_not_found'));
    var total = dv.getUint16(eocd + 10, true);
    var cdOff = dv.getUint32(eocd + 16, true);
    var entries = {};
    var p = cdOff;
    var jobs = [];
    for (var n = 0; n < total; n++) {
      if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true);
      var compSize = dv.getUint32(p + 20, true);
      var nameLen = dv.getUint16(p + 28, true);
      var extraLen = dv.getUint16(p + 30, true);
      var commLen = dv.getUint16(p + 32, true);
      var localOff = dv.getUint32(p + 42, true);
      var name = new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commLen;
      if (nameLen <= 0) continue;
      if (localOff + 30 > bytes.length) continue;
      var lNameLen = dv.getUint16(localOff + 26, true);
      var lExtraLen = dv.getUint16(localOff + 28, true);
      var dataStart = localOff + 30 + lNameLen + lExtraLen;
      var data = bytes.subarray(dataStart, dataStart + compSize);
      (function (nm, m, d) {
        if (m === 0) { entries[nm] = Promise.resolve(d); }
        else if (m === 8) { entries[nm] = inflateRaw(d).catch(function () { return new Uint8Array(0); }); }
        else { entries[nm] = Promise.resolve(new Uint8Array(0)); }
        jobs.push(entries[nm]);
      })(name, method, data);
    }
    return Promise.all(jobs).then(function () { return entries; });
  }
  function entryText(entries, name) {
    if (!entries[name]) return Promise.resolve('');
    return entries[name].then(function (u8) { return decodeText(u8); });
  }

  /* ---------- CSV ---------- */
  function parseCsv(text) {
    var src = String(text || '').replace(/^\uFEFF/, '');
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < src.length; i++) {
      var c = src[i];
      if (q) {
        if (c === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur.trim()); cur = ''; }
      else if (c === '\n') { row.push(cur.trim()); cur = ''; if (row.some(function (x) { return x !== ''; })) rows.push(row); row = []; }
      else if (c === '\r') { /* skip */ }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur.trim()); if (row.some(function (x) { return x !== ''; })) rows.push(row); }
    return rows;
  }
  function rowsToText(rows) { return (rows || []).map(function (r) { return (r || []).join(' | '); }).join('\n'); }

  /* ---------- HTML ---------- */
  function parseHtml(text) {
    var s = String(text || '');
    s = s.replace(/<!--[\s\S]*?-->/g, ' ');
    s = s.replace(/<(script|style|head|noscript)\b[\s\S]*?<\/\1>/gi, ' ');
    s = s.replace(/<\s*br\s*\/?>/gi, '\n');
    s = s.replace(/<\/(p|div|tr|li|h[1-6]|table|section)>/gi, '\n');
    s = s.replace(/<\/(td|th)>/gi, ' | ');
    s = s.replace(/<[^>]+>/g, ' ');
    s = decodeEntities(s);
    s = s.replace(/[ \t\u00A0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n');
    return s.trim();
  }

  /* ---------- XLSX (ZIP+XML) ---------- */
  function colToIndex(col) {
    var s = String(col || '').toUpperCase(), n = 0;
    for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return Math.max(0, n - 1);
  }
  function excelSerialToDate(num) {
    var n = Number(num);
    if (!(n > 20000 && n < 80000)) return '';
    var ms = Math.round((n - 25569) * 86400 * 1000);
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }
  function parseSheetXml(xml, shared) {
    var rows = [];
    var rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g, rm;
    while ((rm = rowRe.exec(xml)) && rows.length < 5000) {
      var rxml = rm[1];
      var cells = [];
      var cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm;
      while ((cm = cellRe.exec(rxml))) {
        var attrs = cm[1] || '', body = cm[2] || '';
        var refM = /\br="([A-Z]+)\d+"/.exec(attrs);
        var tM = /\bt="([^"]+)"/.exec(attrs);
        var idx = refM ? colToIndex(refM[1]) : cells.length;
        var type = tM ? tM[1] : '';
        var val = '';
        if (type === 'inlineStr') {
          var tm = /<t\b[^>]*>([\s\S]*?)<\/t>/g, tt;
          while ((tt = tm.exec(body))) val += decodeEntities(tt[1]);
        } else {
          var vm = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
          var raw = vm ? decodeEntities(vm[1]).trim() : '';
          if (type === 's') val = shared[Number(raw)] || '';
          else if (type === 'str') val = raw;
          else if (type === 'b') val = raw === '1' ? 'TRUE' : 'FALSE';
          else val = raw;
        }
        while (cells.length < idx) cells.push('');
        cells[idx] = val;
      }
      if (cells.some(function (x) { return String(x || '').trim() !== ''; })) rows.push(cells);
    }
    return rows;
  }
  function parseXlsx(ab) {
    return unzip(ab).then(function (entries) {
      var sharedP = entryText(entries, 'xl/sharedStrings.xml').then(function (xml) {
        var out = [];
        if (!xml) return out;
        var siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g, m;
        while ((m = siRe.exec(xml))) {
          var tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g, tm, s = '';
          while ((tm = tRe.exec(m[1]))) s += decodeEntities(tm[1]);
          out.push(s);
        }
        return out;
      });
      var sheetNames = Object.keys(entries).filter(function (k) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(k); }).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
      return sharedP.then(function (shared) {
        var chain = Promise.resolve([]);
        sheetNames.forEach(function (sn) {
          chain = chain.then(function (all) {
            return entryText(entries, sn).then(function (xml) {
              var rows = parseSheetXml(xml || '', shared);
              // 날짜 열(헤더에 일·날짜 포함)의 엑셀 시리얼 숫자는 YYYY-MM-DD 로
              if (rows.length > 1) {
                var hdr = rows[0];
                hdr.forEach(function (h, ci) {
                  if (/(일|날짜|일자)/.test(String(h || ''))) {
                    for (var r = 1; r < rows.length; r++) {
                      if (/^\d{5}(\.\d+)?$/.test(String(rows[r][ci] || '').trim())) {
                        var iso = excelSerialToDate(rows[r][ci]);
                        if (iso) rows[r][ci] = iso;
                      }
                    }
                  }
                });
              }
              return all.concat(rows);
            });
          });
        });
        return chain.then(function (rows) { return { rows: rows, text: rowsToText(rows) }; });
      });
    });
  }

  /* ---------- XLS 폴백 (HTML/SpreadsheetML 로 저장된 .xls 또는 문자열 추출) ---------- */
  function parseXls(ab) {
    var bytes = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
    var head = decodeText(bytes.subarray(0, 2048)).trim();
    if (/^</.test(head) || /<table|<Workbook|<html/i.test(head)) {
      var all = decodeText(bytes);
      var rows = [];
      var trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, m;
      while ((m = trRe.exec(all))) {
        var cells = [], tdRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi, tm;
        while ((tm = tdRe.exec(m[1]))) cells.push(decodeEntities(tm[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim());
        if (cells.length) rows.push(cells);
      }
      if (rows.length) return Promise.resolve({ rows: rows, text: rowsToText(rows) });
      return Promise.resolve({ rows: [], text: parseHtml(all) });
    }
    // 바이너리 BIFF: 읽을 수 있는 한글/영숫자 문자열만 뽑아 텍스트로 (0원 최선 노력)
    var out = [], cur = '';
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (b >= 32 && b < 127) cur += String.fromCharCode(b);
      else if (b === 0 || b === 13 || b === 10) { if (cur.length >= 2) out.push(cur); cur = ''; }
      else {
        if (cur.length >= 2) out.push(cur);
        cur = '';
        // UTF-16LE 한글 영역 (BIFF8 문자열 레코드)
        if (i + 1 < bytes.length) {
          var code = bytes[i] | (bytes[i + 1] << 8);
          if ((code >= 0xAC00 && code <= 0xD7A3) || (code >= 0x3131 && code <= 0x318E)) {
            var s = '';
            while (i + 1 < bytes.length) {
              var c2 = bytes[i] | (bytes[i + 1] << 8);
              if ((c2 >= 0xAC00 && c2 <= 0xD7A3) || (c2 >= 0x3131 && c2 <= 0x318E) || (c2 >= 32 && c2 < 127)) { s += String.fromCharCode(c2); i += 2; }
              else break;
            }
            if (s.length >= 2) out.push(s);
            i--;
          }
        }
      }
    }
    return Promise.resolve({ rows: [], text: out.join('\n') });
  }

  /* ---------- DOCX / HWPX ---------- */
  function xmlToPlain(xml, paraTag, textTags) {
    var s = String(xml || '');
    s = s.replace(new RegExp('<\/' + paraTag + '>', 'g'), '\n');
    s = s.replace(/<w:tab\/>/g, '\t');
    s = s.replace(/<\/w:tc>/g, ' | ');
    s = s.replace(/<\/hp:tc>/g, ' | ');
    var re = new RegExp('<(' + textTags.join('|') + ')\\b[^>]*>([\\s\\S]*?)<\\/\\1>', 'g');
    s = s.replace(/<(?!\/?(?:t)\b)[^>]+>/g, '');   // 남은 태그 제거 (t 태그는 아래에서 내용만 취함)
    s = s.replace(new RegExp('<[^>]+>', 'g'), '');
    s = decodeEntities(s);
    return s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
  }
  function extractXmlText(xml, isHwpx) {
    var s = String(xml || '');
    var out = [];
    // 문단/셀 경계를 먼저 표시
    s = s.replace(/<\/hp:p>/g, '\n@@P@@').replace(/<\/w:p>/g, '\n@@P@@').replace(/<\/hp:tc>/g, ' | ').replace(/<\/w:tc>/g, ' | ');
    var re = isHwpx ? /<hp:t\b[^>]*>([\s\S]*?)<\/hp:t>/g : /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    s = s.replace(re, function (m, inner) { return decodeEntities(inner); });
    s = s.replace(/<[^>]+>/g, '');
    s = s.replace(/@@P@@/g, '\n');
    s = decodeEntities(s);
    return s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
  }
  function readDocx(ab) {
    return unzip(ab).then(function (entries) {
      var names = Object.keys(entries).filter(function (k) { return /^word\/(document|header\d*|footer\d*)\.xml$/.test(k); }).sort();
      if (!names.length) return { text: '' };
      var chain = Promise.resolve([]);
      names.forEach(function (nm) { chain = chain.then(function (arr) { return entryText(entries, nm).then(function (xml) { return arr.concat([extractXmlText(xml, false)]); }); }); });
      return chain.then(function (arr) { return { text: arr.filter(Boolean).join('\n') }; });
    });
  }
  function readHwpx(ab) {
    return unzip(ab).then(function (entries) {
      var names = Object.keys(entries).filter(function (k) { return /^Contents\/section\d*\.xml$/.test(k); }).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
      if (!names.length) {
        // 구형 .hwp (OLE) 나 다른 구조 — 미리보기 텍스트라도 있으면 사용
        return entryText(entries, 'Preview/PrvText.txt').then(function (t) { return { text: t || '' }; });
      }
      var chain = Promise.resolve([]);
      names.forEach(function (nm) { chain = chain.then(function (arr) { return entryText(entries, nm).then(function (xml) { return arr.concat([extractXmlText(xml, true)]); }); }); });
      return chain.then(function (arr) { return { text: arr.filter(Boolean).join('\n') }; });
    });
  }

  /* ---------- PDF ---------- */
  function pdfFallbackText(ab) {
    var bytes = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
    var latin = '';
    try { latin = new TextDecoder('latin1').decode(bytes); } catch (e) { latin = ''; }
    var streams = [];
    var re = /stream\r?\n/g, m;
    while ((m = re.exec(latin)) && streams.length < 60) {
      var st = m.index + m[0].length;
      var en = latin.indexOf('endstream', st);
      if (en < 0) break;
      streams.push({ start: st, end: en, dict: latin.slice(Math.max(0, m.index - 300), m.index) });
      re.lastIndex = en + 9;
    }
    function collectText(src) {
      var outs = [];
      var tjRe = /\((?:\\.|[^\\()])*\)\s*Tj|\[(?:[^\]]*)\]\s*TJ|<[0-9A-Fa-f\s]+>\s*Tj/g, tm;
      function lit(s) {
        return String(s || '').replace(/\\([nrtbf()\\])/g, function (_, c) { return ({ n: '\n', r: '', t: '\t', b: '', f: '' })[c] !== undefined ? ({ n: '\n', r: '', t: '\t', b: '', f: '' })[c] : c; }).replace(/\\([0-7]{1,3})/g, function (_, o) { return String.fromCharCode(parseInt(o, 8)); });
      }
      function hexToStr(h) {
        var hx = h.replace(/[^0-9A-Fa-f]/g, '');
        if (hx.length % 2) hx += '0';
        var bs = [];
        for (var i = 0; i < hx.length; i += 2) bs.push(parseInt(hx.substr(i, 2), 16));
        if (bs.length >= 2 && bs[0] === 0xFE && bs[1] === 0xFF) {
          var s = '';
          for (var j = 2; j + 1 < bs.length; j += 2) s += String.fromCharCode((bs[j] << 8) | bs[j + 1]);
          return s;
        }
        return bs.map(function (b) { return String.fromCharCode(b); }).join('');
      }
      while ((tm = tjRe.exec(src))) {
        var tok = tm[0];
        if (/^\[/.test(tok)) {
          var pieces = [], sm;
          var inner = tok.replace(/\s*TJ\s*$/, '');
          var sre = /\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>/g;
          while ((sm = sre.exec(inner))) {
            if (sm[0][0] === '(') pieces.push(lit(sm[0].slice(1, -1)));
            else pieces.push(hexToStr(sm[0].slice(1, -1)));
          }
          outs.push(pieces.join(''));
        } else if (/^\(/.test(tok)) {
          outs.push(lit(tok.replace(/\)\s*Tj$/, '').slice(1)));
        } else {
          outs.push(hexToStr(tok.replace(/\s*Tj$/, '').slice(1, -1)));
        }
        if (outs.length > 4000) break;
      }
      return outs.join('\n');
    }
    var chain = Promise.resolve([]);
    streams.forEach(function (st) {
      chain = chain.then(function (all) {
        var slice = bytes.subarray(st.start, st.end);
        if (/FlateDecode/.test(st.dict)) {
          // zlib 헤더(78 xx) 가 있는지 확인
          if (slice[0] === 0x78) return inflateZlib(slice).then(function (u8) { return all.concat([collectText(decodeText(u8))]); }).catch(function () { return all; });
          return inflateRaw(slice).then(function (u8) { return all.concat([collectText(decodeText(u8))]); }).catch(function () { return all; });
        }
        return all.concat([collectText(decodeText(slice))]);
      });
    });
    return chain.then(function (texts) {
      var text = texts.join('\n').replace(/\n{2,}/g, '\n').trim();
      return { text: text, pages: (latin.match(/\/Type\s*\/Page\b(?!s)/g) || []).length || 1 };
    });
  }
  function nativePdfPlugin() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      if (cap.Plugins && cap.Plugins.PocketPdfOcr) return cap.Plugins.PocketPdfOcr;
      if (typeof cap.registerPlugin === 'function') { try { return cap.registerPlugin('PocketPdfOcr'); } catch (e) {} }
    } catch (e) {}
    return null;
  }
  function ocrDataUrlToText(dataUrl, onProgress) {
    var F = window.WooriFreeOCR;
    if (!F || typeof F.recognize !== 'function') return Promise.resolve('');
    return F.recognize(dataUrl, onProgress || function () {}).then(function (o) { return String(o && o.text || ''); }).catch(function () { return ''; });
  }
  function readPdf(file, opts) {
    opts = opts || {};
    var maxPages = Math.max(1, Math.min(MAX_PDF_PAGES, Number(opts.maxPages) || MAX_PDF_PAGES));
    var mock = window.WooriDocReader && window.WooriDocReader._pdfMock;
    return readDataUrl(file).then(function (dataUrl) {
      if (mock && typeof mock === 'function') {
        return Promise.resolve(mock({ dataUrl: dataUrl, maxPages: maxPages, fileName: (file && file.name) || '문서.pdf' })).then(function (r) {
          r = r || {};
          return { kind: 'pdf', fileName: (file && file.name) || '문서.pdf', text: String(r.text || ''), pages: Number(r.pages) || 0, totalPages: Number(r.totalPages) || Number(r.pages) || 0, truncated: !!r.truncated, viaNative: true };
        });
      }
      var plug = nativePdfPlugin();
      if (plug && (typeof plug.renderPages === 'function')) {
        return Promise.resolve(plug.renderPages({ data: dataUrl, maxPages: maxPages })).then(function (res) {
          res = res || {};
          var pages = Array.isArray(res.pages) ? res.pages : [];
          var texts = [];
          var chain = Promise.resolve();
          pages.forEach(function (pg, i) {
            chain = chain.then(function () {
              if (pg && typeof pg.text === 'string' && pg.text) { texts.push(pg.text); return; }
              if (pg && pg.dataUrl) return ocrDataUrlToText(pg.dataUrl, function (p) { if (typeof opts.onProgress === 'function') opts.onProgress({ phase: 'ocr', page: i + 1, pages: pages.length, progress: p }); }).then(function (t) { texts.push(t); });
            });
          });
          return chain.then(function () {
            return { kind: 'pdf', fileName: (file && file.name) || '문서.pdf', text: texts.join('\n'), pages: pages.length, totalPages: Number(res.totalPages) || pages.length, truncated: !!res.truncated, viaNative: true };
          });
        }).catch(function () {
          return readBuffer(file).then(function (ab) {
            return pdfFallbackText(ab).then(function (r) { return { kind: 'pdf', fileName: (file && file.name) || '문서.pdf', text: r.text, pages: r.pages, totalPages: r.pages, truncated: false, viaNative: false }; });
          });
        });
      }
      return readBuffer(file).then(function (ab) {
        return pdfFallbackText(ab).then(function (r) {
          r = r || { text: '', pages: 0 };
          return { kind: 'pdf', fileName: (file && file.name) || '문서.pdf', text: r.text, pages: r.pages, totalPages: r.pages, truncated: false, viaNative: false };
        });
      });
    });
  }

  /* ---------- 통합 readFile ---------- */
  function readFile(file, opts) {
    opts = opts || {};
    var kind = kindOf(file);
    var name = (file && file.name) || '';
    if (!kind) return Promise.reject(new Error('지원하지 않는 파일 형식이에요 (.pdf · .xlsx · .xls · .csv · .html · .txt · .hwpx · .docx)'));
    if (kind === 'pdf') return readPdf(file, opts).then(function (r) { r.size = (file && file.size) || 0; return r; });
    if (kind === 'txt') return readBuffer(file).then(function (ab) { return { kind: 'txt', fileName: name, text: decodeText(ab) }; });
    if (kind === 'csv') return readBuffer(file).then(function (ab) { var t = decodeText(ab); var rows = parseCsv(t); return { kind: 'csv', fileName: name, text: rowsToText(rows), rows: rows }; });
    if (kind === 'html') return readBuffer(file).then(function (ab) { return { kind: 'html', fileName: name, text: parseHtml(decodeText(ab)) }; });
    if (kind === 'xlsx') return readBuffer(file).then(function (ab) { return parseXlsx(ab).then(function (r) { return { kind: 'xlsx', fileName: name, text: r.text, rows: r.rows }; }); });
    if (kind === 'xls') return readBuffer(file).then(function (ab) { return parseXls(ab).then(function (r) { return { kind: 'xls', fileName: name, text: r.text, rows: r.rows }; }); });
    if (kind === 'docx') return readBuffer(file).then(function (ab) { return readDocx(ab).then(function (r) { return { kind: 'docx', fileName: name, text: r.text }; }); });
    if (kind === 'hwpx') return readBuffer(file).then(function (ab) { return readHwpx(ab).then(function (r) { return { kind: 'hwpx', fileName: name, text: r.text }; }); });
    return Promise.reject(new Error('지원하지 않는 파일 형식이에요'));
  }

  window.WooriDocReader = {
    version: '1.0.0',
    MAX_PDF_PAGES: MAX_PDF_PAGES,
    DOC_ACCEPT: DOC_ACCEPT,
    extOf: extOf,
    kindOf: kindOf,
    isDocFile: isDocFile,
    isImageFile: isImageFile,
    readFile: readFile,
    // 테스트/내부용
    _parseCsv: parseCsv,
    _parseHtml: parseHtml,
    _unzip: unzip,
    _parseXlsx: parseXlsx,
    _pdfFallbackText: pdfFallbackText
  };
})();
