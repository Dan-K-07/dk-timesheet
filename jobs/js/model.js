"use strict";

/* =====================================================================
   DK Jobs - calculations: tax years, totals, mileage, reports.
   ===================================================================== */

/* ---------- UK tax year (6 April to 5 April) ---------- */
// Returns the year the tax year starts in, e.g. 2026 for 2026/27.
function taxYearOf(iso) {
  if (!iso) return null;
  var y = parseInt(iso.slice(0, 4), 10), md = iso.slice(5, 10);
  return md >= "04-06" ? y : y - 1;
}
function currentTaxYear() { return taxYearOf(todayIso()); }
function taxYearLabel(y) { return y + "/" + String(y + 1).slice(2); }
function taxYearStart(y) { return y + "-04-06"; }
function taxYearEnd(y) { return (y + 1) + "-04-05"; }
function inTaxYear(iso, y) { return !!iso && iso >= taxYearStart(y) && iso <= taxYearEnd(y); }
// MTD quarters (standard periods) and when each update is due.
function taxQuarters(y) {
  return [
    { key: "q1", label: "Q1", from: y + "-04-06", to: y + "-07-05", due: y + "-08-07" },
    { key: "q2", label: "Q2", from: y + "-07-06", to: y + "-10-05", due: y + "-11-07" },
    { key: "q3", label: "Q3", from: y + "-10-06", to: (y + 1) + "-01-05", due: (y + 1) + "-02-07" },
    { key: "q4", label: "Q4", from: (y + 1) + "-01-06", to: (y + 1) + "-04-05", due: (y + 1) + "-05-07" }
  ];
}
function periodRange(y, quarterKey) {
  if (!quarterKey || quarterKey === "all") return { from: taxYearStart(y), to: taxYearEnd(y) };
  var q = taxQuarters(y).filter(function (x) { return x.key === quarterKey; })[0];
  return { from: q.from, to: q.to };
}
function inRange(iso, r) { return !!iso && iso >= r.from && iso <= r.to; }
// Tax years that have any data in them, plus the current one, newest first.
function yearsWithData() {
  var set = {}; set[currentTaxYear()] = true;
  var d = state.data;
  d.jobs.forEach(function (j) { var s = jobStartDate(j); if (s) set[taxYearOf(s)] = true; });
  d.invoices.forEach(function (i) { if (i.date) set[taxYearOf(i.date)] = true; });
  d.expenses.forEach(function (e) { if (e.date) set[taxYearOf(e.date)] = true; });
  d.mileage.forEach(function (m) { if (m.date) set[taxYearOf(m.date)] = true; });
  return Object.keys(set).map(Number).sort(function (a, b) { return b - a; });
}

/* ---------- Lookups ---------- */
function clientName(id) { var c = byId(state.data.clients, id); return c ? c.name : "No client"; }
function jobById(id) { return byId(state.data.jobs, id); }
// Job titles are shown as "Title - first line of venue". Only the display is
// joined up: the saved title stays as typed, so use j.title for the title box,
// the jobs CSV and anything that gets matched or saved back.
function plainWords(s) { return String(s || "").toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }
function titleWithVenue(title, venue) {
  title = String(title || "").trim();
  var place = String(venue || "").split(/[,\r\n]/).map(function (x) { return x.trim(); }).filter(Boolean)[0] || "";
  var words = plainWords(place);
  if (!title || !words) return title;
  // Venue already typed into the title: don't show it twice.
  if ((" " + plainWords(title) + " ").indexOf(" " + words + " ") !== -1) return title;
  // Part of it typed on the end ("Fireworks - Furley Park" at Furley Park Primary Academy): show it in full.
  var end = title.match(/^(.*\S)\s+[-–—]\s+(.+)$/), typed = end ? plainWords(end[2]) : "";
  if (typed && (words + " ").indexOf(typed + " ") === 0) title = end[1];
  return title + " - " + place;
}
function jobTitle(j) { return titleWithVenue(j.title || "Untitled job", j.venue); }
// Is there more to the venue than the title already shows?
function venueBeyondTitle(j) {
  var venue = plainWords(j.venue);
  return !!venue && (" " + plainWords(jobTitle(j)) + " ").indexOf(" " + venue + " ") === -1;
}
function jobLabel(j) { return j ? (j.ref ? j.ref + " · " : "") + jobTitle(j) : ""; }
// A journey's description starts as the job's ref and title. While it still is,
// show it the same way as the job.
function journeyJobText(j) { return [j.ref, j.title && jobTitle(j)].filter(Boolean).join(" - "); }
function journeyIsJobText(m, j) {
  var d = plainWords(m.desc);
  return !!j && (d === plainWords(journeyJobText(j)) || d === plainWords([j.ref, j.title].filter(Boolean).join(" - ")));
}
function journeyDesc(m) { var j = jobById(m.jobId); return m.desc && journeyIsJobText(m, j) ? journeyJobText(j) : m.desc || ""; }
function jobStartDate(j) {
  var ds = (j.dates || []).map(function (d) { return d.start; }).filter(Boolean).sort();
  return ds[0] || "";
}
function jobEndDate(j) {
  var ds = (j.dates || []).map(function (d) { return d.end || d.start; }).filter(Boolean).sort();
  return ds[ds.length - 1] || "";
}
function jobDateText(j) {
  var s = jobStartDate(j), e = jobEndDate(j);
  if (!s) return "No date";
  return s === e || !e ? fmtDate(s) : fmtDate(s) + " → " + fmtDate(e);
}
function categoryHmrc(name) {
  var cats = state.data.settings.expenseCategories;
  for (var i = 0; i < cats.length; i++) if (cats[i].name === name) return cats[i].hmrc;
  return "other";
}

