// Locks in how DK Jobs works out job totals, invoices, mileage and profit
// today. If one of these fails, a figure on an invoice or tax report has
// changed: ask before changing the expected number.
import test from "node:test";
import assert from "node:assert/strict";
import { loadApp, plain } from "./calc-helpers.mjs";

function jobs(fill, today) {
  const app = loadApp("jobs", today), d = app.state.data;
  d.clients.push({ id: "c1", name: "Made-up Events", contacts: [] });
  if (fill) fill(d, d.settings);
  return app;
}
const item = (qty, price, more) => Object.assign({ id: "i" + qty + "x" + price, desc: "Sound", qty, price }, more);
const job = (id, more) => Object.assign({ id, ref: "J0001", title: "Job " + id, clientId: "c1", status: "Confirmed", dates: [{ id: "d" + id, start: "2026-06-10", end: "2026-06-11" }], items: [] }, more);
const invoice = (id, more) => Object.assign({ id, number: "INV-" + id, kind: "invoice", status: "sent", clientId: "c1", client: { name: "Made-up Events" }, date: "2026-06-11", due: "2026-07-11", vatRate: 0, items: [item(1, 100)] }, more);
const trip = (id, date, miles, more) => Object.assign({ id, date, miles, trip: "oneway", trips: 1 }, more);
const cost = (id, amount, more) => Object.assign({ id, date: "2026-06-10", merchant: "Shop", category: "Materials", amount, vat: 0 }, more);

/* ---- Job totals and invoices ---- */
test("a job adds up its lines, each rounded to the penny", () => {
  const app = jobs();
  assert.equal(app.jobNet(job("a", { items: [item(2, 250), item(1.5, 33.33), item(3, 0.335)] })), 551.01);
  assert.equal(app.jobNet(job("a", { items: [item("", 50), item(1, "")] })), 0);
  assert.equal(app.jobNet(job("a", { items: [item(1, 100), item(1, -25)] })), 75);
});
test("VAT goes on the invoice total, not line by line", () => {
  const app = jobs();
  assert.deepEqual(plain(app.docTotals(invoice("1", { vatRate: 20, items: [item(1, 10.01), item(1, 10.02)] }))), { net: 20.03, vat: 4.01, gross: 24.04 });
  assert.deepEqual(plain(app.docTotals(invoice("1"))), { net: 100, vat: 0, gross: 100 });
});
test("still to invoice: lines, billable expenses and billable mileage not on an invoice", () => {
  const app = jobs((d) => {
    d.jobs.push(job("a", { items: [item(1, 300), item(1, 200, { invoiceId: "x" })] }));
    d.expenses.push(cost("e1", 60, { jobId: "a", billable: true }), cost("e2", 15, { jobId: "a" }));
    d.mileage.push(trip("m1", "2026-06-10", 20, { jobId: "a", billable: true, trip: "return", billRate: 0.45 }));
  });
  assert.equal(app.jobUninvoiced(app.state.data.jobs[0]).total, 378);
});
test("invoicing a job takes everything outstanding once, dated from the job's last day", () => {
  const app = jobs((d, s) => {
    Object.assign(s, { vatRegistered: true, paymentTerms: 14 });
    d.jobs.push(job("a", { items: [item(1, 300)] }));
    d.expenses.push(cost("e1", 60, { jobId: "a", billable: true, vat: 10 }));
  });
  app.goNow = () => {};
  app.createDocFromJob("a", "invoice");
  const d = app.state.data, i = d.invoices[0];
  assert.deepEqual([i.date, i.due, i.vatRate], ["2026-06-11", "2026-06-25", 20]);
  assert.deepEqual(plain(app.docTotals(i)), { net: 350, vat: 70, gross: 420 }); // the expense goes on without its VAT
  assert.equal(app.jobUninvoiced(d.jobs[0]).total, 0);
});
test("credit notes reduce what's owed and what can still be credited", () => {
  const app = jobs((d) => d.invoices.push(invoice("1"), { id: "k", number: "CN-1", kind: "credit", status: "issued", settle: "balance", invoiceId: "1", clientId: "c1", client: {}, date: "2026-06-20", items: [item(1, 30)] }));
  const i = app.state.data.invoices[0];
  assert.deepEqual([app.invoiceOwed(i), app.creditableLeft(i), app.isOverdue(i)], [70, 70, true]);
  assert.equal(app.clientStatement("c1", "", "").closing, 70);
});

/* ---- Tax years and mileage ---- */
test("the tax year starts on 6 April", () => {
  const app = jobs();
  assert.deepEqual(["2026-04-05", "2026-04-06", "2027-04-05"].map(app.taxYearOf), [2025, 2026, 2026]);
});
test("miles: a return doubles it, times the number of trips", () => {
  const app = jobs();
  assert.equal(app.tripMiles(trip("m", "2026-06-10", 12.5, { trip: "return", trips: 3 })), 75);
});
test("mileage: 55p for the first 10,000 miles from 2026/27, then 25p; 45p before", () => {
  const app = jobs((d) => d.mileage.push(trip("late", "2026-09-01", 200), trip("early", "2026-05-01", 9900), trip("last", "2026-04-05", 100)));
  const y = app.mileageForYear(2026);
  assert.deepEqual(plain(y.rows.map((r) => [r.trip.id, r.value])), [["early", 5445], ["late", 80]]);
  assert.equal(y.value, 5525);
  assert.equal(app.mileageForYear(2025).value, 45);
});

