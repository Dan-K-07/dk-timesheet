"use strict";

/* =====================================================================
   DK Jobs - page shell, Home dashboard, Jobs list and Job page.
   ===================================================================== */

var TABS = [
  { key: "home", label: "Home", group: "Work", icon: "home", mobile: "Home" },
  { key: "jobs", label: "Jobs", group: "Work", icon: "briefcase", mobile: "Jobs" },
  { key: "calendar", label: "Calendar", group: "Work", icon: "calendar", mobile: "Calendar" },
  { key: "clients", label: "Clients", group: "Work", icon: "users" },
  { key: "invoices", label: "Quotes & Invoices", group: "Money", icon: "file", mobile: "Invoices" },
  { key: "expenses", label: "Expenses", group: "Money", icon: "receipt" },
  { key: "mileage", label: "Mileage", group: "Money", icon: "car" },
  { key: "reports", label: "Reports", group: "Money", icon: "chart" },
  { key: "prices", label: "Price List", group: "Setup", icon: "tag" },
  { key: "settings", label: "Settings", group: "Setup", icon: "gear" }
];

/* Simple line icons (24x24, drawn with the current text colour). */
var ICONS = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M3 13h18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.6c2.6.2 4.4 1.9 5 4.9"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  car: '<path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="13" r="1"/><circle cx="16.5" cy="13" r="1"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  bin: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  swap: '<path d="M7 7h13l-4-4M17 17H4l4 4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  logout: '<path d="M14 4h5v16h-5"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  pound: '<path d="M16 6.5A4 4 0 0 0 9 8.5V18M6 18h11M6 12.5h7"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><rect x="8" y="13" width="8" height="5" rx="1"/>',
  warn: '<path d="M12 3.5L2.5 20h19z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.3" r="0.6" fill="currentColor"/>'
};
function icon(name, cls) {
  return '<svg class="ico' + (cls ? " " + cls : "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || "") + '</svg>';
}

/* ---------- Routing (#/jobs/J0001 style links so Back works) ---------- */
function readRoute() {
  var parts = (location.hash || "").replace(/^#\/?/, "").split("/");
  var tab = parts[0] || "home";
  if (tab === "doc") return { tab: "doc", id: decodeURIComponent(parts[1] || "") };
  if (!TABS.some(function (t) { return t.key === tab; })) tab = "home";
  // A third part opens a sub-page, e.g. #/clients/c1/statement.
  return { tab: tab, id: parts[1] ? decodeURIComponent(parts[1]) : null, sub: parts[2] ? decodeURIComponent(parts[2]) : null };
}
function go(tab, id) { guardLeave(function () { goNow(tab, id); }); }
// Move page without asking (only once any unsaved changes are dealt with).
function goNow(tab, id) { navTo("#/" + tab + (id ? "/" + encodeURIComponent(id) : "")); }
var navAllowed = false, currentHash = location.hash;
function navTo(h) {
  if (location.hash === h) { state.route = readRoute(); render(); return; }
  navAllowed = true;
  location.hash = h;
}
window.addEventListener("hashchange", function () {
  // Browser Back/Forward with unsaved changes: stay put and ask first.
  if (!navAllowed && hasChanges()) {
    var wanted = location.hash;
    history.replaceState(null, "", currentHash || "#/home");
    showLeaveModal(function () { navTo(wanted); });
    return;
  }
  navAllowed = false;
  currentHash = location.hash;
  state.route = readRoute();
  // A new job/client you never typed into is dropped when you move on.
  if (state.newRecord && !(state.route.tab === state.newRecord.tab && state.route.id === state.newRecord.id)) discardChanges();
  state.navOpen = false;
  state.expAdding = state.mileAdding = state.clientAdding = state.productAdding = false;
  state.expEditingId = state.mileEditingId = state.clientEditingId = state.productEditingId = null;
  state.formKey = null;
  state.clientEditing = !!state.pendingClientEdit; state.pendingClientEdit = false;
  state.projectNaming = false;
  var pending = state.pendingForm; state.pendingForm = null;
  render();
  window.scrollTo(0, 0);
});
// Links (sidebar, back links, Open Timesheet) ask first if there are unsaved changes.
document.addEventListener("click", function (ev) {
  var a = ev.target.closest("a[href]");
  if (!a || a.target === "_blank" || a.hasAttribute("download") || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button) return;
  var href = a.getAttribute("href");
  if (/^(mailto:|tel:|https?:)/.test(href) || !hasChanges()) return;
  ev.preventDefault(); ev.stopPropagation();
  showLeaveModal(function () { if (href.charAt(0) === "#") navTo(href); else location.href = a.href; });
}, true);
// Closing the tab or reloading: the browser shows its own warning.
window.addEventListener("beforeunload", function (ev) {
  if (state.authed && hasChanges()) { ev.preventDefault(); ev.returnValue = ""; }
});

/* ---------- Unsaved changes: popup and save bar ---------- */
// Runs proceed() straight away, or after asking if there are unsaved changes.
function guardLeave(proceed) {
  if (hasChanges()) showLeaveModal(proceed); else proceed();
}
function showLeaveModal(proceed) {
  showModal({
    icon: "warn", title: "Unsaved Changes", text: "You have unsaved changes. What would you like to do?",
    buttons: [
      { label: icon("save") + " Save &amp; Leave", cls: "modal-primary", run: function () {
        return saveAll().then(function (ok) { if (ok) proceed(); return ok; });
      } },
      { label: "Leave Without Saving", cls: "modal-danger", run: function () { discardChanges(); proceed(); } },
      { label: "Cancel - Keep Editing", cls: "modal-neutral" }
    ]
  });
}
// A small popup. Each button's run() can return false (or a promise of
// false) to keep the popup open.
function showModal(opts) {
  var host = document.getElementById("modal");
  // The page behind can't be reached while a popup is open, and afterwards the
  // keyboard goes back to the button that opened it.
  if (!modalOpen()) host._back = keyboardSpot();
  document.getElementById("app").inert = true;
  host.innerHTML = '<div class="modal-scrim"><div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalTitle">' +
    (opts.icon ? '<div class="modal-icon ' + opts.icon + '">' + icon(opts.icon) + '</div>' : "") +
    '<h2 class="modal-title" id="modalTitle">' + escapeHtml(opts.title) + '</h2>' +
    (opts.text ? '<p class="modal-text">' + escapeHtml(opts.text) + '</p>' : "") +
    (opts.body || "") +
    '<div class="modal-btns">' + opts.buttons.map(function (b, i) {
      return '<button type="button" class="modal-btn ' + (b.cls || "modal-neutral") + '" data-modal-btn="' + i + '">' + b.label + '</button>';
    }).join("") + '</div></div></div>';
  var busy = false;
  host.querySelectorAll("[data-modal-btn]").forEach(function (el) {
    el.addEventListener("click", function () {
      if (busy) return;
      var b = opts.buttons[parseInt(el.getAttribute("data-modal-btn"), 10)];
      busy = true;
      Promise.resolve(b.run ? b.run() : true).then(function (ok) { busy = false; if (ok !== false) closeModal(); });
    });
  });
  host.querySelectorAll("input").forEach(function (inp) {
    inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); host.querySelector("[data-modal-btn]").click(); } });
  });
  host._dismiss = opts.onDismiss || null;
  var scrim = host.querySelector(".modal-scrim");
  scrim.addEventListener("click", function (ev) { if (ev.target === ev.currentTarget) dismissModal(); });
  // Once you've filled something in, only the popup's own buttons close it.
  ["input", "change"].forEach(function (t) { scrim.addEventListener(t, function () { scrim.setAttribute("data-typed", "1"); }); });
  var first = host.querySelector(opts.focus || ".modal-btn"); if (first) first.focus();
}
function closeModal() {
  var host = document.getElementById("modal"), back = host._back;
  host._dismiss = host._back = null; host.innerHTML = "";
  document.getElementById("app").inert = false;
  if (back) back();
}
// Closed without pressing a button (clicked outside, or Escape): lets a popup tidy up.
function dismissModal() {
  var host = document.getElementById("modal"), f = host._dismiss;
  if (host.querySelector(".modal-scrim[data-typed]")) { toast("Save or cancel this first."); return; }
  closeModal(); if (f) f();
}
function modalOpen() { return !!document.querySelector("#modal .modal-scrim"); }

