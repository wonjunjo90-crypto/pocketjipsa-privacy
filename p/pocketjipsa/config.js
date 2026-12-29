// ============================================================
// 포켓집사 — Supabase 연결 설정
// ============================================================
window.APP_CONFIG = {
  SUPABASE_URL: "https://xefqpdnjechxudqybubt.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhlZnFwZG5qZWNoeHVkcXlidWJ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc3NzA3ODIsImV4cCI6MjExMzM0Njc4Mn0.q-wdNjOwQjgpoVWYJRqNK0MEf324z9-xB9KknPkFwRY",
  QUOTES_FUNCTION_URL: "https://xefqpdnjechxudqybubt.supabase.co/functions/v1/quotes",
  AI_FUNCTION_URL: "https://xefqpdnjechxudqybubt.supabase.co/functions/v1/ai-assistant",
  COMMUNITY_DICT_FUNCTION_URL: "https://xefqpdnjechxudqybubt.supabase.co/functions/v1/community-dict",
  SYNC_POLL_MS: 4000,

  // ============================================================
  // 🏠 전용판 (personal-couple 브랜치 · Android APK + 아이폰 PWA)
  // ------------------------------------------------------------
  // · 스토어 main 앱(ADS_ENABLED:true, AI 무료 체험 10장 제한)과는 별개로,
  //   이 개인판은 광고 0개 · AI 무제한(무료 체험 10장/하루 30장/크레딧 한도 없음)으로 동작한다.
  // · AI_PERSONAL_KEY 는 Edge Function(ai-assistant)이 PERSONAL_EDITION_KEY 비밀값과 비교해
  //   개인판 요청에만 한도를 풀어 주는 열쇠다. (개인 데이터 아님 · 서버의 가구 데이터 접근에는 쓰이지 않음)
  // ============================================================
  EDITION: "personal",
  ADS_ENABLED: false,
  AI_UNLIMITED: true,
  AI_PERSONAL_KEY: "afc9507715333fdac06fe5e9f62e46dc",
  QUICK_BAR_DEFAULT_ON: true,

  // ============================================================
  // Google AdMob (2026-12-23 발급 · 포켓집사)
  // ------------------------------------------------------------
  // · 앱 ID 는 AndroidManifest 의 com.google.android.gms.ads.APPLICATION_ID
  //   메타데이터로 scripts/patch-android-template.js 가 빌드 때 주입한다.
  // · 보상형 광고: AI 사진 분석 크레딧 충전(+3장) · 매월 1일 소비 분석
  // · AdMob 심사 전·웹·테스트 환경에서는 rewarded-ads.js 가 자동 폴백한다.
  // ============================================================
  ADMOB_APP_ID: "ca-app-pub-3482874890869861~5816459413",
  ADMOB_REWARDED_AI_ID: "ca-app-pub-3482874890869861/9180989351",
  ADMOB_REWARDED_MONTHLY_AD_ID: "ca-app-pub-3482874890869861/9180989351",
  ADMOB_REWARDED_AD_IDS: {
    ai_photo_analysis: "ca-app-pub-3482874890869861/9180989351",
    monthly_budget_advice: "ca-app-pub-3482874890869861/9180989351"
  },
  ADMOB_TEST_MODE: false
};