/* ---------- Money ---------- */
function vatOn() { return !!state.data.settings.vatRegistered; }
function lineNet(it) { return round2(num(it.qty) * num(it.price)); }
function itemsNet(items) { return round2((items || []).reduce(function (s, it) { return s + lineNet(it); }, 0)); }
function jobNet(j) { return itemsNet(j.items); }
// Expense cost for profit: net of VAT if you're VAT registered (you reclaim it).
function expenseCost(e) { return round2(num(e.amount) - (vatOn() ? num(e.vat) : 0)); }

function docTotals(doc) {
  var net = itemsNet(doc.items);
  var vat = doc.vatRate ? round2(net * num(doc.vatRate) / 100) : 0;
  return { net: net, vat: vat, gross: round2(net + vat) };
}
function liveInvoices() { return state.data.invoices.filter(function (i) { return i.kind === "invoice" && i.status !== "void"; }); }

/* ---------- Credit notes ----------
   A credit note (kind "credit") is raised against one invoice (invoiceId).
   Draft until issued; once issued it either comes off what the client
   owes (settle "balance") or is paid back to them (settle "refund", with
   refundDate - only for paid invoices). */
function issuedCredits() { return state.data.invoices.filter(function (c) { return c.kind === "credit" && c.status === "issued"; }); }
function creditsFor(inv) { return issuedCredits().filter(function (c) { return c.invoiceId === inv.id; }); }
function creditTotal(list) { return round2(list.reduce(function (s, c) { return s + docTotals(c).gross; }, 0)); }
// What's still to pay on an invoice: its total less credits taken off the balance.
function invoiceOwed(i) {
  if (i.kind !== "invoice" || i.status !== "sent") return 0;
  return Math.max(0, round2(docTotals(i).gross - creditTotal(creditsFor(i).filter(function (c) { return c.settle !== "refund"; }))));
}
// What was actually paid (recorded when it's marked paid; older invoices: the total).
function invoicePaidAmount(i) { return i.status !== "paid" ? 0 : (i.paidAmount === undefined || i.paidAmount === null || i.paidAmount === "" ? docTotals(i).gross : num(i.paidAmount)); }
// Fully credited before it was paid: nothing left to pay.
function isCredited(i) { return i.kind === "invoice" && i.status === "sent" && creditsFor(i).length > 0 && invoiceOwed(i) <= 0; }
// The line printed on an issued credit note saying what happens to the money.
function creditSettleText(c) {
  var inv = byId(state.data.invoices, c.invoiceId), ref = inv ? inv.number : "the invoice";
  if (c.settle === "refund") return c.refundDate ? "Refunded to you on " + fmtDate(c.refundDate) + "." : "This amount will be refunded to you.";
  return inv && inv.status === "sent" ? "Taken off invoice " + ref + "." : "Credited to your account against invoice " + ref + ".";
}
// How much more can be credited on an invoice (not counting `except`, e.g. the draft being edited).
function creditableLeft(i, except) {
  var used = state.data.invoices.filter(function (c) { return c.kind === "credit" && c.invoiceId === i.id && c.status === "issued" && c !== except; });
  return Math.max(0, round2(docTotals(i).gross - creditTotal(used)));
}
// An invoice is for one job (jobId), or for several jobs in a project (jobIds).
function invoicesForJob(jobId) {
  return state.data.invoices.filter(function (i) { return i.jobId === jobId || (i.jobIds && i.jobIds.indexOf(jobId) !== -1); });
}
function docJobs(d) {
  var ids = d.jobIds && d.jobIds.length ? d.jobIds : d.jobId ? [d.jobId] : [];
  return ids.map(jobById).filter(Boolean);
}
function projectById(id) { return byId(state.data.projects, id); }
function projectJobs(p) { return state.data.jobs.filter(function (j) { return j.projectId === p.id; }); }
// The name used to greet the client in emails: their first contact.
function clientContactName(c) { return (c.contacts && c.contacts[0] && c.contacts[0].name) || c.contact || ""; }
function daysBetween(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000); }
/* How quickly a client pays: average days from invoice date to paid. */
function paymentScore(clientId) {
  var paid = liveInvoices().filter(function (i) { return i.clientId === clientId && i.status === "paid" && i.paidDate && i.date; });
  if (!paid.length) return null;
  var avg = Math.round(paid.reduce(function (s, i) { return s + Math.max(0, daysBetween(i.date, i.paidDate)); }, 0) / paid.length);
  var band = avg <= 7 ? ["Amazing", "amazing"] : avg <= 21 ? ["Good", "good"] : avg <= 35 ? ["Okay", "okay"] : ["Poor", "poor"];
  return { days: avg, count: paid.length, label: band[0], cls: band[1] };
}
/* "Paid (26d early)", "Overdue (3d)" etc. for an invoice. */
function invoiceStatusText(i) {
  if (i.kind === "quote") return { draft: "Draft", sent: "Sent", accepted: "Accepted", declined: "Declined", void: "Void" }[i.status] || i.status;
  if (i.status === "paid") {
    if (!i.paidDate || !i.due) return "Paid";
    var diff = daysBetween(i.paidDate, i.due);
    return diff > 0 ? "Paid (" + diff + "d early)" : diff < 0 ? "Paid (" + -diff + "d late)" : "Paid (on time)";
  }
  if (i.kind === "credit") {
    if (i.status !== "issued") return { draft: "Draft", void: "Void" }[i.status] || i.status;
    return i.settle === "refund" ? (i.refundDate ? "Refunded" : "Refund due") : "Credited";
  }
  if (isCredited(i)) return "Credited";
  if (isOverdue(i)) return "Overdue (" + daysBetween(i.due, todayIso()) + "d)";
  return { draft: "Draft", sent: "Sent", void: "Void" }[i.status] || i.status;
}
/* Statement of account: every invoice sent to the client (a charge) and
   every invoice paid (a payment), oldest first, with a running balance.
   With a date range, everything before it is rolled into the balance
   brought forward. from/to are ISO dates; either can be blank. */
