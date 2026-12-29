"use strict";

/* ============ Sync (Supabase) ============ */
function syncStatusLabel() {
  switch (state.syncStatus) {
    case "connecting": return "Connecting\u2026";
    case "syncing": return "Syncing\u2026";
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
function formatTimeShort(d) { return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }

function getSupabase() {
  if (!sbClient) {
    sbClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { storageKey: AUTH_STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }
  return sbClient;
}
function hasStoredSession() {
  try { return !!localStorage.getItem(AUTH_STORAGE_KEY); } catch (e) { return false; }
}
function errMessage(e) { return e && e.message ? e.message : "unknown error"; }

/* The account's row is only ever sent or fetched through this, so changes
   made on two devices are combined (see js/sync-merge.js). */
var rowSync = createRowSync({
  client: function () { return sbClient; },
  table: SYNC_TABLE,
  columns: ["entries", "settings"],
  storageKey: SYNCED_COPY_KEY,
  clientId: getClientId,
  userId: function () { return state.user ? state.user.id : null; },
  pending: unsyncedFor,
  read: function () { return copyData({ entries: state.entries, settings: settingsForSync() }); },
  clean: function (row) {
    var out = { entries: Array.isArray(row.entries) ? row.entries : [], settings: settingsForSync() };
    // An account with no settings yet takes this device's.
    if (hasAccountSettings(row)) {
      var s = normalizeSettings(row.settings);
      Object.keys(DEFAULT_SETTINGS).forEach(function (k) { out.settings[k] = s[k]; });
    }
    return copyData(out);
  },
  prepare: function (base, mine, theirs) {
    if (!base) preferAccountSettings(mine.settings, theirs.settings, normalizeSettings({}));
  },
  apply: function (content, info) {
    if (info.combined && (info.changed || info.conflicts.length)) {
      state.syncMessage = info.conflicts.length ? conflictMessage(info.conflicts) : "Changes from your other device have been added.";
    }
    if (!info.changed) return;
    var editing = state.editingId, was = copyData(entryById(editing));
    state.entries = content.entries;
    save(true);
    applyAccountSettings(content.settings);
    // Don't wipe a half-typed form, unless it's for the entry that just changed.
    if (!openFormChanged() || (editing && !sameData(was, entryById(editing)))) render();
  },
  rebased: function (uid) { var d = unsyncedFor(uid); if (d) writeUnsynced(uid, d.at); }
});
function entryById(id) { return state.entries.filter(function (e) { return e.id === id; })[0] || null; }
function hasAccountSettings(row) { return isPlainObject(row.settings) && Object.keys(row.settings).length > 0; }
// Shown once the combined copy has reached the account.
function showSyncMessage(otherwise) {
  var msg = state.syncMessage || otherwise;
  state.syncMessage = "";
  if (msg) toast(msg, msg.length > 60 ? 8000 : 0);
}
function conflictMessage(conflicts) {
  var names = [];
  conflicts.forEach(function (path) {
    var name = path[0] === "entries" && path[1] ? fmtDate(path[1].date) : "Settings";
    if (names.indexOf(name) === -1) names.push(name);
  });
  return "Changed on both devices: " + names.slice(0, 3).join(", ") + (names.length > 3 ? " and " + (names.length - 3) + " more" : "") + ". The later change was kept \u2014 please check.";
}

/* ---- Changes not yet sent ----
   Edits are always saved on the device first. While the account hasn't
   received them (no signal, or the send failed) the device remembers that,
   and they're combined with the account's copy when it reconnects. The note
   is tied to the account so it can't leak into another one, and says which
   version of the account's copy the changes were made to. */
function storedUserId() {
  try { var s = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null"); return (s && s.user && s.user.id) || null; }
  catch (e) { return null; }
}
function markUnsynced() {
  var uid = state.user ? state.user.id : storedUserId();
  if (uid) writeUnsynced(uid, Date.now());
}
function writeUnsynced(uid, at) {
  var base = rowSync.version(uid);
  try { localStorage.setItem(UNSYNCED_KEY, JSON.stringify({ uid: uid, at: at, base: base })); } catch (e) {}
}
function unsyncedFor(uid) {
  try { var d = JSON.parse(localStorage.getItem(UNSYNCED_KEY) || "null"); return d && uid && d.uid === uid ? d : null; }
  catch (e) { return null; }
}
// Only clears if nothing new was changed while the send was in flight.
function clearUnsynced(at) {
  try {
    var d = JSON.parse(localStorage.getItem(UNSYNCED_KEY) || "null");
    if (d && d.at === at) localStorage.removeItem(UNSYNCED_KEY);
  } catch (e) {}
}
function hasUnsynced() { return !!unsyncedFor(state.user ? state.user.id : storedUserId()); }

function scheduleSyncPush() {
  if (!state.authed) return;
  markUnsynced();
  if (!state.user) return; // offline: sent when the connection comes back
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
// Redraw, unless that would wipe a form you're part way through.
function renderUnlessTyping() {
  if (state.authed && openFormChanged()) updateSyncStatusUI(); else render();
}

async function doSyncPush() {
  syncPushTimer = null;
  clearTimeout(syncRetryTimer);
  syncRetryTimer = null;
  if (!state.user) return;
  var pending = unsyncedFor(state.user.id);
  state.syncStatus = "syncing";
  updateSyncStatusUI();
  try {
    await rowSync.push();
    if (pending) clearUnsynced(pending.at);
    state.syncStatus = "synced";
    state.lastSynced = new Date();
    showSyncMessage();
    if (!state.connected) reconnect();
  } catch (e) {
    if (await handleRefused(e)) return;
    state.syncStatus = "error";
    // Venue wifi often drops without the browser noticing, so try again
    // every 30 seconds as well as when the connection comes back.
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
  if (!row || !state.user) return;
  if (row.updated_by === getClientId()) return; // our own write echoing back
  // This device has changes the account hasn't got yet: send them, which
  // combines the two.
  if (unsyncedFor(state.user.id)) { retryUnsyncedNow(); return; }
  try {
    // Fetch the row rather than trust the message, which can arrive late.
    var got = await rowSync.pull();
    state.lastSynced = new Date();
    state.syncStatus = "synced";
    if (got && got.changed) toast("Updated from another device.");
  } catch (e) {
    if (!state.user) return;
    state.syncStatus = "error";
  }
  updateSyncStatusUI();
}
function subscribeRealtime() {
  if (realtimeChannel) {
    try { sbClient.removeChannel(realtimeChannel); } catch (e) {}
    realtimeChannel = null;
  }
  var filter = "user_id=eq." + state.user.id;
  realtimeChannel = sbClient.channel("sync-" + state.user.id)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: SYNC_TABLE, filter: filter }, handleRemoteChange)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: SYNC_TABLE, filter: filter }, handleRemoteChange)
    .subscribe();
}
function unsubscribeAll() {
  if (realtimeChannel) { try { sbClient.removeChannel(realtimeChannel); } catch (e) {} }
  if (docChannel) { try { sbClient.removeChannel(docChannel); } catch (e) {} }
  if (expenseChannel) { try { sbClient.removeChannel(expenseChannel); } catch (e) {} }
  realtimeChannel = null;
  docChannel = null;
  expenseChannel = null;
}

/* ============ Auth (Supabase email + password) ============ */
function initAuth() {
  var client;
  try { client = getSupabase(); } catch (e) {
    state.authChecking = false;
    state.authError = "Couldn't start the sync client.";
    render();
    return;
  }
  // A password-reset email link lands back here with type=recovery.
  if (/type=recovery/.test(location.hash)) state.authMode = "reset";

  client.auth.onAuthStateChange(function (event, session) {
    // Supabase advises against calling other auth methods inside this
    // callback, so hand the work off to the next tick.
    setTimeout(function () { handleAuthEvent(event, session); }, 0);
  });
  // With no signal Supabase keeps retrying the session refresh for a long
  // time before reporting back, so don't leave the user on "Loading".
  setTimeout(function () {
    if (state.authChecking && hasStoredSession()) enterOfflineMode();
  }, window.navigator && navigator.onLine === false ? 300 : 4000);
  // Changes are sent 0.8s after the last edit. If the app is hidden first
  // (switching apps, locking the phone, closing the tab), send them now.
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && syncPushTimer) {
      clearTimeout(syncPushTimer);
      doSyncPush();
    } else if (document.visibilityState === "visible") {
      retryUnsyncedNow();
    }
  });
  window.addEventListener("online", retryUnsyncedNow);
}

