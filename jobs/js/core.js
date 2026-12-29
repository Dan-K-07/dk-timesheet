"use strict";

/* =====================================================================
   DK Jobs - core: constants, state, local storage, sync and login.
   Uses the same Supabase project and the same login as DK Timesheet
   (same storage key on the same site), so signing in to one signs in
   to the other.
   ===================================================================== */

var JOBS_VERSION = "2.18.0"; // bump this whenever you change the Jobs app
var HOSTED_DATA_URL = "https://axiqpqjquywvzymmzwgr.supabase.co";
// A site built with a DATA_KEY uses the NUC's own database, at /data on its own address.
var NUC_DATA_KEY = (window.DK_SITE && window.DK_SITE.dataKey) || "";
var SUPABASE_URL = NUC_DATA_KEY ? window.DK_SITE.dataUrl || location.origin + "/data" : HOSTED_DATA_URL;
var SUPABASE_ANON_KEY = NUC_DATA_KEY || "sb_publishable_gO1jSR_OETTKmwCz-hEb3w_JUYS1tik";
var AUTH_STORAGE_KEY = "dk_timesheet_auth_v1"; // shared with the timesheet
var THEME_KEY = "dk_timesheet_theme_v1";       // shared with the timesheet
var DATA_KEY = "dk_jobs_data_v1";
var UNSYNCED_KEY = "dk_jobs_unsynced_v1"; // { uid, at, base } while this device has changes the account hasn't got
var SYNCED_COPY_KEY = "dk_jobs_synced_copy_v1"; // the copy last received from or sent to the account
var CLIENT_ID_KEY = "dk_timesheet_client_id_v1";
var SYNC_TABLE = "jobs_sync";
var RECEIPT_BUCKET = "receipts";

// On Coolify the timesheet is its own site (TIMESHEETS_URL in js/site-config.js);
// on the combined Netlify site it's one folder up.
function timesheetAppUrl() {
  var u = window.DK_SITE && window.DK_SITE.timesheetsUrl;
  return u ? String(u).replace(/\/+$/, "") + "/" : "../";
}

var JOB_STATUSES = ["Potential", "Pencilled", "Confirmed", "Awaiting Payment", "Completed", "Cancelled"];

/* Expense categories. Each maps to the HMRC self-employment expense
   category used on your Self Assessment (SA103) and MTD quarterly
   updates. */
var HMRC_CATEGORIES = {
  costOfGoods: "Cost of goods / materials",
  subcontractors: "Payments to subcontractors",
  wages: "Wages and staff costs",
  travel: "Car, van and travel",
  premises: "Rent, rates, power and insurance",
  repairs: "Repairs and maintenance",
  admin: "Phone, stationery and office",
  advertising: "Advertising and marketing",
  interest: "Interest on loans",
  finance: "Bank and finance charges",
  professional: "Accountancy, legal and professional fees",
  other: "Other allowable expenses",
  capital: "Capital (equipment) - claim as allowance",
  disallowable: "Not allowable"
};
var DEFAULT_EXPENSE_CATEGORIES = [
  { name: "Equipment", hmrc: "capital" },
  { name: "Materials", hmrc: "costOfGoods" },
  { name: "Kit Hire", hmrc: "costOfGoods" },
  { name: "Travel", hmrc: "travel" },
  { name: "Fuel", hmrc: "travel" },
  { name: "Parking", hmrc: "travel" },
  { name: "Accommodation", hmrc: "travel" },
  { name: "Subsistence", hmrc: "travel" },
  { name: "Software", hmrc: "admin" },
  { name: "Phone", hmrc: "admin" },
  { name: "Office Costs", hmrc: "admin" },
  { name: "Workwear / PPE", hmrc: "other" },
  { name: "Training", hmrc: "other" },
  { name: "Insurance", hmrc: "premises" },
  { name: "Marketing", hmrc: "advertising" },
  { name: "Subcontractor", hmrc: "subcontractors" },
  { name: "Professional Fees", hmrc: "professional" },
  { name: "Bank Charges", hmrc: "finance" },
  { name: "Other", hmrc: "other" }
];