// Pages where you type things in get a Save bar along the bottom.
function editablePage() {
  var r = state.route;
  if (r.tab === "clients" && r.sub === "statement") return false; // read-only: nothing to save
  if (r.tab === "jobs" || r.tab === "clients") return !!r.id;
  if (r.tab === "doc") { var d = byId(state.data.invoices, r.id); return !!d && d.status === "draft"; }
  return r.tab === "prices" || r.tab === "settings";
}
function renderSaveBar() {
  return '<div class="save-bar" id="saveBar"><div class="save-bar-inner">' +
    '<span class="save-msg"><span class="save-dot"></span><span id="saveMsg"></span></span>' +
    '<div class="btn-row">' + btn("Discard", "discard", { cls: "btn-ghost" }) + btn(icon("save") + " Save", "save", { cls: "btn-primary" }) + '</div>' +
  '</div></div>';
}
// Light-touch refresh of the bar while you type (no full redraw).
var saveBarFrame = 0;
function updateSaveBar() {
  if (!saveBarFrame) saveBarFrame = requestAnimationFrame(function () { saveBarFrame = 0; paintSaveBar(); });
}
function paintSaveBar() {
  var bar = document.getElementById("saveBar");
  if (!bar) return;
  var dirty = hasChanges();
  bar.classList.toggle("dirty", dirty);
  bar.classList.toggle("hidden", !dirty && !editablePage());
  document.getElementById("saveMsg").textContent = dirty ? "Unsaved changes" : "All changes saved";
  bar.querySelectorAll("button").forEach(function (b) { b.disabled = !dirty; });
}

/* ---------- Small builders ---------- */
function attr(s) { return escapeHtml(s === undefined || s === null ? "" : s); }
// An input that writes straight into the data as you type.
// kind: "job", "client", "product", "settings", "doc", or a sub-list
// ("job-items", "job-dates", "job-todos", "doc-items") with sub = row id.
function bound(kind, id, field, value, opts) {
  opts = opts || {};
  var type = opts.type || "text";
  var a = ' data-bind="' + kind + '" data-id="' + attr(id) + '" data-field="' + field + '"' +
    (opts.sub ? ' data-sub="' + attr(opts.sub) + '"' : "") +
    (opts.num ? ' data-num="1"' : "") + (opts.rerender ? ' data-rerender="1"' : "") +
    (opts.placeholder ? ' placeholder="' + attr(opts.placeholder) + '"' : "") +
    (opts.label ? ' aria-label="' + attr(opts.label) + '"' : "") +
    (opts.extra || "");
  var cls = "field-input" + (opts.cls ? " " + opts.cls : "");
  if (type === "textarea") return '<textarea class="' + cls + '"' + a + ' rows="' + (opts.rows || 3) + '">' + escapeHtml(value) + '</textarea>';
  if (type === "checkbox") return '<input type="checkbox"' + a + (value ? " checked" : "") + '>';
  if (type === "select") {
    return '<select class="' + cls + '"' + a + '>' + opts.options.map(function (o) {
      var v = typeof o === "object" ? o.value : o, l = typeof o === "object" ? o.label : o;
      return '<option value="' + attr(v) + '"' + (String(v) === String(value === undefined || value === null ? "" : value) ? " selected" : "") + '>' + escapeHtml(l) + '</option>';
    }).join("") + '</select>';
  }
  var extra = type === "email" ? ' autocomplete="email" spellcheck="false"' : type === "tel" ? ' autocomplete="tel"' : "";
  return '<input type="' + type + '" class="' + cls + '"' + a + ' value="' + attr(value) + '"' + (opts.num ? ' step="any" inputmode="decimal"' : "") + extra + '>';
}
/* The label is tied to the box inside, so tapping the label puts the cursor
   in the box (and screen readers read it out). Boxes without an id get one. */
