/* ============================================================
 * 포켓집사 — 👁️ 오프라인 눈 (0원 · ML Kit Image Labeling · 보조 힌트 전용)  v1.0.216
 * ------------------------------------------------------------
 * · 안드로이드 앱의 WooriVisualEye 플러그인(labelImage)을 불러 사진 속 사물 라벨을 받아
 *   살림 카테고리(과자·음료·유제품…)와 보관 위치(냉장/냉동/팬트리) 힌트로 바꾼다.
 *     - 기본 모델: ML Kit Image Labeling 400+ 사물 (영문 라벨, 0원·오프라인·권한 0건)
 *     - 커스텀 모델: assets/pocketjipsa_eye.tflite (AI Hub 상품 14대 분류 등 한국어 라벨) — 있으면 자동 우선
 * · ⚠️ 우선순위 불변 규칙 (절대 준수)
 *     pjs_my_barcodes(내 바코드) > 내장 바코드 37.8만 팩 > 음성 입력 > OCR 명확한 상품명 > visual-eye 힌트
 *     → visual-eye 는 '보조 힌트' 전용이다. 슬롯·확정값(이름·바코드·수량·기한)을 절대 덮어쓰지 않는다.
 * · 웹/브라우저(PWA·데스크톱) 처럼 네이티브 플러그인이 없는 환경에서는 조용히 건너뛴다
 *   (예외 0 · pageerror 0 — 화면에는 아무것도 띄우지 않음).
 * ============================================================ */