/* ---- Profit ---- */
const yearOfWork = (d) => {
  d.invoices.push(invoice("paid", { status: "paid", paidDate: "2026-07-01", items: [item(1, 1000)] }), invoice("owed", { items: [item(1, 500)] }), invoice("draft", { status: "draft", items: [item(1, 9)] }));
  d.expenses.push(cost("e1", 120), cost("kit", 800, { category: "Equipment" }));
  d.mileage.push(trip("m", "2026-06-10", 100));
};
test("profit counts income when it's paid; equipment is kept separate", () => {
  const r = jobs(yearOfWork).buildReport(2026, "all");
  assert.deepEqual([r.turnover, r.allowable, r.profit, r.mileValue, r.categories.capital], [1000, 175, 825, 55, 800]);
});
test("switched to invoice date, sent invoices count too, but not drafts", () => {
  const r = jobs((d, s) => { yearOfWork(d); s.accountingBasis = "accruals"; }).buildReport(2026, "all");
  assert.equal(r.turnover, 1500);
});
test("quarters add up to the year", () => {
  const app = jobs(yearOfWork);
  const q = ["q1", "q2", "q3", "q4"].map((k) => app.buildReport(2026, k));
  assert.deepEqual(q.map((r) => r.turnover), [1000, 0, 0, 0]);
  assert.equal(q.reduce((s, r) => s + r.profit, 0), app.buildReport(2026, "all").profit);
});
test("VAT registered: expenses count without the VAT", () => {
  const app = jobs((d, s) => { s.vatRegistered = true; d.expenses.push(cost("e", 120, { vat: 20 })); });
  const r = app.buildReport(2026, "all");
  assert.deepEqual([r.allowable, r.vatReclaim], [100, 20]);
});
test("a subscription started on the 31st is logged on each month's last day", () => {
  const app = jobs();
  assert.deepEqual(plain(app.subNextDates({ start: "2026-01-31", frequency: "monthly" }, "2026-04-30")), ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
});

test("jobs still to do start with the next one, then no date, then the latest past one", () => {
  const app = loadApp("jobs"), job = (id, start, end) => ({ id, dates: start ? [{ start, end: end || start }] : [] });
  app.todayIso = () => "2026-12-26";
  const groups = app.groupJobs([job("old", "2026-05-01"), job("later", "2027-02-01"), job("none"), job("on now", "2026-12-24", "2026-12-26"), job("recent", "2026-12-25"), job("next", "2026-12-31")]);
  assert.deepEqual(plain(groups).map((g) => [g.label, g.jobs.map((j) => j.id)]), [["Coming up", ["on now", "next", "later"]], ["No date yet", ["none"]], ["Earlier", ["recent", "old"]]]);
});

/* ---- Job titles with the venue ---- */
test("job titles show the first line of the venue, once", () => {
  const app = loadApp("jobs"), t = app.titleWithVenue;
  assert.equal(t("Birthday Party", "Hollington House, Lombard Street, Guildford, GU8 6BH"), "Birthday Party - Hollington House");
  assert.equal(t("Birthday Party", "\nThe Barn\nMade-up Lane"), "Birthday Party - The Barn");
  assert.equal(t("Birthday Party", ""), "Birthday Party");
  assert.equal(t("Birthday Party", undefined), "Birthday Party");
  // Already typed in, whatever the capitals or punctuation.
  assert.equal(t("Lasers - Arc Oxford", "ARC Oxford, Garsington Road"), "Lasers - Arc Oxford");
  assert.equal(t("Flames - St Peters School", "St Peter's School"), "Flames - St Peters School");
  assert.equal(t("Fireworks - Furley Park", "Furley Park Primary Academy, Ashford"), "Fireworks - Furley Park Primary Academy");
  // Part of a word isn't the venue.
  assert.equal(t("Marshall gig", "Hall"), "Marshall gig - Hall");
  assert.equal(t("Party - New", "Newbury Racecourse"), "Party - New - Newbury Racecourse");
  assert.equal(app.jobLabel({ ref: "J0001", title: "", venue: "The Barn" }), "J0001 · Untitled job - The Barn");
});
test("new invoices carry the full title; the job and invoices already made keep theirs", () => {
  const app = jobs((d) => {
    d.jobs.push(job("a", { title: "Party", venue: "The Barn, Made-up Lane", items: [item(1, 300)] }));
    d.invoices.push(invoice("1", { jobId: "a", title: "Party", venue: "The Barn, Made-up Lane" }));
  });
  app.goNow = () => {};
  app.createDocFromJob("a", "invoice");
  const d = app.state.data;
  assert.deepEqual([d.jobs[0].title, d.invoices[0].title, d.invoices[1].title], ["Party", "Party", "Party - The Barn"]);
  assert.equal(app.invoiceTitle(d.invoices[0]), "Party - The Barn");
});
test("a journey described by its job follows the job's title; your own wording is left alone", () => {
  const app = jobs((d) => d.jobs.push(job("a", { title: "Lasers", venue: "ARC Oxford, Oxford" })));
  const desc = (text) => app.journeyDesc({ jobId: "a", desc: text });
  assert.equal(desc("J0001 - Lasers"), "J0001 - Lasers - ARC Oxford");
  assert.equal(desc("J0001 - Lasers - Arc Oxford"), "J0001 - Lasers - ARC Oxford");
  assert.equal(desc("Get out"), "Get out");
});

/* ---- Document and job numbers ---- */
const numbered = (id, number, more) => invoice(id, Object.assign({ number }, more));
test("without a layout, documents keep the prefix and running number", () => {
  const app = jobs((d, s) => { d.jobs.push(job("a", { ref: "0034" })); s.nextInvoiceNo = 7; });
  const j = app.state.data.jobs[0];
  assert.equal(app.nextDocNumber("invoice", j), "INV-0007");
  assert.equal(app.nextDocNumber("invoice", j), "INV-0008");
  assert.equal(app.nextDocNumber("quote", j), "QUO-0001");
});
test("{jobno} and {ver} count versions per job and per kind of document", () => {
  const app = jobs((d, s) => {
    Object.assign(s, { invoiceFormat: "IN-{jobno}-{ver}", quoteFormat: "QU-{JobNo}-{Ver}", nextInvoiceNo: 7 });
    d.jobs.push(job("a", { ref: "0034" }), job("b", { ref: "0035" }));
    d.invoices.push(numbered("1", "IN-0034-1", { jobId: "a", status: "void" }));
  });
  const [a, b] = app.state.data.jobs;
  assert.equal(app.nextDocNumber("invoice", a), "IN-0034-2"); // a void one still counts
  assert.equal(app.nextDocNumber("invoice", b), "IN-0035-1");
  assert.equal(app.nextDocNumber("quote", a), "QU-0034-1");
  assert.equal(app.nextDocNumber("invoice", null), "IN-0000-1");
  assert.equal(app.state.data.settings.nextInvoiceNo, 7); // running number untouched
});
test("a number is never repeated: several jobs, retired numbers, or a layout without a version", () => {
  const app = jobs((d, s) => {
    Object.assign(s, { invoiceFormat: "IN-{jobno}-{ver}", creditFormat: "CN-{jobno}", retiredNumbers: ["IN-0034-2"] });
    d.jobs.push(job("a", { ref: "0034" }), job("b", { ref: "0035" }));
    d.invoices.push(numbered("1", "IN-0034-1", { jobIds: ["a", "b"] }), numbered("2", "CN-0034", { kind: "credit", jobId: "a" }), numbered("3", "IN-0035-1", { jobId: "a", kind: "quote" }));
  });
  const [a, b] = app.state.data.jobs;
  assert.equal(app.nextDocNumber("invoice", a), "IN-0034-3");
  assert.equal(app.nextDocNumber("invoice", b), "IN-0035-2");
  assert.equal(app.nextDocNumber("credit", a), "CN-0034-2");
});
test("deleting a draft frees its number, unless it had been sent", () => {
  const app = jobs((d, s) => {
    s.invoiceFormat = "IN-{jobno}-{ver}";
    d.jobs.push(job("a", { ref: "0034" }));
    d.invoices.push(numbered("1", "IN-0034-1", { jobId: "a", status: "draft" }));
  });
  Object.assign(app, { confirm: () => true, go() {}, history: { length: 1 } });
  const d = app.state.data, del = () => app.ACTIONS["doc-delete"]("1");
  del();
  assert.equal(app.nextDocNumber("invoice", d.jobs[0]), "IN-0034-1");
  d.invoices.push(numbered("1", "IN-0034-1", { jobId: "a", status: "draft", sentDate: "2026-06-11" }));
  del();
  assert.equal(app.nextDocNumber("invoice", d.jobs[0]), "IN-0034-2");
});
test("job numbers have no J, and an old J number is the same job", () => {
  const app = jobs((d, s) => { d.jobs.push(job("a", { ref: "J0034" }), job("b", { ref: "0035" }), job("c", { ref: "251120000123" })); s.nextJobNo = 3; });
  assert.equal(app.nextJobRef(), "0036"); // a long number from an old system doesn't move the count
  assert.deepEqual(["J0034", "34", "0034", "13917", "251120000123"].map(app.tidyJobRef), ["0034", "0034", "0034", "13917", "251120000123"]);
  const d = app.normaliseData({ jobs: [job("x", { ref: "J0035" }), job("y", { ref: "0035" })], mileage: [trip("m", "2026-06-10", 5, { jobId: "y", desc: "0035 - Job y" })] });
  assert.deepEqual(plain(d.jobs.map((j) => j.ref)).sort(), ["0036", "J0035"]);
  assert.equal(d.mileage[0].desc, "0036 - Job y");
});
