"use strict";

/* =====================================================================
   DK Jobs - Clients, Price List, Quotes & Invoices, document page.
   ===================================================================== */

/* ---------- Clients ---------- */
function clientStats(cId) {
  var jobs = state.data.jobs.filter(function (j) { return j.clientId === cId; });
  var invs = liveInvoices().filter(function (i) { return i.clientId === cId; });
  var credited = creditTotal(issuedCredits().filter(function (c) { return c.clientId === cId; }));
  var billed = invs.reduce(function (s, i) { return s + docTotals(i).gross; }, 0) - credited;
  var owed = invs.reduce(function (s, i) { return s + invoiceOwed(i); }, 0);
  return { jobs: jobs, invoices: invs, billed: round2(billed), owed: round2(owed) };
}
function renderClients() {
  if (state.route.id && state.route.sub === "statement") return renderStatementPage(state.route.id);
  if (state.route.id) return renderClientPage(state.route.id);
  var list = state.data.clients.slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  if (!list.length) return emptyBlock("No clients yet", "Add the companies you work for. Their details go on your quotes and invoices.", btn("Add client", "new-client", { cls: "btn-primary" }));
  var rows = list.map(function (c) {
    var st = clientStats(c.id);
    return '<tr class="link-row" tabindex="0" data-action="open-client" data-id="' + attr(c.id) + '">' +
      '<td class="c-full"><div class="lr-title">' + escapeHtml(c.name || "(no name)") + '</div><div class="lr-sub">' + escapeHtml(c.contact || "") + '</div></td>' +
      '<td class="c-full">' + escapeHtml(c.email || "") + '</td>' +
      '<td class="num" data-label="Jobs">' + st.jobs.length + '</td>' +
      '<td class="num" data-label="Invoiced">' + money(st.billed) + '</td>' +
      '<td class="num" data-label="Owed">' + (st.owed ? money(st.owed) : "—") + '</td></tr>';
  }).join("");
  return '<div class="log-toolbar"><div class="section-sub">' + list.length + ' client' + (list.length === 1 ? "" : "s") + '</div>' +
    '<div class="btn-row">' + btn("＋ Add client", "new-client", { cls: "btn-primary" }) + '</div></div>' +
    '<div class="card log-table-wrap"><table class="log-table cards"><thead><tr><th>Client</th><th>Email</th><th class="num">Jobs</th><th class="num">Invoiced</th><th class="num">Owed</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}
function renderClientPage(id) {
  var c = byId(state.data.clients, id);
  if (!c) return emptyBlock("Client not found", "It may have been deleted on another device.", '<a class="btn" href="#/clients">Back to clients</a>');
  var st = clientStats(c.id), score = paymentScore(c.id);
  var issued = st.invoices.filter(function (i) { return i.status !== "draft"; });
  var cCredits = issuedCredits().filter(function (x) { return x.clientId === c.id; });
  var billed = round2(sumGross(issued) - creditTotal(cCredits)), paid = round2(issued.reduce(function (s, i) { return s + invoicePaidAmount(i); }, 0) - creditTotal(cCredits.filter(function (x) { return x.settle === "refund" && x.refundDate; })));
  var head = '<div class="page-head client-head"><a class="back-link" href="#/clients">← Clients</a>' +
    '<div class="client-title"><div><h1 class="page-title accent-title">' + escapeHtml(c.name || "New client") + '</h1><div class="page-sub">Client details &amp; invoice history</div></div>' +
    '<div class="btn-row"><a class="btn" href="#/clients/' + encodeURIComponent(c.id) + '/statement">' + icon("file") + ' Statement of account</a>' +
    '<button class="btn" data-action="client-edit">' + icon(state.clientEditing ? "save" : "pencil") + ' ' + (state.clientEditing ? "Done editing" : "Edit Client") + '</button></div></div></div>';

  var details;
  if (state.clientEditing) {
    var contacts = (c.contacts || []).map(function (k) {
      return '<div class="contact-edit">' +
        bound("client-contacts", c.id, "name", k.name, { label: "Contact name", sub: k.id, placeholder: "Name…" }) +
        bound("client-contacts", c.id, "role", k.role, { label: "Contact role", sub: k.id, placeholder: "Role, e.g. Head of Sound…" }) +
        bound("client-contacts", c.id, "email", k.email, { label: "Contact email", sub: k.id, placeholder: "Email…", type: "email" }) +
        bound("client-contacts", c.id, "phone", k.phone, { label: "Contact phone", sub: k.id, placeholder: "Phone…", type: "tel" }) +
        '<button class="icon-only btn-danger" data-action="contact-del" data-id="' + attr(c.id) + '" data-sub="' + attr(k.id) + '" title="Remove contact" aria-label="Remove contact">' + icon("bin") + '</button></div>';
    }).join("");
    details = '<div class="card client-card"><div class="client-cols"><div><div class="cap-title">Client details</div><div class="form-grid client-form">' +
        field("Company / client name", bound("client", c.id, "name", c.name), "full") +
        field("Address", bound("client", c.id, "address", c.address, { type: "textarea", rows: 4 }), "full") +
        field("Email (invoices go here)", bound("client", c.id, "email", c.email, { type: "email" }), "span-2") +
        field("Phone", bound("client", c.id, "phone", c.phone, { type: "tel" }), "span-2") +
        field("Payment terms (days)", bound("client", c.id, "terms", c.terms, { num: true, type: "number", placeholder: String(state.data.settings.paymentTerms) }), "span-2") +
        field("Your supplier / vendor ref", bound("client", c.id, "supplierRef", c.supplierRef), "span-2") +
        field("Notes (private)", bound("client", c.id, "notes", c.notes, { type: "textarea", rows: 3 }), "full") +
      '</div></div>' +
      '<div><div class="cap-title">Contacts</div>' + (contacts || '<div class="lr-sub">No contacts yet.</div>') +
        '<button class="link-add" data-action="contact-add" data-id="' + attr(c.id) + '">＋ Add contact</button>' +
        '<div class="lr-sub contact-note">The first contact is the one greeted in invoice emails.</div></div>' +
    '</div></div>';
  } else {
    var lines = function (k) { return [k.email ? '<a href="mailto:' + attr(k.email) + '">' + escapeHtml(k.email) + '</a>' : "", escapeHtml(k.phone || "")].filter(Boolean).join("<br>"); };
    details = '<div class="card client-card"><div class="client-cols">' +
      '<div><div class="cap-title">Client details</div><div class="client-name">' + escapeHtml(c.name || "(no name)") + '</div>' +
        (c.address ? '<div class="pre client-addr">' + escapeHtml(c.address) + '</div>' : "") +
        '<div class="client-facts">' +
          (c.email ? '<div>' + icon("mail") + '<a href="mailto:' + attr(c.email) + '">' + escapeHtml(c.email) + '</a></div>' : "") +
          (c.phone ? '<div>' + icon("phone") + escapeHtml(c.phone) + '</div>' : "") +
          '<div>' + icon("clock") + 'Payment terms: ' + (num(c.terms) || num(state.data.settings.paymentTerms) || 30) + ' days</div>' +
          (c.supplierRef ? '<div>' + icon("tag") + 'Supplier ref: ' + escapeHtml(c.supplierRef) + '</div>' : "") +
        '</div>' + (c.notes ? '<div class="client-notes pre">' + escapeHtml(c.notes) + '</div>' : "") + '</div>' +
      '<div><div class="cap-title">Contacts</div>' + ((c.contacts || []).length ? c.contacts.map(function (k) {
        return '<div class="contact"><div><b>' + escapeHtml(k.name || "(no name)") + '</b>' + (k.role ? ' <span class="lr-sub">· ' + escapeHtml(k.role) + '</span>' : "") + '</div>' +
          (lines(k) ? '<div class="contact-lines">' + lines(k) + '</div>' : "") + '</div>';
      }).join("") : '<div class="lr-sub">No contacts yet — use Edit Client to add them.</div>') + '</div>' +
    '</div></div>';
  }

  var stats = '<div class="stat-grid stat-grid-4 client-stats">' +
    '<div class="card stat-card score ' + (score ? "sc-" + score.cls : "") + '"><div class="stat-label">Payment score</div>' +
      (score ? '<div class="score-word">' + score.label + '</div><div class="score-days">' + score.days + 'd</div><div class="stat-sub">Avg days to pay · from invoice date · ' + score.count + ' invoice' + (score.count === 1 ? "" : "s") + '</div>'
        : '<div class="score-word">—</div><div class="stat-sub">Shows once an invoice has been paid</div>') + '</div>' +
    stat("Total invoiced", money(billed), issued.length + " invoice" + (issued.length === 1 ? "" : "s")) +
    stat("Total paid", money(paid), "", "good") +
    stat("Outstanding", money(st.owed), st.owed ? "" : "Nothing owed", st.owed ? "warn" : "muted") +
  '</div>';

  return head + details + stats + renderProjects(c) + renderClientHistory(c) +
    '<div class="btn-row side-btns client-foot">' + btn("＋ New job for this client", "new-job", { id: c.id, cls: "btn-sm" }) + btn("Delete client", "client-delete", { id: c.id, cls: "btn-sm btn-danger" }) + '</div>';
}

/* Projects: group several of a client's jobs and invoice them together. */
function renderProjects(c) {
  var projects = state.data.projects.filter(function (p) { return p.clientId === c.id; });
  var jobs = state.data.jobs.filter(function (j) { return j.clientId === c.id; })
    .sort(function (a, b) { return (jobStartDate(b) || "") < (jobStartDate(a) || "") ? -1 : 1; });
  var naming = state.projectNaming ? '<div class="project-new"><input class="field-input" id="projectName" aria-label="Project name" data-id="' + attr(c.id) + '" placeholder="Project name, e.g. Monthly matches…" autocomplete="off">' +
    btn("Create", "project-create", { id: c.id, cls: "btn-primary" }) + '<button class="icon-only" data-action="project-cancel" title="Cancel" aria-label="Cancel">✕</button></div>' : "";
  var cards = projects.map(function (p) {
    var mine = projectJobs(p), open = !!state.projectOpen[p.id];
    var toBill = round2(mine.reduce(function (s, j) { return s + jobUninvoiced(j).total; }, 0));
    var body = !open ? "" : '<div class="project-body">' + (jobs.length ? jobs.map(function (j) {
        var other = j.projectId && j.projectId !== p.id ? projectById(j.projectId) : null;
        return '<label class="project-job"><input type="checkbox" data-project-job="' + attr(j.id) + '" data-id="' + attr(p.id) + '"' + (j.projectId === p.id ? " checked" : "") + '>' +
          '<span class="pj-title">' + escapeHtml(jobTitle(j)) + '</span><span class="lr-sub">· ' + jobDateText(j) + '</span><span class="pj-ref">#' + escapeHtml(j.ref || "") + '</span>' +
          (other ? '<span class="mini-tag">in ' + escapeHtml(other.name) + '</span>' : "") + '</label>';
      }).join("") : '<div class="lr-sub">This client has no jobs yet.</div>') +
      '<div class="project-actions">' + btn("Create Invoice for Project" + (toBill ? " · " + money(toBill) : ""), "project-invoice", { id: p.id, cls: "btn-good", disabled: !mine.length || toBill <= 0 }) +
        btn("Delete", "project-delete", { id: p.id, cls: "btn-danger" }) + '</div>' +
      (mine.length && toBill <= 0 ? '<div class="lr-sub">Everything on these jobs has been invoiced.</div>' : "") + '</div>';
    return '<div class="project' + (open ? " open" : "") + '"><button class="project-head" aria-expanded="' + !!open + '" data-action="project-toggle" data-id="' + attr(p.id) + '">' +
      '<span><b>' + escapeHtml(p.name) + '</b><span class="lr-sub">' + mine.length + ' job' + (mine.length === 1 ? "" : "s") + ' assigned' + (toBill ? " · " + money(toBill) + " to invoice" : "") + '</span></span>' + icon("chevron", "chev") + '</button>' + body + '</div>';
  }).join("");
  return '<div class="card projects-card"><div class="cap-head"><span class="cap-title">Projects <span class="info-tip" title="Group several jobs for this client into a project, then raise one invoice covering all of them — useful for recurring work billed together, e.g. several matches invoiced once a month.">' + icon("info") + '</span></span>' +
      (state.projectNaming ? "" : '<button class="link-add" data-action="project-new">＋ New Project</button>') + '</div>' +
    naming + (cards || (state.projectNaming ? "" : '<div class="lr-sub">Group several jobs into a project, then raise one invoice covering all of them.</div>')) + '</div>';
}

// A date in the history table that you can click and change.
function histDate(i, f) {
  return '<input type="date" class="cell-date" data-bind="doc" data-id="' + attr(i.id) + '" data-field="' + f + '" data-rerender="1" value="' + attr(i[f] || "") + '" title="Click to change" aria-label="' + ({ date: "Invoice date", due: "Due date", paidDate: "Date paid" })[f] + '">';
}
/* Every job for the client, with its invoice (if any). Sortable. */
function renderClientHistory(c) {
  var rows = [];
  state.data.jobs.filter(function (j) { return j.clientId === c.id; }).forEach(function (j) {
    var invs = invoicesForJob(j.id).filter(function (i) { return i.kind === "invoice" && i.status !== "void"; });
    if (!invs.length) rows.push({ job: j, inv: null });
    invs.forEach(function (i) { rows.push({ job: j, inv: i }); });
  });
  var key = state.histSort.key, dir = state.histSort.dir;
  var val = function (r) {
    var i = r.inv;
    switch (key) {
      case "ref": return r.job.ref || "";
      case "job": return (r.job.title ? jobTitle(r.job) : "").toLowerCase();
      case "invoice": return i ? i.number : "";
      case "invDate": return i ? i.date || "" : "";
      case "due": return i ? i.due || "" : "";
      case "amount": return i ? docTotals(i).gross : -1;
      case "status": return i ? invoiceStatusText(i) : "~";
      case "paid": return i && i.paidDate || "";
      default: return jobStartDate(r.job) || "";
    }
  };
  rows.sort(function (a, b) { var x = val(a), y = val(b); return x < y ? -dir : x > y ? dir : 0; });
  var th = function (k, label, cls) {
    return '<th class="sortable' + (cls ? " " + cls : "") + (key === k ? ' sorted" aria-sort="' + (dir > 0 ? "ascending" : "descending") : "") + '"><button type="button" class="th-sort" data-action="hist-sort" data-id="' + k + '">' + label + ' <span class="sort-ind" aria-hidden="true">' + (key === k ? (dir > 0 ? "▲" : "▼") : "⇅") + '</span></button></th>';
  };
  var body = rows.map(function (r) {
    var j = r.job, i = r.inv;
    var status = i ? '<span class="tag ' + (i.status === "paid" ? "ds-paid" : isOverdue(i) ? "ds-overdue" : "ds-" + i.status) + '">' + escapeHtml(invoiceStatusText(i)) + '</span>'
      : '<span class="tag ' + (j.status === "Cancelled" ? "st-cancelled" : "ds-draft") + '">' + (j.status === "Cancelled" ? "Cancelled" : "Not invoiced") + '</span>';
    return '<tr>' +
      '<td class="c-main"><a class="ref-link" href="#/jobs/' + encodeURIComponent(j.id) + '">' + escapeHtml(j.ref || "—") + '</a></td>' +
      '<td class="hist-job c-full">' + escapeHtml(jobTitle(j)) + (j.projectId && projectById(j.projectId) ? '<div class="lr-sub">' + escapeHtml(projectById(j.projectId).name) + '</div>' : "") + '</td>' +
      '<td class="date-cell c-half" data-label="Job date">' + (jobStartDate(j) ? fmtDate(jobStartDate(j)) : "—") + '</td>' +
      '<td class="c-half" data-label="Invoice">' + (i ? '<a class="ref-link" href="#/doc/' + encodeURIComponent(i.id) + '">' + escapeHtml(i.number) + '</a>' : "—") + '</td>' +
      '<td class="date-cell c-half" data-label="Inv date">' + (i ? histDate(i, "date") : "—") + '</td>' +
      '<td class="date-cell c-half" data-label="Due date">' + (i ? histDate(i, "due") : "—") + '</td>' +
      '<td class="num c-end">' + (i ? money(docTotals(i).gross) : "—") + '</td>' +
      '<td class="c-half" data-label="Status">' + status + '</td>' +
      '<td class="date-cell c-half" data-label="Date paid">' + (i && i.status === "paid" ? histDate(i, "paidDate") : "—") + '</td></tr>';
  }).join("");
  return '<div class="card log-table-wrap hist-card"><div class="cap-head"><span class="cap-title">Job &amp; invoice history</span><span class="lr-sub">' + icon("pencil") + ' Select a date to edit</span></div>' +
    '<div class="table-scroll"><table class="log-table hist-table cards"><thead><tr>' + th("ref", "Job ref") + th("job", "Job") + th("jobDate", "Job date") + th("invoice", "Invoice") +
      th("invDate", "Inv date") + th("due", "Due date") + th("amount", "Amount", "num") + th("status", "Status") + th("paid", "Date paid") + '</tr></thead><tbody>' +
    (body || '<tr><td colspan="9" class="list-empty">No jobs for this client yet.</td></tr>') + '</tbody></table></div></div>';
}

/* Statement of account: its own page (#/clients/<id>/statement) with
   invoices and payments and a running balance, for a date range or
   everything. Downloads as a PDF. */
function renderStatementPage(id) {
  var c = byId(state.data.clients, id);
  if (!c) return emptyBlock("Client not found", "It may have been deleted on another device.", '<a class="btn" href="#/clients">Back to clients</a>');
  return '<div class="page-head client-head"><a class="back-link" href="#/clients/' + encodeURIComponent(c.id) + '">← ' + escapeHtml(c.name || "Client") + '</a>' +
    '<div class="client-title"><div><h1 class="page-title accent-title">' + escapeHtml(c.name || "Client") + '</h1><div class="page-sub">Statement of account</div></div></div></div>' +
    renderStatement(c);
}
function renderStatement(c) {
  var range = state.stmtRange[c.id] || {}, st = clientStatement(c.id, range.from, range.to), ranged = !!(range.from || range.to);
  var unpaid = unpaidInvoices(c.id);
  var dates = '<div class="stmt-dates">' +
      field("From", '<input type="date" class="field-input" id="stmtFrom" data-id="' + attr(c.id) + '" value="' + attr(range.from || "") + '">') +
      field("To", '<input type="date" class="field-input" id="stmtTo" data-id="' + attr(c.id) + '" value="' + attr(range.to || "") + '">') +
      (ranged ? btn("Clear dates", "stmt-clear", { id: c.id, cls: "btn-sm" }) : "") + '</div>';
  var buttons = '<div class="btn-row">' +
      btn(ranged ? "Download PDF (these dates)" : "Download PDF", "stmt-pdf", { id: c.id, cls: "btn-primary", disabled: !st.any }) +
      (ranged ? btn("Download full history", "stmt-pdf-all", { id: c.id, disabled: !st.any }) : "") +
      (unpaid.length ? btn("Download " + unpaid.length + " unpaid invoice" + (unpaid.length === 1 ? "" : "s"), "stmt-unpaid", { id: c.id }) : "") + '</div>';
  var cell = function (n) { return n ? money(n) : ""; };
  var body = (st.from ? '<tr class="stmt-bf"><td class="date-cell c-main">' + fmtDate(st.from) + '</td><td></td><td class="c-full">Balance brought forward</td><td></td><td></td><td></td><td class="num c-end" data-label="Balance">' + money(st.opening) + '</td></tr>' : "") +
    st.rows.map(function (r) {
      return '<tr' + (r.detail === "Payment" ? ' class="stmt-pay"' : "") + '><td class="date-cell c-main">' + fmtDate(r.date) + '</td>' +
        '<td class="c-half"><a class="ref-link" href="#/doc/' + encodeURIComponent(r.inv.id) + '">' + escapeHtml(r.ref) + '</a></td>' +
        '<td class="stmt-detail c-half" title="' + attr(r.detail) + '">' + escapeHtml(r.detail) + '</td><td class="date-cell c-half" data-label="Due">' + (r.due ? fmtDate(r.due) : "") + '</td>' +
        '<td class="num c-half" data-label="Charge">' + cell(r.charge) + '</td><td class="num c-half" data-label="Paid">' + cell(r.paid) + '</td><td class="num c-end" data-label="Balance">' + money(r.balance) + '</td></tr>';
    }).join("");
  if (!st.rows.length) body += '<tr><td colspan="7" class="list-empty">' + (st.any ? "Nothing in these dates." : "No invoices sent to this client yet — sent and paid invoices show here.") + '</td></tr>';
  var summary = '<div class="stmt-summary">' +
      (st.from ? '<div><span class="stat-label">Brought forward</span><b>' + money(st.opening) + '</b></div>' : "") +
      '<div><span class="stat-label">Invoiced</span><b>' + money(st.charged) + '</b></div>' +
      '<div><span class="stat-label">Paid</span><b>' + money(st.paid) + '</b></div>' +
      '<div><span class="stat-label">' + (st.to && st.to < todayIso() ? "Balance at " + fmtDate(st.to) : "Balance outstanding") + '</span><b class="accent">' + money(st.closing) + '</b></div></div>';
  return '<div class="card log-table-wrap stmt-card"><div class="cap-head"><span class="cap-title">Invoices &amp; payments</span><span class="lr-sub">' + escapeHtml(statementPeriod(st)) + '</span></div>' +
    '<div class="stmt-bar">' + dates + buttons + '</div>' + summary +
    '<div class="table-scroll"><table class="log-table stmt-table cards"><thead><tr><th>Date</th><th>Reference</th><th>Detail</th><th>Due</th><th class="num">Charge</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead><tbody>' +
    body + '</tbody></table></div></div>';
}

/* ---------- Price list ---------- */
function renderPrices() {
  var list = state.data.products;
  var rows = list.map(function (p) {
    return '<tr' + (p.active === false ? ' class="muted-row"' : "") + '>' +
      '<td class="c-wide">' + bound("product", p.id, "name", p.name, { label: "Product name", placeholder: "e.g. Day rate (10 hrs)…" }) + '</td>' +
      '<td class="c-full" data-label="Note">' + bound("product", p.id, "desc", p.desc, { label: "Product note", placeholder: "Optional note…" }) + '</td>' +
      '<td class="qty-cell" data-label="Default qty">' + bound("product", p.id, "qty", p.qty, { label: "Default quantity", num: true, cls: "num-input" }) + '</td>' +
      '<td class="price-cell" data-label="Price">' + bound("product", p.id, "price", p.price, { label: "Price", num: true, cls: "num-input" }) + '</td>' +
      '<td class="center" data-label="In use">' + bound("product", p.id, "active", p.active !== false, { label: "In use", type: "checkbox", rerender: true }) + '</td>' +
      '<td class="actions-cell c-x"><button class="btn btn-ghost btn-sm btn-danger" data-action="product-delete" data-id="' + attr(p.id) + '" title="Delete" aria-label="Delete">✕</button></td></tr>';
  }).join("");
  return '<div class="log-toolbar"><div class="settings-help">Day rates, half days, per diems, overtime — anything you charge regularly. Pick them on a job instead of typing them each time.</div>' +
    '<div class="btn-row">' + (list.length ? "" : btn("Add common rates", "products-starter")) + btn("＋ Add item", "product-add", { cls: "btn-primary" }) + '</div></div>' +
    (list.length ? '<div class="card log-table-wrap"><table class="log-table items-table cards"><thead><tr><th>Name</th><th>Note</th><th class="qty-cell">Default qty</th><th class="price-cell">Price</th><th class="center">In use</th><th class="actions-col"></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : emptyBlock("Your price list is empty", "Add your rates, or start with a few common ones and edit the prices.", ""));
}

/* ---------- Quotes & Invoices list ---------- */
var INV_FILTERS = [
  { key: "active", label: "Invoices", test: function (i) { return i.kind === "invoice" && i.status !== "void"; } },
  { key: "open", label: "Unpaid", test: function (i) { return i.kind === "invoice" && (i.status === "draft" || invoiceOwed(i) > 0); } },
  { key: "paid", label: "Paid", test: function (i) { return i.kind === "invoice" && i.status === "paid"; } },
  { key: "quotes", label: "Quotes", test: function (i) { return i.kind === "quote" && i.status !== "void"; } },
  { key: "credits", label: "Credit notes", test: function (i) { return i.kind === "credit" && i.status !== "void"; } },
  { key: "void", label: "Void", test: function (i) { return i.status === "void"; } },
  { key: "all", label: "All", test: function () { return true; } }
];
function renderInvoices() {
  var all = state.data.invoices;
  if (!all.length) return emptyBlock("No quotes or invoices yet", "Open a job and use Create invoice or Create quote — the client, charges and costs are filled in for you.", '<a class="btn btn-primary" href="#/jobs">Go to jobs</a>');
  var f = INV_FILTERS.filter(function (x) { return x.key === state.invFilter; })[0] || INV_FILTERS[0];
  var list = all.filter(f.test).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.number < b.number ? 1 : -1); });
  var settled = liveInvoices().filter(function (i) { return i.status === "paid"; });
  var owing = liveInvoices().filter(function (i) { return invoiceOwed(i) > 0; }), overdue = owing.filter(isOverdue);
  var refunds = issuedCredits().filter(function (c) { return c.settle === "refund" && c.refundDate; });
  var y = currentTaxYear();
  // Money actually received, less anything refunded.
  var settledTotal = round2(settled.reduce(function (s, i) { return s + invoicePaidAmount(i); }, 0) - creditTotal(refunds));
  var paidYear = round2(settled.filter(function (i) { return inTaxYear(i.paidDate || i.date, y); }).reduce(function (s, i) { return s + invoicePaidAmount(i); }, 0) - creditTotal(refunds.filter(function (c) { return inTaxYear(c.refundDate, y); })));
  var sumOwed = function (list) { return round2(list.reduce(function (s, i) { return s + invoiceOwed(i); }, 0)); };
  var chips = '<div class="chips">' + INV_FILTERS.map(function (x) {
    return '<button class="chip' + (x.key === f.key ? " active" : "") + '" data-action="inv-filter" data-id="' + x.key + '">' + x.label + ' <span>' + all.filter(x.test).length + '</span></button>';
  }).join("") + '</div>';
  var rows = list.map(function (i) {
    var jobs = docJobs(i), isInv = i.kind === "invoice", isCr = i.kind === "credit", against = isCr ? byId(state.data.invoices, i.invoiceId) : null;
    var cls = (isCr && i.status === "issued") || isCredited(i) ? "ds-credit" : i.status === "paid" || i.status === "accepted" ? "ds-paid" : isOverdue(i) ? "ds-overdue" : "ds-" + i.status;
    var act = btn("View", "open-doc", { id: i.id, cls: "btn-sm btn-dark" });
    if (isInv && i.status === "draft") act += btn("Mark Sent", "doc-sent", { id: i.id, cls: "btn-sm btn-amber" });
    if (isInv && i.status === "sent" && invoiceOwed(i) > 0) act += btn("Mark Paid", "doc-paid", { id: i.id, cls: "btn-sm btn-amber" });
    if (isCr && i.status === "issued" && i.settle === "refund" && !i.refundDate) act += btn("Mark Refunded", "credit-refunded", { id: i.id, cls: "btn-sm btn-amber" });
    if (against) act += btn(against.number, "open-doc", { id: against.id, cls: "btn-sm" });
    if (isInv && i.status === "paid") act += btn("Mark Unpaid", "doc-unpaid", { id: i.id, cls: "btn-sm btn-amber" });
    if (i.projectId && projectById(i.projectId)) act += btn("Project", "open-project-client", { id: i.projectId, cls: "btn-sm" });
    else if (jobs.length === 1) act += btn("Job", "open-job", { id: jobs[0].id, cls: "btn-sm" });
    return '<tr>' +
      '<td class="c-main"><a class="ref-link" href="#/doc/' + encodeURIComponent(i.id) + '">' + escapeHtml(i.number) + '</a>' + (isInv ? "" : '<div class="lr-sub">' + (isCr ? "Credit note" : "Quote") + '</div>') + '</td>' +
      '<td class="c-full"><div class="inv-title">' + escapeHtml(titleWithVenue(i.title, i.venue) || (jobs[0] && jobs[0].title && jobTitle(jobs[0])) || "—") + '</div><div class="inv-client">' + escapeHtml(i.client.name || "") + '</div>' +
        '<div class="lr-sub">' + fmtDate(i.date) + (isCr ? (against ? " · against " + escapeHtml(against.number) : "") + (i.refundDate ? " · refunded " + fmtDate(i.refundDate) : "")
          : (isInv && i.status !== "paid" && i.status !== "void" && !isCredited(i) ? " · due " + fmtDate(i.due) : "") + (i.status === "paid" && i.paidDate ? " · paid " + fmtDate(i.paidDate) : "")) + '</div></td>' +
      '<td class="c-full"><span class="tag ' + cls + '">' + escapeHtml(invoiceStatusText(i)) + '</span></td>' +
      '<td class="num inv-total c-end">' + (isCr ? money(-docTotals(i).gross) : money(docTotals(i).gross)) + '</td>' +
      '<td class="inv-actions c-full"><div class="btn-row nowrap">' + act + '</div></td></tr>';
  }).join("");
  return '<div class="stat-grid fin-stats">' +
      stat("Settled income", money(settledTotal), money(paidYear) + " this tax year (" + taxYearLabel(y) + ")", "good") +
      stat("Accounts receivable", money(sumOwed(owing)), overdue.length ? money(sumOwed(overdue)) + " overdue" : owing.length ? "Nothing overdue" : "Nothing owed", overdue.length ? "warn" : "info") +
    '</div>' +
    '<div class="card log-table-wrap inv-card"><div class="cap-head inv-head"><div><div class="inv-card-title">' + escapeHtml(f.key === "active" ? "Invoices" : f.label) + '</div><div class="lr-sub">' + (f.key === "active" ? "Active invoices shown by default" : list.length + " shown") + '</div></div>' + chips + '</div>' +
    '<div class="table-scroll"><table class="log-table inv-table cards"><thead><tr><th>Doc ref</th><th>Project / description</th><th>Status</th><th class="num">Total</th><th class="inv-actions">Actions</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="5" class="list-empty">Nothing here.</td></tr>') + '</tbody></table></div></div>';
}
function sumGross(list) { return round2(list.reduce(function (s, i) { return s + docTotals(i).gross; }, 0)); }

