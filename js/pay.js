"use strict";

/* ============ UK take-home pay ============ */
/* Rates for each tax year, by the year it starts in (2023 = 2023/24), from
   gov.uk. Bands are on *taxable* pay (after the tax-free allowance), as
   HMRC's PAYE tables use them. The allowance (£12,570, shrinking over
   £100,000) and the National Insurance limits are the same in all of them.
   Each April: add the new year here. Student loan plan 5 starts in 2026/27. */
var TAX_YEARS = {
  2022: {
    ew: [{ top: 37700, rate: 0.20 }, { top: 150000, rate: 0.40 }, { top: Infinity, rate: 0.45 }],
    scotland: [{ top: 2162, rate: 0.19 }, { top: 13118, rate: 0.20 }, { top: 31092, rate: 0.21 }, { top: 150000, rate: 0.41 }, { top: Infinity, rate: 0.46 }],
    loans: { plan1: 20195, plan2: 27295, plan4: 25375, postgrad: 21000 }
  },
  2023: {
    ew: [{ top: 37700, rate: 0.20 }, { top: 125140, rate: 0.40 }, { top: Infinity, rate: 0.45 }],
    scotland: [{ top: 2162, rate: 0.19 }, { top: 13118, rate: 0.20 }, { top: 31092, rate: 0.21 }, { top: 125140, rate: 0.42 }, { top: Infinity, rate: 0.47 }],
    loans: { plan1: 22015, plan2: 27295, plan4: 27660, postgrad: 21000 }
  },
  2024: {
    ew: [{ top: 37700, rate: 0.20 }, { top: 125140, rate: 0.40 }, { top: Infinity, rate: 0.45 }],
    scotland: [{ top: 2306, rate: 0.19 }, { top: 13991, rate: 0.20 }, { top: 31092, rate: 0.21 }, { top: 62430, rate: 0.42 }, { top: 125140, rate: 0.45 }, { top: Infinity, rate: 0.48 }],
    loans: { plan1: 24990, plan2: 27295, plan4: 31395, postgrad: 21000 }
  },
  2025: {
    ew: [{ top: 37700, rate: 0.20 }, { top: 125140, rate: 0.40 }, { top: Infinity, rate: 0.45 }],
    scotland: [{ top: 2827, rate: 0.19 }, { top: 14921, rate: 0.20 }, { top: 31092, rate: 0.21 }, { top: 62430, rate: 0.42 }, { top: 125140, rate: 0.45 }, { top: Infinity, rate: 0.48 }],
    loans: { plan1: 26065, plan2: 28470, plan4: 32745, postgrad: 21000 }
  },
  2026: {
    ew: [{ top: 37700, rate: 0.20 }, { top: 125140, rate: 0.40 }, { top: Infinity, rate: 0.45 }],
    scotland: [{ top: 3967, rate: 0.19 }, { top: 16956, rate: 0.20 }, { top: 31092, rate: 0.21 }, { top: 62430, rate: 0.42 }, { top: 125140, rate: 0.45 }, { top: Infinity, rate: 0.48 }],
    loans: { plan1: 26900, plan2: 29385, plan4: 33795, plan5: 25000, postgrad: 21000 }
  }
};
var LATEST_TAX_YEAR = Math.max.apply(null, Object.keys(TAX_YEARS));
// Years outside the table use the nearest one that's in it.
function taxYearRates(startYear) {
  return TAX_YEARS[startYear] || TAX_YEARS[startYear < LATEST_TAX_YEAR ? Math.min.apply(null, Object.keys(TAX_YEARS)) : LATEST_TAX_YEAR];
}
// National Insurance changed part way through 2023/24, so it goes by month:
// 12% up to December 2023, 10% January to March 2024, 8% since. (Before
// November 2022 it was higher still; that isn't covered.)
function niMainRate(monthKeyStr) {
  return monthKeyStr < "2024-01" ? 0.12 : monthKeyStr < "2024-04" ? 0.10 : 0.08;
}
function personalAllowance(income) {
  if (income <= 100000) return 12570;
  if (income >= 125140) return 0;
  return 12570 - (income - 100000) / 2;
}
// Tax on taxable pay. `scale` is the share of the year it covers (1 = a year).
function taxInBands(taxable, bands, scale) {
  var tax = 0, prev = 0;
  for (var i = 0; i < bands.length && taxable > prev; i++) {
    var top = bands[i].top * scale;
    tax += (Math.min(taxable, top) - prev) * bands[i].rate;
    prev = top;
  }
  return tax;
}
function employeeNI(gross) {
  var pt = 12570, uel = 50270;
  if (gross <= pt) return 0;
  var ni = (Math.min(gross, uel) - pt) * 0.08;
  if (gross > uel) ni += (gross - uel) * 0.02;
  return ni;
}
var LOAN_RATES = { plan1: 0.09, plan2: 0.09, plan4: 0.09, plan5: 0.09, postgrad: 0.06 };
// Student loan on a year's pay (scale 1) or a month's (scale 1/12).
function studentLoanRepayment(pay, plan, scale, rates) {
  if (!plan || !rates.loans[plan]) return 0;
  return Math.max(0, pay - rates.loans[plan] * scale) * LOAN_RATES[plan];
}
// Income Tax on the pay so far this tax year, with that share of the
// allowance and bands (monthIndex 12 = the whole year).
function cumulativeIncomeTax(ytdGross, monthIndex, region, rates) {
  var scale = monthIndex / 12;
  var allowance = personalAllowance(ytdGross / scale) * scale;
  return taxInBands(Math.max(0, ytdGross - allowance), rates[region === "scotland" ? "scotland" : "ew"], scale);
}
function monthlyNI(monthGross, mainRate) {
  var pt = 12570 / 12, uel = 50270 / 12;
  if (monthGross <= pt) return 0;
  var ni = (Math.min(monthGross, uel) - pt) * mainRate;
  if (monthGross > uel) ni += (monthGross - uel) * 0.02;
  return ni;
}
function allMonthsGrossMap() {
  var map = {};
  state.entries.forEach(function (e) {
    var k = monthKey(e.date);
    if (!k) return;
    var pay = computePay(e);
    if (pay === null) return;
    map[k] = (map[k] || 0) + pay;
  });
  return map;
}
function taxYearInfo(monthKeyStr) {
  var parts = monthKeyStr.split("-");
  var calYear = parseInt(parts[0], 10), calMonth = parseInt(parts[1], 10);
  var startYear = calMonth >= 4 ? calYear : calYear - 1;
  return { startYear: startYear, label: startYear + "/" + String(startYear + 1).slice(2), monthIndex: ((calMonth - 4 + 12) % 12) + 1 };
}
function monthlyPayeBreakdown(vals) {
  var grossMap = allMonthsGrossMap();
  var keys = Object.keys(grossMap).sort();
  var byTaxYear = {};
  keys.forEach(function (k) {
    var info = taxYearInfo(k);
    if (!byTaxYear[info.label]) byTaxYear[info.label] = [];
    byTaxYear[info.label].push({ key: k, startYear: info.startYear, monthIndex: info.monthIndex, gross: grossMap[k] });
  });

  var rows = [];
  Object.keys(byTaxYear).sort().forEach(function (taxYearLabel) {
    var months = byTaxYear[taxYearLabel].slice().sort(function (a, b) { return a.monthIndex - b.monthIndex; });
    var cumTaxableGross = 0, cumTaxPaid = 0, code = activeTaxCode(vals), rates = taxYearRates(months[0].startYear);
    months.forEach(function (m) {
      var pensionAmount = vals.pensionMethod === "none" ? 0 : m.gross * (vals.pensionPct / 100);
      var taxableThisMonth = Math.max(0, m.gross - pensionAmount);
      var niBasisThisMonth = vals.pensionMethod === "sacrifice" ? Math.max(0, m.gross - pensionAmount) : m.gross;

      cumTaxableGross += taxableThisMonth;
      var monthTax;
      if (code && code.nonCumulative) {
        // Emergency (W1/M1/X): this month on its own, a twelfth of the allowance.
        monthTax = taxWithCode(taxableThisMonth, code, 1 / 12, true, rates);
      } else {
        var due = code ? taxWithCode(cumTaxableGross, code, m.monthIndex / 12, false, rates)
          : cumulativeIncomeTax(cumTaxableGross, m.monthIndex, vals.region, rates);
        monthTax = due - cumTaxPaid;
        if (code && code.k) monthTax = Math.min(monthTax, taxableThisMonth * 0.5);
      }
      cumTaxPaid += monthTax;

      var monthNI = monthlyNI(niBasisThisMonth, niMainRate(m.key));
      var monthLoan = studentLoanRepayment(niBasisThisMonth, vals.loanPlan, 1 / 12, rates);
      var net = m.gross - monthTax - monthNI - monthLoan - pensionAmount;

      rows.push({ taxYear: taxYearLabel, key: m.key, gross: m.gross, incomeTax: monthTax, ni: monthNI, loan: monthLoan, pension: pensionAmount, net: net });
    });
  });
  return rows;
}