function defaultSettings() {
  return {
    businessName: "", yourName: "", address: "", email: "", phone: "", website: "",
    bankName: "", accountName: "", sortCode: "", accountNumber: "", showBankOnQuotes: false,
    vatRegistered: false, vatNumber: "", vatRate: 20,
    invoicePrefix: "INV-", nextInvoiceNo: 1, quotePrefix: "QUO-", nextQuoteNo: 1, creditPrefix: "CN-", nextCreditNo: 1,
    paymentTerms: 30, termsText: "Payment due within {days} days of the invoice date. Please quote the invoice number as your reference.",
    homeAddress: "",
    mileageRateHigh: 0.55, mileageRateLow: 0.25, mileageThreshold: 10000,
    expenseCategories: DEFAULT_EXPENSE_CATEGORIES.slice(),
    logo: ""
  };
}
function emptyData() {
  return { clients: [], jobs: [], projects: [], products: [], invoices: [], expenses: [], mileage: [], subscriptions: [], settings: defaultSettings() };
}

/* ============ State ============ */
var state = {
  data: emptyData(),
  route: { tab: "home", id: null },
  authed: false, user: null, authChecking: true, authBusy: false, authError: "", authInfo: "", authMode: "login", authNext: "",
  startingSession: false, syncStatus: "off",
  connected: false, // this visit has synced with the account and is listening for changes
  // UI
  jobFilter: "active", jobSearch: "", homeSearch: "",
  invFilter: "active",
  expYear: null, mileYear: null, reportYear: null, reportQuarter: "all",
  expEditingId: null, expAdding: false, expFromJob: null,
  mileEditingId: null, mileAdding: false, mileFromJob: null,
  clientEditingId: null, clientAdding: false, clientEditing: false,
  projectNaming: false, projectOpen: {}, histSort: { key: "jobDate", dir: -1 }, stmtRange: {},
  productEditingId: null, productAdding: false,
  receiptBusy: false,
  // Unsaved changes: edits stay on screen until you press Save.
  savedJson: "",     // what's saved on this device right now
  baseJson: "",      // what counts as "no changes" on this page
  newRecord: null,   // { tab, id } of a just-created job/client not saved yet
  syncMessage: "",   // what to say once a combined copy has been sent
  formKey: null, formJson: ""  // an open expense / mileage form, as it first appeared
};
var sbClient = null, realtimeChannel = null, syncPushTimer = null, syncRetryTimer = null;

