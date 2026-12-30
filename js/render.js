"use strict";

/* ============ Rendering ============ */
function render() {
  workByDateCache = null;
  var app = document.getElementById("app");
  if (!state.authed) {
    app.innerHTML = renderGate();
    attachGateEvents();
    return;
  }
  updateSummaryRange();
  var body = state.tab === "summary" ? renderSummary() : state.tab === "docs" ? renderDocuments() : state.tab === "calc" ? renderPayCalc() : state.tab === "expenses" ? renderExpenses() : state.tab === "settings" ? renderSettings() : state.tab === "leave" ? renderLeave() : renderLog();
  var t = currentTab();
  document.title = t.label + " \u00B7 " + APP_TITLE;
  var back = keyboardSpot();
  // Swapping the page out blurs the focused box, which fires its change
  // handler; render.busy tells those handlers not to touch the old page.
  render.busy = true;
  try { app.innerHTML = '<button type="button" class="skip-link">Skip to content</button>' +
    '<div class="shell' + (state.navOpen ? " nav-open" : "") + '">' + renderSidebar() +
    '<div class="nav-scrim" id="navScrim"></div>' +
    '<main class="main">' + renderMobileBar() + '<div class="main-inner">' +
      '<div class="page-header"><div><h1 class="page-h1">' + t.label + '</h1><div class="page-sub">' + t.sub + '</div></div>' + (state.tab === "summary" && state.entries.length ? '<button type="button" class="btn btn-primary add-shift" id="addShiftBtn">+ Add shift</button>' : "") + '</div>' +
      body + '</div></main>' + renderBottomNav() + '</div>'; } finally { render.busy = false; }
  attachEvents();
  fitTables();
  showPickedChips();
  if (back) back();
}
var APP_TITLE = document.title; // "DK Timesheet", or the trial copy's name

function toolsButton(label) {
  return '<button type="button" class="btn tools-btn" id="toolsBtn" aria-expanded="false" aria-controls="tools">' + label + navIcon("chevron") + '</button>';
}

// Marks tables that are wider than the screen, so their Edit/Delete column
// is pinned to the right edge (see .is-clipped in styles.css).
function fitTables() {
  var wraps = document.querySelectorAll(".log-table-wrap");
  for (var i = 0; i < wraps.length; i++) {
    var w = wraps[i];
    w.classList.remove("is-clipped");
    if (w.scrollWidth > w.clientWidth + 1) w.classList.add("is-clipped");
  }
}
window.addEventListener("resize", function () {
  clearTimeout(fitTables._t);
  fitTables._t = setTimeout(fitTables, 150);
});

function renderGate() {
  var busy = state.authBusy ? " disabled" : "";
  var msg = (state.authError ? '<div class="gate-error">' + escapeHtml(state.authError) + '</div>' : '') +
    (state.authInfo ? '<div class="gate-info">' + escapeHtml(state.authInfo) + '</div>' : '');
  var body;
  if (state.authChecking) {
    body = '<div class="gate-sub">Loading…</div>';
  } else if (onTwoStepScreen()) {
    body = renderTwoStepGate();
  } else if (state.authMode === "forgot") {
    body = '<div class="gate-sub">We’ll email you a link to set a new password.</div>' +
      '<form id="authForm" data-mode="forgot" novalidate>' +
        '<label class="auth-label" for="authEmail">Email</label>' +
        '<input type="email" id="authEmail" class="field-input auth-input" autocomplete="username" required>' +
        msg +
        '<button type="submit" class="btn btn-primary auth-submit"' + busy + '>' + (state.authBusy ? "Sending…" : "Send reset link") + '</button>' +
      '</form>' +
      '<button type="button" class="link-btn" id="authBack">Back to log in</button>';
  } else if (state.authMode === "reset") {
    body = '<div class="gate-sub">Choose a new password.</div>' +
      '<form id="authForm" data-mode="reset" novalidate>' +
        '<label class="auth-label" for="authNewPassword">New password</label>' +
        '<input type="password" id="authNewPassword" class="field-input auth-input" autocomplete="new-password" required>' +
        '<label class="auth-label" for="authConfirmPassword">Confirm new password</label>' +
        '<input type="password" id="authConfirmPassword" class="field-input auth-input" autocomplete="new-password" required>' +
        msg +
        '<button type="submit" class="btn btn-primary auth-submit"' + busy + '>' + (state.authBusy ? "Saving…" : "Save new password") + '</button>' +
      '</form>' +
      '<button type="button" class="link-btn" id="authBack">Back to log in</button>';
  } else {
    body = '<div class="gate-sub">Log in to continue</div>' +
      '<form id="authForm" data-mode="login" novalidate>' +
        '<label class="auth-label" for="authEmail">Email</label>' +
        '<input type="email" id="authEmail" class="field-input auth-input" autocomplete="username" required>' +
        '<label class="auth-label" for="authPassword">Password</label>' +
        '<input type="password" id="authPassword" class="field-input auth-input" autocomplete="current-password" required>' +
        msg +
        '<button type="submit" class="btn btn-primary auth-submit"' + busy + '>' + (state.authBusy ? "Logging in…" : "Log in") + '</button>' +
      '</form>' +
      '<button type="button" class="link-btn" id="authForgot">Forgot password?</button>';
  }
  return '' +
    '<div class="gate-wrap"><div class="card gate-card">' +
      '<div class="gate-brand"><span class="brand-badge">DK</span></div>' +
      '<div class="gate-mark">DK <span>Timesheet</span></div>' +
      body +
    '</div></div>';
}