// A year's pay, at the latest tax year's rates.
function computeTakeHome(vals) {
  var rates = taxYearRates(LATEST_TAX_YEAR);
  var gross = vals.gross;
  var pensionAmount = vals.pensionMethod === "none" ? 0 : gross * (vals.pensionPct / 100);
  var taxBasis = Math.max(0, gross - pensionAmount);
  var niBasis = vals.pensionMethod === "sacrifice" ? Math.max(0, gross - pensionAmount) : gross;
  var code = activeTaxCode(vals);
  var incomeTax = code ? taxWithCode(taxBasis, code, 1, true, rates)
    : cumulativeIncomeTax(taxBasis, 12, vals.region, rates);
  var ni = employeeNI(niBasis);
  var loan = studentLoanRepayment(niBasis, vals.loanPlan, 1, rates);
  var net = gross - incomeTax - ni - loan - pensionAmount;
  return { gross: gross, incomeTax: incomeTax, ni: ni, loan: loan, pension: pensionAmount, net: net };
}

function summaryStats() {
  var byMonth = aggregateByMonth();
  var keys = Object.keys(byMonth).sort();
  var totalHours = 0, totalPay = 0;
  keys.forEach(function (k) { totalHours += byMonth[k].hours; totalPay += byMonth[k].pay; });

  var hoursMonths = keys.filter(function (k) { return byMonth[k].hours > 0; });
  var payMonths = keys.filter(function (k) { return byMonth[k].pay > 0; });
  var avgHours = hoursMonths.length ? hoursMonths.reduce(function (s, k) { return s + byMonth[k].hours; }, 0) / hoursMonths.length : 0;
  var avgPay = payMonths.length ? payMonths.reduce(function (s, k) { return s + byMonth[k].pay; }, 0) / payMonths.length : 0;

  var busiestKey = null, busiestPay = -1;
  keys.forEach(function (k) { if (byMonth[k].pay > busiestPay) { busiestPay = byMonth[k].pay; busiestKey = k; } });

  var rangeEntries = summaryEntries();
  var working = rangeEntries.filter(function (e) { return e.type && e.type !== "Off"; });
  var logged = rangeEntries.filter(function (e) { return !!e.type; });
  function pct(type, denom) { return denom.length ? (denom.filter(function (e) { return e.type === type; }).length / denom.length) : 0; }

  return {
    totalHours: totalHours, totalPay: totalPay,
    avgHours: avgHours, avgPay: avgPay,
    busiestKey: busiestKey, busiestPay: busiestKey ? byMonth[busiestKey].pay : 0,
    byMonth: byMonth, monthKeys: keys,
    entryCount: rangeEntries.length,
    dayCount: Object.keys(rangeEntries.reduce(function (m, e) { if (e.date) m[e.date] = 1; return m; }, {})).length,
    breakdown: {
      "Warehouse": pct("Warehouse", working),
      "On Site": pct("On Site", working),
      "Holiday": pct("Holiday", working),
      "Bank Holiday": pct("Bank Holiday", working),
      "TOIL": pct("TOIL", working),
      "Sick": pct("Sick", logged)
    }
  };
}