function handleAuthEvent(event, session) {
  if (event === "PASSWORD_RECOVERY") {
    // With two-step login on, a new password needs a code first.
    if (session) enterSession(session, "reset");
    return;
  }
  if (event === "SIGNED_OUT") {
    if (state.authed || onTwoStepScreen()) endSession();
    return;
  }
  if (twoStepHandled(event, session)) return;
  if (event === "INITIAL_SESSION") {
    state.authChecking = false;
    if (state.authMode === "reset") { render(); return; }
    if (session) { enterSession(session); return; }
    if (hasStoredSession()) { if (!state.authed) enterOfflineMode(); return; }
    // No usable session (e.g. it was revoked) - back to the login form.
    if (state.authed) endSession(); else render();
    return;
  }
  if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && session && state.authMode !== "reset") {
    if (!state.user || state.user.id !== session.user.id || !state.connected) startSession(session.user);
  }
}

// Signed in on this device before but the session couldn't be refreshed
// (usually no signal): work from the local copy and reconnect later.
function enterOfflineMode() {
  // The password was accepted but the code was never entered.
  if (storedLoginNeedsCode()) { showTwoStepScreen("code"); return; }
  state.authChecking = false;
  state.authed = true;
  state.syncStatus = "error";
  render();
  toast(OFFLINE_NOTE, 5000);
  reconnectSoon();
}
var OFFLINE_NOTE = "No connection. Carry on as normal \u2014 changes are saved here and sync when it\u2019s back.";

