포켓집사 ⚡ 무료 온디바이스 OCR 번들 (www/tesseract/)

- tesseract.min.js, worker.min.js — tesseract.js v6.0.1 (Apache-2.0, https://github.com/naptha/tesseract.js)
- tesseract-core-simd-lstm.wasm.js — tesseract.js-core v6.1.2 SIMD LSTM (Apache-2.0)
- lang/kor.traineddata, lang/eng.traineddata — tessdata_best_int (Apache-2.0, https://github.com/tesseract-ocr/tessdata_best) 비압축 번들
  (안드로이드 AAPT가 .gz 자산을 자동 해제해 확장자를 없애므로 처음부터 비압축 .traineddata로 둡니다. free-ocr.js는 gzip: false로 읽습니다.)

외부 서버·API 호출 없이 폰 안(WebView)에서만 글자를 읽습니다. 비용 0원.