function field(label, inner, cls) {
  var forId = "";
  var m = /<(input|select|textarea)\b[^>]*>/.exec(inner);
  if (m && !/type="(checkbox|radio|hidden|file)"/.test(m[0])) {
    var idm = /\sid="([^"]+)"/.exec(m[0]);
    if (idm) forId = idm[1];
    else {
      forId = "fld" + (++field.n);
      inner = inner.slice(0, m.index) + m[0].replace(/^<(\w+)/, '<$1 id="' + forId + '"') + inner.slice(m.index + m[0].length);
    }
  }
  return '<div class="field' + (cls ? " " + cls : "") + '"><label' + (forId ? ' for="' + forId + '"' : "") + '>' + escapeHtml(label) + '</label>' + inner + '</div>';
}
field.n = 0;
function btn(label, action, opts) {
  opts = opts || {};
  return '<button type="button" class="btn ' + (opts.cls || "") + '" data-action="' + action + '"' +
    (opts.id ? ' data-id="' + attr(opts.id) + '"' : "") + (opts.extra || "") + (opts.disabled ? " disabled" : "") + '>' + label + '</button>';
}
// Phones: import and export sit behind this. It opens the box with id "tools".
function toolsButton(label) {
  return btn(label + icon("chevron"), "tools-toggle", { cls: "tools-btn", extra: ' aria-expanded="false" aria-controls="tools"' });
}
function statusTag(s) {
  var cls = { "Potential": "st-potential", "Pencilled": "st-pencilled", "Confirmed": "st-confirmed", "Awaiting Payment": "st-awaiting", "Completed": "st-completed", "Cancelled": "st-cancelled" }[s] || "st-potential";
  return '<span class="tag ' + cls + '">' + escapeHtml(s || "Potential") + '</span>';
}
function docStatusTag(d) {
  if (d.kind === "credit") return '<span class="tag ' + (d.status === "issued" ? "ds-credit" : "ds-" + d.status) + '">' + escapeHtml(invoiceStatusText(d)) + '</span>';
  if (isCredited(d)) return '<span class="tag ds-credit">Credited</span>';
  if (d.kind === "quote") {
    var q = { draft: "Draft", sent: "Sent", accepted: "Accepted", declined: "Declined", void: "Void" }[d.status] || d.status;
    return '<span class="tag ds-' + d.status + '">' + q + '</span>';
  }
  if (isOverdue(d)) return '<span class="tag ds-overdue">Overdue</span>';
  var l = { draft: "Draft", sent: "Sent", paid: "Paid", void: "Void" }[d.status] || d.status;
  return '<span class="tag ds-' + d.status + '">' + l + '</span>';
}
function clientOptions(includeBlank) {
  var opts = includeBlank ? [{ value: "", label: "— Choose client —" }] : [];
  return opts.concat(state.data.clients.slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); })
    .map(function (c) { return { value: c.id, label: c.name || "(no name)" }; }));
}
function jobOptions(blankLabel) {
  var jobs = state.data.jobs.slice().sort(function (a, b) { var x = jobStartDate(a), y = jobStartDate(b); return x < y ? 1 : x > y ? -1 : 0; });
  return [{ value: "", label: blankLabel || "— No job —" }].concat(jobs.map(function (j) {
    return { value: j.id, label: jobLabel(j) + (jobStartDate(j) ? " (" + fmtDate(jobStartDate(j)) + ")" : "") };
  }));
}
function yearSelect(id, value) {
  return '<select class="field-input year-select" aria-label="Tax year" id="' + id + '">' + yearsWithData().map(function (y) {
    return '<option value="' + y + '"' + (y === value ? " selected" : "") + '>Tax year ' + taxYearLabel(y) + '</option>';
  }).join("") + '</select>';
}
function emptyBlock(title, text, actionHtml) {
  return '<div class="card empty-state"><div class="big">' + escapeHtml(title) + '</div><div>' + escapeHtml(text) + '</div>' +
    (actionHtml ? '<div class="btn-row">' + actionHtml + '</div>' : "") + '</div>';
}

/* ---------- Shell ---------- */
function render() {
  var app = document.getElementById("app");
  if (!state.authed) { app.innerHTML = renderGate(); attachGateEvents(); return; }
  var r = state.route, body;
  switch (r.tab) {
    case "jobs": body = r.id ? renderJobPage(r.id) : renderJobs(); break;
    case "clients": body = renderClients(); break;
    case "calendar": body = renderCalendar(); break;
    case "invoices": body = renderInvoices(); break;
    case "doc": body = renderDocPage(r.id); break;
    case "expenses": body = renderExpenses(); break;
    case "mileage": body = renderMileage(); break;
    case "reports": body = renderReports(); break;
    case "prices": body = renderPrices(); break;
    case "settings": body = renderSettings(); break;
    default: body = renderHome();
  }
  var SUBS = { jobs: "Every booking, from pencil to paid", calendar: "Your work, month by month", clients: "Who you work for", invoices: "Quotes, invoices and what you're owed",
    expenses: "Business costs and receipts", mileage: "Business journeys at HMRC rates", reports: "Figures for your tax return and MTD updates",
    prices: "Your rates, ready to drop onto a job", settings: "Your details, invoices, tax and mileage" };
  if ((!r.id || r.tab === "calendar") && SUBS[r.tab]) {
    var t = TABS.filter(function (x) { return x.key === r.tab; })[0];
    body = pageHeader(t.label, SUBS[r.tab]) + body;
  }
  document.title = pageTitle(r);
  var back = keyboardSpot();
  app.innerHTML = '<button type="button" class="skip-link">Skip to content</button>' +
    '<div class="shell' + (state.navOpen ? " nav-open" : "") + '">' + renderSidebar() +
    '<div class="nav-scrim" data-action="nav-close"></div>' +
    '<main class="main">' + renderMobileBar() + '<div class="main-inner">' + body + '</div>' + renderSaveBar() + '</main>' + renderBottomNav() + '</div>';
  rememberForm();
  paintSaveBar();
  showPickedChips();
  if (back) back();
  if (r.tab === "doc" || r.sub === "statement") loadPdfMaker(); // ready for the Download button
}

var APP_TITLE = document.title; // "DK Jobs", or the trial copy's name
// What the browser tab says: the job, client or invoice you're on, else the page.
function pageTitle(r) {
  var it = !r.id ? null : r.tab === "jobs" ? jobById(r.id) : r.tab === "clients" ? byId(state.data.clients, r.id) : r.tab === "doc" ? byId(state.data.invoices, r.id) : null;
  var t = TABS.filter(function (x) { return x.key === r.tab; })[0];
  return ((it && (r.tab === "jobs" ? jobLabel(it) : r.tab === "doc" ? it.number : it.name)) || (t ? t.label : "Invoice")) + " \u00B7 " + APP_TITLE;
}

function renderGate() {
  var busy = state.authBusy ? " disabled" : "";
  var body = state.authChecking ? '<div class="gate-sub">Loading…</div>' : onTwoStepScreen() ? renderTwoStepGate() :
    '<div class="gate-sub">Log in with your DK Timesheet account</div>' +
    '<form id="authForm" novalidate>' +
      '<label class="auth-label" for="authEmail">Email</label>' +
      '<input type="email" id="authEmail" class="field-input auth-input" autocomplete="username" required>' +
      '<label class="auth-label" for="authPassword">Password</label>' +
      '<input type="password" id="authPassword" class="field-input auth-input" autocomplete="current-password" required>' +
      (state.authError ? '<div class="gate-error">' + escapeHtml(state.authError) + '</div>' : "") +
      '<button type="submit" class="btn btn-primary auth-submit"' + busy + '>' + (state.authBusy ? "Logging in…" : "Log in") + '</button>' +
    '</form>' +
    '<a class="link-btn" href="' + attr(timesheetAppUrl()) + '">Forgot password? Reset it from the timesheet</a>';
  return '<div class="gate-wrap"><div class="card gate-card"><div class="gate-brand"><span class="brand-badge">DK</span></div><div class="gate-mark">DK <span>Jobs</span></div>' + body + '</div></div>';
}