/* ---------- Single quote / invoice ---------- */
function renderDocPage(id) {
  var d = byId(state.data.invoices, id);
  if (!d) return emptyBlock("Not found", "This quote or invoice may have been deleted on another device.", '<a class="btn" href="#/invoices">Back</a>');
  if (d.kind === "credit") return renderCreditPage(d);
  var isInv = d.kind === "invoice", draft = d.status === "draft";
  var job = jobById(d.jobId), proj = d.projectId ? projectById(d.projectId) : null;
  var t = docTotals(d);

  var actions = [];
  actions.push(btn("Download PDF", "doc-pdf", { id: d.id, cls: "btn-primary" }));
  actions.push(btn("Print", "doc-print", { id: d.id }));
  if (d.status !== "void") actions.push(btn("Email…", "doc-email", { id: d.id }));
  if (draft) actions.push(btn("Mark as sent", "doc-sent", { id: d.id }));
  if (isInv && d.status === "sent" && invoiceOwed(d) > 0) actions.push(btn("Mark as paid", "doc-paid", { id: d.id }));
  if (isInv && (d.status === "sent" || d.status === "paid") && creditableLeft(d) > 0) actions.push(btn("Credit note", "doc-credit", { id: d.id }));
  if (isInv && d.status === "paid") actions.push(btn("Mark as unpaid", "doc-unpaid", { id: d.id }));
  if (!isInv && (d.status === "sent" || d.status === "draft")) { actions.push(btn("Accepted", "doc-accept", { id: d.id })); actions.push(btn("Declined", "doc-decline", { id: d.id })); }
  if (!isInv && d.status !== "void") actions.push(btn("Turn into invoice", "doc-convert", { id: d.id }));
  if (!draft && d.status !== "void" && d.status !== "paid") actions.push(btn("Edit again", "doc-redraft", { id: d.id }));
  if (draft) actions.push(btn("Delete", "doc-delete", { id: d.id, cls: "btn-danger" }));
  else if (d.status !== "void") actions.push(btn("Void", "doc-void", { id: d.id, cls: "btn-danger" }));

  var editor = "";
  if (draft) {
    var items = d.items.map(function (it) {
      return '<tr><td class="c-wide">' + bound("doc-items", d.id, "desc", it.desc, { label: "Description", sub: it.id, rerender: true }) + '</td>' +
        '<td class="qty-cell c-half" data-label="Qty">' + bound("doc-items", d.id, "qty", it.qty, { label: "Quantity", sub: it.id, num: true, cls: "num-input", rerender: true }) + '</td>' +
        '<td class="price-cell c-half" data-label="Unit price">' + bound("doc-items", d.id, "price", it.price, { label: "Unit price", sub: it.id, num: true, cls: "num-input", rerender: true }) + '</td>' +
        '<td class="actions-cell c-x"><button class="btn btn-ghost btn-sm btn-danger" data-action="doc-item-del" data-id="' + attr(d.id) + '" data-sub="' + attr(it.id) + '" title="Remove line" aria-label="Remove line">✕</button></td></tr>';
    }).join("");
    editor = '<div class="card job-card no-print doc-edit"><div class="settings-title">Edit ' + (isInv ? "invoice" : "quote") + '</div>' +
      '<div class="form-grid">' +
        field(isInv ? "Invoice date" : "Quote date", bound("doc", d.id, "date", d.date, { type: "date", rerender: true })) +
        field(isInv ? "Due date" : "Valid until", bound("doc", d.id, "due", d.due, { type: "date", rerender: true })) +
        field("Number", bound("doc", d.id, "number", d.number, { rerender: true })) +
        field("Purchase order", bound("doc", d.id, "po", d.po, { rerender: true })) +
        field("Description", bound("doc", d.id, "summary", d.summary, { type: "textarea", rows: 2, rerender: true }), "full") +
        field("Terms / notes at the bottom", bound("doc", d.id, "terms", d.terms, { type: "textarea", rows: d.terms && d.terms.length > 200 ? 8 : 3, rerender: true, placeholder: "Leave blank for none" }) +
          (state.data.settings.termsText && d.terms !== state.data.settings.termsText ?
            '<div class="btn-row terms-btns">' + btn("Use terms from Settings", "doc-terms-template", { id: d.id, cls: "btn-sm" }) + '</div>' : ""), "full") +
      '</div>' +
      '<div class="log-table-wrap"><table class="log-table items-table cards"><thead><tr><th>Description</th><th class="qty-cell">Qty</th><th class="price-cell">Price</th><th class="actions-col"></th></tr></thead><tbody>' + items + '</tbody></table></div>' +
      '<div class="btn-row items-actions">' + btn("＋ Add line", "doc-item-add", { id: d.id, cls: "btn-sm" }) + '</div></div>';
  }

  var back = job ? ["#/jobs/" + encodeURIComponent(job.id), job.title ? jobTitle(job) : "Job"] : proj ? ["#/clients/" + encodeURIComponent(proj.clientId), proj.name] : ["#/invoices", "Quotes & Invoices"];
  // Sent / paid invoices: the dates can still be changed.
  if (!draft && d.status !== "void") {
    editor = '<div class="card job-card no-print dates-card"><div class="settings-title">Dates</div><div class="form-grid">' +
      field(isInv ? "Invoice date" : "Quote date", bound("doc", d.id, "date", d.date, { type: "date", rerender: true })) +
      field(isInv ? "Due date" : "Valid until", bound("doc", d.id, "due", d.due, { type: "date", rerender: true })) +
      (d.status === "paid" ? field("Date paid", bound("doc", d.id, "paidDate", d.paidDate, { type: "date", rerender: true })) : "") +
    '</div><div class="lr-sub">Press Save after changing a date. If you\'ve already sent it, send the client the updated PDF.</div></div>';
  }
  return '<div class="page-head no-print"><a class="back-link" href="' + back[0] + '">← ' + escapeHtml(back[1]) + '</a>' +
      '<h1 class="page-title">' + (isInv ? "Invoice " : "Quote ") + escapeHtml(d.number) + '</h1>' + docStatusTag(d) +
      (d.status === "paid" ? '<span class="lr-sub">Paid ' + fmtDate(d.paidDate) + '</span>' : "") + '</div>' +
    '<div class="btn-row doc-actions no-print">' + actions.join("") + '</div>' +
    (isInv ? renderInvoiceCredits(d) : "") +
    editor + renderDocSheet(d, t);
}
// On an invoice: its credit notes, and what's left to pay.
function renderInvoiceCredits(d) {
  var list = state.data.invoices.filter(function (c) { return c.kind === "credit" && c.invoiceId === d.id && c.status !== "void"; });
  if (!list.length) return "";
  var owed = invoiceOwed(d);
  return '<div class="card job-card no-print credit-strip"><div class="settings-title">Credit notes</div>' +
    list.map(function (c) {
      return '<div class="credit-line"><a class="ref-link" href="#/doc/' + encodeURIComponent(c.id) + '">' + escapeHtml(c.number) + '</a>' +
        '<span>' + fmtDate(c.date) + (c.summary ? " · " + escapeHtml(c.summary.split("\n")[0]) : "") + '</span>' + docStatusTag(c) +
        '<b class="num">' + money(-docTotals(c).gross) + '</b></div>';
    }).join("") +
    (d.status === "sent" ? '<div class="credit-left">' + (owed > 0 ? 'Left to pay: <b>' + money(owed) + '</b>' : 'Nothing left to pay \u2014 fully credited.') + '</div>' : "") +
  '</div>';
}

