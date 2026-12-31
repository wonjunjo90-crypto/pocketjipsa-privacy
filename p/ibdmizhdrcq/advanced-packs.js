/* ============================================================
 * 포켓집사 — 🧠 고급 선택 팩 카탈로그 + 스캐너 "띠~" 설정 (advanced-packs.js) · v1.0.220
 * ------------------------------------------------------------
 * 기본 APK에는 아무 모델도 넣지 않는다(0MB). 사용자가 고를 때만 Android 앱(PaddleOcr 플러그인)이
 * Hugging Face 고정 리비전에서 내려받고 크기 + SHA-256을 확인한 뒤 저장한다.
 *  · sherpa_ko_stt            Apache 2.0  73.0MB  한국어 오프라인 STT int8 (다운로드 가능 · 추론 런타임 미연결)
 *  · doc_ori                  Apache 2.0   6.5MB  문서 방향 판별 (다운로드 가능 · 런타임 미연결)
 *  · docaligner_lcnet100      Apache 2.0   4.5MB  구겨진 문서 펴기 (다운로드 가능 · 런타임 미연결)
 *  · uvdoc                    Apache 2.0  30.6MB  문서 평면 보정 Paddle 가중치 (다운로드 가능 · 변환/런타임 미연결)
 *  · ppocr_multilang          Apache 2.0  69.6MB  다국어 OCR rec 8종 (다운로드 가능 · 언어별 사전 연결 필요)
 *  · ppocr_npu_snapdragon     Apache 2.0  18.1MB  Snapdragon NPU OCR int8 (다운로드 가능 · 런타임 미연결)
 *  · peridoc_npu              Apache 2.0  칩셋별 53.6MB × 4  PeriDoc NPU OCR (카탈로그만 · 칩셋 선택/런타임 미연결)
 *  · koen_e5_tiny             Apache 2.0  39.3MB  한·영 의미 검색 int8 (다운로드 가능 · 런타임 미연결)
 *  · functiongemma_270m       Gemma Terms of Use · HF Gated 275MB  FunctionGemma 270M IT (다운로드 차단 · 참고 카탈로그)
 *
 * ── v2.0.0 (RELEASE 2.0.0) S급 무료 모델 4종 추가 (기존 9종 PACKS 배열은 호환 유지 · V2_PACKS/ALL_PACKS 로 노출) ──
 *  · smolvlm2_500m            Apache 2.0  346.3MB  SmolVLM2-500M.litertlm (Tier 3 최신형 풀옵션 · Tier 2 경고 확인 · Tier 1 잠금)
 *  · dinov2_small             Apache 2.0   23.3MB  onnx/model_int8.onnx (각도·그림자 앞면 매칭 · Tier 2 이상)
 *  · mobileclip_s0            Apple ML-MobileCLIP (BSD형 · 상업 허용 · © Apple Inc.)  11.3MB  onnx/vision_model_int8.onnx (제로샷 앞면 개념 분류 · Tier 1부터)
 *  · beautypackocr_ko         Apache 2.0 + NOTICE  130.2MB  crnn_633.onnx + det_db_resnet50.onnx (한국 화장품·의약품 패키지 OCR · Tier 2 이상)
 *  ※ FunctionGemma 차단 유지 · LFM2.5-VL-450M(매출 제한)·GLiNER·EasyOCR·Qwen2.5-VL-3B 미편입
 *
 * 모든 메타데이터(리비전·크기·SHA-256)는 2026-12-31 Hugging Face API/LFS oid 로 직접 확인한 값이다.
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.220';
  var RELEASE = '2.0.0';
  var K_SFX = 'pjs_scan_sfx_v1';

  function f(repo, rev, path, size, sha) {
    var name = path.indexOf('/') >= 0 ? path.split('/').pop() : path;
    return { name: name, path: path, size: size, sha256: sha, url: 'https://huggingface.co/' + repo + '/resolve/' + rev + '/' + path };
  }
  var SHERPA = 'k2-fsa/sherpa-onnx-zipformer-korean-2024-06-24', SHERPA_REV = '4eecf29bd7799383116985ee57ec79239dbab8b4';
  var M92 = 'm92/rapidocr-pp-ocrv5-mobile-onnx', M92_REV = '0983e1d52b02a0cd589857de12ef12062c1de77c';

  var PACKS = [
    {
      id: 'sherpa_ko_stt', label: '한국어 오프라인 음성인식 (sherpa-onnx Zipformer)', sort: 1,
      badge: '73.0MB · Apache 2.0', license: 'Apache 2.0', licenseOk: true, repo: SHERPA, rev: SHERPA_REV,
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired',
      runtimeNote: '추론 런타임 미연결 — 다운로드 보관용(현재 음성 입력은 Android 기본 STT 사용)',
      note: '한국어 오프라인 STT int8 모델 5파일 · 받을 때 크기+SHA-256 검증 · 기본 APK 미포함',
      totalBytes: 76585299,
      files: [
        f(SHERPA, SHERPA_REV, 'encoder-epoch-99-avg-1.int8.onnx', 70784728, '8b196d723421a0513c98ec25da2c43420c029e817f5e4a90b29ff80291c0af2b'),
        f(SHERPA, SHERPA_REV, 'decoder-epoch-99-avg-1.int8.onnx', 2844692, '2cc8c04ea080a657c18ebc59702e6b049cef08163eba5d68ac5bf707925cb0fb'),
        f(SHERPA, SHERPA_REV, 'joiner-epoch-99-avg-1.int8.onnx', 2581421, 'eb654db1ea2cc9d63474855f65958b6059084692a9f2eb4f3812aceb1e416a20'),
        f(SHERPA, SHERPA_REV, 'tokens.txt', 60246, '016bdf0965029263b7ad01b742366ee542ef0bef38261510e8176ff6f2e9e668'),
        f(SHERPA, SHERPA_REV, 'bpe.model', 314212, '1491bc92c47dfda4225f5b8930fba3cfa34c3b1ccd25e7d96c630a262f3e918d')
      ]
    },
    {
      id: 'doc_ori', label: '문서 방향 판별 (PP-LCNet_x1_0_doc_ori)', sort: 2,
      badge: '6.5MB · Apache 2.0', license: 'Apache 2.0', licenseOk: true,
      repo: 'PaddlePaddle/PP-LCNet_x1_0_doc_ori_onnx', rev: '7330ab7039123e46af2dc03154b9969aa412c61d',
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired',
      runtimeNote: '런타임 미연결 — 다운로드 보관용(현재는 4방향 회전 점수로 판별)',
      note: '0°/90°/180°/270° 문서 방향 1방 판별 모델 · 온디맨드 SHA-256', totalBytes: 6788069,
      files: [f('PaddlePaddle/PP-LCNet_x1_0_doc_ori_onnx', '7330ab7039123e46af2dc03154b9969aa412c61d', 'inference.onnx', 6788069, 'af9a0a4f317ff0709ce752067807f819cb15d883f8ecad89f28df1c6ee2d9c92')]
    },
    {
      id: 'docaligner_lcnet100', label: '구겨진 문서 펴기 (DocAligner LCNet-100)', sort: 3,
      badge: '4.5MB · Apache 2.0', license: 'Apache 2.0', licenseOk: true,
      repo: 'kittypdf/DocAligner-ONNX', rev: 'b5bcc39f281246b5a62ee671bb262b82f7f00328',
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired',
      runtimeNote: '런타임 미연결 — 다운로드 보관용',
      note: '구겨진·휘어진 영수증·계약서 모서리 검출 모델 · 온디맨드 SHA-256', totalBytes: 4767987,
      files: [f('kittypdf/DocAligner-ONNX', 'b5bcc39f281246b5a62ee671bb262b82f7f00328', 'docaligner-lcnet100.onnx', 4767987, 'f4117b786e3a18470f3865c93f3c2bd69d9b998edd60f385574a5c665e79594e')]
    },
    {
      id: 'uvdoc', label: '문서 평면 보정 (UVDoc)', sort: 4,
      badge: '30.6MB · Apache 2.0', license: 'Apache 2.0', licenseOk: true,
      repo: 'PaddlePaddle/UVDoc', rev: '16c3f0ea9c2f0c6a57e24160f7eeaa7574613fa3',
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired',
      runtimeNote: 'Paddle 포맷(ONNX 변환 필요) · 런타임 미연결 — 다운로드 보관용',
      note: '휘어진 종이 영수증을 직사각형으로 펴 주는 모델(원본 Paddle 가중치) · 온디맨드 SHA-256', totalBytes: 32054311,
      files: [f('PaddlePaddle/UVDoc', '16c3f0ea9c2f0c6a57e24160f7eeaa7574613fa3', 'inference.pdiparams', 32054311, '810488899520e0da843b9bd9769ba4949f1c81e357f0eceb12d4a7da459c3eca')]
    },
    {
      id: 'ppocr_multilang', label: '다국어 OCR 인식 팩 (영·라틴·중·키릴·아랍·태·슬라브·그리스)', sort: 5,
      badge: '68.8MB · Apache 2.0', license: 'Apache 2.0', licenseOk: true, repo: M92, rev: M92_REV,
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired',
      runtimeNote: '런타임 미연결(언어별 문자 사전 연결 필요) — 다운로드 보관용 · 현재 외국어는 ML Kit(한/영/일/중) 유지',
      note: '해외직구·수입식품·여행 영수증용 PP-OCRv5 언어별 인식 모델 8종 · 온디맨드 SHA-256', totalBytes: 72165536,
      files: [
        f(M92, M92_REV, 'en_PP-OCRv5_rec_mobile.onnx', 7872351, 'c3461add59bb4323ecba96a492ab75e06dda42467c9e3d0c18db5d1d21924be8'),
        f(M92, M92_REV, 'latin_PP-OCRv5_rec_mobile.onnx', 7904513, 'b20bd37c168a570f583afbc8cd7925603890efbcdc000a59e22c269d160b5f5a'),
        f(M92, M92_REV, 'ch_PP-OCRv5_rec_mobile.onnx', 16631306, '5825fc7ebf84ae7a412be049820b4d86d77620f204a041697b0494669b1742c5'),
        f(M92, M92_REV, 'cyrillic_PP-OCRv5_rec_mobile.onnx', 8074092, '90f761b4bfcce0c8c561c0cb5c887b0971d3ec01c32164bdf7374a35b0982711'),
        f(M92, M92_REV, 'arabic_PP-OCRv5_rec_mobile.onnx', 8023828, 'c1192e632d0baa9146ae5b756a0e635e3dc63c1733737ebfd1629e87144e9295'),
        f(M92, M92_REV, 'th_PP-OCRv5_rec_mobile.onnx', 7915294, 'de541dd83161c241ff426f7ecfd602a0ba77d686cf3ab9a6c255ea82fd08006e'),
        f(M92, M92_REV, 'eslav_PP-OCRv5_rec_mobile.onnx', 7911802, '08705d6721849b1347d26187f15a5e362c431963a2a62bfff4feac578c489aab'),
        f(M92, M92_REV, 'el_PP-OCRv5_rec_mobile.onnx', 7832350, 'b4368bccd557123c702b7549fee6cd1e94b581337d1c9b65310f109131542b7f')
      ]
    },
    {
      id: 'ppocr_npu_snapdragon', label: '갤럭시 NPU OCR (PP-OCRv5 zh·ko Snapdragon int8)', sort: 6,
      badge: '18.1MB · Apache 2.0', license: 'Apache 2.0', licenseOk: true,
      repo: 'nrl-ai/pp-ocrv5-zh-ko-snapdragon-int8', rev: '2ebf939bb1097dea805dcec576924b5e0eef622f',
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired',
      runtimeNote: '런타임 미연결(TFLite QNN/NNAPI) — 다운로드 보관용 · 미지원 기기는 CPU 폴백',
      note: 'Snapdragon 8 Gen 2~ (SM8550·SM8650·SM8750·SM8850) int8 TFLite OCR 묶음 · 온디맨드 SHA-256', totalBytes: 18984264,
      files: [f('nrl-ai/pp-ocrv5-zh-ko-snapdragon-int8', '2ebf939bb1097dea805dcec576924b5e0eef622f', 'pp_ocrv5-tflite-int8.zip', 18984264, '18ebf4c07719d12de471445bf00d794429953214c5b08ae5e717e330fea67f66')]
    },
    {
      id: 'peridoc_npu', label: 'PeriDoc NPU OCR (칩셋별 SM8550/8650/8750/8850)', sort: 7,
      badge: '카탈로그 · Apache 2.0', license: 'Apache 2.0', licenseOk: true,
      repo: 'dlsxj101/peridoc-ocr-npu', rev: '69fbe54f030bd7a0fa96563a02fd0647fab6326b',
      gated: false, catalogOnly: true, downloadable: false, runtime: 'not_wired',
      runtimeNote: '칩셋 선택 다운로드·런타임 미연결 — 카탈로그 참고용(파일별 53.6MB × 4)',
      note: 'Snapdragon 8 Gen 2~ 칩셋별 NPU OCR 묶음(각 53.6MB) · 메타데이터·SHA-256 검증 완료 · 앱 다운로드 미연결', totalBytes: 225229826,
      files: [
        f('dlsxj101/peridoc-ocr-npu', '69fbe54f030bd7a0fa96563a02fd0647fab6326b', 'ocr-npu-SM8550.zip', 56153656, 'a65c15c81a6a62d6f1c1b573a83a9fadb546912b0233e3a04a75f8825f48629a'),
        f('dlsxj101/peridoc-ocr-npu', '69fbe54f030bd7a0fa96563a02fd0647fab6326b', 'ocr-npu-SM8650.zip', 56156691, '899047d05ae07ea687251aac0e516a90c8c0d1a4325ee0fbde04b2994a1242fe'),
        f('dlsxj101/peridoc-ocr-npu', '69fbe54f030bd7a0fa96563a02fd0647fab6326b', 'ocr-npu-SM8750.zip', 56276994, 'ece5fded667f017d9968fd9aecfbc5824762c72e4a568ccc58636f0c66e80a1d'),
        f('dlsxj101/peridoc-ocr-npu', '69fbe54f030bd7a0fa96563a02fd0647fab6326b', 'ocr-npu-SM8850.zip', 56642485, '3e75e1346fd138a67eee44c146a27ad8c231cb583080071569658b29037957b2')
      ]
    },
    {
      id: 'koen_e5_tiny', label: '한·영 초경량 의미 검색 (KoEn-E5-Tiny int8)', sort: 8,
      badge: '39.3MB · Apache 2.0', license: 'Apache 2.0', licenseOk: true,
      repo: 'exp-models/dragonkue-KoEn-E5-Tiny-ONNX', rev: '5cf599a8cd6577f2f12a026130ad50132e472cfd',
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired',
      runtimeNote: '런타임 미연결 — 다운로드 보관용',
      note: '한국어·영어 문장 임베딩 int8 arm64 모델 + tokenizer · 온디맨드 SHA-256', totalBytes: 41207536,
      files: [
        f('exp-models/dragonkue-KoEn-E5-Tiny-ONNX', '5cf599a8cd6577f2f12a026130ad50132e472cfd', 'onnx/model_qint8_arm64.onnx', 38275821, 'd463c9b1c29f3202d510e2836265d60f9e6e6dd518c5930ba865700646489bd4'),
        f('exp-models/dragonkue-KoEn-E5-Tiny-ONNX', '5cf599a8cd6577f2f12a026130ad50132e472cfd', 'tokenizer.json', 2931715, 'a6dd38d692ac1caa6d5dbc195d92f1f978b5c74ec60e02ed15fdf04404742fe3')
      ]
    },
    {
      id: 'functiongemma_270m', label: 'FunctionGemma 270M IT (함수 호출)', sort: 9,
      badge: '참고 · Gated', license: 'Gemma Terms of Use', licenseOk: false,
      repo: 'google/functiongemma-270m-it', rev: '39eccb091651513a5dfb56892d3714c1b5b8276c',
      gated: true, catalogOnly: true, downloadable: false, runtime: 'not_wired',
      runtimeNote: 'HF 게이트 승인 필요 · 다운로드 차단 · 네이티브 런타임 미연결',
      note: 'Gemma 이용약관(상업 이용 제한 있음) · 앱 번들/자동 다운로드 안 함 · HF 승인 계정으로만 별도 취득', totalBytes: 288440320,
      files: [f('google/functiongemma-270m-it', '39eccb091651513a5dfb56892d3714c1b5b8276c', 'tiny_garden.litertlm', 288440320, '')]
    }
  ];
  PACKS.sort(function (a, b) { return a.sort - b.sort; });

  /* ---------- v2.0.0 S급 무료 모델 4종 (모두 기본 APK 미번들 0MB · 온디맨드 + 크기/SHA-256 검증) ---------- */
  var SMOL = 'litert-community/SmolVLM2-500M', SMOL_REV = 'e38afcf3e24125edc4fc977de33406b09cc26aaf';
  var DINO = 'onnx-community/dinov2-small-ONNX', DINO_REV = '08c606e3123472a388efa59181b677d428f69bbd';
  var MCLIP = 'Xenova/mobileclip_s0', MCLIP_REV = '757d59c9c6870a76a4b0306f05f5061bca15c39f';
  var BEAUTY = 'ThakiCloud/BeautyPackOCR-KO', BEAUTY_REV = 'a0081394b3e9a73dc5ba7758e97a59d1f2faa95a';
  var V2_RUNTIME_NOTE = '추론 런타임 연결 예정 — 지금은 다운로드 보관·SHA-256 검증까지';
  var MSG_TIER2_CONFIRM_JS = '살짝 느리거나 뜨거워질 수 있어요';

  var V2_PACKS = [
    {
      id: 'smolvlm2_500m', label: 'SmolVLM2-500M int4 (온디바이스 VLM · 최신형 끝판왕)', sort: 20,
      badge: '346.3MB · Apache 2.0', license: 'Apache 2.0', licenseOk: true, repo: SMOL, rev: SMOL_REV,
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired', runtimeNote: V2_RUNTIME_NOTE,
      note: '최신형(Tier 3) 풀옵션 · LiteRT-LM 500M int4 · 363,085,824 bytes 실측 · 기본 APK 미포함', totalBytes: 363085824,
      version: '2.0.0', minTier: 2, tierHint: '중급형(Tier 2) 이상 Wi-Fi 확인 · 최신형(Tier 3) 풀옵션', licenseFamily: 'Apache-2.0',
      files: [f(SMOL, SMOL_REV, 'SmolVLM2-500M.litertlm', 363085824, '7b432bbc0a5c54ba15ecb2f039a7711c1cfb1fe38badec01397a076b5043f74e')]
    },
    {
      id: 'dinov2_small', label: 'DINOv2-Small (각도·그림자 변화 앞면 매칭 최상급)', sort: 21,
      badge: '23.3MB · Apache 2.0', license: 'Apache 2.0', licenseOk: true, repo: DINO, rev: DINO_REV,
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired', runtimeNote: V2_RUNTIME_NOTE,
      note: '중급형(Tier 2) 추천 · ONNX INT8 · 기준 모델 facebook/dinov2-small (Apache 2.0) · 24,427,763 bytes 실측', totalBytes: 24427763,
      version: '2.0.0', minTier: 2, tierHint: '중급형(Tier 2) 이상 추천 · 최신형 권장', licenseFamily: 'Apache-2.0',
      files: [f(DINO, DINO_REV, 'onnx/model_int8.onnx', 24427763, 'e48d69984ee26d089e5c690cb39a727e38b95e2a525d7269f5ac366b02a6c22a')]
    },
    {
      id: 'mobileclip_s0', label: 'MobileCLIP-S0 비전 인코더 (제로샷 앞면 개념 분류)', sort: 22,
      badge: '11.3MB · Apple BSD형', license: 'Apple ML-MobileCLIP License (BSD형 · 상업 허용 · 고지 필수)', licenseOk: true, repo: MCLIP, rev: MCLIP_REV,
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired', runtimeNote: V2_RUNTIME_NOTE,
      note: '보급형부터 기본 후보 · © Apple Inc. 라이선스 원문은 docs/THIRD_PARTY_LICENSES.md · 11,846,808 bytes 실측', totalBytes: 11846808,
      version: '2.0.0', minTier: 1, tierHint: '보급형(Tier 1)부터 기본 후보', licenseFamily: 'Apple-ML-MobileCLIP',
      files: [f(MCLIP, MCLIP_REV, 'onnx/vision_model_int8.onnx', 11846808, '7a1b45f57fb9f3cde9d325759883e9451d7281336caeb9c576ae918e72080f0b')]
    },
    {
      id: 'beautypackocr_ko', label: 'BeautyPackOCR-KO (한국 화장품·의약품 패키지 OCR·날짜)', sort: 23,
      badge: '130.2MB · Apache 2.0', license: 'Apache 2.0 (+ NOTICE · AI Hub 633 학습 가중치)', licenseOk: true, repo: BEAUTY, rev: BEAUTY_REV,
      gated: false, catalogOnly: false, downloadable: true, runtime: 'not_wired', runtimeNote: V2_RUNTIME_NOTE,
      note: '중급형(Tier 2) 추천 · crnn_633 + det_db_resnet50 · NOTICE 포함(원본 학습 데이터 미포함) · 136,554,109 bytes 실측', totalBytes: 136554109,
      version: '2.0.0', minTier: 2, tierHint: '중급형(Tier 2) 이상 추천', licenseFamily: 'Apache-2.0+NOTICE',
      files: [
        f(BEAUTY, BEAUTY_REV, 'crnn_633.onnx', 35635100, '8bf171bd02d69d4cafc0199f77b888fdbc7027420dab20bce4f3d99f36c00e60'),
        f(BEAUTY, BEAUTY_REV, 'det_db_resnet50.onnx', 100919009, 'adb85ddc75bae8174c981dca07a341fec1ba11f59d86c29d5212cc2f4fc66aa9')
      ]
    }
  ];
  V2_PACKS.sort(function (a, b) { return a.sort - b.sort; });
  // ── v2.0.2 — 차기 다운로드형 고급 비서 팩 참고 카탈로그 (Apache 2.0 · 기본 번들 0MB · 다운로드/런타임 미연결) ──
  var V202_PACKS = [
    { id: 'songgot_12l', label: 'songgot-12l / songgot-m (한국어 전용 초경량 온디바이스 툴콜링)', sort: 30,
      badge: 'Apache 2.0 · 50M/126M GGUF · 참고 카탈로그', license: 'Apache 2.0', licenseOk: true, repo: 'palette-lab/songgot-12l', rev: '',
      gated: false, catalogOnly: true, downloadable: false, runtime: 'not_wired', runtimeNote: '차기 다운로드형 비서 팩 후보 — 기본 번들 0MB · 추론 런타임 미연결',
      note: '한국어 전용 초경량 툴콜링(함수명 정확도 73.8%) · 멀티턴/잡담 불가 → 명령 실행기 후보 · 기본 APK 미포함',
      version: '2.0.2', licenseFamily: 'Apache-2.0', minTier: 3, files: [] },
    { id: 'kotraj_qwen35_2b', label: 'kotraj-qwen3.5-2B (한국어 멀티턴 툴콜링 2B)', sort: 31,
      badge: 'Apache 2.0 · 2B · 참고 카탈로그', license: 'Apache 2.0', licenseOk: true, repo: 'drlee1/kotraj-qwen3.5-2B', rev: '',
      gated: false, catalogOnly: true, downloadable: false, runtime: 'not_wired', runtimeNote: 'Tier 3 최신형 선택형 팩 후보 — 기본 번들 0MB · 추론 런타임 미연결',
      note: '한국어 멀티턴 툴콜링 pass@1 0.746(+23.2%p) · 차기 Tier 3 선택형 팩 후보 · 기본 APK 미포함',
      version: '2.0.2', licenseFamily: 'Apache-2.0', minTier: 3, files: [] },
    { id: 'koelectra_intent', label: 'koelectra-intent-classifier (경량 한국어 의도 분류 레퍼런스)', sort: 32,
      badge: 'Apache 2.0 · 경량 · 참고 카탈로그', license: 'Apache 2.0', licenseOk: true, repo: 'mjuclaw/koelectra-intent-classifier', rev: '',
      gated: false, catalogOnly: true, downloadable: false, runtime: 'not_wired', runtimeNote: '레퍼런스 모델 — 기본 번들 0MB · 추론 런타임 미연결',
      note: '경량 의도 분류 레퍼런스(7.9~35ms · F1 93.5~97.9%) · 로컬 규칙 우선 원칙 유지 · 기본 APK 미포함',
      version: '2.0.2', licenseFamily: 'Apache-2.0', minTier: 1, files: [] }
  ];
  var ALL_PACKS = PACKS.concat(V2_PACKS);
  ALL_PACKS.sort(function (a, b) { return a.sort - b.sort; });

  function packById(id) { for (var i = 0; i < ALL_PACKS.length; i++) if (ALL_PACKS[i].id === id) return ALL_PACKS[i]; return null; }
  function fmtMB(bytes) { var mib = (Number(bytes) || 0) / 1048576; return (mib >= 10 ? mib.toFixed(1) : mib.toFixed(2)) + 'MB'; }
  function $id(id) { try { return document.getElementById(id); } catch (e) { return null; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function cap() { try { return window.Capacitor || null; } catch (e) { return null; } }
  function isNativeAndroid() {
    try {
      var c = cap(); if (!c) return false;
      var p = (typeof c.getPlatform === 'function') ? String(c.getPlatform()) : String(c.platform || 'web');
      var n = (typeof c.isNativePlatform === 'function') ? !!c.isNativePlatform() : (!!p && p !== 'web');
      return n && p === 'android';
    } catch (e) { return false; }
  }
  function plugin() {
    try {
      var c = cap(); if (!c) return null;
      var pl = c.Plugins && c.Plugins.PaddleOcr;
      if (!pl && typeof c.registerPlugin === 'function') { try { pl = c.registerPlugin('PaddleOcr'); } catch (e) { pl = null; } }
      if (pl && typeof pl.then === 'function') return null;
      return pl || null;
    } catch (e) { return null; }
  }

  var state = { native: false, supported: false, packs: {}, progress: { active: false, percent: 0, bytes: 0, totalBytes: 0, pack: '' }, error: '', phase: 'web', checked: false };
  var _timer = null;

  function mergeNative(r) {
    if (!r || !r.ok) return;
    var map = {};
    (r.packs || []).forEach(function (p) {
      map[p.id] = { installed: !!p.installed, verified: !!p.verified, downloadable: p.downloadable !== false && !p.gated && !p.catalogOnly, gated: !!p.gated, catalogOnly: !!p.catalogOnly, totalBytes: Number(p.totalBytes) || 0 };
    });
    state.packs = map;
    var pr = r.progress || {};
    state.progress = { active: !!pr.active, percent: Number(pr.percent) || 0, bytes: Number(pr.bytes) || 0, totalBytes: Number(pr.totalBytes) || 0, pack: String(pr.pack || '') };
    if (pr.active) state.phase = 'downloading';
    else if ((r.packs || []).some(function (p) { return p.installed; })) state.phase = 'installed';
    else state.phase = 'missing';
    if (r.error && !pr.active) state.error = String(r.error);
    notifyTier();
  }

  function refreshStatus() {
    state.native = isNativeAndroid();
    if (!state.native) { state.phase = 'web'; state.supported = false; state.checked = true; renderSettings(); return Promise.resolve(state); }
    var pl = plugin();
    if (!pl || typeof pl.advancedStatus !== 'function') { state.phase = 'unsupported'; state.checked = true; renderSettings(); return Promise.resolve(state); }
    state.supported = true;
    return Promise.resolve(pl.advancedStatus()).then(function (r) {
      state.checked = true;
      if (r && r.ok) mergeNative(r); else { state.phase = 'error'; state.error = (r && r.error) || '상태를 읽지 못했어요'; }
      renderSettings(); return state;
    }, function (e) { state.checked = true; state.phase = 'error'; state.error = String((e && e.message) || e); renderSettings(); return state; });
  }

  function notifyTier() { try { if (window.WooriDeviceTier && WooriDeviceTier.onPacksChanged) WooriDeviceTier.onPacksChanged(); } catch (e) {} }

  function startPoll() {
    if (_timer) return;
    _timer = setInterval(function () {
      if (!state.progress.active) { try { clearInterval(_timer); } catch (e) {} _timer = null; return; }
      try { refreshStatus(); } catch (e) {}
    }, 350);
  }

  function download(id, opts) {
    opts = opts || {};
    var pk = packById(id); if (!pk) return Promise.resolve({ ok: false, error: '없는 고급 팩' });
    if (pk.gated) return Promise.resolve({ ok: false, reason: 'gated', error: 'HF 승인(게이트)과 Gemma 약관이 있어 앱에서 내려받지 않아요' });
    if (pk.catalogOnly || pk.downloadable === false) return Promise.resolve({ ok: false, reason: 'catalog_only', error: '카탈로그(메타데이터·SHA-256)만 등록 · 다운로드 실행은 아직 연결 전' });
    // 📱 v2.0.0 — 기기 등급 게이팅 (Tier 1 잠금 · Tier 2 SmolVLM2 경고 확인)
    var gate = (window.WooriDeviceTier && typeof WooriDeviceTier.canDownloadPack === 'function') ? WooriDeviceTier.canDownloadPack(id) : null;
    if (gate && gate.allowed === false) {
      state.error = gate.message || '이 폰에서는 지금 등급의 팩을 받을 수 없어요';
      renderSettings();
      return Promise.resolve({ ok: false, reason: 'tier_locked', gatedByTier: true, error: state.error });
    }
    if (gate && gate.needConfirm && !opts.confirmed && window.WooriDeviceTier && typeof WooriDeviceTier.confirmPackDownload === 'function') {
      return Promise.resolve(WooriDeviceTier.confirmPackDownload(id)).then(function (ok) {
        if (!ok) return { ok: false, reason: 'cancelled', error: '' };
        var o2 = {}; for (var k in opts) if (opts.hasOwnProperty(k)) o2[k] = opts[k]; o2.confirmed = true;
        return download(id, o2);
      });
    }
    if (!isNativeAndroid()) {
      var plw = plugin();
      if (plw && typeof plw.downloadAdvancedPack === 'function') { /* stub 테스트용 진행 */ }
      else return Promise.resolve({ ok: false, reason: 'web', error: '안드로이드 앱에서만 받을 수 있어요' });
    }
    var pl = plugin();
    if (!pl || typeof pl.downloadAdvancedPack !== 'function') return Promise.resolve({ ok: false, reason: 'unsupported', error: '이 버전에서는 고급 팩을 받을 수 없어요' });
    state.phase = 'downloading'; state.error = '';
    state.progress = { active: true, percent: 0, bytes: 0, totalBytes: pk.totalBytes, pack: id };
    renderSettings(); startPoll();
    return Promise.resolve(pl.downloadAdvancedPack({ pack: id })).then(function (r) {
      return refreshStatus().then(function () {
        var res = r || {};
        if (res.ok) { state.phase = 'installed'; try { if (window.wooriToast) wooriToast('🧠 고급 팩 저장 완료 — 크기+SHA-256 확인 ✓'); } catch (e) {} }
        else { state.error = res.error || '다운로드에 실패했어요'; state.phase = state.packs[id] && state.packs[id].installed ? 'installed' : 'missing'; }
        renderSettings(); return res;
      });
    }, function (e) { state.error = String((e && e.message) || e); state.phase = 'missing'; renderSettings(); return { ok: false, error: state.error }; });
  }

  function remove(id) {
    var pl = plugin();
    if (!pl || typeof pl.deleteAdvancedPack !== 'function') return Promise.resolve({ ok: false });
    return Promise.resolve(pl.deleteAdvancedPack({ pack: id })).then(function (r) {
      return refreshStatus().then(function () { try { if (window.wooriToast) wooriToast('🗑 고급 팩 파일을 삭제했어요'); } catch (e) {} return r || { ok: true }; });
    });
  }

  /** 상태 문구 — 등급 게이팅(AUTO)과 무관하게 팩 자체 상태만 정직하게 */
  function tierHintOf(pk) {
    var TD = window.WooriDeviceTier;
    if (pk.minTier && pk.minTier > 1) return pk.tierHint || '';
    return pk.tierHint || '';
  }

  function gateOf(pk) {
    try { if (window.WooriDeviceTier && typeof WooriDeviceTier.canDownloadPack === 'function') return WooriDeviceTier.canDownloadPack(pk.id); } catch (e) {}
    return { allowed: true, locked: false, needConfirm: false };
  }

  function isSfxOn() { try { return localStorage.getItem(K_SFX) !== '0'; } catch (e) { return true; } }
  function setSfx(on) { try { localStorage.setItem(K_SFX, on ? '1' : '0'); } catch (e) {} return !!on; }

  function statusOf(pk) {
    var st = state.packs[pk.id] || {};
    if (pk.gated) return '참고 카탈로그 — HF 승인·Gemma 약관으로 다운로드 차단';
    if (pk.catalogOnly) return '카탈로그만 — 칩셋 선택/다운로드 미연결';
    if (st.installed) return '저장됨 ✓ ' + fmtMB(pk.totalBytes) + ' · SHA-256 확인됨 ✓ · ' + pk.runtimeNote;
    if (state.phase === 'web') return '안드로이드 앱에서 받을 수 있어요 · ' + pk.runtimeNote;
    if (state.progress.active && state.progress.pack === pk.id) return '다운로드 중 ' + (state.progress.percent || 0) + '%';
    return '미설치 · ' + pk.runtimeNote;
  }

  function renderSettings() {
    var box = $id('advancedAiPacksBox'); if (!box) return;
    var native = state.native;
    var cards = PACKS.map(function (pk) {
      var st = state.packs[pk.id] || {};
      var canDl = native && pk.downloadable && !pk.gated && !pk.catalogOnly && state.phase !== 'downloading';
      var installing = state.progress.active && state.progress.pack === pk.id;
      var btn;
      if (pk.gated) {
        btn = '<span id="advBtn_' + pk.id + '" style="display:block;margin-top:6px;font-size:10.5px;font-weight:800;color:#8A5A12;background:#FFF4DC;border-radius:9px;padding:6px 8px;line-height:1.4;word-break:keep-all;">🔒 다운로드 차단 — HF 승인 필요 · 라이선스: ' + esc(pk.license) + '</span>';
      } else if (pk.catalogOnly) {
        btn = '<span id="advBtn_' + pk.id + '" style="display:block;margin-top:6px;font-size:10.5px;font-weight:800;color:#5A6E66;background:#EEF1F0;border-radius:9px;padding:6px 8px;line-height:1.4;word-break:keep-all;">📋 카탈로그만 — 다운로드 미연결 (' + esc(pk.license) + ')</span>';
      } else {
        btn = '<div style="display:flex;gap:6px;margin-top:6px;">'
          + '<button type="button" data-adv-act="' + (st.installed ? 'redownload' : 'download') + '" data-pack="' + pk.id + '" id="advBtn_' + pk.id + '" ' + ((canDl || (native && installing === false && state.phase === 'downloading' && false)) ? '' : 'disabled ') + 'style="flex:1 1 0;min-width:0;min-height:36px;border:0;border-radius:10px;background:' + (canDl ? '#2E9E7E' : '#B9CBC4') + ';color:#fff;font-size:11px;font-weight:900;font-family:inherit;cursor:' + (canDl ? 'pointer' : 'default') + ';padding:4px 6px;line-height:1.3;word-break:keep-all;">' + (installing ? ('⏳ ' + (state.progress.percent || 0) + '%') : (st.installed ? '✅ 저장됨 · 다시 받기' : ('⬇ 받기 (~' + fmtMB(pk.totalBytes) + ') · 0원'))) + '</button>'
          + (st.installed ? '<button type="button" data-adv-act="delete" data-pack="' + pk.id + '" style="flex:0 0 auto;min-width:56px;height:36px;border:0;border-radius:10px;background:#FBE9E7;color:#B23A2A;font-size:11px;font-weight:800;font-family:inherit;cursor:pointer;">🗑</button>' : '')
          + '</div>';
      }
      return '<div class="adv-pack-card" data-adv-pack="' + pk.id + '" style="background:#fff;border:1px solid var(--line);border-radius:10px;padding:8px 9px;">'
        + '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:6px;">'
        + '  <div style="font-size:11.5px;font-weight:900;color:#17231D;line-height:1.35;word-break:keep-all;min-width:0;">' + esc(pk.label) + '</div>'
        + '  <span style="flex:0 0 auto;font-size:9.5px;font-weight:800;color:' + (pk.licenseOk ? '#1E5B46' : '#8A5A12') + ';background:' + (pk.licenseOk ? '#E8F6F0' : '#FFF4DC') + ';border-radius:999px;padding:2px 6px;line-height:1.3;white-space:nowrap;">' + esc(pk.badge) + '</span>'
        + '</div>'
        + '<div style="font-size:10.5px;font-weight:800;color:#33493F;margin-top:3px;line-height:1.4;word-break:keep-all;">' + esc(statusOf(pk)) + '</div>'
        + '<div style="font-size:10px;color:var(--quiet);margin-top:2px;line-height:1.4;word-break:keep-all;">' + esc(pk.note) + ' · ' + esc(pk.license) + '</div>'
        + btn
        + '</div>';
    }).join('');

    box.innerHTML = ''
      + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">'
      + '  <div style="font-size:12.5px;font-weight:800;line-height:1.35;">🧠 고급 선택 팩 <span style="font-size:10.5px;font-weight:800;color:#1E5B46;">0MB · 필요할 때만</span></div>'
      + '</div>'
      + '<div style="font-size:10.5px;color:var(--quiet);margin-top:4px;line-height:1.45;word-break:keep-all;">기본 APK에는 넣지 않아요. 받을 때 크기+SHA-256을 확인한 뒤에만 저장하고, 추론 런타임이 아직 연결되지 않은 팩은 솔직하게 표시해요.</div>'
      + '<div id="scanSfxRow" style="display:flex;align-items:center;justify-content:space-between;gap:8px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:8px 9px;margin-top:8px;">'
      + '  <div style="min-width:0;"><div style="font-size:11.5px;font-weight:900;color:#17231D;">🔊 마트 스캐너 ‘띠~’ 소리 · 진동</div><div style="font-size:10px;color:var(--quiet);margin-top:2px;line-height:1.35;">확정 순간 짧은 비프음 + 25ms 진동 + 초록 테두리</div></div>'
      + '  <label style="display:flex;align-items:center;gap:5px;font-size:11px;font-weight:800;flex:0 0 auto;cursor:pointer;"><input type="checkbox" id="scanSfxToggle" style="width:18px;height:18px;"' + (isSfxOn() ? ' checked' : '') + '> 켜기</label>'
      + '</div>'
      + '<div id="advPackCards" style="display:grid;gap:6px;margin-top:8px;">' + cards + '</div>'
      + '<div style="font-size:10px;color:var(--quiet);margin-top:6px;line-height:1.45;word-break:keep-all;">📶 Wi-Fi 권장 · 한 번 받으면 오프라인 보관 · 사진·문서는 기기 밖으로 나가지 않아요.</div>'
      + (state.error ? '<div id="advPackError" style="font-size:10.5px;font-weight:800;color:var(--red);margin-top:4px;line-height:1.4;">' + esc(state.error) + '</div>' : '');
    renderV2Catalog();
  }

  /** v2.0.0 S급 무료 모델 4종 카탈로그 (별도 상자 #v2ModelCatalogBox · 기존 9종 카드 DOM 은 그대로 보존) */
  function renderV2Catalog() {
    var box = $id('v2ModelCatalogBox'); if (!box) return;
    var native = state.native;
    var cards = V2_PACKS.map(function (pk) {
      var st = state.packs[pk.id] || {};
      var g = gateOf(pk);
      var installing = state.progress.active && state.progress.pack === pk.id;
      var locked = g && g.allowed === false;
      var canDl = native && pk.downloadable && !pk.gated && !pk.catalogOnly && state.phase !== 'downloading' && !locked;
      var btn;
      if (locked) {
        btn = '<span id="v2Btn_' + pk.id + '" data-v2-locked="1" role="button" aria-disabled="true" style="display:block;margin-top:6px;min-height:36px;border-radius:10px;background:#E3E8E6;color:#7C8B85;font-size:11px;font-weight:900;padding:8px 8px;line-height:1.4;text-align:center;word-break:keep-all;">🔒 잠금 — ' + esc(g.message || '') + '</span>';
      } else {
        btn = '<div style="display:flex;gap:6px;margin-top:6px;">'
          + '<button type="button" data-v2-act="' + (st.installed ? 'redownload' : 'download') + '" data-pack="' + pk.id + '" id="v2Btn_' + pk.id + '" ' + (canDl ? '' : 'disabled ') + 'style="flex:1 1 0;min-width:0;min-height:36px;border:0;border-radius:10px;background:' + (canDl ? '#2E9E7E' : '#B9CBC4') + ';color:#fff;font-size:11px;font-weight:900;font-family:inherit;cursor:' + (canDl ? 'pointer' : 'default') + ';padding:4px 6px;line-height:1.3;word-break:keep-all;">' + (installing ? ('⏳ ' + (state.progress.percent || 0) + '%') : (st.installed ? '✅ 저장됨 · 다시 받기' : ('⬇ 받기 (~' + fmtMB(pk.totalBytes) + ') · 0원'))) + '</button>'
          + (st.installed ? '<button type="button" data-v2-act="delete" data-pack="' + pk.id + '" style="flex:0 0 auto;min-width:56px;height:36px;border:0;border-radius:10px;background:#FBE9E7;color:#B23A2A;font-size:11px;font-weight:800;font-family:inherit;cursor:pointer;">🗑</button>' : '')
          + '</div>';
        if (g && g.needConfirm && !st.installed) btn += '<div style="font-size:10px;font-weight:800;color:#8A5A12;margin-top:3px;line-height:1.4;word-break:keep-all;">⚠ 받기 누르면 확인 창이 떠요 — ' + esc(MSG_TIER2_CONFIRM_JS) + '</div>';
      }
      return '<div class="v2-pack-card" data-v2-pack="' + pk.id + '" id="v2PackCard_' + pk.id + '" style="background:#fff;border:1px solid var(--line);border-radius:10px;padding:8px 9px;">'
        + '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:6px;">'
        + '  <div style="font-size:11.5px;font-weight:900;color:#17231D;line-height:1.35;word-break:keep-all;min-width:0;">' + esc(pk.label) + '</div>'
        + '  <span style="flex:0 0 auto;font-size:9.5px;font-weight:800;color:' + (pk.licenseOk ? '#1E5B46' : '#8A5A12') + ';background:' + (pk.licenseOk ? '#E8F6F0' : '#FFF4DC') + ';border-radius:999px;padding:2px 6px;line-height:1.3;white-space:nowrap;">' + esc(pk.badge) + '</span>'
        + '</div>'
        + '<div style="font-size:10.5px;font-weight:800;color:#33493F;margin-top:3px;line-height:1.4;word-break:keep-all;">' + esc(statusOf(pk)) + '</div>'
        + '<div style="font-size:10px;color:var(--quiet);margin-top:2px;line-height:1.4;word-break:keep-all;">' + esc(pk.note) + ' · ' + esc(pk.license) + '</div>'
        + '<div style="font-size:10px;font-weight:800;color:#1C5B45;margin-top:2px;line-height:1.4;word-break:keep-all;">📱 ' + esc(tierHintOf(pk)) + '</div>'
        + btn
        + '</div>';
    }).join('');
    box.innerHTML = ''
      + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">'
      + '  <div style="font-size:12.5px;font-weight:800;line-height:1.35;">✨ v2.0 S급 무료 모델 <span style="font-size:10.5px;font-weight:800;color:#1E5B46;">0MB · 필요할 때만</span></div>'
      + '</div>'
      + '<div style="font-size:10.5px;color:var(--quiet);margin-top:4px;line-height:1.45;word-break:keep-all;">기본 APK에는 한 개도 넣지 않아요. Wi-Fi에서 고를 때만 받고, 크기+SHA-256을 확인한 뒤 기기 안에 보관해요. 추론 런타임이 아직 연결되지 않은 팩은 솔직하게 표시해요.</div>'
      + (state.error ? '<div id="v2PackError" style="font-size:10.5px;font-weight:800;color:var(--red);margin-top:4px;line-height:1.4;">' + esc(state.error) + '</div>' : '')
      + '<div id="v2PackCards" style="display:grid;gap:6px;margin-top:8px;">' + cards + '</div>'
      + '<div id="v2LicenseSummary" style="font-size:10px;color:var(--quiet);margin-top:6px;line-height:1.5;word-break:keep-all;">📜 라이선스 고지 · MobileCLIP-S0: Apple ML-MobileCLIP License(BSD형·상업 허용·© Apple Inc. 원문 필수) · DINOv2-Small: Apache 2.0(© facebook) · BeautyPackOCR-KO: Apache 2.0 + NOTICE(© ThakiCloud · AI Hub 633 학습 가중치, 원본 데이터 미포함) · SmolVLM2-500M: Apache 2.0(© Hugging Face) · 전체 원문은 docs/THIRD_PARTY_LICENSES.md</div>';
  }

  function bindUi() {
    if (window.__pjsAdvPacksUiBound) return; window.__pjsAdvPacksUiBound = true;
    document.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('[data-adv-act], [data-v2-act]') : null;
      if (!t) return;
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e0) {}
      var act = t.getAttribute('data-adv-act') || t.getAttribute('data-v2-act'); var id = t.getAttribute('data-pack');
      if (act === 'download' || act === 'redownload') download(id);
      else if (act === 'delete') remove(id);
    });
    document.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t && t.id === 'scanSfxToggle') {
        setSfx(!!t.checked);
        try { if (window.WooriLiveScan && WooriLiveScan.setSfxEnabled) WooriLiveScan.setSfxEnabled(!!t.checked); } catch (e) {}
      }
    });
  }

  function boot() {
    bindUi(); renderSettings(); refreshStatus();
    try {
      if (typeof window.openSettingsSheet === 'function' && !window.openSettingsSheet.__advPacksWrapped) {
        var orig = window.openSettingsSheet;
        var wrapped = function () { var r = orig.apply(this, arguments); setTimeout(function () { try { refreshStatus(); } catch (e) {} }, 30); return r; };
        wrapped.__advPacksWrapped = true;
        window.openSettingsSheet = wrapped;
      }
    } catch (e) {}
    setInterval(function () { try { var sheet = $id('hubNameBackdrop'); if (sheet && sheet.classList && sheet.classList.contains('open') && state.native && !state.progress.active) refreshStatus(); } catch (e2) {} }, 6000);
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }

  // 🔥 v2.0.2 — peridoc-ocr-npu 는 S24 울트라 전용이 아니라 스냅드래곤 S23~S26 (SM8550·SM8650·SM8750·SM8850) 칩별 자동 매칭
  //   · 기본 번들 0MB · Wi-Fi 선택 팩(사용자가 받을 때만 다운로드) · 실기기 SoC 모델을 보고 맞는 zip 을 골라 준다
  var PERIDOC_CHIPS = ['SM8550', 'SM8650', 'SM8750', 'SM8850'];
  function peridocChipForSoc(text) {
    var t = String(text || '').toUpperCase();
    if (!t) return '';
    for (var i = 0; i < PERIDOC_CHIPS.length; i++) { if (t.indexOf(PERIDOC_CHIPS[i]) >= 0) return PERIDOC_CHIPS[i]; }
    // 별칭(스냅드래곤 8 Gen 2/3/4)도 같은 칩으로 매칭
    if (/8\s*GEN\s*2|8GEN2/.test(t)) return 'SM8550';
    if (/8\s*GEN\s*3|8GEN3|8\s*ELITE/.test(t) === false && /8\s*GEN\s*3|8GEN3/.test(t)) return 'SM8650';
    if (/8\s*ELITE|8\s*GEN\s*4|8GEN4/.test(t)) return 'SM8750';
    return '';
  }
  function peridocFileForSoc(text) {
    var pack = packById('peridoc_npu'); if (!pack) return null;
    var chip = peridocChipForSoc(text); if (!chip) return null;
    var hit = (pack.files || []).filter(function (x) { return x && x.name === ('ocr-npu-' + chip + '.zip'); })[0] || null;
    return hit ? { chip: chip, file: hit, pack: pack } : null;
  }
  function peridocMatchedForDevice() {
    try {
      var st = (window.WooriDeviceTier && typeof window.WooriDeviceTier.state === 'function') ? window.WooriDeviceTier.state() : null;
      var sp = (st && (st.specs || st)) || {};
      var txt = [sp.socModel, sp.hardware, sp.model, sp.soc].filter(Boolean).join(' ');
      return peridocFileForSoc(txt);
    } catch (e) { return null; }
  }

  window.WooriAdvancedPacks = {
    VERSION: VERSION,
    RELEASE: RELEASE,
    PACKS: PACKS,
    V2_PACKS: V2_PACKS,
    V202_PACKS: V202_PACKS,
    ALL_PACKS: ALL_PACKS,
    PERIDOC_CHIPS: PERIDOC_CHIPS,
    peridocChipForSoc: peridocChipForSoc,
    peridocFileForSoc: peridocFileForSoc,
    peridocMatchedForDevice: peridocMatchedForDevice,
    packById: packById,
    state: function () { return state; },
    refreshStatus: refreshStatus,
    download: download,
    remove: remove,
    renderSettings: renderSettings,
    renderV2Catalog: renderV2Catalog,
    gateOf: gateOf,
    isSfxOn: isSfxOn, setSfx: setSfx,
    fmtMB: fmtMB,
    _internals: { packById: packById, mergeNative: mergeNative, _setState: function (p) { if (p) for (var k in p) if (p.hasOwnProperty(k)) state[k] = p[k]; renderSettings(); } }
  };
})();
