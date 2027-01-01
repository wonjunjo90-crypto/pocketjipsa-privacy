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
      // 🧹 v2.0.10 (#22) — endstream 앞 줄바꿈까지 포함하면 Chromium DecompressionStream 이 'Junk found after end of compressed data' 로 거부함
      var en2 = en;
      if (latin.charAt(en2 - 1) === '\n') en2--;
      if (latin.charAt(en2 - 1) === '\r') en2--;
      streams.push({ start: st, end: en2, dict: latin.slice(Math.max(0, m.index - 300), m.index) });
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
  function bytesToDataUrl(bytes, mime) {
    var chunks = [], step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + step)));
    return 'data:' + (mime || 'application/pdf') + ';base64,' + btoa(chunks.join(''));
  }
  function readPdfFromDataUrl(dataUrl, file, opts, decInfo) {
    opts = opts || {};
    var maxPages = Math.max(1, Math.min(MAX_PDF_PAGES, Number(opts.maxPages) || MAX_PDF_PAGES));
    var mock = window.WooriDocReader && window.WooriDocReader._pdfMock;
    var fname = (file && file.name) || '문서.pdf';
    var extra = decInfo ? { decrypted: true, pdfRevision: decInfo.revision || 0 } : {};
    if (mock && typeof mock === 'function') {
      return Promise.resolve(mock({ dataUrl: dataUrl, maxPages: maxPages, fileName: fname })).then(function (r) {
        r = r || {};
        return Object.assign({ kind: 'pdf', fileName: fname, text: String(r.text || ''), pages: Number(r.pages) || 0, totalPages: Number(r.totalPages) || Number(r.pages) || 0, truncated: !!r.truncated, viaNative: true }, extra);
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
          return Object.assign({ kind: 'pdf', fileName: fname, text: texts.join('\n'), pages: pages.length, totalPages: Number(res.totalPages) || pages.length, truncated: !!res.truncated, viaNative: true }, extra);
        });
      }).catch(function () {
        var ab = dataUrlToBuffer(dataUrl);
        return pdfFallbackText(ab).then(function (r) { return Object.assign({ kind: 'pdf', fileName: fname, text: r.text, pages: r.pages, totalPages: r.pages, truncated: false, viaNative: false }, extra); });
      });
    }
    return pdfFallbackText(dataUrlToBuffer(dataUrl)).then(function (r) {
      r = r || { text: '', pages: 0 };
      return Object.assign({ kind: 'pdf', fileName: fname, text: r.text, pages: r.pages, totalPages: r.pages, truncated: false, viaNative: false }, extra);
    });
  }
  function dataUrlToBuffer(dataUrl) {
    try {
      var b64 = String(dataUrl || '').split(',')[1] || '';
      var bin = atob(b64); var u8 = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return u8;
    } catch (e) { return new Uint8Array(0); }
  }
  /** 🔐 v2.0.10 (#22) — 암호 걸린 PDF 는 폰 안에서만 비밀번호로 풀어 읽는다 (비번·복호화 결과는 읽고 즉시 폐기) */
  function readPdf(file, opts) {
    opts = opts || {};
    var fname = (file && file.name) || '문서.pdf';
    return readBuffer(file).then(function (ab) {
      var bytes = (ab instanceof Uint8Array) ? ab : new Uint8Array(ab);
      if (!pdfIsEncryptedBytes(bytes)) return readPdfFromDataUrl(bytesToDataUrl(bytes, 'application/pdf'), file, opts, null);
      return Promise.resolve(decryptPdfBytes(bytes, opts.password || '')).then(function (dec) {
        if (!dec || !dec.ok) {
          var reason = dec && dec.reason || 'need_password';
          var em = reason === 'bad_password' ? 'PDF 비밀번호가 맞지 않아요 — 다시 입력해 주세요.' : (reason === 'unsupported' ? '이 PDF의 암호 방식은 아직 지원하지 않아요 — 캡처나 다른 방법으로 올려 주세요.' : '암호가 걸린 PDF예요 — 비밀번호를 입력해 주세요.');
          var err = new Error(em); err.code = 'pdf_password'; err.needsPassword = (reason === 'bad_password' || reason === 'need_password'); err.pdfReason = reason;
          throw err;
        }
        var r = readPdfFromDataUrl(bytesToDataUrl(dec.bytes, 'application/pdf'), file, opts, { revision: dec.revision });
        return r;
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

  /* ================================================================================
   * 🔐 v2.0.10 (#22) — 암호 걸린 PDF 로컬 복호화 (PDF 표준 보안 핸들러 R2~R6 · 100% 기기 안 · 즉시 폐기)
   *   · 비밀번호는 이 함수의 메모리에만 잠시 머물다 읽기 직후 폐기한다 (저장·전송 0)
   *   · 지원: RC4-40/128 (R2·R3) · AES-128 (R4 · AESV2) · AES-256 (R5·R6 · AESV3)
   * ================================================================================ */
  var PDF_PAD = new Uint8Array([0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41, 0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08, 0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80, 0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A]);
  function bytesOf(u8) { return (u8 instanceof Uint8Array) ? u8 : new Uint8Array(u8); }
  function concatBytes(arr) { var n = 0, i; for (i = 0; i < arr.length; i++) n += arr[i].length; var o = new Uint8Array(n), off = 0; for (i = 0; i < arr.length; i++) { o.set(arr[i], off); off += arr[i].length; } return o; }
  function bytesEq(a, b) { if (!a || !b || a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function latin1Of(u8) { var s = '', step = 0x8000; for (var i = 0; i < u8.length; i += step) s += String.fromCharCode.apply(null, u8.subarray(i, i + step)); return s; }
  function hexToBytes(hex) { var h = String(hex || '').replace(/[^0-9A-Fa-f]/g, ''); if (h.length % 2) h += '0'; var o = new Uint8Array(h.length / 2); for (var i = 0; i < o.length; i++) o[i] = parseInt(h.substr(i * 2, 2), 16); return o; }
  function pwBytes(pw) {
    var s = String(pw == null ? '' : pw);
    if (/^[\x00-\xff]*$/.test(s)) { var o = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) o[i] = s.charCodeAt(i) & 255; return o; }
    try { return new TextEncoder().encode(s); } catch (e) { var o2 = new Uint8Array(s.length); for (var j = 0; j < s.length; j++) o2[j] = s.charCodeAt(j) & 255; return o2; }
  }
  function padPw(pwb) { var b = new Uint8Array(32); var n = Math.min(32, pwb.length); for (var i = 0; i < 32; i++) b[i] = i < n ? pwb[i] : PDF_PAD[i - n]; return b; }
  /* ---- MD5 (한 파일 안에서만 쓰는 순수 JS 구현) ---- */
  var _MD5_K = (function () { var k = new Uint32Array(64); for (var i = 0; i < 64; i++) k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0; return k; })();
  var _MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  function md5Bytes(input) {
    var msg = bytesOf(input); var len = msg.length;
    var total = (((len + 8) >>> 6) + 1) << 6;
    var buf = new Uint8Array(total); buf.set(msg); buf[len] = 0x80;
    var bitLo = (len << 3) >>> 0, bitHi = Math.floor(len / 536870912);
    buf[total - 8] = bitLo & 255; buf[total - 7] = (bitLo >>> 8) & 255; buf[total - 6] = (bitLo >>> 16) & 255; buf[total - 5] = (bitLo >>> 24) & 255;
    buf[total - 4] = bitHi & 255; buf[total - 3] = (bitHi >>> 8) & 255;
    var M = new Uint32Array(16);
    var a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    for (var off = 0; off < total; off += 64) {
      for (var i = 0; i < 16; i++) { var o = off + i * 4; M[i] = (buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16) | (buf[o + 3] << 24)) >>> 0; }
      var A = a0, B = b0, C = c0, D = d0;
      for (var r = 0; r < 64; r++) {
        var F, g;
        if (r < 16) { F = (B & C) | (~B & D); g = r; }
        else if (r < 32) { F = (D & B) | (~D & C); g = (5 * r + 1) % 16; }
        else if (r < 48) { F = B ^ C ^ D; g = (3 * r + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * r) % 16; }
        var tmp = D; D = C; C = B;
        var x = (A + F + _MD5_K[r] + M[g]) >>> 0;
        var sh = _MD5_S[r];
        B = (B + (((x << sh) | (x >>> (32 - sh))) >>> 0)) >>> 0;
        A = tmp;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    var out = new Uint8Array(16);
    [a0, b0, c0, d0].forEach(function (w, idx) { out[idx * 4] = w & 255; out[idx * 4 + 1] = (w >>> 8) & 255; out[idx * 4 + 2] = (w >>> 16) & 255; out[idx * 4 + 3] = (w >>> 24) & 255; });
    return out;
  }
  function rc4Bytes(key, data) {
    var S = new Uint8Array(256); for (var i = 0; i < 256; i++) S[i] = i;
    var j = 0; for (var i2 = 0; i2 < 256; i2++) { j = (j + S[i2] + key[i2 % key.length]) & 255; var t = S[i2]; S[i2] = S[j]; S[j] = t; }
    var out = new Uint8Array(data.length); var i3 = 0, j2 = 0;
    for (var k = 0; k < data.length; k++) { i3 = (i3 + 1) & 255; j2 = (j2 + S[i3]) & 255; var t2 = S[i3]; S[i3] = S[j2]; S[j2] = t2; out[k] = data[k] ^ S[(S[i3] + S[j2]) & 255]; }
    return out;
  }
  /* ---- AES (128·256 · 블록 암복호화) ---- */
  var _AES = (function () {
    var sbox = new Uint8Array(256), inv = new Uint8Array(256);
    function gmul(a, b) { var r = 0; for (var i = 0; i < 8; i++) { if (b & 1) r ^= a; var hi = a & 0x80; a = (a << 1) & 0xff; if (hi) a ^= 0x1b; b >>= 1; } return r; }
    function invOf(a) { if (a === 0) return 0; for (var b = 1; b < 256; b++) if (gmul(a, b) === 1) return b; return 0; }
    function rotl8(x, s) { return ((x << s) | (x >> (8 - s))) & 0xff; }
    (function () { for (var i = 0; i < 256; i++) { var iv = invOf(i); var s = (iv ^ rotl8(iv, 1) ^ rotl8(iv, 2) ^ rotl8(iv, 3) ^ rotl8(iv, 4) ^ 0x63) & 255; sbox[i] = s; inv[s] = i; } })();
    function xtime(a) { return ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; }
    function expandKey(key) {
      var nk = key.length / 4, nr = nk + 6;
      var w = new Uint32Array(4 * (nr + 1));
      for (var i = 0; i < nk; i++) w[i] = ((key[4 * i] << 24) | (key[4 * i + 1] << 16) | (key[4 * i + 2] << 8) | key[4 * i + 3]) >>> 0;
      var rcon = 1;
      for (var i2 = nk; i2 < w.length; i2++) {
        var t = w[i2 - 1];
        if (i2 % nk === 0) { t = ((t << 8) | (t >>> 24)) >>> 0; t = ((sbox[(t >>> 24) & 255] << 24) | (sbox[(t >>> 16) & 255] << 16) | (sbox[(t >>> 8) & 255] << 8) | sbox[t & 255]) >>> 0; t = (t ^ (rcon << 24)) >>> 0; rcon = xtime(rcon); }
        else if (nk > 6 && i2 % nk === 4) { t = ((sbox[(t >>> 24) & 255] << 24) | (sbox[(t >>> 16) & 255] << 16) | (sbox[(t >>> 8) & 255] << 8) | sbox[t & 255]) >>> 0; }
        w[i2] = (w[i2 - nk] ^ t) >>> 0;
      }
      return { w: w, nr: nr };
    }
    function addRK(st, w, r) { for (var c = 0; c < 4; c++) { var k = w[r * 4 + c]; st[c * 4] ^= (k >>> 24) & 255; st[c * 4 + 1] ^= (k >>> 16) & 255; st[c * 4 + 2] ^= (k >>> 8) & 255; st[c * 4 + 3] ^= k & 255; } }
    function encryptBlock(inp, out, kexp) {
      var st = new Uint8Array(16); st.set(inp);
      addRK(st, kexp.w, 0);
      for (var r = 1; r <= kexp.nr; r++) {
        for (var i = 0; i < 16; i++) st[i] = sbox[st[i]];
        var t; t = st[1]; st[1] = st[5]; st[5] = st[9]; st[9] = st[13]; st[13] = t;
        t = st[2]; st[2] = st[10]; st[10] = t; t = st[6]; st[6] = st[14]; st[14] = t;
        t = st[15]; st[15] = st[11]; st[11] = st[7]; st[7] = st[3]; st[3] = t;
        if (r < kexp.nr) {
          for (var c = 0; c < 4; c++) {
            var a0 = st[c * 4], a1 = st[c * 4 + 1], a2 = st[c * 4 + 2], a3 = st[c * 4 + 3];
            var x = a0 ^ a1 ^ a2 ^ a3;
            st[c * 4] = a0 ^ x ^ xtime(a0 ^ a1); st[c * 4 + 1] = a1 ^ x ^ xtime(a1 ^ a2);
            st[c * 4 + 2] = a2 ^ x ^ xtime(a2 ^ a3); st[c * 4 + 3] = a3 ^ x ^ xtime(a3 ^ a0);
          }
        }
        addRK(st, kexp.w, r);
      }
      out.set(st);
    }
    function decryptBlock(inp, out, kexp) {
      var st = new Uint8Array(16); st.set(inp);
      addRK(st, kexp.w, kexp.nr);
      for (var r = kexp.nr - 1; r >= 0; r--) {
        var t; t = st[13]; st[13] = st[9]; st[9] = st[5]; st[5] = st[1]; st[1] = t;
        t = st[2]; st[2] = st[10]; st[10] = t; t = st[6]; st[6] = st[14]; st[14] = t;
        t = st[3]; st[3] = st[7]; st[7] = st[11]; st[11] = st[15]; st[15] = t;
        for (var i = 0; i < 16; i++) st[i] = inv[st[i]];
        addRK(st, kexp.w, r);
        if (r > 0) {
          for (var c = 0; c < 4; c++) {
            var a0 = st[c * 4], a1 = st[c * 4 + 1], a2 = st[c * 4 + 2], a3 = st[c * 4 + 3];
            st[c * 4] = gmul(a0, 14) ^ gmul(a1, 11) ^ gmul(a2, 13) ^ gmul(a3, 9);
            st[c * 4 + 1] = gmul(a0, 9) ^ gmul(a1, 14) ^ gmul(a2, 11) ^ gmul(a3, 13);
            st[c * 4 + 2] = gmul(a0, 13) ^ gmul(a1, 9) ^ gmul(a2, 14) ^ gmul(a3, 11);
            st[c * 4 + 3] = gmul(a0, 11) ^ gmul(a1, 13) ^ gmul(a2, 9) ^ gmul(a3, 14);
          }
        }
      }
      out.set(st);
    }
    function cbcDecrypt(key, iv, data, unpad) {
      var kexp = expandKey(key);
      var n = data.length - (data.length % 16);
      if (n <= 0) return new Uint8Array(0);
      var out = new Uint8Array(n);
      var prev = new Uint8Array(16); prev.set(iv);
      var dec = new Uint8Array(16);
      for (var off = 0; off < n; off += 16) {
        var blk = data.subarray(off, off + 16);
        decryptBlock(blk, dec, kexp);
        for (var i = 0; i < 16; i++) out[off + i] = dec[i] ^ prev[i];
        prev.set(blk);
      }
      if (unpad) { var p = out[n - 1]; if (p >= 1 && p <= 16) { var cut = true; for (var q = n - p; q < n; q++) if (out[q] !== p) { cut = false; break; } if (cut) out = out.subarray(0, n - p); } }
      return out;
    }
    function cbcEncrypt(key, iv, data) {
      var kexp = expandKey(key);
      var n = data.length - (data.length % 16);
      var out = new Uint8Array(n);
      var prev = new Uint8Array(16); prev.set(iv);
      var blk = new Uint8Array(16), enc = new Uint8Array(16);
      for (var off = 0; off < n; off += 16) {
        for (var i = 0; i < 16; i++) blk[i] = data[off + i] ^ prev[i];
        encryptBlock(blk, enc, kexp);
        out.set(enc, off); prev.set(enc);
      }
      return out;
    }
    return { expandKey: expandKey, encryptBlock: encryptBlock, decryptBlock: decryptBlock, cbcDecrypt: cbcDecrypt, cbcEncrypt: cbcEncrypt };
  })();
  function pdfIsEncryptedBytes(bytes) {
    try { var s = latin1Of(bytes.subarray(0, Math.min(bytes.length, 4 * 1024 * 1024))); return /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(s); } catch (e) { return false; }
  }
  function shaDigest(alg, u8) {
    var c = (typeof crypto !== 'undefined') ? (crypto.subtle || crypto.webkitSubtle) : null;
    if (!c) return Promise.reject(new Error('no_subtle'));
    return c.digest(alg, u8).then(function (ab) { return new Uint8Array(ab); });
  }
  /** R6 Algorithm 2.B — 반복 해시 (AES-128-CBC 는 패딩 없이 블록 단위) */
  function alg2bHash(pw, salt, udata) {
    var pwB = bytesOf(pw), saltB = bytesOf(salt || new Uint8Array(0)), udB = bytesOf(udata || new Uint8Array(0));
    return shaDigest('SHA-256', concatBytes([pwB, saltB, udB])).then(function (K) {
      function round() {
        var unit = concatBytes([pwB, K, udB]);
        var total = unit.length * 64;
        var K1 = new Uint8Array(total);
        for (var i = 0; i < 64; i++) K1.set(unit, i * unit.length);
        var E = _AES.cbcEncrypt(K.subarray(0, 16), K.subarray(16, 32), K1);
        var mod = 0; for (var j = 0; j < 16; j++) mod += E[j]; mod = mod % 3;
        var alg = mod === 0 ? 'SHA-256' : (mod === 1 ? 'SHA-384' : 'SHA-512');
        return shaDigest(alg, E).then(function (Knext) {
          K = Knext;
          alg2bRound++;
          if (alg2bRound >= 64 && E[E.length - 1] <= alg2bRound - 32) return K.subarray(0, 32);
          return round();
        });
      }
      var alg2bRound = 0;
      return round();
    });
  }
  function pdfDictBytes(dict, key) {
    var m = new RegExp('/' + key + '\\s*<([0-9A-Fa-f\\s]+)>').exec(dict);
    if (m) return hexToBytes(m[1]);
    var mi = new RegExp('/' + key + '\\s*\\(').exec(dict);
    if (!mi) return null;
    var i = mi.index + mi[0].length, out = [], depth = 1;
    while (i < dict.length && depth > 0) {
      var ch = dict.charAt(i);
      if (ch === '\\') { var nx = dict.charAt(i + 1); if (nx === 'n') out.push(10); else if (nx === 'r') out.push(13); else if (nx === 't') out.push(9); else if (/[0-7]/.test(nx)) { var oct = nx; for (var k = 0; k < 2 && /[0-7]/.test(dict.charAt(i + 2)); k++) { i++; oct += dict.charAt(i + 1); } out.push(parseInt(oct, 8) & 255); } else out.push(nx.charCodeAt(0) & 255); i += 2; continue; }
      if (ch === '(') { depth++; out.push(40); i++; continue; }
      if (ch === ')') { depth--; if (depth === 0) { i++; break; } out.push(41); i++; continue; }
      out.push(ch.charCodeAt(0) & 255); i++;
    }
    return new Uint8Array(out);
  }
  /** PDF 암호 dict 해석 + 비밀번호 검증 + 모든 스트림 복호화. 성공 시 { ok:true, bytes, revision, method } */
  function decryptPdfBytes(bytes, password) {
    return Promise.resolve().then(function () {
      try {
        var b = bytesOf(bytes);
        if (!pdfIsEncryptedBytes(b)) return { ok: true, bytes: b, encrypted: false };
        var L = latin1Of(b);
        var refM = /\/Encrypt\s+(\d+)\s+(\d+)\s+R/.exec(L);
        if (!refM) return { ok: false, reason: 'unsupported' };
        var encNum = refM[1], encGen = refM[2];
        var om = new RegExp('(?:^|[^0-9])' + encNum + '\\s+' + encGen + '\\s+obj\\b([\\s\\S]*?)endobj').exec(L);
        if (!om) return { ok: false, reason: 'unsupported' };
        var dict = om[1];
        if (!/\/Filter\s*\/Standard/.test(dict)) return { ok: false, reason: 'unsupported' };
        var V = Number((/\/V\s+(\d+)/.exec(dict) || [])[1] || 0);
        var R = Number((/\/R\s+(\d+)/.exec(dict) || [])[1] || 0);
        var P = Number((/\/P\s+(-?\d+)/.exec(dict) || [])[1] || 0);
        var bits = Number((/\/Length\s+(\d+)/.exec(dict) || [])[1] || 0);
        var encMeta = !/\/EncryptMetadata\s+false/.test(dict);
        var O = pdfDictBytes(dict, 'O') || new Uint8Array(0);
        var U = pdfDictBytes(dict, 'U') || new Uint8Array(0);
        var idAll = /\/ID\s*\[([\s\S]*?)\]/.exec(L);
        var id0 = new Uint8Array(0);
        if (idAll) { var hm = /<([0-9A-Fa-f\s]+)>/.exec(idAll[1]); if (hm) id0 = hexToBytes(hm[1]); }
        // 필터 이름(StmF/StrF) → CFM (V2·AESV2·AESV3)
        var stmF = (/(?:StmF|StrF)\s*\/(\w+)/.exec(dict) || [])[1] || 'Identity';
        var cfm = 'V2';
        if (stmF !== 'Identity') { var cfM = new RegExp('/' + stmF + '\\s*<<([\\s\\S]*?)>>').exec(dict); if (cfM) { var cfmM = new RegExp('/CFM\\s*/(\\w+)').exec(cfM[1]); cfm = (cfmM && cfmM[1]) || 'V2'; } }
        var keyLen = Math.max(5, Math.min(32, Math.round(bits / 8) || (V >= 5 ? 32 : 5)));
        if (R >= 3 && R <= 4 && !bits) keyLen = 16;
        var pB = new Uint8Array(4); var pu = P >>> 0; pB[0] = pu & 255; pB[1] = (pu >>> 8) & 255; pB[2] = (pu >>> 16) & 255; pB[3] = (pu >>> 24) & 255;
        var pwb = pwBytes(password);

        function fileKeyR24(pass32) {
          var parts = [pass32, O, pB, id0]; if (R >= 4 && !encMeta) parts.push(new Uint8Array([0xff, 0xff, 0xff, 0xff]));
          var h = md5Bytes(concatBytes(parts));
          if (R >= 3) for (var i = 0; i < 50; i++) h = md5Bytes(h.subarray(0, keyLen));
          return h.subarray(0, keyLen);
        }
        function userPwOkR24(key) {
          if (R === 2) return bytesEq(rc4Bytes(key, PDF_PAD), U.subarray(0, 32));
          var x = rc4Bytes(key, md5Bytes(concatBytes([PDF_PAD, id0])));
          for (var i = 1; i <= 19; i++) { var k2 = new Uint8Array(key.length); for (var j = 0; j < key.length; j++) k2[j] = key[j] ^ i; x = rc4Bytes(k2, x); }
          return bytesEq(x.subarray(0, 16), U.subarray(0, 16));
        }
        function ownerToUserPw(ownerPwb) {
          var h = md5Bytes(padPw(ownerPwb)); if (R >= 3) for (var i = 0; i < 50; i++) h = md5Bytes(h);
          var key = h.subarray(0, keyLen); var x = O;
          if (R === 2) return rc4Bytes(key, x);
          for (var i2 = 19; i2 >= 0; i2--) { var k2 = new Uint8Array(key.length); for (var j = 0; j < key.length; j++) k2[j] = key[j] ^ i2; x = rc4Bytes(k2, x); }
          return x;
        }
        var fileKey = null, revision = R;
        if (V >= 5 || R >= 5) {
          var UEb = pdfDictBytes(dict, 'UE') || new Uint8Array(0), OEb = pdfDictBytes(dict, 'OE') || new Uint8Array(0);
          var zeroIV = new Uint8Array(16);
          function v5Hash(pwB, salt) { return R === 5 ? shaDigest('SHA-256', concatBytes([pwB, salt])) : alg2bHash(pwB, salt, new Uint8Array(0)); }
          var tries = [pwb]; if (String(password || '') !== '') tries.push(new Uint8Array(0));
          var chainV5 = Promise.resolve(null);
          tries.forEach(function (tp) {
            chainV5 = chainV5.then(function (got) {
              if (got) return got;
              return v5Hash(tp, U.subarray(32, 40)).then(function (vh) {
                if (!bytesEq(vh.subarray(0, 32), U.subarray(0, 32))) return null;
                return v5Hash(tp, U.subarray(40, 48)).then(function (hk) { return _AES.cbcDecrypt(hk.subarray(0, 32), zeroIV, UEb, false).subarray(0, 32); });
              });
            });
          });
          // 사용자 비번 불일치 → 소유자 비번(빈 사용자 비번) 시도: 소유자 검증 후 UE 복호화는 U 검증을 건너뛴다(소유자는 전체 권한)
          chainV5 = chainV5.then(function (got) {
            if (got) return got;
            return v5Hash(pwb, O.subarray(32, 40)).then(function (oh) {
              if (!bytesEq(oh.subarray(0, 32), O.subarray(0, 32))) return null;
              return v5Hash(pwb, O.subarray(40, 48)).then(function (ok2) { var ik = _AES.cbcDecrypt(ok2.subarray(0, 32), zeroIV, OEb, false).subarray(0, 32); return _AES.cbcDecrypt(ik, zeroIV, UEb, false).subarray(0, 32); });
            });
          });
          return chainV5.then(function (fk) {
            if (!fk) return { ok: false, reason: 'bad_password' };
            fileKey = fk; keyLen = 32;
            return decryptAll();
          });
        }
        // R2~R4
        var pass32 = padPw(pwb); var k0 = fileKeyR24(pass32);
        if (userPwOkR24(k0)) fileKey = k0;
        else if (pwb.length) { var upw = ownerToUserPw(pwb); var k1 = fileKeyR24(upw); if (userPwOkR24(k1)) fileKey = k1; }
        if (!fileKey) return { ok: false, reason: 'bad_password' };
        return decryptAll();

        function collectStreams() {
          var entries = [];
          var re = /(\d+)\s+(\d+)\s+obj\b/g; var m;
          while ((m = re.exec(L))) {
            var num = Number(m[1]), gen = Number(m[2]);
            if (num === Number(encNum)) continue;
            var dictStart = L.indexOf('<<', re.lastIndex);
            if (dictStart < 0) continue;
            var streamKw = L.indexOf('stream', dictStart);
            if (streamKw < 0) continue;
            var eo = L.indexOf('endobj', dictStart);
            if (eo >= 0 && eo < streamKw) continue;                 // 스트림 없는 객체
            var dictText = L.slice(dictStart, eo >= 0 ? eo : streamKw);
            if (/\/Type\s*\/XRef/.test(dictText)) { re.lastIndex = (eo >= 0 ? eo : streamKw); continue; }
            if (/\/Filter\s*\[?\s*\/Crypt/.test(dictText)) { re.lastIndex = streamKw + 6; continue; }
            var s0 = streamKw + 6;
            if (L.charAt(s0) === '\r') s0++;
            if (L.charAt(s0) === '\n') s0++;
            var endKw = L.indexOf('endstream', s0);
            if (endKw < 0) break;
            var dataEnd = endKw;
            if (L.charAt(dataEnd - 1) === '\n') dataEnd--;
            if (L.charAt(dataEnd - 1) === '\r') dataEnd--;
            if (L.slice(dictStart, streamKw).indexOf('/Length') >= 0) {
              var lm = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dictText);
              if (lm) { var declared = Number(lm[1]); var ds = s0 + declared; if (ds <= endKw && ds >= s0) dataEnd = ds; }
            }
            entries.push({ num: num, gen: gen, s0: s0, dataEnd: dataEnd, raw: b.subarray(s0, dataEnd) });
            re.lastIndex = endKw + 9;
          }
          return entries;
        }
        function decryptAll() {
          var aesMode = (cfm === 'AESV2' || cfm === 'AESV3' || V >= 5);
          var entries = collectStreams();
          var doneParts = [];
          function build(plains) {
            var out = []; var pos = 0; var n = 0;
            for (var i = 0; i < entries.length; i++) {
              var en = entries[i]; var pl = plains[i];
              if (!pl) continue;
              out.push(b.subarray(pos, en.s0)); out.push(pl); pos = en.dataEnd; n++;
            }
            out.push(b.subarray(pos));
            return { ok: true, bytes: concatBytes(out), encrypted: true, revision: revision, method: aesMode ? (V >= 5 ? 'AES-256' : 'AES-128') : 'RC4', decryptedStreams: n, totalStreams: entries.length };
          }
          if (V >= 5) {
            var chain = Promise.resolve([]);
            entries.forEach(function (en, i) {
              chain = chain.then(function (arr) {
                if (en.raw.length < 32) { arr[i] = en.raw; return arr; }
                var nb = new Uint8Array([en.num & 255, (en.num >> 8) & 255, (en.num >> 16) & 255, en.gen & 255, (en.gen >> 8) & 255]);
                return shaDigest('SHA-256', concatBytes([fileKey, nb])).then(function (h) {
                  var kA = fileKey; var iv = en.raw.subarray(0, 16);   // PDF 2.0(V5) — 스트림은 파일 키로 직접 AES-256-CBC 복호화
                  try { arr[i] = _AES.cbcDecrypt(kA, iv, en.raw.subarray(16), true); } catch (e) { arr[i] = en.raw; }
                  return arr;
                });
              });
            });
            return chain.then(function (plains) { return build(plains); });
          }
          var plains = entries.map(function (en) {
            try {
              var nb = new Uint8Array([en.num & 255, (en.num >> 8) & 255, (en.num >> 16) & 255, en.gen & 255, (en.gen >> 8) & 255]);
              var parts = aesMode ? [fileKey, nb, new Uint8Array([0x73, 0x41, 0x6C, 0x54])] : [fileKey, nb];
              var h = md5Bytes(concatBytes(parts));
              var kk = h.subarray(0, Math.min(keyLen + 5, 16));
              if (aesMode) {
                if (en.raw.length < 32) return en.raw;
                return _AES.cbcDecrypt(kk, en.raw.subarray(0, 16), en.raw.subarray(16), true);
              }
              return rc4Bytes(kk, en.raw);
            } catch (eDec) { return en.raw; }
          });
          return build(plains);
        }
      } catch (e) {
        return { ok: false, reason: 'unsupported', detail: String((e && e.message) || e) };
      }
    });
  }

  /* ================================================================================
   * 🔒 v2.0.10 (#22) — 암호 보안메일 .html 앱 안 격리 뷰어
   *   · sandbox="allow-scripts" (고유 출처 · 앱 저장소·쿠키·로그인 접근 불가) + CSP 로 외부 통신 100% 차단
   *   · 비밀번호는 메일 안 입력칸에 사용자가 직접 입력(앱 JS 는 비번을 보지 않는다) → 사용자가 [✅ 열렸어요, 읽기] 1탭 확정
   *   · 비번 오타 시 자동 닫힘 금지 · 지급합계·실수령액·소득세 등 표 라벨 2개↑ 감지 후에만 텍스트 추출 · 추출 후 즉시 폐기
   * ================================================================================ */
  var SECURE_MAIL_HELPER = (function () {
    var s = [];
    s.push('<scr' + 'ipt>(function(){');
    s.push('var LABELS=["지급\\s*합계","지급\\s*총액","실\\s*수령액","차인\\s*지급액","소\\s*득\\s*세","지방\\s*소\\s*득\\s*세","국민\\s*연금","건강\\s*보험","기본\\s*급","총\\s*지급\\s*액","공제\\s*합계","지급\\s*액","급여\\s*합계"];');
    s.push('function txt(){try{return (document.body&&document.body.innerText)||"";}catch(e){return "";}}');
    s.push('function labelCount(t){var n=0;for(var i=0;i<LABELS.length;i++){try{if(new RegExp(LABELS[i]).test(t))n++;}catch(e){}}return n;}');
    s.push('function state(){var t=txt();var pws=document.querySelectorAll("input[type=password]");var big=false;try{var im=document.querySelectorAll("canvas,img");for(var i=0;i<im.length;i++){if((im[i].width||im[i].clientWidth||0)>=180){big=true;break;}}}catch(e){}return {labels:labelCount(t),len:t.length,pw:pws.length,image:big};}');
    s.push('function post(){try{parent.postMessage({type:"pjs-secure-mail-state",state:state()},"*");}catch(e){}}');
    s.push('window.addEventListener("message",function(ev){var d=ev.data||{};if(d.type==="pjs-secure-mail-ping"){post();return;}if(d.type==="pjs-secure-mail-read"){var st=state();if(st.labels>=2){try{parent.postMessage({type:"pjs-secure-mail-text",text:txt().slice(0,40000),state:st},"*");}catch(e){}}else{post();}return;}if(d.type==="pjs-secure-mail-clear"){try{var ins=document.querySelectorAll("input");for(var i=0;i<ins.length;i++){try{ins[i].value="";}catch(e){}}}catch(e){}try{document.body.innerHTML="";}catch(e){}return;}});');
    s.push('try{new MutationObserver(function(){post();}).observe(document.documentElement,{childList:true,subtree:true,characterData:true});}catch(e){}');
    s.push('try{document.addEventListener("input",post,true);}catch(e){}');
    s.push('setInterval(post,700);post();');
    s.push('})();</scr' + 'ipt>');
    return s.join('');
  })();
  /** 보안메일 HTML 을 격리 뷰어용으로 경화: 외부 CSP 제거 + 우리 CSP 삽입 + 도우미 스크립트 주입 */
  function hardenSecureMailHtml(raw) {
    var s = String(raw || '');
    s = s.replace(/<meta[^>]+http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/gi, '');
    s = s.replace(/<base\b[^>]*>/gi, '');
    var csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\'; frame-src \'none\'; media-src \'none\'; object-src \'none\';">';
    if (/<head[^>]*>/i.test(s)) s = s.replace(/<head[^>]*>/i, function (m) { return m + csp; }); else s = csp + s;
    if (/<\/body>/i.test(s)) s = s.replace(/<\/body>/i, function (m) { return SECURE_MAIL_HELPER + m; }); else s = s + SECURE_MAIL_HELPER;
    return s;
  }
  function secureMailInfo(raw) {
    var s = String(raw || '');
    var ext = []; var re = /<script[^>]+src\s*=\s*["']([^"']+)["']/gi, m;
    while ((m = re.exec(s))) ext.push(m[1]);
    return { externalScripts: ext, hasPasswordInput: /type\s*=\s*["']?password/i.test(s), len: s.length };
  }
  /** 격리 뷰어 모달을 띄우고, 사용자가 직접 비밀번호를 풀고 [✅ 열렸어요, 읽기]를 누르면 텍스트를 돌려준다 */
  function openSecureMail(rawHtml, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var info = secureMailInfo(rawHtml);
      var old = document.getElementById('pjsSecureMailBackdrop'); if (old) old.remove();
      var wrap = document.createElement('div');
      wrap.id = 'pjsSecureMailBackdrop';
      wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', '보안메일 격리 뷰어');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483100;background:rgba(8,14,12,.78);display:flex;align-items:flex-end;justify-content:center;padding:8px;box-sizing:border-box;';
      wrap.innerHTML = '<div style="width:100%;max-width:480px;height:90dvh;background:#fff;border-radius:18px;display:flex;flex-direction:column;overflow:hidden;font-family:inherit;color:#16241e;">' +
        '<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #e5ece8;">' +
          '<div style="flex:1 1 auto;min-width:0;font-size:13px;font-weight:900;line-height:1.35;">🔒 보안메일 격리 뷰어 <span style="font-weight:700;font-size:11px;color:#4E625A;">앱 안 · 외부 통신 차단</span></div>' +
          '<button type="button" id="pjsSecureMailX" aria-label="닫기" style="flex:0 0 auto;width:36px;height:36px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#16241e;font-size:15px;font-weight:800;cursor:pointer;">✕</button>' +
        '</div>' +
        '<div id="pjsSecureMailStatus" style="padding:7px 12px;font-size:11.5px;font-weight:800;line-height:1.45;background:#f4f8f6;color:#274b3d;">🔑 보안메일을 여는 중… 메일 안 비밀번호 칸에 비밀번호를 직접 입력해 주세요.</div>' +
        '<iframe id="pjsSecureMailFrame" sandbox="allow-scripts" referrerpolicy="no-referrer" style="flex:1 1 auto;width:100%;border:0;background:#fff;"></iframe>' +
        '<div style="display:flex;gap:6px;padding:8px 10px calc(8px + env(safe-area-inset-bottom, 0px));border-top:1px solid #e5ece8;background:#fff;">' +
          '<button type="button" id="pjsSecureMailClose" style="flex:0 0 84px;height:42px;border-radius:12px;border:1px solid #cbd5e1;background:#fff;color:#16241e;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer;">닫기</button>' +
          '<button type="button" id="pjsSecureMailFallback" style="flex:1 1 0;min-width:0;height:42px;border-radius:12px;border:1px solid #cbd5e1;background:#fff;color:#16241e;font-family:inherit;font-size:11.5px;font-weight:800;cursor:pointer;">🖼️ 캡처로 읽기 안내</button>' +
          '<button type="button" id="pjsSecureMailRead" disabled style="flex:1.2 1 0;min-width:0;height:42px;border-radius:12px;border:0;background:#9dbfb0;color:#fff;font-family:inherit;font-size:12.5px;font-weight:900;cursor:not-allowed;">✅ 열렸어요, 읽기</button>' +
        '</div>' +
      '</div>';
      document.body.appendChild(wrap);
      var frame = wrap.querySelector('#pjsSecureMailFrame');
      var statusEl = wrap.querySelector('#pjsSecureMailStatus');
      var readBtn = wrap.querySelector('#pjsSecureMailRead');
      var done = false; var labels = 0; var timedOut = false; var gotText = null;
      function cleanup() {
        try { if (frame && frame.contentWindow) frame.contentWindow.postMessage({ type: 'pjs-secure-mail-clear' }, '*'); } catch (e0) {}
        try { frame.removeAttribute('srcdoc'); frame.srcdoc = ''; } catch (e00) {}
        try { wrap.remove(); } catch (e1) {}
        try { window.removeEventListener('message', onMsg); } catch (e2) {}
        if (t0) clearTimeout(t0); if (t1) clearTimeout(t1);
      }
      function finish(res) { if (done) return; done = true; cleanup(); resolve(res); }
      function setStatus(t) { try { statusEl.textContent = t; } catch (e) {} }
      function onMsg(ev) {
        try {
          if (!frame || ev.source !== frame.contentWindow) return;
          var d = ev.data || {};
          if (d.type === 'pjs-secure-mail-text' && d.text != null) {
            gotText = String(d.text || '');
            finish({ ok: true, text: gotText });
            return;
          }
          if (d.type === 'pjs-secure-mail-state' && d.state) {
            var st = d.state; labels = Number(st.labels) || 0;
            if (labels >= 2) {
              setStatus('✅ 풀렸어요 — 표 라벨 ' + labels + '개를 찾았어요. [✅ 열렸어요, 읽기]를 눌러 주세요.');
              readBtn.disabled = false; readBtn.style.background = '#1f3b2e'; readBtn.style.cursor = 'pointer';
            } else if (st.image && timedOut) {
              setStatus('🖼️ 이미지형 명세서예요 — 화면을 캡처해서 사진으로 올려 주세요 (0원 OCR로 읽어요).');
            } else if (st.pw > 0) {
              setStatus('🔑 위 보안메일 화면의 비밀번호 칸에 비밀번호를 직접 입력해 주세요. (앱 밖으로 보내지 않아요)');
            } else if (timedOut) {
              setStatus(info.externalScripts.length ? '⚠️ 외부 스크립트에 기대는 보안메일이라 앱 안 격리 뷰어에서 열리지 않았어요 — [🖼️ 캡처로 읽기 안내]를 눌러 주세요.' : '⚠️ 아직 열린 화면이 없어요 — 비밀번호를 입력했는지 확인하거나 [🖼️ 캡처로 읽기 안내]를 눌러 주세요.');
            }
          }
        } catch (e) {}
      }
      window.addEventListener('message', onMsg);
      var t0 = setTimeout(function () { timedOut = true; try { frame.contentWindow.postMessage({ type: 'pjs-secure-mail-ping' }, '*'); } catch (e) {} }, 3500);
      var t1 = setTimeout(function () {
        if (labels < 2) {
          setStatus(info.externalScripts.length ? '⚠️ 외부 스크립트에 기대는 보안메일이라 앱 안 격리 뷰어에서 열리지 않았어요 — [🖼️ 캡처로 읽기 안내]를 눌러 주세요.' : '🔑 아직 안 풀렸어요 — 비밀번호를 입력해 주세요. 비번이 틀려도 창은 저절로 닫히지 않아요.');
        }
      }, 6000);
      readBtn.onclick = function () {
        if (readBtn.disabled) return;
        setStatus('📄 풀린 화면에서 숫자만 읽는 중…');
        try { frame.contentWindow.postMessage({ type: 'pjs-secure-mail-read' }, '*'); } catch (e) {}
        setTimeout(function () { if (!done) setStatus('⚠️ 아직 못 읽었어요 — [✅ 열렸어요, 읽기]를 한 번 더 눌러 주세요.'); }, 1200);
      };
      wrap.querySelector('#pjsSecureMailClose').onclick = function () { finish({ ok: false, reason: 'cancel' }); };
      wrap.querySelector('#pjsSecureMailX').onclick = function () { finish({ ok: false, reason: 'cancel' }); };
      wrap.querySelector('#pjsSecureMailFallback').onclick = function () { finish({ ok: false, reason: 'capture' }); };
      try { frame.srcdoc = hardenSecureMailHtml(rawHtml); } catch (eS) { finish({ ok: false, reason: 'unsupported' }); }
    });
  }

  /** 🔐 암호 PDF 비밀번호 입력창 (Promise<string|null>) — 값은 돌려준 뒤 입력칸을 즉시 비운다 (저장·전송 0) */
  function promptPassword(opts) {
    opts = opts || {};
    function eh(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
    return new Promise(function (resolve) {
      var old = document.getElementById('pjsPwPromptBackdrop'); if (old) old.remove();
      var wrap = document.createElement('div');
      wrap.id = 'pjsPwPromptBackdrop';
      wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483400;background:rgba(8,14,12,.6);display:flex;align-items:center;justify-content:center;padding:18px;box-sizing:border-box;';
      wrap.innerHTML = '<div style="width:100%;max-width:340px;background:#fff;border-radius:18px;padding:16px 14px 12px;box-shadow:0 18px 50px rgba(0,0,0,.25);font-family:inherit;color:#16241e;">' +
        '<div id="pjsPwPromptTitle" style="font-size:15px;font-weight:900;line-height:1.4;">' + eh(opts.title || '🔐 비밀번호를 입력해 주세요') + '</div>' +
        '<div id="pjsPwPromptMsg" style="margin-top:6px;font-size:12px;line-height:1.5;color:#4E625A;">' + eh(opts.message || '비밀번호는 이 폰 안에서만 쓰고 읽은 뒤 바로 버려요. 저장·전송하지 않아요.') + '</div>' +
        '<input id="pjsPwPromptInput" type="password" autocomplete="off" placeholder="비밀번호" style="margin-top:10px;width:100%;height:44px;border-radius:12px;border:1.5px solid #cbd5e1;padding:0 12px;font-family:inherit;font-size:15px;font-weight:800;box-sizing:border-box;">' +
        '<div style="display:flex;gap:8px;margin-top:12px;">' +
          '<button type="button" id="pjsPwPromptCancel" style="flex:0 0 84px;height:42px;border-radius:12px;border:1px solid #cbd5e1;background:#fff;color:#16241e;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer;">취소</button>' +
          '<button type="button" id="pjsPwPromptOk" style="flex:1 1 0;height:42px;border-radius:12px;border:0;background:#1f3b2e;color:#fff;font-family:inherit;font-size:13.5px;font-weight:900;cursor:pointer;">열기</button>' +
        '</div></div>';
      document.body.appendChild(wrap);
      var inp = wrap.querySelector('#pjsPwPromptInput');
      var done = false;
      function finish(v) { if (done) return; done = true; try { inp.value = ''; } catch (e0) {} try { wrap.remove(); } catch (e1) {} resolve(v); }
      wrap.querySelector('#pjsPwPromptOk').onclick = function () { finish(String(inp.value || '')); };
      wrap.querySelector('#pjsPwPromptCancel').onclick = function () { finish(null); };
      inp.onkeydown = function (ev) { if (ev.key === 'Enter') { try { ev.preventDefault(); } catch (e) {} finish(String(inp.value || '')); } };
      setTimeout(function () { try { inp.focus(); } catch (e) {} }, 60);
    });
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
    // 🔐 v2.0.10 (#22) — 암호 PDF 로컬 복호화 · 보안메일 .html 격리 뷰어
    readRawText: function (file) { return readBuffer(file).then(function (ab) { return decodeText(ab); }); },
    pdfIsEncryptedBytes: pdfIsEncryptedBytes,
    decryptPdfBytes: decryptPdfBytes,
    hardenSecureMailHtml: hardenSecureMailHtml,
    secureMailInfo: secureMailInfo,
    openSecureMail: openSecureMail,
    promptPassword: promptPassword,
    // 테스트/내부용
    _parseCsv: parseCsv,
    _parseHtml: parseHtml,
    _unzip: unzip,
    _parseXlsx: parseXlsx,
    _pdfFallbackText: pdfFallbackText,
    _md5: md5Bytes,
    _rc4: rc4Bytes,
    _aes: _AES,
    _alg2bHash: alg2bHash
  };
})();
