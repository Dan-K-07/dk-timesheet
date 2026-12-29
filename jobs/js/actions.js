"use strict";

/* =====================================================================
   DK Jobs - everything that happens when you click or type.
   One set of listeners on the page handles every screen.
   ===================================================================== */

/* ---------- Creating things ---------- */
function newJob(clientId) {
  var s = state.data.settings;
  var j = {
    id: uid("j"), ref: nextJobRef(), title: "", clientId: clientId || "", venue: "", po: "",
    status: "Pencilled", terms: "", summary: "", notes: "",
    dates: [newDateEntry(todayIso())],
    items: [], todos: [], created: new Date().toISOString()
  };
  // Start with your first day rate on the price list, if you have one.
  var first = state.data.products.filter(function (p) { return p.active !== false; })[0];
  if (first) j.items.push({ id: uid("i"), desc: first.name, qty: num(first.qty) || 1, price: num(first.price) });
  state.data.jobs.push(j);
  startNewRecord("jobs", j.id);
  goNow("jobs", j.id);
  setTimeout(function () { var el = document.querySelector('[data-bind="job"][data-field="title"]'); if (el) el.focus(); }, 30);
}
// A calendar entry on a job: dates, and times unless it's all day.
function newDateEntry(start, like) {
  var allDay = like ? !!like.allDay : !!state.data.settings.defaultAllDay;
  return { id: uid("d"), start: start, end: start, allDay: allDay,
    startTime: like ? like.startTime || "09:00" : "09:00", endTime: like ? like.endTime || "17:30" : "17:30", label: "" };
}
function newClient() {
  var c = { id: uid("c"), name: "", contact: "", email: "", phone: "", address: "", terms: "", notes: "", supplierRef: "" };
  c.contacts = [];
  state.data.clients.push(c);
  state.pendingClientEdit = true;
  startNewRecord("clients", c.id);
  goNow("clients", c.id);
  setTimeout(function () { var el = document.querySelector('[data-bind="client"][data-field="name"]'); if (el) el.focus(); }, 30);
}
function addProduct(p) {
  state.data.products.push(Object.assign({ id: uid("p"), name: "", desc: "", qty: 1, price: 0, active: true }, p || {}));
}

/* Build a quote or invoice from a job. Invoices take everything not yet
   invoiced (charges, recharge expenses and mileage) and mark it so it
   can't be billed twice. Quotes take all the job's charges. */
function createDocFromJob(jobId, kind) {
  var j = jobById(jobId); if (!j) return;
  if (!byId(state.data.clients, j.clientId)) { toast("Choose a client for this job first."); return; }
  createDoc([j], kind, null);
}
/* One invoice covering every job ticked in a project. Each job's lines
   are listed under its name. */
function createDocFromProject(projectId) {
  var p = projectById(projectId); if (!p) return;
  var jobs = projectJobs(p).filter(function (j) { return jobUninvoiced(j).total > 0 || jobUninvoiced(j).items.length; })
    .sort(function (a, b) { return jobStartDate(a) < jobStartDate(b) ? -1 : 1; });
  if (!jobs.length) { toast("Nothing left to invoice on this project's jobs."); return; }
  createDoc(jobs, "invoice", p);
}
function createDoc(jobs, kind, project) {
  var j = jobs[0], client = byId(state.data.clients, project ? project.clientId : j.clientId);
  if (!client) { toast("Choose a client first."); return; }
  var s = state.data.settings, multi = jobs.length > 1 || !!project;
  var terms = (!multi && num(j.terms)) || num(client.terms) || num(s.paymentTerms) || 30;
  var starts = jobs.map(jobStartDate).filter(Boolean).sort(), ends = jobs.map(jobEndDate).filter(Boolean).sort();
  // Invoices are dated from the job (its last day; a project uses its latest
  // job). Quotes, and jobs with no date, use today.
  var date = kind === "invoice" && ends.length ? ends[ends.length - 1] : todayIso();
  var span = !starts.length ? "" : starts[0] === ends[ends.length - 1] ? fmtDate(starts[0]) : fmtDate(starts[0]) + " → " + fmtDate(ends[ends.length - 1]);
  var d = {
    id: uid("v"), kind: kind, number: nextDocNumber(kind, j), status: "draft",
    jobId: multi ? "" : j.id, clientId: client.id,
    client: { name: client.name, contact: clientContactName(client), address: client.address, email: client.email, supplierRef: client.supplierRef },
    title: project ? project.name : j.title ? jobTitle(j) : "", venue: multi ? "" : j.venue,
    jobDates: multi ? span : (jobDateText(j) === "No date" ? "" : jobDateText(j)),
    po: multi ? "" : j.po, summary: multi ? "" : j.summary, date: date,
    due: addDays(date, kind === "invoice" ? terms : (num(s.quoteValidDays) || 30)),
    termsDays: terms, terms: kind === "invoice" ? s.termsText : "", vatRate: vatOn() ? num(s.vatRate) : 0, items: []
  };
  if (multi) { d.jobIds = jobs.map(function (x) { return x.id; }); if (project) d.projectId = project.id; }
  jobs.forEach(function (job) {
    var pre = multi ? (job.title ? jobTitle(job) : "Job") + (jobStartDate(job) ? " (" + fmtDate(jobStartDate(job)) + ")" : "") + ": " : "";
    if (kind === "quote") {
      (job.items || []).forEach(function (it) { d.items.push({ id: uid("i"), desc: pre + it.desc, qty: num(it.qty), price: num(it.price) }); });
      return;
    }
    var un = jobUninvoiced(job);
    un.items.forEach(function (it) { d.items.push({ id: uid("i"), desc: pre + it.desc, qty: num(it.qty), price: num(it.price), src: { type: "item", id: it.id } }); it.invoiceId = d.id; });
    un.expenses.forEach(function (e) {
      d.items.push({ id: uid("i"), desc: pre + "Expense: " + [e.merchant, e.desc].filter(Boolean).join(" – ") + " (" + fmtDate(e.date) + ")", qty: 1, price: expenseCost(e), src: { type: "expense", id: e.id } });
      e.invoiceId = d.id;
    });
    un.mileage.forEach(function (m) {
      d.items.push({ id: uid("i"), desc: pre + "Mileage: " + [m.from, m.to].filter(Boolean).join(" → ") + (m.trip === "return" ? " (return)" : "") + " " + fmtDate(m.date), qty: tripMiles(m), price: num(m.billRate), src: { type: "mileage", id: m.id } });
      m.invoiceId = d.id;
    });
  });
  if (!d.items.length) d.items.push({ id: uid("i"), desc: d.title || "Services", qty: 1, price: 0 });
  state.data.invoices.push(d);
  save();
  goNow("doc", d.id);
}
// Undo the "already invoiced" marks when an invoice is deleted or voided.
function releaseDocSources(d) {
  if (d.kind !== "invoice") return;
  state.data.jobs.forEach(function (j) { (j.items || []).forEach(function (it) { if (it.invoiceId === d.id) delete it.invoiceId; }); });
  state.data.expenses.forEach(function (e) { if (e.invoiceId === d.id) delete e.invoiceId; });
  state.data.mileage.forEach(function (m) { if (m.invoiceId === d.id) delete m.invoiceId; });
}

/* ---------- Email an invoice ---------- */
async function emailDoc(d) {
  var s = state.data.settings, t = docTotals(d), isInv = d.kind === "invoice";
  if (d.kind === "credit") return emailCredit(d);
  var subject = (isInv ? "Invoice " : "Quote ") + d.number + (d.title ? " – " + d.title : "") + (s.businessName ? " – " + s.businessName : "");
  var body = "Hi" + (d.client.contact ? " " + d.client.contact.split(" ")[0] : "") + ",\n\n" +
    (isInv ? "Please find attached invoice " + d.number : "Please find attached my quote " + d.number) +
    (d.title ? " for " + d.title : "") + (d.jobDates ? " (" + d.jobDates + ")" : "") + ".\n\n" +
    (isInv ? "Amount due: " + money(t.gross) + "\nDue by: " + fmtDate(d.due) + "\n" +
      (s.accountNumber ? "\nBank: " + [s.accountName, s.sortCode, s.accountNumber].filter(Boolean).join(" / ") + "\nReference: " + d.number + "\n" : "")
      : "Total: " + money(t.gross) + "\nValid until: " + fmtDate(d.due) + "\n") +
    "\nThanks,\n" + (s.yourName || s.businessName || "");
  var mailto = "mailto:" + encodeURIComponent(d.client.email || "") + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  // Download first, then open the email a moment later. Doing both at once
  // makes Safari drop the email.
  if (!(await downloadDocPdf(d))) { openMailto(mailto); return; }
  toast("PDF saved to your Downloads — attach " + docFileName(d) + " to the email.");
  setTimeout(function () { openMailto(mailto); }, 500);
}
async function emailCredit(d) {
  var s = state.data.settings, inv = byId(state.data.invoices, d.invoiceId);
  var subject = "Credit note " + d.number + (inv ? " for invoice " + inv.number : "") + (s.businessName ? " \u2013 " + s.businessName : "");
  var body = "Hi" + (d.client.contact ? " " + d.client.contact.split(" ")[0] : "") + ",\n\n" +
    "Please find attached credit note " + d.number + (inv ? " against invoice " + inv.number : "") + (d.title ? " (" + d.title + ")" : "") + ".\n\n" +
    "Credit: " + money(docTotals(d).gross) + "\n" + (d.summary ? "Reason: " + d.summary + "\n" : "") + (d.status === "issued" ? creditSettleText(d) + "\n" : "") +
    "\nThanks,\n" + (s.yourName || s.businessName || "");
  var mailto = "mailto:" + encodeURIComponent(d.client.email || "") + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  if (!(await downloadDocPdf(d))) { openMailto(mailto); return; }
  toast("PDF saved to your Downloads \u2014 attach " + docFileName(d) + " to the email.");
  setTimeout(function () { openMailto(mailto); }, 500);
}
function openMailto(url) { location.href = url; }
function saveBeforePdf() { if (dataChanged()) { save(); render(); } }
function printDoc(d) {
  var old = document.title;
  document.title = (d.kind === "invoice" ? "Invoice " : d.kind === "credit" ? "Credit note " : "Quote ") + d.number + (d.client.name ? " - " + d.client.name : "");
  window.print();
  setTimeout(function () { document.title = old; }, 500);
}