function clientStatement(clientId, from, to) {
  var all = [];
  liveInvoices().forEach(function (i) {
    if (i.clientId !== clientId || (i.status !== "sent" && i.status !== "paid")) return;
    var gross = docTotals(i).gross;
    all.push({ date: i.date || "", ref: i.number, detail: invoiceTitle(i), due: i.due || "", charge: gross, paid: 0, inv: i, order: 0 });
    if (i.status === "paid") {
      // Paid before the invoice date (paid early): list the payment straight
      // after its invoice, on the invoice date, so the two always sit together
      // and the invoice never looks unpaid (in any date range).
      var paidOn = i.paidDate || i.date || "", early = !!(i.date && paidOn && paidOn < i.date);
      all.push({ date: early ? i.date : paidOn, ref: i.number, detail: early ? "Payment (paid early " + fmtDate(paidOn).replace(/ \d{4}$/, "") + ")" : "Payment",
        due: "", charge: 0, paid: invoicePaidAmount(i), inv: i, order: 1, paidOn: paidOn });
    }
    // Credit notes against it (never listed before the invoice itself), and refunds paid back.
    creditsFor(i).forEach(function (c) {
      var amt = docTotals(c).gross, on = c.date && i.date && c.date < i.date ? i.date : (c.date || i.date || "");
      all.push({ date: on, ref: c.number, detail: "Credit note (" + i.number + ")", due: "", charge: 0, paid: amt, inv: c, order: 2 });
      if (c.settle === "refund" && c.refundDate) all.push({ date: c.refundDate < on ? on : c.refundDate, ref: c.number, detail: "Refund paid (" + i.number + ")", due: "", charge: amt, paid: 0, inv: c, order: 3 });
    });
  });
  all.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order || String(a.ref).localeCompare(String(b.ref)); });
  var opening = 0, rows = [], charged = 0, paid = 0;
  all.forEach(function (r) {
    if (from && r.date < from) { opening = round2(opening + r.charge - r.paid); return; }
    if (to && r.date > to) return;
    rows.push(r); charged += r.charge; paid += r.paid;
  });
  var bal = opening;
  rows.forEach(function (r) { bal = round2(bal + r.charge - r.paid); r.balance = bal; });
  return { from: from || "", to: to || "", opening: opening, rows: rows, charged: round2(charged), paid: round2(paid), closing: bal, any: all.length > 0 };
}
// "1 Aug 2026 to 31 Oct 2026", "From 1 Aug 2026", "Up to 31 Oct 2026" or "All transactions to date".
// What an invoice was for: the job's title as it is now (or the title saved
// on the invoice, e.g. a project's name), else just "Invoice".
function invoiceTitle(i) {
  var j = i.jobId ? jobById(i.jobId) : null;
  return (j && j.title && jobTitle(j)) || titleWithVenue(i.title, i.venue) || "Invoice";
}
function statementPeriod(st) {
  if (st.from && st.to) return fmtDate(st.from) + " to " + fmtDate(st.to);
  if (st.from) return "From " + fmtDate(st.from);
  if (st.to) return "Up to " + fmtDate(st.to);
  return "All transactions to date";
}
function isOverdue(inv) { return inv.kind === "invoice" && inv.status === "sent" && inv.due && inv.due < todayIso() && invoiceOwed(inv) > 0; }