/* ============ Tax codes (PAYE) ============ */
// Codes that tax all pay at one rate: which band's rate, counting from 0.
// (Scotland's D3 came in with its sixth band, in 2024/25.)
var FLAT_RATE_CODES = { ew: { BR: 0, D0: 1, D1: 2 }, scotland: { BR: 1, D0: 2, D1: 3, D2: 4, D3: 5 } };
function flatRate(code, rates) { var b = rates[code.region]; return b[Math.min(code.flat, b.length - 1)].rate; }
function fmtWhole(n) { return "£" + Math.round(n).toLocaleString("en-GB"); }

// Returns null for a blank code, { valid: false, error } if it isn't one we
// understand, otherwise how to tax with it.
function parseTaxCode(raw) {
  var s = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!s) return null;
  var code = { valid: true, region: "ew", country: "England, Wales & NI", allowance: 0, flat: null, noTax: false, k: false, nonCumulative: false };
  var em = s.match(/^(.+?)(W1|M1|X)$/);
  if (em && /\d|BR|NT|D\d|0T/.test(em[1])) { s = em[1]; code.nonCumulative = true; }
  if (s.charAt(0) === "S") { code.region = "scotland"; code.country = "Scottish"; s = s.slice(1); }
  else if (s.charAt(0) === "C") { code.country = "Welsh (same as England)"; s = s.slice(1); }
  var m;
  if (s === "NT") code.noTax = true;
  else if (FLAT_RATE_CODES[code.region][s] !== undefined) code.flat = FLAT_RATE_CODES[code.region][s];
  else if (s === "0T") code.allowance = 0;
  else if ((m = s.match(/^K(\d{1,4})$/))) { code.k = true; code.allowance = -(parseInt(m[1], 10) * 10 + 9); }
  else if ((m = s.match(/^(\d{1,5})[LMNT]$/))) code.allowance = parseInt(m[1], 10) * 10 + 9;
  else return { valid: false, error: "That doesn’t look like a UK tax code — it’s usually something like 1257L, shown on your payslip." };
  code.flatCode = s;
  return code;
}
function describeTaxCode(code) {
  if (!code) return "Leave blank to use the standard tax-free allowance.";
  if (!code.valid) return code.error;
  var parts = [];
  if (code.noTax) parts.push("No tax taken from this pay");
  else if (code.flat !== null) parts.push("All pay taxed at " + Math.round(flatRate(code, taxYearRates(LATEST_TAX_YEAR)) * 100) + "%, no tax-free allowance (often a second job)");
  else if (code.k) parts.push("K code: " + fmtWhole(-code.allowance) + " a year added to your taxable pay (e.g. benefits or tax owed). Tax can’t take more than half of any month’s pay");
  else if (code.allowance === 0) parts.push("No tax-free allowance");
  else parts.push("Tax-free allowance " + fmtWhole(code.allowance) + " a year");
  if (!code.noTax) parts.push(code.country + " rates");
  if (code.nonCumulative) parts.push("Emergency basis: each month is taxed on its own");
  return parts.join(" · ");
}
// Tax on `pay` using a tax code. `scale` is the share of the year the pay
// covers (1 = a year, 1/12 = a month, n/12 = the year so far).
function taxWithCode(pay, code, scale, capK, rates) {
  pay = Math.max(0, pay);
  if (code.noTax) return 0;
  if (code.flat !== null) return pay * flatRate(code, rates);
  var tax = taxInBands(Math.max(0, pay - code.allowance * scale), rates[code.region], scale);
  // The "regulatory limit": a K code can't take more than half the pay.
  if (code.k && capK) tax = Math.min(tax, pay * 0.5);
  return tax;
}
function activeTaxCode(vals) {
  var code = parseTaxCode(vals.taxCode);
  return code && code.valid ? code : null;
}