/* ---------- A credit note ---------- */
function renderCreditPage(d) {
  var inv = byId(state.data.invoices, d.invoiceId), draft = d.status === "draft", t = docTotals(d);
  var actions = [btn("Download PDF", "doc-pdf", { id: d.id, cls: "btn-primary" }), btn("Print", "doc-print", { id: d.id })];
  if (d.status !== "void") actions.push(btn("Email\u2026", "doc-email", { id: d.id }));
  if (draft) actions.push(btn("Issue credit note", "credit-issue", { id: d.id, cls: "btn-good" }));
  if (d.status === "issued" && d.settle === "refund" && !d.refundDate) actions.push(btn("Mark as refunded", "credit-refunded", { id: d.id }));
  if (d.status === "issued") actions.push(btn("Edit again", "doc-redraft", { id: d.id }));
  if (draft) actions.push(btn("Delete", "doc-delete", { id: d.id, cls: "btn-danger" }));
  else if (d.status !== "void") actions.push(btn("Void", "doc-void", { id: d.id, cls: "btn-danger" }));
  var left = inv ? creditableLeft(inv, d) : 0;
  var editor = "";
  if (draft) {
    var items = d.items.map(function (it) {
      return '<tr><td class="c-wide">' + bound("doc-items", d.id, "desc", it.desc, { label: "Description", sub: it.id, rerender: true }) + '</td>' +
        '<td class="qty-cell c-half" data-label="Qty">' + bound("doc-items", d.id, "qty", it.qty, { label: "Quantity", sub: it.id, num: true, cls: "num-input", rerender: true }) + '</td>' +
        '<td class="price-cell c-half" data-label="Unit price">' + bound("doc-items", d.id, "price", it.price, { label: "Unit price", sub: it.id, num: true, cls: "num-input", rerender: true }) + '</td>' +
        '<td class="actions-cell c-x"><button class="btn btn-ghost btn-sm btn-danger" data-action="doc-item-del" data-id="' + attr(d.id) + '" data-sub="' + attr(it.id) + '" title="Remove line" aria-label="Remove line">\u2715</button></td></tr>';
    }).join("");
    editor = '<div class="card job-card no-print doc-edit"><div class="settings-title">Edit credit note</div>' +
      '<div class="lr-sub credit-help">Starts as a copy of ' + (inv ? escapeHtml(inv.number) : "the invoice") + '. Change the lines to what you\u2019re crediting: lower a quantity or price, or remove lines. Up to <b>' + money(left) + '</b> can be credited on this invoice.</div>' +
      '<div class="form-grid">' +
        field("Credit note date", bound("doc", d.id, "date", d.date, { type: "date", rerender: true })) +
        field("Number", bound("doc", d.id, "number", d.number, { rerender: true })) +
        field("Reason (shown on the credit note)", bound("doc", d.id, "summary", d.summary, { type: "textarea", rows: 2, rerender: true, placeholder: "e.g. Show cut short - one hour not worked" }), "full") +
      '</div>' +
      '<div class="log-table-wrap"><table class="log-table items-table cards"><thead><tr><th>Description</th><th class="qty-cell">Qty</th><th class="price-cell">Price</th><th class="actions-col"></th></tr></thead><tbody>' + items + '</tbody></table></div>' +
      '<div class="btn-row items-actions">' + btn("\uFF0B Add line", "doc-item-add", { id: d.id, cls: "btn-sm" }) + '</div>' +
      (t.gross > left + 0.005 ? '<div class="import-note credit-warn">This is more than can be credited on ' + escapeHtml(inv ? inv.number : "the invoice") + ' (' + money(left) + ' left).</div>' : "") +
    '</div>';
  } else if (d.status === "issued") {
    editor = '<div class="card job-card no-print dates-card"><div class="settings-title">Dates</div><div class="form-grid">' +
      field("Credit note date", bound("doc", d.id, "date", d.date, { type: "date", rerender: true })) +
      (d.settle === "refund" ? field("Date refunded", bound("doc", d.id, "refundDate", d.refundDate || "", { type: "date", rerender: true })) : "") +
    '</div><div class="lr-sub">' + (d.settle === "refund" ? "Refunded to the client." : "Taken off what the client owes.") + ' Press Save after changing a date.</div></div>';
  }
  var back = inv ? ["#/doc/" + encodeURIComponent(inv.id), "Invoice " + inv.number] : ["#/invoices", "Quotes & Invoices"];
  return '<div class="page-head no-print"><a class="back-link" href="' + back[0] + '">\u2190 ' + escapeHtml(back[1]) + '</a>' +
      '<h1 class="page-title">Credit note ' + escapeHtml(d.number) + '</h1>' + docStatusTag(d) +
      (d.refundDate ? '<span class="lr-sub">Refunded ' + fmtDate(d.refundDate) + '</span>' : "") + '</div>' +
    '<div class="btn-row doc-actions no-print">' + actions.join("") + '</div>' +
    editor + renderDocSheet(d, t);
}