/* Things on a job not yet put on an invoice: line items without an
   invoiceId, plus billable expenses and billable mileage not invoiced. */
function jobUninvoiced(j) {
  var items = (j.items || []).filter(function (it) { return !it.invoiceId; });
  var exps = state.data.expenses.filter(function (e) { return e.jobId === j.id && e.billable && !e.invoiceId; });
  var miles = state.data.mileage.filter(function (m) { return m.jobId === j.id && m.billable && !m.invoiceId; });
  var total = itemsNet(items) +
    exps.reduce(function (s, e) { return s + expenseCost(e); }, 0) +
    miles.reduce(function (s, m) { return s + tripMiles(m) * num(m.billRate); }, 0);
  return { items: items, expenses: exps, mileage: miles, total: round2(total) };
}

/* ---------- Mileage ---------- */
// Total miles for a journey: one-way miles, doubled if it's a return, times the number of trips.
function tripMiles(m) { return round2(num(m.miles) * (m.trip === "return" ? 2 : 1) * Math.max(1, parseInt(m.trips, 10) || 1)); }
// The first-rate per mile for a tax year. HMRC raised it from 45p to
// 55p from 6 April 2026; Settings can change the current rates.
function rateHighFor(y) { return y >= 2026 ? num(state.data.settings.mileageRateHigh) : 0.45; }
function rateLowFor() { return num(state.data.settings.mileageRateLow); }
// Every trip in a tax year with its claimable value. The higher rate
// applies to the first 10,000 business miles in the year, in date order.
function mileageForYear(y) {
  var trips = state.data.mileage.filter(function (m) { return inTaxYear(m.date, y); })
    .slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  var threshold = num(state.data.settings.mileageThreshold) || 10000;
  var hi = rateHighFor(y), lo = rateLowFor();
  var running = 0, total = 0, miles = 0;
  var rows = trips.map(function (m) {
    var mi = tripMiles(m);
    var atHigh = Math.max(0, Math.min(mi, threshold - running));
    var val = round2(atHigh * hi + (mi - atHigh) * lo);
    running += mi; total += val; miles += mi;
    return { trip: m, miles: mi, value: val };
  });
  return { rows: rows, miles: round2(miles), value: round2(total), rateHigh: hi, rateLow: lo };
}