function isDarkMode() {
  return document.documentElement.getAttribute("data-theme") === "dark" ||
    (!document.documentElement.hasAttribute("data-theme") && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
}
function renderSidebar() {
  var cur = state.route.tab === "doc" ? "invoices" : state.route.tab, group = "";
  var links = TABS.map(function (t) {
    var head = t.group !== group ? '<div class="nav-group">' + t.group + '</div>' : "";
    group = t.group;
    return head + '<a class="nav-link' + (cur === t.key ? " active" : "") + '"' + (cur === t.key ? ' aria-current="page"' : "") + ' href="#/' + t.key + '">' + icon(t.icon) + '<span>' + t.label + '</span></a>';
  }).join("");
  return '<aside class="sidebar" id="sideMenu">' +
      '<a class="side-brand" href="#/home"><span class="brand-badge">DK</span><span class="brand-text">DK Jobs<small>v' + JOBS_VERSION + '</small></span></a>' +
      '<nav class="side-nav" aria-label="All pages">' + links + '</nav>' +
      '<div class="side-foot">' +
        '<a class="switch-app" href="' + attr(timesheetAppUrl()) + '" title="Go to DK Timesheet">' + icon("swap") + '<span>Open Timesheet</span></a>' +
        '<div class="foot-row">' +
          '<span class="sync-pill" id="syncStatusPill" title="' + attr(state.user ? "Signed in as " + state.user.email : "Not connected") + '"><span class="sync-dot ' + state.syncStatus + '"></span><span class="sync-label">' + syncStatusLabel() + '</span></span>' +
          '<button class="icon-only" data-action="theme" title="' + (isDarkMode() ? "Light mode" : "Dark mode") + '" aria-label="' + (isDarkMode() ? "Switch to light mode" : "Switch to dark mode") + '">' + icon(isDarkMode() ? "sun" : "moon") + '</button>' +
          '<button class="icon-only" data-action="logout" title="Log out" aria-label="Log out">' + icon("logout") + '</button>' +
        '</div>' +
      '</div>' +
    '</aside>';
}
// Phones: slim bar at the top (with the sync dot), tab bar at the bottom (same layout as Sky Spark).
function renderMobileBar() {
  return '<div class="mobile-bar"><span class="brand-badge sm">DK</span><span class="mobile-title">DK Jobs</span>' +
    '<span class="sync-pill"><span class="sync-dot ' + state.syncStatus + '"></span><span class="sync-label">' + syncStatusLabel() + '</span></span>' +
    '<a class="icon-only" href="' + attr(timesheetAppUrl()) + '" title="Open Timesheet" aria-label="Open Timesheet">' + icon("swap") + '</a></div>';
}
function renderBottomNav() {
  var cur = state.route.tab === "doc" ? "invoices" : state.route.tab, onMain = false;
  var items = TABS.filter(function (t) { return t.mobile; }).map(function (t) {
    if (cur === t.key) onMain = true;
    return '<a class="bottom-link' + (cur === t.key ? " active" : "") + '"' + (cur === t.key ? ' aria-current="page"' : "") + ' href="#/' + t.key + '">' + icon(t.icon) + '<span>' + t.mobile + '</span></a>';
  }).join("");
  return '<nav class="bottom-nav" aria-label="Main">' + items +
    '<button type="button" class="bottom-link' + (onMain ? "" : " active") + '" data-action="nav-open" id="navOpenBtn" aria-expanded="' + !!state.navOpen + '" aria-controls="sideMenu">' + icon("menu") + '<span>More</span></button></nav>';
}
function pageHeader(title, sub, actionsHtml) {
  return '<div class="page-header"><div><h1 class="page-h1">' + escapeHtml(title) + '</h1>' + (sub ? '<div class="page-sub">' + escapeHtml(sub) + '</div>' : "") + '</div>' +
    (actionsHtml ? '<div class="btn-row">' + actionsHtml + '</div>' : "") + '</div>';
}

/* ---------- Home ---------- */
// Jobs matching the search box on Home, drawn on their own as you type.
function renderHomeResults() {
  if (!state.homeSearch.trim()) return "";
  var found = groupJobs(state.data.jobs.filter(function (j) { return jobMatches(j, state.homeSearch); })), shown = 0;
  var rows = found.map(function (g) {
    return g.jobs.slice(0, 8 - shown).map(function (j) {
      shown++;
      return '<div class="list-row link-row" tabindex="0" data-action="open-job" data-id="' + attr(j.id) + '">' +
        '<div class="lr-main"><div class="lr-title">' + escapeHtml(jobTitle(j)) + '</div><div class="lr-sub">' + escapeHtml(clientName(j.clientId)) + (venueBeyondTitle(j) ? " · " + escapeHtml(j.venue) : "") + '</div></div>' +
        '<div class="lr-end"><div>' + (jobStartDate(j) ? fmtDate(jobStartDate(j)) : "No date") + '</div>' + statusTag(j.status) + '</div></div>';
    }).join("");
  }).join("");
  var total = found.reduce(function (n, g) { return n + g.jobs.length; }, 0);
  return '<div class="card list-card">' + (rows || '<div class="list-empty">No jobs match.</div>') +
    (total > shown ? '<button type="button" class="link-add home-more" data-action="home-search-all">Show all ' + total + ' in Jobs</button>' : "") + '</div>';
}
function renderHome() {
  var d = state.data, today = todayIso(), y = currentTaxYear();
  var firstRun = !d.jobs.length && !d.clients.length;

  var hr = new Date().getHours();
  var hello = (hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening") +
    (d.settings.yourName ? ", " + d.settings.yourName.split(" ")[0] : "");
  var quick = '<div class="greeting"><h1 class="page-h1">' + escapeHtml(hello) + '</h1><div class="page-sub">What are we doing today?</div></div>' +
    (d.jobs.length ? '<div class="home-search"><input type="search" class="field-input search-input" id="homeSearch" aria-label="Search jobs" autocomplete="off" placeholder="Search jobs, venues, clients, PO…" value="' + attr(state.homeSearch) + '"><div id="homeResults">' + renderHomeResults() + '</div></div>' : "") +
    '<div class="quick-grid">' +
    '<button class="quick t-blue" data-action="new-job">' + icon("briefcase") + '<span>New job</span></button>' +
    '<button class="quick t-amber" data-action="new-expense">' + icon("receipt") + '<span>Add expense</span></button>' +
    '<button class="quick t-teal" data-action="new-mileage">' + icon("car") + '<span>Log mileage</span></button>' +
    '<button class="quick t-rose" data-action="new-client">' + icon("users") + '<span>Add client</span></button>' +
  '</div>';

  if (firstRun) {
    return quick + '<div class="card setup-card"><div class="settings-title">Getting started</div>' +
      '<ol class="setup-list">' +
        '<li><a href="#/settings">Add your business and bank details</a> so they appear on invoices.</li>' +
        '<li><a href="#/prices">Add your day rates and per diems</a> to the price list.</li>' +
        '<li><a href="#/clients">Add the companies you work for</a>.</li>' +
        '<li>Create a job, add your costs and mileage as you go, then invoice it from the job.</li>' +
      '</ol></div>';
  }

  // Income this tax year so far vs the same point last year.
  var dayOfYear = Math.round((new Date(today + "T12:00:00") - new Date(taxYearStart(y) + "T12:00:00")) / 86400000);
  var lastSame = addDays(taxYearStart(y - 1), dayOfYear);
  var incNow = sumInvoices(incomeInRange({ from: taxYearStart(y), to: today }));
  var incLast = sumInvoices(incomeInRange({ from: taxYearStart(y - 1), to: lastSame }));
  var diffPct = incLast > 0 ? Math.round((incNow - incLast) / incLast * 100) : null;

  var unpaid = liveInvoices().filter(function (i) { return invoiceOwed(i) > 0; });
  var unpaidTotal = round2(unpaid.reduce(function (s, i) { return s + invoiceOwed(i); }, 0)), overdue = unpaid.filter(isOverdue);

  var rep = buildReport(y, "all");
  var pipeline = d.jobs.filter(function (j) { return ["Pencilled", "Confirmed"].indexOf(j.status) !== -1; })
    .reduce(function (s, j) { return s + jobUninvoiced(j).total; }, 0);

  var stats = '<div class="stat-grid stat-grid-4">' +
    stat("Income " + taxYearLabel(y) + " so far", money(incNow), diffPct === null ? (incLast ? "" : "Nothing at this point last year") : (diffPct >= 0 ? diffPct + "% ahead of last year" : Math.abs(diffPct) + "% behind last year")) +
    stat("Unpaid invoices", money(unpaidTotal), unpaid.length ? unpaid.length + " sent" + (overdue.length ? " · " + overdue.length + " overdue" : "") : "All settled", overdue.length ? "warn" : "") +
    stat("Booked, not invoiced", money(pipeline), "Pencilled and confirmed jobs") +
    stat("Profit " + taxYearLabel(y), money(rep.profit), money(rep.allowable) + " expenses incl. mileage") +
  '</div>';

  // Jobs with work done but not invoiced.
  var action = d.jobs.filter(function (j) {
    return j.status !== "Cancelled" && j.status !== "Potential" && jobEndDate(j) && jobEndDate(j) <= today && jobUninvoiced(j).total > 0;
  }).sort(function (a, b) { return jobEndDate(a) < jobEndDate(b) ? -1 : 1; });
  var actionHtml = action.length ? action.map(function (j) {
    return '<div class="list-row link-row" tabindex="0" data-action="open-job" data-id="' + attr(j.id) + '">' +
      '<div class="lr-main"><div class="lr-title">' + escapeHtml(jobTitle(j)) + '</div><div class="lr-sub">' + escapeHtml(clientName(j.clientId)) + ' · ' + jobDateText(j) + '</div></div>' +
      '<div class="lr-end"><div class="mono">' + money(jobUninvoiced(j).total) + '</div><div class="lr-sub">not invoiced</div></div></div>';
  }).join("") : '<div class="list-empty">Nothing waiting to be invoiced.</div>';

  var upcoming = d.jobs.filter(function (j) { return j.status !== "Cancelled" && (jobEndDate(j) || jobStartDate(j)) >= today; })
    .sort(function (a, b) { return jobStartDate(a) < jobStartDate(b) ? -1 : 1; }).slice(0, 6);
  var upHtml = upcoming.length ? upcoming.map(function (j) {
    var days = Math.round((new Date(jobStartDate(j) + "T12:00:00") - new Date(today + "T12:00:00")) / 86400000);
    return '<div class="list-row link-row" tabindex="0" data-action="open-job" data-id="' + attr(j.id) + '">' +
      '<div class="lr-main"><div class="lr-title">' + escapeHtml(jobTitle(j)) + '</div><div class="lr-sub">' + escapeHtml(clientName(j.clientId)) + (venueBeyondTitle(j) ? " · " + escapeHtml(j.venue) : "") + '</div></div>' +
      '<div class="lr-end"><div>' + fmtDate(jobStartDate(j)) + '</div><div class="lr-sub">' + (days <= 0 ? "On now" : days === 1 ? "Tomorrow" : days + " days away") + '</div></div></div>';
  }).join("") : '<div class="list-empty">No upcoming jobs.</div>';

  var unpaidHtml = unpaid.length ? unpaid.sort(function (a, b) { return (a.due || "") < (b.due || "") ? -1 : 1; }).map(function (i) {
    return '<div class="list-row link-row" tabindex="0" data-action="open-doc" data-id="' + attr(i.id) + '">' +
      '<div class="lr-main"><div class="lr-title">' + escapeHtml(i.number) + ' · ' + escapeHtml(i.client.name || "") + '</div><div class="lr-sub">Due ' + fmtDate(i.due) + '</div></div>' +
      '<div class="lr-end"><div class="mono">' + money(invoiceOwed(i)) + '</div>' + docStatusTag(i) + '</div></div>';
  }).join("") : '<div class="list-empty">No unpaid invoices.</div>';

  return quick + stats +
    '<div class="two-col">' +
      '<div><div class="section-title">Needs invoicing</div><div class="card list-card">' + actionHtml + '</div>' +
      '<div class="section-title">Unpaid invoices</div><div class="card list-card">' + unpaidHtml + '</div></div>' +
      '<div><div class="section-title">Coming up</div><div class="card list-card">' + upHtml + '</div>' +
      '<div class="section-title">Income by month · ' + taxYearLabel(y) + '</div>' + renderMonthBars(y) + '</div>' +
    '</div>';
}
function stat(label, value, sub, cls) {
  return '<div class="card stat-card' + (cls ? " " + cls : "") + '"><div class="stat-label">' + escapeHtml(label) + '</div><div class="stat-value">' + value + '</div>' +
    (sub ? '<div class="stat-sub">' + escapeHtml(sub) + '</div>' : "") + '</div>';
}
// Net income from a list of invoices and credit notes (credit notes take away).
function sumInvoices(list) { return round2(list.reduce(function (s, i) { return s + docSign(i) * docTotals(i).net; }, 0)); }
function renderMonthBars(y) {
  var months = [];
  for (var k = 0; k < 12; k++) {
    var m = (3 + k) % 12, yr = m < 3 ? y + 1 : y;
    var from = yr + "-" + pad2(m + 1) + "-01", to = yr + "-" + pad2(m + 1) + "-31";
    if (k === 0) from = taxYearStart(y);
    if (k === 11) to = taxYearEnd(y); // March runs to 5 April

    var paid = sumInvoices(incomeInRange({ from: from, to: to }));
    var booked = state.data.jobs.filter(function (j) {
      var s = jobStartDate(j);
      return s >= from && s <= to && ["Pencilled", "Confirmed"].indexOf(j.status) !== -1;
    }).reduce(function (s, j) { return s + jobUninvoiced(j).total; }, 0);
    months.push({ label: SHORT_MONTHS[m], paid: paid, booked: round2(booked) });
  }
  var max = Math.max.apply(null, months.map(function (x) { return x.paid + x.booked; }).concat([1]));
  return '<div class="card month-bars">' + months.map(function (x) {
    var hp = (x.paid / max * 100).toFixed(1), hb = (x.booked / max * 100).toFixed(1);
    return '<div class="mb-col" title="' + x.label + ': ' + money(x.paid) + ' income' + (x.booked ? ", " + money(x.booked) + " booked" : "") + '">' +
      '<div class="mb-stack"><div class="mb-booked" style="height:' + hb + '%"></div><div class="mb-paid" style="height:' + hp + '%"></div></div>' +
      '<div class="mb-label">' + x.label + '</div></div>';
  }).join("") + '<div class="mb-legend"><span><i class="mb-key paid"></i>Income</span><span><i class="mb-key booked"></i>Booked, not invoiced</span></div></div>';
}

/* ---------- Jobs list ---------- */
var JOB_FILTERS = [
  { key: "active", label: "Active", test: function (j) { return ["Completed", "Cancelled"].indexOf(j.status) === -1; } },
  { key: "all", label: "All", test: function () { return true; } }
].concat(JOB_STATUSES.map(function (s) { return { key: s, label: s, test: function (j) { return j.status === s; } }; }));

function jobMatches(j, text) {
  return [j.title, j.venue, jobTitle(j), j.ref, j.po, clientName(j.clientId)].join(" ").toLowerCase().indexOf(text.trim().toLowerCase()) !== -1;
}
// The next job first, then ones with no date yet, then past ones (latest first).
function groupJobs(list) {
  var today = todayIso(), next = [], undated = [], past = [];
  list.forEach(function (j) { (!jobStartDate(j) ? undated : jobEndDate(j) >= today ? next : past).push(j); });
  next.sort(function (a, b) { return jobStartDate(a).localeCompare(jobStartDate(b)); });
  past.sort(function (a, b) { return jobStartDate(b).localeCompare(jobStartDate(a)); });
  return [{ label: "Coming up", jobs: next }, { label: "No date yet", jobs: undated }, { label: "Earlier", jobs: past }].filter(function (g) { return g.jobs.length; });
}
function jobsImportInput() { return '<input type="file" id="jobsImportFile" accept=".csv,text/csv" hidden>'; }
function renderJobs() {
  var jobs = state.data.jobs;
  if (!jobs.length) return emptyBlock("No jobs yet", "Add a job, then add costs, mileage and invoice it from there. Moving from another system? Import its jobs CSV.", btn("New job", "new-job", { cls: "btn-primary" }) + btn("Import CSV", "import-jobs")) + jobsImportInput();
  var f = JOB_FILTERS.filter(function (x) { return x.key === state.jobFilter; })[0] || JOB_FILTERS[0];
  var list = jobs.filter(f.test).filter(function (j) { return jobMatches(j, state.jobSearch); });
  // Jobs still to do: the next one first. Finished and mixed lists: newest first.
  var groups = ["active", "Potential", "Pencilled", "Confirmed"].indexOf(f.key) !== -1 ? groupJobs(list)
    : [{ label: "", jobs: list.sort(function (a, b) { return (jobStartDate(b) || "9999").localeCompare(jobStartDate(a) || "9999"); }) }];
  var chips = '<div class="chips">' + JOB_FILTERS.map(function (x) {
    var n = jobs.filter(x.test).length;
    return '<button class="chip' + (x.key === f.key ? " active" : "") + '" data-action="job-filter" data-id="' + attr(x.key) + '">' + x.label + ' <span>' + n + '</span></button>';
  }).join("") + '</div>';
  var row = function (j) {
    return '<tr class="link-row" tabindex="0" data-action="open-job" data-id="' + attr(j.id) + '">' +
      '<td class="date-cell c-half">' + jobDateText(j) + '</td>' +
      '<td class="c-main"><div class="lr-title">' + escapeHtml(jobTitle(j)) + '</div><div class="lr-sub">' + escapeHtml(j.ref || "") + (venueBeyondTitle(j) ? " · " + escapeHtml(j.venue) : "") + '</div></td>' +
      '<td class="c-full c-last">' + escapeHtml(clientName(j.clientId)) + '</td>' +
      '<td class="c-half c-right">' + statusTag(j.status) + '</td>' +
      '<td class="num c-end">' + money(jobNet(j)) + '</td></tr>';
  };
  var rows = groups.map(function (g) {
    var head = g.label && (groups.length > 1 || g.label !== "Coming up") ? '<tr class="group-row"><th colspan="5" scope="colgroup">' + g.label + ' <span>' + g.jobs.length + '</span></th></tr>' : "";
    return head + g.jobs.map(row).join("");
  }).join("");
  return '<div class="log-toolbar">' +
      '<input type="search" class="field-input search-input" id="jobSearch" aria-label="Search jobs" placeholder="Search jobs, venues, clients, PO…" value="' + attr(state.jobSearch) + '">' +
      '<div class="btn-row has-tools">' + toolsButton("Import &amp; export") + '<div class="tools" id="tools">' + btn("Import CSV", "import-jobs") + btn("Export CSV", "export-jobs") + '</div>' + btn("＋ New job", "new-job", { cls: "btn-primary" }) + '</div>' + jobsImportInput() +
    '</div>' + chips +
    '<div class="card log-table-wrap"><table class="log-table jobs-table cards"><thead><tr><th>Date</th><th>Job</th><th>Client</th><th>Status</th><th class="num">Value</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="5" class="list-empty">No jobs match.</td></tr>') + '</tbody></table></div>';
}

/* ---------- Job page ---------- */
function renderJobPage(id) {
  var j = jobById(id);
  if (!j) return emptyBlock("Job not found", "It may have been deleted on another device.", '<a class="btn" href="#/jobs">Back to jobs</a>');
  var client = byId(state.data.clients, j.clientId);
  var products = state.data.products.filter(function (p) { return p.active !== false; });
  var un = jobUninvoiced(j);

  // Each date is a "calendar entry": dates, All Day, or start and end times.
  var s = state.data.settings, askedShown = false;
  var dates = (j.dates || []).map(function (dt, i) {
    var ask = dt.allDay && !s.allDayAsked && !s.defaultAllDay && !askedShown;
    if (ask) askedShown = true;
    return '<div class="cal-entry">' +
      (i > 0 ? '<div class="cal-head"><span>Calendar Entry ' + (i + 1) + '</span><button class="icon-only btn-danger" data-action="job-date-del" data-id="' + attr(j.id) + '" data-sub="' + attr(dt.id) + '" title="Remove this entry" aria-label="Remove this entry">' + icon("bin") + '</button></div>' : "") +
      '<div class="cal-grid">' +
        field("Start Date", bound("job-dates", j.id, "start", dt.start, { sub: dt.id, type: "date", rerender: true })) +
        field("End Date", bound("job-dates", j.id, "end", dt.end || dt.start, { sub: dt.id, type: "date", rerender: true })) +
      '</div>' +
      '<label class="check-label cal-allday">' + bound("job-dates", j.id, "allDay", dt.allDay, { sub: dt.id, type: "checkbox", rerender: true }) + ' All Day Event</label>' +
      (ask ? '<div class="cal-ask"><span>Make All Day your default for new jobs?</span><span class="btn-row">' + btn("Yes", "allday-default", { id: "yes", cls: "btn-primary btn-sm" }) + btn("No thanks", "allday-default", { id: "no", cls: "btn-sm" }) + '</span></div>' : "") +
      (dt.allDay ? "" : '<div class="cal-grid">' +
        field("Start Time", bound("job-dates", j.id, "startTime", dt.startTime, { sub: dt.id, type: "time" })) +
        field("End Time", bound("job-dates", j.id, "endTime", dt.endTime, { sub: dt.id, type: "time" })) + '</div>') +
      '<div class="cal-label">' + field("Label (optional)", bound("job-dates", j.id, "label", dt.label, { sub: dt.id, placeholder: "e.g. Get in, Show day, Get out…" })) + '</div>' +
    '</div>';
  }).join("");

  var items = (j.items || []).map(function (it) {
    var locked = !!it.invoiceId;
    var inv = locked ? byId(state.data.invoices, it.invoiceId) : null;
    return '<tr' + (locked ? ' class="locked"' : "") + '>' +
      '<td class="c-wide">' + (locked ? escapeHtml(it.desc) + '<div class="lr-sub">' + (it.invoiceId === "old-system" ? "Invoiced in your old system" : "On " + escapeHtml(inv ? inv.number : "an invoice")) + '</div>' : bound("job-items", j.id, "desc", it.desc, { label: "Description", sub: it.id, placeholder: "Description…" })) + '</td>' +
      '<td class="qty-cell" data-label="Qty">' + (locked ? it.qty : bound("job-items", j.id, "qty", it.qty, { label: "Quantity", sub: it.id, num: true, cls: "num-input" })) + '</td>' +
      '<td class="price-cell" data-label="Unit price">' + (locked ? money(it.price) : bound("job-items", j.id, "price", it.price, { label: "Unit price", sub: it.id, num: true, cls: "num-input" })) + '</td>' +
      '<td class="num c-total" data-label="Total" data-line-total="' + attr(it.id) + '">' + money(lineNet(it)) + '</td>' +
      '<td class="actions-cell c-x">' + (locked ? "" : '<button class="btn btn-ghost btn-sm btn-danger" data-action="job-item-del" data-id="' + attr(j.id) + '" data-sub="' + attr(it.id) + '" title="Remove line" aria-label="Remove line">✕</button>') + '</td></tr>';
  }).join("");

  var todos = (j.todos || []).map(function (t) {
    return '<div class="todo-row' + (t.done ? " done" : "") + '">' + bound("job-todos", j.id, "done", t.done, { label: "Done", sub: t.id, type: "checkbox", rerender: true }) +
      bound("job-todos", j.id, "text", t.text, { label: "To-do", sub: t.id, placeholder: "To-do…" }) +
      '<button class="btn btn-ghost btn-sm btn-danger" data-action="job-todo-del" data-id="' + attr(j.id) + '" data-sub="' + attr(t.id) + '" title="Remove to-do" aria-label="Remove to-do">✕</button></div>';
  }).join("");

  var miles = state.data.mileage.filter(function (m) { return m.jobId === j.id; });
  var exps = state.data.expenses.filter(function (e) { return e.jobId === j.id; });
  var docs = invoicesForJob(j.id).sort(function (a, b) { return a.date < b.date ? 1 : -1; });

  var main = '<div class="card job-card">' +
      '<div class="form-grid">' +
        field("Job title", bound("job", j.id, "title", j.title, { placeholder: "e.g. Fireworks display…" }), "span-2") +
        field("Client", bound("job", j.id, "clientId", j.clientId, { type: "select", options: clientOptions(true), rerender: true })) +
        field("Status", bound("job", j.id, "status", j.status, { type: "select", options: JOB_STATUSES, rerender: true })) +
        field("Venue / location", '<div class="place-wrap">' + bound("job", j.id, "venue", j.venue, { placeholder: "Start typing a venue, address or postcode…", extra: ' autocomplete="off" data-place-lookup="1"' }) + '<div class="place-list"></div></div>', "span-2") +
        // Before a client is chosen this lists every project (with its client); picking one fills in the client.
        field("Project", bound("job", j.id, "projectId", j.projectId || "", { type: "select", rerender: true,
          options: [{ value: "", label: "— Not in a project —" }].concat(state.data.projects.filter(function (p) { return !j.clientId || p.clientId === j.clientId; })
            .map(function (p) { return { value: p.id, label: p.name + (j.clientId ? "" : " (" + clientName(p.clientId) + ")") }; })) }), "span-2") +
        field("Purchase order", bound("job", j.id, "po", j.po)) +
        field("Payment terms (days)", bound("job", j.id, "terms", j.terms, { num: true, type: "number", placeholder: String(state.data.settings.paymentTerms) })) +
        field("Description shown on quotes and invoices", bound("job", j.id, "summary", j.summary, { type: "textarea", rows: 2 }), "full") +
        field("Private notes (never printed)", bound("job", j.id, "notes", j.notes, { type: "textarea", rows: 2 }), "full") +
      '</div>' +
    '</div>' +
    '<div class="section-title">Schedule</div><div class="card job-card cal-card">' + (dates || '<div class="list-empty">No dates yet.</div>') +
      '<button class="link-add" data-action="job-date-add" data-id="' + attr(j.id) + '">＋ Add Another Calendar Entry</button></div>' +
    '<div class="section-title">Charges</div><div class="card items-card"><div class="log-table-wrap"><table class="log-table items-table cards">' +
      '<thead><tr><th>Description</th><th class="qty-cell">Qty</th><th class="price-cell">Unit price</th><th class="num">Total</th><th class="actions-col"></th></tr></thead>' +
      '<tbody>' + (items || '<tr><td colspan="5" class="list-empty">No charges yet. Add a line or pick from your price list.</td></tr>') + '</tbody>' +
      '<tfoot><tr><td colspan="3" class="num c-main">Job total' + (vatOn() ? " (net)" : "") + '</td><td class="num c-end" id="jobTotal">' + money(jobNet(j)) + '</td><td></td></tr></tfoot></table></div>' +
      '<div class="btn-row items-actions">' + btn("＋ Add line", "job-item-add", { id: j.id, cls: "btn-sm" }) +
        (products.length ? '<select class="field-input" aria-label="Add from price list" data-action-change="job-item-product" data-id="' + attr(j.id) + '"><option value="">＋ Add from price list…</option>' +
          products.map(function (p) { return '<option value="' + attr(p.id) + '">' + escapeHtml(p.name) + ' · ' + money(p.price) + '</option>'; }).join("") + '</select>'
          : '<a class="btn btn-ghost btn-sm" href="#/prices">Set up a price list</a>') +
      '</div></div>' +
    '<div class="section-title">To-dos</div><div class="card job-card">' + (todos || "") +
      '<div class="btn-row">' + btn("＋ Add to-do", "job-todo-add", { id: j.id, cls: "btn-sm" }) + '</div></div>';

  var side = '<div class="card side-card">' +
      '<div class="side-title">To invoice</div><div class="side-big mono">' + money(un.total) + '</div>' +
      '<div class="lr-sub">' + un.items.length + ' charge' + (un.items.length === 1 ? "" : "s") +
        (un.expenses.length ? " · " + un.expenses.length + " rechargeable expense" + (un.expenses.length === 1 ? "" : "s") : "") +
        (un.mileage.length ? " · " + un.mileage.length + " rechargeable trip" + (un.mileage.length === 1 ? "" : "s") : "") + '</div>' +
      '<div class="btn-row side-btns">' + btn("Create invoice", "job-invoice", { id: j.id, cls: "btn-primary", disabled: un.total <= 0 && !un.items.length }) + btn("Create quote", "job-quote", { id: j.id }) + '</div>' +
      (docs.length ? '<div class="side-docs">' + docs.map(function (dc) {
        return '<div class="list-row link-row compact" tabindex="0" data-action="open-doc" data-id="' + attr(dc.id) + '"><div class="lr-main"><div class="lr-title">' + escapeHtml(dc.number) + '</div><div class="lr-sub">' + fmtDate(dc.date) + '</div></div><div class="lr-end"><div class="mono">' + money(docTotals(dc).gross) + '</div>' + docStatusTag(dc) + '</div></div>';
      }).join("") + '</div>' : "") +
    '</div>' +
    '<div class="card side-card"><div class="side-title">Client</div>' +
      (client ? '<div class="lr-title">' + escapeHtml(client.name) + '</div><div class="lr-sub pre">' + escapeHtml([client.contact, client.email, client.phone, client.address].filter(Boolean).join("\n")) + '</div>' +
        '<div class="btn-row side-btns"><a class="btn btn-sm" href="#/clients/' + encodeURIComponent(client.id) + '">Edit client</a></div>'
        : (state.data.clients.length ? '<div class="lr-sub">Pick one of your clients, or add a new one.</div>' +
            bound("job", j.id, "clientId", j.clientId, { type: "select", options: clientOptions(true), rerender: true, cls: "side-select" })
          : '<div class="lr-sub">No clients yet.</div>') +
          '<div class="btn-row side-btns">' + btn("＋ New client", "job-new-client", { id: j.id, cls: "btn-sm" }) + '</div>') +
    '</div>' +
    '<div class="card side-card"><div class="side-head"><span class="side-title">Mileage</span>' + btn("＋ Add Mileage", "new-mileage", { id: j.id, cls: "btn-sm btn-primary" }) + '</div>' +
      (miles.length ? miles.map(function (m) {
        var y = taxYearOf(m.date), value = mileageForYear(y).rows.filter(function (r) { return r.trip === m; })[0];
        var added = journeyOnItems(m) || m.invoiceId || m.billable;
        return '<div class="journey"><div class="journey-top"><div><b>' + escapeHtml(journeyDesc(m) || journeyDates(m)) + '</b>' +
            '<div class="lr-sub">' + escapeHtml([m.from, m.to].filter(Boolean).join(" → ")) + '</div>' +
            '<div class="lr-sub">' + journeyDates(m) + ' · ' + tripMiles(m) + ' mi · ' + (m.trip === "return" ? "return" : "one way") + (num(m.trips) > 1 ? " ×" + m.trips : "") + '</div></div>' +
            '<span class="mono">' + money(value ? value.value : 0) + '</span></div>' +
          '<div class="btn-row journey-btns">' + (added ? '<span class="tag ds-paid">' + (m.invoiceId ? "Invoiced" : "Added") + '</span>' : btn("＋ Add to Items", "mile-add-item", { id: m.id, cls: "btn-sm btn-primary" })) +
            btn("Amend", "mile-edit", { id: m.id, cls: "btn-sm" }) + '</div></div>';
      }).join("") + '<div class="journey-total">Total: <b>' + round2(miles.reduce(function (s, m) { return s + tripMiles(m); }, 0)) + ' mi</b></div>'
        : '<div class="lr-sub">No journeys linked yet.</div>') + '</div>' +
    '<div class="card side-card"><div class="side-head"><span class="side-title">Expenses</span>' + btn("＋ Add", "new-expense", { id: j.id, cls: "btn-sm" }) + '</div>' +
      (exps.length ? exps.map(function (e) {
        return '<div class="side-line"><span>' + escapeHtml(e.merchant || e.desc || e.category) + (e.billable ? ' <span class="mini-tag">' + (e.invoiceId ? "recharged" : "recharge") + '</span>' : "") + '</span><span class="mono">' + money(e.amount) + '</span></div>';
      }).join("") : '<div class="lr-sub">No expenses linked yet.</div>') + '</div>' +
    '<div class="btn-row side-btns">' + btn("Duplicate job", "job-duplicate", { id: j.id, cls: "btn-sm" }) + btn("Delete job", "job-delete", { id: j.id, cls: "btn-sm btn-danger" }) + '</div>';

  return '<div class="page-head"><a class="back-link" href="#/jobs">← Jobs</a>' +
      '<h1 class="page-title">' + '<span id="jobHeading">' + escapeHtml(jobTitle(j)) + '</span> <span class="page-ref">' + escapeHtml(j.ref || "") + '</span></h1>' + statusTag(j.status) + '</div>' +
    '<div class="job-layout"><div class="job-main">' + main + '</div><div class="job-side">' + side + '</div></div>';
}
