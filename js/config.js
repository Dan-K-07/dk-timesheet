"use strict";

/* ============ Constants ============ */
var APP_VERSION = "2.32.1"; // bump this whenever you change the app
var TYPES = ["Warehouse", "On Site", "Holiday", "Bank Holiday", "TOIL", "Sick", "Off"];
var TYPE_CLASS = { "Warehouse": "tag-Warehouse", "On Site": "tag-OnSite", "Holiday": "tag-Holiday", "Bank Holiday": "tag-BankHoliday", "TOIL": "tag-TOIL", "Sick": "tag-Sick", "Off": "tag-Off" };
var STORAGE_KEY = "dk_timesheet_entries_v1";
var RATE_KEY = "dk_timesheet_last_rate_v1";
var THEME_KEY = "dk_timesheet_theme_v1";
var LEGACY_PIN_KEY = "dk_timesheet_pin_v1"; // from the old PIN login; removed on load
var AUTH_STORAGE_KEY = "dk_timesheet_auth_v1";
var UNSYNCED_KEY = "dk_timesheet_unsynced_v1"; // { uid, at, base } while this device has changes the account hasn't got
var SYNCED_COPY_KEY = "dk_timesheet_synced_copy_v1"; // the copy last received from or sent to the account
var syncRetryTimer = null;
var CLIENT_ID_KEY = "dk_timesheet_client_id_v1";
var SYNC_TABLE = "timesheet_sync";
var MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

// The publishable/anon key is meant to be public (it's exposed in any
// browser using Supabase). Access control is Supabase Auth plus the RLS
// policies in supabase/migrations, which only let a signed-in user reach
// rows where user_id = auth.uid().
var HOSTED_DATA_URL = "https://axiqpqjquywvzymmzwgr.supabase.co";
// A site built with a DATA_KEY uses the NUC's own database, at /data on its own address.
var NUC_DATA_KEY = (window.DK_SITE && window.DK_SITE.dataKey) || "";
var SUPABASE_URL = NUC_DATA_KEY ? window.DK_SITE.dataUrl || location.origin + "/data" : HOSTED_DATA_URL;
var SUPABASE_ANON_KEY = NUC_DATA_KEY || "sb_publishable_gO1jSR_OETTKmwCz-hEb3w_JUYS1tik";

/* ============ Link to DK Jobs ============ */
// On Coolify the jobs app is its own site (JOBS_URL in js/site-config.js);
// on the combined Netlify site it's the jobs/ folder.
function jobsAppUrl() {
  var u = window.DK_SITE && window.DK_SITE.jobsUrl;
  return u ? String(u).replace(/\/+$/, "") + "/" : "jobs/";
}

/* ============ Downloads capability (falls back to a plain link) ============ */
var downloadsCap = null;
(function initDownloads() {
  if (window.claude && typeof window.claude.use === "function") {
    window.claude.use("downloads").then(function (cap) { downloadsCap = cap; }).catch(function () {});
  }
})();
function offerDownload(blob, filename) {
  if (downloadsCap) {
    downloadsCap.save({ filename: filename, data: blob }).then(function () {
      toast("Saved " + filename);
    }).catch(function (err) {
      if (err && err.code === "declined") return;
      downloadBlob(blob, filename);
    });
    return;
  }
  downloadBlob(blob, filename);
}

/* ============ State ============ */
var state = {
  tab: "summary",
  navOpen: false,
  entries: [],
  editingId: null,
  adding: false,
  filterTypes: [], // All Data: the ticked types; none ticked shows every type
  typeMenuOpen: false,
  filterMonth: "",
  sortDir: "desc",
  logPage: 0, // All Data: which page of LOG_PAGE_DAYS days is showing (0 = first)
  lastRate: null,
  theme: null,
  summaryFrom: "",
  summaryTo: "",
  summaryPicked: "", // Summary: the range button pressed, or "custom" for typed dates; "" shows this year
  authed: false,
  user: null,
  connected: false, // this visit has synced with the account and is listening for changes
  authChecking: true,
  authMode: "login",
  authNext: "",
  authBusy: false,
  authError: "",
  authInfo: "",
  startingSession: false,
  syncStatus: "off",
  lastSynced: null,
  selectedIds: {},
  bulkEditOpen: false,
  leaveYear: null, // year shown on Holiday & TOIL (null = this year)
  copyingId: null, // the entry whose Copy panel is open on All Data
  documents: [],
  docFilterDate: "",
  docUploading: false,
  calcGross: 0,
  calcRegion: "ew",
  calcPensionPct: 0,
  calcPensionMethod: "none",
  calcLoanPlan: "",
  calcMode: "annual",
  expenses: [],
  expAdding: false,
  expEditingId: null,
  expYearMode: "calendar",
  expYear: null,
  settings: {}
};

/* ============ Sync (Supabase) runtime ============ */
var sbClient = null;
var realtimeChannel = null;
var docChannel = null;
var syncPushTimer = null;