/* ---------- Income ---------- */
// Cash basis (the default for sole traders) counts an invoice when it's
// paid; accruals counts it on the invoice date.
// Credit notes count as minus income: on accruals on their date; on cash
// basis when money moves - the refund date, or (taken off the balance)
// when the reduced invoice is paid.
function incomeDate(inv) {
  var accruals = state.data.settings.accountingBasis === "accruals";
  if (inv.kind === "credit") {
    if (inv.status !== "issued") return null;
    if (accruals) return inv.date;
    if (inv.settle === "refund") return inv.refundDate || null;
    var i = byId(state.data.invoices, inv.invoiceId);
    if (!i || i.status !== "paid") return null;
    var p = i.paidDate || i.date;
    return inv.date && inv.date > p ? inv.date : p;
  }
  if (inv.status === "draft") return null; // not income until it's sent
  if (accruals) return inv.date;
  return inv.status === "paid" ? (inv.paidDate || inv.date) : null;
}
function incomeInRange(r) {
  return liveInvoices().concat(issuedCredits()).filter(function (i) { var d = incomeDate(i); return d && inRange(d, r); });
}
// +1 for an invoice, -1 for a credit note (for adding up income).
function docSign(d) { return d.kind === "credit" ? -1 : 1; }

/* ---------- Report for a period ---------- */
function buildReport(y, quarterKey) {
  var r = periodRange(y, quarterKey);
  var invs = incomeInRange(r);
  var turnover = 0, vatCharged = 0;
  invs.forEach(function (i) { var t = docTotals(i), sg = docSign(i); turnover += sg * t.net; vatCharged += sg * t.vat; });

  var cats = {}; Object.keys(HMRC_CATEGORIES).forEach(function (k) { cats[k] = 0; });
  var exps = state.data.expenses.filter(function (e) { return inRange(e.date, r); });
  var vatReclaim = 0;
  exps.forEach(function (e) { cats[categoryHmrc(e.category)] += expenseCost(e); if (vatOn()) vatReclaim += num(e.vat); });

  // Mileage value for trips in the period, using the whole-year running
  // total so the 10,000 mile switch-over lands in the right quarter.
  var mile = mileageForYear(y);
  var mRows = mile.rows.filter(function (x) { return inRange(x.trip.date, r); });
  var mileValue = round2(mRows.reduce(function (s, x) { return s + x.value; }, 0));
  var mileMiles = round2(mRows.reduce(function (s, x) { return s + x.miles; }, 0));
  // Fuel/car running costs can't be claimed as well as mileage allowance
  // for the same vehicle - see the note on the Reports page.
  cats.travel += mileValue;

  Object.keys(cats).forEach(function (k) { cats[k] = round2(cats[k]); });
  var allowable = 0;
  Object.keys(cats).forEach(function (k) { if (k !== "capital" && k !== "disallowable") allowable += cats[k]; });
  allowable = round2(allowable);
  return {
    range: r, invoices: invs, expenses: exps,
    turnover: round2(turnover), vatCharged: round2(vatCharged), vatReclaim: round2(vatReclaim),
    categories: cats, mileValue: mileValue, mileMiles: mileMiles, mileTrips: mRows.length,
    allowable: allowable, profit: round2(turnover - allowable)
  };
}

/* ---------- Numbering ---------- */
function docNumberKey(kind) { return kind === "quote" ? "nextQuoteNo" : kind === "credit" ? "nextCreditNo" : "nextInvoiceNo"; }
/* The layout for a document's number, from Settings. It can use:
     {jobno}  the job's number
     {ver}    1 for the job's first document of that kind, then 2, 3...
     {no}     the running number
   Until a layout is typed in, it's the old prefix and running number. */
