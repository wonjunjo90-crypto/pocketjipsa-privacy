/* ============================================================
 * 포켓집사 — 🧾 연말정산 절세 엔진 (원준·은희 전용판 · 참고용 모의 계산 · 국세청 공식 신고/대행 아님 · 0원 로컬)
 * ------------------------------------------------------------
 * · 한국 연말정산 핵심 규칙·한도 엔진 (2025년 귀속 국세청 기준 · 참고용 추정)
 *   - 신용카드 등 소득공제: 총급여 25% 문턱 · 신용 15% / 체크·현금영수증·지역화폐 30%
 *     / 대중교통·전통시장 40% / 문화체육 30%(총급여 7천만 이하)
 *     기본한도 300만(7천만 이하)·250만(초과) + 추가한도 300만/200만
 *   - 월세 세액공제: 총급여 5,500만 이하 17% · 8,000만 이하 15% · 연 1,000만 한도
 *   - 의료비: 총급여 3% 초과분 15% (난임 30% 등은 별도)
 *   - 보장성 보험료: 1인당 연 100만 한도 12%
 *   - 연금저축·IRP: 900만 한도(연금저축 600 + IRP) 12% / 총급여 5,500만 이하 15%
 *   - 고향사랑기부금: 10만원 전액 + 초과분 15%, 일반 기부금 15%(1,000만 초과 30%)
 *   - 근로소득공제·기본공제(본인 150만)·종합소득세 누진세율·근로소득세액공제·지방소득세 10%
 * · 원천징수영수증 / 급여명세서 글자(0원 OCR·문서 읽기 결과)에서 세전 총급여·기납부세액 추출
 * · 자체 절세 작전표(게이지) + 부부 몰아주기 비교 + 카드 실적 연동
 * · 외부 호출 0 · 의존성 0 (window.WooriCardTargets 선택 연동)
 * ============================================================ */