(function (root) {
  'use strict';

  var VERSION = '1.0.216';

  /** 보관 위치 → 1줄 힌트 문구 */
  var STORAGE_LABEL = { fridge: '냉장 추천', freezer: '냉동 추천', pantry: '팬트리 추천' };

  /** 확정 출처 우선순위 (높을수록 강함). visual-eye 는 언제나 최하위(1) */
  var SOURCE_RANK = { visual_eye: 1, ocr_name: 2, voice: 3, pack_barcode: 4, my_barcode: 5 };
  var SOURCE_LABEL = { visual_eye: '오프라인 눈 힌트', ocr_name: 'OCR 상품명', voice: '음성 입력', pack_barcode: '내장 바코드팩', my_barcode: '내 바코드' };

  /** AI Hub 커스텀 모델(2차 저작물 .tflite)을 앱에 넣었을 때 표시하는 출처 표기 */
  var CUSTOM_ATTRIBUTION = '한국지능정보사회진흥원(AI-Hub) 사업결과 활용';

  /* ---------------- 일반 규칙 매핑 테이블 ----------------
   * · match       : 영문 ML Kit 기본 라벨 + 한국어(AI Hub 14대 분류 + 신선·변형 5종) 라벨
   * · category    : 살림 카테고리 (AI Hub 14대 분류 명칭과 동일하게 맞춤)
   * · storage     : fridge(냉장) | freezer(냉동) | pantry(팬트리·실온) | null(판단 불가)
   * · kind        : food(먹는 것) | nonfood(생활·화장·약)
   * 순서가 곧 우선순위다 — 구체적인 복합어(예: ice cream)를 일반어(cream)보다 앞에 둔다. */
  var RULES = [
    /* --- 주류 --- */
    { id: 'alcohol', category: '주류', storage: 'fridge', kind: 'food',
      match: ['주류', '와인', '맥주', '소주', '막걸리', '위스키', 'wine', 'wine bottle', 'beer', 'beer bottle', 'liquor', 'alcohol', 'cocktail', 'champagne', 'whiskey', 'vodka', 'sake', 'soju'] },

    /* --- 커피·차 --- */
    { id: 'coffee_tea', category: '커피차', storage: 'pantry', kind: 'food',
      match: ['커피차', '커피', '차', '홍차', '녹차', '커피믹스', 'coffee', 'tea', 'tea bag', 'espresso', 'latte', 'cappuccino', 'americano', 'green tea', 'black tea', 'herbal tea', 'coffee bean'] },

    /* --- 디저트 (빵·케이크·아이스크림) --- */
    { id: 'dessert', category: '디저트', storage: 'pantry', kind: 'food',
      match: ['디저트', '케이크', '빵', '식빵', '도넛', '와플', '푸딩', '젤리', '마카롱', '베이커리', 'dessert', 'cake', 'pastry', 'bread', 'bun', 'donut', 'doughnut', 'pie', 'muffin', 'waffle', 'pancake', 'pudding', 'jelly', 'croissant', 'toast', 'bakery', 'cookie cake'] },
    { id: 'icecream', category: '디저트', storage: 'freezer', kind: 'food',
      match: ['아이스크림', 'ice cream', 'icecream', 'frozen yogurt', 'gelato', 'sorbet', 'popsicle'] },

    /* --- 과자 --- */
    { id: 'snack', category: '과자', storage: 'pantry', kind: 'food',
      match: ['과자', '스낵', '쿠키', '비스킷', '크래커', '칩', '사탕', '초콜릿', '젤리빈', 'snack', 'snacks', 'cookie', 'cookies', 'biscuit', 'cracker', 'crackers', 'chips', 'potato chips', 'candy', 'chocolate', 'pretzel', 'popcorn', 'cereal bar', 'granola bar'] },

    /* --- 면류 --- */
    { id: 'noodle', category: '면류', storage: 'pantry', kind: 'food',
      match: ['면류', '라면', '국수', '파스타', '우동', '소면', '당면', 'noodle', 'noodles', 'pasta', 'ramen', 'spaghetti', 'udon', 'instant noodles', 'macaroni'] },

    /* --- 상온 HMR · 간편식 --- */
    { id: 'hmr', category: '상온HMR', storage: 'pantry', kind: 'food',
      match: ['상온hmr', '간편식', '즉석밥', '도시락', '레토르트', '카레', '죽', '햇반', '컵밥', 'instant food', 'ready meal', 'bento', 'lunch box', 'tv dinner', 'curry', 'retort', 'porridge', 'instant rice', 'meal kit', 'soup', 'stew', 'fast food', 'hamburger', 'burger', 'pizza', 'sandwich', 'hot dog', 'fried chicken'] },

    /* --- 곡물·조미료 --- */
    { id: 'grain', category: '곡물·조미료', storage: 'pantry', kind: 'food',
      match: ['곡물', '쌀', '시리얼', '밀가루', '설탕', '콩', 'rice', 'grain', 'cereal', 'flour', 'sugar', 'corn', 'bean', 'beans', 'oat', 'oats', 'oatmeal'] },

    /* --- 소스·양념 --- */
    { id: 'sauce', category: '소스', storage: 'pantry', kind: 'food',
      match: ['소스', '케첩', '마요네즈', '드레싱', '간장', '식초', '기름', '소금', '후추', '양념', '잼', '꿀', '시럽', '고추장', '된장', 'sauce', 'ketchup', 'mustard', 'mayonnaise', 'mayo', 'dressing', 'soy sauce', 'vinegar', 'olive oil', 'oil', 'salt', 'pepper', 'spice', 'seasoning', 'jam', 'honey', 'syrup'] },

    /* --- 통조림·안주 --- */
    { id: 'canned', category: '통조림안주', storage: 'pantry', kind: 'food',
      match: ['통조림안주', '통조림', '안주', '견과류', '땅콩', '육포', '젓갈', 'pickle', 'pickles', 'canned food', 'canned', 'tin', 'jar', 'olive', 'olives', 'nuts', 'peanut', 'peanuts', 'almond', 'jerky', 'dried fish', 'dried fruit'] },

    /* --- 유제품 (ice cream 다음 · 치즈·버터 등) --- */
    { id: 'dairy', category: '유제품', storage: 'fridge', kind: 'food',
      match: ['유제품', '우유', '치즈', '요거트', '요구르트', '버터', '생크림', 'dairy', 'milk', 'milk carton', 'cheese', 'yogurt', 'yoghurt', 'butter', 'cream', 'whipping cream', 'sour cream', 'cottage cheese'] },

    /* --- 달걀·두부 --- */
    { id: 'egg_tofu', category: '달걀·두부', storage: 'fridge', kind: 'food',
      match: ['달걀·두부', '계란', '달걀', '두부', 'egg', 'eggs', 'tofu'] },

    /* --- 육류 --- */
    { id: 'meat', category: '육류', storage: 'fridge', kind: 'food',
      match: ['육류', '고기', '소고기', '돼지고기', '닭고기', '소시지', '슬라이스햄', '베이컨', 'meat', 'beef', 'pork', 'chicken', 'poultry', 'sausage', 'bacon', 'steak', 'ham', 'minced meat', 'pork belly'] },

    /* --- 수산물 --- */
    { id: 'seafood', category: '수산물', storage: 'fridge', kind: 'food',
      match: ['수산물', '생선', '해산물', '새우', '오징어', '조개', 'salmon', 'seafood', 'fish', 'shrimp', 'prawn', 'crab', 'lobster', 'squid', 'mussel', 'clam', 'oyster', 'tuna', 'mackerel'] },

    /* --- 과일 --- */
    { id: 'fruit', category: '과일', storage: 'fridge', kind: 'food',
      match: ['과일', '사과', '바나나', '포도', '딸기', '수박', '오렌지', '복숭아', '배', '감귤', 'fruit', 'apple', 'banana', 'orange', 'grape', 'grapes', 'strawberry', 'watermelon', 'peach', 'pear', 'citrus', 'lemon', 'berry', 'blueberry', 'melon', 'kiwi', 'mango', 'pineapple'] },

    /* --- 채소 --- */
    { id: 'vegetable', category: '채소', storage: 'fridge', kind: 'food',
      match: ['채소', '야채', '양파', '감자', '토마토', '당근', '배추', '버섯', '오이', '마늘', '상추', '시금치', 'vegetable', 'vegetables', 'produce', 'carrot', 'onion', 'potato', 'tomato', 'lettuce', 'cabbage', 'broccoli', 'pepper', 'mushroom', 'cucumber', 'spinach', 'garlic', 'pumpkin', 'zucchini', 'salad greens', 'fresh produce'] },

    /* --- 음료 --- */
    { id: 'drink', category: '음료', storage: 'fridge', kind: 'food',
      match: ['음료', '음료수', '주스', '탄산', '사이다', '콜라', '생수', '스포츠음료', '에너지음료', '음료(병)', 'drink', 'beverage', 'juice', 'soda', 'soft drink', 'water', 'mineral water', 'cola', 'lemonade', 'sports drink', 'energy drink', 'bottled water', 'carbonated drink', 'fruit drink', 'iced tea'] },

    /* --- 생활용품 --- */
    { id: 'household', category: '생활용품', storage: 'pantry', kind: 'nonfood',
      match: ['생활용품', '휴지', '화장지', '티슈', '수건', '주방티슈', '은박지', '랩', '비닐봉지', '양초', 'tissue', 'tissue paper', 'toilet paper', 'paper towel', 'towel', 'napkin', 'foil', 'plastic wrap', 'garbage bag', 'household goods', 'stationery', 'battery', 'batteries', 'candle'] },

    /* --- 세탁용품 --- */
    { id: 'laundry', category: '세탁용품', storage: 'pantry', kind: 'nonfood',
      match: ['세탁용품', '세탁세제', '세탁', '섬유유연제', '표백제', 'laundry', 'laundry detergent', 'fabric softener', 'bleach', 'starch spray'] },

    /* --- 주방용품 --- */
    { id: 'kitchenware', category: '주방용품', storage: 'pantry', kind: 'nonfood',
      match: ['주방용품', '냄비', '프라이팬', '주전자', '수저', '젓가락', '주방', 'kitchenware', 'kitchen utensil', 'utensil', 'pot', 'pan', 'frying pan', 'kettle', 'knife', 'chopsticks', 'spoon', 'fork', 'plate', 'dish', 'cutting board'] },

    /* --- 홈클린 --- */
    { id: 'homeclean', category: '홈클린', storage: 'pantry', kind: 'nonfood',
      match: ['홈클린', '청소', '세정제', '주방세제', '소독', '방향제', '탈취제', '걸레', 'cleaner', 'cleaning', 'detergent', 'dish soap', 'disinfectant', 'air freshener', 'deodorizer', 'mop', 'sponge', 'cleaning wipe', 'soap'] },

    /* --- 화장품 --- */
    { id: 'cosmetics', category: '화장품', storage: 'pantry', kind: 'nonfood',
      match: ['화장품', '화장대', '립스틱', '파운데이션', '스킨케어', '세럼', '토너', '쿠션', '향수', '메이크업', '마스크팩', '핸드크림', 'cosmetics', 'cosmetic', 'makeup', 'lipstick', 'foundation', 'perfume', 'skincare', 'skin care', 'serum', 'toner', 'cushion', 'mascara', 'blush', 'eyeshadow', 'face cream', 'hand cream', 'moisturizer', 'lotion', 'cleanser', 'face mask', 'nail polish', 'sunscreen'] },

    /* --- 미용 (샴푸·헤어·면도) --- */
    { id: 'beauty', category: '미용', storage: 'pantry', kind: 'nonfood',
      match: ['미용', '샴푸', '컨디셔너', '헤어', '린스', '헤어젤', '면도', 'shampoo', 'conditioner', 'hair', 'hair care', 'hair gel', 'hair spray', 'comb', 'brush', 'razor', 'shaving cream', 'body wash', 'toothbrush', 'toothpaste', 'dental care'] },

    /* --- 의약외품 --- */
    { id: 'medicine', category: '의약외품', storage: 'pantry', kind: 'nonfood',
      match: ['의약외품', '약', '약국', '알약', '영양제', '비타민', '반창고', '연고', '밴드', '체온계', '마스크', 'medicine', 'medication', 'pill', 'pills', 'drug', 'tablet', 'capsule', 'vitamin', 'vitamins', 'bandage', 'first aid', 'ointment', 'thermometer', 'face mask', 'supplement', 'thermometer'] },

    /* --- 반려동물 (기본 모델 보조) --- */
    { id: 'pet', category: '반려동물', storage: 'pantry', kind: 'food',
      match: ['반려동물', '사료', 'pet food', 'dog food', 'cat food', 'pet treat', 'dog treat', 'cat treat', 'pet supplies'] },

    /* --- 포장·용기 (보관 위치 없음 · '음료/병' 처럼 형태만 보여 줌) --- */
    { id: 'form_bottle', category: null, form: '병', storage: null, kind: 'container',
      match: ['병', '유리병', 'bottle', 'bottles', 'plastic bottle', 'glass bottle', 'flask'] },
    { id: 'form_can', category: null, form: '캔', storage: null, kind: 'container',
      match: ['캔', '캔음료', 'can', 'cans', 'tin can', 'aluminum can', 'soda can'] },
    { id: 'form_cup', category: null, form: '컵', storage: null, kind: 'container',
      match: ['컵', '종이컵', 'cup', 'cups', 'mug', 'paper cup'] },
    { id: 'form_bowl', category: null, form: '그릇', storage: null, kind: 'container',
      match: ['그릇', 'bowl', 'bowls'] },
    { id: 'form_box', category: null, form: '상자', storage: null, kind: 'container',
      match: ['상자', '박스', 'box', 'boxes', 'carton', 'package', 'packaging'] },
    { id: 'form_bag', category: null, form: '봉지', storage: null, kind: 'container',
      match: ['봉지', '파우치', 'bag', 'bags', 'packet', 'pouch', 'plastic bag', 'zipper bag'] },

    /* --- 아주 일반적인 기본 라벨 (보관 위치 판단 불가) --- */
    { id: 'generic_food', category: '음식', storage: null, kind: 'food', match: ['food', 'foods', '음식', '먹거리'] },
    { id: 'generic_dish', category: '음식', storage: null, kind: 'food', match: ['dish', 'cuisine', 'tableware', 'meal'] }
  ];

  var EXACT = null;
  var NORM_CACHE = {};

  function normalize(s) {
    var t = String(s == null ? '' : s);
    if (NORM_CACHE[t] !== undefined) return NORM_CACHE[t];
    var n = t.toLowerCase()
      .replace(/[_\-.·/]+/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^a-z0-9\uAC00-\uD7A3\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    NORM_CACHE[t] = n;
    return n;
  }

  function buildExact() {
    if (EXACT) return EXACT;
    EXACT = {};
    for (var i = 0; i < RULES.length; i++) {
      var r = RULES[i];
      for (var j = 0; j < r.match.length; j++) {
        var k = normalize(r.match[j]);
        if (!k) continue;
        if (!EXACT[k]) EXACT[k] = r;       // 먼저 나온 규칙(더 구체적인 규칙)이 이긴다
      }
    }
    return EXACT;
  }

  function isEnglishKey(k) { return /^[a-z0-9 ]+$/.test(k); }

  /** 라벨 하나 → 규칙(규칙 없으면 null) · exact 우선, 그다음 토큰/구절/한글 부분일치 */
  function matchRule(text) {
    var n = normalize(text);
    if (!n) return null;
    var exact = buildExact()[n];
    if (exact) return exact;
    var tokens = n.split(' ');
    var singular = tokens.map(function (t) {
      if (t.length > 3 && t.slice(-1) === 's') return t.slice(0, -1);
      return t;
    });
    for (var i = 0; i < RULES.length; i++) {
      var r = RULES[i];
      for (var j = 0; j < r.match.length; j++) {
        var k = normalize(r.match[j]);
        if (!k) continue;
        if (isEnglishKey(k)) {
          // 영어: 단어 경계 정확 일치(복수형 s/es 허용)만 — 'ham' 이 'hamburger' 에 걸리지 않게
          if (k.indexOf(' ') >= 0) {
            if ((' ' + n + ' ').indexOf(' ' + k + ' ') >= 0) return r;
          } else {
            for (var t = 0; t < tokens.length; t++) {
              var tok = tokens[t], sg = singular[t];
              if (tok === k || sg === k || (sg.slice(-1) === 'e' && sg + 'e' === k)) return r;
            }
          }
        } else if (k.length >= 2) {
          // 한글: 2글자 이상만 부분일치 허용 (예: '음료수' ⊃ '음료') · 1글자는 EXACT 에서만
          if (n.indexOf(k) >= 0) return r;
        }
      }
    }
    return null;
  }

  /** 라벨 하나 → 매핑 결과 (매핑 없으면 null) */
  function mapLabel(text) {
    var r = matchRule(text);
    if (!r) return null;
    var out = {
      text: String(text == null ? '' : text),
      ruleId: r.id,
      category: r.category || null,
      form: r.form || null,
      storage: r.storage || null,
      storageLabel: r.storage ? (STORAGE_LABEL[r.storage] || '') : '',
      kind: r.kind || 'food'
    };
    return out;
  }

  /** 형태(용기)만 뽑기 — '음료/병' 의 '병' */
  function formOf(text) {
    var m = mapLabel(text);
    return (m && m.form) ? m.form : '';
  }

  function confOf(l) {
    if (l && typeof l === 'object' && typeof l.confidence === 'number' && isFinite(l.confidence)) return Math.max(0, Math.min(1, l.confidence));
    return 0.5;
  }
  function textOf(l) {
    if (l == null) return '';
    if (typeof l === 'string') return l;
    return String(l.text == null ? '' : l.text);
  }

  /**
   * labelImage 반환({ ok, mode, labels:[{text,confidence,index}] }) → 요약
   *   { ok, mode, category, form, storage, storageLabel, kind, line, top, labels:[매핑...] } 또는 null
   */
  function summarize(result) {
    if (!result || !result.ok || !Array.isArray(result.labels) || !result.labels.length) return null;
    var mapped = [];
    var bestCat = null, bestForm = null;
    for (var i = 0; i < result.labels.length; i++) {
      var lb = result.labels[i];
      var m = mapLabel(textOf(lb));
      if (!m) continue;
      var conf = confOf(lb);
      var item = { text: m.text, confidence: Math.round(conf * 1000) / 1000, index: (lb && typeof lb === 'object' && lb.index != null) ? lb.index : i, ruleId: m.ruleId, category: m.category, form: m.form, storage: m.storage, storageLabel: m.storageLabel, kind: m.kind };
      mapped.push(item);
      if (m.category) {
        var better = !bestCat || conf > bestCat.confidence + 0.001 || (Math.abs(conf - bestCat.confidence) <= 0.001 && m.storage && !bestCat.storage);
        if (better) bestCat = item;
      }
      if (m.form && (!bestForm || conf > bestForm.confidence)) bestForm = item;
    }
    if (!bestCat && !bestForm) return null;
    var mode = result.mode || '';
    var category = bestCat ? bestCat.category : null;
    var form = bestForm ? bestForm.form : null;
    var storage = bestCat ? bestCat.storage : null;
    var storageLabel = storage ? (STORAGE_LABEL[storage] || '') : '';
    var head = mode === 'custom' ? '👁️ 오프라인 눈(AI Hub) 추정: ' : '👁️ 오프라인 눈 추정: ';
    var line;
    if (category) {
      line = head + category + (form ? '/' + form : '') + ' 후보' + (storageLabel ? ' · ' + storageLabel : ' · 보관 위치는 직접 확인');
    } else {
      line = head + form + ' 용기 후보 · 보관 위치는 직접 확인';
    }
    return {
      ok: true, mode: mode, category: category, form: form, storage: storage, storageLabel: storageLabel,
      kind: bestCat ? bestCat.kind : (bestForm ? bestForm.kind : 'food'),
      line: line, top: bestCat || bestForm, labels: mapped
    };
  }

  /** 요약 없이 라벨 배열만으로 1줄 힌트 문구 */
  function hintLine(result) {
    var s = summarize(result);
    return s ? s.line : '';
  }

  /**
   * 확정 출처 우선순위 판정 — pjs_my_barcodes > 내장 바코드팩 > 음성 > OCR 명확한 상품명 > visual-eye
   * ctx: { myBarcodeName, packBarcodeName, voiceName, ocrName, eyeHint }
   * 반환: { source, value, rank, hintOnly } | null
   */
  function resolveName(ctx) {
    ctx = ctx || {};
    var list = [
      { source: 'my_barcode', value: ctx.myBarcodeName },
      { source: 'pack_barcode', value: ctx.packBarcodeName },
      { source: 'voice', value: ctx.voiceName },
      { source: 'ocr_name', value: ctx.ocrName },
      { source: 'visual_eye', value: ctx.eyeHint }
    ];
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var v = list[i].value == null ? '' : String(list[i].value).trim();
      if (!v) continue;
      var rank = SOURCE_RANK[list[i].source] || 0;
      if (!best || rank > best.rank) best = { source: list[i].source, value: v, rank: rank, hintOnly: list[i].source === 'visual_eye' };
    }
    return best;
  }

  /** visual-eye 힌트가 이름 슬롯을 채울 수 있는가? — 상위 출처(바코드·음성·OCR)가 비어 있을 때만 true */
  function canEyeFill(ctx) {
    ctx = ctx || {};
    if (!ctx.eyeHint) return false;
    var hasHigher = !!(String(ctx.myBarcodeName || '').trim() || String(ctx.packBarcodeName || '').trim() || String(ctx.voiceName || '').trim() || String(ctx.ocrName || '').trim());
    return !hasHigher;
  }

  /**
   * 확정값 불변 보장 — ctx 의 어떤 확정 필드도 바꾸지 않고, 비어 있는 힌트 자리(eyeHint)만 보강해 새 객체로 돌려준다.
   * (visual-eye 는 이름·바코드·수량·기한을 절대 덮어쓰지 않는다)
   */
  function applyEyeToCtx(ctx, summary) {
    ctx = ctx || {};
    var out = {};
    for (var k in ctx) { if (Object.prototype.hasOwnProperty.call(ctx, k)) out[k] = ctx[k]; }
    var line = summary ? (typeof summary === 'string' ? summary : summary.line || '') : (ctx.eyeHint || '');
    out.eyeHint = line;
    out.eyeHintOnly = true;
    return out;
  }

  /* ---------------- 안드로이드 네이티브 브릿지 (WooriVisualEye) ---------------- */
  function nativeEyePlugin() {
    try {
      var cap = root.Capacitor;
      if (!cap) return null;
      var platform = '';
      try { platform = (typeof cap.getPlatform === 'function') ? String(cap.getPlatform()) : String(cap.platform || ''); } catch (eP) {}
      var isNative = false;
      try { isNative = (typeof cap.isNativePlatform === 'function') ? !!cap.isNativePlatform() : (!!platform && platform !== 'web'); } catch (eN) {}
      if (!isNative || platform !== 'android') return null;
      var plug = (cap.Plugins && cap.Plugins.WooriVisualEye) ? cap.Plugins.WooriVisualEye : null;
      if (!plug && typeof cap.registerPlugin === 'function') {
        try { plug = cap.registerPlugin('WooriVisualEye'); } catch (eR) { plug = null; }
      }
      if (plug && typeof plug.labelImage === 'function') return plug;
    } catch (e) {}
    return null;
  }

  function isNativeAvailable() { return !!nativeEyePlugin(); }

  /**
   * 사진 1장 → 사물 라벨. 네이티브(안드로이드 앱)가 아니면 조용히 skipped 반환(예외 0).
   * 반환: Promise<{ ok, mode:'custom'|'base'|'', labels:[{text,confidence,index}], skipped?, reason? }>
   */
  function recognize(imageBase64, opts, timeoutMs) {
    return new Promise(function (resolve) {
      var plug = nativeEyePlugin();
      if (!plug) { resolve({ ok: false, skipped: true, reason: 'native_unavailable', mode: '', labels: [] }); return; }
      if (!imageBase64) { resolve({ ok: false, skipped: true, reason: 'no_image', mode: '', labels: [] }); return; }
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; resolve({ ok: false, skipped: true, reason: 'timeout', mode: '', labels: [] }); }
      }, Number(timeoutMs) || 3500);
      try {
        var args = { imageBase64: imageBase64, maxResults: (opts && opts.maxResults) || 5 };
        if (opts && opts.minConfidence != null) args.minConfidence = opts.minConfidence;
        var ret = plug.labelImage(args);
        if (!ret || typeof ret.then !== 'function') { done = true; clearTimeout(timer); resolve({ ok: false, skipped: true, reason: 'no_promise', mode: '', labels: [] }); return; }
        ret.then(function (r) {
          if (done) return; done = true; clearTimeout(timer);
          var out = { ok: !!(r && r.ok), mode: (r && r.mode) || '', labels: (r && Array.isArray(r.labels)) ? r.labels : [] };
          if (r && r.fallbackFrom) out.fallbackFrom = r.fallbackFrom;
          if (r && r.customError) out.customError = String(r.customError).slice(0, 160);
          if (r && r.error) out.error = String(r.error).slice(0, 160);
          resolve(out);
        }, function () {
          if (done) return; done = true; clearTimeout(timer);
          resolve({ ok: false, skipped: true, reason: 'rejected', mode: '', labels: [] });
        });
      } catch (e) {
        if (!done) { done = true; clearTimeout(timer); resolve({ ok: false, skipped: true, reason: 'threw', mode: '', labels: [] }); }
      }
    });
  }

  /** 커스텀 눈 모델이 앱에 들어 있는지 (앱 정보/출처 표기용). 네이티브 아니면 조용히 false */
  function status(timeoutMs) {
    return new Promise(function (resolve) {
      var plug = nativeEyePlugin();
      if (!plug || typeof plug.status !== 'function') { resolve({ ok: false, skipped: true, customAvailable: false }); return; }
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve({ ok: false, skipped: true, customAvailable: false }); } }, Number(timeoutMs) || 2000);
      try {
        var ret = plug.status();
        if (!ret || typeof ret.then !== 'function') { done = true; clearTimeout(timer); resolve({ ok: false, skipped: true, customAvailable: false }); return; }
        ret.then(function (r) {
          if (done) return; done = true; clearTimeout(timer);
          resolve({ ok: !!(r && r.ok), customAvailable: !!(r && r.customAvailable), customPath: (r && r.customPath) || '' });
        }, function () { if (done) return; done = true; clearTimeout(timer); resolve({ ok: false, skipped: true, customAvailable: false }); });
      } catch (e) { if (!done) { done = true; clearTimeout(timer); resolve({ ok: false, skipped: true, customAvailable: false }); } }
    });
  }

  /* ---------------- 앱 정보/법적 고지 — AI-Hub 출처 표기 슬롯 ---------------- */
  function setAttributionVisible(show) {
    try {
      if (typeof document === 'undefined') return;
      var box = document.getElementById('visualEyeAttributionBox');
      if (box) box.style.display = show ? 'block' : 'none';
      var txt = document.getElementById('visualEyeAttributionText');
      if (txt) txt.textContent = CUSTOM_ATTRIBUTION;
    } catch (e) {}
  }
  function setCustomActive(active) {
    try { if (active) root.localStorage.setItem('pjs_eye_custom_v1', '1'); } catch (e) {}
    setAttributionVisible(!!active);
  }
  /** 앱 시작 시 — 커스텀 모델이 실제로 들어 있으면 출처 표기 슬롯을 켠다 (없으면 숨김 유지) */
  function refreshEyeStatus() {
    return status(1500).then(function (st) {
      if (st && st.customAvailable) setCustomActive(true);
      return st;
    }).catch(function () { return { ok: false, customAvailable: false }; });
  }

  var api = {
    VERSION: VERSION,
    STORAGE_LABEL: STORAGE_LABEL,
    SOURCE_RANK: SOURCE_RANK,
    SOURCE_LABEL: SOURCE_LABEL,
    CUSTOM_ATTRIBUTION: CUSTOM_ATTRIBUTION,
    // 🤖 v2.0.12 — AI Hub 3차 모델 (pocketjipsa_eye.tflite 5.86MB + labels.txt 8,457개 NFC 정규화 · 출처 고지 유지)
    AIHUB: {
      model: 'assets/pocketjipsa_eye.tflite',
      labels: 'assets/pocketjipsa_eye.txt',
      labelCount: 8457,
      categories: ['한국 상품명 3차 확장 (8,457종)'],
      normalization: 'NFC',
      bundled: true,
      round: 3,
      sizeBytes: 6146192,
      sha256: '86de976e4a73ba84f9de131777ba0ddb8e337079a28dcf04b34e73528a6dbb1f',
      labelsSha256: 'fb7e1c3921b89429b2eeeefb72e1828acb0a536173a50c89b0ada2378192952f',
      attribution: CUSTOM_ATTRIBUTION,
      originalsIncluded: false
    },
    parseAiHubLabel: function (line) {
      var s = String(line == null ? '' : line).trim();
      if (!s) return null;
      var m = /^([A-Za-z]?\d+)_(.+)$/.exec(s);
      var body = m ? m[2] : s;
      var brand = '', name = body;
      var bm = /^([^)\]]+)\)(.+)$/.exec(body);
      if (bm) { brand = bm[1].trim(); name = bm[2].trim(); }
      return { code: m ? m[1] : '', brand: brand, name: name, raw: s };
    },
    RULES: RULES,
    normalize: normalize,
    matchRule: function (text) { var r = matchRule(text); return r ? r.id : null; },
    mapLabel: mapLabel,
    formOf: formOf,
    summarize: summarize,
    hintLine: hintLine,
    resolveName: resolveName,
    canEyeFill: canEyeFill,
    applyEyeToCtx: applyEyeToCtx,
    recognize: recognize,
    status: status,
    isNativeAvailable: isNativeAvailable,
    setAttributionVisible: setAttributionVisible,
    setCustomActive: setCustomActive,
    refreshEyeStatus: refreshEyeStatus
  };

  root.WooriVisualEye = api;
  try { if (typeof module !== 'undefined' && module && module.exports) module.exports = api; } catch (eExp) {}

  // 앱 시작 — 커스텀 모델(있을 때만) 출처 표기 슬롯 갱신 · 실패해도 조용히 무시
  try {
    if (typeof document !== 'undefined') {
      var bootEye = function () { try { refreshEyeStatus(); } catch (eB) {} };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootEye); else setTimeout(bootEye, 900);
    }
  } catch (eBoot) {}
})(typeof window !== 'undefined' ? window : globalThis);