function docNumberFormat(kind) {
  var s = state.data.settings;
  var own = kind === "quote" ? s.quoteFormat : kind === "credit" ? s.creditFormat : s.invoiceFormat;
  var prefix = kind === "quote" ? s.quotePrefix : kind === "credit" ? (s.creditPrefix || "CN-") : s.invoicePrefix;
  return String(own || "").trim() || (prefix || "") + "{no}";
}
function fourDigits(n) { return String(n).padStart(4, "0"); }
function fillDocNumber(format, jobNo, ver, no) {
  return format.replace(/\{(jobno|ver|no)\}/gi, function (all, unit) {
    unit = unit.toLowerCase();
    return unit === "jobno" ? jobNo : unit === "ver" ? String(ver) : fourDigits(no);
  });
}
// The next free number for a document, and where the running number got to.
// A document covering several jobs goes by its first job; one with no job
// uses 0000, which is never a real job.
function workOutDocNumber(kind, job) {
  var format = docNumberFormat(kind), s = state.data.settings;
  var hasVer = /\{ver\}/i.test(format), hasNo = /\{no\}/i.test(format);
  var n = Math.max(1, parseInt(s[docNumberKey(kind)], 10) || 1), jobNo = (job && job.ref) || "0000";
  // Never reuse a number that's already been issued.
  var used = {};
  state.data.invoices.forEach(function (i) { used[i.number] = true; });
  (s.retiredNumbers || []).forEach(function (x) { used[x] = true; });
  var ver = 1 + state.data.invoices.filter(function (i) {
    var first = docJobs(i)[0];
    return i.kind === kind && (job ? first === job : !first);
  }).length;
  var number = fillDocNumber(format, jobNo, ver, n), extra = 2;
  while (used[number]) {
    if (hasNo) n++; else if (hasVer) ver++;
    number = fillDocNumber(format, jobNo, ver, n) + (hasNo || hasVer ? "" : "-" + extra++);
  }
  return { number: number, next: hasNo ? n + 1 : null };
}
function nextDocNumber(kind, job) {
  var r = workOutDocNumber(kind, job);
  if (r.next) state.data.settings[docNumberKey(kind)] = r.next;
  return r.number;
}
// Shown in Settings: what the layout gives for the latest job.
function docNumberExample(kind) {
  var top = null;
  state.data.jobs.forEach(function (j) { if (jobRefNo(j.ref) && (!top || jobRefNo(j.ref) > jobRefNo(top.ref))) top = j; });
  return workOutDocNumber(kind, top || { ref: "0001" }).number;
}
// Job numbers are four digits: 0034. They used to start with a J, so J0034
// (an old export, or a device that hasn't updated yet) is the same number.
function tidyJobRef(ref) {
  ref = String(ref || "").trim();
  var m = /^J(\d+)$/i.exec(ref) || /^(\d{1,4})$/.exec(ref); // Excel turns 0034 into 34
  return m ? m[1].padStart(4, "0") : ref;
}
function jobRefNo(ref) { var m = /^(?:J(\d+)|(\d{4}))$/i.exec(String(ref || "").trim()); return m ? parseInt(m[1] || m[2], 10) : 0; }
// Next job number: never one that's already on a job (imported jobs keep
// their old numbers, so the counter alone isn't enough).
function nextJobRef() {
  var s = state.data.settings;
  var used = {}, top = 0;
  state.data.jobs.forEach(function (j) { var k = jobRefNo(j.ref); if (k) { used[k] = true; if (k > top) top = k; } });
  var n = Math.max(1, parseInt(s.nextJobNo, 10) || 1, top + 1);
  while (used[n]) n++;
  s.nextJobNo = n + 1;
  return fourDigits(n);
}

/* ---------- Status helpers ---------- */
/* After invoicing or payment, move the job along: invoiced -> Awaiting
   Payment; everything invoiced and paid -> Completed. Cancelled jobs
   and jobs you've set back to Potential/Pencilled by hand are left. */
function refreshJobStatus(j) {
  if (!j || j.status === "Cancelled") return;
  var invs = invoicesForJob(j.id).filter(function (i) { return i.kind === "invoice" && i.status !== "void"; });
  if (!invs.length) return;
  var unpaid = invs.some(function (i) { return i.status !== "paid" && !isCredited(i); });
  var left = jobUninvoiced(j).total > 0;
  if (!unpaid && !left) j.status = "Completed";
  else if (unpaid) j.status = "Awaiting Payment";
}