(function () {
  'use strict';

  var RULES = {
    cardThresholdRate: 0.25,
    cardRate: { credit: 0.15, check: 0.30, culture: 0.30, transit: 0.40, market: 0.40 },
    cardBaseCap: 3000000, cardBaseCapHigh: 2500000,
    cardExtraCap: 3000000, cardExtraCapHigh: 2000000,
    cardHighGross: 70000000,
    rentCap: 10000000, rentRateLow: 0.17, rentRateHigh: 0.15, rentLowGross: 55000000, rentHighGross: 80000000,
    medicalFloorRate: 0.03, medicalRate: 0.15,
    insuranceCap: 1000000, insuranceRate: 0.12,
    pensionCap: 9000000, pensionSavingsCap: 6000000, pensionRateLow: 0.15, pensionRateHigh: 0.12, pensionLowGross: 55000000,
    donationRate: 0.15, donationHighRate: 0.30, donationBreak: 10000000,
    hometownFirst: 100000, hometownRate: 0.15,
    basicDeduction: 1500000,
    standardCredit: 130000,
    localTaxRate: 0.10
  };

  function rnd(n) { return Math.round(Number(n) || 0); }
  function clamp(n, lo, hi) { n = Number(n) || 0; return n < lo ? lo : (n > hi ? hi : n); }
  function num(v) { var n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; }
  function pad2(n) { return String(n).length < 2 ? '0' + n : String(n); }

  /* ---------------- 저장소: tax_year_{YYYY} ---------------- */
  function yearKey(yr) { return 'tax_year_' + yr; }
  function emptyYear() {
    return {
      gross: { A: 0, B: 0 },
      prepaid: { A: { income: 0, local: 0 }, B: { income: 0, local: 0 } },
      manual: { A: { rent: 0, pension: 0, irp: 0, insurance: 0, medical: 0, donation: 0, hometown: 0 }, B: { rent: 0, pension: 0, irp: 0, insurance: 0, medical: 0, donation: 0, hometown: 0 } },
      extraCard: { A: { credit: 0, check: 0, transit: 0, market: 0, culture: 0 }, B: { credit: 0, check: 0, transit: 0, market: 0, culture: 0 } },
      docs: { A: null, B: null },
      checks: {},
      updatedAt: 0
    };
  }
  function mergeYear(raw) {
    var base = emptyYear();
    if (!raw || typeof raw !== 'object') return base;
    base.gross.A = rnd(raw.gross && raw.gross.A); base.gross.B = rnd(raw.gross && raw.gross.B);
    ['A', 'B'].forEach(function (k) {
      var p = (raw.prepaid && raw.prepaid[k]) || {};
      base.prepaid[k] = { income: rnd(p.income), local: rnd(p.local) };
      var m = (raw.manual && raw.manual[k]) || {};
      Object.keys(base.manual[k]).forEach(function (f) { base.manual[k][f] = rnd(m[f]); });
      var c = (raw.extraCard && raw.extraCard[k]) || {};
      Object.keys(base.extraCard[k]).forEach(function (f) { base.extraCard[k][f] = rnd(c[f]); });
      if (raw.docs && raw.docs[k] && typeof raw.docs[k] === 'object') base.docs[k] = raw.docs[k];
    });
    base.checks = (raw.checks && typeof raw.checks === 'object') ? raw.checks : {};
    base.updatedAt = raw.updatedAt || 0;
    return base;
  }
  function getYearData(yr) {
    try { return mergeYear(JSON.parse(localStorage.getItem(yearKey(yr)) || 'null')); } catch (e) { return emptyYear(); }
  }
  function saveYearData(yr, data) {
    var d = mergeYear(data);
    d.updatedAt = Date.now();
    try { localStorage.setItem(yearKey(yr), JSON.stringify(d)); } catch (e) {}
    return d;
  }
  function getProfile() {
    try {
      var p = JSON.parse(localStorage.getItem('tax_profile') || 'null');
      if (p && typeof p === 'object') return p;
    } catch (e) {}
    return {};
  }

  /* ---------------- 한국 세금 계산 헬퍼 ---------------- */
  /** 근로소득공제 (2025년 귀속) */
  function earnedIncomeDeduction(gross) {
    gross = Math.max(0, Number(gross) || 0);
    if (gross <= 5000000) return rnd(gross * 0.70);
    if (gross <= 15000000) return rnd(3500000 + (gross - 5000000) * 0.40);
    if (gross <= 45000000) return rnd(7500000 + (gross - 15000000) * 0.15);
    if (gross <= 100000000) return rnd(12000000 + (gross - 45000000) * 0.05);
    return rnd(14750000 + Math.min(29250000, gross - 100000000) * 0.02);
  }
  /** 종합소득세 누진세율 (산출세액) */
  function progressiveTax(taxable) {
    taxable = Math.max(0, Number(taxable) || 0);
    if (taxable <= 0) return 0;
    var brackets = [
      [14000000, 0.06, 0],
      [50000000, 0.15, 1260000],
      [88000000, 0.24, 5760000],
      [150000000, 0.35, 15440000],
      [300000000, 0.38, 19940000],
      [500000000, 0.40, 25940000],
      [1000000000, 0.42, 35940000],
      [Infinity, 0.45, 65940000]
    ];
    for (var i = 0; i < brackets.length; i++) {
      if (taxable <= brackets[i][0]) return Math.max(0, rnd(taxable * brackets[i][1] - brackets[i][2]));
    }
    return 0;
  }
  function marginalRateOf(taxable) {
    taxable = Number(taxable) || 0;
    if (taxable <= 14000000) return 0.06;
    if (taxable <= 50000000) return 0.15;
    if (taxable <= 88000000) return 0.24;
    if (taxable <= 150000000) return 0.35;
    if (taxable <= 300000000) return 0.38;
    if (taxable <= 500000000) return 0.40;
    if (taxable <= 1000000000) return 0.42;
    return 0.45;
  }
  /** 근로소득세액공제 (산출세액의 55%/30%, 총급여별 한도) */
  function laborTaxCredit(calcTax, gross) {
    var raw = Math.min(calcTax, 1300000) * 0.55 + Math.max(0, calcTax - 1300000) * 0.30;
    var cap = gross <= 33000000 ? 740000 : (gross <= 70000000 ? 660000 : (gross <= 120000000 ? 500000 : 200000));
    return rnd(Math.min(raw, cap, calcTax));
  }

  /**
   * 💳 신용카드 등 소득공제
   * card = { credit, check, transit, market, culture }
   *  · check = 체크카드 + 현금영수증 + 지역화폐(여수페이 등)
   */
  function calcCardDeduction(gross, card) {
    gross = Math.max(0, Number(gross) || 0);
    card = card || {};
    var credit = Math.max(0, num(card.credit));
    var check = Math.max(0, num(card.check));
    var transit = Math.max(0, num(card.transit));
    var market = Math.max(0, num(card.market));
    var culture = Math.max(0, num(card.culture));
    var high = gross > RULES.cardHighGross;
    if (high) culture = 0;   // 문화체육 사용분은 총급여 7천만 이하만
    var threshold = rnd(gross * RULES.cardThresholdRate);
    var total = credit + check + transit + market + culture;
    var out = {
      gross: gross, threshold: threshold, total: total, credit: credit, check: check, transit: transit, market: market, culture: culture,
      over: Math.max(0, total - threshold), eligibleCredit: 0, eligibleCheck: 0, eligibleForty: 0,
      baseRaw: 0, baseDeduction: 0, baseCap: high ? RULES.cardBaseCapHigh : RULES.cardBaseCap,
      extraRaw: 0, extraDeduction: 0, extraCap: high ? RULES.cardExtraCapHigh : RULES.cardExtraCap,
      deduction: 0
    };
    if (gross <= 0 || total <= threshold) return out;
    // 최저사용금액(총급여 25%)은 신용 → 체크·현금·문화 → 대중교통·전통시장 순서로 차감
    var rem = threshold;
    out.eligibleCredit = Math.max(0, credit - rem); rem = Math.max(0, rem - credit);
    var checkPool = check + culture;
    out.eligibleCheck = Math.max(0, checkPool - rem); rem = Math.max(0, rem - checkPool);
    var fortyPool = transit + market;
    out.eligibleForty = Math.max(0, fortyPool - rem); rem = Math.max(0, rem - fortyPool);
    out.baseRaw = rnd(out.eligibleCredit * RULES.cardRate.credit + out.eligibleCheck * RULES.cardRate.check + out.eligibleForty * RULES.cardRate.transit);
    out.baseDeduction = Math.min(out.baseRaw, out.baseCap);
    // 추가공제(전통시장·대중교통·문화체육) — 기본한도를 넘은 경우에만 남은 사용분에 대해
    if (out.baseRaw > out.baseCap) {
      var creditUsed = credit, checkUsed = Math.min(checkPool, Math.max(0, threshold - creditUsed));
      var transitEligible = Math.max(0, transit - Math.max(0, threshold - credit - checkPool));
      var marketEligible = Math.max(0, market - Math.max(0, Math.max(0, threshold - credit - checkPool) - transit));
      out.extraRaw = rnd(transitEligible * RULES.cardRate.transit + marketEligible * RULES.cardRate.market);
      out.extraDeduction = Math.min(out.extraRaw, out.extraCap);
    }
    out.deduction = out.baseDeduction + out.extraDeduction;
    return out;
  }

  function calcPerson(p, opts) {
    opts = opts || {};
    p = p || {};
    var gross = Math.max(0, num(p.gross));
    var items = p.items || {};
    var card = p.card || {};
    var prepaidIncome = Math.max(0, num(p.prepaidIncome));
    var prepaidLocal = Math.max(0, num(p.prepaidLocal));
    var cardCalc = calcCardDeduction(gross, card);

    // 소득공제
    var earnedDed = earnedIncomeDeduction(gross);
    var earnedIncome = Math.max(0, gross - earnedDed);
    var basicDed = gross > 0 ? RULES.basicDeduction : 0;
    var incomeDedTotal = basicDed + cardCalc.deduction;
    var taxable = Math.max(0, Math.floor((earnedIncome - incomeDedTotal) / 1000) * 1000);
    var calcTax = gross > 0 ? progressiveTax(taxable) : 0;
    var marginal = gross > 0 ? marginalRateOf(taxable) : 0.15;

    // 세액공제
    var rent = Math.max(0, num(items.rent));
    var pension = Math.max(0, num(items.pension));
    var irp = Math.max(0, num(items.irp));
    var insurance = Math.max(0, num(items.insurance));
    var medical = Math.max(0, num(items.medical));
    var donation = Math.max(0, num(items.donation));
    var hometown = Math.max(0, num(items.hometown));

    var rentRate = gross <= 0 ? 0.15 : (gross <= RULES.rentLowGross ? RULES.rentRateLow : (gross <= RULES.rentHighGross ? RULES.rentRateHigh : 0));
    var rentEligible = Math.min(rent, RULES.rentCap);
    var rentCredit = rnd(rentEligible * rentRate);

    var pensionRate = gross <= RULES.pensionLowGross ? RULES.pensionRateLow : RULES.pensionRateHigh;
    var pensionEligible = Math.min(Math.min(pension, RULES.pensionSavingsCap) + irp, RULES.pensionCap);
    var pensionCredit = rnd(pensionEligible * pensionRate);

    var insEligible = Math.min(insurance, RULES.insuranceCap);
    var insCredit = rnd(insEligible * RULES.insuranceRate);

    var medicalFloor = rnd(gross * RULES.medicalFloorRate);
    var medicalEligible = Math.max(0, medical - medicalFloor);
    var medicalCredit = rnd(medicalEligible * RULES.medicalRate);

    var donationCredit = donation <= RULES.donationBreak
      ? rnd(donation * RULES.donationRate)
      : rnd(RULES.donationBreak * RULES.donationRate + (donation - RULES.donationBreak) * RULES.donationHighRate);

    // 고향사랑기부금: 10만원 이하는 전액(소득세 100/110) + 지방세 포함 전액 공제 효과, 초과분 15%
    var hometownFirst = Math.min(hometown, RULES.hometownFirst);
    var hometownCredit = hometownFirst + rnd(Math.max(0, hometown - RULES.hometownFirst) * RULES.hometownRate);

    var specialCreditRaw = rentCredit + pensionCredit + insCredit + medicalCredit + donationCredit + hometownCredit;
    var standardCredit = specialCreditRaw === 0 ? RULES.standardCredit : 0;
    var laborCredit = gross > 0 ? laborTaxCredit(calcTax, gross) : 0;
    var totalCredit = Math.min(calcTax, laborCredit + specialCreditRaw + standardCredit);
    var determinedTax = gross > 0 ? Math.max(0, calcTax - totalCredit) : 0;
    var localTax = rnd(determinedTax * RULES.localTaxRate);
    var prepaidTotal = prepaidIncome + prepaidLocal;
    var hasPrepaid = prepaidTotal > 0;
    var refund = (gross > 0 && hasPrepaid) ? (prepaidTotal - (determinedTax + localTax)) : null;
    // 총급여가 없어도(또는 기납부세액이 없어도) 절세 효과는 보여 준다
    var creditTotal = specialCreditRaw;
    var cardSaving = rnd(cardCalc.deduction * marginal);
    var estimatedBenefit = creditTotal + cardSaving;

    return {
      name: p.name || '',
      gross: gross, hasGross: gross > 0,
      earnedDeduction: earnedDed, earnedIncome: earnedIncome, basicDeduction: basicDed,
      incomeDeduction: incomeDedTotal, taxable: taxable, calcTax: calcTax, marginalRate: marginal,
      card: cardCalc, cardSaving: cardSaving,
      items: { rent: rent, pension: pension, irp: irp, insurance: insurance, medical: medical, donation: donation, hometown: hometown },
      credits: {
        rent: rentCredit, pension: pensionCredit, insurance: insCredit, medical: medicalCredit,
        donation: donationCredit, hometown: hometownCredit, standard: standardCredit, labor: laborCredit,
        specialTotal: specialCreditRaw, total: totalCredit
      },
      limits: {
        rentEligible: rentEligible, rentCap: RULES.rentCap, rentRate: rentRate,
        pensionEligible: pensionEligible, pensionCap: RULES.pensionCap, pensionRate: pensionRate,
        insEligible: insEligible, insCap: RULES.insuranceCap, insRate: RULES.insuranceRate,
        medicalFloor: medicalFloor, medicalEligible: medicalEligible, medicalRate: RULES.medicalRate,
        donationCredit: donationCredit, hometownFirst: hometownFirst, hometownCredit: hometownCredit
      },
      determinedTax: determinedTax, localTax: localTax,
      prepaidIncome: prepaidIncome, prepaidLocal: prepaidLocal, prepaidTotal: prepaidTotal, hasPrepaid: hasPrepaid,
      refund: refund,
      estimatedBenefit: estimatedBenefit,
      creditTotal: creditTotal
    };
  }

  /** 부부 몰아주기 — 의료비·기부금·고향사랑기부금을 한쪽으로 몰아줬을 때 비교 */
  function compareCouple(people) {
    people = people || [];
    if (people.length < 2) return { available: false, rows: [] };
    function score(list) {
      var results = (list || []).map(function (p) { return calcPerson(p); });
      var refund = 0, benefit = 0, allRefund = true;
      results.forEach(function (p) {
        benefit += p.estimatedBenefit;
        if (p.refund == null) allRefund = false; else refund += p.refund;
      });
      return { total: allRefund ? refund : benefit, metric: allRefund ? 'refund' : 'benefit', refund: refund, benefit: benefit };
    }
    function copyPeople() { return people.map(function (p) { return JSON.parse(JSON.stringify(p)); }); }
    var base = score(copyPeople());
    function move(key, fromIdx, toIdx, fields) {
      var list = copyPeople();
      var src = list[fromIdx].items || {}, dst = list[toIdx].items || {};
      fields.forEach(function (f) { dst[f] = (Number(dst[f]) || 0) + (Number(src[f]) || 0); src[f] = 0; });
      var sc = score(list);
      return { key: key, label: key, total: sc.total, diff: sc.total - base.total, metric: sc.metric };
    }
    var fieldsShared = ['medical', 'donation', 'hometown'];
    var rows = [
      { key: 'base', label: '지금 기록대로', total: base.total, diff: 0, metric: base.metric },
      move(people[0].name || 'A', 1, 0, fieldsShared),
      move(people[1].name || 'B', 0, 1, fieldsShared)
    ];
    var best = rows.reduce(function (a, b) { return (b.total > a.total) ? b : a; }, rows[0]);
    return { available: true, base: base, rows: rows, best: best, gain: Math.max(0, best.total - base.total) };
  }

  function compute(input) {
    input = input || {};
    var people = (input.people || []).map(function (p) { return calcPerson(p, input); });
    var totals = { estimatedBenefit: 0, creditTotal: 0, refund: 0, hasRefund: false, calcTax: 0, determinedTax: 0, prepaid: 0, cardDeduction: 0 };
    people.forEach(function (p) {
      totals.estimatedBenefit += p.estimatedBenefit;
      totals.creditTotal += p.estimatedBenefit;   // (표시용 합계 = 절세 효과)
      totals.calcTax += p.calcTax;
      totals.determinedTax += p.determinedTax;
      totals.prepaid += p.prepaidTotal;
      totals.cardDeduction += p.card.deduction;
      if (p.refund != null) { totals.refund += p.refund; totals.hasRefund = true; }
    });
    totals.creditTotal = people.reduce(function (s, p) { return s + p.creditTotal; }, 0);
    var couple = compareCouple(input.people || []);
    return { year: input.year || new Date().getFullYear(), people: people, totals: totals, couple: couple };
  }

  /* ---------------- 절세 작전표 ---------------- */
  function fmtWonShort(n) {
    n = Math.round(Number(n) || 0);
    if (Math.abs(n) >= 10000) {
      var m = n / 10000;
      return (Math.round(m * 10) / 10).toLocaleString('ko-KR') + '만 원';
    }
    return n.toLocaleString('ko-KR') + '원';
  }
  function buildActionPlan(input, result) {
    input = input || {}; result = result || {};
    var people = input.people || [];
    var totalGross = people.reduce(function (s, p) { return s + (Number(p.gross) || 0); }, 0);
    var cardTotals = { credit: 0, check: 0, transit: 0, market: 0, culture: 0 };
    people.forEach(function (p) {
      var c = p.card || {};
      ['credit', 'check', 'transit', 'market', 'culture'].forEach(function (k) { cardTotals[k] += Number(c[k]) || 0; });
    });
    var totalSpend = cardTotals.credit + cardTotals.check + cardTotals.transit + cardTotals.market + cardTotals.culture;
    var threshold = Math.round(totalGross * RULES.cardThresholdRate);
    var cardDed = result.totals ? (result.totals.cardDeduction || 0) : 0;
    var plan = [];

    // 1) 카드 문턱 + 전환 작전
    var over = totalSpend >= threshold && threshold > 0;
    var ratioCard = threshold > 0 ? totalSpend / threshold : 0;
    plan.push({
      id: 'card_threshold', icon: '💳',
      title: '카드 문턱 · 신용카드 → 체크/여수페이 전환',
      desc: totalGross <= 0
        ? '세전 총급여를 입력하면 총급여 25% 카드 문턱과 전환 시점을 계산해 드려요.'
        : (over
          ? '문턱(' + fmtWonShort(threshold) + ')을 ' + fmtWonShort(totalSpend - threshold) + ' 넘었어요! 이제는 체크카드·여수페이(30%)로 결제하면 신용카드(15%)보다 2배 소득공제돼요.'
          : '총급여 25% 문턱(' + fmtWonShort(threshold) + ')까지 ' + fmtWonShort(Math.max(0, threshold - totalSpend)) + ' 남았어요. 문턱까지는 신용카드(15%)로 채우고, 넘으면 체크카드·여수페이(30%)로 전환하세요.'),
      ratio: ratioCard, pct: Math.round(ratioCard * 100), remain: Math.max(0, threshold - totalSpend),
      needsSalary: totalGross <= 0, statusText: totalGross <= 0 ? '총급여 입력 필요' : '',
      level: totalGross <= 0 ? 'neutral' : (over ? 'green' : (ratioCard >= 0.8 ? 'amber' : 'green')), done: totalGross > 0 && over,
      saving: cardDed > 0 ? rnd(cardDed * (result.people && result.people[0] ? result.people[0].marginalRate : 0.15)) : 0,
      detail: '신용 ' + fmtWonShort(cardTotals.credit) + ' · 체크/여수페이 ' + fmtWonShort(cardTotals.check) + ' · 대중교통 ' + fmtWonShort(cardTotals.transit) + ' · 전통시장 ' + fmtWonShort(cardTotals.market)
    });

    // 2) 카드별 월 실적 (WooriCardTargets 연동)
    try {
      var ct = (window.WooriCardTargets && typeof window.WooriCardTargets.planItems === 'function') ? window.WooriCardTargets.planItems(input.txs || [], input.currentYm) : [];
      ct.forEach(function (c) {
        plan.push({
          id: 'card_target_' + c.id, icon: '💳',
          title: c.name + ' 월 실적 ' + fmtWonShort(c.target) + (c.achieved ? ' 달성!' : ' · ' + c.pct + '%'),
          desc: c.achieved
            ? '실적을 채웠어요 — 다음 결제부터 체크카드·여수페이(30% 공제)로 전환하면 연말정산에 유리해요.'
            : ('실적까지 ' + fmtWonShort(c.remain) + ' 남았어요.' + (c.deadlineNear ? ' 마감이 다가왔어요.' : ' 실적 달성 후 체크카드로 전환하세요.')),
          ratio: c.pct / 100, pct: c.pct, remain: c.remain, level: c.level, done: c.achieved,
          target: c.target, spent: c.spent, cardTargetId: c.id
        });
      });
    } catch (eCt) {}

    // 3) 연금저축 · IRP 900만
    var pen = 0, penCap = RULES.pensionCap * Math.max(1, people.length);
    people.forEach(function (p) { pen += (Number(p.items && p.items.pension) || 0) + (Number(p.items && p.items.irp) || 0); });
    // 1인 기준 900만 표시 (첫 번째 사람 기준)
    var p0 = people[0] || {}; var p0Items = p0.items || {};
    var p0Pen = (Number(p0Items.pension) || 0) + (Number(p0Items.irp) || 0);
    var p0Rate = (Number(p0.gross) || 0) <= RULES.pensionLowGross ? RULES.pensionRateLow : RULES.pensionRateHigh;
    plan.push({
      id: 'pension', icon: '🏦',
      title: '연금저축 · IRP 세액공제 (한도 900만 원)',
      desc: p0Pen >= RULES.pensionCap
        ? '한도를 꽉 채웠어요 (' + fmtWonShort(p0Pen) + ') — 세액공제 ' + fmtWonShort(rnd(RULES.pensionCap * p0Rate)) + ' 예상.'
        : '올해 납입 ' + fmtWonShort(p0Pen) + ' · 한도까지 ' + fmtWonShort(RULES.pensionCap - p0Pen) + ' 남음 — 추가 납입하면 ' + (p0Rate * 100).toFixed(0) + '% 세액공제(최대 ' + fmtWonShort(rnd((RULES.pensionCap - p0Pen) * p0Rate)) + ')를 받을 수 있어요. (연금저축 600 + IRP 합산 900만)',
      ratio: Math.min(1, p0Pen / RULES.pensionCap), pct: Math.min(100, Math.round(p0Pen / RULES.pensionCap * 100)), remain: Math.max(0, RULES.pensionCap - p0Pen),
      level: p0Pen >= RULES.pensionCap ? 'green' : (p0Pen >= RULES.pensionCap * 0.8 ? 'amber' : 'green'), done: p0Pen >= RULES.pensionCap
    });

    // 4) 월세 1000만
    var rent0 = Number(p0Items.rent) || 0;
    var rentRate0 = (Number(p0.gross) || 0) <= 0 ? 0.15 : ((Number(p0.gross) || 0) <= RULES.rentLowGross ? 0.17 : ((Number(p0.gross) || 0) <= RULES.rentHighGross ? 0.15 : 0));
    plan.push({
      id: 'rent', icon: '🏢',
      title: '월세 세액공제 (연 1,000만 원 한도 · ' + (rentRate0 ? (rentRate0 * 100) + '%' : '총급여 초과로 대상 아님') + ')',
      desc: rentRate0 === 0
        ? '총급여 8,000만 원을 넘어 월세 세액공제 대상이 아니에요.'
        : (rent0 >= RULES.rentCap ? '한도를 채웠어요 — 세액공제 ' + fmtWonShort(rnd(RULES.rentCap * rentRate0)) + ' 예상.' : '올해 월세 ' + fmtWonShort(rent0) + ' · 한도까지 ' + fmtWonShort(RULES.rentCap - rent0) + ' 남음 — 주민등록등본·임대차계약서·이체내역을 챙기세요.'),
      ratio: Math.min(1, rent0 / RULES.rentCap), pct: Math.min(100, Math.round(rent0 / RULES.rentCap * 100)), remain: Math.max(0, RULES.rentCap - rent0),
      level: rent0 >= RULES.rentCap ? 'green' : 'green', done: rent0 >= RULES.rentCap
    });

    // 5) 보장성 보험 100만
    var ins0 = Number(p0Items.insurance) || 0;
    plan.push({
      id: 'insurance', icon: '🛡️',
      title: '보장성 보험료 (1인 100만 원 한도 · 12%)',
      desc: ins0 >= RULES.insuranceCap
        ? '한도를 채웠어요 — 세액공제 ' + fmtWonShort(rnd(RULES.insuranceCap * 0.12)) + ' 예상.'
        : '올해 납입 ' + fmtWonShort(ins0) + ' · 한도까지 ' + fmtWonShort(RULES.insuranceCap - ins0) + ' 남음 (보험료 납입증명서 확인)',
      ratio: Math.min(1, ins0 / RULES.insuranceCap), pct: Math.min(100, Math.round(ins0 / RULES.insuranceCap * 100)), remain: Math.max(0, RULES.insuranceCap - ins0),
      level: ins0 >= RULES.insuranceCap ? 'green' : 'green', done: ins0 >= RULES.insuranceCap
    });

    // 6) 의료비 총급여 3% 문턱
    var med0 = Number(p0Items.medical) || 0;
    var medFloor = rnd((Number(p0.gross) || 0) * RULES.medicalFloorRate);
    plan.push({
      id: 'medical', icon: '🏥',
      title: '의료비 세액공제 (총급여 3% 초과분 · 15%)',
      desc: (Number(p0.gross) || 0) <= 0
        ? '세전 총급여를 입력하면 의료비 3% 문턱을 계산해 드려요.'
        : (med0 > medFloor
          ? '문턱(' + fmtWonShort(medFloor) + ')을 넘었어요 — 초과분 ' + fmtWonShort(med0 - medFloor) + ' × 15% 세액공제.'
          : '문턱(' + fmtWonShort(medFloor) + ')까지 ' + fmtWonShort(Math.max(0, medFloor - med0)) + ' 남았어요. 병원·약국·안경·치과 영수증을 모아 두세요.'),
      ratio: medFloor > 0 ? med0 / medFloor : 0, pct: medFloor > 0 ? Math.round(med0 / medFloor * 100) : 0, remain: Math.max(0, medFloor - med0),
      needsSalary: (Number(p0.gross) || 0) <= 0, statusText: (Number(p0.gross) || 0) <= 0 ? '총급여 입력 필요' : '',
      level: (Number(p0.gross) || 0) <= 0 ? 'neutral' : 'green', done: (Number(p0.gross) || 0) > 0 && med0 > medFloor
    });

    // 7) 고향사랑기부금 10만 전액
    var ht0 = Number(p0Items.hometown) || 0;
    plan.push({
      id: 'hometown', icon: '🎁',
      title: '고향사랑기부금 (10만 원까지 전액 세액공제)',
      desc: ht0 >= RULES.hometownFirst
        ? '10만 원 전액 공제를 받았어요 — 초과분은 15% 세액공제.'
        : '10만 원까지 전액 공제! ' + (ht0 > 0 ? (fmtWonShort(RULES.hometownFirst - ht0) + '만 더 넣으면 ' + fmtWonShort(RULES.hometownFirst) + ' 전액 공제.') : '아직 0원 — 10만 원만 넣어도 10만 원 전액이 돌아와요. (답례품은 덤)'),
      ratio: Math.min(1, ht0 / RULES.hometownFirst), pct: Math.min(100, Math.round(ht0 / RULES.hometownFirst * 100)), remain: Math.max(0, RULES.hometownFirst - ht0),
      level: ht0 >= RULES.hometownFirst ? 'green' : 'green', done: ht0 >= RULES.hometownFirst
    });

    return plan;
  }

  /* ---------------- 원천징수영수증 · 급여명세서 글자 파서 (0원) ---------------- */
  function parseNumAfter(s) {
    var m = /([0-9][0-9,\s]{2,})/.exec(String(s || ''));
    if (!m) return 0;
    return Math.round(Number(String(m[1]).replace(/[^0-9]/g, '')) || 0);
  }
  function firstNumber(str) {
    var m = /([0-9][0-9,]{2,})/.exec(String(str || ''));
    if (!m) return 0;
    var n = Number(m[1].replace(/,/g, ''));
    return isFinite(n) ? n : 0;
  }
  function findLabelNumbers(text, labelRe) {
    var out = [];
    var re = new RegExp(labelRe.source, labelRe.flags.indexOf('g') >= 0 ? labelRe.flags : labelRe.flags + 'g');
    var m;
    while ((m = re.exec(text)) !== null) {
      var tail = text.slice(m.index + m[0].length, m.index + m[0].length + 60);
      // 다음 항목 라벨이 나오기 전까지만
      var stop = tail.search(/총급여|소득세|지방소득세|산출세액|결정세액|기납부세액|급여|상여|성명|귀속|근무처|국민연금|건강보험|고용보험/);
      if (stop > 0) tail = tail.slice(0, stop);
      var n = parseNumAfter(tail.replace(/^[\s:：()（）]+/, ''));
      if (n > 0) out.push({ idx: m.index, value: n, label: m[0], tail: tail.trim().slice(0, 40) });
    }
    return out;
  }

  function parseIncomeDoc(text, fileName) {
    var raw = String(text == null ? '' : text);
    var fn = String(fileName || '');
    var flat = raw.replace(/\u00a0/g, ' ');
    var res = {
      ok: false, sourceKind: 'unknown', monthly: false,
      fields: { grossSalary: 0, prepaidIncome: 0, prepaidLocal: 0, name: '', year: 0 },
      matched: {}, notes: [], confidence: 'low'
    };
    if (!flat.trim()) {
      res.notes.push('문서에서 글자를 읽지 못했어요.');
      return res;
    }
    var isPayslip = /(급여\s*명세서|급여명세서|임금\s*명세서|임금명세서|pay\s*stub)/i.test(flat + ' ' + fn);
    var isWithholding = /(원천\s*징수\s*영수증|원천징수영수증|근로소득\s*원천징수|징수영수증)/.test(flat + ' ' + fn);

    // 1) 세전 총급여
    var grossCands = findLabelNumbers(flat, /총\s*급\s*여\s*(?:액)?/g)
      .filter(function (x) { return !/25\s*%|%|문턱|이하|초과|공제율/.test(x.tail); });
    var gross = 0;
    if (grossCands.length) { gross = grossCands[0].value; res.matched.gross = grossCands[0].label; }
    if (!gross) {
      var gc2 = findLabelNumbers(flat, /(과세\s*급여(?:\s*합계|액)?|급여\s*총\s*계|급여\s*총액|총\s*지급\s*액|지급\s*총액|세전\s*급여|연간\s*급여)/g);
      if (gc2.length) { gross = gc2[0].value; res.matched.gross = gc2[0].label; }
    }
    if (!gross) {
      // 급여명세서: 지급 합계 쪽 '기본급/급여' + 수당 표. '지급합계' '총액' '과세소득' 등
      var gc3 = findLabelNumbers(flat, /(지급\s*합\s*계|지급\s*액\s*합\s*계|총\s*급\s*액|월\s*급\s*여|근로\s*소득)/g);
      if (gc3.length) { gross = gc3[0].value; res.matched.gross = gc3[0].label; }
    }
    if (gross > 0 && (isPayslip || /월\s*급|월급/.test(flat)) && gross < 20000000 && !/연간\s*급여|연봉|연\s*급여/.test(flat)) {
      // 월 급여만 적힌 경우 연간 총급여로 환산
      res.notes.push('월 급여명세서라 세전 총급여를 ×12 연간으로 환산했어요 — 실제와 다르면 ✏️로 고쳐 주세요.');
      gross = gross * 12;
      res.monthlyGross = true;
    }

    // 2) 기납부세액 — 소득세 · 지방소득세
    var inc = 0, loc = 0;
    var prepaidBlock = /기\s*납\s*부\s*세\s*액[\s\S]{0,400}/.exec(flat);
    if (prepaidBlock) {
      var blk = prepaidBlock[0];
      var mi = /\(\s*소\s*득\s*세\s*\)\s*[:：]?\s*([0-9][0-9,]+)/.exec(blk) || /소\s*득\s*세\s*[:：]?\s*([0-9][0-9,]+)/.exec(blk);
      var ml = /\(\s*지\s*방\s*소\s*득\s*세\s*\)\s*[:：]?\s*([0-9][0-9,]+)/.exec(blk) || /지\s*방\s*소\s*득\s*세\s*[:：]?\s*([0-9][0-9,]+)/.exec(blk);
      if (mi) inc = Number(String(mi[1]).replace(/[^0-9]/g, '')) || 0;
      if (ml) loc = Number(String(ml[1]).replace(/[^0-9]/g, '')) || 0;
      // 표 형태: "기납부세액 | 소득세 | 지방소득세 | 1,234,560 | 123,450" 순서인 경우
      if (!inc) {
        var nums = blk.match(/[0-9][0-9,]{3,}/g) || [];
        if (nums.length >= 2) { inc = Number(nums[0].replace(/,/g, '')) || 0; loc = Number(nums[1].replace(/,/g, '')) || 0; }
        else if (nums.length === 1) inc = Number(nums[0].replace(/,/g, '')) || 0;
      }
      if (inc) res.matched.prepaid = '기납부세액';
    }
    if (!inc) {
      var wc = findLabelNumbers(flat, /(기\s*납\s*부\s*(?:\(\s*소\s*득\s*세\s*\))?|원천\s*징수\s*세\s*액\s*\(\s*소\s*득\s*세\s*\)|징수\s*세\s*액|이미\s*낸\s*소\s*득\s*세|기\s*납\s*부\s*소\s*득\s*세)/g);
      if (wc.length) { inc = wc[0].value; res.matched.prepaid = wc[0].label; }
    }
    if (!loc) {
      var lc = findLabelNumbers(flat, /(지\s*방\s*소\s*득\s*세)/g).filter(function (x) { return !/(기\s*납\s*부)/.test(x.label) || true; });
      if (lc.length) loc = lc[0].value;
    }
    // 급여명세서(월별): 실제 '소득세' / '지방소득세' 금액 행을 찾는다 — 결정세액·산출세액 라벨은 제외
    if (!inc && isPayslip) {
      var lines = flat.split(/\n+/);
      for (var li = 0; li < lines.length; li++) {
        var ln = lines[li];
        if (/산출세액|결정세액|면제세액|감면세액|기납부세액/.test(ln)) continue;
        if (/(^|[^지방])소\s*득\s*세/.test(ln) && !/지\s*방\s*소\s*득\s*세\s*[^0-9]*$/.test(ln)) {
          var mInc = /(?:^|[^지방])소\s*득\s*세\s*[:：]?\s*([0-9][0-9,]+)/.exec(ln);
          if (mInc) { inc = Number(mInc[1].replace(/,/g, '')) || 0; if (inc) { res.matched.prepaid = '급여명세서 소득세'; res.monthly = true; break; } }
        }
      }
      for (var lj = 0; lj < lines.length && !loc; lj++) {
        var ln2 = lines[lj];
        var mLoc = /지\s*방\s*소\s*득\s*세\s*[:：]?\s*([0-9][0-9,]+)/.exec(ln2);
        if (mLoc) { loc = Number(mLoc[1].replace(/,/g, '')) || 0; }
      }
      if (!inc) {
        // 표 형태 월 급여명세서: "소득세 | 지방소득세" 헤더 아래 숫자 2개
        var hdr = /소\s*득\s*세[\s\S]{0,30}?지\s*방\s*소\s*득\s*세[\s\S]{0,120}?([0-9][0-9,]{1,})[\s\S]{0,30}?([0-9][0-9,]{1,})/.exec(flat);
        if (hdr) { inc = Number(hdr[1].replace(/,/g, '')) || 0; loc = Number(hdr[2].replace(/,/g, '')) || 0;res.matched.prepaid = '급여명세서 표'; res.monthly = true; }
      }
      if (inc && res.monthly) {
        res.notes.push('월 급여명세서 기준이라 기납부세액을 ×12로 환산했어요 — 실제 원천징수영수증과 다르면 ✏️로 고쳐 주세요.');
        inc = inc * 12;
        loc = (loc || Math.round(inc / 10)) * 12;
      }
    }
    if (!loc && inc > 0) loc = Math.round(inc * 0.1);

    // 3) 이름 · 귀속연도
    var nm = /(?:성\s*명|소\s*득\s*자|이\s*름)\s*[:：]?\s*([가-힣]{2,5})/.exec(flat);
    var name = nm ? nm[1] : '';
    var year = 0;
    var yRe = [
      /(20\d{2})\s*년?\s*(?:귀\s*속|연\s*도|년\s*도)/,
      /(?:귀\s*속|지\s*급)\s*(?:연\s*도)?\s*[:：]?\s*(20\d{2})/,
      /(20\d{2})\s*년\s*\d{1,2}\s*월/
    ];
    for (var yi = 0; yi < yRe.length && !year; yi++) {
      var ymatch = yRe[yi].exec(flat + ' ' + fn);
      if (ymatch) year = Number(ymatch[1]);
    }
    if (!year) { var y4b = /(20\d{2})/.exec(fn); if (y4b) year = Number(y4b[1]); }

    res.fields.grossSalary = gross;
    res.fields.prepaidIncome = inc;
    res.fields.prepaidLocal = loc;
    res.fields.name = name;
    res.fields.year = year;
    res.sourceKind = isWithholding ? 'withholding' : (isPayslip ? 'payslip' : (gross > 0 ? 'unknown' : 'unknown'));
    if (gross > 0 && inc > 0) { res.confidence = 'high'; res.ok = true; }
    else if (gross > 0 || inc > 0) { res.confidence = 'mid'; res.ok = true; }
    else { res.notes.push('총급여·기납부세액 숫자를 찾지 못했어요. 다른 원천징수영수증·급여명세서로 다시 시도하거나 ✏️로 직접 입력해 주세요.'); }
    return res;
  }

  window.WooriYearend = {
    version: '1.0.0',
    RULES: RULES,
    yearKey: yearKey,
    emptyYearData: emptyYear,
    getYearData: getYearData,
    saveYearData: saveYearData,
    getProfile: getProfile,
    earnedIncomeDeduction: earnedIncomeDeduction,
    progressiveTax: progressiveTax,
    marginalRateOf: marginalRateOf,
    laborTaxCredit: laborTaxCredit,
    calcCardDeduction: calcCardDeduction,
    calcPerson: calcPerson,
    compute: compute,
    compareCouple: compareCouple,
    buildActionPlan: buildActionPlan,
    parseIncomeDoc: parseIncomeDoc,
    fmtWonShort: fmtWonShort
  };
})();
