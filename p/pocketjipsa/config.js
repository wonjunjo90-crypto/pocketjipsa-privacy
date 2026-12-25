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
  // 🛍️ 스토어판 (main 브랜치 · Google Play AAB)
  // ------------------------------------------------------------
  // · AdMob 광고 정상 ON (보상형: AI 사진 분석 크레딧·매월 1일 소비 분석)
  // · AI 무료 체험 10장 제한 (ANDROID_ID 기준 · 크레딧 충전 시 +3장)
  // · PDF 첨부 최대 3쪽 제한 (전용판 personal 만 무제한 분할)
  // ============================================================
  EDITION: "store",
  ADS_ENABLED: true,
  AI_UNLIMITED: false,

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