async function startSession(user) {
  if (state.startingSession) return;
  state.startingSession = true;
  state.connected = false;
  var opened = state.authed; // already showing the saved copy: this is a reconnection
  state.user = { id: user.id, email: user.email };
  state.authed = true;
  state.authError = "";
  state.authInfo = "";
  state.syncStatus = "connecting";
  if (opened) updateSyncStatusUI(); else render();
  try {
    await checkStandby();
    var pending = unsyncedFor(user.id);
    if (pending) {
      // Changes made on this device while offline: send them, combined with
      // anything changed on the account since.
      await rowSync.push();
      clearUnsynced(pending.at);
      showSyncMessage("Back online \u2014 changes made on this device have been synced.");
    } else {
      var got = await rowSync.pull();
      // No timesheet saved for this account yet: seed it from this device.
      // The account's settings win, but if it has none yet, this device's
      // choices become the account's.
      if (!got || (!hasAccountSettings(got.row) && hasCustomSettings())) await rowSync.push();
    }
    state.connected = true;
    subscribeRealtime();
    subscribeDocRealtime();
    loadDocuments();
    subscribeExpensesRealtime();
    loadExpenses();
    state.syncStatus = "synced";
    state.lastSynced = new Date();
  } catch (e) {
    if (await handleRefused(e)) { state.startingSession = false; return; }
    state.syncStatus = "error";
    if (!opened && !savingPaused()) toast(OFFLINE_NOTE, 5000);
    reconnectSoon();
  }
  state.startingSession = false;
  if (opened) renderUnlessTyping(); else render();
}

function endSession() {
  standbyInfo = null;
  unsubscribeAll();
  clearTimeout(syncPushTimer);
  clearTimeout(syncRetryTimer);
  clearTimeout(reconnectTimer);
  syncPushTimer = syncRetryTimer = null;
  state.authed = state.connected = false;
  state.user = null;
  drawStandbyBar();
  state.syncStatus = "off";
  state.documents = [];
  forgetTwoStep();
  // Logged out here or in another tab: the saved copy has gone, so drop the one in memory.
  var saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch (e) {}
  if (saved === null) {
    rowSync.reset();
    state.editingId = state.copyingId = null;
    state.adding = false;
    state.calcGross = 0;
    clearSelection();
    workByDateCache = null;
    load();
  }
  state.authMode = "login";
  state.authError = "";
  state.authInfo = "";
  render();
}

async function signIn(email, password) {
  email = String(email || "").trim();
  if (!email || !password) { state.authError = "Enter your email and password."; render(); return; }
  state.authBusy = true;
  state.authError = "";
  render();
  var res;
  try { res = await getSupabase().auth.signInWithPassword({ email: email, password: password }); }
  catch (e) { res = { error: e }; }
  state.authBusy = false;
  if (res.error) {
    state.authError = /invalid login/i.test(errMessage(res.error))
      ? "Email or password is incorrect."
      : "Couldn't sign in (" + errMessage(res.error) + ").";
    render();
    return;
  }
  enterSession(res.data.session);
}

async function sendPasswordReset(email) {
  email = String(email || "").trim();
  if (!email) { state.authError = "Enter the email you sign in with."; render(); return; }
  state.authBusy = true;
  state.authError = "";
  render();
  var res;
  try {
    res = await getSupabase().auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  } catch (e) { res = { error: e }; }
  state.authBusy = false;
  if (res.error) {
    state.authError = "Couldn't send the email (" + errMessage(res.error) + ").";
  } else {
    state.authInfo = "If that email has an account, a reset link is on its way. Open it on this device.";
    state.authMode = "login";
  }
  render();
}

async function setNewPassword(password, confirmPassword) {
  if (!password || password.length < 8) { state.authError = "Use at least 8 characters."; render(); return; }
  if (password !== confirmPassword) { state.authError = "The two passwords don't match."; render(); return; }
  state.authBusy = true;
  state.authError = "";
  render();
  var res;
  try { res = await getSupabase().auth.updateUser({ password: password }); }
  catch (e) { res = { error: e }; }
  state.authBusy = false;
  if (res.error) {
    state.authError = "Couldn't save the new password (" + errMessage(res.error) + "). The reset link may have expired — request a new one.";
    render();
    return;
  }
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  state.authMode = "login";
  toast("Password updated.");
  startSession(res.data.user);
}

async function logout() {
  var uid = state.user ? state.user.id : storedUserId(); // sending can end the login, so note whose it is
  if (state.user && hasUnsynced()) {
    toast("Sending your last changes\u2026");
    clearTimeout(syncPushTimer);
    await giveUpAfter(8000, doSyncPush());
  }
  var kept = !!unsyncedFor(uid);
  unsubscribeAll();
  state.user = null; // anything still on its way is ignored
  clearSavedData();
  // "local" signs out this device only, so other devices stay logged in.
  try { await getSupabase().auth.signOut({ scope: "local" }); } catch (e) {}
  // With no signal Supabase can leave the login behind.
  try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
  endSession();
  if (kept) toast("Logged out. Some changes couldn't be sent, so they're kept in this browser until you next log in.", 8000);
}