/* ---------- CSV exports ---------- */
function csvCell(v) { var s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function downloadCsv(name, header, rows) {
  var text = [header].concat(rows).map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
  var blob = new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}
/* Jobs export / import use the same layout as the old system's CSV:
   Ref ID, Client, Project Description, Location, Start Date, End Date,
   Status, Revenue - with dates as DD/MM/YYYY. */
var JOB_CSV_HEAD = ["Ref ID", "Client", "Project Description", "Location", "Start Date", "End Date", "Status", "Revenue"];
function exportJobs() {
  var list = state.data.jobs.slice().sort(function (a, b) { return (jobStartDate(a) || "") < (jobStartDate(b) || "") ? -1 : 1; });
  downloadCsv("Jobs_Export_" + todayIso() + ".csv", JOB_CSV_HEAD,
    list.map(function (j) { return [j.ref, (byId(state.data.clients, j.clientId) || {}).name || "", j.title, j.venue, ukDate(jobStartDate(j)), ukDate(jobEndDate(j)), j.status, String(round2(jobNet(j)))]; }));
}
// Reads CSV text into rows of cells (handles quotes, commas and line breaks in cells).
function parseCsv(text) {
  var rows = [], row = [], cell = "", q = false;
  text = String(text || "").replace(/^\uFEFF/, "");
  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = ""; if (row.some(function (c) { return c.trim(); })) rows.push(row); row = [];
    } else cell += ch;
  }
  row.push(cell); if (row.some(function (c) { return c.trim(); })) rows.push(row);
  return rows;
}
function csvDate(v) { v = String(v || "").trim(); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : parseUkDate(v); }
function importJobsFile(file) {
  var reader = new FileReader();
  reader.onload = function () { previewJobImport(String(reader.result || "")); };
  reader.onerror = function () { toast("Couldn't read that file."); };
  reader.readAsText(file);
}
// Works out what the import would do, shows it, and imports on confirm.
function previewJobImport(text) {
  var rows = parseCsv(text);
  if (!rows.length) { toast("That file is empty."); return; }
  var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
  var col = function (names) { for (var i = 0; i < names.length; i++) { var k = head.indexOf(names[i]); if (k !== -1) return k; } return -1; };
  var C = { ref: col(["ref id", "ref", "id"]), client: col(["client", "client name"]), title: col(["project description", "project", "title", "description", "job"]),
    venue: col(["location", "venue"]), start: col(["start date", "start", "date"]), end: col(["end date", "end"]), status: col(["status"]), revenue: col(["revenue", "value", "total", "amount"]) };
  if (C.title === -1 && C.ref === -1) { toast("This doesn't look like a jobs CSV — it needs columns like Ref ID, Client, Project Description."); return; }
  var have = {}; state.data.jobs.forEach(function (j) { if (j.ref) have[tidyJobRef(j.ref).toLowerCase()] = true; });
  var clientsByName = {}; state.data.clients.forEach(function (c) { clientsByName[(c.name || "").trim().toLowerCase()] = c; });
  var get = function (r, k) { return k === -1 ? "" : String(r[k] || "").trim(); };
  var fresh = [], dupes = 0, newClients = {}, badDates = 0, sciRefs = 0;
  rows.slice(1).forEach(function (r) {
    var ref = tidyJobRef(get(r, C.ref)), key = ref.toLowerCase();
    if (key && have[key]) { dupes++; return; }
    if (key) have[key] = true;
    if (/^\d(\.\d+)?e\+\d+$/i.test(ref)) sciRefs++;
    var cname = get(r, C.client);
    if (cname && !clientsByName[cname.toLowerCase()]) newClients[cname.toLowerCase()] = cname;
    var start = csvDate(get(r, C.start)), end = csvDate(get(r, C.end)) || start;
    if (get(r, C.start) && !start) badDates++;
    var st = get(r, C.status).toLowerCase(), status = "Confirmed";
    JOB_STATUSES.forEach(function (s) { if (s.toLowerCase() === st) status = s; });
    if (/^awaiting/.test(st)) status = "Awaiting Payment";
    fresh.push({ ref: ref, client: cname, title: get(r, C.title), venue: get(r, C.venue), start: start, end: end, status: status, revenue: round2(num(get(r, C.revenue).replace(/[£,\s]/g, ""))) });
  });
  var nc = Object.keys(newClients).length;
  var sample = fresh.slice(0, 6).map(function (x) {
    return '<tr><td>' + escapeHtml(x.ref) + '</td><td>' + escapeHtml(titleWithVenue(x.title, x.venue)) + '<div class="lr-sub">' + escapeHtml(x.client) + '</div></td><td class="nowrap">' + (x.start ? fmtDate(x.start) : "—") + '</td><td>' + escapeHtml(x.status) + '</td><td class="num">' + money(x.revenue) + '</td></tr>';
  }).join("");
  if (!fresh.length) { toast(dupes ? "Nothing new — all " + dupes + " jobs in that file are already here." : "No jobs found in that file."); return; }
  showModal({
    icon: "briefcase", title: "Import " + fresh.length + " job" + (fresh.length === 1 ? "" : "s") + "?",
    text: [dupes ? dupes + " already here (skipped)" : "", nc ? nc + " new client" + (nc === 1 ? "" : "s") + " will be added" : ""].filter(Boolean).join(" · ") || "Check they look right, then import.",
    body: '<div class="import-preview"><table class="log-table"><thead><tr><th>Ref</th><th>Job</th><th>Start</th><th>Status</th><th class="num">Revenue</th></tr></thead><tbody>' + sample + '</tbody></table>' +
      (fresh.length > 6 ? '<div class="lr-sub">…and ' + (fresh.length - 6) + ' more</div>' : "") +
      (sciRefs ? '<div class="import-warn">' + sciRefs + ' Ref ID' + (sciRefs === 1 ? " looks" : "s look") + ' like 2.5112E+11 — that happens if the file was saved from Excel. Use the original CSV from your old system if you can.</div>' : "") +
      (badDates ? '<div class="import-warn">' + badDates + ' date' + (badDates === 1 ? "" : "s") + ' couldn\'t be read and will be left blank.</div>' : "") +
      '<label class="check-label import-check"><input type="checkbox" id="importInvoiced" checked> Completed and Awaiting Payment jobs were invoiced in my old system — don\'t list them as needing an invoice</label></div>',
    buttons: [
      { label: "Import " + fresh.length + " job" + (fresh.length === 1 ? "" : "s"), cls: "modal-primary", run: function () { doJobImport(fresh, document.getElementById("importInvoiced").checked); } },
      { label: "Cancel", cls: "modal-neutral" }
    ]
  });
}
/* Expenses import, from the old system's CSV:
   Date, Merchant, Description, Category, Amount, Currency, Billable,
   Invoiced, Job, Notes, Receipt URL. Receipts are copied into your own
   private storage when they can be fetched; otherwise the link is kept. */