/* ============ Small helpers ============ */
function uid(p) { return (p || "x") + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function pad2(n) { return (n < 10 ? "0" : "") + n; }
function todayIso() { var d = new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
function addDays(iso, n) {
  var d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}
function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
function money(n) {
  var v = round2(num(n));
  var s = Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (v < 0 ? "−£" : "£") + s;
}
var SHORT_MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function fmtDate(iso) {
  if (!iso) return "—";
  var p = iso.split("-");
  if (p.length < 3) return iso;
  return parseInt(p[2], 10) + " " + SHORT_MONTHS[parseInt(p[1], 10) - 1] + " " + p[0];
}
// UK dates: 2026-10-03 <-> 03/10/2026. parseUkDate accepts / - . or spaces
// between the parts, a 2-digit year, or 8 digits in a row (03102026).
function ukDate(iso) { var p = String(iso || "").split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : ""; }
function parseUkDate(text) {
  var t = String(text || "").trim(), m = t.match(/^(\d{1,2})[\/\-. ]+(\d{1,2})[\/\-. ]+(\d{2}|\d{4})$/) || t.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (!m) return null;
  var dd = parseInt(m[1], 10), mm = parseInt(m[2], 10), yy = parseInt(m[3], 10);
  if (m[3].length === 2) yy += 2000;
  var dt = new Date(yy, mm - 1, dd);
  if (dt.getFullYear() !== yy || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return null; // e.g. 31/02
  return yy + "-" + pad2(mm) + "-" + pad2(dd);
}
function escapeHtml(s) {
  if (s === null || s === undefined) return "";
  return String(s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
/* Phone browser bar colour follows the page background (light or dark). */
function syncThemeColor() {
  var m = document.querySelector('meta[name="theme-color"]');
  if (!m || !document.body) return;
  var bg = getComputedStyle(document.body).getPropertyValue("--bg").trim();
  if (bg) m.setAttribute("content", bg);
}
if (window.matchMedia) {
  var themeMq = window.matchMedia("(prefers-color-scheme: dark)");
  if (themeMq.addEventListener) themeMq.addEventListener("change", syncThemeColor);
}
/* "Skip to content" (first thing you reach with Tab): jumps past the menu. */
document.addEventListener("click", function (ev) {
  if (!ev.target.closest || !ev.target.closest(".skip-link")) return;
  var main = document.querySelector("main");
  if (!main) return;
  main.setAttribute("tabindex", "-1");
  main.focus();
});

function toast(msg, ms) {
  var t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(function () { t.classList.remove("show"); }, ms || 2600);
}
function errMessage(e) { return e && e.message ? e.message : "unknown error"; }
function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }

/* ============ Local storage ============ */
function normaliseData(d) {
  var base = emptyData();
  d = d && typeof d === "object" ? d : {};
  ["clients", "jobs", "projects", "products", "invoices", "expenses", "mileage", "subscriptions"].forEach(function (k) {
    base[k] = Array.isArray(d[k]) ? d[k] : [];
  });
  // Clients used to have one contact name; now they have a list of contacts.
  base.clients.forEach(function (c) {
    if (!Array.isArray(c.contacts)) c.contacts = c.contact ? [{ id: "k" + c.id, name: c.contact, role: "", email: "", phone: "" }] : [];
  });
  var s = defaultSettings();
  var ds = d.settings || {};
  Object.keys(ds).forEach(function (k) { s[k] = ds[k]; });
  if (!Array.isArray(s.expenseCategories) || !s.expenseCategories.length) s.expenseCategories = DEFAULT_EXPENSE_CATEGORIES.slice();
  base.settings = s;
  fixDuplicateJobRefs(base);
  return base;
}
/* Two jobs with the same number (from before the numbering fix): the
   imported/older one keeps it, the other gets the next unused number.
   Same result on every device, so they all agree. */
function fixDuplicateJobRefs(d) {
  var groups = {}, top = 0;
  d.jobs.forEach(function (j) { var k = jobRefNo(j.ref); if (!k) return; (groups[k] = groups[k] || []).push(j); if (k > top) top = k; });
  var start = function (j) { var ds = (j.dates || []).map(function (x) { return x.start || ""; }).filter(Boolean).sort(); return ds[0] || "9999"; };
  var losers = [];
  Object.keys(groups).forEach(function (k) {
    var g = groups[k];
    if (g.length < 2) return;
    g.sort(function (a, b) {
      return (b.imported ? 1 : 0) - (a.imported ? 1 : 0) || start(a).localeCompare(start(b)) ||
        String(a.created || "").localeCompare(String(b.created || "")) || String(a.id).localeCompare(String(b.id));
    });
    losers = losers.concat(g.slice(1));
  });
  if (!losers.length) return;
  losers.sort(function (a, b) { return start(a).localeCompare(start(b)) || String(a.id).localeCompare(String(b.id)); });
  var next = Math.max(top + 1, parseInt(d.settings.nextJobNo, 10) || 1);
  losers.forEach(function (j) {
    var was = j.ref, now = fourDigits(next); next++;
    j.ref = now;
    // Journeys linked to the job carry its number in their description.
    d.mileage.forEach(function (m) { if (m.jobId === j.id && typeof m.desc === "string" && m.desc.indexOf(was) === 0) m.desc = now + m.desc.slice(was.length); });
  });
  d.settings.nextJobNo = next;
}
function loadLocal() {
  try { state.data = normaliseData(JSON.parse(localStorage.getItem(DATA_KEY) || "null")); }
  catch (e) { state.data = emptyData(); }
  markSaved();
  var theme = null;
  try { theme = localStorage.getItem(THEME_KEY); } catch (e) {}
  if (theme) document.documentElement.setAttribute("data-theme", theme);
}
/* Saves everything on screen: on this device straight away and to your
   account shortly after. Typing into a page doesn't call this - the Save
   button (or a button that does something, like Create invoice) does. */
function save(skipPush) {
  storeLocally(JSON.stringify(state.data));
  markSaved();
  if (!skipPush) scheduleSyncPush();
}
function storeLocally(json) {
  try { localStorage.setItem(DATA_KEY, json); }
  catch (e) {
    // Full? The synced copy is only a helper, so your data gets its space.
    rowSync.dropStored();
    try { localStorage.setItem(DATA_KEY, json); }
    catch (e2) { toast("Couldn't save - your browser storage may be full (a large logo can cause this)."); }
  }
}
function markSaved() {
  state.savedJson = state.baseJson = JSON.stringify(state.data);
  state.newRecord = null;
  if (typeof updateSaveBar === "function") updateSaveBar();
}
// A job or client was just created on screen. Nothing counts as a change
// until you type into it, and it's dropped if you leave without saving.
function startNewRecord(tab, id) {
  state.baseJson = JSON.stringify(state.data);
  state.newRecord = { tab: tab, id: id };
}
function dataChanged() { return JSON.stringify(state.data) !== state.baseJson; }
function hasChanges() { return dataChanged() || formChanged(); }
// Put everything back as it was last saved (including any update from
// another device that arrived while you were editing).
function discardChanges() {
  state.data = normaliseData(JSON.parse(state.savedJson || "null")); markSaved();
  state.expAdding = state.mileAdding = false; state.expEditingId = state.mileEditingId = null;
  state.formKey = null;
}
// New saved data that includes changes from another device. Edits on screen
// that haven't been saved yet are carried over on top of it.
function applyIncoming(data) {
  var before = state.data;
  if (hasChanges() || state.newRecord) {
    var was = JSON.parse(state.savedJson), carry = function (screen) { return mergeData(was, screen, data, { mineWins: true }); };
    var start = copyData(carry(JSON.parse(state.baseJson)));
    state.data = copyData(carry(copyData(state.data)));
    state.savedJson = JSON.stringify(data);
    state.baseJson = JSON.stringify(start);
    storeLocally(state.savedJson);
    keepRecordObjects(before, state.data);
    if (typeof updateSaveBar === "function") updateSaveBar();
    toast("Changed on another device too. Your unsaved edits are still here.");
    return;
  }
  state.data = data;
  keepRecordObjects(before, state.data);
  save(true);
}
// An open popup holds on to the record it's editing, so records keep their
// identity and only their contents are replaced.
function keepRecordObjects(before, after) {
  ["clients", "jobs", "projects", "products", "invoices", "expenses", "mileage", "subscriptions"].forEach(function (k) {
    var old = new Map((before[k] || []).map(function (x) { return [x.id, x]; }));
    after[k] = after[k].map(function (x) {
      var o = old.get(x.id);
      if (!o) return x;
      old.delete(x.id);
      Object.keys(o).forEach(function (f) { delete o[f]; });
      return Object.assign(o, x);
    });
  });
}
function getClientId() {
  var id = null;
  try { id = localStorage.getItem(CLIENT_ID_KEY); } catch (e) {}
  if (!id) {
    id = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem(CLIENT_ID_KEY, id); } catch (e) {}
  }
  return id;
}
function toggleTheme() {
  var root = document.documentElement;
  var cur = root.getAttribute("data-theme");
  var isDark = cur ? cur === "dark" : (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  var next = isDark ? "light" : "dark";
  root.setAttribute("data-theme", next);
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  render();
  syncThemeColor();
}

/* ============ Sync ============ */
function getSupabase() {
  if (!sbClient) {
    sbClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { storageKey: AUTH_STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }
  return sbClient;
}
function hasStoredSession() { try { return !!localStorage.getItem(AUTH_STORAGE_KEY); } catch (e) { return false; } }
function storedUserId() {
  try { var s = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null"); return (s && s.user && s.user.id) || null; }
  catch (e) { return null; }
}
function markUnsynced() {
  var id = state.user ? state.user.id : storedUserId();
  if (id) writeUnsynced(id, Date.now());
}
// "base" is the version of the account's copy the changes were made to.
function writeUnsynced(id, at) {
  var base = rowSync.version(id);
  try { localStorage.setItem(UNSYNCED_KEY, JSON.stringify({ uid: id, at: at, base: base })); } catch (e) {}
}
function unsyncedFor(id) {
  try { var d = JSON.parse(localStorage.getItem(UNSYNCED_KEY) || "null"); return d && id && d.uid === id ? d : null; }
  catch (e) { return null; }
}
function clearUnsynced(at) {
  try { var d = JSON.parse(localStorage.getItem(UNSYNCED_KEY) || "null"); if (d && d.at === at) localStorage.removeItem(UNSYNCED_KEY); }
  catch (e) {}
}
function hasUnsynced() { return !!unsyncedFor(state.user ? state.user.id : storedUserId()); }

function syncStatusLabel() {
  switch (state.syncStatus) {
    case "connecting": return "Connecting…";
    case "syncing": return "Syncing…";
    case "synced": return "Synced";
    case "error": return hasUnsynced() ? "Saved offline" : "Offline";
    default: return "Sync";
  }
}
function updateSyncStatusUI() {
  document.querySelectorAll(".sync-pill").forEach(function (pill) {
    pill.querySelector(".sync-dot").className = "sync-dot " + state.syncStatus;
    pill.querySelector(".sync-label").textContent = syncStatusLabel();
  });
}

/* The account's row is only ever sent or fetched through this, so changes
   made on two devices are combined (see js/sync-merge.js). Only what's been
   saved goes up - never half-finished edits on screen. */
var rowSync = createRowSync({
  client: function () { return sbClient; },
  table: SYNC_TABLE,
  columns: ["data"],
  storageKey: SYNCED_COPY_KEY,
  clientId: getClientId,
  userId: function () { return state.user ? state.user.id : null; },
  pending: unsyncedFor,
  read: function () { return { data: JSON.parse(state.savedJson) }; },
  clean: function (row) { return { data: copyData(normaliseData(copyData(row.data))) }; },
  prepare: function (base, mine, theirs) {
    if (!base) preferAccountSettings(mine.data.settings, theirs.data.settings, normaliseData(emptyData()).settings);
    matchSubscriptionPayments(base && base.data, mine.data, theirs.data);
    // Both used up some numbers: carry on from the higher one.
    ["nextInvoiceNo", "nextQuoteNo", "nextCreditNo", "nextJobNo"].forEach(function (k) {
      var m = mine.data.settings, t = theirs.data.settings, b = base && base.data.settings[k];
      if (m[k] !== b && t[k] !== b && m[k] !== t[k]) m[k] = t[k] = Math.max(num(m[k]), num(t[k]));
    });
  },
  apply: function (content, info) {
    if (info.combined) {
      var already = repeatedDocNumbers(JSON.parse(state.savedJson));
      var twice = repeatedDocNumbers(content.data).filter(function (n) { return already.indexOf(n) === -1; });
      if (twice.length) state.syncMessage = "Two documents now have the number " + twice.join(", ") + ". Both were kept \u2014 please check them.";
      else if (info.conflicts.length) state.syncMessage = conflictMessage(info.conflicts);
      else if (info.changed) state.syncMessage = "Changes from your other device have been added.";
    }
    if (!info.changed) return;
    var quiet = hasChanges() || state.newRecord;
    applyIncoming(content.data);
    if (!quiet) render();
  },
  rebased: function (id) { var d = unsyncedFor(id); if (d) writeUnsynced(id, d.at); }
});
/* Both devices log a subscription payment when it's due. If this device's
   copy is new, treat it as the same payment as the account's. */
function matchSubscriptionPayments(base, mine, theirs) {
  var known = {}, logged = {};
  ((base && base.expenses) || []).forEach(function (e) { known[e.id] = true; });
  theirs.expenses.forEach(function (e) { if (e.subId) logged[e.subId + "|" + e.date] = e; });
  mine.expenses.forEach(function (e) {
    var same = e.subId && !known[e.id] && logged[e.subId + "|" + e.date];
    if (!same || same.id === e.id) return;
    mine.invoices.forEach(function (d) {
      (d.items || []).forEach(function (it) { if (it.src && it.src.type === "expense" && it.src.id === e.id) it.src.id = same.id; });
    });
    e.id = same.id; e.created = same.created;
  });
}
function repeatedDocNumbers(d) {
  var seen = {}, twice = [];
  d.invoices.forEach(function (i) {
    if (i.number && seen[i.number] && twice.indexOf(i.number) === -1) twice.push(i.number);
    seen[i.number] = true;
  });
  return twice;
}
// Shown once the combined copy has reached the account.
function showSyncMessage(otherwise) {
  var msg = state.syncMessage || otherwise;
  state.syncMessage = "";
  if (msg) toast(msg, msg.length > 60 ? 8000 : 0);
}
function conflictMessage(conflicts) {
  var names = [];
  conflicts.forEach(function (path) {
    var x = path[1] === "settings" ? null : path[2];
    var name = x ? x.number || [x.ref, titleWithVenue(x.title, x.venue)].filter(Boolean).join(" ") || x.name || x.merchant || x.desc || "an item" : "Settings";
    if (names.indexOf(name) === -1) names.push(name);
  });
  return "Changed on both devices: " + names.slice(0, 3).join(", ") + (names.length > 3 ? " and " + (names.length - 3) + " more" : "") + ". The later change was kept \u2014 please check.";
}
function scheduleSyncPush() {
  if (!state.authed) return;
  markUnsynced();
  if (!state.user) return;
  clearTimeout(syncPushTimer);
  syncPushTimer = setTimeout(doSyncPush, 800);
}
/* Opened without a connection, or it dropped before the first sync finished:
   pick up where that left off once there's a signal. Tried when the browser
   says it's back, when the app comes to the front, and every 30 seconds. */
var reconnectTimer = null;
function reconnectSoon() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(reconnect, 30000);
}
async function reconnect() {
  clearTimeout(reconnectTimer);
  if (!state.authed || state.connected || state.startingSession) return;
  var session = null;
  try { var res = await getSupabase().auth.getSession(); session = res.data && res.data.session; } catch (e) {}
  if (!state.authed || state.connected || state.startingSession) return;
  if (session) enterSession(session); else reconnectSoon();
}
// Redraw, unless you're part way through typing something.
function renderUnlessTyping() {
  var el = document.activeElement;
  if (state.authed && (hasChanges() || state.newRecord || (el && el.matches && el.matches("input, textarea, select")))) updateSyncStatusUI(); else render();
}

async function doSyncPush() {
  syncPushTimer = null;
  clearTimeout(syncRetryTimer); syncRetryTimer = null;
  if (!state.user) return;
  var pending = unsyncedFor(state.user.id);
  state.syncStatus = "syncing"; updateSyncStatusUI();
  try {
    await rowSync.push();
    if (pending) clearUnsynced(pending.at);
    state.syncStatus = "synced";
    showSyncMessage();
    if (!state.connected) reconnect();
  } catch (e) {
    if (await handleRefused(e)) return;
    state.syncStatus = "error";
    syncRetryTimer = setTimeout(doSyncPush, 30000);
  }
  updateSyncStatusUI();
}
function retryUnsyncedNow() {
  if (!state.connected) { reconnect(); return; }
  if (state.user && unsyncedFor(state.user.id) && !syncPushTimer) doSyncPush();
}

async function handleRemoteChange(payload) {
  var row = payload && payload.new;
  if (!row || !state.user || row.updated_by === getClientId()) return;
  if (unsyncedFor(state.user.id)) { retryUnsyncedNow(); return; } // sending combines the two
  try {
    // Fetch the row rather than trust the message, which can arrive late.
    var editing = hasChanges() || state.newRecord, got = await rowSync.pull();
    state.syncStatus = "synced";
    if (got && got.changed && !editing) toast("Updated from another device.");
  } catch (e) {
    if (!state.user) return;
    state.syncStatus = "error";
  }
  updateSyncStatusUI();
}
function subscribeRealtime() {
  if (realtimeChannel) { try { sbClient.removeChannel(realtimeChannel); } catch (e) {} }
  var filter = "user_id=eq." + state.user.id;
  realtimeChannel = sbClient.channel("jobs-" + state.user.id)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: SYNC_TABLE, filter: filter }, handleRemoteChange)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: SYNC_TABLE, filter: filter }, handleRemoteChange)
    .subscribe();
}

/* ============ Login (shared with DK Timesheet) ============ */
function initAuth() {
  var client;
  try { client = getSupabase(); } catch (e) {
    state.authChecking = false; state.authError = "Couldn't start the sync client."; render(); return;
  }
  client.auth.onAuthStateChange(function (event, session) {
    setTimeout(function () { handleAuthEvent(event, session); }, 0);
  });
  setTimeout(function () { if (state.authChecking && hasStoredSession()) enterOfflineMode(); }, window.navigator && navigator.onLine === false ? 300 : 4000);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && syncPushTimer) { clearTimeout(syncPushTimer); doSyncPush(); }
    else if (document.visibilityState === "visible") retryUnsyncedNow();
  });
  window.addEventListener("online", retryUnsyncedNow);
}
function handleAuthEvent(event, session) {
  if (event === "SIGNED_OUT") { if (state.authed || onTwoStepScreen()) endSession(); return; }
  if (twoStepHandled(event, session)) return;
  if (event === "INITIAL_SESSION") {
    state.authChecking = false;
    if (session) { enterSession(session); return; }
    if (hasStoredSession()) { if (!state.authed) enterOfflineMode(); return; }
    if (state.authed) endSession(); else render();
    return;
  }
  if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && session) {
    if (!state.user || state.user.id !== session.user.id || !state.connected) startSession(session.user);
  }
}
function enterOfflineMode() {
  // The password was accepted but the code was never entered.
  if (storedLoginNeedsCode()) { showTwoStepScreen("code"); return; }
  state.authChecking = false; state.authed = true; state.syncStatus = "error";
  render(); runSubscriptions();
  toast(OFFLINE_NOTE, 5000);
  reconnectSoon();
}
var OFFLINE_NOTE = "No connection. Carry on as normal — changes are saved here and sync when it’s back.";
async function startSession(user) {
  if (state.startingSession) return;
  state.startingSession = true;
  state.connected = false;
  var opened = state.authed; // already showing the saved copy: this is a reconnection
  state.user = { id: user.id, email: user.email };
  state.authed = true; state.authError = ""; state.syncStatus = "connecting";
  if (opened) updateSyncStatusUI(); else render();
  try {
    await checkStandby();
    var pending = unsyncedFor(user.id);
    if (pending) {
      await rowSync.push(); clearUnsynced(pending.at);
      showSyncMessage("Back online — changes made on this device have been synced.");
    } else if (!(await rowSync.pull())) {
      if (!state.data.settings.email && !hasChanges()) { state.data.settings.email = user.email || ""; save(true); }
      await rowSync.push();
    }
    state.connected = true;
    subscribeRealtime();
    state.syncStatus = "synced";
  } catch (e) {
    if (await handleRefused(e)) { state.startingSession = false; return; }
    state.syncStatus = "error";
    if (!opened && !savingPaused()) toast(OFFLINE_NOTE, 5000);
    reconnectSoon();
  }
  state.startingSession = false;
  if (opened) renderUnlessTyping(); else render();
  runSubscriptions();
  if (state.syncStatus === "synced") catchUpJobCharges();
}
function endSession() {
  standbyInfo = null;
  if (realtimeChannel) { try { sbClient.removeChannel(realtimeChannel); } catch (e) {} realtimeChannel = null; }
  clearTimeout(syncPushTimer); clearTimeout(syncRetryTimer); clearTimeout(reconnectTimer); syncPushTimer = syncRetryTimer = null;
  state.authed = state.connected = false; state.user = null; state.syncStatus = "off"; state.authMode = "login";
  drawStandbyBar();
  forgetTwoStep();
  // Logged out here or in another tab: the saved copy has gone, so drop the
  // one in memory (unless that tab has unsaved edits on screen).
  var saved = null;
  try { saved = localStorage.getItem(DATA_KEY); } catch (e) {}
  if (saved === null && !hasChanges()) { rowSync.reset(); loadLocal(); }
  render();
}
async function signIn(email, password) {
  email = String(email || "").trim();
  if (!email || !password) { state.authError = "Enter your email and password."; render(); return; }
  state.authBusy = true; state.authError = ""; render();
  var res;
  try { res = await getSupabase().auth.signInWithPassword({ email: email, password: password }); } catch (e) { res = { error: e }; }
  state.authBusy = false;
  if (res.error) {
    state.authError = /invalid login/i.test(errMessage(res.error)) ? "Email or password is incorrect." : "Couldn't sign in (" + errMessage(res.error) + ").";
    render(); return;
  }
  enterSession(res.data.session);
}
async function logout() {
  var uid = state.user ? state.user.id : storedUserId(); // sending can end the login, so note whose it is
  if (state.user && hasUnsynced()) {
    toast("Sending your last changes…");
    clearTimeout(syncPushTimer);
    await giveUpAfter(8000, doSyncPush());
  }
  var kept = !!unsyncedFor(uid);
  if (realtimeChannel) { try { sbClient.removeChannel(realtimeChannel); } catch (e) {} realtimeChannel = null; }
  state.user = null; // anything still on its way is ignored
  clearSavedData();
  try { await getSupabase().auth.signOut({ scope: "local" }); } catch (e) {}
  // With no signal Supabase can leave the login behind.
  try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
  endSession();
  if (kept) toast("Logged out. Some changes couldn't be sent, so they're kept in this browser until you next log in.", 8000);
}

/* ============ Receipts (Supabase storage) ============ */
async function uploadReceipt(file, expenseId) {
  if (!state.user) throw new Error("You need a connection to upload a receipt");
  var safe = String(file.name || "receipt").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-60);
  var path = state.user.id + "/" + expenseId + "-" + Date.now().toString(36) + "-" + safe;
  var res = await sbClient.storage.from(RECEIPT_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (res.error) throw res.error;
  return path;
}
async function openReceipt(path) {
  if (!state.user) { toast("You need a connection to view receipts."); return; }
  var win = window.open("", "_blank");
  var res = await sbClient.storage.from(RECEIPT_BUCKET).createSignedUrl(path, 300);
  if (res.error) { if (win) win.close(); toast("Couldn't open the receipt (" + errMessage(res.error) + ")."); return; }
  if (win) win.location = res.data.signedUrl; else location.href = res.data.signedUrl;
}
async function deleteReceipt(path) {
  if (!path || !state.user) return;
  try { await sbClient.storage.from(RECEIPT_BUCKET).remove([path]); } catch (e) {}
}