/* The on-screen preview. Laid out the same way as the downloaded PDF
   (pdf.js), so what you see is what the client gets. */
function renderDocSheet(d, t) {
  var s = state.data.settings, isInv = d.kind === "invoice", isCr = d.kind === "credit";
  var against = isCr ? byId(state.data.invoices, d.invoiceId) : null;
  var from = [s.yourName && s.businessName ? s.yourName : ""].concat(String(s.address || "").split("\n"), [s.phone, s.email, s.website])
    .map(function (x) { return (x || "").trim(); }).filter(Boolean);
  var meta = isCr ? [["Credit Note Date", fmtDate(d.date)]].concat(against ? [["Against Invoice", against.number]] : [])
    : [[isInv ? "Invoice Date" : "Quote Date", fmtDate(d.date)], [isInv ? "Due Date" : "Valid Until", fmtDate(d.due)]];
  if (d.client.supplierRef) meta.push(["Supplier Ref", d.client.supplierRef]);
  if (s.vatRegistered && s.vatNumber) meta.push(["VAT No.", s.vatNumber]);
  var hasJob = !!(d.title || d.venue || d.jobDates || d.po);
  var lines = d.items.map(function (it) {
    return '<tr><td>' + escapeHtml(it.desc) + '</td><td class="num">' + escapeHtml(String(num(it.qty))) + '</td><td class="num">' + money(it.price) + '</td><td class="num">' + money(lineNet(it)) + '</td></tr>';
  }).join("");
  var bankCols = [["Account Name", s.accountName], ["Account Number", s.accountNumber], ["Sort Code", s.sortCode], ["Reference", d.number]].filter(function (c) { return c[1]; });
  var bank = !isCr && (isInv || s.showBankOnQuotes) && (s.accountNumber || s.sortCode) ?
    '<div class="ds-shade"><div class="ds-h">Payment Details' + (s.bankName ? " · " + escapeHtml(s.bankName) : "") + '</div><div class="ds-bank">' +
      bankCols.map(function (c) { return '<div><div class="ds-h">' + c[0] + '</div><div class="ds-v">' + escapeHtml(c[1]) + '</div></div>'; }).join("") + '</div></div>' : "";
  var terms = String(d.terms || "").replace(/\{days\}/g, String(d.termsDays || s.paymentTerms)).trim();
  var termsHtml = terms ? '<div class="ds-shade ds-terms"><div class="ds-h ds-h-lg">' + (isInv ? "Payment Terms &amp; Conditions" : "Terms &amp; Conditions") + '</div>' +
    terms.split("\n").map(function (p) {
      p = p.trim();
      if (!p) return '<div class="ds-gap"></div>';
      return '<div class="' + (isTermsHeading(p) ? "ds-th" : "ds-tp") + '">' + escapeHtml(p) + '</div>';
    }).join("") + '</div>' : "";
  return '<div class="doc-sheet">' +
    '<div class="ds-top">' +
      '<div class="ds-from">' + (s.logo ? '<img class="ds-logo" src="' + attr(s.logo) + '" alt="">' : "") +
        '<div><div class="ds-h">From</div><div class="ds-biz">' + escapeHtml(s.businessName || s.yourName || "Your business name") + '</div>' +
        '<div class="ds-dim pre">' + escapeHtml(from.join("\n")) + '</div></div></div>' +
      '<div class="ds-title"><div class="ds-kind">' + (isCr ? "CREDIT NOTE" : isInv ? "INVOICE" : "QUOTE") + '</div><div class="ds-no">' + escapeHtml(d.number) + '</div>' +
        meta.map(function (m) { return '<div class="ds-meta"><div class="ds-h">' + m[0] + '</div><div class="ds-v ds-v-lg">' + escapeHtml(m[1]) + '</div></div>'; }).join("") + '</div>' +
    '</div>' +
    '<div class="ds-boxes' + (hasJob ? "" : " one") + '">' +
      '<div class="ds-box"><div class="ds-h">' + (isCr ? "Credit To" : isInv ? "Bill To" : "Prepared For") + '</div>' +
        '<div class="ds-client">' + escapeHtml(d.client.name || "") + '</div>' +
        (d.client.email ? '<div class="ds-email">' + escapeHtml(d.client.email) + '</div>' : "") +
        '<div class="pre">' + escapeHtml(String(d.client.address || "").trim()) + '</div>' +
        (d.client.contact ? '<div class="ds-dim">Attn: ' + escapeHtml(d.client.contact) + '</div>' : "") + '</div>' +
      (hasJob ? '<div class="ds-box"><div class="ds-h">Job Details</div>' +
        (d.title ? '<div class="ds-job">' + escapeHtml(d.title) + '</div>' : "") +
        (d.venue ? '<div class="ds-venue">' + escapeHtml(d.venue) + '</div>' : "") +
        (d.jobDates ? '<div class="ds-dates">' + escapeHtml(d.jobDates) + '</div>' : "") +
        (d.po ? '<div class="ds-dates">PO: ' + escapeHtml(d.po) + '</div>' : "") + '</div>' : "") +
    '</div>' +
    (d.summary ? '<div class="ds-summary pre">' + escapeHtml(d.summary) + '</div>' : "") +
    '<div class="ds-h">Line Items</div>' +
    '<div class="ds-table"><table class="ds-lines"><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Unit Price</th><th class="num">Amount</th></tr></thead><tbody>' + lines + '</tbody></table></div>' +
    '<div class="ds-totals">' +
      '<div class="ds-trow"><span>Subtotal</span><b>' + money(t.net) + '</b></div>' +
      (d.vatRate ? '<div class="ds-trow"><span>VAT @ ' + num(d.vatRate) + '%</span><b>' + money(t.vat) + '</b></div>' : "") +
      '<div class="ds-grand"><span>' + (isCr ? "Total Credit" : isInv ? "Total Payable" : "Quote Total") + '</span><b>' + money(t.gross) + '</b></div>' +
    '</div>' +
    (isCr && d.status === "issued" ? '<div class="ds-shade"><div class="ds-h">' + escapeHtml(creditSettleText(d)) + '</div></div>' : "") +
    bank + termsHtml +
  '</div>';
}