function importExpensesFile(file) {
  var reader = new FileReader();
  reader.onload = function () { previewExpenseImport(String(reader.result || "")); };
  reader.onerror = function () { toast("Couldn't read that file."); };
  reader.readAsText(file);
}
function expenseKey(date, amount, merchant, desc) { return [date, round2(num(amount)).toFixed(2), String(merchant || "").trim().toLowerCase(), String(desc || "").trim().toLowerCase()].join("|"); }
function titleCase(s) { return String(s || "").toLowerCase().replace(/(^|[\s\/-])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); }); }
function previewExpenseImport(text) {
  var rows = parseCsv(text);
  if (!rows.length) { toast("That file is empty."); return; }
  var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
  var col = function (names) { for (var i = 0; i < names.length; i++) { var k = head.indexOf(names[i]); if (k !== -1) return k; } return -1; };
  var C = { date: col(["date"]), merchant: col(["merchant", "supplier", "shop"]), desc: col(["description", "what was it for"]), category: col(["category"]),
    amount: col(["amount", "total"]), currency: col(["currency"]), vat: col(["vat"]), billable: col(["billable", "recharged", "recharge"]), invoiced: col(["invoiced"]),
    job: col(["job"]), notes: col(["notes", "note"]), receipt: col(["receipt url", "receipt"]) };
  if (C.date === -1 || C.amount === -1) { toast("This doesn't look like an expenses CSV — it needs at least Date and Amount columns."); return; }
  var get = function (r, k) { return k === -1 ? "" : String(r[k] || "").trim(); };
  var yes = function (v) { return /^(yes|y|true|1)$/i.test(v); };
  var have = {}; state.data.expenses.forEach(function (e) { have[expenseKey(e.date, e.amount, e.merchant, (e.desc || "") + "|" + (e.notes || ""))] = true; });
  var cats = state.data.settings.expenseCategories, newCats = {};
  var findCat = function (c) { for (var i = 0; i < cats.length; i++) if (cats[i].name.toLowerCase() === c.toLowerCase()) return cats[i].name; return null; };
  var findJob = function (t) { t = t.toLowerCase(); return state.data.jobs.filter(function (j) { return t && (tidyJobRef(j.ref).toLowerCase() === tidyJobRef(t).toLowerCase() || (j.title || "").toLowerCase() === t); })[0]; };
  var fresh = [], dupes = 0, bad = 0, foreign = 0, receipts = 0;
  rows.slice(1).forEach(function (r) {
    var date = csvDate(get(r, C.date)), amount = round2(num(get(r, C.amount).replace(/[£,\s]/g, "")));
    if (!date || !amount) { bad++; return; }
    var desc = get(r, C.desc), notes = get(r, C.notes);
    var key = expenseKey(date, amount, get(r, C.merchant), desc + "|" + notes);
    if (have[key]) { dupes++; return; }
    have[key] = true;
    var rawCat = get(r, C.category), cat = rawCat ? findCat(rawCat) || titleCase(rawCat) : "Other";
    if (!findCat(cat)) newCats[cat.toLowerCase()] = cat;
    if (get(r, C.currency) && !/^gbp$/i.test(get(r, C.currency))) foreign++;
    var job = findJob(get(r, C.job)), url = get(r, C.receipt);
    if (/^https?:\/\//i.test(url)) receipts++; else url = "";
    fresh.push({ date: date, merchant: get(r, C.merchant), desc: desc, notes: notes, category: cat, amount: amount, vat: round2(num(get(r, C.vat))),
      billable: yes(get(r, C.billable)), invoiced: yes(get(r, C.invoiced)), jobId: job ? job.id : "", jobText: get(r, C.job), receiptUrl: url });
  });
  if (!fresh.length) { toast(dupes ? "Nothing new — all " + dupes + " expenses in that file are already here." : "No expenses found in that file."); return; }
  var nc = Object.keys(newCats).map(function (k) { return newCats[k]; });
  var total = round2(fresh.reduce(function (s, x) { return s + x.amount; }, 0));
  var sample = fresh.slice(0, 6).map(function (x) {
    return '<tr><td class="nowrap">' + fmtDate(x.date) + '</td><td>' + escapeHtml(x.merchant || "—") + '<div class="lr-sub">' + escapeHtml([x.desc, x.notes].filter(Boolean).join(" — ")) + '</div></td><td>' + escapeHtml(x.category) + '</td><td class="num">' + money(x.amount) + '</td><td class="center">' + (x.receiptUrl ? "🧾" : "—") + '</td></tr>';
  }).join("");
  var online = !!state.user;
  showModal({
    icon: "receipt", title: "Import " + fresh.length + " expense" + (fresh.length === 1 ? "" : "s") + "?",
    text: [money(total) + " in total", dupes ? dupes + " already here (skipped)" : "", bad ? bad + " row" + (bad === 1 ? "" : "s") + " without a date or amount (skipped)" : ""].filter(Boolean).join(" · "),
    body: '<div class="import-preview"><table class="log-table"><thead><tr><th>Date</th><th>Supplier</th><th>Category</th><th class="num">Amount</th><th class="center">Receipt</th></tr></thead><tbody>' + sample + '</tbody></table>' +
      (fresh.length > 6 ? '<div class="lr-sub">…and ' + (fresh.length - 6) + ' more</div>' : "") +
      (nc.length ? '<div class="import-note">New categor' + (nc.length === 1 ? "y" : "ies") + ' to add: <b>' + escapeHtml(nc.join(", ")) + '</b> (reported as "Other allowable expenses" — change it in Settings if needed).</div>' : "") +
      (foreign ? '<div class="import-warn">' + foreign + ' expense' + (foreign === 1 ? " isn't" : "s aren't") + ' in GBP — the amounts are imported as they are, so check them.</div>' : "") +
      (receipts ? '<label class="check-label import-check"><input type="checkbox" id="importReceipts"' + (online ? " checked" : " disabled") + '> Copy the ' + receipts + ' receipt' + (receipts === 1 ? "" : "s") + ' into DK Jobs (private storage)' +
        (online ? "" : " — needs a connection; the links are kept for now") + '</label>' : "") + '</div>',
    buttons: [
      { label: "Import " + fresh.length + " expense" + (fresh.length === 1 ? "" : "s"), cls: "modal-primary", run: function () {
        var copy = !!(document.getElementById("importReceipts") && document.getElementById("importReceipts").checked);
        doExpenseImport(fresh, nc, copy);
      } },
      { label: "Cancel", cls: "modal-neutral" }
    ]
  });
}
function doExpenseImport(list, newCats, copyReceipts) {
  newCats.forEach(function (c) { state.data.settings.expenseCategories.push({ name: c, hmrc: "other" }); });
  var added = list.map(function (x) {
    var e = { id: uid("e"), created: new Date().toISOString(), imported: true, date: x.date, merchant: x.merchant, desc: x.desc, notes: x.notes, category: x.category,
      amount: x.amount, vat: x.vat, jobId: x.jobId, billable: x.billable, receiptPath: "", receiptUrl: x.receiptUrl };
    if (x.billable && x.invoiced) e.invoiceId = "old-system";
    state.data.expenses.push(e);
    return e;
  });
  save(); render();
  toast("Imported " + added.length + " expense" + (added.length === 1 ? "" : "s") + ".");
  if (copyReceipts) copyImportedReceipts(added.filter(function (e) { return e.receiptUrl; }));
}
// Downloads each old receipt and stores it in your private receipts bucket.
async function copyImportedReceipts(list) {
  var done = 0, failed = 0;
  for (var i = 0; i < list.length; i++) {
    var e = list[i];
    toast("Copying receipts… " + (i + 1) + " of " + list.length);
    try {
      var res = await fetch(await receiptLink(e));
      if (!res.ok) throw new Error("HTTP " + res.status);
      var blob = await res.blob();
      var name = decodeURIComponent(e.receiptUrl.split("?")[0].split("/").pop() || "receipt");
      var path = await uploadReceipt(new File([blob], name, { type: blob.type || "application/pdf" }), e.id);
      // Saved straight away, unless you're part-way through other edits
      // (then it's saved with them when you press Save).
      var clean = !hasChanges(), live = byId(state.data.expenses, e.id);
      if (live) { live.receiptPath = path; delete live.receiptUrl; if (clean) save(); }
      done++;
    } catch (err) { failed++; }
  }
  render();
  toast(done + " receipt" + (done === 1 ? "" : "s") + " copied" + (failed ? " · " + failed + " couldn't be copied — their original links are kept" : "") + ".");
}
function doJobImport(list, alreadyInvoiced) {
  var byName = {}; state.data.clients.forEach(function (c) { byName[(c.name || "").trim().toLowerCase()] = c; });
  list.forEach(function (x) {
    var c = null;
    if (x.client) {
      c = byName[x.client.toLowerCase()];
      if (!c) {
        c = { id: uid("c"), name: x.client, contact: "", contacts: [], email: "", phone: "", address: "", terms: "", notes: "", supplierRef: "" };
        state.data.clients.push(c); byName[x.client.toLowerCase()] = c;
      }
    }
    var j = { id: uid("j"), ref: x.ref || nextJobRef(), title: x.title, clientId: c ? c.id : "", venue: x.venue, po: "", status: x.status,
      terms: "", summary: "", notes: "Imported from old system", items: [], todos: [], created: new Date().toISOString(), imported: true,
      dates: x.start ? [{ id: uid("d"), start: x.start, end: x.end || x.start, allDay: true, startTime: "", endTime: "", label: "" }] : [] };
    if (x.revenue) {
      var it = { id: uid("i"), desc: x.title || "Services", qty: 1, price: x.revenue };
      if (alreadyInvoiced && (x.status === "Completed" || x.status === "Awaiting Payment")) it.invoiceId = "old-system";
      j.items.push(it);
    }
    state.data.jobs.push(j);
  });
  save(); state.jobFilter = "all"; render();
  toast("Imported " + list.length + " job" + (list.length === 1 ? "" : "s") + ".");
}
function exportExpenses(y, r) {
  var list = state.data.expenses.filter(function (e) { return r ? inRange(e.date, r) : inTaxYear(e.date, y); }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  downloadCsv("expenses-" + taxYearLabel(y).replace("/", "-") + ".csv", ["Date", "Supplier", "Description", "Notes", "Category", "HMRC category", "Amount", "VAT", "Job", "Recharged", "Receipt"],
    list.map(function (e) { var j = jobById(e.jobId); return [e.date, e.merchant, e.desc, e.notes || "", e.category, HMRC_CATEGORIES[categoryHmrc(e.category)], num(e.amount).toFixed(2), num(e.vat).toFixed(2), j ? jobLabel(j) : "", e.billable ? "Yes" : "No", e.receiptPath || e.receiptUrl ? "Yes" : "No"]; }));
}

function exportMileage(y, r) {
  var rows = mileageForYear(y).rows.filter(function (x) { return !r || inRange(x.trip.date, r); });
  downloadCsv("mileage-" + taxYearLabel(y).replace("/", "-") + ".csv", ["Date", "From", "To", "Journey", "Miles", "Claim", "Job", "Note"],
    rows.map(function (x) { var m = x.trip, j = jobById(m.jobId); return [m.date, m.from, m.to, m.trip === "return" ? "Return" : "One way", x.miles, x.value.toFixed(2), j ? jobLabel(j) : "", journeyDesc(m)]; }));
}
function exportIncome(r, y) {
  var list = incomeInRange(r).sort(function (a, b) { return (incomeDate(a) || "") < (incomeDate(b) || "") ? -1 : 1; });
  downloadCsv("income-" + taxYearLabel(y).replace("/", "-") + ".csv", ["Invoice", "Invoice date", "Paid date", "Client", "Job", "Net", "VAT", "Total"],
    list.map(function (i) { var t = docTotals(i), sg = docSign(i); return [i.number, i.date, i.kind === "credit" ? incomeDate(i) || "" : i.paidDate || "", i.client.name, i.kind === "credit" ? "Credit note (" + ((byId(state.data.invoices, i.invoiceId) || {}).number || "") + ")" + (i.title ? " - " + titleWithVenue(i.title, i.venue) : "") : titleWithVenue(i.title, i.venue), (sg * t.net).toFixed(2), (sg * t.vat).toFixed(2), (sg * t.gross).toFixed(2)]; }));
}
function exportSummary(y, q) {
  var rep = buildReport(y, q);
  var rows = [["Period", rep.range.from + " to " + rep.range.to], ["Turnover", rep.turnover.toFixed(2)]];
  Object.keys(HMRC_CATEGORIES).forEach(function (k) { if (k !== "capital" && k !== "disallowable") rows.push([HMRC_CATEGORIES[k], rep.categories[k].toFixed(2)]); });
  rows.push(["Total allowable expenses", rep.allowable.toFixed(2)], ["Net profit", rep.profit.toFixed(2)], ["Mileage included in travel", rep.mileValue.toFixed(2)], ["Business miles", rep.mileMiles], ["Equipment (capital allowances)", rep.categories.capital.toFixed(2)]);
  if (vatOn()) rows.push(["VAT charged", rep.vatCharged.toFixed(2)], ["VAT on expenses", rep.vatReclaim.toFixed(2)]);
  downloadCsv("summary-" + taxYearLabel(y).replace("/", "-") + (q !== "all" ? "-" + q : "") + ".csv", ["Item", "Amount"], rows);
}

/* ---------- Typing into bound fields ---------- */
function findBoundTarget(el) {
  var kind = el.getAttribute("data-bind"), id = el.getAttribute("data-id"), sub = el.getAttribute("data-sub");
  var d = state.data;
  if (kind === "settings") return d.settings;
  if (kind === "job") return jobById(id);
  if (kind === "client") return byId(d.clients, id);
  if (kind === "product") return byId(d.products, id);
  if (kind === "doc") return byId(d.invoices, id);
  if (kind === "project") return projectById(id);
  var parent = kind.indexOf("doc-") === 0 ? byId(d.invoices, id) : kind.indexOf("client-") === 0 ? byId(d.clients, id) : jobById(id);
  if (!parent) return null;
  var listName = { "job-items": "items", "job-dates": "dates", "job-todos": "todos", "doc-items": "items", "client-contacts": "contacts" }[kind];
  return byId(parent[listName] || [], sub);
}
function readBoundValue(el) {
  if (el.type === "checkbox") return el.checked;
  if (el.getAttribute("data-num")) { var v = el.value.trim(); return v === "" ? "" : num(v); }
  return el.value;
}
function onBoundInput(el, final) {
  var target = findBoundTarget(el);
  if (!target) return;
  var f = el.getAttribute("data-field"), before = target[f];
  target[f] = readBoundValue(el);
  // Changing an invoice/quote date moves the due date with it, unless the due
  // date had been set by hand.
  if (f === "date" && el.getAttribute("data-bind") === "doc" && target.date && before) {
    var gap = target.kind === "invoice" ? num(target.termsDays) || num(state.data.settings.paymentTerms) || 30 : num(state.data.settings.quoteValidDays) || 30;
    if (!target.due || target.due === addDays(before, gap)) target.due = addDays(target.date, gap);
  }
  // Moving a start date takes the end date with it (unless it's a longer run that still fits).
  if (f === "start" && el.getAttribute("data-bind") === "job-dates" && (!target.end || target.end < target.start || target.end === before)) {
    target.end = target.start;
    var endEl = document.querySelector('[data-bind="job-dates"][data-sub="' + target.id + '"][data-field="end"]'); if (endEl) endEl.value = target.end;
  }
  if (f === "projectId" && el.getAttribute("data-bind") === "job" && target.projectId) {
    var pj = projectById(target.projectId); if (pj && pj.clientId !== target.clientId) target.clientId = pj.clientId;
  }
  if (f === "clientId" && el.getAttribute("data-bind") === "job" && target.projectId) {
    var pr = projectById(target.projectId); if (!pr || pr.clientId !== target.clientId) delete target.projectId;
  }
  // Editing a line on an invoice that came from a job's charge changes that
  // charge on the job too, so the two always match.
  if (el.getAttribute("data-bind") === "doc-items" && target.src && target.src.type === "item" && /^(desc|qty|price)$/.test(f)) syncJobCharge(target, f, before);
  // The page heading follows the title and venue as you type.
  if (el.getAttribute("data-bind") === "job" && (f === "title" || f === "venue")) {
    var head = document.getElementById("jobHeading"); if (head) head.textContent = jobTitle(target);
  }
  // Keep totals on the job page up to date without redrawing as you type.
  if (el.getAttribute("data-bind") === "job-items") {
    var cell = document.querySelector('[data-line-total="' + target.id + '"]');
    if (cell) cell.textContent = money(lineNet(target));
    var j = jobById(el.getAttribute("data-id")), tot = document.getElementById("jobTotal");
    if (j && tot) tot.textContent = money(jobNet(j));
  }
  updateSaveBar();
  if (final && el.getAttribute("data-rerender")) renderAfterClick();
}
function syncJobCharge(line, f, before) {
  state.data.jobs.forEach(function (j) {
    (j.items || []).forEach(function (it) {
      if (it.id !== line.src.id) return;
      if (f !== "desc") { it[f] = line[f]; return; }
      // A project invoice puts "Job name (date): " in front of each line - keep that off the job.
      var old = String(before || ""), was = String(it.desc || ""), prefix = was && old.slice(-was.length) === was ? old.slice(0, old.length - was.length) : "";
      var now = String(line.desc || "");
      it.desc = prefix && now.indexOf(prefix) === 0 ? now.slice(prefix.length) : now;
    });
  });
}
// One-off catch-up (v2.9.1): invoices edited before line edits were copied
// back to the job. Make each job charge match its invoice line. Runs once per
// account (settings.chargesSyncedV1), only when there are no unsaved changes.
function catchUpJobCharges() {
  var s = state.data.settings;
  if (s.chargesSyncedV1 || hasChanges() || savingPaused()) return;
  var changed = 0;
  state.data.invoices.forEach(function (d) {
    if (d.kind !== "invoice" || d.status === "void") return;
    var multi = !!(d.projectId || (d.jobIds && d.jobIds.length > 1));
    (d.items || []).forEach(function (line) {
      if (!line.src || line.src.type !== "item") return;
      state.data.jobs.forEach(function (j) {
        (j.items || []).forEach(function (it) {
          if (it.id !== line.src.id) return;
          var desc = String(line.desc || "");
          if (multi) {
            // Project invoices put "Job name (date): " in front - take it off again.
            var start = jobStartDate(j), after = (start ? " (" + fmtDate(start) + ")" : "") + ": ";
            var pre = [(j.title || "Job") + after, jobTitle(j) + after].filter(function (p) { return desc.indexOf(p) === 0; })[0];
            desc = pre ? desc.slice(pre.length) : it.desc; // can't tell where the prefix ends: leave the wording
          }
          var diff = it.desc !== desc || num(it.qty) !== num(line.qty) || num(it.price) !== num(line.price);
          if (!diff) return;
          it.desc = desc; it.qty = num(line.qty); it.price = num(line.price); changed++;
        });
      });
    });
  });
  s.chargesSyncedV1 = true;
  save();
  if (changed) { render(); toast(changed + " job charge" + (changed === 1 ? "" : "s") + " updated to match " + (changed === 1 ? "its invoice" : "their invoices") + "."); }
}
// Clicking a button straight after typing fires "change" mid-click. Redrawing
// then would swap the button out and swallow the click, so wait for it.
var pointerDown = false, renderPending = false;
function renderAfterClick() { if (pointerDown) renderPending = true; else render(); }
document.addEventListener("pointerdown", function () { pointerDown = true; }, true);
document.addEventListener("pointerup", function () {
  pointerDown = false;
  if (renderPending) setTimeout(function () { if (renderPending) { renderPending = false; render(); } }, 0);
}, true);

/* ---------- Clicks ---------- */
// The phone's More menu. Slides over the page without redrawing it.
function setNavOpen(open) {
  if (state.navOpen === open) return;
  state.navOpen = open;
  var shell = document.querySelector(".shell"), more = document.getElementById("navOpenBtn");
  if (shell) shell.classList.toggle("nav-open", open);
  if (!more) return;
  more.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) { var on = document.querySelector(".sidebar .nav-link.active"); if (on) on.focus({ preventScroll: true }); } else more.focus({ preventScroll: true });
}
var ACTIONS = {
  "logout": function () {
    guardLeave(function () {
      var msg = "Log out? Your data is taken off this browser and comes back when you log in again.";
      if (hasUnsynced()) msg += "\n\nSome changes haven't synced yet. They'll be sent first. If that doesn't work, they're kept in this browser and sent the next time you log in here.";
      if (confirm(msg)) logout();
    });
  },
  "theme": toggleTheme,
  "nav-open": function () { setNavOpen(true); },
  "nav-close": function () { setNavOpen(false); },
  "tools-toggle": function (id, el) { el.setAttribute("aria-expanded", document.getElementById("tools").classList.toggle("open") ? "true" : "false"); },
  "new-job": function (id) {
    guardLeave(function () {
      var clientId = state.route.tab === "clients" && id && byId(state.data.clients, id) ? id : "";
      newJob(clientId);
    });
  },
  "new-client": function () { guardLeave(newClient); },
  // Add Expense popup, from anywhere (on a job page they're linked to that job).
  "new-expense": function (id) { openExpense(null, { jobId: id || (state.route.tab === "jobs" ? state.route.id : "") }); },
  // Log Journey popup, from anywhere (on a job page it's linked to that job).
  "new-mileage": function (id) { openJourney(null, id || (state.route.tab === "jobs" ? state.route.id : "")); },
  "save": function () { saveAll().then(function (ok) { if (ok) render(); }); },
  "discard": function () {
    showModal({
      icon: "warn", title: "Discard changes?", text: "Everything you've changed since you last saved will be put back.",
      buttons: [
        { label: "Discard Changes", cls: "modal-danger", run: function () {
          var gone = state.newRecord;
          discardChanges();
          if (gone) goNow(gone.tab); else render();
          toast("Changes discarded.");
        } },
        { label: "Cancel - Keep Editing", cls: "modal-neutral" }
      ]
    });
  },
  "open-job": function (id) { go("jobs", id); },
  "open-client": function (id) { go("clients", id); },
  "open-doc": function (id) { go("doc", id); },
  "home-search-all": function () { state.jobSearch = state.homeSearch; state.jobFilter = "all"; go("jobs"); },
  "job-filter": function (id) { state.jobFilter = id; render(); },
  "inv-filter": function (id) { state.invFilter = id; render(); },
  "report-q": function (id) { state.reportQuarter = id; render(); },
  "export-jobs": exportJobs,
  "import-jobs": function () { document.getElementById("jobsImportFile").click(); },

  /* Job page */
  "job-date-add": function (id) {
    var j = jobById(id); var last = (j.dates || [])[j.dates.length - 1];
    j.dates.push(newDateEntry(last ? addDays(last.end || last.start || todayIso(), 1) : todayIso(), last));
    render();
  },
  // "Make All Day your default for new jobs?"
  "allday-default": function (id) { var s = state.data.settings; s.defaultAllDay = id === "yes"; s.allDayAsked = true; render(); toast(id === "yes" ? "New jobs will start as All Day — saved when you press Save." : "OK, new jobs keep times."); },

  /* Client page */
  "client-edit": function () { state.clientEditing = !state.clientEditing; render(); },
  "contact-add": function (id) {
    var c = byId(state.data.clients, id); c.contacts = c.contacts || [];
    c.contacts.push({ id: uid("k"), name: "", role: "", email: "", phone: "" }); render();
    var inputs = document.querySelectorAll('[data-bind="client-contacts"][data-field="name"]'); if (inputs.length) inputs[inputs.length - 1].focus();
  },
  "contact-del": function (id, el) { var c = byId(state.data.clients, id); c.contacts = c.contacts.filter(function (k) { return k.id !== el.getAttribute("data-sub"); }); render(); },
  // Statement of account on the client page
  "stmt-pdf": function (id) { var c = byId(state.data.clients, id); if (c) downloadStatementPdf(c, state.stmtRange[id] || {}); },
  "stmt-unpaid": function (id) { var c = byId(state.data.clients, id); if (c) { saveBeforePdf(); downloadUnpaidInvoices(c); } },
  "stmt-pdf-all": function (id) { var c = byId(state.data.clients, id); if (c) downloadStatementPdf(c, {}); },
  "stmt-clear": function (id) { delete state.stmtRange[id]; render(); },
  "hist-sort": function (id) { var h = state.histSort; h.dir = h.key === id ? -h.dir : (id === "job" || id === "ref" ? 1 : -1); h.key = id; render(); },

  /* Projects (on the client page) */
  "project-new": function () { state.projectNaming = true; render(); var el = document.getElementById("projectName"); if (el) el.focus(); },
  "project-cancel": function () { state.projectNaming = false; render(); },
  "project-create": function (id) {
    var el = document.getElementById("projectName"), name = el ? el.value.trim() : "";
    if (!name) { toast("Give the project a name."); if (el) el.focus(); return; }
    var p = { id: uid("p"), clientId: id, name: name, created: new Date().toISOString() };
    state.data.projects.push(p);
    state.projectNaming = false; state.projectOpen[p.id] = true; render();
    toast("Project added — tick its jobs, then press Save.");
  },
  "project-toggle": function (id) { state.projectOpen[id] = !state.projectOpen[id]; render(); },
  "project-delete": function (id) {
    var p = projectById(id);
    showModal({ icon: "warn", title: "Delete " + (p.name || "this project") + "?", text: "Its jobs and invoices are kept — they just won't be grouped any more.",
      buttons: [
        { label: "Delete Project", cls: "modal-danger", run: function () {
          state.data.jobs.forEach(function (j) { if (j.projectId === id) delete j.projectId; });
          state.data.projects = state.data.projects.filter(function (x) { return x.id !== id; }); render();
        } },
        { label: "Cancel", cls: "modal-neutral" }
      ] });
  },
  "project-invoice": function (id) { createDocFromProject(id); },
  "open-project-client": function (id) { var p = projectById(id); if (p) go("clients", p.clientId); },
  "job-date-del": function (id, el) { var j = jobById(id); j.dates = j.dates.filter(function (d) { return d.id !== el.getAttribute("data-sub"); }); render(); },
  "job-item-add": function (id) {
    var j = jobById(id); j.items.push({ id: uid("i"), desc: "", qty: 1, price: 0 }); render();
    var inputs = document.querySelectorAll('[data-bind="job-items"][data-field="desc"]'); if (inputs.length) inputs[inputs.length - 1].focus();
  },
  "job-item-del": function (id, el) { var j = jobById(id); j.items = j.items.filter(function (i) { return i.id !== el.getAttribute("data-sub"); }); render(); },
  "job-todo-add": function (id) {
    var j = jobById(id); j.todos = j.todos || []; j.todos.push({ id: uid("t"), text: "", done: false }); render();
    var inputs = document.querySelectorAll('[data-bind="job-todos"][data-field="text"]'); if (inputs.length) inputs[inputs.length - 1].focus();
  },
  "job-todo-del": function (id, el) { var j = jobById(id); j.todos = j.todos.filter(function (t) { return t.id !== el.getAttribute("data-sub"); }); render(); },
  "job-invoice": function (id) { createDocFromJob(id, "invoice"); },
  "job-quote": function (id) { createDocFromJob(id, "quote"); },
  "job-duplicate": function (id) {
    var j = jobById(id);
    var copy = JSON.parse(JSON.stringify(j));
    copy.id = uid("j"); copy.ref = nextJobRef(); copy.title = (j.title || "") + " (copy)"; copy.status = "Potential"; copy.po = "";
    copy.created = new Date().toISOString();
    copy.dates.forEach(function (d) { d.id = uid("d"); });
    copy.items.forEach(function (i) { i.id = uid("i"); delete i.invoiceId; });
    (copy.todos || []).forEach(function (t) { t.id = uid("t"); t.done = false; });
    state.data.jobs.push(copy); save(); go("jobs", copy.id); toast("Job copied — set the new dates.");
  },
  "job-delete": function (id) {
    var j = jobById(id);
    var docs = invoicesForJob(id).filter(function (d) { return d.status !== "draft" && d.status !== "void"; });
    if (docs.length) { alert("This job has issued quotes or invoices (" + docs.map(function (d) { return d.number; }).join(", ") + "). Set its status to Cancelled instead, so your records stay complete."); return; }
    if (!confirm("Delete “" + (j.title ? jobTitle(j) : "this job") + "”? Linked expenses and mileage are kept but unlinked.")) return;
    state.data.invoices = state.data.invoices.filter(function (d) {
      if (d.jobId === id) { releaseDocSources(d); return false; }
      if (d.jobIds) d.jobIds = d.jobIds.filter(function (x) { return x !== id; });
      return true;
    });
    state.data.expenses.forEach(function (e) { if (e.jobId === id) e.jobId = ""; });
    state.data.mileage.forEach(function (m) { if (m.jobId === id) m.jobId = ""; });
    state.data.jobs = state.data.jobs.filter(function (x) { return x.id !== id; });
    save(); go("jobs");
  },

  "job-new-client": function (id) {
    var g = function (k) { return document.getElementById(k).value.trim(); };
    showModal({
      icon: "users", title: "New client", text: "Added to this job. It's kept when you save the job.",
      body: '<div class="modal-form">' +
        field("Company / client name", '<input class="field-input" id="ncName">') +
        field("Contact name", '<input class="field-input" id="ncContact">') +
        field("Email (invoices go here)", '<input type="email" class="field-input" id="ncEmail" name="email" autocomplete="email" spellcheck="false">') +
        field("Phone", '<input type="tel" class="field-input" id="ncPhone" name="phone" autocomplete="tel">') + '</div>',
      focus: "#ncName",
      buttons: [
        { label: "Add client", cls: "modal-primary", run: function () {
          if (!g("ncName")) { toast("Add the client's name."); document.getElementById("ncName").focus(); return false; }
          var c = { id: uid("c"), name: g("ncName"), contact: g("ncContact"), email: g("ncEmail"), phone: g("ncPhone"), address: "", terms: "", notes: "", supplierRef: "" };
          c.contacts = g("ncContact") ? [{ id: uid("k"), name: g("ncContact"), role: "", email: g("ncEmail"), phone: g("ncPhone") }] : [];
          state.data.clients.push(c);
          var j = jobById(id); if (j) j.clientId = c.id;
          render();
        } },
        { label: "Cancel", cls: "modal-neutral" }
      ]
    });
  },

  /* Clients */
  "client-delete": function (id) {
    var c = byId(state.data.clients, id);
    if (state.data.jobs.some(function (j) { return j.clientId === id; })) { alert("This client has jobs. Delete or move those jobs first."); return; }
    if (!confirm("Delete " + (c.name || "this client") + "?")) return;
    state.data.clients = state.data.clients.filter(function (x) { return x.id !== id; }); save(); go("clients");
  },

  /* Price list */
  "product-add": function () { addProduct(); render(); var inputs = document.querySelectorAll('[data-bind="product"][data-field="name"]'); if (inputs.length) inputs[inputs.length - 1].focus(); },
  "product-delete": function (id) { state.data.products = state.data.products.filter(function (p) { return p.id !== id; }); render(); },
  "products-starter": function () {
    [{ name: "Day rate", desc: "Up to 10 hours", price: 0 }, { name: "Half day", desc: "Up to 5 hours", price: 0 },
     { name: "Overtime (per hour)", desc: "", price: 0 }, { name: "Travel day", desc: "", price: 0 }, { name: "Per diem", desc: "Meals while away", price: 0 }]
      .forEach(addProduct);
    render(); toast("Added — fill in your prices, then press Save.");
  },

  /* Quotes & invoices */
  // The PDF matches what's on screen, so any unsaved edits are saved first.
  "doc-pdf": async function (id) { saveBeforePdf(); if (await downloadDocPdf(byId(state.data.invoices, id))) toast("PDF saved to your Downloads."); },
  "doc-print": function (id) { saveBeforePdf(); printDocPdf(byId(state.data.invoices, id)); },
  "doc-email": function (id) { saveBeforePdf(); emailDoc(byId(state.data.invoices, id)); },
  "doc-sent": function (id) { var d = byId(state.data.invoices, id); d.status = "sent"; d.sentDate = todayIso(); docJobs(d).forEach(refreshJobStatus); save(); render(); },
  "doc-paid": function (id) {
    var d = byId(state.data.invoices, id);
    showModal({
      icon: "pound", title: "Mark " + d.number + " as paid", text: "When was the money paid in?",
      body: '<div class="modal-form">' + field("Date paid (DD/MM/YYYY)", '<input class="field-input" id="paidDate" inputmode="numeric" autocomplete="off" placeholder="DD/MM/YYYY" value="' + ukDate(todayIso()) + '">') + '</div>',
      focus: "#paidDate",
      buttons: [
        { label: "Mark as paid", cls: "modal-primary", run: function () {
          var iso = parseUkDate(document.getElementById("paidDate").value);
          if (!iso) { toast("Enter the date as DD/MM/YYYY, e.g. " + ukDate(todayIso()) + "."); document.getElementById("paidDate").focus(); return false; }
          // Record what was actually paid: the total less any credit taken off it.
          var due = invoiceOwed(d);
          d.status = "paid"; d.paidDate = iso; d.paidAmount = due; docJobs(d).forEach(refreshJobStatus); save(); render(); toast("Marked as paid on " + fmtDate(iso) + (due !== docTotals(d).gross ? " (" + money(due) + " after credit)" : "") + ".");
        } },
        { label: "Cancel", cls: "modal-neutral" }
      ]
    });
  },
  "doc-unpaid": function (id) { var d = byId(state.data.invoices, id); d.status = "sent"; delete d.paidDate; delete d.paidAmount; docJobs(d).forEach(refreshJobStatus); save(); render(); },
  // Credit note: a draft copy of the invoice's lines, trimmed to what's being credited.
  "doc-credit": function (id) {
    var inv = byId(state.data.invoices, id);
    if (!inv || creditableLeft(inv) <= 0) { toast("This invoice has already been credited in full."); return; }
    var c = {
      id: uid("v"), kind: "credit", number: nextDocNumber("credit", docJobs(inv)[0]), status: "draft", invoiceId: inv.id,
      clientId: inv.clientId, client: JSON.parse(JSON.stringify(inv.client || {})),
      title: inv.title || "", venue: inv.venue || "", jobDates: inv.jobDates || "", jobId: inv.jobId || "",
      date: todayIso(), summary: "", terms: "", vatRate: num(inv.vatRate), settle: "balance",
      items: (inv.items || []).map(function (it) { return { id: uid("i"), desc: it.desc, qty: num(it.qty), price: num(it.price) }; })
    };
    state.data.invoices.push(c); save(); go("doc", c.id);
  },
  "credit-issue": function (id) {
    var c = byId(state.data.invoices, id), inv = byId(state.data.invoices, c.invoiceId), t = docTotals(c);
    if (!inv) { toast("The invoice this credits can't be found."); return; }
    if (t.gross <= 0) { toast("Add what you're crediting first - the total is " + money(t.gross) + "."); return; }
    var left = creditableLeft(inv, c);
    if (t.gross > left + 0.005) { toast("That's more than can be credited on " + inv.number + " (" + money(left) + " left)."); return; }
    var paid = inv.status === "paid";
    showModal({
      icon: "pound", title: "Issue " + c.number + " for " + money(t.gross), text: "What happens to the money?",
      body: '<div class="modal-form credit-settle">' +
        '<label class="settle-opt"><input type="radio" name="settle" value="balance" checked> <span><b>Take it off their balance</b><span class="lr-sub">' +
          (paid ? "They're left in credit, to use against a future invoice." : "They only need to pay " + money(Math.max(0, invoiceOwed(inv) - t.gross)) + " on " + escapeHtml(inv.number) + ".") + '</span></span></label>' +
        '<label class="settle-opt' + (paid ? "" : " disabled") + '"><input type="radio" name="settle" value="refund"' + (paid ? "" : " disabled") + '> <span><b>Refund it to them</b><span class="lr-sub">' +
          (paid ? "You pay the money back." : "Only for invoices that have been paid.") + '</span></span></label>' +
        '<div class="field" id="refundWrap" hidden><label for="refundDate">Date refunded (DD/MM/YYYY) \u2014 leave blank if not refunded yet</label><input class="field-input" id="refundDate" inputmode="numeric" autocomplete="off" placeholder="DD/MM/YYYY"></div>' +
      '</div>',
      buttons: [
        { label: "Issue credit note", cls: "modal-primary", run: function () {
          var how = (document.querySelector('input[name="settle"]:checked') || {}).value || "balance", when = "";
          if (how === "refund") {
            var txt = document.getElementById("refundDate").value.trim();
            if (txt) { when = parseUkDate(txt); if (!when) { toast("Enter the date as DD/MM/YYYY, e.g. " + ukDate(todayIso()) + "."); return false; } }
          }
          c.status = "issued"; c.settle = how; c.issuedDate = todayIso();
          if (how === "refund" && when) c.refundDate = when; else delete c.refundDate;
          docJobs(inv).forEach(refreshJobStatus);
          save(); render();
          toast(c.number + " issued" + (how === "refund" ? (when ? " - refunded " + fmtDate(when) : " - mark it refunded once you've paid it back") : " - taken off " + inv.number) + ".");
        } },
        { label: "Cancel", cls: "modal-neutral" }
      ]
    });
    document.querySelectorAll('input[name="settle"]').forEach(function (r) {
      r.addEventListener("change", function () { document.getElementById("refundWrap").hidden = r.value !== "refund" || !r.checked; });
    });
  },
  "credit-refunded": function (id) {
    var c = byId(state.data.invoices, id);
    showModal({
      icon: "pound", title: "Mark " + c.number + " as refunded", text: "When did you pay the " + money(docTotals(c).gross) + " back?",
      body: '<div class="modal-form">' + field("Date refunded (DD/MM/YYYY)", '<input class="field-input" id="refundDate2" inputmode="numeric" autocomplete="off" placeholder="DD/MM/YYYY" value="' + ukDate(todayIso()) + '">') + '</div>',
      focus: "#refundDate2",
      buttons: [
        { label: "Mark as refunded", cls: "modal-primary", run: function () {
          var iso = parseUkDate(document.getElementById("refundDate2").value);
          if (!iso) { toast("Enter the date as DD/MM/YYYY, e.g. " + ukDate(todayIso()) + "."); return false; }
          c.refundDate = iso; save(); render(); toast("Refunded on " + fmtDate(iso) + ".");
        } },
        { label: "Cancel", cls: "modal-neutral" }
      ]
    });
  },
  "doc-accept": function (id) {
    var d = byId(state.data.invoices, id); d.status = "accepted";
    var js = docJobs(d); js.forEach(function (j) { if (j.status === "Potential" || j.status === "Pencilled") j.status = "Confirmed"; });
    save(); render(); toast("Quote accepted" + (js.length ? " — job marked Confirmed." : "."));
  },
  "doc-decline": function (id) { var d = byId(state.data.invoices, id); d.status = "declined"; save(); render(); },
  "doc-convert": function (id) {
    var q = byId(state.data.invoices, id);
    if (q.jobId && jobById(q.jobId)) { if (q.status === "draft" || q.status === "sent") q.status = "accepted"; createDocFromJob(q.jobId, "invoice"); return; }
    var s = state.data.settings, date = todayIso();
    var d = JSON.parse(JSON.stringify(q));
    d.id = uid("v"); d.kind = "invoice"; d.number = nextDocNumber("invoice", docJobs(q)[0]); d.status = "draft"; d.date = date;
    d.due = addDays(date, num(d.termsDays) || num(s.paymentTerms) || 30);
    d.items.forEach(function (i) { i.id = uid("i"); delete i.src; });
    if (!d.terms) d.terms = s.termsText;
    q.status = "accepted";
    state.data.invoices.push(d); save(); go("doc", d.id);
  },
  "doc-redraft": function (id) {
    var d = byId(state.data.invoices, id);
    if (!confirm("Edit " + d.number + " again? If you've already sent it, send the client the updated copy.")) return;
    d.status = "draft"; save(); render();
  },
  "doc-void": function (id) {
    var d = byId(state.data.invoices, id);
    var credits = d.kind === "invoice" ? state.data.invoices.filter(function (c) { return c.kind === "credit" && c.invoiceId === d.id && c.status !== "void"; }) : [];
    if (!confirm(d.kind === "credit" ? "Void credit note " + d.number + "? It stays on record but no longer counts."
      : "Void " + d.number + "? It stays on record but no longer counts, and its charges become available to invoice again." + (credits.length ? " Its credit note" + (credits.length === 1 ? " " : "s ") + credits.map(function (c) { return c.number; }).join(", ") + (credits.length === 1 ? " is" : " are") + " voided too." : ""))) return;
    d.status = "void"; releaseDocSources(d);
    credits.forEach(function (c) { c.status = "void"; });
    if (d.kind === "credit") { var ci = byId(state.data.invoices, d.invoiceId); if (ci) docJobs(ci).forEach(refreshJobStatus); }
    docJobs(d).forEach(function (j) { if (j.status === "Awaiting Payment") j.status = "Confirmed"; });
    save(); render();
  },
  "doc-delete": function (id) {
    var d = byId(state.data.invoices, id);
    if (!confirm("Delete draft " + d.number + "?")) return;
    releaseDocSources(d);
    state.data.invoices = state.data.invoices.filter(function (x) { return x.id !== id; });
    var s = state.data.settings, key = docNumberKey(d.kind), format = docNumberFormat(d.kind), last = num(s[key]) - 1;
    // Already sent once ("Edit again", then deleted): the client has that number, so it's never used again.
    if (d.sentDate) s.retiredNumbers = (s.retiredNumbers || []).concat(d.number);
    // Otherwise give a running number back if it was the last one issued.
    else if (/\{no\}/i.test(format) && d.number === fillDocNumber(format, (docJobs(d)[0] || {}).ref || "0000", "", last)) s[key] = last;
    save(); history.length > 1 ? history.back() : go("invoices");
  },
  "doc-terms-template": function (id) {
    var d = byId(state.data.invoices, id);
    d.terms = state.data.settings.termsText || ""; render();
  },
  "doc-item-add": function (id) { var d = byId(state.data.invoices, id); d.items.push({ id: uid("i"), desc: "", qty: 1, price: 0 }); render(); },
  "doc-item-del": function (id, el) {
    var d = byId(state.data.invoices, id), sub = el.getAttribute("data-sub");
    var it = byId(d.items, sub);
    if (it && it.src) {
      // Free up the job charge / expense / mileage it came from.
      var list = it.src.type === "expense" ? state.data.expenses : it.src.type === "mileage" ? state.data.mileage : [];
      if (it.src.type === "item") state.data.jobs.forEach(function (j) { (j.items || []).forEach(function (x) { if (x.id === it.src.id) delete x.invoiceId; }); });
      list.forEach(function (x) { if (x.id === it.src.id) delete x.invoiceId; });
    }
    d.items = d.items.filter(function (i) { return i.id !== sub; }); render();
  },

  /* Expenses */
  "exp-edit": function (id) { openExpense(byId(state.data.expenses, id)); },
  "exp-cat": function (id) { state.expCat = id || ""; render(); },
  "exp-year": function (id) { var y = parseInt(id, 10); state.expOpen = state.expOpen || {}; state.expOpen[y] = !(state.expOpen[y] !== undefined ? state.expOpen[y] : y === currentTaxYear()); render(); },
  "subs-toggle": function () { state.subsOpen = !state.subsOpen; render(); },
  "sub-add": function () { openSubscription(null); },
  "sub-edit": function (id) { openSubscription(byId(state.data.subscriptions || [], id)); },
  "sub-end": function (id) {
    var x = byId(state.data.subscriptions || [], id);
    showModal({ icon: "warn", title: "End " + x.name + "?", text: "No more payments will be logged after today. Ones already logged are kept.",
      buttons: [{ label: "End Subscription", cls: "modal-danger", run: function () { x.end = todayIso(); save(); render(); } }, { label: "Cancel", cls: "modal-neutral" }] });
  },
  "sub-del": function (id) { state.data.subscriptions = (state.data.subscriptions || []).filter(function (x) { return x.id !== id; }); save(); render(); },
  "export-receipts": function (id) {
    var y = parseInt(id, 10) || currentTaxYear(), q = (state.expSearch || "").toLowerCase(), cat = state.expCat || "";
    var list = state.data.expenses.filter(function (e) { return inTaxYear(e.date, y) && (!cat || e.category === cat) && (!q || [e.merchant, e.desc, e.notes].join(" ").toLowerCase().indexOf(q) !== -1); });
    exportReceiptsZip(list, "Receipts-" + taxYearLabel(y).replace("/", "-") + ".zip");
  },
  "exp-receipt": function (id) { viewReceipt(byId(state.data.expenses, id)); },
  "import-expenses": function () { document.getElementById("expImportFile").click(); },
  "export-expenses": function (id) { exportExpenses(parseInt(id, 10) || currentTaxYear()); },

  /* Mileage */
  "mile-edit": function (id) { openJourney(byId(state.data.mileage, id)); },
  "mile-year": function (id) { var y = parseInt(id, 10); state.mileOpen = state.mileOpen || {}; state.mileOpen[y] = !(state.mileOpen[y] !== undefined ? state.mileOpen[y] : y === currentTaxYear()); render(); },
  // Put a journey on its job's charges at your per-mile rate (saved with the job).
  "mile-add-item": function (id) {
    var m = byId(state.data.mileage, id), j = m && jobById(m.jobId); if (!j) return;
    var rate = mileageChargeRate(m.date), it = { id: uid("i"), desc: journeyItemDesc(m, rate), qty: tripMiles(m), price: rate };
    j.items.push(it); m.itemId = it.id; render();
    toast("Added to this job's charges — press Save to keep it.");
  },
  "export-mileage": function (id) { exportMileage(parseInt(id, 10) || currentTaxYear()); },

  /* Reports */
  "export-summary": function () { exportSummary(state.reportYear || currentTaxYear(), state.reportQuarter || "all"); },
  "export-income": function () { var y = state.reportYear || currentTaxYear(); exportIncome(periodRange(y, state.reportQuarter), y); },
  "export-expenses-report": function () { var y = state.reportYear || currentTaxYear(); exportExpenses(y, periodRange(y, state.reportQuarter)); },
  "export-mileage-report": function () { var y = state.reportYear || currentTaxYear(); exportMileage(y, periodRange(y, state.reportQuarter)); },

  /* Settings */
  "cat-add": function () { state.data.settings.expenseCategories.push({ name: "New category", hmrc: "other" }); render(); },
  "cat-del": function (id) { state.data.settings.expenseCategories.splice(parseInt(id, 10), 1); render(); },
  "logo-remove": function () { state.data.settings.logo = ""; render(); },
  "backup-export": function () {
    var blob = new Blob([JSON.stringify({ app: "dk-jobs", version: JOBS_VERSION, exported: new Date().toISOString(), data: state.data }, null, 2)], { type: "application/json" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "dk-jobs-backup-" + todayIso() + ".json";
    document.body.appendChild(a); a.click(); a.remove();
  },
  "backup-import": function () { document.getElementById("backupFile").click(); }
};
function focusForm(id) { setTimeout(function () { var el = document.getElementById(id); if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.focus({ preventScroll: true }); } }, 30); }

/* ---------- Saving ---------- */
// An open expense or mileage form counts as unsaved once you change it.
function openForm() { return null; } // expenses and journeys are now popups, saved by their own buttons
function formValues(f) {
  return Array.prototype.map.call(f.querySelectorAll("input, select, textarea"), function (el) {
    return el.type === "checkbox" ? el.checked : el.type === "file" ? el.files.length : el.value;
  }).join("\u0001");
}
function rememberForm() {
  var f = openForm(), key = f ? f.id + ":" + f.getAttribute("data-id") : "";
  if (key !== state.formKey) { state.formKey = key; state.formJson = f ? formValues(f) : ""; }
}
function formChanged() { var f = openForm(); return !!f && formValues(f) !== state.formJson; }
// The Save button (and "Save & Leave"). Resolves to false if something
// needs fixing first, so you stay on the page.
async function saveAll() {
  var f = openForm();
  if (dataChanged()) { save(); toast("Saved."); }
  return true;
}

/* ---------- Wiring ---------- */
function attachGateEvents() {
  focusLoginCode();
  var form = document.getElementById("authForm");
  if (!form) return;
  var first = form.querySelector("input"); if (first) first.focus();
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!state.authBusy) signIn(document.getElementById("authEmail").value, document.getElementById("authPassword").value);
  });
}
document.addEventListener("click", function (ev) {
  var el = ev.target.closest("[data-action]");
  if (!el || el.tagName === "SELECT") return;
  if (ev.target.closest("a[href]") && !el.matches("a")) return; // real links inside clickable rows
  var fn = ACTIONS[el.getAttribute("data-action")];
  if (fn) { ev.preventDefault(); fn(el.getAttribute("data-id"), el); }
});
document.addEventListener("input", function (ev) {
  var el = ev.target;
  if (el.hasAttribute("data-bind") && el.type !== "checkbox" && el.tagName !== "SELECT") onBoundInput(el, false);
  if (el.id === "expSearch") {
    state.expSearch = el.value;
    var pos2 = el.selectionStart; render();
    var s2 = document.getElementById("expSearch"); if (s2) { s2.focus(); s2.setSelectionRange(pos2, pos2); }
  }
  if (el.id === "homeSearch") {
    state.homeSearch = el.value;
    document.getElementById("homeResults").innerHTML = renderHomeResults();
  }
  if (el.id === "jobSearch") {
    state.jobSearch = el.value;
    var pos = el.selectionStart; render();
    var s = document.getElementById("jobSearch"); if (s) { s.focus(); s.setSelectionRange(pos, pos); }
  }
  if (el.hasAttribute("data-cat-index")) {
    var c = state.data.settings.expenseCategories[parseInt(el.getAttribute("data-cat-index"), 10)];
    var old = c.name; c[el.getAttribute("data-cat-field")] = el.value;
    if (el.getAttribute("data-cat-field") === "name") state.data.expenses.forEach(function (e) { if (e.category === old) e.category = el.value; });
  }
  updateSaveBar();
});
document.addEventListener("change", function (ev) {
  var el = ev.target;
  if (el.hasAttribute("data-bind")) { onBoundInput(el, true); return; }
  if (el.getAttribute("data-action-change") === "job-item-product") {
    var p = byId(state.data.products, el.value), j = jobById(el.getAttribute("data-id"));
    if (p && j) { j.items.push({ id: uid("i"), desc: p.name, qty: num(p.qty) || 1, price: num(p.price) }); render(); }
    return;
  }
  if (el.hasAttribute("data-cat-index")) { updateSaveBar(); return; }
  if (el.hasAttribute("data-project-job")) {
    var pj = jobById(el.getAttribute("data-project-job"));
    if (pj) { if (el.checked) pj.projectId = el.getAttribute("data-id"); else if (pj.projectId === el.getAttribute("data-id")) delete pj.projectId; }
    render(); return;
  }
  if (el.id === "reportYearSel") { state.reportYear = parseInt(el.value, 10); render(); }
  if (el.id === "stmtFrom" || el.id === "stmtTo") {
    var cid = el.getAttribute("data-id"), r = state.stmtRange[cid] = state.stmtRange[cid] || {};
    r[el.id === "stmtFrom" ? "from" : "to"] = el.value;
    if (r.from && r.to && r.from > r.to) { toast("The From date is after the To date."); }
    render(); return;
  }
  if (el.id === "logoFile" && el.files[0]) readLogo(el.files[0]);
  if (el.id === "backupFile" && el.files[0]) restoreBackup(el.files[0]);
  if (el.id === "expImportFile" && el.files[0]) { guardLeave(function () { importExpensesFile(el.files[0]); el.value = ""; }); }
  if (el.id === "jobsImportFile" && el.files[0]) { guardLeave(function () { importJobsFile(el.files[0]); el.value = ""; }); }
  updateSaveBar();
});
document.addEventListener("submit", function (ev) {
});
document.addEventListener("keydown", function (ev) {
  if (modalOpen()) { if (ev.key === "Escape") dismissModal(); return; }
  if (ev.key === "Escape" && state.navOpen) { setNavOpen(false); return; }
  if (ev.target.id === "homeSearch" && ev.key === "Enter" && ev.target.value.trim()) { ev.preventDefault(); ACTIONS["home-search-all"](); return; }
  if (ev.target.id === "projectName" && ev.key === "Enter") { ev.preventDefault(); ACTIONS["project-create"](ev.target.getAttribute("data-id")); return; }
  if ((ev.ctrlKey || ev.metaKey) && ev.key === "s" && state.authed) {
    ev.preventDefault();
    if (hasChanges()) { if (document.activeElement) document.activeElement.blur(); saveAll().then(function (ok) { if (ok) render(); }); }
    return;
  }
  if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches(".link-row, .fy-row")) {
    ev.preventDefault();
    var act = ev.target.getAttribute("data-action"), rid = ev.target.getAttribute("data-id");
    ev.target.click();
    // Opening/closing a section redraws the page: keep the keyboard on the same row.
    var again = document.querySelector('[data-action="' + act + '"]' + (rid ? '[data-id="' + rid + '"]' : ""));
    if (again && again.focus) again.focus();
  }
});

/* Logo: shrunk to fit so it doesn't bloat your saved data. */
function readLogo(file) {
  var img = new Image(), reader = new FileReader();
  reader.onload = function () { img.src = reader.result; };
  img.onload = function () {
    var max = 400, scale = Math.min(1, max / Math.max(img.width, img.height));
    var c = document.createElement("canvas"); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    state.data.settings.logo = c.toDataURL("image/png"); render(); toast("Logo added.");
  };
  img.onerror = function () { toast("Couldn't read that image."); };
  reader.readAsDataURL(file);
}
function restoreBackup(file) {
  var reader = new FileReader();
  reader.onload = function () {
    try {
      var parsed = JSON.parse(reader.result);
      if (!parsed || parsed.app !== "dk-jobs" || !parsed.data) throw new Error("not a DK Jobs backup");
      if (!confirm("Replace everything in DK Jobs with this backup from " + (parsed.exported || "").slice(0, 10) + "? This changes it on all your devices.")) return;
      state.data = normaliseData(parsed.data); save(); render(); toast("Backup restored.");
    } catch (e) { toast("Couldn't restore: " + errMessage(e) + "."); }
  };
  reader.readAsText(file);
}