/* ============ Layout: sidebar (shared look with DK Jobs) ============ */
var NAV_TABS = [
  { key: "summary", label: "Summary", group: "Timesheet", icon: "chart", mobile: "Summary", sub: "Hours and pay at a glance" },
  { key: "log", label: "All Data", group: "Timesheet", icon: "list", mobile: "All Data", sub: "Every day you've logged" },
  { key: "leave", label: "Holiday & TOIL", group: "Timesheet", icon: "calendar", mobile: "Holiday", sub: "Holiday allowance, bank holidays and TOIL" },
  { key: "docs", label: "Documents", group: "Timesheet", icon: "file", sub: "Payslips and paperwork" },
  { key: "calc", label: "Take-Home Pay", group: "Money", icon: "pound", sub: "What you'll actually take home" },
  { key: "expenses", label: "Expenses", group: "Money", icon: "receipt", sub: "Regular bills and subscriptions" },
  { key: "settings", label: "Settings", group: "Setup", icon: "gear", sub: "Date format, colours, tax and pay" }
];
var NAV_ICONS = {
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/>',
  pound: '<path d="M16 6.5A4 4 0 0 0 9 8.5V18M6 18h11M6 12.5h7"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  swap: '<path d="M7 7h13l-4-4M17 17H4l4 4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  logout: '<path d="M14 4h5v16h-5"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'
};
function navIcon(name) {
  return '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (NAV_ICONS[name] || "") + '</svg>';
}
function currentTab() {
  return NAV_TABS.filter(function (t) { return t.key === state.tab; })[0] || NAV_TABS[1];
}
function isDarkMode() {
  return document.documentElement.getAttribute("data-theme") === "dark" ||
    (!document.documentElement.hasAttribute("data-theme") && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
}
function renderSidebar() {
  var group = "";
  var links = NAV_TABS.map(function (t) {
    var head = t.group !== group ? '<div class="nav-group">' + t.group + '</div>' : "";
    group = t.group;
    return head + '<button type="button" class="nav-link' + (state.tab === t.key ? " active" : "") + '" data-tab="' + t.key + '"' + (state.tab === t.key ? ' aria-current="page"' : "") + '>' + navIcon(t.icon) + '<span>' + t.label + '</span></button>';
  }).join("");
  return '<aside class="sidebar" id="sideMenu">' +
      '<div class="side-brand"><span class="brand-badge">DK</span><span class="brand-text">DK Timesheet<small>v' + APP_VERSION + '</small></span></div>' +
      '<nav class="side-nav" aria-label="All pages">' + links + '</nav>' +
      '<div class="side-foot">' +
        '<a class="switch-app" href="' + escapeHtml(jobsAppUrl()) + '" title="Go to DK Jobs">' + navIcon("swap") + '<span>Open Jobs</span></a>' +
        '<div class="foot-row">' +
          '<span class="sync-pill" id="syncStatusPill" title="' + escapeHtml(state.user ? "Signed in as " + state.user.email : "Not connected") + '"><span class="sync-dot ' + state.syncStatus + '"></span><span class="sync-label">' + syncStatusLabel() + '</span></span>' +
          '<button class="icon-only" id="themeToggle" title="' + (isDarkMode() ? "Light mode" : "Dark mode") + '" aria-label="' + (isDarkMode() ? "Switch to light mode" : "Switch to dark mode") + '">' + navIcon(isDarkMode() ? "sun" : "moon") + '</button>' +
          '<button class="icon-only" id="logoutBtn" title="Log out" aria-label="Log out">' + navIcon("logout") + '</button>' +
        '</div>' +
      '</div>' +
    '</aside>';
}
// Phones: slim bar at the top (with the sync dot), tab bar at the bottom (same layout as Sky Spark).
function renderMobileBar() {
  return '<div class="mobile-bar"><span class="brand-badge sm">DK</span><span class="mobile-title">DK Timesheet</span>' +
    '<span class="sync-pill"><span class="sync-dot ' + state.syncStatus + '"></span><span class="sync-label">' + syncStatusLabel() + '</span></span>' +
    '<a class="icon-only" href="' + escapeHtml(jobsAppUrl()) + '" title="Open Jobs" aria-label="Open Jobs">' + navIcon("swap") + '</a></div>';
}
function renderBottomNav() {
  var onMain = false;
  var items = NAV_TABS.filter(function (t) { return t.mobile; }).map(function (t) {
    if (state.tab === t.key) onMain = true;
    return '<button type="button" class="bottom-link' + (state.tab === t.key ? " active" : "") + '" data-tab="' + t.key + '"' + (state.tab === t.key ? ' aria-current="page"' : "") + '>' + navIcon(t.icon) + '<span>' + t.mobile + '</span></button>';
  }).join("");
  return '<nav class="bottom-nav" aria-label="Main">' + items +
    '<button type="button" class="bottom-link' + (onMain ? "" : " active") + '" id="navOpenBtn" aria-expanded="' + !!state.navOpen + '" aria-controls="sideMenu">' + navIcon("menu") + '<span>More</span></button></nav>';
}

function docIcon(mime, filename) {
  var m = (mime || "").toLowerCase();
  var f = (filename || "").toLowerCase();
  if (m.indexOf("pdf") !== -1 || /\.pdf$/.test(f)) return "\uD83D\uDCC4";
  if (m.indexOf("image") !== -1 || /\.(png|jpe?g|gif|webp|heic)$/.test(f)) return "\uD83D\uDDBC\uFE0F";
  return "\uD83D\uDCCE";
}
function uniqueDocDates() {
  var set = {};
  state.documents.forEach(function (d) { if (d.entry_date) set[d.entry_date] = true; });
  return Object.keys(set).sort().reverse().map(function (dt) {
    return '<option value="' + dt + '"' + (state.docFilterDate === dt ? " selected" : "") + '>' + fmtDate(dt) + "</option>";
  }).join("");
}
function renderDocRow(doc) {
  var icon = docIcon(doc.mime_type, doc.filename);
  var dateLabel = doc.entry_date ? fmtDate(doc.entry_date) : "General";
  var uploadedDate = doc.uploaded_at ? doc.uploaded_at.slice(0, 10) : "";
  return '<div class="doc-row">' +
    '<div class="doc-icon">' + icon + '</div>' +
    '<div class="doc-main">' +
      '<div class="doc-name">' + escapeHtml(doc.filename) + '</div>' +
      '<div class="doc-meta">' + dateLabel + ' &middot; ' + formatBytes(doc.size_bytes) + ' &middot; added ' + (uploadedDate ? fmtDate(uploadedDate) : "") + '</div>' +
    '</div>' +
    '<div class="doc-actions">' +
      '<button class="icon-btn" data-doc-view="' + doc.id + '" aria-label="View ' + escapeHtml(doc.filename) + '">View</button>' +
      '<button class="icon-btn danger" data-doc-delete="' + doc.id + '" aria-label="Delete ' + escapeHtml(doc.filename) + '">Delete</button>' +
    '</div>' +
  '</div>';
}
function renderDocuments() {
  var docs = sortedDocuments().filter(function (d) {
    if (!state.docFilterDate) return true;
    if (state.docFilterDate === "__none__") return !d.entry_date;
    return d.entry_date === state.docFilterDate;
  });

  var filterBar = '<div class="log-toolbar">' +
    '<div class="btn-row"><b>' + state.documents.length + '</b> file' + (state.documents.length === 1 ? "" : "s") + '</div>' +
    '<div class="filters">' +
      '<select id="docDateFilter" class="field-input" aria-label="Show files for">' +
        '<option value="">All dates</option>' +
        '<option value="__none__"' + (state.docFilterDate === "__none__" ? " selected" : "") + '>General (no date)</option>' +
        uniqueDocDates() +
      '</select>' +
    '</div>' +
  '</div>';

  var uploadCard = '<div class="card doc-upload">' +
    '<div class="form-grid">' +
      '<div class="field full"><label for="docFile">File</label><input type="file" id="docFile"></div>' +
      '<div class="field"><label for="docDate">Link to a date (optional)</label><input type="date" class="field-input" id="docDate"></div>' +
      '<div class="field"><label for="docLabel">Label (optional)</label><input type="text" class="field-input" id="docLabel" placeholder="e.g. Fuel receipt…"></div>' +
    '</div>' +
    '<div class="btn-row"><button class="btn btn-primary" id="docUploadBtn"' + (state.docUploading ? " disabled" : "") + '>' + (state.docUploading ? "Uploading\u2026" : "Upload") + '</button></div>' +
  '</div>';

  if (!state.connected && !docs.length) {
    return filterBar + uploadCard + '<div class="card empty-state"><div class="big">No connection</div>Your documents show here once you\u2019re back online.</div>';
  }
  if (!docs.length) {
    return filterBar + uploadCard + '<div class="card empty-state"><div class="big">No documents' + (state.docFilterDate ? " match this filter" : "") + '</div>Upload receipts, call sheets, risk assessments or photos above.</div>';
  }

  var rows = docs.map(renderDocRow).join("");
  return filterBar + uploadCard + '<div class="card doc-list-wrap">' + rows + '</div>' +
    '<p class="footnote">Files are stored in your Supabase project. You need to be logged in to open them.</p>';
}

function readCalcState() {
  return {
    gross: state.calcGross || 0,
    region: state.calcRegion || "ew",
    pensionPct: state.calcPensionPct || 0,
    pensionMethod: state.calcPensionMethod || "none",
    loanPlan: state.calcLoanPlan || "",
    taxCode: (state.settings && state.settings.taxCode) || ""
  };
}
function renderCalcResults(vals) {
  if (!vals.gross || vals.gross <= 0) {
    return '<div class="card empty-state" style="padding:30px 20px;"><div class="big">Enter a gross annual pay above</div>The breakdown will appear here.</div>';
  }
  var r = computeTakeHome(vals);
  function row(label, annual) {
    return '<tr><td class="m-label c-full">' + label + '</td><td class="num" data-label="Annual">' + fmtPay(annual) + '</td><td class="num" data-label="Monthly">' + fmtPay(annual / 12) + '</td><td class="num" data-label="Weekly">' + fmtPay(annual / 52) + '</td></tr>';
  }
  var effectiveRate = r.gross > 0 ? ((r.incomeTax + r.ni) / r.gross * 100) : 0;
  return '' +
    '<div class="stat-grid">' +
      '<div class="card stat-card"><div class="stat-label">Take-home (annual)</div><div class="stat-value">' + fmtPay(r.net) + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">Take-home (monthly)</div><div class="stat-value" style="font-size:19px">' + fmtPay(r.net / 12) + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">Tax + NI rate</div><div class="stat-value" style="font-size:19px">' + effectiveRate.toFixed(1) + '%</div></div>' +
    '</div>' +
    '<div class="card month-table"><table class="cards"><thead><tr><th><span class="sr-only">Amount</span></th><th class="num">Annual</th><th class="num">Monthly</th><th class="num">Weekly</th></tr></thead><tbody>' +
      row("Gross pay", r.gross) +
      row("Income Tax", r.incomeTax) +
      row("National Insurance", r.ni) +
      (vals.loanPlan ? row("Student loan", r.loan) : "") +
      (vals.pensionMethod !== "none" ? row("Pension", r.pension) : "") +
    '</tbody><tfoot><tr style="font-weight:600;border-top:2px solid var(--line);"><td class="m-label c-full">Take-home pay</td><td class="num" data-label="Annual">' + fmtPay(r.net) + '</td><td class="num" data-label="Monthly">' + fmtPay(r.net / 12) + '</td><td class="num" data-label="Weekly">' + fmtPay(r.net / 52) + '</td></tr></tfoot></table></div>';
}
function renderRegionLoanPensionFields(vals) {
  var code = parseTaxCode(vals.taxCode), locked = code && code.valid;
  return '' +
    '<div class="field full"><label for="calcTaxCode">Tax code (optional)</label>' +
      '<input type="text" id="calcTaxCode" class="field-input tax-code-input" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="e.g. 1257L" value="' + escapeHtml(vals.taxCode) + '">' +
      '<div id="taxCodeHint" class="tax-code-hint' + (code && !code.valid ? " bad" : "") + '">' + escapeHtml(describeTaxCode(code)) + '</div>' +
    '</div>' +
    '<div class="field"><label for="calcRegion">Region' + (locked ? ' <span class="exp-muted">(set by tax code)</span>' : '') + '</label><select id="calcRegion" class="field-input"' + (locked ? " disabled" : "") + '>' +
      '<option value="ew"' + ((locked ? code.region : vals.region) !== "scotland" ? " selected" : "") + '>England / Wales / NI</option>' +
      '<option value="scotland"' + ((locked ? code.region : vals.region) === "scotland" ? " selected" : "") + '>Scotland</option>' +
    '</select></div>' +
    '<div class="field"><label for="calcLoanPlan">Student loan</label><select id="calcLoanPlan" class="field-input">' +
      '<option value="">None</option>' +
      '<option value="plan1"' + (vals.loanPlan === "plan1" ? " selected" : "") + '>Plan 1</option>' +
      '<option value="plan2"' + (vals.loanPlan === "plan2" ? " selected" : "") + '>Plan 2</option>' +
      '<option value="plan4"' + (vals.loanPlan === "plan4" ? " selected" : "") + '>Plan 4 (Scotland)</option>' +
      '<option value="plan5"' + (vals.loanPlan === "plan5" ? " selected" : "") + '>Plan 5</option>' +
      '<option value="postgrad"' + (vals.loanPlan === "postgrad" ? " selected" : "") + '>Postgraduate</option>' +
    '</select></div>' +
    '<div class="field"><label for="calcPensionMethod">Pension contribution</label><select id="calcPensionMethod" class="field-input">' +
      '<option value="none"' + (vals.pensionMethod === "none" ? " selected" : "") + '>None</option>' +
      '<option value="sacrifice"' + (vals.pensionMethod === "sacrifice" ? " selected" : "") + '>Salary sacrifice (reduces tax &amp; NI)</option>' +
      '<option value="netpay"' + (vals.pensionMethod === "netpay" ? " selected" : "") + '>Net pay / relief at source (reduces tax only, approx.)</option>' +
    '</select></div>' +
    '<div class="field"><label for="calcPensionPct">Pension %</label><input type="number" step="0.5" min="0" max="100" id="calcPensionPct" class="field-input" value="' + (vals.pensionPct || 0) + '"' + (vals.pensionMethod === "none" ? " disabled" : "") + '></div>';
}

function renderPayCalcAnnual() {
  var vals = readCalcState();
  var summaryTotal = summaryStats().totalPay;
  var inputs = '<div class="card calc-card">' +
    '<div class="form-grid">' +
      '<div class="field full"><label for="calcGross">Gross annual pay (\u00A3)</label><input type="number" step="0.01" min="0" id="calcGross" class="field-input" value="' + (vals.gross || "") + '" placeholder="e.g. 28000"></div>' +
      renderRegionLoanPensionFields(vals) +
    '</div>' +
    (summaryTotal > 0 ? '<div class="btn-row"><button class="btn btn-sm" id="calcUseSummary">Use Summary total pay (' + fmtPay(summaryTotal) + ')</button></div>' : "") +
  '</div>';

  return inputs + '<div id="calcResults">' + renderCalcResults(vals) + '</div>' +
    '<p class="footnote">Estimated using 2026/27 UK income tax, National Insurance and student loan rates. This annualises your pay, so if your hours vary month to month the actual PAYE deduction on any one payslip can differ from this. This isn\u2019t tax advice \u2014 check gov.uk or a tax professional for anything that matters financially.</p>';
}

function renderMonthlyTables(vals) {
  var rows = monthlyPayeBreakdown(vals);
  if (!rows.length) {
    return '<div class="card empty-state"><div class="big">No logged pay yet</div>Add entries in All Data first, then come back here.</div>';
  }
  var byYear = {};
  rows.forEach(function (r) { if (!byYear[r.taxYear]) byYear[r.taxYear] = []; byYear[r.taxYear].push(r); });

  var showLoan = !!vals.loanPlan;
  var showPension = vals.pensionMethod !== "none";

  var tablesHtml = Object.keys(byYear).sort().map(function (ty) {
    var yearRows = byYear[ty];
    var totalGross = 0, totalNet = 0;
    var body = yearRows.map(function (r) {
      totalGross += r.gross; totalNet += r.net;
      return '<tr><td class="m-label c-main">' + monthLabel(r.key) + '</td>' +
        '<td class="num" data-label="Gross">' + fmtPay(r.gross) + '</td>' +
        '<td class="num" data-label="Income Tax">' + fmtPay(r.incomeTax) + '</td>' +
        '<td class="num" data-label="NI">' + fmtPay(r.ni) + '</td>' +
        (showLoan ? '<td class="num" data-label="Loan">' + fmtPay(r.loan) + '</td>' : "") +
        (showPension ? '<td class="num" data-label="Pension">' + fmtPay(r.pension) + '</td>' : "") +
        '<td class="num c-end" data-label="Take-home">' + fmtPay(r.net) + '</td></tr>';
    }).join("");
    var colCount = 2 + (showLoan ? 1 : 0) + (showPension ? 1 : 0);
    return '<div class="section-title">Tax year ' + ty + '</div>' +
      '<div class="card month-table"><table class="cards"><thead><tr><th>Month</th><th class="num">Gross</th><th class="num">Income Tax</th><th class="num">NI</th>' +
      (showLoan ? '<th class="num">Loan</th>' : "") + (showPension ? '<th class="num">Pension</th>' : "") +
      '<th class="num">Take-home</th></tr></thead><tbody>' + body + '</tbody>' +
      '<tfoot><tr style="font-weight:600;border-top:2px solid var(--line);"><td class="m-label c-main">Total</td><td class="num" data-label="Gross">' + fmtPay(totalGross) + '</td><td colspan="' + colCount + '"></td><td class="num c-end" data-label="Take-home">' + fmtPay(totalNet) + '</td></tr></tfoot>' +
      '</table></div>';
  }).join("");

  return tablesHtml +
    '<p class="footnote">This mimics real PAYE: Income Tax builds up against your year-to-date pay and allowance across the tax year (April\u2013March), while National Insurance and student loan are worked out fresh each month on that month\u2019s own pay \u2014 same as your actual payslips. Each tax year uses its own rates (2022/23 to 2026/27), and your tax code is used for all of them. A negative tax figure in a month is a genuine in-year refund: it happens when a quiet month follows a busy one, because your built-up tax-free allowance has outpaced what you\u2019ve earned so far that year. Still an estimate \u2014 not a substitute for your payslips or a tax professional.</p>';
}

function renderPayCalcMonthly() {
  var vals = readCalcState();
  var controls = '<div class="card calc-card"><div class="form-grid">' + renderRegionLoanPensionFields(vals) + '</div></div>';
  return controls + '<div id="monthlyResults">' + renderMonthlyTables(vals) + '</div>';
}

function renderPayCalc() {
  var mode = state.calcMode || "annual";
  var modeToggle = '<div class="log-toolbar">' +
    '<div class="btn-row">' +
      '<button class="btn btn-sm' + (mode === "annual" ? " btn-primary" : "") + '" data-calc-mode="annual">Annual estimate</button>' +
      '<button class="btn btn-sm' + (mode === "monthly" ? " btn-primary" : "") + '" data-calc-mode="monthly">Month by month (from your log)</button>' +
    '</div>' +
  '</div>';
  return modeToggle + (mode === "monthly" ? renderPayCalcMonthly() : renderPayCalcAnnual());
}

function renderSummary() {
  if (!state.entries.length) return renderEmpty();
  var s = summaryStats();
  var rangeBar = renderRangeBar();

  if (!s.entryCount) {
    return rangeBar + '<div class="card empty-state" style="padding:40px 20px;">' +
      '<div class="big">No entries in this range</div>' +
      'Try a wider date range, or press All time to see everything.' +
    '</div>';
  }

  var barColors = { "Warehouse": "var(--t-warehouse)", "On Site": "var(--t-onsite)", "Holiday": "var(--t-holiday)", "Bank Holiday": "var(--t-bank)", "TOIL": "var(--t-toil)", "Sick": "var(--t-sick)" };

  var bars = ["Warehouse", "On Site", "Holiday", "Bank Holiday", "TOIL", "Sick"].map(function (t) {
    var pct = Math.round(s.breakdown[t] * 1000) / 10;
    return '<div class="bar-row">' +
      '<span class="bar-tag ' + TYPE_CLASS[t] + '">' + t + '</span>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + Math.min(pct,100) + '%;background:' + barColors[t] + '"></div></div>' +
      '<span class="bar-pct">' + pct.toFixed(1) + '%</span>' +
    '</div>';
  }).join("");

  var monthRows = s.monthKeys.filter(function (k) {
    var m = s.byMonth[k];
    return m.hours !== 0 || m.pay !== 0;
  }).map(function (k) {
    var m = s.byMonth[k];
    return '<tr class="' + (k === s.busiestKey ? "busiest" : "") + '">' +
      '<td class="m-label">' + monthLabel(k) + '</td>' +
      '<td class="num">' + fmtHoursFixed(m.hours) + '</td>' +
      '<td class="num">' + fmtPay(m.pay) + '</td>' +
    '</tr>';
  }).join("");

  return rangeBar +
    '<div class="stat-grid">' +
      '<div class="card stat-card"><div class="stat-label">Total hours logged</div><div class="stat-value">' + fmtHoursFixed(s.totalHours) + ' <small>hrs</small></div></div>' +
      '<div class="card stat-card"><div class="stat-label">Total pay</div><div class="stat-value">' + fmtPay(s.totalPay) + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">Busiest month</div><div class="stat-value" style="font-size:19px">' + (s.busiestKey ? monthLabel(s.busiestKey) : "\u2014") + '</div><div class="stat-sub">' + (s.busiestKey ? fmtPay(s.busiestPay) + " earned" : "") + '</div></div>' +
    '</div>' +
    '<div class="stat-grid">' +
      '<div class="card stat-card"><div class="stat-label">Average hours / month</div><div class="stat-value" style="font-size:19px">' + fmtHoursFixed(s.avgHours) + ' hrs</div></div>' +
      '<div class="card stat-card"><div class="stat-label">Average pay / month</div><div class="stat-value" style="font-size:19px">' + fmtPay(s.avgPay) + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">Days logged</div><div class="stat-value" style="font-size:19px">' + s.dayCount + '</div>' + (s.entryCount > s.dayCount ? '<div class="stat-sub">' + s.entryCount + ' entries (some days are split)</div>' : '') + '</div>' +
    '</div>' +
    renderToilCards() +
    '<div class="section-title">Day type breakdown</div>' +
    '<div class="card breakdown">' + bars + '</div>' +
    '<div class="section-title">Month by month</div>' +
    '<div class="card month-table"><table><thead><tr><th>Month</th><th class="num">Hours worked</th><th class="num">Pay</th></tr></thead><tbody>' + monthRows + '</tbody></table></div>' +
    '<p class="footnote">Months are calendar months (1st\u2013last day), grouped from whatever dates are in All Data \u2014 add or import entries and this updates on its own.</p>';
}

// TOIL balance: this year's, or all time if TOIL carries over (never the date range above).
function renderToilCards() {
  var year = todayIso().slice(0, 4), t = toilTotals(toilYearEntries(year));
  if (!t.earned && !t.used) return "";
  return '<div class="section-title">TOIL <span class="section-sub">time off in lieu \u00B7 ' + (toilCarriesOver() ? 'all time' : year) + '</span></div>' +
    '<div class="stat-grid">' +
      '<div class="card stat-card"><div class="stat-label">TOIL balance</div><div class="stat-value' + (t.balance < 0 ? " toil-neg" : "") + '">' + fmtToil(t.balance) + '</div><div class="stat-sub">' + (t.balance > 0 ? "Left to take" : t.balance < 0 ? "Taken more than banked" : "All taken") + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">Banked</div><div class="stat-value" style="font-size:19px">' + fmtToil(t.earned) + '</div><div class="stat-sub">Overtime kept as TOIL</div></div>' +
      '<div class="card stat-card"><div class="stat-label">Taken</div><div class="stat-value" style="font-size:19px">' + fmtToil(t.used) + '</div><div class="stat-sub">TOIL days</div></div>' +
    '</div>';
}

function renderRangeBar() {
  function isActive(name) {
    var range = summaryRange(name);
    return range.from === state.summaryFrom && range.to === state.summaryTo;
  }
  // Clear goes back to This year, so it only shows for another range.
  var hasRange = !!(state.summaryFrom || state.summaryTo) && !isActive("year");
  function presetBtn(name, label) {
    return '<button class="btn btn-sm' + (isActive(name) ? ' btn-primary' : '') + '" data-preset="' + name + '">' + label + '</button>';
  }
  return '' +
    '<div class="log-toolbar" style="margin-bottom:18px;">' +
      '<div class="btn-row scroll-row">' +
        presetBtn("year", "This year") +
        presetBtn("month", "This month") +
        presetBtn("quarter", "This quarter") +
        presetBtn("lastQuarter", "Last quarter") +
        presetBtn("all", "All time") +
      '</div>' +
      '<div class="filters">' +
        '<input type="date" id="sumFrom" class="field-input" aria-label="From" value="' + escapeHtml(state.summaryFrom) + '">' +
        '<span style="color:var(--ink-dim);font-size:13px;align-self:center;">to</span>' +
        '<input type="date" id="sumTo" class="field-input" aria-label="To" value="' + escapeHtml(state.summaryTo) + '">' +
        (hasRange ? '<button class="btn btn-sm" id="sumClear">Clear</button>' : '') +
      '</div>' +
    '</div>';
}

function renderEmpty() {
  return '<div class="card empty-state">' +
    '<div class="big">No entries logged yet</div>' +
    'Import your existing timesheet, or start logging days on the All Data tab.' +
    '<div class="btn-row">' +
      '<button class="btn btn-primary" id="emptyImport">Import spreadsheet</button>' +
      '<button class="btn" id="emptyTemplate">Download import template</button>' +
      '<button class="btn" id="emptyAdd">Add first entry</button>' +
    '</div>' +
  '</div>';
}

function renderLog() {
  var entries = filteredEntries();
  var months = monthOptions();
  var monthSelect = '<option value="">All months</option>' + months.map(function (k) {
    return '<option value="' + k + '"' + (state.filterMonth === k ? " selected" : "") + '>' + monthLabel(k) + '</option>';
  }).join("");

  var toolbar = '' +
    '<div class="log-toolbar">' +
      '<div class="btn-row has-tools">' +
        '<button class="btn btn-primary" id="addBtn">+ Add entry</button>' +
        toolsButton("Import &amp; export") + '<div class="tools" id="tools">' +
        '<button class="btn" id="importBtn">Import</button>' +
        '<button class="btn" id="templateBtn" title="A blank spreadsheet in the format Import reads">Import template</button>' +
        '<button class="btn" id="exportCsvBtn">Export CSV</button>' +
        '<button class="btn" id="exportXlsxBtn">Export Excel</button></div>' +
      '</div>' +
      '<div class="filters log-filters">' +
        '<select id="filterMonth" aria-label="Month">' + monthSelect + '</select>' +
        renderTypeFilter() +
        '<button class="btn btn-sm" id="sortBtn" aria-label="Sort by date, ' + (state.sortDir === "asc" ? "oldest" : "newest") + ' first">Date ' + (state.sortDir === "asc" ? "\u2191" : "\u2193") + '</button>' +
      '</div>' +
    '</div>';

  var copying = state.copyingId && state.entries.filter(function (e) { return e.id === state.copyingId; })[0];
  var formHtml = (state.adding ? renderEntryForm(null) : "") + (copying ? renderCopyForm(copying) : "");

  if (!state.entries.length && !state.adding) {
    return toolbar + renderEmpty();
  }

  var pages = logPages(entries);
  var pageEntries = logPageEntries();
  var selCount = entries.filter(function (e) { return isSelected(e.id); }).length;
  var pageSel = pageEntries.filter(function (e) { return isSelected(e.id); }).length;
  var allSelected = pageEntries.length > 0 && pageSel === pageEntries.length;
  var bulkBar = selCount > 0 ? renderBulkBar(selCount) : "";
  var pager = renderLogPager(pages);

  var rows = pageEntries.map(function (e) {
    if (state.editingId === e.id) return renderEntryFormRow(e);
    return renderRow(e);
  }).join("");

  return toolbar + bulkBar + formHtml + pager.replace('class="log-pager" aria-label="All Data pages"', 'class="log-pager log-pager-top" aria-label="All Data pages, top"') +
    '<div class="card log-table-wrap" id="logTable"><table class="log-table day-table"><thead><tr>' +
      '<th class="check-cell"><input type="checkbox" id="selectAllChk" aria-label="Select all on this page"' + (allSelected ? " checked" : "") + '><span class="card-only" aria-hidden="true">Select all on this page</span></th>' +
      '<th>Date</th><th>Start</th><th>End</th><th class="num">Break</th>' +
      '<th class="num">Hrs</th><th class="num center">Hrs worked</th><th class="num">Rate</th><th class="num">Pay</th>' +
      '<th>Type</th><th>Notes</th><th class="actions-col"></th>' +
    '</tr></thead><tbody>' + (rows || '<tr class="form-row"><td colspan="12" style="text-align:center;color:var(--ink-dim);padding:26px;">No entries match these filters.</td></tr>') + '</tbody></table></div>' +
    pager +
    '<p class="footnote">' + (pages.length > 1 ? LOG_PAGE_DAYS + ' days per page. ' : '') + entries.length + ' of ' + state.entries.length + ' entries match.</p>';
}

/* The Type filter: a button that opens a list of tick boxes. */
function renderTypeFilter() {
  var on = state.filterTypes, some = typeFilterOn();
  var label = !some ? "All types" : on.length === 1 ? on[0] : on.length + " types";
  function box(attrs, checked, text) {
    return '<label class="type-option"><input type="checkbox" ' + attrs + (checked ? " checked" : "") + '> ' + text + '</label>';
  }
  return '<div class="type-filter" id="typeFilter">' +
    '<button type="button" class="field-input type-filter-btn" id="typeFilterBtn" aria-expanded="' + (state.typeMenuOpen ? "true" : "false") + '" aria-controls="typeMenu" aria-label="Type: ' + (some ? on.join(", ") : label) + '">' +
      '<span>' + label + '</span>' + navIcon("chevron") + '</button>' +
    '<div class="type-menu" id="typeMenu" role="group" aria-label="Types to show"' + (state.typeMenuOpen ? "" : " hidden") + '>' +
      box('id="typeAll"', !some, "All types") +
      TYPES.map(function (t) { return box('data-type-filter="' + t + '"', on.indexOf(t) !== -1, t); }).join("") +
    '</div></div>';
}

/* Page buttons under (and over) All Data: ‹ 1 2 3 … 10 ›, plus the dates
   the page covers. Nothing when everything fits on one page. */
function renderLogPager(pages) {
  if (pages.length < 2) return "";
  var cur = state.logPage, n = pages.length, list = [];
  for (var i = 0; i < n; i++) {
    if (i === 0 || i === n - 1 || Math.abs(i - cur) <= 1 || n <= 7) list.push(i);
    else if (list[list.length - 1] !== "gap") list.push("gap");
  }
  var pg = pages[cur], a = pg[0].date, b = pg[pg.length - 1].date;
  var from = a < b ? a : b, to = a < b ? b : a;
  var btn = function (i, label, aria, disabled) {
    return '<button type="button" class="btn btn-sm pager-btn' + (i === cur && !aria ? " active" : "") + '" data-log-page="' + i + '"' +
      (aria ? ' aria-label="' + aria + '"' : ' aria-label="Page ' + (i + 1) + '"') +
      (i === cur && !aria ? ' aria-current="page"' : "") + (disabled ? " disabled" : "") + '>' + label + '</button>';
  };
  var older = state.sortDir === "desc";
  return '<nav class="log-pager" aria-label="All Data pages">' +
    '<div class="pager-btns">' +
      btn(cur - 1, "‹", older ? "Newer days" : "Earlier days", cur === 0) +
      list.map(function (i) { return i === "gap" ? '<span class="pager-gap">…</span>' : btn(i, String(i + 1)); }).join("") +
      btn(cur + 1, "›", older ? "Older days" : "Later days", cur === n - 1) +
    '</div>' +
    '<div class="pager-info">Page ' + (cur + 1) + ' of ' + n + ' · ' + fmtDate(from) + ' – ' + fmtDate(to) + '</div>' +
  '</nav>';
}

function renderBulkBar(selCount) {
  var typeOpts = typeOptionsHtml("");
  var summaryRow = '<div class="btn-row" style="justify-content:space-between;">' +
    '<div class="btn-row"><b>' + selCount + '</b> selected</div>' +
    '<div class="btn-row">' +
      (selCount === 1 ? '<button class="btn btn-sm" id="bulkCopy">Copy to other days</button>' : '') +
      '<button class="btn btn-sm" id="bulkEditToggle">' + (state.bulkEditOpen ? "Hide edit fields" : "Edit selected") + '</button>' +
      '<button class="btn btn-sm btn-danger" id="bulkDelete">Delete selected</button>' +
      '<button class="btn btn-sm btn-ghost" id="bulkClear">Clear selection</button>' +
    '</div>' +
  '</div>';

  if (!state.bulkEditOpen) {
    return '<div class="card bulk-bar">' + summaryRow + '</div>';
  }

  function fieldRow(id, label, inputHtml) {
    return '<div class="bulk-field-row">' +
      '<label class="bulk-field-check"><input type="checkbox" class="bulk-field-on" id="' + id + '_on"> ' + label + '</label>' +
      inputHtml.replace(' id="', ' aria-label="' + label + '" id="') +
    '</div>';
  }

  var fields = '' +
    fieldRow("bulkType", "Type", '<select id="bulkType" class="field-input" disabled>' + typeOpts + '<option value="__clear__">(clear type)</option></select>') +
    fieldRow("bulkRate", "Rate (\u00a3/hr)", '<input type="number" step="0.01" min="0" id="bulkRate" class="field-input" disabled>') +
    fieldRow("bulkStart", "Start", '<input type="time" id="bulkStart" class="field-input" disabled>') +
    fieldRow("bulkEnd", "End", '<input type="time" id="bulkEnd" class="field-input" disabled>') +
    fieldRow("bulkBreak", "Break (hh:mm)", '<input type="text" id="bulkBreak" class="field-input" autocomplete="off" placeholder="00:30" disabled>') +
    fieldRow("bulkNotes", "Notes", '<input type="text" id="bulkNotes" class="field-input" disabled>');

  return '<div class="card bulk-bar">' + summaryRow +
    '<div class="bulk-fields">' + fields + '</div>' +
    '<div class="btn-row" style="margin-top:10px;">' +
      '<button class="btn btn-primary btn-sm" id="bulkApplyFields">Apply to ' + selCount + ' entr' + (selCount === 1 ? "y" : "ies") + '</button>' +
    '</div>' +
  '</div>';
}

function renderRow(e) {
  var hours = computeHours(e), hw = computeHoursWorked(e), pay = computePay(e);
  var typeTag = e.type ? '<span class="tag ' + (TYPE_CLASS[e.type] || "tag-none") + '">' + escapeHtml(e.type) + '</span>' : '<span class="tag tag-none">\u2014</span>';
  var docCount = docsForDate(e.date).length;
  var docBadge = docCount > 0 ? ' <button class="doc-badge" data-goto-docs="' + e.date + '">\uD83D\uDCCE ' + docCount + '</button>' : '';
  // On a phone each day is a card: this line stands in for the time, hours and rate columns.
  var times = e.start || e.end ? (e.start || "?") + " \u2013 " + (e.end || "?") : "";
  var brk = parseFloat(e.breakHrs), rate = parseFloat(e.rate);
  var worked = [hw === null ? "" : fmtHours(hw) + " worked", isNaN(rate) ? "" : "\u00A3" + rate.toFixed(2) + "/hr", toilBanked(e) ? "+" + fmtHours(toilBanked(e)) + " TOIL" : ""].filter(Boolean).join(" \u00B7 ");
  return '<tr class="day-row" data-id="' + e.id + '">' +
    '<td class="check-cell"><input type="checkbox" class="row-check" data-id="' + e.id + '" aria-label="Select entry on ' + fmtDate(e.date) + '"' + (isSelected(e.id) ? " checked" : "") + '></td>' +
    '<td class="mono date-cell">' + fmtDate(e.date) + docBadge + '</td>' +
    '<td class="card-cell">' + (times ? '<div class="card-times">' + times + (brk ? '<small> \u00B7 ' + fmtHours(brk) + ' break</small>' : '') + '</div>' : '') + (worked ? '<div class="card-worked">' + worked + '</div>' : '') + '</td>' +
    '<td class="mono col-only">' + (e.start || "\u2014") + '</td>' +
    '<td class="mono col-only">' + (e.end || "\u2014") + '</td>' +
    '<td class="num col-only">' + (e.breakHrs === "" || e.breakHrs === undefined || e.breakHrs === null ? "\u2014" : fmtHours(parseFloat(e.breakHrs))) + '</td>' +
    '<td class="num col-only">' + fmtHours(hours) + '</td>' +
    '<td class="num center col-only">' + fmtHours(hw) + (toilBanked(e) ? '<div class="toil-badge">+' + fmtHours(toilBanked(e)) + ' TOIL</div>' : '') + '</td>' +
    '<td class="num col-only">' + (e.rate === "" || e.rate === undefined || e.rate === null || e.rate === "" ? "\u2014" : "\u00A3" + parseFloat(e.rate).toFixed(2)) + '</td>' +
    '<td class="num pay-cell">' + fmtPay(pay) + '</td>' +
    '<td class="type-cell">' + typeTag + '</td>' +
    '<td class="notes-cell" title="' + escapeHtml(e.notes || "") + '">' + escapeHtml(e.notes || "") + '</td>' +
    '<td class="actions-cell"><div class="row-actions">' +
      '<button class="icon-btn" data-edit="' + e.id + '" title="Edit" aria-label="Edit entry on ' + fmtDate(e.date) + '">Edit</button>' +
      '<button class="icon-btn" data-copy="' + e.id + '" title="Copy this shift to other days" aria-label="Copy entry on ' + fmtDate(e.date) + ' to other days">Copy</button>' +
    '</div></td>' +
  '</tr>';
}

function typeOptionsHtml(selected) {
  return '<option value=""' + (!selected ? " selected" : "") + '>\u2014</option>' + TYPES.map(function (t) {
    return '<option value="' + t + '"' + (selected === t ? " selected" : "") + '>' + t + '</option>';
  }).join("");
}

// The last shift you worked: Warehouse or On Site, up to today, so holiday
// booked ahead doesn't count.
function lastShift() {
  var last = null, today = todayIso();
  state.entries.forEach(function (e) {
    if (!isWorkDay(e) || !e.date || e.date > today) return;
    if (!last || e.date > last.date || (e.date === last.date && shiftOrder(last, e) < 0)) last = e;
  });
  return last;
}
// A new entry starts as today, with the times, break, type and rate of your last shift.
function newEntry() {
  var last = lastShift() || {}, brk = last.breakHrs, rate = parseFloat(last.rate) > 0 ? last.rate : state.lastRate || "";
  return {
    date: todayIso(), start: last.start || "", end: last.end || "", breakHrs: brk === undefined || brk === null ? "0.5" : brk,
    rate: rate, type: last.type || TYPES[0], notes: "", toilHrs: ""
  };
}
function renderEntryForm(existing) {
  var e = existing || newEntry();
  return '<div class="card entry-form" id="entryForm">' +
    '<div class="form-grid">' +
      '<div class="field"><label for="f_date">Date</label><input type="date" class="field-input" id="f_date" value="' + escapeHtml(e.date) + '"></div>' +
      '<div class="field"><label for="f_start">Start</label><input type="time" class="field-input" id="f_start" value="' + escapeHtml(e.start) + '"></div>' +
      '<div class="field"><label for="f_end">End</label><input type="time" class="field-input" id="f_end" value="' + escapeHtml(e.end) + '"></div>' +
      '<div class="field"><label for="f_break">Break (hh:mm)</label><input type="text" class="field-input" id="f_break" autocomplete="off" placeholder="00:30" value="' + escapeHtml(durationBox(e.breakHrs)) + '"></div>' +
      '<div class="field"><label for="f_rate">Rate (\u00A3/hr)</label><input type="number" step="0.01" min="0" class="field-input" id="f_rate" value="' + escapeHtml(e.rate) + '"></div>' +
      '<div class="field"><label for="f_type">Type</label><select id="f_type" class="field-input">' + typeOptionsHtml(e.type) + '</select></div>' +
      '<div class="field full"><label for="f_notes">Notes</label><input type="text" class="field-input" id="f_notes" value="' + escapeHtml(e.notes) + '" placeholder="Optional…"></div>' +
      // Long shifts past midnight: shown when the shift starts at 00:00 (see updateToilRow).
      '<div class="field full cont-field" id="contRow" hidden><label class="copy-check"><input type="checkbox" id="f_cont"' + (continuesShift(e) ? " checked" : "") + ' data-saved="' + escapeHtml(e.cont || "") + '"> Carries on from the day before (one long shift) — every hour of this part is overtime</label></div>' +
      // Shown when the shift goes over your normal day (see updateToilRow in events.js).
      '<div class="field full toil-field" id="toilRow" hidden><label>Overtime</label>' +
        '<div class="toil-line"><span id="toilInfo"></span>' +
          '<span class="toil-bank">Bank as TOIL <input type="text" class="field-input" id="f_toil" autocomplete="off" aria-label="Hours to bank as TOIL (hh:mm)" value="' + escapeHtml(durationBox(e.toilHrs)) + '" placeholder="00:00"></span>' +
          '<button type="button" class="btn btn-sm" id="toilNone">All paid</button><button type="button" class="btn btn-sm" id="toilAll">All as TOIL</button></div>' +
        '<div class="toil-split" id="toilSplit"></div></div>' +
    '</div>' +
    '<div class="form-preview" id="formPreview">' + formPreviewText(e, existing ? existing.id : "") + '</div>' +
    '<div class="btn-row">' +
      '<button class="btn btn-primary" id="saveEntry" data-existing-id="' + (existing ? existing.id : "") + '">' + (existing ? "Save changes" : "Add entry") + '</button>' +
      '<button class="btn btn-ghost" id="cancelEntry">Cancel</button>' +
      (existing ? '<button class="btn btn-ghost btn-danger form-delete" data-delete="' + existing.id + '">Delete entry</button>' : "") +
    '</div>' +
  '</div>';
}

/* ---------- Copy a shift to other days ---------- */
var WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function addDaysIso(iso, n) {
  var d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}
function shiftSummary(e) {
  var bits = [fmtDate(e.date)];
  if (e.start || e.end) bits.push((e.start || "?") + "\u2013" + (e.end || "?"));
  if (e.breakHrs !== "" && e.breakHrs !== undefined && e.breakHrs !== null) bits.push(fmtHours(parseFloat(e.breakHrs)) + " break");
  if (e.type) bits.push(e.type);
  return bits.join(" \u00B7 ");
}
function renderCopyForm(e) {
  var next = e.date ? addDaysIso(e.date, 1) : "";
  var dayBoxes = WEEKDAYS.map(function (d, i) {
    return '<label class="copy-day"><input type="checkbox" class="copy-dow" value="' + i + '" checked> ' + d + '</label>';
  }).join("");
  return '<div class="card entry-form copy-form" id="copyForm" data-id="' + e.id + '">' +
    '<div class="copy-title">Copy shift</div>' +
    '<div class="copy-source">' + escapeHtml(shiftSummary(e)) + '</div>' +
    '<div class="form-grid">' +
      '<div class="field"><label for="c_from">Copy to</label><input type="date" class="field-input" id="c_from" value="' + next + '"></div>' +
      '<div class="field"><label for="c_to">Until (optional, for a run of days)</label><input type="date" class="field-input" id="c_to" value=""></div>' +
      '<div class="field full copy-days" id="c_daysWrap" hidden><label>On these days</label><div class="copy-day-row">' + dayBoxes + '</div></div>' +
      '<div class="field full"><label class="copy-check"><input type="checkbox" id="c_skip" checked> Skip days that already have an entry</label>' +
        '<label class="copy-check"><input type="checkbox" id="c_notes" checked> Copy the notes too</label></div>' +
    '</div>' +
    '<div class="form-preview" id="copyPreview"></div>' +
    '<div class="btn-row">' +
      '<button class="btn btn-primary" id="copySave">Copy</button>' +
      '<button class="btn btn-ghost" id="copyCancel">Cancel</button>' +
    '</div>' +
  '</div>';
}

function renderEntryFormRow(e) {
  return '<tr class="form-row"><td colspan="12" style="padding:0;border-bottom:none;">' + renderEntryForm(e) + '</td></tr>';
}

function formPreviewText(e, existingId) {
  var hours = computeHours(e), hw = computeHoursWorked(e), pay = computePay(e);
  // A new entry is filled in for you, so say if that day has one already.
  var same = existingId === "" && e.date ? state.entries.filter(function (x) { return x.date === e.date; }) : [];
  var out = (same.length ? '<div class="form-note">Already logged for this day: ' + same.map(function (x) {
    return escapeHtml([x.start || x.end ? (x.start || "?") + "\u2013" + (x.end || "?") : "", x.type].filter(Boolean).join(" ") || "an entry");
  }).join(", ") + '. This adds another.</div>' : "") + '<span class="fp">Hours: <b>' + fmtHours(hours) + '</b></span> <span class="fp">Worked: <b>' + fmtHours(hw) + '</b></span> <span class="fp">Pay: <b>' + fmtPay(pay) + '</b></span>';
  var clocks = clockChangeNote(e);
  if (clocks) out += '<div class="form-note">' + clocks + '</div>';
  if (e.type === "TOIL") {
    // Balance left after this TOIL day (not counting the entry being edited twice).
    var others = state.entries.filter(function (x) { return x.id !== existingId; });
    var left = toilTotals(toilYearEntries((e.date || todayIso()).slice(0, 4), others)).balance - toilUsed(e);
    out += '<br>Uses <b>' + fmtToil(toilUsed(e)) + '</b> of TOIL \u00B7 balance after: <b' + (left < 0 ? ' class="toil-neg"' : '') + '>' + fmtToil(left) + '</b>';
  }
  return out;
}

function readFormValues() {
  var saveBtn = document.getElementById("saveEntry");
  return {
    id: saveBtn ? saveBtn.getAttribute("data-existing-id") || "" : "",
    date: document.getElementById("f_date").value,
    start: document.getElementById("f_start").value,
    end: document.getElementById("f_end").value,
    breakHrs: parseDuration(document.getElementById("f_break").value, true),
    rate: document.getElementById("f_rate").value,
    type: document.getElementById("f_type").value,
    notes: document.getElementById("f_notes").value.trim(),
    toilHrs: document.getElementById("f_toil") ? parseDuration(document.getElementById("f_toil").value) : "",
    cont: readContValue()
  };
}
// "" = work it out automatically; "yes"/"no" only when the tick box differs
// from what would be spotted automatically.
function readContValue() {
  var box = document.getElementById("f_cont");
  if (!box) return "";
  var row = document.getElementById("contRow");
  var probe = {
    id: (document.getElementById("saveEntry") || { getAttribute: function () { return ""; } }).getAttribute("data-existing-id") || "",
    date: document.getElementById("f_date").value, start: document.getElementById("f_start").value,
    type: document.getElementById("f_type").value
  };
  if (row && row.hidden && !box.checked) return "";
  var auto = autoContinues(probe);
  return box.checked === auto ? "" : (box.checked ? "yes" : "no");
}
